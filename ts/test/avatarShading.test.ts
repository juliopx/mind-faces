import { describe, expect, it } from 'vitest';
import {
  EXPOSURE_FLOATS, EXPOSURE_RADIUS, EXPOSURE_STEP_PX, MAX_EXPOSURES_DESKTOP, MAX_EXPOSURES_PHONE, MAX_SHUTTER_MS,
  MIN_EXPOSURES, SHEEN_GREY, SHUTTER_MS,
  avatarMotion, bodyMatrices, edgeTravel, exposureAges, exposureCount, exposureJitter, fitShutter, packExposure,
  sheenColour, shutterMsOf, stillExposures, targetBytes, turnProgressAt, type BodyFrame,
} from '../src/avatar/avatarShading.js';
import { ROLL_STATE_MS, mul, rollEase, rotAxis, type Mat3 } from '../src/cube/cubeGeometry.js';

/*
 * The shading and the motion blur as the prototype draws them (docs/design.md): flat at rest, a
 * fresnel sheen scaled by motion, 8 jittered exposures at rest and 8-16 while it turns or spins (32 on a
 * desktop) spread over a 1/20 s shutter that closes early rather than leave gaps, jittered by Halton (2, 3),
 * and the uniform block both backends read.
 */

const transpose = (m: Mat3): Mat3 => [0, 1, 2].map((i) => m.map((row) => row[i]!)) as unknown as Mat3;
const maxDiff = (a: Mat3, b: Mat3) => Math.max(...a.flatMap((row, i) => row.map((v, j) => Math.abs(v - b[i]![j]!))));
const IDENTITY: Mat3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

describe('the sheen', () => {
  const lilac: [number, number, number] = [166 / 255, 152 / 255, 221 / 255];

  it('is the colour itself at rest, whatever the normal', () => {
    for (const nz of [-1, 0, 0.3, 1]) expect(sheenColour(lilac, nz, 0)).toEqual(lilac);
  });

  it('greys the rim more than the centre while moving, at most 92%', () => {
    const centre = sheenColour(lilac, 1, 1);
    const rim = sheenColour(lilac, 0, 1);
    // Facing the viewer: the 4% floor. Edge-on: the 92% cap.
    centre.forEach((v, i) => expect(v).toBeCloseTo(lilac[i]! + (SHEEN_GREY - lilac[i]!) * 0.04, 12));
    rim.forEach((v, i) => expect(v).toBeCloseTo(lilac[i]! + (SHEEN_GREY - lilac[i]!) * 0.92, 12));
    // The fresnel: 0.04 + (1 − nz)³.
    const half = sheenColour(lilac, 0.5, 0.5);
    half.forEach((v, i) => expect(v).toBeCloseTo(lilac[i]! + (SHEEN_GREY - lilac[i]!) * (0.04 + 0.125) * 0.5, 12));
  });

  it('takes the largest of the spin, the turn (×2.2, at most 1) and the head (at most 0.5)', () => {
    expect(avatarMotion(0, 0, 0)).toBe(0);
    expect(avatarMotion(0, 0.17, 0)).toBe(0.17);
    expect(avatarMotion(0.2, 0.17, 0)).toBeCloseTo(0.44, 12);
    expect(avatarMotion(0.9, 0, 0)).toBe(1);
    expect(avatarMotion(0, 0, 0.8)).toBe(0.5);
  });
});

describe('the exposures', () => {
  it('opens the shutter for 1/20 s by default; a host asks for 0 (no blur) up to MAX_SHUTTER_MS', () => {
    expect(SHUTTER_MS).toBe(50);
    expect(shutterMsOf(undefined)).toBe(SHUTTER_MS);
    expect(shutterMsOf(Number.NaN)).toBe(SHUTTER_MS);
    expect(shutterMsOf(0)).toBe(0);
    expect(shutterMsOf(-5)).toBe(0);
    expect(shutterMsOf(1000 / 48)).toBe(1000 / 48);
    expect(shutterMsOf(10_000)).toBe(MAX_SHUTTER_MS);
  });

  it('measures the smear at the edge: the longest path a point at 0.35 of the box draws on screen, in CSS px', () => {
    const turned = (axis: [number, number, number], angle: number, pieces = 4) =>
      Array.from({ length: pieces + 1 }, (_, k) => rotAxis(axis, (angle * k) / pieces));
    // In the screen's plane: the arc, followed in four chords.
    expect(edgeTravel(turned([0, 0, 1], 0.2), 200)).toBeCloseTo(0.2 * EXPOSURE_RADIUS * 200, 2);
    expect(edgeTravel(turned([0, 0, 1], -0.2), 400)).toBeCloseTo(0.2 * EXPOSURE_RADIUS * 400, 1);
    // About the vertical: the point facing the viewer swings sideways by sin θ; depth does not count.
    expect(edgeTravel(turned([0, 1, 0], 0.2), 200)).toBeCloseTo(Math.sin(0.2) * EXPOSURE_RADIUS * 200, 9);
    // The jiggle alone: the top rises by (h − 1) · 0.35 · size.
    expect(edgeTravel([bodyMatrices(IDENTITY, 1).matrix, bodyMatrices(IDENTITY, 1.1).matrix], 200)).toBeCloseTo(0.1 * 0.35 * 200, 9);
    // One pose, a broken size or a broken matrix: nothing travels.
    expect(edgeTravel([IDENTITY], 200)).toBe(0);
    expect(edgeTravel(turned([0, 0, 1], 0.2), -10)).toBe(0);
    expect(edgeTravel([IDENTITY, [[Number.NaN, 0, 0], [0, 1, 0], [0, 0, 1]]], 200)).toBe(0);
    // A quarter state roll at its fastest, on a 200 px face: ≈ 6 px through 1/48 s, ≈ 14 px through 1/20 s.
    const peak = (shutter: number) => {
      const p = 0.5 + shutter / ROLL_STATE_MS / 2;
      return edgeTravel(turned([0, 1, 0], (Math.PI / 2) * (rollEase(p) - rollEase(turnProgressAt(p, ROLL_STATE_MS, shutter)))), 200);
    };
    expect(peak(1000 / 48)).toBeCloseTo(5.9, 0);
    expect(peak(SHUTTER_MS)).toBeCloseTo(13.7, 0);
  });

  it('finds a turn\'s progress a moment ago, never before it began', () => {
    expect(turnProgressAt(0.5, 1000, 100)).toBeCloseTo(0.4, 12);
    expect(turnProgressAt(0.01, 1000, 100)).toBe(0);
    expect(turnProgressAt(0.5, 1000, 0)).toBe(0.5);
  });

  it('counts one exposure per 1.5 px of smear, between 8 and the cap', () => {
    expect(EXPOSURE_STEP_PX).toBe(1.5);
    expect(exposureCount(0, MAX_EXPOSURES_PHONE)).toBe(MIN_EXPOSURES);
    expect(exposureCount(9, MAX_EXPOSURES_PHONE)).toBe(MIN_EXPOSURES);
    expect(exposureCount(18.1, MAX_EXPOSURES_PHONE)).toBe(13);
    expect(exposureCount(200, MAX_EXPOSURES_PHONE)).toBe(MAX_EXPOSURES_PHONE);
    expect(exposureCount(200, MAX_EXPOSURES_DESKTOP)).toBe(MAX_EXPOSURES_DESKTOP);
    expect(exposureCount(Number.NaN, MAX_EXPOSURES_PHONE)).toBe(MIN_EXPOSURES);
    expect(exposureCount(-4, 2)).toBe(MIN_EXPOSURES);
  });

  it('keeps the whole shutter while the cap covers the smear at one exposure per 1.5 px', () => {
    const travel = (ms: number) => ms * 0.4;
    expect(fitShutter(travel, 50, MAX_EXPOSURES_PHONE)).toEqual({ ms: 50, count: 14 });
    expect(fitShutter(travel, 0, MAX_EXPOSURES_PHONE)).toEqual({ ms: 0, count: MIN_EXPOSURES });
    expect(fitShutter(() => 0, 50, MAX_EXPOSURES_PHONE)).toEqual({ ms: 50, count: MIN_EXPOSURES });
  });

  it('closes the shutter early rather than leave gaps between the copies', () => {
    // Accelerating (the first half of a turn): the travel grows slower than the shutter.
    for (const travel of [(ms: number) => ms * 1.2, (ms: number) => 40 * Math.sqrt(ms), (ms: number) => ms * ms / 30]) {
      for (const cap of [MAX_EXPOSURES_PHONE, MAX_EXPOSURES_DESKTOP]) {
        const { ms, count } = fitShutter(travel, 80, cap);
        expect(count).toBe(cap);
        expect(ms).toBeLessThan(80);
        // Every gap at most a step, and the shutter as long as that allows (within a hundredth of a px).
        expect(travel(ms) / count).toBeLessThanOrEqual(EXPOSURE_STEP_PX + 1e-9);
        expect(travel(ms) / count).toBeGreaterThan(EXPOSURE_STEP_PX - 0.01);
      }
    }
  });

  it('spreads the exposures through the open shutter, at the middle of each slot, oldest first', () => {
    const ages = exposureAges(50, 8);
    expect(ages).toHaveLength(8);
    ages.forEach((age, i) => expect(age).toBeCloseTo(50 * (1 - (i + 0.5) / 8), 12));
    expect(Math.max(...ages)).toBeLessThan(50);
    expect(Math.min(...ages)).toBeGreaterThan(0);
    // A closed shutter: every exposure now.
    expect(exposureAges(0, 8)).toEqual(Array(8).fill(0));
  });

  it('jitters each by a Halton (2, 3) point within half a pixel', () => {
    expect(exposureJitter(0)).toEqual([0, 1 / 3 - 0.5]);
    expect(exposureJitter(1)).toEqual([0.25 - 0.5, 2 / 3 - 0.5]);
    const seen = new Set<string>();
    for (let i = 0; i < 32; i++) {
      const [x, y] = exposureJitter(i);
      expect(x).toBeGreaterThanOrEqual(-0.5);
      expect(x).toBeLessThan(0.5);
      expect(y).toBeGreaterThanOrEqual(-0.5);
      expect(y).toBeLessThan(0.5);
      seen.add(`${x},${y}`);
    }
    expect(seen.size).toBe(32);
  });
});

describe('the matrices and the uniform block', () => {
  const world = mul(rotAxis([0, 1, 0], 0.7), rotAxis([1, 0, 0], -0.3));

  it('keeps the volume and gives the normals the inverse transpose', () => {
    for (const h of [1, 1.08, 0.93]) {
      const { matrix, normal } = bodyMatrices(world, h);
      // det = (1/√h)·h·(1/√h) = 1.
      const [a, b, c] = matrix;
      const det = a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
      expect(det).toBeCloseTo(1, 12);
      // Nᵀ·M = I, so N = (M⁻¹)ᵀ.
      expect(maxDiff(mul(transpose(normal), matrix), IDENTITY)).toBeLessThan(1e-12);
    }
    expect(bodyMatrices(world, 0).matrix).toEqual(bodyMatrices(world, 1).matrix);
  });

  it('packs an exposure as the shaders read it: columns padded to vec4, colour, jitter, extent, weight', () => {
    const e = bodyMatrices(world, 1.05, [0.25, -0.5]);
    const frame: BodyFrame = { shape: 'bola', width: 400, height: 200, colour: [255, 0, 51], motion: 0.6, exposures: [e, e, e, e] };
    const out = new Float32Array(EXPOSURE_FLOATS * 2).fill(7);
    packExposure(frame, 1, 34.11, out, EXPOSURE_FLOATS);
    expect([...out.subarray(0, EXPOSURE_FLOATS)].every((v) => v === 7)).toBe(true);
    const u = out.subarray(EXPOSURE_FLOATS);
    for (let col = 0; col < 3; col++) {
      for (let row = 0; row < 3; row++) {
        expect(u[col * 4 + row]).toBeCloseTo(e.matrix[row]![col]!, 6);
        expect(u[12 + col * 4 + row]).toBeCloseTo(e.normal[row]![col]!, 6);
      }
      expect(u[col * 4 + 3]).toBe(0);
    }
    expect(u[24]).toBe(1);
    expect(u[25]).toBe(0);
    expect(u[26]).toBeCloseTo(0.2, 6);
    expect(u[27]).toBeCloseTo(0.6, 6);
    expect(u[28]).toBeCloseTo(2 * 0.25 / 400, 9);
    expect(u[29]).toBeCloseTo(2 * -0.5 / 200, 9);
    expect(u[30]).toBeCloseTo(34.11, 4);
    expect(u[31]).toBe(0.25);
  });

  it('sizes the targets: the RGBA16F sum and its 16-bit depth, within 8 MB for a 900 px face', () => {
    expect(targetBytes(100, 100)).toBe(100 * 100 * 10);
    expect(targetBytes(900, 900)).toBeLessThanOrEqual(8 * 1024 * 1024);
  });

  it('draws a still body as 8 copies of its pose, each at its own jitter', () => {
    const still = stillExposures(world, 1.02);
    expect(still).toHaveLength(MIN_EXPOSURES);
    expect(MIN_EXPOSURES).toBe(8);
    still.forEach((e, i) => {
      expect(e.matrix).toEqual(bodyMatrices(world, 1.02).matrix);
      expect(e.jitter).toEqual(exposureJitter(i));
    });
  });
});
