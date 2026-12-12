import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cConstants, renderHeader } from './generate.js';

/**
 * Writes `c/mind_faces.h` from the library: `pnpm generate:c`. An optional path writes the header
 * there instead (the C engine's `host/sync_faces.sh --check` renders it aside and compares).
 */
const DEFAULT_HEADER = fileURLToPath(new URL('./mind_faces.h', import.meta.url));
const target = process.argv[2];
const header = target === undefined ? DEFAULT_HEADER : resolve(target);
writeFileSync(header, renderHeader(cConstants()));
process.stdout.write(`wrote ${header}\n`);
