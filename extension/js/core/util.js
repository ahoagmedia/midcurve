/*
 * Midcurve — shared utilities.
 * Every panel script attaches to the global `AT` namespace so the panel can be
 * loaded with plain <script> tags (CEP) and in Node for tests.
 */
(function (AT) {
  'use strict';

  const U = {};

  U.EPS = 1e-9;

  U.clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  U.lerp = (a, b, t) => a + (b - a) * t;
  U.invLerp = (a, b, x) => (b === a ? 0 : (x - a) / (b - a));
  U.sign = (x) => (x < 0 ? -1 : 1);
  U.approx = (a, b, eps) => Math.abs(a - b) <= (eps === undefined ? 1e-6 : eps);
  U.sum = (arr) => arr.reduce((a, b) => a + b, 0);
  U.mean = (arr) => (arr.length ? U.sum(arr) / arr.length : 0);

  U.gcd = (a, b) => {
    a = Math.abs(Math.round(a));
    b = Math.abs(Math.round(b));
    while (b) {
      const t = b;
      b = a % b;
      a = t;
    }
    return a;
  };
  U.lcm = (a, b) => (a && b ? Math.abs(Math.round(a) * Math.round(b)) / U.gcd(a, b) : Math.max(a, b));

  /** Deterministic PRNG (mulberry32) so slider previews are stable while dragging. */
  U.rng = (seed) => {
    let a = (seed >>> 0) || 0x9e3779b9;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  /** Hash a string to a 32-bit seed. */
  U.hash = (str) => {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  };

  /** Smooth 1D value noise in [-1, 1]. */
  U.noise1 = (x, seed) => {
    const i = Math.floor(x);
    const f = x - i;
    const r = (n) => U.rng(U.hash(seed + ':' + n))() * 2 - 1;
    const s = f * f * (3 - 2 * f);
    return U.lerp(r(i), r(i + 1), s);
  };

  /** Bernstein basis polynomial B_{i,n}(t). */
  const binomCache = {};
  U.binom = (n, k) => {
    const key = n + ',' + k;
    if (binomCache[key] !== undefined) return binomCache[key];
    let r = 1;
    for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
    binomCache[key] = r;
    return r;
  };
  U.bernstein = (i, n, t) => U.binom(n, i) * Math.pow(t, i) * Math.pow(1 - t, n - i);

  /** Standard easing functions (0..1 -> 0..1), used by Fade and Ease tools. */
  U.easings = {
    linear: (x) => x,
    sine: (x) => 0.5 - Math.cos(Math.PI * x) / 2,
    quad: (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2),
    cubic: (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
    quart: (x) => (x < 0.5 ? 8 * Math.pow(x, 4) : 1 - Math.pow(-2 * x + 2, 4) / 2),
    expo: (x) =>
      x <= 0 ? 0 : x >= 1 ? 1 : x < 0.5 ? Math.pow(2, 20 * x - 10) / 2 : (2 - Math.pow(2, -20 * x + 10)) / 2,
    circ: (x) =>
      x < 0.5 ? (1 - Math.sqrt(1 - Math.pow(2 * x, 2))) / 2 : (Math.sqrt(1 - Math.pow(-2 * x + 2, 2)) + 1) / 2,
    back: (x) => {
      const c1 = 1.70158;
      const c2 = c1 * 1.525;
      return x < 0.5
        ? (Math.pow(2 * x, 2) * ((c2 + 1) * 2 * x - c2)) / 2
        : (Math.pow(2 * x - 2, 2) * ((c2 + 1) * (x * 2 - 2) + c2) + 2) / 2;
    },
  };

  /** "Nice" step for grid lines: 1, 2, 5 x 10^n so that step*pxPerUnit >= minPx. */
  U.niceStep = (pxPerUnit, minPx) => {
    const raw = minPx / Math.max(pxPerUnit, 1e-12);
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const m = raw / p;
    const n = m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10;
    return n * p;
  };

  U.fmt = (x, digits) => {
    if (!isFinite(x)) return '—';
    const d = digits === undefined ? 3 : digits;
    let s = x.toFixed(d);
    if (/^-0(\.0*)?$/.test(s)) s = '0';
    return s.indexOf('.') >= 0 ? s.replace(/\.?0+$/, '') : s;
  };

  /**
   * Parse numeric input with relative operators: "12", "+=5", "-=2", "*=1.5", "/=2".
   * Returns a function (old) => new, or null when the text is not a number.
   */
  U.parseNumericInput = (text) => {
    const s = String(text).trim();
    const m = /^([+\-*/])=\s*(-?\d*\.?\d+(?:e[+-]?\d+)?)$/i.exec(s);
    if (m) {
      const n = parseFloat(m[2]);
      switch (m[1]) {
        case '+': return (o) => o + n;
        case '-': return (o) => o - n;
        case '*': return (o) => o * n;
        case '/': return (o) => (n === 0 ? o : o / n);
      }
    }
    if (/^-?\d*\.?\d+(?:e[+-]?\d+)?$/i.test(s)) {
      const n = parseFloat(s);
      return () => n;
    }
    return null;
  };

  U.debounce = (fn, ms) => {
    let id = 0;
    return function () {
      const args = arguments;
      clearTimeout(id);
      id = setTimeout(() => fn.apply(null, args), ms);
    };
  };

  U.throttle = (fn, ms) => {
    let last = 0;
    let pending = null;
    let timer = 0;
    return function () {
      pending = arguments;
      const now = Date.now();
      const run = () => {
        last = Date.now();
        timer = 0;
        const a = pending;
        pending = null;
        fn.apply(null, a);
      };
      if (now - last >= ms) run();
      else if (!timer) timer = setTimeout(run, ms - (now - last));
    };
  };

  // ---- colour contrast (WCAG 2.2 relative luminance) ----

  /** Relative luminance of an sRGB colour given as [r, g, b] in 0–255. */
  U.luminance = (rgb) => {
    const lin = (c) => {
      c /= 255;
      return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
  };

  /** WCAG contrast ratio between two [r, g, b] colours (1 to 21). */
  U.contrast = (a, b) => {
    const la = U.luminance(a);
    const lb = U.luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  };

  /**
   * The grey nearest to `start` (0–255) that reaches `ratio` against every colour in `bgs`,
   * moving lighter when `lighter` is true and darker otherwise. Returns 0–255.
   */
  U.greyFor = (start, bgs, ratio, lighter) => {
    let g = Math.round(U.clamp(start, 0, 255));
    const ok = (v) => bgs.every((bg) => U.contrast([v, v, v], bg) >= ratio);
    while (!ok(g) && g > 0 && g < 255) g += lighter ? 1 : -1;
    return g;
  };

  U.hexToRgb = (hex) => {
    const h = hex.replace('#', '');
    return [0, 2, 4].map((i) => parseInt(h.substr(i, 2), 16));
  };
  U.rgbToHex = (rgb) => '#' + rgb.map((v) => Math.round(U.clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');

  /**
   * Keep a colour's hue but darken it (on a light background) or lighten it (on a dark one)
   * until it reaches `ratio` against `bg` ([r, g, b]). Returns a hex colour.
   */
  U.ensureContrast = (hex, bg, ratio) => {
    const rgb = U.hexToRgb(hex);
    const toward = U.luminance(bg) > 0.18 ? 0 : 255;
    for (let t = 0; t <= 1.0001; t += 0.02) {
      const c = rgb.map((v) => v + (toward - v) * t);
      if (U.contrast(c, bg) >= ratio) return U.rgbToHex(c);
    }
    return U.rgbToHex(rgb.map(() => toward));
  };

  AT.U = U;
})((globalThis.AT = globalThis.AT || {}));
