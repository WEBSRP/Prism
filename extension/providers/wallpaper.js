import Gio from 'gi://Gio';
import { artwork } from './artwork.js';
import { color } from '../core/model.js';
export function wallpaper(engine, life) {
  const bg = new Gio.Settings({
    schema_id: 'org.gnome.desktop.background'
  });
  let cancel;
  const apply = value => {
    if (engine.wallColor === value) return;
    engine.wallColor = value;
    for (const card of engine.cards.values()) card.draw();
  };
  const load = () => {
    cancel?.();
    const dark = engine.interface.get_string('color-scheme') === 'prefer-dark';
    const uri = bg.get_string(dark ? 'picture-uri-dark' : 'picture-uri') || bg.get_string('picture-uri');
    const fallback = bg.get_string('primary-color');
    apply(color(fallback) ? fallback : null);
    if (uri.startsWith('file://')) cancel = artwork({
      path: engine.extension.path
    }, uri, false, true, art => {
      if (life.active && color(art.accent)) apply(art.accent);
    });
  };
  life.on(bg, 'changed', load);
  life.on(engine.interface, 'changed::color-scheme', load);
  life.own(() => {
    cancel?.();
    apply(null);
  });
  load();
}
