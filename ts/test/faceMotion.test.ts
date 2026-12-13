import { describe, expect, it } from 'vitest';
import { FaceMotion, NEUTRAL_POSE as NEUTRAL, easeInOut, perFrame, type FacePose } from '../src/core/faceMotion.js';
import {
  BLINK_CLOSED_SCALE, BREATH_MAX_EM, BREATH_RATE_PER_MS, DRIFT_MAX_DEG, EYE_DIVERGENCE, FRAME_MS,
  HEAD_AROUND_DEG, HEAD_ENVELOPE_DEG, LOOK_FOLLOW_MS, SACCADE_RANGE_EM, SLEEP_BREATH_RATE,
} from '../src/core/motionConstants.js';
import { seededRandom } from '../src/core/random.js';

/*
 * MindFace's motion, ported with a seeded random and a fake clock:
 * the tests drive `tick(now)` with chosen timestamps, so every timing is exact.
 */

/** A face started at t = 0 and stepped every `step` ms until `until`; returns the poses. */
function run(motion: FaceMotion, from: number, until: number, step = FRAME_MS, onFrame?: (t: number, pose: FacePose) => void) {
  const poses: Array<[number, FacePose]> = [];
  for (let t = from; t <= until + 1e-9; t += step) {
    const pose = motion.tick(t);
    poses.push([t, pose]);
    onFrame?.(t, pose);
  }
  return poses;
}

/** A random source that always returns `value` (every draw lands at the same place in its range). */
const constant = (value: number) => () => value;

/** The full motion but the micro-drift, so a test can see when the head itself starts to move. */
const NO_DRIFT = { saccadeFloorEm: 0, saccades: true, drift: false, breath: true };

describe('easeInOut and per-frame factors', () => {
  it('is MF\'s cubic: 0, ½ and 1 at the ends and the middle, symmetric', () => {
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(0.5)).toBe(0.5);
    expect(easeInOut(1)).toBe(1);
    expect(easeInOut(0.25)).toBeCloseTo(0.0625);
    for (const p of [0.1, 0.3, 0.45]) expect(easeInOut(p) + easeInOut(1 - p)).toBeCloseTo(1);
  });

  it('normalises a per-60 Hz-frame factor by dt: exact at one frame, composable across frame rates', () => {
    expect(perFrame(0.4, FRAME_MS)).toBeCloseTo(0.4, 12);
    // One 33 ms step leaves exactly what two 16.7 ms steps do.
    const two60 = (1 - perFrame(0.4, FRAME_MS)) ** 2;
    expect(1 - perFrame(0.4, 2 * FRAME_MS)).toBeCloseTo(two60, 12);
    expect(perFrame(0.4, 0)).toBe(0);
  });
});

describe('FaceMotion: start-up and the clock', () => {
  it('stays neutral until started, then begins from the rest pose with the breath at phase 0', () => {
    const motion = new FaceMotion({ random: seededRandom(1) });
    expect(motion.tick(0)).toEqual({ rotX: 0, rotY: 0, rotZ: 0, breathEm: 0, leftEyeX: 0, rightEyeX: 0, eyeY: 0, eyeScaleY: 1 });
    motion.start();
    motion.tick(1000);
    // MF's first frame counts as 16 ms, whatever the timestamp.
    expect(motion.now).toBe(16);
    expect(motion.breath).toBeCloseTo(16 * BREATH_RATE_PER_MS);
  });

  it('schedules the first saccade at rand(500, 1500) ms and the first head move at rand(1000, 3000) ms', () => {
    // A constant draw of 0.9: the saccade at 500 + 0.9·1000, the move at 1000 + 0.9·2000, and no
    // micro-correction (0.9 ≥ 0.3%; MF can correct even before the first move, as the head starts
    // landed).
    const motion = new FaceMotion({ random: constant(0.9) });
    motion.configure(NO_DRIFT);
    motion.start();
    let firstEye = -1, firstHead = -1;
    run(motion, 0, 3200, 1, (_t, pose) => {
      if (firstEye < 0 && pose.leftEyeX !== 0) firstEye = motion.now;
      if (firstHead < 0 && Math.abs(pose.rotX) > 1e-9) firstHead = motion.now;
    });
    expect(firstEye).toBeGreaterThanOrEqual(1400);
    expect(firstEye).toBeLessThanOrEqual(1401);
    expect(firstHead).toBeGreaterThanOrEqual(2800);
    expect(firstHead).toBeLessThanOrEqual(2801);
  });

  it('clamps a step to 50 ms: a long gap (a hidden tab, a stall) never fires overdue timers in a burst', () => {
    const motion = new FaceMotion({ random: seededRandom(3) });
    motion.configure(NO_DRIFT);
    motion.start();
    motion.tick(0);
    motion.tick(60_000);
    expect(motion.now).toBe(16 + 50);
    // A minute away left the face where it was: no blink, no saccade, no head move yet.
    const pose = motion.tick(60_016);
    expect(pose.eyeScaleY).toBe(1);
    expect(pose.leftEyeX).toBe(0);
    expect(pose.rotX).toBe(0);
  });

  it('never wraps the breath (MF wrapped at 2π and its 2.1× harmonic jumped)', () => {
    const motion = new FaceMotion({ random: seededRandom(4) });
    motion.start();
    let last = -Infinity;
    let maxJump = 0;
    run(motion, 0, 20_000, FRAME_MS, (_t, pose) => {
      if (last > -Infinity) maxJump = Math.max(maxJump, Math.abs(pose.breathEm - last));
      last = pose.breathEm;
    });
    expect(motion.breath).toBeGreaterThan(2 * Math.PI * 4);
    // The fastest the breath moves in one 60 Hz frame is its slope, ~ (24+2.1·5)/288 · 0.0013 · 16.7.
    expect(maxJump).toBeLessThan(BREATH_MAX_EM * 2.1 * BREATH_RATE_PER_MS * FRAME_MS);
  });
});

describe('FaceMotion: the breath rate (asleep)', () => {
  it('breathes at 0.6× while asleep: the phase advances 0.6 as fast, and back to 1× on waking', () => {
    const awake = new FaceMotion({ random: seededRandom(1) });
    const asleep = new FaceMotion({ random: seededRandom(1) });
    expect(awake.breathRate).toBe(1);
    asleep.breathRate = SLEEP_BREATH_RATE;
    expect(SLEEP_BREATH_RATE).toBe(0.6);
    awake.start(); asleep.start();
    run(awake, 0, 3000); run(asleep, 0, 3000);
    expect(asleep.breath).toBeCloseTo(awake.breath * 0.6, 9);
    const before = asleep.breath;
    asleep.breathRate = 1;
    run(asleep, 3000 + FRAME_MS, 4000);
    // Only the rate changes: the phase carries on from where it was (no jump).
    expect(asleep.breath - before).toBeCloseTo(60 * FRAME_MS * BREATH_RATE_PER_MS, 6);
  });

  it('keeps the breath\'s shape and reach: the same curve, stretched in time', () => {
    const asleep = new FaceMotion({ random: seededRandom(2) });
    asleep.configure(NO_DRIFT);
    asleep.breathRate = SLEEP_BREATH_RATE;
    asleep.start();
    let reach = 0;
    run(asleep, 0, 20_000, FRAME_MS, (_t, pose) => { reach = Math.max(reach, Math.abs(pose.breathEm)); });
    expect(reach).toBeLessThanOrEqual(BREATH_MAX_EM + 1e-12);
    expect(reach).toBeGreaterThan(BREATH_MAX_EM * 0.8);
  });
});

describe('FaceMotion: blink', () => {
  it('closes in 50 ms to scaleY 0.1, holds 30 ms, opens in 80 ms', () => {
    const motion = new FaceMotion({ random: constant(0.9) }); // no double blink (0.9 ≥ 0.3)
    motion.start();
    motion.tick(0);
    motion.triggerBlink();
    const scales = run(motion, 1, 400, 1).map(([, pose]) => pose.eyeScaleY);
    const start = scales.findIndex((s) => s < 1);
    const closed = scales.findIndex((s) => s <= BLINK_CLOSED_SCALE + 1e-12);
    const open = scales.findIndex((s, i) => i > closed && s === 1);
    // The first frame of the blink only starts it; 49 more reach 0.1 at 50 ms.
    expect(closed - start).toBe(49);
    expect(Math.min(...scales)).toBeCloseTo(BLINK_CLOSED_SCALE, 12);
    // closed for 30 ms, then 80 ms to open.
    expect(open - closed).toBe(30 + 80);
  });

  it('blinks every 1.8-4.5 s, and 30% of blinks come back for a second one 100-200 ms later', () => {
    const motion = new FaceMotion({ random: seededRandom(11) });
    motion.start();
    const starts: number[] = [];
    let was = 1;
    run(motion, 0, 600_000, 10, (_t, pose) => {
      if (was === 1 && pose.eyeScaleY < 1) starts.push(motion.now);
      was = pose.eyeScaleY;
    });
    const gaps = starts.slice(1).map((s, i) => s - starts[i]!);
    const doubles = gaps.filter((g) => g < 1000);
    const singles = gaps.filter((g) => g >= 1000);
    for (const g of doubles) { expect(g).toBeGreaterThanOrEqual(160 + 100 - 10); expect(g).toBeLessThanOrEqual(160 + 200 + 20); }
    for (const g of singles) { expect(g).toBeGreaterThanOrEqual(160 + 1800 - 10); expect(g).toBeLessThanOrEqual(160 + 4500 + 20); }
    const share = doubles.length / (doubles.length + singles.length - doubles.length);
    expect(share).toBeGreaterThan(0.2);
    expect(share).toBeLessThan(0.4);
  });

  it('triggerBlink does nothing while a blink is under way', () => {
    const motion = new FaceMotion({ random: constant(0.9) });
    motion.start(); motion.tick(0);
    motion.triggerBlink();
    motion.tick(10); motion.tick(20);
    expect(motion.blinking).toBe(true);
    motion.triggerBlink();
    const closes = run(motion, 21, 600, 1).filter(([, p], i, all) => i > 0 && all[i - 1]![1].eyeScaleY === 1 && p.eyeScaleY < 1);
    expect(closes).toHaveLength(0);
  });
});

describe('FaceMotion: saccades with divergence', () => {
  it('keeps the eyes inside vw(30) × vw(20), the outward eye 1.15×, the inward 0.85×', () => {
    const motion = new FaceMotion({ random: seededRandom(5) });
    motion.start();
    let seenOut = false;
    run(motion, 0, 60_000, FRAME_MS, (_t, pose) => {
      expect(Math.abs(pose.eyeY)).toBeLessThanOrEqual(SACCADE_RANGE_EM.y + 1e-12);
      expect(Math.abs(pose.leftEyeX)).toBeLessThanOrEqual(SACCADE_RANGE_EM.x * 1.15 + 1e-12);
      if (pose.leftEyeX < 0) { expect(pose.leftEyeX / pose.rightEyeX).toBeCloseTo(1.15 / 0.85); seenOut = true; }
      if (pose.leftEyeX > 0) expect(pose.rightEyeX / pose.leftEyeX).toBeCloseTo(1.15 / 0.85);
    });
    expect(seenOut).toBe(true);
  });

  it('drops a fine saccade below the size\'s floor, and every saccade when the range is under it', () => {
    const still = new FaceMotion({ random: seededRandom(6) });
    still.configure({ saccadeFloorEm: Infinity, saccades: false, drift: true, breath: true });
    still.start();
    run(still, 0, 20_000, FRAME_MS, (_t, pose) => expect(pose.leftEyeX).toBe(0));

    const coarse = new FaceMotion({ random: seededRandom(6) });
    coarse.configure({ saccadeFloorEm: SACCADE_RANGE_EM.x, saccades: true, drift: true, breath: true });
    coarse.start();
    const targets = new Set<number>();
    let last = 0;
    run(coarse, 0, 60_000, FRAME_MS, (_t, pose) => {
      if (Math.abs(pose.leftEyeX - last) > 1e-3) targets.add(Math.round(pose.leftEyeX * 1e3));
      last = pose.leftEyeX;
    });
    // Only jumps of at least the floor happened; the free face makes many more.
    const free = new FaceMotion({ random: seededRandom(6) });
    free.start();
    const freeTargets = new Set<number>();
    last = 0;
    run(free, 0, 60_000, FRAME_MS, (_t, pose) => {
      if (Math.abs(pose.leftEyeX - last) > 1e-3) freeTargets.add(Math.round(pose.leftEyeX * 1e3));
      last = pose.leftEyeX;
    });
    expect(targets.size).toBeLessThan(freeTargets.size);
  });
});

describe('FaceMotion: the head', () => {
  it('stays inside the envelope through a long day of moves, looks, speech and gestures (seeded)', () => {
    for (const seed of [1, 2, 3]) {
      const random = seededRandom(seed);
      const motion = new FaceMotion({ random: seededRandom(seed * 7) });
      motion.start();
      const words = ['muy', 'bien', 'pero', 'casa', 'perro', 'claro', 'hola', 'gato'];
      const punct = ['', '', ',', '.', '?', '!', ';'];
      let text = '';
      run(motion, 0, 10 * 60_000, FRAME_MS, (t, pose) => {
        const r = random();
        if (r < 0.002) motion.lookAtCamera(2000);
        else if (r < 0.004) motion.setSpeaking(!motion.speaking);
        else if (r < 0.06 && motion.speaking) {
          const word = words[Math.floor(random() * words.length)]!;
          text += ` ${word}${punct[Math.floor(random() * punct.length)]!}`;
          motion.onSpeechBoundary(word, text);
        } else if (r < 0.0605) motion.triggerBlink();
        expect(Math.abs(pose.rotX), `t=${t}`).toBeLessThanOrEqual(HEAD_ENVELOPE_DEG.x + DRIFT_MAX_DEG.x + 1e-9);
        expect(Math.abs(pose.rotY), `t=${t}`).toBeLessThanOrEqual(HEAD_ENVELOPE_DEG.y + DRIFT_MAX_DEG.y + 1e-9);
        expect(Math.abs(pose.rotZ), `t=${t}`).toBeLessThanOrEqual(HEAD_ENVELOPE_DEG.z + 1e-9);
        expect(Math.abs(pose.breathEm)).toBeLessThanOrEqual(BREATH_MAX_EM + 1e-12);
      });
    }
  }, 30_000); // three seeded days: about 4 s on a CI runner

  it('looks at the camera: lands on ±0.5° × ±0.8° within 0.7·1.15 s and holds 2 s', () => {
    // A constant draw of 0.9 never starts a micro-correction (0.9 ≥ 0.3%), so the hold is exact.
    const motion = new FaceMotion({ random: constant(0.9) });
    motion.configure(NO_DRIFT);
    motion.start();
    run(motion, 0, 6000, FRAME_MS);
    expect(Math.abs(motion.tick(6000 + FRAME_MS).rotY)).toBeGreaterThan(2); // looking around (0.9 ≥ 65%)
    motion.lookAtCamera(2000);
    const look = motion.now;
    // 0.9 in [400, 700] is 670 ms for X, × 1.12 for Y = 750 ms; then 2 s of hold.
    const frames: Array<[number, FacePose]> = [];
    run(motion, 6000 + 2 * FRAME_MS, 6000 + 4000, FRAME_MS, (_t, pose) => frames.push([motion.now - look, pose]));
    const held = frames.filter(([dt]) => dt >= 760 && dt <= 750 + 2000 - 20);
    expect(held.length).toBeGreaterThan(100);
    for (const [, pose] of held) {
      expect(pose.rotX).toBeCloseTo(-0.5 + 0.9 * 1, 9);
      expect(pose.rotY).toBeCloseTo(-0.8 + 0.9 * 1.6, 9);
    }
    // Then the ambient move resumes.
    expect(frames.some(([dt, pose]) => dt > 2800 && Math.abs(pose.rotY) > 2)).toBe(true);
  });

  it('a look holds the head near the camera through any micro-correction (seeded)', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const motion = new FaceMotion({ random: seededRandom(seed) });
      motion.configure(NO_DRIFT);
      motion.start();
      run(motion, 0, 6000, FRAME_MS);
      motion.lookAtCamera(2000);
      const look = motion.now;
      run(motion, 6000 + FRAME_MS, 6000 + 2700, FRAME_MS, (_t, pose) => {
        if (motion.now - look < 805) return;
        // The look's target, plus MF's micro-corrections after landing (±1.5° × ±2°, arc ±0.5°).
        expect(Math.abs(pose.rotX)).toBeLessThanOrEqual(0.5 + 1.5 * 2 + 0.5);
        expect(Math.abs(pose.rotY)).toBeLessThanOrEqual(0.8 + 2 * 2 + 0.5);
      });
    }
  });

  it('a look is ignored while stopped', () => {
    const motion = new FaceMotion({ random: seededRandom(2) });
    motion.configure(NO_DRIFT);
    motion.lookAtCamera(2000);
    motion.start();
    motion.tick(0);
    expect(motion.tick(10).rotX).toBe(0);
  });

  it('speaking anchors the head near the camera and blocks the ambient move; leaving resumes it', () => {
    const motion = new FaceMotion({ random: seededRandom(9) });
    motion.configure({ saccadeFloorEm: 0, saccades: true, drift: false, breath: true });
    motion.start();
    run(motion, 0, 5000, FRAME_MS);
    motion.setSpeaking(true);
    expect(motion.speaking).toBe(true);
    const speaking = run(motion, 5000 + FRAME_MS, 25_000, FRAME_MS);
    // With no gestures the head settles on the speech base (±0.8° × ±1°) and stays there.
    for (const [, pose] of speaking.filter(([t]) => t > 12_000)) {
      expect(Math.abs(pose.rotX)).toBeLessThanOrEqual(0.8 + 1e-6);
      expect(Math.abs(pose.rotY)).toBeLessThanOrEqual(1 + 1e-6);
    }
    motion.setSpeaking(false);
    const after = run(motion, 25_000 + FRAME_MS, 45_000, FRAME_MS);
    const moved = after.some(([, pose]) => Math.abs(pose.rotY) > 1.2);
    expect(moved).toBe(true);
  });

  it('eases the speech tilt (Z) back to level outside speech (a documented deviation)', () => {
    const motion = new FaceMotion({ random: constant(0.95) }); // every word gets a gesture with Z
    motion.configure({ saccadeFloorEm: 0, saccades: false, drift: false, breath: false });
    motion.start();
    motion.tick(0);
    motion.setSpeaking(true);
    motion.onSpeechBoundary('claro', 'Claro.');
    const during = run(motion, 1, 1000, FRAME_MS).map(([, p]) => Math.abs(p.rotZ));
    expect(Math.max(...during)).toBeGreaterThan(1);
    motion.setSpeaking(false);
    const after = run(motion, 1001, 8000, FRAME_MS);
    expect(Math.abs(after.at(-1)![1].rotZ)).toBeLessThan(0.01);
  });

  it('queues at most two gestures and drops the oldest; words outside speech do nothing', () => {
    const motion = new FaceMotion({ random: constant(0.1) });
    motion.start(); motion.tick(0);
    motion.onSpeechBoundary('muy', 'muy');
    expect(motion.queuedGestures).toBe(0);
    motion.setSpeaking(true);
    for (const word of ['muy', 'mucho', 'nunca', 'siempre']) motion.onSpeechBoundary(word, word);
    expect(motion.queuedGestures).toBe(2);
  });
});

describe('FaceMotion: following a look target (the loader\'s pointer)', () => {
  const follow = (motion: FaceMotion, nx: number, ny: number, from: number, until: number, every = 500) => {
    let last: FacePose = NEUTRAL;
    run(motion, from, until, FRAME_MS, (t, pose) => {
      if (Math.floor(t / every) !== Math.floor((t - FRAME_MS) / every)) motion.lookAt(nx, ny);
      last = pose;
    });
    return last;
  };

  it('turns the head and the eyes towards the target side: right, left, up, down', () => {
    const cases = [[1, 0], [-1, 0], [0, -1], [0, 1]] as const;
    for (const [nx, ny] of cases) {
      const motion = new FaceMotion({ random: seededRandom(3) });
      motion.configure(NO_DRIFT);
      motion.start();
      const pose = follow(motion, nx, ny, 0, 2000);
      if (nx !== 0) {
        expect(Math.sign(pose.rotY), `head ${nx},${ny}`).toBe(nx);
        expect(Math.sign(pose.leftEyeX), `eyes ${nx},${ny}`).toBe(nx);
        expect(Math.sign(pose.rightEyeX)).toBe(nx);
      }
      // Up (ny < 0) lifts the chin (rotateX > 0) and the eyes (y < 0, screen down).
      if (ny !== 0) {
        expect(Math.sign(pose.rotX), `head ${nx},${ny}`).toBe(-ny);
        expect(Math.sign(pose.eyeY), `eyes ${nx},${ny}`).toBe(ny);
      }
    }
  });

  it('clamps the target to MF\'s look-around: ±8° × ±12° for the head, ±vw(30) × ±vw(20) for the eyes', () => {
    const motion = new FaceMotion({ random: seededRandom(4) });
    motion.configure(NO_DRIFT);
    motion.start();
    let worst = { x: 0, y: 0, ex: 0, ey: 0 };
    let last: FacePose = NEUTRAL;
    run(motion, 0, 4000, FRAME_MS, (t, pose) => {
      motion.lookAt(t % 1000 < 500 ? 7 : -9, t % 1000 < 500 ? -5 : 40);
      worst = { x: Math.max(worst.x, Math.abs(pose.rotX)), y: Math.max(worst.y, Math.abs(pose.rotY)),
        ex: Math.max(worst.ex, Math.abs(pose.leftEyeX), Math.abs(pose.rightEyeX)), ey: Math.max(worst.ey, Math.abs(pose.eyeY)) };
      last = pose;
    });
    expect(worst.x).toBeLessThanOrEqual(HEAD_AROUND_DEG.x + 1e-9);
    expect(worst.y).toBeLessThanOrEqual(HEAD_AROUND_DEG.y + 1e-9);
    expect(worst.ex).toBeLessThanOrEqual(SACCADE_RANGE_EM.x * EYE_DIVERGENCE.out + 1e-12);
    expect(worst.ey).toBeLessThanOrEqual(SACCADE_RANGE_EM.y + 1e-12);
    // A held corner target reaches the clamp.
    const held = new FaceMotion({ random: seededRandom(4) });
    held.configure(NO_DRIFT);
    held.start();
    last = follow(held, 5, 5, 0, 3000, 200);
    expect(last.rotY).toBeCloseTo(HEAD_AROUND_DEG.y, 1);
    expect(last.rotX).toBeCloseTo(-HEAD_AROUND_DEG.x, 1);
    expect(last.eyeY).toBeCloseTo(SACCADE_RANGE_EM.y, 3);
  });

  it('overrides the ambient move and the random saccades while fresh, then hands back to them', () => {
    const motion = new FaceMotion({ random: seededRandom(11) });
    motion.configure(NO_DRIFT);
    motion.start();
    // Following for 8 s: the head holds the target through what would be several ambient moves.
    const poses: FacePose[] = [];
    run(motion, 0, 8000, FRAME_MS, (t, pose) => {
      if (Math.floor(t / 400) !== Math.floor((t - FRAME_MS) / 400)) motion.lookAt(0.5, 0);
      if (t > 1500) poses.push(pose);
    });
    for (const pose of poses) {
      expect(pose.rotY).toBeCloseTo(0.5 * HEAD_AROUND_DEG.y, 1);
      expect(pose.leftEyeX).toBeCloseTo(0.5 * SACCADE_RANGE_EM.x * EYE_DIVERGENCE.in, 3);
    }
    expect(motion.following).toBe(true);
    // No more pointer: after LOOK_FOLLOW_MS the ambient behaviour takes the face again.
    const after: FacePose[] = [];
    run(motion, 8000 + FRAME_MS, 8000 + LOOK_FOLLOW_MS - 100, FRAME_MS);
    expect(motion.following).toBe(true);
    run(motion, 8000 + LOOK_FOLLOW_MS, 20_000, FRAME_MS, (_t, pose) => after.push(pose));
    expect(motion.following).toBe(false);
    expect(after.some((p) => Math.abs(p.rotY - 0.5 * HEAD_AROUND_DEG.y) > 1)).toBe(true);
    expect(after.some((p) => Math.abs(p.leftEyeX - 0.5 * SACCADE_RANGE_EM.x * EYE_DIVERGENCE.in) > 0.01)).toBe(true);
  });

  it('keeps blinking and breathing while it follows', () => {
    const motion = new FaceMotion({ random: seededRandom(12) });
    motion.start();
    let blinked = false; let breath = 0;
    run(motion, 0, 9000, FRAME_MS, (t, pose) => {
      motion.lookAt(Math.sin(t / 700), Math.cos(t / 900));
      if (pose.eyeScaleY < 0.5) blinked = true;
      breath = Math.max(breath, Math.abs(pose.breathEm));
    });
    expect(blinked).toBe(true);
    expect(breath).toBeGreaterThan(0.05);
  });

  it('ignores a target while stopped, a non-finite one, and leaves speech and knocked alone', () => {
    const motion = new FaceMotion({ random: seededRandom(13) });
    motion.lookAt(1, 1);
    expect(motion.following).toBe(false);
    motion.start();
    motion.lookAt(Number.NaN, 0);
    expect(motion.following).toBe(false);
    motion.setMode('knocked');
    motion.lookAt(1, 0);
    const pose = run(motion, 0, 500).at(-1)![1];
    expect(pose.rotY).toBe(0);
  });
});

describe('FaceMotion: knocked', () => {
  it('holds every part still while the breath phase keeps advancing', () => {
    const motion = new FaceMotion({ random: seededRandom(12) });
    motion.start();
    run(motion, 0, 4000, FRAME_MS);
    motion.setMode('knocked');
    const phase = motion.breath;
    const poses = run(motion, 4000 + FRAME_MS, 14_000, FRAME_MS);
    for (const [, pose] of poses) expect(pose).toEqual({ rotX: 0, rotY: 0, rotZ: 0, breathEm: 0, leftEyeX: 0, rightEyeX: 0, eyeY: 0, eyeScaleY: 1 });
    expect(motion.breath).toBeGreaterThan(phase);
    expect(motion.speaking).toBe(false);
    motion.triggerBlink();
    expect(run(motion, 14_000 + FRAME_MS, 15_000, FRAME_MS).every(([, p]) => p.eyeScaleY === 1)).toBe(true);
  });

  it('recovers with a saccade at rand(400, 1200) ms and a head move at rand(600, 1800) ms', () => {
    const motion = new FaceMotion({ random: constant(0.9) });
    motion.configure(NO_DRIFT);
    motion.start();
    run(motion, 0, 1000, FRAME_MS);
    motion.setMode('knocked');
    run(motion, 1000 + FRAME_MS, 3000, FRAME_MS);
    motion.setMode('normal');
    const back = motion.now;
    let eye = -1, head = -1;
    run(motion, 3001, 6000, 1, (_t, pose) => {
      if (eye < 0 && pose.leftEyeX !== 0) eye = motion.now - back;
      if (head < 0 && Math.abs(pose.rotX) > 1e-9) head = motion.now - back;
    });
    expect(eye).toBeGreaterThanOrEqual(400 + 0.9 * 800); expect(eye).toBeLessThanOrEqual(400 + 0.9 * 800 + 1.01);
    expect(head).toBeGreaterThanOrEqual(600 + 0.9 * 1200); expect(head).toBeLessThanOrEqual(600 + 0.9 * 1200 + 1.01);
  });
});

describe('FaceMotion: frame rate', () => {
  it('reaches the same head and breath at 30 fps as at 60 fps (dt-based)', () => {
    const at = (fps: number) => {
      const motion = new FaceMotion({ random: constant(0.9) });
      motion.configure({ saccadeFloorEm: 0, saccades: true, drift: true, breath: true });
      motion.start();
      const out = new Map<number, FacePose>();
      const step = 1000 / fps;
      for (let i = 0; i * step <= 6000; i++) {
        const t = i * step;
        const pose = motion.tick(t);
        if (i % (fps / 30) === 0) out.set(Math.round(motion.now), pose);
      }
      motion.setSpeaking(true);
      for (let i = Math.ceil(6000 / step) + 1; i * step <= 12_000; i++) {
        const pose = motion.tick(i * step);
        if (i % (fps / 30) === 0) out.set(Math.round(motion.now), pose);
      }
      return out;
    };
    const slow = at(30);
    const fast = at(60);
    let compared = 0;
    for (const [t, pose] of slow) {
      const other = fast.get(t);
      if (!other || t < 500) continue;
      compared++;
      expect(pose.breathEm).toBeCloseTo(other.breathEm, 9);
      // The head's eases are time-based; a move starts on the first frame past its time, so the
      // two rates may start it up to one 30 fps frame apart.
      expect(Math.abs(pose.rotX - other.rotX)).toBeLessThan(0.6);
      expect(Math.abs(pose.rotY - other.rotY)).toBeLessThan(0.6);
    }
    expect(compared).toBeGreaterThan(300);
    // Settled on the speech base, they agree to a hair.
    const end = [...slow.keys()].at(-1)!;
    expect(slow.get(end)!.rotX).toBeCloseTo(fast.get(end)!.rotX, 3);
  });
});
