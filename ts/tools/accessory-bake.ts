import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { AVATAR_SHAPES } from '../src/core/avatarShapes.js';
import { BODY_ACCESSORIES, TRACK_SHAPES } from '../src/avatar/accessoryWear.js';
import { LODS } from './accessoryBuild.js';
import {
  ACCESSORY_BAKE_COMMAND, PACKAGE_ROOT, accessoryBakeHash, accessoryOutputDifference, bakeAccessory, renderOutputs,
  type BakedAccessory,
} from './accessoryBakeOutputs.js';

/*
 * The accessory bake (docs/design.md, "Body accessories: baked anchors and tracks"): `pnpm bake:accessories`
 * seats the 8 body accessories on the 14 bodies, with the roll tracks of the bodies that roll, checks them
 * and writes the outputs (`accessoryBakeOutputs.ts`); `pnpm bake:accessories --check` bakes and compares
 * instead, and fails while a committed output differs from a fresh bake by more than one baked integer
 * step. One process, single-threaded. It fails (exit 1) on any of the checks `accessoryBakeOutputs.ts`
 * lists: a part not closed, a level over its triangle budget, an accessory too deep in a body, a track
 * whose ends are not the rest mount, an accessory over an eye at rest or anywhere along a roll, the bow
 * flat-on to the viewer. It never touches the body bake's outputs.
 */

const check = process.argv.includes('--check');
const started = performance.now();
const hash = accessoryBakeHash();
const log = (line: string): void => { process.stdout.write(`${line}\n`); };

log(`accessory bake ${hash}: ${BODY_ACCESSORIES.length} body accessories on ${AVATAR_SHAPES.length} bodies, tracks for ${TRACK_SHAPES.join(' and ')}`);
const baked: BakedAccessory[] = [];
const failures: string[] = [];
for (const id of BODY_ACCESSORIES) {
  const t0 = performance.now();
  const acc = bakeAccessory(id);
  baked.push(acc);
  failures.push(...acc.failures);
  const tris = LODS.map((lod) => `${lod} ${acc.meshes[lod].tri.length / 3} t ${acc.meshes[lod].part.length} v`).join(', ');
  const lifted = [...acc.lifts].filter(([, l]) => l.rest > 0 || l.track > 0).map(([s, l]) => `${s} ${l.rest.toFixed(1)}/${l.track.toFixed(1)}`);
  const places = [...acc.bowPlace].map(([s, p]) => `${s} on its ${p}`);
  log(`${id.padEnd(9)} ${tris}; ${acc.report.filter((r) => !r.includes('track ends')).join('; ')}`
    + `${lifted.length ? `; lifted (box units, rest/most on a track): ${lifted.join(', ')}` : ''}${places.length ? `; the bow ${places.join(', ')}` : ''}`
    + `; track ends ${acc.report.filter((r) => r.includes('track ends')).map((r) => r.split(' ')[3]).join(', ')} from rest (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
}

const { outputs, sizes } = renderOutputs(baked, hash);
for (const lod of LODS) {
  log(`C, ${lod}: ${sizes[lod].bytes.toLocaleString('en-US')} bytes of tables (${[...sizes[lod].perAccessory].map(([id, b]) => `${id} ${b.toLocaleString('en-US')}`).join(', ')})`);
}
let stale = 0;
for (const [path, text] of outputs) {
  const full = join(PACKAGE_ROOT, path);
  if (check) {
    const difference = existsSync(full) ? accessoryOutputDifference(readFileSync(full, 'utf8').replace(/\r\n/g, '\n'), text) : 'missing';
    if (difference !== null) { stale++; log(`stale: ${path} (${difference})`); }
  } else {
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
  }
}
log(check ? `${outputs.size - stale} of ${outputs.size} outputs match a fresh bake` : `wrote ${outputs.size} outputs`);
log(`${((performance.now() - started) / 1000).toFixed(0)} s`);
if (failures.length > 0) { log(`FAILED:\n  ${failures.join('\n  ')}`); process.exitCode = 1; }
if (check && stale > 0) { log(`stale outputs: run \`${ACCESSORY_BAKE_COMMAND}\` and commit them`); process.exitCode = 1; }
