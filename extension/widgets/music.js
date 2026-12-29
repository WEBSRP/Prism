import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import St from 'gi://St';
import Shell from 'gi://Shell';
import { speakers } from './speakers.js';
import Clutter from 'gi://Clutter';
import { Slider } from 'resource:///org/gnome/shell/ui/slider.js';
import { Scope } from '../core/scope.js';
import { watch } from '../providers/mpris.js';
import { artwork } from '../providers/artwork.js';
import { musicBars } from './musicBars.js';
import { box, label, button } from '../core/ui.js';
const clock = us => {
  const s = Math.floor(Math.max(0, us || 0) / 1e6);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};
export function start(card, scope) {
  card.players = new Map();
  card.queue = null;
  let current = '',
    cancelArt;
  scope.own(() => cancelArt?.());
  card.refreshArt = () => {
    const [, p] = selected(card);
    const uri = clean(p?.Metadata?.['mpris:artUrl'], 4096);
    if (isHistory(card, p)) {
      cancelArt?.();
      current = '';
      cancelArt = null;
      card.art = card.lastArt;
      return;
    }
    if (!uri) card.art = null;
    if (uri !== current) {
      cancelArt?.();
      current = uri;
      card.art = null;
      if (uri && uri.length < 4096) cancelArt = artwork(card, uri, card.settings.get_boolean('remote-art'), card.item.style.musicStyle === 'Album artwork', art => {
        if (scope.active && current === uri) {
          card.art = art;
          card.lastArt = art;
          card.draw();
        }
      });
    }
  };
  card.media = watch(scope, players => {
    card.players = players;
    card.queue = null;
    resumeSpotify(card);
    card.draw();
  });
  scope.own(() => {
    card.refreshArt = null;
    card.players = null;
    card.media = null;
    card.art = null;
    card.musicPanel = null;
    card.speakers = false;
    card.openPrompt = null;
    card.spotifyStart = null;
  });
}
const isSpotify = name => /^org\.mpris\.MediaPlayer2\.spotify(?:\.|$)/i.test(name);

function finishStart(card, message) {
  const request = card.spotifyStart;
  if (!request) return;
  card.spotifyStart = null;
  if (card.scope.cleanups.delete(request.timeout)) request.timeout();
  if (message) card.message(message);
  card.draw();
}

function resumeSpotify(card) {
  const request = card.spotifyStart;
  if (!request) return;
  const [name, player] = [...card.players].find(([bus]) => bus === request.name) ||
    [...card.players].find(([bus]) => isSpotify(bus)) || [];
  if (!player) return;
  if (player.PlaybackStatus === 'Playing') return finishStart(card);
  if (request.sent || player.CanControl === false || player.CanPlay === false) return;
  request.sent = true;
  card.media.invoke(name, 'Play').catch(() => {
    if (card.spotifyStart === request) finishStart(card, 'Spotify declined playback');
  });
}

function startSpotify(card, track) {
  if (card.spotifyStart) return;
  const timeout = card.scope.later(15000, () =>
    finishStart(card, 'Spotify could not resume. Check your sign-in and playback queue.'));
  card.spotifyStart = {name: track.name, timeout, sent: false};
  try {
    if (![...card.players.keys()].some(isSpotify)) card.engine.launchSpotify(track.desktop);
    resumeSpotify(card);
  } catch {
    finishStart(card, 'Could not start Spotify');
  }
}

function selected(card) {
  const players = [...(card.players || [])];
  const { source, lastTrack } = card.data;
  const current = players.find(([name]) => name === source) ||
    players.find(([, p]) => p.PlaybackStatus === 'Playing') ||
    players.find(([name]) => name === lastTrack?.name);
  // A different idle browser session must not replace the song the user just closed.
  if (current || lastTrack?.title) return current || [];
  return players.find(([, p]) => p.PlaybackStatus === 'Paused') || players[0] || [];
}
const playerName = name => name?.replace('org.mpris.MediaPlayer2.', '').split('.')[0] || '';
const clean = (value, length = 180) => typeof value === 'string' ? value.trim().slice(0, length) : '';
const artist = meta => Array.isArray(meta['xesam:artist']) ? clean(meta['xesam:artist'].slice(0, 5).join(' · ')) : '';
function isHistory(card, player) {
  return !!card.data.lastTrack?.title && (!player || player.PlaybackStatus === 'Stopped' ||
    (player.PlaybackStatus !== 'Playing' && !player.Metadata?.['xesam:title']));
}
function remember(card, name, player, meta) {
  const title = clean(meta['xesam:title']);
  if (!title || !['Playing', 'Paused'].includes(player?.PlaybackStatus)) return;
  const previous = card.data.lastTrack;
  const lastTrack = {
    name, title, artist: artist(meta),
    identity: clean(player.Identity, 64) || playerName(name),
    desktop: clean(player.DesktopEntry, 160)
  };
  if (JSON.stringify(previous) === JSON.stringify(lastTrack)) return;
  card.lastArt = null;
  try {
    card.save({ ...card.data, lastTrack }, false);
  } catch {
    card.message('Could not save the last song');
  }
}

export function onExpansion(card) {
  card.musicPanel = null;
  card.speakers = false;
  card.openPrompt = null;
}
export function header(card, row, title) {
  const [name, player] = selected(card);
  const source = isHistory(card, player) ? 'Last played' : clean(player?.Identity, 48) || playerName(name);
  if (card.expanded && !card.speakers && !card.openPrompt) {
    row.add_child(button(card.musicPanel ? 'Back to record' : 'Player options', () => {
      card.musicPanel = card.musicPanel ? null : 'options';
      card.page = null;
      card.draw();
    }, card.musicPanel ? 'go-previous-symbolic' : 'view-more-symbolic'));
  }
  if (source) title.text = 'MUSIC  ·  ' + source.toUpperCase();
  row.add_child(button(card.speakers ? 'Back to music' : 'Speaker controls', () => {
    card.musicPanel = null;
    card.speakers = !card.speakers;
    card.openPrompt = null;
    card.draw();
  }, card.speakers ? 'go-previous-symbolic' : 'audio-volume-high-symbolic'));
}
function requestOpen(card, track) {
  if (isSpotify(track.name) && card.data.spotifyBackground !== false) {
    card.openPrompt = {track, background: true};
    card.draw();
    return;
  }
  const id = playerName(track.name);
  const candidates = [track.desktop, id];
  if (id.toLowerCase() === 'spotify') candidates.push('com.spotify.Client');
  const app = candidates.filter(key => /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,159}$/.test(key))
    .map(key => Shell.AppSystem.get_default().lookup_app(key.replace(/\.desktop$/, '') + '.desktop'))
    .find(Boolean);
  card.openPrompt = { track, app };
  card.draw();
}
function prompt(card, body) {
  const { track, app, background } = card.openPrompt;
  const running = card.players?.has(track.name);
  const name = app?.get_name() || track.identity;
  const cancel = () => {
    card.openPrompt = null;
    card.draw();
  };
  body.add_child(label(track.title, 'prism-track'));
  body.add_child(label(background ? 'Resume Spotify in the background?' :
    running || app ? 'Open ' + name + '? Resume playback in the player.' :
    'Open ' + name + ' manually to continue playback.', '', true));
  const choices = box();
  choices.add_child(button('Cancel', cancel));
  if (background || running || app) choices.add_child(button('Open player', async () => {
    cancel();
    if (background) return startSpotify(card, track);
    try {
      if (running) await card.media.invoke(track.name, 'Raise');
      else app.activate();
    } catch {
      card.message('Could not open the player');
    }
  }));
  body.add_child(choices);
}

function record(card, playing, size) {
  const disc = new St.Widget({
    layout_manager: new Clutter.BinLayout(),
    width: size,
    height: size,
    x_align: Clutter.ActorAlign.CENTER,
    y_align: Clutter.ActorAlign.CENTER
  });
  const icon = (file, n) => new St.Icon({
    gicon: new Gio.FileIcon({
      file: Gio.File.new_for_path(file)
    }),
    icon_size: n,
    x_align: Clutter.ActorAlign.CENTER,
    y_align: Clutter.ActorAlign.CENTER
  });
  disc.add_child(icon(card.path + '/assets/vinyl.svg', disc.width));
  if (card.art?.path) disc.add_child(icon(card.art.path, Math.round(disc.width * (card.item.style.musicStyle === 'Album artwork' ? 1 : .68))));
  disc.set_pivot_point(.5, .5);
  const square = card.item.style.musicStyle === 'Album artwork';
  disc.rotation_angle_z = square ? 0 : card.recordAngle || 0;
  disc.connect('destroy', () => {
    card.recordAngle = disc.rotation_angle_z % 360;
  });
  if (playing && card.motion && card.profile !== 'Eco' && !['Compact', 'Album artwork'].includes(card.item.style.musicStyle) && card.item.style.spin !== false) {
    disc.connect('notify::mapped', () => {
      if (!disc.mapped) {
        disc.remove_transition('rotation');
        return;
      }
      const turn = new Clutter.PropertyTransition({
        property_name: 'rotation-angle-z',
        duration: 19000,
        progress_mode: Clutter.AnimationMode.LINEAR,
        repeat_count: -1
      });
      turn.set_from(disc.rotation_angle_z);
      turn.set_to(disc.rotation_angle_z + 360);
      disc.add_transition('rotation', turn);
    });
  }
  return disc;
}

export function render(card, body) {
  if (card.spotifyStart) {
    body.add_child(label('Starting Spotify…', 'prism-track'));
    body.add_child(button('Cancel', () => finishStart(card)));
    return;
  }
  const [name, p] = selected(card);
  const meta = p?.Metadata || {};
  const playing = p?.PlaybackStatus === 'Playing';
  remember(card, name, p, meta);
  card.refreshArt?.();
  if (card.art?.path && !isHistory(card, p)) card.lastArt = card.art;
  const last = isHistory(card, p) ? card.data.lastTrack : null;
  if (!last || last.name !== card.openPrompt?.track.name) card.openPrompt = null;
  if (card.openPrompt) return prompt(card, body);
  if (card.speakers) {
    if (!card.frame.tight) body.add_child(label('Sound output', 'prism-track'));
    speakers(card, body);
    return;
  }

  const style = card.item.style;
  const action = async fn => {
    try {
      await fn();
    } catch {
      if (card.visible) card.message('Player declined the control');
    }
  };
  const invoke = (method, args) => action(() => card.media.invoke(name, method, args));
  const set = (key, type, value) => action(() => card.media.set(name, key, type, value));
  if (card.expanded && card.musicPanel)
    return options(card, body, name, p, meta, last, set);
  const hero = box(true, Math.min(style.spacing ?? 3, 6));
  const hasControls = !!(name || last);
  const small = card.frame.tight;
  hero.y_expand = true;
  hero.y_align = Clutter.ActorAlign.CENTER;
  if (style.musicStyle !== 'Compact') {
    card.frame.after(() => {
      const space = card.frame.free() - 5;
      const size = Math.floor(Math.min(card.width * .78, card.expanded ? 216 : 240, space));
      if (size >= 34) hero.insert_child_at_index(record(card, playing, size), 0);
    });
  }
  const title = label(last?.title || clean(meta['xesam:title']) || 'Between tracks', 'prism-track');
  title.x_align = Clutter.ActorAlign.CENTER;
  hero.add_child(title);
  if (!small) {
    const byline = label(last?.artist || (last ? last.identity : artist(meta)) ||
      (name ? 'Artist unavailable' : 'Open a media player'), 'prism-meta');
    byline.x_align = Clutter.ActorAlign.CENTER;
    hero.add_child(byline);
  }
  body.add_child(hero);
  const controls = box(false, 12);
  controls.x_align = Clutter.ActorAlign.CENTER;
  function control(text, icon, ok, fn) {
    const btn = button(text, fn, icon);
    btn.can_focus = btn.reactive = !!ok;
    btn.opacity = ok ? 255 : 96;
    controls.add_child(btn);
  }
  if (last) {
    control('Play', 'media-playback-start-symbolic', true, () => requestOpen(card, last));
  } else if (name) {
    control('Previous', 'media-skip-backward-symbolic', p.CanGoPrevious, () => invoke('Previous'));
    control(playing ? 'Pause' : 'Play', playing ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic', playing ? p.CanPause : p.CanPlay, () => invoke('PlayPause'));
    control('Next', 'media-skip-forward-symbolic', p.CanGoNext, () => invoke('Next'));
  }
  if (hasControls) body.add_child(controls);
  if (!name || last) return;
  const length = meta['mpris:length'];
  const stamp = p.stamp ?? GLib.get_monotonic_time();
  const playbackTime = () => {
    const elapsed = playing ? (GLib.get_monotonic_time() - stamp) * (p.Rate ?? 1) : 0;
    return Math.max(0, (p.Position ?? 0) + elapsed);
  };
  if (!small && card.profile === 'Performance' && card.settings.get_boolean('music-bars')) {
    const track = [clean(meta['mpris:trackid']), clean(meta['xesam:title']), artist(meta)].join('/');
    // Some players omit Position. Keep their animation continuous across redraws.
    const barTime = playing && !Number.isFinite(p.Position) ? GLib.get_monotonic_time : playbackTime;
    body.add_child(musicBars(card.gradientEnd, card.motion, playing, track, barTime));
  }
  if (!card.expanded) return;
  if (length > 0) {
    const position = () => Math.min(length, playbackTime());
    const elapsed = label(clock(position()) + '   /   ' + clock(length));
    body.add_child(elapsed);
    const life = new Scope();
    elapsed.connect('destroy', () => life.close());
    let seek,
      dragging = false,
      syncing = false,
      debounce;
    if (p.CanSeek && meta['mpris:trackid']) {
      seek = new Slider(position() / length);
      const commit = () => invoke('SetPosition', new GLib.Variant('(ox)', [meta['mpris:trackid'], Math.round(seek.value * length)]));
      seek.connect('drag-begin', () => {
        dragging = true;
      });
      seek.connect('drag-end', () => {
        dragging = false;
        commit();
      });
      seek.connect('notify::value', () => {
        if (dragging || syncing) return;
        if (debounce) {
          debounce();
          life.cleanups.delete(debounce);
        }
        debounce = life.later(100, () => {
          debounce = null;
          commit();
        });
      });
      body.add_child(seek);
    }
    function tick() {
      if (!dragging && !debounce) {
        elapsed.text = clock(position()) + '   /   ' + clock(length);
        if (seek) {
          syncing = true;
          seek.value = position() / length;
          syncing = false;
        }
      }
      if (position() < length) life.later(1000, tick);
    }
    if (playing) life.later(1000, tick);
  }
  const transport = box(false, 6);
  const background = isSpotify(name) && card.data.spotifyBackground !== false;
  const open = button('Open player', () => invoke(background ? 'Play' : 'Raise'));
  open.x_expand = true;
  transport.add_child(open);
  if (p.CanControl && typeof p.Shuffle === 'boolean')
    transport.add_child(button(p.Shuffle ? 'Shuffle on' : 'Shuffle off', () => set('Shuffle', 'b', !p.Shuffle)));
  if (p.CanControl && p.LoopStatus)
    transport.add_child(button('Repeat · ' + p.LoopStatus, () => set('LoopStatus', 's', {
      None: 'Track', Track: 'Playlist', Playlist: 'None'
    }[p.LoopStatus] || 'None')));
  return transport;
}

function options(card, body, name, p, meta, last, set) {
  if (card.musicPanel === 'lyrics' && typeof meta['xesam:asText'] === 'string') {
    const words = label('', '', true);
    body.add_child(words);
    card.frame.read('lyrics', words, meta['xesam:asText'].slice(0, 4000), name);
    return;
  }
  if (card.musicPanel === 'queue' && card.queue) {
    body.add_child(label('Up next', 'prism-title'));
    card.frame.pages('tracks', card.queue, title => label(title), name);
    return;
  }
  body.add_child(label(last?.title || clean(meta['xesam:album']) || 'Players', 'prism-title'));
  if (last) {
    body.add_child(button('Forget last song', () => {
      const data = { ...card.data };
      delete data.lastTrack;
      card.lastArt = null;
      card.art = null;
      card.save(data);
    }));
  } else if (name) {
    if (p.CanControl && typeof p.Volume === 'number') {
      const volume = box();
      volume.add_child(button('− Vol', () => set('Volume', 'd', Math.max(0, p.Volume - .1))));
      volume.add_child(button('+ Vol', () => set('Volume', 'd', Math.min(1, p.Volume + .1))));
      body.add_child(volume);
    }
    if (typeof meta['xesam:asText'] === 'string' && meta['xesam:asText'])
      body.add_child(button('Lyrics', () => { card.musicPanel = 'lyrics'; card.draw(); }));
    body.add_child(button('Show player queue', async () => {
      const life = card.scope;
      try {
        const rows = await card.media.tracks(name);
        if (life?.active && card.musicPanel === 'options' && selected(card)[0] === name) {
          card.queue = rows.length ? rows : ['Queue is empty'];
          card.musicPanel = 'queue';
          card.draw();
        }
      } catch {
        if (life?.active) card.message('This player does not expose a queue');
      }
    }));
  }
  const players = [...card.players.keys()];
  if (card.data.source) players.unshift('');
  if (!players.length && !last) body.add_child(label('No connected players', 'prism-meta'));
  card.frame.pages('players', players, source => button(source ? source.replace('org.mpris.MediaPlayer2.', '') :
    'Automatic player selection', () => {
      card.musicPanel = null;
      card.save({ ...card.data, source });
      card.draw();
    }));
}
