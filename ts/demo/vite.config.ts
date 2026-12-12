import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/*
 * The demo page of mind-faces (FACES_LIBRARY_PLAN.md block B). From the package: `pnpm demo` serves
 * it on DEMO_PORT, `pnpm demo:build` writes demo/dist (git-ignored). The page names the library by
 * its public entries (`mind-faces/react`…), as any host would. Vite does not resolve a package's
 * imports of its own name, so each entry of package.json `exports` becomes an alias to its file:
 * the aliases come from the manifest, so they cannot drift from it, and nothing else of the
 * workspace is reachable from the page.
 */

const DEMO_PORT = 5180;
const PACKAGE_ROOT = new URL('../', import.meta.url);

interface Manifest { name: string; exports: Record<string, string> }
const manifest = JSON.parse(readFileSync(new URL('package.json', PACKAGE_ROOT), 'utf8')) as Manifest;

/** `./core` → `mind-faces/core`, pointing at the file the manifest names. */
const entries = Object.entries(manifest.exports).map(([key, target]) => ({
  find: `${manifest.name}${key.slice(1)}`,
  replacement: fileURLToPath(new URL(target, PACKAGE_ROOT)),
}));

export default defineConfig({
  plugins: [react()],
  resolve: { alias: entries },
  // Relative URLs: the built demo (demo/dist) opens from any folder or static server, a phone's included.
  base: './',
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('index.html', import.meta.url)),
        capture: fileURLToPath(new URL('capture.html', import.meta.url)),
      },
    },
  },
  server: { port: DEMO_PORT },
  preview: { port: DEMO_PORT },
});
