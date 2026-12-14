import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { SHUTTER_MS, setAvatarGpuPreference, type AvatarGpuPreference } from 'mind-faces/avatar';
import {
  AVATAR_SHAPES, DEFAULT_PICKS, HARMONY_SCHEMES, charDuration, derivePalette, emotionStore, harmonise,
  isAvatarShape, normaliseHex, rollNewEntityAvatar, stateEmotion,
  type AvatarAccessories, type AvatarAccessoryId, type AvatarPalette, type AvatarPicks, type AvatarShapeId, type FaceState, type HarmonyScheme, type PickedState,
  type Theme,
} from 'mind-faces/core';
import { faceLoop, notifyFaceState, type CubeState } from 'mind-faces/cube';
import type { FaceProps } from 'mind-faces/react';
import { MESSAGES, type Language } from './i18n.js';
import { applyTheme, systemTheme } from './theme.js';

/*
 * The page's Mind: one avatar (a shape and its colours), its state, its voice and the conversation it
 * plays on its own. It is the host the library asks for, and nothing more: it writes `html[data-state]`
 * and calls `notifyFaceState()`, puts emotions on show through `emotionStore` and picks the one to draw
 * with `stateEmotion`, as the app's LiveMindFace does, and moves the mouth through the shared loop
 * (`faceLoop()`), as the app's speech bridge does. Every face of the page draws this one Mind. It speaks
 * the page's language: its default phrase, and the words its head gestures at (`setLanguage`).
 *
 * `?gpu=webgl2` or `?gpu=none` narrows the fallback chain, `?shape=nube` picks the shape, `?perf` opens
 * the performance overlay and `?bench` starts its scripted minute (and turns the demo mode off).
 */

export const PARAMS = new URLSearchParams(window.location.search);

const isGpuPreference = (value: string | null): value is AvatarGpuPreference =>
  value === 'webgl2' || value === 'none' || value === 'auto';
const START_GPU: AvatarGpuPreference = ((value) => (isGpuPreference(value) ? value : 'auto'))(PARAMS.get('gpu'));
setAvatarGpuPreference(START_GPU);

const START_SHAPE: AvatarShapeId = ((value) => (isAvatarShape(value) ? value : 'cubo'))(PARAMS.get('shape'));

/**
 * The conversation the page plays on its own: asleep, it wakes and waits a while, listens, speaks,
 * fails, and falls asleep again. Each step and how long it lasts, in ms.
 */
const CONVERSATION: readonly (readonly [CubeState, number])[] = [
  ['sleeping', 5000], ['idle', 4000], ['listening', 3500], ['speaking', 7000], ['error', 3000],
];
/** The bench's scripted minute: idle, listening, thinking (the spin), speaking (talking), over and over. */
const BENCH_STEPS = ['idle', 'listening', 'thinking', 'speaking'] as const;

/** The pause after a word, and after a sentence. */
const WORD_GAP_MS = 60;
const SENTENCE_GAP_MS = 500;
const SENTENCE_END = /[.!?…]$/;

/** The word the voice is on (its index in the phrase), or null while it is silent: the mouth figure reads it. */
let spokenWord: number | null = null;
const spokenListeners = new Set<() => void>();
function setSpokenWord(next: number | null): void {
  spokenWord = next;
  for (const listener of spokenListeners) listener();
}
const subscribeSpoken = (listener: () => void): (() => void) => {
  spokenListeners.add(listener);
  return () => { spokenListeners.delete(listener); };
};
export const useSpokenWord = (): number | null => useSyncExternalStore(subscribeSpoken, () => spokenWord, () => spokenWord);

export const wordsOf = (text: string): string[] => text.split(/\s+/).filter(Boolean);
/** How long the mouth takes to say a word: the library's own letter durations. */
export const spokenMs = (word: string): number => [...word].reduce((sum, char) => sum + charDuration(char), 0);

/** The host owns the page's state: it writes it, then tells the library. */
function showState(state: FaceState): void {
  document.documentElement.dataset.state = state;
  notifyFaceState();
}

/**
 * A synthetic voice: each word goes to the mouth (`mouthWord`, which plays it letter by letter) and
 * to the head's gestures (`speechBoundary`), timed by the library's own letter durations. The library
 * has no level input: the mouth follows words. Returns what stops it and shuts the mouth.
 */
function startTalking(text: string): () => void {
  const words = wordsOf(text);
  if (words.length === 0) return () => {};
  let index = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const say = () => {
    const at = index % words.length;
    const word = words[at]!;
    faceLoop().mouthWord(word);
    faceLoop().speechBoundary(word, words.slice(0, at + 1).join(' '));
    setSpokenWord(at);
    index += 1;
    timer = setTimeout(say, spokenMs(word) + (SENTENCE_END.test(word) ? SENTENCE_GAP_MS : WORD_GAP_MS));
  };
  say();
  return () => { clearTimeout(timer); faceLoop().mouthWord(null); setSpokenWord(null); };
}

/** What a face of the page takes besides its size: this Mind's emotion, state and avatar. */
export type MindFaceProps = Pick<FaceProps, 'emotion' | 'knocked' | 'cubeState' | 'spin' | 'shape' | 'palette' | 'shutterMs' | 'accessories'>;

/** The slots the playground dresses: all four (a hat, glasses, a moustache, something at the neck). */
export type FaceSlot = 'head' | 'eyes' | 'face' | 'neck';

export interface Mind {
  readonly shape: AvatarShapeId;
  /** What the face wears: a hat, glasses, a moustache, a bow tie or a scarf, and whether they take the
   *  state's colour. */
  readonly accessories: AvatarAccessories;
  readonly picks: AvatarPicks;
  readonly palette: AvatarPalette;
  /** The scheme "harmonise" last applied, while the colours are still its proposal. */
  readonly scheme: HarmonyScheme | null;
  /** The one thing Mind is doing, as the picker shows it: the five states of a page, and asleep. */
  readonly picked: CubeState;
  /** What the page writes on `html[data-state]`: asleep is no state of its own, it is idle and sleeping. */
  readonly state: FaceState;
  readonly cubeState: CubeState;
  /** What the voice says: the phrase written in the form, or the language's default phrase. */
  readonly speech: string;
  /** The phrase written in the form, or null while the voice says the default one. */
  readonly typedSpeech: string | null;
  /** The demo mode: the page plays a whole exchange on its own until a control takes over. */
  readonly conversation: boolean;
  /** The emotion drawn, and the one put on show by hand (null: the state's own face). */
  readonly emotion: string;
  readonly shown: string | null;
  readonly theme: Theme;
  readonly gpu: AvatarGpuPreference;
  /** The motion blur's shutter (ms) every face of the page takes: the library's until the slider moves. */
  readonly shutterMs: number;
  readonly face: MindFaceProps;
  setShape(shape: AvatarShapeId): void;
  /** Puts an accessory on in a face slot, or takes the slot's off (null). */
  setAccessory(slot: FaceSlot, id: AvatarAccessoryId | null): void;
  /** Every accessory in the state's colour (deeper) instead of its own, or not. */
  setAccessoryTint(on: boolean): void;
  pickColour(state: PickedState, hex: string): void;
  harmoniseNext(): void;
  resetColours(): void;
  rollAvatar(): void;
  pick(state: CubeState): void;
  say(text: string): void;
  setConversation(on: boolean): void;
  pickEmotion(name: string | null): void;
  setTheme(theme: Theme): void;
  setGpu(preference: AvatarGpuPreference): void;
  setShutterMs(ms: number): void;
  /** A turn with the spin (into thinking), or a turn out of it (back to idle): what the blur is judged on. */
  turnAndSpin(): void;
  /** The bench's driver (perf.tsx). */
  drive(step: number): void;
}

export function useMind(language: Language): Mind {
  const [shape, setShape] = useState<AvatarShapeId>(START_SHAPE);
  const [accessories, setAccessories] = useState<AvatarAccessories>({});
  const [picks, setPicks] = useState<AvatarPicks>(DEFAULT_PICKS);
  const [scheme, setScheme] = useState<HarmonyScheme | null>(null);
  const [picked, setPicked] = useState<CubeState>('idle');
  // A host's three inputs, all read off the one pick: the state, the sleeping flag and the voice.
  const state: FaceState = picked === 'sleeping' ? 'idle' : picked;
  const sleeping = picked === 'sleeping';
  const talking = picked === 'speaking';
  const [typedSpeech, setTypedSpeech] = useState<string | null>(null);
  const speech = typedSpeech ?? MESSAGES[language].speech;
  const [conversation, setConversation] = useState(!PARAMS.has('bench'));
  const [theme, setTheme] = useState<Theme>(systemTheme);
  const [gpu, setGpuFlag] = useState<AvatarGpuPreference>(START_GPU);
  const [shutterMs, setShutterMs] = useState(SHUTTER_MS);
  const shown = useSyncExternalStore(emotionStore.subscribe, emotionStore.getSnapshot, emotionStore.getSnapshot);
  // As LiveMindFace: the state's own face is kept while thinking, listening or speaking.
  const [current, setCurrent] = useState('calma');
  const knocked = state === 'error';
  const live = state === 'listening' || state === 'speaking';
  const emotion = stateEmotion({ state, energy: null, knocked, sleeping, live, shown }, current);
  const asleep = !knocked && shown === null && sleeping && !live;
  if (!knocked && !asleep && shown === null && emotion !== current) setCurrent(emotion);
  const cubeState: CubeState = knocked ? 'error' : asleep ? 'sleeping' : state;
  const palette = useMemo(() => derivePalette(picks), [picks]);

  useEffect(() => { showState(state); }, [state]);
  useEffect(() => { faceLoop().setLanguage(language); }, [language]);
  useEffect(() => { applyTheme(palette[cubeState], theme); }, [palette, cubeState, theme]);
  useEffect(() => (talking ? startTalking(speech) : undefined), [talking, speech]);
  useEffect(() => {
    if (!conversation) return undefined;
    let step = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const play = () => {
      const [name, ms] = CONVERSATION[step % CONVERSATION.length]!;
      setPicked(name);
      step += 1;
      timer = setTimeout(play, ms);
    };
    play();
    return () => { clearTimeout(timer); };
  }, [conversation]);

  const pickColour = useCallback((picked: PickedState, hex: string) => {
    const colour = normaliseHex(hex);
    // A new idle colour keeps the scheme "harmonise" proposed; a colour picked for another state is its own.
    if (picked === 'idle' && scheme !== null) { setPicks(harmonise(colour, scheme)); return; }
    if (picked !== 'idle') setScheme(null);
    setPicks((before) => ({ ...before, [picked]: colour }));
  }, [scheme]);
  const harmoniseNext = useCallback(() => {
    const next = HARMONY_SCHEMES[(scheme === null ? 0 : HARMONY_SCHEMES.indexOf(scheme) + 1) % HARMONY_SCHEMES.length]!;
    setScheme(next);
    setPicks((before) => harmonise(before.idle, next));
  }, [scheme]);
  const resetColours = useCallback(() => { setScheme(null); setPicks(DEFAULT_PICKS); }, []);
  const rollAvatar = useCallback(() => {
    const rolled = rollNewEntityAvatar(Math.random, AVATAR_SHAPES);
    setShape(rolled.shape);
    setScheme(null);
    setPicks(rolled.picks);
  }, []);

  const setAccessory = useCallback((slot: FaceSlot, id: AvatarAccessoryId | null) => {
    setAccessories((before) => {
      const { [slot]: _off, ...rest } = before;
      return id === null ? rest : { ...rest, [slot]: { id } };
    });
  }, []);

  const setAccessoryTint = useCallback((on: boolean) => {
    setAccessories((before) => {
      const { tint: _tint, ...rest } = before;
      return on ? { ...rest, tint: true } : rest;
    });
  }, []);

  const pick = useCallback((next: CubeState) => { setConversation(false); setPicked(next); }, []);
  const say = useCallback((text: string) => {
    setConversation(false);
    setTypedSpeech(text.trim() === '' ? null : text);
    setPicked('speaking');
  }, []);
  // A voice emotion shows at once (a text one waits out a dwell); `clear` brings the state's face back.
  const pickEmotion = useCallback((name: string | null) => {
    if (name === null || emotionStore.getSnapshot() === name) emotionStore.clear(); else emotionStore.show(name, 'voice');
  }, []);
  const setGpu = useCallback((preference: AvatarGpuPreference) => {
    setAvatarGpuPreference(preference);
    setGpuFlag(preference);
  }, []);
  const turnAndSpin = useCallback(() => {
    setConversation(false);
    setPicked((now) => (now === 'thinking' ? 'idle' : 'thinking'));
  }, []);
  const drive = useCallback((step: number) => {
    setConversation(false);
    setPicked(BENCH_STEPS[step % BENCH_STEPS.length]!);
  }, []);

  const face = useMemo<MindFaceProps>(() => ({
    emotion, knocked, cubeState, spin: state === 'thinking', shape, palette, shutterMs, accessories,
  }), [emotion, knocked, cubeState, state, shape, palette, shutterMs, accessories]);

  return {
    shape, accessories, picks, palette, scheme, picked, state, cubeState, speech, typedSpeech, conversation, emotion, shown, theme, gpu,
    shutterMs, face, setShape, setAccessory, setAccessoryTint, pickColour, harmoniseNext, resetColours, rollAvatar, pick, say,
    setConversation, pickEmotion, setTheme, setGpu, setShutterMs, turnAndSpin, drive,
  };
}
