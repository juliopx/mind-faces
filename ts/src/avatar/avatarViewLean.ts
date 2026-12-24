import {
  accessoryColours, parseAvatarAccessories, type AccessoryPick, type AvatarAccessories,
} from '../core/avatarAccessories.js';
import { avatarView } from '../core/avatarFraming.js';
import type { AvatarShapeId } from '../core/avatarShapes.js';
import { hexToRgb } from '../core/colour.js';
import { SLEEP_BREATH_RATE, type FaceSize } from '../core/motionConstants.js';
import type { AvatarPalette } from '../core/palette.js';
import {
  ANGULAR_MOTION_GAIN, ANGULAR_MOTION_MAX, FACE_AT_REST, HEAD_GAIN, HeadFollow, BOX_UNITS_PER_MF_EM, CUBE_STATES,
  CubeRoll, CubeSpin, DomWriter, NO_FACE_TURN, cubeDesignPx, eyeLook,
  facePlaneTransform, formatNumber as num,
  RIDE_AT_REST, headMatrix, mul, rgbCss, type AccessoryTrackPhase, type CubeState, type FacePlacement, type Mat3,
  type RigDrawRequest, type RigFrame, type RigRenderer, type RollFrame, type StateColours, type Turn,
} from '../cube/index.js';
import { FaceAccessoryMotion, faceTraits, type FaceTraits } from '../cube/accessoryFace.js';
import { accessoryMountOn, accessoryPartColours, accessoryPartFlex, accessoryPose } from './accessoryDraw.js';
import {
  AccessorySway, NO_FLEX, NO_SWAY, hatLagProgress, hatStretch, swayAnchor, swayFrame, type AccessorySwayPose,
} from '../cube/accessoryMotion.js';
import { AccessoryMeshMissingError, type AccessoryMeshLoader } from './accessoryLoader.js';
import type { ACCESSORY_SILHOUETTES, ACCESSORY_SILHOUETTE_ROLES } from './accessorySilhouettes.js';
import { BODY_ACCESSORIES, type BodyAccessoryId } from './accessoryWear.js';
import {
  buildAvatarRest, paintAvatarRest, paintOutfit, silhouetteViewBox, type AvatarOutfitPart, type AvatarRestNodes,
} from './avatarRest.js';
import { avatarGpu, type AvatarBackend, type AvatarGpu, type AvatarSurface } from './avatarGpu.js';
import {
  MAX_EXPOSURES_DESKTOP, MAX_EXPOSURES_PHONE, MIN_EXPOSURES, NO_VIEW, TRAVEL_PIECES, avatarMotion, bodyMatrices, edgeTravel,
  exposureAges, exposureJitter, fitShutter, shutterMsOf, turnProgressAt, type AccessoryFrame, type BodyFrame, type BodyView,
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
 *
 * The body accessories (a head's and a neck's, docs/design.md "Body accessories: drawn") are drawn with
 * the body in every exposure, riding what it rides; on the silhouette, their rest outlines. Their meshes
 * come from `env.accessories` (accessoryLoader.ts), each fetched when first worn: until it is here the
 * silhouette shows, as for the body's mesh. A loader without an accessory (or no loader) leaves it out,
 * warned once. Each shape is framed to the cube's size, with room for a head accessory (`avatarView`).
 */

/** What the view reads from its page; the tests replace any of it. */
export interface AvatarViewEnv {
  gpu: AvatarGpu;
  meshes: AvatarMeshLoader;
  /** The body accessories' meshes (`mind-faces/avatar` gives every one by default); null: none drawn. */
  accessories: AccessoryMeshLoader | null;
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
  /** What the avatar wears (`AvatarAccessories`, read with `parseAvatarAccessories`): the face layer
   *  draws the `eyes` and `face` slots (glasses and moustaches), the GPU the `head` and `neck` ones with
   *  the body (`env.accessories`); nothing by default. */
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
    accessories: given.accessories ?? null,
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

/** The accessories each loader was found to lack (null: a view with no loader), warned once each. */
const warnedAccessories = new WeakMap<object, Set<BodyAccessoryId>>();
const NO_LOADER = {};

function warnAccessoryOnce(loader: AccessoryMeshLoader | null, id: BodyAccessoryId, why: string): void {
  const warned = warnedAccessories.get(loader ?? NO_LOADER) ?? new Set<BodyAccessoryId>();
  warnedAccessories.set(loader ?? NO_LOADER, warned);
  if (warned.has(id)) return;
  warned.add(id);
  console.warn(`mind-faces: ${why}; the ${id} accessory is not drawn`);
}

const isBodyAccessory = (id: string): id is BodyAccessoryId => (BODY_ACCESSORIES as readonly string[]).includes(id);

/** The body accessories' rest outlines (63 KB of paths), loaded the first time a face wears one, so a page
 *  that never dresses its faces does not carry them. */
interface Outlines { readonly ACCESSORY_SILHOUETTES: typeof ACCESSORY_SILHOUETTES; readonly ACCESSORY_SILHOUETTE_ROLES: typeof ACCESSORY_SILHOUETTE_ROLES }
let outlines: Outlines | null = null;
let outlinesLoading: Promise<Outlines> | null = null;
const loadOutlines = (): Promise<Outlines> => {
  outlinesLoading ??= import('./accessorySilhouettes.js').then(
    (module) => (outlines = module),
    (error: unknown) => { outlinesLoading = null; throw error; },
  );
  return outlinesLoading;
};

/** One moment of the body as an exposure draws it: its pose (head · spin · orientation), what its
 *  accessories ride (head · spin · ride), its stretch, the head accessory's own (the lagging jiggle,
 *  accessoryMotion.ts `hatStretch`), its roll's place on the tracks and the jitter. */
interface Moment {
  readonly world: Mat3;
  readonly carry: Mat3;
  readonly height: number;
  readonly hat: number;
  readonly track: AccessoryTrackPhase | null;
  readonly jitter: readonly [number, number];
}

/** A body that is not turning: MIN_EXPOSURES copies of one moment, each at its own jitter. */
const stillMoments = (world: Mat3, carry: Mat3, height: number, hat: number, track: AccessoryTrackPhase | null): Moment[] =>
  Array.from({ length: MIN_EXPOSURES }, (_, i) => ({ world, carry, height, hat, track, jitter: exposureJitter(i) }));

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
  /** The head accessory's sway (accessoryMotion.ts): its parts bend with it, the bow tie's a little. */
  private readonly sway = new AccessorySway();
  /** A mounted head accessory was drawn with motion on the last frame (stepSway). */
  private swayOn = false;
  private traits: { glyph: string; traits: FaceTraits } | null = null;
  private accessories: AvatarAccessories = {};
  private accessoriesKey = '{}';
  /** The body accessories' fetches under way (or waiting to retry), the ones the loader lacks, the retry
   *  timers, and the outlines last painted (by colour). */
  private readonly accessoryWait = new Set<BodyAccessoryId>();
  private readonly accessoryMissing = new Set<BodyAccessoryId>();
  /** Accessories whose fetch failed and has not succeeded since: drawn without them while the loader
   *  backs off (the silhouette is only for a first load). */
  private readonly accessoryFailed = new Set<BodyAccessoryId>();
  private readonly accessoryRetry = new Map<BodyAccessoryId, ReturnType<typeof setTimeout>>();
  private outfitCache: { key: string; parts: AvatarOutfitPart[] } | null = null;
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
    // Another head accessory (or none) starts its sway at rest.
    if (before.head?.id !== this.accessories.head?.id) this.sway.reset();
    // A body accessory, its colour or the tint: the body is drawn again whatever the drift throttle.
    this.drawnKey = null;
    this.outfitCache = null;
    if (!this.isLive) this.paintRest();
    else {
      this.nodes.plane.setAccessories(this.accessories);
      this.paintFraming(this.roll.colour);
    }
  }

  /** The worn body accessories the view can draw: in the head slot, then the neck's; none the loader
   *  lacks (or with no loader), nor one whose fetch failed (until it is here). */
  private bodyWorn(): Array<{ id: BodyAccessoryId; pick: AccessoryPick }> {
    const worn: Array<{ id: BodyAccessoryId; pick: AccessoryPick }> = [];
    for (const slot of ['head', 'neck'] as const) {
      const pick = this.accessories[slot];
      if (!pick || !isBodyAccessory(pick.id)) continue;
      if (!this.env.accessories) { warnAccessoryOnce(null, pick.id, 'no env.accessories loader'); continue; }
      if (!this.accessoryMissing.has(pick.id) && !this.accessoryFailed.has(pick.id)) worn.push({ id: pick.id, pick });
    }
    return worn;
  }

  /** The framing now: the shape's own, with a head accessory's room when one is drawn, over the neck
   *  accessory when that is drawn too (`avatarView`). */
  private get view(): BodyView {
    const drawn = this.bodyWorn(), has = (pick: AccessoryPick | undefined): boolean => drawn.some((w) => w.pick === pick);
    return avatarView(this.shape.id, has(this.accessories.neck) ? this.accessories : { head: this.accessories.head }, has(this.accessories.head));
  }

  /** The body accessories' outlines on this shape, in their colours for a body of `colour`. */
  private outfitOf(colour: readonly [number, number, number]): AvatarOutfitPart[] {
    const worn = this.bodyWorn();
    if (worn.length === 0) return [];
    if (!outlines) {
      // Painted once they are here (a live face's next frame paints them anyway).
      void loadOutlines().then(() => { this.outfitCache = null; if (!this.disposed && !this.isLive) this.paintRest(); }, () => {});
      return [];
    }
    const { ACCESSORY_SILHOUETTES: paths, ACCESSORY_SILHOUETTE_ROLES: roles } = outlines;
    const tint = this.accessories.tint === true;
    // Only a tinted accessory's colours follow the body's.
    const key = tint ? colour.map((c) => Math.round(c * 4)).join(',') : '';
    if (this.outfitCache?.key === key) return this.outfitCache.parts;
    const body: [number, number, number] = [colour[0], colour[1], colour[2]];
    const parts = worn.flatMap(({ id, pick }) => {
      const colours = accessoryColours(id, pick, body, tint);
      return paths[this.shape.id][id].map((d, i) => ({ d, fill: colours[roles[id][i] ?? 'main'] }));
    });
    this.outfitCache = { key, parts };
    return parts;
  }

  /** The silhouette's framing and the body accessories' outlines, for a body of `colour`. */
  private paintFraming(colour: readonly [number, number, number]): void {
    this.writer.put(this.nodes.silhouette, 'viewBox', silhouetteViewBox(this.view));
    paintOutfit(this.nodes, this.writer, this.outfitOf(colour));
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
    this.sway.reset();
    this.roll.jump();
    this.paintRest();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.isLive = false;
    clearTimeout(this.meshRetry);
    for (const timer of this.accessoryRetry.values()) clearTimeout(timer);
    this.accessoryRetry.clear();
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
    this.paintFraming(colour);
    this.nodes.plane.paintColour(colour);
  }

  private paintRest(): void {
    if (this.disposed) return;
    paintAvatarRest(this.root, this.nodes, this.writer, {
      state: this.roll.state, glyph: this.roll.glyph, colour: this.roll.colour, placement: this.placement,
      accessories: this.accessories, outfit: this.outfitOf(this.roll.colour), view: this.view,
    });
    delete this.root.dataset.rolling;
    // Reduced motion and forced colours draw no GPU frame: the silhouette.
    if (this.flat || this.env.reducedMotion()) { this.showBody('silhouette'); return; }
    this.paintBody(stillMoments(this.roll.orientation, RIDE_AT_REST.ride, 1, 1, null), 0, this.roll.colour, true, NO_SWAY);
  }

  /** The body accessories of a frame, or null while one of them is still loading its first time (its
   *  fetch started). One whose fetch failed is left out, and asked for again once the loader allows. */
  private accessoryFrames(moments: readonly Moment[], colour: readonly [number, number, number], sway: AccessorySwayPose): AccessoryFrame[] | null {
    for (const slot of ['head', 'neck'] as const) {
      const id = this.accessories[slot]?.id;
      if (id && isBodyAccessory(id) && this.accessoryFailed.has(id)) this.waitForAccessory(id);
    }
    const frames: AccessoryFrame[] = [];
    let loading = false;
    const body: [number, number, number] = [colour[0], colour[1], colour[2]];
    for (const { id, pick } of this.bodyWorn()) {
      const mesh = this.env.accessories!.get(id);
      if (!mesh) { loading = true; this.waitForAccessory(id); continue; }
      // The head accessory lags the jiggle in its own frame; the neck's rides the body's stretch.
      const head = mesh.slot === 'head';
      frames.push({
        id, mesh,
        colours: accessoryPartColours(mesh, accessoryColours(id, pick, body, this.accessories.tint === true)),
        poses: moments.map((m) => accessoryPose(mesh, this.shape.id, m.carry, m.height, m.track, head ? m.hat : null)),
        flex: accessoryPartFlex(mesh, sway),
      });
    }
    return loading ? null : frames;
  }

  /** Fetch a body accessory once; after a failure, wait out the loader's backoff and ask again from a
   *  later frame. One the loader lacks is warned about once and left out. */
  private waitForAccessory(id: BodyAccessoryId): void {
    const loader = this.env.accessories;
    if (!loader || this.accessoryWait.has(id) || this.accessoryMissing.has(id)) return;
    this.accessoryWait.add(id);
    const settle = () => {
      this.drawnKey = null;
      this.outfitCache = null;
      if (!this.isLive) this.paintRest();
    };
    loader.load(id).then(() => {
      this.accessoryWait.delete(id);
      this.accessoryFailed.delete(id);
      if (!this.disposed) settle();
    }, (error: unknown) => {
      if (this.disposed) return;
      if (error instanceof AccessoryMeshMissingError) {
        this.accessoryMissing.add(id);
        this.accessoryWait.delete(id);
        warnAccessoryOnce(loader, id, error.message);
        settle();
        return;
      }
      // The body without it meanwhile (not the silhouette), and a later frame asks again.
      const first = !this.accessoryFailed.has(id);
      this.accessoryFailed.add(id);
      this.accessoryRetry.set(id, setTimeout(() => {
        this.accessoryRetry.delete(id);
        this.accessoryWait.delete(id);
        if (!this.disposed && !this.isLive) this.paintRest();
      }, loader.retryIn(id)));
      if (first) settle();
    });
  }

  /** Hand the GPU a body. `force` skips the drift throttle (a rest frame, a new colour or size). */
  private paintBody(moments: Moment[], motion: number, colour: readonly [number, number, number], force: boolean, sway: AccessorySwayPose): void {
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
    const accessories = this.accessoryFrames(moments, colour, sway);
    if (!accessories) {
      // The silhouette (with the accessory's outline) until its mesh is here, as for the body's.
      this.showBody('silhouette');
      return;
    }
    const exposures = moments.map((m) => bodyMatrices(m.world, m.height, m.jitter));
    const frame: BodyFrame = {
      shape: this.shape.id, width, height, colour: [colour[0], colour[1], colour[2]], motion, exposures,
      view: this.view, accessories,
    };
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
  private blurred(headTurn: Mat3, frame: RollFrame): Moment[] {
    if (this.boxPx === 0) this.measure();
    const turn: Turn | null = frame.progress === null ? null : this.roll.rolling;
    const p = frame.progress ?? 0;
    const poseAgo = (ago: number, jitter: readonly [number, number] = [0, 0]): Moment => {
      const q = turn ? turnProgressAt(p, turn.ms, ago) : 0;
      const at = turn ? this.roll.sample(q)! : frame;
      const spun = this.spin.sample(ago);
      const head = mul(headTurn, spun.matrix);
      const lagged = (turn ? this.roll.sample(hatLagProgress(q))!.stretch : 1) * this.roll.hatLagLeft(ago);
      const hat = hatStretch(lagged, spun.stretch);
      return { world: mul(head, at.orientation), carry: mul(head, at.ride.ride), height: at.stretch * spun.stretch, hat, track: at.ride.track, jitter };
    };
    const travel = (ms: number) => edgeTravel(Array.from({ length: TRAVEL_PIECES + 1 }, (_, k) => {
      const m = poseAgo((ms * k) / TRAVEL_PIECES);
      return bodyMatrices(m.world, m.height).matrix;
    }), this.boxPx);
    const { ms, count } = fitShutter(travel, this.shutterMs, this.env.maxExposures);
    return exposureAges(ms, count).map((ago, i) => poseAgo(ago, exposureJitter(i)));
  }

  /**
   * The head accessory's sway one frame on (accessoryMotion.ts): its anchor where `carry` (head · spin ·
   * ride, now) puts its mount on this body, at the roll's place on the tracks. None while no mounted head
   * accessory is drawn (not worn, still loading), under reduced motion, or with a frame that is not a
   * number: the springs start over at rest.
   */
  private stepSway(carry: Mat3, track: AccessoryTrackPhase | null, dt: number): AccessorySwayPose {
    const id = this.accessories.head?.id;
    const mesh = id && isBodyAccessory(id) && this.env.accessories ? this.env.accessories.get(id) : undefined;
    const mount = mesh && this.bodyWorn().some((w) => w.id === id) ? accessoryMountOn(mesh, this.shape.id, track) : null;
    this.swayOn = !!mount && !this.env.reducedMotion();
    if (!mount || !this.swayOn) { this.sway.reset(); return NO_SWAY; }
    return this.sway.step(swayAnchor(carry, mount), swayFrame(carry, mount), dt);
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
      this.sway.reset();
      this.showBody('silhouette');
      this.nodes.plane.place(facePlaneTransform({ rotX: 0, rotY: 0, rotZ: 0 }, FACE_AT_REST, NO_FACE_TURN, this.placement, this.view), frame.faceOpacity);
    } else {
      const headTurn = headMatrix(head.rotX, head.rotY, head.rotZ);
      const headMotion = Math.min(ANGULAR_MOTION_MAX, speed * a * HEAD_GAIN * ANGULAR_MOTION_GAIN);
      const motion = avatarMotion(frame.motion, spin.motion, headMotion);
      // A turn or the spin redraws every frame, blurred; the head's drift alone at 30 fps at most.
      const moving = frame.progress !== null || this.spin.turning;
      const turned = mul(headTurn, spin.matrix);
      const carry = mul(turned, frame.ride.ride);
      // the hat's lagging jiggle: the turn's a little earlier, and what a landed turn left of it
      const left = this.roll.hatLagLeft();
      const lagged = (frame.progress === null ? 1 : this.roll.sample(hatLagProgress(frame.progress))?.stretch ?? 1) * left;
      const moments = moving && this.shutterMs > 0
        ? this.blurred(headTurn, frame)
        : stillMoments(mul(turned, frame.orientation), carry, frame.stretch * spin.stretch, hatStretch(lagged, spin.stretch), frame.ride.track);
      const sway = this.stepSway(carry, frame.ride.track, dt);
      // A swinging accessory redraws the body every frame, as a turn does, until its springs settle
      // (the key holds the bends, so a settled one draws nothing new); so does a hat easing out its lag.
      const swinging = this.swayOn && (this.sway.swing > SWAY_FORCE_RAD || left !== 1);
      this.paintBody(moments, motion, frame.colour, moving || swinging, sway);
      this.nodes.plane.place(facePlaneTransform(face, spin.face, frame.faceTurn, this.placement, this.view), frame.faceOpacity);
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

/** A sway whose springs still swing past this (rad, `AccessorySway.swing`) redraws every frame, not at
 *  the drift's 30 fps: a pompom ~40 box units out moves under 0.1 px of a 200 px box below it. */
export const SWAY_FORCE_RAD = 1e-3;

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
  const view = frame.view ?? NO_VIEW;
  const parts: Array<number | string> = [
    frame.width, frame.height, ...frame.colour.map((c) => Math.round(c * 4)), Math.round(frame.motion * MOTION_KEY_STEPS),
    r(view.zoom), r(view.drop / 50),
  ];
  for (const e of frame.exposures) {
    for (const row of e.matrix) parts.push(r(row[0]), r(row[1]), r(row[2]));
    parts.push(r(e.jitter[0]), r(e.jitter[1]));
  }
  // The accessories: each one's colours, and its matrices and offset (box units: 50 to a matrix
  // entry's unit) as the body's; the sets' blend in steps of 1/256; each part's bend the same way.
  for (const a of frame.accessories ?? []) {
    parts.push(a.id, ...a.colours.flatMap((c) => c.map((v) => Math.round(v * 4))));
    for (const pose of a.poses) {
      for (const row of pose.matrix) parts.push(r(row[0]), r(row[1]), r(row[2]));
      parts.push(...pose.offset.map((v) => r(v / 50)), pose.a, pose.b, Math.round(pose.t * 256));
    }
    for (let i = 0; i < a.mesh.parts.length; i++) {
      const f = a.flex?.[i] ?? NO_FLEX; // none given: not bent
      for (const row of f.matrix) parts.push(r(row[0]), r(row[1]), r(row[2]));
      parts.push(...f.offset.map((v) => r(v / 50)));
    }
  }
  return parts.join(',');
}
