# Add an avatar shape

A new shape is a public change: apps and devices store a shape's index, and every shape ships in the
web meshes, the desktop library and the watch. Start from an agreed issue that gives the shape's id and
its geometry ([`GOVERNANCE.md`](../../GOVERNANCE.md), "Decisions").

The steps are owned by [`CONTRIBUTING.md`](../../CONTRIBUTING.md), "Add an avatar shape". Follow them in
order; this page adds what to check at each one and what they do not list.

## Check each step

| CONTRIBUTING step | Check before going on |
|---|---|
| 1. Append the id to `AVATAR_SHAPES` | At the end of the list, never in the middle; lowercase, Spanish like the others ([`design.md`](../design.md) says why) |
| 2. Its row in `AVATAR_SHAPE_TABLE` | `pnpm vitest run test/avatarShapes.test.ts test/avatarTurns.test.ts` |
| 3. `pnpm bake:avatar`, its `ACCESSORY_WEAR` row and `pnpm bake:accessories` | Both exit 0. A shape over its outline limit fails the first: stop and report the numbers (see "When to ask the maintainer"). The wear row is the accessories' up and lean on the shape (`ts/src/avatar/accessoryWear.ts`; `FORWARD` unless the shape sits tilted); the accessory bake then seats every body accessory on it, and fails while one covers an eye or sinks too deep: tune the row (an up, an `anchorZ`, a `settle`, places for the bow) and run it again. A shape that rolls also needs tracks (`TRACK_SHAPES`) |
| 4. `c/host/sync_faces.sh` | `c/host/sync_faces.sh --check` passes; the new row is in `MF_AVATAR_SHAPES` |
| 5. The C counts and `NAMES` | `make -C c/host && c/host/cubo_host test` and `make -C c/desktop test` |
| 6. `pnpm goldens:update` | Open the new sheet in `c/host/goldens/`: every state and moment looks right |
| 7. `pnpm check` | It passes |

## Not in the steps

- **Every other list that names the shapes.**
  `git grep -n tetrakonpeito -- ':!ts/src/avatar/meshes' ':!c/src/mc_mesh_shapes*' ':!c/host/goldens'`
  finds them: the demo's shape names (`ts/demo/i18n.ts`, in English and Spanish), the tests that count or
  list shapes, and the docs. `PARITY_SHAPES` in `ts/c/parity.ts` is a sample the parity replay runs, not
  every shape: a new one joins it when its turns are new (a turn set no sampled shape has).
- **The counts in prose.** "14" shapes appears in `README.md`, `docs/design.md`, `ts/README.md` (several
  times), `c/README.md` ("13 other shapes") and the demo page's description in `ts/demo/i18n.ts` (both
  languages); `git grep -nw 14` finds them.
- **Self-hiding shapes.** A shape that hides parts of itself when it turns needs the C renderer's
  per-cell depth (`self_hiding`, [`design.md`](../design.md), "Geometry").
- **The bench**, if the shape is heavy: [engine change](engine-change.md), "Measure".

## When to ask the maintainer

- The bake fails an outline limit or the surface checks: raising a mesh level, or changing the limits, is
  a design decision, not part of the recipe. Report the shape, the limit and the error.
- The issue does not give the id, the rest pose or the turn set.
- The golden sheet shows the face misplaced and the face layout values are not in the issue.

## Pitfalls

- Inserting the id in picker order instead of appending it.
- Editing the generated meshes or `silhouettes.ts` instead of re-baking.
- Forgetting the Spanish name in the demo, or one of the two C counts.
