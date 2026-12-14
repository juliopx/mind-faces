import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  checkFile, checkInventory, checkManifest, exportNamesOf, specifiersOf, type Manifest, type TreeEntry,
} from './importGuard.js';

/*
 * The library stands alone (FACES_LIBRARY_PLAN.md block B): every file of `src/`, `demo/`, `c/` (the C
 * header's generator, block C) and `tools/` (the avatar bake) names only paths inside the package and
 * the short allow-list of `importGuard.ts`, the entries keep
 * their layering (catalogue ← core ← cube ← avatar ← react), and the manifest declares no dependency but
 * React. The package root is `ts/` of the mind-faces repository: a relative path into its C half
 * (`../c`) leaves the package like any other. It catches bare specifiers (`@mind-entity/*`, Node),
 * a relative path out of the package, a type-only import, CSS and the manifest. The first block
 * proves the checker fires on bad samples, so a green run over the tree means something.
 */

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8')) as Manifest & { name: string };
const EXPORTS = exportNamesOf(MANIFEST.name, MANIFEST);
const CHECKED = /\.(ts|tsx|css)$/;
const BUILT_DIRS = new Set(['node_modules', 'dist']);

/** Every path under `dir` (relative to the package, POSIX), symlinks reported and not followed.
 *  `skipBuilt` leaves `dist` and `node_modules` unopened (the demo's build output). */
function treeUnder(dir: string, skipBuilt: boolean): TreeEntry[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    const path = relative(PACKAGE_ROOT, full).split(sep).join('/');
    if (entry.isSymbolicLink()) return [{ path, kind: 'symlink' as const }];
    if (!entry.isDirectory()) return [{ path, kind: 'file' as const }];
    const below = skipBuilt && BUILT_DIRS.has(entry.name) ? [] : treeUnder(full, skipBuilt);
    return [{ path, kind: 'dir' as const }, ...below];
  });
}

const readable = (tree: TreeEntry[], extra: RegExp): string[] =>
  tree.filter(({ kind, path }) => kind === 'file' && (CHECKED.test(path) || extra.test(path))).map(({ path }) => path);

const reasons = (file: string, text: string) =>
  checkFile(file, text, EXPORTS).map(({ specifier, reason }) => `${specifier}: ${reason}`);

describe('the guard fires on what would break the isolation', () => {
  it.each([
    ['an app import', 'src/react/Live.tsx', "import { useMindState } from '../../../../apps/web/src/terminalMindState.js';", 'leaves src/'],
    ['a relative path into another package', 'src/catalogue/x.ts', "export { DEFAULT } from '../../../entity/src/expressions.js';", 'leaves src/'],
    ['node:fs', 'src/core/x.ts', "import { readFileSync } from 'node:fs';", 'node:*'],
    ['a Node builtin by bare name', 'src/core/x.ts', "import fs from 'fs';", 'a Node builtin'],
    ['a type-only @mind-entity import', 'src/core/x.ts', "import type { Faces } from '@mind-entity/entity';", '@mind-entity/*'],
    ['react from core', 'src/core/x.ts', "import { useState } from 'react';", 'not on the allow-list'],
    ['react/jsx-runtime from cube', 'src/cube/x.ts', "import { jsx } from 'react/jsx-runtime';", 'not on the allow-list'],
    ['react/jsx-runtime from the react entry', 'src/react/x.tsx', "import { jsx } from 'react/jsx-runtime';", 'not on the allow-list'],
    ['react-dom from the react entry', 'src/react/x.tsx', "import { flushSync } from 'react-dom';", 'not on the allow-list'],
    ['react-dom from the demo', 'demo/main.tsx', "import { flushSync } from 'react-dom';", 'not on the allow-list'],
    ['a directory import of react from core', 'src/core/x.ts', "import { Face } from '../react';", 'core entry importing the react'],
    ['a directory import in another case', 'src/core/x.ts', "export * from '../React/';", 'core entry importing the react'],
    ['the entry folder itself from catalogue', 'src/catalogue/x.ts', "import { x } from '../CORE';", 'catalogue entry importing the core'],
    ['a CSS URL() in capitals', 'src/react/x.css', ".a { background: URL('../../../apps/a.png'); }", 'leaves src/'],
    ['a CSS @IMPORT in capitals', 'src/react/x.css', "@IMPORT '../../../apps/a.css';", 'leaves src/'],
    ['a CSS image-set of a quoted path', 'src/react/x.css', '.a { background: image-set("../../../apps/a.png" 1x); }', 'leaves src/'],
    ['a CSS absolute quoted path', 'src/react/x.css', ".a { src: '/Users/x/a.woff2'; }", 'absolute path'],
    ['a relative path from the demo into src', 'demo/main.tsx', "import { FACE_STATES } from '../src/core/index.js';", 'leaves demo/'],
    ['a demo page script outside demo', 'demo/index.html', '<script type="module" src="../src/react/index.ts"></script>', 'leaves demo/'],
    ['a demo page absolute script', 'demo/index.html', '<SCRIPT SRC="/main.tsx"></SCRIPT>', 'absolute path'],
    ['a demo page stylesheet from a CDN', 'demo/index.html', '<link rel="stylesheet" href="https://cdn.example/a.css">', 'not on the allow-list'],
    ['import.meta.glob in src', 'src/cube/x.ts', "const all = import.meta.glob('../../*/src/*.ts');", 'import.meta.glob'],
    ['new URL with import.meta.url in src', 'src/cube/x.ts', "const u = new URL('../../../apps/a.png', import.meta.url);", 'new URL'],
    ['require.resolve in src', 'src/core/x.ts', "const p = require.resolve('zod');", 'require.resolve'],
    ['a dynamic import of a variable', 'src/cube/x.ts', 'const m = await import(name);', 'not a plain string literal'],
    ['a dynamic import of a template', 'src/cube/x.ts', 'const m = await import(`../${name}.js`);', 'not a plain string literal'],
    ['a dynamic import of a concatenation', 'src/cube/x.ts', "const m = await import('../a' + name);", 'not a plain string literal'],
    ['a jsxImportSource pragma', 'src/react/x.tsx', '/** @jsxImportSource some-lib */', '@jsxImportSource'],
    ['another bare package from react', 'src/react/x.tsx', "import clsx from 'clsx';", 'not on the allow-list'],
    ['a cube import from core', 'src/core/x.ts', "import { faceLoop } from '../cube/faceLoop.js';", 'core entry importing the cube entry'],
    ['the core barrel from catalogue', 'src/catalogue/x.ts', "export * from '../core/index.js';", 'catalogue entry importing the core'],
    ['a dynamic react import from cube', 'src/cube/x.ts', "const face = await import('../react/Face.js');", 'cube entry importing the react'],
    ['an import type in a type position', 'src/core/x.ts', "type Fs = typeof import('node:fs');", 'node:*'],
    ['bundler types', 'src/cube/x.ts', '/// <reference types="vite/client" />', 'not on the allow-list'],
    ['an absolute path', 'src/core/x.ts', "import x from '/Users/someone/x.js';", 'absolute path'],
    ['a CSS @import of the app', 'src/react/x.css', "@import '../../../../apps/web/src/theme.css';", 'leaves src/'],
    ['a CSS url() of an app font', 'src/react/x.css', ".a { src: url('../../../../apps/web/src/assets/fonts/a.woff2'); }", 'leaves src/'],
    ['an app import from the demo', 'demo/main.tsx', "import { App } from '../../../apps/web/src/App.js';", 'leaves demo/'],
    ['a missing entry from the demo', 'demo/main.tsx', "import { x } from 'mind-faces/internal';", 'not on the allow-list'],
    ['a workspace package from the demo', 'demo/main.tsx', "import { x } from '@mind-entity/server';", '@mind-entity/*'],
    ['the bundler from the page', 'demo/main.tsx', "import { defineConfig } from 'vite';", 'not on the allow-list'],
    ['another package from the generator', 'c/generate.ts', "import { x } from '../../entity/src/expressions.js';", 'leaves c/ and src/'],
    ['the demo from the generator', 'c/generate.ts', "import { x } from '../demo/main.js';", 'leaves c/ and src/'],
    ['a bare package from the generator', 'c/cli.ts', "import { run } from 'tsx';", 'not on the allow-list'],
    ['a workspace package from the generator', 'c/generate.ts', "import { x } from '@mind-entity/entity';", '@mind-entity/*'],
    ['the generator from the library', 'src/core/x.ts', "import { cConstants } from '../../c/generate.js';", 'leaves src/'],
    ['the C engine from the generator', 'c/generate.ts', "import x from '../../c/src/mind_faces.h';", 'leaves c/ and src/'],
    ['the C engine from the library', 'src/core/x.ts', "import x from '../../../c/src/mind_faces.h';", 'leaves src/'],
    ['the avatar entry from core', 'src/core/x.ts', "import { AVATAR_SILHOUETTES } from '../avatar/silhouettes.js';", 'core entry importing the avatar'],
    ['the avatar entry from cube', 'src/cube/x.ts', "export * from '../avatar/index.js';", 'cube entry importing the avatar'],
    ['the react entry from the avatar entry', 'src/avatar/x.ts', "import { Face } from '../react/Face.js';", 'avatar entry importing the react'],
    ['a bare package from the bake', 'tools/x.ts', "import { run } from 'tsx';", 'not on the allow-list'],
    ['the demo from the bake', 'tools/x.ts', "import { x } from '../demo/main.js';", 'leaves tools/ and src/'],
    ['the C generator from the bake', 'tools/x.ts', "import { cConstants } from '../c/generate.js';", 'leaves tools/ and src/'],
    ['the bake from the library', 'src/avatar/x.ts', "import { bakeShape } from '../../tools/avatarBake.js';", 'leaves src/'],
  ])('%s', (_label, file, text, expected) => {
    const found = reasons(file, text);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain(expected);
  });

  it('lets through what the library and the demo may name', () => {
    expect(reasons('src/react/Face.tsx', [
      "import { useRef } from 'react';",
      "import type { JSX } from 'react';",
      "import { faceParts } from '../catalogue/index.js';",
      "import { faceLoop } from '../cube/index.js';",
    ].join('\n'))).toEqual([]);
    expect(reasons('src/cube/x.ts', "import { Mouth } from '../core/mouth.js';\nconst m = import.meta;\nconst n = await import('../core/mouth.js');")).toEqual([]);
    expect(reasons('src/cube/x.ts', '(import.meta as ImportMeta & { hot?: unknown }).hot?.dispose(() => {});')).toEqual([]);
    expect(reasons('demo/vite.config.ts', "const root = new URL('../', import.meta.url);")).toEqual([]);
    expect(reasons('src/react/face.css', ".a { color: var(--x); background: url(data:image/png;base64,AA==); }\n.b { mask: url(#m); }")).toEqual([]);
    expect(reasons('demo/main.tsx', [
      "import { createRoot } from 'react-dom/client';",
      "import { Face } from 'mind-faces/react';",
      "import 'mind-faces/face.css';",
      "import './demo.css';",
    ].join('\n'))).toEqual([]);
    expect(reasons('demo/index.html', '<link rel="icon" href="data:,"><script type="module" src="./main.tsx"></script>')).toEqual([]);
    expect(reasons('demo/vite.config.ts', "import { defineConfig } from 'vite';\nimport react from '@vitejs/plugin-react';")).toEqual([]);
    expect(reasons('c/cli.ts', [
      "import { writeFileSync } from 'node:fs';",
      "import { cConstants } from './generate.js';",
      "import { FRAME_MS } from '../src/core/motionConstants.js';",
      "const url = new URL('./mind_faces.h', import.meta.url);",
    ].join('\n'))).toEqual([]);
    expect(reasons('tools/avatar-bake.ts', [
      "import { writeFileSync } from 'node:fs';",
      "import { bakeShape } from './avatarBake.js';",
      "import { AVATAR_SHAPE_TABLE } from '../src/avatar/shapes.js';",
    ].join('\n'))).toEqual([]);
    expect(reasons('src/avatar/x.ts', [
      "import { AVATAR_SHAPES } from '../core/avatarShapes.js';",
      "import { REST } from '../cube/cubeGeometry.js';",
      "const mesh = await import('./meshes/cubo.js');",
    ].join('\n'))).toEqual([]);
  });

  it('ignores imports written inside comments', () => {
    expect(specifiersOf('src/core/x.ts', "// import x from 'node:fs'\n/* import('react') */")).toEqual([]);
    expect(specifiersOf('src/react/x.css', "/* @import '../../../../apps/a.css'; */")).toEqual([]);
  });

  it.each([
    ['a runtime dependency', { dependencies: { zod: '^3' }, peerDependencies: { react: '^19' } }, 'dependencies must be empty'],
    ['a second peer', { peerDependencies: { react: '^19', 'react-dom': '^19' } }, 'only react'],
    ['no peer', {}, 'only react'],
    ['a missing export target', { peerDependencies: { react: '^19' }, exports: { './gone': './src/gone/index.ts' } }, 'missing file'],
    ['an optional dependency', { peerDependencies: { react: '^19' }, optionalDependencies: { zod: '^3' } }, 'optionalDependencies must be empty'],
    ['an imports field', { peerDependencies: { react: '^19' }, imports: { '#x': './src/x.ts' } }, 'imports field must not exist'],
    ['a conditional export target', { peerDependencies: { react: '^19' }, exports: { '.': { import: './src/a.ts' } } }, 'must be a plain string path'],
    ['an export outside src', { peerDependencies: { react: '^19' }, exports: { './x': './dist/x.js' } }, 'must point inside ./src/'],
    ['an export that climbs out of src', { peerDependencies: { react: '^19' }, exports: { './x': './src/../../x.ts' } }, 'must point inside ./src/'],
  ])('the manifest check refuses %s', (_label, manifest: Manifest, expected) => {
    const problems = checkManifest(manifest, (path) => !path.includes('gone'));
    expect(problems.join('\n')).toContain(expected);
  });

  const published = (exports: Record<string, string>, publishedExports?: Record<string, unknown>): Manifest => ({
    peerDependencies: { react: '^19' }, exports, publishConfig: publishedExports ? { exports: publishedExports } : {},
  });
  const AVATAR = { './avatar': './src/avatar/index.ts' };
  const AVATAR_DIST = { types: './dist/avatar/index.d.ts', import: './dist/avatar/index.js' };

  it.each([
    ['no published exports', published(AVATAR), 'publishConfig.exports must mirror exports'],
    ['a published map with another key', published(AVATAR, { './cube': AVATAR_DIST }), 'publishConfig.exports must mirror exports'],
    ['a published target that is not the build of the source', published(AVATAR, { './avatar': { types: './dist/x.d.ts', import: './dist/avatar/index.js' } }), 'publishConfig.exports ./avatar must be'],
    ['types after import (a resolver takes the first match)', published(AVATAR, { './avatar': { import: AVATAR_DIST.import, types: AVATAR_DIST.types } }), 'publishConfig.exports ./avatar must be'],
    ['a stylesheet published under conditions', published({ './face.css': './src/react/face.css' }, { './face.css': { import: './dist/react/face.css' } }), 'publishConfig.exports ./face.css must be'],
    ['a pattern with two stars', published({ './m/*': './src/m/*/*.ts' }, { './m/*': { types: './dist/m/*/*.d.ts', import: './dist/m/*/*.js' } }), 'one * in its name and one in its target'],
    ['a pattern whose folder is missing', published({ './m/*': './src/gone/*.ts' }, { './m/*': { types: './dist/gone/*.d.ts', import: './dist/gone/*.js' } }), 'missing folder'],
    ['the manifest exported as another file', published({ './package.json': './src/package.json' }, { './package.json': './package.json' }), 'publishConfig.exports ./package.json must be'],
    ['the manifest published under conditions', published({ './package.json': './package.json' }, { './package.json': { import: './package.json' } }), 'publishConfig.exports ./package.json must be'],
  ])('the manifest check refuses %s', (_label, manifest: Manifest, expected) => {
    const problems = checkManifest(manifest, (path) => !path.includes('gone'));
    expect(problems.join('\n')).toContain(expected);
  });

  it('lets through a published map that mirrors the sources: the build of each file, types first, patterns and the manifest', () => {
    expect(checkManifest(published(
      { ...AVATAR, './m/*': './src/m/*.ts', './react': './src/react/index.tsx', './face.css': './src/react/face.css', './package.json': './package.json' },
      {
        './avatar': AVATAR_DIST,
        './m/*': { types: './dist/m/*.d.ts', import: './dist/m/*.js' },
        './react': { types: './dist/react/index.d.ts', import: './dist/react/index.js' },
        './face.css': './dist/react/face.css',
        './package.json': './package.json',
      },
    ), () => true)).toEqual([]);
  });
});

describe('the inventory check fires on what the scan would not read', () => {
  it.each([
    ['a JSON file in src', 'src', [{ path: 'src/core/data.json', kind: 'file' }], 'a file kind the guard does not read'],
    ['a .js file in src', 'src', [{ path: 'src/core/x.js', kind: 'file' }], 'a file kind the guard does not read'],
    ['a .d.mts file in src', 'src', [{ path: 'src/core/x.d.mts', kind: 'file' }], 'a file kind the guard does not read'],
    ['a dist folder in src', 'src', [{ path: 'src/core/dist', kind: 'dir' }], 'dist folder must not exist'],
    ['a node_modules folder in src', 'src', [{ path: 'src/node_modules', kind: 'dir' }], 'node_modules folder must not exist'],
    ['a symlink in src', 'src', [{ path: 'src/core/link.ts', kind: 'symlink' }], 'a symlink'],
    ['a symlink in demo', 'demo', [{ path: 'demo/link', kind: 'symlink' }], 'a symlink'],
    ['a symlink in c', 'c', [{ path: 'c/link.h', kind: 'symlink' }], 'a symlink'],
    ['a symlink in tools', 'tools', [{ path: 'tools/link.ts', kind: 'symlink' }], 'a symlink'],
  ] as const)('%s', (_label, area, entries, expected) => {
    expect(checkInventory(area, entries).join('\n')).toContain(expected);
  });

  it('lets the checked kinds through, and anything in the demo but a symlink', () => {
    expect(checkInventory('src', [
      { path: 'src/core', kind: 'dir' }, { path: 'src/core/a.ts', kind: 'file' },
      { path: 'src/react/b.tsx', kind: 'file' }, { path: 'src/react/face.css', kind: 'file' },
    ])).toEqual([]);
    expect(checkInventory('demo', [{ path: 'demo/index.html', kind: 'file' }, { path: 'demo/dist', kind: 'dir' }])).toEqual([]);
  });
});

describe('mind-faces stands alone', () => {
  const sourceTree = treeUnder(join(PACKAGE_ROOT, 'src'), false);
  const demoTree = treeUnder(join(PACKAGE_ROOT, 'demo'), true);
  const sources = readable(sourceTree, /$^/);
  const demo = readable(demoTree, /^demo\/index\.html$/);
  const toolingTree = treeUnder(join(PACKAGE_ROOT, 'c'), true);
  const tooling = readable(toolingTree, /$^/);
  const bakeTree = treeUnder(join(PACKAGE_ROOT, 'tools'), true);
  const bake = readable(bakeTree, /$^/);

  it('finds every entry, the demo, the generator and the bake to check', () => {
    for (const entry of ['avatar', 'catalogue', 'core', 'cube', 'react']) expect(sources).toContain(`src/${entry}/index.ts`);
    expect(sources).toContain('src/avatar/lean.ts');
    expect(bake).toContain('tools/avatar-bake.ts');
    expect(bake).toContain('tools/avatarBake.ts');
    expect(sources).toContain('src/react/face.css');
    expect(demo).toContain('demo/main.tsx');
    expect(demo).toContain('demo/index.html');
    expect(tooling).toContain('c/generate.ts');
    expect(tooling).toContain('c/cli.ts');
  });

  it('holds nothing the scan does not read, and no symlink', () => {
    expect(checkInventory('src', sourceTree)).toEqual([]);
    expect(checkInventory('demo', demoTree)).toEqual([]);
    expect(checkInventory('c', toolingTree)).toEqual([]);
    expect(checkInventory('tools', bakeTree)).toEqual([]);
  });

  it.each([['src', sources], ['demo', demo], ['c', tooling], ['tools', bake]])('%s names nothing outside the package', (_label, files) => {
    const violations = files.flatMap((file) => checkFile(file, readFileSync(join(PACKAGE_ROOT, file), 'utf8'), EXPORTS));
    expect(violations).toEqual([]);
  });

  it('declares no dependency but React, and every export exists', () => {
    expect(checkManifest(MANIFEST, (path) => existsSync(join(PACKAGE_ROOT, path)))).toEqual([]);
  });

  it('publishes the build alone, with React optional and the stylesheet as the only side effect', () => {
    const manifest = MANIFEST as unknown as Manifest & Record<string, unknown>;
    expect(manifest.files).toEqual(['dist', 'LICENSE', 'NOTICE']);
    expect(manifest.sideEffects).toEqual(['**/*.css']);
    expect(manifest.peerDependenciesMeta).toEqual({ react: { optional: true } });
    expect(manifest.engines).toEqual({ node: '>=22' });
    expect(manifest.publishConfig).toMatchObject({ access: 'public' });
    expect(Object.keys(manifest.exports ?? {})).toEqual([
      './avatar', './avatar/lean', './avatar/meshes/*', './avatar/accessories/*', './catalogue', './core', './cube', './react', './face.css', './package.json',
    ]);
  });
});
