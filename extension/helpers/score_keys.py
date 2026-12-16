"""Desktop Secret Service access. Keys enter over stdin and never leave this process."""
import json
import re
import signal
import sys


class ScoreError(Exception):
    """Only literal, user-safe messages may cross the helper boundary."""


PROVIDERS = {'football': 'API-Football', 'cricket': 'CricketData'}


def keyring(sport, action='read', value=''):
    provider = PROVIDERS[sport]
    try:
        import gi
        gi.require_version('Secret', '1')
        from gi.repository import Secret
    except (ImportError, ValueError):
        raise ScoreError('Install python3-gi and gir1.2-secret-1') from None

    schema = Secret.Schema.new('local.widgetkit.Prism.Scores', Secret.SchemaFlags.NONE,
                               {'provider': Secret.SchemaAttributeType.STRING})
    attrs = {'provider': provider}
    if action == 'save':
        if not re.fullmatch(r'[A-Za-z0-9._~-]{8,256}', value):
            raise ScoreError('Check the API key format')
        if not Secret.password_store_sync(schema, attrs, Secret.COLLECTION_DEFAULT,
                                          'Prism · ' + provider, value, None):
            raise ScoreError('Could not save key')
        return 'Saved'

    service = Secret.Service.get_sync(Secret.ServiceFlags.NONE)
    # Background reads must never trigger an unlock prompt.
    flags = Secret.SearchFlags.ALL
    if action == 'read':
        flags |= Secret.SearchFlags.LOAD_SECRETS
    items = service.search_sync(schema, attrs, flags)
    if not items:
        if action == 'read':
            raise ScoreError('No saved key')
        return 'No saved key'
    if any(item.get_locked() for item in items):
        raise ScoreError('Unlock the login keyring')
    if action == 'remove':
        if not Secret.password_clear_sync(schema, attrs, None):
            raise ScoreError('Could not remove key')
        return 'No saved key'
    if action == 'status':
        return 'Saved'
    secret = items[0].get_secret()
    if not secret or not secret.get_text():
        raise ScoreError('Key unavailable')
    return secret.get_text()


if __name__ == '__main__':
    signal.alarm(60)
    try:
        sport, action = sys.argv[1:]
        if action not in ('status', 'save', 'remove'):
            raise ScoreError('Unsupported action')
        value = sys.stdin.read(257).strip() if action == 'save' else ''
        print(json.dumps({'ok': True, 'message': keyring(sport, action, value)}))
    except ScoreError as exc:
        print(json.dumps({'ok': False, 'message': str(exc)}))
    except Exception:
        print(json.dumps({'ok': False, 'message': 'Keyring unavailable or locked'}))
