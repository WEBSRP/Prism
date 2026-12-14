import Gtk from 'gi://Gtk?version=4.0';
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
