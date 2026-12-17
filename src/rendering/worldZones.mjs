/**
 * AAA 5-Arena Semi-Open-World 3D DBZ Zones:
 *  - `wasteland`    : Gizard Wasteland (terracotta canyon, turquoise river, stone arches)
 *  - `namek`        : Planet Namek (emerald archipelago, dual-sun sea, Ajisa trees)
 *  - `dying_namek`  : Dying Volcanic Namek (molten magma sea, crimson sky, lightning, lava geyser hazards)
 *  - `tournament`   : World Tournament Ring (elevated 36m x 36m Tenkaichi tiled ring, ring-out perimeter)
 *  - `time_chamber` : Hyperbolic Time Chamber (Kami domed temple, pearlescent mirror-sheen marble void)
 * Plus Live-3D Shenron Altar Showcase (`setShenronAltarShowcase(enabled)`), mid-fight
 * `triggerNamekCataclysm()` morph, lazy zone-first `preloadProps(zoneId)` (< 4 MB cold boot),
 * `warmAllProps()`, and `setFogRelief(enabled)` comfort mode.
 */

import * as THREE from 'three';
import {
  createOpenWorldTerrain,
  createCurved25DVistaBackdrop,
} from './aaa_render_kernel.mjs';
import { ReactiveWaterAndFieldSim } from '../core/aaa_gameplay_physics_audio.mjs';
import { createSoftGlowTexture } from '../vfx/aaa_vfx_and_hud_kit.mjs';
import { sampleTerrainHeight, getWaterLevel } from '../sim/math3d.mjs';

const PROP_URLS = {
  mesa_pillar: './assets/models/prop_wasteland_mesa_pillar.glb',
  rock_arch: './assets/models/prop_wasteland_rock_arch.glb',
  wasteland_outcrop: './assets/models/prop_wasteland_outcrop.glb',
  namek_crag_spire: './assets/models/prop_namek_crag_spire.glb',
  namek_ajisa_tree: './assets/models/prop_namek_ajisa_tree.glb',
  shatter_chunk: './assets/models/prop_shatter_rock_chunk.glb',
  tournament_ring: './assets/models/prop_tournament_ring.glb',
  time_chamber_temple: './assets/models/prop_time_chamber_temple.glb',
  shenron_altar: './assets/models/prop_shenron_altar.glb',
};

const ZONE_PROP_KEYS = {
  wasteland: ['mesa_pillar', 'rock_arch', 'wasteland_outcrop', 'shatter_chunk'],
  namek: ['namek_crag_spire', 'namek_ajisa_tree', 'shatter_chunk'],
  dying_namek: ['namek_crag_spire', 'namek_ajisa_tree', 'shatter_chunk'],
  tournament: ['tournament_ring', 'shatter_chunk'],
  time_chamber: ['time_chamber_temple', 'shatter_chunk'],
  shenron: ['shenron_altar'],
};

function tagVfxTree(root) {
  root.traverse((o) => {
    o.userData.isVFX = true;
    o.castShadow = false;
    o.receiveShadow = false;
  });
}

/** Bake a high-resolution 512x512 bilinear water depth DataTexture (0.9m precision, ZERO polygonal shore faceting!) */
function createSmoothWaterDepthTexture(zoneId, waterY, span = 460, res = 512) {
  const data = new Uint8Array(res * res * 4);
  const half = span * 0.5;
  for (let iy = 0; iy < res; iy++) {
    const wz = (iy / (res - 1)) * span - half;
    for (let ix = 0; ix < res; ix++) {
      const wx = (ix / (res - 1)) * span - half;
      const d = waterY - sampleTerrainHeight(zoneId, wx, wz);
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

/**
 * Custom GLSL Stylized Anime Water + Molten Volcanic Magma Morph Shader!
 * Smoothly morphs from emerald Namek water (`uCataclysm = 0.0`) to boiling molten magma (`uCataclysm = 1.0`).
 */
function createAnimeWaterMaterial(isNamek, depthTex, waterSpan = 460.0, initialCataclysm = 0.0) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uDepthMap: { value: depthTex },
      uWaterSpan: { value: waterSpan },
      uCataclysm: { value: initialCataclysm },
      uShallowColor: { value: new THREE.Color(isNamek ? '#199e90' : '#12858c') },
      uDeepColor: { value: new THREE.Color(isNamek ? '#07454d' : '#063d54') },
      uFoamColor: { value: new THREE.Color(isNamek ? '#d1fae5' : '#e0f7fa') },
      uSunDir: { value: new THREE.Vector3(0.55, 0.72, -0.42).normalize() },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uCataclysm;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float t = uTime * mix(1.9, 2.7, uCataclysm);
        float swell = mix(1.0, 1.55, uCataclysm);
        wp.y += (sin(wp.x * 0.09 + t) * 0.14 + cos(wp.z * 0.11 - t * 0.85) * 0.10) * swell;
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uDepthMap;
      uniform float uWaterSpan;
      uniform float uCataclysm;
      uniform vec3 uShallowColor;
      uniform vec3 uDeepColor;
      uniform vec3 uFoamColor;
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

        float depthT = clamp(depth / 2.6, 0.0, 1.0);
        vec3 waterCol = mix(uShallowColor, uDeepColor, smoothstep(0.0, 1.0, depthT));
        waterCol *= (1.0 - trough * 0.26);
        waterCol += vec3(0.08, 0.25, 0.28) * caustic * 0.62;

        float fn2 = vnoise(vWorldPos.xz * 1.95 - vec2(uTime * 0.30, uTime * 0.22));
        float lace = n2 * 0.52 + fn2 * 0.48;
        float shoreBand = smoothstep(0.0, 0.03, depth) * (1.0 - smoothstep(0.03, 0.20, depth));
        float shoreWave = sin(depth * 24.0 - uTime * 3.2 + lace * 5.2) * 0.5 + 0.5;
        float foamLine = smoothstep(0.50, 0.76, shoreBand * (0.45 + lace * 0.82) + shoreWave * shoreBand * 0.26);
        float fineRipple = smoothstep(0.84, 0.95, (n1 * 0.55 + fn2 * 0.45) * (0.5 + 0.5 * fn2));
        float totalFoam = clamp(foamLine * 0.70 + fineRipple * 0.08, 0.0, 0.74);

        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 N = normalize(vNormalW + vec3((n1 - 0.5) * 0.26, 0.0, (n2 - 0.5) * 0.26));
        vec3 H = normalize(uSunDir + V);
        float spec = pow(max(dot(N, H), 0.0), 175.0);
        float sparkleMask = smoothstep(0.70, 0.92, fn2);
        float glint = smoothstep(0.42, 0.78, spec) * sparkleMask;
        float fres = pow(1.0 - max(dot(N, V), 0.0), 3.8);

        vec3 col = mix(waterCol, uFoamColor, totalFoam);
        col += vec3(0.16, 0.38, 0.44) * fres * 0.25;
        col += vec3(0.95, 0.94, 0.86) * glint * 0.28;

        // Molten Volcanic Magma Morph for Dying Planet Namek!
        if (uCataclysm > 0.005) {
          vec2 mUv1 = vWorldPos.xz * 0.13 + vec2(uTime * 0.07, -uTime * 0.05);
          vec2 mUv2 = vWorldPos.xz * 0.29 - vec2(uTime * 0.11, uTime * 0.09);
          float m1 = vnoise(mUv1);
          float m2 = vnoise(mUv2);
          float crack = 1.0 - abs((m1 * 0.6 + m2 * 0.4) * 2.0 - 1.0);
          float veins = smoothstep(0.52, 0.88, crack);
          float hotCore = smoothstep(0.78, 0.96, crack);
          float shoreHeat = smoothstep(0.35, 0.02, depth);
          vec3 basaltCrust = vec3(0.11, 0.04, 0.04);
          vec3 crimsonMagma = vec3(0.86, 0.14, 0.03);
          vec3 moltenGold = vec3(1.18, 0.58, 0.08);
          vec3 magmaCol = mix(basaltCrust, crimsonMagma, clamp(veins * 0.92 + shoreHeat * 0.65, 0.0, 1.0));
          magmaCol = mix(magmaCol, moltenGold, clamp(hotCore * 0.88 + shoreHeat * veins * 0.45, 0.0, 1.0));
          col = mix(col, magmaCol, uCataclysm);
        }

        float shoreFade = smoothstep(-0.02, 0.08, depth);
        float alpha = clamp(mix(0.76, 0.95, depthT) + totalFoam * 0.14 + uCataclysm * 0.18, 0.0, 0.98) * shoreFade;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/** Paint a crisp 512x512 World Tournament Ring tiled stone deck + bold Ring-Out perimeter texture */
function createTournamentRingDeckTexture(size = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Warm sun-baked cream-ochre Tenkaichi flagstones
  ctx.fillStyle = '#e7dcc8';
  ctx.fillRect(0, 0, size, size);

  const cells = 12;
  const step = size / cells;
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      const shade = ((x * 7 + y * 13) % 5) * 4 - 8;
      const r = Math.max(0, Math.min(255, 228 + shade));
      const g = Math.max(0, Math.min(255, 214 + shade));
      const b = Math.max(0, Math.min(255, 190 + shade));
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x * step + 2, y * step + 2, step - 4, step - 4);
    }
  }

  // Flagstone mortar grid lines
  ctx.strokeStyle = 'rgba(110, 92, 70, 0.45)';
  ctx.lineWidth = 2.5;
  for (let i = 0; i <= cells; i++) {
    const p = i * step;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Subtle central martial arts compass ring emblem
  const cx = size * 0.5;
  const cy = size * 0.5;
  ctx.strokeStyle = 'rgba(180, 62, 34, 0.32)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.21, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(217, 152, 42, 0.36)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.175, 0, Math.PI * 2);
  ctx.stroke();

  // Bold high-contrast painted Ring-Out perimeter border (crimson + white + gold danger band!)
  const borderW = size * 0.042;
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = borderW;
  ctx.strokeRect(borderW * 0.55, borderW * 0.55, size - borderW * 1.1, size - borderW * 1.1);

  ctx.strokeStyle = '#fffbeb';
  ctx.lineWidth = 4.5;
  ctx.strokeRect(borderW * 1.18, borderW * 1.18, size - borderW * 2.36, size - borderW * 2.36);

  // Corner hazard chevrons (colorblind-safe visual edge cue!)
  ctx.fillStyle = '#f59e0b';
  const cornerLen = size * 0.085;
  const corners = [
    [0, 0, 1, 1],
    [size, 0, -1, 1],
    [0, size, 1, -1],
    [size, size, -1, -1],
  ];
  for (const [ox, oy, sx, sy] of corners) {
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(ox + sx * cornerLen, oy);
    ctx.lineTo(ox, oy + sy * cornerLen);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Paint a 512x512 pearlescent mirror-sheen Hyperbolic Time Chamber marble tile texture */
function createTimeChamberMarbleTexture(size = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0.0, '#f4f7fb');
  grad.addColorStop(0.5, '#eef3f9');
  grad.addColorStop(1.0, '#f8fafc');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle pearlescent veins
  ctx.strokeStyle = 'rgba(186, 206, 228, 0.24)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 18; i++) {
    ctx.beginPath();
    const y0 = (i / 18) * size;
    ctx.moveTo(0, y0);
    ctx.bezierCurveTo(size * 0.33, y0 + ((i % 3) - 1) * 28, size * 0.66, y0 - ((i % 2) * 24), size, y0 + 10);
    ctx.stroke();
  }

  // Crisp subtle temple marble grid seams
  const grid = 4;
  const step = size / grid;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= grid; i++) {
    const p = i * step;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(36, 36);
  tex.anisotropy = 8;
  return tex;
}

/** Paint a 256x256 crystalline orange-gold Dragon Ball texture with 1..7 crimson stars */
function createDragonBallTexture(starCount = 4, size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const g = ctx.createRadialGradient(size * 0.45, size * 0.38, size * 0.05, size * 0.5, size * 0.5, size * 0.62);
  g.addColorStop(0.0, '#fef08a');
  g.addColorStop(0.35, '#fb923c');
  g.addColorStop(0.78, '#ea580c');
  g.addColorStop(1.0, '#9a3412');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const drawStar = (cx, cy, r) => {
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI * 0.5 + (i * Math.PI) / 5;
      const rad = i % 2 === 0 ? r : r * 0.44;
      const x = cx + Math.cos(a) * rad;
      const y = cy + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  };

  const cx = size * 0.5;
  const cy = size * 0.5;
  if (starCount === 1) {
    drawStar(cx, cy, 24);
  } else {
    const ringCount = starCount === 7 ? 6 : starCount;
    const rad = starCount <= 3 ? 28 : 40;
    for (let i = 0; i < ringCount; i++) {
      const a = (i / ringCount) * Math.PI * 2 - Math.PI * 0.5;
      drawStar(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, 15);
    }
    if (starCount === 7) drawStar(cx, cy, 15);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Volumetric diagonal anime sun god-ray light shafts */
function createSunGodRays(zoneId) {
  const group = new THREE.Group();
  group.name = 'AAA_VolumetricSunGodRays';
  const colorHex =
    zoneId === 'namek' ? '#a7f3d0' :
    zoneId === 'dying_namek' ? '#fb923c' :
    zoneId === 'tournament' ? '#fff4d2' :
    zoneId === 'time_chamber' ? '#e2f1ff' :
    '#ffecd1';
  const rayMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uTime: { value: 0 },
      uIntensity: { value: zoneId === 'time_chamber' ? 0.055 : 0.085 },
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
      uniform float uIntensity;
      varying vec2 vUv;
      void main() {
        float horiz = sin(vUv.x * 3.14159265);
        horiz = pow(max(horiz, 0.0), 2.2);
        float vert = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
        float shimmer = 0.82 + 0.18 * sin(vUv.x * 12.0 + uTime * 0.7);
        float a = horiz * vert * shimmer * uIntensity;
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

/** Ambient canyon dust motes / Namek spores / volcanic embers / tournament petals */
function createAmbientDustMotes(zoneId) {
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
  const colHex =
    zoneId === 'namek' ? 0xbef264 :
    zoneId === 'dying_namek' ? 0xff6b2b :
    zoneId === 'tournament' ? 0xfff3c4 :
    zoneId === 'time_chamber' ? 0xdbeafe :
    0xfde68a;
  const mat = new THREE.PointsMaterial({
    color: colHex,
    map: softDustTex,
    size: zoneId === 'dying_namek' ? 0.30 : 0.18,
    transparent: true,
    opacity: zoneId === 'dying_namek' ? 0.48 : 0.26,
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

/**
 * Pooled 3D Dying Namek Hazard Columns (Lava Geysers & Sky Lightning Strikes + Colorblind-Safe Ground Telegraphs)
 */
function createVolcanicHazardPool(scene, count = 12) {
  const slots = [];
  const warnGeo = new THREE.PlaneGeometry(2.0, 2.0);
  warnGeo.rotateX(-Math.PI * 0.5);
  const geyserGeo = new THREE.CylinderGeometry(0.45, 1.0, 1.0, 18, 12, true);
  geyserGeo.translate(0, 0.5, 0);
  const boltGeo = new THREE.CylinderGeometry(0.24, 0.46, 1.0, 12, 16, true);
  boltGeo.translate(0, 0.5, 0);

  for (let i = 0; i < count; i++) {
    const root = new THREE.Group();
    root.name = `DBZ_VolcanicHazard_${i}`;

    const warnMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      uniforms: {
        uTime: { value: 0 },
        uKind: { value: 0 }, // 0 = octagon lava geyser, 1 = triangle lightning
        uProgress: { value: 0 },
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
        uniform float uKind;
        uniform float uProgress;
        varying vec2 vUv;

        float sdOctagon(vec2 p, float r) {
          vec2 q = abs(p);
          return max(max(q.x, q.y), (q.x + q.y) * 0.70710678) - r;
        }
        float sdTri(vec2 p, float r) {
          const float k = 1.7320508;
          p.x = abs(p.x) - r;
          p.y = p.y + r / k;
          if (p.x + k * p.y > 0.0) p = vec2(p.x - k * p.y, -k * p.x - p.y) * 0.5;
          p.x -= clamp(p.x, -2.0 * r, 0.0);
          return -length(p) * sign(p.y);
        }

        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float d = uKind < 0.5 ? sdOctagon(p, 0.86) : sdTri(p * 1.08, 0.78);
          if (d > 0.06) discard;
          float border = smoothstep(0.05, 0.0, abs(d));
          float innerFill = smoothstep(0.02, -0.05, d);
          // Colorblind-safe hatch/chevron pattern inside warning ring!
          float stripe = uKind < 0.5
            ? smoothstep(0.35, 0.65, sin(length(p) * 24.0 - uTime * 10.0) * 0.5 + 0.5)
            : smoothstep(0.4, 0.7, sin((abs(p.x) + p.y) * 22.0 - uTime * 12.0) * 0.5 + 0.5);
          float pulse = 0.65 + 0.35 * sin(uTime * 16.0);
          vec3 col = uKind < 0.5
            ? mix(vec3(1.0, 0.36, 0.06), vec3(1.0, 0.94, 0.60), border)
            : mix(vec3(0.28, 0.82, 1.0), vec3(1.0, 0.97, 0.72), border);
          float a = clamp((border * 0.95 + innerFill * (0.18 + stripe * 0.30 + uProgress * 0.25)) * pulse, 0.0, 0.92);
          gl_FragColor = vec4(col, a);
        }
      `,
    });
    const warnMesh = new THREE.Mesh(warnGeo, warnMat);
    warnMesh.position.y = 0.14;

    const geyserMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0.9 },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec3 p = position;
          float bulge = sin(uv.y * 14.0 - uTime * 18.0 + uv.x * 6.283) * 0.14;
          p.x += normal.x * bulge;
          p.z += normal.z * bulge;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float bands = 0.5 + 0.5 * sin(vUv.y * 22.0 - uTime * 26.0 + sin(vUv.x * 18.85) * 1.4);
          float fadeTop = smoothstep(1.0, 0.68, vUv.y);
          float fadeBot = smoothstep(0.0, 0.08, vUv.y);
          vec3 col = mix(vec3(0.96, 0.20, 0.04), vec3(1.0, 0.88, 0.34), smoothstep(0.35, 0.85, bands));
          float a = fadeTop * fadeBot * (0.45 + bands * 0.50) * uOpacity;
          if (a <= 0.01) discard;
          gl_FragColor = vec4(col, clamp(a, 0.0, 0.88));
        }
      `,
    });
    const geyserMesh = new THREE.Mesh(geyserGeo, geyserMat);
    geyserMesh.visible = false;

    const boltMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0.95 },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec3 p = position;
          float jagX = sin(uv.y * 28.0 + floor(uTime * 22.0) * 3.7) * 0.62;
          float jagZ = cos(uv.y * 23.0 - floor(uTime * 22.0) * 5.1) * 0.62;
          p.x += jagX * sin(uv.y * 3.14159);
          p.z += jagZ * sin(uv.y * 3.14159);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float flicker = 0.68 + 0.32 * sin(uTime * 54.0 + vUv.y * 12.0);
          vec3 col = mix(vec3(0.35, 0.86, 1.0), vec3(1.0, 0.98, 0.88), smoothstep(0.2, 0.8, flicker));
          gl_FragColor = vec4(col, clamp(flicker * uOpacity, 0.0, 0.92));
        }
      `,
    });
    const boltMesh = new THREE.Mesh(boltGeo, boltMat);
    boltMesh.visible = false;

    root.add(warnMesh, geyserMesh, boltMesh);
    tagVfxTree(root);
    root.visible = false;
    scene.add(root);
    slots.push({ root, warnMesh, warnMat, geyserMesh, geyserMat, boltMesh, boltMat });
  }

  return {
    slots,
    clear() {
      for (const s of slots) s.root.visible = false;
    },
    sync(hazards, elapsed, zoneId) {
      const list = Array.isArray(hazards) ? hazards : [];
      const n = Math.min(list.length, slots.length);
      for (let i = 0; i < n; i++) {
        const h = list[i];
        const s = slots[i];
        if (!h || !h.pos) {
          s.root.visible = false;
          continue;
        }
        const isLightning = h.kind === 'lightning' || h.kind === 'lightning_strike';
        const rad = Math.max(1.8, h.radius || 3.4);
        const gy = Math.max(sampleTerrainHeight(zoneId || 'dying_namek', h.pos.x, h.pos.z), getWaterLevel(zoneId || 'dying_namek'));
        s.root.visible = true;
        s.root.position.set(h.pos.x, gy, h.pos.z);

        const warning = (h.warnTicks || 0) > 0;
        const active = !warning && (h.activeTicks || 0) > 0;
        s.warnMesh.visible = warning || active;
        s.warnMesh.scale.set(rad, 1.0, rad);
        s.warnMat.uniforms.uTime.value = elapsed;
        s.warnMat.uniforms.uKind.value = isLightning ? 1.0 : 0.0;
        s.warnMat.uniforms.uProgress.value = warning ? Math.max(0, Math.min(1, 1.0 - (h.warnTicks / 45.0))) : 1.0;

        s.geyserMesh.visible = active && !isLightning;
        s.boltMesh.visible = active && isLightning;
        if (s.geyserMesh.visible) {
          s.geyserMesh.scale.set(rad * 0.72, 26.0, rad * 0.72);
          s.geyserMat.uniforms.uTime.value = elapsed;
          s.geyserMat.uniforms.uOpacity.value = Math.min(0.92, (h.activeTicks || 10) / 14.0);
        }
        if (s.boltMesh.visible) {
          s.boltMesh.scale.set(rad * 0.45, 78.0, rad * 0.45);
          s.boltMat.uniforms.uTime.value = elapsed;
          s.boltMat.uniforms.uOpacity.value = Math.min(0.95, (h.activeTicks || 8) / 10.0);
        }
      }
      for (let i = n; i < slots.length; i++) {
        slots[i].root.visible = false;
      }
    },
  };
}

/** Build the Shenron Ceremonial Altar Showcase (7 glowing Dragon Balls + dark-storm golden energy pillar!) */
function createShenronShowcaseRig(scene, softTex) {
  const group = new THREE.Group();
  group.name = 'DBZ_ShenronAltarShowcase';
  group.visible = false;

  const altarMount = new THREE.Group();
  altarMount.name = 'ShenronAltarPropMount';
  group.add(altarMount);

  // 7 Glowing Dragon Balls arranged in classic sacred 6+1 circle
  const ballsGroup = new THREE.Group();
  ballsGroup.name = 'ShenronSevenDragonBalls';
  const ballGeo = new THREE.SphereGeometry(0.24, 18, 14);
  const haloGeo = new THREE.PlaneGeometry(0.95, 0.95);
  const dragonBalls = [];
  for (let i = 0; i < 7; i++) {
    const tex = createDragonBallTexture(i + 1, 256);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissive: new THREE.Color('#f59e0b'),
      emissiveIntensity: 0.55,
      roughness: 0.16,
      metalness: 0.08,
    });
    const ball = new THREE.Mesh(ballGeo, mat);
    ball.name = `DragonBall_${i + 1}Star`;
    ball.userData.isVFX = true;

    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      map: softTex,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const halo = new THREE.Mesh(haloGeo, haloMat);
    halo.userData.isVFX = true;

    const holder = new THREE.Group();
    const ang = (i / 6) * Math.PI * 2;
    const rad = i === 6 ? 0.0 : 1.05;
    holder.position.set(Math.cos(ang) * rad, 1.08 + (i === 6 ? 0.18 : 0.0), Math.sin(ang) * rad);
    holder.add(ball, halo);
    ballsGroup.add(holder);
    dragonBalls.push({ holder, ball, halo, haloMat, baseY: holder.position.y, phase: i * 0.9 });
  }
  group.add(ballsGroup);

  // Towering Golden Shenron Energy Pillar piercing into the dark-storm sky!
  const pillarGeo = new THREE.CylinderGeometry(0.75, 1.35, 68.0, 28, 18, true);
  pillarGeo.translate(0, 34.0, 0);
  const pillarMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uFlash: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vUv = uv;
        vec3 p = position;
        float twist = sin(uv.y * 12.0 - uTime * 5.2 + uv.x * 6.283) * 0.18;
        p.x += normal.x * twist;
        p.z += normal.z * twist;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uFlash;
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        float ndv = abs(dot(normalize(vN), normalize(vV)));
        float spiral = 0.5 + 0.5 * sin(vUv.x * 18.85 + vUv.y * 28.0 - uTime * 7.5);
        float core = pow(ndv, 1.6);
        float fade = smoothstep(0.0, 0.04, vUv.y) * smoothstep(1.0, 0.55, vUv.y);
        vec3 gold = mix(vec3(0.95, 0.58, 0.06), vec3(1.0, 0.95, 0.55), clamp(core * 0.72 + spiral * 0.35 + uFlash * 0.5, 0.0, 1.0));
        float a = fade * (0.28 + core * 0.45 + spiral * 0.24 + uFlash * 0.25);
        gl_FragColor = vec4(gold, clamp(a, 0.0, 0.85));
      }
    `,
  });
  const pillarMesh = new THREE.Mesh(pillarGeo, pillarMat);
  pillarMesh.position.y = 0.5;
  tagVfxTree(pillarMesh);
  group.add(pillarMesh);

  // Swirling Dark-Storm Halo Disc overhead
  const stormGeo = new THREE.RingGeometry(2.2, 26.0, 48);
  stormGeo.rotateX(Math.PI * 0.5);
  const stormMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 } },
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
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        float ang = atan(p.y, p.x);
        float swirl = 0.5 + 0.5 * sin(ang * 5.0 + r * 9.0 - uTime * 2.4);
        float ring = smoothstep(0.10, 0.34, r) * smoothstep(1.0, 0.55, r);
        vec3 col = mix(vec3(0.04, 0.06, 0.09), vec3(0.32, 0.26, 0.06), swirl * 0.38);
        gl_FragColor = vec4(col, ring * (0.48 + swirl * 0.26));
      }
    `,
  });
  const stormDisc = new THREE.Mesh(stormGeo, stormMat);
  stormDisc.position.y = 18.0;
  tagVfxTree(stormDisc);
  group.add(stormDisc);

  const altarLight = new THREE.PointLight(0xfbbf24, 3.6, 28, 1.4);
  altarLight.position.set(0, 3.4, 0);
  group.add(altarLight);

  scene.add(group);
  return {
    group,
    altarMount,
    dragonBalls,
    pillarMat,
    stormMat,
    altarLight,
    altarLoaded: false,
    flash: 0,
  };
}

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
    this.waterSim = new ReactiveWaterAndFieldSim({ gridSize: 48, worldSpan: 440, waveHeight: 0.24, waveSpeed: 1.9 });
    this.waterMesh = null;
    this.waterMat = null;
    this.waterBaseY = -1.6;
    this.waterEnabled = true;
    this.vistasEnabled = true;

    this.propTemplates = {};
    this._propPromises = new Map();
    this._warmScheduled = false;
    this._stageLandmarkMount = null;

    this.formationMeshes = new Map();
    this.damageShakes = new Map();
    this.clutterMeshes = [];
    this.debrisPool = [];
    this.softTex = createSoftGlowTexture(128);
    this.craterTex = createScorchedCraterTexture(256);
    this.tournamentDeckTex = createTournamentRingDeckTexture(512);
    this.timeChamberMarbleTex = createTimeChamberMarbleTexture(512);
    this.craterPool = [];
    this.craterCursor = 0;
    this._elapsed = 0;

    // Namek Cataclysm & Dying Namek dynamic morph state
    this.cataclysmActive = false;
    this.cataclysmMix = 0.0;
    this._cataclysmFlash = 0.0;
    this._nextLightningAt = 2.5;
    this._cataclysmLight = new THREE.DirectionalLight(0xffb4a2, 0.0);
    this._cataclysmLight.position.set(45, 95, -35);
    scene.add(this._cataclysmLight);

    // Pooled 3D Volcanic Lava Geysers & Lightning Columns
    this.hazardPool = createVolcanicHazardPool(scene, 12);

    // Shenron Altar Live-3D Showcase Rig
    this.shenronShowcase = createShenronShowcaseRig(scene, this.softTex);
    this.shenronShowcaseEnabled = false;
    this._savedFogState = null;

    // Accessibility Fog Relief Comfort Toggle
    this.fogRelief = false;
    this._baseFogDensity = 0.0018;
    this._fogReliefLight = new THREE.HemisphereLight(0xf1f5f9, 0x94a3b8, 0.0);
    scene.add(this._fogReliefLight);
  }

  async _loadSingleProp(key) {
    if (this.propTemplates[key]) return this.propTemplates[key];
    const url = PROP_URLS[key];
    if (!url || !this.gltfLoader) return null;
    if (this._propPromises.has(key)) return this._propPromises.get(key);

    const p = (async () => {
      try {
        const gltf = await this.gltfLoader.loadAsync(url);
        gltf.scene.traverse((o) => {
          if (o.isMesh) {
            o.castShadow = true;
            o.receiveShadow = true;
          }
        });
        this.propTemplates[key] = gltf.scene;
        return gltf.scene;
      } catch (_) {
        return null;
      } finally {
        this._propPromises.delete(key);
      }
    })();

    this._propPromises.set(key, p);
    return p;
  }

  async _loadPropKeys(keys = []) {
    const unique = Array.from(new Set(keys));
    await Promise.all(unique.map((k) => this._loadSingleProp(k)));
    return this.propTemplates;
  }

  /**
   * Lazy-loads ONLY the props needed for `zoneId` first (< 4 MB cold boot!).
   * Backward-compatible: calling `preloadProps()` with no args loads `wasteland`
   * immediately and schedules `warmAllProps()` asynchronously in idle background.
   */
  async preloadProps(zoneId = null) {
    if (zoneId) {
      const keys = ZONE_PROP_KEYS[zoneId] || ZONE_PROP_KEYS.wasteland;
      await this._loadPropKeys(keys);
      return this.propTemplates;
    }

    await this._loadPropKeys(ZONE_PROP_KEYS.wasteland);
    if (!this._warmScheduled) {
      this._warmScheduled = true;
      const scheduleIdle = (fn) => {
        if (typeof requestIdleCallback === 'function') {
          requestIdleCallback(() => fn(), { timeout: 1200 });
        } else {
          setTimeout(fn, 450);
        }
      };
      scheduleIdle(() => {
        this.warmAllProps().catch(() => {});
      });
    }
    return this.propTemplates;
  }

  /** Idle background cache warmer for all 5 arenas + Shenron altar */
  async warmAllProps() {
    return this._loadPropKeys(Object.keys(PROP_URLS));
  }

  async ensureZoneProps(zoneId) {
    const keys = ZONE_PROP_KEYS[zoneId] || ZONE_PROP_KEYS.wasteland;
    return this._loadPropKeys(keys);
  }

  setFogRelief(enabled) {
    this.fogRelief = Boolean(enabled);
    this._applyZoneAtmosphere();
  }

  isCataclysmActive() {
    return this.cataclysmActive;
  }

  /**
   * Seamless mid-fight Planet Namek -> Dying Volcanic Namek cataclysm morph!
   */
  triggerNamekCataclysm() {
    if (this.cataclysmActive) return;
    this.cataclysmActive = true;
    this._cataclysmFlash = 1.0;
    this._nextLightningAt = this._elapsed + 1.4;
    if (this.dustMotes?.material) {
      this.dustMotes.material.color.setHex(0xff6b2b);
      this.dustMotes.material.size = 0.30;
      this.dustMotes.material.opacity = 0.48;
    }
    this._applyZoneAtmosphere();
  }

  /**
   * Stages the ceremonial Shenron Altar (`prop_shenron_altar.glb`), 7 glowing Dragon Balls,
   * and dark-storm golden energy pillar in the Live-3D right-side showcase spot!
   */
  setShenronAltarShowcase(enabled) {
    const next = Boolean(enabled);
    if (this.shenronShowcaseEnabled === next) return;
    this.shenronShowcaseEnabled = next;
    this.shenronShowcase.group.visible = next;

    if (next) {
      // Stage cleanly on the sunlit overlook visible in the right 65% of the Left-Blade Hub
      const sx = -15.6;
      const sz = 13.8;
      const gy = Math.max(sampleTerrainHeight(this.activeZoneId, sx, sz), this.waterBaseY);
      this.shenronShowcase.group.position.set(sx, gy, sz);
      this.shenronShowcase.flash = 0.85;

      if (!this.shenronShowcase.altarLoaded) {
        this._loadSingleProp('shenron_altar').then((tmpl) => {
          if (tmpl && !this.shenronShowcase.altarLoaded) {
            const inst = tmpl.clone(true);
            inst.name = 'Prop_ShenronAltar';
            this.shenronShowcase.altarMount.add(inst);
            this.shenronShowcase.altarLoaded = true;
          }
        });
      }

      if (this.scene.fog && !this._savedFogState) {
        this._savedFogState = {
          color: this.scene.fog.color.clone(),
          density: this.scene.fog.density,
        };
      }
      this._applyZoneAtmosphere();
    } else {
      if (this.scene.fog && this._savedFogState) {
        this.scene.fog.color.copy(this._savedFogState.color);
        this.scene.fog.density = this._savedFogState.density;
        this._savedFogState = null;
      }
      this._applyZoneAtmosphere();
    }
  }

  triggerShenronSummonFlash() {
    this.shenronShowcase.flash = 1.4;
  }

  _applyZoneAtmosphere() {
    const fogMult = this.fogRelief ? 0.45 : 1.0;
    this._fogReliefLight.intensity = this.fogRelief ? 0.48 : 0.0;

    if (!this.scene.fog) return;

    if (this.shenronShowcaseEnabled) {
      this.scene.fog.color.set('#0e1726');
      this.scene.fog.density = 0.0046 * fogMult;
      return;
    }

    if (this.activeZoneId === 'dying_namek' || this.cataclysmActive) {
      const m = this.activeZoneId === 'dying_namek' ? 1.0 : this.cataclysmMix;
      const namekFog = new THREE.Color('#66c2b0');
      const volcFog = new THREE.Color('#5c1916');
      this.scene.fog.color.copy(namekFog).lerp(volcFog, m);
      this.scene.fog.density = (0.0018 + m * 0.0024) * fogMult;
    } else if (this.activeZoneId === 'time_chamber') {
      this.scene.fog.color.set('#f1f5f9');
      this.scene.fog.density = 0.0012 * fogMult;
    } else if (this.activeZoneId === 'tournament') {
      this.scene.fog.color.set('#bae6fd');
      this.scene.fog.density = 0.0011 * fogMult;
    } else if (this.activeZoneId === 'namek') {
      this.scene.fog.color.set('#66c2b0');
      this.scene.fog.density = 0.0018 * fogMult;
    } else {
      this.scene.fog.color.set('#d2b494');
      this.scene.fog.density = 0.0016 * fogMult;
    }
  }

  _mountStageLandmark(propKey, position, scale = 1.0, yaw = 0) {
    const mount = (tmpl) => {
      if (!tmpl || !this._stageLandmarkMount) return;
      const inst = tmpl.clone(true);
      inst.name = `StageLandmark_${propKey}`;
      inst.position.set(position.x, position.y, position.z);
      inst.rotation.y = yaw;
      inst.scale.setScalar(scale);
      this._stageLandmarkMount.add(inst);
    };

    const cached = this.propTemplates[propKey];
    if (cached) {
      mount(cached);
    } else {
      const targetZone = this.activeZoneId;
      this._loadSingleProp(propKey).then((tmpl) => {
        if (tmpl && this.activeZoneId === targetZone) {
          mount(tmpl);
        }
      });
    }
  }

  buildZone(zoneId = 'wasteland', destructionSys = null) {
    this.activeZoneId = zoneId;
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
    this.debrisPool = [];
    this.craterPool = [];
    this.craterCursor = 0;
    this.hazardPool.clear();

    this.cataclysmActive = zoneId === 'dying_namek';
    this.cataclysmMix = zoneId === 'dying_namek' ? 1.0 : 0.0;
    this._cataclysmFlash = 0.0;

    const isNamekFamily = zoneId === 'namek' || zoneId === 'dying_namek';
    const isDyingNamek = zoneId === 'dying_namek';
    const isTournament = zoneId === 'tournament';
    const isTimeChamber = zoneId === 'time_chamber';

    const waterY = getWaterLevel(zoneId);
    this.waterBaseY = waterY;

    this._stageLandmarkMount = new THREE.Group();
    this._stageLandmarkMount.name = `StageLandmarks_${zoneId}`;
    this.zoneGroup.add(this._stageLandmarkMount);

    // 1. Arena Terrain / Marble Floor Plane (100% textured PBR, ZERO untextured primitives!)
    if (isTimeChamber) {
      // Hyperbolic Time Chamber: expansive pearlescent mirror-sheen marble plane + Kami Temple landmark!
      const floorGeo = new THREE.PlaneGeometry(520, 520, 4, 4);
      floorGeo.rotateX(-Math.PI / 2);
      const texLoader = new THREE.TextureLoader();
      const maxAniso = this.renderer ? this.renderer.capabilities.getMaxAnisotropy() : 4;
      const marbleMat = new THREE.MeshStandardMaterial({
        map: this.timeChamberMarbleTex,
        color: new THREE.Color('#f8fafc'),
        roughness: 0.14,
        metalness: 0.12,
        envMapIntensity: 1.15,
      });
      // Seamlessly upgrade to authored chamber_marble PBR maps if present on disk
      texLoader.load(
        './assets/textures/chamber_marble_albedo.png',
        (t) => {
          t.colorSpace = THREE.SRGBColorSpace;
          t.wrapS = THREE.RepeatWrapping;
          t.wrapT = THREE.RepeatWrapping;
          t.repeat.set(42, 42);
          t.anisotropy = maxAniso;
          marbleMat.map = t;
          marbleMat.needsUpdate = true;
        },
        undefined,
        () => {}
      );
      texLoader.load(
        './assets/textures/chamber_marble_normal.png',
        (t) => {
          t.wrapS = THREE.RepeatWrapping;
          t.wrapT = THREE.RepeatWrapping;
          t.repeat.set(42, 42);
          t.anisotropy = maxAniso;
          marbleMat.normalMap = t;
          marbleMat.normalScale = new THREE.Vector2(0.45, 0.45);
          marbleMat.needsUpdate = true;
        },
        undefined,
        () => {}
      );
      const floorMesh = new THREE.Mesh(floorGeo, marbleMat);
      floorMesh.name = 'Terrain_time_chamber';
      floorMesh.receiveShadow = true;
      this.zoneGroup.add(floorMesh);

      this._mountStageLandmark('time_chamber_temple', { x: 0, y: 0, z: -46 }, 1.0, 0);
      this.waterMesh = null;
      this.waterMat = null;
    } else {
      const terGroup = new THREE.Group();
      const terrainOpts = isDyingNamek
        ? {
            flatTexturePrefix: './assets/textures/volcanic_basalt',
            cliffTexturePrefix: './assets/textures/namek_teal_crag',
            peakLevel: 18.0,
            shoreColor: '#7c2d12',
            flatColor: '#3f2018',
            cliffColor: '#271310',
            peakColor: '#9a3412',
          }
        : isNamekFamily
          ? {
              flatTexturePrefix: './assets/textures/namek_emerald_grass',
              cliffTexturePrefix: './assets/textures/namek_teal_crag',
              peakLevel: 18.0,
              shoreColor: '#3ec786',
              flatColor: '#48cc82',
              cliffColor: '#2b8f8c',
              peakColor: '#7ee4b6',
            }
          : isTournament
            ? {
                flatTexturePrefix: './assets/textures/tournament_tile',
                cliffTexturePrefix: './assets/textures/wasteland_mesa_cliff',
                peakLevel: 16.0,
                shoreColor: '#4d9b4f',
                flatColor: '#58aa56',
                cliffColor: '#c9b89e',
                peakColor: '#e2d4bc',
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
        ...terrainOpts,
      });
      terrain.name = `Terrain_${zoneId}`;
      const tileRep = isTournament ? 38 : 46;
      if (terrain.material?.map) terrain.material.map.repeat.set(tileRep, tileRep);
      if (terrain.material?.normalMap) terrain.material.normalMap.repeat.set(tileRep, tileRep);
      if (terrain.material?.normalScale) terrain.material.normalScale.set(isTournament ? 1.8 : 3.45, isTournament ? 1.8 : 3.45);
      this.zoneGroup.add(terGroup);

      if (isTournament) {
        // World Tournament Ring: Elevated 36m x 36m painted tiled deck + clear Ring-Out perimeter + sculpted prop_tournament_ring.glb!
        const ringDeckGeo = new THREE.PlaneGeometry(36.4, 36.4, 2, 2);
        ringDeckGeo.rotateX(-Math.PI / 2);
        const ringDeckMat = new THREE.MeshStandardMaterial({
          map: this.tournamentDeckTex,
          roughness: 0.72,
          metalness: 0.04,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        });
        const ringDeck = new THREE.Mesh(ringDeckGeo, ringDeckMat);
        ringDeck.name = 'TournamentRingDeck_36m';
        ringDeck.position.set(0, 2.43, 0);
        ringDeck.receiveShadow = true;
        this.zoneGroup.add(ringDeck);

        this._mountStageLandmark('tournament_ring', { x: 0, y: 0, z: 0 }, 1.0, 0);
        this.waterMesh = null;
        this.waterMat = null;
      } else {
        // 2. Stylized Anime GLSL Canyon River / Planet Namek Sea / Molten Magma Sea
        const waterSpan = 460;
        const waterGeo = new THREE.PlaneGeometry(waterSpan, waterSpan, 84, 84);
        waterGeo.rotateX(-Math.PI / 2);
        const depthTex = createSmoothWaterDepthTexture(zoneId, waterY, waterSpan, 512);
        this.waterMat = createAnimeWaterMaterial(isNamekFamily, depthTex, waterSpan, isDyingNamek ? 1.0 : 0.0);
        this.waterMesh = new THREE.Mesh(waterGeo, this.waterMat);
        this.waterMesh.name = `ReactiveWater_${zoneId}`;
        this.waterMesh.position.y = waterY;
        this.waterMesh.userData.isVistaLayer = true;
        this.waterMesh.userData.isVFX = true;
        this.waterMesh.visible = this.waterEnabled;
        this.zoneGroup.add(this.waterMesh);
      }
    }

    // 3. Seamless 360-Degree Normal-Lit Painted Vista Horizon Backdrop
    const vistaMap = {
      wasteland: {
        sky: './assets/vistas/sky_wasteland.png',
        horizon: './assets/vistas/wasteland_horizon',
        fog: '#d2b494',
        tint: null,
      },
      namek: {
        sky: './assets/vistas/sky_namek.png',
        horizon: './assets/vistas/namek_horizon',
        fog: '#66c2b0',
        tint: '#5fc4b2',
      },
      dying_namek: {
        sky: './assets/vistas/sky_dying_namek.png',
        horizon: './assets/vistas/dying_namek_horizon',
        fog: '#5c1916',
        tint: '#b8422c',
      },
      tournament: {
        sky: './assets/vistas/sky_tournament.png',
        horizon: './assets/vistas/tournament_horizon',
        fog: '#bae6fd',
        tint: '#f5efe6',
      },
      time_chamber: {
        sky: './assets/vistas/sky_time_chamber.png',
        horizon: './assets/vistas/time_chamber_horizon',
        fog: '#f1f5f9',
        tint: '#f8fafc',
      },
    };
    const vCfg = vistaMap[zoneId] || vistaMap.wasteland;
    const isWasteland = zoneId === 'wasteland';
    this.vistaBackdrop = createCurved25DVistaBackdrop(this.scene, this.renderer, {
      skyDomeUrl: vCfg.sky,
      fogColor: vCfg.fog,
      layers: [
        {
          id: `${zoneId}_horizon_full_360`,
          albedoUrl: `${vCfg.horizon}_albedo.png`,
          normalUrl: `${vCfg.horizon}_normal.png`,
          radius: 178,
          height: isWasteland ? 126 : 112,
          arcRad: Math.PI * 2.02,
          y: isWasteland ? 34 : 28,
          parallax: 0.05,
          verticalFollow: 0.05,
          aerialMix: 0.0,
        },
        {
          id: `${zoneId}_horizon_mid_ring`,
          albedoUrl: `${vCfg.horizon}_albedo.png`,
          normalUrl: `${vCfg.horizon}_normal.png`,
          radius: 148,
          height: isWasteland ? 104 : 92,
          arcRad: Math.PI * 2.02,
          y: isWasteland ? 25 : 20,
          parallax: 0.10,
          verticalFollow: 0.04,
          aerialMix: 0.0,
        },
      ],
    });
    this.vistaBackdrop.group.visible = this.vistasEnabled;
    this.vistaBackdrop.group.traverse((obj) => {
      if (obj.name === 'AAA_PaintedSkyDome') {
        obj.scale.setScalar(2.6);
        if (obj.material?.map) {
          obj.material.map.minFilter = THREE.LinearFilter;
        }
      } else if (obj.isMesh && obj.material) {
        obj.material.alphaTest = 0.52;
        obj.material.transparent = false;
        obj.material.fog = false;
        if (vCfg.tint && obj.material.color) {
          obj.material.color.set(vCfg.tint);
        }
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

    // 4. Volumetric Sun God-Ray Shafts & Ambient Particles
    this.godRays = createSunGodRays(zoneId);
    this.godRays.group.visible = this.vistasEnabled;
    this.zoneGroup.add(this.godRays.group);
    this.dustMotes = createAmbientDustMotes(zoneId);
    this.zoneGroup.add(this.dustMotes);

    // 5. Place Destructible Landmarks (with async lazy-load fallback if zone props are still streaming!)
    this._placeDestructibleFormations(zoneId, destructionSys, waterY);
    const missingKeys = (ZONE_PROP_KEYS[zoneId] || []).filter((k) => !this.propTemplates[k]);
    if (missingKeys.length > 0) {
      const targetZone = zoneId;
      this._loadPropKeys(missingKeys).then(() => {
        if (this.activeZoneId === targetZone && destructionSys) {
          this._placeDestructibleFormations(targetZone, destructionSys, waterY);
        }
      });
    }

    // 6. Pre-allocate 24-slot zero-GC Scorched Anime Impact Crater Decal Pool
    const craterGeo = new THREE.PlaneGeometry(1.0, 1.0);
    craterGeo.rotateX(-Math.PI * 0.5);
    for (let i = 0; i < 24; i++) {
      const cMat = new THREE.MeshBasicMaterial({
        map: this.craterTex,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const cMesh = new THREE.Mesh(craterGeo, cMat);
      cMesh.visible = false;
      cMesh.userData.isVFX = true;
      this.zoneGroup.add(cMesh);
      this.craterPool.push(cMesh);
    }

    this._applyZoneAtmosphere();
  }

  _placeDestructibleFormations(zoneId, destructionSys, waterY) {
    if (!destructionSys || !Array.isArray(destructionSys.formations)) return;
    const isNamek = zoneId === 'namek';
    const isDyingNamek = zoneId === 'dying_namek';
    const tintHex = isDyingNamek ? '#6b2c20' : isNamek ? '#4ebda8' : null;
    const rockMatCache = new Map();
    const getTintedMat = (srcMat) => {
      if (!srcMat || !tintHex) return srcMat;
      if (rockMatCache.has(srcMat.uuid)) return rockMatCache.get(srcMat.uuid);
      const cloned = srcMat.clone();
      if (cloned.color) cloned.color.set(tintHex);
      rockMatCache.set(srcMat.uuid, cloned);
      return cloned;
    };

    for (const form of destructionSys.formations) {
      if (this.formationMeshes.has(form.id)) continue;
      let tmpl;
      if (form.kind === 'sandstone_outcrop') {
        tmpl = this.propTemplates.wasteland_outcrop || this.propTemplates.shatter_chunk || this.propTemplates.mesa_pillar;
      } else {
        tmpl = this.propTemplates[form.kind] || this.propTemplates.mesa_pillar || this.propTemplates.shatter_chunk;
      }
      if (!tmpl) continue;
      const inst = tmpl.clone(true);
      if (tintHex && form.kind !== 'namek_ajisa_tree') {
        inst.traverse((o) => {
          if (o.isMesh && o.material) {
            o.material = Array.isArray(o.material)
              ? o.material.map(getTintedMat)
              : getTintedMat(o.material);
          }
        });
      }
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
  }

  spawnImpactCrater(pos, radius = 3.2) {
    if (!this.craterPool.length) return;
    const gy = sampleTerrainHeight(this.activeZoneId, pos.x, pos.z);
    if (this.waterMesh && gy < this.waterBaseY - 0.15) return;
    const mesh = this.craterPool[this.craterCursor];
    this.craterCursor = (this.craterCursor + 1) % this.craterPool.length;
    mesh.position.set(pos.x, gy + 0.08, pos.z);
    const sz = Math.max(2.4, Math.min(14.0, radius * 2.1));
    mesh.scale.set(sz, 1, sz);
    mesh.rotation.y = (this.craterCursor * 1.37) % (Math.PI * 2);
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
    this.damageShakes.clear();
    this.hazardPool.clear();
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
      if (this.activeZoneId === 'namek' || this.activeZoneId === 'dying_namek') {
        const tint = this.activeZoneId === 'dying_namek' ? '#6b2c20' : '#4ebda8';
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
    for (const [, mesh] of this.formationMeshes.entries()) {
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

  syncHazards(hazards) {
    this.hazardPool.sync(hazards, this._elapsed, this.activeZoneId);
  }

  update(dt, camera, destructionSys, sim = null) {
    this._elapsed += dt;
    if (this.vistaBackdrop && this.vistasEnabled) {
      this.vistaBackdrop.updateParallax(camera);
    }
    if (this.godRays?.mat) {
      this.godRays.mat.uniforms.uTime.value = this._elapsed;
    }
    if (this.dustMotes) {
      this.dustMotes.rotation.y = this._elapsed * (this.cataclysmActive ? 0.045 : 0.015);
    }

    // Smooth mid-fight Planet Namek -> Dying Volcanic Namek cataclysm morph
    if (sim?.cataclysmActive && !this.cataclysmActive) {
      this.triggerNamekCataclysm();
    }
    if (this.cataclysmActive) {
      if (this.cataclysmMix < 1.0) {
        this.cataclysmMix = Math.min(1.0, this.cataclysmMix + dt * 0.48);
        this._applyZoneAtmosphere();
      }
      if (this.waterMat?.uniforms?.uCataclysm) {
        this.waterMat.uniforms.uCataclysm.value = this.cataclysmMix;
      }
      if (this.godRays?.mat) {
        this.godRays.mat.uniforms.uColor.value.set('#fb923c');
      }
      if (this.vistaBackdrop?.group) {
        const m = this.cataclysmMix;
        this.vistaBackdrop.group.traverse((o) => {
          if (o.isMesh && o.material?.color) {
            if (o.name === 'AAA_PaintedSkyDome') {
              o.material.color.setRGB(1.0, 1.0 - 0.54 * m, 1.0 - 0.62 * m);
            } else {
              o.material.color.setRGB(0.37 + 0.42 * m, 0.77 - 0.50 * m, 0.70 - 0.52 * m);
            }
          }
        });
      }
      // Periodic volcanic sky lightning flashes (respecting gentle non-strobe cadence >= 2.2s)
      if (this._elapsed >= this._nextLightningAt) {
        this._cataclysmFlash = 0.85;
        this._nextLightningAt = this._elapsed + 2.4 + Math.random() * 3.8;
      }
      this._cataclysmFlash = Math.max(0.0, this._cataclysmFlash - dt * 4.5);
      this._cataclysmLight.intensity = this._cataclysmFlash * 2.2;
    } else {
      this._cataclysmLight.intensity = 0.0;
    }

    // Sync Dying Namek pooled lava geyser & lightning hazard columns when sim is provided
    if (sim && Array.isArray(sim.hazards)) {
      this.syncHazards(sim.hazards);
    }

    // Animate Shenron Altar Showcase (7 floating Dragon Balls + golden energy pillar!)
    if (this.shenronShowcaseEnabled) {
      const sh = this.shenronShowcase;
      sh.flash = Math.max(0.0, sh.flash - dt * 1.4);
      sh.pillarMat.uniforms.uTime.value = this._elapsed;
      sh.pillarMat.uniforms.uFlash.value = sh.flash;
      sh.stormMat.uniforms.uTime.value = this._elapsed;
      sh.altarLight.intensity = 3.4 + Math.sin(this._elapsed * 4.2) * 0.55 + sh.flash * 4.0;
      for (const db of sh.dragonBalls) {
        db.holder.position.y = db.baseY + Math.sin(this._elapsed * 2.4 + db.phase) * 0.075;
        db.ball.rotation.y = this._elapsed * 0.9 + db.phase;
        if (camera) db.halo.lookAt(camera.position);
        db.haloMat.opacity = 0.52 + Math.sin(this._elapsed * 5.0 + db.phase) * 0.16 + sh.flash * 0.25;
      }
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

    this.waterSim.step(dt);
    if (this.waterMat) {
      this.waterMat.uniforms.uTime.value = this._elapsed;
    }

    // Step tumbling shattered rock debris chunks (with strict near-camera lens cull)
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
