/*
 * Midcurve — viewport transform between graph space (time in seconds, display value) and pixels.
 */
(function (AT) {
  'use strict';

  const U = AT.U;

  class View {
    constructor() {
      this.w = 800;
      this.h = 400;
      this.t0 = -0.25; // time at the left edge
      this.tPx = 220; // pixels per second
      this.yTop = 120; // display value at the top edge
      this.yPx = 2; // pixels per display unit
      this.ruler = 24; // height of the time ruler overlay
    }

    x(t) {
      return (t - this.t0) * this.tPx;
    }
    y(v) {
      return (this.yTop - v) * this.yPx;
    }
    t(x) {
      return this.t0 + x / this.tPx;
    }
    v(y) {
      return this.yTop - y / this.yPx;
    }

    resize(w, h) {
      this.w = w;
      this.h = h;
    }

    zoomAt(x, y, fx, fy) {
      const t = this.t(x);
      const v = this.v(y);
      this.tPx = U.clamp(this.tPx * fx, 1e-3, 1e6);
      this.yPx = U.clamp(this.yPx * fy, 1e-9, 1e9);
      this.t0 = t - x / this.tPx;
      this.yTop = v + y / this.yPx;
    }

    pan(dx, dy) {
      this.t0 -= dx / this.tPx;
      this.yTop += dy / this.yPx;
    }

    /** Fit a graph-space box with pixel margins. */
    fit(b, opts) {
      const o = opts || {};
      const left = o.left === undefined ? 48 : o.left;
      const right = o.right === undefined ? 28 : o.right;
      const top = (o.top === undefined ? 22 : o.top) + this.ruler;
      const bottom = o.bottom === undefined ? 22 : o.bottom;
      let t0 = b.t0;
      let t1 = b.t1;
      let y0 = b.y0;
      let y1 = b.y1;
      if (!(t1 - t0 > 1e-6)) {
        const c = (t0 + t1) / 2;
        const half = o.minT || 0.5;
        t0 = c - half;
        t1 = c + half;
      }
      if (!(y1 - y0 > 1e-9)) {
        const c = (y0 + y1) / 2;
        const half = Math.max(Math.abs(c) * 0.25, o.minY || 1);
        y0 = c - half;
        y1 = c + half;
      }
      const w = Math.max(40, this.w - left - right);
      const h = Math.max(40, this.h - top - bottom);
      this.tPx = w / (t1 - t0);
      this.t0 = t0 - left / this.tPx;
      this.yPx = h / (y1 - y0);
      this.yTop = y1 + top / this.yPx;
    }

    state() {
      return { t0: this.t0, tPx: this.tPx, yTop: this.yTop, yPx: this.yPx };
    }
    setState(s) {
      Object.assign(this, s);
    }
  }

  AT.View = View;
})((globalThis.AT = globalThis.AT || {}));
