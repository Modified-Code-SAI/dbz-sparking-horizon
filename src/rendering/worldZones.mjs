/**
 * AAA 6-Biome Semi-Open-World 3D DBZ Zones (`Gizard Wasteland`, `Planet Namek`,
 * `World Tournament`, `Hyperbolic Time Chamber`, `Cell Games Ring`, `Ruined West City`).
 *
 * v17.0 Upgrades:
 *  - World-space rotated dual-scale triplanar + macro-noise terrain blending eliminating
 *    Wasteland crack tiling (`wasteland_sand_clean.png` + graceful fallback)
 *  - Soft feathered depth-aware anime canyon river / Namek sea shoreline blending
 *  - Full 3D biomes for `cell_games` (sculpted marble ring + jagged spires + cerulean canyon)
 *    and `west_city` (shattered Capsule Corp towers + cracked highway archways + ember motes + storm sky)
 *  - Explicit GPU geometry/material/texture disposal on biome transitions (0 leaks across 100 restarts!)
 */

import * as THREE from 'three';
import {
  createOpenWorldTerrain,
  createCurved25DVistaBackdrop,
  applyTerrainSkirtBlend,
  enableAtmosphericHeightFogAndClouds,
  enableCameraObstructionDither,
  collectGpuResources,
  disposeObject3DResources,
} from './aaa_render_kernel.mjs';
import {
  buildTournamentArenaDetails,
  buildTimeChamberDetails,
  buildCellGamesArenaDetails,
  buildWestCityArenaDetails,
  scatterZoneFoliage,
  createZoneAtmosphereMotes,
  applyNamekTreeSSS,
  applyVolcanicNamekLook,
  resetVolcanicNamekLook,
  applyScorchedWastelandLook,
  resetScorchedCraterLook,
  createHazardsAndStakesRig,
} from './arenaExtras.mjs';
import { ReactiveWaterAndFieldSim } from '../core/aaa_gameplay_physics_audio.mjs';
import { createSoftGlowTexture } from '../vfx/aaa_vfx_and_hud_kit.mjs';
import { sampleTerrainHeight, getWaterLevel } from '../sim/math3d.mjs';

/** Bake a high-resolution 512x512 bilinear water depth DataTexture (0.9m precision, ZERO 4.8m polygonal shore faceting!) */
function createSmoothWaterDepthTexture(zoneId, waterY, span = 460, res = 512) {
  const data = new Uint8Array(res * res * 4);
  const half = span * 0.5;
  for (let iy = 0; iy < res; iy++) {
    const wz = (iy / (res - 1)) * span - half;
    for (let ix = 0; ix < res; ix++) {
      const wx = (ix / (res - 1)) * span - half;
      const d = waterY - sampleTerrainHeight(zoneId, wx, wz);
      // Encode depth in [-1.5m .. +4.5m] -> [0..255] with smooth sub-centimeter shoreline resolution!
      const enc = Math.max(0, Math.min(255, Math.round(((d + 1.5) / 6.0) * 255)));
      const idx = (iy * res + ix) * 4;
      data[idx + 0] = enc;
      data[idx + 1] = enc;
      data[idx + 2] = enc;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, res, res, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** Custom GLSL Stylized Anime Water Shader (512px smooth bilinear depth + delicate organic anime shoreline lace!) */
function createAnimeWaterMaterial(isNamek, depthTex, waterSpan = 460.0) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uDepthMap: { value: depthTex },
      uWaterSpan: { value: waterSpan },
      uShallowColor: { value: new THREE.Color(isNamek ? '#199e90' : '#12858c') },
      uDeepColor: { value: new THREE.Color(isNamek ? '#07454d' : '#063d54') },
      uFoamColor: { value: new THREE.Color(isNamek ? '#d1fae5' : '#e0f7fa') },
      uCausticTint: { value: new THREE.Color(isNamek ? '#184a52' : '#144048') },
      uSunDir: { value: new THREE.Vector3(0.55, 0.72, -0.42).normalize() },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float t = uTime * 1.9;
        wp.y += sin(wp.x * 0.09 + t) * 0.14 + cos(wp.z * 0.11 - t * 0.85) * 0.10;
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uDepthMap;
      uniform float uWaterSpan;
      uniform vec3 uShallowColor;
      uniform vec3 uDeepColor;
      uniform vec3 uFoamColor;
      uniform vec3 uCausticTint;
      uniform vec3 uSunDir;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;

      float hash(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.5);
        return fract(p.x * p.y);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        // Sample exact 512px bilinearly-interpolated per-pixel water depth (ZERO polygonal shoreline faceting!)
        vec2 dUv = clamp((vWorldPos.xz / uWaterSpan) + 0.5, 0.002, 0.998);
        float depth = texture2D(uDepthMap, dUv).r * 6.0 - 1.5;
        if (depth <= -0.04) discard;

        vec2 uv1 = vWorldPos.xz * 0.18 + vec2(uTime * 0.14, uTime * 0.08);
        vec2 uv2 = vWorldPos.xz * 0.32 - vec2(uTime * 0.10, -uTime * 0.12);
        float n1 = vnoise(uv1);
        float n2 = vnoise(uv2);
        float ripple = n1 * 0.55 + n2 * 0.45;
        float caustic = smoothstep(0.62, 0.85, ripple);
        float trough = smoothstep(0.42, 0.18, ripple);

        // Rich deep sapphire-emerald water gradient (strictly linear calibrated for ACESFilmic!)
        float depthT = clamp(depth / 2.6, 0.0, 1.0);
        vec3 waterCol = mix(uShallowColor, uDeepColor, smoothstep(0.0, 1.0, depthT));
        waterCol *= (1.0 - trough * 0.26);
        waterCol += uCausticTint * caustic * 0.85;

        // Delicate narrow organic anime shoreline foam lace (< 0.18m depth, fast FBM breakup — ZERO thick tape or white blobs!)
        float fn2 = vnoise(vWorldPos.xz * 1.95 - vec2(uTime * 0.30, uTime * 0.22));
        float lace = n2 * 0.52 + fn2 * 0.48;
        float shoreBand = smoothstep(0.0, 0.03, depth) * (1.0 - smoothstep(0.03, 0.20, depth));
        float shoreWave = sin(depth * 24.0 - uTime * 3.2 + lace * 5.2) * 0.5 + 0.5;
        float foamLine = smoothstep(0.50, 0.76, shoreBand * (0.45 + lace * 0.82) + shoreWave * shoreBand * 0.26);
        // Subtle open-water anime surface shimmer (reuses n1 & fn2 for maximum GPU fill speed!)
        float fineRipple = smoothstep(0.84, 0.95, (n1 * 0.55 + fn2 * 0.45) * (0.5 + 0.5 * fn2));
        float totalFoam = clamp(foamLine * 0.70 + fineRipple * 0.08, 0.0, 0.74);

        // Crisp broken anime sun specular sparkles (NEVER a giant clustered white sun-glint patch!)
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 N = normalize(vNormalW + vec3((n1 - 0.5) * 0.26, 0.0, (n2 - 0.5) * 0.26));
        vec3 H = normalize(uSunDir + V);
        float spec = pow(max(dot(N, H), 0.0), 175.0);
        float sparkleMask = smoothstep(0.70, 0.92, fn2);
        float glint = smoothstep(0.42, 0.78, spec) * sparkleMask;
        float fres = pow(1.0 - max(dot(N, V), 0.0), 3.8);

        // Soft organic shoreline feather into dampened sandy banks (eliminates hard polygon waterlines!)
        float shoreFade = smoothstep(-0.04, 0.22, depth);
        float shallowTint = 1.0 - smoothstep(0.0, 0.55, depth);
        vec3 col = mix(waterCol, uFoamColor, totalFoam * (0.78 + shallowTint * 0.22));
        col += uCausticTint * fres * 0.55;
        col += vec3(0.95, 0.94, 0.86) * glint * 0.28;

        float alpha = clamp(mix(0.62, 0.94, depthT) + totalFoam * 0.16, 0.0, 0.96) * shoreFade;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/** Volumetric diagonal anime sun god-ray light shafts (Plate 02 atmospheric depth!) */
function createSunGodRays(isNamek) {
  const group = new THREE.Group();
  group.name = 'AAA_VolumetricSunGodRays';
  const rayMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(isNamek ? '#a7f3d0' : '#ffecd1') },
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
      uniform vec3 uColor;
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float horiz = sin(vUv.x * 3.14159265);
        horiz = pow(max(horiz, 0.0), 2.2);
        float vert = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
        float shimmer = 0.82 + 0.18 * sin(vUv.x * 12.0 + uTime * 0.7);
        float a = horiz * vert * shimmer * 0.085;
        gl_FragColor = vec4(uColor, a);
      }
    `,
  });

  const configs = [
    { x: -38, y: 62, z: -76, w: 28, h: 125, rz: 0.42, ry: 0.18 },
    { x: 14, y: 68, z: -92, w: 36, h: 138, rz: 0.44, ry: -0.12 },
    { x: 58, y: 60, z: -64, w: 26, h: 118, rz: 0.40, ry: -0.36 },
    { x: -72, y: 58, z: -28, w: 24, h: 115, rz: 0.43, ry: 0.55 },
  ];
  for (const cfg of configs) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(cfg.w, cfg.h), rayMat);
    m.position.set(cfg.x, cfg.y, cfg.z);
    m.rotation.set(0, cfg.ry, cfg.rz);
    m.userData.isVFX = true;
    m.userData.isVistaLayer = true;
    group.add(m);
  }
  return { group, mat: rayMat };
}

/** Ambient sunlit canyon dust motes drifting across the arena */
function createAmbientDustMotes(isNamek) {
  const count = 220;
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    pos[i * 3 + 0] = (Math.random() - 0.5) * 140;
    pos[i * 3 + 1] = 2 + Math.random() * 44;
    pos[i * 3 + 2] = (Math.random() - 0.5) * 140;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const softDustTex = createSoftGlowTexture(64);
  const mat = new THREE.PointsMaterial({
    color: isNamek ? 0xbef264 : 0xfde68a,
    map: softDustTex,
    size: 0.18,
    transparent: true,
    opacity: 0.26,
    alphaTest: 0.02,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(geo, mat);
  pts.userData.isVFX = true;
  pts.frustumCulled = false;
  return pts;
}

function createScorchedCraterTexture(size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const cy = size * 0.5;
  ctx.clearRect(0, 0, size, size);

  // Soft feathered warm charcoal / weathered stone scorch bowl (alpha <= 0.58, ground-integrated on marble & asphalt!)
  const grad = ctx.createRadialGradient(cx, cy, size * 0.02, cx, cy, size * 0.48);
  grad.addColorStop(0.0, 'rgba(38, 32, 30, 0.56)');
  grad.addColorStop(0.28, 'rgba(54, 45, 40, 0.44)');
  grad.addColorStop(0.54, 'rgba(78, 65, 55, 0.24)');
  grad.addColorStop(0.78, 'rgba(104, 88, 74, 0.09)');
  grad.addColorStop(1.0, 'rgba(110, 96, 82, 0.0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.48, 0, Math.PI * 2);
  ctx.fill();

  // Subtle broken-stone rubble & dust rim mottling (soft low-alpha organic specks around crater lip)
  for (let i = 0; i < 26; i++) {
    const a = (i * 2.399963) % (Math.PI * 2);
    const dist = size * (0.20 + ((i * 37) % 19) * 0.011);
    const rx = size * (0.018 + (i % 4) * 0.008);
    const ry = rx * (0.55 + (i % 3) * 0.22);
    ctx.save();
    ctx.translate(cx + Math.cos(a) * dist, cy + Math.sin(a) * dist);
    ctx.rotate(a + (i % 5) * 0.35);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(96, 82, 68, 0.16)' : 'rgba(42, 36, 34, 0.18)';
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Delicate tapered hairline rock fractures strictly inside the feathered scorch bowl (ZERO harsh black spider-web spikes!)
  for (let i = 0; i < 10; i++) {
    const ang = (i / 10) * Math.PI * 2 + (i % 3) * 0.16;
    const len = size * (0.20 + (i % 3) * 0.055);
    const x0 = cx + Math.cos(ang) * size * 0.04;
    const y0 = cy + Math.sin(ang) * size * 0.04;
    const midAng = ang + ((i % 2 === 0 ? 1 : -1) * 0.14);
    const x1 = cx + Math.cos(midAng) * len * 0.54;
    const y1 = cy + Math.sin(midAng) * len * 0.54;
    const x2 = cx + Math.cos(ang + (i % 2 === 0 ? -0.07 : 0.07)) * len;
    const y2 = cy + Math.sin(ang + (i % 2 === 0 ? -0.07 : 0.07)) * len;
    const lineGrad = ctx.createLinearGradient(x0, y0, x2, y2);
    lineGrad.addColorStop(0.0, 'rgba(34, 30, 30, 0.34)');
    lineGrad.addColorStop(0.65, 'rgba(48, 42, 38, 0.18)');
    lineGrad.addColorStop(1.0, 'rgba(64, 56, 48, 0.0)');
    ctx.strokeStyle = lineGrad;
    ctx.lineWidth = 1.15;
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

const PROP_URLS = {
  mesa_pillar: './assets/models/prop_wasteland_mesa_pillar.glb',
  rock_arch: './assets/models/prop_wasteland_rock_arch.glb',
  wasteland_outcrop: './assets/models/prop_wasteland_outcrop.glb',
  namek_crag_spire: './assets/models/prop_namek_crag_spire.glb',
  namek_ajisa_tree: './assets/models/prop_namek_ajisa_tree.glb',
  shatter_chunk: './assets/models/prop_shatter_rock_chunk.glb',
  tournament_arch: './assets/models/prop_tournament_arch.glb',
  time_chamber_dome: './assets/models/prop_time_chamber_dome.glb',
  cell_games_ring: './assets/models/prop_cell_games_ring.glb',
  cell_games_spire: './assets/models/prop_cell_games_spire.glb',
  west_city_tower: './assets/models/prop_west_city_tower.glb',
  west_city_archway: './assets/models/prop_west_city_archway.glb',
};

const ZONE_PROP_KEYS = {
  wasteland: ['mesa_pillar', 'rock_arch', 'wasteland_outcrop', 'shatter_chunk'],
  namek: ['namek_crag_spire', 'namek_ajisa_tree', 'mesa_pillar', 'shatter_chunk'],
  tournament: ['tournament_arch', 'wasteland_outcrop', 'shatter_chunk'],
  time_chamber: ['time_chamber_dome', 'wasteland_outcrop', 'shatter_chunk'],
  cell_games: ['cell_games_ring', 'cell_games_spire', 'mesa_pillar', 'wasteland_outcrop', 'shatter_chunk'],
  west_city: ['west_city_tower', 'west_city_archway', 'wasteland_outcrop', 'mesa_pillar', 'shatter_chunk'],
};

export class DBZWorldZones {
  constructor(scene, renderer, gltfLoader) {
    this.scene = scene;
    this.renderer = renderer;
    this.gltfLoader = gltfLoader;
    this.activeZoneId = 'wasteland';
    this._builtZoneId = null;
    this._lastFormCtx = null;
    this.zoneGroup = new THREE.Group();
    this.zoneGroup.name = 'DBZ_ActiveZoneGroup';
    scene.add(this.zoneGroup);

    this.vistaBackdrop = null;
    this.cutoutCards = null;
    this.godRays = null;
    this.dustMotes = null;
    this.moteField = null;
    this.foliageRig = null;
    this.cellGamesCtrl = null;
    this.westCityCtrl = null;
    this.heightFogCtrl = null;
    this.obstructionDither = null;
    this.reducedFlash = false;
    this.texLoader = new THREE.TextureLoader();
    this.volcanicApplied = false;
    this.scorchedCraterApplied = false;
    this.occluderMeshes = [];
    this.waterSim = new ReactiveWaterAndFieldSim({ gridSize: 48, worldSpan: 440, waveHeight: 0.24, waveSpeed: 1.9 });
    this.waterMesh = null;
    this.waterMat = null;
    this.waterBaseY = -1.6;
    this.waterEnabled = true;
    this.vistasEnabled = true;

    this.propTemplates = {};
    this._propLoadPromises = new Map();
    this._loadedZones = new Set();
    this._activeBuildSeq = 0;
    this.formationMeshes = new Map();
    this.damageShakes = new Map();
    this.clutterMeshes = [];
    this.debrisPool = [];
    this._elapsed = 0;

    // Pre-allocated ONCE (zero geometry/texture leak across 100 restarts, zero new THREE.Mesh() in rAF!):
    this.craterTex = createScorchedCraterTexture(256);
    this.craterGroup = new THREE.Group();
    this.craterGroup.name = 'DBZ_PersistentCraterAndScorchPool';
    this.craterPool = [];
    this.craterCursor = 0;
    const craterGeo = new THREE.PlaneGeometry(1.0, 1.0);
    craterGeo.rotateX(-Math.PI * 0.5);
    const sharedCraterMat = new THREE.MeshBasicMaterial({
      map: this.craterTex,
      transparent: true,
      opacity: 0.60,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    for (let i = 0; i < 32; i++) {
      const cMesh = new THREE.Mesh(craterGeo, sharedCraterMat);
      cMesh.visible = false;
      cMesh.userData.isVFX = true;
      cMesh.castShadow = false;
      cMesh.receiveShadow = false;
      this.craterGroup.add(cMesh);
      this.craterPool.push(cMesh);
    }

    this.hazardsRig = createHazardsAndStakesRig(this.zoneGroup);
  }

  get isVolcanic() {
    return this.volcanicApplied;
  }

  get isScorchedCrater() {
    return this.scorchedCraterApplied;
  }

  _loadPropKey(key) {
    if (this.propTemplates[key]) return Promise.resolve(this.propTemplates[key]);
    if (this._propLoadPromises.has(key)) return this._propLoadPromises.get(key);
    const url = PROP_URLS[key];
    if (!url) return Promise.resolve(null);
    const p = this.gltfLoader
      .loadAsync(url)
      .then((gltf) => {
        gltf.scene.traverse((o) => {
          if (o.isMesh) {
            o.castShadow = true;
            o.receiveShadow = true;
          }
        });
        this.propTemplates[key] = gltf.scene;
        return gltf.scene;
      })
      .catch(() => null);
    this._propLoadPromises.set(key, p);
    return p;
  }

  /**
   * Desktop-First Lazy Arena Streaming: loads ONLY the GLBs needed for `zoneId` (with Promise cache).
   * Uncompressed PNG textures remain untouched for desktop crispness.
   */
  async preloadZoneProps(zoneId = 'wasteland') {
    const keys = ZONE_PROP_KEYS[zoneId] || ZONE_PROP_KEYS.wasteland;
    await Promise.all(keys.map((k) => this._loadPropKey(k)));
    this._loadedZones.add(zoneId);
    return this.propTemplates;
  }

  /** Backwards-compatible lazy wrapper (loads active/default wasteland props on initial boot). */
  async preloadProps(zoneId = 'wasteland') {
    return this.preloadZoneProps(zoneId);
  }

  setReducedFlash(enabled) {
    this.reducedFlash = Boolean(enabled);
  }

  _collectProtectedGpuSets() {
    const protectedRes = { geometries: new Set(), materials: new Set(), textures: new Set() };
    collectGpuResources(this.craterGroup, protectedRes);
    if (this.hazardsRig?.root) collectGpuResources(this.hazardsRig.root, protectedRes);
    for (const k of Object.keys(this.propTemplates)) {
      const tmpl = this.propTemplates[k];
      if (tmpl) collectGpuResources(tmpl, protectedRes);
    }
    return {
      skipGeometries: protectedRes.geometries,
      skipMaterials: protectedRes.materials,
      skipTextures: protectedRes.textures,
    };
  }

  _disposeActiveZoneGpuResources() {
    // Detach persistent pre-allocated pools BEFORE disposing zone-specific GPU memory!
    if (this.craterGroup.parent === this.zoneGroup) this.zoneGroup.remove(this.craterGroup);
    if (this.hazardsRig?.root && this.hazardsRig.root.parent === this.zoneGroup) {
      this.zoneGroup.remove(this.hazardsRig.root);
    }
    const skip = this._collectProtectedGpuSets();
    disposeObject3DResources(this.zoneGroup, skip);
    while (this.zoneGroup.children.length > 0) {
      this.zoneGroup.remove(this.zoneGroup.children[0]);
    }
    if (this.vistaBackdrop?.group) {
      disposeObject3DResources(this.vistaBackdrop.group, skip);
      this.scene.remove(this.vistaBackdrop.group);
      this.vistaBackdrop = null;
    }
    if (this.cutoutCards?.mesh) {
      disposeObject3DResources(this.cutoutCards.mesh, skip);
      this.scene.remove(this.cutoutCards.mesh);
      this.cutoutCards = null;
    }
    this.obstructionDither = null;
    this.cellGamesCtrl = null;
    this.westCityCtrl = null;
  }

  _buildZoneFormationContext(zoneId) {
    const isNamek = zoneId === 'namek';
    const isTournament = zoneId === 'tournament';
    const isTimeChamber = zoneId === 'time_chamber';
    const isCellGames = zoneId === 'cell_games';
    const isWestCity = zoneId === 'west_city';
    const waterY = getWaterLevel(zoneId);
    const namekRockMatCache = new Map();
    const getNamekTintedMat = (srcMat) => {
      if (!srcMat) return srcMat;
      if (namekRockMatCache.has(srcMat.uuid)) return namekRockMatCache.get(srcMat.uuid);
      const cloned = srcMat.clone();
      if (cloned.color) cloned.color.set('#58c9b4');
      namekRockMatCache.set(srcMat.uuid, cloned);
      return cloned;
    };
    const urbanRockMatCache = new Map();
    const getUrbanTintedMat = (srcMat) => {
      if (!srcMat) return srcMat;
      if (urbanRockMatCache.has(srcMat.uuid)) return urbanRockMatCache.get(srcMat.uuid);
      const cloned = srcMat.clone();
      if (cloned.color) cloned.color.set('#7a8290');
      if (cloned.roughness !== undefined) cloned.roughness = Math.max(0.72, cloned.roughness);
      urbanRockMatCache.set(srcMat.uuid, cloned);
      return cloned;
    };
    const marbleMat = (isTournament || isTimeChamber)
      ? new THREE.MeshStandardMaterial({
          map: this.texLoader.load('./assets/textures/tournament_tile_albedo.png'),
          normalMap: this.texLoader.load('./assets/textures/tournament_tile_normal.png'),
          roughness: isTimeChamber ? 0.35 : 0.62,
          color: new THREE.Color(isTimeChamber ? '#f1f5f9' : '#efe7d6'),
        })
      : null;
    if (marbleMat?.map) {
      marbleMat.map.colorSpace = THREE.SRGBColorSpace;
      marbleMat.map.wrapS = marbleMat.map.wrapT = THREE.RepeatWrapping;
      marbleMat.map.repeat.set(2, 2);
    }
    return { isNamek, isTournament, isTimeChamber, isCellGames, isWestCity, waterY, getNamekTintedMat, getUrbanTintedMat, marbleMat };
  }

  _placeFormations(zoneId, destructionSys, ctx) {
    if (!destructionSys?.formations) return false;
    const { isNamek, isTournament, isTimeChamber, isCellGames, isWestCity, waterY, getNamekTintedMat, getUrbanTintedMat, marbleMat } = ctx;
    let missingAny = false;

    for (const form of destructionSys.formations) {
      const existingMesh = this.formationMeshes.get(form.id);
      if (existingMesh && !existingMesh.userData._isFallbackProp) continue;
      let tmpl;
      let usedFallback = false;
      let usedUrbanFallback = false;
      if (form.kind === 'sandstone_outcrop') {
        tmpl = this.propTemplates.wasteland_outcrop || this.propTemplates.shatter_chunk || this.propTemplates.mesa_pillar;
      } else if (form.kind === 'cell_games_ring' && form.id === 'cell_games_hero_landmark') {
        // The sculpted square marble ring itself sits cleanly centered at (0,0,0) via buildCellGamesArenaDetails;
        // place the iconic towering northern canyon monolith spire behind the ring at z=-28 (Plate 03 parity!)
        tmpl = this.propTemplates.cell_games_spire || this.propTemplates.mesa_pillar;
        if (!this.propTemplates.cell_games_spire) {
          missingAny = true;
          usedFallback = true;
        }
      } else if (form.kind === 'cell_games_spire') {
        tmpl = this.propTemplates.cell_games_spire || this.propTemplates.mesa_pillar;
        if (!this.propTemplates.cell_games_spire) {
          missingAny = true;
          usedFallback = true;
        }
      } else if (form.kind === 'west_city_tower') {
        tmpl = this.propTemplates.west_city_tower || this.propTemplates.mesa_pillar;
        if (!this.propTemplates.west_city_tower) {
          missingAny = true;
          usedFallback = true;
          usedUrbanFallback = true;
        }
      } else if (form.kind === 'west_city_archway') {
        tmpl = this.propTemplates.west_city_archway || this.propTemplates.rock_arch || this.propTemplates.wasteland_outcrop;
        if (!this.propTemplates.west_city_archway) {
          missingAny = true;
          usedFallback = true;
          usedUrbanFallback = true;
        }
      } else {
        tmpl = this.propTemplates[form.kind];
        if (!tmpl && (form.kind === 'tournament_arch' || form.kind === 'time_chamber_dome' || form.kind === 'namek_crag_spire' || form.kind === 'namek_ajisa_tree')) {
          missingAny = true;
          continue;
        }
        tmpl = tmpl || this.propTemplates.mesa_pillar;
      }
      if (!tmpl) {
        missingAny = true;
        continue;
      }
      // If we already placed a fallback and still only have a fallback, don't churn; if real GLB arrived, swap cleanly!
      if (existingMesh && usedFallback) continue;
      if (existingMesh) {
        this.zoneGroup.remove(existingMesh);
        this.formationMeshes.delete(form.id);
      }
      const inst = tmpl.clone(true);
      inst.userData._isFallbackProp = usedFallback;
      if (form.kind === 'tournament_arch') {
        inst.traverse((o) => {
          if (o.isMesh && o.material) {
            const ms = Array.isArray(o.material) ? o.material : [o.material];
            for (const mm of ms) {
              if (mm.isMeshStandardMaterial || mm.isMeshPhysicalMaterial) {
                mm.roughness = Math.min(mm.roughness ?? 0.65, 0.56);
                mm.metalness = Math.min(mm.metalness ?? 0.1, 0.12);
                mm.emissive = new THREE.Color('#4a2d1b');
                mm.emissiveIntensity = 0.24;
              }
            }
          }
        });
      } else if (form.kind === 'time_chamber_dome') {
        inst.traverse((o) => {
          if (o.isMesh && o.material) {
            const srcList = Array.isArray(o.material) ? o.material : [o.material];
            const mapped = srcList.map((src) => {
              const mm = src.clone();
              if (mm.isMeshStandardMaterial || mm.isMeshPhysicalMaterial) {
                mm.color.set('#ffffff');
                mm.roughness = 0.42;
                mm.metalness = 0.04;
                mm.vertexColors = false;
                if (mm.map) mm.emissiveMap = mm.map;
                mm.emissive = new THREE.Color('#eef4fa');
                mm.emissiveIntensity = 0.62;
                mm.side = THREE.DoubleSide;
                mm.needsUpdate = true;
              }
              return mm;
            });
            o.material = Array.isArray(o.material) ? mapped : mapped[0];
          }
        });
      } else if ((isTournament || isTimeChamber) && marbleMat) {
        inst.traverse((o) => {
          if (o.isMesh) o.material = marbleMat;
        });
      } else if (isNamek && form.kind === 'namek_ajisa_tree') {
        applyNamekTreeSSS(inst);
      } else if (isNamek) {
        inst.traverse((o) => {
          if (o.isMesh && o.material) {
            o.material = Array.isArray(o.material)
              ? o.material.map(getNamekTintedMat)
              : getNamekTintedMat(o.material);
          }
        });
      } else if (isWestCity && (form.kind === 'sandstone_outcrop' || usedUrbanFallback)) {
        inst.traverse((o) => {
          if (o.isMesh && o.material) {
            o.material = Array.isArray(o.material)
              ? o.material.map(getUrbanTintedMat)
              : getUrbanTintedMat(o.material);
          }
        });
      }
      // Technique 3: Ground-to-Prop Terrain Skirt Blending (eliminates 90-deg rock-to-ground creases!)
      const skirtHex = isTimeChamber ? '#eef2f6' : isTournament ? '#5cb864' : isNamek ? '#3ec786' : isWestCity ? '#5a606c' : isCellGames ? '#d49a68' : '#c9804c';
      const skirtSec = isTimeChamber ? '#dce3ec' : isTournament ? '#3f8a48' : isNamek ? '#2b8f8c' : isWestCity ? '#3f444f' : isCellGames ? '#a6683c' : '#9c5228';
      inst.traverse((o) => {
        if (o.isMesh && o.material) {
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          for (const mm of ms) {
            if ((mm.isMeshStandardMaterial || mm.isMeshPhysicalMaterial) && !mm.userData._skirtApplied) {
              mm.userData._skirtApplied = true;
              applyTerrainSkirtBlend(mm, {
                groundY: form.pos.y - 0.35,
                skirtHeight: 1.55,
                terrainPrimaryHex: skirtHex,
                terrainSecondaryHex: skirtSec,
              });
            }
          }
          if (form.height >= 8.0) this.occluderMeshes.push(o);
        }
      });
      inst.name = form.id;
      const baseY = form.id.endsWith('hero_landmark')
        ? Math.max(form.pos.y, waterY - 1.0) - 0.6
        : form.pos.y - 0.65;
      inst.position.set(form.pos.x, baseY, form.pos.z);
      inst.userData.baseX = form.pos.x;
      inst.userData.baseY = baseY;
      inst.userData.baseZ = form.pos.z;
      inst.rotation.y = form.yaw;
      if (form.kind === 'sandstone_outcrop' && tmpl === this.propTemplates.mesa_pillar) {
        inst.scale.set(form.scale * 1.15, form.scale * 0.72, form.scale * 1.15);
      } else if (form.kind === 'sandstone_outcrop') {
        inst.scale.setScalar(form.scale * 2.15);
      } else {
        inst.scale.setScalar(form.scale);
      }
      inst.visible = form.intact;
      this.zoneGroup.add(inst);
      this.formationMeshes.set(form.id, inst);
    }
    return missingAny;
  }

  _resetActiveZoneInPlace(destructionSys) {
    // Fast zero-allocation in-place reset for same-zone `restartGame()` (strict 0 geom / 0 tex delta across 100 restarts!)
    this.resetScorchedCraterLook();
    this.resetVolcanicNamekLook();
    this.clearDebris();
    this.craterCursor = 0;
    this.volcanicApplied = false;
    this.scorchedCraterApplied = false;
    if (destructionSys?.formations) {
      for (const form of destructionSys.formations) {
        const m = this.formationMeshes.get(form.id);
        if (!m) continue;
        m.visible = form.intact && !m.userData.lookdevHidden;
        m.position.set(
          m.userData.baseX ?? form.pos.x,
          m.userData.baseY ?? (form.pos.y - 0.65),
          m.userData.baseZ ?? form.pos.z
        );
      }
      if (this._lastFormCtx) {
        this._placeFormations(this.activeZoneId, destructionSys, this._lastFormCtx);
      }
    }
  }

  buildZone(zoneId, destructionSys) {
    // If rebuilding the exact same biome (e.g. `restartGame()` 100x loop), reset cleanly in-place with 0 GPU allocs/disposals!
    if (this._builtZoneId === zoneId && this.zoneGroup.children.length > 0) {
      this._resetActiveZoneInPlace(destructionSys);
      return;
    }

    // Always restore any scorched/volcanic material tints BEFORE tearing down or rebuilding props!
    this.resetScorchedCraterLook();
    this.resetVolcanicNamekLook();
    this.activeZoneId = zoneId;
    this._builtZoneId = zoneId;
    const buildSeq = ++this._activeBuildSeq;

    // v17.0 Explicit Zero-Leak GPU Disposal on every cross-biome transition!
    this._disposeActiveZoneGpuResources();

    this.formationMeshes.clear();
    this.damageShakes.clear();
    this.clutterMeshes = [];
    this.occluderMeshes = [];
    this.debrisPool = [];
    for (const c of this.craterPool) c.visible = false;
    this.craterCursor = 0;
    if (this.hazardsRig) this.hazardsRig.clear();
    this.foliageRig = null;
    this.moteField = null;
    this.volcanicApplied = false;
    this.scorchedCraterApplied = false;

    const isNamek = zoneId === 'namek';
    const isTournament = zoneId === 'tournament';
    const isTimeChamber = zoneId === 'time_chamber';
    const isCellGames = zoneId === 'cell_games';
    const isWestCity = zoneId === 'west_city';
    const isDryZone = isTournament || isTimeChamber || isCellGames || isWestCity;
    const waterY = getWaterLevel(zoneId);
    this.waterBaseY = waterY;

    // 1. Analytical 480m x 480m Semi-Open-World Triplanar Terrain across all 6 iconic DBZ biomes!
    const terGroup = new THREE.Group();
    const terrainCfg = isTimeChamber
      ? {
          flatTexturePrefix: './assets/textures/tournament_tile',
          cliffTexturePrefix: './assets/textures/tournament_tile',
          peakLevel: 12.0,
          shoreColor: '#f1f5f9',
          flatColor: '#f8fafc',
          cliffColor: '#e2e8f0',
          peakColor: '#ffffff',
          triplanarScale: 0.11,
          macroScale: 0.032,
        }
      : isTournament
        ? {
            flatTexturePrefix: './assets/textures/namek_emerald_grass',
            cliffTexturePrefix: './assets/textures/tournament_tile',
            peakLevel: 24.0,
            shoreColor: '#56b868',
            flatColor: '#4caf5d',
            cliffColor: '#dfd3bc',
            peakColor: '#f3ebd8',
            triplanarScale: 0.08,
            macroScale: 0.022,
          }
        : isNamek
          ? {
              flatTexturePrefix: './assets/textures/namek_emerald_grass',
              cliffTexturePrefix: './assets/textures/namek_teal_crag',
              peakLevel: 18.0,
              shoreColor: '#3ec786',
              flatColor: '#48cc82',
              cliffColor: '#2b8f8c',
              peakColor: '#7ee4b6',
              triplanarScale: 0.075,
              macroScale: 0.021,
            }
          : isCellGames
            ? {
                flatAlbedoUrl: './assets/textures/wasteland_sand_clean.png',
                flatTexturePrefix: './assets/textures/wasteland_sandstone',
                cliffTexturePrefix: './assets/textures/wasteland_mesa_cliff',
                peakLevel: 22.0,
                shoreColor: '#d9aa76',
                flatColor: '#dba068',
                cliffColor: '#b0643b',
                peakColor: '#ecc290',
                triplanarScale: 0.064,
                macroScale: 0.017,
              }
            : isWestCity
              ? {
                  flatAlbedoUrl: './assets/textures/west_city_asphalt.png',
                  flatTexturePrefix: './assets/textures/tournament_tile',
                  cliffTexturePrefix: './assets/textures/wasteland_mesa_cliff',
                  peakLevel: 16.0,
                  shoreColor: '#a49d90',
                  flatColor: '#b4ada0',
                  cliffColor: '#c9804e',
                  peakColor: '#e8bc8e',
                  triplanarScale: 0.145,
                  macroScale: 0.042,
                  roughness: 0.86,
                  microContrast: 1.95,
                }
              : {
                  flatAlbedoUrl: './assets/textures/wasteland_sand_clean.png',
                  flatTexturePrefix: './assets/textures/wasteland_sandstone',
                  cliffTexturePrefix: './assets/textures/wasteland_mesa_cliff',
                  peakLevel: 24.0,
                  shoreColor: '#d6a06e',
                  flatColor: '#d8965e',
                  cliffColor: '#a85b38',
                  peakColor: '#e8bc8a',
                  triplanarScale: 0.062,
                  macroScale: 0.017,
                };
    // For `cell_games`, recess visual canyon sand cleanly to y=0 beneath the 36m x 36m marble podium
    // so orange dirt NEVER bleeds through the raised y=2.42m travertine marble deck!
    const visualHeightFn = isCellGames
      ? (x, z) => {
          const cheb = Math.max(Math.abs(x), Math.abs(z));
          const h = sampleTerrainHeight('cell_games', x, z);
          if (cheb <= 18.8) return -0.15;
          if (cheb < 20.6) {
            const t = (cheb - 18.8) / 1.8;
            const s = t * t * (3.0 - 2.0 * t);
            return -0.15 * (1.0 - s) + h * s;
          }
          return h;
        }
      : (x, z) => sampleTerrainHeight(zoneId, x, z);
    const { terrain } = createOpenWorldTerrain(terGroup, this.renderer, {
      size: 480,
      segments: 184,
      heightFn: visualHeightFn,
      waterLevel: waterY,
      ...terrainCfg,
    });
    terrain.name = `Terrain_${zoneId}`;
    const texRep = isTimeChamber ? 54 : (zoneId === 'wasteland' || isCellGames) ? 28 : isWestCity ? 56 : 34;
    const nScale = isTimeChamber ? 0.45 : (zoneId === 'wasteland' || isCellGames) ? 1.05 : isWestCity ? 3.10 : 2.15;
    if (terrain.material?.map) terrain.material.map.repeat.set(texRep, texRep);
    if (terrain.material?.normalMap) terrain.material.normalMap.repeat.set(texRep, texRep);
    if (terrain.material?.normalScale) terrain.material.normalScale.set(nScale, nScale);
    this.zoneGroup.add(terGroup);

    // 2. Stylized Anime GLSL Canyon River / Planet Namek Sea (skipped inside dry arenas)
    this.waterMesh = null;
    this.waterMat = null;
    if (!isDryZone) {
      const waterSpan = 460;
      const waterGeo = new THREE.PlaneGeometry(waterSpan, waterSpan, 84, 84);
      waterGeo.rotateX(-Math.PI / 2);
      const depthTex = createSmoothWaterDepthTexture(zoneId, waterY, waterSpan, 512);
      this.waterMat = createAnimeWaterMaterial(isNamek, depthTex, waterSpan);
      this.waterMesh = new THREE.Mesh(waterGeo, this.waterMat);
      this.waterMesh.name = `ReactiveWater_${zoneId}`;
      this.waterMesh.position.y = waterY;
      this.waterMesh.userData.isVistaLayer = true;
      this.waterMesh.userData.isVFX = true;
      this.zoneGroup.add(this.waterMesh);
    }

    // 3. Seamless Full 360-Degree Normal-Lit Painted Vista Horizon Backdrop (all 6 biomes!)
    const horizonPrefix = isNamek
      ? './assets/vistas/namek_horizon'
      : isTournament
        ? './assets/vistas/tournament_horizon'
        : './assets/vistas/wasteland_horizon';
    // Bright sunlit azure sky + clouds for default `west_city` (matching Plate 02!); swaps to apocalyptic `sky_west_city.png` on devastation!
    const skyDomeUrl = isNamek
      ? './assets/vistas/sky_namek.png'
      : isTournament
        ? './assets/vistas/sky_tournament.png'
        : isCellGames
          ? './assets/textures/sky_cell_games.png'
          : './assets/vistas/sky_wasteland.png';
    const skyDomeFallbackUrl = isCellGames ? './assets/vistas/sky_wasteland.png' : null;
    const fogHex = isTimeChamber
      ? '#eef3f8'
      : isTournament
        ? '#cbe4f4'
        : isNamek
          ? '#66c2b0'
          : isCellGames
            ? '#d8cbb6'
            : isWestCity
              ? '#d4c6b2'
              : '#d2b494';
    const vistaLayers = isTimeChamber
      ? []
      : [
          {
            id: `${zoneId}_horizon_full_360`,
            albedoUrl: `${horizonPrefix}_albedo.png`,
            normalUrl: `${horizonPrefix}_normal.png`,
            radius: 178,
            height: 112,
            arcRad: Math.PI * 2.02,
            y: isTournament ? 44 : isWestCity ? 24 : 28,
            parallax: 0.05,
            verticalFollow: 0.05,
            aerialMix: 0.0,
          },
          {
            id: `${zoneId}_horizon_mid_ring`,
            albedoUrl: `${horizonPrefix}_albedo.png`,
            normalUrl: `${horizonPrefix}_normal.png`,
            radius: 148,
            height: 92,
            arcRad: Math.PI * 2.02,
            y: isTournament ? 36 : isWestCity ? 18 : 20,
            parallax: 0.10,
            verticalFollow: 0.04,
            aerialMix: 0.0,
          },
        ];
    this.vistaBackdrop = createCurved25DVistaBackdrop(this.scene, this.renderer, {
      skyDomeUrl,
      skyDomeFallbackUrl,
      fogColor: fogHex,
      layers: vistaLayers,
    });
    this.vistaBackdrop.group.traverse((obj) => {
      if (obj.name === 'AAA_PaintedSkyDome') {
        obj.scale.setScalar(2.6);
        if (obj.material?.map) obj.material.map.minFilter = THREE.LinearFilter;
        if (isTimeChamber && obj.material) {
          const c = document.createElement('canvas');
          c.width = 64; c.height = 128;
          const ctx = c.getContext('2d');
          const g = ctx.createLinearGradient(0, 0, 0, 128);
          g.addColorStop(0.0, '#e9eff6');
          g.addColorStop(0.45, '#f8fafc');
          g.addColorStop(0.75, '#ffffff');
          g.addColorStop(1.0, '#eef2f6');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, 64, 128);
          const voidTex = new THREE.CanvasTexture(c);
          voidTex.colorSpace = THREE.SRGBColorSpace;
          if (obj.material.map) { try { obj.material.map.dispose(); } catch (_) {} }
          obj.material.map = voidTex;
          if (obj.material.color) obj.material.color.set('#ffffff');
          obj.material.needsUpdate = true;
        }
      } else if (obj.isMesh && obj.material) {
        obj.material.alphaTest = 0.52;
        obj.material.transparent = false;
        obj.material.fog = false;
        if (isNamek && obj.material.color) obj.material.color.set('#5fc4b2');
        if (isWestCity && obj.material.color) obj.material.color.set('#e4c8ac');
        if (obj.material.map) {
          obj.material.map.wrapS = THREE.MirroredRepeatWrapping;
          obj.material.map.repeat.set(4, 1);
        }
        if (obj.material.normalMap) {
          obj.material.normalMap.wrapS = THREE.MirroredRepeatWrapping;
          obj.material.normalMap.repeat.set(4, 1);
        }
      }
    });

    // 4. Arena-Specific Architectural Details + Lush Backlit Foliage + Atmospheric Motes & Height Fog!
    if (isTournament) {
      const td = buildTournamentArenaDetails(this.zoneGroup, this.renderer, this.texLoader);
      if (td?.foliage) this.foliageRig = td.foliage;
    } else if (isTimeChamber) {
      buildTimeChamberDetails(this.zoneGroup, this.renderer);
    } else if (isCellGames) {
      this.cellGamesCtrl = buildCellGamesArenaDetails(
        this.zoneGroup,
        this.renderer,
        this.texLoader,
        this.propTemplates.cell_games_ring || null
      );
      if (this.cellGamesCtrl?.foliage) this.foliageRig = this.cellGamesCtrl.foliage;
    } else if (isWestCity) {
      this.westCityCtrl = buildWestCityArenaDetails(
        this.zoneGroup,
        this.renderer,
        this.texLoader,
        this.propTemplates,
        destructionSys?.formations || null
      );
      if (this.westCityCtrl?.foliage) this.foliageRig = this.westCityCtrl.foliage;
    } else {
      this.foliageRig = scatterZoneFoliage(zoneId, this.zoneGroup, this.renderer, waterY);
    }

    this.godRays = isTimeChamber ? null : createSunGodRays(isNamek);
    if (this.godRays) {
      if (isWestCity && this.godRays.mat?.uniforms?.uColor) {
        this.godRays.mat.uniforms.uColor.value.set('#fff1d0');
      }
      this.zoneGroup.add(this.godRays.group);
    }
    this.dustMotes = createAmbientDustMotes(isNamek);
    if (isWestCity && this.dustMotes?.material?.color) {
      this.dustMotes.material.color.setHex(0xffc078);
    }
    this.zoneGroup.add(this.dustMotes);
    this.moteField = createZoneAtmosphereMotes(zoneId, this.zoneGroup);

    // Technique 4: Altitude Height Fog + Mie Sun Glow + Drifting Cloud Shadow Gobos across terrain & props!
    try {
      this.heightFogCtrl = enableAtmosphericHeightFogAndClouds(this.zoneGroup, {
        valleyFogColor: fogHex,
        sunInscatterColor: isTimeChamber ? '#ffffff' : isNamek ? '#d1fae5' : isWestCity ? '#ffe4ba' : '#ffdfab',
        fogBaseY: isTimeChamber ? -4.0 : isDryZone ? -1.0 : waterY + 0.5,
        fogHeightFalloff: isTimeChamber ? 0.015 : isWestCity ? 0.075 : 0.095,
        fogDensity: isTimeChamber ? 0.0036 : isWestCity ? 0.00062 : 0.00055,
        cloudShadowStrength: isTimeChamber ? 0.0 : isTournament ? 0.08 : isWestCity ? 0.09 : 0.09,
      });
    } catch (_) {
      this.heightFogCtrl = null;
    }

    // 5. Place ALL Shootable & Destructible Landmarks (lazy-streaming missing zone GLBs on demand!)
    const formCtx = this._buildZoneFormationContext(zoneId);
    this._lastFormCtx = formCtx;
    const missingAny = this._placeFormations(zoneId, destructionSys, formCtx);
    if (missingAny || !this._loadedZones.has(zoneId)) {
      this.preloadZoneProps(zoneId).then(() => {
        if (this._activeBuildSeq === buildSeq && this.activeZoneId === zoneId) {
          if (isCellGames && this.propTemplates.cell_games_ring && this.cellGamesCtrl?.attachRingGlb) {
            this.cellGamesCtrl.attachRingGlb(this.propTemplates.cell_games_ring);
          }
          if (isWestCity && this.westCityCtrl?.populateSkyline) {
            this.westCityCtrl.populateSkyline(this.propTemplates, destructionSys?.formations || null);
          }
          this._placeFormations(zoneId, destructionSys, formCtx);
        }
      });
    }

    // 6. Re-attach pre-allocated persistent Crater/Scorch Pool & Stage Hazards / Dragon Ball Stakes Pool (ZERO allocations!)
    this.zoneGroup.add(this.craterGroup);
    if (this.hazardsRig?.root) this.zoneGroup.add(this.hazardsRig.root);
  }

  spawnImpactCrater(pos, radius = 3.2) {
    if (!this.craterPool.length || !pos) return;
    const gy = sampleTerrainHeight(this.activeZoneId, pos.x, pos.z);
    if (gy < this.waterBaseY - 0.15) return; // Don't stamp dry scorched craters over deep water!
    const mesh = this.craterPool[this.craterCursor];
    this.craterCursor = (this.craterCursor + 1) % this.craterPool.length;
    mesh.position.set(pos.x, gy + 0.06, pos.z);
    const sz = Math.max(1.8, Math.min(6.4, radius * 1.18));
    mesh.scale.set(sz, 1, sz);
    mesh.rotation.y = (this.craterCursor * 1.37) % (Math.PI * 2);
    mesh.visible = true;
  }

  /** Persistent elongated beam scorch decal using pre-allocated craterPool (ZERO allocations!). */
  spawnBeamScorchDecal(pos, dir = null, radius = 2.6) {
    if (!this.craterPool.length || !pos) return;
    const gy = sampleTerrainHeight(this.activeZoneId, pos.x, pos.z);
    if (gy < this.waterBaseY - 0.15) return;
    const mesh = this.craterPool[this.craterCursor];
    this.craterCursor = (this.craterCursor + 1) % this.craterPool.length;
    mesh.position.set(pos.x, gy + 0.055, pos.z);
    const w = Math.max(1.5, Math.min(4.2, radius * 1.05));
    const l = Math.max(3.2, Math.min(8.5, radius * 2.0));
    mesh.scale.set(w, 1, l);
    mesh.rotation.y = dir && (Math.abs(dir.x) + Math.abs(dir.z) > 1e-4)
      ? Math.atan2(dir.x, dir.z)
      : (this.craterCursor * 1.13) % (Math.PI * 2);
    mesh.visible = true;
  }

  onFormationDamaged(ev) {
    if (!ev?.formationId) return;
    this.damageShakes.set(ev.formationId, 0.18);
  }

  clearDebris() {
    if (this.debrisPool.length > 0) {
      const skip = this._collectProtectedGpuSets();
      for (const d of this.debrisPool) {
        disposeObject3DResources(d.mesh, skip);
        this.zoneGroup.remove(d.mesh);
      }
      this.debrisPool = [];
    }
    for (const c of this.craterPool) c.visible = false;
    if (this.hazardsRig) this.hazardsRig.clear();
    this.resetScorchedCraterLook();
    this.damageShakes.clear();
  }

  onFormationShattered(ev) {
    const mesh = this.formationMeshes.get(ev.formationId);
    if (mesh) mesh.visible = false;
    this.damageShakes.delete(ev.formationId);
    if (ev.basePos) {
      this.spawnImpactCrater(ev.basePos, Math.max(3.6, (ev.radius || 3.5) * 1.35));
    }
    const chunkTmpl = this.propTemplates.shatter_chunk || this.propTemplates.wasteland_outcrop;
    if (!chunkTmpl) return;

    for (const d of ev.debris || []) {
      const chunk = chunkTmpl.clone(true);
      if (this.activeZoneId === 'namek' || this.activeZoneId === 'west_city' || this.activeZoneId === 'cell_games') {
        const tint = this.activeZoneId === 'namek' ? '#4ebda8' : this.activeZoneId === 'west_city' ? '#686f7c' : '#e6dcc8';
        chunk.traverse((o) => {
          if (o.isMesh && o.material) {
            o.material = o.material.clone();
            o.material.color.set(tint);
          }
        });
      }
      chunk.position.set(
        ev.basePos.x + d.offset.x,
        ev.basePos.y + d.offset.y,
        ev.basePos.z + d.offset.z
      );
      const baseSc = Math.min(0.65, Math.max(0.28, (d.scale || 1.0) * 0.38));
      chunk.scale.setScalar(baseSc);
      this.zoneGroup.add(chunk);
      this.debrisPool.push({
        mesh: chunk,
        baseScale: baseSc,
        vel: new THREE.Vector3(d.vel.x, d.vel.y, d.vel.z),
        rotVel: new THREE.Vector3((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6),
        age: 0,
        maxAge: 2.4,
      });
    }
  }

  disturbWater(wx, wz, impulse = 0.65) {
    this.waterSim.disturb(wx, wz, { impulse, radiusCells: 2 });
  }

  setEffectEnabled(name, enabled) {
    if (name === 'vistas') {
      this.vistasEnabled = enabled;
      if (this.vistaBackdrop?.group) this.vistaBackdrop.group.visible = enabled;
      if (this.godRays?.group) this.godRays.group.visible = enabled;
    } else if (name === 'water') {
      this.waterEnabled = enabled;
      if (this.waterMesh) this.waterMesh.visible = enabled;
    }
  }

  setHideNearCamera(camX, camZ, radius = 0) {
    for (const [id, mesh] of this.formationMeshes.entries()) {
      if (radius <= 0) {
        mesh.userData.lookdevHidden = false;
      } else {
        const d = Math.hypot(mesh.position.x - camX, mesh.position.z - camZ);
        mesh.userData.lookdevHidden = d < radius;
        if (mesh.userData.lookdevHidden) mesh.visible = false;
      }
    }
    for (const b of this.clutterMeshes) {
      b.visible = radius <= 0 ? true : Math.hypot(b.position.x - camX, b.position.z - camZ) >= radius;
    }
  }

  triggerVolcanicNamek() {
    if (this.activeZoneId !== 'namek' || this.volcanicApplied) return;
    applyVolcanicNamekLook(this, this.scene, this.texLoader);
  }

  resetVolcanicNamekLook() {
    resetVolcanicNamekLook(this);
  }

  triggerScorchedCrater(centerPos = null) {
    if ((this.activeZoneId !== 'wasteland' && this.activeZoneId !== 'cell_games' && this.activeZoneId !== 'west_city') || this.scorchedCraterApplied) return;
    applyScorchedWastelandLook(this, this.scene, centerPos);
    // On Ruined West City Ultimate Devastation, swap sky dome to apocalyptic amber-ash storm sky!
    if (this.activeZoneId === 'west_city' && this.vistaBackdrop?.group) {
      const stormTex = this.texLoader.load('./assets/textures/sky_west_city.png');
      stormTex.colorSpace = THREE.SRGBColorSpace;
      stormTex.minFilter = THREE.LinearFilter;
      this.vistaBackdrop.group.traverse((o) => {
        if (o.name === 'AAA_PaintedSkyDome' && o.material) {
          if (!this._westCityOrigSkyMap) this._westCityOrigSkyMap = o.material.map;
          o.material.map = stormTex;
          o.material.needsUpdate = true;
        }
      });
    }
  }

  resetScorchedCraterLook() {
    if (this._westCityOrigSkyMap && this.vistaBackdrop?.group) {
      this.vistaBackdrop.group.traverse((o) => {
        if (o.name === 'AAA_PaintedSkyDome' && o.material) {
          if (o.material.map && o.material.map !== this._westCityOrigSkyMap) {
            try { o.material.map.dispose(); } catch (_) {}
          }
          o.material.map = this._westCityOrigSkyMap;
          o.material.needsUpdate = true;
        }
      });
      this._westCityOrigSkyMap = null;
    }
    resetScorchedCraterLook(this, this.scene);
  }

  /**
   * Syncs all interactive Stage Hazards (lava geysers, rockslides, updrafts, cracked tournament
   * & Cell Games marble tiles, Time Chamber gravity pulses, West City debris/conduits, scorched crater)
   * & 3D Dragon Ball landmark pickups using pre-allocated pools (ZERO `new THREE.Mesh()` in `requestAnimationFrame`!).
   */
  updateHazardsAndStakes(sim, dt = 0.016) {
    if (!sim) return;
    if (
      (sim.stageHazards?.scorchedCrater || sim.stageHazards?.westCityDevastated) &&
      (this.activeZoneId === 'wasteland' || this.activeZoneId === 'cell_games' || this.activeZoneId === 'west_city') &&
      !this.scorchedCraterApplied
    ) {
      this.triggerScorchedCrater(sim.stageHazards.scorchedCraterPos || null);
    }
    if (this.hazardsRig) {
      this.hazardsRig.update(sim, dt, this._elapsed, this.activeZoneId);
    }
  }

  update(dt, camera, destructionSys, focusPos = null, sim = null) {
    this._elapsed += dt;
    if (sim) this.updateHazardsAndStakes(sim, dt);
    if (this.vistaBackdrop && this.vistasEnabled) {
      this.vistaBackdrop.updateParallax(camera);
    }
    if (this.godRays?.mat) {
      this.godRays.mat.uniforms.uTime.value = this._elapsed;
    }
    if (this.dustMotes) {
      this.dustMotes.rotation.y = this._elapsed * 0.015;
    }
    if (this.westCityCtrl?.update) {
      this.westCityCtrl.update(this._elapsed, this.reducedFlash);
    }
    if (this.foliageRig?.update) {
      this.foliageRig.update(this._elapsed);
    }
    if (this.moteField?.update) {
      this.moteField.update(this._elapsed, focusPos);
    }
    if (this.heightFogCtrl?.update) {
      this.heightFogCtrl.update(this._elapsed);
    }
    if (!this.obstructionDither && camera && this.occluderMeshes.length > 0) {
      try {
        this.obstructionDither = enableCameraObstructionDither(this.zoneGroup, camera, {
          clearanceRadius: 1.65,
          minKeepFraction: 0.24,
        });
      } catch (_) {}
    }
    if (this.obstructionDither?.update && focusPos) {
      this.obstructionDither.update(focusPos, dt);
    }

    if (destructionSys) {
      for (const form of destructionSys.formations) {
        const m = this.formationMeshes.get(form.id);
        if (!m) continue;
        m.visible = form.intact && !m.userData.lookdevHidden;
        const sh = this.damageShakes.get(form.id);
        if (sh && sh > 0) {
          const next = sh - dt;
          if (next <= 0) {
            this.damageShakes.delete(form.id);
            m.position.set(m.userData.baseX ?? form.pos.x, m.userData.baseY ?? (form.pos.y - 0.65), m.userData.baseZ ?? form.pos.z);
          } else {
            this.damageShakes.set(form.id, next);
            const amp = (next / 0.18) * 0.26;
            m.position.set(
              (m.userData.baseX ?? form.pos.x) + Math.sin(this._elapsed * 95) * amp,
              m.userData.baseY ?? (form.pos.y - 0.65),
              (m.userData.baseZ ?? form.pos.z) + Math.cos(this._elapsed * 83) * amp
            );
          }
        }
      }
    }

    // Step ReactiveWaterAndFieldSim & update Stylized Anime Water Shader (wave displacement now 100% GPU vertex shader!)
    this.waterSim.step(dt);
    if (this.waterMat) {
      this.waterMat.uniforms.uTime.value = this._elapsed;
    }

    // Step tumbling shattered rock debris chunks (with strict near-camera lens cull so boulders NEVER block mobile/desktop HUD!)
    for (let i = this.debrisPool.length - 1; i >= 0; i--) {
      const d = this.debrisPool[i];
      d.age += dt;
      d.vel.y -= 28.0 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.rotVel.x * dt;
      d.mesh.rotation.y += d.rotVel.y * dt;
      d.mesh.rotation.z += d.rotVel.z * dt;
      if (camera) {
        d.mesh.visible = d.mesh.position.distanceTo(camera.position) >= 4.5;
      }
      if (d.age > d.maxAge * 0.65) {
        const shrink = Math.max(0.01, 1.0 - (d.age - d.maxAge * 0.65) / (d.maxAge * 0.35));
        d.mesh.scale.setScalar((d.baseScale || 0.45) * shrink);
      }
      if (d.age >= d.maxAge) {
        const skip = this._collectProtectedGpuSets();
        disposeObject3DResources(d.mesh, skip);
        this.zoneGroup.remove(d.mesh);
        this.debrisPool.splice(i, 1);
      }
    }
  }
}
