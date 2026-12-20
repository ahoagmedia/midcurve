/*
 * Midcurve — buffer curves. Every curve keeps copies of how it looked before edits (made in the panel,
 * or detected as external edits in AE). Any copy can be displayed behind the live curve, swapped back
 * in, or used by the Blend to Buffer / Offset tools.
 */
(function (AT) {
  'use strict';

  const M = AT.Model;

  function signature(keys) {
    return keys
      .map((k) => [k.t.toFixed(6), k.v.map((x) => x.toFixed(5)).join(','), k.ii, k.oi,
        k.ie.map((e) => e.s.toFixed(4) + '/' + e.i.toFixed(3)).join(','),
        k.oe.map((e) => e.s.toFixed(4) + '/' + e.i.toFixed(3)).join(',')].join('|'))
      .join(';');
  }

  class BufferStore {
    constructor(max) {
      this.max = max || 8;
      this.map = new Map(); // propId -> [{keys, label, time, sig}]
      this.cursor = new Map(); // propId -> index into list (default newest)
    }

    push(prop, label) {
      const list = this.map.get(prop.id) || [];
      const keys = prop.keys.map(M.cloneKey);
      const sig = signature(keys);
      if (list.length && list[list.length - 1].sig === sig) return false;
      list.push({ keys, label: label || 'Edit', time: Date.now(), sig });
      while (list.length > this.max) list.shift();
      this.map.set(prop.id, list);
      this.cursor.delete(prop.id);
      return true;
    }

    list(propId) {
      return this.map.get(propId) || [];
    }

    index(propId) {
      const list = this.list(propId);
      if (!list.length) return -1;
      const c = this.cursor.get(propId);
      return c === undefined ? list.length - 1 : Math.min(c, list.length - 1);
    }

    step(propId, delta) {
      const list = this.list(propId);
      if (!list.length) return -1;
      const i = Math.max(0, Math.min(list.length - 1, this.index(propId) + delta));
      this.cursor.set(propId, i);
      return i;
    }

    entry(propId) {
      const i = this.index(propId);
      return i < 0 ? null : this.list(propId)[i];
    }

    /** The active buffer as an evaluable Prop (shares metadata with `prop`). */
    get(prop) {
      const e = this.entry(prop.id);
      return e ? prop.withKeys(e.keys) : null;
    }

    /** Swap: returns the buffer keys to apply and stores the current keys in their place. */
    swap(prop) {
      const i = this.index(prop.id);
      if (i < 0) return null;
      const list = this.list(prop.id);
      const e = list[i];
      const keys = e.keys.map(M.cloneKey);
      list[i] = { keys: prop.keys.map(M.cloneKey), label: 'Swapped', time: Date.now(), sig: signature(prop.keys) };
      return keys;
    }

    clear(propId) {
      if (propId) {
        this.map.delete(propId);
        this.cursor.delete(propId);
      } else {
        this.map.clear();
        this.cursor.clear();
      }
    }
  }

  AT.BufferStore = BufferStore;
  AT.bufferSignature = signature;
})((globalThis.AT = globalThis.AT || {}));
