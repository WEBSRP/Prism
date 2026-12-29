import Clutter from 'gi://Clutter';
import St from 'gi://St';

const count = 23;
const height = 22;
const taper = Array.from({length: count}, (_, i) => Math.sin(Math.PI * i / (count - 1)) ** .75);

function barColor(background) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(background.slice(i, i + 2), 16));
  return .299 * r + .587 * g + .114 * b > 150 ? '#37363c' : '#f3f1ed';
}

// A track always has the same shape at the same playback position, even
// after a seek or a card redraw. No audio stream or stored samples.
function trackPhase(track) {
  let seed = 0;
  for (const char of track) seed = (Math.imul(seed, 31) + char.charCodeAt(0)) >>> 0;
  return (seed % 10007) / 10007 * 2 * Math.PI;
}

export function musicBars(background, animate, playing, track, position) {
  const row = new St.BoxLayout({
    style_class: 'prism-music-bars',
    x_align: Clutter.ActorAlign.CENTER,
    height,
    opacity: playing ? 220 : 125
  });
  const phase = trackPhase(track);
  const speed = 1 + .17 * Math.sin(phase);
  const style = 'background-color:' + barColor(background) + ';border-radius:2px;';
  const bars = [];
  for (let i = 0; i < count; i++) {
    const bar = new St.Widget({
      y_align: Clutter.ActorAlign.CENTER,
      width: 3, height, style
    });
    bar.set_pivot_point(.5, .5);
    row.add_child(bar);
    bars.push(bar);
  }

  // Two travelling waves and a finer ripple share a tapered outline.
  // Only the vertical scale changes, keeping layout and controls still.
  function update(seconds) {
    const t = seconds * speed + phase;
    const swell = .86 + .14 * Math.sin(2.3 * t);
    for (let i = 0; i < count; i++) {
      const wave = .5 + .24 * Math.sin(i * .69 - t * 7.1) +
        .16 * Math.sin(i * 1.41 + t * 10.3 + phase) + .10 * Math.sin(i * 2.7 - t * 15.7);
      bars[i].scale_y = .14 + .86 * taper[i] * swell * wave;
    }
  }
  const moving = playing && animate;
  update(animate ? position() / 1e6 : 0);
  if (!moving) return row;

  // One frame clock for the entire row, capped at 30 updates per second.
  const timeline = new Clutter.Timeline({actor: row, duration: 60000, repeat_count: -1});
  let last = -Infinity;
  const frame = timeline.connect('new-frame', (_timeline, elapsed) => {
    if (elapsed >= last && elapsed - last < 33) return;
    last = elapsed;
    update(position() / 1e6);
  });
  row.connect('notify::mapped', () => {
    if (row.mapped) timeline.start();
    else timeline.stop();
  });
  row.connect('destroy', () => {
    timeline.stop();
    timeline.disconnect(frame);
  });
  return row;
}
