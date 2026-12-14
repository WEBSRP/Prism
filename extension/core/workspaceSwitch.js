import Clutter from 'gi://Clutter';

// GNOME 48 constructs one temporary MonitorGroup above the ordinary desktop
// per switching monitor. Its workspace backgrounds travel with the gesture.
export class WorkspaceSwitch {
  constructor(uiGroup, scope, sync) {
    this.monitors = new Map();
    if (!uiGroup) return;
    scope.on(uiGroup, 'child-added', (_parent, actor) => {
      if (!actor.has_style_class_name?.('workspace-animation')) return;
      const groups = actor._workspaceGroups;
      if (!Array.isArray(groups) || !groups.length || !Number.isInteger(actor.index) ||
          !groups.every(g => g.workspace && g._background instanceof Clutter.Actor)) return;

      const index = actor.index;
      if (this.monitors.has(index)) return;
      const state = {actor, visited: new Set(), clones: new Map()};
      this.monitors.set(index, state);
      // The controller may reuse this actor if the user reverses a swipe.
      // Keep both sides until destroy, including the final easing animation.
      state.destroyId = actor.connect('destroy', () => {
        if (this.monitors.get(index) !== state) return;
        this.monitors.delete(index);
        // Clutter disposes the mirrors along with their workspace backgrounds.
        if (scope.active) sync();
      });
      if (groups.length <= 2) {
        // Keyboard switches can start with the destination already active.
        for (const group of groups) state.visited.add(group);
        sync();
        return;
      }
      const enter = () => {
        const progress = actor.progress;
        const left = groups[Math.floor(progress)];
        const right = groups[Math.ceil(progress)];
        if ((!left || state.visited.has(left)) && (!right || state.visited.has(right))) return;
        if (left) state.visited.add(left);
        if (right) state.visited.add(right);
        sync();
      };
      state.progressId = actor.connect('notify::progress', enter);
      enter();
    });
    scope.own(() => {
      for (const state of this.monitors.values()) {
        if (state.progressId) state.actor.disconnect(state.progressId);
        state.actor.disconnect(state.destroyId);
      }
      this.clear();
      this.monitors.clear();
    });
  }

  clear() {
    for (const state of this.monitors.values()) {
      for (const clones of state.clones.values())
        for (const clone of clones.values()) clone.destroy();
      state.clones.clear();
    }
  }

  // Retain the same mirrors through restacks and monitor notifications.
  // All workspaces share the card's single visible-lifetime resource scope.
  mirror(card, area, monitor, obscured) {
    const state = this.monitors.get(area.index);
    if (!state || !monitor) return false;
    let visible = false;
    for (const group of state.visited) {
      const ws = group.workspace;
      if (card.item.workspace >= 0 && card.item.workspace !== ws.index()) continue;
      let clones = state.clones.get(group);
      if (obscured(ws, area, card.rect)) {
        clones?.get(card)?.destroy();
        clones?.delete(card);
        continue;
      }
      if (!clones) state.clones.set(group, clones = new Map());
      let clone = clones.get(card);
      if (!clone) {
        clone = new Clutter.Clone({source: card.actor, reactive: false});
        group._background.add_child(clone);
        clones.set(card, clone);
      }
      if (card.expanded) group._background.set_child_above_sibling(clone, null);
      clone.set_position(area.x + card.rect.x - monitor.x, area.y + card.rect.y - monitor.y);
      clone.set_size(card.rect.w, card.rect.h);
      visible = true;
    }
    return visible;
  }

  prune(cards) {
    for (const [index, state] of this.monitors) {
      for (const [group, clones] of state.clones) {
        for (const [card, clone] of clones) {
          const {item} = card;
          if (cards.get(item.id) === card && card.visible && card.area?.index === index &&
              (item.workspace < 0 || item.workspace === group.workspace.index())) continue;
          clone.destroy();
          clones.delete(card);
        }
      }
    }
  }
}
