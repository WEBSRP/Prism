import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { sleep } from 'resource:///org/gnome/shell/ui/scripting.js';

function check(ok, message) {
  if (!ok) throw Error('Workspace switch: ' + message);
}

async function capture(name) {
  const path = GLib.build_filenamev([GLib.get_user_runtime_dir(), name]);
  const stream = Gio.File.new_for_path(path).replace(null, false, Gio.FileCreateFlags.PRIVATE, null);
  try {
    await new Shell.Screenshot().screenshot(false, stream);
  } finally {
    stream.close(null);
  }
}

export async function checkWorkspaces(engine) {
  check(GLib.getenv('WAYLAND_DISPLAY') === 'prism-smoke' &&
    GLib.getenv('GSETTINGS_BACKEND') === 'keyfile', 'requires a private compositor');
  const controller = Main.wm._workspaceAnimation;
  const index = Main.layoutManager.primaryIndex;
  const active = () => global.workspace_manager.get_active_workspace().index();
  const shared = engine.cards.get('quotes');
  const source = engine.cards.get('calendar');
  const target = engine.cards.get('note');
  engine.update(source, {workspace: 0, x: 935, y: 0});
  engine.update(target, {workspace: 1, x: 350, y: 0});
  engine.update(shared, {x: 800, y: 300});
  await sleep(150);
  const original = shared.scope;
  check(active() === 0 && source.visible && !target.visible, 'starting layout');
  const tracker = {confirmSwipe() {}};
  function swipe() {
    controller._switchWorkspaceBegin(tracker, index);
    controller._switchWorkspaceUpdate(tracker, .5);
    const groups = controller._switchData.baseMonitorGroup._workspaceGroups;
    return (i, card) => groups[i]._background.get_children().filter(
      child => child instanceof Clutter.Clone && child.source === card.actor);
  }
  const matches = swipe();
  await sleep(220);
  for (const i of [0, 1]) {
    const clones = matches(i, shared);
    check(clones.length === 1 && clones[0].mapped && !clones[0].reactive, 'shared mirror ' + i);
    check(matches(i, source).length === 1 - i && matches(i, target).length === i,
      'workspace pins ' + i);
  }
  check(shared.scope === original && target.visible, 'incoming and outgoing providers');
  await capture('prism-swipe.png');
  const outgoing = matches(0, shared)[0];
  controller._switchWorkspaceEnd(tracker, 400, 1);
  await sleep(55);
  const reversed = swipe();
  check(reversed(0, shared).length === 1 && reversed(0, shared)[0] === outgoing,
    'reversal reuses shared mirror');
  controller._switchWorkspaceEnd(tracker, 180, 0);
  await sleep(350);
  check(!engine.switches.monitors.size && active() === 0 && !target.visible && source.visible, 'cancel');
  const finish = swipe();
  await sleep(110);
  controller._switchWorkspaceEnd(tracker, 300, 1);
  await sleep(60);
  check(finish(0, shared).length === 1 && finish(1, shared).length === 1, 'both sides during settle');
  await sleep(450);
  check(!engine.switches.monitors.size && active() === 1 && !source.visible && target.visible,
    'destination handoff');
  check(shared.scope === original && shared.visible, 'shared card survives');
  const client = Gio.File.new_for_uri(import.meta.url).get_parent().get_child('cover.js');
  const cover = Gio.Subprocess.new(['gjs', '-m', client.get_path()], Gio.SubprocessFlags.NONE);
  try {
    for (let i = 0; i < 80 && shared.visible; i++) await sleep(50);
    check(!shared.visible && !shared.scope, 'maximized client suspended the card');
    const reveal = swipe();
    await sleep(250);
    check(reveal(0, shared).length === 1 && reveal(1, shared).length === 0 && shared.visible,
      'uncovered destination wakes before swipe finishes');
    await capture('prism-covered.png');
    controller._switchWorkspaceEnd(tracker, 180, 0);
    await sleep(360);
    check(active() === 0 && shared.visible && !target.visible && !engine.switches.monitors.size,
      'uncovered destination stays visible');
  } finally {
    cover.force_exit();
  }
  // Removing the last widget during a live gesture must detach the mirrors
  // without interfering with GNOME's own compositor actors.
  await sleep(250);
  const closing = swipe();
  await sleep(120);
  const switches = engine.switches;
  check(closing(0, shared).length === 1, 'before cleanup');
  let destroyed = 0;
  for (const i of [0, 1]) closing(i, shared)[0].connect('destroy', () => destroyed++);
  engine.change(items => items.splice(0));
  check(!switches.monitors.size && destroyed === 2,
    'cleanup during a live swipe');
  controller._switchWorkspaceEnd(tracker, 150, 0);
  await sleep(320);
  check(!controller._switchData && active() === 0, 'GNOME can finish after cleanup');
  console.log('Prism workspace tests passed');
}
