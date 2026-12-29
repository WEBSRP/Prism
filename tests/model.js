import { watch, interval, pacedInterval } from '../extension/providers/scores.js';
import { ClipboardHistory, confidential, isCode, chooseFormat } from '../extension/core/clipboard.js';
import { sessionView } from '../extension/core/agentSessions.js';
import { shuffle, advance } from '../extension/core/quoteDeck.js';
import { powerMode, PowerPolicy } from '../extension/core/power.js';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { appearance, catalog, dayKey, defaults, dict, fit, intersect, monthDays, mutate, parseLayout, readLayout, record, store } from '../extension/core/model.js';
import { decodeBackup, exportBackup } from '../extension/core/backup.js';
import { Scope } from '../extension/core/scope.js';
import { localEvents, calendarText } from '../extension/core/events.js';
import { addTask, editTask, toggleTask, advanceDue, reorder, taskView, validDate } from '../extension/widgets/reminders/tasks.js';
import { backgroundOpacity, shadow } from '../extension/core/theme.js';
import { restartAudio, watchOutput } from '../extension/providers/audio.js';
import { hostSignalSource } from './host/main.js';
import { discovery } from '../extension/providers/mpris.js';
let passed = 0;
function test(name, fn) {
  if (!fn()) throw Error(name);
  passed++;
}
function rejects(fn) {
  try {
    fn();
    return false;
  } catch {
    return true;
  }
}
const s = new Gio.Settings({
  schema_id: 'org.gnome.shell.extensions.prism'
});
test('ten registered types', () => Object.keys(catalog).length === 10 && !!catalog.sports && !!catalog.clipboard && !!catalog.notes && !!catalog.clock);
const task = {id: 'a', list: 'Work', title: 'Draft', due: '2024-03-09', repeat: 'Daily', priority: 'High', category: 'Docs'};
const rows = addTask([task], 'b', 'Work', '  Review  ');
test('quick add and open task order', () => rows[0].title === 'Review' && !rows[0].done && rows[1] === task);
test('reject blank titles and impossible dates', () => rejects(() => addTask([], 'id', 'X', '   ')) &&
  !validDate('2025-02-29') && validDate('2024-02-29') && rejects(() => editTask(rows, 'b', {...task, due: '2024-02-30'})));
test('daily and weekly dates across DST', () => advanceDue(task.due, 'Daily') === '2024-03-10' &&
  advanceDue('2024-11-02', 'Weekly') === '2024-11-09' && advanceDue('', 'Daily', '2024-02-28') === '2024-02-29');
const completed = toggleTask(rows, 'a', 'c');
test('recurrence marks one and creates next', () => completed[1].done && !completed[2].done &&
  completed[2].due === '2024-03-10' && !rows[1].done);
test('undo removes only generated occurrence', () => JSON.stringify(toggleTask(completed, 'a')) === JSON.stringify([{...rows[0]}, {...task, done: false}]));
const revised = editTask(completed, 'c', {...completed[2], title: 'Revised'});
const undone = toggleTask(revised, 'a');
test('edited occurrence preserved on undo and redo', () => undone[2].title === 'Revised' && toggleTask(undone, 'a', 'd').length === 3);
test('reject full list adds and recurrence without losing tasks', () => {
  const full = Array.from({length: 256}, (_, i) => ({...task, id: 'id' + i}));
  return rejects(() => addTask(full, 'new', 'Work', 'Test')) &&
    rejects(() => toggleTask(full, 'id0', 'another')) && !full[0].done;
});
const sample = { list: 'Work', tasks: [...completed, { id: 'other', title: 'Other' }] };
test('due includes overdue and excludes finished and other lists', () => {
  const view = taskView(sample, '2024-03-11', 'Due', 'docs');
  return view.open === 2 && view.done === 1 && view.matches.length === 1 && view.matches[0].id === 'c' &&
    taskView(sample, '2024-03-11', 'Done').matches[0].id === 'a';
});
test('reorder in both directions within a list', () => reorder(rows, 'b', 'a')[1].id === 'b' &&
  reorder(rows, 'a', 'b')[0].id === 'a' && reorder(sample.tasks, 'a', 'other') === sample.tasks);
test('independent foreground and background opacity', () =>
  appearance({ widgetOpacity: 4 }).widgetOpacity === 10 && appearance({ opacity: 0 }).opacity === 0 &&
  backgroundOpacity({}, 'Glass') === 76 && backgroundOpacity({ opacity: 20 }, 'Glass') === 20);
test('clock settings round trip through layout validation', () => {
  const clock = record('clock', 'time');
  clock.style = { clockFace: 'Analog', clockFormat: '12h', widgetOpacity: 65, opacity: 23 };
  const {style} = parseLayout(JSON.stringify({version: 1, items: [clock]})).items[0];
  return style.clockFace === 'Analog' && style.clockFormat === '12h' && style.widgetOpacity === 65 &&
    style.opacity === 23 && !appearance({ clockFormat: 'invalid' }).clockFormat;
});
const working = {agent: 'codex', key: 'a', project: 'App', status: 'Working', time: 100};
const memory = {...working, key: 'b', project: 'memories_v2'};
const finished = {...working, key: 'c', status: 'Turn finished'};
test('memory job omitted from both views', () => {
  const view = sessionView([working, memory], 101);
  return view.count === 1 && view.current.length === 1 && !view.recent.length;
});
test('same-name user workspaces and other providers remain visible', () =>
  sessionView([{...memory, workspace: true}, {...memory, agent: 'claude'}], 101).count === 2);
test('same project independent sessions and duplicate keys', () =>
  sessionView([working, {...working, key: 'second'}, working], 101).count === 2);
test('newest session state wins', () => sessionView([{...working, status: 'Turn finished', time: 102}, working], 103).count === 0);
test('finished turns leave active count immediately', () => {
  const view = sessionView([finished, working], 103);
  return view.current.length === 2 && view.count === 1 && view.next === 106 &&
    sessionView(view.current, 106).recent.length === 1;
});
test('recent history is never active and expires', () => {
  const history = sessionView([working], 1000);
  return history.count === 0 && !history.current.length && history.recent.length === 1 &&
    history.next === 43300 && !sessionView(history.recent, 43300).recent.length;
});
test('waiting needs attention, started and failed are not running', () =>
  sessionView(['Approval requested', 'Waiting for input', 'Session started', 'Turn failed'].map(
    status => ({...working, key: status, status})), 101).count === 2);
test('transient provider completion expires after six seconds', () =>
  sessionView([{...finished,agent:'opencode'}], 106).next === Infinity);
test('clipboard consent defaults to off', () => !s.get_boolean('clipboard-enabled'));
test('password and token masking', () => ['123456','123 456','api_key=sample','examplePass!','TestPass1','sk-exampleabcdefghijk',
  'SSH_PASSWORD=example', '1234', 'Bearer sample', 'otP: 987654'].every(v => confidential(v)));
test('clipboard privacy hints', () => confidential('plain demo', ['x-kde-passwordManagerHint']));
test('code formatting and normal text', () => !confidential('const port = 8080;') && isCode('const port = 8080;') &&
  !confidential('Hello world') && isCode('abc\n\tdef') && !isCode('Hello world'));
test('safe clipboard formats', () => chooseFormat(['text/html', 'text/plain;charset=UTF-8']) === 'text/plain;charset=UTF-8' &&
  chooseFormat(['image/jpeg']) === 'image/jpeg' && !chooseFormat(['application/x-executable']));
const clips = new ClipboardHistory();
for (let i = 0; i < 10; i++) clips.add({text: 'sample ' + i, locked: false}, i);
const savedItem = clips.items[3];
clips.protect(savedItem);
test('recopy stays put and protected', () => !clips.add({text: savedItem.text}, 11) && clips.items[3] === savedItem && savedItem.locked);
test('oldest distinct item evicted first', () => clips.add({text:'new'}, 12) && clips.items.length === 10 &&
  clips.items.at(-1).text === 'sample 1' && !clips.add({text: 'late'}, 0));
test('mask all protects existing entries', () => { clips.protectAll(); return clips.items.every(i => i.locked); });
test('clear releases all items', () => { clips.clear(); return clips.items.length === 0; });
test('initial layout', () => readLayout(s).items.length === 3);
mutate(s, items => items.push(record('quotes', 'second')));
test('independent IDs persist', () => readLayout(s).items[3].id === 'second');
store(s, 'content', 'second', {
  custom: [['Personal', 'Test']], paused: true, index: 17, seed: 4000000000, round: -1,
  favourites: Array.from({ length: 200 }, (_, i) => 'quote' + i)
});
test('content roundtrip', () => dict(s, 'content').second.custom[0][1] === 'Test');
mutate(s, items => items.splice(0, 1));
test('removed ID', () => !readLayout(s).items.some(r => r.id === 'music'));
test('duplicate rejected', () => rejects(() => mutate(s, items => items.push(items[0]))));
test('invalid version rejected', () => rejects(() => parseLayout('{"version":2,"items":[]}')));
test('downloaded module rejected', () => rejects(() => parseLayout(JSON.stringify({
  version: 1,
  items: [record('http://server', 'test')]
}))));
test('prototype name rejected', () => rejects(() => parseLayout(JSON.stringify({
  version: 1,
  items: [record('constructor', 'bad')]
}))));
s.set_string('layout', 'broken');
test('corrupt settings recover', () => readLayout(s).items[0].id === 'music');
test('style sanitized', () => {
  const a = appearance({
    background: 'url(x)',
    radius: 999,
    font: 'a";',
    theme: 'OLED'
  });
  return a.radius === 64 && !a.background && !a.font && a.theme === 'OLED';
});
test('snap', () => fit({
  x: 21,
  y: 50,
  w: 20,
  h: 20
}, {
  w: 100,
  h: 100
}, 16).x === 16);
test('shrink within smaller work area', () => fit({
  x: 200,
  y: 32,
  w: 200,
  h: 20
}, {
  w: 50,
  h: 50
}).w === 50);
test('touching edges are clear', () => !intersect({
  x: 0,
  y: 0,
  w: 5,
  h: 5
}, {
  x: 5,
  y: 0,
  w: 5,
  h: 5
}));
test('leap day in monthly grid', () => monthDays(2024, 1).some(d => dayKey(d) === '2024-02-29'));
test('Monday start', () => monthDays(2026, 11)[0].getDay() === 1);
const appointment = {
  id: 'test',
  day: '2024-03-03',
  time: '',
  title: 'A, B; C',
  repeat: 'Weekly'
};
const events = localEvents([appointment], new Date(2024, 2, 9), new Date(2024, 2, 18));
test('recurrence intersection', () => events.length === 2 && events.every(e => e.date.getHours() === 0));
test('all-day ICS and escaping', () => calendarText(appointment).includes('DTSTART;VALUE=DATE:20240303') && calendarText(appointment).includes('SUMMARY:A\\, B\\; C'));
s.set_string('layout', JSON.stringify({
  version: 1,
  items: [record('quotes', 'second')]
}));
const backup = exportBackup(s);
backup.targets = {
  second: {
    script: '/untrusted'
  }
};
backup.data.second.script = '/untrusted';
const restored = decodeBackup(JSON.stringify(backup), () => 'fresh');
const library = JSON.parse(new TextDecoder().decode(GLib.file_get_contents('extension/assets/quotes.json')[1]));
test('unique short bundled quotes with authors', () => library.length >= 9 &&
  library.every(([text, author]) => text.trim() && text.length <= 145 && author.trim()) &&
  new Set(library.map(([text]) => text.toLowerCase().replace(/[^a-z0-9]/g, ''))).size === library.length);
const deck = shuffle(library, 33, 0);
test('full shuffle is a permutation and reproducible', () => new Set(deck).size === library.length &&
  JSON.stringify(deck) === JSON.stringify(shuffle(library, 33, 0)) &&
  deck.some((row, i) => row !== library[i]));
test('distinct rounds and instances', () => deck[0] !== shuffle(library, 33, 1)[0] &&
  deck[0] !== shuffle(library, 55, 0)[0]);
test('no immediate repeat at a round boundary', () => [2, 3, 4, 1000].every(n => {
  const rows = library.slice(0, n);
  for (let i = -10; i < 10; i++)
    if (shuffle(rows, 42, i).at(-1) === shuffle(rows, 42, i + 1)[0]) return false;
  return true;
}));
const last = advance({index: 0, round: 0}, 1000, -1);
test('previous through shuffle boundary', () => last.index === 999 && last.round === -1 &&
  advance(last, 1000, 1).index === 0 && advance(last, 1000, 1).round === 0);
test('paused shuffle and favourites restore', () => restored.data.fresh.paused &&
  restored.data.fresh.index === 17 && restored.data.fresh.seed === 4000000000 &&
  restored.data.fresh.round === -1 && restored.data.fresh.favourites.length === 200);
test('portable data maps to fresh IDs', () => restored.data.fresh.custom[0][1] === 'Test' && restored.layout.items[0].id === 'fresh');
test('portable backup cannot import grants', () => !restored.targets && !restored.data.fresh.script);
test('zero shadow or zero intensity disables shadow', () => shadow({ shadow: 0 }) === 'none' &&
  shadow({ intensity: 0 }) === 'none' && shadow({ shadowColor: '#ff0000', intensity: 25 }).includes('255,0,0,0.25'));
s.set_string('layout', JSON.stringify({version: 1, items: [record('notes', 'memo'), record('music', 'media')]}));
store(s, 'content', 'memo', { text: 'First\nSecond', script: '/ignore' });
store(s, 'content', 'media', { source: 'test', spotifyBackground: false, lastTrack: {title: 'private'} });
const exported = exportBackup(s);
let id = 0;
const unpacked = decodeBackup(JSON.stringify(exported), () => 'widget' + (++id));
test('notes survive backups without unknown fields', () => unpacked.data.widget1.text === 'First\nSecond' && !unpacked.data.widget1.script);
test('local playback history stays out of backups', () => !exported.data.media.lastTrack);
test('Spotify window preference survives backup', () => unpacked.data.widget2.spotifyBackground === false);
const audio = new Scope();
let args;
await restartAudio(audio, argv => {
  args = argv;
  return {
    wait_check_async(_cancel, cb) { cb(this, null); },
    wait_check_finish() { return true; }
  };
});
test('audio restart uses exactly the three user services and releases timers', () =>
  args.join(' ') === '/usr/bin/systemctl --user restart pipewire.service pipewire-pulse.service wireplumber.service' &&
  audio.cleanups.size === 0);
let failed = false;
try {
  await restartAudio(audio, () => { throw Error('Service unavailable'); });
} catch {
  failed = true;
}
test('missing systemctl fails cleanly', () => failed && !audio.cleanups.size);
let output;
const sink = hostSignalSource({
  volume: 25, is_muted: false,
  push_volume() { this.emit('notify::volume'); },
  change_is_muted(value) { this.is_muted = value; this.emit('notify::is-muted'); }
});
let active = sink;
const mixer = hostSignalSource({get_default_sink: () => active, get_vol_max_norm: () => 100});
watchOutput(audio, mixer, state => { output = state; });
output.mute();
test('speaker mute follows system changes', () => output.muted && output.level === .25);
output.adjust(.6);
test('speaker adjustment writes the active sink', () => !output.muted && sink.volume === 60);
active = null;
mixer.emit('default-sink-changed');
sink.emit('notify::volume');
test('speaker removal disconnects old sink', () => output === null);
audio.close();
active = sink;
mixer.emit('default-sink-changed');
test('closing speaker controls stops updates', () => output === null);
const scope = new Scope();
let fired = false;
scope.later(1, () => {
  fired = true;
});
scope.close();
const wait = ms => new Promise(r => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
  r();
  return GLib.SOURCE_REMOVE;
}));
await wait(15);
test('cancelled timer stays dormant', () => !fired && scope.cleanups.size === 0);
// D-Bus transport fixture, using the production adapter and nested GLib.Variants.
let subscription = 0,
  latest,
  invocations = [];
const subs = new Map(),
  name = 'org.mpris.MediaPlayer2.test';
const bus = {
  signal_subscribe(...args) {
    subs.set(++subscription, args);
    return subscription;
  },
  signal_unsubscribe(id) {
    subs.delete(id);
  },
  call(n, path, iface, m, v, _reply, _flags, _timeout, _cancel, cb) {
    invocations.push([n, m, v?.recursiveUnpack()]);
    let result = new GLib.Variant('()', []);
    if (m === 'ListNames') result = new GLib.Variant('(as)', [[name]]);
    if (m === 'GetAll' && v.recursiveUnpack()[0] === 'org.mpris.MediaPlayer2')
      result = new GLib.Variant('(a{sv})', [{ DesktopEntry: new GLib.Variant('s', 'fixture') }]);
    else if (m === 'GetAll') result = new GLib.Variant('(a{sv})', [{
      PlaybackStatus: new GLib.Variant('s', 'Playing')
    }]);
    GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
      cb(this, result);
      return GLib.SOURCE_REMOVE;
    });
  },
  call_finish: r => r
};
const mscope = new Scope(),
  provider = discovery(mscope, m => {
    latest = m;
  }, bus);
await wait(10);
test('actual MPRIS adapter uses ListNames and GetAll', () => latest?.get(name).PlaybackStatus === 'Playing');
test('MPRIS desktop app ID comes from the root interface', () => latest?.get(name).DesktopEntry === 'fixture');
await provider.invoke(name, 'Next');
await provider.set(name, 'Volume', 'd', .4);
test('commands routed to player', () => invocations.at(-2)[1] === 'Next' && invocations.at(-1)[2][2] === .4);
mscope.close();
test('D-Bus signal cleanup', () => subs.size === 0);
test('AC always takes priority', () => [0, 9, 20, 30, 50, 100, undefined].every(p => powerMode(false, p) === 'Performance'));
test('precise battery thresholds', () => [
  [100, 'Performance'], [50, 'Performance'], [49.9, 'Balanced'], [30, 'Balanced'],
  [29.9, 'Eco'], [20, 'Eco'], [10, 'Eco'], [9.9, 'Critical'], [0, 'Critical']
].every(([n, mode]) => powerMode(true, n) === mode));
test('missing readings do not trigger shutdown', () => powerMode(undefined, 0) === null &&
  [null, NaN, -1, 101, undefined].every(p => powerMode(true, p) === null));
const powerScope = new Scope();
let timeout, warnings = 0, applied;
powerScope.later = (ms, fn) => {
  timeout = {ms, fn};
  return powerScope.own(() => { timeout = null; });
};
const policy = new PowerPolicy(powerScope, (mode, off) => { applied = off ? 'Off' : mode; }, () => warnings++);
policy.update('Critical');
const original = timeout;
policy.update('Critical');
test('single uninterrupted minute in Eco', () => warnings === 1 && applied === 'Eco' && timeout === original && timeout.ms === 60000);
policy.update('Performance');
test('plugging in cancels shutdown', () => !timeout && applied === 'Performance' && !powerScope.cleanups.size);
policy.update('Critical');
timeout.fn();
policy.update('Critical');
test('critical stays off', () => applied === 'Off' && warnings === 2);
policy.update('Eco');
test('recovered charge resumes', () => applied === 'Eco');
policy.update('Critical');
policy.update(null);
test('manual mode cancels timer', () => !timeout && applied === null);
policy.update('Critical');
powerScope.close();
test('disable releases countdown', () => !timeout);
test('backup roundtrip for automation', () => decodeBackup(JSON.stringify(exportBackup(s)), () => 'power' + (++id)).automaticPower === true);
s.set_string('layout', JSON.stringify({version:1, items:[record('clipboard', 'history')]}));
s.set_boolean('clipboard-enabled', true);
store(s, 'content', 'history', {text: 'private fixture'});
const clipBackup = exportBackup(s);
test('clipboard history and consent excluded from portable backups', () =>
  !JSON.stringify(clipBackup).includes('private fixture') && !('clipboard-enabled' in clipBackup) &&
  !('clipboardEnabled' in clipBackup));
s.set_string('layout', JSON.stringify({version:1, items:[record('sports', 'game')]}));
s.set_boolean('scores-enabled', true);
store(s, 'content', 'game', {sport:'football', match:'123', url:'untrusted'});
const gameBackup = exportBackup(s);
test('only sport and match survive export', () => gameBackup.data.game.match === '123' &&
  !('url' in gameBackup.data.game) && !('scores-enabled' in gameBackup));
gameBackup.data.game.match = '../123';
test('reject unsafe game id', () => !decodeBackup(JSON.stringify(gameBackup), () => 'next').data.next.match);
gameBackup.data.game = {sport:'cricket', match:'api:12345678-abcd-4321-aabb-1234567890ab',
  identity:{start:1797409800, names:['One','Two']}, key:'do-not-include'};
const chosen = decodeBackup(JSON.stringify(gameBackup), () => 'next').data.next;
test('API fixture identity survives backup without keys', () =>
  chosen.match === gameBackup.data.game.match && chosen.identity.names[1] === 'Two' && !chosen.key);
test('API pace respects caps, longer intervals and completed matches', () =>
  pacedInterval(20, 'cricket', 100) === 152 && pacedInterval(20, 'football', 100) === 76 &&
  pacedInterval(300, 'cricket', 100) === 300 && !pacedInterval(0, 'cricket', 100));
const live = {state:'live'};
const scoreCard = {profile:'Balanced',item:{style:{}}};
test('ten minute default, custom intervals and final stop', () =>
  ['Eco','Balanced','Performance'].every(profile => interval({...scoreCard, profile}, live, 0) === 600) &&
  interval(scoreCard, [], 0) === 600 && interval(scoreCard, {state:'final'}, 0) === 0 &&
  interval(scoreCard, live, 3) === 600 && interval({...scoreCard, item:{style:{interval:45}}}, live, 0) === 45);
gameBackup.data.game.paused = true;
test('pause survives export and restore', () => decodeBackup(JSON.stringify(gameBackup), () => 'next').data.next.paused);
const network = {network_available:false, connect(_name, fn){ this.signal = fn; return 1; }, disconnect(){ this.signal = null; }};
let calls = 0, finish;
const responses = [], scoreScope = new Scope();
const again = watch(scoreCard, scoreScope, 'cricket', '123', (data, err) => responses.push(err || data),
  {read: () => { calls++; return new Promise(resolve => finish = resolve); }, network});
test('no requests offline', () => !calls && responses[0] === 'Offline');
network.network_available = true;
network.signal();
again();
test('online resumes without overlapping requests', () => calls === 1);
finish({data:live});
await wait(5);
test('timer scheduled after success', () => scoreScope.cleanups.size === 2 && responses.at(-1) === live);
again();
scoreScope.close();
finish({data:{state:'final'}});
await wait(5);
test('suspension drops late update and releases timer and network signal', () =>
  !scoreScope.cleanups.size && !network.signal && responses.length === 2);
const pausedScope = new Scope(), manualCalls = [];
const one = watch(scoreCard, pausedScope, 'cricket', '123', () => {}, {
  paused:true, network, read: async (...args) => { manualCalls.push(args.at(-1)); return {data:live}; }
});
test('manual mode has no automatic check, reconnect handler or timer', () =>
  !manualCalls.length && !network.signal && !pausedScope.cleanups.size);
await Promise.all([one(), one()]);
test('manual refresh once, bypass cache, no new timer', () =>
  manualCalls.length === 1 && manualCalls[0] && !pausedScope.cleanups.size);
network.network_available = false;
await one();
network.network_available = true;
test('paused manual refresh stays offline and never retries on reconnect', () =>
  manualCalls.length === 1 && !network.signal);
pausedScope.close();
const restoredScope = new Scope();
let untilNext;
restoredScope.later = ms => { untilNext = ms; return () => {}; };
watch(scoreCard, restoredScope, 'football', '456', () => {}, {
  snapshot:{data:live, checked:Date.now() - 120000}, network, read:async () => { calls++; return {data:live}; }
});
test('workspace resume waits the remaining eight minutes', () => calls === 2 && untilNext > 479000 && untilNext <= 480000);
restoredScope.close();
print('PASS ' + passed + ' GJS power, model, calendar, lifecycle and MPRIS adapter checks');
