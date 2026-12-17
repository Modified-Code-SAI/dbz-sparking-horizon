/**
 * Pure 3D Vector Math, Swept Collision Helpers & Deterministic 5-Zone
 * Analytical Terrain Heightfields (`wasteland`, `namek`, `dying_namek`, `tournament`, `time_chamber`).
 * Shared identically by `src/sim/` physics and Three.js `createOpenWorldTerrain()`.
 */

export const ARENA_HALF_SPAN = 220.0;
export const SKY_CEILING_Y = 145.0;
export const TOURNAMENT_RING_HALF_SPAN = 18.0;
export const TOURNAMENT_RING_OUT_SPAN = 18.2;
export const TOURNAMENT_RING_DECK_Y = 2.4;

export function v3(x = 0, y = 0, z = 0) {
  return { x, y, z };
}

export function vClone(a) {
  return { x: a.x, y: a.y, z: a.z };
}

export function vAdd(a, b) {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function vSub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function vScale(a, s) {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

export function vDot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function vCross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function vLen(a) {
  return Math.hypot(a.x, a.y, a.z);
}

export function vDist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function vNorm(a, fallback = { x: 0, y: 0, z: -1 }) {
  const l = Math.hypot(a.x, a.y, a.z);
  if (l > 1e-6 && Number.isFinite(l)) {
    return { x: a.x / l, y: a.y / l, z: a.z / l };
  }
  return { x: fallback.x, y: fallback.y, z: fallback.z };
}

export function vLerp(a, b, t) {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

export function clamp(val, lo, hi) {
  return Math.max(lo, Math.min(hi, val));
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / Math.max(edge1 - edge0, 1e-6), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

export function isFiniteVec3(v) {
  return (
    v != null &&
    Number.isFinite(v.x) &&
    Number.isFinite(v.y) &&
    Number.isFinite(v.z)
  );
}

/**
 * Closest distance between two 3D line segments P0-P1 and Q0-Q1 plus midpoint.
 */
export function segmentToSegmentDistance(p0, p1, q0, q1) {
  const u = vSub(p1, p0);
  const v = vSub(q1, q0);
  const w = vSub(p0, q0);
  const a = vDot(u, u);
  const b = vDot(u, v);
  const c = vDot(v, v);
  const d = vDot(u, w);
  const e = vDot(v, w);
  const D = a * c - b * b;

  let sc = 0.0;
  let tc = 0.0;
  if (D < 1e-6) {
    sc = 0.0;
    tc = b > c ? d / Math.max(b, 1e-6) : e / Math.max(c, 1e-6);
  } else {
    sc = (b * e - c * d) / D;
    tc = (a * e - b * d) / D;
  }
  sc = clamp(sc, 0.0, 1.0);
  tc = clamp(tc, 0.0, 1.0);

  const cp = vAdd(p0, vScale(u, sc));
  const cq = vAdd(q0, vScale(v, tc));
  return {
    distance: vDist(cp, cq),
    pointA: cp,
    pointB: cq,
    midpoint: vLerp(cp, cq, 0.5),
    tA: sc,
    tB: tc,
  };
}

/**
 * Distance from point P to segment A-B.
 */
export function pointToSegmentDistance(p, a, b) {
  const ab = vSub(b, a);
  const lenSq = vDot(ab, ab);
  const t = lenSq > 1e-6 ? clamp(vDot(vSub(p, a), ab) / lenSq, 0.0, 1.0) : 0.0;
  const closest = vAdd(a, vScale(ab, t));
  return { distance: vDist(p, closest), closest, t };
}

/**
 * World Tournament Ring-Out boundary predicate.
 * Returns true whenever (x, z) is outside the 36.4m x 36.4m ring deck perimeter.
 */
export function isOutsideTournamentRing(x = 0, z = 0) {
  return Math.abs(x) > TOURNAMENT_RING_OUT_SPAN || Math.abs(z) > TOURNAMENT_RING_OUT_SPAN;
}

export function getWaterLevel(zoneId = 'wasteland') {
  if (zoneId === 'namek' || zoneId === 'dying_namek') return 0.4;
  if (zoneId === 'tournament' || zoneId === 'time_chamber') return -4.0;
  return -1.6;
}

/**
 * Analytical deterministic terrain height shared identically between physics & WebGL terrain mesh.
 * - 'wasteland': Winding Gizard canyon river at y ~ -3.2m (water y = -1.6m),
 *   broad ochre battle plateaus (y = 0.2m..4.8m), and outer canyon rim walls (y = 14m..28m).
 * - 'namek' / 'dying_namek': Luminous Namekian archipelago sea / volcanic magma sea (y = 0.4m)
 *   with 5 island plateaus (y = 2.4m..9.5m) and shallow shoals.
 * - 'tournament': Flat elevated World Tournament stone ring deck (y = 2.4m inside |x|<=18 && |z|<=18)
 *   with outer Tenkaichi grounds grass at y = 0.0m.
 * - 'time_chamber': Infinite flat marble void at y = 0.0m.
 */
export function sampleTerrainHeight(zoneId = 'wasteland', x = 0, z = 0) {
  if (zoneId === 'time_chamber') {
    return 0.0;
  }

  if (zoneId === 'tournament') {
    const ax = Math.abs(x);
    const az = Math.abs(z);
    if (ax <= TOURNAMENT_RING_HALF_SPAN && az <= TOURNAMENT_RING_HALF_SPAN) {
      return TOURNAMENT_RING_DECK_Y;
    }
    const edgeDist = Math.max(ax, az);
    if (edgeDist <= TOURNAMENT_RING_OUT_SPAN) {
      const t = (edgeDist - TOURNAMENT_RING_HALF_SPAN) / (TOURNAMENT_RING_OUT_SPAN - TOURNAMENT_RING_HALF_SPAN);
      return TOURNAMENT_RING_DECK_Y * (1.0 - clamp(t, 0.0, 1.0));
    }
    return 0.0;
  }

  const r = Math.hypot(x, z);
  if (zoneId === 'namek' || zoneId === 'dying_namek') {
    // 5 iconic Namek islands + outer ring islets rising out of emerald sea (or molten lava in dying_namek)
    const islands = [
      { cx: 0, cz: 0, rx: 40, rz: 36, h: 4.2 },
      { cx: -74, cz: -46, rx: 38, rz: 34, h: 7.4 },
      { cx: 78, cz: -52, rx: 42, rz: 36, h: 8.2 },
      { cx: -68, cz: 66, rx: 36, rz: 38, h: 6.8 },
      { cx: 72, cz: 62, rx: 40, rz: 34, h: 9.0 },
      { cx: 0, cz: -128, rx: 46, rz: 30, h: 11.2 },
      { cx: 0, cz: 132, rx: 48, rz: 32, h: 10.4 },
    ];
    let h = -2.4;
    for (const isl of islands) {
      const dx = (x - isl.cx) / isl.rx;
      const dz = (z - isl.cz) / isl.rz;
      const d = Math.hypot(dx, dz);
      if (d < 1.35) {
        const plateau = 1.0 - smoothstep(0.55, 1.25, d);
        const crest = isl.h * plateau;
        h = Math.max(h, -2.4 + (crest + 2.4));
      }
    }
    const undul =
      Math.sin(x * 0.045) * Math.cos(z * 0.042) * 0.85 +
      Math.sin((x + z) * 0.11) * 0.28;
    // Outer lagoon boundary cliffs beyond 185m
    const rim = smoothstep(178.0, 224.0, r) * 16.0;
    return h + undul * (h > 0.2 ? 1.0 : 0.35) + rim;
  }

  // 'wasteland' — Gizard Wasteland Canyon + Winding River + Terraced Mesas
  const riverCenterX = Math.sin(z * 0.022) * 28.0 + Math.cos(z * 0.011) * 10.0;
  const distToRiver = Math.abs(x - riverCenterX);
  const riverCarve = 1.0 - smoothstep(11.0, 26.0, distToRiver);

  // Broad stepped canyon benches & gentle rocky undulation
  const undul =
    Math.sin(x * 0.028 + 0.4) * Math.cos(z * 0.024) * 2.2 +
    Math.sin(x * 0.075 - z * 0.06) * 0.65 +
    Math.cos(x * 0.16 + z * 0.14) * 0.22;

  // Mid-ring natural battle terraces
  const terraceNoise = Math.sin(x * 0.017) * Math.sin(z * 0.019);
  const terraceStep = smoothstep(0.28, 0.72, terraceNoise) * 6.5 * smoothstep(32.0, 75.0, r);

  // Outer canyon rim rise (150m..225m)
  const rimRise = smoothstep(145.0, 218.0, r) * 24.0;

  let baseH = 1.4 + undul + terraceStep + rimRise;
  // Carve river valley cleanly below water level (-1.6m)
  baseH = baseH * (1.0 - riverCarve) + (-3.4 + Math.sin(z * 0.08) * 0.25) * riverCarve;
  return baseH;
}

export function sampleFloorOrWaterY(zoneId = 'wasteland', x = 0, z = 0) {
  return Math.max(sampleTerrainHeight(zoneId, x, z), getWaterLevel(zoneId));
}
