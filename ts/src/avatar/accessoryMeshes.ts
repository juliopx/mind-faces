import { createAccessoryMeshLoader as createPickedLoader, type AccessoryMeshImporters, type AccessoryMeshLoader, type AccessoryMeshModule } from './accessoryLoader.js';
import type { BodyAccessoryId } from './accessoryWear.js';

/*
 * The baked body accessories, loaded on demand (docs/design.md, "Body accessories: drawn"): one module
 * per accessory behind its own literal dynamic import, so a bundler splits each into its own chunk and a
 * page fetches only those it draws. `mind-faces/avatar` uses this table; `mind-faces/avatar/lean` leaves
 * it out, and a page gives its own loader (accessoryLoader.ts).
 */

export * from './accessoryLoader.js';

/** One literal import per body accessory: what lets a bundler split them (and the isolation guard allows). */
export const AVATAR_ACCESSORY_IMPORTERS: Readonly<Record<BodyAccessoryId, () => Promise<AccessoryMeshModule>>> = {
  copa: () => import('./accessories/copa.js'),
  gorro: () => import('./accessories/gorro.js'),
  boina: () => import('./accessories/boina.js'),
  corona: () => import('./accessories/corona.js'),
  lazo: () => import('./accessories/lazo.js'),
  brote: () => import('./accessories/brote.js'),
  pajarita: () => import('./accessories/pajarita.js'),
  bufanda: () => import('./accessories/bufanda.js'),
};

/** An accessory loader, for every body accessory unless `importers` names fewer. */
export function createAccessoryMeshLoader(
  importers: AccessoryMeshImporters = AVATAR_ACCESSORY_IMPORTERS,
  now?: () => number,
): AccessoryMeshLoader {
  return createPickedLoader(importers, now);
}

let shared: AccessoryMeshLoader | null = null;

/** The page's accessory loader. */
export function avatarAccessoryMeshes(): AccessoryMeshLoader {
  shared ??= createAccessoryMeshLoader();
  return shared;
}
