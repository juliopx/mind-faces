# Design notes

How the avatar bodies and the face's motion work. For usage, see the [README](../README.md) and
[`ts/README.md`](../ts/README.md).

## One engine, two implementations

The TypeScript library (`ts/`) and the C library (`c/`) implement the same face. The numbers both need
(timings, amplitudes, tables of shapes and colours) live once, in `ts/src/core`, and are generated into
`c/src/mind_faces.h`. Both sides draw their random numbers from a seeded source in the same order, so parity
tests can compare their frames. `pnpm check` fails when a generated file is stale.

## Avatar bodies

An avatar has one body shape and one set of state colours. There are 14 shapes (`AVATAR_SHAPES`). Their ids
are Spanish on purpose (`cubo`, `bola`, `cojin`, `konpeito`, ...): they are stored in the settings of the
apps that use the library.

### Geometry: signed distance functions, baked to meshes

Each shape is a signed distance function (`ts/src/avatar/shapes.ts`). A bake tool
(`ts/tools/avatar-bake.ts`, `pnpm bake:avatar`) turns them into meshes ahead of time, so nothing raymarches
at run time. Meshes are the one representation that the web (WebGPU or WebGL2), the desktop C library and a
small microcontroller's software renderer can all draw.

- Every shape is baked onto the same icosphere: each vertex of a ball moves along its own direction until
  it meets the surface, then is relaxed along the surface (weighted by curvature) so that tight rounded
  edges get enough vertices. All shapes of one level share triangle and adjacency tables.
- Normals come from the distance function's gradient, so shading is exact.
- Outputs: one lazily loaded module per shape for the web (level 4: int16 positions, octahedral normals),
  float tables in C (level 4 for the desktop library, level 3 for the watch), and each shape's rest outline
  as an SVG path used for the first paint, from the moment the page hides until a frame drawn after it is
  back (a canvas's frame may not survive the page being away), and when there is no GPU.
- The tool checks every output: vertices on the surface, no flipped triangles, closed surface, and the
  outline error against the exact outline at seeded random orientations. The limits are 1 px on the web and
  desktop and 2 px on the watch; a shape over its limit fails the bake. Raising a level is a manual decision.
- A hash of the bake's inputs (`BAKE_INPUTS`) is stored with the outputs; `pnpm bake:avatar --check` and a
  test fail while any output is stale. Inputs and outputs stay LF on every platform (`.gitattributes`).
- Four shapes hide parts of themselves when they turn (`cojin`, `nube`, `konpeito`, `tetrakonpeito`). The
  web has a depth buffer; the C renderer has none, so it keeps a per-cell depth only for meshes the tool
  marks `self_hiding`.

### Shading and blur

At rest the body is flat: one colour, no light. In motion a fresnel sheen is mixed in, scaled by how fast
the body turns. On the web the body is drawn several times per frame at slightly different moments and
offsets into one float target, which gives the motion blur and the antialiased edge. The target is shared
by the page, sized to the largest live face. The C renderer draws a flat colour with a per-vertex fresnel and
an antialiased outline, and no blur.

### The face layer

The face (eyes, mouth, 79 expressions) is not part of the body's mesh. On the web it is an SVG plane placed
with a CSS 3D transform over the GPU canvas, so it is crisp at any size and works with forced colours. Each
shape has a face layout (scale, drop, depth) that places the plane. The C renderer draws the face itself with
the same layout.

The face accessories (the `eyes` and `face` slots) are drawn on the same plane, in front of the features:
glasses, sunglasses and a monocle; the handlebar, walrus and pencil moustaches (`cube/accessoryFace.ts`, in C
`mc_accface.c`). Each is a few parts, a matrix and its shapes in face units, so they ride the plane's every turn:

- **They react to the face.** `faceTraits(glyph)` reads the expression: dazed eyes knock the glasses askew,
  sleepy and low eyes let them slide down, big and happy eyes lift them, and each lens tilts under its brow;
  a smile curls a moustache up, a frown down, an open mouth lifts and narrows it. Springs (k 240, c 17, two
  half steps, the frame clamped to 50 ms) ease the pose there, and talking pulls the moustache down with the
  mouth. The monocle's cord is a third spring kicked by the face's turn, drawn as seven evenly spaced dots.
  Another eyewear or moustache starts the springs at rest; a new colour, the tint or a body accessory keeps
  them. In the C engine's quiet mode each spring lands on its target once it is close and slow (the cord
  sooner, once its swing is invisible), so a dressed face's frames repeat as a bare one's do.
- **They change the face.** Sunglasses hide the eyes but their brows (the shapes tagged `brow`); a bar eye
  loses its bar. A moustache lowers the mouth under it (to 7 face units from −4).
- **Colour.** Each is painted in its main colour (`accessoryColours`, the slot's `--cube-acc` on the web); a
  lens is tinted white at 13 %, its glare at 55 %, the sunglasses' shine at 34 %.
- **The same in C.** The anim keeps the springs and fills the scene's `dress` each frame; the renderer folds
  each part's matrix into the plane's map and draws its shapes after the features (the mouth is composited
  first). No random numbers are drawn, and the motion parity table replays the traits, the springs and the
  parts.

## Accessories

An avatar can wear accessories: hats, glasses, moustaches and neckwear. This section is the data model. The
face accessories are drawn on the face layer (see "The face layer"); the head and neck accessories are baked
(below) and drawn with the body ("Body accessories: drawn").

- **The catalogue** is `AVATAR_ACCESSORIES` in `core/avatarAccessories.ts`: 14 ids, Spanish single nouns like
  the shapes (`copa`, `gorro`, `boina`, `corona`, `lazo`, `brote`, `gafas`, `gafasdesol`, `monoculo`,
  `manillar`, `morsa`, `bigotito`, `pajarita`, `bufanda`). The list is **append-only**: apps and devices store
  an accessory's index.
- **Slots.** There are four: `head`, `eyes`, `face` and `neck`, and a Mind wears at most one accessory per
  slot. An accessory belongs to exactly one slot, so a request for an id in the wrong slot is refused.
- **What is stored** is an `AvatarAccessories` value: per slot an `{ id, colour? }` pick (`colour` is
  `#rrggbb`) and a `tint` flag. `parseAvatarAccessories` reads it defensively: it drops an unknown id, an id in
  the wrong slot and a bad colour (the accessory keeps its own), and anything else is nothing worn.
- **Colours.** `accessoryColours(id, pick, body, tint)` gives `main`, `dark` and `accent`. Its own: the pick's
  colour or the catalogue's, `dark` the main one's HSL lightness times 0.8, and the catalogue's accent. Tinted:
  the main colour is `featureOf(body)` (the face's colour, in OKLCH), `dark` is its lightness times 0.75, and the
  accent is the body's colour 55 % toward white; the pick is ignored.
- **In C** the same table is the X-macro `MF_AVATAR_ACCESSORIES` (id, slot, main, accent) and the constants of
  the colour rule in the generated header. `c/src/mc_accessory.c` has the lookups
  (`mind_cubo_accessory_index`, `_name`, `_slot`), what a Mind wears (`mind_cubo_anim_set_accessory`; a few
  bytes in the anim, a slot stored as index + 1 so a zeroed anim wears nothing) and the colours
  (`mind_cubo_anim_accessory_colours`).

### Body accessories: baked anchors and tracks

The head and neck accessories are baked like the bodies (`ts/tools/accessory-bake.ts`, `pnpm
bake:accessories`), so nothing seats them at run time.

- **Seating** is the accessories prototype's, ported number for number: a hat is pushed down its up
  axis until its brim rests on the body, then settles along the slope and stretches to fit; flat things
  (the bow, the bow tie) lie on the surface facing its normal; the sprout plants its stem; the scarf is
  built on each body: its band follows the convex hull of the body's slice at the neck (square on the cube,
  straight across a cloud's dents), each section lying on the surface under it; the knot, front right,
  gathers the band to half its height; and the two tails come out of the knot and hang as far as the body
  leaves room, never under 45 box units once the body is framed (`SCARF_FLOOR`). Each shape's up direction and lean, and where the bow goes instead of
  its own place, are `ACCESSORY_WEAR` (`ts/src/avatar/accessoryWear.ts`): the cube's up leans most of
  the way to its rest pose's, the cushion and the drop use theirs, and the pyramid has its own height
  and two places for the bow on a ridge.
- **Mounts.** A mounted accessory is one mesh in its own frame and, per body, a point, a rotation and a
  scale (across, up). Everything is integers: positions 1/512 of a box unit, the quaternion ×32767, the
  scale ×4096; the web module and the C tables hold the same ones.
- **Roll tracks.** The cube and the cushion roll, and an accessory must ride the turning body. Both
  bodies repeat every quarter turn about each axis of their rest frame, so the body mid-roll is the rest
  body turned ψ about one of those axes, whatever the roll's base, axis and direction. Each such axis has
  a track: the seat at ψ = k·π/16 for k = 0…8, samples 0 and 8 the rest mount itself. A renderer finds
  ψ with `rollTrackPhase` and blends the two samples around it (the quaternion normalised; the scarf's
  vertices straight). The accessories no longer tip with the roll as in the prototype (`ACCESSORY_ROLL_TIP`
  is 0): the tip swung a hat on the cube across the eyes.
- **Checks.** Every part is a closed mesh (ribbons and leaves are thin slabs, so one-sided drawing never
  opens a hole); a level stays within its triangle budget; no accessory goes deeper into the body than
  its sink; and none covers an eye (`FACE_LAYOUT`'s eyes, each in a square as wide as the ring eye) where
  the viewer sees it, at rest and at 64 moments of every roll. Where a hat would, the bake lifts it up its
  axis by the least that clears; where the bow would, it slides further up. The bow is never seen
  flat-on (12° at least). The outlines at rest are SVG paths for the silhouette fallback.

### Body accessories: drawn

A head and a neck accessory are more of the body: drawn with it, in its pass, with its shading, riding
whatever moves it.

- **Where it sits in a frame.** What it rides is head · thinking spin · ride (`RollFrame.ride`,
  `cube/accessoryMount.ts`): the wobble of every turn, a spin's or a hop's own rotation, and nothing more
  for a roll, whose rotation is in the track. A mounted accessory sits at its rest mount, or along a roll
  at the mount blended between the two track samples around the roll's phase; the scarf, built in place,
  blends its two vertex sets the same way. The body's stretch (the jiggle, a hop's squash) is applied on
  screen after it all, as for the body, but for the head accessory: it takes its own, lagging stretch in its
  own frame (`accessoryMatrices`' `own`; see «Motion»), its place still on the stretched body. `accessoryMatrices` gives the matrix, its normals' and the offset;
  `mc_accessory.c` is its C port, replayed by the parity table (`mounts`: the ride along four turns, and
  the placed matrices of three accessories every fifth frame).
- **Colour and shading.** Each part takes its role's colour (`accessoryColours`: main, dark, accent) and the
  body's rule: flat at rest, the fresnel sheen in motion, scaled by the same motion as the body.
- **Framing.** The whole view (the body, its accessories, the face layer) is drawn at a zoom about the box's
  centre and lowered by a drop (`avatarView`, the table `AVATAR_FRAMING` in `core/avatarFraming.ts`; in C
  `MF_AVATAR_FRAMING`, `mc_avatar_view`); the breath is added after it. Bare, every shape gets the cube's
  area at rest, so the shapes read as one size, unless its turns would then reach past 44 box units from the
  centre (the widest shape's reach before this framing): `tetra`, `tetrakonpeito`, `prismatri`, `nube` and
  `gominola` stop there, a few per cent smaller. With a head accessory the shape keeps that size and goes
  down just enough for the accessory's top to stay under −46; only when the body would then reach past 44
  below (any turn) does the view get smaller, by as little as that needs. A scarf's tails hang under the
  body, so a head accessory over a scarf has a row of its own, a little smaller (`FRAMED_NECK_ACCESSORIES`,
  the table's `neck`; the smallest is 0.86); a scarf alone changes nothing. The table is derived from the outlines and the meshes (`pnpm frame:avatars` prints it;
  `test/avatarFraming.test.ts` fails while it is stale). A custom C mesh is framed as the cube.
- **The web.** Each exposure draws the accessories into its depth pass and its colour pass with the body,
  one draw each, so they blur with it and hide what is behind them. Their uniform block (640 bytes) holds the
  matrices, the offset, the two vertex sets' blend, and each part's colour and bend (three rows, the offset
  in their w); the vertex's part byte picks them.
  The view keys a frame by the accessories too (`frameKey`), so a hat that moves redraws the body. The
  meshes are fetched when first worn (`createAccessoryMeshLoader`, one module per accessory); until one is
  here the silhouette shows. The silhouette fallback (no GPU, reduced motion, forced colours, a mesh still
  loading) draws the accessories' rest outlines over the hull in their colours, its viewBox framed as the
  GPU frames the body.
- **C.** One pass: the accessories' vertices and triangles go after the body's in the same lists, a material
  per triangle (0 the body, 1–3 the head accessory's main, dark and accent, 4–6 the neck's). Dressed, the
  renderer always keeps the per-cell depth (as for a self-hiding shape) and the second-nearest surface, so
  where two materials meet the edge is antialiased between their two colours: a silhouette edge over a
  surface of another material, and the line where a hat sinks into the head (its distance from the
  depths' difference over its gradient). An edge hidden behind a surface of its own material (a brim's
  back behind the crown) is no edge between two. Accessory colours take the body's sheen rule (one function
  for both) from a table per material and fresnel, built again only when the motion's share, a colour or the
  format changes (still, one pixel per material), and are dithered on RGB565 targets by the body's helpers
  (`mc_dither_565`, `mc_dither_px`). The accessories' adjacency is baked (welded by position at bake time).
- **Levels of detail.** The web and the desktop library (level 4) draw the web's meshes; the watch (level 3)
  draws its own, within 200 triangles for a hat and 250 for neckwear (`mc_acc_bodies`).
- **Work memory.** Dressed, a mesh body needs more work memory: `mind_cubo_avatar_work_size()` is 177,364
  bytes at level 3 (the hexagonal prism with the largest hat and the scarf, and the accessories' 6 KB tone
  table), where `mind_cubo_avatar_work_size_bare()`, 122,716, draws every shape undressed. With less than the
  dressed size, the body is drawn without its accessories. The desktop library starts bare and grows to the
  dressed size on the first head or neck accessory.

## Motion

Every turn of the body is a little different, so it never looks mechanical:

- **Irregular turns.** A full spin goes about an axis jittered around the chosen one. Quarter-turn rolls of
  the cube keep their exact axes so they land corner-on. Every turn carries a wobble about a random axis,
  zero at both ends: `angle(q) = wAmp * (sin(pi q) + w3 * sin(3 pi q))`. Duration varies by a random factor,
  and a spin lasts at least 1.5 s.
- **Elastic jiggle.** The body's height scale is multiplied by
  `1 + eAmp * sin(eN * pi * q) * (1 - q)^1.1`, and the width answers (`sx = 1 / sqrt(sy)`) so that the
  volume holds.
- **The face rides the wobble:** the face plane turns by 60 % of the body's wobble about the same axis.
- **The thinking spin** (`setSpin` / `mind_cubo_anim_set_spin`) turns once every 5 s. Its axis drifts
  slowly, the body stretches 3.5 % twice a turn, and on leaving it finishes the turn it is in.
- **Per-shape tables.** Each shape adds only data: a rest pose, a turn set (the cube and `cojin` roll a
  quarter turn about their own axes; the others go once round about one of their spin axes when the state
  changes, and hop when only the face changes), a face layout and a size factor. The table is generated
  into the C header as the X-macro `MF_AVATAR_SHAPES`.
- **The body accessories' secondary motion** (`cube/accessoryMotion.ts`, `mc_accessory.c`; the
  accessories prototype's, number for number, and no random numbers):
  - *Sway.* The head accessory's anchor, 12 box units up its mount, rides head · spin · ride. Its
    acceleration, from the last three anchors and the two frame times between them (`2 ((a2 - a1)/d2 -
    (a1 - a0)/d1) / (d1 + d2)`, each d at least 8 ms; `(a2 - 2 a1 + a0) / d²` at a steady rate), is read in
    the accessory's own frame and pulls two damped springs (k 160, c 9, two semi-implicit half steps, dt
    capped at 50 ms): the hat leans away from where it is pushed, about its own x and z, up to 0.5 rad.
    Uneven frames (a dropped one, the watch's real elapsed time) read a steady speed as no acceleration,
    and a frame with no time is skipped. In quiet mode the springs snap home within 1e-4 rad, so a still
    face stops redrawing; another hat, another body, a flat silhouette or reduced motion starts them at
    rest. The web redraws every frame while the springs still swing (their amplitude, not the angle
    alone) or a landed turn's lag is easing out.
  - *Bends.* Each part bends with the sway by its baked `flex` about the mount's origin (`F = RX(x·flex) ·
    RZ(z·flex)`), and a part with `flex2` bends again about its `pivot` first (the pompom, the sprout's
    leaves, the beret's stalk): `A = F·F2`, `b = F(pivot - F2·pivot)`. The bow tie bends a little with
    the hat's sway (0.12); the scarf not at all. The web packs `A` and `b` per part; C bends each part
    once a frame (`mc_body_dress`, in PSRAM on the watch) and picks it per vertex by its part byte.
  - *Lagging jiggle.* The head accessory's height scale is the turn's stretch 0.07 of the turn earlier,
    its excess over 1 times 1.4, times the thinking spin's: `(1 + (s(q - 0.07) - 1) · 1.4) · spin`. When
    the turn lands (or is cut short) at progress p, what the hat still had, `s(p - 0.07)`, eases out over
    0.07 of the turn as `(1 - u)²` instead of snapping (`hatLagLeft`). The C scene's
    `dress.hat_stretch_m1` is the hat's height scale over the body's, minus 1: 0 stretches it as the body.

  The parity table's `motion` section replays all three on a scripted head path through four turns, one
  on uneven frames.
- **Reduced motion** (`prefers-reduced-motion`): no wobble, no jiggle, no spin drift and no sway.

Breath, blinks, saccades, head movement, speech gestures, sleeping and waking do not depend on the shape.
