/*
 * The web meshes' format (docs/design.md): one module per shape holds its baked
 * vertices as base64, 8 bytes a vertex, little-endian, interleaved for one vertex buffer:
 *
 *   bytes 0–5  the position, 3 × int16, snorm: box units = value / 32767 · extent
 *   bytes 6–7  the unit normal, octahedral, 2 × int8 snorm (value / 127)
 *
 * 2,562 vertices at level 4 are 20,496 bytes. The triangles are shared by every shape of a level
 * (`meshes/topology.ts`, uint16, counter-clockwise seen from outside). A GPU reads the position as
 * snorm16x4 at offset 0 (the fourth lane is the normal's bytes: ignore it) or as three shorts, and the
 * normal as snorm8x2 at offset 6. Pure: runs in a browser, a worker and Node alike.
 */

import type { AvatarShapeId } from '../core/avatarShapes.js';

/** One shape's baked mesh, as its generated module exports it. */
export interface AvatarMeshData {
  readonly id: AvatarShapeId;
  /** The icosphere level the vertices sit on (its topology: `meshes/topology.ts`). */
  readonly level: number;
  readonly vertices: number;
  /** Box units at a position value of ±32767. */
  readonly extent: number;
  /** Parts of the body can hide others when it turns (it is not convex): a renderer without a depth
   *  buffer must sort or test depth for it. */
  readonly selfHiding: boolean;
  /** The vertices, base64 (8 bytes each, see above). */
  readonly data: string;
}

/** A level's shared triangles. */
export interface AvatarTopologyData {
  readonly level: number;
  readonly vertices: number;
  readonly triangles: number;
  /** The triangles' corners, uint16 little-endian, base64. */
  readonly data: string;
}

export const AVATAR_VERTEX_BYTES = 8;
const SNORM16 = 32767;
const SNORM8 = 127;

export function bytesFromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function base64FromBytes(bytes: Uint8Array): string {
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(binary);
}

const signNotZero = (v: number): number => (v < 0 ? -1 : 1);

/** The octahedral map of a unit vector to the square [−1, 1]². */
export function octEncode(x: number, y: number, z: number): [number, number] {
  const l1 = Math.abs(x) + Math.abs(y) + Math.abs(z);
  let u = x / l1, v = y / l1;
  if (z < 0) [u, v] = [(1 - Math.abs(v)) * signNotZero(u), (1 - Math.abs(u)) * signNotZero(v)];
  return [u, v];
}

/** The unit vector of a point of the octahedral square. */
export function octDecode(u: number, v: number): [number, number, number] {
  let x = u, y = v;
  const z = 1 - Math.abs(u) - Math.abs(v);
  if (z < 0) [x, y] = [(1 - Math.abs(v)) * signNotZero(u), (1 - Math.abs(u)) * signNotZero(v)];
  const n = Math.hypot(x, y, z);
  return [x / n, y / n, z / n];
}

/** The two snorm8 values whose decoded direction is nearest to the unit vector (of the four
 *  roundings around its octahedral point). */
export function octQuantize(x: number, y: number, z: number): [number, number] {
  const [u, v] = octEncode(x, y, z);
  let best: [number, number] = [0, 0], bestDot = -Infinity;
  for (const qu of [Math.floor(u * SNORM8), Math.ceil(u * SNORM8)]) {
    for (const qv of [Math.floor(v * SNORM8), Math.ceil(v * SNORM8)]) {
      const cu = Math.max(-SNORM8, Math.min(SNORM8, qu)), cv = Math.max(-SNORM8, Math.min(SNORM8, qv));
      const [dx, dy, dz] = octDecode(cu / SNORM8, cv / SNORM8);
      const dot = dx * x + dy * y + dz * z;
      if (dot > bestDot) { bestDot = dot; best = [cu, cv]; }
    }
  }
  return best;
}

/** Packs positions (box units) and unit normals, `n` vertices of 3 floats each, into the format above. */
export function packAvatarVertices(positions: ArrayLike<number>, normals: ArrayLike<number>, extent: number): Uint8Array {
  const n = positions.length / 3;
  const out = new Uint8Array(n * AVATAR_VERTEX_BYTES);
  const view = new DataView(out.buffer);
  for (let i = 0; i < n; i++) {
    const at = i * AVATAR_VERTEX_BYTES;
    for (let c = 0; c < 3; c++) {
      const q = Math.round(positions[i * 3 + c]! / extent * SNORM16);
      if (Math.abs(q) > SNORM16) throw new RangeError(`vertex ${i} lies outside the extent ${extent}`);
      view.setInt16(at + c * 2, q, true);
    }
    const [u, v] = octQuantize(normals[i * 3]!, normals[i * 3 + 1]!, normals[i * 3 + 2]!);
    view.setInt8(at + 6, u);
    view.setInt8(at + 7, v);
  }
  return out;
}

/** The mesh back as floats: positions in box units, unit normals. */
export function decodeAvatarMesh(mesh: AvatarMeshData): { positions: Float32Array; normals: Float32Array } {
  const bytes = bytesFromBase64(mesh.data);
  if (bytes.length !== mesh.vertices * AVATAR_VERTEX_BYTES) throw new RangeError(`${mesh.id}: ${bytes.length} bytes for ${mesh.vertices} vertices`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const positions = new Float32Array(mesh.vertices * 3), normals = new Float32Array(mesh.vertices * 3);
  for (let i = 0; i < mesh.vertices; i++) {
    const at = i * AVATAR_VERTEX_BYTES;
    for (let c = 0; c < 3; c++) positions[i * 3 + c] = view.getInt16(at + c * 2, true) / SNORM16 * mesh.extent;
    const n = octDecode(view.getInt8(at + 6) / SNORM8, view.getInt8(at + 7) / SNORM8);
    normals.set(n, i * 3);
  }
  return { positions, normals };
}

/** The level's triangles: 3 corners each, counter-clockwise seen from outside. Throws (RangeError) when a
 *  corner is not one of the level's vertices, or when `mesh`, if given, is not of this level. */
export function decodeAvatarTopology(topology: AvatarTopologyData, mesh?: AvatarMeshData): Uint16Array {
  if (mesh && (mesh.level !== topology.level || mesh.vertices !== topology.vertices)) {
    throw new RangeError(`${mesh.id}: level ${mesh.level} (${mesh.vertices} vertices) on the topology of level ${topology.level} (${topology.vertices})`);
  }
  const bytes = bytesFromBase64(topology.data);
  if (bytes.length !== topology.triangles * 6) throw new RangeError(`${bytes.length} bytes for ${topology.triangles} triangles`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Uint16Array(topology.triangles * 3);
  for (let i = 0; i < out.length; i++) {
    out[i] = view.getUint16(i * 2, true);
    if (out[i]! >= topology.vertices) throw new RangeError(`corner ${i}: vertex ${out[i]} of ${topology.vertices}`);
  }
  return out;
}

export function packAvatarTopology(triangles: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(triangles.length * 2);
  const view = new DataView(out.buffer);
  for (let i = 0; i < triangles.length; i++) view.setUint16(i * 2, triangles[i]!, true);
  return out;
}
