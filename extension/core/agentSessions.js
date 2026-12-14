// A hook reports a point in time. Keep quiet sessions available as history
// without treating an old prompt or a completed turn as ongoing work.
export const active = ['Working', 'Thinking'];
export const waiting = ['Approval requested', 'Waiting for input'];
export const attention = [...waiting, 'Turn failed'];
export const statuses = [...active, ...attention, 'Turn finished', 'Interrupted', 'Session started'];
export const staleAfter = 900;
const rank = row => attention.includes(row.status) ? 0 : active.includes(row.status) ? 1 : 2;

export function sessionView(rows, now) {
  const unique = new Map();
  for (const row of rows) {
    if (row.agent === 'codex' && row.project === 'memories_v2' && row.workspace !== true) continue;
    const key = row.agent + ':' + row.key;
    if (!unique.has(key) || unique.get(key).time < row.time) unique.set(key, row);
  }
  const current = [], recent = [];
  let count = 0, next = Infinity;
  for (const row of unique.values()) {
    const finished = ['Turn finished', 'Interrupted'].includes(row.status);
    const transient = ['antigravity', 'opencode'].includes(row.agent) &&
      (finished || row.status === 'Turn failed');
    const expiry = row.time + (transient ? 6 : 43200);
    if (expiry <= now) continue;
    next = Math.min(next, expiry);
    const boundary = row.time + (finished ? 6 : staleAfter);
    if (now < boundary) {
      next = Math.min(next, boundary);
      current.push(row);
      if (active.includes(row.status) || waiting.includes(row.status)) count++;
    } else {
      recent.push(row);
    }
  }
  current.sort((a, b) => rank(a) - rank(b) || b.time - a.time);
  recent.sort((a, b) => b.time - a.time);
  return { current, recent, count, next };
}
