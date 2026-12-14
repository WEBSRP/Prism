// Pure task operations. Rows are stored in manual order, independent of the current view.
import { dayKey } from '../../core/model.js';

export const limit = 256;
export const listOf = task => task.list || 'Personal';
export const tasksOf = data => Array.isArray(data.tasks) ? data.tasks : [];
export const priorities = ['Normal', 'High', 'Low'];
export const repeats = ['Once', 'Daily', 'Weekly'];

export function validDate(date) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && dayKey(new Date(date + 'T12:00:00')) === date;
}

export function advanceDue(date, repeat, today = dayKey(new Date())) {
  const d = new Date((date || today) + 'T12:00:00');
  d.setDate(d.getDate() + (repeat === 'Weekly' ? 7 : 1));
  const next = dayKey(d);
  if (!validDate(next)) throw Error('Choose an earlier due date.');
  return next;
}

function ensureRoom(rows) {
  if (rows.length >= limit) throw Error('This widget holds 256 tasks. Delete a finished task first.');
}

export function addTask(rows, id, list, title, due = '') {
  ensureRoom(rows);
  if (!title.trim()) throw Error('Enter a task title.');
  if (due && !validDate(due)) throw Error('Enter a valid date.');
  return [{ id, title: title.trim().slice(0, 200), list, due, done: false }, ...rows];
}

export function editTask(rows, id, fields) {
  const { title, due, priority, repeat, category } = fields;
  if (!title.trim()) throw Error('Enter a task title.');
  if (due && !validDate(due)) throw Error('Enter a valid date in YYYY-MM-DD format.');
  if (!priorities.includes(priority) || !repeats.includes(repeat)) throw Error('Invalid task options.');
  return rows.map(t => t.id !== id ? t : {
    ...t, title: title.trim().slice(0, 200), due, priority, repeat,
    category: category.trim().slice(0, 80), edited: !!t.origin
  });
}

export function toggleTask(rows, id, nextId, today) {
  const task = rows.find(t => t.id === id);
  if (!task) return rows;
  const child = rows.find(t => t.origin === id);
  if (task.done && child?.done) throw Error('Undo the latest occurrence first.');
  const result = rows.map(t => t === task ? { ...task, done: !task.done } : t);
  if (task.done) return child && !child.edited ? result.filter(t => t !== child) : result;
  if (child || !['Daily', 'Weekly'].includes(task.repeat)) return result;
  ensureRoom(rows);
  result.splice(rows.indexOf(task) + 1, 0, {
    ...task, id: nextId, origin: id, done: false, edited: false,
    due: advanceDue(task.due, task.repeat, today)
  });
  return result;
}

export function reorder(rows, source, target) {
  const from = rows.findIndex(t => t.id === source);
  const to = rows.findIndex(t => t.id === target);
  if (from < 0 || to < 0 || from === to || listOf(rows[from]) !== listOf(rows[to])) return rows;
  const result = [...rows];
  const [moved] = result.splice(from, 1);
  result.splice(to, 0, moved);
  return result;
}

export function taskView(data, today, filter = 'Open', query = '') {
  const list = listOf(data);
  const rows = tasksOf(data).filter(t => listOf(t) === list);
  const open = rows.filter(t => !t.done);
  const done = rows.filter(t => t.done);
  const due = open.filter(t => t.due && t.due <= today);
  const needle = query.trim().toLowerCase();
  const visible = filter === 'Done' ? done : filter === 'Due' ? due : open;
  const matches = needle ? visible.filter(t =>
    [t.title, t.category, t.priority, t.due].join(' ').toLowerCase().includes(needle)) : visible;
  return { list, total: rows.length, open: open.length, done: done.length, due: due.length, matches };
}
