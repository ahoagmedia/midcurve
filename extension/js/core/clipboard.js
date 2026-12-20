/*
 * Midcurve — easing clipboard. Copies eases from a whole curve, from keys, or from a single handle,
 * and pastes them anywhere. In "relative" mode speeds are stored relative to the segment's average
 * speed, so an ease copied from a 0→100 move pastes correctly onto a 50→20 move.
 */
(function (AT) {
  'use strict';

  const M = AT.Model;
  const C = {};

  function sideAvg(prop, i, dim, side) {
    if (side === 'out') return i < prop.keys.length - 1 ? prop.avgSpeed(i, dim) : 0;
    return i > 0 ? prop.avgSpeed(i - 1, dim) : 0;
  }

  function capture(prop, i, dim, side) {
    const k = prop.keys[i];
    const e = (side === 'out' ? k.oe : k.ie)[prop.ei(dim)];
    const avg = sideAvg(prop, i, dim, side);
    return {
      s: e.s,
      i: e.i,
      rel: Math.abs(avg) > 1e-9 ? e.s / avg : null,
      interp: side === 'out' ? k.oi : k.ii,
    };
  }

  function captureKey(prop, i, dim) {
    const k = prop.keys[i];
    return { tc: k.tc, ie: capture(prop, i, dim, 'in'), oe: capture(prop, i, dim, 'out') };
  }

  /**
   * src: { handle: {prop, dim, i, side} } | { keys: {prop, dim, idx:[...]} } | { curve: {prop, dim} }
   */
  C.copy = (src) => {
    if (src.handle) {
      const h = src.handle;
      return { kind: 'handle', side: h.side, ease: capture(h.prop, h.i, h.dim, h.side), from: h.prop.name };
    }
    if (src.keys && src.keys.idx.length) {
      const s = src.keys;
      return { kind: 'keys', list: s.idx.map((i) => captureKey(s.prop, i, s.dim)), from: s.prop.name };
    }
    if (src.curve && src.curve.prop.keys.length) {
      const c = src.curve;
      return { kind: 'curve', list: c.prop.keys.map((k, i) => captureKey(c.prop, i, c.dim)), from: c.prop.name };
    }
    return null;
  };

  function applySide(prop, i, dim, side, ce, relative) {
    const k = prop.keys[i];
    if (side === 'out' && i >= prop.keys.length - 1) return false;
    if (side === 'in' && i <= 0) return false;
    const e = prop.ei(dim);
    const ease = (side === 'out' ? k.oe : k.ie)[e];
    const avg = sideAvg(prop, i, dim, side);
    let s = ce.s;
    if (relative && ce.rel !== null && Math.abs(avg) > 1e-9) s = ce.rel * avg;
    else if (relative && ce.rel === null) s = Math.abs(avg) > 1e-9 && Math.abs(ce.s) > 1e-9 ? ce.s : 0;
    ease.s = prop.shared ? Math.abs(s) : s;
    ease.i = M.clampInf(ce.i);
    if (side === 'out') k.oi = ce.interp;
    else k.ii = ce.interp;
    k.ta = false;
    return true;
  }

  function fixContinuity(prop, i) {
    const k = prop.keys[i];
    if (!k.tc) return;
    const same = k.ie.every((e, j) => Math.abs(e.s - k.oe[j].s) < 1e-6 * (1 + Math.abs(e.s)));
    if (!same || k.ii !== 'B' || k.oi !== 'B') k.tc = false;
  }

  /**
   * targets: { handles: [{prop, dim, i, side}], keys: [{prop, dim, idx:[...]}], curves: [{prop, dim}] }
   * opts: { relative: bool, sides: 'auto'|'in'|'out'|'both' }
   * Returns the set of props that changed.
   */
  C.paste = (clip, targets, opts) => {
    const o = opts || {};
    const rel = o.relative !== false;
    const changed = new Set();
    if (!clip) return changed;
    if (clip.kind === 'handle') {
      if (targets.handles && targets.handles.length) {
        targets.handles.forEach((h) => {
          if (applySide(h.prop, h.i, h.dim, h.side, clip.ease, rel)) {
            fixContinuity(h.prop, h.i);
            changed.add(h.prop);
          }
        });
      } else {
        const sides = o.sides === 'both' ? ['in', 'out'] : [o.sides && o.sides !== 'auto' ? o.sides : clip.side];
        (targets.keys || []).forEach((t) =>
          t.idx.forEach((i) =>
            sides.forEach((side) => {
              if (applySide(t.prop, i, t.dim, side, clip.ease, rel)) {
                fixContinuity(t.prop, i);
                changed.add(t.prop);
              }
            })
          )
        );
      }
    } else {
      const list = clip.list;
      const apply = (prop, dim, i, ck) => {
        applySide(prop, i, dim, 'in', ck.ie, rel);
        applySide(prop, i, dim, 'out', ck.oe, rel);
        prop.keys[i].tc = ck.tc;
        fixContinuity(prop, i);
        changed.add(prop);
      };
      const keyTargets = targets.keys && targets.keys.length ? targets.keys : (targets.curves || []).map((c) => ({ prop: c.prop, dim: c.dim, idx: c.prop.keys.map((k, i) => i) }));
      keyTargets.forEach((t) => t.idx.forEach((i, j) => apply(t.prop, t.dim, i, list.length === 1 ? list[0] : list[j % list.length])));
    }
    changed.forEach((p) => p.touch());
    return changed;
  };

  C.describe = (clip) => {
    if (!clip) return 'Clipboard empty';
    if (clip.kind === 'handle') return `${clip.side === 'out' ? 'Out' : 'In'} handle · ${clip.from}`;
    return `${clip.list.length} key ease${clip.list.length === 1 ? '' : 's'} (${clip.kind}) · ${clip.from}`;
  };

  AT.EaseClipboard = C;
})((globalThis.AT = globalThis.AT || {}));
