/*
 * The cube's rotations: 3×3 row-major rotation matrices applied to column vectors, and the rest pose
 * seen corner-on (`cubeGeometry.ts` describes the spaces; it re-exports all of this). Kept apart from
 * the rest of the cube's geometry because the avatar bake hashes this file (`tools/avatarBakeOutputs.ts`,
 * BAKE_INPUTS): the shapes' rest poses are built from it, the cube's motion and drawing are not.
 */

export type Vec3 = readonly [number, number, number];
export type Mat3 = readonly [Vec3, Vec3, Vec3];

export const IDENTITY: Mat3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

export function mul(a: Mat3, b: Mat3): Mat3 {
  const row = (i: number): Vec3 => [
    a[i]![0] * b[0][0] + a[i]![1] * b[1][0] + a[i]![2] * b[2][0],
    a[i]![0] * b[0][1] + a[i]![1] * b[1][1] + a[i]![2] * b[2][1],
    a[i]![0] * b[0][2] + a[i]![1] * b[1][2] + a[i]![2] * b[2][2],
  ];
  return [row(0), row(1), row(2)];
}

export function apply(m: Mat3, v: Vec3): Vec3 {
  return [
    m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
    m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
    m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
  ];
}

export function transpose(m: Mat3): Mat3 {
  return [[m[0][0], m[1][0], m[2][0]], [m[0][1], m[1][1], m[2][1]], [m[0][2], m[1][2], m[2][2]]];
}

/** Rodrigues' rotation by `angle` radians about a UNIT axis (right-handed). */
export function rotAxis(axis: Vec3, angle: number): Mat3 {
  const [x, y, z] = axis;
  const c = Math.cos(angle), s = Math.sin(angle), t = 1 - c;
  return [
    [t * x * x + c, t * x * y - s * z, t * x * z + s * y],
    [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
    [t * x * z - s * y, t * y * z + s * x, t * z * z + c],
  ];
}

/** Corner-on: a vertex at the top, the view down the body diagonal (−1, 1, 1). */
export const REST: Mat3 = mul(rotAxis([1, 0, 0], Math.atan(1 / Math.SQRT2)), rotAxis([0, 1, 0], Math.PI / 4));
