import { parseAvatarAccessories, type AvatarAccessories } from '../core/avatarAccessories.js';
import type { AvatarShapeId } from '../core/avatarShapes.js';
import { hexToRgb } from '../core/colour.js';
import { SLEEP_BREATH_RATE, type FaceSize } from '../core/motionConstants.js';
import type { AvatarPalette } from '../core/palette.js';
import {
  ANGULAR_MOTION_GAIN, ANGULAR_MOTION_MAX, FACE_AT_REST, HEAD_GAIN, HeadFollow, BOX_UNITS_PER_MF_EM, CUBE_STATES,
  CubeRoll, CubeSpin, DomWriter, NO_FACE_TURN, cubeDesignPx, eyeLook,
  facePlaneTransform, formatNumber as num,
  headMatrix, mul, rgbCss, type CubeState, type FacePlacement, type Mat3, type RigDrawRequest, type RigFrame,
  type RigRenderer, type RollFrame, type StateColours, type Turn,
} from '../cube/index.js';
import { FaceAccessoryMotion, faceTraits, type FaceTraits } from '../cube/accessoryFace.js';
import { buildAvatarRest, paintAvatarRest, type AvatarRestNodes } from './avatarRest.js';
import { avatarGpu, type AvatarBackend, type AvatarGpu, type AvatarSurface } from './avatarGpu.js';
import {
  MAX_EXPOSURES_DESKTOP, MAX_EXPOSURES_PHONE, TRAVEL_PIECES, avatarMotion, bodyMatrices, edgeTravel, exposureAges,
  exposureJitter, fitShutter, shutterMsOf, stillExposures, turnProgressAt, type BodyExposure, type BodyFrame,
} from './avatarShading.js';
import { AvatarMeshMissingError, type AvatarMeshLoader } from './meshLoader.js';
import { avatarShape, type AvatarShape } from './shapes.js';

/*
 * The avatar renderer (docs/design.md), as `mind-faces/avatar/lean` exports it:
 * the page gives it the mesh loader (`env.meshes`, meshLoader.ts) with the shapes it draws, so a bundle
 * holds only those meshes. `mind-faces/avatar`'s AvatarView (avatarView.ts) is this one with every
 * shape's loader as the default.
 *
 * It draws an avatar's body with the page's shared GPU (avatarGpu.ts) into a canvas, with the painted face (cube/facePlane.ts) on top, placed by
 * the shape's face layout. It is the library's one renderer, a `RigRenderer`: the shared loop
 * (`faceLoop()`) drives it, never a rAF of its own. The motion is the cube's (CubeRoll, CubeSpin,
 * HeadFollow) with the shape's turn set and rest pose.
 *
 * Inside the box: the markup of avatarRest.ts (the rig, the body's silhouette, the face plane), and the
 * GPU's canvas in the body once the page has a GPU.
 *
 * What is drawn (root `data-avatar-body`):
 * - `gpu`: the GPU's frame, the prototype's exposures: 8 jittered copies at rest and when only the head
 *   moves, while it turns or spins 8 to 16 moments through the shutter (32 on a desktop). The body is
 *   drawn again only when its matrix, size or colour changed; with no turn and no spin the head's slow
 *   drift redraws at 30 fps at most; a still face is drawn once and kept.
 * - `silhouette`: the rest outline, flat. Before the GPU is ready and while the mesh loads (no flash,
 *   no layout shift), under reduced motion (no GPU frame at all), in forced colours (a canvas ignores
 *   them) and with no GPU, for every shape, the cube included: there the face lives (blinks, saccades,
 *   mouth, breath) but the body never turns.
 *   Also from the moment the page hides until a frame drawn after it is back: a frame drawn while the page
 *   is hidden may never reach the screen, and a browser may drop a canvas's frame while the page is away
 *   (iOS with the app in the background), so a face that drew once and kept it would come back as a bare
 *   face over an empty canvas until its head moved. No frame is drawn while hidden; the return draws one.
 */

/** What the view reads from its page; the tests replace any of it. */
export interface AvatarViewEnv {
  gpu: AvatarGpu;
  meshes: AvatarMeshLoader;
  reducedMotion(): boolean;
  forcedColors(): boolean;
  /** Device px per CSS px. */
  pixelRatio(): number;
  /** The most exposures a frame of a turn or the spin takes (16 on a phone, 32 on a desktop). */
  maxExposures: number;
  /** The box's laid-out size, CSS px (transforms do not count). */
  measure(root: HTMLElement): { width: number; height: number };
  observeResize(element: HTMLElement, listener: () => void): () => void;
  /** Whether the page is hidden now (`document.hidden`). */
  hidden(): boolean;
  /** Subscribe to the page hiding and coming back (`visibilitychange`). */
  observeVisibility(listener: () => void): () => void;
}

export interface AvatarViewOptions {
  shape: AvatarShapeId;
  state: CubeState;
  glyph: string;
  size: FaceSize;
  palette?: AvatarPalette | null;
  random?: () => number;
  /** The motion blur's shutter, ms: SHUTTER_MS (1/20 s) when not given, 0 for no blur, at most
   *  MAX_SHUTTER_MS. */
  shutterMs?: number;
  /** What the avatar wears (`AvatarAccessories`, read with `parseAvatarAccessories`): today the face
   *  layer draws the `eyes` and `face` slots (glasses and moustaches); nothing by default. */
  accessories?: AvatarAccessories | null;
  env?: Partial<AvatarViewEnv>;
}

/** The options of `mind-faces/avatar/lean`'s AvatarView: the mesh loader is the page's to give. */
export type LeanAvatarViewOptions = AvatarViewOptions & { env: Partial<AvatarViewEnv> & Pick<AvatarViewEnv, 'meshes'> };

/** The most device px per CSS px a body is drawn at (a phone's 3×). */
export const MAX_PIXEL_RATIO = 3;
/** With no turn and no spin, the head's drift redraws the body at most this often (ms). */
export const DRIFT_FRAME_MS = 1000 / 30;

const media = (query: string): MediaQueryList | null =>
  (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query) : null);

/** The page's env, except what `given` replaces (the page's GPU is only made if not given). */
function browserEnv(given: LeanAvatarViewOptions['env']): AvatarViewEnv {
  const reduced = media('(prefers-reduced-motion: reduce)');
  const forced = media('(forced-colors: active)');
  const fine = media('(pointer: fine)');
  return {
    gpu: given.gpu ?? avatarGpu(),
    meshes: given.meshes,
    reducedMotion: () => reduced?.matches ?? false,
    forcedColors: () => forced?.matches ?? false,
    pixelRatio: () => Math.min(MAX_PIXEL_RATIO, (typeof window !== 'undefined' && window.devicePixelRatio) || 1),
    maxExposures: fine?.matches ? MAX_EXPOSURES_DESKTOP : MAX_EXPOSURES_PHONE,
    measure: (root) => ({ width: root.clientWidth, height: root.clientHeight }),
    observeResize(element, listener) {
      if (typeof ResizeObserver === 'undefined') return () => {};
      const observer = new ResizeObserver(listener);
      observer.observe(element);
      return () => observer.disconnect();
    },
    hidden: () => typeof document !== 'undefined' && document.hidden,
    observeVisibility(listener) {
      if (typeof document === 'undefined') return () => {};
      document.addEventListener('visibilitychange', listener);
      return () => document.removeEventListener('visibilitychange', listener);
    },
  };
}

/** A palette's body colours as the roll mixes them. */
export function stateColoursOf(palette: AvatarPalette): StateColours {
  return Object.fromEntries(CUBE_STATES.map((state) => [state, hexToRgb(palette[state].body)])) as unknown as StateColours;
}

const placementOf = (shape: AvatarShape): FacePlacement => ({ depth: shape.face.d, drop: shape.face.y, scale: shape.face.s });

/** The shapes each loader was found to lack, so a page of many faces warns once per shape. */
const warnedMissing = new WeakMap<AvatarMeshLoader, Set<AvatarShapeId>>();

function warnMissingOnce(loader: AvatarMeshLoader, error: AvatarMeshMissingError): void {
  const warned = warnedMissing.get(loader) ?? new Set<AvatarShapeId>();
  warnedMissing.set(loader, warned);
  if (warned.has(error.shape)) return;
  warned.add(error.shape);
  console.warn(`mind-faces: ${error.message}; ${error.shape} is drawn as its flat silhouette`);
}

export class AvatarView implements RigRenderer {
  private readonly root: HTMLElement;
  private readonly env: AvatarViewEnv;
  private readonly shape: AvatarShape;
  private readonly placement: FacePlacement;
  private readonly writer = new DomWriter();
  private readonly roll: CubeRoll;
  private readonly spin = new CubeSpin();
  private readonly head = new HeadFollow();
  /** The face accessories' springs, and the traits of the glyph they ease to. */
  private readonly accessoryMotion = new FaceAccessoryMotion();
  private traits: { glyph: string; traits: FaceTraits } | null = null;
  private accessories: AvatarAccessories = {};
  private accessoriesKey = '{}';
  /** The rig, the body with its silhouette, and the face plane (avatarRest.ts). */
  private nodes!: AvatarRestNodes;
  private size: FaceSize;
  private colours: StateColours | null;
  /** The page's GPU, as this face last saw it, and this face's canvas on it. */
  private backend: AvatarBackend | null | undefined = undefined;
  private surface: AvatarSurface | null = null;
  private isLive = false;
  private disposed = false;
  /** The canvas's size (device px) and the box's width (CSS px, what the blur's smear is counted in),
   *  0 until measured. */
  private pixels = { width: 0, height: 0 };
  private boxPx = 0;
  /** The motion blur's shutter, ms (`shutterMsOf`). */
  private shutterMs: number;
  /** The last body drawn (its key) and the time since (ms). A body the drift throttle holds back is
   *  drawn by a later frame: its key still differs from the one drawn. */
  private drawnKey: string | null = null;
  private sinceDrawn = Infinity;
  /** A mesh fetch (or the wait before retrying a failed one) is under way: no other is started. */
  private meshWait = false;
  /** The wait before retrying a failed fetch, cleared on dispose. */
  private meshRetry: ReturnType<typeof setTimeout> | undefined;
  /** The loader has no importer for this face's shape: it is never asked again (the shape is fixed). */
  private meshMissing = false;
  private readonly cleanups: Array<() => void> = [];

  constructor(root: HTMLElement, { shape, state, glyph, size, palette, random, shutterMs, accessories, env }: LeanAvatarViewOptions) {
    if (!env?.meshes) {
      throw new TypeError('AvatarView of mind-faces/avatar/lean needs env.meshes: createAvatarMeshLoader() with the meshes of the shapes the page draws');
    }
    this.root = root;
    this.shutterMs = shutterMsOf(shutterMs);
    this.env = { ...browserEnv(env), ...env };
    this.shape = avatarShape(shape);
    this.placement = placementOf(this.shape);
    this.size = size;
    this.colours = palette ? stateColoursOf(palette) : null;
    this.takeAccessories(accessories);
    this.roll = new CubeRoll({
      state, glyph, random, turns: this.shape.turns, rest: this.shape.rest, colours: this.colours ?? undefined,
    });
    this.build();
    this.paintRest();
    this.cleanups.push(this.env.gpu.subscribe(() => this.takeBackend(this.env.gpu.backend)));
    this.cleanups.push(this.env.observeResize(root, () => { this.measure(); if (!this.isLive) this.paintRest(); }));
    this.cleanups.push(this.env.observeVisibility(() => this.pageVisibility()));
    if (this.env.gpu.backend !== undefined) this.takeBackend(this.env.gpu.backend);
    else void this.env.gpu.ready().then((backend) => this.takeBackend(backend));
  }

  /** Whether the loop is driving this face right now. */
  get live(): boolean { return this.isLive; }
  /** The roll (tests). */
  get rolls(): CubeRoll { return this.roll; }
  /** What draws the body now: the GPU or the silhouette. */
  get drawing(): 'gpu' | 'silhouette' {
    return this.root.dataset.avatarBody === 'gpu' ? 'gpu' : 'silhouette';
  }

  // ── The host's calls ─────────────────────────────────────────────────────────────────────────

  /** Where the face should go: the state's colour and the glyph. Rolls there when the loop drives
   *  the face; lands at once otherwise (reduced motion, a still face). */
  setTarget(state: CubeState, glyph: string): void {
    this.roll.setTarget(state, glyph);
    if (!this.isLive && !this.disposed) {
      this.roll.jump();
      this.paintRest();
    }
  }

  /** New state colours: the body takes them at once (a running turn heads for them). */
  setPalette(palette: AvatarPalette | null): void {
    this.colours = palette ? stateColoursOf(palette) : null;
    this.roll.setColours(this.colours);
    if (!this.isLive && !this.disposed) this.paintRest();
  }

  /** What the avatar wears, from the next frame (a still face repaints at once). The same value again
   *  changes nothing. */
  setAccessories(accessories: AvatarAccessories | null | undefined): void {
    const before = this.accessories;
    if (!this.takeAccessories(accessories) || this.disposed) return;
    // Another eyewear or moustache starts at rest; a colour, the tint or a body accessory keeps the
    // springs where they are (as mind_cubo_anim_set_accessory).
    if (before.eyes?.id !== this.accessories.eyes?.id || before.face?.id !== this.accessories.face?.id) {
      this.accessoryMotion.reset();
    }
    if (!this.isLive) this.paintRest();
    else this.nodes.plane.setAccessories(this.accessories);
  }

  /** Read and keep a value; whether it differs from the one worn. */
  private takeAccessories(accessories: AvatarAccessories | null | undefined): boolean {
    const worn = parseAvatarAccessories(accessories ?? {});
    const key = JSON.stringify(worn);
    if (key === this.accessoriesKey) return false;
    this.accessories = worn;
    this.accessoriesKey = key;
    return true;
  }

  /** The thinking spin instead of rest between turns; only while the loop drives the face. Off, it
   *  finishes the turn it is in; on again before that, it goes on from where it is. */
  setSpin(on: boolean): void {
    if (on === this.spin.asked) return;
    this.spin.set(on);
    if (on) this.root.dataset.spin = '';
  }

  /** The motion blur's shutter, ms (undefined: the library's SHUTTER_MS, 0: no blur); from the next frame. */
  setShutter(ms: number | undefined): void {
    this.shutterMs = shutterMsOf(ms);
  }

  setSize(size: FaceSize): void {
    if (size === this.size) return;
    this.size = size;
    this.nodes.plane.setSize(size, this.roll.glyph);
  }

  designPx(fontPx: number): number { return cubeDesignPx(this.size, fontPx); }

  /** The loop stopped driving the face: rest, at the target. */
  rest(): void {
    this.isLive = false;
    this.spin.reset();
    if (this.disposed) return;
    this.head.reset();
    this.accessoryMotion.reset();
    this.roll.jump();
    this.paintRest();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.isLive = false;
    clearTimeout(this.meshRetry);
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    this.surface?.dispose();
    this.surface = null;
    this.root.replaceChildren();
    for (const key of ['avatarShape', 'avatarBody', 'spin', 'rolling', 'cubeState'] as const) delete this.root.dataset[key];
    this.writer.reset();
  }

  // ── Building ─────────────────────────────────────────────────────────────────────────────────

  private build(): void {
    this.nodes = buildAvatarRest(this.root, this.shape.id, this.size, this.writer);
  }

  /** The page's GPU changed (or was chosen): a new canvas on it, or the silhouette (no GPU). */
  private takeBackend(backend: AvatarBackend | null | undefined): void {
    if (this.disposed || backend === this.backend) return;
    this.backend = backend;
    this.surface?.dispose();
    this.surface = null;
    this.drawnKey = null;
    this.showBody('silhouette');
    if (backend) {
      this.surface = backend.createSurface(this.root.ownerDocument);
      this.nodes.body.append(this.surface.canvas);
    }
    if (!this.isLive) this.paintRest();
  }

  /** The page hid (its canvas's frame may be gone when it is back: the silhouette, and the next frame is
   *  drawn whatever its key) or came back (a still face draws its rest now; a live one, the loop's next frame). */
  private pageVisibility(): void {
    if (this.disposed) return;
    this.drawnKey = null;
    if (this.env.hidden()) this.showBody('silhouette');
    else if (!this.isLive) this.paintRest();
  }

  private showBody(kind: 'gpu' | 'silhouette'): void {
    this.root.dataset.avatarBody = kind;
  }

  private measure(): void {
    const { width, height } = this.env.measure(this.root);
    const ratio = this.env.pixelRatio();
    this.pixels = { width: Math.round(width * ratio), height: Math.round(height * ratio) };
    this.boxPx = width;
  }

  /** Whether the body is the flat silhouette now (no GPU frame at all). */
  private get flat(): boolean {
    return !this.surface || this.env.forcedColors();
  }

  // ── Painting ─────────────────────────────────────────────────────────────────────────────────

  private paintColour(colour: readonly [number, number, number]): void {
    this.writer.put(this.nodes.hull, 'fill', rgbCss(colour));
    this.nodes.plane.paintColour(colour);
  }

  private paintRest(): void {
    if (this.disposed) return;
    paintAvatarRest(this.root, this.nodes, this.writer, {
      state: this.roll.state, glyph: this.roll.glyph, colour: this.roll.colour, placement: this.placement,
      accessories: this.accessories,
    });
    delete this.root.dataset.rolling;
    // Reduced motion and forced colours draw no GPU frame: the silhouette.
    if (this.flat || this.env.reducedMotion()) { this.showBody('silhouette'); return; }
    this.paintBody(stillExposures(this.roll.orientation, 1), 0, this.roll.colour, true);
  }

  /** Hand the GPU a body. `force` skips the drift throttle (a rest frame, a new colour or size). */
  private paintBody(exposures: BodyExposure[], motion: number, colour: readonly [number, number, number], force: boolean): void {
    if (!this.surface) return;
    if (this.env.hidden()) {
      // Not drawn while hidden (it may never be shown): the silhouette until the page is back.
      this.showBody('silhouette');
      this.drawnKey = null;
      return;
    }
    if (this.pixels.width === 0) this.measure();
    const { width, height } = this.pixels;
    if (width === 0 || height === 0) return;
    const frame: BodyFrame = { shape: this.shape.id, width, height, colour: [colour[0], colour[1], colour[2]], motion, exposures };
    const key = frameKey(frame);
    if (key === this.drawnKey) return;
    if (!force && this.sinceDrawn < DRIFT_FRAME_MS) return;
    const mesh = this.env.meshes.get(this.shape.id);
    if (!mesh) {
      // Only the mesh in use is fetched; the silhouette shows until it is here.
      this.showBody('silhouette');
      this.waitForMesh();
      return;
    }
    if (!this.surface.render(frame, mesh)) {
      // The backend could not draw (its context is lost and the page is replacing it): the silhouette
      // until a frame lands, and the next frame tries again whatever its key.
      this.showBody('silhouette');
      this.drawnKey = null;
      return;
    }
    this.drawnKey = key;
    this.sinceDrawn = 0;
    this.showBody('gpu');
  }

  /** Fetch the shape's mesh once; after a failure, wait out the loader's backoff, then a later
   *  frame (or, for a still face, a rest repaint) asks again. A shape the loader has no importer for
   *  is warned about once per loader and never asked for again: the face keeps its silhouette. */
  private waitForMesh(): void {
    if (this.meshWait || this.meshMissing) return;
    this.meshWait = true;
    const id = this.shape.id;
    this.env.meshes.load(id).then(() => {
      this.meshWait = false;
      if (this.disposed) return;
      this.drawnKey = null;
      if (!this.isLive) this.paintRest();
    }, (error: unknown) => {
      if (this.disposed) return;
      if (error instanceof AvatarMeshMissingError) {
        this.meshMissing = true;
        this.meshWait = false;
        warnMissingOnce(this.env.meshes, error);
        return;
      }
      this.meshRetry = setTimeout(() => {
        this.meshWait = false;
        if (!this.disposed && !this.isLive) this.paintRest();
      }, this.env.meshes.retryIn(id));
    });
  }

  // ── One frame ────────────────────────────────────────────────────────────────────────────────

  /**
   * The exposures of a body that turns or spins: its poses through the shutter, each the turn's and the
   * spin's at the same moment, under the head's pose of now. How many, and how long the shutter stays
   * open, come from how far its edge travels (`fitShutter`, `edgeTravel`).
   */
  private blurred(headTurn: Mat3, frame: RollFrame): BodyExposure[] {
    if (this.boxPx === 0) this.measure();
    const turn: Turn | null = frame.progress === null ? null : this.roll.rolling;
    const p = frame.progress ?? 0;
    const poseAgo = (ago: number, jitter?: readonly [number, number]): BodyExposure => {
      const at = turn ? this.roll.sample(turnProgressAt(p, turn.ms, ago))! : frame;
      const spun = this.spin.sample(ago);
      return bodyMatrices(mul(headTurn, mul(spun.matrix, at.orientation)), at.stretch * spun.stretch, jitter);
    };
    const travel = (ms: number) =>
      edgeTravel(Array.from({ length: TRAVEL_PIECES + 1 }, (_, k) => poseAgo((ms * k) / TRAVEL_PIECES).matrix), this.boxPx);
    const { ms, count } = fitShutter(travel, this.shutterMs, this.env.maxExposures);
    return exposureAges(ms, count).map((ago, i) => poseAgo(ago, exposureJitter(i)));
  }

  /** The face accessories' reactions to a glyph, kept while it is the one shown. */
  private traitsOf(glyph: string): FaceTraits {
    if (this.traits?.glyph !== glyph) this.traits = { glyph, traits: faceTraits(glyph) };
    return this.traits.traits;
  }

  draw({ pose: design, mouth, amplitude: a, dt }: RigFrame): RigDrawRequest | undefined {
    if (this.disposed) return undefined;
    this.isLive = true;
    this.sinceDrawn += dt;
    const frame = this.roll.step(dt);
    this.nodes.plane.mount(frame.glyph);
    this.root.dataset.cubeState = this.roll.state;
    if (frame.progress === null) delete this.root.dataset.rolling; else this.root.dataset.rolling = '';

    const flat = this.flat;
    const { pose, head, face, speed } = this.head.step(design, this.roll.state === 'sleeping', a, dt);
    const spin = this.spin.step(dt);
    if (!this.spin.turning) delete this.root.dataset.spin;
    this.paintColour(frame.colour);
    this.writer.put(this.nodes.rig, 'style:transform', `translateY(${num(pose.breathEm * a * BOX_UNITS_PER_MF_EM)}cqw)`);

    if (flat) {
      // The silhouette never turns: the face stays where the layout puts it, and lives.
      this.showBody('silhouette');
      this.nodes.plane.place(facePlaneTransform({ rotX: 0, rotY: 0, rotZ: 0 }, FACE_AT_REST, NO_FACE_TURN, this.placement), frame.faceOpacity);
    } else {
      const headTurn = headMatrix(head.rotX, head.rotY, head.rotZ);
      const headMotion = Math.min(ANGULAR_MOTION_MAX, speed * a * HEAD_GAIN * ANGULAR_MOTION_GAIN);
      const motion = avatarMotion(frame.motion, spin.motion, headMotion);
      // A turn or the spin redraws every frame, blurred; the head's drift alone at 30 fps at most.
      const moving = frame.progress !== null || this.spin.turning;
      const exposures = moving && this.shutterMs > 0
        ? this.blurred(headTurn, frame)
        : stillExposures(mul(mul(headTurn, spin.matrix), frame.orientation), frame.stretch * spin.stretch);
      this.paintBody(exposures, motion, frame.colour, moving);
      this.nodes.plane.place(facePlaneTransform(face, spin.face, frame.faceTurn, this.placement), frame.faceOpacity);
    }
    this.nodes.plane.paintEyes(pose, a);
    this.nodes.plane.paintMouth(mouth, a);
    if (this.nodes.plane.dressed) {
      const accessories = this.accessoryMotion.step(this.traitsOf(frame.glyph), dt, face.rotY, mouth);
      this.nodes.plane.paintAccessories(accessories, eyeLook(pose, a));
    }

    const ask: RigDrawRequest = {};
    if (this.roll.state === 'sleeping') ask.breathRate = SLEEP_BREATH_RATE;
    if (frame.woke) ask.blink = true;
    return ask.breathRate !== undefined || ask.blink ? ask : undefined;
  }
}

/** Two bodies whose every point is within this many device px of each other are the same picture. */
export const FRAME_KEY_PX = 0.1;
/** The sheen's motion is compared in steps of 1/this. */
export const MOTION_KEY_STEPS = 512;

/**
 * What makes two body frames the same picture: size, colour, motion and every exposure's matrix, the
 * matrices to FRAME_KEY_PX at the body's edge. A matrix entry moves a point at most |entry change| ×
 * half the box (50 box units = half the canvas), so entries are compared in steps of
 * FRAME_KEY_PX / (canvas / 2): the head's slow drift redraws only once it shows.
 */
export function frameKey(frame: BodyFrame): string {
  const step = FRAME_KEY_PX / Math.max(1, Math.min(frame.width, frame.height) / 2);
  const r = (v: number) => Math.round(v / step);
  // The sheen moves a colour channel by at most (224 − 0) × 0.92 × Δmotion levels: steps of 1/512 keep
  // that under half a level.
  const parts: number[] = [frame.width, frame.height, ...frame.colour.map((c) => Math.round(c * 4)), Math.round(frame.motion * MOTION_KEY_STEPS)];
  for (const e of frame.exposures) {
    for (const row of e.matrix) parts.push(r(row[0]), r(row[1]), r(row[2]));
    parts.push(r(e.jitter[0]), r(e.jitter[1]));
  }
  return parts.join(',');
}
