/*
 * The emotion on show. Two writers feed it: the
 * reply's text (this stage) and the spoken word. It holds the one a MindEmotion NAME says, not
 * a glyph: the entity's map resolves the name where it is drawn (`resolveGlyph`).
 *
 * Precedence is knocked > sleeping > voice > text > state face. The first two are the app's own
 * state and live in `stateEmotion` (faceMood.ts), which takes this store's snapshot as `shown`;
 * this store orders voice over text and decides when the emotion goes away.
 *
 * - A text emotion shows for at least `TEXT_EMOTION_DWELL_MS`; a backlog collapses to the latest
 *  . A voice emotion is immediate and anchored to the word (no dwell).
 * - Nothing clears an emotion mid-turn: it persists through tool and thinking interludes.
 *   `holdThenState` ends the text one, `hold` ms after the turn, and a new text emotion or
 *   `beginTurn` cancels that. The voice one has its own hold, `releaseVoice`, which only a new voice
 *   emotion cancels: each writer ends its own emotion.
 * - `clear` empties it (entity switch, session.ready and history) and counts an epoch, which
 *   whoever scans a reply reads to reseed instead of replaying past glyphs.
 *
 * A subscriber hears about a change only when the shown name changes.
 */

/** How long a text emotion shows before the next one may replace it. */
export const TEXT_EMOTION_DWELL_MS = 600;
/** How long the last emotion holds after the reply. */
export const EMOTION_HOLD_MS = 2000;

export type EmotionSource = 'text' | 'voice';

export interface EmotionClock {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  now(): number;
}

export interface EmotionStore {
  /** Show `name` from `source` (a text one waits out the dwell; a voice one is immediate). */
  show(name: string, source: EmotionSource): void;
  /** The turn ended (or the audio drained): hold what is on show `ms`, then show the state face. */
  holdThenState(ms?: number): void;
  /** The voice turn ended (or was stopped, or failed): after `ms` the voice slot empties and the
   *  text one, if any, shows again. Only a voice `show` cancels it - a text turn beginning, a text
   *  emotion or the text hold never does - and the text hold clears the text slot only, so each
   *  writer ends its own emotion and never the other's. */
  releaseVoice(ms?: number): void;
  /** A turn began: an emotion still held from the last one stays through this turn's thinking. */
  beginTurn(): void;
  /** Forget everything (entity switch, session.ready, history). */
  clear(): void;
  subscribe(listener: () => void): () => void;
  /** The name on show (voice over text), or null when the state face shows. */
  getSnapshot(): string | null;
  /** Counts `clear` calls. */
  readonly epoch: number;
}

/** The browser's timers and clock. */
export const systemClock: EmotionClock = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  now: () => Date.now(),
};

export function createEmotionStore(clock: EmotionClock = systemClock): EmotionStore {
  let text: string | null = null;
  let voice: string | null = null;
  let pending: string | null = null;
  let shownAt = 0;
  let dwellTimer: unknown = null;
  let holdTimer: unknown = null;
  let voiceTimer: unknown = null;
  /** The hold asked for while a text emotion was still waiting out its dwell. */
  let holdAfterPending: number | null = null;
  let epoch = 0;
  let snapshot: string | null = null;
  const listeners = new Set<() => void>();

  const publish = () => {
    const next = voice ?? text;
    if (next === snapshot) return;
    snapshot = next;
    for (const listener of [...listeners]) listener();
  };
  const stop = (handle: unknown) => { if (handle !== null) clock.clearTimeout(handle); };
  const cancelDwell = () => { stop(dwellTimer); dwellTimer = null; pending = null; };
  const cancelVoiceRelease = () => { stop(voiceTimer); voiceTimer = null; };
  const cancelHold = () => { stop(holdTimer); holdTimer = null; holdAfterPending = null; };

  const setText = (name: string) => {
    cancelDwell();
    text = name;
    shownAt = clock.now();
    publish();
  };
  const scheduleHold = (ms: number) => {
    stop(holdTimer);
    holdTimer = clock.setTimeout(() => {
      holdTimer = null;
      cancelDwell();
      text = null;
      publish();
    }, ms);
  };
  const flushPending = () => {
    dwellTimer = null;
    if (pending === null) return;
    const name = pending;
    pending = null;
    setText(name);
    if (holdAfterPending !== null) { scheduleHold(holdAfterPending); holdAfterPending = null; }
  };

  return {
    show(name, source) {
      if (source === 'voice') { cancelVoiceRelease(); voice = name; publish(); return; }
      cancelHold();
      if (text === null || clock.now() - shownAt >= TEXT_EMOTION_DWELL_MS) { setText(name); return; }
      if (name === text) { cancelDwell(); return; }
      pending = name;
      dwellTimer ??= clock.setTimeout(flushPending, shownAt + TEXT_EMOTION_DWELL_MS - clock.now());
    },
    holdThenState(ms = EMOTION_HOLD_MS) {
      cancelHold();
      if (pending !== null) { holdAfterPending = ms; return; }
      if (text !== null) scheduleHold(ms);
    },
    releaseVoice(ms = EMOTION_HOLD_MS) {
      cancelVoiceRelease();
      if (voice === null) return;
      voiceTimer = clock.setTimeout(() => { voiceTimer = null; voice = null; publish(); }, ms);
    },
    beginTurn() { cancelHold(); },
    clear() {
      cancelDwell();
      cancelHold();
      cancelVoiceRelease();
      text = null;
      voice = null;
      epoch++;
      publish();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot: () => snapshot,
    get epoch() { return epoch; },
  };
}

/** The page's one emotion store. */
export const emotionStore: EmotionStore = createEmotionStore();
