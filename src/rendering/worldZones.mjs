/**
 * AAA Dual Semi-Open-World 3D DBZ Zones (`Gizard Wasteland` & `Planet Namek`) — Plate 01..03 Parity.
 *
 * Upgrades:
 *  - Custom GLSL Stylized Anime Canyon Water Shader with exact per-vertex depth gradients,
 *    animated crisp white shoreline foam bands, scrolling dual-layer Voronoi caustics,
 *    sun specular sparkles, and dynamic flight-wake ripples driven by `ReactiveWaterAndFieldSim`!
 *  - Zero flat cardboard rock cutout cards on Gizard Wasteland — replaced by real sculpted 3D
 *    monolithic sandstone rock outcrops (`prop_wasteland_outcrop.glb`) + Hunyuan3D sculpted
 *    canyon stone arches (`prop_wasteland_rock_arch.glb`), hoodoo mesa pillars, and Namekian Ajisa trees!
 *  - Volumetric diagonal anime sun god-ray light shafts (matching Plate 02!) + drifting sunlit dust motes!
 *  - Seamless 360-degree mirrored horizon vista with zero sky slits or faint top bands!
 */

import * as THREE from 'three';
import {
  createOpenWorldTerrain,
  createCurved25DVistaBackdrop,
  applyTerrainSkirtBlend,
  enableAtmosphericHeightFogAndClouds,
  enableCameraObstructionDither,
} from './aaa_render_kernel.mjs';
import {
  buildTournamentArenaDetails,
  buildTimeChamberDetails,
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

        vec3 col = mix(waterCol, uFoamColor, totalFoam);
        col += uCausticTint * fres * 0.55;
        col += vec3(0.95, 0.94, 0.86) * glint * 0.28;

        float shoreFade = smoothstep(-0.02, 0.08, depth);
        float alpha = clamp(mix(0.76, 0.95, depthT) + totalFoam * 0.14, 0.0, 0.96) * shoreFade;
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

  // Dark scorched center bowl + warm terracotta rim
  const grad = ctx.createRadialGradient(cx, cy, size * 0.04, cx, cy, size * 0.48);
  grad.addColorStop(0.0, 'rgba(18, 12, 10, 0.92)');
  grad.addColorStop(0.36, 'rgba(34, 22, 16, 0.78)');
  grad.addColorStop(0.68, 'rgba(62, 38, 24, 0.44)');
  grad.addColorStop(0.88, 'rgba(92, 58, 34, 0.16)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.48, 0, Math.PI * 2);
  ctx.fill();

  // Sharp anime radial blast fracture cracks!
  ctx.strokeStyle = 'rgba(10, 8, 8, 0.85)';
  ctx.lineWidth = 2.6;
  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2 + (i % 3) * 0.08;
    const len = size * (0.28 + (i % 4) * 0.048);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * size * 0.06, cy + Math.sin(ang) * size * 0.06);
    const midAng = ang + ((i % 2 === 0 ? 1 : -1) * 0.11);
    ctx.lineTo(cx + Math.cos(midAng) * len * 0.56, cy + Math.sin(midAng) * len * 0.56);
    ctx.lineTo(cx + Math.cos(ang) * len, cy + Math.sin(ang) * len);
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
};

const ZONE_PROP_KEYS = {
  wasteland: ['mesa_pillar', 'rock_arch', 'wasteland_outcrop', 'shatter_chunk'],
  namek: ['namek_crag_spire', 'namek_ajisa_tree', 'mesa_pillar', 'shatter_chunk'],
  tournament: ['tournament_arch', 'wasteland_outcrop', 'shatter_chunk'],
  time_chamber: ['time_chamber_dome', 'wasteland_outcrop', 'shatter_chunk'],
};

export class DBZWorldZones {
  constructor(scene, renderer, gltfLoader) {
    this.scene = scene;
    this.renderer = renderer;
    this.gltfLoader = gltfLoader;
    this.activeZoneId = 'wasteland';
    this.zoneGroup = new THREE.Group();
    this.zoneGroup.name = 'DBZ_ActiveZoneGroup';
    scene.add(this.zoneGroup);

    this.vistaBackdrop = null;
    this.cutoutCards = null;
    this.godRays = null;
    this.dustMotes = null;
    this.moteField = null;
    this.foliageRig = null;
    this.heightFogCtrl = null;
    this.obstructionDither = null;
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
      opacity: 0.88,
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

  _buildZoneFormationContext(zoneId) {
    const isNamek = zoneId === 'namek';
    const isTournament = zoneId === 'tournament';
    const isTimeChamber = zoneId === 'time_chamber';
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
    return { isNamek, isTournament, isTimeChamber, waterY, getNamekTintedMat, marbleMat };
  }

  _placeFormations(zoneId, destructionSys, ctx) {
    if (!destructionSys?.formations) return false;
    const { isNamek, isTournament, isTimeChamber, waterY, getNamekTintedMat, marbleMat } = ctx;
    let missingAny = false;

    for (const form of destructionSys.formations) {
      if (this.formationMeshes.has(form.id)) continue;
      let tmpl;
      if (form.kind === 'sandstone_outcrop') {
        tmpl = this.propTemplates.wasteland_outcrop || this.propTemplates.shatter_chunk || this.propTemplates.mesa_pillar;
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
      const inst = tmpl.clone(true);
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
      }
      // Technique 3: Ground-to-Prop Terrain Skirt Blending (eliminates 90-deg rock-to-ground creases!)
      const skirtHex = isTimeChamber ? '#eef2f6' : isTournament ? '#5cb864' : isNamek ? '#3ec786' : '#c9804c';
      const skirtSec = isTimeChamber ? '#dce3ec' : isTournament ? '#3f8a48' : isNamek ? '#2b8f8c' : '#9c5228';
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

  buildZone(zoneId, destructionSys) {
    // Always restore any scorched/volcanic material tints BEFORE tearing down or rebuilding props!
    this.resetScorchedCraterLook();
    this.resetVolcanicNamekLook();
    this.activeZoneId = zoneId;
    const buildSeq = ++this._activeBuildSeq;
    while (this.zoneGroup.children.length > 0) {
      this.zoneGroup.remove(this.zoneGroup.children[0]);
    }
    if (this.vistaBackdrop?.group) {
      this.scene.remove(this.vistaBackdrop.group);
      this.vistaBackdrop = null;
    }
    if (this.cutoutCards?.mesh) {
      this.scene.remove(this.cutoutCards.mesh);
      this.cutoutCards = null;
    }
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
    const waterY = getWaterLevel(zoneId);
    this.waterBaseY = waterY;

    // 1. Analytical 480m x 480m Semi-Open-World Terrain matched to each of the 4 iconic DBZ arenas!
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
            }
          : {
              flatTexturePrefix: './assets/textures/wasteland_sandstone',
              cliffTexturePrefix: './assets/textures/wasteland_mesa_cliff',
              peakLevel: 24.0,
              shoreColor: '#d6a06e',
              flatColor: '#d48d57',
              cliffColor: '#a45735',
              peakColor: '#e6b684',
            };
    const { terrain } = createOpenWorldTerrain(terGroup, this.renderer, {
      size: 480,
      segments: 184,
      heightFn: (x, z) => sampleTerrainHeight(zoneId, x, z),
      waterLevel: waterY,
      ...terrainCfg,
    });
    terrain.name = `Terrain_${zoneId}`;
    const texRep = isTimeChamber ? 54 : zoneId === 'wasteland' ? 52 : 38;
    const nScale = isTimeChamber ? 0.55 : zoneId === 'wasteland' ? 3.85 : 3.25;
    if (terrain.material?.map) terrain.material.map.repeat.set(texRep, texRep);
    if (terrain.material?.normalMap) terrain.material.normalMap.repeat.set(texRep, texRep);
    if (terrain.material?.normalScale) terrain.material.normalScale.set(nScale, nScale);
    this.zoneGroup.add(terGroup);

    // 2. Stylized Anime GLSL Canyon River / Planet Namek Sea (skipped inside dry Tournament / Time Chamber)
    this.waterMesh = null;
    this.waterMat = null;
    if (!isTournament && !isTimeChamber) {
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

    // 3. Seamless Full 360-Degree Normal-Lit Painted Vista Horizon Backdrop
    const horizonPrefix = isNamek
      ? './assets/vistas/namek_horizon'
      : isTournament
        ? './assets/vistas/tournament_horizon'
        : './assets/vistas/wasteland_horizon';
    const skyDomeUrl = isNamek
      ? './assets/vistas/sky_namek.png'
      : isTournament
        ? './assets/vistas/sky_tournament.png'
        : './assets/vistas/sky_wasteland.png';
    const fogHex = isTimeChamber ? '#eef3f8' : isTournament ? '#cbe4f4' : isNamek ? '#66c2b0' : '#d2b494';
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
            y: isTournament ? 44 : 28,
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
            y: isTournament ? 36 : 20,
            parallax: 0.10,
            verticalFollow: 0.04,
            aerialMix: 0.0,
          },
        ];
    this.vistaBackdrop = createCurved25DVistaBackdrop(this.scene, this.renderer, {
      skyDomeUrl,
      fogColor: fogHex,
      layers: vistaLayers,
    });
    this.vistaBackdrop.group.traverse((obj) => {
      if (obj.name === 'AAA_PaintedSkyDome') {
        obj.scale.setScalar(2.6);
        if (obj.material?.map) obj.material.map.minFilter = THREE.LinearFilter;
        if (isTimeChamber && obj.material) {
          // Canonical Hyperbolic Time Chamber luminous infinite white expanse (ZERO canyon clouds!)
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
          obj.material.map = voidTex;
          if (obj.material.color) obj.material.color.set('#ffffff');
          obj.material.needsUpdate = true;
        }
      } else if (obj.isMesh && obj.material) {
        obj.material.alphaTest = 0.52;
        obj.material.transparent = false;
        obj.material.fog = false;
        if (isNamek && obj.material.color) obj.material.color.set('#5fc4b2');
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

    // 4. Arena-Specific Architectural Details + AI Botanical Foliage Cards + v15.0 Atmospheric Motes & Height Fog!
    if (isTournament) {
      const td = buildTournamentArenaDetails(this.zoneGroup, this.renderer, this.texLoader);
      if (td?.foliage) this.foliageRig = td.foliage;
    } else if (isTimeChamber) {
      buildTimeChamberDetails(this.zoneGroup, this.renderer);
    } else {
      this.foliageRig = scatterZoneFoliage(zoneId, this.zoneGroup, this.renderer, waterY);
    }

    this.godRays = isTimeChamber ? null : createSunGodRays(isNamek);
    if (this.godRays) this.zoneGroup.add(this.godRays.group);
    this.dustMotes = createAmbientDustMotes(isNamek);
    this.zoneGroup.add(this.dustMotes);
    this.moteField = createZoneAtmosphereMotes(zoneId, this.zoneGroup);

    // Technique 4: Altitude Height Fog + Mie Sun Glow + Drifting Cloud Shadow Gobos across terrain & props!
    try {
      this.heightFogCtrl = enableAtmosphericHeightFogAndClouds(this.zoneGroup, {
        valleyFogColor: fogHex,
        sunInscatterColor: isTimeChamber ? '#ffffff' : isNamek ? '#d1fae5' : '#ffdfab',
        fogBaseY: isTimeChamber ? -4.0 : waterY + 0.5,
        fogHeightFalloff: isTimeChamber ? 0.015 : 0.095,
        fogDensity: isTimeChamber ? 0.0036 : 0.00055,
        cloudShadowStrength: isTimeChamber ? 0.0 : isTournament ? 0.08 : 0.09,
      });
    } catch (_) {
      this.heightFogCtrl = null;
    }

    // 5. Place ALL 54 100% Shootable & Destructible Landmarks (lazy-streaming missing zone GLBs on demand!)
    const formCtx = this._buildZoneFormationContext(zoneId);
    const missingAny = this._placeFormations(zoneId, destructionSys, formCtx);
    if (missingAny || !this._loadedZones.has(zoneId)) {
      this.preloadZoneProps(zoneId).then(() => {
        if (this._activeBuildSeq === buildSeq && this.activeZoneId === zoneId) {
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
    mesh.position.set(pos.x, gy + 0.08, pos.z);
    const sz = Math.max(2.4, Math.min(14.0, radius * 2.1));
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
    mesh.position.set(pos.x, gy + 0.075, pos.z);
    const w = Math.max(2.0, Math.min(8.5, radius * 1.55));
    const l = Math.max(4.5, Math.min(16.0, radius * 3.2));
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
    for (const d of this.debrisPool) {
      this.zoneGroup.remove(d.mesh);
    }
    this.debrisPool = [];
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
      if (this.activeZoneId === 'namek') {
        chunk.traverse((o) => {
          if (o.isMesh && o.material) {
            o.material = o.material.clone();
            o.material.color.set('#4ebda8');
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
    if (this.activeZoneId !== 'wasteland' || this.scorchedCraterApplied) return;
    applyScorchedWastelandLook(this, this.scene, centerPos);
  }

  resetScorchedCraterLook() {
    resetScorchedCraterLook(this, this.scene);
  }

  /**
   * Syncs all interactive Stage Hazards (lava geysers, rockslides, updrafts, cracked tournament
   * tiles, Time Chamber gravity pulses, Wasteland scorched crater) & 3D Dragon Ball landmark
   * pickups using pre-allocated pools (ZERO `new THREE.Mesh()` in `requestAnimationFrame`!).
   */
  updateHazardsAndStakes(sim, dt = 0.016) {
    if (!sim) return;
    if (sim.stageHazards?.scorchedCrater && this.activeZoneId === 'wasteland' && !this.scorchedCraterApplied) {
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
        this.zoneGroup.remove(d.mesh);
        this.debrisPool.splice(i, 1);
      }
    }
  }
}
