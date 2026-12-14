import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';
import { Scope } from '../core/scope.js';
import { label, button } from '../core/ui.js';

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
  pages(card.frame, note, life);
}

// Keep a single editable buffer for selection, undo and autosave. Page by
// actual Pango line boundaries so the next line never peeks through the card.
function pages(frame, note, life) {
  const editor = note.clutter_text;
  const viewport = new St.Widget({ layout_manager: new Clutter.FixedLayout(), height: 1 });
  frame.body.add_child(viewport);
  const buttons = [];
  let page = 0;
  let scheduled = false;
  function show(follow) {
    if (!life.active || !editor.has_allocation() || !viewport.width) return;
    const layout = editor.get_layout();
    const iter = layout.get_iter();
    const room = viewport.height - 2 * editor.y;
    const ranges = [];
    let top = 0;
    do {
      const [begin, end] = iter.get_line_yrange().map(n => Math.round(n / Pango.SCALE));
      if (begin > top && end - top > room) {
        ranges.push([top, begin]);
        top = begin;
      }
    } while (iter.next_line());
    ranges.push([top, layout.get_pixel_size()[1]]);
    if (follow && editor.has_key_focus()) {
      const [ok, , y] = editor.position_to_coords(editor.cursor_position);
      if (ok) page = ranges.findIndex(([, bottom]) => y < bottom);
    }
    page = Math.max(0, Math.min(page, ranges.length - 1));
    const [begin, end] = ranges[page];
    note.translation_y = -begin;
    viewport.set_clip(0, editor.y, viewport.width, Math.min(room, end - begin));
    buttons.forEach((b, i) => {
      b.visible = ranges.length > 1;
      const active = i ? page + 1 < ranges.length : page > 0;
      b.reactive = b.can_focus = active;
      b.opacity = active ? 255 : 85;
    });
  }
  for (const direction of [-1, 1]) {
    const control = button(direction < 0 ? 'Previous note page' : 'Next note page', () => {
      page += direction;
      show(false);
    }, direction < 0 ? 'go-previous-symbolic' : 'go-next-symbolic');
    control.add_style_class_name('prism-page');
    control.hide();
    buttons.push(control);
    frame.header.insert_child_at_index(control, frame.header.get_n_children() - 1);
  }
  function schedule() {
    if (scheduled || !life.active) return;
    scheduled = true;
    life.later(1, () => {
      scheduled = false;
      show(true);
    });
  }
  frame.after(() => {
    viewport.height = Math.max(32, frame.free() + 1);
    viewport.clip_to_allocation = true;
    note.width = frame.outer.get_theme_node().adjust_for_width(frame.width);
    viewport.add_child(note);
    editor.connect('notify::allocation', schedule);
    editor.connect('notify::cursor-position', schedule);
    editor.connect('text-changed', schedule);
  });
}
