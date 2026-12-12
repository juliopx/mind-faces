import { describe, expect, it } from 'vitest';
import {
  AA_BORDER, AA_TEXT, AVATAR_STATES, BODY_TEXT_MIN, DEFAULT_PALETTE, DEFAULT_PICKS, DEFAULT_SLEEPING_BODY,
  DEFAULT_SHARES, DEFAULT_TOKENS, ERROR_RULE, GLOW_SHADOWS, HARMONY_SCHEMES, HOVER_ABOVE_REST, LIGHT_GLOW_ALPHAS,
  NEUTRAL_TOKENS, NEW_ENTITY_MIN_DISTANCE, PASTELS, PASTEL_RULE, PICKED_STATES, bodiesOf, contrastReport,
  darkAccentsOf, derivePalette, harmonise, harmoniseError, hexFromOklch, normaliseHex, oklabDistance, oklchOf,
  passesAA, pickWarnings, rollNewEntityAvatar, seededRandom, sleepingBodyOf, type AvatarPalette, type AvatarPicks,
  type Shares, type StateTokens, type ThemeContrast,
} from '../src/core/index.js';
import { CUBE_PASTEL, CUBE_STATES } from '../src/cube/cubePalette.js';

/*
 * The palette (docs/design.md). Today's tables are copied from the Mind app's
 * stylesheet (private): the default palette
 * must equal them byte for byte, and the derived glows within OKLab 0.01 and alpha 0.01.
 */

const TODAY = {
  idle: { accentDark: '#b19cd9', accentLight: '#6456b1', canvasDark: '#13121e', canvasLight: '#f6f4fb' },
  listening: { accentDark: '#ffc53d', accentLight: '#8a5a00', canvasDark: '#1c150b', canvasLight: '#fbf6ea' },
  thinking: { accentDark: '#00bbff', accentLight: '#146a8c', canvasDark: '#001428', canvasLight: '#f0f7fb' },
  speaking: { accentDark: '#00ff88', accentLight: '#2e6840', canvasDark: '#001408', canvasLight: '#f1f8f3' },
  error: { accentDark: '#ff5240', accentLight: '#c0301f', canvasDark: '#1a0a0b', canvasLight: '#fbf1f0' },
} as const;
/** `--bd-control-rest`, `--bd-control-hover`, `--tint-selected` and `--bd-bubble-peer`: the common dark
 *  values, the error rule's, and the light layer's. */
const COMMON_DARK: Shares = { controlRest: 60, controlHover: 75, tintSelected: 18, bubblePeer: 55 };
const TODAY_SHARES = {
  dark: { idle: COMMON_DARK, listening: COMMON_DARK, thinking: COMMON_DARK, speaking: COMMON_DARK,
    error: { controlRest: 70, controlHover: 85, tintSelected: 12, bubblePeer: 65 } },
  light: { controlRest: 80, controlHover: 90, tintSelected: 8, bubblePeer: 75 },
} as const;
/** `html[data-state=…] { --glow-c1…c3 }`, as written there. */
const TODAY_GLOWS = {
  idle: ['rgb(178 154 231 / 51%)', '#8050c08f', '#a66bb773'],
  listening: ['#ffc53d82', '#d9e25a63', '#ff8f5c59'],
  thinking: ['#00b8d899', '#20d87042', '#6d91d975'],
  speaking: ['#1a4420', '#22c050', '#68a870'],
  error: ['#ff524082', '#ff913d63', '#f0488a59'],
} as const;
type TodayState = keyof typeof TODAY;
const TODAY_STATES = Object.keys(TODAY) as TodayState[];

/** A CSS colour of the table → `#rrggbb` and alpha. */
function parseCss(css: string): { color: string; alpha: number } {
  const rgb = /^rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)$/.exec(css);
  if (rgb) {
    const hex = '#' + [rgb[1], rgb[2], rgb[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('');
    return { color: hex, alpha: Number(rgb[4]) / 100 };
  }
  return { color: css.slice(0, 7), alpha: css.length === 9 ? parseInt(css.slice(7), 16) / 255 : 1 };
}

const isGrey = (hex: string): boolean => hex.slice(1, 3) === hex.slice(3, 5) && hex.slice(3, 5) === hex.slice(5, 7);
const allColours = (tokens: StateTokens): string[] => [
  tokens.body,
  ...(['dark', 'light'] as const).flatMap((theme) => [
    tokens[theme].canvas, tokens[theme].accent, tokens[theme].hover.color, tokens[theme].focus.color,
    ...tokens[theme].glow.map((stop) => stop.color),
  ]),
];

describe('the default palette is today\'s tables', () => {
  it.each(TODAY_STATES)('%s: body, accents and canvases byte for byte', (state) => {
    const tokens = DEFAULT_PALETTE[state];
    expect(tokens.body).toBe(CUBE_PASTEL[state]);
    expect(tokens.dark.accent).toBe(TODAY[state].accentDark);
    expect(tokens.light.accent).toBe(TODAY[state].accentLight);
    expect(tokens.dark.canvas).toBe(TODAY[state].canvasDark);
    expect(tokens.light.canvas).toBe(TODAY[state].canvasLight);
    expect(tokens.dark.shares).toEqual(TODAY_SHARES.dark[state]);
    expect(tokens.light.shares).toEqual(TODAY_SHARES.light);
  });

  it('sleeping is today\'s #a7a2c0 body with idle\'s tokens', () => {
    expect(DEFAULT_PALETTE.sleeping).toEqual({ ...DEFAULT_PALETTE.idle, body: '#a7a2c0' });
    expect(bodiesOf(DEFAULT_PALETTE)).toEqual(CUBE_STATES.map((state) => CUBE_PASTEL[state]));
  });

  it('has the cube\'s state order', () => {
    expect(AVATAR_STATES).toEqual(CUBE_STATES);
    expect(darkAccentsOf(DEFAULT_PALETTE)).toEqual(['#b19cd9', '#ffc53d', '#00bbff', '#00ff88', '#b19cd9', '#ff5240']);
  });

  it('is what no picks, empty picks and the default picks give', () => {
    expect(derivePalette(null)).toEqual(DEFAULT_PALETTE);
    expect(derivePalette({})).toEqual(DEFAULT_PALETTE);
    expect(derivePalette(DEFAULT_PICKS)).toEqual(DEFAULT_PALETTE);
    expect(derivePalette({ idle: '#A698DD' })).toEqual(DEFAULT_PALETTE);
  });

  it('is deeply frozen, as is the neutral theme', () => {
    expect(Object.isFrozen(DEFAULT_PALETTE.idle.dark.shares)).toBe(true);
    expect(Object.isFrozen(DEFAULT_PALETTE.error.dark.glow[0])).toBe(true);
    expect(Object.isFrozen(NEUTRAL_TOKENS.light.glow)).toBe(true);
    expect(() => { (DEFAULT_PALETTE.idle.dark as { accent: string }).accent = '#000000'; }).toThrow(TypeError);
  });

  it('derives every dark glow within OKLab 0.01 and alpha 0.01 of today\'s', () => {
    let worstDistance = 0, worstAlpha = 0;
    for (const state of TODAY_STATES) {
      DEFAULT_PALETTE[state].dark.glow.forEach((stop, i) => {
        const today = parseCss(TODAY_GLOWS[state][i]!);
        worstDistance = Math.max(worstDistance, oklabDistance(stop.color, today.color));
        worstAlpha = Math.max(worstAlpha, Math.abs(stop.alpha - today.alpha));
      });
    }
    expect(worstDistance).toBeLessThanOrEqual(0.01);
    expect(worstAlpha).toBeLessThanOrEqual(0.01);
  });

  it('writes the light glows, hover and focus as the accent at today\'s alphas', () => {
    for (const state of AVATAR_STATES) {
      const { dark, light } = DEFAULT_PALETTE[state];
      expect(light.glow).toEqual(LIGHT_GLOW_ALPHAS.map((alpha) => ({ color: light.accent, alpha })));
      expect(dark.hover).toEqual({ color: dark.accent, alpha: 0.18 });
      expect(dark.focus).toEqual({ color: dark.accent, alpha: 0.25 });
      expect(light.hover).toEqual({ color: light.accent, alpha: 0.16 });
      expect(light.focus).toEqual({ color: light.accent, alpha: 0.22 });
    }
    expect(LIGHT_GLOW_ALPHAS).toEqual([0.3, 0.22, 0.14]);
    expect(GLOW_SHADOWS.hover.dark.blur).toBe(12);
    expect(GLOW_SHADOWS.focus.light).toEqual({ y: 4, blur: 14, alpha: 0.22 });
  });

  it('passes AA in every state', () => {
    for (const state of AVATAR_STATES) expect(passesAA(contrastReport(DEFAULT_PALETTE[state])), state).toBe(true);
  });
});

describe('picks', () => {
  it('changing one colour leaves the other states exactly as today', () => {
    const palette = derivePalette({ thinking: '#f499a7' });
    for (const state of AVATAR_STATES.filter((s) => s !== 'thinking')) expect(palette[state]).toEqual(DEFAULT_PALETTE[state]);
    expect(palette.thinking.body).toBe('#f499a7');
    expect(palette.thinking.dark.canvas).not.toBe(TODAY.thinking.canvasDark);
  });

  it('the body is the pick, exactly, lowercased', () => {
    expect(derivePalette({ idle: '#ABCDEF' }).idle.body).toBe('#abcdef');
  });

  it('sleeping follows a picked idle: the same hue, HSL saturation × 0.4, lightness − 0.04', () => {
    expect(sleepingBodyOf('#a698dd')).toBe(DEFAULT_SLEEPING_BODY);
    expect(sleepingBodyOf('#ff0000')).toBe('#a44646'); // s 1 → 0.4, l 0.5 → 0.46
    expect(sleepingBodyOf('#808080')).toBe('#767676'); // grey stays grey, l − 0.04
    const palette = derivePalette({ idle: '#5fb4f2' });
    expect(palette.sleeping.body).toBe(sleepingBodyOf('#5fb4f2'));
    expect(palette.sleeping.dark).toEqual(palette.idle.dark);
  });

  it('refuses what is not #rrggbb', () => {
    expect(() => derivePalette({ idle: 'red' })).toThrow(RangeError);
    expect(() => normaliseHex('#abc')).toThrow(RangeError);
    expect(normaliseHex('#ABCDEF')).toBe('#abcdef');
  });

  it('warns on a body that hardly shows on its canvas, and on one close to the entity\'s error hue', () => {
    expect(pickWarnings('#2a2633').faint).toBe(true);
    expect(pickWarnings('#a698dd')).toEqual({ faint: false, nearError: false });
    expect(pickWarnings('#ee7766').nearError).toBe(true);
    expect(pickWarnings('#5fb4f2').nearError).toBe(false);
    // Against the entity's own error (a harmonised one at 15°), not the tomato (about 30°).
    const error = hexFromOklch(0.68, 0.16, 15);
    const warm = hexFromOklch(0.7, 0.14, 3), orange = hexFromOklch(0.7, 0.14, 40);
    expect([pickWarnings(warm, error).nearError, pickWarnings(warm).nearError]).toEqual([true, false]);
    expect([pickWarnings(orange, error).nearError, pickWarnings(orange).nearError]).toEqual([false, true]);
  });
});

describe('every AA pair holds over a grid of picks', () => {
  // 36 hues × 6 lightnesses × 3 chromas (docs/design.md), each pick gamut-mapped into sRGB.
  const HUES = Array.from({ length: 36 }, (_, i) => i * 10);
  const LIGHTNESSES = [0.25, 0.4, 0.55, 0.7, 0.85, 0.95];
  const CHROMAS = [0.04, 0.1, 0.2];
  const picks = HUES.flatMap((h) => LIGHTNESSES.flatMap((l) => CHROMAS.map((c) => hexFromOklch(l, c, h))));

  it(`holds for all ${HUES.length * LIGHTNESSES.length * CHROMAS.length} picks in every picked state`, () => {
    expect(picks).toHaveLength(648);
    const worst: Record<string, number> = {};
    const failures: string[] = [];
    for (const pick of picks) {
      for (const state of PICKED_STATES) {
        const tokens = derivePalette({ [state]: pick })[state];
        const report = contrastReport(tokens);
        for (const theme of ['dark', 'light'] as const) {
          for (const [pair, ratio] of Object.entries(report[theme]) as Array<[keyof ThemeContrast, number]>) {
            worst[`${theme} ${pair}`] = Math.min(worst[`${theme} ${pair}`] ?? Infinity, ratio);
          }
          const shares = tokens[theme].shares, floors = DEFAULT_SHARES[theme];
          if (shares.controlRest < floors.controlRest || shares.bubblePeer < floors.bubblePeer
            || shares.controlHover < Math.max(floors.controlHover, Math.min(100, shares.controlRest + HOVER_ABOVE_REST))
            || shares.controlHover <= shares.controlRest || shares.tintSelected > floors.tintSelected
            || Object.values(shares).some((share) => !Number.isInteger(share))) failures.push(`${state} ${pick} ${theme} shares`);
        }
        if (!passesAA(report)) failures.push(`${state} ${pick}`);
      }
    }
    expect(failures).toEqual([]);
    for (const theme of ['dark', 'light'] as const) {
      for (const pair of ['accentOnCanvas', 'accentOnPanel', 'accentOnSelected']) expect(worst[`${theme} ${pair}`]).toBeGreaterThanOrEqual(AA_TEXT);
      expect(worst[`${theme} text`]).toBeGreaterThanOrEqual(BODY_TEXT_MIN);
      for (const pair of ['controlRest', 'controlHover', 'bubblePeer']) expect(worst[`${theme} ${pair}`]).toBeGreaterThanOrEqual(AA_BORDER);
    }
  });

  it('holds on panels and selected fills where the bare-canvas derivation fell short', () => {
    // #f499a7 light accent on a panel was 4.34:1, #ff5d82 4.29:1, #005449 dark on the 18 % fill 3.66:1.
    for (const pick of ['#f499a7', '#ff5d82', '#005449']) {
      for (const state of PICKED_STATES) expect(passesAA(contrastReport(derivePalette({ [state]: pick })[state])), `${state} ${pick}`).toBe(true);
    }
  });

  it('keeps each derived canvas on the pick\'s hue: dark L 0.18, light L 0.975', () => {
    const tokens = derivePalette({ idle: '#5fb4f2' }).idle;
    expect(oklchOf(tokens.dark.canvas)[0]).toBeCloseTo(0.18, 2);
    expect(oklchOf(tokens.light.canvas)[0]).toBeCloseTo(0.975, 2);
    expect(Math.abs(oklchOf(tokens.dark.canvas)[2] - oklchOf('#5fb4f2')[2])).toBeLessThan(5);
  });

  it('keeps a pick that already reads as its own dark accent', () => {
    expect(derivePalette({ idle: '#f499a7' }).idle.dark.accent).toBe('#f499a7');
  });
});

describe('the neutral theme', () => {
  it('is all greys: chroma 0 in every colour', () => {
    for (const colour of allColours(NEUTRAL_TOKENS)) expect(isGrey(colour), colour).toBe(true);
  });

  it('is the plan\'s greys', () => {
    expect(NEUTRAL_TOKENS.body).toBe('#bebebe');
    expect(NEUTRAL_TOKENS.dark.canvas).toBe('#121212');
    expect(NEUTRAL_TOKENS.light.canvas).toBe('#f7f7f7');
    expect(NEUTRAL_TOKENS.dark.accent).toBe('#bebebe');
    expect(NEUTRAL_TOKENS.light.accent).toBe('#696969');
    expect(NEUTRAL_TOKENS.dark.glow).toEqual([
      { color: '#bfbfbf', alpha: 0.51 }, { color: '#828282', alpha: 0.561 }, { color: '#9a9a9a', alpha: 0.451 },
    ]);
  });

  it('passes AA in dark and light', () => {
    const report = contrastReport(NEUTRAL_TOKENS);
    expect(passesAA(report)).toBe(true);
    expect(report.dark.accentOnCanvas).toBeGreaterThan(10);
    expect(report.light.accentOnSelected).toBeGreaterThanOrEqual(AA_TEXT);
  });
});

describe('the tested pastels', () => {
  it('are OKLCH(0.78, 0.11, 10° + i × 22.5°), 16 distinct colours', () => {
    expect(PASTELS).toEqual(Array.from({ length: 16 }, (_, i) =>
      hexFromOklch(PASTEL_RULE.l, PASTEL_RULE.c, PASTEL_RULE.firstHueDeg + i * PASTEL_RULE.stepDeg)));
    expect(new Set(PASTELS).size).toBe(16);
  });

  it('each passes AA as any state', () => {
    for (const pastel of PASTELS) {
      for (const state of PICKED_STATES) expect(passesAA(contrastReport(derivePalette({ [state]: pastel })[state]))).toBe(true);
    }
  });
});

describe('«Armonizar»', () => {
  const IDLES = ['#a698dd', '#f499a7', '#69cea9', '#5fb4f2', '#deae62', '#808080', '#2a2633', '#ffffff'];

  it('the three schemes propose different colours and keep idle', () => {
    for (const idle of IDLES.filter((hex) => oklchOf(hex)[1] > 0.02)) {
      const proposals = HARMONY_SCHEMES.map((scheme) => harmonise(idle, scheme));
      for (const proposal of proposals) expect(proposal.idle).toBe(idle);
      // Each pair of schemes differs visibly (OKLab ≥ 0.02) in at least one state.
      for (let a = 0; a < proposals.length; a++) {
        for (let b = a + 1; b < proposals.length; b++) {
          const apart = Math.max(...(['listening', 'thinking', 'speaking'] as const)
            .map((state) => oklabDistance(proposals[a]![state], proposals[b]![state])));
          expect(apart, `${idle}: ${HARMONY_SCHEMES[a]} vs ${HARMONY_SCHEMES[b]}`).toBeGreaterThanOrEqual(0.02);
        }
      }
    }
  });

  it('«Como Mind» from Mind\'s idle lands on Mind\'s hues, at Mind\'s lightnesses', () => {
    const proposal = harmonise('#a698dd', 'likeMind');
    for (const state of ['listening', 'thinking', 'speaking'] as const) {
      const [L, , h] = oklchOf(proposal[state]);
      const [defaultL, , defaultH] = oklchOf(DEFAULT_TOKENS[state].body);
      expect(L).toBeCloseTo(defaultL, 1);
      expect(Math.abs(((h - defaultH + 540) % 360) - 180)).toBeLessThan(3);
    }
  });

  it('keeps error red: hue 15°-35° for any idle, the tomato\'s lightness, a floor on its chroma', () => {
    const [tomatoL, tomatoC] = oklchOf(DEFAULT_TOKENS.error.body);
    const idles = [...IDLES, ...[0, 0.05, 0.12, 0.25].flatMap((c) => Array.from({ length: 360 }, (_, h) => hexFromOklch(0.7, c, h)))];
    for (const idle of idles) {
      const error = harmoniseError(idle);
      const [L, C, h] = oklchOf(error);
      expect(h, `${idle} → ${error}`).toBeGreaterThanOrEqual(ERROR_RULE.hueMinDeg);
      expect(h, `${idle} → ${error}`).toBeLessThanOrEqual(ERROR_RULE.hueMaxDeg);
      expect(L).toBeCloseTo(tomatoL, 2);
      expect(C).toBeGreaterThanOrEqual(tomatoC * ERROR_RULE.chromaFloor - 0.005);
      expect(harmonise(idle, 'neighbours').error).toBe(error);
    }
  });

  it('proposes palettes that pass AA', () => {
    for (const idle of [...IDLES, ...PASTELS]) {
      for (const scheme of HARMONY_SCHEMES) {
        const palette: AvatarPalette = derivePalette(harmonise(idle, scheme));
        for (const state of AVATAR_STATES) expect(passesAA(contrastReport(palette[state])), `${idle} ${scheme} ${state}`).toBe(true);
      }
    }
  });
});

describe('a new entity\'s avatar', () => {
  const SHAPES = ['cubo', 'bola', 'cojin', 'malvavisco', 'gominola', 'gota', 'nube', 'konpeito', 'tetraedro',
    'piramide', 'prisma3', 'prisma6', 'octaedro', 'tetrakonpeito'] as const;
  const ROLLS = 14_000;
  const rolls = (() => {
    const random = seededRandom(20261211);
    return Array.from({ length: ROLLS }, () => rollNewEntityAvatar(random, SHAPES));
  })();
  const picked = (picks: AvatarPicks): string[] => PICKED_STATES.map((state) => picks[state]);

  it('is reproducible from a seed', () => {
    expect(rollNewEntityAvatar(seededRandom(7), SHAPES)).toEqual(rollNewEntityAvatar(seededRandom(7), SHAPES));
  });

  it('picks the shape uniformly among the ids it is given', () => {
    const counts = new Map<string, number>();
    for (const { shape } of rolls) counts.set(shape, (counts.get(shape) ?? 0) + 1);
    expect([...counts.keys()].sort()).toEqual([...SHAPES].sort());
    const expected = ROLLS / SHAPES.length;
    for (const count of counts.values()) expect(Math.abs(count - expected) / expected).toBeLessThan(0.1);
    expect(() => rollNewEntityAvatar(Math.random, [])).toThrow(RangeError);
    for (const bad of [1, -0.1, Number.NaN]) expect(() => rollNewEntityAvatar(() => bad, SHAPES)).toThrow(/\[0, 1\)/);
  });

  it('gives idle a tested pastel, never Mind\'s purple or one close to it, and error the tomato', () => {
    const idles = new Set(rolls.map(({ picks }) => picks.idle));
    for (const idle of idles) {
      expect(PASTELS).toContain(idle);
      expect(oklabDistance(idle, DEFAULT_TOKENS.idle.body)).toBeGreaterThanOrEqual(NEW_ENTITY_MIN_DISTANCE);
    }
    expect(idles.size).toBe(PASTELS.filter((hex) => oklabDistance(hex, DEFAULT_TOKENS.idle.body) >= NEW_ENTITY_MIN_DISTANCE).length);
    for (const { picks } of rolls) expect(picks.error).toBe(DEFAULT_TOKENS.error.body);
  });

  it('keeps Mind\'s other colours unless one repeats a chosen one, and then all four stay apart', () => {
    let replaced = 0;
    for (const { picks } of rolls) {
      const colours = picked(picks);
      for (let i = 0; i < 4; i++) {
        for (let j = i + 1; j < 4; j++) expect(oklabDistance(colours[i]!, colours[j]!)).toBeGreaterThanOrEqual(NEW_ENTITY_MIN_DISTANCE);
      }
      const chosen = [picks.idle];
      for (const state of ['listening', 'thinking', 'speaking'] as const) {
        const repeats = chosen.some((hex) => oklabDistance(hex, DEFAULT_TOKENS[state].body) < NEW_ENTITY_MIN_DISTANCE);
        expect(picks[state] !== DEFAULT_TOKENS[state].body, `${state} replaced only when it repeats`).toBe(repeats);
        if (!repeats) continue;
        replaced++;
        chosen.push(picks[state]);
        expect(PASTELS).toContain(picks[state]);
      }
    }
    expect(replaced).toBeGreaterThan(0);
  });

  it('replaces exactly the state whose default the new idle repeats', () => {
    // #deae62 (pastel 3) is 0.053 from listening's honey, 0.233 from thinking's and 0.114 from speaking's defaults.
    const idleIndex = PASTELS.indexOf('#deae62');
    const eligible = PASTELS.filter((hex) => oklabDistance(hex, DEFAULT_TOKENS.idle.body) >= NEW_ENTITY_MIN_DISTANCE);
    const draws = [0, (eligible.indexOf('#deae62') + 0.5) / eligible.length, 0.5];
    const { picks } = rollNewEntityAvatar(() => draws.shift() ?? 0, SHAPES);
    expect(idleIndex).toBeGreaterThanOrEqual(0);
    expect(picks.idle).toBe('#deae62');
    expect(picks.listening).not.toBe(DEFAULT_TOKENS.listening.body);
    expect(picks.thinking).toBe(DEFAULT_TOKENS.thinking.body);
    expect(picks.speaking).toBe(DEFAULT_TOKENS.speaking.body);
    for (const other of [picks.idle, picks.thinking, picks.speaking, DEFAULT_TOKENS.listening.body]) {
      expect(oklabDistance(picks.listening, other)).toBeGreaterThanOrEqual(NEW_ENTITY_MIN_DISTANCE);
    }
  });
});
