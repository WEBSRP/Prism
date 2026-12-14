import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const uuid = 'prism@local.widgetkit';
const arg = new GLib.Variant('(s)', [uuid]);
const unavailable = 'GNOME Shell is unavailable. You can still add and customize widgets here.';
Gio._promisify(Gio.DBusProxy, 'new_for_bus', 'new_for_bus_finish');
Gio._promisify(Gio.DBusProxy.prototype, 'call', 'call_finish');

// Only the open standalone gallery needs to watch Shell. The preferences
// window launched by Extensions already runs in a recognized installation.
export function showDesktopStatus(window, page) {
  const group = new Adw.PreferencesGroup({title: 'Desktop widgets', visible: false});
  const enable = new Adw.ButtonRow({title: 'Enable Prism', visible: false});
  group.add(enable);
  page.add(group);
  const cancel = new Gio.Cancellable();
  let proxy;
  let revision = 0;
  let info = {};
  const signals = [];
  function show(message, canEnable = false) {
    group.description = message;
    enable.visible = canEnable;
    group.visible = Boolean(message);
  }
  function render() {
    if (!proxy?.g_name_owner) return show(unavailable);
    if (!info.uuid || info.state === 99)
      return show('GNOME will discover Prism at your next login. Save your work, sign out and sign back in, then enable Prism. Your gallery changes are saved now.');
    if (info.state === 1) return show('');
    if (info.state === 3) return show('GNOME could not load Prism. Open Extensions to review the error.');
    if (info.state === 4) return show('This version of Prism requires GNOME Shell 48.');
    if (proxy.get_cached_property('UserExtensionsEnabled')?.unpack() === false)
      return show('User extensions are turned off. Open Extensions and turn on the main switch.');
    if ([2, 6].includes(info.state))
      return show('Enable Prism to show your widgets on the desktop.', info.canChange !== false);
    show('GNOME is updating the desktop widgets.');
  }
  async function refresh() {
    const request = ++revision;
    try {
      const result = await proxy.call('GetExtensionInfo', arg, Gio.DBusCallFlags.NONE, 3000, cancel);
      if (cancel.is_cancelled() || request !== revision) return;
      [info] = result.recursiveUnpack();
      render();
    } catch {
      if (!cancel.is_cancelled() && request === revision) show(unavailable);
    }
  }
  async function connect() {
    try {
      proxy = await Gio.DBusProxy.new_for_bus(Gio.BusType.SESSION, Gio.DBusProxyFlags.DO_NOT_AUTO_START,
        null, 'org.gnome.Shell', '/org/gnome/Shell', 'org.gnome.Shell.Extensions', cancel);
      if (cancel.is_cancelled()) return;
      signals.push(proxy.connect('g-signal', (_proxy, _sender, name, parameters) => {
        if (name !== 'ExtensionStateChanged') return;
        const [id, state] = parameters.recursiveUnpack();
        if (id !== uuid) return;
        revision++;
        info = state;
        render();
      }));
      signals.push(proxy.connect('notify::g-name-owner', refresh));
      signals.push(proxy.connect('g-properties-changed', render));
      await refresh();
    } catch {
      if (!cancel.is_cancelled()) show(unavailable);
    }
  }
  enable.connect('activated', async () => {
    enable.sensitive = false;
    try {
      const result = await proxy.call('EnableExtension', arg, Gio.DBusCallFlags.NONE, 5000, cancel);
      if (!result.get_child_value(0).get_boolean()) throw Error('Enable failed');
      await refresh();
    } catch {
      if (!cancel.is_cancelled()) show('GNOME could not enable Prism. Open Extensions to review its status.');
    } finally {
      if (!cancel.is_cancelled()) enable.sensitive = true;
    }
  });
  window.connect('close-request', () => {
    cancel.cancel();
    for (const id of signals) proxy.disconnect(id);
    return false;
  });
  connect();
}
