// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createAvatarGpu } from '../src/avatar/avatarGpu.js';
import { AvatarView, DRIFT_FRAME_MS, FRAME_KEY_PX, frameKey } from '../src/avatar/avatarView.js';
import { SHUTTER_MS, bodyMatrices, type BodyFrame } from '../src/avatar/avatarShading.js';
import { CUBE_SPIN_PERIOD_MS, rotAxis } from '../src/cube/cubeGeometry.js';
import { createAvatarMeshLoader } from '../src/avatar/meshes.js';
import { AvatarView as LeanAvatarView } from '../src/avatar/avatarViewLean.js';
import * as avatarEntry from '../src/avatar/index.js';
import * as leanEntry from '../src/avatar/lean.js';
import { MESH as NUBE } from '../src/avatar/meshes/nube.js';
import { TOPOLOGY } from '../src/avatar/meshes/topology.js';
import { AVATAR_SILHOUETTES } from '../src/avatar/silhouettes.js';
import { AVATAR_SHAPES, type AvatarShapeId } from '../src/core/avatarShapes.js';
import { NEUTRAL_POSE } from '../src/core/faceMotion.js';
import { FRAME_MS } from '../src/core/motionConstants.js';
import { DEFAULT_PALETTE, derivePalette } from '../src/core/palette.js';
import { RED_PALETTE } from './fixtures/avatarPalette.js';
import { countingBackend, meshLoader, settle, setup } from './fixtures/avatarEnv.js';
import { seededRandom } from '../src/core/random.js';
import { hexToRgb } from '../src/core/colour.js';
import { rgbCss } from '../src/cube/cubePalette.js';

/*
 * The avatar view (docs/design.md): the silhouette for the first paint, then one GPU frame at rest;
 * a body only when something moves; the silhouette for reduced motion, forced colours, a mesh still
 * loading and no GPU at all (every shape, the cube included), with a live face. A fake backend counts the
 * frames it was handed (fixtures/avatarEnv.ts).
 */

const frame = (dt = FRAME_MS) => ({ pose: NEUTRAL_POSE, mouth: 1, amplitude: 1, dt });

describe('the first paint', () => {
  it('is the shape\'s silhouette in the idle colour, with the face on top, before the GPU answers', () => {
    const { root, frames } = setup();
    expect(root.dataset.avatarBody).toBe('silhouette');
    expect(root.dataset.avatarShape).toBe('bola');
    const hull = root.querySelector('.avatar-hull')!;
    expect(hull.getAttribute('d')).toBe(AVATAR_SILHOUETTES.bola);
    expect(hull.getAttribute('fill')).toBe(rgbCss(hexToRgb(DEFAULT_PALETTE.idle.body)));
    expect(root.querySelector('.cube-face')).not.toBeNull();
    expect(root.querySelector('.cube-rig')!.lastElementChild!.classList.contains('cube-face')).toBe(true);
    expect(frames).toHaveLength(0);
  });

  it('fetches the shape\'s mesh only, then draws one GPU frame at rest: flat, 8 jittered exposures of one pose', async () => {
    const { root, frames, meshes } = setup({ shape: 'nube' });
    await settle();
    expect(meshes.fetched).toEqual(['nube']);
    expect(root.dataset.avatarBody).toBe('gpu');
    expect(frames).toHaveLength(1);
    expect(frames[0]!.exposures).toHaveLength(8);
    expect(new Set(frames[0]!.exposures.map((e) => JSON.stringify(e.matrix))).size).toBe(1);
    expect(new Set(frames[0]!.exposures.map((e) => e.jitter.join())).size).toBe(8);
    expect(frames[0]!.motion).toBe(0);
    expect([frames[0]!.width, frames[0]!.height]).toEqual([240, 240]);
    expect(root.querySelector('canvas.avatar-canvas')).not.toBeNull();
  });
});

describe('drawing only what moves', () => {
  it('draws no GPU frame while nothing moves, however many loop frames pass', async () => {
    const { view, frames } = setup();
    await settle();
    const before = frames.length;
    for (let i = 0; i < 120; i++) view.draw(frame());
    // The first live frame may differ from the rest frame (the head starts following); after it, none.
    expect(frames.length - before).toBeLessThanOrEqual(1);
  });

  it('draws every frame of a turn with 8-16 exposures at their own moments, then stops once it lands', async () => {
    const { view, frames } = setup();
    await settle();
    view.draw(frame());
    const start = frames.length;
    view.setTarget('thinking', '•ᴗ•');
    let turning = 0;
    for (let i = 0; i < 200; i++) {
      view.draw(frame());
      if (view.rolls.rolling) turning += 1;
    }
    const during = frames.slice(start);
    expect(turning).toBeGreaterThan(60);
    expect(during.length).toBeGreaterThanOrEqual(turning - 1);
    // Blurred: the exposures are at different moments, so their matrices differ.
    const blurred = during.filter((f) => new Set(f.exposures.map((e) => JSON.stringify(e.matrix))).size > 1);
    expect(blurred.length).toBeGreaterThan(turning / 2);
    for (const f of during) {
      expect(f.exposures.length).toBeGreaterThanOrEqual(8);
      expect(f.exposures.length).toBeLessThanOrEqual(16);
    }
    expect(Math.max(...during.map((f) => f.motion))).toBeGreaterThan(0.5);
    const after = frames.length;
    for (let i = 0; i < 60; i++) view.draw(frame());
    expect(frames.length - after).toBeLessThanOrEqual(1);
  });

  it('redraws the thinking spin every frame, the head\'s drift alone at most at 30 fps', async () => {
    const { view, frames } = setup();
    await settle();
    view.setSpin(true);
    const start = frames.length;
    for (let i = 0; i < 60; i++) view.draw(frame());
    expect(frames.length - start).toBeGreaterThanOrEqual(58);
    expect(Math.min(...frames.slice(start + 2).map((f) => f.motion))).toBeGreaterThanOrEqual(0.17 - 1e-9);
    expect(DRIFT_FRAME_MS).toBeCloseTo(1000 / 30, 9);
  });
});

describe('the motion blur', () => {
  const distinct = (f: BodyFrame) => new Set(f.exposures.map((e) => JSON.stringify(e.matrix))).size;

  it('blurs the thinking spin: its exposures are the spin\'s poses through the shutter', async () => {
    const { view, frames } = setup({ box: 400 });
    await settle();
    view.setSpin(true);
    for (let i = 0; i < 90; i++) view.draw(frame());
    const last = frames.at(-1)!;
    expect(distinct(last)).toBe(last.exposures.length);
    // At 72°/s, the edge of a 400 px box travels at most 2π · 50/5000 · 0.35 · 400 ≈ 8.8 px in 1/20 s: 8.
    expect(last.exposures.length).toBe(8);
    // Each exposure turned from the next by the same small angle: the spin's 50 ms over 8.
    // M = S·W and N = S⁻¹·W (bodyMatrices): tr(M_a·N_bᵀ) = tr(W_a·W_bᵀ) = 1 + 2 cos θ, the stretch aside.
    const angle = (a: BodyFrame['exposures'][number], b: BodyFrame['exposures'][number]) => {
      let trace = 0;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) trace += a.matrix[i]![j]! * b.normal[i]![j]!;
      return Math.acos(Math.min(1, Math.max(-1, (trace - 1) / 2)));
    };
    const step = (2 * Math.PI * (SHUTTER_MS / 8)) / CUBE_SPIN_PERIOD_MS;
    for (let i = 1; i < 8; i++) expect(angle(last.exposures[i - 1]!, last.exposures[i]!)).toBeCloseTo(step, 2);
  });

  it('takes more exposures the faster a spinning edge moves, at most the cap', async () => {
    const counts: number[] = [];
    for (const box of [120, 1000, 2400]) {
      const { view, frames } = setup({ box });
      await settle();
      view.setSpin(true);
      for (let i = 0; i < 30; i++) view.draw(frame());
      counts.push(frames.at(-1)!.exposures.length);
    }
    // The arc, 2π · 50/5000 · 0.35 · box px, of which the screen sees ≈ 0.85 (the spin's axis leans towards
    // the viewer): ≈ 2.2 px (8), ≈ 18.7 px (13), ≈ 45 px (capped at 16).
    expect(counts).toEqual([8, 13, 16]);
  });

  it('draws still exposures with the shutter closed, and opens it again when asked', async () => {
    const { view, frames } = setup({ box: 400, shutterMs: 0 });
    await settle();
    view.setSpin(true);
    view.draw(frame());
    view.setTarget('thinking', '•ᴗ•');
    for (let i = 0; i < 40; i++) view.draw(frame());
    expect(view.rolls.rolling).not.toBeNull();
    for (const f of frames.slice(-30)) expect(distinct(f)).toBe(1);
    view.setShutter(1000 / 24);
    view.draw(frame());
    expect(distinct(frames.at(-1)!)).toBeGreaterThan(1);
    view.setShutter(undefined);
    view.draw(frame());
    expect(distinct(frames.at(-1)!)).toBeGreaterThan(1);
  });

  it('blurs a turn and the spin together: the turn\'s moments carry the spin\'s', async () => {
    const turning = setup({ box: 400 });
    await settle();
    turning.view.setSpin(true);
    for (let i = 0; i < 60; i++) turning.view.draw(frame());
    turning.view.setTarget('thinking', '•ᴗ•');
    let most = 0;
    for (let i = 0; i < 60; i++) {
      turning.view.draw(frame());
      most = Math.max(most, turning.frames.at(-1)!.exposures.length);
      expect(distinct(turning.frames.at(-1)!)).toBe(turning.frames.at(-1)!.exposures.length);
    }
    // bola turns once round: at its fastest the edge of a 400 px box outruns the phone's 16.
    expect(most).toBe(16);
  });
});

describe('the frame key', () => {
  it('treats a head drift under a tenth of a device px as the same picture, and a larger one as new', () => {
    const at = (angle: number) => frameKey({
      shape: 'bola', width: 400, height: 400, colour: [166, 152, 221], motion: 0, exposures: [bodyMatrices(rotAxis([0, 1, 0], angle), 1)],
    });
    // A turn of θ moves the edge (200 px from the centre) by about 200·θ px.
    const tiny = (FRAME_KEY_PX / 200) * 0.2;
    const shows = (FRAME_KEY_PX / 200) * 3;
    expect(at(0.3 + tiny)).toBe(at(0.3));
    expect(at(0.3 + shows)).not.toBe(at(0.3));
  });
});

describe('the silhouette instead of a GPU frame', () => {
  it('under reduced motion: no frame, no mesh fetched, the colour still follows the state', async () => {
    const { view, root, frames, meshes } = setup({ reduced: true });
    await settle();
    expect(frames).toHaveLength(0);
    expect(meshes.fetched).toEqual([]);
    expect(root.dataset.avatarBody).toBe('silhouette');
    view.setTarget('listening', '•ᴗ•');
    expect(root.querySelector('.avatar-hull')!.getAttribute('fill')).toBe(rgbCss(hexToRgb(DEFAULT_PALETTE.listening.body)));
  });

  it('in forced colours: the silhouette, and the face still lives', async () => {
    const { view, root, frames } = setup({ forced: true });
    await settle();
    for (let i = 0; i < 30; i++) view.draw(frame());
    expect(frames).toHaveLength(0);
    expect(root.dataset.avatarBody).toBe('silhouette');
    expect(root.querySelectorAll('.cube-eye')).toHaveLength(2);
  });
});

describe('with no GPU', () => {
  it('draws the cube as its silhouette too, in the palette\'s colours, with a live face', async () => {
    const { view, root } = setup({ shape: 'cubo', backend: null, palette: RED_PALETTE });
    await settle();
    expect(view.drawing).toBe('silhouette');
    expect(root.dataset.avatarBody).toBe('silhouette');
    expect(root.querySelector('canvas')).toBeNull();
    const hull = () => root.querySelector('.avatar-hull')!;
    expect(hull().getAttribute('d')).toBe(AVATAR_SILHOUETTES.cubo);
    expect(hull().getAttribute('fill')).toBe(rgbCss(hexToRgb(RED_PALETTE.idle.body)));
    // It takes the host's calls: a state change lands in the palette's colour (not live: at once)…
    view.setTarget('listening', '•ᴗ•');
    expect(root.dataset.cubeState).toBe('listening');
    expect(hull().getAttribute('fill')).toBe(rgbCss(hexToRgb(RED_PALETTE.listening.body)));
    // …a new palette repaints it…
    const blue = derivePalette({ listening: '#3050c0' });
    view.setPalette(blue);
    expect(hull().getAttribute('fill')).toBe(rgbCss(hexToRgb(blue.listening.body)));
    // …and under the loop the face blinks while the body never turns.
    const face = root.querySelector<HTMLElement>('.cube-face')!;
    view.draw(frame());
    const placed = face.style.transform;
    view.setTarget('thinking', '•ᴗ•');
    for (let i = 0; i < 40; i++) view.draw({ ...frame(), pose: { ...NEUTRAL_POSE, eyeScaleY: 0.1 } });
    expect(view.rolls.rolling).not.toBeNull();
    expect(face.style.transform).toBe(placed);
    expect(root.querySelector<SVGGElement>('.cube-eye')!.style.transform).toBe('scaleY(0.1)');
    expect(hull().getAttribute('d')).toBe(AVATAR_SILHOUETTES.cubo);
  });

  it('draws any other shape as its flat silhouette that never turns, with a live face', async () => {
    const { view, root } = setup({ shape: 'nube', backend: null });
    await settle();
    expect(view.drawing).toBe('silhouette');
    const face = root.querySelector<HTMLElement>('.cube-face')!;
    view.draw(frame());
    const placed = face.style.transform;
    view.setTarget('thinking', '•ᴗ•');
    for (let i = 0; i < 40; i++) view.draw(frame());
    expect(view.rolls.rolling).not.toBeNull();
    expect(face.style.transform).toBe(placed);
    expect(root.querySelector('.avatar-hull')!.getAttribute('d')).toBe(AVATAR_SILHOUETTES.nube);
  });
});

describe('a page that was hidden', () => {
  // A frame drawn while the page is hidden may never reach the screen, and a browser may drop a canvas's
  // frame while the page is away (the app in the background): the silhouette shows from the moment the page
  // hides until a frame drawn after its return, so the face never comes back over an empty canvas.

  it('draws no frame while hidden: the loop\'s rest at hiding leaves the silhouette, not a body', async () => {
    const { view, root, frames, page } = setup();
    await settle();
    for (let i = 0; i < 5; i++) view.draw(frame());
    view.setTarget('thinking', '•ᴗ•');
    for (let i = 0; i < 10; i++) view.draw(frame());
    const n = frames.length;
    page.set(true);
    // The loop stops with the page and asks for the rest pose (faceLoop.ts writeNeutral).
    view.rest();
    expect(frames).toHaveLength(n);
    expect(root.dataset.avatarBody).toBe('silhouette');
  });

  it('draws the resting body again as the page comes back, though it was the last one drawn', async () => {
    const { view, root, frames, page } = setup();
    await settle();
    expect(frames).toHaveLength(1);
    page.set(true);
    view.rest();
    page.set(false);
    expect(frames).toHaveLength(2);
    expect(frames[1]).toEqual(frames[0]);
    expect(root.dataset.avatarBody).toBe('gpu');
  });

  it('redraws a face the loop keeps driving once the page is back, its body unchanged', async () => {
    const { view, root, frames, page } = setup();
    await settle();
    for (let i = 0; i < 5; i++) view.draw(frame());
    const n = frames.length;
    page.set(true);
    expect(root.dataset.avatarBody).toBe('silhouette');
    page.set(false);
    for (let i = 0; i < 3; i++) view.draw(frame());
    expect(frames.length).toBeGreaterThan(n);
    expect(root.dataset.avatarBody).toBe('gpu');
  });

  it('stops listening once disposed', async () => {
    const { view, frames, page } = setup();
    await settle();
    view.dispose();
    const n = frames.length;
    page.set(true);
    page.set(false);
    expect(frames).toHaveLength(n);
  });
});

describe('a lost GPU', () => {
  it('moves the face to the next backend with a new canvas, the silhouette in between', async () => {
    const first = countingBackend('webgl2');
    const second = countingBackend('webgl2');
    let made = 0;
    const gpu = createAvatarGpu({ webgpu: async () => null, webgl2: async () => (made++ === 0 ? first.backend : second.backend), now: () => 0 }, 'webgl2');
    const meshes = meshLoader();
    const root = document.createElement('span');
    document.body.append(root);
    new AvatarView(root, {
      shape: 'bola', state: 'idle', glyph: '•ᴗ•', size: 'lg', palette: DEFAULT_PALETTE,
      env: { gpu, meshes: meshes.loader, reducedMotion: () => false, forcedColors: () => false, pixelRatio: () => 1, maxExposures: 16, measure: () => ({ width: 100, height: 100 }), observeResize: () => () => {} },
    });
    await settle();
    expect(first.frames).toHaveLength(1);
    first.lose();
    await settle();
    expect(second.frames).toHaveLength(1);
    expect(root.querySelectorAll('canvas')).toHaveLength(1);
    expect(root.dataset.avatarBody).toBe('gpu');
  });
});

describe('disposing', () => {
  it('empties the box and draws nothing more', async () => {
    const { view, root, frames } = setup();
    await settle();
    view.dispose();
    const n = frames.length;
    view.setTarget('error', 'x_x');
    expect(view.draw(frame())).toBeUndefined();
    expect(frames).toHaveLength(n);
    expect(root.childElementCount).toBe(0);
  });

  it('leaves no avatar markers on the box', async () => {
    const { view, root } = setup();
    await settle();
    view.setSpin(true);
    expect(root.dataset.avatarShape).toBe('bola');
    view.dispose();
    for (const key of ['avatarShape', 'avatarBody', 'spin', 'rolling', 'cubeState']) expect(root.dataset[key]).toBeUndefined();
  });
});

describe('a frame the backend cannot draw', () => {
  it('shows the silhouette, and the next frame draws the same body again', async () => {
    const counting = countingBackend();
    let refuse = false;
    const render = counting.backend.createSurface.bind(counting.backend);
    counting.backend.createSurface = (doc) => {
      const surface = render(doc);
      return { ...surface, render: (f, m) => (refuse ? false : surface.render(f, m)) };
    };
    const { view, root, frames } = setup({ backend: counting });
    await settle();
    expect(root.dataset.avatarBody).toBe('gpu');
    const n = frames.length;
    refuse = true;
    view.setPalette(RED_PALETTE);
    expect(frames.length).toBe(n);
    expect(root.dataset.avatarBody).toBe('silhouette');
    refuse = false;
    // Back to the body drawn before the refusal: it is drawn again, not skipped as already on screen.
    view.setPalette(DEFAULT_PALETTE);
    expect(frames.length).toBe(n + 1);
    expect(root.dataset.avatarBody).toBe('gpu');
  });
});

describe('a mesh that fails to load', () => {
  it('is fetched once while it fails, not once a frame, and again after the wait', async () => {
    vi.useFakeTimers();
    try {
      let fail = true;
      const fetched: AvatarShapeId[] = [];
      const importers = Object.fromEntries(AVATAR_SHAPES.map((id) => [id, async () => {
        fetched.push(id);
        if (fail) throw new Error('network');
        return { MESH: NUBE };
      }])) as unknown as Parameters<typeof createAvatarMeshLoader>[0];
      let clock = 0;
      const loader = createAvatarMeshLoader(importers, async () => ({ TOPOLOGY }), () => clock);
      const load = vi.spyOn(loader, 'load');
      const counting = countingBackend();
      const gpu = createAvatarGpu({ webgpu: async () => null, webgl2: async () => counting.backend, now: () => 0 }, 'webgl2');
      const root = document.createElement('span');
      document.body.append(root);
      const view = new AvatarView(root, {
        shape: 'nube', state: 'idle', glyph: '•ᴗ•', size: 'lg', palette: DEFAULT_PALETTE, random: seededRandom(4),
        env: { gpu, meshes: loader, reducedMotion: () => false, forcedColors: () => false, pixelRatio: () => 1, maxExposures: 16, measure: () => ({ width: 100, height: 100 }), observeResize: () => () => {} },
      });
      await vi.advanceTimersByTimeAsync(0);
      for (let i = 0; i < 60; i++) { view.draw(frame()); await vi.advanceTimersByTimeAsync(0); }
      expect(fetched).toEqual(['nube']);
      expect(load).toHaveBeenCalledTimes(1);
      expect(root.dataset.avatarBody).toBe('silhouette');
      // The wait passes: the next frame fetches again, and now it lands.
      fail = false;
      clock = 1000;
      await vi.advanceTimersByTimeAsync(1000);
      view.draw(frame());
      await vi.advanceTimersByTimeAsync(0);
      view.draw(frame());
      expect(fetched).toEqual(['nube', 'nube']);
      expect(counting.frames.length).toBeGreaterThan(0);
      expect(root.dataset.avatarBody).toBe('gpu');
      view.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the two avatar entries', () => {
  const options = { shape: 'bola', state: 'idle', glyph: '•ᴗ•', size: 'lg' } as const;
  const noGpu = () => createAvatarGpu({ webgpu: async () => null, webgl2: async () => null, now: () => 0 }, 'none');

  it('mind-faces/avatar draws any shape with no mesh loader given; mind-faces/avatar/lean needs one', () => {
    expect(avatarEntry.AvatarView).not.toBe(leanEntry.AvatarView);
    expect(leanEntry.AvatarView).toBe(LeanAvatarView);
    expect(new avatarEntry.AvatarView(document.createElement('span'), { ...options, env: { gpu: noGpu() } })).toBeInstanceOf(LeanAvatarView);
    const missing = { ...options, env: { gpu: noGpu() } } as unknown as ConstructorParameters<typeof LeanAvatarView>[1];
    expect(() => new LeanAvatarView(document.createElement('span'), missing)).toThrow(TypeError);
  });

  it('the lean view draws the shape it was given the mesh of', async () => {
    const backend = countingBackend();
    const gpu = createAvatarGpu({ webgpu: async () => null, webgl2: async () => backend.backend, now: () => 0 }, 'webgl2');
    const root = document.createElement('span');
    document.body.append(root);
    new LeanAvatarView(root, {
      ...options, shape: 'nube', palette: DEFAULT_PALETTE,
      env: {
        gpu, meshes: leanEntry.createAvatarMeshLoader({ nube: async () => ({ MESH: NUBE }) }, async () => ({ TOPOLOGY })),
        reducedMotion: () => false, forcedColors: () => false, pixelRatio: () => 1, maxExposures: 16,
        measure: () => ({ width: 100, height: 100 }), observeResize: () => () => {},
      },
    });
    await settle();
    expect(backend.frames).toHaveLength(1);
    expect(root.dataset.avatarBody).toBe('gpu');
  });

  it('the lean view asks once for a shape it was not given the mesh of, warns once per loader and never retries', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const backend = countingBackend();
      const gpu = createAvatarGpu({ webgpu: async () => null, webgl2: async () => backend.backend, now: () => 0 }, 'webgl2');
      let clock = 0;
      const meshes = leanEntry.createAvatarMeshLoader({ nube: async () => ({ MESH: NUBE }) }, async () => ({ TOPOLOGY }), () => clock);
      const load = vi.spyOn(meshes, 'load');
      const env = {
        gpu, meshes, reducedMotion: () => false, forcedColors: () => false, pixelRatio: () => 1, maxExposures: 16,
        measure: () => ({ width: 100, height: 100 }), observeResize: () => () => {},
      };
      const views = [0, 1].map(() => {
        const root = document.createElement('span');
        document.body.append(root);
        return new LeanAvatarView(root, { ...options, palette: DEFAULT_PALETTE, env });
      });
      await vi.advanceTimersByTimeAsync(0);
      // Ten minutes of frames: the loader's backoff (up to a minute) passes many times over.
      for (let second = 0; second < 600; second++) {
        clock += 1000;
        for (const view of views) view.draw(frame());
        await vi.advanceTimersByTimeAsync(1000);
      }
      expect(load).toHaveBeenCalledTimes(2);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]?.[0])).toContain('bola');
      expect(vi.getTimerCount()).toBe(0);
      for (const view of views) expect(view.drawing).toBe('silhouette');
      expect(backend.frames).toHaveLength(0);
      for (const view of views) view.dispose();
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it('the lean view draws a shape it was not given the mesh of as its flat silhouette', async () => {
    const backend = countingBackend();
    const gpu = createAvatarGpu({ webgpu: async () => null, webgl2: async () => backend.backend, now: () => 0 }, 'webgl2');
    const root = document.createElement('span');
    document.body.append(root);
    const view = new LeanAvatarView(root, {
      ...options, palette: DEFAULT_PALETTE,
      env: {
        gpu, meshes: leanEntry.createAvatarMeshLoader({ nube: async () => ({ MESH: NUBE }) }, async () => ({ TOPOLOGY })),
        reducedMotion: () => false, forcedColors: () => false, pixelRatio: () => 1, maxExposures: 16,
        measure: () => ({ width: 100, height: 100 }), observeResize: () => () => {},
      },
    });
    await settle();
    expect(backend.frames).toHaveLength(0);
    expect(view.drawing).toBe('silhouette');
  });
});
