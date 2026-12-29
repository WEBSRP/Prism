import { selection } from './scoreSettings.js';
import { appearance, dict, parseLayout, profiles, readLayout, themes } from './model.js';
const string = (v, max = 200) => typeof v === 'string' ? v.slice(0, max) : '';
const array = (v, max) => Array.isArray(v) ? v.slice(0, max) : [];
const date = v => /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
const repeat = v => ['Daily', 'Weekly'].includes(v) ? v : 'Once';
function content(kind, v = {}) {
  if (!v || typeof v !== 'object') return {};
  if (kind === 'notes') return { text: Array.from(string(v.text, 8192)).slice(0, 4096).join('') };
  if (kind === 'sports') return selection(v);
  if (kind === 'music') return {
    source: string(v.source, 256),
    spotifyBackground: v.spotifyBackground !== false
  };
  if (kind === 'quotes') return {
    custom: array(v.custom, 100).filter(r => Array.isArray(r) && typeof r[1] === 'string').map(r => ['Personal', string(r[1], 500)]),
    favourites: array(v.favourites, 1106).map(t => string(t, 500)),
    paused: v.paused === true,
    seed: Number.isInteger(v.seed) ? v.seed >>> 0 : undefined,
    round: Number.isInteger(v.round) ? v.round | 0 : 0,
    category: string(v.category, 60),
    index: Number.isInteger(v.index) ? Math.max(0, v.index) : 0
  };
  if (kind === 'reminders') return {
    list: string(v.list, 80),
    tasks: array(v.tasks, 256).filter(t => t && t.id && t.title).map(t => ({
      id: string(t.id, 64),
      origin: string(t.origin, 64),
      edited: t.edited === true,
      title: string(t.title),
      done: t.done === true,
      list: string(t.list, 80),
      category: string(t.category, 80),
      due: date(t.due),
      priority: string(t.priority, 12),
      repeat: repeat(t.repeat)
    }))
  };
  if (kind === 'calendar') return {
    view: ['Week', 'Date'].includes(v.view) ? v.view : 'Month',
    events: array(v.events, 256).filter(e => e && date(e.day) && e.title && /^[a-zA-Z0-9_-]{1,64}$/.test(e.id)).map(e => ({
      id: e.id,
      title: string(e.title),
      day: e.day,
      calendar: string(e.calendar, 60),
      time: /^([01]\d|2[0-3]):[0-5]\d$/.test(e.time) ? e.time : '',
      repeat: repeat(e.repeat)
    }))
  };
  return {};
}
export function exportBackup(s) {
  const layout = readLayout(s),
    stored = dict(s, 'content');
  const data = Object.fromEntries(layout.items.map(i => [i.id, content(i.kind, stored[i.id])]));
  return {
    format: 'prism-backup',
    version: 1,
    layout,
    data,
    presets: dict(s, 'presets'),
    theme: s.get_string('theme'),
    automaticPower: s.get_boolean('automatic-power'),
    profile: s.get_string('profile'),
    grid: s.get_int('grid'),
    margin: s.get_int('margin')
  };
}
export function decodeBackup(raw, uuid) {
  if (raw.length > 1800000) throw Error('Backup exceeds size limit');
  const b = JSON.parse(raw);
  if (b?.format !== 'prism-backup' || b.version !== 1 || !b.layout) throw Error('Unsupported Prism backup');
  const layout = parseLayout(JSON.stringify(b.layout)),
    data = Object.create(null);
  for (const item of layout.items) {
    const v = b.data?.[item.id];
    item.id = uuid();
    data[item.id] = content(item.kind, v);
  }
  const presets = Object.create(null);
  for (const [name, preset] of Object.entries(b.presets || {}).slice(0, 128)) if (name.length <= 60 && preset && typeof preset === 'object') presets[name] = appearance(preset);
  if (JSON.stringify(data).length > 1000000) throw Error('Content exceeds storage limit');
  return {
    layout,
    data,
    presets,
    theme: themes.includes(b.theme) ? b.theme : 'Vibrant',
    automaticPower: typeof b.automaticPower === 'boolean' ? b.automaticPower : undefined,
    profile: profiles.includes(b.profile) ? b.profile : 'Balanced',
    grid: Number.isInteger(b.grid) ? Math.max(0, Math.min(128, b.grid)) : 16,
    margin: Number.isInteger(b.margin) ? Math.max(0, Math.min(96, b.margin)) : 16
  };
}
