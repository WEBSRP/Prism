import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { fillGallery } from './preferences/gallery.js';
import { showDesktopStatus } from './preferences/desktopStatus.js';

const directory = Gio.File.new_for_uri(import.meta.url).get_parent();
const source = Gio.SettingsSchemaSource.new_from_directory(
  directory.get_child('schemas').get_path(), Gio.SettingsSchemaSource.get_default(), false);
const settings = new Gio.Settings({
  settings_schema: source.lookup('org.gnome.shell.extensions.prism', false)
});

GLib.set_application_name('Prism');
const app = new Adw.Application({application_id: 'local.widgetkit.Prism'});
app.connect('activate', () => {
  if (app.active_window) {
    app.active_window.present();
    return;
  }
  const window = new Adw.PreferencesWindow({application: app, icon_name: app.application_id});
  fillGallery(window, settings, directory.get_path(), page => showDesktopStatus(window, page));
  window.present();
});
app.run([]);
