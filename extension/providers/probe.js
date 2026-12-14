import GLib from 'gi://GLib';
import { Scope, worker } from '../core/scope.js';
const pending = new Map(),
  recent = new Map();
export function observe(card, scope, target) {
  const key = JSON.stringify([target.kind, target.target || '', !!target.metrics]);
  const cached = recent.get(key);
  if (cached && GLib.get_monotonic_time() - cached.time < 2000000) return Promise.resolve({
    ...cached.result
  });
  let job = pending.get(key);
  if (!job) {
    const lifetime = new Scope();
    job = {
      lifetime,
      users: 0
    };
    job.result = worker(card, lifetime, 'probe.py', target.kind, target.target || '', target.metrics ? 'metrics' : 'status').then(result => {
      if (lifetime.active) {
        recent.set(key, {
          time: GLib.get_monotonic_time(),
          result
        });
        if (recent.size > 32) recent.delete(recent.keys().next().value);
      }
      return result;
    }).finally(() => {
      lifetime.close();
      if (pending.get(key) === job) pending.delete(key);
    });
    pending.set(key, job);
  }
  job.users++;
  const release = scope.own(() => {
    if (--job.users === 0 && pending.get(key) === job) {
      pending.delete(key);
      job.lifetime.close();
    }
  });
  return job.result.then(r => ({
    ...r
  })).finally(() => {
    if (scope.cleanups.delete(release)) release();
  });
}
