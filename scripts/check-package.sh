#!/bin/sh
# The npm package's check (`pnpm check:package` in ts/, a step of scripts/check.sh): the tarball that
# `pnpm pack` makes, the one `pnpm publish` would upload, as someone who installs it gets it.
#
# It runs, in order, and stops at the first failure:
#   1. pnpm pack (its prepack hook builds dist/ from scratch: ts/tools/build.ts);
#   2. the tarball's contents: the build, README, LICENSE and NOTICE, and no sources, tests, demo,
#      tools, goldens or maps;
#   3. publint, strict, on the tarball;
#   4. Are the Types Wrong (attw) on the tarball, as an ES-module-only package;
#   5. the tarball installed with npm into an empty project: every entry but React imported under plain
#      Node with React absent, then React added and its entry imported too;
#   6. a small TypeScript file type-checked against the installed package, with Node's resolution and
#      with a bundler's, the package's declarations included (no skipLibCheck);
#   7. the web examples (examples/react-vite, examples/vanilla) against the installed package: each
#      type-checked with its own tsconfig and built with Vite.
#
# Needs no network: the package has no dependency, and React, its types, TypeScript, Vite and its React
# plugin come from ts/node_modules.
set -eu

ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
TS="$ROOT/ts"
BIN="$TS/node_modules/.bin"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

fail() {
    printf 'check-package: %s\n' "$1" >&2
    exit 1
}

# 1. The tarball.
(cd "$TS" && pnpm -s pack --pack-destination "$WORK" >/dev/null)
set -- "$WORK"/mind-faces-*.tgz
[ -f "$1" ] || fail "pnpm pack made no tarball in $WORK"
TARBALL=$1
printf 'tarball: %s (%s bytes)\n' "$(basename "$TARBALL")" "$(wc -c <"$TARBALL" | tr -d ' ')"

# 2. What is in it.
tar -tzf "$TARBALL" | sed 's#^package/##' | sort >"$WORK/files.txt"
unwanted=$(grep -E '^(src|test|demo|tools|c|node_modules)/|goldens|\.test\.|\.map$|^tsconfig|^vitest|^pnpm-lock' "$WORK/files.txt" || true)
[ -z "$unwanted" ] || fail "the tarball holds files that are not the package's: $(echo "$unwanted" | tr '\n' ' ')"
for wanted in package.json README.md LICENSE NOTICE dist/react/face.css \
    dist/avatar/meshes/cubo.js dist/avatar/meshes/cubo.d.ts dist/avatar/meshes/topology.js \
    dist/avatar/accessories/copa.js dist/avatar/accessories/copa.d.ts \
    dist/avatar/lean.js dist/avatar/lean.d.ts; do
    grep -qx "$wanted" "$WORK/files.txt" || fail "the tarball lacks $wanted"
done
for entry in avatar catalogue core cube react; do
    for kind in js d.ts; do
        grep -qx "dist/$entry/index.$kind" "$WORK/files.txt" || fail "the tarball lacks dist/$entry/index.$kind"
    done
done
printf 'contents: %s files, nothing unwanted\n' "$(wc -l <"$WORK/files.txt" | tr -d ' ')"

# 3 and 4. The linters.
# attw's table is long: it is shown only when attw fails.
"$BIN/publint" run "$TARBALL" --strict
if attw_report=$("$BIN/attw" "$TARBALL" --profile esm-only --no-definitely-typed --format table-flipped \
    --exclude-entrypoints ./face.css ./package.json --include-entrypoints ./avatar/meshes/cubo ./avatar/meshes/topology 2>&1); then
    printf 'attw: every entry resolves to its types and its ES module (Node 16+ and bundlers)\n'
else
    printf '%s\n' "$attw_report" >&2
    fail "attw found a problem in the package's types"
fi

# 5. Installed, under plain Node.
APP="$WORK/app"
mkdir "$APP"
printf '{ "name": "smoke", "private": true, "type": "module" }\n' >"$APP/package.json"
(cd "$APP" && npm install --offline --no-audit --no-fund --ignore-scripts --loglevel=error "$TARBALL" >/dev/null)

cat >"$APP/plain.mjs" <<'EOF'
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const core = await import('mind-faces/core');
const catalogue = await import('mind-faces/catalogue');
const cube = await import('mind-faces/cube');
const avatar = await import('mind-faces/avatar');
const lean = await import('mind-faces/avatar/lean');
assert.equal(core.resolveGlyph('alegria').length > 0, true);
assert.equal(catalogue.DEFAULT_EXPRESSIONS.length > 0, true);
assert.equal(typeof cube.faceLoop, 'function');
assert.equal(typeof avatar.AvatarView, 'function');
// One shape's mesh through the lean loader, and any shape's through the full one.
const cubo = await lean.createAvatarMeshLoader({ cubo: () => import('mind-faces/avatar/meshes/cubo') }).load('cubo');
assert.equal(cubo.id, 'cubo');
assert.equal((await avatar.createAvatarMeshLoader().load('nube')).id, 'nube');
assert.equal(existsSync(fileURLToPath(import.meta.resolve('mind-faces/face.css'))), true);
// The manifest, for tools that read the version.
const { default: manifest } = await import('mind-faces/package.json', { with: { type: 'json' } });
assert.equal(manifest.name, 'mind-faces');
// React is not installed: its entry, and only its entry, cannot load.
await assert.rejects(import('mind-faces/react'), { code: 'ERR_MODULE_NOT_FOUND' });
console.log('node: core, catalogue, cube, avatar, avatar/lean and a mesh load without React');
EOF
(cd "$APP" && node plain.mjs)

for module in react @types/react; do
    [ -e "$TS/node_modules/$module" ] || fail "ts/node_modules/$module is missing (pnpm install)"
done
mkdir -p "$APP/node_modules/@types"
ln -s "$TS/node_modules/react" "$APP/node_modules/react"
ln -s "$TS/node_modules/@types/react" "$APP/node_modules/@types/react"
cat >"$APP/react.mjs" <<'EOF'
import assert from 'node:assert/strict';
const react = await import('mind-faces/react');
assert.equal(typeof react.Face, 'function');
console.log('node: react loads once React is installed');
EOF
(cd "$APP" && node react.mjs)

# 6. Its types, as a TypeScript project sees them.
cat >"$APP/smoke.ts" <<'EOF'
import { AvatarView, createAvatarMeshLoader, type AvatarViewOptions } from 'mind-faces/avatar';
import { AvatarView as LeanAvatarView, createAvatarMeshLoader as createLeanMeshLoader } from 'mind-faces/avatar/lean';
import { MESH } from 'mind-faces/avatar/meshes/cubo';
import { DEFAULT_EXPRESSIONS } from 'mind-faces/catalogue';
import { DEFAULT_PALETTE, resolveGlyph, type FaceState } from 'mind-faces/core';
import { faceLoop, notifyFaceState } from 'mind-faces/cube';
import { Face, type FaceProps } from 'mind-faces/react';
import 'mind-faces/face.css';

declare const box: HTMLElement;
const state: FaceState = 'idle';
const options: AvatarViewOptions = { shape: 'cubo', state, glyph: resolveGlyph('calma'), size: 'lg', palette: DEFAULT_PALETTE };
const view = new AvatarView(box, options);
const rig = faceLoop().register({ face: box, head: box, renderer: view }, { size: 'lg', layout: 'parts', knocked: false });
rig.unregister();
notifyFaceState();
const meshes = createLeanMeshLoader({ cubo: () => import('mind-faces/avatar/meshes/cubo') });
new LeanAvatarView(box, { ...options, env: { meshes } });
// @ts-expect-error the lean view needs its mesh loader
new LeanAvatarView(box, options);
const all = createAvatarMeshLoader();
const props: FaceProps = { emotion: DEFAULT_EXPRESSIONS[0]?.name ?? 'calma', size: 'lg' };
export const used = [all, props, Face, MESH.vertices satisfies number];
EOF
cat >"$APP/tsconfig.node.json" <<'EOF'
{ "compilerOptions": { "module": "NodeNext", "moduleResolution": "NodeNext", "target": "ES2022",
  "lib": ["ES2022", "DOM"], "types": [], "strict": true, "noEmit": true, "skipLibCheck": false },
  "files": ["smoke.ts"] }
EOF
cat >"$APP/tsconfig.bundler.json" <<'EOF'
{ "compilerOptions": { "module": "ESNext", "moduleResolution": "Bundler", "target": "ES2022",
  "lib": ["ES2022", "DOM"], "types": [], "strict": true, "noEmit": true, "skipLibCheck": false },
  "files": ["smoke.ts"] }
EOF
for resolution in node bundler; do
    "$BIN/tsc" -p "$APP/tsconfig.$resolution.json" || fail "the installed package does not type-check with $resolution resolution"
done
printf 'types: the installed package type-checks with Node and bundler resolution\n'

# 7. The web examples, as someone who copies one gets it: its sources and config, the installed package,
#    and the tools from ts/node_modules (each example names the same ones in its package.json).
for example in react-vite vanilla; do
    COPY="$WORK/examples/$example"
    mkdir -p "$COPY/node_modules/@types" "$COPY/node_modules/@vitejs"
    (cd "$ROOT/examples/$example" && tar -cf - --exclude node_modules --exclude dist .) | (cd "$COPY" && tar -xf -)
    ln -s "$APP/node_modules/mind-faces" "$COPY/node_modules/mind-faces"
    for module in react react-dom @types/react @types/react-dom @vitejs/plugin-react typescript vite; do
        [ -e "$TS/node_modules/$module" ] || fail "ts/node_modules/$module is missing (pnpm install)"
        ln -s "$TS/node_modules/$module" "$COPY/node_modules/$module"
    done
    (cd "$COPY" && "$BIN/tsc" -p tsconfig.json) || fail "examples/$example does not type-check against the package"
    (cd "$COPY" && "$BIN/vite" build --logLevel error) || fail "examples/$example does not build with Vite"
    printf 'examples/%s: type-checks and builds against the installed package\n' "$example"
done
