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
import { sampleTerrainHeight, TOURNAMENT_RING_HALF } from '../sim/math3d.mjs';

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

export function scatterZoneFoliage(zoneId, zoneGroup, renderer, waterY) {
  if (zoneId === 'wasteland') {
    try {
      return scatterBiomeSpriteFoliage(zoneGroup, renderer, {
        albedoUrl: './assets/textures/foliage_wasteland_scrub_albedo.png',
        normalUrl: './assets/textures/foliage_wasteland_scrub_normal.png',
        mode: 'cross2',
        count: 140,
        areaSize: 220,
        cardWidth: 1.85,
        cardHeight: 1.35,
        excludeRadius: 15.5,
        minAltitude: waterY + 0.55,
        maxAltitude: 13.0,
        minScale: 0.75,
        maxScale: 1.55,
        windSpeed: 1.65,
        windStrength: 0.13,
        castShadow: false,
        heightFn: (x, z) => sampleTerrainHeight('wasteland', x, z) - 0.08,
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
        mode: 'cross2',
        count: 165,
        areaSize: 220,
        cardWidth: 1.95,
        cardHeight: 1.55,
        excludeRadius: 14.5,
        minAltitude: waterY + 0.55,
        maxAltitude: 13.5,
        minScale: 0.80,
        maxScale: 1.60,
        windSpeed: 1.9,
        windStrength: 0.15,
        castShadow: false,
        heightFn: (x, z) => sampleTerrainHeight('namek', x, z) - 0.08,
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
  };
  try {
    return createAtmosphericMoteField(zoneGroup, {
      count: zoneId === 'time_chamber' ? 140 : 220,
      areaSize: 96,
      heightSpan: 28,
      mode: zoneId === 'namek' ? 'pollen' : 'pollen',
      color: colorMap[zoneId] || 0xfde68a,
      pointSize: zoneId === 'time_chamber' ? 5.5 : 7.5,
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
  // Swap sky dome to apocalyptic Crumbling Planet Namek crimson-emerald storm!
  if (worldZones.vistaBackdrop?.group) {
    const volcTex = texLoader.load('./assets/vistas/sky_namek_volcanic.png');
    volcTex.colorSpace = THREE.SRGBColorSpace;
    worldZones.vistaBackdrop.group.traverse((o) => {
      if (o.name === 'AAA_PaintedSkyDome' && o.material) {
        o.material.map = volcTex;
        if (o.material.color) o.material.color.set('#ffffff');
        o.material.needsUpdate = true;
      } else if (o.isMesh && o.material?.color) {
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
          if (m.color) m.color.set('#8f6848');
          if (m.emissive) {
            m.emissive.set('#3d1508');
            m.emissiveIntensity = 0.22;
          }
        }
      } else if (!o.userData?.isVFX && !o.userData?.isVistaLayer) {
        for (const m of mats) {
          if (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) {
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
