import Gio from 'gi://Gio';
import { Scope } from '../core/scope.js';

let restarting = false;
// Fixed user units only. The caller must obtain a fresh confirmation.
export async function restartAudio(scope, spawn = Gio.Subprocess.new) {
  if (restarting || !scope.active) throw Error('Restart unavailable');
  restarting = true;
  const job = new Scope();
  const stop = scope.own(() => job.close());
  try {
    const proc = spawn(['/usr/bin/systemctl', '--user', 'restart', 'pipewire.service',
      'pipewire-pulse.service', 'wireplumber.service'],
    Gio.SubprocessFlags.STDERR_SILENCE | Gio.SubprocessFlags.STDOUT_SILENCE);
    job.later(15000, () => job.close());
    await new Promise((resolve, reject) => proc.wait_check_async(job.cancel, (p, result) => {
      try {
        resolve(p.wait_check_finish(result));
      } catch (e) {
        if (job.cancel.is_cancelled()) p.force_exit();
        reject(e);
      }
    }));
  } finally {
    scope.cleanups.delete(stop);
    job.close();
    restarting = false;
  }
}

// Reuse the Shell's connection and rebind when headphones or the server change.
export function watchOutput(scope, mixer, update) {
  let stream;
  scope.own(() => stream?.close());
  const bind = () => {
    stream?.close();
    stream = new Scope();
    const sink = mixer.get_default_sink();
    if (!sink) {
      update(null);
      return;
    }
    const max = mixer.get_vol_max_norm();
    const sync = () => update({
      level: sink.volume / max,
      muted: sink.is_muted,
      mute: () => sink.change_is_muted(!sink.is_muted),
      adjust(value) {
        sink.volume = Math.round(max * Math.max(0, Math.min(1, value)));
        sink.push_volume();
        if (sink.is_muted !== (sink.volume === 0)) sink.change_is_muted(sink.volume === 0);
      }
    });
    stream.on(sink, 'notify::volume', sync);
    stream.on(sink, 'notify::is-muted', sync);
    sync();
  };
  scope.on(mixer, 'default-sink-changed', bind);
  scope.on(mixer, 'state-changed', bind);
  bind();
}
