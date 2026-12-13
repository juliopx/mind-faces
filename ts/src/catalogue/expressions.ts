/**
 * MindEmotions for the face: the per-entity expression map read from
 * EXPRESSIONS.md, MindFace's default map, and the glyph matcher that tells the PWA face which
 * emotion Mind just wrote. Pure (no fs, no DOM); exported as the `mind-faces/catalogue` entry so the
 * server and the web bundle import the same table.
 *
 * The harness keeps injecting EXPRESSIONS.md verbatim into the prompt; this module only reads its
 * `name = "glyph"` lines. Contract and validation rules: docs/packages/entity.md §1.1.
 */
import { maskNonProse } from './nonProse.js';

export { maskNonProse, type MaskOptions } from './nonProse.js';

/** Caps, in UTF-16 code units (`entries` counts distinct names). */
export const EXPRESSION_LIMITS = Object.freeze({ entries: 256, name: 40, glyph: 16, family: 60 });

/** `parts`: exactly 3 graphemes, animated as eye, mouth, eye. `whole`: animated as one block. */
export type ExpressionLayout = 'parts' | 'whole';

export interface ExpressionEntry {
  name: string;
  glyph: string;
  /** The `//` family line above the entry, when there is one. */
  family?: string;
  layout: ExpressionLayout;
}

export type ExpressionWarningReason =
  | 'empty-glyph'
  | 'edge-whitespace'
  | 'single-grapheme'
  | 'two-ascii'
  | 'repeated-ascii'
  | 'backtick'
  | 'glyph-too-long'
  | 'name-too-long'
  | 'family-too-long'
  | 'too-many-entries'
  | 'duplicate-name'
  | 'no-valid-entries';

/** A rejected or overridden line. Carries the line number and the entry, never the file's prose. */
export interface ExpressionWarning {
  /** 1-based line in EXPRESSIONS.md; 0 for a warning about the whole file. */
  line: number;
  reason: ExpressionWarningReason;
  name?: string;
  glyph?: string;
}

export interface ParsedExpressions {
  entries: ExpressionEntry[];
  warnings: ExpressionWarning[];
}

export interface ResolvedExpressions {
  source: 'entity' | 'default';
  entries: readonly ExpressionEntry[];
  warnings: ExpressionWarning[];
}

/**
 * Characters models sometimes insert that carry no ink: U+2060,
 * U+200B, U+200C, U+FEFF, U+00AD, and the zero-width joiner, handled apart (`dropLooseJoiner`).
 */
const INVISIBLE = new Set([0x2060, 0x200b, 0x200c, 0xfeff, 0x00ad]);
const ZWJ = '\u200D';
// `\s*(?:,\s*)?$`, not `\s*,?\s*$`: two runs of spaces side by side are quadratic on a long one.
const ENTRY_LINE = /^\s*([\p{L}\p{M}\p{N}_-]+)\s*=\s*"(.*)"\s*(?:,\s*)?$/u;
const FAMILY_LINE = /^\s*\/\/(.*)$/;
const isAscii = (text: string): boolean =>
  Array.from(text).every(char => char.charCodeAt(0) < 0x80);

let graphemeSegmenter: Intl.Segmenter | undefined;
const segmenter = (): Intl.Segmenter =>
  (graphemeSegmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' }));
export const graphemes = (text: string): string[] =>
  Array.from(segmenter().segment(text), part => part.segment);

/** The text from `from` on without the invisible characters, with each kept unit's original index. */
function withoutInvisible(text: string, from = 0): { shown: string; origin: number[] } {
  let shown = '';
  const origin: number[] = [];
  for (let i = from; i < text.length; i++) {
    if (INVISIBLE.has(text.charCodeAt(i))) continue;
    shown += text[i];
    origin.push(i);
  }
  return { shown, origin };
}

/**
 * A grapheme without its zero-width joiners, unless they hold an emoji together (👨‍💻): dropping
 * them would split it into separate emoji, so it keeps them, in a glyph and in the matched text.
 */
function dropLooseJoiner(grapheme: string): string {
  if (!grapheme.includes(ZWJ)) return grapheme;
  const loose = grapheme.replaceAll(ZWJ, '');
  return graphemes(loose).length > 1 ? grapheme : loose;
}

/** A glyph as the face shows it and the matcher finds it: no invisible characters, NFC. */
export const normalizeGlyph = (raw: string): string =>
  graphemes(withoutInvisible(raw).shown).map(dropLooseJoiner).join('').normalize('NFC');

/** The layout of a glyph, or why the layout rules (plus the repeated-ASCII and backtick rules) rejects it. */
function classify(glyph: string): ExpressionLayout | ExpressionWarningReason {
  if (!glyph.trim()) return 'empty-glyph';
  if (glyph.length > EXPRESSION_LIMITS.glyph) return 'glyph-too-long';
  if (/^\s|\s$/u.test(glyph)) return 'edge-whitespace';
  // Counted with an emoji's joiners in place: 👨‍💻 is one grapheme, an ordinary emoji.
  const parts = graphemes(glyph);
  if (parts.length === 1) return 'single-grapheme';
  // These would match ordinary punctuation ('--', '..', '...'): a flickering face, silenced speech.
  if (parts.length === 2 && isAscii(glyph)) return 'two-ascii';
  if (isAscii(glyph) && new Set(glyph).size === 1) return 'repeated-ascii';
  // A backtick opens or closes inline code, which the matcher skips: the face would never react.
  if (glyph.includes('`')) return 'backtick';
  return parts.length === 3 ? 'parts' : 'whole';
}

/**
 * Read the `name = "glyph",` lines of an EXPRESSIONS.md. Only full lines of that form are entries
 * (indentation, spacing and the trailing comma are free); `//` lines set the family of the entries
 * below them; every other line (headings, prose, rules, examples) is ignored. Names and glyphs are
 * NFC-normalised and glyphs lose invisible characters (an emoji keeps its joiners). A repeated name
 * keeps its last line.
 */
export function parseExpressions(md: string): ParsedExpressions {
  const kept = new Map<string, ExpressionEntry>();
  const warnings: ExpressionWarning[] = [];
  let family: string | undefined;
  md.replace(/^\uFEFF/, '').split(/\r?\n/).forEach((text, index) => {
    const line = index + 1;
    const familyLine = FAMILY_LINE.exec(text);
    if (familyLine) {
      family = familyLine[1]!.trim().normalize('NFC') || undefined;
      if (family && family.length > EXPRESSION_LIMITS.family) {
        warnings.push({ line, reason: 'family-too-long' });
        family = undefined;
      }
      return;
    }
    const entryLine = ENTRY_LINE.exec(text);
    if (!entryLine) return;
    const name = entryLine[1]!.normalize('NFC');
    const glyph = normalizeGlyph(entryLine[2]!);
    const layout = name.length > EXPRESSION_LIMITS.name ? 'name-too-long' : classify(glyph);
    if (layout !== 'parts' && layout !== 'whole') {
      warnings.push({ line, reason: layout, name, glyph });
      return;
    }
    if (kept.has(name)) {
      warnings.push({ line, reason: 'duplicate-name', name, glyph });
      kept.delete(name);
    } else if (kept.size >= EXPRESSION_LIMITS.entries) {
      warnings.push({ line, reason: 'too-many-entries', name, glyph });
      return;
    }
    kept.set(name, family ? { name, glyph, family, layout } : { name, glyph, layout });
  });
  return { entries: [...kept.values()], warnings };
}

/**
 * The map an entity's face uses: its own valid entries only, or the default map when it has
 * no EXPRESSIONS.md (`parsed` null) or none of its lines is a valid entry (with a warning).
 */
export function resolveExpressions(parsed: ParsedExpressions | null): ResolvedExpressions {
  if (parsed && parsed.entries.length > 0) return { source: 'entity', ...parsed };
  if (!parsed) return { source: 'default', entries: DEFAULT_EXPRESSIONS, warnings: [] };
  const empty: ExpressionWarning = { line: 0, reason: 'no-valid-entries' };
  return { source: 'default', entries: DEFAULT_EXPRESSIONS, warnings: [...parsed.warnings, empty] };
}

/** FNV-1a (32-bit, hex) of the canonical JSON of the entries' [name, glyph, layout], in order. */
export function expressionsVersion(entries: readonly ExpressionEntry[]): string {
  const canonical = JSON.stringify(entries.map(value => [value.name, value.glyph, value.layout]));
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(canonical)) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** Glyph → name. The last entry wins for a shared glyph, so ¬_¬ is desprecio, as in MindFace. */
export function glyphToName(entries: readonly ExpressionEntry[]): Map<string, string> {
  return new Map(entries.map(value => [value.glyph, value.name]));
}

export interface FaceParts {
  left: string;
  mouth: string;
  right: string;
}

/** Eyes and mouth of a 3-grapheme face (combining marks stay with their eye); null if whole. */
export function faceParts(glyph: string): FaceParts | null {
  const [left, mouth, right, ...rest] = graphemes(glyph);
  return left !== undefined && mouth !== undefined && right !== undefined && rest.length === 0
    ? { left, mouth, right }
    : null;
}

// ── The default map ────────────────────────────────────────────────────────────────────────────

/** MindFace's canonical list, order and families, plus 28 additions; noqueado x_x, irritacion ಠ_ಠ, automatismo ▣_▣ (🝙 is missing from most fonts), sorpresa ○.○. */
type Row = readonly [name: string, glyph: string];
const DEFAULT_TABLE: ReadonlyArray<readonly [family: string, rows: readonly Row[]]> = [
  ['Alegría y felicidad', [
    ['alegria', 'ᵔᗜᵔ'], ['felicidad', '^_^'], ['carcajada', '˃ᗜ˂'], ['risa', '˃ᴗ˂'],
    ['emocion', '✧ᴗ✧'], ['extasis', '°ᗜ°'], ['entusiasmo', '>ᴗ<'], ['ilusion', '☆ᴗ☆'],
    ['admiracion', '✦o✦'], ['eureka', '✧▽✧'],
  ]],
  ['Afecto y calidez', [
    ['amor', '♡ᴗ♡'], ['ternura', '^₃^'], ['calidez', '・ﻌ・'], ['gratitud', 'ᵔ‿ᵔ'],
    ['encanto', '•⩊•'], ['timidez', 'ꈍᴗꈍ'], ['cariño', 'ᵔ⩊ᵔ'], ['compasion', 'ᵔ︵ᵔ'],
  ]],
  ['Calma y bienestar', [
    ['calma', '•ᴗ•'], ['alivio', '-ᴗ-'], ['confianza', '•\u0300֊•\u0301'],
    ['orgullo', '•\u0300ᴗ•\u0301'], ['determinacion', '•\u0300‿•\u0301'], ['satisfaccion', '˘ᴗ˘'],
    ['serenidad', '◡‿◡'],
  ]],
  ['Picardía y complicidad', [
    ['picardía', 'òᴗó'], ['suficiencia', '¬ᴗ¬'], ['complicidad', '•\u0300ᴗ-'], ['coqueteo', '^ᴗ<'],
  ]],
  ['Curiosidad y sorpresa', [
    ['curiosidad', '°ᴗ°'], ['sorpresa', '○.○'], ['asombro', '⊙.⊙'], ['confusion', 'o_O'],
    ['inspiracion', '*_*'], ['alerta', '⊙_⊙'], ['sospecha', 'ㆆ_ㆆ'], ['atencion', '•o•'],
    ['reflexion', '⚆_⚆'], ['duda', '◔_◔'], ['estupefaccion', 'ʘ_ʘ'],
    ['concentracion', '◉_◉'],
  ]],
  ['Tristeza y melancolía', [
    ['tristeza', 'ᴗ_ᴗ'], ['llanto', 'T_T'], ['melancolia', 'ᵕ_ᵕ'], ['nostalgia', 'ᵕᴗᵕ'],
    ['sufrimiento', '~_~'], ['decepcion', '•︵•'], ['resignacion', '-︵-'], ['desconsuelo', 'ಥ_ಥ'],
    ['disculpa', '˘︹˘'], ['pena', 'ㅠ_ㅠ'],
  ]],
  ['Enfado e irritación', [
    ['enfado', '>_<'], ['furia', 'òᯅó'], ['irritacion', 'ಠ_ಠ'], ['frustracion', '⩌︿⩌'],
    ['odio', '◣_◢'], ['impaciencia', 'ò︿ó'], ['indignacion', 'ಠ︵ಠ'],
  ]],
  ['Miedo y ansiedad', [
    ['miedo', '•\u0301~•\u0300'], ['preocupacion', '•\u0301-•\u0300'], ['ansiedad', '°ᯅ°'],
    ['verguenza', 'ꈍ-ꈍ'], ['nervios', '•﹏•'], ['agobio', 'ᗒ_ᗕ'], ['incomodidad', '°﹏°'],
  ]],
  ['Rechazo y desdén', [
    ['asco', '•ᯅ•'], ['desprecio', '¬_¬'], ['escepticismo', '¬､¬'], ['avaricia', '$_$'],
  ]],
  ['Fatiga y estados bajos', [
    ['aburrimiento', '-_-'], ['agotamiento', '._.'], ['somnolencia', 'u_u'], ['bostezo', '-ᗝ-'], ['sueño', '-.-'],
  ]],
  ['Estados físicos', [
    ['mareo', '꩜ᯅ꩜'], ['nausea', '+_+'], ['noqueado', 'x_x'], ['automatismo', '▣_▣'], ['esfuerzo', '>﹏<'],
  ]],
];

/**
 * The map for an entity without its own: MindFace's 51 entries plus 28 more, 79 in all with 79
 * distinct glyphs, all `parts`. MindFace itself showed ¬_¬ for both irritacion and desprecio; irritacion is ಠ_ಠ here
 * (a design decision), so the map passes `validateFaces`.
 */
export const DEFAULT_EXPRESSIONS: readonly ExpressionEntry[] = Object.freeze(
  DEFAULT_TABLE.flatMap(([family, rows]) =>
    rows.map(([name, glyph]): ExpressionEntry =>
      Object.freeze({ name, glyph, family, layout: 'parts' as const })),
  ),
);

/** The faces the app shows for its own states, from the default map. */
export const STATE_FACES = Object.freeze({
  calma: '•ᴗ•',
  alerta: '⊙_⊙',
  curiosidad: '°ᴗ°',
  noqueado: 'x_x',
  agotamiento: '._.',
  somnolencia: 'u_u',
  alegria: 'ᵔᗜᵔ',
  /** While Mind sleeps: a siesta or a consolidation. */
  sueño: '-.-',
} as const);
export type StateFaceName = keyof typeof STATE_FACES;

/** A name compared without case or accents (`Alegría` and `alegria` are one name). */
export const foldExpressionName = (name: string): string =>
  name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** A state's face: the entity's entry (name compared without case or accents), else the default. */
export function stateGlyph(name: StateFaceName, entries: readonly ExpressionEntry[]): string {
  const key = foldExpressionName(name);
  let glyph: string | undefined;
  for (const value of entries) if (foldExpressionName(value.name) === key) glyph = value.glyph;
  return glyph ?? STATE_FACES[name];
}

// ── Finding glyphs in text ─────────────────────────────────────

export interface EmotionMatch {
  /** Original-text range of the match, with the spaces and quote MindFace absorbs around it. */
  start: number;
  end: number;
  /** Original-text range of the glyph alone, in whole graphemes. */
  glyphStart: number;
  glyphEnd: number;
  name: string;
  glyph: string;
}

const ALPHA_DIGIT = /[a-zA-ZáéíóúüñÁÉÍÓÚÜÑ\d]/;
const QUOTES = new Set(['"', "'", '’']);

interface Matcher {
  /** [glyph, name], longest first (code units), ties in first-appearance order, as MindFace. */
  faces: Array<[string, string]>;
  /** NFD forms, to recognise a streaming tail that may still become a glyph. */
  decomposed: string[];
  longest: number;
}

const matchers = new WeakMap<readonly ExpressionEntry[], Matcher>();
function matcherFor(entries: readonly ExpressionEntry[]): Matcher {
  let matcher = matchers.get(entries);
  if (!matcher) {
    const faces = [...glyphToName(entries)].sort((a, b) => b[0].length - a[0].length);
    const decomposed = faces.map(([glyph]) => glyph.normalize('NFD'));
    matcher = { faces, decomposed, longest: Math.max(0, ...decomposed.map(glyph => glyph.length)) };
    matchers.set(entries, matcher);
  }
  return matcher;
}

/**
 * The text MindFace matched on (invisible characters dropped first, then NFC) with, for every one of
 * its code units, the original start and end of the grapheme it came from. NFC is applied grapheme
 * by grapheme, so the map stays exact when NFC changes the length: NFC never composes across
 * graphemes. An emoji keeps its joiners (`dropLooseJoiner`), so a glyph never matches part of one.
 */
interface Clean {
  text: string;
  startOf: number[];
  endOf: number[];
  /** The original text, and where (original, clean) its second-to-last grapheme starts. */
  source: string;
  resume: readonly [original: number, clean: number];
}

/**
 * With `previous`, the clean form of an earlier text that `text` extends, only the tail is
 * normalised again: every grapheme boundary but the last one is final once the code unit after it
 * has arrived, so the work starts at the second-to-last grapheme. `previous` is consumed.
 */
function normalizeForMatching(text: string, previous?: Clean): Clean {
  const reuse = previous !== undefined && text.startsWith(previous.source);
  const [from, kept] = reuse ? previous.resume : [0, 0];
  let clean = reuse ? previous.text.slice(0, kept) : '';
  const startOf = reuse ? previous.startOf : [];
  const endOf = reuse ? previous.endOf : [];
  startOf.length = endOf.length = kept;
  const { shown, origin } = withoutInvisible(text, from);
  let resume: [number, number] = [from, kept];
  let last: [number, number] = [from, kept];
  for (const { segment, index } of segmenter().segment(shown)) {
    const normal = dropLooseJoiner(segment).normalize('NFC');
    const start = origin[index]!;
    const end = origin[index + segment.length - 1]! + 1;
    resume = last;
    last = [start, clean.length];
    for (let unit = 0; unit < normal.length; unit++) {
      startOf.push(start);
      endOf.push(end);
    }
    clean += normal;
  }
  return { text: clean, startOf, endOf, source: text, resume };
}

/** A candidate in clean coordinates: [start, end) as MindFace; the glyph starts at `at`. */
interface Found {
  start: number;
  end: number;
  at: number;
  glyph: string;
  name: string;
}

interface Scan {
  clean: Clean;
  /** The matches, in text order. While streaming, only the decided ones. */
  found: Found[];
  /** While streaming, the clean start of the first candidate the rest of the reply may still change. */
  undecided: number;
}

/**
 * MindFace's matching over the clean text. While streaming (`partial`), a candidate is decided only
 * when the rest of the reply cannot change it: a character other than a space follows the glyph,
 * the character after the match lies before the text's last grapheme (a combining mark still to
 * come can change that grapheme, and NFC with it), and the glyph lies before the first construct
 * still open, where the streaming mask departs from the final one. An undecided candidate, valid or
 * not, may still win over a shorter one that overlaps it, so everything from its start waits.
 */
function scan(text: string, matcher: Matcher, partial: boolean, previous?: Clean): Scan {
  const clean = normalizeForMatching(text, previous);
  const mask = maskNonProse(text, { inlineCode: true, codeBlocks: true });
  const c = clean.text;
  const openAt = partial
    ? firstDifference(mask, maskNonProse(text, { inlineCode: true, codeBlocks: true, partial: true }))
    : text.length;
  const tailAt = partial ? lastGraphemeStart(clean) : c.length;
  let undecided = Infinity;
  const found: Found[] = [];
  for (const [glyph, name] of matcher.faces) {
    let from = 0;
    while (from < c.length) {
      const at = c.indexOf(glyph, from);
      if (at === -1) break;
      from = at + 1;
      const glyphEnd = at + glyph.length;
      if (found.some(other => at < other.end && glyphEnd > other.start)) continue;
      // Absorb optional spaces then an optional quote on each side.
      const start = absorbLeft(c, at);
      let end = glyphEnd;
      let e = end;
      while (e < c.length && c[e] === ' ') e++;
      if (e < c.length && QUOTES.has(c[e]!)) end = e + 1;
      const decided =
        !partial ||
        (e < c.length && end < tailAt && clean.endOf[glyphEnd - 1]! <= openAt && glyphEnd <= undecided);
      if (!decided) {
        undecided = Math.min(undecided, start);
        continue;
      }
      // No letter or digit right outside the match.
      if (start > 0 && ALPHA_DIGIT.test(c[start - 1]!)) continue;
      if (end < c.length && ALPHA_DIGIT.test(c[end]!)) continue;
      // Nor an emoji's joiner: the glyph would be part of that emoji.
      if (c[at - 1] === ZWJ || c[glyphEnd] === ZWJ) continue;
      if (masked(text, mask, clean.startOf[at]!, clean.endOf[glyphEnd - 1]!)) continue;
      found.push({ start, end, at, glyph, name });
    }
  }
  return { clean, found: found.sort((a, b) => a.start - b.start), undecided };
}

/** Where a match whose glyph starts at `at` starts: optional spaces then a quote are absorbed. */
function absorbLeft(c: string, at: number): number {
  let s = at - 1;
  while (s >= 0 && c[s] === ' ') s--;
  return s >= 0 && QUOTES.has(c[s]!) ? s : at;
}

/** The first index where two same-length strings differ, else their length. */
function firstDifference(a: string, b: string): number {
  let i = 0;
  while (i < a.length && a.charCodeAt(i) === b.charCodeAt(i)) i++;
  return i;
}

/** The clean index where the text's last grapheme starts (its length when empty). */
function lastGraphemeStart(clean: Clean): number {
  let at = clean.text.length;
  const last = clean.startOf[at - 1];
  while (at > 0 && clean.startOf[at - 1] === last) at--;
  return at;
}

function masked(text: string, mask: string, from: number, to: number): boolean {
  for (let i = from; i < to; i++) if (mask.charCodeAt(i) !== text.charCodeAt(i)) return true;
  return false;
}

function toMatch(found: Found, clean: Clean): EmotionMatch {
  return {
    start: clean.startOf[found.start]!,
    end: clean.endOf[found.end - 1]!,
    glyphStart: clean.startOf[found.at]!,
    glyphEnd: clean.endOf[found.at + found.glyph.length - 1]!,
    name: found.name,
    glyph: found.glyph,
  };
}

/**
 * Every glyph of `entries` in `text`, in text order, by MindFace's rules: literal matching
 * longest-first, overlaps skipped, spaces and a quote absorbed on each side, and no letter or digit
 * (Spanish letters included) right outside. Glyphs in fenced code, inline code, URLs and link
 * targets are not prose and are skipped, and so is a glyph that is part of a joined emoji.
 * Positions are offsets into the original `text`.
 */
export function findEmotions(text: string, entries: readonly ExpressionEntry[]): EmotionMatch[] {
  const { clean, found } = scan(text, matcherFor(entries), false);
  return found.map(value => toMatch(value, clean));
}

/**
 * Finds glyphs in a reply while it streams. `push(fullText)` takes the whole text so far and
 * returns only the matches that completed since the last call; `finish()` returns the rest at the
 * end of the turn, a glyph at the very end included. A match is reported only once the rest of the
 * reply cannot change it (`scan`: the character after it has arrived and is not in the last
 * grapheme, no construct is still open before it, no longer candidate over it is undecided), and
 * it waits while it reaches into a tail that may still become a longer glyph. Pushing the text so
 * far once, and ignoring all but the last result, seeds a scanner without replaying old glyphs.
 *
 * A push that extends the previous text normalises only the new tail, but the masking and the
 * literal search still read the whole reply, so a push costs time in proportion to its length.
 * Callers coalesce deltas and push at most every ~100 ms, never once per delta.
 */
export class EmotionScanner {
  private readonly entries: readonly ExpressionEntry[];
  private text = '';
  private clean: Clean | undefined;
  private lastStart = -1;
  private done = false;

  constructor(entries: readonly ExpressionEntry[]) {
    this.entries = entries;
  }

  push(fullText: string): EmotionMatch[] {
    if (this.done) return [];
    this.text = fullText;
    const matcher = matcherFor(this.entries);
    const { clean, found, undecided } = scan(fullText, matcher, true, this.clean);
    this.clean = clean;
    const pending = pendingTail(clean.text, matcher);
    // A longer glyph still forming at `pending` would also absorb a quote before it.
    const reach = absorbLeft(clean.text, pending);
    const settled: Found[] = [];
    for (const value of found) {
      if (value.start >= undecided || value.end > pending || value.at + value.glyph.length > reach) break;
      settled.push(value);
    }
    return this.take(settled, clean);
  }

  finish(fullText: string = this.text): EmotionMatch[] {
    if (this.done) return [];
    this.done = true;
    const { clean, found } = scan(fullText, matcherFor(this.entries), false, this.clean);
    this.clean = undefined;
    return this.take(found, clean);
  }

  private take(found: readonly Found[], clean: Clean): EmotionMatch[] {
    const out: EmotionMatch[] = [];
    for (const value of found) {
      const match = toMatch(value, clean);
      if (match.start <= this.lastStart) continue;
      out.push(match);
      this.lastStart = match.start;
    }
    return out;
  }
}

/** Where a tail that is a strict prefix of some glyph (compared in NFD) starts, else the length. */
function pendingTail(c: string, matcher: Matcher): number {
  for (let at = Math.max(0, c.length - matcher.longest); at < c.length; at++) {
    const tail = c.slice(at).normalize('NFD');
    const prefix = (glyph: string) => glyph.length > tail.length && glyph.startsWith(tail);
    if (matcher.decomposed.some(prefix)) return at;
  }
  return c.length;
}
