import Adw from 'gi://Adw?version=1';
import Gtk from 'gi://Gtk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { fillGallery } from '../extension/preferences/gallery.js';
import { exportBackup } from '../extension/core/backup.js';

const root = GLib.get_current_dir();
if (GLib.getenv('GSETTINGS_BACKEND') !== 'memory' ||
    !GLib.getenv('HOME').startsWith(root + '/dist/.keyring-')) throw Error('Require private keyring');
Adw.init();
const settings = new Gio.Settings({schema_id:'org.gnome.shell.extensions.prism'});
const win = new Adw.PreferencesWindow();
fillGallery(win, settings, root + '/extension');
win.present();
function find(w, type, title) {
  if (w instanceof type && w.title === title) return w;
  for (let c = w.get_first_child(); c; c = c.get_next_sibling()) {
    const row = find(c, type, title);
    if (row) return row;
  }
  return null;
}
const wait = () => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 40, () => {
  resolve();
  return GLib.SOURCE_REMOVE;
}));
async function expect(row, message) {
  for (let i = 0; i < 100; i++) {
    if (row.subtitle === message) return;
    await wait();
  }
  throw Error('Keyring expected ' + message + ', got ' + row.subtitle);
}
const action = title => find(win, Adw.ActionRow, title).emit('activated');
action('Match Score sources');
for (const [sport, provider] of [['cricket','CricketData'], ['football','API-Football']]) {
  const entry = find(win, Adw.PasswordEntryRow, provider + ' API key');
  const row = find(win, Adw.ActionRow, provider + ' key');
  await expect(row, 'No saved key');
  entry.text = 'abc';
  entry.emit('entry-activated');
  await expect(row, 'Check the API key format');
  for (const version of [1,2]) {
    const value = 'prism-fake-' + sport + '-' + version;
    entry.text = value;
    entry.emit('entry-activated');
    await expect(row, 'Saved');
    if (entry.text || settings.get_boolean('scores-enabled') ||
        settings.get_string(sport + '-source') !== 'backup' ||
        JSON.stringify(exportBackup(settings)).includes(value))
      throw Error('Unexpected consent, mode or key leakage');
    const read = Gio.Subprocess.new(['/usr/bin/python3','-c',
      'import sys; sys.path.insert(0,"extension/helpers"); from score_keys import keyring; assert keyring(sys.argv[1]) == sys.stdin.read()',
      sport], Gio.SubprocessFlags.STDIN_PIPE);
    read.communicate_utf8(value, null);
    if (!read.get_successful()) throw Error('Keyring round trip');
  }
  const title = sport === 'cricket' ? 'Cricket' : 'Football';
  find(win, Adw.ComboRow, title + ' source').selected = 2;
  if (settings.get_string(sport + '-source') !== 'prefer') throw Error('Source preference');
  action('Test ' + provider + ' key');
  await expect(row, 'Enable score downloads in Settings before testing');
  action('Remove ' + provider + ' key');
  await expect(row, 'No saved key');
  if (settings.get_string(sport + '-source') !== 'public') throw Error('Restore public only');
  print('PASS ' + provider + ' isolated keyring save, replace, lookup, consent, removal and source selection');
}
win.close();
