"""Normalize the two opt-in providers without forwarding raw responses."""
import json
import re
import urllib.error
from datetime import datetime, timezone
from urllib.parse import urlencode

from score_keys import ScoreError, keyring
from score_quota import reserve, report
from scores import download, identifier, logo_url, ordered, overs, text, timestamp


def api_id(sport, value):
    if sport == 'football':
        return identifier(value)
    if not re.fullmatch(r'[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}', value):
        raise ValueError('Invalid ID')
    return value


def cricket_match(game):
    names = game['teams']
    if len(names) != 2:
        raise ValueError('Invalid teams')
    info = {t['name']: t for t in game.get('teamInfo') or []}
    teams = [dict(id=str(i), name=text(name, 44), code=text(info.get(name, {}).get('shortname') or name, 9),
                  logo=logo_url('CricketData', info.get(name, {}).get('img')))
             for i, name in enumerate(names)]
    innings = []
    for i, score in enumerate((game.get('score') or [])[:8], 1):
        name = re.sub(r'\s+innings?\s*\d*$', '', text(score.get('inning')), flags=re.I)
        team = next((t for t in teams if name.casefold() in
                     (t['name'].casefold(), t['code'].casefold())), None)
        if not team or score.get('r') is None:
            continue
        runs = text(score['r']) + '/' + (text(score.get('w')) or '–')
        played = overs(score.get('o'))
        team.update(score=runs, overs=played)
        innings.append(dict(id=str(i), team=team['id'], score=runs, overs=played))
    phase = 'final' if game.get('matchEnded') else 'live' if game.get('matchStarted') or innings else 'upcoming'
    start = text(game.get('dateTimeGMT'))
    if re.fullmatch(r'\d{4}-\d\d-\d\dT[\d:.]+', start):
        start += 'Z'
    return dict(id='api:' + api_id('cricket', game['id']), teams=teams, state=phase,
                start=timestamp(start), league=text(game.get('name')), description='',
                clock=text(game.get('matchType'), 10).upper(), status=text(game.get('status')),
                innings=innings, current=innings[-1]['id'] if innings else '', batting='',
                players=[], balls=[], rate='', required='')


def football_match(game):
    fixture = game['fixture']
    status = fixture['status']
    short = status['short']
    phase = 'live'
    if short in ('FT', 'AET', 'PEN', 'CANC', 'ABD', 'AWD', 'WO'):
        phase = 'final'
    elif short in ('NS', 'TBD', 'PST'):
        phase = 'upcoming'
    start = timestamp(fixture.get('date'))
    minute = text(status.get('elapsed'), 4)
    clock = minute + "'" if minute and short in ('1H', '2H', 'ET') else text(short, 8)
    if start and short == 'NS':
        clock = datetime.fromtimestamp(start).strftime('%a %H:%M')
    teams, events, lineups, metrics = [], [], [], []
    for side in ('home', 'away'):
        team = game['teams'][side]
        name = text(team['name'], 44)
        teams.append(dict(id=identifier(team['id']), name=name, logo=logo_url('API-Football', team.get('logo')),
                          code=text(team.get('code') or name, 12),
                          score=text((game.get('goals') or {}).get(side), 3),
                          penalties=text(((game.get('score') or {}).get('penalty') or {}).get(side), 3)))
    codes = {team['id']: team['code'] for team in teams}
    for event in (game.get('events') or [])[-36:]:
        name = text((event.get('player') or {}).get('name'), 46)
        if not name:
            continue
        when = event.get('time') or {}
        elapsed, extra = when.get('elapsed') or 0, when.get('extra') or 0
        events.append(dict(player=name, time=int(elapsed) * 60 + int(extra),
                           minute=text(elapsed) + ('+' + text(extra) if extra else '') + "'",
                           action=text(event.get('detail') or event.get('type'), 28),
                           goal=event.get('type') == 'Goal',
                           team=codes.get(str((event.get('team') or {}).get('id')), '')))
    for lineup in (game.get('lineups') or [])[:2]:
        for row in (lineup.get('startXI') or [])[:11]:
            player = row['player']
            lineups.append(dict(team=codes.get(str(lineup['team']['id']), ''),
                                name=text(player.get('name'), 46),
                                position=text(player.get('pos'), 6), change=''))
    stats = {str(row['team']['id']): {s['type']: text(s.get('value'), 6)
             for s in row.get('statistics') or []} for row in game.get('statistics') or []}
    for key, title in [('Ball Possession', 'Possession'), ('Total Shots', 'Shots'),
                       ('Shots on Goal', 'On target'), ('Corner Kicks', 'Corners'), ('Goalkeeper Saves', 'Saves')]:
        pair = [stats.get(t['id'], {}).get(key) for t in teams]
        if all(pair):
            metrics.append([title, *pair])
    return dict(id='api:' + identifier(fixture['id']), teams=teams, start=start, state=phase,
                league=text((game.get('league') or {}).get('name')), clock=clock,
                status=text(status.get('long')), period=text(short, 6) if minute else '',
                metrics=metrics, events=events[::-1], lineups=lineups)


def api_scores(sport, match, limit, revision, start=0):
    key = keyring(sport)
    headers = {}
    match_id = api_id(sport, match.removeprefix('api:')) if match else ''
    if sport == 'cricket':
        endpoint = 'match_info' if match else 'currentMatches'
        query = {'id': match_id} if match else {'offset': 0}
        url = 'https://api.cricapi.com/v1/' + endpoint + '?' + urlencode({'apikey': key, **query})
    else:
        headers = {'x-apisports-key': key}
        query = {'live': 'all'}
        if match:
            query = {'id': match_id}
        elif start:
            query = {'date': datetime.fromtimestamp(start, timezone.utc).date().isoformat()}
        url = 'https://v3.football.api-sports.io/fixtures?' + urlencode(query)
    day = reserve(sport, limit, revision)
    try:
        raw, meta = download(url, headers)
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            report(sport, limit, day, rejected=revision)
            raise ScoreError('API key rejected') from None
        if e.code == 429:
            delay = e.headers.get('Retry-After', '')
            report(sport, limit, day, retry=max(60, int(delay)) if delay.isdigit() else 900)
            raise ScoreError('API rate limited') from None
        raise ScoreError('API unavailable') from None
    payload = json.loads(raw)
    # CricketData echoes the API key. Only allow normalized match fields out.
    if sport == 'cricket':
        info = payload.get('info') or {}
        left = int(info['hitsLimit']) - int(info['hitsToday']) if info.get('hitsLimit') and 'hitsToday' in info else None
        error = (payload.get('reason') or 'Unavailable') if payload.get('status') != 'success' else ''
        rows = [payload.get('data')] if match else payload.get('data')
        parse = cricket_match
    else:
        value = meta.get('x-ratelimit-requests-remaining')
        left = int(value) if value and value.isdigit() else None
        error = payload.get('errors')
        rows = payload.get('response')
        parse = football_match
    if error:
        reason = str(error).lower()
        if 'key' in reason or 'token' in reason:
            report(sport, limit, day, rejected=revision)
            raise ScoreError('API key rejected')
        if 'limit' in reason or 'quota' in reason or 'hits' in reason:
            report(sport, limit, day, left, retry=900)
            raise ScoreError('API rate limited')
        raise ScoreError('API unavailable')
    available = report(sport, limit, day, left)
    if not isinstance(rows, list):
        raise ScoreError('API unavailable')
    result = []
    for row in rows:
        try:
            result.append(parse(row))
        except (KeyError, ValueError, TypeError, AttributeError):
            continue
    if (rows and not result) or key in json.dumps(result):
        raise ScoreError('Invalid API response')
    if match:
        if len(result) != 1 or result[0]['id'] != match:
            raise ScoreError('Match unavailable')
        return result[0], available
    return ordered(result), available
