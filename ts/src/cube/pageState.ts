import { FACE_STATES, type FaceState } from '../core/faceState.js';

/** Who is told when the page's state changes. */
const listeners = new Set<() => void>();

/** Calls `listener` on every write of the shown state (every write: dedupe on the value). */
export function subscribeFaceState(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** The state the page shows right now (`html[data-state]`); `idle` when it has none. */
export function currentFaceState(): FaceState {
  const state = document.documentElement.dataset.state;
  return FACE_STATES.includes(state as FaceState) ? state as FaceState : 'idle';
}

/** The host calls this after it writes `html[data-state]`. */
export function notifyFaceState(): void {
  for (const listener of listeners) listener();
}
