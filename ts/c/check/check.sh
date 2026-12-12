#!/bin/sh
# Compiles c/mind_faces.h as C99 and as C++ with every warning an error, from two translation units,
# and runs the result: sh ts/c/check/check.sh
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
cc -std=c99 -Wall -Wextra -Wpedantic -Wshadow -Werror "$here/check_a.c" "$here/check_b.c" -o "$out/c"
"$out/c"
c++ -x c++ -Wall -Wextra -Wpedantic -Wshadow -Werror "$here/check_a.c" "$here/check_b.c" -o "$out/cxx"
"$out/cxx"
echo "mind_faces.h: C99 and C++ clean"
