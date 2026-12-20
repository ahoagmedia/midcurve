/*
 * Midcurve — lattice / free-form deformation (FFD) cage for reshaping groups of keys.
 * A Bezier tensor-product lattice (Sederberg & Parry) in graph space: with an undeformed cage the
 * mapping is the identity, so dragging control points smoothly bends every enclosed key and handle.
 */
(function (AT) {
  'use strict';

  const U = AT.U;

  class Lattice {
    constructor() {
      this.active = false;
      this.res = 3;
      this.ctrl = [];
      this.rest = [];
      this.box = null;
      this.entries = [];
      this.selected = new Set();
    }

    /**
     * entries: [{ch, uid, side: null|'in'|'out', x, y, xf}] in graph space (x = time, y = display value).
     * Only key points define the cage bounds.
     */
    build(entries, res, pad) {
      this.res = U.clamp(Math.round(res || 3), 2, 6);
      this.entries = entries;
      this.selected = new Set();
      const keys = entries.filter((e) => !e.side);
      if (keys.length < 2) {
        this.box = null;
        this.ctrl = [];
        return false;
      }
      let x0 = Infinity;
      let x1 = -Infinity;
      let y0 = Infinity;
      let y1 = -Infinity;
      keys.forEach((e) => {
        x0 = Math.min(x0, e.x);
        x1 = Math.max(x1, e.x);
        y0 = Math.min(y0, e.y);
        y1 = Math.max(y1, e.y);
      });
      const pw = Math.max(pad ? pad.x : (x1 - x0) * 0.08, 1e-4);
      const ph = Math.max(pad ? pad.y : (y1 - y0) * 0.12, 1e-6);
      x0 -= pw;
      x1 += pw;
      y0 -= ph;
      y1 += ph;
      this.box = { x0, y0, w: x1 - x0, h: y1 - y0 };
      const n = this.res - 1;
      this.ctrl = [];
      this.rest = [];
      for (let i = 0; i <= n; i++) {
        this.ctrl.push([]);
        this.rest.push([]);
        for (let j = 0; j <= n; j++) {
          const p = { x: x0 + (this.box.w * i) / n, y: y0 + (this.box.h * j) / n };
          this.ctrl[i].push({ x: p.x, y: p.y });
          this.rest[i].push(p);
        }
      }
      return true;
    }

    reset() {
      const n = this.res - 1;
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) this.ctrl[i][j] = { x: this.rest[i][j].x, y: this.rest[i][j].y };
    }

    deform(x, y) {
      const b = this.box;
      const s = (x - b.x0) / b.w;
      const t = (y - b.y0) / b.h;
      const n = this.res - 1;
      let ox = 0;
      let oy = 0;
      for (let i = 0; i <= n; i++) {
        const bi = U.bernstein(i, n, s);
        for (let j = 0; j <= n; j++) {
          const w = bi * U.bernstein(j, n, t);
          ox += w * this.ctrl[i][j].x;
          oy += w * this.ctrl[i][j].y;
        }
      }
      return { x: ox, y: oy };
    }

    /** Pick a control point near a screen position. */
    pick(view, sx, sy, radius) {
      const r = radius || 7;
      let best = null;
      let bd = r * r;
      const n = this.res - 1;
      for (let i = 0; i <= n; i++) {
        for (let j = 0; j <= n; j++) {
          const p = this.ctrl[i][j];
          const dx = view.x(p.x) - sx;
          const dy = view.y(p.y) - sy;
          const d = dx * dx + dy * dy;
          if (d <= bd) {
            bd = d;
            best = i + ',' + j;
          }
        }
      }
      return best;
    }
  }

  AT.Lattice = Lattice;
})((globalThis.AT = globalThis.AT || {}));
