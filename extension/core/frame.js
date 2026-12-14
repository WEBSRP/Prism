import { button, label } from './ui.js';

// Measure the themed actors only after the header and pinned footer are mounted.
// Fitting is part of a normal redraw, never a frame-clock or allocation loop.
export class Frame {
  constructor(card, outer, header, body) {
    Object.assign(this, { card, outer, header, body });
    const node = card.face.get_theme_node();
    const { w, h } = card.rect;
    this.width = node.adjust_for_width(w);
    this.height = node.adjust_for_height(h);
    this.tight = w < 270 || h < 228;
    const min = Math.min(w, h);
    const style = card.item.style;
    const padding = Math.min(style.padding ?? 16, Math.floor(min * .068));
    this.gap = Math.min(style.spacing ?? 6, this.tight ? 3 : Math.floor(min / 36));
    outer.style = 'padding:' + padding + 'px;spacing:' + (this.tight ? 4 : 6) + 'px;';
    body.style = 'spacing:' + this.gap + 'px;';
    body.y_expand = true;
    if (this.tight) outer.add_style_class_name('prism-tight');
    this.jobs = [];
  }

  after(fn) {
    this.jobs.push(fn);
  }

  free() {
    return this.height - this.outer.get_preferred_height(this.width)[1];
  }

  // Keep a stack of page boundaries. Rows may have different heights, so the
  // previous button needs the actual start, not an assumed fixed row count.
  pages(key, items, makeRow, reset = '') {
    this.after(() => {
      const { card, body } = this;
      const id = [key, card.expanded, this.width, this.height, reset].join('/');
      if (card.page?.id !== id) card.page = { id, starts: [0] };
      const starts = card.page.starts;
      while (starts.length > 1 && starts.at(-1) >= items.length) starts.pop();
      const start = starts.at(-1);
      let end = start;
      for (; end < items.length; end++) {
        const row = makeRow(items[end], end);
        body.add_child(row);
        if (end !== start && this.free() < 0) {
          row.destroy();
          break;
        }
      }
      if (start || end < items.length)
        this.arrows(key, start > 0 && (() => starts.pop()), end < items.length && (() => starts.push(end)),
          (start + 1) + (end > start + 1 ? '–' + end : '') + ' / ' + items.length);
    });
  }

  // Fit a bounded prefix using Pango's actual wrapping. Keep offsets, never
  // clipboard text, in navigation state. Copy still uses the original item.
  read(name, actor, value, key, shrink = false) {
    this.after(() => {
      const card = this.card;
      const id = [name, card.expanded, this.width, this.height, key].join('/');
      if (card.page?.id !== id) card.page = { id, starts: [0] };
      const starts = card.page.starts;
      const start = starts.at(-1);
      const chars = Array.from(value.slice(start, start + 4096)).slice(0, 2000);
      actor.text = chars.join('');
      if (shrink) {
        for (const size of [1.20, 1.08, .96]) {
          if (this.free() >= 0) break;
          actor.style = 'font-size:' + size + 'em;';
        }
      }
      if (this.free() < 0) {
        let low = 1;
        let high = chars.length;
        while (low < high) {
          const mid = Math.ceil((low + high) / 2);
          actor.text = chars.slice(0, mid).join('');
          if (this.free() >= 0) low = mid;
          else high = mid - 1;
        }
        const part = chars.slice(0, low).join('');
        const boundary = Math.max(part.lastIndexOf(' '), part.lastIndexOf('\n')) + 1;
        actor.text = boundary > part.length * .8 ? part.slice(0, boundary) : part;
      }
      const end = start + actor.text.length;
      if (start || end < value.length)
        this.arrows(name, start > 0 && (() => starts.pop()), end < value.length && (() => starts.push(end)));
    });
  }

  arrows(name, previous, next, hint) {
    const { header, card } = this;
    if (this.tight) {
      for (const child of header.get_children())
        if (child.has_style_class_name?.('prism-count')) child.hide();
    }
    for (const [direction, move] of [['Previous', previous], ['Next', next]]) {
      const arrow = button(direction + ' ' + name, () => {
        if (move) { move(); card.draw(); }
      }, direction === 'Next' ? 'go-next-symbolic' : 'go-previous-symbolic');
      arrow.add_style_class_name('prism-page');
      if (!move) {
        arrow.can_focus = arrow.reactive = false;
        arrow.opacity = 85;
      }
      header.insert_child_at_index(arrow, header.get_n_children() - 1);
    }
    if (hint && card.item.kind === 'clipboard') {
      const count = header.get_children().find(c => c.has_style_class_name?.('prism-count'));
      if (count) count.text = hint;
    }
    if (hint && this.width >= 350 && !header.get_children().some(c => c.has_style_class_name?.('prism-count')))
      header.insert_child_at_index(label(hint, 'prism-meta'), 2);
  }

  finish() {
    for (const job of this.jobs) job();
    this.jobs = [];
    const { outer, width, height } = this;
    // Custom font metrics, display scaling and unusually narrow work areas can
    // still exceed the budget. Preserve proportions and all input hit targets.
    const w = Math.max(width, outer.get_preferred_width(-1)[0]);
    const h = Math.max(height, outer.get_preferred_height(w)[1]);
    const scale = Math.min(width / w, height / h);
    outer.set_size(Math.floor(width / scale), Math.floor(height / scale));
    outer.set_scale(scale, scale);
  }
}
