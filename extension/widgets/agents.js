import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import { label, box } from '../core/ui.js';
import { active, attention, statuses, staleAfter, sessionView } from '../core/agentSessions.js';
import { rgba } from '../core/theme.js';

const brands = {
  codex: ['Codex', '#83ecd1'], claude: ['Claude', '#ff9b74'],
  gemini: ['Gemini', '#93b9ff'], cursor: ['Cursor', '#edf3ff'],
  antigravity: ['Antigravity', '#89cdff'], opencode: ['OpenCode', '#f0e7d0'],
  copilot: ['Copilot', '#c9affe']
};
const now = () => Math.floor(Date.now() / 1000);

export function start(card, scope) {
  card.sessions = [];
  card.agentView = sessionView([], now());
  card.arrivals = new Set();
  if (!card.settings.get_boolean('agents-enabled')) return;
  const file = Gio.File.new_for_path(GLib.build_filenamev([GLib.get_user_state_dir(), 'prism', 'activity.json']));
  // Install the monitor only once its parent exists, including on a fresh login.
  file.get_parent().make_directory_async(GLib.PRIORITY_LOW, scope.cancel, (parent, result) => {
    try {
      parent.make_directory_finish(result);
    } catch (error) {
      if (!error.matches(Gio.io_error_quark(), Gio.IOErrorEnum.EXISTS)) return;
    }
    if (!scope.active) return;
    try {
      observe(card, scope, file);
    } catch (error) {
      card.fail(error);
    }
  });
}

function observe(card, scope, file) {
  const monitor = file.monitor_file(Gio.FileMonitorFlags.WATCH_MOVES, scope.cancel);
  scope.own(() => monitor.cancel());
  let queued = false, generation = 0, initialized = false, timer;
  function display(rows) {
    if (timer) {
      timer();
      scope.cleanups.delete(timer);
      timer = null;
    }
    const time = now();
    const previous = new Map(card.sessions.map(r => [r.key, r]));
    const { current, recent, next } = card.agentView = sessionView(rows, time);
    card.sessions = [...current, ...recent];
    card.arrivals.clear();
    for (const row of current) {
      const old = previous.get(row.key);
      if (!old) card.arrivals.add(row.key);
      if (initialized && row.status === 'Turn finished' && old?.time !== row.time &&
          card.settings.get_boolean('notifications'))
        card.message(brands[row.agent][0] + ' finished a turn in ' + (row.project || 'a local project'));
    }
    initialized = true;
    if (Number.isFinite(next)) timer = scope.later((next - time) * 1000, () => {
      timer = null;
      display(card.sessions);
    });
    card.draw();
  }
  function load() {
    const gen = ++generation;
    file.read_async(GLib.PRIORITY_LOW, scope.cancel, (f, result) => {
      let stream;
      try {
        stream = f.read_finish(result);
      } catch {
        if (scope.active && gen === generation) display([]);
        return;
      }
      stream.read_bytes_async(131073, GLib.PRIORITY_LOW, scope.cancel, (s, res) => {
        let rows = [];
        try {
          const bytes = s.read_bytes_finish(res);
          if (bytes.get_size() > 131072) throw Error('Large snapshot');
          const raw = JSON.parse(new TextDecoder().decode(bytes.get_data()));
          if (Array.isArray(raw)) rows = raw.slice(0, 32).filter(r =>
            r && typeof r.agent === 'string' && Object.hasOwn(brands, r.agent) &&
            /^[a-f0-9]{24}$/.test(r.key) && statuses.includes(r.status) &&
            typeof r.project === 'string' && r.project.length <= 192 &&
            Number.isSafeInteger(r.time) && r.time <= now() + 60);
        } catch {
          rows = [];
        } finally {
          s.close_async(GLib.PRIORITY_LOW, null, null);
        }
        if (scope.active && gen === generation) display(rows);
      });
    });
  }
  scope.on(monitor, 'changed', () => {
    if (queued) return;
    queued = true;
    scope.later(100, () => {
      queued = false;
      load();
    });
  });
  load();
}

function mark(card, agent, size) {
  return new St.Icon({
    gicon: new Gio.FileIcon({file: Gio.File.new_for_path(card.path + '/assets/agents/' + agent + '.svg')}),
    icon_size: size, y_align: Clutter.ActorAlign.CENTER
  });
}

export function header(card, row) {
  if (card.agentView?.count) row.add_child(label(card.agentView.count + ' active', 'prism-count'));
}

export function render(card, body) {
  const enabled = card.settings.get_boolean('agents-enabled');
  const { current, recent } = card.agentView || {current: [], recent: []};
  const rows = enabled ? (card.expanded ? card.sessions : current) : [];
  const historyOnly = enabled && recent.length > 0;
  if (!rows.length) {
    const tray = box(false, 9);
    tray.x_align = Clutter.ActorAlign.CENTER;
    tray.style = card.frame.tight ? 'spacing:5px;padding:4px 0;' : 'spacing:9px;padding:12px 0;';
    for (const agent of Object.keys(brands)) tray.add_child(mark(card, agent, card.frame.tight ? 17 : 20));
    body.add_child(tray);
    body.add_child(label(historyOnly ? 'No current activity' : enabled ? 'No open sessions' : 'Connect a CLI', 'prism-track'));
    const hint = label(historyOnly ? 'Expand to see recent sessions.' : enabled ? 'Start a connected agent to see it here.' : 'Enable local hook activity in Integrations.', 'prism-meta', true);
    hint.style = 'text-align:center;';
    body.add_child(hint);
    return;
  }
  card.frame.pages('sessions', rows, row => {
    const [name, color] = brands[row.agent];
    const tile = box(false, 10);
    tile.style = 'background-color:#141b2b;background-gradient-direction:horizontal;background-gradient-start:' +
      rgba(color, .19) + ';background-gradient-end:rgba(255,255,255,.03);color:#f6f8ff;padding:9px 11px;border-radius:15px;spacing:10px;';
    if (card.frame.tight) tile.style += 'padding:5px 7px;spacing:6px;';
    tile.add_child(mark(card, row.agent, card.frame.tight ? 20 : 27));
    const details = box(true, 2);
    details.x_expand = true;
    const top = box(false, 6);
    const brand = label(name, 'prism-agent-name');
    brand.style = 'color:' + color + ';';
    top.add_child(brand);
    const project = label(row.project || 'Local session', 'prism-meta');
    project.opacity = 185;
    top.add_child(project);
    details.add_child(top);
    const stale = now() >= row.time + staleAfter;
    const status = label(stale ? 'Last seen · ' + row.status :
      row.status + (active.includes(row.status) ? '…' : ''), 'prism-meta');
    status.style = 'color:' + (attention.includes(row.status) ? '#ffca82' : '#f0f4ff') + ';';
    details.add_child(status);
    if (card.expanded) {
      const stamp = new Date(row.time * 1000).toLocaleTimeString();
      const duration = Number.isSafeInteger(row.started) && row.started <= row.time ?
        '   ·   ' + Math.floor((row.time - row.started) / 60) + ' min at event' : '';
      details.add_child(label('Last event  ' + stamp + duration, 'prism-meta'));
    }
    tile.add_child(details);
    const dot = new St.Widget({width: 7, height: 7, y_align: Clutter.ActorAlign.CENTER,
      style: 'border-radius:4px;background-color:' + (attention.includes(row.status) ? '#ffbe71' : color) + ';'});
    dot.opacity = !stale && active.includes(row.status) ? 255 : 105;
    tile.add_child(dot);
    if (card.arrivals?.delete(row.key) && card.motion && tile.ease) {
      tile.opacity = 70;
      tile.translation_y = 7;
      const id = tile.connect('notify::mapped', () => {
        if (!tile.mapped) return;
        tile.disconnect(id);
        tile.ease({opacity: 255, translation_y: 0, duration: card.item.style.speed ?? 240,
          mode: Clutter.AnimationMode.EASE_OUT_CUBIC});
      });
    }
    if (row !== recent[0]) return tile;
    const group = box(true, 3);
    group.add_child(label('RECENT', 'prism-caption'));
    group.add_child(tile);
    return group;
  }, rows[0].key);
}
