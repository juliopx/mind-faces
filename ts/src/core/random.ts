/** A uniform draw in [min, max) from an injected source (MF's `randomRange`). */
export function randomRange(random: () => number, min: number, max: number): number {
  return min + random() * (max - min);
}

/** A small seeded generator (mulberry32) for tests and reproducible runs; production passes
 *  `Math.random`. Returns floats in [0, 1). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
