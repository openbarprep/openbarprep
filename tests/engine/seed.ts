/**
 * A tiny deterministic pseudo-random generator for the engine's property tests.
 *
 * The engine was copied from the earlier app, whose property tests used
 * `fast-check`. That library is not a dependency here and this task was scoped
 * to add only `ts-fsrs`, so the same properties are asserted by looping over
 * many seeds from this generator instead. It is a 32-bit mulberry32: same seed,
 * same sequence, so a failure is always reproducible.
 */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A uniform double in [min, max]. */
export function between(r: () => number, min: number, max: number): number {
  return min + r() * (max - min);
}
