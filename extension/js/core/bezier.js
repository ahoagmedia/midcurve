/*
 * Midcurve — cubic Bezier helpers (scalar, 2D time/value segments and N-D paths).
 */
(function (AT) {
  'use strict';

  const B = {};

  /** Scalar cubic Bezier at parameter u. */
  B.ev = (p0, p1, p2, p3, u) => {
    const v = 1 - u;
    return v * v * v * p0 + 3 * v * v * u * p1 + 3 * v * u * u * p2 + u * u * u * p3;
  };

  /** First derivative d/du. */
  B.d1 = (p0, p1, p2, p3, u) => {
    const v = 1 - u;
    return 3 * v * v * (p1 - p0) + 6 * v * u * (p2 - p1) + 3 * u * u * (p3 - p2);
  };

  /**
   * Solve x(u) = x for a cubic that is monotonic in x (AE temporal segments always are,
   * because both handle offsets lie inside the segment's time span).
   */
  B.solveX = (x0, x1, x2, x3, x) => {
    if (x <= x0) return 0;
    if (x >= x3) return 1;
    let lo = 0;
    let hi = 1;
    let u = (x - x0) / (x3 - x0);
    for (let i = 0; i < 12; i++) {
      const f = B.ev(x0, x1, x2, x3, u) - x;
      if (Math.abs(f) < 1e-10) return u;
      if (f > 0) hi = u;
      else lo = u;
      const d = B.d1(x0, x1, x2, x3, u);
      let n = d !== 0 ? u - f / d : -1;
      if (!(n > lo && n < hi)) n = (lo + hi) / 2;
      u = n;
    }
    for (let i = 0; i < 40; i++) {
      const f = B.ev(x0, x1, x2, x3, u) - x;
      if (Math.abs(f) < 1e-11) break;
      if (f > 0) hi = u;
      else lo = u;
      u = (lo + hi) / 2;
    }
    return u;
  };

  /** de Casteljau split of a scalar cubic: returns [[a0..a3],[b0..b3]]. */
  B.split1 = (p0, p1, p2, p3, u) => {
    const p01 = p0 + (p1 - p0) * u;
    const p12 = p1 + (p2 - p1) * u;
    const p23 = p2 + (p3 - p2) * u;
    const p012 = p01 + (p12 - p01) * u;
    const p123 = p12 + (p23 - p12) * u;
    const s = p012 + (p123 - p012) * u;
    return [
      [p0, p01, p012, s],
      [s, p123, p23, p3],
    ];
  };

  /** Split an N-D cubic (array of 4 points, each an array). */
  B.splitN = (pts, u) => {
    const dims = pts[0].length;
    const L = [[], [], [], []];
    const R = [[], [], [], []];
    for (let d = 0; d < dims; d++) {
      const r = B.split1(pts[0][d], pts[1][d], pts[2][d], pts[3][d], u);
      for (let i = 0; i < 4; i++) {
        L[i][d] = r[0][i];
        R[i][d] = r[1][i];
      }
    }
    return [L, R];
  };

  B.evN = (pts, u) => {
    const out = [];
    for (let d = 0; d < pts[0].length; d++) out[d] = B.ev(pts[0][d], pts[1][d], pts[2][d], pts[3][d], u);
    return out;
  };

  /** Parameters in (0,1) where the scalar cubic has zero derivative (local extrema). */
  B.extremaParams = (p0, p1, p2, p3) => {
    const a = 3 * (-p0 + 3 * p1 - 3 * p2 + p3);
    const b = 6 * (p0 - 2 * p1 + p2);
    const c = 3 * (p1 - p0);
    const out = [];
    if (Math.abs(a) < 1e-12) {
      if (Math.abs(b) > 1e-12) out.push(-c / b);
    } else {
      const disc = b * b - 4 * a * c;
      if (disc >= 0) {
        const sq = Math.sqrt(disc);
        out.push((-b + sq) / (2 * a), (-b - sq) / (2 * a));
      }
    }
    return out.filter((u) => u > 0 && u < 1);
  };

  /** Min/max of a scalar cubic over [0,1]. */
  B.range1 = (p0, p1, p2, p3) => {
    let lo = Math.min(p0, p3);
    let hi = Math.max(p0, p3);
    B.extremaParams(p0, p1, p2, p3).forEach((u) => {
      const v = B.ev(p0, p1, p2, p3, u);
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    });
    return [lo, hi];
  };

  /** Arc-length lookup table for an N-D cubic path. */
  B.arcLUT = (pts, n) => {
    const N = n || 48;
    const lens = [0];
    let prev = pts[0];
    let total = 0;
    for (let i = 1; i <= N; i++) {
      const p = B.evN(pts, i / N);
      let d2 = 0;
      for (let d = 0; d < p.length; d++) d2 += (p[d] - prev[d]) * (p[d] - prev[d]);
      total += Math.sqrt(d2);
      lens.push(total);
      prev = p;
    }
    return { lens, total, n: N };
  };

  /** Path parameter u for a distance s along the path (linear inside LUT cells). */
  B.paramAtLength = (lut, s) => {
    if (s <= 0) return 0;
    if (s >= lut.total) return 1;
    let lo = 0;
    let hi = lut.n;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (lut.lens[m] < s) lo = m;
      else hi = m;
    }
    const a = lut.lens[lo];
    const b = lut.lens[hi];
    const f = b > a ? (s - a) / (b - a) : 0;
    return (lo + f) / lut.n;
  };

  AT.Bezier = B;
})((globalThis.AT = globalThis.AT || {}));
