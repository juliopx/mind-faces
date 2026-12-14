import type { AccessoryColours } from '../core/avatarAccessories.js';
import type { AvatarShapeId } from '../core/avatarShapes.js';
import { accessoryMatrices, accessoryMountAt, trackSamples, type AccessoryMountLike, type AccessoryTrackPhase } from '../cube/accessoryMount.js';
import { partFlex, type AccessorySwayPose, type PartFlex } from '../cube/accessoryMotion.js';
import type { Mat3 } from '../cube/cubeGeometry.js';
import type { Rgb } from '../cube/cubePalette.js';
import type { LoadedAccessoryMesh } from './accessoryLoader.js';
import type { AccessoryPose } from './avatarShading.js';

/*
 * A body accessory's pose and colours for the GPU (docs/design.md, "Body accessories: drawn"), the part
 * that is plain numbers: where one exposure puts it (its mount on the body, blended along a roll's track,
 * under what it rides) and which colour each of its parts takes. The C engine does the same in
 * mc_render.c's prepare and mc_mesh.c's mc_body_dress.
 */

/**
 * An accessory in one exposure. `carry` is what it rides, head · spin · ride (`RollFrame.ride`, a
 * rotation), `height` the body's stretch, `track` the roll's place on the body's tracks (null at rest, in
 * a spin or a hop, and on a body without tracks). A mount accessory sits at its mount, the track's mount
 * while it rolls; one built in place is drawn in view space, its vertex sets blended along the track.
 * `own`: a head accessory's own, lagging stretch (accessoryMotion.ts `hatStretch`; `accessoryMatrices`).
 */
export function accessoryPose(
  mesh: LoadedAccessoryMesh, shape: AvatarShapeId, carry: Mat3, height: number, track: AccessoryTrackPhase | null,
  own: number | null = null,
): AccessoryPose {
  if (mesh.placement === 'mount') {
    return { ...accessoryMatrices(carry, height, accessoryMountOn(mesh, shape, track), own), a: 0, b: 0, t: 0 };
  }
  const exposure = accessoryMatrices(carry, height, null);
  // Set 0 is the rest; a body with tracks has its samples after it (accessoryLoader.ts `sets`).
  const sets = mesh.sets(shape).length / (mesh.vertexCount * 12);
  if (!track || sets === 1) return { ...exposure, a: 0, b: 0, t: 0 };
  const { a, b, t } = trackSamples(track);
  return { ...exposure, a: 1 + a, b: 1 + b, t };
}

/** A mount accessory's mount on a body now (its rest mount, or its tracks' at the roll's phase); null
 *  for one built in place. */
export function accessoryMountOn(mesh: LoadedAccessoryMesh, shape: AvatarShapeId, track: AccessoryTrackPhase | null): AccessoryMountLike | null {
  if (mesh.placement !== 'mount' || !mesh.mounts) return null;
  return accessoryMountAt(mesh.mounts[shape], mesh.tracks[shape as keyof typeof mesh.tracks] ?? null, track);
}

/** Each part's bend at a sway (accessoryMotion.ts `partFlex`). */
export function accessoryPartFlex(mesh: LoadedAccessoryMesh, sway: AccessorySwayPose): PartFlex[] {
  return mesh.parts.map((part) => partFlex(sway, part));
}

/** Each part's colour, by its role (main, dark or accent). */
export function accessoryPartColours(mesh: LoadedAccessoryMesh, colours: AccessoryColours): Rgb[] {
  return mesh.parts.map((part) => colours[part.role]);
}
