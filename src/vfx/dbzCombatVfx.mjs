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
        // Only draw flame tongues along the thin contour shell outside the body (occluded cleanly behind opaque face/chest!)
        float outerMask = smoothstep(outerLimit + 0.03, outerLimit - 0.06, dx);
        float innerCut = smoothstep(bodyContour + 0.04, bodyContour + 0.16, dx);
        float crownTop = smoothstep(0.76, 0.88, c.y) * smoothstep(0.38, 0.08, dx);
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

  // Layer 1: Tight contour-hugging spiky DBZ flame aura directly behind fighter silhouette (never washes out face/chest!)
  const backMat = makeFlameMat(0.0, 0.44);
  const backGeo = new THREE.PlaneGeometry(1.56, 2.38, 10, 14);
  backGeo.translate(0, 1.18, 0);
  const backMesh = new THREE.Mesh(backGeo, backMat);
  group.add(backMesh);

  // Layer 2: Subtle offset secondary spiky flame licks for crisp anime flicker depth
  const glowFlameMat = makeFlameMat(0.47, 0.20);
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

  // Flared cupped-palm muzzle plasma cone (authentic DBZ Kamehameha / Final Flash palm emission!)
  const muzzleConeGeo = new THREE.ConeGeometry(1.05, 2.35, 16, 1, true);
  muzzleConeGeo.rotateX(-Math.PI * 0.5);
  muzzleConeGeo.translate(0, 0, 1.15);
  const muzzleConeMat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.44,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const muzzleCone = new THREE.Mesh(muzzleConeGeo, muzzleConeMat);

  group.add(core, sheath, helixMesh, muzzle, muzzleCone, muzzleFlare);
  tagVfxTree(group);
  group.visible = false;
  scene.add(group);

  return { group, core, sheath, sheathMat, helixMesh, helixMat, muzzle, muzzleMat, muzzleCone, muzzleConeMat, muzzleFlare, muzzleFlareMat, beamRings };
}

/**
 * Pooled Cel-Stepped Hemispherical DBZ Explosion Domes (zero-GC 6-slot pool!).
 * Classic anime expanding blast dome: blinding white-gold inner core + cel-stepped Fresnel outer plasma hemisphere!
 */
function createDBZExplosionDomePool(scene, count = 6) {
  const domes = [];
  const outerGeo = new THREE.SphereGeometry(1.0, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.68);
  const innerGeo = new THREE.SphereGeometry(0.62, 16, 12);
  for (let i = 0; i < count; i++) {
    const grp = new THREE.Group();
    const outerMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color('#ff9e00') },
        uOpacity: { value: 0.0 },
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
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          float ndv = abs(dot(normalize(vN), normalize(vV)));
          float rim = pow(1.0 - ndv, 1.45);
          // 2-band DBZ cel-stepped energy shell!
          float band = smoothstep(0.22, 0.34, rim) * 0.55 + smoothstep(0.55, 0.70, rim) * 0.45;
          vec3 col = mix(uColor, vec3(1.0, 0.96, 0.82), band * 0.52);
          float a = clamp((0.18 + band * 0.68) * uOpacity, 0.0, 0.78);
          gl_FragColor = vec4(col, a);
        }
      `,
    });
    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xfffbeb,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const outer = new THREE.Mesh(outerGeo, outerMat);
    const inner = new THREE.Mesh(innerGeo, innerMat);
    grp.add(outer, inner);
    tagVfxTree(grp);
    grp.visible = false;
    scene.add(grp);
    domes.push({ grp, outerMat, innerMat, age: 0, maxAge: 0.55, maxRadius: 6.0, active: false });
  }
  let cursor = 0;
  return {
    spawn(pos, { hex = '#ff9e00', radius = 6.5, durationSec = 0.52 } = {}) {
      const d = domes[cursor];
      cursor = (cursor + 1) % domes.length;
      d.active = true;
      d.age = 0;
      d.maxAge = durationSec;
      d.maxRadius = radius;
      d.outerMat.uniforms.uColor.value.set(hex);
      d.grp.position.set(pos.x, pos.y - 0.35, pos.z);
      d.grp.scale.setScalar(0.5);
      d.grp.visible = true;
    },
    clear() {
      for (const d of domes) { d.active = false; d.grp.visible = false; }
    },
    update(dt) {
      for (const d of domes) {
        if (!d.active) continue;
        d.age += dt;
        if (d.age >= d.maxAge) {
          d.active = false;
          d.grp.visible = false;
          continue;
        }
        const t = d.age / d.maxAge;
        const ease = 1.0 - Math.pow(1.0 - t, 3.0);
        const fade = t < 0.25 ? t / 0.25 : 1.0 - (t - 0.25) / 0.75;
        const r = Math.max(0.4, d.maxRadius * (0.25 + ease * 0.85));
        d.grp.scale.set(r, r * (0.85 + 0.15 * ease), r);
        d.outerMat.uniforms.uOpacity.value = Math.max(0, fade * 0.92);
        d.innerMat.opacity = Math.max(0, (1.0 - t * 1.45) * 0.76);
      }
    },
  };
}

/**
 * Classic DBZ `Shunkan-Ido` Horizontal Black-and-White Teleport Speed Lines Pool!
 */
function createShunkanIdoPool(scene, count = 6) {
  const bursts = [];
  const lineGeo = new THREE.PlaneGeometry(2.6, 0.055);
  for (let i = 0; i < count; i++) {
    const grp = new THREE.Group();
    const lines = [];
    for (let k = 0; k < 7; k++) {
      const isDark = k % 2 === 1;
      const mat = new THREE.MeshBasicMaterial({
        color: isDark ? 0x0b0f19 : 0xf8fafc,
        transparent: true,
        opacity: isDark ? 0.85 : 0.94,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: isDark ? THREE.NormalBlending : THREE.AdditiveBlending,
      });
      const m = new THREE.Mesh(lineGeo, mat);
      m.position.set((k % 3 - 1) * 0.32, (k - 3) * 0.26 + 1.05, 0);
      m.scale.x = 0.65 + (k % 3) * 0.28;
      grp.add(m);
      lines.push({ m, mat, baseOp: isDark ? 0.82 : 0.92 });
    }
    tagVfxTree(grp);
    grp.visible = false;
    scene.add(grp);
    bursts.push({ grp, lines, age: 0, maxAge: 0.16, active: false });
  }
  let cursor = 0;
  return {
    spawn(pos, camera) {
      const b = bursts[cursor];
      cursor = (cursor + 1) % bursts.length;
      b.active = true;
      b.age = 0;
      b.grp.position.set(pos.x, pos.y, pos.z);
      if (camera) b.grp.lookAt(camera.position);
      b.grp.scale.set(0.6, 1.0, 1.0);
      b.grp.visible = true;
    },
    clear() {
      for (const b of bursts) { b.active = false; b.grp.visible = false; }
    },
    update(dt, camera) {
      for (const b of bursts) {
        if (!b.active) continue;
        b.age += dt;
        if (b.age >= b.maxAge) {
          b.active = false;
          b.grp.visible = false;
          continue;
        }
        const t = b.age / b.maxAge;
        if (camera) b.grp.lookAt(camera.position);
        b.grp.scale.set(0.8 + t * 1.45, 1.0 - t * 0.25, 1.0);
        for (const l of b.lines) l.mat.opacity = l.baseOp * (1.0 - t);
      }
    },
  };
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
    this.explosionDomes = createDBZExplosionDomePool(scene, 6);
    this.shunkanPool = createShunkanIdoPool(scene, 6);
    this.ribbonTrails = [];

    // Per-fighter 64-segment Dragon Dash & Melee Slash ribbons + Roaring Jagged Flame Ki Aura + Volumetric Lightning + Charge Orb + Levitating Pebbles!
    const pebbleGeo = new THREE.DodecahedronGeometry(0.085, 0);
    const pebbleMat = new THREE.MeshStandardMaterial({ color: 0x9a6b48, roughness: 0.9, metalness: 0.05 });
    const chargeSphereGeo = new THREE.SphereGeometry(0.18, 16, 12);
    const chargeHaloGeo = new THREE.PlaneGeometry(1.15, 1.15);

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

      // Bone-anchored Ki charge sphere held between cupped palms during beam_charge / special_cast!
      const chargeOrb = new THREE.Group();
      const cCore = new THREE.Mesh(
        chargeSphereGeo,
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending })
      );
      const cHaloMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        map: this.flareTex,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      const cHalo = new THREE.Mesh(chargeHaloGeo, cHaloMat);
      chargeOrb.add(cCore, cHalo);
      tagVfxTree(chargeOrb);
      chargeOrb.visible = false;
      scene.add(chargeOrb);

      // 8 Classic DBZ levitating ground pebbles orbiting feet during Ki Charge / Awakening!
      const pebblesGrp = new THREE.Group();
      const pebbles = [];
      for (let k = 0; k < 8; k++) {
        const pm = new THREE.Mesh(pebbleGeo, pebbleMat);
        pm.userData.isVFX = true;
        pebblesGrp.add(pm);
        pebbles.push({ mesh: pm, ang: (k / 8) * Math.PI * 2, rad: 0.95 + (k % 3) * 0.42, phase: k * 0.73 });
      }
      pebblesGrp.visible = false;
      scene.add(pebblesGrp);

      return { trail, meleeTrail, animeAura, lightning, auraLight, chargeOrb, cHalo, cHaloMat, pebblesGrp, pebbles, slashTimer: 0 };
    });

    // Pooled Ki Blast, Death Beam Lance, Hellzone Orb, Big Bang & Black-Core Death Ball Projectiles (32 slots!)
    this.kiOrbMeshes = [];
    const orbCoreGeo = new THREE.SphereGeometry(0.28, 14, 10);
    const orbHaloGeo = new THREE.PlaneGeometry(1.65, 1.65);
    const lanceGeo = new THREE.CylinderGeometry(0.065, 0.095, 3.6, 10, 1, true);
    lanceGeo.rotateX(Math.PI * 0.5);
    for (let i = 0; i < 32; i++) {
      const g = new THREE.Group();
      const coreMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.98,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const darkCoreMat = new THREE.MeshBasicMaterial({
        color: 0x09040c,
        transparent: false,
        depthWrite: true,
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
      const lanceMat = new THREE.MeshBasicMaterial({
        color: 0xf43f5e,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      const core = new THREE.Mesh(orbCoreGeo, coreMat);
      const darkCore = new THREE.Mesh(orbCoreGeo, darkCoreMat);
      darkCore.visible = false;
      const halo = new THREE.Mesh(orbHaloGeo, haloMat);
      const lance = new THREE.Mesh(lanceGeo, lanceMat);
      lance.visible = false;
      g.add(core, darkCore, halo, lance);
      tagVfxTree(g);
      g.visible = false;
      scene.add(g);
      this.kiOrbMeshes.push({ group: g, core, coreMat, darkCore, halo, haloMat, lance, lanceMat });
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
      new THREE.PlaneGeometry(0.36, 0.36),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, map: this.flareTex, transparent: true, opacity: 0.68, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })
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
    this.explosionDomes.clear();
    this.shunkanPool.clear();
    for (const bv of this.beamViews) bv.group.visible = false;
    for (const m of this.kiOrbMeshes) m.group.visible = false;
    for (const fx of this.fighterFx) {
      fx.slashTimer = 0;
      fx.animeAura.setActive(false);
      fx.lightning.group.visible = false;
      fx.chargeOrb.visible = false;
      fx.pebblesGrp.visible = false;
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
    const slotCh = (slot) => (slot === 0 ? 'slot0' : 'slot1');
    const fighterAt = (slot) => fighters?.[slot] || fighters?.[0];

    for (const ev of events) {
      if (ev.type === 'attack_whiff_vfx') {
        const fx = this.fighterFx[ev.slot];
        const f = fighterAt(ev.slot);
        const fid = ev.fighterId || f?.fighterId || 'goku';
        if (ev.kind === 'beam_charge') {
          this.pool.spawnShockwaveRing(ev.pos, { hex: ev.colorHex || '#38bdf8', maxRadius: 4.2, durationSec: 0.28 });
          this.pool.spawnBurst(ev.pos, { hex: ev.colorHex || '#38bdf8', count: 24, speed: -9.0, lifeSec: 0.30, gravity: 0 });
          if (audio) {
            audio.playDBZEvent('beam_charge', ev.pos, { fighterId: fid, intensity: 0.96 });
            audio.playVoice?.(slotCh(ev.slot), fid, 'beam_charge', { isAwakened: Boolean(f?.isAwakened) });
          }
        } else if (ev.kind === 'z_step' || ev.kind === 'jump_launch') {
          this.pool.spawnShockwaveRing(ev.pos, { hex: ev.colorHex || '#bae6fd', maxRadius: 3.4, durationSec: 0.22 });
          this.dustPool.spawn(ev.pos, { count: 4, scale: 1.6, speed: 4.5, life: 0.45 });
          if (audio) audio.playDBZEvent(ev.kind, ev.pos, { intensity: 0.80 });
        } else {
          if (fx) fx.slashTimer = 0.22;
          this.pool.spawnSlashCrescent(ev.pos, { hex: ev.colorHex || '#ff9e00', radius: ev.isHeavy ? 2.6 : 2.0, durationSec: 0.22 });
          this.pool.spawnBurst(ev.pos, { hex: ev.colorHex || '#fbbf24', count: 18, speed: 11.0, lifeSec: 0.28, gravity: -4.0 });
          if (audio) {
            audio.playDBZEvent('melee_whiff', ev.pos, { comboStep: ev.comboStep, isHeavy: ev.isHeavy, intensity: ev.isHeavy ? 0.96 : 0.76 });
            if (ev.isHeavy) {
              audio.playVoice?.(slotCh(ev.slot), fid, 'heavy_smash');
            } else if ((ev.comboStep || 1) === 1 || (ev.comboStep || 1) === 3) {
              audio.playVoice?.(slotCh(ev.slot), fid, 'kiai');
            }
          }
        }
      } else if (ev.type === 'melee_hit') {
        const victim = fighterAt(ev.victimSlot);
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: ev.guarded ? '#bae6fd' : ev.guardCrush ? '#fef08a' : ev.isHeavy ? '#ff9e00' : '#fde047', scale: ev.guardCrush ? 6.4 : ev.isHeavy ? 5.2 : 3.0, durationSec: 0.22 });
        this.pool.spawnBurst(ev.pos, { hex: ev.guarded ? '#e0f2fe' : '#ff9e00', count: ev.isHeavy ? 56 : 26, speed: ev.isHeavy ? 24 : 14, lifeSec: 0.42, gravity: -6.0 });
        if (ev.isHeavy || ev.guardCrush) {
          this.pool.spawnShockwaveRing(ev.pos, { hex: ev.guardCrush ? '#38bdf8' : '#fbbf24', maxRadius: ev.guardCrush ? 10.2 : 8.6, durationSec: 0.36 });
          this.dustPool.spawn(ev.pos, { count: 7, scale: 2.6, speed: 6.2, life: 0.65 });
        }
        if (fighterViews[ev.victimSlot] && !ev.guarded) fighterViews[ev.victimSlot].triggerHitFlash();
        if (cameraRig) cameraRig.addTrauma(ev.guarded ? 0.14 : ev.guardCrush ? 0.78 : ev.isHeavy ? 0.60 : 0.26);
        if (audio) {
          if (ev.guardCrush) {
            audio.playDBZEvent('guard_crush', ev.pos, { intensity: 1.12 });
            audio.playVoice?.('announcer', 'announcer', 'guard_crush');
            if (victim) audio.playVoice?.(slotCh(ev.victimSlot), victim.fighterId, 'hit', { minInterval: 0.12 });
          } else if (ev.guarded) {
            audio.playDBZEvent('guard_block', ev.pos, { intensity: 0.88 });
          } else if (ev.isHeavy) {
            audio.playDBZEvent('melee_hit_heavy', ev.pos, { comboStep: ev.comboStep, intensity: 1.08 });
            if (victim) audio.playVoice?.(slotCh(ev.victimSlot), victim.fighterId, 'hit', { minInterval: 0.18 });
          } else {
            audio.playDBZEvent('melee_hit_light', ev.pos, { comboStep: ev.comboStep, intensity: 0.88 });
            if (victim && ((ev.comboStep || 1) === 2 || (ev.comboStep || 1) === 4)) {
              audio.playVoice?.(slotCh(ev.victimSlot), victim.fighterId, 'hit');
            }
          }
        }
      } else if (ev.type === 'ki_blast_fired') {
        const f = fighterAt(ev.slot);
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: ev.colorHex || '#38bdf8', scale: ev.kind === 'death_beam' ? 2.4 : 1.9, durationSec: 0.12 });
        if (audio) {
          audio.playDBZEvent(ev.kind === 'death_beam' ? 'death_beam_fire' : 'ki_blast_fire', ev.pos, { intensity: 0.86 });
          if (f && Math.random() < 0.22) audio.playVoice?.(slotCh(ev.slot), f.fighterId, 'kiai', { minInterval: 0.65 });
        }
      } else if (ev.type === 'beam_fired') {
        const f = fighterAt(ev.slot);
        const fid = ev.fighterId || f?.fighterId || 'goku';
        this.pool.spawnShockwaveRing(ev.pos, { hex: ev.beamHex || '#38bdf8', maxRadius: 7.2, durationSec: 0.36 });
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: '#ffffff', scale: 5.4, durationSec: 0.26 });
        if (cameraRig) cameraRig.addTrauma(0.42);
        if (audio) {
          audio.playDBZEvent('beam_fire', ev.pos, { fighterId: fid, intensity: 1.08 });
          audio.playVoice?.(slotCh(ev.slot), fid, 'beam_fire', { isAwakened: Boolean(f?.isAwakened) });
        }
      } else if (ev.type === 'dragon_dash_start') {
        this.pool.spawnShockwaveRing(ev.pos, { hex: ev.colorHex || '#38bdf8', maxRadius: 5.5, durationSec: 0.30 });
        if (cameraRig) cameraRig.addTrauma(0.18);
        if (audio) audio.playDBZEvent('dragon_dash_start', ev.pos, { intensity: 0.94 });
      } else if (ev.type === 'sparking_overdrive') {
        this.pool.spawnShockwaveRing(ev.pos, { hex: '#fde047', maxRadius: 9.0, durationSec: 0.42 });
        if (cameraRig) cameraRig.addTrauma(0.45);
        if (audio) audio.playDBZEvent('sparking_overdrive', ev.pos, { intensity: 1.0 });
      } else if (ev.type === 'z_vanish') {
        const f = fighterAt(ev.slot);
        if (ev.departPos) {
          this.shunkanPool.spawn(ev.departPos, camera);
          this.pool.spawnImpactFlare(ev.departPos, camera, { hex: '#e0f2fe', scale: 3.6, durationSec: 0.18 });
          this.pool.spawnBurst(ev.departPos, { hex: '#bae6fd', count: 24, speed: 16, lifeSec: 0.24, gravity: 0 });
        }
        this.shunkanPool.spawn(ev.pos, camera);
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: '#38bdf8', scale: 4.0, durationSec: 0.20 });
        this.pool.spawnShockwaveRing(ev.pos, { hex: '#e0f2fe', maxRadius: 5.6, durationSec: 0.26 });
        if (cameraRig) cameraRig.addTrauma(0.32);
        if (audio) {
          audio.playDBZEvent('z_vanish', ev.pos, { chain: ev.chain || 1, intensity: 1.0 });
          if (f) {
            audio.playVoice?.(slotCh(ev.slot), f.fighterId, (ev.chain || 1) <= 1 ? 'vanish' : 'kiai');
          }
        }
      } else if (ev.type === 'super_saiyan_transform') {
        const f = fighterAt(ev.slot);
        const fid = ev.fighterId || f?.fighterId || 'goku';
        this.explosionDomes.spawn(ev.pos, { hex: ev.auraHex || '#fbbf24', radius: 6.2, durationSec: 0.48 });
        this.pool.spawnShockwaveRing(ev.pos, { hex: ev.auraHex || '#fbbf24', maxRadius: 8.5, durationSec: 0.46 });
        this.pool.spawnImpactFlare({ x: ev.pos.x, y: ev.pos.y + 1.2, z: ev.pos.z }, camera, { hex: '#fef08a', scale: 5.2, durationSec: 0.36 });
        this.pool.spawnBurst(ev.pos, { hex: ev.auraHex || '#fbbf24', count: 90, speed: 26, lifeSec: 0.7, gravity: 5.0 });
        this.dustPool.spawn(ev.pos, { count: 12, scale: 3.6, speed: 8.5, life: 0.95 });
        if (cameraRig) cameraRig.addTrauma(0.8);
        if (audio) {
          audio.playDBZEvent('super_saiyan_transform', ev.pos, { intensity: 1.12 });
          audio.playVoice?.(slotCh(ev.slot), fid, 'awaken');
        }
      } else if (ev.type === 'formation_damaged') {
        if (worldZones) worldZones.onFormationDamaged(ev);
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: '#fbbf24', scale: 2.6, durationSec: 0.16 });
        this.pool.spawnBurst(ev.pos, { hex: '#c2814c', count: 18, speed: 13, lifeSec: 0.36, gravity: -16.0 });
        this.dustPool.spawn(ev.pos, { count: 4, colorHex: '#c98e62', spread: 1.4, scale: 2.1, speed: 4.5, life: 0.55 });
        if (audio) audio.playDBZEvent('rock_chip', ev.pos, { intensity: 0.78 });
      } else if (ev.type === 'formation_shattered') {
        if (worldZones) worldZones.onFormationShattered(ev);
        this.explosionDomes.spawn(ev.pos, { hex: '#f59e0b', radius: Math.max(5.0, (ev.radius || 3.5) * 1.65), durationSec: 0.48 });
        this.pool.spawnShockwaveRing(ev.pos, { hex: '#d97706', maxRadius: 14.0, durationSec: 0.48 });
        this.pool.spawnBurst(ev.pos, { hex: '#c2814c', count: 80, speed: 24, lifeSec: 0.75, gravity: -18.0 });
        this.dustPool.spawn(ev.pos, { count: 16, colorHex: '#c98e62', spread: 4.2, scale: 4.8, speed: 7.5, life: 1.25 });
        if (cameraRig) cameraRig.addTrauma(0.72);
        if (audio) audio.playDBZEvent('rock_shatter', ev.pos, { intensity: 1.08 });
      } else if (ev.type === 'special_fired') {
        const f = fighterAt(ev.slot);
        const fid = ev.fighterId || f?.fighterId || 'goku';
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: ev.colorHex || '#38bdf8', scale: 4.2, durationSec: 0.24 });
        this.pool.spawnShockwaveRing(ev.pos, { hex: ev.colorHex || '#38bdf8', maxRadius: 4.8, durationSec: 0.28 });
        if (cameraRig) cameraRig.addTrauma(0.28);
        if (audio) {
          audio.playDBZEvent('special_fired', ev.pos, { fighterId: fid, intensity: 0.98 });
          audio.playVoice?.(slotCh(ev.slot), fid, 'special');
        }
      } else if (ev.type === 'special_exploded') {
        this.explosionDomes.spawn(ev.pos, { hex: ev.colorHex || '#ff9e00', radius: Math.max(5.5, (ev.radius || 7.0) * 1.15), durationSec: 0.56 });
        this.pool.spawnShockwaveRing(ev.pos, { hex: ev.colorHex || '#ff9e00', maxRadius: (ev.radius || 7.0) * 1.8, durationSec: 0.52 });
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: '#fef08a', scale: 8.4, durationSec: 0.36 });
        this.pool.spawnBurst(ev.pos, { hex: ev.colorHex || '#ff9e00', count: 72, speed: 26, lifeSec: 0.65, gravity: -8.0 });
        this.dustPool.spawn(ev.pos, { count: 12, scale: 4.2, speed: 8.5, life: 1.0 });
        if (worldZones) worldZones.spawnImpactCrater(ev.pos, ev.radius || 5.5);
        if (cameraRig) cameraRig.addTrauma(0.78);
        if (audio) audio.playDBZEvent('explosion_large', ev.pos, { intensity: Math.min(1.2, 0.9 + (ev.radius || 6) * 0.03) });
      } else if (ev.type === 'terrain_impact') {
        if (ev.isWater) {
          if (worldZones) worldZones.disturbWater(ev.pos.x, ev.pos.z, 1.35);
          this.pool.spawnShockwaveRing(ev.pos, { hex: '#bae6fd', maxRadius: Math.max(5.0, ev.radius * 1.6), durationSec: 0.42 });
          this.pool.spawnBurst(ev.pos, { hex: '#e0f2fe', count: 32, speed: 14.0, lifeSec: 0.52, gravity: -16.0 });
          if (audio) audio.playDBZEvent('water_splash_heavy', ev.pos, { intensity: 0.92 });
        } else if (ev.kind === 'ground_bounce') {
          const victim = fighterAt(ev.slot);
          if (worldZones) worldZones.spawnImpactCrater(ev.pos, ev.radius || 4.2);
          this.pool.spawnShockwaveRing(ev.pos, { hex: '#fbbf24', maxRadius: 10.5, durationSec: 0.42 });
          this.pool.spawnImpactFlare(ev.pos, camera, { hex: '#fde047', scale: 5.2, durationSec: 0.24 });
          this.dustPool.spawn(ev.pos, { count: 12, colorHex: '#c98e62', spread: 3.2, scale: 3.8, speed: 8.0, life: 0.95 });
          if (cameraRig) cameraRig.addTrauma(0.62);
          if (audio) {
            audio.playDBZEvent('ground_bounce', ev.pos, { intensity: 1.05 });
            if (victim) audio.playVoice?.(slotCh(ev.slot), victim.fighterId, 'hit', { minInterval: 0.18 });
          }
        } else {
          if (worldZones) worldZones.spawnImpactCrater(ev.pos, ev.radius || 2.4);
          this.pool.spawnImpactFlare(ev.pos, camera, { hex: ev.colorHex || '#ff9e00', scale: 3.2, durationSec: 0.22 });
          this.dustPool.spawn(ev.pos, { count: 6, colorHex: '#c98e62', spread: 2.0, scale: 2.8, speed: 5.5, life: 0.75 });
          if (audio) audio.playDBZEvent('ki_hit_explode', ev.pos, { intensity: 0.72 });
        }
      } else if (ev.type === 'footstep') {
        if (ev.speed && ev.speed > 8.5) {
          this.dustPool.spawn(ev.pos, { count: 5, colorHex: '#c98e62', spread: 1.5, scale: 2.0, speed: 4.0, life: 0.55 });
        }
        if (audio) audio.playFootstep(ev.surface || 'stone', ev.pos, Math.min(1.0, (ev.speed || 8) / 16));
      } else if (ev.type === 'beam_clash_started') {
        this.pool.spawnShockwaveRing(ev.pos, { hex: '#fbbf24', maxRadius: 18.0, durationSec: 0.55 });
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: '#ffffff', scale: 8.8, durationSec: 0.35 });
        if (cameraRig) cameraRig.addTrauma(0.84);
        if (audio) {
          audio.playDBZEvent('beam_clash_lock', ev.pos, { intensity: 1.08 });
          audio.playVoice?.('announcer', 'announcer', 'beam_clash');
        }
      } else if (ev.type === 'beam_clash_surge') {
        const f = fighterAt(ev.slot);
        this.pool.spawnShockwaveRing(ev.pos, { hex: '#38bdf8', maxRadius: 10.0, durationSec: 0.32 });
        if (cameraRig) cameraRig.addTrauma(0.36);
        if (audio) {
          audio.playDBZEvent('beam_clash_surge', ev.pos, { intensity: 0.96 });
          if (f) audio.playVoice?.(slotCh(ev.slot), f.fighterId, 'kiai', { minInterval: 0.15 });
        }
      } else if (ev.type === 'beam_clash_resolved' || ev.type === 'beam_hit') {
        const isClash = ev.type === 'beam_clash_resolved';
        const vSlot = ev.loserSlot ?? ev.victimSlot;
        const victim = fighterAt(vSlot);
        this.explosionDomes.spawn(ev.pos, { hex: ev.beamHex || '#ff9e00', radius: isClash ? 11.5 : 7.8, durationSec: 0.58 });
        this.pool.spawnShockwaveRing(ev.pos, { hex: ev.beamHex || '#ff9e00', maxRadius: 20.0, durationSec: 0.6 });
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: '#fef08a', scale: 10.2, durationSec: 0.44 });
        this.pool.spawnBurst(ev.pos, { hex: ev.beamHex || '#38bdf8', count: 96, speed: 28, lifeSec: 0.72, gravity: -3.0 });
        this.dustPool.spawn(ev.pos, { count: 14, scale: 4.4, speed: 9.0, life: 1.1 });
        if (worldZones) worldZones.spawnImpactCrater(ev.pos, 6.2);
        if (fighterViews[vSlot]) fighterViews[vSlot].triggerHitFlash();
        if (cameraRig) cameraRig.addTrauma(0.95);
        if (audio) {
          audio.playDBZEvent(isClash ? 'beam_clash_cataclysm' : 'explosion_large', ev.pos, { intensity: 1.16 });
          if (ev.guardPierced) audio.playDBZEvent('guard_crush', ev.pos, { intensity: 0.88 });
          if (victim) audio.playVoice?.(slotCh(vSlot), victim.fighterId, 'hit', { minInterval: 0.1 });
        }
      } else if (ev.type === 'water_wake') {
        if (worldZones) worldZones.disturbWater(ev.pos.x, ev.pos.z, 0.75);
        this.pool.spawnShockwaveRing(ev.pos, { hex: '#bae6fd', maxRadius: 5.4, durationSec: 0.34 });
        this.pool.spawnBurst(ev.pos, { hex: '#e0f2fe', count: 18, speed: 9.5, lifeSec: 0.38, gravity: -14.0 });
        if (audio) audio.playDBZEvent('water_skim', ev.pos, { intensity: 0.74 });
      } else if (ev.type === 'ki_deflected') {
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: '#e0f2fe', scale: 2.8, durationSec: 0.16 });
        this.pool.spawnBurst(ev.pos, { hex: '#bae6fd', count: 18, speed: 15, lifeSec: 0.25, gravity: -2.0 });
        if (audio) audio.playDBZEvent('ki_deflect', ev.pos, { intensity: 0.88 });
      } else if (ev.type === 'ki_hit') {
        const victim = fighterAt(ev.victimSlot);
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: ev.colorHex || '#38bdf8', scale: 3.0, durationSec: 0.18 });
        this.pool.spawnBurst(ev.pos, { hex: ev.colorHex || '#38bdf8', count: 22, speed: 15, lifeSec: 0.3, gravity: -4.0 });
        if (audio) {
          audio.playDBZEvent(ev.kind === 'death_beam' ? 'death_beam_fire' : 'ki_hit_explode', ev.pos, { intensity: 0.86 });
          if (victim && (ev.damage || 0) >= 60) {
            audio.playVoice?.(slotCh(ev.victimSlot), victim.fighterId, 'hit');
          }
        }
      }
    }
  }

  update(dt, sim, camera, fighterViews = null) {
    this._elapsed += dt;
    this.pool.update(dt);
    this.dustPool.update(dt, camera);
    this.explosionDomes.update(dt);
    this.shunkanPool.update(dt, camera);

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
      const innerHex = f.isAwakened ? '#fcd34d' : (f.fighterId === 'frieza' ? '#fce7f3' : '#e0f2fe');

      fx.animeAura.setActive(auraActive);
      if (auraActive) {
        fx.animeAura.group.position.set(f.pos.x, f.pos.y, f.pos.z);
        fx.animeAura.setColors(innerHex, outerHex);
        const sc = intense ? 1.12 : f.isAwakened ? 1.02 : 0.90;
        fx.animeAura.group.scale.set(sc, sc * (1.0 + Math.sin(this._elapsed * 19) * 0.04), sc);
        fx.animeAura.update(dt, this._elapsed, intense, camera, f.pos);

        // Place aura PointLight behind torso (0.95m offset) so 1/r^2 attenuation NEVER explodes inside Vegeta/Goku's face!
        const lx = camera ? (f.pos.x - (camera.position.x - f.pos.x) * 0.18) : f.pos.x;
        const lz = camera ? (f.pos.z - (camera.position.z - f.pos.z) * 0.18) : (f.pos.z - 0.9);
        fx.auraLight.position.set(lx, f.pos.y + 0.65, lz);
        fx.auraLight.color.set(outerHex);
        fx.auraLight.intensity = intense ? 0.65 : f.isAwakened ? 0.42 : 0.28;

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

      // Canonical Fighter-Specific Bone-Anchored Ki Charge Sphere during beam_charge / special_cast!
      const showChargeOrb = !isKo && !this.rosterFxGroup.visible && (f.state === 'beam_charge' || f.state === 'special_cast');
      fx.chargeOrb.visible = showChargeOrb;
      if (showChargeOrb) {
        const fv = fighterViews?.[i];
        const fr = fv?.getBoneWorldPos('Fingers.R') || fv?.getBoneWorldPos('Hand.R');
        const hl = fv?.getBoneWorldPos('Hand.L');
        const hr = fv?.getBoneWorldPos('Hand.R');
        if (f.fighterId === 'piccolo' && f.state === 'beam_charge' && fr) {
          // Piccolo Makankosappo: crackling spiral spark anchored right at his 2 forehead fingers!
          fx.chargeOrb.position.copy(fr);
        } else if (f.fighterId === 'frieza' && f.state === 'special_cast' && fr) {
          // Frieza Death Ball: growing crimson sun forming right above his raised overhead index finger!
          fx.chargeOrb.position.copy(fr).add(new THREE.Vector3(0, 0.55, 0));
        } else if ((f.fighterId === 'frieza' || (f.fighterId === 'vegeta' && f.state === 'special_cast')) && fr) {
          fx.chargeOrb.position.copy(fr);
        } else if (hl && hr) {
          // Goku Kamehameha hip-cup / Vegeta Galick Gun twin hands
          fx.chargeOrb.position.copy(hl).lerp(hr, 0.5);
        } else {
          fx.chargeOrb.position.set(f.pos.x + f.facingDir.x * 0.65, f.pos.y + 1.18, f.pos.z + f.facingDir.z * 0.65);
        }
        fx.cHaloMat.color.set(f.isAwakened ? def.awakenedBeamHex : def.beamHex);
        if (camera) fx.cHalo.lookAt(camera.position);
        fx.cHalo.rotation.z = this._elapsed * 12.5;
        const cPulse = 0.85 + Math.sin(this._elapsed * 32) * 0.24;
        const scaleMult = f.fighterId === 'frieza' && f.state === 'special_cast' ? 2.15 : f.state === 'beam_charge' ? 1.32 : 0.98;
        fx.chargeOrb.scale.setScalar(scaleMult * cPulse);
      }

      // Classic DBZ Levitating Ground Pebbles around feet during Ki Charge / Awakening (with near-camera lens cull!)
      const showPebbles = !isKo && (f.state === 'ki_charge' || f.state === 'transform');
      fx.pebblesGrp.visible = showPebbles;
      if (showPebbles) {
        fx.pebblesGrp.position.set(f.pos.x, f.pos.y, f.pos.z);
        for (const pb of fx.pebbles) {
          const cycle = (this._elapsed * 1.35 + pb.phase) % 1.0;
          const ang = pb.ang + this._elapsed * 1.4;
          const r = pb.rad * (1.0 - cycle * 0.22);
          const lx = Math.cos(ang) * r;
          const ly = 0.08 + cycle * 2.15;
          const lz = Math.sin(ang) * r;
          pb.mesh.position.set(lx, ly, lz);
          pb.mesh.rotation.set(this._elapsed * 4.0 + pb.phase, this._elapsed * 3.2, 0);
          const ps = Math.sin(cycle * Math.PI) * 0.72;
          pb.mesh.scale.setScalar(Math.max(0.01, ps));
          if (camera) {
            const distCam = Math.hypot(
              camera.position.x - (f.pos.x + lx),
              camera.position.y - (f.pos.y + ly),
              camera.position.z - (f.pos.z + lz)
            );
            pb.mesh.visible = distCam >= 2.5;
          } else {
            pb.mesh.visible = true;
          }
        }
      }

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

    // 2. Sync Distinct DBZ Projectiles (Ki Orbs, Crimson Death Beam Lances, Black-Core Death Balls, Big Bang, Hellzone!)
    for (let i = 0; i < this.kiOrbMeshes.length; i++) {
      const m = this.kiOrbMeshes[i];
      const p = sim.kiProjectiles[i];
      if (p) {
        m.group.visible = true;
        m.group.position.set(p.pos.x, p.pos.y, p.pos.z);
        m.haloMat.color.set(p.colorHex);
        const kind = p.kind || 'ki_orb';
        const isDeathBeam = kind === 'death_beam';
        const isDeathBall = kind === 'death_ball';
        m.lance.visible = isDeathBeam;
        m.darkCore.visible = isDeathBall;
        m.core.visible = !isDeathBeam && !isDeathBall;

        if (isDeathBeam) {
          m.group.lookAt(p.pos.x + p.vel.x, p.pos.y + p.vel.y, p.pos.z + p.vel.z);
          m.lanceMat.color.set(p.colorHex);
          m.group.scale.set(1.0, 1.0, 1.0);
        } else {
          m.group.rotation.set(0, 0, 0);
          const baseScale =
            isDeathBall ? 3.4 :
            kind === 'big_bang' ? 2.15 :
            kind === 'spirit_sphere' ? 1.85 :
            kind === 'hellzone_orb' ? 1.35 : 0.95;
          m.group.scale.setScalar(baseScale * (0.94 + Math.sin(this._elapsed * 28 + i) * 0.14));
        }
        if (camera) m.halo.lookAt(camera.position);
        m.halo.rotation.z = this._elapsed * 10.0 + i;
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

      // Anchor visual beam muzzle directly to caster's live firing hands / fingertips so Kamehameha,
      // Galick Gun, Makankosappo, and Death Wave erupt straight out of palms/fingers (not chest)!
      let origX = b.origin.x;
      let origY = b.origin.y;
      let origZ = b.origin.z;
      const fv = fighterViews?.[b.ownerSlot];
      if (fv && !sim.beamClash.clash.active) {
        const fr = fv.getBoneWorldPos('Fingers.R') || fv.getBoneWorldPos('Hand.R');
        const hl = fv.getBoneWorldPos('Hand.L');
        const hr = fv.getBoneWorldPos('Hand.R');
        if ((isPiccolo || isFrieza) && fr) {
          origX = fr.x + b.dir.x * 0.14;
          origY = fr.y + b.dir.y * 0.14;
          origZ = fr.z + b.dir.z * 0.14;
        } else if (hl && hr) {
          origX = (hl.x + hr.x) * 0.5 + b.dir.x * 0.18;
          origY = (hl.y + hr.y) * 0.5 + b.dir.y * 0.18;
          origZ = (hl.z + hr.z) * 0.5 + b.dir.z * 0.18;
        }
      }
      const endX = b.origin.x + b.dir.x * Math.max(1.0, b.length);
      const endY = b.origin.y + b.dir.y * Math.max(1.0, b.length);
      const endZ = b.origin.z + b.dir.z * Math.max(1.0, b.length);
      bv.group.visible = true;
      bv.group.position.set(origX, origY, origZ);
      bv.group.lookAt(endX, endY, endZ);
      const len = Math.max(1.0, Math.hypot(endX - origX, endY - origY, endZ - origZ));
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
      bv.muzzleCone.visible = !isFrieza;
      bv.muzzleConeMat.color.set(b.beamHex);
      bv.muzzleCone.scale.set(b.radius * 0.95 * pulse, b.radius * 0.95 * pulse, Math.min(2.8, len * 0.45));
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
