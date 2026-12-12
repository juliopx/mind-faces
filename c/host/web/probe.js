const fs = require('fs');
const src = fs.readFileSync(__dirname + '/compare.js', 'utf8');
const lib = {}; new Function('module', 'require', src.slice(0, src.indexOf('const [, , outDir')) + 'module.readPng=readPng;')(lib, require);
const [, , out, name, ...pts] = process.argv;
const meta = JSON.parse(fs.readFileSync(`${out}/ref_noblur.html.json`, 'utf8'));
const i = meta.names.indexOf(name), S = meta.S;
const web = lib.readPng(`${out}/web_noblur.png`), c = lib.readPng(`${out}/c/${name}.png`);
const x0 = (i % meta.COLS) * S, y0 = Math.floor(i / meta.COLS) * S;
for (const spec of pts) {
  const [kind, a, b, n] = spec.split(',');   // row,y,x0,n | col,x,y0,n
  const line = [];
  for (let j = 0; j < Number(n); j++) {
    const x = kind === 'row' ? Number(b) + j : Number(a), y = kind === 'row' ? Number(a) : Number(b) + j;
    line.push(`${web.rgb[((y0 + y) * web.w + x0 + x) * 3]}/${c.rgb[(y * S + x) * 3]}`);
  }
  console.log(spec, line.join(' '));
}
