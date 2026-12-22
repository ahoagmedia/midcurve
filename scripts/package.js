'use strict';
// Stages a clean copy of extension/ in dist/midcurve, ready to sign with ZXPSignCmd.
// The folder is rebuilt every time, so nothing from an earlier copy can end up in the .zxp.
const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..');
const SRC = path.join(REPO, 'extension');
const OUT = path.join(REPO, 'dist', 'midcurve');

// Dotfiles (.debug, .DS_Store) and Windows folder files are for development only.
const skip = (name) => name.startsWith('.') || /^(thumbs\.db|desktop\.ini)$/i.test(name);

function stage(out = OUT, src = SRC) {
  fs.rmSync(out, { recursive: true, force: true });
  fs.cpSync(src, out, { recursive: true, filter: (f) => f === src || !skip(path.basename(f)) });
  return list(out);
}

function list(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory()
    ? list(path.join(dir, e.name)).map((f) => e.name + '/' + f)
    : [e.name])).sort();
}

if (require.main === module) {
  const files = stage();
  console.log(files.join('\n'));
  console.log(`\n${files.length} files staged in ${path.relative(process.cwd(), OUT) || '.'}. Sign that folder with ZXPSignCmd.`);
}

module.exports = { stage, list };
