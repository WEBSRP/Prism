import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk?version=4.0';
import { services, options } from '../core/scoreSettings.js';
import { action, choice, group, spin, subpage } from './controls.js';

const modes = ['public', 'backup', 'prefer', 'api'];

// The password only crosses a private stdin pipe to the Secret Service helper.
// The gallery has no operation to retrieve a saved key.
async function invoke(path, sport, operation, input, config, cancel) {
  const test = operation === 'test';
  const args = test
    ? ['score_feed.py', sport, '', JSON.stringify({...config, mode: 'api'})]
    : ['score_keys.py', sport, operation];
  const proc = Gio.Subprocess.new(['/usr/bin/python3', path + '/helpers/' + args[0], ...args.slice(1)],
    Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
  try {
    const stdout = await new Promise((resolve, reject) => {
      proc.communicate_utf8_async(input, cancel, (p, r) => {
        try {
          resolve(p.communicate_utf8_finish(r)[1]);
        } catch (e) {
          reject(e);
        }
      });
    });
    if (!proc.get_successful()) throw Error();
    const result = JSON.parse(stdout);
    if (!test) return result;
    if (result.error) return {ok: false, message: result.error};
    return {ok: true, message: 'Connected · ' + result.remaining + ' calls left today'};
  } finally {
    if (cancel.is_cancelled()) proc.force_exit();
  }
}

export function scoreSources(win, settings, path) {
  const page = subpage(win, 'Match Score sources');
  const cancel = new Gio.Cancellable();
  page.connect('unmap', () => cancel.cancel());
  for (const [sport, [standard, provider]] of Object.entries(services)) {
    const title = sport === 'cricket' ? 'Cricket' : 'Football';
    const g = group(page, title + ' · ' + provider,
      'Keys stay in your desktop keyring. Saving a key enables it as a backup if you currently use ' +
      standard + ' only. ' + (sport === 'cricket'
        ? 'CricketData may delay scores and omit player details.'
        : 'Use a direct API-Sports key. The API-Football picker lists live games.'));
    const config = options(settings, sport);
    const labels = [standard + ' only', standard + ' first, ' + provider + ' backup',
      provider + ' first, ' + standard + ' backup', provider + ' only'];
    const source = choice(g, title + ' source', labels, labels[modes.indexOf(config.mode)],
      v => settings.set_string(sport + '-source', modes[labels.indexOf(v)]));
    spin(g, title + ' API calls per UTC day', config.limit, 1, 100000,
      n => settings.set_int(sport + '-limit', n));
    const entry = new Adw.PasswordEntryRow({title: provider + ' API key'});
    const save = new Gtk.Button({label: 'Save', valign: Gtk.Align.CENTER});
    save.add_css_class('suggested-action');
    entry.add_suffix(save);
    g.add(entry);
    const status = new Adw.ActionRow({title: provider + ' key', subtitle: 'Checking keyring…'});
    g.add(status);
    const test = action(g, 'Test ' + provider + ' key', () => run('test'),
      'Fetch a match list using one API call', 'network-transmit-receive-symbolic');
    const remove = action(g, 'Remove ' + provider + ' key', () => run('remove'),
      'Return to ' + standard + ' only', 'user-trash-symbolic');
    save.connect('clicked', () => run('save'));
    entry.connect('entry-activated', () => run('save'));
    entry.connect('unmap', () => entry.text = '');
    let busy = false;
    async function run(op) {
      if (busy || cancel.is_cancelled()) return;
      if (op === 'test' && !settings.get_boolean('scores-enabled')) {
        status.subtitle = 'Enable score downloads in Settings before testing';
        return;
      }
      busy = true;
      const input = op === 'save' ? entry.text.trim() : '';
      if (op === 'save') entry.text = '';
      save.sensitive = remove.sensitive = test.sensitive = false;
      status.subtitle = op === 'test' ? 'Connecting…' : 'Checking keyring…';
      try {
        const result = await invoke(path, sport, op, input, options(settings, sport), cancel);
        if (cancel.is_cancelled()) return;
        status.subtitle = result.message;
        if (result.ok && (op === 'save' || op === 'remove')) {
          const revision = sport + '-revision';
          settings.set_int(revision, (settings.get_int(revision) + 1) & 0x7fffffff);
          if (op === 'remove') source.selected = 0;
          else if (source.selected === 0) source.selected = 1;
        }
      } catch {
        if (!cancel.is_cancelled()) status.subtitle = 'Could not reach ' + (op === 'test' ? provider : 'the keyring');
      } finally {
        busy = false;
        if (!cancel.is_cancelled()) save.sensitive = remove.sensitive = test.sensitive = true;
      }
    }
    run('status');
  }
}
