import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compareImages, diffImage, parseLayout, type CompareOptions } from './goldenCompare.js';
import { decodePng, encodePng } from './png.js';
import { PACKAGE_ROOT } from './avatarBakeOutputs.js';

/*
 * The C renderer's golden images: every avatar shape in every state, at three moments, one sheet per
 * shape in c/host/goldens/ (the frames come from `cubo_host goldens`, built as `cubo_goldens`).
 *
 *   pnpm goldens          renders the frames and compares them with the committed goldens; on a
 *                         mismatch it writes the golden, the frame and their difference side by side
 *                         to a temp folder, prints its path and exits 1
 *   pnpm goldens:update   renders the frames and writes them as the new goldens (compressed PNG)
 *
 * Update them only for a change you meant to make to how the faces look, and look at the diff images
 * (or the new PNGs) before committing them.
 */

const HOST = join(PACKAGE_ROOT, '../c/host');
const GOLDENS = join(HOST, 'goldens');
const UPDATE_COMMAND = 'pnpm goldens:update';
/** A machine's rounding moves a few edge pixels by a level or two (goldenCompare.ts); a face that
 *  changed moves far more than this. */
const TOLERANCE = { channelTolerance: 16, pixelsPerCell: 8 } as const;

const update = process.argv.includes('--update');
const log = (line: string): void => { process.stdout.write(`${line}\n`); };
const fail = (line: string): never => { process.stderr.write(`goldens: ${line}\n`); process.exit(1); };

function pngNames(dir: string): string[] {
  return readdirSync(dir).filter((name) => name.endsWith('.png')).sort();
}

try {
  execFileSync('make', ['-s', '-C', HOST, 'cubo_goldens'], { stdio: ['ignore', 'ignore', 'inherit'] });
} catch {
  fail(`building ${HOST}/cubo_goldens failed (needs a C99 compiler and make)`);
}
const work = mkdtempSync(join(tmpdir(), 'mind-faces-goldens-'));
const frames = join(work, 'frames');
mkdirSync(frames);
execFileSync(join(HOST, 'cubo_goldens'), ['goldens', frames], { stdio: ['ignore', 'ignore', 'inherit'] });
const layout = parseLayout(readFileSync(join(frames, 'layout.txt'), 'utf8'));
const rendered = pngNames(frames);

if (update) {
  mkdirSync(GOLDENS, { recursive: true });
  for (const name of pngNames(GOLDENS)) if (!rendered.includes(name)) rmSync(join(GOLDENS, name));
  let total = 0;
  for (const name of rendered) {
    const bytes = encodePng(decodePng(readFileSync(join(frames, name))));
    writeFileSync(join(GOLDENS, name), bytes);
    total += bytes.length;
  }
  rmSync(work, { recursive: true });
  log(`goldens: wrote ${rendered.length} sheets to ${GOLDENS} (${(total / 1024).toFixed(0)} KB); look at them before committing`);
} else {
  const committed = (() => { try { return statSync(GOLDENS).isDirectory() ? pngNames(GOLDENS) : []; } catch { return []; } })();
  const options: CompareOptions = { cell: layout.box, ...TOLERANCE };
  const problems: string[] = [];
  const diffs = join(work, 'diff');
  for (const name of committed.filter((golden) => !rendered.includes(golden))) problems.push(`${name}: a golden for a shape the renderer no longer draws`);
  for (const name of rendered) {
    if (!committed.includes(name)) { problems.push(`${name}: no golden`); continue; }
    const golden = decodePng(readFileSync(join(GOLDENS, name)));
    const actual = decodePng(readFileSync(join(frames, name)));
    const result = compareImages(golden, actual, options);
    if (!result.sizeMatches) { problems.push(`${name}: ${actual.width} x ${actual.height}, the golden is ${golden.width} x ${golden.height}`); continue; }
    if (result.failingCells.length === 0) continue;
    mkdirSync(diffs, { recursive: true });
    const path = join(diffs, name);
    writeFileSync(path, encodePng(diffImage(golden, actual, options.channelTolerance)));
    const cells = result.failingCells.map((cell) => `${layout.columns[cell.col] ?? cell.col} at ${layout.rows[cell.row] ?? cell.row} (${cell.pixels} px)`);
    problems.push(`${name}: ${cells.join(', ')}\n    diff (golden | frame | difference): ${path}`);
  }
  if (problems.length > 0) {
    fail(`${problems.length} of ${rendered.length} sheets differ from c/host/goldens/:\n  ${problems.join('\n  ')}\n`
      + `If the change is meant, run \`${UPDATE_COMMAND}\` in ts/ and commit the new goldens. Frames: ${frames}`);
  }
  rmSync(work, { recursive: true });
  log(`goldens: ${rendered.length} sheets match c/host/goldens/ (${layout.columns.length} states x ${layout.rows.length} moments, box ${layout.box} px)`);
}
