import Pango from 'gi://Pango';
import GLib from 'gi://GLib';
import { box, label, button } from '../core/ui.js';
import { Scope } from '../core/scope.js';
import { capacity, revealMs } from '../core/clipboard.js';

export function lock(card) {
  card.clipNotice?.close();
  card.clipNotice = null;
  card.clipGrant?.scope.close();
  card.clipGrant = null;
  card.clipDetail = null;
  card.clipMessage = '';
}

export function start(card, scope) {
  scope.own(() => lock(card));
}

export function onExpansion(card, open) {
  if (!open) lock(card);
}

function unlocked(card, item) {
  const grant = card.clipGrant;
  return grant?.item === item && grant.until > GLib.get_monotonic_time();
}

function copy(card, item) {
  card.engine.clipboard.copy(item);
  lock(card);
  card.clipMessage = 'Copied';
  card.clipNotice = new Scope();
  card.clipNotice.later(1600, () => {
    card.clipMessage = '';
    card.clipNotice = null;
    card.draw();
  });
  card.draw();
}

async function request(card, item, copyOnly) {
  const service = card.engine.clipboard;
  if (!service?.history.items.includes(item) || card.clipGrant?.pending) return;
  if (!item.locked || unlocked(card, item)) {
    if (copyOnly) copy(card, item);
    else if (item.locked) {
      lock(card);
      card.draw();
    } else {
      service.history.protect(item);
      service.changed();
    }
    return;
  }
  lock(card);
  const scope = new Scope();
  const grant = card.clipGrant = { item, scope, pending: true };
  card.draw();
  let ok = false;
  try {
    ok = await service.authorize(scope.cancel);
  } catch {
    // A missing policy or agent must never reveal the item.
  }
  if (!scope.active || grant !== card.clipGrant) return;
  grant.pending = false;
  if (!ok || !card.visible || service !== card.engine.clipboard || !service.history.items.includes(item)) {
    lock(card);
    card.clipMessage = 'Locked · Check root authentication setup';
    card.draw();
    return;
  }
  if (copyOnly) {
    copy(card, item);
    return;
  }
  grant.until = GLib.get_monotonic_time() + revealMs * 1000;
  scope.later(revealMs, () => {
    lock(card);
    card.draw();
  });
  card.draw();
}

function action(card, item, copyOnly) {
  request(card, item, copyOnly).catch(() => {
    lock(card);
    card.clipMessage = 'Clipboard unavailable';
    card.draw();
  });
}

export function header(card, row) {
  const service = card.engine.clipboard;
  if (service && !card.frame.tight) row.add_child(label(service.history.items.length + ' / ' + capacity, 'prism-count'));
}

function line(card, item, index, dense) {
  const hidden = item.locked && !unlocked(card, item);
  const pending = card.clipGrant?.item === item && card.clipGrant.pending;
  const row = box(false, 4);
  row.add_style_class_name('prism-clip');
  if (dense) row.style = 'padding:3px 6px;spacing:4px;';
  const preview = button(hidden ? 'Confidential item ' + index : 'Preview item ' + index, () => {
    if (hidden) return action(card, item, false);
    if (item.bytes) return;
    card.clipDetail = item;
    card.page = null;
    if (!card.expand(true)) card.draw();
  });
  preview.x_expand = true;
  preview.style = 'background-color:transparent;padding:3px;';
  const content = box(true, 2);
  content.x_expand = true;
  if (hidden) {
    const mask = label(pending ? 'Authenticating…' : '••••••  Confidential', 'prism-meta');
    mask.style = 'color:' + card.accent + ';text-align:left;';
    content.add_child(mask);
  } else {
    const title = item.bytes ? item.mime.split('/')[1].toUpperCase() + ' · ' + Math.ceil(item.bytes.get_size() / 1024) + ' KiB' :
      item.text.slice(0, 240).replace(/[\r\n]+[ \t]*/g, ' ↵ ');
    const multiline = card.expanded && !dense && item.code && item.text.length <= 200;
    const sample = multiline ? item.text.split(/\r?\n/).slice(0, 4).join('\n') : title;
    const text = label(sample, item.code ? 'prism-code' : 'prism-clip-text', multiline);
    text.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
    content.add_child(text);
    if (item.locked && card.expanded && !dense) content.add_child(label('Temporarily unlocked', 'prism-meta'));
  }
  preview.set_child(content);
  row.add_child(preview);
  const protection = button((hidden ? 'Unlock item ' : item.locked ? 'Lock item ' : 'Mark confidential ') + index,
    () => action(card, item, false), hidden ? 'changes-prevent-symbolic' :
      item.locked ? 'view-conceal-symbolic' : 'changes-allow-symbolic');
  protection.style = 'background-color:transparent;color:' + card.accent + ';padding:4px;';
  row.add_child(protection);
  row.add_child(button('Copy item ' + index, () => action(card, item, true), 'edit-copy-symbolic'));
  return row;
}

function detail(card, body, item) {
  const text = label('', item.code ? 'prism-code' : 'prism-clip-text', true);
  text.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
  text.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
  body.add_child(text);
  card.frame.read('page', text, item.text, item.sequence);
  const row = box();
  row.add_child(button('Back to history', () => { lock(card); card.draw(); }, 'go-previous-symbolic'));
  const caption = label(item.locked ? 'Unlocked briefly' : 'Full copy', 'prism-meta');
  caption.x_expand = true;
  row.add_child(caption);
  row.add_child(button('Copy full item', () => action(card, item, true), 'edit-copy-symbolic'));
  return row;
}

export function render(card, body) {
  if (!card.settings.get_boolean('clipboard-enabled')) {
    body.add_child(label('Clipboard history is off', 'prism-list-title', true));
    body.add_child(label(card.frame.tight ? 'Keep ten copies in memory, even behind windows.' :
      'Keep ten future copies in memory, even when windows cover this widget. Turning history off clears them.', 'prism-meta', true));
    return button('Enable history', () => card.settings.set_boolean('clipboard-enabled', true));
  }
  const engine = card.engine;
  const history = engine.clipboard?.history;
  if (!history) {
    body.add_child(label(engine.clipboardFailed ? 'Clipboard unavailable' : 'Starting history…', 'prism-meta'));
    return;
  }
  if (card.clipGrant && !history.items.includes(card.clipGrant.item)) lock(card);
  const item = card.clipDetail;
  if (item && history.items.includes(item) && (!item.locked || unlocked(card, item)) && card.expanded)
    return detail(card, body, item);
  card.clipDetail = null;
  if (!history.items.length) {
    body.add_child(label('Ready for your next copy', 'prism-list-title', true));
    body.add_child(label('Copy text, code or an image. Reusing an item keeps it in place.', 'prism-meta', true));
  }
  const dense = card.expanded && history.items.length > 7;
  if (dense) body.style = 'spacing:4px;';
  card.frame.pages('copies', history.items, (entry, i) => line(card, entry, i + 1, dense), history.items[0]?.sequence);
  const all = card.settings.get_boolean('clipboard-mask-all');
  const footer = box(false, 5);
  const status = label(card.clipMessage || (all ? 'All masked' : 'Auto-mask on'), 'prism-meta');
  status.x_expand = true;
  footer.add_child(status);
  const toggle = button(all ? 'Auto-mask' : 'Mask all',
    () => card.settings.set_boolean('clipboard-mask-all', !all));
  toggle.add_style_class_name('prism-meta');
  toggle.accessible_name = all ? 'Auto-mask new copies' : 'Mask all copies';
  footer.add_child(toggle);
  return footer;
}
