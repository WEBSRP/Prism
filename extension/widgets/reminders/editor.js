import { box, button, entry, label } from '../../core/ui.js';
import { dayKey } from '../../core/model.js';
import { addTask, advanceDue, editTask, priorities, repeats, listOf, tasksOf } from './tasks.js';
import GLib from 'gi://GLib';

export function commit(card, update) {
  try {
    const data = card.data;
    const tasks = update(tasksOf(data));
    card.save({ ...data, tasks });
    return true;
  } catch (error) {
    card.message(error.message);
    return false;
  }
}

// Only the focused editor needs a cursor and input-method updates.
export function field(name, value, limit, save) {
  const widget = entry(name, '', save);
  widget.accessible_name = name;
  widget.clutter_text.max_length = limit;
  const text = widget.clutter_text;
  text.editable = false;
  text.connect('key-focus-in', () => { text.editable = true; });
  text.connect('key-focus-out', () => { text.editable = false; });
  if (value) widget.set_text(value);
  widget.x_expand = true;
  return widget;
}

export function quickAdd(card, state, list) {
  const row = box(false, 5);
  const save = () => {
    const text = input.get_text().trim();
    if (!text) {
      input.clutter_text.grab_key_focus();
      return;
    }
    if (!commit(card, rows => addTask(rows, GLib.uuid_string_random(), list, text, state.forToday ? dayKey(new Date()) : ''))) return;
    card.page = null;
    Object.assign(state, { draft: '', focus: true, query: '', filter: 'Open', forToday: false });
    card.draw();
  };
  const input = field('Add a task…', state.draft || '', 200, save);
  input.clutter_text.connect('text-changed', () => { state.draft = input.get_text(); });
  const due = button('Due today', () => {
    state.forToday = !state.forToday;
    paint();
    input.clutter_text.grab_key_focus();
  }, 'x-office-calendar-symbolic');
  const paint = () => {
    due.style = state.forToday ? 'color:' + card.accent + ';background-color:rgba(140,190,145,.32);' : '';
    input.hint_text = state.forToday ? 'Due today…' : 'Add a task…';
    due.accessible_name = state.forToday ? 'Clear due date' : 'Due today';
  };
  paint();
  row.add_child(input);
  row.add_child(due);
  const add = button('Add task', save, 'list-add-symbolic');
  add.style = 'color:' + card.accent + ';';
  row.add_child(add);
  if (state.focus) {
    state.focus = false;
    const id = input.connect('notify::mapped', () => {
      if (!input.mapped) return;
      input.disconnect(id);
      input.clutter_text.grab_key_focus();
    });
  }
  return row;
}

export function taskEditor(card, body, state, today) {
  const draft = state.edit;
  const finish = () => {
    state.edit = null;
    card.draw();
  };
  const save = () => {
    if (commit(card, rows => editTask(rows, draft.id, draft))) finish();
  };
  const input = (name, key, max) => {
    const widget = field(name, draft[key] || '', max, save);
    widget.clutter_text.connect('text-changed', () => { draft[key] = widget.get_text(); });
    return widget;
  };
  body.add_child(label('Edit reminder', 'prism-title'));
  body.add_child(input('Task title', 'title', 200));
  body.add_child(label('Due date', 'prism-caption'));
  const due = input('YYYY-MM-DD', 'due', 10);
  const shortcuts = box(false, 5);
  for (const [name, date] of [['Today', today], ['Tomorrow', advanceDue(today, 'Daily')], ['No date', '']])
    shortcuts.add_child(button(name, () => due.set_text(date)));
  body.add_child(shortcuts);
  body.add_child(due);
  body.add_child(input('Category', 'category', 80));
  for (const [name, key, values] of [['Priority', 'priority', priorities], ['Repeat', 'repeat', repeats]]) {
    const row = box(false, 4);
    const title = label(name, 'prism-meta');
    title.x_expand = true;
    row.add_child(title);
    for (const value of values) {
      const option = button(value, () => {
        draft[key] = value;
        card.draw();
      });
      if (draft[key] === value) option.add_style_class_name('prism-choice');
      row.add_child(option);
    }
    body.add_child(row);
  }
  const actions = box();
  const remove = button('Delete task', () => {
    draft.confirm = true;
    card.draw();
  }, 'user-trash-symbolic');
  if (draft.confirm) {
    actions.add_child(button('Keep task', () => {
      draft.confirm = false;
      card.draw();
    }));
    actions.add_child(button('Confirm delete', () => {
      if (commit(card, rows => rows.filter(t => t.id !== draft.id))) finish();
    }));
  } else {
    actions.add_child(remove);
    actions.add_child(button('Cancel', finish));
    const submit = button('Save changes', save);
    submit.x_expand = true;
    submit.style = 'color:' + card.accent + ';';
    actions.add_child(submit);
  }
  return actions;
}

export function lists(card, body, state) {
  const current = listOf(card.data);
  const select = name => {
    if (!name.trim()) return;
    const list = name.trim().slice(0, 80);
    if (state.draft) state.drafts.set(current, state.draft);
    else state.drafts.delete(current);
    if (state.drafts.size > 32) state.drafts.delete(state.drafts.keys().next().value);
    Object.assign(state, { lists: false, query: '', filter: 'Open',
      draft: state.drafts.get(list) || '', forToday: false });
    card.save({ ...card.data, list });
    card.draw();
  };
  body.add_child(label('Your lists', 'prism-title'));
  const add = box();
  const input = field('New list name', '', 80, select);
  add.add_child(input);
  add.add_child(button('Create list', () => select(input.get_text()), 'list-add-symbolic'));
  body.add_child(add);
  const counts = new Map([['Personal', 0], [current, 0]]);
  for (const task of tasksOf(card.data)) {
    const name = listOf(task);
    counts.set(name, (counts.get(name) || 0) + (task.done ? 0 : 1));
  }
  card.frame.pages('lists', [...counts], ([name, count]) => {
    const option = button(name + '  ·  ' + count + ' open', () => select(name));
    if (name === current) option.add_style_class_name('prism-choice');
    return option;
  });
}
