/*
 * The part of WebGPU the avatar renderer uses, typed structurally (TypeScript's DOM library has no
 * WebGPU yet, and the library takes no dependency for its types). Every name matches the WebGPU
 * specification, so a real `navigator.gpu` and its objects satisfy these interfaces, and the tests'
 * fakes need only what is listed.
 */

export interface GpuLike {
  requestAdapter(options?: { powerPreference?: 'low-power' | 'high-performance' }): Promise<GpuAdapterLike | null>;
  getPreferredCanvasFormat(): string;
}

export interface GpuAdapterLike {
  requestDevice(descriptor?: Record<string, unknown>): Promise<GpuDeviceLike>;
}

export interface GpuDeviceLostInfo { readonly reason: string; readonly message: string }

export interface GpuDeviceLike {
  readonly lost: Promise<GpuDeviceLostInfo>;
  readonly queue: GpuQueueLike;
  readonly limits?: { readonly minUniformBufferOffsetAlignment?: number };
  createShaderModule(descriptor: { code: string; label?: string }): GpuObject;
  createBindGroupLayout(descriptor: Record<string, unknown>): GpuObject;
  createPipelineLayout(descriptor: { bindGroupLayouts: GpuObject[] }): GpuObject;
  createRenderPipelineAsync(descriptor: Record<string, unknown>): Promise<GpuObject>;
  createBuffer(descriptor: { size: number; usage: number; mappedAtCreation?: boolean; label?: string }): GpuBufferLike;
  createTexture(descriptor: Record<string, unknown>): GpuTextureLike;
  createBindGroup(descriptor: Record<string, unknown>): GpuObject;
  createCommandEncoder(): GpuCommandEncoderLike;
  destroy(): void;
}

/** An opaque WebGPU object (a module, a layout, a pipeline, a bind group, a view). */
export type GpuObject = object;

export interface GpuQueueLike {
  writeBuffer(buffer: GpuBufferLike, offset: number, data: ArrayBufferView, dataOffset?: number, size?: number): void;
  submit(buffers: GpuObject[]): void;
}

export interface GpuBufferLike {
  destroy(): void;
}

export interface GpuTextureLike {
  createView(): GpuObject;
  destroy(): void;
}

export interface GpuCommandEncoderLike {
  beginRenderPass(descriptor: Record<string, unknown>): GpuRenderPassLike;
  finish(): GpuObject;
}

export interface GpuRenderPassLike {
  setPipeline(pipeline: GpuObject): void;
  setBindGroup(index: number, group: GpuObject, dynamicOffsets?: number[]): void;
  setVertexBuffer(slot: number, buffer: GpuBufferLike, offset?: number): void;
  setIndexBuffer(buffer: GpuBufferLike, format: 'uint16' | 'uint32'): void;
  setViewport(x: number, y: number, width: number, height: number, minDepth: number, maxDepth: number): void;
  setScissorRect(x: number, y: number, width: number, height: number): void;
  drawIndexed(count: number): void;
  draw(count: number): void;
  end(): void;
}

export interface GpuCanvasContextLike {
  configure(configuration: { device: GpuDeviceLike; format: string; alphaMode: 'premultiplied' | 'opaque' }): void;
  unconfigure(): void;
  getCurrentTexture(): GpuTextureLike;
}

/** WebGPU's usage flags (GPUBufferUsage, GPUTextureUsage, GPUShaderStage), as numbers. */
export const BUFFER_USAGE = { VERTEX: 0x20, INDEX: 0x10, UNIFORM: 0x40, COPY_DST: 0x08 } as const;
export const TEXTURE_USAGE = { TEXTURE_BINDING: 0x04, RENDER_ATTACHMENT: 0x10 } as const;
export const SHADER_STAGE = { VERTEX: 0x1, FRAGMENT: 0x2 } as const;
