'use strict';
// Loads the panel's core scripts into Node (they attach to globalThis.AT).
const path = require('path');

const ROOT = path.join(__dirname, '..', 'extension');
const CORE = ['js/core/util.js', 'js/core/bezier.js', 'js/core/model.js', 'js/core/tools.js', 'js/core/clipboard.js', 'js/core/buffer.js'];

function loadCore() {
  for (const f of CORE) {
    try {
      require(path.join(ROOT, f));
    } catch (e) {
      if (e.code !== 'MODULE_NOT_FOUND') throw e;
    }
  }
  return globalThis.AT;
}

/** Build a host-format OneD key. */
function hk(t, v, opts) {
  const o = opts || {};
  const dims = Array.isArray(v) ? v.length : 1;
  const ed = o.easeDims || (Array.isArray(v) ? dims : 1);
  const mk = (s, i) => {
    const a = [];
    for (let e = 0; e < ed; e++) a.push([s, i]);
    return a;
  };
  return {
    t,
    v,
    ii: o.ii || 'B',
    oi: o.oi || 'B',
    ie: o.ie || mk(o.s || 0, o.inf || 33.333),
    oe: o.oe || mk(o.s || 0, o.inf || 33.333),
    tc: o.tc !== undefined ? o.tc : true,
    ta: false,
    sp: o.sp || null,
  };
}

function oneDProp(keys, extra) {
  const AT = globalThis.AT;
  return new AT.Model.Prop(
    Object.assign({ id: 'c1/L1/1.2', name: 'Rotation', type: 'OneD', dims: 1, easeDims: 1, val: [0], keys }, extra || {})
  );
}

function sampleCurve(prop, dim, t0, t1, n) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = t0 + ((t1 - t0) * i) / n;
    out.push(prop.value(t, dim));
  }
  return out;
}

module.exports = { loadCore, hk, oneDProp, sampleCurve, ROOT };
