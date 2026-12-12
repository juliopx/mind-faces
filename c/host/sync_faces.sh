#!/bin/sh
# src/mind_faces.h is generated from the TypeScript library in ../ts (ts/c/generate.ts): it is never
# edited by hand. Change the TypeScript, then run this script, and commit ts/c/mind_faces.h and
# c/src/mind_faces.h together. The C half keeps its own copy so that c/ builds alone (as an ESP-IDF
# component or a desktop library) without Node.
#
#   c/host/sync_faces.sh           regenerates ts/c/mind_faces.h and copies it to c/src/mind_faces.h
#   c/host/sync_faces.sh --check   writes nothing: renders the header aside and exits 1 when either
#                                  committed copy differs from it
#
# It does the same for the motion parity table (ts/c/parity.ts → c/host/motion_parity.txt), the seeded
# frames the host tests replay to keep the C motion in step with the library's.
#
# Needs Node and the TypeScript half's dependencies (`pnpm install` in ts/).
set -eu
# The real folder (pwd -P): a project that reaches c/ through a symlink (the watch's components/mind_cubo)
# would otherwise look for ../../ts next to the link.
HERE=$(cd "$(dirname "$0")" && pwd -P)
TS=$(cd "$HERE/../../ts" && pwd)
TSX="$TS/node_modules/.bin/tsx"
TS_HEADER="$TS/c/mind_faces.h"
C_HEADER="$HERE/../src/mind_faces.h"
PARITY="$HERE/motion_parity.txt"
[ -x "$TSX" ] || { echo "sync_faces: $TSX is missing: run pnpm install in ts/" >&2; exit 2; }

case "${1:-}" in
--check)
    out=$(mktemp -d)
    trap 'rm -rf "$out"' EXIT
    (cd "$TS" && "$TSX" c/cli.ts "$out/mind_faces.h" >/dev/null)
    (cd "$TS" && "$TSX" c/parity-cli.ts "$out/motion_parity.txt" >/dev/null)
    stale=0
    if ! cmp -s "$out/motion_parity.txt" "$PARITY"; then
        echo "sync_faces: $PARITY is stale (run c/host/sync_faces.sh and commit it)" >&2
        stale=1
    fi
    for copy in "$TS_HEADER" "$C_HEADER"; do
        if ! cmp -s "$out/mind_faces.h" "$copy"; then
            echo "sync_faces: $copy is stale (run c/host/sync_faces.sh and commit it)" >&2
            stale=1
        fi
    done
    [ "$stale" -eq 0 ] || exit 1
    echo "sync_faces: ts/c/mind_faces.h, c/src/mind_faces.h and c/host/motion_parity.txt are up to date"
    ;;
"")
    (cd "$TS" && "$TSX" c/cli.ts >/dev/null)
    cp "$TS_HEADER" "$C_HEADER"
    (cd "$TS" && "$TSX" c/parity-cli.ts "$PARITY" >/dev/null)
    echo "sync_faces: regenerated ts/c/mind_faces.h, copied it to c/src/mind_faces.h, and wrote c/host/motion_parity.txt"
    ;;
*)
    echo "usage: $0 [--check]" >&2
    exit 2
    ;;
esac
