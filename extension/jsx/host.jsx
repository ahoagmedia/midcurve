/*
 * Midcurve — ExtendScript host for the CEP panel.
 *
 * Written in ES3 (ExtendScript): no Array.prototype.map/forEach/indexOf, no JSON object,
 * no reserved words as dotted property names. The panel calls:
 *
 *     Midcurve.dispatch('{"cmd":"getState","args":{...}}')
 *
 * and receives a JSON string: {"ok":true,"data":...} or {"ok":false,"error":"..."}.
 *
 * Reference: https://ae-scripting.docsforadobe.dev/ (Property, KeyframeEase, CompItem).
 */
var Midcurve = (function () {
  var VERSION = '0.9.0';
  var MAX_GHOST_SAMPLES = 600;

  // ------------------------------------------------------------------ JSON
  function quote(s) {
    var out = '"';
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      var code = s.charCodeAt(i);
      if (c === '"') out += '\\"';
      else if (c === '\\') out += '\\\\';
      else if (code < 0x20 || code > 0x7e) {
        var h = code.toString(16);
        while (h.length < 4) h = '0' + h;
        out += '\\u' + h;
      } else out += c;
    }
    return out + '"';
  }

  function stringify(v) {
    if (v === null || v === undefined) return 'null';
    var t = typeof v;
    if (t === 'number') return isFinite(v) ? String(v) : 'null';
    if (t === 'boolean') return v ? 'true' : 'false';
    if (t === 'string') return quote(v);
    if (v instanceof Array) {
      var a = [];
      for (var i = 0; i < v.length; i++) a.push(stringify(v[i]));
      return '[' + a.join(',') + ']';
    }
    if (t === 'object') {
      var parts = [];
      for (var k in v) {
        if (!v.hasOwnProperty(k)) continue;
        if (v[k] === undefined || typeof v[k] === 'function') continue;
        parts.push(quote(k) + ':' + stringify(v[k]));
      }
      return '{' + parts.join(',') + '}';
    }
    return 'null';
  }

  function parse(s) {
    // Input only ever comes from the Midcurve panel itself.
    return eval('(' + s + ')');
  }

  // ------------------------------------------------------------------ helpers
  function activeComp() {
    var c = app.project ? app.project.activeItem : null;
    return c && c instanceof CompItem ? c : null;
  }

  function typeName(p) {
    var t;
    try {
      t = p.propertyValueType;
    } catch (e) {
      return null;
    }
    if (t === PropertyValueType.OneD) return 'OneD';
    if (t === PropertyValueType.TwoD) return 'TwoD';
    if (t === PropertyValueType.ThreeD) return 'ThreeD';
    if (t === PropertyValueType.TwoD_SPATIAL) return 'TwoD_SPATIAL';
    if (t === PropertyValueType.ThreeD_SPATIAL) return 'ThreeD_SPATIAL';
    if (t === PropertyValueType.COLOR) return 'COLOR';
    return null;
  }

  function easeDimsFor(type) {
    if (type === 'TwoD') return 2;
    if (type === 'ThreeD') return 3;
    return 1;
  }

  function isSpatialType(type) {
    return type === 'TwoD_SPATIAL' || type === 'ThreeD_SPATIAL';
  }

  function interpName(x) {
    if (x === KeyframeInterpolationType.LINEAR) return 'L';
    if (x === KeyframeInterpolationType.HOLD) return 'H';
    return 'B';
  }

  function interpEnum(s) {
    if (s === 'L') return KeyframeInterpolationType.LINEAR;
    if (s === 'H') return KeyframeInterpolationType.HOLD;
    return KeyframeInterpolationType.BEZIER;
  }

  function toArray(v) {
    if (v instanceof Array) {
      var a = [];
      for (var i = 0; i < v.length; i++) a.push(v[i]);
      return a;
    }
    return [v];
  }

  function easeList(arr) {
    var out = [];
    for (var i = 0; i < arr.length; i++) out.push([arr[i].speed, arr[i].influence]);
    return out;
  }

  function clampInf(i) {
    if (!(i >= 0.1)) return 0.1;
    if (i > 100) return 100;
    return i;
  }

  function makeEases(list, n) {
    var out = [];
    for (var i = 0; i < n; i++) {
      var e = list && list.length ? list[Math.min(i, list.length - 1)] : [0, 16.666667];
      var sp = typeof e[0] === 'number' && isFinite(e[0]) ? e[0] : 0;
      out.push(new KeyframeEase(sp, clampInf(e[1])));
    }
    return out;
  }

  function fitLength(arr, n) {
    var out = [];
    for (var i = 0; i < n; i++) out.push(arr && i < arr.length && isFinite(arr[i]) ? arr[i] : 0);
    return out;
  }

  function supported(p) {
    if (!p) return false;
    try {
      if (p.propertyType !== PropertyType.PROPERTY) return false;
      if (!typeName(p)) return false;
      if (!p.canVaryOverTime) return false;
    } catch (e) {
      return false;
    }
    try {
      if (p.isSeparationLeader && p.dimensionsSeparated) return false;
      if (p.isSeparationFollower && !p.separationLeader.dimensionsSeparated) return false;
    } catch (e2) {}
    return true;
  }

  function layerOf(p) {
    var q = p;
    var path = [];
    while (q.propertyDepth > 0) {
      path.unshift(q.propertyIndex);
      q = q.parentProperty;
    }
    return { layer: q, path: path };
  }

  function propId(comp, p) {
    var lp = layerOf(p);
    return 'c' + comp.id + '/L' + lp.layer.index + '/' + lp.path.join('.');
  }

  function resolve(id) {
    var m = /^c(\d+)\/L(\d+)\/([\d.]+)$/.exec(id);
    if (!m) throw new Error('Bad property id: ' + id);
    var comp = app.project.itemByID(parseInt(m[1], 10));
    if (!comp || !(comp instanceof CompItem)) throw new Error('Composition not found for ' + id);
    var li = parseInt(m[2], 10);
    if (li < 1 || li > comp.numLayers) throw new Error('Layer not found for ' + id);
    var p = comp.layer(li);
    var parts = m[3].split('.');
    for (var i = 0; i < parts.length; i++) {
      p = p.property(parseInt(parts[i], 10));
      if (!p) throw new Error('Property not found: ' + id);
    }
    return { comp: comp, prop: p };
  }

  // DOM wrappers are not guaranteed to be identical (===) across accesses, so compare index paths.
  function pathKey(p) {
    var lp = layerOf(p);
    return 'L' + lp.layer.index + '/' + lp.path.join('.');
  }

  function isAncestor(group, p) {
    try {
      return pathKey(p).indexOf(pathKey(group) + '.') === 0;
    } catch (e) {
      return false;
    }
  }

  function walk(group, out, seen, comp, onlyAnimated) {
    var n = 0;
    try {
      n = group.numProperties;
    } catch (e) {
      return;
    }
    for (var i = 1; i <= n; i++) {
      var c = null;
      try {
        c = group.property(i);
      } catch (e2) {
        c = null;
      }
      if (!c) continue;
      if (c.propertyType === PropertyType.PROPERTY) {
        if (supported(c) && (!onlyAnimated || c.numKeys > 0)) addProp(c, out, seen, comp);
      } else {
        walk(c, out, seen, comp, onlyAnimated);
      }
    }
  }

  function addProp(p, out, seen, comp) {
    var id = propId(comp, p);
    if (seen[id]) return;
    seen[id] = true;
    out.push(p);
  }

  /** Properties to show: the selected properties, else animated props of selected groups/layers. */
  function collect(comp, opts) {
    var out = [];
    var seen = {};
    var sel = comp.selectedProperties;
    var leaves = [];
    var groups = [];
    var i;
    for (i = 0; i < sel.length; i++) {
      if (sel[i].propertyType === PropertyType.PROPERTY) leaves.push(sel[i]);
      else groups.push(sel[i]);
    }
    for (i = 0; i < leaves.length; i++) if (supported(leaves[i])) addProp(leaves[i], out, seen, comp);
    for (i = 0; i < groups.length; i++) {
      var covered = false;
      for (var j = 0; j < leaves.length; j++) {
        if (isAncestor(groups[i], leaves[j])) {
          covered = true;
          break;
        }
      }
      if (!covered) walk(groups[i], out, seen, comp, true);
    }
    if (!out.length && (!opts || opts.layerFallback !== false)) {
      var layers = comp.selectedLayers;
      for (i = 0; i < layers.length; i++) walk(layers[i], out, seen, comp, true);
    }
    return out;
  }

  function compInfo(comp) {
    if (!comp) return null;
    return {
      id: comp.id,
      name: comp.name,
      fps: comp.frameRate,
      frameDur: comp.frameDuration,
      duration: comp.duration,
      time: comp.time,
      displayStart: comp.displayStartTime,
      waStart: comp.workAreaStart,
      waDur: comp.workAreaDuration,
    };
  }

  function readKey(p, i, spatial, labels) {
    var o = {
      i: i,
      t: p.keyTime(i),
      v: toArray(p.keyValue(i)),
      ii: interpName(p.keyInInterpolationType(i)),
      oi: interpName(p.keyOutInterpolationType(i)),
      ie: easeList(p.keyInTemporalEase(i)),
      oe: easeList(p.keyOutTemporalEase(i)),
      tc: p.keyTemporalContinuous(i),
      ta: p.keyTemporalAutoBezier(i),
      sel: p.keySelected(i),
    };
    if (spatial) {
      o.sp = {
        ist: toArray(p.keyInSpatialTangent(i)),
        ost: toArray(p.keyOutSpatialTangent(i)),
        sc: p.keySpatialContinuous(i),
        sa: p.keySpatialAutoBezier(i),
        rov: p.keyRoving(i),
      };
    }
    if (labels) {
      try {
        o.lbl = p.keyLabel(i);
      } catch (e) {}
    }
    return o;
  }

  function sampleGhost(p, comp) {
    var dur = comp.duration;
    var step = comp.frameDuration;
    var n = Math.ceil(dur / step);
    if (n > MAX_GHOST_SAMPLES) {
      step = dur / MAX_GHOST_SAMPLES;
      n = MAX_GHOST_SAMPLES;
    }
    var vals = [];
    for (var j = 0; j <= n; j++) vals.push(toArray(p.valueAtTime(Math.min(j * step, dur), false)));
    return { t0: 0, step: step, v: vals };
  }

  function propInfo(p, comp, opts) {
    var type = typeName(p);
    var lp = layerOf(p);
    var layer = lp.layer;
    var val = toArray(p.valueAtTime(comp.time, true));
    var spatial = isSpatialType(type);
    var labels = false;
    try {
      labels = typeof p.keyLabel === 'function' || p.keyLabel !== undefined;
    } catch (e0) {}
    var info = {
      id: 'c' + comp.id + '/L' + layer.index + '/' + lp.path.join('.'),
      compId: comp.id,
      layerIndex: layer.index,
      layerName: layer.name,
      layerLabel: 0,
      name: p.name,
      groupName: p.propertyDepth > 1 ? p.parentProperty.name : '',
      matchName: p.matchName,
      path: lp.path,
      type: type,
      dims: val.length,
      easeDims: easeDimsFor(type),
      spatial: spatial,
      threeD: false,
      units: '',
      val: val,
      hasMin: false,
      hasMax: false,
      separated: false,
      expr: { enabled: false, text: '', error: '' },
      keys: [],
    };
    try { info.layerLabel = layer.label; } catch (e1) {}
    try { info.threeD = !!layer.threeDLayer; } catch (e2) {}
    try { info.units = p.unitsText; } catch (e3) {}
    try {
      info.hasMin = p.hasMin;
      info.hasMax = p.hasMax;
      if (p.hasMin) info.minValue = p.minValue;
      if (p.hasMax) info.maxValue = p.maxValue;
    } catch (e4) {}
    try { info.separated = p.isSeparationFollower; } catch (e5) {}
    try {
      info.expr = { enabled: p.expressionEnabled && p.expression !== '', text: p.expression, error: p.expressionError };
    } catch (e6) {}
    for (var i = 1; i <= p.numKeys; i++) info.keys.push(readKey(p, i, spatial, labels));
    if (opts && opts.ghost && info.expr.enabled) {
      try {
        info.ghost = sampleGhost(p, comp);
      } catch (e7) {}
    }
    return info;
  }

  function propSig(p) {
    var n = p.numKeys;
    var acc = 0;
    for (var i = 1; i <= n; i++) {
      acc += p.keyTime(i) * (i + 0.37);
      var v = toArray(p.keyValue(i));
      for (var d = 0; d < v.length; d++) acc += v[d] * (d + 1.13) * (i + 0.71);
      var oe = p.keyOutTemporalEase(i);
      var ie = p.keyInTemporalEase(i);
      for (var e = 0; e < oe.length; e++) acc += oe[e].speed * 0.917 + oe[e].influence * 1.31 + ie[e].speed * 0.53 + ie[e].influence * 0.77;
      acc += (p.keyInInterpolationType(i) % 7) * 0.11 + (p.keyOutInterpolationType(i) % 7) * 0.13;
    }
    var ex = '';
    try {
      ex = (p.expressionEnabled ? '1' : '0') + p.expression.length;
    } catch (e2) {}
    if (n === 0) {
      try {
        var sv = toArray(p.value);
        for (var j = 0; j < sv.length; j++) acc += sv[j] * (j + 1.7);
      } catch (e3) {}
    }
    return n + ':' + ex + ':' + acc.toFixed(5);
  }

  function clampOneD(p, v) {
    if (typeof v !== 'number') return v;
    try {
      if (p.hasMin && v < p.minValue) v = p.minValue;
      if (p.hasMax && v > p.maxValue) v = p.maxValue;
    } catch (e) {}
    return v;
  }

  function sameValue(a, b) {
    var x = toArray(a);
    var y = toArray(b);
    if (x.length !== y.length) return false;
    for (var i = 0; i < x.length; i++) if (Math.abs(x[i] - y[i]) > 1e-9) return false;
    return true;
  }

  /** Write a full key list (sorted by time) onto a property. */
  function applyToProp(p, keys, opts) {
    var type = typeName(p);
    if (!type) throw new Error(p.name + ' cannot be keyframed by Midcurve.');
    var spatial = isSpatialType(type);
    var ed = easeDimsFor(type);
    var n = p.numKeys;
    var m = keys.length;
    var i;
    var k;
    var kd;
    var rebuilt = false;

    for (i = 0; i < m; i++) keys[i].v = clampOneD(p, keys[i].v);

    var same = n === m;
    if (same) {
      for (i = 0; i < m; i++) {
        if (Math.abs(p.keyTime(i + 1) - keys[i].t) > 1e-7) {
          same = false;
          break;
        }
      }
    }
    if (!same) {
      rebuilt = true;
      for (i = n; i >= 1; i--) p.removeKey(i);
      if (m > 0) {
        var times = [];
        var vals = [];
        for (i = 0; i < m; i++) {
          times.push(keys[i].t);
          vals.push(keys[i].v);
        }
        p.setValuesAtTimes(times, vals);
      }
      if (p.numKeys !== m) throw new Error('Key count mismatch on ' + p.name + ' (' + p.numKeys + ' vs ' + m + ')');
    } else {
      for (i = 0; i < m; i++) if (!sameValue(p.keyValue(i + 1), keys[i].v)) p.setValueAtKey(i + 1, keys[i].v);
    }
    if (m === 0) return;

    for (i = 0; i < m; i++) {
      k = i + 1;
      kd = keys[i];
      p.setTemporalAutoBezierAtKey(k, false);
      p.setInterpolationTypeAtKey(k, interpEnum(kd.ii), interpEnum(kd.oi));
    }
    for (i = 0; i < m; i++) {
      k = i + 1;
      kd = keys[i];
      if (kd.ii === 'B' || kd.oi === 'B') {
        p.setTemporalContinuousAtKey(k, false);
        p.setTemporalEaseAtKey(k, makeEases(kd.ie, ed), makeEases(kd.oe, ed));
      }
    }
    for (i = 0; i < m; i++) {
      k = i + 1;
      kd = keys[i];
      if (kd.ii !== 'B' || kd.oi !== 'B') p.setInterpolationTypeAtKey(k, interpEnum(kd.ii), interpEnum(kd.oi));
      if (kd.ii === 'B' && kd.oi === 'B') {
        p.setTemporalContinuousAtKey(k, !!kd.tc);
        if (kd.ta) p.setTemporalAutoBezierAtKey(k, true);
      }
    }
    if (spatial) {
      var sd = type === 'ThreeD_SPATIAL' ? 3 : 2;
      for (i = 0; i < m; i++) {
        k = i + 1;
        kd = keys[i];
        if (!kd.sp) continue;
        try {
          p.setSpatialContinuousAtKey(k, !!kd.sp.sc);
          if (!kd.sp.sa) {
            p.setSpatialAutoBezierAtKey(k, false);
            p.setSpatialTangentsAtKey(k, fitLength(kd.sp.ist, sd), fitLength(kd.sp.ost, sd));
          } else p.setSpatialAutoBezierAtKey(k, true);
        } catch (e) {}
      }
      for (i = 0; i < m; i++) {
        if (keys[i].sp && keys[i].sp.rov) {
          try {
            p.setRovingAtKey(i + 1, true);
          } catch (e2) {}
        }
      }
    }
    for (i = 0; i < m; i++) {
      if (keys[i].lbl) {
        try {
          p.setLabelAtKey(i + 1, keys[i].lbl);
        } catch (e3) {}
      }
    }
    // Rebuilding drops AE's key selection: put back the keys selected in the panel.
    if ((opts && opts.select) || (rebuilt && keys.length && keys[0].sel !== undefined)) {
      for (i = 0; i < m; i++) {
        try {
          p.setSelectedAtKey(i + 1, !!keys[i].sel);
        } catch (e4) {}
      }
    }
  }

  function withUndo(label, fn) {
    app.beginUndoGroup('Midcurve: ' + label);
    try {
      return fn();
    } finally {
      app.endUndoGroup();
    }
  }

  // ------------------------------------------------------------------ commands
  var H = {};

  H.ping = function () {
    return { version: VERSION, ae: app.version };
  };

  H.getState = function (args) {
    var comp = activeComp();
    if (!comp) return { comp: null, props: [] };
    var list = [];
    var i;
    if (args && args.ids && args.ids.length) {
      for (i = 0; i < args.ids.length; i++) {
        try {
          var r = resolve(args.ids[i]);
          if (r.comp === comp || r.comp.id === comp.id) list.push(r.prop);
        } catch (e) {}
      }
    } else list = collect(comp, args);
    var props = [];
    for (i = 0; i < list.length; i++) props.push(propInfo(list[i], comp, args));
    return { comp: compInfo(comp), props: props };
  };

  /** Lightweight poll: comp/time/selection ids and per-prop change signatures. */
  H.pulse = function (args) {
    var comp = activeComp();
    if (!comp) return { comp: null };
    var sel = args && args.follow ? collectIds(comp, args) : [];
    var sigs = {};
    if (args && args.ids) {
      for (var j = 0; j < args.ids.length; j++) {
        try {
          sigs[args.ids[j]] = propSig(resolve(args.ids[j]).prop);
        } catch (e) {
          sigs[args.ids[j]] = 'missing';
        }
      }
    }
    return {
      comp: { id: comp.id, time: comp.time, waStart: comp.workAreaStart, waDur: comp.workAreaDuration, duration: comp.duration },
      sel: sel,
      sigs: sigs,
    };
  };

  /** Ids of the selected (leaf) properties in the Timeline. */
  function selectedLeafIds(comp) {
    var ids = [];
    if (!comp) return ids;
    var sel = comp.selectedProperties;
    for (var i = 0; i < sel.length; i++) {
      try {
        if (sel[i].propertyType === PropertyType.PROPERTY) ids.push(propId(comp, sel[i]));
      } catch (e) {}
    }
    return ids;
  }

  /** Rebuilding keys can change the Timeline selection; restore the properties selected before. */
  function restoreSelection(comp, before) {
    if (!comp) return;
    var was = {};
    var i;
    for (i = 0; i < before.length; i++) was[before[i]] = true;
    var now = selectedLeafIds(comp);
    var changed = now.length !== before.length;
    for (i = 0; i < now.length && !changed; i++) if (!was[now[i]]) changed = true;
    if (!changed) return;
    for (i = 0; i < now.length; i++) {
      if (was[now[i]]) continue;
      try {
        resolve(now[i]).prop.selected = false;
      } catch (e) {}
    }
    for (i = 0; i < before.length; i++) {
      try {
        resolve(before[i]).prop.selected = true;
      } catch (e2) {}
    }
  }

  function collectIds(comp, opts) {
    var list = collect(comp, opts);
    var ids = [];
    for (var i = 0; i < list.length; i++) ids.push(propId(comp, list[i]));
    return ids;
  }

  H.applyKeys = function (args) {
    return withUndo(args.label || 'Edit Keys', function () {
      var out = [];
      var comp = activeComp();
      var before = selectedLeafIds(comp);
      try {
        for (var i = 0; i < args.props.length; i++) {
          var r = resolve(args.props[i].id);
          comp = r.comp;
          applyToProp(r.prop, args.props[i].keys, args);
        }
      } finally {
        restoreSelection(comp, before);
      }
      for (var j = 0; j < args.props.length; j++) {
        var rr = resolve(args.props[j].id);
        out.push(propInfo(rr.prop, rr.comp, args));
      }
      return { props: out, comp: compInfo(comp || activeComp()), sel: comp ? collectIds(comp, { layerFallback: true }) : [] };
    });
  };

  H.setTime = function (args) {
    var comp = activeComp();
    if (comp) comp.time = Math.max(0, Math.min(comp.duration, args.t));
    return { time: comp ? comp.time : 0 };
  };

  H.undo = function () {
    app.executeCommand(16);
    return true;
  };

  H.redo = function () {
    app.executeCommand(2035);
    return true;
  };

  H.setWorkArea = function (args) {
    var comp = activeComp();
    if (!comp) throw new Error('No active composition.');
    return withUndo('Range to Loop', function () {
      if (args.compDuration && args.compDuration > 0) comp.duration = args.compDuration;
      if (args.start !== undefined && args.duration) {
        var start = Math.max(0, args.start);
        var dur = Math.min(args.duration, comp.duration - start);
        if (dur > 0) {
          comp.workAreaStart = start;
          comp.workAreaDuration = dur;
        }
      }
      return compInfo(comp);
    });
  };

  H.setExpression = function (args) {
    return withUndo(args.label || 'Set Expression', function () {
      var out = [];
      for (var i = 0; i < args.items.length; i++) {
        var r = resolve(args.items[i].id);
        if (!r.prop.canSetExpression) throw new Error(r.prop.name + ' cannot take an expression.');
        r.prop.expression = args.items[i].text;
        if (args.items[i].text !== '') r.prop.expressionEnabled = true;
        out.push(propInfo(r.prop, r.comp, args));
      }
      return { props: out };
    });
  };

  /** Separate (or join) a spatial property's dimensions; returns the ids to show afterwards. */
  H.separateDimensions = function (args) {
    return withUndo(args.on ? 'Separate Dimensions' : 'Join Dimensions', function () {
      var r = resolve(args.id);
      var p = r.prop;
      if (p.isSeparationFollower) p = p.separationLeader;
      if (!p.isSeparationLeader) throw new Error(p.name + ' cannot be separated.');
      p.dimensionsSeparated = !!args.on;
      var ids = [];
      if (args.on) {
        var lp = layerOf(p);
        var n = 2;
        try {
          if (lp.layer.threeDLayer) n = 3;
        } catch (e) {}
        for (var d = 0; d < n; d++) {
          try {
            ids.push(propId(r.comp, p.getSeparationFollower(d)));
          } catch (e2) {}
        }
      } else ids.push(propId(r.comp, p));
      return { ids: ids };
    });
  };

  H.selectKeys = function (args) {
    for (var i = 0; i < args.items.length; i++) {
      try {
        var r = resolve(args.items[i].id);
        var sel = args.items[i].sel;
        for (var k = 1; k <= r.prop.numKeys; k++) r.prop.setSelectedAtKey(k, !!sel[k - 1]);
      } catch (e) {}
    }
    return true;
  };

  function dispatch(json) {
    var req;
    try {
      req = parse(json);
      var fn = H[req.cmd];
      if (!fn) throw new Error('Unknown command: ' + req.cmd);
      return stringify({ ok: true, data: fn(req.args || {}) });
    } catch (e) {
      var msg = e && e.message ? e.message : String(e);
      if (e && e.line) msg += ' (host line ' + e.line + ')';
      return stringify({ ok: false, error: msg });
    }
  }

  return { dispatch: dispatch, stringify: stringify, parse: parse, version: VERSION };
})();
