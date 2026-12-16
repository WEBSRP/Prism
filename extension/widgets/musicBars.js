import Clutter from 'gi://Clutter';
import St from 'gi://St';
import { rgba } from '../core/theme.js';

// A fixed pattern, independent of any audio device or stream.
const peaks = [5, 9, 15, 8, 13, 20, 12, 16, 22, 14, 9, 18, 13, 8, 14, 9, 5];
const periods = [540, 390, 680, 470, 610];

// Resolve the colors once. Only the bar scale changes during playback.
function spectrum(colors, intensity) {
  return colors.map(hex => 'background-color:' + hex + ';border-radius:2px;' +
    'box-shadow:0 0 6px 0 ' + rgba(hex, intensity) + ';');
}

const neon = spectrum([
  '#4affbc', '#38ffcf', '#27fbee', '#25efff', '#32dbff', '#49c4ff',
  '#61aaff', '#838eff', '#a77dff', '#c375ff', '#db6eff', '#f564ff',
  '#ff5ee7', '#ff5bcc', '#ff5aaf', '#ff6696', '#ff7e82'
], .72);
const ink = spectrum([
  '#009863', '#009d82', '#009f9e', '#009db5', '#0096cf', '#0080ef',
  '#326aff', '#5e51ff', '#813aff', '#9a30fa', '#b31eea', '#c914dc',
  '#dc0eb8', '#e60898', '#ed0879', '#f11962', '#ec354e'
], .34);

export function musicBars(background, animate, playing) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(background.slice(i, i + 2), 16));
  const styles = .299 * r + .587 * g + .114 * b > 150 ? ink : neon;
  const row = new St.BoxLayout({
    style_class: 'prism-music-bars',
    x_align: Clutter.ActorAlign.CENTER,
    height: 22,
    opacity: playing ? 255 : 135
  });
  for (const [i, height] of peaks.entries()) {
    const bar = new St.Widget({
      y_align: Clutter.ActorAlign.CENTER,
      width: 4, height,
      style: styles[i]
    });
    bar.set_pivot_point(.5, .5);
    row.add_child(bar);
  }
  // Scale existing rounded actors. No frame callbacks, sampling or layout changes.
  if (playing && animate) row.connect('notify::mapped', () => {
    for (const [i, bar] of row.get_children().entries()) {
      if (!row.mapped) {
        bar.remove_transition('pulse');
        continue;
      }
      const pulse = new Clutter.PropertyTransition({
        property_name: 'scale-y',
        duration: periods[i % periods.length],
        progress_mode: Clutter.AnimationMode.EASE_IN_OUT_SINE,
        auto_reverse: true,
        repeat_count: -1
      });
      // GJS infers the interval type from its first value. Fractional
      // endpoints keep both directions continuous instead of rounding to zero.
      const low = Math.max(.34, 3 / peaks[i]);
      pulse.set_from(i % 2 ? low : .98);
      pulse.set_to(i % 2 ? .98 : low);
      bar.add_transition('pulse', pulse);
    }
  });
  return row;
}
