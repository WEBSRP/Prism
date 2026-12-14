import St from 'gi://St';
import Clutter from 'gi://Clutter';
import { fit, intersect } from './model.js';
export class Placement {
  constructor(engine, card, event, resize) {
    this.engine = engine;
    this.card = card;
    this.resize = resize;
    [this.sx, this.sy] = event.get_coords();
    this.original = {
      ...card.rect
    };
  }
  handleEvent(event) {
    switch (event.type()) {
      case Clutter.EventType.BUTTON_PRESS:
        // A new press supersedes a pending click whose release went to a modal.
        if (event.get_button() === 1 && !this.grab) this.engine.end(false);
        break;
      case Clutter.EventType.MOTION:
        if (event.get_state() & Clutter.ModifierType.BUTTON1_MASK) {
          this.move(event);
          return Clutter.EVENT_STOP;
        }
        this.engine.end(false);
        break;
      case Clutter.EventType.BUTTON_RELEASE:
        if (event.get_button() === 1) {
          this.engine.end(true);
          return Clutter.EVENT_STOP;
        }
        break;
      case Clutter.EventType.KEY_PRESS:
        if (event.get_key_symbol() === Clutter.KEY_Escape) {
          this.engine.end(false);
          return Clutter.EVENT_STOP;
        }
        break;
    }
    return Clutter.EVENT_PROPAGATE;
  }
  grabDragInput() {
    // A Clutter grab routes events to its own actor subtree. Use a childless
    // target so the release also arrives when the pointer is over a control.
    this.input = new Clutter.Actor({reactive: true, width: 0, height: 0});
    this.engine.layer.add_child(this.input);
    this.input.connect('event', (_actor, event) => this.handleEvent(event));
    this.grab = global.stage.grab(this.input);
    this.revokedId = this.grab.connect('notify::revoked', () => {
      if (this.grab.is_revoked()) this.engine.end(false);
    });
  }
  move(event) {
    const [x, y] = event.get_coords(),
      dx = x - this.sx,
      dy = y - this.sy;
    if (!this.preview && Math.hypot(dx, dy) < 5) return;
    const e = this.engine;
    const area = this.resize ? this.card.area : e.areas().find(m => x >= m.x && x < m.x + m.w && y >= m.y && y < m.y + m.h) || this.card.area;
    const grid = e.settings.get_int('grid'),
      orig = this.original;
    const r = this.resize ? {
      ...orig,
      w: Math.min(area.w - orig.x, Math.max(208, orig.w + dx)),
      h: Math.min(area.h - orig.y, Math.max(176, orig.h + dy))
    } : {
      ...orig,
      x: this.card.area.x - area.x + orig.x + dx,
      y: this.card.area.y - area.y + orig.y + dy
    };
    if (this.resize && grid) {
      r.w = Math.max(208, Math.round(r.w / grid) * grid);
      r.h = Math.max(176, Math.round(r.h / grid) * grid);
    }
    this.rect = fit(r, area, this.resize ? 0 : grid);
    if (!this.preview) {
      this.grabDragInput();
      this.grid = new St.DrawingArea();
      this.grid.connect('repaint', actor => {
        if (!grid) return;
        const cr = actor.get_context(),
          [w, h] = actor.get_surface_size();
        cr.setSourceRGBA(.84, .9, 1, .2);
        cr.setLineWidth(1);
        for (let i = 0; i < w; i += Math.max(8, grid)) {
          cr.moveTo(i + .5, 0);
          cr.lineTo(i + .5, h);
        }
        for (let i = 0; i < h; i += Math.max(8, grid)) {
          cr.moveTo(0, i + .5);
          cr.lineTo(w, i + .5);
        }
        cr.stroke();
        cr.$dispose();
      });
      e.layer.add_child(this.grid);
      this.preview = new St.Widget({
        style_class: 'prism-preview'
      });
      e.layer.add_child(this.preview);
      this.originalOpacity = this.card.actor.opacity;
      this.card.actor.opacity = Math.round(this.originalOpacity * .65);
    }
    this.area = area;
    this.grid.set_position(area.x, area.y);
    this.grid.set_size(area.w, area.h);
    const pos = {
      ...this.rect,
      x: area.x + this.rect.x,
      y: area.y + this.rect.y
    };
    const others = [...e.cards.values()].filter(other => other !== this.card && other.visible);
    const absolute = other => ({
      ...other.rect,
      x: other.area.x + other.rect.x,
      y: other.area.y + other.rect.y
    });
    const collisions = others.filter(other => intersect(pos, absolute(other)));
    this.valid = !collisions.length;
    this.swap = null;
    if (!this.resize && collisions.length === 1 && e.settings.get_boolean('swap')) {
      const other = collisions[0],
        origin = this.card.area;
      const target = fit({
        ...other.rect,
        x: orig.x,
        y: orig.y
      }, origin);
      const destination = {
        ...target,
        x: target.x + origin.x,
        y: target.y + origin.y
      };
      if (!other.locked && !other.expanded && !intersect(pos, destination) && !others.some(o => o !== other && intersect(absolute(o), destination))) {
        this.swap = {
          id: other.item.id,
          x: target.x,
          y: target.y,
          monitor: origin.id
        };
        this.valid = true;
      }
    }
    if (!this.guides) {
      this.guides = [new St.Widget(), new St.Widget()];
      for (const line of this.guides) {
        line.style = 'background-color:rgba(188,235,211,.65);';
        e.layer.add_child(line);
      }
    }
    const [vertical, horizontal] = this.guides;
    vertical.visible = others.some(o => Math.abs(absolute(o).x - pos.x) < 2);
    horizontal.visible = others.some(o => Math.abs(absolute(o).y - pos.y) < 2);
    if (vertical.visible) {
      vertical.set_position(pos.x, area.y);
      vertical.set_size(1, area.h);
    }
    if (horizontal.visible) {
      horizontal.set_position(area.x, pos.y);
      horizontal.set_size(area.w, 1);
    }
    this.preview.set_position(pos.x, pos.y);
    this.preview.set_size(pos.w, pos.h);
    if (this.valid) this.preview.remove_style_pseudo_class('invalid');else this.preview.add_style_pseudo_class('invalid');
  }
  finish(commit) {
    if (this.grab) {
      this.grab.disconnect(this.revokedId);
      this.grab.dismiss();
      this.input.destroy();
    }
    this.grid?.destroy();
    this.guides?.forEach(line => line.destroy());
    this.preview?.destroy();
    if (this.originalOpacity !== undefined) this.card.actor.opacity = this.originalOpacity;
    if (commit && this.preview && this.valid) {
      const patch = {
        ...this.rect,
        monitor: this.area.id
      };
      if (this.swap) this.engine.change(items => {
        Object.assign(items.find(i => i.id === this.swap.id), this.swap);
        Object.assign(items.find(i => i.id === this.card.item.id), patch);
      });else this.engine.update(this.card, patch);
    } else if (commit && !this.preview && !this.resize) this.card.expand(!this.card.expanded);
  }
}
