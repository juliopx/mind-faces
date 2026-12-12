# react-vite: the `Face` component

A React 19 page, built with Vite, that shows one face (the `nube` shape in a palette derived from one
colour) and buttons that change Mind's state.

```sh
npm install
npm run dev      # http://localhost:5173
npm run build    # type-checks, then writes dist/
```

What it shows (`src/main.tsx`): `Face` from `mind-faces/react`, the stylesheet `mind-faces/face.css`
imported once, and the page owning its state (`html[data-state]`, then `notifyFaceState()`). The
library's guide: [`ts/README.md`](../../ts/README.md).

It installs `mind-faces` from npm. Before its first release, or to try a change to the library, pack it
and install the tarball: `cd ../../ts && pnpm pack`, then `npm install ../../ts/mind-faces-<version>.tgz`
here. The repository's check (`pnpm check` in `ts/`) type-checks and builds this example against the
packed package.
