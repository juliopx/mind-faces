import {
  FIRST_STEP_MS, MAX_STEP_MS, MOUTH_CHAR_MS, MOUTH_DEFAULT, MOUTH_FALLBACK, MOUTH_LETTERS,
  MOUTH_OPEN, MOUTH_PAUSES, MOUTH_SMOOTHING, MOUTH_VOWELS,
} from './motionConstants.js';
import { perFrame } from './faceMotion.js';
import { randomRange } from './random.js';

/*
 * The mouth: MF's phoneme mouth, exact, with two drivers. `mouthWord` is MF's `setMouthMoving(active, text)` for voice (the host wires it to
 * the spoken word); `babble` is the text-mode talking loop (the host wires it to the stream): a
 * syllable generator over the same table, timings and smoothing. Stepped by the face loop with
 * the same clamped dt as the motion, so a new word cancels the old sequence on the next frame.
 */

/** MF `estimateMouthOpening`: the mouth's scaleY for one character. */
export function estimateMouthOpening(char: string, random: () => number): number {
  const c = char.toLowerCase();
  if (MOUTH_LETTERS.a.includes(c)) return MOUTH_OPEN.a;
  if (MOUTH_LETTERS.e.includes(c)) return MOUTH_OPEN.e;
  if (MOUTH_LETTERS.o.includes(c)) return MOUTH_OPEN.o;
  if (MOUTH_LETTERS.i.includes(c)) return MOUTH_OPEN.i;
  if (MOUTH_LETTERS.u.includes(c)) return MOUTH_OPEN.u;
  if (MOUTH_LETTERS.labial.includes(c)) return MOUTH_OPEN.labial;
  if (MOUTH_LETTERS.dental.includes(c)) return MOUTH_OPEN.dental;
  if (MOUTH_PAUSES.includes(c)) return MOUTH_OPEN.pause;
  return randomRange(random, MOUTH_DEFAULT[0], MOUTH_DEFAULT[1]);
}

/** MF `playWordAnimation`'s rhythm: 90 ms a vowel `aeiouáéíóú`, 120 ms a space, `.` or
 *  `,`, 60 ms anything else. */
export function charDuration(char: string): number {
  if (MOUTH_VOWELS.includes(char.toLowerCase())) return MOUTH_CHAR_MS.vowel;
  if (MOUTH_PAUSES.includes(char)) return MOUTH_CHAR_MS.pause;
  return MOUTH_CHAR_MS.consonant;
}

/** MF's last-word pick in `setMouthMoving`: the text's last whitespace-separated word,
 *  or the whole text when that is empty. */
export function lastWord(text: string): string {
  return text.trim().split(/\s+/).at(-1) || text;
}

/** The babble's alphabet: the consonants and the vowels its syllables are drawn from, uniformly. */
export const BABBLE_CONSONANTS = 'bpmfvtdnlrsgkc';
export const BABBLE_VOWELS = 'aeiou';
/** A pseudo-word has 1 to this many consonant-vowel syllables. */
export const BABBLE_MAX_SYLLABLES = 3;
/** The share of pseudo-words that end in a full stop, and in a comma (drawn from one number: below
 *  the first a stop, below their sum a comma). */
export const BABBLE_STOP_CHANCE = 1 / 12;
export const BABBLE_COMMA_CHANCE = 1 / 7;

/**
 * The babble's next pseudo-word: 1-3 consonant-vowel syllables, then a space; one word in
 * seven ends in a comma and one in twelve in a full stop (a longer pause, as MF's `.`/`,` hold
 * 120 ms with the mouth at rest). Every character goes through MF's table and timings.
 */
export function babbleWord(random: () => number): string {
  const pick = (set: string) => set[Math.floor(random() * set.length)]!;
  const syllables = 1 + Math.floor(random() * BABBLE_MAX_SYLLABLES);
  let word = '';
  for (let i = 0; i < syllables; i++) word += pick(BABBLE_CONSONANTS) + pick(BABBLE_VOWELS);
  const end = random();
  if (end < BABBLE_STOP_CHANCE) return `${word}. `;
  return word + (end < BABBLE_STOP_CHANCE + BABBLE_COMMA_CHANCE ? ', ' : ' ');
}

export class Mouth {
  private readonly random: () => number;
  private active = false;
  private babbling = false;
  /** The characters still to play and when the current one ends (the mouth's own clock). */
  private sequence: string[] = [];
  private charEnd = 0;
  private clock = 0;
  private lastNow: number | null = null;
  private target = 1;
  private scale = 1;

  constructor({ random = Math.random }: { random?: () => number } = {}) {
    this.random = random;
  }

  get moving(): boolean { return this.active; }
  get isBabbling(): boolean { return this.babbling; }
  get opening(): number { return this.scale; }
  get targetOpening(): number { return this.target; }

  /**
   * MF `setMouthMoving(active, text)` for voice: a word plays its last word character
   * by character, a new word cancels the previous sequence; `null` closes the mouth at once
   * (scale 1). As in MF, no word at all (`undefined`) moves to the fallback opening,
   * while an empty one plays nothing and leaves the opening where it is.
   */
  mouthWord(word?: string | null): void {
    this.babbling = false;
    this.sequence = [];
    if (word === null) { this.rest(); return; }
    this.activate();
    if (word === undefined) {
      this.target = randomRange(this.random, MOUTH_FALLBACK[0], MOUTH_FALLBACK[1]);
      return;
    }
    this.play(lastWord(word));
  }

  /** The text-mode talking loop: on, it plays pseudo-words until turned off; off, the mouth
   *  closes at once, as MF's `setMouthMoving(false)`. */
  babble(on: boolean): void {
    if (on === this.babbling) return;
    this.sequence = [];
    if (!on) { this.babbling = false; this.rest(); return; }
    this.activate();
    this.babbling = true;
    this.play(babbleWord(this.random));
  }

  private activate(): void {
    if (!this.active) { this.active = true; this.lastNow = null; }
  }

  private rest(): void {
    this.active = false;
    this.target = 1;
    this.scale = 1;
    this.lastNow = null;
  }

  private play(text: string): void {
    this.sequence = [...text];
    this.charEnd = this.clock;
    this.nextChar();
  }

  /** MF `playWordAnimation`: the character's opening, held for its duration. */
  private nextChar(): void {
    if (this.sequence.length === 0 && this.babbling) this.sequence = [...babbleWord(this.random)];
    const char = this.sequence.shift();
    if (char === undefined) return;
    this.target = estimateMouthOpening(char, this.random);
    this.charEnd += charDuration(char);
  }

  /** One frame (MF `animateMouthSmooth`): advance the sequence, then smooth the scale by
   *  0.4 per 60 Hz frame. Returns the mouth's scaleY. */
  tick(now: number): number {
    if (!this.active) return 1;
    const dt = this.lastNow === null
      ? FIRST_STEP_MS
      : Math.max(0, Math.min(MAX_STEP_MS, now - this.lastNow));
    this.lastNow = now;
    this.clock += dt;
    while ((this.sequence.length > 0 || this.babbling) && this.clock >= this.charEnd) {
      this.nextChar();
    }
    this.scale += (this.target - this.scale) * perFrame(MOUTH_SMOOTHING, dt);
    return this.scale;
  }
}
