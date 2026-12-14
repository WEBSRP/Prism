import Gio from 'gi://Gio';
import { observe } from '../providers/probe.js';
import { dict } from '../core/model.js';
import { box, label, button } from '../core/ui.js';
export function start(card, scope) {
  const target = dict(card.settings, 'targets')[card.item.id] || {
    kind: 'local',
    target: ''
  };
  const cloudMetrics = target.metrics && ['ec2', 'rds'].includes(target.kind);
  const remote = !['local', 'docker', 'wireguard'].includes(target.kind);
  const network = Gio.NetworkMonitor.get_default();
  let failures = 0,
    busy = false,
    next;
  const run = async () => {
    if (busy || !scope.active) return;
    if (next) {
      scope.cleanups.delete(next);
      next();
      next = null;
    }
    if (remote && !network.network_available) {
      card.stale = true;
      card.draw();
      return;
    }
    busy = true;
    try {
      const r = await observe(card, scope, target);
      if (!scope.active) return;
      const prev = card.result;
      if (r._cpu && prev?._cpu && r._cpu[0] > prev._cpu[0]) r.CPU = Math.round(100 * (1 - (r._cpu[1] - prev._cpu[1]) / (r._cpu[0] - prev._cpu[0]))) + '%';
      if (r.checked > prev?.checked && Number.isFinite(prev._bytes) && r._bytes >= prev._bytes) r.Network = Math.round((r._bytes - prev._bytes) / (r.checked - prev.checked) / 1024) + ' KiB/s';
      if (prev?.status !== r.status) card.history = [new Date().toLocaleTimeString() + '   ' + r.status, ...(card.history || [])].slice(0, 8);
      card.result = r;
      card.stale = !!r.error;
      if (!r.error) card.lastSuccess = r;
      failures = r.error ? failures + 1 : 0;
    } catch {
      if (scope.active) {
        card.stale = true;
        failures++;
      }
    } finally {
      busy = false;
      if (scope.active) {
        card.draw();
        next = scope.later(Math.min(3600000, Math.max(cloudMetrics ? 300 : remote ? 30 : 5, (card.item.style.interval ?? 60) * (card.profile === 'Eco' ? 3 : card.profile === 'Performance' ? .5 : 1)) * 1000 * 2 ** Math.min(failures, 5)), () => {
          next = null;
          run();
        });
      }
    }
  };
  if (remote) scope.on(network, 'network-changed', run);
  card.check = run;
  run();
}
export function render(card, body) {
  const t = dict(card.settings, 'targets')[card.item.id] || {
      kind: 'local'
    },
    r = card.result;
  body.add_child(label(t.target || 'This computer', 'prism-title'));
  body.add_child(label((r?.status || 'Awaiting measurement') + (card.stale ? '  ·  stale' : ''), 'prism-caption'));
  const rows = Object.entries(r || {}).filter(([key]) => !key.startsWith('_') && !['status', 'checked'].includes(key));
  if (card.expanded) {
    if (card.stale && card.lastSuccess) rows.push(['Last success', new Date(card.lastSuccess.checked * 1000).toLocaleString()]);
    for (const transition of card.history || []) rows.push(['History', transition]);
  }
  if (r && (!card.frame.tight || card.expanded))
    body.add_child(label('Checked ' + new Date(r.checked * 1000).toLocaleTimeString(), 'prism-meta'));
  card.frame.pages('metrics', rows, ([k, v]) => {
    const row = box();
    const key = label(k, 'prism-meta');
    key.x_expand = true;
    row.add_child(key);
    row.add_child(label(v));
    return row;
  }, t.target);
  if (card.expanded) {
    const actions = box();
    const manage = button('Manage integration', () => {
      card.settings.set_string('selection', card.item.id);
      card.engine.extension.openPreferences();
    });
    manage.x_expand = true;
    actions.add_child(manage);
    actions.add_child(button('Check now', () => card.check?.()));
    return actions;
  }
}
