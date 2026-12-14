import { STATE_DWELL_MS } from '../core/faceState.js';
import { SPIN_TURN_MIN_MS } from '../core/motionConstants.js';
import {
  CUBE_SPIN_PERIOD_MS, IDENTITY, NO_FACE_TURN, REST, ROLL_EMOTION_FAST_MS, ROLL_EMOTION_MS, ROLL_STATE_MS,
  drawTurnVariation, faceTurnOf, hopMotion, hopStretch, jiggleStretch, jitterAxis, mul, rollEase, rollMotion,
  rotAxis, snapToRest, sphereDirection, spinMatrix, spinMotion, spinPhase, spinStretch, spinTurnStretch,
  wobbleMatrix, type FaceTurn, type Mat3, type TurnVariation, type Vec3,
} from './cubeGeometry.js';
import { RIDE_AT_REST, accessoryRide, type AccessoryRide } from './accessoryMount.js';
import { hatLagLeft, hatLagProgress } from './accessoryMotion.js';
import { FACE_AT_REST, faceSpinPose, type FaceSpinPose } from './cubeRig.js';
import { mixRgb, pastelOf, type CubeState, type Rgb } from './cubePalette.js';

/*
 * The cube's rolls, ported from the approved prototype's
 * `roll`, `setState`, `showEmotion` and the turn half of its `frame`:
 *
 * - a STATE change rolls the cube 90° (one time in five 180°) about one of its own axes, into the
 *   state's colour;
 * - a GLYPH change rolls it too and swaps the face halfway through the turn (the face dips while
 *   it turns);
 * - a glyph that arrives while a turn is still in its first half (by time, whether or not the turn
 *   carries a face) rides that turn and swaps at the same halfway point, its dip easing in from
 *   where it joined; one that arrives later, or a new state, lands the running turn at once and
 *   starts its own;
 * - leaving `speaking` waits STATE_DWELL_MS first, like the face loop: a voice reply flips
 *   speaking ↔ thinking between sentences, and a return within the dwell rolls nothing. A knock
 *   (`error`) never waits: it rolls once, at once.
 *
 * Motion v2 (from the shapes prototype): every turn is a little different. It lasts
 * its length × 0.85-1.2, it wobbles about a random axis by an angle that is zero at both ends (on the
 * left of the orientation, so the quarter or half turn keeps its exact axis and still lands
 * corner-on), the body jiggles elastically (its height scale, the width answering so the volume
 * holds, 1 at both ends) and the painted face rides 60 % of the wobble. All of it is drawn when the
 * turn starts, from the same random source, after the turn's own three draws (`drawTurnVariation`).
 *
 * Avatar shapes (docs/design.md): the roll takes the shape's rest pose and its turn set.
 * `roll` (the cube, cojín) is all of the above, landing on its own rest pose. `spin` (every other
 * shape): a state change goes once round (±2π, the ease above, at least SPIN_TURN_MIN_MS) about one of
 * the shape's axes jittered (`jitterAxis`), in world space (on the left of the orientation), the body
 * swelling once (`spinTurnStretch`); a glyph change only hops: no turn, a squash (`hopStretch`), a
 * smaller wobble (HOP_WOBBLE_RAD), the face dipping and swapping as in a roll. A spin or a hop draws
 * SPIN_TURN_DRAWS numbers (direction, axis, the jitter's two) before its variation, always, so the C
 * engine keeps the same stream. Both land exactly where they started.
 *
 * Time is the roll's own clock, advanced by the loop's clamped dt, so a hidden tab never jumps.
 * `jump()` is the reduced-motion path (and the path of a face the loop does not drive): the colour
 * and the face swap at once and nothing turns.
 */

/** How a body turns (`AvatarTurns` in mind-faces/avatar has this shape): `roll`, a quarter or half
 *  turn about one of its own axes (on the right of the orientation: base · R), as the cube; `spin`,
 *  once round about one of `axes`, which are WORLD axes (on the left: R · base; the same as the body's
 *  own only at rest, hence jittered from there), a hop when only the face changes. */
export type TurnSet =
  | { readonly kind: 'roll' }
  | { readonly kind: 'spin'; readonly axes: readonly Vec3[] };

export const CUBE_TURNS: TurnSet = { kind: 'roll' };

/** A body colour per state (an avatar's palette, docs/design.md); the cube's pastels by default. */
export type StateColours = Readonly<Record<CubeState, Rgb>>;

/** A running turn's pose at a moment of it (`CubeRoll.sample`). */
export interface TurnPose {
  orientation: Mat3;
  stretch: number;
  /** What the body accessories ride (cube/accessoryMount.ts): the wobble and a spin's turn, and a roll's
   *  place on the body's tracks. */
  ride: AccessoryRide;
}

export interface Turn {
  /** A roll about one of the body's own axes, a spin once round about a world axis, or a hop. */
  kind: 'roll' | 'spin' | 'hop';
  start: number;
  ms: number;
  /** A roll: one of the cube's own axes. A spin: its jittered world axis. A hop: the axis drawn (unused). */
  axis: Vec3;
  /** A roll: ±π/2, or ±π one time in five. A spin: ±2π. A hop: 0. */
  angle: number;
  from: Rgb;
  to: Rgb;
  /** The glyph it swaps in halfway, if any. */
  face: string | null;
  swapped: boolean;
  /** A state roll out of sleeping: its landing is the wake (the wake blink). */
  wakes: boolean;
  /** The progress at which the face joined the turn (0 when it started with one): the dip eases in
   *  from there, so a riding emotion never pops. */
  faceFrom: number;
  /** Its wobble, jiggle and length (motion v2). `ms` is already the varied length. */
  variation: TurnVariation;
}

export interface RollFrame {
  /** The cube's orientation (before the head turns it), the turn's wobble included. */
  orientation: Mat3;
  /** The body's height scale from the turn's jiggle (1 at rest); the width is 1/√ of it. */
  stretch: number;
  /** What the body accessories ride (RIDE_AT_REST at rest). */
  ride: AccessoryRide;
  /** The painted face's share of the wobble (angle 0 at rest). */
  faceTurn: FaceTurn;
  /** How fast the roll moves it now, 0-1 (0 at rest). */
  motion: number;
  /** The cube's colour now. */
  colour: Rgb;
  /** The glyph on the face now. */
  glyph: string;
  /** The face's opacity: it dips while an emotion roll turns (1 - 0.85·sin(πp)). */
  faceOpacity: number;
  /** The roll's progress, or null at rest. */
  progress: number | null;
  /** A roll out of sleeping landed on this frame: the face just woke (it blinks). */
  woke: boolean;
}

const AXES: readonly Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

/** The chance a roll turns the negative way about its axis, and that it is a half turn (π) instead
 *  of a quarter. */
export const ROLL_NEGATIVE_CHANCE = 0.5;
export const ROLL_HALF_CHANCE = 0.2;
/** How far the face fades at the middle of a roll that swaps it: opacity 1 - this·sin(πp). */
export const ROLL_FACE_DIP = 0.85;
/** How far through a turn (0..1) the face is swapped: an emotion that arrives before it rides the turn. */
export const ROLL_FACE_SWAP_AT = 0.5;

/** snapToRest lives in cubeGeometry (snapCornerOn is the cube's); exported here too, as before. */
export { snapToRest };

export class CubeRoll {
  private readonly random: () => number;
  private readonly rest: Mat3;
  private readonly turns: TurnSet;
  private clock = 0;
  private base: Mat3;
  private turn: Turn | null = null;
  private colourNow: Rgb;
  private stateNow: CubeState;
  private glyphNow: string;
  private target: { state: CubeState; glyph: string };
  /** When the target left speaking (the dwell), on the roll's clock. */
  private leaving: number | null = null;
  /** A wake roll landed since the last frame was reported. */
  private wokeNow = false;
  /** The lag the last turn to land left the head accessory (accessoryMotion.ts `hatLagLeft`): its
   *  stretch at the lagged progress it landed at, when (the roll's clock) and its length. */
  private lagLeft: { lagged: number; at: number; ms: number } | null = null;
  private colours: StateColours | null;

  constructor({ state, glyph, random = Math.random, rest = REST, turns = CUBE_TURNS, colours }: {
    state: CubeState; glyph: string; random?: () => number;
    /** The body's rest pose and turn set (an avatar shape's; the cube's by default). */
    rest?: Mat3; turns?: TurnSet;
    /** The state colours (an avatar's palette); the cube's pastels by default. */
    colours?: StateColours | null;
  }) {
    this.colours = colours ?? null;
    this.random = random;
    this.rest = rest;
    this.turns = turns;
    this.base = rest;
    this.stateNow = state;
    this.glyphNow = glyph;
    this.colourNow = this.colourOf(state);
    this.target = { state, glyph };
  }

  /** A state's body colour: the palette's, else the cube's pastel. */
  private colourOf(state: CubeState): Rgb {
    return this.colours?.[state] ?? pastelOf(state);
  }

  /** New state colours: the body takes its state's at once; a running turn heads for it. */
  setColours(colours: StateColours | null): void {
    this.colours = colours;
    if (this.turn) this.turn.to = this.colourOf(this.stateNow);
    else this.colourNow = this.colourOf(this.stateNow);
  }

  get state(): CubeState { return this.stateNow; }
  get glyph(): string { return this.glyphNow; }
  get colour(): Rgb { return this.colourNow; }
  get orientation(): Mat3 { return this.base; }
  get rolling(): Turn | null { return this.turn; }
  get now(): number { return this.clock; }

  /** Where the cube should go; the next `step` rolls there. */
  setTarget(state: CubeState, glyph: string): void {
    this.target = { state, glyph };
  }

  /** Reduced motion, or a face the loop does not drive: land on the target at once. A running
   *  turn lands too (its orientation is corner-on, so the silhouette never changes). */
  jump(): void {
    if (this.turn) this.base = this.landed(this.turn);
    this.turn = null;
    this.lagLeft = null;
    this.leaving = null;
    this.wokeNow = false;
    this.stateNow = this.target.state;
    this.colourNow = this.colourOf(this.target.state);
    this.glyphNow = this.target.glyph;
  }

  /** The glyph the face will show once the running turn lands. */
  private get heading(): string {
    return this.turn?.face != null && !this.turn.swapped ? this.turn.face : this.glyphNow;
  }

  private progressOf(turn: Turn): number {
    return Math.min(1, (this.clock - turn.start) / turn.ms);
  }

  /** The prototype's `roll`. */
  private roll(to: Rgb | null, face: string | null, ms: number, wakes = false): void {
    // An emotion that arrives while a turn is still in its first half rides that turn. "First half"
    // is by time: a colour-only turn never sets `swapped`, so that flag alone would let an emotion
    // ride past the halfway point and swap at once.
    const turn = this.turn;
    if (turn && to === null && face !== null && !turn.swapped && this.progressOf(turn) < ROLL_FACE_SWAP_AT) {
      if (turn.face === null) turn.faceFrom = this.progressOf(turn);
      turn.face = face;
      return;
    }
    // An interrupted turn lands here in one frame: on top of the orientation snap, its jiggle and wobble
    // end at once too.
    if (this.turn) this.land(this.turn);
    const common = { start: this.clock, from: this.colourNow, to: to ?? this.colourNow, face, swapped: false, faceFrom: 0, wakes };
    if (this.turns.kind === 'roll') {
      const quarter = this.random() < ROLL_NEGATIVE_CHANCE ? -1 : 1;
      const axis = AXES[Math.min(2, Math.floor(this.random() * 3))]!;
      const half = this.random() < ROLL_HALF_CHANCE;
      const variation = drawTurnVariation(this.random);
      this.turn = { ...common, kind: 'roll', ms: ms * variation.length, axis, angle: quarter * (half ? Math.PI : Math.PI / 2), variation };
      return;
    }
    // A state change goes once round; a glyph alone hops (the prototype's roll()).
    const kind = to !== null || face === null ? 'spin' : 'hop';
    const direction = this.random() < ROLL_NEGATIVE_CHANCE ? -1 : 1;
    const axes = this.turns.axes;
    const local = axes[Math.min(axes.length - 1, Math.floor(this.random() * axes.length))]!;
    const u = this.random();
    const axis = jitterAxis(local, sphereDirection(u, this.random()));
    const variation = drawTurnVariation(this.random, kind === 'hop');
    const length = ms * variation.length;
    this.turn = {
      ...common, kind, ms: kind === 'spin' ? Math.max(length, SPIN_TURN_MIN_MS) : length, axis,
      angle: kind === 'spin' ? direction * 2 * Math.PI : 0, variation,
    };
  }

  /** Where a turn leaves the body: a roll snapped onto a rest pose, a spin or a hop where it began. */
  private landed(turn: Turn): Mat3 {
    return turn.kind === 'roll' ? snapToRest(this.rest, mul(this.base, rotAxis(turn.axis, turn.angle))) : this.base;
  }

  private land(turn: Turn): void {
    const p = this.progressOf(turn);
    this.lagLeft = { lagged: this.poseAt(turn, hatLagProgress(p)).stretch, at: turn.start + turn.ms * p, ms: turn.ms };
    this.base = this.landed(turn);
    if (turn.face !== null && !turn.swapped) this.glyphNow = turn.face;
    if (turn.wakes) this.wokeNow = true;
    this.colourNow = turn.to;
    this.turn = null;
  }

  /** What a landed turn left of the head accessory's lag `ago` ms before now, as a height scale
   *  (accessoryMotion.ts `hatLagLeft`): 1 once it has eased out, or with no turn landed. */
  hatLagLeft(ago = 0): number {
    const left = this.lagLeft;
    if (!left) return 1;
    const scale = hatLagLeft(left.lagged, this.clock - ago - left.at, left.ms);
    if (scale === 1 && ago === 0) this.lagLeft = null;
    return scale;
  }

  /** The running turn's pose at progress q in [0, 1], as `step` draws it there (a motion blur samples
   *  the moments between two frames); null at rest. */
  sample(q: number): TurnPose | null {
    return this.turn ? this.poseAt(this.turn, q) : null;
  }

  private poseAt(turn: Turn, p: number): TurnPose {
    // The wobble on the left (world space); a roll on the right (the body's own axis), a spin on the
    // left of the orientation (a world axis), a hop not at all.
    const wobble = wobbleMatrix(turn.variation, p);
    const turned = turn.kind === 'roll' ? mul(this.base, rotAxis(turn.axis, turn.angle * rollEase(p)))
      : turn.kind === 'spin' ? mul(rotAxis(turn.axis, turn.angle * rollEase(p)), this.base) : this.base;
    return {
      orientation: mul(wobble, turned),
      stretch: jiggleStretch(turn.variation, p) * (turn.kind === 'spin' ? spinTurnStretch(p) : turn.kind === 'hop' ? hopStretch(p) : 1),
      ride: accessoryRide(turn, this.base, this.rest, p),
    };
  }

  /** Advance by `dt` ms: start the rolls the target asks for, then move the running one. */
  step(dt: number): RollFrame {
    this.clock += Math.max(0, dt);
    const { state, glyph } = this.target;
    if (state !== this.stateNow) {
      if (this.stateNow === 'speaking' && state !== 'speaking') this.leaving ??= this.clock;
      if (this.stateNow !== 'speaking' || state === 'error' || this.clock - this.leaving! >= STATE_DWELL_MS) {
        this.leaving = null;
        // Waking into a knock does not blink: a knocked face draws no blinks, and none is owed later.
        const wakes = this.stateNow === 'sleeping' && state !== 'sleeping' && state !== 'error';
        this.stateNow = state;
        this.roll(this.colourOf(state), glyph !== this.heading ? glyph : null, ROLL_STATE_MS, wakes);
      }
    } else {
      this.leaving = null;
    }
    if (glyph !== this.heading) {
      this.roll(null, glyph, this.stateNow === 'speaking' ? ROLL_EMOTION_FAST_MS : ROLL_EMOTION_MS);
    }

    let orientation = this.base;
    let stretch = 1;
    let ride = RIDE_AT_REST;
    let faceTurn = NO_FACE_TURN;
    let motion = 0;
    let colour = this.colourNow;
    let faceOpacity = 1;
    let progress: number | null = null;
    const turn = this.turn;
    if (turn) {
      const p = this.progressOf(turn);
      progress = p;
      ({ orientation, stretch, ride } = this.poseAt(turn, p));
      faceTurn = faceTurnOf(turn.variation, p);
      motion = turn.kind === 'hop' ? hopMotion(p) : rollMotion(p, turn.angle, turn.ms);
      colour = mixRgb(turn.from, turn.to, rollEase(p));
      if (turn.face !== null && !turn.swapped && p >= ROLL_FACE_SWAP_AT) { this.glyphNow = turn.face; turn.swapped = true; }
      if (turn.face !== null) faceOpacity = 1 - ROLL_FACE_DIP * Math.sin(p * Math.PI) * dipWeight(p, turn.faceFrom);
      if (p >= 1) {
        this.land(turn);
        orientation = this.base;
        stretch = 1;
        ride = RIDE_AT_REST;
        faceTurn = NO_FACE_TURN;
        colour = this.colourNow;
        faceOpacity = 1;
        progress = null;
      }
    }
    const woke = this.wokeNow;
    this.wokeNow = false;
    return { orientation, stretch, ride, faceTurn, motion, colour, glyph: this.glyphNow, faceOpacity, progress, woke };
  }
}

/** How much of the dip applies at progress p for a face that joined at `from` (< 0.5): 0 where it
 *  joined, rising linearly to the whole dip at the halfway swap, whole thereafter. */
export function dipWeight(p: number, from: number): number {
  if (from <= 0 || p >= ROLL_FACE_SWAP_AT) return 1;
  return Math.max(0, Math.min(1, (p - from) / (ROLL_FACE_SWAP_AT - from)));
}

/** The thinking spin's pose at a moment (`CubeSpin.sample`). */
export interface SpinPose {
  /** The turn, applied on the left of the roll's orientation (world space); the identity at rest. */
  matrix: Mat3;
  /** The body's height scale from the spin (1 at rest). */
  stretch: number;
}

/** The thinking spin at one frame. */
export interface SpinFrame extends SpinPose {
  /** The face's drop and wobble (cubeRig faceSpinPose); at rest, FACE_AT_REST. */
  face: FaceSpinPose;
  /** Its motion for the light, shade and blur (0 at rest). */
  motion: number;
}

const SPIN_POSE_AT_REST: SpinPose = { matrix: IDENTITY, stretch: 1 };
const SPIN_AT_REST: SpinFrame = { ...SPIN_POSE_AT_REST, face: FACE_AT_REST, motion: 0 };

/**
 * The thinking spin (the loader's, `setSpin`): one turn every 5 s about a drifting world axis, the
 * body stretching twice a turn, the face dropping and wobbling with the turn (cubeRig faceSpinPose).
 * Motion v2: turned off, it finishes the turn it is in and stops there, exactly corner-on (the
 * identity), instead of easing back part way. Turned on again before it stops, it simply goes on.
 * Its clock is ms of spin since it started from rest; it is 0 at rest.
 */
export class CubeSpin {
  private on = false;
  private clock = 0;

  /** Whether the spin is asked for. */
  get asked(): boolean { return this.on; }
  /** ms of spin since it started (0 at rest): it runs on while the last turn finishes. */
  get time(): number { return this.clock; }
  /** Whether the body is turning (asked for, or finishing its turn). */
  get turning(): boolean { return this.on || this.clock > 0; }

  set(on: boolean): void {
    this.on = on;
    // Off exactly at a whole turn (or never started): it is already at rest.
    if (!on && spinPhase(this.clock) === 0) this.clock = 0;
  }

  /** Back to rest at once (the loop stopped driving the face). */
  reset(): void { this.clock = 0; }

  /** The body's pose `ago` ms before the last step, as `step` drew it then (the rest pose before the
   *  spin began): the moments a motion blur averages. */
  sample(ago: number): SpinPose {
    const t = Math.max(0, this.clock - Math.max(0, ago));
    return t === 0 ? SPIN_POSE_AT_REST : { matrix: spinMatrix(t), stretch: spinStretch(t) };
  }

  step(dt: number): SpinFrame {
    if (!this.turning) return SPIN_AT_REST;
    const next = this.clock + Math.max(0, dt);
    // Off, the turn in progress completes: stop on the frame that reaches the whole turn.
    if (!this.on && Math.floor(next / CUBE_SPIN_PERIOD_MS) > Math.floor(this.clock / CUBE_SPIN_PERIOD_MS)) {
      this.clock = 0;
      return SPIN_AT_REST;
    }
    this.clock = next;
    return {
      matrix: spinMatrix(next), stretch: spinStretch(next), face: faceSpinPose(spinPhase(next)), motion: spinMotion(),
    };
  }
}
