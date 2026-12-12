import { isBuiltin } from 'node:module';
import { posix } from 'node:path';
import ts from 'typescript';

/*
 * The guard of the library's isolation (FACES_LIBRARY_PLAN.md block B): pure checks over a file's
 * text and the package manifest, so `isolation.test.ts` can prove them on inline bad samples before
 * it runs them over the real tree. Paths are POSIX and relative to the package root
 * (`src/core/mouth.ts`, `demo/main.tsx`, `c/generate.ts`).
 */

/** The entries of `src/`, and what each one may not import: the layering of the plan. */
export const FORBIDDEN_ENTRIES: Readonly<Record<string, readonly string[]>> = {
  catalogue: ['core', 'cube', 'avatar', 'react'],
  core: ['cube', 'avatar', 'react'],
  cube: ['avatar', 'react'],
  avatar: ['react'],
  react: [],
};

/** The only bare modules the library's source may name, and only from `src/react/`. */
export const REACT_ENTRY_MODULES: readonly string[] = ['react'];

/** What the demo page may name besides the library's own entries (`mind-faces/*`). */
export const DEMO_MODULES: readonly string[] = ['react', 'react-dom/client'];

/** The demo's build config is tooling, not the page: it may also name the bundler and read the
 *  package's manifest from disk. */
export const DEMO_CONFIG = 'demo/vite.config.ts';
export const DEMO_CONFIG_MODULES: readonly string[] = [
  'vite', '@vitejs/plugin-react', 'node:fs', 'node:url',
];

/** The C header's generator (`c/`, block C) and the avatar bake (`tools/`) are Node tooling, not
 *  shipped: each may read the library's source and its own folder by relative path and use Node's
 *  builtins, and nothing else. */
export const C_TOOLING = 'c';
export const TOOLING: readonly string[] = [C_TOOLING, 'tools'];

export interface Violation {
  file: string;
  specifier: string;
  reason: string;
}

const CSS_COMMENT = /\/\*[\s\S]*?\*\//g;
const CSS_IMPORT = /@import\s+(?:url\(\s*)?['"]?([^'")\s;]+)/gi;
const CSS_URL = /url\(\s*['"]?([^'")]+?)['"]?\s*\)/gi;
/** Any quoted string that is a relative or absolute path (`image-set("../x.png" 1x)`, `src: '/a'`). */
const CSS_QUOTED_PATH = /(['"])(\.{0,2}\/[^'"\n]*)\1/g;
const HTML_COMMENT = /<!--[\s\S]*?-->/g;
const HTML_REFERENCE = /<(?:script\b[^>]*?\bsrc|link\b[^>]*?\bhref)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;

/** A reference that names no file: inline data or a fragment of the same document. */
const isInlineUrl = (value: string): boolean => /^(data:|#)/i.test(value);

/** `<script src>` and `<link href>` of an HTML page; a plain `main.tsx` is relative, as in a browser. */
function htmlReferences(text: string): string[] {
  const html = text.replace(HTML_COMMENT, '');
  return [...html.matchAll(HTML_REFERENCE)]
    .map((match) => (match[1] ?? match[2] ?? match[3]!).trim())
    .filter((value) => !isInlineUrl(value))
    .map((value) => (/^([a-z][a-z0-9+.-]*:|\/|\.)/i.test(value) ? value : `./${value}`));
}

/**
 * Every module a file names. For TypeScript: static and type-only imports, `export … from`, dynamic
 * `import()` (also in a type position) and `require()`, plus `/// <reference path|types>` (a
 * `types` reference would pull a package's globals in). For CSS (case-insensitive): `@import`,
 * `url()` and any quoted path. For HTML: `<script src>` and `<link href>`.
 */
export function specifiersOf(file: string, text: string): string[] {
  if (file.endsWith('.html')) return [...new Set(htmlReferences(text))];
  if (file.endsWith('.css')) {
    const css = text.replace(CSS_COMMENT, '');
    const found = [
      ...[...css.matchAll(CSS_IMPORT), ...css.matchAll(CSS_URL)].map((match) => match[1]!),
      ...[...css.matchAll(CSS_QUOTED_PATH)].map((match) => match[2]!),
    ].map((value) => value.trim()).filter((value) => !isInlineUrl(value));
    return [...new Set(found)];
  }
  const info = ts.preProcessFile(text, true, true);
  return [
    ...info.importedFiles.map((ref) => ref.fileName),
    ...info.referencedFiles.map((ref) => ref.fileName),
    ...info.typeReferenceDirectives.map((ref) => ref.fileName),
  ];
}

const FORBIDDEN_FORMS: ReadonlyArray<readonly [reason: string, test: (text: string) => string | null]> = [
  ['import.meta.glob pulls in files nobody names', (text) => text.match(/import\.meta\.glob/)?.[0] ?? null],
  ['new URL(…, import.meta.url) names a file the import scan cannot see', (text) =>
    /new\s+URL\s*\(/.test(text) && /import\.meta\.url/.test(text) ? 'new URL(…) with import.meta.url' : null],
  ['require.resolve names a file the import scan cannot see', (text) => text.match(/require\.resolve/)?.[0] ?? null],
  ['a dynamic import() whose argument is not a plain string literal', (text) =>
    text.match(/\bimport\s*\(\s*(?!(['"])[^'"\n]*\1\s*[,)])[^)]{0,20}/)?.[0] ?? null],
  ['a @jsxImportSource pragma names a module the import scan cannot see', (text) => text.match(/@jsxImportSource/)?.[0] ?? null],
];

/**
 * Forms the TypeScript pre-processor does not report, forbidden by plain text match in `src/` (also
 * inside comments: simple and strict). `import.meta.hot` stays allowed.
 */
export function forbiddenForms(file: string, text: string): Violation[] {
  if (!file.startsWith('src/') || !/\.tsx?$/.test(file)) return [];
  return FORBIDDEN_FORMS.flatMap(([reason, find]) => {
    const found = find(text);
    return found === null ? [] : [{ file, specifier: found, reason }];
  });
}

export interface TreeEntry {
  path: string;
  kind: 'file' | 'dir' | 'symlink';
}

const SRC_FILE_KINDS = /\.(ts|tsx|css)$/;
const BUILT_DIRS = new Set(['node_modules', 'dist']);

/**
 * What may live in a folder of the package. `src/`: only `.ts`, `.tsx` and `.css` files (nothing
 * unread), and no `dist` or `node_modules` folder. All: no symlink. `entries` lists every path found.
 */
export function checkInventory(area: 'src' | 'demo' | 'c' | 'tools', entries: readonly TreeEntry[]): string[] {
  return entries.flatMap(({ path, kind }) => {
    const name = path.split('/').pop()!;
    if (kind === 'symlink') return [`${path}: a symlink`];
    if (area !== 'src') return [];
    if (kind === 'dir' && BUILT_DIRS.has(name)) return [`${path}: a ${name} folder must not exist in src/`];
    if (kind === 'file' && !SRC_FILE_KINDS.test(name)) return [`${path}: a file kind the guard does not read (only .ts, .tsx, .css)`];
    return [];
  });
}

/** The entry folder of a path under `src/` (`src/cube/x.ts` and `src/Cube` → `cube`), else null. */
function entryOf(path: string): string | null {
  const [top, entry] = path.toLowerCase().split('/');
  return top === 'src' && entry ? entry : null;
}

const isInside = (path: string, root: string): boolean => path.startsWith(`${root}/`);

/** Why a bare module is refused, in the words a reader of the failure needs. */
function bareReason(specifier: string): string {
  if (specifier.startsWith('node:')) return 'a Node builtin (node:*)';
  if (isBuiltin(specifier)) return 'a Node builtin';
  if (specifier.startsWith('@mind-entity/')) return 'another workspace package (@mind-entity/*)';
  return 'a bare module not on the allow-list';
}

/**
 * The import rule for one file of the package. `exportNames` are the specifiers the package
 * exports (`mind-faces/core`…): the demo may name those. A file of `c/` or `tools/` may name paths
 * inside its own folder and `src/`, and Node's builtins.
 */
export function checkFile(file: string, text: string, exportNames: readonly string[]): Violation[] {
  const isDemo = file.startsWith('demo/');
  const tooling = TOOLING.find((dir) => file.startsWith(`${dir}/`));
  const isTooling = tooling !== undefined;
  const roots = isDemo ? ['demo'] : isTooling ? [tooling, 'src'] : ['src'];
  const entry = entryOf(file);
  const bare = isDemo
    ? [...DEMO_MODULES, ...exportNames, ...(file === DEMO_CONFIG ? DEMO_CONFIG_MODULES : [])]
    : entry === 'react' ? REACT_ENTRY_MODULES : [];

  const violations: Violation[] = [];
  const refuse = (specifier: string, reason: string) => violations.push({ file, specifier, reason });

  violations.push(...forbiddenForms(file, text));
  for (const specifier of specifiersOf(file, text)) {
    const path = specifier.split(/[?#]/)[0]!;
    if (path.startsWith('/')) { refuse(specifier, 'an absolute path'); continue; }
    if (path.startsWith('.')) {
      const target = posix.normalize(posix.join(posix.dirname(file), path));
      if (!roots.some((root) => isInside(target, root))) {
        refuse(specifier, `a relative path that leaves ${roots.map((root) => `${root}/`).join(' and ')}`);
        continue;
      }
      const targetEntry = entryOf(target);
      if (entry !== null && targetEntry !== null && FORBIDDEN_ENTRIES[entry]?.includes(targetEntry)) {
        refuse(specifier, `the ${entry} entry importing the ${targetEntry} entry`);
      }
      continue;
    }
    if (isTooling && (path.startsWith('node:') || isBuiltin(path))) continue;
    if (!bare.includes(path)) refuse(specifier, bareReason(path));
  }
  return violations;
}

export interface Manifest {
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  imports?: unknown;
  exports?: Record<string, unknown>;
  /** pnpm writes these fields over the manifest it packs: the published `exports` point at the build. */
  publishConfig?: { exports?: Record<string, unknown> };
}

/** The one export outside `./src/`: the manifest itself, as tools read it (`mind-faces/package.json`). */
const MANIFEST_EXPORT = './package.json';

/** How many times `*` appears in a string. */
const stars = (text: string): number => text.split('*').length - 1;

/**
 * What the published manifest exports for a source target: a stylesheet as itself under `./dist/`, a
 * module as its declarations and its JS (types first: a resolver takes the first condition that matches).
 */
export function publishedTarget(source: string): string | { types: string; import: string } {
  if (source === MANIFEST_EXPORT) return source;
  const built = source.replace(/^\.\/src\//, './dist/');
  if (built.endsWith('.css')) return built;
  const base = built.replace(/\.tsx?$/, '');
  return { types: `${base}.d.ts`, import: `${base}.js` };
}

/** The published `exports` must name the same subpaths as `exports`, each the build of its source. */
function checkPublished(manifest: Manifest): string[] {
  const sources = manifest.exports ?? {};
  const published = manifest.publishConfig?.exports;
  if (!published || JSON.stringify(Object.keys(published)) !== JSON.stringify(Object.keys(sources))) {
    return [`publishConfig.exports must mirror exports, key for key: ${Object.keys(sources).join(', ') || '(none)'}`];
  }
  return Object.entries(sources).flatMap(([name, source]) => {
    if (typeof source !== 'string') return [];
    const expected = publishedTarget(source);
    return JSON.stringify(published[name]) === JSON.stringify(expected)
      ? [] : [`publishConfig.exports ${name} must be ${JSON.stringify(expected)}, not ${JSON.stringify(published[name])}`];
  });
}

/**
 * The manifest rule: no runtime or optional dependency, no `imports` field, React as the only peer,
 * every `exports` target a string path inside `./src/` that exists (a pattern: one `*` in its name and
 * its target, whose folder exists) but `./package.json`, the manifest as itself, and
 * `publishConfig.exports` the same subpaths on the build.
 */
export function checkManifest(manifest: Manifest, exists: (path: string) => boolean): string[] {
  const problems: string[] = [];
  const dependencies = Object.keys(manifest.dependencies ?? {});
  if (dependencies.length > 0) problems.push(`dependencies must be empty: ${dependencies.join(', ')}`);
  const optional = Object.keys(manifest.optionalDependencies ?? {});
  if (optional.length > 0) problems.push(`optionalDependencies must be empty: ${optional.join(', ')}`);
  if (manifest.imports !== undefined) problems.push('the imports field must not exist: it maps names the scan cannot see');
  const peers = Object.keys(manifest.peerDependencies ?? {});
  if (peers.length !== 1 || peers[0] !== 'react') {
    problems.push(`peerDependencies must hold only react: ${peers.join(', ') || '(none)'}`);
  }
  for (const [name, target] of Object.entries(manifest.exports ?? {})) {
    if (name === MANIFEST_EXPORT && target === MANIFEST_EXPORT) continue;
    if (typeof target !== 'string') problems.push(`export ${name} must be a plain string path, not ${JSON.stringify(target)}`);
    else if (!target.startsWith('./src/') || !posix.normalize(target).startsWith('src/')) {
      problems.push(`export ${name} must point inside ./src/: ${target}`);
    } else if (stars(name) > 0 || stars(target) > 0) {
      if (stars(name) !== 1 || stars(target) !== 1) problems.push(`export ${name} must have one * in its name and one in its target: ${target}`);
      else if (!exists(posix.dirname(target))) problems.push(`export ${name} points into a missing folder: ${target}`);
    } else if (!exists(target)) problems.push(`export ${name} points at a missing file: ${target}`);
  }
  problems.push(...checkPublished(manifest));
  return problems;
}

/** The specifiers the package exports (`./core` → `mind-faces/core`). */
export function exportNamesOf(packageName: string, manifest: Manifest): string[] {
  return Object.keys(manifest.exports ?? {}).map((key) => posix.join(packageName, key));
}
