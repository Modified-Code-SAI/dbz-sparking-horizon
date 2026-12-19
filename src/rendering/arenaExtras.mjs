/**
 * v15.0 AAA Arena Extensions — World Martial Arts Tournament Ring, Hyperbolic Time Chamber,
 * AI Botanical Foliage Scattering, Atmospheric Height Fog & Dynamic Crumbling Volcanic Namek.
 * Every visible mesh carries real baked PBR maps or is tagged `isVistaLayer`/`isVFX`.
 */

import * as THREE from 'three';
import {
  loadBakedPBRMaterial,
  scatterBiomeSpriteFoliage,
  createAtmosphericMoteField,
  applyBacklitSubsurfaceScattering,
} from './aaa_render_kernel.mjs';
import { sampleTerrainHeight, TOURNAMENT_RING_HALF, CELL_GAMES_RING_HALF } from '../sim/math3d.mjs';

function loadTextureWithFallback(texLoader, primaryUrl, fallbackUrl, { srgb = true, repeat = [1, 1], anisotropy = 4 } = {}) {
  const tex = texLoader.load(
    primaryUrl,
    undefined,
    undefined,
    () => {
      if (fallbackUrl && fallbackUrl !== primaryUrl) {
        texLoader.load(fallbackUrl, (fb) => {
          tex.image = fb.image;
          tex.needsUpdate = true;
        });
      }
    }
  );
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = anisotropy;
  return tex;
}

export function buildTournamentArenaDetails(zoneGroup, renderer, texLoader) {
  const group = new THREE.Group();
  group.name = 'DBZ_TournamentRingDetails';

  // 1. Crisp Raised 33m x 33m Carved Stone Fighting Ring Slab (real 1024px 5-map PBR!)
  const tileMat = loadBakedPBRMaterial(renderer, './assets/textures/tournament_tile', {
    repeat: [10, 10],
    roughness: 0.72,
    normalScale: 1.5,
  });
  const ringSpan = TOURNAMENT_RING_HALF * 2.0;
  const ringGeo = new THREE.BoxGeometry(ringSpan, 2.08, ringSpan);
  const ringMesh = new THREE.Mesh(ringGeo, tileMat);
  ringMesh.name = 'Tournament_RingSlab';
  ringMesh.position.set(0, 1.0, 0);
  ringMesh.receiveShadow = true;
  ringMesh.castShadow = true;
  group.add(ringMesh);

  // 2. Sculpted Stone Rim Trim + Golden Ring-Out Boundary Warning Border (VFX accent)
  const trimMat = loadBakedPBRMaterial(renderer, './assets/textures/wasteland_sandstone', {
    repeat: [8, 1],
    roughness: 0.65,
    tint: '#e8d8b8',
  });
  const borderW = 0.75;
  const sides = [
    [0, 1.98, -TOURNAMENT_RING_HALF - borderW * 0.45, ringSpan + borderW * 2, 0.24, borderW],
    [0, 1.98, TOURNAMENT_RING_HALF + borderW * 0.45, ringSpan + borderW * 2, 0.24, borderW],
    [-TOURNAMENT_RING_HALF - borderW * 0.45, 1.98, 0, borderW, 0.24, ringSpan],
    [TOURNAMENT_RING_HALF + borderW * 0.45, 1.98, 0, borderW, 0.24, ringSpan],
  ];
  for (const [x, y, z, w, h, d] of sides) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), trimMat);
    m.position.set(x, y, z);
    m.receiveShadow = true;
    m.castShadow = true;
    group.add(m);
  }

  // Subtle glowing Ring-Out line around the 33m x 33m edge so players read bounds in < 150ms!
  const glowMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  });
  const edgePts = [
    [0, 2.08, -TOURNAMENT_RING_HALF, ringSpan, 0.06, 0.16],
    [0, 2.08, TOURNAMENT_RING_HALF, ringSpan, 0.06, 0.16],
    [-TOURNAMENT_RING_HALF, 2.08, 0, 0.16, 0.06, ringSpan],
    [TOURNAMENT_RING_HALF, 2.08, 0, 0.16, 0.06, ringSpan],
  ];
  for (const [x, y, z, w, h, d] of edgePts) {
    const g = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), glowMat);
    g.position.set(x, y, z);
    g.userData.isVFX = true;
    group.add(g);
  }

  // 3. Sleek Low Coastal Stone Parapet Balustrade (height 2.6m so the painted 360-deg coastal stadium horizon & sky stay wide open!)
  const wallMat = loadBakedPBRMaterial(renderer, './assets/textures/tournament_tile', {
    repeat: [36, 1],
    roughness: 0.72,
    tint: '#e6d8be',
  });
  const wallGeo = new THREE.CylinderGeometry(58, 56, 2.6, 48, 1, true);
  wallGeo.scale(-1, 1, 1);
  const wallMesh = new THREE.Mesh(wallGeo, wallMat);
  wallMesh.name = 'Tournament_StadiumParapet';
  wallMesh.position.set(0, 1.3, 0);
  wallMesh.receiveShadow = true;
  group.add(wallMesh);

  // Sculpted golden coping rim atop the low stadium parapet
  const copingMesh = new THREE.Mesh(
    new THREE.TorusGeometry(57.2, 0.28, 8, 64),
    trimMat
  );
  copingMesh.rotation.x = Math.PI * 0.5;
  copingMesh.position.set(0, 2.62, 0);
  copingMesh.receiveShadow = true;
  group.add(copingMesh);

  // 4. Wind-swaying Coastal Palm Tree AI Sprite Cards around outer courtyard!
  let palmFoliage = null;
  try {
    palmFoliage = scatterBiomeSpriteFoliage(group, renderer, {
      albedoUrl: './assets/textures/foliage_tournament_palm_albedo.png',
      normalUrl: './assets/textures/foliage_tournament_palm_normal.png',
      mode: 'star3',
      count: 28,
      areaSize: 94,
      cardWidth: 5.2,
      cardHeight: 8.4,
      excludeRadius: 34,
      minScale: 0.78,
      maxScale: 1.22,
      windSpeed: 1.4,
      windStrength: 0.16,
      heightFn: (x, z) => sampleTerrainHeight('tournament', x, z) - 0.1,
    });
  } catch (_) {}

  zoneGroup.add(group);
  return { group, foliage: palmFoliage };
}

export function buildTimeChamberDetails(zoneGroup, renderer) {
  const group = new THREE.Group();
  group.name = 'DBZ_TimeChamberDetails';

  // 1. Crisp White-Ivory Sanctuary Courtyard Plaza extending south from the Sanctuary Dome
  const plazaMat = loadBakedPBRMaterial(renderer, './assets/textures/tournament_tile', {
    repeat: [14, 18],
    roughness: 0.34,
    metalness: 0.06,
    normalScale: 0.65,
    tint: '#f8fafc',
  });
  const plaza = new THREE.Mesh(new THREE.PlaneGeometry(54, 88), plazaMat);
  plaza.rotation.x = -Math.PI * 0.5;
  plaza.position.set(0, 0.04, -18);
  plaza.receiveShadow = true;
  group.add(plaza);

  // 2. Subtle Golden Architectural Compass Lines across the training floor (pure VFX accent)
  const lineMat = new THREE.MeshBasicMaterial({
    color: 0xd4af37,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(18.0, 18.35, 64), lineMat);
  ring.rotation.x = -Math.PI * 0.5;
  ring.position.set(0, 0.06, 0);
  ring.userData.isVFX = true;
  group.add(ring);

  zoneGroup.add(group);
  return { group };
}

/**
 * v17.0 Cell Games Ring Biome Architectural Details (Plates 01 & 03 Parity):
 * Elevated 36m x 36m travertine marble tournament podium (`top at y = 2.4m`) with 2 stepped
 * stone ledges & 4 carved corner pedestals. Loads sculpted `prop_cell_games_ring.glb` when
 * available, with a crisp baked-2K marble PBR fallback so zero untextured primitives ever appear!
 */
export function buildCellGamesArenaDetails(zoneGroup, renderer, texLoader, ringGlbTemplate = null) {
  const group = new THREE.Group();
  group.name = 'DBZ_CellGamesRingDetails';
  const aniso = renderer ? renderer.capabilities.getMaxAnisotropy() : 4;
  const ringHalf = CELL_GAMES_RING_HALF || 18.0;
  const ringSpan = ringHalf * 2.0;

  const deckGroup = new THREE.Group();
  deckGroup.name = 'CellGames_PBRMarbleDeck';
  const pedestalGroup = new THREE.Group();
  pedestalGroup.name = 'CellGames_FallbackPedestals';

  const marbleAlbedo = loadTextureWithFallback(
    texLoader,
    './assets/textures/cell_marble_tile.png',
    './assets/textures/tournament_tile_albedo.png',
    { srgb: true, repeat: [15, 15], anisotropy: aniso }
  );
  const marbleNormal = loadTextureWithFallback(
    texLoader,
    './assets/textures/tournament_tile_normal.png',
    null,
    { srgb: false, repeat: [15, 15], anisotropy: aniso }
  );
  const marbleMat = new THREE.MeshStandardMaterial({
    map: marbleAlbedo,
    normalMap: marbleNormal,
    normalScale: new THREE.Vector2(2.2, 2.2),
    roughness: 0.68,
    metalness: 0.03,
    color: new THREE.Color('#d6c6aa'),
  });
  // Crisp world-space travertine stone mineral grain, carved tile grout bevels & weathered sandstone micro-veining
  // (pure world-space coordinates — zero screen-space moire, matches Plate 01 & Plate 03 weathered travertine!)
  marbleMat.customProgramCacheKey = () => 'cell_games_travertine_v17_r3';
  marbleMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMarbleWPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvMarbleWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vMarbleWPos;
        float cgHash21(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }
        float cgNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(cgHash21(i), cgHash21(i + vec2(1.0, 0.0)), u.x),
            mix(cgHash21(i + vec2(0.0, 1.0)), cgHash21(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec2 mXZ = vMarbleWPos.xz;
        float grainCoarse = cgNoise(mXZ * 2.8);
        float grainMid = cgNoise(mXZ * 9.5 + vec2(grainCoarse * 1.4, -grainCoarse * 1.1));
        float grainFine = cgNoise(mXZ * 23.0 + vec2(3.7, 8.1));
        float travVein = abs(cgNoise(mXZ * vec2(1.9, 5.4) + vec2(grainMid * 1.2, 0.0)) * 2.0 - 1.0);
        float veinDark = smoothstep(0.0, 0.22, travVein);
        // 2.4m x 2.4m carved travertine slab seams with weathered grout mortar lines
        vec2 tileCell = abs(fract(mXZ / 2.4 + 0.5) - 0.5) * 2.4;
        float groutDist = min(tileCell.x, tileCell.y);
        float groutLine = smoothstep(0.014, 0.052, groutDist);
        float tileIdVar = (cgHash21(floor(mXZ / 2.4 + 0.5)) - 0.5) * 0.10;
        // Hairline battle-scuff stone fissures
        float crackField = abs(cgNoise(mXZ * 4.2 + vec2(grainMid * 1.6)) * 2.0 - 1.0);
        float hairlineCrack = smoothstep(0.015, 0.075, crackField);
        float stoneMod = (0.87 + grainMid * 0.14 + grainFine * 0.12 + tileIdVar)
          * mix(0.84, 1.0, veinDark)
          * mix(0.68, 1.0, groutLine)
          * mix(0.84, 1.0, hairlineCrack);
        diffuseColor.rgb *= clamp(stoneMod, 0.58, 1.18);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float rPit = cgNoise(vMarbleWPos.xz * 19.0 + vec2(11.3, 4.9));
        roughnessFactor = clamp(roughnessFactor + (rPit - 0.5) * 0.24, 0.42, 0.94);`
      );
  };

  const trimAlbedo = loadTextureWithFallback(
    texLoader,
    './assets/textures/cell_marble_tile.png',
    './assets/textures/tournament_tile_albedo.png',
    { srgb: true, repeat: [15, 2], anisotropy: aniso }
  );
  const trimMat = new THREE.MeshStandardMaterial({
    map: trimAlbedo,
    normalMap: marbleNormal,
    normalScale: new THREE.Vector2(1.6, 1.6),
    roughness: 0.72,
    metalness: 0.03,
    color: new THREE.Color('#c4b294'),
  });

  // 2-step elevated travertine marble podium — ALWAYS visible above recessed terrain (`top at y = 2.42m`!)
  const lowerStep = new THREE.Mesh(new THREE.BoxGeometry(ringSpan + 2.8, 1.24, ringSpan + 2.8), trimMat);
  lowerStep.name = 'CellGames_LowerStep';
  lowerStep.position.set(0, 0.60, 0);
  lowerStep.receiveShadow = true;
  lowerStep.castShadow = true;
  deckGroup.add(lowerStep);

  const upperDeck = new THREE.Mesh(new THREE.BoxGeometry(ringSpan + 0.2, 1.26, ringSpan + 0.2), marbleMat);
  upperDeck.name = 'CellGames_MarbleDeck';
  upperDeck.position.set(0, 1.79, 0);
  upperDeck.receiveShadow = true;
  upperDeck.castShadow = true;
  deckGroup.add(upperDeck);

  // 4 carved travertine corner pedestals matching Plate 03 (shown until sculpted GLB pedestals attach!)
  const pedGeo = new THREE.BoxGeometry(2.45, 3.4, 2.45);
  const capGeo = new THREE.BoxGeometry(2.85, 0.44, 2.85);
  const corners = [
    [-ringHalf + 0.55, -ringHalf + 0.55],
    [ringHalf - 0.55, -ringHalf + 0.55],
    [ringHalf - 0.55, ringHalf - 0.55],
    [-ringHalf + 0.55, ringHalf - 0.55],
  ];
  for (let i = 0; i < corners.length; i++) {
    const [cx, cz] = corners[i];
    const ped = new THREE.Mesh(pedGeo, trimMat);
    ped.name = `CellGames_CornerPedestal_${i}`;
    ped.position.set(cx, 2.42, cz);
    ped.castShadow = true;
    ped.receiveShadow = true;
    const cap = new THREE.Mesh(capGeo, marbleMat);
    cap.position.set(cx, 4.30, cz);
    cap.castShadow = true;
    cap.receiveShadow = true;
    pedestalGroup.add(ped, cap);
  }

  group.add(deckGroup, pedestalGroup);

  let glbRingInst = null;
  const attachRingGlb = (tmpl) => {
    if (!tmpl || glbRingInst) return;
    const inst = tmpl.clone(true);
    inst.name = 'CellGames_SculptedMarbleRingGLB';
    // Scale GLB horizontally to hug the 36m x 36m marble podium perimeter and keep its 4 sculpted
    // corner stone pedestals rising heroically ABOVE y = 2.42m while keeping `deckGroup` crisp under feet!
    const box = new THREE.Box3().setFromObject(inst);
    const szX = Math.max(0.5, box.max.x - box.min.x);
    const szY = Math.max(0.25, box.max.y - box.min.y);
    const szZ = Math.max(0.5, box.max.z - box.min.z);
    const targetSpan = ringSpan + 2.2;
    const scaleXZ = targetSpan / Math.max(szX, szZ);
    const scaleY = Math.max(0.52, Math.min(scaleXZ * 0.54, 6.2 / szY));
    inst.scale.set(scaleXZ, scaleY, scaleXZ);
    const scaledBox = new THREE.Box3().setFromObject(inst);
    // Elevate GLB slightly so its carved steps wrap the lower podium & its 4 corner obelisks crown the 2.42m deck
    inst.position.set(
      -(scaledBox.min.x + scaledBox.max.x) * 0.5,
      -scaledBox.min.y + 0.18,
      -(scaledBox.min.z + scaledBox.max.z) * 0.5
    );
    inst.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    glbRingInst = inst;
    group.add(inst);
    // Hide ONLY fallback corner pedestals — keep the bright cream-white `deckGroup` marble tiles at y = 2.42m!
    pedestalGroup.visible = false;
  };
  if (ringGlbTemplate) attachRingGlb(ringGlbTemplate);

  // Subtle carved gold-amber tile seam highlight around the 36m fighting ring edge (VFX accent)
  const edgeMat = new THREE.MeshBasicMaterial({
    color: 0xfde68a,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const edgePts = [
    [0, 2.43, -ringHalf, ringSpan, 0.04, 0.14],
    [0, 2.43, ringHalf, ringSpan, 0.04, 0.14],
    [-ringHalf, 2.43, 0, 0.14, 0.04, ringSpan],
    [ringHalf, 2.43, 0, 0.14, 0.04, ringSpan],
  ];
  for (const [x, y, z, w, h, d] of edgePts) {
    const e = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), edgeMat);
    e.position.set(x, y, z);
    e.userData.isVFX = true;
    group.add(e);
  }

  // Sunlit warm golden-olive canyon grass tufts ringing the travertine podium (Plate 03!)
  let foliage = null;
  try {
    foliage = scatterBiomeSpriteFoliage(group, renderer, {
      albedoUrl: './assets/textures/foliage_wasteland_scrub_albedo.png',
      normalUrl: './assets/textures/foliage_wasteland_scrub_normal.png',
      mode: 'star3',
      count: 155,
      areaSize: 210,
      cardWidth: 2.35,
      cardHeight: 1.50,
      excludeRadius: ringHalf + 3.2,
      minAltitude: -2.0,
      maxAltitude: 12.0,
      minScale: 0.82,
      maxScale: 1.62,
      windSpeed: 1.55,
      windStrength: 0.12,
      castShadow: false,
      colorTint: '#dcd47e',
      sssColor: 0xf2ea80,
      sssIntensity: 0.72,
      sunlitLift: 0.24,
      heightFn: (x, z) => sampleTerrainHeight('cell_games', x, z) - 0.06,
    });
  } catch (_) {}

  zoneGroup.add(group);
  return { group, foliage, attachRingGlb };
}

/**
 * Generates a crisp 512px weathered Ruined West City urban avenue intersection decal:
 * grounded asphalt lanes, worn crosswalks, feathered dust drifts, and natural organic
 * hairline asphalt fractures (zero radial bicycle-wheel spoke artifacts!).
 */
function createWestCityRoadDecalTexture(size = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  // Deterministic LCG PRNG for organic weathered urban wear (identical across every boot)
  let seed = 18427;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Sunlit weathered concrete-asphalt avenue intersection (Plate 02 bright urban plaza parity!)
  const roadW = size * 0.36;
  const mid = size * 0.5;
  const halfR = roadW * 0.5;
  ctx.fillStyle = 'rgba(132, 138, 148, 0.44)';
  ctx.fillRect(mid - halfR, 0, roadW, size);
  ctx.fillRect(0, mid - halfR, size, roadW);

  // Subtle tire-wear wheel tracks along both avenues for grounded scale
  ctx.fillStyle = 'rgba(104, 110, 120, 0.16)';
  for (const laneOff of [-roadW * 0.28, -roadW * 0.14, roadW * 0.14, roadW * 0.28]) {
    ctx.fillRect(mid + laneOff - 6, 0, 12, size);
    ctx.fillRect(0, mid + laneOff - 6, size, 12);
  }

  // Bright weathered concrete curb borders + subtle recessed curb gutter line
  ctx.fillStyle = 'rgba(214, 207, 194, 0.56)';
  ctx.fillRect(mid - halfR - 7, 0, 7, size);
  ctx.fillRect(mid + halfR, 0, 7, size);
  ctx.fillRect(0, mid - halfR - 7, size, 7);
  ctx.fillRect(0, mid + halfR, size, 7);
  ctx.fillStyle = 'rgba(82, 86, 94, 0.24)';
  ctx.fillRect(mid - halfR, 0, 2, size);
  ctx.fillRect(mid + halfR - 2, 0, 2, size);
  ctx.fillRect(0, mid - halfR, size, 2);
  ctx.fillRect(0, mid + halfR - 2, size, 2);

  // Grounded weathered ochre-yellow dashed lane dividers
  ctx.fillStyle = 'rgba(236, 202, 118, 0.58)';
  for (let i = 20; i < size - 20; i += 44) {
    if (Math.abs(i - mid) < roadW * 0.62) continue;
    ctx.fillRect(mid - 2.5, i, 5, 22);
    ctx.fillRect(i, mid - 2.5, 22, 5);
  }

  // Painted crosswalk bars & stop lines at all 4 intersection approaches
  ctx.fillStyle = 'rgba(238, 241, 245, 0.56)';
  const cwOff = roadW * 0.56;
  ctx.fillRect(mid - halfR + 10, mid - cwOff - 30, roadW - 20, 3);
  ctx.fillRect(mid - halfR + 10, mid + cwOff + 27, roadW - 20, 3);
  ctx.fillRect(mid - cwOff - 30, mid - halfR + 10, 3, roadW - 20);
  ctx.fillRect(mid + cwOff + 27, mid - halfR + 10, 3, roadW - 20);
  for (let k = -3; k <= 3; k++) {
    const o = k * 20;
    ctx.fillRect(mid + o - 4.5, mid - cwOff - 22, 9, 19);
    ctx.fillRect(mid + o - 4.5, mid + cwOff + 3, 9, 19);
    ctx.fillRect(mid - cwOff - 22, mid + o - 4.5, 19, 9);
    ctx.fillRect(mid + cwOff + 3, mid + o - 4.5, 19, 9);
  }

  // Subtle feathered windblown dust drifts & asphalt oil/scorch stains (organic urban weathering)
  for (let i = 0; i < 16; i++) {
    const px = size * (0.14 + rand() * 0.72);
    const py = size * (0.14 + rand() * 0.72);
    const rad = size * (0.045 + rand() * 0.085);
    const isDust = i % 3 !== 0;
    const grad = ctx.createRadialGradient(px, py, rad * 0.08, px, py, rad);
    if (isDust) {
      grad.addColorStop(0, 'rgba(196, 176, 148, 0.26)');
      grad.addColorStop(0.55, 'rgba(186, 166, 140, 0.12)');
      grad.addColorStop(1, 'rgba(186, 166, 140, 0)');
    } else {
      grad.addColorStop(0, 'rgba(72, 74, 78, 0.18)');
      grad.addColorStop(0.6, 'rgba(78, 80, 84, 0.07)');
      grad.addColorStop(1, 'rgba(78, 80, 84, 0)');
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // Natural feathered meandering asphalt hairline fractures along curbs & worn lanes (ZERO radial spokes!)
  const drawWeatheredCrack = (sx, sy, initAngle, segs, stepLen, startW, alpha) => {
    let x = sx;
    let y = sy;
    let ang = initAngle;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let s = 0; s < segs; s++) {
      const t = s / Math.max(1, segs - 1);
      ang += (rand() - 0.5) * 0.68;
      const len = stepLen * (0.65 + rand() * 0.7);
      const nx = x + Math.cos(ang) * len;
      const ny = y + Math.sin(ang) * len;
      const w = Math.max(0.45, startW * (1.0 - t * 0.68));
      const a = alpha * (1.0 - t * 0.65);

      // Subtle bright chipped concrete bevel next to crack
      ctx.strokeStyle = `rgba(208, 198, 182, ${(a * 0.45).toFixed(3)})`;
      ctx.lineWidth = w + 0.6;
      ctx.beginPath();
      ctx.moveTo(x + 0.8, y + 0.8);
      ctx.lineTo(nx + 0.8, ny + 0.8);
      ctx.stroke();

      // Feathered weathered charcoal hairline fracture
      ctx.strokeStyle = `rgba(58, 56, 54, ${a.toFixed(3)})`;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(nx, ny);
      ctx.stroke();

      // Occasional delicate secondary hairline fork
      if (s === 2 && startW > 1.0 && rand() > 0.42) {
        const branchAng = ang + (rand() > 0.5 ? 1 : -1) * (0.45 + rand() * 0.45);
        drawWeatheredCrack(nx, ny, branchAng, Math.max(2, segs - 3), stepLen * 0.72, startW * 0.62, alpha * 0.72);
      }
      x = nx;
      y = ny;
    }
  };

  const crackAnchors = [
    [mid - halfR + 12, mid - halfR * 1.65, 0.35],
    [mid + halfR - 14, mid - halfR * 1.25, 2.55],
    [mid - halfR * 1.55, mid - halfR + 10, 0.82],
    [mid + halfR * 1.35, mid + halfR - 12, -2.25],
    [mid - halfR + 24, mid + halfR * 1.48, -0.55],
    [mid + halfR - 18, mid + halfR * 1.72, -2.65],
    [mid - halfR * 0.52, mid - halfR * 0.36, 0.95],
    [mid + halfR * 0.44, mid + halfR * 0.38, -2.05],
    [mid - halfR * 1.32, mid + halfR - 16, -0.45],
    [mid + halfR * 1.52, mid - halfR + 14, 2.35],
    [mid + halfR * 0.18, mid - halfR * 0.62, 1.85],
  ];
  for (const [cx, cy, ang] of crackAnchors) {
    drawWeatheredCrack(cx, cy, ang + (rand() - 0.5) * 0.3, 4 + Math.floor(rand() * 3), 9 + rand() * 8, 1.35, 0.34);
  }

  // Fine weathered concrete aggregate & windblown dust pebbles near curbs and corners
  for (let i = 0; i < 85; i++) {
    const px = size * (0.08 + rand() * 0.84);
    const py = size * (0.08 + rand() * 0.84);
    const sz = 1.6 + rand() * 2.8;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(116, 112, 108, 0.30)' : 'rgba(196, 180, 158, 0.34)';
    ctx.fillRect(px, py, sz, sz * (0.65 + rand() * 0.5));
  }

  // Soft perimeter edge feather so the 92m road plaza blends seamlessly into surrounding terrain
  ctx.save();
  ctx.globalCompositeOperation = 'destination-in';
  const edgeFade = ctx.createRadialGradient(mid, mid, size * 0.34, mid, mid, size * 0.50);
  edgeFade.addColorStop(0, 'rgba(255, 255, 255, 1)');
  edgeFade.addColorStop(0.76, 'rgba(255, 255, 255, 0.94)');
  edgeFade.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = edgeFade;
  ctx.fillRect(0, 0, size, size);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * v17.0 Ruined West City Biome Details (Plate 02 Parity):
 * Sunlit cracked Capsule Corp urban avenue plaza, dense ruined Capsule Corp skyline cluster
 * on the left/west flank + warm terracotta canyon mesa cliffs on the right/east flank!
 */
export function buildWestCityArenaDetails(zoneGroup, renderer, texLoader, propTemplates = null, formations = null) {
  const group = new THREE.Group();
  group.name = 'DBZ_WestCityDetails';

  const roadTex = createWestCityRoadDecalTexture(512);
  const roadMat = new THREE.MeshBasicMaterial({
    map: roadTex,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const roadPlane = new THREE.Mesh(new THREE.PlaneGeometry(92, 92), roadMat);
  roadPlane.rotation.x = -Math.PI * 0.5;
  roadPlane.position.set(0, 0.08, 0);
  roadPlane.userData.isVFX = true;
  group.add(roadPlane);

  // Dense background skyline vista: Ruined Capsule Corp Towers & Overpasses LEFT (x < -16),
  // Warm Sunlit Terracotta Canyon Cliffs RIGHT (x > 26) — matching Plate 02 composition!
  // Shares exact geometries/materials from cached `propTemplates` so 0 extra GPU memory leaks!
  const skylineGroup = new THREE.Group();
  skylineGroup.name = 'WestCity_SkylineAndCanyonBackdrop';
  group.add(skylineGroup);
  let skylinePopulated = false;

  const populateSkyline = (tmpls, activeFormations = formations) => {
    if (!tmpls || skylinePopulated) return;
    const towerTmpl = tmpls.west_city_tower;
    const archTmpl = tmpls.west_city_archway;
    const mesaTmpl = tmpls.mesa_pillar;
    const outcropTmpl = tmpls.wasteland_outcrop;
    if (!towerTmpl && !mesaTmpl) return;
    skylinePopulated = true;

    // Collect destructible tower & archway XZ obstacles so right-side mesas/rubble NEVER clip into Capsule Corp towers!
    const towerObstacles = Array.isArray(activeFormations)
      ? activeFormations
          .filter((f) => f?.pos && (f.kind === 'west_city_tower' || f.kind === 'west_city_archway'))
          .map((f) => ({ kind: f.kind, x: f.pos.x, z: f.pos.z, r: f.radius || 5.2 }))
      : [];
    const findClearMesaSpot = (x0, z0, sc) => {
      const isClear = (cx, cz) => {
        for (const ob of towerObstacles) {
          const minClear = ob.kind === 'west_city_tower'
            ? Math.max(13.5, ob.r + sc * 4.2)
            : Math.max(10.5, ob.r + sc * 3.0);
          if (Math.hypot(cx - ob.x, cz - ob.z) < minClear) return false;
        }
        return true;
      };
      if (isClear(x0, z0)) return [x0, z0];
      const nudges = [
        [8, 0], [12, 0], [10, -10], [10, 10], [16, 0], [14, -14], [14, 14], [0, -14], [0, 14], [20, -8],
      ];
      for (const [dx, dz] of nudges) {
        if (isClear(x0 + dx, z0 + dz)) return [x0 + dx, z0 + dz];
      }
      return null;
    };

    if (towerTmpl) {
      const leftTowers = [
        [-42, -52, 1.35, 0.2], [-66, -34, 1.65, 1.1], [-58, -82, 1.85, 0.6],
        [-88, -60, 2.05, 2.2], [-34, -88, 1.50, 0.9], [-78, -14, 1.55, 1.7],
        [-94, -26, 1.90, 0.4], [-50, -18, 1.18, 2.6], [-24, -64, 1.28, 1.4],
        [-106, -86, 2.35, 0.8], [-64, 24, 1.45, 2.0], [-84, 12, 1.75, 0.3],
      ];
      for (const [x, z, sc, yaw] of leftTowers) {
        const inst = towerTmpl.clone(true);
        const y = sampleTerrainHeight('west_city', x, z);
        inst.position.set(x, y - 0.8, z);
        inst.rotation.y = yaw;
        inst.scale.set(sc, sc * (0.95 + ((Math.abs(x) % 5) * 0.08)), sc);
        inst.userData.isVistaLayer = true;
        skylineGroup.add(inst);
      }
    }
    if (archTmpl) {
      const overpasses = [
        [-38, -28, 1.25, 0.35], [-56, -46, 1.45, 0.52], [-22, -40, 1.15, 0.18],
        [-72, -16, 1.35, 1.15], [-44, 14, 1.20, 0.78],
      ];
      for (const [x, z, sc, yaw] of overpasses) {
        const inst = archTmpl.clone(true);
        const y = sampleTerrainHeight('west_city', x, z);
        inst.position.set(x, y - 0.5, z);
        inst.rotation.y = yaw;
        inst.scale.setScalar(sc);
        inst.userData.isVistaLayer = true;
        skylineGroup.add(inst);
      }
    }
    if (mesaTmpl) {
      // Warm sunlit terracotta canyon plateau cliffs rising along right/east edge (clear of vista camera foreground!)
      const rightMesas = [
        [52, -48, 1.65, 0.4], [68, -28, 1.95, 1.2], [58, -80, 2.15, 2.1],
        [86, -56, 2.45, 0.8], [68, 16, 1.55, 1.7], [82, 6, 2.05, 2.6],
        [102, -20, 2.60, 0.3], [74, 48, 1.85, 1.4], [92, -92, 2.75, 1.9],
      ];
      for (const [x, z, sc, yaw] of rightMesas) {
        const spot = findClearMesaSpot(x, z, sc);
        if (!spot) continue;
        const [mx, mz] = spot;
        const inst = mesaTmpl.clone(true);
        const y = sampleTerrainHeight('west_city', mx, mz);
        inst.position.set(mx, y - 1.2, mz);
        inst.rotation.y = yaw;
        inst.scale.set(sc * 1.45, sc * 1.15, sc * 1.35);
        inst.userData.isVistaLayer = true;
        skylineGroup.add(inst);
      }
    }
    if (outcropTmpl) {
      const rubbleCliffs = [
        [28, -22, 1.35, 0.6], [34, -38, 1.75, 1.8], [46, 2, 1.55, 2.4],
        [22, -52, 1.45, 0.9], [54, 28, 1.60, 1.1],
      ];
      for (const [x, z, sc, yaw] of rubbleCliffs) {
        const spot = findClearMesaSpot(x, z, sc);
        if (!spot) continue;
        const [rx, rz] = spot;
        const inst = outcropTmpl.clone(true);
        const y = sampleTerrainHeight('west_city', rx, rz);
        inst.position.set(rx, y - 0.6, rz);
        inst.rotation.y = yaw;
        inst.scale.setScalar(sc * 1.65);
        inst.userData.isVistaLayer = true;
        skylineGroup.add(inst);
      }
    }
  };
  if (propTemplates) populateSkyline(propTemplates, formations);

  // Subtle glowing amber ember fissures around ruined avenue perimeter (VFX glow accents)
  const fissureMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uStormFlash: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uStormFlash;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 0.98) discard;
        float pulse = 0.72 + 0.28 * sin(uTime * 3.8 + p.x * 5.0);
        float core = smoothstep(0.96, 0.14, r);
        vec3 col = mix(vec3(0.95, 0.34, 0.08), vec3(1.0, 0.76, 0.24), core * pulse);
        gl_FragColor = vec4(col, core * 0.28 * pulse);
      }
    `,
  });
  const fissureGeo = new THREE.PlaneGeometry(6.5, 6.5);
  fissureGeo.rotateX(-Math.PI * 0.5);
  const fissureSpots = [[-22, -16], [24, -18], [-20, 20], [28, -22]];
  for (const [fx, fz] of fissureSpots) {
    const fm = new THREE.Mesh(fissureGeo, fissureMat);
    const fy = sampleTerrainHeight('west_city', fx, fz);
    fm.position.set(fx, fy + 0.09, fz);
    fm.userData.isVFX = true;
    group.add(fm);
  }

  // Subtle distant storm-cloud lightning point light (intensifies during devastated storm mode)
  const stormLight = new THREE.PointLight(0xffcf96, 0.0, 220, 1.2);
  stormLight.position.set(-45, 78, -68);
  group.add(stormLight);

  let foliage = null;
  try {
    foliage = scatterBiomeSpriteFoliage(group, renderer, {
      albedoUrl: './assets/textures/foliage_wasteland_scrub_albedo.png',
      normalUrl: './assets/textures/foliage_wasteland_scrub_normal.png',
      mode: 'star3',
      count: 92,
      areaSize: 195,
      cardWidth: 2.05,
      cardHeight: 1.35,
      excludeRadius: 20.0,
      minAltitude: -2.0,
      maxAltitude: 10.0,
      minScale: 0.78,
      maxScale: 1.45,
      windSpeed: 1.9,
      windStrength: 0.14,
      castShadow: false,
      colorTint: '#b8b07a',
      sssColor: 0xe6d478,
      sssIntensity: 0.58,
      sunlitLift: 0.20,
      heightFn: (x, z) => sampleTerrainHeight('west_city', x, z) - 0.06,
    });
  } catch (_) {}

  zoneGroup.add(group);
  return {
    group,
    foliage,
    populateSkyline,
    update(elapsedSec, reducedFlash = false) {
      fissureMat.uniforms.uTime.value = elapsedSec;
      if (reducedFlash) {
        stormLight.intensity = 0.0;
      } else {
        const cycle = (elapsedSec * 0.24) % 1.0;
        const flicker = cycle > 0.94 ? Math.sin(((cycle - 0.94) / 0.06) * Math.PI * 3.0) : 0.0;
        stormLight.intensity = Math.max(0.0, flicker) * 2.0;
      }
    },
  };
}

export function scatterZoneFoliage(zoneId, zoneGroup, renderer, waterY) {
  if (zoneId === 'wasteland') {
    try {
      // Lush sunlit warm golden-olive canyon grass tufts (replaces tiny dark-dot shrubs!)
      return scatterBiomeSpriteFoliage(zoneGroup, renderer, {
        albedoUrl: './assets/textures/foliage_wasteland_scrub_albedo.png',
        normalUrl: './assets/textures/foliage_wasteland_scrub_normal.png',
        mode: 'star3',
        count: 155,
        areaSize: 220,
        cardWidth: 2.35,
        cardHeight: 1.50,
        excludeRadius: 15.5,
        minAltitude: waterY + 0.55,
        maxAltitude: 13.0,
        minScale: 0.85,
        maxScale: 1.65,
        windSpeed: 1.65,
        windStrength: 0.13,
        castShadow: false,
        colorTint: '#dad27c',
        sssColor: 0xf2ea80,
        sssIntensity: 0.72,
        sunlitLift: 0.24,
        heightFn: (x, z) => sampleTerrainHeight('wasteland', x, z) - 0.06,
      });
    } catch (_) {
      return null;
    }
  }
  if (zoneId === 'namek') {
    try {
      return scatterBiomeSpriteFoliage(zoneGroup, renderer, {
        albedoUrl: './assets/textures/foliage_namek_fern_albedo.png',
        normalUrl: './assets/textures/foliage_namek_fern_normal.png',
        mode: 'star3',
        count: 165,
        areaSize: 220,
        cardWidth: 2.15,
        cardHeight: 1.65,
        excludeRadius: 14.5,
        minAltitude: waterY + 0.55,
        maxAltitude: 13.5,
        minScale: 0.84,
        maxScale: 1.64,
        windSpeed: 1.9,
        windStrength: 0.15,
        castShadow: false,
        colorTint: '#94f2c4',
        sssColor: 0x5eead4,
        sssIntensity: 0.65,
        sunlitLift: 0.20,
        heightFn: (x, z) => sampleTerrainHeight('namek', x, z) - 0.06,
      });
    } catch (_) {
      return null;
    }
  }
  return null;
}

export function createZoneAtmosphereMotes(zoneId, zoneGroup) {
  const colorMap = {
    wasteland: 0xfde68a,
    namek: 0xa7f3d0,
    tournament: 0xfef9c3,
    time_chamber: 0xe0f2fe,
    cell_games: 0xfef08a,
    west_city: 0xff7b29,
  };
  const isEmbers = zoneId === 'west_city';
  try {
    return createAtmosphericMoteField(zoneGroup, {
      count: zoneId === 'time_chamber' ? 140 : isEmbers ? 280 : 220,
      areaSize: 96,
      heightSpan: isEmbers ? 32 : 28,
      mode: isEmbers ? 'embers' : 'pollen',
      color: colorMap[zoneId] || 0xfde68a,
      pointSize: zoneId === 'time_chamber' ? 5.5 : isEmbers ? 8.5 : 7.5,
    });
  } catch (_) {
    return null;
  }
}

export function applyNamekTreeSSS(inst) {
  inst.traverse((o) => {
    if (o.isMesh && o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) {
          applyBacklitSubsurfaceScattering(m, {
            sssColor: 0x34d399,
            intensity: 0.48,
            power: 2.8,
          });
        }
      }
    }
  });
}

export function applyVolcanicNamekLook(worldZones, scene, texLoader) {
  if (!worldZones || worldZones.volcanicApplied) return;
  worldZones.volcanicApplied = true;
  if (!Array.isArray(worldZones._volcanicBackups)) {
    worldZones._volcanicBackups = [];
  }
  const seenMats = new Set();
  const backupMat = (m) => {
    if (!m || seenMats.has(m)) return;
    seenMats.add(m);
    worldZones._volcanicBackups.push({
      type: 'mat',
      mat: m,
      colorHex: m.color ? m.color.getHex() : null,
      emissiveHex: m.emissive ? m.emissive.getHex() : null,
      emissiveIntensity: m.emissiveIntensity ?? 0,
    });
  };

  // Swap sky dome to apocalyptic Crumbling Planet Namek crimson-emerald storm!
  if (worldZones.vistaBackdrop?.group) {
    const volcTex = texLoader.load('./assets/vistas/sky_namek_volcanic.png');
    volcTex.colorSpace = THREE.SRGBColorSpace;
    volcTex.wrapS = THREE.RepeatWrapping;
    volcTex.wrapT = THREE.ClampToEdgeWrapping;
    volcTex.minFilter = THREE.LinearFilter;
    worldZones.vistaBackdrop.group.traverse((o) => {
      if (o.name === 'AAA_PaintedSkyDome' && o.material) {
        backupMat(o.material);
        o.material.map = volcTex;
        if (o.material.color) o.material.color.set('#ffffff');
        o.material.needsUpdate = true;
      } else if (o.isMesh && o.material?.color) {
        backupMat(o.material);
        o.material.color.set('#c45b38');
      }
    });
  }
  // Scorch emerald grass terrain into ash-ochre volcanic crust & warm-rim basalt spires so ZERO pillars look pitch-black!
  if (worldZones.zoneGroup) {
    worldZones.zoneGroup.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      if (o.name && o.name.startsWith('Terrain_')) {
        for (const m of mats) {
          backupMat(m);
          if (m.color) m.color.set('#8f6848');
          if (m.emissive) {
            m.emissive.set('#3d1508');
            m.emissiveIntensity = 0.22;
          }
        }
      } else if (!o.userData?.isVFX && !o.userData?.isVistaLayer) {
        for (const m of mats) {
          if (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) {
            backupMat(m);
            if (m.color) m.color.set('#b87856');
            if (m.emissive) {
              m.emissive.set('#8c3012');
              m.emissiveIntensity = 0.34;
            }
          }
        }
      }
    });
  }
  // Shift water toward vivid glowing molten magma sea (zero dark patchy reflections!)
  if (worldZones.waterMat?.uniforms) {
    worldZones.waterMat.uniforms.uShallowColor.value.set('#ea580c');
    worldZones.waterMat.uniforms.uDeepColor.value.set('#7f1d1d');
    worldZones.waterMat.uniforms.uFoamColor.value.set('#fde047');
    if (worldZones.waterMat.uniforms.uCausticTint) {
      worldZones.waterMat.uniforms.uCausticTint.value.set('#fb923c');
    }
  }
  if (worldZones.godRays?.mat?.uniforms?.uColor) {
    worldZones.godRays.mat.uniforms.uColor.value.set('#fb923c');
  }
  if (scene.fog) {
    scene.fog.color.set('#9c432b');
    scene.fog.density = 0.0014;
  }
}

export function resetVolcanicNamekLook(worldZones) {
  if (!worldZones) return;
  if (Array.isArray(worldZones._volcanicBackups) && worldZones._volcanicBackups.length > 0) {
    for (const b of worldZones._volcanicBackups) {
      if (b.type === 'mat' && b.mat) {
        if (b.colorHex !== null && b.mat.color) b.mat.color.setHex(b.colorHex);
        if (b.emissiveHex !== null && b.mat.emissive) b.mat.emissive.setHex(b.emissiveHex);
        if (b.mat.emissiveIntensity !== undefined) b.mat.emissiveIntensity = b.emissiveIntensity;
      }
    }
    worldZones._volcanicBackups = [];
  }
  worldZones.volcanicApplied = false;
}

/**
 * v16.0 Wasteland Ultimate Transition: Scorched Crater Arena Transformation!
 * Snapshots exact original colors/emissives before tinting so `resetScorchedCraterLook()`
 * cleanly reverts shared propTemplates, terrain, sky, god rays, and fog with ZERO material leaks!
 */
export function applyScorchedWastelandLook(worldZones, scene, centerPos = null) {
  if (!worldZones || worldZones.scorchedCraterApplied) return;
  worldZones.scorchedCraterApplied = true;
  if (!Array.isArray(worldZones._scorchedBackups)) {
    worldZones._scorchedBackups = [];
  }
  const seenMats = new Set();
  const backupMat = (m) => {
    if (!m || seenMats.has(m)) return;
    seenMats.add(m);
    worldZones._scorchedBackups.push({
      type: 'mat',
      mat: m,
      colorHex: m.color ? m.color.getHex() : null,
      emissiveHex: m.emissive ? m.emissive.getHex() : null,
      emissiveIntensity: m.emissiveIntensity ?? 0,
    });
  };

  if (worldZones.vistaBackdrop?.group) {
    worldZones.vistaBackdrop.group.traverse((o) => {
      if (o.name === 'AAA_PaintedSkyDome' && o.material?.color) {
        backupMat(o.material);
        o.material.color.set('#e8a47c');
      } else if (o.isMesh && o.material?.color) {
        backupMat(o.material);
        o.material.color.set('#b86842');
      }
    });
  }

  if (worldZones.zoneGroup) {
    worldZones.zoneGroup.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      if (o.name && o.name.startsWith('Terrain_')) {
        for (const m of mats) {
          backupMat(m);
          if (m.color) m.color.set('#845a40');
          if (m.emissive) {
            m.emissive.set('#381408');
            m.emissiveIntensity = 0.20;
          }
        }
      } else if (!o.userData?.isVFX && !o.userData?.isVistaLayer) {
        for (const m of mats) {
          if (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) {
            backupMat(m);
            if (m.color) m.color.set('#a86844');
            if (m.emissive) {
              m.emissive.set('#64220a');
              m.emissiveIntensity = 0.26;
            }
          }
        }
      }
    });
  }

  if (worldZones.godRays?.mat?.uniforms?.uColor) {
    worldZones._scorchedBackups.push({
      type: 'uniformColor',
      col: worldZones.godRays.mat.uniforms.uColor.value,
      hex: worldZones.godRays.mat.uniforms.uColor.value.getHex(),
    });
    worldZones.godRays.mat.uniforms.uColor.value.set('#fb923c');
  }
  if (scene?.fog?.color) {
    worldZones._scorchedBackups.push({
      type: 'fogColor',
      fog: scene.fog,
      hex: scene.fog.color.getHex(),
    });
    scene.fog.color.set('#b47452');
  }
  if (typeof worldZones.spawnImpactCrater === 'function') {
    const cx = centerPos?.x ?? 0;
    const cz = centerPos?.z ?? 0;
    worldZones.spawnImpactCrater({ x: cx, z: cz }, 7.5);
  }
}

export function resetScorchedCraterLook(worldZones, scene) {
  if (!worldZones) return;
  if (Array.isArray(worldZones._scorchedBackups) && worldZones._scorchedBackups.length > 0) {
    for (const b of worldZones._scorchedBackups) {
      if (b.type === 'mat' && b.mat) {
        if (b.colorHex !== null && b.mat.color) b.mat.color.setHex(b.colorHex);
        if (b.emissiveHex !== null && b.mat.emissive) b.mat.emissive.setHex(b.emissiveHex);
        if (b.mat.emissiveIntensity !== undefined) b.mat.emissiveIntensity = b.emissiveIntensity;
      } else if (b.type === 'uniformColor' && b.col) {
        b.col.setHex(b.hex);
      } else if (b.type === 'fogColor' && b.fog?.color) {
        b.fog.color.setHex(b.hex);
      }
    }
    worldZones._scorchedBackups = [];
  }
  worldZones.scorchedCraterApplied = false;
}

function createCrackedTileTexture(size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const cy = size * 0.5;
  ctx.clearRect(0, 0, size, size);

  // Soft feathered warm-charcoal & weathered travertine dust bowl (ground-integrated on Cell Games & Tournament marble!)
  const grad = ctx.createRadialGradient(cx, cy, size * 0.02, cx, cy, size * 0.47);
  grad.addColorStop(0.0, 'rgba(48, 40, 35, 0.50)');
  grad.addColorStop(0.32, 'rgba(68, 56, 48, 0.36)');
  grad.addColorStop(0.62, 'rgba(98, 84, 70, 0.18)');
  grad.addColorStop(0.84, 'rgba(128, 112, 94, 0.06)');
  grad.addColorStop(1.0, 'rgba(136, 120, 102, 0.0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.47, 0, Math.PI * 2);
  ctx.fill();

  // Subtle broken-marble chips & stone dust rim mottling
  for (let i = 0; i < 22; i++) {
    const a = (i * 2.399963) % (Math.PI * 2);
    const dist = size * (0.18 + ((i * 29) % 17) * 0.012);
    const rx = size * (0.016 + (i % 4) * 0.007);
    const ry = rx * (0.52 + (i % 3) * 0.22);
    ctx.save();
    ctx.translate(cx + Math.cos(a) * dist, cy + Math.sin(a) * dist);
    ctx.rotate(a + (i % 5) * 0.4);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(148, 132, 112, 0.18)' : 'rgba(54, 46, 40, 0.16)';
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Delicate tapered hairline marble fissures strictly inside the feathered bowl (ZERO harsh black spider-web spikes!)
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + (i % 3) * 0.18;
    const len = size * (0.20 + (i % 3) * 0.05);
    const x0 = cx + Math.cos(a) * size * 0.03;
    const y0 = cy + Math.sin(a) * size * 0.03;
    const midA = a + ((i % 2 === 0 ? 1 : -1) * 0.14);
    const x1 = cx + Math.cos(midA) * len * 0.52;
    const y1 = cy + Math.sin(midA) * len * 0.52;
    const x2 = cx + Math.cos(a + (i % 2 === 0 ? -0.06 : 0.06)) * len;
    const y2 = cy + Math.sin(a + (i % 2 === 0 ? -0.06 : 0.06)) * len;
    const lineGrad = ctx.createLinearGradient(x0, y0, x2, y2);
    lineGrad.addColorStop(0.0, 'rgba(42, 36, 32, 0.34)');
    lineGrad.addColorStop(0.62, 'rgba(60, 52, 46, 0.16)');
    lineGrad.addColorStop(1.0, 'rgba(84, 72, 62, 0.0)');
    ctx.strokeStyle = lineGrad;
    ctx.lineWidth = 1.05;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function tagVfxRecursive(root) {
  root.traverse((o) => {
    o.userData.isVFX = true;
    o.castShadow = false;
    o.receiveShadow = false;
  });
}

/**
 * v16.0 Zero-GC Pre-Allocated Stage Hazards & Dragon Ball Stakes Visual Pool.
 * Allocated ONCE per DBZWorldZones instance (0 geometries/textures leaked across 100 restarts;
 * ZERO `new THREE.Mesh()` calls inside `requestAnimationFrame`!).
 */
export function createHazardsAndStakesRig(scene) {
  const root = new THREE.Group();
  root.name = 'DBZ_v16_HazardsAndStakesPool';
  scene.add(root);

  // 1. Volcanic Lava Geyser Pool (6 slots)
  const geyserRingGeo = new THREE.RingGeometry(0.68, 1.0, 28);
  geyserRingGeo.rotateX(-Math.PI * 0.5);
  const geyserColGeo = new THREE.CylinderGeometry(0.65, 1.05, 1.0, 16, 1, true);
  geyserColGeo.translate(0, 0.5, 0);
  const geyserOuterGeo = new THREE.CylinderGeometry(1.05, 1.45, 1.0, 14, 1, true);
  geyserOuterGeo.translate(0, 0.5, 0);

  const geyserPool = [];
  for (let i = 0; i < 6; i++) {
    const grp = new THREE.Group();
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xfb923c,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const coreMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 1.0 },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec3 p = position;
          float wave = sin(uv.y * 14.0 - uTime * 18.0 + uv.x * 12.566) * 0.08;
          p.x += normal.x * wave;
          p.z += normal.z * wave;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uIntensity;
        varying vec2 vUv;
        void main() {
          float bands = 0.5 + 0.5 * sin(vUv.y * 18.0 - uTime * 22.0 + sin(vUv.x * 18.84) * 2.0);
          float vFade = smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.55, vUv.y);
          vec3 lava = mix(vec3(0.92, 0.24, 0.05), vec3(1.0, 0.88, 0.28), smoothstep(0.32, 0.84, bands));
          float a = vFade * (0.42 + bands * 0.45) * uIntensity;
          if (a <= 0.01) discard;
          gl_FragColor = vec4(lava, clamp(a, 0.0, 0.88));
        }
      `,
    });
    const outerMat = new THREE.MeshBasicMaterial({
      color: 0xea580c,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const ring = new THREE.Mesh(geyserRingGeo, ringMat);
    ring.position.y = 0.12;
    const core = new THREE.Mesh(geyserColGeo, coreMat);
    const outer = new THREE.Mesh(geyserOuterGeo, outerMat);
    grp.add(ring, core, outer);
    tagVfxRecursive(grp);
    grp.visible = false;
    root.add(grp);
    geyserPool.push({ grp, ring, ringMat, core, coreMat, outer, outerMat });
  }

  // 2. Canyon Rockslide Danger Rings + Tumbling Warning Shards Pool (6 slots)
  const warnDiscGeo = new THREE.CircleGeometry(1.0, 28);
  warnDiscGeo.rotateX(-Math.PI * 0.5);
  const shardGeo = new THREE.DodecahedronGeometry(0.55, 0);
  const rockslidePool = [];
  for (let i = 0; i < 6; i++) {
    const grp = new THREE.Group();
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const fillMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const shardMat = new THREE.MeshBasicMaterial({
      color: 0xb46a3e,
      transparent: true,
      opacity: 0.90,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(geyserRingGeo, ringMat);
    ring.position.y = 0.14;
    const fill = new THREE.Mesh(warnDiscGeo, fillMat);
    fill.position.y = 0.10;
    grp.add(ring, fill);
    const shards = [];
    for (let s = 0; s < 4; s++) {
      const sh = new THREE.Mesh(shardGeo, shardMat);
      grp.add(sh);
      shards.push(sh);
    }
    tagVfxRecursive(grp);
    grp.visible = false;
    root.add(grp);
    rockslidePool.push({ grp, ring, ringMat, fill, fillMat, shards, shardMat });
  }

  // 3. Wasteland Updraft Lift Vent / Storm Lightning Column Pool (6 slots)
  const updraftColGeo = new THREE.CylinderGeometry(1.15, 0.72, 1.0, 18, 1, true);
  updraftColGeo.translate(0, 0.5, 0);
  const updraftTorusGeo = new THREE.TorusGeometry(0.95, 0.06, 8, 28);
  updraftTorusGeo.rotateX(Math.PI * 0.5);
  const updraftPool = [];
  for (let i = 0; i < 6; i++) {
    const grp = new THREE.Group();
    const colMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color('#7dd3fc') },
        uAlpha: { value: 0.55 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uAlpha;
        varying vec2 vUv;
        void main() {
          float spiral = 0.5 + 0.5 * sin(vUv.x * 25.1327 + vUv.y * 14.0 - uTime * 14.0);
          float streak = smoothstep(0.45, 0.88, spiral);
          float vFade = smoothstep(0.0, 0.16, vUv.y) * smoothstep(1.0, 0.25, vUv.y);
          float a = streak * vFade * uAlpha;
          if (a <= 0.01) discard;
          gl_FragColor = vec4(mix(uColor, vec3(1.0), streak * 0.35), clamp(a, 0.0, 0.72));
        }
      `,
    });
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const col = new THREE.Mesh(updraftColGeo, colMat);
    const rA = new THREE.Mesh(updraftTorusGeo, ringMat);
    const rB = new THREE.Mesh(updraftTorusGeo, ringMat);
    grp.add(col, rA, rB);
    tagVfxRecursive(grp);
    grp.visible = false;
    root.add(grp);
    updraftPool.push({ grp, col, colMat, rA, rB, ringMat });
  }

  // 4. Cracked / Shattered Tournament Perimeter Ring Slabs Pool (16 slots)
  const crackedTex = createCrackedTileTexture(256);
  const tileDecalGeo = new THREE.PlaneGeometry(1.0, 1.0);
  tileDecalGeo.rotateX(-Math.PI * 0.5);
  const crackedTilePool = [];
  for (let i = 0; i < 16; i++) {
    const mat = new THREE.MeshBasicMaterial({
      map: crackedTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const mesh = new THREE.Mesh(tileDecalGeo, mat);
    mesh.visible = false;
    mesh.userData.isVFX = true;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    root.add(mesh);
    crackedTilePool.push({ mesh, mat });
  }

  // 5. Time Chamber Gravity Surge Pulse Rings (4 concentric expanding/pulsing rings + subtle field)
  const gravGroup = new THREE.Group();
  const gravRings = [];
  const gravRingGeo = new THREE.TorusGeometry(1.0, 0.025, 8, 64);
  gravRingGeo.rotateX(Math.PI * 0.5);
  for (let i = 0; i < 4; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: i % 2 === 0 ? 0xa855f7 : 0xfbbf24,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const m = new THREE.Mesh(gravRingGeo, mat);
    gravGroup.add(m);
    gravRings.push({ mesh: m, mat, phase: i * 0.25 });
  }
  tagVfxRecursive(gravGroup);
  gravGroup.visible = false;
  root.add(gravGroup);

  // 6. Glowing 3D Dragon Ball Pickups + Skyward Landmark Beacons (7 slots!)
  const orbGeo = new THREE.SphereGeometry(0.56, 18, 14);
  const orbHaloGeo = new THREE.TorusGeometry(0.84, 0.048, 8, 28);
  const beaconGeo = new THREE.CylinderGeometry(0.18, 0.44, 44.0, 12, 1, true);
  beaconGeo.translate(0, 22.0, 0);
  const dragonBallPool = [];
  for (let i = 0; i < 7; i++) {
    const grp = new THREE.Group();
    const orbMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uStarCount: { value: i + 1 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vN;
        varying vec3 vV;
        varying vec3 vLocal;
        void main() {
          vLocal = normalize(position);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uStarCount;
        varying vec3 vN;
        varying vec3 vV;
        varying vec3 vLocal;
        void main() {
          float ndv = abs(dot(normalize(vN), normalize(vV)));
          float rim = pow(1.0 - ndv, 2.0);
          float pulse = 0.88 + 0.12 * sin(uTime * 7.5 + uStarCount);
          // Translucent amber-gold crystal orb with crimson star sparkle inside!
          vec3 amberCore = vec3(1.0, 0.72, 0.10);
          vec3 deepOrange = vec3(0.95, 0.40, 0.04);
          vec3 col = mix(deepOrange, amberCore, pow(ndv, 1.2)) * pulse;
          // Stylized inner crimson star cluster glints
          float starPat = sin(vLocal.x * 16.0 + uStarCount) * sin(vLocal.y * 16.0) * cos(vLocal.z * 16.0);
          float redStar = smoothstep(0.62, 0.82, starPat) * smoothstep(0.25, 0.65, ndv);
          col = mix(col, vec3(0.92, 0.12, 0.08), redStar * 0.82);
          col += vec3(1.0, 0.94, 0.56) * rim * 0.85;
          gl_FragColor = vec4(col, 0.94);
        }
      `,
    });
    const orb = new THREE.Mesh(orbGeo, orbMat);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const halo = new THREE.Mesh(orbHaloGeo, haloMat);
    const beaconMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          float shimmer = 0.72 + 0.28 * sin(vUv.y * 18.0 - uTime * 8.0 + vUv.x * 12.566);
          float vFade = smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.12, vUv.y);
          vec3 col = mix(vec3(1.0, 0.64, 0.08), vec3(1.0, 0.96, 0.60), vFade);
          float a = vFade * shimmer * 0.34;
          if (a <= 0.008) discard;
          gl_FragColor = vec4(col, a);
        }
      `,
    });
    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    const groundRingMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const groundRing = new THREE.Mesh(geyserRingGeo, groundRingMat);
    groundRing.scale.setScalar(1.45);
    grp.add(orb, halo, beacon, groundRing);
    tagVfxRecursive(grp);
    grp.visible = false;
    root.add(grp);
    dragonBallPool.push({ grp, orb, orbMat, halo, haloMat, beacon, beaconMat, groundRing, groundRingMat });
  }

  return {
    root,
    clear() {
      for (const g of geyserPool) g.grp.visible = false;
      for (const r of rockslidePool) r.grp.visible = false;
      for (const u of updraftPool) u.grp.visible = false;
      for (const c of crackedTilePool) c.mesh.visible = false;
      for (const db of dragonBallPool) db.grp.visible = false;
      gravGroup.visible = false;
    },
    update(sim, dt, elapsedSec, zoneId = 'wasteland') {
      const hz = sim?.stageHazards;
      const activeList = Array.isArray(hz?.activeHazards) ? hz.activeHazards : [];

      let geyserIdx = 0;
      let rockIdx = 0;
      let updraftIdx = 0;

      for (let i = 0; i < activeList.length; i++) {
        const h = activeList[i];
        if (!h || h.active === false) continue;
        const kind = String(h.kind || h.type || '').toLowerCase();
        const px = h.pos?.x ?? h.x ?? 0;
        const pz = h.pos?.z ?? h.z ?? 0;
        const py = h.pos?.y ?? h.y ?? sampleTerrainHeight(zoneId, px, pz);
        const rad = Math.max(1.2, Number(h.radius) || 3.4);
        const erupting =
          h.erupting === true ||
          h.state === 'active' ||
          h.state === 'erupting' ||
          h.phase === 'active' ||
          (Number.isFinite(h.telegraphProgress) && h.telegraphProgress >= 1.0);
        const teleProg = Number.isFinite(h.progress01)
          ? Math.max(0, Math.min(1, h.progress01))
          : Number.isFinite(h.telegraphProgress)
            ? Math.max(0, Math.min(1, h.telegraphProgress))
            : Number.isFinite(h.progress)
              ? Math.max(0, Math.min(1, h.progress))
              : (erupting ? 1.0 : 0.5);

        if ((kind.includes('lava') || kind.includes('geyser')) && geyserIdx < geyserPool.length) {
          const slot = geyserPool[geyserIdx++];
          slot.grp.visible = true;
          slot.grp.position.set(px, py, pz);
          const pulse = 0.92 + 0.12 * Math.sin(elapsedSec * 16.0 + i);
          slot.ring.scale.setScalar(rad * pulse);
          slot.ringMat.opacity = erupting ? 0.92 : (0.45 + teleProg * 0.48);
          slot.coreMat.uniforms.uTime.value = elapsedSec;
          const colH = erupting ? Math.max(10.0, Number(h.height) || 18.0) : (0.6 + teleProg * 2.2);
          slot.coreMat.uniforms.uIntensity.value = erupting ? 1.0 : (0.35 + teleProg * 0.45);
          slot.core.scale.set(rad * 0.48, colH, rad * 0.48);
          slot.outer.scale.set(rad * 0.62, colH * 0.92, rad * 0.62);
          slot.outerMat.opacity = erupting ? 0.36 : 0.14;
        } else if ((kind.includes('rock') || kind.includes('debris')) && rockIdx < rockslidePool.length) {
          const slot = rockslidePool[rockIdx++];
          const isDebris = kind.includes('debris');
          slot.grp.visible = true;
          slot.grp.position.set(px, py, pz);
          const pulse = 0.94 + 0.10 * Math.sin(elapsedSec * 20.0 + i);
          slot.ring.scale.setScalar(rad * pulse);
          slot.fill.scale.setScalar(rad * (0.25 + teleProg * 0.75));
          slot.ringMat.color.set(isDebris ? '#f97316' : '#f59e0b');
          slot.shardMat.color.set(isDebris ? '#52525b' : '#b46a3e');
          slot.ringMat.opacity = 0.55 + teleProg * 0.40;
          slot.fillMat.opacity = erupting ? 0.38 : (0.12 + teleProg * 0.22);
          const fallH = erupting ? Math.max(0.4, (1.0 - Math.min(1.0, (elapsedSec * 2.6 + i * 0.37) % 1.0)) * 16.0) : (18.0 - teleProg * 8.0);
          for (let s = 0; s < slot.shards.length; s++) {
            const ang = (s / slot.shards.length) * Math.PI * 2 + elapsedSec * 2.4;
            const sr = rad * (0.25 + (s % 2) * 0.32);
            const sh = slot.shards[s];
            sh.position.set(Math.cos(ang) * sr, Math.max(0.5, fallH + (s - 1.5) * 2.2), Math.sin(ang) * sr);
            sh.rotation.set(elapsedSec * 5.0 + s, elapsedSec * 4.2, s);
            sh.scale.setScalar(erupting ? (isDebris ? 1.35 : 1.15) : 0.78);
          }
        } else if ((kind.includes('updraft') || kind.includes('vent') || kind.includes('lightning') || kind.includes('storm') || kind.includes('spire') || kind.includes('conduit') || kind.includes('swarm') || kind.includes('cell_jr')) && updraftIdx < updraftPool.length) {
          const slot = updraftPool[updraftIdx++];
          const isLightning = kind.includes('lightning') || kind.includes('storm');
          const isConduit = kind.includes('conduit');
          const isSwarm = kind.includes('swarm') || kind.includes('cell_jr');
          const isSpire = kind.includes('spire');
          slot.grp.visible = true;
          slot.grp.position.set(px, py, pz);
          const colH = isLightning ? 34.0 : isSwarm ? 26.0 : Math.max(14.0, Number(h.height) || 20.0);
          slot.colMat.uniforms.uTime.value = elapsedSec;
          const colHex =
            isSwarm ? (erupting ? '#22c55e' : '#38bdf8')
            : isConduit ? (erupting ? '#38bdf8' : '#f59e0b')
            : isSpire ? (erupting ? '#22d3ee' : '#fde047')
            : isLightning ? (erupting ? '#fef08a' : '#34d399')
            : '#7dd3fc';
          slot.colMat.uniforms.uColor.value.set(colHex);
          slot.colMat.uniforms.uAlpha.value = (isLightning || isConduit || isSwarm || isSpire) ? (erupting ? 0.86 : 0.36) : 0.48;
          const colRad = (isLightning || isConduit) ? rad * 0.34 : rad * 0.65;
          slot.col.scale.set(colRad, colH, colRad);
          slot.ringMat.color.set(isSwarm ? '#4ade80' : isConduit ? '#38bdf8' : isLightning ? '#fde047' : '#bae6fd');
          const rProgA = (elapsedSec * (isSwarm ? 2.2 : 1.45) + i * 0.31) % 1.0;
          const rProgB = (rProgA + 0.5) % 1.0;
          slot.rA.position.y = rProgA * colH * 0.85;
          slot.rA.scale.setScalar(rad * (0.55 + rProgA * 0.45));
          slot.rB.position.y = rProgB * colH * 0.85;
          slot.rB.scale.setScalar(rad * (0.55 + rProgB * 0.45));
        }
      }
      for (let i = geyserIdx; i < geyserPool.length; i++) geyserPool[i].grp.visible = false;
      for (let i = rockIdx; i < rockslidePool.length; i++) rockslidePool[i].grp.visible = false;
      for (let i = updraftIdx; i < updraftPool.length; i++) updraftPool[i].grp.visible = false;

      // Cracked / Shattered Tournament Ring Tiles (skip intact slabs!)
      const cracked = Array.isArray(hz?.crackedRingTiles) ? hz.crackedRingTiles : [];
      let tileIdx = 0;
      for (let i = 0; i < cracked.length && tileIdx < crackedTilePool.length; i++) {
        const ct = cracked[i];
        if (!ct || ct.state === 'intact') continue;
        const tx = ct.pos?.x ?? ct.x;
        const tz = ct.pos?.z ?? ct.z;
        if (!Number.isFinite(tx) || !Number.isFinite(tz)) continue;
        const slot = crackedTilePool[tileIdx++];
        const isShattered = ct.state === 'shattered' || Boolean(ct.shattered || ct.broken || (ct.hp !== undefined && ct.hp <= 0));
        const tileSz = Math.min(5.2, Math.max(2.2, Number(ct.size || ct.radius * 2) || 3.8));
        slot.mesh.visible = true;
        const defaultTileY = zoneId === 'cell_games' ? 2.42 : 2.06;
        slot.mesh.position.set(tx, (ct.pos?.y ?? ct.y ?? defaultTileY) + 0.045, tz);
        slot.mesh.scale.set(tileSz, 1.0, tileSz);
        slot.mesh.rotation.y = (i * 1.17) % (Math.PI * 2);
        slot.mat.color.set(isShattered ? '#786858' : '#d6c8b2');
        slot.mat.opacity = isShattered ? 0.58 : 0.44;
      }
      for (let i = tileIdx; i < crackedTilePool.length; i++) crackedTilePool[i].mesh.visible = false;

      // Time Chamber Gravity Pulse Rings (telegraph warning + intense 4.0x surge!)
      const gravTele = hz?.gravityPulsePhase === 'telegraph';
      const gravOn = Boolean(hz?.gravityPulseActive) || gravTele;
      gravGroup.visible = gravOn && zoneId === 'time_chamber';
      if (gravGroup.visible) {
        const speedMult = gravTele ? 0.48 : 0.85;
        const alphaMult = gravTele ? 0.36 : 0.68;
        for (let i = 0; i < gravRings.length; i++) {
          const gr = gravRings[i];
          const prog = (elapsedSec * speedMult + gr.phase) % 1.0;
          const r = 4.0 + (1.0 - prog) * 26.0; // Pulls inward to convey crushing 4.0x gravity!
          gr.mesh.position.set(0, 0.25 + prog * 1.8, 0);
          gr.mesh.scale.setScalar(r);
          gr.mat.opacity = Math.sin(prog * Math.PI) * alphaMult;
        }
      }

      // Glowing 3D Dragon Ball Pickups with Skyward Landmark Beacons
      const orbs = Array.isArray(sim?.dragonBalls?.orbs) ? sim.dragonBalls.orbs : [];
      let orbIdx = 0;
      for (let i = 0; i < orbs.length && orbIdx < dragonBallPool.length; i++) {
        const orb = orbs[i];
        if (!orb || orb.collected === true || orb.active === false) continue;
        const ox = orb.pos?.x ?? orb.x ?? 0;
        const oz = orb.pos?.z ?? orb.z ?? 0;
        const floorY = sampleTerrainHeight(zoneId, ox, oz);
        const oy = orb.pos?.y ?? orb.y ?? (floorY + 1.6);
        const slot = dragonBallPool[orbIdx++];
        slot.grp.visible = true;
        const bob = Math.sin(elapsedSec * 3.4 + i * 1.1) * 0.34;
        slot.grp.position.set(ox, oy + bob, oz);
        slot.orbMat.uniforms.uTime.value = elapsedSec;
        slot.orbMat.uniforms.uStarCount.value = Number(orb.starCount ?? orb.stars) || (i + 1);
        slot.orb.rotation.y = elapsedSec * 1.6 + i;
        slot.halo.rotation.set(Math.PI * 0.38 + Math.sin(elapsedSec * 2.2 + i) * 0.25, elapsedSec * 2.8, 0);
        slot.beaconMat.uniforms.uTime.value = elapsedSec;
        slot.groundRing.position.y = Math.max(-24.0, floorY - (oy + bob) + 0.14);
        slot.groundRing.scale.setScalar(1.35 + Math.sin(elapsedSec * 4.5 + i) * 0.22);
      }
      for (let i = orbIdx; i < dragonBallPool.length; i++) dragonBallPool[i].grp.visible = false;
    },
  };
}
