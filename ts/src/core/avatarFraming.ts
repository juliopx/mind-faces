/*
 * How each avatar is framed in its box (docs/design.md, "Framing"): the whole view (the body, its
 * accessories and the face layer) drawn at a zoom about the box's centre and lowered by a drop (box units).
 *
 * Bare, every shape is drawn as big as the cube looks: the same area at rest as the cube's outline, so a
 * ball, a prism and a cloud read as the same size. A shape whose turns would then reach past
 * FRAMING_REACH from the centre stops there (the reach of the widest shape before this framing), so a
 * spin never leaves the box.
 *
 * With a head accessory, the shape keeps that size and goes down just enough for the accessory's top to
 * stay under FRAMING_HAT_TOP; only when the body would then reach past FRAMING_REACH below (a turn, or a
 * scarf at rest) does the whole view get smaller, as little as that needs.
 *
 * The numbers come from the shapes' outlines and meshes and the accessories' outlines
 * (`tools/avatarFraming.ts`, `pnpm frame:avatars`); `test/avatarFraming.test.ts` derives them again and fails while they differ.
 * The C engine reads the same table (MF_AVATAR_FRAMING). Pure: no DOM.
 */
import { AVATAR_SHAPES, DEFAULT_AVATAR_SHAPE, type AvatarShapeId } from './avatarShapes.js';
import { AVATAR_ACCESSORIES, accessorySlot, type AvatarAccessories, type AvatarAccessoryId } from './avatarAccessories.js';

/** A framing: the whole view at `zoom` about the box's centre, lowered by `drop` box units. */
export interface AvatarView {
  readonly zoom: number;
  readonly drop: number;
}

/** The view as drawn before framing: nothing zoomed or lowered. */
export const UNFRAMED: AvatarView = { zoom: 1, drop: 0 };

/** The shape whose size every other shape matches (its area at rest). */
export const FRAMING_REFERENCE: AvatarShapeId = 'cubo';
/** How far from the box's centre (box units, the box is 100 across) a body may reach: at any turn, and
 *  below a head accessory's body at rest with what hangs from its neck. */
export const FRAMING_REACH = 44;
/** The highest a head accessory's top may be at rest (box units, up is negative). */
export const FRAMING_HAT_TOP = -46;

/** The head accessories, in AVATAR_ACCESSORIES order: the columns of a framing row. */
export const HEAD_ACCESSORIES = AVATAR_ACCESSORIES.filter((id) => accessorySlot(id) === 'head');

type HeadRow = Readonly<Partial<Record<AvatarAccessoryId, readonly [zoom: number, drop: number]>>>;

/** Each shape's framing: its zoom bare, and the zoom and drop with each head accessory. */
export const AVATAR_FRAMING: Readonly<Record<AvatarShapeId, { readonly zoom: number; readonly head: HeadRow }>> = {
  cubo: { zoom: 1, head: { copa: [1, 2], gorro: [1, 4.8], boina: [1, 0], corona: [1, 0], lazo: [1, 0], brote: [1, 0] } },
  bola: { zoom: 1.058, head: { copa: [1.025, 8.74], gorro: [0.959, 10.99], boina: [1.058, 0], corona: [1.058, 3.32], lazo: [1.058, 0], brote: [1.058, 6.7] } },
  cojin: { zoom: 0.973, head: { copa: [0.941, 5.39], gorro: [0.887, 7.6], boina: [0.973, 0], corona: [0.973, 0], lazo: [0.973, 0], brote: [0.973, 2.44] } },
  malvavisco: { zoom: 1.058, head: { copa: [0.995, 7.55], gorro: [0.918, 10.37], boina: [1.058, 0.56], corona: [1.058, 3.53], lazo: [1.058, 0], brote: [1.037, 6.03] } },
  gominola: { zoom: 1.109, head: { copa: [1.008, 2.28], gorro: [0.985, 3.23], boina: [1.109, 0], corona: [1.084, 0], lazo: [1.109, 0], brote: [1.027, 1.47] } },
  gota: { zoom: 1.232, head: { copa: [1.077, 3.52], gorro: [1.136, 1.27], boina: [1.2, 0], corona: [1.172, 0], lazo: [1.232, 0], brote: [1.087, 3.13] } },
  nube: { zoom: 1.05, head: { copa: [0.971, 3.31], gorro: [0.919, 5.47], boina: [1.05, 0], corona: [1.05, 0], lazo: [1.05, 0], brote: [1.05, 0] } },
  konpeito: { zoom: 1.212, head: { copa: [1.072, 8.03], gorro: [1.014, 9.98], boina: [1.212, 0.05], corona: [1.194, 3.93], lazo: [1.212, 0], brote: [1.161, 5.06] } },
  tetra: { zoom: 1.018, head: { copa: [0.891, 5.5], gorro: [0.907, 4.8], boina: [1.018, 0], corona: [0.957, 2.63], lazo: [1.018, 0], brote: [0.916, 4.4] } },
  piramide: { zoom: 0.955, head: { copa: [0.925, 4.48], gorro: [0.873, 6.7], boina: [0.955, 0], corona: [0.955, 0], lazo: [0.955, 0], brote: [0.955, 0.03] } },
  prismatri: { zoom: 1.296, head: { copa: [1.065, 7.86], gorro: [1.019, 9.42], boina: [1.224, 2.46], corona: [1.161, 4.6], lazo: [1.296, 0], brote: [1.098, 6.72] } },
  prismahex: { zoom: 1.083, head: { copa: [0.968, 5.87], gorro: [0.889, 8.96], boina: [1.079, 1.48], corona: [1.049, 2.67], lazo: [1.083, 0], brote: [1.007, 4.34] } },
  octaedro: { zoom: 1.005, head: { copa: [0.94, 6.99], gorro: [0.922, 7.67], boina: [1.005, 0], corona: [1.005, 4.26], lazo: [1.005, 0], brote: [0.966, 5.96] } },
  tetrakonpeito: { zoom: 1.017, head: { copa: [0.875, 6.14], gorro: [0.866, 6.51], boina: [0.999, 0.76], corona: [0.937, 3.46], lazo: [1.017, 0], brote: [0.898, 5.16] } },
};

/**
 * How a shape is framed with what it wears: its own size, and a head accessory's room when one is worn
 * (`head`: whether the head accessory is drawn; a view still waiting for its mesh frames the body alone).
 * An unknown shape is framed as the default one.
 */
export function avatarView(
  shape: AvatarShapeId | string, worn?: AvatarAccessories | null, head: boolean = worn?.head !== undefined,
): AvatarView {
  const row = AVATAR_FRAMING[(AVATAR_SHAPES as readonly string[]).includes(shape) ? shape as AvatarShapeId : DEFAULT_AVATAR_SHAPE];
  const hat = head && worn?.head ? row.head[worn.head.id] : undefined;
  return hat ? { zoom: hat[0], drop: hat[1] } : { zoom: row.zoom, drop: 0 };
}
