/*
 * Midcurve — application: state, sync with After Effects, edit sessions, tools and panel UI.
 */
(function (AT) {
  'use strict';

  const U = AT.U;
  const M = AT.Model;
  const T = AT.Tools;
  const UI = AT.UI;
  const $ = (s, r) => (r || document).querySelector(s);

  // Blender-like axis colours; palette for 1D properties.
  const AXIS = ['#f2545b', '#62d26f', '#4f9cf7', '#bdbdbd'];
  const RGBA = ['#ff5f5f', '#56d364', '#4f9cf7', '#c8c8c8'];
  const PALETTE = ['#f5a524', '#c77dff', '#2fd0c5', '#ff7eb6', '#a3e05f', '#ffd84a', '#7aa2ff', '#ff8a5b', '#5ee1a0', '#e879f9'];
  // Display › Channel colours. Colours are written for the dark graph; on the light graph they are
  // darkened to 3:1 (U.ensureContrast). The colour-blind set keeps X/Y/Z apart under protanopia,
  // deuteranopia and tritanopia (worst-case ΔE 40 against 12 for the standard red/green/blue).
  const CVD_AXIS = ['#ff6db6', '#f0e442', '#8f7bff', '#bdbdbd'];
  const PALETTES = {
    standard: { axis: AXIS, rgba: RGBA, oneD: PALETTE },
    colorblind: { axis: CVD_AXIS, rgba: CVD_AXIS, oneD: ['#e69f00', '#56b4e9', '#f0e442', '#cc79a7', '#009e73', '#ff6db6', '#9be7ff', '#d55e00'] },
  };
  const GRAPH_BG = { dark: [0x1c, 0x1c, 0x1c], light: [0xe9, 0xe9, 0xe9] };
  const UI_SCALES = [1, 1.15, 1.3, 1.5]; // nothing below 100%: targets would drop under 24px (WCAG 2.5.8)
  const IDENT = { s: 1, o: 0 };

  const DEFAULTS = {
    mode: 'value',
    normalize: false,
    ghost: true,
    showBuffer: true,
    allHandles: false,
    snap: true,
    follow: true,
    lattice: false,
    latticeRes: 3,
    pivot: 'center',
    relativePaste: true,
    easeInfluence: 33.333,
    toolOpts: {},
    chanW: 200,
    drawerW: 264,
    drawerOpen: true,
    chansOpen: true,
    tab: 'keys',
    syncKeySelection: false,
    linkDims: true,
    unisonTangents: true,
    colorMode: 'auto', // auto (follow After Effects) | dark | light
    palette: 'standard', // standard | colorblind
    uiScale: 1,
  };

  // ------------------------------------------------------------------ selection

  class Selection {
    constructor() {
      this.keys = new Map(); // chanId -> Set(uid)
      this.handles = new Set(); // chanId|uid|side
      this.active = null;
      this.version = 0;
    }
    clear() {
      this.keys.clear();
      this.handles.clear();
      this.active = null;
      this.version++;
    }
    clearHandles() {
      this.handles.clear();
      this.version++;
    }
    hasKey(c, u) {
      const s = this.keys.get(c);
      return !!(s && s.has(u));
    }
    addKey(c, u) {
      if (!this.keys.has(c)) this.keys.set(c, new Set());
      this.keys.get(c).add(u);
      this.version++;
    }
    removeKey(c, u) {
      const s = this.keys.get(c);
      if (s) {
        s.delete(u);
        if (!s.size) this.keys.delete(c);
      }
      this.version++;
    }
    toggleKey(c, u) {
      if (this.hasKey(c, u)) this.removeKey(c, u);
      else this.addKey(c, u);
    }
    keyCount() {
      let n = 0;
      this.keys.forEach((s) => (n += s.size));
      return n;
    }
    forEachKey(fn) {
      this.keys.forEach((s, c) => s.forEach((u) => fn(c, u)));
    }
    hasHandle(c, u, side) {
      return this.handles.has(c + '|' + u + '|' + side);
    }
    hasHandleOf(c, u) {
      return this.handles.has(c + '|' + u + '|in') || this.handles.has(c + '|' + u + '|out');
    }
    addHandle(c, u, side) {
      this.handles.add(c + '|' + u + '|' + side);
      this.version++;
    }
    toggleHandle(c, u, side) {
      const k = c + '|' + u + '|' + side;
      if (this.handles.has(k)) this.handles.delete(k);
      else this.handles.add(k);
      this.version++;
    }
    forEachHandle(fn) {
      this.handles.forEach((h) => {
        const a = h.split('|');
        const side = a.pop();
        const uid = a.pop();
        fn(a.join('|'), uid, side);
      });
    }
    /** Drop entries whose channel/key no longer exists. */
    prune(app) {
      this.keys.forEach((s, c) => {
        const ch = app.chanById.get(c);
        if (!ch) return this.keys.delete(c);
        s.forEach((u) => ch.prop.indexOfUid(u) < 0 && s.delete(u));
        if (!s.size) this.keys.delete(c);
      });
      this.forEachHandle((c, u, side) => {
        const ch = app.chanById.get(c);
        if (!ch || ch.prop.indexOfUid(u) < 0) this.handles.delete(c + '|' + u + '|' + side);
      });
      if (this.active) {
        const ch = app.chanById.get(this.active.chanId);
        if (!ch || ch.prop.indexOfUid(this.active.uid) < 0) this.active = null;
      }
      this.version++;
    }
  }

  /** Give new keys the uids of old keys at the same time so selection survives reloads. */
  function inheritUids(oldProp, newProp) {
    if (!oldProp) return;
    if (oldProp.keys.length === newProp.keys.length) {
      newProp.keys.forEach((k, i) => (k.uid = oldProp.keys[i].uid));
      return;
    }
    const byT = new Map();
    oldProp.keys.forEach((k) => byT.set(Math.round(k.t * 1e5), k.uid));
    newProp.keys.forEach((k) => {
      const u = byT.get(Math.round(k.t * 1e5));
      if (u) k.uid = u;
    });
  }

  // ------------------------------------------------------------------ app

  class App {
    constructor() {
      this.settings = this.loadSettings();
      this.view = new AT.View();
      this.sel = new Selection();
      this.buffers = new AT.BufferStore(10);
      this.lattice = new AT.Lattice();
      this.comp = null;
      this.props = [];
      this.propById = new Map();
      this.channels = [];
      this.chanById = new Map();
      this.hidden = new Set();
      this.locked = new Set();
      this.autoHidden = new Set();
      this.expanded = new Set();
      this.selChannels = new Set();
      this.pinnedIds = null;
      this.edit = null;
      this.slider = null;
      this.clip = null;
      this.hud = '';
      this.queue = Promise.resolve();
      this.sigBaseline = null;
      this.lastSelSig = '';
      this.status = 'idle';
      this.framedOnce = false;
      this.xfCache = new Map();
      this.frozenXf = null;
      this.renderPending = false;
      this.inspectorVersion = -1;
    }

    // ---------------------------------------------------------------- settings

    loadSettings() {
      let s = {};
      try {
        s = JSON.parse(localStorage.getItem('midcurve.settings') || '{}');
      } catch (e) {
        s = {};
      }
      const out = Object.assign({}, DEFAULTS, s);
      out.lattice = false;
      out.toolOpts = Object.assign({}, s.toolOpts || {});
      return out;
    }

    saveSettings() {
      try {
        localStorage.setItem('midcurve.settings', JSON.stringify(this.settings));
      } catch (e) {
        /* ignore */
      }
    }

    toolOpts(id) {
      if (!this.settings.toolOpts[id]) this.settings.toolOpts[id] = T.defaults(id);
      const d = T.defaults(id);
      Object.keys(d).forEach((k) => this.settings.toolOpts[id][k] === undefined && (this.settings.toolOpts[id][k] = d[k]));
      return this.settings.toolOpts[id];
    }

    // ---------------------------------------------------------------- display (theme, colours, size)

    /** Resolve a channel's colour for the current palette and graph theme. */
    chanColor(key) {
      const set = (PALETTES[this.settings.palette] || PALETTES.standard)[key[0]];
      const base = set[key[1] % set.length];
      const light = document.documentElement.classList.contains('theme-light');
      return U.ensureContrast(base, light ? GRAPH_BG.light : GRAPH_BG.dark, 3);
    }

    recolor() {
      if (!this.channels || !this.renderer) return;
      this.channels.forEach((ch) => (ch.color = this.chanColor(ch.colorKey)));
      this.renderChannels();
      this.updateInspector(true);
      this.requestRender();
    }

    applyDisplay() {
      const s = UI_SCALES.indexOf(this.settings.uiScale) >= 0 ? this.settings.uiScale : 1;
      UI.scale = s;
      document.documentElement.style.setProperty('--s', String(s));
      this.view.ruler = Math.round(24 * s);
      AT.Bridge.setColorMode(this.settings.colorMode);
    }

    setDisplay(key, value) {
      this.settings[key] = value;
      this.saveSettings();
      this.applyDisplay();
      if (key === 'palette') this.recolor();
      if (key === 'uiScale' && this.renderer) {
        this.renderer.resize();
        this.syncTopbar();
        this.requestRender();
      }
    }

    showDisplayMenu(anchor) {
      const st = this.settings;
      const opt = (key, value, label) => ({ label, checked: st[key] === value, action: () => this.setDisplay(key, value) });
      const r = anchor.getBoundingClientRect();
      UI.menu(r.left, r.bottom + 2, [
        { header: 'Theme' },
        opt('colorMode', 'auto', 'Follow After Effects'),
        opt('colorMode', 'dark', 'Dark'),
        opt('colorMode', 'light', 'Light'),
        { sep: true },
        { header: 'Channel colours' },
        opt('palette', 'standard', 'Standard (red, green, blue)'),
        opt('palette', 'colorblind', 'Colour-blind safe'),
        { sep: true },
        { header: 'Interface size' },
        ...UI_SCALES.map((v) => opt('uiScale', v, Math.round(v * 100) + '%')),
      ]);
    }

    // ---------------------------------------------------------------- startup

    async start() {
      await AT.Bridge.init();
      document.addEventListener('midcurve:theme', () => this.recolor());
      this.applyDisplay();
      this.buildUI();
      this.canvas = $('#graph');
      this.renderer = new AT.Renderer(this.canvas, this);
      this.graph = new AT.Graph(this, this.canvas);
      new ResizeObserver(() => {
        this.renderer.resize();
        this.syncTopbar();
        this.requestRender();
      }).observe($('#graph-wrap'));
      this.renderer.resize();
      document.addEventListener('keydown', (e) => this.onKey(e));
      window.addEventListener('mousemove', (e) => (this.mouseClient = { x: e.clientX, y: e.clientY }));
      await this.reload('start');
      this.schedulePoll(400);
    }

    host(cmd, args) {
      const run = () => AT.Bridge.call(cmd, args);
      const p = this.queue.then(run, run);
      this.queue = p.catch(() => {});
      return p;
    }

    setStatus(s, msg) {
      this.status = s;
      const dot = $('#sync-dot');
      if (dot) {
        dot.className = 'sync-dot ' + s;
        dot.title = msg || (s === 'ok' ? 'Synced with After Effects' : s === 'busy' ? 'Working…' : s === 'error' ? 'Error' : '');
      }
    }

    // ---------------------------------------------------------------- data

    async reload(reason) {
      if (this.edit) return;
      try {
        this.setStatus('busy');
        const ids = !this.settings.follow && this.pinnedIds ? this.pinnedIds : null;
        const st = await this.host('getState', { ids, ghost: this.settings.ghost, layerFallback: true });
        if (this.edit || this.slider) return;
        this.setState(st, reason);
        this.setStatus('ok');
      } catch (e) {
        this.setStatus('error', e.message);
        if (reason !== 'poll') this.toast(e.message, 'error');
      }
    }

    setState(st, reason) {
      const prevComp = this.comp;
      this.comp = st.comp;
      const old = this.propById;
      const props = (st.props || []).map((d) => {
        const p = new M.Prop(d);
        const o = old.get(p.id);
        inheritUids(o, p);
        // An edit made in AE (not by us): keep the previous state as a buffer curve.
        if (o && reason === 'external' && AT.bufferSignature(o.keys) !== AT.bufferSignature(p.keys)) this.buffers.push(o, 'Edit in AE');
        return p;
      });
      this.props = props;
      this.propById = new Map(props.map((p) => [p.id, p]));
      if (!this.settings.follow && !this.pinnedIds) this.pinnedIds = props.map((p) => p.id);
      if (this.settings.follow) this.pinnedIds = props.map((p) => p.id);
      this.buildChannels();
      // Selection: on a fresh selection take AE's selected keys; otherwise keep ours.
      const sig = props.map((p) => p.id).join(',');
      const newSet = sig !== this.lastSelSig;
      this.lastSelSig = sig;
      if (newSet && reason !== 'external') {
        this.sel.clear();
        this.channels.forEach((ch) => ch.prop.keys.forEach((k) => k.hostSel && this.sel.addKey(ch.id, k.uid)));
        this.selChannels.clear();
      }
      this.sel.prune(this);
      this.sigBaseline = null;
      this.xfCache.clear();
      if (!prevComp || !this.comp || prevComp.id !== this.comp.id || !this.framedOnce || (newSet && reason !== 'external')) {
        if (this.comp && this.props.length) {
          this.frameAll();
          this.framedOnce = true;
        } else if (this.comp) {
          this.view.fit({ t0: 0, t1: this.comp.duration, y0: 0, y1: 100 });
        }
      }
      if (this.settings.lattice) this.rebuildLattice();
      this.renderChannels();
      this.renderEmpty();
      this.updateInspector(true);
      this.renderBufferTab();
      this.requestRender();
    }

    buildChannels() {
      const chans = [];
      let oneD = 0;
      this.props.forEach((p) => {
        const labels = M.DIM_LABELS[Math.min(4, p.dims)] || [];
        for (let d = 0; d < p.dims; d++) {
          let colorKey;
          if (p.type === 'COLOR') colorKey = ['rgba', d];
          else if (p.dims > 1) colorKey = ['axis', Math.min(d, 3)];
          else {
            const m = /_(\d)$/.exec(p.matchName || '');
            colorKey = m ? ['axis', +m[1]] : ['oneD', oneD++];
          }
          const id = M.chanId(p.id, d);
          chans.push({ id, prop: p, dim: d, label: labels[d] || '', colorKey, color: this.chanColor(colorKey) });
        }
        // 2D layers still report a Z on Position/Scale/Anchor: hide it the first time we see it.
        if (p.dims === 3 && !p.threeD && /^ADBE (Position|Anchor Point|Scale)$/.test(p.matchName || '')) {
          const zid = M.chanId(p.id, 2);
          if (!this.autoHidden.has(zid)) {
            this.autoHidden.add(zid);
            this.hidden.add(zid);
          }
        }
      });
      this.channels = chans;
      this.chanById = new Map(chans.map((c) => [c.id, c]));
    }

    /** Visible channels. In the speed graph a shared-ease prop (spatial/colour) has one speed curve. */
    visibleChannels() {
      const speed = this.settings.mode === 'speed';
      const seen = new Set();
      return this.channels.filter((c) => {
        if (this.hidden.has(c.id)) return false;
        if (speed && c.prop.shared) {
          if (seen.has(c.prop.id)) return false;
          seen.add(c.prop.id);
        }
        return true;
      });
    }

    /** Channels whose buffer curve is drawn: the ones with selected keys/handles or selected in the list. */
    bufferChannels() {
      const s = new Set(this.selChannels);
      this.sel.keys.forEach((v, c) => s.add(c));
      this.sel.forEachHandle((c) => s.add(c));
      return s;
    }

    dimmed(ch) {
      return this.locked.has(ch.id);
    }

    /** Display transform for a channel: disp = (v - o) * s. Normalize maps each curve to [-1, 1]. */
    chanXf(ch) {
      if (!this.settings.normalize) return IDENT;
      if (this.frozenXf && this.frozenXf.has(ch.id)) return this.frozenXf.get(ch.id);
      const key = ch.id + ':' + this.settings.mode;
      const c = this.xfCache.get(key);
      if (c && c.ver === ch.prop.version) return c.xf;
      const b = ch.prop.bounds(ch.dim, this.settings.mode);
      const range = b.vMax - b.vMin;
      const xf = range > 1e-9 ? { s: 2 / range, o: (b.vMax + b.vMin) / 2 } : { s: 1, o: b.vMin };
      this.xfCache.set(key, { ver: ch.prop.version, xf });
      return xf;
    }

    chanScreenY(ch, val) {
      const xf = this.chanXf(ch);
      return this.view.y((val - xf.o) * xf.s);
    }

    snapTime(t) {
      if (!this.comp || !this.settings.snap) return t;
      return Math.round(t * this.comp.fps) / this.comp.fps;
    }

    frameToTime(f) {
      return f / this.comp.fps - (this.comp.displayStart || 0);
    }

    timeToFrame(t) {
      return (t + (this.comp.displayStart || 0)) * this.comp.fps;
    }

    fmtFrame(f) {
      return String(Math.round(f));
    }

    // ---------------------------------------------------------------- sync

    /** Poll AE adaptively: back off when the host is slow so big projects stay responsive. */
    schedulePoll(ms) {
      clearTimeout(this._pollTimer);
      this._pollTimer = setTimeout(async () => {
        const t0 = performance.now();
        await this.poll();
        const took = performance.now() - t0;
        this.schedulePoll(U.clamp(took * 8, 350, 2500));
      }, ms);
    }

    async poll() {
      if (!AT.Bridge.ready || this.edit || this.slider || (this.graph && this.graph.op) || document.hidden || this.polling) return;
      this.polling = true;
      try {
        const ids = this.props.map((p) => p.id);
        const r = await this.host('pulse', { ids, follow: this.settings.follow, layerFallback: true });
        if (this.edit || this.slider) return;
        if (!r.comp) {
          if (this.comp) this.setState({ comp: null, props: [] }, 'poll');
          return;
        }
        if (!this.comp || r.comp.id !== this.comp.id) return this.reload('comp');
        let dirty = false;
        if (!this.scrubbing && Math.abs(r.comp.time - this.comp.time) > 1e-9) {
          this.comp.time = r.comp.time;
          dirty = true;
        }
        ['waStart', 'waDur', 'duration'].forEach((k) => {
          if (r.comp[k] !== undefined && r.comp[k] !== this.comp[k]) {
            this.comp[k] = r.comp[k];
            dirty = true;
          }
        });
        if (this.settings.follow) {
          // Reload only when the Timeline selection really changed (not when our own edit disturbed it).
          const aeSel = r.sel.join(',');
          if (this.aeSel === null || this.aeSel === undefined) this.aeSel = aeSel;
          else if (aeSel !== this.aeSel) {
            this.aeSel = aeSel;
            if (aeSel !== ids.join(',')) return this.reload('selection');
          }
        }
        if (!this.sigBaseline) this.sigBaseline = r.sigs;
        else if (ids.some((id) => r.sigs[id] !== this.sigBaseline[id])) return this.reload('external');
        if (dirty) this.requestRender();
        this.setStatus('ok');
      } catch (e) {
        this.setStatus('error', e.message);
      } finally {
        this.polling = false;
      }
    }

    setTime(t) {
      if (!this.comp) return;
      this.comp.time = U.clamp(t, 0, this.comp.duration);
      this.scrubbing = true;
      this.requestRender();
      if (!this._sendTime) this._sendTime = U.throttle((x) => this.host('setTime', { t: x }).catch(() => {}), 40);
      this._sendTime(this.comp.time);
    }

    flushTime() {
      if (!this.comp) return;
      const t = this.comp.time;
      this.host('setTime', { t }).catch(() => {}).then(() => (this.scrubbing = false));
    }

    // ---------------------------------------------------------------- edit sessions

    beginEdit(props) {
      if (!this.edit) {
        this.edit = { snaps: new Map(), props: [] };
        // Freeze per-channel display transforms so normalized curves don't rescale mid-drag.
        if (this.settings.normalize) {
          this.frozenXf = new Map();
          this.channels.forEach((ch) => this.frozenXf.set(ch.id, this.chanXf(ch)));
        }
      }
      props.forEach((p) => {
        if (this.edit.snaps.has(p.id)) return;
        this.edit.snaps.set(p.id, p.snapshot());
        this.edit.props.push(p);
      });
    }

    editProps() {
      return this.edit ? this.edit.props : [];
    }

    restoreEdit() {
      if (!this.edit) return;
      this.edit.props.forEach((p) => p.restore(this.edit.snaps.get(p.id)));
    }

    cancelEdit() {
      if (!this.edit) return;
      this.restoreEdit();
      this.edit = null;
      this.frozenXf = null;
      this.sel.prune(this);
      this.afterEdit();
    }

    async commitEdit(label, opts) {
      const o = opts || {};
      const ed = this.edit;
      if (!ed) return;
      this.edit = null;
      this.frozenXf = null;
      const fd = this.comp ? this.comp.frameDur : 1 / 30;
      ed.props.forEach((p) => p.normalize(fd, o.prefer));
      const changed = ed.props.filter((p) => AT.bufferSignature(p.keys) !== AT.bufferSignature(ed.snaps.get(p.id)));
      this.sel.prune(this);
      if (!o.keepLattice && this.settings.lattice) this.rebuildLattice();
      this.afterEdit();
      if (!changed.length) return;
      if (!o.noBuffer) changed.forEach((p) => this.buffers.push({ id: p.id, keys: ed.snaps.get(p.id) }, label));
      this.renderBufferTab();
      try {
        this.setStatus('busy');
        const selOf = (p) => {
          const s = new Set();
          this.sel.forEachKey((c, u) => M.parseChanId(c).propId === p.id && s.add(u));
          return s;
        };
        const res = await this.host('applyKeys', { label, props: changed.map((p) => p.toHost(selOf(p))), ghost: this.settings.ghost, select: this.settings.syncKeySelection });
        // Our own write may have nudged AE's Timeline selection: adopt it rather than reloading.
        if (res.sel) this.aeSel = res.sel.join(',');
        this.absorbProps(res.props);
        if (res.comp && this.comp) Object.assign(this.comp, { duration: res.comp.duration, waStart: res.comp.waStart, waDur: res.comp.waDur });
        this.sigBaseline = null;
        this.setStatus('ok');
      } catch (e) {
        this.setStatus('error', e.message);
        this.toast(label + ' failed: ' + e.message, 'error');
        changed.forEach((p) => p.restore(ed.snaps.get(p.id)));
        this.sel.prune(this);
        this.requestRender();
        this.reload('error');
      }
    }

    /** Merge fresh host data into existing props (keeps object identity and uids). */
    absorbProps(list) {
      if (!list) return;
      if (this.edit) {
        this.sigBaseline = null;
        return;
      }
      list.forEach((d) => {
        const p = this.propById.get(d.id);
        if (!p) return;
        const np = new M.Prop(d);
        inheritUids(p, np);
        p.keys = np.keys;
        p.expr = np.expr;
        p.ghost = np.ghost;
        p.val = np.val;
        p.touch();
      });
      this.sel.prune(this);
      this.xfCache.clear();
      this.updateInspector(true);
      this.renderChannels();
      this.requestRender();
    }

    afterEdit() {
      this.xfCache.clear();
      this.updateInspector(true);
      this.requestRender();
    }

    // ---------------------------------------------------------------- selection helpers

    onSelectionChanged() {
      if (this.settings.lattice && !(this.graph && this.graph.op && this.graph.op.type === 'lattice')) this.rebuildLattice();
      this.updateInspector(true);
      this.renderChannels(true);
      this.renderBufferTab();
      this.requestRender();
    }

    selectedKeyRefs() {
      const out = [];
      this.sel.forEachKey((c, u) => {
        const ch = this.chanById.get(c);
        if (!ch) return;
        const i = ch.prop.indexOfUid(u);
        if (i >= 0) out.push({ ch, uid: u, i, prop: ch.prop, dim: ch.dim });
      });
      return out;
    }

    /** Keys to act on: selected keys, else keys owning selected handles. */
    targetKeyRefs() {
      const refs = this.selectedKeyRefs();
      if (refs.length) return refs;
      const out = [];
      this.sel.forEachHandle((c, u) => {
        const ch = this.chanById.get(c);
        if (!ch) return;
        const i = ch.prop.indexOfUid(u);
        if (i >= 0 && !out.some((r) => r.ch === ch && r.uid === u)) out.push({ ch, uid: u, i, prop: ch.prop, dim: ch.dim });
      });
      return out;
    }

    targetChannels() {
      const sel = this.visibleChannels().filter((c) => this.selChannels.has(c.id));
      return (sel.length ? sel : this.visibleChannels()).filter((c) => !this.dimmed(c));
    }

    selectAll() {
      this.sel.clear();
      this.visibleChannels().forEach((ch) => !this.dimmed(ch) && ch.prop.keys.forEach((k) => this.sel.addKey(ch.id, k.uid)));
      this.onSelectionChanged();
    }

    deselectAll() {
      this.sel.clear();
      this.lattice.selected.clear();
      this.onSelectionChanged();
    }

    invertSelection() {
      const old = new Set();
      this.sel.forEachKey((c, u) => old.add(c + '|' + u));
      this.sel.clear();
      this.visibleChannels().forEach((ch) => ch.prop.keys.forEach((k) => !old.has(ch.id + '|' + k.uid) && this.sel.addKey(ch.id, k.uid)));
      this.onSelectionChanged();
    }

    // ---------------------------------------------------------------- view

    boundsOf(entries) {
      let t0 = Infinity;
      let t1 = -Infinity;
      let y0 = Infinity;
      let y1 = -Infinity;
      entries.forEach(([t, y]) => {
        t0 = Math.min(t0, t);
        t1 = Math.max(t1, t);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      });
      return { t0, t1, y0, y1 };
    }

    frameAll() {
      const pts = [];
      this.visibleChannels().forEach((ch) => {
        const b = ch.prop.bounds(ch.dim, this.settings.mode);
        const xf = this.chanXf(ch);
        if (ch.prop.keys.length) {
          pts.push([b.tMin, (b.vMin - xf.o) * xf.s], [b.tMax, (b.vMax - xf.o) * xf.s]);
        } else if (this.comp) pts.push([0, (b.vMin - xf.o) * xf.s], [this.comp.duration, (b.vMax - xf.o) * xf.s]);
      });
      if (!pts.length) {
        if (this.comp) this.view.fit({ t0: 0, t1: this.comp.duration, y0: -1, y1: 1 });
        this.requestRender();
        return;
      }
      this.view.fit(this.boundsOf(pts), { minY: this.settings.normalize ? 0.5 : 1 });
      this.requestRender();
    }

    frameSelected() {
      const refs = this.targetKeyRefs();
      if (!refs.length) return this.frameAll();
      const pts = [];
      const speed = this.settings.mode === 'speed';
      refs.forEach((r) => {
        const xf = this.chanXf(r.ch);
        const k = r.prop.keys[r.i];
        const Y = (v) => (v - xf.o) * xf.s;
        if (speed) {
          [r.prop.inSpeed(r.i, r.dim), r.prop.outSpeed(r.i, r.dim)].forEach((s) => s !== null && pts.push([k.t, Y(s)]));
        } else {
          pts.push([k.t, Y(k.v[r.dim])]);
          ['in', 'out'].forEach((side) => {
            const h = r.prop.handlePoint(r.i, r.dim, side);
            if (h) pts.push([h.t, Y(h.v)]);
          });
        }
      });
      const b = this.boundsOf(pts);
      this.view.fit(b, { minT: 10 / (this.comp ? this.comp.fps : 30), minY: Math.max(1e-3, Math.abs(b.y0) * 0.1) });
      this.requestRender();
    }

    requestRender() {
      if (this.renderPending) return;
      this.renderPending = true;
      requestAnimationFrame(() => {
        this.renderPending = false;
        if (this.renderer) this.renderer.draw();
        if (this.sel.version !== this.inspectorVersion) this.updateInspector();
      });
    }

    setHud(t) {
      this.hud = t;
      this.requestRender();
    }

    hudText() {
      return this.hud;
    }

    toast(msg, kind) {
      UI.toast(msg, kind);
    }

    closeMenus() {
      UI.closeMenus();
    }

    // ---------------------------------------------------------------- key operations

    /** Run fn over target keys inside an edit and commit. */
    /** Visible dimensions whose tangents move together, or null when linking doesn't apply. */
    linkedDims(prop) {
      if (!this.settings.linkDims || prop.shared || prop.easeDims < 2) return null;
      const out = [];
      for (let d = 0; d < prop.dims; d++) if (!this.hidden.has(M.chanId(prop.id, d))) out.push(d);
      return out.length > 1 ? out : null;
    }

    /** Add refs for the linked dimensions of every referenced key. */
    expandLinked(refs) {
      const out = refs.slice();
      const have = new Set(refs.map((r) => r.prop.id + '|' + r.uid + '|' + r.dim));
      refs.forEach((r) => {
        const dims = this.linkedDims(r.prop);
        if (!dims) return;
        dims.forEach((d) => {
          const key = r.prop.id + '|' + r.uid + '|' + d;
          if (have.has(key)) return;
          have.add(key);
          const ch = this.chanById.get(M.chanId(r.prop.id, d));
          if (ch) out.push({ ch, uid: r.uid, i: r.i, prop: r.prop, dim: d });
        });
      });
      return out;
    }

    withKeys(label, fn, opts) {
      const refs = this.expandLinked(this.targetKeyRefs());
      if (!refs.length) {
        this.toast('Select keys first');
        return;
      }
      this.beginEdit(Array.from(new Set(refs.map((r) => r.prop))));
      fn(refs);
      this.editProps().forEach((p) => p.touch());
      this.commitEdit(label, opts);
    }

    setInterp(type) {
      this.withKeys(type === 'L' ? 'Linear' : type === 'H' ? 'Hold' : 'Bezier', (refs) => {
        refs.forEach((r) => {
          const k = r.prop.keys[r.i];
          if (type === 'H') {
            k.oi = 'H';
            return;
          }
          if (type === 'L') {
            k.ii = 'L';
            k.oi = 'L';
            k.ta = false;
            return;
          }
          // To Bezier: keep the current visual slope so linear keys stay straight.
          const e = r.prop.ei(r.dim);
          if (k.ii !== 'B') {
            const s = r.prop.inSpeed(r.i, r.dim);
            k.ii = 'B';
            k.ie[e] = M.ease(s === null ? 0 : s, 33.333);
          }
          if (k.oi !== 'B') {
            const s = k.oi === 'H' ? 0 : r.prop.outSpeed(r.i, r.dim);
            k.oi = 'B';
            k.oe[e] = M.ease(s === null ? 0 : s, 33.333);
          }
          k.tc = false;
        });
      });
    }

    setHandleType(kind) {
      const label = { auto: 'Auto Bezier', aligned: 'Continuous Tangents', broken: 'Break Tangents', flat: 'Flat Tangents' }[kind];
      this.withKeys(label, (refs) => {
        refs.forEach((r) => {
          const p = r.prop;
          const k = p.keys[r.i];
          const e = p.ei(r.dim);
          if (kind === 'broken') {
            k.tc = false;
            k.ta = false;
            return;
          }
          k.ii = k.ii === 'H' ? 'B' : k.ii === 'L' ? 'B' : k.ii;
          if (k.oi !== 'H') k.oi = 'B';
          if (kind === 'flat') {
            k.ie[e].s = 0;
            k.oe[e].s = 0;
            k.tc = true;
            k.ta = false;
          } else if (kind === 'aligned') {
            const s = r.i === 0 ? k.oe[e].s : r.i === p.keys.length - 1 ? k.ie[e].s : (k.ie[e].s + k.oe[e].s) / 2;
            k.ie[e].s = s;
            k.oe[e].s = s;
            k.tc = true;
            k.ta = false;
          } else if (kind === 'auto') {
            const prev = p.keys[r.i - 1];
            const next = p.keys[r.i + 1];
            let s = 0;
            if (prev && next) s = p.shared ? (p.avgSpeed(r.i - 1, r.dim) + p.avgSpeed(r.i, r.dim)) / 2 : (next.v[r.dim] - prev.v[r.dim]) / (next.t - prev.t);
            k.ie[e] = M.ease(s, M.DEFAULT_INF);
            k.oe[e] = M.ease(s, M.DEFAULT_INF);
            k.tc = true;
            k.ta = true;
          }
        });
      });
    }

    easeKeys(side) {
      const inf = U.clamp(+this.settings.easeInfluence || 33.333, 0.1, 100);
      const label = side === 'in' ? 'Ease In' : side === 'out' ? 'Ease Out' : 'Easy Ease';
      this.withKeys(label, (refs) => {
        refs.forEach((r) => {
          const k = r.prop.keys[r.i];
          const e = r.prop.ei(r.dim);
          if (side !== 'out' && r.i > 0) {
            k.ii = 'B';
            k.ie[e] = M.ease(0, inf);
          }
          if (side !== 'in' && r.i < r.prop.keys.length - 1) {
            k.oi = 'B';
            k.oe[e] = M.ease(0, inf);
          }
          k.ta = false;
          k.tc = k.ii === 'B' && k.oi === 'B' && k.ie[e].s === k.oe[e].s;
        });
      });
    }

    deleteKeys() {
      const refs = this.selectedKeyRefs();
      if (!refs.length) return;
      this.beginEdit(Array.from(new Set(refs.map((r) => r.prop))));
      const byProp = new Map();
      refs.forEach((r) => {
        if (!byProp.has(r.prop)) byProp.set(r.prop, []);
        byProp.get(r.prop).push(r.uid);
      });
      byProp.forEach((uids, p) => p.removeKeys(uids));
      this.sel.clear();
      this.commitEdit('Delete Keys');
    }

    insertKeyAtPlayhead() {
      if (!this.comp) return;
      const chans = this.targetChannels();
      if (!chans.length) return;
      const t = this.snapTime(this.comp.time);
      this.beginEdit(Array.from(new Set(chans.map((c) => c.prop))));
      this.sel.clear();
      chans.forEach((ch) => {
        const k = ch.prop.insertKey(t);
        this.sel.addKey(ch.id, k.uid);
      });
      this.commitEdit('Insert Key');
      this.onSelectionChanged();
    }

    nudge(df, dvSteps) {
      const refs = this.selectedKeyRefs();
      if (!refs.length) return;
      this.beginEdit(Array.from(new Set(refs.map((r) => r.prop))));
      const step = U.niceStep(this.view.yPx, 10);
      const seen = new Set();
      refs.forEach((r) => {
        const k = r.prop.keys[r.i];
        if (df && !seen.has(r.prop.id + k.uid)) {
          seen.add(r.prop.id + k.uid);
          k.t = this.snapTime(k.t + df / this.comp.fps);
        }
        if (dvSteps && this.settings.mode === 'value') k.v[r.dim] += (dvSteps * step) / this.chanXf(r.ch).s;
      });
      this.editProps().forEach((p) => {
        p.keys.sort((a, b) => a.t - b.t);
        p.touch();
      });
      this.commitEdit('Nudge Keys', { prefer: new Set(refs.map((r) => r.uid)) });
    }

    // ---------------------------------------------------------------- ease clipboard

    copyEase() {
      const C = AT.EaseClipboard;
      let src = null;
      const handles = [];
      this.sel.forEachHandle((c, u, side) => handles.push({ c, u, side }));
      const refs = this.selectedKeyRefs();
      if (handles.length && refs.length <= 1) {
        const h = handles[0];
        const ch = this.chanById.get(h.c);
        src = { handle: { prop: ch.prop, dim: ch.dim, i: ch.prop.indexOfUid(h.u), side: h.side } };
      } else if (refs.length) {
        const chId = this.sel.active && this.sel.keys.has(this.sel.active.chanId) ? this.sel.active.chanId : refs[0].ch.id;
        const ch = this.chanById.get(chId);
        const idx = refs.filter((r) => r.ch === ch).map((r) => r.i).sort((a, b) => a - b);
        src = { keys: { prop: ch.prop, dim: ch.dim, idx } };
      } else {
        const ch = this.targetChannels()[0];
        if (ch) src = { curve: { prop: ch.prop, dim: ch.dim } };
      }
      this.clip = src ? C.copy(src) : null;
      this.toast(this.clip ? 'Copied: ' + C.describe(this.clip) : 'Nothing to copy');
      this.renderKeysTab();
    }

    pasteEase(sides) {
      const C = AT.EaseClipboard;
      if (!this.clip) {
        this.toast('Ease clipboard is empty (Ctrl+C on keys or a handle)');
        return;
      }
      const targets = { handles: [], keys: [], curves: [] };
      this.sel.forEachHandle((c, u, side) => {
        const ch = this.chanById.get(c);
        if (ch) targets.handles.push({ prop: ch.prop, dim: ch.dim, i: ch.prop.indexOfUid(u), side });
      });
      const refs = this.selectedKeyRefs();
      const byCh = new Map();
      refs.forEach((r) => {
        if (!byCh.has(r.ch)) byCh.set(r.ch, []);
        byCh.get(r.ch).push(r.i);
      });
      byCh.forEach((idx, ch) => targets.keys.push({ prop: ch.prop, dim: ch.dim, idx: idx.sort((a, b) => a - b) }));
      if (sides && sides !== 'auto') targets.handles = [];
      if (!targets.handles.length && !targets.keys.length) this.targetChannels().forEach((ch) => targets.curves.push({ prop: ch.prop, dim: ch.dim }));
      const props = new Set([...targets.handles, ...targets.keys, ...targets.curves].map((x) => x.prop));
      if (!props.size) return;
      this.beginEdit(Array.from(props));
      C.paste(this.clip, targets, { relative: this.settings.relativePaste, sides: sides || 'auto' });
      this.commitEdit('Paste Ease');
    }

    // ---------------------------------------------------------------- tools

    /** Build a tool context (starts an edit). Returns null when there is nothing to act on. */
    buildToolCtx(tool) {
      if (!this.comp || !this.props.length) {
        this.toast('Nothing loaded — select animated properties in the Timeline');
        return null;
      }
      if (this.edit) return null;
      let items = [];
      const inserted = [];
      let selectAfter = null;
      this.sel.keys.forEach((uids, chanId) => {
        const ch = this.chanById.get(chanId);
        if (!ch || this.hidden.has(chanId) || this.dimmed(ch)) return;
        items.push({ prop: ch.prop, dim: ch.dim, sel: tool.scope === 'curve' ? new Set(ch.prop.keys.map((k) => k.uid)) : new Set(uids) });
      });
      // Pose tools (Tween, Blend…) work at the playhead: unless the playhead sits on a selected key,
      // they act on the key at the playhead of the selected curves, inserting it when missing.
      if (tool.scope === 'pose') {
        const t = this.snapTime(this.comp.time);
        const half = 0.5 / this.comp.fps;
        const onPlayhead = items.some((it) => it.prop.keys.some((k) => it.sel.has(k.uid) && Math.abs(k.t - t) < half));
        if (!onPlayhead) {
          const chans = items.length ? items.map((it) => this.chanById.get(M.chanId(it.prop.id, it.dim))) : this.targetChannels();
          if (!chans.length) {
            this.toast('No visible curves');
            return null;
          }
          const props = Array.from(new Set(chans.map((c) => c.prop)));
          this.beginEdit(props);
          const byProp = new Map();
          props.forEach((p) => {
            const near = p.keys.find((k) => Math.abs(k.t - t) < half);
            const k = near || p.insertKey(t);
            byProp.set(p, k.uid);
            if (!near) inserted.push(k.uid);
          });
          items = chans.map((ch) => ({ prop: ch.prop, dim: ch.dim, sel: new Set([byProp.get(ch.prop)]) }));
          selectAfter = items.map((it) => [M.chanId(it.prop.id, it.dim), byProp.get(it.prop)]);
        }
      }
      if (!items.length) {
        const chans = this.targetChannels();
        if (!chans.length) {
          this.toast('No visible curves');
          return null;
        }
        chans.forEach((ch) => items.push({ prop: ch.prop, dim: ch.dim, sel: new Set(ch.prop.keys.map((k) => k.uid)) }));
      }
      this.beginEdit(Array.from(new Set(items.map((i) => i.prop))));
      const props = Array.from(new Set(items.map((i) => i.prop)));
      return {
        items,
        props,
        orig: new Map(props.map((p) => [p.id, p.withKeys(p.keys)])),
        base: new Map(props.map((p) => [p.id, p.snapshot()])),
        buffer: (p) => this.buffers.get(p),
        time: this.comp.time,
        fps: this.comp.fps,
        frameDur: this.comp.frameDur,
        snap: this.settings.snap,
        seed: (this.toolSeed = (this.toolSeed || 0) + 1),
        active: new Map(this.sel.active ? [[this.sel.active.chanId, this.sel.active.uid]] : []),
        frameToTime: (f) => this.frameToTime(f),
        cache: {},
        inserted,
        selectAfter,
        mods: { alt: false },
      };
    }

    /** After a pose tool keyed the playhead, select the keys it worked on. */
    selectToolKeys(ctx) {
      if (!ctx.selectAfter) return;
      this.sel.clear();
      ctx.selectAfter.forEach(([chanId, uid], j) => {
        this.sel.addKey(chanId, uid);
        if (j === 0) this.sel.active = { chanId, uid };
      });
    }

    sliderStart(tool) {
      if (this.slider || this.edit || (this.graph && this.graph.op)) return false;
      const ctx = this.buildToolCtx(tool);
      if (!ctx) return false;
      this.slider = { tool, ctx, opts: this.toolOpts(tool.id), result: null, value: 0 };
      return true;
    }

    sliderChange(v, e) {
      const s = this.slider;
      if (!s) return;
      s.value = v;
      if (e) s.ctx.mods = { alt: !!e.altKey };
      s.ctx.props.forEach((p) => p.restore(s.ctx.base.get(p.id)));
      try {
        s.result = s.tool.apply(s.ctx, v, s.opts) || null;
      } catch (e) {
        console.error(e);
        this.toast(s.tool.name + ': ' + e.message, 'error');
      }
      const altHint = s.tool.altHint ? (s.ctx.mods.alt ? `   [Alt: ${s.tool.altHint}]` : `   Alt: ${s.tool.altHint}`) : '';
      const step = e && e.keyboard
        ? '   Arrows: 1% · Shift+arrows: 10% · Enter: apply · Esc: cancel'
        : e && e.ladder
          ? `   Step ${Math.round(e.ladder * 1000) / 10}% (up/down to change)`
          : '   Shift: overshoot · Ctrl: snap · Middle-drag: fine steps';
      this.setHud(`${s.tool.name}  ${UI.fmtPct(v) || '0%'}${altHint}${step}`);
    }

    sliderEnd(v, cancel) {
      const s = this.slider;
      if (!s) return;
      this.slider = null;
      this.setHud('');
      if (cancel || (v === 0 && !s.ctx.inserted.length)) {
        this.cancelEdit();
        return;
      }
      if (v !== s.value) this.sliderChange(v);
      this.selectToolKeys(s.ctx);
      this.applyToolSelection(s.ctx, s.result);
      this.commitEdit(s.tool.name, { prefer: new Set((s.result && s.result.select) || []) });
    }

    applyToolSelection(ctx, result) {
      if (!result || !result.select || !result.select.length) return;
      const uids = new Set(result.select);
      ctx.items.forEach((it) => it.prop.keys.forEach((k) => uids.has(k.uid) && this.sel.addKey(M.chanId(it.prop.id, it.dim), k.uid)));
      this.sel.version++;
    }

    async runCommand(id) {
      const tool = T.tools[id];
      if (this.edit || this.slider) return;
      const ctx = this.buildToolCtx(tool);
      if (!ctx) return;
      let res;
      try {
        res = tool.apply(ctx, this.toolOpts(id)) || {};
      } catch (e) {
        console.error(e);
        this.cancelEdit();
        this.toast(tool.name + ': ' + e.message, 'error');
        return;
      }
      if (res.error) {
        this.cancelEdit();
        this.toast(res.message, 'error');
        return;
      }
      this.selectToolKeys(ctx);
      this.applyToolSelection(ctx, res);
      await this.commitEdit(tool.name, { prefer: new Set(res.select || []) });
      if (res.hostOps && res.hostOps.length) await this.runHostOps(res.hostOps, tool.name);
      if (res.message) this.toast(res.message);
      this.onSelectionChanged();
    }

    async runHostOps(ops, label) {
      try {
        const exprs = ops.filter((o) => o.type === 'expression');
        if (exprs.length) {
          const r = await this.host('setExpression', { label, items: exprs.map((o) => ({ id: o.id, text: o.text })), ghost: this.settings.ghost });
          this.absorbProps(r.props);
          this.sigBaseline = null;
        }
        for (const o of ops.filter((x) => x.type === 'workArea')) {
          const c = await this.host('setWorkArea', o);
          if (c && this.comp) Object.assign(this.comp, { duration: c.duration, waStart: c.waStart, waDur: c.waDur });
        }
        this.requestRender();
      } catch (e) {
        this.toast(label + ': ' + e.message, 'error');
      }
    }

    // ---------------------------------------------------------------- buffers

    focusProp() {
      if (this.sel.active) {
        const ch = this.chanById.get(this.sel.active.chanId);
        if (ch) return ch.prop;
      }
      const refs = this.selectedKeyRefs();
      if (refs.length) return refs[0].prop;
      const chs = this.channels.filter((c) => this.selChannels.has(c.id));
      if (chs.length) return chs[0].prop;
      return this.props[0] || null;
    }

    bufferTargets() {
      const set = new Set(this.selectedKeyRefs().map((r) => r.prop));
      this.channels.forEach((c) => this.selChannels.has(c.id) && set.add(c.prop));
      if (!set.size && this.focusProp()) set.add(this.focusProp());
      return Array.from(set);
    }

    bufferSnapshot() {
      let n = 0;
      this.bufferTargets().forEach((p) => this.buffers.push(p, 'Snapshot') && n++);
      this.toast(n ? `Stored ${n} buffer curve${n === 1 ? '' : 's'}` : 'Buffer already matches the curve');
      this.renderBufferTab();
      this.requestRender();
    }

    bufferSwap() {
      const props = this.bufferTargets().filter((p) => this.buffers.list(p.id).length);
      if (!props.length) {
        this.toast('No buffer curve yet — edit or snapshot first');
        return;
      }
      this.beginEdit(props);
      props.forEach((p) => {
        const keys = this.buffers.swap(p);
        if (keys) {
          p.keys = keys;
          p.touch();
        }
      });
      this.commitEdit('Swap Buffer', { noBuffer: true });
      this.renderBufferTab();
    }

    // ---------------------------------------------------------------- lattice

    toggleLattice(on) {
      this.settings.lattice = on === undefined ? !this.settings.lattice : on;
      if (this.settings.lattice && this.settings.mode !== 'value') {
        this.settings.mode = 'value';
        this.syncTopbar();
      }
      if (this.settings.lattice) this.rebuildLattice();
      else this.lattice.active = false;
      if (this.settings.lattice && !this.lattice.active) this.toast('Select two or more keys to place a lattice');
      this.syncTopbar();
      this.requestRender();
    }

    rebuildLattice() {
      const L = this.lattice;
      L.active = false;
      if (!this.settings.lattice || this.settings.mode !== 'value') return;
      const entries = [];
      this.selectedKeyRefs().forEach((r) => {
        const xf = this.chanXf(r.ch);
        const k = r.prop.keys[r.i];
        const Y = (v) => (v - xf.o) * xf.s;
        entries.push({ ch: r.ch, uid: r.uid, side: null, x: k.t, y: Y(k.v[r.dim]), xf });
        ['in', 'out'].forEach((side) => {
          const h = r.prop.handlePoint(r.i, r.dim, side);
          if (h) entries.push({ ch: r.ch, uid: r.uid, side, x: h.t, y: Y(h.v), xf });
        });
      });
      L.active = L.build(entries, this.settings.latticeRes, { x: 16 / this.view.tPx, y: 16 / this.view.yPx });
    }

    latticeProps() {
      return Array.from(new Set(this.lattice.entries.map((e) => e.ch.prop)));
    }

    /** Apply the lattice deformation to the captured entries (absolute, from rest positions). */
    applyLattice() {
      const L = this.lattice;
      const keyT = new Map();
      const keyV = [];
      const handles = [];
      L.entries.forEach((e) => {
        const p = L.deform(e.x, e.y);
        const v = p.y / e.xf.s + e.xf.o;
        if (e.side) handles.push({ e, t: p.x, v });
        else {
          const id = e.ch.prop.id + '|' + e.uid;
          if (!keyT.has(id)) keyT.set(id, { prop: e.ch.prop, uid: e.uid, ts: [] });
          keyT.get(id).ts.push(p.x);
          keyV.push({ e, v });
        }
      });
      keyT.forEach((x) => {
        const k = x.prop.keyByUid(x.uid);
        if (k) k.t = this.snapTime(U.mean(x.ts));
      });
      keyV.forEach(({ e, v }) => {
        const k = e.ch.prop.keyByUid(e.uid);
        if (k) k.v[e.ch.dim] = v;
      });
      const props = this.latticeProps();
      props.forEach((p) => {
        p.keys.sort((a, b) => a.t - b.t);
        p.touch();
      });
      handles.forEach(({ e, t, v }) => {
        const p = e.ch.prop;
        const i = p.indexOfUid(e.uid);
        if (i < 0) return;
        const k = p.keys[i];
        const side = e.side;
        if ((side === 'out' && i >= p.keys.length - 1) || (side === 'in' && i <= 0)) return;
        const dt = side === 'out' ? p.keys[i + 1].t - k.t : k.t - p.keys[i - 1].t;
        if (!(dt > 0)) return;
        const ease = (side === 'out' ? k.oe : k.ie)[p.ei(e.ch.dim)];
        const h = U.clamp(side === 'out' ? t - k.t : k.t - t, (M.MIN_INF / 100) * dt, dt);
        ease.i = M.clampInf((h / dt) * 100);
        ease.s = (side === 'out' ? v - k.v[e.ch.dim] : k.v[e.ch.dim] - v) / h;
        k.ta = false;
      });
      props.forEach((p) => {
        p.keys.forEach((k) => {
          if (k.tc && k.ie.some((e, j) => Math.abs(e.s - k.oe[j].s) > 1e-6 * (1 + Math.abs(e.s)))) k.tc = false;
        });
        p.touch();
      });
      this.requestRender();
    }

    // ---------------------------------------------------------------- misc commands

    async undo() {
      try {
        await this.host('undo');
        this.sigBaseline = null;
        await this.reload('undo');
      } catch (e) {
        this.toast(e.message, 'error');
      }
    }

    async redo() {
      try {
        await this.host('redo');
        this.sigBaseline = null;
        await this.reload('undo');
      } catch (e) {
        this.toast(e.message, 'error');
      }
    }

    async separateDims(prop, on) {
      try {
        const r = await this.host('separateDimensions', { id: prop.id, on });
        const ids = [];
        this.props.forEach((p) => (p.id === prop.id ? ids.push(...r.ids) : ids.push(p.id)));
        this.pinnedIds = ids;
        this.settings.follow = false;
        this.syncTopbar();
        this.toast(on ? 'Dimensions separated — showing X/Y separately (pinned)' : 'Dimensions joined (pinned)');
        await this.reload('separate');
      } catch (e) {
        this.toast(e.message, 'error');
      }
    }

    setMode(mode) {
      if (this.graph && this.graph.op) return;
      this.settings.mode = mode;
      if (mode === 'speed' && this.settings.lattice) this.toggleLattice(false);
      this.xfCache.clear();
      this.saveSettings();
      this.syncTopbar();
      this.frameAll();
      this.updateInspector(true);
    }

    toggleSetting(key) {
      this.settings[key] = !this.settings[key];
      this.saveSettings();
      this.xfCache.clear();
      this.syncTopbar();
      if (key === 'normalize') this.frameAll();
      if (key === 'linkDims' || key === 'unisonTangents') this.renderKeysTab();
      if (key === 'ghost' && this.settings.ghost) this.reload('ghost');
      if (key === 'follow') {
        this.aeSel = null;
        if (this.settings.follow) this.reload('follow');
        else this.pinnedIds = this.props.map((p) => p.id);
        this.toast(this.settings.follow ? 'Following the Timeline selection' : 'Pinned the current curves');
      }
      this.requestRender();
    }

    // ================================================================= UI

    buildUI() {
      this.buildTopbar();
      this.buildSliderbar();
      this.buildDrawer();
      this.buildInspector();
      this.buildSplitters();
      $('#chan-filter').addEventListener('input', () => this.renderChannels());
      this.applyLayout();
    }

    isNarrow() {
      return window.innerWidth <= 720;
    }

    /** Side panels: docked columns normally, toggleable overlays on narrow panels. */
    togglePanel(which) {
      const app = $('#app');
      if (this.isNarrow()) {
        const cls = which === 'drawer' ? 'ov-drawer' : 'ov-chans';
        const on = !app.classList.contains(cls);
        app.classList.remove('ov-drawer', 'ov-chans');
        app.classList.toggle(cls, on);
      } else {
        const key = which === 'drawer' ? 'drawerOpen' : 'chansOpen';
        this.settings[key] = !this.settings[key];
        this.saveSettings();
        this.applyLayout();
      }
      this.syncTopbar();
    }

    applyLayout() {
      const app = $('#app');
      app.style.setProperty('--chan-w', this.settings.chanW + 'px');
      app.style.setProperty('--drawer-w', this.settings.drawerW + 'px');
      app.classList.toggle('no-drawer', !this.settings.drawerOpen);
      app.classList.toggle('no-chans', !this.settings.chansOpen);
      if (this.renderer) {
        this.renderer.resize();
        this.requestRender();
      }
    }

    buildTopbar() {
      const bar = $('#topbar');
      bar.innerHTML = '';
      const tb = (id, icon, title, onclick) => {
        const b = UI.el('button', { class: 'icon-btn', id, title }, UI.icon(icon));
        b.addEventListener('click', onclick);
        return b;
      };
      const g1 = UI.el('div', { class: 'tb-group' });
      g1.appendChild(tb('btn-chans', 'channels', 'Channel list', () => this.togglePanel('chans')));
      const seg = UI.el('div', { class: 'seg', id: 'mode-seg', title: 'Graph type (Tab)' });
      [['value', 'Value'], ['speed', 'Speed']].forEach(([m, l]) => {
        const b = UI.el('button', { 'data-mode': m, text: l });
        b.addEventListener('click', () => this.setMode(m));
        seg.appendChild(b);
      });
      g1.appendChild(seg);
      bar.appendChild(g1);

      const g2 = UI.el('div', { class: 'tb-group toggles' });
      const tog = (key, icon, title, fn) => {
        const b = tb('tog-' + key, icon, title, fn || (() => this.toggleSetting(key)));
        b.dataset.key = key;
        g2.appendChild(b);
      };
      tog('normalize', 'normalize', 'Normalize — fit every curve to −1…1 so different properties are comparable');
      tog('ghost', 'ghost', 'Ghost curves — show the post-expression result behind the keyframed curve');
      tog('showBuffer', 'buffer', 'Buffer curves — show selected curves as they were before the last edit');
      tog('allHandles', 'handles', 'Show handles on all keys');
      tog('linkDims', 'linkDims', 'Link X/Y/Z tangents — editing one dimension\'s tangent applies the same ease to the others (uniform Scale). Applies to Scale and other multi-dimension properties.');
      tog('snap', 'snap', 'Snap keys to whole frames');
      tog('lattice', 'lattice', 'Lattice / FFD cage around the selected keys (L)', () => this.toggleLattice());
      bar.appendChild(g2);

      bar.appendChild(UI.el('div', { class: 'tb-spacer' }));
      const st = UI.el('div', { class: 'tb-status' });
      st.innerHTML = '<span class="demo-badge">DEMO</span><span id="comp-name"></span><span id="sync-dot" class="sync-dot"></span>';
      bar.appendChild(st);

      const g3 = UI.el('div', { class: 'tb-group' });
      g3.appendChild(tb('tog-follow', 'follow', 'Follow the Timeline selection (off = pin the current curves)', () => this.toggleSetting('follow')));
      g3.appendChild(tb('btn-refresh', 'refresh', 'Reload from After Effects', () => this.reload('manual')));
      g3.appendChild(tb('btn-undo', 'undo', 'Undo (Ctrl+Z)', () => this.undo()));
      g3.appendChild(tb('btn-redo', 'redo', 'Redo (Ctrl+Shift+Z)', () => this.redo()));
      const disp = tb('btn-display', 'display', 'Display: theme, channel colours, interface size', () => this.showDisplayMenu(disp));
      disp.setAttribute('aria-haspopup', 'menu');
      g3.appendChild(disp);
      g3.appendChild(tb('btn-help', 'help', 'Shortcuts & help', () => this.showHelp()));
      g3.appendChild(tb('btn-drawer', 'drawer', 'Side panel (N)', () => this.togglePanel('drawer')));
      bar.appendChild(g3);
      this.syncTopbar();
    }

    syncTopbar() {
      document.querySelectorAll('#mode-seg button').forEach((b) => UI.setOn(b, b.dataset.mode === this.settings.mode));
      document.querySelectorAll('#topbar [data-key]').forEach((b) => UI.setOn(b, !!this.settings[b.dataset.key]));
      const f = $('#tog-follow');
      if (f) {
        UI.setOn(f, this.settings.follow);
        f.innerHTML = UI.icon(this.settings.follow ? 'follow' : 'pin');
      }
      const narrow = this.isNarrow();
      const root = $('#app');
      const d = $('#btn-drawer');
      if (d) UI.setOn(d, narrow ? root.classList.contains('ov-drawer') : this.settings.drawerOpen);
      const c = $('#btn-chans');
      if (c) UI.setOn(c, narrow ? root.classList.contains('ov-chans') : this.settings.chansOpen);
      const name = $('#comp-name');
      if (name) name.textContent = this.comp ? this.comp.name : 'No composition';
    }

    buildSliderbar() {
      const bar = $('#sliderbar');
      bar.innerHTML = '';
      T.SLIDERS.forEach((id) => {
        const tool = T.tools[id];
        const s = UI.slider(tool, {
          onStart: () => this.sliderStart(tool),
          onChange: (v, e) => this.sliderChange(v, e),
          onEnd: (v, cancel) => this.sliderEnd(v, cancel),
          onOptions: (el, anchor) => this.showToolOptions(tool, anchor),
        });
        bar.appendChild(s);
      });
      bar.addEventListener('wheel', (e) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          bar.scrollLeft += e.deltaY;
          e.preventDefault();
        }
      }, { passive: false });
    }

    showToolOptions(tool, anchor) {
      const opts = this.toolOpts(tool.id);
      const wrap = UI.el('div', { class: 'tool-pop' });
      wrap.appendChild(UI.el('div', { class: 'pop-title', text: tool.name }));
      wrap.appendChild(UI.el('div', { class: 'pop-desc', text: tool.desc }));
      wrap.appendChild(UI.optionsForm(tool, opts, { onChange: () => this.saveSettings(), currentFrame: () => Math.round(this.timeToFrame(this.comp ? this.comp.time : 0)) }));
      UI.popover(anchor, wrap);
    }

    // ---------------------------------------------------------------- channels

    renderChannels(selOnly) {
      const list = $('#chan-list');
      if (!list) return;
      if (selOnly && this._chanRows) {
        this._chanRows.forEach((row, id) => {
          row.classList.toggle('sel', this.selChannels.has(id));
          const nameBtn = row.querySelector('.prop-name, .dim-name');
          if (nameBtn) nameBtn.setAttribute('aria-pressed', String(this.selChannels.has(id)));
        });
        return;
      }
      const filter = ($('#chan-filter').value || '').toLowerCase();
      list.innerHTML = '';
      this._chanRows = new Map();
      const layers = new Map();
      this.props.forEach((p) => {
        const key = p.compId + '/' + p.layerIndex;
        if (!layers.has(key)) layers.set(key, { name: p.layerName, index: p.layerIndex, props: [] });
        layers.get(key).props.push(p);
      });
      const eye = (ids, name) => {
        const allHidden = ids.every((id) => this.hidden.has(id));
        const b = UI.el('button', { class: 'mini eye' + (allHidden ? ' off' : ''), title: 'Show/hide (Alt+click: solo)', 'aria-label': `Show ${name}`, 'aria-pressed': String(!allHidden) }, UI.icon(allHidden ? 'eyeOff' : 'eye'));
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          if (e.altKey) {
            const solo = this.channels.every((c) => ids.includes(c.id) || this.hidden.has(c.id)) && ids.every((id) => !this.hidden.has(id));
            this.channels.forEach((c) => (solo ? this.hidden.delete(c.id) : ids.includes(c.id) ? this.hidden.delete(c.id) : this.hidden.add(c.id)));
          } else if (allHidden) ids.forEach((id) => this.hidden.delete(id));
          else ids.forEach((id) => this.hidden.add(id));
          this.renderChannels();
          this.requestRender();
        });
        return b;
      };
      const selectRow = (ids, e) => {
        if (e.shiftKey || e.ctrlKey || e.metaKey) {
          const all = ids.every((id) => this.selChannels.has(id));
          ids.forEach((id) => (all ? this.selChannels.delete(id) : this.selChannels.add(id)));
        } else {
          this.selChannels = new Set(ids);
        }
        this.renderChannels(true);
        this.renderBufferTab();
        this.requestRender();
      };
      const selectKeysOf = (ids) => {
        this.sel.clear();
        ids.forEach((id) => {
          const ch = this.chanById.get(id);
          if (ch) ch.prop.keys.forEach((k) => this.sel.addKey(id, k.uid));
        });
        this.onSelectionChanged();
      };
      layers.forEach((L) => {
        const lrow = UI.el('div', { class: 'chan-layer' });
        lrow.innerHTML = `<span class="layer-idx" aria-hidden="true">${L.index}</span><button type="button" class="layer-name"></button>`;
        lrow.querySelector('.layer-name').textContent = L.name;
        const lids = this.channels.filter((c) => L.props.includes(c.prop)).map((c) => c.id);
        lrow.appendChild(eye(lids, L.name));
        lrow.addEventListener('click', (e) => selectRow(lids, e));
        lrow.addEventListener('dblclick', () => selectKeysOf(lids));
        list.appendChild(lrow);
        L.props.forEach((p) => {
          const label = (p.groupName && p.groupName !== 'Transform' ? p.groupName + ' › ' : '') + p.name;
          if (filter && label.toLowerCase().indexOf(filter) < 0 && L.name.toLowerCase().indexOf(filter) < 0) return;
          const chans = this.channels.filter((c) => c.prop === p);
          const ids = chans.map((c) => c.id);
          const row = UI.el('div', { class: 'chan-prop' });
          const multi = chans.length > 1;
          const open = this.expanded.has(p.id) || !multi;
          const twist = multi
            ? `<button type="button" class="mini twist" aria-expanded="${open}" aria-label="Dimensions">${open ? '▾' : '▸'}</button>`
            : '<span class="twist" aria-hidden="true"></span>';
          row.innerHTML = `${twist}<span class="swatches" aria-hidden="true"></span><button type="button" class="prop-name" aria-pressed="false"></button>${p.expr && p.expr.enabled ? '<span class="badge fx" title="Has an expression (ghost curve shows its result)">ƒ</span>' : ''}${this.buffers.list(p.id).length ? `<span class="badge buf" title="Buffer curves stored">${this.buffers.list(p.id).length}</span>` : ''}`;
          row.querySelector('.prop-name').textContent = label;
          row.title = `${L.name} › ${label}${p.units ? ' (' + p.units + ')' : ''}${p.shared ? '\nShared ease: edit tangents in the Speed graph' : ''}`;
          const sw = row.querySelector('.swatches');
          chans.forEach((c) => {
            const s = UI.el('span', { class: 'swatch' });
            s.style.background = c.color;
            if (this.hidden.has(c.id)) s.classList.add('off');
            sw.appendChild(s);
          });
          if (multi) row.querySelector('.twist').addEventListener('click', (e) => {
            e.stopPropagation();
            if (this.expanded.has(p.id)) this.expanded.delete(p.id);
            else this.expanded.add(p.id);
            this.renderChannels();
          });
          row.appendChild(eye(ids, label));
          row.addEventListener('click', (e) => selectRow(ids, e));
          row.addEventListener('dblclick', () => selectKeysOf(ids));
          if (!multi) this._chanRows.set(ids[0], row);
          list.appendChild(row);
          if (multi && open) {
            chans.forEach((c) => {
              const r = UI.el('div', { class: 'chan-dim' });
              r.innerHTML = `<span class="swatch" aria-hidden="true"></span><button type="button" class="dim-name" aria-pressed="false"></button>`;
              r.querySelector('.swatch').style.background = c.color;
              r.querySelector('.dim-name').textContent = c.label || 'Dim ' + c.dim;
              r.appendChild(eye([c.id], `${label} ${c.label || 'Dim ' + c.dim}`));
              r.addEventListener('click', (e) => selectRow([c.id], e));
              r.addEventListener('dblclick', () => selectKeysOf([c.id]));
              this._chanRows.set(c.id, r);
              list.appendChild(r);
            });
          }
        });
      });
      this.renderChannels(true);
      this.syncTopbar();
    }

    renderEmpty() {
      const el = $('#empty');
      if (!el) return;
      if (!this.comp) {
        el.innerHTML = '<div class="empty-title">No active composition</div><div class="empty-sub">Open a composition, then select animated layers or properties in the Timeline.</div>';
        el.hidden = false;
      } else if (!this.props.length) {
        el.innerHTML = `<div class="empty-title">Nothing to show</div><div class="empty-sub">${this.settings.follow ? 'Select animated layers, properties or keyframes in the Timeline — Midcurve follows your selection.' : 'Pinned with no curves. Turn on Follow to track the Timeline selection.'}</div>`;
        el.hidden = false;
      } else el.hidden = true;
    }

    // ---------------------------------------------------------------- drawer

    buildDrawer() {
      const tabs = $('#drawer .tabs');
      tabs.querySelectorAll('button').forEach((b) =>
        b.addEventListener('click', () => {
          this.settings.tab = b.dataset.tab;
          this.saveSettings();
          this.showTab();
        })
      );
      this.showTab();
      this.renderKeysTab();
      this.renderToolsTab();
      this.renderBufferTab();
    }

    showTab() {
      document.querySelectorAll('#drawer .tabs button').forEach((b) => UI.setOn(b, b.dataset.tab === this.settings.tab));
      document.querySelectorAll('#drawer .tab-body').forEach((b) => (b.hidden = b.id !== 'tab-' + this.settings.tab));
    }

    section(title, body) {
      const s = UI.el('section', { class: 'dsec' });
      s.appendChild(UI.el('h4', { text: title }));
      s.appendChild(body);
      return s;
    }

    btnRow(buttons) {
      const r = UI.el('div', { class: 'btn-row' });
      buttons.forEach(([label, title, fn, cls]) => {
        const b = UI.el('button', { class: 'btn ' + (cls || ''), title, text: label });
        b.addEventListener('click', fn);
        r.appendChild(b);
      });
      return r;
    }

    renderKeysTab() {
      const tab = $('#tab-keys');
      if (!tab) return;
      tab.innerHTML = '';
      tab.appendChild(this.section('Interpolation', this.btnRow([
        ['Bezier', 'Bezier interpolation (keeps the current shape)', () => this.setInterp('B')],
        ['Linear', 'Linear interpolation', () => this.setInterp('L')],
        ['Hold', 'Hold (stepped) outgoing interpolation', () => this.setInterp('H')],
      ])));
      const tanBody = UI.el('div');
      tanBody.appendChild(this.btnRow([
        ['Auto', 'Auto-Bezier (AE computes smooth tangents)', () => this.setHandleType('auto')],
        ['Unify', 'Continuous: align in/out tangents', () => this.setHandleType('aligned')],
        ['Break', 'Break tangents (move in/out independently; Alt-drag a handle does this too)', () => this.setHandleType('broken')],
        ['Flat', 'Flatten tangents (speed 0)', () => this.setHandleType('flat')],
      ]));
      const link = UI.el('label', { class: 'opt-row opt-bool', title: 'Editing one dimension\'s tangent (drag, inspector or buttons) gives the other visible dimensions of that key the same ease, scaled to their own move. Keeps Scale X/Y/Z uniform.' });
      const lc = UI.el('input', { type: 'checkbox' });
      lc.checked = this.settings.linkDims;
      lc.addEventListener('change', () => this.toggleSetting('linkDims'));
      link.appendChild(lc);
      link.appendChild(UI.el('span', { class: 'opt-label', text: 'Link X/Y/Z tangents (uniform Scale)' }));
      tanBody.appendChild(link);
      const uni = UI.el('label', { class: 'opt-row opt-bool', title: 'Dragging a handle of a selected key reshapes the same-side handle of every selected key, on any property, with the same ease (influence equal, speed scaled to each move). Shift+click a handle to edit only that one.' });
      const uc = UI.el('input', { type: 'checkbox' });
      uc.checked = this.settings.unisonTangents;
      uc.addEventListener('change', () => this.toggleSetting('unisonTangents'));
      uni.appendChild(uc);
      uni.appendChild(UI.el('span', { class: 'opt-label', text: 'Edit selected keys\' tangents in unison' }));
      tanBody.appendChild(uni);
      tab.appendChild(this.section('Tangents', tanBody));
      const easeBody = UI.el('div');
      easeBody.appendChild(this.btnRow([
        ['Ease In', 'Ease into the selected keys', () => this.easeKeys('in')],
        ['Ease Out', 'Ease out of the selected keys', () => this.easeKeys('out')],
        ['Easy Ease', 'Ease both sides (F9)', () => this.easeKeys('both')],
      ]));
      const inf = UI.el('label', { class: 'opt-row' });
      inf.innerHTML = '<span class="opt-label">Influence %</span>';
      const ii = UI.el('input', { type: 'number', min: 0.1, max: 100, step: 1 });
      ii.value = U.fmt(this.settings.easeInfluence, 2);
      ii.addEventListener('change', () => {
        this.settings.easeInfluence = U.clamp(parseFloat(ii.value) || 33.333, 0.1, 100);
        this.saveSettings();
      });
      inf.appendChild(ii);
      easeBody.appendChild(inf);
      tab.appendChild(this.section('Ease', easeBody));

      const clipBody = UI.el('div');
      clipBody.appendChild(this.btnRow([
        ['Copy', 'Copy easing from the selected handle, keys or curve (Ctrl+C)', () => this.copyEase()],
        ['Paste', 'Paste easing onto selected handles, keys or curves (Ctrl+V)', () => this.pasteEase('auto')],
      ]));
      clipBody.appendChild(this.btnRow([
        ['Paste In', 'Paste onto the incoming side', () => this.pasteEase('in')],
        ['Paste Out', 'Paste onto the outgoing side', () => this.pasteEase('out')],
        ['Both', 'Paste a handle onto both sides (Ctrl+Shift+V)', () => this.pasteEase('both')],
      ]));
      const rel = UI.el('label', { class: 'opt-row opt-bool' });
      const rc = UI.el('input', { type: 'checkbox' });
      rc.checked = this.settings.relativePaste;
      rc.addEventListener('change', () => {
        this.settings.relativePaste = rc.checked;
        this.saveSettings();
      });
      rel.appendChild(rc);
      rel.appendChild(UI.el('span', { class: 'opt-label', text: 'Relative speed (adapts to each move)' }));
      clipBody.appendChild(rel);
      clipBody.appendChild(UI.el('div', { class: 'hint', text: AT.EaseClipboard.describe(this.clip) }));
      tab.appendChild(this.section('Ease clipboard', clipBody));

      tab.appendChild(this.section('Keys', this.btnRow([
        ['Insert', 'Insert keys at the playhead, keeping the curve shape (I)', () => this.insertKeyAtPlayhead()],
        ['Delete', 'Delete selected keys (X / Delete)', () => this.deleteKeys()],
        ['Select all', 'Select all visible keys (A)', () => this.selectAll()],
      ])));

      const lat = UI.el('div');
      lat.appendChild(this.btnRow([
        ['Lattice', 'Toggle the FFD cage around the selected keys (L)', () => this.toggleLattice()],
        ['Reset', 'Reset the cage (keeps the current key positions)', () => {
          this.rebuildLattice();
          this.requestRender();
        }],
      ]));
      const lr = UI.el('label', { class: 'opt-row' });
      lr.innerHTML = '<span class="opt-label">Cage resolution</span>';
      const ls = UI.el('select');
      [2, 3, 4, 5].forEach((n) => {
        const o = UI.el('option', { value: n, text: n + ' × ' + n });
        if (n === this.settings.latticeRes) o.selected = true;
        ls.appendChild(o);
      });
      ls.addEventListener('change', () => {
        this.settings.latticeRes = +ls.value;
        this.saveSettings();
        this.rebuildLattice();
        this.requestRender();
      });
      lr.appendChild(ls);
      lat.appendChild(lr);
      const pv = UI.el('label', { class: 'opt-row' });
      pv.innerHTML = '<span class="opt-label">Scale pivot (S)</span>';
      const ps = UI.el('select');
      [['center', 'Selection centre'], ['playhead', 'Playhead']].forEach(([v, l]) => {
        const o = UI.el('option', { value: v, text: l });
        if (this.settings.pivot === v) o.selected = true;
        ps.appendChild(o);
      });
      ps.addEventListener('change', () => {
        this.settings.pivot = ps.value;
        this.saveSettings();
      });
      pv.appendChild(ps);
      lat.appendChild(pv);
      tab.appendChild(this.section('Lattice & transform', lat));
    }

    renderToolsTab() {
      const tab = $('#tab-tools');
      if (!tab) return;
      tab.innerHTML = '';
      tab.appendChild(UI.el('div', { class: 'hint', text: 'Commands act on the selected keys — or on whole visible curves when nothing is selected. Sliders live in the bar above the graph.' }));
      const groups = [
        ['Shape', ['align', 'distribute', 'divide', 'mirror', 'reverse', 'offset']],
        ['Motion', ['overshoots', 'hold', 'flattenHolds', 'fade', 'noiseModifier']],
        ['Loops', ['perfectLoop', 'repeat', 'rangeToLoop']],
      ];
      groups.forEach(([title, ids]) => {
        const body = UI.el('div', { class: 'tool-list' });
        ids.forEach((id) => {
          const tool = T.tools[id];
          const card = UI.el('div', { class: 'tool-card' });
          const head = UI.el('div', { class: 'tool-head' });
          const run = UI.el('button', { class: 'btn tool-run', title: tool.desc, text: tool.name });
          run.addEventListener('click', () => this.runCommand(id));
          const more = UI.el('button', { class: 'mini tool-more', title: 'Options' }, UI.icon('chevron'));
          head.appendChild(run);
          if (tool.options.length) head.appendChild(more);
          card.appendChild(head);
          const optsWrap = UI.el('div', { class: 'tool-opts' });
          optsWrap.hidden = !(this.openTools && this.openTools.has(id));
          if (!optsWrap.hidden) optsWrap.appendChild(this.toolOptionsBody(tool));
          more.addEventListener('click', () => {
            this.openTools = this.openTools || new Set();
            if (optsWrap.hidden) {
              optsWrap.innerHTML = '';
              optsWrap.appendChild(this.toolOptionsBody(tool));
              this.openTools.add(id);
            } else this.openTools.delete(id);
            optsWrap.hidden = !optsWrap.hidden;
            more.classList.toggle('open', !optsWrap.hidden);
          });
          card.appendChild(optsWrap);
          body.appendChild(card);
        });
        tab.appendChild(this.section(title, body));
      });
    }

    toolOptionsBody(tool) {
      const w = UI.el('div');
      w.appendChild(UI.el('div', { class: 'pop-desc', text: tool.desc }));
      w.appendChild(UI.optionsForm(tool, this.toolOpts(tool.id), { onChange: () => this.saveSettings(), currentFrame: () => Math.round(this.timeToFrame(this.comp ? this.comp.time : 0)) }));
      return w;
    }

    renderBufferTab() {
      const tab = $('#tab-buffer');
      if (!tab) return;
      tab.innerHTML = '';
      const prop = this.focusProp();
      const show = UI.el('label', { class: 'opt-row opt-bool' });
      const sc = UI.el('input', { type: 'checkbox' });
      sc.checked = this.settings.showBuffer;
      sc.addEventListener('change', () => this.toggleSetting('showBuffer'));
      show.appendChild(sc);
      show.appendChild(UI.el('span', { class: 'opt-label', text: 'Show buffer curves behind the graph' }));
      tab.appendChild(show);
      tab.appendChild(this.section('Actions', this.btnRow([
        ['Snapshot', 'Store the current curves as buffer curves', () => this.bufferSnapshot()],
        ['Swap', 'Swap the live curve with its buffer (compare / restore)', () => this.bufferSwap()],
        ['Clear', 'Forget buffer curves of the selected properties', () => {
          this.bufferTargets().forEach((p) => this.buffers.clear(p.id));
          this.renderBufferTab();
          this.renderChannels();
          this.requestRender();
        }],
      ])));
      if (!prop) return;
      const list = this.buffers.list(prop.id);
      const body = UI.el('div', { class: 'buf-list' });
      if (!list.length) body.appendChild(UI.el('div', { class: 'hint', text: 'No buffer yet. Every edit stores the previous curve here automatically.' }));
      const cur = this.buffers.index(prop.id);
      list
        .map((e, i) => ({ e, i }))
        .reverse()
        .forEach(({ e, i }) => {
          const row = UI.el('div', { class: 'buf-row' + (i === cur ? ' on' : '') });
          const ago = Math.max(0, Math.round((Date.now() - e.time) / 1000));
          row.innerHTML = `<span class="buf-label"></span><span class="buf-time">${ago < 60 ? ago + 's' : Math.round(ago / 60) + 'm'} ago · ${e.keys.length} keys</span>`;
          row.querySelector('.buf-label').textContent = e.label;
          row.addEventListener('click', () => {
            this.buffers.cursor.set(prop.id, i);
            this.renderBufferTab();
            this.requestRender();
          });
          body.appendChild(row);
        });
      tab.appendChild(this.section('Buffers · ' + prop.name, body));
    }

    // ---------------------------------------------------------------- inspector

    buildInspector() {
      const el = $('#inspector');
      el.innerHTML = `
        <div class="insp-chan"><span class="swatch"></span><span class="insp-name">No key selected</span></div>
        <label class="field"><span>Frame</span><input data-f="frame" type="text"></label>
        <label class="field"><span>Value</span><input data-f="value" type="text"></label>
        <div class="field-group" data-g="in"><span class="fg-label">In</span>
          <label class="field sm"><span>Speed</span><input data-f="inS" type="text"></label>
          <label class="field sm"><span>Infl %</span><input data-f="inI" type="text"></label></div>
        <div class="field-group" data-g="out"><span class="fg-label">Out</span>
          <label class="field sm"><span>Speed</span><input data-f="outS" type="text"></label>
          <label class="field sm"><span>Infl %</span><input data-f="outI" type="text"></label></div>
        <div class="seg small seg-ico" id="insp-interp" role="group" aria-label="Interpolation"><button data-i="B" title="Bezier" aria-label="Bezier" aria-pressed="false">${UI.icon('keyBezier')}B</button><button data-i="L" title="Linear" aria-label="Linear" aria-pressed="false">${UI.icon('keyLinear')}L</button><button data-i="H" title="Hold" aria-label="Hold" aria-pressed="false">${UI.icon('keyHold')}H</button></div>
        <div class="seg small" id="insp-tan"><button data-t="aligned" title="Continuous (unified) tangents">Unify</button><button data-t="broken" title="Broken tangents">Break</button></div>
        <span class="insp-count"></span>`;
      el.querySelectorAll('input').forEach((inp) => {
        inp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            inp.blur();
          } else if (e.key === 'Escape') {
            inp.value = inp.dataset.orig || '';
            inp.blur();
          }
          e.stopPropagation();
        });
        inp.addEventListener('focus', () => {
          inp.dataset.orig = inp.value;
          inp.select();
        });
        inp.addEventListener('change', () => this.inspectorEdit(inp.dataset.f, inp.value));
      });
      el.querySelectorAll('#insp-interp button').forEach((b) => b.addEventListener('click', () => this.setInterp(b.dataset.i)));
      el.querySelectorAll('#insp-tan button').forEach((b) => b.addEventListener('click', () => this.setHandleType(b.dataset.t)));
    }

    activeRef() {
      const a = this.sel.active;
      if (a) {
        const ch = this.chanById.get(a.chanId);
        if (ch) {
          const i = ch.prop.indexOfUid(a.uid);
          if (i >= 0) return { ch, prop: ch.prop, dim: ch.dim, i, uid: a.uid };
        }
      }
      const refs = this.targetKeyRefs();
      return refs[0] || null;
    }

    updateInspector(force) {
      const el = $('#inspector');
      if (!el) return;
      if (!force && this.inspectorVersion === this.sel.version) return;
      this.inspectorVersion = this.sel.version;
      if (el.contains(document.activeElement) && !force) return;
      const r = this.activeRef();
      const set = (f, v, dis) => {
        const inp = el.querySelector(`[data-f="${f}"]`);
        if (document.activeElement === inp) return;
        inp.value = v;
        inp.disabled = !!dis;
      };
      const n = this.selectedKeyRefs().length;
      el.querySelector('.insp-count').textContent = n > 1 ? n + ' keys' : '';
      el.classList.toggle('empty', !r);
      if (!r) {
        el.querySelector('.insp-name').textContent = this.props.length ? 'No key selected' : '—';
        el.querySelector('.swatch').style.background = 'transparent';
        ['frame', 'value', 'inS', 'inI', 'outS', 'outI'].forEach((f) => set(f, '', true));
        el.querySelectorAll('#insp-interp button, #insp-tan button').forEach((b) => UI.setOn(b, false));
        return;
      }
      const k = r.prop.keys[r.i];
      const e = r.prop.ei(r.dim);
      el.querySelector('.insp-name').textContent = `${r.prop.name}${r.ch.label ? ' ' + r.ch.label : ''}`;
      el.querySelector('.swatch').style.background = r.ch.color;
      set('frame', U.fmt(this.timeToFrame(k.t), 2));
      set('value', U.fmt(k.v[r.dim], 4));
      const hasIn = r.i > 0;
      const hasOut = r.i < r.prop.keys.length - 1;
      set('inS', hasIn ? U.fmt(r.prop.inSpeed(r.i, r.dim), 3) : '', !hasIn);
      set('inI', hasIn && k.ii === 'B' ? U.fmt(k.ie[e].i, 2) : '', !hasIn);
      set('outS', hasOut ? U.fmt(r.prop.outSpeed(r.i, r.dim), 3) : '', !hasOut);
      set('outI', hasOut && k.oi === 'B' ? U.fmt(k.oe[e].i, 2) : '', !hasOut);
      const interp = k.oi === 'H' ? 'H' : k.ii === 'L' && k.oi === 'L' ? 'L' : k.oi;
      el.querySelectorAll('#insp-interp button').forEach((b) => UI.setOn(b, b.dataset.i === interp));
      el.querySelectorAll('#insp-tan button').forEach((b) => UI.setOn(b, b.dataset.t === (k.tc ? 'aligned' : 'broken')));
    }

    inspectorEdit(field, text) {
      const fn = U.parseNumericInput(text);
      if (!fn) {
        this.updateInspector(true);
        if (text.trim()) this.toast('Enter a number, or +=, -=, *=, /= for relative edits');
        return;
      }
      const refs = this.targetKeyRefs();
      if (!refs.length) return;
      const props = Array.from(new Set(refs.map((r) => r.prop)));
      this.beginEdit(props);
      const seen = new Set();
      refs.forEach((r) => {
        const k = r.prop.keys[r.i];
        const e = r.prop.ei(r.dim);
        if (field === 'frame') {
          if (seen.has(r.prop.id + k.uid)) return;
          seen.add(r.prop.id + k.uid);
          k.t = this.frameToTime(fn(this.timeToFrame(k.t)));
          if (this.settings.snap) k.t = this.snapTime(k.t);
        } else if (field === 'value') {
          k.v[r.dim] = fn(k.v[r.dim]);
        } else {
          const side = field.startsWith('in') ? 'in' : 'out';
          if ((side === 'in' && r.i === 0) || (side === 'out' && r.i === r.prop.keys.length - 1)) return;
          const ease = side === 'in' ? k.ie[e] : k.oe[e];
          if (field.endsWith('S')) {
            const cur = side === 'in' ? r.prop.inSpeed(r.i, r.dim) : r.prop.outSpeed(r.i, r.dim);
            ease.s = fn(cur === null ? ease.s : cur);
            if (r.prop.shared) ease.s = Math.max(0, ease.s);
            if (k.tc) (side === 'in' ? k.oe[e] : k.ie[e]).s = ease.s;
          } else ease.i = M.clampInf(fn(ease.i));
          if (side === 'in') k.ii = 'B';
          else k.oi = 'B';
          k.ta = false;
          const dims = this.linkedDims(r.prop);
          if (dims) {
            const others = dims.filter((d) => d === r.dim || !refs.some((x) => x.prop === r.prop && x.uid === r.uid && x.dim === d));
            r.prop.linkEase(r.i, r.dim, side, others);
          }
        }
      });
      props.forEach((p) => {
        p.keys.sort((a, b) => a.t - b.t);
        p.touch();
      });
      const label = { frame: 'Set Key Time', value: 'Set Key Value' }[field] || 'Set Ease';
      this.commitEdit(label, { prefer: new Set(refs.map((r) => r.uid)) });
    }

    // ---------------------------------------------------------------- splitters

    buildSplitters() {
      document.querySelectorAll('.splitter').forEach((sp) => {
        sp.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          sp.setPointerCapture(e.pointerId);
          const which = sp.dataset.for;
          const start = e.clientX;
          const w0 = which === 'channels' ? this.settings.chanW : this.settings.drawerW;
          const move = (ev) => {
            const d = ev.clientX - start;
            const w = U.clamp(which === 'channels' ? w0 + d : w0 - d, 140, 520);
            if (which === 'channels') this.settings.chanW = w;
            else this.settings.drawerW = w;
            this.applyLayout();
          };
          const up = () => {
            sp.removeEventListener('pointermove', move);
            sp.removeEventListener('pointerup', up);
            this.saveSettings();
          };
          sp.addEventListener('pointermove', move);
          sp.addEventListener('pointerup', up);
        });
      });
    }

    // ---------------------------------------------------------------- menus & help

    showContextMenu(x, y) {
      const hasSel = this.targetKeyRefs().length > 0;
      const spatial = this.focusProp();
      const items = [
        { label: 'Insert Key at Playhead', hint: 'I', action: () => this.insertKeyAtPlayhead() },
        { label: 'Delete Keys', hint: 'X', disabled: !hasSel, action: () => this.deleteKeys() },
        { sep: true },
        { label: 'Interpolation', sub: this.interpItems() },
        { label: 'Tangents', sub: this.handleItems() },
        { label: 'Ease', sub: [
          { label: 'Easy Ease', action: () => this.easeKeys('both') },
          { label: 'Ease In', action: () => this.easeKeys('in') },
          { label: 'Ease Out', action: () => this.easeKeys('out') },
        ] },
        { sep: true },
        { label: 'Copy Ease', hint: 'Ctrl+C', action: () => this.copyEase() },
        { label: 'Paste Ease', hint: 'Ctrl+V', disabled: !this.clip, action: () => this.pasteEase('auto') },
        { label: 'Paste Ease to Both Sides', hint: 'Ctrl+Shift+V', disabled: !this.clip, action: () => this.pasteEase('both') },
        { sep: true },
        { label: 'Select All', hint: 'A', action: () => this.selectAll() },
        { label: 'Deselect All', hint: 'Alt+A', action: () => this.deselectAll() },
        { label: 'Invert Selection', hint: 'Ctrl+I', action: () => this.invertSelection() },
        { sep: true },
        { label: 'Frame Selected', hint: 'F', action: () => this.frameSelected() },
        { label: 'Frame All', hint: 'Home', action: () => this.frameAll() },
        { label: 'Lattice', hint: 'L', checked: this.settings.lattice, action: () => this.toggleLattice() },
      ];
      if (spatial && spatial.spatial && !spatial.separated) items.push({ sep: true }, { label: `Separate Dimensions (${spatial.name})`, action: () => this.separateDims(spatial, true) });
      if (spatial && spatial.separated) items.push({ sep: true }, { label: `Join Dimensions (${spatial.name})`, action: () => this.separateDims(spatial, false) });
      UI.menu(x, y, items);
    }

    interpItems() {
      return [
        { label: 'Bezier', action: () => this.setInterp('B') },
        { label: 'Linear', action: () => this.setInterp('L') },
        { label: 'Hold', action: () => this.setInterp('H') },
      ];
    }

    handleItems() {
      return [
        { label: 'Auto Bezier', action: () => this.setHandleType('auto') },
        { label: 'Continuous (Unify)', action: () => this.setHandleType('aligned') },
        { label: 'Broken', action: () => this.setHandleType('broken') },
        { label: 'Flat', action: () => this.setHandleType('flat') },
      ];
    }

    showHelp() {
      const rows = [
        ['Navigation', ''],
        ['Pan', 'Middle-drag · Alt+drag'],
        ['Zoom', 'Scroll (Alt: time only) · Ctrl+Middle-drag: stretch axes'],
        ['Scroll left / right', 'Ctrl+Scroll'],
        ['Scroll up / down', 'Shift+Scroll'],
        ['Frame selected / all', 'F · Home (Shift+F)'],
        ['Selection', ''],
        ['Select / extend / box', 'Click · Shift+click · drag (Ctrl+drag removes)'],
        ['All / none / invert', 'A · Alt+A · Ctrl+I'],
        ['All keys of a curve', 'Double-click curve or channel'],
        ['Editing', ''],
        ['Move keys', 'Drag (Shift: constrain) · G then X/Y, type a value'],
        ['Scale keys', 'S then X/Y, type a factor'],
        ['Tangent drag', 'Ctrl: weight only · Shift: angle only · Alt: break'],
        ['Tangents in unison', 'Drag a handle with several keys selected (Shift+click: just that handle)'],
        ['Add key on curve', 'Ctrl+click curve · I: at playhead'],
        ['Delete', 'X · Delete'],
        ['Nudge', 'Arrow keys (Shift: ×10)'],
        ['Interpolation / tangents', 'T · V menus'],
        ['Copy / paste ease', 'Ctrl+C · Ctrl+V (Ctrl+Shift+V both sides)'],
        ['Undo / redo (AE)', 'Ctrl+Z · Ctrl+Shift+Z'],
        ['Panels', ''],
        ['Value / speed graph', 'Tab (in the graph)'],
        ['Move between controls', 'Shift+Tab into the panel, then Tab · Enter/Space press · Esc closes'],
        ['Lattice cage', 'L'],
        ['Side panel', 'N'],
        ['Hide / unhide channels', 'H · Alt+H (Shift+H hides others)'],
        ['Tool sliders', 'Drag · Shift overshoot · Ctrl snap · right-click options'],
        ['Tool sliders, keyboard', 'Tab to a slider · arrows 1% (Shift 10%) · Enter applies · Esc cancels'],
        ['Slider step ladder', 'Middle-drag: up/down picks 10%, 1% or 0.1% steps, left/right scrubs'],
        ['Numeric fields', 'Type 12, or +=5  -=2  *=1.5  /=2'],
      ];
      const wrap = UI.el('div', { class: 'help' });
      wrap.innerHTML = '<div class="pop-title">Midcurve shortcuts</div>';
      const t = UI.el('table');
      rows.forEach(([a, b]) => {
        const tr = UI.el('tr', { class: b ? '' : 'grp' });
        tr.innerHTML = b ? '<td></td><td></td>' : '<td colspan="2"></td>';
        tr.children[0].textContent = a;
        if (b) tr.children[1].textContent = b;
        t.appendChild(tr);
      });
      wrap.appendChild(t);
      UI.popover($('#btn-help'), wrap, 'help-pop');
    }

    // ---------------------------------------------------------------- keyboard

    onKey(e) {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      const g = this.graph;
      if (g && g.op && g.op.type === 'modal') {
        if (g.modalKey(e)) e.preventDefault();
        return;
      }
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const ctrl = e.ctrlKey || e.metaKey;
      const handled = () => e.preventDefault();
      if (k === 'Escape') {
        UI.closeMenus();
        if (this.slider) return;
        if (g && g.cancelOp()) return handled();
        return;
      }
      if (!this.comp) return;
      if (ctrl) {
        if (k === 'z' && !e.shiftKey) return handled(), this.undo();
        if ((k === 'z' && e.shiftKey) || k === 'y') return handled(), this.redo();
        if (k === 'c') return handled(), this.copyEase();
        if (k === 'v') return handled(), this.pasteEase(e.shiftKey ? 'both' : 'auto');
        if (k === 'i') return handled(), this.invertSelection();
        if (k === 'a') return handled(), this.selectAll();
        return;
      }
      if (g && g.op) return;
      const at = this.mouseClient || { x: 200, y: 200 };
      switch (k) {
        case 'f':
          handled();
          return e.shiftKey ? this.frameAll() : this.frameSelected();
        case 'Home':
          handled();
          return this.frameAll();
        case 'a':
          handled();
          return e.altKey ? this.deselectAll() : this.selectAll();
        case 'g':
          handled();
          return g.startModal('grab');
        case 's':
          handled();
          return g.startModal('scale');
        case 'x':
        case 'Delete':
        case 'Backspace':
          handled();
          return this.deleteKeys();
        case 'i':
        case 'k':
          handled();
          return this.insertKeyAtPlayhead();
        case 't':
          handled();
          return UI.menu(at.x, at.y, [{ header: 'Interpolation' }, ...this.interpItems()]);
        case 'v':
          handled();
          return UI.menu(at.x, at.y, [{ header: 'Tangents' }, ...this.handleItems()]);
        case 'Tab':
          // Only from the graph (or with nothing focused): on any control, Tab moves focus as usual,
          // so keyboard users can get around the panel (WCAG 2.1.1, 2.4.3). Shift+Tab always moves focus.
          if (e.shiftKey || (e.target !== document.body && e.target.id !== 'graph')) return;
          handled();
          return this.setMode(this.settings.mode === 'value' ? 'speed' : 'value');
        case 'n':
          handled();
          return this.togglePanel('drawer');
        case 'l':
          handled();
          return this.toggleLattice();
        case 'h': {
          handled();
          if (e.altKey) this.hidden.clear();
          else {
            const selCh = new Set(this.selChannels);
            this.sel.keys.forEach((s, c) => selCh.add(c));
            if (!selCh.size) return;
            this.channels.forEach((c) => {
              if (e.shiftKey ? !selCh.has(c.id) : selCh.has(c.id)) this.hidden.add(c.id);
            });
          }
          this.renderChannels();
          return this.requestRender();
        }
        case 'ArrowLeft':
        case 'ArrowRight':
          handled();
          return this.nudge((k === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1), 0);
        case 'ArrowUp':
        case 'ArrowDown':
          handled();
          return this.nudge(0, (k === 'ArrowDown' ? -1 : 1) * (e.shiftKey ? 10 : 1));
        default:
          return undefined;
      }
    }
  }

  AT.App = App;
  AT.Selection = Selection;

  window.addEventListener('DOMContentLoaded', () => {
    const app = new App();
    window.midcurve = app;
    app.start().catch((e) => {
      console.error(e);
      UI.toast('Midcurve failed to start: ' + e.message, 'error');
    });
  });
})((globalThis.AT = globalThis.AT || {}));
