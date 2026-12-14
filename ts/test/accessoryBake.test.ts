import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { AVATAR_SHAPES, type AvatarShapeId } from '../src/core/avatarShapes.js';
import { AVATAR_ACCESSORY_TABLE } from '../src/core/avatarAccessories.js';
import { AVATAR_SHAPE_TABLE } from '../src/avatar/shapes.js';
import { FACE_LAYOUT } from '../src/cube/cubeDrawings.js';
import { FACE_WIDTH } from '../src/cube/cubeGeometry.js';
import { bytesFromBase64 } from '../src/avatar/meshCodec.js';
import {
  ACCESSORY_MOUNT_INTS, ACCESSORY_VERTEX_BYTES, mountInts, mountMatrix, mountOfInts, packAccessoryMounts, packAccessoryVertices,
  unpackAccessoryMounts, unpackAccessoryTriangles, unpackAccessoryVertices, type AccessoryBakeData, type AccessoryMount,
} from '../src/avatar/accessoryCodec.js';
import {
  ACCESSORY_EYE_BOX, ACCESSORY_WEAR, BODY_ACCESSORIES, BOX_PER_FACE_UNIT, TRACK_SHAPES, TRACK_STEPS, rollTrackPhase, type BodyAccessoryId,
  type TrackShapeId,
} from '../src/avatar/accessoryWear.js';
import { apply3, mul3, rotAxis3, type BuiltMesh, type M3, type V3 } from '../tools/accessoryBuild.js';
import {
  BOW_FLAT_ON_DEG, SEAT_SPECS, SINK_STEM, STAGE, blendMount, bodyOf, bowFacing, bowVisible, closedCheck, eyeOverlap, penetration, placed,
  rollMoments, sdfUnder, trackPose, trackPsi, type Body, type Mount,
} from '../tools/accessorySeat.js';
import {
  ACCESSORY_BAKE_COMMAND, ACCESSORY_BAKE_INPUTS, ACCESSORY_OUTPUT_PATHS, FLAT_TUCK, PACKAGE_ROOT, PENETRATION_SLACK, SCARF_SINK,
  TRIANGLE_BUDGET, accessoryBakeHash, accessoryOutputDifference, bakeAccessory, renderOutputs, type BakedAccessory,
} from '../tools/accessoryBakeOutputs.js';

/*
 * The accessory bake (docs/design.md, "Body accessories: baked anchors and tracks"). The committed
 * outputs, decoded, against the plan's checks: every part closed, the triangle budgets, no deeper in a
 * body than the accessory's sink, the tracks' ends the rest mount, clear of the eyes at rest and at every
 * moment of every roll, the bow never flat-on (on the pyramid, moved to a place that passes). Then the
 * format's round trip, the wear table against the shapes it repeats, and staleness: the outputs carry
 * the current bake's hash and are what a fresh bake writes (every accessory, about five seconds).
 */

const read = (path: string): string => readFileSync(join(PACKAGE_ROOT, path), 'utf8').replace(/\r\n/g, '\n');
const SLOW = 120_000;

const MODULES = new Map<BodyAccessoryId, AccessoryBakeData>();
const BODIES = new Map<AvatarShapeId, Body>();
beforeAll(async () => {
  for (const id of BODY_ACCESSORIES) MODULES.set(id, ((await import(`../src/avatar/accessories/${id}.ts`)) as { ACCESSORY: AccessoryBakeData }).ACCESSORY);
  for (const id of AVATAR_SHAPES) BODIES.set(id, bodyOf(id));
});

/** A committed vertex set as the bake's mesh type (stage units). */
function meshOf(data: AccessoryBakeData, vertices: string): BuiltMesh {
  const v = unpackAccessoryVertices(bytesFromBase64(vertices));
  return {
    pos: Array.from(v.positions, (x) => x * STAGE), nrm: Array.from(v.normals), part: Array.from(v.parts),
    tri: Array.from(unpackAccessoryTriangles(bytesFromBase64(data.tri))),
    parts: data.parts.map((p) => ({ name: p.name, role: p.role })),
  };
}
/** A committed mount as the bake's (stage units). */
const mountOf = (m: AccessoryMount): Mount => ({ p: m.p.map((x) => x * STAGE) as V3, O: mountMatrix(m) as M3, s: [m.s[0], m.s[1], m.s[0]] });

/** A committed accessory's seat on a body: at rest, or at a track sample [axis][k]. */
function seatOf(data: AccessoryBakeData, shape: AvatarShapeId, sample?: [number, number]): { mesh: BuiltMesh; mount: Mount | null } {
  const index = sample ? sample[0] * (TRACK_STEPS + 1) + sample[1] : 0;
  if (data.placement === 'mount') {
    const mounts = unpackAccessoryMounts(bytesFromBase64(sample ? data.tracks[shape as TrackShapeId] : data.mounts));
    return { mesh: meshOf(data, data.data), mount: mountOf(mounts[sample ? index : AVATAR_SHAPES.indexOf(shape)]!) };
  }
  if (!sample) return { mesh: meshOf(data, data.shapes[shape]), mount: null };
  const all = bytesFromBase64(data.tracks[shape as TrackShapeId]), size = data.vertices * ACCESSORY_VERTEX_BYTES;
  const v = unpackAccessoryVertices(all.subarray(index * size, (index + 1) * size));
  const mesh = meshOf(data, data.shapes[shape]);
  return { mesh: { ...mesh, pos: Array.from(v.positions, (x) => x * STAGE), nrm: Array.from(v.normals) }, mount: null };
}

/** How deep each accessory may go into a body (stage units). */
const sinkOf = (id: BodyAccessoryId): number => {
  const spec = SEAT_SPECS[id];
  return spec.kind === 'hat' ? spec.hat.sink : spec.kind === 'sprout' ? SINK_STEM : spec.kind === 'scarf' ? SCARF_SINK : FLAT_TUCK[id as 'lazo' | 'pajarita'];
};

/** The C source's own count for an accessory: its comment line. */
const cTriangles = (id: BodyAccessoryId, level: 'watch' | 'web'): number => {
  const found = read(ACCESSORY_OUTPUT_PATHS.c(level)).match(new RegExp(`/\\* ── ${id}: (\\d+) triangles`));
  return Number(found?.[1]);
};

// ── The format ─────────────────────────────────────────────────────────────────────────────────

describe('the format', () => {
  it('vertices round-trip within half a step, normals within the octahedral snorm8 error', () => {
    const pos = [1.25, -30.5, 63.99, 0, 0, -0.001], nrm = [0, 1, 0, 0.6, 0, -0.8], parts = [0, 3];
    const back = unpackAccessoryVertices(packAccessoryVertices(pos, nrm, parts));
    back.positions.forEach((v, i) => expect(Math.abs(v - pos[i]!)).toBeLessThanOrEqual(0.5 / 512 + 1e-7));
    back.normals.forEach((v, i) => expect(Math.abs(v - nrm[i]!)).toBeLessThan(0.02));
    expect(Array.from(back.parts)).toEqual(parts);
  });

  it('a mount keeps its integers through pack and unpack, w ≥ 0', () => {
    const m: AccessoryMount = { p: [1.5, -40.25, 12], q: [-0.5, 0.5, 0.5, 0.5], s: [1.08, 0.94] };
    const ints = mountInts(m);
    expect(ints).toHaveLength(ACCESSORY_MOUNT_INTS);
    expect(ints[3]).toBeGreaterThanOrEqual(0);
    expect(mountInts(unpackAccessoryMounts(packAccessoryMounts([m]))[0]!)).toEqual(ints);
    expect(mountInts(mountOfInts(ints))).toEqual(ints);
  });
});

// ── The wear table ─────────────────────────────────────────────────────────────────────────────

describe('the wear table', () => {
  it('repeats the shapes\' rest poses where it leans on them (cojín, gota) exactly', () => {
    const Y: V3 = [0, 1, 0];
    expect(ACCESSORY_WEAR.cojin.up).toEqual(apply3(AVATAR_SHAPE_TABLE.cojin.rest as M3, Y).map((v) => expect.closeTo(v, 12)));
    const g = apply3(AVATAR_SHAPE_TABLE.gota.rest as M3, Y), up = ACCESSORY_WEAR.gota.up;
    // Gota's up is its rest up nudged towards the viewer, in the plane of the two.
    expect(up[0] / up[1]).toBeCloseTo(g[0] / g[1], 12);
    expect(Math.hypot(...up)).toBeCloseTo(1, 12);
  });

  it('the eye box is FACE_LAYOUT\'s eyes, and a face unit is FACE_WIDTH hundredths of a box unit', () => {
    expect([ACCESSORY_EYE_BOX.eyeX, ACCESSORY_EYE_BOX.eyeY]).toEqual([FACE_LAYOUT.eyeX, FACE_LAYOUT.eyeY]);
    expect(ACCESSORY_EYE_BOX.half).toBeCloseTo(11 * FACE_LAYOUT.eyeScale, 12);
    expect(BOX_PER_FACE_UNIT).toBeCloseTo(FACE_WIDTH / 100, 12);
  });

  it('every body accessory is in the catalogue with its slot, in catalogue order', () => {
    for (const id of BODY_ACCESSORIES) expect(['head', 'neck']).toContain(AVATAR_ACCESSORY_TABLE[id].slot);
  });

  it.each(TRACK_SHAPES)('%s: a roll lands on its tracks, from every base the rolls reach', (shape) => {
    // A roll turns the body base · R(axis, angle · ease), base = rest · (a quarter turn of the body); with
    // no tip that is the body rest · R(e_j, ψ) of its track (the body's quarter-turn symmetry), seen
    // through its distance field at a few points.
    const body = BODIES.get(shape)!, rest = body.rest, E: V3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const bases = [rest, ...E.map((e) => mul3(rest, rotAxis3(e, Math.PI / 2)))];
    for (const base of bases) for (const axis of E) for (const angle of [Math.PI / 2, -Math.PI / 2, Math.PI]) for (const q of [0.13, 0.5, 0.81]) {
      const ease = q * q * (3 - 2 * q), phase = rollTrackPhase(rest, base, axis, angle, ease, q);
      expect(phase.tip.flat().map((v) => Math.round(v * 1e12) / 1e12 + 0)).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
      const f = sdfUnder(body, mul3(base, rotAxis3(axis, angle * ease))), g = sdfUnder(body, trackPose(body, phase.axis, phase.at * Math.PI / 2 / TRACK_STEPS));
      for (const p of [[0.1, 0.2, 0.05], [-0.2, 0.05, 0.1], [0.03, -0.25, -0.1], [0.15, -0.1, 0.2]] as V3[]) expect(g(p)).toBeCloseTo(f(p), 6);
    }
  });
});

// ── The committed outputs ──────────────────────────────────────────────────────────────────────

describe('the committed accessories', () => {
  it.each(BODY_ACCESSORIES)('%s: every part closed, on every body (the scarf) or in its own frame', (id) => {
    const data = MODULES.get(id)!;
    const meshes = data.placement === 'mount' ? [meshOf(data, data.data)] : AVATAR_SHAPES.map((s) => meshOf(data, data.shapes[s]));
    for (const mesh of meshes) expect(closedCheck(mesh).problem).toBeNull();
  });

  it('the closure check finds a hole and a flipped triangle', () => {
    const data = MODULES.get('copa')!, mesh = seatOf(data, 'bola').mesh;
    expect(closedCheck({ ...mesh, tri: mesh.tri.slice(3) }).closed).toBe(false);
    const flipped = [...mesh.tri]; [flipped[1], flipped[2]] = [flipped[2]!, flipped[1]!];
    expect(closedCheck({ ...mesh, tri: flipped }).closed).toBe(false);
  });

  it.each(BODY_ACCESSORIES)('%s: within its triangle budget at both levels', (id) => {
    const slot = AVATAR_ACCESSORY_TABLE[id].slot as 'head' | 'neck';
    expect(MODULES.get(id)!.triangles).toBe(cTriangles(id, 'web'));
    expect(cTriangles(id, 'web')).toBeLessThanOrEqual(TRIANGLE_BUDGET.web[slot]);
    expect(cTriangles(id, 'watch')).toBeLessThanOrEqual(TRIANGLE_BUDGET.watch[slot]);
  });

  it.each(BODY_ACCESSORIES)('%s: no deeper than its sink and clear of the eyes, at rest on every body and at every track sample', (id) => {
    const data = MODULES.get(id)!, allowed = sinkOf(id) + PENETRATION_SLACK;
    for (const shape of AVATAR_SHAPES) {
      const body = BODIES.get(shape)!;
      const poses: Array<{ B: M3; sample?: [number, number] }> = [{ B: body.rest }];
      if ((TRACK_SHAPES as readonly string[]).includes(shape)) {
        for (const j of [0, 1, 2]) for (let k = 0; k <= TRACK_STEPS; k++) poses.push({ B: trackPose(body, j, trackPsi(k)), sample: [j, k] });
      }
      for (const { B, sample } of poses) {
        const { mesh, mount } = seatOf(data, shape, sample), f = sdfUnder(body, B), what = `${shape} ${sample ? `track ${sample.join('.')}` : 'rest'}`;
        expect(penetration(mesh, mount, f), what).toBeLessThanOrEqual(allowed);
        expect(eyeOverlap(placed(mesh, mount), mesh.tri, body, f), what).toBe(0);
      }
    }
  });

  it.each(BODY_ACCESSORIES)('%s: each track starts and ends on the rest mount', (id) => {
    const data = MODULES.get(id)!;
    for (const shape of TRACK_SHAPES) {
      const all = bytesFromBase64(data.tracks[shape]);
      const per = data.placement === 'mount' ? ACCESSORY_MOUNT_INTS * 2 : data.vertices * ACCESSORY_VERTEX_BYTES;
      const rest = data.placement === 'mount'
        ? bytesFromBase64(data.mounts).subarray(AVATAR_SHAPES.indexOf(shape) * per, (AVATAR_SHAPES.indexOf(shape) + 1) * per)
        : bytesFromBase64(data.shapes[shape]);
      expect(all.length).toBe(3 * (TRACK_STEPS + 1) * per);
      for (const j of [0, 1, 2]) for (const k of [0, TRACK_STEPS]) {
        const at = (j * (TRACK_STEPS + 1) + k) * per;
        expect(Array.from(all.subarray(at, at + per)), `${shape} axis ${j} sample ${k}`).toEqual(Array.from(rest));
      }
    }
  });

  it.each(BODY_ACCESSORIES)('%s: clear of the eyes at every moment of every roll of cubo and cojín', (id) => {
    const data = MODULES.get(id)!;
    for (const shape of TRACK_SHAPES) {
      const body = BODIES.get(shape)!, seats = [0, 1, 2].map((j) => Array.from({ length: TRACK_STEPS + 1 }, (_, k) => seatOf(data, shape, [j, k])));
      for (const mo of rollMoments(body)) {
        const k = Math.floor(mo.at), t = mo.at - k, a = seats[mo.j]![k]!, b = seats[mo.j]![Math.min(k + 1, TRACK_STEPS)]!;
        const B = trackPose(body, mo.j, mo.at * Math.PI / 2 / TRACK_STEPS), f = sdfUnder(body, mul3(mo.tip, B));
        const mesh = a.mount ? a.mesh : { ...a.mesh, pos: a.mesh.pos.map((v, i) => v + (b.mesh.pos[i]! - v) * t) };
        const mount = a.mount ? blendMount(a.mount, b.mount!, t) : null;
        expect(eyeOverlap(placed(mesh, mount, mo.tip), mesh.tri, body, f), `${shape} roll ${mo.angle.toFixed(2)} about ${mo.j}, q ${mo.q}`).toBe(0);
      }
    }
  }, SLOW);

  it('the bow is never flat-on, and is visible, on every body', () => {
    const data = MODULES.get('lazo')!;
    for (const shape of AVATAR_SHAPES) {
      const { mount } = seatOf(data, shape), f = sdfUnder(BODIES.get(shape)!, BODIES.get(shape)!.rest);
      expect(bowFacing(mount!), shape).toBeGreaterThanOrEqual(BOW_FLAT_ON_DEG);
      expect(bowVisible(mount!, f), shape).toBe(true);
    }
  });

  it('on the pyramid the bow takes one of the pyramid\'s own places (a ridge), off its face', () => {
    const lazo = bakeAccessory('lazo');
    expect(['side ridge', 'top ridge']).toContain(lazo.bowPlace.get('piramide'));
    expect(ACCESSORY_WEAR.piramide.bow?.map((b) => b.name)).toEqual(['side ridge', 'top ridge']);
  }, SLOW);
});

// ── Staleness ──────────────────────────────────────────────────────────────────────────────────

describe('the outputs are the bake\'s', () => {
  const hash = accessoryBakeHash();
  const outputs = [
    ...BODY_ACCESSORIES.map(ACCESSORY_OUTPUT_PATHS.web), ACCESSORY_OUTPUT_PATHS.silhouettes,
    ACCESSORY_OUTPUT_PATHS.c('watch'), ACCESSORY_OUTPUT_PATHS.c('web'), ACCESSORY_OUTPUT_PATHS.cHeader,
  ];

  it.each(outputs)('%s carries the current bake\'s hash', (path) => {
    const found = read(path).match(/\* bake ([0-9a-f]{16})/)?.[1];
    expect(found, `${path} is stale: run \`${ACCESSORY_BAKE_COMMAND}\` in ts/ and commit the outputs`).toBe(hash);
  });

  it('.gitattributes keeps every input and output LF, and marks the outputs generated', () => {
    const rules = read('../.gitattributes').split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('#'))
      .map((line) => { const [pattern, ...attrs] = line.split(/\s+/); return { pattern: pattern!, attrs }; });
    const glob = (pattern: string): RegExp => {
      const body = pattern.split('**').map((part) => part.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')).join('.*');
      return new RegExp(`^${body}$`);
    };
    const attrsOf = (path: string): string[] => rules.filter((rule) => glob(rule.pattern).test(path)).flatMap((rule) => rule.attrs);
    const repoPath = (path: string): string => path.startsWith('../') ? path.slice(3) : `ts/${path}`;
    for (const path of ACCESSORY_BAKE_INPUTS) expect(attrsOf(repoPath(path)), path).toContain('eol=lf');
    for (const path of outputs) {
      expect(attrsOf(repoPath(path)), path).toContain('eol=lf');
      expect(attrsOf(repoPath(path)), path).toContain('linguist-generated=true');
    }
  });

  // A fresh bake of every accessory (a hat and the scarf among them, on all 14 bodies): what is
  // committed, but for a baked integer one rounding step away on another machine.
  let fresh: { baked: BakedAccessory[]; outputs: Map<string, string> };
  beforeAll(() => {
    const baked = BODY_ACCESSORIES.map(bakeAccessory);
    fresh = { baked, outputs: renderOutputs(baked, hash).outputs };
  }, SLOW);

  it('a fresh bake passes every check', () => {
    expect(fresh.baked.flatMap((acc) => acc.failures)).toEqual([]);
  });

  it.each(outputs)('%s is what a fresh bake writes', (path) => {
    expect(accessoryOutputDifference(read(path), fresh.outputs.get(path)!)).toBeNull();
  });

  it('the comparison sees a baked integer two steps off, and a changed line', () => {
    const path = ACCESSORY_OUTPUT_PATHS.c('watch'), text = fresh.outputs.get(path)!;
    const at = text.indexOf('static const int16_t POS_');
    const first = text.slice(at).search(/\{\s*-?\d/) + at, numberAt = first + text.slice(first).search(/-?\d/);
    const end = text.indexOf(',', numberAt), value = Number(text.slice(numberAt, end));
    const nudged = (by: number): string => `${text.slice(0, numberAt)}${value + by}${text.slice(end)}`;
    expect(accessoryOutputDifference(nudged(1), text)).toBeNull();
    expect(accessoryOutputDifference(nudged(2), text)).not.toBeNull();
    expect(accessoryOutputDifference(text.replace('copa', 'copas'), text)).not.toBeNull();
  });
});
