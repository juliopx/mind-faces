import { describe, expect, it, vi } from 'vitest';
import {
  WEBGL2_LOSS_WINDOW_MS, createAvatarGpu, type AvatarBackend, type AvatarBackendKind, type AvatarGpuFactories,
} from '../src/avatar/avatarGpu.js';
import type { GpuLike } from '../src/avatar/gpuTypes.js';
import { acquireWebGpu, createWebGpuBackend } from '../src/avatar/webgpuBackend.js';

/*
 * The fallback chain (docs/design.md): WebGPU, then WebGL2, then no GPU. One backend per page; a
 * lost WebGPU device is recreated once and the second loss drops to WebGL2; a WebGL2 context lost twice
 * within a minute drops to none. Fake factories and fake adapters stand for the browser's.
 */

interface FakeBackend extends AvatarBackend {
  lose(): void;
  disposed: boolean;
}

function fakeBackend(kind: AvatarBackendKind): FakeBackend {
  let lost: (() => void) | null = null;
  const backend: FakeBackend = {
    kind,
    stats: { frames: 0, exposures: 0, cpuMs: 0, targetBytes: 0, canvasBytes: 0, meshBytes: 0, surfaces: 0 },
    disposed: false,
    createSurface: () => { throw new Error('not drawn in these tests'); },
    onLost: (listener) => { lost = listener; },
    dispose() { backend.disposed = true; },
    lose() { lost?.(); },
  };
  return backend;
}

/** Factories that hand out fake backends while `webgpuOk` / `webgl2Ok` say so, and count the calls. */
function fakeFactories(options: { webgpu?: boolean | 'throw'; webgl2?: boolean | 'throw' } = {}) {
  const made: FakeBackend[] = [];
  const calls = { webgpu: 0, webgl2: 0 };
  let clock = 0;
  const state = { webgpu: options.webgpu ?? true, webgl2: options.webgl2 ?? true };
  const factories: AvatarGpuFactories = {
    async webgpu() {
      calls.webgpu += 1;
      if (state.webgpu === 'throw') throw new Error('adapter blew up');
      if (!state.webgpu) return null;
      const backend = fakeBackend('webgpu');
      made.push(backend);
      return backend;
    },
    async webgl2() {
      calls.webgl2 += 1;
      if (state.webgl2 === 'throw') throw new Error('no context');
      if (!state.webgl2) return null;
      const backend = fakeBackend('webgl2');
      made.push(backend);
      return backend;
    },
    now: () => clock,
  };
  return { factories, made, calls, state, advance: (ms: number) => { clock += ms; } };
}

/** Let the chain's promises settle. */
const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

describe('choosing the backend', () => {
  it('takes WebGPU when it gives a device, and never touches WebGL2', async () => {
    const fake = fakeFactories();
    const gpu = createAvatarGpu(fake.factories);
    expect(gpu.backend).toBeUndefined();
    expect((await gpu.ready())?.kind).toBe('webgpu');
    expect(fake.calls).toEqual({ webgpu: 1, webgl2: 0 });
  });

  it('falls to WebGL2 when WebGPU has no device, or throws', async () => {
    for (const webgpu of [false, 'throw'] as const) {
      const fake = fakeFactories({ webgpu });
      expect((await createAvatarGpu(fake.factories).ready())?.kind).toBe('webgl2');
    }
  });

  it('falls to no GPU (null) when neither works', async () => {
    const fake = fakeFactories({ webgpu: false, webgl2: 'throw' });
    const gpu = createAvatarGpu(fake.factories);
    expect(await gpu.ready()).toBeNull();
    expect(gpu.backend).toBeNull();
  });

  it('honours the preference: webgl2 skips WebGPU, none takes no backend', async () => {
    const only = fakeFactories();
    expect((await createAvatarGpu(only.factories, 'webgl2').ready())?.kind).toBe('webgl2');
    expect(only.calls.webgpu).toBe(0);
    const none = fakeFactories();
    expect(await createAvatarGpu(none.factories, 'none').ready()).toBeNull();
    expect(none.calls).toEqual({ webgpu: 0, webgl2: 0 });
  });

  it('shares one backend however many faces ask', async () => {
    const fake = fakeFactories();
    const gpu = createAvatarGpu(fake.factories);
    const [a, b, c] = await Promise.all([gpu.ready(), gpu.ready(), gpu.ready()]);
    expect(a).toBe(b);
    expect(b).toBe(c);
    expect(fake.made).toHaveLength(1);
  });
});

describe('losing the device or the context', () => {
  it('recreates a lost WebGPU device once, then drops to WebGL2 on the second loss', async () => {
    const fake = fakeFactories();
    const gpu = createAvatarGpu(fake.factories);
    let changes = 0;
    gpu.subscribe(() => { changes += 1; });
    const first = (await gpu.ready()) as FakeBackend;
    first.lose();
    await settle();
    expect(first.disposed).toBe(true);
    const second = gpu.backend as FakeBackend;
    expect(second.kind).toBe('webgpu');
    expect(second).not.toBe(first);
    second.lose();
    await settle();
    expect(gpu.backend?.kind).toBe('webgl2');
    expect(gpu.losses).toEqual({ webgpu: 2, webgl2: 0 });
    expect(changes).toBe(2);
  });

  it('drops to WebGL2 at once when the first recreation finds no device', async () => {
    const fake = fakeFactories();
    const gpu = createAvatarGpu(fake.factories);
    const first = (await gpu.ready()) as FakeBackend;
    fake.state.webgpu = false;
    first.lose();
    await settle();
    expect(gpu.backend?.kind).toBe('webgl2');
  });

  it('recreates a lost WebGL2 context, unless it was lost twice within a minute', async () => {
    const fake = fakeFactories({ webgpu: false });
    const gpu = createAvatarGpu(fake.factories);
    const first = (await gpu.ready()) as FakeBackend;
    first.lose();
    await settle();
    const second = gpu.backend as FakeBackend;
    expect(second.kind).toBe('webgl2');
    fake.advance(WEBGL2_LOSS_WINDOW_MS - 1);
    second.lose();
    await settle();
    expect(gpu.backend).toBeNull();
  });

  it('keeps WebGL2 when its losses are more than a minute apart', async () => {
    const fake = fakeFactories({ webgpu: false });
    const gpu = createAvatarGpu(fake.factories);
    let backend = (await gpu.ready()) as FakeBackend;
    for (let i = 0; i < 4; i++) {
      backend.lose();
      await settle();
      backend = gpu.backend as FakeBackend;
      expect(backend.kind).toBe('webgl2');
      fake.advance(WEBGL2_LOSS_WINDOW_MS);
    }
    expect(gpu.losses.webgl2).toBe(4);
  });

  it('ignores a loss reported by a backend it no longer uses, and anything after dispose', async () => {
    const fake = fakeFactories();
    const gpu = createAvatarGpu(fake.factories);
    const first = (await gpu.ready()) as FakeBackend;
    first.lose();
    await settle();
    const second = gpu.backend;
    first.lose();
    await settle();
    expect(gpu.backend).toBe(second);
    gpu.dispose();
    expect((second as FakeBackend).disposed).toBe(true);
    (second as FakeBackend).lose();
    await settle();
    expect(gpu.backend).toBeNull();
    expect(gpu.losses.webgpu).toBe(1);
  });
});

describe('acquiring a WebGPU device', () => {
  const device = { lost: new Promise(() => {}) };
  const gpuWith = (adapter: unknown, requestDevice?: () => Promise<unknown>): GpuLike => ({
    requestAdapter: async () => (adapter === null ? null : { requestDevice: requestDevice ?? (async () => device) }),
    getPreferredCanvasFormat: () => 'bgra8unorm',
  }) as unknown as GpuLike;

  it('gives the device and the canvas format', async () => {
    expect(await acquireWebGpu(gpuWith({}))).toEqual({ device, format: 'bgra8unorm' });
  });

  it('gives null with no navigator.gpu, no adapter, or a device that fails', async () => {
    expect(await acquireWebGpu(undefined)).toBeNull();
    expect(await acquireWebGpu(gpuWith(null))).toBeNull();
    expect(await acquireWebGpu(gpuWith({}, async () => { throw new Error('device lost at birth'); }))).toBeNull();
    const throwing = { requestAdapter: () => { throw new Error('blocked'); }, getPreferredCanvasFormat: () => 'rgba8unorm' };
    expect(await acquireWebGpu(throwing as unknown as GpuLike)).toBeNull();
  });
});

describe('a WebGPU device whose pipelines fail', () => {
  it('warns once with the reason, frees the device and gives null, so the chain falls back to WebGL2', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let destroyed = 0;
    const device = {
      lost: new Promise(() => {}),
      createBindGroupLayout: () => { throw new Error('layout refused'); },
      destroy: () => { destroyed += 1; },
    };
    const gpu = {
      requestAdapter: async () => ({ requestDevice: async () => device }),
      getPreferredCanvasFormat: () => 'bgra8unorm',
    } as unknown as GpuLike;
    try {
      expect(await createWebGpuBackend(gpu)).toBeNull();
      expect(await createWebGpuBackend(gpu)).toBeNull();
      expect(destroyed).toBe(2);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]![0])).toMatch(/^mind-faces: WebGPU .*layout refused.*WebGL2/);
    } finally {
      warn.mockRestore();
    }
  });
});
