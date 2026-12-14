import { AVATAR_SHAPES, type AvatarShapeId } from '../core/avatarShapes.js';
import {
  ACCESSORY_MOUNT_INTS, ACCESSORY_VERTEX_BYTES, unpackAccessoryMounts, unpackAccessoryTriangles,
  type AccessoryBakeData, type AccessoryMount, type AccessoryPartData,
} from './accessoryCodec.js';
import { TRACK_SHAPES, TRACK_STEPS, type BodyAccessoryId, type TrackShapeId } from './accessoryWear.js';
import { bytesFromBase64 } from './meshCodec.js';
import { retryingCache } from './meshLoader.js';

/*
 * The body accessories' mesh loader (docs/design.md, "Body accessories: drawn"), with the accessories it
 * may load given by the caller, as the bodies' (meshLoader.ts):
 * `createAccessoryMeshLoader({ copa: () => import('mind-faces/avatar/accessories/copa') })` puts only the
 * top hat in a page's build. The table of all eight is `accessoryMeshes.ts`'s, which `mind-faces/avatar`
 * uses by default; this module names none of them. Each accessory is fetched and decoded once per loader.
 */

/** One body accessory ready for a GPU, the web's level of detail (accessoryCodec.ts). */
export interface LoadedAccessoryMesh {
  readonly id: BodyAccessoryId;
  readonly slot: 'head' | 'neck';
  readonly parts: readonly AccessoryPartData[];
  /** Vertices in one set (12 bytes each). */
  readonly vertexCount: number;
  /** The triangles, 3 corners each, counter-clockwise seen from outside. */
  readonly indices: Uint16Array;
  readonly placement: 'mount' | 'inPlace';
  /** Its mount on each body (a mount accessory; null for one built in place). */
  readonly mounts: Readonly<Record<AvatarShapeId, AccessoryMount>> | null;
  /** Its mounts along a rolling body's tracks, [axis][sample] (a mount accessory). */
  readonly tracks: Readonly<Partial<Record<TrackShapeId, readonly AccessoryMount[]>>>;
  /**
   * The vertex sets drawn on a body, one after the other: a mount accessory's one set (in its own
   * frame), whatever the body; an accessory built in place, the set at rest on that body (set 0) and,
   * on a body that rolls, one per track sample (set 1 + `trackSamples`' index).
   */
  sets(shape: AvatarShapeId): Uint8Array;
}

/** What an accessory module exports (`accessories/<id>.ts`, `mind-faces/avatar/accessories/<id>`). */
export type AccessoryMeshModule = { readonly ACCESSORY: AccessoryBakeData };
/** The accessories a loader may load, each with the import of its module. One left out is refused. */
export type AccessoryMeshImporters = Readonly<Partial<Record<BodyAccessoryId, () => Promise<AccessoryMeshModule>>>>;

/** The loader was not given an importer for the accessory: asking again will not help, so the view
 *  warns once and draws the body without it. */
export class AccessoryMeshMissingError extends RangeError {
  constructor(readonly accessory: BodyAccessoryId) {
    super(`no mesh importer for the ${accessory} accessory: give createAccessoryMeshLoader one for each body accessory the page draws`);
    this.name = 'AccessoryMeshMissingError';
  }
}

export interface AccessoryMeshLoader {
  /** The accessory, fetched and decoded on the first call (later calls share the promise); a failure is
   *  remembered for a while, as the bodies' meshes (MESH_RETRY_MS). */
  load(id: BodyAccessoryId): Promise<LoadedAccessoryMesh>;
  /** How long until a failed accessory may be fetched again (ms); 0 when it may be now. */
  retryIn(id: BodyAccessoryId): number;
  /** The accessory if it is loaded already, else undefined (and nothing is fetched). */
  get(id: BodyAccessoryId): LoadedAccessoryMesh | undefined;
}

const TRACK_SAMPLES = 3 * (TRACK_STEPS + 1);

/** An accessory's generated module, decoded and checked. */
export function decodeAccessoryMesh(data: AccessoryBakeData): LoadedAccessoryMesh {
  const indices = unpackAccessoryTriangles(bytesFromBase64(data.tri));
  if (indices.length !== data.triangles * 3) throw new RangeError(`${data.id}: ${indices.length / 3} triangles, not ${data.triangles}`);
  for (const i of indices) if (i >= data.vertices) throw new RangeError(`${data.id}: a triangle names vertex ${i} of ${data.vertices}`);
  if (data.slot !== 'head' && data.slot !== 'neck') throw new RangeError(`${data.id}: a body accessory in the ${data.slot} slot`);
  const setBytes = data.vertices * ACCESSORY_VERTEX_BYTES;
  const checked = (bytes: Uint8Array, sets: number, what: string): Uint8Array => {
    if (bytes.length !== sets * setBytes) throw new RangeError(`${data.id}: ${what} holds ${bytes.length} bytes, not ${sets} sets of ${setBytes}`);
    for (let at = 8; at < bytes.length; at += ACCESSORY_VERTEX_BYTES) {
      if (bytes[at]! >= data.parts.length) throw new RangeError(`${data.id}: ${what} names part ${bytes[at]} of ${data.parts.length}`);
    }
    return bytes;
  };
  const mountsOf = (text: string, count: number, what: string): AccessoryMount[] => {
    const bytes = bytesFromBase64(text);
    if (bytes.length !== count * ACCESSORY_MOUNT_INTS * 2) throw new RangeError(`${data.id}: ${what} is not ${count} mounts`);
    return unpackAccessoryMounts(bytes);
  };
  const base = { id: data.id, slot: data.slot, parts: data.parts, vertexCount: data.vertices, indices } as const;
  if (data.placement === 'mount') {
    const one = checked(bytesFromBase64(data.data), 1, 'its vertices');
    const rest = mountsOf(data.mounts, AVATAR_SHAPES.length, 'its mounts');
    const tracks = Object.fromEntries(TRACK_SHAPES.map((s) => [s, mountsOf(data.tracks[s], TRACK_SAMPLES, `the ${s} tracks`)]));
    return {
      ...base, placement: 'mount', tracks,
      mounts: Object.fromEntries(AVATAR_SHAPES.map((s, i) => [s, rest[i]!])) as Record<AvatarShapeId, AccessoryMount>,
      sets: () => one,
    };
  }
  const built = new Map<AvatarShapeId, Uint8Array>();
  return {
    ...base, placement: 'inPlace', mounts: null, tracks: {},
    sets(shape) {
      let sets = built.get(shape);
      if (sets) return sets;
      const rest = checked(bytesFromBase64(data.shapes[shape]), 1, `the ${shape} set`);
      const track = (TRACK_SHAPES as readonly AvatarShapeId[]).includes(shape)
        ? checked(bytesFromBase64(data.tracks[shape as TrackShapeId]), TRACK_SAMPLES, `the ${shape} tracks`) : null;
      sets = track ? new Uint8Array(rest.length + track.length) : rest;
      if (track) { sets.set(rest); sets.set(track, rest.length); }
      built.set(shape, sets);
      return sets;
    },
  };
}

export function createAccessoryMeshLoader(
  importers: AccessoryMeshImporters,
  now: () => number = () => performance.now(),
): AccessoryMeshLoader {
  const fetchOne = async (id: BodyAccessoryId): Promise<LoadedAccessoryMesh> => {
    const importer = importers[id];
    if (!importer) throw new AccessoryMeshMissingError(id);
    const { ACCESSORY } = await importer();
    if (ACCESSORY.id !== id) throw new RangeError(`the accessory module of ${id} holds ${ACCESSORY.id}`);
    return decodeAccessoryMesh(ACCESSORY);
  };
  const cache = retryingCache(fetchOne, now);
  return { load: cache.load, get: cache.get, retryIn: cache.retryIn };
}
