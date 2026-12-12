import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderMotionParity } from './parity.js';

/**
 * Writes the motion parity table the C engine's host tests replay (`c/host/motion_parity.txt`, next to
 * this package): `pnpm generate:parity`. An optional path writes it there instead (`sync_faces.sh
 * --check` renders it aside and compares).
 */
const DEFAULT_TABLE = fileURLToPath(new URL('../../c/host/motion_parity.txt', import.meta.url));
const target = process.argv[2];
const table = target === undefined ? DEFAULT_TABLE : resolve(target);
writeFileSync(table, renderMotionParity());
process.stdout.write(`wrote ${table}\n`);
