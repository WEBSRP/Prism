"""Reserve API calls across concurrent short-lived workers without recording keys."""
import fcntl
import json
import os
import tempfile
import time
from contextlib import contextmanager
from pathlib import Path

from score_keys import PROVIDERS, ScoreError


@contextmanager
def ledger(sport):
    root = Path(os.environ.get('XDG_STATE_HOME') or Path.home() / '.local/state') / 'prism'
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    path = root / (PROVIDERS[sport] + '.json')
    with path.with_suffix('.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        now = int(time.time())
        day = now // 86400
        if path.exists():
            with path.open() as stream:
                data = json.loads(stream.read(1024))
        else:
            data = {}
        if data.get('day') != day:
            data = {'day': day, 'used': 0}
        yield data
        with tempfile.NamedTemporaryFile(mode='w', dir=root, delete=False) as tmp:
            json.dump(data, tmp)
        os.replace(tmp.name, path)


def remaining(data, limit):
    return max(0, min(limit - data['used'], data.get('remaining', limit)))


def reserve(sport, limit, revision):
    with ledger(sport) as data:
        if not remaining(data, limit):
            raise ScoreError('Daily API limit')
        if data.get('rejected') == revision:
            raise ScoreError('API key rejected')
        if data.get('retry', 0) > time.time():
            raise ScoreError('API rate limited')
        data['used'] += 1
        if 'remaining' in data:
            data['remaining'] -= 1
        return data['day']


def report(sport, limit, day, left=None, rejected=None, retry=0):
    with ledger(sport) as data:
        if data['day'] == day:
            if left is not None:
                data['remaining'] = max(0, min(left, data.get('remaining', left)))
            if rejected is not None:
                data['rejected'] = rejected
            if retry:
                data['retry'] = int(time.time()) + retry
        return remaining(data, limit)
