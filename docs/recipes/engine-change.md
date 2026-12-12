# Change the C engine

The C engine is a hand-written port of the TypeScript face, sharing its numbers through a generated
header. A change to how the face moves or looks is made in both halves, in one pull request.

## Where the work goes

```text
What are you changing?
├── A shared number or table (timings, sizes, colours, shapes)
│     → ts/src/** only, then c/host/sync_faces.sh: the C reads it from the header
├── Motion (turns, wobble, jiggle, spin, breath, blinks)
│     → ts/src/cube/** or ts/src/core/** AND c/src/mc_anim.c (and mc_avatar.c for shapes)
├── Drawing (renderer, shading, outline, glyphs)
│     → the web renderer (ts/src/avatar/**, ts/src/cube/cubeDrawings.ts) AND c/src/mc_render.c,
│       mc_mesh.c, mc_glyph.c
├── The C side only (speed, memory, the LVGL glue c/src/mind_cubo_lvgl.c, the desktop API in c/desktop/)
│     → c/ only; behaviour must not change, and the goldens prove it
└── A mesh → never by hand: pnpm bake:avatar (shapes) or python3 host/make_cube_mesh.py 2 from c/ (the cube)
```

## The engine's constraints

Portable C99, no dependencies and no heap allocation in the engine ([`c/README.md`](../../c/README.md));
the host build has strict warnings (`c/host/Makefile`); the desktop library builds with clang or GCC
and keeps its symbol prefixes ([`c/desktop/README.md`](../../c/desktop/README.md), "Build"). Random
numbers come from the seeded stream in the same order as the TypeScript, or the parity replay drifts
([`design.md`](../design.md), "One engine, two implementations").

## Prove it

1. **Test first** in the half you change: `c/host/tests.c` (engine), `c/desktop/tests/` (desktop library),
   `ts/test/` (TypeScript).
2. **Parity.** A motion change regenerates the parity table (`c/host/sync_faces.sh` writes
   `c/host/motion_parity.txt` from `ts/c/parity.ts`) and the C must agree with every row:
   `make -C c/host && c/host/cubo_host test`. A row that disagrees is the C port falling behind; never
   loosen the tolerance to pass.
3. **Desktop:** `make -C c/desktop test`.
4. **Golden images:** `pnpm goldens` in `ts/`. A C-only change leaves them as they are. A meant visual
   change: `pnpm goldens:update`, open every changed sheet, and say what changed in the pull request
   ([`CONTRIBUTING.md`](../../CONTRIBUTING.md), "Golden images").
5. **The whole check:** `pnpm check`. The ESP-IDF example builds only in CI.

## Measure

A change that may cost time or memory gets numbers before and after, in the pull request:

- **Desktop:** `make -C c/desktop bench` (ms per frame at several sizes) and `make -C c/desktop sizing`.
- **The ESP32-S3:** `c/bench_s3` is an ESP-IDF project that prints the ms per frame of each scene and
  shape on one core and on two (its `CMakeLists.txt` header has the `idf.py` line). It needs the board
  and ESP-IDF; without them, say "not measured on the S3" in the pull request, and a maintainer runs it.

## When to ask the maintainer

- The parity replay disagrees and the cause is in the TypeScript, not the port.
- The change needs heap allocation, a dependency, or a new public C function (a public API change).
- A golden image changes and the change was not meant to be visual.

## Pitfalls

- Fixing the C and leaving the TypeScript (or the reverse).
- Regenerating the goldens to hide a drift.
- Editing `c/src/mind_faces.h` or a mesh file by hand.
- Drawing a random number in a different order from the TypeScript.
