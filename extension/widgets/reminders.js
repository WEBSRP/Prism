import GLib from 'gi://GLib';
import St from 'gi://St';
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import { box, label, button } from '../core/ui.js';
import { dayKey } from '../core/model.js';
import { commit, lists, quickAdd, taskEditor, field } from './reminders/editor.js';
import { advanceDue, listOf, reorder, tasksOf, taskView, toggleTask } from './reminders/tasks.js';

function viewState(card) {
  return card.reminders ??= { filter: 'Open', query: '', drafts: new Map() };
}

export function start(card, scope) {
  function midnight() {
    const next = new Date();
    next.setHours(24, 0, 0, 0);
    scope.later(next - Date.now() + 100, () => {
      card.draw();
      midnight();
    });
  }
  midnight();
  scope.own(() => { viewState(card).focus = false; });
}

export function onExpansion(card, open) {
  if (!open) Object.assign(viewState(card), { edit: null, lists: false, query: '', filter: 'Open' });
}

export function header(card, row) {
  const state = viewState(card);
  if (state.edit && card.expanded) return;
  row.add_child(button('Task lists', () => {
    state.lists = !card.expanded || !state.lists;
    if (!card.expand(true)) card.draw();
  }, 'folder-symbolic'));
}

function toggle(card, state, task) {
  if (commit(card, rows => toggleTask(rows, task.id, GLib.uuid_string_random()))) {
    state.undo = task.done ? null : task.id;
    card.draw();
  }
}

function summary(card, body, state, view) {
  const heading = box(false, 5);
  const title = label(view.list, 'prism-list-title');
  title.x_expand = true;
  heading.add_child(title);
  const last = state.undo && tasksOf(card.data).find(t => t.id === state.undo && t.done && listOf(t) === view.list);
  if (last) heading.add_child(button('Undo completion', () => toggle(card, state, last), 'edit-undo-symbolic'));
  const count = label(view.done + ' / ' + view.total, 'prism-count');
  count.style = 'color:' + card.accent + ';';
  heading.add_child(count);
  body.add_child(heading);
  if (card.frame.tight) return;
  const bar = new St.DrawingArea({height: 4, x_expand: true});
  bar.connect('repaint', area => {
    const cr = area.get_context();
    const [width, height] = area.get_surface_size();
    try {
      const radius = height / 2;
      cr.setLineCap(1);
      cr.setLineWidth(height);
      cr.setSourceRGBA(.6, .61, .64, .25);
      cr.moveTo(radius, radius);
      cr.lineTo(width - radius, radius);
      cr.stroke();
      if (view.done) {
        cr.setSourceRGBA(...[1, 3, 5].map(i => parseInt(card.accent.slice(i, i + 2), 16) / 255), 1);
        cr.moveTo(radius, radius);
        cr.lineTo(radius + (width - height) * view.done / view.total, radius);
        cr.stroke();
      }
    } finally {
      cr.$dispose();
    }
  });
  body.add_child(bar);
}

function filters(card, body, state, view) {
  const options = box(false, 5);
  for (const [name, count] of [['Open', view.open], ['Due', view.due], ['Done', view.done]]) {
    const tab = button(name + '  ' + count, () => {
      state.filter = name;
      card.page = null;
      card.draw();
    });
    tab.x_expand = true;
    if (state.filter === name) tab.add_style_class_name('prism-choice');
    options.add_child(tab);
  }
  body.add_child(options);
  const search = box(false, 5);
  function apply(query) {
    state.query = query;
    card.page = null;
    card.draw();
  }
  const input = field('Find a task or category', state.query, 200, apply);
  input.x_expand = true;
  input.accessible_name = 'Find a task or category';
  search.add_child(input);
  search.add_child(button('Search tasks', () => apply(input.get_text().trim()), 'system-search-symbolic'));
  if (state.query) search.add_child(button('Clear search', () => apply(''), 'edit-clear-symbolic'));
  body.add_child(search);
}

function dragHandle(card, row, task) {
  const handle = button('Drag to reorder', () => {}, 'list-drag-handle-symbolic');
  handle._delegate = { prismTask: task.id, instance: card.item.id };
  DND.makeDraggable(handle);
  row._delegate = {
    acceptDrop(source) {
      if (source?.instance !== card.item.id || !source.prismTask || source.prismTask === task.id) return false;
      return commit(card, rows => reorder(rows, source.prismTask, task.id));
    }
  };
  row.add_child(handle);
}

function taskRow(card, state, task, today, tomorrow) {
  const row = box(false, 5);
  const check = button(task.done ? 'Mark incomplete' : 'Complete', () => toggle(card, state, task),
    task.done ? 'checkbox-checked-symbolic' : 'checkbox-symbolic');
  check.style = 'color:' + card.accent + ';background-color:transparent;padding:4px;';
  row.add_child(check);
  const title = button(task.title, () => {
    state.edit = { id: task.id, title: task.title, due: task.due || '', category: task.category || '',
      priority: task.priority || 'Normal', repeat: task.repeat || 'Once' };
    if (!card.expand(true)) card.draw();
  });
  title.style = 'background-color:transparent;padding:2px 0;text-align:left;';
  title.x_expand = true;
  const lines = box(true, 1);
  lines.x_expand = true;
  lines.add_child(label(task.title, 'prism-task'));
  const due = task.due === today ? 'Today' : task.due === tomorrow ? 'Tomorrow' : task.due;
  if (card.expanded) {
    const meta = [due, task.category, task.priority !== 'Normal' && task.priority,
      task.repeat !== 'Once' && task.repeat].filter(Boolean);
    if (meta.length) lines.add_child(label(meta.join('  ·  '), 'prism-meta'));
  }
  title.set_child(lines);
  if (task.done) title.opacity = 160;
  row.add_child(title);
  if (task.priority === 'High') row.add_child(label('!', 'prism-count'));
  if (task.due && !task.done && (!card.expanded || task.due < today)) {
    const badge = label(task.due < today ? 'Overdue' : due, 'prism-meta');
    badge.style = 'font-weight:700;color:' + (task.due < today ? '#ef887e' : card.accent) + ';';
    row.add_child(badge);
  }
  if (card.expanded && state.filter === 'Open' && !state.query) dragHandle(card, row, task);
  return row;
}

export function render(card, body) {
  const state = viewState(card);
  const today = dayKey(new Date());
  const data = card.data;
  if (card.expanded && state.edit) return taskEditor(card, body, state, today);
  if (card.expanded && state.lists) return lists(card, body, state);
  const view = taskView(data, today, card.expanded ? state.filter : 'Open', card.expanded ? state.query : '');
  if (view.due && card.settings.get_boolean('notifications') && data.lastReminder !== today) {
    card.save({ ...data, lastReminder: today }, false);
    card.message(view.list + ' · ' + view.due + ' due');
  }
  summary(card, body, state, view);
  if (card.expanded) filters(card, body, state, view);
  const tomorrow = advanceDue(today, 'Daily');
  card.frame.pages('tasks', view.matches, task => taskRow(card, state, task, today, tomorrow),
    JSON.stringify([state.filter, state.query, view.list]));
  if (!view.matches.length) {
    const message = card.expanded && state.query ? 'No matches in this view' :
      card.expanded && state.filter === 'Done' ? 'No completed tasks' :
      card.expanded && state.filter === 'Due' ? 'Nothing due today' :
      view.total ? 'All caught up' : 'Add your first task below';
    const empty = label(message, 'prism-meta');
    empty.y_expand = true;
    body.add_child(empty);
  }
  return quickAdd(card, state, view.list);
}
