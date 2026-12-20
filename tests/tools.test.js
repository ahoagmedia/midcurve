'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadCore, hk, oneDProp, sampleCurve } = require('./helpers');

const AT = loadCore();
const T = AT.Tools;
const M = AT.Model;

const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= (eps || 1e-6), (msg || '') + ` expected ${b}, got ${a}`);

/** Build a tool context. sel: array of key indices per prop (null = no selection). */
function ctxFor(props, sel, extra) {
  const items = [];
  props.forEach((p, pi) => {
    for (let d = 0; d < p.dims; d++) {
      const s = new Set();
      // No selection = the app's fallback: every key of the curve.
      const list = sel ? sel[pi] : p.keys.map((k, i) => i);
      list.forEach((i) => s.add(p.keys[i].uid));
      items.push({ prop: p, dim: d, sel: s });
    }
  });
  const orig = new Map(props.map((p) => [p.id, p.withKeys(p.keys)]));
  return Object.assign(
    { items, props, orig, time: 0, fps: 30, frameDur: 1 / 30, snap: true, seed: 1, cache: {}, frameToTime: (f) => f / 30, active: new Map() },
    extra || {}
  );
}

function run(id, props, sel, s, opts, extra) {
  const ctx = ctxFor(props, sel, extra);
  const o = Object.assign(T.defaults(id), opts || {});
  return T.tools[id].kind === 'slider' ? T.tools[id].apply(ctx, s, o) : T.tools[id].apply(ctx, o);
}

const rot = (keys) => oneDProp(keys);

test('all tools are registered with a name, kind and options', () => {
  [...T.SLIDERS, ...T.COMMANDS].forEach((id) => {
    const t = T.tools[id];
    assert.ok(t, id);
    assert.ok(t.name && t.desc && Array.isArray(t.options), id);
  });
});

test('tween places keys between the neighbours', () => {
  const p = rot([hk(0, 0), hk(1, 77), hk(2, 100)]);
  run('tween', [p], [[1]], 0);
  near(p.keys[1].v[0], 50);
  run('tween', [p], [[1]], 1);
  near(p.keys[1].v[0], 100);
  run('tween', [p], [[1]], -0.5);
  near(p.keys[1].v[0], 25);
});

test('tween with Alt aims the tangents at the neighbouring keys', () => {
  const p = rot([hk(0, 0), hk(1, 77, { s: 300 }), hk(2, 100)]);
  run('tween', [p], [[1]], 0, {}, { mods: { alt: true } });
  near(p.keys[1].v[0], 50);
  near(p.keys[1].ie[0].s, 50, 1e-9, 'in tangent toward previous key');
  near(p.keys[1].oe[0].s, 50, 1e-9, 'out tangent toward next key');
  const q = rot([hk(0, 0), hk(1, 77, { s: 300 }), hk(3, 100)]);
  run('tween', [q], [[1]], 0.6, {}, { mods: { alt: true } });
  near(q.keys[1].ie[0].s, q.keys[1].v[0] / 1, 1e-9);
  near(q.keys[1].oe[0].s, (100 - q.keys[1].v[0]) / 2, 1e-9);
  assert.strictEqual(q.keys[1].tc, false, 'different slopes break the tangent');
  const r = rot([hk(0, 0), hk(1, 77, { s: 300 }), hk(2, 100)]);
  run('tween', [r], [[1]], 0, {}, { mods: { alt: false } });
  near(r.keys[1].oe[0].s, 300, 1e-9, 'without Alt the tangents are kept');
});

test('blend to neighbour moves toward the previous key and flattens tangents', () => {
  const p = rot([hk(0, 0), hk(1, 80, { s: 120 }), hk(2, 100)]);
  run('blendNeighbor', [p], [[1]], -1);
  near(p.keys[1].v[0], 0);
  near(p.keys[1].oe[0].s, 0, 1e-6);
});

test('amplify doubles distance from the neighbour line', () => {
  const p = rot([hk(0, 0), hk(1, 60), hk(2, 100)]);
  run('amplify', [p], [[1]], 1);
  near(p.keys[1].v[0], 70); // line at t=1 is 50; 50 + 2*(60-50)
});

test('smooth reduces jitter; intensify increases it', () => {
  const vals = [0, 10, -10, 10, -10, 0];
  const mk = () => rot(vals.map((v, i) => hk(i * 0.2, v)));
  const spread = (p) => Math.max(...p.keys.map((k) => Math.abs(k.v[0])));
  const a = mk();
  run('smooth', [a], [[1, 2, 3, 4]], -1);
  assert.ok(spread(a) < 5, 'smoothed ' + spread(a));
  const b = mk();
  run('smooth', [b], [[1, 2, 3, 4]], 1);
  assert.ok(spread(b) > 10, 'intensified');
});

test('ease slider at centre makes a linear ramp', () => {
  const p = rot([hk(0, 0), hk(1, 90), hk(2, 10), hk(3, 100)]);
  run('ease', [p], [[1, 2]], 0);
  near(p.keys[1].v[0], 100 / 3, 1e-6);
  near(p.keys[2].v[0], 200 / 3, 1e-6);
});

test('noise is deterministic per seed; wave alternates', () => {
  const p1 = rot([hk(0, 0), hk(1, 0), hk(2, 0), hk(3, 100)]);
  run('noiseWave', [p1], [[1, 2]], 1);
  assert.ok(p1.keys[1].v[0] * p1.keys[2].v[0] < 0, 'alternating');
  const a = rot([hk(0, 0), hk(1, 0), hk(2, 100)]);
  const b = a.withKeys(a.keys);
  run('noiseWave', [a], [[1]], -1);
  run('noiseWave', [b], [[1]], -1);
  near(a.keys[1].v[0], b.keys[1].v[0]);
  assert.notStrictEqual(a.keys[1].v[0], 0);
});

test('arcs pulls a kinked key onto the smooth arc', () => {
  const p = rot([hk(0, 0, { ii: 'L', oi: 'L' }), hk(1, 0, { ii: 'L', oi: 'L' }), hk(2, 100, { ii: 'L', oi: 'L' })]);
  run('arcs', [p], [[1]], 1);
  near(p.keys[1].v[0], 50, 1e-6); // straight neighbours -> lies on the chord
});

test('overlap re-samples values with a time offset (cyclic)', () => {
  const p = rot([hk(0, 0), hk(1, 100), hk(2, 0)]);
  const before = p.withKeys(p.keys);
  run('overlap', [p], [[0, 1, 2]], 0.5, { frames: 30 }); // 15 frames
  near(p.keys[1].v[0], before.value(0.5, 0), 1e-6);
  near(p.keys[0].v[0], p.keys[2].v[0], 1e-6, 'loop ends stay matched');
});

test('reduce removes keys while staying close to the original shape', () => {
  const p = rot([hk(0, 0, { s: 0, inf: 50 }), hk(2, 100, { s: 0, inf: 70 })]);
  for (let f = 6; f < 60; f += 6) p.insertKey(f / 30);
  const dense = p.keys.length;
  const ref = p.withKeys(p.keys);
  run('reduce', [p], null, -1);
  assert.strictEqual(p.keys.length, 2, 'reduced to the ends from ' + dense);
  const a = sampleCurve(p, 0, 0, 2, 60);
  const b = sampleCurve(ref, 0, 0, 2, 60);
  a.forEach((v, i) => near(v, b[i], 1.5, 'sample ' + i));
});

test('resample adds keys on whole frames and keeps the shape', () => {
  const p = rot([hk(0, 0, { inf: 70 }), hk(1, 100, { inf: 20 })]);
  const ref = p.withKeys(p.keys);
  run('reduce', [p], null, 1);
  assert.strictEqual(p.keys.length, 31);
  sampleCurve(p, 0, 0, 1, 50).forEach((v, i) => near(v, sampleCurve(ref, 0, 0, 1, 50)[i], 1e-4));
});

test('randomize keeps loop ends and is bounded', () => {
  const p = rot([hk(0, 0), hk(1, 50), hk(2, 100), hk(3, 0)]);
  run('randomize', [p], [[0, 1, 2, 3]], 1, { valuePct: 10 });
  near(p.keys[0].v[0], 0);
  near(p.keys[3].v[0], 0);
  assert.ok(Math.abs(p.keys[1].v[0] - 50) <= 10.0001);
});

test('blend to buffer pulls toward the buffer curve', () => {
  const p = rot([hk(0, 0), hk(1, 100), hk(2, 0)]);
  const buf = p.withKeys(p.keys);
  buf.keys[1].v[0] = 20;
  run('blendBuffer', [p], [[1]], -1, {}, { buffer: () => buf });
  near(p.keys[1].v[0], 20, 1e-6);
});

test('align on a line and to a value', () => {
  const p = rot([hk(0, 0), hk(1, 70), hk(2, 10), hk(3, 30)]);
  run('align', [p], [[0, 1, 2, 3]], 0, { mode: 'line' });
  near(p.keys[1].v[0], 10);
  near(p.keys[2].v[0], 20);
  near(p.keys[1].oe[0].s, 10);
  const q = rot([hk(0, 0), hk(1, 70), hk(2, 10)]);
  run('align', [q], [[1, 2]], 0, { mode: 'first' });
  near(q.keys[2].v[0], 70);
});

test('distribute spaces keys evenly on frames', () => {
  const p = rot([hk(0, 0), hk(0.1, 1), hk(0.2, 2), hk(2, 3)]);
  run('distribute', [p], [[0, 1, 2, 3]], 0);
  assert.deepStrictEqual(p.keys.map((k) => Math.round(k.t * 30)), [0, 20, 40, 60]);
});

test('divide inserts keys and can step them', () => {
  const p = rot([hk(0, 0), hk(1, 100)]);
  run('divide', [p], null, 0, { divisions: 4, hold: true });
  assert.strictEqual(p.keys.length, 5);
  assert.ok(p.keys.slice(0, 4).every((k) => k.oi === 'H'));
});

test('fade collapses motion toward the start value at the range ends', () => {
  const p = rot([hk(0, 0), hk(0.5, 100), hk(1, 0), hk(1.5, 100), hk(2, 50)]);
  run('fade', [p], null, 0, { inFrames: 30, outFrames: 30, base: 'start', bake: false });
  near(p.keys[0].v[0], 0);
  near(p.keys[4].v[0], 0, 1e-9, 'faded out to base');
  near(p.keys[2].v[0], 0, 1e-9);
  assert.ok(p.keys[1].v[0] > 0 && p.keys[1].v[0] < 100, 'partially faded');
});

test('flatten holds flattens tangents between equal keys', () => {
  const p = rot([hk(0, 0), hk(1, 50, { s: 30 }), hk(2, 50.1, { s: 30 }), hk(3, 0)]);
  const r = run('flattenHolds', [p], null, 0, { tolerance: 1 });
  assert.ok(/Flattened/.test(r.message));
  near(p.keys[1].oe[0].s, 0);
  near(p.keys[2].ie[0].s, 0);
  near(p.keys[2].v[0], 50);
});

test('hold inserts a copy and ripples later keys', () => {
  const p = rot([hk(0, 0), hk(1, 100), hk(2, 0)]);
  run('hold', [p], [[1]], 0, { frames: 6 });
  assert.strictEqual(p.keys.length, 4);
  near(p.keys[2].t, 1.2);
  near(p.keys[2].v[0], 100);
  near(p.keys[3].t, 2.2);
});

test('mirror around the playhead produces the mirrored curve', () => {
  const p = rot([hk(0, 0, { inf: 80 }), hk(1, 100, { inf: 10 })]);
  const ref = p.withKeys(p.keys);
  run('mirror', [p], [[0, 1]], 0, { axis: 'time' }, { time: 2 });
  near(p.keys[0].t, 3);
  near(p.keys[1].t, 4);
  [0.1, 0.33, 0.7].forEach((x) => near(p.value(4 - x, 0), ref.value(x, 0), 1e-6));
});

test('reverse keeps easing positions (values mode) or mirrors timing', () => {
  const p = rot([hk(0, 0, { inf: 80 }), hk(1, 100, { inf: 10 }), hk(3, 40)]);
  run('reverse', [p], null, 0, { mode: 'values' });
  assert.deepStrictEqual(p.keys.map((k) => k.v[0]), [40, 100, 0]);
  assert.deepStrictEqual(p.keys.map((k) => k.t), [0, 1, 3]);
  near(p.keys[0].oe[0].i, 80);
  const q = rot([hk(0, 0, { inf: 80 }), hk(1, 100, { inf: 10 })]);
  const ref = q.withKeys(q.keys);
  run('reverse', [q], null, 0, { mode: 'time' });
  [0.2, 0.5, 0.9].forEach((x) => near(q.value(x, 0), ref.value(1 - x, 0), 1e-6));
});

test('repeat cycles the curve', () => {
  const p = rot([hk(0, 0), hk(0.5, 100), hk(1, 0)]);
  run('repeat', [p], null, 0, { count: 2, mode: 'cycle' });
  assert.strictEqual(p.keys.length, 7);
  [0.1, 0.3, 0.77].forEach((x) => near(p.value(x + 1, 0), p.value(x, 0), 1e-6));
  const q = rot([hk(0, 0), hk(1, 10)]);
  run('repeat', [q], null, 0, { count: 2, mode: 'offset' });
  near(q.keys[2].v[0], 30 - 10);
});

test('perfect loop matches end to start and adds an expression op', () => {
  const p = rot([hk(0, 0, { s: 10 }), hk(1, 100), hk(2, 5, { s: -30 })]);
  const r = run('perfectLoop', [p], null, 0, { expression: 'cycle' });
  near(p.keys[2].v[0], 0);
  near(p.keys[0].oe[0].s, p.keys[2].ie[0].s);
  assert.deepStrictEqual(r.hostOps, [{ type: 'expression', id: p.id, text: 'loopOut("cycle")' }]);
});

test('range to loop uses the LCM of loop lengths', () => {
  const a = rot([hk(0, 0), hk(1, 1)]);
  const b = oneDProp([hk(0, 0), hk(1.5, 1)], { id: 'other' });
  const r = run('rangeToLoop', [a, b], null, 0, { target: 'workArea' });
  near(r.hostOps[0].duration, 3);
});

test('overshoots inserts anticipation and overshoot keys inside each pair', () => {
  const p = rot([hk(0, 0), hk(1, 100)]);
  run('overshoots', [p], null, 0, {});
  assert.strictEqual(p.keys.length, 4);
  near(p.keys[1].v[0], -10);
  near(p.keys[2].v[0], 115);
});

test('offset uses the anchor change against the buffer', () => {
  const p = rot([hk(0, 0), hk(1, 50), hk(2, 100)]);
  const buf = p.withKeys(p.keys);
  p.keys[1].v[0] = 60;
  run('offset', [p], [[0, 2]], 0, { source: 'anchor', scope: 'selected' }, { time: 1, buffer: () => buf });
  near(p.keys[0].v[0], 10);
  near(p.keys[2].v[0], 110);
});

test('offset finds the edited anchor without the playhead and offsets the whole curve', () => {
  const p = rot([hk(0, 0), hk(1, 50), hk(2, 100)]);
  const buf = p.withKeys(p.keys);
  p.keys[2].v[0] = 130;
  run('offset', [p], [[2]], 0, { source: 'anchor' }, { time: 9, buffer: () => buf });
  near(p.keys[0].v[0], 30);
  near(p.keys[1].v[0], 80);
  near(p.keys[2].v[0], 130);
});

test('ease clipboard pastes relative speeds', () => {
  const C = AT.EaseClipboard;
  const a = rot([hk(0, 0), hk(1, 100, { ie: [[200, 60]], oe: [[0, 30]] })]);
  const b = rot([hk(0, 50), hk(2, 30)]);
  const clip = C.copy({ handle: { prop: a, dim: 0, i: 1, side: 'in' } });
  C.paste(clip, { keys: [{ prop: b, dim: 0, idx: [1] }] }, { relative: true });
  // a: avg slope 100, speed 200 -> rel 2; b: avg slope -10 -> -20
  near(b.keys[1].ie[0].s, -20);
  near(b.keys[1].ie[0].i, 60);
});

test('buffer store dedupes and swaps', () => {
  const store = new AT.BufferStore(3);
  const p = rot([hk(0, 0), hk(1, 1)]);
  assert.ok(store.push(p, 'a'));
  assert.ok(!store.push(p, 'a'), 'identical snapshot skipped');
  p.keys[1].v[0] = 5;
  const keys = store.swap(p);
  near(keys[1].v[0], 1);
  near(store.get(p).keys[1].v[0], 5);
});
