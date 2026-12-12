import type { RgbImage } from './png.js';

/*
 * Comparing a frame with its golden (tools/goldens.ts). The C renderer is deterministic on one
 * machine, but macOS and Linux round a few libm results differently, which can move an edge pixel's
 * coverage by a level or two. So a pixel differs only when a channel moves by more than
 * `channelTolerance`, and a cell (one face of the sheet) fails only when more than `pixelsPerCell` of
 * its pixels differ: a real change to a face moves far more than that.
 */

export interface CompareOptions {
  /** The cell's side in pixels: the sheet is a grid of square faces. */
  readonly cell: number;
  /** The largest change of one channel (0-255) that is still the same pixel. */
  readonly channelTolerance: number;
  /** How many different pixels a cell may hold and still pass. */
  readonly pixelsPerCell: number;
}

export interface FailingCell {
  readonly col: number;
  readonly row: number;
  /** The cell's different pixels. */
  readonly pixels: number;
}

export interface CompareResult {
  readonly sizeMatches: boolean;
  /** Pixels past the tolerance, over the whole image. */
  readonly differentPixels: number;
  readonly failingCells: readonly FailingCell[];
}

const DIFF_MARK = [255, 0, 255] as const;
const DIFF_DIM = 0.35;

function pixelDiffers(a: Uint8Array, b: Uint8Array, offset: number, tolerance: number): boolean {
  for (let c = 0; c < 3; c++) if (Math.abs(a[offset + c]! - b[offset + c]!) > tolerance) return true;
  return false;
}

export function compareImages(golden: RgbImage, actual: RgbImage, options: CompareOptions): CompareResult {
  if (golden.width !== actual.width || golden.height !== actual.height) {
    return { sizeMatches: false, differentPixels: 0, failingCells: [] };
  }
  const cols = Math.ceil(golden.width / options.cell);
  const perCell = new Map<number, number>();
  let differentPixels = 0;
  for (let y = 0; y < golden.height; y++) {
    for (let x = 0; x < golden.width; x++) {
      if (!pixelDiffers(golden.data, actual.data, (y * golden.width + x) * 3, options.channelTolerance)) continue;
      differentPixels++;
      const key = Math.floor(y / options.cell) * cols + Math.floor(x / options.cell);
      perCell.set(key, (perCell.get(key) ?? 0) + 1);
    }
  }
  const failingCells = [...perCell].filter(([, pixels]) => pixels > options.pixelsPerCell).sort(([a], [b]) => a - b)
    .map(([key, pixels]) => ({ col: key % cols, row: Math.floor(key / cols), pixels }));
  return { sizeMatches: true, differentPixels, failingCells };
}

/** The golden, the frame and their difference side by side: the difference is the golden dimmed, with
 *  every pixel past the tolerance in magenta. The images have the same size. */
export function diffImage(golden: RgbImage, actual: RgbImage, channelTolerance: number): RgbImage {
  const { width, height } = golden;
  const data = new Uint8Array(width * 3 * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 3;
      const to = (y * width * 3 + x) * 3;
      data.set(golden.data.subarray(from, from + 3), to);
      data.set(actual.data.subarray(from, from + 3), to + width * 3);
      const mark = pixelDiffers(golden.data, actual.data, from, channelTolerance);
      for (let c = 0; c < 3; c++) data[to + width * 6 + c] = mark ? DIFF_MARK[c]! : Math.round(golden.data[from + c]! * DIFF_DIM);
    }
  }
  return { width: width * 3, height, data };
}

/** The sheets' grid, as `cubo_host goldens` writes it in layout.txt. */
export interface GoldenLayout {
  /** A cell's side in pixels. */
  readonly box: number;
  /** A name per column (the states) and per row (the moments). */
  readonly columns: readonly string[];
  readonly rows: readonly string[];
}

export function parseLayout(text: string): GoldenLayout {
  const fields = new Map(text.split('\n').filter(Boolean).map((line) => {
    const [key, ...values] = line.trim().split(/\s+/);
    return [key!, values] as const;
  }));
  const box = Number(fields.get('box')?.[0]);
  const columns = fields.get('columns'), rows = fields.get('rows');
  if (!(box > 0) || !columns?.length || !rows?.length) throw new Error(`golden layout: needs box, columns and rows, got:\n${text}`);
  return { box, columns, rows };
}
