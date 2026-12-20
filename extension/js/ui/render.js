/*
 * Midcurve — canvas renderer for the graph editor. Also records the screen positions of keys and
 * handles for hit-testing (this.hit), so drawing and picking always agree.
 */
(function (AT) {
  'use strict';

  const U = AT.U;

  const DARK = {
    bg: '#1c1c1c',
    outside: 'rgba(0,0,0,0.28)',
    gridMinor: 'rgba(255,255,255,0.035)',
    gridMajor: 'rgba(255,255,255,0.075)',
    zero: 'rgba(255,255,255,0.16)',
    label: 'rgba(255,255,255,0.52)', // 5.5:1 on bg (WCAG AA text)
    ruler: 'rgba(24,24,24,0.94)',
    rulerLine: 'rgba(255,255,255,0.08)',
    workArea: 'rgba(61,142,248,0.22)',
    playhead: '#3d8ef8',
    key: '#e6e6e6',
    keyStroke: '#111',
    keySel: '#ffae34',
    handle: 'rgba(255,255,255,0.55)',
    box: 'rgba(61,142,248,0.12)',
    boxStroke: 'rgba(61,142,248,0.8)',
    lattice: '#2fd0c5',
    buffer: 'rgba(200,200,200,0.42)',
    hud: 'rgba(255,255,255,0.75)',
  };
  const LIGHT = Object.assign({}, DARK, {
    bg: '#e9e9e9',
    gridMinor: 'rgba(0,0,0,0.04)',
    gridMajor: 'rgba(0,0,0,0.09)',
    zero: 'rgba(0,0,0,0.22)',
    label: 'rgba(0,0,0,0.62)', // 5.8:1 on bg
    ruler: 'rgba(225,225,225,0.95)',
    rulerLine: 'rgba(0,0,0,0.1)',
    key: '#ffffff',
    keyStroke: '#333',
    handle: 'rgba(0,0,0,0.5)',
    buffer: 'rgba(60,60,60,0.42)',
    hud: 'rgba(0,0,0,0.75)',
  });

  class Renderer {
    constructor(canvas, app) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.app = app;
      this.dpr = 1;
      this.hit = { keys: [], handles: [] };
    }

    get C() {
      return document.documentElement.classList.contains('theme-light') ? LIGHT : DARK;
    }

    resize() {
      const r = this.canvas.parentElement.getBoundingClientRect();
      this.dpr = window.devicePixelRatio || 1;
      this.canvas.width = Math.max(1, Math.round(r.width * this.dpr));
      this.canvas.height = Math.max(1, Math.round(r.height * this.dpr));
      this.canvas.style.width = r.width + 'px';
      this.canvas.style.height = r.height + 'px';
      this.app.view.resize(r.width, r.height);
    }

    draw() {
      const app = this.app;
      const g = this.ctx;
      const v = app.view;
      const C = this.C;
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      g.fillStyle = C.bg;
      g.fillRect(0, 0, v.w, v.h);
      this.hit = { keys: [], handles: [] };
      if (!app.comp) return;

      this.drawOutside();
      this.drawGrid();

      const chans = app.visibleChannels();
      const speed = app.settings.mode === 'speed';
      // Background layers: buffer and ghost curves.
      const bufChans = app.settings.showBuffer ? app.bufferChannels() : null;
      chans.forEach((ch) => {
        if (bufChans && bufChans.has(ch.id)) {
          const buf = app.buffers.get(ch.prop);
          if (buf) this.drawCurve(ch, buf, { color: C.buffer, dash: [5, 4], width: 1.25, alpha: 1 });
        }
        if (!speed && app.settings.ghost && ch.prop.ghost) this.drawGhost(ch);
      });
      chans.forEach((ch) => {
        const dim = app.dimmed(ch);
        this.drawCurve(ch, ch.prop, { color: ch.color, width: dim ? 1.25 : 1.75, alpha: dim ? 0.45 : 1, extrap: true });
      });
      chans.forEach((ch) => this.drawKeys(ch));
      if (app.lattice && app.lattice.active) this.drawLattice();
      this.drawOverlay();
      this.drawRuler();
      this.drawHud();
    }

    yOf(ch, val) {
      const xf = this.app.chanXf(ch);
      return this.app.view.y((val - xf.o) * xf.s);
    }

    drawOutside() {
      const app = this.app;
      const g = this.ctx;
      const v = app.view;
      g.fillStyle = this.C.outside;
      const x0 = v.x(0);
      const x1 = v.x(app.comp.duration);
      if (x0 > 0) g.fillRect(0, 0, Math.min(x0, v.w), v.h);
      if (x1 < v.w) g.fillRect(Math.max(0, x1), 0, v.w - Math.max(0, x1), v.h);
    }

    frameStep() {
      const app = this.app;
      const pxPerFrame = app.view.tPx / app.comp.fps;
      let step = U.niceStep(pxPerFrame, 64);
      if (step < 1) step = 1;
      return step;
    }

    drawGrid() {
      const app = this.app;
      const g = this.ctx;
      const v = app.view;
      const C = this.C;
      const fps = app.comp.fps;
      const ds = app.comp.displayStart || 0;
      // Vertical (time) grid in frames.
      const step = this.frameStep();
      const minor = step >= 5 ? step / 5 : step >= 2 ? 1 : 0;
      const f0 = Math.floor((v.t(0) + ds) * fps / step) * step;
      const f1 = (v.t(v.w) + ds) * fps;
      g.lineWidth = 1;
      if (minor && (minor * v.tPx) / fps >= 6) {
        g.strokeStyle = C.gridMinor;
        g.beginPath();
        for (let f = f0; f <= f1; f += minor) {
          const x = Math.round(v.x(f / fps - ds)) + 0.5;
          g.moveTo(x, v.ruler);
          g.lineTo(x, v.h);
        }
        g.stroke();
      }
      g.strokeStyle = C.gridMajor;
      g.beginPath();
      for (let f = f0; f <= f1; f += step) {
        const x = Math.round(v.x(f / fps - ds)) + 0.5;
        g.moveTo(x, v.ruler);
        g.lineTo(x, v.h);
      }
      g.stroke();
      // Horizontal (value) grid.
      const vs = U.niceStep(v.yPx, 42);
      const top = v.v(v.ruler);
      const bot = v.v(v.h);
      g.beginPath();
      for (let y = Math.floor(bot / vs) * vs; y <= top; y += vs) {
        const py = Math.round(v.y(y)) + 0.5;
        g.moveTo(0, py);
        g.lineTo(v.w, py);
      }
      g.stroke();
      // Zero line.
      const zy = Math.round(v.y(0)) + 0.5;
      if (zy > v.ruler && zy < v.h) {
        g.strokeStyle = C.zero;
        g.beginPath();
        g.moveTo(0, zy);
        g.lineTo(v.w, zy);
        g.stroke();
      }
      // Value labels.
      g.fillStyle = C.label;
      g.font = 10 * AT.UI.scale + 'px ' + getComputedStyle(document.body).fontFamily;
      g.textBaseline = 'bottom';
      g.textAlign = 'left';
      const digits = Math.max(0, Math.min(4, -Math.floor(Math.log10(vs) + 1e-9)));
      for (let y = Math.floor(bot / vs) * vs; y <= top; y += vs) {
        const py = v.y(y);
        if (py < v.ruler + 12) continue;
        g.fillText(U.fmt(y, digits), 4, py - 2);
      }
    }

    /** Draw a value or speed curve for one channel; `prop` may be a buffer copy. */
    drawCurve(ch, prop, style) {
      const app = this.app;
      const g = this.ctx;
      const v = app.view;
      const d = ch.dim;
      const ks = prop.keys;
      const speed = app.settings.mode === 'speed';
      const Y = (val) => this.yOf(ch, val);
      g.save();
      g.globalAlpha = style.alpha;
      g.strokeStyle = style.color;
      g.lineWidth = style.width;
      g.setLineDash(style.dash || []);
      g.lineJoin = 'round';
      if (ks.length === 0) {
        if (!speed) {
          g.beginPath();
          g.moveTo(0, Y(prop.val[d]));
          g.lineTo(v.w, Y(prop.val[d]));
          g.stroke();
        }
        g.restore();
        return;
      }
      const t0 = v.t(-10);
      const t1 = v.t(v.w + 10);
      const n = ks.length;
      const first = ks[0];
      const last = ks[n - 1];
      // Extrapolation.
      if (style.extrap) {
        g.save();
        g.globalAlpha = style.alpha * 0.45;
        g.setLineDash([2, 3]);
        g.beginPath();
        const y0 = speed ? Y(0) : Y(first.v[d]);
        const y1 = speed ? Y(0) : Y(last.v[d]);
        g.moveTo(-10, y0);
        g.lineTo(v.x(first.t), y0);
        g.moveTo(v.x(last.t), y1);
        g.lineTo(v.w + 10, y1);
        g.stroke();
        g.restore();
      }
      g.beginPath();
      for (let i = 0; i < n - 1; i++) {
        const a = ks[i];
        const b = ks[i + 1];
        if (b.t < t0 || a.t > t1) continue;
        const pxLen = (b.t - a.t) * v.tPx;
        if (speed) {
          const pts = prop.speedSamples(i, d, U.clamp(Math.ceil(pxLen / 3), 8, 400));
          pts.forEach((p, j) => (j === 0 ? g.moveTo(v.x(p[0]), Y(p[1])) : g.lineTo(v.x(p[0]), Y(p[1]))));
          continue;
        }
        if (prop.shared) {
          const pts = prop.valueSamples(i, d, U.clamp(Math.ceil(pxLen / 3), 8, 400));
          pts.forEach((p, j) => (j === 0 ? g.moveTo(v.x(p[0]), Y(p[1])) : g.lineTo(v.x(p[0]), Y(p[1]))));
          continue;
        }
        const s = prop.seg(i, d);
        g.moveTo(v.x(a.t), Y(a.v[d]));
        if (s.hold) {
          g.lineTo(v.x(b.t), Y(a.v[d]));
          g.lineTo(v.x(b.t), Y(b.v[d]));
        } else {
          g.bezierCurveTo(v.x(s.x[1]), Y(s.y[1]), v.x(s.x[2]), Y(s.y[2]), v.x(s.x[3]), Y(s.y[3]));
        }
      }
      g.stroke();
      g.restore();
    }

    drawGhost(ch) {
      const gh = ch.prop.ghost;
      if (!gh || !gh.v || !gh.v.length) return;
      const app = this.app;
      const g = this.ctx;
      const v = app.view;
      g.save();
      g.strokeStyle = ch.color;
      g.globalAlpha = 0.38;
      g.lineWidth = 1.25;
      g.setLineDash([1, 3]);
      g.beginPath();
      let started = false;
      const j0 = Math.max(0, Math.floor((v.t(0) - gh.t0) / gh.step) - 1);
      const j1 = Math.min(gh.v.length - 1, Math.ceil((v.t(v.w) - gh.t0) / gh.step) + 1);
      const stride = Math.max(1, Math.floor(1 / (gh.step * v.tPx)));
      for (let j = j0; j <= j1; j += stride) {
        const val = gh.v[j][ch.dim];
        if (val === undefined) continue;
        const x = v.x(gh.t0 + j * gh.step);
        const y = this.yOf(ch, val);
        if (!started) {
          g.moveTo(x, y);
          started = true;
        } else g.lineTo(x, y);
      }
      g.stroke();
      g.restore();
    }

    drawKeys(ch) {
      const app = this.app;
      const g = this.ctx;
      const v = app.view;
      const C = this.C;
      const prop = ch.prop;
      const d = ch.dim;
      const speed = app.settings.mode === 'speed';
      const sel = app.sel;
      const ks = prop.keys;
      const t0 = v.t(-20);
      const t1 = v.t(v.w + 20);
      const locked = app.dimmed(ch);
      for (let i = 0; i < ks.length; i++) {
        const k = ks[i];
        if (k.t < t0 || k.t > t1) continue;
        const keySel = sel.hasKey(ch.id, k.uid);
        const x = v.x(k.t);
        let yOut;
        let yIn;
        if (speed) {
          const so = prop.outSpeed(i, d);
          const si = prop.inSpeed(i, d);
          yOut = this.yOf(ch, so === null ? si : so);
          yIn = this.yOf(ch, si === null ? so : si);
        } else {
          yOut = yIn = this.yOf(ch, k.v[d]);
        }
        const showHandles = !locked && (keySel || app.settings.allHandles || sel.hasHandleOf(ch.id, k.uid));
        if (showHandles) {
          ['in', 'out'].forEach((side) => {
            const hp = speed ? prop.speedHandlePoint(i, d, side) : prop.handlePoint(i, d, side);
            if (!hp) return;
            const hx = v.x(hp.t);
            const hy = this.yOf(ch, hp.v);
            const ay = side === 'out' ? yOut : yIn;
            const hs = sel.hasHandle(ch.id, k.uid, side);
            g.strokeStyle = hs ? C.keySel : ch.color;
            g.globalAlpha = 0.85;
            g.lineWidth = 1;
            g.beginPath();
            g.moveTo(x, ay);
            g.lineTo(hx, hy);
            g.stroke();
            g.globalAlpha = 1;
            g.fillStyle = hs ? C.keySel : C.bg;
            g.strokeStyle = hs ? C.keySel : ch.color;
            g.beginPath();
            g.arc(hx, hy, 3.2, 0, Math.PI * 2);
            g.fill();
            g.stroke();
            this.hit.handles.push({ ch, uid: k.uid, i, side, x: hx, y: hy, ax: x, ay });
          });
        }
        if (speed && Math.abs(yIn - yOut) > 0.5) {
          g.strokeStyle = ch.color;
          g.globalAlpha = 0.6;
          g.setLineDash([2, 2]);
          g.beginPath();
          g.moveTo(x, yIn);
          g.lineTo(x, yOut);
          g.stroke();
          g.setLineDash([]);
          g.globalAlpha = 1;
          this.drawKeyPoint(x, yIn, keySel, false, k, 0.6);
        }
        const active = app.sel.active && app.sel.active.chanId === ch.id && app.sel.active.uid === k.uid;
        this.drawKeyPoint(x, yOut, keySel, active, k, locked ? 0.5 : 1);
        this.hit.keys.push({ ch, uid: k.uid, i, x, y: yOut });
      }
    }

    drawKeyPoint(x, y, selected, active, k, alpha) {
      const g = this.ctx;
      const C = this.C;
      g.globalAlpha = alpha;
      g.lineWidth = 1.25;
      g.fillStyle = selected ? C.keySel : C.key;
      g.strokeStyle = C.keyStroke;
      g.beginPath();
      if (k.oi === 'H') {
        g.rect(x - 3.5, y - 3.5, 7, 7);
      } else if (k.ii === 'L' && k.oi === 'L') {
        g.moveTo(x, y - 4.6);
        g.lineTo(x + 4.6, y);
        g.lineTo(x, y + 4.6);
        g.lineTo(x - 4.6, y);
        g.closePath();
      } else {
        g.arc(x, y, 4, 0, Math.PI * 2);
      }
      g.fill();
      g.stroke();
      if (active) {
        g.strokeStyle = '#fff';
        g.lineWidth = 1.25;
        g.beginPath();
        g.arc(x, y, 6.5, 0, Math.PI * 2);
        g.stroke();
      }
      g.globalAlpha = 1;
    }

    drawLattice() {
      const app = this.app;
      const L = app.lattice;
      const g = this.ctx;
      const v = app.view;
      const C = this.C;
      const n = L.res - 1;
      const P = (i, j) => {
        const p = L.ctrl[i][j];
        return [v.x(p.x), v.y(p.y)];
      };
      g.save();
      g.strokeStyle = C.lattice;
      g.globalAlpha = 0.8;
      g.lineWidth = 1;
      g.setLineDash([4, 3]);
      g.beginPath();
      for (let i = 0; i <= n; i++) {
        for (let j = 0; j <= n; j++) {
          const p = P(i, j);
          if (i < n) {
            const q = P(i + 1, j);
            g.moveTo(p[0], p[1]);
            g.lineTo(q[0], q[1]);
          }
          if (j < n) {
            const q = P(i, j + 1);
            g.moveTo(p[0], p[1]);
            g.lineTo(q[0], q[1]);
          }
        }
      }
      g.stroke();
      g.setLineDash([]);
      g.globalAlpha = 1;
      for (let i = 0; i <= n; i++) {
        for (let j = 0; j <= n; j++) {
          const p = P(i, j);
          const s = L.selected.has(i + ',' + j);
          g.fillStyle = s ? C.keySel : C.bg;
          g.strokeStyle = s ? C.keySel : C.lattice;
          g.fillRect(p[0] - 4, p[1] - 4, 8, 8);
          g.strokeRect(p[0] - 4, p[1] - 4, 8, 8);
        }
      }
      g.restore();
    }

    drawOverlay() {
      const app = this.app;
      const g = this.ctx;
      const C = this.C;
      const op = app.graph && app.graph.op;
      if (op && op.type === 'box' && op.moved) {
        const x = Math.min(op.x0, op.x1);
        const y = Math.min(op.y0, op.y1);
        const w = Math.abs(op.x1 - op.x0);
        const h = Math.abs(op.y1 - op.y0);
        g.fillStyle = op.subtract ? 'rgba(229,72,77,0.1)' : C.box;
        g.strokeStyle = op.subtract ? 'rgba(229,72,77,0.8)' : C.boxStroke;
        g.lineWidth = 1;
        g.fillRect(x, y, w, h);
        g.strokeRect(x + 0.5, y + 0.5, w, h);
      }
      if (op && op.type === 'modal' && op.pivotScreen && op.mode === 'scale') {
        g.strokeStyle = C.hud;
        g.setLineDash([3, 3]);
        g.beginPath();
        g.moveTo(op.pivotScreen[0], op.pivotScreen[1]);
        g.lineTo(op.mx, op.my);
        g.stroke();
        g.setLineDash([]);
      }
    }

    drawRuler() {
      const app = this.app;
      const g = this.ctx;
      const v = app.view;
      const C = this.C;
      const fps = app.comp.fps;
      const ds = app.comp.displayStart || 0;
      g.fillStyle = C.ruler;
      g.fillRect(0, 0, v.w, v.ruler);
      // Work area.
      const wa0 = v.x(app.comp.waStart);
      const wa1 = v.x(app.comp.waStart + app.comp.waDur);
      g.fillStyle = C.workArea;
      g.fillRect(wa0, v.ruler - 5, wa1 - wa0, 5);
      g.strokeStyle = C.rulerLine;
      g.beginPath();
      g.moveTo(0, v.ruler - 0.5);
      g.lineTo(v.w, v.ruler - 0.5);
      g.stroke();
      const step = this.frameStep();
      const f0 = Math.floor((v.t(0) + ds) * fps / step) * step;
      const f1 = (v.t(v.w) + ds) * fps;
      g.fillStyle = C.label;
      g.font = 10 * AT.UI.scale + 'px ' + getComputedStyle(document.body).fontFamily;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.strokeStyle = C.rulerLine;
      g.beginPath();
      for (let f = f0; f <= f1; f += step) {
        const x = Math.round(v.x(f / fps - ds)) + 0.5;
        g.moveTo(x, v.ruler - 6);
        g.lineTo(x, v.ruler);
        g.fillText(app.fmtFrame(f), x, 9);
      }
      g.stroke();
      // Playhead.
      const px = Math.round(v.x(app.comp.time)) + 0.5;
      g.strokeStyle = C.playhead;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(px, v.ruler);
      g.lineTo(px, v.h);
      g.stroke();
      const label = app.fmtFrame(Math.round((app.comp.time + ds) * fps));
      g.font = 'bold ' + 10 * AT.UI.scale + 'px ' + getComputedStyle(document.body).fontFamily;
      const tw = g.measureText(label).width + 10 * AT.UI.scale;
      g.fillStyle = C.playhead;
      const bx = U.clamp(px - tw / 2, 0, v.w - tw);
      this.roundRect(bx, 3, tw, v.ruler - 8, 3);
      g.fill();
      g.fillStyle = '#fff';
      g.fillText(label, bx + tw / 2, 3 + (v.ruler - 8) / 2 + 0.5);
    }

    roundRect(x, y, w, h, r) {
      const g = this.ctx;
      g.beginPath();
      g.moveTo(x + r, y);
      g.arcTo(x + w, y, x + w, y + h, r);
      g.arcTo(x + w, y + h, x, y + h, r);
      g.arcTo(x, y + h, x, y, r);
      g.arcTo(x, y, x + w, y, r);
      g.closePath();
    }

    drawHud() {
      const app = this.app;
      const g = this.ctx;
      const v = app.view;
      const C = this.C;
      const text = app.hudText();
      if (!text) return;
      g.font = 11 * AT.UI.scale + 'px ' + getComputedStyle(document.body).fontFamily;
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      const w = g.measureText(text).width + 16;
      g.fillStyle = 'rgba(0,0,0,0.55)';
      this.roundRect(8, v.h - 30, w, 22, 4);
      g.fill();
      g.fillStyle = '#fff';
      g.fillText(text, 16, v.h - 19);
      void C;
    }
  }

  AT.Renderer = Renderer;
})((globalThis.AT = globalThis.AT || {}));
