import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/*
 * The package's build (`pnpm build`), what the npm package ships: `dist/` from scratch, the library's
 * ES modules and declarations (`tsc -p tsconfig.build.json`) and the face's stylesheet beside its
 * component, plus the repository's LICENSE and NOTICE copied next to the manifest (npm packs only
 * what is inside the package's folder; the copies are not tracked).
 *
 * `--pack` is the `prepack` hook: the same build, refused unless pnpm is packing. The tracked manifest
 * exports the TypeScript sources, which the apps that link this folder (a git submodule) import as they
 * are; pnpm writes `publishConfig.exports` (the build) over them in the manifest it packs, npm does not.
 */

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const REPOSITORY_ROOT = join(PACKAGE_ROOT, '..');
const DIST = join(PACKAGE_ROOT, 'dist');

function fail(message: string): never {
  process.stderr.write(`build: ${message}\n`);
  process.exit(1);
}

if (process.argv.includes('--pack') && !(process.env.npm_config_user_agent ?? '').startsWith('pnpm/')) {
  fail('pack and publish this package with pnpm (pnpm pack, pnpm publish): only pnpm writes publishConfig.exports, '
    + 'so any other tool would publish exports that point at sources it does not ship.');
}

rmSync(DIST, { recursive: true, force: true });
const tsc = spawnSync(process.execPath, [join(PACKAGE_ROOT, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.build.json'], {
  cwd: PACKAGE_ROOT, stdio: 'inherit',
});
if (tsc.status !== 0) fail(`tsc -p tsconfig.build.json exited ${tsc.status ?? tsc.signal}`);

mkdirSync(join(DIST, 'react'), { recursive: true });
copyFileSync(join(PACKAGE_ROOT, 'src/react/face.css'), join(DIST, 'react/face.css'));
for (const name of ['LICENSE', 'NOTICE']) copyFileSync(join(REPOSITORY_ROOT, name), join(PACKAGE_ROOT, name));
