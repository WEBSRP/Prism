import { Slider } from 'resource:///org/gnome/shell/ui/slider.js';
import { Scope } from '../core/scope.js';
import { box, button, label } from '../core/ui.js';
import { restartAudio, watchOutput } from '../providers/audio.js';

async function volume(row, life) {
  const value = label('Connecting…', 'prism-meta');
  row.add_child(value);
  try {
    const { getMixerControl } = await import('resource:///org/gnome/shell/ui/status/volume.js');
    if (!life.active) return;
    let output, syncing = false;
    const slider = new Slider(0);
    slider.accessible_name = 'Speaker volume';
    const mute = button('Mute', () => output?.mute(), 'audio-volume-high-symbolic');
    row.insert_child_at_index(mute, 0);
    row.insert_child_at_index(slider, 1);
    slider.connect('notify::value', () => {
      if (!syncing) output?.adjust(slider.value);
    });
    watchOutput(life, getMixerControl(), state => {
      output = state;
      slider.visible = mute.visible = !!state;
      if (!state) {
        value.text = 'No output device';
        return;
      }
      syncing = true;
      slider.value = Math.min(1, state.level);
      syncing = false;
      mute.accessible_name = state.muted ? 'Unmute' : 'Mute';
      mute.get_child().icon_name = state.muted ? 'audio-volume-muted-symbolic' : 'audio-volume-high-symbolic';
      value.text = state.muted ? 'Muted' : Math.round(state.level * 100) + '%';
    });
  } catch {
    if (life.active) value.text = 'Audio control unavailable';
  }
}

export function speakers(card, body) {
  const life = new Scope();
  body.connect('destroy', () => life.close());
  const row = box();
  body.add_child(row);
  volume(row, life);
  const actions = box(true);
  body.add_child(actions);
  function idle() {
    actions.destroy_all_children();
    if (card.restarting) actions.add_child(label('Restarting audio…', 'prism-meta'));
    else actions.add_child(button('Restart audio services', confirm));
  }
  async function restart() {
    if (card.restarting || !life.active) return;
    const scope = card.scope;
    card.restarting = true;
    idle();
    try {
      await restartAudio(scope);
      if (scope.active) card.message('Audio services restarted');
    } catch {
      if (scope.active) card.message('Audio restart failed or timed out');
    } finally {
      card.restarting = false;
      if (scope.active) card.draw();
    }
  }
  function confirm() {
    actions.destroy_all_children();
    actions.add_child(label('Restart audio? Calls and playback will be interrupted.', 'prism-meta', true));
    const choices = box();
    choices.add_child(button('Cancel', idle));
    choices.add_child(button('Restart', restart));
    actions.add_child(choices);
  }
  idle();
}
