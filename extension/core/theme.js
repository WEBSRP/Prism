import { catalog, limits } from './model.js';
export function palette(kind, theme, style) {
  const [,,,, hue, shade] = catalog[kind];
  const colors = {
    Vibrant: [shade, '#171a26', '#fff9f3', hue],
    Dark: ['#32323b', '#202127', '#f5f4fa', hue],
    Light: ['#fffcf6', '#eee9e3', '#292532', '#6a446d'],
    Glass: ['#475168', '#252b40', '#ffffff', hue],
    OLED: ['#090909', '#000000', '#ffffff', hue],
    Minimal: ['#303236', '#303236', '#f6f6f6', '#d5dadf']
  };
  const [bg, end, fg, accent] = colors[style.theme || theme] || colors.Vibrant;
  return [style.background || bg, style.gradient || end, style.text || fg, style.accent || accent];
}
export function rgba(hex, a) {
  return 'rgba(' + [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).concat(a).join(',') + ')';
}
export function backgroundOpacity(s, theme) {
  return s.opacity ?? ((s.theme || theme) === 'Glass' || s.musicStyle === 'Frosted glass' ? 76 : limits.opacity[2]);
}
export function shadow(s) {
  if (s.opacity === 0) return 'none';
  const size = s.shadow ?? limits.shadow[2];
  const strength = s.intensity ?? limits.intensity[2];
  if (!size || !strength) return 'none';
  return '0 ' + Math.ceil(size * .32) + 'px ' + size + 'px -' + Math.ceil(size * .36) +
    'px ' + rgba(s.shadowColor || '#000000', strength / 100);
}
export function border(s, foreground, hover = false) {
  const width = s.border ?? (s.opacity === 0 ? 0 : limits.border[2]);
  return width + 'px solid ' + rgba(s.borderColor || foreground, hover ? .45 : .15);
}
export function cardStyle(kind, theme, s, hover = false) {
  const [bg, end, fg] = palette(kind, theme, s);
  const val = k => s[k] ?? limits[k][2];
  const alpha = backgroundOpacity(s, theme) / 100;
  return ['background-gradient-direction: vertical', 'background-gradient-start: ' + rgba(bg, alpha), 'background-gradient-end: ' + rgba(end, alpha), 'color: ' + fg, 'border-radius: ' + val('radius') + 'px', 'border: ' + border(s, fg, hover), 'font-family: "' + (s.font || 'Cantarell') + '"', 'font-size: ' + val('fontSize') + 'px', 'font-weight: ' + val('weight')].join(';') + ';';
}
