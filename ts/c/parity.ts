import { AVATAR_SHAPES, type AvatarShapeId } from '../src/core/avatarShapes.js';
import { seededRandom } from '../src/core/random.js';
import { avatarShape } from '../src/avatar/shapes.js';
import { mul } from '../src/cube/cubeGeometry.js';
import type { CubeState } from '../src/cube/cubePalette.js';
import { CubeRoll, CubeSpin } from '../src/cube/cubeRoll.js';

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
  return `${lines.join('\n')}\n`;
}
