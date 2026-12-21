import { type AvatarAccessories } from '../core/avatarAccessories.js';
import { avatarView } from '../core/avatarFraming.js';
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
 *       svg.avatar-silhouette   the rest outline (AVATAR_SILHOUETTES) in the body's colour,
 *         g.avatar-outfit       and the body accessories' (ACCESSORY_SILHOUETTES) in theirs, when given
 *       canvas.avatar-canvas    the GPU's frame (AvatarView adds it once it has a GPU)
 *     .cube-face            the painted face
 */

export interface AvatarRestNodes {
  rig: HTMLElement;
  body: HTMLElement;
  silhouette: SVGSVGElement;
  /** The silhouette's path: its fill is the body's colour. */
  hull: SVGPathElement;
  /** The body accessories' outlines, over the hull. */
  outfit: SVGGElement;
  plane: FacePlane;
}

/** One part of a body accessory's outline (`ACCESSORY_SILHOUETTES`) and its colour. */
export interface AvatarOutfitPart {
  readonly d: string;
  readonly fill: Rgb;
}

/** The silhouette's viewBox for a framing: the box (−50…50) seen at `zoom` about its centre and lowered
 *  by `drop` box units, so the outline lands where the GPU draws the body. */
export function silhouetteViewBox(view: { readonly zoom: number; readonly drop: number }): string {
  const side = 100 / view.zoom;
  const r = (v: number) => String(Math.round(v * 1e4) / 1e4);
  return `${r(-50 / view.zoom)} ${r((-50 - view.drop) / view.zoom)} ${r(side)} ${r(side)}`;
}

const outfitKeys = new WeakMap<SVGGElement, string>();

/** The body accessories' outlines in their colours: the paths are made again only when the outlines
 *  change; the fills are written when they change. */
export function paintOutfit(nodes: AvatarRestNodes, writer: DomWriter, outfit: readonly AvatarOutfitPart[]): void {
  const key = outfit.map((part) => part.d).join('|');
  if (outfitKeys.get(nodes.outfit) !== key) {
    outfitKeys.set(nodes.outfit, key);
    const doc = nodes.outfit.ownerDocument;
    nodes.outfit.replaceChildren(...outfit.map((part) => svgNode(doc, 'path', { class: 'avatar-outfit-part', d: part.d, 'fill-rule': 'evenodd' })));
  }
  outfit.forEach((part, i) => writer.put(nodes.outfit.children[i]!, 'fill', rgbCss(part.fill)));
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
  const outfit = svgNode(doc, 'g', { class: 'avatar-outfit' });
  silhouette.append(hull, outfit);
  body.append(silhouette);
  const plane = new FacePlane(root, writer, size);
  rig.append(body, plane.element);
  root.replaceChildren(rig);
  root.dataset.avatarShape = shape;
  root.dataset.avatarBody = 'silhouette';
  return { rig, body, silhouette, hull, outfit, plane };
}

export interface AvatarRestPaint {
  state: CubeState;
  glyph: string;
  /** The body's colour in this state. */
  colour: Rgb;
  /** The shape's face layout; none is the plane's own (the cube's: scale 1, no drop). */
  placement?: FacePlacement;
  /** What the avatar wears; the face layer draws its eyes and face slots (cube/accessoryFace.ts), and a
   *  head accessory makes room in the view (`avatarView`). */
  accessories?: AvatarAccessories;
  /** The body accessories' outlines (AvatarView gives them; none: the body alone). */
  outfit?: readonly AvatarOutfitPart[];
  /** The framing, when not the one the accessories ask for (AvatarView's, for a head accessory it
   *  cannot draw). */
  view?: { readonly zoom: number; readonly drop: number };
  /** The shape, for its framing when `view` is not given (none: the cube). */
  shape?: AvatarShapeId;
}

/** The rest pose, painted: the glyph, the state's colour on the body and the face, no breath, the
 *  face centred where its layout puts it, eyes open and the mouth as drawn, the face accessories settled
 *  on the glyph's reactions, the body accessories' outlines, all of it framed (`avatarView`). */
export function paintAvatarRest(
  root: HTMLElement, nodes: AvatarRestNodes, writer: DomWriter, { state, glyph, colour, placement, accessories, outfit, view: framing, shape }: AvatarRestPaint,
): void {
  const view = framing ?? avatarView(shape ?? 'cubo', accessories);
  writer.put(nodes.silhouette, 'viewBox', silhouetteViewBox(view));
  paintOutfit(nodes, writer, outfit ?? []);
  nodes.plane.setAccessories(accessories ?? {});
  nodes.plane.mount(glyph);
  root.dataset.cubeState = state;
  writer.put(nodes.hull, 'fill', rgbCss(colour));
  nodes.plane.paintColour(colour);
  writer.put(nodes.rig, 'style:transform', null);
  nodes.plane.rest();
  if (nodes.plane.dressed) nodes.plane.paintAccessories(restAccessoryPose(faceTraits(glyph)));
  nodes.plane.place(facePlaneTransform({ rotX: 0, rotY: 0, rotZ: 0 }, FACE_AT_REST, NO_FACE_TURN, placement, view));
}
