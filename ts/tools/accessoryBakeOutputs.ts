import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AVATAR_ACCESSORIES, AVATAR_ACCESSORY_TABLE } from '../src/core/avatarAccessories.js';
import { AVATAR_SHAPES, type AvatarShapeId } from '../src/core/avatarShapes.js';
import { BODY_ACCESSORIES, TRACK_SHAPES, TRACK_STEPS, type BodyAccessoryId, type TrackShapeId } from '../src/avatar/accessoryWear.js';
import {
  ACCESSORY_MOUNT_INTS, ACCESSORY_POS_ONE, ACCESSORY_VERTEX_BYTES, mountInts, mountMatrix, mountOfInts, packAccessoryMounts,
  packAccessoryTriangles, packAccessoryVertices, type AccessoryMount,
} from '../src/avatar/accessoryCodec.js';
import { base64FromBytes, bytesFromBase64, octDecode } from '../src/avatar/meshCodec.js';
import { BUILDERS, LODS, PART_ROLES, add3, mul3, scl3, type BuiltMesh, type Lod, type M3, type V3 } from './accessoryBuild.js';
import {
  BOW_FLAT_ON_DEG, OWN_BOW, SEAT_SPECS, SINK_STEM, STAGE, blendMount, bodyOf, bowFacing, bowVisible, closedCheck, eyeOverlap,
  mountFor, penetration, placed, quatOf, rollMoments, sdfUnder, trackPose, trackPsi, type Body, type BowPlace, type Mount,
} from './accessorySeat.js';

/*
 * The accessory bake (docs/design.md, "Body accessories: baked anchors and tracks"): every body accessory
 * seated on every body, checked, and rendered as text so the CLI (`accessory-bake.ts`) can write it and
 * the tests can compare it. Separate from the body bake (`avatarBakeOutputs.ts`): its own inputs, its own
 * hash, and nothing of the body bake's inputs changes, so the 14 body meshes never restamp for it.
 *
 * What it writes:
 * - the web: `src/avatar/accessories/<id>.ts`, one module per body accessory, the web level of detail
 *   (format: `src/avatar/accessoryCodec.ts`): its parts, triangles and vertices, its mount on each body and
 *   the roll tracks; the scarf, built on each body in place, has a vertex set per body and per track sample;
 * - the rest outlines: `src/avatar/accessorySilhouettes.ts`, an SVG path per body, accessory and part;
 * - C: `../c/src/mc_mesh_accessories_l3.c` (the watch's level of detail), `_l4.c` (the desktop library's,
 *   the web's) and their header `../c/src/mc_mesh_accessories.h`. The same integers as the web.
 *
 * And what it checks, failing the bake: every mesh closed (`closedCheck`); each level within its
 * triangle budget; how deep an accessory's outside goes into a body within its sink; a track's ends (the
 * body a quarter turn on is the same body) the rest mount; no accessory over an eye, at rest and at every
 * moment of every roll; the bow never flat-on to the viewer.
 */

export const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** The files whose bytes decide the outputs, relative to the package. */
export const ACCESSORY_BAKE_INPUTS = [
  'src/core/avatarShapes.ts', 'src/core/avatarAccessories.ts', 'src/core/avatarFraming.ts', 'src/avatar/shapes.ts', 'src/avatar/accessoryWear.ts',
  'src/avatar/accessoryCodec.ts', 'src/avatar/meshCodec.ts', 'src/cube/cubeMatrix.ts', 'src/cube/cubeGeometry.ts', 'src/cube/accessoryMount.ts',
  'tools/accessoryBuild.ts', 'tools/accessorySeat.ts', 'tools/accessoryBakeOutputs.ts',
] as const;

export const ACCESSORY_BAKE_COMMAND = 'pnpm bake:accessories';

/** The bake's hash: sha-256 over the inputs' names and text (CRLF read as LF), its first 16 hex digits. */
export function accessoryBakeHash(root = PACKAGE_ROOT): string {
  const hash = createHash('sha256');
  for (const file of ACCESSORY_BAKE_INPUTS) {
    hash.update(`${file}\n`).update(readFileSync(join(root, file), 'utf8').replace(/\r\n/g, '\n')).update('\n');
  }
  return hash.digest('hex').slice(0, 16);
}

/** Output paths, relative to the package (`ts/`). */
export const ACCESSORY_OUTPUT_PATHS = {
  web: (id: BodyAccessoryId) => `src/avatar/accessories/${id}.ts`,
  silhouettes: 'src/avatar/accessorySilhouettes.ts',
  c: (lod: Lod) => `../c/src/mc_mesh_accessories_l${C_LEVEL[lod]}.c`,
  cHeader: '../c/src/mc_mesh_accessories.h',
} as const;

/** The C file of each level of detail: the watch's is the body meshes' level 3, the web's level 4. */
export const C_LEVEL: Readonly<Record<Lod, 3 | 4>> = { watch: 3, web: 4 };

/** The triangle budget of each level of detail, by slot. */
export const TRIANGLE_BUDGET: Readonly<Record<Lod, Readonly<Record<'head' | 'neck', number>>>> = {
  watch: { head: 200, neck: 250 },
  web: { head: 2000, neck: 1000 },
};

// ── Baking ─────────────────────────────────────────────────────────────────────────────────────

/** How far a hat may be lifted off a body to clear the eyes (stage units: 4 box units). */
export const MAX_LIFT = 0.04;
/** The lift's step, and the margin the eye boxes grow by while lifting (face units), so that rounding
 *  the mount to int16 never puts it back over an eye. */
export const LIFT_STEP = 0.001;
export const LIFT_MARGIN = 0.4;
/** Two seats that should be the same (a track's ends and the rest mount) may differ by this much
 *  (stage units, radians) before the bake calls it a failure: the searches' last steps. */
export const ENDPOINT_TOLERANCE = 1e-4;
/** How much deeper than its sink an accessory's outside may go: the contact rings are sampled at 16
 *  points, a crown or a brim has more corners between them. */
export const PENETRATION_SLACK = 0.002;
/** The bow and the bow tie lie flat on a curved body: the tips of their wings dip in by the surface's
 *  sag under them (stage units). */
export const FLAT_TUCK: Readonly<Record<'lazo' | 'pajarita', number>> = { lazo: 0.02, pajarita: 0.006 };
/** The scarf's band sits half its thickness into the neck (the prototype's `ht / 2`). */
export const SCARF_SINK = 0.0105;

export interface Seat {
  /** Mounted accessories: the mount (rounded to the format). */
  mount?: Mount;
  /** In place (the scarf): the mesh per level of detail. */
  geo?: Record<Lod, BuiltMesh>;
}

export interface BakedAccessory {
  id: BodyAccessoryId;
  /** The accessory's own mesh per level (in place: the first body's, for its topology and parts). */
  meshes: Record<Lod, BuiltMesh>;
  inPlace: boolean;
  rest: Map<AvatarShapeId, Seat>;
  /** For the bodies that roll: [axis][sample 0…TRACK_STEPS]. */
  tracks: Map<TrackShapeId, Seat[][]>;
  /** The bow's place on each body, where it is not its own. */
  bowPlace: Map<AvatarShapeId, string>;
  /** How far each body's hat was lifted to clear the eyes: at rest, and the most along its tracks (box units). */
  lifts: Map<AvatarShapeId, { rest: number; track: number }>;
  /** Measurements for the log, and what fails the bake. */
  report: string[];
  failures: string[];
}

let BODIES: Map<AvatarShapeId, Body> | null = null;
/** Every body, once (`bodyOf`: about a tenth of a second each). */
export function bodies(): Map<AvatarShapeId, Body> {
  BODIES ??= new Map(AVATAR_SHAPES.map((id) => [id, bodyOf(id)]));
  return BODIES;
}

/** A mount as the format stores it: rounded and read back. */
export function rounded(m: Mount): Mount {
  const back = mountOfInts(mountInts(toAccessoryMount(m)));
  return { p: scl3(back.p, STAGE * 1) as V3, O: mountMatrix(back) as M3, s: [back.s[0], back.s[1], back.s[0]] };
}

/** A seated mount in the format's units (box units). */
export function toAccessoryMount(m: Mount): AccessoryMount {
  return { p: scl3(m.p, 1 / STAGE) as unknown as [number, number, number], q: quatOf(m.O), s: [m.s[0], m.s[1]] };
}

const lift = (m: Mount, by: number): Mount => ({ ...m, p: add3(m.p, scl3([m.O[0][1], m.O[1][1], m.O[2][1]], by)) });

/** Whether an accessory clears the eyes on a body: every level's triangles, the mount, an extra frame. */
function clearsEyes(meshes: Record<Lod, BuiltMesh>, m: Mount | null, body: Body, B: M3, frame: M3 | null, grow: number): boolean {
  const f = sdfUnder(body, frame ? mul3(frame, B) : B);
  return LODS.every((lod) => eyeOverlap(placed(meshes[lod], m, frame), meshes[lod].tri, body, f, grow) === 0);
}

const angleBetween = (A: M3, B: M3): number => {
  const tr = [0, 1, 2].reduce((s, i) => s + [0, 1, 2].reduce((t, k) => t + A[k]![i]! * B[k]![i]!, 0), 0);
  return Math.acos(Math.min(1, Math.max(-1, (tr - 1) / 2)));
};

/** Seats one body accessory on every body, with its tracks, and runs the checks. */
export function bakeAccessory(id: BodyAccessoryId): BakedAccessory {
  const spec = SEAT_SPECS[id], slot = AVATAR_ACCESSORY_TABLE[id].slot as 'head' | 'neck', all = bodies();
  const inPlace = spec.kind === 'scarf';
  const out: BakedAccessory = {
    id, inPlace, meshes: { web: null!, watch: null! }, rest: new Map(), tracks: new Map(), bowPlace: new Map(), lifts: new Map(), report: [], failures: [],
  };
  const fail = (text: string): void => { out.failures.push(`${id}: ${text}`); };
  const liftable = spec.kind === 'hat' || spec.kind === 'sprout', flat = spec.kind === 'bow' || spec.kind === 'bowtie';
  const own = !inPlace ? { web: BUILDERS[id as keyof typeof BUILDERS]('web'), watch: BUILDERS[id as keyof typeof BUILDERS]('watch') } : null;
  const geoOf = (body: Body, B: M3): Record<Lod, BuiltMesh> =>
    ({ web: (mountFor(id, body, B, 'web') as { geo: BuiltMesh }).geo, watch: (mountFor(id, body, B, 'watch') as { geo: BuiltMesh }).geo });

  /** The prototype's seat; a bow slid `slide` more steps up from its place; a flat one ridden out where
   *  the surface under it falls away (a cube's edge mid-roll) until its wings tuck in no deeper than
   *  FLAT_TUCK; a hat or the sprout lifted along its axis until it clears the eyes. */
  const seatOwn = (body: Body, B: M3, place: BowPlace, slide = 0): { mount: Mount; lifted: number } => {
    const clears = (m: Mount): boolean => clearsEyes(own!, m, body, B, null, LIFT_MARGIN);
    const at = slide ? { ...place, ang: place.ang - slide * BOW_SLIDE } : place;
    let mount = (mountFor(id, body, B, 'web', at, spec.kind === 'bow' ? clears : undefined) as { mount: Mount }).mount;
    if (flat) {
      const f = sdfUnder(body, B), tuck = FLAT_TUCK[id as 'lazo' | 'pajarita'], z: V3 = [mount.O[0][2], mount.O[1][2], mount.O[2][2]];
      for (let k = 0; k < 200 && LODS.some((lod) => penetration(own![lod], mount, f) > tuck); k++) mount = { ...mount, p: add3(mount.p, scl3(z, 0.0005)) };
    }
    let lifted = 0;
    if (liftable) while (!clears(mount) && lifted < MAX_LIFT) { mount = lift(mount, LIFT_STEP); lifted += LIFT_STEP; }
    return { mount, lifted };
  };

  for (const shape of AVATAR_SHAPES) {
    const body = all.get(shape)!, rest = body.rest;
    // At rest: the bow takes the first of its places that passes.
    let seat: Seat;
    let place: BowPlace = OWN_BOW;
    if (own) {
      let seated = seatOwn(body, rest, OWN_BOW);
      if (spec.kind === 'bow') {
        const f = sdfUnder(body, rest);
        const passes = (m: Mount): boolean => bowFacing(m) >= BOW_FLAT_ON_DEG && bowVisible(m, f) && clearsEyes(own, m, body, rest, null, LIFT_MARGIN);
        const found = [OWN_BOW, ...(body.wear.bow ?? [])].map((p) => ({ p, s: seatOwn(body, rest, p) })).find(({ s: c }) => passes(c.mount));
        if (found) { place = found.p; seated = found.s; if (place !== OWN_BOW) out.bowPlace.set(shape, place.name); }
        else fail(`${shape}: no place for the bow passes (facing ${bowFacing(seated.mount).toFixed(1)}°)`);
      }
      seat = { mount: rounded(seated.mount) };
      out.lifts.set(shape, { rest: seated.lifted / STAGE, track: 0 });
    } else {
      seat = { geo: geoOf(body, rest) };
    }
    out.rest.set(shape, seat);

    // The tracks: the body turned about each rest axis, a sample every eighth of a quarter.
    if (!(TRACK_SHAPES as readonly string[]).includes(shape)) continue;
    const tracks: Seat[][] = [], slides: number[][] = [];
    let endpointError = 0;
    for (const j of [0, 1, 2]) {
      const row: Seat[] = [];
      for (let k = 0; k <= TRACK_STEPS; k++) {
        const B = trackPose(body, j, trackPsi(k));
        if (k === 0 || k === TRACK_STEPS) {
          // The same body as at rest: the seat must come out the same.
          if (own) {
            const m = seatOwn(body, B, place).mount, r = seatOwn(body, rest, place).mount;
            endpointError = Math.max(endpointError, Math.hypot(...m.p.map((v, i) => v - r.p[i]!)), angleBetween(m.O, r.O), ...m.s.map((v, i) => Math.abs(v - r.s[i]!)));
          } else {
            const geo = geoOf(body, B);
            for (const lod of LODS) {
              const a = geo[lod].pos, b = seat.geo![lod].pos;
              for (let i = 0; i < a.length; i++) endpointError = Math.max(endpointError, Math.abs(a[i]! - b[i]!));
            }
          }
          row.push(seat);
        } else row.push(own ? { mount: seatOwn(body, B, place).mount } : { geo: geoOf(body, B) });
      }
      tracks.push(row);
      slides.push(row.map(() => 0));
    }
    if (endpointError > ENDPOINT_TOLERANCE) fail(`${shape}: a track's end is ${endpointError.toExponential(2)} from the rest seat (the body a quarter turn on is the same body)`);
    out.report.push(`${shape} track ends ${endpointError.toExponential(1)} from rest`);

    // Walk every roll. Where a hat or the sprout crosses an eye between two samples, lift both (the ends
    // are the rest mount: lifting one lifts the rest mount and every track's ends); where the bow does,
    // slide the inner ones further up.
    if (own && (liftable || spec.kind === 'bow')) {
      const moments = rollMoments(body);
      let rounds = 0;
      for (; rounds < 400; rounds++) {
        const bad = new Set<string>();
        for (const mo of moments) {
          const k = Math.floor(mo.at), t = mo.at - k, a = tracks[mo.j]![k]!.mount!, b = tracks[mo.j]![k + 1]!.mount!;
          const B = trackPose(body, mo.j, mo.at * Math.PI / 2 / TRACK_STEPS);
          if (!clearsEyes(own, blendMount(a, b, t), body, B, mo.tip, LIFT_MARGIN)) { bad.add(`${mo.j}:${k}`); bad.add(`${mo.j}:${k + 1}`); }
        }
        if (bad.size === 0) break;
        let restToo = false;
        for (const key of bad) {
          const [j, k] = key.split(':').map(Number) as [number, number];
          if (k === 0 || k === TRACK_STEPS) { restToo = true; continue; }
          if (liftable) tracks[j]![k] = { mount: lift(tracks[j]![k]!.mount!, LIFT_STEP) };
          else { slides[j]![k]! += 1; tracks[j]![k] = { mount: seatOwn(body, trackPose(body, j, trackPsi(k)), place, slides[j]![k]!).mount }; }
        }
        if (restToo) {
          if (!liftable) break;
          seat = { mount: rounded(lift(seat.mount!, LIFT_STEP)) };
          out.rest.set(shape, seat);
          out.lifts.get(shape)!.rest += LIFT_STEP / STAGE;
          for (const row of tracks) { row[0] = seat; row[TRACK_STEPS] = seat; }
        }
      }
      if (rounds === 400) fail(`${shape}: could not move it clear of the eyes along the rolls`);
    }
    // Round the samples to the format; note the most any sample was lifted (box units).
    if (own) {
      let most = out.lifts.get(shape)!.rest;
      for (const [j, row] of tracks.entries()) {
        for (let k = 1; k < TRACK_STEPS; k++) {
          const m = row[k]!.mount!, raw = (mountFor(id, body, trackPose(body, j, trackPsi(k)), 'web', place) as { mount: Mount }).mount;
          if (liftable) most = Math.max(most, ((m.p[0] - raw.p[0]) * m.O[0][1] + (m.p[1] - raw.p[1]) * m.O[1][1] + (m.p[2] - raw.p[2]) * m.O[2][1]) / STAGE);
          row[k] = { mount: rounded(m) };
        }
      }
      out.lifts.get(shape)!.track = most;
      const slid = slides.flat().reduce((s, v) => Math.max(s, v), 0);
      if (slid > 0) out.report.push(`${shape}: the bow slid up to ${slid} more steps along its tracks`);
    }
    out.tracks.set(shape as TrackShapeId, tracks);
  }

  out.meshes = own ?? out.rest.get(AVATAR_SHAPES[0])!.geo!;
  checkAccessory(out, slot);
  return out;
}

/** How far each extra step slides the bow up its body (radians). */
export const BOW_SLIDE = 4 * Math.PI / 180;

/** The checks on what will be written (the rounded mounts). */
function checkAccessory(acc: BakedAccessory, slot: 'head' | 'neck'): void {
  const fail = (text: string): void => { acc.failures.push(`${acc.id}: ${text}`); };
  const spec = SEAT_SPECS[acc.id], all = bodies();
  // Closed, within budget, per level.
  for (const lod of LODS) {
    const meshes = acc.inPlace ? [...acc.rest.values()].map((s) => s.geo![lod]) : [acc.meshes[lod]];
    for (const mesh of meshes) { const c = closedCheck(mesh); if (!c.closed) fail(`${lod}: not closed (${c.problem})`); }
    const tris = acc.meshes[lod].tri.length / 3;
    if (tris > TRIANGLE_BUDGET[lod][slot]) fail(`${lod}: ${tris} triangles, over the ${slot} budget of ${TRIANGLE_BUDGET[lod][slot]}`);
  }
  // Penetration, the eyes and the bow, at rest and at every track sample.
  const allowed = spec.kind === 'hat' ? spec.hat.sink : spec.kind === 'sprout' ? SINK_STEM : spec.kind === 'scarf' ? SCARF_SINK
    : FLAT_TUCK[acc.id as 'lazo' | 'pajarita'];
  let deepest = 0, facing = 180;
  for (const shape of AVATAR_SHAPES) {
    const body = all.get(shape)!;
    const poses: Array<{ B: M3; seat: Seat; what: string }> = [{ B: body.rest, seat: acc.rest.get(shape)!, what: 'rest' }];
    acc.tracks.get(shape as TrackShapeId)?.forEach((row, j) => row.forEach((seat, k) => poses.push({ B: trackPose(body, j, trackPsi(k)), seat, what: `track ${j}.${k}` })));
    for (const { B, seat, what } of poses) {
      const f = sdfUnder(body, B);
      for (const lod of LODS) {
        const mesh = seat.geo ? seat.geo[lod] : acc.meshes[lod], m = seat.mount ?? null;
        const depth = penetration(mesh, m, f);
        deepest = Math.max(deepest, depth);
        if (depth > allowed + PENETRATION_SLACK) fail(`${shape} ${what} ${lod}: ${(depth / STAGE).toFixed(2)} box units into the body, its sink is ${(allowed / STAGE).toFixed(2)}`);
        if (eyeOverlap(placed(mesh, m), mesh.tri, body, f) > 0) fail(`${shape} ${what} ${lod}: over an eye`);
      }
      if (spec.kind === 'bow' && what === 'rest') {
        const a = bowFacing(seat.mount!);
        facing = Math.min(facing, a);
        if (a < BOW_FLAT_ON_DEG) fail(`${shape}: the bow faces the viewer flat-on (${a.toFixed(1)}° off the line of sight)`);
      }
    }
    // Every moment of every roll, between the (rounded) samples, with the tip.
    const tracks = acc.tracks.get(shape as TrackShapeId);
    if (tracks) {
      let crossings = 0;
      const where = new Set<string>();
      for (const mo of rollMoments(body)) {
        const k = Math.floor(mo.at), t = mo.at - k, a = tracks[mo.j]![k]!, b = tracks[mo.j]![k + 1]!;
        const B = trackPose(body, mo.j, mo.at * Math.PI / 2 / TRACK_STEPS), f = sdfUnder(body, mul3(mo.tip, B));
        for (const lod of LODS) {
          const mesh = a.geo ? blendGeo(a.geo[lod], b.geo![lod], t) : acc.meshes[lod], m = a.mount ? blendMount(a.mount, b.mount!, t) : null;
          if (eyeOverlap(placed(mesh, m, mo.tip), mesh.tri, body, f) > 0) { crossings++; where.add(`axis ${mo.j} at ${mo.at.toFixed(2)}`); }
        }
      }
      if (crossings > 0) fail(`${shape}: over an eye at ${crossings} moments of its rolls (${[...where].slice(0, 6).join(', ')})`);
    }
  }
  acc.report.push(`deepest ${(deepest / STAGE).toFixed(2)} box units (sink ${(allowed / STAGE).toFixed(2)})${spec.kind === 'bow' ? `, the bow at least ${facing.toFixed(0)}° off the line of sight` : ''}`);
}

/** The scarf between two track samples: its vertices straight between them. */
export function blendGeo(a: BuiltMesh, b: BuiltMesh, t: number): BuiltMesh {
  return { ...a, pos: a.pos.map((v, i) => v + (b.pos[i]! - v) * t) };
}

// ── Silhouettes ────────────────────────────────────────────────────────────────────────────────

/** The silhouettes' raster step and simplification tolerance (box units), and their decimals. */
export const SILHOUETTE_STEP = 0.2;
export const SILHOUETTE_TOLERANCE = 0.3;

/**
 * Each part's outline at rest on a body, as an SVG path in box units (x right, y down, the origin at the
 * box's centre: `silhouettes.ts`'s space): the parts of the mesh the viewer sees, in front of the body
 * and of the accessory's other parts, rasterised at SILHOUETTE_STEP, traced through the midpoints of the
 * pixels' edges and simplified within SILHOUETTE_TOLERANCE. Holes are loops of their own: fill them with `fill-rule="evenodd"`.
 */
export function restSilhouettes(body: Body, mesh: BuiltMesh, m: Mount | null): string[] {
  const pts = placed(mesh, m).map((p) => scl3(p, 1 / STAGE));
  const step = SILHOUETTE_STEP;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  const ox = Math.floor(x0 / step) - 2, oy = Math.floor(y0 / step) - 2, W = Math.ceil(x1 / step) - ox + 3, H = Math.ceil(y1 / step) - oy + 3;
  const zbuf = new Float64Array(W * H).fill(-Infinity), owner = new Int16Array(W * H).fill(-1);
  for (let t = 0; t < mesh.tri.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => pts[mesh.tri[t + k]!]!) as [V3, V3, V3], part = mesh.part[mesh.tri[t]!]!;
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(area) < 1e-12) continue;
    const i0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]) / step) - ox), i1 = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0]) / step) - ox);
    const j0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]) / step) - oy), j1 = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], c[1]) / step) - oy);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const x = (i + ox + 0.5) * step, y = (j + oy + 0.5) * step;
        const wa = ((b[0] - x) * (c[1] - y) - (c[0] - x) * (b[1] - y)) / area, wb = ((c[0] - x) * (a[1] - y) - (a[0] - x) * (c[1] - y)) / area, wc = 1 - wa - wb;
        if (wa < 0 || wb < 0 || wc < 0) continue;
        const z = wa * a[2] + wb * b[2] + wc * c[2];
        if (z > zbuf[j * W + i]!) { zbuf[j * W + i] = z; owner[j * W + i] = part; }
      }
    }
  }
  // The body in front: its first surface along each covered pixel's line of sight.
  const f = sdfUnder(body, body.rest);
  for (let k = 0; k < W * H; k++) {
    if (owner[k]! < 0) continue;
    const x = ((k % W) + ox + 0.5) * step * STAGE, y = (Math.floor(k / W) + oy + 0.5) * step * STAGE;
    let z = 0.8;
    for (let it = 0; it < 200; it++) { const s = f([x, y, z]); if (s < 1e-5) break; z -= Math.max(s * 0.9, 1e-4); if (z < -0.8) break; }
    if (z > -0.8 && z / STAGE > zbuf[k]!) owner[k] = -1;
  }
  return mesh.parts.map((_, part) => tracePath(owner, W, H, part, ox, oy, step));
}

/** The loops round the pixels of one part (pixel edges with the part on their left), simplified, as an
 *  SVG path with y down. */
function tracePath(owner: Int16Array, W: number, H: number, part: number, ox: number, oy: number, step: number): string {
  const inside = (i: number, j: number): boolean => i >= 0 && j >= 0 && i < W && j < H && owner[j * W + i] === part;
  // Directed boundary edges between lattice points, the inside on the left (y up).
  const next = new Map<number, number[]>(), key = (i: number, j: number): number => j * (W + 1) + i;
  const edge = (a: number, b: number): void => { const l = next.get(a); if (l) l.push(b); else next.set(a, [b]); };
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      if (!inside(i, j)) continue;
      if (!inside(i, j - 1)) edge(key(i, j), key(i + 1, j));
      if (!inside(i + 1, j)) edge(key(i + 1, j), key(i + 1, j + 1));
      if (!inside(i, j + 1)) edge(key(i + 1, j + 1), key(i, j + 1));
      if (!inside(i - 1, j)) edge(key(i, j + 1), key(i, j));
    }
  }
  const loops: Array<Array<[number, number]>> = [];
  const starts = [...next.keys()].sort((a, b) => a - b);
  for (const s of starts) {
    while ((next.get(s)?.length ?? 0) > 0) {
      const loop: Array<[number, number]> = [];
      let at = s;
      do {
        // The edge's midpoint: half the staircase's step, which the simplification then smooths away.
        const to = next.get(at)!.shift()!;
        const xy = (v: number): [number, number] => [(v % (W + 1) + ox) * step, (Math.floor(v / (W + 1)) + oy) * step];
        const [a, b] = [xy(at), xy(to)];
        loop.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
        at = to;
      } while (at !== s);
      loops.push(loop);
    }
  }
  return loops.map((loop) => simplifyLoop(loop, SILHOUETTE_TOLERANCE)).filter((loop) => loop.length >= 3)
    .map((loop) => `M${loop.map(([x, y]) => `${fmt(x)} ${fmt(-y)}`).join('L')}Z`).join('');
}

const fmt = (v: number): string => { const t = (Math.round(v * 10) / 10 + 0).toFixed(1).replace(/\.0$/, ''); return t === '-0' ? '0' : t; };

/** Douglas–Peucker on a closed loop: split at the point farthest from the first, simplify both halves. */
function simplifyLoop(loop: ReadonlyArray<[number, number]>, tol: number): Array<[number, number]> {
  if (loop.length < 4) return [...loop];
  let far = 0, best = -1;
  for (let i = 1; i < loop.length; i++) { const d = Math.hypot(loop[i]![0] - loop[0]![0], loop[i]![1] - loop[0]![1]); if (d > best) { best = d; far = i; } }
  const dp = (pts: ReadonlyArray<[number, number]>): Array<[number, number]> => {
    if (pts.length < 3) return [...pts];
    const [a, b] = [pts[0]!, pts[pts.length - 1]!], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    let idx = 0, dmax = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = Math.abs((b[0] - a[0]) * (a[1] - pts[i]![1]) - (a[0] - pts[i]![0]) * (b[1] - a[1])) / L;
      if (d > dmax) { dmax = d; idx = i; }
    }
    if (dmax <= tol) return [a, b];
    const left = dp(pts.slice(0, idx + 1)), right = dp(pts.slice(idx));
    return [...left.slice(0, -1), ...right];
  };
  const first = dp(loop.slice(0, far + 1)), second = dp([...loop.slice(far), loop[0]!]);
  return [...first.slice(0, -1), ...second.slice(0, -1)];
}

// ── Rendering: the web ─────────────────────────────────────────────────────────────────────────

const generatedBy = (hash: string, prefix: string): string =>
  `${prefix} GENERATED by tools/accessory-bake.ts (\`${ACCESSORY_BAKE_COMMAND}\` in ts/) from src/avatar/accessoryWear.ts and the\n` +
  ` * bodies' shapes: do not edit.\n * bake ${hash}`;

const thousands = (n: number): string => n.toLocaleString('en-US');

/** A mesh's vertices in the format (box units). */
export function vertexBytes(mesh: BuiltMesh): Uint8Array {
  return packAccessoryVertices(mesh.pos.map((v) => v / STAGE), mesh.nrm, mesh.part);
}

const partRow = (p: BuiltMesh['parts'][number]): string =>
  `{ name: '${p.name}', role: '${p.role}', flex: ${p.flex ?? 0}, flex2: ${p.flex2 ?? 0}, pivot: [${(p.pivot ?? [0, 0, 0]).map((v) => cNum(v / STAGE)).join(', ')}] }`;

/** A number as the outputs write it: to 1/ACCESSORY_POS_ONE, shortest form. */
const cNum = (v: number): string => { const r = Math.round(v * ACCESSORY_POS_ONE) / ACCESSORY_POS_ONE; return String(r + 0); };

/** The rest mounts in AVATAR_SHAPES order, the tracks [axis][sample]. */
const restMounts = (acc: BakedAccessory): AccessoryMount[] => AVATAR_SHAPES.map((s) => toAccessoryMount(acc.rest.get(s)!.mount!));
const trackMounts = (acc: BakedAccessory, shape: TrackShapeId): AccessoryMount[] => acc.tracks.get(shape)!.flat().map((s) => toAccessoryMount(s.mount!));

export function webModule(acc: BakedAccessory, hash: string): string {
  const mesh = acc.meshes.web, n = mesh.part.length, ntri = mesh.tri.length / 3, row = AVATAR_ACCESSORY_TABLE[acc.id];
  const head = `${generatedBy(hash, '/*')} */
import type { AccessoryBakeData } from '../accessoryCodec.js';

/** ${row.label} (${row.slot}), the web's level of detail: ${thousands(ntri)} triangles, ${thousands(n)} vertices${acc.inPlace ? ' built on each body in place' : ''}
 *  (the format: \`accessoryCodec.ts\`). */
export const ACCESSORY: AccessoryBakeData = {
  id: '${acc.id}', slot: '${row.slot}', vertices: ${n}, triangles: ${ntri},
  parts: [
${mesh.parts.map((p) => `    ${partRow(p)},`).join('\n')}
  ],
  tri: '${base64FromBytes(packAccessoryTriangles(mesh.tri))}',
`;
  if (acc.inPlace) {
    const sets = (seats: readonly Seat[]): string => base64FromBytes(concat(seats.map((s) => vertexBytes(s.geo!.web))));
    return `${head}  placement: 'inPlace',
  shapes: {
${AVATAR_SHAPES.map((s) => `    ${s}: '${sets([acc.rest.get(s)!])}',`).join('\n')}
  },
  tracks: {
${TRACK_SHAPES.map((s) => `    ${s}: '${sets(acc.tracks.get(s)!.flat())}',`).join('\n')}
  },
};
`;
  }
  return `${head}  placement: 'mount',
  data: '${base64FromBytes(vertexBytes(mesh))}',
  mounts: '${base64FromBytes(packAccessoryMounts(restMounts(acc)))}',
  tracks: {
${TRACK_SHAPES.map((s) => `    ${s}: '${base64FromBytes(packAccessoryMounts(trackMounts(acc, s)))}',`).join('\n')}
  },
};
`;
}

const concat = (parts: readonly Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0; for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

export function silhouettesModule(
  rows: ReadonlyMap<AvatarShapeId, ReadonlyMap<BodyAccessoryId, string[]>>, roles: ReadonlyMap<BodyAccessoryId, readonly string[]>, hash: string,
): string {
  const roleRows = BODY_ACCESSORIES.map((a) => `  ${a}: [${roles.get(a)!.map((r) => `'${r}'`).join(', ')}],`).join('\n');
  const body = AVATAR_SHAPES.map((s) => `  ${s}: {\n${BODY_ACCESSORIES.map((a) => `    ${a}: [${rows.get(s)!.get(a)!.map((p) => `'${p}'`).join(', ')}],`).join('\n')}\n  },`).join('\n');
  return `${generatedBy(hash, '/*')} */
import type { AvatarShapeId } from '../core/avatarShapes.js';
import type { BodyAccessoryId } from './accessoryWear.js';

/**
 * Each body accessory's outline at rest on each body, one SVG path per part (the order of the
 * accessory's \`parts\`), in the face's box: box units, the origin at the box's centre, x right, y down
 * (\`viewBox="-50 -50 100 100"\`, as \`AVATAR_SILHOUETTES\`). Only what the viewer sees: the body and the
 * accessory's other parts hide the rest. Fill with \`fill-rule="evenodd"\` (a loop inside a loop is a
 * hole). Rasterised at ${SILHOUETTE_STEP} box units, simplified within ${SILHOUETTE_TOLERANCE}, written to 0.1. What
 * draws in the silhouette fallback (docs/design.md).
 */
export const ACCESSORY_SILHOUETTES: Readonly<Record<AvatarShapeId, Readonly<Record<BodyAccessoryId, readonly string[]>>>> = {
${body}
};

/** Each body accessory's parts' roles, in the order of its outlines: the colour each one takes
 *  (\`accessoryColours\`), so the fallback needs no mesh. */
export const ACCESSORY_SILHOUETTE_ROLES: Readonly<Record<BodyAccessoryId, readonly ('main' | 'dark' | 'accent')[]>> = {
${roleRows}
};
`;
}

// ── Rendering: C ───────────────────────────────────────────────────────────────────────────────

const cName = (id: string): string => id.toUpperCase();

function cRows(values: readonly (number | string)[], perLine: number): string {
  const lines: string[] = [];
  for (let i = 0; i < values.length; i += perLine) lines.push(`    ${values.slice(i, i + perLine).join(', ')},`);
  return lines.join('\n');
}

/** adj[3t + e]: the triangle across the edge from corner e to corner e + 1 of triangle t, the one
 *  with the same two places the other way round (0xFFFF: none). The meshes are closed but their seams'
 *  vertices are doubled, so the edges are welded by position (the int16 ones the C reads), the first
 *  match in triangle order: what the C engine welded at each change of dress before it was baked. */
export function weldedAdjacency(tri: ArrayLike<number>, pos: ArrayLike<number>): number[] {
  const n = tri.length / 3, adj = new Array<number>(3 * n).fill(0xffff);
  const same = (a: number, b: number): boolean => pos[3 * a] === pos[3 * b] && pos[3 * a + 1] === pos[3 * b + 1] && pos[3 * a + 2] === pos[3 * b + 2];
  for (let t = 0; t < n; t++)
    for (let e = 0; e < 3; e++) {
      if (adj[3 * t + e] !== 0xffff) continue;
      const a = tri[3 * t + e]!, b = tri[3 * t + (e === 2 ? 0 : e + 1)]!;
      for (let u = t + 1; u < n && adj[3 * t + e] === 0xffff; u++)
        for (let f = 0; f < 3; f++) {
          if (adj[3 * u + f] !== 0xffff) continue;
          const c = tri[3 * u + f]!, d = tri[3 * u + (f === 2 ? 0 : f + 1)]!;
          if (same(c, b) && same(d, a)) { adj[3 * t + e] = u; adj[3 * u + f] = t; break; }
        }
    }
  return adj;
}

/** A vertex set's C arrays' values: int16 positions, int8 octahedral normals. */
function cVertexValues(bytes: Uint8Array): { pos: number[]; nrm: number[]; part: number[] } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), pos: number[] = [], nrm: number[] = [], part: number[] = [];
  for (let at = 0; at < bytes.length; at += ACCESSORY_VERTEX_BYTES) {
    for (let c = 0; c < 3; c++) pos.push(view.getInt16(at + 2 * c, true));
    nrm.push(view.getInt8(at + 6), view.getInt8(at + 7));
    part.push(view.getUint8(at + 8));
  }
  return { pos, nrm, part };
}

const ROLE_INDEX: Readonly<Record<string, number>> = Object.fromEntries(PART_ROLES.map((r, i) => [r, i]));
const mountRow = (m: AccessoryMount): string => { const v = mountInts(m); return `{ { ${v.slice(0, 3).join(', ')} }, { ${v.slice(3, 7).join(', ')} }, { ${v.slice(7).join(', ')} } }`; };

/** The C data's bytes per level (what the tables add to flash). */
export interface CSize { bytes: number; perAccessory: Map<BodyAccessoryId, number> }

export function cSource(accs: readonly BakedAccessory[], hash: string, lod: Lod): { text: string; size: CSize } {
  const L = C_LEVEL[lod], parts: string[] = [], size: CSize = { bytes: 0, perAccessory: new Map() };
  parts.push(`${generatedBy(hash, '/*')}
 *
 * The ${accs.length} body accessories for mind_cubo (docs/design.md), ${lod === 'watch' ? 'the watch\'s level of detail' : 'the desktop library\'s level of detail (the web\'s)'}:
 * the other is in mc_mesh_accessories_l${lod === 'watch' ? 4 : 3}.c, and a build compiles only its own. Row i of
 * mc_acc_bodies_l${L} is BODY_ACCESSORIES[i] (mind-faces/avatar accessoryWear.ts). All const: in flash. The
 * format is ts/src/avatar/accessoryCodec.ts's.
 */
#include "mc_mesh_accessories.h"
`);
  const rows: string[] = [];
  for (const acc of accs) {
    const mesh = acc.meshes[lod], n = mesh.part.length, ntri = mesh.tri.length / 3, N = cName(acc.id);
    let bytes = 0;
    const own = cVertexValues(vertexBytes(mesh));
    const sets = acc.inPlace ? [...AVATAR_SHAPES.map((s) => acc.rest.get(s)!), ...TRACK_SHAPES.flatMap((s) => acc.tracks.get(s)!.flat())].map((s) => cVertexValues(vertexBytes(s.geo![lod])))
      : [own];
    const pos = sets.flatMap((s) => s.pos), nrm = sets.flatMap((s) => s.nrm);
    const adj = weldedAdjacency(mesh.tri, sets[0]!.pos); /* one for every set: the host tests weld each */
    const partsC = mesh.parts.map((p) => `{ ${ROLE_INDEX[p.role]}, ${Math.round((p.flex ?? 0) * 100)}, ${Math.round((p.flex2 ?? 0) * 100)}, { ${(p.pivot ?? [0, 0, 0]).map((v) => Math.round(v / STAGE * ACCESSORY_POS_ONE)).join(', ')} } }`);
    parts.push(`/* ── ${acc.id}: ${ntri} triangles, ${n} vertices${acc.inPlace ? `, ${sets.length} vertex sets (each body at rest, then each track sample)` : ''} ── */
static const mc_acc_part_t PARTS_${N}[${mesh.parts.length}] = {
${mesh.parts.map((p, i) => `    ${partsC[i]},   /* ${p.name} */`).join('\n')}
};
static const uint16_t TRI_L${L}_${N}[${mesh.tri.length}] = {
${cRows(mesh.tri, 18)}
};
static const uint16_t ADJ_L${L}_${N}[${adj.length}] = {
${cRows(adj, 18)}
};
static const uint8_t PART_L${L}_${N}[${n}] = {
${cRows(own.part, 32)}
};
static const int16_t POS_L${L}_${N}[${pos.length}] = {
${cRows(pos, 15)}
};
static const int8_t NRM_L${L}_${N}[${nrm.length}] = {
${cRows(nrm, 24)}
};
`);
    bytes += mesh.parts.length * 10 + mesh.tri.length * 4 + n + pos.length * 2 + nrm.length;
    if (!acc.inPlace) {
      const tracks = TRACK_SHAPES.flatMap((s) => trackMounts(acc, s));
      parts.push(`static const mc_acc_mount_t MOUNTS_${N}[${AVATAR_SHAPES.length}] = {
${restMounts(acc).map((m, i) => `    ${mountRow(m)},   /* ${AVATAR_SHAPES[i]} */`).join('\n')}
};
static const mc_acc_mount_t TRACKS_${N}[${tracks.length}] = {
${cRows(tracks.map(mountRow), 3)}
};
`);
      bytes += (AVATAR_SHAPES.length + tracks.length) * ACCESSORY_MOUNT_INTS * 2;
    }
    size.perAccessory.set(acc.id, bytes);
    size.bytes += bytes;
    const idx = (AVATAR_ACCESSORIES as readonly string[]).indexOf(acc.id);
    rows.push(`    { ${idx}, ${mesh.parts.length}, ${n}, ${ntri}, ${sets.length}, PARTS_${N}, TRI_L${L}_${N}, ADJ_L${L}_${N}, PART_L${L}_${N}, POS_L${L}_${N}, NRM_L${L}_${N}, ${acc.inPlace ? 'NULL, NULL' : `MOUNTS_${N}, TRACKS_${N}`} },   /* ${acc.id} */`);
  }
  parts.push(`const mc_acc_body_t mc_acc_bodies_l${L}[MC_ACC_BODY_COUNT] = {
${rows.join('\n')}
};
`);
  return { text: parts.join('\n'), size };
}

export function cHeader(hash: string): string {
  return `${generatedBy(hash, '/*')}
 *
 * The body accessories' meshes, mounts and roll tracks (docs/design.md, "Body accessories: baked anchors
 * and tracks"), one source per level of detail (mc_mesh_accessories_l3.c for the watch, _l4.c for the
 * desktop library; a build compiles only the one it uses). Row i of each table is BODY_ACCESSORIES[i]:
 * ${BODY_ACCESSORIES.join(', ')}. The format is ts/src/avatar/accessoryCodec.ts's.
 */
#ifndef MC_MESH_ACCESSORIES_H
#define MC_MESH_ACCESSORIES_H

#include <stddef.h>
#include <stdint.h>
#include "mc_mesh_shapes.h"

#define MC_ACC_BODY_COUNT ${BODY_ACCESSORIES.length}
/** int16 per box unit (positions, mount points, pivots), per unit of scale, per unit of a quaternion. */
#define MC_ACC_POS_ONE ${ACCESSORY_POS_ONE}
#define MC_ACC_SCALE_ONE 4096
#define MC_ACC_QUAT_ONE 32767
/** The bodies with roll tracks, in this order (cubo, cojin), and each track's samples per quarter turn:
 *  a body's tracks are [axis 0..2][sample 0..MC_ACC_TRACK_STEPS], sample k the body turned k/8 of a
 *  quarter about its rest frame's axis (rollTrackPhase in accessoryWear.ts); samples 0 and 8 are the rest
 *  mount. */
#define MC_ACC_TRACK_SHAPE_COUNT ${TRACK_SHAPES.length}
#define MC_ACC_TRACK_STEPS ${TRACK_STEPS}
#define MC_ACC_TRACK_SAMPLES (3 * (MC_ACC_TRACK_STEPS + 1))

/** Where and how an accessory sits: a point q of it is at p + R(q) · (s[0] q.x, s[1] q.y, s[0] q.z). */
typedef struct {
    int16_t p[3];   /* box units × MC_ACC_POS_ONE, y up, z towards the viewer */
    int16_t q[4];   /* w, x, y, z × MC_ACC_QUAT_ONE, w ≥ 0 */
    int16_t s[2];   /* across (x and z), up (y) × MC_ACC_SCALE_ONE */
} mc_acc_mount_t;

/** A part: its colour (0 main, 1 dark, 2 accent), its sway (hundredths: of the hat's, and about its own
 *  pivot) and its pivot (box units × MC_ACC_POS_ONE, the accessory's frame). */
typedef struct {
    uint8_t role;
    uint8_t flex, flex2;
    int16_t pivot[3];
} mc_acc_part_t;

/** A body accessory at one level of detail. Its vertices come in \`nsets\` sets of \`nverts\`: one, in the
 *  accessory's own frame, placed by \`mounts\` (one per avatar shape) and \`tracks\` (per track body,
 *  MC_ACC_TRACK_SAMPLES each); or, for one built in place on each body (the scarf; \`mounts\` NULL), a set
 *  per avatar shape at rest and then one per track sample, in view space. */
typedef struct {
    uint8_t accessory;          /* its index in AVATAR_ACCESSORIES */
    uint8_t nparts;
    uint16_t nverts, ntris, nsets;
    const mc_acc_part_t *parts;
    const uint16_t *tri;        /* ntris × 3, counter-clockwise seen from outside */
    const uint16_t *adj;        /* ntris × 3: the triangle across each edge (corner i to i + 1), welded by position */
    const uint8_t *part;        /* nverts: each vertex's part */
    const int16_t *pos;         /* nsets × nverts × 3, box units × MC_ACC_POS_ONE */
    const int8_t *nrm;          /* nsets × nverts × 2, octahedral snorm8 */
    const mc_acc_mount_t *mounts;   /* MC_AVATAR_SHAPE_COUNT, or NULL */
    const mc_acc_mount_t *tracks;   /* MC_ACC_TRACK_SHAPE_COUNT × MC_ACC_TRACK_SAMPLES, or NULL */
} mc_acc_body_t;

/** The watch's level of detail (head ≤ 200 triangles, neck ≤ 250), in mc_mesh_accessories_l3.c. */
extern const mc_acc_body_t mc_acc_bodies_l3[MC_ACC_BODY_COUNT];
/** The desktop library's (the web's), in mc_mesh_accessories_l4.c. */
extern const mc_acc_body_t mc_acc_bodies_l4[MC_ACC_BODY_COUNT];

#endif /* MC_MESH_ACCESSORIES_H */
`;
}

// ── Every output ───────────────────────────────────────────────────────────────────────────────

/** Every output, by path relative to the package, and the C data's size per level. */
export function renderOutputs(accs: readonly BakedAccessory[], hash: string): { outputs: Map<string, string>; sizes: Record<Lod, CSize> } {
  const outputs = new Map<string, string>();
  for (const acc of accs) outputs.set(ACCESSORY_OUTPUT_PATHS.web(acc.id), webModule(acc, hash));
  const rows = new Map<AvatarShapeId, Map<BodyAccessoryId, string[]>>();
  for (const shape of AVATAR_SHAPES) {
    const body = bodies().get(shape)!, row = new Map<BodyAccessoryId, string[]>();
    for (const acc of accs) {
      const seat = acc.rest.get(shape)!;
      row.set(acc.id, restSilhouettes(body, seat.geo ? seat.geo.web : acc.meshes.web, seat.mount ?? null));
    }
    rows.set(shape, row);
  }
  const roles = new Map(accs.map((acc) => [acc.id, acc.meshes.web.parts.map((part) => part.role)] as const));
  outputs.set(ACCESSORY_OUTPUT_PATHS.silhouettes, silhouettesModule(rows, roles, hash));
  const sizes = {} as Record<Lod, CSize>;
  for (const lod of LODS) { const c = cSource(accs, hash, lod); outputs.set(ACCESSORY_OUTPUT_PATHS.c(lod), c.text); sizes[lod] = c.size; }
  outputs.set(ACCESSORY_OUTPUT_PATHS.cHeader, cHeader(hash));
  return { outputs, sizes };
}

// ── Comparing with a fresh bake ────────────────────────────────────────────────────────────────

/**
 * Why a committed output is not what a fresh bake writes, or null when it is. Everything but the baked
 * integers must match exactly; a baked integer may be one step away (another machine's Math may differ
 * in a last bit, and a value within about 1e-9 of a rounding boundary rounds the other way there), as in
 * the body bake's `outputDifference`. The vertices and mounts in base64 are read as their integers.
 */
export function accessoryOutputDifference(committed: string, fresh: string): string | null {
  if (committed === fresh) return null;
  const a = fieldsOf(committed), b = fieldsOf(fresh);
  if (a.skeleton !== b.skeleton) {
    const left = a.skeleton.split('\n'), right = b.skeleton.split('\n');
    const line = left.findIndex((text, i) => text !== right[i]);
    return `the text differs at line ${(line < 0 ? left.length : line) + 1}`;
  }
  if (a.values.length !== b.values.length) return `${a.values.length} baked values committed, ${b.values.length} fresh`;
  for (let i = 0; i < a.values.length; i++) {
    if (Math.abs(a.values[i]! - b.values[i]!) > 1 + 1e-9) return `baked value ${i}: ${a.values[i]} committed, ${b.values[i]} fresh`;
  }
  return null;
}

function fieldsOf(text: string): { skeleton: string; values: number[] } {
  const values: number[] = [];
  const ints = (bytes: Uint8Array, kind: 'vertices' | 'mounts'): void => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (kind === 'mounts') { for (let at = 0; at < bytes.length; at += 2) values.push(view.getInt16(at, true)); return; }
    for (let at = 0; at < bytes.length; at += ACCESSORY_VERTEX_BYTES) {
      for (let c = 0; c < 3; c++) values.push(view.getInt16(at + 2 * c, true));
      // A normal: its direction, in 1/127ths (the same direction may be coded on either side of the fold).
      for (const v of octDecode(view.getInt8(at + 6) / 127, view.getInt8(at + 7) / 127)) values.push(v * 60);
    }
  };
  const skeleton = text
    // The C tables of positions, normals and mounts.
    .replace(/(static const (?:int16_t POS|int8_t NRM|mc_acc_mount_t (?:MOUNTS|TRACKS))_\w+\[\d+\] = \{)([^;]*?)(\n\};)/g, (_, head: string, body: string, tail: string) =>
      `${head}${body.replace(/-?\d+/g, (n) => { values.push(Number(n)); return '#'; })}${tail}`)
    // The web: vertex sets and mounts.
    .replace(/^(\s+(?:data|mounts|\w+): ')([A-Za-z0-9+/=]{16,})(',)$/gm, (_, head: string, body: string, tail: string) => {
      const bytes = bytesFromBase64(body), kind = /^\s+(?:mounts):/.test(head) || (/^\s+(cubo|cojin):/.test(head) && !text.includes("placement: 'inPlace'")) ? 'mounts' : 'vertices';
      if (/^\s+tri:/.test(head)) return `${head}${body}${tail}`;
      ints(bytes, kind);
      return `${head}<${bytes.length} bytes>${tail}`;
    })
    // The silhouettes: points to 0.1 (in tenths).
    .replace(/'(M[^']*)'/g, (_, body: string) => `'${body.replace(/-?\d+(?:\.\d+)?/g, (n) => { values.push(Number(n) * 10); return '#'; })}'`);
  return { skeleton, values };
}
