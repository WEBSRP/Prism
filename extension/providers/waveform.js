import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
let recorder = null;
const listeners = new Set();
function stop() {
  const r = recorder;
  recorder = null;
  if (r) {
    r.cancel.cancel();
    r.proc.force_exit();
  }
}
function start() {
  if (recorder) return;
  const path = GLib.find_program_in_path('parec');
  if (!path) return;
  const proc = Gio.Subprocess.new([path, '--device=@DEFAULT_MONITOR@', '--raw', '--format=s16le', '--channels=1', '--rate=8000', '--latency-msec=100'], Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
  const r = recorder = {
    proc,
    cancel: new Gio.Cancellable()
  };
  const stream = proc.get_stdout_pipe();
  const read = () => stream.read_bytes_async(1600, GLib.PRIORITY_LOW, r.cancel, (s, res) => {
    if (recorder !== r) return;
    try {
      const bytes = s.read_bytes_finish(res).get_data();
      if (!bytes || bytes.length < 2) {
        stop();
        return;
      }
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
      const levels = Array(24).fill(0);
      for (let i = 0; i + 1 < bytes.length; i += 4) {
        const n = Math.floor(i * 24 / bytes.length);
        levels[n] = Math.max(levels[n], Math.abs(view.getInt16(i, true)) / 32768);
      }
      for (const fn of listeners) fn(levels);
      read();
    } catch {
      stop();
    }
  });
  read();
}
export function waveform() {
  const area = new St.DrawingArea({
    height: 24,
    x_expand: true
  });
  let values = [];
  const update = v => {
    values = v;
    area.queue_repaint();
  };
  area.connect('repaint', a => {
    const cr = a.get_context(),
      [w, h] = a.get_surface_size();
    cr.setSourceRGBA(.87, .77, .71, .7);
    values.forEach((v, i) => {
      const height = Math.max(2, Math.sqrt(v) * h);
      cr.rectangle(w * i / 24, (h - height) / 2, Math.max(1, w / 24 - 2), height);
    });
    cr.fill();
    cr.$dispose();
  });
  const detach = () => {
    listeners.delete(update);
    if (!listeners.size) stop();
  };
  area.connect('notify::mapped', () => {
    if (area.mapped) {
      listeners.add(update);
      try {
        start();
      } catch {
        detach();
      }
    } else detach();
  });
  area.connect('destroy', detach);
  return area;
}
