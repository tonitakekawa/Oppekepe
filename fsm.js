// Pure FSM data model — no Three.js dependency

let _uid = 0;
function uid(prefix) { return `${prefix}${Date.now()}_${_uid++}`; }

class FSM {
  constructor() {
    this.states = new Map();
    this.transitions = new Map();
    this.currentStateIds = new Set();
    this.initialStateIds = [];
    this._listeners = {};
  }

  on(event, cb) {
    (this._listeners[event] = this._listeners[event] || []).push(cb);
    return () => this.off(event, cb);
  }

  off(event, cb) {
    if (this._listeners[event]) {
      this._listeners[event] = this._listeners[event].filter(f => f !== cb);
    }
  }

  emit(event, data) {
    (this._listeners[event] || []).forEach(f => f(data));
  }

  addState(name, position = { x: 0, y: 0, z: 0 }) {
    const id = uid('s');
    const state = { id, name, actions: [], position: { ...position } };
    this.states.set(id, state);
    if (!this.initialStateIds.length) this.initialStateIds = [id];
    this.emit('stateAdded', state);
    return id;
  }

  removeState(id) {
    if (!this.states.has(id)) return;
    this.states.delete(id);
    this.initialStateIds = this.initialStateIds.filter(sid => sid !== id);
    if (!this.initialStateIds.length && this.states.size > 0) {
      this.initialStateIds = [this.states.keys().next().value];
    }
    const prevActive = [...this.currentStateIds];
    this.currentStateIds.delete(id);
    const toRemove = [];
    for (const t of this.transitions.values()) {
      if (t.fromId === id || t.toId === id) toRemove.push(t.id);
    }
    toRemove.forEach(tid => this.removeTransition(tid));
    this.emit('stateRemoved', { id });
    this.emit('initialStatesChanged', { ids: [...this.initialStateIds] });
    if (prevActive.length !== this.currentStateIds.size) {
      this.emit('activeStatesChanged', { prevIds: prevActive, nextIds: [...this.currentStateIds] });
    }
  }

  renameState(id, name) {
    const s = this.states.get(id);
    if (!s) return;
    s.name = name;
    this.emit('stateRenamed', { id, name });
  }

  moveState(id, position) {
    const s = this.states.get(id);
    if (!s) return;
    s.position = { ...position };
    this.emit('statePositionChanged', { id, position: s.position });
  }

  setStateActions(id, actions) {
    const s = this.states.get(id);
    if (!s) return;
    s.actions = [...actions];
    this.emit('stateActionChanged', { id, actions: s.actions });
  }

  setInitialState(id) {
    if (!this.states.has(id)) return;
    if (!this.initialStateIds.includes(id)) this.initialStateIds.push(id);
    this.emit('initialStatesChanged', { ids: [...this.initialStateIds] });
  }

  toggleInitialState(id) {
    if (!this.states.has(id)) return;
    if (this.initialStateIds.includes(id)) {
      this.initialStateIds = this.initialStateIds.filter(sid => sid !== id);
    } else {
      this.initialStateIds.push(id);
    }
    this.emit('initialStatesChanged', { ids: [...this.initialStateIds] });
  }

  addTransition(fromId, toId, trigger) {
    if (!this.states.has(fromId) || !this.states.has(toId)) return null;
    const id = uid('t');
    const transition = { id, fromId, toId, trigger };
    this.transitions.set(id, transition);
    this.emit('transitionAdded', transition);
    return id;
  }

  removeTransition(id) {
    if (!this.transitions.has(id)) return;
    this.transitions.delete(id);
    this.emit('transitionRemoved', { id });
  }

  renameTrigger(id, trigger) {
    const t = this.transitions.get(id);
    if (!t) return;
    t.trigger = trigger;
    this.emit('triggerRenamed', { id, trigger });
  }

  start() {
    const prevIds = [...this.currentStateIds];
    this.currentStateIds = new Set(this.initialStateIds.filter(id => this.states.has(id)));
    this.emit('activeStatesChanged', { prevIds, nextIds: [...this.currentStateIds] });
  }

  transitionToState(id) {
    if (!this.states.has(id)) return false;
    const prevIds = [...this.currentStateIds];
    this.currentStateIds = new Set([id]);
    this.emit('activeStatesChanged', { prevIds, nextIds: [...this.currentStateIds] });
    return true;
  }

  fire(trigger) {
    if (!this.currentStateIds.size) return false;
    let changed = false;
    const nextIds = new Set();
    for (const stateId of this.currentStateIds) {
      let transitioned = false;
      for (const t of this.transitions.values()) {
        if (t.fromId === stateId && t.trigger === trigger) {
          nextIds.add(t.toId);
          transitioned = true;
          changed = true;
        }
      }
      if (!transitioned) nextIds.add(stateId);
    }
    if (changed) {
      const prevIds = [...this.currentStateIds];
      this.currentStateIds = nextIds;
      this.emit('activeStatesChanged', { prevIds, nextIds: [...this.currentStateIds] });
      return true;
    }
    return false;
  }

  getActiveStateIds()   { return [...this.currentStateIds]; }
  getInitialStateIds()  { return [...this.initialStateIds]; }
  isStateActive(id)     { return this.currentStateIds.has(id); }
  isInitialState(id)    { return this.initialStateIds.includes(id); }
  getStateTransitions(stateId) { return [...this.transitions.values()].filter(t => t.fromId === stateId); }
  getAvailableTransitions() {
    if (!this.currentStateIds.size) return [];
    return [...this.transitions.values()].filter(t => this.currentStateIds.has(t.fromId));
  }

  reset() {
    const prevIds = [...this.currentStateIds];
    this.currentStateIds = new Set();
    this.emit('activeStatesChanged', { prevIds, nextIds: [] });
  }

  toJSON() {
    return JSON.stringify({
      states: [...this.states.values()],
      transitions: [...this.transitions.values()],
      initialStateIds: this.initialStateIds,
      activeStateIds: [...this.currentStateIds],
    });
  }

  fromJSON(json) {
    try {
      const data = JSON.parse(json);
      if (!Array.isArray(data.states) || !Array.isArray(data.transitions)) return false;
      const normalizedStates = data.states.map(s => ({
        ...s,
        actions: Array.isArray(s.actions) ? s.actions
          : (typeof s.action === 'string' && s.action.trim()
            ? [{ type: 'message', text: s.action.trim() }] : []),
      }));
      this.states = new Map(normalizedStates.map(s => [s.id, s]));
      this.transitions = new Map(data.transitions.map(t => [t.id, t]));
      this.initialStateIds = Array.isArray(data.initialStateIds)
        ? data.initialStateIds.filter(id => this.states.has(id))
        : (data.initialStateId && this.states.has(data.initialStateId) ? [data.initialStateId] : []);
      if (!this.initialStateIds.length && this.states.size > 0) {
        this.initialStateIds = [this.states.keys().next().value];
      }
      this.currentStateIds = new Set(
        Array.isArray(data.activeStateIds)
          ? data.activeStateIds.filter(id => this.states.has(id)) : [],
      );
      this.emit('fsmReplaced', {
        states: [...this.states.values()],
        transitions: [...this.transitions.values()],
        initialStateIds: [...this.initialStateIds],
        activeStateIds: [...this.currentStateIds],
      });
      return true;
    } catch (e) {
      console.error('FSM.fromJSON failed:', e);
      return false;
    }
  }
}
