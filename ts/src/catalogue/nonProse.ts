/**
 * The one masking helper that face and voice share: a same-length copy of
 * a message's markdown where the text that is not prose is blanked with spaces, so offsets into the
 * mask are offsets into the original. Pure: no fs, no DOM.
 *
 * The defaults are the speech rules that `apps/web/src/voice/speechTiming.ts` (`speechRanges`)
 * applied before this module existed, unchanged: fenced code (closed or still open), link and
 * image targets (the label stays) and bare http(s) URLs. They must stay what the audio path strips
 * (`speechText`, `SpeechFilter`), or the read-aloud highlight drifts from the voice. The face adds
 * inline code, which speech still reads aloud, the `~~~` fences and indented code blocks that
 * markdown renders as code but the voice still reads (`codeBlocks`), and, while a reply streams, the
 * constructs that are still open.
 */
export interface MaskOptions {
  /** Also blank `inline code` spans, matched by CommonMark backtick run length (the face). */
  inlineCode?: boolean;
  /**
   * Also blank `~~~` fences and indented code blocks (the face): markdown renders them as code, so a
   * glyph inside is not prose. Off for speech, whose audio path reads them aloud.
   */
  codeBlocks?: boolean;
  /**
   * The text is a streaming prefix: an unclosed backtick run (with `inlineCode`) is blanked to the
   * end of its paragraph, and a link still forming at the end of the text (`[label`, `[label]` or
   * `[label](target`) is blanked as if it closed, label kept, because the rest of the reply may
   * still close them.
   */
  partial?: boolean;
}

const FENCE = /```[\s\S]*?(?:```|$)/g;
/** A `~~~` fence opens and closes at the start of a line (up to 3 spaces in), unlike the looser ``` rule. */
const TILDE_FENCE = /^ {0,3}~~~[\s\S]*?(?:^ {0,3}~~~|(?![\s\S]))/gm;
const INDENTED_LINE = /^(?: {4}|\t)/;
const LIST_ITEM = /^ {0,3}(?:[-*+]|\d{1,9}[.)])[ \t]/;
const LINK = /!?\[([^\]]*)\]\([^)]*\)/g;
const OPEN_LINK = /!?\[([^\]]*)(?:\](?:\([^)]*)?)?$/;
const BARE_URL = /https?:\/\/\S+/g;
const BLANK_LINE = /\n[ \t]*\n/g;

const blank = (match: string): string => ' '.repeat(match.length);

/** Blank a link but keep its label at the same offsets. */
const keepLabel = (match: string, label: string): string => {
  const start = match.indexOf(label);
  return ' '.repeat(start) + label + ' '.repeat(match.length - start - label.length);
};

export function maskNonProse(text: string, options: MaskOptions = {}): string {
  let mask = text.replace(FENCE, blank);
  if (options.codeBlocks) mask = blankIndentedCode(mask.replace(TILDE_FENCE, blank));
  if (options.inlineCode) mask = blankInlineCode(mask, options.partial === true);
  mask = mask.replace(LINK, keepLabel);
  if (options.partial) mask = mask.replace(OPEN_LINK, keepLabel);
  return mask.replace(BARE_URL, blank);
}

/**
 * Indented code blocks (CommonMark): lines indented 4 spaces or a tab, starting after a blank line or
 * at the start of the text and running on through further indented lines and the blank lines
 * between. An indented line that continues a paragraph is no code, and neither is one inside a list
 * item (its continuation paragraphs are indented too): a list lasts until a paragraph that starts at
 * the margin. Each code character becomes a space; the line breaks stay, so the offsets and the
 * paragraph structure are those of the original.
 */
function blankIndentedCode(text: string): string {
  const lines = text.split('\n');
  let previousBlank = true;
  let inList = false;
  let inCode = false;
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at]!;
    if (line.trim() === '') { previousBlank = true; continue; }
    const indented = INDENTED_LINE.test(line);
    if (indented && !inList && (previousBlank || inCode)) {
      inCode = true;
      lines[at] = ' '.repeat(line.length);
    } else {
      inCode = false;
      if (LIST_ITEM.test(line)) inList = true;
      else if (previousBlank && !indented) inList = false;
    }
    previousBlank = false;
  }
  return lines.join('\n');
}

/**
 * CommonMark code spans: a run of n backticks opens a span that the next run of exactly n closes,
 * within one paragraph. An opener with no closer is literal text, except in a streaming prefix
 * whose paragraph is still open, where the closer may not have arrived yet.
 */
function blankInlineCode(text: string, partial: boolean): string {
  const ranges: Array<[number, number]> = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] !== '`') {
      i++;
      continue;
    }
    const open = runEnd(text, i);
    BLANK_LINE.lastIndex = open;
    const paragraphEnd = BLANK_LINE.exec(text)?.index;
    const close = closingRun(text, open, open - i, paragraphEnd ?? text.length);
    if (close !== undefined) {
      ranges.push([i, close]);
      i = close;
    } else if (partial && paragraphEnd === undefined) {
      ranges.push([i, text.length]);
      break;
    } else {
      i = open;
    }
  }
  let out = '';
  let cursor = 0;
  for (const [start, end] of ranges) {
    out += text.slice(cursor, start) + ' '.repeat(end - start);
    cursor = end;
  }
  return out + text.slice(cursor);
}

function runEnd(text: string, from: number): number {
  let end = from;
  while (text[end] === '`') end++;
  return end;
}

/** The end of the first backtick run of exactly `length` in [from, limit), if any. */
function closingRun(text: string, from: number, length: number, limit: number): number | undefined {
  let k = from;
  while (k < limit) {
    if (text[k] !== '`') {
      k++;
      continue;
    }
    const end = runEnd(text, k);
    if (end - k === length && end <= limit) return end;
    k = end;
  }
  return undefined;
}
