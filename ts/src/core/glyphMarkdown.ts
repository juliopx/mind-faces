import { findEmotions, glyphToName, maskNonProse, type ExpressionEntry } from '../catalogue/index.js';

/*
 * MindEmotion glyphs inside a message. They stay in the text,
 * inline, and are neither stripped nor read out by a screen reader:
 *
 * - `protectGlyphs` backslash-escapes the ASCII punctuation inside each glyph before markdown runs,
 *   so `*_*`, `>_<`, `~_~`, `^_^`, `$_$` and `^ᴗ<` come out literally instead of as emphasis, a
 *   quote, a strikethrough... CommonMark lets any ASCII punctuation be escaped, and an escape leaves
 *   no trace in the rendered text. While the reply streams, a tail that is a strict prefix of a
 *   glyph (`>_` on its way to `>_<`) is escaped too, so it never flashes as markdown. Glyphs in code,
 *   URLs and link targets are not prose (`findEmotions` skips them) and are left alone.
 * - `glyphMarkers` is the rehype step: each glyph left in a text node becomes
 *   `<span class="mind-emotion" aria-hidden="true">`, outside code.
 *
 * The raw text is never changed: storage, copy and reply read the message, and the speech positions
 * of the rendered markdown map back through `toSource`.
 */

/** CommonMark: any ASCII punctuation character may be backslash-escaped. */
const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/;
const ALPHA_DIGIT = /[\p{L}\p{N}]/u;

export interface ProtectedMarkdown {
  /** The text to hand to markdown. */
  text: string;
  /** A position in `text` as a position in the original. */
  toSource(offset: number): number;
}

export interface ProtectOptions {
  /** The text is a reply still being written: also escape a tail that may become a glyph. */
  streaming?: boolean;
}

const unchanged = (text: string): ProtectedMarkdown => ({ text, toSource: (offset) => offset });

/** Every glyph of a map in its composed and decomposed forms, for a cheap `includes` before the scan. */
const forms = new WeakMap<readonly ExpressionEntry[], string[]>();
function glyphForms(entries: readonly ExpressionEntry[]): string[] {
  let cached = forms.get(entries);
  if (cached === undefined) {
    cached = [...new Set(entries.flatMap(({ glyph }) => [glyph, glyph.normalize('NFC'), glyph.normalize('NFD')]))];
    forms.set(entries, cached);
  }
  return cached;
}

/** Whether some glyph of the map can be in `text`: when none is, the scan is skipped. A text that
 *  mixes composed and decomposed forms inside one glyph is not found (it would not match anyway
 *  unless it normalises, which is rare enough to leave as plain text). */
const mayHoldGlyph = (text: string, entries: readonly ExpressionEntry[]): boolean =>
  glyphForms(entries).some((form) => text.includes(form));

/** ASCII punctuation characters of a glyph: each gets one backslash from `protectGlyphs`. */
const escapeCount = (glyph: string): number => [...glyph].filter((char) => ASCII_PUNCTUATION.test(char)).length;

export function protectGlyphs(
  text: string, entries: readonly ExpressionEntry[], { streaming = false }: ProtectOptions = {},
): ProtectedMarkdown {
  const ranges: Array<[number, number]> = !mayHoldGlyph(text, entries) ? [] : findEmotions(text, entries).map(
    (match): [number, number] => [match.glyphStart, match.glyphEnd],
  );
  if (streaming) {
    const start = streamingTail(text, entries, ranges.at(-1)?.[1] ?? 0);
    if (start !== null) ranges.push([start, text.length]);
  }
  const inserted: number[] = [];
  let out = '';
  let cursor = 0;
  for (const [start, end] of ranges) {
    out += text.slice(cursor, start);
    for (const char of text.slice(start, end)) {
      if (ASCII_PUNCTUATION.test(char)) { inserted.push(out.length); out += '\\'; }
      out += char;
    }
    cursor = end;
  }
  if (inserted.length === 0) return unchanged(text);
  out += text.slice(cursor);
  return {
    text: out,
    toSource: (offset) => offset - inserted.filter((at) => at < offset).length,
  };
}

/**
 * Where a tail that is a strict prefix of some glyph starts (compared in NFD, like the scanner), or
 * null. It must be prose (not code or a link target), not start inside a word, and not overlap a
 * glyph already complete (`from` is where the last one ended).
 */
function streamingTail(text: string, entries: readonly ExpressionEntry[], from: number): number | null {
  const faces = [...glyphToName(entries).keys()].map((glyph) => glyph.normalize('NFD'));
  const longest = Math.max(0, ...faces.map((glyph) => glyph.length));
  let mask: string | undefined;
  for (let size = Math.min(longest - 1, text.length - from); size >= 1; size--) {
    const start = text.length - size;
    const tail = text.slice(start).normalize('NFD');
    if (!faces.some((glyph) => glyph.length > tail.length && glyph.startsWith(tail))) continue;
    mask ??= maskNonProse(text, { inlineCode: true, codeBlocks: true, partial: true });
    if (mask.slice(start) !== text.slice(start)) continue;
    if (ALPHA_DIGIT.test(text[start - 1] ?? '')) continue;
    return start;
  }
  return null;
}

interface HastNode {
  type: string;
  value?: string;
  tagName?: string;
  children?: HastNode[];
  properties?: Record<string, unknown>;
  position?: { start: { offset?: number }; end: { offset?: number } };
}

/** The class that marks a glyph's span; MarkdownMessage renders it with `aria-hidden`. */
export const MIND_EMOTION_CLASS = 'mind-emotion';

/** Whether a hast node is a glyph's span (the speech markers leave it whole). */
export const isGlyphNode = (node: HastNode): boolean => {
  const classes = node.properties?.className;
  return Array.isArray(classes) && classes.includes(MIND_EMOTION_CLASS);
};

/**
 * rehype plugin: every glyph in a text node (outside code) becomes an `aria-hidden` span. It runs
 * before the speech markers, which need the position of every text node they split: the pieces
 * around a glyph keep theirs, in the escaped markdown `protectGlyphs` handed to the parser (each
 * ASCII punctuation character of a glyph took one backslash there).
 */
export function glyphMarkers(entries: readonly ExpressionEntry[]) {
  return () => (root: HastNode) => {
    const walk = (node: HastNode) => {
      if (!node.children || node.tagName === 'pre' || node.tagName === 'code') return;
      node.children = node.children.flatMap((child): HastNode[] => {
        if (child.type !== 'text' || !child.value) { walk(child); return [child]; }
        if (!mayHoldGlyph(child.value, entries)) return [child];
        const matches = findEmotions(child.value, entries);
        if (matches.length === 0) return [child];
        const origin = child.position?.start.offset;
        const piece = (from: number, to: number, escapes: number): HastNode => ({
          type: 'text',
          value: child.value!.slice(from, to),
          ...(origin === undefined ? {} : {
            position: { start: { offset: origin + from + escapes }, end: { offset: origin + to + escapes } },
          }),
        });
        const parts: HastNode[] = [];
        let cursor = 0;
        let escapes = 0;
        for (const match of matches) {
          if (match.glyphStart > cursor) parts.push(piece(cursor, match.glyphStart, escapes));
          const glyph = child.value.slice(match.glyphStart, match.glyphEnd);
          parts.push({
            type: 'element', tagName: 'span',
            properties: { className: [MIND_EMOTION_CLASS], ariaHidden: 'true' },
            children: [{ type: 'text', value: glyph }],
          });
          cursor = match.glyphEnd;
          escapes += escapeCount(glyph);
        }
        if (cursor < child.value.length) parts.push(piece(cursor, child.value.length, escapes));
        return parts;
      });
    };
    walk(root);
  };
}
