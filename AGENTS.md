# Notes for coding agents

mind-faces is Mind's animated face as a library, in two halves: `ts/` is the TypeScript library (package
`mind-faces`), its demo, tests and generators; `c/` is the C99 engine (`mind_cubo`, the ESP-IDF component
`juliopx/mind_faces`, and the CMake package `mind_faces`), its host harness (`c/host`) and the desktop
library (`c/desktop`). `examples/` holds four small apps and `docs/` the design notes, recipes and review
criteria. Run pnpm commands in `ts/`.

## Commands

| What | Command |
|---|---|
| The full check (about three minutes; what CI runs) | `cd ts && pnpm install && pnpm check` |
| Typecheck | `pnpm typecheck` |
| One test file | `pnpm vitest run test/<file>.test.ts` |
| C host tests and the TS-C motion parity replay | `make -C c/host && c/host/cubo_host test` |
| C desktop library tests | `make -C c/desktop test` |
| Regenerate the C header and the parity table from TypeScript | `c/host/sync_faces.sh` (`--check` only compares) |
| Re-bake the avatar meshes | `pnpm bake:avatar` |
| Re-bake the body accessories (meshes, mounts, roll tracks) | `pnpm bake:accessories` (`--check` only compares) |
| Compare the C renderer with its golden images | `pnpm goldens` |
| Rewrite the golden images (only for a visual change you meant) | `pnpm goldens:update` |
| The ESP32 example (needs ESP-IDF 5.4+) | `idf.py set-target esp32s3 && idf.py build` in `examples/esp32-lvgl`; CI builds it |

## Traps

- **Generated files are never edited by hand.** `c/src/mind_faces.h`, `ts/c/mind_faces.h`,
  `c/host/motion_parity.txt`, `c/src/mc_mesh_shapes*`, `c/src/mc_mesh_accessories*`, `c/src/mc_mesh_cube.c`,
  `ts/src/avatar/meshes/**`, `ts/src/avatar/silhouettes.ts`, `ts/src/avatar/accessories/**`,
  `ts/src/avatar/accessorySilhouettes.ts` and `c/host/goldens/*.png`. Change the source, regenerate, commit both;
  the table of sources and commands is in `CONTRIBUTING.md`, "The golden rule".
- **TypeScript and C must draw and move the same.** The C renderer and motion are a hand-written port: a
  change to how the face looks or moves goes into `ts/src/**` and `c/src/**` in the same change. The parity
  replay and the goldens catch drift; never loosen a tolerance or run `pnpm goldens:update` to turn a
  failing check green, and say in the pull request when goldens changed on purpose.
- **The engine has no heap allocation and no dependencies** (`c/README.md`), draws random numbers in the
  same order as the TypeScript, and the ESP32 build needs about 130 KB of free RAM
  (`examples/esp32-lvgl/README.md`).
- **`AVATAR_SHAPES` and `AVATAR_ACCESSORIES` are append-only**: apps and devices store a shape's or an
  accessory's index.
- **The library imports nothing outside its package** (`ts/test/isolation.test.ts`).
- **Publish only with pnpm.** `ts/package.json`'s `exports` point at the sources and `publishConfig.exports`
  is the build, so a new entry goes in both (`ts/README.md`, "The npm package"). One version covers the npm
  package, the ESP-IDF component and the CMake package; release-please bumps it, never edit it by hand.

## Workflow

Branch from `develop` and open the pull request against `develop`; never push to or target `main`.
Conventional Commits in English (`feat(avatar): …`, `fix(c): …`), one change per pull request with its
tests and docs, `pnpm check` green first. No secrets, emails or IP addresses in files. Optional hooks
that check the commit message and staged secrets: `sh scripts/install-githooks.sh`. The rest:
`CONTRIBUTING.md`.

**Merging.** Agents work with the lead maintainer's account, and `develop` asks for no approval, so GitHub
cannot stop an agent from merging. Never merge a pull request someone else opened (a fork, a
contributor, Dependabot) without his explicit yes in the conversation; merge your own only when he asked
for the change and the check is green (`GOVERNANCE.md`).

Commits an AI agent writes end with `Co-authored-by: <model name> (<tool>) <email>`, for example
`Co-authored-by: Claude (Claude Code) <noreply@anthropic.com>`.

## Where each fact lives

| Need | Read |
|---|---|
| Setup, the check, the golden rule, golden images, branches, commits, releases, documentation rules | `CONTRIBUTING.md` |
| How the bodies, shading and motion work | `docs/design.md` |
| Add an avatar shape, add an emotion, change the C engine | `docs/recipes/` |
| What a review looks at, and severity | `docs/review.md` |
| Roles, who merges, decisions | `GOVERNANCE.md` |
| The library's API and entries; the C API | `ts/README.md`; `c/README.md`, `c/desktop/README.md` |
