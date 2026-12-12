import type { BodyFrame } from './avatarShading.js';
import { browserGpuFactories } from './browserGpu.js';
import type { LoadedAvatarMesh } from './meshLoader.js';

/*
 * One GPU backend per page (docs/design.md), shared
 * by every face on it: one WebGPU device, or one WebGL2 context on an OffscreenCanvas that hands each
 * face its frame. iOS caps the live WebGL contexts and the entity list shows many faces, so no face
 * ever owns a context.
 *
 * The chain:
 * 1. WebGPU, when `navigator.gpu` gives an adapter and a device. A lost device is recreated once; a
 *    second loss drops to WebGL2.
 * 2. WebGL2, when WebGPU is missing or fails. A lost context is recreated, unless it was lost twice
 *    within a minute.
 * 3. No GPU (null): every face, the cube's too, draws its shape's silhouette (avatarView.ts).
 *
 * The choosing is `createAvatarGpu` over two factories, so the tests drive it with fake adapters;
 * `avatarGpu()` is the page's, over the real ones.
 */

export type AvatarBackendKind = 'webgpu' | 'webgl2';

/** What a backend counts, for the demo's performance overlay. */
export interface AvatarGpuStats {
  /** Frames rendered, exposures drawn, and the main thread's time spent encoding them (ms). */
  frames: number;
  exposures: number;
  cpuMs: number;
  /** Bytes of the render targets and of the uploaded meshes, now. */
  targetBytes: number;
  /** Bytes of the faces' own canvases (4 a pixel each: what each face displays; a browser may keep
   *  a second buffer per canvas on top). */
  canvasBytes: number;
  meshBytes: number;
  surfaces: number;
}

/** A face's canvas, fed by the page's backend. */
export interface AvatarSurface {
  readonly canvas: HTMLCanvasElement;
  /** Draw the body; false when nothing could be drawn (the canvas keeps its last frame). */
  render(frame: BodyFrame, mesh: LoadedAvatarMesh): boolean;
  dispose(): void;
}

export interface AvatarBackend {
  readonly kind: AvatarBackendKind;
  readonly stats: AvatarGpuStats;
  createSurface(doc: Document): AvatarSurface;
  /** Called once when the device or the context is lost (never after `dispose`). */
  onLost(listener: () => void): void;
  dispose(): void;
}

export interface AvatarGpuFactories {
  /** A WebGPU backend, or null when there is no adapter or device (it must not throw). */
  webgpu(): Promise<AvatarBackend | null>;
  /** A WebGL2 backend once its programs are compiled, or null when there is no WebGL2. */
  webgl2(): Promise<AvatarBackend | null>;
  now(): number;
}

/** Which backends the page may use: the whole chain, WebGL2 only, or none (tests, the demo). */
export type AvatarGpuPreference = 'auto' | 'webgl2' | 'none';

export interface AvatarGpu {
  /** The backend now: undefined while it is being chosen, null when there is no GPU. */
  readonly backend: AvatarBackend | null | undefined;
  /** Resolves once the first choice is made. */
  ready(): Promise<AvatarBackend | null>;
  /** Called after every change of backend (a loss replaced it, or dropped a step of the chain). */
  subscribe(listener: () => void): () => void;
  /** How many times each kind was lost so far. */
  readonly losses: Readonly<Record<AvatarBackendKind, number>>;
  dispose(): void;
}

/** A lost WebGL2 context is recreated, unless it is the second loss within this many ms. */
export const WEBGL2_LOSS_WINDOW_MS = 60_000;

export function createAvatarGpu(factories: AvatarGpuFactories, preference: AvatarGpuPreference = 'auto'): AvatarGpu {
  let backend: AvatarBackend | null | undefined;
  let disposed = false;
  const listeners = new Set<() => void>();
  const losses: Record<AvatarBackendKind, number> = { webgpu: 0, webgl2: 0 };
  const webgl2LostAt: number[] = [];

  const webgl2 = async (): Promise<AvatarBackend | null> => {
    try { return await factories.webgl2(); } catch { return null; }
  };
  const webgpu = async (): Promise<AvatarBackend | null> => {
    try { return await factories.webgpu(); } catch { return null; }
  };

  const set = (next: AvatarBackend | null) => {
    if (disposed) { next?.dispose(); return; }
    backend = next;
    next?.onLost(() => { if (backend === next && !disposed) void lost(next); });
  };
  const notify = () => { for (const listener of [...listeners]) listener(); };

  async function lost(was: AvatarBackend): Promise<void> {
    losses[was.kind] += 1;
    backend = undefined;
    was.dispose();
    if (was.kind === 'webgpu') {
      // Once: a new device. Twice: down to WebGL2.
      set(losses.webgpu === 1 ? (await webgpu()) ?? (await webgl2()) : await webgl2());
    } else {
      const now = factories.now();
      webgl2LostAt.push(now);
      const recent = webgl2LostAt.filter((at) => now - at < WEBGL2_LOSS_WINDOW_MS);
      set(recent.length >= 2 ? null : await webgl2());
    }
    notify();
  }

  const first = (async () => {
    if (preference === 'none') set(null);
    else if (preference === 'webgl2') set(await webgl2());
    else set((await webgpu()) ?? (await webgl2()));
    return backend ?? null;
  })();

  return {
    get backend() { return backend; },
    ready: () => first.then(() => backend ?? null),
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    get losses() { return { ...losses }; },
    dispose() {
      disposed = true;
      backend?.dispose();
      backend = null;
      listeners.clear();
    },
  };
}

// ── The page's ─────────────────────────────────────────────────────────────────────────────────

let inner: AvatarGpu | null = null;
let preferred: AvatarGpuPreference = 'auto';
/** The views of the page: told when its GPU changes, also when a new preference replaces it. */
const pageListeners = new Set<() => void>();
const notifyPage = () => { for (const listener of [...pageListeners]) listener(); };

function current(): AvatarGpu {
  if (!inner) {
    const made = createAvatarGpu(browserGpuFactories(), preferred);
    inner = made;
    made.subscribe(notifyPage);
    // A chain chosen after views subscribed (a new preference) reaches them too.
    void made.ready().then(() => { if (inner === made) notifyPage(); });
  }
  return inner;
}

/** The page's GPU as its views see it: one object for the page's life, whatever chain is behind it. */
const page: AvatarGpu = {
  get backend() { return current().backend; },
  ready: () => current().ready(),
  subscribe(listener) {
    pageListeners.add(listener);
    return () => { pageListeners.delete(listener); };
  },
  get losses() { return current().losses; },
  dispose() { inner?.dispose(); inner = null; },
};

/** Restrict the page's chain (the demo's `?gpu=webgl2`, a bench). The live faces move to the new
 *  chain: they show their silhouette while it is chosen, then draw on it. */
export function setAvatarGpuPreference(preference: AvatarGpuPreference): void {
  if (preference === preferred) return;
  preferred = preference;
  const was = inner;
  inner = null;
  was?.dispose();
  if (pageListeners.size > 0) {
    current();
    notifyPage();
  }
}

/** The page's GPU, chosen on first use. */
export function avatarGpu(): AvatarGpu {
  return page;
}

/** Tests: forget the page's GPU. */
export function resetAvatarGpu(): void {
  inner?.dispose();
  inner = null;
  preferred = 'auto';
}
