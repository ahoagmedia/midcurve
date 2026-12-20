'use strict';
// Runs jsx/host.jsx (ExtendScript, ES3) against the strict AE DOM mock.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadCore, ROOT } = require('./helpers');

const AT = loadCore();
const AEMock = require(path.join(ROOT, 'dev/ae-mock.js'));
const app = AEMock.install(globalThis);
vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'jsx/host.jsx'), 'utf8'), { filename: 'host.jsx' });

function call(cmd, args) {
  const res = JSON.parse(globalThis.Midcurve.dispatch(JSON.stringify({ cmd, args })));
  if (!res.ok) throw new Error(res.error);
  return res.data;
}

function fresh() {
  return AEMock.buildDemo(app);
}

test('host source is ES3-safe (no arrow functions, let/const, or ES5+ array helpers)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'jsx/host.jsx'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.ok(!/=>/.test(src), 'arrow function');
  assert.ok(!/\b(let|const|class)\s/.test(src), 'let/const/class');
  assert.ok(!/\.(map|forEach|filter|reduce|indexOf\(\w+\)\s*[<>=]|some|every|find)\(/.test(src.replace(/\.indexOf\(pathKey/g, '')), 'ES5 array helper');
  assert.ok(!/\bJSON\./.test(src), 'JSON global');
  assert.ok(!/`/.test(src), 'template literal');
});

test('getState returns selected properties only (groups covered by leaves are not expanded)', () => {
  fresh();
  const st = call('getState', { ghost: true });
  assert.strictEqual(st.comp.fps, 30);
  const names = st.props.map((p) => p.layerName + ':' + p.name);
  assert.deepStrictEqual(names, ['Ball:Position', 'Ball:Scale', 'Ball:Rotation', 'Square:Rotation', 'Square:Opacity']);
  const pos = st.props[0];
  assert.strictEqual(pos.type, 'TwoD_SPATIAL');
  assert.strictEqual(pos.easeDims, 1);
  assert.strictEqual(pos.keys[0].sp.ost.length, 2);
  const sc = st.props[1];
  assert.strictEqual(sc.easeDims, 2);
  assert.strictEqual(sc.keys[1].ie.length, 2);
  const sqRot = st.props[3];
  assert.ok(sqRot.ghost && sqRot.ghost.v.length > 100, 'ghost samples for expression');
  assert.ok(!st.props[2].ghost, 'no ghost without expression');
});

test('layer fallback walks animated properties of selected layers', () => {
  const comp = fresh();
  const walk = (g) => g.children.forEach((c) => { c.selected = false; if (c.children) walk(c); });
  comp.layers.forEach(walk);
  comp.layers[1].selected = true;
  const st = call('getState', {});
  assert.deepStrictEqual(st.props.map((p) => p.name), ['Rotation', 'Opacity']);
});

test('applyKeys round-trips eases, interpolation, retiming and inserted keys', () => {
  fresh();
  const st = call('getState', {});
  const rot = new AT.Model.Prop(st.props[2]);
  // Retime, change an ease, make one key linear and insert a shape-preserving key.
  rot.keys[1].t = 1.1;
  rot.keys[1].oe[0] = { s: 222, i: 55 };
  rot.keys[1].ie[0] = { s: 222, i: 20 };
  rot.keys[0].oi = 'L';
  rot.keys[1].ii = 'L';
  const before = rot.value(2.7, 0);
  rot.insertKey(2.7);
  rot.normalize(1 / 30);
  const res = call('applyKeys', { label: 'Test', props: [rot.toHost()] });
  const back = new AT.Model.Prop(res.props[0]);
  assert.strictEqual(back.keys.length, 6);
  assert.ok(Math.abs(back.keys[1].t - 1.1) < 1e-9);
  assert.strictEqual(back.keys[0].oi, 'L', 'linear re-asserted after setting eases');
  assert.strictEqual(back.keys[1].ii, 'L');
  assert.strictEqual(back.keys[1].oi, 'B');
  assert.ok(Math.abs(back.keys[1].oe[0].s - 222) < 1e-9);
  assert.ok(Math.abs(back.keys[1].oe[0].i - 55) < 1e-9);
  assert.ok(Math.abs(back.value(2.7, 0) - before) < 1e-6);
  assert.strictEqual(back.keys[4].oi, 'H', 'hold preserved');
});

test('applyKeys preserves spatial tangents and per-dimension eases', () => {
  fresh();
  const st = call('getState', {});
  const pos = new AT.Model.Prop(st.props[0]);
  const sc = new AT.Model.Prop(st.props[1]);
  const pBefore = [0.4, 1.3].map((t) => pos.valueVec(t));
  pos.insertKey(0.4);
  sc.keys[2].oe[1] = { s: -40, i: 70 };
  sc.keys[2].tc = false;
  const res = call('applyKeys', { label: 'Test', props: [pos.toHost(), sc.toHost()] });
  const pos2 = new AT.Model.Prop(res.props[0]);
  const sc2 = new AT.Model.Prop(res.props[1]);
  assert.strictEqual(pos2.keys.length, 4);
  [0.4, 1.3].forEach((t, i) => {
    const v = pos2.valueVec(t);
    assert.ok(Math.abs(v[0] - pBefore[i][0]) < 1 && Math.abs(v[1] - pBefore[i][1]) < 1, 'spatial shape kept at ' + t);
  });
  assert.ok(Math.abs(sc2.keys[2].oe[1].s + 40) < 1e-9);
  assert.ok(Math.abs(sc2.keys[2].oe[0].s - 0) < 1e-9, 'other dimension untouched');
});

test('applyKeys clamps values to the property range', () => {
  fresh();
  const st = call('getState', {});
  const op = new AT.Model.Prop(st.props[4]);
  op.keys[1].v[0] = 140;
  const res = call('applyKeys', { label: 'Clamp', props: [op.toHost()] });
  assert.strictEqual(res.props[0].keys[1].v[0], 100);
});

test('undo restores the previous keys and pulse signatures change', () => {
  fresh();
  const st = call('getState', {});
  const ids = st.props.map((p) => p.id);
  const sig0 = call('pulse', { ids, follow: true });
  assert.deepStrictEqual(sig0.sel, ids);
  const rot = new AT.Model.Prop(st.props[2]);
  rot.keys[1].v[0] = 999;
  call('applyKeys', { label: 'Edit', props: [rot.toHost()] });
  const sig1 = call('pulse', { ids });
  assert.notStrictEqual(sig1.sigs[ids[2]], sig0.sigs[ids[2]]);
  assert.strictEqual(sig1.sigs[ids[0]], sig0.sigs[ids[0]]);
  call('undo', {});
  const sig2 = call('pulse', { ids });
  assert.strictEqual(sig2.sigs[ids[2]], sig0.sigs[ids[2]]);
});

test('expressions, work area and errors', () => {
  const comp = fresh();
  const st = call('getState', {});
  const res = call('setExpression', { items: [{ id: st.props[2].id, text: 'loopOut("cycle")' }], ghost: true });
  assert.ok(res.props[0].ghost);
  call('setWorkArea', { start: 0, duration: 7, compDuration: 8 });
  assert.strictEqual(comp.duration, 8);
  assert.strictEqual(comp.workAreaDuration, 7);
  const bad = JSON.parse(globalThis.Midcurve.dispatch(JSON.stringify({ cmd: 'applyKeys', args: { props: [{ id: 'c999/L1/1.2', keys: [] }] } })));
  assert.strictEqual(bad.ok, false);
  assert.ok(/not found/i.test(bad.error));
});

test('stringify escapes non-ASCII and control characters', () => {
  const s = globalThis.Midcurve.stringify({ a: 'é"\n\u2028', b: [1, NaN, null, true] });
  assert.deepStrictEqual(JSON.parse(s), { a: 'é"\n\u2028', b: [1, null, null, true] });
});

test('applyKeys restores the Timeline selection that a key rebuild disturbed', () => {
  fresh();
  AEMock.quirks.rebuildSelects = true;
  try {
    const st = call('getState', {});
    const ids = st.props.map((p) => p.id);
    const rot = new AT.Model.Prop(st.props[2]);
    const op = new AT.Model.Prop(st.props[4]);
    rot.keys[1].t += 0.1; // retime -> rebuild
    op.keys[2].t += 0.1;
    const sel = new Set([rot.keys[1].uid]);
    const res = call('applyKeys', { label: 'Move', props: [rot.toHost(sel), op.toHost(new Set())] });
    assert.deepStrictEqual(res.sel, ids, 'reported selection matches what was selected before');
    assert.deepStrictEqual(call('pulse', { ids, follow: true }).sel, ids);
    assert.strictEqual(res.props[0].keys[1].sel, true, 'panel key selection restored after rebuild');
    assert.strictEqual(res.props[0].keys[0].sel, false);
  } finally {
    AEMock.quirks.rebuildSelects = false;
  }
});
