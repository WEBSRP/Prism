import Gio from 'gi://Gio';
import { powerMode } from '../core/power.js';

export function watchPower(scope, changed) {
  const service = 'org.freedesktop.UPower';
  const root = '/org/freedesktop/UPower';
  let onBattery, percent;
  function subscribe(path, iface, read) {
    Gio.DBusProxy.new_for_bus(Gio.BusType.SYSTEM, Gio.DBusProxyFlags.DO_NOT_AUTO_START,
      null, service, path, iface, scope.cancel, (_source, result) => {
        let proxy;
        try {
          proxy = Gio.DBusProxy.new_for_bus_finish(result);
        } catch {
          return;
        }
        if (!scope.active) return;
        const sync = () => {
          read(key => proxy.g_name_owner ? proxy.get_cached_property(key)?.deepUnpack() : undefined);
          changed(powerMode(onBattery, percent));
        };
        scope.on(proxy, 'g-properties-changed', sync);
        scope.on(proxy, 'notify::g-name-owner', sync);
        sync();
      });
  }
  subscribe(root, service, get => { onBattery = get('OnBattery'); });
  subscribe(root + '/devices/DisplayDevice', service + '.Device', get => {
    percent = get('Type') === 2 && get('IsPresent') ? get('Percentage') : undefined;
  });
}
