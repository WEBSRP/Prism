import concurrent.futures
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'extension' / 'helpers'))
import score_api
import score_feed
import score_quota
from score_keys import ScoreError

TOKEN = 'dummy-credential-for-tests'
UUID = '12345678-abcd-4321-aabb-1234567890ab'
START = 1797409800
MATCH = dict(id='12', start=START, teams=[{'name': 'North'}, {'name': 'South'}])
CONFIG = dict(mode='backup', limit=100, revision=1, identity=dict(start=START, names=['South', 'North']))


class ScoresWithKeys(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.enterContext(patch.dict(os.environ, XDG_STATE_HOME=tmp.name))
        self.enterContext(patch.object(score_api, 'keyring', return_value=TOKEN))
        self.download = self.enterContext(patch.object(score_api, 'download'))

    def test_cricket_list_and_innings(self):
        row = dict(id=UUID, teams=['North', 'South'], matchStarted=True, matchEnded=False,
                   teamInfo=[dict(name='South', img='https://h.cricapi.com/img/teams/23-45.webp')],
                   dateTimeGMT='2026-12-16T08:30:00', score=[dict(r=42, w=0, o=4.6, inning='South Inning 1')])
        response = dict(status='success', data=[row], apikey=TOKEN, info=dict(hitsLimit=100, hitsToday=23))
        self.download.return_value = json.dumps(response), {}
        games, left = score_api.api_scores('cricket', '', 100, 1)
        self.assertEqual(left, 77)
        self.assertEqual(games[0]['id'], 'api:' + UUID)
        self.assertIn('currentMatches?', self.download.call_args.args[0])
        response['data'] = row
        self.download.return_value = json.dumps(response), {}
        data, left = score_api.api_scores('cricket', 'api:' + UUID, 100, 1)
        self.assertEqual(left, 76)
        self.assertIn('match_info?', self.download.call_args.args[0])
        self.assertEqual(data['teams'][1]['score'], '42/0')
        self.assertEqual(data['teams'][1]['logo'], row['teamInfo'][0]['img'])
        self.assertEqual(data['teams'][1]['overs'], '5.0')
        self.assertEqual(data['start'], START)
        self.assertNotIn(TOKEN, json.dumps(data))
        self.assertNotIn(TOKEN, (self.root / 'prism/CricketData.json').read_text())

    def test_football_events_and_lineups(self):
        game = dict(fixture=dict(id=88, date='2026-12-16T08:30:00+00:00',
                                 status=dict(short='2H', elapsed=69, long='Second half')),
                    teams=dict(home=dict(name='North', id=1), away=dict(name='South', id=2)),
                    goals=dict(home=1, away=0), events=[dict(type='Goal', time=dict(elapsed=67),
                        team=dict(id=1), player=dict(name='Example player'))],
                    lineups=[dict(team=dict(id=2), startXI=[dict(player=dict(name='Keeper', pos='G'))])],
                    statistics=[dict(team=dict(id=i), statistics=[dict(type='Total Shots', value=i)]) for i in [1,2]])
        logo = 'https://media.api-sports.io/football/teams/1.png'
        game['teams']['home']['logo'] = logo
        self.download.return_value = json.dumps(dict(response=[game], errors=[])), {'x-ratelimit-requests-remaining':'55'}
        data, left = score_api.api_scores('football', 'api:88', 100, 1)
        self.assertEqual(left, 55)
        url, headers = self.download.call_args.args
        self.assertEqual(url, 'https://v3.football.api-sports.io/fixtures?id=88')
        self.assertEqual(headers, {'x-apisports-key':TOKEN})
        self.assertEqual(data['clock'], "69'")
        self.assertEqual(data['teams'][0]['logo'], logo)
        self.assertTrue(data['events'][0]['goal'])
        self.assertEqual(data['lineups'][0]['name'], 'Keeper')
        self.assertEqual(data['metrics'], [['Shots', '1', '2']])
        with self.assertRaises(ScoreError):
            score_api.api_scores('football', 'api:12', 100, 1)

    def test_rejection_does_not_leak_or_repeat(self):
        self.download.side_effect = HTTPError('https://example.invalid/?apikey=' + TOKEN, 401, TOKEN, {}, None)
        for rev in (1, 1, 2):
            result = score_feed.lookup('cricket', '', dict(CONFIG, mode='api', revision=rev))
            self.assertNotIn(TOKEN, json.dumps(result))
            self.assertIn('key rejected', result['error'])
        self.assertEqual(self.download.call_count, 2)

    def test_rate_limit_wait(self):
        self.download.side_effect = HTTPError('https://example.invalid', 429, 'Rate', {'Retry-After':'120'}, None)
        for _ in range(2):
            with self.assertRaisesRegex(ScoreError, 'rate limited'):
                score_api.api_scores('football', '', 100, 1)
        self.assertEqual(self.download.call_count, 1)

    def test_quota_is_atomic_and_resets_next_day(self):
        def reserve(_):
            try:
                score_quota.reserve('football', 4, 1)
                return True
            except ScoreError:
                return False
        with patch('time.time', return_value=START):
            with concurrent.futures.ThreadPoolExecutor(8) as pool:
                self.assertEqual(sum(pool.map(reserve, range(16))), 4)
        with patch('time.time', return_value=START + 86400):
            self.assertTrue(reserve(None))

    @patch.object(score_feed, 'scores', side_effect=TimeoutError())
    @patch.object(score_feed, 'api_scores')
    def test_fallback_identity_and_reuse(self, api, public):
        other = dict(MATCH, id='api:99')
        api.side_effect = [([other], 99), (other, 98), (other, 97)]
        result = score_feed.lookup('football', '12', CONFIG)
        self.assertEqual(result['source'], 'API-Football')
        self.assertEqual(result['alternate'], 'api:99')
        self.assertIn('ESPN', result['warning'])
        second = score_feed.lookup('football', '12', dict(CONFIG, alternate=result['alternate']))
        self.assertEqual(second['remaining'], 97)
        self.assertEqual(api.call_count, 3)
        self.assertEqual(public.call_count, 2)

    @patch.object(score_feed, 'scores', side_effect=TimeoutError())
    @patch.object(score_feed, 'api_scores')
    def test_refuse_wrong_or_ambiguous_game(self, api, public):
        for rows in ([MATCH, MATCH], [dict(MATCH, start=START+301)], [dict(MATCH, teams=[{'name':'North'}, {'name':'Other'}])]):
            api.return_value = rows, 99
            self.assertIn('No unique match', score_feed.lookup('football', '12', CONFIG)['error'])
        self.assertEqual(api.call_count, 3)

    @patch.object(score_feed, 'scores')
    @patch.object(score_feed, 'api_scores', side_effect=ScoreError('Daily API limit'))
    def test_modes_and_reverse_fallback(self, api, public):
        public.side_effect = [[MATCH], MATCH]
        result = score_feed.lookup('football', 'api:33', dict(CONFIG, mode='prefer'))
        self.assertEqual(result['source'], 'ESPN')
        self.assertIn('Daily API limit', result['warning'])
        self.assertIn('error', score_feed.lookup('football', 'api:33', dict(CONFIG, mode='api')))
        self.assertEqual(public.call_count, 2)
        public.side_effect = TimeoutError()
        self.assertIn('error', score_feed.lookup('football', '12', dict(CONFIG, mode='public')))
        self.assertEqual(api.call_count, 2)
