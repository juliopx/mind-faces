#!/bin/sh
# Verifies mind_cubo against the web's CSS cube, pixel by pixel, on the host.
#
#   c/host/verify.sh <out-dir>        (after `pnpm install` in ts/)
#
# The web no longer draws the CSS cube (removed from the library on 2026-12-11: the web draws every
# face with the avatar engine). It stays the reference of mind_cubo's hand-built cube, frozen: the
# library as it was at CUBE_REF, the last commit that had it, read with `git archive`.
#
# 0. checks that src/mind_faces.h is the library's current header (host/sync_faces.sh --check);
# 1. bundles CUBE_REF's cube (ts/src/cube and ts/src/core, read-only) with ts/'s esbuild;
# 2. builds two reference pages from cases.txt (CubeView itself, one cell per case; one with the
#    blur filters stripped — the only intended difference) and screenshots them with
#    headless Chromium (Playwright's build), device scale 1;
# 3. renders the same cases with the C renderer (host build, -Wall -Wextra) and runs its tests;
# 4. compares: per-case side-by-side PNGs [web no-blur | C | |diff| x4 | web as shipped] in
#    <out-dir>/cmp, metrics in <out-dir>/metrics.txt, glyph montages, motion sheets in <out-dir>/seq.
# No service is started; nothing in ts/ is written.
set -eu
# The real folder (pwd -P): a project that reaches c/ through a symlink (the watch's components/mind_cubo)
# would otherwise look for ../../ts next to the link.
HERE=$(cd "$(dirname "$0")" && pwd -P)
OUT=$(mkdir -p "$1" && cd "$1" && pwd)
MF=$(cd "$HERE/../../ts" && pwd)
CUBE_REF=${CUBE_REF:-86414c2589c8b736c33045f055cacfb511d6aa8f}
CHROME=${CHROME:-$(ls -d "$HOME"/Library/Caches/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-*/chrome-headless-shell | tail -1)}
ESBUILD=${ESBUILD:-$(ls -d "$MF"/node_modules/.pnpm/esbuild@*/node_modules/esbuild/bin/esbuild | tail -1)}
"$HERE/sync_faces.sh" --check

REF="$OUT/cube-ref"
rm -rf "$REF" && mkdir -p "$REF"
git -C "$HERE/../.." archive "$CUBE_REF" ts/src | tar -x -C "$REF"
cat > "$OUT/entry.ts" <<TS
import { CubeView, featureOf, pastelOf } from '$REF/ts/src/cube/index.ts';
import { BREATH_AMP_EM, BREATH_HARMONIC_EM, SACCADE_RANGE_EM } from '$REF/ts/src/core/index.ts';
(window as any).Cube = { CubeView, featureOf, pastelOf, BREATH_MAX_EM: BREATH_AMP_EM + BREATH_HARMONIC_EM, SACCADE_RANGE_EM };
TS
(cd "$MF" && "$ESBUILD" "$OUT/entry.ts" --bundle --format=iife --outfile="$OUT/cube.bundle.js" \
    --define:import.meta.hot=undefined --log-level=warning)
export MIND_FACES_TS="$REF/ts" CUBE_BUNDLE="$OUT/cube.bundle.js"
for mode in noblur blur; do
    node "$HERE/web/make_page.js" "$HERE/cases.txt" "$OUT/ref_$mode.html" "$mode" 346
    "$CHROME" --headless --disable-gpu --hide-scrollbars --force-device-scale-factor=1 --window-size=2768,4844 \
        --default-background-color=000000ff --virtual-time-budget=3000 --user-data-dir="$OUT/chrome-profile" \
        --screenshot="$OUT/web_$mode.png" "file://$OUT/ref_$mode.html" >/dev/null 2>&1
done
rm -rf "$OUT/chrome-profile"

(cd "$HERE" && make -s cubo_host)
"$HERE/cubo_host" test
mkdir -p "$OUT/c" "$OUT/seq"
"$HERE/cubo_host" cases "$HERE/cases.txt" "$OUT/c" 346
"$HERE/cubo_host" seq "$OUT/seq"
"$HERE/cubo_host" bench 346 300
node "$HERE/web/compare.js" "$OUT" > "$OUT/metrics.txt"
for i in 0 1 2 3; do node "$HERE/web/montage.js" "$OUT" '^g_' "montage_glyphs_$i.png" 4 "$((i * 20)):$((i * 20 + 20))"; done
node "$HERE/web/montage.js" "$OUT" '^(turn|tilt|mouth|eyes|look|breath)' montage_poses.png 4
grep -E "^(case|MEAN)" "$OUT/metrics.txt"
echo "comparisons: $OUT/cmp/*.png, montages: $OUT/montage_*.png, motion: $OUT/seq/*.png"
