import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { PNG_FILTERS, decodePng, encodePng, type RgbImage } from '../tools/png.js';
import { compareImages, diffImage, parseLayout, type CompareOptions } from '../tools/goldenCompare.js';

/*
 * The golden images' tools (ts/tools/goldens.ts): the PNG codec that reads the C harness's frames and
 * writes the compressed goldens, and the comparison that tells a real change from a machine's rounding.
 */

/** A deterministic image: every channel a different byte, so a misplaced pixel shows. */
function pattern(width: number, height: number): RgbImage {
  const data = new Uint8Array(width * height * 3);
  for (let i = 0; i < data.length; i++) data[i] = (i * 37 + (i >> 5) * 11) & 0xff;
  return { width, height, data };
}

function blank(width: number, height: number, value = 0): RgbImage {
  return { width, height, data: new Uint8Array(width * height * 3).fill(value) };
}

/** A PNG as the C harness writes it (c/host/png.c): filter 0 on every row, stored deflate blocks. */
function storedPng(image: RgbImage): Uint8Array {
  const stride = image.width * 3;
  const raw = new Uint8Array((stride + 1) * image.height);
  for (let y = 0; y < image.height; y++) raw.set(image.data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, image.width);
  view.setUint32(4, image.height);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return assemble([['IHDR', ihdr], ['IDAT', deflateSync(raw, { level: 0 })], ['IEND', new Uint8Array(0)]]);
}

/** A PNG from raw chunks (the CRC left at zero: the decoder does not check it). */
function assemble(chunks: readonly [string, Uint8Array][]): Uint8Array {
  const parts: number[] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (const [type, data] of chunks) {
    parts.push(data.length >>> 24, (data.length >>> 16) & 0xff, (data.length >>> 8) & 0xff, data.length & 0xff);
    parts.push(...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0);
  }
  return Uint8Array.from(parts);
}

describe('the PNG codec', () => {
  it('reads back what it writes, byte for byte, at an odd size', () => {
    const image = pattern(7, 5);
    const back = decodePng(encodePng(image));
    expect(back.width).toBe(7);
    expect(back.height).toBe(5);
    expect([...back.data]).toEqual([...image.data]);
  });

  it.each(PNG_FILTERS.map((filter) => [filter]))('reads rows written with filter %i', (filter) => {
    const image = pattern(9, 6);
    expect([...decodePng(encodePng(image, { filter })).data]).toEqual([...image.data]);
  });

  it('reads the C harness\'s uncompressed PNGs', () => {
    const image = pattern(5, 4);
    expect([...decodePng(storedPng(image)).data]).toEqual([...image.data]);
  });

  it('compresses a mostly black frame well below its raw size', () => {
    const image = blank(64, 64);
    image.data.fill(200, 3000, 3300);
    expect(encodePng(image).length).toBeLessThan(image.data.length / 20);
  });

  it('refuses what is not a PNG, and a PNG it does not read (only 8-bit RGB, not interlaced)', () => {
    expect(() => decodePng(new Uint8Array([1, 2, 3]))).toThrow(/not a PNG/);
    const rgba = storedPng(pattern(2, 2));
    rgba[8 + 8 + 9] = 6; // the IHDR's colour type: RGBA
    expect(() => decodePng(rgba)).toThrow(/8-bit RGB/);
    const interlaced = storedPng(pattern(2, 2));
    interlaced[8 + 8 + 12] = 1;
    expect(() => decodePng(interlaced)).toThrow(/interlaced/);
  });
});

describe('comparing a frame with its golden', () => {
  const options: CompareOptions = { cell: 4, channelTolerance: 8, pixelsPerCell: 2 };

  it('passes the same image', () => {
    const result = compareImages(pattern(8, 4), pattern(8, 4), options);
    expect(result).toEqual({ sizeMatches: true, differentPixels: 0, failingCells: [] });
  });

  it('does not count a channel within the tolerance (another machine\'s rounding)', () => {
    const actual = pattern(8, 4);
    for (let i = 0; i < actual.data.length; i += 5) actual.data[i] = Math.min(255, actual.data[i]! + 8);
    expect(compareImages(pattern(8, 4), actual, options).differentPixels).toBe(0);
  });

  it('counts a pixel past the tolerance, and fails its cell only past the cell\'s allowance', () => {
    const golden = blank(8, 4), actual = blank(8, 4);
    actual.data[(1 * 8 + 5) * 3 + 1] = 9; // (5, 1): the second cell
    actual.data[(2 * 8 + 6) * 3] = 200;
    expect(compareImages(golden, actual, options)).toEqual({ sizeMatches: true, differentPixels: 2, failingCells: [] });
    actual.data[(3 * 8 + 7) * 3 + 2] = 50;
    expect(compareImages(golden, actual, options)).toEqual({
      sizeMatches: true, differentPixels: 3, failingCells: [{ col: 1, row: 0, pixels: 3 }],
    });
  });

  it('fails an image of another size at once', () => {
    expect(compareImages(blank(8, 4), blank(4, 4), options)).toEqual({ sizeMatches: false, differentPixels: 0, failingCells: [] });
  });

  it('draws the golden, the frame and the difference side by side, the differences in magenta', () => {
    const golden = blank(4, 2, 100), actual = blank(4, 2, 100);
    actual.data[(1 * 4 + 2) * 3] = 250;
    const diff = diffImage(golden, actual, options.channelTolerance);
    expect(diff.width).toBe(12);
    expect(diff.height).toBe(2);
    const at = (x: number, y: number): number[] => [...diff.data.subarray((y * 12 + x) * 3, (y * 12 + x) * 3 + 3)];
    expect(at(0, 0)).toEqual([100, 100, 100]);
    expect(at(4 + 2, 1)).toEqual([250, 100, 100]);
    expect(at(8 + 2, 1)).toEqual([255, 0, 255]);
    expect(at(8 + 1, 1)).not.toEqual([255, 0, 255]);
  });
});

describe('the sheets\' layout (layout.txt, written by `cubo_host goldens`)', () => {
  it('reads the cell size and names each column and row', () => {
    expect(parseLayout('box 64\ncolumns idle+alegria listening\nrows 400ms 1504ms\n')).toEqual({
      box: 64, columns: ['idle+alegria', 'listening'], rows: ['400ms', '1504ms'],
    });
  });

  it('refuses a layout without a box, columns or rows', () => {
    expect(() => parseLayout('columns a\nrows b\n')).toThrow(/layout/);
    expect(() => parseLayout('box 64\nrows b\n')).toThrow(/layout/);
  });
});
