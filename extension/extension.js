import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import { Engine } from './core/engine.js';
export default class Prism extends Extension {
  enable() {
    this.engine = new Engine(this);
    try {
      this.engine.mount();
    } catch (e) {
      this.disable();
      throw e;
    }
  }
  disable() {
    this.engine?.destroy();
    this.engine = null;
  }
}
