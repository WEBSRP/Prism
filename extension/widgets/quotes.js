import { loadLibrary } from '../core/quoteLibrary.js';
import GLib from 'gi://GLib';
import { Scope } from '../core/scope.js';
import { limits } from '../core/model.js';
import { shuffle, advance } from '../core/quoteDeck.js';
import { box, label, button, entry } from '../core/ui.js';

const collection = [['Attention', 'Leave room in the day for a better question.'], ['Craft', 'A small thing, carefully made, can change the shape of a day.'], ['Perspective', 'Look again. The light has moved.'], ['Craft', 'Begin with the part you can hold in your hands.'], ['Attention', 'Even a familiar street rewards a slower walk.'], ['Perspective', 'The view changes before the mountain does.']];

const categories = ['Famous', 'All', 'Attention', 'Craft', 'Perspective', 'Personal', 'Favourites'];
const intervals = [5, 15, 30, 60, 300, 900, 3600];
let famous;

export function start(card, scope) {
  card.quoteSeed ??= GLib.random_int();
  scope.own(() => { card.quoteCache = null; });
  if (famous?.length) return;
  loadLibrary(card.path).then(rows => {
    famous = rows;
  }).catch(error => {
    console.error(error);
    famous = [];
  }).finally(() => {
    if (scope.active) card.draw();
  });
}

function deckFor(card, cursor, category) {
  const personal = Array.isArray(cursor.custom) ? cursor.custom : [];
  const saved = cursor.favourites || [];
  const key = JSON.stringify([category, cursor.seed, cursor.round,
    category !== 'Famous' && personal, category === 'Favourites' && saved]);
  if (card.quoteCache?.key !== key) {
    let rows = famous;
    if (category !== 'Famous') {
      const favourites = new Set(saved);
      rows = famous.concat(collection, personal).filter(([cat, text]) =>
        category === 'All' || category === cat || (category === 'Favourites' && favourites.has(text)));
    }
    card.quoteCache = { key, deck: shuffle(rows, cursor.seed, cursor.round) };
  }
  return card.quoteCache.deck;
}

function seconds(card) {
  return card.item.style.interval ?? limits.interval[2];
}

export function header(card, row) {
  const interval = seconds(card);
  const duration = interval % 3600 === 0 ? interval / 3600 + ' h' :
    interval % 60 === 0 ? interval / 60 + ' min' : interval + ' s';
  const pace = button(duration, () => {
    const next = intervals.find(value => value > interval) ?? intervals[0];
    card.engine.update(card, { style: { ...card.item.style, interval: next } });
  });
  pace.accessible_name = 'Shuffle interval · ' + duration;
  pace.add_style_class_name('prism-meta');
  row.add_child(pace);
}

function showQuote(card, body, text, author) {
  const words = label(text, 'prism-quote', true);
  words.y_expand = true;
  body.add_child(words);
  const credit = label(author, 'prism-meta');
  credit.style = 'color:' + card.accent + ';font-weight:700;';
  body.add_child(credit);
  if (card.lastQuote !== text) card.page = null;
  card.frame.read('quote page', words, text, 'quote', true);
  if (card.motion && card.lastQuote !== text) {
    const effect = card.item.style.quoteMotion || 'Fade';
    if (effect === 'Fade') {
      words.opacity = 0;
      const show = () => {
        if (words.mapped) {
          words.disconnect(id);
          words.ease({
            opacity: 255,
            duration: card.item.style.speed ?? 240
          });
        }
      };
      const id = words.connect('notify::mapped', show);
      show();
    }
    if (effect === 'Typewriter') {
      const scope = new Scope();
      words.connect('destroy', () => scope.close());
      card.frame.after(() => type(words.text));
      function type(page) {
        const chars = Array.from(page);
        let index = 0;
        const reveal = () => {
          index += Math.max(1, Math.ceil(chars.length / 18));
          words.text = chars.slice(0, index).join('');
          if (index < chars.length) scope.later(24, reveal);
        };
        reveal();
      }
    }
  }
  card.lastQuote = text;
}

function controls(card, cursor, text, length, move) {
  const row = box(false, 6);
  const favs = cursor.favourites || [];
  const starred = favs.includes(text);
  const play = button(cursor.paused ? 'Play quotes' : 'Pause quotes',
    () => card.save({ ...cursor, paused: !cursor.paused }),
    cursor.paused ? 'media-playback-start-symbolic' : 'media-playback-pause-symbolic');
  play.style = 'color:' + card.accent + ';';
  const previous = button('Previous quote', () => move(-1), 'go-previous-symbolic');
  const next = button('Next quote', () => move(1), 'go-next-symbolic');
  for (const control of [previous, play, next]) {
    if (length < 2) {
      control.reactive = false;
      control.opacity = 95;
    }
    row.add_child(control);
  }
  const count = label(card.width >= 260 ? (cursor.index + 1) + ' / ' + length : '', 'prism-meta');
  count.x_expand = true;
  count.style = 'text-align:center;';
  row.add_child(count);
  const star = button(starred ? 'Remove favourite' : 'Favourite', () => card.save({
    ...cursor, favourites: starred ? favs.filter(v => v !== text) : [...favs, text]
  }), starred ? 'starred-symbolic' : 'non-starred-symbolic');
  if (starred) star.style = 'color:' + card.accent + ';';
  row.add_child(star);
  return row;
}

export function render(card, body) {
  if (!famous) {
    body.add_child(label('Loading quotes…', 'prism-meta'));
    return;
  }
  const data = card.data;
  const category = categories.includes(data.category) ? data.category : 'Famous';
  const cursor = { ...data, seed: data.seed ?? card.quoteSeed, round: data.round || 0 };
  const deck = deckFor(card, cursor, category);
  cursor.index = (data.index || 0) % (deck.length || 1);
  const [cat, text, author] = deck[cursor.index] || [];
  if (text) showQuote(card, body, text, author || cat);
  else body.add_child(label(category === 'Personal' ? 'Expand to add a personal quote.' :
    category === 'Favourites' ? 'Star a quote to see it here.' : 'Offline quotes unavailable.', 'prism-meta', true));

  let editor;
  if (card.expanded) {
    body.add_child(button('Collection · ' + (category === 'Famous' ? 'Offline' : category), () => card.save({
      ...cursor, index: 0, round: 0,
      category: categories[(categories.indexOf(category) + 1) % categories.length]
    })));
    editor = entry('Add a personal quote…', '', value => {
      if (value) card.save({
        ...cursor, category: 'Personal', index: 0, round: 0,
        custom: [['Personal', value.slice(0, 500)], ...(cursor.custom || [])].slice(0, 100)
      });
    });
    body.add_child(editor);
  }
  if (!text) return;
  const move = step => card.save(advance(cursor, deck.length, step));
  if (!cursor.paused && deck.length > 1) {
    // Each redraw replaces the body. A one-shot timer belongs only to that body.
    const timer = new Scope();
    body.connect('destroy', () => timer.close());
    const tick = () => {
      if (editor && (editor.get_text() || global.stage.key_focus === editor.clutter_text))
        timer.later(seconds(card) * 1000, tick);
      else if (card.visible && !card.pending) move(1);
    };
    timer.later(seconds(card) * 1000, tick);
  }
  return controls(card, cursor, text, deck.length, move);
}
