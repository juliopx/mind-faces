# mind-faces

Mind's animated faces. The face is a soft body (Mind's is a small rounded cube; there are 14 shapes) with
eyes and a mouth. It changes colour with its state (idle, thinking, speaking…), shows expressions, blinks, breathes,
looks around and moves its mouth with the words it speaks.

**Live demo:** <https://juliopx.github.io/mind-faces/> — every avatar shape in every state, the colour picker and
the performance overlay (`?bench` runs the scripted minute). Publish it with `ts/tools/publish-demo.sh` from a clean `main`
(it commits the built page to the `gh-pages` branch).

This repository holds two implementations of the same face:

- **`ts/`**: the web library, in TypeScript. The expression catalogue, the face's motion, the avatar
  renderer for the browser (WebGPU, else WebGL2, else each shape's flat silhouette) and a React component.
  It is also the source of the numbers both halves share.
- **`c/`**: the C engine, `mind_cubo`. A portable C99 software renderer with no dependencies and no
  heap allocation, ported from the web cube. It runs on microcontrollers (an ESP-IDF component, used
  by Mind's ESP32-S3 watch) and, as the `mind_face` library in `c/desktop/`, inside desktop apps that
  upload its RGBA frames to their own texture (Metal, Vulkan, OpenGL).

## Layout

```
ts/                  the TypeScript library (package `mind-faces`)
  src/               entries: avatar, catalogue, core, cube, react (+ face.css)
  demo/              a Vite page that draws the face with the library alone
  c/                 generate.ts: writes the shared numbers as a C header (c/mind_faces.h)
  tools/             avatar-bake.ts: bakes the avatar shapes into meshes (web, C) and silhouettes;
                     goldens.ts: the C renderer's golden images
  test/              Vitest suites, including the isolation guard
c/                   the C engine (mind_cubo): see c/README.md
  include/, src/     the engine; src/mind_faces.h and src/mc_mesh_shapes{.h,_l3.c,_l4.c} are generated from ts/ (never edit them)
  CMakeLists.txt     the ESP-IDF component (idf_component.yml: juliopx/mind_faces) and, outside ESP-IDF, the CMake package
  host/              host build and tests (cubo_host), header sync, golden images, pixel comparison with the web
  desktop/           mind_face, the desktop library: see c/desktop/README.md
  bench_s3/          on-device benchmark for the ESP32-S3 (ESP-IDF project)
examples/            react-vite, vanilla, esp32-lvgl and desktop-c: small apps that use the library
scripts/check.sh     the one check (pnpm check in ts/), also run by CI
AGENTS.md            what a coding agent needs first (CLAUDE.md imports it)
docs/                design.md (how the bodies and the motion work), recipes/ (a shape, an emotion, the C engine), review.md
```

## The TypeScript half

Needs Node and pnpm. Everything runs in `ts/`:

```sh
cd ts
pnpm install
pnpm typecheck          # tsc --noEmit over src, tests, demo and the generator
pnpm test               # vitest run
pnpm demo               # the demo page on http://localhost:5180
pnpm generate:c         # rewrites ts/c/mind_faces.h
pnpm goldens            # the C renderer against its golden images (pnpm goldens:update rewrites them)
pnpm build              # dist/: the npm package's ES modules and declarations
pnpm check              # the whole check, TypeScript and C: what a pull request must pass
```

It will be published on npm as `mind-faces` with its first release (`npm install mind-faces`; React only
for `mind-faces/react`).
How to install it and use it on a page, the entries and the isolation rules: [`ts/README.md`](ts/README.md).

## The C half

Needs a C99 compiler and make. No other dependency.

```sh
cd c/host && make && ./cubo_host test     # the engine's host tests
cd c/desktop && make test                 # the desktop library's tests
```

The desktop library (build with make or CMake, the API, the Metal and PNG examples):
[`c/desktop/README.md`](c/desktop/README.md). The ESP-IDF component is `c/` itself, which will be
published on the ESP Component Registry as `juliopx/mind_faces` (consumers write `REQUIRES mind_faces`);
outside ESP-IDF the same folder is a CMake project with the target `mind_faces::mind_faces`
(`FetchContent`, `add_subdirectory` or `find_package`). Both: [`c/README.md`](c/README.md). The benchmark in
`c/bench_s3` pulls the component and LVGL through `c/bench_s3/main/idf_component.yml`.

## Examples

Each folder of [`examples/`](examples) is a small app with a README:

- [`react-vite`](examples/react-vite): the `Face` React component in a Vite app;
- [`vanilla`](examples/vanilla): `AvatarView` and `faceLoop()` with no framework, from the lean entry with
  one mesh;
- [`esp32-lvgl`](examples/esp32-lvgl): an ESP-IDF app with the component's LVGL widget, for no particular
  board;
- [`desktop-c`](examples/desktop-c): a CMake app that draws the face into a PPM file and exits.

Releases (one version for the npm package, the ESP-IDF component and the CMake package, cut by
release-please): [`CONTRIBUTING.md`](CONTRIBUTING.md), "Releases".

## One source for the numbers

The C engine reads the face's numbers (timings, sizes, colours, the default expressions) from
`c/src/mind_faces.h`, a byte-for-byte copy of the header that `ts/c/generate.ts` renders from the
TypeScript library. After changing a constant in `ts/`:

```sh
c/host/sync_faces.sh            # regenerates ts/c/mind_faces.h and copies it to c/src/
c/host/sync_faces.sh --check    # fails while either copy is stale (needs pnpm install in ts/)
```

Commit the TypeScript change and both headers together. `ts/test/cHeader.test.ts` also fails while
`ts/c/mind_faces.h` is stale. `c/host/verify.sh <out-dir>` compares the C renderer's hand-built cube with
the web's former CSS cube pixel by pixel (needs a headless Chromium): the web no longer draws it, so the script
takes it from the last commit that had it (`CUBE_REF`).

## Contributing

One command checks everything a change can break: the typecheck, the TypeScript and C tests, the
TS↔C parity, the generated files' freshness and the C renderer's golden images.

```sh
cd ts && pnpm install && pnpm check
```

Setup, the rule that keeps the two halves in step (TypeScript is the source of truth; the C copies
are generated) and how to add a shape, an emotion or a palette: [`CONTRIBUTING.md`](CONTRIBUTING.md).
Pull requests go to the `develop` branch; `main` is the latest release. Who decides what, the roles and how
to become a maintainer: [`GOVERNANCE.md`](GOVERNANCE.md). Questions:
[Discussions](https://github.com/juliopx/mind-faces/discussions). Security reports: [`SECURITY.md`](SECURITY.md).

## Licence

Apache License 2.0: see [`LICENSE`](LICENSE). Use it freely, also in closed or paid products; whoever distributes it must
include the [`NOTICE`](NOTICE) (the credit) where their product shows third-party notices.
