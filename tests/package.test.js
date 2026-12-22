'use strict';
// Checks the folder that gets signed for a release (scripts/package.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { stage, list } = require('../scripts/package');
const { ROOT } = require('./helpers');

test('the release copy holds the extension once, without .debug or leftovers', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'midcurve-package-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const out = path.join(tmp, 'midcurve');

  // What went wrong in v0.9.0: a second copy was already sitting inside the staging folder.
  fs.cpSync(ROOT, path.join(out, 'extension'), { recursive: true });
  const files = stage(out);

  assert.deepStrictEqual(files, list(ROOT).filter((f) => !/(^|\/)(\.|thumbs\.db$|desktop\.ini$)/i.test(f)));
  assert.ok(files.includes('CSXS/manifest.xml') && files.includes('index.html'));
  assert.strictEqual(files.filter((f) => f.endsWith('manifest.xml')).length, 1);
  assert.ok(!files.some((f) => f.endsWith('.debug')));
  for (const f of files) assert.ok(fs.readFileSync(path.join(out, f)).equals(fs.readFileSync(path.join(ROOT, f))), f);
});
