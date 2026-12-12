import type { FacePose } from '../core/faceMotion.js';
import type { FaceSize } from '../core/motionConstants.js';
import { FACE_LAYOUT, SVG_NS, buildShapes, faceDrawing } from './cubeDrawings.js';
import { cubeMouthShapes, mouthAperture, mouthFrame, prepareMouth, type PreparedMouth } from './cubeMouth.js';
import { FEATURE_ALPHA, featureOf, rgbCss, type Rgb } from './cubePalette.js';
import { EYE_UNITS_PER_MF_EM, formatNumber as num } from './cubeRig.js';

/*
 * The painted face as its own layer: the SVG plane every avatar body carries
 * (avatar/avatarView.ts, docs/design.md).
 *
 *   .cube-face     the plane: MindFace's perspective and turn as a CSS 3D transform (the owner's)
 *     svg          the eyes (`.cube-look` saccades › `.cube-eye` blink) and the mouth (`.cube-mouth`,
 *                  composited as one layer: its opening's fill and its stroke overlap)
 *
 * The plane only draws; whoever owns it places it (`place`). Every write goes through the owner's
 * `DomWriter`, so a still frame writes nothing.
 */

/** Writes attributes and inline styles, skipping a value already written (per element and channel).
 *  Weak: a new glyph replaces the mouth's and the eyes' shape nodes. */
export class DomWriter {
  private written = new WeakMap<Element, Map<string, string>>();

  /** `channel` is an attribute name, or `style:<property>`; null removes it. */
  put(element: Element, channel: string, value: string | null): void {
    let channels = this.written.get(element);
    if (!channels) { channels = new Map(); this.written.set(element, channels); }
    if (channels.get(channel) === (value ?? '')) return;
    channels.set(channel, value ?? '');
    if (channel.startsWith('style:')) {
      const prop = channel.slice(6);
      const style = (element as HTMLElement | SVGElement).style;
      if (value === null) style.removeProperty(prop); else style.setProperty(prop, value);
    } else if (value === null) {
      element.removeAttribute(channel);
    } else {
      element.setAttribute(channel, value);
    }
  }

  /** Forget what was written (the owner was disposed). */
  reset(): void {
    this.written = new WeakMap();
  }
}

export const svgNode = <K extends keyof SVGElementTagNameMap>(doc: Document, tag: K, attrs: Record<string, string> = {}) => {
  const node = doc.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  return node;
};

/** At the header's 20px the strokes are 1.25× thicker (≈1.3 CSS px instead of 1): the drawings'
 *  proportions are the render's, but a 1px line on a 35px cube reads as a hairline (calibration). */
export const MD_STROKE_SCALE = 1.25;

export class FacePlane {
  /** The plane (`.cube-face`): its owner places it in the box. */
  readonly element: HTMLElement;
  private readonly root: HTMLElement;
  private readonly writer: DomWriter;
  private readonly looks: [SVGGElement, SVGGElement];
  private readonly eyes: [SVGGElement, SVGGElement];
  private readonly mouth: SVGGElement;
  private readonly plain: SVGGElement;
  /** The mounted mouth's geometry, and its shape nodes in drawing order. */
  private mouthRig: PreparedMouth = prepareMouth([]);
  private mouthNodes: Element[] = [];
  /** The aperture last drawn on the mounted mouth (`open,press`), so a still mouth costs nothing. */
  private mouthDrawn: string | null = null;
  private mounted: string | null = null;
  private blinks: [boolean, boolean] = [false, false];
  private size: FaceSize;

  /** `root` is the face's box: it carries `data-glyph`. */
  constructor(root: HTMLElement, writer: DomWriter, size: FaceSize) {
    const doc = root.ownerDocument;
    this.root = root;
    this.writer = writer;
    this.size = size;
    this.element = doc.createElement('span');
    this.element.className = 'cube-face';
    const features = svgNode(doc, 'svg', { viewBox: '-50 -50 100 100', 'aria-hidden': 'true', focusable: 'false' });
    const placed = (x: number, y: number, scale: number) =>
      svgNode(doc, 'g', { transform: `translate(${x},${y}) scale(${scale})` });
    const eyeSlot = (x: number): [SVGGElement, SVGGElement, SVGGElement] => {
      const place = placed(x, FACE_LAYOUT.eyeY, FACE_LAYOUT.eyeScale);
      const look = svgNode(doc, 'g', { class: 'cube-look' });
      const eye = svgNode(doc, 'g', { class: 'cube-eye' });
      look.append(eye);
      place.append(look);
      return [place, look, eye];
    };
    const [leftPlace, leftLook, leftEye] = eyeSlot(-FACE_LAYOUT.eyeX);
    const [rightPlace, rightLook, rightEye] = eyeSlot(FACE_LAYOUT.eyeX);
    const mouthPlace = placed(0, FACE_LAYOUT.mouthY, FACE_LAYOUT.mouthScale);
    // One layer at the feature's alpha over an opaque colour (face.css), so where an opening's fill
    // meets its stroke the alpha is not applied twice.
    this.mouth = svgNode(doc, 'g', { class: 'cube-mouth', opacity: String(FEATURE_ALPHA) });
    mouthPlace.append(this.mouth);
    this.plain = svgNode(doc, 'g', { class: 'cube-plain' });
    features.append(leftPlace, rightPlace, mouthPlace, this.plain);
    this.element.append(features);
    this.looks = [leftLook, rightLook];
    this.eyes = [leftEye, rightEye];
  }

  /** A new size: the strokes are calibrated per size, so the face is drawn again. */
  setSize(size: FaceSize, glyph: string): void {
    if (size === this.size) return;
    this.size = size;
    this.mounted = null;
    this.mount(glyph);
  }

  /** Draw a glyph's eyes and mouth (nothing when it is already the one drawn). */
  mount(glyph: string): void {
    if (this.mounted === glyph) return;
    this.mounted = glyph;
    const strokeScale = this.size === 'md' ? MD_STROKE_SCALE : 1;
    const drawing = faceDrawing(glyph);
    if (drawing.kind === 'parts') {
      buildShapes(this.eyes[0], drawing.left.shapes, strokeScale);
      buildShapes(this.eyes[1], drawing.right.shapes, strokeScale);
      const mouth = cubeMouthShapes(drawing.mouth);
      buildShapes(this.mouth, mouth, strokeScale);
      this.mouthRig = prepareMouth(mouth);
      this.plain.replaceChildren();
      this.blinks = [drawing.left.blinks, drawing.right.blinks];
    } else {
      for (const node of [...this.eyes, this.mouth]) node.replaceChildren();
      buildShapes(this.plain, drawing.shapes);
      this.mouthRig = prepareMouth([]);
      this.blinks = [false, false];
    }
    this.mouthNodes = [...this.mouth.children];
    this.mouthDrawn = null;
    // The mouth's own scaleY (a text mouth's) belongs to the old glyph.
    this.writer.put(this.mouth, 'style:transform', null);
    this.root.dataset.glyph = glyph;
  }

  /** The features take the body's colour, deeper. */
  paintColour(colour: Rgb): void {
    const feature = featureOf(colour);
    this.writer.put(this.element, 'style:--cube-feature', rgbCss(feature, FEATURE_ALPHA));
    this.writer.put(this.element, 'style:--cube-feature-solid', rgbCss(feature));
  }

  /** The mouth at MF's phoneme scale, at this size's amplitude: a drawn mouth opens or presses by its
   *  geometry (cubeMouth.ts); a text mouth keeps MF's scaleY. 1 (rest) is the drawing. */
  paintMouth(scale: number, amplitude: number): void {
    if (!this.mouthRig.morphable) {
      this.writer.put(this.mouth, 'style:transform', scale === 1 ? null : `scaleY(${num(scale)})`);
      return;
    }
    const aperture = mouthAperture(scale, amplitude);
    const key = `${aperture.open},${aperture.press}`;
    if (key === this.mouthDrawn) return;
    this.mouthDrawn = key;
    mouthFrame(this.mouthRig, aperture).forEach((attrs, i) => {
      const node = this.mouthNodes[i];
      if (!attrs || !node) return;
      for (const [name, value] of Object.entries(attrs)) this.writer.put(node, name, value);
    });
  }

  /** Saccades (with MindFace's divergence) and blinks, not lagged. */
  paintEyes(pose: FacePose, amplitude: number): void {
    const eye = (x: number) =>
      `translate(${num(x * amplitude * EYE_UNITS_PER_MF_EM)},${num(pose.eyeY * amplitude * EYE_UNITS_PER_MF_EM)})`;
    this.writer.put(this.looks[0], 'transform', eye(pose.leftEyeX));
    this.writer.put(this.looks[1], 'transform', eye(pose.rightEyeX));
    this.eyes.forEach((node, i) => {
      this.writer.put(node, 'style:transform', this.blinks[i] ? `scaleY(${num(pose.eyeScaleY)})` : null);
    });
  }

  /** Where the plane is (its CSS transform, null = centred) and how opaque (1 = no inline opacity). */
  place(transform: string | null, opacity = 1): void {
    this.writer.put(this.element, 'style:transform', transform);
    this.writer.put(this.element, 'style:opacity', opacity < 1 ? num(opacity) : null);
  }

  /** At rest: centred, opaque, the eyes centred and open, the mouth as drawn. */
  rest(): void {
    this.place(null);
    for (const look of this.looks) this.writer.put(look, 'transform', null);
    for (const eye of this.eyes) this.writer.put(eye, 'style:transform', null);
    this.paintMouth(1, 1);
  }
}
