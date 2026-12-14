import { parseLayout } from './model.js';

// Layout history is process-local. Rebase when another preferences or Shell writer edits it.
export class History {
  constructor(s) {
    this.s = s;
    this.expected = s.get_string('layout');
    this.past = [];
    this.future = [];
  }
  check() {
    const now = this.s.get_string('layout');
    if (now !== this.expected) {
      this.past = [];
      this.future = [];
      this.expected = now;
    }
  }
  write(fn) {
    this.check();
    const before = this.expected;
    fn();
    this.expected = this.s.get_string('layout');
    if (this.expected === before) return;
    this.past.push(before);
    this.future = [];
    while (this.past.length > 32 || this.past.reduce((sum, v) => sum + v.length, 0) > 524288) this.past.shift();
  }
  apply(redo) {
    this.check();
    const source = redo ? this.future : this.past;
    if (!source.length) return false;
    const next = source.pop();
    parseLayout(next);
    (redo ? this.past : this.future).push(this.expected);
    this.expected = next;
    this.s.set_string('layout', next);
    return true;
  }
}
