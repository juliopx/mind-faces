import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * One version for the repository: the npm package's (ts/package.json) is also the ESP-IDF component's
 * (c/idf_component.yml), the CMake package's (c/CMakeLists.txt, c/desktop/CMakeLists.txt), the tag
 * the desktop example fetches, the component version the ESP-IDF example asks for, the npm version the
 * web examples install and the versions c/README.md shows. release-please
 * (release-please-config.json) bumps them together: each line it rewrites carries
 * `x-release-please-version` and is listed in its extra-files.
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');

const VERSION = (JSON.parse(read('ts/package.json')) as { version: string }).version;

interface ReleaseConfig {
  packages: Record<string, { 'release-type': string; 'extra-files'?: Array<string | { type: string; path: string; jsonpath?: string }> }>;
}
const CONFIG = JSON.parse(read('release-please-config.json')) as ReleaseConfig;
const MANIFEST = JSON.parse(read('.release-please-manifest.json')) as Record<string, string>;

/** The files whose annotated line release-please rewrites, and how the version reads there. */
const ANNOTATED: Array<[path: string, pattern: RegExp]> = [
  ['c/idf_component.yml', /^version: "([^"]+)" # x-release-please-version$/m],
  ['c/CMakeLists.txt', /project\(mind_faces VERSION (\S+) LANGUAGES C\) # x-release-please-version$/m],
  ['c/desktop/CMakeLists.txt', /project\(mind_face VERSION (\S+) LANGUAGES C\) # x-release-please-version$/m],
  ['c/README.md', /add-dependency "juliopx\/mind_faces\^([^"]+)" # x-release-please-version$/m],
  ['c/README.md', /GIT_TAG v(\S+) # x-release-please-version$/m],
  ['examples/desktop-c/CMakeLists.txt', /GIT_TAG v(\S+) # x-release-please-version$/m],
  ['examples/esp32-lvgl/main/idf_component.yml', /^ {4}version: "\^([^"]+)" # x-release-please-version$/m],
];

describe('the release version', () => {
  const root = CONFIG.packages['.'];

  it('is one package, the repository, whose manifest holds the npm package version', () => {
    expect(Object.keys(CONFIG.packages)).toEqual(['.']);
    expect(MANIFEST).toEqual({ '.': VERSION });
    expect(root?.['extra-files']).toContainEqual({ type: 'json', path: 'ts/package.json', jsonpath: '$.version' });
  });

  it.each(['react-vite', 'vanilla'])('is the npm version the %s example installs, in a file release-please bumps', (name) => {
    const path = `examples/${name}/package.json`;
    const manifest = JSON.parse(read(path)) as { dependencies: Record<string, string> };
    expect(manifest.dependencies['mind-faces']).toBe(VERSION);
    expect(root?.['extra-files']).toContainEqual({ type: 'json', path, jsonpath: "$.dependencies['mind-faces']" });
  });

  it.each(ANNOTATED)('is the npm package version in %s, on a line release-please bumps', (path, pattern) => {
    const match = pattern.exec(read(path));
    expect(match?.[1]).toBe(VERSION);
    expect(root?.['extra-files']).toContainEqual({ type: 'generic', path });
  });
});
