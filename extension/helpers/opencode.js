// Prism OpenCode plugin. Only session ID, lifecycle event and directory go to the local sink.
import { spawn } from 'node:child_process';

export const Prism = async ({directory}) => {
  const states = new Map();
  let pending = Promise.resolve();
  function publish(id, state) {
    if (!id || !state || states.get(id) === state) return;
    if (state === 'deleted') states.delete(id);
    else states.set(id, state);
    if (states.size > 64) states.delete(states.keys().next().value);
    const input = JSON.stringify({session_id: id, type: state, cwd: directory});
    pending = pending.then(() => new Promise(resolve => {
      const child = spawn('__PRISM_SINK__', ['opencode'], {
        stdio: ['pipe', 'ignore', 'ignore'], timeout: 3000
      });
      child.on('error', resolve);
      child.on('close', resolve);
      child.stdin.on('error', () => {});
      child.stdin.end(input);
    })).catch(() => {});
    return pending;
  }
  return {
    async event({event: {type, properties: p}}) {
      if (type === 'server.instance.disposed') {
        for (const id of [...states.keys()]) publish(id, 'deleted');
        return pending;
      }
      const id = p?.sessionID ?? p?.part?.sessionID ?? p?.info?.id;
      if (type === 'session.status') {
        if (p.status?.type === 'busy') return publish(id, 'busy');
        if (p.status?.type === 'idle') return publish(id, 'idle');
      }
      if (type === 'message.part.updated' && p.part?.type === 'reasoning')
        return publish(id, p.part.time?.end ? 'busy' : 'reasoning');
      return publish(id, {
        'session.idle': 'idle', 'session.deleted': 'deleted', 'session.error': 'error',
        'permission.asked': 'permission', 'permission.replied': 'busy',
        'question.asked': 'question', 'question.replied': 'busy'
      }[type]);
    }
  };
};
