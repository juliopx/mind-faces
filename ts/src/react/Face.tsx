import { useLayoutEffect, useRef, useState } from 'react';
import { buildAvatarRest, paintAvatarRest } from '../avatar/avatarRest.js';
import type { AvatarView } from '../avatar/avatarView.js';
import { faceParts, type ExpressionEntry } from '../catalogue/index.js';
import {
  DEFAULT_AVATAR_SHAPE, DEFAULT_PALETTE, hexToRgb, resolveGlyph, type AvatarAccessories, type AvatarPalette,
  type AvatarShapeId, type FaceSize,
} from '../core/index.js';
import { DomWriter, faceLoop, type CubeState, type RigHandle, type RigOptions } from '../cube/index.js';

export type { FaceSize };
export type { CubeState };

type AvatarViewModule = typeof import('../avatar/avatarView.js');

/** The renderer (AvatarView, with the GPU backends, the shapes and the meshes), loaded the first time a
 *  face mounts: the react entry's own chunk holds none of it. */
let avatarModule: AvatarViewModule | null = null;
let avatarLoading: Promise<AvatarViewModule> | null = null;

/** Load the renderer now (an app can call this early, before its first face mounts): once it is here, a
 *  new face is built in its first frame. Until then a new face shows its shape at rest (`paintWaiting`)
 *  for the moment the module takes; a load that fails is tried again by the next face that mounts. */
export function preloadAvatarView(): Promise<AvatarViewModule> {
  avatarLoading ??= import('../avatar/avatarView.js').then(
    (module) => { avatarModule = module; return module; },
    (error: unknown) => { avatarLoading = null; throw error; },
  );
  return avatarLoading;
}

/** The one shape whose face layout is the plane's own (scale 1, no drop): its face needs no shape data at
 *  rest (face.test.tsx holds the waiting picture to the renderer's first paint). */
const CUBE_SHAPE: AvatarShapeId = 'cubo';

/** What a face shows while its renderer loads, or if it cannot load: its shape's rest outline in the
 *  state's colour, the markup and paint AvatarView starts from (avatarRest.ts). The cube's face layout is
 *  the plane's own (scale 1, no drop), so the cube also shows its face, exactly as AvatarView will paint
 *  it; any other shape's layout comes with the renderer, so its face waits for it. */
function paintWaiting(
  root: HTMLElement, shape: AvatarShapeId,
  { state, glyph, size, palette, accessories }: {
    state: CubeState; glyph: string; size: FaceSize; palette: AvatarPalette; accessories: AvatarAccessories | undefined;
  },
): void {
  const writer = new DomWriter();
  const nodes = buildAvatarRest(root, shape, size, writer);
  paintAvatarRest(root, nodes, writer, { state, glyph, colour: hexToRgb(palette[state].body), accessories, shape });
  if (shape !== CUBE_SHAPE) writer.put(nodes.plane.element, 'style:visibility', 'hidden');
}

export interface FaceProps {
  /** The MindEmotion to show (`calma`, `noqueado`…), resolved through `entries`. */
  emotion: string;
  /** The entity's map; the default map until then. */
  entries?: readonly ExpressionEntry[];
  /** md: the header (20px); lg: the loader, the entity list and the sign-in screens (32px); xl:
   *  the call face. */
  size?: FaceSize;
  /** A face that follows Mind right now: MindFace's motion runs on it (faceLoop.ts). A still face
   *  (the loader, the entity list) is the cube at rest. */
  live?: boolean;
  /** Knocked out: the face holds still (MF's knocked mode). */
  knocked?: boolean;
  /** The cube's colour: the page's state, sleeping or error. By
   *  default error while knocked, else idle. */
  cubeState?: CubeState;
  /** The loader: the body tumbles slowly and steadily (one turn every 5 s) instead of resting, through
   *  the shared loop; its still silhouette under reduced motion. Only a live face moves. */
  spin?: boolean;
  /** The loader: the eyes and the head follow the pointer (mouse, pen or finger) while it moves,
   *  back to the ambient look-around ~2.5 s after it stops. Passive window listeners, only while
   *  the face is live; the target goes straight to the face's motion, so no move re-renders. */
  follow?: boolean;
  /** The entity's avatar shape (docs/design.md): its body drawn by the GPU (`AvatarView`), its flat
   *  silhouette with no GPU, under reduced motion and in forced colours. Mind's cube by default. */
  shape?: AvatarShapeId;
  /** The entity's state colours (`derivePalette`): the body's colour per state. Mind's by default
   *  (`DEFAULT_PALETTE`, the cube's pastels). */
  palette?: AvatarPalette;
  /** The motion blur's shutter, ms: how long each frame of a turn or the spin is exposed. The library's
   *  (1/20 s, `SHUTTER_MS` of `mind-faces/avatar`) by default; 0 turns the blur off. */
  shutterMs?: number;
  /** What the avatar wears (`AvatarAccessories`, read with `parseAvatarAccessories`): the face layer
   *  draws its glasses (`eyes`) and moustache (`face`). Compared by value: a new object with the same
   *  accessories changes nothing. Nothing by default. */
  accessories?: AvatarAccessories;
  className?: string;
}

/**
 * MindFace's face: the MindEmotion drawn
 * as soft SVG on an avatar's body in the state's colour, Mind's cube unless `shape` says otherwise. The
 * renderer (avatar/avatarView.ts) owns everything inside this box; React only places the box and tells
 * the renderer where to go. Decorative: whatever it says is also said in text nearby. A live face
 * registers with the shared loop while it is mounted; the loop moves it only while it is rendered.
 */
export function Face(
  {
    emotion, entries, size = 'md', live = false, knocked = false, cubeState, spin = false,
    follow = false, shape = DEFAULT_AVATAR_SHAPE, palette = DEFAULT_PALETTE, shutterMs, accessories, className,
  }: FaceProps,
) {
  const glyph = resolveGlyph(emotion, entries);
  const layout = faceParts(glyph.normalize('NFC')) ? 'parts' : 'plain';
  const state: CubeState = cubeState ?? (knocked ? 'error' : 'idle');
  const face = useRef<HTMLSpanElement>(null);
  const view = useRef<AvatarView | null>(null);
  // Bumped when the view arrives after the first paint (the renderer's module loading): the effects
  // that need the view run again.
  const [built, setBuilt] = useState(0);
  const rig = useRef<RigHandle | null>(null);
  const options = useRef<RigOptions>({ size, layout, knocked });
  // What a view built later (a new shape) starts from: the props of this render.
  const latest = useRef({ state, glyph, size, palette, spin, shutterMs, accessories });
  latest.current = { state, glyph, size, palette, spin, shutterMs, accessories };
  // The accessories by value, so an inline object does not repaint every render.
  const dress = accessories ? JSON.stringify(accessories) : '';

  // The renderer is built once per mount (and per shape), at the target, before the first paint, as
  // soon as its module is here.
  useLayoutEffect(() => {
    let made: AvatarView | null = null;
    let cancelled = false;
    const build = (module: AvatarViewModule) => {
      const { state: s, glyph: g, size: z, palette: p, spin: turning, shutterMs: shutter, accessories: worn } = latest.current;
      made = new module.AvatarView(face.current!, {
        shape, state: s, glyph: g, size: z, palette: p, shutterMs: shutter, accessories: worn,
      });
      view.current = made;
      made.setSpin(turning);
    };
    if (avatarModule) build(avatarModule);
    else {
      void preloadAvatarView().then((module) => {
        if (cancelled) return;
        build(module);
        setBuilt((n) => n + 1);
      }, () => {});
    }
    return () => { cancelled = true; view.current = null; made?.dispose(); };
  }, [shape]);

  // Until then (or for good, if it cannot load) the box shows the shape at rest, following the props.
  useLayoutEffect(() => {
    if (!view.current) paintWaiting(face.current!, shape, { state, glyph, size, palette, accessories: latest.current.accessories });
  }, [shape, state, glyph, size, palette, dress]);

  useLayoutEffect(() => { view.current?.setTarget(state, glyph); }, [state, glyph]);
  useLayoutEffect(() => { view.current?.setSpin(spin); }, [spin]);
  useLayoutEffect(() => { view.current?.setPalette(palette); }, [palette]);
  useLayoutEffect(() => { view.current?.setShutter(shutterMs); }, [shutterMs]);
  useLayoutEffect(() => { view.current?.setAccessories(latest.current.accessories); }, [dress]);

  // A new size or mode re-measures. Declared before the registration so a mount registers once
  // with these options.
  useLayoutEffect(() => {
    view.current?.setSize(size);
    options.current = { size, layout, knocked };
    rig.current?.update(options.current);
  }, [size, layout, knocked]);

  useLayoutEffect(() => {
    if (!live || !view.current) return;
    const handle = faceLoop().register(
      { face: face.current!, head: face.current!, renderer: view.current }, options.current,
    );
    rig.current = handle;
    return () => { rig.current = null; handle.unregister(); };
  }, [live, shape, built]);

  // Follow the pointer: its offset from the face's centre, over half the window, is the look target.
  useLayoutEffect(() => {
    if (!follow || !live) return;
    const onPointer = (event: PointerEvent) => {
      const box = face.current?.getBoundingClientRect();
      if (!box) return;
      const nx = (event.clientX - (box.left + box.width / 2)) / (window.innerWidth / 2);
      const ny = (event.clientY - (box.top + box.height / 2)) / (window.innerHeight / 2);
      rig.current?.lookAt(Math.max(-1, Math.min(1, nx)), Math.max(-1, Math.min(1, ny)));
    };
    const options: AddEventListenerOptions = { passive: true };
    window.addEventListener('pointermove', onPointer, options);
    window.addEventListener('pointerdown', onPointer, options);
    return () => {
      window.removeEventListener('pointermove', onPointer, options);
      window.removeEventListener('pointerdown', onPointer, options);
    };
  }, [follow, live]);

  return (
    <span
      ref={face}
      className={['face', `face-${size}`, className].filter(Boolean).join(' ')}
      data-emotion={emotion}
      data-live={live ? '' : undefined}
      data-follow={follow && live ? '' : undefined}
      aria-hidden="true"
    />
  );
}
