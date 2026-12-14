import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
export class Scope {
  constructor() {
    this.cleanups = new Set();
    this.cancel = new Gio.Cancellable();
    this.active = true;
  }
  own(fn) {
    this.cleanups.add(fn);
    return fn;
  }
  on(obj, signal, fn) {
    const id = obj.connect(signal, (...args) => {
      if (this.active) try {
        return fn(...args);
      } catch (e) {
        console.error(e);
      }
      return undefined;
    });
    this.own(() => obj.disconnect(id));
  }
  later(ms, fn) {
    const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, Math.max(1, ms), () => {
      this.cleanups.delete(remove);
      if (this.active) try {
        fn();
      } catch (e) {
        console.error(e);
      }
      return GLib.SOURCE_REMOVE;
    });
    const remove = () => GLib.Source.remove(id);
    this.own(remove);
    return remove;
  }
  close() {
    this.active = false;
    this.cancel.cancel();
    for (const fn of [...this.cleanups].reverse()) try {
      fn();
    } catch (e) {
      console.error(e);
    }
    this.cleanups.clear();
  }
}
export async function worker(ctx, scope, script, ...args) {
  const process = Gio.Subprocess.new(['/usr/bin/python3', ctx.path + '/helpers/' + script, ...args], Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
  const stop = scope.own(() => process.force_exit());
  try {
    const [, stdout] = await new Promise((resolve, reject) => process.communicate_utf8_async(null, scope.cancel, (p, res) => {
      try {
        resolve(p.communicate_utf8_finish(res));
      } catch (e) {
        reject(e);
      }
    }));
    if (!process.get_successful()) throw Error('Provider unavailable');
    return JSON.parse(stdout);
  } finally {
    scope.cleanups.delete(stop);
  }
}
