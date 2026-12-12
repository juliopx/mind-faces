// Silhouette moments (coverage from luminance vs the flat cube colour is not needed: any non-black
// pixel's max channel / the cube's max channel, clipped): area, centroid, orientation.
const fs = require('fs');
const src = fs.readFileSync(__dirname + '/compare.js', 'utf8');
const lib = {}; new Function('module', 'require', src.slice(0, src.indexOf('const [, , outDir')) + 'module.readPng=readPng;')(lib, require);
const [, , out, ...names] = process.argv;
const meta = JSON.parse(fs.readFileSync(`${out}/ref_noblur.html.json`, 'utf8'));
const web = lib.readPng(`${out}/web_noblur.png`);
const S = meta.S;
function mom(get) {
  // coverage: a pixel is cube if non-black; edge pixels weighted by brightness relative to the
  // brightest of their 5x5 neighbourhood (works over features and shading).
  let m0 = 0, mx = 0, my = 0, mxx = 0, myy = 0, mxy = 0;
  for (let y = 2; y < S - 2; y++) for (let x = 2; x < S - 2; x++) {
    const v = get(x, y); if (!v) continue;
    let nb = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) nb = Math.max(nb, get(x + dx, y + dy));
    const w = Math.min(1, v / nb), cx = x + 0.5, cy = y + 0.5;
    m0 += w; mx += w * cx; my += w * cy; mxx += w * cx * cx; myy += w * cy * cy; mxy += w * cx * cy;
  }
  const X = mx / m0, Y = my / m0, a = mxx / m0 - X * X, b = myy / m0 - Y * Y, c = mxy / m0 - X * Y;
  return { area: m0, X, Y, theta: 0.5 * Math.atan2(2 * c, a - b) * 180 / Math.PI };
}
for (const name of names) {
  const i = meta.names.indexOf(name);
  const x0 = (i % meta.COLS) * S, y0 = Math.floor(i / meta.COLS) * S;
  const c = lib.readPng(`${out}/c/${name}.png`);
  const lum = (img, w, ox, oy) => (x, y) => { const o = ((oy + y) * w + ox + x) * 3; return Math.max(img.rgb[o], img.rgb[o + 1], img.rgb[o + 2]); };
  const a = mom(lum(web, web.w, x0, y0)), b = mom(lum(c, S, 0, 0));
  console.log(name.padEnd(20), `area ${a.area.toFixed(1)} / ${b.area.toFixed(1)}  dX ${(a.X - b.X).toFixed(3)} dY ${(a.Y - b.Y).toFixed(3)}  theta ${a.theta.toFixed(3)} / ${b.theta.toFixed(3)}`);
}
