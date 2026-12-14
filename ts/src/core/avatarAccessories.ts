/*
 * The avatar accessories' catalogue (docs/design.md, "Accessories"): the ids an app stores in
 * entity.json's `avatar.accessories` and the watch stores as an index, the four slots a Mind wears them
 * in, how a stored value is read back, and the colours an accessory is drawn with. Nothing here draws:
 * the geometry comes in the blocks that follow. Pure: no DOM.
 *
 * `AVATAR_ACCESSORIES` is APPEND-ONLY, as the shapes are: an accessory's index never changes, so a new
 * one goes at the end and a retired one keeps its slot. The C engine reads the same table through the
 * generated header (MF_AVATAR_ACCESSORIES).
 */
import { hexToRgb, hslToRgb, mixRgb, rgbToHsl, type Rgb } from './colour.js';
import { featureOf } from './oklab.js';

export const AVATAR_ACCESSORIES = [
  'copa', 'gorro', 'boina', 'corona', 'lazo', 'brote', 'gafas', 'gafasdesol', 'monoculo', 'manillar', 'morsa',
  'bigotito', 'pajarita', 'bufanda',
] as const;

export type AvatarAccessoryId = (typeof AVATAR_ACCESSORIES)[number];

/** Where an accessory is worn; a Mind wears at most one accessory per slot. */
export const ACCESSORY_SLOTS = ['head', 'eyes', 'face', 'neck'] as const;

export type AccessorySlot = (typeof ACCESSORY_SLOTS)[number];

/** What an accessory is: the six drawn as the body's own geometry (hats, bow, sprout, bow tie, scarf)
 *  against the three drawn in the face layer (eyewear, moustaches). */
export type AccessoryKind = 'hat' | 'bow' | 'sprout' | 'bowtie' | 'scarf' | 'eyewear' | 'moustache';

export interface AvatarAccessory {
  readonly id: AvatarAccessoryId;
  readonly slot: AccessorySlot;
  readonly kind: AccessoryKind;
  /** The main colour (`#rrggbb`): the one a colour picker changes. */
  readonly main: string;
  /** The second colour (band, flowers, fringe), `#rrggbb`; the main colour when the accessory has one only. */
  readonly accent: string;
  /** The name a picker shows. */
  readonly label: string;
}

const accessory = (
  id: AvatarAccessoryId, slot: AccessorySlot, kind: AccessoryKind, label: string, main: string, accent: string = main,
): AvatarAccessory => ({ id, slot, kind, label, main, accent });

const ROWS: readonly AvatarAccessory[] = [
  accessory('copa', 'head', 'hat', 'Sombrero de copa', '#ece3d5', '#3a3346'),
  accessory('gorro', 'head', 'hat', 'Gorro de lana', '#ee7d4f', '#f8eddd'),
  accessory('boina', 'head', 'hat', 'Boina', '#d24a5f'),
  accessory('corona', 'head', 'hat', 'Corona', '#f3c24f', '#ef6f6c'),
  accessory('lazo', 'head', 'bow', 'Lazo', '#f2809e'),
  accessory('brote', 'head', 'sprout', 'Brote', '#4e8c3c', '#a6d84f'),
  accessory('gafas', 'eyes', 'eyewear', 'Gafas redondas', '#33293f'),
  accessory('gafasdesol', 'eyes', 'eyewear', 'Gafas de sol', '#25222e'),
  accessory('monoculo', 'eyes', 'eyewear', 'Monóculo', '#e2ae3c'),
  accessory('manillar', 'face', 'moustache', 'Bigote manillar', '#5b3d2e'),
  accessory('morsa', 'face', 'moustache', 'Bigote morsa', '#5b3d2e'),
  accessory('bigotito', 'face', 'moustache', 'Bigote fino', '#3c2a22'),
  accessory('pajarita', 'neck', 'bowtie', 'Pajarita', '#d4485a'),
  accessory('bufanda', 'neck', 'scarf', 'Bufanda', '#e5604c', '#f6e8d3'),
];

/** Each accessory's row, in `AVATAR_ACCESSORIES` order (a missing id fails the typecheck). */
export const AVATAR_ACCESSORY_TABLE: Readonly<Record<AvatarAccessoryId, AvatarAccessory>> = Object.fromEntries(
  ROWS.map((row) => [row.id, row]),
) as Record<AvatarAccessoryId, AvatarAccessory>;

export function isAvatarAccessory(value: unknown): value is AvatarAccessoryId {
  return typeof value === 'string' && (AVATAR_ACCESSORIES as readonly string[]).includes(value);
}

/** The slot an accessory is worn in. */
export function accessorySlot(id: AvatarAccessoryId): AccessorySlot {
  return AVATAR_ACCESSORY_TABLE[id].slot;
}

/** One worn accessory; `colour` (`#rrggbb`, lower case) replaces its main colour. */
export interface AccessoryPick {
  readonly id: AvatarAccessoryId;
  readonly colour?: string;
}

/** What a Mind wears: at most one accessory per slot, and whether they all take the state's colour. */
export interface AvatarAccessories {
  readonly head?: AccessoryPick;
  readonly eyes?: AccessoryPick;
  readonly face?: AccessoryPick;
  readonly neck?: AccessoryPick;
  /** Draw every accessory in the body's colour (deeper) instead of its own. */
  readonly tint?: boolean;
}

const HEX = /^#[0-9a-f]{6}$/i;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function parsePick(slot: AccessorySlot, value: unknown): AccessoryPick | undefined {
  if (!isRecord(value) || !isAvatarAccessory(value.id) || accessorySlot(value.id) !== slot) return undefined;
  const colour = value.colour;
  return typeof colour === 'string' && HEX.test(colour) ? { id: value.id, colour: colour.toLowerCase() } : { id: value.id };
}

/**
 * What a stored value says an avatar wears (entity.json's `avatar.accessories`), read defensively: a slot
 * whose id is unknown, or belongs to another slot, is left out; a colour that is not `#rrggbb` is dropped
 * and the accessory keeps its own; `tint` counts only as `true`. Anything that is not an object is
 * nothing worn. The result has only the keys that are set.
 */
export function parseAvatarAccessories(value: unknown): AvatarAccessories {
  if (!isRecord(value)) return {};
  const worn: { -readonly [K in keyof AvatarAccessories]: AvatarAccessories[K] } = {};
  for (const slot of ACCESSORY_SLOTS) {
    const pick = parsePick(slot, value[slot]);
    if (pick) worn[slot] = pick;
  }
  if (value.tint === true) worn.tint = true;
  return worn;
}

/**
 * The framing while a head accessory is worn (docs/design.md, "Body accessories: drawn"): the face's box
 * is too small for a hat, so the whole view (the body, its accessories and the face) is drawn at `zoom`
 * about the box's centre and lowered by `drop` box units, as the accessories prototype frames it (its
 * `VIEW`: 0.8, and 0.035 of the box). The breath is added after it. Without a head accessory the view is
 * as it always was.
 */
export const HEAD_ACCESSORY_VIEW = { zoom: 0.8, drop: 3.5 } as const;

/** The most parts a body accessory is drawn with (the scarf has 5): the web packs a colour and a bend for
 *  each (avatarShading.ts), the C engine keeps a map for each (mc_mesh.c, MF_ACCESSORY_PARTS_MAX). */
export const ACCESSORY_PARTS_MAX = 8;

/** The view's zoom and drop (box units, down) for what is worn: the head view with a head accessory,
 *  else none (zoom 1, drop 0). */
export function accessoryView(worn: AvatarAccessories | null | undefined): { readonly zoom: number; readonly drop: number } {
  return worn?.head ? HEAD_ACCESSORY_VIEW : { zoom: 1, drop: 0 };
}

/** The three colours an accessory is drawn with (0-255, unrounded). */
export interface AccessoryColours {
  readonly main: Rgb;
  /** The main colour, deeper: shadowed parts. */
  readonly dark: Rgb;
  readonly accent: Rgb;
}

/** How much deeper `dark` is than `main`: the prototype's lightness factors (own colour, tinted). */
export const ACCESSORY_DARKEN = { own: 0.2, tinted: 0.25 } as const;
/** How far toward white the state's colour goes for a tinted accessory's accent. */
export const ACCESSORY_TINT_ACCENT_WHITE = 0.55;

const darken = (rgb: Rgb, amount: number): Rgb => {
  const [h, s, l] = rgbToHsl(rgb);
  return hslToRgb([h, s, Math.max(0, l * (1 - amount))]);
};

/**
 * The colours an accessory is drawn with. Its own: the pick's colour (or the catalogue's main), the
 * catalogue's accent, and the main one's `dark`. Tinted: the body's `featureOf` colour as the main (the
 * face's colour, in OKLCH), its `dark`, and the body's colour mixed toward white as the accent.
 */
export function accessoryColours(
  id: AvatarAccessoryId, pick: AccessoryPick | undefined, body: Rgb, tint: boolean,
): AccessoryColours {
  if (tint) {
    const main = featureOf(body);
    return { main, dark: darken(main, ACCESSORY_DARKEN.tinted), accent: mixRgb(body, [255, 255, 255], ACCESSORY_TINT_ACCENT_WHITE) };
  }
  const row = AVATAR_ACCESSORY_TABLE[id];
  const main = hexToRgb(pick?.colour ?? row.main);
  return { main, dark: darken(main, ACCESSORY_DARKEN.own), accent: hexToRgb(row.accent) };
}
