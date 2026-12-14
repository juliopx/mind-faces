import type { AvatarShapeId } from '../core/avatarShapes.js';
import type { AvatarBackend, AvatarGpuStats, AvatarSurface } from './avatarGpu.js';
import type { LoadedAccessoryMesh } from './accessoryLoader.js';
import { ACCESSORY_FLOATS, EXPOSURE_FLOATS, packAccessory, packExposure, targetBytes } from './avatarShading.js';
import type { LoadedAvatarMesh } from './meshLoader.js';
import { LiveSizes } from './targetSize.js';

/*
 * The WebGL2 backend (docs/design.md): ONE context for the page, on an OffscreenCanvas (or, where
 * an OffscreenCanvas has no WebGL2, a hidden canvas). It draws a face's body in the lower-left corner
 * of that canvas and the face copies the corner into its own canvas with `drawImage` (a 2D context, not
 * a WebGL one: it costs no slot of iOS's cap). The shared canvas and the target are sized to the
 * largest live face (targetSize.ts): a canvas resized for every face of another size reallocated its
 * drawing buffer each time (1.5 ms a frame on average, 7.5 ms at worst, measured with faces of four
 * sizes), where copying a corner costs about what a `transferToImageBitmap` of the exact size did.
 *
 * The drawing is the WebGPU backend's (webgpuBackend.ts), in GLSL: n exposures (8 at rest, up to 16
 * or 32 in a turn) added into an RGBA16F target (RGBA8 where float targets are missing, as the
 * prototype falls back), then copied into the canvas's corner. No MSAA: the jittered exposures are
 * the edge's antialiasing. The body accessories are drawn in each exposure's depth pass and colour pass
 * with the body, one draw each (ACC_VERT, ACC_FRAG).
 */

export const BODY_VERT = `#version 300 es
precision highp float;
layout(std140) uniform Body { vec4 m0; vec4 m1; vec4 m2; vec4 n0; vec4 n1; vec4 n2; vec4 colour; vec4 extra; };
layout(location = 0) in vec3 a_position;
layout(location = 1) in vec2 a_normal;
out vec3 v_normal;
invariant gl_Position;
vec3 octDecode(vec2 e) {
  vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y));
  if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0);
  return normalize(n);
}
void main() {
  vec3 p = mat3(m0.xyz, m1.xyz, m2.xyz) * (a_position * extra.z);
  v_normal = mat3(n0.xyz, n1.xyz, n2.xyz) * octDecode(a_normal);
  gl_Position = vec4(p.xy / 50.0 + extra.xy, -p.z / 100.0, 1.0);
}`;

export const BODY_FRAG = `#version 300 es
precision highp float;
layout(std140) uniform Body { vec4 m0; vec4 m1; vec4 m2; vec4 n0; vec4 n1; vec4 n2; vec4 colour; vec4 extra; };
in vec3 v_normal;
out vec4 o;
void main() {
  vec3 n = normalize(v_normal);
  float fresnel = pow(1.0 - clamp(n.z, 0.0, 1.0), 3.0);
  vec3 c = mix(colour.rgb, vec3(224.0 / 255.0), clamp(0.04 + fresnel, 0.0, 0.92) * colour.a);
  o = vec4(c, 1.0) * extra.w;
}`;

/** A body accessory's shaders: its vertex sets a and b (12 bytes a vertex, accessoryCodec.ts) blended
 *  by t, each part bent by its own flex (the sway), placed by the matrix and offset, each part in its own
 *  colour with the body's sheen. */
export const ACC_VERT = `#version 300 es
precision highp float;
layout(std140) uniform Acc { vec4 m0; vec4 m1; vec4 m2; vec4 n0; vec4 n1; vec4 n2; vec4 offset; vec4 extra; vec4 part[8]; vec4 flex[24]; };
layout(location = 0) in vec3 a_position;
layout(location = 1) in vec2 a_normal;
layout(location = 2) in uint a_part;
layout(location = 3) in vec3 b_position;
layout(location = 4) in vec2 b_normal;
out vec3 v_normal;
flat out uint v_part;
invariant gl_Position;
vec3 octDecode(vec2 e) {
  vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y));
  if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0);
  return normalize(n);
}
void main() {
  // the part's bend (accessoryMotion.ts partFlex): three rows, the offset in w
  uint k = min(a_part, 7u) * 3u;
  vec4 f0 = flex[k], f1 = flex[k + 1u], f2 = flex[k + 2u];
  vec3 q0 = mix(a_position, b_position, offset.w) * (32767.0 / 512.0);
  vec3 q = vec3(dot(f0.xyz, q0) + f0.w, dot(f1.xyz, q0) + f1.w, dot(f2.xyz, q0) + f2.w);
  vec3 p = mat3(m0.xyz, m1.xyz, m2.xyz) * q + offset.xyz;
  vec3 n0_ = mix(octDecode(a_normal), octDecode(b_normal), offset.w);
  v_normal = mat3(n0.xyz, n1.xyz, n2.xyz) * vec3(dot(f0.xyz, n0_), dot(f1.xyz, n0_), dot(f2.xyz, n0_));
  v_part = a_part;
  gl_Position = vec4(p.xy / 50.0 + extra.xy, -p.z / 100.0, 1.0);
}`;

export const ACC_FRAG = `#version 300 es
precision highp float;
layout(std140) uniform Acc { vec4 m0; vec4 m1; vec4 m2; vec4 n0; vec4 n1; vec4 n2; vec4 offset; vec4 extra; vec4 part[8]; vec4 flex[24]; };
in vec3 v_normal;
flat in uint v_part;
out vec4 o;
void main() {
  vec3 n = normalize(v_normal);
  float fresnel = pow(1.0 - clamp(n.z, 0.0, 1.0), 3.0);
  vec3 c = mix(part[min(v_part, 7u)].rgb, vec3(224.0 / 255.0), clamp(0.04 + fresnel, 0.0, 0.92) * extra.w);
  o = vec4(c, 1.0) * extra.z;
}`;

const COPY_VERT = `#version 300 es
void main() {
  gl_Position = vec4(float((gl_VertexID << 1) & 2) * 2.0 - 1.0, float(gl_VertexID & 2) * 2.0 - 1.0, 0.0, 1.0);
}`;
const COPY_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_sum;
out vec4 o;
void main() { o = texelFetch(u_sum, ivec2(gl_FragCoord.xy), 0); }`;

const UNIFORM_SLOTS = 32;
/** Two body accessories (a head's and a neck's) in each exposure. */
const ACCESSORY_SLOTS = 2 * UNIFORM_SLOTS;

/** An accessory's buffers on one body: its vertex sets and its triangles. */
interface AccessoryBuffers {
  vao: WebGLVertexArrayObject;
  vbo: WebGLBuffer;
  setBytes: number;
  count: number;
}

type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;

/** The page's target at the largest live face's size: the exposures' sum, its depth, and the shared
 *  canvas's drawing buffer (resized with it). */
interface SumTarget {
  width: number;
  height: number;
  bytes: number;
  fbo: WebGLFramebuffer;
  colour: WebGLTexture;
  depth: WebGLRenderbuffer;
}

/** Start compiling and linking a program; nothing here waits for the compiler. */
function startProgram(gl: WebGL2RenderingContext, vert: string, frag: string): { program: WebGLProgram; shaders: WebGLShader[] } {
  const program = gl.createProgram()!;
  const shaders = ([[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]] as const).map(([type, source]) => {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    return shader;
  });
  gl.linkProgram(program);
  return { program, shaders };
}

/** How often a pending link is polled (ms). */
const LINK_POLL_MS = 8;

/**
 * Wait for the programs to link without blocking the page: with KHR_parallel_shader_compile the
 * driver compiles on its own threads and COMPLETION_STATUS_KHR says when it is done (the first link
 * on ANGLE over Metal blocked the main thread 235 ms, measured); without it, the status check waits.
 * Throws the logs when one fails.
 */
async function linked(gl: WebGL2RenderingContext, built: ReadonlyArray<{ program: WebGLProgram; shaders: WebGLShader[] }>): Promise<void> {
  const parallel = gl.getExtension('KHR_parallel_shader_compile') as { COMPLETION_STATUS_KHR: number } | null;
  if (parallel) {
    while (!gl.isContextLost() && !built.every(({ program }) => gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR))) {
      await new Promise((done) => setTimeout(done, LINK_POLL_MS));
    }
  }
  if (gl.isContextLost()) throw new Error('context lost while linking');
  for (const { program, shaders } of built) {
    if (gl.getProgramParameter(program, gl.LINK_STATUS)) continue;
    const logs = shaders.map((shader) => gl.getShaderInfoLog(shader) ?? '').concat(gl.getProgramInfoLog(program) ?? '');
    throw new Error(logs.filter(Boolean).join('\n') || 'link');
  }
}

export interface WebGl2Env {
  /** A canvas for the page's context: an OffscreenCanvas where it has WebGL2, else a hidden canvas. */
  offscreen(): OffscreenCanvas | null;
  hidden(): HTMLCanvasElement | null;
}

export class WebGl2Backend implements AvatarBackend {
  readonly kind = 'webgl2' as const;
  readonly stats: AvatarGpuStats = { frames: 0, exposures: 0, cpuMs: 0, targetBytes: 0, canvasBytes: 0, meshBytes: 0, surfaces: 0 };
  private readonly canvas: AnyCanvas;
  private readonly gl: WebGL2RenderingContext;
  private readonly body: WebGLProgram;
  private readonly accessory: WebGLProgram;
  private readonly copy: WebGLProgram;
  private readonly ubo: WebGLBuffer;
  private readonly accUbo: WebGLBuffer;
  private readonly accStaging: Float32Array;
  /** Each accessory's buffers per body (`<id>:<shape>`; a mount accessory's are the same on every body). */
  private readonly accessories = new Map<string, AccessoryBuffers>();
  private readonly slot: number;
  private readonly accSlot: number;
  private readonly staging: Float32Array;
  private readonly floatSum: boolean;
  private readonly empty: WebGLVertexArrayObject;
  private readonly meshes = new Map<AvatarShapeId, WebGLVertexArrayObject>();
  private indices: WebGLBuffer | null = null;
  private indexCount = 0;
  private sum: SumTarget | null = null;
  private readonly sizes = new LiveSizes();
  private lostListener: (() => void) | null = null;
  private lostReported = false;
  private disposed = false;

  /** The backend once its programs have linked (they compile off the main thread where the driver can). */
  static async create(canvas: AnyCanvas, gl: WebGL2RenderingContext): Promise<WebGl2Backend> {
    const body = startProgram(gl, BODY_VERT, BODY_FRAG);
    const accessory = startProgram(gl, ACC_VERT, ACC_FRAG);
    const copy = startProgram(gl, COPY_VERT, COPY_FRAG);
    await linked(gl, [body, accessory, copy]);
    return new WebGl2Backend(canvas, gl, body.program, accessory.program, copy.program);
  }

  private constructor(canvas: AnyCanvas, gl: WebGL2RenderingContext, body: WebGLProgram, accessory: WebGLProgram, copy: WebGLProgram) {
    this.canvas = canvas;
    this.gl = gl;
    this.body = body;
    this.accessory = accessory;
    this.copy = copy;
    gl.uniformBlockBinding(this.body, gl.getUniformBlockIndex(this.body, 'Body'), 0);
    gl.uniformBlockBinding(this.accessory, gl.getUniformBlockIndex(this.accessory, 'Acc'), 0);
    this.slot = Math.max(EXPOSURE_FLOATS * 4, gl.getParameter(gl.UNIFORM_BUFFER_OFFSET_ALIGNMENT) as number);
    this.ubo = gl.createBuffer()!;
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferData(gl.UNIFORM_BUFFER, this.slot * UNIFORM_SLOTS, gl.DYNAMIC_DRAW);
    this.staging = new Float32Array((this.slot / 4) * UNIFORM_SLOTS);
    // A range bound from the block must start at a multiple of the alignment: the slot is rounded up to it.
    const align = gl.getParameter(gl.UNIFORM_BUFFER_OFFSET_ALIGNMENT) as number;
    this.accSlot = Math.ceil((ACCESSORY_FLOATS * 4) / align) * align;
    this.accUbo = gl.createBuffer()!;
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.accUbo);
    gl.bufferData(gl.UNIFORM_BUFFER, this.accSlot * ACCESSORY_SLOTS, gl.DYNAMIC_DRAW);
    this.accStaging = new Float32Array((this.accSlot / 4) * ACCESSORY_SLOTS);
    // A float sum: RGBA16F is renderable with either extension (Safari exposes the half-float one).
    this.floatSum = gl.getExtension('EXT_color_buffer_float') !== null || gl.getExtension('EXT_color_buffer_half_float') !== null;
    // The copy reads texture unit 0, always.
    gl.useProgram(copy);
    gl.uniform1i(gl.getUniformLocation(copy, 'u_sum'), 0);
    this.empty = gl.createVertexArray()!;
    canvas.addEventListener('webglcontextlost', this.onContextLost as EventListener);
  }

  /** The context was lost: reported once, from the event or from a render that finds it lost (some
   *  browsers drop the event). */
  private readonly onContextLost = (): void => {
    if (this.disposed || this.lostReported) return;
    this.lostReported = true;
    this.lostListener?.();
  };

  onLost(listener: () => void): void { this.lostListener = listener; }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost as EventListener);
    // Give the context back at once rather than waiting for the collector (iOS counts live contexts).
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  createSurface(doc: Document): AvatarSurface {
    const canvas = doc.createElement('canvas');
    canvas.className = 'avatar-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    const flat = canvas.getContext('2d');
    let alive = true;
    let shownBytes = 0;
    this.stats.surfaces += 1;
    return {
      canvas,
      render: (frame, mesh) => {
        if (!alive || this.disposed || !flat) return false;
        if (this.gl.isContextLost()) { this.onContextLost(); return false; }
        const started = performance.now();
        const { width, height } = frame;
        this.sizes.set(canvas, width, height);
        this.draw(frame, mesh);
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        this.stats.canvasBytes += width * height * 4 - shownBytes;
        shownBytes = width * height * 4;
        // The body is the shared canvas's lower-left corner: its rows from (height of the canvas − h).
        flat.globalCompositeOperation = 'copy';
        flat.drawImage(this.canvas, 0, this.canvas.height - height, width, height, 0, 0, width, height);
        this.stats.frames += 1;
        this.stats.exposures += Math.min(UNIFORM_SLOTS, frame.exposures.length);
        this.stats.cpuMs += performance.now() - started;
        return true;
      },
      dispose: () => {
        if (!alive) return;
        alive = false;
        this.stats.surfaces -= 1;
        this.stats.canvasBytes -= shownBytes;
        this.sizes.delete(canvas);
        if (!this.disposed && !this.gl.isContextLost()) this.fitTarget();
        canvas.remove();
      },
    };
  }

  private draw(frame: Parameters<AvatarSurface['render']>[0], mesh: LoadedAvatarMesh): void {
    this.drawWith(frame, this.upload(mesh), this.indexCount, mesh.extent);
  }

  private drawWith(frame: Parameters<AvatarSurface['render']>[0], vao: WebGLVertexArrayObject, count: number, extent: number): void {
    const gl = this.gl;
    const { width, height } = frame;
    const n = Math.min(UNIFORM_SLOTS, frame.exposures.length);
    for (let e = 0; e < n; e++) packExposure(frame, e, extent, this.staging, (e * this.slot) / 4);
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.staging, 0, ((n - 1) * this.slot) / 4 + EXPOSURE_FLOATS);
    // The accessories: exposure e's of accessory k in slot e · 2 + k.
    const worn = (frame.accessories ?? []).slice(0, 2);
    const buffers = worn.map((a) => this.uploadAccessory(a.mesh, frame.shape));
    if (worn.length > 0) {
      for (let e = 0; e < n; e++) for (let k = 0; k < worn.length; k++) packAccessory(frame, k, e, this.accStaging, ((e * 2 + k) * this.accSlot) / 4);
      gl.bindBuffer(gl.UNIFORM_BUFFER, this.accUbo);
      gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.accStaging, 0, (((n - 1) * 2 + worn.length - 1) * this.accSlot) / 4 + ACCESSORY_FLOATS);
    }
    const drawAccessories = (e: number) => {
      if (worn.length === 0) return;
      gl.useProgram(this.accessory);
      for (let k = 0; k < worn.length; k++) {
        const pose = worn[k]!.poses[e]!, b = buffers[k]!;
        gl.bindBufferRange(gl.UNIFORM_BUFFER, 0, this.accUbo, (e * 2 + k) * this.accSlot, ACCESSORY_FLOATS * 4);
        gl.bindVertexArray(b.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, b.vbo);
        // Sets a and b: the same layout at each set's offset.
        for (const [at, set] of [[0, pose.a], [3, pose.b]] as const) {
          gl.vertexAttribPointer(at, 3, gl.SHORT, true, 12, set * b.setBytes);
          gl.vertexAttribPointer(at + 1, 2, gl.BYTE, true, 12, set * b.setBytes + 6);
        }
        gl.vertexAttribIPointer(2, 1, gl.UNSIGNED_BYTE, 12, pose.a * b.setBytes + 8);
        gl.drawElements(gl.TRIANGLES, b.count, gl.UNSIGNED_SHORT, 0);
      }
      gl.useProgram(this.body);
      gl.bindVertexArray(vao);
    };
    // The target (and the shared canvas) at the largest live face's size; this frame in its
    // lower-left corner.
    const sum = this.fitTarget()!;
    gl.viewport(0, 0, width, height);
    // Clears touch the corner only.
    gl.scissor(0, 0, width, height);
    gl.enable(gl.SCISSOR_TEST);
    gl.useProgram(this.body);
    gl.bindVertexArray(vao);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.frontFace(gl.CCW);
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0);
    const bind = (e: number) => gl.bindBufferRange(gl.UNIFORM_BUFFER, 0, this.ubo, e * this.slot, EXPOSURE_FLOATS * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, sum.fbo);
    gl.colorMask(true, true, true, true);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let e = 0; e < n; e++) {
      bind(e);
      // Depth first, then the colour only where the nearest surface is: each moment adds itself once.
      gl.depthMask(true);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.colorMask(false, false, false, false);
      gl.depthFunc(gl.LESS);
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
      drawAccessories(e);
      gl.colorMask(true, true, true, true);
      gl.depthMask(false);
      gl.depthFunc(gl.EQUAL);
      bind(e);
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
      drawAccessories(e);
    }
    gl.depthMask(true);
    gl.depthFunc(gl.LESS);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.copy);
    gl.bindVertexArray(this.empty);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sum.colour);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindVertexArray(null);
  }

  private upload(mesh: LoadedAvatarMesh): WebGLVertexArrayObject {
    const gl = this.gl;
    if (!this.indices) {
      this.indices = gl.createBuffer()!;
      this.indexCount = mesh.indices.length;
      this.stats.meshBytes += mesh.indices.byteLength;
    }
    let vao = this.meshes.get(mesh.id);
    if (vao) return vao;
    vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.SHORT, true, 8, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.BYTE, true, 8, 6);
    // The element buffer binding belongs to the VAO: the shared triangles, bound into each.
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indices);
    if (this.meshes.size === 0) gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.meshes.set(mesh.id, vao);
    this.stats.meshBytes += mesh.vertices.byteLength;
    return vao;
  }

  /** An accessory's buffers on a body, uploaded once: a mount accessory's one set serves every body. */
  private uploadAccessory(mesh: LoadedAccessoryMesh, shape: Parameters<LoadedAccessoryMesh['sets']>[0]): AccessoryBuffers {
    const key = mesh.placement === 'mount' ? mesh.id : `${mesh.id}:${shape}`;
    const known = this.accessories.get(key);
    if (known) return known;
    const gl = this.gl;
    const sets = mesh.sets(shape);
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, sets, gl.STATIC_DRAW);
    for (const at of [0, 1, 2, 3, 4]) gl.enableVertexAttribArray(at);
    const ibo = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    const buffers = { vao, vbo, setBytes: mesh.vertexCount * 12, count: mesh.indices.length };
    this.accessories.set(key, buffers);
    this.stats.meshBytes += sets.byteLength + mesh.indices.byteLength;
    return buffers;
  }

  /** The target at the largest live face's size, the shared canvas resized with it: reallocated when
   *  that size changes (a face resized, the largest one disposed), freed with no live face. A canvas
   *  resize reallocates its drawing buffer, so it happens only then, never per face. */
  private fitTarget(): SumTarget | null {
    const gl = this.gl;
    const { width, height } = this.sizes.target;
    if (this.sum && this.sum.width === width && this.sum.height === height) return this.sum;
    this.freeTarget();
    if (width === 0 || height === 0 || this.disposed) {
      this.canvas.width = 1;
      this.canvas.height = 1;
      return null;
    }
    this.canvas.width = width;
    this.canvas.height = height;
    const colour = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, colour);
    gl.texStorage2D(gl.TEXTURE_2D, 1, this.floatSum ? gl.RGBA16F : gl.RGBA8, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const depth = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, width, height);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colour, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    // The drawing buffer (RGBA8, no depth) counts with the target.
    const bytes = targetBytes(width, height) + width * height * 4;
    this.sum = { width, height, bytes, fbo, colour, depth };
    this.stats.targetBytes += bytes;
    return this.sum;
  }

  private freeTarget(): void {
    if (!this.sum) return;
    const gl = this.gl;
    gl.deleteFramebuffer(this.sum.fbo);
    gl.deleteTexture(this.sum.colour);
    gl.deleteRenderbuffer(this.sum.depth);
    this.stats.targetBytes -= this.sum.bytes;
    this.sum = null;
  }
}

const CONTEXT_OPTIONS: WebGLContextAttributes = {
  alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false,
};

/** The page's WebGL2 backend once its programs link, or null: no WebGL2 on an OffscreenCanvas nor on a
 *  hidden canvas, or programs that fail. */
export async function createWebGl2Backend(env: WebGl2Env): Promise<AvatarBackend | null> {
  for (const make of [env.offscreen, env.hidden]) {
    const canvas = make();
    if (!canvas) continue;
    const gl = canvas.getContext('webgl2', CONTEXT_OPTIONS) as WebGL2RenderingContext | null;
    if (!gl) continue;
    try {
      return await WebGl2Backend.create(canvas, gl);
    } catch {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  }
  return null;
}
