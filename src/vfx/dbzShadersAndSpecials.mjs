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
// 1. v17.0 Cohesive 4-Layer Sparking! ZERO Volumetric Plasma Ki Aura Rig
//    (a) Grounded radial shockwave/dust vortex ring + rising backlit spark specks
//    (b) Tight inner silhouette-hugging Fresnel rim glow (keeps face/torso crisp)
//    (c) Continuous sculpted dual-stage domain-warped FBM surging plasma envelope
//        tapering organically into energetic crown wisps (ZERO detached blobs!)
//    (d) Pre-allocated zero-GC jagged bio-electric lightning arc ribbons (Tier 2 / Sparking!)
// ---------------------------------------------------------------------------
function buildSculptedAuraEnvelopeGeometry(radSegs = 36, heightSegs = 24, scaleR = 1.0, totalH = 2.68) {
  // Smooth continuous base-flare -> torso-wrap -> pointed flame-crown lathe profile
  const pts = [];
  for (let i = 0; i <= heightSegs; i++) {
    const t = i / heightSegs;
    const y = t * totalH;
    // Wide energetic base skirt -> snug body wrap -> smooth pointed crown tip (no open tube cut!)
    const baseFlare = Math.pow(1.0 - Math.min(1.0, t / 0.24), 2.0) * 0.24;
    const bodyProfile = Math.sin(Math.pow(t, 0.72) * Math.PI * 0.94);
    const tipTaper = 1.0 - Math.pow(t, 2.8);
    const r = Math.max(0.035, (0.58 * (0.42 + 0.58 * bodyProfile) + baseFlare) * (0.16 + 0.84 * tipTaper) * scaleR);
    pts.push(new THREE.Vector2(r, y));
  }
  const geo = new THREE.LatheGeometry(pts, radSegs);
  geo.computeVertexNormals();
  return geo;
}

function buildSilhouetteRimGeometry(radSegs = 26, heightSegs = 18) {
  const pts = [];
  const totalH = 2.04;
  for (let i = 0; i <= heightSegs; i++) {
    const t = i / heightSegs;
    const y = 0.06 + t * totalH;
    // Soft anatomical silhouette capsule: narrow ankles -> waist -> shoulders -> rounded head crown
    const s = Math.sin(t * Math.PI);
    const shoulder = Math.exp(-Math.pow((t - 0.68) / 0.20, 2.0)) * 0.14;
    const head = Math.exp(-Math.pow((t - 0.90) / 0.11, 2.0)) * 0.06;
    const r = Math.max(0.05, s * 0.50 + shoulder + head);
    pts.push(new THREE.Vector2(r, y));
  }
  const geo = new THREE.LatheGeometry(pts, radSegs);
  geo.computeVertexNormals();
  return geo;
}

export function createVolumetric3DKiAuraRig(scene, softTex) {
  const group = new THREE.Group();
  group.name = 'AAA_DBZ_Volumetric3DKiAura';

  // --- Layer (c): Continuous Dual-Stage Domain-Warped FBM Surging Plasma Envelope ---
  // Render outer flame envelope with THREE.BackSide so roaring flames frame the fighter from behind &
  // around the silhouette while NEVER clouding or washing out the fighter's crisp 2-tone cel face/torso!
  const makePlasmaEnvelopeMat = (phaseOffset, opacityScale, bulgeScale, hollowBias, sideMode = THREE.BackSide, isFrontRimOnly = false) =>
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: sideMode,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uOuterColor: { value: new THREE.Color('#ff8c00') },
        uInnerColor: { value: new THREE.Color('#fde047') },
        uIntensity: { value: 0.90 },
        uOpacityScale: { value: opacityScale },
        uPhase: { value: phaseOffset },
        uBulgeScale: { value: bulgeScale },
        uHollowBias: { value: hollowBias },
        uFrontRimOnly: { value: isFrontRimOnly ? 1.0 : 0.0 },
        uTier: { value: 0.0 },
        uSparking: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uPhase;
        uniform float uBulgeScale;
        uniform float uTier;
        uniform float uSparking;
        varying vec2 vUv;
        varying vec3 vViewN;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          float ang = uv.x * 6.2831853;
          float h = clamp(uv.y, 0.0, 1.0);
          float riseEnv = sin(h * 3.14159265);
          float speed = 1.0 + uTier * 0.24 + uSparking * 0.30;
          // Continuous helical rising plasma surge (smooth, zero jagged cylinder folds)
          float w1 = sin(ang * 5.0 + uPhase * 6.2831853 + h * 7.5 - uTime * 11.5 * speed);
          float w2 = cos(ang * 9.0 - uPhase * 9.42 + h * 13.0 - uTime * 16.5 * speed);
          float disp = (w1 * 0.62 + w2 * 0.38) * uBulgeScale * (0.28 + riseEnv * 0.85) * (1.0 + uSparking * 0.22);
          vec3 p = position;
          p.x += normal.x * disp;
          p.z += normal.z * disp;
          p.y += max(0.0, w1) * (0.10 + uTier * 0.05) * pow(h, 1.35);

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
        uniform float uHollowBias;
        uniform float uFrontRimOnly;
        uniform float uTier;
        uniform float uSparking;
        varying vec2 vUv;
        varying vec3 vViewN;
        varying vec3 vViewDir;

        float hash2(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.5);
          return fract(p.x * p.y);
        }

        // Seamless periodic value noise along X so 360-deg plasma envelope has ZERO seam!
        float pNoise(vec2 p, float perX) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float x0 = mod(i.x, perX);
          float x1 = mod(i.x + 1.0, perX);
          float a = hash2(vec2(x0, i.y));
          float b = hash2(vec2(x1, i.y));
          float c = hash2(vec2(x0, i.y + 1.0));
          float d = hash2(vec2(x1, i.y + 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        // True Dual-Stage Domain-Warped Periodic FBM plasma tongues (cohesive base-to-crown flow!)
        float plasmaFbm(float uWrap, float h, float scroll, float phase) {
          float q1 = pNoise(vec2(uWrap * 6.0 + phase * 2.0, h * 2.2 - scroll * 0.72), 6.0);
          float q2 = pNoise(vec2(uWrap * 12.0 - phase * 3.0, h * 4.0 - scroll * 1.15), 12.0);
          float warpU = uWrap + (q1 - 0.5) * 0.095 + (q2 - 0.5) * 0.04;
          float warpH = h + (q1 - 0.5) * 0.14;

          float f1 = pNoise(vec2(warpU * 8.0 + phase * 4.0, warpH * 2.8 - scroll * 1.10), 8.0);
          float f2 = pNoise(vec2(warpU * 16.0 - phase * 6.0, warpH * 5.6 - scroll * 1.65), 16.0);
          float f3 = 1.0 - abs(pNoise(vec2(warpU * 24.0 + phase * 5.0, warpH * 9.0 - scroll * 2.25), 24.0) * 2.0 - 1.0);
          return f1 * 0.44 + f2 * 0.34 + pow(f3, 1.55) * 0.22;
        }

        void main() {
          float h = clamp(vUv.y, 0.0, 1.0);
          float speed = 1.0 + uTier * 0.22 + uSparking * 0.32;
          float scroll = uTime * 3.6 * speed + uPhase * 5.5;
          float plasma = plasmaFbm(vUv.x, h, scroll, uPhase);

          // Razor-sharp Fresnel rim profile:
          // - BackSide outer shell blazes behind & around fighter silhouette (occluded by fighter depth!)
          // - FrontSide inner shell strictly hugs outer rim edges (ndv < 0.42) leaving chest & face 100% clear!
          float ndv = abs(dot(normalize(vViewN), normalize(vViewDir)));
          float rim = pow(clamp(1.0 - ndv, 0.0, 1.0), uFrontRimOnly > 0.5 ? 2.85 : 1.55);
          float hollowProfile = uFrontRimOnly > 0.5
            ? smoothstep(0.34, 0.84, rim)
            : mix(uHollowBias, 1.0, smoothstep(0.10, 0.72, rim));
          float crownUnite = smoothstep(0.72, 0.96, h) * (uFrontRimOnly > 0.5 ? 0.28 : 0.62);
          float baseUnite = smoothstep(0.18, 0.02, h) * (uFrontRimOnly > 0.5 ? 0.14 : 0.36);
          float shapeMask = clamp(max(hollowProfile, max(crownUnite, baseUnite)), 0.0, 1.0);

          // Continuous base-to-crown flame envelope tapering into spiky anime crown wisps (zero blobs!)
          float bottomSoft = smoothstep(0.0, 0.08, h);
          float crownCutoff = 0.56 + plasma * 0.44;
          float topWisps = smoothstep(crownCutoff, max(0.16, crownCutoff - 0.36), h);
          float verticalEnv = bottomSoft * topWisps;

          float energy = shapeMask * verticalEnv * (0.34 + plasma * 1.02);
          float softOuter = smoothstep(0.12, 0.46, energy);
          float hotStreaks = smoothstep(0.48, 0.80, energy + plasma * 0.20);
          float alpha = softOuter * uOpacityScale * (0.82 + uSparking * 0.22);
          if (alpha <= 0.008) discard;

          vec3 col = mix(uOuterColor, uInnerColor, hotStreaks * 0.72);
          col = mix(col, vec3(1.0, 0.99, 0.92), pow(hotStreaks, 2.2) * (0.24 + uTier * 0.12 + uSparking * 0.15));
          col *= uIntensity;
          gl_FragColor = vec4(min(col, vec3(1.12)), clamp(alpha, 0.0, 0.52));
        }
      `,
    });

  const outerEnvGeo = buildSculptedAuraEnvelopeGeometry(36, 24, 1.04, 2.68);
  const outerMat = makePlasmaEnvelopeMat(0.0, 0.44, 0.082, 0.28, THREE.BackSide, false);
  const outerMesh = new THREE.Mesh(outerEnvGeo, outerMat);
  outerMesh.name = 'AuraSurgingPlasmaOuter';

  const innerEnvGeo = buildSculptedAuraEnvelopeGeometry(28, 18, 0.84, 2.36);
  const innerMat = makePlasmaEnvelopeMat(0.47, 0.24, 0.055, 0.0, THREE.FrontSide, true);
  const innerMesh = new THREE.Mesh(innerEnvGeo, innerMat);
  innerMesh.name = 'AuraSurgingPlasmaInner';

  // --- Layer (b): Tight Inner Silhouette-Hugging Fresnel Rim Glow (zero front torso fog!) ---
  const rimShellGeo = buildSilhouetteRimGeometry(26, 18);
  const rimShellMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uInnerColor: { value: new THREE.Color('#fde047') },
      uOuterColor: { value: new THREE.Color('#ff8c00') },
      uIntensity: { value: 0.90 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vViewN;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewN = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uInnerColor;
      uniform vec3 uOuterColor;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vViewN;
      varying vec3 vViewDir;
      void main() {
        float ndv = clamp(abs(dot(normalize(vViewN), normalize(vViewDir))), 0.0, 1.0);
        // Ultra-crisp grazing Fresnel rim strictly on outer silhouette edges; center chest & face are 100% transparent!
        float fres = pow(1.0 - ndv, 3.4);
        float edgeGlow = smoothstep(0.32, 0.88, fres);
        float shimmer = 0.86 + 0.14 * sin(vUv.y * 22.0 - uTime * 19.0 + vUv.x * 12.566);
        float vFade = smoothstep(0.0, 0.10, vUv.y) * smoothstep(1.0, 0.80, vUv.y);
        float a = edgeGlow * vFade * shimmer * 0.30;
        if (a <= 0.008) discard;
        vec3 col = mix(uOuterColor, uInnerColor, smoothstep(0.48, 0.92, fres)) * uIntensity;
        gl_FragColor = vec4(min(col, vec3(1.08)), a);
      }
    `,
  });
  const rimShellMesh = new THREE.Mesh(rimShellGeo, rimShellMat);
  rimShellMesh.name = 'AuraInnerSilhouetteShell';

  // --- Layer (a): Grounded Radial Shockwave / Dust Vortex Ring + Crisp Tiny Rising Spark Specks ---
  const vortexGeo = new THREE.PlaneGeometry(3.4, 3.4);
  vortexGeo.rotateX(-Math.PI * 0.5);
  const vortexMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uOuterColor: { value: new THREE.Color('#ff8c00') },
      uInnerColor: { value: new THREE.Color('#fde047') },
      uDustColor: { value: new THREE.Color('#e6c496') },
      uGroundBlend: { value: 1.0 },
      uIntensity: { value: 0.85 },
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
      uniform vec3 uOuterColor;
      uniform vec3 uInnerColor;
      uniform vec3 uDustColor;
      uniform float uGroundBlend;
      uniform float uIntensity;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 0.99) discard;
        float ang = atan(p.y, p.x);

        // Crisp hollow-center radial anime plasma shockwave tongues radiating outward from feet (Plate 01 & Plate 05!)
        float swirl = ang + r * 3.4 - uTime * 5.2;
        float spikes = 0.5 + 0.5 * sin(swirl * 10.0) * cos(ang * 7.0 + uTime * 7.5);
        float fineSpikes = 0.5 + 0.5 * sin(ang * 20.0 - r * 12.0 + uTime * 11.0);
        float ring = smoothstep(0.36, 0.58, r) * smoothstep(0.98, 0.52 + spikes * 0.28, r);
        float dustRing = smoothstep(0.46, 0.70, r) * smoothstep(0.98, 0.72, r) * uGroundBlend;

        float plasmaAmt = ring * (0.35 + spikes * 0.65 + fineSpikes * 0.28);
        float alpha = clamp((plasmaAmt * 0.44 + dustRing * 0.22) * uIntensity, 0.0, 0.56);
        if (alpha <= 0.008) discard;

        vec3 plasmaCol = mix(uOuterColor, uInnerColor, smoothstep(0.42, 0.84, plasmaAmt));
        vec3 col = mix(plasmaCol, uDustColor, dustRing * 0.38);
        gl_FragColor = vec4(min(col * uIntensity, vec3(1.08)), alpha);
      }
    `,
  });
  const groundVortex = new THREE.Mesh(vortexGeo, vortexMat);
  groundVortex.position.y = 0.06;
  groundVortex.name = 'AuraGroundVortexRing';

  // Crisp tiny rising backlit ember/spark streaks (never giant blurry ovals!)
  const speckCount = 16;
  const speckGeo = new THREE.PlaneGeometry(0.032, 0.13);
  const speckMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    map: softTex || null,
    transparent: true,
    opacity: 0.74,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const risingSpecks = new THREE.InstancedMesh(speckGeo, speckMat, speckCount);
  risingSpecks.name = 'AuraRisingSpecks';
  risingSpecks.frustumCulled = false;
  const speckSeeds = new Float32Array(speckCount * 3);
  for (let i = 0; i < speckCount; i++) {
    speckSeeds[i * 3 + 0] = (i / speckCount) * Math.PI * 2.0 + (i % 3) * 0.22; // base angle
    speckSeeds[i * 3 + 1] = 0.62 + (i % 4) * 0.14; // tighter silhouette radius
    speckSeeds[i * 3 + 2] = (i * 0.173) % 1.0; // phase
  }
  const _speckMat4 = new THREE.Matrix4();
  const _speckPos = new THREE.Vector3();
  const _speckQuat = new THREE.Quaternion();
  const _speckScale = new THREE.Vector3(1, 1, 1);
  const _speckCol = new THREE.Color('#fde047');
  const _yAxis = new THREE.Vector3(0, 1, 0);

  // --- Layer (d): Pre-Allocated Zero-GC Bio-Electric Jagged Lightning Arc Ribbons (Tier 2 / Sparking!) ---
  const arcGroup = new THREE.Group();
  arcGroup.name = 'AuraBioElectricArcs';
  const arcCount = 8;
  const arcSegs = 7;
  const arcs = [];
  for (let i = 0; i < arcCount; i++) {
    const vertCount = (arcSegs + 1) * 2;
    const positions = new Float32Array(vertCount * 3);
    const indices = [];
    for (let s = 0; s < arcSegs; s++) {
      const a = s * 2;
      indices.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.90,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    arcGroup.add(mesh);
    arcs.push({ mesh, geo, mat, positions, timer: i * 0.025 });
  }
  arcGroup.visible = false;

  group.add(outerMesh, innerMesh, rimShellMesh, groundVortex, risingSpecks, arcGroup);
  tagVfxTree(group);
  group.visible = false;
  scene.add(group);

  let currentTier = 0;
  let currentSparking = false;
  let currentLightningHex = '#7dd3fc';

  return {
    group,
    setActive(active) {
      group.visible = Boolean(active);
    },
    setTier(tier = 0) {
      currentTier = Math.max(0, Math.min(2, Number(tier) || 0));
      outerMat.uniforms.uTier.value = currentTier;
      innerMat.uniforms.uTier.value = currentTier;
    },
    setSparking(active = false) {
      currentSparking = Boolean(active);
      const sv = currentSparking ? 1.0 : 0.0;
      outerMat.uniforms.uSparking.value = sv;
      innerMat.uniforms.uSparking.value = sv;
    },
    setColors(innerHex, outerHex, lightningHex = null) {
      outerMat.uniforms.uInnerColor.value.set(innerHex);
      outerMat.uniforms.uOuterColor.value.set(outerHex);
      innerMat.uniforms.uInnerColor.value.set(innerHex);
      innerMat.uniforms.uOuterColor.value.set(outerHex);
      rimShellMat.uniforms.uInnerColor.value.set(innerHex);
      rimShellMat.uniforms.uOuterColor.value.set(outerHex);
      vortexMat.uniforms.uInnerColor.value.set(innerHex);
      vortexMat.uniforms.uOuterColor.value.set(outerHex);
      _speckCol.set(innerHex);
      speckMat.color.copy(_speckCol);
      if (lightningHex) currentLightningHex = lightningHex;
    },
    update(dt, elapsedSec, intense = false, camera = null, fighterPos = null, opts = null) {
      if (!group.visible) return;

      if (opts) {
        if (opts.transformTier !== undefined) this.setTier(opts.transformTier);
        if (opts.sparking !== undefined) this.setSparking(opts.sparking);
        if (opts.lightningHex) currentLightningHex = opts.lightningHex;
      }

      outerMat.uniforms.uTime.value = elapsedSec;
      innerMat.uniforms.uTime.value = elapsedSec * 1.15 + 1.4;
      rimShellMat.uniforms.uTime.value = elapsedSec;
      vortexMat.uniforms.uTime.value = elapsedSec;

      const tierBoost = currentTier >= 2 ? 0.14 : currentTier >= 1 ? 0.06 : 0.0;
      const sparkBoost = currentSparking ? 0.16 : 0.0;
      const baseInt = (intense ? 0.98 : 0.82) + tierBoost + sparkBoost;
      outerMat.uniforms.uIntensity.value = baseInt;
      innerMat.uniforms.uIntensity.value = baseInt * 0.88;
      rimShellMat.uniforms.uIntensity.value = (intense ? 0.96 : 0.78) + tierBoost;
      vortexMat.uniforms.uIntensity.value = (intense ? 0.98 : 0.76) + sparkBoost;

      if (fighterPos) {
        group.position.set(fighterPos.x, fighterPos.y, fighterPos.z);
      }

      // Layer (a): Ground vortex ring hugs floor when near ground, softens gracefully in high flight
      const groundY = opts && Number.isFinite(opts.groundY) ? opts.groundY : null;
      const heightAboveGround = groundY !== null && fighterPos ? Math.max(0.0, fighterPos.y - groundY) : 0.0;
      const nearGround01 = Math.max(0.0, Math.min(1.0, 1.0 - heightAboveGround / 4.2));
      vortexMat.uniforms.uGroundBlend.value = nearGround01;
      groundVortex.position.y = nearGround01 > 0.05 && groundY !== null && fighterPos
        ? Math.max(-3.6, groundY - fighterPos.y + 0.06)
        : 0.05;
      const vortexScale = (intense || currentSparking ? 1.18 : 0.92) * (0.94 + 0.08 * Math.sin(elapsedSec * 14.0));
      groundVortex.scale.setScalar(vortexScale * (0.80 + nearGround01 * 0.35));

      // Gentle counter-swirl keeps 3D volumetric plasma alive from every angle
      outerMesh.rotation.y = elapsedSec * 0.45;
      innerMesh.rotation.y = -elapsedSec * 0.72;

      // Update rising backlit spark/pebble specks (zero heap allocations!)
      const camYaw = camera && fighterPos
        ? Math.atan2(camera.position.x - fighterPos.x, camera.position.z - fighterPos.z)
        : 0.0;
      _speckQuat.setFromAxisAngle(_yAxis, camYaw);
      const speckSpeed = intense || currentSparking ? 1.85 : 1.25;
      for (let i = 0; i < speckCount; i++) {
        const ang0 = speckSeeds[i * 3 + 0];
        const rad0 = speckSeeds[i * 3 + 1];
        const ph0 = speckSeeds[i * 3 + 2];
        const cycle = (elapsedSec * speckSpeed + ph0) % 1.0;
        const ang = ang0 + elapsedSec * 1.3 + cycle * 0.9;
        const r = rad0 * (1.05 - cycle * 0.38);
        const y = 0.08 + cycle * 2.45;
        const sc = Math.sin(cycle * Math.PI) * (intense || currentSparking ? 1.15 : 0.78);
        _speckPos.set(Math.cos(ang) * r, y, Math.sin(ang) * r);
        _speckScale.set(Math.max(0.01, sc), Math.max(0.01, sc * (1.0 + cycle * 0.85)), 1.0);
        _speckMat4.compose(_speckPos, _speckQuat, _speckScale);
        risingSpecks.setMatrixAt(i, _speckMat4);
      }
      risingSpecks.instanceMatrix.needsUpdate = true;

      // Layer (d): Bio-Electric Jagged Lightning Arc Ribbons (Tier 2 SSJ2 / Super Perfect Cell OR Sparking Overdrive!)
      const showBioArcs = currentTier >= 2 || currentSparking;
      arcGroup.visible = showBioArcs;
      if (showBioArcs) {
        let rx = 1.0;
        let rz = 0.0;
        let camFade = 1.0;
        if (camera && fighterPos) {
          const dx = camera.position.x - fighterPos.x;
          const dy = camera.position.y - (fighterPos.y + 1.0);
          const dz = camera.position.z - fighterPos.z;
          const dist = Math.hypot(dx, dy, dz);
          camFade = Math.max(0.0, Math.min(1.0, (dist - 1.6) / 1.8));
          const hLen = Math.hypot(dx, dz) || 1.0;
          rx = -dz / hLen;
          rz = dx / hLen;
        }
        const safeDt = dt > 0 ? dt : 0.016;
        for (let i = 0; i < arcs.length; i++) {
          const b = arcs[i];
          b.mat.opacity = (currentSparking ? 0.92 : 0.82) * camFade;
          b.timer -= safeDt;
          if (b.timer <= 0) {
            b.timer = 0.038 + Math.random() * 0.055;
            b.mat.color.set(Math.random() < 0.36 ? '#ffffff' : currentLightningHex);
            const sideSign = i % 2 === 0 ? 1.0 : -1.0;
            const baseAng = camYaw + sideSign * (Math.PI * 0.5 + (Math.random() - 0.5) * 0.85);
            const rBase = 0.56 + Math.random() * 0.34;
            const yStart = 0.16 + Math.random() * 0.72;
            const yEnd = yStart + 0.75 + Math.random() * 1.10;
            for (let s = 0; s <= arcSegs; s++) {
              const t = s / arcSegs;
              const ang = baseAng + (t - 0.5) * 0.65 + (Math.random() - 0.5) * 0.28;
              const rad = rBase + (Math.random() - 0.5) * 0.20;
              const px = Math.cos(ang) * rad;
              const py = yStart + (yEnd - yStart) * t + (Math.random() - 0.5) * 0.14;
              const pz = Math.sin(ang) * rad;
              const halfW = 0.0082 * Math.sin(t * Math.PI) + 0.0022;
              const idx = s * 6;
              b.positions[idx + 0] = px - rx * halfW;
              b.positions[idx + 1] = py;
              b.positions[idx + 2] = pz - rz * halfW;
              b.positions[idx + 3] = px + rx * halfW;
              b.positions[idx + 4] = py;
              b.positions[idx + 5] = pz + rz * halfW;
            }
            b.geo.attributes.position.needsUpdate = true;
          }
        }
      }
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
  const swordArcGeo = new THREE.TorusGeometry(0.95, 0.12, 8, 20, Math.PI * 1.12);
  swordArcGeo.rotateZ(-Math.PI * 0.56);
  swordArcGeo.scale(1.15, 0.42, 1.35);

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

    // --- F. Shining Sword Slash Crescent Wave (Future Trunks!) ---
    const swordArcMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const swordArcMesh = new THREE.Mesh(swordArcGeo, swordArcMat);
    swordArcMesh.visible = false;

    root.add(spiritGrp, bigBangGrp, hellzoneGrp, deathGrp, lanceGrp, kiOrbMesh, swordArcMesh, haloMesh);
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
      swordArcMesh,
      swordArcMat,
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

        const isSpirit = kind === 'spirit_sphere' || kind === 'solar_orb';
        const isBigBang = kind === 'big_bang' || kind === 'dragon_strike';
        const isHellzone = kind === 'hellzone_orb' || kind === 'cell_jr_blast';
        const isDeathBall = kind === 'death_ball';
        const isDeathBeam = kind === 'death_beam';
        const isSwordSlash = kind === 'sword_slash';
        const isKiOrb = !isSpirit && !isBigBang && !isHellzone && !isDeathBall && !isDeathBeam && !isSwordSlash;

        s.spiritGrp.visible = isSpirit;
        s.bigBangGrp.visible = isBigBang;
        s.hellzoneGrp.visible = isHellzone;
        s.deathGrp.visible = isDeathBall;
        s.lanceGrp.visible = isDeathBeam;
        s.swordArcMesh.visible = isSwordSlash;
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
        } else if (isSwordSlash) {
          s.root.scale.set(1.55 * pulse, 1.55 * pulse, 1.55 * pulse);
          _lookVec.set(p.pos.x + (p.vel?.x || 0), p.pos.y + (p.vel?.y || 0), p.pos.z + (p.vel?.z || 1));
          s.root.lookAt(_lookVec);
          s.swordArcMat.color.set(colHex || '#fde047');
          s.haloMesh.scale.setScalar(1.22);
          s.haloMat.opacity = 0.84;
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
        if (k === 'spirit_sphere' || k === 'solar_orb' || k === 'big_bang' || k === 'hellzone_orb' || k === 'cell_jr_blast' || k === 'death_ball' || k === 'sword_slash' || k === 'dragon_strike') {
          assignProjectile(p, used++);
        }
      }
      // Pass 2: regular ki_orb & death_beam up to slotCount
      for (let i = 0; i < total && used < slotCount; i++) {
        const p = projectiles[i];
        const k = p.kind || 'ki_orb';
        if (k !== 'spirit_sphere' && k !== 'solar_orb' && k !== 'big_bang' && k !== 'hellzone_orb' && k !== 'cell_jr_blast' && k !== 'death_ball' && k !== 'sword_slash' && k !== 'dragon_strike') {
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
  const sphereGeo = new THREE.SphereGeometry(1.0, 36, 24);
  const coneGeo = new THREE.ConeGeometry(1.05, 1.45, 48, 1, true);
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
          vec3 col = mix(chroma, vec3(0.98, 0.99, 1.0), bandOuter * 0.36);
          gl_FragColor = vec4(col, clamp(wave * uOpacity * 0.50, 0.0, 0.50));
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
      it.maxRadius = Math.min(10.5, Math.max(2.0, maxRadius * 0.72));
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
// 6. Peripheral Radial Manga Impact Speed-Line DOM/SVG Overlay
//    (Center 70% 100% clear, <= 42ms fade, zero full-screen flashing!)
// ---------------------------------------------------------------------------
export function createAnimeImpactSpeedLineOverlay() {
  if (typeof document === 'undefined') {
    return { trigger() {}, clear() {}, dispose() {} };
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

  // Build 34 crisp tapered radial manga speed-lines strictly outside center 70% clear zone
  // (in 1000x1000 viewBox, radius >= 380 guarantees center >70% diameter stays completely clear!)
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

  const grpEl = el.querySelector('#dbz-speedline-group');
  let hideTimer = null;
  let lastTriggerMs = 0;
  let reducedFlash = false;

  return {
    setReducedFlash(enabled) {
      reducedFlash = Boolean(enabled);
      if (reducedFlash) this.clear();
    },
    trigger({ hex = '#fde047', durationMs = 135 } = {}) {
      if (reducedFlash) return;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      // Photosensitivity safety cooldown: never strobe faster than ~125ms
      if (now - lastTriggerMs < 125) return;
      lastTriggerMs = now;
      if (grpEl) grpEl.setAttribute('fill', hex);
      el.style.opacity = '0.52';
      if (hideTimer) clearTimeout(hideTimer);
      const safeDur = Math.max(55, Math.min(200, durationMs));
      hideTimer = setTimeout(() => {
        el.style.opacity = '0';
        hideTimer = null;
      }, safeDur);
    },
    clear() {
      if (hideTimer) {
        clearTimeout(hideTimer);
        hideTimer = null;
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
// 7. v16.0 Pre-Allocated Raid Boss Gold/Red Telegraph Aura Ring & Stagger Halo Rig
// ---------------------------------------------------------------------------
export function createBossTelegraphAuraRig(scene) {
  const root = new THREE.Group();
  root.name = 'DBZ_v16_BossTelegraphAuraRig';

  const outerRingGeo = new THREE.TorusGeometry(1.75, 0.085, 10, 56);
  outerRingGeo.rotateX(Math.PI * 0.5);
  const innerRingGeo = new THREE.RingGeometry(0.45, 1.55, 48);
  innerRingGeo.rotateX(-Math.PI * 0.5);
  const waistRingGeo = new THREE.TorusGeometry(1.38, 0.055, 10, 48);
  waistRingGeo.rotateX(Math.PI * 0.5);
  const diamondGeo = new THREE.OctahedronGeometry(0.24, 0);
  const spikeGeo = new THREE.ConeGeometry(0.22, 0.62, 4);
  const hexGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.16, 6);
  hexGeo.rotateX(Math.PI * 0.5);

  const outerMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const innerMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.28,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const waistMat = new THREE.MeshBasicMaterial({
    color: 0xfde047,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const outerRing = new THREE.Mesh(outerRingGeo, outerMat);
  outerRing.position.y = 0.16;
  const innerDisc = new THREE.Mesh(innerRingGeo, innerMat);
  innerDisc.position.y = 0.12;
  const waistRing = new THREE.Mesh(waistRingGeo, waistMat);
  waistRing.position.y = 1.15;

  // Colorblind-safe geometric shape markers: 4 diamonds (gold parryable) vs 3 upward spikes (red unblockable)!
  const goldMarkers = new THREE.Group();
  const goldMat = new THREE.MeshBasicMaterial({
    color: 0xfde047,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const m = new THREE.Mesh(diamondGeo, goldMat);
    m.position.set(Math.cos(a) * 1.55, 1.35, Math.sin(a) * 1.55);
    goldMarkers.add(m);
  }

  const redMarkers = new THREE.Group();
  const redMat = new THREE.MeshBasicMaterial({
    color: 0xf43f5e,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const m = new THREE.Mesh(spikeGeo, redMat);
    m.position.set(Math.cos(a) * 1.65, 1.48, Math.sin(a) * 1.65);
    redMarkers.add(m);
  }

  const cyanMarkers = new THREE.Group();
  const cyanMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const m = new THREE.Mesh(hexGeo, cyanMat);
    m.position.set(Math.cos(a) * 1.62, 1.42, Math.sin(a) * 1.62);
    m.rotation.y = -a;
    cyanMarkers.add(m);
  }

  root.add(outerRing, innerDisc, waistRing, goldMarkers, redMarkers, cyanMarkers);
  tagVfxTree(root);
  root.visible = false;
  scene.add(root);

  return {
    root,
    clear() {
      root.visible = false;
    },
    update(sim, elapsedSec, fighterViews = null) {
      const rb = sim?.raidBoss;
      if (!rb || !rb.active) {
        root.visible = false;
        return;
      }
      const bossSlot = rb.slot ?? (sim.fighters?.length > 2 ? 2 : 1);
      const boss = sim.fighters?.[bossSlot];
      if (!boss || boss.hp <= 0 || boss.state === 'ko') {
        root.visible = false;
        return;
      }

      const staggered = (rb.staggeredTicks || 0) > 0;
      const tKindRaw = rb.telegraphKind ? String(rb.telegraphKind).toLowerCase() : '';
      const hasTele = Boolean(tKindRaw && tKindRaw !== 'none');
      const isCyan = tKindRaw.includes('cyan') || tKindRaw.includes('clash') || tKindRaw.includes('solar');
      const isRed = !isCyan && (tKindRaw.includes('red') || tKindRaw.includes('unblock'));
      const prog = Math.max(0.0, Math.min(1.0, Number(rb.telegraphProgress) || 0.0));

      // Sync rim highlight on FighterView even if syncFromSim wasn't passed raidBossState directly
      const fv = fighterViews?.[bossSlot];
      if (fv?.setBossTelegraph) {
        if (staggered) fv.setBossTelegraph('staggered', 0.85);
        else if (hasTele) fv.setBossTelegraph(isCyan ? 'cyan' : isRed ? 'red' : 'gold', 0.35 + prog * 0.65);
        else fv.setBossTelegraph(0, 0);
      }

      const showPhaseAura = (rb.phase || 1) >= 2;
      root.visible = staggered || hasTele || showPhaseAura;
      if (!root.visible) return;

      root.position.set(boss.pos.x, boss.pos.y, boss.pos.z);

      if (staggered) {
        outerMat.color.set('#38bdf8');
        innerMat.color.set('#bae6fd');
        waistMat.color.set('#7dd3fc');
        const pulse = 0.92 + 0.14 * Math.sin(elapsedSec * 14.0);
        outerRing.scale.setScalar(1.15 * pulse);
        innerDisc.scale.setScalar(1.05 * pulse);
        waistRing.scale.setScalar(1.08);
        waistRing.rotation.y = -elapsedSec * 5.0;
        outerMat.opacity = 0.78;
        innerMat.opacity = 0.24;
        waistMat.opacity = 0.72;
        goldMarkers.visible = false;
        redMarkers.visible = false;
        cyanMarkers.visible = true;
        cyanMarkers.rotation.y = elapsedSec * 3.6;
      } else if (hasTele) {
        const colHex = isCyan ? '#38bdf8' : isRed ? '#f43f5e' : '#fbbf24';
        const hiHex = isCyan ? '#bae6fd' : isRed ? '#fda4af' : '#fef08a';
        outerMat.color.set(colHex);
        innerMat.color.set(hiHex);
        waistMat.color.set(hiHex);
        const expand = 0.95 + prog * 0.55;
        outerRing.scale.setScalar(expand);
        innerDisc.scale.setScalar(0.32 + prog * 1.05);
        waistRing.scale.setScalar(1.0 + Math.sin(elapsedSec * 22.0) * 0.12);
        outerMat.opacity = 0.68 + prog * 0.28;
        innerMat.opacity = 0.18 + prog * 0.32;
        waistMat.opacity = 0.65 + prog * 0.30;
        goldMarkers.visible = !isRed && !isCyan;
        redMarkers.visible = isRed;
        cyanMarkers.visible = isCyan;
        goldMarkers.rotation.y = elapsedSec * 4.2;
        redMarkers.rotation.y = -elapsedSec * 5.4;
        cyanMarkers.rotation.y = elapsedSec * 4.8;
      } else {
        // Subtle Phase 2/3 ambient Raid Boss dominance ground ring
        const isPhase3 = (rb.phase || 1) >= 3;
        outerMat.color.set(isPhase3 ? '#ef4444' : '#f59e0b');
        innerMat.color.set(isPhase3 ? '#fb7185' : '#fcd34d');
        const breath = 1.0 + Math.sin(elapsedSec * 5.2) * 0.08;
        outerRing.scale.setScalar(1.05 * breath);
        innerDisc.scale.setScalar(0.85 * breath);
        outerMat.opacity = isPhase3 ? 0.52 : 0.34;
        innerMat.opacity = isPhase3 ? 0.14 : 0.08;
        waistMat.opacity = 0.0;
        goldMarkers.visible = false;
        redMarkers.visible = false;
        cyanMarkers.visible = false;
      }
    },
  };
}

// ---------------------------------------------------------------------------
// 8. v16.0 Pre-Allocated Shenron Surge Emerald-Gold Skyward Dragon Pillar Rig
// ---------------------------------------------------------------------------
export function createShenronSurgeRig(scene, count = 2) {
  const pillarGeo = new THREE.CylinderGeometry(1.4, 2.2, 48.0, 20, 1, true);
  pillarGeo.translate(0, 24.0, 0);
  const spiralRingGeo = new THREE.TorusGeometry(2.4, 0.14, 10, 48);
  spiralRingGeo.rotateX(Math.PI * 0.5);

  const items = [];
  for (let i = 0; i < count; i++) {
    const grp = new THREE.Group();
    grp.name = `DBZ_v16_ShenronSurge_${i}`;
    const pillarMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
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
        uniform float uAlpha;
        varying vec2 vUv;
        void main() {
          float spiral = 0.5 + 0.5 * sin(vUv.x * 18.8495 + vUv.y * 20.0 - uTime * 16.0);
          float vFade = smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.18, vUv.y);
          vec3 emerald = vec3(0.12, 0.88, 0.48);
          vec3 gold = vec3(1.0, 0.84, 0.20);
          vec3 col = mix(emerald, gold, smoothstep(0.30, 0.82, spiral));
          float a = vFade * (0.35 + spiral * 0.55) * uAlpha;
          if (a <= 0.008) discard;
          gl_FragColor = vec4(col, clamp(a, 0.0, 0.84));
        }
      `,
    });
    const pillar = new THREE.Mesh(pillarGeo, pillarMat);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const ringA = new THREE.Mesh(spiralRingGeo, ringMat);
    const ringB = new THREE.Mesh(spiralRingGeo, ringMat);
    grp.add(pillar, ringA, ringB);
    tagVfxTree(grp);
    grp.visible = false;
    scene.add(grp);
    items.push({ grp, pillarMat, ringA, ringB, ringMat, age: 0, maxAge: 1.55, active: false });
  }

  let cursor = 0;
  return {
    spawn(pos, { durationSec = 1.55 } = {}) {
      if (!pos) return;
      const it = items[cursor];
      cursor = (cursor + 1) % items.length;
      it.active = true;
      it.age = 0;
      it.maxAge = Math.max(0.6, durationSec);
      it.grp.position.set(pos.x, pos.y, pos.z);
      it.grp.visible = true;
    },
    clear() {
      for (const it of items) {
        it.active = false;
        it.grp.visible = false;
      }
    },
    update(dt, elapsedSec) {
      for (const it of items) {
        if (!it.active) continue;
        it.age += dt;
        if (it.age >= it.maxAge) {
          it.active = false;
          it.grp.visible = false;
          continue;
        }
        const t = it.age / it.maxAge;
        const env = t < 0.18 ? t / 0.18 : 1.0 - (t - 0.18) / 0.82;
        it.pillarMat.uniforms.uTime.value = elapsedSec;
        it.pillarMat.uniforms.uAlpha.value = Math.max(0, env);
        it.ringMat.opacity = Math.max(0, env * 0.82);
        it.ringA.position.y = 1.0 + t * 22.0;
        it.ringA.scale.setScalar(0.8 + t * 2.2);
        it.ringB.position.y = 5.5 + t * 28.0;
        it.ringB.scale.setScalar(1.2 + t * 1.8);
      }
    },
  };
}

// ---------------------------------------------------------------------------
// 9. v17.0 Perfect Cell's "Perfect Barrier" Hex-Plasma Sphere Pool (Zero-GC)
// ---------------------------------------------------------------------------
export function createPerfectBarrierPool(scene, count = 4) {
  const sphereGeo = new THREE.SphereGeometry(1.0, 36, 24);
  const ringGeo = new THREE.TorusGeometry(1.12, 0.045, 10, 48);
  const items = [];

  for (let i = 0; i < count; i++) {
    const grp = new THREE.Group();
    grp.name = `DBZ_v17_PerfectBarrier_${i}`;
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0.0 },
        uOuterColor: { value: new THREE.Color('#22c55e') },
        uCoreColor: { value: new THREE.Color('#fde047') },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vN;
        varying vec3 vV;
        varying vec3 vLocal;
        void main() {
          vLocal = normalize(position);
          float ripple = sin(vLocal.y * 14.0 - uTime * 16.0 + atan(vLocal.z, vLocal.x) * 6.0) * 0.025;
          vec3 p = position + normal * ripple;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uOpacity;
        uniform vec3 uOuterColor;
        uniform vec3 uCoreColor;
        varying vec3 vN;
        varying vec3 vV;
        varying vec3 vLocal;
        void main() {
          float ndv = abs(dot(normalize(vN), normalize(vV)));
          float rim = pow(1.0 - ndv, 1.85);
          // Bio-energy hexagonal lattice shimmer across barrier shell
          float ang = atan(vLocal.z, vLocal.x);
          float g1 = abs(sin(ang * 9.0 + vLocal.y * 9.0 - uTime * 5.0));
          float g2 = abs(sin(ang * 9.0 - vLocal.y * 9.0 + uTime * 4.0));
          float g3 = abs(sin(vLocal.y * 18.0 - uTime * 7.0));
          float hexEdge = smoothstep(0.76, 0.96, max(g1, max(g2, g3)));
          vec3 col = mix(uOuterColor, uCoreColor, clamp(rim * 0.65 + hexEdge * 0.45, 0.0, 1.0));
          float a = clamp((0.14 + rim * 0.68 + hexEdge * 0.24) * uOpacity, 0.0, 0.84);
          if (a <= 0.01) discard;
          gl_FragColor = vec4(min(col * 1.15, vec3(1.22)), a);
        }
      `,
    });
    const sphere = new THREE.Mesh(sphereGeo, mat);
    const eqMat = new THREE.MeshBasicMaterial({
      color: 0xbef264,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const eqRing = new THREE.Mesh(ringGeo, eqMat);
    eqRing.rotation.x = Math.PI * 0.5;
    grp.add(sphere, eqRing);
    tagVfxTree(grp);
    grp.visible = false;
    scene.add(grp);
    items.push({ grp, mat, eqRing, eqMat, age: 0, maxAge: 0.72, radius: 3.4, active: false });
  }

  let cursor = 0;
  return {
    spawn(pos, { outerHex = '#22c55e', coreHex = '#fde047', radius = 3.8, durationSec = 0.72 } = {}) {
      if (!pos) return;
      const it = items[cursor];
      cursor = (cursor + 1) % items.length;
      it.active = true;
      it.age = 0;
      it.maxAge = Math.max(0.25, durationSec);
      it.radius = Math.max(1.8, Math.min(9.0, radius));
      it.mat.uniforms.uOuterColor.value.set(outerHex);
      it.mat.uniforms.uCoreColor.value.set(coreHex);
      it.eqMat.color.set(coreHex);
      it.grp.position.set(pos.x, pos.y + 1.0, pos.z);
      it.grp.scale.setScalar(0.5);
      it.grp.visible = true;
    },
    clear() {
      for (const it of items) {
        it.active = false;
        it.grp.visible = false;
      }
    },
    update(dt, elapsedSec) {
      for (const it of items) {
        if (!it.active) continue;
        it.age += dt;
        if (it.age >= it.maxAge) {
          it.active = false;
          it.grp.visible = false;
          continue;
        }
        const t = it.age / it.maxAge;
        const pop = t < 0.22 ? Math.sin((t / 0.22) * Math.PI * 0.5) : 1.0;
        const fade = t > 0.65 ? Math.max(0.0, (1.0 - t) / 0.35) : 1.0;
        it.grp.scale.setScalar(it.radius * (0.45 + 0.55 * pop));
        it.mat.uniforms.uTime.value = elapsedSec;
        it.mat.uniforms.uOpacity.value = fade;
        it.eqMat.opacity = fade * 0.75;
        it.eqRing.rotation.z = elapsedSec * 5.2;
        it.eqRing.rotation.x = Math.PI * 0.5 + Math.sin(elapsedSec * 4.0) * 0.35;
      }
    },
  };
}

// ---------------------------------------------------------------------------
// 10. v17.0 Dramatic Finish Monumental Sky-Beam & Planetary Explosion Rig
//     (Zero-GC pre-allocated cinematic spectacle; strictly respects reducedFlash!)
// ---------------------------------------------------------------------------
export function createDramaticFinishRig(scene, softTex, flareTex) {
  const root = new THREE.Group();
  root.name = 'DBZ_v17_DramaticFinishRig';

  const skyBeamGeo = new THREE.CylinderGeometry(3.2, 5.4, 150.0, 28, 12, true);
  skyBeamGeo.translate(0, 75.0, 0);
  const skyBeamMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uAlpha: { value: 0 },
      uBeamColor: { value: new THREE.Color('#38bdf8') },
      uAccentColor: { value: new THREE.Color('#fde047') },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vUv = uv;
        vec3 p = position;
        float surge = sin(uv.y * 18.0 - uTime * 22.0 + uv.x * 12.566) * 0.28;
        p.x += normal.x * surge;
        p.z += normal.z * surge;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uAlpha;
      uniform vec3 uBeamColor;
      uniform vec3 uAccentColor;
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        float ndv = abs(dot(normalize(vN), normalize(vV)));
        float core = pow(ndv, 1.5);
        float helix = 0.5 + 0.5 * sin(vUv.y * 32.0 - uTime * 28.0 + vUv.x * 18.8495);
        float vFade = smoothstep(0.0, 0.06, vUv.y) * smoothstep(1.0, 0.14, vUv.y);
        vec3 col = mix(uBeamColor, uAccentColor, smoothstep(0.35, 0.85, helix) * 0.65);
        col = mix(col, vec3(1.0, 0.99, 0.94), core * 0.68);
        float a = vFade * (0.28 + core * 0.55 + helix * 0.20) * uAlpha;
        if (a <= 0.008) discard;
        gl_FragColor = vec4(min(col * 1.15, vec3(1.22)), clamp(a, 0.0, 0.88));
      }
    `,
  });
  const skyBeam = new THREE.Mesh(skyBeamGeo, skyBeamMat);

  const horizonRingGeo = new THREE.TorusGeometry(1.0, 0.12, 10, 48);
  horizonRingGeo.rotateX(Math.PI * 0.5);
  const ringMatA = new THREE.MeshBasicMaterial({
    color: 0xfde047,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const ringMatB = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const ringA = new THREE.Mesh(horizonRingGeo, ringMatA);
  const ringB = new THREE.Mesh(horizonRingGeo, ringMatB);

  const blastCoreMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    map: flareTex || softTex || null,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const blastFlare = new THREE.Mesh(new THREE.PlaneGeometry(18.0, 18.0), blastCoreMat);
  blastFlare.position.y = 4.0;

  root.add(skyBeam, ringA, ringB, blastFlare);
  tagVfxTree(root);
  root.visible = false;
  scene.add(root);

  let active = false;
  let age = 0;
  let maxAge = 2.4;
  let intensityScale = 1.0;

  return {
    root,
    trigger(pos, { beamHex = '#38bdf8', accentHex = '#fde047', durationSec = 2.4, reducedFlash = false } = {}) {
      if (!pos) return;
      active = true;
      age = 0;
      maxAge = Math.max(0.8, durationSec);
      intensityScale = reducedFlash ? 0.55 : 1.0;
      skyBeamMat.uniforms.uBeamColor.value.set(beamHex);
      skyBeamMat.uniforms.uAccentColor.value.set(accentHex);
      ringMatA.color.set(accentHex);
      ringMatB.color.set(beamHex);
      blastCoreMat.color.set(accentHex);
      root.position.set(pos.x, pos.y, pos.z);
      root.visible = true;
    },
    clear() {
      active = false;
      root.visible = false;
    },
    update(dt, elapsedSec, camera = null) {
      if (!active) return;
      age += dt;
      if (age >= maxAge) {
        active = false;
        root.visible = false;
        return;
      }
      const t = age / maxAge;
      const env = t < 0.14 ? t / 0.14 : Math.max(0.0, 1.0 - (t - 0.14) / 0.86);
      const easeOut = 1.0 - Math.pow(1.0 - t, 3.0);
      skyBeamMat.uniforms.uTime.value = elapsedSec;
      skyBeamMat.uniforms.uAlpha.value = env * intensityScale;
      const beamRadiusScale = 0.55 + easeOut * 1.45;
      skyBeam.scale.set(beamRadiusScale, 1.0, beamRadiusScale);

      ringA.position.y = 1.2 + easeOut * 14.0;
      ringA.scale.setScalar(2.5 + easeOut * 42.0);
      ringMatA.opacity = env * 0.84 * intensityScale;

      ringB.position.y = 6.0 + easeOut * 34.0;
      ringB.scale.setScalar(1.8 + easeOut * 28.0);
      ringMatB.opacity = env * 0.72 * intensityScale;

      if (camera) blastFlare.lookAt(camera.position);
      blastFlare.rotation.z = elapsedSec * 3.2;
      blastFlare.scale.setScalar(0.6 + easeOut * 2.4);
      blastCoreMat.opacity = Math.max(0, (1.0 - t * 1.4) * 0.82 * intensityScale);
    },
  };
}
