import { fixture, cricket, football } from './sports.js';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import { catalog, dayKey, sizes } from '../extension/core/model.js';
import { ClipboardService } from '../extension/providers/clipboard.js';

export async function verifyFit({engine, area, stage, settings, create, wait, assert, actors, sessions}) {
  stage.show();
  stage.set_size(1280, 720);
  const allocate = () => stage.allocate(new Clutter.ActorBox({x1:0, y1:0, x2:1280, y2:720}));
  let layouts = 0;
  const list = Array.from({length: 26}, (_, i) => 'Example ' + (i + 1));
  const code = 'function check() {\n' + list.map(t => '\t// ' + t + ' 🏔\n').join('').repeat(4) + '}';
  for (const kind of Object.keys(catalog)) {
    const card = await create(kind);
    if (kind === 'notes') card.save({text: code});
    if (kind === 'calendar') card.save({events: list.map(title =>
      ({id: title, title, calendar: 'Test', day: dayKey(new Date())}))});
    if (kind === 'music') {
      const player = [...card.players.values()][0];
      Object.assign(player, {CanControl: true, Volume: .9, Shuffle: true, LoopStatus: 'None', Position: 0});
      Object.assign(player.Metadata, {'mpris:length': 200000000, 'xesam:asText': code});
    }
    if (kind === 'clipboard') {
      engine.clipboard = new ClipboardService(engine);
      settings.set_boolean('clipboard-enabled', true);
      for (let i = 0; i < 10; i++)
        engine.clipboard.history.add({text: i === 9 ? code : list[i], code: i === 9, mime:'text/plain'}, i);
    }
    if (kind === 'quotes') card.save({paused: true, category: 'Personal', custom: [['Personal', 'Long quote '.repeat(43)]]});
    if (kind === 'reminders') card.save({tasks: list.map(title =>
      ({id: title, title, due: dayKey(new Date()), category: 'Work', priority: 'High'}))});
    if (kind === 'agents') {
      card.sessions = list.map((project, i) => ({...sessions[0], project, key: String(i)}));
      card.agentView = {current: card.sessions, recent: [], count: list.length};
    }
    if (kind === 'infrastructure')
      card.result = {status:'Available', checked: 1700000000, ...Object.fromEntries(list.map(k => [k, '1 ms']))};
    const find = name => actors(card.actor).find(a => a.accessible_name === name);
    function check() {
      allocate();
      layouts++;
      const name = kind + ' ' + card.width + 'x' + card.rect.h;
      const [left, top] = card.actor.get_transformed_position();
      const [w, h] = card.actor.get_transformed_size();
      const scale = card.frame.outer.scale_x;
      if (ARGV.includes('--fit')) print(name, scale.toFixed(2), card.frame.body.get_n_children());
      assert(scale >= .80, name + ' unreadable scale ' + scale);
      for (const a of actors(card.actor)) {
        assert(!(a instanceof St.ScrollView), name + ' scrolling container');
        if (!a.mapped || !(a instanceof St.Button || a instanceof St.Label || a instanceof St.Entry ||
            a instanceof St.Icon && a.has_style_class_name('prism-team-logo'))) continue;
        if (a.accessible_name === 'Note text' || a.get_parent() instanceof St.Entry) continue;
        const [x,y] = a.get_transformed_position();
        const [width,height] = a.get_transformed_size();
        assert(x >= left - 1 && y >= top - 1 && x + width <= left + w + 1 && y + height <= top + h + 1,
          name + ' exceeds bounds ' + a.constructor.name + ' ' + a.accessible_name + ' ' +
          [x-left, y-top, width, height].map(Math.round));
        if (a instanceof St.Button && a.reactive)
          assert(width > 9 && height > 9, name + ' empty target ' + a.accessible_name);
      }
    }
    function press(name) {
      const b = find(name);
      assert(b?.reactive, kind + ' missing ' + name);
      b.emit('clicked', 1);
      card.render();
      check();
    }
    for (const [w, h] of [[208,176], ...sizes, [213,399], [502,181], [333,247]]) {
      Object.assign(card.item, {w,h});
      card.position(area);
      card.render();
      check();
    }
    if (kind === 'sports') {
      for (const [sport, data] of [['cricket', cricket], ['football', football], ['cricket', Array(18).fill(cricket)]]) {
        fixture(card, sport, data);
        for (const [w,h] of [[208,176], ...sizes, [215,395], [440,190]]) {
          Object.assign(card.item, {w,h});
          card.position(area);
          card.render();
          check();
          if (data.teams) {
            for (const team of data.teams)
              assert(find(team.name + ' logo')?.mapped, sport + ' missing logo');
            if (sport === 'cricket' && w === 304)
              assert(actors(card.actor).some(a => a.text === 'Liam Roy'), 'Compact bowler fits with logos');
          }
        }
      }
    }
    if (kind === 'clock') {
      card.item.style.clockFace = 'Analog';
      Object.assign(card.item, {w:208,h:176});
      card.position(area);
      card.render();
      check();
    }
    if (kind === 'quotes') {
      const first = card.frame.body.get_first_child().text;
      press('Next quote page');
      press('Previous quote page');
      assert(card.frame.body.get_first_child().text === first, 'Long quote returns to the same page');
    }
    const savedStyle = card.item.style;
    settings.set_boolean('edit', true);
    card.item.style = {...savedStyle, padding:40, border:4, spacing:24, fontSize:18};
    Object.assign(card.item, {w:240,h:200});
    card.position(area);
    card.render();
    check();
    settings.set_boolean('edit', false);
    card.item.style = savedStyle;
    Object.assign(card.item, {w:333,h:247});
    card.position(area);
    card.render();
    const pages = {agents:'sessions', reminders:'tasks', clipboard:'copies', infrastructure:'metrics'};
    if (pages[kind]) {
      const key = pages[kind];
      const before = card.frame.body.get_n_children();
      assert(before > 0, kind + ' empty body');
      press('Next ' + key);
      assert(card.page.starts.at(-1) > 0, kind + ' page did not advance');
      press('Previous ' + key);
      assert(card.page.starts.at(-1) === 0, kind + ' first page');
    }
    if (kind === 'notes') {
      await wait(40);
      allocate();
      await wait();
      const note = find('Note text');
      assert(!find('Next note page') && !find('Previous note page'), 'No paging buttons on long notes');
      assert(note.get_parent().clip_to_allocation && note.get_text() === code, 'One clipped multiline editor');
      assert(note.translation_y === 0, 'Long note starts at the top');
      card.noteOffset = 80;
      card.drawNow();
      allocate();
      await wait();
      assert(find('Note text').translation_y === -80, 'Redrawing preserves the note scroll position');
    }
    card.expand(true);
    card.render();
    check();
    if (kind === 'clipboard') {
      assert(find('Copy item 10')?.mapped, 'Expanded clipboard fits ten standard rows');
      press('Preview item 1');
      let value = '';
      for (let page = 0; page < 20; page++) {
        value += card.frame.body.get_first_child().text;
        if (!find('Next page')?.reactive) break;
        press('Next page');
      }
      assert(value === code, 'Code pages preserve whitespace and Unicode');
      press('Back to history');
    }
    if (kind === 'calendar') {
      press('Next events');
      press('Add event');
      const fields = actors(card.actor).filter(a => a instanceof St.Entry);
      fields[0].set_text('New entry');
      fields[1].set_text('13:40');
      press('Once');
      press('Save event');
      assert(card.data.events.at(-1).repeat === 'Daily' && card.data.events.at(-1).time === '13:40', 'Event creation');
    }
    if (kind === 'music') {
      press('Player options');
      press('Lyrics');
      press('Next lyrics');
      press('Back to record');
    }
    card.destroy();
    engine.cards.delete(kind);
    if (kind === 'clipboard') {
      engine.clipboard.destroy();
      engine.clipboard = null;
      settings.set_boolean('clipboard-enabled', false);
    }
  }
  stage.hide();
  print('PASS ' + layouts + ' native widget size and navigation checks across all ten types');
}
