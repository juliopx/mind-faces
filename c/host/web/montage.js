// montage.js <outDir> <regex> <file> [cols]: web | C crops of the face area per case, in a grid.
const fs = require('fs');
const src = fs.readFileSync(__dirname + '/compare.js', 'utf8');
const lib = {}; new Function('module', 'require', src.slice(0, src.indexOf('const [, , outDir')) + 'module.readPng=readPng;module.writePng=writePng;')(lib, require);
const [, , out, re, file, colsArg] = process.argv;
const meta = JSON.parse(fs.readFileSync(`${out}/ref_noblur.html.json`, 'utf8'));
const web = lib.readPng(`${out}/web_noblur.png`), S = meta.S;
const [from, to] = (process.argv[6] || "0:999").split(":").map(Number); const names = meta.names.filter((n) => n.match(re)).slice(from, to);
const cx = 70, cy = 85, cw = 206, ch = 110, cols = Number(colsArg || 4), tw = cw * 2 + 6, th = ch + 4;
const rows = Math.ceil(names.length / cols), W = cols * (tw + 10), H = rows * th, buf = Buffer.alloc(W * H * 3, 40);
names.forEach((name, n) => {
  const i = meta.names.indexOf(name), c = lib.readPng(`${out}/c/${name}.png`);
  const x0 = (i % meta.COLS) * S, y0 = Math.floor(i / meta.COLS) * S, ox = (n % cols) * (tw + 10), oy = Math.floor(n / cols) * th;
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) for (let k = 0; k < 3; k++) {
    buf[((oy + y) * W + ox + x) * 3 + k] = web.rgb[((y0 + cy + y) * web.w + x0 + cx + x) * 3 + k];
    buf[((oy + y) * W + ox + cw + 6 + x) * 3 + k] = c.rgb[((cy + y) * S + cx + x) * 3 + k];
  }
});
lib.writePng(`${out}/${file}`, W, H, buf);
console.log(names.length, W, H);
