import subprocess
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

BASE = Path(__file__).resolve().parents[1] / 'packaging'


class ClipboardPolicy(unittest.TestCase):
    def test_policy_defaults_to_denied(self):
        actions = ET.parse(BASE / 'local.widgetkit.prism.policy').findall('action')
        self.assertEqual([a.get('id') for a in actions], ['local.widgetkit.prism.reveal-clipboard'])
        self.assertEqual([v.text for v in actions[0].find('defaults')], ['no'] * 3)

    def test_only_root_for_local_active_clipboard(self):
        # Run the exact rule with a private stub authority. No system policies change.
        script = """
        const assert = require('node:assert/strict');
        const polkit = { addRule(fn) {this.check = fn;}, addAdminRule(fn) {this.admin = fn;},
                         Result: {AUTH_ADMIN:'challenge'} };
        """ + (BASE / '10-prism-clipboard.rules').read_text() + """
        const action = {id:'local.widgetkit.prism.reveal-clipboard'};
        const subject = {active:true,local:true};
        assert.deepEqual(polkit.admin(action,subject), ['unix-user:root']);
        assert.equal(polkit.check(action,subject), 'challenge');
        assert.equal(polkit.check(action,{active:false,local:true}), undefined);
        assert.equal(polkit.check(action,{active:true,local:false}), undefined);
        assert.equal(polkit.check({id:'other'},subject), undefined);
        assert.equal(polkit.admin({id:'other'},subject), undefined);
        """
        subprocess.run(['node', '-e', script], check=True)
