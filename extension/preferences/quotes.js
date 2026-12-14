import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { loadLibrary } from '../core/quoteLibrary.js';
import { shuffle } from '../core/quoteDeck.js';
import { group, subpage } from './controls.js';
import { dict, readLayout, store } from '../core/model.js';
export function importQuotes(win, s, id) {
  const picker = new Gtk.FileDialog({
    title: 'Import personal quotes'
  });
  picker.open(win, null, (d, res) => {
    try {
      const f = d.open_finish(res);
      if (f.query_info('standard::size', Gio.FileQueryInfoFlags.NONE, null).get_size() > 131072) throw Error('Limit is 128 KiB');
      const [, bytes] = f.load_contents(null),
        raw = new TextDecoder().decode(bytes).trim();
      const rows = raw.startsWith('[') ? JSON.parse(raw) : raw.split(/\r?\n/);
      if (!Array.isArray(rows) || rows.some(v => typeof v !== 'string')) throw Error('Use one quote per line or a JSON array of strings');
      const quotes = rows.map(v => v.trim()).filter(Boolean);
      if (quotes.some(v => v.length > 500)) throw Error('Each quote can contain up to 500 characters');
      const content = dict(s, 'content')[id] || {},
        all = new Set([...(content.custom || []).map(r => r[1]), ...quotes]);
      if (all.size > 100) throw Error('Each widget holds up to 100 personal quotes');
      store(s, 'content', id, {
        ...content,
        custom: [...all].map(v => ['Personal', v]),
        category: 'Personal',
        index: 0
      });
      win.add_toast(new Adw.Toast({
        title: 'Quotes imported'
      }));
    } catch (e) {
      if (!e.matches?.(Gtk.DialogError, Gtk.DialogError.DISMISSED)) win.add_toast(new Adw.Toast({
        title: e.message
      }));
    }
  });
}

export async function browseQuotes(win, settings, id, path) {
  const page = subpage(win, 'Offline quotes');
  const filters = group(page, 'Find a quote', 'Choose a quote to show it on your desktop and pause shuffle.');
  const search = new Gtk.SearchEntry({ placeholder_text: 'Search quotes or authors' });
  filters.add(search);
  const results = group(page, 'Loading quotes…');
  let rows;
  try {
    rows = await loadLibrary(path);
  } catch {
    results.title = 'Could not load the offline collection';
    return;
  }

  const select = row => {
    if (!readLayout(settings).items.some(item => item.id === id && item.kind === 'quotes')) return;
    const data = dict(settings, 'content')[id] || {};
    const seed = data.seed ?? GLib.random_int();
    const index = shuffle(rows, seed, 0).indexOf(row);
    try {
      store(settings, 'content', id, { ...data, category: 'Famous', seed, index, round: 0, paused: true });
      win.add_toast(new Adw.Toast({ title: 'Quote selected · Shuffle paused' }));
    } catch (e) {
      win.add_toast(new Adw.Toast({ title: e.message }));
    }
  };

  // Keep the number of live GTK rows small regardless of the search result size.
  const pages = new Gtk.Box({ spacing: 6 });
  const back = new Gtk.Button({ icon_name: 'go-previous-symbolic', tooltip_text: 'Previous quotes' });
  const next = new Gtk.Button({ icon_name: 'go-next-symbolic', tooltip_text: 'More quotes' });
  pages.append(back);
  pages.append(next);
  results.header_suffix = pages;
  const size = 8;
  const visible = [];
  let matches = rows;
  let offset = 0;
  const show = start => {
    offset = start;
    for (const actor of visible.splice(0)) results.remove(actor);
    back.sensitive = start > 0;
    next.sensitive = start + size < matches.length;
    results.title = matches.length ? (start + 1) + '–' + Math.min(start + size, matches.length) +
      ' of ' + matches.length : 'No matching quotes';
    for (const row of matches.slice(start, start + size)) {
      const actor = new Adw.ActionRow({ title: row[1], subtitle: row[2], activatable: true, use_markup: false });
      actor.connect('activated', () => select(row));
      results.add(actor);
      visible.push(actor);
    }
  };
  const filter = () => {
    const query = search.text.toLowerCase().trim();
    matches = query ? rows.filter(([, text, author]) =>
      text.toLowerCase().includes(query) || author.toLowerCase().includes(query)) : rows;
    show(0);
  };
  back.connect('clicked', () => show(offset - size));
  next.connect('clicked', () => show(offset + size));
  search.connect('search-changed', filter);
  filter();
}
