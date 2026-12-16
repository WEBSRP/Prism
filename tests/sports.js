import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { teamLogos } from '../extension/providers/teamLogos.js';
import { Scope } from '../extension/core/scope.js';
// Synthetic games only for the isolated native test stage.
export const cricket = {
  id: '123', state: 'live', clock: 'T20', current: '2', batting: 'b',
  teams: [{ id:'a', name:'Harbour', code:'HBR', score:'181/5', overs:'20.0' },
    { id:'b', name:'Riverside', code:'RIV', score:'142/3', overs:'16.2' }],
  league: 'Summer Cup', description: 'Semi-final', status: 'Riverside need 40 from 22 balls',
  balls: ['1','4','0','W','2','6'], rate:'8.69', required:'10.91',
  players: [{role:'Bat *', name:'Arun Shah', value:'63 (37)'}, {role:'Bat', name:'Noah Ali', value:'28 (19)'},
    {role:'Bowl', name:'Liam Roy', value:'1/29  3.2'}, {role:'Prev',name:'Isaac Patel',value:'2/34  4.0'}],
  innings:[{id:'1',team:'a',score:'181/5',overs:'20.0'}, {id:'2',team:'b',score:'142/3',overs:'16.2'}]
};
export const football = {
  id:'456', state:'live', clock:"72'", period:'2nd', league:'City League', status:'Second Half',
  teams:[{id:'a',name:'North City',code:'NCT',score:'2'}, {id:'b',name:'East United',code:'EUT',score:'1'}],
  events:[{time:4200,minute:"70'",team:'NCT',player:'Marco Diaz',goal:true,action:'Goal'}],
  metrics:[['Possession','57%','43%'],['Shots','12','8'],['On target','7','3'],['Corners','3','4'],['Saves','2','5']],
  lineups:[{team:'NCT',name:'Leo Hill',position:'GK',change:''}]
};
// Original emblems for the fictional teams in the documentation preview.
const emblems = [
  '<circle cx="32" cy="32" r="31" fill="#ffa45c"/><circle cx="32" cy="32" r="26" fill="#1e3157"/><path d="M28 8 13 37h15zm4 3v26h18zM9 41h46l-8 8H17z" fill="#ffe5a7"/>',
  '<path fill="#5ce1de" d="M32 1 61 12v15Q61 51 32 63 3 51 3 27V12Z"/><path fill="#1a447a" d="m32 6 24 9v12q0 20-24 30Q8 47 8 27V15Z"/><path fill="#89fcfb" d="m10 33 14-18 10 11 6-6 14 13zM14 38q9-6 18-1t18-1v6q-9 6-18 1t-18 1z"/>',
  '<path fill="#ffdf88" d="M4 5h56v32L32 63 4 37Z"/><path fill="#bc3440" d="M9 10h46v25L32 56 9 35Z"/><path fill="#fff5db" d="M15 16h8l18 16V16h8v20l-6 6-20-16v16l-8-7z"/>',
  '<circle cx="32" cy="32" r="31" fill="#a8c5ff"/><circle cx="32" cy="32" r="26" fill="#424ca4"/><path fill="#fff3c1" d="m32 7 6 17h18L41 35l6 18-15-11-15 11 6-18L8 24h18z"/>'
].map(mark => Gio.BytesIcon.new(new GLib.Bytes(new TextEncoder().encode(
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">' + mark + '</svg>'))));

export function fixture(card, sport, data) {
  card.scores.logos = sport === 'cricket' ? emblems.slice(0, 2) : emblems.slice(2);
  Object.assign(card.scores, {sport, match:data.id || '', data, checked:Date.now() - 180000, paused: sport === 'football'});
  card.draw();
}

export async function checkScores(card, actors, texts, assert, wait) {
  const iconScope = new Scope();
  const pair = [{logo:'fixture-home'}, {logo:'fixture-away'}];
  const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  let reads = 0, result;
  const read = async () => { reads++; return [pixel, '']; };
  const receive = icons => result = icons;
  await teamLogos(card, iconScope, 'ESPN', pair, receive, read);
  assert(result[0] instanceof Gio.BytesIcon && !result[1], 'Independent missing team logo');
  await teamLogos(card, iconScope, 'ESPN', pair.slice().reverse(), receive, read);
  assert(reads === 1 && !result[0] && result[1], 'Cache follows team URL, not home or away');
  await teamLogos(card, iconScope, 'ESPN', [{logo:'late'}, {}], receive, async () => {
    iconScope.close();
    return [pixel, ''];
  });
  assert(!result[0], 'No late logo after suspension');
  const settings = card.settings;
  const feeds = [];
  global.stage.show();
  card.drawNow();
  card.scope.close();
  card.scope = new Scope();
  const subscribe = (_card, scope, sport, match, update, config) => {
    const feed = {scope, sport, match, update, config, manual:0};
    feeds.push(feed);
    return () => feed.manual++;
  };
  card.module.start(card, card.scope, subscribe);
  const press = name => {
    const b = actors(card.actor).find(a => a.accessible_name === name);
    assert(b?.reactive, 'Missing ' + name);
    b.emit('clicked', 1);
    card.drawNow();
  };
  card.drawNow();
  assert(!feeds.length, 'Consent required');
  press('Cricket');
  feeds.at(-1).update(Array(15).fill(cricket), '');
  card.drawNow();
  press('Next matches');
  press('Harbour v Riverside');
  assert(card.data.match === '123' && !feeds[0].scope.active, 'Pick and cancel list');
  feeds.at(-1).update(cricket, '');
  card.drawNow();
  assert(texts(card.actor).includes('142/3') && texts(card.actor).includes('Arun Shah'), 'Cricket detail');
  assert(texts(card.actor).includes('Liam Roy'), 'Bowler still fits with refresh bar');
  const active = feeds.at(-1);
  press('Pause automatic updates');
  const paused = feeds.at(-1);
  assert(!active.scope.active && paused.config.paused && card.data.paused &&
    texts(card.actor).includes('PAUSED') && !paused.manual, 'Pause cancels automatic feed and keeps data');
  active.update(football, '');
  assert(card.scores.data === cricket, 'Cancelled read cannot replace saved score');
  press('Refresh scores');
  assert(paused.manual === 1 && card.data.paused, 'One explicit refresh while paused');
  const lastCheck = Date.now() - 180000;
  paused.update(cricket, '', {checked:lastCheck});
  card.drawNow();
  assert(texts(card.actor).includes('Updated 3 min ago'), 'Age reflects the last successful check');
  paused.update(null, 'Offline');
  card.drawNow();
  assert(texts(card.actor).includes('Updated 3 min ago') && card.scores.checked === lastCheck, 'Failed read keeps original time');
  paused.update(cricket, '', {checked:Date.now() - 59950});
  card.drawNow();
  await wait(120);
  assert(texts(card.actor).includes('Updated 1 min ago') && paused.manual === 1, 'Age ticks locally while paused');
  card.scope.close();
  card.scope = new Scope();
  card.module.start(card, card.scope, subscribe);
  card.drawNow();
  assert(feeds.at(-1).config.paused && !feeds.at(-1).manual && texts(card.actor).includes('142/3'),
    'Remount keeps manual mode and last score');
  press('Resume automatic updates');
  assert(!card.data.paused && !feeds.at(-1).config.paused && feeds.at(-1).config.snapshot.data === cricket,
    'Resume uses existing snapshot');
  settings.set_string('profile', 'Balanced');
  const next = JSON.parse(JSON.stringify(cricket));
  next.teams[1].score = '146/3';
  next.balls.push('4');
  feeds.at(-1).update(next, '');
  card.drawNow();
  const number = value => actors(card.actor).find(a => a.text === value);
  if (card.motion) {
    assert(number('146/3').get_transition('scale-x') && !number('181/5').get_transition('scale-x'), 'Only changed score animates');
    card.drawNow();
    assert(!number('146/3').get_transition('scale-x'), 'No repeated effect on redraw');
  }
  settings.set_string('profile', 'Eco');
  card.expand(true);
  assert(texts(card.actor).includes('Liam Roy') && texts(card.actor).includes('Inn 2'), 'Bowler and innings');
  press('Change match');
  press('Football');
  feeds.at(-2).update([cricket], '');
  assert(!card.scores.data, 'Obsolete response ignored');
  feeds.at(-1).update([football], '');
  card.drawNow();
  press('North City v East United');
  feeds.at(-1).update(football, '');
  card.drawNow();
  assert(texts(card.actor).includes('Marco Diaz'), 'Football goal');
  const apiGame = {...football, id:'api:88'};
  feeds.at(-1).update(apiGame, '', {source:'API-Football', warning:'ESPN · Unavailable', remaining:95});
  card.drawNow();
  assert(texts(card.actor).some(t => t.includes('95 calls left')) &&
    texts(card.actor).some(t => t.includes('Fallback')), 'API source and daily quota');
  press('Lineups');
  assert(texts(card.actor).includes('Leo Hill'), 'Football players');
  press('Events');
  feeds.at(-1).update(null, 'Offline');
  card.drawNow();
  assert(texts(card.actor).includes('STALE') && texts(card.actor).includes('Goal'), 'Cached events marked stale');
  settings.set_boolean('scores-enabled', false);
  await wait();
  assert(feeds.every(f => !f.scope.active) && !card.scores.data, 'Revoke score access');
  card.expand(false);
  card.save({});
  global.stage.hide();
}
