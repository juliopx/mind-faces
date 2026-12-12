/** The states a face shows. `error` is the knocked-out one. */
export type FaceState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'error';
export const FACE_STATES: readonly FaceState[] = ['idle', 'listening', 'thinking', 'speaking', 'error'];

/** How long a state is held before the next one shows: the canvas retint (`--dur-canvas`), so a short
 *  text blip never flashes the page green and back. */
export const STATE_DWELL_MS = 800;
