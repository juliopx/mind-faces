# Contributing to mind-faces

Thank you for helping. This page covers the setup, the one check every change must pass, the rule
that keeps the two halves of the library in step, and the usual changes (a shape, an emotion, a
palette). Who decides what, and the roles: [`GOVERNANCE.md`](GOVERNANCE.md). Coding agents:
[`AGENTS.md`](AGENTS.md) is the short version of this page.

## Setup

You need:

- **Node 22 or newer** (`.nvmrc` says 22; `engines` in `ts/package.json`) and **pnpm** at the version in `ts/package.json`
  (`packageManager`; `corepack enable` installs it for you);
- **a C99 and a C++ compiler, `make` and `python3`**. On macOS the Xcode Command Line Tools have them
  (`xcode-select --install`); on Debian or Ubuntu, `sudo apt install build-essential python3`;
- optionally **CMake 3.16 or newer**, for the check's CMake step (skipped without it; CI runs it).

Then, from the repository's root:

```sh
cd ts
pnpm install
pnpm check
```

Windows: use WSL. The check is a POSIX shell script; it runs on macOS and Linux.

## The check

`pnpm check` (in `ts/`; or `sh scripts/check.sh` from anywhere) is what a pull request must pass,
and it is exactly what CI runs (`.github/workflows/check.yml`). It takes about three minutes and
stops at the first failure, saying what to do about it. In order:

| Step | What it does | When it fails |
|---|---|---|
| typecheck | `tsc --noEmit` over the library, the tests, the demo and the tools | fix the type errors |
| npm package | `scripts/check-package.sh` (`pnpm check:package`): packs the package (its `prepack` builds `dist/`), checks the tarball's contents, runs publint and Are the Types Wrong on it, installs it into an empty project, imports every entry under plain Node (React absent, then present), type-checks a small file against it, and type-checks and builds the web examples (`examples/react-vite`, `examples/vanilla`) with Vite against it | see the failure: the tarball, the manifest, an entry or an example |
| generated: C header and motion parity table | renders `ts/c/mind_faces.h` and `c/host/motion_parity.txt` aside and compares them with the committed copies | run `c/host/sync_faces.sh` and commit |
| generated: the cube's mesh | renders `c/src/mc_mesh_cube.c` aside and compares it | run `python3 host/make_cube_mesh.py 2` from `c/` and commit |
| generated header compiles | `ts/c/check/check.sh`: the header as C99 and C++, every warning an error | fix `ts/c/generate.ts` |
| C engine | `make -C c/host` and `cubo_host test`: the engine's tests, including the TS↔C motion parity replay | see the failing checks |
| C desktop library | `make -C c/desktop test` | see the failing checks |
| C: the CMake package | `scripts/check-cmake.sh`, when `cmake` is installed: `examples/desktop-c` built through `FetchContent` on the checkout and against an installed copy (`find_package(mind_faces)`), each run | see the failure: the CMake files in `c/` or the example |
| C renderer: golden images | `pnpm goldens` (below) | open the diff image it names |
| Vitest suite | `pnpm test` | see the failing tests |
| generated: the avatar bake | `pnpm bake:avatar --check` (about two minutes) | run `pnpm bake:avatar` and commit |
| generated: the accessory bake | `pnpm bake:accessories --check` (a few seconds): bakes the body accessories again, runs their checks (closed, budgets, depth, the eyes along the rolls, the bow) and compares the outputs | a failed check names the accessory and the body; a stale output: run `pnpm bake:accessories` and commit |

The ESP-IDF example (`examples/esp32-lvgl`) is built only in CI, with ESP-IDF 5.4 and 5.5
(`esp32-lvgl` in `.github/workflows/check.yml`), since the check does not need ESP-IDF installed. With
ESP-IDF set up, `idf.py -C examples/esp32-lvgl set-target esp32s3 build` builds it.

While you work, run the piece you are touching (`pnpm test`, `pnpm typecheck`, `pnpm goldens`,
`make -C c/host && c/host/cubo_host test`); run `pnpm check` before you open the pull request.

## The golden rule: TypeScript is the source of truth

The library has two halves: the TypeScript library in `ts/` and the C engine in `c/`. **Every number,
table and mesh the two share is written once, in TypeScript, and the C copies are generated from it.**
Never edit a generated file by hand: change its source, regenerate, and commit the source and the
outputs together. The check fails while any generated file is stale.

| Generated file | Source | Command |
|---|---|---|
| `ts/c/mind_faces.h`, `c/src/mind_faces.h` | `ts/src/**` (read by `ts/c/generate.ts`) | `c/host/sync_faces.sh` |
| `c/host/motion_parity.txt` | `ts/c/parity.ts` | `c/host/sync_faces.sh` |
| `c/src/mc_mesh_shapes.h`, `c/src/mc_mesh_shapes_l3.c`, `c/src/mc_mesh_shapes_l4.c`, `ts/src/avatar/meshes/**`, `ts/src/avatar/silhouettes.ts` | `ts/src/avatar/shapes.ts` and the bake's other inputs (`BAKE_INPUTS` in `ts/tools/avatarBakeOutputs.ts`) | `pnpm bake:avatar` in `ts/` |
| `c/src/mc_mesh_accessories.h`, `c/src/mc_mesh_accessories_l3.c`, `c/src/mc_mesh_accessories_l4.c`, `ts/src/avatar/accessories/**`, `ts/src/avatar/accessorySilhouettes.ts` | `ts/src/avatar/accessoryWear.ts`, `ts/tools/accessoryBuild.ts`, `ts/tools/accessorySeat.ts` and the bake's other inputs (`ACCESSORY_BAKE_INPUTS` in `ts/tools/accessoryBakeOutputs.ts`) | `pnpm bake:accessories` in `ts/` |
| `AVATAR_FRAMING` in `ts/src/core/avatarFraming.ts` (a checked table, not a generated file) | the shapes' outlines and meshes and the accessories' outlines (`ts/tools/avatarFraming.ts`) | `pnpm frame:avatars` in `ts/` prints it to paste; after a change to an accessory's shape, bake first, then this, then `pnpm bake:accessories` again (the table is one of the bake's inputs: the scarf's tails stop at the framed box) |
| `c/src/mc_mesh_cube.c` | `c/host/make_cube_mesh.py` | `python3 host/make_cube_mesh.py 2` from `c/` |
| `c/host/goldens/*.png` | the C renderer | `pnpm goldens:update` in `ts/` (only for a change you meant) |

The rest of `c/` (the renderer, the motion, the glyph drawings) is a hand-written port of the
TypeScript. A behaviour change goes into both halves in the same pull request: the motion parity
replay, the host tests and the golden images catch the C falling behind.

## Golden images

`c/host/goldens/` holds one PNG per avatar shape, drawn by the C renderer on the host: a column per
state (idle shows an emotion, alegría, since it has no turn of its own; thinking also spins) and a
row per moment (400 ms, 1504 ms and 3200 ms after the state is asked for), each face in a 64 px box.
Beside them, `acc-<id>.png` per face accessory (a column per shape; rows at rest, mid-turn and
reacting: the eyewear to `•̀ᴗ•́`'s brows, a moustache to speaking) and `combos.png`, the design
prototype's twelve gallery combinations at rest and reacting. Each sheet's grid is in `layout.txt`, or
`layout-acc.txt` and `layout-combos.txt` beside the frames.

- `pnpm goldens` renders the frames and compares them. A pixel counts as different when a channel
  moves by more than 16 levels, and a face fails when more than 8 of its pixels differ: that absorbs
  the last-bit rounding between macOS and Linux, and nothing a real change does. On a failure it
  writes, per shape, the golden, the new frame and their difference (in magenta) side by side to a
  temp folder and prints the path; CI uploads them as the `golden-diffs` artifact.
- `pnpm goldens:update` writes the new frames as the goldens. Run it only when the change to the
  faces is the one you meant, look at the new PNGs (GitHub shows the before and after in the pull
  request), and commit them with the change that caused them.

The web renderer has no golden images: it draws with WebGPU or WebGL2, which Node cannot run without
a GPU or a software GL, and neither gives the same pixels on every machine. The TypeScript side is
held instead by its unit tests, the generated tables and the TS↔C motion parity replay.

## Common changes

### Add an avatar shape

What to check at each step, and what the steps do not list: [`docs/recipes/add-avatar-shape.md`](docs/recipes/add-avatar-shape.md).

1. Append its id to `AVATAR_SHAPES` in `ts/src/core/avatarShapes.ts`. The list is append-only: a
   shape's index is stored by apps and devices, so it never changes.
2. Add its row to `AVATAR_SHAPE_TABLE` in `ts/src/avatar/shapes.ts`: the signed distance function,
   the rest pose, the turn set, the face layout and the size.
3. `pnpm bake:avatar` in `ts/`: it bakes the meshes for the web, the watch and the desktop, and
   fails when a mesh leaves its surface or its outline passes the limits. Then add the shape's row to
   `ACCESSORY_WEAR` in `ts/src/avatar/accessoryWear.ts` and run `pnpm bake:accessories`: it seats the
   body accessories on the new shape and fails while one crosses its eyes or sinks too deep.
4. `c/host/sync_faces.sh`: the shape's row in the C header.
5. In C: raise `MIND_CUBO_AVATAR_COUNT` in `c/include/mind_cubo.h` and `MIND_FACE_AVATAR_COUNT` in
   `c/desktop/include/mind_face.h`, and add the id to `NAMES` in `c/src/mc_avatar.c` (a compile-time
   check holds the counts together).
6. `pnpm goldens:update` adds the shape's sheet; look at it.
7. `pnpm check`.

### Add an emotion

What to check at each step, and what the steps do not list: [`docs/recipes/add-emotion.md`](docs/recipes/add-emotion.md).

1. Add a `[name, glyph]` row to its family in `DEFAULT_TABLE` (`ts/src/catalogue/expressions.ts`).
   The glyph is three graphemes, eye, mouth, eye, and no other emotion may use it.
2. If it uses a character that has no drawing yet, draw it in `ts/src/cube/cubeDrawings.ts` (`EYES`
   or `MOUTHS`) and port the drawing to `c/src/mc_glyph.c`. A character without a drawing is shown
   as text on the web and not at all in C.
3. `c/host/sync_faces.sh`: the header's `MF_EXPRESSIONS`. Update the counts the tests hold
   (`expressions.test.ts`).
4. `pnpm check`.

### Add an accessory

What to check at each step, and what the steps do not list: [`docs/recipes/add-accessory.md`](docs/recipes/add-accessory.md).

1. Append its id to `AVATAR_ACCESSORIES` in `ts/src/core/avatarAccessories.ts` and its row (slot, main
   colour, accent) to the table. The list is append-only: an accessory's index is stored by apps and
   devices, so it never changes.
2. `c/host/sync_faces.sh`: the row in the C header. Raise `MIND_CUBO_ACCESSORY_COUNT` in
   `c/include/mind_cubo.h` and `MIND_FACE_ACCESSORY_COUNT` in `c/desktop/include/mind_face.h`.
3. Draw it. A face accessory (`eyes`, `face` slots): its parts in `ts/src/cube/accessoryFace.ts` and the
   same parts in `c/src/mc_accface.c`, its paths and numbers read by `ts/c/generate.ts`, then
   `c/host/sync_faces.sh` again. A body accessory (`head`, `neck`): see the recipe.
4. Add it to the golden sheets (`ACC_FACE_IDS` in `c/host/main.c` for a face accessory),
   `pnpm goldens:update`, and check that only its new sheet was added; look at it.
5. `pnpm check`.

### Change the C engine

Any change under `c/`, or to how the face moves or looks, follows [`docs/recipes/engine-change.md`](docs/recipes/engine-change.md).

### Change or add a palette

The state colours come from `ts/src/core/palette.ts`: `derivePalette` turns a person's picks into
every state's body and accents, `DEFAULT_PICKS` and `DEFAULT_TOKENS` are Mind's own, and `PASTELS`
(built from `PASTEL_RULE`) is the curated set a picker offers. Change the rule or the table there and
keep the contrast tests (`palette.test.ts`) green. The default palette reaches C through the header
(`MF_AVATAR_DEFAULT_PALETTE`, `c/host/sync_faces.sh`); C apps pass any other palette at run time
(`mind_cubo_anim_set_palette`, `mind_face_set_palette` on the desktop). A change to the default
palette changes the golden images: update them (`pnpm goldens:update`) in the same pull request.

## Branches

`develop` is the default branch: branch from it and open every pull request against it. `main` is
the latest published release and nothing else.

```text
your branch ──PR, squash──▶ develop ──▶ release PR "chore(develop): release X.Y.Z" (release-please)
                                              │ the lead maintainer merges it
                                              ▼
                               tag vX.Y.Z and its GitHub release, on develop
                                              │ release.yml fast-forwards main to the tag
                                              ▼
                               main = vX.Y.Z ──▶ publish.yml: npm and the ESP Component Registry
```

- **Nobody pushes to `main`** and no pull request targets it: only the release workflow moves it, by a
  fast-forward to the release tag, so there are no back-merges. To build from the latest release, check
  out `main` or its tag; to build from the newest code, `develop`.
- **Hotfixes** are ordinary `fix:` pull requests into `develop`. The lead maintainer then merges the
  release pull request, which ships the fix as the next release: a patch release when `develop` has no
  `feat` since the last one.

## Commits and pull requests

- **Commits** follow [Conventional Commits](https://www.conventionalcommits.org/), in English:
  `<type>(<scope>): <what it does, imperative>`. Types: `feat`, `fix`, `perf`, `refactor`, `docs`,
  `test`, `build`, `ci`, `chore`. Scopes in use: `avatar`, `cube`, `c`, `bake`, `faces`, `demo`.
  Mark a breaking change with `!` (`feat(faces)!: …`) and say what breaks in the body.
- **Commits written by an AI agent** end with a trailer naming the model and the tool that ran it:
  `Co-authored-by: <model name> (<tool>) <email>`, for example
  `Co-authored-by: <model name> (Claude Code) <noreply@anthropic.com>`. A commit a person wrote alone
  needs none ("Working with AI agents").
- **One change per pull request**, with its tests, its regenerated files and its docs. Open it
  against `develop`, fill in the template, and make sure `pnpm check` passes.
- **Review.** [`docs/review.md`](docs/review.md) lists what a review looks at and how findings are
  labelled. A pull request merges once the check is green (the jobs `check`, `esp32-lvgl (v5.4.2)` and
  `esp32-lvgl (v5.5.5)`) and every conversation is resolved, when the lead maintainer merges it: he is
  the only person with write access ([`GOVERNANCE.md`](GOVERNANCE.md)). A first-time contributor's
  workflows run after he approves them.
- Pull requests are squash-merged, so the pull request's title becomes the commit on `develop`: give it
  the same Conventional Commits form.
- Code, comments, docs and commit messages are in English.

## Git hooks (optional)

`sh scripts/install-githooks.sh` turns on two hooks for your clone (`core.hooksPath` = `.githooks`):
`commit-msg` checks that the message follows Conventional Commits, and any `Co-authored-by:` trailer
has the form `Name <email>` (`scripts/check-commit-msg.mjs`); `pre-commit` refuses a staged secret: a
`.env` file, a private key, a token with a well-known prefix, or a literal assigned to a `…KEY`,
`…TOKEN`, `…SECRET` or `…PASSWORD` name (`scripts/scan-staged.mjs`). A reviewed false positive goes in
`scripts/secret-allowlist.txt`, with a reason. Your own `.git/hooks/commit-msg` and `pre-commit` still
run after them; `sh scripts/install-githooks.sh --remove` turns them off. They need Node, like the check.

## Writing documentation

The docs are few on purpose: each fact has one owner, and everything else links to it.

- **One owner per fact.** Never copy a fact into a second file; link to its owner with the section name
  (`CONTRIBUTING.md, "Releases"`). A copy is a future contradiction. Roles and decisions are in
  [`GOVERNANCE.md`](GOVERNANCE.md), the library's API in [`ts/README.md`](ts/README.md) and the C READMEs,
  how the bodies and motion work in [`docs/design.md`](docs/design.md), the recurring changes in
  [`docs/recipes/`](docs/recipes), what a review looks at in [`docs/review.md`](docs/review.md), and the
  rest of the workflow on this page.
- **Grounded in real code.** Every claim names a real file, symbol or command of this repository
  (`ts/src/core/palette.ts`, `derivePalette`, `pnpm bake:avatar`). Document what the code does, not what it
  should do.
- **No placeholders.** No "TBD", no empty section, no doc for code that does not exist.
- **True in the same pull request.** A change that makes a doc wrong fixes it there; counts in prose
  (14 shapes, 79 expressions) change with the code. Rewrite the section; do not append an "Update:" paragraph.
- **Style.** English; plain sentences that lead with the point; paths, commands and symbols in backticks;
  relative links from the file's own folder. The demo's texts are the exception: they live in
  `ts/demo/i18n.ts`, in English and Spanish with the same keys.

## Working with AI agents

[`AGENTS.md`](AGENTS.md) is the entry for any coding agent (`CLAUDE.md` imports it): the commands, the
traps and where each fact lives. An agent follows the rules on this page like a person, and:

- **Commits it writes** carry the co-author trailer ("Commits and pull requests"): it records which model
  and tool wrote the change. A commit you wrote yourself needs no trailer. The hooks cannot tell who wrote
  a commit, so the trailer is on trust.
- **Review stays human.** An agent may review ([`docs/review.md`](docs/review.md)), but a pull request
  merges only with the lead maintainer's say-so ([`GOVERNANCE.md`](GOVERNANCE.md)). Agents never push to
  `main`, and never merge a pull request someone else opened without his explicit yes.

## Releases (maintainers)

One version covers the whole repository: the npm package `mind-faces` (`ts/package.json`), the ESP-IDF
component `juliopx/mind_faces` (`c/idf_component.yml`), the CMake package `mind_faces` (`c/CMakeLists.txt`,
`c/desktop/CMakeLists.txt`) and every place that names a version: the examples (the web ones install
that exact `mind-faces` version) and the install lines in `c/README.md`. `ts/test/releaseVersions.test.ts` fails
while any of them differs.

**How a release happens.** [release-please](https://github.com/googleapis/release-please)
(`.github/workflows/release.yml`, `release-please-config.json`, `.release-please-manifest.json`) runs on
every push to `develop` and keeps one pull request into `develop` open, "chore(develop): release X.Y.Z": the
next version from the Conventional Commits since the last release (before 1.0, `feat` raises the minor,
`fix` and `perf` the patch, a `!` the minor), `CHANGELOG.md`, and that version written into every file
above. The lead maintainer decides when to merge it. Merging it tags `vX.Y.Z` and creates the GitHub
release; the workflow then fast-forwards `main` to the tag's commit (it fails, and publishes nothing, when
`main` is not an ancestor of the tag) and starts `.github/workflows/publish.yml` for the tag, which:

1. runs the whole check on the tagged commit, in a job with read-only permissions;
2. publishes the npm package with `pnpm publish --provenance` through npm's trusted publishing (an OIDC
   token from the workflow, no npm token in the repository), after checking the package again and
   skipping a version npm already has;
3. uploads `c/` to the ESP Component Registry as `juliopx/mind_faces`, with the repository's LICENSE and
   NOTICE, authenticating with the workflow's OIDC token (the registry's trusted uploader) or, when the
   `IDF_COMPONENT_API_TOKEN` secret exists, with that token. The registry skips a version it has.

The npm and component jobs both need the check and run independently, so a rerun uploads whichever one
failed or is missing.

GitHub starts no workflow for a pull request that a workflow opened with its own token, so the release
pull request shows no check and cannot meet `develop`'s required checks: the lead maintainer merges it
with his bypass. The commits in it already passed theirs, and publish runs the whole check again on the tag.
Run `publish.yml` by hand (Actions, "Run workflow") to publish a release again, for instance once the
registry trusts the repository: pick the tag in "Use workflow from" and type the same tag in the input.
The run fails at once from any other ref, so the provenance always names the tag's commit.

**The push to `main`.** `main`'s ruleset lets nothing update it except a deploy key, and the release
workflow pushes with one: a key with write access to this repository only, whose private half is the
`MAIN_DEPLOY_KEY` secret of the `release` environment, which hands it only to runs on `develop`, and only
to the one job that names the environment. The workflow's own `GITHUB_TOKEN` is not used for this: GitHub
does not reliably offer the GitHub Actions app as a bypass actor in a personal account's repository
rulesets, and even where it does, the bypass would let every job with `contents: write` move `main`
(release-please's job among them), not one job with one key. A deploy-key push also starts the check on
`main`, which a `GITHUB_TOKEN` push would not. Without the secret the job fails, saying so, and publish
waits; add the secret and re-run the failed jobs.

The workflows run only while the repository is public; private, every job is skipped.

## One-time repository setup (maintainers)

This setup has been done for `juliopx/mind-faces`. It stays here as the record and for forks.

The lead maintainer applies these once, in this order. Everything up to step 11 comes before the
repository is made public: the workflows run only while it is public, so by then `develop`, the rulesets,
the deploy key, the first npm version and the `v0.1.0` release all exist, release-please counts from that
release, and the first publish run finds nothing to do on npm. The rest needs a public repository.

**Before going public**

1. **`develop`, the default branch.** After `git fetch origin`: `git push origin origin/main:refs/heads/develop`,
   then `gh repo edit juliopx/mind-faces --default-branch develop`.
2. **Merging.** `gh repo edit juliopx/mind-faces --enable-squash-merge --enable-merge-commit=false
   --enable-rebase-merge=false --delete-branch-on-merge --enable-discussions`: squash only, head branches
   deleted after the merge, and Discussions on (pick the categories you want in its settings).
3. **Release-please may open pull requests.** Settings, Actions, General: allow GitHub Actions to create
   and approve pull requests.
4. **The deploy key that moves `main`.** In an empty temporary folder, `ssh-keygen -t ed25519 -N "" -C
   "mind-faces release: main" -f main-deploy-key`. Settings, Deploy keys, "Add deploy key": title
   `release: main`, the contents of `main-deploy-key.pub`, **Allow write access**. Settings, Environments,
   "New environment" `release`: under "Deployment branches and tags" choose "Selected branches and tags"
   and add the branch `develop`; under "Environment secrets" add `MAIN_DEPLOY_KEY` with the contents of
   `main-deploy-key` (the private half). Then delete both files. Keep this the repository's only deploy
   key with write access: step 6 lets every such key past `main`'s ruleset.
5. **A ruleset for `develop`.** Settings, Rules, Rulesets, "New branch ruleset": name `develop`,
   enforcement Active, target the branch `develop`. Bypass list: the Repository admin role, in "For pull
   requests only" mode (the lead maintainer merges the release pull request, which has no check, but never
   pushes directly). Rules:
   - Restrict deletions; Block force pushes; Require linear history;
   - Require a pull request before merging: 0 required approvals while the lead maintainer is the only
     person with write access (before giving anyone else write access: 1 required approval and Require
     review from Code Owners), Require conversation resolution before merging, allowed merge methods:
     Squash only;
   - Require status checks to pass, with the checks `check`, `esp32-lvgl (v5.4.2)` and
     `esp32-lvgl (v5.5.5)` (source: GitHub Actions); leave "Require branches to be up to date" off, so
     a merge needs no rebase. A renamed job or a changed ESP-IDF matrix in `check.yml` changes these names.
6. **A ruleset for `main`.** "New branch ruleset": name `main`, enforcement Active, target the branch
   `main`. Bypass list: Deploy keys only (not the admin role), "Always allow". Rules: Restrict updates,
   Restrict deletions, Block force pushes. On GitHub Free a private repository's rulesets are not
   enforced; they take effect when it goes public.
7. **Labels.** `sh scripts/sync-labels.sh` with the GitHub CLI logged in: it creates the labels in
   `.github/labels.yml`, or updates them, and deletes none. Run it again when that file changes.
8. **The first npm version, by hand.** npm sets up trusted publishing only for a package that exists. From
   a clean `main` at the version in `ts/package.json`: `npm login`, then `cd ts && pnpm install && pnpm
   check && pnpm publish` (pnpm, never npm: only pnpm writes `publishConfig.exports`).
9. **Mark that commit as the release.** `gh release create v<version> --target <the commit main points
   at> --title v<version> --notes "First release."`, so release-please counts from it and `main` already
   equals the latest release (`develop` starts from the same commit). While the repository is private the
   release starts `publish.yml` with every job skipped; step 15 runs it, and it then finds the version on
   npm and skips it, and uploads the component.
10. **Trusted publishing on npmjs.com.** The package's settings, "Trusted publishing", GitHub Actions:
    owner `juliopx`, repository `mind-faces`, workflow `publish.yml`, no environment. Then, in the same
    settings, require two-factor authentication and disallow tokens for publishing.
11. **The ESP Component Registry.** Log in at <https://components.espressif.com> with the GitHub account
    (its name, `juliopx`, is the namespace) and, in the dropdown with the username, open "Permissions" and
    the `juliopx` namespace. Create the component `mind_faces` there if it does not exist (the `+` in the
    "Components" table), open it and add a trusted uploader (the `+` in "Trusted Uploaders"): repository
    `juliopx/mind-faces`, no branch (uploads come from a tag) and no environment. That is all the workflow
    needs. Optionally, an API token from the "Tokens" page, stored as the Actions secret
    `IDF_COMPONENT_API_TOKEN`, is used instead of OIDC when it exists.

**After going public**

12. **First-time contributors' workflows.** Settings, Actions, General, "Approval for running fork pull
    request workflows from contributors": require approval for first-time contributors.
13. **Secret scanning.** Settings, Advanced Security (formerly Code security): enable secret protection and push protection.
14. **Private vulnerability reporting.** On the same page, enable it; [`SECURITY.md`](SECURITY.md) and the
    issue form's security link depend on it.
15. **Check the rulesets.** Settings, Rules, Rulesets: both show as enforced. Then run `publish.yml` by hand
    for the latest tag (Actions, "Run workflow", the tag in "Use workflow from" and in the input), or wait
    for the next release.
16. **Dependabot alerts and security updates.** Settings, Advanced Security: enable Dependabot alerts
    and Dependabot security updates. `.github/dependabot.yml` already asks for the version updates; this
    adds the alerts, and pull requests for a vulnerable dependency as soon as a fix exists.
17. **Pull requests opened while the repository was private.** Their workflows were skipped and stay
    skipped: a new push or `@dependabot rebase` does not start them. Close each one and reopen it, and the
    check runs.

## Reporting bugs and security issues

Open an issue with the bug template. Report a security problem privately instead, as
[`SECURITY.md`](SECURITY.md) explains. Everyone taking part follows the
[code of conduct](CODE_OF_CONDUCT.md).

By contributing you agree that your contribution is licensed under the Apache License 2.0, as the
rest of the repository ([`LICENSE`](LICENSE)).
