import Adw from 'gi://Adw?version=1';
import Gtk from 'gi://Gtk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

if (GLib.getenv('GSETTINGS_BACKEND') !== 'memory')
  throw Error('Gallery action checks require isolated settings');
Adw.init();
const directory = Gio.File.new_for_path(ARGV[0]);
const { fillGallery } = await import(directory.resolve_relative_path('preferences/gallery.js').get_uri());
const source = Gio.SettingsSchemaSource.new_from_directory(
  directory.get_child('schemas').get_path(), Gio.SettingsSchemaSource.get_default(), false);
const settings = new Gio.Settings({settings_schema: source.lookup('org.gnome.shell.extensions.prism', false)});
settings.set_boolean('visualizer', true);
const window = new Adw.PreferencesWindow();
fillGallery(window, settings, directory.get_path());

function find(widget, matches) {
  if (matches(widget)) return widget;
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const match = find(child, matches);
    if (match) return match;
  }
  return null;
}

const bars = find(window, w => w instanceof Adw.SwitchRow && w.title === 'Music visualizer');
if (!bars.active || settings.get_boolean('visualizer')) throw Error('Legacy visualizer migration');
for (const enabled of [false, true, false]) {
  bars.active = enabled;
  if (settings.get_boolean('music-bars') !== enabled || settings.get_boolean('visualizer'))
    throw Error('New music bars must never activate the old visualizer');
}
print('PASS music visualizer migration and separate animation switch');
const automatic = find(window, w => w instanceof Adw.SwitchRow && w.title === 'Automatic power switching');
const manual = find(window, w => w instanceof Adw.ComboRow && w.title === 'Manual profile');
if (!automatic.active || manual.sensitive) throw Error('Expected automatic mode by default');
automatic.active = false;
if (settings.get_boolean('automatic-power') || !manual.sensitive) throw Error('Cannot select manual mode');
automatic.active = true;
if (!settings.get_boolean('automatic-power') || manual.sensitive) throw Error('Cannot resume automation');
const layout = () => settings.get_string('layout');
const music = () => JSON.parse(layout()).items.filter(item => item.kind === 'music');
const add = find(window, w => w instanceof Adw.ActionRow && w.title === 'Add Music');
add.emit('activated');
if (layout() !== '') throw Error('Adding a starter widget wrote a new layout');
// The first installed row is Music. Exercise both explicit desktop row actions.
find(window, w => w instanceof Gtk.Button && w.tooltip_text === 'Duplicate').emit('clicked');
if (music().length !== 2 || music()[0].id === music()[1].id) throw Error('Explicit Duplicate failed');
const saved = layout();
add.emit('activated');
if (layout() !== saved) throw Error('Add changed an existing multi-instance layout');
for (let remaining = 2; remaining > 0; remaining--) {
  const row = find(window, w => w instanceof Adw.ActionRow && w.title === 'Music');
  find(row, w => w instanceof Gtk.Button && w.tooltip_text === 'Remove').emit('clicked');
  if (music().length !== remaining - 1) throw Error('Remove did not remove one Music widget');
}
add.emit('activated');
if (music().length !== 1) throw Error('Could not add Music after removing the last instance');
const sticky = find(window, w => w instanceof Adw.ActionRow && w.title === 'Add Sticky note');
sticky.emit('activated');
const once = layout();
sticky.emit('activated');
if (once !== layout() || JSON.parse(layout()).items.filter(i => i.kind === 'notes').length !== 1)
  throw Error('Repeated Sticky note Add must keep exactly one instance');
const quoteRow = title => find(window, w => w instanceof Adw.ActionRow && w.title === title);
quoteRow('Add Clipboard').emit('activated');
quoteRow('Add Clipboard').emit('activated');
if (JSON.parse(layout()).items.filter(i => i.kind === 'clipboard').length !== 1 ||
    settings.get_boolean('clipboard-enabled')) throw Error('Adding Clipboard must not grant capture');
for (const [title, key] of [['Enable clipboard history','clipboard-enabled'],['Mask all copies','clipboard-mask-all']]) {
  const toggle = find(window, w => w instanceof Adw.SwitchRow && w.title === title);
  toggle.active = true;
  if (!settings.get_boolean(key)) throw Error('Clipboard control ' + key);
  toggle.active = false;
}
print('PASS Clipboard gallery and consent controls');
quoteRow('Add Match Score').emit('activated');
quoteRow('Add Match Score').emit('activated');
const sports = () => JSON.parse(layout()).items.filter(i => i.kind === 'sports');
if (sports().length !== 1 || settings.get_boolean('scores-enabled')) throw Error('Match Score add or consent');
quoteRow('Match Score').emit('activated');
const custom = find(window, w => w instanceof Adw.SwitchRow && w.title === 'Custom interval');
if (custom.active || find(window, w => w instanceof Adw.SpinRow && w.title === 'Seconds between updates').value !== 600)
  throw Error('Score updates should default to ten minutes');
custom.active = true;
find(window, w => w instanceof Adw.SpinRow && w.title === 'Seconds between updates').value = 45;
if (sports()[0].style.interval !== 45) throw Error('Score interval');
custom.active = false;
if ('interval' in sports()[0].style) throw Error('Automatic score interval');
window.pop_subpage();
print('PASS Match Score gallery, consent and refresh interval');
quoteRow('Add Clock').emit('activated');
quoteRow('Add Clock').emit('activated');
const clocks = () => JSON.parse(layout()).items.filter(i => i.kind === 'clock');
if (clocks().length !== 1) throw Error('Clock add must use duplicate protection');
quoteRow('Clock').emit('activated');
const opacity = title => find(window, w => w instanceof Adw.SpinRow && w.title === title);
opacity('Widget opacity (%)').value = 70;
opacity('Background opacity (%)').value = 0;
find(window, w => w instanceof Adw.ComboRow && w.title === 'Clock face').selected = 1;
find(window, w => w instanceof Adw.ComboRow && w.title === 'Time format').selected = 1;
const clockStyle = clocks()[0].style;
if (clockStyle.opacity !== 0 || clockStyle.widgetOpacity !== 70 || clockStyle.clockFormat !== '12h' ||
  clockStyle.clockFace !== 'Analog' || music()[0].style.widgetOpacity !== undefined)
  throw Error('Clock settings or per-card opacity failed');
window.pop_subpage();
print('PASS Clock gallery, independent opacity and face choices');
quoteRow('Quotes').emit('activated');
const pace = find(window, w => w instanceof Adw.SpinRow && w.title === 'Shuffle interval (seconds)');
if (pace.value !== 60) throw Error('Default quote interval');
pace.value = 15;
if (JSON.parse(layout()).items.find(i => i.kind === 'quotes').style.interval !== 15) throw Error('Custom quote interval');
quoteRow('Browse offline quotes').emit('activated');
const { loadLibrary } = await import(directory.resolve_relative_path('core/quoteLibrary.js').get_uri());
const { shuffle } = await import(directory.resolve_relative_path('core/quoteDeck.js').get_uri());
const rows = await loadLibrary(directory.get_path());
const more = find(window, w => w instanceof Gtk.Button && w.tooltip_text === 'More quotes');
more.emit('clicked');
if (!quoteRow(rows[8][1]) || quoteRow(rows[0][1])) throw Error('Quote pagination failed');
const search = find(window, w => w instanceof Gtk.SearchEntry && w.placeholder_text === 'Search quotes or authors');
search.text = rows[0][1];
search.emit('search-changed');
const first = rows[0];
quoteRow(first[1]).emit('activated');
const selected = JSON.parse(settings.get_string('content')).quotes;
if (!selected.paused || shuffle(rows, selected.seed, selected.round)[selected.index] !== first)
  throw Error('Selected quote does not match widget');
print('PASS Quotes editor interval, browse, search and paused desktop selection');
window.close();
print('PASS starter widget, intentional Duplicate, existing copies and re-add after removal');
