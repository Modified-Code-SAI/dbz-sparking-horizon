/**
 * Deterministic Mulberry32 PRNG for reproducible 60 Hz simulation,
 * online lockstep/snapshot parity, and 100-seed bot playtests.
 * Zero DOM / Zero Three.js dependencies.
 */

export function createSeededRng(seed = 1337) {
  let a = (Number(seed) >>> 0) || 1;
  return function nextFloat() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rngRange(rng, min, max) {
  return min + (max - min) * rng();
}
