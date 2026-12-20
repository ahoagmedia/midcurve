'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadCore, hk, oneDProp, sampleCurve } = require('./helpers');

const AT = loadCore();
const M = AT.Model;

const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= (eps || 1e-6), (msg || '') + ` expected ${b}, got ${a}`);

test('symmetric ease evaluates to the midpoint at half time', () => {
  const p = oneDProp([hk(0, 0), hk(1, 100)]);
  near(p.value(0.5, 0), 50, 1e-6);
  near(p.value(0, 0), 0);
  near(p.value(1, 0), 100);
  near(p.value(-1, 0), 0, 1e-9, 'extrapolates flat before');
  near(p.value(2, 0), 100, 1e-9, 'extrapolates flat after');
});

test('linear keys interpolate linearly', () => {
  const p = oneDProp([hk(0, 0, { ii: 'L', oi: 'L' }), hk(2, 100, { ii: 'L', oi: 'L' })]);
  near(p.value(0.5, 0), 25, 1e-6);
  near(p.slope(1, 0), 50, 1e-6);
});

test('hold keys step', () => {
  const p = oneDProp([hk(0, 0, { oi: 'H' }), hk(1, 100)]);
  near(p.value(0.99, 0), 0);
  near(p.value(1, 0), 100);
});

test('speed graph endpoints equal the ease speeds', () => {
  const p = oneDProp([hk(0, 0, { s: 0 }), hk(1, 100, { ie: [[250, 50]], oe: [[250, 50]] })]);
  near(p.speed(0, 0), 0, 1e-3);
  near(p.speed(1, 0), 250, 1e-2);
  const sm = p.speedSamples(0, 0, 10);
  near(sm[0][1], 0, 1e-6);
  near(sm[10][1], 250, 1e-6);
});

test('insertKey preserves the curve shape (independent)', () => {
  const p = oneDProp([hk(0, 0, { s: 0, inf: 70 }), hk(1, 100, { ie: [[40, 10]], oe: [[40, 10]] }), hk(2.5, -20)]);
  const before = sampleCurve(p, 0, 0, 2.5, 200);
  p.insertKey(0.37);
  p.insertKey(1.8);
  assert.strictEqual(p.keys.length, 5);
  const after = sampleCurve(p, 0, 0, 2.5, 200);
  before.forEach((v, i) => near(after[i], v, 1e-4, 'sample ' + i));
});

test('insertKey preserves shape for multi-dim independent props', () => {
  const p = new M.Prop({
    id: 'x',
    type: 'TwoD',
    dims: 2,
    easeDims: 2,
    val: [0, 0],
    keys: [
      hk(0, [0, 100], { ie: [[0, 50], [10, 20]], oe: [[0, 50], [10, 20]] }),
      hk(1, [100, 0], { ie: [[30, 80], [-5, 10]], oe: [[30, 80], [-5, 10]] }),
    ],
  });
  const b0 = sampleCurve(p, 0, 0, 1, 100);
  const b1 = sampleCurve(p, 1, 0, 1, 100);
  p.insertKey(0.5);
  const a0 = sampleCurve(p, 0, 0, 1, 100);
  const a1 = sampleCurve(p, 1, 0, 1, 100);
  b0.forEach((v, i) => near(a0[i], v, 1e-4));
  b1.forEach((v, i) => near(a1[i], v, 1e-4));
});

test('insertKey preserves shape for spatial (shared-ease) props', () => {
  const sp = (ist, ost) => ({ ist, ost, sc: true, sa: false, rov: false });
  const p = new M.Prop({
    id: 'pos',
    type: 'TwoD_SPATIAL',
    dims: 2,
    easeDims: 1,
    spatial: true,
    val: [0, 0],
    keys: [
      hk([0, 0], [0, 0], { easeDims: 1, ie: [[0, 33]], oe: [[0, 60]], sp: sp([0, 0], [50, -80]) }),
      hk(2, [300, 100], { easeDims: 1, ie: [[0, 40]], oe: [[0, 40]], sp: sp([-60, 0], [0, 0]) }),
    ].map((k, i) => Object.assign(k, { t: i * 2 })),
  });
  const before = [0, 1].map((d) => sampleCurve(p, d, 0, 2, 80));
  p.insertKey(0.8);
  assert.strictEqual(p.keys.length, 3);
  const after = [0, 1].map((d) => sampleCurve(p, d, 0, 2, 80));
  for (let d = 0; d < 2; d++) before[d].forEach((v, i) => near(after[d][i], v, 0.6, `dim ${d} sample ${i}`));
});

test('dragging a continuous handle keeps the opposite handle aligned', () => {
  const p = oneDProp([hk(0, 0), hk(1, 50), hk(2, 0)]);
  p.setHandle(1, 0, 'out', 1.3, 80, 'free', false);
  const k = p.keys[1];
  near(k.oe[0].s, 100, 1e-6);
  near(k.oe[0].i, 30, 1e-6);
  near(k.ie[0].s, 100, 1e-6, 'aligned');
  p.setHandle(1, 0, 'out', 1.3, 50, 'free', true);
  assert.strictEqual(k.tc, false);
  near(k.ie[0].s, 100, 1e-6, 'broken tangent keeps other side');
});

test('normalize merges keys on the same frame, preferring moved keys', () => {
  const p = oneDProp([hk(0, 0), hk(1, 10), hk(2, 20)]);
  p.keys[2].t = 1.001;
  const moved = new Set([p.keys[2].uid]);
  p.normalize(1 / 30, moved);
  assert.strictEqual(p.keys.length, 2);
  near(p.keys[1].v[0], 20);
});

test('toHost round-trips structure', () => {
  const p = oneDProp([hk(0, 5), hk(1, 10)]);
  const h = p.toHost();
  assert.strictEqual(h.keys.length, 2);
  assert.strictEqual(h.keys[0].v, 5);
  assert.deepStrictEqual(h.keys[0].ie, [[0, 33.333]]);
});

test('linkEase gives every dimension the same ease shape (uniform scale)', () => {
  const p = new M.Prop({
    id: 'scale', type: 'TwoD', dims: 2, easeDims: 2, val: [100, 50],
    keys: [hk(0, [100, 50]), hk(1, [120, 90])],
  });
  p.setHandle(0, 0, 'out', 0.6, 118, 'free', false);
  p.linkEase(0, 0, 'out', [0, 1]);
  near(p.keys[0].oe[1].i, p.keys[0].oe[0].i, 1e-9, 'same influence');
  near(p.keys[0].oe[1].s, p.keys[0].oe[0].s * 2, 1e-9, 'speed scaled by the move (40 vs 20)');
  for (let j = 1; j < 10; j++) {
    const t = j / 10;
    near((p.value(t, 1) - 50) / 40, (p.value(t, 0) - 100) / 20, 1e-9, 'same progress at ' + t);
  }
});

test('linkEase keeps continuous keys continuous on the linked dimensions', () => {
  const p = new M.Prop({
    id: 'scale', type: 'TwoD', dims: 2, easeDims: 2, val: [0, 0],
    keys: [hk(0, [0, 0]), hk(1, [50, 10]), hk(2, [0, 30])],
  });
  p.setHandle(1, 0, 'out', 1.3, 65, 'free', false);
  p.linkEase(1, 0, 'out', [0, 1]);
  const k = p.keys[1];
  near(k.ie[1].s, k.oe[1].s, 1e-9);
});

test('matchEase copies the ease shape between different properties', () => {
  const a = oneDProp([hk(0, 0), hk(1, 360, { ie: [[900, 70]], oe: [[900, 70]] })]);
  const b = oneDProp([hk(0, 100), hk(2, 0)], { id: 'op' });
  a.keys[0].oe[0] = { s: 120, i: 65 };
  assert.ok(M.matchEase(a, 0, 0, 'out', b, 0, 0, false));
  near(b.keys[0].oe[0].i, 65);
  near(b.keys[0].oe[0].s, (120 / 360) * -50, 1e-9);
  // Same normalised progress at matching normalised times when the far ends match too.
  M.matchEase(a, 1, 0, 'in', b, 1, 0, false);
  for (let j = 1; j < 10; j++) {
    const u = j / 10;
    near((b.value(u * 2, 0) - 100) / -100, a.value(u, 0) / 360, 1e-9, 'progress at ' + u);
  }
});

test('contrast helpers match WCAG reference values', () => {
  const U = AT.U;
  near(U.contrast([0, 0, 0], [255, 255, 255]), 21, 1e-9);
  near(U.contrast([0x8d, 0x8d, 0x8d], [0x23, 0x23, 0x23]), 4.74, 0.01);
  const bgs = [[0x34, 0x34, 0x34], [0x2b, 0x2b, 0x2b]];
  const g = U.greyFor(0x8d, bgs, 4.5, true);
  assert.ok(bgs.every((bg) => U.contrast([g, g, g], bg) >= 4.5));
  assert.ok(U.contrast([g - 1, g - 1, g - 1], bgs[0]) < 4.5, 'greyFor should stop at the first passing grey');
  assert.strictEqual(U.greyFor(0xa0, bgs, 4.5, true), 0xa0, 'a passing start is kept');
  const light = U.greyFor(0x6b, [[0xd8, 0xd8, 0xd8]], 4.5, false);
  assert.ok(U.contrast([light, light, light], [0xd8, 0xd8, 0xd8]) >= 4.5);
});
