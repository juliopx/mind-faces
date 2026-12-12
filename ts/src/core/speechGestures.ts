import { randomRange } from './random.js';

/*
 * Head gestures while Mind speaks: MF's `decideGesture` and `generateGesture`,
 * exact. The state MF kept in module globals lives in a
 * `GestureState` so every face has its own; the random source is injected (seeded in tests).
 */

export type GestureLanguage = 'es' | 'en';

/** MF's Spanish emphasis words, and their English
 *  equivalents for an English entity (the port's addition; the host passes the entity's language). */
export const EMPHASIS_WORDS: Readonly<Record<GestureLanguage, readonly string[]>> = {
  es: [
    'muy', 'mucho', 'nunca', 'siempre', 'todo', 'nada',
    'importante', 'claro', 'exacto', 'bien', 'mal',
    'sí', 'no', 'pero', 'porque', 'entonces',
    'primero', 'segundo', 'tercero', 'finalmente',
  ],
  en: [
    'very', 'much', 'never', 'always', 'all', 'nothing',
    'important', 'clearly', 'exactly', 'well', 'bad',
    'yes', 'no', 'but', 'because', 'then',
    'first', 'second', 'third', 'finally',
  ],
};

/** `decideGesture`'s numbers: the chance of a gesture on the word after a `,` or `.`;
 *  the chance on any word once GESTURE_RANDOM_FROM_WORDS words passed without one; and the count of
 *  words after which a gesture always comes. */
export const GESTURE_AFTER_PAUSE_CHANCE = 0.6;
export const GESTURE_RANDOM_CHANCE = 0.4;
export const GESTURE_RANDOM_FROM_WORDS = 3;
export const GESTURE_FORCED_AT_WORDS = 6;

/** One kind of gesture: the head's offset from the speech base (deg: x nods, y turns) and how long
 *  it takes (ms), each a [min, max) range. */
export interface GestureRanges {
  readonly x: readonly [number, number];
  readonly y: readonly [number, number];
  readonly ms: readonly [number, number];
}

/** `generateGesture`'s offsets per punctuation: `?` lifts the chin, `!` nods, `,` or
 *  `;` shifts sideways; after anything else a nod (GESTURE_NOD_CHANCE) or a sway. */
export type GestureKind = 'question' | 'exclaim' | 'pause' | 'nod' | 'sway';
export const GESTURE_RANGES: Readonly<Record<GestureKind, GestureRanges>> = {
  question: { x: [-8, -4], y: [-5, 5], ms: [350, 550] },
  exclaim: { x: [3, 7], y: [-4, 4], ms: [250, 450] },
  pause: { x: [-3, 3], y: [-7, 7], ms: [400, 650] },
  nod: { x: [2, 6], y: [-4, 4], ms: [300, 500] },
  sway: { x: [-4, 4], y: [-8, 8], ms: [350, 600] },
};
/** After plain text, the chance the gesture is a nod rather than a sway. */
export const GESTURE_NOD_CHANCE = 0.6;
/** The Z tilt (deg, times the alternating direction): after `?` and `!`, after `,`/`;`, and after
 *  anything else. */
export const GESTURE_TILT_DEG = {
  strong: [1.5, 3], pause: [0.8, 1.5], plain: [0.5, 1.5],
} as const;

export interface GestureState {
  /** The speech base the gestures are offsets from. */
  speechBaseX: number;
  speechBaseY: number;
  wordsSinceLastGesture: number;
  lastPunctuation: string;
  /** +1/-1, flipped at each sentence end. */
  tiltDirection: number;
}

export interface SpeechGesture {
  targetOffsetX: number;
  targetOffsetY: number;
  targetOffsetZ: number;
  duration: number;
}

export const newGestureState = (): GestureState => ({
  speechBaseX: 0, speechBaseY: 0, wordsSinceLastGesture: 0, lastPunctuation: '', tiltDirection: 1,
});

/** Punctuation and quotes around a spoken word ("no,", "¡claro!"). MF's TTS boundary words came
 *  without it; the voice script's words carry it (`SpeechWord.spoken`), so the port strips it before
 *  the emphasis lookup, as the approved prototype does. */
const WORD_PUNCTUATION = /[¡¿?!.,;:"'«»“”()]/g;

/** Whether this word gets a gesture: always after `?`, on an emphasis word, 60%
 *  after `,` or `.`, 40% from the 3rd word on, always at the 6th. */
export function decideGesture(word: string, state: GestureState, random: () => number,
  language: GestureLanguage = 'es'): boolean {
  const lower = word.toLowerCase().replace(WORD_PUNCTUATION, '').trim();
  if (state.lastPunctuation === '?') return true;
  if (EMPHASIS_WORDS[language].includes(lower)) return true;
  if ((state.lastPunctuation === ',' || state.lastPunctuation === '.')
    && random() < GESTURE_AFTER_PAUSE_CHANCE) {
    state.lastPunctuation = '';
    return true;
  }
  if (state.wordsSinceLastGesture >= GESTURE_RANDOM_FROM_WORDS && random() < GESTURE_RANDOM_CHANCE) {
    return true;
  }
  if (state.wordsSinceLastGesture >= GESTURE_FORCED_AT_WORDS) return true;
  return false;
}

/** The gesture for the text so far: `?` lifts the chin, `!` nods, `,`/`;` shift
 *  sideways with a softer tilt, anything else is a 60% nod or a 40% lateral move. The Z tilt
 *  alternates at each sentence end. Targets are absolute: the speech base plus the offset. */
export function generateGesture(
  fullText: string, state: GestureState, random: () => number,
): SpeechGesture {
  const r = ([min, max]: readonly [number, number]) => randomRange(random, min, max);
  // One gesture's draws in MF's order: x, then y, then the duration.
  const draw = ({ x, y, ms }: GestureRanges): [number, number, number] => [r(x), r(y), r(ms)];

  const trimmed = fullText.trimEnd();
  const lastChar = trimmed.charAt(trimmed.length - 1);
  if (lastChar === '.' || lastChar === '?' || lastChar === '!') state.tiltDirection *= -1;
  let offsetZ = state.tiltDirection * r(GESTURE_TILT_DEG.strong);
  let offsetX: number;
  let offsetY: number;
  let duration: number;

  if (lastChar === '?') {
    [offsetX, offsetY, duration] = draw(GESTURE_RANGES.question);
  } else if (lastChar === '!') {
    [offsetX, offsetY, duration] = draw(GESTURE_RANGES.exclaim);
  } else if (lastChar === ',' || lastChar === ';') {
    [offsetX, offsetY, duration] = draw(GESTURE_RANGES.pause);
    offsetZ = state.tiltDirection * r(GESTURE_TILT_DEG.pause);
  } else {
    const nod = random() < GESTURE_NOD_CHANCE;
    [offsetX, offsetY, duration] = draw(nod ? GESTURE_RANGES.nod : GESTURE_RANGES.sway);
    offsetZ = state.tiltDirection * r(GESTURE_TILT_DEG.plain);
  }
  return {
    targetOffsetX: state.speechBaseX + offsetX,
    targetOffsetY: state.speechBaseY + offsetY,
    targetOffsetZ: offsetZ,
    duration,
  };
}

/** MF's punctuation pickup in `onSpeechBoundary`: the text's last character, when it
 *  is one of `?!.,;:`. MF's `includes('')` is true, so an empty text clears it; kept. */
export function notePunctuation(fullText: string, state: GestureState): void {
  const trimmed = fullText.trimEnd();
  const lastChar = trimmed.charAt(trimmed.length - 1);
  if ('?!.,;:'.includes(lastChar)) state.lastPunctuation = lastChar;
}
