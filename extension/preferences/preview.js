import Gtk from 'gi://Gtk?version=4.0';
import Gdk from 'gi://Gdk?version=4.0';
import { catalog } from '../core/model.js';
import { backgroundOpacity, border, palette, rgba, shadow } from '../core/theme.js';
let sequence = 0;
export function preview(kind, style, theme) {
  const name = 'prism-preview-' + ++sequence,
    widget = new Gtk.Box({
      spacing: 14,
      margin_top: 8,
      margin_bottom: 10,
      height_request: 90
    });
  widget.add_css_class(name);
  const icon = new Gtk.Image({
    icon_name: catalog[kind][3],
    pixel_size: 32
  });
  const words = new Gtk.Box({
    orientation: Gtk.Orientation.VERTICAL,
    valign: Gtk.Align.CENTER,
    spacing: 4
  });
  const category = new Gtk.Label({
    label: catalog[kind][1].toUpperCase(),
    xalign: 0
  });
  category.add_css_class('caption-heading');
  const title = new Gtk.Label({
    label: catalog[kind][0],
    xalign: 0
  });
  title.add_css_class('title-2');
  words.append(category);
  words.append(title);
  widget.append(icon);
  widget.append(words);
  const provider = new Gtk.CssProvider(),
    display = Gdk.Display.get_default();
  const apply = (s, t) => {
    const [bg, end, fg, accent] = palette(kind, t, s);
    const alpha = backgroundOpacity(s, t) / 100;
    widget.opacity = (s.widgetOpacity ?? 100) / 100;
    provider.load_from_string('.' + name + ' {background:linear-gradient(120deg,' + rgba(bg, alpha) + ',' + rgba(end, alpha) + ');color:' + fg + ';border:' + border(s, fg) + ';box-shadow:' + shadow(s) + ';border-radius:' + (s.radius ?? 24) + 'px;padding:' + (s.padding ?? 18) + 'px;font-family:"' + (s.font || 'Cantarell') + '";font-size:' + (s.fontSize ?? 14) + 'px;} .' + name + ' image {color:' + accent + ';}');
  };
  apply(style, theme);
  widget.connect('realize', () => Gtk.StyleContext.add_provider_for_display(display, provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION));
  widget.connect('unrealize', () => Gtk.StyleContext.remove_provider_for_display(display, provider));
  return {
    widget,
    apply
  };
}
