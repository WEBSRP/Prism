// Silent player double installed only inside the private session's XDG tree.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';

if (GLib.getenv('WAYLAND_DISPLAY') !== 'prism-smoke' || GLib.getenv('GSETTINGS_BACKEND') !== 'keyfile')
  throw Error('Requires the isolated test compositor');

const app = new Gtk.Application({application_id: 'com.spotify.Client'});
const string = value => new GLib.Variant('s', value);
let status = 'Paused';
const player = Gio.DBusExportedObject.wrapJSObject(`<node>
  <interface name="org.mpris.MediaPlayer2.Player">
    <method name="Play"/><method name="PlayPause"/>
    <property name="Metadata" type="a{sv}" access="read"/>
    <property name="PlaybackStatus" type="s" access="read"/>
    <property name="CanPlay" type="b" access="read"/>
    <property name="CanPause" type="b" access="read"/>
  </interface></node>`, {
  CanPlay: true,
  CanPause: true,
  Metadata: {'xesam:title': string('Silent fixture')},
  get PlaybackStatus() { return status; },
  Play() { update('Playing'); },
  PlayPause() { update(status === 'Playing' ? 'Paused' : 'Playing'); }
});
function update(next) {
  status = next;
  player.emit_property_changed('PlaybackStatus', string(status));
}
app.connect('activate', () => {
  const window = new Gtk.ApplicationWindow({application: app, title: 'Prism test player'});
  window.present();
  GLib.timeout_add(GLib.PRIORITY_DEFAULT, 350, () => {
    const bus = app.get_dbus_connection();
    player.export(bus, '/org/mpris/MediaPlayer2');
    Gio.bus_own_name_on_connection(bus, 'org.mpris.MediaPlayer2.spotify', Gio.BusNameOwnerFlags.NONE, null, null);
    return GLib.SOURCE_REMOVE;
  });
  GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 12, () => {
    app.quit();
    return GLib.SOURCE_REMOVE;
  });
});
app.run([]);
