// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AvatarBackend } from '../src/avatar/avatarGpu.js';
import { avatarGpu, resetAvatarGpu, setAvatarGpuPreference } from '../src/avatar/avatarGpu.js';
import { AvatarView } from '../src/avatar/avatarView.js';
import { createAvatarMeshLoader } from '../src/avatar/meshes.js';
import { MESH as BOLA } from '../src/avatar/meshes/bola.js';
import { TOPOLOGY } from '../src/avatar/meshes/topology.js';
import { AVATAR_SHAPES } from '../src/core/avatarShapes.js';
import { DEFAULT_PALETTE } from '../src/core/palette.js';

/*
 * A new GPU preference reaches the faces already on the page (PR #8 review): they used to keep the
 * forgotten chain. The page's factories are replaced by one fake WebGL2 backend.
 */

let rendered = 0;
const backend: AvatarBackend = {
  kind: 'webgl2',
  stats: { frames: 0, exposures: 0, cpuMs: 0, targetBytes: 0, canvasBytes: 0, meshBytes: 0, surfaces: 0 },
  createSurface: (doc) => ({ canvas: doc.createElement('canvas'), render: () => { rendered += 1; return true; }, dispose: () => {} }),
  onLost: () => {},
  dispose: () => {},
};

vi.mock('../src/avatar/browserGpu.js', () => ({
  browserGpuFactories: () => ({ webgpu: async () => null, webgl2: async () => backend, now: () => 0 }),
}));

const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); };

afterEach(() => { resetAvatarGpu(); });

describe('the page\'s GPU preference', () => {
  it('tells its subscribers when it changes', () => {
    const told = vi.fn();
    const stop = avatarGpu().subscribe(told);
    setAvatarGpuPreference('none');
    expect(told).toHaveBeenCalled();
    stop();
  });

  it('moves a live face from no GPU to the new chain', async () => {
    setAvatarGpuPreference('none');
    const importers = Object.fromEntries(AVATAR_SHAPES.map((id) => [id, async () => ({ MESH: BOLA })])) as unknown as Parameters<typeof createAvatarMeshLoader>[0];
    const root = document.createElement('span');
    document.body.append(root);
    const view = new AvatarView(root, {
      shape: 'bola', state: 'idle', glyph: '•ᴗ•', size: 'lg', palette: DEFAULT_PALETTE,
      env: {
        meshes: createAvatarMeshLoader(importers, async () => ({ TOPOLOGY })), reducedMotion: () => false, forcedColors: () => false,
        pixelRatio: () => 1, maxExposures: 16, measure: () => ({ width: 100, height: 100 }), observeResize: () => () => {},
      },
    });
    await settle();
    expect(view.drawing).toBe('silhouette');
    expect(rendered).toBe(0);
    setAvatarGpuPreference('webgl2');
    await settle();
    expect(view.drawing).toBe('gpu');
    expect(rendered).toBeGreaterThan(0);
    view.dispose();
  });
});
