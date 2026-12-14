/** `mind-faces/cube`: the face's motion and its painted face layer (the roll, the rig, the face plane, the one shared
 *  animation loop) and the reader of the page's state. The body is drawn by `mind-faces/avatar`. Browser code: needs the DOM. */
// The face accessories' public surface; the tables and helpers stay in the module (the C generator
// and the tests import it directly).
export {
  FACE_ACCESSORIES, FaceAccessoryMotion, faceAccessoryParts, faceTraits, hidesEyes, isFaceAccessory, restAccessoryPose,
  type AccessoryPart, type AccessoryShape, type EyeLook, type FaceAccessoryId, type FaceAccessoryPose, type FaceTraits,
  type GlassesPose,
} from './accessoryFace.js';
export {
  ACCESSORY_ROLL_TIP, RIDE_AT_REST, TRACK_STEPS, accessoryMatrices, accessoryMountAt, accessoryRide, blendAccessoryMounts,
  quaternionMatrix, rollTrackPhase, trackSamples,
  type AccessoryExposure, type AccessoryMountLike, type AccessoryRide, type AccessoryTrackPhase, type RiddenTurn,
} from './accessoryMount.js';
export {
  AccessorySway, HAT_LAG, HAT_LAG_GAIN, NO_FLEX, NO_SWAY, SWAY_ANCHOR_UP, SWAY_GAIN, SWAY_LAND, SWAY_MAX, SWAY_MIN_DT, SWAY_SPRING,
  hatLagProgress, hatStretch, partFlex, swayAnchor, swayFrame,
  type AccessorySwayPose, type FlexingPart, type PartFlex,
} from './accessoryMotion.js';
export * from './cubeDrawings.js';
export * from './cubeGeometry.js';
export * from './cubeMouth.js';
export * from './cubePalette.js';
export * from './cubeRig.js';
export * from './cubeRoll.js';
export * from './faceLoop.js';
export * from './facePlane.js';
export * from './pageState.js';
