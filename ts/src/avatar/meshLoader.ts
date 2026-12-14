import type { AvatarShapeId } from '../core/avatarShapes.js';
import { bytesFromBase64, decodeAvatarTopology, type AvatarMeshData, type AvatarTopologyData } from './meshCodec.js';

/*
 * The mesh loader (docs/design.md), with the meshes it may load given by the
 * caller: `createAvatarMeshLoader({ cubo: () => import('mind-faces/avatar/meshes/cubo') })` puts only
 * the cube's mesh in a page's build. The full table of the 14 shapes is `meshes.ts`'s, which
 * `mind-faces/avatar` uses by default; this module names none of them, so `mind-faces/avatar/lean`
 * leaves every mesh out of a bundle unless the page imports it. The level's shared triangles
 * (`meshes/topology.ts`) load with the first mesh, from their own module. Each mesh is fetched and
 * decoded once per loader, whatever the number of faces.
 */

/** A mesh ready for a GPU: its vertices as the bake wrote them (8 bytes each, meshCodec.ts) and the
 *  level's triangles. */
export interface LoadedAvatarMesh {
  readonly id: AvatarShapeId;
  /** Box units at a position value of ±32767 (the shader multiplies the snorm position by it). */
  readonly extent: number;
  readonly vertexCount: number;
  readonly vertices: Uint8Array;
  /** The triangles, 3 corners each, counter-clockwise seen from outside (shared by every shape). */
  readonly indices: Uint16Array;
  readonly selfHiding: boolean;
}

/** What a mesh module exports (`meshes/<id>.ts`, `mind-faces/avatar/meshes/<id>`). */
export type AvatarMeshModule = { readonly MESH: AvatarMeshData };
/** What the shared triangles' module exports (`meshes/topology.ts`, `mind-faces/avatar/meshes/topology`). */
export type AvatarTopologyModule = { readonly TOPOLOGY: AvatarTopologyData };
/** The shapes a loader may load, each with the import of its module. A shape left out is refused. */
export type AvatarMeshImporters = Readonly<Partial<Record<AvatarShapeId, () => Promise<AvatarMeshModule>>>>;

/** The loader was not given an importer for the shape (`createAvatarMeshLoader({ <shape>: … })`): asking
 *  again will not help, so the view warns once and keeps the shape's silhouette. */
export class AvatarMeshMissingError extends RangeError {
  constructor(readonly shape: AvatarShapeId) {
    super(`no mesh importer for ${shape}: give createAvatarMeshLoader one for each shape the page draws`);
    this.name = 'AvatarMeshMissingError';
  }
}

export const importAvatarTopology = (): Promise<AvatarTopologyModule> => import('./meshes/topology.js');

export interface AvatarMeshLoader {
  /** The mesh, fetched and decoded on the first call (later calls share the same promise). A failed
   *  fetch is remembered for a while (MESH_RETRY_MS, doubling per failure up to MESH_RETRY_MAX_MS):
   *  a call within it gets the same failure without fetching. */
  load(id: AvatarShapeId): Promise<LoadedAvatarMesh>;
  /** How long until a failed mesh may be fetched again (ms); 0 when it may be now. */
  retryIn(id: AvatarShapeId): number;
  /** The mesh if it is loaded already, else undefined (and nothing is fetched). */
  get(id: AvatarShapeId): LoadedAvatarMesh | undefined;
}

/** A failed mesh is fetched again after this long, doubling with each failure up to the max. */
export const MESH_RETRY_MS = 1000;
export const MESH_RETRY_MAX_MS = 60_000;

export function createAvatarMeshLoader(
  importers: AvatarMeshImporters,
  importTopology: () => Promise<AvatarTopologyModule> = importAvatarTopology,
  now: () => number = () => performance.now(),
): AvatarMeshLoader {
  // The triangles are decoded (and range-checked) once, for every mesh of their level.
  let topology: Promise<{ data: AvatarTopologyData; indices: Uint16Array }> | null = null;
  const topologyOnce = () => {
    topology ??= importTopology().then(
      ({ TOPOLOGY }) => ({ data: TOPOLOGY, indices: decodeAvatarTopology(TOPOLOGY) }),
      (error: unknown) => { topology = null; throw error; },
    );
    return topology;
  };
  // One shape's mesh on the triangles of its level, checked against them.
  const fetchMesh = async (id: AvatarShapeId): Promise<LoadedAvatarMesh> => {
    const importer = importers[id];
    if (!importer) throw new AvatarMeshMissingError(id);
    const [{ MESH }, triangles] = await Promise.all([importer(), topologyOnce()]);
    if (MESH.id !== id) throw new RangeError(`the mesh module of ${id} holds ${MESH.id}`);
    if (MESH.level !== triangles.data.level || MESH.vertices !== triangles.data.vertices) {
      throw new RangeError(`${id}: level ${MESH.level} (${MESH.vertices} vertices) on the triangles of level ${triangles.data.level}`);
    }
    return {
      id, extent: MESH.extent, vertexCount: MESH.vertices, vertices: bytesFromBase64(MESH.data),
      indices: triangles.indices, selfHiding: MESH.selfHiding,
    };
  };
  const cache = retryingCache(fetchMesh, now);
  return { load: cache.load, get: cache.get, retryIn: cache.retryIn };
}

/** What `retryingCache` keeps: each key's value fetched once, a failure remembered for a while. */
export interface RetryingCache<K, V> {
  load(key: K): Promise<V>;
  get(key: K): V | undefined;
  retryIn(key: K): number;
}

/**
 * Each key fetched once (later calls share its promise); a failed fetch is remembered for MESH_RETRY_MS,
 * doubling per failure up to MESH_RETRY_MAX_MS, and a call within that gets the same failure without
 * fetching. The meshes' and the accessories' loaders (accessoryLoader.ts) share it.
 */
export function retryingCache<K, V>(fetch: (key: K) => Promise<V>, now: () => number): RetryingCache<K, V> {
  const loading = new Map<K, Promise<V>>();
  const failed = new Map<K, { failures: number; until: number; failure: Promise<V> }>();
  const loaded = new Map<K, V>();
  return {
    load(key) {
      const pending = loading.get(key);
      if (pending) return pending;
      const failure = failed.get(key);
      if (failure && now() < failure.until) return failure.failure;
      const next = fetch(key).then((value) => {
        loaded.set(key, value);
        failed.delete(key);
        return value;
      });
      loading.set(key, next);
      next.catch(() => {
        if (loading.get(key) !== next) return;
        loading.delete(key);
        const failures = (failed.get(key)?.failures ?? 0) + 1;
        const wait = Math.min(MESH_RETRY_MAX_MS, MESH_RETRY_MS * 2 ** (failures - 1));
        failed.set(key, { failures, until: now() + wait, failure: next });
      });
      return next;
    },
    get: (key) => loaded.get(key),
    retryIn: (key) => {
      const failure = failed.get(key);
      return failure ? Math.max(0, failure.until - now()) : 0;
    },
  };
}
