import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';
import { Scope } from '../core/scope.js';
import { ClipboardHistory, capacity, chooseFormat, confidential, isCode,
  maxImageBytes, maxTextBytes } from '../core/clipboard.js';

const clipboard = Meta.SelectionType.SELECTION_CLIPBOARD;

// Read from the specific owner that emitted the event. Keep both concurrent
// transfers and the bytes accepted from any one application bounded.
function read(source, mime, limit, scope) {
  return new Promise((resolve, reject) => {
    source.read_async(mime, scope.cancel, (owner, result) => {
      let stream;
      try {
        stream = owner.read_finish(result);
      } catch (error) {
        reject(error);
        return;
      }
      const chunks = [];
      let length = 0;
      function finish(value) {
        stream.close_async(GLib.PRIORITY_LOW, null, null);
        resolve(value);
      }
      function more() {
        stream.read_bytes_async(Math.min(65536, limit + 1 - length), GLib.PRIORITY_LOW,
          scope.cancel, (input, res) => {
            try {
              const chunk = input.read_bytes_finish(res);
              if (!scope.active || length + chunk.get_size() > limit) return finish(null);
              if (chunk.get_size()) {
                chunks.push(chunk);
                length += chunk.get_size();
                if (chunks.length > 256) return finish(null);
                return more();
              }
              if (!length) return finish(null);
              if (chunks.length === 1) return finish(chunks[0]);
              const data = new Uint8Array(length);
              let offset = 0;
              for (const part of chunks) {
                data.set(part.get_data(), offset);
                offset += part.get_size();
              }
              finish(new GLib.Bytes(data));
            } catch {
              finish(null);
            }
          });
      }
      more();
    });
  });
}

export class ClipboardService {
  history = new ClipboardHistory();
  pending = new Set();
  sequence = 0;
  constructor(engine) {
    this.engine = engine;
  }
  changed() {
    for (const c of this.engine.cards.values())
      if (c.item.kind === 'clipboard' && c.visible) c.draw();
  }
  capture(enabled) {
    if (!!this.scope === enabled) return;
    if (!enabled) {
      this.scope?.close();
      this.scope = null;
      for (const job of this.pending) job.close();
      this.pending.clear();
      return;
    }
    const selection = global.display.get_selection();
    this.scope = new Scope();
    this.scope.on(selection, 'owner-changed', (_selection, type, source) => {
      if (type === clipboard && source) this.receive(source);
    });
  }
  async receive(source) {
    const sequence = ++this.sequence;
    const job = new Scope();
    if (this.pending.size >= capacity) {
      const oldest = this.pending.values().next().value;
      oldest.close();
      this.pending.delete(oldest);
    }
    this.pending.add(job);
    job.later(3000, () => job.close());
    try {
      const types = source.get_mimetypes().slice(0, 128);
      const mime = chooseFormat(types);
      if (!mime) return;
      const image = mime.toLowerCase().startsWith('image/');
      const mask = () => this.engine.settings.get_boolean('clipboard-mask-all');
      const privateAtCopy = mask();
      const bytes = await read(source, mime, image ? maxImageBytes : maxTextBytes, job);
      if (!bytes || !job.active) return;
      const text = image ? '' : new TextDecoder('utf-8', {fatal: true, ignoreBOM: true})
        .decode(bytes.get_data()).replace(/\0$/, '');
      if (!image && (!text || text.includes('\0'))) return;
      const locked = privateAtCopy || mask() || confidential(text, types);
      const item = image ? { mime, bytes, locked } : { mime, text, locked, code: isCode(text) };
      if (this.history.add(item, sequence)) this.changed();
    } catch {
      // Never include clipboard data, application errors or selections in logs.
    } finally {
      job.close();
      this.pending.delete(job);
    }
  }
  async authorize(cancel) {
    const { authorize } = await import('./clipboardAuth.js');
    return authorize(cancel);
  }
  copy(item) {
    if (!this.history.items.includes(item)) return;
    const target = St.Clipboard.get_default();
    if (item.bytes) target.set_content(St.ClipboardType.CLIPBOARD, item.mime, item.bytes);
    else if (item.mime.toLowerCase() === 'text/uri-list')
      target.set_content(St.ClipboardType.CLIPBOARD, item.mime, new GLib.Bytes(new TextEncoder().encode(item.text)));
    else target.set_text(St.ClipboardType.CLIPBOARD, item.text);
  }
  destroy() {
    this.capture(false);
    this.history.clear();
  }
}
