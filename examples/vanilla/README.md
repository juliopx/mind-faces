# vanilla: `AvatarView` and `faceLoop()` with no framework

A page with no framework that draws Mind's cube with `AvatarView` from the lean entry
(`mind-faces/avatar/lean`), so the build holds one mesh (the cube's) instead of all 14, moved by the
shared loop (`faceLoop()`), and changes its state every three seconds.

```sh
npm install
npm run dev      # http://localhost:5173
npm run build    # type-checks, then writes dist/
```

Vite here only bundles; any bundler works. Without one, map the entries in an import map, as
[`ts/README.md`](../../ts/README.md) shows ("CSS"), one entry per mesh for the lean entry.

It installs `mind-faces` from npm. Before its first release, or to try a change to the library, pack it
and install the tarball: `cd ../../ts && pnpm pack`, then `npm install ../../ts/mind-faces-<version>.tgz`
here. The repository's check (`pnpm check` in `ts/`) type-checks and builds this example against the
packed package.
