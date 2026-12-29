import St from 'gi://St';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import { getLoginManager } from 'resource:///org/gnome/shell/misc/loginManager.js';
import { wallpaper } from '../providers/wallpaper.js';
import { PowerPolicy } from './power.js';
import { watchPower } from '../providers/power.js';
import { History } from './history.js';
import { Card } from './card.js';
import { Scope } from './scope.js';
import { WorkspaceSwitch } from './workspaceSwitch.js';
import { Placement } from './placement.js';
import { readLayout, mutate, dict, store, fit, intersect, migrateMusicBars } from './model.js';
export class Engine {
  constructor(extension) {
    this.extension = extension;
    this.settings = extension.getSettings();
    this.scope = new Scope();
    this.content = dict(this.settings, 'content');
    this.interface = new Gio.Settings({
      schema_id: 'org.gnome.desktop.interface'
    });
    this.cards = new Map();
    this.connectors = new Map();
    this.layoutHistory = new History(this.settings);
    this.menus = new PopupMenu.PopupMenuManager(this);
  }
  mount() {
    migrateMusicBars(this.settings);
    const parent = Main.layoutManager._backgroundGroup;
    if (!parent) throw Error('GNOME desktop background layer unavailable');
    this.layer = new St.Widget({
      layout_manager: new Clutter.FixedLayout(),
      reactive: false
    });
    parent.add_child(this.layer);
    this.scope.on(this.settings, 'changed', (_s, k) => {
      if (k === 'layout') {
        this.end(false);
        this.reconcile();
      } else if (k === 'content') {
        this.content = dict(this.settings, 'content');
        for (const c of this.cards.values()) {
          const next = JSON.stringify(c.data);
          if (next !== c.lastData) {
            c.lastData = next;
            c.draw();
          }
        }
      } else if (['theme', 'edit', 'locked', 'notifications'].includes(k)) {
        for (const card of this.cards.values()) card.draw();
      } else if (k === 'clipboard-enabled' || k === 'clipboard-mask-all') {
        if (this.settings.get_boolean('clipboard-mask-all')) this.clipboard?.history.protectAll();
        for (const card of this.cards.values()) if (card.item.kind === 'clipboard') {
          card.module?.lock(card);
          card.draw();
        }
        this.syncClipboard();
      } else if (k === 'automatic-power') {
        this.powerPolicy?.update(this.settings.get_boolean(k) ? this.powerMode : null);
      } else if (k === 'profile' && this.autoProfile) {
        // The stored manual selection will be restored when automation is off.
        return;
      } else if (k === 'music-bars') {
        for (const card of this.cards.values()) if (card.item.kind === 'music') card.draw();
      } else if (['profile', 'remote-art', 'agents-enabled', 'targets'].includes(k)) {
        this.restart(k);
      } else if (k === 'margin' || k === 'wallpaper-tint') {
        this.sync();
      }
    });
    this.reconcile();
  }
  restart(key) {
    if (key === 'targets') this.grants = null;
    const affected = {
      targets: 'infrastructure',
      'agents-enabled': 'agents',
      'remote-art': 'music'
    }[key];
    for (const c of this.cards.values()) if (!affected || c.item.kind === affected) {
      c.backgroundMonitoring(false);
      c.suspend();
      if (key === 'targets') {
        c.result = null;
        c.lastSuccess = null;
        c.history = [];
        c.stale = false;
      }
    }
    this.sync();
  }
  get profile() {
    return this.autoProfile ?? (this.eco ? 'Eco' : this.settings.get_string('profile'));
  }
  refreshProfile() {
    for (const card of this.cards.values()) {
      if (!card.motion) card.resetTransform();
      card.draw();
    }
  }
  watch() {
    const s = this.watchers = new Scope(),
      lm = Main.layoutManager;
    const queue = () => {
      if (this.queued) return;
      this.queued = true;
      s.later(45, () => {
        this.queued = false;
        this.sync();
      });
    };
    s.on(lm, 'monitors-changed', () => {
      this.end(false);
      this.monitorNames(s);
      queue();
    });
    s.on(global.display, 'workareas-changed', queue);
    for (const signal of ['restacked', 'in-fullscreen-changed', 'notify::focus-window']) s.on(global.display, signal, queue);
    for (const signal of ['size-change', 'size-changed', 'minimize', 'unminimize', 'destroy']) s.on(global.window_manager, signal, queue);
    s.on(global.workspace_manager, 'active-workspace-changed', queue);
    this.switches = new WorkspaceSwitch(lm.uiGroup, s, () => this.sync());
    s.on(Main.sessionMode, 'updated', () => this.sync());
    s.on(Main.overview, 'showing', () => {
      this.overview = true;
      this.sync();
    });
    s.on(Main.overview, 'hidden', () => {
      this.overview = false;
      this.sync();
    });
    this.overview = Main.overview.visible;
    s.on(this.interface, 'changed::enable-animations', () => {
      for (const c of this.cards.values()) {
        if (!c.motion) c.resetTransform();
        c.draw();
      }
    });
    const login = getLoginManager();
    s.on(login, 'prepare-for-sleep', (_m, sleep) => {
      this.sleep = sleep;
      this.sync();
    });
    // DisplayConfig emits a D-Bus property change for power-off and wake.
    this.busProxy(s, Gio.BusType.SESSION, 'org.gnome.Mutter.DisplayConfig', '/org/gnome/Mutter/DisplayConfig', 'PowerSaveMode', v => {
      this.screenOff = typeof v === 'number' && v > 0;
      this.sync();
    });
    this.powerPolicy = new PowerPolicy(s, (profile, off) => {
      const wasOff = this.powerOff;
      const previous = this.profile;
      this.autoProfile = profile;
      this.powerOff = off;
      if (off) {
        this.clipboard?.capture(false);
        this.end(false);
        this.switches?.clear();
        this.wallScope?.close();
        this.wallScope = null;
        for (const card of this.cards.values()) {
          card.backgroundMonitoring(false);
          card.suspend();
        }
      } else if (wasOff) this.sync();
      else if (previous !== this.profile) this.refreshProfile();
    }, () => Main.notify('Prism · Low battery', 'Plug in within one minute to keep desktop widgets running.'));
    watchPower(s, mode => {
      this.powerMode = mode;
      this.powerPolicy.update(this.settings.get_boolean('automatic-power') ? mode : null);
    });
    s.own(() => {
      this.powerPolicy = null;
      this.autoProfile = this.powerMode = null;
      this.powerOff = false;
    });
    this.busProxy(s, Gio.BusType.SYSTEM, 'org.freedesktop.UPower.PowerProfiles', '/org/freedesktop/UPower/PowerProfiles', 'ActiveProfile', v => {
      const previous = this.profile;
      this.eco = v === 'power-saver';
      if (previous !== this.profile) this.refreshProfile();
    });
    this.monitorNames(s);
  }
  busProxy(s, type, name, path, property, changed) {
    Gio.DBusProxy.new_for_bus(type, Gio.DBusProxyFlags.DO_NOT_AUTO_START, null, name, path, name, s.cancel, (_o, r) => {
      let p;
      try {
        p = Gio.DBusProxy.new_for_bus_finish(r);
      } catch {
        return;
      }
      if (!s.active) return;
      const apply = () => changed(p.get_cached_property(property)?.deepUnpack());
      s.on(p, 'g-properties-changed', apply);
      apply();
    });
  }
  async monitorNames(s) {
    const gen = this.monitorGeneration = (this.monitorGeneration || 0) + 1;
    let connection;
    try {
      connection = await new Promise((resolve, reject) => Gio.bus_get(Gio.BusType.SESSION, s.cancel, (_o, r) => {
        try {
          resolve(Gio.bus_get_finish(r));
        } catch (e) {
          reject(e);
        }
      }));
    } catch {
      return;
    }
    if (!s.active) return;
    connection.call('org.gnome.Mutter.DisplayConfig', '/org/gnome/Mutter/DisplayConfig', 'org.gnome.Mutter.DisplayConfig', 'GetCurrentState', null, null, Gio.DBusCallFlags.NO_AUTO_START, 2000, s.cancel, (bus, res) => {
      try {
        const [,, logical] = bus.call_finish(res).recursiveUnpack();
        if (!s.active || gen !== this.monitorGeneration) return;
        this.connectors = new Map(logical.map(([x, y, _scale, _rotation, _primary, specs]) => [[x, y].join(','), specs[0][0]]));
        this.sync();
      } catch {}
    });
  }
  areas() {
    const m = this.settings.get_int('margin');
    return Main.layoutManager.monitors.map(mon => {
      const r = Main.layoutManager.getWorkAreaForMonitor(mon.index);
      return {
        id: this.connectors.get([mon.x, mon.y].join(',')) || String(mon.index),
        index: mon.index,
        x: r.x + m,
        y: r.y + m,
        w: Math.max(1, r.width - 2 * m),
        h: Math.max(1, r.height - 2 * m),
        fullscreen: mon.inFullscreen
      };
    });
  }
  reconcile() {
    const items = readLayout(this.settings).items;
    for (const [id, c] of this.cards) if (!items.some(i => i.id === id && i.kind === c.item.kind)) {
      c.destroy();
      this.cards.delete(id);
    }
    for (const item of items) {
      let c = this.cards.get(item.id);
      if (!c) {
        c = new Card(this, item);
        this.cards.set(item.id, c);
      } else {
        const restart = (item.kind !== 'quotes' && c.item.style.interval !== item.style.interval) ||
          c.item.style.musicStyle !== item.style.musicStyle;
        c.item = item;
        if (restart) {
          c.backgroundMonitoring(false);
          c.suspend();
        }
        c.draw();
      }
    }
    if (items.length && !this.watchers) this.watch();
    if (!items.length && this.watchers) {
      this.watchers.close();
      this.watchers = null;
      this.switches = null;
      this.queued = false;
    }
    this.sync();
  }
  syncClipboard() {
    if (!this.scope.active) return;
    const cards = [...this.cards.values()].filter(c => c.item.kind === 'clipboard');
    if (!cards.length || !this.settings.get_boolean('clipboard-enabled')) {
      this.clipboard?.destroy();
      this.clipboard = null;
      return;
    }
    const allowed = !this.sleep && !this.powerOff && !this.screenOff && !Main.sessionMode.isLocked &&
      Main.sessionMode.hasWindows && cards.some(c => c.item.style.visible !== false);
    if (this.clipboard) {
      this.clipboard.capture(!!allowed);
    } else if (allowed && !this.loadingClipboard && !this.clipboardFailed) {
      this.loadingClipboard = true;
      import('../providers/clipboard.js').then(({ ClipboardService }) => {
        if (!this.scope.active) return;
        this.clipboard = new ClipboardService(this);
        this.syncClipboard();
        this.clipboard?.changed();
      }).catch(() => {
        this.clipboardFailed = true;
        for (const card of cards) if (card.visible) card.draw();
      }).finally(() => { this.loadingClipboard = false; });
    }
  }
  sync() {
    this.syncClipboard();
    if (!this.layer || this.powerOff) return;
    this.layer.set_size(global.stage.width, global.stage.height);
    const areas = this.areas(),
      ws = global.workspace_manager.get_active_workspace();
    const paused = this.sleep || this.screenOff || this.overview || Main.sessionMode.isLocked || !Main.sessionMode.hasWindows;
    const covers = new Map();
    function obscured(workspace, area, rect) {
      if (!covers.has(workspace)) {
        const windows = workspace.list_windows().filter(w => w.showing_on_its_workspace() &&
          (w.is_fullscreen?.() || (w.get_window_type() === Meta.WindowType.NORMAL &&
            w.maximized_horizontally && w.maximized_vertically)));
        covers.set(workspace, windows.map(w => w.get_frame_rect()));
      }
      const x = area.x + rect.x, y = area.y + rect.y;
      return covers.get(workspace).some(w => w.x <= x && w.y <= y &&
        w.x + w.width >= x + rect.w && w.y + w.height >= y + rect.h);
    }
    const grants = this.grants ?? (this.grants = dict(this.settings, 'targets'));
    for (const c of this.cards.values()) {
      if (c.item.kind === 'infrastructure') c.backgroundMonitoring(!!grants[c.item.id]?.essential && c.item.style.visible !== false && !this.sleep);
      const a = areas.find(v => v.id === c.item.monitor) || areas[Main.layoutManager.primaryIndex] || areas[0];
      if (a) c.position(a);
      const r = c.rect;
      const enabled = a && !paused && c.item.style.visible !== false;
      const mirrored = enabled && this.switches?.mirror(c, a, Main.layoutManager.monitors[a.index], obscured);
      const eligible = enabled && !a.fullscreen && (c.item.workspace < 0 || ws.index() === c.item.workspace);
      const covered = eligible && !mirrored && obscured(ws, a, r);
      // Mutter reports the final window bounds before its restore animation finishes.
      // Keep the desktop underneath until then. Lock and power events bypass the grace period.
      if (eligible && covered && c.visible && c.motion) {
        if (!c.coverDelay) c.coverDelay = c.scope.later(450, () => {
          c.coverDelay = null;
          c.suspend();
        });
        continue;
      }
      if (c.coverDelay) {
        c.coverDelay();
        c.scope.cleanups.delete(c.coverDelay);
        c.coverDelay = null;
      }
      const visible = mirrored || (eligible && !covered);
      if (visible) c.resume();else if (c.visible) {
        c.suspend();
      }
    }
    this.switches?.prune(this.cards);
    const useWallpaper = this.settings.get_boolean('wallpaper-tint') && [...this.cards.values()].some(c => c.visible);
    if (useWallpaper && !this.wallScope) {
      this.wallScope = new Scope();
      wallpaper(this, this.wallScope);
    }
    if (!useWallpaper && this.wallScope) {
      this.wallScope.close();
      this.wallScope = null;
    }
  }
  capture(ev) {
    const type = ev.type();
    if (this.gesture?.handleEvent(ev)) return true;
    const expanded = [...this.cards.values()].find(c => c.expanded);
    if (!expanded || expanded.popup?.isOpen) return false;
    if (type === Clutter.EventType.KEY_PRESS && ev.get_key_symbol() === Clutter.KEY_Escape) {
      expanded.expand(false);
      return true;
    }
    if (type === Clutter.EventType.BUTTON_PRESS) {
      const actor = global.stage.get_event_actor(ev);
      if (!actor || !expanded.actor.contains(actor)) expanded.expand(false);
    }
    return false;
  }
  interactionChanged() {
    const needed = this.gesture || [...this.cards.values()].some(c => c.expanded);
    if (needed && !this.captureId) this.captureId = global.stage.connect('captured-event', (_s, ev) => this.capture(ev));
    if (!needed && this.captureId) {
      global.stage.disconnect(this.captureId);
      this.captureId = 0;
    }
  }
  begin(card, ev, resize) {
    this.end(false);
    this.gesture = new Placement(this, card, ev, resize);
    this.interactionChanged();
  }
  end(commit) {
    const g = this.gesture;
    this.gesture = null;
    try {
      g?.finish(commit);
    } finally {
      this.interactionChanged();
    }
  }
  change(fn) {
    this.layoutHistory.write(() => mutate(this.settings, fn));
  }
  update(c, patch) {
    this.change(items => Object.assign(items.find(i => i.id === c.item.id), patch));
  }
  duplicate(c) {
    const id = GLib.uuid_string_random(),
      area = c.area;
    let position = fit({
      ...c.item,
      x: c.item.x + 32,
      y: c.item.y + 32
    }, area);
    const obstacles = [...this.cards.values()].filter(other => other.area?.id === area.id).map(other => other.rect);
    outer: for (let y = 0; y <= area.h - position.h; y += 32) for (let x = 0; x <= area.w - position.w; x += 32) {
      if (!obstacles.some(o => intersect(o, {
        ...position,
        x,
        y
      }))) {
        position = {
          ...position,
          x,
          y
        };
        break outer;
      }
    }
    this.change(items => items.push({
      ...c.item,
      ...position,
      id
    }));
    store(this.settings, 'content', id, c.data);
  }
  history(redo) {
    this.layoutHistory.apply(redo);
  }
  launchSpotify(desktop) {
    const ids = ['com.spotify.Client.desktop', 'spotify.desktop', 'spotify_spotify.desktop'];
    const preferred = desktop?.replace(/\.desktop$/, '') + '.desktop';
    const apps = Shell.AppSystem.get_default();
    const app = (ids.includes(preferred) && apps.lookup_app(preferred)) ||
      ids.map(id => apps.lookup_app(id)).find(Boolean);
    if (!app) throw Error('Spotify is not installed');
    if (app.state !== Shell.AppState.STOPPED || this.spotifyLaunch?.active) return;

    // Watch only the first normal window of the app we just launched. MPRIS
    // may become available before the window, so the two waits are independent.
    const launch = this.spotifyLaunch = new Scope();
    launch.later(15000, () => launch.close());
    launch.on(global.window_manager, 'map', (_wm, actor) => {
      const window = actor.meta_window;
      if (window.get_window_type() !== Meta.WindowType.NORMAL || window.get_transient_for()) return;
      if (Shell.WindowTracker.get_default().get_window_app(window) !== app &&
          window.get_sandboxed_app_id() !== 'com.spotify.Client') return;
      if (!window.can_minimize()) return;
      Main.wm.skipNextEffect(actor);
      window.minimize();
      launch.close();
    });
    try {
      if (!app.launch(global.get_current_time(), -1, Shell.AppLaunchGpu.APP_PREF))
        throw Error('Could not start Spotify');
    } catch (error) {
      launch.close();
      throw error;
    }
  }
  destroy() {
    this.end(false);
    this.spotifyLaunch?.close();
    this.wallScope?.close();
    this.watchers?.close();
    this.scope.close();
    this.clipboard?.destroy();
    this.clipboard = null;
    for (const c of this.cards.values()) c.destroy();
    this.cards.clear();
    this.layer?.destroy();
    this.layer = null;
  }
}
