import St from 'gi://St';
import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';
import { box, button, label } from '../core/ui.js';

export function start(card, scope) {
  // Realign after each tick so a delayed frame never accumulates clock drift.
  const schedule = () => scope.later(60000 - Date.now() % 60000, () => {
    card.draw();
    schedule();
  });
  schedule();
  scope.on(card.engine.interface, 'changed::clock-format', () => card.draw());
}

function setStyle(card, patch) {
  card.engine.update(card, { style: { ...card.item.style, ...patch } });
}

export function header(card, row) {
  const analog = card.item.style.clockFace === 'Analog';
  const next = analog ? 'Digital' : 'Analog';
  row.add_child(button('Show ' + next.toLowerCase() + ' clock',
    () => setStyle(card, { clockFace: next }), analog ? 'view-list-symbolic' : 'preferences-system-time-symbolic'));
}

function dial(card, now) {
  const size = Math.max(72, Math.min(card.width - 56, card.rect.h - 120, card.expanded ? 202 : 160));
  const face = new St.DrawingArea({
    width: size, height: size, x_align: Clutter.ActorAlign.CENTER,
    y_align: Clutter.ActorAlign.CENTER, y_expand: true
  });
  face.connect('repaint', area => {
    const [w, h] = area.get_surface_size();
    const cr = area.get_context();
    const color = (hex, alpha) =>
      cr.setSourceRGBA(...[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255), alpha);
    const mark = (degrees, start, end, width) => {
      cr.save();
      cr.rotate(degrees * Math.PI / 180);
      cr.moveTo(0, -start);
      cr.lineTo(0, -end);
      cr.setLineWidth(width);
      cr.stroke();
      cr.restore();
    };
    try {
      cr.translate(w / 2, h / 2);
      cr.scale(Math.min(w, h) / 200, Math.min(w, h) / 200);
      cr.setLineCap(1);
      color(card.accent, .09);
      cr.arc(0, 0, 99, 0, 2 * Math.PI);
      cr.fill();
      for (let i = 0; i < 60; i++) {
        const major = i % 5 === 0;
        color(major ? card.accent : card.foreground, major ? 1 : .36);
        mark(i * 6, major ? 80 : 88, 92, major ? 4 : 1.6);
      }
      color(card.foreground, 1);
      mark((now.get_hour() % 12 + now.get_minute() / 60) * 30, -7, 49, 9);
      color(card.accent, 1);
      mark(now.get_minute() * 6, -12, 72, 5);
      cr.arc(0, 0, 7, 0, 2 * Math.PI);
      cr.fill();
    } finally {
      cr.$dispose();
    }
  });
  return face;
}

function centered(text, style) {
  const line = label(text);
  line.style = 'text-align:center;' + style;
  line.x_expand = true;
  return line;
}

export function render(card, body) {
  const now = GLib.DateTime.new_now_local();
  const { clockFormat = 'System', clockFace = 'Digital' } = card.item.style;
  const hour12 = (clockFormat === 'System' ? card.engine.interface.get_string('clock-format') : clockFormat) === '12h';
  const time = hour12 ? now.format('%I:%M').replace(/^0/, '') : now.format('%H:%M');
  const period = hour12 ? now.format('%p') || (now.get_hour() < 12 ? 'AM' : 'PM') : '';
  const analog = clockFace === 'Analog';
  const compact = card.width < 260 || card.rect.h < 220;
  const day = now.format(compact ? '%a, %e %b' : '%A, %e %B');
  const accent = 'color:' + card.accent + ';font-weight:700;';
  if (analog) {
    body.add_child(dial(card, now));
    body.add_child(centered([time, period, ' · ', day].filter(Boolean).join(' '), accent));
  } else {
    const group = box(true, 2);
    group.y_expand = true;
    group.y_align = Clutter.ActorAlign.CENTER;
    group.add_child(centered(day, accent));
    const size = Math.floor(Math.min((card.width - 40) / 3, card.rect.h * .33, 112));
    group.add_child(centered(time, 'font-size:' + size + 'px;font-weight:800;letter-spacing:-2px;'));
    group.add_child(centered([period, now.format('%Z')].filter(Boolean).join('  ·  '),
      'font-size:.9em;font-weight:700;letter-spacing:1px;'));
    body.add_child(group);
  }
  if (card.expanded) {
    body.add_child(centered(now.format('Local  ·  UTC%:z') + '     ' + now.to_utc().format('%H:%M UTC'), accent));
    const options = box();
    for (const format of ['System', '12h', '24h']) {
      const control = button(format, () => setStyle(card, { clockFormat: format }));
      control.x_expand = true;
      if (clockFormat === format) control.style = accent;
      options.add_child(control);
    }
    return options;
  }
}
