import { AVATAR_SHAPES, type AvatarShapeId } from '../src/core/avatarShapes.js';
import { seededRandom } from '../src/core/random.js';
import { avatarShape } from '../src/avatar/shapes.js';
import { drawTurnVariation, hopStretch, jiggleStretch, mul, spinTurnStretch, type Vec3 } from '../src/cube/cubeGeometry.js';
import type { Mat3 } from '../src/cube/cubeMatrix.js';
import { accessoryMatrices, accessoryRide, blendAccessoryMounts, trackSamples } from '../src/cube/accessoryMount.js';
import { bytesFromBase64 } from '../src/avatar/meshCodec.js';
import { mountOfInts, type AccessoryBakeData } from '../src/avatar/accessoryCodec.js';
import { ACCESSORY as COPA } from '../src/avatar/accessories/copa.js';
import { ACCESSORY as CORONA } from '../src/avatar/accessories/corona.js';
import { ACCESSORY as LAZO } from '../src/avatar/accessories/lazo.js';
import { ACCESSORY as GORRO } from '../src/avatar/accessories/gorro.js';
import { ACCESSORY as BROTE } from '../src/avatar/accessories/brote.js';
import { AccessorySway, hatLagLeft, hatLagProgress, hatStretch, partFlex, swayAnchor, swayFrame } from '../src/cube/accessoryMotion.js';
import { headMatrix } from '../src/cube/cubeGeometry.js';
import type { CubeState } from '../src/cube/cubePalette.js';
import { CubeRoll, CubeSpin } from '../src/cube/cubeRoll.js';
import { DEFAULT_EXPRESSIONS } from '../src/catalogue/expressions.js';
import {
  FACE_ACCESSORIES, FaceAccessoryMotion, cordPoints, faceAccessoryParts, faceTraits, lensCentres, type FaceAccessoryPose,
  type FaceTraits,
} from '../src/cube/accessoryFace.js';

/*
 * The motion parity table: the cube's body, frame by frame, through a seeded script of state changes,
 * emotions and the thinking spin, as the library computes it (`CubeRoll` and `CubeSpin`, what
 * `AvatarView.draw` composes). The C engine replays the same script from the same seed in its host tests
 * (`c/host/tests.c`, test_parity) and must agree with every row: the turns draw the same numbers in the
 * same order from the same mulberry32 stream on both sides.
 *
 * The file is `c/host/motion_parity.txt` (`c/host/sync_faces.sh` writes it with the header; `--check`
 * compares). Lines:
 *   `seed <n>`, `dt <ms>`, `frames <n>`, `start <state> <glyph>`
 *   `event <frame> target <state> <glyph>`     (before that frame's step)
 *   `event <frame> spin <on|off>`
 *   `<frame> <glyph> <o00> … <o22> <stretch> <tx> <ty> <tz> <drop> <rotY> <rotZ> <motion> <opacity>`
 * o is the body's orientation before the head (the spin on the left of the roll, the wobble in it),
 * stretch the height scale (the jiggle × the spin's), t the face's turn as axis × angle (rad), drop,
 * rotY and rotZ the spin's face pose, motion the larger of the roll's and the spin's, opacity the face's.
 *
 * Then the avatar shapes (docs/design.md): after the cube's run, one shorter run per shape in
 * PARITY_SHAPES, each opened by `shape <id> <index>` and laid out as the cube's (its own seed, dt, frames,
 * start, events and rows). The roll takes the shape's rest pose and turn set (`CubeRoll`'s `rest` and
 * `turns`): cojín rolls about its own axes from its own rest pose; the others go once round on a state
 * change and hop on a face change, drawing their turn's numbers in the same order as the C engine.
 *
 * Then the face accessories (cube/accessoryFace.ts), after a line `accessories`, all free of random numbers:
 *   `traits <glyph> <dy> <s> <rot> <dx> <tl> <tr> <bridge> <curl> <lift> <wide>`: faceTraits of every default
 *     expression and of a few made-up glyphs;
 *   `acc <frame> <dt> <glyph> <faceRotY> <mouth> <dy> <s> <rot> <dx> <tl> <tr> <bridge> <mdy> <angle> <wide> <sway>`:
 *     the springs through a scripted face (its inputs on the row, its pose after the step);
 *   `pose <the eleven of acc> <lx> <rx> <ey>`, then `part <id> <index> <a> <b> <c> <d> <e> <f>`: each
 *     accessory's parts at that pose and look, and
 *   `cord <x0> <y0> … <bx> <by>`: the monocle cord's dots and bead at a swing.
 *
 * Then the body accessories' mounts (cube/accessoryMount.ts), after a line `mounts`, free of random
 * numbers: scripted turns (the turn's nine draws written out, not drawn), each frame's ride and where an
 * accessory is placed with it:
 *   `path <shape> <index> <spin 0|1> <ms> <dt> <frames> <ax> <ay> <az> <angle> <u0> … <u8> <base 9>`: a turn
 *     of the shape from `base` (axis, angle, length and its variation's draws), with the thinking spin on
 *     from its first frame or not; progress at frame f is (f + 1) dt / ms;
 *   `ride <frame> <f 9> <stretch> <track> <at>`: the frame the accessories ride (the spin · the ride: what
 *     goes between the head and the mount), the body's height scale, the track (-1 none) and the phase;
 *   `place <frame> <id> <a 9> <b 9> <t> <m 9> <n 9> <o 3>`: an accessory placed on that frame: its mount
 *     blended from two baked mounts (their integers; the same at rest), its matrix, its normals' and its
 *     offset (accessoryMatrices).
 *
 * Then the body accessories' secondary motion (cube/accessoryMotion.ts), after a line `motion`, free of
 * random numbers: scripted turns as the mounts' (their draws written out) under a scripted head, a head
 * accessory worn, and some frames at rest after the turn lands, the springs ringing out:
 *   `swaypath <shape> <index> <id> <spin 0|1> <ms> <dt> <frames> <rest> <ax> <ay> <az> <angle> <u0> … <u8> <base 9>`:
 *     the turn (frames of it, then `rest` frames after it has landed);
 *   `sway <frame> <rotX> <rotY> <rotZ> <a 9> <b 9> <t> <hat> <x> <z>`: the drawn head that frame (deg), the
 *     hat's mount (as `place`), its own lagging stretch (hatStretch of the turn's 0.07 earlier and the
 *     spin's) and the sway after the step (AccessorySway, its anchor under head · spin · ride);
 *   `lag <frame> <m 9> <n 9> <o 3>`: the hat placed with its own stretch (accessoryMatrices' `own`), on the
 *     frame spin · ride and the body's height scale;
 *   `bend <frame> <part> <a 9> <b 3>`: each of its parts' bend at that sway (partFlex).
 */

export const PARITY_SEED = 20261210;
export const PARITY_DT = 16;
export const PARITY_FRAMES = 2100;

type ParityEvent =
  | { frame: number; kind: 'target'; state: CubeState; glyph: string }
  | { frame: number; kind: 'spin'; on: boolean };

export const PARITY_EVENTS: readonly ParityEvent[] = [
  { frame: 3, kind: 'target', state: 'listening', glyph: '•ᴗ•' },     // a state roll
  { frame: 90, kind: 'target', state: 'listening', glyph: 'ᵔᗜᵔ' },    // an emotion roll
  { frame: 98, kind: 'target', state: 'listening', glyph: '°ᴗ°' },    // rides it (first half)
  { frame: 170, kind: 'spin', on: true },                                // the thinking spin
  { frame: 190, kind: 'target', state: 'thinking', glyph: '°ᴗ°' },     // a roll under the spin
  { frame: 260, kind: 'spin', on: false },                               // it finishes its turn…
  { frame: 280, kind: 'spin', on: true },                                // …on again: it goes on
  { frame: 300, kind: 'spin', on: false },                               // off: it stops at 5 s
  { frame: 320, kind: 'target', state: 'speaking', glyph: '°ᴗ°' },
  { frame: 400, kind: 'target', state: 'sleeping', glyph: '-.-' },     // leaving speaking: the dwell
  { frame: 490, kind: 'target', state: 'idle', glyph: '•ᴗ•' },         // lands the sleep roll, wakes
  { frame: 560, kind: 'target', state: 'error', glyph: 'x_x' },
  { frame: 600, kind: 'spin', on: true },                                // a continuous spin of ~18.6 s: past
  { frame: 1765, kind: 'spin', on: false },                              // the drift clocks' wraps (11.9 s, 17 s) and
                                                                          // a whole turn's wrap; off, it finishes the turn
];

/** The shapes replayed after the cube: cojín (a roll from its own rest pose), bola (one spin axis),
 *  nube (three, one of them oblique) and tetra konpeito (a rest pose upside down, two axes). */
export const PARITY_SHAPES: readonly AvatarShapeId[] = ['cojin', 'bola', 'nube', 'tetrakonpeito'];
export const PARITY_SHAPE_FRAMES = 520;

export const PARITY_SHAPE_EVENTS: readonly ParityEvent[] = [
  { frame: 3, kind: 'target', state: 'listening', glyph: '•ᴗ•' },     // a state change: once round
  { frame: 100, kind: 'target', state: 'listening', glyph: 'ᵔᗜᵔ' },   // a face change: a hop
  { frame: 106, kind: 'target', state: 'listening', glyph: '°ᴗ°' },   // rides the hop (first half)
  { frame: 160, kind: 'target', state: 'thinking', glyph: 'ᵔᗜᵔ' },   // state and face: once round, swapped halfway
  { frame: 175, kind: 'spin', on: true },                               // the thinking spin over the turn
  { frame: 250, kind: 'spin', on: false },
  { frame: 300, kind: 'target', state: 'speaking', glyph: 'ᵔᗜᵔ' },
  { frame: 330, kind: 'target', state: 'speaking', glyph: '•ᴗ•' },    // a quick hop while speaking
  { frame: 345, kind: 'target', state: 'thinking', glyph: '•ᴗ•' },    // leaving speaking: the dwell
  { frame: 420, kind: 'target', state: 'error', glyph: 'x_x' },       // a knock interrupts the running turn
  { frame: 440, kind: 'target', state: 'idle', glyph: '•ᴗ•' },
];

const f6 = (v: number): string => v.toFixed(6);

function renderRun(lines: string[], seed: number, frames: number, events: readonly ParityEvent[], shape: AvatarShapeId | null): void {
  const body = shape === null ? null : avatarShape(shape);
  const roll = new CubeRoll({
    state: 'idle', glyph: '•ᴗ•', random: seededRandom(seed), ...(body ? { rest: body.rest, turns: body.turns } : {}),
  });
  const spin = new CubeSpin();
  lines.push(`seed ${seed}`, `dt ${PARITY_DT}`, `frames ${frames}`, 'start idle •ᴗ•');
  for (const e of events) {
    lines.push(e.kind === 'target' ? `event ${e.frame} target ${e.state} ${e.glyph}` : `event ${e.frame} spin ${e.on ? 'on' : 'off'}`);
  }
  for (let f = 0; f < frames; f++) {
    for (const e of events) {
      if (e.frame !== f) continue;
      if (e.kind === 'target') roll.setTarget(e.state, e.glyph); else spin.set(e.on);
    }
    const r = roll.step(PARITY_DT);
    const s = spin.step(PARITY_DT);
    const o = mul(s.matrix, r.orientation);
    const t = r.faceTurn;
    lines.push([
      f, r.glyph, ...o.flat().map(f6), f6(r.stretch * s.stretch), ...t.axis.map((a) => f6(a * t.angle)),
      f6(s.face.drop), f6(s.face.rotY), f6(s.face.rotZ), f6(Math.max(r.motion, s.motion)), f6(r.faceOpacity),
    ].join(' '));
  }
}

export function renderMotionParity(): string {
  const lines = [
    '# The cube\'s body frame by frame (ts/c/parity.ts): the C engine replays it (c/host/tests.c, test_parity).',
    '# Generated by c/host/sync_faces.sh from the TypeScript library: do not edit.',
  ];
  renderRun(lines, PARITY_SEED, PARITY_FRAMES, PARITY_EVENTS, null);
  PARITY_SHAPES.forEach((id, i) => {
    lines.push(`shape ${id} ${AVATAR_SHAPES.indexOf(id)}`);
    renderRun(lines, PARITY_SEED + 1 + i, PARITY_SHAPE_FRAMES, PARITY_SHAPE_EVENTS, id);
  });
  renderAccessories(lines);
  renderMounts(lines);
  renderSecondaryMotion(lines);
  return `${lines.join('\n')}\n`;
}

// ── The face accessories ──────────────────────────────────────────────────────────────────────

/** Glyphs past the defaults that test a rule the defaults do not: accents, whole-eye brows, no parts. */
export const PARITY_TRAIT_EXTRAS: readonly string[] = ['ò_ó', 'ᗒ_ᗕ', '◣_◢', '>_<', 'O_o', 'hola', '•\u0300ᴗ•\u0301'];

export const PARITY_ACC_FRAMES = 420;
/** The scripted face: a glyph per stretch of frames. */
const ACC_GLYPHS: ReadonlyArray<readonly [from: number, glyph: string]> = [
  [0, '•ᴗ•'], [40, 'ᵔᗜᵔ'], [90, 'x_x'], [150, '•\u0300︵•\u0301'], [210, '-o-'], [260, 'O_O'], [320, 'ಠ_ಠ'], [370, '•ᴗ•'],
];
/** The face's turn (drawn deg) and the mouth (MF's scaleY) at a frame: slow sways, a quick look aside, talking. */
function accInputs(f: number): { rotY: number; mouth: number; dt: number } {
  const rotY = Math.round((9 * Math.sin(f * 0.05) + (f >= 120 && f < 135 ? (f - 120) * 1.6 : f >= 135 && f < 180 ? 24 : 0)) * 1e4) / 1e4;
  const mouth = f >= 200 && f < 300 ? Math.round((1 + 0.45 * Math.sin(f * 0.6)) * 1e4) / 1e4 : 1;
  return { rotY, mouth, dt: f === 250 ? 80 : 16 };
}

const traitNumbers = (t: FaceTraits): number[] => [
  t.glasses.dy, t.glasses.s, t.glasses.rot, t.glasses.dx, t.glasses.tl, t.glasses.tr, t.glasses.bridge,
  t.moustache.curl, t.moustache.lift, t.moustache.wide,
];
const poseNumbers = (p: FaceAccessoryPose): number[] => [
  p.glasses.dy, p.glasses.s, p.glasses.rot, p.glasses.dx, p.glasses.tl, p.glasses.tr, p.glasses.bridge,
  p.moustache.dy, p.moustache.angle, p.moustache.wide, p.sway,
];

/** The fixed pose and look the parts are compared at. */
export const PARITY_PART_POSE: FaceAccessoryPose = {
  glasses: { dy: 1.5, s: 1.04, rot: 0.12, dx: -0.8, tl: 0.1, tr: -0.07, bridge: 0.6 },
  moustache: { dy: -0.7, angle: 0.15, wide: 0.93 }, sway: 0.55,
};
export const PARITY_PART_LOOK = { lx: 3.2, rx: -1.4, ey: 2.1 } as const;

function renderAccessories(lines: string[]): void {
  lines.push('accessories');
  for (const glyph of [...DEFAULT_EXPRESSIONS.map((e) => e.glyph), ...PARITY_TRAIT_EXTRAS]) {
    lines.push(['traits', glyph, ...traitNumbers(faceTraits(glyph)).map(f6)].join(' '));
  }
  const motion = new FaceAccessoryMotion();
  for (let f = 0; f < PARITY_ACC_FRAMES; f++) {
    const glyph = [...ACC_GLYPHS].reverse().find(([from]) => f >= from)![1];
    const { rotY, mouth, dt } = accInputs(f);
    const pose = motion.step(faceTraits(glyph), dt, rotY, mouth);
    lines.push(['acc', f, dt, glyph, rotY, mouth, ...poseNumbers(pose).map(f6)].join(' '));
  }
  const look = PARITY_PART_LOOK;
  lines.push(['pose', ...poseNumbers(PARITY_PART_POSE), look.lx, look.rx, look.ey].join(' '));
  for (const id of FACE_ACCESSORIES) {
    faceAccessoryParts(id, PARITY_PART_POSE, PARITY_PART_LOOK).forEach((part, i) => {
      lines.push(['part', id, i, ...part.matrix.map(f6)].join(' '));
    });
  }
  const { dots, bead } = cordPoints(lensCentres(PARITY_PART_LOOK).R, PARITY_PART_POSE.sway);
  lines.push(['cord', ...[...dots, bead].flat().map(f6)].join(' '));
}

// ── The body accessories' mounts ──────────────────────────────────────────────────────────────

/** A scripted turn: a shape, the turn (no random numbers: its variation's draws are written out),
 *  where it starts from and whether the thinking spin runs through it. */
interface MountPath {
  readonly shape: AvatarShapeId;
  readonly axis: Vec3;
  readonly angle: number;
  readonly ms: number;
  readonly u: readonly number[];
  readonly spin: boolean;
  /** The base as the rest pose times this (a symmetry of the body: a landed roll's). */
  readonly turned: Mat3;
}

const I3: Mat3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const norm3 = (v: Vec3): Vec3 => { const n = Math.hypot(v[0], v[1], v[2]); return [v[0] / n, v[1] / n, v[2] / n]; };

/** A cubo roll a half turn from a landed quarter (turned a quarter about z), about the axis that is its
 *  rest x (track 0: its samples differ, so the blend is between two different mounts), a spin shape's
 *  turn once round, a hop, and a cushion roll (track 2) under the thinking spin. */
export const PARITY_MOUNT_PATHS: readonly MountPath[] = [
  { shape: 'cubo', axis: [0, 1, 0], angle: -Math.PI, ms: 900, u: [0.31, 0.72, 0.4, 0.15, 0.88, 0.6, 0.27, 0.53, 0.66], spin: false, turned: [[0, -1, 0], [1, 0, 0], [0, 0, 1]] },
  { shape: 'bola', axis: norm3([0.2, 0.95, -0.25]), angle: 2 * Math.PI, ms: 1300, u: [0.8, 0.1, 0.45, 0.62, 0.3, 0.2, 0.9, 0.41, 0.35], spin: false, turned: I3 },
  { shape: 'gota', axis: [0, 1, 0], angle: 0, ms: 520, u: [0.12, 0.55, 0.7, 0.33, 0.81, 0.05, 0.47, 0.6, 0.5], spin: false, turned: I3 },
  { shape: 'cojin', axis: [0, 0, 1], angle: Math.PI / 2, ms: 700, u: [0.5, 0.95, 0.21, 0.74, 0.18, 0.66, 0.1, 0.38, 0.72], spin: true, turned: I3 },
];
export const PARITY_MOUNT_DT = 16;
/** Which accessories are placed on a path's frames, every PARITY_PLACE_EVERY frames: a hat, the crown,
 *  the bow (each mounted), and none built in place (the scarf blends its vertex sets, no mount). */
const PLACED: ReadonlyArray<readonly [string, AccessoryBakeData]> = [['copa', COPA], ['corona', CORONA], ['lazo', LAZO]];
export const PARITY_PLACE_EVERY = 5;

function mountInts16(data: AccessoryBakeData, which: 'mounts' | 'cubo' | 'cojin'): number[] {
  if (data.placement !== 'mount') throw new Error('a mounted accessory');
  const bytes = bytesFromBase64(which === 'mounts' ? data.mounts : data.tracks[which]);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), out: number[] = [];
  for (let i = 0; i < bytes.length / 2; i++) out.push(view.getInt16(i * 2, true));
  return out;
}

function renderMounts(lines: string[]): void {
  lines.push('mounts');
  for (const path of PARITY_MOUNT_PATHS) {
    const body = avatarShape(path.shape), index = AVATAR_SHAPES.indexOf(path.shape);
    const base = mul(body.rest, path.turned);
    const kind = body.turns.kind === 'roll' ? 'roll' as const : path.angle === 0 ? 'hop' as const : 'spin' as const;
    let draw = 0;
    const variation = drawTurnVariation(() => path.u[draw++]!, kind === 'hop');
    const turn = { kind, axis: path.axis, angle: path.angle, variation };
    const frames = Math.ceil(path.ms / PARITY_MOUNT_DT) - 1;
    lines.push(['path', path.shape, index, path.spin ? 1 : 0, path.ms, PARITY_MOUNT_DT, frames, ...path.axis.map(f6), f6(path.angle),
      ...path.u, ...base.flat().map(f6)].join(' '));
    const spin = new CubeSpin();
    if (path.spin) spin.set(true);
    for (let f = 0; f < frames; f++) {
      const p = Math.min(1, ((f + 1) * PARITY_MOUNT_DT) / path.ms);
      const s = spin.step(PARITY_MOUNT_DT);
      const { ride, track } = accessoryRide(turn, base, body.rest, p);
      const frame = mul(s.matrix, ride);
      const turnStretch = jiggleStretch(variation, p) * (kind === 'spin' ? spinTurnStretch(p) : kind === 'hop' ? hopStretch(p) : 1);
      const height = turnStretch * s.stretch;
      lines.push(['ride', f, ...frame.flat().map(f6), f6(height), track ? track.axis : -1, f6(track ? track.at : 0)].join(' '));
      if (f % PARITY_PLACE_EVERY !== 0) continue;
      for (const [id, data] of PLACED) {
        const rest = mountInts16(data, 'mounts').slice(index * 9, index * 9 + 9);
        let a = rest, b = rest, t = 0;
        if (track && (path.shape === 'cubo' || path.shape === 'cojin')) {
          const all = mountInts16(data, path.shape), at = trackSamples(track);
          a = all.slice(at.a * 9, at.a * 9 + 9); b = all.slice(at.b * 9, at.b * 9 + 9); t = at.t;
        }
        const mount = blendAccessoryMounts(mountOfInts(a), mountOfInts(b), t);
        const placed = accessoryMatrices(frame, height, mount);
        lines.push(['place', f, id, ...a, ...b, f6(t), ...placed.matrix.flat().map(f6), ...placed.normal.flat().map(f6),
          ...placed.offset.map(f6)].join(' '));
      }
    }
  }
}

// ── The body accessories' secondary motion ────────────────────────────────────────────────────

/** A head path: a scripted turn as PARITY_MOUNT_PATHS', a head accessory, and frames at rest after it,
 *  each frame `dts` ms after the last, in turn (PARITY_MOTION_DT each when none is given). */
interface MotionPath extends MountPath {
  readonly id: 'gorro' | 'lazo' | 'brote';
  readonly rest: number;
  readonly dts?: readonly number[];
}

const MOTION_DATA: Readonly<Record<MotionPath['id'], AccessoryBakeData>> = { gorro: GORRO, lazo: LAZO, brote: BROTE };

/** A bola spin in a beanie (the pompom bends twice), a cubo roll in the bow (its track moves the anchor
 *  over the body), a gota hop under the thinking spin in the sprout, and a nube spin in a beanie under
 *  the thinking spin on uneven frames: dropped ones, short ones, and frames of no time. */
export const PARITY_MOTION_PATHS: readonly MotionPath[] = [
  { shape: 'bola', id: 'gorro', axis: norm3([0.15, 0.97, -0.2]), angle: -2 * Math.PI, ms: 1500, u: [0.7, 0.2, 0.5, 0.4, 0.75, 0.3, 0.8, 0.45, 0.5], spin: false, turned: I3, rest: 60 },
  { shape: 'cubo', id: 'lazo', axis: [0, 0, 1], angle: Math.PI / 2, ms: 1100, u: [0.4, 0.8, 0.6, 0.2, 0.35, 0.7, 0.15, 0.6, 0.4], spin: false, turned: I3, rest: 40 },
  { shape: 'gota', id: 'brote', axis: [0, 1, 0], angle: 0, ms: 650, u: [0.2, 0.3, 0.9, 0.55, 0.65, 0.4, 0.6, 0.3, 0.7], spin: true, turned: I3, rest: 40 },
  { shape: 'nube', id: 'gorro', axis: norm3([0.3, 0.9, 0.1]), angle: 2 * Math.PI, ms: 1550, u: [0.3, 0.6, 0.25, 0.8, 0.5, 0.65, 0.2, 0.7, 0.35], spin: true, turned: I3, rest: 50,
    dts: [16, 33, 16, 0, 25, 50, 12, 16, 66, 8, 17, 4] },
];
export const PARITY_MOTION_DT = 16;
/** Every this many frames the hat is placed with its stretch and its parts' bends written. */
export const PARITY_BEND_EVERY = 4;

/** The drawn head of the motion paths at frame f (deg): slow sways, so its acceleration moves the hat too. */
export function parityHead(f: number): [number, number, number] {
  return [6 * Math.sin(f * 0.11), 14 * Math.sin(f * 0.07) + 5 * Math.sin(f * 0.23), 3 * Math.sin(f * 0.05)];
}

function renderSecondaryMotion(lines: string[]): void {
  lines.push('motion');
  for (const path of PARITY_MOTION_PATHS) {
    const body = avatarShape(path.shape), index = AVATAR_SHAPES.indexOf(path.shape), data = MOTION_DATA[path.id];
    const base = mul(body.rest, path.turned);
    const kind = body.turns.kind === 'roll' ? 'roll' as const : path.angle === 0 ? 'hop' as const : 'spin' as const;
    let draw = 0;
    const variation = drawTurnVariation(() => path.u[draw++]!, kind === 'hop');
    const turn = { kind, axis: path.axis, angle: path.angle, variation };
    const dts = path.dts ?? [PARITY_MOTION_DT];
    const dtAt = (f: number) => dts[f % dts.length]!;
    // The turn's frames: those before its clock reaches its length (the engine lands it on that frame).
    let frames = 0;
    for (let clock = dtAt(0); clock < path.ms; clock += dtAt(++frames));
    const turnStretch = (q: number) => jiggleStretch(variation, q) * (kind === 'spin' ? spinTurnStretch(q) : kind === 'hop' ? hopStretch(q) : 1);
    lines.push(['swaypath', path.shape, index, path.id, path.spin ? 1 : 0, path.ms, frames, path.rest,
      ...path.axis.map(f6), f6(path.angle), ...path.u, ...base.flat().map(f6)].join(' '));
    const spin = new CubeSpin();
    if (path.spin) spin.set(true);
    const sway = new AccessorySway();
    let clock = 0;
    for (let f = 0; f < frames + path.rest; f++) {
      const dt = dtAt(f);
      clock += dt;
      const p = clock / path.ms;
      const s = spin.step(dt);
      // Through the turn its ride and stretch; landed (a roll on a rest pose of its body), at rest, the
      // hat's lag easing out from where the turn left it (it landed at progress 1, at clock path.ms).
      const turning = f < frames;
      const { ride, track } = turning ? accessoryRide(turn, base, body.rest, p) : { ride: I3, track: null };
      const frame = mul(s.matrix, ride);
      const height = (turning ? turnStretch(p) : 1) * s.stretch;
      const lagged = turning ? turnStretch(hatLagProgress(p)) : hatLagLeft(turnStretch(hatLagProgress(1)), clock - path.ms, path.ms);
      const hat = hatStretch(lagged, s.stretch);
      const rest = mountInts16(data, 'mounts').slice(index * 9, index * 9 + 9);
      let a = rest, b = rest, t = 0;
      if (track && (path.shape === 'cubo' || path.shape === 'cojin')) {
        const all = mountInts16(data, path.shape), at = trackSamples(track);
        a = all.slice(at.a * 9, at.a * 9 + 9); b = all.slice(at.b * 9, at.b * 9 + 9); t = at.t;
      }
      const mount = blendAccessoryMounts(mountOfInts(a), mountOfInts(b), t);
      const head = parityHead(f);
      const carry = mul(headMatrix(head[0], head[1], head[2]), frame);
      const now = sway.step(swayAnchor(carry, mount), swayFrame(carry, mount), dt);
      lines.push(['sway', f, dt, ...head.map(f6), ...a, ...b, f6(t), f6(hat), f6(now.x), f6(now.z)].join(' '));
      if (f % PARITY_BEND_EVERY !== 0) continue;
      const placed = accessoryMatrices(frame, height, mount, hat);
      lines.push(['lag', f, ...placed.matrix.flat().map(f6), ...placed.normal.flat().map(f6), ...placed.offset.map(f6)].join(' '));
      data.parts.forEach((part, k) => {
        const bent = partFlex(now, part);
        lines.push(['bend', f, k, ...bent.matrix.flat().map(f6), ...bent.offset.map(f6)].join(' '));
      });
    }
  }
}
