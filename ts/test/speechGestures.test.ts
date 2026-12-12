import { describe, expect, it } from 'vitest';
import { seededRandom } from '../src/core/random.js';
import {
  EMPHASIS_WORDS, decideGesture, generateGesture, newGestureState, notePunctuation,
} from '../src/core/speechGestures.js';

/* MF's speech gestures, exact. */

const constant = (value: number) => () => value;

describe('EMPHASIS_WORDS', () => {
  it('is MF\'s Spanish list verbatim, with 20 English equivalents', () => {
    expect(EMPHASIS_WORDS.es).toEqual([
      'muy', 'mucho', 'nunca', 'siempre', 'todo', 'nada', 'importante', 'claro', 'exacto', 'bien', 'mal',
      'sí', 'no', 'pero', 'porque', 'entonces', 'primero', 'segundo', 'tercero', 'finalmente',
    ]);
    expect(EMPHASIS_WORDS.en).toHaveLength(EMPHASIS_WORDS.es.length);
  });
});

describe('decideGesture', () => {
  it('always gestures after a question mark, even with no luck', () => {
    const state = { ...newGestureState(), lastPunctuation: '?' };
    expect(decideGesture('casa', state, constant(0.99))).toBe(true);
  });

  it('always gestures on an emphasis word, case and space insensitive, in the entity\'s language', () => {
    expect(decideGesture('  Muy ', newGestureState(), constant(0.99))).toBe(true);
    expect(decideGesture('very', newGestureState(), constant(0.99))).toBe(false);
    expect(decideGesture('very', newGestureState(), constant(0.99), 'en')).toBe(true);
  });

  it('matches an emphasis word with the punctuation the voice says around it (the prototype strips it)', () => {
    // The spoken word carries its closing punctuation ("no,") and Spanish opening marks ("¡claro!"):
    // MF got bare TTS boundary words, so the port strips them before looking the word up.
    for (const word of ['no,', '¡Claro!', 'bien.', '¿pero?', '"siempre";', 'entonces:']) {
      expect(decideGesture(word, newGestureState(), constant(0.99)), word).toBe(true);
    }
    expect(decideGesture('casa,', newGestureState(), constant(0.99))).toBe(false);
  });

  it('gestures 60% of the time after a comma or a full stop, and clears it when it does', () => {
    const lucky = { ...newGestureState(), lastPunctuation: ',' };
    expect(decideGesture('casa', lucky, constant(0.59))).toBe(true);
    expect(lucky.lastPunctuation).toBe('');
    const unlucky = { ...newGestureState(), lastPunctuation: '.' };
    expect(decideGesture('casa', unlucky, constant(0.6))).toBe(false);
    expect(unlucky.lastPunctuation).toBe('.');
  });

  it('gestures 40% of the time from the 3rd word and always at the 6th', () => {
    expect(decideGesture('casa', { ...newGestureState(), wordsSinceLastGesture: 2 }, constant(0))).toBe(false);
    expect(decideGesture('casa', { ...newGestureState(), wordsSinceLastGesture: 3 }, constant(0.39))).toBe(true);
    expect(decideGesture('casa', { ...newGestureState(), wordsSinceLastGesture: 5 }, constant(0.4))).toBe(false);
    expect(decideGesture('casa', { ...newGestureState(), wordsSinceLastGesture: 6 }, constant(0.99))).toBe(true);
  });
});

describe('generateGesture', () => {
  const ranges = (text: string, seed: number) => {
    const random = seededRandom(seed);
    const out = [];
    for (let i = 0; i < 400; i++) {
      const state = { ...newGestureState(), speechBaseX: 0.5, speechBaseY: -0.5 };
      out.push({ g: generateGesture(text, state, random), tilt: state.tiltDirection });
    }
    return out;
  };

  it('lifts the chin on a question: rotX -8…-4, rotY ±5, 350-550 ms, tilt 1.5-3°', () => {
    for (const { g } of ranges('¿Vienes?', 1)) {
      expect(g.targetOffsetX - 0.5).toBeGreaterThanOrEqual(-8); expect(g.targetOffsetX - 0.5).toBeLessThan(-4);
      expect(Math.abs(g.targetOffsetY + 0.5)).toBeLessThanOrEqual(5);
      expect(g.duration).toBeGreaterThanOrEqual(350); expect(g.duration).toBeLessThan(550);
      expect(Math.abs(g.targetOffsetZ)).toBeGreaterThanOrEqual(1.5); expect(Math.abs(g.targetOffsetZ)).toBeLessThan(3);
    }
  });

  it('nods on an exclamation: rotX +3…+7, rotY ±4, 250-450 ms', () => {
    for (const { g } of ranges('¡Claro!', 2)) {
      expect(g.targetOffsetX - 0.5).toBeGreaterThanOrEqual(3); expect(g.targetOffsetX - 0.5).toBeLessThan(7);
      expect(Math.abs(g.targetOffsetY + 0.5)).toBeLessThanOrEqual(4);
      expect(g.duration).toBeGreaterThanOrEqual(250); expect(g.duration).toBeLessThan(450);
    }
  });

  it('shifts sideways at a comma or semicolon: rotY ±7, rotX ±3, 400-650 ms, a softer 0.8-1.5° tilt', () => {
    for (const text of ['pues,', 'pues;']) {
      for (const { g } of ranges(text, 3)) {
        expect(Math.abs(g.targetOffsetX - 0.5)).toBeLessThanOrEqual(3);
        expect(Math.abs(g.targetOffsetY + 0.5)).toBeLessThanOrEqual(7);
        expect(g.duration).toBeGreaterThanOrEqual(400); expect(g.duration).toBeLessThan(650);
        expect(Math.abs(g.targetOffsetZ)).toBeGreaterThanOrEqual(0.8); expect(Math.abs(g.targetOffsetZ)).toBeLessThan(1.5);
      }
    }
  });

  it('otherwise nods 60% (rotX 2…6) and turns 40% (rotY ±8), with a 0.5-1.5° tilt', () => {
    const all = ranges('una palabra', 4);
    const nods = all.filter(({ g }) => g.targetOffsetX - 0.5 >= 2 && g.duration <= 500 && Math.abs(g.targetOffsetY + 0.5) <= 4);
    expect(nods.length / all.length).toBeGreaterThan(0.5);
    expect(nods.length / all.length).toBeLessThan(0.75);
    for (const { g } of all) {
      expect(Math.abs(g.targetOffsetY + 0.5)).toBeLessThanOrEqual(8);
      expect(Math.abs(g.targetOffsetZ)).toBeGreaterThanOrEqual(0.5); expect(Math.abs(g.targetOffsetZ)).toBeLessThan(1.5);
    }
    expect(nods.every(({ g }) => g.duration >= 300)).toBe(true);
  });

  it('alternates the tilt\'s side at each sentence end, never inside a sentence', () => {
    const state = newGestureState();
    const random = seededRandom(5);
    const sides = ['Hola.', 'Qué tal?', 'Bien,', 'muy', 'bien!'].map((text) => Math.sign(generateGesture(text, state, random).targetOffsetZ));
    expect(sides).toEqual([-1, 1, 1, 1, -1]);
  });

  it('notes the trailing punctuation the next decision reads', () => {
    const state = newGestureState();
    notePunctuation('¿de verdad?  ', state);
    expect(state.lastPunctuation).toBe('?');
    notePunctuation('y luego', state);
    expect(state.lastPunctuation).toBe('?');
  });
});
