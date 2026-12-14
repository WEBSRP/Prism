import { Scope } from '../core/scope.js';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
const busName = 'org.freedesktop.DBus',
  props = 'org.freedesktop.DBus.Properties';
const root = 'org.mpris.MediaPlayer2',
  player = root + '.Player',
  path = '/org/mpris/MediaPlayer2';
const variant = (type, data) => new GLib.Variant(type, data);
function call(bus, name, obj, iface, method, args, scope) {
  return new Promise((resolve, reject) => bus.call(name, obj, iface, method, args, null, Gio.DBusCallFlags.NO_AUTO_START, 3500, scope.cancel, (b, res) => {
    try {
      resolve(b.call_finish(res).recursiveUnpack());
    } catch (e) {
      reject(e);
    }
  }));
}
export function discovery(scope, onChange, bus = Gio.DBus.session) {
  const players = new Map(),
    versions = new Map(),
    watchers = new Map();
  const subscribe = (sender, iface, signal, obj, arg, fn) => bus.signal_subscribe(sender, iface, signal, obj, arg, Gio.DBusSignalFlags.NONE, fn);
  function remove(name) {
    versions.delete(name);
    for (const id of watchers.get(name) || []) bus.signal_unsubscribe(id);
    watchers.delete(name);
    players.delete(name);
  }
  function add(name) {
    if (watchers.has(name) || watchers.size >= 16) return;
    // Identity and the desktop file ID belong to the root interface, not Player.
    // Query them once per bus owner. Playback remains available on partial implementations.
    const identity = call(bus, name, path, props, 'GetAll', variant('(s)', [root]), scope)
      .then(([info]) => ({ Identity: info.Identity, DesktopEntry: info.DesktopEntry }))
      .catch(() => ({}));
    let token = {};
    const load = async () => {
      token = {};
      const generation = token;
      versions.set(name, token);
      try {
        const [p] = await call(bus, name, path, props, 'GetAll', variant('(s)', [player]), scope);
        p.stamp = GLib.get_monotonic_time();
        Object.assign(p, await identity);
        if (!scope.active || versions.get(name) !== generation) return;
        players.set(name, p);
        onChange(players);
      } catch {
        if (scope.active && versions.get(name) === generation) {
          players.delete(name);
          onChange(players);
        }
      }
    };
    let queued = false;
    const changed = () => {
      if (!queued) {
        queued = true;
        scope.later(80, () => {
          queued = false;
          if (watchers.has(name)) load();
        });
      }
    };
    watchers.set(name, [subscribe(name, props, 'PropertiesChanged', path, player, changed), subscribe(name, player, 'Seeked', path, null, changed)]);
    load();
  }
  const changes = subscribe(busName, busName, 'NameOwnerChanged', '/org/freedesktop/DBus', null, (_b, _s, _p, _i, _m, args) => {
    const [name, old, owner] = args.deepUnpack();
    if (!name.startsWith(root + '.')) return;
    if (old) remove(name);
    if (owner) add(name);
    onChange(players);
  });
  scope.own(() => {
    bus.signal_unsubscribe(changes);
    for (const n of [...watchers.keys()]) remove(n);
  });
  call(bus, busName, '/org/freedesktop/DBus', busName, 'ListNames', null, scope).then(([names]) => {
    if (scope.active) names.filter(n => n.startsWith(root + '.')).forEach(add);
  }).catch(() => {});
  return {
    async tracks(name) {
      const iface = root + '.TrackList';
      const [ids] = await call(bus, name, path, props, 'Get', variant('(ss)', [iface, 'Tracks']), scope);
      if (!Array.isArray(ids) || !ids.length) return [];
      const [rows] = await call(bus, name, path, iface, 'GetTracksMetadata', variant('(ao)', [ids.slice(0, 24)]), scope);
      return rows.map(r => r['xesam:title'] || 'Untitled track');
    },
    invoke: (name, m, args = null) => call(bus, name, path, m === 'Raise' ? root : player, m, args, scope),
    set: (name, k, t, v) => call(bus, name, path, props, 'Set', variant('(ssv)', [player, k, variant(t, v)]), scope)
  };
}
const clients = new Set();
let service, life, state;
export function watch(scope, fn) {
  clients.add(fn);
  scope.own(() => {
    clients.delete(fn);
    if (!clients.size) {
      life?.close();
      life = null;
      service = null;
      state = null;
    }
  });
  if (!service) {
    life = new Scope();
    service = discovery(life, players => {
      state = players;
      for (const cb of clients) cb(players);
    });
  } else if (state) fn(state);
  return service;
}
