// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AvatarBackend } from '../src/avatar/avatarGpu.js';
import { stillExposures, targetBytes, type BodyFrame } from '../src/avatar/avatarShading.js';
import type { GpuDeviceLike } from '../src/avatar/gpuTypes.js';
import { bytesFromBase64, decodeAvatarTopology } from '../src/avatar/meshCodec.js';
import type { LoadedAvatarMesh } from '../src/avatar/meshes.js';
import { MESH as BOLA } from '../src/avatar/meshes/bola.js';
import { TOPOLOGY } from '../src/avatar/meshes/topology.js';
import { LiveSizes, TARGET_STEP_PX } from '../src/avatar/targetSize.js';
import { WebGl2Backend } from '../src/avatar/webgl2Backend.js';
import { WebGpuBackend } from '../src/avatar/webgpuBackend.js';

/*
 * One render target per backend, at the largest live face's size (docs/design.md):
 * a face that shrinks, or the largest face going away, gives the memory back, and no live face means
 * no target. Both backends run on fakes that only record what is allocated and freed.
 */

const mesh: LoadedAvatarMesh = {
  id: 'bola', extent: BOLA.extent, vertexCount: BOLA.vertices, vertices: bytesFromBase64(BOLA.data),
  indices: decodeAvatarTopology(TOPOLOGY), selfHiding: BOLA.selfHiding,
};
const I: [[number, number, number], [number, number, number], [number, number, number]] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const frameAt = (px: number): BodyFrame => ({ shape: 'bola', width: px, height: px, colour: [166, 152, 221], motion: 0, exposures: stillExposures(I, 1) });
const stepped = (px: number) => Math.ceil(px / TARGET_STEP_PX) * TARGET_STEP_PX;

/** A WebGPU device that hands out objects and counts the live textures' bytes. */
function fakeDevice() {
  const live = new Set<{ bytes: number }>();
  const pass = { setPipeline() {}, setBindGroup() {}, setVertexBuffer() {}, setIndexBuffer() {}, setViewport() {}, setScissorRect() {}, drawIndexed() {}, draw() {}, end() {} };
  const device = {
    lost: new Promise(() => {}),
    limits: { minUniformBufferOffsetAlignment: 256 },
    queue: { writeBuffer() {}, submit() {} },
    createShaderModule: () => ({}),
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createRenderPipelineAsync: async () => ({}),
    createBuffer: () => ({ destroy() {} }),
    createBindGroup: () => ({}),
    createTexture(descriptor: { size: [number, number]; format: string }) {
      const bytes = descriptor.size[0] * descriptor.size[1] * (descriptor.format === 'rgba16float' ? 8 : 2);
      const texture = { bytes, createView: () => ({}), destroy: () => { live.delete(texture); } };
      live.add(texture);
      return texture;
    },
    createCommandEncoder: () => ({ beginRenderPass: () => pass, finish: () => ({}) }),
    destroy() {},
  };
  return { device: device as unknown as GpuDeviceLike, textureBytes: () => [...live].reduce((sum, t) => sum + t.bytes, 0) };
}

/** A WebGL2 context: any method returns a fresh object, constants are numbers, nothing is lost. */
function fakeGl() {
  const live = new Map<object, number>();
  let bound: object | null = null;
  const methods: Record<string, (...args: unknown[]) => unknown> = {
    getProgramParameter: () => true,
    getParameter: () => 256,
    getExtension: (name) => (name === 'EXT_color_buffer_float' ? {} : null),
    isContextLost: () => false,
    createTexture: () => ({}),
    createRenderbuffer: () => ({}),
    bindTexture: (_t, texture) => { bound = texture as object; },
    bindRenderbuffer: (_t, rb) => { bound = rb as object; },
    texStorage2D: (_t, _l, _f, w, h) => { live.set(bound!, (w as number) * (h as number) * 8); },
    renderbufferStorage: (_t, _f, w, h) => { live.set(bound!, (w as number) * (h as number) * 2); },
    deleteTexture: (t) => { live.delete(t as object); },
    deleteRenderbuffer: (rb) => { live.delete(rb as object); },
  };
  const gl = new Proxy({}, {
    get: (_target, name: string) => {
      if (name in methods) return methods[name];
      if (/^[A-Z0-9_]+$/.test(name)) return 1;
      return () => ({});
    },
  });
  return { gl: gl as unknown as WebGL2RenderingContext, gpuBytes: () => [...live.values()].reduce((a, b) => a + b, 0) };
}

const fakeCanvas = () => ({ width: 1, height: 1, addEventListener() {}, removeEventListener() {} }) as unknown as OffscreenCanvas;

function stubCanvases() {
  const context = { configure() {}, unconfigure() {}, getCurrentTexture: () => ({ createView: () => ({}), destroy() {} }), drawImage() {}, globalCompositeOperation: '' };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context as unknown as RenderingContext);
}

afterEach(() => { vi.restoreAllMocks(); });

describe('the live sizes', () => {
  it('fit the largest face, rounded up to the step, and nothing with no face', () => {
    const sizes = new LiveSizes();
    expect(sizes.target).toEqual({ width: 0, height: 0 });
    const a = {}, b = {};
    sizes.set(a, 900, 900);
    sizes.set(b, 120, 300);
    expect(sizes.target).toEqual({ width: 912, height: 912 });
    sizes.set(a, 200, 200);
    expect(sizes.target).toEqual({ width: 208, height: 304 });
    sizes.delete(a);
    sizes.delete(b);
    expect(sizes.target).toEqual({ width: 0, height: 0 });
  });

  it('keep a 900 px face within the plan\'s 8 MB', () => {
    expect(targetBytes(stepped(900), stepped(900))).toBeLessThanOrEqual(8 * 1024 * 1024);
  });
});

for (const kind of ['webgpu', 'webgl2'] as const) {
  describe(`${kind}: one target at the largest live face`, () => {
    async function backend(): Promise<{ backend: AvatarBackend; gpuBytes: () => number; canvasBytes: (px: number) => number }> {
      stubCanvases();
      if (kind === 'webgpu') {
        const fake = fakeDevice();
        return { backend: await WebGpuBackend.create(fake.device, 'bgra8unorm'), gpuBytes: fake.textureBytes, canvasBytes: () => 0 };
      }
      const fake = fakeGl();
      // The shared canvas's drawing buffer counts with the target on WebGL2.
      return { backend: await WebGl2Backend.create(fakeCanvas(), fake.gl), gpuBytes: fake.gpuBytes, canvasBytes: (px) => px * px * 4 };
    }

    it('shares one target among faces, sized to the largest', async () => {
      const { backend: b, gpuBytes, canvasBytes } = await backend();
      const big = b.createSurface(document), small = b.createSurface(document);
      expect(big.render(frameAt(900), mesh)).toBe(true);
      expect(small.render(frameAt(200), mesh)).toBe(true);
      const px = stepped(900);
      expect(gpuBytes()).toBe(targetBytes(px, px));
      expect(b.stats.targetBytes).toBe(targetBytes(px, px) + canvasBytes(px));
    });

    it('gives memory back when the largest face shrinks, and when it goes away', async () => {
      const { backend: b, gpuBytes, canvasBytes } = await backend();
      const big = b.createSurface(document), small = b.createSurface(document);
      big.render(frameAt(900), mesh);
      small.render(frameAt(200), mesh);
      big.render(frameAt(400), mesh);
      expect(b.stats.targetBytes).toBe(targetBytes(stepped(400), stepped(400)) + canvasBytes(stepped(400)));
      big.dispose();
      expect(gpuBytes()).toBe(targetBytes(stepped(200), stepped(200)));
      expect(b.stats.targetBytes).toBe(targetBytes(stepped(200), stepped(200)) + canvasBytes(stepped(200)));
      small.dispose();
      expect(gpuBytes()).toBe(0);
      expect(b.stats.targetBytes).toBe(0);
      expect(b.stats.canvasBytes).toBe(0);
    });

    it('counts each face\'s own canvas', async () => {
      const { backend: b } = await backend();
      const face = b.createSurface(document);
      face.render(frameAt(300), mesh);
      expect(b.stats.canvasBytes).toBe(300 * 300 * 4);
      face.render(frameAt(100), mesh);
      expect(b.stats.canvasBytes).toBe(100 * 100 * 4);
    });
  });
}
