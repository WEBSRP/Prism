"""One bounded public scoreboard request. Never load scripts or follow feed URLs."""
import gzip
import io
import json
import re
import signal
import sys
import urllib.request
from datetime import datetime


CRICKET = 'https://www.cricbuzz.com'
FOOTBALL = 'https://site.api.espn.com/apis/site/v2/sports/soccer/all'
LIMIT = 3 * 1024 * 1024
DECODER = json.JSONDecoder()


def identifier(value):
    value = str(value)
    if not re.fullmatch(r'[1-9][0-9]{0,11}', value):
        raise ValueError('Invalid match')
    return value


def fetch(sport, match):
    if match:
        identifier(match)
    if sport == 'cricket':
        url = CRICKET + ('/live-cricket-scores/' + match if match else '/cricket-match/live-scores')
    elif sport == 'football':
        url = FOOTBALL + ('/summary?event=' + match if match else '/scoreboard')
    else:
        raise ValueError('Invalid sport')
    return download(url)[0]


def download(url, headers=None):
    request = urllib.request.Request(url, headers={
        'User-Agent': 'Prism/0.1 (GNOME match score widget)', 'Accept-Encoding': 'gzip', **(headers or {})})
    opener = urllib.request.build_opener(NoRedirect())
    with opener.open(request, timeout=8) as response:
        data = response.read(LIMIT + 1)
        if len(data) > LIMIT:
            raise ValueError('Oversize response')
        if response.headers.get('Content-Encoding') == 'gzip':
            with gzip.GzipFile(fileobj=io.BytesIO(data)) as stream:
                data = stream.read(LIMIT + 1)
        if len(data) > LIMIT:
            raise ValueError('Oversize response')
        return data.decode('utf-8'), response.headers


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def text(value, limit=80):
    if not isinstance(value, (str, int, float)) or str(value).startswith('$'):
        return ''
    return ' '.join(str(value).split())[:limit]


# Only public raster assets from the source itself, without query strings or credentials.
LOGOS = {
    'Cricbuzz': r'https://static\.cricbuzz\.com/a/img/v1/0x0/i1/c[1-9][0-9]{0,11}/[a-z0-9-]{1,100}\.jpg',
    'ESPN': r'https://a\.espncdn\.com/i/teamlogos/soccer/500(?:-dark)?/[0-9]{1,12}\.png',
    'CricketData': r'https://h\.cricapi\.com/img/teams/[a-zA-Z0-9_-]{1,120}\.(?:png|webp|jpg)',
    'API-Football': r'https://media\.api-sports\.io/football/teams/[0-9]{1,12}\.png'
}


def logo_url(source, url):
    if isinstance(url, str) and source in LOGOS and re.fullmatch(LOGOS[source], url):
        return url
    return ''


def cricket_logo(team):
    slug = re.sub('[^a-z0-9]+', '-', text(team.get('teamName') or team.get('name')).lower()).strip('-')
    image = text(team.get('imageId'), 16)
    return logo_url('Cricbuzz', f'https://static.cricbuzz.com/a/img/v1/0x0/i1/c{image}/{slug}.jpg')


def ordered(rows):
    rank = {'live': 0, 'upcoming': 1, 'final': 2}
    unique = {row['id']: row for row in rows}
    return sorted(unique.values(), key=lambda row: rank[row['state']])[:100]


def overs(number):
    raw = text(number, 8)
    if not re.fullmatch(r'[0-9]{1,4}(?:\.[0-6])?', raw):
        return ''
    return str(int(raw[:-2]) + 1) + '.0' if raw.endswith('.6') else raw if '.' in raw else raw + '.0'


def stream_data(html):
    # Next embeds JSON string chunks. Decode only the JSON payloads.
    chunks = []
    for marker in re.finditer(r'self\.__next_f\.push\(\[1,\s*', html):
        chunk, _ = DECODER.raw_decode(html, marker.end())
        if isinstance(chunk, str):
            chunks.append(chunk)
    if not chunks:
        raise ValueError('No match data')
    return ''.join(chunks)


def objects(data, key):
    for marker in re.finditer('"' + key + '":(?=\\{)', data):
        yield DECODER.raw_decode(data, marker.end())[0]


def timestamp(value):
    try:
        if str(value).isdigit():
            return int(value) // 1000
        return int(datetime.fromisoformat(value.replace('Z', '+00:00')).timestamp())
    except (ValueError, TypeError, AttributeError, OverflowError):
        return 0


def cricket_info(info):
    state = info.get('state')
    if info.get('complete') or state in ('Complete', 'Abandon', 'Abandoned', 'Cancelled'):
        phase = 'final'
    elif state in ('Preview', 'Upcoming', 'Scheduled'):
        phase = 'upcoming'
    else:
        phase = 'live'
    teams = []
    for key in ('team1', 'team2'):
        t = info[key]
        name = text(t.get('name') or t.get('teamName'), 44)
        teams.append(dict(id=identifier(t.get('id') or t.get('teamId')), name=name, logo=cricket_logo(t),
                          code=text(t.get('shortName') or t.get('teamSName') or name, 9)))
    return dict(id=identifier(info['matchId']), teams=teams, state=phase,
                start=timestamp(info.get('matchStartTimestamp') or info.get('startDate')),
                league=text(info.get('seriesName')), clock=text(info.get('matchFormat'), 10),
                status=text(info.get('status') or state),
                description=text(info.get('matchDescription') or info.get('matchDesc')))


def cricket(html, match):
    data = stream_data(html)
    if not match:
        rows = []
        for item in objects(data, 'matchInfo'):
            if 'team1' in item and 'team2' in item:
                rows.append(cricket_info(item))
        if not rows and '"typeMatches":[]' not in data:
            raise ValueError('Missing fixtures')
        return ordered(rows)
    result = cricket_info(next(objects(data, 'matchHeader')))
    if result['id'] != match:
        raise ValueError('Wrong match')
    # The score header often omits the image ID. Find it by team ID in the
    # fixture records embedded in this same page, even if team order differs.
    missing = {t['id']: t for t in result['teams'] if not t['logo']}
    if missing:
        for item in objects(data, 'matchInfo'):
            for side in ('team1', 'team2'):
                team = item.get(side)
                if not isinstance(team, dict):
                    continue
                key = str(team.get('teamId'))
                if key in missing and team.get('imageId'):
                    logo = cricket_logo(team)
                    if logo:
                        missing.pop(key)['logo'] = logo
            if not missing:
                break
    mini = next(objects(data, 'miniscore'), {})
    details = mini.get('matchScoreDetails') or {}
    innings = []
    for s in (details.get('inningsScoreList') or [])[:8]:
        innings.append(dict(id=text(s.get('inningsId')), team=text(s.get('batTeamId')),
                            score=text(s.get('score')) + '/' + text(s.get('wickets')) +
                            ('d' if s.get('isDeclared') else ''), overs=overs(s.get('overs'))))
    innings.sort(key=lambda i: int(i['id']))
    for team in result['teams']:
        played = [i for i in innings if i['team'] == team['id']]
        if played:
            team.update(score=played[-1]['score'], overs=played[-1]['overs'])
    players = []
    if result['state'] == 'live':
        for key, role in [('batsmanStriker', 'Bat *'), ('batsmanNonStriker', 'Bat'),
                          ('bowlerStriker', 'Bowl'), ('bowlerNonStriker', 'Prev')]:
            p = mini.get(key) or {}
            if not p.get('name') or not p.get('id'):
                continue
            runs = text(p.get('runs'), 5) or '–'
            if role.startswith('Bat'):
                value = runs + ' (' + (text(p.get('balls'), 5) or '–') + ')'
            else:
                value = (text(p.get('wickets'), 3) or '–') + '/' + runs + '  ' + overs(p.get('overs'))
            players.append(dict(role=role, name=text(p['name'], 42), value=value))
    recent = text(mini.get('recentOvsStats'), 180).split()
    balls = [b for b in recent if re.fullmatch(r'[0-9A-Za-z.+-]{1,5}', b)]
    result.update(innings=innings, current=text(mini.get('inningsId')), players=players,
                  balls=balls[-8:], batting=text((mini.get('batTeam') or {}).get('teamId')),
                  rate=text(mini.get('currentRunRate'), 6), required=text(mini.get('requiredRunRate'), 6),
                  status=text(mini.get('status')) or result['status'])
    return result


def football_info(header):
    game = header['competitions'][0]
    status = game['status']['type']
    state = {'in': 'live', 'pre': 'upcoming', 'post': 'final'}[status['state']]
    teams = []
    for c in sorted(game['competitors'], key=lambda c: c['homeAway'] != 'home'):
        t = c['team']
        name = text(t['displayName'], 44)
        logo = logo_url('ESPN', t.get('logo'))
        images = t.get('logos')
        for image in images if isinstance(images, list) else []:
            if logo:
                break
            if isinstance(image, dict):
                logo = logo_url('ESPN', image.get('href'))
        teams.append(dict(id=identifier(t['id']), logo=logo, code=text(t.get('abbreviation') or name, 9),
                          name=name, score=text(c.get('score'), 3) if state != 'upcoming' else '',
                          penalties=text(c.get('shootoutScore'), 3)))
    if len(teams) != 2:
        raise ValueError('Missing team')
    clock = text(status.get('shortDetail'), 20)
    if state == 'upcoming' and header.get('timeValid', True):
        clock = datetime.fromisoformat(game['date']).astimezone().strftime('%a %H:%M')
    return dict(id=identifier(header['id']), state=state, teams=teams, clock=clock,
                start=timestamp(game.get('date')), league=text((header.get('league') or {}).get('name')),
                period=text(game['status'].get('displayPeriod'), 8), status=text(status.get('description')))


def football(raw, match):
    data = json.loads(raw)
    if not match:
        return ordered(football_info(item) for item in data['events'])
    result = football_info(data['header'])
    if result['id'] != match:
        raise ValueError('Wrong match')
    teams = result['teams']
    stats = {str(t['team']['id']): {s['name']: text(s.get('displayValue'), 6)
             for s in t.get('statistics', [])} for t in (data.get('boxscore') or {}).get('teams', [])}
    metrics = []
    for k, title in [('possessionPct', 'Possession'), ('totalShots', 'Shots'),
                     ('shotsOnTarget', 'On target'), ('wonCorners', 'Corners'), ('saves', 'Saves')]:
        pair = [stats.get(t['id'], {}).get(k) for t in teams]
        if all(pair):
            metrics.append([title, *[v + ('%' if k == 'possessionPct' and '%' not in v else '') for v in pair]])
    events = []
    for ev in data.get('keyEvents') or []:
        clock = ev.get('clock') or {}
        participants = ev.get('participants') or []
        name = next((text(p['athlete'].get('displayName'), 48) for p in participants if p.get('athlete')), '')
        if not name:
            continue
        team = next((t['code'] for t in teams if t['id'] == str((ev.get('team') or {}).get('id'))), '')
        events.append(dict(minute=text(clock.get('displayValue'), 10), time=clock.get('value', 0),
                           team=team, player=name, goal=bool(ev.get('scoringPlay')),
                           action=text((ev.get('type') or {}).get('text'), 28)))
    events.reverse()
    events.sort(key=lambda e: e['time'], reverse=True)
    lineups = []
    for t in teams:
        roster = next((r for r in data.get('rosters') or []
                       if str(r['team']['id']) == t['id']), {})
        for player in (roster.get('roster') or [])[:40]:
            if player.get('starter') or player.get('subbedIn'):
                lineups.append(dict(team=t['code'], name=text(player['athlete']['displayName'], 46),
                                    position=text((player.get('position') or {}).get('abbreviation'), 6),
                                    change='OUT' if player.get('subbedOut') else 'IN' if player.get('subbedIn') else ''))
    result.update(metrics=metrics, events=events[:36], lineups=lineups)
    return result


def scores(sport, match=''):
    raw = fetch(sport, match)
    return (cricket if sport == 'cricket' else football)(raw, match)


if __name__ == '__main__':
    signal.alarm(12)
    print(json.dumps(scores(*sys.argv[1:]), allow_nan=False))
