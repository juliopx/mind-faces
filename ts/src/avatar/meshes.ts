import type { AvatarShapeId } from '../core/avatarShapes.js';
import {
  createAvatarMeshLoader as createPickedMeshLoader, importAvatarTopology, type AvatarMeshLoader, type AvatarMeshModule,
  type AvatarMeshImporters, type AvatarTopologyModule,
} from './meshLoader.js';

/*
 * The baked meshes of every shape, loaded on demand (docs/design.md): one module
 * per shape, each behind its own literal dynamic import, so a bundler splits every mesh into its own
 * chunk and a page fetches only the meshes it draws. A bundler still emits all 14 chunks, and a build
 * that inlines its dynamic imports (one file) holds all 14: a page that knows its shapes gives them to
 * `mind-faces/avatar/lean`'s loader instead (meshLoader.ts). `mind-faces/avatar` uses this table.
 */

export * from './meshLoader.js';

/** One literal import per shape: what lets a bundler split them (and the isolation guard allows). */
export const AVATAR_MESH_IMPORTERS: Readonly<Record<AvatarShapeId, () => Promise<AvatarMeshModule>>> = {
  cubo: () => import('./meshes/cubo.js'),
  bola: () => import('./meshes/bola.js'),
  cojin: () => import('./meshes/cojin.js'),
  malvavisco: () => import('./meshes/malvavisco.js'),
  gominola: () => import('./meshes/gominola.js'),
  gota: () => import('./meshes/gota.js'),
  nube: () => import('./meshes/nube.js'),
  konpeito: () => import('./meshes/konpeito.js'),
  tetra: () => import('./meshes/tetra.js'),
  piramide: () => import('./meshes/piramide.js'),
  prismatri: () => import('./meshes/prismatri.js'),
  prismahex: () => import('./meshes/prismahex.js'),
  octaedro: () => import('./meshes/octaedro.js'),
  tetrakonpeito: () => import('./meshes/tetrakonpeito.js'),
};

/** A mesh loader, for every shape unless `importers` names fewer (meshLoader.ts). */
export function createAvatarMeshLoader(
  importers: AvatarMeshImporters = AVATAR_MESH_IMPORTERS,
  importTopology: () => Promise<AvatarTopologyModule> = importAvatarTopology,
  now?: () => number,
): AvatarMeshLoader {
  return createPickedMeshLoader(importers, importTopology, now);
}

let shared: AvatarMeshLoader | null = null;

/** The page's mesh loader. */
export function avatarMeshes(): AvatarMeshLoader {
  shared ??= createAvatarMeshLoader();
  return shared;
}
