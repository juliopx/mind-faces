import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_EXPRESSIONS,
  EmotionScanner,
  findEmotions,
  parseExpressions,
  type EmotionMatch,
  type ExpressionEntry,
} from '../src/catalogue/expressions.js';

const entries = (...pairs: Array<[string, string]>): ExpressionEntry[] =>
  parseExpressions(pairs.map(([name, glyph]) => `${name} = "${glyph}"`).join('\n')).entries;

/** MindFace's original automatismo, ▣🝙▣: a glyph outside the BMP. The default map no longer has it (🝙 is missing from most fonts). */
const SUPPLEMENTARY = entries(['automatismo', '▣🝙▣']);

/** [name, the original text the glyph range covers] for each match, in order. */
const named = (text: string, list: readonly ExpressionEntry[] = DEFAULT_EXPRESSIONS) =>
  findEmotions(text, list).map(match => [match.name, text.slice(match.glyphStart, match.glyphEnd)]);
const names = (matches: readonly EmotionMatch[]) => matches.map(match => match.name);

/** Every match a scanner reports while `text` grows one code unit at a time, then at the end. */
const streamed = (text: string, list: readonly ExpressionEntry[]): EmotionMatch[] => {
  const scanner = new EmotionScanner(list);
  const seen: EmotionMatch[] = [];
  for (let i = 0; i <= text.length; i++) seen.push(...scanner.push(text.slice(0, i)));
  return [...seen, ...scanner.finish()];
};

describe('findEmotions: MindFace parity', () => {
  it('finds glyphs with original positions, in text order', () => {
    expect(findEmotions('Hola •ᴗ• mundo', DEFAULT_EXPRESSIONS)).toEqual([
      { start: 5, end: 8, glyphStart: 5, glyphEnd: 8, name: 'calma', glyph: '•ᴗ•' },
    ]);
    expect(named('✧ᴗ✧ mira. ᵔ‿ᵔ gracias y •\u0300֊•\u0301 seguro')).toEqual([
      ['emocion', '✧ᴗ✧'],
      ['gratitud', 'ᵔ‿ᵔ'],
      ['confianza', '•\u0300֊•\u0301'],
    ]);
  });

  it('rejects a glyph touching a letter or digit, Spanish letters included', () => {
    for (const text of ['hola•ᴗ• y', 'x •ᴗ•hola', 'x •ᴗ•ñ', 'Ñ•ᴗ• x', 'x •ᴗ•9']) expect(named(text)).toEqual([]);
    for (const text of ['x •ᴗ•, y', 'x (•ᴗ•) y', '•ᴗ•', '¡•ᴗ•!']) expect(named(text)).toEqual([['calma', '•ᴗ•']]);
  });

  it('absorbs the spaces and quote around a quoted glyph', () => {
    expect(findEmotions('dijo "•ᴗ•" y', DEFAULT_EXPRESSIONS)).toEqual([
      { start: 5, end: 10, glyphStart: 6, glyphEnd: 9, name: 'calma', glyph: '•ᴗ•' },
    ]);
    expect(findEmotions("dijo ' •ᴗ• ’ y", DEFAULT_EXPRESSIONS)).toMatchObject([{ start: 5, end: 12 }]);
  });

  it('applies the boundary check after the absorbed quote, like MindFace', () => {
    expect(named('dijo "•ᴗ•"y')).toEqual([]);
    expect(named('•ᴗ• "hola"')).toEqual([]);
  });

  it('matches longest-first and skips overlaps', () => {
    const list = entries(['ojos', 'o_o'], ['triple', 'o_o_o']);
    expect(named('x o_o_o y', list)).toEqual([['triple', 'o_o_o']]);
    expect(named('x o_o_o_o y', entries(['ojos', 'o_o']))).toEqual([['ojos', 'o_o'], ['ojos', 'o_o']]);
    expect(findEmotions('x o_o_o_o y', entries(['ojos', 'o_o'])).map(match => match.start)).toEqual([2, 6]);
  });

  it('uses only the given list, and the last name for a shared glyph', () => {
    const list = entries(['calma', '-ᴗ-'], ['irritacion', '¬_¬'], ['desprecio', '¬_¬']);
    expect(named('•ᴗ• y -ᴗ- z ¬_¬ w', list)).toEqual([['calma', '-ᴗ-'], ['desprecio', '¬_¬']]);
  });

  it('matches whole faces', () => {
    const list = entries(['feliz', '(◕‿◕)'], ['lenny', '( ͡° ͜ʖ ͡°)']);
    expect(named('hola (◕‿◕) y ( ͡° ͜ʖ ͡°) z', list)).toEqual([['feliz', '(◕‿◕)'], ['lenny', '( ͡° ͜ʖ ͡°)']]);
  });
});

describe('findEmotions: the grapheme-wise position map', () => {
  it('keeps positions exact when NFC shortens the text and invisible characters are dropped', () => {
    const text = 'Cafe\u0301 \u2060•ᴗ•\u200B y o\u0300ᴗo\u0301 fin';
    expect(findEmotions(text, DEFAULT_EXPRESSIONS)).toMatchObject([
      { glyphStart: 7, glyphEnd: 10, name: 'calma' },
      { glyphStart: 14, glyphEnd: 19, name: 'picardía', glyph: 'òᴗó' },
    ]);
    expect(named(text)).toEqual([['calma', '•ᴗ•'], ['picardía', 'o\u0300ᴗo\u0301']]);
  });

  it('matches a glyph with an invisible joiner inside and reports its whole original span', () => {
    const text = 'x •\u200Dᴗ\u2060• y';
    expect(named(text)).toEqual([['calma', '•\u200Dᴗ\u2060•']]);
  });

  it('composes a letter and its mark across an invisible character between them, as MindFace did', () => {
    const text = 'x o\u200B\u0300ᴗó y';
    expect(named(text)).toEqual([['picardía', 'o\u200B\u0300ᴗó']]);
  });

  it('never matches part of an emoji that joiners hold together', () => {
    const coder = '👨\u200D💻';
    const list = entries(['dos', '👨💻'], ['programando', `${coder}👍`]);
    expect(named(`mi hijo es ${coder} de verdad`, list)).toEqual([]);
    expect(named('mi hijo es 👨💻 de verdad', list)).toEqual([['dos', '👨💻']]);
    expect(named(`ok ${coder}👍 ya`, list)).toEqual([['programando', `${coder}👍`]]);
    // Nor a glyph that begins or ends at an emoji's joiner.
    expect(named(`ok ${coder}👍 ya`, entries(['tarde', '💻👍']))).toEqual([]);
    expect(named(`ok 👍${coder} ya`, entries(['manos', '👍👨']))).toEqual([]);
  });

  it('maps positions after supplementary-plane glyphs', () => {
    const text = '▣🝙▣ y ▣🝙▣ z';
    expect(findEmotions(text, SUPPLEMENTARY).map(match => [match.glyphStart, match.glyphEnd])).toEqual([
      [0, 4],
      [7, 11],
    ]);
  });
});

describe('findEmotions: text that is not prose', () => {
  it.each([
    ['fenced code', '```\nmira •ᴗ• aquí\n```\nluego ^_^ ok'],
    ['an unterminated fence', 'luego ^_^ ok\n```\n•ᴗ• dentro'],
    ['a tilde fence', '~~~\nmira •ᴗ• aquí\n~~~\nluego ^_^ ok'],
    ['an unterminated tilde fence', 'luego ^_^ ok\n~~~\n•ᴗ• dentro'],
    ['an indented code block', 'antes\n\n    mira •ᴗ• aquí\n\nluego ^_^ ok'],
    ['inline code', 'usa `•ᴗ•` así y luego ^_^ ok'],
    ['a double-backtick span', 'usa `` a ` •ᴗ• `` así y luego ^_^ ok'],
    ['a URL', 'mira https://x.com/•ᴗ• y luego ^_^ ok'],
    ['a link target', 'mira [la guía](docs/•ᴗ•) y luego ^_^ ok'],
  ])('ignores glyphs inside %s', (_label, text) => {
    expect(named(text)).toEqual([['felicidad', '^_^']]);
  });

  it('keeps glyphs in a link label, which is prose', () => {
    expect(named('[mira •ᴗ• aquí](https://x.com/^_^) y')).toEqual([['calma', '•ᴗ•']]);
  });

  it('treats an unclosed backtick in the final text as a literal', () => {
    expect(named('a ` b •ᴗ• c')).toEqual([['calma', '•ᴗ•']]);
  });
});

describe('EmotionScanner', () => {
  const sample = [
    'Hola "•ᴗ•" mira, o\u0300ᴗo\u0301 y ▣🝙▣ fin. `•ᴗ•` no; https://a.b/^_^ ni [x](y/^_^) ',
    'pero ( ͡° ͜ʖ ͡°) sí, •ᴗ•y no, ^_^ "hola" tampoco, \u2060✧ᴗ✧\u200B',
  ].join('');
  const list = [...DEFAULT_EXPRESSIONS, ...SUPPLEMENTARY, ...entries(['lenny', '( ͡° ͜ʖ ͡°)'])];

  it('reports each glyph once, in order, whatever the chunking (every split point)', () => {
    const expected = findEmotions(sample, list);
    expect(names(expected)).toEqual(['calma', 'picardía', 'automatismo', 'lenny', 'emocion']);
    for (let i = 0; i <= sample.length; i++) {
      const scanner = new EmotionScanner(list);
      expect([...scanner.push(sample.slice(0, i)), ...scanner.push(sample), ...scanner.finish()]).toEqual(expected);
    }
  });

  it('reports the same matches when the text grows one code unit at a time', () => {
    const scanner = new EmotionScanner(list);
    const seen: EmotionMatch[] = [];
    for (let i = 0; i <= sample.length; i++) seen.push(...scanner.push(sample.slice(0, i)));
    expect([...seen, ...scanner.finish()]).toEqual(findEmotions(sample, list));
    // Only the final glyph waits for the end of the turn.
    expect(names(seen)).toEqual(['calma', 'picardía', 'automatismo', 'lenny']);
  });

  it('completes a match only once a character follows it', () => {
    const scanner = new EmotionScanner(DEFAULT_EXPRESSIONS);
    expect(scanner.push('Hola •ᴗ')).toEqual([]);
    expect(scanner.push('Hola •ᴗ•')).toEqual([]);
    expect(scanner.push('Hola •ᴗ• ')).toEqual([]);
    expect(names(scanner.push('Hola •ᴗ• y'))).toEqual(['calma']);
    expect(scanner.push('Hola •ᴗ• y más')).toEqual([]);
  });

  it('never reports a complete glyph that a letter then follows', () => {
    const scanner = new EmotionScanner(DEFAULT_EXPRESSIONS);
    expect(scanner.push('Hola •ᴗ•')).toEqual([]);
    expect(scanner.push('Hola •ᴗ•y')).toEqual([]);
    expect(scanner.finish()).toEqual([]);
  });

  it('waits on a quote until the character after it decides the boundary', () => {
    const scanner = new EmotionScanner(DEFAULT_EXPRESSIONS);
    expect(scanner.push('•ᴗ• "')).toEqual([]);
    expect(scanner.push('•ᴗ• "h')).toEqual([]);
    expect(scanner.finish()).toEqual([]);
  });

  it('holds back a tail that is a strict prefix of a longer glyph', () => {
    const list2 = entries(['ojos', 'o_o'], ['triple', 'o_o_o']);
    const longer = new EmotionScanner(list2);
    expect(longer.push('x o_o_')).toEqual([]);
    expect(names(longer.push('x o_o_o y'))).toEqual(['triple']);
    const shorter = new EmotionScanner(list2);
    expect(shorter.push('x o_o_')).toEqual([]);
    expect(names(shorter.push('x o_o_x'))).toEqual(['ojos']);
  });

  it('holds back an NFD tail that will compose into a longer glyph', () => {
    // ω is not a boundary letter for MindFace, so 'òᴗ' followed by ω alone would be complete;
    // but ω + U+0301 composes into ώ, the end of the longer glyph.
    const scanner = new EmotionScanner(entries(['ojo', 'òᴗ'], ['omega', 'o\u0300ᴗω\u0301']));
    expect(scanner.push('x o\u0300ᴗω')).toEqual([]);
    expect(names(scanner.push('x o\u0300ᴗω\u0301 y'))).toEqual(['omega']);
  });

  it('flushes a glyph at the very end of the turn on finish(), once', () => {
    const scanner = new EmotionScanner(DEFAULT_EXPRESSIONS);
    expect(scanner.push('Adiós •ᴗ•')).toEqual([]);
    expect(scanner.finish()).toEqual(findEmotions('Adiós •ᴗ•', DEFAULT_EXPRESSIONS));
    expect(scanner.finish()).toEqual([]);
    expect(scanner.push('Adiós •ᴗ• y')).toEqual([]);
  });

  it('accepts the final text in finish()', () => {
    const scanner = new EmotionScanner(DEFAULT_EXPRESSIONS);
    expect(scanner.push('x')).toEqual([]);
    expect(names(scanner.finish('x •ᴗ•'))).toEqual(['calma']);
  });

  it('does not report a glyph inside inline code that is still open', () => {
    const scanner = new EmotionScanner(DEFAULT_EXPRESSIONS);
    expect(scanner.push('usa `•ᴗ• y')).toEqual([]);
    expect(scanner.push('usa `•ᴗ•` y')).toEqual([]);
    expect(scanner.finish()).toEqual([]);
  });

  it('reports a glyph after a lone backtick once the paragraph ends, or at the end of the turn', () => {
    const atEnd = new EmotionScanner(DEFAULT_EXPRESSIONS);
    expect(atEnd.push('a ` b •ᴗ• c')).toEqual([]);
    expect(names(atEnd.finish())).toEqual(['calma']);
    const byParagraph = new EmotionScanner(DEFAULT_EXPRESSIONS);
    expect(names(byParagraph.push('a ` b •ᴗ• c\n\nd'))).toEqual(['calma']);
  });

  it('does not report a glyph inside a link target that is still open', () => {
    const scanner = new EmotionScanner(DEFAULT_EXPRESSIONS);
    expect(scanner.push('[ver](docs/•ᴗ• ')).toEqual([]);
    expect(scanner.push('[ver](docs/•ᴗ•) y')).toEqual([]);
    expect(scanner.finish()).toEqual([]);
  });

  it('never reports a match that a later combining mark undoes', () => {
    const list = entries(['cara', '•ᴗo']);
    const undone = new EmotionScanner(list);
    expect(undone.push('x •ᴗo\u0335')).toEqual([]);
    expect(undone.push('x •ᴗo\u0335\u0301 y')).toEqual([]);
    expect(undone.finish()).toEqual([]);
    expect(findEmotions('x •ᴗo\u0335\u0301 y', list)).toEqual([]);
    const kept = new EmotionScanner(list);
    expect(kept.push('x •ᴗo\u0335')).toEqual([]);
    expect(names(kept.push('x •ᴗo\u0335 y'))).toEqual(['cara']);
  });

  it.each([
    ['a URL that runs into a link never closed', 'https://a.b/[^_^](x y z'],
    ['a URL that runs into a link closed later', 'https://a.b/[^_^](x) y'],
    ['a later label glyph', 'https://a.b/[^_^ ✧ᴗ✧](x) y'],
    ['a label glyph, link never closed', 'https://a.b/[^_^ ✧ᴗ✧](x y'],
  ])('streams %s to exactly the final matches', (_label, text) => {
    expect(streamed(text, DEFAULT_EXPRESSIONS)).toEqual(findEmotions(text, DEFAULT_EXPRESSIONS));
  });

  it('can be seeded with the text so far without replaying it later', () => {
    const scanner = new EmotionScanner(DEFAULT_EXPRESSIONS);
    expect(names(scanner.push('a ^_^ b •ᴗ• c')).at(-1)).toBe('calma');
    expect(names(scanner.push('a ^_^ b •ᴗ• c ✧ᴗ✧ d'))).toEqual(['emocion']);
  });
});

describe('EmotionScanner: streaming equals the final text', () => {
  const list = [
    ...DEFAULT_EXPRESSIONS,
    ...SUPPLEMENTARY,
    ...entries(['lenny', '( ͡° ͜ʖ ͡°)'], ['caja', '[•ᴗ•]'], ['comillas', '"_"'], ['ojos', 'o_o'], ['triple', 'o_o_o']),
    ...entries(['cara', '•ᴗo'], ['dos', '👨💻'], ['programando', '👨‍💻👍']),
  ];
  // Pieces chosen to hit every undecided case: marks still to come, quotes, code, links, URLs, joiners.
  const pieces = [
    '•ᴗ•', '^_^', 'òᴗó', 'ò', 'o', 'ᴗ', '•', '́', '̵', ' ', ' ', 'y', 'ñ', '"', "'", '`',
    '``', '[', '](', ')', 'https://a.b/', '\n\n', '```', '​', '‍', '👨', '💻', '👍', '▣🝙▣',
    '_', 'x', '( ͡° ͜ʖ ͡°)', '¬_¬', 'o_o', '_o', '[•ᴗ•]', '"_"', '\uD83D',
  ];

  it('reports exactly findEmotions for any text, grown one unit or one chunk at a time', () => {
    let seed = 20261027;
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    for (let n = 0; n < 400; n++) {
      let text = '';
      for (let k = 1 + Math.floor(random() * 24); k > 0; k--) text += pieces[Math.floor(random() * pieces.length)];
      const expected = findEmotions(text, list);
      expect(streamed(text, list), text).toEqual(expected);
      const scanner = new EmotionScanner(list);
      const chunked: EmotionMatch[] = [];
      for (let i = 0; i < text.length; ) {
        i = Math.min(text.length, i + 1 + Math.floor(random() * 6));
        chunked.push(...scanner.push(text.slice(0, i)));
      }
      expect([...chunked, ...scanner.finish()], text).toEqual(expected);
    }
  });
});

describe('EmotionScanner: the cost of a streamed reply', () => {
  afterEach(() => vi.restoreAllMocks());

  it('normalises only the new text on each push, not the whole reply again', () => {
    const reply = Array.from({ length: 400 }, (_, i) => `frase ${i} •ᴗ• y o\u0300ᴗo\u0301, `).join('');
    const segment = vi.spyOn(Intl.Segmenter.prototype, 'segment');
    const scanner = new EmotionScanner(DEFAULT_EXPRESSIONS);
    const seen: EmotionMatch[] = [];
    for (let i = 8; i < reply.length + 8; i += 8) seen.push(...scanner.push(reply.slice(0, i)));
    const segmented = segment.mock.calls.reduce((sum, [input]) => sum + input.length, 0);
    vi.restoreAllMocks();
    expect([...seen, ...scanner.finish()]).toEqual(findEmotions(reply, DEFAULT_EXPRESSIONS));
    // Normalising the whole reply on every push would read about length² / 16 code units.
    expect(segmented).toBeLessThan(reply.length * 3);
  });
});
