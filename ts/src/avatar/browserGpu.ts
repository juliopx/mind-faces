import type { AvatarGpuFactories } from './avatarGpu.js';
import type { GpuLike } from './gpuTypes.js';
import { createWebGl2Backend } from './webgl2Backend.js';
import { createWebGpuBackend } from './webgpuBackend.js';

/** The real backends of a browser page: `navigator.gpu`, then an OffscreenCanvas (or a hidden canvas)
 *  with WebGL2. Nothing is created until the chain asks for it. */
export function browserGpuFactories(): AvatarGpuFactories {
  return {
    webgpu: () => createWebGpuBackend((navigator as Navigator & { gpu?: GpuLike }).gpu),
    webgl2: () => createWebGl2Backend({
      offscreen: () => (typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(1, 1) : null),
      hidden: () => (typeof document === 'undefined' ? null : document.createElement('canvas')),
    }),
    now: () => performance.now(),
  };
}
