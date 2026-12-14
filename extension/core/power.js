// Unknown readings retain the manual profile. Never infer a flat battery from a missing value.
export function powerMode(onBattery, percent) {
  if (onBattery === false) return 'Performance';
  if (onBattery !== true || !Number.isFinite(percent) || percent < 0 || percent > 100) return null;
  if (percent >= 50) return 'Performance';
  if (percent >= 30) return 'Balanced';
  return percent >= 10 ? 'Eco' : 'Critical';
}

export class PowerPolicy {
  constructor(scope, apply, warn) {
    this.scope = scope;
    this.apply = apply;
    this.warn = warn;
  }

  update(mode) {
    if (!this.scope.active || this.mode === mode) return;
    this.mode = mode;
    if (this.cancel) {
      this.cancel();
      this.scope.cleanups.delete(this.cancel);
      this.cancel = null;
    }
    if (mode !== 'Critical') {
      this.apply(mode, false);
      return;
    }
    this.apply('Eco', false);
    this.cancel = this.scope.later(60000, () => {
      this.cancel = null;
      if (this.mode === 'Critical') this.apply('Eco', true);
    });
    this.warn();
  }
}
