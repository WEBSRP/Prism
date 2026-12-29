import { defaultInterval } from '../core/scoreSettings.js';
import { appearance, catalog, dict, limits, mutate, readLayout, sizes, store, themes } from '../core/model.js';
import { action, choice, colorRow, field, group, spin, subpage, toggle } from './controls.js';
import { backgroundOpacity, palette } from '../core/theme.js';
import { preview } from './preview.js';
import { browseQuotes, importQuotes } from './quotes.js';
import { management } from './management.js';
import Adw from 'gi://Adw?version=1';
export function edit(win, s, id, path) {
  const current = () => readLayout(s).items.find(i => i.id === id),
    item = current();
  if (!item) return;
  const page = subpage(win, catalog[item.kind][0]);
  const summary = group(page, 'Appearance');
  const p = preview(item.kind, item.style, s.get_string('theme'));
  summary.add(p.widget);
  const set = patch => {
    if (!current()) return;
    mutate(s, items => Object.assign(items.find(i => i.id === id), patch));
    p.apply(current().style, s.get_string('theme'));
  };
  const style = (key, val) => set({
    style: appearance({
      ...current()?.style,
      [key]: val
    })
  });
  const info = msg => win.add_toast(new Adw.Toast({
    title: msg
  }));
  const widgetAlpha = spin(summary, 'Widget opacity (%)', item.style.widgetOpacity ?? 100, 10, 100, v => {
    if (!syncing) style('widgetOpacity', v);
  });
  const surfaceAlpha = spin(summary, 'Background opacity (%)', backgroundOpacity(item.style, s.get_string('theme')), 0, 100, v => {
    if (!syncing) style('opacity', v);
  });
  let syncing = false;
  const themeNames = ['Global', ...themes];
  const theme = choice(summary, 'Theme', themeNames, item.style.theme || 'Global', v => {
    if (syncing) return;
    style('theme', v);
    syncAppearance();
  });
  if (item.kind === 'clock') {
    choice(summary, 'Clock face', ['Digital', 'Analog'], item.style.clockFace || 'Digital', v => style('clockFace', v));
    choice(summary, 'Time format', ['System', '12h', '24h'], item.style.clockFormat || 'System', v => style('clockFormat', v));
  }
  if (item.kind === 'music') {
    choice(summary, 'Player style', ['Vinyl', 'Compact', 'Album artwork', 'Gradient', 'Frosted glass', 'OLED'], item.style.musicStyle || 'Vinyl', v => style('musicStyle', v));
    const playback = group(page, 'Playback');
    const background = toggle(playback, 'Play Spotify in the background',
      dict(s, 'content')[id]?.spotifyBackground !== false, enabled => {
        if (current()) store(s, 'content', id, {...dict(s, 'content')[id], spotifyBackground: enabled});
      });
    background.subtitle = 'Open player resumes Spotify without raising its window. A new Spotify window starts minimized.';
  }
  if (item.kind === 'quotes') {
    const g = group(page, 'Quote collection', 'Shuffle the offline collection. Play or pause on the widget and tap its interval to change the pace.');
    action(g, 'Browse offline quotes', () => browseQuotes(win, s, id, path), 'Search by quote or author', 'system-search-symbolic');
    spin(g, 'Shuffle interval (seconds)', item.style.interval ?? limits.interval[2], limits.interval[0], limits.interval[1], v => style('interval', v));
    action(g, 'Import personal quotes', () => importQuotes(win, s, id), 'Plain text or a JSON array of strings');
    choice(g, 'Transition', ['Fade', 'Typewriter', 'None'], item.style.quoteMotion || 'Fade', v => style('quoteMotion', v));
    toggle(g, 'Time-based colours', !!item.style.timeTint, v => style('timeTint', v));
  }
  const geometry = group(page, 'Layout');
  choice(geometry, 'Size', ['Custom', 'Small', 'Medium', 'Large'], 'Custom', v => {
    const pair = sizes[['Small', 'Medium', 'Large'].indexOf(v)];
    if (pair) set({
      w: pair[0],
      h: pair[1]
    });
  });
  for (const [k, title, min, max] of [['w', 'Width', 208, 2048], ['h', 'Height', 176, 2048], ['x', 'Horizontal position', 0, 32768], ['y', 'Vertical position', 0, 32768], ['workspace', 'Workspace (−1 for all, 0 for first)', -1, 63]]) spin(geometry, title, item[k], min, max, v => set({
    [k]: v
  }));
  field(geometry, 'Monitor connector (empty for primary)', item.monitor, v => set({
    monitor: v
  }));
  toggle(geometry, 'Lock position', item.locked, v => set({
    locked: v
  }));
  toggle(geometry, 'Show on desktop', item.style.visible !== false, v => style('visible', v));
  const surface = group(page, 'Surface and typography');
  const swatches = {};
  const colorTitles = {
    background: 'Surface colour',
    gradient: 'Gradient end',
    text: 'Text colour',
    accent: 'Accent colour',
    borderColor: 'Border colour',
    shadowColor: 'Shadow colour'
  };
  for (const [key, title] of Object.entries(colorTitles)) {
    swatches[key] = colorRow(surface, title, value => {
      if (syncing) return;
      style(key, value);
      syncAppearance();
    });
  }
  function syncAppearance(saved = current()?.style || {}) {
    const globalTheme = s.get_string('theme');
    const [background, gradient, text, accent] = palette(item.kind, globalTheme, saved);
    const colors = {background, gradient, text, accent,
      borderColor: saved.borderColor || text,
      shadowColor: saved.shadowColor || '#000000'
    };
    syncing = true;
    theme.selected = themeNames.indexOf(saved.theme || 'Global');
    widgetAlpha.value = saved.widgetOpacity ?? 100;
    surfaceAlpha.value = backgroundOpacity(saved, globalTheme);
    for (const [key, update] of Object.entries(swatches)) update(colors[key], !!saved[key]);
    syncing = false;
  }
  syncAppearance(item.style);
  field(surface, 'Font family', item.style.font, v => style('font', v));
  const names = {
    radius: 'Corner radius',
    padding: 'Padding',
    spacing: 'Internal spacing',
    fontSize: 'Font size',
    weight: 'Font weight',
    shadow: 'Shadow softness',
    intensity: 'Shadow intensity (%)',
    border: 'Border width',
    blur: 'Background blur radius',
    speed: 'Interaction duration (ms)',
    interval: 'Refresh interval (seconds)'
  };
  for (const [k, [min, max, def]] of Object.entries(limits)) {
    if (['opacity', 'widgetOpacity'].includes(k) || (k === 'interval' && item.kind !== 'infrastructure')) continue;
    spin(surface, names[k], item.style[k] ?? def, min, max, v => style(k, v));
  }
  for (const [k, title] of [['hover', 'Highlight on hover'], ['expand', 'Allow expansion'], ...(item.kind === 'music' ? [['spin', 'Rotate playing record']] : [])]) toggle(surface, title, item.style[k] !== false, v => style(k, v));
  if (item.kind === 'sports') {
    const scores = group(page, 'Live scores', 'Automatic updates default to 10 minutes. Pause on the card for manual refresh only. Eco and API limits may extend shorter intervals.');
    const custom = toggle(scores, 'Custom interval', !!item.style.interval, enabled => {
      if (enabled) style('interval', seconds.value);
      else {
        const {interval, ...rest} = current().style;
        set({style: rest});
      }
    });
    const seconds = spin(scores, 'Seconds between updates', Math.max(12, item.style.interval ?? defaultInterval), 12, limits.interval[1],
      v => style('interval', v));
    seconds.sensitive = custom.active;
    custom.connect('notify::active', () => seconds.sensitive = custom.active);
  }
  const presets = group(page, 'Saved appearances');
  field(presets, 'Save current appearance as', '', v => {
    if (v) {
      store(s, 'presets', v.slice(0, 60), current().style);
      info('Appearance saved');
    }
  });
  for (const [name, preset] of Object.entries(dict(s, 'presets'))) action(presets, name, () => {
    set({
      style: appearance(preset)
    });
    syncAppearance();
    info('Appearance applied');
  });
  action(presets, 'Reset appearance', () => {
    set({
      style: {}
    });
    syncAppearance();
    info('Default appearance restored');
  });
  if (item.kind === 'infrastructure') {
    const g = group(page, 'Monitoring target', 'Saving enables checks on the selected target. SSH uses an existing trusted alias. AWS uses the current CLI profile.');
    const config = dict(s, 'targets')[id] || {
      kind: 'local',
      target: ''
    };
    let {
      kind,
      target
    } = config;
    choice(g, 'Provider', ['local', 'http', 'ssh', 'docker', 'wireguard', 'ec2', 'rds'], kind, v => {
      kind = v;
    });
    field(g, 'URL, resource ID or SSH alias', target, v => {
      target = v;
      info('Target ready to save');
    });
    action(g, 'Save monitoring target', () => {
      if (kind === 'http' ? !/^https?:\/\/[^@?#\s]+$/.test(target) : kind !== 'local' && !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,126}$/.test(target)) return info('Enter a valid target first');
      store(s, 'targets', id, {
        kind,
        target: kind === 'local' ? '' : target
      });
      info('Monitoring target saved');
    });
    management(win, page, s, id, path);
  }
}
