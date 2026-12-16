import St from 'gi://St';
import Clutter from 'gi://Clutter';
import { Scope } from '../core/scope.js';
import { box, button, label } from '../core/ui.js';
import { options, services, selection, picked } from '../core/scoreSettings.js';
import { watch } from '../providers/scores.js';
import { teamLogos } from '../providers/teamLogos.js';

const sports = { cricket: 'Cricket', football: 'Football' };
function preferred(card, sport) {
  const keyed = ['api', 'prefer'].includes(card.settings.get_string(sport + '-source'));
  return services[sport][keyed ? 1 : 0];
}
export function start(card, scope, subscribe = watch) {
  let feed;
  const state = card.scores = {
    paused: card.data.paused === true,
    select(sport, match = '', explicit = false) {
      card.page = null;
      const key = sport && JSON.stringify([sport, match, options(card.settings, sport)]);
      const snapshot = key && card.scoreSnapshot?.key === key ? card.scoreSnapshot : null;
      Object.assign(state, {sport, match, key, view: 'Match', changed: null, error: '',
        data: null, logos: [], source: '', warning: '', remaining: null, checked: null, alternate: ''}, snapshot);
      state.connect(explicit);
    },
    connect(explicit = false) {
      feed?.close();
      state.busy = false;
      state.refresh = null;
      const {sport, match, paused} = state;
      if (sport && card.settings.get_boolean('scores-enabled')) {
        const current = feed = new Scope();
        const snapshot = state.data ? {data: state.data, checked: state.checked,
          alternate: state.alternate, remaining: state.remaining, warning: state.warning} : null;
        state.refresh = subscribe(card, current, sport, match, (data, error, meta = {}) => {
          if (!current.active) return;
          state.error = error;
          if (data) {
            const source = meta.source || preferred(card, sport);
            state.changed = match && state.source === source && data.state === 'live' ? state.data : null;
            const result = {key: state.key, data, source, warning: meta.warning, remaining: meta.remaining,
              checked: meta.checked ?? Date.now(), alternate: meta.alternate || state.alternate};
            Object.assign(state, result);
            // Keep one match in memory while hidden or browsing other games.
            if (match) {
              card.scoreSnapshot = result;
              teamLogos(card, current, source, data.teams, logos => {
                if (!current.active || card.scoreSnapshot !== result) return;
                result.logos = state.logos = logos;
                card.draw();
              }).catch(() => {}); // A missing badge must never hide the score.
            }
            if (match && data.id === match && data.start && !card.data.identity)
              card.save(picked(sport, match, data, paused), false);
          }
          card.draw();
        }, {paused, snapshot, onBusy: busy => {
          state.busy = busy;
          card.draw();
        }});
        // A deliberate picker action may load one new screen in manual mode.
        if (paused && explicit && !snapshot) state.refresh();
      }
      card.draw();
    },
    toggle() {
      const paused = !state.paused;
      card.save(selection({...card.data, paused}));
      state.paused = paused;
      state.connect();
    },
    restore() {
      const { sport, match } = selection(card.data);
      if (card.settings.get_boolean('scores-enabled') && match) state.select(sport, match);
      else state.select(null);
    },
    browse(sport) {
      if (!card.settings.get_boolean('scores-enabled')) card.settings.set_boolean('scores-enabled', true);
      state.select(sport, '', true);
    },
    follow(match) {
      const {sport, data, paused} = state;
      card.save(picked(sport, match, data.find(item => item.id === match), paused));
      state.select(sport, match, true);
    }
  };
  scope.on(card.settings, 'changed::scores-enabled', () => {
    if (!card.settings.get_boolean('scores-enabled')) card.scoreSnapshot = null;
    state.restore();
  });
  scope.on(card.settings, 'changed', (_settings, name) => {
    if (state.sport && ['-source', '-revision', '-limit'].some(k => name === state.sport + k))
      state.select(state.sport, state.match);
  });
  scope.own(() => {
    feed?.close();
    card.scores = null;
  });
  state.restore();
}

export function header(card, row, title) {
  const s = card.scores;
  if (!s.sport) return;
  if (card.width < 340) row.style = 'spacing:3px;';
  title.text = s.match ? sports[s.sport].toUpperCase() : 'MATCHES';
  if (!card.frame.tight && s.remaining != null && !card.expanded) title.text += ' · API';
  if (s.match || s.paused || s.error) {
    const phase = s.error && s.data ? 'STALE' : s.paused ? 'PAUSED' : { live: '● LIVE', final: 'FINAL', upcoming: 'NEXT' }[s.data?.state];
    if (phase) {
      const chip = label(phase, 'prism-score-phase');
      if (phase.includes('LIVE') && !s.error) chip.add_style_class_name('prism-score-live');
      row.add_child(chip);
    }
  }
  if (s.match) {
    row.add_child(button('Change match', () => s.browse(s.sport), 'view-list-symbolic'));
  } else if (card.data.match) row.add_child(button('Back to match', s.restore, 'go-previous-symbolic'));
}

function tabs(items, selected, action) {
  const row = box(false, 4);
  for (const [id, name] of Object.entries(items)) {
    const b = button(name, () => action(id));
    b.x_expand = true;
    if (id === selected) b.add_style_class_name('prism-choice');
    row.add_child(b);
  }
  return row;
}

function line(left, middle, right) {
  const row = box(false, 7);
  if (left) row.add_child(label(left, 'prism-score-tag'));
  const name = label(middle, 'prism-score-name');
  name.x_expand = true;
  row.add_child(name);
  if (right) row.add_child(label(right, 'prism-score-value'));
  return row;
}

function fixture(s, item) {
  const [a, b] = item.teams;
  const name = a.name + ' v ' + b.name;
  const open = button(name, () => s.follow(item.id));
  const column = box(true, 1);
  const live = item.state === 'live';
  const status = live ? 'LIVE' : item.state === 'final' ? 'Final' : 'Next';
  const top = line(status, name, item.clock);
  if (live) top.get_first_child().add_style_class_name('prism-score-live');
  column.add_child(top);
  if (s.sport === 'cricket') column.add_child(label([item.description, item.status].filter(Boolean).join(' · '), 'prism-meta'));
  else if (item.state !== 'upcoming')
    column.add_child(label([a.code, a.score, '–', b.score, b.code].join('  '), 'prism-meta'));
  open.set_child(column);
  return open;
}

function animate(card, actor) {
  if (!card.motion || !card.scores.changed || !card.actor.mapped) return;
  card.frame.after(() => {
    if (!actor.mapped) return;
    actor.set_pivot_point(.5, .5);
    actor.set_scale(.88, .88);
    actor.translation_y = 5;
    actor.save_easing_state();
    actor.set_easing_duration(card.item.style.speed ?? 320);
    actor.set_easing_mode(Clutter.AnimationMode.EASE_OUT_BACK);
    actor.set_scale(1, 1);
    actor.translation_y = 0;
    actor.restore_easing_state();
  });
}

function scoreboard(card, data) {
  const s = card.scores;
  const cricket = s.sport === 'cricket';
  const row = box(false, 5);
  if (card.expanded) row.add_style_class_name('prism-score-wide');
  const [home, away] = data.teams.map((t, index) => {
    const team = box(true, 1);
    team.width = 1; // Share the space left by the central clock equally.
    team.x_expand = true;
    team.add_style_class_name('prism-score-team');
    const active = cricket && data.batting === t.id && data.state === 'live';
    const name = label((active ? '● ' : '') + (card.expanded ? t.name : t.code), 'prism-score-team-name');
    if (active) name.style = 'color:' + card.accent + ';';
    const logo = s.logos[index];
    if (logo) {
      const title = box(false, card.frame.tight ? 3 : 5);
      const size = card.expanded ? 34 : card.frame.tight ? 16 : 21;
      title.add_child(new St.Icon({
        gicon: logo, icon_size: size, style_class: 'prism-team-logo',
        accessible_name: t.name + ' logo', y_align: Clutter.ActorAlign.CENTER
      }));
      title.add_child(name);
      team.add_child(title);
      if (!card.expanded && !card.frame.tight) team.style = 'padding:3px 5px;';
    } else team.add_child(name);
    const runs = label(t.score || '–', 'prism-score-number');
    team.add_child(runs);
    if (cricket) team.add_child(label(t.overs ? t.overs + ' ov' : '–', 'prism-score-sub'));
    else if (t.penalties) team.add_child(label('Pens ' + t.penalties, 'prism-score-sub'));
    for (const child of team.get_children()) child.x_align = Clutter.ActorAlign.CENTER;
    const prior = s.changed?.teams[index];
    if (prior && (prior.score !== t.score || prior.overs !== t.overs || prior.penalties !== t.penalties))
      animate(card, runs);
    return team;
  });
  const middle = box(true, 2);
  middle.y_align = Clutter.ActorAlign.CENTER;
  const stamp = label(data.clock || 'v', 'prism-score-time');
  stamp.style = 'color:' + card.accent + ';';
  middle.add_child(stamp);
  if (cricket && data.current) middle.add_child(label('Inn ' + data.current, 'prism-score-sub'));
  else if (!cricket && data.state === 'live' && data.period) middle.add_child(label(data.period, 'prism-score-sub'));
  row.add_child(home);
  row.add_child(middle);
  row.add_child(away);
  return row;
}

function cricket(card, body, d) {
  const wide = card.expanded;
  const tight = card.frame.tight;
  if (d.status && (!tight || !d.players.length)) body.add_child(label(d.status, 'prism-score-status', wide));
  const rows = d.players.slice(0, wide ? 4 : 3).map(p => () => line(p.role, p.name, p.value));
  if (d.balls.length && (!tight || wide)) {
    const balls = box(false, 4);
    balls.x_align = Clutter.ActorAlign.CENTER;
    for (const ball of d.balls.slice(wide ? -8 : -6)) {
      const chip = label(ball === '0' ? '•' : ball, 'prism-ball');
      if (/w/i.test(ball) && !/wd/i.test(ball)) chip.add_style_class_name('prism-wicket');
      else if (['4', '6'].includes(ball)) chip.add_style_class_name('prism-score-live');
      balls.add_child(chip);
    }
    body.add_child(balls);
    const prior = card.scores.changed;
    if (prior && (d.balls.join() !== prior.balls.join() ||
        d.innings.at(-1)?.overs !== prior.innings.at(-1)?.overs)) animate(card, balls.get_last_child());
  }
  if (wide || d.innings.length > 2 || !rows.length) {
    if (d.rate) rows.push(() => line('CRR', d.rate, d.required ? 'Required  ' + d.required : ''));
    for (const inn of d.innings) {
      const team = d.teams.find(t => t.id === inn.team);
      rows.push(() => line('Inn ' + inn.id, team?.name, inn.score + '  ·  ' + inn.overs + ' ov'));
    }
  }
  if (!rows.length && !d.status) body.add_child(label('Awaiting scorecard', 'prism-meta'));
  if (rows.length) card.frame.pages('scorecard', rows, make => make(), d.id);
}

function football(card, body, d) {
  const s = card.scores;
  const rows = [];
  if (card.expanded) {
    body.add_child(tabs({ Match: 'Stats', Events: 'Events', Players: 'Lineups' }, s.view, v => {
      s.view = v;
      card.draw();
    }));
  }
  const view = card.expanded ? s.view : 'Match';
  if (view === 'Players') {
    for (const player of d.lineups)
      rows.push(() => line(player.team, player.name, [player.position, player.change].filter(Boolean).join(' ')));
  } else {
    const events = view === 'Events' ? d.events : d.events.slice(0, 1);
    for (const e of events) rows.push(() => {
      const name = line(e.minute, e.player, e.team);
      if (e.goal) name.get_first_child().add_style_class_name('prism-score-live');
      const event = box(true, 0);
      event.add_child(name);
      event.add_child(label(e.action, 'prism-score-status'));
      if (e === d.events[0] && e.time !== s.changed?.events[0]?.time) animate(card, event);
      return event;
    });
    if (view === 'Match') {
      for (const [name, home, away] of d.metrics) rows.push(() => {
        const metric = line(home, name, away);
        metric.get_child_at_index(1).add_style_class_name('prism-score-status');
        const a = parseFloat(home), b = parseFloat(away);
        if (!card.expanded || !Number.isFinite(a + b) || Math.min(a, b) < 0 || !(a + b > 0)) return metric;
        const group = box(true, 4);
        group.add_child(metric);
        const bar = new St.Widget({layout_manager: new Clutter.BinLayout()});
        const left = box(), right = box();
        left.add_style_class_name('prism-score-bar');
        right.add_style_class_name('prism-score-bar');
        left.style = 'background-color:' + card.accent + ';';
        right.style = 'background-color:' + card.foreground + ';';
        right.opacity = 130;
        bar.add_child(left);
        bar.add_child(right);
        left.x_expand = right.x_expand = true;
        right.set_pivot_point(1, 0);
        left.scale_x = a / (a + b);
        right.scale_x = b / (a + b);
        group.add_child(bar);
        return group;
      });
    }
  }
  if (rows.length) card.frame.pages('match details', rows, make => make(), d.id + view);
  else body.add_child(label(view === 'Players' ? 'No published lineups' : 'No player events reported', 'prism-score-status'));
}

export function ageText(elapsed) {
  if (elapsed < 60000) return 'Updated just now';
  if (elapsed < 3600000) return 'Updated ' + Math.floor(elapsed / 60000) + ' min ago';
  if (elapsed < 86400000) return 'Updated ' + Math.floor(elapsed / 3600000) + ' h ago';
  return 'Updated ' + Math.floor(elapsed / 86400000) + ' d ago';
}

function controls(card) {
  const s = card.scores;
  const footer = box(true, 2);
  if (card.expanded && s.data) {
    const info = s.sport === 'football' && s.match ? s.data.status : '';
    const provider = s.source || services[s.sport][0];
    const quota = s.remaining != null ? s.remaining + ' calls left' : '';
    if (s.warning && !s.error)
      footer.add_child(label('Fallback · ' + s.warning, 'prism-score-sub', true));
    footer.add_child(label([info, provider, quota].filter(Boolean).join('  ·  '), 'prism-score-sub'));
  }
  if (s.error && s.data && card.expanded)
    footer.add_child(label(s.error, 'prism-score-sub', true));
  const row = box(false, 4);
  const pause = button(s.paused ? 'Resume automatic updates' : 'Pause automatic updates',
    s.toggle, s.paused ? 'media-playback-start-symbolic' : 'media-playback-pause-symbolic');
  const refresh = button('Refresh scores', () => s.refresh(), 'view-refresh-symbolic');
  for (const b of [pause, refresh]) b.add_style_class_name('prism-score-control');
  if (s.busy) {
    refresh.reactive = refresh.can_focus = false;
    refresh.opacity = 100;
  }
  const age = label(s.busy ? 'Updating…' : s.paused ? 'Manual only' : 'Refresh scores', 'prism-score-sub');
  age.x_expand = true;
  // Update only this label, at the next change of displayed unit. No network
  // work, full card rebuild or animation on these ticks.
  if (s.checked && !s.busy) {
    const scope = card.scope;
    let timer;
    const tick = () => {
      const elapsed = Math.max(0, Date.now() - s.checked);
      age.text = ageText(elapsed);
      const unit = elapsed < 3600000 ? 60000 : elapsed < 86400000 ? 3600000 : 86400000;
      timer = scope.later(unit - elapsed % unit, tick);
    };
    age.connect('destroy', () => {
      if (scope.cleanups.delete(timer)) timer();
    });
    tick();
  }
  row.add_child(pause);
  row.add_child(age);
  row.add_child(refresh);
  footer.add_child(row);
  return footer;
}

export function render(card, body) {
  const s = card.scores;
  if (!s.sport) {
    body.y_align = Clutter.ActorAlign.CENTER;
    body.add_child(label('Follow a match', 'prism-list-title'));
    body.add_child(label('Choose a sport to allow scores and team logos from your selected sources.', 'prism-meta', true));
    body.add_child(tabs(sports, '', sport => s.browse(sport)));
    return;
  }
  if (!s.match) body.add_child(tabs(sports, s.sport, sport => s.browse(sport)));
  const d = s.data;
  if (s.match && !card.expanded) {
    const padding = Math.min(card.item.style.padding ?? 16, card.frame.tight ? 7 : 11);
    card.frame.outer.style += 'padding-top:' + padding + 'px;padding-bottom:' + padding + 'px;spacing:3px;';
    body.style = 'spacing:' + Math.min(card.frame.gap, 3) + 'px;';
  }
  if (!d) {
    const names = s.match && card.data.identity?.names;
    if (names) body.add_child(label(names.join(' v '), 'prism-task'));
    const prompt = s.paused && !s.busy ? 'Tap refresh to check scores' : 'Checking ' + preferred(card, s.sport) + '…';
    body.add_child(label(s.error || prompt, 'prism-meta', true));
    return controls(card);
  }
  if (!s.match) {
    if (d.length) card.frame.pages('matches', d, item => fixture(s, item), s.sport);
    else body.add_child(label('No matches listed today', 'prism-meta'));
  } else {
    if (card.expanded) body.add_child(label([d.league, d.description].filter(Boolean).join(' · '), 'prism-score-status'));
    body.add_child(scoreboard(card, d));
    if (s.sport === 'cricket') cricket(card, body, d);
    else football(card, body, d);
    card.frame.after(() => s.changed = null);
  }
  return controls(card);
}
