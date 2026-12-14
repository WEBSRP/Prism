import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { action, field, group, toggle } from './controls.js';
import { dict, store } from '../core/model.js';
export function management(win, page, s, id, path) {
  const g = group(page, 'Management', 'Operations use the selected local account. Check the resource and any dependencies before confirming.');
  const read = () => dict(s, 'targets')[id] || {
    kind: 'local',
    target: ''
  };
  const write = patch => store(s, 'targets', id, {
    ...read(),
    ...patch
  });
  toggle(g, 'Collect detailed Linux, Docker or CloudWatch metrics', !!read().metrics, v => write({
    metrics: v
  }));
  toggle(g, 'Keep monitoring when the desktop is hidden', !!read().essential, v => write({
    essential: v
  }));
  toggle(g, 'Allow management actions', !!read().manage, v => write({
    manage: v
  }));
  field(g, 'Dependent RDS identifier (EC2 only)', read().dependency, v => write({
    dependency: v.slice(0, 63)
  }));
  field(g, 'Personal executable script (absolute path)', read().script, v => write({
    script: v.slice(0, 4096)
  }));
  const toast = title => win.add_toast(new Adw.Toast({
    title
  }));
  for (const verb of ['start', 'stop', 'restart', 'run']) {
    action(g, verb === 'run' ? 'Run personal script' : verb[0].toUpperCase() + verb.slice(1) + ' resource', () => {
      const t = read(),
        script = verb === 'run',
        resource = script ? t.script : t.target;
      if (!t.manage) return toast('Enable management for this widget first');
      if (!resource || !script && !['ec2', 'rds', 'docker'].includes(t.kind)) return toast('Choose a supported target first');
      const dep = t.kind === 'ec2' && !script && verb !== 'restart' ? t.dependency || '' : '';
      const prompt = new Adw.AlertDialog({
        heading: verb[0].toUpperCase() + verb.slice(1) + ' ' + (script ? 'script' : t.kind.toUpperCase()) + '?',
        body: resource + (dep ? '\nDependent RDS instance: ' + dep : '')
      });
      prompt.add_response('cancel', 'Cancel');
      prompt.add_response('confirm', 'Confirm');
      prompt.default_response = 'cancel';
      prompt.close_response = 'cancel';
      prompt.set_response_appearance('confirm', Adw.ResponseAppearance.DESTRUCTIVE);
      prompt.connect('response', (_d, answer) => {
        if (answer !== 'confirm') return;
        try {
          const p = Gio.Subprocess.new(['/usr/bin/python3', path + '/helpers/manage.py', script ? 'script' : t.kind, resource, verb, dep], Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
          toast('Command submitted');
          p.communicate_utf8_async(null, null, (proc, res) => {
            try {
              const [, out] = proc.communicate_utf8_finish(res);
              toast(JSON.parse(out).message);
            } catch {
              toast('Management helper failed');
            }
          });
        } catch {
          toast('Could not launch management helper');
        }
      });
      prompt.present(win);
    });
  }
  action(g, 'Open SSH terminal', () => {
    const t = read();
    if (t.kind !== 'ssh' || !t.manage || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,126}$/.test(t.target)) return toast('Select an SSH alias and enable management');
    const term = GLib.find_program_in_path('kgx') || GLib.find_program_in_path('gnome-terminal');
    if (term) Gio.Subprocess.new([term, '--', 'ssh', '-oStrictHostKeyChecking=yes', t.target], Gio.SubprocessFlags.NONE);else toast('A compatible terminal is unavailable');
  });
  action(g, 'Open AWS console', () => {
    const t = read();
    if (!['ec2', 'rds'].includes(t.kind)) return toast('Select an AWS resource');
    Gio.AppInfo.launch_default_for_uri_async('https://console.aws.amazon.com/' + t.kind + '/', null, null, (_a, r) => {
      try {
        Gio.AppInfo.launch_default_for_uri_finish(r);
      } catch {
        toast('Could not open the console');
      }
    });
  });
}
