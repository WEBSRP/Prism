// Desktop services supplied by a running Shell in production.
export const panel = {
  statusArea: {
    dateMenu: {
      _eventSource: null
    }
  }
};
export function notify(_title, message) {
  print(message);
}
export function hostSignalSource(properties = {}) {
  const connections = new Map();
  let next = 0;
  return Object.assign(properties, {
    connect(name, cb) {
      connections.set(++next, [name, cb]);
      return next;
    },
    disconnect(id) {
      connections.delete(id);
    },
    emit(name, ...args) {
      for (const [signal, cb] of connections.values()) if (name === signal) cb(this, ...args);
    }
  });
}
export const sessionMode = hostSignalSource({
  hasWindows: true,
  isLocked: false
});
export const overview = hostSignalSource({
  visible: false
});
export const layoutManager = hostSignalSource({
  monitors: [{
    index: 0,
    x: 0,
    y: 0,
    inFullscreen: false
  }],
  primaryIndex: 0,
  width: 1280,
  height: 720,
  getWorkAreaForMonitor() {
    return {
      x: 0,
      y: 0,
      width: this.width,
      height: this.height
    };
  }
});
