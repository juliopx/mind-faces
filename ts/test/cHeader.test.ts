import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  GENERATE_COMMAND, cConstants, floatLiteral, headerNames, numberLiteral, readExports, renderHeader,
  stringLiteral, type CEntry, type CTable,
} from '../c/generate.js';
import * as expressions from '../src/catalogue/expressions.js';
import { DEFAULT_EXPRESSIONS, STATE_FACES } from '../src/catalogue/index.js';
import * as faceState from '../src/core/faceState.js';
import * as motionConstants from '../src/core/motionConstants.js';
import * as mouth from '../src/core/mouth.js';
import * as oklab from '../src/core/oklab.js';
import * as palette from '../src/core/palette.js';
import * as speechGestures from '../src/core/speechGestures.js';
import * as cubeDrawings from '../src/cube/cubeDrawings.js';
import * as cubeGeometry from '../src/cube/cubeGeometry.js';
import * as cubeMouth from '../src/cube/cubeMouth.js';
import * as cubePalette from '../src/cube/cubePalette.js';
import * as cubeRig from '../src/cube/cubeRig.js';
import * as cubeRoll from '../src/cube/cubeRoll.js';
import * as avatarAccessories from '../src/core/avatarAccessories.js';
import * as avatarFraming from '../src/core/avatarFraming.js';
import * as avatarShapes from '../src/core/avatarShapes.js';
import * as accessoryFace from '../src/cube/accessoryFace.js';
import * as accessoryMount from '../src/cube/accessoryMount.js';
import * as accessoryMotion from '../src/cube/accessoryMotion.js';
import * as shapes from '../src/avatar/shapes.js';
import {
  EMPHASIS_WORDS, FRAME_MS, HEAD_CORRECTION_LIMIT_DEG, SACCADE_RANGE_EM, STATE_DWELL_MS,
} from '../src/core/index.js';
import { AVATAR_STATES, DEFAULT_PALETTE } from '../src/core/palette.js';
import { CUBE_HALF } from '../src/cube/cubeGeometry.js';
import { CUBE_PASTEL, CUBE_STATES } from '../src/cube/cubePalette.js';
import { BOX_UNITS_PER_MF_EM } from '../src/cube/cubeRig.js';

/*
 * The C header (FACES_LIBRARY_PLAN.md block C): the committed `c/mind_faces.h` is what the generator
 * renders from the library now, its names are unique `MF_` names, its numbers are finite and survive
 * the trip through a C literal, its tables follow the library's order, and what is left out on
 * purpose stays out. The compile check (C99 and C++) is `c/check/check.sh`, run where a C compiler is.
 */

const HEADER_PATH = fileURLToPath(new URL('../c/mind_faces.h', import.meta.url));
const groups = cConstants();
const entries: CEntry[] = groups.flatMap((group) => group.entries);
const header = renderHeader(groups);
const tableOf = (name: string): CTable => {
  const found = entries.find((entry) => entry.name === name);
  if (found?.kind !== 'table') throw new Error(`no table ${name}`);
  return found;
};
const define = (name: string): string | undefined =>
  header.match(new RegExp(`^#define ${name} (\\S+)`, 'm'))?.[1];

describe('the committed header', () => {
  it('is what the generator renders from the library now', () => {
    const committed = readFileSync(HEADER_PATH, 'utf8');
    expect(committed === header, `c/mind_faces.h is stale: run \`${GENERATE_COMMAND}\` and commit it`).toBe(true);
  });

  it('says it is generated, by which command, and has no timestamp', () => {
    const top = header.split('\n').slice(0, 5).join('\n');
    expect(top).toContain('GENERATED from the mind-faces library');
    expect(top).toContain(GENERATE_COMMAND);
    expect(top).toContain('Do not edit by hand');
    expect(header).not.toMatch(/\b20\d\d-\d\d-\d\d\b/);
    expect(renderHeader(cConstants())).toBe(header);
  });

  it('has an include guard around everything', () => {
    const lines = header.trimEnd().split('\n');
    const guard = lines.indexOf('#ifndef MF_MIND_FACES_H');
    expect(lines[guard + 1]).toBe('#define MF_MIND_FACES_H');
    expect(lines.slice(0, guard).every((line) => /^\/?\s?\*/.test(line))).toBe(true);
    expect(lines.at(-1)).toBe('#endif /* MF_MIND_FACES_H */');
  });
});

describe('the header\'s structure', () => {
  it('gives every entry a unique MF_ name', () => {
    const names = headerNames(groups);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^MF_[A-Z0-9_]+$/);
    // Nothing else is defined: the guard and the entries.
    const defined = [...header.matchAll(/^#define (\w+)/gm)].map((match) => match[1]);
    expect(defined).toEqual(['MF_MIND_FACES_H', ...names]);
  });

  it('holds only finite numbers, whose float literals read back as the same float', () => {
    const numbers = entries.flatMap((entry) => {
      if (entry.kind === 'scalar') return [{ type: entry.type, value: entry.value }];
      if (entry.kind === 'table') return entry.rows.flat().filter((cell) => cell.type !== 'string' && cell.type !== 'ident');
      return [];
    });
    expect(numbers.length).toBeGreaterThan(200);
    for (const { type, value } of numbers as Array<{ type: 'float' | 'double' | 'int' | 'colour'; value: number }>) {
      expect(Number.isFinite(value)).toBe(true);
      const literal = numberLiteral(type, value);
      if (type === 'float') expect(Math.fround(Number(literal.slice(0, -1)))).toBe(Math.fround(value));
      if (type === 'double') expect(Number(literal)).toBe(value);
    }
    expect(header).not.toMatch(/NaN|Infinity/);
  });

  it('writes the shortest float literal and refuses what C cannot hold', () => {
    expect(floatLiteral(1.5)).toBe('1.5f');
    expect(floatLiteral(-12)).toBe('-12.0f');
    expect(floatLiteral(1 / 12)).toBe('0.083333336f');
    expect(floatLiteral(1e-7)).toBe('1e-7f');
    expect(() => floatLiteral(Number.NaN)).toThrow(RangeError);
    expect(() => numberLiteral('double', Infinity)).toThrow(RangeError);
    expect(() => numberLiteral('int', 1.5)).toThrow(RangeError);
    expect(() => renderHeader([{ title: 't', file: 'f', entries: [
      { kind: 'scalar', name: 'MF_A', type: 'int', value: 1, source: 'A' },
      { kind: 'scalar', name: 'MF_A', type: 'int', value: 2, source: 'A' },
    ] }])).toThrow(/defined twice/);
  });

  it('escapes every byte of a non-ASCII string, and keeps the readable text in a comment', () => {
    expect(stringLiteral('muy')).toBe('"muy"');
    expect(stringLiteral('sí')).toBe('"\\x73\\xc3\\xad"');
    expect(stringLiteral('a"b?')).toBe('"\\x61\\x22\\x62\\x3f"');
    expect(header).toContain('X("\\x73\\xc3\\xad") /* sí */');
    // No raw non-ASCII byte outside comments.
    const code = header.replace(/\/\*[\s\S]*?\*\//g, '');
    expect([...code].every((char) => char.charCodeAt(0) < 0x80)).toBe(true);
  });

  it('has one pastel per cube state, in CUBE_STATES order: the default palette\'s bodies, written once', () => {
    const palette = tableOf('MF_AVATAR_DEFAULT_PALETTE');
    expect(palette.rows.map((row) => row[0]!.value)).toEqual(CUBE_STATES.map((state) => state.toUpperCase()));
    expect(palette.rows.map((row) => row[1]!.value)).toEqual(CUBE_STATES.map((state) => parseInt(CUBE_PASTEL[state].slice(1), 16)));
    expect(define('MF_CUBE_STATE_COUNT')).toBe(`(${CUBE_STATES.length})`);
    // Block D retired the duplicate: MF_CUBE_PASTEL repeated the palette's body column.
    expect(header).not.toContain('MF_CUBE_PASTEL');
  });

  it('has the cube\'s own state table, which indexes the pastel and the state faces, not MF_FACE_STATES', () => {
    const cubeStates = tableOf('MF_CUBE_STATES');
    expect(cubeStates.rows.map((row) => row[0]!.value)).toEqual(CUBE_STATES.map((state) => state.toUpperCase()));
    expect(cubeStates.rows).toHaveLength(tableOf('MF_FACE_STATES').rows.length + 1);
    expect(tableOf('MF_AVATAR_DEFAULT_PALETTE').rows.map((row) => row[0]!.value)).toEqual(cubeStates.rows.map((row) => row[0]!.value));
    expect(tableOf('MF_CUBE_STATE_FACE').rows.map((row) => row[0]!.value)).toEqual(cubeStates.rows.map((row) => row[0]!.value));
    // Each table says which enum indexes it.
    expect(header).toMatch(/\/\* CUBE_STATES: the cube's six states[^*]*MF_AVATAR_DEFAULT_PALETTE/);
    expect(header).toMatch(/\/\* FACE_STATES: the five face states[^*]*MF_CUBE_STATES/);
    expect(header).toMatch(/\/\* core\/faceMood\.ts stateEmotion: row i is MF_CUBE_STATES row i/);
  });

  it('marks each half-range with a leading ± in its comment, and only those', () => {
    const symmetric = entries.filter((entry) => entry.kind === 'scalar' && entry.symmetric).map((entry) => entry.name);
    expect(symmetric.length).toBeGreaterThan(20);
    const marked = [...header.matchAll(/^#define (\w+) .*\/\* ± /gm)].map((match) => match[1]);
    expect(marked).toEqual(symmetric);
    expect(symmetric).toEqual(expect.arrayContaining([
      'MF_HEAD_CAMERA_X_DEG', 'MF_HEAD_AROUND_Y_DEG', 'MF_HEAD_ARC_X_DEG', 'MF_HEAD_CORRECTION_Y_DEG', 'MF_LOOK_TARGET_X_DEG',
      'MF_LOOK_ARC_DEG', 'MF_SPEECH_BASE_Y_DEG', 'MF_SACCADE_RANGE_X_EM',
    ]));
    // A [lo, hi] range keeps explicit _MIN/_MAX names and no ±.
    expect(symmetric.some((name) => /_(MIN|MAX)(_|$)/.test(name) && !name.startsWith('MF_DRIFT_MAX_'))).toBe(false);
    expect(header).toContain('A comment that starts with `±` marks a half-range');
  });

  it('has the default avatar palette, body and dark accent per state, in MF_CUBE_STATES order', () => {
    const table = tableOf('MF_AVATAR_DEFAULT_PALETTE');
    expect(table.columns).toEqual(['state', 'body', 'accent']);
    expect(table.rows.map((row) => row[0]!.value)).toEqual(tableOf('MF_CUBE_STATES').rows.map((row) => row[0]!.value));
    expect(AVATAR_STATES).toEqual(CUBE_STATES);
    expect(table.rows.map((row) => row[1]!.value)).toEqual(AVATAR_STATES.map((state) => parseInt(DEFAULT_PALETTE[state].body.slice(1), 16)));
    expect(table.rows.map((row) => row[2]!.value)).toEqual(AVATAR_STATES.map((state) => parseInt(DEFAULT_PALETTE[state].dark.accent.slice(1), 16)));
    expect(header).toContain('X(IDLE, 0xa698ddu, 0xb19cd9u)');
    expect(header).toContain('X(SLEEPING, 0xa7a2c0u, 0xb19cd9u)');
    expect(header).toContain('X(ERROR, 0xec6f5cu, 0xff5240u)');
    expect(header).toMatch(/\/\* DEFAULT_PALETTE: row i is MF_CUBE_STATES row i/);
  });

  it('has every avatar shape in AVATAR_SHAPES order: rest pose, turn set, face layout and size', () => {
    const table = tableOf('MF_AVATAR_SHAPES');
    expect(table.rows.map((row) => row[0]!.value)).toEqual(avatarShapes.AVATAR_SHAPES.map((id) => id.toUpperCase()));
    expect(define('MF_AVATAR_SHAPE_COUNT')).toBe(`(${avatarShapes.AVATAR_SHAPES.length})`);
    expect(table.rows.every((row) => row.length === table.columns.length)).toBe(true);
    avatarShapes.AVATAR_SHAPES.forEach((id, i) => {
      const shape = shapes.avatarShape(id), row = table.rows[i]!.map((cell) => cell.value);
      expect(row.slice(1, 10)).toEqual(shape.rest.flat());
      expect(row[10]).toBe(shape.turns.kind.toUpperCase());
      const axes = shape.turns.kind === 'spin' ? shape.turns.axes : [];
      expect(row[11]).toBe(axes.length);
      expect(row.slice(12, 12 + 3 * axes.length)).toEqual(axes.flat());
      expect(row.slice(12 + 3 * axes.length, 21).every((v) => v === 0)).toBe(true);
      expect(row.slice(21)).toEqual([shape.face.s, shape.face.y, shape.face.d, shape.size]);
    });
    // The cube and cojín roll; every other shape spins.
    expect(table.rows.filter((row) => row[10]!.value === 'ROLL').map((row) => row[0]!.value)).toEqual(['CUBO', 'COJIN']);
  });

  it('has the default expressions in catalogue order, as many as the catalogue', () => {
    const table = tableOf('MF_EXPRESSIONS');
    expect(table.rows).toHaveLength(DEFAULT_EXPRESSIONS.length);
    expect(table.rows.map((row) => [row[0]!.value, row[1]!.value])).toEqual(
      DEFAULT_EXPRESSIONS.map(({ name, glyph }) => [name, glyph]),
    );
    expect(define('MF_EXPRESSION_COUNT')).toBe(`(${DEFAULT_EXPRESSIONS.length})`);
  });

  it('leaves out what the C engine does on purpose differently', () => {
    const left = [
      'BLUR', 'SOFTNESS', 'CALIBRATION', 'FLOOR', 'PIVOT', 'ROOM', 'MD_STROKE', 'AMPLITUDE_ANCHOR',
      'PART_GAP', 'MIN_WIDTH', 'TRANSITION', 'FRAME_GAP', 'SVG',
    ];
    for (const name of headerNames(groups)) for (const part of left) expect(name).not.toContain(part);
    expect(headerNames(groups)).not.toContain('MF_EYES');
    expect(headerNames(groups)).not.toContain('MF_MOUTHS');
  });
});

describe('spot values, tied to the library\'s exports', () => {
  it.each([
    ['MF_CUBE_HALF', floatLiteral(CUBE_HALF)],
    ['MF_FRAME_MS', floatLiteral(FRAME_MS)],
    ['MF_STATE_DWELL_MS', floatLiteral(STATE_DWELL_MS)],
    ['MF_SACCADE_RANGE_X_EM', floatLiteral(SACCADE_RANGE_EM.x)],
    ['MF_BOX_UNITS_PER_MF_EM', floatLiteral(BOX_UNITS_PER_MF_EM)],
    ['MF_HEAD_CORRECTION_LIMIT_X_DEG', floatLiteral(HEAD_CORRECTION_LIMIT_DEG.x)],
    ['MF_HEAD_CORRECTION_LIMIT_Y_DEG', floatLiteral(HEAD_CORRECTION_LIMIT_DEG.y)],
  ])('%s', (name, literal) => {
    expect(define(name)).toBe(`(${literal})`);
  });

  it('the em values are design px over 288', () => {
    expect(define('MF_EM_DESIGN_PX')).toBe('(288.0f)');
    expect(define('MF_SACCADE_RANGE_X_EM')).toBe(`(${floatLiteral(30 / 288)})`);
  });

  it('the state faces and the emphasis words are the catalogue\'s', () => {
    expect(header).toContain(`X(IDLE, 0xa698ddu, 0xb19cd9u)`);
    expect(tableOf('MF_STATE_FACES').rows.map((row) => row[1]!.value)).toEqual(Object.values(STATE_FACES));
    expect(tableOf('MF_CUBE_STATE_FACE').rows.map((row) => row[2]!.value)).toEqual([
      STATE_FACES.calma, STATE_FACES.calma, STATE_FACES.calma, STATE_FACES.calma, STATE_FACES.sueño, STATE_FACES.noqueado,
    ]);
    expect(tableOf('MF_EMPHASIS_ES').rows.map((row) => row[0]!.value)).toEqual(EMPHASIS_WORDS.es);
    expect(tableOf('MF_EMPHASIS_EN').rows.map((row) => row[0]!.value)).toEqual(EMPHASIS_WORDS.en);
  });
});

/*
 * Completeness: every non-function export of the modules the header draws from is either read by the
 * generator or left out here with a reason. A constant added to the library fails this test until
 * someone decides whether a C engine needs it (then the generator reads it) or not (then it is listed).
 */
const EXCLUDED: Record<string, { module: object; why: Record<string, string> }> = {
  'core/motionConstants': {
    module: motionConstants,
    why: {
      MF_CALIBRATION: 'size calibration: the watch has one size',
      SIZE_CALIBRATION: 'size calibration: the watch has one size',
      MOTION_FLOOR_PX: 'motion floors in CSS px: the watch has one size',
      MF_PIVOT: 'DOM: the glyph rig\'s pivot and perspective',
      PART_GAP_EM: 'DOM: the glyph rig\'s spacing of the face parts',
      MOUTH_MIN_WIDTH_EM: 'DOM: the glyph rig\'s mouth width floor',
      MOUTH_TRANSITION_S: 'CSS transition time of the glyph rig',
    },
  },
  'core/speechGestures': { module: speechGestures, why: {} },
  'core/mouth': { module: mouth, why: {} },
  'core/faceState': { module: faceState, why: {} },
  'core/oklab': {
    module: oklab,
    why: {},
  },
  'core/palette': {
    module: palette,
    why: {
      AVATAR_STATES: 'the default palette\'s row order, which is CUBE_STATES: the table is indexed by MF_CUBE_STATES',
      PICKED_STATES: 'which states a person picks: the settings UI and the server, not the watch',
      DEFAULT_PICKS: 'the stored picks of the default avatar: the server, not the watch',
      DEFAULT_TOKENS: 'today\'s literal tables (canvases, light accents, shares): the interface\'s, the watch draws on black',
      DEFAULT_SLEEPING_BODY: 'in the table as the SLEEPING row\'s body',
      AA_TEXT: 'a WCAG target of the derivation: the watch gets derived colours, it derives none',
      AA_BORDER: 'a WCAG target of the derivation: the watch gets derived colours, it derives none',
      BODY_TEXT_MIN: 'a WCAG target of the derivation: the watch gets derived colours, it derives none',
      TEXT_DARK: 'the interface\'s body text colour, for the contrast checks',
      TEXT_LIGHT: 'the interface\'s body text colour, for the contrast checks',
      CANVAS_RULE: 'how canvases are derived: the watch draws on black',
      DEFAULT_SHARES: 'the interface\'s border and fill shares: the watch draws no controls in these tokens',
      ERROR_DARK_SHARES: 'the interface\'s border and fill shares: the watch draws no controls in these tokens',
      PANEL_SHARE: 'the interface\'s panel tint, a surface the contrast is held on',
      HOVER_ABOVE_REST: 'how the interface\'s hover border is solved',
      GLOW_RECIPES: 'the interface\'s glows: the watch draws none',
      LIGHT_GLOW_ALPHAS: 'the interface\'s glows: the watch draws none',
      GLOW_SHADOWS: 'the interface\'s hover and focus shadows',
      NEUTRAL_BODY: 'the neutral theme outside any entity: the watch always shows an entity',
      NEUTRAL_TOKENS: 'the neutral theme outside any entity: the watch always shows an entity',
      PASTEL_RULE: 'the picker\'s tested pastels: chosen on the server and in the app',
      PASTELS: 'the picker\'s tested pastels: chosen on the server and in the app',
      HARMONY_SCHEMES: '«Armonizar», a settings UI action',
      HARMONY_OFFSETS_DEG: '«Armonizar», a settings UI action',
      ERROR_RULE: '«Armonizar»\'s error proposal, a settings UI action',
      SLEEPING_RULE: 'derives a picked sleeping colour: the watch receives the six colours already derived',
      NEW_ENTITY_MIN_DISTANCE: 'the new-entity roll, done by the server',
    },
  },
  'catalogue/expressions': {
    module: expressions,
    why: { EXPRESSION_LIMITS: 'validation caps for user-written expressions (the editor), not a motion or look value' },
  },
  'cube/cubeGeometry': {
    module: cubeGeometry,
    why: {
      IDENTITY: 'the identity matrix',
      REST: 'the corner-on orientation, a matrix: the engine builds it from its two angles, atan(1/√2) about x then π/4 about y',
      NO_FACE_TURN: 'the zero face turn (angle 0): the engine\'s scene has all four numbers 0 at rest',
    },
  },
  'cube/cubeRig': {
    module: cubeRig,
    why: {
      CUBE_ROOM_Y_EM: 'size calibration: the watch has one size',
      FACE_AT_REST: 'the zero pose of the spin\'s face ({drop, rotY, rotZ} all 0)',
    },
  },
  'cube/cubeRoll': {
    module: cubeRoll,
    why: { CUBE_TURNS: 'the cube\'s turn set ({ kind: roll }): MF_AVATAR_SHAPES says ROLL in its cubo row' },
  },
  'cube/cubeMouth': { module: cubeMouth, why: {} },
  'cube/cubePalette': {
    module: cubePalette,
    why: { CUBE_PASTEL: 'the cube\'s pastels: MF_AVATAR_DEFAULT_PALETTE\'s body column (palette.test.ts holds them equal), not written twice' },
  },
  'core/avatarAccessories': { module: avatarAccessories, why: {} },
  'core/avatarFraming': {
    module: avatarFraming,
    why: {
      UNFRAMED: 'the TypeScript view\'s identity framing; the C engine starts from zoom 1, drop 0',
      FRAMING_REFERENCE: 'what the table was derived against (tools/avatarFraming.ts), already in its numbers',
      FRAMING_REACH: 'a limit the table was derived with (tools/avatarFraming.ts), already in its numbers',
      FRAMING_HAT_TOP: 'a limit the table was derived with (tools/avatarFraming.ts), already in its numbers',
    },
  },
  'cube/accessoryMount': {
    module: accessoryMount,
    why: {
      TRACK_STEPS: 'the tracks\' samples per quarter: the bake writes it beside the tracks (MC_ACC_TRACK_STEPS, mc_mesh_accessories.h)',
      RIDE_AT_REST: 'the ride at rest: the identity and no track (mc_body_t)',
    },
  },
  'cube/accessoryMotion': {
    module: accessoryMotion,
    why: {
      NO_SWAY: 'the sway at rest: both angles 0 (a zeroed dress)',
      NO_FLEX: 'a part that does not bend: the identity and no offset (mc_acc_part_flex)',
    },
  },
  'cube/accessoryFace': {
    module: accessoryFace,
    why: {
      FACE_ACCESSORIES: 'the face accessories\' ids: rows of MF_AVATAR_ACCESSORIES already (mc_accface.c names them)',
      GLARE: 'the glare\'s arc: written as GLARE_PATH, the cubic through it',
      NEUTRAL_GLASSES: 'the glasses at rest: mc_face_traits\' neutral row',
      IDENTITY_AFFINE: 'the identity matrix',
      NO_LOOK: 'eyes looking ahead: zeros',
    },
  },
  'core/avatarShapes': {
    module: avatarShapes,
    why: { DEFAULT_AVATAR_SHAPE: 'the default shape, cubo: row 0 of MF_AVATAR_SHAPES (the C engine draws it for any unknown index)' },
  },
  'avatar/shapes': {
    module: shapes,
    why: {
      CUBE_SIZE: 'in MF_AVATAR_SHAPES as the cubo row\'s size',
      BOX_PER_STAGE: 'the prototype\'s stage in box units: the table is in box units already',
    },
  },
  'cube/cubeDrawings': {
    module: cubeDrawings,
    why: {
      EYES: 'the eye drawings: the C engine builds them in code today',
      MOUTHS: 'the mouth drawings: the C engine builds them in code today',
      EYE_EXTENT: 'extent of the eye drawings, with them',
      MOUTH_EXTENT: 'extent of the mouth drawings, with them',
      SVG_NS: 'DOM: the SVG namespace of the nodes',
    },
  },
};

describe('the header is complete', () => {
  const read = readExports(groups);
  const dataExports = (module: object): string[] =>
    Object.entries(module).filter(([, value]) => typeof value !== 'function').map(([name]) => name);

  it.each(Object.entries(EXCLUDED))('%s: each export is read by the generator or excluded with a reason', (label, { module, why }) => {
    const undecided = dataExports(module).filter((name) => !read.has(name) && !(name in why));
    expect(undecided, `${label}: decide for each (read it in c/generate.ts, or exclude it here with a reason)`).toEqual([]);
  });

  it.each(Object.entries(EXCLUDED))('%s: no exclusion is stale, empty or also read', (label, { module, why }) => {
    const exported = new Set(dataExports(module));
    for (const [name, reason] of Object.entries(why)) {
      expect(exported.has(name), `${label}: ${name} is no longer exported`).toBe(true);
      expect(read.has(name), `${label}: ${name} is read by the generator, drop its exclusion`).toBe(false);
      expect(reason.length).toBeGreaterThan(5);
    }
  });

  it('reads only names the modules export', () => {
    const exported = new Set(Object.values(EXCLUDED).flatMap(({ module }) => dataExports(module)));
    // A source may name a function the value is computed with (`mfEm`, `stateEmotion`): lower camel case.
    const unknown = [...read].filter((name) => !exported.has(name) && !/^[a-z]/.test(name));
    expect(unknown).toEqual([]);
  });
});
