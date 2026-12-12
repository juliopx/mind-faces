/*
 * The avatar shapes' ids (docs/design.md): what entity.json's `avatar.shape` holds and
 * what the watch stores as an index. The list is APPEND-ONLY: a shape's index never changes, so a new
 * shape goes at the end and a retired one keeps its slot. Index 0, the cube, is every entity's default
 * and what an unknown id draws. The geometry of each shape lives in `mind-faces/avatar` (`shapes.ts`).
 */

export const AVATAR_SHAPES = [
  'cubo', 'bola', 'cojin', 'malvavisco', 'gominola', 'gota', 'nube', 'konpeito', 'tetra', 'piramide',
  'prismatri', 'prismahex', 'octaedro', 'tetrakonpeito',
] as const;

export type AvatarShapeId = (typeof AVATAR_SHAPES)[number];

/** The shape an entity without an `avatar.shape` (or with an id this build does not know) draws. */
export const DEFAULT_AVATAR_SHAPE: AvatarShapeId = 'cubo';

export function isAvatarShape(value: unknown): value is AvatarShapeId {
  return typeof value === 'string' && (AVATAR_SHAPES as readonly string[]).includes(value);
}
