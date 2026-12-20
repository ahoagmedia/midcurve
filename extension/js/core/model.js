/*
 * Midcurve — curve model.
 *
 * Mirrors After Effects' keyframe data model:
 *   - A Prop owns keys; every key has a time (seconds) and a value array (one entry per dimension).
 *   - Temporal ease is stored per "ease dimension". TwoD/ThreeD (non-spatial) props have one ease per
 *     dimension ("independent"); OneD has one; spatial props and colours have ONE shared ease for all
 *     dimensions ("shared"), applied to progress along the spatial path (or the straight colour path).
 *   - An AE ease (speed, influence%) maps to a cubic Bezier in (time, value) space:
 *       out handle = (t + inf/100 * dt, v + speed * inf/100 * dt)
 *       in handle  = (t - inf/100 * dt, v - speed * inf/100 * dt)
 *     which is what the AE value graph draws for independent dimensions.
 */
(function (AT) {
  'use strict';

  const U = AT.U;
  const B = AT.Bezier;

  const M = {};
  M.DEFAULT_INF = 100 / 6;
  M.MIN_INF = 0.1;
  M.MAX_INF = 100;

  let uidSeq = 1;
  M.newUid = () => 'k' + uidSeq++;

  M.ease = (s, i) => ({ s: s || 0, i: U.clamp(i === undefined ? M.DEFAULT_INF : i, M.MIN_INF, M.MAX_INF) });
  M.clampInf = (i) => U.clamp(isFinite(i) ? i : M.DEFAULT_INF, M.MIN_INF, M.MAX_INF);

  M.cloneKey = (k) => ({
    uid: k.uid,
    t: k.t,
    v: k.v.slice(),
    ii: k.ii,
    oi: k.oi,
    ie: k.ie.map((e) => ({ s: e.s, i: e.i })),
    oe: k.oe.map((e) => ({ s: e.s, i: e.i })),
    tc: k.tc,
    ta: k.ta,
    sp: k.sp
      ? { ist: k.sp.ist.slice(), ost: k.sp.ost.slice(), sc: k.sp.sc, sa: k.sp.sa, rov: k.sp.rov }
      : null,
    lbl: k.lbl || 0,
    src: k.src || 0,
  });

  /** Create a fresh key (used when inserting). */
  M.makeKey = (prop, t, v) => {
    const k = {
      uid: M.newUid(),
      t: t,
      v: v.slice(),
      ii: 'B',
      oi: 'B',
      ie: [],
      oe: [],
      tc: true,
      ta: false,
      sp: null,
      lbl: 0,
      src: 0,
    };
    for (let e = 0; e < prop.easeDims; e++) {
      k.ie.push(M.ease(0));
      k.oe.push(M.ease(0));
    }
    if (prop.spatial) {
      const z = v.map(() => 0);
      k.sp = { ist: z.slice(), ost: z.slice(), sc: true, sa: false, rov: false };
    }
    return k;
  };

  function keyFromHost(hk) {
    const k = {
      uid: M.newUid(),
      t: hk.t,
      v: Array.isArray(hk.v) ? hk.v.slice() : [hk.v],
      ii: hk.ii,
      oi: hk.oi,
      ie: hk.ie.map((e) => ({ s: e[0], i: e[1] })),
      oe: hk.oe.map((e) => ({ s: e[0], i: e[1] })),
      tc: !!hk.tc,
      ta: !!hk.ta,
      sp: hk.sp
        ? { ist: hk.sp.ist.slice(), ost: hk.sp.ost.slice(), sc: !!hk.sp.sc, sa: !!hk.sp.sa, rov: !!hk.sp.rov }
        : null,
      lbl: hk.lbl || 0,
      src: hk.i || 0,
      hostSel: !!hk.sel,
    };
    return k;
  }

  const META_FIELDS = [
    'id', 'name', 'matchName', 'layerName', 'layerIndex', 'layerId', 'layerLabel', 'compId', 'path', 'type',
    'dims', 'easeDims', 'spatial', 'threeD', 'units', 'expr', 'ghost', 'val', 'hasMin', 'hasMax', 'minValue',
    'maxValue', 'separated', 'groupName',
  ];

  class Prop {
    constructor(d) {
      if (!d) return;
      META_FIELDS.forEach((f) => {
        if (d[f] !== undefined) this[f] = d[f];
      });
      this.val = d.val === undefined ? [0] : Array.isArray(d.val) ? d.val.slice() : [d.val];
      this.dims = d.dims || this.val.length;
      this.easeDims = d.easeDims || 1;
      this.expr = d.expr || { enabled: false, text: '', error: '' };
      this.keys = (d.keys || []).map(keyFromHost);
      this.version = 1;
      this._cache = null;
    }

    /** Clone metadata with a different key list (buffers, originals, previews). */
    withKeys(keys) {
      const p = new Prop();
      META_FIELDS.forEach((f) => {
        if (this[f] !== undefined) p[f] = this[f];
      });
      p.val = this.val;
      p.dims = this.dims;
      p.easeDims = this.easeDims;
      p.keys = keys.map(M.cloneKey);
      p.version = 1;
      p._cache = null;
      return p;
    }

    get shared() {
      return this.dims > 1 && this.easeDims === 1;
    }

    /** Ease index used by a given value dimension. */
    ei(dim) {
      return this.shared ? 0 : Math.min(dim, this.easeDims - 1);
    }

    touch() {
      this.version++;
      this._cache = null;
    }

    snapshot() {
      return this.keys.map(M.cloneKey);
    }

    restore(snap) {
      this.keys = snap.map(M.cloneKey);
      this.touch();
    }

    indexOfUid(uid) {
      for (let i = 0; i < this.keys.length; i++) if (this.keys[i].uid === uid) return i;
      return -1;
    }

    keyByUid(uid) {
      const i = this.indexOfUid(uid);
      return i < 0 ? null : this.keys[i];
    }

    /** Largest key index i with keys[i].t <= t (or -1). */
    segIndex(t) {
      const k = this.keys;
      let lo = 0;
      let hi = k.length - 1;
      if (hi < 0 || t < k[0].t) return -1;
      if (t >= k[hi].t) return hi;
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (k[m].t <= t) lo = m;
        else hi = m;
      }
      return lo;
    }

    /** Independent-dimension segment as a (time,value) cubic, or {hold}. */
    seg(i, dim) {
      const a = this.keys[i];
      const b = this.keys[i + 1];
      const dt = b.t - a.t;
      const y0 = a.v[dim];
      const y3 = b.v[dim];
      if (a.oi === 'H') return { hold: true, x: [a.t, a.t, b.t, b.t], y: [y0, y0, y0, y0] };
      const slope = dt > 0 ? (y3 - y0) / dt : 0;
      const e = this.ei(dim);
      let h1;
      let s1;
      let h2;
      let s2;
      if (a.oi === 'B') {
        h1 = (a.oe[e].i / 100) * dt;
        s1 = a.oe[e].s;
      } else {
        h1 = dt / 3;
        s1 = slope;
      }
      if (b.ii === 'B') {
        h2 = (b.ie[e].i / 100) * dt;
        s2 = b.ie[e].s;
      } else {
        h2 = dt / 3;
        s2 = slope;
      }
      return {
        hold: false,
        linear: a.oi === 'L' && b.ii !== 'B',
        x: [a.t, a.t + h1, b.t - h2, b.t],
        y: [y0, y0 + s1 * h1, y3 - s2 * h2, y3],
      };
    }

    /** Shared-ease segment: progress curve along a path (spatial Bezier or straight line). */
    sharedSeg(i) {
      if (!this._cache) this._cache = {};
      const ck = 's' + i;
      if (this._cache[ck]) return this._cache[ck];
      const a = this.keys[i];
      const b = this.keys[i + 1];
      const dt = b.t - a.t;
      let pts;
      if (this.spatial && a.sp && b.sp) {
        pts = [a.v, a.v.map((x, d) => x + (a.sp.ost[d] || 0)), b.v.map((x, d) => x + (b.sp.ist[d] || 0)), b.v];
      } else {
        pts = [a.v, a.v.map((x, d) => x + (b.v[d] - x) / 3), a.v.map((x, d) => x + ((b.v[d] - x) * 2) / 3), b.v];
      }
      const lut = B.arcLUT(pts, 64);
      const L = lut.total;
      let res;
      if (a.oi === 'H') {
        res = { hold: true, pts, lut, L, x: [a.t, a.t, b.t, b.t], y: [0, 0, 0, 0] };
      } else {
        const avg = dt > 0 ? L / dt : 0;
        let h1;
        let s1;
        let h2;
        let s2;
        if (a.oi === 'B') {
          h1 = (a.oe[0].i / 100) * dt;
          s1 = a.oe[0].s;
        } else {
          h1 = dt / 3;
          s1 = avg;
        }
        if (b.ii === 'B') {
          h2 = (b.ie[0].i / 100) * dt;
          s2 = b.ie[0].s;
        } else {
          h2 = dt / 3;
          s2 = avg;
        }
        res = { hold: false, pts, lut, L, x: [a.t, a.t + h1, b.t - h2, b.t], y: [0, s1 * h1, L - s2 * h2, L] };
      }
      this._cache[ck] = res;
      return res;
    }

    /** Value vector at time t (pre-expression). */
    valueVec(t) {
      const n = this.keys.length;
      if (n === 0) return this.val.slice();
      if (t <= this.keys[0].t) return this.keys[0].v.slice();
      if (t >= this.keys[n - 1].t) return this.keys[n - 1].v.slice();
      const i = this.segIndex(t);
      if (this.shared) {
        const s = this.sharedSeg(i);
        if (s.hold) return this.keys[i].v.slice();
        const u = B.solveX(s.x[0], s.x[1], s.x[2], s.x[3], t);
        const dist = B.ev(s.y[0], s.y[1], s.y[2], s.y[3], u);
        if (s.L < 1e-9) return this.keys[i].v.slice();
        return B.evN(s.pts, B.paramAtLength(s.lut, U.clamp(dist, 0, s.L)));
      }
      const out = [];
      for (let d = 0; d < this.dims; d++) out[d] = this._valueInSeg(i, d, t);
      return out;
    }

    _valueInSeg(i, dim, t) {
      const s = this.seg(i, dim);
      if (s.hold) return s.y[0];
      const u = B.solveX(s.x[0], s.x[1], s.x[2], s.x[3], t);
      return B.ev(s.y[0], s.y[1], s.y[2], s.y[3], u);
    }

    value(t, dim) {
      const n = this.keys.length;
      if (n === 0) return this.val[dim];
      if (t <= this.keys[0].t) return this.keys[0].v[dim];
      if (t >= this.keys[n - 1].t) return this.keys[n - 1].v[dim];
      if (this.shared) return this.valueVec(t)[dim];
      return this._valueInSeg(this.segIndex(t), dim, t);
    }

    /** Derivative dv/dt of one dimension (numerical for shared props). */
    slope(t, dim) {
      const n = this.keys.length;
      if (n < 2 || t < this.keys[0].t || t > this.keys[n - 1].t) return 0;
      if (this.shared) {
        const h = 1e-4;
        return (this.value(t + h, dim) - this.value(t - h, dim)) / (2 * h);
      }
      let i = this.segIndex(t);
      if (i >= n - 1) i = n - 2;
      const s = this.seg(i, dim);
      if (s.hold) return 0;
      const u = B.solveX(s.x[0], s.x[1], s.x[2], s.x[3], t);
      const dx = B.d1(s.x[0], s.x[1], s.x[2], s.x[3], u);
      const dy = B.d1(s.y[0], s.y[1], s.y[2], s.y[3], u);
      return Math.abs(dx) < 1e-12 ? 0 : dy / dx;
    }

    /** Speed-graph value: signed velocity for independent dims, path speed for shared props. */
    speed(t, dim) {
      const n = this.keys.length;
      if (n < 2 || t < this.keys[0].t || t > this.keys[n - 1].t) return 0;
      if (!this.shared) return this.slope(t, dim);
      let i = this.segIndex(t);
      if (i >= n - 1) i = n - 2;
      const s = this.sharedSeg(i);
      if (s.hold) return 0;
      const u = B.solveX(s.x[0], s.x[1], s.x[2], s.x[3], t);
      const dx = B.d1(s.x[0], s.x[1], s.x[2], s.x[3], u);
      const dy = B.d1(s.y[0], s.y[1], s.y[2], s.y[3], u);
      return Math.abs(dx) < 1e-12 ? 0 : dy / dx;
    }

    /** Sampled speed polyline [[t, speed]...] for segment i. */
    speedSamples(i, dim, n) {
      const out = [];
      const a = this.keys[i];
      const b = this.keys[i + 1];
      if (a.oi === 'H') return [[a.t, 0], [b.t, 0]];
      const s = this.shared ? this.sharedSeg(i) : this.seg(i, dim);
      for (let j = 0; j <= n; j++) {
        const u = j / n;
        const dx = B.d1(s.x[0], s.x[1], s.x[2], s.x[3], u);
        const dy = B.d1(s.y[0], s.y[1], s.y[2], s.y[3], u);
        const t = B.ev(s.x[0], s.x[1], s.x[2], s.x[3], u);
        let sp;
        if (Math.abs(dx) < 1e-9) {
          // Degenerate end (influence ~0): use the ease speed directly.
          sp = j === 0 ? this.outSpeed(i, dim) : this.inSpeed(i + 1, dim);
        } else sp = dy / dx;
        out.push([t, sp]);
      }
      return out;
    }

    /** Sampled value polyline for shared props. */
    valueSamples(i, dim, n) {
      const out = [];
      const a = this.keys[i];
      const b = this.keys[i + 1];
      for (let j = 0; j <= n; j++) {
        const t = a.t + ((b.t - a.t) * j) / n;
        out.push([t, j === n ? (a.oi === 'H' ? a.v[dim] : b.v[dim]) : this.value(t, dim)]);
      }
      if (a.oi === 'H') out.push([b.t, b.v[dim]]);
      return out;
    }

    /** Average speed of segment i (dim for independent, path length for shared). */
    avgSpeed(i, dim) {
      const a = this.keys[i];
      const b = this.keys[i + 1];
      const dt = b.t - a.t;
      if (dt <= 0) return 0;
      if (this.shared) return this.sharedSeg(i).L / dt;
      return (b.v[dim] - a.v[dim]) / dt;
    }

    inSpeed(i, dim) {
      if (i <= 0) return null;
      const k = this.keys[i];
      if (this.keys[i - 1].oi === 'H') return 0;
      if (k.ii === 'B') return k.ie[this.ei(dim)].s;
      return this.avgSpeed(i - 1, dim);
    }

    outSpeed(i, dim) {
      if (i >= this.keys.length - 1) return null;
      const k = this.keys[i];
      if (k.oi === 'H') return 0;
      if (k.oi === 'B') return k.oe[this.ei(dim)].s;
      return this.avgSpeed(i, dim);
    }

    /** Value-graph handle endpoint for independent dims; null when not applicable. */
    handlePoint(i, dim, side) {
      if (this.shared) return null;
      const k = this.keys[i];
      const e = this.ei(dim);
      if (side === 'out') {
        if (i >= this.keys.length - 1 || k.oi !== 'B') return null;
        const dt = this.keys[i + 1].t - k.t;
        const h = (k.oe[e].i / 100) * dt;
        return { t: k.t + h, v: k.v[dim] + k.oe[e].s * h };
      }
      if (i <= 0 || k.ii !== 'B' || this.keys[i - 1].oi === 'H') return null;
      const dt = k.t - this.keys[i - 1].t;
      const h = (k.ie[e].i / 100) * dt;
      return { t: k.t - h, v: k.v[dim] - k.ie[e].s * h };
    }

    /** Speed-graph handle endpoint (time extent = influence, height = speed). */
    speedHandlePoint(i, dim, side) {
      const k = this.keys[i];
      const e = this.ei(dim);
      if (side === 'out') {
        if (i >= this.keys.length - 1 || k.oi !== 'B') return null;
        const dt = this.keys[i + 1].t - k.t;
        return { t: k.t + (k.oe[e].i / 100) * dt, v: k.oe[e].s };
      }
      if (i <= 0 || k.ii !== 'B' || this.keys[i - 1].oi === 'H') return null;
      const dt = k.t - this.keys[i - 1].t;
      return { t: k.t - (k.ie[e].i / 100) * dt, v: k.ie[e].s };
    }

    _segDt(i, side) {
      const k = this.keys[i];
      return side === 'out' ? this.keys[i + 1].t - k.t : k.t - this.keys[i - 1].t;
    }

    /**
     * Move a value-graph handle to (t, v).
     * mode: 'free' | 'weight' (keep speed, change influence) | 'angle' (keep influence, change speed)
     * breakTangent: true to un-link the opposite handle.
     */
    setHandle(i, dim, side, t, v, mode, breakTangent) {
      const k = this.keys[i];
      const e = this.ei(dim);
      const dt = this._segDt(i, side);
      if (!(dt > 0)) return;
      const ease = side === 'out' ? k.oe[e] : k.ie[e];
      const hmin = (M.MIN_INF / 100) * dt;
      const rawH = side === 'out' ? t - k.t : k.t - t;
      const h = U.clamp(rawH, hmin, dt);
      const dv = side === 'out' ? v - k.v[dim] : k.v[dim] - v;
      if (mode !== 'angle') ease.i = (h / dt) * 100;
      if (mode !== 'weight') {
        const hh = mode === 'angle' ? Math.max(Math.abs(rawH), hmin) : h;
        ease.s = dv / hh;
      }
      ease.i = M.clampInf(ease.i);
      this._afterHandleEdit(i, dim, side, breakTangent);
    }

    /** Set a handle from speed-graph coordinates. */
    setSpeedHandle(i, dim, side, t, speed, breakTangent) {
      const k = this.keys[i];
      const e = this.ei(dim);
      const dt = this._segDt(i, side);
      if (!(dt > 0)) return;
      const ease = side === 'out' ? k.oe[e] : k.ie[e];
      const h = side === 'out' ? t - k.t : k.t - t;
      ease.i = M.clampInf((h / dt) * 100);
      ease.s = this.shared ? Math.max(0, speed) : speed;
      this._afterHandleEdit(i, dim, side, breakTangent);
    }

    _afterHandleEdit(i, dim, side, breakTangent) {
      const k = this.keys[i];
      const e = this.ei(dim);
      k.ta = false;
      if (side === 'out') k.oi = 'B';
      else k.ii = 'B';
      if (breakTangent) k.tc = false;
      if (k.tc) {
        const src = side === 'out' ? k.oe[e] : k.ie[e];
        const dst = side === 'out' ? k.ie[e] : k.oe[e];
        dst.s = src.s;
      }
      this.touch();
    }

    /**
     * Copy key i's ease on `side` (and the opposite side when the key is continuous) from srcDim to
     * the other dimensions in `dims`. Speeds are scaled by each dimension's average speed over the
     * segment, so every dimension gets the same ease shape: e.g. Scale X and Y stay proportional.
     */
    linkEase(i, srcDim, side, dims) {
      if (this.shared) return;
      const k = this.keys[i];
      const sides = k.tc ? ['in', 'out'] : [side];
      const se = this.ei(srcDim);
      const hasSeg = (sd) => (sd === 'out' ? i < this.keys.length - 1 : i > 0);
      const segOf = (sd) => (sd === 'out' ? i : i - 1);
      dims.forEach((d) => {
        const e = this.ei(d);
        if (d === srcDim || e === se) return;
        // One scale factor (from the edited side) for both sides keeps continuous keys continuous.
        let factor = null;
        if (hasSeg(side)) {
          const sa = this.avgSpeed(segOf(side), srcDim);
          if (Math.abs(sa) > 1e-9) factor = this.avgSpeed(segOf(side), d) / sa;
        }
        sides.forEach((sd) => {
          if (!hasSeg(sd)) return;
          const list = sd === 'out' ? k.oe : k.ie;
          const src = list[se];
          const dst = list[e];
          dst.i = src.i;
          if (factor !== null) dst.s = src.s * factor;
          else {
            const sa = this.avgSpeed(segOf(sd), srcDim);
            const avg = this.avgSpeed(segOf(sd), d);
            if (Math.abs(sa) > 1e-9) dst.s = (src.s / sa) * avg;
            else if (Math.abs(avg) <= 1e-9) dst.s = src.s;
          }
        });
      });
      this.touch();
    }

    /**
     * Insert a key at time t preserving the curve's shape (de Casteljau split of the
     * temporal Bezier, and of the spatial path for spatial props). Returns the key.
     */
    insertKey(t) {
      const n = this.keys.length;
      for (let j = 0; j < n; j++) if (Math.abs(this.keys[j].t - t) < 1e-6) return this.keys[j];
      if (n === 0) {
        const k = M.makeKey(this, t, this.val);
        this.keys.push(k);
        this.touch();
        return k;
      }
      if (t < this.keys[0].t || t > this.keys[n - 1].t) {
        const ref = t < this.keys[0].t ? this.keys[0] : this.keys[n - 1];
        const k = M.makeKey(this, t, ref.v);
        if (this.spatial) k.sp = { ist: ref.v.map(() => 0), ost: ref.v.map(() => 0), sc: true, sa: false, rov: false };
        if (t < this.keys[0].t) this.keys.unshift(k);
        else this.keys.push(k);
        this.touch();
        return k;
      }
      const i = this.segIndex(t);
      const a = this.keys[i];
      const b = this.keys[i + 1];
      const nk = M.makeKey(this, t, a.v);
      const dt1 = t - a.t;
      const dt2 = b.t - t;
      const easeFrom = (px, py, j0, j1, dt) => {
        const dx = px[j1] - px[j0];
        const dy = py[j1] - py[j0];
        const h = Math.abs(dx);
        return { s: h > 1e-12 ? dy / dx : 0, i: M.clampInf((h / dt) * 100) };
      };
      if (a.oi === 'H') {
        nk.v = a.v.slice();
        nk.ii = 'H';
        nk.oi = 'H';
        nk.tc = false;
      } else if (this.shared) {
        const s = this.sharedSeg(i);
        const u = B.solveX(s.x[0], s.x[1], s.x[2], s.x[3], t);
        const sx = B.split1(s.x[0], s.x[1], s.x[2], s.x[3], u);
        const sy = B.split1(s.y[0], s.y[1], s.y[2], s.y[3], u);
        const dist = sy[0][3];
        if (a.oi === 'B') a.oe[0] = easeFrom(sx[0], sy[0], 0, 1, dt1);
        nk.ie[0] = easeFrom(sx[0], sy[0], 3, 2, dt1);
        nk.oe[0] = easeFrom(sx[1], sy[1], 0, 1, dt2);
        nk.ie[0].s = Math.abs(nk.ie[0].s);
        nk.oe[0].s = Math.abs(nk.oe[0].s);
        if (b.ii === 'B') b.ie[0] = easeFrom(sx[1], sy[1], 3, 2, dt2);
        const w = s.L > 1e-9 ? B.paramAtLength(s.lut, dist) : 0;
        const parts = B.splitN(s.pts, w);
        nk.v = parts[0][3].slice();
        if (this.spatial && a.sp && b.sp) {
          a.sp.ost = parts[0][1].map((x, d) => x - parts[0][0][d]);
          a.sp.sa = false;
          nk.sp = {
            ist: parts[0][2].map((x, d) => x - parts[0][3][d]),
            ost: parts[1][1].map((x, d) => x - parts[1][0][d]),
            sc: true,
            sa: false,
            rov: false,
          };
          b.sp.ist = parts[1][2].map((x, d) => x - parts[1][3][d]);
          b.sp.sa = false;
        }
        if (a.oi === 'L' && b.ii === 'L') {
          nk.ii = 'L';
          nk.oi = 'L';
        }
      } else {
        for (let d = 0; d < this.dims; d++) {
          const s = this.seg(i, d);
          const u = B.solveX(s.x[0], s.x[1], s.x[2], s.x[3], t);
          const sx = B.split1(s.x[0], s.x[1], s.x[2], s.x[3], u);
          const sy = B.split1(s.y[0], s.y[1], s.y[2], s.y[3], u);
          const e = this.ei(d);
          nk.v[d] = sy[0][3];
          if (a.oi === 'B') a.oe[e] = easeFrom(sx[0], sy[0], 0, 1, dt1);
          nk.ie[e] = easeFrom(sx[0], sy[0], 3, 2, dt1);
          nk.oe[e] = easeFrom(sx[1], sy[1], 0, 1, dt2);
          if (b.ii === 'B') b.ie[e] = easeFrom(sx[1], sy[1], 3, 2, dt2);
        }
        if (a.oi === 'L' && b.ii === 'L') {
          nk.ii = 'L';
          nk.oi = 'L';
        }
      }
      a.ta = false;
      b.ta = false;
      this.keys.splice(i + 1, 0, nk);
      this.touch();
      return nk;
    }

    /** Remove keys by uid. */
    removeKeys(uids) {
      const set = uids instanceof Set ? uids : new Set(uids);
      const before = this.keys.length;
      this.keys = this.keys.filter((k) => !set.has(k.uid));
      if (this.keys.length !== before) this.touch();
    }

    /**
     * Sort keys by time and resolve keys landing on the same frame. Keys whose uid is in
     * `prefer` win collisions (the keys the user is moving replace what they land on).
     */
    normalize(frameDur, prefer) {
      const tol = (frameDur || 1 / 30) * 0.5 - 1e-6;
      this.keys.sort((a, b) => a.t - b.t);
      const out = [];
      for (const k of this.keys) {
        const last = out[out.length - 1];
        if (last && Math.abs(k.t - last.t) < tol) {
          const keepNew = prefer && prefer.has(k.uid) && !prefer.has(last.uid);
          if (keepNew) out[out.length - 1] = k;
          continue;
        }
        out.push(k);
      }
      // Clamp influences after time edits (they are relative, so always valid) and drop invalid holds.
      for (const k of out) {
        k.ie.forEach((e) => (e.i = M.clampInf(e.i)));
        k.oe.forEach((e) => (e.i = M.clampInf(e.i)));
      }
      const removed = this.keys.length - out.length;
      this.keys = out;
      this.touch();
      return removed;
    }

    /** Bounds of a dimension (value or speed mode) in [t0,t1]; includes Bezier overshoot. */
    bounds(dim, mode) {
      const n = this.keys.length;
      if (n === 0) return { tMin: 0, tMax: 0, vMin: this.val[dim], vMax: this.val[dim] };
      let vMin = Infinity;
      let vMax = -Infinity;
      const add = (v) => {
        if (v < vMin) vMin = v;
        if (v > vMax) vMax = v;
      };
      if (mode === 'speed') {
        add(0);
        for (let i = 0; i < n - 1; i++) this.speedSamples(i, dim, 24).forEach((p) => add(p[1]));
      } else {
        this.keys.forEach((k) => add(k.v[dim]));
        for (let i = 0; i < n - 1; i++) {
          if (this.shared) this.valueSamples(i, dim, 24).forEach((p) => add(p[1]));
          else {
            const s = this.seg(i, dim);
            const r = B.range1(s.y[0], s.y[1], s.y[2], s.y[3]);
            add(r[0]);
            add(r[1]);
          }
        }
      }
      return { tMin: this.keys[0].t, tMax: this.keys[n - 1].t, vMin, vMax };
    }

    /** Payload for host.applyKeys. `selUids` (optional) marks the keys selected in the panel. */
    toHost(selUids) {
      const oneD = this.type === 'OneD' || this.dims === 1;
      return {
        id: this.id,
        keys: this.keys.map((k) => ({
          t: k.t,
          v: oneD ? k.v[0] : k.v.slice(),
          ii: k.ii,
          oi: k.oi,
          ie: k.ie.map((e) => [e.s, M.clampInf(e.i)]),
          oe: k.oe.map((e) => [e.s, M.clampInf(e.i)]),
          tc: !!k.tc,
          ta: !!k.ta,
          src: k.src || 0,
          sp: k.sp ? { ist: k.sp.ist, ost: k.sp.ost, sc: !!k.sp.sc, sa: !!k.sp.sa, rov: !!k.sp.rov } : null,
          lbl: k.lbl || 0,
          sel: selUids ? selUids.has(k.uid) : undefined,
        })),
      };
    }
  }

  function valueRange(prop, dim) {
    let lo = Infinity;
    let hi = -Infinity;
    prop.keys.forEach((k) => {
      lo = Math.min(lo, k.v[dim]);
      hi = Math.max(hi, k.v[dim]);
    });
    return hi - lo > 1e-9 ? hi - lo : 1;
  }

  /**
   * Give dst key `di` (dimension ddim) the same ease shape on `side` as src key `si` (dimension sdim):
   * the same influence, and the speed scaled from the source segment's average speed to the
   * destination's. Lets one handle drag orchestrate easing across different properties/values.
   */
  M.matchEase = (src, si, sdim, side, dst, di, ddim, breakTangent) => {
    const hasSeg = (p, i) => (side === 'out' ? i < p.keys.length - 1 : i > 0);
    if (!hasSeg(src, si) || !hasSeg(dst, di)) return false;
    const sk = src.keys[si];
    const dk = dst.keys[di];
    const se = src.ei(sdim);
    const de = dst.ei(ddim);
    const sEase = (side === 'out' ? sk.oe : sk.ie)[se];
    const dEase = (side === 'out' ? dk.oe : dk.ie)[de];
    const sAvg = src.avgSpeed(side === 'out' ? si : si - 1, sdim);
    const dAvg = dst.avgSpeed(side === 'out' ? di : di - 1, ddim);
    dEase.i = M.clampInf(sEase.i);
    if (Math.abs(sAvg) > 1e-9) dEase.s = (sEase.s / sAvg) * dAvg;
    else if (Math.abs(dAvg) <= 1e-9) dEase.s = sEase.s * (valueRange(dst, ddim) / valueRange(src, sdim));
    if (dst.shared) dEase.s = Math.max(0, dEase.s);
    if (side === 'out') {
      if (dk.oi !== 'H') dk.oi = 'B';
    } else dk.ii = 'B';
    dk.ta = false;
    if (breakTangent) dk.tc = false;
    if (dk.tc) (side === 'out' ? dk.ie : dk.oe)[de].s = dEase.s;
    dst.touch();
    return true;
  };

  M.Prop = Prop;
  M.keyFromHost = keyFromHost;

  /** Channel = one drawable dimension of a prop. */
  M.chanId = (propId, dim) => propId + '#' + dim;
  M.parseChanId = (cid) => {
    const p = cid.lastIndexOf('#');
    return { propId: cid.slice(0, p), dim: +cid.slice(p + 1) };
  };

  M.DIM_LABELS = {
    1: [''],
    2: ['X', 'Y'],
    3: ['X', 'Y', 'Z'],
    4: ['R', 'G', 'B', 'A'],
  };

  AT.Model = M;
})((globalThis.AT = globalThis.AT || {}));
