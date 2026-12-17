/**
 * DRAGON BALL Z: SPARKING HORIZON — Custom GLSL Volumetric Shaders,
 * Signature Special Projectile Pools, Air-Warp Shockwaves, Velocity Sparks,
 * Scorched Beam/Skid Trenches & Photosensitivity-Safe Impact Speed-Lines.
 *
 * CRITICAL INVARIANTS:
 *  - Every procedural/VFX mesh sets `userData.isVFX = true`, `castShadow = false`,
 *    `receiveShadow = false`, and `depthWrite: false` on additive/transparent shaders
 *    (except the Death Ball void-black singularity inner core which uses `depthWrite: true`
 *    and is explicitly tagged `userData.isVFX = true`).
 *  - Zero per-frame `new THREE.*` allocations inside `update()` or `spawn()` loops.
 */

import * as THREE from 'three';
import { SlashRibbonTrail } from './aaa_vfx_and_hud_kit.mjs';

function tagVfxTree(root) {
  root.traverse((o) => {
    o.userData.isVFX = true;
    o.castShadow = false;
    o.receiveShadow = false;
  });
}

// ---------------------------------------------------------------------------
// 1. True 360-Deg 3D Multi-Shell Volumetric Anime Flame Ki Aura
// ---------------------------------------------------------------------------
export function createVolumetric3DKiAuraRig(scene, softTex) {
  const group = new THREE.Group();
  group.name = 'AAA_DBZ_Volumetric3DKiAura';

  const makeShellMat = (phaseOffset, opacityScale, rimPower, bulgeScale) =>
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uOuterColor: { value: new THREE.Color('#ff8c00') },
        uInnerColor: { value: new THREE.Color('#fde047') },
        uIntensity: { value: 0.90 },
        uOpacityScale: { value: opacityScale },
        uPhase: { value: phaseOffset },
        uRimPower: { value: rimPower },
        uBulgeScale: { value: bulgeScale },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uPhase;
        uniform float uBulgeScale;
        varying vec2 vUv;
        varying vec3 vViewN;
        varying vec3 vViewDir;
        varying float vAngle;
        void main() {
          vUv = uv;
          vAngle = uv.x * 6.2831853;
          vec3 p = position;
          float h = clamp(uv.y, 0.0, 1.0);
          float tip = pow(h, 1.25);
          // Organic rising radial flame tongues around full 360-degree shell
          float waveA = sin(vAngle * 7.0 + uPhase * 6.2831853 + h * 9.0 - uTime * 17.0);
          float waveB = cos(vAngle * 13.0 - uPhase * 9.42 + h * 15.0 - uTime * 23.0);
          float disp = (waveA * 0.62 + waveB * 0.38) * uBulgeScale * (0.30 + tip * 0.95);
          p.x += normal.x * disp;
          p.z += normal.z * disp;
          // Taper upper crown spikes slightly inward with subtle flicker
          p.y += max(0.0, waveA) * 0.08 * tip;

          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vViewN = normalize(normalMatrix * normal);
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uOuterColor;
        uniform vec3 uInnerColor;
        uniform float uIntensity;
        uniform float uOpacityScale;
        uniform float uPhase;
        uniform float uRimPower;
        varying vec2 vUv;
        varying vec3 vViewN;
        varying vec3 vViewDir;
        varying float vAngle;

        float hash2(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.5);
          return fract(p.x * p.y);
        }

        // Seamless periodic noise along X (wraps cleanly at periodX so 360-deg cylinder has ZERO seam!)
        float vnoisePeriodic(vec2 p, float periodX) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float ix0 = mod(i.x, periodX);
          float ix1 = mod(i.x + 1.0, periodX);
          float a = hash2(vec2(ix0, i.y));
          float b = hash2(vec2(ix1, i.y));
          float c = hash2(vec2(ix0, i.y + 1.0));
          float d = hash2(vec2(ix1, i.y + 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        float ridgedFlame3D(float uWrap, float yCoord, float scroll, float phase) {
          float p1 = 10.0;
          float p2 = 20.0;
          float p3 = 36.0;
          float n1 = 1.0 - abs(vnoisePeriodic(vec2(uWrap * p1 + phase * 3.0, yCoord * 2.4 - scroll), p1) * 2.0 - 1.0);
          float n2 = 1.0 - abs(vnoisePeriodic(vec2(uWrap * p2 - phase * 5.0, yCoord * 5.1 - scroll * 1.48), p2) * 2.0 - 1.0);
          float n3 = 1.0 - abs(vnoisePeriodic(vec2(uWrap * p3 + phase * 7.0, yCoord * 8.6 - scroll * 2.05), p3) * 2.0 - 1.0);
          return pow(n1, 1.55) * 0.54 + pow(n2, 1.85) * 0.31 + pow(n3, 2.0) * 0.15;
        }

        void main() {
          float h = clamp(vUv.y, 0.0, 1.0);
          float scroll = uTime * 4.4 + uPhase * 6.5;
          float tongues = ridgedFlame3D(vUv.x, h, scroll, uPhase);
          float streaks = pow(clamp(tongues, 0.0, 1.0), 1.85);

          // View-space Fresnel center-cutout: keeps fighter face & torso 100% crisp & unwashed
          // while roaring fiery tongues wrap cleanly around every 360-deg & 6-DOF overhead/underneath angle!
          float ndv = abs(dot(normalize(vViewN), normalize(vViewDir)));
          float rim = pow(clamp(1.0 - ndv, 0.0, 1.0), uRimPower);
          float centerCutout = smoothstep(0.16, 0.54, rim);
          // Allow subtle flame crown tips above head & energetic foot base while keeping torso/face completely clear
          float crownBoost = smoothstep(0.74, 0.90, h) * 0.65;
          float baseBoost = smoothstep(0.18, 0.04, h) * 0.25;
          float shellVisibility = clamp(max(centerCutout, max(crownBoost, baseBoost)), 0.0, 1.0);

          // Feathered bottom & jagged spiky flame top cutoff (zero hard cylinder rim!)
          float bottomFade = smoothstep(0.0, 0.10, h);
          float topSpikes = smoothstep(0.98 - streaks * 0.36, 0.56, h);
          float verticalMask = bottomFade * topSpikes;

          float flameVal = shellVisibility * verticalMask * (0.10 + streaks * 1.62);
          // Crisp cel-stepped DBZ anime flame silhouette
          float celAlpha = smoothstep(0.30, 0.52, flameVal) * uOpacityScale;
          if (celAlpha <= 0.01) discard;

          float hotBand = smoothstep(0.56, 0.84, flameVal);
          vec3 col = mix(uOuterColor, uInnerColor, hotBand * 0.62) * uIntensity;
          gl_FragColor = vec4(min(col, vec3(0.95)), clamp(celAlpha, 0.0, 0.58));
        }
      `,
    });

  // Outer volumetric tapered open-ended flame shell
  const outerGeo = new THREE.CylinderGeometry(0.46, 0.90, 2.50, 28, 18, true);
  outerGeo.translate(0, 1.24, 0);
  const outerMat = makeShellMat(0.0, 0.44, 1.35, 0.095);
  const outerMesh = new THREE.Mesh(outerGeo, outerMat);
  outerMesh.name = 'AuraOuterShell3D';

  // Inner spiky counter-phased flame shell (adds rich volumetric depth from steep 6-DOF angles)
  const innerGeo = new THREE.CylinderGeometry(0.32, 0.68, 2.24, 24, 14, true);
  innerGeo.translate(0, 1.12, 0);
  const innerMat = makeShellMat(0.43, 0.28, 1.65, 0.075);
  const innerMesh = new THREE.Mesh(innerGeo, innerMat);
  innerMesh.name = 'AuraInnerShell3D';

  // Subtle upward crown flame collar so steep overhead cameras see fiery spikes instead of an empty tube hole
  const crownGeo = new THREE.CylinderGeometry(0.08, 0.44, 0.62, 20, 6, true);
  crownGeo.translate(0, 2.34, 0);
  const crownMat = makeShellMat(0.77, 0.30, 1.05, 0.065);
  const crownMesh = new THREE.Mesh(crownGeo, crownMat);
  crownMesh.name = 'AuraCrownShell3D';

  // Feathered radial ground glow accent
  const glowGeo = new THREE.PlaneGeometry(2.5, 2.5);
  glowGeo.rotateX(-Math.PI * 0.5);
  const glowMat = new THREE.MeshBasicMaterial({
    color: 0xff9e00,
    map: softTex,
    transparent: true,
    opacity: 0.18,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const groundGlow = new THREE.Mesh(glowGeo, glowMat);
  groundGlow.position.y = 0.04;
  groundGlow.name = 'AuraGroundGlow';

  group.add(outerMesh, innerMesh, crownMesh, groundGlow);
  tagVfxTree(group);
  group.visible = false;
  scene.add(group);

  return {
    group,
    setActive(active) {
      group.visible = Boolean(active);
    },
    setColors(innerHex, outerHex) {
      outerMat.uniforms.uInnerColor.value.set(innerHex);
      outerMat.uniforms.uOuterColor.value.set(outerHex);
      innerMat.uniforms.uInnerColor.value.set(innerHex);
      innerMat.uniforms.uOuterColor.value.set(outerHex);
      crownMat.uniforms.uInnerColor.value.set(innerHex);
      crownMat.uniforms.uOuterColor.value.set(outerHex);
      glowMat.color.set(outerHex);
    },
    update(dt, elapsedSec, intense = false, camera = null, fighterPos = null) {
      if (!group.visible) return;
      outerMat.uniforms.uTime.value = elapsedSec;
      innerMat.uniforms.uTime.value = elapsedSec * 1.18 + 1.3;
      crownMat.uniforms.uTime.value = elapsedSec * 1.28 + 2.1;

      const baseInt = intense ? 0.96 : 0.78;
      outerMat.uniforms.uIntensity.value = baseInt;
      innerMat.uniforms.uIntensity.value = intense ? 0.86 : 0.68;
      crownMat.uniforms.uIntensity.value = intense ? 0.88 : 0.70;

      if (fighterPos) {
        group.position.set(fighterPos.x, fighterPos.y, fighterPos.z);
      }

      // Gentle counter-rotation makes 3D volumetric flames swirl organically in 6-DOF flight
      outerMesh.rotation.y = elapsedSec * 0.55;
      innerMesh.rotation.y = -elapsedSec * 0.85;
      crownMesh.rotation.y = elapsedSec * 1.15;

      const pulse = 0.94 + 0.10 * Math.sin(elapsedSec * 16.0);
      groundGlow.scale.setScalar(pulse * (intense ? 1.14 : 0.88));
      glowMat.opacity = (intense ? 0.22 : 0.14) + 0.04 * Math.sin(elapsedSec * 16.0);
    },
  };
}

// ---------------------------------------------------------------------------
// 2. Pre-Allocated 16-Slot Signature Special & Projectile Shader Pool
// ---------------------------------------------------------------------------
export function createSignatureSpecialPool(scene, softTex, flareTex, slotCount = 16) {
  // Shared pre-allocated geometries across all 16 slots
  const spiritCoreGeo = new THREE.SphereGeometry(0.46, 20, 14);
  const spiritRingGeo = new THREE.TorusGeometry(0.76, 0.042, 8, 32);

  const bigBangCoreGeo = new THREE.SphereGeometry(0.56, 22, 16);
  const bigBangArcGeo = new THREE.TorusGeometry(0.69, 0.026, 6, 28);

  const hellzoneCoreGeo = new THREE.IcosahedronGeometry(0.34, 0);

  const deathSingularityGeo = new THREE.SphereGeometry(0.44, 20, 14);
  const deathCoronaGeo = new THREE.SphereGeometry(0.68, 24, 18);
  const deathMagmaRingGeo = new THREE.TorusGeometry(0.86, 0.072, 10, 34);

  const kiOrbGeo = new THREE.SphereGeometry(0.28, 16, 12);
  const lanceOuterGeo = new THREE.CylinderGeometry(0.068, 0.105, 3.8, 10, 1, true);
  lanceOuterGeo.rotateX(Math.PI * 0.5);
  const lanceInnerGeo = new THREE.CylinderGeometry(0.028, 0.042, 3.7, 8, 1, true);
  lanceInnerGeo.rotateX(Math.PI * 0.5);

  const haloGeo = new THREE.PlaneGeometry(1.85, 1.85);

  const slots = [];
  const ribbonTrails = [];

  // Scratch vectors (zero per-frame heap allocations!)
  const _lookVec = new THREE.Vector3();
  const _velDir = new THREE.Vector3();
  const _sideVec = new THREE.Vector3();
  const _basePos = new THREE.Vector3();
  const _tipPos = new THREE.Vector3();
  const _upRef = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i < slotCount; i++) {
    const root = new THREE.Group();
    root.name = `DBZ_SigSpecial_${i}`;

    // --- A. Spirit Sphere (Goku): counter-rotating cyan-white plasma vortex + 2 tilted orbital rings ---
    const spiritGrp = new THREE.Group();
    const spiritCoreMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color('#38bdf8') },
      },
      vertexShader: /* glsl */ `
        varying vec3 vN;
        varying vec3 vV;
        varying vec3 vPos;
        void main() {
          vPos = normalize(position);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uColor;
        varying vec3 vN;
        varying vec3 vV;
        varying vec3 vPos;
        void main() {
          float ang = atan(vPos.z, vPos.x);
          float swirlA = sin(ang * 6.0 + vPos.y * 10.0 - uTime * 11.0);
          float swirlB = cos(ang * 9.0 - vPos.y * 13.0 + uTime * 14.0);
          float vortex = smoothstep(-0.2, 0.85, swirlA * 0.55 + swirlB * 0.45);
          float ndv = abs(dot(normalize(vN), normalize(vV)));
          float rim = pow(1.0 - ndv, 1.65);
          vec3 col = mix(uColor, vec3(0.95, 0.99, 1.0), clamp(vortex * 0.55 + pow(ndv, 2.2) * 0.45, 0.0, 1.0));
          float a = clamp(0.45 + rim * 0.45 + vortex * 0.15, 0.0, 0.92);
          gl_FragColor = vec4(col, a);
        }
      `,
    });
    const spiritCore = new THREE.Mesh(spiritCoreGeo, spiritCoreMat);
    const spiritRingMat = new THREE.MeshBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const spiritRingA = new THREE.Mesh(spiritRingGeo, spiritRingMat);
    spiritRingA.rotation.set(0.62, 0.0, 0.42);
    const spiritRingB = new THREE.Mesh(spiritRingGeo, spiritRingMat);
    spiritRingB.rotation.set(-0.68, 0.0, -0.52);
    spiritGrp.add(spiritCore, spiritRingA, spiritRingB);

    // --- B. Big Bang Attack (Vegeta): turbulent cellular cobalt/gold plasma sphere + crackling arcs ---
    const bigBangGrp = new THREE.Group();
    const bigBangMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPrimary: { value: new THREE.Color('#2563eb') },
        uAccent: { value: new THREE.Color('#facc15') },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vN;
        varying vec3 vV;
        varying vec3 vLocal;
        void main() {
          vLocal = normalize(position);
          float pulse = sin(vLocal.x * 11.0 + uTime * 16.0) * cos(vLocal.y * 11.0 - uTime * 14.0) * sin(vLocal.z * 11.0 + uTime * 12.0);
          vec3 p = position + normal * (pulse * 0.045);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uPrimary;
        uniform vec3 uAccent;
        varying vec3 vN;
        varying vec3 vV;
        varying vec3 vLocal;
        void main() {
          // High-contrast cellular plasma veins
          vec3 q = vLocal * 4.5 + vec3(uTime * 1.8, -uTime * 2.2, uTime * 1.4);
          float c1 = abs(sin(q.x) * cos(q.y) + sin(q.y) * cos(q.z) + sin(q.z) * cos(q.x));
          float cell = smoothstep(0.18, 0.72, 1.0 - clamp(c1 * 0.65, 0.0, 1.0));
          float ndv = abs(dot(normalize(vN), normalize(vV)));
          float rim = pow(1.0 - ndv, 1.45);
          vec3 col = mix(uPrimary * 1.1, uAccent, clamp(cell * 0.72 + rim * 0.35, 0.0, 1.0));
          col = mix(col, vec3(1.0, 0.98, 0.90), smoothstep(0.75, 0.95, cell) * 0.55);
          float a = clamp(0.55 + rim * 0.38, 0.0, 0.94);
          gl_FragColor = vec4(min(col, vec3(1.12)), a);
        }
      `,
    });
    const bigBangCore = new THREE.Mesh(bigBangCoreGeo, bigBangMat);
    const bigBangArcMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color('#fde047') },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          float jag = sin(uv.x * 48.0 + uTime * 42.0) * 0.045;
          vec3 p = position + normal * jag;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uColor;
        varying vec2 vUv;
        void main() {
          float bolt = smoothstep(0.25, 0.85, abs(sin(vUv.x * 24.0 - uTime * 30.0)));
          if (bolt < 0.15) discard;
          gl_FragColor = vec4(mix(uColor, vec3(1.0), bolt * 0.45), bolt * 0.92);
        }
      `,
    });
    const bigBangArcA = new THREE.Mesh(bigBangArcGeo, bigBangArcMat);
    const bigBangArcB = new THREE.Mesh(bigBangArcGeo, bigBangArcMat);
    bigBangArcB.rotation.set(1.1, 0.5, 0.8);
    bigBangGrp.add(bigBangCore, bigBangArcA, bigBangArcB);

    // --- C. Hellzone Orb (Piccolo): faceted emerald-gold core + dedicated SlashRibbonTrail comet tail ---
    const hellzoneGrp = new THREE.Group();
    const hellzoneMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          float ndv = abs(dot(normalize(vN), normalize(vV)));
          float rim = pow(1.0 - ndv, 1.35);
          float pulse = 0.5 + 0.5 * sin(uTime * 18.0);
          vec3 emerald = vec3(0.08, 0.88, 0.56);
          vec3 gold = vec3(0.99, 0.88, 0.28);
          vec3 col = mix(emerald, gold, smoothstep(0.35, 0.78, rim) * 0.75 + pulse * 0.15);
          gl_FragColor = vec4(col, clamp(0.62 + rim * 0.34, 0.0, 0.95));
        }
      `,
    });
    const hellzoneCore = new THREE.Mesh(hellzoneCoreGeo, hellzoneMat);
    hellzoneGrp.add(hellzoneCore);
    const hellzoneTrail = new SlashRibbonTrail(scene, {
      controlPoints: 10,
      renderSegments: 48,
      hex: '#34d399',
      edgeHex: '#fef08a',
    });
    ribbonTrails.push(hellzoneTrail);

    // --- D. Death Ball (Frieza): opaque void-black singularity + crimson-orange solar prominence corona + equatorial magma ring ---
    const deathGrp = new THREE.Group();
    const deathSingularityMat = new THREE.MeshBasicMaterial({
      color: 0x050108,
      transparent: false,
      depthWrite: true,
    });
    const deathSingularity = new THREE.Mesh(deathSingularityGeo, deathSingularityMat);
    deathSingularity.name = `DeathBallSingularity_${i}`;

    const deathCoronaMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vN;
        varying vec3 vV;
        varying vec3 vLocal;
        void main() {
          vLocal = normalize(position);
          float prom = sin(vLocal.x * 10.0 + uTime * 10.0) * sin(vLocal.y * 9.0 - uTime * 12.0) * cos(vLocal.z * 10.0 + uTime * 8.0);
          vec3 p = position + normal * (prom * 0.085);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vN;
        varying vec3 vV;
        varying vec3 vLocal;
        void main() {
          float ndv = abs(dot(normalize(vN), normalize(vV)));
          float rim = pow(1.0 - ndv, 1.75);
          float flare = 0.5 + 0.5 * sin(atan(vLocal.z, vLocal.x) * 12.0 + vLocal.y * 8.0 - uTime * 14.0);
          // Keep interior transparent so void-black singularity sphere reads razor-dark inside!
          float shell = smoothstep(0.18, 0.72, rim) * (0.55 + flare * 0.65);
          if (shell <= 0.02) discard;
          vec3 crimson = vec3(0.95, 0.14, 0.30);
          vec3 magma = vec3(1.0, 0.54, 0.12);
          vec3 col = mix(crimson, magma, smoothstep(0.35, 0.82, flare * rim));
          gl_FragColor = vec4(col, clamp(shell * 0.88, 0.0, 0.88));
        }
      `,
    });
    const deathCorona = new THREE.Mesh(deathCoronaGeo, deathCoronaMat);

    const deathMagmaRingMat = new THREE.ShaderMaterial({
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
          float bands = 0.5 + 0.5 * sin(vUv.x * 37.699 - uTime * 16.0);
          vec3 col = mix(vec3(0.96, 0.18, 0.34), vec3(1.0, 0.72, 0.18), smoothstep(0.3, 0.85, bands));
          gl_FragColor = vec4(col, 0.45 + bands * 0.40);
        }
      `,
    });
    const deathMagmaRing = new THREE.Mesh(deathMagmaRingGeo, deathMagmaRingMat);
    deathMagmaRing.rotation.set(1.25, 0.25, 0.0);
    deathGrp.add(deathSingularity, deathCorona, deathMagmaRing);

    // --- E. Death Beam Lance & Cel-Stepped Ki Orb ---
    const lanceGrp = new THREE.Group();
    const lanceOuterMat = new THREE.MeshBasicMaterial({
      color: 0xf43f5e,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const lanceInnerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    lanceGrp.add(new THREE.Mesh(lanceOuterGeo, lanceOuterMat), new THREE.Mesh(lanceInnerGeo, lanceInnerMat));

    const kiOrbMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color('#38bdf8') },
      },
      vertexShader: /* glsl */ `
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          float ndv = abs(dot(normalize(vN), normalize(vV)));
          float core = smoothstep(0.55, 0.82, ndv);
          vec3 col = mix(uColor, vec3(1.0, 0.98, 0.92), core * 0.85);
          gl_FragColor = vec4(col, clamp(0.42 + ndv * 0.56, 0.0, 0.96));
        }
      `,
    });
    const kiOrbMesh = new THREE.Mesh(kiOrbGeo, kiOrbMat);

    // Shared star flare halo billboard
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      map: flareTex,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const haloMesh = new THREE.Mesh(haloGeo, haloMat);

    root.add(spiritGrp, bigBangGrp, hellzoneGrp, deathGrp, lanceGrp, kiOrbMesh, haloMesh);
    tagVfxTree(root);
    root.visible = false;
    scene.add(root);

    slots.push({
      root,
      spiritGrp,
      spiritCoreMat,
      spiritRingA,
      spiritRingB,
      bigBangGrp,
      bigBangMat,
      bigBangArcMat,
      bigBangArcA,
      bigBangArcB,
      hellzoneGrp,
      hellzoneMat,
      hellzoneCore,
      hellzoneTrail,
      deathGrp,
      deathCoronaMat,
      deathMagmaRingMat,
      deathMagmaRing,
      lanceGrp,
      lanceOuterMat,
      kiOrbMesh,
      kiOrbMat,
      haloMesh,
      haloMat,
      trackedId: null,
    });
  }

  return {
    slots,
    ribbonTrails,
    clear() {
      for (let i = 0; i < slots.length; i++) {
        const s = slots[i];
        s.root.visible = false;
        s.trackedId = null;
        s.hellzoneTrail.pushSample(_basePos.set(0, -999, 0), _tipPos.set(0, -999, 0), false);
      }
    },
    /**
     * Syncs up to `slotCount` projectiles into signature GPU shader visuals.
     * Returns the count of projectiles consumed (prioritizes signature specials first).
     */
    sync(projectiles, dt, elapsedSec, camera = null) {
      const total = projectiles ? projectiles.length : 0;
      // Assign up to slotCount projectiles without allocations:
      // first pass signature specials, second pass regular ki_orb / death_beam
      let used = 0;
      const assignProjectile = (p, idx) => {
        const s = slots[idx];
        const kind = p.kind || 'ki_orb';
        const colHex = p.colorHex || '#38bdf8';

        // Reset hellzone comet ribbon if this slot changed projectile identity or kind
        if (s.trackedId !== p.id || kind !== 'hellzone_orb') {
          s.hellzoneTrail.pushSample(_basePos.set(0, -999, 0), _tipPos.set(0, -999, 0), false);
          s.trackedId = p.id ?? idx;
        }

        s.root.visible = true;
        s.root.position.set(p.pos.x, p.pos.y, p.pos.z);

        const isSpirit = kind === 'spirit_sphere';
        const isBigBang = kind === 'big_bang';
        const isHellzone = kind === 'hellzone_orb';
        const isDeathBall = kind === 'death_ball';
        const isDeathBeam = kind === 'death_beam';
        const isKiOrb = !isSpirit && !isBigBang && !isHellzone && !isDeathBall && !isDeathBeam;

        s.spiritGrp.visible = isSpirit;
        s.bigBangGrp.visible = isBigBang;
        s.hellzoneGrp.visible = isHellzone;
        s.deathGrp.visible = isDeathBall;
        s.lanceGrp.visible = isDeathBeam;
        s.kiOrbMesh.visible = isKiOrb;

        s.haloMat.color.set(colHex);
        if (camera) s.haloMesh.lookAt(camera.position);
        s.haloMesh.rotation.z = elapsedSec * 9.5 + idx;

        const pulse = 0.94 + Math.sin(elapsedSec * 26.0 + idx) * 0.10;

        if (isSpirit) {
          s.root.rotation.set(0, 0, 0);
          s.root.scale.setScalar(1.95 * pulse);
          s.spiritCoreMat.uniforms.uTime.value = elapsedSec;
          s.spiritCoreMat.uniforms.uColor.value.set(colHex);
          s.spiritRingA.rotation.y = elapsedSec * 7.2;
          s.spiritRingA.rotation.x = 0.62 + Math.sin(elapsedSec * 3.1) * 0.2;
          s.spiritRingB.rotation.y = -elapsedSec * 8.4;
          s.spiritRingB.rotation.z = -0.52 + Math.cos(elapsedSec * 2.9) * 0.2;
          s.haloMesh.scale.setScalar(1.25);
          s.haloMat.opacity = 0.80;
        } else if (isBigBang) {
          s.root.rotation.set(0, 0, 0);
          s.root.scale.setScalar(2.15 * pulse);
          s.bigBangMat.uniforms.uTime.value = elapsedSec;
          s.bigBangMat.uniforms.uPrimary.value.set(colHex);
          s.bigBangArcMat.uniforms.uTime.value = elapsedSec;
          s.bigBangArcA.rotation.set(elapsedSec * 6.5, elapsedSec * 4.2, 0.4);
          s.bigBangArcB.rotation.set(-elapsedSec * 5.2, 0.7, elapsedSec * 7.8);
          s.haloMesh.scale.setScalar(1.38);
          s.haloMat.opacity = 0.85;
        } else if (isHellzone) {
          s.root.rotation.set(0, 0, 0);
          s.root.scale.setScalar(1.38 * pulse);
          s.hellzoneMat.uniforms.uTime.value = elapsedSec;
          s.hellzoneCore.rotation.set(elapsedSec * 5.0 + idx, elapsedSec * 6.2, 0);
          s.haloMesh.scale.setScalar(1.05);
          s.haloMat.opacity = 0.82;

          // Comet ribbon trail streaks dramatically when hellzone_orb converges inward!
          const vx = p.vel?.x || 0;
          const vy = p.vel?.y || 0;
          const vz = p.vel?.z || 0;
          const spd = Math.hypot(vx, vy, vz);
          if (spd > 1.5) {
            _velDir.set(vx / spd, vy / spd, vz / spd);
            _sideVec.crossVectors(_velDir, _upRef);
            if (_sideVec.lengthSq() < 1e-4) _sideVec.set(1, 0, 0);
            else _sideVec.normalize();
            const converging = (p.ageTicks || 0) >= (p.hoverTicks || 24) || spd >= 32.0;
            const halfW = converging ? 0.36 : 0.16;
            _basePos.set(
              p.pos.x - _sideVec.x * halfW,
              p.pos.y - _sideVec.y * halfW,
              p.pos.z - _sideVec.z * halfW
            );
            _tipPos.set(
              p.pos.x + _sideVec.x * halfW,
              p.pos.y + _sideVec.y * halfW,
              p.pos.z + _sideVec.z * halfW
            );
            s.hellzoneTrail.pushSample(_basePos, _tipPos, true);
          }
        } else if (isDeathBall) {
          s.root.rotation.set(0, 0, 0);
          s.root.scale.setScalar(3.35 * (0.96 + Math.sin(elapsedSec * 18.0) * 0.06));
          s.deathCoronaMat.uniforms.uTime.value = elapsedSec;
          s.deathMagmaRingMat.uniforms.uTime.value = elapsedSec;
          s.deathMagmaRing.rotation.z = elapsedSec * 4.5;
          s.deathMagmaRing.rotation.y = Math.sin(elapsedSec * 1.9) * 0.35;
          s.haloMesh.scale.setScalar(1.45);
          s.haloMat.opacity = 0.65;
        } else if (isDeathBeam) {
          s.root.scale.set(1.0, 1.0, 1.0);
          _lookVec.set(p.pos.x + (p.vel?.x || 0), p.pos.y + (p.vel?.y || 0), p.pos.z + (p.vel?.z || 1));
          s.root.lookAt(_lookVec);
          s.lanceOuterMat.color.set(colHex);
          s.haloMesh.scale.setScalar(0.95);
          s.haloMat.opacity = 0.92;
        } else {
          s.root.rotation.set(0, 0, 0);
          s.root.scale.setScalar(0.96 * pulse);
          s.kiOrbMat.uniforms.uColor.value.set(colHex);
          s.haloMesh.scale.setScalar(0.86);
          s.haloMat.opacity = 0.88;
        }
      };

      // Pass 1: priority signature specials
      for (let i = 0; i < total && used < slotCount; i++) {
        const p = projectiles[i];
        const k = p.kind || 'ki_orb';
        if (k === 'spirit_sphere' || k === 'big_bang' || k === 'hellzone_orb' || k === 'death_ball') {
          assignProjectile(p, used++);
        }
      }
      // Pass 2: regular ki_orb & death_beam up to slotCount
      for (let i = 0; i < total && used < slotCount; i++) {
        const p = projectiles[i];
        const k = p.kind || 'ki_orb';
        if (k !== 'spirit_sphere' && k !== 'big_bang' && k !== 'hellzone_orb' && k !== 'death_ball') {
          assignProjectile(p, used++);
        }
      }
      // Hide unused slots
      for (let i = used; i < slotCount; i++) {
        const s = slots[i];
        if (s.root.visible) {
          s.root.visible = false;
          s.trackedId = null;
          s.hellzoneTrail.pushSample(_basePos.set(0, -999, 0), _tipPos.set(0, -999, 0), false);
        }
      }
      return used;
    },
  };
}

// ---------------------------------------------------------------------------
// 3. Expanding 3D Sonic-Boom Air-Warp Refraction Shockwave Pool
// ---------------------------------------------------------------------------
export function createRefractionShockwavePool(scene, count = 10) {
  const sphereGeo = new THREE.SphereGeometry(1.0, 22, 14);
  const coneGeo = new THREE.ConeGeometry(1.05, 1.45, 24, 1, true);
  // Orient cone so apex points along +Z (forward travel dir) and skirt trails behind!
  coneGeo.rotateX(Math.PI * 0.5);
  coneGeo.translate(0, 0, -0.45);

  const items = [];
  const _lookTarget = new THREE.Vector3();

  for (let i = 0; i < count; i++) {
    const grp = new THREE.Group();
    grp.name = `DBZ_AirWarp_${i}`;

    const sphereMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color('#7dd3fc') },
        uOpacity: { value: 0.0 },
        uProgress: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        uniform float uProgress;
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          float ndv = abs(dot(normalize(vN), normalize(vV)));
          float rim = pow(1.0 - ndv, 2.35);
          // Crisp double sonic pressure wave + subtle chromatic edge fringe
          float bandOuter = smoothstep(0.45, 0.85, rim);
          float bandInner = smoothstep(0.18, 0.32, rim) * smoothstep(0.48, 0.34, rim) * 0.65;
          float wave = bandOuter + bandInner;
          if (wave * uOpacity <= 0.01) discard;
          vec3 chroma = vec3(
            uColor.r * (0.95 + 0.25 * bandOuter),
            uColor.g * (0.92 + 0.18 * bandInner),
            min(1.0, uColor.b + 0.28 * bandOuter)
          );
          vec3 col = mix(chroma, vec3(0.98, 0.99, 1.0), bandOuter * 0.42);
          gl_FragColor = vec4(col, clamp(wave * uOpacity * 0.72, 0.0, 0.72));
        }
      `,
    });
    const sphereMesh = new THREE.Mesh(sphereGeo, sphereMat);

    const coneMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color('#bae6fd') },
        uOpacity: { value: 0.0 },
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
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          // Crisp anime Mach cone ring concentrated near leading edge, feathering cleanly to tail
          float ring = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.62, vUv.y);
          float streaks = 0.72 + 0.28 * sin(vUv.x * 50.265);
          float a = ring * streaks * uOpacity * 0.68;
          if (a <= 0.01) discard;
          gl_FragColor = vec4(mix(uColor, vec3(1.0), ring * 0.45), a);
        }
      `,
    });
    const coneMesh = new THREE.Mesh(coneGeo, coneMat);
    coneMesh.visible = false;

    grp.add(sphereMesh, coneMesh);
    tagVfxTree(grp);
    grp.visible = false;
    scene.add(grp);

    items.push({
      grp,
      sphereMesh,
      sphereMat,
      coneMesh,
      coneMat,
      age: 0,
      maxAge: 0.34,
      maxRadius: 6.5,
      machCone: false,
      active: false,
    });
  }

  let cursor = 0;

  return {
    spawn(pos, { hex = '#7dd3fc', dir = null, maxRadius = 6.5, durationSec = 0.34, machCone = false } = {}) {
      if (!pos) return;
      const it = items[cursor];
      cursor = (cursor + 1) % items.length;
      it.active = true;
      it.age = 0;
      it.maxAge = Math.max(0.10, durationSec);
      it.maxRadius = Math.min(18.0, maxRadius);
      it.machCone = Boolean(machCone && dir);
      it.sphereMat.uniforms.uColor.value.set(hex);
      it.coneMat.uniforms.uColor.value.set(hex);
      it.coneMesh.visible = it.machCone;
      it.grp.position.set(pos.x, pos.y, pos.z);
      if (dir && (Math.abs(dir.x) + Math.abs(dir.y) + Math.abs(dir.z) > 1e-4)) {
        _lookTarget.set(pos.x + dir.x, pos.y + dir.y, pos.z + dir.z);
        it.grp.lookAt(_lookTarget);
      } else {
        it.grp.rotation.set(0, 0, 0);
      }
      it.grp.scale.setScalar(0.35);
      it.grp.visible = true;
    },
    clear() {
      for (let i = 0; i < items.length; i++) {
        items[i].active = false;
        items[i].grp.visible = false;
      }
    },
    update(dt) {
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (!it.active) continue;
        it.age += dt;
        if (it.age >= it.maxAge) {
          it.active = false;
          it.grp.visible = false;
          continue;
        }
        const t = it.age / it.maxAge;
        const ease = 1.0 - Math.pow(1.0 - t, 3.0);
        const rad = 0.45 + ease * it.maxRadius;
        const fade = (1.0 - t) * (1.0 - t * 0.65);
        it.grp.scale.setScalar(rad);
        it.sphereMat.uniforms.uProgress.value = t;
        it.sphereMat.uniforms.uOpacity.value = fade;
        if (it.machCone) {
          it.coneMat.uniforms.uOpacity.value = fade;
        }
      }
    },
  };
}

// ---------------------------------------------------------------------------
// 4. Zero-GC Instanced Velocity-Stretched Anime Impact Spark Pool
// ---------------------------------------------------------------------------
export function createVelocitySparkBurstPool(scene, softTex, maxSparks = 160) {
  const geo = new THREE.PlaneGeometry(1.0, 1.0);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    map: softTex,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });

  const mesh = new THREE.InstancedMesh(geo, mat, maxSparks);
  mesh.name = 'DBZ_VelocitySparks';
  mesh.frustumCulled = false;
  mesh.userData.isVFX = true;
  mesh.castShadow = false;
  mesh.receiveShadow = false;

  const posX = new Float32Array(maxSparks);
  const posY = new Float32Array(maxSparks);
  const posZ = new Float32Array(maxSparks);
  const velX = new Float32Array(maxSparks);
  const velY = new Float32Array(maxSparks);
  const velZ = new Float32Array(maxSparks);
  const life = new Float32Array(maxSparks);
  const maxLife = new Float32Array(maxSparks);
  const grav = new Float32Array(maxSparks);
  const baseWidth = new Float32Array(maxSparks);

  const _mat4 = new THREE.Matrix4();
  const _col = new THREE.Color();
  const _velDir = new THREE.Vector3();
  const _toCam = new THREE.Vector3();
  const _side = new THREE.Vector3();
  const _norm = new THREE.Vector3();

  // Park all instances hidden initially
  _mat4.makeScale(0, 0, 0);
  _col.setHex(0xffffff);
  for (let i = 0; i < maxSparks; i++) {
    mesh.setMatrixAt(i, _mat4);
    mesh.setColorAt(i, _col);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  scene.add(mesh);

  let cursor = 0;
  let anyActive = false;

  return {
    mesh,
    spawn(
      origin,
      {
        hex = '#fef08a',
        count = 18,
        speed = 22.0,
        spread = 1.0,
        dir = null,
        lifeSec = 0.28,
        gravity = -9.5,
        size = 0.085,
      } = {}
    ) {
      if (!origin) return;
      _col.set(hex);
      const hasDir = Boolean(dir && Math.abs(dir.x) + Math.abs(dir.y) + Math.abs(dir.z) > 1e-4);
      const dLen = hasDir ? Math.hypot(dir.x, dir.y, dir.z) || 1 : 1;
      const dx = hasDir ? dir.x / dLen : 0;
      const dy = hasDir ? dir.y / dLen : 0;
      const dz = hasDir ? dir.z / dLen : 0;

      for (let n = 0; n < count; n++) {
        const i = cursor;
        cursor = (cursor + 1) % maxSparks;

        const theta = Math.random() * Math.PI * 2;
        const cosPhi = 2.0 * Math.random() - 1.0;
        const sinPhi = Math.sqrt(Math.max(0.0, 1.0 - cosPhi * cosPhi));
        let vx = sinPhi * Math.cos(theta) * spread;
        let vy = cosPhi * spread;
        let vz = sinPhi * Math.sin(theta) * spread;
        if (hasDir) {
          vx = vx * 0.65 + dx * 0.85;
          vy = vy * 0.65 + dy * 0.85;
          vz = vz * 0.65 + dz * 0.85;
        }
        const vLen = Math.hypot(vx, vy, vz) || 1.0;
        const spd = speed * (0.45 + Math.random() * 0.85);

        posX[i] = origin.x + (Math.random() - 0.5) * 0.20;
        posY[i] = origin.y + (Math.random() - 0.5) * 0.20;
        posZ[i] = origin.z + (Math.random() - 0.5) * 0.20;
        velX[i] = (vx / vLen) * spd;
        velY[i] = (vy / vLen) * spd;
        velZ[i] = (vz / vLen) * spd;
        const dur = lifeSec * (0.65 + Math.random() * 0.55);
        life[i] = dur;
        maxLife[i] = dur;
        grav[i] = gravity;
        baseWidth[i] = size * (0.75 + Math.random() * 0.6);

        mesh.setColorAt(i, _col);
      }
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      anyActive = true;
    },
    clear() {
      _mat4.makeScale(0, 0, 0);
      for (let i = 0; i < maxSparks; i++) {
        life[i] = 0;
        mesh.setMatrixAt(i, _mat4);
      }
      mesh.instanceMatrix.needsUpdate = true;
      anyActive = false;
    },
    update(dt, camera = null) {
      if (!anyActive) return;
      const camX = camera ? camera.position.x : 0;
      const camY = camera ? camera.position.y : 10;
      const camZ = camera ? camera.position.z : 20;

      let aliveCount = 0;
      const drag = Math.max(0.1, 1.0 - dt * 2.8);

      for (let i = 0; i < maxSparks; i++) {
        if (life[i] <= 0) continue;
        life[i] -= dt;
        if (life[i] <= 0) {
          _mat4.makeScale(0, 0, 0);
          mesh.setMatrixAt(i, _mat4);
          continue;
        }
        aliveCount++;

        velY[i] += grav[i] * dt;
        velX[i] *= drag;
        velZ[i] *= drag;
        posX[i] += velX[i] * dt;
        posY[i] += velY[i] * dt;
        posZ[i] += velZ[i] * dt;

        const spd = Math.hypot(velX[i], velY[i], velZ[i]);
        const tLife = Math.max(0.0, life[i] / Math.max(0.001, maxLife[i]));
        const invSpd = spd > 1e-4 ? 1.0 / spd : 0.0;
        _velDir.set(velX[i] * invSpd, velY[i] * invSpd, velZ[i] * invSpd);
        if (spd <= 1e-4) _velDir.set(0, 1, 0);

        _toCam.set(camX - posX[i], camY - posY[i], camZ - posZ[i]).normalize();
        _side.crossVectors(_velDir, _toCam);
        if (_side.lengthSq() < 1e-4) _side.set(1, 0, 0);
        else _side.normalize();
        _norm.crossVectors(_side, _velDir).normalize();

        // Stretch quad cleanly along 3D velocity vector (razor anime spark streaks!)
        const w = baseWidth[i] * (0.35 + 0.65 * tLife);
        const len = Math.max(0.22, Math.min(2.35, spd * 0.058)) * (0.40 + 0.60 * tLife);

        const e = _mat4.elements;
        e[0] = _side.x * w;
        e[1] = _side.y * w;
        e[2] = _side.z * w;
        e[3] = 0;
        e[4] = _velDir.x * len;
        e[5] = _velDir.y * len;
        e[6] = _velDir.z * len;
        e[7] = 0;
        e[8] = _norm.x;
        e[9] = _norm.y;
        e[10] = _norm.z;
        e[11] = 0;
        e[12] = posX[i];
        e[13] = posY[i];
        e[14] = posZ[i];
        e[15] = 1;

        mesh.setMatrixAt(i, _mat4);
      }

      mesh.instanceMatrix.needsUpdate = true;
      anyActive = aliveCount > 0;
    },
  };
}

// ---------------------------------------------------------------------------
// 5. Ground-Hugging Scorched Ember / Dust Trench Decal Pool
// ---------------------------------------------------------------------------
export function createScorchedTrenchPool(scene, softTex, count = 24) {
  const geo = new THREE.PlaneGeometry(1.0, 1.0);
  geo.rotateX(-Math.PI * 0.5);

  const items = [];
  for (let i = 0; i < count; i++) {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      uniforms: {
        uGlowColor: { value: new THREE.Color('#ff7b00') },
        uAlpha: { value: 0.0 },
        uHeat: { value: 1.0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uGlowColor;
        uniform float uAlpha;
        uniform float uHeat;
        varying vec2 vUv;
        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float r = length(p);
          if (r >= 0.98) discard;
          // Elongated charred furrow center + glowing molten ember edge rim (strict 0 alpha at border!)
          float softMask = smoothstep(0.98, 0.28, r);
          float coreChar = smoothstep(0.62, 0.08, r);
          float emberRim = smoothstep(0.22, 0.52, r) * smoothstep(0.92, 0.55, r);
          float cracks = 0.5 + 0.5 * sin(p.x * 16.0 + p.y * 9.0) * cos(p.y * 14.0 - p.x * 6.0);
          vec3 charCol = vec3(0.08, 0.05, 0.04);
          vec3 emberCol = uGlowColor * (0.85 + cracks * 0.55) * uHeat;
          vec3 col = mix(charCol, emberCol, clamp(emberRim * 0.85 + coreChar * cracks * 0.35 * uHeat, 0.0, 1.0));
          float a = softMask * uAlpha * 0.78;
          if (a <= 0.01) discard;
          gl_FragColor = vec4(col, a);
        }
      `,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `DBZ_ScorchedTrench_${i}`;
    mesh.visible = false;
    mesh.userData.isVFX = true;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    scene.add(mesh);

    items.push({ mesh, mat, age: 0, maxAge: 4.5, active: false });
  }

  let cursor = 0;

  return {
    spawn(pos, { dir = null, hex = '#ff7b00', width = 1.65, length = 3.4, lifeSec = 4.5 } = {}) {
      if (!pos) return;
      const it = items[cursor];
      cursor = (cursor + 1) % items.length;
      it.active = true;
      it.age = 0;
      it.maxAge = Math.max(0.8, lifeSec);
      it.mat.uniforms.uGlowColor.value.set(hex);
      it.mat.uniforms.uAlpha.value = 1.0;
      it.mat.uniforms.uHeat.value = 1.0;
      it.mesh.position.set(pos.x, pos.y + 0.06, pos.z);
      const yaw = dir && (Math.abs(dir.x) + Math.abs(dir.z) > 1e-4) ? Math.atan2(dir.x, dir.z) : Math.random() * Math.PI * 2;
      it.mesh.rotation.set(0, yaw, 0);
      it.mesh.scale.set(width, 1.0, length);
      it.mesh.visible = true;
    },
    clear() {
      for (let i = 0; i < items.length; i++) {
        items[i].active = false;
        items[i].mesh.visible = false;
      }
    },
    update(dt) {
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (!it.active) continue;
        it.age += dt;
        if (it.age >= it.maxAge) {
          it.active = false;
          it.mesh.visible = false;
          continue;
        }
        const t = it.age / it.maxAge;
        // Glowing embers cool over first 55%, charred trench fades over final 35%
        it.mat.uniforms.uHeat.value = Math.max(0.0, 1.0 - t * 1.65);
        it.mat.uniforms.uAlpha.value = t < 0.65 ? 1.0 : Math.max(0.0, (1.0 - t) / 0.35);
      }
    },
  };
}

// ---------------------------------------------------------------------------
// 6. Peripheral Radial Manga Impact Speed-Line + 1-2 Frame Anime Impact Flash
//    (Center 70% 100% clear, <= 3 Hz strict photosensitivity safety cap,
//    plus `setFlashReduction(enabled)` comfort mode!)
// ---------------------------------------------------------------------------
export function createAnimeImpactSpeedLineOverlay() {
  if (typeof document === 'undefined') {
    return {
      trigger() {},
      triggerImpactFlash() {},
      setFlashReduction() {},
      clear() {},
      dispose() {},
    };
  }

  let el = document.getElementById('dbz-impact-speedlines');
  if (el) el.remove();

  el = document.createElement('div');
  el.id = 'dbz-impact-speedlines';
  el.style.cssText = [
    'position:fixed',
    'inset:0',
    'pointer-events:none',
    'z-index:18',
    'opacity:0',
    'transition:opacity 40ms ease-out',
    'overflow:hidden',
  ].join(';');

  const rayCount = 34;
  const polys = [];
  for (let i = 0; i < rayCount; i++) {
    const ang = (i / rayCount) * Math.PI * 2 + (i % 3) * 0.032;
    const innerR = 385 + (i % 4) * 28;
    const outerR = 760;
    const halfSpread = 0.012 + (i % 3) * 0.006;
    const x0 = (500 + Math.cos(ang) * innerR).toFixed(1);
    const y0 = (500 + Math.sin(ang) * innerR).toFixed(1);
    const x1 = (500 + Math.cos(ang - halfSpread) * outerR).toFixed(1);
    const y1 = (500 + Math.sin(ang - halfSpread) * outerR).toFixed(1);
    const x2 = (500 + Math.cos(ang + halfSpread) * outerR).toFixed(1);
    const y2 = (500 + Math.sin(ang + halfSpread) * outerR).toFixed(1);
    polys.push(`<polygon points="${x0},${y0} ${x1},${y1} ${x2},${y2}" />`);
  }

  el.innerHTML = `<svg viewBox="0 0 1000 1000" preserveAspectRatio="none" style="width:100%;height:100%;display:block;"><g id="dbz-speedline-group" fill="#fde047" fill-opacity="0.72">${polys.join('')}</g></svg>`;
  document.body.appendChild(el);

  // Subtle 1-2 frame anime impact edge-flash overlay (NEVER full-screen strobe; strictly <= 3 Hz cap!)
  let flashEl = document.getElementById('dbz-impact-flash');
  if (flashEl) flashEl.remove();
  flashEl = document.createElement('div');
  flashEl.id = 'dbz-impact-flash';
  flashEl.style.cssText = [
    'position:fixed',
    'inset:0',
    'pointer-events:none',
    'z-index:19',
    'opacity:0',
    'transition:opacity 28ms ease-out',
    'background:radial-gradient(circle at center, rgba(255,255,255,0) 42%, rgba(254,240,138,0.45) 100%)',
  ].join(';');
  document.body.appendChild(flashEl);

  const grpEl = el.querySelector('#dbz-speedline-group');
  let hideTimer = null;
  let flashTimer = null;
  let lastTriggerMs = 0;
  let lastFlashMs = 0;
  let flashReduction = false;

  return {
    setFlashReduction(enabled) {
      flashReduction = Boolean(enabled);
      if (flashReduction) {
        if (flashTimer) {
          clearTimeout(flashTimer);
          flashTimer = null;
        }
        flashEl.style.opacity = '0';
      }
    },
    trigger({ hex = '#fde047', durationMs = 135 } = {}) {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      // Strict <= 3 Hz photosensitivity safety cap (340ms default, 550ms when flashReduction enabled!)
      const minGap = flashReduction ? 550 : 340;
      if (now - lastTriggerMs < minGap) return;
      lastTriggerMs = now;
      if (grpEl) grpEl.setAttribute('fill', hex);
      el.style.opacity = flashReduction ? '0.24' : '0.52';
      if (hideTimer) clearTimeout(hideTimer);
      const safeDur = Math.max(55, Math.min(200, durationMs));
      hideTimer = setTimeout(() => {
        el.style.opacity = '0';
        hideTimer = null;
      }, safeDur);
    },
    triggerImpactFlash({ hex = '#fef08a', frames = 2 } = {}) {
      if (flashReduction) return;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      // Strict <= 3 Hz safety cap (>= 360ms minimum interval between impact flashes)
      if (now - lastFlashMs < 360) return;
      lastFlashMs = now;
      flashEl.style.background = `radial-gradient(circle at center, rgba(255,255,255,0.08) 38%, ${hex}77 100%)`;
      flashEl.style.opacity = '0.72';
      if (flashTimer) clearTimeout(flashTimer);
      const durMs = Math.max(16, Math.min(36, Math.round(frames * 16.6)));
      flashTimer = setTimeout(() => {
        flashEl.style.opacity = '0';
        flashTimer = null;
      }, durMs);
    },
    clear() {
      if (hideTimer) {
        clearTimeout(hideTimer);
        hideTimer = null;
      }
      if (flashTimer) {
        clearTimeout(flashTimer);
        flashTimer = null;
      }
      el.style.opacity = '0';
      flashEl.style.opacity = '0';
    },
    dispose() {
      this.clear();
      if (el.parentNode) el.parentNode.removeChild(el);
      if (flashEl.parentNode) flashEl.parentNode.removeChild(flashEl);
    },
  };
}

// ---------------------------------------------------------------------------
// 7. Super Perception Screen-Space Sonic Air-Warp Refraction Ring Overlay
// ---------------------------------------------------------------------------
export function createSuperPerceptionAirWarpOverlay() {
  if (typeof document === 'undefined') {
    return { trigger() {}, setFlashReduction() {}, clear() {}, dispose() {} };
  }

  let el = document.getElementById('dbz-super-perception-warp');
  if (el) el.remove();
  el = document.createElement('div');
  el.id = 'dbz-super-perception-warp';
  el.style.cssText = [
    'position:fixed',
    'inset:0',
    'pointer-events:none',
    'z-index:20',
    'display:flex',
    'align-items:center',
    'justify-content:center',
    'opacity:0',
    'overflow:hidden',
  ].join(';');
  el.innerHTML = `<svg id="dbz-perception-svg" viewBox="0 0 600 600" style="width:68vmin;height:68vmin;transform:scale(0.35);transition:transform 260ms cubic-bezier(0.16,1,0.3,1), opacity 260ms ease-out;">
    <circle cx="300" cy="300" r="248" fill="none" stroke="#38bdf8" stroke-width="14" stroke-opacity="0.88" stroke-dasharray="48 16 14 14" />
    <circle cx="300" cy="300" r="214" fill="none" stroke="#fef08a" stroke-width="6" stroke-opacity="0.92" />
    <circle cx="300" cy="300" r="176" fill="none" stroke="#e0f2fe" stroke-width="3" stroke-opacity="0.65" stroke-dasharray="22 18" />
  </svg>`;
  document.body.appendChild(el);

  const svg = el.querySelector('#dbz-perception-svg');
  let timer = null;
  let lastMs = 0;
  let flashReduction = false;

  return {
    setFlashReduction(enabled) {
      flashReduction = Boolean(enabled);
    },
    trigger({ hex = '#38bdf8' } = {}) {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (now - lastMs < (flashReduction ? 500 : 340)) return;
      lastMs = now;
      if (svg) {
        const c0 = svg.querySelector('circle');
        if (c0) c0.setAttribute('stroke', hex);
        svg.style.transition = 'none';
        svg.style.transform = 'scale(0.30)';
        // Force reflow for crisp CSS expansion
        void svg.offsetWidth;
        svg.style.transition = 'transform 260ms cubic-bezier(0.16,1,0.3,1), opacity 260ms ease-out';
        el.style.opacity = flashReduction ? '0.45' : '0.88';
        svg.style.transform = 'scale(1.42)';
      }
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        el.style.opacity = '0';
        timer = null;
      }, 260);
    },
    clear() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      el.style.opacity = '0';
    },
    dispose() {
      this.clear();
      if (el.parentNode) el.parentNode.removeChild(el);
    },
  };
}

// ---------------------------------------------------------------------------
// 8. Shape+Pattern-Coded Colorblind-Safe Unblockable / Hazard / Ring-Out Decals
//    (Octagon + stripes for unblockable/lava, Triangle + chevrons for lightning,
//     dashed perimeter wall flash for World Tournament Ring-Out!)
// ---------------------------------------------------------------------------
export function createColorblindWarningDecalPool(scene, count = 12) {
  const geo = new THREE.PlaneGeometry(2.0, 2.0);
  geo.rotateX(-Math.PI * 0.5);
  const items = [];

  for (let i = 0; i < count; i++) {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      uniforms: {
        uTime: { value: 0 },
        uShape: { value: 0 }, // 0 = octagon unblockable, 1 = triangle hazard, 2 = diamond stock-break
        uColorA: { value: new THREE.Color('#ef4444') },
        uColorB: { value: new THREE.Color('#fef08a') },
        uAlpha: { value: 0 },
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
        uniform float uShape;
        uniform vec3 uColorA;
        uniform vec3 uColorB;
        uniform float uAlpha;
        varying vec2 vUv;

        float sdOct(vec2 p, float r) {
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
        float sdDiamond(vec2 p, float r) {
          vec2 q = abs(p);
          return (q.x + q.y) * 0.70710678 - r;
        }

        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float d = uShape < 0.5 ? sdOct(p, 0.88) : (uShape < 1.5 ? sdTri(p * 1.06, 0.80) : sdDiamond(p, 0.84));
          if (d > 0.06) discard;
          float border = smoothstep(0.055, 0.0, abs(d));
          float inner = smoothstep(0.02, -0.05, d);
          // Distinct high-contrast internal hatch/chevron patterns for colorblind clarity!
          float pat = uShape < 0.5
            ? smoothstep(0.35, 0.65, sin((p.x + p.y) * 22.0 - uTime * 11.0) * 0.5 + 0.5)
            : (uShape < 1.5
                ? smoothstep(0.38, 0.68, sin((abs(p.x) + p.y) * 20.0 - uTime * 13.0) * 0.5 + 0.5)
                : smoothstep(0.40, 0.72, sin(length(p) * 24.0 - uTime * 14.0) * 0.5 + 0.5));
          vec3 col = mix(uColorA, uColorB, clamp(border * 0.92 + pat * 0.35, 0.0, 1.0));
          float a = clamp((border * 0.96 + inner * (0.16 + pat * 0.34)) * uAlpha, 0.0, 0.92);
          if (a <= 0.01) discard;
          gl_FragColor = vec4(col, a);
        }
      `,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `DBZ_ColorblindDecal_${i}`;
    mesh.visible = false;
    mesh.userData.isVFX = true;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    scene.add(mesh);
    items.push({ mesh, mat, age: 0, maxAge: 0.85, baseRadius: 3.5, active: false });
  }

  // Dedicated World Tournament Ring-Out Perimeter Boundary Flash Curtain (4 sides at |x|=18.2, |z|=18.2)
  const boundaryGrp = new THREE.Group();
  boundaryGrp.name = 'DBZ_RingOutBoundaryFlash';
  const wallGeo = new THREE.PlaneGeometry(36.4, 7.5);
  const wallMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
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
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float chev = smoothstep(0.35, 0.65, sin((vUv.x * 36.0 + abs(vUv.y - 0.5) * 6.0) * 3.14159 - uTime * 16.0) * 0.5 + 0.5);
        float vert = smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.18, vUv.y);
        vec3 col = mix(vec3(0.96, 0.22, 0.18), vec3(1.0, 0.90, 0.32), chev);
        float a = vert * (0.28 + chev * 0.58) * uOpacity;
        if (a <= 0.01) discard;
        gl_FragColor = vec4(col, clamp(a, 0.0, 0.85));
      }
    `,
  });
  const wallConfigs = [
    { x: 0, z: 18.2, ry: 0 },
    { x: 0, z: -18.2, ry: Math.PI },
    { x: 18.2, z: 0, ry: -Math.PI * 0.5 },
    { x: -18.2, z: 0, ry: Math.PI * 0.5 },
  ];
  for (const wc of wallConfigs) {
    const wm = new THREE.Mesh(wallGeo, wallMat);
    wm.position.set(wc.x, 5.2, wc.z);
    wm.rotation.y = wc.ry;
    boundaryGrp.add(wm);
  }
  tagVfxTree(boundaryGrp);
  boundaryGrp.visible = false;
  scene.add(boundaryGrp);

  let boundaryAge = 0;
  let boundaryMaxAge = 0;
  let cursor = 0;
  let elapsed = 0;

  return {
    spawn(pos, { kind = 'unblockable', radius = 4.2, durationSec = 0.88, hexA = null, hexB = null } = {}) {
      if (!pos) return;
      const it = items[cursor];
      cursor = (cursor + 1) % items.length;
      it.active = true;
      it.age = 0;
      it.maxAge = Math.max(0.25, durationSec);
      it.baseRadius = Math.max(1.8, radius);
      const shapeIdx = kind === 'lightning' ? 1.0 : kind === 'stock_break' ? 2.0 : 0.0;
      it.mat.uniforms.uShape.value = shapeIdx;
      it.mat.uniforms.uColorA.value.set(hexA || (shapeIdx === 1.0 ? '#06b6d4' : shapeIdx === 2.0 ? '#f59e0b' : '#ef4444'));
      it.mat.uniforms.uColorB.value.set(hexB || '#fef08a');
      it.mesh.position.set(pos.x, (pos.y ?? 0) + 0.14, pos.z);
      it.mesh.scale.set(it.baseRadius, 1.0, it.baseRadius);
      it.mesh.visible = true;
    },
    triggerRingOutFlash(durationSec = 1.15) {
      boundaryAge = 0;
      boundaryMaxAge = Math.max(0.4, durationSec);
      boundaryGrp.visible = true;
    },
    clear() {
      for (const it of items) {
        it.active = false;
        it.mesh.visible = false;
      }
      boundaryGrp.visible = false;
      boundaryMaxAge = 0;
    },
    update(dt) {
      elapsed += dt;
      for (const it of items) {
        if (!it.active) continue;
        it.age += dt;
        if (it.age >= it.maxAge) {
          it.active = false;
          it.mesh.visible = false;
          continue;
        }
        const t = it.age / it.maxAge;
        const pulse = 0.94 + Math.sin(elapsed * 22.0) * 0.08;
        const fade = t < 0.12 ? t / 0.12 : (t > 0.78 ? (1.0 - t) / 0.22 : 1.0);
        it.mesh.scale.set(it.baseRadius * pulse, 1.0, it.baseRadius * pulse);
        it.mat.uniforms.uTime.value = elapsed;
        it.mat.uniforms.uAlpha.value = Math.max(0.0, fade);
      }
      if (boundaryGrp.visible) {
        boundaryAge += dt;
        if (boundaryAge >= boundaryMaxAge) {
          boundaryGrp.visible = false;
        } else {
          const t = boundaryAge / boundaryMaxAge;
          wallMat.uniforms.uTime.value = elapsed;
          wallMat.uniforms.uOpacity.value = Math.sin(t * Math.PI) * 0.95;
        }
      }
    },
  };
}

// ---------------------------------------------------------------------------
// 9. Character-Signature Meteor Ultimate 3D VFX Pool (All 6 Fighters!)
//    - Gohan:   Father-Son Kamehameha (golden spirit surge pillar + twin-core giant beam!)
//    - Cell:    Solar System Kamehameha (emerald-solar colossal beam + orbiting plasma arcs!)
//    - Frieza:  Planet Breaker Supernova (colossal void-black & molten-crimson supernova sphere!)
//    - Goku:    Warp Kamehameha (cyan-gold double-core beam + warp ring burst!)
//    - Vegeta:  Final Atomic Flash (blinding gold-cobalt beam + triple electric torus rings!)
//    - Piccolo: Hellzone Makankosappo (converging emerald orbs + hyper double-helix drill!)
// ---------------------------------------------------------------------------
export function createMeteorUltimatePool(scene, softTex, flareTex) {
  const slots = [];
  const beamCoreGeo = new THREE.CylinderGeometry(0.45, 0.45, 1.0, 22, 1, true);
  beamCoreGeo.rotateX(Math.PI * 0.5);
  beamCoreGeo.translate(0, 0, 0.5);

  const beamSheathGeo = new THREE.CylinderGeometry(1.35, 1.15, 1.0, 28, 14, true);
  beamSheathGeo.rotateX(Math.PI * 0.5);
  beamSheathGeo.translate(0, 0, 0.5);

  const spiritPillarGeo = new THREE.CylinderGeometry(0.95, 1.55, 11.5, 22, 12, true);
  spiritPillarGeo.translate(0, 5.75, 0);

  const supernovaCoreGeo = new THREE.SphereGeometry(1.65, 24, 18);
  const supernovaShellGeo = new THREE.SphereGeometry(2.45, 28, 20);
  const ringGeo = new THREE.TorusGeometry(2.1, 0.14, 10, 32);
  const orbGeo = new THREE.SphereGeometry(0.42, 14, 10);

  const _lookVec = new THREE.Vector3();

  for (let s = 0; s < 2; s++) {
    const root = new THREE.Group();
    root.name = `DBZ_MeteorUltimate_${s}`;

    const beamGrp = new THREE.Group();
    const coreMatA = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const coreMatB = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const coreA = new THREE.Mesh(beamCoreGeo, coreMatA);
    const coreB = new THREE.Mesh(beamCoreGeo, coreMatB);
    coreB.position.set(0.32, 0.18, 0);

    const sheathMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uColorA: { value: new THREE.Color('#38bdf8') },
        uColorB: { value: new THREE.Color('#fde047') },
        uOpacity: { value: 0.85 },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          vUv = uv;
          vec3 p = position;
          float w = sin(uv.y * 24.0 - uTime * 34.0 + uv.x * 12.566) * 0.16;
          p.x += normal.x * w;
          p.y += normal.y * w;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uColorA;
        uniform vec3 uColorB;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.45);
          float helix = 0.5 + 0.5 * sin(vUv.y * 30.0 - uTime * 40.0 + vUv.x * 12.566);
          vec3 col = mix(uColorA, uColorB, smoothstep(0.28, 0.82, helix));
          float a = clamp((0.28 + fres * 0.52) * (0.48 + helix * 0.52) * uOpacity, 0.0, 0.78);
          gl_FragColor = vec4(col, a);
        }
      `,
    });
    const sheath = new THREE.Mesh(beamSheathGeo, sheathMat);

    const rings = [];
    for (let r = 0; r < 3; r++) {
      const rm = new THREE.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const rMesh = new THREE.Mesh(ringGeo, rm);
      beamGrp.add(rMesh);
      rings.push({ mesh: rMesh, mat: rm, phase: r / 3 });
    }

    const muzzleFlareMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      map: flareTex,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const muzzleFlare = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 7.2), muzzleFlareMat);
    beamGrp.add(coreA, coreB, sheath, muzzleFlare);

    // Gohan Father-Son Golden Spirit Pillar (visible behind Gohan on Father-Son Kamehameha!)
    const spiritMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uOpacity: { value: 0.0 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float streak = 0.5 + 0.5 * sin(vUv.x * 25.13 + vUv.y * 16.0 - uTime * 18.0);
          float fade = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.28, vUv.y);
          vec3 col = mix(vec3(0.98, 0.72, 0.10), vec3(1.0, 0.97, 0.62), streak);
          gl_FragColor = vec4(col, fade * (0.28 + streak * 0.42) * uOpacity);
        }
      `,
    });
    const spiritPillar = new THREE.Mesh(spiritPillarGeo, spiritMat);
    spiritPillar.visible = false;

    // Frieza Planet Breaker Supernova Sphere
    const supernovaGrp = new THREE.Group();
    const snCore = new THREE.Mesh(
      supernovaCoreGeo,
      new THREE.MeshBasicMaterial({ color: 0x09020e, transparent: false, depthWrite: true })
    );
    const snShellMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uOpacity: { value: 0.9 } },
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vN;
        varying vec3 vV;
        varying vec3 vL;
        void main() {
          vL = normalize(position);
          float p = sin(vL.x * 12.0 + uTime * 12.0) * cos(vL.y * 10.0 - uTime * 14.0) * 0.18;
          vec4 mv = modelViewMatrix * vec4(position + normal * p, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uOpacity;
        varying vec3 vN;
        varying vec3 vV;
        varying vec3 vL;
        void main() {
          float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.5);
          float fl = 0.5 + 0.5 * sin(atan(vL.z, vL.x) * 14.0 + vL.y * 9.0 - uTime * 16.0);
          vec3 col = mix(vec3(0.95, 0.14, 0.24), vec3(1.0, 0.65, 0.12), fl * rim);
          gl_FragColor = vec4(col, clamp((0.25 + rim * 0.72) * uOpacity, 0.0, 0.92));
        }
      `,
    });
    const snShell = new THREE.Mesh(supernovaShellGeo, snShellMat);
    const snRing = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    snRing.rotation.set(1.2, 0.3, 0);
    snRing.scale.setScalar(1.65);
    supernovaGrp.add(snCore, snShell, snRing);
    supernovaGrp.visible = false;

    // Piccolo Hellzone Converging Orbs
    const piccoloOrbsGrp = new THREE.Group();
    const piccoloOrbs = [];
    const pOrbMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      map: softTex,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    for (let k = 0; k < 6; k++) {
      const om = new THREE.Mesh(orbGeo, pOrbMat);
      piccoloOrbsGrp.add(om);
      piccoloOrbs.push({ mesh: om, ang: (k / 6) * Math.PI * 2 });
    }
    piccoloOrbsGrp.visible = false;

    root.add(beamGrp, spiritPillar, supernovaGrp, piccoloOrbsGrp);
    tagVfxTree(root);
    root.visible = false;
    scene.add(root);

    slots.push({
      root,
      beamGrp,
      coreA,
      coreB,
      coreMatB,
      sheath,
      sheathMat,
      rings,
      muzzleFlare,
      muzzleFlareMat,
      spiritPillar,
      spiritMat,
      supernovaGrp,
      snShellMat,
      snRing,
      piccoloOrbsGrp,
      piccoloOrbs,
      fighterId: 'goku',
      origin: new THREE.Vector3(),
      dir: new THREE.Vector3(0, 0, 1),
      age: 0,
      maxAge: 1.65,
      active: false,
    });
  }

  let elapsed = 0;
  return {
    slots,
    trigger(slotIdx, { fighterId = 'goku', pos, dir, durationSec = 1.65 } = {}) {
      const s = slots[slotIdx === 1 ? 1 : 0];
      if (!s || !pos) return;
      s.active = true;
      s.age = 0;
      s.maxAge = Math.max(0.8, durationSec);
      s.fighterId = fighterId;
      s.origin.set(pos.x, pos.y + 1.15, pos.z);
      if (dir && Math.hypot(dir.x || 0, dir.y || 0, dir.z || 0) > 1e-4) {
        s.dir.set(dir.x, dir.y, dir.z).normalize();
      } else {
        s.dir.set(0, 0, 1);
      }

      const palette = {
        gohan: { a: '#38bdf8', b: '#fde047', flare: '#fde047' },
        cell: { a: '#22c55e', b: '#bef264', flare: '#fde047' },
        frieza: { a: '#f43f5e', b: '#f97316', flare: '#fb7185' },
        goku: { a: '#38bdf8', b: '#fde047', flare: '#7dd3fc' },
        vegeta: { a: '#2563eb', b: '#facc15', flare: '#fde047' },
        piccolo: { a: '#d946ef', b: '#facc15', flare: '#34d399' },
      }[fighterId] || { a: '#38bdf8', b: '#fde047', flare: '#fde047' };

      s.sheathMat.uniforms.uColorA.value.set(palette.a);
      s.sheathMat.uniforms.uColorB.value.set(palette.b);
      s.coreMatB.color.set(palette.b);
      s.muzzleFlareMat.color.set(palette.flare);
      for (const r of s.rings) r.mat.color.set(palette.b);

      const isFrieza = fighterId === 'frieza';
      s.beamGrp.visible = !isFrieza;
      s.supernovaGrp.visible = isFrieza;
      s.spiritPillar.visible = fighterId === 'gohan';
      s.coreB.visible = fighterId === 'gohan' || fighterId === 'goku' || fighterId === 'vegeta';
      s.piccoloOrbsGrp.visible = fighterId === 'piccolo';
      s.root.visible = true;
    },
    clear() {
      for (const s of slots) {
        s.active = false;
        s.root.visible = false;
      }
    },
    update(dt, camera = null) {
      elapsed += dt;
      for (const s of slots) {
        if (!s.active) continue;
        s.age += dt;
        if (s.age >= s.maxAge) {
          s.active = false;
          s.root.visible = false;
          continue;
        }
        const t = s.age / s.maxAge;
        const fade = t < 0.14 ? t / 0.14 : (t > 0.76 ? (1.0 - t) / 0.24 : 1.0);
        const pulse = 1.0 + Math.sin(elapsed * 38.0) * 0.14;

        s.root.position.copy(s.origin);
        _lookVec.copy(s.origin).addScaledVector(s.dir, 60.0);

        if (s.fighterId === 'frieza') {
          const travel = Math.min(1.0, t * 1.15) * 34.0;
          s.supernovaGrp.position.copy(s.dir).multiplyScalar(travel);
          s.supernovaGrp.position.y += (1.0 - t) * 4.2;
          const sc = (0.75 + Math.sin(t * Math.PI) * 1.45) * pulse;
          s.supernovaGrp.scale.setScalar(sc);
          s.snShellMat.uniforms.uTime.value = elapsed;
          s.snShellMat.uniforms.uOpacity.value = fade;
          s.snRing.rotation.z = elapsed * 5.8;
        } else {
          const beamLen = 14.0 + Math.min(1.0, t * 2.8) * 76.0;
          s.beamGrp.lookAt(_lookVec);
          const radScale = (s.fighterId === 'gohan' || s.fighterId === 'cell' ? 1.55 : 1.25) * fade * pulse;
          s.coreA.scale.set(radScale * 0.85, radScale * 0.85, beamLen);
          s.coreB.scale.set(radScale * 0.65, radScale * 0.65, beamLen);
          s.coreB.position.set(Math.cos(elapsed * 18.0) * 0.42, Math.sin(elapsed * 18.0) * 0.42, 0);
          s.sheath.scale.set(radScale * 1.45, radScale * 1.45, beamLen);
          s.sheathMat.uniforms.uTime.value = elapsed;
          s.sheathMat.uniforms.uOpacity.value = fade;
          s.muzzleFlare.scale.setScalar(radScale * 1.3);
          s.muzzleFlare.rotation.z = elapsed * 10.0;
          if (camera) s.muzzleFlare.lookAt(camera.position);

          for (const r of s.rings) {
            const prog = (elapsed * 2.6 + r.phase) % 1.0;
            r.mesh.position.set(0, 0, prog * beamLen * 0.85);
            const rs = (0.8 + Math.sin(prog * Math.PI) * 1.3) * radScale;
            r.mesh.scale.set(rs, rs, 1.0);
            r.mat.opacity = Math.sin(prog * Math.PI) * 0.85 * fade;
          }

          if (s.spiritPillar.visible) {
            s.spiritPillar.position.set(-s.dir.x * 1.1, -1.15, -s.dir.z * 1.1);
            s.spiritMat.uniforms.uTime.value = elapsed;
            s.spiritMat.uniforms.uOpacity.value = fade * 0.92;
          }
          if (s.piccoloOrbsGrp.visible) {
            const conv = Math.max(0.15, 1.0 - t * 1.4);
            for (const o of s.piccoloOrbs) {
              const a = o.ang + elapsed * 7.5;
              o.mesh.position.set(Math.cos(a) * 3.2 * conv, Math.sin(a) * 2.4 * conv, (1.0 - conv) * 18.0);
            }
          }
        }
      }
    },
  };
}

// ---------------------------------------------------------------------------
// 10. 2v2 Squad Tag-Switch Dual High-Speed Warp Trails (48-Segment Ribbons!)
// ---------------------------------------------------------------------------
export function createTagSwitchTrailPool(scene, count = 2) {
  const trails = [];
  const ribbonTrails = [];
  const _b = new THREE.Vector3();
  const _t = new THREE.Vector3();

  for (let i = 0; i < count; i++) {
    const outRibbon = new SlashRibbonTrail(scene, { controlPoints: 14, renderSegments: 48, hex: '#38bdf8', edgeHex: '#ffffff' });
    const inRibbon = new SlashRibbonTrail(scene, { controlPoints: 14, renderSegments: 48, hex: '#fde047', edgeHex: '#ffffff' });
    ribbonTrails.push(outRibbon, inRibbon);
    trails.push({
      outRibbon,
      inRibbon,
      origin: new THREE.Vector3(),
      dir: new THREE.Vector3(0, 0, 1),
      age: 0,
      maxAge: 0.42,
      active: false,
    });
  }

  return {
    ribbonTrails,
    trigger(slotIdx, { pos, dir, outHex = '#38bdf8', inHex = '#fde047' } = {}) {
      const tr = trails[slotIdx === 1 ? 1 : 0];
      if (!tr || !pos) return;
      tr.active = true;
      tr.age = 0;
      tr.maxAge = 0.42;
      tr.origin.set(pos.x, pos.y + 1.1, pos.z);
      if (dir && Math.hypot(dir.x || 0, dir.y || 0, dir.z || 0) > 1e-4) {
        tr.dir.set(dir.x, dir.y, dir.z).normalize();
      } else {
        tr.dir.set(0, 0, 1);
      }
      tr.outRibbon.mesh.material.color.set(outHex);
      tr.inRibbon.mesh.material.color.set(inHex);
      tr.outRibbon.mesh.visible = true;
      tr.inRibbon.mesh.visible = true;
      tr.outRibbon.pushSample(_b.set(0, -999, 0), _t.set(0, -999, 0), false);
      tr.inRibbon.pushSample(_b.set(0, -999, 0), _t.set(0, -999, 0), false);
    },
    clear() {
      for (const tr of trails) {
        tr.active = false;
        tr.outRibbon.mesh.visible = false;
        tr.inRibbon.mesh.visible = false;
        tr.outRibbon.pushSample(_b.set(0, -999, 0), _t.set(0, -999, 0), false);
        tr.inRibbon.pushSample(_b.set(0, -999, 0), _t.set(0, -999, 0), false);
      }
    },
    update(dt) {
      for (const tr of trails) {
        if (!tr.active) continue;
        tr.age += dt;
        if (tr.age >= tr.maxAge) {
          tr.active = false;
          tr.outRibbon.pushSample(_b.set(0, -999, 0), _t.set(0, -999, 0), false);
          tr.inRibbon.pushSample(_b.set(0, -999, 0), _t.set(0, -999, 0), false);
          tr.outRibbon.mesh.visible = false;
          tr.inRibbon.mesh.visible = false;
          continue;
        }
        const t = tr.age / tr.maxAge;
        // Outgoing warrior streaks upward-back, incoming partner dives diagonally into battle!
        const outDist = t * 14.0;
        const ox = tr.origin.x - tr.dir.x * outDist;
        const oy = tr.origin.y + outDist * 0.48;
        const oz = tr.origin.z - tr.dir.z * outDist;
        _b.set(ox, oy - 0.35, oz);
        _t.set(ox, oy + 0.35, oz);
        tr.outRibbon.pushSample(_b, _t, true);

        const inDist = (1.0 - t) * 14.0;
        const ix = tr.origin.x - tr.dir.x * inDist + tr.dir.z * 2.2 * (1.0 - t);
        const iy = tr.origin.y + inDist * 0.55;
        const iz = tr.origin.z - tr.dir.z * inDist - tr.dir.x * 2.2 * (1.0 - t);
        _b.set(ix, iy - 0.38, iz);
        _t.set(ix, iy + 0.38, iz);
        tr.inRibbon.pushSample(_b, _t, true);
      }
    },
  };
}

