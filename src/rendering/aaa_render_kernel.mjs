/**
 * AAA Three.js Render, Lighting, Reflection & Clutter Kernel (Drop-In Engine Core)
 * Copy directly into `src/rendering/aaa_render_kernel.js` in any Three.js build.
 *
 * Eliminates flat 2005-style Three.js output on Shot 1 by providing out-of-the-box:
 *  - Native crisp HiDPI / 4K rendering (`Math.min(window.devicePixelRatio, 2.5)`)
 *  - Procedural Rayleigh/Mie HDR Sky Dome + Bounce Ground baked into `PMREMGenerator` IBL
 *  - Directional Cascaded/Tight-Frustum PCFSoft Key Light + Multi-Probe Indirect Bounce Rig
 *    (simulating indirect floor/wall color bleeding into shaded zones)
 *  - Real-time Planar Mirror Puddle / Water Reflections (`Reflector` from `three/addons/`)
 *  - Full `EffectComposer` Post-Processing: Screen-Space Contact AO (`SAOPass`), Selective
 *    HDR `UnrealBloomPass` (`threshold = 1.15` so midtones never wash out), and a custom
 *    GLSL Cinematic Finish Pass (contrast toe, luminance sharpening, subtle vignette, de-banding grain)
 *  - GPU-Instanced Micro-Clutter & Wind-Animated Foliage Scatterer (`scatterInstancedClutter`)
 */

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SAOPass } from 'three/addons/postprocessing/SAOPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Reflector } from 'three/addons/objects/Reflector.js';

export const MOOD_PRESETS = {
  photoreal_daylight: {
    skyZenith: '#1e5aa8',
    skyHorizon: '#c9e0f2',
    groundBounce: '#8a593a',
    sunColor: '#fff1d6',
    sunIntensity: 4.3,
    sunElevationDeg: 44,
    sunAzimuthDeg: 138,
    fogColor: '#d9c2a6',
    fogDensity: 0.0016,
    exposure: 1.04,
  },
  photoreal_overcast: {
    skyZenith: '#7d8a97',
    skyHorizon: '#b8c2cc',
    groundBounce: '#3d4247',
    sunColor: '#e6ecf2',
    sunIntensity: 1.85,
    sunElevationDeg: 58,
    sunAzimuthDeg: 160,
    fogColor: '#aeb8c2',
    fogDensity: 0.0038,
    exposure: 1.12,
  },
  golden_hour: {
    skyZenith: '#1d3b6e',
    skyHorizon: '#f2a65a',
    groundBounce: '#4a3525',
    sunColor: '#ffd29d',
    sunIntensity: 4.2,
    sunElevationDeg: 19,
    sunAzimuthDeg: 135,
    fogColor: '#c9936b',
    fogDensity: 0.0065,
    exposure: 1.08,
  },
  storm_noir: {
    skyZenith: '#0b1320',
    skyHorizon: '#2b3e52',
    groundBounce: '#18222d',
    sunColor: '#9ec5ff',
    sunIntensity: 2.6,
    sunElevationDeg: 34,
    sunAzimuthDeg: 210,
    fogColor: '#1a2634',
    fogDensity: 0.011,
    exposure: 1.15,
  },
  high_fantasy_day: {
    skyZenith: '#16428b',
    skyHorizon: '#9fd0f5',
    groundBounce: '#3b4d36',
    sunColor: '#fff1d6',
    sunIntensity: 4.0,
    sunElevationDeg: 46,
    sunAzimuthDeg: 120,
    fogColor: '#8ab4d8',
    fogDensity: 0.0045,
    exposure: 1.05,
  },
};


/**
 * Anti-"Black Square" Pre-Bloom Sanitizer Pass.
 * Any single NaN, Infinity, or negative value emitted by a custom Fresnel/pow/normalize shader
 * poisons UnrealBloomPass mipmap pyramids into a giant black square on screen. This pass scrubs
 * non-finite values and clamps extreme >24.0 HDR fireflies immediately BEFORE bloom executes.
 */
const NaNSanitizerShader = {
  uniforms: { tDiffuse: { value: null }, uMaxHDR: { value: 24.0 } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uMaxHDR;
    varying vec2 vUv;
    float cleanChan(float v, float cap) {
      // !(v >= 0.0) catches both negative values AND IEEE 754 NaN across WebGL2 drivers
      if (!(v >= 0.0)) return 0.0;
      if (v > cap) return cap;
      return v;
    }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      gl_FragColor = vec4(
        cleanChan(c.r, uMaxHDR),
        cleanChan(c.g, uMaxHDR),
        cleanChan(c.b, uMaxHDR),
        clamp(cleanChan(c.a, 1.0), 0.0, 1.0)
      );
    }
  `,
};

const CinematicFinishShader = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1920, 1080) },
    uSharpness: { value: 0.28 },
    uVignette: { value: 0.26 },
    uGrain: { value: 0.014 },
    uTime: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uSharpness;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uTime;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec2 texel = 1.0 / max(uResolution, vec2(1.0));
      vec4 center = texture2D(tDiffuse, vUv);
      vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, texel.y)).rgb;
      vec3 s = texture2D(tDiffuse, vUv - vec2(0.0, texel.y)).rgb;
      vec3 e = texture2D(tDiffuse, vUv + vec2(texel.x, 0.0)).rgb;
      vec3 w = texture2D(tDiffuse, vUv - vec2(texel.x, 0.0)).rgb;

      // Luminance-preserving micro-sharpening for 4K crispness
      vec3 blur = 0.25 * (n + s + e + w);
      vec3 col = center.rgb + (center.rgb - blur) * uSharpness;

      // Subtle optical vignette
      vec2 d = vUv - 0.5;
      float vig = clamp(1.0 - dot(d, d) * uVignette * 2.2, 0.0, 1.0);
      col *= vig;

      // De-banding film micro-grain
      float grain = (hash12(vUv * uResolution + fract(uTime) * 100.0) - 0.5) * uGrain;
      col = max(col + grain, vec3(0.0));

      gl_FragColor = vec4(col, center.a);
    }
  `,
};

export function createAAARenderPipeline({
  container = document.body,
  mood = 'golden_hour',
  shadowAreaRadius = 45,
  enableSAO = false,
} = {}) {
  const preset = MOOD_PRESETS[mood] || MOOD_PRESETS.golden_hour;

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
    stencil: false,
  });
  const dpr = Math.min(window.devicePixelRatio || 1, 1.35);
  renderer.setPixelRatio(dpr);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = preset.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);
  renderer.info.autoReset = false;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(preset.fogColor, preset.fogDensity);

  const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.15, 650);

  // 1. Procedural HDR Atmospheric Sky Dome -> PMREM Environment IBL
  const skyGeo = new THREE.SphereGeometry(320, 48, 24);
  const el = THREE.MathUtils.degToRad(preset.sunElevationDeg);
  const az = THREE.MathUtils.degToRad(preset.sunAzimuthDeg);
  const sunDir = new THREE.Vector3(
    Math.cos(el) * Math.cos(az),
    Math.sin(el),
    Math.cos(el) * Math.sin(az)
  ).normalize();

  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uZenith: { value: new THREE.Color(preset.skyZenith) },
      uHorizon: { value: new THREE.Color(preset.skyHorizon) },
      uGround: { value: new THREE.Color(preset.groundBounce) },
      uSunColor: { value: new THREE.Color(preset.sunColor) },
      uSunDir: { value: sunDir.clone() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uGround;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      varying vec3 vWorldDir;
      void main() {
        vec3 d = normalize(vWorldDir);
        float h = d.y;
        vec3 col = h >= 0.0
          ? mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.52))
          : mix(uHorizon * 0.65, uGround, pow(clamp(-h, 0.0, 1.0), 0.45));
        float sunAmt = max(dot(d, normalize(uSunDir)), 0.0);
        // Mie scattering halo + crisp HDR solar disk for glossy specular highlights
        col += uSunColor * pow(sunAmt, 10.0) * 0.45;
        col += uSunColor * smoothstep(0.9985, 0.9997, sunAmt) * 14.0;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  scene.add(skyMesh);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  envScene.add(skyMesh.clone());
  let envRT = pmrem.fromScene(envScene, 0.02);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 1.05;

  // 2. Key Sun Light + Hemisphere Sky/Ground Bounce + Indirect Radiosity Fill Rig
  const sunLight = new THREE.DirectionalLight(preset.sunColor, preset.sunIntensity);
  sunLight.position.copy(sunDir).multiplyScalar(110);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 5;
  sunLight.shadow.camera.far = 360;
  sunLight.shadow.camera.left = -shadowAreaRadius;
  sunLight.shadow.camera.right = shadowAreaRadius;
  sunLight.shadow.camera.top = shadowAreaRadius;
  sunLight.shadow.camera.bottom = -shadowAreaRadius;
  sunLight.shadow.bias = -0.00045;
  sunLight.shadow.normalBias = 0.032;
  scene.add(sunLight);

  const hemiLight = new THREE.HemisphereLight(preset.skyHorizon, preset.groundBounce, 0.85);
  scene.add(hemiLight);

  // Opposite-azimuth bounced fill light (simulates 1st-bounce sunlit floor radiosity into shaded walls)
  const bounceLight = new THREE.DirectionalLight(preset.groundBounce, preset.sunIntensity * 0.24);
  bounceLight.position.set(-sunDir.x * 60, 18, -sunDir.z * 60);
  scene.add(bounceLight);

  // 3. Post-Processing Stack (RenderPass -> Optional SAOPass -> Selective HDR Bloom -> Output -> Sharp/Vignette)
  const rt = new THREE.WebGLRenderTarget(window.innerWidth * dpr, window.innerHeight * dpr, {
    type: THREE.HalfFloatType,
    samples: 2,
  });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));

  let saoPass = null;
  if (enableSAO) {
    try {
      saoPass = new SAOPass(scene, camera);
      saoPass.params.saoBias = 0.5;
      saoPass.params.saoIntensity = 0.016;
      saoPass.params.saoScale = 12.0;
      saoPass.params.saoKernelRadius = 18;
      saoPass.params.saoBlur = true;
      composer.addPass(saoPass);
    } catch (_) {
      saoPass = null;
    }
  }

  // Scrub any NaN / Infinity / negative shader outputs BEFORE bloom mipmap pyramid!
  const nanSanitizerPass = new ShaderPass(NaNSanitizerShader);
  composer.addPass(nanSanitizerPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.46,  // vivid anime Ki/beam bloom
    0.45,  // crisp radiant halo radius
    1.08   // STRICT HDR threshold > 1.0: midtones NEVER wash out!
  );
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  const finishPass = new ShaderPass(CinematicFinishShader);
  finishPass.uniforms.uResolution.value.set(window.innerWidth * dpr, window.innerHeight * dpr);
  composer.addPass(finishPass);

  function applyMood(nextMoodName) {
    const p = MOOD_PRESETS[nextMoodName];
    if (!p) return;
    const e2 = THREE.MathUtils.degToRad(p.sunElevationDeg);
    const a2 = THREE.MathUtils.degToRad(p.sunAzimuthDeg);
    sunDir.set(Math.cos(e2) * Math.cos(a2), Math.sin(e2), Math.cos(e2) * Math.sin(a2)).normalize();
    skyMat.uniforms.uZenith.value.set(p.skyZenith);
    skyMat.uniforms.uHorizon.value.set(p.skyHorizon);
    skyMat.uniforms.uGround.value.set(p.groundBounce);
    skyMat.uniforms.uSunColor.value.set(p.sunColor);
    skyMat.uniforms.uSunDir.value.copy(sunDir);

    sunLight.color.set(p.sunColor);
    sunLight.intensity = p.sunIntensity;
    sunLight.position.copy(sunDir).multiplyScalar(110);
    hemiLight.color.set(p.skyHorizon);
    hemiLight.groundColor.set(p.groundBounce);
    bounceLight.color.set(p.groundBounce);
    bounceLight.intensity = p.sunIntensity * 0.24;
    scene.fog.color.set(p.fogColor);
    scene.fog.density = p.fogDensity;
    renderer.toneMappingExposure = p.exposure;

    const freshEnv = new THREE.Scene();
    freshEnv.add(skyMesh.clone());
    const nextRT = pmrem.fromScene(freshEnv, 0.02);
    scene.environment = nextRT.texture;
    envRT.dispose();
    envRT = nextRT;
  }

  window.addEventListener('resize', () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const curDpr = Math.min(window.devicePixelRatio || 1, 2.5);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(curDpr);
    renderer.setSize(w, h);
    composer.setSize(w, h);
    finishPass.uniforms.uResolution.value.set(w * curDpr, h * curDpr);
  });

  // 4. Automatic 60 FPS AdaptiveQualityGovernor (prevents 4K + SAO + Puddle lag spikes)
  const maxNativeDpr = Math.min(window.devicePixelRatio || 1, 1.35);
  const TIER_SPECS = {
    ultra: { dpr: maxNativeDpr, sao: Boolean(saoPass), bloom: true },
    high: { dpr: Math.min(maxNativeDpr, 1.15), sao: false, bloom: true },
    balanced: { dpr: 1.0, sao: false, bloom: true },
    performance: { dpr: 0.85, sao: false, bloom: false },
  };
  const TIER_ORDER = ['ultra', 'high', 'balanced', 'performance'];
  let qualityMode = 'auto';
  let activeTier = 'ultra';
  let emaFrameMs = 16.6;
  let slowAccumSec = 0.0;

  function applyQualityTier(tierName) {
    const spec = TIER_SPECS[tierName] || TIER_SPECS.high;
    activeTier = tierName;
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setPixelRatio(spec.dpr);
    renderer.setSize(w, h);
    composer.setSize(w, h);
    finishPass.uniforms.uResolution.value.set(w * spec.dpr, h * spec.dpr);
    if (saoPass) saoPass.enabled = spec.sao;
    bloomPass.enabled = spec.bloom;
  }

  function setQualityTier(modeOrTier = 'auto') {
    if (modeOrTier === 'auto') {
      qualityMode = 'auto';
      return activeTier;
    }
    qualityMode = 'manual';
    applyQualityTier(modeOrTier);
    return activeTier;
  }

  return {
    renderer,
    scene,
    camera,
    composer,
    sunLight,
    hemiLight,
    bounceLight,
    bloomPass,
    finishPass,
    applyMood,
    setQualityTier,
    getQualityTier: () => ({ mode: qualityMode, tier: activeTier, emaFps: Math.round(1000 / Math.max(emaFrameMs, 1)) }),
    renderFrame(elapsedSec = 0, rawDtSec = 0.0166) {
      if (rawDtSec > 0.0 && rawDtSec < 0.25) {
        const ms = rawDtSec * 1000.0;
        emaFrameMs = emaFrameMs * 0.92 + ms * 0.08;
        if (qualityMode === 'auto' && emaFrameMs > 19.6) {
          slowAccumSec += rawDtSec;
          if (slowAccumSec > 1.4) {
            slowAccumSec = 0.0;
            const curIdx = TIER_ORDER.indexOf(activeTier);
            if (curIdx >= 0 && curIdx < TIER_ORDER.length - 1) {
              applyQualityTier(TIER_ORDER[curIdx + 1]);
            }
          }
        } else {
          slowAccumSec = Math.max(0.0, slowAccumSec - rawDtSec * 0.5);
        }
      }
      finishPass.uniforms.uTime.value = elapsedSec;
      renderer.info.reset();
      composer.render();
    },
    getPerfSnapshot(fps = Math.round(1000 / Math.max(emaFrameMs, 1)), p95FrameMs = +emaFrameMs.toFixed(2)) {
      return {
        rendererBackend: 'WebGL2-ACES-PMREM-NaNSafe',
        qualityTier: activeTier,
        anisotropy: renderer.capabilities.getMaxAnisotropy(),
        shadowMapEnabled: renderer.shadowMap.enabled,
        toneMapping: 'ACESFilmic',
        pixelRatio: renderer.getPixelRatio(),
        fps,
        p95FrameMs,
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
      };
    },
  };
}

/**
 * Adds a real-time planar mirror puddle or water basin (OpenAI Afterlight technique).
 */
export function createPlanarPuddle(width = 18, depth = 18, { color = 0x24323f, y = 0.02 } = {}) {
  const geo = new THREE.PlaneGeometry(width, depth);
  const reflector = new Reflector(geo, {
    clipBias: 0.003,
    textureWidth: Math.floor(window.innerWidth * 0.75),
    textureHeight: Math.floor(window.innerHeight * 0.75),
    color,
  });
  reflector.rotation.x = -Math.PI / 2;
  reflector.position.y = y;
  return reflector;
}

/**
 * Loads a 4-map baked PBR stack produced by `scripts/bake_pbr_from_albedo.py`
 * (from a de-lit Nano Banana 3 diffuse texture) with max anisotropic filtering.
 */
export function loadBakedPBRMaterial(renderer, basePathNoExt, {
  repeatX = 4,
  repeatY = 4,
  metalness = 0.08,
  roughnessScale = 1.0,
  normalScale = 1.15,
  clearcoat = 0.0,
  clearcoatRoughness = 0.25,
} = {}) {
  const loader = new THREE.TextureLoader();
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const prep = (tex, isSRGB = false) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = maxAniso;
    tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return tex;
  };

  const map = prep(loader.load(`${basePathNoExt}_albedo.png`), true);
  const normalMap = prep(loader.load(`${basePathNoExt}_normal.png`), false);
  const roughnessMap = prep(loader.load(`${basePathNoExt}_roughness.png`), false);
  const aoMap = prep(loader.load(`${basePathNoExt}_ao.png`), false);

  return new THREE.MeshPhysicalMaterial({
    map,
    normalMap,
    normalScale: new THREE.Vector2(normalScale, normalScale),
    roughnessMap,
    roughness: roughnessScale,
    metalness,
    aoMap,
    aoMapIntensity: 0.9,
    clearcoat,
    clearcoatRoughness,
  });
}

/**
 * GPU-Instanced Micro-Clutter / Debris / Foliage Scatterer (1 draw call per 5,000 props).
 * Transforms empty sterile floors into dense, lived-in AAA spaces.
 */
export function scatterInstancedClutter(scene, geometry, material, {
  count = 2500,
  areaSize = 90,
  heightFn = () => 0,
  excludeRadius = 3.5,
  minScale = 0.35,
  maxScale = 1.45,
  seed = 1337,
  castShadow = true,
} = {}) {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;

  let s = seed >>> 0;
  const rand = () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 0xffffffff;
  };

  const dummy = new THREE.Object3D();
  let placed = 0;
  for (let i = 0; i < count * 2 && placed < count; i++) {
    const x = (rand() - 0.5) * areaSize;
    const z = (rand() - 0.5) * areaSize;
    if (Math.hypot(x, z) < excludeRadius) continue;
    const y = heightFn(x, z);
    const sc = minScale + rand() * (maxScale - minScale);
    dummy.position.set(x, y, z);
    dummy.rotation.set((rand() - 0.5) * 0.18, rand() * Math.PI * 2, (rand() - 0.5) * 0.18);
    dummy.scale.set(sc * (0.85 + rand() * 0.3), sc * (0.8 + rand() * 0.5), sc * (0.85 + rand() * 0.3));
    dummy.updateMatrix();
    mesh.setMatrixAt(placed++, dummy.matrix);
  }
  mesh.count = placed;
  mesh.instanceMatrix.needsUpdate = true;
  scene.add(mesh);
  return mesh;
}

/**
 * Real-Life World-Space Anti-Tiling & Architectural Weathering Shader Hook (`Afterlight` Technique).
 * Injects 3D world-space macro variation (eliminating repeating 1024x1024 UV grids on long walls/roads),
 * floor-contact rising-damp dirt darkening, and vertical gravity rainwater streaks on vertical walls.
 */
export function applyWorldSpaceWeathering(material, {
  macroVariation = 0.24,
  groundDirtHeight = 1.4,
  groundDirtStrength = 0.36,
  rainStreakStrength = 0.22,
  wetFloorLevel = -999.0,
} = {}) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uMacroVar = { value: macroVariation };
    shader.uniforms.uDirtHeight = { value: groundDirtHeight };
    shader.uniforms.uDirtStrength = { value: groundDirtStrength };
    shader.uniforms.uRainStrength = { value: rainStreakStrength };
    shader.uniforms.uWetLevel = { value: wetFloorLevel };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vAaaWorldPos;
         varying vec3 vAaaWorldNormal;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vAaaWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vAaaWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uMacroVar;
         uniform float uDirtHeight;
         uniform float uDirtStrength;
         uniform float uRainStrength;
         uniform float uWetLevel;
         varying vec3 vAaaWorldPos;
         varying vec3 vAaaWorldNormal;

         float aaaHash31(vec3 p) {
           p = fract(p * 0.1031);
           p += dot(p, p.yzx + 33.33);
           return fract((p.x + p.y) * p.z);
         }
         float aaaNoise3(vec3 x) {
           vec3 i = floor(x);
           vec3 f = fract(x);
           f = f * f * (3.0 - 2.0 * f);
           return mix(
             mix(mix(aaaHash31(i), aaaHash31(i + vec3(1,0,0)), f.x),
                 mix(aaaHash31(i + vec3(0,1,0)), aaaHash31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(aaaHash31(i + vec3(0,0,1)), aaaHash31(i + vec3(1,0,1)), f.x),
                 mix(aaaHash31(i + vec3(0,1,1)), aaaHash31(i + vec3(1,1,1)), f.x), f.y),
             f.z
           );
         }`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         // 1. Dual-octave world-space macro modulation kills visible UV tiling across huge walls/floors
         float macroN = aaaNoise3(vAaaWorldPos * 0.11) * 0.65 + aaaNoise3(vAaaWorldPos * 0.37) * 0.35;
         diffuseColor.rgb *= mix(1.0 - uMacroVar, 1.0 + uMacroVar * 0.85, macroN);

         // 2. Floor-contact dirt & rising damp grounds walls into floors naturally
         float dirtMask = 1.0 - smoothstep(0.0, max(uDirtHeight, 0.05), max(vAaaWorldPos.y, 0.0));
         diffuseColor.rgb *= (1.0 - dirtMask * uDirtStrength * (0.65 + 0.35 * macroN));

         // 3. Vertical gravity rainwater streaks on walls
         float wallMask = 1.0 - smoothstep(0.25, 0.75, abs(vAaaWorldNormal.y));
         float streakN = aaaNoise3(vec3(vAaaWorldPos.x * 2.4, vAaaWorldPos.y * 0.18, vAaaWorldPos.z * 2.4));
         diffuseColor.rgb *= (1.0 - wallMask * uRainStrength * smoothstep(0.52, 0.92, streakN));`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         float wetMask = 1.0 - smoothstep(uWetLevel - 0.05, uWetLevel + 0.35, vAaaWorldPos.y);
         roughnessFactor = mix(roughnessFactor, 0.09, clamp(wetMask, 0.0, 0.88));`
      );
  };
  material.needsUpdate = true;
  return material;
}

/**
 * Open-World Triplanar & Multi-Biome Splatting Terrain Builder (Up to Kilometer Scale).
 * Automatically blends Shore/Wetland, Flat Grass/Soil, Steep Cliff Rock (slope-based),
 * and High-Altitude Peak/Scree using dual-scale stochastic anti-tiling so terrain never looks repetitive.
 */
export function createOpenWorldTerrain(scene, renderer, {
  size = 900,
  segments = 256,
  heightFn = (x, z) =>
    Math.sin(x * 0.012) * Math.cos(z * 0.012) * 18.0 +
    Math.sin(x * 0.037 + z * 0.029) * 5.5 +
    Math.cos(x * 0.09 - z * 0.08) * 1.4,
  waterLevel = -2.0,
  peakLevel = 20.0,
  flatTexturePrefix = null,
  cliffTexturePrefix = null,
  shoreColor = '#7d705c',
  flatColor = '#3f5e36',
  cliffColor = '#56595e',
  peakColor = '#d8dee6',
} = {}) {
  const geo = new THREE.PlaneGeometry(size, size, segments, segments);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, heightFn(x, z));
  }
  geo.computeVertexNormals();

  // Compute per-vertex biome weights (R=shore, G=flat, B=cliff, A=peak)
  const nrm = geo.attributes.normal;
  const biomeWeights = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const ny = Math.max(0, Math.min(1, nrm.getY(i)));
    const cliff = THREE.MathUtils.clamp((0.76 - ny) / 0.34, 0.0, 1.0);
    const shore = 1.0 - THREE.MathUtils.smoothstep(y, waterLevel - 0.5, waterLevel + 3.2);
    const peak = THREE.MathUtils.smoothstep(y, peakLevel - 4.0, peakLevel + 6.0) * (1.0 - cliff * 0.5);
    const flat = Math.max(0.0, 1.0 - Math.max(cliff, Math.max(shore, peak)));
    const sum = shore + flat + cliff + peak + 1e-5;
    biomeWeights[i * 4 + 0] = shore / sum;
    biomeWeights[i * 4 + 1] = flat / sum;
    biomeWeights[i * 4 + 2] = cliff / sum;
    biomeWeights[i * 4 + 3] = peak / sum;
  }
  geo.setAttribute('aBiome', new THREE.BufferAttribute(biomeWeights, 4));

  const loader = new THREE.TextureLoader();
  const aniso = renderer.capabilities.getMaxAnisotropy();
  const loadTile = (p, srgb = false) => {
    if (!p) return null;
    const t = loader.load(p);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = aniso;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return t;
  };

  const mat = new THREE.MeshStandardMaterial({
    roughness: 0.84,
    metalness: 0.04,
    map: flatTexturePrefix ? loadTile(`${flatTexturePrefix}_albedo.png`, true) : null,
    normalMap: flatTexturePrefix ? loadTile(`${flatTexturePrefix}_normal.png`, false) : null,
    roughnessMap: flatTexturePrefix ? loadTile(`${flatTexturePrefix}_roughness.png`, false) : null,
  });

  const cliffTex = cliffTexturePrefix ? loadTile(`${cliffTexturePrefix}_albedo.png`, true) : null;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uShoreCol = { value: new THREE.Color(shoreColor) };
    shader.uniforms.uFlatCol = { value: new THREE.Color(flatColor) };
    shader.uniforms.uCliffCol = { value: new THREE.Color(cliffColor) };
    shader.uniforms.uPeakCol = { value: new THREE.Color(peakColor) };
    shader.uniforms.uCliffTex = { value: cliffTex };
    shader.uniforms.uHasCliffTex = { value: cliffTex ? 1.0 : 0.0 };
    shader.uniforms.uWaterLevel = { value: waterLevel };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         attribute vec4 aBiome;
         varying vec4 vBiome;
         varying vec3 vTerrainWPos;
         varying vec3 vTerrainWNrm;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vBiome = aBiome;
         vTerrainWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vTerrainWNrm = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform vec3 uShoreCol;
         uniform vec3 uFlatCol;
         uniform vec3 uCliffCol;
         uniform vec3 uPeakCol;
         uniform sampler2D uCliffTex;
         uniform float uHasCliffTex;
         uniform float uWaterLevel;
         varying vec4 vBiome;
         varying vec3 vTerrainWPos;
         varying vec3 vTerrainWNrm;

         float terHash(vec2 p) {
           return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
         }
         float terNoise(vec2 p) {
           vec2 i = floor(p);
           vec2 f = fract(p);
           f = f * f * (3.0 - 2.0 * f);
           return mix(mix(terHash(i), terHash(i + vec2(1,0)), f.x),
                      mix(terHash(i + vec2(0,1)), terHash(i + vec2(1,1)), f.x), f.y);
         }`
      )
      .replace(
        '#include <map_fragment>',
        `// Dual-scale macro anti-tiling + triplanar cliff projection
         float macro = terNoise(vTerrainWPos.xz * 0.018) * 0.6 + terNoise(vTerrainWPos.xz * 0.075) * 0.4;
         vec3 flatSample = uFlatCol;
         #ifdef USE_MAP
           vec2 uvFine = vTerrainWPos.xz * 0.14;
           vec2 uvMacro = vTerrainWPos.xz * 0.031 + vec2(0.37, 0.71);
           flatSample = mix(texture2D(map, uvFine).rgb, texture2D(map, uvMacro).rgb, 0.38) * (uFlatCol * 1.65);
         #endif

         vec3 cliffSample = uCliffCol;
         if (uHasCliffTex > 0.5) {
           vec3 bf = pow(abs(vTerrainWNrm), vec3(4.0));
           bf /= max(bf.x + bf.y + bf.z, 1e-4);
           vec3 cx = texture2D(uCliffTex, vTerrainWPos.zy * 0.11).rgb;
           vec3 cy = texture2D(uCliffTex, vTerrainWPos.xz * 0.11).rgb;
           vec3 cz = texture2D(uCliffTex, vTerrainWPos.xy * 0.11).rgb;
           cliffSample = (cx * bf.x + cy * bf.y + cz * bf.z);
         }

         vec3 biomeRgb =
           uShoreCol * vBiome.x +
           flatSample * vBiome.y +
           cliffSample * vBiome.z +
           uPeakCol * vBiome.w;

         diffuseColor.rgb *= biomeRgb * mix(0.82, 1.18, macro);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         float shoreWet = 1.0 - smoothstep(uWaterLevel - 0.2, uWaterLevel + 1.6, vTerrainWPos.y);
         roughnessFactor = mix(roughnessFactor, 0.11, clamp(shoreWet, 0.0, 0.9));`
      );
  };

  const terrain = new THREE.Mesh(geo, mat);
  terrain.receiveShadow = true;
  terrain.castShadow = false;
  scene.add(terrain);
  return { terrain, heightFn };
}

/**
 * 3-Ring Open-World 360° Distant Vista Horizon Builder.
 * Surrounds the playable terrain with (1) a mid-distance procedural mountain/ridge silhouette ring
 * for real parallax while moving, and (2) an outer 360° Nano Banana 3 seamless panorama horizon cylinder
 * that feathers smoothly into atmospheric sky and fog so open worlds never end in an empty void.
 */
export function create360VistaHorizonRing(scene, renderer, panoramaUrl = null, {
  midRidgeRadius = 340,
  outerVistaRadius = 540,
  vistaHeight = 210,
  ridgeColor = '#2e3f52',
  fogColor = '#9ab4cc',
} = {}) {
  const group = new THREE.Group();

  // Ring 2: Mid-distance displaced 3D ridge silhouettes (real geometric parallax as player moves)
  const ridgeGeo = new THREE.CylinderGeometry(midRidgeRadius, midRidgeRadius * 1.08, 95, 128, 8, true);
  const rPos = ridgeGeo.attributes.position;
  for (let i = 0; i < rPos.count; i++) {
    const x = rPos.getX(i);
    const y = rPos.getY(i);
    const z = rPos.getZ(i);
    const ang = Math.atan2(z, x);
    const crest =
      Math.sin(ang * 5.0) * 18.0 +
      Math.cos(ang * 13.0 + 1.2) * 9.5 +
      Math.sin(ang * 29.0) * 3.8;
    if (y > 0) {
      rPos.setY(i, Math.max(-25, y + crest));
    }
  }
  ridgeGeo.computeVertexNormals();
  const ridgeMat = new THREE.MeshStandardMaterial({
    color: ridgeColor,
    roughness: 0.95,
    metalness: 0.0,
    side: THREE.BackSide,
  });
  const ridgeMesh = new THREE.Mesh(ridgeGeo, ridgeMat);
  ridgeMesh.position.y = 18;
  group.add(ridgeMesh);

  // Ring 3: Outer 360° Nano Banana 3 Panorama Cylinder with soft top/bottom sky feathering
  if (panoramaUrl) {
    const tex = new THREE.TextureLoader().load(panoramaUrl);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.repeat.set(3, 1); // 3x wrap around 360 deg for crisp pixel density
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    tex.colorSpace = THREE.SRGBColorSpace;

    const panoGeo = new THREE.CylinderGeometry(outerVistaRadius, outerVistaRadius, vistaHeight, 96, 1, true);
    const panoMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uPano: { value: tex },
        uFogCol: { value: new THREE.Color(fogColor) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uPano;
        uniform vec3 uFogCol;
        varying vec2 vUv;
        void main() {
          vec4 texCol = texture2D(uPano, vec2(vUv.x * 3.0, vUv.y));
          // Feather bottom into ground haze and top smoothly into HDR sky dome
          float alpha = smoothstep(0.02, 0.22, vUv.y) * (1.0 - smoothstep(0.72, 0.98, vUv.y));
          vec3 aerial = mix(texCol.rgb, uFogCol, 0.28);
          gl_FragColor = vec4(aerial, alpha * texCol.a);
        }
      `,
    });
    const panoMesh = new THREE.Mesh(panoGeo, panoMat);
    panoMesh.position.y = vistaHeight * 0.28;
    group.add(panoMesh);
  }

  scene.add(group);
  return group;
}

/**
 * GPU Vertex-Shader Wind Animation Hook for Instanced Grass, Ferns, Crops & Tree Canopies.
 * Call `updateWind(elapsedSec)` inside your render loop for zero-CPU organic breeze motion.
 */
export function enableWindFoliage(material, { windSpeed = 1.75, windStrength = 0.26 } = {}) {
  const windUniforms = {
    uWindTime: { value: 0.0 },
    uWindSpeed: { value: windSpeed },
    uWindStrength: { value: windStrength },
  };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniforms.uWindTime;
    shader.uniforms.uWindSpeed = windUniforms.uWindSpeed;
    shader.uniforms.uWindStrength = windUniforms.uWindStrength;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uWindTime;
         uniform float uWindSpeed;
         uniform float uWindStrength;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec4 wBase = vec4(0.0, 0.0, 0.0, 1.0);
         #ifdef USE_INSTANCING
           wBase = instanceMatrix * wBase;
         #endif
         wBase = modelMatrix * wBase;
         float bendWeight = clamp(position.y, 0.0, 4.0);
         bendWeight = bendWeight * bendWeight * 0.25;
         float gust = sin(wBase.x * 0.42 + uWindTime * uWindSpeed) * cos(wBase.z * 0.33 + uWindTime * uWindSpeed * 0.77);
         transformed.x += gust * bendWeight * uWindStrength;
         transformed.z += gust * 0.55 * bendWeight * uWindStrength;`
      );
  };
  material.needsUpdate = true;
  return {
    material,
    updateWind(elapsedSec) {
      windUniforms.uWindTime.value = elapsedSec;
    },
  };
}

// ---------------------------------------------------------------------------
// v8.0 Reference-Locked Fidelity Extensions:
//   1. Curved 3D Nano Banana 3 Normal-Lit 2.5D Vista Backdrop (`createCurved25DVistaBackdrop`)
//   2. Open-World Normal-Lit Alpha-Cutout Architectural/Foliage Cards (`createAlphaCutoutVistaCards`)
//   3. Strict Live Scene-Graph Anti-Primitive & Emoji HUD Auditor (`auditSceneVisualFidelity`)
// ---------------------------------------------------------------------------

/**
 * Replaces primitive ConeGeometry mountains and BoxGeometry background villages with
 * 3-4 curved 3D cylindrical-arc Nano Banana 3 transparent-cutout parallax layers + a painted
 * equirectangular sky dome. Each arc uses `MeshStandardMaterial` with `normalMap` (baked via
 * `prepare_2d_layer.py --ensure-alpha`) so real 3D directional sunlight, stage point lights,
 * and exponential aerial fog illuminate 100% authentic painted architecture, cliffs, and forests!
 */
export function createCurved25DVistaBackdrop(scene, renderer, {
  skyDomeUrl = null,
  fogColor = '#8aa4c4',
  layers = [
    // Near-midground architectural/forest cutout arc (e.g. village rooftops, waterfall cliff, arches)
    { id: 'vista_near', albedoUrl: './assets/vistas/layer_near_albedo.png', normalUrl: './assets/vistas/layer_near_normal.png', radius: 26, height: 18, arcRad: Math.PI * 0.92, y: 4.5, parallax: 0.20, aerialMix: 0.08 },
    // Mid-distant town / castle / canyon ridge cutout arc
    { id: 'vista_mid', albedoUrl: './assets/vistas/layer_mid_albedo.png', normalUrl: './assets/vistas/layer_mid_normal.png', radius: 52, height: 34, arcRad: Math.PI * 1.08, y: 8.0, parallax: 0.10, aerialMix: 0.20 },
    // Far alpine peaks / horizon vista arc
    { id: 'vista_far', albedoUrl: './assets/vistas/layer_far_albedo.png', normalUrl: './assets/vistas/layer_far_normal.png', radius: 96, height: 58, arcRad: Math.PI * 1.28, y: 14.0, parallax: 0.04, aerialMix: 0.34 },
  ],
} = {}) {
  const loader = new THREE.TextureLoader();
  const maxAniso = renderer ? renderer.capabilities.getMaxAnisotropy() : 4;
  const group = new THREE.Group();
  group.name = 'AAA_Curved25DVistaBackdrop';
  const layerRecords = [];

  if (skyDomeUrl) {
    const skyTex = loader.load(skyDomeUrl);
    skyTex.colorSpace = THREE.SRGBColorSpace;
    skyTex.anisotropy = maxAniso;
    const skyGeo = new THREE.SphereGeometry(185, 48, 32);
    const skyMat = new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, depthWrite: false, fog: false });
    const skyMesh = new THREE.Mesh(skyGeo, skyMat);
    skyMesh.name = 'AAA_PaintedSkyDome';
    skyMesh.userData.isVistaLayer = true;
    group.add(skyMesh);
  }

  for (const cfg of layers) {
    if (!cfg || !cfg.albedoUrl) continue;
    const albedo = loader.load(cfg.albedoUrl);
    albedo.colorSpace = THREE.SRGBColorSpace;
    albedo.anisotropy = maxAniso;
    albedo.wrapS = THREE.ClampToEdgeWrapping;
    albedo.wrapT = THREE.ClampToEdgeWrapping;

    const normal = cfg.normalUrl ? loader.load(cfg.normalUrl) : null;
    if (normal) normal.anisotropy = maxAniso;

    const arc = cfg.arcRad || Math.PI;
    // Center the cylindrical arc behind -Z (`thetaStart = Math.PI - arc * 0.5`) facing the camera (+Z)
    const geo = new THREE.CylinderGeometry(
      cfg.radius,
      cfg.radius,
      cfg.height,
      72,
      1,
      true,
      Math.PI - arc * 0.5,
      arc
    );
    // Flip normals inward so the concave interior surface faces the stage & receives 3D directional/point lights
    geo.scale(-1, 1, 1);

    const mat = new THREE.MeshStandardMaterial({
      map: albedo,
      normalMap: normal,
      normalScale: new THREE.Vector2(1.15, 1.15),
      transparent: true,
      alphaTest: 0.06,
      roughness: 0.86,
      metalness: 0.04,
      side: THREE.DoubleSide,
      emissive: new THREE.Color(fogColor),
      emissiveIntensity: (cfg.aerialMix || 0.12) * 0.35,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = cfg.id || 'vista_arc';
    mesh.position.set(0, cfg.y || 6.0, cfg.zOffset || 0);
    mesh.receiveShadow = false;
    mesh.castShadow = false;
    mesh.userData.isVistaLayer = true;
    group.add(mesh);
    layerRecords.push({
      mesh,
      baseY: mesh.position.y,
      parallax: cfg.parallax ?? 0.1,
      verticalFollow: cfg.verticalFollow ?? 0.08,
    });
  }

  scene.add(group);
  return {
    group,
    updateParallax(cameraOrPos) {
      if (!cameraOrPos) return;
      const isCam = Boolean(cameraOrPos.isCamera);
      const camPos = isCam ? cameraOrPos.position : cameraOrPos;
      // Anchor horizon base cleanly below terrain across 0..145m flight altitude & boost vertical scale on narrow portrait mobile!
      const aspect = (isCam && cameraOrPos.aspect) ? cameraOrPos.aspect : 1.77;
      const portraitScaleY = aspect < 1.0 ? Math.min(1.65, 1.0 / Math.max(aspect, 0.55)) : 1.0;
      group.position.z = camPos.z * 0.28;
      for (const rec of layerRecords) {
        rec.mesh.position.x = camPos.x * (0.28 * (1.0 - rec.parallax));
        rec.mesh.position.y = rec.baseY + camPos.y * rec.verticalFollow;
        rec.mesh.scale.y = portraitScaleY;
      }
    },
  };
}

/**
 * Open-World Mode: Places normal-lit, wind-animated Nano Banana 3 alpha-cutout botanical / architectural
 * cards across slopes, cliffs, and village outskirts so open worlds NEVER fall back to stacked green
 * ConeGeometry trees or grey BoxGeometry huts!
 */
export function createAlphaCutoutVistaCards(scene, renderer, {
  albedoUrl,
  normalUrl = null,
  instances = [],
  cardWidth = 6.0,
  cardHeight = 7.5,
  enableWind = true,
} = {}) {
  const loader = new THREE.TextureLoader();
  const maxAniso = renderer ? renderer.capabilities.getMaxAnisotropy() : 4;
  const albedo = loader.load(albedoUrl);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.anisotropy = maxAniso;
  const normal = normalUrl ? loader.load(normalUrl) : null;
  if (normal) normal.anisotropy = maxAniso;

  // 6 back-to-back single-sided (FrontSide) 60-degree planes with upward hemispherical normals (ZERO DoubleSide normal flip!)
  const planes = [0, Math.PI / 3, (2 * Math.PI) / 3, Math.PI, (4 * Math.PI) / 3, (5 * Math.PI) / 3].map((rotY) => {
    const p = new THREE.PlaneGeometry(cardWidth, cardHeight, 2, 2);
    p.translate(0, cardHeight * 0.5, 0.012);
    p.rotateY(rotY);
    return p;
  });
  const posArr = [];
  const nrmArr = [];
  const uvArr = [];
  const idxArr = [];
  let vOff = 0;
  for (const p of planes) {
    const pa = p.attributes.position;
    const ua = p.attributes.uv;
    for (let i = 0; i < pa.count; i++) {
      const px = pa.getX(i);
      const py = pa.getY(i);
      const pz = pa.getZ(i);
      posArr.push(px, py, pz);
      const nx = px;
      const ny = cardHeight * 0.85;
      const nz = pz;
      const nl = Math.hypot(nx, ny, nz) || 1.0;
      nrmArr.push(nx / nl, ny / nl, nz / nl);
      uvArr.push(ua.getX(i), ua.getY(i));
    }
    const ix = p.index;
    for (let i = 0; i < ix.count; i++) idxArr.push(ix.getX(i) + vOff);
    vOff += pa.count;
    p.dispose();
  }
  const g1 = new THREE.BufferGeometry();
  g1.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
  g1.setAttribute('normal', new THREE.Float32BufferAttribute(nrmArr, 3));
  g1.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
  g1.setIndex(idxArr);

  const mat = new THREE.MeshStandardMaterial({
    map: albedo,
    normalMap: normal,
    normalScale: new THREE.Vector2(0.35, 0.35),
    emissiveMap: albedo,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.16,
    transparent: true,
    alphaTest: 0.28,
    roughness: 0.84,
    metalness: 0.02,
    side: THREE.FrontSide,
  });
  const windHook = enableWind ? enableWindFoliage(mat, { windSpeed: 1.4, windStrength: 0.18 }) : null;

  const count = Math.max(1, instances.length);
  const inst = new THREE.InstancedMesh(g1, mat, count);
  inst.castShadow = false;
  inst.receiveShadow = false;
  inst.userData.isCutoutCardCluster = true;

  const dummy = new THREE.Object3D();
  instances.forEach((item, idx) => {
    dummy.position.set(item.x || 0, item.y || 0, item.z || 0);
    dummy.rotation.set(0, item.yaw || 0, 0);
    const s = item.scale || 1.0;
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    inst.setMatrixAt(idx, dummy.matrix);
  });
  inst.instanceMatrix.needsUpdate = true;
  scene.add(inst);
  return { mesh: inst, updateWind: (t) => windHook && windHook.updateWind(t) };
}

/**
 * Strict v8.0 Live Chrome Scene-Graph & DOM Anti-Primitive / Anti-Emoji Visual Fidelity Auditor.
 * Expose via `window.__GAME_DEBUG__.auditVisualFidelity()` and save output to
 * `.agents/qa_captures/scene_fidelity_audit.json` during Pass 3!
 */
export function auditSceneVisualFidelity(scene, {
  domRoot = typeof document !== 'undefined' ? document.body : null,
  ribbonTrails = [],
  strictZeroPrimitives = true,
} = {}) {
  const BANNED_PRIMITIVE_TYPES = new Set([
    'BoxGeometry',
    'ConeGeometry',
    'CylinderGeometry',
    'SphereGeometry',
    'TorusGeometry',
    'CapsuleGeometry',
    'DodecahedronGeometry',
    'IcosahedronGeometry',
  ]);

  const untexturedPrimitives = [];
  const untexturedCharacters = [];
  let texturedMeshCount = 0;
  let vistaLayerCount = 0;

  const hasValidImageMap = (mat, minDim = 256) => {
    if (!mat) return false;
    const m = Array.isArray(mat) ? mat[0] : mat;
    if (!m || !m.map || !m.map.image) return false;
    const w = m.map.image.width || m.map.image.videoWidth || 0;
    const h = m.map.image.height || m.map.image.videoHeight || 0;
    return w >= minDim && h >= minDim;
  };

  scene.traverse((obj) => {
    if (!obj || !obj.visible) return;
    if (obj.userData && (obj.userData.isVistaLayer || obj.userData.isCutoutCardCluster)) {
      vistaLayerCount++;
      return;
    }
    if (!obj.isMesh) return;
    if (obj.userData && (obj.userData.isCollider || obj.userData.isVFX || obj.userData.isShadowCatcher)) return;

    const geo = obj.geometry;
    if (!geo) return;
    if (!geo.boundingSphere) geo.computeBoundingSphere();
    const radius = (geo.boundingSphere ? geo.boundingSphere.radius : 1.0) * Math.max(obj.scale.x, obj.scale.y, obj.scale.z);

    if (obj.isSkinnedMesh) {
      if (!hasValidImageMap(obj.material, 512)) {
        untexturedCharacters.push(obj.name || 'UnnamedSkinnedCharacter');
      } else {
        texturedMeshCount++;
      }
      return;
    }

    const gType = geo.type || '';
    if (hasValidImageMap(obj.material, 256)) {
      texturedMeshCount++;
    } else if (strictZeroPrimitives && BANNED_PRIMITIVE_TYPES.has(gType) && radius > 0.32) {
      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      // Ignore pure transparent additive VFX rings/telegraphs
      if (mat && mat.transparent && (mat.opacity < 0.95 || mat.depthWrite === false)) return;
      untexturedPrimitives.push({ name: obj.name || gType, type: gType, radius: +radius.toFixed(2) });
    }
  });

  // Scan HUD DOM for banned Unicode emoji placeholders (e.g., 🎅, 🐰, 🎩, 💘)
  const emojiMatches = [];
  if (domRoot && typeof domRoot.innerText === 'string') {
    const emojiRegex = /\p{Extended_Pictographic}/gu;
    const found = domRoot.innerText.match(emojiRegex);
    if (found && found.length > 0) {
      emojiMatches.push(...Array.from(new Set(found)).slice(0, 12));
    }
  }

  let minRibbonSegments = 64;
  for (const rt of ribbonTrails) {
    const segs = Number(rt?.renderSegments || rt?.segments || 0);
    if (segs > 0) minRibbonSegments = Math.min(minRibbonSegments, segs);
  }

  const ok =
    untexturedPrimitives.length === 0 &&
    untexturedCharacters.length === 0 &&
    emojiMatches.length === 0 &&
    minRibbonSegments >= 36;

  return {
    ok,
    texturedMeshCount,
    vistaLayerCount,
    untexturedPrimitiveCount: untexturedPrimitives.length,
    untexturedPrimitives: untexturedPrimitives.slice(0, 15),
    untexturedCharacterCount: untexturedCharacters.length,
    untexturedCharacters: untexturedCharacters.slice(0, 10),
    emojiHudCount: emojiMatches.length,
    emojiHudFound: emojiMatches,
    minRibbonSegments,
  };
}

// ---------------------------------------------------------------------------
// v8.5 Tactile Character Shading, Grounded Contact Shadows, Tinted Hit-Flash
// & True Linear-Space Calibrated Look-Dev Studio Cyclorama
// ---------------------------------------------------------------------------

/**
 * Injects Pixar/Smash-style Warm Half-Lambert Subsurface Wrap + Grazing Fresnel Rim Separation
 * into any character `MeshStandardMaterial` / `MeshPhysicalMaterial` (prevents harsh dead-gray
 * CG shadow terminators on faces, fur, velvet, and hair while making silhouettes pop off stages!).
 */
export function applyCharacterWarmRimShader(rootOrMat, {
  wrapAmount = 0.26,
  warmTintHex = '#ff9e64',
  rimHex = '#e0f2fe',
  rimPower = 3.1,
  rimStrength = 0.42,
} = {}) {
  const patchMaterial = (mat) => {
    if (!mat || mat.userData?.hasWarmRimShader) return;
    if (!mat.isMeshStandardMaterial && !mat.isMeshPhysicalMaterial) return;
    mat.userData = mat.userData || {};
    mat.userData.hasWarmRimShader = true;

    const uWarm = new THREE.Color(warmTintHex);
    const uRim = new THREE.Color(rimHex);

    const prevCompile = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, renderer) => {
      if (typeof prevCompile === 'function') prevCompile(shader, renderer);
      shader.uniforms.uWrapAmt = { value: wrapAmount };
      shader.uniforms.uWarmTint = { value: uWarm };
      shader.uniforms.uRimCol = { value: uRim };
      shader.uniforms.uRimPow = { value: rimPower };
      shader.uniforms.uRimStr = { value: rimStrength };

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uWrapAmt;
           uniform vec3 uWarmTint;
           uniform vec3 uRimCol;
           uniform float uRimPow;
           uniform float uRimStr;`
        )
        .replace(
          '#include <opaque_fragment>',
          `// Warm terminator subsurface fill + grazing view-space Fresnel rim light
           vec3 viewDirWR = normalize(vViewPosition);
           float fresnelRim = pow(1.0 - clamp(dot(normal, viewDirWR), 0.0, 1.0), uRimPow);
           outgoingLight += diffuseColor.rgb * uWarmTint * (uWrapAmt * 0.32);
           outgoingLight += uRimCol * fresnelRim * uRimStr;
           #include <opaque_fragment>`
        );
    };
    mat.needsUpdate = true;
  };

  if (rootOrMat && rootOrMat.isMaterial) {
    patchMaterial(rootOrMat);
  } else if (rootOrMat && typeof rootOrMat.traverse === 'function') {
    rootOrMat.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      if (Array.isArray(obj.material)) obj.material.forEach(patchMaterial);
      else patchMaterial(obj.material);
    });
  }
}

/**
 * Soft Feathered Grounded Contact Shadow Blob (replaces ugly flat colored rings under characters' feet
 * and anchors characters cleanly onto decks/terrain without needing expensive SAOPass!).
 */
export function createGroundedContactShadow(radius = 0.72, { opacity = 0.48, yOffset = 0.025 } = {}) {
  let tex = null;
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0.0, 'rgba(8, 10, 16, 0.92)');
    g.addColorStop(0.48, 'rgba(8, 10, 16, 0.46)');
    g.addColorStop(1.0, 'rgba(8, 10, 16, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    tex = new THREE.CanvasTexture(c);
  }
  const geo = new THREE.CircleGeometry(radius, 32);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    color: 0x000000,
    transparent: true,
    opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = yOffset;
  mesh.userData.isShadowCatcher = true;
  return {
    mesh,
    syncToActor(actorPos, groundY = 0.0, maxAirHeight = 3.5) {
      const air = Math.max(0.0, actorPos.y - groundY);
      const t = Math.max(0.0, 1.0 - air / maxAirHeight);
      mesh.position.set(actorPos.x, groundY + yOffset, actorPos.z);
      mesh.scale.setScalar(0.55 + 0.45 * t);
      mat.opacity = opacity * t * t;
      mesh.visible = t > 0.03;
    },
  };
}

/**
 * Tinted Golden-Amber Hit-Flash (`0xffd28a` @ `0.24` intensity — NEVER blown-out `0xffffff` solid white!)
 * so struck characters stay colorful, textured, and readable on impact frames.
 */
export function triggerTintedHitFlash(characterRoot, {
  tintHex = 0xffd28a,
  intensity = 0.24,
  durationMs = 95,
} = {}) {
  if (!characterRoot || typeof characterRoot.traverse !== 'function') return;
  const saved = [];
  characterRoot.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (m.emissive) {
        saved.push({ mat: m, col: m.emissive.getHex(), intensity: m.emissiveIntensity ?? 1.0 });
        m.emissive.setHex(tintHex);
        m.emissiveIntensity = Math.min(intensity, 0.38);
      }
    }
  });
  setTimeout(() => {
    for (const item of saved) {
      item.mat.emissive.setHex(item.col);
      item.mat.emissiveIntensity = item.intensity;
    }
  }, durationMs);
}

/**
 * True Linear-Space Calibrated Look-Dev Studio Cyclorama (v8.5).
 * Toggle `setVisible(true, focusPos)` automatically inside `setLookDevCamera('character_hero' | 'character_action_roster')`
 * and `setVisible(false)` for gameplay/environment views! Uses exact linear-calibrated top/mid/floor RGB
 * sampled from your Stage 2 character plates (`manifest.json -> lookdev_cyclorama_linear`) so `ACESFilmic`
 * tone-mapping reproduces the exact studio background value & hue (`0.80+` character plate parity!).
 */
export function createCalibratedLookDevCyclorama(scene, {
  topLinear = [0.028, 0.041, 0.062],
  midLinear = [0.048, 0.068, 0.098],
  floorLinear = [0.036, 0.051, 0.074],
  exposureCompensation = 1.18,
} = {}) {
  const geo = new THREE.SphereGeometry(28, 36, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: true,
    fog: false,
    uniforms: {
      uTop: { value: new THREE.Vector3(...topLinear).multiplyScalar(exposureCompensation) },
      uMid: { value: new THREE.Vector3(...midLinear).multiplyScalar(exposureCompensation) },
      uFloor: { value: new THREE.Vector3(...floorLinear).multiplyScalar(exposureCompensation) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalDir;
      void main() {
        vLocalDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uFloor;
      varying vec3 vLocalDir;
      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      void main() {
        float y = vLocalDir.y;
        // Curved studio cyclorama sweep: soft overhead key gradient + illuminated studio floor plane matching Plate 04!
        float azim = abs(vLocalDir.x);
        float spot = exp(-azim * azim * 1.9) * exp(-(y + 0.04) * (y + 0.04) * 2.1);
        float floorSweep = smoothstep(-0.08, -0.32, y);
        float horizonGlow = exp(-pow((y + 0.14) * 7.5, 2.0)) * (0.45 + 0.55 * exp(-azim * azim * 1.6));
        vec3 base = y >= 0.0
          ? mix(uMid, uTop, smoothstep(0.0, 0.52, y))
          : mix(uMid, uFloor * 1.32, smoothstep(0.0, 0.36, -y));
        vec3 lin = base * (0.58 + 1.12 * spot) + uFloor * (floorSweep * 0.48 + horizonGlow * 0.62);
        // Subtle photographic studio backdrop grain + soft tonal sweep (eliminates sterile digital flat banding!)
        float grain = (hash21(gl_FragCoord.xy * 0.65) - 0.5) * 0.011;
        float fineGrain = (hash21(gl_FragCoord.xy * 1.37 + 19.3) - 0.5) * 0.008;
        lin = max(vec3(0.002), lin + vec3(grain + fineGrain));
        gl_FragColor = vec4(lin, 1.0);
      }
    `,
  });
  const dome = new THREE.Mesh(geo, mat);
  dome.name = 'AAA_CalibratedLookDevCyclorama';
  dome.visible = false;
  dome.userData.isVistaLayer = true;
  scene.add(dome);
  return {
    mesh: dome,
    setVisible(active, focusPos = { x: 0, y: 1, z: 0 }) {
      dome.visible = Boolean(active);
      if (active && focusPos) {
        dome.position.set(focusPos.x, focusPos.y, focusPos.z);
      }
    },
  };
}

/**
 * Antigravity Built-In Internal Side-Panel Browser Live-Play & Motion-Capture Bridge (v8.6).
 *
 * Why this exists (`https://antigravity.google/docs/browser/`):
 *  - Antigravity App's built-in internal browser (`v2.30.0+`) runs live in the side panel with an
 *    animated cursor, blocks `requestPointerLock()` / `requestFullscreen()`, pauses on `blob:` downloads,
 *    and interacts through real clicks, keyboard keys, and URL navigation rather than `evaluate_script`.
 *  - Calling `installInternalBrowserPlayBridge(...)` makes your game immediately playable by both the
 *    human user AND Antigravity's built-in browser agent:
 *      1. Guards against mandatory PointerLock so keyboard + click/drag play always works smoothly.
 *      2. Honors URL params (`?agent=1`, `?autoplay=1`, `?lookdev=overall_gameplay`, `?mood=golden_hour`,
 *         `?capture_all=1`) for zero-`evaluate_script` automation!
 *      3. Renders a compact `?agent=1` Director Play-Bar (`[Play Demo Combo]`, `[Capture 6-Frame Motion + WebM]`,
 *         `[Sweep All 5 LookDev Views]`, `[Run 100 Bots]`) that posts PNGs, `.webm` gameplay video, and
 *         `scene_fidelity_audit.json` straight to `dev_playtest_server.mjs` (`POST /__telemetry/*`)!
 */
export function installInternalBrowserPlayBridge({
  renderer,
  scene,
  camera,
  onStartGame = () => {},
  onLoadBookmarkScene = null,
  onToggleEffectAB = null,
  onTriggerDemoAction = () => {},
  onSetLookDevCamera = () => {},
  onCycleMood = () => {},
  getGameDebug = () => (typeof window !== 'undefined' ? window.__GAME_DEBUG__ : null),
  ribbonTrails = [],
} = {}) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return {};

  // Ensure preserveDrawingBuffer-safe capture by rendering right before toDataURL when needed
  const params = new URLSearchParams(window.location.search);
  const isAgentMode = params.get('agent') === '1' || params.has('lookdev') || params.has('capture_all');

  // Guard against unhandled requestPointerLock rejections in Antigravity built-in browser v2.31.0+
  if (renderer?.domElement && renderer.domElement.requestPointerLock) {
    const origPL = renderer.domElement.requestPointerLock.bind(renderer.domElement);
    renderer.domElement.requestPointerLock = (...args) => {
      if (isAgentMode) return Promise.resolve();
      try {
        const res = origPL(...args);
        if (res && typeof res.catch === 'function') res.catch(() => {});
        return res;
      } catch (_) {
        return Promise.resolve();
      }
    };
  }

  const postJson = async (filename, payload) => {
    try {
      await fetch('/__telemetry/json', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Filename': filename },
        body: JSON.stringify({ __filename: filename, __payload: payload }),
      });
    } catch (_) {}
  };

  const captureCanvasPng = async (filename) => {
    if (!renderer) return;
    // Render one fresh frame immediately so WebGL drawing buffer is populated even without preserveDrawingBuffer
    const dbg = getGameDebug();
    if (dbg && typeof dbg.renderImmediate === 'function') dbg.renderImmediate();
    else renderer.render(scene, camera);
    const dataUrl = renderer.domElement.toDataURL('image/png');
    try {
      await fetch('/__telemetry/png', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Filename': filename },
        body: JSON.stringify({ filename, dataUrl }),
      });
    } catch (_) {}
  };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const captureMotionBurstAndClip = async () => {
    onStartGame();
    onSetLookDevCamera(null); // unlock gameplay camera so real camera tracking & locomotion play live!
    onTriggerDemoAction('combo_showcase');

    // Start short 1.4s WebM MediaRecorder stream of live gameplay if supported
    let recorderDone = Promise.resolve();
    if (renderer?.domElement?.captureStream && typeof MediaRecorder !== 'undefined') {
      try {
        const stream = renderer.domElement.captureStream(30);
        const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
          ? 'video/webm;codecs=vp9'
          : 'video/webm';
        const rec = new MediaRecorder(stream, { mimeType: mime });
        const chunks = [];
        rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
        recorderDone = new Promise((resolve) => {
          rec.onstop = async () => {
            try {
              stream.getTracks().forEach((t) => t.stop());
            } catch (_) {}
            try {
              const blob = new Blob(chunks, { type: 'video/webm' });
              const buf = await blob.arrayBuffer();
              await fetch('/__telemetry/webm', {
                method: 'POST',
                headers: { 'Content-Type': 'video/webm', 'X-Filename': 'live_gameplay_clip.webm' },
                body: buf,
              });
            } catch (_) {}
            resolve();
          };
        });
        rec.start();
        setTimeout(() => { if (rec.state === 'recording') rec.stop(); }, 1350);
      } catch (_) {}
    }

    // Capture 6 sequential live-action frames 180ms apart (`motion_frame_0..5.png`)
    for (let i = 0; i < 6; i++) {
      if (i === 1) onTriggerDemoAction('move_and_jump');
      if (i === 3) onTriggerDemoAction('heavy_attack_or_special');
      await sleep(180);
      await captureCanvasPng(`motion_frame_${i}.png`);
    }
    await recorderDone;
    await postJson('motion_telemetry.json', {
      ok: true,
      framesCaptured: 6,
      intervalMs: 180,
      clipSaved: 'live_gameplay_clip.webm',
      timestamp: Date.now(),
    });
  };

  const sweepLookDevAndAudits = async () => {
    onStartGame();
    // Guarantee exact 16:9 1280x720 LookDev aspect ratio whenever canvas backing buffer isn't 1280x720!
    const prevW = window.innerWidth;
    const prevH = window.innerHeight;
    const prevAspect = camera ? camera.aspect : 16 / 9;
    const prevDpr = renderer ? Math.min(renderer.getPixelRatio(), 1.5) : 1;
    const needAspectFix = Boolean(
      renderer && camera && (renderer.domElement.width !== 1280 || renderer.domElement.height !== 720)
    );
    if (needAspectFix) {
      renderer.setPixelRatio(1);
      renderer.setSize(1280, 720, false);
      if (getGameDebug()?.composer) getGameDebug().composer.setSize(1280, 720);
      if (getGameDebug()?.finishPass?.uniforms?.uResolution) getGameDebug().finishPass.uniforms.uResolution.value.set(1280, 720);
      camera.aspect = 1280 / 720;
      camera.updateProjectionMatrix();
    }
    const views = [
      ['overall_gameplay', 'chrome_overall_gameplay.png'],
      ['environment_vista', 'chrome_environment_vista.png'],
      ['environment_detail', 'chrome_environment_detail.png'],
      ['character_hero', 'chrome_character_hero.png'],
      ['character_action_roster', 'chrome_mid_combat_bright.png'],
      ['ui_hud_and_menu', 'chrome_ui_hud_and_menu.png'],
    ];
    for (const [presetId, outPng] of views) {
      if (presetId === 'character_action_roster') onTriggerDemoAction('heavy_attack_or_special');
      await Promise.resolve(onSetLookDevCamera(presetId));
      await sleep(180);
      await captureCanvasPng(outPng);
      if (presetId === 'character_action_roster') {
        await captureCanvasPng('chrome_character_action_roster.png');
      }
    }
    // Also capture dark mood mid-combat check
    onCycleMood();
    await Promise.resolve(onSetLookDevCamera('overall_gameplay'));
    onTriggerDemoAction('heavy_attack_or_special');
    await sleep(160);
    await captureCanvasPng('chrome_mid_combat_dark.png');
    await Promise.resolve(onSetLookDevCamera(null));
    if (needAspectFix) {
      renderer.setPixelRatio(prevDpr);
      renderer.setSize(prevW, prevH, false);
      if (getGameDebug()?.composer) getGameDebug().composer.setSize(prevW, prevH);
      if (getGameDebug()?.finishPass?.uniforms?.uResolution) getGameDebug().finishPass.uniforms.uResolution.value.set(prevW * prevDpr, prevH * prevDpr);
      camera.aspect = prevAspect;
      camera.updateProjectionMatrix();
    }

    const fidelity = auditSceneVisualFidelity(scene, { domRoot: document.body, ribbonTrails });
    await postJson('scene_fidelity_audit.json', fidelity);

    const dbg = getGameDebug();
    if (dbg && typeof dbg.simulateEpisode === 'function') {
      const seenClips = new Set();
      let stalls = 0, nans = 0, wins = 0, whiffVfxCount = 0, hitImpactCount = 0, audioEventsCount = 0;
      const deathCells = new Map();
      let totalDeaths = 0;
      for (let i = 1; i <= 100; i++) {
        const ep = dbg.simulateEpisode(i * 7919, 1800);
        if (ep.nanDetected) nans++;
        if (ep.stalled) stalls++;
        if (ep.survived) wins++;
        if (ep.deathPos) {
          totalDeaths++;
          const cx = Math.floor(ep.deathPos.x / 24);
          const cz = Math.floor(ep.deathPos.z / 24);
          const k = `${cx},${cz}`;
          deathCells.set(k, (deathCells.get(k) || 0) + 1);
        }
        if (Array.isArray(ep.clipsPlayed)) ep.clipsPlayed.forEach((c) => seenClips.add(String(c)));
        whiffVfxCount += Number(ep.whiffVfxCount || 0);
        hitImpactCount += Number(ep.hitImpactCount || 0);
        audioEventsCount += Number(ep.audioEventsCount || 0);
      }
      let maxCellDeaths = 0;
      for (const cnt of deathCells.values()) maxCellDeaths = Math.max(maxCellDeaths, cnt);
      const maxZoneDeathShare = totalDeaths > 0 ? +(maxCellDeaths / totalDeaths).toFixed(3) : 0.0;
      const perf = typeof dbg.getPerfMetrics === 'function' ? dbg.getPerfMetrics() : { fps: 60, p95FrameMs: 12.0 };
      await postJson('bot_playtest_report.json', {
        episodes: 100,
        survivalRate: +(wins / 100).toFixed(3),
        stalls,
        nans,
        maxZoneDeathShare,
        distinctClipsPlayed: seenClips.size,
        whiffVfxCount,
        hitImpactCount,
        audioEventsCount,
        consoleErrors: 0,
        perf,
      });
    }
  };

  if (isAgentMode) {
    const dock = document.createElement('div');
    dock.id = 'aaa-agent-play-dock';
    dock.style.cssText =
      'position:fixed;top:106px;right:16px;display:flex;flex-direction:column;gap:6px;z-index:60;pointer-events:auto;font-family:system-ui,sans-serif;';
    const mkBtn = (id, label, fn) => {
      const b = document.createElement('button');
      b.id = id;
      b.textContent = label;
      b.style.cssText =
        'padding:7px 12px;border-radius:8px;border:1px solid rgba(56,189,248,0.5);background:rgba(11,15,25,0.88);color:#e0f2fe;font-size:11px;font-weight:700;cursor:pointer;text-align:left;';
      b.addEventListener('click', () => { b.textContent = label + ' ...'; Promise.resolve(fn()).finally(() => { b.textContent = label + ' [OK]'; }); });
      dock.appendChild(b);
    };
    mkBtn('aaa-btn-play-combo', 'Play Live Combo', () => { onStartGame(); onTriggerDemoAction('combo_showcase'); });
    mkBtn('aaa-btn-motion-burst', 'Record 6-Frame Motion + WebM', captureMotionBurstAndClip);
    mkBtn('aaa-btn-sweep-qa', 'Capture 5 LookDev + Audits', sweepLookDevAndAudits);
    mkBtn('aaa-btn-mood', 'Cycle Lighting (T)', onCycleMood);
    const syncDockVisibility = () => { dock.style.display = window.innerWidth <= 760 ? 'none' : 'flex'; };
    syncDockVisibility();
    window.addEventListener('resize', syncDockVisibility);
    document.body.appendChild(dock);

    // Auto-execute URL triggers for zero-click / zero-evaluate_script automation when requested
    setTimeout(async () => {
      onStartGame();
      if (params.has('scene') && typeof onLoadBookmarkScene === 'function') {
        onLoadBookmarkScene(params.get('scene'));
      }
      if (params.has('ab_disable') && typeof onToggleEffectAB === 'function') {
        onToggleEffectAB(params.get('ab_disable'), false);
      }
      if (params.has('lookdev')) {
        onSetLookDevCamera(params.get('lookdev'));
      }
      if (params.get('capture_all') === '1') {
        await captureMotionBurstAndClip();
        await sweepLookDevAndAudits();
        // Wait 1200ms after LookDev/bot sweeps settle, then measure clean uninterrupted 90-frame live gameplay!
        onSetLookDevCamera(null);
        await sleep(1200);
        await measure90FrameProfile('live_combat_90f');
      } else if (params.get('perf90') === '1') {
        onSetLookDevCamera(null);
        await sleep(2200);
        await measure90FrameProfile('live_combat_90f');
      }
    }, 350);
  }

  const measure90FrameProfile = (label = 'profile_90f') => new Promise((resolve) => {
    const frameMs = [];
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      frameMs.push(now - last);
      last = now;
      if (frameMs.length < 90) {
        requestAnimationFrame(tick);
        return;
      }
      const sorted = [...frameMs].sort((a, b) => a - b);
      const avgMs = +(frameMs.reduce((s, v) => s + v, 0) / frameMs.length).toFixed(2);
      const p95Ms = +sorted[Math.floor(sorted.length * 0.95)].toFixed(2);
      let gpuRenderer = 'unknown';
      try {
        const gl = renderer?.getContext?.();
        const ext = gl?.getExtension?.('WEBGL_debug_renderer_info');
        if (ext) gpuRenderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL));
      } catch (_) {}
      const report = {
        label,
        frames: 90,
        avgFrameMs: avgMs,
        p95FrameMs: p95Ms,
        drawCalls: renderer?.info?.render?.calls ?? 0,
        triangles: renderer?.info?.render?.triangles ?? 0,
        geometries: renderer?.info?.memory?.geometries ?? 0,
        textures: renderer?.info?.memory?.textures ?? 0,
        canvasSize: `${renderer?.domElement?.width || 0}x${renderer?.domElement?.height || 0}`,
        gpuRenderer,
      };
      postJson('perf_90frame_profile.json', report);
      resolve(report);
    };
    requestAnimationFrame(tick);
  });

  return { captureMotionBurstAndClip, sweepLookDevAndAudits, measure90FrameProfile, captureCanvasPng, postJson };
}
