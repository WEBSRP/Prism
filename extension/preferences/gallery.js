import { scoreSources } from './scoreSources.js';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { catalog, defaults, dict, migrateMusicBars, mutate, parseLayout, profiles, readLayout, record, store, themes } from '../core/model.js';
import { action, choice, group, spin, toggle } from './controls.js';
import { preview } from './preview.js';
import { exportBackup, decodeBackup } from '../core/backup.js';
import { History } from '../core/history.js';
import { edit } from './editor.js';
function files(win, s, save, history, complete = false) {
  const title = complete ? 'configuration' : 'layout';
  const dialog = new Gtk.FileDialog({
    title: (save ? 'Export Prism ' : 'Import Prism ') + title,
    initial_name: save ? 'prism-' + title + '.json' : ''
  });
  const note = title => win.add_toast(new Adw.Toast({
    title
  }));
  dialog[save ? 'save' : 'open'](win, null, (d, res) => {
    try {
      const file = d[save ? 'save_finish' : 'open_finish'](res);
      if (save) {
        file.replace_contents(JSON.stringify(complete ? exportBackup(s) : readLayout(s)), null, false, Gio.FileCreateFlags.PRIVATE, null);
        note('Exported ' + title);
      } else {
        if (!file.is_native()) throw Error('Select a local file');
        const limit = complete ? 1800000 : 262144;
        const stream = file.read(null);
        let bytes;
        try {
          bytes = stream.read_bytes(limit + 1, null);
        } finally {
          stream.close(null);
        }
        if (bytes.get_size() > limit) throw Error('File exceeds size limit');
        const raw = new TextDecoder().decode(bytes.get_data());
        if (complete) {
          const b = decodeBackup(raw, () => GLib.uuid_string_random());
          const batch = new Gio.Settings({
            settings_schema: s.settings_schema
          });
          batch.delay();
          for (const key of ['theme', 'profile']) batch.set_string(key, b[key]);
          if (typeof b.automaticPower === 'boolean') batch.set_boolean('automatic-power', b.automaticPower);
          for (const key of ['grid', 'margin']) batch.set_int(key, b[key]);
          batch.set_string('content', JSON.stringify(b.data));
          batch.set_string('presets', JSON.stringify(b.presets));
          batch.set_string('targets', '{}');
          batch.set_string('layout', JSON.stringify(b.layout));
          batch.apply();
          note('Configuration restored');
          return;
        }
        const layout = parseLayout(raw);
        // Fresh IDs keep old local grants and stored data isolated from imports.
        for (const item of layout.items) item.id = GLib.uuid_string_random();
        history.write(() => s.set_string('layout', JSON.stringify(layout)));
        note('Layout imported');
      }
    } catch (e) {
      if (!e.matches?.(Gtk.DialogError, Gtk.DialogError.DISMISSED)) note(e.message);
    }
  });
}
export function fillGallery(win, s, extensionPath, setupStatus) {
  migrateMusicBars(s);
  win.title = 'Prism';
  win.set_default_size(720, 760);
  win.search_enabled = true;
  const page = (title, icon) => {
    const p = new Adw.PreferencesPage({
      title,
      icon_name: icon
    });
    win.add(p);
    return p;
  };
  const gallery = page('Gallery', 'view-grid-symbolic'),
    desktop = page('Desktop', 'video-display-symbolic'),
    settings = page('Settings', 'preferences-system-symbolic');
  if (setupStatus) setupStatus(gallery);
  const history = new History(s);
  const change = fn => history.write(() => mutate(s, fn));
  const toast = (title, priority = Adw.ToastPriority.NORMAL) => win.add_toast(new Adw.Toast({
    title, priority
  }));
  const add = (kind, original = null) => {
    let id;
    change(items => {
      if (!original && items.some(item => item.kind === kind)) {
        toast(catalog[kind][0] + ' widget already exists', Adw.ToastPriority.HIGH);
        return false;
      }
      if (items.length >= 64) {
        toast('Layout is full');
        return false;
      }
      id = GLib.uuid_string_random();
      const item = original ? {
        ...original,
        id
      } : record(kind, id);
      // Choose an unused grid location; Shell clamps geometry to the work area.
      let slot = 0;
      while (slot < 64 && items.some(i => i.x === slot % 3 * 320 && i.y === Math.floor(slot / 3) * 272)) slot++;
      item.x = slot % 3 * 320;
      item.y = Math.floor(slot / 3) * 272;
      items.push(item);
    });
    if (!id) return;
    if (original) store(s, 'content', id, dict(s, 'content')[original.id] || {});
    toast(catalog[kind][0] + ' added');
    return id;
  };
  const previews = [];
  for (const [kind, [name, category, description]] of Object.entries(catalog)) {
    const g = group(gallery, name, description),
      p = preview(kind, {}, s.get_string('theme'));
    g.add(p.widget);
    previews.push(p);
    action(g, 'Add ' + name, () => add(kind), category, 'list-add-symbolic');
  }
  const installed = group(desktop, 'Installed widgets');
  let rows = [];
  const refresh = () => {
    rows.forEach(r => installed.remove(r));
    rows = [];
    for (const i of readLayout(s).items) {
      const row = new Adw.ActionRow({
        title: catalog[i.kind][0],
        subtitle: i.w + ' × ' + i.h + '   ·   ' + (i.style.theme || 'Global theme'),
        activatable: true
      });
      row.add_prefix(new Gtk.Image({
        icon_name: catalog[i.kind][3]
      }));
      for (const [icon, tip, fn] of [['edit-copy-symbolic', 'Duplicate', () => add(i.kind, i)], ['user-trash-symbolic', 'Remove', () => change(items => items.splice(items.findIndex(v => v.id === i.id), 1))]]) {
        const b = new Gtk.Button({
          icon_name: icon,
          tooltip_text: tip,
          valign: Gtk.Align.CENTER
        });
        b.add_css_class('flat');
        b.connect('clicked', fn);
        row.add_suffix(b);
      }
      row.connect('activated', () => edit(win, s, i.id, extensionPath));
      installed.add(row);
      rows.push(row);
    }
  };
  refresh();
  const themeChanged = s.connect('changed::theme', () => previews.forEach(p => p.apply({}, s.get_string('theme'))));
  const changed = s.connect('changed::layout', refresh);
  const layout = group(desktop, 'Layout');
  toggle(layout, 'Edit layout', s.get_boolean('edit'), v => s.set_boolean('edit', v));
  toggle(layout, 'Lock desktop positions', s.get_boolean('locked'), v => s.set_boolean('locked', v));
  toggle(layout, 'Swap unlocked widgets on collision', s.get_boolean('swap'), v => s.set_boolean('swap', v));
  spin(layout, 'Snap grid (0 for free placement)', s.get_int('grid'), 0, 128, v => s.set_int('grid', v));
  spin(layout, 'Desktop margin', s.get_int('margin'), 0, 96, v => s.set_int('margin', v));
  action(layout, 'Undo gallery layout change', () => {
    if (!history.apply(false)) toast('No gallery change to undo');
  });
  action(layout, 'Redo gallery layout change', () => {
    if (!history.apply(true)) toast('No gallery change to redo');
  });
  action(layout, 'Export layout', () => files(win, s, true, history));
  action(layout, 'Import layout', () => files(win, s, false, history), 'Replaces the arrangement. Integrations and private content use fresh instance IDs.');
  action(layout, 'Restore starter layout', () => history.write(() => s.set_string('layout', JSON.stringify(defaults()))));
  const backups = group(desktop, 'Portable configuration', 'Includes local notes, tasks, events, quotes, layout and appearances. Keep exported files private.');
  action(backups, 'Export configuration', () => files(win, s, true, history, true));
  action(backups, 'Restore configuration', () => files(win, s, false, history, true), 'Replaces local content and layout. Reconnect monitoring targets after restoring.');
  const visual = group(settings, 'Appearance and power');
  choice(visual, 'Global theme', themes, s.get_string('theme'), v => s.set_string('theme', v));
  toggle(visual, 'Tint vibrant gradients from local wallpaper', s.get_boolean('wallpaper-tint'), v => s.set_boolean('wallpaper-tint', v));
  const bars = toggle(visual, 'Music visualizer', s.get_boolean('music-bars'), v => s.set_boolean('music-bars', v));
  bars.subtitle = 'Preset animation during playback in Performance mode. No microphone or audio capture.';
  const power = group(settings, 'Running mode',
    'Performance when plugged in or at 50% and above. Balanced at 30–49% and Eco below 30%. Below 10%, widgets and monitoring pause after one minute until power returns or charge recovers.');
  const automatic = toggle(power, 'Automatic power switching', s.get_boolean('automatic-power'),
    v => s.set_boolean('automatic-power', v));
  const manual = choice(power, 'Manual profile', profiles, s.get_string('profile'), v => s.set_string('profile', v));
  automatic.bind_property('active', manual, 'sensitive', GObject.BindingFlags.INVERT_BOOLEAN | GObject.BindingFlags.SYNC_CREATE);
  const privacy = group(settings, 'Clipboard privacy',
    'Only future copies are collected. History stays in memory while the widget is installed and enabled. Turning off history clears it. Automatic detection can miss secrets. Confidential items require the Prism root authentication policy.');
  toggle(privacy, 'Enable clipboard history', s.get_boolean('clipboard-enabled'), v => s.set_boolean('clipboard-enabled', v));
  toggle(privacy, 'Mask all copies', s.get_boolean('clipboard-mask-all'), v => s.set_boolean('clipboard-mask-all', v));
  const integrations = group(settings, 'Integrations');
  toggle(integrations, 'Download HTTPS album artwork', s.get_boolean('remote-art'), v => s.set_boolean('remote-art', v));
  toggle(integrations, 'Notify for due tasks and completed agent turns', s.get_boolean('notifications'), v => s.set_boolean('notifications', v));
  toggle(integrations, 'Read local agent hook activity', s.get_boolean('agents-enabled'), v => s.set_boolean('agents-enabled', v));
  const scores = toggle(integrations, 'Allow Match Score downloads', s.get_boolean('scores-enabled'),
    v => s.set_boolean('scores-enabled', v));
  scores.subtitle = 'Fetch scores and team logos from your selected providers';
  action(integrations, 'Match Score sources', () => scoreSources(win, s, extensionPath),
    'Choose providers and manage CricketData and API-Football keys', 'dialog-password-symbolic');
  const scoresChanged = s.connect('changed::scores-enabled', () => scores.active = s.get_boolean('scores-enabled'));
  win.connect('close-request', () => {
    s.disconnect(scoresChanged);
    s.disconnect(changed);
    s.disconnect(themeChanged);
    return false;
  });
  const selected = s.get_string('selection');
  if (selected) {
    s.reset('selection');
    win.visible_page = desktop;
    edit(win, s, selected, extensionPath);
  }
}
