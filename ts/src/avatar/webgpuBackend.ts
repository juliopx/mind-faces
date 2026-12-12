import { EXPOSURE_FLOATS, packExposure, targetBytes } from './avatarShading.js';
import type { AvatarBackend, AvatarGpuStats, AvatarSurface } from './avatarGpu.js';
import {
  BUFFER_USAGE, SHADER_STAGE, TEXTURE_USAGE, type GpuBufferLike, type GpuCanvasContextLike, type GpuDeviceLike,
  type GpuLike, type GpuObject, type GpuTextureLike,
} from './gpuTypes.js';
import type { AvatarShapeId } from '../core/avatarShapes.js';
import type { LoadedAvatarMesh } from './meshLoader.js';
import { LiveSizes } from './targetSize.js';

/*
 * The WebGPU backend (docs/design.md): one device for the page; each face's canvas is configured
 * with it. The body is drawn as the shapes prototype draws it (avatarShading.ts): n exposures (8 at
 * rest, each a hair off-centre: the edge's antialiasing; up to 16 or 32 during a turn, each also at
 * its own moment: the motion blur) added into an RGBA16F target, each one a depth pass, then its
 * colour where the depth is equal, so every moment adds itself once per pixel whatever the body hides
 * of itself; then copied to the canvas. No MSAA target: the plan's 8 MB holds for a 900 px face.
 * One target for the page, sized to the largest live face (targetSize.ts): every face draws into its
 * corner. The meshes are uploaded once per page.
 */

/** The body's shaders: the mesh as baked (snorm16 position × extent, octahedral snorm8 normal), the
 *  frame's matrix, the box as clip space (/50), and the prototype's sheen. */
export const BODY_WGSL = /* wgsl */ `
struct Body {
  m0: vec4f, m1: vec4f, m2: vec4f,
  n0: vec4f, n1: vec4f, n2: vec4f,
  colour: vec4f,
  extra: vec4f,
};
@group(0) @binding(0) var<uniform> body: Body;

struct Varyings {
  @builtin(position) @invariant position: vec4f,
  @location(0) normal: vec3f,
};

fn octDecode(e: vec2f) -> vec3f {
  var n = vec3f(e.x, e.y, 1.0 - abs(e.x) - abs(e.y));
  if (n.z < 0.0) {
    let s = select(vec2f(-1.0), vec2f(1.0), n.xy >= vec2f(0.0));
    n = vec3f((vec2f(1.0) - abs(n.yx)) * s, n.z);
  }
  return normalize(n);
}

@vertex fn vs(@location(0) position: vec4f, @location(1) packed: vec2f) -> Varyings {
  let p = mat3x3f(body.m0.xyz, body.m1.xyz, body.m2.xyz) * (position.xyz * body.extra.z);
  var v: Varyings;
  v.position = vec4f(p.xy / 50.0 + body.extra.xy, 0.5 - p.z / 200.0, 1.0);
  v.normal = mat3x3f(body.n0.xyz, body.n1.xyz, body.n2.xyz) * octDecode(packed);
  return v;
}

@fragment fn fs(v: Varyings) -> @location(0) vec4f {
  let n = normalize(v.normal);
  let fresnel = pow(1.0 - clamp(n.z, 0.0, 1.0), 3.0);
  let c = mix(body.colour.rgb, vec3f(224.0 / 255.0), clamp(0.04 + fresnel, 0.0, 0.92) * body.colour.a);
  return vec4f(c, 1.0) * body.extra.w;
}
`;

/** The exposures' sum, copied pixel for pixel to the canvas (premultiplied). */
export const COMPOSITE_WGSL = /* wgsl */ `
@group(0) @binding(0) var sum: texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let x = f32((i << 1u) & 2u) * 2.0 - 1.0;
  let y = f32(i & 2u) * 2.0 - 1.0;
  return vec4f(x, y, 0.0, 1.0);
}
@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  return textureLoad(sum, vec2i(at.xy), 0);
}
`;

const DEPTH_FORMAT = 'depth16unorm';
const SUM_FORMAT = 'rgba16float';
/** The most exposures one frame takes (avatarShading MAX_EXPOSURES_DESKTOP). */
const UNIFORM_SLOTS = 32;

/** A device and the canvas format, or null: no WebGPU, no adapter, or no device. Never throws. */
export async function acquireWebGpu(gpu: GpuLike | undefined): Promise<{ device: GpuDeviceLike; format: string } | null> {
  if (!gpu) return null;
  try {
    const adapter = await gpu.requestAdapter();
    if (!adapter) return null;
    const device = await adapter.requestDevice();
    return { device, format: gpu.getPreferredCanvasFormat() };
  } catch {
    return null;
  }
}

/** The page's target: the exposures' sum and its depth, at the largest live face's size. */
interface SumTarget {
  width: number;
  height: number;
  bytes: number;
  colour: GpuTextureLike;
  depth: GpuTextureLike;
  colourView: GpuObject;
  depthView: GpuObject;
  group: GpuObject;
}

interface Pipelines {
  depth: GpuObject;
  add: GpuObject;
  composite: GpuObject;
  bodyLayout: GpuObject;
  compositeLayout: GpuObject;
}

export class WebGpuBackend implements AvatarBackend {
  readonly kind = 'webgpu' as const;
  readonly stats: AvatarGpuStats = { frames: 0, exposures: 0, cpuMs: 0, targetBytes: 0, canvasBytes: 0, meshBytes: 0, surfaces: 0 };
  private readonly device: GpuDeviceLike;
  private readonly format: string;
  private readonly pipelines: Pipelines;
  private readonly slot: number;
  private readonly meshes = new Map<AvatarShapeId, GpuBufferLike>();
  private indices: GpuBufferLike | null = null;
  private indexCount = 0;
  private sum: SumTarget | null = null;
  private readonly sizes = new LiveSizes();
  private lostListener: (() => void) | null = null;
  private disposed = false;

  private constructor(device: GpuDeviceLike, format: string, pipelines: Pipelines) {
    this.device = device;
    this.format = format;
    this.pipelines = pipelines;
    this.slot = Math.max(256, device.limits?.minUniformBufferOffsetAlignment ?? 256);
    void device.lost.then(() => { if (!this.disposed) this.lostListener?.(); });
  }

  /** The backend over a device, its pipelines compiled off the main thread's critical path. */
  static async create(device: GpuDeviceLike, format: string): Promise<WebGpuBackend> {
    const bodyLayout = device.createBindGroupLayout({
      entries: [{
        binding: 0, visibility: SHADER_STAGE.VERTEX | SHADER_STAGE.FRAGMENT,
        buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: EXPOSURE_FLOATS * 4 },
      }],
    });
    const compositeLayout = device.createBindGroupLayout({
      entries: [{ binding: 0, visibility: SHADER_STAGE.FRAGMENT, texture: { sampleType: 'float' } }],
    });
    const body = device.createShaderModule({ code: BODY_WGSL, label: 'avatar body' });
    const composite = device.createShaderModule({ code: COMPOSITE_WGSL, label: 'avatar exposures' });
    const layout = device.createPipelineLayout({ bindGroupLayouts: [bodyLayout] });
    const vertex = {
      module: body, entryPoint: 'vs',
      buffers: [{
        arrayStride: 8,
        attributes: [{ shaderLocation: 0, offset: 0, format: 'snorm16x4' }, { shaderLocation: 1, offset: 6, format: 'snorm8x2' }],
      }],
    };
    const primitive = { topology: 'triangle-list', cullMode: 'back', frontFace: 'ccw' };
    const add = { operation: 'add', srcFactor: 'one', dstFactor: 'one' };
    const [depth, sum, copy] = await Promise.all([
      device.createRenderPipelineAsync({
        layout, vertex, primitive,
        fragment: { module: body, entryPoint: 'fs', targets: [{ format: SUM_FORMAT, writeMask: 0 }] },
        depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: 'less' },
      }),
      device.createRenderPipelineAsync({
        layout, vertex, primitive,
        fragment: { module: body, entryPoint: 'fs', targets: [{ format: SUM_FORMAT, blend: { color: add, alpha: add } }] },
        depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: 'equal' },
      }),
      device.createRenderPipelineAsync({
        layout: device.createPipelineLayout({ bindGroupLayouts: [compositeLayout] }),
        vertex: { module: composite, entryPoint: 'vs' },
        fragment: { module: composite, entryPoint: 'fs', targets: [{ format }] },
        primitive: { topology: 'triangle-list' },
      }),
    ]);
    return new WebGpuBackend(device, format, {
      depth: depth!, add: sum!, composite: copy!, bodyLayout, compositeLayout,
    });
  }

  onLost(listener: () => void): void { this.lostListener = listener; }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.freeTarget();
    for (const buffer of this.meshes.values()) buffer.destroy();
    this.meshes.clear();
    this.indices?.destroy();
    this.device.destroy();
  }

  createSurface(doc: Document): AvatarSurface {
    const canvas = doc.createElement('canvas');
    canvas.className = 'avatar-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    const context = canvas.getContext('webgpu') as unknown as GpuCanvasContextLike | null;
    const uniforms = this.device.createBuffer({
      size: this.slot * UNIFORM_SLOTS, usage: BUFFER_USAGE.UNIFORM | BUFFER_USAGE.COPY_DST, label: 'avatar body',
    });
    const group = this.device.createBindGroup({
      layout: this.pipelines.bodyLayout,
      entries: [{ binding: 0, resource: { buffer: uniforms, offset: 0, size: EXPOSURE_FLOATS * 4 } }],
    });
    const staging = new Float32Array((this.slot / 4) * UNIFORM_SLOTS);
    let configured = false;
    let alive = true;
    let shownBytes = 0;
    this.stats.surfaces += 1;
    return {
      canvas,
      render: (frame, mesh) => {
        if (!alive || this.disposed || !context) return false;
        const started = performance.now();
        const { width, height } = frame;
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        if (!configured) {
          context.configure({ device: this.device, format: this.format, alphaMode: 'premultiplied' });
          configured = true;
        }
        this.stats.canvasBytes += width * height * 4 - shownBytes;
        shownBytes = width * height * 4;
        this.sizes.set(canvas, width, height);
        const sum = this.fitTarget()!;
        const vertices = this.upload(mesh);
        const n = Math.min(UNIFORM_SLOTS, frame.exposures.length);
        for (let e = 0; e < n; e++) packExposure(frame, e, mesh.extent, staging, (e * this.slot) / 4);
        this.device.queue.writeBuffer(uniforms, 0, staging, 0, ((n - 1) * this.slot) / 4 + EXPOSURE_FLOATS);
        const out = context.getCurrentTexture().createView();
        const encoder = this.device.createCommandEncoder();
        const drawBody = (pass: ReturnType<typeof encoder.beginRenderPass>, pipeline: GpuObject, e: number) => {
          pass.setPipeline(pipeline);
          pass.setViewport(0, 0, width, height, 0, 1);
          pass.setScissorRect(0, 0, width, height);
          pass.setBindGroup(0, group, [e * this.slot]);
          pass.setVertexBuffer(0, vertices);
          pass.setIndexBuffer(this.indices!, 'uint16');
          pass.drawIndexed(this.indexCount);
        };
        for (let e = 0; e < n; e++) {
          const pass = encoder.beginRenderPass({
            colorAttachments: [{
              view: sum.colourView, clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: e === 0 ? 'clear' : 'load', storeOp: 'store',
            }],
            depthStencilAttachment: { view: sum.depthView, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
          });
          drawBody(pass, this.pipelines.depth, e);
          drawBody(pass, this.pipelines.add, e);
          pass.end();
        }
        const pass = encoder.beginRenderPass({
          colorAttachments: [{ view: out, clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' }],
        });
        pass.setPipeline(this.pipelines.composite);
        pass.setBindGroup(0, sum.group);
        pass.draw(3);
        pass.end();
        this.device.queue.submit([encoder.finish()]);
        this.stats.frames += 1;
        this.stats.exposures += n;
        this.stats.cpuMs += performance.now() - started;
        return true;
      },
      dispose: () => {
        if (!alive) return;
        alive = false;
        this.stats.surfaces -= 1;
        this.stats.canvasBytes -= shownBytes;
        this.sizes.delete(canvas);
        this.fitTarget();
        uniforms.destroy();
        if (configured) context?.unconfigure();
        canvas.remove();
      },
    };
  }

  private upload(mesh: LoadedAvatarMesh): GpuBufferLike {
    if (!this.indices) {
      const bytes = mesh.indices.byteLength;
      this.indices = this.device.createBuffer({ size: bytes + (4 - (bytes % 4)) % 4, usage: BUFFER_USAGE.INDEX | BUFFER_USAGE.COPY_DST });
      this.device.queue.writeBuffer(this.indices, 0, mesh.indices);
      this.indexCount = mesh.indices.length;
      this.stats.meshBytes += bytes;
    }
    let buffer = this.meshes.get(mesh.id);
    if (!buffer) {
      buffer = this.device.createBuffer({ size: mesh.vertices.byteLength, usage: BUFFER_USAGE.VERTEX | BUFFER_USAGE.COPY_DST });
      this.device.queue.writeBuffer(buffer, 0, mesh.vertices);
      this.meshes.set(mesh.id, buffer);
      this.stats.meshBytes += mesh.vertices.byteLength;
    }
    return buffer;
  }

  /** The target at the largest live face's size: reallocated when that size changes (a face
   *  resized, the largest one disposed), freed with no live face. */
  private fitTarget(): SumTarget | null {
    const { width, height } = this.sizes.target;
    if (this.sum && this.sum.width === width && this.sum.height === height) return this.sum;
    this.freeTarget();
    if (width === 0 || height === 0 || this.disposed) return null;
    const texture = (format: string, usage: number) => {
      const tex = this.device.createTexture({ size: [width, height], format, usage });
      return { tex, view: tex.createView() };
    };
    const colour = texture(SUM_FORMAT, TEXTURE_USAGE.RENDER_ATTACHMENT | TEXTURE_USAGE.TEXTURE_BINDING);
    const depth = texture(DEPTH_FORMAT, TEXTURE_USAGE.RENDER_ATTACHMENT);
    const group = this.device.createBindGroup({
      layout: this.pipelines.compositeLayout, entries: [{ binding: 0, resource: colour.view }],
    });
    this.sum = {
      width, height, bytes: targetBytes(width, height),
      colour: colour.tex, depth: depth.tex, colourView: colour.view, depthView: depth.view, group,
    };
    this.stats.targetBytes += this.sum.bytes;
    return this.sum;
  }

  private freeTarget(): void {
    if (!this.sum) return;
    this.sum.colour.destroy();
    this.sum.depth.destroy();
    this.stats.targetBytes -= this.sum.bytes;
    this.sum = null;
  }
}

/** The page's WebGPU backend, or null (no WebGPU, no adapter, no device, or a pipeline that failed). */
export async function createWebGpuBackend(gpu: GpuLike | undefined): Promise<AvatarBackend | null> {
  const acquired = await acquireWebGpu(gpu);
  if (!acquired) return null;
  try {
    return await WebGpuBackend.create(acquired.device, acquired.format);
  } catch {
    acquired.device.destroy();
    return null;
  }
}
