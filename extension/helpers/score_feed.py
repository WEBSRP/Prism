"""Route a fixture read to the selected source, guarding cross-provider identity."""
import json
import signal
import sys
import unicodedata

sys.dont_write_bytecode = True

from score_api import api_id, api_scores
from score_keys import PROVIDERS, ScoreError
from scores import scores, identifier

PUBLIC = {'cricket': 'Cricbuzz', 'football': 'ESPN'}
MODES = {'public': (False,), 'backup': (False, True),
         'prefer': (True, False), 'api': (True,)}


def normalize(name):
    name = unicodedata.normalize('NFKD', name.casefold())
    return ''.join(c for c in name if c.isalnum())


def same_match(identity, row):
    if not identity.get('start') or abs(row.get('start', 0) - identity['start']) > 300:
        return False
    expected = sorted(normalize(n) for n in identity.get('names', []))
    actual = sorted(normalize(t['name']) for t in row['teams'])
    return len(set(expected)) == 2 and all(expected) and expected == actual


def lookup(sport, match, options):
    mode = options['mode']
    cap = max(1, min(100000, int(options['limit'])))
    revision = int(options['revision'])
    identity = options.get('identity') or {}
    original_api = match.startswith('api:')
    if match:
        if original_api:
            api_id(sport, match[4:])
        else:
            identifier(match)
    warning = ''
    for use_api in MODES[mode]:
        source = PROVIDERS[sport] if use_api else PUBLIC[sport]

        def load(value):
            if use_api:
                return api_scores(sport, value, cap, revision, identity.get('start', 0))
            return scores(sport, value), None

        try:
            target = match
            alternate = match and original_api != use_api
            if alternate:
                if not identity.get('start'):
                    raise ScoreError('Reselect match to switch feeds')
                target = options.get('alternate')
                if not target:
                    entries, _ = load('')
                    candidates = [r['id'] for r in entries if same_match(identity, r)]
                    if len(candidates) != 1:
                        raise ScoreError('No unique match')
                    target = candidates[0]
            data, remaining = load(target)
            if alternate and not same_match(identity, data):
                raise ScoreError('Match mismatch')
            return dict(data=data, source=source, remaining=remaining, warning=warning,
                        alternate=target if alternate else '')
        except ScoreError as exc:
            message = str(exc)
        except Exception:
            # HTTP exceptions may contain the entire CricketData query string.
            message = 'Unavailable'
        if not warning or use_api:
            warning = source + ' · ' + message
    return dict(error=warning)


if __name__ == '__main__':
    signal.alarm(28)
    try:
        sport, match, raw = sys.argv[1:]
        print(json.dumps(lookup(sport, match, json.loads(raw)), allow_nan=False))
    except Exception:
        print('{"error":"Score unavailable"}')
