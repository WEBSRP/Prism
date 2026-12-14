import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class AgentConnections(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name)
        self.env = dict(os.environ, HOME=temp.name, XDG_DATA_HOME=temp.name + '/data',
                        XDG_STATE_HOME=temp.name + '/state', XDG_CONFIG_HOME=temp.name + '/config',
                        COPILOT_HOME=temp.name + '/copilot')
        self.helpers = self.home / 'data/gnome-shell/extensions/prism@local.widgetkit/helpers'
        self.helpers.mkdir(parents=True)
        for name in ['agent-event.py', 'opencode.js']:
            shutil.copy(ROOT / 'extension/helpers' / name, self.helpers)
        self.cursor = self.home / '.cursor/hooks.json'
        self.cursor.parent.mkdir()
        self.existing = {'version': 1, 'hooks': {'stop': [{'command': 'unrelated'}]}}
        self.cursor.write_text(json.dumps(self.existing))
        self.agy = self.home / '.gemini/config/hooks.json'
        self.agy.parent.mkdir(parents=True)
        self.agy.write_text('{"existing": {}}')
        self.connect()

    def connect(self, *args):
        return subprocess.check_output([ROOT / 'scripts/connect-agents.py', *args,
                                        'cursor', 'antigravity', 'copilot', 'opencode'],
                                       text=True, env=self.env)

    def send(self, command, data):
        # Only invoke fixture commands generated in this temporary directory.
        result = subprocess.run(command, env=self.env, input=json.dumps(data), text=True,
                                capture_output=True, check=True)
        self.assertIn(result.stdout.strip(), ('', '{}'))
        return self.rows()

    def rows(self):
        raw = (self.home / 'state/prism/activity.json').read_text()
        for token in ('secret', '/private', 'session-'):
            self.assertNotIn(token, raw)
        return json.loads(raw)

    def test_providers(self):
        import shlex
        cursor = json.loads(self.cursor.read_text())['hooks']
        copilot = json.loads((self.home / 'copilot/hooks/prism.json').read_text())['hooks']
        agy = json.loads(self.agy.read_text())['prism-activity']
        for event, status in [('PreInvocation', 'Thinking'), ('PostInvocation', 'Working'), ('Stop', 'Turn finished')]:
            rows = self.send(shlex.split(agy[event][0]['command']),
                             dict(conversationId='session-a', hookEventName=event,
                                  workspacePaths=['/private/app'], lastUserInput='secret'))
            self.assertEqual((rows[0]['project'], rows[0]['status']), ('app', status))
        for event in ['sessionStart', 'beforeSubmitPrompt', 'stop', 'sessionEnd']:
            rows = self.send(shlex.split(cursor[event][-1]['command']),
                             dict(hook_event_name=event, conversation_id='session-b',
                                  workspace_roots=['/private/app'], prompt='secret'))
            self.assertEqual(len(rows), 1 if event == 'sessionEnd' else 2)
        for event in ['sessionStart', 'userPromptSubmitted', 'agentStop', 'sessionEnd']:
            rows = self.send(shlex.split(copilot[event][0]['bash']),
                             dict(sessionId='session-c', cwd='/private/cli', prompt='secret'))
            self.assertEqual(len(rows), 1 if event == 'sessionEnd' else 2)

    def test_opencode(self):
        plugin = self.home / 'config/opencode/plugins/prism.js'
        code = """
        import {readFileSync} from 'node:fs';
        const {Prism} = await import('data:text/javascript;base64,' + readFileSync(process.argv[1]).toString('base64'));
        const plugin = await Prism({directory:'/private/test'});
        for (const event of JSON.parse(process.argv[2])) await plugin.event({event});
        """
        def run(events):
            subprocess.run(['node', '--input-type=module', '-e', code, plugin, json.dumps(events)],
                           check=True, env=self.env)
            return self.rows()
        props = {'sessionID': 'session-d', 'part': {'type': 'reasoning', 'text': 'secret', 'time': {}}}
        self.assertEqual(run([dict(type='message.part.updated', properties=props)])[0]['status'], 'Thinking')
        self.assertEqual(run([dict(type='session.idle', properties=props)])[0]['status'], 'Turn finished')
        self.assertEqual(run([dict(type='session.deleted', properties=props)]), [])

    def test_existing_hooks_and_repeated_connect(self):
        self.assertIn('No changes', self.connect())
        self.assertIn('existing', json.loads(self.agy.read_text()))
        self.connect('--remove')
        self.assertEqual(json.loads(self.cursor.read_text()), self.existing)
        self.assertEqual(json.loads(self.agy.read_text()), {'existing': {}})
        self.assertFalse((self.home / 'config/opencode/plugins/prism.js').exists())

    def test_codex_memory_work_is_not_a_project(self):
        cmd = [self.helpers / 'agent-event.py', 'codex']
        self.env['CODEX_HOME'] = str(self.home / 'custom')
        event = dict(session_id='session-real', hook_event_name='UserPromptSubmit', cwd='/private/Widget-Kit')
        original = self.send(cmd, event)
        for home in (self.home / '.codex', self.home / 'custom'):
            for dirname in ('memories', 'memories_v2', 'memories_v2/notes'):
                cwd = str(home / dirname)
                for name in ('SessionStart', 'UserPromptSubmit', 'Stop', 'SessionEnd'):
                    self.assertEqual(self.send(cmd, dict(event, session_id='session-auto',
                                                       cwd=cwd, hook_event_name=name)), original)
                payload = {'type': 'agent-turn-complete', 'thread-id': 'session-auto', 'cwd': cwd}
                self.assertEqual(self.send(cmd + [json.dumps(payload)], {}), original)
        self.assertEqual(len(self.send(cmd, dict(event, session_id='session-second'))), 2)
        self.assertEqual(len(self.send(cmd, dict(event, session_id='session-similar',
                                                  cwd=str(self.home / 'custom/memories_v2-demo')))), 3)

    def test_legacy_cleanup_preserves_user_projects(self):
        cmd = [self.helpers / 'agent-event.py', 'codex']
        data = dict(session_id='session-user', hook_event_name='UserPromptSubmit', cwd='/private/memories_v2')
        self.send(cmd, data)
        rows = self.send([self.helpers / 'agent-event.py', 'claude'], data)
        self.assertEqual(len(rows), 2)
        snapshot = self.home / 'state/prism/activity.json'
        legacy = dict(agent='codex', status='Working', project='memories_v2', key='0' * 24, time=0)
        snapshot.write_text(json.dumps([legacy, *rows]))
        cleanup = [self.helpers / 'agent-event.py', '--clean-legacy-memory']
        self.assertEqual(self.send(cleanup, {}), rows)
        self.assertEqual(self.send(cleanup, {}), rows)
        self.assertEqual(snapshot.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.send(cmd, dict(data, cwd='', hook_event_name='Stop'))[0]['project'], 'memories_v2')

    def test_independent_session_close(self):
        for agent in ('claude', 'codex', 'gemini'):
            cmd = [self.helpers / 'agent-event.py', agent]
            for sid in ['session-x', 'session-y']:
                self.send(cmd, dict(session_id=sid, hook_event_name='SessionStart'))
            self.assertEqual(len(self.send(cmd, dict(session_id='session-x', hook_event_name='SessionEnd'))), 1)
            self.assertEqual(self.send(cmd, dict(session_id='session-y', hook_event_name='SessionEnd')), [])
