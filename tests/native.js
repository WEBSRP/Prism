import { fixture, cricket, football, checkScores } from './sports.js';
import Mtk from 'gi://Mtk?version=16';
import Meta from 'gi://Meta?version=16';
import Clutter from 'gi://Clutter?version=16';
import St from 'gi://St?version=16';
import Shell from 'gi://Shell?version=16';
import GObject from 'gi://GObject';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { Scope } from '../extension/core/scope.js';
import { catalog, record, store, dict, dayKey } from '../extension/core/model.js';
void Shell.Global.$gtype;
const Plugin = GObject.registerClass(class PrismTestPlugin extends Meta.Plugin {});
const ctx = Meta.create_context('Prism actor tests');
ctx.set_plugin_gtype(Plugin.$gtype);
ctx.configure(['prism-tests', '--headless', '--wayland', '--no-x11', '--virtual-monitor', '1280x720']);
ctx.setup();
async function verify() {
  const stage = ctx.get_backend().get_stage();
  globalThis.global = {
    stage
  };
  const root = GLib.get_current_dir();
  const settings = new Gio.Settings({
    schema_id: 'org.gnome.shell.extensions.prism'
  });
  settings.set_string('profile', 'Eco');
  const layer = new St.Widget({
    layout_manager: new Clutter.FixedLayout(),
    width: 1280,
    height: 720
  });
  stage.add_child(layer);
  const theme = new St.Theme({
    application_stylesheet: Gio.File.new_for_path(root + '/extension/stylesheet.css')
  });
  St.ThemeContext.get_for_stage(stage).set_theme(theme);
  const {
    Card
  } = await import('../extension/core/card.js');
  const {
    Placement
  } = await import('../extension/core/placement.js');
  const engine = {
    layer,
    cards: new Map(),
    settings,
    interface: new Gio.Settings({
      schema_id: 'org.gnome.desktop.interface'
    }),
    extension: {
      path: root + '/extension'
    },
    areas: () => [area],
    update: (c, p) => Object.assign(c.item, p)
  };
  const area = {
    x: 16,
    y: 32,
    w: 1248,
    h: 664,
    id: 'virtual'
  };
  const wait = (ms = 25) => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
  }));
  const assert = (test, msg) => {
    if (!test) throw Error(msg);
  };
  function actors(a) {
    return [a, ...a.get_children().flatMap(actors)];
  }
  function texts(a) {
    return actors(a).filter(i => i instanceof St.Label).map(i => i.text);
  }
  async function create(kind) {
    const c = new Card(engine, record(kind, kind));
    engine.cards.set(kind, c);
    c.position(area);
    if (kind === 'music') {
      // Discovery needs a session bus. Exercise its rendering and controls with a named fixture.
      c.visible = true;
      c.actor.show();
      c.scope = new Scope();
      c.module = await import('../extension/widgets/music.js');
      c.players = new Map([['org.mpris.MediaPlayer2.fixture', {
        Metadata: {
          'xesam:title': 'Fixture title'
        },
        PlaybackStatus: 'Paused',
        CanPlay: true
      }]]);
      c.media = {
        invoke: async (_n, m) => {
          c.command = m;
        }
      };
      c.draw();
    } else await c.resume();
    await wait();
    assert(!texts(c.actor).includes('Widget unavailable') && c.actor.get_n_children() > 0, kind + ' compact rendering');
    return c;
  }
  if (ARGV.includes('--live-scores')) {
    stage.show();
    const card = await create('sports');
    const result = async () => {
      for (let i = 0; i < 150 && !card.scores.data && !card.scores.error; i++) await wait(100);
      card.drawNow();
      assert(!texts(card.actor).includes('Widget unavailable'), 'Score render failure');
      assert(card.scores.data, card.scores.sport + ' ' + (card.scores.error || 'timeout'));
      return card.scores.data;
    };
    for (const sport of ['cricket', 'football']) {
      card.scores.browse(sport);
      const games = await result();
      assert(games.length, 'No current ' + sport + ' fixtures');
      card.scores.follow(games[0].id);
      const match = await result();
      assert(match.id === games[0].id && texts(card.actor).includes(match.teams[0].code), 'Selected game mismatch');
      if (ARGV.includes('--verify-logos')) {
        for (let i = 0; i < 140 && card.scores.logos.filter(Boolean).length < 2; i++) await wait(100);
        card.drawNow();
        await wait(150);
        const logos = actors(card.actor).filter(a => a instanceof St.Icon && a.has_style_class_name('prism-team-logo'));
        assert(logos.length === 2 && logos.every(a => a.mapped && a.gicon instanceof Gio.BytesIcon),
          sport + ' expected two logos, got ' + logos.length + ' for ' + match.teams.map(t => t.code).join(' v '));
        print('PASS ' + sport + ' public feed images on both teams');
      }
      const press = name => {
        actors(card.actor).find(a => a.accessible_name === name).emit('clicked', 1);
        card.drawNow();
      };
      const before = card.scores.checked;
      press('Pause automatic updates');
      press('Refresh scores');
      for (let i = 0; i < 300 && card.scores.busy; i++) await wait(100);
      assert(card.scores.paused && card.scores.checked > before && !card.scores.error, 'Fresh manual check while paused');
      press('Resume automatic updates');
      assert(!card.scores.busy, 'Resume should reuse the last check');
      print('PASS ' + sport + ' paused manual refresh and live feed · ' + games.length + ' matches · ' + match.state + ' · ' +
        match.teams.map(t => t.code + ' ' + (t.score || '–')).join(' v '));
    }
    card.destroy();
    layer.destroy();
    globalThis.global = null;
    return;
  }
  if (ARGV.includes('--soak')) {
    const seconds = Number(ARGV[ARGV.indexOf('--soak') + 1] || 60);
    if (!Number.isFinite(seconds) || seconds < 10 || seconds > 86400) throw Error('Soak duration must be 10 to 86400 seconds');
    const start = GLib.get_monotonic_time();
    let n = 0;
    const pss = () => Number(/^Pss:\s+(\d+)/m.exec(new TextDecoder().decode(GLib.file_get_contents('/proc/self/smaps_rollup')[1]))[1]);
    // Warm the widget modules and allocator before collecting the repeated-use baseline.
    for (const kind of ['quotes', 'calendar', 'reminders']) {
      const c = await create(kind);
      c.destroy();
      engine.cards.delete(kind);
    }
    imports.system.gc();
    const baseline = pss();
    let peak = baseline;
    let nextSample = 15;
    while (GLib.get_monotonic_time() - start < seconds * 1e6) {
      const kind = ['quotes', 'calendar', 'reminders'][n % 3],
        c = await create(kind);
      c.expand(true);
      await wait(10);
      c.expand(false);
      c.destroy();
      engine.cards.delete(kind);
      n++;
      if (n % 30 === 0) {
        imports.system.gc();
        const observed = pss();
        peak = Math.max(peak, observed);
        const elapsed = (GLib.get_monotonic_time() - start) / 1e6;
        if (elapsed >= nextSample) {
          print(JSON.stringify({phase: 'soak-sample', seconds: Math.round(elapsed), cycles: n, pss_kib: observed}));
          nextSample += 15;
        }
      }
      await wait(25);
    }
    imports.system.gc();
    const end = pss();
    assert(layer.get_n_children() === 0, 'soak leaves empty stage');
    print(JSON.stringify({
      phase: 'lifecycle-soak',
      seconds,
      cycles: n,
      start_pss_kib: baseline,
      end_pss_kib: end,
      peak_sampled_pss_kib: Math.max(peak, end)
    }));
    layer.destroy();
    globalThis.global = null;
    return;
  }
  if (ARGV.includes('--bench')) {
    const stat = () => {
      const read = p => new TextDecoder().decode(GLib.file_get_contents('/proc/self/' + p)[1]);
      const fields = read('stat').split(') ')[1].split(' ');
      return [Number(fields[11]) + Number(fields[12]), Number(/^Pss:\s+(\d+)/m.exec(read('smaps_rollup'))[1])];
    };
    const sample = async name => {
      imports.system.gc();
      await wait(500);
      const [cpu, pss] = stat(),
        start = GLib.get_monotonic_time();
      const values = [pss];
      for (let i = 0; i < 20; i++) {
        await wait(1000);
        values.push(stat()[1]);
      }
      const [end] = stat(),
        secs = (GLib.get_monotonic_time() - start) / 1e6;
      values.sort((a, b) => a - b);
      print(JSON.stringify({
        phase: name,
        seconds: secs,
        cpu_pct: (end - cpu) * 100 / (Number(GLib.getenv('PRISM_CLK_TCK')) * secs),
        median_pss_kib: values[10]
      }));
    };
    stage.set_size(1280, 720);
    stage.show();
    stage.allocate(new Clutter.ActorBox({
      x1: 0,
      y1: 0,
      x2: 1280,
      y2: 720
    }));
    await sample('empty-native-stage');
    const mountStart = GLib.get_monotonic_time();
    for (const kind of ['music', 'calendar', 'quotes']) {
      const c = await create(kind);
      c.item.x = engine.cards.size * 306 - 306;
      c.position(area);
      if (kind === 'music') {
        c.save({});
        c.players.clear();
        c.draw();
      }
    }
    stage.allocate(new Clutter.ActorBox({
      x1: 0,
      y1: 0,
      x2: 1280,
      y2: 720
    }));
    print(JSON.stringify({
      phase: 'basic-setup',
      wall_ms: (GLib.get_monotonic_time() - mountStart) / 1000,
      includes_test_waits_ms: 75
    }));
    await sample('three-widgets');
    for (const kind of ['clock', 'agents', 'infrastructure', 'reminders', 'notes']) {
      const c = await create(kind);
      c.item.x = kind === 'clock' ? 918 : (engine.cards.size - 5) * 306;
      c.item.y = kind === 'clock' ? 0 : 270;
      c.position(area);
    }
    stage.allocate(new Clutter.ActorBox({
      x1: 0,
      y1: 0,
      x2: 1280,
      y2: 720
    }));
    await sample('eight-widgets');
    // Measure suspension before allocating any screenshot textures for the render workload.
    for (const c of engine.cards.values()) c.suspend();
    await sample('eight-suspended');
    for (const c of engine.cards.values()) if (c.item.kind !== 'music') await c.resume();
    const music = engine.cards.get('music');
    music.visible = true;
    music.actor.show();
    music.scope = new Scope();
    music.draw();
    await wait();
    const dragged = engine.cards.get('quotes');
    const gesture = new Placement(engine, dragged, {
      get_coords: () => [620, 55]
    }, false);
    const frames = [],
      rect = new Mtk.Rectangle({
        x: 0,
        y: 0,
        width: 1280,
        height: 720
      });
    for (let i = 0; i < 90; i++) {
      const start = GLib.get_monotonic_time();
      gesture.move({
        get_coords: () => [620 + i, 90 + i]
      });
      stage.allocate(new Clutter.ActorBox({
        x1: 0,
        y1: 0,
        x2: 1280,
        y2: 720
      }));
      stage.paint_to_content(rect, 1, Clutter.PaintFlag.NO_CURSORS);
      frames.push((GLib.get_monotonic_time() - start) / 1000);
      await wait(16);
    }
    gesture.finish(false);
    frames.sort((a, b) => a - b);
    print(JSON.stringify({
      phase: 'offscreen-drag',
      samples: frames.length,
      median_submit_ms: frames[45],
      p95_submit_ms: frames[85]
    }));
    for (const c of engine.cards.values()) c.destroy();
    engine.cards.clear();
    layer.destroy();
    globalThis.global = null;
    return;
  }
  const agentDir = GLib.get_user_state_dir() + '/prism';
  assert(GLib.get_user_state_dir() === GLib.getenv('XDG_RUNTIME_DIR') && GLib.getenv('GSETTINGS_BACKEND') === 'memory', 'Require private agent state');
  GLib.mkdir_with_parents(agentDir, 0o700);
  const publish = rows => GLib.file_set_contents(agentDir + '/activity.json', JSON.stringify(rows));
  const sessions = [['claude', 'Working', 'Widget-Kit'], ['antigravity', 'Thinking', 'Portfolio'], ['cursor', 'Turn finished', 'Desktop']].map(([agent, status, project], i) =>
    ({agent, status, project, key: String(i).repeat(24), time: Math.floor(Date.now() / 1000)}));
  settings.set_boolean('agents-enabled', true);
  if (ARGV.includes('--capture')) {
    stage.show();
    if (ARGV.includes('--fixtures')) publish(sessions);
    const background = new St.Widget({
      width: 1280,
      height: 720,
      style: 'background-gradient-direction:horizontal;background-gradient-start:#32364c;background-gradient-end:#8b7789;'
    });
    layer.insert_child_at_index(background, 0);
    let i = 0;
    const clipPreview = ARGV.includes('--clipboard-preview');
    if (clipPreview) {
      const { ClipboardService } = await import('../extension/providers/clipboard.js');
      engine.clipboard = new ClipboardService(engine);
      settings.set_boolean('clipboard-enabled', true);
      const history = engine.clipboard.history;
      const examples = ['Book club · Thursday', 'Pick up coffee', 'Meeting room B', 'Draft review', 'Train at 8:15', 'Remember the camera'];
      examples.forEach((text, i) => history.add({text, mime:'text/plain'}, i - examples.length));
      history.add({text:'Design notes for Monday', mime:'text/plain'}, 1);
      history.add({text:'https://example.org/guide', mime:'text/plain'}, 2);
      history.add({text:'Masked example', locked:true, mime:'text/plain'}, 3);
      history.add({text:'def greet(name):\n    return f"Hello, {name}!"', code:true, mime:'text/plain'}, 4);
    }
    const scoresPreview = ARGV.includes('--scores-preview');
    const musicPreview = ARGV.includes('--music-preview');
    const kinds = musicPreview ? Array(3).fill('music') : scoresPreview ? Array(4).fill('sports') : clipPreview ? ['clipboard', 'clipboard'] : Object.keys(catalog).filter(k => !['clipboard','sports'].includes(k));
    for (const kind of kinds) {
      const c = await create(kind);
      if (ARGV.includes('--minimum')) {
        c.item.w = 208;
        c.item.h = 176;
      }
      if (scoresPreview) {
        engine.cards.delete('sports');
        engine.cards.set('sport' + i, c);
        c.item.x = i < 2 ? 8 : i === 2 ? 336 : 792;
        c.item.y = i === 0 ? 12 : i === 1 ? 292 : 46;
        c.position(area);
        fixture(c, i % 2 ? 'football' : 'cricket', i % 2 ? football : cricket);
        if (i >= 2) { c.expanded = true; c.position(area); }
        i++;
        continue;
      }
      if (clipPreview) {
        engine.cards.set('clip' + i, c);
        c.item.x = i ? 354 : 14;
        c.item.y = i ? 4 : 88;
        c.position(area);
        if (i) c.expand(true);
        i++;
        continue;
      }
      c.item.x = i % 4 * 314;
      c.item.y = 36 + Math.floor(i / 4) * 280;
      c.position(area);
      i++;
      if (kind === 'reminders' && ARGV.includes('--fixtures')) {
        c.save({list: 'Personal', tasks: [
          { id: 't1', title: 'Return library books', due: dayKey(new Date()) },
          { id: 't2', title: 'Pick up coffee' },
          { id: 't3', title: 'Check train times', priority: 'High' },
          { id: 't4', title: 'Water the plants', done: true }
        ]});
        c.draw();
      }
      if (kind === 'quotes' && ARGV.includes('--fixtures')) {
        c.save({category: 'Personal', paused: true, custom: [
          ['Personal', 'Leave room in the day for a better question.'],
          ['Personal', 'Begin with the part you can hold in your hands.']
        ]});
        c.draw();
      }
      if (kind === 'clock' && ARGV.includes('--fixtures')) {
        c.item.style.clockFace = 'Analog';
        c.draw();
      }
      if (kind === 'notes' && ARGV.includes('--fixtures')) {
        c.save({text: 'Weekend trip\n\nMeet at the station at 9.\nBring the camera and the trail map.'});
        c.draw();
      }
      if (kind === 'music' && (musicPreview || ARGV.includes('--fixtures'))) {
        const player = [...c.players.values()][0];
        const track = player.Metadata;
        track['xesam:title'] = 'After the Rain';
        track['xesam:artist'] = ['Prism Sessions'];
        if (musicPreview) {
          engine.cards.delete(kind);
          engine.cards.set('music' + i, c);
          c.item.style.theme = ['Vibrant', 'Light', 'OLED'][i - 1];
          c.item.x = 8 + (i - 1) * 324;
          c.item.y = 0;
          c.position(area);
          Object.assign(player, {Identity:'Prism', CanGoNext:true, CanGoPrevious:true});
        }
        if (musicPreview || ARGV.includes('--music-bars')) {
          Object.defineProperty(c, 'profile', {value: 'Performance'});
          settings.set_boolean('music-bars', true);
          Object.assign(player, {PlaybackStatus: 'Playing', CanPause: true});
        }
        c.draw();
      }
      if (kind === 'music' && !musicPreview && !ARGV.includes('--fixtures')) {
        c.save({});
        c.players.clear();
        c.draw();
      }
    }
    await wait(150);
    stage.set_size(1280, 720);
    stage.show();
    stage.allocate(new Clutter.ActorBox({
      x1: 0,
      y1: 0,
      x2: 1280,
      y2: 720
    }));
    stage.ensure_viewport();
    await wait(250);
    stage.allocate(new Clutter.ActorBox({
      x1: 0,
      y1: 0,
      x2: 1280,
      y2: 720
    }));
    const rect = new Mtk.Rectangle({
      x: 0,
      y: 0,
      width: musicPreview ? 1000 : clipPreview ? 840 : 1280,
      height: musicPreview ? 320 : clipPreview ? 540 : 650
    });
    const content = stage.paint_to_content(rect, 1, Clutter.PaintFlag.NO_CURSORS);
    const filename = musicPreview ? 'music' : scoresPreview ? 'scores' : clipPreview ? 'clipboard' : ARGV.includes('--fixtures') ? 'fixture' : 'native';
    const stream = Gio.File.new_for_path(root + '/dist/' + filename + '-preview.png').replace(null, false, Gio.FileCreateFlags.NONE, null);
    await new Promise((resolve, reject) => Shell.Screenshot.composite_to_stream(content.get_texture(), 0, 0, rect.width, rect.height, 1, null, 0, 0, 1, stream, (_s, r) => {
      try {
        Shell.Screenshot.composite_to_stream_finish(r);
        resolve();
      } catch (e) {
        reject(e);
      }
    }));
    stream.close(null);
    if (musicPreview || ARGV.includes('--music-bars')) settings.reset('music-bars');
    if (clipPreview) {
      engine.cards.delete('clipboard');
      engine.clipboard.destroy();
      engine.clipboard = null;
      settings.set_boolean('clipboard-enabled', false);
    }
    for (const c of engine.cards.values()) c.destroy();
    engine.cards.clear();
    for (const kind of Object.keys(catalog)) store(settings, 'content', kind, {});
    background.destroy();
    stage.hide();
    if (ARGV.includes('--preview-only')) {
      layer.destroy();
      globalThis.global = null;
      return;
    }
  }
  publish([]);
  const { verifyFit } = await import('./responsive.js');
  await verifyFit({engine, area, stage, settings, create, wait, assert, actors, sessions});
  for (const kind of Object.keys(catalog)) store(settings, 'content', kind, {});
  if (ARGV.includes('--fit')) {
    layer.destroy();
    globalThis.global = null;
    return;
  }
  let checks = 0;
  for (const kind of Object.keys(catalog)) {
    const c = await create(kind);
    if (kind === 'sports') await checkScores(c, actors, texts, assert, wait);
    if (kind === 'music') {
      const btn = actors(c.actor).find(a => a.accessible_name === 'Play');
      btn.emit('clicked', 1);
      assert(c.command === 'PlayPause', 'Play sends PlayPause');
      stage.show();
      settings.set_string('profile', 'Balanced');
      const player = [...c.players.values()][0];
      player.PlaybackStatus = 'Playing';
      player.CanPause = true;
      c.render();
      if (c.motion) assert(actors(c.actor).some(a => a.get_transition('rotation')), 'vinyl rotates while playing');
      const bars = () => actors(c.actor).find(a => a instanceof St.BoxLayout && a.has_style_class_name('prism-music-bars'));
      const scales = () => bars().get_children().map(bar => bar.scale_y);
      const changed = before => scales().some((value, i) => Math.abs(value - before[i]) > .02);
      settings.set_string('profile', 'Performance');
      c.render();
      assert(!bars(), 'Decorative bars are optional');
      settings.set_boolean('music-bars', true);
      engine.interface.set_boolean('enable-animations', true);
      c.drawNow();
      assert(bars()?.mapped && scales().length === 23, 'Playback bars visible');
      const colors = () => bars().get_children().map(bar => {
        const {red, green, blue} = bar.get_theme_node().get_background_color();
        return [red, green, blue].join(',');
      });
      assert(colors().every(color => color === '243,241,237') &&
        bars().get_children().every(bar => !bar.style.includes('shadow')), 'Plain ivory bars without glow');
      const initial = scales();
      await wait(280);
      assert(changed(initial) && scales().every(value => value >= .13 && value <= 1),
        'Moving bars remain visible when Position is unavailable');
      bars().hide();
      const hidden = scales();
      await wait(180);
      assert(!changed(hidden), 'Hidden bars stop moving');
      bars().show();
      await wait(220);
      assert(changed(hidden), 'Remapped bars resume');
      engine.interface.set_boolean('enable-animations', false);
      c.drawNow();
      const still = scales();
      await wait(200);
      assert(!changed(still), 'Reduced motion leaves static bars');
      c.item.style.theme = 'Light';
      c.drawNow();
      assert(colors().every(color => color === '55,54,60'), 'Charcoal bars on light backgrounds');
      c.item.style.gradient = '#131313';
      c.drawNow();
      assert(colors().every(color => color === '243,241,237'), 'Custom dark gradient restores ivory bars');
      delete c.item.style.gradient;
      delete c.item.style.theme;
      engine.interface.set_boolean('enable-animations', true);
      settings.set_string('profile', 'Eco');
      c.render();
      assert(!bars(), 'Eco has no music animation');
      settings.set_string('profile', 'Performance');
      player.Position = 12000000;
      player.stamp = GLib.get_monotonic_time();
      c.render();
      const playing = scales();
      await wait(240);
      assert(changed(playing), 'Performance resumes animation from the player position');
      c.command = null;
      actors(c.actor).find(a => a.accessible_name === 'Pause').emit('clicked', 1);
      assert(c.command === 'PlayPause', 'Pause works with decorative bars');
      player.PlaybackStatus = 'Paused';
      c.render();
      const paused = scales();
      await wait(200);
      assert(!changed(paused), 'Paused bars are motionless');
      player.Position += 5000000;
      c.render();
      assert(changed(paused), 'Seek changes the waveform');
      player.Position -= 5000000;
      c.render();
      assert(!changed(paused), 'Seeking back restores the same waveform');
      player.Metadata['mpris:trackid'] = '/other';
      c.render();
      assert(changed(paused), 'Different track changes the waveform at the same position');
      assert(!actors(c.actor).some(a => a.get_transition('rotation')), 'paused rotation stops');
      player.PlaybackStatus = 'Stopped';
      player.Metadata = {};
      c.render();
      assert(!bars(), 'No bars on last played track');
      settings.reset('music-bars');
      engine.interface.reset('enable-animations');
      print('PASS dynamic bars, seek, track change, hide, remap, reduced motion, Eco, pause and stop');
      assert(texts(c.actor).includes('Fixture title'), 'last song retained after Stop');
      c.players.clear();
      c.render();
      assert(texts(c.actor).includes('Fixture title') && texts(c.actor).includes('MUSIC  ·  LAST PLAYED'),
        'last song retained after player disappears');
      settings.set_string('profile', 'Eco');
      const openPlayer = () => {
        const button = actors(c.actor).find(a => a.accessible_name === 'Open player');
        assert(button?.reactive, 'Expanded player offers Open player');
        c.command = null;
        button.emit('clicked', 1);
      };
      c.save({});
      c.expand(true);
      Object.assign(player, {PlaybackStatus: 'Paused', Metadata: {'xesam:title': 'Another track'}});
      c.players.set('org.mpris.MediaPlayer2.spotify', player);
      c.render();
      openPlayer();
      assert(c.command === 'Play', 'Open player resumes Spotify without raising it');
      c.save({...c.data, spotifyBackground: false});
      c.drawNow();
      openPlayer();
      assert(c.command === 'Raise', 'Opting out restores Open player');
      c.save({...c.data, spotifyBackground: true});
      c.players.clear();
      player.PlaybackStatus = 'Playing';
      c.players.set('org.mpris.MediaPlayer2.fixture', player);
      c.drawNow();
      openPlayer();
      assert(c.command === 'Raise', 'Other players keep their existing window action');
      c.expand(false);
      print('PASS Spotify background playback, opt-out and other players');
      stage.hide();
    }
    if (kind === 'agents') {
      const work = { ...sessions[0], agent: 'codex', project: 'Widget-Kit' };
      publish([work, { ...sessions[1], agent: 'codex', project: 'memories_v2' },
        { ...sessions[2], time: work.time - 950, project: 'Quiet project', status: 'Working' }]);
      await wait(350);
      assert(texts(c.actor).includes('1 active') && texts(c.actor).includes('Widget-Kit') &&
        !texts(c.actor).includes('memories_v2') && !texts(c.actor).includes('Quiet project'), 'Current projects only');
      c.expand(true);
      await wait();
      assert(texts(c.actor).includes('RECENT') && texts(c.actor).includes('Quiet project') &&
        !texts(c.actor).includes('memories_v2'), 'Expand for quiet sessions');
      c.expand(false);
      publish(sessions);
      await wait(350);
      assert(c.sessions.length === 3 && texts(c.actor).includes('Thinking…') && texts(c.actor).includes('Working…'), 'Live tiles');
      publish([{...sessions[0], status: 'Session ended'}, sessions[1]]);
      await wait(400);
      assert(c.sessions.length === 1 && !texts(c.actor).includes('Claude'), 'Closed tile disappears');
      publish([]);
      await wait(400);
      assert(texts(c.actor).includes('No open sessions'), 'Empty state restored');
    }
    if (kind === 'notes') {
      const note = actors(c.actor).find(a => a instanceof St.Entry);
      note.set_text('First line\nSecond line');
      c.render();
      assert(c.data.text === 'First line\nSecond line', 'Pending edit saved on redraw');
      const editor = actors(c.actor).find(a => a instanceof St.Entry);
      assert(editor.get_text() === c.data.text, 'Multiple lines restored');
      const control = name => actors(c.actor).find(a => a.accessible_name === name);
      store(settings, 'content', 'secondNote', {text: 'Keep this'});
      editor.set_text('Pending edit\nSecond line');
      control('Clear note').emit('clicked', 1);
      assert(editor.get_text() === '' && c.data.text === '' && c.noteDraft === undefined,
        'Clear immediately replaces the pending autosave');
      assert(dict(settings, 'content').secondNote.text === 'Keep this', 'Clear affects only this note');
      c.render();
      control('Undo clear note').emit('clicked', 1);
      assert(c.data.text === 'Pending edit\nSecond line' && control('Note text').get_text() === c.data.text,
        'Undo restores the latest draft after redraw');
      control('Clear note').emit('clicked', 1);
      control('Note text').set_text('Save before suspend');
      assert(control('Clear note') && !control('Undo clear note'), 'Typing discards the previous undo');
      c.suspend();
      assert(c.data.text === 'Save before suspend', 'Edit flushed on suspend');
      await c.resume();
      await wait();
      control('Clear note').emit('clicked', 1);
      c.suspend();
      await c.resume();
      await wait();
      assert(control('Note text').get_text() === '' && !control('Clear note').can_focus,
        'A cleared note stays empty and forgets undo after suspension');
    }
    if (kind === 'reminders') {
      const e = actors(c.actor).find(a => a instanceof St.Entry);
      e.set_text('Test persistence');
      e.clutter_text.emit('activate');
      assert(dict(settings, 'content')[kind].tasks[0].title === 'Test persistence', 'task persisted');
      c.render();
      actors(c.actor).find(a => a.accessible_name === 'Complete').emit('clicked', 1);
      assert(dict(settings, 'content')[kind].tasks[0].done, 'completion persisted');
      function press(name) {
        const control = actors(c.actor).find(a => a.accessible_name === name);
        assert(control, 'Missing reminder control ' + name);
        control.emit('clicked', 1);
        c.render();
      }
      c.render();
      press('Undo completion');
      assert(!c.data.tasks[0].done, 'Undo in compact mode');
      press('Test persistence');
      const input = name => actors(c.actor).find(a => a.accessible_name === name);
      input('Task title').set_text('Revised');
      input('Category').set_text('Study');
      press('Tomorrow');
      press('Weekly');
      press('High');
      press('Save changes');
      const task = c.data.tasks[0];
      assert(task.title === 'Revised' && task.due && task.repeat === 'Weekly' &&
        task.priority === 'High' && task.category === 'Study', 'Edit draft retained across shortcuts');
      press('Complete');
      press('Done  1');
      press('Mark incomplete');
      assert(c.data.tasks.length === 1 && !c.data.tasks[0].done, 'Recurring undo');
      press('Open  1');
      input('Find a task or category').set_text('missing');
      press('Search tasks');
      assert(texts(c.actor).includes('No matches in this view'), 'Search filter');
      press('Clear search');
      press('Task lists');
      input('New list name').set_text('Work');
      press('Create list');
      press('Due today');
      input('Add a task…').set_text('Quick action');
      press('Add task');
      assert(c.data.tasks[0].list === 'Work' && c.data.tasks[0].due === dayKey(new Date()), 'Quick add today');
      press('Quick action');
      press('Delete task');
      press('Keep task');
      assert(c.data.tasks.length === 2, 'Delete cancelled');
      press('Delete task');
      press('Confirm delete');
      assert(c.data.tasks.length === 1 && c.data.tasks[0].title === 'Revised', 'Confirmed delete only selected task');
      c.expand(false);
    }
    if (kind === 'clock') {
      assert(texts(c.actor).some(v => /^\d{1,2}:\d{2}$/.test(v)), 'Clock has local time');
      actors(c.actor).find(a => a.accessible_name === 'Show analog clock').emit('clicked', 1);
      c.render();
      assert(c.item.style.clockFace === 'Analog' && actors(c.actor).some(a => a instanceof St.DrawingArea), 'Analog toggle');
      c.item.style.widgetOpacity = 50;
      c.item.style.opacity = 0;
      c.render();
      assert(c.actor.opacity === 128 && c.actor.style.includes('box-shadow:none'), 'Whole widget and background opacity');
      c.expand(true);
      c.render();
      assert(texts(c.actor).some(t => t.includes('UTC')), 'Expanded timezone');
      actors(c.actor).find(a => a.accessible_name === '12h').emit('clicked', 1);
      assert(c.item.style.clockFormat === '12h', 'Set time format');
      c.expand(false);
    }
    c.expand(true);
    await wait();
    assert(c.expanded && c.rect.w === 440 && texts(c.actor).length > 1, kind + ' expanded');
    c.expand(false);
    assert(c.rect.w === 304, 'collapse geometry');
    if (kind === 'calendar') assert(actors(c.actor).filter(a => a.style_class === 'prism-day' && a instanceof St.Button).length === 42, 'calendar grid');
    const scope = c.scope;
    c.suspend();
    assert(!scope.active && scope.cleanups.size === 0 && c.actor.get_n_children() === 0, 'suspend cleanup');
    c.destroy();
    engine.cards.delete(kind);
    checks++;
  }
  const c = await create('quotes');
  c.item.style.widgetOpacity = 75;
  c.render();
  let gesture = new Placement(engine, c, {
    get_coords: () => [30, 45]
  }, false);
  gesture.move({
    get_coords: () => [117, 129]
  });
  assert(gesture.preview && gesture.grid && gesture.valid, 'drag preview');
  gesture.finish(true);
  assert(c.actor.opacity === 191, 'Opacity survives drop');
  assert(c.item.x === 80 && c.item.y === 80 && layer.get_n_children() === 1, 'snapped drop and grid cleanup');
  c.position(area);
  gesture = new Placement(engine, c, {
    get_coords: () => [20, 20]
  }, true);
  gesture.move({
    get_coords: () => [96, 60]
  });
  gesture.finish(true);
  assert(c.item.w === 384 && c.item.h === 304, 'resized');
  const other = new Card(engine, record('quotes', 'other', 630, 100));
  other.position(area);
  await other.resume();
  engine.cards.set('other', other);
  gesture = new Placement(engine, c, {
    get_coords: () => [100, 100]
  }, false);
  gesture.move({
    get_coords: () => [650, 128]
  });
  assert(!gesture.valid, 'collision rejected');
  gesture.finish(true);
  assert(c.item.x === 80, 'collision preserved location');
  for (const card of engine.cards.values()) card.destroy();
  engine.cards.clear();
  for (let n = 0; n < 100; n++) {
    const card = new Card(engine, record('quotes', 'stress'));
    card.position(area);
    await card.resume();
    card.destroy();
  }
  assert(layer.get_n_children() === 0, 'no surviving cards');
  const {
    Engine
  } = await import('../extension/core/engine.js');
  const host = await import('resource:///org/gnome/shell/ui/main.js');
  const {
    getLoginManager
  } = await import('resource:///org/gnome/shell/misc/loginManager.js');
  const wallpaperGroup = new Meta.BackgroundGroup();
  layer.add_child(wallpaperGroup);
  wallpaperGroup.set_size(1280,720);
  const wallpaperActor = new St.Widget({width:1280, height:720, reactive:false});
  wallpaperGroup.add_child(wallpaperActor);
  host.layoutManager._backgroundGroup = wallpaperGroup;
  let workspace = 0;
  let covered = false;
  const coveringWindow = {
    showing_on_its_workspace: () => true,
    get_window_type: () => Meta.WindowType.NORMAL,
    maximized_horizontally: true,
    maximized_vertically: true,
    get_frame_rect: () => ({ x: 0, y: 0, width: 1280, height: 720 })
  };
  global.display = host.hostSignalSource();
  global.window_manager = host.hostSignalSource();
  global.workspace_manager = host.hostSignalSource({
    get_active_workspace: () => ({
      index: () => workspace,
      list_windows: () => covered ? [coveringWindow] : []
    })
  });
  settings.set_string('layout', JSON.stringify({
    version: 1,
    items: [record('quotes', 'a'), record('reminders', 'b', 330, 0)]
  }));
  const ext = {
    path: root + '/extension',
    getSettings: () => settings
  };
  const desktop = new Engine(ext);
  desktop.mount();
  await wait();
  const quote = desktop.cards.get('a');
  assert(quote.visible && desktop.layer.get_parent() === wallpaperGroup, 'engine mount');
  stage.set_size(1280,720);stage.show();
  const allocate=()=>stage.allocate(new Clutter.ActorBox({x1:0,y1:0,x2:1280,y2:720}));
  allocate();await wait();allocate();
  const pick=()=>stage.get_actor_at_pos(Clutter.PickMode.REACTIVE,quote.actor.x+40,quote.actor.y+30);
  assert(quote.actor.contains(pick()),'widget receives picks above native background');
  const quoteButton = name => actors(quote.actor).find(a => a.accessible_name === name).emit('clicked', 1);
  const quoteText = () => actors(quote.actor).find(a => a.style_class === 'prism-quote').text;
  const original = quoteText();
  assert(texts(quote.actor).some(t => /^1 \/ [1-9]\d*$/.test(t)), 'Offline collection is the default');
  desktop.update(quote, {style: {...quote.item.style, interval: 5}});
  await wait();
  quoteButton('Pause quotes');
  await wait(5200);
  assert(quote.data.paused && quoteText() === original, 'Pause survives a full interval');
  quote.expand(true);
  await wait();
  quoteButton('Play quotes');
  await wait(5300);
  assert(quote.data.index === 1 && quoteText() !== original, 'Timed shuffle advances exactly once');
  quote.expand(false);
  await wait();
  quoteButton('Previous quote');
  await wait();
  assert(quoteText() === original, 'Previous restores original quote');
  quoteButton('Favourite');
  await wait();
  assert(quote.data.favourites.includes(original), 'Famous favourite stored');
  quote.suspend();
  await wait(5200);
  assert(quote.data.index === 0, 'Hidden widget stops its timer');
  await quote.resume();
  await wait();
  assert(quoteText() === original, 'Resume keeps quote');
  quoteButton('Pause quotes');
  await wait();
  print('PASS offline quotes, timed shuffle, pause, history, favourite and hidden timer cleanup');
  const windowActor=new St.Widget({reactive:true,width:1280,height:720});
  layer.add_child(windowActor);allocate();
  assert(pick()===windowActor,'ordinary sibling above background receives input first');
  windowActor.destroy();stage.hide();
  settings.set_string('profile', 'Balanced');
  await wait();
  covered = true;
  desktop.sync();
  assert(quote.visible && quote.coverDelay, 'Retain the desktop during maximize');
  covered = false;
  desktop.sync();
  assert(quote.visible && !quote.coverDelay, 'Quick minimize cancels pending suspension');
  covered = true;
  desktop.sync();
  await wait(500);
  assert(!quote.visible && !quote.scope, 'Fully covered cards release their providers');
  covered = false;
  settings.set_string('profile', 'Eco');
  await wait();
  assert(quote.visible && quote.scope.active, 'Desktop returns on minimize');
  if (ARGV.includes('--low-battery')) {
    const start = GLib.get_monotonic_time();
    desktop.powerPolicy.update('Critical');
    await wait(30000);
    desktop.powerPolicy.update('Critical');
    assert(quote.visible && quote.profile === 'Eco', 'Grace period remains active');
    await wait(30300);
    desktop.sync();
    assert(desktop.powerOff && [...desktop.cards.values()].every(c => !c.visible && !c.scope && !c.background), 'All widgets stopped');
    print('PASS low battery suspension after ' + (GLib.get_monotonic_time() - start) / 1e6 + ' seconds including test margin');
    desktop.powerPolicy.update('Performance');
    await wait();
    assert(quote.visible && quote.profile === 'Performance' && quote.scope.active, 'AC resumes widgets');
    desktop.powerPolicy.update(null);
  }
  desktop.duplicate(quote);
  await wait();
  assert(desktop.cards.size === 3, 'duplicate through engine');
  desktop.history(false);
  assert(desktop.cards.size === 2, 'undo duplicate');
  desktop.history(true);
  assert(desktop.cards.size === 3, 'redo duplicate');
  desktop.update(quote, {
    workspace: 1
  });
  workspace = 0;
  desktop.sync();
  assert(!quote.visible, 'workspace hide');
  workspace = 1;
  global.workspace_manager.emit('active-workspace-changed');
  await wait(60);
  assert(quote.visible, 'workspace resume');
  host.sessionMode.isLocked = true;
  host.sessionMode.emit('updated');
  assert(!quote.visible && !quote.scope, 'screen lock releases provider');
  host.sessionMode.isLocked = false;
  host.sessionMode.emit('updated');
  await wait();
  assert(quote.visible, 'unlock');
  getLoginManager().emit('prepare-for-sleep', true);
  assert(!quote.visible, 'suspend');
  getLoginManager().emit('prepare-for-sleep', false);
  await wait();
  assert(quote.visible, 'wake');
  host.layoutManager.width = 260;
  host.layoutManager.emit('monitors-changed');
  await wait(60);
  assert(quote.rect.w <= 260, 'resolution clamp');
  settings.set_string('theme', 'Light');
  await wait();
  assert(quote.actor.style.includes('#292532'), 'theme applied');
  desktop.change(items => items.splice(0));
  assert(desktop.watchers === null && desktop.cards.size === 0, 'empty engine dormant');
  desktop.destroy();
  const enabledAgain = new Engine(ext);
  enabledAgain.mount();
  assert(enabledAgain.cards.size === 0, 'enable after disable');
  enabledAgain.destroy();
  layer.destroy();
  globalThis.global = null;
}
await verify();
imports.system.gc();
imports.system.gc();
if (!ARGV.includes('--live-scores') && !ARGV.includes('--fit') && !ARGV.includes('--preview-only') && !ARGV.includes('--bench') && !ARGV.includes('--soak')) print('PASS native St actor flows for 10 widget types, layout gestures, persistence and 100 mount/destroy cycles');
