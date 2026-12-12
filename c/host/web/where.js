const fs = require('fs');
const src = fs.readFileSync(__dirname + '/compare.js', 'utf8');
const lib = {}; new Function('module', 'require', src.slice(0, src.indexOf('const [, , outDir')) + 'module.readPng=readPng;')(lib, require);
const [, , out, name, thr] = process.argv;
const meta = JSON.parse(fs.readFileSync(`${out}/ref_noblur.html.json`, 'utf8'));
const i = meta.names.indexOf(name), S = meta.S;
const web = lib.readPng(`${out}/web_noblur.png`), c = lib.readPng(`${out}/c/${name}.png`);
const x0 = (i % meta.COLS) * S, y0 = Math.floor(i / meta.COLS) * S;
const hits = [];
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  const a = [0, 1, 2].map((k) => web.rgb[((y0 + y) * web.w + x0 + x) * 3 + k]), b = [0, 1, 2].map((k) => c.rgb[(y * S + x) * 3 + k]);
  const d = Math.max(...a.map((v, k) => Math.abs(v - b[k])));
  if (d > Number(thr)) hits.push(`(${x},${y}) web ${a} c ${b}`);
}
console.log(hits.length); console.log(hits.slice(0, 40).join('\n'));
