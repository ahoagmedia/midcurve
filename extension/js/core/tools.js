/*
 * Midcurve — animation tools (the "Animation Toolbar").
 *
 * Every tool is a pure function over the curve model. The app builds a context:
 *
 *   ctx = {
 *     items:  [{ prop, dim, sel: Set<uid> }]  one per channel (prop dimension) being edited
 *     props:  [Prop]                           unique props of items
 *     orig:   Map<propId, Prop>                untouched copies, for evaluating the original curve
 *     buffer: (prop) => Prop | null            the prop's buffer curve (pre-edit snapshot)
 *     time, fps, frameDur, snap, seed, active (Map<chanId, uid>)
 *     cache:  {}                               per-session scratch (slider drags reuse it)
 *   }
 *
 * Slider tools are re-applied from the original state on every slider tick with a value
 * s in [-1, 1] (Shift lets the UI overshoot to [-2, 2]). Command tools run once with options.
 * Tools may return { select: [uid...], message, hostOps: [...] }.
 */
(function (AT) {
  'use strict';

  const U = AT.U;
  const M = AT.Model;

  const T = {};
  const tools = {};
  T.tools = tools;

  // ------------------------------------------------------------------ helpers

  const snapT = (ctx, t) => (ctx.snap ? Math.round(t * ctx.fps) / ctx.fps : t);

  function selIndices(prop, sel) {
    const out = [];
    prop.keys.forEach((k, i) => sel.has(k.uid) && out.push(i));
    return out;
  }

  /** Union of selected uids for a prop across its channels. */
  function propSel(ctx, prop) {
    const s = new Set();
    ctx.items.forEach((it) => it.prop === prop && it.sel.forEach((u) => s.add(u)));
    return s;
  }

  function blocks(indices) {
    const out = [];
    let cur = null;
    indices.forEach((i) => {
      if (cur && i === cur[cur.length - 1] + 1) cur.push(i);
      else {
        cur = [i];
        out.push(cur);
      }
    });
    return out;
  }

  /** Nearest unselected neighbours [p, n] (p = -1 / n = len when none). */
  function neighbors(prop, i, sel) {
    let p = i - 1;
    while (p >= 0 && sel.has(prop.keys[p].uid)) p--;
    let n = i + 1;
    while (n < prop.keys.length && sel.has(prop.keys[n].uid)) n++;
    return [p, n];
  }

  function orig(ctx, prop) {
    return (ctx.orig && ctx.orig.get(prop.id)) || prop;
  }

  function chanRange(prop, dim) {
    let lo = Infinity;
    let hi = -Infinity;
    prop.keys.forEach((k) => {
      lo = Math.min(lo, k.v[dim]);
      hi = Math.max(hi, k.v[dim]);
    });
    const r = hi - lo;
    return r > 1e-9 ? r : Math.max(1, Math.abs(hi) * 0.1);
  }

  /**
   * Remap one key's value with f(t, v). In 'map' mode the handle end points are pushed through
   * f too, so tangents follow the transformation (blend-to-constant flattens, scaling scales).
   */
  function mapKey(prop, dim, i, f, mode) {
    const k = prop.keys[i];
    const hin = mode === 'map' ? prop.handlePoint(i, dim, 'in') : null;
    const hout = mode === 'map' ? prop.handlePoint(i, dim, 'out') : null;
    const nv = f(k.t, k.v[dim]);
    k.v[dim] = nv;
    if (!prop.shared) {
      const e = prop.ei(dim);
      if (hout) {
        const h = hout.t - k.t;
        if (h > 1e-12) k.oe[e].s = (f(hout.t, hout.v) - nv) / h;
      }
      if (hin) {
        const h = k.t - hin.t;
        if (h > 1e-12) k.ie[e].s = (nv - f(hin.t, hin.v)) / h;
      }
      if (k.tc && hin && hout) {
        const a = (k.ie[e].s + k.oe[e].s) / 2;
        k.ie[e].s = a;
        k.oe[e].s = a;
      }
    }
    k.ta = false;
  }

  /** Set value and (for independent dims) both tangent speeds. */
  function setValSlope(prop, dim, i, v, slope) {
    const k = prop.keys[i];
    k.v[dim] = v;
    if (!prop.shared && slope !== undefined && isFinite(slope)) {
      const e = prop.ei(dim);
      k.ie[e].s = slope;
      k.oe[e].s = slope;
    }
    k.ta = false;
  }

  function touchAll(ctx) {
    ctx.props.forEach((p) => p.touch());
  }

  function flatEase(prop) {
    const out = [];
    for (let e = 0; e < prop.easeDims; e++) out.push(M.ease(0, 33.333));
    return out;
  }

  function cloneAsNew(k) {
    const c = M.cloneKey(k);
    c.uid = M.newUid();
    c.src = 0;
    return c;
  }

  function swapSides(prop, k) {
    const ii = k.ii;
    k.ii = k.oi;
    k.oi = ii;
    const ie = k.ie;
    k.ie = k.oe;
    k.oe = ie;
    if (!prop.shared) {
      k.ie.forEach((e) => (e.s = -e.s));
      k.oe.forEach((e) => (e.s = -e.s));
    }
    if (k.sp) {
      const t = k.sp.ist;
      k.sp.ist = k.sp.ost;
      k.sp.ost = t;
      k.sp.sa = false;
    }
  }

  T.helpers = { selIndices, propSel, blocks, neighbors, mapKey, setValSlope, chanRange, snapT, swapSides };

  function slider(id, name, scope, desc, apply, options) {
    tools[id] = { id, name, kind: 'slider', scope, desc, apply, options: options || [] };
  }
  function command(id, name, scope, desc, apply, options) {
    tools[id] = { id, name, kind: 'command', scope, desc, apply, options: options || [] };
  }

  // ------------------------------------------------------------------ sliders

  /**
   * Aim a key's tangents at its neighbouring keys: the in handle along the line from the previous key,
   * the out handle along the line to the next key. The key then can't overshoot or anticipate.
   */
  function aimTangents(prop, dim, i) {
    const ks = prop.keys;
    const k = ks[i];
    const e = prop.ei(dim);
    if (prop.shared) {
      // One ease along the path: use each adjacent segment's average speed.
      if (i > 0 && k.ii === 'B' && ks[i - 1].oi !== 'H') k.ie[e].s = prop.avgSpeed(i - 1, dim);
      if (i < ks.length - 1 && k.oi === 'B') k.oe[e].s = prop.avgSpeed(i, dim);
    } else {
      if (i > 0 && k.ii === 'B' && ks[i - 1].oi !== 'H') k.ie[e].s = (k.v[dim] - ks[i - 1].v[dim]) / (k.t - ks[i - 1].t);
      if (i < ks.length - 1 && k.oi === 'B') k.oe[e].s = (ks[i + 1].v[dim] - k.v[dim]) / (ks[i + 1].t - k.t);
    }
    k.tc = k.ii === 'B' && k.oi === 'B' && k.ie.every((x, j) => Math.abs(x.s - k.oe[j].s) < 1e-9 * (1 + Math.abs(x.s)));
    k.ta = false;
  }

  T.helpers.aimTangents = aimTangents;

  slider('tween', 'Tween', 'pose', 'Breakdown between the neighbouring keys. Centre = midpoint; ends = neighbour values. Works on the key at the playhead (one is inserted on the selected curves if needed), or on the selected keys when the playhead sits on one.', (ctx, s) => {
    const w = (s + 1) / 2;
    const aim = ctx.mods && ctx.mods.alt;
    const done = [];
    ctx.items.forEach((it) => {
      const o = orig(ctx, it.prop);
      selIndices(it.prop, it.sel).forEach((i) => {
        const [p, n] = neighbors(it.prop, i, it.sel);
        const len = it.prop.keys.length;
        if (p < 0 && n >= len) return;
        const pv = p >= 0 ? o.keys[p].v[it.dim] : o.keys[n].v[it.dim];
        const nv = n < len ? o.keys[n].v[it.dim] : pv;
        it.prop.keys[i].v[it.dim] = U.lerp(pv, nv, w);
        done.push([it.prop, it.dim, i]);
      });
    });
    touchAll(ctx);
    // Values first, then tangents, so neighbouring tweened keys aim at their final positions.
    if (aim) {
      done.forEach(([prop, dim, i]) => aimTangents(prop, dim, i));
      touchAll(ctx);
    }
  });
  tools.tween.altHint = 'align tangents to the in/out keys (no overshoot or anticipation)';

  slider('blendNeighbor', 'Blend Neighbor', 'pose', 'Left blends toward the previous key, right toward the next key. Centre = current value.', (ctx, s) => {
    ctx.items.forEach((it) => {
      const o = orig(ctx, it.prop);
      const len = it.prop.keys.length;
      selIndices(it.prop, it.sel).forEach((i) => {
        const [p, n] = neighbors(it.prop, i, it.sel);
        const target = s < 0 ? (p >= 0 ? o.keys[p].v[it.dim] : null) : n < len ? o.keys[n].v[it.dim] : null;
        if (target === null) return;
        const a = Math.abs(s);
        mapKey(it.prop, it.dim, i, (t, v) => U.lerp(v, target, a), 'map');
      });
    });
    touchAll(ctx);
  });

  slider('blendFrame', 'Blend to Frame', 'pose', 'Left blends toward the value at Frame A, right toward Frame B.', (ctx, s, o) => {
    const fa = o.frameA === null || o.frameA === undefined || o.frameA === '' ? null : +o.frameA;
    const fb = o.frameB === null || o.frameB === undefined || o.frameB === '' ? null : +o.frameB;
    ctx.items.forEach((it) => {
      const or = orig(ctx, it.prop);
      const keys = or.keys;
      if (!keys.length) return;
      const ta = fa === null ? keys[0].t : ctx.frameToTime(fa);
      const tb = fb === null ? keys[keys.length - 1].t : ctx.frameToTime(fb);
      const target = s < 0 ? or.value(ta, it.dim) : or.value(tb, it.dim);
      const a = Math.abs(s);
      selIndices(it.prop, it.sel).forEach((i) => mapKey(it.prop, it.dim, i, (t, v) => U.lerp(v, target, a), 'map'));
    });
    touchAll(ctx);
  }, [
    { key: 'frameA', label: 'Frame A', type: 'frame', default: '' },
    { key: 'frameB', label: 'Frame B', type: 'frame', default: '' },
  ]);

  slider('ease', 'Ease', 'keys', 'Re-shapes selected keys onto a perfect ease between their neighbours. Left = ease in, right = ease out, centre = linear.', (ctx, s) => {
    const p = 1 + 4 * Math.abs(s);
    const e = (u) => (s < 0 ? Math.pow(u, p) : 1 - Math.pow(1 - u, p));
    const de = (u) => (s < 0 ? p * Math.pow(u, p - 1) : p * Math.pow(1 - u, p - 1));
    ctx.items.forEach((it) => {
      const o = orig(ctx, it.prop);
      blocks(selIndices(it.prop, it.sel)).forEach((blk) => {
        let a = blk[0] - 1;
        let b = blk[blk.length - 1] + 1;
        let inner = blk;
        if (a < 0 || b >= it.prop.keys.length) {
          if (blk.length < 3) return;
          a = blk[0];
          b = blk[blk.length - 1];
          inner = blk.slice(1, -1);
        }
        const ka = o.keys[a];
        const kb = o.keys[b];
        const T0 = ka.t;
        const T1 = kb.t;
        const dv = kb.v[it.dim] - ka.v[it.dim];
        inner.forEach((i) => {
          const u = (o.keys[i].t - T0) / (T1 - T0);
          setValSlope(it.prop, it.dim, i, ka.v[it.dim] + dv * e(u), (dv * de(u)) / (T1 - T0));
          it.prop.keys[i].tc = true;
        });
      });
    });
    touchAll(ctx);
  });

  slider('amplify', 'Amplify', 'keys', 'Scales the motion of the selected keys around a pivot. Left dampens, right exaggerates.', (ctx, s, o) => {
    const f = 1 + s;
    ctx.items.forEach((it) => {
      const or = orig(ctx, it.prop);
      const idx = selIndices(it.prop, it.sel);
      if (!idx.length) return;
      const vals = idx.map((i) => or.keys[i].v[it.dim]);
      blocks(idx).forEach((blk) => {
        const len = it.prop.keys.length;
        let base;
        if (o.pivot === 'mean') {
          const m = U.mean(vals);
          base = () => m;
        } else if (o.pivot === 'first') base = () => vals[0];
        else if (o.pivot === 'last') base = () => vals[vals.length - 1];
        else if (o.pivot === 'zero') base = () => 0;
        else {
          let a = blk[0] - 1;
          let b = blk[blk.length - 1] + 1;
          if (a < 0) a = blk[0];
          if (b >= len) b = blk[blk.length - 1];
          const ka = or.keys[a];
          const kb = or.keys[b];
          base = (t) => (kb.t === ka.t ? ka.v[it.dim] : U.lerp(ka.v[it.dim], kb.v[it.dim], (t - ka.t) / (kb.t - ka.t)));
        }
        blk.forEach((i) => mapKey(it.prop, it.dim, i, (t, v) => base(t) + f * (v - base(t)), 'map'));
      });
    });
    touchAll(ctx);
  }, [
    { key: 'pivot', label: 'Pivot', type: 'select', default: 'line', options: [['line', 'Neighbour line'], ['mean', 'Average'], ['first', 'First key'], ['last', 'Last key'], ['zero', 'Zero']] },
  ]);

  slider('smooth', 'Smooth / Intensify', 'keys', 'Left smooths jitter out of the selected keys, right intensifies it. Hold Alt while dragging to flip.', (ctx, s) => {
    ctx.items.forEach((it) => {
      const or = orig(ctx, it.prop);
      const n = it.prop.keys.length;
      const idx = selIndices(it.prop, it.sel);
      if (!idx.length) return;
      const sel = new Set(idx);
      const base = or.keys.map((k) => k.v[it.dim]);
      const times = or.keys.map((k) => k.t);
      const pass = (arr) =>
        arr.map((v, i) => {
          if (!sel.has(i)) return v;
          const p = arr[Math.max(0, i - 1)];
          const q = arr[Math.min(n - 1, i + 1)];
          return (p + 2 * v + q) / 4;
        });
      let sm = base;
      const one = pass(base);
      if (s < 0) for (let r = 0; r < 6; r++) sm = pass(sm);
      const a = Math.abs(s);
      idx.forEach((i) => {
        const k = it.prop.keys[i];
        if (s < 0) {
          const target = U.lerp(base[i], sm[i], a);
          const i0 = Math.max(0, i - 1);
          const i1 = Math.min(n - 1, i + 1);
          let slope;
          if (i1 > i0 && !it.prop.shared) {
            const smSlope = (sm[i1] - sm[i0]) / (times[i1] - times[i0]);
            const e = it.prop.ei(it.dim);
            k.v[it.dim] = target;
            if (k.ii === 'B') k.ie[e].s = U.lerp(or.keys[i].ie[e].s, smSlope, a);
            if (k.oi === 'B') k.oe[e].s = U.lerp(or.keys[i].oe[e].s, smSlope, a);
            slope = true;
          }
          if (!slope) k.v[it.dim] = target;
        } else {
          k.v[it.dim] = base[i] + 2 * s * (base[i] - one[i]);
        }
        k.ta = false;
      });
    });
    touchAll(ctx);
  });

  slider('noiseWave', 'Noise / Wave', 'keys', 'Left adds random noise to the selected keys; right waves alternating keys in opposite directions.', (ctx, s, o) => {
    const amp = (o.amount === undefined ? 20 : +o.amount) / 100;
    ctx.items.forEach((it, c) => {
      const or = orig(ctx, it.prop);
      const range = chanRange(or, it.dim);
      const A = Math.abs(s) * amp * range;
      const idx = selIndices(it.prop, it.sel);
      let dir = 1;
      if (idx.length) {
        const [p] = neighbors(it.prop, idx[0], it.sel);
        if (p >= 0 && or.keys[p].v[it.dim] > or.keys[idx[0]].v[it.dim]) dir = -1;
      }
      idx.forEach((i, j) => {
        let off;
        if (s < 0) off = (U.rng(U.hash((ctx.seed || 1) + ':' + it.prop.keys[i].uid + ':' + it.dim + ':' + c))() * 2 - 1) * A;
        else off = (j % 2 === 0 ? dir : -dir) * A;
        it.prop.keys[i].v[it.dim] = or.keys[i].v[it.dim] + off;
      });
    });
    touchAll(ctx);
  }, [{ key: 'amount', label: 'Amount % of range', type: 'number', min: 1, max: 200, step: 1, default: 20 }]);

  slider('arcs', 'Arcs', 'keys', 'Pulls selected keys onto smooth arcs through the neighbouring keys, coordinated across all selected channels.', (ctx, s) => {
    ctx.props.forEach((prop) => {
      const or = orig(ctx, prop);
      const sel = propSel(ctx, prop);
      const dims = ctx.items.filter((it) => it.prop === prop).map((it) => it.dim);
      blocks(selIndices(prop, sel)).forEach((blk) => {
        let a = blk[0] - 1;
        let b = blk[blk.length - 1] + 1;
        let inner = blk;
        if (a < 0 || b >= prop.keys.length) {
          if (blk.length < 3) return;
          a = blk[0];
          b = blk[blk.length - 1];
          inner = blk.slice(1, -1);
        }
        const ka = or.keys[a];
        const kb = or.keys[b];
        const D = kb.t - ka.t;
        dims.forEach((d) => {
          const m0 = (a > 0 ? or.slope(ka.t + 1e-4, d) : (kb.v[d] - ka.v[d]) / D) * D;
          const m1 = (b < or.keys.length - 1 ? or.slope(kb.t - 1e-4, d) : (kb.v[d] - ka.v[d]) / D) * D;
          inner.forEach((i) => {
            const u = (or.keys[i].t - ka.t) / D;
            const h00 = 2 * u * u * u - 3 * u * u + 1;
            const h10 = u * u * u - 2 * u * u + u;
            const h01 = -2 * u * u * u + 3 * u * u;
            const h11 = u * u * u - u * u;
            const target = h00 * ka.v[d] + h10 * m0 + h01 * kb.v[d] + h11 * m1;
            const dt = ((6 * u * u - 6 * u) * ka.v[d] + (3 * u * u - 4 * u + 1) * m0 + (-6 * u * u + 6 * u) * kb.v[d] + (3 * u * u - 2 * u) * m1) / D;
            const k = prop.keys[i];
            const ok = or.keys[i];
            k.v[d] = U.lerp(ok.v[d], target, s);
            if (!prop.shared) {
              const e = prop.ei(d);
              if (k.ii === 'B') k.ie[e].s = U.lerp(ok.ie[e].s, dt, s);
              if (k.oi === 'B') k.oe[e].s = U.lerp(ok.oe[e].s, dt, s);
            }
            k.ta = false;
          });
        });
      });
    });
    touchAll(ctx);
  });

  slider('overlap', 'Overlap / Time Offset', 'keys', 'Offsets the motion in time by re-sampling key values (key times stay put). Stagger offsets each channel progressively.', (ctx, s, o) => {
    const maxF = o.frames === undefined ? 8 : +o.frames;
    ctx.items.forEach((it, c) => {
      const or = orig(ctx, it.prop);
      const keys = or.keys;
      if (keys.length < 2) return;
      const step = o.stagger ? c + 1 : 1;
      const dt = (s * maxF * step) / ctx.fps;
      const t0 = keys[0].t;
      const P = keys[keys.length - 1].t - t0;
      selIndices(it.prop, it.sel).forEach((i) => {
        let ts = keys[i].t - dt;
        if (o.cyclic !== false && P > 0) ts = t0 + ((((ts - t0) % P) + P) % P);
        setValSlope(it.prop, it.dim, i, or.value(ts, it.dim), or.slope(ts, it.dim));
      });
    });
    touchAll(ctx);
  }, [
    { key: 'frames', label: 'Max frames', type: 'number', min: 1, max: 120, step: 1, default: 8 },
    { key: 'stagger', label: 'Stagger channels', type: 'bool', default: false },
    { key: 'cyclic', label: 'Cyclic (loops)', type: 'bool', default: true },
  ]);

  // --- Reduce / Resample ---------------------------------------------------

  function fitError(or, prop, a, c, dims, cand) {
    // cand: temporary 2-key prop representing the merged segment.
    const ta = prop.keys[a].t;
    const tc = prop.keys[c].t;
    let err = 0;
    const N = 16;
    for (let j = 1; j < N; j++) {
      const t = ta + ((tc - ta) * j) / N;
      for (const d of dims) {
        const r = or.__ranges[d];
        err = Math.max(err, Math.abs(cand.value(t, d) - or.value(t, d)) / r);
      }
    }
    return err;
  }

  /** Fit influences of a merged segment a→c, keeping the tangent speeds. Returns {err, oe, ie}. */
  function fitMerge(or, prop, a, c, dims) {
    const ka = M.cloneKey(prop.keys[a]);
    const kc = M.cloneKey(prop.keys[c]);
    const cand = prop.withKeys([ka, kc]);
    const k0 = cand.keys[0];
    const k1 = cand.keys[1];
    const canFit = !prop.shared && k0.oi === 'B' && k1.ii === 'B';
    if (!canFit) return { err: fitError(or, prop, a, c, dims, cand), oe: k0.oe, ie: k1.ie };
    // Fit each ease dimension independently.
    const eds = Array.from(new Set(dims.map((d) => prop.ei(d))));
    eds.forEach((e) => {
      const dd = dims.filter((d) => prop.ei(d) === e);
      const score = (i0, i1) => {
        k0.oe[e].i = i0;
        k1.ie[e].i = i1;
        cand.touch();
        return fitError(or, prop, a, c, dd, cand);
      };
      let best = [k0.oe[e].i, k1.ie[e].i];
      let bestErr = score(best[0], best[1]);
      const grid = [8, 20, 33, 50, 66, 85, 100];
      grid.forEach((x) =>
        grid.forEach((y) => {
          const er = score(x, y);
          if (er < bestErr) {
            bestErr = er;
            best = [x, y];
          }
        })
      );
      let step = 8;
      for (let it = 0; it < 4; it++, step /= 2) {
        for (const dx of [-step, 0, step]) {
          for (const dy of [-step, 0, step]) {
            const x = M.clampInf(best[0] + dx);
            const y = M.clampInf(best[1] + dy);
            const er = score(x, y);
            if (er < bestErr) {
              bestErr = er;
              best = [x, y];
            }
          }
        }
      }
      k0.oe[e].i = best[0];
      k1.ie[e].i = best[1];
    });
    cand.touch();
    return { err: fitError(or, prop, a, c, dims, cand), oe: k0.oe, ie: k1.ie };
  }

  /** Greedy removal plan: the order in which keys can go with least shape error. */
  function reducePlan(ctx, prop) {
    const or = orig(ctx, prop).withKeys(orig(ctx, prop).keys);
    const work = prop.withKeys(or.keys);
    const dims = [];
    for (let d = 0; d < prop.dims; d++) dims.push(d);
    or.__ranges = dims.map((d) => chanRange(or, d));
    const sel = propSel(ctx, prop);
    const n = work.keys.length;
    const hasSel = sel.size > 0;
    const removable = work.keys.map((k, i) => {
      if (i === 0 || i === n - 1) return false;
      if (!hasSel) return true;
      return sel.has(k.uid) && sel.has(work.keys[i - 1].uid) && sel.has(work.keys[i + 1].uid);
    });
    const steps = [];
    // Work on a live copy, removing one key at a time.
    const alive = work.keys.map((k) => k.uid);
    const costOf = (uid) => {
      const i = work.indexOfUid(uid);
      if (i <= 0 || i >= work.keys.length - 1) return null;
      return fitMerge(or, work, i - 1, i + 1, dims);
    };
    const cost = new Map();
    alive.forEach((uid, i) => removable[i] && cost.set(uid, costOf(uid)));
    while (cost.size) {
      let bestUid = null;
      let best = null;
      cost.forEach((c, uid) => {
        if (!best || c.err < best.err) {
          best = c;
          bestUid = uid;
        }
      });
      const i = work.indexOfUid(bestUid);
      const a = work.keys[i - 1];
      const c = work.keys[i + 1];
      a.oe = best.oe.map((e) => ({ s: e.s, i: e.i }));
      c.ie = best.ie.map((e) => ({ s: e.s, i: e.i }));
      steps.push({ uid: bestUid, a: a.uid, c: c.uid, oe: a.oe.map((e) => ({ ...e })), ie: c.ie.map((e) => ({ ...e })), err: best.err });
      work.keys.splice(i, 1);
      work.touch();
      cost.delete(bestUid);
      if (cost.has(a.uid)) cost.set(a.uid, costOf(a.uid));
      if (cost.has(c.uid)) cost.set(c.uid, costOf(c.uid));
    }
    return steps;
  }

  T.reducePlan = reducePlan;

  function resample(ctx, prop, amount) {
    const sel = propSel(ctx, prop);
    const idx = selIndices(prop, sel);
    const segs = [];
    if (idx.length >= 2) {
      for (let j = 0; j < idx.length - 1; j++) if (idx[j + 1] === idx[j] + 1) segs.push([prop.keys[idx[j]].t, prop.keys[idx[j + 1]].t]);
    } else {
      for (let i = 0; i < prop.keys.length - 1; i++) segs.push([prop.keys[i].t, prop.keys[i + 1].t]);
    }
    if (!segs.length) return [];
    const maxF = Math.max(...segs.map((s) => (s[1] - s[0]) * ctx.fps));
    const interval = Math.max(1, Math.round(U.lerp(maxF / 2, 1, U.clamp(amount, 0, 1))));
    const added = [];
    segs.forEach(([t0, t1]) => {
      const f0 = Math.round(t0 * ctx.fps);
      const f1 = Math.round(t1 * ctx.fps);
      for (let f = f0 + interval; f < f1 - 0.5; f += interval) {
        const k = prop.insertKey(f / ctx.fps);
        added.push(k.uid);
      }
    });
    return added;
  }

  slider('reduce', 'Reduce / Resample', 'keys', 'Left removes keys while keeping the shape (refits handles); right resamples, adding shape-preserving keys down to every frame.', (ctx, s) => {
    const added = [];
    ctx.props.forEach((prop) => {
      if (s < 0) {
        ctx.cache.reduce = ctx.cache.reduce || new Map();
        if (!ctx.cache.reduce.has(prop.id)) ctx.cache.reduce.set(prop.id, reducePlan(ctx, prop));
        const steps = ctx.cache.reduce.get(prop.id);
        const m = Math.round(Math.min(1, -s) * steps.length);
        for (let j = 0; j < m; j++) {
          const st = steps[j];
          const a = prop.keyByUid(st.a);
          const c = prop.keyByUid(st.c);
          if (a) a.oe = st.oe.map((e) => ({ ...e }));
          if (c) c.ie = st.ie.map((e) => ({ ...e }));
          if (a) a.ta = false;
          if (c) c.ta = false;
          prop.removeKeys([st.uid]);
        }
      } else if (s > 0) {
        added.push(...resample(ctx, prop, s));
      }
      prop.touch();
    });
    return { select: added };
  });

  slider('randomize', 'Randomize', 'keys', 'Organic randomness for loops: jitters key values (and optionally timing). Ends are preserved so loops stay seamless.', (ctx, s, o) => {
    const amt = Math.abs(s);
    const pct = (o.valuePct === undefined ? 10 : +o.valuePct) / 100;
    const tf = o.timeFrames === undefined ? 0 : +o.timeFrames;
    const seed = (o.seed || 1) + ':' + (ctx.seed || 0);
    ctx.items.forEach((it) => {
      const or = orig(ctx, it.prop);
      const range = chanRange(or, it.dim);
      const n = it.prop.keys.length;
      selIndices(it.prop, it.sel).forEach((i) => {
        if (o.preserveEnds !== false && (i === 0 || i === n - 1)) return;
        const r = U.rng(U.hash(seed + ':' + it.prop.keys[i].uid + ':' + it.dim))() * 2 - 1;
        it.prop.keys[i].v[it.dim] = or.keys[i].v[it.dim] + r * amt * range * pct;
      });
    });
    if (tf > 0) {
      ctx.props.forEach((prop) => {
        const sel = propSel(ctx, prop);
        const n = prop.keys.length;
        const or = orig(ctx, prop);
        const fd = 1 / ctx.fps;
        selIndices(prop, sel).forEach((i) => {
          if (i === 0 || i === n - 1) return;
          const r = U.rng(U.hash(seed + ':t:' + prop.keys[i].uid))() * 2 - 1;
          let t = or.keys[i].t + (r * amt * tf) / ctx.fps;
          t = U.clamp(t, or.keys[i - 1].t + fd, or.keys[i + 1].t - fd);
          prop.keys[i].t = snapT(ctx, t);
        });
      });
    }
    touchAll(ctx);
  }, [
    { key: 'valuePct', label: 'Value % of range', type: 'number', min: 0, max: 100, step: 1, default: 10 },
    { key: 'timeFrames', label: 'Timing jitter (frames)', type: 'number', min: 0, max: 30, step: 1, default: 0 },
    { key: 'preserveEnds', label: 'Keep loop ends', type: 'bool', default: true },
    { key: 'seed', label: 'Seed', type: 'seed', default: 1 },
  ]);

  slider('blendBuffer', 'Blend to Buffer', 'keys', 'Left blends the selected keys toward the buffer curve (the state before your last edit); right pushes away from it.', (ctx, s) => {
    ctx.items.forEach((it) => {
      const buf = ctx.buffer && ctx.buffer(it.prop);
      if (!buf) return;
      selIndices(it.prop, it.sel).forEach((i) =>
        mapKey(it.prop, it.dim, i, (t, v) => (s < 0 ? U.lerp(v, buf.value(t, it.dim), -s) : v + s * (v - buf.value(t, it.dim))), 'map')
      );
    });
    touchAll(ctx);
  });

  // ------------------------------------------------------------------ commands

  command('align', 'Align', 'keys', 'Arranges the selected keys of each curve on a straight line (or a single value) and flattens their tangents along it.', (ctx, o) => {
    const mode = o.mode || 'line';
    ctx.items.forEach((it) => {
      const idx = selIndices(it.prop, it.sel);
      if (!idx.length) return;
      const ks = it.prop.keys;
      const first = ks[idx[0]];
      const last = ks[idx[idx.length - 1]];
      let f;
      let slope = 0;
      if (mode === 'line') {
        if (idx.length < 2) return;
        slope = (last.v[it.dim] - first.v[it.dim]) / (last.t - first.t || 1);
        const v0 = first.v[it.dim];
        const t0 = first.t;
        f = (t) => v0 + slope * (t - t0);
      } else {
        let c;
        if (mode === 'first') c = first.v[it.dim];
        else if (mode === 'last') c = last.v[it.dim];
        else if (mode === 'playhead') c = orig(ctx, it.prop).value(ctx.time, it.dim);
        else c = U.mean(idx.map((i) => ks[i].v[it.dim]));
        f = () => c;
      }
      idx.forEach((i) => setValSlope(it.prop, it.dim, i, f(ks[i].t), slope));
    });
    touchAll(ctx);
  }, [
    { key: 'mode', label: 'Align to', type: 'select', default: 'line', options: [['line', 'Line (first → last)'], ['first', 'First key'], ['last', 'Last key'], ['mean', 'Average'], ['playhead', 'Value at playhead']] },
  ]);

  command('distribute', 'Distribute', 'keys', 'Spaces the selected keys evenly in time between the first and last selected key.', (ctx) => {
    ctx.props.forEach((prop) => {
      const sel = propSel(ctx, prop);
      const idx = selIndices(prop, sel);
      // Interleaved unselected keys split the work into runs so keys never cross them.
      const runs = idx.length >= 3 && idx[idx.length - 1] - idx[0] + 1 === idx.length ? [idx] : blocks(idx);
      runs.forEach((run) => {
        if (run.length < 3) return;
        const t0 = prop.keys[run[0]].t;
        const t1 = prop.keys[run[run.length - 1]].t;
        const n = run.length - 1;
        const span = (t1 - t0) * ctx.fps;
        const canSnap = ctx.snap && span >= n;
        run.forEach((i, j) => {
          let t = t0 + ((t1 - t0) * j) / n;
          if (canSnap) t = Math.round(t * ctx.fps) / ctx.fps;
          prop.keys[i].t = t;
        });
      });
      prop.normalize(ctx.frameDur, sel);
    });
  });

  command('divide', 'Divide', 'keys', 'Subdivides the selected segments with shape-preserving keys; optionally turns the result into holds (stepped, "on twos").', (ctx, o) => {
    const added = [];
    const N = Math.max(2, Math.round(o.divisions || 2));
    ctx.props.forEach((prop) => {
      const sel = propSel(ctx, prop);
      const idx = selIndices(prop, sel);
      let segs = [];
      if (idx.length >= 2) {
        for (let j = 0; j < idx.length - 1; j++) segs.push([prop.keys[idx[j]].uid, prop.keys[idx[j + 1]].uid]);
      } else if (idx.length === 1 && idx[0] < prop.keys.length - 1) {
        segs.push([prop.keys[idx[0]].uid, prop.keys[idx[0] + 1].uid]);
      } else {
        for (let i = 0; i < prop.keys.length - 1; i++) segs.push([prop.keys[i].uid, prop.keys[i + 1].uid]);
      }
      segs.forEach(([ua, ub]) => {
        const a = prop.keyByUid(ua);
        const b = prop.keyByUid(ub);
        if (!a || !b) return;
        const times = [];
        if (o.mode === 'every') {
          const step = Math.max(1, Math.round(o.every || 2)) / ctx.fps;
          for (let t = a.t + step; t < b.t - 1e-6; t += step) times.push(t);
        } else {
          for (let j = 1; j < N; j++) times.push(a.t + ((b.t - a.t) * j) / N);
        }
        const seen = new Set();
        times.forEach((t) => {
          const tt = snapT(ctx, t);
          const key = Math.round(tt * 1e6);
          if (tt <= a.t + 1e-6 || tt >= b.t - 1e-6 || seen.has(key)) return;
          seen.add(key);
          added.push(prop.insertKey(tt).uid);
        });
        if (o.hold) {
          const ia = prop.indexOfUid(ua);
          const ib = prop.indexOfUid(ub);
          for (let i = ia; i < ib; i++) {
            prop.keys[i].oi = 'H';
            if (i > ia) prop.keys[i].ii = 'H';
          }
          prop.keys[ib].ii = 'H';
          prop.touch();
        }
      });
    });
    return { select: added };
  }, [
    { key: 'mode', label: 'Mode', type: 'select', default: 'divide', options: [['divide', 'Divide segments'], ['every', 'Key every N frames']] },
    { key: 'divisions', label: 'Divisions', type: 'number', min: 2, max: 32, step: 1, default: 2 },
    { key: 'every', label: 'Every N frames', type: 'number', min: 1, max: 60, step: 1, default: 2 },
    { key: 'hold', label: 'Hold (stepped)', type: 'bool', default: false },
  ]);

  command('fade', 'Fade', 'keys', 'Fades the animation in and/or out over the selected range using an easing function, collapsing motion toward a base value.', (ctx, o) => {
    const ease = U.easings[o.ease || 'sine'] || U.easings.sine;
    const inF = +(o.inFrames === undefined ? 12 : o.inFrames);
    const outF = +(o.outFrames === undefined ? 12 : o.outFrames);
    ctx.props.forEach((prop) => {
      const sel = propSel(ctx, prop);
      const idx = selIndices(prop, sel);
      if (!prop.keys.length) return;
      const t0 = idx.length >= 2 ? prop.keys[idx[0]].t : prop.keys[0].t;
      const t1 = idx.length >= 2 ? prop.keys[idx[idx.length - 1]].t : prop.keys[prop.keys.length - 1].t;
      const inD = inF / ctx.fps;
      const outD = outF / ctx.fps;
      if (o.bake !== false) {
        const step = 2 / ctx.fps;
        const regions = [];
        if (o.fadeIn !== false && inD > 0) regions.push([t0, Math.min(t1, t0 + inD)]);
        if (o.fadeOut !== false && outD > 0) regions.push([Math.max(t0, t1 - outD), t1]);
        regions.forEach(([a, b]) => {
          for (let t = a + step; t < b - 1e-6; t += step) prop.insertKey(snapT(ctx, t));
        });
      }
      const env = (t) => {
        let e = 1;
        if (o.fadeIn !== false && inD > 0) e = Math.min(e, ease(U.clamp((t - t0) / inD, 0, 1)));
        if (o.fadeOut !== false && outD > 0) e = Math.min(e, ease(U.clamp((t1 - t) / outD, 0, 1)));
        return e;
      };
      const dims = new Set(ctx.items.filter((it) => it.prop === prop).map((it) => it.dim));
      dims.forEach((d) => {
        const inRange = [];
        prop.keys.forEach((k, i) => k.t >= t0 - 1e-9 && k.t <= t1 + 1e-9 && inRange.push(i));
        const vals = inRange.map((i) => prop.keys[i].v[d]);
        let base;
        if (o.base === 'end') base = prop.value(t1, d);
        else if (o.base === 'mean') base = U.mean(vals);
        else if (o.base === 'zero') base = 0;
        else base = prop.value(t0, d);
        inRange.forEach((i) => mapKey(prop, d, i, (t, v) => base + (v - base) * env(t), 'map'));
      });
      prop.touch();
    });
  }, [
    { key: 'fadeIn', label: 'Fade in', type: 'bool', default: true },
    { key: 'inFrames', label: 'In frames', type: 'number', min: 0, max: 600, step: 1, default: 12 },
    { key: 'fadeOut', label: 'Fade out', type: 'bool', default: true },
    { key: 'outFrames', label: 'Out frames', type: 'number', min: 0, max: 600, step: 1, default: 12 },
    { key: 'ease', label: 'Easing', type: 'select', default: 'sine', options: Object.keys(U.easings).map((k) => [k, k[0].toUpperCase() + k.slice(1)]) },
    { key: 'base', label: 'Fade toward', type: 'select', default: 'start', options: [['start', 'Start value'], ['end', 'End value'], ['mean', 'Average'], ['zero', 'Zero']] },
    { key: 'bake', label: 'Bake keys in fade regions', type: 'bool', default: true },
  ]);

  command('flattenHolds', 'Flatten Holds', 'keys', 'Finds held poses (neighbouring keys with the same value) and flattens their tangents so nothing drifts. Optionally flattens peaks too.', (ctx, o) => {
    const tolPct = (o.tolerance === undefined ? 0.5 : +o.tolerance) / 100;
    let count = 0;
    ctx.props.forEach((prop) => {
      const items = ctx.items.filter((it) => it.prop === prop);
      const sel = propSel(ctx, prop);
      const scope = new Set(selIndices(prop, sel));
      const ks = prop.keys;
      const dims = items.map((it) => it.dim);
      const ranges = dims.map((d) => chanRange(prop, d));
      const flatSide = (i, side, d) => {
        const k = ks[i];
        const e = prop.ei(d);
        if (side === 'out' && k.oi !== 'L') {
          k.oi = k.oi === 'H' ? 'H' : 'B';
          k.oe[e].s = 0;
          if (k.tc && k.ii === 'B') k.ie[e].s = 0;
        }
        if (side === 'in' && k.ii !== 'L') {
          k.ii = 'B';
          k.ie[e].s = 0;
          if (k.tc && k.oi === 'B') k.oe[e].s = 0;
        }
        k.ta = false;
      };
      for (let i = 0; i < ks.length - 1; i++) {
        if (!scope.has(i) || !scope.has(i + 1)) continue;
        const held = prop.shared
          ? dims.every((d, j) => Math.abs(ks[i].v[d] - ks[i + 1].v[d]) <= tolPct * ranges[j])
          : null;
        dims.forEach((d, j) => {
          const isHold = prop.shared ? held : Math.abs(ks[i].v[d] - ks[i + 1].v[d]) <= tolPct * ranges[j];
          if (!isHold) return;
          if (o.match !== false) ks[i + 1].v[d] = ks[i].v[d];
          flatSide(i, 'out', d);
          flatSide(i + 1, 'in', d);
          count++;
        });
      }
      if (o.extremes) {
        for (let i = 1; i < ks.length - 1; i++) {
          if (!scope.has(i)) continue;
          dims.forEach((d) => {
            const a = ks[i].v[d] - ks[i - 1].v[d];
            const b = ks[i + 1].v[d] - ks[i].v[d];
            if (a * b < 0) {
              flatSide(i, 'in', d);
              flatSide(i, 'out', d);
              count++;
            }
          });
        }
      }
      prop.touch();
    });
    return { message: count ? `Flattened ${count} hold${count === 1 ? '' : 's'}` : 'No holds found within tolerance' };
  }, [
    { key: 'tolerance', label: 'Tolerance % of range', type: 'number', min: 0, max: 20, step: 0.1, default: 0.5 },
    { key: 'match', label: 'Match hold values exactly', type: 'bool', default: true },
    { key: 'extremes', label: 'Also flatten peaks', type: 'bool', default: false },
  ]);

  command('hold', 'Hold', 'keys', 'Adds a hold after each selected key: a copy N frames later with flat tangents. Ripple pushes later keys back; drift makes a "moving hold".', (ctx, o) => {
    const N = Math.max(1, Math.round(o.frames || 6));
    const d = N / ctx.fps;
    const drift = (+o.drift || 0) / 100;
    const added = [];
    ctx.props.forEach((prop) => {
      const sel = propSel(ctx, prop);
      const idx = selIndices(prop, sel).reverse();
      idx.forEach((i) => {
        const k = prop.keys[i];
        const next = prop.keys[i + 1];
        if (o.ripple !== false) {
          for (let j = i + 1; j < prop.keys.length; j++) prop.keys[j].t += d;
        } else if (next && k.t + d >= next.t - 0.5 / ctx.fps) return;
        const nk = cloneAsNew(k);
        nk.t = k.t + d;
        const nx = prop.keys[i + 1];
        if (drift && nx) nk.v = k.v.map((x, j) => U.lerp(x, nx.v[j], drift));
        nk.ii = 'B';
        nk.ie = flatEase(prop);
        nk.tc = false;
        if (nk.sp) nk.sp = { ist: nk.v.map(() => 0), ost: k.sp.ost.slice(), sc: true, sa: false, rov: false };
        if (k.oi !== 'H') {
          k.oi = 'B';
          k.oe = flatEase(prop);
          k.tc = k.ii === 'B' && k.ie.every((e) => e.s === 0);
          if (k.sp) {
            k.sp.ost = k.v.map(() => 0);
            k.sp.sa = false;
          }
        }
        k.ta = false;
        prop.keys.splice(i + 1, 0, nk);
        added.push(nk.uid);
      });
      prop.normalize(ctx.frameDur, new Set(added));
    });
    return { select: added };
  }, [
    { key: 'frames', label: 'Hold frames', type: 'number', min: 1, max: 240, step: 1, default: 6 },
    { key: 'ripple', label: 'Ripple later keys', type: 'bool', default: true },
    { key: 'drift', label: 'Drift % toward next', type: 'number', min: 0, max: 100, step: 1, default: 0 },
  ]);

  command('mirror', 'Mirror', 'keys', 'Mirrors the selected keys horizontally around the playhead (time), or vertically (value). "Copy" keeps the originals.', (ctx, o) => {
    const added = [];
    if (o.axis === 'value') {
      ctx.items.forEach((it) => {
        const idx = selIndices(it.prop, it.sel);
        if (!idx.length) return;
        const vals = idx.map((i) => it.prop.keys[i].v[it.dim]);
        const c = o.pivot === 'center' ? (Math.min(...vals) + Math.max(...vals)) / 2 : orig(ctx, it.prop).value(ctx.time, it.dim);
        idx.forEach((i) => mapKey(it.prop, it.dim, i, (t, v) => 2 * c - v, 'map'));
      });
      touchAll(ctx);
      return {};
    }
    ctx.props.forEach((prop) => {
      const sel = propSel(ctx, prop);
      const idx = selIndices(prop, sel);
      if (!idx.length) return;
      const ts = idx.map((i) => prop.keys[i].t);
      const p = o.pivot === 'center' ? (Math.min(...ts) + Math.max(...ts)) / 2 : ctx.time;
      const moved = new Set();
      idx.forEach((i) => {
        const src = prop.keys[i];
        const k = o.copy ? cloneAsNew(src) : src;
        k.t = snapT(ctx, 2 * p - src.t);
        swapSides(prop, k);
        if (o.copy) {
          prop.keys.push(k);
          added.push(k.uid);
        }
        moved.add(k.uid);
      });
      // Hold sides belong to the segment after the key; after mirroring they sit on the previous key.
      prop.normalize(ctx.frameDur, moved);
    });
    return { select: added };
  }, [
    { key: 'axis', label: 'Axis', type: 'select', default: 'time', options: [['time', 'Horizontal (time)'], ['value', 'Vertical (value)']] },
    { key: 'pivot', label: 'Pivot', type: 'select', default: 'playhead', options: [['playhead', 'Playhead'], ['center', 'Selection centre']] },
    { key: 'copy', label: 'Copy (keep originals)', type: 'bool', default: false },
  ]);

  command('offset', 'Offset', 'keys', 'Offsets keys by how much an anchor key changed since the buffer (the key you just edited — or the key at the playhead), or by an explicit amount.', (ctx, o) => {
    let applied = 0;
    let missing = 0;
    const half = 0.5 / ctx.fps;
    ctx.items.forEach((it) => {
      const ks = it.prop.keys;
      if (!ks.length) return;
      const buf = ctx.buffer && ctx.buffer(it.prop);
      // Anchor: key at the playhead, else the key that moved most against the buffer, else the active key.
      let ai = ks.findIndex((k) => Math.abs(k.t - ctx.time) < half);
      if (ai < 0 && buf) {
        let best = 1e-9;
        ks.forEach((k, i) => {
          const d = Math.abs(k.v[it.dim] - buf.value(k.t, it.dim));
          if (d > best) {
            best = d;
            ai = i;
          }
        });
      }
      const act = ctx.active && ctx.active.get(M.chanId(it.prop.id, it.dim));
      if (ai < 0 && act) ai = it.prop.indexOfUid(act);
      let delta;
      if (o.source === 'value') delta = +o.delta || 0;
      else {
        if (!buf || ai < 0) {
          missing++;
          return;
        }
        delta = ks[ai].v[it.dim] - buf.value(ks[ai].t, it.dim);
      }
      const at = ai >= 0 ? ks[ai].t : ctx.time;
      const others = [...it.sel].filter((u) => ai < 0 || u !== ks[ai].uid);
      const scope = o.scope === 'auto' || !o.scope ? (others.length ? 'selected' : 'curve') : o.scope;
      ks.forEach((k, i) => {
        if (i === ai) return;
        let hit;
        if (scope === 'curve') hit = true;
        else if (scope === 'after') hit = k.t > at;
        else if (scope === 'before') hit = k.t < at;
        else hit = it.sel.has(k.uid);
        if (hit) {
          k.v[it.dim] += delta;
          applied++;
        }
      });
    });
    touchAll(ctx);
    if (missing && !applied) return { message: 'Offset needs a buffer: edit the anchor key first (here or in AE), then run Offset.', error: true };
    return { message: `Offset ${applied} key${applied === 1 ? '' : 's'}` };
  }, [
    { key: 'source', label: 'Delta from', type: 'select', default: 'anchor', options: [['anchor', 'Anchor key change (vs buffer)'], ['value', 'Explicit amount']] },
    { key: 'delta', label: 'Amount', type: 'number', step: 1, default: 0 },
    { key: 'scope', label: 'Apply to', type: 'select', default: 'auto', options: [['auto', 'Selected keys, else whole curve'], ['selected', 'Selected keys'], ['curve', 'Whole curve'], ['after', 'Keys after anchor'], ['before', 'Keys before anchor']] },
  ]);

  command('overshoots', 'Overshoots', 'keys', 'Inserts an anticipation key and an overshoot key inside each selected key pair.', (ctx, o) => {
    const ant = (o.antic === undefined ? 10 : +o.antic) / 100;
    const ov = (o.overshoot === undefined ? 15 : +o.overshoot) / 100;
    const ap = (o.anticPos === undefined ? 20 : +o.anticPos) / 100;
    const op = (o.overshootPos === undefined ? 70 : +o.overshootPos) / 100;
    const added = [];
    ctx.props.forEach((prop) => {
      const sel = propSel(ctx, prop);
      const idx = selIndices(prop, sel);
      const pairs = [];
      if (idx.length >= 2) {
        for (let j = 0; j < idx.length - 1; j++) pairs.push([prop.keys[idx[j]].uid, prop.keys[idx[j + 1]].uid]);
      } else {
        for (let i = 0; i < prop.keys.length - 1; i++) pairs.push([prop.keys[i].uid, prop.keys[i + 1].uid]);
      }
      pairs.forEach(([ua, ub]) => {
        const a = prop.keyByUid(ua);
        const b = prop.keyByUid(ub);
        const dt = b.t - a.t;
        const make = (u, fn) => {
          const t = snapT(ctx, a.t + dt * u);
          if (t <= a.t + 1e-6 || t >= b.t - 1e-6) return;
          if (prop.keys.some((k) => Math.abs(k.t - t) < 0.5 / ctx.fps)) return;
          const k = M.makeKey(prop, t, a.v.map((x, d) => fn(x, b.v[d])));
          k.ie = flatEase(prop);
          k.oe = flatEase(prop);
          prop.keys.push(k);
          prop.keys.sort((x, y) => x.t - y.t);
          added.push(k.uid);
        };
        if (o.useAntic !== false && ant) make(ap, (va, vb) => va - ant * (vb - va));
        if (o.useOvershoot !== false && ov) make(op, (va, vb) => vb + ov * (vb - va));
        if (a.oi === 'L') a.oi = 'B';
        if (b.ii === 'L') b.ii = 'B';
      });
      prop.touch();
    });
    return { select: added };
  }, [
    { key: 'useAntic', label: 'Anticipation', type: 'bool', default: true },
    { key: 'antic', label: 'Anticipation %', type: 'number', min: 0, max: 100, step: 1, default: 10 },
    { key: 'anticPos', label: 'Anticipation at % of gap', type: 'number', min: 1, max: 99, step: 1, default: 20 },
    { key: 'useOvershoot', label: 'Overshoot', type: 'bool', default: true },
    { key: 'overshoot', label: 'Overshoot %', type: 'number', min: 0, max: 100, step: 1, default: 15 },
    { key: 'overshootPos', label: 'Overshoot at % of gap', type: 'number', min: 1, max: 99, step: 1, default: 70 },
  ]);

  command('perfectLoop', 'Perfect Loop', 'curve', 'Matches the last key to the first (value and tangents) so the curve cycles seamlessly. Optionally adds a loopOut expression.', (ctx, o) => {
    const hostOps = [];
    ctx.props.forEach((prop) => {
      const ks = prop.keys;
      if (ks.length < 2) return;
      const a = ks[0];
      const b = ks[ks.length - 1];
      const dims = new Set(ctx.items.filter((it) => it.prop === prop).map((it) => it.dim));
      dims.forEach((d) => {
        if (o.match === 'start') a.v[d] = b.v[d];
        else if (o.match === 'average') a.v[d] = b.v[d] = (a.v[d] + b.v[d]) / 2;
        else b.v[d] = a.v[d];
      });
      if (o.tangents !== false) {
        for (let e = 0; e < prop.easeDims; e++) {
          const s = (a.oe[e].s + b.ie[e].s) / 2;
          a.oe[e].s = s;
          b.ie[e].s = s;
          if (a.ii === 'B') a.ie[e].s = s;
          if (b.oi === 'B') b.oe[e].s = s;
        }
        if (a.oi === 'L' || b.ii === 'L') {
          a.oi = 'B';
          b.ii = 'B';
        }
        if (a.sp && b.sp) {
          b.sp.ist = a.sp.ost.map((x) => -x);
          a.sp.sa = false;
          b.sp.sa = false;
        }
      }
      a.ta = false;
      b.ta = false;
      prop.touch();
      if (o.expression && o.expression !== 'none') hostOps.push({ type: 'expression', id: prop.id, text: `loopOut("${o.expression}")` });
    });
    return { hostOps };
  }, [
    { key: 'match', label: 'Match', type: 'select', default: 'end', options: [['end', 'End → start value'], ['start', 'Start → end value'], ['average', 'Average both']] },
    { key: 'tangents', label: 'Match tangents', type: 'bool', default: true },
    { key: 'expression', label: 'Add expression', type: 'select', default: 'none', options: [['none', 'None'], ['cycle', 'loopOut("cycle")'], ['pingpong', 'loopOut("pingpong")'], ['offset', 'loopOut("offset")']] },
  ]);

  command('rangeToLoop', 'Range to Loop', 'curve', "Sets the work area (preview range) and/or composition duration to a multiple of the loops' length (LCM across curves) for seamless playback.", (ctx, o) => {
    const lens = [];
    let start = Infinity;
    ctx.props.forEach((prop) => {
      const ks = prop.keys;
      if (ks.length < 2) return;
      lens.push(Math.round((ks[ks.length - 1].t - ks[0].t) * ctx.fps));
      start = Math.min(start, ks[0].t);
    });
    const valid = lens.filter((x) => x > 0);
    if (!valid.length) return { message: 'Need curves with at least two keys.', error: true };
    let frames = valid.reduce((a, b) => U.lcm(a, b), valid[0]);
    let note = '';
    const maxLen = Math.max(...valid);
    if (frames > maxLen * 8) {
      frames = maxLen;
      note = ' (loop lengths share no small multiple; used the longest)';
    }
    frames *= Math.max(1, Math.round(o.multiplier || 1));
    const dur = frames / ctx.fps;
    const op = { type: 'workArea' };
    const st = o.start === 'zero' ? 0 : start;
    if (o.target !== 'comp') {
      op.start = st;
      op.duration = dur;
    }
    if (o.target === 'comp' || o.target === 'both') op.compDuration = Math.max(st + dur, o.target === 'comp' ? dur : 0);
    return { hostOps: [op], message: `Loop range: ${frames} frames${note}` };
  }, [
    { key: 'target', label: 'Set', type: 'select', default: 'workArea', options: [['workArea', 'Work area (preview)'], ['comp', 'Comp duration'], ['both', 'Both']] },
    { key: 'multiplier', label: 'Multiple of loop', type: 'number', min: 1, max: 64, step: 1, default: 1 },
    { key: 'start', label: 'Start at', type: 'select', default: 'firstKey', options: [['firstKey', 'First key'], ['zero', 'Comp start']] },
  ]);

  command('repeat', 'Repeat', 'keys', 'Repeats the selected keys (or whole curves) N times: cycle, offset (relative) or ping-pong. Can write a loopOut expression instead of baking.', (ctx, o) => {
    const count = Math.max(1, Math.round(o.count || 2));
    const mode = o.mode || 'cycle';
    const added = [];
    const hostOps = [];
    ctx.props.forEach((prop) => {
      const sel = propSel(ctx, prop);
      let idx = selIndices(prop, sel);
      if (idx.length < 2) idx = prop.keys.map((k, i) => i);
      if (idx.length < 2) return;
      if (o.asExpression) {
        hostOps.push({ type: 'expression', id: prop.id, text: `loopOut("${mode}")` });
        return;
      }
      const a = idx[0];
      const b = idx[idx.length - 1];
      const src = prop.keys.slice(a, b + 1).map(M.cloneKey);
      const ta = src[0].t;
      const tb = src[src.length - 1].t;
      const P = tb - ta;
      if (P <= 0) return;
      if (o.ripple !== false) for (let j = b + 1; j < prop.keys.length; j++) prop.keys[j].t += P * count;
      const delta = src[0].v.map((x, d) => src[src.length - 1].v[d] - x);
      for (let r = 1; r <= count; r++) {
        const reversed = mode === 'pingpong' && r % 2 === 1;
        const list = reversed ? src.slice(0, -1).reverse() : src.slice(1);
        list.forEach((sk) => {
          const k = cloneAsNew(sk);
          if (reversed) {
            k.t = tb + (r - 1) * P + (tb - sk.t);
            swapSides(prop, k);
          } else {
            k.t = ta + r * P + (sk.t - ta);
            if (mode === 'offset') k.v = k.v.map((x, d) => x + delta[d] * r);
          }
          prop.keys.push(k);
          added.push(k.uid);
        });
      }
      prop.normalize(ctx.frameDur, new Set(added));
    });
    return { select: added, hostOps };
  }, [
    { key: 'count', label: 'Repeats', type: 'number', min: 1, max: 100, step: 1, default: 2 },
    { key: 'mode', label: 'Mode', type: 'select', default: 'cycle', options: [['cycle', 'Cycle'], ['offset', 'Offset (relative)'], ['pingpong', 'Ping-pong']] },
    { key: 'ripple', label: 'Ripple later keys', type: 'bool', default: true },
    { key: 'asExpression', label: 'As loopOut expression', type: 'bool', default: false },
  ]);

  command('reverse', 'Reverse', 'keys', 'Reverses the selected range. "Keep easing" reverses the values but keeps every ease where it was; "Mirror timing" plays the range backwards.', (ctx, o) => {
    ctx.props.forEach((prop) => {
      const sel = propSel(ctx, prop);
      let idx = selIndices(prop, sel);
      if (idx.length < 2) idx = prop.keys.map((k, i) => i);
      if (idx.length < 2) return;
      const a = idx[0];
      const b = idx[idx.length - 1];
      if (o.mode === 'time') {
        const t0 = prop.keys[a].t;
        const t1 = prop.keys[b].t;
        const moved = new Set();
        for (let i = a; i <= b; i++) {
          const k = prop.keys[i];
          k.t = t0 + t1 - k.t;
          swapSides(prop, k);
          moved.add(k.uid);
        }
        prop.normalize(ctx.frameDur, moved);
        return;
      }
      const before = prop.keys.map(M.cloneKey);
      const dist = (x, y) => (prop.shared ? Math.hypot(...x.map((q, d) => y[d] - q)) : null);
      for (let i = a; i <= b; i++) prop.keys[i].v = before[a + b - i].v.slice();
      if (prop.spatial) {
        for (let i = a; i <= b; i++) {
          const s = before[a + b - i].sp;
          if (s && prop.keys[i].sp) {
            prop.keys[i].sp.ist = s.ost.slice();
            prop.keys[i].sp.ost = s.ist.slice();
            prop.keys[i].sp.sa = false;
          }
        }
      }
      // Keep each segment's normalised ease: scale speeds by the change of the segment's delta.
      for (let i = a; i < b; i++) {
        const k = prop.keys[i];
        const n = prop.keys[i + 1];
        for (let e = 0; e < prop.easeDims; e++) {
          let r;
          if (prop.shared) {
            const o0 = dist(before[i].v, before[i + 1].v);
            r = o0 > 1e-9 ? dist(k.v, n.v) / o0 : 1;
          } else {
            const o0 = before[i + 1].v[e] - before[i].v[e];
            r = Math.abs(o0) > 1e-9 ? (n.v[e] - k.v[e]) / o0 : 0;
          }
          k.oe[e].s = before[i].oe[e].s * r;
          n.ie[e].s = before[i + 1].ie[e].s * r;
        }
      }
      for (let i = a; i <= b; i++) {
        const k = prop.keys[i];
        k.ta = false;
        if (k.tc && i > a && i < b) {
          const same = k.ie.every((e, j) => Math.abs(e.s - k.oe[j].s) < 1e-6 * (1 + Math.abs(e.s)));
          if (!same) k.tc = false;
        }
      }
      prop.touch();
    });
  }, [
    { key: 'mode', label: 'Mode', type: 'select', default: 'values', options: [['values', 'Keep easing (reverse values)'], ['time', 'Mirror timing']] },
  ]);

  const NOISE_TAG = '// Midcurve noise modifier';
  T.NOISE_TAG = NOISE_TAG;

  command('noiseModifier', 'Noise Modifier', 'curve', 'Adds (or removes) a procedural noise modifier as an expression on the property. The result shows as a ghost curve.', (ctx, o) => {
    const hostOps = [];
    let skipped = 0;
    ctx.props.forEach((prop) => {
      const text = (prop.expr && prop.expr.text) || '';
      const ours = text.indexOf(NOISE_TAG) === 0;
      if (o.remove) {
        if (ours) hostOps.push({ type: 'expression', id: prop.id, text: '' });
        return;
      }
      if (text && !ours) {
        skipped++;
        return;
      }
      const f = +(o.freq === undefined ? 2 : o.freq);
      const amp = +(o.amp === undefined ? 10 : o.amp);
      const oct = Math.max(1, Math.round(o.octaves || 1));
      const seed = Math.round(o.seed || 1);
      hostOps.push({
        type: 'expression',
        id: prop.id,
        text: `${NOISE_TAG}\nseedRandom(${seed}, false);\nwiggle(${f}, ${amp}, ${oct}, 0.5);`,
      });
    });
    return { hostOps, message: skipped ? `Skipped ${skipped} propert${skipped === 1 ? 'y' : 'ies'} that already ha${skipped === 1 ? 's' : 've'} an expression` : '' };
  }, [
    { key: 'freq', label: 'Frequency (Hz)', type: 'number', min: 0, max: 60, step: 0.1, default: 2 },
    { key: 'amp', label: 'Amplitude', type: 'number', min: 0, step: 1, default: 10 },
    { key: 'octaves', label: 'Octaves', type: 'number', min: 1, max: 8, step: 1, default: 1 },
    { key: 'seed', label: 'Seed', type: 'seed', default: 1 },
    { key: 'remove', label: 'Remove modifier', type: 'bool', default: false },
  ]);

  T.defaults = (id) => {
    const o = {};
    (tools[id].options || []).forEach((op) => (o[op.key] = op.default));
    return o;
  };

  T.SLIDERS = ['tween', 'blendNeighbor', 'blendFrame', 'ease', 'amplify', 'smooth', 'noiseWave', 'arcs', 'overlap', 'reduce', 'randomize', 'blendBuffer'];
  T.COMMANDS = ['align', 'distribute', 'divide', 'fade', 'flattenHolds', 'hold', 'mirror', 'offset', 'overshoots', 'perfectLoop', 'rangeToLoop', 'repeat', 'reverse', 'noiseModifier'];

  AT.Tools = T;
})((globalThis.AT = globalThis.AT || {}));
