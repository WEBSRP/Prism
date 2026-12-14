import { dayKey } from './model.js';
export function localEvents(rows, begin, end) {
  const out = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    const initial = new Date(r.day + 'T' + (r.time || '00:00') + ':00');
    if (!Number.isFinite(+initial) || initial >= end) continue;
    let cursor = new Date(initial);
    const step = r.repeat === 'Daily' ? 1 : r.repeat === 'Weekly' ? 7 : 0;
    if (step && cursor < begin) {
      const ordinal = d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
      cursor.setDate(cursor.getDate() + Math.max(0, Math.floor((ordinal(begin) - ordinal(cursor)) / step)) * step);
    }
    for (let n = 0; cursor < end && n < 45; n++) {
      const finish = new Date(cursor);
      if (r.time) finish.setMinutes(finish.getMinutes() + 60);else finish.setDate(finish.getDate() + 1);
      if (finish > begin) out.push({
        id: r.id,
        summary: r.title,
        date: new Date(cursor),
        end: finish,
        allDay: !r.time,
        calendar: r.calendar || 'Personal',
        local: r
      });
      if (!step) break;
      cursor.setDate(cursor.getDate() + step);
    }
  }
  return out.sort((a, b) => a.date - b.date);
}
export function calendarText(r) {
  const escape = s => String(s).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
  const stamp = d => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const start = new Date(r.day + 'T' + (r.time || '00:00') + ':00'),
    end = new Date(start);
  if (r.time) end.setHours(end.getHours() + 1);else end.setDate(end.getDate() + 1);
  // Floating local times preserve a daily wall-clock recurrence across DST.
  const value = d => dayKey(d).replace(/-/g, '') + (r.time ? 'T' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0') + '00' : '');
  const type = r.time ? '' : ';VALUE=DATE';
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Prism//Calendar//EN', 'BEGIN:VEVENT', 'UID:' + r.id + '@prism.local', 'DTSTAMP:' + stamp(new Date()), 'DTSTART' + type + ':' + value(start), 'DTEND' + type + ':' + value(end), 'SUMMARY:' + escape(r.title), ...(['Daily', 'Weekly'].includes(r.repeat) ? ['RRULE:FREQ=' + r.repeat.toUpperCase()] : []), 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
}
