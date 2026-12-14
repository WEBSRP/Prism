import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
export function box(vertical = false, spacing = 8) {
  return new St.BoxLayout({
    vertical,
    style: 'spacing: ' + spacing + 'px;'
  });
}
export function label(text, cls = '', wrap = false) {
  const l = new St.Label({
    text: String(text ?? ''),
    style_class: cls,
    y_align: Clutter.ActorAlign.CENTER
  });
  l.clutter_text.line_wrap = wrap;
  if (wrap) l.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
  l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
  return l;
}
export function button(name, fn, icon = null) {
  const b = new St.Button({
    style_class: 'prism-button',
    can_focus: true,
    accessible_name: name
  });
  b.set_child(icon ? new St.Icon({
    icon_name: icon,
    icon_size: 16
  }) : label(name));
  b.connect('clicked', () => {
    try {
      fn();
    } catch (e) {
      console.error(e);
    }
  });
  return b;
}
export function entry(hint, value, fn) {
  const e = new St.Entry({
    hint_text: hint,
    text: value,
    can_focus: true,
    style_class: 'prism-entry'
  });
  e.clutter_text.connect('activate', () => fn(e.get_text().trim()));
  return e;
}
