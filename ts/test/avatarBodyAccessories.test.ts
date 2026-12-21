// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { accessoryPartColours, accessoryPartFlex, accessoryPose } from '../src/avatar/accessoryDraw.js';
import { AccessoryMeshMissingError, createAccessoryMeshLoader, decodeAccessoryMesh, type AccessoryMeshLoader } from '../src/avatar/accessoryLoader.js';
import { AVATAR_ACCESSORY_IMPORTERS } from '../src/avatar/accessoryMeshes.js';
import { ACCESSORY_SILHOUETTES, ACCESSORY_SILHOUETTE_ROLES } from '../src/avatar/accessorySilhouettes.js';
import { BODY_ACCESSORIES, TRACK_SHAPES, TRACK_STEPS } from '../src/avatar/accessoryWear.js';
import { ACCESSORY as BUFANDA } from '../src/avatar/accessories/bufanda.js';
import { ACCESSORY as COPA } from '../src/avatar/accessories/copa.js';
import { ACCESSORY as CORONA } from '../src/avatar/accessories/corona.js';
import { silhouetteViewBox } from '../src/avatar/avatarRest.js';
import {
  ACCESSORY_FLEX_AT, ACCESSORY_FLOATS, ACCESSORY_PARTS_MAX, EXPOSURE_FLOATS, NO_VIEW, packAccessory, packExposure, stillExposures, type BodyFrame,
} from '../src/avatar/avatarShading.js';
import { frameKey } from '../src/avatar/avatarView.js';
import type { GpuDeviceLike } from '../src/avatar/gpuTypes.js';
import { WebGpuBackend } from '../src/avatar/webgpuBackend.js';
import { accessoryColours } from '../src/core/avatarAccessories.js';
import { avatarView } from '../src/core/avatarFraming.js';

/** A framing that zooms out and lowers, for the packing arithmetic. */
const HEAD_ACCESSORY_VIEW = { zoom: 0.8, drop: 3.5 } as const;
import { AVATAR_SHAPES } from '../src/core/avatarShapes.js';
import { NEUTRAL_POSE } from '../src/core/faceMotion.js';
import { FRAME_MS } from '../src/core/motionConstants.js';
import { accessoryMatrices, accessoryMountAt, trackSamples } from '../src/cube/accessoryMount.js';
import { hatLagProgress, hatStretch } from '../src/cube/accessoryMotion.js';
import { FACE_AT_REST, NO_FACE_TURN, facePlaneTransform } from '../src/cube/index.js';
import { rotAxis, type Mat3 } from '../src/cube/cubeGeometry.js';
import { accessoryLoader, settle, setup } from './fixtures/avatarEnv.js';

/*
 * The body accessories on the web (docs/design.md, "Body accessories: drawn"): the baked modules decoded
 * and checked, each one's pose in an exposure (its mount, blended along a roll's track, or its vertex
 * sets for the scarf), the uniform block both backends read, the head's framing (the GPU's matrices, the
 * face plane and the silhouette's viewBox alike), and the view drawing them with the body, in every
 * exposure, with their outlines on the silhouette.
 */

const IDENTITY: Mat3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const frame = (dt = FRAME_MS) => ({ pose: NEUTRAL_POSE, mouth: 1, amplitude: 1, dt });
const maxDiff = (a: Mat3, b: Mat3) => Math.max(...a.flatMap((row, i) => row.map((v, j) => Math.abs(v - b[i]![j]!))));

describe('the baked modules, decoded', () => {
  it('give every body accessory its triangles, parts and sets', async () => {
    for (const id of BODY_ACCESSORIES) {
      const { ACCESSORY } = await AVATAR_ACCESSORY_IMPORTERS[id]();
      const mesh = decodeAccessoryMesh(ACCESSORY);
      expect(mesh.id).toBe(id);
      expect(mesh.indices.length).toBe(ACCESSORY.triangles * 3);
      expect(mesh.parts.length).toBeLessThanOrEqual(ACCESSORY_PARTS_MAX);
      expect(ACCESSORY_SILHOUETTE_ROLES[id]).toEqual(mesh.parts.map((p) => p.role));
      const setBytes = mesh.vertexCount * 12;
      for (const shape of AVATAR_SHAPES) {
        const sets = mesh.sets(shape).length / setBytes;
        const tracked = (TRACK_SHAPES as readonly string[]).includes(shape);
        expect(sets).toBe(mesh.placement === 'inPlace' && tracked ? 1 + 3 * (TRACK_STEPS + 1) : 1);
        expect(ACCESSORY_SILHOUETTES[shape][id]).toHaveLength(mesh.parts.length);
      }
      if (mesh.placement === 'mount') {
        for (const shape of TRACK_SHAPES) expect(mesh.tracks[shape]).toHaveLength(3 * (TRACK_STEPS + 1));
        for (const shape of AVATAR_SHAPES) expect(Math.hypot(...mesh.mounts![shape].q)).toBeCloseTo(1, 6);
      }
    }
  });

  it('refuse a module whose data does not add up', () => {
    expect(() => decodeAccessoryMesh({ ...COPA, triangles: COPA.triangles + 1 })).toThrow(/triangles/);
    expect(() => decodeAccessoryMesh({ ...COPA, vertices: COPA.vertices - 1 })).toThrow();
    expect(() => decodeAccessoryMesh({ ...COPA, parts: COPA.parts.slice(0, 1) })).toThrow(/part/);
  });

  it('load through a loader once each; one the loader lacks is refused for good', async () => {
    let calls = 0;
    const loader = createAccessoryMeshLoader({ copa: async () => { calls += 1; return { ACCESSORY: COPA }; } });
    const [a, b] = await Promise.all([loader.load('copa'), loader.load('copa')]);
    expect(a).toBe(b);
    expect(calls).toBe(1);
    expect(loader.get('copa')).toBe(a);
    await expect(loader.load('bufanda')).rejects.toBeInstanceOf(AccessoryMeshMissingError);
    const wrong = createAccessoryMeshLoader({ copa: async () => ({ ACCESSORY: CORONA }) });
    await expect(wrong.load('copa')).rejects.toThrow(/holds corona/);
  });
});

describe('a pose in one exposure', () => {
  const copa = decodeAccessoryMesh(COPA), bufanda = decodeAccessoryMesh(BUFANDA);

  it('is the rest mount under what it rides, at rest and on a body without tracks', () => {
    const carry = rotAxis([0, 1, 0], 0.3);
    for (const shape of ['bola', 'cubo'] as const) {
      const pose = accessoryPose(copa, shape, carry, 1.1, null);
      const want = accessoryMatrices(carry, 1.1, copa.mounts![shape]);
      expect(maxDiff(pose.matrix, want.matrix)).toBe(0);
      expect(pose.offset).toEqual(want.offset);
      expect([pose.a, pose.b, pose.t]).toEqual([0, 0, 0]);
    }
    // bola rolls on no tracks: a phase changes nothing.
    const still = accessoryPose(copa, 'bola', IDENTITY, 1, null);
    expect(accessoryPose(copa, 'bola', IDENTITY, 1, { axis: 1, at: 3.5 })).toEqual(still);
  });

  it('follows the track\'s mount on a body that rolls', () => {
    const track = { axis: 2 as const, at: 4.25 };
    const pose = accessoryPose(copa, 'cubo', IDENTITY, 1, track);
    const want = accessoryMatrices(IDENTITY, 1, accessoryMountAt(copa.mounts!.cubo, copa.tracks.cubo!, track));
    expect(maxDiff(pose.matrix, want.matrix)).toBeLessThan(1e-12);
    expect(pose.offset[1]).toBeCloseTo(want.offset[1], 9);
  });

  it('blends the scarf\'s vertex sets along the track, the rest set at rest', () => {
    const track = { axis: 1 as const, at: 2.6 };
    const { a, b, t } = trackSamples(track);
    expect(accessoryPose(bufanda, 'cojin', IDENTITY, 1, track)).toMatchObject({ a: 1 + a, b: 1 + b, t });
    expect(accessoryPose(bufanda, 'cojin', IDENTITY, 1, null)).toMatchObject({ a: 0, b: 0, t: 0, offset: [0, 0, 0] });
    expect(accessoryPose(bufanda, 'gota', IDENTITY, 1, track)).toMatchObject({ a: 0, b: 0, t: 0 });
  });

  it('colours each part by its role', () => {
    const colours = accessoryColours('corona', undefined, [120, 100, 200], false);
    const parts = accessoryPartColours(decodeAccessoryMesh(CORONA), colours);
    expect(parts).toEqual(CORONA.parts.map((p) => colours[p.role]));
  });
});

describe('the uniform blocks and the framing', () => {
  const copa = decodeAccessoryMesh(COPA);
  const exposures = stillExposures(IDENTITY, 1);
  const base: BodyFrame = { shape: 'cubo', width: 200, height: 100, colour: [255, 0, 51], motion: 0.4, exposures };
  const pose = accessoryPose(copa, 'cubo', IDENTITY, 1, null);
  const dressed: BodyFrame = {
    ...base, view: HEAD_ACCESSORY_VIEW,
    accessories: [{ id: 'copa', mesh: copa, colours: [[255, 0, 0], [0, 0, 255]], poses: exposures.map(() => ({ ...pose, t: 0.25 })) }],
  };

  it('pack an accessory in 640 bytes: matrices, offset, blend, shift, weight, motion, part colours and bends', () => {
    expect(ACCESSORY_FLOATS * 4).toBe(640);
    const out = new Float32Array(ACCESSORY_FLOATS).fill(9);
    packAccessory(dressed, 0, 3, out, 0);
    const z = HEAD_ACCESSORY_VIEW.zoom;
    expect(out[0]).toBeCloseTo(pose.matrix[0][0] * z, 6);
    expect(out[12]).toBeCloseTo(pose.normal[0][0], 6);
    expect(out[25]).toBeCloseTo(pose.offset[1] * z, 4);
    expect(out[27]).toBeCloseTo(0.25, 9);
    expect(out[28]).toBeCloseTo((2 * exposures[3]!.jitter[0]) / 200, 6);
    expect(out[29]).toBeCloseTo((2 * exposures[3]!.jitter[1]) / 100 - HEAD_ACCESSORY_VIEW.drop / 50, 6);
    expect(out[30]).toBeCloseTo(1 / exposures.length, 9);
    expect(out[31]).toBeCloseTo(0.4, 6);
    expect([...out.slice(32, 40)]).toEqual([1, 0, 0, 1, 0, 0, 1, 1]);
    expect([...out.slice(40, ACCESSORY_FLEX_AT)].every((v) => v === 0)).toBe(true);
    // No bend given: every part's rows are the identity's, the offset 0.
    const identityRows = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
    for (let i = 0; i < ACCESSORY_PARTS_MAX; i++) {
      expect([...out.slice(ACCESSORY_FLEX_AT + 12 * i, ACCESSORY_FLEX_AT + 12 * i + 12)]).toEqual(identityRows);
    }
  });

  it('pack each part\'s bend as three rows with the offset in w, picked by the part byte', () => {
    const sway = { x: 0.2, z: -0.3 };
    const flex = accessoryPartFlex(copa, sway);
    const bent: BodyFrame = { ...dressed, accessories: [{ ...dressed.accessories![0]!, flex }] };
    const out = new Float32Array(ACCESSORY_FLOATS);
    packAccessory(bent, 0, 0, out, 0);
    flex.forEach((f, i) => {
      for (let r = 0; r < 3; r++) {
        const o = ACCESSORY_FLEX_AT + 12 * i + 4 * r;
        for (let c = 0; c < 3; c++) expect(out[o + c]).toBeCloseTo(f.matrix[r]![c]!, 6);
        expect(out[o + 3]).toBeCloseTo(f.offset[r]!, 5);
      }
    });
    // Parts past the accessory's own stay the identity.
    expect([...out.slice(ACCESSORY_FLEX_AT + 12 * copa.parts.length, ACCESSORY_FLEX_AT + 12 * copa.parts.length + 12)])
      .toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]);
    // And the key sees the bend: a swaying hat is a new picture.
    expect(frameKey(bent)).not.toBe(frameKey(dressed));
    expect(frameKey({ ...dressed, accessories: [{ ...dressed.accessories![0]!, flex: accessoryPartFlex(copa, { x: 0, z: 0 }) }] }))
      .toBe(frameKey(dressed));
  });

  it('zoom and lower the body with the head\'s framing, and leave it alone without', () => {
    const plain = new Float32Array(EXPOSURE_FLOATS), framed = new Float32Array(EXPOSURE_FLOATS);
    packExposure(base, 0, 50, plain, 0);
    packExposure({ ...base, view: HEAD_ACCESSORY_VIEW }, 0, 50, framed, 0);
    for (const i of [0, 1, 2, 4, 5, 6, 8, 9, 10]) expect(framed[i]).toBeCloseTo(plain[i]! * 0.8, 6);
    expect(framed.slice(12, 24)).toEqual(plain.slice(12, 24));
    expect(framed[29]).toBeCloseTo(plain[29]! - 0.07, 6);
    const none = new Float32Array(EXPOSURE_FLOATS);
    packExposure({ ...base, view: NO_VIEW }, 0, 50, none, 0);
    expect(none).toEqual(plain);
  });

  it('frames the silhouette and the face plane as the GPU frames the body', () => {
    expect(silhouetteViewBox(NO_VIEW)).toBe('-50 -50 100 100');
    expect(silhouetteViewBox(HEAD_ACCESSORY_VIEW)).toBe('-62.5 -66.875 125 125');
    // A box point (x, y) shows at (0.8 x, 0.8 y + 3.5): the viewBox's corner maps to the box's.
    expect(-66.875 * 0.8 + 3.5).toBeCloseTo(-50, 9);
    const t = facePlaneTransform({ rotX: 0, rotY: 0, rotZ: 0 }, FACE_AT_REST, NO_FACE_TURN, undefined, HEAD_ACCESSORY_VIEW);
    expect(t.startsWith('translate(-10%, -10%) translate(0cqw, 3.5cqw) scale(0.8) translate(-50%, -50%)')).toBe(true);
    expect(facePlaneTransform({ rotX: 0, rotY: 0, rotZ: 0 }, FACE_AT_REST, NO_FACE_TURN, undefined, NO_VIEW))
      .toBe(facePlaneTransform({ rotX: 0, rotY: 0, rotZ: 0 }));
  });

  it('keys a frame by its accessories and its framing', () => {
    expect(frameKey(dressed)).not.toBe(frameKey(base));
    expect(frameKey({ ...dressed, view: NO_VIEW })).not.toBe(frameKey(dressed));
    const moved = { ...dressed, accessories: [{ ...dressed.accessories![0]!, poses: dressed.accessories![0]!.poses.map((p) => ({ ...p, offset: [p.offset[0], p.offset[1] + 0.5, p.offset[2]] as const })) }] };
    expect(frameKey(moved)).not.toBe(frameKey(dressed));
    const recoloured = { ...dressed, accessories: [{ ...dressed.accessories![0]!, colours: [[0, 255, 0], [0, 0, 255]] as const }] };
    expect(frameKey(recoloured)).not.toBe(frameKey(dressed));
    expect(frameKey({ ...dressed })).toBe(frameKey(dressed));
  });
});

describe('the WebGPU pipelines', () => {
  /** A device that checks, as the browser's does, that a pipeline's bind group layout holds the whole
   *  uniform block its shader reads (the body's 128 bytes, an accessory's 640), and records the groups. */
  function checkingDevice() {
    type Layout = { entries: { buffer?: { minBindingSize: number } }[] };
    const needs: Record<string, number> = { 'avatar body': EXPOSURE_FLOATS * 4, 'avatar accessory': ACCESSORY_FLOATS * 4 };
    const pipelines: { shader: string; group: Layout }[] = [];
    const groups: { buffer: string; layout: Layout; size: number }[] = [];
    const device = {
      lost: new Promise(() => {}),
      limits: { minUniformBufferOffsetAlignment: 256 },
      queue: { writeBuffer() {}, submit() {} },
      createShaderModule: ({ label }: { label?: string }) => ({ label: label ?? '' }),
      createBindGroupLayout: (descriptor: Layout) => descriptor,
      createPipelineLayout: ({ bindGroupLayouts }: { bindGroupLayouts: Layout[] }) => ({ group: bindGroupLayouts[0]! }),
      async createRenderPipelineAsync(descriptor: { layout: { group: Layout }; vertex: { module: { label: string } } }) {
        const shader = descriptor.vertex.module.label;
        const bound = descriptor.layout.group.entries[0]?.buffer?.minBindingSize ?? 0;
        if (bound < (needs[shader] ?? 0)) throw new Error(`${shader} reads ${needs[shader]} bytes, the layout binds ${bound}`);
        pipelines.push({ shader, group: descriptor.layout.group });
        return {};
      },
      createBuffer: ({ label }: { label?: string }) => ({ label: label ?? '', destroy() {} }),
      createBindGroup(descriptor: { layout: Layout; entries: { resource: { buffer?: { label: string }; size?: number } }[] }) {
        const resource = descriptor.entries[0]!.resource;
        groups.push({ buffer: resource.buffer?.label ?? '', layout: descriptor.layout, size: resource.size ?? 0 });
        return {};
      },
      createTexture: () => ({ createView: () => ({}), destroy() {} }),
      createCommandEncoder: () => ({}),
      destroy() {},
    };
    return { device: device as unknown as GpuDeviceLike, pipelines, groups };
  }

  it('bind each uniform block at its full size, so WebGPU accepts the accessories\' pipelines', async () => {
    const fake = checkingDevice();
    const backend = await WebGpuBackend.create(fake.device, 'bgra8unorm');
    const canvas = { className: '', setAttribute() {}, getContext: () => null };
    backend.createSurface({ createElement: () => canvas } as unknown as Document);
    const accessoryGroup = fake.groups.find((group) => group.buffer === 'avatar accessories')!;
    expect(accessoryGroup.size).toBe(ACCESSORY_FLOATS * 4);
    expect(accessoryGroup.layout).toBe(fake.pipelines.find((pipeline) => pipeline.shader === 'avatar accessory')!.group);
    const bodyGroup = fake.groups.find((group) => group.buffer === 'avatar body')!;
    expect(bodyGroup.layout).toBe(fake.pipelines.find((pipeline) => pipeline.shader === 'avatar body')!.group);
    backend.dispose();
  });
});

describe('the view', () => {
  it('frames the silhouette for a hat and draws the accessories\' outlines on it', async () => {
    const { root, frames } = setup({ shape: 'cubo', backend: null, accessories: { head: { id: 'copa' }, neck: { id: 'bufanda' } } });
    expect(root.querySelector('.avatar-silhouette')!.getAttribute('viewBox')).toBe(silhouetteViewBox(avatarView('cubo', { head: { id: 'copa' }, neck: { id: 'bufanda' } })));
    await settle();
    // The outlines load with the first dressed face; the silhouette has them.
    expect(root.querySelectorAll('.avatar-outfit path')).toHaveLength(COPA.parts.length + BUFANDA.parts.length);
    expect(frames).toHaveLength(0);
  });

  it('fetches a worn accessory\'s mesh, then draws it in every exposure', async () => {
    const { root, frames, dress } = setup({ shape: 'cubo', accessories: { head: { id: 'copa' }, neck: { id: 'bufanda' } } });
    await settle();
    expect(dress.fetched.sort()).toEqual(['bufanda', 'copa']);
    expect(root.dataset.avatarBody).toBe('gpu');
    const last = frames.at(-1)!;
    expect(last.view).toEqual(avatarView('cubo', { head: { id: 'copa' }, neck: { id: 'bufanda' } }));
    expect(last.view).toEqual({ zoom: 0.983, drop: 1.16 }); // a little smaller than the hat alone: the scarf's tails
    expect(last.accessories!.map((a) => a.id)).toEqual(['copa', 'bufanda']);
    for (const a of last.accessories!) expect(a.poses).toHaveLength(last.exposures.length);
    expect(root.querySelector('.cube-face')!.getAttribute('style')).toContain('translate(0cqw, 1.16cqw) scale(0.983)');
  });

  it('rides a turn: the accessories\' poses are blurred with the body\'s', async () => {
    const { view, frames } = setup({ shape: 'cubo', accessories: { head: { id: 'corona' } } });
    await settle();
    view.draw(frame());
    view.setTarget('thinking', '•ᴗ•');
    for (let i = 0; i < 20; i++) view.draw(frame());
    const f = frames.at(-1)!;
    const offsets = new Set(f.accessories![0]!.poses.map((p) => p.offset.map((v) => v.toFixed(3)).join()));
    expect(offsets.size).toBeGreaterThan(1);
  });

  it('sways a hat through a turn, bends its pompom more than its crown, and settles after', async () => {
    const { view, frames } = setup({ shape: 'bola', accessories: { head: { id: 'gorro' }, neck: { id: 'pajarita' } } });
    await settle();
    view.draw(frame());
    expect(frames.at(-1)!.accessories!.every((a) => (a.flex ?? []).every((f) => f.matrix[0][0] === 1 && f.offset[0] === 0))).toBe(true);
    view.setTarget('thinking', '•ᴗ•');
    let most = 0, pompom = 0, crown = 0, bow = 0;
    for (let i = 0; i < 90; i++) {
      view.draw(frame());
      const [hat, tie] = frames.at(-1)!.accessories!;
      // The angle each part turns by: the pompom (flex 0.4 · 1.3 more about its pivot) the most.
      const angle = (m: Mat3) => Math.acos(Math.min(1, (m[0][0] + m[1][1] + m[2][2] - 1) / 2));
      const turns = hat!.flex!.map((f) => angle(f.matrix));
      if (turns[2]! > most) { most = turns[2]!; pompom = turns[2]!; crown = turns[0]!; bow = angle(tie!.flex![0]!.matrix); }
    }
    expect(most).toBeGreaterThan(0.01);
    expect(pompom).toBeGreaterThan(crown * 2);
    // The bow tie bends 0.12 of the sway: less than the crown's 0.4.
    expect(bow).toBeGreaterThan(0);
    expect(bow).toBeLessThan(crown);
    // Long after, with the head still, the springs have settled: no bend left to see.
    for (let i = 0; i < 400; i++) view.draw(frame());
    const settled = frames.at(-1)!.accessories![0]!.flex!.map((f) => Math.abs(f.offset[0]) + Math.abs(f.offset[2]));
    expect(Math.max(...settled)).toBeLessThan(0.05);
  });

  const unbent = (a: { flex?: readonly { matrix: Mat3; offset: readonly number[] }[] }) =>
    (a.flex ?? []).every((f) => maxDiff(f.matrix, IDENTITY) === 0 && f.offset.every((v) => v === 0));
  const swayOf = (view: unknown) => (view as { sway: { pose: { x: number; z: number } } }).sway.pose;

  it('starts another hat put on mid-sway unbent, the bow tie too', async () => {
    const { view, frames, dress } = setup({ shape: 'bola', accessories: { head: { id: 'gorro' }, neck: { id: 'pajarita' } } });
    await dress.loader.load('copa');
    await settle();
    view.draw(frame());
    view.setTarget('thinking', '•ᴗ•');
    for (let i = 0; i < 40 && Math.abs(swayOf(view).x) + Math.abs(swayOf(view).z) < 0.02; i++) view.draw(frame());
    expect(frames.at(-1)!.accessories!.some((a) => !unbent(a))).toBe(true);
    view.setAccessories({ head: { id: 'copa' }, neck: { id: 'pajarita' } });
    view.draw(frame());
    const now = frames.at(-1)!.accessories!;
    expect(now.map((a) => a.id)).toEqual(['copa', 'pajarita']);
    expect(now.every(unbent)).toBe(true);
    expect(swayOf(view)).toEqual({ x: 0, z: 0 });
  });

  it('sways nothing under reduced motion', async () => {
    const options = { shape: 'bola' as const, reduced: false, accessories: { head: { id: 'gorro' as const } } };
    const { view, frames } = setup(options);
    await settle();
    view.draw(frame());
    view.setTarget('thinking', '•ᴗ•');
    for (let i = 0; i < 30; i++) view.draw(frame());
    expect(Math.abs(swayOf(view).x) + Math.abs(swayOf(view).z)).toBeGreaterThan(1e-3);
    options.reduced = true;
    const drawn = frames.length;
    view.setTarget('listening', '•ᴗ•');
    for (let i = 0; i < 30; i++) {
      view.draw(frame());
      expect(swayOf(view)).toEqual({ x: 0, z: 0 });
    }
    for (const f of frames.slice(drawn)) for (const a of f.accessories ?? []) expect(unbent(a)).toBe(true);
  });

  it('stops forcing redraws once the sway has settled', async () => {
    const { view, frames } = setup({ shape: 'bola', accessories: { head: { id: 'gorro' } } });
    await settle();
    // paintBody(moments, motion, colour, force, sway): whether this frame draws whatever the drift's 30 fps
    const paint = vi.spyOn(view as unknown as { paintBody: (...args: unknown[]) => void }, 'paintBody');
    const forced = (from: number) => paint.mock.calls.slice(from).filter((c) => c[3] === true).length;
    view.draw(frame());
    view.setTarget('thinking', '•ᴗ•');
    while (view.rolls.rolling) view.draw(frame());
    // just after the turn lands the swinging hat forces every frame, and those that move it are drawn
    let calls = paint.mock.calls.length, drawn = frames.length;
    for (let i = 0; i < 10; i++) view.draw(frame());
    expect(forced(calls)).toBe(10);
    expect(frames.length - drawn).toBeGreaterThanOrEqual(8);
    // settled, with the head's drift alone: nothing forced, drawn at 30 fps at most
    for (let i = 0; i < 600; i++) view.draw(frame());
    expect((view as unknown as { sway: { swing: number } }).sway.swing).toBeLessThan(1e-3);
    calls = paint.mock.calls.length;
    drawn = frames.length;
    for (let i = 0; i < 60; i++) view.draw(frame());
    expect(forced(calls)).toBe(0);
    expect(frames.length - drawn).toBeLessThanOrEqual(31);
  });


  it('lags the hat\'s jiggle behind the body\'s: its own stretch is the turn\'s 0.07 earlier, × 1.4', async () => {
    const { view, frames } = setup({ shape: 'bola', shutterMs: 0, accessories: { head: { id: 'copa' } } });
    await settle();
    view.draw(frame());
    view.setTarget('thinking', '•ᴗ•');
    const copa = decodeAccessoryMesh(COPA);
    const plain = accessoryPose(copa, 'bola', IDENTITY, 1, null).matrix;
    // The height column over the width's, against the unstretched mount's: own^1.5 (L = diag(1/√own, own, 1/√own)).
    const aspect = (m: Mat3) => Math.hypot(m[0][1], m[1][1], m[2][1]) / Math.hypot(m[0][0], m[1][0], m[2][0]);
    let lagging = 0, checked = 0;
    for (let i = 0; i < 60; i++) {
      view.draw(frame());
      const turn = view.rolls.rolling;
      if (!turn) break;
      const p = Math.min(1, (view.rolls.now - turn.start) / turn.ms);
      const own = hatStretch(view.rolls.sample(hatLagProgress(p))!.stretch);
      const hat = frames.at(-1)!.accessories![0]!.poses[0]!.matrix;
      expect(aspect(hat) / aspect(plain)).toBeCloseTo(own ** 1.5, 4);
      checked++;
      if (Math.abs(own - view.rolls.sample(p)!.stretch) > 1e-3) lagging++;
    }
    expect(checked).toBeGreaterThan(30);
    expect(lagging).toBeGreaterThan(20);
  });

  it('a neck accessory alone keeps the framing; taking them off draws the bare body again', async () => {
    const { view, root, frames } = setup({ shape: 'bola', accessories: { neck: { id: 'pajarita' } } });
    await settle();
    expect(frames.at(-1)!.view).toEqual(avatarView('bola'));
    expect(root.querySelector('.avatar-silhouette')!.getAttribute('viewBox')).toBe(silhouetteViewBox(avatarView('bola')));
    view.setAccessories({});
    expect(frames.at(-1)!.accessories).toEqual([]);
    expect(root.querySelectorAll('.avatar-outfit path')).toHaveLength(0);
  });

  it('tints the outline with the body\'s colour when asked', async () => {
    const { root } = setup({ shape: 'bola', backend: null, accessories: { head: { id: 'gorro' }, tint: true } });
    await settle();
    expect(root.dataset.avatarBody).toBe('silhouette');
    const fills = [...root.querySelectorAll('.avatar-outfit path')].map((p) => p.getAttribute('fill'));
    expect(fills).toHaveLength(3);
    const own = setup({ shape: 'bola', backend: null, accessories: { head: { id: 'gorro' } } });
    await settle();
    expect([...own.root.querySelectorAll('.avatar-outfit path')].map((p) => p.getAttribute('fill'))).not.toEqual(fills);
  });

  it('draws the body without an accessory whose fetch failed while the loader backs off, then with it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const real = accessoryLoader().loader;
      let offline = true, asked = 0;
      const loader: AccessoryMeshLoader = {
        load: (id) => { asked++; return offline ? Promise.reject(new Error('offline')) : real.load(id); },
        get: (id) => (offline ? undefined : real.get(id)),
        retryIn: () => 5000,
      };
      const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); await vi.advanceTimersByTimeAsync(0); };
      const { root, frames } = setup({ shape: 'bola', accessoryLoader: loader, accessories: { head: { id: 'copa' } } });
      // The first load: the silhouette, with the hat's framing.
      expect(root.dataset.avatarBody).toBe('silhouette');
      await flush();
      expect(asked).toBe(1);
      // Failed: the body, bare and unzoomed, not the silhouette, during the backoff.
      expect(root.dataset.avatarBody).toBe('gpu');
      expect(frames.at(-1)!.accessories).toEqual([]);
      expect(frames.at(-1)!.view).toEqual(avatarView('bola'));
      expect(root.querySelector('.avatar-silhouette')!.getAttribute('viewBox')).toBe(silhouetteViewBox(avatarView('bola')));
      await vi.advanceTimersByTimeAsync(2000);
      expect(asked).toBe(1);
      // Asked again after the backoff, still failing: still the bare body.
      await vi.advanceTimersByTimeAsync(3000);
      await flush();
      expect(asked).toBe(2);
      expect(root.dataset.avatarBody).toBe('gpu');
      // Back online: the next try draws it.
      offline = false;
      await vi.advanceTimersByTimeAsync(5000);
      await flush();
      expect(asked).toBe(3);
      expect(frames.at(-1)!.accessories!.map((a) => a.id)).toEqual(['copa']);
      expect(frames.at(-1)!.view).toEqual(avatarView('bola', { head: { id: 'copa' } }));
    } finally {
      vi.useRealTimers();
    }
  });

  it('a hat changed while its module loads: the new one is drawn, the old one landing later changes nothing', async () => {
    const real = accessoryLoader().loader;
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    let landed = false;
    const loader: AccessoryMeshLoader = {
      load: (id) => (id === 'copa' ? held.then(() => real.load(id)).then((m) => { landed = true; return m; }) : real.load(id)),
      get: (id) => (id === 'copa' && !landed ? undefined : real.get(id)),
      retryIn: () => 0,
    };
    const { view, root, frames } = setup({ shape: 'cubo', accessoryLoader: loader, accessories: { head: { id: 'copa' }, neck: { id: 'pajarita' } } });
    await settle();
    expect(root.dataset.avatarBody).toBe('silhouette');
    view.setAccessories({ head: { id: 'gorro' }, neck: { id: 'pajarita' } });
    await settle();
    expect(root.dataset.avatarBody).toBe('gpu');
    expect(frames.at(-1)!.accessories!.map((a) => a.id)).toEqual(['gorro', 'pajarita']);
    const drawn = frames.length;
    release();
    await settle();
    expect(landed).toBe(true);
    expect(frames.slice(drawn).every((f) => f.accessories!.map((a) => a.id).join() === 'gorro,pajarita')).toBe(true);
    expect(frames.at(-1)!.accessories!.map((a) => a.id)).toEqual(['gorro', 'pajarita']);
  });

  it('leaves out, warned once, an accessory its loader lacks, and draws the body', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { root, frames } = setup({ shape: 'bola', accessoryLoader: accessoryLoader(['copa']).loader, accessories: { neck: { id: 'bufanda' } } });
    await settle();
    expect(root.dataset.avatarBody).toBe('gpu');
    expect(frames.at(-1)!.accessories).toEqual([]);
    expect(root.querySelectorAll('.avatar-outfit path')).toHaveLength(0);
    expect(warn).toHaveBeenCalledTimes(1);
    const none = setup({ shape: 'bola', accessoryLoader: null, accessories: { head: { id: 'copa' } } });
    await settle();
    expect(none.frames.at(-1)!.view).toEqual(avatarView('bola'));
    warn.mockRestore();
  });
});
