// Exercise the real GJS bindings with a private test bus and a fake decision.
// No system authority, password dialog or clipboard contents are involved.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { authorize } from '../extension/providers/clipboardAuth.js';

if (!GLib.getenv('DBUS_SESSION_BUS_ADDRESS') ||
    GLib.getenv('DBUS_SYSTEM_BUS_ADDRESS') !== GLib.getenv('DBUS_SESSION_BUS_ADDRESS'))
  throw Error('Private bus required');
const bus = Gio.DBus.system;
const xml = `<node><interface name="org.freedesktop.PolicyKit1.Authority">
  <method name="CheckAuthorization">
    <arg type="(sa{sv})" direction="in"/><arg type="s" direction="in"/>
    <arg type="a{ss}" direction="in"/><arg type="u" direction="in"/>
    <arg type="s" direction="in"/><arg type="(bba{ss})" direction="out"/>
  </method>
</interface></node>`;
let calls = 0;
const stub = Gio.DBusExportedObject.wrapJSObject(xml, {
  CheckAuthorization([kind, fields], action, details, flags) {
    if (action !== 'local.widgetkit.prism.reveal-clipboard' || flags !== 1 ||
        kind !== 'system-bus-name' || fields.name.unpack() !== bus.get_unique_name() ||
        Object.keys(details).length)
      throw Error('Unexpected authorization request');
    calls++;
    const info = {};
    if (calls === 3) info['polkit.retains_authorization_after_challenge'] = '1';
    if (calls === 4) info['polkit.temporary_authorization_id'] = 'test';
    return [calls > 1, false, info];
  },
});
stub.export(bus, '/org/freedesktop/PolicyKit1/Authority');
let owner;
await new Promise((resolve, reject) => {
  owner = Gio.bus_own_name_on_connection(bus, 'org.freedesktop.PolicyKit1',
    Gio.BusNameOwnerFlags.NONE, resolve, () => reject(Error('Failed to own test name')));
});
try {
  for (const expected of [false, true, false, false])
    if (await authorize(new Gio.Cancellable()) !== expected) throw Error('Unexpected authorization result ' + calls);
  if (calls !== 4) throw Error('Expected independent decisions');
  print('PASS private D-Bus clipboard authorization, denial and rejection of retained grants');
} finally {
  Gio.bus_unown_name(owner);
  stub.unexport();
}
