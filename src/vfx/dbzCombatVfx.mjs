/**
 * AAA Signature Dragon Ball Z 3D Aerial Combat VFX Engine (Plate 01 & Plate 05 Parity):
 *  1. Multi-Layered Hollow-Core Roaring Anime Flame Ki Aura:
 *     - 12 radially arrayed jagged DBZ flame-tongue blades (zero smooth egg parenthesis!)
 *     - Sharp cel-stepped white-hot inner spikes + saturated golden/cyan/violet outer tongues
 *     - Center-body stays 100% clear & razor-sharp + feathered radial ground energy glow
 *  2. Volumetric Triangle-Strip Anime Lightning Ribbons:
 *     - Replaces 1px WebGL lines with true tapered glowing jagged lightning mesh ribbons
 *  3. Character-Signature Super Beams matching Plate 05:
 *     - Goku: Electric cyan Kamehameha + traveling shockwave rings + star-ray muzzle flare
 *     - Vegeta: Violet-magenta Galick Gun + swirling energy rings
 *     - Piccolo: True 3D spinning helical corkscrew spiral drill (Makankosappo / Special Beam Cannon!)
 *     - Frieza: Razor-sharp crimson-magenta Death Beam laser lance + rose star flares
 *  4. Stylized Anime Sandstone Dust & Shatter Smoke Plumes + 64-Segment Dual-Tone Slash Ribbons!
 *
 * Every VFX mesh sets `userData.isVFX = true` and `depthWrite: false`.
 */

import * as THREE from 'three';
import {
  AAAVFXPool,
  SlashRibbonTrail,
  createSoftGlowTexture,
  createFeatheredImpactFlareTexture,
} from './aaa_vfx_and_hud_kit.mjs';
import { getFighterDef } from '../sim/fightersData.mjs';

function tagVfxTree(root) {
  root.traverse((o) => {
    o.userData.isVFX = true;
    o.castShadow = false;
    o.receiveShadow = false;
  });
}

/**
 * True Wispy Jagged Anime Flame-Tongue Ki Aura (Plate 01 & Plate 05 Parity!).
 * Uses pure AdditiveBlending + multi-octave ridged FBM flame licks radiating organically from
 * the fighter's oval silhouette contour—ZERO solid opaque archway, ZERO rectangular plane edge,
 * and ZERO fighter whiteout! Canyon sky & rocks shine crisply through every fiery golden/cyan tongue.
 */
function createDBZRoaringAuraRig(scene, softTex) {
  const group = new THREE.Group();
  group.name = 'AAA_DBZ_RoaringAura';

  const makeFlameMat = (phaseOffset, opacityScale) => new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uOuterColor: { value: new THREE.Color('#ff8c00') },
      uInnerColor: { value: new THREE.Color('#fde047') },
      uIntensity: { value: 0.92 },
      uOpacityScale: { value: opacityScale },
      uPhase: { value: phaseOffset },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uPhase;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        float tip = pow(uv.y, 1.5);
        p.x += sin(uv.y * 12.0 - uTime * 20.0 + uPhase * 6.283) * 0.06 * tip;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uOuterColor;
      uniform vec3 uInnerColor;
      uniform float uIntensity;
      uniform float uOpacityScale;
      uniform float uPhase;
      varying vec2 vUv;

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
      // Ridged FBM creates razor-sharp anime flame tongues & jagged electric wisps!
      float ridgedFlame(vec2 p) {
        float n1 = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
        float n2 = 1.0 - abs(vnoise(p * 2.3 + vec2(1.7, -2.4)) * 2.0 - 1.0);
        float n3 = 1.0 - abs(vnoise(p * 4.9 - vec2(3.1, 1.2)) * 2.0 - 1.0);
        return pow(n1, 1.6) * 0.56 + pow(n2, 1.8) * 0.30 + pow(n3, 2.0) * 0.14;
      }

      void main() {
        // Normalized silhouette space centered tightly around fighter body
        vec2 c = vec2((vUv.x - 0.5) * 2.0, vUv.y);
        float dx = abs(c.x);
        float scroll = uTime * 4.2 + uPhase * 7.1;

        // Sharp DBZ anime flame tongues — crisp individual upward spikes with transparent dark gaps between flames!
        float tongues = ridgedFlame(vec2(c.x * 9.5 + uPhase * 3.0, c.y * 2.2 - scroll));
        float fineSpikes = ridgedFlame(vec2(c.x * 19.0 - uPhase * 2.4, c.y * 5.2 - scroll * 1.55));
        float streaks = pow(clamp(tongues * 0.62 + fineSpikes * 0.38, 0.0, 1.0), 2.15);

        // Tight silhouette-hugging flame contour: hugs shoulders/legs closely and tapers to jagged spikes above head!
        float crownTaper = smoothstep(1.0, 0.16, c.y);
        float bodyContour = mix(0.36, 0.10, pow(clamp(c.y, 0.0, 1.0), 0.72));
        float outerLimit = bodyContour + 0.16 + streaks * (0.44 * crownTaper + 0.12);
        // Only draw flame tongues along the thin contour shell outside the body (ZERO wide vertical curtains!)
        float outerMask = smoothstep(outerLimit + 0.03, outerLimit - 0.06, dx);
        float innerCut = smoothstep(bodyContour - 0.04, bodyContour + 0.11, dx);
        float crownTop = smoothstep(0.66, 0.84, c.y) * smoothstep(0.38, 0.08, dx);
        float ringShell = clamp(max(innerCut, crownTop), 0.0, 1.0);

        // Jagged flame peak cutoff near top & safe zero-edge feather at plane borders
        float topSpikes = smoothstep(0.96 - streaks * 0.34, 0.54, c.y);
        float edgeSafe = smoothstep(0.98, 0.78, dx) * smoothstep(0.0, 0.08, c.y) * topSpikes;

        float flameVal = outerMask * ringShell * edgeSafe * (0.08 + streaks * 1.65);

        // Crisp cel-stepped razor flame spikes (clear canyon/sky shines through between individual tongues!)
        float wispyAlpha = smoothstep(0.34, 0.56, flameVal) * uOpacityScale;
        if (wispyAlpha <= 0.01) discard;

        float hotCore = smoothstep(0.58, 0.86, flameVal);
        vec3 col = mix(uOuterColor, uInnerColor, hotCore * 0.58) * uIntensity;
        // Vibrant saturated golden-amber / electric-cyan anime flame tongues (ZERO milky beige wash!)
        gl_FragColor = vec4(min(col, vec3(0.96)), clamp(wispyAlpha, 0.0, 0.58));
      }
    `,
  });

  // Layer 1: Tight contour-hugging spiky DBZ flame aura directly behind fighter silhouette
  const backMat = makeFlameMat(0.0, 0.46);
  const backGeo = new THREE.PlaneGeometry(1.56, 2.38, 10, 14);
  backGeo.translate(0, 1.18, 0);
  const backMesh = new THREE.Mesh(backGeo, backMat);
  group.add(backMesh);

  // Layer 2: Subtle offset secondary spiky flame licks for crisp anime flicker depth
  const glowFlameMat = makeFlameMat(0.47, 0.22);
  const frontGeo = new THREE.PlaneGeometry(1.42, 2.22, 8, 12);
  frontGeo.translate(0, 1.14, -0.06);
  const glowFlameMesh = new THREE.Mesh(frontGeo, glowFlameMat);
  group.add(glowFlameMesh);

  // Subtle feathered radial ground light accent
  const glowGeo = new THREE.PlaneGeometry(2.4, 2.4);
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
  group.add(groundGlow);

  tagVfxTree(group);
  group.visible = false;
  scene.add(group);

  return {
    group,
    setActive(active) {
      group.visible = Boolean(active);
    },
    setColors(innerHex, outerHex) {
      backMat.uniforms.uInnerColor.value.set(innerHex);
      backMat.uniforms.uOuterColor.value.set(outerHex);
      glowFlameMat.uniforms.uInnerColor.value.set(innerHex);
      glowFlameMat.uniforms.uOuterColor.value.set(outerHex);
      glowMat.color.set(outerHex);
    },
    update(dt, elapsedSec, intense = false, camera = null, fighterPos = null) {
      if (!group.visible) return;
      backMat.uniforms.uTime.value = elapsedSec;
      glowFlameMat.uniforms.uTime.value = elapsedSec * 1.15 + 1.4;
      backMat.uniforms.uIntensity.value = intense ? 0.96 : 0.78;
      glowFlameMat.uniforms.uIntensity.value = intense ? 0.82 : 0.64;

      if (camera && fighterPos) {
        const dx = camera.position.x - fighterPos.x;
        const dz = camera.position.z - fighterPos.z;
        const len = Math.hypot(dx, dz) || 1;
        const nx = dx / len;
        const nz = dz / len;
        group.position.set(fighterPos.x - nx * 0.30, fighterPos.y, fighterPos.z - nz * 0.30);
        const yaw = Math.atan2(dx, dz);
        backMesh.rotation.y = yaw;
        glowFlameMesh.rotation.y = yaw;
      }

      const pulse = 0.94 + 0.10 * Math.sin(elapsedSec * 16.0);
      groundGlow.scale.setScalar(pulse * (intense ? 1.1 : 0.88));
      glowMat.opacity = (intense ? 0.22 : 0.14) + 0.04 * Math.sin(elapsedSec * 16.0);
    },
  };
}

/**
 * True Volumetric Triangle-Strip Anime Lightning Ribbons!
 * Solves Windows WebGL 1px line clamping by rendering tapered, glowing jagged lightning bolts
 * that crackle vividly around Super Saiyan / Ki-Charging warriors (Plate 01 & Plate 05 parity!).
 */
function createVolumetricLightningRig(scene) {
  const group = new THREE.Group();
  group.name = 'AAA_DBZ_LightningRibbons';
  const boltCount = 7;
  const segs = 8;
  const bolts = [];

  for (let i = 0; i < boltCount; i++) {
    const vertCount = (segs + 1) * 2;
    const positions = new Float32Array(vertCount * 3);
    const indices = [];
    for (let s = 0; s < segs; s++) {
      const a = s * 2;
      indices.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.userData.isVFX = true;
    group.add(mesh);
    bolts.push({ mesh, geo, mat, positions, timer: i * 0.03 });
  }

  group.visible = false;
  scene.add(group);

  return {
    group,
    update(dt, pos, colorHex, active, camera = null) {
      group.visible = active;
      if (!active) return;
      group.position.set(pos.x, pos.y, pos.z);

      // Compute camera right vector & near-camera distance fade so bolts NEVER slice across the lens or face!
      let rx = 1, ry = 0, rz = 0;
      let camYaw = 0;
      let camFade = 1.0;
      if (camera) {
        const dx = camera.position.x - pos.x;
        const dy = camera.position.y - (pos.y + 1.0);
        const dz = camera.position.z - pos.z;
        const dist = Math.hypot(dx, dy, dz);
        camFade = Math.max(0.0, Math.min(1.0, (dist - 1.8) / 2.0));
        const len = Math.hypot(dx, dz) || 1;
        rx = -dz / len;
        rz = dx / len;
        camYaw = Math.atan2(dz, dx);
      }

      for (let i = 0; i < bolts.length; i++) {
        const b = bolts[i];
        b.mat.opacity = 0.82 * camFade;
        b.timer -= dt;
        if (b.timer <= 0) {
          b.timer = 0.045 + Math.random() * 0.07;
          b.mat.color.set(Math.random() < 0.35 ? '#fef9c3' : colorHex);
          // Place lightning arcs strictly along LEFT/RIGHT silhouette flanks (never across fighter's face!)
          const sideSign = i % 2 === 0 ? 1.0 : -1.0;
          const baseAng = camYaw + sideSign * (Math.PI * 0.5 + (Math.random() - 0.5) * 0.72);
          const rBase = 0.64 + Math.random() * 0.36;
          const yStart = 0.18 + Math.random() * 0.65;
          const yEnd = yStart + 0.65 + Math.random() * 0.95;

          for (let s = 0; s <= segs; s++) {
            const t = s / segs;
            const ang = baseAng + (t - 0.5) * 0.55 + (Math.random() - 0.5) * 0.24;
            const r = rBase + (Math.random() - 0.5) * 0.22;
            const px = Math.cos(ang) * r;
            const py = yStart + (yEnd - yStart) * t + (Math.random() - 0.5) * 0.14;
            const pz = Math.sin(ang) * r;
            // Razor-sleek anime bio-lightning width (halfW <= 0.0075!)
            const halfW = 0.0068 * Math.sin(t * Math.PI) + 0.0018;
            const idx = s * 6;
            b.positions[idx + 0] = px - rx * halfW;
            b.positions[idx + 1] = py - ry * halfW;
            b.positions[idx + 2] = pz - rz * halfW;
            b.positions[idx + 3] = px + rx * halfW;
            b.positions[idx + 4] = py + ry * halfW;
            b.positions[idx + 5] = pz + rz * halfW;
          }
          b.geo.attributes.position.needsUpdate = true;
        }
      }
    },
  };
}

/** Build a true 3D helical corkscrew spiral tube mesh for Piccolo's Special Beam Cannon (Plate 05!) */
function createSpiralHelixGeometry(turns = 7, radius = 0.62, tubeRadius = 0.085) {
  const pts = [];
  const steps = turns * 18;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const ang = t * turns * Math.PI * 2.0;
    const r = radius * (0.55 + 0.45 * Math.sin(t * Math.PI));
    pts.push(new THREE.Vector3(Math.cos(ang) * r, Math.sin(ang) * r, t));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, steps, tubeRadius, 7, false);
}

/**
 * Character-Signature Super Beam Rig:
 *  - Kamehameha / Galick Gun: HDR white core + scrolling helical plasma sheath + traveling rings + star muzzle
 *  - Piccolo Special Beam Cannon: Razor-sharp golden needle core + spinning 3D corkscrew purple-gold helix!
 *  - Frieza Death Beam / Wave: Sleek razor crimson-magenta lance + blazing rose star-rays!
 */
function createAnimeSuperBeamRig(scene, softTex, flareTex) {
  const group = new THREE.Group();
  group.name = 'AAA_DBZ_SuperBeam';

  const coreGeo = new THREE.CylinderGeometry(0.19, 0.19, 1.0, 20, 1, true);
  coreGeo.rotateX(Math.PI / 2);
  coreGeo.translate(0, 0, 0.5);
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const core = new THREE.Mesh(coreGeo, coreMat);

  const sheathGeo = new THREE.CylinderGeometry(0.64, 0.58, 1.0, 28, 14, true);
  sheathGeo.rotateX(Math.PI / 2);
  sheathGeo.translate(0, 0, 0.5);
  const sheathMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color('#38bdf8') },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vUv = uv;
        vec3 p = position;
        float ripple = sin(uv.y * 20.0 - uTime * 30.0 + uv.x * 12.566) * 0.07;
        p.x += normal.x * ripple;
        p.y += normal.y * ripple;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.55);
        float helix = 0.5 + 0.5 * sin(vUv.y * 28.0 - uTime * 36.0 + vUv.x * 12.566);
        float bands = smoothstep(0.32, 0.78, helix);
        vec3 col = mix(uColor * 0.92, vec3(0.96, 0.98, 1.0), bands * 0.22);
        float a = clamp((0.20 + fres * 0.44) * (0.42 + bands * 0.58), 0.0, 0.54);
        gl_FragColor = vec4(min(col, vec3(1.05)), a);
      }
    `,
  });
  const sheath = new THREE.Mesh(sheathGeo, sheathMat);

  // Dedicated 3D spinning helical corkscrew mesh (enabled for Piccolo's Special Beam Cannon!)
  const helixGeo = createSpiralHelixGeometry(7, 0.72, 0.09);
  const helixMat = new THREE.MeshBasicMaterial({
    color: 0xc084fc,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const helixMesh = new THREE.Mesh(helixGeo, helixMat);
  helixMesh.visible = false;

  const muzzleGeo = new THREE.SphereGeometry(0.58, 20, 16);
  const muzzleMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    map: softTex,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const muzzle = new THREE.Mesh(muzzleGeo, muzzleMat);

  const muzzleFlareMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    map: flareTex,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const muzzleFlare = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 3.8), muzzleFlareMat);

  // 4 Traveling concentric shockwave rings racing down the beam shaft
  const beamRings = [];
  const ringGeo = new THREE.TorusGeometry(0.88, 0.085, 8, 28);
  for (let i = 0; i < 4; i++) {
    const rm = new THREE.MeshBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const r = new THREE.Mesh(ringGeo, rm);
    group.add(r);
    beamRings.push({ mesh: r, mat: rm, phase: i * 0.25 });
  }

  group.add(core, sheath, helixMesh, muzzle, muzzleFlare);
  tagVfxTree(group);
  group.visible = false;
  scene.add(group);

  return { group, core, sheath, sheathMat, helixMesh, helixMat, muzzle, muzzleMat, muzzleFlare, muzzleFlareMat, beamRings };
}

/** Stylized billowing canyon dust/smoke puff pool (matches Plate 01 boulder smash smoke plumes!) */
function createDustSmokePool(scene, softTex, count = 48) {
  const puffs = [];
  const geo = new THREE.PlaneGeometry(1.0, 1.0);
  for (let i = 0; i < count; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xd9a77c,
      map: softTex,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.userData.isVFX = true;
    scene.add(mesh);
    puffs.push({ mesh, mat, vel: new THREE.Vector3(), age: 0, maxAge: 1, baseScale: 2, active: false });
  }
  let cursor = 0;
  return {
    spawn(pos, { count: n = 8, colorHex = '#d6a47c', spread = 2.8, speed = 5.5, scale = 3.2, life = 0.85 } = {}) {
      for (let i = 0; i < n; i++) {
        const p = puffs[cursor];
        cursor = (cursor + 1) % puffs.length;
        p.active = true;
        p.age = 0;
        p.maxAge = life * (0.75 + Math.random() * 0.5);
        p.baseScale = scale * (0.7 + Math.random() * 0.65);
        p.mat.color.set(colorHex);
        p.mesh.position.set(
          pos.x + (Math.random() - 0.5) * spread,
          pos.y + Math.random() * spread * 0.5,
          pos.z + (Math.random() - 0.5) * spread
        );
        p.vel.set(
          (Math.random() - 0.5) * speed,
          1.5 + Math.random() * speed * 0.7,
          (Math.random() - 0.5) * speed
        );
        p.mesh.visible = true;
      }
    },
    clear() {
      for (const p of puffs) { p.active = false; p.mesh.visible = false; }
    },
    update(dt, camera) {
      for (const p of puffs) {
        if (!p.active) continue;
        p.age += dt;
        if (p.age >= p.maxAge) {
          p.active = false;
          p.mesh.visible = false;
          continue;
        }
        const t = p.age / p.maxAge;
        p.mesh.position.addScaledVector(p.vel, dt);
        p.vel.multiplyScalar(0.95);
        const s = p.baseScale * (0.55 + t * 1.45);
        p.mesh.scale.setScalar(s);
        p.mat.opacity = Math.sin(t * Math.PI) * 0.52;
        if (camera) p.mesh.lookAt(camera.position);
      }
    },
  };
}

export class DBZCombatVFX {
  constructor(scene) {
    this.scene = scene;
    this.pool = new AAAVFXPool(scene, { maxParticles: 2000, maxRings: 40, maxTelegraphs: 8 });
    this.softTex = createSoftGlowTexture(128);
    this.flareTex = createFeatheredImpactFlareTexture(14, 256);
    this.dustPool = createDustSmokePool(scene, this.softTex, 56);
    this.ribbonTrails = [];

    // Per-fighter 64-segment Dragon Dash & Melee Slash ribbons + Roaring Jagged Flame Ki Aura + Volumetric Lightning
    this.fighterFx = [0, 1].map((slot) => {
      const hex = slot === 0 ? '#38bdf8' : '#c084fc';
      const edgeHex = slot === 0 ? '#fef08a' : '#f5d0fe';
      const trail = new SlashRibbonTrail(scene, { controlPoints: 16, renderSegments: 64, hex, edgeHex });
      const meleeTrail = new SlashRibbonTrail(scene, { controlPoints: 10, renderSegments: 64, hex: '#ff9e00', edgeHex: '#fef3c7' });
      this.ribbonTrails.push(trail, meleeTrail);

      const animeAura = createDBZRoaringAuraRig(scene, this.softTex);
      const lightning = createVolumetricLightningRig(scene);
      const auraLight = new THREE.PointLight(0xffb703, 0, 12, 1.7);
      scene.add(auraLight);

      return { trail, meleeTrail, animeAura, lightning, auraLight, slashTimer: 0 };
    });

    // Pooled Ki Blast Energy Orbs (HDR white core + tinted rotating star-flare halo!)
    this.kiOrbMeshes = [];
    const orbCoreGeo = new THREE.SphereGeometry(0.28, 14, 10);
    const orbHaloGeo = new THREE.PlaneGeometry(1.65, 1.65);
    for (let i = 0; i < 24; i++) {
      const g = new THREE.Group();
      const coreMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.98,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const haloMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        map: this.flareTex,
        transparent: true,
        opacity: 0.94,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      const core = new THREE.Mesh(orbCoreGeo, coreMat);
      const halo = new THREE.Mesh(orbHaloGeo, haloMat);
      g.add(core, halo);
      tagVfxTree(g);
      g.visible = false;
      scene.add(g);
      this.kiOrbMeshes.push({ group: g, halo, haloMat });
    }

    // Character-Signature Super Beam Rigs
    this.beamViews = [0, 1].map(() => createAnimeSuperBeamRig(scene, this.softTex, this.flareTex));

    // Mid-Air Beam Clash Central Structured Plasma Sphere + Saturated Amber-Cyan Corona (ZERO overblown white blob!)
    const clashGeo = new THREE.SphereGeometry(1.0, 24, 18);
    this.clashCoreMat = new THREE.ShaderMaterial({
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
          float rim = pow(1.0 - ndv, 1.8);
          vec3 coreCol = mix(vec3(0.18, 0.72, 1.0), vec3(1.0, 0.72, 0.14), rim);
          vec3 hotCenter = mix(coreCol, vec3(0.98, 0.95, 0.80), pow(ndv, 3.2) * 0.55);
          float a = clamp(0.32 + rim * 0.48, 0.0, 0.76);
          gl_FragColor = vec4(hotCenter * 0.92, a);
        }
      `,
    });
    this.clashSphere = new THREE.Mesh(clashGeo, this.clashCoreMat);
    this.clashSphere.visible = false;
    this.clashSphere.userData.isVFX = true;
    scene.add(this.clashSphere);

    this.clashHaloMat = new THREE.MeshBasicMaterial({
      color: 0xff9e00,
      map: this.flareTex,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.clashHalo = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 7.2), this.clashHaloMat);
    this.clashHalo.visible = false;
    this.clashHalo.userData.isVFX = true;
    scene.add(this.clashHalo);

    // Plate 05 Roster Signature Energy Showcase Rig (Goku Kamehameha Charge Orb, Piccolo Helical Drill, Frieza Death Beam!)
    this.rosterFxGroup = new THREE.Group();
    this.rosterFxGroup.name = 'AAA_DBZ_RosterSignatureFX';
    this.rosterFxGroup.visible = false;

    // 1. Goku Kamehameha charging sphere + electric cyan star flare (compact so Goku's face stays 100% clear!)
    this.rosterGokuOrb = new THREE.Group();
    const gokuCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.96, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    this.rosterGokuFlare = new THREE.Mesh(
      new THREE.PlaneGeometry(0.72, 0.72),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, map: this.flareTex, transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })
    );
    const gokuGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.56, 0.56),
      new THREE.MeshBasicMaterial({ color: 0x0ea5e9, map: this.softTex, transparent: true, opacity: 0.78, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })
    );
    this.rosterGokuOrb.add(gokuCore, this.rosterGokuFlare, gokuGlow);
    this.rosterFxGroup.add(this.rosterGokuOrb);

    // 2. Piccolo Makankosappo (Special Beam Cannon) sleek tapered needle drill + glowing magenta corkscrew (clears Frieza cleanly!)
    this.rosterPiccoloBeam = new THREE.Group();
    const picPts = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      const ang = t * Math.PI * 7.0;
      // Swell smoothly along shaft then taper cleanly to a sharp piercing drill point at tip!
      const env = Math.sin(t * Math.PI * 0.92);
      const rad = 0.018 + env * 0.095;
      picPts.push(new THREE.Vector3(Math.cos(ang) * rad, Math.sin(ang) * rad, t * 0.66));
    }
    const picCurve = new THREE.CatmullRomCurve3(picPts);
    const picHelix = new THREE.Mesh(
      new THREE.TubeGeometry(picCurve, 44, 0.013, 8, false),
      new THREE.MeshBasicMaterial({ color: 0xe879f9, transparent: true, opacity: 0.92, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    // Razor-sharp tapered ConeGeometry needle drill core (ZERO blunt cylinder end!)
    const picCoreGeo = new THREE.ConeGeometry(0.032, 0.70, 14, 1, true);
    picCoreGeo.rotateX(Math.PI * 0.5);
    picCoreGeo.translate(0, 0, 0.35);
    const picCore = new THREE.Mesh(
      picCoreGeo,
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    this.rosterPiccoloFlare = new THREE.Mesh(
      new THREE.PlaneGeometry(0.52, 0.52),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, map: this.flareTex, transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })
    );
    this.rosterPiccoloBeam.add(picHelix, picCore, this.rosterPiccoloFlare);
    this.rosterFxGroup.add(this.rosterPiccoloBeam);

    // 3. Frieza crimson-magenta Death Beam tapered laser lance + bright rose star flare!
    this.rosterFriezaBeam = new THREE.Group();
    const frCoreGeo = new THREE.ConeGeometry(0.024, 1.38, 12, 1, true);
    frCoreGeo.rotateX(Math.PI * 0.5);
    frCoreGeo.translate(0, 0, 0.69);
    const frCore = new THREE.Mesh(
      frCoreGeo,
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    const frSheathGeo = new THREE.ConeGeometry(0.072, 1.38, 14, 1, true);
    frSheathGeo.rotateX(Math.PI * 0.5);
    frSheathGeo.translate(0, 0, 0.69);
    const frSheath = new THREE.Mesh(
      frSheathGeo,
      new THREE.MeshBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.72, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    this.rosterFriezaFlare = new THREE.Mesh(
      new THREE.PlaneGeometry(0.68, 0.68),
      new THREE.MeshBasicMaterial({ color: 0xfb7185, map: this.flareTex, transparent: true, opacity: 0.94, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })
    );
    this.rosterFriezaBeam.add(frCore, frSheath, this.rosterFriezaFlare);
    this.rosterFxGroup.add(this.rosterFriezaBeam);

    tagVfxTree(this.rosterFxGroup);
    scene.add(this.rosterFxGroup);

    this._elapsed = 0;
  }

  setRosterShowcaseFx(active, { gokuView, piccoloView, friezaView, gokuPos, piccoloPos, friezaPos } = {}, camera = null) {
    this.rosterFxGroup.visible = Boolean(active);
    if (!active) return;
    if (gokuPos || gokuView) {
      const hl = gokuView?.getBoneWorldPos('Hand.L');
      const hr = gokuView?.getBoneWorldPos('Hand.R');
      const orbPos = (hl && hr)
        ? hl.clone().lerp(hr, 0.5).add(new THREE.Vector3(0, 0.04, 0.14))
        : new THREE.Vector3(gokuPos.x + 0.04, gokuPos.y + 1.06, gokuPos.z + 0.36);
      this.rosterGokuOrb.position.copy(orbPos);
      if (camera) this.rosterGokuOrb.lookAt(camera.position);
      this.rosterGokuFlare.rotation.z = this._elapsed * 4.5 + 0.4;
    }
    if (piccoloPos || piccoloView) {
      // Anchor Special Beam Cannon directly to Piccolo's extended fingertips (HandL/HandR sanitized bone lookup!)
      const ph = piccoloView?.getBoneWorldPos('Hand.L') || piccoloView?.getBoneWorldPos('Hand.R');
      const origin = ph
        ? ph.clone().add(new THREE.Vector3(0.02, 0.05, 0.08))
        : new THREE.Vector3(piccoloPos.x + 0.14, piccoloPos.y + 1.38, piccoloPos.z + 0.34);
      this.rosterPiccoloBeam.position.copy(origin);
      // Aim cleanly upward-right so Piccolo's spiral drill clears Frieza completely!
      this.rosterPiccoloBeam.lookAt(origin.x + 0.65, origin.y + 0.46, origin.z + 0.55);
      if (camera) this.rosterPiccoloFlare.lookAt(camera.position);
    }
    if (friezaPos || friezaView) {
      // Anchor Death Beam directly to Frieza's outstretched LEFT fingertip bone (HandL, matching Plate 05!)
      const fh = friezaView?.getBoneWorldPos('Hand.L') || friezaView?.getBoneWorldPos('Hand.R');
      const origin = fh
        ? fh.clone().add(new THREE.Vector3(0.06, 0.02, 0.04))
        : new THREE.Vector3(friezaPos.x + 0.36, friezaPos.y + 1.12, friezaPos.z + 0.24);
      this.rosterFriezaBeam.position.copy(origin);
      this.rosterFriezaBeam.lookAt(origin.x + 1.30, origin.y + 0.32, origin.z + 0.36);
      if (camera) this.rosterFriezaFlare.lookAt(camera.position);
    }
  }

  clearTransientVfx() {
    for (const r of this.pool.rings) { r.active = false; r.mesh.visible = false; }
    for (const c of this.pool.crescents) { c.active = false; c.mesh.visible = false; }
    for (const fl of this.pool.flares) { fl.active = false; fl.mesh.visible = false; }
    for (let i = 0; i < this.pool.maxParticles; i++) {
      this.pool.pLife[i] = 0;
      this.pool.pPos[i * 3 + 1] = -9999;
    }
    this.pool.points.geometry.attributes.position.needsUpdate = true;
    this.dustPool.clear();
    for (const bv of this.beamViews) bv.group.visible = false;
    for (const m of this.kiOrbMeshes) m.group.visible = false;
    for (const fx of this.fighterFx) {
      fx.slashTimer = 0;
      fx.animeAura.setActive(false);
      fx.lightning.group.visible = false;
      fx.auraLight.intensity = 0;
      for (let k = 0; k < 16; k++) {
        fx.trail.pushSample({ x: 0, y: -999, z: 0 }, { x: 0, y: -999, z: 0 }, false);
        fx.meleeTrail.pushSample({ x: 0, y: -999, z: 0 }, { x: 0, y: -999, z: 0 }, false);
      }
      fx.trail.mesh.visible = false;
      fx.meleeTrail.mesh.visible = false;
    }
    this.clashSphere.visible = false;
    this.clashHalo.visible = false;
    this.rosterFxGroup.visible = false;
  }

  handleSimEvents(events, fighters, fighterViews, audio, cameraRig, worldZones, camera = null) {
    for (const ev of events) {
      if (ev.type === 'attack_whiff_vfx') {
        const fx = this.fighterFx[ev.slot];
        if (fx) fx.slashTimer = 0.22;
        this.pool.spawnSlashCrescent(ev.pos, { hex: ev.colorHex || '#ff9e00', radius: 2.0, durationSec: 0.22 });
        this.pool.spawnBurst(ev.pos, { hex: ev.colorHex || '#fbbf24', count: 18, speed: 11.0, lifeSec: 0.28, gravity: -4.0 });
        if (audio) audio.playImpact('energy_cast', ev.pos, 0.45);
      } else if (ev.type === 'melee_hit') {
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: ev.isHeavy ? '#ff9e00' : '#fde047', scale: ev.isHeavy ? 4.8 : 2.8, durationSec: 0.22 });
        this.pool.spawnBurst(ev.pos, { hex: '#ff9e00', count: ev.isHeavy ? 52 : 24, speed: ev.isHeavy ? 22 : 13, lifeSec: 0.42, gravity: -6.0 });
        if (ev.isHeavy) {
          this.pool.spawnShockwaveRing(ev.pos, { hex: '#fbbf24', maxRadius: 7.8, durationSec: 0.36 });
          this.dustPool.spawn(ev.pos, { count: 6, scale: 2.4, speed: 5.5, life: 0.65 });
        }
        if (fighterViews[ev.victimSlot]) fighterViews[ev.victimSlot].triggerHitFlash();
        if (cameraRig) cameraRig.addTrauma(ev.isHeavy ? 0.56 : 0.26);
        if (audio) audio.playImpact('melee_hit', ev.pos, ev.isHeavy ? 1.0 : 0.65);
      } else if (ev.type === 'z_vanish') {
        if (ev.departPos) {
          this.pool.spawnImpactFlare(ev.departPos, camera, { hex: '#e0f2fe', scale: 3.8, durationSec: 0.2 });
          this.pool.spawnBurst(ev.departPos, { hex: '#bae6fd', count: 28, speed: 16, lifeSec: 0.26, gravity: 0 });
        }
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: '#38bdf8', scale: 4.2, durationSec: 0.22 });
        this.pool.spawnShockwaveRing(ev.pos, { hex: '#e0f2fe', maxRadius: 5.6, durationSec: 0.26 });
        if (cameraRig) cameraRig.addTrauma(0.32);
        if (audio) audio.playImpact('energy_cast', ev.pos, 0.9);
      } else if (ev.type === 'super_saiyan_transform') {
        this.pool.spawnShockwaveRing(ev.pos, { hex: ev.auraHex || '#fbbf24', maxRadius: 7.5, durationSec: 0.46 });
        this.pool.spawnImpactFlare({ x: ev.pos.x, y: ev.pos.y + 1.2, z: ev.pos.z }, camera, { hex: '#fef08a', scale: 5.2, durationSec: 0.36 });
        this.pool.spawnBurst(ev.pos, { hex: '#fbbf24', count: 90, speed: 26, lifeSec: 0.7, gravity: 5.0 });
        this.dustPool.spawn(ev.pos, { count: 12, scale: 3.6, speed: 8.5, life: 0.95 });
        if (cameraRig) cameraRig.addTrauma(0.8);
        if (audio) audio.playImpact('explosion', ev.pos, 0.95);
      } else if (ev.type === 'formation_shattered') {
        if (worldZones) worldZones.onFormationShattered(ev);
        this.pool.spawnShockwaveRing(ev.pos, { hex: '#d97706', maxRadius: 14.0, durationSec: 0.48 });
        this.pool.spawnBurst(ev.pos, { hex: '#c2814c', count: 80, speed: 24, lifeSec: 0.75, gravity: -18.0 });
        this.dustPool.spawn(ev.pos, { count: 16, colorHex: '#c98e62', spread: 4.2, scale: 4.8, speed: 7.5, life: 1.25 });
        if (cameraRig) cameraRig.addTrauma(0.72);
        if (audio) audio.playImpact('explosion', ev.pos, 1.0);
      } else if (ev.type === 'beam_clash_started') {
        this.pool.spawnShockwaveRing(ev.pos, { hex: '#fbbf24', maxRadius: 18.0, durationSec: 0.55 });
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: '#ffffff', scale: 8.8, durationSec: 0.35 });
        if (cameraRig) cameraRig.addTrauma(0.84);
        if (audio) audio.playImpact('explosion', ev.pos, 0.9);
      } else if (ev.type === 'beam_clash_surge') {
        this.pool.spawnShockwaveRing(ev.pos, { hex: '#38bdf8', maxRadius: 10.0, durationSec: 0.32 });
        if (cameraRig) cameraRig.addTrauma(0.36);
        if (audio) audio.playImpact('energy_cast', ev.pos, 0.75);
      } else if (ev.type === 'beam_clash_resolved' || ev.type === 'beam_hit') {
        this.pool.spawnShockwaveRing(ev.pos, { hex: '#ff9e00', maxRadius: 20.0, durationSec: 0.6 });
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: '#fef08a', scale: 10.2, durationSec: 0.44 });
        this.pool.spawnBurst(ev.pos, { hex: '#38bdf8', count: 96, speed: 28, lifeSec: 0.72, gravity: -3.0 });
        this.dustPool.spawn(ev.pos, { count: 14, scale: 4.4, speed: 9.0, life: 1.1 });
        if (fighterViews[ev.loserSlot ?? ev.victimSlot]) fighterViews[ev.loserSlot ?? ev.victimSlot].triggerHitFlash();
        if (cameraRig) cameraRig.addTrauma(0.95);
        if (audio) audio.playImpact('explosion', ev.pos, 1.0);
      } else if (ev.type === 'water_wake') {
        if (worldZones) worldZones.disturbWater(ev.pos.x, ev.pos.z, 0.75);
        this.pool.spawnShockwaveRing(ev.pos, { hex: '#bae6fd', maxRadius: 5.4, durationSec: 0.34 });
        this.pool.spawnBurst(ev.pos, { hex: '#e0f2fe', count: 18, speed: 9.5, lifeSec: 0.38, gravity: -14.0 });
        if (audio) audio.playFootstep('water', ev.pos, 0.65);
      } else if (ev.type === 'ki_hit' || ev.type === 'ki_deflected') {
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: ev.colorHex || '#38bdf8', scale: 2.8, durationSec: 0.18 });
        this.pool.spawnBurst(ev.pos, { hex: ev.colorHex || '#38bdf8', count: 20, speed: 14, lifeSec: 0.3, gravity: -4.0 });
        if (audio) audio.playImpact('energy_cast', ev.pos, 0.55);
      }
    }
  }

  update(dt, sim, camera) {
    this._elapsed += dt;
    this.pool.update(dt);
    this.dustPool.update(dt, camera);

    // 1. Update Roaring Jagged Flame Ki Auras, Volumetric Lightning Ribbons & 64-Seg Flight/Slash Ribbons
    for (let i = 0; i < 2; i++) {
      const f = sim.fighters[i];
      const fx = this.fighterFx[i];
      const def = getFighterDef(f.fighterId);

      const isKo = f.state === 'ko' || f.hp <= 0;
      const auraActive =
        !isKo &&
        (f.state === 'ki_charge' ||
          f.state === 'transform' ||
          f.state === 'dragon_dash' ||
          f.state === 'beam_charge' ||
          f.state === 'beam_clash' ||
          f.isAwakened ||
          f.sparkingMode);

      const intense = f.state === 'ki_charge' || f.state === 'transform' || f.state === 'beam_clash' || f.sparkingMode;
      const outerHex = f.isAwakened
        ? (def.awakenedAuraHex || '#ff9e00')
        : f.sparkingMode
          ? '#ff9e00'
          : (def.auraHex || '#38bdf8');
      const innerHex = f.isAwakened ? '#fffbeb' : (f.fighterId === 'frieza' ? '#fce7f3' : '#e0f2fe');

      fx.animeAura.setActive(auraActive);
      if (auraActive) {
        fx.animeAura.group.position.set(f.pos.x, f.pos.y, f.pos.z);
        fx.animeAura.setColors(innerHex, outerHex);
        const sc = intense ? 1.12 : f.isAwakened ? 1.02 : 0.90;
        fx.animeAura.group.scale.set(sc, sc * (1.0 + Math.sin(this._elapsed * 19) * 0.04), sc);
        fx.animeAura.update(dt, this._elapsed, intense, camera, f.pos);

        fx.auraLight.position.set(f.pos.x, f.pos.y + 1.25, f.pos.z);
        fx.auraLight.color.set(outerHex);
        fx.auraLight.intensity = intense ? 1.8 : f.isAwakened ? 1.1 : 0.6;

        if ((intense || f.isAwakened) && Math.random() < (intense ? 0.65 : 0.30)) {
          this.pool.spawnBurst(
            { x: f.pos.x + (Math.random() - 0.5) * 1.6, y: f.pos.y + 0.25, z: f.pos.z + (Math.random() - 0.5) * 1.6 },
            { hex: outerHex, count: 2, speed: 7.5, lifeSec: 0.38, gravity: 16.0 }
          );
        }
      } else {
        fx.auraLight.intensity = 0;
      }

      // Thick Volumetric Jagged Anime Lightning Ribbons
      const lightningOn = !isKo && (f.isAwakened || f.state === 'ki_charge' || f.state === 'transform' || f.sparkingMode);
      fx.lightning.update(dt, f.pos, f.isAwakened ? '#fef08a' : (f.fighterId === 'vegeta' ? '#38bdf8' : '#7dd3fc'), lightningOn, camera);

      // 64-Segment Dragon Dash Flight Ribbon Contrail
      const dashRibbonOn = f.state === 'dragon_dash' || f.state === 'z_step' || f.hitstunTicks > 6;
      if (dashRibbonOn) {
        fx.trail.mesh.visible = true;
        fx.trail.mesh.material.color.set(f.isAwakened ? '#fbbf24' : def.beamHex);
        fx.trail.pushSample(
          { x: f.pos.x, y: f.pos.y + 0.6, z: f.pos.z },
          { x: f.pos.x, y: f.pos.y + 1.6, z: f.pos.z },
          true
        );
      } else {
        fx.trail.pushSample(f.pos, f.pos, false);
      }

      // 64-Segment Melee / Ki Slash Ribbon
      if (fx.slashTimer > 0) {
        fx.meleeTrail.mesh.visible = true;
        fx.slashTimer = Math.max(0, fx.slashTimer - dt);
        const ang = (0.22 - fx.slashTimer) * 16.0;
        const base = { x: f.pos.x + f.facingDir.x * 0.6, y: f.pos.y + 1.15, z: f.pos.z + f.facingDir.z * 0.6 };
        const tip = {
          x: base.x + Math.cos(ang + f.yaw) * 2.05,
          y: base.y + Math.sin(ang * 0.8) * 0.9,
          z: base.z + Math.sin(ang + f.yaw) * 2.05,
        };
        fx.meleeTrail.pushSample(base, tip, true);
      } else {
        fx.meleeTrail.pushSample(f.pos, f.pos, false);
      }
    }

    // 2. Sync Homing Ki Blast Projectiles
    for (let i = 0; i < this.kiOrbMeshes.length; i++) {
      const m = this.kiOrbMeshes[i];
      const p = sim.kiProjectiles[i];
      if (p) {
        m.group.visible = true;
        m.group.position.set(p.pos.x, p.pos.y, p.pos.z);
        m.haloMat.color.set(p.colorHex);
        if (camera) m.halo.lookAt(camera.position);
        m.halo.rotation.z = this._elapsed * 10.0 + i;
        m.group.scale.setScalar(0.95 + Math.sin(this._elapsed * 28 + i) * 0.16);
      } else {
        m.group.visible = false;
      }
    }

    // 3. Sync Character-Signature Super Beams (Kamehameha / Galick Gun / Piccolo Corkscrew / Frieza Death Beam!)
    for (const bv of this.beamViews) bv.group.visible = false;
    for (const b of sim.beamClash.beams) {
      const bv = this.beamViews[b.ownerSlot];
      if (!bv) continue;
      const owner = sim.fighters[b.ownerSlot];
      const fid = owner ? owner.fighterId : 'goku';
      const isPiccolo = fid === 'piccolo';
      const isFrieza = fid === 'frieza';

      bv.group.visible = true;
      bv.group.position.set(b.origin.x, b.origin.y, b.origin.z);
      bv.group.lookAt(b.origin.x + b.dir.x * 10, b.origin.y + b.dir.y * 10, b.origin.z + b.dir.z * 10);
      const len = Math.max(1.0, b.length);
      const pulse = 1.0 + Math.sin(this._elapsed * 34) * 0.14;

      // Frieza's Death Beam is a sleek razor laser; Piccolo's is a piercing drill + corkscrew spiral!
      const coreWidth = isFrieza ? b.radius * 0.36 : isPiccolo ? b.radius * 0.42 : b.radius * 0.72;
      const sheathWidth = isFrieza ? b.radius * 0.72 : isPiccolo ? b.radius * 0.65 : b.radius * 1.28;

      bv.core.scale.set(coreWidth * pulse, coreWidth * pulse, len);
      bv.sheath.scale.set(sheathWidth * pulse, sheathWidth * pulse, len);
      bv.sheathMat.uniforms.uTime.value = this._elapsed;
      bv.sheathMat.uniforms.uColor.value.set(b.beamHex);

      // Piccolo's iconic spinning 3D corkscrew helix (Plate 05!)
      bv.helixMesh.visible = isPiccolo;
      if (isPiccolo) {
        bv.helixMesh.scale.set(b.radius * 1.15, b.radius * 1.15, len);
        bv.helixMesh.rotation.z = this._elapsed * 18.0;
        bv.helixMat.color.set('#d946ef');
      }

      bv.muzzle.scale.setScalar(b.radius * (isFrieza ? 0.52 : 0.68) * pulse);
      bv.muzzleFlareMat.color.set(b.beamHex);
      bv.muzzleFlare.rotation.z = this._elapsed * 8.5;
      bv.muzzleFlare.scale.setScalar(b.radius * 0.88 * pulse);

      for (const r of bv.beamRings) {
        const prog = (this._elapsed * 3.0 + r.phase) % 1.0;
        r.mesh.position.set(0, 0, prog * len);
        const rScale = b.radius * (isFrieza ? 0.65 : 0.92 + Math.sin(prog * Math.PI) * 0.78);
        r.mesh.scale.set(rScale, rScale, 1.0);
        r.mat.color.set(b.beamHex);
        r.mat.opacity = Math.sin(prog * Math.PI) * 0.82;
      }
    }

    // 4. Mid-Air Beam Clash Central Structured Plasma Sphere (disciplined cyan/amber core, zero pure-white glare blob!)
    const clash = sim.beamClash.clash;
    this.clashSphere.visible = clash.active;
    this.clashHalo.visible = clash.active;
    if (clash.active) {
      const p = clash.point3D;
      const rad = 1.05 + Math.sin(this._elapsed * 28) * 0.16;
      this.clashCoreMat.uniforms.uTime.value = this._elapsed;
      this.clashSphere.position.set(p.x, p.y, p.z);
      this.clashSphere.scale.setScalar(rad);
      this.clashHalo.position.set(p.x, p.y, p.z);
      if (camera) this.clashHalo.lookAt(camera.position);
      this.clashHalo.rotation.z = this._elapsed * 5.2;
      this.clashHalo.scale.setScalar(0.88 + Math.sin(this._elapsed * 22) * 0.12);
    }
  }
}
