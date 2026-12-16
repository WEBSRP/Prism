import { defaultInterval, options } from '../core/scoreSettings.js';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { Scope, worker } from '../core/scope.js';

const requests = new Map();
const now = () => GLib.get_monotonic_time() / 1000;

// In-flight reads belong to all visible subscribers. The last one out cancels
// the helper. A small, short-lived result cache absorbs fast picker switches.
function request(card, scope, sport, match, alternate, manual) {
  const config = options(card.settings, sport);
  const key = JSON.stringify([sport, match, config, match && card.data.identity]);
  if (match) Object.assign(config, {identity: card.data.identity, alternate});
  let job = requests.get(key);
  // A deliberate refresh joins an active read but bypasses completed results.
  if (!job || job.expires <= now() || (manual && job.expires !== Infinity)) {
    for (const [id, entry] of requests)
      if (!entry.users && (entry.expires <= now() || requests.size >= 16)) requests.delete(id);
    job = { scope: new Scope(), users: 0, expires: Infinity };
    requests.set(key, job);
    job.promise = worker(card, job.scope, 'score_feed.py', sport, match, JSON.stringify(config)).then(value => {
      job.expires = now() + 10000;
      return {...value, checked: Date.now()};
    }, error => {
      if (requests.get(key) === job) requests.delete(key);
      throw error;
    });
  }
  job.users++;
  const release = scope.own(() => {
    if (!--job.users && job.expires === Infinity) {
      if (requests.get(key) === job) requests.delete(key);
      job.scope.close();
    }
  });
  return job.promise.finally(() => {
    if (scope.cleanups.delete(release)) release();
  });
}

export function interval(card, data, failures) {
  const base = card.item.style.interval ?? defaultInterval;
  const seconds = Math.max(card.profile === 'Eco' ? 60 : 12, base);
  if (failures) return Math.max(seconds, Math.min(900, 30 * 2 ** Math.min(5, failures - 1)));
  if (data.state === 'final') return 0;
  if (Array.isArray(data)) return Math.max(seconds, 90);
  if (data.state === 'upcoming' || /stumps/i.test(data.status)) return Math.max(seconds, 120);
  return seconds;
}

// Reserve five requests for setup. Spread the remaining budget over a
// four-hour cricket match or two hours of football. The helper enforces the cap.
export function pacedInterval(seconds, sport, cap) {
  const budget = sport === 'cricket' ? 14400 : 7200;
  return seconds && Math.max(seconds, Math.ceil(budget / Math.max(1, cap - 5)));
}

export function watch(card, scope, sport, match, update, {
  paused = false, snapshot = null, read = request, network = Gio.NetworkMonitor.get_default(),
  onBusy = () => {}
} = {}) {
  let timer, busy = false, failures = 0;
  let latest = snapshot;
  let complete = latest?.data?.state === 'final';
  let online = network.network_available;
  let alternate = snapshot?.alternate || '';
  const cancelTimer = () => {
    if (timer && scope.cleanups.delete(timer)) timer();
    timer = null;
  };

  // Keep the original deadline through a workspace switch, profile change or
  // reconnect. Visibility changes should never consume extra API calls.
  function schedule() {
    if (!scope.active || paused || busy || !online) return;
    cancelTimer();
    if (!latest) {
      refresh(false);
      return;
    }
    if (complete) return;
    let seconds = interval(card, latest.data, failures);
    if (latest.remaining != null || latest.warning ||
        (latest.error && card.settings.get_string(sport + '-source') !== 'public'))
      seconds = pacedInterval(seconds, sport, card.settings.get_int(sport + '-limit'));
    const elapsed = Math.max(0, Date.now() - latest.checked);
    timer = scope.later(seconds * 1000 - elapsed, () => {
      timer = null;
      refresh(false);
    });
  }

  async function refresh(manual) {
    if (!scope.active || busy || (!manual && paused)) return;
    cancelTimer();
    if (!network.network_available) {
      update(null, 'Offline');
      return;
    }
    let meta = {};
    busy = true;
    onBusy(true);
    try {
      meta = await read(card, scope, sport, match, alternate, manual);
      if (!meta.data) throw Error('Feed unavailable');
      alternate = meta.alternate || alternate;
      failures = 0;
    } catch {
      failures++;
    } finally {
      busy = false;
    }
    if (!scope.active) return;
    onBusy(false);
    if (!network.network_available) {
      update(null, 'Offline');
      return;
    }
    if (meta.data) complete = meta.data.state === 'final';
    latest = {...meta, checked: meta.checked ?? Date.now()};
    update(meta.data, meta.data ? '' : meta.error || 'Unavailable', latest);
    schedule();
  }

  if (!paused) {
    scope.on(network, 'network-changed', () => {
      if (online === network.network_available || complete) return;
      online = network.network_available;
      if (online) schedule();
      else {
        cancelTimer();
        update(null, 'Offline');
      }
    });
    if (!online && !complete) update(null, 'Offline');
    schedule();
  }
  return () => refresh(true);
}
