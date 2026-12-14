import GLib from 'gi://GLib';
import { localEvents, calendarText } from '../core/events.js';
import { worker } from '../core/scope.js';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { box, label, button, entry } from '../core/ui.js';
import { monthDays, dayKey } from '../core/model.js';
import St from 'gi://St';
export function start(card, scope) {
  // Reuse the date menu's existing EDS subscription. Its range belongs to Shell.
  const source = Main.panel.statusArea.dateMenu?._eventSource;
  if (source) scope.on(source, 'changed', () => card.draw());
  card.events = source;
  function midnight() {
    const tomorrow = new Date();
    tomorrow.setHours(24, 0, 0, 0);
    scope.later(Math.min(86400000, tomorrow - Date.now() + 100), () => {
      card.draw();
      midnight();
    });
  }
  midnight();
}
export function onExpansion(card, open) {
  if (!open) card.addEvent = false;
}

export function render(card, body) {
  const now = new Date(),
    selected = card.date || now,
    day = dayKey(selected);
  const view = card.data.view || 'Month';
  if (card.expanded && card.addEvent) return editor(card, body, day);
  const compact = card.frame.tight && !card.expanded;
  const header = compact ? card.frame.header : box();
  const month = compact ? header.get_child_at_index(1) : label('', 'prism-title');
  month.text = selected.toLocaleDateString(undefined, {
    month: compact || card.width < 300 ? 'short' : 'long', year: 'numeric'
  });
  month.x_expand = true;
  if (!compact) header.add_child(month);
  const navigate = actor => {
    if (compact) header.insert_child_at_index(actor, header.get_n_children() - 1);
    else header.add_child(actor);
  };
  if (compact) body.style = 'spacing:' + (card.rect.h < 190 ? 0 : 1) + 'px;';
  else if (!card.expanded && card.rect.h < 270)
    body.style = 'spacing:' + Math.min(card.frame.gap, Math.max(0, Math.floor((card.rect.h - 216) / 8))) + 'px;';
  for (const [n, icon] of [[-1, 'go-previous-symbolic'], [1, 'go-next-symbolic']]) navigate(button((n < 0 ? 'Previous ' : 'Next ') + (view === 'Date' ? 'day' : view.toLowerCase()), () => {
    card.date = view === 'Month'
      ? new Date(selected.getFullYear(), selected.getMonth() + n, 1)
      : new Date(selected.getFullYear(), selected.getMonth(), selected.getDate() + n * (view === 'Week' ? 7 : 1));
    card.draw();
  }, icon));
  if (!compact) body.add_child(header);
  let days = monthDays(selected.getFullYear(), selected.getMonth());
  if (view === 'Week') {
    const index = days.findIndex(d => dayKey(d) === day);
    days = days.slice(Math.floor(index / 7) * 7, Math.floor(index / 7) * 7 + 7);
  }
  const after = new Date(days[days.length - 1]);
  after.setDate(after.getDate() + 1);
  const markers = new Set(localEvents(card.data.events, days[0], after).map(e => dayKey(e.date)));
  for (const event of card.events?.getEvents(days[0], after) || []) {
    const cursor = new Date(Math.max(event.date, days[0]));
    cursor.setHours(0, 0, 0, 0);
    do {
      markers.add(dayKey(cursor));
      cursor.setDate(cursor.getDate() + 1);
    } while (cursor < event.end && cursor < after);
  }
  if (view === 'Date' && !card.expanded) {
    body.add_child(label(selected.toLocaleDateString(undefined, {
      weekday: 'long'
    }), 'prism-caption'));
    const numeral = label(selected.getDate());
    numeral.style = 'font-size:60px;font-weight:800;color:' + card.accent + ';';
    body.add_child(numeral);
    return;
  }
  const week = () => {
    const r = box(false, 1);
    r.layout_manager.homogeneous = true;
    if (view !== 'Week' && !card.expanded) r.y_expand = true;
    body.add_child(r);
    return r;
  };
  let row = week();
  for (const d of days.slice(0, 7)) {
    const cell = label(d.toLocaleDateString(undefined, {
      weekday: 'narrow'
    }), 'prism-day');
    cell.x_expand = true;
    row.add_child(cell);
  }
  for (const [i, d] of days.entries()) {
    if (i % 7 === 0) row = week();
    const btn = new St.Button({
      label: String(d.getDate()),
      style_class: 'prism-day',
      x_expand: true,
      can_focus: true
    });
    const today = dayKey(d) === dayKey(now);
    btn.opacity = d.getMonth() === selected.getMonth() ? 255 : 95;
    if (today) btn.style = 'background-color:' + card.accent + '; color:#191822;';else if (dayKey(d) === day) btn.style = 'background-color:rgba(150,150,160,.35);';
    if (markers.has(dayKey(d))) btn.style = (btn.style || '') + 'font-weight:900;text-decoration:underline;';
    btn.connect('clicked', () => {
      card.date = d;
      card.expand(true);
      card.draw();
    });
    row.add_child(btn);
  }
  if (card.expanded) {
    const start = new Date(selected);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    body.add_child(label('Week of ' + selected.toLocaleDateString(), 'prism-caption'));
    const events = [...(card.events?.getEvents(start, end) || []), ...localEvents(card.data.events, start, end)].sort((a, b) => a.date - b.date);
    card.frame.pages('events', events, event => {
      const source = event.calendar || event.id.split('\n')[0];
      const swatches = ['#de9b87', '#bdabc8', '#93b7dd', '#9ac8aa'];
      let hash = 0;
      for (const ch of source) hash = hash * 31 + ch.charCodeAt(0) >>> 0;
      const row = box(false, 5);
      const detail = box(true, 1);
      detail.x_expand = true;
      detail.style = 'border-left:3px solid ' + swatches[hash % 4] + ';padding-left:6px;';
      detail.add_child(label(event.summary || 'Calendar event'));
      const allDay = event.allDay || !event.date.getHours() && !event.end.getHours() && event.end - event.date >= 23 * 3600000;
      const time = allDay ? event.date.toLocaleDateString() + '  ·  All day' :
        event.date.toLocaleString() + '  –  ' + event.end.toLocaleTimeString();
      detail.add_child(label(time, 'prism-meta'));
      row.add_child(detail);
      if (event.local) {
        row.add_child(button('Open in Calendar', () => worker(card, card.scope, 'open-event.py',
          calendarText(event.local)).catch(() => card.message('Calendar importer unavailable')), 'document-open-symbolic'));
        row.add_child(button('Delete event', () => card.save({
          ...card.data, events: card.data.events.filter(e => e.id !== event.id)
        }), 'user-trash-symbolic'));
      }
      return row;
    }, day);
    if (!events.length) body.add_child(label('No events this week', 'prism-meta'));
    const views = ['Date', 'Week', 'Month'];
    const actions = box();
    actions.add_child(button('Layout · ' + view, () => card.save({
      ...card.data, view: views[(views.indexOf(view) + 1) % 3]
    })));
    const add = button('Add event', () => {
      card.addEvent = {title: '', time: '', calendar: '', repeat: 0};
      card.draw();
    });
    add.x_expand = true;
    actions.add_child(add);
    actions.add_child(button('Open Calendar', () =>
      Shell.AppSystem.get_default().lookup_app('org.gnome.Calendar.desktop')?.activate(), 'x-office-calendar-symbolic'));
    return actions;
  }
}

function editor(card, body, day) {
  const finish = () => {
    card.addEvent = false;
    card.draw();
  };
  const save = () => {
    const title = name.get_text().trim();
    const time = when.get_text().trim();
    if (!title) return name.clutter_text.grab_key_focus();
    if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return card.message('Enter time as HH:MM');
    const events = card.data.events || [];
    if (events.length >= 256) return card.message('Calendar is full');
    card.save({
      ...card.data, events: [...events, {
        id: GLib.uuid_string_random(), day, time, repeat: repeats[index],
        calendar: calendar.get_text().trim().slice(0, 60) || 'Personal', title: title.slice(0, 200)
      }]
    });
    finish();
  };
  body.add_child(label('New event', 'prism-title'));
  body.add_child(label(day, 'prism-caption'));
  const draft = card.addEvent;
  const field = (hint, key, limit) => {
    const widget = entry(hint, draft[key], save);
    widget.clutter_text.max_length = limit;
    widget.clutter_text.connect('text-changed', () => { draft[key] = widget.get_text(); });
    return widget;
  };
  const name = field('Event title', 'title', 200);
  const when = field('Time · HH:MM (empty for all day)', 'time', 5);
  const calendar = field('Calendar name · Personal', 'calendar', 60);
  const repeats = ['Once', 'Daily', 'Weekly'];
  let index = draft.repeat;
  const repeat = button(repeats[index], () => {
    draft.repeat = index = (index + 1) % repeats.length;
    repeat.get_child().text = repeat.accessible_name = repeats[index];
  });
  for (const field of [name, when, calendar, repeat]) body.add_child(field);
  const actions = box();
  actions.add_child(button('Cancel', finish));
  const submit = button('Save event', save);
  submit.x_expand = true;
  actions.add_child(submit);
  return actions;
}
