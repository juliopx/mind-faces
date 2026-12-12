import { hexToRgb, hslToRgb, mixRgb, rgbToHsl, type Rgb } from './colour.js';
import { linear, oklchRad, rgbFromOklchRad } from './oklab.js';
import type { FaceState } from './faceState.js';

/*
 * An avatar's colours (docs/design.md): one body colour per state, picked by a person,
 * and every interface token derived from it in OKLCH. Ported from a design prototype
 * (not in this repository: deriveState, deriveGlow + GLOW_RECIPES, harmonise, the error rule, the
 * sleeping derivation, the tested pastels, the neutral theme and the new-entity roll).
 *
 * Today's look is not derived: an entity with no picks, and each state whose pick is its default
 * pastel, keeps the literal tables of the Mind app's stylesheet (DEFAULT_TOKENS).
 * Only the glows are always derived, by a per-state recipe measured from those tables.
 *
 * The contrast is held on every surface the app draws the accent on, as the Mind app's
 * own tests pin it today: the canvas, a panel (the accent at 8 %
 * over the canvas), a field inside a card (8 % over a panel) and the selected fill.
 *
 * Pure: no DOM. Colours are lowercase `#rrggbb`; hues are in degrees; shares are whole percents.
 */

// ── States and picks ───────────────────────────────────────────────────────────────────────────

/** The six states an avatar has colours for: the face states plus sleeping, in the cube's order
 *  (the C header's MF_CUBE_STATES). */
export type AvatarState = FaceState | 'sleeping';
export const AVATAR_STATES: readonly AvatarState[] = [
  'idle', 'listening', 'thinking', 'speaking', 'sleeping', 'error',
];

/** The states a person picks by hand. Error is stored with them but only «Armonizar» changes it;
 *  sleeping is always derived from idle. */
export type PickedState = 'idle' | 'listening' | 'thinking' | 'speaking';
export const PICKED_STATES: readonly PickedState[] = ['idle', 'listening', 'thinking', 'speaking'];

/** What is stored: one body colour per picked state, plus error. */
export type AvatarPicks = Readonly<Record<PickedState | 'error', string>>;
type StoredState = keyof AvatarPicks;
const STORED_STATES: readonly StoredState[] = [...PICKED_STATES, 'error'];

export type Theme = 'dark' | 'light';
const THEMES: readonly Theme[] = ['dark', 'light'];

// ── Colour maths: OKLab/OKLCH, WCAG ────────────────────────────────────────────────────────────

/** OKLCH: lightness 0-1, chroma, hue in degrees [0, 360). */
export type Oklch = readonly [l: number, c: number, h: number];

const DEG = Math.PI / 180;

/** `#rrggbb` (any case) → lowercase `#rrggbb`; throws on anything else. */
export function normaliseHex(hex: string): string {
  hexToRgb(hex);
  return hex.toLowerCase();
}

/** sRGB → `#rrggbb`, each channel clamped to 0-255 and rounded. */
const hexOf = (rgb: Rgb): string =>
  '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');

/** OKLCH of a `#rrggbb` colour, the hue in degrees [0, 360). */
export function oklchOf(hex: string): Oklch {
  const [L, C, h] = oklchRad(hexToRgb(hex));
  return [L, C, ((h / DEG) % 360 + 360) % 360];
}

/** The `#rrggbb` nearest to OKLCH (L, C, h degrees), the chroma reduced until it fits sRGB. */
export const hexFromOklch = (L: number, C: number, hDeg: number): string => hexOf(rgbFromOklchRad(L, C, hDeg * DEG));

/** Euclidean distance in OKLab: under ~0.02 is hard to see, under NEW_ENTITY_MIN_DISTANCE two
 *  states are hard to tell apart. */
export function oklabDistance(a: string, b: string): number {
  const [La, Ca, ha] = oklchRad(hexToRgb(a)), [Lb, Cb, hb] = oklchRad(hexToRgb(b));
  return Math.hypot(La - Lb, Ca * Math.cos(ha) - Cb * Math.cos(hb), Ca * Math.sin(ha) - Cb * Math.sin(hb));
}

const luminanceOfRgb = (rgb: Rgb): number => {
  const [r, g, b] = rgb.map(linear) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrastRgb = (a: Rgb, b: Rgb): number => {
  const x = luminanceOfRgb(a), y = luminanceOfRgb(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

/** The WCAG 2 contrast ratio of two `#rrggbb` colours (1 to 21). */
export const contrastRatio = (a: string, b: string): number => contrastRgb(hexToRgb(a), hexToRgb(b));

// ── Contrast targets and the surfaces they are held on ─────────────────────────────────────────

/** WCAG AA for text: the accent on every surface it is drawn on (and canvas-coloured text on the
 *  accent, the send button: the same pair as the accent on the canvas). */
export const AA_TEXT = 4.5;
/** WCAG AA for non-text: a control's border on its surface. */
export const AA_BORDER = 3;
/** The body text (`--text`) on the canvas: AAA, which every canvas the derivation makes holds. */
export const BODY_TEXT_MIN = 7;
/** `--text` in the Mind app's dark and light themes. */
export const TEXT_DARK = '#e6e6e9';
export const TEXT_LIGHT = '#1a1a22';
/** `--tint-panel-bg`: a panel is the accent at this share over the canvas, a field inside a card the
 *  same share again over a panel. */
export const PANEL_SHARE = 8;

/** The surfaces of one theme, for an accent over a canvas. */
interface Surfaces {
  canvas: Rgb;
  panel: Rgb;
  fieldInCard: Rgb;
}
function surfacesOf(accent: Rgb, canvas: Rgb): Surfaces {
  const panel = mixRgb(canvas, accent, PANEL_SHARE / 100);
  return { canvas, panel, fieldInCard: mixRgb(panel, accent, PANEL_SHARE / 100) };
}

/** The selected fill (`--tint-selected`) under selected text: in the dark theme it mixes over
 *  transparent, so it is drawn over the canvas or a panel; in the light theme it mixes with the
 *  canvas, so it is opaque and the same over both. */
function selectedFills(theme: Theme, accent: Rgb, surfaces: Surfaces, percent: number): Rgb[] {
  const share = percent / 100;
  if (theme === 'light') return [mixRgb(surfaces.canvas, accent, share)];
  return [mixRgb(surfaces.canvas, accent, share), mixRgb(surfaces.panel, accent, share)];
}

/** The accent as text: its worst ratio on the canvas, a panel and the selected fill. */
const accentWorst = (theme: Theme, accent: Rgb, surfaces: Surfaces, selectedPercent: number): number =>
  Math.min(
    contrastRgb(accent, surfaces.canvas), contrastRgb(accent, surfaces.panel),
    ...selectedFills(theme, accent, surfaces, selectedPercent).map((fill) => contrastRgb(accent, fill)),
  );

/** Where a border is drawn: a control on the canvas, a panel or a field inside a card; a peer's
 *  bubble on the canvas (the Mind app's tests hold the peer outline on the canvas only). */
type BorderPlace = 'control' | 'bubble';
const placesOf = (surfaces: Surfaces, place: BorderPlace): Rgb[] =>
  place === 'bubble' ? [surfaces.canvas] : [surfaces.canvas, surfaces.panel, surfaces.fieldInCard];

/** A border (the accent at `percent` over transparent): its worst ratio where it is drawn. */
const borderWorst = (accent: Rgb, surfaces: Surfaces, percent: number, place: BorderPlace): number =>
  Math.min(...placesOf(surfaces, place).map((surface) => contrastRgb(mixRgb(surface, accent, percent / 100), surface)));

// ── Tokens ─────────────────────────────────────────────────────────────────────────────────────

/** A colour at an alpha: one glow stop, or the colour of a hover or focus shadow. */
export interface Glow {
  readonly color: string;
  readonly alpha: number;
}
export type GlowStops = readonly [Glow, Glow, Glow];

/** The accent's shares in the theme's mixes, in whole percents. */
export interface Shares {
  /** `--bd-control-rest`: the smallest, never under the default, whose border reaches 3:1 on the
   *  canvas, a panel and a field inside a card. */
  readonly controlRest: number;
  /** `--bd-control-hover`: at least max(default, controlRest + 10), and 3:1 like the rest. */
  readonly controlHover: number;
  /** `--tint-selected`: the largest, never over the default, on which the accent keeps 4.5:1. */
  readonly tintSelected: number;
  /** `--bd-bubble-peer`: the smallest, never under the default, whose outline reaches 3:1 on the
   *  canvas (the bubbles sit on the canvas). */
  readonly bubblePeer: number;
}

/** A state's tokens in one theme. */
export interface ThemeTokens {
  /** `--canvas` (dark) or `--canvas-light`. */
  readonly canvas: string;
  /** `--current-color`: the accent text, borders and the send button's fill. */
  readonly accent: string;
  readonly shares: Shares;
  /** `--glow-c1..3`. */
  readonly glow: GlowStops;
  /** The colour and alpha of `--glow-hover` and `--glow-focus` (their geometry: GLOW_SHADOWS). */
  readonly hover: Glow;
  readonly focus: Glow;
}

/** Everything one state draws with: the body (the face's cube) and the interface in both themes. */
export interface StateTokens {
  readonly body: string;
  readonly dark: ThemeTokens;
  readonly light: ThemeTokens;
}

/** A resolved palette: one set of tokens per state. */
export type AvatarPalette = Readonly<Record<AvatarState, StateTokens>>;

/** Today's shares (the Mind app's stylesheet, root and light layer), the floors a derived state starts
 *  from. */
export const DEFAULT_SHARES: Readonly<Record<Theme, Shares>> = Object.freeze({
  dark: Object.freeze({ controlRest: 60, controlHover: 75, tintSelected: 18, bubblePeer: 55 }),
  light: Object.freeze({ controlRest: 80, controlHover: 90, tintSelected: 8, bubblePeer: 75 }),
});
/** The error rule's dark shares today (`html[data-state='error']`): the tomato needed them. */
export const ERROR_DARK_SHARES: Shares = Object.freeze({ controlRest: 70, controlHover: 85, tintSelected: 12, bubblePeer: 65 });

/** The defaults as stored literals. */
interface LiteralTokens {
  body: string;
  accentDark: string;
  accentLight: string;
  canvasDark: string;
  canvasLight: string;
  /** The dark shares (the light ones are DEFAULT_SHARES.light for every state). */
  darkShares: Shares;
}

/** Today's tables, literal (the Mind app's stylesheet: `--mind-*`, the state rules'
 *  `--canvas` and `--canvas-light`, the light layer's accents, the error rule's shares). The bodies
 *  are the cube's pastels (`CUBE_PASTEL`). */
export const DEFAULT_TOKENS: Readonly<Record<StoredState, Readonly<LiteralTokens>>> = Object.freeze({
  idle: { body: '#a698dd', accentDark: '#b19cd9', accentLight: '#6456b1', canvasDark: '#13121e', canvasLight: '#f6f4fb', darkShares: DEFAULT_SHARES.dark },
  listening: { body: '#eebf5e', accentDark: '#ffc53d', accentLight: '#8a5a00', canvasDark: '#1c150b', canvasLight: '#fbf6ea', darkShares: DEFAULT_SHARES.dark },
  thinking: { body: '#5fb4f2', accentDark: '#00bbff', accentLight: '#146a8c', canvasDark: '#001428', canvasLight: '#f0f7fb', darkShares: DEFAULT_SHARES.dark },
  speaking: { body: '#8ec479', accentDark: '#00ff88', accentLight: '#2e6840', canvasDark: '#001408', canvasLight: '#f1f8f3', darkShares: DEFAULT_SHARES.dark },
  error: { body: '#ec6f5c', accentDark: '#ff5240', accentLight: '#c0301f', canvasDark: '#1a0a0b', canvasLight: '#fbf1f0', darkShares: ERROR_DARK_SHARES },
});
/** Today's sleeping body: idle's #a698dd, greyer. */
export const DEFAULT_SLEEPING_BODY = '#a7a2c0';
/** Mind's own picks: what an entity with no `avatar` block has. */
export const DEFAULT_PICKS: AvatarPicks = Object.freeze(Object.fromEntries(
  STORED_STATES.map((state) => [state, DEFAULT_TOKENS[state].body]),
) as Record<StoredState, string>);

// ── Derivation ─────────────────────────────────────────────────────────────────────────────────

/** The canvases: OKLCH(0.18, min(C, 0.035), h) dark and OKLCH(0.975, min(C, 0.012), h) light. */
export const CANVAS_RULE = { dark: { l: 0.18, maxChroma: 0.035 }, light: { l: 0.975, maxChroma: 0.012 } } as const;
/** The lightness step by which an accent is raised (dark) or lowered (light) until it reads. */
const ACCENT_STEP = 0.01;
/** The most a share goes: the accent itself. */
const FULL = 100;
/** How far the hover border sits above the rest border, at least. */
export const HOVER_ABOVE_REST = 10;

const canvasOf = (theme: Theme, C: number, h: number): string =>
  hexOf(rgbFromOklchRad(CANVAS_RULE[theme].l, Math.min(C, CANVAS_RULE[theme].maxChroma), h));

/** The smallest whole percent from `from` up whose border reaches 3:1 wherever it is drawn. */
function smallestBorder(accent: Rgb, surfaces: Surfaces, from: number, place: BorderPlace): number {
  for (let percent = Math.min(from, FULL); percent < FULL; percent++) {
    if (borderWorst(accent, surfaces, percent, place) >= AA_BORDER) return percent;
  }
  return FULL;
}

/** Each share solved for an accent over a canvas, from the theme's floors (docs/design.md). */
function solveShares(theme: Theme, accentHex: string, canvasHex: string, floors: Shares): Shares {
  const accent = hexToRgb(accentHex), surfaces = surfacesOf(accent, hexToRgb(canvasHex));
  const controlRest = smallestBorder(accent, surfaces, floors.controlRest, 'control');
  const controlHover = smallestBorder(accent, surfaces, Math.max(floors.controlHover, controlRest + HOVER_ABOVE_REST), 'control');
  let tintSelected = floors.tintSelected;
  while (tintSelected > 0 && accentWorst(theme, accent, surfaces, tintSelected) < AA_TEXT) tintSelected--;
  return { controlRest, controlHover, tintSelected, bubblePeer: smallestBorder(accent, surfaces, floors.bubblePeer, 'bubble') };
}

interface Derived {
  accentDark: string;
  accentLight: string;
  canvasDark: string;
  canvasLight: string;
}

/**
 * The canvases and accents of a picked body (the page's `deriveState`, held on every surface): the
 * canvases take the pick's hue at a low chroma; the dark accent is the pick, its lightness raised in
 * 0.01 steps until it reads 4.5:1 on the canvas, a panel and the default selected fill; the light
 * accent the pick lowered until the same holds in the light theme. `achromatic` forces the chroma to
 * 0 everywhere (the neutral theme).
 */
function deriveFromBody(body: string, achromatic = false): Derived {
  const [L, C0, h] = oklchRad(hexToRgb(body));
  const C = achromatic ? 0 : C0;
  const canvasDark = canvasOf('dark', C, h), canvasLight = canvasOf('light', C, h);
  const start = achromatic ? hexOf(rgbFromOklchRad(L, 0, h)) : body;
  const reads = (theme: Theme, accent: string, canvas: string): boolean => {
    const accentRgb = hexToRgb(accent);
    return accentWorst(theme, accentRgb, surfacesOf(accentRgb, hexToRgb(canvas)), DEFAULT_SHARES[theme].tintSelected) >= AA_TEXT;
  };
  let accentDark = start;
  for (let l = L; !reads('dark', accentDark, canvasDark) && l < 1; l += ACCENT_STEP) accentDark = hexOf(rgbFromOklchRad(l, C, h));
  let accentLight = start;
  for (let l = L; !reads('light', accentLight, canvasLight) && l > 0; l -= ACCENT_STEP) accentLight = hexOf(rgbFromOklchRad(l, C, h));
  return { accentDark, accentLight, canvasDark, canvasLight };
}

/** One glow stop's relation to the state's dark accent, in OKLCH: hue offset (degrees), lightness
 *  delta, chroma ratio, alpha. */
export type GlowRecipeStop = readonly [hueOffsetDeg: number, lightnessDelta: number, chromaRatio: number, alpha: number];
export type GlowRecipe = readonly [GlowRecipeStop, GlowRecipeStop, GlowRecipeStop];

/**
 * The dark glows' recipes, one per state, measured once from today's hand-tuned tables
 * (the Mind app's `html[data-state=…] { --glow-c1…c3 }` rules, speaking's opaque dark greens included), so
 * with Mind's default colours the derived glows equal today's (OKLab ≤ 0.01, alpha ≤ 0.01) and a
 * picked colour gets the same relations. Sleeping uses idle's.
 */
export const GLOW_RECIPES: Readonly<Record<FaceState, GlowRecipe>> = Object.freeze({
  idle: [[-2.06, 0.0032, 1.2494, 0.51], [0.59, -0.1937, 1.8982, 0.561], [18.45, -0.1139, 1.4318, 0.451]],
  listening: [[0, 0, 1, 0.51], [28.63, 0.0267, 1.0037, 0.388], [-39.78, -0.0925, 0.9593, 0.349]],
  thinking: [[-17.63, -0.025, 0.8232, 0.6], [-82.38, 0.0287, 1.283, 0.259], [29.55, -0.0856, 0.7401, 0.459]],
  speaking: [[-6.02, -0.5298, 0.3383, 1], [-5.08, -0.1687, 0.8679, 1], [-5.27, -0.2028, 0.4623, 1]],
  error: [[0, 0, 1, 0.51], [24.54, 0.0848, 0.7674, 0.388], [-28.7, -0.019, 0.9884, 0.349]],
});

/** The light theme's glow stops: the light accent at these alphas. */
export const LIGHT_GLOW_ALPHAS = [0.3, 0.22, 0.14] as const;

/** `--glow-hover` and `--glow-focus`: the accent at `alpha`, with the shadow's offset and blur (px). */
export const GLOW_SHADOWS = Object.freeze({
  hover: { dark: { y: 0, blur: 12, alpha: 0.18 }, light: { y: 2, blur: 10, alpha: 0.16 } },
  focus: { dark: { y: 0, blur: 16, alpha: 0.25 }, light: { y: 4, blur: 14, alpha: 0.22 } },
} as const);

const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));

/** The three dark glow stops of a state's recipe applied to its dark accent; `achromatic` forces the
 *  chroma to 0 (the neutral theme). */
export function deriveGlows(accentDark: string, recipe: GlowRecipe, achromatic = false): GlowStops {
  const [La, Ca, ha] = oklchRad(hexToRgb(accentDark));
  return recipe.map(([dh, dL, chromaRatio, alpha]) => ({
    color: hexOf(rgbFromOklchRad(clamp01(La + dL), achromatic ? 0 : Ca * chromaRatio, ha + dh * DEG)),
    alpha,
  })) as unknown as GlowStops;
}

const lightGlows = (accentLight: string): GlowStops =>
  LIGHT_GLOW_ALPHAS.map((alpha) => ({ color: accentLight, alpha })) as unknown as GlowStops;

function themeTokens(theme: Theme, canvas: string, accent: string, floors: Shares, glow: GlowStops): ThemeTokens {
  return {
    canvas, accent, shares: solveShares(theme, accent, canvas, floors), glow,
    hover: { color: accent, alpha: GLOW_SHADOWS.hover[theme].alpha },
    focus: { color: accent, alpha: GLOW_SHADOWS.focus[theme].alpha },
  };
}

function tokensOf(body: string, base: Derived, darkFloors: Shares, recipe: GlowRecipe, achromatic = false): StateTokens {
  return {
    body,
    dark: themeTokens('dark', base.canvasDark, base.accentDark, darkFloors, deriveGlows(base.accentDark, recipe, achromatic)),
    light: themeTokens('light', base.canvasLight, base.accentLight, DEFAULT_SHARES.light, lightGlows(base.accentLight)),
  };
}

/** A stored state's tokens: the literal table when the pick is its default, derived otherwise. */
function storedTokens(state: StoredState, pick: string): StateTokens {
  const literal = DEFAULT_TOKENS[state];
  if (pick === literal.body) return tokensOf(pick, literal, literal.darkShares, GLOW_RECIPES[state]);
  return tokensOf(pick, deriveFromBody(pick), DEFAULT_SHARES.dark, GLOW_RECIPES[state]);
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) deepFreeze(inner);
  }
  return value;
}

/** Sleeping's body: idle's colour, the same hue, HSL saturation × 0.4 and lightness − 0.04
 *  (today's #a7a2c0 from #a698dd, which stays literal). */
export const SLEEPING_RULE = { saturation: 0.4, darken: 0.04 } as const;
export function sleepingBodyOf(idleBody: string): string {
  const idle = normaliseHex(idleBody);
  if (idle === DEFAULT_TOKENS.idle.body) return DEFAULT_SLEEPING_BODY;
  const [h, s, l] = rgbToHsl(hexToRgb(idle));
  return hexOf(hslToRgb([h, s * SLEEPING_RULE.saturation, Math.max(0, l - SLEEPING_RULE.darken)]));
}

/**
 * The resolved palette of an avatar's picks, deeply frozen; missing picks (or none) are Mind's
 * defaults. A state whose pick is its default keeps today's literal tokens; sleeping takes idle's
 * tokens with its own body; every glow is derived.
 */
export function derivePalette(picks?: Partial<AvatarPicks> | null): AvatarPalette {
  const resolved = { ...DEFAULT_PICKS };
  for (const state of STORED_STATES) {
    const pick = picks?.[state];
    if (pick !== undefined) resolved[state] = normaliseHex(pick);
  }
  const byState = Object.fromEntries(STORED_STATES.map((state) => [state, storedTokens(state, resolved[state])])) as
    Record<StoredState, StateTokens>;
  return deepFreeze({ ...byState, sleeping: { ...byState.idle, body: sleepingBodyOf(resolved.idle) } });
}

/** Mind's palette: today's tables, with the glows from the recipes. */
export const DEFAULT_PALETTE: AvatarPalette = derivePalette();

/** The six body colours, in AVATAR_STATES order (what the watch and the entity list carry). */
export const bodiesOf = (palette: AvatarPalette): string[] => AVATAR_STATES.map((state) => palette[state].body);
/** The six dark accents, in AVATAR_STATES order (the watch's accent follows them). */
export const darkAccentsOf = (palette: AvatarPalette): string[] => AVATAR_STATES.map((state) => palette[state].dark.accent);

// ── The neutral theme (outside any entity) ─────────────────────────────────────────────────────

/** The neutral theme's body: OKLCH(0.80, 0, 0). */
export const NEUTRAL_BODY = hexFromOklch(0.8, 0, 0);
/** The theme outside any entity, deeply frozen: the derivation fed an achromatic body, idle's glow
 *  recipe with the chroma forced to 0. Every colour is a grey. */
export const NEUTRAL_TOKENS: StateTokens = deepFreeze(tokensOf(
  NEUTRAL_BODY, deriveFromBody(NEUTRAL_BODY, true), DEFAULT_SHARES.dark, GLOW_RECIPES.idle, true,
));

// ── Contrast checks and warnings ───────────────────────────────────────────────────────────────

/** The WCAG ratios one theme's tokens reach, each the worst over the surfaces it is drawn on. */
export interface ThemeContrast {
  /** The accent as text on the canvas: also canvas-coloured text on the accent (the send button). */
  readonly accentOnCanvas: number;
  readonly accentOnPanel: number;
  /** On the selected fill, over the canvas and (dark) over a panel. */
  readonly accentOnSelected: number;
  /** `--text` on the canvas. */
  readonly text: number;
  /** The control borders at their shares, on the canvas, a panel and a field inside a card. */
  readonly controlRest: number;
  readonly controlHover: number;
  /** The peer bubble's outline on the canvas. */
  readonly bubblePeer: number;
}
export type ContrastReport = Readonly<Record<Theme, ThemeContrast>>;

function themeContrast(theme: Theme, tokens: ThemeTokens): ThemeContrast {
  const accent = hexToRgb(tokens.accent), surfaces = surfacesOf(accent, hexToRgb(tokens.canvas));
  return {
    accentOnCanvas: contrastRgb(accent, surfaces.canvas),
    accentOnPanel: contrastRgb(accent, surfaces.panel),
    accentOnSelected: Math.min(...selectedFills(theme, accent, surfaces, tokens.shares.tintSelected)
      .map((fill) => contrastRgb(accent, fill))),
    text: contrastRatio(theme === 'dark' ? TEXT_DARK : TEXT_LIGHT, tokens.canvas),
    controlRest: borderWorst(accent, surfaces, tokens.shares.controlRest, 'control'),
    controlHover: borderWorst(accent, surfaces, tokens.shares.controlHover, 'control'),
    bubblePeer: borderWorst(accent, surfaces, tokens.shares.bubblePeer, 'bubble'),
  };
}

/** What the settings readout shows, and what the grid test holds. */
export function contrastReport(tokens: StateTokens): ContrastReport {
  return { dark: themeContrast('dark', tokens.dark), light: themeContrast('light', tokens.light) };
}

/** Whether every pair passes in both themes: the accent 4.5:1, body text 7:1, borders 3:1. */
export const passesAA = (report: ContrastReport): boolean => THEMES.every((theme) => {
  const r = report[theme];
  return r.accentOnCanvas >= AA_TEXT && r.accentOnPanel >= AA_TEXT && r.accentOnSelected >= AA_TEXT
    && r.text >= BODY_TEXT_MIN && r.controlRest >= AA_BORDER && r.controlHover >= AA_BORDER && r.bubblePeer >= AA_BORDER;
});

/** The picker's warnings (never a refusal). */
export interface PickWarnings {
  /** The body hardly shows on its dark canvas (under 3:1). */
  faint: boolean;
  /** The body sits close to the error colour's hue (both chromatic, hues within 14°, not dark). */
  nearError: boolean;
}
const NEAR_ERROR = { minChroma: 0.08, maxHueDeg: 14, minLightness: 0.5 } as const;
/**
 * The warnings for one row's colour, measured against the entity's own error colour (the tomato, or
 * what «Armonizar» proposed). Which rows show which warning is the settings UI's to decide (block G);
 * the plan warns on every picked row, speaking included.
 */
export function pickWarnings(body: string, error: string = DEFAULT_PICKS.error): PickWarnings {
  const [L, C, h] = oklchOf(body);
  const [, errorC, errorH] = oklchOf(error);
  const hueGap = Math.abs(((h - errorH + 540) % 360) - 180);
  return {
    faint: contrastRatio(body, canvasOf('dark', C, h * DEG)) < AA_BORDER,
    nearError: C > NEAR_ERROR.minChroma && errorC > NEAR_ERROR.minChroma && hueGap < NEAR_ERROR.maxHueDeg
      && L > NEAR_ERROR.minLightness,
  };
}

// ── The tested pastels ─────────────────────────────────────────────────────────────────────────

/** The picker's 16 tested pastels: OKLCH(0.78, 0.11, 10° + i × 22.5°), as literals. */
export const PASTEL_RULE = { l: 0.78, c: 0.11, firstHueDeg: 10, stepDeg: 22.5 } as const;
export const PASTELS: readonly string[] = Object.freeze([
  '#f499a7', '#f59d8a', '#eea471', '#deae62', '#c8b962', '#abc372', '#8aca8b', '#69cea9',
  '#51cec7', '#52cae1', '#6bc3f4', '#8ab9fd', '#a9b0fd', '#c5a6f2', '#db9fde', '#eb9ac4',
]);

// ── «Armonizar» (Harmonise) ────────────────────────────────────────────────────────────────────

/** The schemes the app's «Armonizar» (Harmonise) button cycles through, in order: «Como Mind»
 *  (like Mind: Mind's own hue offsets), «Vecinos» (neighbours: analogous) and «Opuestos»
 *  (opposites: a triad). */
export type HarmonyScheme = 'likeMind' | 'neighbours' | 'opposites';
export const HARMONY_SCHEMES: readonly HarmonyScheme[] = ['likeMind', 'neighbours', 'opposites'];
const HARMONISED: readonly Exclude<PickedState, 'idle'>[] = ['listening', 'thinking', 'speaking'];

const signedHueGapDeg = (fromDeg: number, toDeg: number): number => ((toDeg - fromDeg + 540) % 360) - 180;

/** Each scheme's hue offsets from idle, in degrees, for listening, thinking and speaking. */
export const HARMONY_OFFSETS_DEG: Readonly<Record<HarmonyScheme, readonly [number, number, number]>> = Object.freeze({
  likeMind: HARMONISED.map((state) =>
    signedHueGapDeg(oklchOf(DEFAULT_TOKENS.idle.body)[2], oklchOf(DEFAULT_TOKENS[state].body)[2])) as unknown as [number, number, number],
  neighbours: [30, -30, 60],
  opposites: [120, -120, 180],
});

/** The error rule: the tomato's hue leaning 30 % towards idle's, clamped to 15°-35° (always red);
 *  the palette's chroma but never under 85 % of the tomato's; the tomato's own lightness. The clamp
 *  keeps `roundingMarginDeg` inside the band, so the stored 8-bit colour stays in it. */
export const ERROR_RULE = { lean: 0.3, hueMinDeg: 15, hueMaxDeg: 35, roundingMarginDeg: 0.5, chromaFloor: 0.85 } as const;

/** Error's proposal for an idle colour, under ERROR_RULE. */
export function harmoniseError(idle: string): string {
  const [, idleC, idleH] = oklchOf(idle);
  const [tomatoL, tomatoC, tomatoH] = oklchOf(DEFAULT_TOKENS.error.body);
  const { lean, hueMinDeg, hueMaxDeg, roundingMarginDeg: margin, chromaFloor } = ERROR_RULE;
  const hue = Math.min(hueMaxDeg - margin, Math.max(hueMinDeg + margin, tomatoH + lean * signedHueGapDeg(tomatoH, idleH)));
  return hexFromOklch(tomatoL, Math.max(idleC, tomatoC * chromaFloor), hue);
}

/**
 * «Armonizar»: from the idle colour, propose listening, thinking and speaking (each at its default's
 * lightness, idle's chroma, idle's hue plus the scheme's offset) and error (ERROR_RULE). It only
 * proposes picks; derivePalette then fixes every accent's contrast.
 */
export function harmonise(idle: string, scheme: HarmonyScheme): AvatarPicks {
  const idleHex = normaliseHex(idle);
  const [, idleC, idleH] = oklchOf(idleHex);
  const offsets = HARMONY_OFFSETS_DEG[scheme];
  const proposed = Object.fromEntries(HARMONISED.map((state, i) =>
    [state, hexFromOklch(oklchOf(DEFAULT_TOKENS[state].body)[0], idleC, idleH + offsets[i]!)]));
  return { idle: idleHex, ...proposed, error: harmoniseError(idleHex) } as AvatarPicks;
}

// ── A new entity's avatar ──────────────────────────────────────────────────────────────────────

/** Under this OKLab distance two states' colours would be hard to tell apart. */
export const NEW_ENTITY_MIN_DISTANCE = 0.08;

export interface NewEntityAvatar<Shape extends string> {
  shape: Shape;
  picks: AvatarPicks;
}

const tooClose = (hex: string, others: readonly string[]): boolean =>
  others.some((other) => oklabDistance(hex, other) < NEW_ENTITY_MIN_DISTANCE);

/**
 * A new entity's starting avatar (docs/design.md): a shape uniformly among `shapeIds`; idle a
 * random tested pastel not within NEW_ENTITY_MIN_DISTANCE of Mind's idle; listening, thinking and
 * speaking keep Mind's colours unless one repeats a colour already chosen (the new idle, or a state
 * just replaced), and then take a random pastel at least that far from all four current colours;
 * error stays the tomato. `random` must return floats in [0, 1) (`seededRandom` in tests).
 */
export function rollNewEntityAvatar<Shape extends string>(
  random: () => number, shapeIds: readonly Shape[],
): NewEntityAvatar<Shape> {
  const choose = <T>(list: readonly T[], what: string): T => {
    const draw = random();
    if (!(draw >= 0 && draw < 1)) throw new RangeError(`random() must return a number in [0, 1), got ${draw}`);
    const picked = list[Math.floor(draw * list.length)];
    if (picked === undefined) throw new RangeError(`no ${what} to choose from`);
    return picked;
  };
  const shape = choose(shapeIds, 'shape');
  const current: Record<PickedState, string> = {
    idle: choose(PASTELS.filter((hex) => !tooClose(hex, [DEFAULT_TOKENS.idle.body])), 'idle pastel'),
    listening: DEFAULT_TOKENS.listening.body,
    thinking: DEFAULT_TOKENS.thinking.body,
    speaking: DEFAULT_TOKENS.speaking.body,
  };
  const chosen = [current.idle];
  for (const state of HARMONISED) {
    if (!tooClose(current[state], chosen)) continue;
    const four = PICKED_STATES.map((other) => current[other]);
    current[state] = choose(PASTELS.filter((hex) => !tooClose(hex, four)), `pastel for ${state}`);
    chosen.push(current[state]);
  }
  return { shape, picks: Object.freeze({ ...current, error: DEFAULT_TOKENS.error.body }) };
}
