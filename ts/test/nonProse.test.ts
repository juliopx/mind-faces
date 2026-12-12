import { describe, expect, it } from 'vitest';
import { maskNonProse } from '../src/catalogue/expressions.js';

/** The visible (unmasked) words of a masked text. */
const kept = (text: string, options?: Parameters<typeof maskNonProse>[1]) =>
  maskNonProse(text, options).split(/\s+/).filter(Boolean);

describe('maskNonProse: the speech rules (the default)', () => {
  it('keeps the length and offsets, blanking only with spaces', () => {
    const text = 'Hola **mundo**. [Visita aquí](https://example.com)\n```js\nsecret()\n```\nAdiós `x`.';
    const mask = maskNonProse(text);
    expect(mask).toHaveLength(text.length);
    for (let i = 0; i < text.length; i++) expect(mask[i] === text[i] || mask[i] === ' ').toBe(true);
  });

  it('blanks fenced code (closed or not), link and image targets and bare URLs, keeping labels', () => {
    expect(kept('a ```js\nsecret()\n``` b')).toEqual(['a', 'b']);
    expect(kept('a ```\nopen to the end')).toEqual(['a']);
    expect(kept('[Visita aquí](https://example.com) y ![alt](img.png)')).toEqual(['Visita', 'aquí', 'y', 'alt']);
    expect(kept('mira https://x.com/a?b=c y')).toEqual(['mira', 'y']);
  });

  it('does not mask ~~~ fences or indented code: the speech default is what the audio path reads', () => {
    expect(kept('a\n~~~\nsecret()\n~~~\nb')).toEqual(['a', '~~~', 'secret()', '~~~', 'b']);
    expect(kept('a\n\n    code here\n\nb')).toEqual(['a', 'code', 'here', 'b']);
  });

  it('leaves inline code to the reader: speech still reads it', () => {
    expect(kept('usa `npm test` hoy')).toEqual(['usa', '`npm', 'test`', 'hoy']);
  });
});

describe('maskNonProse: the face options', () => {
  it('blanks inline code spans by CommonMark run length', () => {
    expect(kept('usa `npm test` hoy', { inlineCode: true })).toEqual(['usa', 'hoy']);
    expect(kept('a `` x ` y `` b', { inlineCode: true })).toEqual(['a', 'b']);
    expect(kept('a ``x` b', { inlineCode: true })).toEqual(['a', '``x`', 'b']);
  });

  it('never lets an inline code span cross a blank line', () => {
    expect(kept('a `x\n\ny` b', { inlineCode: true })).toEqual(['a', '`x', 'y`', 'b']);
    expect(kept('a `x\ny` b', { inlineCode: true })).toEqual(['a', 'b']);
  });

  it('while streaming, blanks an unclosed backtick to the end of its paragraph', () => {
    expect(kept('a `x y', { inlineCode: true, partial: true })).toEqual(['a']);
    expect(kept('a `x y', { inlineCode: true })).toEqual(['a', '`x', 'y']);
    expect(kept('a `x\n\nb', { inlineCode: true, partial: true })).toEqual(['a', '`x', 'b']);
  });

  it('while streaming, blanks an unclosed link target to the end', () => {
    expect(kept('[ver](docs/a b', { partial: true })).toEqual(['ver']);
    expect(kept('[ver](docs/a b')).toEqual(['[ver](docs/a', 'b']);
  });

  it('while streaming, blanks a link still forming as if it closed, keeping its label', () => {
    expect(maskNonProse('mira [ver', { partial: true })).toBe('mira  ver');
    expect(maskNonProse('mira [ver]', { partial: true })).toBe('mira  ver ');
    expect(maskNonProse('mira ![ver](', { partial: true })).toBe('mira   ver  ');
    // Settled: a ']' not followed by '(' is no link, and the final text keeps the brackets.
    expect(maskNonProse('mira [ver] y', { partial: true })).toBe('mira [ver] y');
    expect(maskNonProse('mira [ver')).toBe('mira [ver');
  });
});

describe('maskNonProse: the face\'s code blocks (codeBlocks: ~~~ fences and indented code)', () => {
  const CODE_BLOCKS = { codeBlocks: true } as const;

  it('blanks ~~~ fences at the start of a line (closed or not), like ``` ones', () => {
    expect(kept('a\n~~~js\nsecret()\n~~~\nb', CODE_BLOCKS)).toEqual(['a', 'b']);
    expect(kept('a\n  ~~~\nsecret()\n  ~~~\nb', CODE_BLOCKS)).toEqual(['a', 'b']);
    expect(kept('a\n~~~\nopen to the end', CODE_BLOCKS)).toEqual(['a']);
    expect(kept('~~~\nsecret()\n~~~\nb', CODE_BLOCKS)).toEqual(['b']);
  });

  it('leaves ~~~ in the middle of a line alone: it is no fence', () => {
    expect(kept('a ~~~x~~~ b', CODE_BLOCKS)).toEqual(['a', '~~~x~~~', 'b']);
  });

  it('blanks an indented code block (4 spaces or a tab) after a blank line, blank lines inside included', () => {
    expect(kept('a\n\n    code here\n    more\n\n    still code\n\nb', CODE_BLOCKS)).toEqual(['a', 'b']);
    expect(kept('a\n\n\tcode\n\nb', CODE_BLOCKS)).toEqual(['a', 'b']);
    expect(kept('    code at the start\n\nb', CODE_BLOCKS)).toEqual(['b']);
  });

  it('keeps the line structure of an indented block: only spaces replace its characters', () => {
    const text = 'a\n\n    code\n\nb';
    expect(maskNonProse(text, CODE_BLOCKS)).toBe('a\n\n        \n\nb');
  });

  it('does not take an indented line for code when it continues a paragraph or a list item', () => {
    expect(kept('a\n    b', CODE_BLOCKS)).toEqual(['a', 'b']);
    expect(kept('- item\n\n    continued\n\nb', CODE_BLOCKS)).toEqual(['-', 'item', 'continued', 'b']);
    expect(kept('1. item\n\n    continued', CODE_BLOCKS)).toEqual(['1.', 'item', 'continued']);
  });

  it('ends a list at the next unindented paragraph: an indented block after it is code again', () => {
    expect(kept('- item\n\nplain\n\n    code\n\nb', CODE_BLOCKS)).toEqual(['-', 'item', 'plain', 'b']);
  });
});
