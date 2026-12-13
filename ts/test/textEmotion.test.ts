import { afterEach, beforeEach, describe, expect, it, vi, type Mock, type MockInstance } from 'vitest';
import type { ExpressionEntry } from '../src/catalogue/index.js';
import { createEmotionStore, systemClock, type EmotionStore } from '../src/core/emotionStore.js';
import {
  TEXT_MOUTH_IDLE_MS, TEXT_PUSH_INTERVAL_MS, WORD_BACKLOG_MAX, WORD_GAP_MS, TextEmotionDriver,
  type TextFacePort, type TextObservation,
} from '../src/core/textEmotion.js';

/*
 * Text mode drives the face: an EmotionScanner over the running
 * reply's text parts, pushed at most every ~100 ms; seeded at the current length on mount, reconnect
 * and replay so past glyphs are never stepped through; silent while voice owns the face,
 * and when MindFaces is off, but not while Mind sleeps (design decision); the babble mouth while deltas keep
 * arriving; word boundaries for the head gestures, 80 ms apart and never more than ~6 behind.
 */

const ENTRIES: ExpressionEntry[] = [
  { name: 'alegria', glyph: '^‿^', layout: 'parts' },
  { name: 'tristeza', glyph: 'T_T', layout: 'parts' },
  { name: 'miedo', glyph: '°o°', layout: 'parts' },
];

let store: EmotionStore;
let face: { babble: Mock<TextFacePort['babble']>; speechBoundary: Mock<TextFacePort['speechBoundary']> };
let driver: TextEmotionDriver;
let show: MockInstance<EmotionStore['show']>;
let hold: MockInstance<EmotionStore['holdThenState']>;

const base: Omit<TextObservation, 'turn'> = { entries: ENTRIES, enabled: true, suppressed: false };
const idle = (extra: Partial<TextObservation> = {}) => driver.observe({ ...base, turn: null, ...extra });
const running = (text: string, extra: Partial<TextObservation> = {}, tail: 'text' | 'other' = 'text', id = 'm1') =>
  driver.observe({ ...base, turn: { id, text, tail, running: true }, ...extra });
const done = (text: string, id = 'm1') =>
  driver.observe({ ...base, turn: { id, text, tail: 'text', running: false } });
const shownNames = () => show.mock.calls.map(call => call[0]);

beforeEach(() => {
  vi.useFakeTimers();
  store = createEmotionStore();
  face = { babble: vi.fn(), speechBoundary: vi.fn() };
  show = vi.spyOn(store, 'show');
  hold = vi.spyOn(store, 'holdThenState');
  driver = new TextEmotionDriver({ store, face, clock: systemClock });
});
afterEach(() => { driver.dispose(); vi.useRealTimers(); });

describe('TextEmotionDriver emotions', () => {
  it('shows a glyph once the text after it has arrived', () => {
    idle();
    running('Hola ');
    vi.advanceTimersByTime(TEXT_PUSH_INTERVAL_MS);
    running('Hola ^‿^');
    expect(store.getSnapshot()).toBeNull(); // the glyph may still grow
    vi.advanceTimersByTime(TEXT_PUSH_INTERVAL_MS);
    running('Hola ^‿^ qué tal');
    expect(store.getSnapshot()).toBe('alegria');
    expect(show).toHaveBeenCalledWith('alegria', 'text');
  });

  it('pushes the scanner at most every 100 ms, a trailing push catching up', () => {
    expect(TEXT_PUSH_INTERVAL_MS).toBe(100);
    idle();
    running('Hola ');
    vi.advanceTimersByTime(30);
    running('Hola ^‿^ qué tal');
    expect(store.getSnapshot()).toBeNull();
    vi.advanceTimersByTime(69);
    expect(store.getSnapshot()).toBeNull();
    vi.advanceTimersByTime(1);
    expect(store.getSnapshot()).toBe('alegria'); // no new render was needed
  });

  it('hands every glyph of a push to the store in order, which collapses to the latest', () => {
    idle();
    running('Hola ');
    vi.advanceTimersByTime(100);
    running('Hola ^‿^ ay T_T pero °o° vale');
    expect(shownNames()).toEqual(['alegria', 'tristeza', 'miedo']);
    vi.advanceTimersByTime(600);
    expect(store.getSnapshot()).toBe('miedo');
  });

  it('persists through a tool interlude and a later text part', () => {
    idle();
    running('Hola ');
    vi.advanceTimersByTime(100);
    running('Hola ^‿^ vale');
    running('Hola ^‿^ vale', {}, 'other');
    vi.advanceTimersByTime(30_000);
    expect(store.getSnapshot()).toBe('alegria');
  });

  it('finishes the scanner at turn end, shows a glyph at the very end and holds 2 s', () => {
    idle();
    running('Hola ');
    vi.advanceTimersByTime(100);
    running('Hola ^‿^ vale T_T');
    expect(store.getSnapshot()).toBe('alegria');
    done('Hola ^‿^ vale T_T');
    expect(shownNames()).toEqual(['alegria', 'tristeza']);
    expect(hold).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(600 + 1999);
    expect(store.getSnapshot()).toBe('tristeza');
    vi.advanceTimersByTime(1);
    expect(store.getSnapshot()).toBeNull();
  });

  it('begins the turn on the store so a held emotion stays through the new turn\'s thinking', () => {
    const begin = vi.spyOn(store, 'beginTurn');
    idle();
    running('');
    expect(begin).toHaveBeenCalledTimes(1);
  });

  it('treats a complete reply seen on an idle thread as history: the next reply is live', () => {
    done('Antes T_T ya dicho', 'old');
    running('^‿^ T_T hola', {}, 'text', 'm2');
    vi.advanceTimersByTime(100);
    running('^‿^ T_T hola y más', {}, 'text', 'm2');
    expect(shownNames()).toEqual(['alegria', 'tristeza']); // followed from its first character, not seeded
  });

  it('holds when the component goes away mid-turn, so a shown emotion does not stay', () => {
    idle();
    running('Hola ');
    vi.advanceTimersByTime(100);
    running('Hola ^‿^ vale');
    driver.dispose();
    expect(hold).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2000);
    expect(store.getSnapshot()).toBeNull();
  });

  it('does not drive the face from a reply it never saw running (replayed, historical)', () => {
    idle();
    done('Antes ^‿^ ya dicho');
    expect(show).not.toHaveBeenCalled();
    expect(hold).not.toHaveBeenCalled();
  });

  it('ends the turn when the reply leaves the thread', () => {
    idle();
    running('Hola ');
    vi.advanceTimersByTime(100);
    running('Hola ^‿^ vale');
    idle();
    expect(hold).toHaveBeenCalledTimes(1);
    expect(face.babble).toHaveBeenLastCalledWith(false);
  });
});

describe('TextEmotionDriver seeding', () => {
  it('seeds a first sight of a running reply: only the last glyph so far, no stepping through the past', () => {
    running('Uno ^‿^ dos T_T tres °o° cuatro');
    expect(shownNames()).toEqual(['miedo']);
    vi.advanceTimersByTime(5000);
    expect(shownNames()).toEqual(['miedo']);
  });

  it('seeds again after the store was cleared (session.ready, history, entity switch)', () => {
    idle();
    running('Hola ');
    store.clear();
    running('Hola ^‿^ ay T_T vale');
    expect(shownNames()).toEqual(['tristeza']);
  });

  it('does not seed a reply that starts after the thread was seen idle: it is a live turn', () => {
    idle();
    running('^‿^ T_T');
    vi.advanceTimersByTime(100);
    running('^‿^ T_T hola');
    expect(shownNames()).toEqual(['alegria', 'tristeza']);
  });

  it('keeps going from the seed: a glyph that completes after it is new', () => {
    running('Uno ^‿^ dos');
    vi.advanceTimersByTime(100);
    running('Uno ^‿^ dos T_T tres');
    expect(shownNames()).toEqual(['alegria', 'tristeza']);
  });

  it('seeds again when the map changes under a running reply', () => {
    idle();
    running('Hola ');
    running('Hola ^‿^ ay T_T vale', { entries: [...ENTRIES] });
    expect(shownNames()).toEqual(['tristeza']);
  });
});

describe('TextEmotionDriver tail flip', () => {
  it('shows a glyph right before a tool call during the tool, without waiting for more text', () => {
    idle();
    running('Hola ');
    vi.advanceTimersByTime(100);
    running('Hola ^‿^');
    expect(store.getSnapshot()).toBeNull(); // the glyph may still grow
    running('Hola ^‿^', {}, 'other');
    expect(store.getSnapshot()).toBe('alegria');
    vi.advanceTimersByTime(10_000);
    expect(store.getSnapshot()).toBe('alegria');
  });

  it('pushes once on the flip, not at each render of the tool part', () => {
    idle();
    running('Hola ^‿^');
    running('Hola ^‿^', {}, 'other');
    running('Hola ^‿^', {}, 'other');
    expect(shownNames()).toEqual(['alegria']);
  });

  it('keeps following the text after the tool: the next part continues the scan', () => {
    idle();
    running('Hola ^‿^');
    running('Hola ^‿^', {}, 'other');
    vi.advanceTimersByTime(1000);
    running('Hola ^‿^\nluego T_T fin');
    vi.advanceTimersByTime(100);
    running('Hola ^‿^\nluego T_T fin y más');
    expect(shownNames()).toEqual(['alegria', 'tristeza']);
  });
});

describe('TextEmotionDriver suppression', () => {
  it.each([
    ['voice owns the face', { suppressed: true }],
    ['MindFaces is off', { enabled: false }],
  ] as const)('does nothing while %s', (_name, extra) => {
    idle();
    running('Hola ', extra);
    vi.advanceTimersByTime(100);
    running('Hola ^‿^ vale T_T hola', extra);
    done('Hola ^‿^ vale T_T hola');
    expect(show).not.toHaveBeenCalled();
    expect(face.babble).not.toHaveBeenCalledWith(true);
    expect(face.speechBoundary).not.toHaveBeenCalled();
  });

  it('stops the mouth when suppression starts and reseeds when it ends, without replaying', () => {
    idle();
    running('Hola ');
    expect(face.babble).toHaveBeenLastCalledWith(true);
    vi.advanceTimersByTime(100);
    running('Hola ^‿^ vale', { suppressed: true });
    expect(face.babble).toHaveBeenLastCalledWith(false);
    running('Hola ^‿^ vale T_T ay °o° fin', { suppressed: true });
    expect(show).not.toHaveBeenCalled();
    running('Hola ^‿^ vale T_T ay °o° fin');
    expect(shownNames()).toEqual(['miedo']);
    expect(face.babble).toHaveBeenLastCalledWith(false); // the text did not grow since
  });

  it('does not hold at turn end when voice took the face mid-turn (end of speech owns the hold)', () => {
    idle();
    running('Hola ');
    vi.advanceTimersByTime(100);
    running('Hola ^‿^ vale');
    expect(hold).not.toHaveBeenCalled();
    running('Hola ^‿^ vale ya', { suppressed: true });
    done('Hola ^‿^ vale ya');
    expect(hold).not.toHaveBeenCalled();
  });

  it('does not hold when it never drove the turn', () => {
    idle();
    running('Hola', { suppressed: true });
    done('Hola');
    expect(hold).not.toHaveBeenCalled();
  });
});

describe('TextEmotionDriver mouth', () => {
  it('babbles while deltas keep arriving and stops on a pause', () => {
    expect(TEXT_MOUTH_IDLE_MS).toBe(400);
    idle();
    running('Ho');
    expect(face.babble).toHaveBeenLastCalledWith(true);
    vi.advanceTimersByTime(300);
    running('Hola que');
    vi.advanceTimersByTime(300);
    expect(face.babble).toHaveBeenLastCalledWith(true);
    vi.advanceTimersByTime(100);
    expect(face.babble).toHaveBeenLastCalledWith(false);
    expect(face.babble).toHaveBeenCalledTimes(2);
  });

  it('starts again with the next delta after a pause', () => {
    idle();
    running('Ho');
    vi.advanceTimersByTime(1000);
    running('Hola');
    expect(face.babble.mock.calls.map(call => call[0])).toEqual([true, false, true]);
  });

  it('stops at once on a tool or thinking part', () => {
    idle();
    running('Ho');
    running('Ho', {}, 'other');
    expect(face.babble).toHaveBeenLastCalledWith(false);
    vi.advanceTimersByTime(1000);
    expect(face.babble).toHaveBeenCalledTimes(2);
  });

  it('stops at turn end', () => {
    idle();
    running('Hola');
    done('Hola');
    expect(face.babble).toHaveBeenLastCalledWith(false);
  });

  it('does not babble for whitespace, nor for a seeded reply that is not growing', () => {
    idle();
    running(' \n');
    expect(face.babble).not.toHaveBeenCalled();
    driver.dispose();
    face.babble.mockClear();
    running('Una respuesta que ya estaba a medias');
    expect(face.babble).not.toHaveBeenCalled();
  });

  it('turns the mouth off when disposed', () => {
    idle();
    running('Hola');
    driver.dispose();
    expect(face.babble).toHaveBeenLastCalledWith(false);
  });
});

describe('TextEmotionDriver words (gestures)', () => {
  const words = () => face.speechBoundary.mock.calls.map(call => call[0]);

  it('sends each completed word, never the one still being written', () => {
    idle();
    running('uno dos tr');
    expect(words()).toEqual(['uno']);
    vi.advanceTimersByTime(WORD_GAP_MS);
    expect(words()).toEqual(['uno', 'dos']);
  });

  it('spaces words at least 80 ms apart', () => {
    expect(WORD_GAP_MS).toBe(80);
    idle();
    running('uno dos tres ');
    expect(words()).toEqual(['uno']);
    vi.advanceTimersByTime(79);
    expect(words()).toEqual(['uno']);
    vi.advanceTimersByTime(1);
    expect(words()).toEqual(['uno', 'dos']);
    vi.advanceTimersByTime(80);
    expect(words()).toEqual(['uno', 'dos', 'tres']);
  });

  it('drops the words more than ~6 behind', () => {
    expect(WORD_BACKLOG_MAX).toBe(6);
    idle();
    running('a1 ');
    vi.advanceTimersByTime(100);
    running('a1 b1 b2 b3 b4 b5 b6 b7 b8 b9 ');
    vi.advanceTimersByTime(1000);
    expect(words()).toEqual(['a1', 'b4', 'b5', 'b6', 'b7', 'b8', 'b9']);
  });

  it('strips punctuation from the word and passes the text up to it, punctuation included', () => {
    idle();
    running('¿Cómo estás? Bien, ');
    vi.advanceTimersByTime(1000);
    expect(words()).toEqual(['Cómo', 'estás', 'Bien']);
    const [, fullText] = face.speechBoundary.mock.calls[1]!;
    expect(fullText.endsWith('estás?')).toBe(true);
    expect(face.speechBoundary.mock.calls[2]![1].endsWith('Bien,')).toBe(true);
  });

  it('skips glyphs and symbols: only words count', () => {
    idle();
    running('hola ^‿^ - * adiós ');
    vi.advanceTimersByTime(1000);
    expect(words()).toEqual(['hola', 'adiós']);
  });

  it('does not replay the words of a seeded reply', () => {
    running('uno dos tres cuatro ');
    vi.advanceTimersByTime(1000);
    expect(face.speechBoundary).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    running('uno dos tres cuatro cinco ');
    expect(words()).toEqual(['cinco']);
  });

  it('goes on after a paragraph break, a double space or a blank line between parts (no stall)', () => {
    idle();
    running('uno\n\ndos  tres ');
    vi.advanceTimersByTime(1000);
    running('uno\n\ndos  tres cuatro\n\n\ncinco ');
    vi.advanceTimersByTime(1000);
    expect(words()).toEqual(['uno', 'dos', 'tres', 'cuatro', 'cinco']);
  });

  it('starts the words of a second live turn from its own beginning, shorter than the first', () => {
    idle();
    running('uno dos tres cuatro cinco seis siete ');
    vi.advanceTimersByTime(2000);
    done('uno dos tres cuatro cinco seis siete ');
    idle();
    face.speechBoundary.mockClear();
    running('hola ', {}, 'text', 'm2');
    vi.advanceTimersByTime(1000);
    expect(words()).toEqual(['hola']);
  });

  it('drops the queue at turn end', () => {
    idle();
    running('uno dos tres ');
    done('uno dos tres ');
    vi.advanceTimersByTime(1000);
    expect(words()).toEqual(['uno']);
  });

  it('trims the symbols at the ends of a word and skips a word of symbols only', () => {
    idle();
    running('¡Hola! … «vale» ');
    vi.advanceTimersByTime(WORD_GAP_MS);
    expect(words()).toEqual(['Hola', 'vale']);
  });

  it('stays linear on a long unfinished word and a long run of symbols (CodeQL polynomial-redos)', () => {
    // Quadratic, either would take minutes and trip the test's timeout.
    idle();
    running(`uno ${'!'.repeat(100_000)}a `);
    vi.advanceTimersByTime(WORD_GAP_MS);
    expect(words()).toEqual(['uno', 'a']);
    running(`uno ${'!'.repeat(100_000)}a ${'x'.repeat(200_000)}`);
    vi.advanceTimersByTime(WORD_GAP_MS);
    expect(words()).toEqual(['uno', 'a']);
  });
});
