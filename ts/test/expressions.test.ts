import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as catalogue from '../src/catalogue/index.js';
import {
  DEFAULT_EXPRESSIONS,
  EXPRESSION_LIMITS,
  STATE_FACES,
  expressionsVersion,
  faceParts,
  glyphToName,
  parseExpressions,
  resolveExpressions,
  stateGlyph,
  type ExpressionEntry,
} from '../src/catalogue/expressions.js';
import { EXPRESSIONS_SHAPE } from './fixtures/expressionsShape.js';

const entry = (name: string, glyph: string): string => `  ${name} = "${glyph}",`;
const parse = (...lines: string[]) => parseExpressions(lines.join('\n'));
const glyphsOf = (entries: readonly ExpressionEntry[]) => entries.map(value => value.glyph);

/** MindFace's own list: the default map with Mind's X_X and MF's ¬_¬ twice. */
const MF_CHANGES: Record<string, string> = { noqueado: 'X_X', irritacion: '¬_¬', automatismo: '▣🝙▣', sorpresa: 'O.O',
  odio: '•\u0300~•\u0301' };
/** The 28 entries added to the defaults: MindFace never had them. */
const OWNER_ADDITIONS = [
  'entusiasmo', 'ilusion', 'timidez', 'cariño', 'satisfaccion', 'sospecha', 'atencion', 'decepcion', 'resignacion',
  'desconsuelo', 'nervios', 'admiracion', 'serenidad', 'reflexion', 'duda', 'estupefaccion', 'impaciencia', 'bostezo',
  'indignacion', 'agobio', 'esfuerzo', 'compasion', 'disculpa', 'concentracion', 'eureka', 'incomodidad',
  'pena', 'sueño',
];
const mindFaceList = (): ExpressionEntry[] =>
  DEFAULT_EXPRESSIONS.filter(value => !OWNER_ADDITIONS.includes(value.name))
    .map(value => (value.name in MF_CHANGES ? { ...value, glyph: MF_CHANGES[value.name]! } : { ...value }));

describe('the package surface', () => {
  it('ships the catalogue as the ./catalogue entry, with the scanner and maskNonProse', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
      name: string;
      exports: Record<string, string>;
    };
    expect(pkg.name).toBe('mind-faces');
    expect(pkg.exports['./catalogue']).toBe('./src/catalogue/index.ts');
    expect(catalogue.parseExpressions).toBe(parseExpressions);
    expect(catalogue.EmotionScanner).toBeTypeOf('function');
    expect(catalogue.maskNonProse).toBeTypeOf('function');
  });
});

describe('parseExpressions: the line grammar', () => {
  it('reads strict full-line entries with optional comma, //-families and NFC names and glyphs', () => {
    const parsed = parse(
      '# Título en prosa',
      'Uso estas caras = "no es una entrada" en medio de la frase.',
      '// Alegría y felicidad',
      '  alegria = "ᵔᗜᵔ",',
      'felicidad="^_^"',
      '\tcarcajada  =  "˃ᗜ˂" ,  ',
      '//',
      '  picardi\u0301a = "o\u0300ᴗo\u0301"',
      '"Hola, ✧ᴗ✧ esto es un ejemplo", dijo.',
      '- **Regla:** nunca expliques una cara (ej: "(felicidad) ^_^).',
      'calma = "•ᴗ•" y sigue',
    );
    expect(parsed.warnings).toEqual([]);
    expect(parsed.entries).toEqual([
      { name: 'alegria', glyph: 'ᵔᗜᵔ', family: 'Alegría y felicidad', layout: 'parts' },
      { name: 'felicidad', glyph: '^_^', family: 'Alegría y felicidad', layout: 'parts' },
      { name: 'carcajada', glyph: '˃ᗜ˂', family: 'Alegría y felicidad', layout: 'parts' },
      { name: 'picardía', glyph: 'òᴗó', layout: 'parts' },
    ]);
  });

  it('strips invisible characters from glyphs before validating them', () => {
    const parsed = parse(entry('calma', '\u200B•\u2060ᴗ\u00AD•\uFEFF'), entry('nada', '\u200B\u200C\u200D'));
    expect(glyphsOf(parsed.entries)).toEqual(['•ᴗ•']);
    expect(parsed.warnings).toEqual([{ line: 2, reason: 'empty-glyph', name: 'nada', glyph: '' }]);
  });

  it('strips a joiner that holds nothing together, and composes across a removed invisible', () => {
    const parsed = parse(entry('calma', '•\u200Dᴗ•'), entry('alivio', '\u200D-ᴗ-\u200D'), entry('picardía', 'o\u200B\u0300ᴗó'));
    expect(parsed.warnings).toEqual([]);
    expect(parsed.entries.map(value => [value.glyph, value.layout])).toEqual([
      ['•ᴗ•', 'parts'],
      ['-ᴗ-', 'parts'],
      ['òᴗó', 'parts'],
    ]);
  });

  it('keeps the joiners inside an emoji, so a face built from joined emoji shows them intact', () => {
    const coder = '👨\u200D💻';
    const coderToo = '👩\u200D💻';
    const parsed = parse(entry('programando', `${coder}👍`), entry('equipo', `${coder}_${coderToo}`));
    expect(parsed.warnings).toEqual([]);
    expect(parsed.entries).toEqual([
      { name: 'programando', glyph: `${coder}👍`, layout: 'whole' },
      { name: 'equipo', glyph: `${coder}_${coderToo}`, layout: 'parts' },
    ]);
    expect(faceParts(`${coder}_${coderToo}`)).toEqual({ left: coder, mouth: '_', right: coderToo });
  });

  it('lets the last duplicate name win, at its own position, and says so', () => {
    const parsed = parse(entry('calma', '•ᴗ•'), entry('risa', '˃ᴗ˂'), entry('calma', '-ᴗ-'));
    expect(parsed.entries.map(value => [value.name, value.glyph])).toEqual([['risa', '˃ᴗ˂'], ['calma', '-ᴗ-']]);
    expect(parsed.warnings).toEqual([{ line: 3, reason: 'duplicate-name', name: 'calma', glyph: '-ᴗ-' }]);
  });

  it('keeps two names that share a glyph, and glyphToName gives it to the last (¬_¬ → desprecio)', () => {
    const parsed = parse(entry('irritacion', '¬_¬'), entry('desprecio', '¬_¬'));
    expect(parsed.entries).toHaveLength(2);
    expect(glyphToName(parsed.entries).get('¬_¬')).toBe('desprecio');
  });

  it('reads a line ending in a long run of spaces in linear time (CodeQL polynomial-redos)', () => {
    expect(parse(`-=""${' '.repeat(100_000)}x`).entries).toEqual([]);
    expect(parse(`calma = "•ᴗ•"${' '.repeat(100_000)},${' '.repeat(100_000)}`).entries.map(entry => entry.name))
      .toEqual(['calma']);
  });
});

describe('parseExpressions: glyph validation', () => {
  it.each([
    ['empty', '', 'empty-glyph'],
    ['whitespace only', '   ', 'empty-glyph'],
    ['leading whitespace', ' x_x', 'edge-whitespace'],
    ['trailing whitespace', 'x_x\t', 'edge-whitespace'],
    ['a single ASCII grapheme', '.', 'single-grapheme'],
    ['a single letter', 'e', 'single-grapheme'],
    ['a single emoji', '😀', 'single-grapheme'],
    ['a single combined grapheme', 'e\u0301', 'single-grapheme'],
    ['a ZWJ emoji (one grapheme as written)', '👨\u200D💻', 'single-grapheme'],
    ['a ZWJ flag', '🏳️\u200D🌈', 'single-grapheme'],
    ['a ZWJ family', '👨\u200D👩\u200D👧', 'single-grapheme'],
    ['a kaomoji with a backtick', '(`Д´)', 'backtick'],
    ['backtick eyes', '`_`', 'backtick'],
    ['two ASCII characters', '--', 'two-ascii'],
    ['two dots', '..', 'two-ascii'],
    ['an ASCII smiley', ':)', 'two-ascii'],
    ['a repeated ASCII character', '...', 'repeated-ascii'],
    ['a repeated ASCII run', '!!!!', 'repeated-ascii'],
    ['a glyph over the cap', '(◕‿◕)(◕‿◕)(◕‿◕)!!', 'glyph-too-long'],
  ])('rejects %s with a warning', (_label, glyph, reason) => {
    const parsed = parse('// Familia', entry('cara', glyph));
    expect(parsed.entries).toEqual([]);
    expect(parsed.warnings).toEqual([{ line: 2, reason, name: 'cara', glyph: glyph.normalize('NFC') }]);
  });

  it.each(['o_O', '._.', '-_-', 'T_T', '$_$', '^_^', 'X_X', ':-)'])('accepts the 3-ASCII kaomoji %s as parts', glyph => {
    expect(parse(entry('cara', glyph)).entries).toEqual([{ name: 'cara', glyph, layout: 'parts' }]);
  });

  it.each([
    ['a parenthesised face', '(◕‿◕)'],
    ['a bear', 'ʕ•ᴥ•ʔ'],
    ['a face with inner spaces', '( ͡° ͜ʖ ͡°)'],
    ['two emoji', '🙈🙉'],
    ['two non-ASCII graphemes', '•ᴗ'],
    ['one ASCII and one not', '^ᴗ'],
  ])('classifies %s as a whole face', (_label, glyph) => {
    expect(parse(entry('cara', glyph)).entries).toEqual([{ name: 'cara', glyph, layout: 'whole' }]);
  });

  it('keeps combining marks with their eye and counts graphemes, not code units', () => {
    const parsed = parse(entry('confianza', '•\u0300֊•\u0301'), entry('automatismo', '▣🝙▣'));
    expect(parsed.entries.map(value => value.layout)).toEqual(['parts', 'parts']);
  });
});

describe('parseExpressions: caps', () => {
  it('rejects names over the cap', () => {
    const long = 'n'.repeat(EXPRESSION_LIMITS.name + 1);
    expect(parse(entry(long, '•ᴗ•'))).toEqual({
      entries: [],
      warnings: [{ line: 1, reason: 'name-too-long', name: long, glyph: '•ᴗ•' }],
    });
    expect(parse(entry('n'.repeat(EXPRESSION_LIMITS.name), '•ᴗ•')).entries).toHaveLength(1);
  });

  it('accepts a glyph exactly at the cap', () => {
    const glyph = '(' + '◕'.repeat(EXPRESSION_LIMITS.glyph - 2) + ')';
    expect(parse(entry('ancha', glyph)).entries).toEqual([{ name: 'ancha', glyph, layout: 'whole' }]);
  });

  it('keeps the first 256 names and warns for every line past the cap', () => {
    const lines = Array.from({ length: EXPRESSION_LIMITS.entries + 2 }, (_, i) => entry(`cara${i}`, `${i}ᴗ${i}`));
    const parsed = parseExpressions(lines.join('\n'));
    expect(parsed.entries).toHaveLength(EXPRESSION_LIMITS.entries);
    expect(parsed.warnings.map(warning => [warning.line, warning.reason])).toEqual([
      [EXPRESSION_LIMITS.entries + 1, 'too-many-entries'],
      [EXPRESSION_LIMITS.entries + 2, 'too-many-entries'],
    ]);
  });

  it('drops a family over the cap, with a warning, without dropping its entries', () => {
    const family = 'f'.repeat(EXPRESSION_LIMITS.family + 1);
    const parsed = parse(`// ${family}`, entry('calma', '•ᴗ•'));
    expect(parsed.entries).toEqual([{ name: 'calma', glyph: '•ᴗ•', layout: 'parts' }]);
    expect(parsed.warnings).toEqual([{ line: 1, reason: 'family-too-long' }]);
  });
});

describe('the production file shape', () => {
  it('parses to exactly the entries MindFace knew, ignoring the prose, the rules and the example', () => {
    const parsed = parseExpressions(EXPRESSIONS_SHAPE);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.entries).toEqual(mindFaceList());
    expect(parsed.entries).toHaveLength(51);
    expect(new Set(glyphsOf(parsed.entries)).size).toBe(50);
    expect(new Set(parsed.entries.map(value => value.family)).size).toBe(11);
  });

  it('resolves ¬_¬ to desprecio and the NFD lines to their NFC glyphs', () => {
    const { entries } = parseExpressions(EXPRESSIONS_SHAPE);
    const names = glyphToName(entries);
    expect(names.get('¬_¬')).toBe('desprecio');
    expect(names.get('òᴗó')).toBe('picardía');
    expect(names.get('òᯅó')).toBe('furia');
    expect(names.get('▣🝙▣')).toBe('automatismo');
  });
});

describe('the default map', () => {
  it('is MindFace\'s canonical list with x_x as the knocked face', () => {
    expect(DEFAULT_EXPRESSIONS).toHaveLength(79);
    expect(new Set(glyphsOf(DEFAULT_EXPRESSIONS)).size).toBe(79);
    expect(mindFaceList()).toHaveLength(51);
    expect(DEFAULT_EXPRESSIONS.find(value => value.name === 'noqueado')?.glyph).toBe('x_x');
    expect(DEFAULT_EXPRESSIONS.find(value => value.name === 'irritacion')?.glyph).toBe('ಠ_ಠ');
    expect(DEFAULT_EXPRESSIONS.find(value => value.name === 'automatismo')?.glyph).toBe('▣_▣');
    expect(DEFAULT_EXPRESSIONS.find(value => value.name === 'desconsuelo')?.glyph).toBe('ಥ_ಥ');
    expect(DEFAULT_EXPRESSIONS.find(value => value.name === 'sorpresa')?.glyph).toBe('○.○');
    expect(DEFAULT_EXPRESSIONS.every(value => value.layout === 'parts')).toBe(true);
    expect(glyphToName(DEFAULT_EXPRESSIONS).get('¬_¬')).toBe('desprecio');
  });

  it('validates under its own rules: written out as a file it parses back unchanged', () => {
    const lines: string[] = [];
    let family: string | undefined;
    for (const value of DEFAULT_EXPRESSIONS) {
      if (value.family !== family) lines.push(`// ${(family = value.family)}`);
      lines.push(entry(value.name, value.glyph));
    }
    expect(parseExpressions(lines.join('\n'))).toEqual({ entries: [...DEFAULT_EXPRESSIONS], warnings: [] });
  });

  it('pins the state faces to the default map', () => {
    expect(STATE_FACES).toEqual({
      calma: '•ᴗ•',
      alerta: '⊙_⊙',
      curiosidad: '°ᴗ°',
      noqueado: 'x_x',
      agotamiento: '._.',
      somnolencia: 'u_u',
      alegria: 'ᵔᗜᵔ',
      sueño: '-.-',
    });
    const names = glyphToName(DEFAULT_EXPRESSIONS);
    for (const [name, glyph] of Object.entries(STATE_FACES)) expect(names.get(glyph)).toBe(name);
  });
});

describe('resolveExpressions', () => {
  it('gives an entity with valid entries only its own list', () => {
    const parsed = parse(entry('calma', '-ᴗ-'), entry('cara', '.'));
    expect(resolveExpressions(parsed)).toEqual({ source: 'entity', entries: parsed.entries, warnings: parsed.warnings });
  });

  it('falls back to the default map without a file, silently', () => {
    expect(resolveExpressions(null)).toEqual({ source: 'default', entries: DEFAULT_EXPRESSIONS, warnings: [] });
  });

  it('falls back to the default map, with a warning, when the file has no valid entry', () => {
    const parsed = parse('# Solo prosa', entry('cara', '..'));
    expect(resolveExpressions(parsed)).toEqual({
      source: 'default',
      entries: DEFAULT_EXPRESSIONS,
      warnings: [...parsed.warnings, { line: 0, reason: 'no-valid-entries' }],
    });
  });
});

describe('stateGlyph', () => {
  it('prefers the entity\'s entry, matched ignoring case and accents', () => {
    const { entries } = parse(entry('Noqueado', 'X_X'), entry('alegría', '^_^'));
    expect(stateGlyph('noqueado', entries)).toBe('X_X');
    expect(stateGlyph('alegria', entries)).toBe('^_^');
  });

  it('falls back to the default\'s state face, so it is never empty', () => {
    const { entries } = parse(entry('calma', '-ᴗ-'));
    expect(stateGlyph('somnolencia', entries)).toBe('u_u');
    expect(stateGlyph('sueño', [])).toBe('-.-');
    // sueño folds case and accents like the other state faces.
    expect(stateGlyph('sueño', parse(entry('Sueno', 'z_z')).entries)).toBe('z_z');
    expect(stateGlyph('sueño', parse(entry('SUEÑO', 'z.z')).entries)).toBe('z.z');
    expect(DEFAULT_EXPRESSIONS.some(value => value.name === 'sueño' && value.glyph === '-.-')).toBe(true);
    expect(stateGlyph('noqueado', [])).toBe('x_x');
    expect(stateGlyph('calma', entries)).toBe('-ᴗ-');
  });
});

describe('expressionsVersion', () => {
  const base = parse(entry('calma', '•ᴗ•'), entry('risa', '˃ᴗ˂')).entries;

  it('is a stable 8-hex FNV-1a of the canonical entries', () => {
    expect(expressionsVersion(base)).toMatch(/^[0-9a-f]{8}$/);
    expect(expressionsVersion(base)).toBe(expressionsVersion(parse(entry('calma', '•ᴗ•'), entry('risa', '˃ᴗ˂')).entries));
    // FNV-1a 32 over the UTF-8 of the canonical JSON `[]` (the standard vectors: '' → 811c9dc5).
    expect(expressionsVersion([])).toBe('741638a5');
  });

  it('changes with a glyph, a name or the order, not with a family label', () => {
    const version = expressionsVersion(base);
    expect(expressionsVersion(parse(entry('calma', '-ᴗ-'), entry('risa', '˃ᴗ˂')).entries)).not.toBe(version);
    expect(expressionsVersion(parse(entry('calmo', '•ᴗ•'), entry('risa', '˃ᴗ˂')).entries)).not.toBe(version);
    expect(expressionsVersion([...base].reverse())).not.toBe(version);
    expect(expressionsVersion(base.map(value => ({ ...value, family: 'Otra' })))).toBe(version);
  });
});

describe('faceParts', () => {
  it('splits a 3-grapheme face into eyes and mouth, keeping combining marks', () => {
    expect(faceParts('•ᴗ•')).toEqual({ left: '•', mouth: 'ᴗ', right: '•' });
    expect(faceParts('•\u0300֊•\u0301')).toEqual({ left: '•\u0300', mouth: '֊', right: '•\u0301' });
    expect(faceParts('▣🝙▣')).toEqual({ left: '▣', mouth: '🝙', right: '▣' });
  });

  it('returns null for a whole face', () => {
    expect(faceParts('(◕‿◕)')).toBeNull();
    expect(faceParts('🙈🙉')).toBeNull();
  });
});
