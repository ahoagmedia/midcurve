/*
 * Midcurve — graph editor interaction: 3D-style navigation, picking, selection, key/handle dragging,
 * Ctrl+click key insertion, box select, lattice cage and Blender-style modal Grab (G) / Scale (S).
 */
(function (AT) {
  'use strict';

  const U = AT.U;
  const PICK = 7;

  class Graph {
    constructor(app, canvas) {
      this.app = app;
      this.canvas = canvas;
      this.op = null;
      this.mouse = { x: 0, y: 0 };
      canvas.addEventListener('pointerdown', (e) => this.onDown(e));
      window.addEventListener('pointermove', (e) => this.onMove(e));
      window.addEventListener('pointerup', (e) => this.onUp(e));
      canvas.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
      canvas.addEventListener('dblclick', (e) => this.onDblClick(e));
      canvas.addEventListener('contextmenu', (e) => e.preventDefault());
      canvas.addEventListener('auxclick', (e) => e.preventDefault());
    }

    local(e) {
      const r = this.canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }

    get view() {
      return this.app.view;
    }

    // ------------------------------------------------------------ picking

    pickKey(x, y) {
      let best = null;
      let bd = PICK * PICK;
      this.app.renderer.hit.keys.forEach((h) => {
        if (this.app.dimmed(h.ch)) return;
        const d = (h.x - x) ** 2 + (h.y - y) ** 2;
        if (d <= bd) {
          bd = d;
          best = h;
        }
      });
      return best;
    }

    pickHandle(x, y) {
      let best = null;
      let bd = PICK * PICK;
      this.app.renderer.hit.handles.forEach((h) => {
        const d = (h.x - x) ** 2 + (h.y - y) ** 2;
        if (d <= bd) {
          bd = d;
          best = h;
        }
      });
      return best;
    }

    pickCurve(x, y) {
      const app = this.app;
      const t = this.view.t(x);
      const speed = app.settings.mode === 'speed';
      let best = null;
      let bd = 6;
      app.visibleChannels().forEach((ch) => {
        if (app.dimmed(ch)) return;
        const val = speed ? ch.prop.speed(t, ch.dim) : ch.prop.value(t, ch.dim);
        const d = Math.abs(app.chanScreenY(ch, val) - y);
        if (d <= bd) {
          bd = d;
          best = { ch, t };
        }
      });
      return best;
    }

    // ------------------------------------------------------------ pointer

    onDown(e) {
      const app = this.app;
      if (!app.comp) return;
      this.canvas.focus();
      const p = this.local(e);
      this.mouse = p;
      app.closeMenus();
      if (this.op && this.op.type === 'modal') {
        e.preventDefault();
        if (e.button === 0) this.finishModal(true);
        else this.finishModal(false);
        return;
      }
      if (this.op) return;
      if (e.button === 1 || (e.button === 0 && e.altKey && !this.pickHandle(p.x, p.y))) {
        e.preventDefault();
        this.canvas.setPointerCapture(e.pointerId);
        if (e.ctrlKey || e.metaKey) this.op = { type: 'zoom', x0: p.x, y0: p.y, st: this.view.state() };
        else this.op = { type: 'pan', x: p.x, y: p.y };
        this.canvas.classList.add('panning');
        return;
      }
      if (e.button === 2) {
        app.showContextMenu(e.clientX, e.clientY, this.pickKey(p.x, p.y));
        return;
      }
      if (e.button !== 0) return;
      this.canvas.setPointerCapture(e.pointerId);
      if (p.y < this.view.ruler) {
        this.op = { type: 'scrub' };
        app.setTime(app.snapTime(this.view.t(p.x)));
        return;
      }
      // Lattice control points take priority.
      if (app.lattice.active && app.lattice.box) {
        const lp = app.lattice.pick(this.view, p.x, p.y);
        if (lp) {
          const L = app.lattice;
          if (e.shiftKey) {
            if (L.selected.has(lp)) L.selected.delete(lp);
            else L.selected.add(lp);
          } else if (!L.selected.has(lp)) L.selected = new Set([lp]);
          const start = new Map();
          L.selected.forEach((id) => {
            const [i, j] = id.split(',').map(Number);
            start.set(id, { x: L.ctrl[i][j].x, y: L.ctrl[i][j].y });
          });
          app.beginEdit(app.latticeProps());
          this.op = { type: 'lattice', x0: p.x, y0: p.y, start, moved: false };
          app.requestRender();
          return;
        }
      }
      const h = this.pickHandle(p.x, p.y);
      if (h) {
        this.startHandleDrag(h, p, e);
        return;
      }
      const k = this.pickKey(p.x, p.y);
      if (k) {
        const sel = app.sel;
        let clickSelect = false;
        if (e.shiftKey) {
          sel.toggleKey(k.ch.id, k.uid);
          if (!sel.hasKey(k.ch.id, k.uid)) {
            app.onSelectionChanged();
            this.op = { type: 'none' };
            return;
          }
        } else if (!sel.hasKey(k.ch.id, k.uid)) {
          sel.clear();
          sel.addKey(k.ch.id, k.uid);
        } else clickSelect = true;
        sel.active = { chanId: k.ch.id, uid: k.uid };
        app.onSelectionChanged();
        this.startMove(p, { clickSelect, hit: k });
        return;
      }
      const c = this.pickCurve(p.x, p.y);
      if (c && (e.ctrlKey || e.metaKey) && app.settings.mode === 'value') {
        const prop = c.ch.prop;
        app.beginEdit([prop]);
        const nk = prop.insertKey(app.snapTime(c.t));
        app.sel.clear();
        app.sel.addKey(c.ch.id, nk.uid);
        app.sel.active = { chanId: c.ch.id, uid: nk.uid };
        app.onSelectionChanged();
        this.startMove(p, { dirty: true, label: 'Add Key' });
        return;
      }
      this.op = { type: 'box', x0: p.x, y0: p.y, x1: p.x, y1: p.y, moved: false, shift: e.shiftKey, subtract: e.ctrlKey || e.metaKey };
    }

    onMove(e) {
      const p = this.local(e);
      const dx = p.x - this.mouse.x;
      const dy = p.y - this.mouse.y;
      this.mouse = p;
      const op = this.op;
      if (!op) return;
      const app = this.app;
      switch (op.type) {
        case 'pan':
          this.view.pan(dx, dy);
          app.requestRender();
          break;
        case 'zoom': {
          this.view.setState(op.st);
          this.view.zoomAt(op.x0, op.y0, Math.exp((p.x - op.x0) * 0.01), Math.exp(-(p.y - op.y0) * 0.01));
          app.requestRender();
          break;
        }
        case 'scrub':
          app.setTime(app.snapTime(this.view.t(p.x)));
          break;
        case 'box':
          op.x1 = p.x;
          op.y1 = p.y;
          if (Math.abs(op.x1 - op.x0) + Math.abs(op.y1 - op.y0) > 3) op.moved = true;
          app.requestRender();
          break;
        case 'move': {
          const mx = p.x - op.x0;
          const my = p.y - op.y0;
          if (!op.moved && Math.abs(mx) + Math.abs(my) < 3) return;
          op.moved = true;
          let axis = null;
          if (e.shiftKey) axis = Math.abs(mx) > Math.abs(my) ? 'x' : 'y';
          this.applyMove(op, mx / this.view.tPx, -my / this.view.yPx, axis);
          break;
        }
        case 'handle': {
          const mx = p.x - op.x0;
          const my = p.y - op.y0;
          if (!op.moved && Math.abs(mx) + Math.abs(my) < 2) return;
          op.moved = true;
          this.applyHandle(op, mx / this.view.tPx, -my / this.view.yPx, e);
          break;
        }
        case 'lattice': {
          op.moved = true;
          const gx = (p.x - op.x0) / this.view.tPx;
          const gy = -(p.y - op.y0) / this.view.yPx;
          const L = app.lattice;
          op.start.forEach((s, id) => {
            const [i, j] = id.split(',').map(Number);
            L.ctrl[i][j] = { x: s.x + (e.shiftKey && Math.abs(gx * this.view.tPx) < Math.abs(gy * this.view.yPx) ? 0 : gx), y: s.y + gy };
          });
          app.applyLattice();
          break;
        }
        case 'modal':
          op.mx = p.x;
          op.my = p.y;
          this.applyModal();
          break;
        default:
          break;
      }
    }

    onUp(e) {
      const op = this.op;
      if (!op || op.type === 'modal') return;
      const app = this.app;
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch (err) {
        /* ignore */
      }
      this.canvas.classList.remove('panning');
      this.op = null;
      switch (op.type) {
        case 'box':
          this.finishBox(op);
          break;
        case 'move':
          if (op.moved || op.dirty) app.commitEdit(op.label || 'Move Keys', { prefer: op.uids });
          else {
            app.cancelEdit();
            if (op.clickSelect && op.hit) {
              app.sel.clear();
              app.sel.addKey(op.hit.ch.id, op.hit.uid);
              app.sel.active = { chanId: op.hit.ch.id, uid: op.hit.uid };
              app.onSelectionChanged();
            }
          }
          break;
        case 'handle':
          if (op.moved) app.commitEdit('Edit Tangents');
          else app.cancelEdit();
          break;
        case 'lattice':
          if (op.moved) app.commitEdit('Lattice Deform', { keepLattice: true });
          else app.cancelEdit();
          break;
        case 'scrub':
          app.flushTime();
          break;
        default:
          break;
      }
      app.requestRender();
    }

    onWheel(e) {
      e.preventDefault();
      if (!this.app.comp) return;
      const p = this.local(e);
      let dy = e.deltaY;
      let dx = e.deltaX;
      if (e.deltaMode === 1) {
        dy *= 16;
        dx *= 16;
      }
      const v = this.view;
      if (e.ctrlKey || e.metaKey) v.pan(-(dy || dx), 0);
      else if (e.shiftKey) v.pan(0, -(dy || dx));
      else {
        const f = Math.exp(-dy * 0.0015);
        if (e.altKey) v.zoomAt(p.x, p.y, f, 1);
        else v.zoomAt(p.x, p.y, f, f);
        if (dx) v.pan(-dx, 0);
      }
      this.app.requestRender();
    }

    onDblClick(e) {
      const p = this.local(e);
      const k = this.pickKey(p.x, p.y);
      const c = k ? { ch: k.ch } : this.pickCurve(p.x, p.y);
      if (!c) return;
      const app = this.app;
      if (!e.shiftKey) app.sel.clear();
      c.ch.prop.keys.forEach((key) => app.sel.addKey(c.ch.id, key.uid));
      app.onSelectionChanged();
    }

    // ------------------------------------------------------------ operations

    /** Entries for every selected key, captured from the current state. */
    keyEntries() {
      const app = this.app;
      const out = [];
      app.sel.forEachKey((chanId, uid) => {
        const ch = app.chanById.get(chanId);
        if (!ch || app.dimmed(ch)) return;
        const i = ch.prop.indexOfUid(uid);
        if (i < 0) return;
        const k = ch.prop.keys[i];
        out.push({ ch, uid, t0: k.t, v0: k.v[ch.dim], so: ch.prop.outSpeed(i, ch.dim), si: ch.prop.inSpeed(i, ch.dim) });
      });
      return out;
    }

    startMove(p, o) {
      const app = this.app;
      const entries = this.keyEntries();
      const props = Array.from(new Set(entries.map((e) => e.ch.prop)));
      app.beginEdit(props);
      this.op = Object.assign({ type: 'move', x0: p.x, y0: p.y, entries, moved: false, uids: new Set(entries.map((e) => e.uid)) }, o || {});
    }

    /** Move selected keys by dt seconds and dDisp display units (per-channel scale applied). */
    applyMove(op, dt, dDisp, axis) {
      const app = this.app;
      app.restoreEdit();
      const speed = app.settings.mode === 'speed';
      const times = new Map();
      op.entries.forEach((e) => {
        const prop = e.ch.prop;
        const k = prop.keyByUid(e.uid);
        if (!k) return;
        if (axis !== 'y') times.set(prop.id + '|' + e.uid, { k, t: app.snapTime(e.t0 + dt) });
        if (axis === 'x') return;
        const dv = dDisp / app.chanXf(e.ch).s;
        if (!speed) k.v[e.ch.dim] = e.v0 + dv;
        else {
          const ei = prop.ei(e.ch.dim);
          const i = prop.indexOfUid(e.uid);
          const setSide = (side, base) => {
            if (base === null) return;
            if (side === 'out') {
              if (k.oi === 'H') return;
              k.oi = 'B';
              k.oe[ei].s = prop.shared ? Math.max(0, base + dv) : base + dv;
            } else {
              k.ii = 'B';
              k.ie[ei].s = prop.shared ? Math.max(0, base + dv) : base + dv;
            }
          };
          setSide('out', i < prop.keys.length - 1 ? e.so : null);
          setSide('in', i > 0 ? e.si : null);
          k.ta = false;
        }
      });
      times.forEach((x) => (x.k.t = x.t));
      app.editProps().forEach((p) => {
        p.keys.sort((a, b) => a.t - b.t);
        p.touch();
      });
      app.requestRender();
    }

    startHandleDrag(h, p, e) {
      const app = this.app;
      const sel = app.sel;
      if (e.shiftKey) sel.toggleHandle(h.ch.id, h.uid, h.side);
      else if (!sel.hasHandle(h.ch.id, h.uid, h.side)) {
        sel.clearHandles();
        sel.addHandle(h.ch.id, h.uid, h.side);
      }
      sel.active = { chanId: h.ch.id, uid: h.uid };
      app.onSelectionChanged();
      const speed = app.settings.mode === 'speed';
      const entries = [];
      sel.forEachHandle((chanId, uid, side) => {
        const ch = app.chanById.get(chanId);
        if (!ch) return;
        const i = ch.prop.indexOfUid(uid);
        if (i < 0) return;
        const hp = speed ? ch.prop.speedHandlePoint(i, ch.dim, side) : ch.prop.handlePoint(i, ch.dim, side);
        if (hp) entries.push({ ch, uid, side, t: hp.t, v: hp.v });
      });
      if (!entries.length) return;
      // Unison: grabbing a handle of a selected key drives the same-side handle of every other
      // selected key (any property), each matching the dragged ease shape scaled to its own move.
      const followers = [];
      if (!e.shiftKey && app.settings.unisonTangents && sel.hasKey(h.ch.id, h.uid)) {
        const own = new Set(entries.map((x) => x.ch.id + '|' + x.uid + '|' + x.side));
        sel.forEachKey((chanId, uid) => {
          if (own.has(chanId + '|' + uid + '|' + h.side)) return;
          const ch = app.chanById.get(chanId);
          if (!ch || app.dimmed(ch) || app.hidden.has(chanId) || ch.prop.indexOfUid(uid) < 0) return;
          followers.push({ ch, uid });
        });
      }
      app.beginEdit(Array.from(new Set([...entries, ...followers].map((x) => x.ch.prop))));
      this.op = { type: 'handle', x0: p.x, y0: p.y, entries, followers, lead: { ch: h.ch, uid: h.uid, side: h.side }, moved: false };
    }

    applyHandle(op, dt, dDisp, e) {
      const app = this.app;
      app.restoreEdit();
      const speed = app.settings.mode === 'speed';
      const mode = e.ctrlKey || e.metaKey ? 'weight' : e.shiftKey ? 'angle' : 'free';
      op.entries.forEach((en) => {
        const prop = en.ch.prop;
        const i = prop.indexOfUid(en.uid);
        if (i < 0) return;
        const dv = dDisp / app.chanXf(en.ch).s;
        if (speed) prop.setSpeedHandle(i, en.ch.dim, en.side, en.t + dt, en.v + dv, e.altKey);
        else prop.setHandle(i, en.ch.dim, en.side, en.t + dt, en.v + dv, mode, e.altKey);
      });
      // Linked dimensions: X/Y/Z of one key follow the dragged handle (uniform scaling, etc.).
      let linked = false;
      op.entries.forEach((en) => {
        const prop = en.ch.prop;
        const dims = app.linkedDims(prop);
        if (!dims) return;
        const own = new Set(op.entries.filter((x) => x.ch.prop === prop && x.uid === en.uid && x.side === en.side).map((x) => x.ch.dim));
        const targets = dims.filter((d) => !own.has(d));
        if (!targets.length) return;
        const i = prop.indexOfUid(en.uid);
        if (i >= 0) {
          prop.linkEase(i, en.ch.dim, en.side, [en.ch.dim, ...targets]);
          linked = true;
        }
      });
      let unison = 0;
      const lead = op.lead;
      const li = lead ? lead.ch.prop.indexOfUid(lead.uid) : -1;
      if (li >= 0) {
        op.followers.forEach((f) => {
          const fp = f.ch.prop;
          const i = fp.indexOfUid(f.uid);
          if (i < 0 || !AT.Model.matchEase(lead.ch.prop, li, lead.ch.dim, lead.side, fp, i, f.ch.dim, e.altKey)) return;
          unison++;
          const dims = app.linkedDims(fp);
          if (dims) {
            const targets = dims.filter((d) => d !== f.ch.dim && !app.sel.hasKey(AT.Model.chanId(fp.id, d), f.uid));
            if (targets.length) fp.linkEase(i, f.ch.dim, lead.side, [f.ch.dim, ...targets]);
          }
        });
      }
      const hint = mode === 'weight' ? 'Weight only' : mode === 'angle' ? 'Angle only' : 'Free';
      app.setHud(`Tangent · ${hint}${e.altKey ? ' · broken' : ''}${linked ? ' · X/Y/Z linked' : ''}${unison ? ` · ${unison + 1} keys in unison` : ''}   (Ctrl: weight · Shift: angle · Alt: break · Shift+click: single handle)`);
      app.requestRender();
    }

    finishBox(op) {
      const app = this.app;
      if (!op.moved) {
        if (!op.shift) {
          app.sel.clear();
          app.onSelectionChanged();
        }
        return;
      }
      const x0 = Math.min(op.x0, op.x1);
      const x1 = Math.max(op.x0, op.x1);
      const y0 = Math.min(op.y0, op.y1);
      const y1 = Math.max(op.y0, op.y1);
      if (!op.shift && !op.subtract) app.sel.clear();
      app.renderer.hit.keys.forEach((h) => {
        if (app.dimmed(h.ch)) return;
        if (h.x >= x0 && h.x <= x1 && h.y >= y0 && h.y <= y1) {
          if (op.subtract) app.sel.removeKey(h.ch.id, h.uid);
          else app.sel.addKey(h.ch.id, h.uid);
        }
      });
      app.onSelectionChanged();
    }

    // ------------------------------------------------------------ modal G / S

    startModal(mode) {
      const app = this.app;
      if (this.op) return;
      const entries = this.keyEntries();
      if (!entries.length) {
        app.toast('Select keys first');
        return;
      }
      app.beginEdit(Array.from(new Set(entries.map((e) => e.ch.prop))));
      const op = { type: 'modal', mode, entries, axis: null, typed: '', x0: this.mouse.x, y0: this.mouse.y, mx: this.mouse.x, my: this.mouse.y, uids: new Set(entries.map((e) => e.uid)) };
      if (mode === 'scale') {
        let xs = [];
        let ys = [];
        entries.forEach((e) => {
          xs.push(this.view.x(e.t0));
          ys.push(app.chanScreenY(e.ch, app.settings.mode === 'speed' ? e.so || 0 : e.v0));
        });
        const px = app.settings.pivot === 'playhead' ? this.view.x(app.comp.time) : (Math.min(...xs) + Math.max(...xs)) / 2;
        const py = (Math.min(...ys) + Math.max(...ys)) / 2;
        op.pivotScreen = [px, py];
        if (Math.hypot(op.x0 - px, op.y0 - py) < 20) {
          op.x0 = px + 60;
          op.y0 = py;
          op.mx = op.x0;
          op.my = op.y0;
        }
      }
      this.op = op;
      this.canvas.classList.add('modal');
      this.applyModal();
    }

    modalKey(e) {
      const op = this.op;
      const k = e.key;
      if (k === 'Escape') this.finishModal(false);
      else if (k === 'Enter') this.finishModal(true);
      else if (k === 'x' || k === 'X') op.axis = op.axis === 'x' ? null : 'x';
      else if (k === 'y' || k === 'Y') op.axis = op.axis === 'y' ? null : 'y';
      else if (/^[0-9.]$/.test(k)) op.typed += k;
      else if (k === '-') op.typed = op.typed.startsWith('-') ? op.typed.slice(1) : '-' + op.typed;
      else if (k === 'Backspace') op.typed = op.typed.slice(0, -1);
      else if ((k === 'g' || k === 'G') && op.mode !== 'grab') {
        this.finishModal(false);
        this.startModal('grab');
        return true;
      } else if ((k === 's' || k === 'S') && op.mode !== 'scale') {
        this.finishModal(false);
        this.startModal('scale');
        return true;
      } else return false;
      if (this.op) this.applyModal();
      return true;
    }

    applyModal() {
      const app = this.app;
      const op = this.op;
      const v = this.view;
      const typed = op.typed !== '' && op.typed !== '-' && isFinite(parseFloat(op.typed)) ? parseFloat(op.typed) : null;
      const axisTxt = op.axis ? ` along ${op.axis.toUpperCase()}` : '';
      if (op.mode === 'grab') {
        let dt;
        let dDisp;
        if (typed !== null) {
          if (op.axis === 'y') {
            dt = 0;
            dDisp = typed;
          } else {
            dt = typed / app.comp.fps;
            dDisp = 0;
          }
        } else {
          dt = (op.mx - op.x0) / v.tPx;
          dDisp = -(op.my - op.y0) / v.yPx;
        }
        this.applyMove(op, dt, dDisp, op.axis || (typed !== null ? 'x' : null));
        const fr = Math.round(dt * app.comp.fps * 100) / 100;
        app.setHud(`Grab${axisTxt}  Δ ${fr} f · ${U.fmt(dDisp, 3)}${op.typed ? '  [' + op.typed + ']' : ''}   X/Y constrain · type a value · Enter/LMB confirm · Esc/RMB cancel`);
      } else {
        const [px, py] = op.pivotScreen;
        let f;
        if (typed !== null) f = typed;
        else {
          const d0 = Math.hypot(op.x0 - px, op.y0 - py) || 1;
          const d1 = Math.hypot(op.mx - px, op.my - py);
          const dot = (op.x0 - px) * (op.mx - px) + (op.y0 - py) * (op.my - py);
          f = (d1 / d0) * (dot < 0 ? -1 : 1);
        }
        const fx = op.axis === 'y' ? 1 : f;
        const fy = op.axis === 'x' ? 1 : f;
        this.applyScale(op, v.t(px), v.v(py), fx, fy);
        app.setHud(`Scale${axisTxt}  × ${U.fmt(f, 3)}${op.typed ? '  [' + op.typed + ']' : ''}   X/Y constrain · type a factor · Enter/LMB confirm · Esc/RMB cancel`);
      }
    }

    applyScale(op, pt, pDisp, fx, fy) {
      const app = this.app;
      app.restoreEdit();
      const speed = app.settings.mode === 'speed';
      const times = new Map();
      op.entries.forEach((e) => {
        const prop = e.ch.prop;
        const k = prop.keyByUid(e.uid);
        if (!k) return;
        times.set(prop.id + '|' + e.uid, { k, t: app.snapTime(pt + (e.t0 - pt) * fx) });
        const xf = app.chanXf(e.ch);
        const sc = (val) => ((pDisp + ((val - xf.o) * xf.s - pDisp) * fy) / xf.s) + xf.o;
        if (!speed) k.v[e.ch.dim] = sc(e.v0);
        else {
          const ei = prop.ei(e.ch.dim);
          if (k.oi === 'B' && e.so !== null) k.oe[ei].s = sc(e.so);
          if (k.ii === 'B' && e.si !== null) k.ie[ei].s = sc(e.si);
        }
        k.ta = false;
      });
      times.forEach((x) => (x.k.t = x.t));
      app.editProps().forEach((p) => {
        p.keys.sort((a, b) => a.t - b.t);
        p.touch();
      });
      app.requestRender();
    }

    finishModal(ok) {
      const app = this.app;
      const op = this.op;
      this.op = null;
      this.canvas.classList.remove('modal');
      app.setHud('');
      if (ok) app.commitEdit(op.mode === 'grab' ? 'Grab Keys' : 'Scale Keys', { prefer: op.uids });
      else app.cancelEdit();
    }

    cancelOp() {
      if (!this.op) return false;
      if (this.op.type === 'modal') {
        this.finishModal(false);
        return true;
      }
      if (['move', 'handle', 'lattice'].includes(this.op.type)) this.app.cancelEdit();
      this.op = null;
      this.app.requestRender();
      return true;
    }
  }

  AT.Graph = Graph;
})((globalThis.AT = globalThis.AT || {}));
