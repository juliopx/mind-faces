import { deflateSync, inflateSync } from 'node:zlib';

/*
 * A small PNG codec for the golden images (tools/goldens.ts): 8-bit RGB only, not interlaced. It reads
 * the C harness's uncompressed frames (c/host/png.c) and writes the committed goldens compressed, so
 * they stay small. Node's zlib does the deflate; the CRC is written but not checked on read.
 */

export interface RgbImage {
  readonly width: number;
  readonly height: number;
  /** Row by row, 3 bytes (R, G, B) per pixel. */
  readonly data: Uint8Array;
}

const SIGNATURE = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const BYTES_PER_PIXEL = 3;
const COLOUR_TYPE_RGB = 2;
const BIT_DEPTH = 8;

/** The row filters: none, sub, up, average, Paeth. */
export const PNG_FILTERS = [0, 1, 2, 3, 4] as const;
export type PngFilter = typeof PNG_FILTERS[number];

export interface EncodeOptions {
  /** One filter for every row; by default each row takes the one with the smallest sum of bytes (as
   *  signed values), the usual heuristic. */
  readonly filter?: PngFilter;
}

function paeth(left: number, up: number, upLeft: number): number {
  const estimate = left + up - upLeft;
  const toLeft = Math.abs(estimate - left), toUp = Math.abs(estimate - up), toUpLeft = Math.abs(estimate - upLeft);
  if (toLeft <= toUp && toLeft <= toUpLeft) return left;
  return toUp <= toUpLeft ? up : upLeft;
}

/** The predictor of byte `i` of a row, from the row so far (`row`) and the row above (`above`). */
function predict(filter: PngFilter, row: Uint8Array, above: Uint8Array, i: number): number {
  const left = i >= BYTES_PER_PIXEL ? row[i - BYTES_PER_PIXEL]! : 0;
  const up = above[i]!;
  const upLeft = i >= BYTES_PER_PIXEL ? above[i - BYTES_PER_PIXEL]! : 0;
  switch (filter) {
    case 0: return 0;
    case 1: return left;
    case 2: return up;
    case 3: return (left + up) >> 1;
    case 4: return paeth(left, up, upLeft);
  }
}

function filterRow(filter: PngFilter, row: Uint8Array, above: Uint8Array): Uint8Array {
  const out = new Uint8Array(row.length + 1);
  out[0] = filter;
  for (let i = 0; i < row.length; i++) out[i + 1] = (row[i]! - predict(filter, row, above, i)) & 0xff;
  return out;
}

function rowCost(filtered: Uint8Array): number {
  let sum = 0;
  for (let i = 1; i < filtered.length; i++) sum += filtered[i]! < 128 ? filtered[i]! : 256 - filtered[i]!;
  return sum;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** The image as a compressed PNG (deflate level 9). */
export function encodePng(image: RgbImage, options: EncodeOptions = {}): Uint8Array {
  const stride = image.width * BYTES_PER_PIXEL;
  const rows: Uint8Array[] = [];
  let above: Uint8Array = new Uint8Array(stride);
  for (let y = 0; y < image.height; y++) {
    const row = image.data.subarray(y * stride, (y + 1) * stride);
    const candidates = options.filter === undefined ? PNG_FILTERS : [options.filter];
    let best = filterRow(candidates[0]!, row, above);
    for (const filter of candidates.slice(1)) {
      const filtered = filterRow(filter, row, above);
      if (rowCost(filtered) < rowCost(best)) best = filtered;
    }
    rows.push(best);
    above = row;
  }
  const raw = new Uint8Array(rows.reduce((sum, row) => sum + row.length, 0));
  rows.reduce((offset, row) => { raw.set(row, offset); return offset + row.length; }, 0);
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, image.width);
  view.setUint32(4, image.height);
  header.set([BIT_DEPTH, COLOUR_TYPE_RGB, 0, 0, 0], 8);
  const parts = [SIGNATURE, chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  parts.reduce((offset, part) => { out.set(part, offset); return offset + part.length; }, 0);
  return out;
}

/** An 8-bit RGB, non-interlaced PNG's pixels. Throws on anything else. */
export function decodePng(bytes: Uint8Array): RgbImage {
  if (bytes.length < SIGNATURE.length || SIGNATURE.some((byte, i) => bytes[i] !== byte)) throw new Error('not a PNG');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let width = 0, height = 0;
  const idat: Uint8Array[] = [];
  for (let at = SIGNATURE.length; at + 8 <= bytes.length;) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const data = bytes.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
      if (data[8] !== BIT_DEPTH || data[9] !== COLOUR_TYPE_RGB) throw new Error('PNG: only 8-bit RGB is read');
      if (data[12] !== 0) throw new Error('PNG: interlaced images are not read');
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    at += 12 + length;
  }
  const compressed = new Uint8Array(idat.reduce((sum, part) => sum + part.length, 0));
  idat.reduce((offset, part) => { compressed.set(part, offset); return offset + part.length; }, 0);
  const raw = inflateSync(compressed);
  const stride = width * BYTES_PER_PIXEL;
  if (raw.length !== (stride + 1) * height) throw new Error(`PNG: ${raw.length} bytes of pixels for ${width} x ${height}`);
  const data = new Uint8Array(stride * height);
  let above: Uint8Array = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    if (!(PNG_FILTERS as readonly number[]).includes(filter)) throw new Error(`PNG: unknown row filter ${filter}`);
    const row = data.subarray(y * stride, (y + 1) * stride);
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) row[i] = (line[i]! + predict(filter as PngFilter, row, above, i)) & 0xff;
    above = row;
  }
  return { width, height, data };
}
