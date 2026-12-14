import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import GdkPixbuf from 'gi://GdkPixbuf?version=2.0';

const id = 'local.widgetkit.Prism';
const entry = Gio.DesktopAppInfo.new(id + '.desktop');
if (ARGV[0] === 'absent') {
  if (entry) throw Error('Uninstalled launcher still discoverable');
} else {
  if (entry?.get_name() !== 'Prism' || !entry.should_show())
    throw Error('Prism is missing from GNOME Applications');
  if (!entry.get_icon().get_names().includes(id))
    throw Error('Wrong desktop icon name');
  const theme = new Gtk.IconTheme();
  theme.set_theme_name('hicolor');
  theme.set_search_path([GLib.get_user_data_dir() + '/icons', '/usr/share/icons']);
  const icon = theme.lookup_icon(id, null, 64, 1, Gtk.TextDirection.NONE, 0);
  const expected = Gio.File.new_for_path(GLib.get_user_data_dir() + '/icons/hicolor/scalable/apps/' + id + '.svg');
  if (!icon?.get_file()?.equal(expected)) throw Error('The installed icon did not resolve');
  const pixbuf = GdkPixbuf.Pixbuf.new_from_file_at_scale(expected.get_path(), 64, 64, true);
  if (pixbuf.width !== 64 || pixbuf.height !== 64) throw Error('SVG rendering failed');
  if (!entry.launch([], null)) throw Error('GLib could not launch Prism');
}
