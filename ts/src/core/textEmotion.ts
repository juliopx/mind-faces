import { EmotionScanner, type ExpressionEntry } from '../catalogue/index.js';
import type { EmotionClock, EmotionStore } from './emotionStore.js';

/*
 * Text mode drives the face. One
 * driver follows the running assistant reply:
 *
 * - Emotions: an `EmotionScanner` over the reply's text parts. A push reads the whole reply, so
 *   deltas are coalesced and the scanner is pushed at most every `TEXT_PUSH_INTERVAL_MS`; what it
 *   finds goes to the emotion store, which dwells and collapses a backlog. At turn end `finish()`
 *   shows a glyph at the very end and the store holds the last emotion.
 * - Seeding: a reply first seen while the store was cleared (mount, reconnect, replay, entity
 *   switch) or after a pause in driving, and one whose map changed, starts at its current length:
 *   the last glyph so far shows, past glyphs and words are never replayed. A reply that starts
 *   after the thread was seen idle is a live turn and is followed from its first character.
 * - Mouth: the babble loop runs while text deltas keep arriving and stops on a pause of
 *   `TEXT_MOUTH_IDLE_MS`, on a tool or thinking part and at turn end.
 * - Gestures: each completed word goes to `speechBoundary`, at least `WORD_GAP_MS` apart; words more
 *   than `WORD_BACKLOG_MAX` behind are dropped.
 *
 * Nothing is driven while voice owns the face or when MindFaces is off: `suppressed` /
 * `enabled` make the driver inactive, and it reseeds when it is active again. A consolidation does
 * not silence it: a live turn shows its emotions even while Mind sleeps (design decision).
 * Pure of React: `useTextEmotion` only feeds it what the thread holds.
 */

/** The scanner is pushed at most this often (a push reads the whole reply). */
export const TEXT_PUSH_INTERVAL_MS = 100;
/** The babble mouth stops after this long without a text delta (tuned on a live deployment). */
export const TEXT_MOUTH_IDLE_MS = 400;
/** Word boundaries reach the head at least this far apart. */
export const WORD_GAP_MS = 80;
/** Words queued beyond this many are dropped, oldest first. */
export const WORD_BACKLOG_MAX = 6;
/** How much of the text up to a word is passed with it (its last 64 characters); the gesture decision
 *  reads only the last one, for the punctuation. */
const WORD_CONTEXT_CHARS = 64;

export interface TextTurn {
  id: string;
  /** The reply's text parts, joined. */
  text: string;
  /** What the reply is doing now: writing text, or a tool call, thinking or anything else. */
  tail: 'text' | 'other';
  running: boolean;
}

export interface TextObservation {
  /** The last assistant reply that is not historical, or null when there is none. */
  turn: TextTurn | null;
  entries: readonly ExpressionEntry[];
  /** The entity's MindFaces switch. */
  enabled: boolean;
  /** Voice owns the face. */
  suppressed: boolean;
}

/** What the driver moves on the face: `faceLoop()` in the app. */
export interface TextFacePort {
  babble(on: boolean): void;
  speechBoundary(word: string, fullText: string): void;
}

interface QueuedWord { word: string; fullText: string }

const LETTER_OR_NUMBER = /[\p{L}\p{N}]/u;
const SPACE = /\s/;
const isSpace = (char: string): boolean => SPACE.test(char);

/** The word without the symbols at its ends (punctuation, quotes, emoji). A scan from each end, not a
 *  `[^\p{L}\p{N}]+$` regex: that one is quadratic on a long run of symbols (CodeQL js/polynomial-redos). */
function trimEdgeSymbols(word: string): string {
  const chars = [...word];
  let start = 0;
  let end = chars.length;
  while (start < end && !LETTER_OR_NUMBER.test(chars[start]!)) start++;
  while (end > start && !LETTER_OR_NUMBER.test(chars[end - 1]!)) end--;
  return chars.slice(start, end).join('');
}

export class TextEmotionDriver {
  private readonly store: EmotionStore;
  private readonly face: TextFacePort;
  private readonly clock: EmotionClock;

  private epoch: number;
  private entries: readonly ExpressionEntry[] | null = null;
  private scanner: EmotionScanner | null = null;
  /** The next reply seen running starts at its current length. */
  private needsSeed = true;
  private trackedId: string | null = null;
  /** This turn was driven (not suppressed): it ends with a finish and a hold. */
  private drove = false;
  private latestText = '';
  private lastLength = 0;
  /** The last observed reply was writing text (not a tool or thinking part). */
  private tailWasText = false;

  private lastPushAt = Number.NEGATIVE_INFINITY;
  private pushTimer: unknown = null;

  private babbling = false;
  private lastGrowAt = 0;
  private idleTimer: unknown = null;

  private wordCursor = 0;
  private readonly words: QueuedWord[] = [];
  private lastWordAt = Number.NEGATIVE_INFINITY;
  private wordTimer: unknown = null;

  constructor({ store, face, clock }: { store: EmotionStore; face: TextFacePort; clock: EmotionClock }) {
    this.store = store;
    this.face = face;
    this.clock = clock;
    this.epoch = store.epoch;
  }

  observe({ turn, entries, enabled, suppressed }: TextObservation): void {
    if (this.store.epoch !== this.epoch) {
      this.epoch = this.store.epoch;
      this.stopDriving();
      this.needsSeed = true;
    }
    if (turn === null) {
      if (this.trackedId !== null) this.endTurn();
      this.needsSeed = false; // nothing is running: the next reply is a live one
      return;
    }
    if (!turn.running) {
      if (turn.id === this.trackedId) {
        this.latestText = turn.text;
        this.endTurn();
      }
      this.needsSeed = false; // a finished reply on the thread: nothing is running, the next one is live
      return;
    }
    if (this.trackedId !== null && this.trackedId !== turn.id) this.endTurn();
    if (this.trackedId === null) {
      this.trackedId = turn.id;
      this.lastLength = 0;
      this.wordCursor = 0;
      this.tailWasText = false;
    }

    const grew = turn.text.length > this.lastLength && turn.text.trim() !== '';
    this.latestText = turn.text;
    this.lastLength = turn.text.length;
    if (!enabled || suppressed) {
      this.pause();
      return;
    }
    if (this.entries !== entries) {
      if (this.entries !== null) this.needsSeed = true;
      this.entries = entries;
      this.scanner = null;
    }
    if (!this.drove) { this.drove = true; this.store.beginTurn(); }
    if (this.scanner === null) this.scanner = new EmotionScanner(entries);

    if (this.needsSeed) {
      this.seed();
      return;
    }
    if (turn.tail !== 'text') {
      this.setBabble(false);
      if (this.tailWasText) this.flushBeforeTool();
    } else if (grew) {
      this.lastGrowAt = this.clock.now();
      this.setBabble(true);
      this.armIdle();
    }
    this.tailWasText = turn.tail === 'text';
    if (grew) this.schedulePush();
  }

  /** Stop everything and forget the turn (the component went away); a shown emotion is held, not left. */
  dispose(): void {
    const drove = this.drove;
    this.stopDriving();
    this.drove = false;
    if (drove) this.store.holdThenState();
    this.trackedId = null;
    this.needsSeed = true;
    this.entries = null;
    this.epoch = this.store.epoch;
  }

  /** Start at the reply's current length: its last glyph so far shows, nothing earlier replays. */
  private seed(): void {
    this.needsSeed = false;
    this.lastPushAt = this.clock.now();
    const last = this.scanner!.push(this.latestText).at(-1);
    if (last !== undefined) this.store.show(last.name, 'text');
    this.wordCursor = this.completedLength(this.latestText);
  }

  /** Where the word being written starts: everything before it is complete. */
  private completedLength(text: string): number {
    let at = text.length;
    while (at > 0 && !/\s/u.test(text[at - 1]!)) at--;
    return at;
  }

  /**
   * The reply turned from text to a tool call or thinking: one last push with a blank line after the
   * text, so a glyph that closes it counts as followed by more text and shows during the tool instead
   * of waiting for the next part. The scanner survives the next part's different join (it re-reads
   * what does not extend the text) and never reports a match twice.
   */
  private flushBeforeTool(): void {
    if (this.scanner === null) return;
    if (this.pushTimer !== null) { this.clock.clearTimeout(this.pushTimer); this.pushTimer = null; }
    this.lastPushAt = this.clock.now();
    for (const match of this.scanner.push(`${this.latestText}\n\n`)) this.store.show(match.name, 'text');
  }

  private schedulePush(): void {
    if (this.pushTimer !== null) return;
    const wait = this.lastPushAt + TEXT_PUSH_INTERVAL_MS - this.clock.now();
    if (wait <= 0) { this.push(); return; }
    this.pushTimer = this.clock.setTimeout(() => { this.pushTimer = null; this.push(); }, wait);
  }

  private push(): void {
    if (this.scanner === null) return;
    this.lastPushAt = this.clock.now();
    for (const match of this.scanner.push(this.latestText)) this.store.show(match.name, 'text');
    this.collectWords();
    this.pumpWords();
  }

  private collectWords(): void {
    const text = this.latestText;
    // Each word followed by a space; the unfinished word at the end waits for the next delta. A plain walk,
    // not `(\S+)\s`: that regex retries from every character of a long unfinished word (quadratic).
    let at = this.wordCursor;
    for (;;) {
      while (at < text.length && isSpace(text[at]!)) at++;
      let end = at;
      while (end < text.length && !isSpace(text[end]!)) end++;
      if (end >= text.length) break;
      this.wordCursor = end + 1;
      const word = trimEdgeSymbols(text.slice(at, end));
      at = end + 1;
      if (word === '') continue;
      this.words.push({ word, fullText: text.slice(Math.max(0, end - WORD_CONTEXT_CHARS), end) });
    }
    if (this.words.length > WORD_BACKLOG_MAX) this.words.splice(0, this.words.length - WORD_BACKLOG_MAX);
  }

  private pumpWords(): void {
    if (this.wordTimer !== null || this.words.length === 0) return;
    const wait = this.lastWordAt + WORD_GAP_MS - this.clock.now();
    if (wait <= 0) { this.emitWord(); this.pumpWords(); return; }
    this.wordTimer = this.clock.setTimeout(() => {
      this.wordTimer = null;
      this.emitWord();
      this.pumpWords();
    }, wait);
  }

  private emitWord(): void {
    const next = this.words.shift();
    if (next === undefined) return;
    this.lastWordAt = this.clock.now();
    this.face.speechBoundary(next.word, next.fullText);
  }

  private setBabble(on: boolean): void {
    if (on === this.babbling) return;
    this.babbling = on;
    this.face.babble(on);
  }

  private armIdle(): void {
    if (this.idleTimer !== null) return;
    const wait = this.lastGrowAt + TEXT_MOUTH_IDLE_MS - this.clock.now();
    this.idleTimer = this.clock.setTimeout(() => {
      this.idleTimer = null;
      if (this.clock.now() - this.lastGrowAt >= TEXT_MOUTH_IDLE_MS) this.setBabble(false);
      else this.armIdle();
    }, Math.max(0, wait));
  }

  /** Inactive for now (voice owns the face, or MindFaces is off): silence the face and reseed when active again. */
  private pause(): void {
    this.stopDriving();
    this.needsSeed = true;
    // Whoever took the face (voice) owns what ends it: this turn no longer holds at its end.
    this.drove = false;
  }

  /** Cancel the timers, the words and the mouth; forget the scanner. */
  private stopDriving(): void {
    for (const timer of [this.pushTimer, this.idleTimer, this.wordTimer]) {
      if (timer !== null) this.clock.clearTimeout(timer);
    }
    this.pushTimer = this.idleTimer = this.wordTimer = null;
    this.words.length = 0;
    this.scanner = null;
    this.setBabble(false);
  }

  private endTurn(): void {
    const scanner = this.scanner;
    const drove = this.drove;
    this.stopDriving();
    this.trackedId = null;
    this.drove = false;
    if (!drove) return;
    for (const match of scanner?.finish(this.latestText) ?? []) this.store.show(match.name, 'text');
    this.store.holdThenState();
  }
}
