/*
 * The body accessories' baked format (docs/design.md, "Body accessories: baked anchors and tracks"): what
 * `tools/accessory-bake.ts` writes into `accessories/<id>.ts` (the web) and `c/src/mc_mesh_accessories_l*.c`
 * (C), the same integers in both. Kept apart from `meshCodec.ts`, the bodies' format, which the body bake
 * hashes. Pure: runs in a browser, a worker and Node alike.
 *
 * A vertex is 12 bytes, little-endian, interleaved for one vertex buffer (a multiple of 4: WebGPU's
 * stride):
 *
 *   bytes 0–5   the position, 3 × int16: box units × ACCESSORY_POS_ONE
 *   bytes 6–7   the unit normal, octahedral, 2 × int8 snorm (value / 127; `meshCodec.ts`'s octDecode)
 *   byte  8     the part (an index into the accessory's parts: its colour and its sway)
 *   bytes 9–11  zero
 *
 * A mount is 9 × int16: the point (box units × ACCESSORY_POS_ONE), the rotation as a unit quaternion
 * w, x, y, z (× 32767, w ≥ 0) and the scale across (x and z) and up (y) (× ACCESSORY_SCALE_ONE). A point
 * q of the accessory sits at p + R · (sx · qx, sy · qy, sx · qz). The triangles are uint16, three a
 * triangle, counter-clockwise seen from outside.
 */

import type { AvatarShapeId } from '../core/avatarShapes.js';
import type { AccessorySlot } from '../core/avatarAccessories.js';
import type { BodyAccessoryId, TrackShapeId } from './accessoryWear.js';
import { octDecode, octQuantize } from './meshCodec.js';

/** int16 per box unit: ±63.99 box units at a step of 0.002. */
export const ACCESSORY_POS_ONE = 512;
/** int16 per unit of scale: up to 7.99. */
export const ACCESSORY_SCALE_ONE = 4096;
export const ACCESSORY_QUAT_ONE = 32767;
export const ACCESSORY_VERTEX_BYTES = 12;
export const ACCESSORY_MOUNT_INTS = 9;

const SNORM8 = 127;

const int16 = (value: number, what: string): number => {
  const q = Math.round(value);
  if (!(q >= -32767 && q <= 32767)) throw new RangeError(`${what} ${value} is out of int16 range`);
  return q;
};

/** Packs vertices: positions (box units) and unit normals, 3 floats each, and a part per vertex. */
export function packAccessoryVertices(positions: ArrayLike<number>, normals: ArrayLike<number>, parts: ArrayLike<number>): Uint8Array {
  const n = parts.length;
  const out = new Uint8Array(n * ACCESSORY_VERTEX_BYTES);
  const view = new DataView(out.buffer);
  for (let i = 0; i < n; i++) {
    const at = i * ACCESSORY_VERTEX_BYTES;
    for (let c = 0; c < 3; c++) view.setInt16(at + 2 * c, int16(positions[i * 3 + c]! * ACCESSORY_POS_ONE, `vertex ${i}`), true);
    const [u, v] = octQuantize(normals[i * 3]!, normals[i * 3 + 1]!, normals[i * 3 + 2]!);
    view.setInt8(at + 6, u);
    view.setInt8(at + 7, v);
    view.setUint8(at + 8, parts[i]!);
  }
  return out;
}

export interface DecodedAccessoryVertices {
  positions: Float32Array;
  normals: Float32Array;
  parts: Uint8Array;
}

export function unpackAccessoryVertices(bytes: Uint8Array): DecodedAccessoryVertices {
  if (bytes.length % ACCESSORY_VERTEX_BYTES !== 0) throw new RangeError(`${bytes.length} bytes is not a whole number of vertices`);
  const n = bytes.length / ACCESSORY_VERTEX_BYTES, view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const positions = new Float32Array(n * 3), normals = new Float32Array(n * 3), parts = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const at = i * ACCESSORY_VERTEX_BYTES;
    for (let c = 0; c < 3; c++) positions[i * 3 + c] = view.getInt16(at + 2 * c, true) / ACCESSORY_POS_ONE;
    normals.set(octDecode(view.getInt8(at + 6) / SNORM8, view.getInt8(at + 7) / SNORM8), i * 3);
    parts[i] = view.getUint8(at + 8);
  }
  return { positions, normals, parts };
}

/** Where and how an accessory sits on a body: the point (box units), the rotation (unit quaternion
 *  w, x, y, z), the scale across and up. */
export interface AccessoryMount {
  readonly p: readonly [number, number, number];
  readonly q: readonly [number, number, number, number];
  readonly s: readonly [number, number];
}

/** A mount as its 9 integers. The quaternion is normalised and turned to w ≥ 0 first. */
export function mountInts(m: AccessoryMount): number[] {
  const n = Math.hypot(...m.q) * (m.q[0] < 0 ? -1 : 1);
  return [
    ...m.p.map((v) => int16(v * ACCESSORY_POS_ONE, 'mount point')),
    ...m.q.map((v) => int16(v / n * ACCESSORY_QUAT_ONE, 'mount rotation')),
    ...m.s.map((v) => int16(v * ACCESSORY_SCALE_ONE, 'mount scale')),
  ];
}

export function mountOfInts(ints: ArrayLike<number>, at = 0): AccessoryMount {
  const g = (i: number): number => ints[at + i]!;
  const q = [g(3), g(4), g(5), g(6)].map((v) => v / ACCESSORY_QUAT_ONE), n = Math.hypot(...q) || 1;
  return {
    p: [g(0) / ACCESSORY_POS_ONE, g(1) / ACCESSORY_POS_ONE, g(2) / ACCESSORY_POS_ONE],
    q: [q[0]! / n, q[1]! / n, q[2]! / n, q[3]! / n],
    s: [g(7) / ACCESSORY_SCALE_ONE, g(8) / ACCESSORY_SCALE_ONE],
  };
}

/** Mounts as little-endian int16 bytes, and back. */
export function packAccessoryMounts(mounts: readonly AccessoryMount[]): Uint8Array {
  const ints = mounts.flatMap(mountInts), out = new Uint8Array(ints.length * 2), view = new DataView(out.buffer);
  ints.forEach((v, i) => view.setInt16(i * 2, v, true));
  return out;
}

export function unpackAccessoryMounts(bytes: Uint8Array): AccessoryMount[] {
  const n = bytes.length / 2 / ACCESSORY_MOUNT_INTS;
  if (!Number.isInteger(n)) throw new RangeError(`${bytes.length} bytes is not a whole number of mounts`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), ints: number[] = [];
  for (let i = 0; i < bytes.length / 2; i++) ints.push(view.getInt16(i * 2, true));
  return Array.from({ length: n }, (_, i) => mountOfInts(ints, i * ACCESSORY_MOUNT_INTS));
}

/** The rotation matrix (row-major, applied to column vectors) of a mount's quaternion. */
export function mountMatrix(m: AccessoryMount): [[number, number, number], [number, number, number], [number, number, number]] {
  const [w, x, y, z] = m.q;
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
    [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
    [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
  ];
}

export function packAccessoryTriangles(triangles: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(triangles.length * 2), view = new DataView(out.buffer);
  for (let i = 0; i < triangles.length; i++) view.setUint16(i * 2, triangles[i]!, true);
  return out;
}

export function unpackAccessoryTriangles(bytes: Uint8Array): Uint16Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), out = new Uint16Array(bytes.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = view.getUint16(i * 2, true);
  return out;
}

/** A part of an accessory: its colour (`accessoryColours`), how much of the hat's sway it takes and a
 *  second bend about its own pivot (box units, the accessory's frame). */
export interface AccessoryPartData {
  readonly name: string;
  readonly role: 'main' | 'dark' | 'accent';
  readonly flex: number;
  readonly flex2: number;
  readonly pivot: readonly [number, number, number];
}

interface AccessoryBakeCommon {
  readonly id: BodyAccessoryId;
  readonly slot: AccessorySlot;
  readonly vertices: number;
  readonly triangles: number;
  readonly parts: readonly AccessoryPartData[];
  /** The triangles, uint16 little-endian, base64. */
  readonly tri: string;
}

/**
 * One body accessory as its generated module (`accessories/<id>.ts`) exports it, the web's level of
 * detail. `mount`: one vertex set in the accessory's own frame (`data`), its mount on each body in
 * AVATAR_SHAPES order (`mounts`) and, for the bodies that roll, its track mounts, [axis 0..2][sample
 * 0..TRACK_STEPS] (`tracks`; `rollTrackPhase` says which). `inPlace` (the scarf): a vertex set per body,
 * built on it in view space (`shapes`), and per track sample (`tracks`, in the same order). All base64.
 */
export type AccessoryBakeData = AccessoryBakeCommon & (
  | { readonly placement: 'mount'; readonly data: string; readonly mounts: string; readonly tracks: Readonly<Record<TrackShapeId, string>> }
  | { readonly placement: 'inPlace'; readonly shapes: Readonly<Record<AvatarShapeId, string>>; readonly tracks: Readonly<Record<TrackShapeId, string>> }
);
