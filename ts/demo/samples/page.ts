import { emotionStore, type FaceState } from 'mind-faces/core';
import { faceLoop, notifyFaceState } from 'mind-faces/cube';

// The state belongs to the page: write it on <html> and tell the library.
export function showState(state: FaceState): void {
  document.documentElement.dataset.state = state;
  notifyFaceState();
}

// An expression by its name; clear() brings back the state's face.
export function feel(name: string | null): void {
  if (name === null) emotionStore.clear();
  else emotionStore.show(name, 'voice');
}

// The mouth follows words: each is said letter by letter; null shuts it.
export function say(word: string | null): void {
  faceLoop().mouthWord(word);
}
