// Compares the web reference cells with the C renders: per case a side-by-side PNG
// [web (blur stripped) | C | |diff| x4 | web as shipped (with blur)] and metrics. Node built-ins only.
const fs = require('fs');
const zlib = require('zlib');

function readPng(file) {
  const b = fs.readFileSync(file);
  let o = 8, w = 0, h = 0, ct = 0, idat = [];
  while (o < b.length) {
    const len = b.readUInt32BE(o), type = b.toString('ascii', o + 4, o + 8), data = b.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); ct = data[9]; if (data[8] !== 8 || data[12]) throw new Error('unsupported png'); }
    if (type === 'IDAT') idat.push(data);
    o += 12 + len;
  }
  const bpp = ct === 6 ? 4 : ct === 2 ? 3 : (() => { throw new Error('colour type ' + ct); })();
  const raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp, out = Buffer.alloc(w * h * 3), prev = Buffer.alloc(stride), cur = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0, up = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      let v = line[i];
      if (f === 1) v += a; else if (f === 2) v += up; else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) { const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c; }
      cur[i] = v & 255;
    }
    for (let x = 0; x < w; x++) for (let k = 0; k < 3; k++) out[(y * w + x) * 3 + k] = cur[x * bpp + k];
    cur.copy(prev);
  }
  return { w, h, rgb: out };
}

function writePng(file, w, h, rgb) {
  const raw = Buffer.alloc(h * (w * 3 + 1));
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); }
  const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c; });
  const crc = (buf) => { let c = -1; for (const x of buf) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

const [, , outDir, only] = process.argv;
const meta = JSON.parse(fs.readFileSync(`${outDir}/ref_noblur.html.json`, 'utf8'));
const web = readPng(`${outDir}/web_noblur.png`), webBlur = readPng(`${outDir}/web_blur.png`);
const S = meta.S;
fs.mkdirSync(`${outDir}/cmp`, { recursive: true });
const rows = [];
meta.names.forEach((name, i) => {
  if (only && !name.match(only)) return;
  const c = readPng(`${outDir}/c/${name}.png`);
  const x0 = (i % meta.COLS) * S, y0 = Math.floor(i / meta.COLS) * S;
  const sheet = Buffer.alloc(S * 4 * S * 3);
  let sum = 0, sumCube = 0, nCube = 0, over8 = 0, over24 = 0, max = 0;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let dmax = 0, any = false;
    for (let k = 0; k < 3; k++) {
      const a = web.rgb[((y0 + y) * web.w + x0 + x) * 3 + k], b = c.rgb[(y * S + x) * 3 + k], bl = webBlur.rgb[((y0 + y) * web.w + x0 + x) * 3 + k];
      const d = Math.abs(a - b);
      sum += d; if (a || b) any = true;
      dmax = Math.max(dmax, d);
      sheet[(y * 4 * S + x) * 3 + k] = a;
      sheet[(y * 4 * S + S + x) * 3 + k] = b;
      sheet[(y * 4 * S + 2 * S + x) * 3 + k] = Math.min(255, d * 4);
      sheet[(y * 4 * S + 3 * S + x) * 3 + k] = bl;
    }
    if (any) { nCube++; sumCube += dmax; }
    if (dmax > 8) over8++;
    if (dmax > 24) over24++;
    max = Math.max(max, dmax);
  }
  writePng(`${outDir}/cmp/${name}.png`, 4 * S, S, sheet);
  rows.push({ name, mad: sum / (S * S * 3), madCube: sumCube / Math.max(1, nCube), over8: over8, over24: over24, max });
});
console.log('case'.padEnd(26), 'MAD(all)', 'MAD(cube)', 'px>8', 'px>24', 'max');
for (const r of rows) console.log(r.name.padEnd(26), r.mad.toFixed(3).padStart(8), r.madCube.toFixed(3).padStart(9), String(r.over8).padStart(5), String(r.over24).padStart(5), String(r.max).padStart(4));
const avg = (k) => rows.reduce((s, r) => s + r[k], 0) / rows.length;
console.log('MEAN'.padEnd(26), avg('mad').toFixed(3).padStart(8), avg('madCube').toFixed(3).padStart(9), avg('over8').toFixed(1).padStart(5), avg('over24').toFixed(1).padStart(5));
fs.writeFileSync(`${outDir}/cmp/metrics.json`, JSON.stringify(rows, null, 1));
