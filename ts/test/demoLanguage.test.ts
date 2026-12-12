import { describe, expect, it } from 'vitest';
import { AVATAR_SHAPE_TABLE } from '../src/avatar/shapes.js';
import { AVATAR_SHAPES } from '../src/core/index.js';
import { DEFAULT_LANGUAGE, LANGUAGES, MESSAGES, detectLanguage, isLanguage } from '../demo/i18n.js';

/*
 * The demo page speaks English and Spanish: it picks one from the browser's preferred languages
 * unless the visitor chose one with the header's switch, and every text it shows has both versions.
 */

describe('the page language', () => {
  it.each([
    ['es-ES', ['es-ES', 'en-US'], 'es'],
    ['en-US', ['en-US', 'es-ES'], 'en'],
    ['bare es', ['es'], 'es'],
    ['fr, then es', ['fr-FR', 'es-MX'], 'es'],
    ['fr, then en, then es', ['fr', 'en-GB', 'es'], 'en'],
    ['fr only', ['fr-FR', 'fr'], 'en'],
    ['nothing preferred', [], 'en'],
    ['a capitalised tag', ['ES-ar'], 'es'],
    ['a malformed tag before es', ['', '-', 'es-419'], 'es'],
  ] as const)('%s → %s', (_, preferred, expected) => {
    expect(detectLanguage(preferred, null)).toBe(expected);
  });

  it('keeps a stored choice over the browser', () => {
    expect(detectLanguage(['es-ES'], 'en')).toBe('en');
    expect(detectLanguage(['en-US'], 'es')).toBe('es');
    expect(detectLanguage(['fr'], 'es')).toBe('es');
  });

  it('ignores a stored value that is no language of the page', () => {
    expect(detectLanguage(['es-ES'], 'fr')).toBe('es');
    expect(detectLanguage(['fr'], 'ES')).toBe('en');
    expect(detectLanguage(['en'], '')).toBe('en');
  });

  it('defaults to English and knows exactly its two languages', () => {
    expect(DEFAULT_LANGUAGE).toBe('en');
    expect(LANGUAGES).toEqual(['en', 'es']);
    expect(isLanguage('es') && isLanguage('en')).toBe(true);
    expect(isLanguage('es-ES') || isLanguage('fr') || isLanguage(null)).toBe(false);
  });
});

/** Every leaf of a dictionary, by its dotted path: a string, an array's length or a function's arity. */
function shapeOf(value: unknown, path = ''): Map<string, string> {
  const out = new Map<string, string>();
  if (typeof value === 'string') out.set(path, 'string');
  else if (typeof value === 'function') out.set(path, `function/${value.length}`);
  else if (Array.isArray(value)) {
    out.set(path, `array/${value.length}`);
    value.forEach((item, index) => { for (const [key, kind] of shapeOf(item, `${path}[${index}]`)) out.set(key, kind); });
  } else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      for (const [leaf, kind] of shapeOf(item, path ? `${path}.${key}` : key)) out.set(leaf, kind);
    }
  } else out.set(path, `unexpected ${typeof value}`);
  return out;
}

/** Every text of a dictionary, functions called with sample arguments. */
function textsOf(value: unknown, path = ''): [string, string][] {
  if (typeof value === 'string') return [[path, value]];
  if (typeof value === 'function') return [[path, String((value as (...args: number[]) => unknown)(1, 2, 3))]];
  if (Array.isArray(value)) return value.flatMap((item, index) => textsOf(item, `${path}[${index}]`));
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([key, item]) => textsOf(item, path ? `${path}.${key}` : key));
  return [];
}

describe('the dictionary', () => {
  it('has every key, list and parameter in both languages', () => {
    const english = shapeOf(MESSAGES.en), spanish = shapeOf(MESSAGES.es);
    expect([...spanish.keys()].sort()).toEqual([...english.keys()].sort());
    for (const [key, kind] of english) expect(`${key}: ${spanish.get(key)}`).toBe(`${key}: ${kind}`);
  });

  it('has no empty text', () => {
    for (const language of LANGUAGES) {
      for (const [key, text] of textsOf(MESSAGES[language])) expect(`${language} ${key}: ${text.trim() === '' ? '(empty)' : 'ok'}`).toBe(`${language} ${key}: ok`);
    }
  });

  it('names every shape; the Spanish names are the library\'s labels', () => {
    for (const shape of AVATAR_SHAPES) {
      expect(MESSAGES.en.shapeNames[shape]).toBeTruthy();
      expect(MESSAGES.es.shapeNames[shape]).toBe(AVATAR_SHAPE_TABLE[shape].label);
    }
  });

  it('keeps the page\'s code-like spans balanced, so every `code` span closes', () => {
    for (const language of LANGUAGES) {
      for (const [key, text] of textsOf(MESSAGES[language])) {
        expect(`${language} ${key}: ${(text.match(/`/g)?.length ?? 0) % 2}`).toBe(`${language} ${key}: 0`);
      }
    }
  });
});
