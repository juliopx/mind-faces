// zoom.js <outDir> <case> <x> <y> <w> <h> <scale>: web | C | diff (x4) of a crop, magnified.
const fs = require('fs');
const src = fs.readFileSync(__dirname + '/compare.js', 'utf8');
const lib = {}; new Function('module', 'require', src.slice(0, src.indexOf('const [, , outDir')) + 'module.readPng=readPng;module.writePng=writePng;')(lib, require);
const [, , out, name, X, Y, W, H, Z] = process.argv;
const [x, y, w, h, z] = [X, Y, W, H, Z].map(Number);
const meta = JSON.parse(fs.readFileSync(`${out}/ref_noblur.html.json`, 'utf8'));
const i = meta.names.indexOf(name), S = meta.S;
const web = lib.readPng(`${out}/web_noblur.png`), c = lib.readPng(`${out}/c/${name}.png`);
const x0 = (i % meta.COLS) * S, y0 = Math.floor(i / meta.COLS) * S;
const W3 = w * z * 3 + 8, buf = Buffer.alloc(W3 * h * z * 3);
for (let py = 0; py < h * z; py++) for (let px = 0; px < w * z; px++) {
  const sx = x + Math.floor(px / z), sy = y + Math.floor(py / z);
  for (let k = 0; k < 3; k++) {
    const a = web.rgb[((y0 + sy) * web.w + x0 + sx) * 3 + k], b = c.rgb[(sy * S + sx) * 3 + k];
    buf[(py * W3 + px) * 3 + k] = a;
    buf[(py * W3 + w * z + 4 + px) * 3 + k] = b;
    buf[(py * W3 + 2 * w * z + 8 + px) * 3 + k] = Math.min(255, Math.abs(a - b) * 4);
  }
}
lib.writePng(`${out}/zoom_${name}.png`, W3, h * z, buf);
