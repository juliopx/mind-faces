import type { AvatarAccessories } from '../core/avatarAccessories.js';
import type { AvatarShapeId } from '../core/avatarShapes.js';
import type { FaceSize } from '../core/motionConstants.js';
import {
  FACE_AT_REST, NO_FACE_TURN, FacePlane, facePlaneTransform, rgbCss, svgNode,
  type CubeState, type DomWriter,
  type FacePlacement, type Rgb,
} from '../cube/index.js';
import { faceTraits, restAccessoryPose } from '../cube/accessoryFace.js';
import { AVATAR_SILHOUETTES } from './silhouettes.js';

/*
 * An avatar's markup and its rest paint, without the GPU (docs/design.md): what AvatarView builds
 * and paints first, and what `Face` shows while AvatarView itself is still loading (react/Face.tsx), so
 * both are the same picture and nothing flashes when the renderer takes over. Only the rest outlines
 * (data) and the face layer: the shapes' distance functions, the meshes and the GPU backends stay in the
 * renderer, which `Face` loads lazily, as its own chunk.
 *
 * Inside the box (`.face`, the size container):
 *   .cube-rig              the breath (translateY): it costs no GPU frame
 *     .avatar-body
 *       svg.avatar-silhouette   the rest outline (AVATAR_SILHOUETTES) in the body's colour
 *       canvas.avatar-canvas    the GPU's frame (AvatarView adds it once it has a GPU)
 *     .cube-face            the painted face
 */

export interface AvatarRestNodes {
  rig: HTMLElement;
  body: HTMLElement;
  /** The silhouette's path: its fill is the body's colour. */
  hull: SVGPathElement;
  plane: FacePlane;
}

/** Build an avatar's body and face in its box, replacing what was there, with the silhouette showing. */
export function buildAvatarRest(root: HTMLElement, shape: AvatarShapeId, size: FaceSize, writer: DomWriter): AvatarRestNodes {
  const doc = root.ownerDocument;
  const rig = doc.createElement('span');
  rig.className = 'cube-rig';
  const body = doc.createElement('span');
  body.className = 'avatar-body';
  const silhouette = svgNode(doc, 'svg', {
    class: 'avatar-silhouette', viewBox: '-50 -50 100 100', 'aria-hidden': 'true', focusable: 'false',
  });
  const hull = svgNode(doc, 'path', { class: 'avatar-hull', d: AVATAR_SILHOUETTES[shape] });
  silhouette.append(hull);
  body.append(silhouette);
  const plane = new FacePlane(root, writer, size);
  rig.append(body, plane.element);
  root.replaceChildren(rig);
  root.dataset.avatarShape = shape;
  root.dataset.avatarBody = 'silhouette';
  return { rig, body, hull, plane };
}

export interface AvatarRestPaint {
  state: CubeState;
  glyph: string;
  /** The body's colour in this state. */
  colour: Rgb;
  /** The shape's face layout; none is the plane's own (the cube's: scale 1, no drop). */
  placement?: FacePlacement;
  /** What the avatar wears; the face layer draws its eyes and face slots (cube/accessoryFace.ts). */
  accessories?: AvatarAccessories;
}

/** The rest pose, painted: the glyph, the state's colour on the body and the face, no breath, the
 *  face centred where its layout puts it, eyes open and the mouth as drawn, the face accessories settled
 *  on the glyph's reactions. */
export function paintAvatarRest(
  root: HTMLElement, nodes: AvatarRestNodes, writer: DomWriter, { state, glyph, colour, placement, accessories }: AvatarRestPaint,
): void {
  nodes.plane.setAccessories(accessories ?? {});
  nodes.plane.mount(glyph);
  root.dataset.cubeState = state;
  writer.put(nodes.hull, 'fill', rgbCss(colour));
  nodes.plane.paintColour(colour);
  writer.put(nodes.rig, 'style:transform', null);
  nodes.plane.rest();
  if (nodes.plane.dressed) nodes.plane.paintAccessories(restAccessoryPose(faceTraits(glyph)));
  nodes.plane.place(facePlaneTransform({ rotX: 0, rotY: 0, rotZ: 0 }, FACE_AT_REST, NO_FACE_TURN, placement));
}
