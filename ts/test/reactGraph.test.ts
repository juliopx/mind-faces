import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { BODY_ACCESSORIES } from '../src/avatar/accessoryWear.js';
import { AVATAR_SHAPES } from '../src/core/avatarShapes.js';

/*
 * Every face is drawn by the avatar renderer, and a page pays for it only once a face mounts (PR #8
 * review): `mind-faces/react` reaches the renderer (AvatarView, the GPU backends, the shading, the
 * shapes' distance functions and the meshes) only through `import()`. Its own chunk holds what a face
 * shows while that loads: the rest outlines (data) and the markup they go in (avatarRest.ts).
 * This walks what a bundler would put in the entry's chunk: every import that survives compilation
 * (with verbatimModuleSyntax only `import type` / `export type` disappear; `import { type X }` stays
 * as a side-effect import), and not the dynamic `import()`s, which become chunks of their own.
 */

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The relative modules a file loads in its own chunk, and those it loads with `import()`. */
export function moduleEdges(text: string, file = 'x.ts'): { staticImports: string[]; dynamicImports: string[] } {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const staticImports: string[] = [];
  const dynamicImports: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) {
      staticImports.push((node.moduleSpecifier as ts.StringLiteral).text);
    } else if (ts.isExportDeclaration(node) && !node.isTypeOnly && node.moduleSpecifier) {
      staticImports.push((node.moduleSpecifier as ts.StringLiteral).text);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [arg] = node.arguments;
      if (arg && ts.isStringLiteralLike(arg)) dynamicImports.push(arg.text);
    }
    // `typeof import('…')` is a type: nothing is loaded.
    if (ts.isImportTypeNode(node)) return;
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { staticImports, dynamicImports };
}

const resolveModule = (from: string, specifier: string): string | null => {
  if (!specifier.startsWith('.')) return null;
  const base = resolve(dirname(from), specifier).replace(/\.js$/, '');
  for (const candidate of [`${base}.ts`, `${base}.tsx`, join(base, 'index.ts')]) if (existsSync(candidate)) return candidate;
  throw new Error(`${relative(ROOT, from)}: cannot resolve ${specifier}`);
};

/** Every source file in the entry's chunk (static imports, transitively), and the lazy targets. */
function entryChunk(entry: string): { files: Set<string>; lazy: Set<string> } {
  const files = new Set<string>();
  const lazy = new Set<string>();
  const queue = [resolve(ROOT, entry)];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (files.has(file)) continue;
    files.add(file);
    const { staticImports, dynamicImports } = moduleEdges(readFileSync(file, 'utf8'), file);
    for (const spec of staticImports) { const next = resolveModule(file, spec); if (next) queue.push(next); }
    for (const spec of dynamicImports) { const next = resolveModule(file, spec); if (next) lazy.add(next); }
  }
  const rel = (f: string) => relative(ROOT, f).split(sep).join('/');
  return { files: new Set([...files].map(rel)), lazy: new Set([...lazy].map(rel)) };
}

describe('the import walk', () => {
  it('follows value imports and re-exports, and skips type-only ones and import()', () => {
    const { staticImports, dynamicImports } = moduleEdges([
      "import { a } from './a.js';",
      "import type { B } from './b.js';",
      "import { type C } from './c.js';",
      "export * from './d.js';",
      "export type { E } from './e.js';",
      "type M = typeof import('./f.js');",
      "const g = () => import('./g.js');",
    ].join('\n'));
    expect(staticImports).toEqual(['./a.js', './c.js', './d.js']);
    expect(dynamicImports).toEqual(['./g.js']);
  });
});

describe('mind-faces/react', () => {
  const { files, lazy } = entryChunk('src/react/index.ts');

  it('loads none of the renderer: only the silhouettes and their markup, which import no GPU code', () => {
    expect(files.has('src/react/Face.tsx')).toBe(true);
    expect([...files].filter((f) => f.startsWith('src/avatar/')).sort()).toEqual(['src/avatar/avatarRest.ts', 'src/avatar/silhouettes.ts']);
  });

  it('reaches the avatar renderer only through import()', () => {
    expect([...lazy]).toEqual(['src/avatar/avatarView.ts']);
  });
});

describe('mind-faces/avatar/lean', () => {
  const { files, lazy } = entryChunk('src/avatar/lean.ts');

  it('names no shape\'s mesh: its lazy imports are the shared triangles and the accessories\' outlines', () => {
    expect([...lazy].sort()).toEqual(['src/avatar/accessorySilhouettes.ts', 'src/avatar/meshes/topology.ts']);
    expect(files.has('src/avatar/meshes.ts')).toBe(false);
    expect(files.has('src/avatar/avatarView.ts')).toBe(false);
  });

  it('names no body accessory\'s mesh either, and loads their outlines only when one is worn', () => {
    expect(files.has('src/avatar/accessoryMeshes.ts')).toBe(false);
    expect(files.has('src/avatar/accessorySilhouettes.ts')).toBe(false);
    expect([...files].filter((f) => f.startsWith('src/avatar/accessories/'))).toEqual([]);
  });
});

describe('mind-faces/avatar', () => {
  it('reaches every shape\'s mesh, each through its own import()', () => {
    const { lazy } = entryChunk('src/avatar/index.ts');
    expect([...lazy].filter((f) => f.startsWith('src/avatar/meshes/')).sort()).toEqual(
      [...AVATAR_SHAPES.map((id) => `src/avatar/meshes/${id}.ts`), 'src/avatar/meshes/topology.ts'].sort(),
    );
  });

  it('reaches every body accessory\'s mesh, each through its own import()', () => {
    const { files, lazy } = entryChunk('src/avatar/index.ts');
    expect([...lazy].filter((f) => f.startsWith('src/avatar/accessories/')).sort()).toEqual(
      BODY_ACCESSORIES.map((id) => `src/avatar/accessories/${id}.ts`).sort(),
    );
    expect([...files].filter((f) => f.startsWith('src/avatar/accessories/'))).toEqual([]);
  });
});
