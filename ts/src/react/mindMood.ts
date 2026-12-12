import { createContext } from 'react';

/**
 * What Mind's face reads besides the shown state: the chat's predictive energy, whether
 * Mind is knocked out, whether Mind sleeps and whether a turn is live. The app provides it once for the header's one face
 * (beside the entity's name, at every width).
 */
export interface MindMood {
  energy: number | null;
  /** Knocked out: the backend is down for the chat model, a live model
   *  failure, or the socket stayed closed. the app's `apps/web/src/face/knockLatch.ts`. */
  knocked: boolean;
  /** Mind sleeps: a siesta or a consolidation, the nightly deep included (chat-status
   *  `siestaActive || consolidating`, polled: the deep runs in another process and emits no event).
   */
  sleeping: boolean;
  /** A text turn is running. Sleeping never outranks a live turn (design decision). */
  turnLive: boolean;
}

export const MindMoodContext = createContext<MindMood>({ energy: null, knocked: false, sleeping: false, turnLive: false });
