export const catalog = {
  music: ['Music', 'Media', 'Play, seek and explore the current record.', 'audio-x-generic-symbolic', '#ed958d', '#4c253d'],
  calendar: ['Calendar', 'Personal', 'Your month and desktop calendar agenda.', 'x-office-calendar-symbolic', '#feb785', '#58392f'],
  reminders: ['Reminders', 'Personal', 'Lists, priorities and daily progress.', 'view-list-symbolic', '#a9d9a2', '#2b4639'],
  notes: ['Sticky note', 'Personal', 'Write a quick note that stays on your desktop.', 'accessories-text-editor-symbolic', '#ffd574', '#624429'],
  quotes: ['Quotes', 'Personal', 'Shuffle offline quotes or your own collection.', 'format-text-italic-symbolic', '#dbc1ff', '#453658'],
  agents: ['Coding agents', 'Developer', 'Live session tiles for seven coding tools.', 'utilities-terminal-symbolic', '#9cbfff', '#283957'],
  clock: ['Clock', 'Personal', 'Local time, date and UTC with digital and analog faces.', 'preferences-system-time-symbolic', '#ffcb91', '#53364e'],
  clipboard: ['Clipboard', 'Personal', 'Keep ten recent copies in memory, with confidential masking.', 'edit-paste-symbolic', '#93deee', '#28495c'],
  sports: ['Match Score', 'Sports', 'Follow live cricket or football with player updates from Cricbuzz and ESPN.', 'emoji-activities-symbolic', '#84f1bc', '#175449'],
  infrastructure: ['Infrastructure', 'Developer', 'Health and availability of your systems.', 'network-server-symbolic', '#76dbd7', '#20494e']
};
export const themes = ['Vibrant', 'Light', 'Dark', 'Glass', 'OLED', 'Minimal'];
export const profiles = ['Eco', 'Balanced', 'Performance'];
// A separate key keeps a newly opened gallery from activating the old
// recorder in a Shell session that has not yet loaded the update.
export function migrateMusicBars(settings) {
  if (!settings.get_boolean('visualizer')) return;
  if (settings.get_user_value('music-bars') === null)
    settings.set_boolean('music-bars', true);
  settings.reset('visualizer');
}
export const sizes = [[240, 200], [304, 256], [424, 336]];
export const number = (v, min, max, fallback) => Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;
export const color = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
export const limits = {
  radius: [0, 64, 24],
  padding: [4, 40, 16],
  spacing: [0, 24, 8],
  fontSize: [10, 24, 14],
  weight: [100, 900, 500],
  opacity: [0, 100, 96],
  widgetOpacity: [10, 100, 100],
  shadow: [0, 48, 12],
  intensity: [0, 100, 18],
  border: [0, 5, 1],
  blur: [0, 48, 0],
  speed: [0, 600, 320],
  interval: [5, 86400, 60]
};
export function appearance(input = {}) {
  let out = {};
  for (const [key, range] of Object.entries(limits)) if (key in input) out[key] = number(input[key], ...range);
  for (const key of ['background', 'gradient', 'text', 'accent', 'shadowColor', 'borderColor']) if (color(input[key])) out[key] = input[key];
  if (/^[a-zA-Z0-9 -]{1,60}$/.test(input.font ?? '')) out.font = input.font;
  if (['Fade', 'Typewriter', 'None'].includes(input.quoteMotion)) out.quoteMotion = input.quoteMotion;
  if (['Vinyl', 'Compact', 'Album artwork', 'Gradient', 'Frosted glass', 'OLED'].includes(input.musicStyle)) out.musicStyle = input.musicStyle;
  if (['Digital', 'Analog'].includes(input.clockFace)) out.clockFace = input.clockFace;
  if (['System', '12h', '24h'].includes(input.clockFormat)) out.clockFormat = input.clockFormat;
  if (themes.includes(input.theme)) out.theme = input.theme;
  for (const key of ['hover', 'expand', 'spin', 'visible', 'timeTint']) if (typeof input[key] === 'boolean') out[key] = input[key];
  return out;
}
export function record(kind, id, x = 0, y = 0) {
  return {
    id,
    kind,
    x,
    y,
    w: 304,
    h: 256,
    monitor: '',
    workspace: -1,
    locked: false,
    style: {}
  };
}
export function defaults() {
  return {
    version: 1,
    items: [record('music', 'music', 0, 0), record('calendar', 'calendar', 320, 0), record('quotes', 'quotes', 0, 272)]
  };
}
export function parseLayout(raw) {
  if (!raw) return defaults();
  if (raw.length > 262144) throw Error('Layout exceeds 256 KiB');
  const v = JSON.parse(raw);
  if (v?.version !== 1 || !Array.isArray(v.items) || v.items.length > 64) throw Error('Unsupported layout');
  const ids = new Set();
  return {
    version: 1,
    items: v.items.map(i => {
      if (!i || !Object.hasOwn(catalog, i.kind) || !/^[a-zA-Z0-9_-]{1,64}$/.test(i.id) || typeof i.id !== 'string' || ids.has(i.id)) throw Error('Invalid widget record');
      ids.add(i.id);
      return {
        ...record(i.kind, i.id),
        x: number(i.x, 0, 32768, 0),
        y: number(i.y, 0, 32768, 0),
        w: number(i.w, 208, 2048, 304),
        h: number(i.h, 176, 2048, 256),
        monitor: typeof i.monitor === 'string' ? i.monitor.slice(0, 80) : '',
        workspace: number(i.workspace, -1, 63, -1),
        locked: i.locked === true,
        style: appearance(i.style || {})
      };
    })
  };
}
export function readLayout(settings) {
  try {
    return parseLayout(settings.get_string('layout'));
  } catch {
    return defaults();
  }
}
export function mutate(settings, fn) {
  const layout = readLayout(settings);
  // A rejected edit leaves both the saved value and undo history intact.
  if (fn(layout.items) === false) return;
  settings.set_string('layout', JSON.stringify(parseLayout(JSON.stringify(layout))));
}
export function intersect(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}
export function fit(rect, area, grid = 0) {
  const snap = n => grid ? Math.round(n / grid) * grid : Math.round(n);
  const w = Math.min(area.w, rect.w),
    h = Math.min(area.h, rect.h);
  return {
    x: Math.max(0, Math.min(area.w - w, snap(rect.x))),
    y: Math.max(0, Math.min(area.h - h, snap(rect.y))),
    w,
    h
  };
}
export function monthDays(year, month) {
  const start = new Date(year, month, 1);
  start.setDate(1 - (start.getDay() + 6) % 7);
  return Array.from({
    length: 42
  }, (_, n) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + n));
}
export function dayKey(d) {
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}
export function dict(settings, key) {
  try {
    const s = settings.get_string(key);
    const data = s.length <= 1000000 && JSON.parse(s);
    if (data && typeof data === 'object' && !Array.isArray(data)) return Object.assign(Object.create(null), data);
  } catch {}
  return Object.create(null);
}
export function store(settings, key, id, value) {
  const data = dict(settings, key);
  data[id] = value;
  const raw = JSON.stringify(data);
  if (raw.length > 1000000) throw Error('Storage limit reached');
  if (!settings.set_string(key, raw)) throw Error('Settings are read-only');
}
