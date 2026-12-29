import Gtk from 'gi://Gtk?version=4.0';
import Gdk from 'gi://Gdk?version=4.0';
import Adw from 'gi://Adw?version=1';
export function group(page, title, description = '') {
  const g = new Adw.PreferencesGroup({
    title,
    description
  });
  page.add(g);
  return g;
}
export function action(g, title, fn, subtitle = '', icon = null) {
  const row = new Adw.ActionRow({
    title,
    subtitle,
    activatable: true
  });
  if (icon) row.add_prefix(new Gtk.Image({
    icon_name: icon
  }));
  row.add_suffix(new Gtk.Image({
    icon_name: 'go-next-symbolic'
  }));
  row.connect('activated', fn);
  g.add(row);
  return row;
}
export function choice(g, title, values, current, fn) {
  const row = new Adw.ComboRow({
    title,
    model: Gtk.StringList.new(values),
    selected: Math.max(0, values.indexOf(current))
  });
  row.connect('notify::selected', () => fn(values[row.selected]));
  g.add(row);
  return row;
}
export function toggle(g, title, active, fn) {
  const row = new Adw.SwitchRow({
    title,
    active
  });
  row.connect('notify::active', () => fn(row.active));
  g.add(row);
  return row;
}
export function spin(g, title, value, min, max, fn) {
  const row = Adw.SpinRow.new_with_range(min, max, 1);
  row.title = title;
  row.value = value;
  row.connect('notify::value', () => fn(Math.round(row.value)));
  g.add(row);
  return row;
}
export function field(g, title, value, fn) {
  const row = new Adw.EntryRow({
    title,
    text: value || '',
    show_apply_button: true
  });
  row.connect('apply', () => fn(row.text.trim()));
  g.add(row);
}
export function colorRow(g, title, onChange) {
  const button = new Gtk.ColorDialogButton({
    dialog: new Gtk.ColorDialog({title, with_alpha: false}),
    tooltip_text: title,
    valign: Gtk.Align.CENTER
  });
  const reset = new Gtk.Button({
    icon_name: 'edit-undo-symbolic',
    tooltip_text: 'Reset ' + title.toLowerCase(),
    valign: Gtk.Align.CENTER
  });
  reset.add_css_class('flat');
  const row = new Adw.ActionRow({title, activatable_widget: button});
  row.add_suffix(button);
  row.add_suffix(reset);
  g.add(row);
  reset.connect('clicked', () => onChange(null));
  button.connect('notify::rgba', () => {
    const {red, green, blue} = button.rgba;
    const hex = [red, green, blue].map(channel =>
      Math.round(channel * 255).toString(16).padStart(2, '0')).join('');
    onChange('#' + hex);
  });
  return (value, custom) => {
    reset.sensitive = custom;
    const color = new Gdk.RGBA();
    color.parse(value);
    if (!button.rgba.equal(color)) button.rgba = color;
  };
}
export function subpage(win, title) {
  const page = new Adw.PreferencesPage();
  const toolbar = new Adw.ToolbarView();
  toolbar.add_top_bar(new Adw.HeaderBar());
  toolbar.set_content(page);
  const nav = new Adw.NavigationPage({
    title,
    child: toolbar
  });
  win.push_subpage(nav);
  return page;
}
