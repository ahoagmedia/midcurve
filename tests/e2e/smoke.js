'use strict';
// End-to-end smoke test: serves the extension, opens it in Chromium (demo mode with the AE mock),
// exercises the main interactions and fails on any page error.
const path = require('path');
const http = require('http');
const fs = require('fs');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }

const ROOT = path.join(__dirname, '..', '..', 'extension');
const SHOTS = path.join(__dirname, '..', 'screenshots');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.jsx': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };

function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      // Full Chrome asks for this on its own. A 404 would count as a page error, and the panel has no favicon.
      if (req.url === '/favicon.ico') { res.writeHead(204); res.end(); return; }
      const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/^\/$/, '/index.html'));
      fs.readFile(f, (err, data) => {
        if (err) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
        res.end(data);
      });
    });
    srv.listen(0, () => resolve(srv));
  });
}

(async () => {
  const srv = await serve();
  const url = `http://127.0.0.1:${srv.address().port}/index.html`;
  const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const page = await browser.newPage({ viewport: { width: 1280, height: 640 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message + '\n' + e.stack));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(url);
  await page.waitForFunction(() => window.midcurve && window.midcurve.props.length > 0, null, { timeout: 8000 });
  await page.waitForTimeout(300);
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, n + '.png') });
  await shot('01-initial');
  const state = () => page.evaluate(() => {
    const a = window.midcurve;
    return { props: a.props.map((p) => p.name + ':' + p.keys.length), sel: a.sel.keyCount(), undo: window.app._undoDepth(), mode: a.settings.mode };
  });
  console.log('initial', await state());

  const box = await page.locator('#graph').boundingBox();
  // Select all and frame.
  await page.locator('#graph').click({ position: { x: 5, y: box.height - 5 } });
  await page.keyboard.press('a');
  await page.keyboard.press('f');
  await page.waitForTimeout(100);
  await shot('02-select-all');

  // Drag a key (pick the Rotation key nearest the middle).
  const keyPos = await page.evaluate(() => {
    const a = window.midcurve;
    const k = a.renderer.hit.keys.find((h) => h.ch.prop.name === 'Rotation' && h.i === 1);
    return k ? { x: k.x, y: k.y } : null;
  });
  await page.keyboard.press('Alt+a');
  if (keyPos) {
    await page.mouse.move(box.x + keyPos.x, box.y + keyPos.y);
    await page.mouse.down();
    await page.mouse.move(box.x + keyPos.x + 40, box.y + keyPos.y - 30, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(200);
  }
  console.log('after key drag', await state());
  await shot('03-key-drag');

  // Handle drag on the selected key.
  const hp = await page.evaluate(() => {
    const h = window.midcurve.renderer.hit.handles.find((x) => x.side === 'out');
    return h ? { x: h.x, y: h.y } : null;
  });
  if (hp) {
    await page.mouse.move(box.x + hp.x, box.y + hp.y);
    await page.mouse.down();
    await page.mouse.move(box.x + hp.x + 20, box.y + hp.y + 25, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(150);
  }

  // Tween slider drag.
  const tween = page.locator('.tslider[data-tool="tween"] .tslider-track');
  const tb = await tween.boundingBox();
  await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2);
  await page.mouse.down();
  await page.mouse.move(tb.x + tb.width * 0.8, tb.y + tb.height / 2, { steps: 6 });
  await shot('04-tween-dragging');
  await page.mouse.up();
  await page.waitForTimeout(150);
  console.log('after tween', await state());

  // Middle-drag step ladder: opens on the Tween slider, steps change with height, closes on release.
  const ty = tb.y + tb.height / 2;
  await page.mouse.move(tb.x + tb.width / 2, ty);
  await page.mouse.down({ button: 'middle' });
  const lad = await page.evaluate(() => {
    const l = document.querySelector('.tladder');
    return l && { rows: l.querySelectorAll('.tladder-row').length, on: l.querySelector('.tladder-row.on .tladder-step').textContent };
  });
  if (!lad || lad.rows !== 3 || lad.on !== '1%') throw new Error('step ladder did not open on the 1% row: ' + JSON.stringify(lad));
  await page.mouse.move(tb.x + tb.width / 2 + 30, ty, { steps: 5 });
  const fine = await page.evaluate(() => window.midcurve.hud);
  if (!/Tween\s+\+5%/.test(fine)) throw new Error('1% ladder step did not give +5%: ' + fine);
  await page.mouse.move(tb.x + tb.width / 2 + 30, ty - 22, { steps: 3 });
  await page.mouse.move(tb.x + tb.width / 2 + 42, ty - 22, { steps: 3 });
  const coarse = await page.evaluate(() => window.midcurve.hud);
  if (!/Tween\s+\+25%/.test(coarse) || !/Step 10%/.test(coarse)) throw new Error('10% ladder step wrong: ' + coarse);
  await shot('04b-tween-ladder');
  await page.mouse.up({ button: 'middle' });
  await page.waitForTimeout(150);
  if (await page.locator('.tladder').count()) throw new Error('step ladder still open after release');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  console.log('after ladder undo', await state());

  // Keyboard slider: arrows preview in 1% steps, Esc cancels with no undo step, Enter applies one.
  const kbBefore = await state();
  await page.focus('.tslider[data-tool="tween"] .tslider-track');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  const kbv = await page.evaluate(() => ({ hud: window.midcurve.hud, now: document.querySelector('.tslider[data-tool="tween"] .tslider-track').getAttribute('aria-valuenow') }));
  if (!/Tween\s+\+3%/.test(kbv.hud) || kbv.now !== '3') throw new Error('keyboard slider did not step 1%: ' + JSON.stringify(kbv));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  if ((await state()).undo !== kbBefore.undo) throw new Error('Esc on keyboard slider left an undo step');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  if ((await state()).undo !== kbBefore.undo + 1) throw new Error('Enter on keyboard slider did not commit');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  console.log('keyboard slider ok', await state());

  // Menus from the keyboard: T opens the interpolation menu with focus on its first item,
  // arrows move, Esc closes and hands focus back.
  await page.focus('#graph');
  await page.keyboard.press('t');
  await page.waitForTimeout(100);
  await page.keyboard.press('ArrowDown');
  const mfocus = await page.evaluate(() => {
    const a = document.activeElement;
    return { role: a.getAttribute('role'), label: a.querySelector('.menu-label') && a.querySelector('.menu-label').textContent };
  });
  if (!/^menuitem/.test(mfocus.role || '')) throw new Error('menu item not focused after T + ArrowDown: ' + JSON.stringify(mfocus));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  const menuAfter = await page.evaluate(() => ({ open: document.querySelectorAll('.menu').length, focus: document.activeElement.id }));
  if (menuAfter.open || menuAfter.focus !== 'graph') throw new Error('Esc did not close the menu and return focus: ' + JSON.stringify(menuAfter));
  console.log('keyboard menu ok', mfocus.label);

  // Display menu: colour-blind palette, light theme and 130% size apply and are undone cleanly.
  await page.click('#btn-display');
  await page.locator('.menu-item', { hasText: 'Colour-blind safe' }).click();
  await page.click('#btn-display');
  await page.locator('.menu-item', { hasText: '130%' }).click();
  await page.click('#btn-display');
  await page.locator('.menu-item', { hasText: /^.?Light$/ }).click();
  await page.waitForTimeout(200);
  const disp = await page.evaluate(() => ({
    s: document.documentElement.style.getPropertyValue('--s'),
    light: document.documentElement.classList.contains('theme-light'),
    x: window.midcurve.channels[0].color,
  }));
  if (disp.s !== '1.3' || !disp.light || disp.x === '#f2545b') throw new Error('display settings not applied: ' + JSON.stringify(disp));
  await shot('05-display-light-cvd-130');
  await page.evaluate(() => {
    const a = window.midcurve;
    a.setDisplay('colorMode', 'auto');
    a.setDisplay('palette', 'standard');
    a.setDisplay('uiScale', 1);
  });
  console.log('display menu ok', disp);

  // Reduce/resample slider on everything (nothing selected).
  await page.keyboard.press('Alt+a');
  const rs = page.locator('.tslider[data-tool="reduce"] .tslider-track');
  const rb = await rs.boundingBox();
  await page.mouse.move(rb.x + rb.width / 2, rb.y + rb.height / 2);
  await page.mouse.down();
  await page.mouse.move(rb.x + rb.width * 0.7, rb.y + rb.height / 2, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  console.log('after resample', await state());
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  console.log('after undo', await state());

  // Commands from the drawer.
  await page.click('#drawer .tabs button[data-tab="tools"]');
  for (const name of ['Overshoots', 'Perfect Loop', 'Reverse', 'Align', 'Distribute', 'Repeat', 'Hold', 'Mirror', 'Divide', 'Fade', 'Flatten Holds', 'Range to Loop', 'Noise Modifier']) {
    await page.keyboard.press('Alt+a');
    await page.locator('.tool-run', { hasText: new RegExp('^' + name + '$') }).click();
    await page.waitForTimeout(120);
    console.log('cmd', name, JSON.stringify(await state()));
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(150);
  }
  await page.click('.tool-card:has(.tool-run:text-is("Overshoots")) .tool-more');
  await shot('05-tools-tab');

  // Speed graph.
  await page.locator('#graph').click({ position: { x: 5, y: box.height - 5 } });
  await page.keyboard.press('Tab');
  await page.waitForTimeout(150);
  await page.keyboard.press('a');
  await shot('06-speed');
  await page.keyboard.press('Tab');

  // Lattice around the Ball rotation keys.
  await page.evaluate(() => {
    const a = window.midcurve;
    a.sel.clear();
    const ch = a.channels.find((c) => c.prop.name === 'Rotation' && c.prop.layerName === 'Ball');
    ch.prop.keys.forEach((k) => a.sel.addKey(ch.id, k.uid));
    a.onSelectionChanged();
    a.frameSelected();
  });
  await page.keyboard.press('l');
  await page.waitForTimeout(100);
  const lp = await page.evaluate(() => {
    const a = window.midcurve;
    const L = a.lattice;
    if (!L.active) return null;
    const p = L.ctrl[1][2];
    return { x: a.view.x(p.x), y: a.view.y(p.y) };
  });
  if (lp) {
    await page.mouse.move(box.x + lp.x, box.y + lp.y);
    await page.mouse.down();
    await page.mouse.move(box.x + lp.x + 30, box.y + lp.y - 40, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(150);
  }
  await shot('07-lattice');
  await page.keyboard.press('l');

  // Modal grab with typed value.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.press('g');
  await page.keyboard.press('x');
  await page.keyboard.type('5');
  await shot('08-modal-grab');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);

  // Normalize + context menu + navigation.
  await page.click('#tog-normalize');
  await page.mouse.wheel(0, -300);
  await page.mouse.move(box.x + 300, box.y + 200);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(box.x + 360, box.y + 230, { steps: 3 });
  await page.mouse.up({ button: 'middle' });
  await page.keyboard.press('Home');
  await page.mouse.click(box.x + 400, box.y + 200, { button: 'right' });
  await shot('09-normalized-menu');
  await page.keyboard.press('Escape');

  // Ctrl+click on a curve inserts a key.
  const before = await page.evaluate(() => window.midcurve.props.reduce((n, p) => n + p.keys.length, 0));
  const cp = await page.evaluate(() => {
    const a = window.midcurve;
    const ch = a.visibleChannels().find((c) => c.prop.name === 'Opacity');
    const t = 1.7;
    return { x: a.view.x(t), y: a.chanScreenY(ch, ch.prop.value(t, 0)) };
  });
  await page.keyboard.down('Control');
  await page.mouse.click(box.x + cp.x, box.y + cp.y);
  await page.keyboard.up('Control');
  await page.waitForTimeout(200);
  const after = await page.evaluate(() => window.midcurve.props.reduce((n, p) => n + p.keys.length, 0));
  console.log('ctrl-click insert', before, '->', after);

  await page.click('#btn-help');
  await shot('10-help');
  await page.keyboard.press('Escape');

  // --- Linked X/Y tangents on Scale: dragging X's handle moves Y's ease too.
  await page.click('#tog-normalize'); // back to raw values
  const link = await page.evaluate(() => {
    const a = window.midcurve;
    a.sel.clear();
    const ch = a.channels.find((c) => c.prop.name === 'Scale' && c.dim === 0);
    a.sel.addKey(ch.id, ch.prop.keys[2].uid);
    a.sel.active = { chanId: ch.id, uid: ch.prop.keys[2].uid };
    a.onSelectionChanged();
    a.frameSelected();
    return { on: a.settings.linkDims };
  });
  await page.waitForTimeout(100);
  const sh = await page.evaluate(() => {
    const h = window.midcurve.renderer.hit.handles.find((x) => x.ch.prop.name === 'Scale' && x.side === 'out');
    return h && { x: h.x, y: h.y };
  });
  await page.mouse.move(box.x + sh.x, box.y + sh.y);
  await page.mouse.down();
  await page.mouse.move(box.x + sh.x + 25, box.y + sh.y - 40, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(250);
  const scale = await page.evaluate(() => {
    const p = window.midcurve.props.find((x) => x.name === 'Scale');
    const k = p.keys[2];
    return { x: k.oe[0], y: k.oe[1], dx: p.keys[3].v[0] - k.v[0], dy: p.keys[3].v[1] - k.v[1] };
  });
  console.log('linked scale', JSON.stringify(link), JSON.stringify(scale));
  if (Math.abs(scale.x.i - scale.y.i) > 1e-6) throw new Error('linked influence mismatch');
  if (Math.abs(scale.y.s - scale.x.s * (scale.dy / scale.dx)) > 1e-6) throw new Error('linked speed not proportional');

  // --- Tween away from the selected key: a key is inserted at the playhead and tweened.
  const tw = await page.evaluate(() => {
    const a = window.midcurve;
    a.sel.clear();
    const ch = a.channels.find((c) => c.prop.name === 'Rotation' && c.prop.layerName === 'Square');
    a.sel.addKey(ch.id, ch.prop.keys[0].uid);
    a.onSelectionChanged();
    window.app.project.activeItem.time = 20 / 30;
    a.comp.time = 20 / 30;
    return { keys: ch.prop.keys.length };
  });
  const tr = await page.locator('.tslider[data-tool="tween"] .tslider-track').boundingBox();
  const cx = tr.x + tr.width / 2;
  const cy = tr.y + tr.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx - tr.width * 0.25, cy, { steps: 4 });
  const mid = await page.evaluate(() => {
    const p = window.midcurve.props.find((x) => x.name === 'Rotation' && x.layerName === 'Square');
    const k = p.keys.find((q) => Math.abs(q.t - 20 / 30) < 1e-6);
    return k && { v: k.v[0], ie: k.ie[0].s, oe: k.oe[0].s };
  });
  // Alt pressed without moving: tangents aim at the neighbours. Released: original tangents back.
  await page.keyboard.down('Alt');
  await page.waitForTimeout(50);
  const withAlt = await page.evaluate(() => {
    const p = window.midcurve.props.find((x) => x.name === 'Rotation' && x.layerName === 'Square');
    const i = p.keys.findIndex((q) => Math.abs(q.t - 20 / 30) < 1e-6);
    const k = p.keys[i];
    return { ie: k.ie[0].s, oe: k.oe[0].s, aimIn: (k.v[0] - p.keys[i - 1].v[0]) / (k.t - p.keys[i - 1].t), aimOut: (p.keys[i + 1].v[0] - k.v[0]) / (p.keys[i + 1].t - k.t) };
  });
  await shot('12-tween-alt');
  await page.keyboard.up('Alt');
  await page.waitForTimeout(50);
  const released = await page.evaluate(() => {
    const p = window.midcurve.props.find((x) => x.name === 'Rotation' && x.layerName === 'Square');
    const k = p.keys.find((q) => Math.abs(q.t - 20 / 30) < 1e-6);
    return { ie: k.ie[0].s, oe: k.oe[0].s };
  });
  await page.mouse.up();
  await page.waitForTimeout(250);
  const after2 = await page.evaluate(() => {
    const a = window.midcurve;
    const p = a.props.find((x) => x.name === 'Rotation' && x.layerName === 'Square');
    const k = p.keys.find((q) => Math.abs(q.t - 20 / 30) < 1e-6);
    return { keys: p.keys.length, selected: !!k && a.sel.hasKey(p.id + '#0', k.uid) };
  });
  console.log('tween insert', JSON.stringify({ tw, mid, withAlt, released, after2 }));
  if (!mid) throw new Error('tween did not insert a key at the playhead');
  if (Math.abs(withAlt.ie - withAlt.aimIn) > 1e-6 || Math.abs(withAlt.oe - withAlt.aimOut) > 1e-6) throw new Error('Alt did not aim tangents');
  if (Math.abs(released.ie - mid.ie) > 1e-6 || Math.abs(released.oe - mid.oe) > 1e-6) throw new Error('releasing Alt did not revert');
  if (after2.keys !== tw.keys + 1 || !after2.selected) throw new Error('inserted key not committed/selected');

  // --- Multi-property key drag keeps every property loaded and selected (AE selection quirk on).
  await page.evaluate(() => (window.AEMock.quirks.rebuildSelects = true));
  const multi = await page.evaluate(() => {
    const a = window.midcurve;
    a.sel.clear();
    const r = a.channels.find((c) => c.prop.name === 'Rotation' && c.prop.layerName === 'Ball');
    const o = a.channels.find((c) => c.prop.name === 'Opacity');
    // Keys whose outgoing segments actually move, so unison speed scaling is meaningful.
    const moving = (p) => p.keys.findIndex((k, i) => i < p.keys.length - 1 && Math.abs(p.avgSpeed(i, 0)) > 1);
    a.sel.addKey(r.id, r.prop.keys[moving(r.prop)].uid);
    a.sel.addKey(o.id, o.prop.keys[moving(o.prop)].uid);
    a.onSelectionChanged();
    a.frameSelected();
    return { props: a.props.length, sel: a.sel.keyCount() };
  });
  await page.waitForTimeout(100);
  const mk = await page.evaluate(() => {
    const h = window.midcurve.renderer.hit.keys.find((k) => window.midcurve.sel.hasKey(k.ch.id, k.uid));
    return { x: h.x, y: h.y };
  });
  await page.mouse.move(box.x + mk.x, box.y + mk.y);
  await page.mouse.down();
  await page.mouse.move(box.x + mk.x + 30, box.y + mk.y, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(1500); // let several polls run
  const multiAfter = await page.evaluate(() => ({ props: window.midcurve.props.length, sel: window.midcurve.sel.keyCount() }));
  console.log('multi-prop drag', JSON.stringify(multi), '->', JSON.stringify(multiAfter));
  if (multiAfter.props !== multi.props || multiAfter.sel !== multi.sel) throw new Error('multi-property drag lost properties or selection');
  await page.evaluate(() => (window.AEMock.quirks.rebuildSelects = false));

  // --- Unison tangents: dragging one handle reshapes the other selected keys' handles too.
  const hs = await page.evaluate(() => {
    const a = window.midcurve;
    const h = a.renderer.hit.handles.find((x) => x.ch.prop.name === 'Rotation' && x.side === 'out');
    return h && { x: h.x, y: h.y };
  });
  await page.mouse.move(box.x + hs.x, box.y + hs.y);
  await page.mouse.down();
  await page.mouse.move(box.x + hs.x + 20, box.y + hs.y - 30, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(250);
  const uni = await page.evaluate(() => {
    const a = window.midcurve;
    const r = a.props.find((p) => p.name === 'Rotation' && p.layerName === 'Ball');
    const o = a.props.find((p) => p.name === 'Opacity');
    const pick = (p) => {
      const i = p.keys.findIndex((k) => a.sel.hasKey(p.id + '#0', k.uid));
      return { e: p.keys[i].oe[0], avg: p.avgSpeed(i, 0) };
    };
    return { r: pick(r), o: pick(o) };
  });
  console.log('unison', JSON.stringify(uni));
  if (Math.abs(uni.r.e.i - uni.o.e.i) > 1e-6) throw new Error('unison influence differs');
  if (!(Math.abs(uni.o.avg) > 1) || Math.abs(uni.r.e.s / uni.r.avg - uni.o.e.s / uni.o.avg) > 1e-6) throw new Error('unison speed not proportional');

  // Narrow panel layout.
  await page.setViewportSize({ width: 560, height: 420 });
  await page.waitForTimeout(200);
  await shot('11-narrow');

  await browser.close();
  srv.close();
  if (errors.length) {
    console.error('ERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('OK');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
