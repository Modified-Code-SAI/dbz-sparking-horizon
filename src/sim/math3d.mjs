/**
 * Pure 3D Vector Math, Swept Collision Helpers & Deterministic Dual-Zone
 * Analytical Terrain Heightfields (`wasteland` & `namek`).
 * Shared identically by `src/sim/` physics and Three.js `createOpenWorldTerrain()`.
 */

export const ARENA_HALF_SPAN = 220.0;
export const SKY_CEILING_Y = 145.0;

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

export const TOURNAMENT_RING_HALF = 16.5;
export const CELL_GAMES_RING_HALF = 18.0;

export function isInsideTournamentRing(x = 0, z = 0) {
  return Math.abs(x) <= TOURNAMENT_RING_HALF && Math.abs(z) <= TOURNAMENT_RING_HALF;
}

export function isInsideCellGamesRing(x = 0, z = 0) {
  return Math.abs(x) <= CELL_GAMES_RING_HALF && Math.abs(z) <= CELL_GAMES_RING_HALF;
}

export function getWaterLevel(zoneId = 'wasteland') {
  if (zoneId === 'namek') return 0.4;
  if (zoneId === 'tournament' || zoneId === 'time_chamber' || zoneId === 'cell_games' || zoneId === 'west_city') return -12.0;
  return -1.6;
}

/**
 * Analytical deterministic terrain height shared identically between physics & WebGL terrain mesh.
 * - 'wasteland': Winding Gizard canyon river at y ~ -3.2m (water y = -1.6m),
 *   broad ochre battle plateaus (y = 0.2m..4.8m), and outer canyon rim walls (y = 14m..28m).
 * - 'namek': Luminous Namekian archipelago sea (water y = 0.4m) with 7 grassy island plateaus.
 * - 'tournament': Raised 33m x 33m Tenkaichi Budokai tiled ring slab (y = 2.0m), outer grass
 *   ring-out floor (y = 0.0m), and terraced spectator stadium stands rising beyond r = 56m.
 * - 'time_chamber': Infinite smooth alabaster sparring floor (y = 0.0m) with a subtle
 *   elevated sanctuary courtyard terrace behind z = -34m.
 */
export function sampleTerrainHeight(zoneId = 'wasteland', x = 0, z = 0) {
  const r = Math.hypot(x, z);
  if (zoneId === 'tournament') {
    const cheb = Math.max(Math.abs(x), Math.abs(z));
    // Crisp raised stone fighting ring (|x|<=16.5, |z|<=16.5 -> y = 2.0m) with beveled step edge
    const ringSlab = (1.0 - smoothstep(16.2, 17.6, cheb)) * 2.0;
    // Flat coastal island courtyard floor (y = 0.0m) dipping gently past the 58m seawall parapet
    // so the 360-deg painted Papaya Island pagoda & ocean horizon vista remains completely unobstructed!
    const coastalDrop = smoothstep(59.0, 74.0, r) * 2.2;
    return ringSlab - coastalDrop;
  }
  if (zoneId === 'time_chamber') {
    // Crisp flat infinite white expanse with elevated sanctuary plinth to the north (-Z)
    const sanctDist = Math.hypot(x * 0.72, z + 52.0);
    const sanctTerrace = (1.0 - smoothstep(18.0, 26.0, sanctDist)) * 1.4;
    return sanctTerrace;
  }
  if (zoneId === 'cell_games') {
    // Elevated 36m x 36m carved marble Cell Games tournament ring (y = 2.4m) over canyon basin + jagged outer cliffs
    const cheb = Math.max(Math.abs(x), Math.abs(z));
    const marbleRing = (1.0 - smoothstep(17.7, 19.2, cheb)) * 2.4;
    const valleyMask = smoothstep(24.0, 42.0, r);
    const valleyUndul =
      (Math.sin(x * 0.042 + 0.6) * Math.cos(z * 0.038) * 1.45 + Math.sin((x - z) * 0.095) * 0.42) * valleyMask;
    const outerCliffs = smoothstep(125.0, 214.0, r) * 26.0;
    return marbleRing + valleyUndul + outerCliffs;
  }
  if (zoneId === 'west_city') {
    // Broad ruined urban avenues & Capsule Corp plaza with shallow blast trenches and rubble perimeter ridges
    const aveClear = Math.min(Math.abs(x), Math.abs(z));
    const curbBlend = smoothstep(14.0, 24.0, aveClear) * smoothstep(16.0, 34.0, r);
    const rubbleMound =
      (Math.sin(x * 0.055) * Math.cos(z * 0.052) * 1.35 + Math.cos((x + z) * 0.12) * 0.38) * curbBlend;
    const blastTrench =
      (1.0 - smoothstep(12.0, 24.0, Math.hypot(x - 28.0, z + 22.0))) * -0.75;
    const outerRuins = smoothstep(142.0, 218.0, r) * 14.0;
    return rubbleMound + blastTrench + outerRuins;
  }
  if (zoneId === 'namek') {
    // 5 iconic Namek islands + outer ring islets rising out of emerald sea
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
