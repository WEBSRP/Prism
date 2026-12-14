import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';

// Run only on the private GNOME bus created by scripts/test-session.sh.
if (GLib.getenv('WAYLAND_DISPLAY') !== 'prism-smoke')
  throw Error('The gallery enable check requires the private Prism test session');
const module = Gio.File.new_for_path(ARGV[0]).resolve_relative_path('preferences/desktopStatus.js');
const { showDesktopStatus } = await import(module.get_uri());
Gtk.init();
Adw.init();
const window = new Adw.PreferencesWindow();
const page = new Adw.PreferencesPage();
window.add(page);
showDesktopStatus(window, page);
window.present();

function findEnable(widget) {
  if (widget instanceof Adw.ButtonRow && widget.title === 'Enable Prism') return widget;
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const match = findEnable(child);
    if (match) return match;
  }
  return null;
}

const button = findEnable(page);
if (!button) throw Error('Missing enable control');
async function waitUntil(predicate) {
  const deadline = GLib.get_monotonic_time() + 6000000;
  while (!predicate()) {
    if (GLib.get_monotonic_time() >= deadline) throw Error('Desktop status did not update');
    await new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 50, () => {
      resolve();
      return GLib.SOURCE_REMOVE;
    }));
  }
}
await waitUntil(() => button.is_visible());
button.emit('activated');
await waitUntil(() => !button.is_visible());
window.close();
