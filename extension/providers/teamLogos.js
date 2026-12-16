import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { worker } from '../core/scope.js';

// Raw CDN assets stay outside Shell. The helper returns two small square PNGs.
const cache = new Map();

export async function teamLogos(card, scope, provider, teams, deliver, load = worker) {
  const now = GLib.get_monotonic_time() / 1000;
  const urls = teams.map(t => t.logo || '');
  const missing = urls.map(url => url && !(cache.get(url)?.expires > now) ? url : '');
  const icons = () => urls.map(url => cache.get(url)?.icon ?? null);
  deliver(icons());
  if (!missing.some(Boolean)) return;

  let images;
  try {
    images = await load(card, scope, 'score_logos.py', provider, ...missing);
  } catch {
    images = [];
  }
  if (!scope.active) return;
  for (const [i, url] of missing.entries()) {
    if (!url) continue;
    const png = images[i];
    const icon = png && png.length <= 44000
      ? Gio.BytesIcon.new(new GLib.Bytes(GLib.base64_decode(png))) : null;
    cache.set(url, {icon, expires: now + (icon ? 86400000 : 300000)});
    if (cache.size > 32) cache.delete(cache.keys().next().value);
  }
  deliver(icons());
}
