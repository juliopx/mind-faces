# Add an accessory

An accessory is a row of the catalogue (`AVATAR_ACCESSORIES`, `ts/src/core/avatarAccessories.ts`) in one of
four slots, and the parts that draw it. There are two kinds: **face accessories** (the `eyes` and `face`
slots: glasses, moustaches) are drawn on the face plane and move with it; **body accessories** (the `head`
and `neck` slots: hats, neckwear) sit on the body.

The steps are owned by [`CONTRIBUTING.md`](../../CONTRIBUTING.md), "Add an accessory". Follow them in
order; this page adds what to check at each one and what they do not list.

## Every accessory

| CONTRIBUTING step | Check before going on |
|---|---|
| 1. Append the id to `AVATAR_ACCESSORIES` and its row to the table | Appended, never inserted: apps and devices store the index. The id is a Spanish single noun, like the rest; `pnpm vitest run test/avatarAccessories.test.ts` |
| 2. `c/host/sync_faces.sh` | `MF_AVATAR_ACCESSORIES` has the row; raise `MIND_CUBO_ACCESSORY_COUNT` and `MIND_FACE_ACCESSORY_COUNT` (a compile-time check holds them together), and the id list in `c/desktop/include/mind_face.h` |
| 3. The drawing, by kind | Below |
| 4. `pnpm goldens`, then the new sheet | The old sheets match; the new one is looked at, not just written |
| 5. `pnpm check`, `make -C c/host && c/host/cubo_host test`, `make -C c/desktop test` | All pass, the parity replay included |

## A face accessory (`eyes`, `face`)

Everything lives in `ts/src/cube/accessoryFace.ts` and its C port `c/src/mc_accface.c`.

- **The drawing** is in face units (the face is 100 across; eyes at ±24, −12). A path goes in as an SVG
  string of absolute `M L Q C Z` commands, which `ts/c/generate.ts` turns into an X-macro segment table
  (`pathTable`); a number goes in as a named constant read by the generator. Add the id to
  `FACE_ACCESSORIES`, its shapes to `faceAccessoryParts` (a part is a matrix and its shapes, painted
  `main`, `lens`, `glare` or `shine`) and the same parts, in the same order, to `mc_accface_parts`.
- **How it reacts.** `faceTraits` reads the glyph (dazed, sleepy, big, happy or low eyes; the brows; a
  smiling, frowning or open mouth) and the springs of `FaceAccessoryMotion` ease the pose there. A new
  reaction is a new constant in `GLASSES_REACTION` or `MOUSTACHE_REACTION`, ported to
  `mc_face_traits`; the springs and the cord draw no random numbers.
- **What it does to the face.** Sunglasses hide the eyes but the shapes tagged `brow`
  (`cubeDrawings.ts asBrow`, `mc_glyph.c as_brow`); a moustache lowers the mouth to
  `MOUTH_Y_MOUSTACHE`. A new effect of this kind goes into `facePlane.ts` and `mc_render.c` together.
- **The pools.** A face accessory adds shapes, edges and tiles to the renderer's pools. Two checks draw
  every expression in every eyewear and moustache pair: the host test at the watch's 500-px box
  (`test_accessory_pools`: nothing runs out, a fifth of the edges and tiles to spare) and
  `make -C c/desktop sizing` at 2048 px. `MC_MAX_PREP` counts the most shapes at once.
- **The parity rows.** `ts/c/parity.ts` writes each accessory's part matrices at a fixed pose (`part`
  rows) and `c/host/tests.c` replays them: a new accessory is covered once it is in `FACE_ACCESSORIES`.
- **The golden sheets.** `c/host/main.c` (`ACC_FACE_IDS`) draws `acc-<id>.png`: every shape at rest,
  mid-turn and reacting. Add the id there, run `pnpm goldens:update` and check in `git status` that only
  the new sheet was added: the others must come out the same.

## A body accessory (`head`, `neck`)

A body accessory is baked ahead of time and drawn from what the bake writes ([`design.md`](../design.md),
"Body accessories: baked anchors and tracks" and "Body accessories: drawn"). Nothing in the renderers names
an accessory: the web and C draw whatever the bake wrote, so a new one is the bake, one import and the
goldens.

**The bake.**

- **The mesh.** Add its builder to `ts/tools/accessoryBuild.ts` (`lathe`, `blob`, `tube` and `slab` are
  there) for both levels of detail, each within its budget (`TRIANGLE_BUDGET`): the web's, which a phone's or
  a car's screen draws up to 640 px, so it must look round there (lathes of 32 sides, `smooth` for their
  profiles, `ICO2` balls; head 2000 triangles, neck 1000), and the watch's (head 200, neck 250). Every part must be closed: a ribbon or a leaf is a
  thin slab, never a single-sided sheet. Name its parts with their colour role (`main`, `dark`, `accent`).
- **The motion.** Each part's `PartSpec` says how it moves with the hat's sway («Motion» in
  `docs/design.md`): `flex`, the share of the sway it bends by about the accessory's origin (0 for a part
  that holds still, as the scarf's; about 0.3–0.4 for a hat's crown; 0.12 for a bow tie); `flex2`, a second
  bend about its own `pivot` (stage units, the accessory's own frame), for a part that dangles or sticks out
  (the pompom 1.3 about its base, the sprout's leaves, the beret's stalk). The bake writes all three (the C
  tables in hundredths and 1/512 units); the motion parity table and `acc-<id>.png`'s mid-turn and thinking
  rows show them. The bake's eye check sees the accessory unbent, so keep large bends to parts well above
  the eyes.
- **The seat.** Add the id to `BODY_ACCESSORIES` (`ts/src/avatar/accessoryWear.ts`, in catalogue order),
  its entry in `BUILDERS` (`ts/tools/accessoryBuild.ts`) and its `SEAT_SPECS` row
  (`ts/tools/accessorySeat.ts`): a hat with its
  brim ring, sink and stretch; a flat thing with its place; or a new kind, which is a change to
  `mountFor`.
- **`pnpm bake:accessories`.** It exits 0 and logs the triangles, the deepest point and any lift. A
  failure names the shape: over an eye (at rest or along a roll), too deep, not closed, over budget.
  Tune the seat, never the limits. Then look at it on all 14 bodies and along the cube's rolls (the
  silhouettes and, once drawn, the golden sheets): numbers passing is not the same as sitting well.
- **The C tables.** `mc_mesh_accessories_l3.c` (the watch) and `_l4.c` (the desktop) are written by the
  bake; the watch's flash is the budget to watch (the log prints each accessory's bytes).

**Drawing it.**

- **The web.** Add its literal import to `AVATAR_ACCESSORY_IMPORTERS` (`ts/src/avatar/accessoryMeshes.ts`):
  one module per accessory, so a bundler splits it out. Its part roles reach the silhouette fallback through
  `ACCESSORY_SILHOUETTE_ROLES`, which the bake writes. At most 8 parts (`ACCESSORY_PARTS_MAX` in
  `core/avatarAccessories.ts`, `MF_ACCESSORY_PARTS_MAX` in C: the shaders' colours and bends, the engine's
  part maps).
- **The work memory.** A larger accessory can raise the dressed work size. `c/host/cubo_host test` checks
  `mind_cubo_avatar_work_size()` (and `mind_cubo_avatar_work_size_bare()`) against the documented number (`c/include/mind_cubo.h`, `c/README.md`):
  if it grows, update both and say so, as the watch's RAM is the budget (`make -C c/desktop sizing`, and
  the host test's pool lines for the dressed cube).
- **The goldens.** Add the id to `ACC_BODY_IDS` (`c/host/main.c`): `acc-<id>.png` draws every shape at rest,
  mid-turn and in the thinking spin. Run `pnpm goldens:update` and check that only the new sheet was added
  (and `combos.png`, if the combinations wear it). Look at it, and at the demo's capture page
  (`capture.html?acc=<id>`) for the web.

## When to ask the maintainer

- Removing or renaming an accessory, or moving it to another slot: devices store the index and the slot.
- An accessory that needs a new paint (another colour than `main`, `lens`, `glare`, `shine`), or one that
  changes the face itself beyond hiding eyes or lowering the mouth.

## Pitfalls

- Editing `c/src/mind_faces.h` instead of regenerating it.
- Drawing a part in TypeScript and leaving the C port for later: the parity replay fails, and it should.
- Running `pnpm goldens:update` past a red old sheet: it rewrites them all. A red old sheet means the
  change moved something it should not have; find out what first.
