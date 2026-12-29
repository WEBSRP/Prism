import { checkClipboard } from './clipboard.js';
import { checkWorkspaces } from './workspaces.js';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import { sleep } from 'resource:///org/gnome/shell/ui/scripting.js';

function assert(condition, message) {
  if (!condition) throw Error(message);
}

function control(parent, name) {
  if (parent.accessible_name === name) return parent;
  for (const child of parent.get_children()) {
    const actor = control(child, name);
    if (actor) return actor;
  }
  return null;
}

async function run() {
  const engine = Main.extensionManager.lookup('prism@local.widgetkit').stateObj.engine;
  Main.overview.hide();
  await sleep(450);
  const seat = global.stage.context.get_backend().get_default_seat();
  const pointer = seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
  const keyboard = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
  const quote = engine.cards.get('quotes');
  const other = engine.cards.get('calendar');
  console.log('Prism power mode ' + engine.powerMode + ', effective profile ' + quote.profile);
  if (engine.powerMode) assert(quote.profile === engine.powerMode || engine.powerMode === 'Critical', 'Power profile applied');
  engine.settings.set_boolean('automatic-power', false);
  assert(!engine.autoProfile, 'Manual mode restored');
  engine.settings.set_boolean('automatic-power', true);
  assert(engine.powerPolicy.mode === engine.powerMode, 'Automatic mode restored');
  const baseline = global.stage.get_grab_actor();
  async function move(x, y) {
    pointer.notify_absolute_motion(GLib.get_monotonic_time(), x, y);
    await sleep(40);
  }
  async function button(state) {
    pointer.notify_button(GLib.get_monotonic_time(), 1, state);
    await sleep(45);
  }
  async function click(x, y) {
    await move(x, y);
    await button(Clutter.ButtonState.PRESSED);
    await button(Clutter.ButtonState.RELEASED);
    assert(!engine.gesture && global.stage.get_grab_actor() === baseline,
      'Click left pointer input grabbed');
  }
  async function expectPreview(message) {
    for (let i = 0; i < 25; i++) {
      if (engine.gesture?.preview) return;
      await sleep(20);
    }
    // Release the virtual device even when the assertion fails.
    await button(Clutter.ButtonState.RELEASED);
    throw Error(message);
  }
  function header(card) {
    const [x, y] = card.actor.get_transformed_position();
    return [x + 40, y + 20];
  }
  async function controlPoint(card, name) {
    // Content redraws replace the button. Wait for Mutter to allocate and
    // pick the new actor before asking the virtual pointer to click it.
    for (let attempt = 0; attempt < 60; attempt++) {
      const actor = control(card.actor, name);
      if (actor?.has_allocation()) {
        const [x, y] = actor.get_transformed_position();
        const [w, h] = actor.get_transformed_size();
        const point = [x + w / 2, y + h / 2];
        if (w > 0 && h > 0 && point.every(Number.isFinite) &&
            actor.contains(global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, ...point)))
          return point;
      }
      await sleep(20);
    }
    throw Error(name + ' did not receive a clickable allocation');
  }
  assert(quote.visible && other.visible, 'Test desktop must be visible');
  await checkClipboard(engine, click, controlPoint, assert);
  const initial = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, ...header(quote));
  assert(quote.actor.contains(initial), 'Header pick landed on ' + initial);
  assert(!baseline, 'Test desktop has a modal grab on ' + baseline);
  const motion = quote.motion && St.Settings.get().enable_animations;
  if (motion) {
    const geometry = () => [
      quote.actor.x + quote.actor.translation_x,
      quote.actor.y + quote.actor.translation_y,
      quote.rect.w * quote.actor.scale_x,
      quote.rect.h * quote.actor.scale_y,
    ];
    const compact = geometry();
    quote.draw();
    quote.expand(true);
    const expandedFrame = quote.frame;
    assert(expandedFrame.width > compact[2] && control(quote.actor, 'Collapse') && !quote.pending,
      'Expanded geometry and content are committed in the same turn');
    await sleep(90);
    assert(quote.frame === expandedFrame, 'No deferred render replaces the expanding card');
    const midway = geometry();
    assert(midway[2] > compact[2] && midway[2] < quote.rect.w, 'Card animates before reversing');
    quote.expand(false);
    assert(geometry().every((value, i) => Math.abs(value - midway[i]) < 1),
      'Reversing preserves the current painted position and size');
    const compactFrame = quote.frame;
    assert(control(quote.actor, 'Expand') && !quote.pending, 'Collapse commits its controls immediately');
    await sleep(420);
    assert(quote.frame === compactFrame && geometry().every((value, i) => Math.abs(value - compact[i]) < 1),
      'Collapse settles in the same frame at the original bounds');
  }
  for (let i = 0; i < 8; i++) {
    await click(...header(quote));
    if (motion && i === 0) assert(quote.actor.scale_x > 0.68 && quote.actor.scale_x < 1,
      'First click interpolates through an intermediate size');
    assert(quote.expanded === (i % 2 === 0), 'Repeated card click ' + (i + 1));
  }
  console.log('Prism pointer test motion enabled ' + motion);
  await sleep(360);
  assert(quote.actor.scale_x === 1 && quote.actor.scale_y === 1 &&
    quote.actor.translation_y === 0, 'Interrupted animations settle at the compact bounds');
  await click(...await controlPoint(quote, 'Expand'));
  assert(quote.expanded, 'Expand button updates the layout on click');
  await sleep(360);
  await click(...await controlPoint(quote, 'Collapse'));
  assert(!quote.expanded, 'Collapse button updates the layout on click');
  await sleep(360);
  for (let i = 1; i <= 4; i++) {
    const point = await controlPoint(quote, 'Next quote');
    await click(...point);
    assert(quote.data.index === i && !quote.expanded,
      'Embedded control click ' + i + ' at ' + point + ' left index ' + quote.data.index +
      ' and expanded ' + quote.expanded);
  }
  await click(...await controlPoint(quote, 'Pause quotes'));
  assert(quote.data.paused && !quote.expanded, 'Pause control');
  await click(...await controlPoint(quote, 'Previous quote'));
  assert(quote.data.paused && quote.data.index === 3, 'Previous stays paused');
  await click(...await controlPoint(quote, 'Shuffle interval · 1 min'));
  assert(quote.item.style.interval === 300 && quote.data.paused, 'Interval control');
  await click(...await controlPoint(quote, 'Play quotes'));
  assert(!quote.data.paused && quote.data.index === 3, 'Play resumes at the current quote');
  await click(...header(other));
  assert(other.expanded, 'Second widget takes input');
  await click(1120, 630);
  assert(!other.expanded, 'Outside click collapses');

  const startX = quote.item.x;
  const [x, y] = header(quote);
  await move(x, y);
  await button(Clutter.ButtonState.PRESSED);
  await move(x + 650, y - 120);
  await expectPreview('Motion starts a drag preview');
  keyboard.notify_keyval(GLib.get_monotonic_time(), Clutter.KEY_Escape, Clutter.KeyState.PRESSED);
  keyboard.notify_keyval(GLib.get_monotonic_time(), Clutter.KEY_Escape, Clutter.KeyState.RELEASED);
  await sleep(50);
  await button(Clutter.ButtonState.RELEASED);
  assert(!engine.gesture && quote.item.x === startX, 'Escape cancels drag');
  await move(x, y);
  await button(Clutter.ButtonState.PRESSED);
  await move(x + 650, y - 120);
  await button(Clutter.ButtonState.RELEASED);
  assert(!engine.gesture && quote.item.x > startX && global.stage.get_grab_actor() === baseline,
    'Drop outside the original card commits and releases input');
  await click(...header(quote));
  assert(quote.expanded, 'Widget is clickable after drop');
  await click(...header(quote));
  engine.settings.set_boolean('edit', true);
  await sleep(220);
  const [handleX, handleY] = await controlPoint(quote, 'Resize widget');
  const width = quote.item.w;
  await click(handleX, handleY);
  assert(!quote.expanded && quote.item.w === width, 'Clicking the resize handle leaves geometry intact');
  await move(handleX, handleY);
  await button(Clutter.ButtonState.PRESSED);
  await move(handleX + 60, handleY + 35);
  await button(Clutter.ButtonState.RELEASED);
  assert(!engine.gesture && quote.item.w > width, 'Resize releases input and saves the new size');
  await controlPoint(quote, 'Resize widget');
  await move(...header(quote));
  await button(Clutter.ButtonState.PRESSED);
  await move(1000, 580);
  await expectPreview('Drag active before suspension');
  Main.overview.show();
  await sleep(350);
  await button(Clutter.ButtonState.RELEASED);
  Main.overview.hide();
  await sleep(400);
  assert(!engine.gesture && global.stage.get_grab_actor() === baseline, 'Overview cancels an active drag');
  await click(...header(other));
  assert(other.expanded, 'Clicks resume after an interrupted drag');
  const panelButton = Main.panel.statusArea.quickSettings;
  const [panelX, panelY] = panelButton.get_transformed_position();
  const [panelW, panelH] = panelButton.get_transformed_size();
  await move(panelX + panelW / 2, panelY + panelH / 2);
  await button(Clutter.ButtonState.PRESSED);
  await button(Clutter.ButtonState.RELEASED);
  assert(panelButton.menu.isOpen && !other.expanded, 'GNOME Quick Settings receives the next click');
  panelButton.menu.close();
  await sleep(400);
  engine.settings.set_boolean('edit', false);
  engine.change(items => items.push({kind: 'notes', id: 'note', x: 340, y: 288}));
  await sleep(120);
  const note = engine.cards.get('note');
  await click(...await controlPoint(note, 'Note text'));
  assert(control(note.actor, 'Note text').contains(global.stage.key_focus), 'Editor missing focus after click ' + global.stage.key_focus + ' expanded=' + note.expanded);
  for (const key of [Clutter.KEY_a, Clutter.KEY_Return, Clutter.KEY_b]) {
    keyboard.notify_keyval(GLib.get_monotonic_time(), key, Clutter.KeyState.PRESSED);
    keyboard.notify_keyval(GLib.get_monotonic_time(), key, Clutter.KeyState.RELEASED);
    await sleep(30);
  }
  await sleep(500);
  assert(note.data.text === 'a\nb' && !note.expanded, 'Sticky note multiline keyboard editing and autosave ' + JSON.stringify(note.data) + ' focus=' + global.stage.key_focus + ' expanded=' + note.expanded);
  // Verify caret tracking with Shell's actual input method and a focused editor.
  const editor = control(note.actor, 'Note text');
  const longText = 'Line of text\n'.repeat(36) + 'End';
  editor.set_text(longText);
  editor.clutter_text.cursor_position = 0;
  await sleep(100);
  assert(editor.translation_y === 0, 'First line follows the caret');
  assert(!control(note.actor, 'Next note page') && !control(note.actor, 'Previous note page'), 'No note arrows');
  const pressKey = async key => {
    keyboard.notify_keyval(GLib.get_monotonic_time(), key, Clutter.KeyState.PRESSED);
    keyboard.notify_keyval(GLib.get_monotonic_time(), key, Clutter.KeyState.RELEASED);
    await sleep(70);
  };
  const wheel = async direction => {
    pointer.notify_discrete_scroll(GLib.get_monotonic_time(), direction, Clutter.ScrollSource.WHEEL);
    await sleep(80);
  };
  const finger = async (dx, dy) => {
    pointer.notify_scroll_continuous(GLib.get_monotonic_time(), dx, dy, Clutter.ScrollSource.FINGER,
      Clutter.ScrollFinishFlags.NONE);
    pointer.notify_scroll_continuous(GLib.get_monotonic_time(), 0, 0, Clutter.ScrollSource.FINGER,
      dx ? Clutter.ScrollFinishFlags.HORIZONTAL : Clutter.ScrollFinishFlags.VERTICAL);
    await sleep(80);
  };
  await pressKey(Clutter.KEY_Page_Down);
  const pageShift = -editor.translation_y;
  assert(pageShift > 0 && editor.clutter_text.cursor_position === 0, 'PgDn scrolls independently of caret');
  await pressKey(Clutter.KEY_Page_Up);
  assert(editor.translation_y === 0, 'PgUp returns to the top');
  await wheel(Clutter.ScrollDirection.DOWN);
  assert(editor.translation_y < 0 && -editor.translation_y < pageShift, 'Wheel scrolls by less than a page');
  await wheel(Clutter.ScrollDirection.UP);
  assert(editor.translation_y === 0, 'Wheel up restores the top');
  await finger(4, 0);
  assert(editor.translation_y === 0, 'Horizontal gesture leaves the note alone');
  await finger(0, 4);
  assert(editor.translation_y < 0, 'Smooth gesture scrolls the note');
  await finger(0, -4);
  assert(editor.translation_y === 0, 'Reverse gesture returns to top');
  assert(editor.get_text() === longText && editor.contains(global.stage.key_focus), 'Scrolling preserves text and focus');
  editor.clutter_text.set_selection(0, 0);
  await pressKey(Clutter.KEY_Page_Down);
  await pressKey(Clutter.KEY_x);
  assert(editor.get_text() === 'x' + longText && editor.translation_y === 0,
    'Typing after scrolling returns to the original insertion point');
  editor.clutter_text.cursor_position = -1;
  await sleep(100);
  const bottom = editor.translation_y;
  assert(bottom < -pageShift, 'Final line follows the caret');
  await pressKey(Clutter.KEY_Page_Down);
  assert(editor.translation_y === bottom, 'Page down clamps at the last line');
  await click(...header(note));
  await sleep(400);
  const expandedEditor = control(note.actor, 'Note text');
  assert(note.expanded && expandedEditor.translation_y < 0,
    'Expanded note preserves reading position ' + JSON.stringify({expanded: note.expanded,
      offset: note.noteOffset, translation: expandedEditor.translation_y, length: expandedEditor.get_text().length,
      saved: note.data.text.length, bottom}));
  const beforeScroll = expandedEditor.translation_y;
  await wheel(Clutter.ScrollDirection.UP);
  assert(expandedEditor.translation_y > beforeScroll, 'Wheel over header scrolls without editor focus');
  await pressKey(Clutter.KEY_Page_Up);
  assert(expandedEditor.translation_y > beforeScroll + pageShift, 'Page up on focused expanded card');
  await click(...await controlPoint(note, 'Clear note'));
  assert(note.expanded && expandedEditor.get_text() === '' && note.data.text === '' &&
    expandedEditor.translation_y === 0 && expandedEditor.contains(global.stage.key_focus),
    'Clear resets a scrolled note and focuses the expanded editor');
  await click(...await controlPoint(note, 'Undo clear note'));
  assert(expandedEditor.get_text() === 'x' + longText && note.data.text === expandedEditor.get_text(),
    'Undo restores all lines');
  await click(...header(note));
  await sleep(400);
  const compactEditor = control(note.actor, 'Note text');
  compactEditor.set_text('a\nb');
  await sleep(100);
  assert(compactEditor.translation_y === 0, 'Shortened note fits again');
  await click(...header(note));
  await sleep(370);
  assert(control(note.actor, 'Note text').get_text() === 'a\nb', 'Note survives expansion');
  await click(...header(note));
  await sleep(370);
  await click(...await controlPoint(note, 'Clear note'));
  await pressKey(Clutter.KEY_y);
  await sleep(450);
  assert(!note.expanded && note.data.text === 'y' && control(note.actor, 'Clear note'),
    'Typing immediately after a compact clear saves only the new text');
  const music = engine.cards.get('music');
  await click(...await controlPoint(music, 'Speaker controls'));
  await click(...await controlPoint(music, 'Restart audio services'));
  await click(...await controlPoint(music, 'Cancel'));
  assert(!music.restarting, 'Cancelled audio restart');
  await click(...await controlPoint(music, 'Back to music'));
  music.save({lastTrack: {title: 'Test recording', name: 'org.mpris.MediaPlayer2.fixture',
    desktop: 'org.gnome.Settings', identity: 'Fixture'}});
  await sleep(100);
  await click(...await controlPoint(music, 'Play'));
  await sleep(50);
  assert(music.openPrompt?.app && !music.expanded, 'Last song resolves an installed app and prompts before launch');
  await click(...await controlPoint(music, 'Cancel'));
  assert(!music.openPrompt, 'Cancel dismisses the launch prompt');
  const player = Shell.AppSystem.get_default().lookup_app('com.spotify.Client.desktop');
  assert(player?.get_app_info().get_filename() === GLib.get_user_data_dir() + '/applications/com.spotify.Client.desktop' &&
    player.get_name() === 'Prism test player', 'Only launch the isolated silent player');
  music.save({lastTrack: {title: 'Silent fixture', name: 'org.mpris.MediaPlayer2.spotify',
    desktop: 'com.spotify.Client', identity: 'Spotify'}});
  await sleep(100);
  await click(...await controlPoint(music, 'Play'));
  let visibleFrames = 0;
  const paint = global.stage.connect('after-paint', () => {
    const actor = player.get_windows()[0]?.get_compositor_private();
    if (actor?.mapped && actor.get_paint_opacity() > 0) visibleFrames++;
  });
  try {
    await click(...await controlPoint(music, 'Open player'));
    await controlPoint(music, 'Pause');
  } finally {
    global.stage.disconnect(paint);
  }
  const [window] = player.get_windows();
  assert(window?.minimized && !engine.spotifyLaunch?.active,
    'New Spotify window starts minimized, got minimized=' + window?.minimized + ', watching=' + engine.spotifyLaunch?.active);
  assert(!visibleFrames, 'Player window was visible for ' + visibleFrames + ' frames');
  await click(...await controlPoint(music, 'Pause'));
  await controlPoint(music, 'Play');
  await click(...await controlPoint(music, 'Expand'));
  await sleep(400);
  await click(...await controlPoint(music, 'Open player'));
  await controlPoint(music, 'Pause');
  assert(window.minimized && player.get_windows().length === 1, 'Running player resumes in place');
  await click(...await controlPoint(music, 'Collapse'));
  console.log('Prism background Spotify launch, pause and resume passed');
  engine.settings.set_boolean('agents-enabled', true);
  engine.change(items => items.push({kind: 'agents', id: 'agents', x: 10, y: 285}));
  await sleep(260);
  const agents = engine.cards.get('agents');
  const feed = GLib.build_filenamev([GLib.get_user_state_dir(), 'prism', 'activity.json']);
  const live = {key: 'a'.repeat(24), agent: 'codex', status: 'Working',
    time: Math.floor(Date.now()/1000), project: 'Widget-Kit'};
  GLib.file_set_contents(feed, JSON.stringify([live, {...live, key: 'b'.repeat(24), project: 'memories_v2'}]));
  await sleep(550);
  assert(agents.sessions.length === 1 && agents.sessions[0].project === 'Widget-Kit' &&
    agents.agentView.count === 1, 'Only real Codex project appears');
  GLib.file_set_contents(feed, '[]');
  await sleep(500);
  assert(agents.sessions.length === 0, 'Agent tile removed');
  engine.change(items => items.push({kind: 'reminders', id: 'todo', x: 964, y: 10},
    {kind: 'clock', id: 'walltime', x: 652, y: 10, style: {widgetOpacity: 75}}));
  await sleep(250);
  const reminders = engine.cards.get('todo');
  const clock = engine.cards.get('walltime');
  await click(...await controlPoint(clock, 'Show analog clock'));
  assert(clock.item.style.clockFace === 'Analog' && clock.actor.opacity === 191, 'Clock face and opacity');
  await click(...await controlPoint(reminders, 'Due today'));
  await click(...await controlPoint(reminders, 'Add a task…'));
  for (const key of [Clutter.KEY_a, Clutter.KEY_Return, Clutter.KEY_b, Clutter.KEY_Return]) {
    keyboard.notify_keyval(GLib.get_monotonic_time(), key, Clutter.KeyState.PRESSED);
    keyboard.notify_keyval(GLib.get_monotonic_time(), key, Clutter.KeyState.RELEASED);
    await sleep(110);
  }
  assert(reminders.data.tasks?.length === 2 && reminders.data.tasks[0].title === 'b' &&
    reminders.data.tasks[1].due && !reminders.data.tasks[0].due, 'Two consecutive quick adds with one due date');
  await click(...await controlPoint(reminders, 'Complete'));
  await click(...await controlPoint(reminders, 'Undo completion'));
  assert(reminders.data.tasks.every(task => !task.done), 'Compact completion and undo');
  await click(...await controlPoint(reminders, 'b'));
  await sleep(380);
  await click(...await controlPoint(reminders, 'Category'));
  keyboard.notify_keyval(GLib.get_monotonic_time(), Clutter.KEY_x, Clutter.KeyState.PRESSED);
  keyboard.notify_keyval(GLib.get_monotonic_time(), Clutter.KEY_x, Clutter.KeyState.RELEASED);
  await sleep(110);
  await click(...await controlPoint(reminders, 'Tomorrow'));
  await click(...await controlPoint(reminders, 'Weekly'));
  await click(...await controlPoint(reminders, 'Save changes'));
  assert(reminders.data.tasks[0].due && reminders.data.tasks[0].repeat === 'Weekly' && reminders.data.tasks[0].category === 'x', 'Task editor shortcuts');
  engine.change(items => items.splice(items.findIndex(i => i.id === 'todo'), 2));
  console.log('Prism clock and reminder input passed');
  await checkWorkspaces(engine);
}

// Only scripts/test-session.sh installs this fixture, in its private Shell.
export default class PointerTest extends Extension {
  enable() {
    if (GLib.getenv('WAYLAND_DISPLAY') !== 'prism-smoke' ||
        GLib.getenv('GSETTINGS_BACKEND') !== 'keyfile')
      throw Error('Pointer checks require the isolated test compositor');
    const result = GLib.build_filenamev([GLib.get_user_runtime_dir(), 'prism-pointer-result']);
    run().then(() => GLib.file_set_contents(result, 'PASS')).catch(error => {
      console.error(error);
      GLib.file_set_contents(result, 'FAIL ' + error.message);
    });
  }
  disable() {}
}
