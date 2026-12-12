/**
 * `mind-faces/catalogue`: the expression catalogue (the default table, the EXPRESSIONS.md parser, glyph
 * helpers, `faceParts`, the state faces and the emotion scanner). Pure: no DOM, no Node APIs, no
 * dependencies, so a server and a browser import the same module.
 */
export * from './expressions.js';
