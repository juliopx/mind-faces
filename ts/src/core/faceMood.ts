import {
  DEFAULT_EXPRESSIONS, STATE_FACES, stateGlyph, type ExpressionEntry,
} from '../catalogue/index.js';
import type { FaceState } from './faceState.js';

/*
 * Which MindEmotion the face shows for the app's own state. The
 * glyph comes from the entity's map (the `expressions` frame; the default map until it
 * arrives). The state is said by the colour (`--current-color`) as in MF; the glyph only changes
 * where MF changed it.
 */

/** Below this energy an idle Mind is sleepy: the energy badge's low mark (`is-low`). */
export const TIRED_ENERGY = 20;

export interface StateInput {
  state: FaceState;
  energy: number | null;
  /** The model or the connection failed (`knockLatch.ts`). */
  knocked: boolean;
  /** Mind sleeps: a siesta or a consolidation. Absent = awake. */
  sleeping?: boolean;
  /** A turn is live (text running, or voice listening or speaking): sleeping yields to it. A
   *  siesta's own thinking is no live turn. Absent = not live. */
  live?: boolean;
  /** The emotion the reply's text or the spoken word put on show (`emotionStore`; voice over
   *  text already resolved), or null/absent when the state face shows. */
  shown?: string | null;
}

/**
 * The emotion to show, given the face on show (`current`), by the precedence knocked > shown >
 * sleeping (when idle) > state face:
 * - knocked shows noqueado;
 * - `shown` is the reply's emotion (text or voice), also while Mind sleeps: a live turn shows
 *   its emotions (design decision);
 * - sleeping shows sueño above idle and tired, but only while no turn is `live`: a
 *   consolidation can run for half an hour while the chat stays in use, and sueño never outranks it;
 * - idle shows calma, or somnolencia below 20% energy (MF's idle showed calma);
 * - thinking, listening and speaking keep the current face (MF never changed the glyph
 *   on THINKING or LISTENING).
 */
export function stateEmotion(
  { state, energy, knocked, sleeping = false, live = false, shown = null }: StateInput, current: string,
): string {
  if (knocked) return 'noqueado';
  if (shown !== null) return shown;
  if (sleeping && !live) return 'sueño';
  if (state === 'idle') return energy !== null && energy < TIRED_ENERGY ? 'somnolencia' : 'calma';
  return current;
}

const foldName = (name: string): string =>
  name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function lookup(name: string, entries: readonly ExpressionEntry[]): string | undefined {
  const key = foldName(name);
  let glyph: string | undefined;
  for (const entry of entries) if (foldName(entry.name) === key) glyph = entry.glyph;
  return glyph;
}

/**
 * The glyph of an emotion: the entity's map first (name compared without case or accents, the
 * last entry winning, as `glyphToName`), then the default map, then calma (the entity's own calma,
 * else the default •ᴗ•). Never empty.
 */
export function resolveGlyph(
  name: string, entries: readonly ExpressionEntry[] = DEFAULT_EXPRESSIONS,
): string {
  return lookup(name, entries) ?? lookup(name, DEFAULT_EXPRESSIONS)
    ?? (stateGlyph('calma', entries) || STATE_FACES.calma);
}
