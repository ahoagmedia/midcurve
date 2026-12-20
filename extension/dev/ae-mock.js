/*
 * Midcurve — a small, strict fake of the After Effects scripting DOM.
 *
 * Used (1) by the Node test-suite to run jsx/host.jsx end to end, and (2) by the browser demo
 * (index.html opened outside of After Effects) so the panel can be developed and tried without AE.
 * It throws on the same misuse AE does (wrong ease array lengths, bad key indices, influence range).
 */
(function (root) {
  'use strict';

  const KIT = { LINEAR: 6612, BEZIER: 6613, HOLD: 6614 };
  const PVT = {
    NO_VALUE: 6412, ThreeD_SPATIAL: 6413, ThreeD: 6414, TwoD_SPATIAL: 6415, TwoD: 6416, OneD: 6417,
    COLOR: 6418, CUSTOM_VALUE: 6419, MARKER: 6420, LAYER_INDEX: 6421, MASK_INDEX: 6422, SHAPE: 6423,
    TEXT_DOCUMENT: 6424,
  };
  const PT = { PROPERTY: 6212, INDEXED_GROUP: 6213, NAMED_GROUP: 6214 };

  function KeyframeEase(speed, influence) {
    if (!(influence >= 0.1 && influence <= 100)) throw new Error('KeyframeEase influence out of range: ' + influence);
    this.speed = speed;
    this.influence = influence;
  }

  const copy = (v) => (Array.isArray(v) ? v.slice() : v);
  const DEF_INF = 16.666667;

  class MockGroup {
    constructor(name, matchName, kind) {
      this.name = name;
      this.matchName = matchName;
      this.propertyType = kind || PT.NAMED_GROUP;
      this.children = [];
      this.parentProperty = null;
      this.propertyIndex = 0;
      this.selected = false;
    }
    get propertyDepth() {
      let d = 0;
      let q = this;
      while (q.parentProperty) {
        d++;
        q = q.parentProperty;
      }
      return d;
    }
    get numProperties() {
      return this.children.length;
    }
    property(i) {
      if (typeof i === 'string') return this.children.find((c) => c.name === i || c.matchName === i) || null;
      return this.children[i - 1] || null;
    }
    add(child) {
      child.parentProperty = this;
      this.children.push(child);
      child.propertyIndex = this.children.length;
      return child;
    }
  }

  class MockProperty {
    constructor(name, matchName, type, value, opts) {
      const o = opts || {};
      this.name = name;
      this.matchName = matchName;
      this.propertyType = PT.PROPERTY;
      this.propertyValueType = PVT[type];
      this._type = type;
      this._value = copy(value);
      this._keys = [];
      this.expression = '';
      this._exprEnabled = true;
      this.expressionError = '';
      this.canSetExpression = true;
      this.canVaryOverTime = type !== 'NO_VALUE';
      this.unitsText = o.units || '';
      this.hasMin = o.min !== undefined;
      this.hasMax = o.max !== undefined;
      this.minValue = o.min;
      this.maxValue = o.max;
      this.isSeparationLeader = false;
      this.isSeparationFollower = false;
      this.dimensionsSeparated = false;
      this.selected = false;
      this.parentProperty = null;
      this.propertyIndex = 0;
      this._version = 0;
    }
    get propertyDepth() {
      return MockGroup.prototype.__lookupGetter__('propertyDepth').call(this);
    }
    get expressionEnabled() {
      return this._exprEnabled && this.expression !== '';
    }
    set expressionEnabled(v) {
      this._exprEnabled = !!v;
    }
    get isSpatial() {
      return this._type === 'TwoD_SPATIAL' || this._type === 'ThreeD_SPATIAL';
    }
    get _easeDims() {
      return this._type === 'TwoD' ? 2 : this._type === 'ThreeD' ? 3 : 1;
    }
    get numKeys() {
      return this._keys.length;
    }
    get isTimeVarying() {
      return this._keys.length > 0 || this.expressionEnabled;
    }
    get value() {
      return this.valueAtTime(MockProperty.compTime ? MockProperty.compTime() : 0, false);
    }
    get selectedKeys() {
      const out = [];
      this._keys.forEach((k, i) => k.sel && out.push(i + 1));
      return out;
    }
    _k(i) {
      if (!(i >= 1 && i <= this._keys.length) || Math.floor(i) !== i) throw new Error(this.name + ': key index out of range ' + i);
      return this._keys[i - 1];
    }
    _touch() {
      this._version++;
      this._prop = null;
      if (MockProperty.onChange) MockProperty.onChange(this);
    }
    _checkValue(v) {
      const dims = Array.isArray(this._value) ? this._value.length : 1;
      if (dims === 1) {
        if (typeof v !== 'number' || !isFinite(v)) throw new Error(this.name + ': expected a number');
        if (this.hasMin && v < this.minValue) throw new Error(this.name + ': value out of range');
        if (this.hasMax && v > this.maxValue) throw new Error(this.name + ': value out of range');
      } else if (!Array.isArray(v) || v.length !== dims) throw new Error(this.name + ': expected array of ' + dims);
    }
    _newKey(t, v) {
      const eds = this._easeDims;
      const mk = () => {
        const a = [];
        for (let e = 0; e < eds; e++) a.push(new KeyframeEase(0, DEF_INF));
        return a;
      };
      const zero = Array.isArray(v) ? v.map(() => 0) : [0];
      return { t, v: copy(v), ii: KIT.LINEAR, oi: KIT.LINEAR, ie: mk(), oe: mk(), tc: false, ta: false, sel: false,
        ist: zero.slice(), ost: zero.slice(), sc: true, sa: true, rov: false, lbl: 0 };
    }
    keyTime(i) { return this._k(i).t; }
    keyValue(i) { return copy(this._k(i).v); }
    keyInInterpolationType(i) { return this._k(i).ii; }
    keyOutInterpolationType(i) { return this._k(i).oi; }
    keyInTemporalEase(i) { return this._k(i).ie.map((e) => new KeyframeEase(e.speed, e.influence)); }
    keyOutTemporalEase(i) { return this._k(i).oe.map((e) => new KeyframeEase(e.speed, e.influence)); }
    keyTemporalContinuous(i) { return this._k(i).tc; }
    keyTemporalAutoBezier(i) { return this._k(i).ta; }
    keySelected(i) { return this._k(i).sel; }
    keyLabel(i) { return this._k(i).lbl; }
    _spatialOnly() {
      if (!this.isSpatial) throw new Error(this.name + ': not a spatial property');
    }
    keyInSpatialTangent(i) { this._spatialOnly(); return this._k(i).ist.slice(); }
    keyOutSpatialTangent(i) { this._spatialOnly(); return this._k(i).ost.slice(); }
    keySpatialContinuous(i) { this._spatialOnly(); return this._k(i).sc; }
    keySpatialAutoBezier(i) { this._spatialOnly(); return this._k(i).sa; }
    keyRoving(i) { this._spatialOnly(); return this._k(i).rov; }
    nearestKeyIndex(t) {
      let best = 1;
      this._keys.forEach((k, i) => {
        if (Math.abs(k.t - t) < Math.abs(this._keys[best - 1].t - t)) best = i + 1;
      });
      return best;
    }
    addKey(t) {
      this.setValueAtTime(t, this.valueAtTime(t, true));
      return this._keys.findIndex((k) => Math.abs(k.t - t) < 1e-6) + 1;
    }
    removeKey(i) {
      this._k(i);
      this._keys.splice(i - 1, 1);
      this._touch();
      if (root.AEMock && root.AEMock.quirks.rebuildSelects) this._grabSelection();
    }
    /** Quirk: like AE, editing keys can make this the only selected property in the Timeline. */
    _grabSelection() {
      let q = this;
      while (q.parentProperty) q = q.parentProperty;
      const comp = q.containingComp;
      const walk = (g) => g.children.forEach((c) => {
        c.selected = false;
        if (c.children) walk(c);
      });
      if (comp) comp.layers.forEach(walk);
      this.selected = true;
    }
    setValue(v) {
      if (this._keys.length) throw new Error(this.name + ': setValue on keyframed property');
      this._checkValue(v);
      this._value = copy(v);
      this._touch();
    }
    setValueAtTime(t, v) {
      this._checkValue(v);
      const ex = this._keys.find((k) => Math.abs(k.t - t) < 1e-6);
      if (ex) ex.v = copy(v);
      else {
        this._keys.push(this._newKey(t, v));
        this._keys.sort((a, b) => a.t - b.t);
      }
      this._touch();
    }
    setValuesAtTimes(times, vals) {
      if (times.length !== vals.length) throw new Error('setValuesAtTimes: length mismatch');
      for (let i = 0; i < times.length; i++) this.setValueAtTime(times[i], vals[i]);
    }
    setValueAtKey(i, v) {
      this._checkValue(v);
      this._k(i).v = copy(v);
      this._touch();
    }
    setInterpolationTypeAtKey(i, inT, outT) {
      const k = this._k(i);
      const ok = (x) => x === KIT.LINEAR || x === KIT.BEZIER || x === KIT.HOLD;
      if (!ok(inT) || (outT !== undefined && !ok(outT))) throw new Error('Bad interpolation type');
      k.ii = inT;
      k.oi = outT === undefined ? inT : outT;
      this._touch();
    }
    setTemporalEaseAtKey(i, inE, outE) {
      const k = this._k(i);
      const n = this._easeDims;
      const chk = (arr) => {
        if (!Array.isArray(arr) || arr.length !== n) throw new Error(this.name + ': temporal ease array must have ' + n + ' element(s)');
        arr.forEach((e) => {
          if (!(e instanceof KeyframeEase)) throw new Error('Expected KeyframeEase');
        });
      };
      chk(inE);
      if (outE !== undefined) chk(outE);
      k.ie = inE.map((e) => new KeyframeEase(e.speed, e.influence));
      k.oe = (outE || inE).map((e) => new KeyframeEase(e.speed, e.influence));
      // Like AE: setting an ease converts linear sides to Bezier.
      if (k.ii === KIT.LINEAR) k.ii = KIT.BEZIER;
      if (k.oi === KIT.LINEAR) k.oi = KIT.BEZIER;
      k.ta = false;
      this._touch();
    }
    setTemporalContinuousAtKey(i, v) {
      this._k(i).tc = !!v;
      this._touch();
    }
    setTemporalAutoBezierAtKey(i, v) {
      const k = this._k(i);
      k.ta = !!v;
      if (v) {
        k.tc = true;
        const idx = i - 1;
        const p = this._keys[idx - 1];
        const n = this._keys[idx + 1];
        for (let e = 0; e < this._easeDims; e++) {
          let s = 0;
          if (p && n && !this.isSpatial) {
            const pv = Array.isArray(p.v) ? p.v[e] : p.v;
            const nv = Array.isArray(n.v) ? n.v[e] : n.v;
            s = (nv - pv) / (n.t - p.t);
          }
          k.ie[e] = new KeyframeEase(s, DEF_INF);
          k.oe[e] = new KeyframeEase(s, DEF_INF);
        }
      }
      this._touch();
    }
    setSelectedAtKey(i, v) { this._k(i).sel = !!v; }
    setLabelAtKey(i, l) { this._k(i).lbl = l; this._touch(); }
    setSpatialTangentsAtKey(i, inT, outT) {
      this._spatialOnly();
      const n = this._type === 'ThreeD_SPATIAL' ? 3 : 2;
      if (!Array.isArray(inT) || inT.length !== n) throw new Error('Spatial tangent must have ' + n + ' values');
      const k = this._k(i);
      k.ist = inT.slice();
      k.ost = (outT || inT).slice();
      this._touch();
    }
    setSpatialContinuousAtKey(i, v) { this._spatialOnly(); this._k(i).sc = !!v; }
    setSpatialAutoBezierAtKey(i, v) { this._spatialOnly(); this._k(i).sa = !!v; }
    setRovingAtKey(i, v) {
      this._spatialOnly();
      if (i === 1 || i === this._keys.length) return;
      this._k(i).rov = !!v;
    }

    /** Host-format snapshot used for evaluation through the panel's own model. */
    _hostKeys() {
      const nm = (x) => (x === KIT.LINEAR ? 'L' : x === KIT.HOLD ? 'H' : 'B');
      return this._keys.map((k) => ({
        t: k.t, v: copy(k.v), ii: nm(k.ii), oi: nm(k.oi),
        ie: k.ie.map((e) => [e.speed, e.influence]), oe: k.oe.map((e) => [e.speed, e.influence]),
        tc: k.tc, ta: k.ta,
        sp: this.isSpatial ? { ist: k.ist, ost: k.ost, sc: k.sc, sa: k.sa, rov: k.rov } : null,
      }));
    }
    _evalPre(t) {
      if (!this._keys.length) return copy(this._value);
      const AT = root.AT;
      if (!this._prop) {
        this._prop = new AT.Model.Prop({
          id: 'mock', type: this._type, dims: Array.isArray(this._value) ? this._value.length : 1,
          easeDims: this._easeDims, spatial: this.isSpatial, val: this._value, keys: this._hostKeys(),
        });
      }
      const v = this._prop.valueVec(t);
      return Array.isArray(this._value) ? v : v[0];
    }
    valueAtTime(t, preExpression) {
      const pre = this._evalPre(t);
      if (preExpression || !this.expressionEnabled) return pre;
      return this._evalExpression(t, pre);
    }
    /** Tiny expression "engine" supporting the idioms Midcurve writes (loopOut, wiggle). */
    _evalExpression(t, pre) {
      const src = this.expression;
      let out = pre;
      const lm = /loopOut\(\s*["']?(\w+)?/.exec(src);
      if (lm && this._keys.length > 1) {
        const type = lm[1] || 'cycle';
        const t0 = this._keys[0].t;
        const t1 = this._keys[this._keys.length - 1].t;
        const P = t1 - t0;
        if (t > t1 && P > 0) {
          const n = Math.floor((t - t0) / P);
          let tt = t0 + ((t - t0) % P);
          if (type === 'pingpong' && n % 2 === 1) tt = t1 - (tt - t0);
          out = this._evalPre(tt);
          if (type === 'offset') {
            const d = (a, b) => (Array.isArray(a) ? a.map((x, i) => x - b[i]) : a - b);
            const delta = d(this._evalPre(t1), this._evalPre(t0));
            out = Array.isArray(out) ? out.map((x, i) => x + delta[i] * n) : out + delta * n;
          }
        }
      }
      const wm = /wiggle\(\s*([\d.]+)\s*,\s*([\d.]+)/.exec(src);
      if (wm) {
        const f = parseFloat(wm[1]);
        const a = parseFloat(wm[2]);
        const U = root.AT.U;
        const w = (d) => U.noise1(t * f, 'w' + d + this.name) * a;
        out = Array.isArray(out) ? out.map((x, d) => x + w(d)) : out + w(0);
      }
      return out;
    }
  }

  class MockLayer extends MockGroup {
    constructor(comp, name, opts) {
      super(name, 'ADBE AV Layer', PT.NAMED_GROUP);
      this.containingComp = comp;
      this.threeDLayer = !!(opts && opts.threeD);
      this.label = (opts && opts.label) || 1;
      this.id = MockLayer.nextId++;
    }
    get index() {
      return this.containingComp.layers.indexOf(this) + 1;
    }
    get propertyDepth() {
      return 0;
    }
  }
  MockLayer.nextId = 100;

  class MockComp {
    constructor(id, name, opts) {
      this.id = id;
      this.name = name;
      this.frameRate = opts.fps || 30;
      this.frameDuration = 1 / this.frameRate;
      this.duration = opts.duration || 4;
      this.time = 0;
      this.displayStartTime = 0;
      this.workAreaStart = 0;
      this.workAreaDuration = this.duration;
      this.layers = [];
    }
    get numLayers() {
      return this.layers.length;
    }
    layer(i) {
      return this.layers[i - 1];
    }
    get selectedLayers() {
      return this.layers.filter((l) => l.selected);
    }
    get selectedProperties() {
      // Like AE: selected properties come with their parent groups.
      const out = [];
      const visit = (g) => {
        g.children.forEach((c) => {
          if (c.selected) {
            let q = c.parentProperty;
            const chain = [];
            while (q && q.propertyDepth > 0) {
              chain.unshift(q);
              q = q.parentProperty;
            }
            chain.forEach((x) => out.indexOf(x) < 0 && out.push(x));
            if (out.indexOf(c) < 0) out.push(c);
          }
          if (c.children) visit(c);
        });
      };
      this.layers.forEach(visit);
      return out;
    }
  }

  function install(g) {
    g.KeyframeEase = KeyframeEase;
    g.KeyframeInterpolationType = KIT;
    g.PropertyValueType = PVT;
    g.PropertyType = PT;
    g.CompItem = MockComp;
    const undo = [];
    const redo = [];
    const snapshot = () =>
      app.project.items.map((c) => ({
        comp: c,
        duration: c.duration,
        waStart: c.workAreaStart,
        waDur: c.workAreaDuration,
        props: allProps(c).map((p) => ({ p, keys: JSON.parse(JSON.stringify(p._keys)), expr: p.expression, value: copy(p._value) })),
      }));
    const restore = (snap) =>
      snap.forEach((s) => {
        s.comp.duration = s.duration;
        s.comp.workAreaStart = s.waStart;
        s.comp.workAreaDuration = s.waDur;
        s.props.forEach((x) => {
          x.p._keys = x.keys.map((k) => Object.assign(k, {
            ie: k.ie.map((e) => new KeyframeEase(e.speed, e.influence)),
            oe: k.oe.map((e) => new KeyframeEase(e.speed, e.influence)),
          }));
          x.p.expression = x.expr;
          x.p._value = x.value;
          x.p._touch();
        });
      });
    let depth = 0;
    const app = {
      version: '26.0x0 (mock)',
      project: { items: [], activeItem: null, itemByID: (id) => app.project.items.find((c) => c.id === id) || null },
      beginUndoGroup() {
        if (depth++ === 0) {
          undo.push(snapshot());
          redo.length = 0;
        }
      },
      endUndoGroup() {
        depth = Math.max(0, depth - 1);
      },
      executeCommand(id) {
        if (id === 16 && undo.length) {
          redo.push(snapshot());
          restore(undo.pop());
        } else if (id === 2035 && redo.length) {
          undo.push(snapshot());
          restore(redo.pop());
        }
      },
      _undoDepth: () => undo.length,
    };
    g.app = app;
    MockProperty.compTime = () => (app.project.activeItem ? app.project.activeItem.time : 0);
    return app;
  }

  function allProps(comp) {
    const out = [];
    const visit = (g) => g.children.forEach((c) => (c instanceof MockProperty ? out.push(c) : visit(c)));
    comp.layers.forEach(visit);
    return out;
  }

  function transformGroup(layer, vals) {
    const tr = layer.add(new MockGroup('Transform', 'ADBE Transform Group'));
    const ap = tr.add(new MockProperty('Anchor Point', 'ADBE Anchor Point', 'TwoD_SPATIAL', vals.anchor || [50, 50], { units: 'pixels' }));
    const pos = tr.add(new MockProperty('Position', 'ADBE Position', 'TwoD_SPATIAL', vals.pos || [960, 540], { units: 'pixels' }));
    pos.isSeparationLeader = true;
    const px = tr.add(new MockProperty('X Position', 'ADBE Position_0', 'OneD', (vals.pos || [960])[0], { units: 'pixels' }));
    const py = tr.add(new MockProperty('Y Position', 'ADBE Position_1', 'OneD', (vals.pos || [0, 540])[1], { units: 'pixels' }));
    [px, py].forEach((f, d) => {
      f.isSeparationFollower = true;
      f.separationLeader = pos;
      f.separationDimension = d;
    });
    pos.getSeparationFollower = (d) => [px, py][d];
    // Mimic AE: separating copies the leader's animation into the followers (and back when joining).
    let separated = false;
    Object.defineProperty(pos, 'dimensionsSeparated', {
      get: () => separated,
      set: (on) => {
        on = !!on;
        if (on === separated) return;
        separated = on;
        const toFollower = (d) => pos._keys.map((k) => ({ t: k.t, v: k.v[d], ii: 'B', oi: 'B', ie: [[0, 33.333]], oe: [[0, 33.333]] }));
        if (on) {
          [px, py].forEach((f, d) => {
            setKeys(f, toFollower(d));
            f._value = Array.isArray(pos._value) ? pos._value[d] : 0;
          });
        } else if (px._keys.length) {
          const times = px._keys.map((k) => k.t);
          setKeys(pos, times.map((t) => ({ t, v: [px._evalPre(t), py._evalPre(t)], ie: [[0, 33.333]], oe: [[0, 33.333]] })));
        }
      },
    });
    const sc = tr.add(new MockProperty('Scale', 'ADBE Scale', 'TwoD', vals.scale || [100, 100], { units: 'percent' }));
    const rot = tr.add(new MockProperty('Rotation', 'ADBE Rotate Z', 'OneD', vals.rot || 0, { units: 'degrees' }));
    const op = tr.add(new MockProperty('Opacity', 'ADBE Opacity', 'OneD', vals.opacity === undefined ? 100 : vals.opacity, { units: 'percent', min: 0, max: 100 }));
    return { tr, ap, pos, px, py, sc, rot, op };
  }

  /** Bake host-format keys (as produced by tests/helpers hk()) directly onto a mock property. */
  function setKeys(p, keys) {
    const en = (x) => (x === 'L' ? KIT.LINEAR : x === 'H' ? KIT.HOLD : KIT.BEZIER);
    p._keys = keys.map((k) => {
      const nk = p._newKey(k.t, k.v);
      nk.ii = en(k.ii || 'B');
      nk.oi = en(k.oi || 'B');
      const ed = p._easeDims;
      const ease = (list) => {
        const out = [];
        for (let e = 0; e < ed; e++) {
          const x = list ? list[Math.min(e, list.length - 1)] : [0, 33.333];
          out.push(new KeyframeEase(x[0], x[1]));
        }
        return out;
      };
      nk.ie = ease(k.ie);
      nk.oe = ease(k.oe);
      nk.tc = k.tc !== undefined ? k.tc : true;
      if (k.sp) {
        nk.ist = k.sp.ist.slice();
        nk.ost = k.sp.ost.slice();
        nk.sa = false;
      }
      return nk;
    });
    p._touch();
  }

  /** Demo project for the browser preview. */
  function buildDemo(app) {
    MockLayer.nextId = 100;
    const comp = new MockComp(12, 'Bouncy Comp', { fps: 30, duration: 4 });
    app.project.items = [comp];
    app.project.activeItem = comp;
    const e = (s, i) => [s, i];

    const ball = new MockLayer(comp, 'Ball', { label: 9 });
    comp.layers.push(ball);
    const b = transformGroup(ball, { pos: [300, 700], scale: [100, 100] });
    setKeys(b.pos, [
      { t: 0, v: [300, 700], ie: [e(0, 33)], oe: [e(0, 45)], sp: { ist: [0, 0], ost: [120, -260] } },
      { t: 1, v: [960, 300], ie: [e(380, 40)], oe: [e(380, 40)], sp: { ist: [-200, 0], ost: [200, 0] } },
      { t: 2, v: [1620, 700], ie: [e(0, 60)], oe: [e(0, 33)], sp: { ist: [-120, -260], ost: [0, 0] } },
    ]);
    setKeys(b.sc, [
      { t: 0, v: [100, 100], ie: [e(0, 33), e(0, 33)], oe: [e(0, 50), e(0, 50)] },
      { t: 0.5, v: [86, 118], ie: [e(-10, 30), e(20, 30)], oe: [e(-10, 30), e(20, 30)] },
      { t: 1, v: [110, 92], ie: [e(0, 40), e(0, 40)], oe: [e(0, 40), e(0, 40)] },
      { t: 1.6, v: [92, 112], ie: [e(0, 33), e(0, 33)], oe: [e(0, 33), e(0, 33)] },
      { t: 2, v: [100, 100], ie: [e(0, 60), e(0, 60)], oe: [e(0, 33), e(0, 33)] },
    ]);
    setKeys(b.rot, [
      { t: 0, v: 0, ie: [e(0, 33)], oe: [e(0, 70)] },
      { t: 1.2, v: 180, ie: [e(160, 25)], oe: [e(160, 25)] },
      { t: 2.4, v: 360, ie: [e(0, 75)], oe: [e(0, 33)] },
      { t: 3, v: 340, ii: 'B', oi: 'H', ie: [e(0, 33)], oe: [e(0, 33)] },
      { t: 3.5, v: 360, ie: [e(0, 50)], oe: [e(0, 33)] },
    ]);
    b.pos.selected = true;
    b.sc.selected = true;
    b.rot.selected = true;

    const sq = new MockLayer(comp, 'Square', { label: 4 });
    comp.layers.push(sq);
    const s = transformGroup(sq, { pos: [960, 540], opacity: 0 });
    setKeys(s.op, [
      { t: 0.2, v: 0, ie: [e(0, 33)], oe: [e(0, 33)] },
      { t: 0.8, v: 100, ie: [e(0, 75)], oe: [e(0, 33)] },
      { t: 2.6, v: 100, ie: [e(0, 33)], oe: [e(0, 33)] },
      { t: 3.2, v: 20, ie: [e(0, 33)], oe: [e(0, 33)] },
    ]);
    setKeys(s.rot, [
      { t: 0, v: -30, ie: [e(0, 33)], oe: [e(0, 33)] },
      { t: 1, v: 30, ie: [e(0, 33)], oe: [e(0, 33)] },
      { t: 2, v: -30, ie: [e(0, 33)], oe: [e(0, 33)] },
    ]);
    s.rot.expression = 'loopOut("cycle") + wiggle(3, 6) - value';
    s.op.selected = true;
    s.rot.selected = true;
    return comp;
  }

  const AEMock = { quirks: { rebuildSelects: false }, install, buildDemo, setKeys, transformGroup, MockComp, MockLayer, MockGroup, MockProperty, KeyframeEase, KIT, PVT, PT };
  root.AEMock = AEMock;
  if (typeof module !== 'undefined' && module.exports) module.exports = AEMock;
})(typeof globalThis !== 'undefined' ? globalThis : this);
