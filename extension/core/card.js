import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { surface } from './surface.js';
import { Scope } from './scope.js';
import { load } from './registry.js';
import { catalog, dict, store, fit, sizes, limits } from './model.js';
import { palette, cardStyle, shadow } from './theme.js';
import { Frame } from './frame.js';
import { label, box, button } from './ui.js';
const shortTitles = { agents: 'Agents', infrastructure: 'Infra', notes: 'Notes', reminders: 'Tasks' };

export class Card {
  constructor(engine, item) {
    Object.assign(this, {
      engine,
      item,
      settings: engine.settings,
      path: engine.extension.path,
      visible: false,
      expanded: false
    });
    this.lastData = JSON.stringify(this.data);
    this.actor = new St.Widget({
      layout_manager: new Clutter.BinLayout(),
      reactive: true,
      can_focus: true,
      track_hover: true,
      visible: false,
      accessible_name: catalog[item.kind][0]
    });
    engine.layer.add_child(this.actor);
    this.actor.connect('notify::mapped', () => {
      if (this.actor.mapped && this.frame && this.visible) this.draw();
    });
    this.actor.connect('notify::hover', () => this.paint());
    this.actor.connect('button-press-event', (_a, ev) => {
      // St.Entry may bubble a press on its hint or padding. Keep the editor's
      // keyboard focus and never interpret that press as a move or expansion.
      for (let target = global.stage.get_event_actor(ev); target && target !== this.actor; target = target.get_parent()) {
        if (target instanceof St.Entry) {
          if (ev.get_button() === 1) target.clutter_text.grab_key_focus();
          return Clutter.EVENT_STOP;
        }
        if (target instanceof St.Button || target.has_style_class_name?.('slider')) return Clutter.EVENT_PROPAGATE;
      }
      return this.pressSurface(ev);
    });
    this.actor.connect('key-press-event', (_a, ev) => {
      if (global.stage.key_focus !== this.actor) return Clutter.EVENT_PROPAGATE;
      if (ev.get_key_symbol() === Clutter.KEY_Return) {
        this.expand(!this.expanded);
        return Clutter.EVENT_STOP;
      }
      if (ev.get_key_symbol() === Clutter.KEY_Menu) {
        this.menu();
        return Clutter.EVENT_STOP;
      }
      return Clutter.EVENT_PROPAGATE;
    });
  }
  pressSurface(ev) {
    if (ev.get_button() === 3) {
      this.menu();
      return Clutter.EVENT_STOP;
    }
    if (ev.get_button() !== 1) return Clutter.EVENT_PROPAGATE;
    this.actor.grab_key_focus();
    if (!this.expanded && !this.locked) this.engine.begin(this, ev, false);
    else this.expand(!this.expanded);
    return Clutter.EVENT_STOP;
  }
  get data() {
    return (this.engine.content ?? dict(this.settings, 'content'))[this.item.id] || {};
  }
  save(v, redraw = true) {
    // Autosaves already reflected on screen must keep their editor and focus.
    if (!redraw) this.lastData = JSON.stringify(v);
    store(this.settings, 'content', this.item.id, v);
  }
  get profile() {
    return this.engine.profile ?? this.settings.get_string('profile');
  }
  get motion() {
    return this.profile !== 'Eco' && this.engine.interface.get_boolean('enable-animations') && (this.item.style.speed ?? limits.speed[2]) > 0;
  }
  get locked() {
    return this.item.locked || this.settings.get_boolean('locked');
  }
  message(s) {
    Main.notify('Prism', s);
  }
  paint() {
    const s = {
        ...this.item.style
      },
      theme = this.settings.get_string('theme');
    if (!s.gradient && (s.theme || theme) === 'Vibrant' && this.engine.wallColor) s.gradient = this.engine.wallColor;
    if (s.timeTint && !s.background && !s.theme && theme === 'Vibrant') {
      const hour = new Date().getHours();
      s.background = hour < 6 ? '#252843' : hour < 12 ? '#68495b' : hour < 18 ? '#4d496c' : '#45344e';
    }
    if (s.musicStyle === 'OLED') s.theme = 'OLED';
    if (s.musicStyle === 'Frosted glass') s.theme = 'Glass';
    if (this.art?.accent && !s.background && (s.theme || theme) === 'Vibrant') s.background = this.art.accent;
    const [, gradientEnd, foreground, accent] = palette(this.item.kind, theme, s);
    this.gradientEnd = gradientEnd;
    this.accent = accent;
    this.foreground = foreground;
    // St's gradient shadow follows its rectangular texture. Keep a rounded
    // untextured parent for the shadow and paint the gradient on a separate face.
    this.actor.style = 'color:' + foreground + ';border-radius:' + (s.radius ?? limits.radius[2]) +
      'px;box-shadow:' + shadow(s) + ';';
    if (this.face) this.face.style = cardStyle(this.item.kind, theme, s, s.hover !== false && this.actor.hover);
  }
  position(area, redraw = true) {
    const previous = this.rect;
    this.area = area;
    this.rect = fit(this.expanded ? {
      ...this.item,
      w: Math.max(this.item.w, 440),
      h: Math.max(this.item.h, 468)
    } : this.item, area);
    this.width = this.rect.w;
    this.actor.set_position(area.x + this.rect.x, area.y + this.rect.y);
    this.actor.set_size(this.rect.w, this.rect.h);
    if (redraw && previous && (previous.w !== this.width || previous.h !== this.rect.h)) this.draw();
  }
  async resume() {
    if (this.visible) return;
    this.visible = true;
    this.actor.show();
    const scope = this.scope = new Scope();
    try {
      const mod = await load(this.item.kind);
      if (!scope.active) return;
      this.module = mod;
      if (!this.background) mod.start?.(this, scope);
      this.draw();
    } catch (e) {
      if (scope.active) this.fail(e);
    }
  }
  async backgroundMonitoring(enabled) {
    if (!enabled) {
      this.background?.close();
      this.background = null;
      return;
    }
    if (this.background) return;
    const scope = this.background = new Scope();
    try {
      const mod = await load(this.item.kind);
      if (scope.active) mod.start?.(this, scope);
    } catch (e) {
      if (scope.active) console.error(e);
    }
  }
  suspend() {
    if (this.engine.gesture?.card === this) this.engine.end(false);
    this.visible = false;
    this.expanded = false;
    this.page = null;
    this.engine.interactionChanged?.();
    this.actor.hide();
    this.popup?.destroy();
    this.scope?.close();
    this.scope = null;
    this.coverDelay = null;
    this.pending = null;
    this.resetTransform();
    this.frame = null;
    this.face = null;
    this.actor.destroy_all_children();
    this.actor.remove_effect_by_name('frost');
    this.blur = 0;
  }
  fail(e) {
    console.error('Prism ' + this.item.kind, e);
    this.frame = null;
    this.face = null;
    this.actor.destroy_all_children();
    this.actor.add_child(label('Widget unavailable', 'prism-meta'));
  }
  draw() {
    if (!this.visible || !this.scope || this.pending) return;
    this.pending = this.scope.later(1, () => {
      this.pending = null;
      this.drawNow();
    });
  }
  drawNow() {
    if (!this.visible || !this.scope) return;
    if (this.pending) {
      this.pending();
      this.scope.cleanups.delete(this.pending);
      this.pending = null;
    }
    try {
      this.render();
    } catch (e) {
      this.fail(e);
    }
  }
  render() {
    this.frame = null;
    this.face = null;
    this.actor.destroy_all_children();
    this.face = new St.Widget({ layout_manager: new Clutter.BinLayout(), x_expand: true, y_expand: true });
    this.actor.add_child(this.face);
    this.paint();
    const style = this.item.style;
    this.actor.opacity = Math.round(255 * (style.widgetOpacity ?? 100) / 100);
    const blur = this.profile === 'Eco' ? 0 : style.blur || 0;
    if (blur !== this.blur) {
      this.actor.remove_effect_by_name('frost');
      if (blur) this.actor.add_effect_with_name('frost', new Shell.BlurEffect({
        mode: Shell.BlurMode.BACKGROUND,
        radius: blur,
        brightness: .85
      }));
      this.blur = blur;
    }
    const ink = style.opacity !== 0 && surface(this.item.kind, this.accent, style.theme || this.settings.get_string('theme'));
    if (ink) this.face.add_child(ink);
    const layer = new St.Widget({ layout_manager: new Clutter.FixedLayout(), x_expand: true, y_expand: true });
    this.face.add_child(layer);
    const outer = box(true);
    layer.add_child(outer);
    const body = box(true);
    const header = box(false, this.width < 270 ? 3 : 6);
    this.frame = new Frame(this, outer, header, body);
    header.add_child(new St.Icon({
      icon_name: catalog[this.item.kind][3],
      icon_size: 14,
      style: 'color:' + this.accent + ';'
    }));
    const short = this.frame.tight && shortTitles[this.item.kind];
    const title = label((short || catalog[this.item.kind][0]).toUpperCase(), 'prism-caption');
    title.x_expand = true;
    header.add_child(title);
    this.module?.header?.(this, header, title);
    const toggle = button(this.expanded ? 'Collapse' : 'Expand', () => this.expand(!this.expanded), this.expanded ? 'view-restore-symbolic' : 'view-fullscreen-symbolic');
    header.add_child(toggle);
    outer.add_child(header);
    outer.add_child(body);
    const footer = this.module?.render(this, body);
    if (footer) outer.add_child(footer);
    if (this.settings.get_boolean('edit') && !this.locked && !this.expanded) {
      const handle = new St.Button({
        label: '↘',
        accessible_name: 'Resize widget',
        x_align: Clutter.ActorAlign.END,
        style_class: 'prism-button'
      });
      handle.connect('button-press-event', (_a, ev) => {
        if (ev.get_button() !== 1) return false;
        this.engine.begin(this, ev, true);
        return true;
      });
      header.insert_child_at_index(handle, header.get_n_children() - 1);
    }
    this.frame.finish();
  }
  resetTransform() {
    this.actor.remove_all_transitions();
    this.actor.set_scale(1, 1);
    this.actor.set_translation(0, 0, 0);
  }
  expand(open) {
    if (open === this.expanded || open && this.item.style.expand === false) return false;
    if (open) for (const other of this.engine.cards.values()) if (other !== this && other.expanded) other.expand(false);
    // Rebase a reversal on the current painted rectangle, including edge clamping.
    const actor = this.actor;
    const x = actor.x + actor.translation_x;
    const y = actor.y + actor.translation_y;
    const width = this.rect.w * actor.scale_x;
    const height = this.rect.h * actor.scale_y;
    this.resetTransform();
    this.expanded = open;
    this.page = null;
    this.module?.onExpansion?.(this, open);
    this.engine.interactionChanged?.();
    this.position(this.area, false);
    if (open) this.engine.layer.set_child_above_sibling(actor, null);
    if (open || (global.stage.key_focus && actor.contains(global.stage.key_focus)))
      actor.grab_key_focus();
    // Commit the new geometry and its contents together before the next
    // paint. A queued draw could leave the old layout at the new size.
    this.drawNow();
    if (!this.motion || !actor.mapped) return true;
    // Allocate the destination once. Only compositor transforms change per frame.
    actor.set_translation(x - actor.x, y - actor.y, 0);
    actor.set_scale(width / this.rect.w, height / this.rect.h);
    actor.ease({
      translation_x: 0, translation_y: 0,
      scale_x: 1, scale_y: 1,
      duration: this.item.style.speed ?? limits.speed[2],
      mode: Clutter.AnimationMode.EASE_IN_OUT_QUAD
    });
    return true;
  }
  menu() {
    this.popup?.destroy();
    const m = this.popup = new PopupMenu.PopupMenu(this.actor, .5, St.Side.TOP);
    Main.uiGroup.add_child(m.actor);
    m.actor.hide();
    this.engine.menus.addMenu(m);
    m.connect('destroy', () => {
      this.popup = null;
    });
    const prefs = () => {
      this.settings.set_string('selection', this.item.id);
      this.engine.extension.openPreferences();
    };
    m.addAction('Customize', prefs);
    const sub = new PopupMenu.PopupSubMenuMenuItem('Change size');
    m.addMenuItem(sub);
    sizes.forEach(([w, h], n) => sub.menu.addAction(['Small', 'Medium', 'Large'][n], () => this.engine.update(this, {
      w,
      h
    })));
    const opacity = new PopupMenu.PopupSubMenuMenuItem('Widget opacity');
    m.addMenuItem(opacity);
    for (const value of [100, 90, 75, 50, 25]) opacity.menu.addAction(value + '%', () =>
      this.engine.update(this, { style: { ...this.item.style, widgetOpacity: value } }));
    m.addAction('Configure integration', prefs);
    m.addAction('Duplicate', () => this.engine.duplicate(this));
    m.addAction(this.item.locked ? 'Unlock position' : 'Lock position', () => this.engine.update(this, {
      locked: !this.item.locked
    }));
    m.addAction('Reset appearance', () => this.engine.update(this, {
      style: {}
    }));
    m.addAction(this.settings.get_boolean('edit') ? 'Finish editing' : 'Edit layout', () => this.settings.set_boolean('edit', !this.settings.get_boolean('edit')));
    this.engine.layoutHistory.check();
    if (this.engine.layoutHistory.past.length) m.addAction('Undo layout change', () => this.engine.history(false));
    if (this.engine.layoutHistory.future.length) m.addAction('Redo layout change', () => this.engine.history(true));
    m.addAction('Remove', () => this.engine.change(items => items.splice(items.findIndex(i => i.id === this.item.id), 1)));
    m.open();
  }
  destroy() {
    this.backgroundMonitoring(false);
    this.suspend();
    this.actor.destroy();
  }
}
