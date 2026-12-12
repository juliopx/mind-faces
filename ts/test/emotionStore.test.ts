import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EMOTION_HOLD_MS, TEXT_EMOTION_DWELL_MS, createEmotionStore, type EmotionStore,
} from '../src/core/emotionStore.js';

/*
 * The emotion on show: text emotions dwell 600 ms and a backlog jumps
 * to the latest, a voice emotion is immediate and outranks text, an emotion persists through tool
 * and thinking interludes, the last one holds 2 s after the turn, and a notification only comes
 * when the shown emotion changes. Knocked and sleeping outrank both and live in `stateEmotion`.
 */

let store: EmotionStore;
let seen: Array<string | null>;

beforeEach(() => {
  vi.useFakeTimers();
  store = createEmotionStore();
  seen = [];
  store.subscribe(() => seen.push(store.getSnapshot()));
});
afterEach(() => { vi.useRealTimers(); });

describe('emotionStore text source', () => {
  it('shows the first text emotion at once and the next one after the dwell', () => {
    expect(TEXT_EMOTION_DWELL_MS).toBe(600);
    store.show('alegria', 'text');
    expect(store.getSnapshot()).toBe('alegria');
    vi.advanceTimersByTime(100);
    store.show('tristeza', 'text');
    expect(store.getSnapshot()).toBe('alegria');
    vi.advanceTimersByTime(499);
    expect(store.getSnapshot()).toBe('alegria');
    vi.advanceTimersByTime(1);
    expect(store.getSnapshot()).toBe('tristeza');
    expect(seen).toEqual(['alegria', 'tristeza']);
  });

  it('shows the next one at once when the dwell has already passed', () => {
    store.show('alegria', 'text');
    vi.advanceTimersByTime(2000);
    store.show('tristeza', 'text');
    expect(store.getSnapshot()).toBe('tristeza');
  });

  it('collapses a backlog to the latest pending emotion', () => {
    store.show('alegria', 'text');
    store.show('tristeza', 'text');
    store.show('miedo', 'text');
    store.show('sorpresa', 'text');
    vi.advanceTimersByTime(600);
    expect(store.getSnapshot()).toBe('sorpresa');
    expect(seen).toEqual(['alegria', 'sorpresa']);
  });

  it('keeps the emotion when the pending one turns out to be the same', () => {
    store.show('alegria', 'text');
    store.show('tristeza', 'text');
    store.show('alegria', 'text');
    vi.advanceTimersByTime(1000);
    expect(store.getSnapshot()).toBe('alegria');
    expect(seen).toEqual(['alegria']);
  });

  it('does not notify for the emotion already on show', () => {
    store.show('alegria', 'text');
    store.show('alegria', 'text');
    expect(seen).toEqual(['alegria']);
  });

  it('keeps an emotion through a tool or thinking interlude: nothing but the hold clears it', () => {
    store.show('curiosidad', 'text');
    vi.advanceTimersByTime(60_000);
    expect(store.getSnapshot()).toBe('curiosidad');
  });
});

describe('emotionStore voice source', () => {
  it('shows a voice emotion at once, with no dwell', () => {
    store.show('alegria', 'voice');
    store.show('tristeza', 'voice');
    expect(store.getSnapshot()).toBe('tristeza');
    expect(seen).toEqual(['alegria', 'tristeza']);
  });

  it('puts voice above text, whichever came first', () => {
    store.show('alegria', 'text');
    store.show('miedo', 'voice');
    expect(store.getSnapshot()).toBe('miedo');
    vi.advanceTimersByTime(5000);
    store.show('tristeza', 'text');
    expect(store.getSnapshot()).toBe('miedo');
  });

  it('lets the text hold end the text emotion only: a voice emotion still playing stays', () => {
    store.show('alegria', 'text');
    store.show('miedo', 'voice');
    store.holdThenState(100);
    vi.advanceTimersByTime(10_000);
    expect(store.getSnapshot()).toBe('miedo');
  });
});

describe('emotionStore hold', () => {
  it('holds the last emotion 2 s after the turn, then shows the state face (null)', () => {
    expect(EMOTION_HOLD_MS).toBe(2000);
    store.show('alegria', 'text');
    store.holdThenState();
    vi.advanceTimersByTime(1999);
    expect(store.getSnapshot()).toBe('alegria');
    vi.advanceTimersByTime(1);
    expect(store.getSnapshot()).toBeNull();
    expect(seen).toEqual(['alegria', null]);
  });

  it('takes the hold from the pending emotion once it shows (a glyph at the very end)', () => {
    store.show('alegria', 'text');
    vi.advanceTimersByTime(200);
    store.show('tristeza', 'text');
    store.holdThenState();
    vi.advanceTimersByTime(400);
    expect(store.getSnapshot()).toBe('tristeza');
    vi.advanceTimersByTime(1999);
    expect(store.getSnapshot()).toBe('tristeza');
    vi.advanceTimersByTime(1);
    expect(store.getSnapshot()).toBeNull();
  });

  it('is cancelled by a new emotion: the hold starts again with the next turn end', () => {
    store.show('alegria', 'text');
    store.holdThenState();
    vi.advanceTimersByTime(1500);
    store.show('miedo', 'text');
    vi.advanceTimersByTime(10_000);
    expect(store.getSnapshot()).toBe('miedo');
  });

  it('is cancelled by beginTurn: the emotion persists into the next turn\'s thinking', () => {
    store.show('alegria', 'text');
    store.holdThenState();
    vi.advanceTimersByTime(1500);
    store.beginTurn();
    vi.advanceTimersByTime(10_000);
    expect(store.getSnapshot()).toBe('alegria');
    store.holdThenState(100);
    vi.advanceTimersByTime(100);
    expect(store.getSnapshot()).toBeNull();
  });

  it('does nothing when no emotion is on show', () => {
    store.holdThenState();
    vi.advanceTimersByTime(5000);
    expect(seen).toEqual([]);
  });

});

describe('emotionStore voice release (the voice slot has its own hold)', () => {
  it('releases the voice emotion after the hold, and the text one under it shows', () => {
    store.show('alegria', 'text');
    store.show('miedo', 'voice');
    store.releaseVoice();
    vi.advanceTimersByTime(EMOTION_HOLD_MS - 1);
    expect(store.getSnapshot()).toBe('miedo');
    vi.advanceTimersByTime(1);
    expect(store.getSnapshot()).toBe('alegria');
  });

  it('is cancelled only by a voice emotion', () => {
    store.show('miedo', 'voice');
    store.releaseVoice(500);
    vi.advanceTimersByTime(400);
    store.show('tristeza', 'voice');
    vi.advanceTimersByTime(10_000);
    expect(store.getSnapshot()).toBe('tristeza');
  });

  it('is not cancelled by beginTurn, a text emotion or the text hold', () => {
    store.show('miedo', 'voice');
    store.releaseVoice(500);
    store.beginTurn();
    store.show('alegria', 'text');
    store.holdThenState(100);
    vi.advanceTimersByTime(100);
    expect(store.getSnapshot()).toBe('miedo'); // the text hold cleared the text slot only
    vi.advanceTimersByTime(400);
    expect(store.getSnapshot()).toBeNull(); // the voice release still ran
  });

  it('leaves a text emotion alone when no voice emotion was shown (a failed or stopped read)', () => {
    store.show('alegria', 'text');
    store.releaseVoice(100);
    vi.advanceTimersByTime(10_000);
    expect(store.getSnapshot()).toBe('alegria');
  });

  it('is dropped by clear', () => {
    store.show('miedo', 'voice');
    store.releaseVoice(100);
    store.clear();
    store.show('tristeza', 'voice');
    vi.advanceTimersByTime(10_000);
    expect(store.getSnapshot()).toBe('tristeza');
  });
});

describe('emotionStore clear', () => {
  it('drops everything, cancels the timers and counts an epoch', () => {
    const before = store.epoch;
    store.show('alegria', 'text');
    store.show('tristeza', 'text');
    store.show('miedo', 'voice');
    store.holdThenState();
    store.clear();
    expect(store.getSnapshot()).toBeNull();
    expect(store.epoch).toBe(before + 1);
    vi.advanceTimersByTime(10_000);
    expect(store.getSnapshot()).toBeNull();
    expect(seen.at(-1)).toBeNull();
  });

  it('does not notify when there was nothing to clear', () => {
    store.clear();
    expect(seen).toEqual([]);
  });

  it('lets subscribers unsubscribe', () => {
    const extra: Array<string | null> = [];
    const off = store.subscribe(() => extra.push(store.getSnapshot()));
    store.show('alegria', 'text');
    off();
    store.show('miedo', 'voice');
    expect(extra).toEqual(['alegria']);
  });
});
