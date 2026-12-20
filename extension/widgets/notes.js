import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';
import { Scope } from '../core/scope.js';
import { button, label } from '../core/ui.js';

export function start(card, scope) {
  // Keep one undo across redraws, only while this note is visible.
  scope.own(() => { delete card.clearedNote; });
}

export function render(card, body) {
  const life = new Scope();
  const note = new St.Entry({
    hint_text: 'Write a note…',
    accessible_name: 'Note text',
    style_class: 'prism-note',
    can_focus: true,
    x_expand: true,
    y_align: Clutter.ActorAlign.START
  });
  const editor = note.clutter_text;
  editor.single_line_mode = false;
  editor.activatable = false;
  editor.line_wrap = true;
  editor.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
  editor.ellipsize = Pango.EllipsizeMode.NONE;
  editor.max_length = 4096;
  const initial = card.noteDraft ?? card.data.text;
  if (typeof initial === 'string') note.set_text(initial);
  const status = label('Saved locally', 'prism-meta');
  status.style = 'color:' + card.accent + ';';
  const clear = button('Clear', () => {
    const text = note.get_text();
    if (text) {
      card.clearedNote = text;
      note.set_text('');
    } else if (card.clearedNote) {
      note.set_text(card.clearedNote);
    }
    flush();
    editor.grab_key_focus();
  });
  clear.add_style_class_name('prism-meta');
  const { header } = card.frame;
  header.insert_child_at_index(clear, header.get_n_children() - 1);
  function updateClear(text) {
    if (text) delete card.clearedNote;
    const undo = Boolean(card.clearedNote);
    clear.get_child().text = undo ? 'Undo' : 'Clear';
    clear.accessible_name = undo ? 'Undo clear note' : 'Clear note';
    clear.can_focus = Boolean(text) || undo;
    clear.opacity = clear.can_focus ? 255 : 100;
  }
  updateClear(note.get_text());
  let pending;
  function cancel() {
    if (!pending) return;
    pending();
    life.cleanups.delete(pending);
    pending = null;
  }
  function flush() {
    cancel();
    if (card.noteDraft === undefined) return;
    const data = { text: card.noteDraft };
    try {
      card.save(data, false);
      delete card.noteDraft;
      status.text = 'Saved locally';
    } catch {
      card.lastData = null;
      status.text = 'Could not save note';
      card.message(status.text);
    }
  }
  editor.connect('text-changed', () => {
    cancel();
    card.noteDraft = note.get_text();
    updateClear(card.noteDraft);
    status.text = 'Editing…';
    pending = life.later(400, () => {
      pending = null;
      flush();
    });
  });
  editor.connect('key-focus-out', flush);
  body.connect('destroy', () => {
    flush();
    life.close();
  });
  if (card.expanded) body.add_child(status);
  scrollNote(card, note, life);
}

// One clipped editor keeps the selection and draft intact while the view moves.
function scrollNote(card, note, life) {
  const { frame } = card;
  const editor = note.clutter_text;
  const viewport = new St.Widget({
    layout_manager: new Clutter.FixedLayout(), height: 1, clip_to_allocation: true
  });
  frame.body.add_child(viewport);
  let room = 0, limit = 0, line = 0;
  let scheduled = false, followCaret = false;

  function move(offset) {
    // Keep fractional touchpad motion while painting at a whole pixel.
    card.noteOffset = Math.max(0, Math.min(limit, offset));
    note.translation_y = -Math.round(card.noteOffset);
  }

  function measure() {
    if (!editor.has_allocation() || !viewport.width) return;
    const layout = editor.get_layout();
    const height = layout.get_pixel_size()[1];
    room = Math.max(1, viewport.height - 2 * editor.y);
    limit = Math.max(0, height - room);
    line = Math.max(1, Math.round(height / layout.get_line_count()));
    viewport.set_clip(0, editor.y, viewport.width, room);
    let offset = card.noteOffset ?? 0;
    if (followCaret && editor.has_key_focus()) {
      const [ok, , y, h] = editor.position_to_coords(editor.cursor_position);
      if (ok) offset = Math.min(y, Math.max(offset, y + h - room));
    }
    followCaret = false;
    move(offset);
  }

  function schedule(follow = false) {
    followCaret ||= follow;
    if (scheduled || !life.active) return;
    scheduled = true;
    life.later(1, () => {
      scheduled = false;
      measure();
    });
  }

  // Capture only inside this card, before St.Entry handles the event.
  life.on(card.actor, 'captured-event', (_actor, event) => {
    const type = event.type();
    // Mutter can still target the translated text on the first press after
    // typing. Recheck a press outside the clip before it can move the caret.
    if (type === Clutter.EventType.BUTTON_PRESS && limit && note.contains(global.stage.get_event_actor(event))) {
      const [x, y] = event.get_coords();
      const [ok, , localY] = viewport.transform_stage_point(x, y);
      if (ok && (localY < 0 || localY >= viewport.height) &&
          global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, x, y) === card.actor)
        return card.pressSurface(event);
    }
    if (!limit || (type !== Clutter.EventType.SCROLL && type !== Clutter.EventType.KEY_PRESS))
      return Clutter.EVENT_PROPAGATE;
    const mask = Clutter.ModifierType;
    if (event.get_state() & (mask.CONTROL_MASK | mask.MOD1_MASK | mask.SUPER_MASK | mask.SHIFT_MASK))
      return Clutter.EVENT_PROPAGATE;
    const page = Math.max(line, room - line);
    let delta;
    if (type === Clutter.EventType.KEY_PRESS) {
      const key = event.get_key_symbol();
      if (key === Clutter.KEY_Page_Down || key === Clutter.KEY_KP_Page_Down) delta = page;
      else if (key === Clutter.KEY_Page_Up || key === Clutter.KEY_KP_Page_Up) delta = -page;
      else return Clutter.EVENT_PROPAGATE;
    } else {
      if (event.is_pointer_emulated()) return Clutter.EVENT_PROPAGATE;
      const direction = event.get_scroll_direction();
      const step = Math.min(page, 2 * line);
      if (direction === Clutter.ScrollDirection.SMOOTH) {
        const [dx, dy] = event.get_scroll_delta();
        if (!dy || Math.abs(dx) > Math.abs(dy)) return Clutter.EVENT_PROPAGATE;
        delta = dy * step;
      } else if (direction === Clutter.ScrollDirection.UP) delta = -step;
      else if (direction === Clutter.ScrollDirection.DOWN) delta = step;
      else return Clutter.EVENT_PROPAGATE;
    }
    followCaret = false;
    move(card.noteOffset + delta);
    return Clutter.EVENT_STOP;
  });

  frame.after(() => {
    viewport.height = Math.max(32, frame.free() + 1);
    note.width = frame.outer.get_theme_node().adjust_for_width(frame.width);
    viewport.add_child(note);
    editor.connect('notify::allocation', () => schedule());
    editor.connect('notify::cursor-position', () => schedule(true));
    editor.connect('text-changed', () => schedule(true));
  });
}
