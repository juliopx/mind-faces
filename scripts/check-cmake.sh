#!/bin/sh
# The C engine as CMake projects use it (a step of scripts/check.sh), when cmake is installed:
#   1. examples/desktop-c through FetchContent on this checkout: built, run, and its PPM checked;
#   2. c/ as the top-level project: the desktop library installed into a temporary prefix, then the
#      same example built against it with find_package(mind_faces), run and checked.
# The ESP-IDF example (examples/esp32-lvgl) builds only in CI (.github/workflows/check.yml).
set -eu

ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

fail() {
    printf 'check-cmake: %s\n' "$1" >&2
    exit 1
}

# run_example <build dir>: the face written, a 96 x 96 binary PPM.
run_example() {
    "$1/face_to_ppm" "$1/face.ppm" 96
    [ "$(head -c 2 "$1/face.ppm")" = "P6" ] || fail "$1/face.ppm is not a binary PPM"
    [ "$(wc -c <"$1/face.ppm" | tr -d ' ')" -eq $((13 + 96 * 96 * 3)) ] || fail "$1/face.ppm is not 96 x 96"
}

quiet() {
    log="$WORK/log.txt"
    if ! "$@" >"$log" 2>&1; then
        cat "$log" >&2
        fail "failed: $*"
    fi
}

EXAMPLE="$ROOT/examples/desktop-c"
quiet cmake -S "$EXAMPLE" -B "$WORK/fetch" -DCMAKE_BUILD_TYPE=Release
quiet cmake --build "$WORK/fetch" --parallel 2
run_example "$WORK/fetch"
printf 'desktop-c: built with FetchContent on this checkout, face written\n'

quiet cmake -S "$ROOT/c" -B "$WORK/lib" -DCMAKE_BUILD_TYPE=Release -DMIND_FACES_TESTS=OFF -DMIND_FACES_EXAMPLES=OFF
quiet cmake --build "$WORK/lib" --parallel 2
quiet cmake --install "$WORK/lib" --prefix "$WORK/prefix"
[ -f "$WORK/prefix/lib/cmake/mind_faces/mind_faces-config.cmake" ] || fail "the install has no mind_faces-config.cmake"
quiet cmake -S "$EXAMPLE" -B "$WORK/package" -DCMAKE_BUILD_TYPE=Release -DMIND_FACES_FROM_PACKAGE=ON \
    -DCMAKE_PREFIX_PATH="$WORK/prefix"
quiet cmake --build "$WORK/package" --parallel 2
run_example "$WORK/package"
printf 'desktop-c: built against the installed package (find_package(mind_faces)), face written\n'
