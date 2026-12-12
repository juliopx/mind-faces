import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { AVATAR_SHAPES } from '../src/core/avatarShapes.js';
import { AVATAR_SHAPE_TABLE } from '../src/avatar/shapes.js';
import { AVATAR_VERTEX_BYTES } from '../src/avatar/meshCodec.js';
import {
  BAKE_TARGETS, OUTLINE_ORIENTATIONS, OUTLINE_SEED, closureCheck, flipCheck, outlineError,
  randomRotations, restOrientations, surfaceError,
} from './avatarBake.js';
import { BAKE_COMMAND, PACKAGE_ROOT, bakeHash, bakeOne, outputDifference, renderOutputs, type BakedShape } from './avatarBakeOutputs.js';

/*
 * The avatar bake (docs/design.md): `pnpm bake:avatar` bakes the 14 shapes, checks every mesh and
 * writes the outputs (`avatarBakeOutputs.ts`); `pnpm bake:avatar --check` bakes and compares instead,
 * and fails while a committed output differs from a fresh bake by more than a baked value's rounding
 * step (`outputDifference`). One process, single-threaded, about two
 * minutes. It fails (exit 1) when a mesh is off its surface (|f| ≥ 0.002), has a flipped triangle or is
 * not closed, or when its outline error passes its target's limit (`BAKE_TARGETS`: 1 px on the web and
 * the desktop, 2 px on the watch) at the plan's 64 seeded orientations or at its rest poses (at rest
 * and a quarter turn about each of its turn axes, `restOrientations`). Raising a level is then a manual
 * decision (the plan's), not something the tool does.
 */

const check = process.argv.includes('--check');
const started = performance.now();
const hash = bakeHash();
const rotations = randomRotations(OUTLINE_ORIENTATIONS, OUTLINE_SEED);
const shapes: BakedShape[] = [];
const hard: string[] = [];
const over: string[] = [];
const log = (line: string): void => { process.stdout.write(`${line}\n`); };

log(`bake ${hash}: ${AVATAR_SHAPES.length} shapes, levels 3 and 4, outline at ${OUTLINE_ORIENTATIONS} orientations and the rest poses`);
for (const id of AVATAR_SHAPES) {
  const t0 = performance.now();
  const shape = bakeOne(id);
  shapes.push(shape);
  const { sdf } = AVATAR_SHAPE_TABLE[id];
  const rests = restOrientations(AVATAR_SHAPE_TABLE[id]);
  const cells: string[] = [];
  for (const level of [3, 4]) {
    const mesh = shape.levels.get(level)!, n = mesh.pos.length / 3, ntris = mesh.tri.length / 3;
    const surface = surfaceError(sdf, mesh.pos), flips = flipCheck(sdf, mesh.pos, mesh.tri), closed = closureCheck(mesh.tri, n);
    if (!(surface < 0.002)) hard.push(`${id} L${level}: a vertex ${surface} off the surface`);
    if (!(flips.minCos > 0)) hard.push(`${id} L${level}: a flipped triangle (cos ${flips.minCos})`);
    if (!closed.closed) hard.push(`${id} L${level}: not closed (${closed.problem})`);
    const random = outlineError(sdf, mesh.pos, mesh.tri, rotations);
    const rest = outlineError(sdf, mesh.pos, mesh.tri, rests.map((o) => o.R));
    const px = BAKE_TARGETS.filter((target) => target.level === level).map((target) => {
      const value = Math.max(random.worst, rest.worst) * target.px / 100, atRest = rest.worst * target.px / 100;
      if (value > target.limitPx) over.push(`${id} ${target.name} (L${level}, ${target.px} px): ${value.toFixed(3)} px, limit ${target.limitPx}`);
      return `${target.name} ${value.toFixed(3)} px (rest poses ${atRest.toFixed(3)}, ${rests[rest.at]!.name})`;
    });
    cells.push(`L${level} ${n} v ${ntris} t, web ${n * AVATAR_VERTEX_BYTES} B, C ${n * 24} B, |f| ${surface.toExponential(1)}, cos ${flips.minCos.toFixed(3)}, ${closed.closed ? 'closed' : 'OPEN'}, ${px.join(', ')}`);
  }
  log(`${id.padEnd(14)} ${cells.join(' | ')} | hollow ${shape.hollow.toFixed(3)}${shape.selfHiding ? ' self-hiding' : ''} (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
}

const outputs = renderOutputs(shapes, hash);
let stale = 0;
for (const [path, text] of outputs) {
  const full = join(PACKAGE_ROOT, path);
  if (check) {
    // A checkout with CRLF line ends (Windows, despite .gitattributes) is not stale, nor is a baked
    // number one rounding step away (another machine's Math, `outputDifference`).
    const difference = existsSync(full) ? outputDifference(readFileSync(full, 'utf8').replace(/\r\n/g, '\n'), text) : 'missing';
    if (difference !== null) { stale++; log(`stale: ${path} (${difference})`); }
  } else {
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
  }
}
log(check ? `${outputs.size - stale} of ${outputs.size} outputs match a fresh bake` : `wrote ${outputs.size} outputs`);
if (over.length > 0) { log(`outline over its limit:\n  ${over.join('\n  ')}`); process.exitCode = 1; }
log(`${((performance.now() - started) / 1000).toFixed(0)} s`);
if (hard.length > 0) { log(`FAILED:\n  ${hard.join('\n  ')}`); process.exitCode = 1; }
if (check && stale > 0) { log(`stale outputs: run \`${BAKE_COMMAND}\` and commit them`); process.exitCode = 1; }
