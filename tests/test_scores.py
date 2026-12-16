import gzip
import io
import json
import unittest
from unittest.mock import patch
from extension.helpers import scores


def page(records):
    raw = json.dumps(records, separators=(',', ':'))
    return ''.join('self.__next_f.push(' + json.dumps([1, chunk]) + ')'
                   for chunk in [raw[:25], raw[25:]])


def header(match, state):
    return dict(matchId=match, state=state, team1=dict(id=8, name='North'),
                team2=dict(id=9, name='South'), matchFormat='T20')


class TestScores(unittest.TestCase):
    def test_cricket_picker_orders_live_and_deduplicates(self):
        raw = page([{'matchInfo': header(m, s)} for m, s in
                    [(3, 'Complete'), (7, 'Preview'), (9, 'In Progress'), (9, 'In Progress')]])
        self.assertEqual([r['id'] for r in scores.cricket(raw, '')], ['9', '7', '3'])

    def test_overs_and_current_players(self):
        roster = dict(team1=dict(teamId=9, teamName='South', imageId=456),
                      team2=dict(teamId=8, teamName='North', imageId=123))
        raw = page(dict(matchHeader=header(7, 'In Progress'), matchInfo=roster, miniscore=dict(
            inningsId=2, batTeam=dict(teamId=9), recentOvsStats='1 4 | 0 W 6',
            batsmanStriker=dict(id=1, name='Test batter', runs=0, balls=1),
            batsmanNonStriker=dict(id=2, name='Partner', runs=7, balls=7),
            bowlerStriker=dict(id=3, name='Test bowler', runs=11, wickets=2, overs=2.4),
            matchScoreDetails=dict(inningsScoreList=[
                dict(inningsId=1, batTeamId=8, score=129, wickets=5, overs=19.6),
                dict(inningsId=2, batTeamId=9, score=70, wickets=3, overs=8.3)]))))
        match = scores.cricket(raw, '7')
        self.assertTrue(match['teams'][0]['logo'].endswith('/c123/north.jpg'))
        self.assertTrue(match['teams'][1]['logo'].endswith('/c456/south.jpg'))
        self.assertEqual([t['overs'] for t in match['teams']], ['20.0', '8.3'])
        self.assertEqual(match['teams'][1]['score'], '70/3')
        self.assertEqual(match['balls'], ['1', '4', '0', 'W', '6'])
        self.assertEqual([p['value'] for p in match['players']], ['0 (1)', '7 (7)', '2/11  2.4'])
        with self.assertRaises(ValueError):
            scores.cricket(raw, '9')

    def test_football_summary(self):
        teams = [dict(homeAway=side, score=str(i), team=dict(id=i, displayName=side))
                 for i, side in [(2, 'away'), (1, 'home')]]
        logo = 'https://a.espncdn.com/i/teamlogos/soccer/500/2.png'
        teams[0]['team']['logos'] = [{'href': logo}]
        game = dict(competitors=teams, status=dict(type=dict(state='in', shortDetail="63'")))
        data = dict(header=dict(id='123', competitions=[game]),
                    rosters=[dict(team=dict(id=1), roster=[dict(starter=True, athlete=dict(displayName='Player'))])],
                    boxscore=dict(teams=[dict(team=dict(id=i), statistics=[
                        dict(name='totalShots', displayValue=str(i))]) for i in [2, 1]]),
                    keyEvents=[dict(scoringPlay=True, team=dict(id=2), type=dict(text='Goal'),
                                    participants=[dict(athlete=dict(displayName='Scorer'))])])
        match = scores.football(json.dumps(data), '123')
        self.assertEqual(match['clock'], "63'")
        self.assertEqual(match['metrics'], [['Shots', '1', '2']])
        self.assertEqual(match['events'][0]['player'], 'Scorer')
        self.assertEqual(match['lineups'][0]['name'], 'Player')
        self.assertEqual(match['teams'][0]['name'], 'home')
        self.assertEqual([t['logo'] for t in match['teams']], ['', logo])
        game['status']['type']['state'] = 'post'
        self.assertEqual(scores.football(json.dumps(data), '123')['state'], 'final')

    def test_invalid_feed_and_arguments(self):
        for args in [('tennis', ''), ('football', '11/12'), ('cricket', '1?q=2')]:
            with self.assertRaises(ValueError):
                scores.fetch(*args)
        with self.assertRaises(ValueError):
            scores.cricket('<html>unavailable</html>', '')
        with self.assertRaises(ValueError):
            scores.football('not JSON', '')

    @patch('urllib.request.build_opener')
    def test_bounded_gzip(self, opener):
        response = io.BytesIO(gzip.compress(b' ' * (scores.LIMIT + 1)))
        response.headers = {'Content-Encoding': 'gzip'}
        opener.return_value.open.return_value = response
        with self.assertRaises(ValueError):
            scores.fetch('cricket', '45')
