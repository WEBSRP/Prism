import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import { fillGallery } from './preferences/gallery.js';

export default class Preferences extends ExtensionPreferences {
  fillPreferencesWindow(window) {
    fillGallery(window, this.getSettings(), this.path);
  }
}
