import { describe, expect, it } from 'vitest';
import { FRAME_MS, MOUTH_SMOOTHING } from '../src/core/motionConstants.js';
import { Mouth, babbleWord, charDuration, estimateMouthOpening, lastWord } from '../src/core/mouth.js';
import { seededRandom } from '../src/core/random.js';

/* MF's phoneme mouth, exact, and the text-mode babble. */

const constant = (value: number) => () => value;

describe('estimateMouthOpening', () => {
  it.each([
    ['a', 1.4], ['Á', 1.4], ['e', 1.2], ['ê', 1.2], ['o', 1.3], ['ó', 1.3], ['i', 0.6], ['í', 0.6],
    ['u', 0.7], ['ü', 0.7], ['b', 0.4], ['p', 0.4], ['m', 0.4], ['f', 0.4], ['v', 0.4],
    ['t', 0.8], ['d', 0.8], ['n', 0.8], ['l', 0.8], ['r', 0.8], ['S', 0.8], [' ', 1], ['.', 1], [',', 1],
  ])('%s opens %s', (char, opening) => {
    expect(estimateMouthOpening(char, constant(0.5))).toBe(opening);
  });

  it('gives anything else 0.9-1.0, punctuation other than . and , included', () => {
    expect(estimateMouthOpening('k', constant(0))).toBe(0.9);
    expect(estimateMouthOpening('!', constant(0.5))).toBeCloseTo(0.95);
    expect(estimateMouthOpening('?', constant(0.999))).toBeLessThan(1);
  });
});

describe('charDuration', () => {
  it('holds a vowel 90 ms, a space, . or , 120 ms, anything else 60 ms', () => {
    for (const c of 'aeiouáéíóúAE') expect(charDuration(c)).toBe(90);
    for (const c of [' ', '.', ',']) expect(charDuration(c)).toBe(120);
    // Only those vowels: ü and the other accents are 60 ms, as in MF.
    for (const c of ['ü', 'â', 'b', '!', '?', ';']) expect(charDuration(c)).toBe(60);
  });
});

describe('Mouth', () => {
  it('rests at 1 until a word moves it, and lastWord picks MF\'s last word', () => {
    const mouth = new Mouth({ random: constant(0.5) });
    expect(mouth.tick(0)).toBe(1);
    expect(lastWord('  hola que tal  ')).toBe('tal');
    expect(lastWord('   ')).toBe('   ');
  });

  it('plays a word character by character on MF\'s timings: b-a-m-o', () => {
    const mouth = new Mouth({ random: constant(0.5) });
    mouth.mouthWord('bamo');
    const targets: Array<[number, number]> = [];
    for (let t = 0; t <= 400; t += 1) {
      mouth.tick(t);
      const last = targets.at(-1);
      if (!last || last[1] !== mouth.targetOpening) targets.push([t, mouth.targetOpening]);
    }
    // The first tick counts 16 ms (MF's first frame); b 60 → a 90 → m 60 → o, then o holds.
    expect(targets.map(([, o]) => o)).toEqual([0.4, 1.4, 0.4, 1.3]);
    const at = targets.map(([t]) => t);
    expect(at[1]! - at[0]!).toBe(60 - 16);
    expect(at[2]! - at[1]!).toBe(90);
    expect(at[3]! - at[2]!).toBe(60);
  });

  it('smooths the scale by 0.4 per 60 Hz frame', () => {
    const mouth = new Mouth({ random: constant(0.5) });
    mouth.mouthWord('a');
    mouth.tick(0); // first frame: 16 ms
    expect(mouth.opening).toBeCloseTo(1 + (1.4 - 1) * (1 - (1 - MOUTH_SMOOTHING) ** (16 / FRAME_MS)), 12);
    const before = mouth.opening;
    mouth.tick(FRAME_MS);
    expect(mouth.opening - before).toBeCloseTo((1.4 - before) * MOUTH_SMOOTHING, 9);
  });

  it('converges alike at 30 and 60 fps on a held opening', () => {
    const at = (fps: number) => {
      const mouth = new Mouth({ random: constant(0.5) });
      mouth.mouthWord('o');
      const step = 1000 / fps;
      for (let t = 0; t <= 200 + 1e-9; t += step) mouth.tick(t);
      return mouth.opening;
    };
    expect(at(30)).toBeCloseTo(at(60), 9);
  });

  it('cancels the previous word when a new one comes, and closes at once on null', () => {
    const mouth = new Mouth({ random: constant(0.5) });
    mouth.mouthWord('mmmmmmmm');
    mouth.tick(0); mouth.tick(20);
    mouth.mouthWord('a');
    mouth.tick(40);
    expect(mouth.targetOpening).toBe(1.4);
    mouth.tick(500);
    expect(mouth.targetOpening).toBe(1.4); // the old m's never come back
    mouth.mouthWord(null);
    expect(mouth.opening).toBe(1);
    expect(mouth.moving).toBe(false);
    expect(mouth.tick(600)).toBe(1);
  });

  it('moves to MF\'s fallback opening (0.7-1.1) only when there is no word at all', () => {
    const mouth = new Mouth({ random: constant(0.5) });
    mouth.mouthWord();
    expect(mouth.moving).toBe(true);
    expect(mouth.targetOpening).toBeCloseTo(0.9);
  });

  it('plays nothing for an empty word, leaving the opening where it was', () => {
    const fresh = new Mouth({ random: constant(0.5) });
    fresh.mouthWord('');
    expect(fresh.targetOpening).toBe(1);
    const talking = new Mouth({ random: constant(0.5) });
    talking.mouthWord('o');
    talking.tick(0);
    talking.mouthWord('');
    talking.tick(500);
    expect(talking.targetOpening).toBe(1.3);
  });
});

describe('babble', () => {
  it('makes pseudo-words of 1-3 consonant-vowel syllables, ending in a space, comma or stop', () => {
    const random = seededRandom(7);
    for (let i = 0; i < 300; i++) expect(babbleWord(random)).toMatch(/^([bpmfvtdnlrsgkc][aeiou]){1,3}(\. |, | )$/);
  });

  it('opens and closes on MF\'s table while on, with pauses; off closes the mouth at once', () => {
    const mouth = new Mouth({ random: seededRandom(8) });
    mouth.babble(true);
    expect(mouth.isBabbling).toBe(true);
    const targets = new Set<number>();
    let changes = 0;
    let last = mouth.targetOpening;
    for (let t = 0; t <= 5000; t += FRAME_MS) {
      mouth.tick(t);
      targets.add(Math.round(mouth.targetOpening * 100) / 100);
      if (mouth.targetOpening !== last) changes++;
      last = mouth.targetOpening;
      expect(mouth.opening).toBeGreaterThanOrEqual(0.4 - 1e-9);
      expect(mouth.opening).toBeLessThanOrEqual(1.4 + 1e-9);
    }
    // Vowels open, labials close, pauses rest: a plausible open/close rhythm, ~60-120 ms a step.
    expect([...targets].some((o) => o >= 1.2)).toBe(true);
    expect([...targets].some((o) => o <= 0.8)).toBe(true);
    expect(targets.has(1)).toBe(true);
    expect(changes).toBeGreaterThan(5000 / 120 * 0.8);
    mouth.babble(false);
    expect(mouth.opening).toBe(1);
    expect(mouth.tick(5100)).toBe(1);
  });

  it('stops when a voice word takes over', () => {
    const mouth = new Mouth({ random: seededRandom(9) });
    mouth.babble(true);
    mouth.mouthWord('o');
    expect(mouth.isBabbling).toBe(false);
  });
});
