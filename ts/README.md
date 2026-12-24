# mind-faces

Mind's face as a library: the expression catalogue, the face's motion, the avatar renderer that draws
it and a React component around it. It imports nothing from the app that hosts it, so any page can show
Mind's face. It is the TypeScript half of the `mind-faces` repository; the C engine that draws the
same face on a microcontroller or a desktop app is the other half, in `../c`. Commands below run in
this folder, after `pnpm install`.

**Live demo, in English and Spanish:** <https://juliopx.github.io/mind-faces/>

## Install

The package is published on npm as `mind-faces`. To try an unreleased change, build it from this folder
(`pnpm pack` writes the tarball that `npm install ./mind-faces-<version>.tgz` installs).

```sh
npm install mind-faces        # or: pnpm add mind-faces, yarn add mind-faces
npm install react react-dom   # only for mind-faces/react (React 19)
npm install -D @types/react   # only with TypeScript and mind-faces/react: its declarations name React's types
```

The package is ES modules with TypeScript declarations, for any bundler (Vite, webpack, Rollup, esbuild,
Parcel) or a browser's import map. React is an optional peer dependency (`^19.0.0`): only `mind-faces/react`
imports it. Its tooling needs Node 22 or newer. Small apps that use it are in
[`../examples`](../examples): React with Vite, and a page with no framework.

## Quick start

The 14 shape ids and the emotion names are Spanish words (`alegria`, `nube`, `gota`): they are stored by the
apps that use the library, so they never change (`docs/design.md`, "Avatar bodies"). The shapes are
`AVATAR_SHAPES`, from `mind-faces/core`; the 79 emotions are `DEFAULT_EXPRESSIONS` (name, glyph, family),
from `mind-faces/catalogue`.

### React

```tsx
import { derivePalette } from 'mind-faces/core';
import { Face } from 'mind-faces/react';
import 'mind-faces/face.css';

// One colour for idle; the rest of the palette comes from it.
const palette = derivePalette({ idle: '#69cea9' });

export function Hello() {
  return <Face emotion="alegria" shape="nube" palette={palette} size="lg" live />;
}
```

### Vanilla JS

`AvatarView` draws one face in a box; the shared loop (`faceLoop()`) moves every face on the page.

```js
import { AvatarView } from 'mind-faces/avatar';
import { derivePalette, resolveGlyph } from 'mind-faces/core';
import { faceLoop } from 'mind-faces/cube';
import 'mind-faces/face.css';

// `box` is a <span class="face face-lg">. Returns how to remove the face.
export function mount(box) {
  const view = new AvatarView(box, {
    shape: 'gota',
    state: 'idle',
    glyph: resolveGlyph('curiosidad'),
    size: 'lg',
    palette: derivePalette({ idle: '#f59d8a' }),
  });
  // The shared loop moves it: blinks, breathing, glances.
  const rig = faceLoop().register(
    { face: box, head: box, renderer: view },
    { size: 'lg', layout: 'parts', knocked: false },
  );
  return () => { rig.unregister(); view.dispose(); };
}
```

### CSS

Import `mind-faces/face.css` once, globally (the snippets above do). The page provides two variables and
colours each state:

```css
:root { --font-mono: ui-monospace, monospace; --current-color: #b19cd9; }
html[data-state='thinking'] { --current-color: #00bbff; }

/* Optional: the size of the big face (xl). */
.hero { --face-xl-size: 9rem; }
```

Without a bundler, link the stylesheet (`node_modules/mind-faces/dist/react/face.css`) and map the
entries you use in an import map:

```html
<link rel="stylesheet" href="/node_modules/mind-faces/dist/react/face.css">
<script type="importmap">
  { "imports": {
      "mind-faces/avatar": "/node_modules/mind-faces/dist/avatar/index.js",
      "mind-faces/core": "/node_modules/mind-faces/dist/core/index.js",
      "mind-faces/cube": "/node_modules/mind-faces/dist/cube/index.js",
      "mind-faces/catalogue": "/node_modules/mind-faces/dist/catalogue/index.js" } }
</script>
```

The modules inside `dist/` reach each other by relative paths, so only the names the page itself
imports need an entry. With the lean entry ("Only the meshes you draw"), map it and each mesh the page
names, one entry per mesh: a prefix entry (`"mind-faces/avatar/meshes/"`) would map `…/meshes/cubo` to a
file with no `.js`.

```html
<script type="importmap">
  { "imports": {
      "mind-faces/avatar/lean": "/node_modules/mind-faces/dist/avatar/lean.js",
      "mind-faces/avatar/meshes/cubo": "/node_modules/mind-faces/dist/avatar/meshes/cubo.js",
      "mind-faces/core": "/node_modules/mind-faces/dist/core/index.js",
      "mind-faces/cube": "/node_modules/mind-faces/dist/cube/index.js" } }
</script>
```

### Only the meshes you draw

Each of the 14 body shapes is a baked mesh of about 27 KB, in a module of its own that loads when a face
first draws that shape (with the shared triangles, 41 KB, the first time). With `mind-faces/avatar` any
shape can be drawn, so a bundler emits all 14 meshes, and a build that inlines its dynamic imports (one
file) holds all of them. A page that knows its shapes uses `mind-faces/avatar/lean` instead: the same
entry, whose `AvatarView` takes the mesh loader in `env.meshes` and whose `createAvatarMeshLoader` takes
the shapes it may load:

```js
import { AvatarView, createAvatarMeshLoader } from 'mind-faces/avatar/lean';

const meshes = createAvatarMeshLoader({
  cubo: () => import('mind-faces/avatar/meshes/cubo'),   // its own chunk, fetched when first drawn
});
const view = new AvatarView(box, { shape: 'cubo', state: 'idle', glyph: '•ᴗ•', size: 'xl', env: { meshes } });
```

A shape the loader was not given is drawn as its flat silhouette, with one console warning per loader
and shape; the loader is not asked for it again. The body accessories are the same: the lean `AvatarView`
draws hats and neckwear only from `env.accessories`, a loader with the accessories the page offers, and
leaves out (warned once) any it was not given. For a page with one shape (the cube),
built with Vite (`examples/vanilla`): 25 JS files and about 1,125 KB with `mind-faces/avatar` (the eight body
accessories among them, the scarf 377 KB), 4 files and 276 KB with `mind-faces/avatar/lean`; inlined into
one file, about 1,127 KB (about 590 KB gzipped) against 276 KB (118 KB). Either way the page fetches the same 207 KB;
the accessories' outlines (63 KB, their own chunk) only when a face wears one. `Face`
(`mind-faces/react`) uses `mind-faces/avatar`'s loaders.

```js
import { createAccessoryMeshLoader } from 'mind-faces/avatar/lean';

const accessories = createAccessoryMeshLoader({
  copa: () => import('mind-faces/avatar/accessories/copa'),
});
new AvatarView(box, { shape: 'cubo', state: 'idle', glyph: '•ᴗ•', size: 'xl', accessories: { head: { id: 'copa' } }, env: { meshes, accessories } });
```

## Entries

| Import | What it is for | Needs |
|---|---|---|
| `mind-faces/avatar` | The avatar bodies (docs/design.md): the 14 shapes (`AVATAR_SHAPE_TABLE`: distance function, rest pose, turn set, face layout, size), their rest outlines as SVG paths (`AVATAR_SILHOUETTES`), the baked meshes' format (`decodeAvatarMesh`; the meshes load on demand from `src/avatar/meshes/<id>.ts`), and the renderer: the page's GPU (`avatarGpu()`: WebGPU, else WebGL2, else none), the shading and `AvatarView`, the face's one renderer | the data: nothing; the renderer: the DOM |
| `mind-faces/avatar/lean` | `mind-faces/avatar` without the table of every shape's and every body accessory's mesh: `AvatarView` needs `env.meshes`, a loader from `createAvatarMeshLoader({ <shape>: () => import('mind-faces/avatar/meshes/<shape>') })` with the shapes the page draws, and draws hats and neckwear only with `env.accessories`, from `createAccessoryMeshLoader` ("Only the meshes you draw") | as `mind-faces/avatar` |
| `mind-faces/avatar/meshes/<shape>` | One shape's baked mesh (`MESH`), for the lean loader; `…/meshes/topology` is the shared triangles (`TOPOLOGY`) | nothing |
| `mind-faces/avatar/accessories/<id>` | One body accessory's baked mesh (`ACCESSORY`: `copa`, `gorro`, `boina`, `corona`, `lazo`, `brote`, `pajarita`, `bufanda`), for the lean entry's `createAccessoryMeshLoader` | nothing |
| `mind-faces/catalogue` | The 79 default expressions (`DEFAULT_EXPRESSIONS`: name, glyph, family), the state faces (`STATE_FACES`), glyph helpers (`faceParts`, `graphemes`), the `EXPRESSIONS.md` parser and the scanner that finds expressions in text (`findEmotions`, `EmotionScanner`) | nothing: runs on a server too |
| `mind-faces/core` | The pure logic: the states (`FaceState`, `FACE_STATES`), which emotion to draw (`stateEmotion`, `resolveGlyph`), the emotion on show (`emotionStore`), the motion (`FaceMotion`), the mouth (`Mouth`, `charDuration`), the text driver (`TextEmotionDriver`), an avatar's accessories (`AVATAR_ACCESSORIES`, `parseAvatarAccessories`, `accessoryColours`) and an avatar's colours (`derivePalette`, `DEFAULT_PALETTE`, `NEUTRAL_TOKENS`, `harmonise`, `PASTELS`, `rollNewEntityAvatar`, `contrastReport`) | nothing: no DOM |
| `mind-faces/cube` | The browser half of the motion: the roll and the spin (`CubeRoll`, `CubeSpin`), the rig, the painted face layer (`FacePlane`) and its accessories (`faceAccessoryParts`, `FaceAccessoryMotion`), the one shared animation loop (`faceLoop()`) and the reader of the page's state (`notifyFaceState`, `currentFaceState`). The body is `mind-faces/avatar`'s | the DOM |
| `mind-faces/react` | `Face`, the face as a React component (Mind's cube by default), `preloadAvatarView()` and `MindMoodContext` | React 19 (peer dependency) |
| `mind-faces/face.css` | The face's box and the avatar's layers | import it once, globally |
| `mind-faces/package.json` | The manifest, for tools that read the version | nothing |

## Use it on a page

```tsx
import { useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { emotionStore, stateEmotion, type FaceState } from 'mind-faces/core';
import { faceLoop, notifyFaceState } from 'mind-faces/cube';
import { Face } from 'mind-faces/react';
import 'mind-faces/face.css';

// 1. The page owns its state: write html[data-state], then tell the library.
function showState(state: FaceState) {
  document.documentElement.dataset.state = state;
  notifyFaceState();
}

// 2. The face: the emotion on show, else the state's own face (`calma` while idle).
function MindFace({ state }: { state: FaceState }) {
  const shown = useSyncExternalStore(emotionStore.subscribe, emotionStore.getSnapshot);
  const knocked = state === 'error';
  const emotion = stateEmotion({ state, energy: null, knocked, shown }, 'calma');
  return <Face emotion={emotion} size="xl" live knocked={knocked} cubeState={state} />;
}

createRoot(document.getElementById('root')!).render(<MindFace state="speaking" />);
showState('speaking');

// 3. An expression: show it by name; clear() brings the state's face back.
emotionStore.show('alegria', 'voice');

// 4. The mouth follows words: each word plays letter by letter; null shuts it.
faceLoop().mouthWord('hola');
faceLoop().mouthWord(null);
```

The page provides two variables, and colours the state:

```css
:root { --font-mono: ui-monospace, monospace; --current-color: #b19cd9; }
html[data-state='thinking'] { --current-color: #00bbff; }
```

Without them the face still draws, in the inherited font and colour. `--face-xl-size` is the optional
variable a page sets, on an ancestor, to size the `xl` face; without it `xl` is `clamp(4rem, 16vmin, 9rem)`.
The body's colours are its palette's: `Face` with no `shape` and no `palette` is Mind's cube in Mind's
colours (`DEFAULT_PALETTE`, the cube's pastels). `<Face shape="nube" palette={derivePalette(…)} />` draws
another avatar.

Accessories: `<Face accessories={{ eyes: { id: 'gafas' }, face: { id: 'manillar', colour: '#5b3d2e' } }} />`
dresses the face (an `AvatarAccessories` value from `mind-faces/core`; compared by value, so a new object
with the same picks changes nothing). The eyes and face slots are drawn on the face plane: `gafas`,
`gafasdesol` (they hide the eyes but the brows) and `monoculo`; `manillar`, `morsa` and `bigotito` (the
mouth moves down under them). They react to the expression and to talking, in their own colours or, with
`tint: true`, the body's. The head and neck slots are drawn with the body, by the GPU: `copa`, `gorro`,
`boina`, `corona`, `lazo` and `brote` on the head, `pajarita` and `bufanda` at the neck. They sit on each
of the 14 shapes, ride its turns, spins and hops, blur with it and take its sheen in motion; while a head
accessory is worn the whole face is drawn at 0.8 and a little lower, so the hat fits the box. They show at
every size, and on the flat silhouette (no GPU, reduced motion, forced colours) as their rest outlines.
Each one's mesh loads the first time a face wears it (8 to 30 KB a hat, the scarf 377 KB: it is built on
each body); until then the face shows its silhouette with the accessory's outline. Without React, pass
`accessories` in `AvatarView`'s options or call `view.setAccessories(…)`. The face parts themselves are
`mind-faces/cube`'s (`faceAccessoryParts`, `faceTraits`, `FaceAccessoryMotion`).

The motion blur is configurable: `<Face shutterMs={…} />` sets how long, in ms, each frame of a turn or of
the thinking spin is exposed. Without it the face uses the library's default, `SHUTTER_MS` from
`mind-faces/avatar` (50 ms, 1/20 s); `0` turns the blur off, and values are clamped to `MAX_SHUTTER_MS`
(100 ms). Without React, pass `shutterMs` in `AvatarView`'s options, or change it later with
`view.setShutter(ms)` (`undefined` goes back to the default).

The face's body is drawn by the avatar renderer (`AvatarView`): WebGPU, else WebGL2, else the shape's flat
silhouette, which also stands in under reduced motion and in forced colours. `Face` loads the renderer as a
chunk of its own when the first face mounts; until it is here (and if it cannot load) a face shows its shape at
rest, the silhouette in the state's colour, with the face on it for the cube. An app that knows it will show a
face can call `preloadAvatarView()` early, so the first face is drawn in its first frame.

`--face-pivot-depth` and `--face-perspective` are defined nowhere. Only a glyph rig (a face registered
with spans instead of a renderer) reads them: when a page does not define them its inline transform is
invalid and computes to `none`, so the glyph face loses its head turn and nothing throws. `Face` draws an
avatar, which does not read them.

Sizes: `md` (20px type), `lg` (32px) and `xl` (large, `--face-xl-size`). A face moves only when it
is `live`, rendered, the tab is visible and the person has no reduced-motion preference.

## The demo

`demo/` is the library's public page, in English and Spanish: what the library is, how it works and how to use it,
around a live playground of everything it draws (states, voice, the 14 shapes, a colour
playground over `derivePalette`, `harmonise` and `rollNewEntityAvatar`, the expressions, the sizes and
the grid of every shape in every state). It uses the library only through its public entries.

- One Mind for the whole page (`mind.ts`); its palette's tokens for the state on show colour the page
  (`theme.ts`), in a dark and a light theme.
- Two layouts, switching at 820px: on a phone the face is pinned small over one group of controls at a
  time; on a desktop it has a column of its own beside them.
- English or Spanish: the first of the browser's preferred languages that is either decides, English
  otherwise; the header's ES / EN switch overrides it and is remembered (`localStorage`). Every text is
  in `demo/i18n.ts`, one dictionary per language with the same keys (`test/demoLanguage.test.ts`);
  `language.tsx` hands it down and sets `<html lang>`. Code samples, the catalogue's expression names
  and the Spanish speech-gesture words stay as they are in both languages.
- The code samples it shows are the files of `demo/samples/`, type-checked and run by the page itself.
- The demo mode is on by default. `?shape=nube`, `?gpu=webgl2|none|auto`, `?perf` (opens the performance
  box) and `?bench` (runs its scripted minute, demo mode off) are its URL parameters.
- No external origin: the fonts are bundled (`demo/fonts/`, SIL Open Font License 1.1).
- `capture.html` is a separate capture tool for a headless browser.

```sh
pnpm demo        # http://localhost:5180
pnpm demo:build  # writes demo/dist (not tracked)
```

## Rules

The guard (`test/isolation.test.ts`, its checker `test/importGuard.ts`) holds these:

- The library imports nothing from its host: no app path, no other workspace package, no Node API.
  Only `src/react/` names a bare module, and only `react`.
- `src/` may hold only `.ts`, `.tsx` and `.css` files, so nothing unread lives there; a `dist` or
  `node_modules` folder in it, or a symlink anywhere in `src/` or `demo/`, fails.
- Every static import is checked (type-only, `export … from`, `require`, `/// <reference>`, a dynamic
  `import('literal')`, CSS `@import`, `url()` and quoted paths, matched case-insensitively). A relative
  path must stay inside `src/`.
- Forbidden in `src/` by plain text, comments included: `import.meta.glob`, `new URL(` with
  `import.meta.url`, `require.resolve`, a dynamic `import(` whose argument is not a string literal and
  a `@jsxImportSource` pragma. `import.meta.hot` is fine.
- The entries are layered: `catalogue` imports no other entry, `core` only `catalogue`, `cube` only
  `core` and `catalogue`, `avatar` only those three; `react` may use them all. A directory import (`'../react'`) counts.
- `package.json`: no `dependencies`, no `optionalDependencies`, no `imports`, React the only peer,
  every `exports` target a string path inside `./src/` that exists (a pattern: one `*`, in a folder that
  exists) but `./package.json`, which exports the manifest as itself, and `publishConfig.exports` the same subpaths on the build (`./dist/…`: `types` first, then
  `import`; the stylesheet as itself).
- The demo (`demo/`, with `index.html`'s `<script src>` and `<link href>`) uses the library only through
  its public entries (`mind-faces/…`); a relative path into `src/` fails. It may also name `react` and
  `react-dom/client`, and `vite.config.ts` also `vite`, `@vitejs/plugin-react`, `node:fs`, `node:url`.
- The C header's generator (`c/`) and the avatar bake (`tools/`) are Node tooling: each may name paths
  inside its own folder and `src/` and Node's builtins, nothing else; `src/` may not reach into them, and
  neither is an `exports` entry.
- Not covered: `test/` is not scanned.

## The npm package

The tracked `package.json` exports the TypeScript sources: the apps that pin this repository as a git
submodule (Mind's own web app and landing page, shown as examples of consumers; you install from npm
instead) link this folder and import the sources through their
bundler, with nothing to build. The published package is the build: `pnpm pack` and `pnpm publish` run
`prepack` (`tools/build.ts`: `dist/` from scratch with `tsc -p tsconfig.build.json`, the stylesheet, and
the repository's LICENSE and NOTICE copied here) and write `publishConfig.exports` (the build's `.js` and
`.d.ts`) over `exports` in the manifest they pack. npm does not, so the `prepack` hook refuses any other
packer. `prepublishOnly` runs `pnpm check:package`, the package's own check; the whole check (`pnpm check`)
runs on every pull request and before a release. Releases are cut by release-please and published from
CI: [`../CONTRIBUTING.md`](../CONTRIBUTING.md), "Releases".

```sh
pnpm build           # dist/: the ES modules, their declarations and face.css
pnpm check:package   # packs, lints (publint, attw), installs into an empty project, imports, type-checks
```

## The avatar bake

`tools/avatar-bake.ts` bakes each shape's distance function (`src/avatar/shapes.ts`, ported from the original
shapes prototype, not in this repository) onto the shared icosphere, relaxed towards the tight curves: level 4 for the web and the
desktop library, level 3 for the watch. It writes the web meshes (`src/avatar/meshes/`, int16 + octahedral
normals, 20,496 bytes a shape), the C tables (one source per level, `../c/src/mc_mesh_shapes_l3.c` for the
watch and `_l4.c` for the desktop library, and `../c/src/mc_mesh_shapes.h`; the ESP-IDF component compiles
the level-3 tables and the desktop library the level-4 ones) and the
silhouettes (`src/avatar/silhouettes.ts`), and checks every mesh: on the surface, no flipped triangle,
closed, and its outline error at 64 orientations and its rest poses (limit 1 px on the web and the desktop,
2 px on the watch). Any failure exits 1; raising a level is a design decision, not the tool's.
One process, about two minutes.

```sh
pnpm bake:avatar           # bakes, checks and writes the outputs
pnpm bake:avatar --check   # fails while a committed output differs from a fresh bake
```

`pnpm bake:avatar --check` is the gate after any change to the bake tools (`tools/avatarBake*.ts`,
`tools/avatar-bake.ts`) or to their inputs. Every output carries the bake's hash
(`tools/avatarBakeOutputs.ts`, `BAKE_INPUTS`, read with LF line ends): `test/avatarBake.test.ts` fails while
one is stale, and rebakes three shapes (cubo, bola, tetrakonpeito) to compare byte for byte
(`AVATAR_BAKE_FULL=1`: all 14). Inputs and outputs are LF on every platform (`../.gitattributes`).

## The accessory bake

`tools/accessory-bake.ts` builds the eight body accessories (`copa`, `gorro`, `boina`, `corona`, `lazo`,
`brote`, `pajarita`, `bufanda`; `src/avatar/accessoryWear.ts`) from the accessories prototype's builders
(`tools/accessoryBuild.ts`) and seats them on every body (`tools/accessorySeat.ts`, the prototype's
`seatHat`, `seatFlat` and `mountFor`) at two levels of detail: the web's and the desktop library's,
round at the size of a phone's or a car's screen (the scarf, baked for every body and pose, still shows its
facets there), and the watch's (head at most 200 triangles, neck 250). It writes one module per
accessory (`src/avatar/accessories/<id>.ts`: int16 positions, octahedral normals and a part byte per
vertex, `src/avatar/accessoryCodec.ts`), the rest outlines per shape and accessory
(`src/avatar/accessorySilhouettes.ts`) and the C tables (`../c/src/mc_mesh_accessories.h`, `_l3.c` for the
watch and `_l4.c` for the desktop library: about 113 KB and 304 KB of flash, the scarf most of it). A
mounted accessory is one mesh and a mount per body; the scarf is built on each body, one topology with
its own vertices. The bodies that roll (cubo, cojín) also get a track per axis of their rest frame: the
seat every eighth of a quarter turn, which a renderer blends between (`rollTrackPhase`).

It fails (exit 1) when a part is not closed, a level is over its triangle budget, an accessory goes
deeper into a body than its sink, a track's ends are not the rest mount, an accessory covers an eye at
rest or at any moment of a roll, or the bow faces the viewer flat-on. Its own command and hash, apart from
the avatar bake: it reads the bodies' distance functions but never touches their meshes. A few seconds.

```sh
pnpm bake:accessories           # bakes, checks and writes the outputs
pnpm bake:accessories --check   # fails on a check or while a committed output differs from a fresh bake
```

The hash covers `ACCESSORY_BAKE_INPUTS` (`tools/accessoryBakeOutputs.ts`, read with LF line ends);
`test/accessoryBake.test.ts` fails while an output is stale, rebakes every accessory to compare byte for
byte, and checks the committed data again: closed, budgets, depth, track ends, the eyes along every roll,
the bow.

## The C header

`c/mind_faces.h` holds the library's numbers for a C engine (`mind_cubo`, in `../c`): motion, mouth,
states, the cube, the roll and spin, the rig, the face layout, the colours and the default
expressions. It is generated and committed; every name starts `MF_`, scalars are float literals that
read back as the same float32, tables are X-macros, strings UTF-8 with `\x` escapes. A comment that
starts with `±` marks a half-range `v` (drawn from or clamped to `[-v, +v]`); the face states
(`MF_FACE_STATES`, 5 rows) and the cube's (`MF_CUBE_STATES`, 6 rows, which index the pastel and the state
faces) are two different enums. A completeness test makes every new library constant a decision.

```sh
pnpm generate:c                    # rewrites c/mind_faces.h from the library
sh c/check/check.sh                # compiles it as C99 and C++ with -Werror (needs cc)
sh ../c/host/sync_faces.sh         # regenerates it and copies it to the C engine (../c/src)
sh ../c/host/sync_faces.sh --check # fails while either copy is stale
```

The rule: change a constant → `../c/host/sync_faces.sh` → commit the TypeScript and both headers.
`test/cHeader.test.ts` fails while the committed header is stale. Left out on purpose: motion blur, size calibration and px floors, anything
DOM or CSS, and the eye and mouth drawings (the C engine builds them in code; generating them is a
later step).

## Not in it yet

- The eye and mouth drawings as data for the C engine (`../c`): it is a hand port of the cube, and
  only its numbers come from `c/mind_faces.h`.
- The bridges that stay in Mind's own web app (the app's own face code, private; you do not need them): the entity's own expression map, the
  speech-timed emotions and mouth of a spoken reply, the text driver's React hook and the knocked
  latch.
