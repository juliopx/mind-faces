import { describe, expect, it } from 'vitest';
import { DEFAULT_EXPRESSIONS, type ExpressionEntry } from '../src/catalogue/index.js';
import { TIRED_ENERGY, resolveGlyph, stateEmotion } from '../src/core/faceMood.js';

/* The state's MindEmotion and the glyph it resolves to. */

describe('stateEmotion', () => {
  it('is calma when idle with energy to spare or unknown', () => {
    expect(stateEmotion({ state: 'idle', energy: 72, knocked: false }, 'alegria')).toBe('calma');
    expect(stateEmotion({ state: 'idle', energy: null, knocked: false }, 'calma')).toBe('calma');
    expect(stateEmotion({ state: 'idle', energy: TIRED_ENERGY, knocked: false }, 'calma')).toBe('calma');
  });

  it('is somnolencia when idle below the energy badge\'s low mark (20%)', () => {
    expect(TIRED_ENERGY).toBe(20);
    expect(stateEmotion({ state: 'idle', energy: 19, knocked: false }, 'calma')).toBe('somnolencia');
    expect(stateEmotion({ state: 'idle', energy: 0, knocked: false }, 'calma')).toBe('somnolencia');
  });

  it.each(['thinking', 'listening', 'speaking'] as const)('keeps the current face while %s', (state) => {
    expect(stateEmotion({ state, energy: 5, knocked: false }, 'curiosidad')).toBe('curiosidad');
    expect(stateEmotion({ state, energy: 90, knocked: false }, 'calma')).toBe('calma');
  });

  it('is noqueado whenever knocked, over every state and tiredness', () => {
    for (const state of ['idle', 'thinking', 'listening', 'speaking'] as const) {
      expect(stateEmotion({ state, energy: 10, knocked: true }, 'calma')).toBe('noqueado');
    }
  });
});

describe('stateEmotion: sleeping', () => {
  const base = { energy: 90, knocked: false, sleeping: true } as const;

  it('is sueño while Mind sleeps and is idle, above idle and tired', () => {
    expect(stateEmotion({ ...base, state: 'idle' }, 'calma')).toBe('sueño');
    expect(stateEmotion({ ...base, state: 'idle', energy: 3 }, 'calma')).toBe('sueño');
  });

  it('is sueño through the siesta\'s own thinking: that is no live turn', () => {
    expect(stateEmotion({ ...base, state: 'thinking', live: false }, 'calma')).toBe('sueño');
  });

  it('never outranks a live turn: the state face and the reply\'s emotions apply (design decision)', () => {
    for (const state of ['thinking', 'listening', 'speaking'] as const) {
      expect(stateEmotion({ ...base, state, live: true }, 'curiosidad')).toBe('curiosidad');
    }
    expect(stateEmotion({ ...base, state: 'speaking', live: true, shown: 'alegria' }, 'calma')).toBe('alegria');
  });

  it('lets the emotion held after a turn show before sueño returns', () => {
    expect(stateEmotion({ ...base, state: 'idle', live: false, shown: 'alegria' }, 'calma')).toBe('alegria');
  });

  it('is below knocked: a knocked-out Mind that sleeps shows noqueado', () => {
    expect(stateEmotion({ ...base, state: 'idle', knocked: true }, 'calma')).toBe('noqueado');
  });

  it('returns to the state face when it wakes', () => {
    expect(stateEmotion({ ...base, sleeping: false, state: 'idle' }, 'sueño')).toBe('calma');
    expect(stateEmotion({ ...base, sleeping: false, state: 'idle', energy: 5 }, 'sueño')).toBe('somnolencia');
  });

  it('has no sleeping unless asked: the S3 callers keep their meaning', () => {
    expect(stateEmotion({ state: 'idle', energy: 90, knocked: false }, 'calma')).toBe('calma');
  });
});

describe('stateEmotion: the emotion on show (knocked > shown > sleeping when idle > state face)', () => {
  it('shows the text or voice emotion over every state face, tired included', () => {
    for (const state of ['idle', 'thinking', 'listening', 'speaking'] as const) {
      expect(stateEmotion({ state, energy: 5, knocked: false, shown: 'alegria' }, 'calma')).toBe('alegria');
    }
  });

  it('never applies while knocked', () => {
    expect(stateEmotion({ state: 'speaking', energy: 90, knocked: true, shown: 'alegria' }, 'calma')).toBe('noqueado');
  });

  it('falls to the state face when null', () => {
    expect(stateEmotion({ state: 'idle', energy: 90, knocked: false, shown: null }, 'alegria')).toBe('calma');
  });
});

describe('resolveGlyph', () => {
  const mind: ExpressionEntry[] = [
    { name: 'calma', glyph: '•ᴗ•', layout: 'parts' },
    { name: 'noqueado', glyph: 'X_X', layout: 'parts' },
    { name: 'Picardía', glyph: 'òᴗó', layout: 'parts' },
  ];

  it('takes the entity\'s glyph first, by name without case or accents', () => {
    expect(resolveGlyph('noqueado', mind)).toBe('X_X');
    expect(resolveGlyph('picardia', mind)).toBe('òᴗó');
  });

  it('falls back to the default map, then to calma', () => {
    expect(resolveGlyph('somnolencia', mind)).toBe('u_u');
    expect(resolveGlyph('alegria')).toBe('ᵔᗜᵔ');
    expect(resolveGlyph('nothing-like-it', mind)).toBe('•ᴗ•');
    expect(resolveGlyph('nothing-like-it', [{ name: 'calma', glyph: '^‿^', layout: 'parts' }])).toBe('^‿^');
  });

  it('uses the default map when the entity sends none (the default noqueado is x_x)', () => {
    expect(resolveGlyph('noqueado')).toBe('x_x');
    expect(resolveGlyph('calma', DEFAULT_EXPRESSIONS)).toBe('•ᴗ•');
  });

  it('resolves sueño by name with or without the accent and case', () => {
    expect(resolveGlyph('sueño')).toBe('-.-');
    expect(resolveGlyph('Sueno')).toBe('-.-');
    expect(resolveGlyph('sueño', [{ name: 'Sueño', glyph: '-_-', layout: 'parts' }])).toBe('-_-');
  });

  it('lets the last entry win for a duplicated name, as glyphToName does', () => {
    expect(resolveGlyph('calma', [...mind, { name: 'calma', glyph: '-ᴗ-', layout: 'parts' }])).toBe('-ᴗ-');
  });
});
