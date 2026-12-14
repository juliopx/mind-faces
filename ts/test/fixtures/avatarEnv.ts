import type { AvatarAccessories } from '../../src/core/avatarAccessories.js';
import { AVATAR_ACCESSORY_IMPORTERS, createAccessoryMeshLoader, type AccessoryMeshLoader } from '../../src/avatar/accessoryMeshes.js';
import type { BodyAccessoryId } from '../../src/avatar/accessoryWear.js';
import { createAvatarGpu, type AvatarBackend, type AvatarGpu, type AvatarSurface } from '../../src/avatar/avatarGpu.js';
import type { BodyFrame } from '../../src/avatar/avatarShading.js';
import { AvatarView, type AvatarViewEnv } from '../../src/avatar/avatarView.js';
import { createAvatarMeshLoader, type LoadedAvatarMesh } from '../../src/avatar/meshes.js';
import { MESH as BOLA } from '../../src/avatar/meshes/bola.js';
import { MESH as CUBO } from '../../src/avatar/meshes/cubo.js';
import { MESH as NUBE } from '../../src/avatar/meshes/nube.js';
import { TOPOLOGY } from '../../src/avatar/meshes/topology.js';
import { AVATAR_SHAPES, type AvatarShapeId } from '../../src/core/avatarShapes.js';
import type { FaceSize } from '../../src/core/motionConstants.js';
import { DEFAULT_PALETTE, type AvatarPalette } from '../../src/core/palette.js';
import { seededRandom } from '../../src/core/random.js';
import type { CubeState } from '../../src/cube/cubePalette.js';

/*
 * An AvatarView on a fake page (jsdom): a backend that counts the frames it was handed instead of
 * drawing them, the meshes of three shapes (bola, nube, cubo) from the bake, and a fixed box size.
 */

export interface Counting {
  backend: AvatarBackend;
  frames: BodyFrame[];
  lose(): void;
}

export function countingBackend(kind: 'webgpu' | 'webgl2' = 'webgl2'): Counting {
  const frames: BodyFrame[] = [];
  let lost: (() => void) | null = null;
  const backend: AvatarBackend = {
    kind,
    stats: { frames: 0, exposures: 0, cpuMs: 0, targetBytes: 0, canvasBytes: 0, meshBytes: 0, surfaces: 0 },
    createSurface(doc): AvatarSurface {
      const canvas = doc.createElement('canvas');
      canvas.className = 'avatar-canvas';
      return { canvas, render: (frame: BodyFrame, _mesh: LoadedAvatarMesh) => { frames.push(frame); return true; }, dispose: () => canvas.remove() };
    },
    onLost: (listener) => { lost = listener; },
    dispose: () => {},
  };
  return { backend, frames, lose: () => lost?.() };
}

const MESHES = { bola: BOLA, nube: NUBE, cubo: CUBO } as const;

export function meshLoader() {
  const fetched: AvatarShapeId[] = [];
  const importers = Object.fromEntries(AVATAR_SHAPES.map((id) => [id, async () => {
    fetched.push(id);
    const mesh = (MESHES as Partial<Record<AvatarShapeId, typeof BOLA>>)[id];
    if (!mesh) throw new Error(`no fixture for ${id}`);
    return { MESH: mesh };
  }])) as unknown as Parameters<typeof createAvatarMeshLoader>[0];
  return { loader: createAvatarMeshLoader(importers, async () => ({ TOPOLOGY })), fetched };
}

/** The body accessories' loader over the baked modules, recording what it fetched; `only` limits it. */
export function accessoryLoader(only?: readonly BodyAccessoryId[]) {
  const fetched: BodyAccessoryId[] = [];
  const importers = Object.fromEntries(Object.entries(AVATAR_ACCESSORY_IMPORTERS)
    .filter(([id]) => !only || only.includes(id as BodyAccessoryId))
    .map(([id, load]) => [id, () => { fetched.push(id as BodyAccessoryId); return load(); }]));
  return { loader: createAccessoryMeshLoader(importers), fetched };
}

/** The page's visibility, as a test turns it: `set(true)` hides the page and tells the listeners. */
export function pageVisibility() {
  let hidden = false;
  const listeners = new Set<() => void>();
  return {
    hidden: () => hidden,
    observeVisibility(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    set(next: boolean) {
      hidden = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

/** Let the GPU choice and a mesh fetch land. */
export const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };

export interface SetupOptions {
  shape?: AvatarShapeId;
  /** The page's GPU: a counting one by default, `null` for none. */
  backend?: Counting | null;
  reduced?: boolean;
  forced?: boolean;
  palette?: AvatarPalette;
  state?: CubeState;
  glyph?: string;
  size?: FaceSize;
  seed?: number;
  /** The box's side, CSS px (120 by default; the canvas is twice that, at a pixel ratio of 2). */
  box?: number;
  /** The motion blur's shutter (ms); the library's by default. */
  shutterMs?: number;
  accessories?: AvatarAccessories;
  /** The body accessories' loader: every accessory by default, null for none. */
  accessoryLoader?: AccessoryMeshLoader | null;
}

export function setup(options: SetupOptions = {}) {
  const counting = options.backend === undefined ? countingBackend() : options.backend;
  const gpu: AvatarGpu = createAvatarGpu({
    webgpu: async () => null, webgl2: async () => counting?.backend ?? null, now: () => 0,
  }, counting ? 'webgl2' : 'none');
  const meshes = meshLoader();
  const dress = accessoryLoader();
  const page = pageVisibility();
  const env: Partial<AvatarViewEnv> = {
    gpu, meshes: meshes.loader, accessories: options.accessoryLoader === undefined ? dress.loader : options.accessoryLoader, hidden: page.hidden, observeVisibility: page.observeVisibility,
    reducedMotion: () => options.reduced ?? false,
    forcedColors: () => options.forced ?? false,
    pixelRatio: () => 2,
    maxExposures: 16,
    measure: () => ({ width: options.box ?? 120, height: options.box ?? 120 }),
    observeResize: () => () => {},
  };
  const root = document.createElement('span');
  root.className = 'face face-lg';
  document.body.append(root);
  const view = new AvatarView(root, {
    shape: options.shape ?? 'bola', state: options.state ?? 'idle', glyph: options.glyph ?? '•ᴗ•', size: options.size ?? 'lg',
    palette: options.palette ?? DEFAULT_PALETTE, random: seededRandom(options.seed ?? 4), env,
    shutterMs: options.shutterMs, accessories: options.accessories,
  });
  return { view, root, frames: counting?.frames ?? [], counting, meshes, dress, gpu, page };
}
