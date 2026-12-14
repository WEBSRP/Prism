// A normal maximized window for the private Wayland workspace test.
import Gtk from 'gi://Gtk?version=4.0';
import GLib from 'gi://GLib';

if (GLib.getenv('WAYLAND_DISPLAY') !== 'prism-smoke' || GLib.getenv('GSETTINGS_BACKEND') !== 'keyfile')
  throw Error('Requires the isolated test compositor');
Gtk.init();
const loop = new GLib.MainLoop(null, false);
const window = new Gtk.Window({title: 'Prism coverage test'});
window.connect('close-request', () => {
  loop.quit();
  return false;
});
window.maximize();
window.present();
GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 12, () => {
  loop.quit();
  return GLib.SOURCE_REMOVE;
});
loop.run();
