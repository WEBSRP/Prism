import St from 'gi://St';

// A static ink pattern is rasterized once at the allocated size by St.DrawingArea.
export function surface(kind, accent, theme) {
  if (theme === 'Minimal' || theme === 'OLED') return null;
  const art = new St.DrawingArea({
    reactive: false,
    x_expand: true,
    y_expand: true,
    clip_to_allocation: true
  });
  const rgb = [1, 3, 5].map(i => parseInt(accent.slice(i, i + 2), 16) / 255);
  art.connect('repaint', area => {
    const [w, h] = area.get_surface_size(),
      cr = area.get_context();
    const radius = Math.min(w, h) * .6;
    cr.setSourceRGBA(...rgb, .085);
    cr.setLineWidth(1);
    if (kind === 'music' || kind === 'reminders') {
      cr.translate(w * .94, h * .94);
      for (let i = 0; i < 9; i++) {
        cr.arc(0, 0, radius * (.58 + i * .09), Math.PI * 1.04, Math.PI * 1.91);
        cr.stroke();
      }
    } else if (kind === 'quotes') {
      for (let i = 0; i < 7; i++) {
        cr.moveTo(w * .44 + i * 8, h * .99);
        cr.curveTo(w * .60, h * .6 + i * 8, w * .85, h * .93 + i * 7, w * 1.02, h * .45 + i * 7);
        cr.stroke();
      }
    } else if (kind === 'agents' || kind === 'infrastructure') {
      for (let i = 0; i < 7; i++) for (let j = 0; j < 6; j++) {
        cr.arc(w - 20 - i * 9, h - 20 - j * 9, 1.2, 0, 2 * Math.PI);
        cr.fill();
      }
    }
    cr.$dispose();
  });
  return art;
}
