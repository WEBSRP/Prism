import Gio from 'gi://Gio';
import { dict, mutate, readLayout, record, store } from '../extension/core/model.js';
const settings = new Gio.Settings({
  schema_id: 'org.gnome.shell.extensions.prism'
});
if (ARGV[0] === 'write') {
  mutate(settings, items => items.push(record('reminders', 'offline', 48, 80), {
    ...record('clock', 'local-time'), style: {clockFace: 'Analog', clockFormat: '24h', widgetOpacity: 65, opacity: 0}
  }));
  store(settings, 'content', 'offline', {
    tasks: [{
      title: 'Persist across sessions',
      done: true
    }]
  });
  mutate(settings, items => items.push(record('notes', 'memo')));
  store(settings, 'content', 'memo', { text: 'one\ntwo' });
  store(settings, 'content', 'music', { lastTrack: { title: 'Test session' } });
  store(settings, 'content', 'game', {sport:'cricket', match:'123', paused:true});
  Gio.Settings.sync();
} else {
  const item = readLayout(settings).items.find(i => i.id === 'offline');
  if (item?.x !== 48 || item?.y !== 80 || dict(settings, 'content').offline.tasks[0].done !== true) throw Error('Persistence failed');
  const clock = readLayout(settings).items.find(i => i.id === 'local-time');
  if (clock?.style.clockFace !== 'Analog' || clock.style.clockFormat !== '24h' ||
      clock.style.widgetOpacity !== 65 || clock.style.opacity !== 0 || item.style.widgetOpacity !== undefined)
    throw Error('Clock face or per-widget opacity lost');
  const content = dict(settings, 'content');
  if (content.memo.text !== 'one\ntwo' || content.music.lastTrack.title !== 'Test session')
    throw Error('Note or song missing after restart');
  if (content.game.paused !== true || content.game.match !== '123') throw Error('Pause lost on restart');
  print('PASS paused scores, note, song, task, clock, opacity and geometry across separate GJS processes');
}
