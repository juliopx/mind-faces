#!/bin/sh
# The repository's one check: what a pull request must pass, the same here and in CI.
#
#   cd ts && pnpm install && pnpm check      (or: sh scripts/check.sh from anywhere)
#
# It runs, cheapest first, and stops at the first failure with what to do about it:
#   1. the TypeScript typecheck;
#   2. the npm package (scripts/check-package.sh): built, packed, linted (publint, attw), installed
#      into an empty project and imported under plain Node and type-checked there, and the web
#      examples (examples/react-vite, examples/vanilla) type-checked and built with Vite against it;
#   3. the generated files are fresh: the C header and the motion parity table (ts/c/*.ts), and the
#      cube's mesh (c/host/make_cube_mesh.py), are rendered again and compared with what is committed;
#   4. the generated header compiles as C99 and C++ with every warning an error;
#   5. the C engine's host tests (with the TS↔C motion parity replay) and the desktop library's tests;
#      with cmake installed, the CMake package (scripts/check-cmake.sh): examples/desktop-c built through
#      FetchContent and against an installed copy (find_package), and run;
#   6. the C renderer's golden images (ts/tools/goldens.ts);
#   7. the Vitest suite;
#   8. the avatar bake is fresh (ts/tools/avatar-bake.ts, the slowest step, about two minutes);
#   9. the accessory bake is fresh and passes its checks (ts/tools/accessory-bake.ts, a few seconds).
#
# Needs Node and pnpm (ts/package.json's packageManager), a C99 and a C++ compiler, make and
# python3; cmake is optional (its step is skipped without it). macOS and Linux. The ESP-IDF example
# (examples/esp32-lvgl) builds only in CI.
set -eu

ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
TS="$ROOT/ts"
STARTED=$(date +%s)

# fresh_cube_mesh's scratch folder, removed however the check ends (an interrupt included).
CUBE_SCRATCH=""
trap 'rm -rf "$CUBE_SCRATCH"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

fail() {
    printf '\ncheck: FAILED: %s\n' "$1" >&2
    shift
    for line in "$@"; do printf '       %s\n' "$line" >&2; done
    exit 1
}

# step <name> <what to do when it fails> <command...>
step() {
    name=$1 hint=$2
    shift 2
    printf '\n== %s\n' "$name"
    began=$(date +%s)
    if "$@"; then
        printf -- '-- %s: ok (%ss)\n' "$name" $(($(date +%s) - began))
    else
        fail "$name (exit $?)" "$hint"
    fi
}

for tool in node npm pnpm tar cc c++ make python3; do
    command -v "$tool" >/dev/null 2>&1 || fail "$tool is not installed" "See CONTRIBUTING.md, \"Setup\"."
done
[ -x "$TS/node_modules/.bin/tsx" ] || fail "the TypeScript dependencies are missing" "Run: cd ts && pnpm install"

# The cube's mesh, rendered aside: the generator writes ../src/mc_mesh_cube.c next to its own folder.
fresh_cube_mesh() {
    CUBE_SCRATCH=$(mktemp -d)
    mkdir "$CUBE_SCRATCH/host" "$CUBE_SCRATCH/src"
    cp "$ROOT/c/host/make_cube_mesh.py" "$CUBE_SCRATCH/host/"
    python3 "$CUBE_SCRATCH/host/make_cube_mesh.py" 2 >/dev/null
    if cmp -s "$CUBE_SCRATCH/src/mc_mesh_cube.c" "$ROOT/c/src/mc_mesh_cube.c"; then rc=0; else rc=1; fi
    rm -rf "$CUBE_SCRATCH"
    CUBE_SCRATCH=""
    return $rc
}

host_tests() { make -C "$ROOT/c/host" && "$ROOT/c/host/cubo_host" test; }

step "typecheck" "Fix the type errors above (cd ts && pnpm typecheck)." \
    sh -c 'cd "$1" && pnpm -s typecheck' sh "$TS"
step "npm package: pack, publint, attw, install, import, and the web examples" \
    "See the failure above (cd ts && pnpm check:package): the tarball, its manifest, what it exports or an example." \
    sh "$ROOT/scripts/check-package.sh"
step "generated: C header and motion parity table" \
    "Run c/host/sync_faces.sh and commit ts/c/mind_faces.h, c/src/mind_faces.h and c/host/motion_parity.txt." \
    "$ROOT/c/host/sync_faces.sh" --check
step "generated: the cube's mesh" \
    "Run 'python3 host/make_cube_mesh.py 2' from c/ and commit c/src/mc_mesh_cube.c (never edit it by hand)." \
    fresh_cube_mesh
step "generated header compiles as C99 and C++" "Fix ts/c/generate.ts (or the check in ts/c/check/), then run c/host/sync_faces.sh." \
    sh "$TS/c/check/check.sh"
step "C engine: host tests and TS-C motion parity" "See the failing checks above (c/host/tests.c)." \
    host_tests
step "C desktop library: tests" "See the failing checks above (c/desktop/tests/)." \
    make -C "$ROOT/c/desktop" test
if command -v cmake >/dev/null 2>&1; then
    step "C: the CMake package and examples/desktop-c" "See the failure above (sh scripts/check-cmake.sh)." \
        sh "$ROOT/scripts/check-cmake.sh"
else
    printf '\n== C: the CMake package and examples/desktop-c\n-- skipped: cmake is not installed (CI runs this step)\n'
fi
step "C renderer: golden images" \
    "Open the diff images named above. If the change is meant, run 'pnpm goldens:update' in ts/ and commit c/host/goldens/." \
    sh -c 'cd "$1" && pnpm -s goldens' sh "$TS"
step "TypeScript: Vitest suite" "See the failing tests above (cd ts && pnpm test)." \
    sh -c 'cd "$1" && pnpm -s test' sh "$TS"
step "generated: the avatar bake" "Run 'pnpm bake:avatar' in ts/ and commit the outputs it lists." \
    sh -c 'cd "$1" && pnpm -s bake:avatar --check' sh "$TS"
step "generated: the accessory bake" "Run 'pnpm bake:accessories' in ts/ and commit the outputs it lists; a failed check names the accessory and the shape." \
    sh -c 'cd "$1" && pnpm -s bake:accessories --check' sh "$TS"

printf '\ncheck: all passed in %ss\n' $(($(date +%s) - STARTED))
