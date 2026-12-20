// node contrast.mjs <fg> <bg>   colours: #rgb, #rrggbb, rgb(), rgba() (alpha composited over bg)
const parse = (s) => {
  s = s.trim();
  let m = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (m) { let h = m[1]; if (h.length === 3) h = [...h].map((c) => c + c).join(''); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(1); }
  m = s.match(/^rgba?\(([^)]+)\)$/i);
  if (m) { const p = m[1].split(',').map(Number); return [p[0], p[1], p[2], p[3] ?? 1]; }
  throw new Error('Unreadable colour: ' + s);
};
const over = (f, b) => f.slice(0, 3).map((c, i) => c * f[3] + b[i] * (1 - f[3]));
const lum = (rgb) => { const l = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]; };
export function ratio(fg, bg) { const b = parse(bg); const f = over(parse(fg), b); const [a, c] = [lum(f), lum(b)].sort((x, y) => y - x); return (a + 0.05) / (c + 0.05); }
if (process.argv[1] && process.argv[1].endsWith('contrast.mjs')) {
  const [fg, bg] = process.argv.slice(2);
  if (!fg || !bg) { console.error('usage: node contrast.mjs <fg> <bg>'); process.exit(1); }
  const r = ratio(fg, bg);
  console.log(`${r.toFixed(2)}:1  text AA ${r >= 4.5 ? 'pass' : 'FAIL'} · large/UI 3:1 ${r >= 3 ? 'pass' : 'FAIL'} · AAA ${r >= 7 ? 'pass' : 'fail'}`);
}
