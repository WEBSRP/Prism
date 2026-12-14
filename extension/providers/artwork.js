import { Scope, worker } from '../core/scope.js';

// One decoder at a time. Share work between music widgets and cancel abandoned requests.
const jobs = new Map(),
  cache = new Map();
let running = false;
async function drain() {
  if (running || !jobs.size) return;
  running = true;
  const [key, j] = jobs.entries().next().value;
  try {
    const art = await worker(j.ctx, j.scope, 'artwork.py', j.uri, j.remote ? 'yes' : 'no', j.square ? 'square' : 'disc');
    if (j.scope.active && art.path) {
      cache.set(key, art);
      if (cache.size > 16) cache.delete(cache.keys().next().value);
    }
    if (j.scope.active) for (const fn of j.clients) fn(art);
  } catch {} finally {
    j.scope.close();
    if (jobs.get(key) === j) jobs.delete(key);
    running = false;
    drain();
  }
}
export function artwork(ctx, uri, remote, square, fn) {
  const key = JSON.stringify([uri, remote, square]);
  if (cache.has(key)) {
    fn(cache.get(key));
    return () => {};
  }
  let job = jobs.get(key);
  if (!job) {
    job = {
      ctx,
      uri,
      remote,
      square,
      scope: new Scope(),
      clients: new Set()
    };
    jobs.set(key, job);
  }
  job.clients.add(fn);
  drain();
  return () => {
    job.clients.delete(fn);
    if (!job.clients.size) {
      job.scope.close();
      if (jobs.get(key) === job) jobs.delete(key);
    }
  };
}
