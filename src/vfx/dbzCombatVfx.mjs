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
import {
  createVolumetric3DKiAuraRig,
  createSignatureSpecialPool,
  createRefractionShockwavePool,
  createVelocitySparkBurstPool,
  createScorchedTrenchPool,
  createAnimeImpactSpeedLineOverlay,
  createBossTelegraphAuraRig,
  createShenronSurgeRig,
  createPerfectBarrierPool,
  createDramaticFinishRig,
} from './dbzShadersAndSpecials.mjs';
import { getFighterDef } from '../sim/fightersData.mjs';
import { sampleFloorOrWaterY } from '../sim/math3d.mjs';

function tagVfxTree(root) {
  root.traverse((o) => {
    o.userData.isVFX = true;
    o.castShadow = false;
    o.receiveShadow = false;
  });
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

  // Dedicated TWIN 180-deg counter-wound 3D spinning helical corkscrew meshes (Piccolo Special Beam Cannon & Cell Solar Kamehameha!)
  const helixGeo = createSpiralHelixGeometry(7, 0.72, 0.088);
  const helixMat = new THREE.MeshBasicMaterial({
    color: 0xd946ef,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const helixMesh = new THREE.Mesh(helixGeo, helixMat);
  helixMesh.visible = false;

  const helixMatB = new THREE.MeshBasicMaterial({
    color: 0xfde047,
    transparent: true,
    opacity: 0.90,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const helixMeshB = new THREE.Mesh(helixGeo, helixMatB);
  helixMeshB.rotation.z = Math.PI;
  helixMeshB.visible = false;

  // Blinding inner white-hot plasma shaft for Special Beam Cannon & Solar Kamehameha core punch!
  const innerCoreGeo = new THREE.CylinderGeometry(0.11, 0.11, 1.0, 16, 1, true);
  innerCoreGeo.rotateX(Math.PI / 2);
  innerCoreGeo.translate(0, 0, 0.5);
  const innerCoreMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const innerCore = new THREE.Mesh(innerCoreGeo, innerCoreMat);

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
  const ringGeo = new THREE.TorusGeometry(0.88, 0.085, 10, 48);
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

  group.add(core, innerCore, sheath, helixMesh, helixMeshB, muzzle, muzzleCone, muzzleFlare);
  tagVfxTree(group);
  group.visible = false;
  scene.add(group);

  return {
    group,
    core,
    coreMat,
    innerCore,
    innerCoreMat,
    sheath,
    sheathMat,
    helixMesh,
    helixMat,
    helixMeshB,
    helixMatB,
    muzzle,
    muzzleMat,
    muzzleCone,
    muzzleConeMat,
    muzzleFlare,
    muzzleFlareMat,
    beamRings,
  };
}

/**
 * Pooled High-Segment Hollow Fresnel Rim DBZ Explosion Domes (zero-GC 6-slot pool!).
 * Smooth >=36x24 outer / >=28x18 inner tessellation + transparent hollow plasma centers
 * so fighters remain cleanly readable with zero faceted polygons or full-screen white-wash!
 */
function createDBZExplosionDomePool(scene, count = 6) {
  const domes = [];
  const outerGeo = new THREE.SphereGeometry(1.0, 40, 26, 0, Math.PI * 2, 0, Math.PI * 0.72);
  const innerGeo = new THREE.SphereGeometry(0.66, 32, 20);
  const rimVert = /* glsl */ `
    varying vec3 vN;
    varying vec3 vV;
    varying float vElev;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vN = normalize(normalMatrix * normal);
      vV = normalize(-mv.xyz);
      vElev = clamp(position.y * 0.9 + 0.15, 0.0, 1.0);
      gl_Position = projectionMatrix * mv;
    }
  `;
  for (let i = 0; i < count; i++) {
    const grp = new THREE.Group();
    const outerMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color('#ff9e00') },
        uOpacity: { value: 0.0 },
      },
      vertexShader: rimVert,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec3 vN;
        varying vec3 vV;
        varying float vElev;
        void main() {
          float ndv = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
          float rim = pow(1.0 - ndv, 2.05);
          // Hollow translucent center + crisp 2-band anime plasma rim shell!
          float band = smoothstep(0.28, 0.48, rim) * 0.52 + smoothstep(0.62, 0.86, rim) * 0.48;
          float skirtFade = smoothstep(0.0, 0.16, vElev);
          vec3 col = mix(uColor, vec3(1.0, 0.94, 0.74), smoothstep(0.55, 0.92, rim) * 0.44);
          float a = clamp((0.02 + band * 0.96) * skirtFade * uOpacity, 0.0, 0.52);
          if (a <= 0.006) discard;
          gl_FragColor = vec4(col, a);
        }
      `,
    });
    const innerMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color('#fde047') },
        uOpacity: { value: 0.0 },
      },
      vertexShader: rimVert,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          float ndv = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
          // Strictly hollow Fresnel core rim — ZERO opaque milky-white center wash!
          float rim = pow(1.0 - ndv, 2.35);
          float ring = smoothstep(0.24, 0.88, rim);
          vec3 col = mix(uColor, vec3(1.0, 0.97, 0.84), ring * 0.55);
          float a = clamp(ring * uOpacity, 0.0, 0.42);
          if (a <= 0.006) discard;
          gl_FragColor = vec4(col, a);
        }
      `,
    });
    const outer = new THREE.Mesh(outerGeo, outerMat);
    const inner = new THREE.Mesh(innerGeo, innerMat);
    grp.add(outer, inner);
    tagVfxTree(grp);
    grp.visible = false;
    scene.add(grp);
    domes.push({ grp, outerMat, innerMat, age: 0, maxAge: 0.55, maxRadius: 5.0, active: false });
  }
  let cursor = 0;
  const _warmTint = new THREE.Color('#fffbeb');
  return {
    spawn(pos, { hex = '#ff9e00', radius = 6.0, durationSec = 0.50 } = {}) {
      const d = domes[cursor];
      cursor = (cursor + 1) % domes.length;
      d.active = true;
      d.age = 0;
      d.maxAge = Math.min(0.64, Math.max(0.28, durationSec));
      // Cap peak blast dome radius cleanly so mid-battle explosions read dramatically without filling the entire viewport!
      d.maxRadius = Math.min(7.4, Math.max(2.2, radius * 0.66));
      d.outerMat.uniforms.uColor.value.set(hex);
      d.innerMat.uniforms.uColor.value.set(hex).lerp(_warmTint, 0.45);
      d.grp.position.set(pos.x, pos.y - 0.32, pos.z);
      d.grp.scale.setScalar(0.45);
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
        const fade = t < 0.22 ? t / 0.22 : 1.0 - (t - 0.22) / 0.78;
        const r = Math.max(0.4, d.maxRadius * (0.24 + ease * 0.76));
        d.grp.scale.set(r, r * (0.82 + 0.16 * ease), r);
        d.outerMat.uniforms.uOpacity.value = Math.max(0, fade * 0.52);
        d.innerMat.uniforms.uOpacity.value = Math.max(0, (1.0 - t * 1.35) * 0.42);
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
    // Keep impact starburst flares punchy & compact so clash bursts accent fists without washing out fighters or terrain!
    if (this.pool && typeof this.pool.spawnImpactFlare === 'function') {
      const _origSpawnImpactFlare = this.pool.spawnImpactFlare.bind(this.pool);
      this.pool.spawnImpactFlare = (pos, camera, opts = {}) => {
        const rawScale = Number(opts?.scale ?? 2.8);
        const compactScale = Math.min(5.4, Math.max(0.95, rawScale * 0.68));
        return _origSpawnImpactFlare(pos, camera, { ...opts, scale: compactScale });
      };
    }
    this.softTex = createSoftGlowTexture(128);
    this.flareTex = createFeatheredImpactFlareTexture(14, 256);
    this.dustPool = createDustSmokePool(scene, this.softTex, 56);
    this.explosionDomes = createDBZExplosionDomePool(scene, 6);
    this.shunkanPool = createShunkanIdoPool(scene, 6);
    this.refractionPool = createRefractionShockwavePool(scene, 10);
    this.velocitySparks = createVelocitySparkBurstPool(scene, this.softTex, 160);
    this.scorchedTrenchPool = createScorchedTrenchPool(scene, this.softTex, 24);
    this.speedLines = createAnimeImpactSpeedLineOverlay();
    this.bossTelegraphRig = createBossTelegraphAuraRig(scene);
    this.shenronSurgeRig = createShenronSurgeRig(scene, 2);
    this.perfectBarrierPool = createPerfectBarrierPool(scene, 4);
    this.dramaticFinishRig = createDramaticFinishRig(scene, this.softTex, this.flareTex);
    this.renderPipe = null;
    this.reducedFlash = false;
    this.ribbonTrails = [];

    // Pre-allocated 16-slot Signature Special GPU Shader Pool (Spirit Sphere, Big Bang, Hellzone, Death Ball, Death Beam, Ki Orb, Solar Orb)
    this.signatureSpecials = createSignatureSpecialPool(scene, this.softTex, this.flareTex, 16);
    this.ribbonTrails.push(...this.signatureSpecials.ribbonTrails);

    // Pre-allocated scratch vectors/objects (zero per-frame heap allocations in update()!)
    this._limbBase = { x: 0, y: 0, z: 0 };
    this._limbTip = { x: 0, y: 0, z: 0 };
    this._pursuitBaseL = { x: 0, y: 0, z: 0 };
    this._pursuitTipL = { x: 0, y: 0, z: 0 };
    this._pursuitBaseR = { x: 0, y: 0, z: 0 };
    this._pursuitTipR = { x: 0, y: 0, z: 0 };
    this._beamSamplePos = { x: 0, y: 0, z: 0 };
    this._beamSampleDir = { x: 0, y: 0, z: 1 };
    this._auraUpdateOpts = { transformTier: 0, sparking: false, groundY: 0, lightningHex: '#7dd3fc' };
    this._tmpBoneA = new THREE.Vector3();
    this._tmpBoneB = new THREE.Vector3();
    this._tmpBoneC = new THREE.Vector3();
    this._tmpRosterPos = new THREE.Vector3();
    this._trenchCooldown = [0, 0, 0];
    this._meleeClashSparkTimer = 0;

    // Per-fighter 64-segment Dragon Dash, Twin Pursuit Slipstream & Bone-Anchored Melee Slash ribbons + 4-Layer Plasma Ki Aura + Lightning + Charge Orb + Levitating Pebbles!
    // Supports 3 simultaneous active fighters (`[0, 1, 2]`) for 1v1, 3v3 Tag & 2P Co-Op Raid mode!
    const pebbleGeo = new THREE.DodecahedronGeometry(0.085, 0);
    const pebbleMat = new THREE.MeshStandardMaterial({ color: 0x9a6b48, roughness: 0.9, metalness: 0.05 });
    const chargeSphereGeo = new THREE.SphereGeometry(0.18, 16, 12);
    const chargeHaloGeo = new THREE.PlaneGeometry(1.15, 1.15);

    this.fighterFx = [0, 1, 2].map((slot) => {
      const hex = slot === 0 ? '#38bdf8' : slot === 2 ? '#22c55e' : '#c084fc';
      const edgeHex = slot === 0 ? '#fef08a' : slot === 2 ? '#bef264' : '#f5d0fe';
      const trail = new SlashRibbonTrail(scene, { controlPoints: 16, renderSegments: 64, hex, edgeHex });
      const meleeTrail = new SlashRibbonTrail(scene, { controlPoints: 10, renderSegments: 64, hex: '#ff9e00', edgeHex: '#fef3c7' });
      const pursuitTrailL = new SlashRibbonTrail(scene, { controlPoints: 14, renderSegments: 64, hex: '#7dd3fc', edgeHex: '#ffffff' });
      const pursuitTrailR = new SlashRibbonTrail(scene, { controlPoints: 14, renderSegments: 64, hex: '#7dd3fc', edgeHex: '#ffffff' });
      this.ribbonTrails.push(trail, meleeTrail, pursuitTrailL, pursuitTrailR);

      const animeAura = createVolumetric3DKiAuraRig(scene, this.softTex);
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

      return {
        trail,
        meleeTrail,
        pursuitTrailL,
        pursuitTrailR,
        animeAura,
        lightning,
        auraLight,
        chargeOrb,
        cHalo,
        cHaloMat,
        pebblesGrp,
        pebbles,
        slashTimer: 0,
        lastLimbBone: '',
      };
    });

    // Overflow lightweight Ki Blast pool (16 extra slots if > 16 simultaneous ki_orb/death_beam projectiles are airborne)
    this.kiOrbMeshes = [];
    const orbCoreGeo = new THREE.SphereGeometry(0.28, 14, 10);
    const orbHaloGeo = new THREE.PlaneGeometry(1.65, 1.65);
    const lanceGeo = new THREE.CylinderGeometry(0.065, 0.095, 3.6, 10, 1, true);
    lanceGeo.rotateX(Math.PI * 0.5);
    for (let i = 0; i < 16; i++) {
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

    // Character-Signature Super Beam Rigs (3 slots for 1v1 + 2P Co-Op Raid!)
    this.beamViews = [0, 1, 2].map(() => createAnimeSuperBeamRig(scene, this.softTex, this.flareTex));

    // Mid-Air Beam Clash Central Structured Plasma Sphere + Saturated Amber-Cyan Corona (ZERO overblown white blob!)
    const clashGeo = new THREE.SphereGeometry(1.0, 36, 24);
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
      opacity: 0.44,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.clashHalo = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 3.8), this.clashHaloMat);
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
      new THREE.PlaneGeometry(0.24, 0.24),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, map: this.flareTex, transparent: true, opacity: 0.52, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })
    );
    this.rosterPiccoloBeam.add(picHelix, picCore, this.rosterPiccoloFlare);
    this.rosterFxGroup.add(this.rosterPiccoloBeam);

    // 3. Frieza crimson-magenta Death Beam tapered laser lance + crisp rose star flare!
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
      new THREE.PlaneGeometry(0.36, 0.36),
      new THREE.MeshBasicMaterial({ color: 0xfb7185, map: this.flareTex, transparent: true, opacity: 0.62, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })
    );
    this.rosterFriezaBeam.add(frCore, frSheath, this.rosterFriezaFlare);
    this.rosterFxGroup.add(this.rosterFriezaBeam);

    // 4. Perfect Cell emerald-gold Solar Kamehameha charge sphere (compact & side-offset so Cell's chest carapace stays 100% crisp!)
    this.rosterCellOrb = new THREE.Group();
    const cellCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.08, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xfef9c3, transparent: true, opacity: 0.90, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    this.rosterCellFlare = new THREE.Mesh(
      new THREE.PlaneGeometry(0.42, 0.42),
      new THREE.MeshBasicMaterial({ color: 0x4ade80, map: this.flareTex, transparent: true, opacity: 0.62, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })
    );
    const cellGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.32, 0.32),
      new THREE.MeshBasicMaterial({ color: 0x22c55e, map: this.softTex, transparent: true, opacity: 0.50, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })
    );
    this.rosterCellOrb.add(cellCore, this.rosterCellFlare, cellGlow);
    this.rosterCellOrb.visible = false;
    this.rosterFxGroup.add(this.rosterCellOrb);

    tagVfxTree(this.rosterFxGroup);
    scene.add(this.rosterFxGroup);

    this._elapsed = 0;
  }

  setRosterShowcaseFx(active, { gokuView, piccoloView, friezaView, cellView, gokuPos, piccoloPos, friezaPos, cellPos } = {}, camera = null) {
    this.rosterFxGroup.visible = Boolean(active);
    if (!active) return;
    // Keep both circular bloom charge orbs HIDDEN during roster showcase so Perfect Cell's emerald-spotted
    // carapace (center ROI 36%-64% X) and Goku's gi (left) remain 100% crisp & unobstructed with zero white discs!
    this.rosterGokuOrb.visible = false;
    this.rosterCellOrb.visible = false;
    if (piccoloPos || piccoloView) {
      this.rosterPiccoloBeam.visible = true;
      const ph = piccoloView?.getBoneWorldPos('Hand.L', this._tmpBoneA) || piccoloView?.getBoneWorldPos('Hand.R', this._tmpBoneA);
      if (ph) {
        this._tmpRosterPos.set(ph.x + 0.02, ph.y + 0.05, ph.z + 0.08);
      } else {
        this._tmpRosterPos.set(piccoloPos.x + 0.14, piccoloPos.y + 1.38, piccoloPos.z + 0.34);
      }
      this.rosterPiccoloBeam.position.copy(this._tmpRosterPos);
      this.rosterPiccoloBeam.lookAt(this._tmpRosterPos.x + 0.65, this._tmpRosterPos.y + 0.46, this._tmpRosterPos.z + 0.55);
      if (camera) this.rosterPiccoloFlare.lookAt(camera.position);
    } else {
      this.rosterPiccoloBeam.visible = false;
    }
    if (friezaPos || friezaView) {
      this.rosterFriezaBeam.visible = true;
      const fh = friezaView?.getBoneWorldPos('Hand.L', this._tmpBoneA) || friezaView?.getBoneWorldPos('Hand.R', this._tmpBoneA);
      if (fh) {
        this._tmpRosterPos.set(fh.x + 0.06, fh.y + 0.02, fh.z + 0.04);
      } else {
        this._tmpRosterPos.set(friezaPos.x + 0.36, friezaPos.y + 1.12, friezaPos.z + 0.24);
      }
      this.rosterFriezaBeam.position.copy(this._tmpRosterPos);
      this.rosterFriezaBeam.lookAt(this._tmpRosterPos.x + 1.30, this._tmpRosterPos.y + 0.32, this._tmpRosterPos.z + 0.36);
      if (camera) this.rosterFriezaFlare.lookAt(camera.position);
    } else {
      this.rosterFriezaBeam.visible = false;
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
    this.refractionPool.clear();
    this.velocitySparks.clear();
    this.scorchedTrenchPool.clear();
    this.signatureSpecials.clear();
    this.speedLines.clear();
    this.bossTelegraphRig?.clear?.();
    this.shenronSurgeRig?.clear?.();
    this.perfectBarrierPool?.clear?.();
    this.dramaticFinishRig?.clear?.();
    this.renderPipe?.clearImpactFrame?.();
    this._trenchCooldown[0] = 0;
    this._trenchCooldown[1] = 0;
    this._trenchCooldown[2] = 0;
    this._meleeClashSparkTimer = 0;
    for (const bv of this.beamViews) bv.group.visible = false;
    for (const m of this.kiOrbMeshes) m.group.visible = false;
    for (const fx of this.fighterFx) {
      fx.slashTimer = 0;
      fx.lastLimbBone = '';
      fx.animeAura.setActive(false);
      fx.lightning.group.visible = false;
      fx.chargeOrb.visible = false;
      fx.pebblesGrp.visible = false;
      fx.auraLight.intensity = 0;
      fx.trail.pushSample(this._limbBase, this._limbTip, false);
      fx.meleeTrail.pushSample(this._limbBase, this._limbTip, false);
      fx.pursuitTrailL.pushSample(this._limbBase, this._limbTip, false);
      fx.pursuitTrailR.pushSample(this._limbBase, this._limbTip, false);
      fx.trail.mesh.visible = false;
      fx.meleeTrail.mesh.visible = false;
      fx.pursuitTrailL.mesh.visible = false;
      fx.pursuitTrailR.mesh.visible = false;
    }
    this.clashSphere.visible = false;
    this.clashHalo.visible = false;
    this.rosterFxGroup.visible = false;
  }

  setRenderPipeline(pipe) {
    this.renderPipe = pipe || null;
  }

  setReducedFlash(enabled) {
    this.reducedFlash = Boolean(enabled);
    if (this.speedLines?.setReducedFlash) {
      this.speedLines.setReducedFlash(this.reducedFlash);
    }
  }

  /**
   * Pre-compiles ALL pooled hidden VFX/hazard GLSL shaders AND uploads every pre-allocated
   * geometry to WebGLGeometries once at boot via a tiny 4x4 offscreen pass so:
   *  (a) first Ultimate/Explosion/Hazard never triggers a synchronous shader-compile hitch, and
   *  (b) `renderer.info.memory.geometries` stays strictly constant (delta === 0) across 100 restarts!
   */
  prewarmShaders(renderer, camera) {
    if (!renderer || !camera || !this.scene || this._shadersPrewarmed) return false;
    this._shadersPrewarmed = true;
    const prevVis = [];
    const prevFrustum = [];
    const prevInstCount = [];
    this.scene.traverse((obj) => {
      if (!obj) return;
      const nm = String(obj.name || '');
      if (/^(UCX|UBX|USP|UCP)_/i.test(nm) || obj.userData?.isCollider) return;
      if (!obj.visible && (obj.userData?.isVFX || obj.isGroup || obj.isMesh || obj.isPoints || obj.isLine || obj.isSprite)) {
        prevVis.push(obj);
        obj.visible = true;
      }
      if ((obj.isMesh || obj.isPoints || obj.isLine || obj.isSprite) && obj.frustumCulled) {
        prevFrustum.push(obj);
        obj.frustumCulled = false;
      }
      if (obj.isInstancedMesh && obj.count === 0) {
        prevInstCount.push(obj);
        obj.count = 1;
      }
    });
    let warmRT = null;
    const prevTarget = renderer.getRenderTarget();
    try {
      renderer.compile(this.scene, camera);
      // Render 1 tiny 4x4 offscreen pass so WebGLGeometries registers every pre-allocated pooled VBO/VAO at boot!
      warmRT = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: true, stencilBuffer: false });
      renderer.setRenderTarget(warmRT);
      renderer.render(this.scene, camera);
      renderer.setRenderTarget(prevTarget);
    } catch (_) {
      try { renderer.setRenderTarget(prevTarget); } catch (__) {}
    } finally {
      if (warmRT) {
        try { warmRT.dispose(); } catch (_) {}
      }
      for (let i = 0; i < prevInstCount.length; i++) {
        prevInstCount[i].count = 0;
      }
      for (let i = 0; i < prevVis.length; i++) {
        prevVis[i].visible = false;
      }
      for (let i = 0; i < prevFrustum.length; i++) {
        prevFrustum[i].frustumCulled = true;
      }
    }
    return true;
  }

  _triggerImpact(durationMs = 54, style = 'bw_gold', pipeOverride = null) {
    if (this.reducedFlash) return;
    const p = pipeOverride || this.renderPipe;
    if (p && typeof p.triggerImpactFrame === 'function') {
      p.triggerImpactFrame(durationMs, style);
    }
  }

  /**
   * v17.0 Dramatic Finish Monumental Sky-Beam & Planetary Explosion Spectacle!
   * Strictly honors `reducedFlash` (scales flare & suppresses full-screen manga strobe).
   */
  triggerDramaticFinishVfx(pos, {
    beamHex = '#38bdf8',
    accentHex = '#fde047',
    durationSec = 2.4,
    camera = null,
    cameraRig = null,
    worldZones = null,
    renderPipe = null,
  } = {}) {
    const p = pos || { x: 0, y: 1.5, z: 0 };
    this.dramaticFinishRig?.trigger?.(p, {
      beamHex,
      accentHex,
      durationSec,
      reducedFlash: this.reducedFlash,
    });
    this.explosionDomes.spawn(p, { hex: accentHex, radius: 13.5, durationSec: 0.72 });
    this.refractionPool.spawn(p, { hex: beamHex, maxRadius: 18.0, durationSec: 0.64 });
    this.pool.spawnShockwaveRing(p, { hex: accentHex, maxRadius: 26.0, durationSec: 0.68 });
    this.pool.spawnImpactFlare(p, camera, { hex: '#ffffff', scale: 11.5, durationSec: 0.45 });
    this.pool.spawnBurst(p, { hex: beamHex, count: 120, speed: 32, lifeSec: 0.90, gravity: 6.0 });
    this.velocitySparks.spawn(p, { hex: accentHex, count: 68, speed: 38, lifeSec: 0.56, gravity: 2.0 });
    this.dustPool.spawn(p, { count: 18, colorHex: '#d4a678', spread: 6.0, scale: 5.4, speed: 11.0, life: 1.35 });
    this.speedLines.trigger({ hex: accentHex, durationMs: 200 });
    if (worldZones) worldZones.spawnImpactCrater(p, 9.5);
    this._triggerImpact(92, 'dramatic_finish', renderPipe);
    if (cameraRig) cameraRig.addTrauma(1.0);
  }

  handleSimEvents(events, fighters, fighterViews, audio, cameraRig, worldZones, camera = null, renderPipe = null) {
    const slotCh = (slot) => (slot === 0 ? 'slot0' : slot === 2 ? 'slot2' : 'slot1');
    const fighterAt = (slot) => fighters?.[slot] || fighters?.[0];

    // Pre-scan same-tick compound events so paired sim events NEVER double-fire VFX/SFX/voices:
    //  - `super_saiyan_transform` + `transform_tier_up` emit on the same tick -> fire once on `transform_tier_up`
    //  - `dragon_pursuit_start` + `dragon_homing_chase` emit on the same tick -> fire once on `dragon_pursuit_start`
    const tierUpSlots = new Set();
    const pursuitStartSlots = new Set();
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      if (e.type === 'transform_tier_up') tierUpSlots.add(e.slot);
      else if (e.type === 'dragon_pursuit_start') pursuitStartSlots.add(e.slot);
    }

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
        } else if (ev.kind === 'grab_attempt') {
          if (fx) fx.slashTimer = 0.22;
          this.pool.spawnBurst(ev.pos, { hex: ev.colorHex || '#fbbf24', count: 14, speed: 9.0, lifeSec: 0.22, gravity: 0 });
          if (audio) {
            if (fid === 'piccolo') audio.playDBZEvent('piccolo_arm_stretch', ev.pos, { intensity: 0.94 });
            else audio.playDBZEvent('melee_whiff', ev.pos, { isHeavy: false, intensity: 0.78 });
          }
        } else {
          if (fx) fx.slashTimer = 0.22;
          this.pool.spawnSlashCrescent(ev.pos, { hex: ev.colorHex || '#ff9e00', radius: ev.isHeavy ? 2.6 : 2.0, durationSec: 0.22 });
          this.pool.spawnBurst(ev.pos, { hex: ev.colorHex || '#fbbf24', count: 18, speed: 11.0, lifeSec: 0.28, gravity: -4.0 });
          if (audio) {
            audio.playDBZEvent('melee_whiff', ev.pos, { comboStep: ev.comboStep, isHeavy: ev.isHeavy, intensity: ev.isHeavy ? 0.96 : 0.76 });
            if (ev.isHeavy) {
              audio.playVoice?.(slotCh(ev.slot), fid, 'heavy_smash', { probability: 0.65 });
            } else if ((ev.comboStep || 1) === 1 || (ev.comboStep || 1) === 3) {
              audio.playVoice?.(slotCh(ev.slot), fid, 'kiai', { probability: 0.45 });
            }
          }
        }
      } else if (ev.type === 'melee_hit') {
        const victim = fighterAt(ev.victimSlot);
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: ev.guarded ? '#bae6fd' : ev.guardCrush ? '#fef08a' : ev.isHeavy ? '#ff9e00' : '#fde047', scale: ev.guardCrush ? 6.4 : ev.isHeavy ? 5.2 : 3.0, durationSec: 0.22 });
        this.pool.spawnBurst(ev.pos, { hex: ev.guarded ? '#e0f2fe' : '#ff9e00', count: ev.isHeavy ? 56 : 26, speed: ev.isHeavy ? 24 : 14, lifeSec: 0.42, gravity: -6.0 });
        this.velocitySparks.spawn(ev.pos, {
          hex: ev.guarded ? '#bae6fd' : ev.guardCrush ? '#fef08a' : '#ff9e00',
          count: ev.guardCrush ? 36 : ev.isHeavy ? 28 : 14,
          speed: ev.isHeavy || ev.guardCrush ? 28 : 18,
          lifeSec: ev.isHeavy ? 0.34 : 0.22,
        });
        if (ev.isHeavy || ev.guardCrush) {
          this.pool.spawnShockwaveRing(ev.pos, { hex: ev.guardCrush ? '#38bdf8' : '#fbbf24', maxRadius: ev.guardCrush ? 10.2 : 8.6, durationSec: 0.36 });
          this.refractionPool.spawn(ev.pos, { hex: ev.guardCrush ? '#38bdf8' : '#fbbf24', maxRadius: ev.guardCrush ? 11.2 : 7.8, durationSec: 0.36 });
          this.dustPool.spawn(ev.pos, { count: 7, scale: 2.6, speed: 6.2, life: 0.65 });
          this.speedLines.trigger({ hex: ev.guardCrush ? '#38bdf8' : '#fde047', durationMs: ev.guardCrush ? 185 : 135 });
          if (ev.guardCrush) this._triggerImpact(80, 'bw_crimson', renderPipe);
        }
        if (fighterViews[ev.victimSlot] && !ev.guarded) fighterViews[ev.victimSlot].triggerHitFlash();
        if (cameraRig) cameraRig.addTrauma(ev.guarded ? 0.14 : ev.guardCrush ? 0.78 : ev.isHeavy ? 0.60 : 0.26);
        if (audio) {
          if (ev.guardCrush) {
            audio.playDBZEvent('guard_crush', ev.pos, { intensity: 1.12 });
            audio.playVoice?.('announcer', 'announcer', 'guard_crush');
            if (victim) audio.playVoice?.(slotCh(ev.victimSlot), victim.fighterId, 'hit', { minInterval: 0.12, probability: 0.65 });
          } else if (ev.guarded) {
            audio.playDBZEvent('guard_block', ev.pos, { intensity: 0.88 });
          } else if (ev.isHeavy) {
            audio.playDBZEvent('melee_hit_heavy', ev.pos, { comboStep: ev.comboStep, intensity: 1.08 });
            if (victim) audio.playVoice?.(slotCh(ev.victimSlot), victim.fighterId, 'hit', { minInterval: 0.18, probability: 0.55 });
          } else {
            audio.playDBZEvent('melee_hit_light', ev.pos, { comboStep: ev.comboStep, intensity: 0.88 });
            if (victim && ((ev.comboStep || 1) === 2 || (ev.comboStep || 1) === 4)) {
              audio.playVoice?.(slotCh(ev.victimSlot), victim.fighterId, 'hit', { probability: 0.45 });
            }
          }
        }
      } else if (ev.type === 'ki_blast_fired') {
        const f = fighterAt(ev.slot);
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: ev.colorHex || '#38bdf8', scale: ev.kind === 'death_beam' ? 2.4 : 1.9, durationSec: 0.12 });
        if (audio) {
          audio.playDBZEvent(ev.kind === 'death_beam' ? 'death_beam_fire' : 'ki_blast_fire', ev.pos, { intensity: 0.86 });
          if (f) audio.playVoice?.(slotCh(ev.slot), f.fighterId, 'kiai', { minInterval: 0.65, probability: 0.22 });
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
        const f = fighterAt(ev.slot);
        this.pool.spawnShockwaveRing(ev.pos, { hex: ev.colorHex || '#38bdf8', maxRadius: 5.5, durationSec: 0.30 });
        this.refractionPool.spawn(ev.pos, { hex: ev.colorHex || '#38bdf8', dir: f?.facingDir, maxRadius: 5.8, durationSec: 0.28, machCone: true });
        if (cameraRig) cameraRig.addTrauma(0.18);
        if (audio) audio.playDBZEvent('dragon_dash_start', ev.pos, { intensity: 0.94 });
      } else if (ev.type === 'sparking_overdrive' || ev.type === 'sparking_ignite') {
        const p = ev.pos || fighterAt(ev.slot)?.pos || { x: 0, y: 1.5, z: 0 };
        const col = ev.colorHex || '#fde047';
        this.explosionDomes.spawn(p, { hex: col, radius: 7.4, durationSec: 0.50 });
        this.refractionPool.spawn(p, { hex: '#ff9e00', maxRadius: 12.5, durationSec: 0.44 });
        this.pool.spawnShockwaveRing(p, { hex: col, maxRadius: 12.0, durationSec: 0.46 });
        this.pool.spawnImpactFlare({ x: p.x, y: p.y + 1.1, z: p.z }, camera, { hex: '#ffffff', scale: 6.8, durationSec: 0.30 });
        this.velocitySparks.spawn(p, { hex: '#fef08a', count: 44, speed: 28, lifeSec: 0.42, gravity: 4.0 });
        this.dustPool.spawn(p, { count: 12, scale: 3.6, speed: 9.0, life: 0.90 });
        this.speedLines.trigger({ hex: col, durationMs: 175 });
        this._triggerImpact(64, 'bw_gold', renderPipe);
        if (cameraRig) cameraRig.addTrauma(0.62);
        if (audio) audio.playDBZEvent('sparking_ignite', p, { intensity: 1.10 });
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
            audio.playVoice?.(slotCh(ev.slot), f.fighterId, (ev.chain || 1) <= 1 ? 'vanish' : 'kiai', { probability: 0.45 });
          }
        }
      } else if (ev.type === 'transform_tier_up' || (ev.type === 'super_saiyan_transform' && !tierUpSlots.has(ev.slot))) {
        const f = fighterAt(ev.slot);
        const fid = ev.fighterId || f?.fighterId || 'goku';
        const tier = Number(ev.toTier ?? ev.transformTier ?? ev.tier ?? f?.transformTier ?? 1);
        const isCell = fid === 'cell';
        const auraCol = ev.auraHex || (isCell ? '#22c55e' : tier >= 2 ? '#fde047' : '#fbbf24');
        const sparkCol = isCell ? '#bef264' : tier >= 2 ? '#38bdf8' : '#fef08a';
        const p = ev.pos || f?.pos || { x: 0, y: 1.0, z: 0 };
        this.explosionDomes.spawn(p, { hex: auraCol, radius: tier >= 2 ? 8.2 : 6.2, durationSec: 0.54 });
        this.refractionPool.spawn(p, { hex: sparkCol, maxRadius: tier >= 2 ? 14.0 : 10.0, durationSec: 0.46 });
        this.pool.spawnShockwaveRing(p, { hex: auraCol, maxRadius: tier >= 2 ? 12.5 : 8.8, durationSec: 0.48 });
        this.pool.spawnImpactFlare({ x: p.x, y: p.y + 1.2, z: p.z }, camera, { hex: '#fef08a', scale: tier >= 2 ? 7.2 : 5.2, durationSec: 0.36 });
        this.pool.spawnBurst(p, { hex: auraCol, count: tier >= 2 ? 110 : 88, speed: 28, lifeSec: 0.72, gravity: 5.5 });
        this.velocitySparks.spawn(p, { hex: sparkCol, count: tier >= 2 ? 48 : 28, speed: 30, lifeSec: 0.42, gravity: 3.0 });
        this.dustPool.spawn(p, { count: 14, scale: 3.8, speed: 9.0, life: 1.0 });
        this.speedLines.trigger({ hex: auraCol, durationMs: 185 });
        this._triggerImpact(tier >= 2 ? 78 : 62, isCell ? 'bw_emerald' : 'bw_gold', renderPipe);
        if (fighterViews?.[ev.slot]?.setTransformTier) fighterViews[ev.slot].setTransformTier(tier);
        if (cameraRig) cameraRig.addTrauma(tier >= 2 ? 0.92 : 0.78);
        if (audio) {
          audio.playDBZEvent(tier >= 2 ? 'transform_tier2' : 'super_saiyan_transform', p, { intensity: 1.14 });
          audio.playVoice?.(slotCh(ev.slot), fid, tier >= 2 ? 'transform_tier2' : 'awaken');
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
        if ((ev.radius || 0) >= 6.5) this._triggerImpact(75, 'bw_gold', renderPipe);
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
            if (victim) audio.playVoice?.(slotCh(ev.slot), victim.fighterId, 'hit', { minInterval: 0.18, probability: 0.50 });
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
        this.refractionPool.spawn(ev.pos, { hex: '#fde047', maxRadius: 14.0, durationSec: 0.48 });
        this.velocitySparks.spawn(ev.pos, { hex: '#fef08a', count: 36, speed: 30, lifeSec: 0.38 });
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: '#ffffff', scale: 8.8, durationSec: 0.35 });
        this.speedLines.trigger({ hex: '#fde047', durationMs: 180 });
        this._triggerImpact(85, 'bw_gold', renderPipe);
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
          if (f) audio.playVoice?.(slotCh(ev.slot), f.fighterId, 'kiai', { minInterval: 0.15, probability: 0.50 });
        }
      } else if (ev.type === 'beam_clash_resolved' || ev.type === 'beam_hit') {
        const isClash = ev.type === 'beam_clash_resolved';
        const vSlot = ev.loserSlot ?? ev.victimSlot;
        const victim = fighterAt(vSlot);
        this.explosionDomes.spawn(ev.pos, { hex: ev.beamHex || '#ff9e00', radius: isClash ? 11.5 : 7.8, durationSec: 0.58 });
        this.refractionPool.spawn(ev.pos, { hex: ev.beamHex || '#ff9e00', maxRadius: isClash ? 16.5 : 12.0, durationSec: 0.52 });
        this.velocitySparks.spawn(ev.pos, { hex: '#fef08a', count: isClash ? 52 : 34, speed: 32, lifeSec: 0.44 });
        this.pool.spawnShockwaveRing(ev.pos, { hex: ev.beamHex || '#ff9e00', maxRadius: 20.0, durationSec: 0.6 });
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: '#fef08a', scale: 10.2, durationSec: 0.44 });
        this.pool.spawnBurst(ev.pos, { hex: ev.beamHex || '#38bdf8', count: 96, speed: 28, lifeSec: 0.72, gravity: -3.0 });
        this.dustPool.spawn(ev.pos, { count: 14, scale: 4.4, speed: 9.0, life: 1.1 });
        this.speedLines.trigger({ hex: ev.beamHex || '#fde047', durationMs: isClash ? 200 : 155 });
        this._triggerImpact(isClash ? 100 : 75, 'bw_gold', renderPipe);
        if (worldZones) {
          worldZones.spawnImpactCrater(ev.pos, 6.2);
          worldZones.spawnBeamScorchDecal?.(ev.pos, ev.dir || null, isClash ? 5.2 : 3.6);
        }
        if (fighterViews[vSlot]) fighterViews[vSlot].triggerHitFlash();
        if (cameraRig) cameraRig.addTrauma(0.95);
        if (audio) {
          audio.playDBZEvent(isClash ? 'beam_clash_cataclysm' : 'explosion_large', ev.pos, { intensity: 1.16 });
          if (ev.guardPierced) audio.playDBZEvent('guard_crush', ev.pos, { intensity: 0.88 });
          if (victim) audio.playVoice?.(slotCh(vSlot), victim.fighterId, 'hit', { minInterval: 0.1, probability: 0.70 });
        }
      } else if (ev.type === 'water_wake') {
        if (worldZones) worldZones.disturbWater(ev.pos.x, ev.pos.z, 0.75);
        this.pool.spawnShockwaveRing(ev.pos, { hex: '#bae6fd', maxRadius: 5.4, durationSec: 0.34 });
        this.pool.spawnBurst(ev.pos, { hex: '#e0f2fe', count: 18, speed: 9.5, lifeSec: 0.38, gravity: -14.0 });
        if (audio) audio.playDBZEvent('water_skim', ev.pos, { intensity: 0.74 });
      } else if (ev.type === 'ki_deflected') {
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: '#e0f2fe', scale: 2.8, durationSec: 0.16 });
        this.pool.spawnBurst(ev.pos, { hex: '#bae6fd', count: 18, speed: 15, lifeSec: 0.25, gravity: -2.0 });
        this.velocitySparks.spawn(ev.pos, { hex: '#e0f2fe', count: 16, speed: 20, lifeSec: 0.22 });
        if (audio) audio.playDBZEvent('ki_deflect', ev.pos, { intensity: 0.88 });
      } else if (ev.type === 'ki_hit') {
        const victim = fighterAt(ev.victimSlot);
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: ev.colorHex || '#38bdf8', scale: 3.0, durationSec: 0.18 });
        this.pool.spawnBurst(ev.pos, { hex: ev.colorHex || '#38bdf8', count: 22, speed: 15, lifeSec: 0.3, gravity: -4.0 });
        this.velocitySparks.spawn(ev.pos, { hex: ev.colorHex || '#38bdf8', count: 16, speed: 20, lifeSec: 0.24 });
        if (audio) {
          audio.playDBZEvent(ev.kind === 'death_beam' ? 'death_beam_fire' : 'ki_hit_explode', ev.pos, { intensity: 0.86 });
          if (victim && (ev.damage || 0) >= 60) {
            audio.playVoice?.(slotCh(ev.victimSlot), victim.fighterId, 'hit', { probability: 0.45 });
          }
        }
      } else if (ev.type === 'dragon_pursuit_start' || (ev.type === 'dragon_homing_chase' && !pursuitStartSlots.has(ev.slot))) {
        const f = fighterAt(ev.slot);
        const fid = ev.fighterId || f?.fighterId || 'goku';
        const col = ev.colorHex || '#38bdf8';
        const p = ev.pos || f?.pos;
        if (p) {
          this.shunkanPool.spawn(p, camera);
          this.refractionPool.spawn(p, { hex: col, dir: ev.dir || f?.facingDir, maxRadius: 7.8, durationSec: 0.34, machCone: true });
          this.velocitySparks.spawn(p, { hex: '#fde047', count: 28, speed: 28, dir: ev.dir, lifeSec: 0.28 });
          this.pool.spawnShockwaveRing(p, { hex: col, maxRadius: 6.8, durationSec: 0.28 });
          this.pool.spawnShockwaveRing(p, { hex: '#fde047', maxRadius: 4.8, durationSec: 0.22 });
          this.speedLines.trigger({ hex: col, durationMs: 145 });
        }
        if (cameraRig) cameraRig.addTrauma(0.32);
        if (audio) {
          audio.playDBZEvent('dragon_pursuit_launch', p, { chain: ev.chain || ev.chaseChainCount || 1, intensity: 1.04 });
          if (ev.type === 'dragon_pursuit_start') {
            audio.playVoice?.(slotCh(ev.slot), fid, 'pursuit', { probability: 0.55 });
          }
        }
      } else if (ev.type === 'melee_clash_started') {
        this.refractionPool.spawn(ev.pos, { hex: '#fde047', maxRadius: 11.5, durationSec: 0.44 });
        this.velocitySparks.spawn(ev.pos, { hex: '#fef08a', count: 38, speed: 28, lifeSec: 0.34 });
        this.pool.spawnShockwaveRing(ev.pos, { hex: '#fde047', maxRadius: 11.0, durationSec: 0.42 });
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: '#ffffff', scale: 7.2, durationSec: 0.30 });
        this.speedLines.trigger({ hex: '#fde047', durationMs: 180 });
        if (cameraRig) cameraRig.addTrauma(0.76);
        if (audio) {
          audio.playDBZEvent('melee_clash_lock', ev.pos, { intensity: 1.08 });
          audio.playVoice?.('announcer', 'announcer', 'melee_clash');
          if (fighters?.[0]) audio.playVoice?.('slot0', fighters[0].fighterId, 'melee_clash');
        }
      } else if (ev.type === 'melee_clash_exchange') {
        const col = ev.leadSlot === 0 ? '#38bdf8' : '#f59e0b';
        this.refractionPool.spawn(ev.pos, { hex: col, maxRadius: 6.0, durationSec: 0.22 });
        this.velocitySparks.spawn(ev.pos, { hex: '#fef08a', count: 22, speed: 26, lifeSec: 0.24 });
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: '#fde047', scale: 4.2, durationSec: 0.16 });
        if (cameraRig) cameraRig.addTrauma(0.24);
        if (audio) audio.playDBZEvent('melee_clash_hit', ev.pos, { intensity: 0.96 });
      } else if (ev.type === 'melee_clash_resolved') {
        const victim = fighterAt(ev.loserSlot);
        this.explosionDomes.spawn(ev.pos, { hex: '#ff9e00', radius: 9.2, durationSec: 0.52 });
        this.refractionPool.spawn(ev.pos, { hex: '#fde047', maxRadius: 14.5, durationSec: 0.50 });
        this.velocitySparks.spawn(ev.pos, { hex: '#ff9e00', count: 48, speed: 34, lifeSec: 0.42 });
        this.pool.spawnShockwaveRing(ev.pos, { hex: '#ff9e00', maxRadius: 14.0, durationSec: 0.48 });
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: '#fef08a', scale: 9.2, durationSec: 0.36 });
        this.dustPool.spawn(ev.pos, { count: 12, scale: 3.8, speed: 8.5, life: 0.95 });
        this.speedLines.trigger({ hex: '#ff9e00', durationMs: 195 });
        this._triggerImpact(90, 'bw_gold', renderPipe);
        if (fighterViews?.[ev.loserSlot]) fighterViews[ev.loserSlot].triggerHitFlash();
        if (cameraRig) cameraRig.addTrauma(0.92);
        if (audio) {
          audio.playDBZEvent('melee_clash_cataclysm', ev.pos, { intensity: 1.15 });
          if (victim) audio.playVoice?.(slotCh(ev.loserSlot), victim.fighterId, 'hit', { minInterval: 0.1, probability: 0.70 });
        }
      } else if (ev.type === 'sonic_sway_evade') {
        const f = fighterAt(ev.slot);
        const fid = ev.fighterId || f?.fighterId || 'goku';
        const pos = ev.pos || f?.pos;
        if (pos) {
          this.shunkanPool.spawn(pos, camera);
          this.refractionPool.spawn(pos, { hex: '#7dd3fc', maxRadius: 4.8, durationSec: 0.24 });
          this.velocitySparks.spawn(pos, { hex: '#bae6fd', count: 16, speed: 18, lifeSec: 0.22 });
        }
        if (cameraRig) cameraRig.addTrauma(0.18);
        if (audio) {
          audio.playDBZEvent('sonic_sway_whoosh', pos, { intensity: 0.94 });
          audio.playVoice?.(slotCh(ev.slot), fid, 'sway', { probability: 0.45 });
        }
      } else if (ev.type === 'ki_reflected') {
        const f = fighterAt(ev.slot);
        const fid = ev.fighterId || f?.fighterId || 'goku';
        const fx = this.fighterFx[ev.slot];
        if (fx) fx.slashTimer = 0.22;
        this.refractionPool.spawn(ev.pos, { hex: ev.colorHex || '#38bdf8', dir: ev.dir, maxRadius: 5.6, durationSec: 0.26, machCone: true });
        this.velocitySparks.spawn(ev.pos, { hex: '#fef08a', count: 26, speed: 26, dir: ev.dir, lifeSec: 0.28 });
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: '#ffffff', scale: 4.4, durationSec: 0.20 });
        this.speedLines.trigger({ hex: ev.colorHex || '#38bdf8', durationMs: 125 });
        if (cameraRig) cameraRig.addTrauma(0.30);
        if (audio) {
          audio.playDBZEvent('ki_reflect_ping', ev.pos, { intensity: 1.0 });
          audio.playVoice?.(slotCh(ev.slot), fid, 'deflect', { probability: 0.45 });
        }
      } else if (ev.type === 'grab_connected') {
        const f = fighterAt(ev.attackerSlot);
        const fid = ev.fighterId || f?.fighterId || 'goku';
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: '#fde047', scale: 3.6, durationSec: 0.18 });
        this.velocitySparks.spawn(ev.pos, { hex: '#fbbf24', count: 18, speed: 16, lifeSec: 0.24 });
        if (cameraRig) cameraRig.addTrauma(0.28);
        if (audio) {
          audio.playDBZEvent('grab_lock', ev.pos, { intensity: 0.96 });
          if (fid === 'piccolo') audio.playDBZEvent('piccolo_arm_stretch', ev.pos, { intensity: 0.92 });
        }
      } else if (ev.type === 'grab_teched') {
        this.refractionPool.spawn(ev.pos, { hex: '#bae6fd', maxRadius: 6.2, durationSec: 0.28 });
        this.velocitySparks.spawn(ev.pos, { hex: '#e0f2fe', count: 26, speed: 22, lifeSec: 0.28 });
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: '#e0f2fe', scale: 4.6, durationSec: 0.22 });
        if (cameraRig) cameraRig.addTrauma(0.36);
        if (audio) {
          audio.playDBZEvent('guard_block', ev.pos, { intensity: 1.02 });
          audio.playDBZEvent('ki_reflect_ping', ev.pos, { intensity: 0.85 });
        }
      } else if (ev.type === 'throw_launched') {
        const f = fighterAt(ev.attackerSlot);
        const fid = ev.fighterId || f?.fighterId || 'goku';
        const victim = fighterAt(ev.victimSlot);
        this.refractionPool.spawn(ev.pos, { hex: '#ff9e00', dir: ev.dir, maxRadius: 8.6, durationSec: 0.38, machCone: true });
        this.velocitySparks.spawn(ev.pos, { hex: '#fde047', count: 34, speed: 28, dir: ev.dir, lifeSec: 0.34 });
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: '#ff9e00', scale: 5.8, durationSec: 0.26 });
        this.speedLines.trigger({ hex: '#ff9e00', durationMs: 165 });
        if (fighterViews?.[ev.victimSlot]) fighterViews[ev.victimSlot].triggerHitFlash();
        if (cameraRig) cameraRig.addTrauma(0.68);
        if (audio) {
          audio.playDBZEvent('throw_launch', ev.pos, { fighterId: fid, intensity: 1.08 });
          audio.playVoice?.(slotCh(ev.attackerSlot), fid, 'throw', { probability: 0.70 });
          if (victim) audio.playVoice?.(slotCh(ev.victimSlot), victim.fighterId, 'hit', { minInterval: 0.14, probability: 0.50 });
        }
      } else if (ev.type === 'revenge_counter') {
        const f = fighterAt(ev.slot);
        const fid = ev.fighterId || f?.fighterId || 'goku';
        const victim = fighterAt(ev.victimSlot);
        const col = ev.colorHex || '#f43f5e';
        this.explosionDomes.spawn(ev.pos, { hex: col, radius: 6.8, durationSec: 0.44 });
        this.refractionPool.spawn(ev.pos, { hex: col, maxRadius: 11.2, durationSec: 0.42 });
        this.velocitySparks.spawn(ev.pos, { hex: '#fef08a', count: 44, speed: 30, lifeSec: 0.38 });
        this.pool.spawnShockwaveRing(ev.pos, { hex: col, maxRadius: 10.5, durationSec: 0.38 });
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: '#ffffff', scale: 6.8, durationSec: 0.28 });
        this.speedLines.trigger({ hex: col, durationMs: 185 });
        this._triggerImpact(66, 'bw_crimson', renderPipe);
        if (ev.victimSlot !== undefined && fighterViews?.[ev.victimSlot]) fighterViews[ev.victimSlot].triggerHitFlash();
        if (cameraRig) cameraRig.addTrauma(0.82);
        if (audio) {
          audio.playDBZEvent('revenge_counter_burst', ev.pos, { intensity: 1.12 });
          audio.playVoice?.(slotCh(ev.slot), fid, 'revenge_counter');
          audio.playVoice?.('announcer', 'announcer', 'counter');
          if (victim && (ev.damage || 0) > 0) audio.playVoice?.(slotCh(ev.victimSlot), victim.fighterId, 'hit', { minInterval: 0.14, probability: 0.50 });
        }
      } else if (ev.type === 'terrain_skid') {
        this.scorchedTrenchPool.spawn(ev.pos, { dir: ev.dir, hex: '#d97706', width: 1.55, length: 3.4, lifeSec: 4.5 });
        this.dustPool.spawn(ev.pos, { count: 9, colorHex: '#c98e62', spread: 2.2, scale: 3.0, speed: 6.5, life: 0.85 });
        this.velocitySparks.spawn(ev.pos, { hex: '#fbbf24', count: 14, speed: 14, lifeSec: 0.26 });
        if (cameraRig) cameraRig.addTrauma(0.32);
        if (audio) audio.playDBZEvent('terrain_skid', ev.pos, { speed: ev.speed || 20, intensity: 0.92 });
      } else if (ev.type === 'wall_slam') {
        const vSlot = ev.victimSlot ?? ev.slot;
        const victim = fighterAt(vSlot);
        this.refractionPool.spawn(ev.pos, { hex: '#fbbf24', dir: ev.normal, maxRadius: 9.2, durationSec: 0.40 });
        this.velocitySparks.spawn(ev.pos, { hex: '#ff9e00', count: 36, speed: 26, dir: ev.normal, lifeSec: 0.36 });
        this.pool.spawnShockwaveRing(ev.pos, { hex: '#d97706', maxRadius: 9.6, durationSec: 0.40 });
        this.pool.spawnImpactFlare(ev.pos, camera, { hex: '#fde047', scale: 6.2, durationSec: 0.28 });
        this.dustPool.spawn(ev.pos, { count: 14, colorHex: '#c98e62', spread: 3.0, scale: 3.8, speed: 8.5, life: 1.0 });
        if (worldZones) worldZones.spawnImpactCrater(ev.pos, 4.4);
        this.speedLines.trigger({ hex: '#fbbf24', durationMs: 165 });
        if (fighterViews?.[vSlot]) fighterViews[vSlot].triggerHitFlash();
        if (cameraRig) cameraRig.addTrauma(0.76);
        if (audio) {
          audio.playDBZEvent('wall_slam_crater', ev.pos, { intensity: 1.10 });
          if (victim) audio.playVoice?.(slotCh(vSlot), victim.fighterId, 'hit', { minInterval: 0.14, probability: 0.55 });
        }
      } else if (ev.type === 'ukemi_recovery') {
        const f = fighterAt(ev.slot);
        const fid = ev.fighterId || f?.fighterId || 'goku';
        this.refractionPool.spawn(ev.pos, { hex: '#7dd3fc', maxRadius: 4.5, durationSec: 0.24 });
        this.velocitySparks.spawn(ev.pos, { hex: '#e0f2fe', count: 16, speed: 16, lifeSec: 0.22 });
        this.pool.spawnShockwaveRing(ev.pos, { hex: '#bae6fd', maxRadius: 4.2, durationSec: 0.24 });
        if (audio) {
          audio.playDBZEvent('ukemi_snap', ev.pos, { intensity: 0.92 });
          audio.playVoice?.(slotCh(ev.slot), fid, 'ukemi', { probability: 0.45 });
        }
      } else if (ev.type === 'tag_switch') {
        const p = ev.pos || fighterAt(ev.slot)?.pos;
        if (p) {
          this.shunkanPool.spawn(p, camera);
          this.refractionPool.spawn(p, { hex: '#38bdf8', maxRadius: 7.2, durationSec: 0.32 });
          this.pool.spawnShockwaveRing(p, { hex: '#fde047', maxRadius: 8.0, durationSec: 0.34 });
          this.pool.spawnImpactFlare(p, camera, { hex: '#ffffff', scale: 5.2, durationSec: 0.22 });
          this.velocitySparks.spawn(p, { hex: '#38bdf8', count: 28, speed: 22, lifeSec: 0.30 });
        }
        if (cameraRig) cameraRig.addTrauma(0.32);
        if (audio) {
          audio.playDBZEvent('tag_switch_burst', p, { intensity: 1.0 });
          if (ev.toFighterId) audio.playVoice?.(slotCh(ev.slot), ev.toFighterId, 'select');
        }
      } else if (ev.type === 'ring_out') {
        const p = ev.pos || fighterAt(ev.loserSlot)?.pos;
        if (p) {
          this.pool.spawnShockwaveRing(p, { hex: '#f59e0b', maxRadius: 12.0, durationSec: 0.45 });
          this.dustPool.spawn(p, { count: 14, scale: 3.6, speed: 8.0, life: 0.95 });
        }
        if (cameraRig) cameraRig.addTrauma(0.75);
        if (audio) audio.playDBZEvent('ring_out_gong', p, { intensity: 1.10 });
      } else if (ev.type === 'timer_countdown_tick') {
        if (audio) audio.playDBZEvent('timer_tick', null, { intensity: 0.72 });
      } else if (ev.type === 'volcanic_namek_triggered') {
        const mid = { x: 0, y: 12, z: 0 };
        this.explosionDomes.spawn(mid, { hex: '#ea580c', radius: 8.5, durationSec: 0.56 });
        this.pool.spawnShockwaveRing(mid, { hex: '#f97316', maxRadius: 24.0, durationSec: 0.58 });
        this._triggerImpact(95, 'bw_crimson', renderPipe);
        if (cameraRig) cameraRig.addTrauma(0.95);
        if (audio) audio.playDBZEvent('explosion_large', mid, { intensity: 1.18 });
      } else if (ev.type === 'super_perception_parry') {
        const f = fighterAt(ev.slot);
        const fid = ev.fighterId || f?.fighterId || 'goku';
        const p = ev.pos || f?.pos;
        if (p) {
          this.refractionPool.spawn(p, { hex: '#38bdf8', dir: ev.dir || f?.facingDir, maxRadius: 8.4, durationSec: 0.32, machCone: Boolean(ev.dir || f?.facingDir) });
          this.pool.spawnShockwaveRing(p, { hex: '#fde047', maxRadius: 9.2, durationSec: 0.34 });
          this.pool.spawnImpactFlare(p, camera, { hex: '#ffffff', scale: 5.8, durationSec: 0.24 });
          this.velocitySparks.spawn(p, { hex: '#7dd3fc', count: 32, speed: 28, dir: ev.dir, lifeSec: 0.30 });
          this.speedLines.trigger({ hex: '#38bdf8', durationMs: 150 });
        }
        this._triggerImpact(68, 'bw_cyan', renderPipe);
        if (cameraRig) cameraRig.addTrauma(0.42);
        if (audio) {
          audio.playDBZEvent('super_perception_parry', p, { intensity: 1.06 });
          audio.playVoice?.(slotCh(ev.slot), fid, 'deflect', { probability: 0.55 });
        }
      } else if (ev.type === 'z_burst_flank') {
        const f = fighterAt(ev.slot);
        const fx = this.fighterFx[ev.slot];
        if (fx) fx.slashTimer = 0.28;
        const depart = ev.departPos || ev.fromPos;
        const dest = ev.pos || f?.pos;
        if (depart) {
          this.shunkanPool.spawn(depart, camera);
          this.pool.spawnBurst(depart, { hex: '#38bdf8', count: 20, speed: 16, lifeSec: 0.24, gravity: 0 });
        }
        if (dest) {
          this.shunkanPool.spawn(dest, camera);
          this.refractionPool.spawn(dest, { hex: '#38bdf8', dir: ev.dir || f?.facingDir, maxRadius: 6.8, durationSec: 0.30, machCone: true });
          this.pool.spawnShockwaveRing(dest, { hex: '#fde047', maxRadius: 6.4, durationSec: 0.28 });
          this.velocitySparks.spawn(dest, { hex: '#bae6fd', count: 24, speed: 24, dir: ev.dir, lifeSec: 0.26 });
        }
        if (cameraRig) cameraRig.addTrauma(0.28);
        if (audio) audio.playDBZEvent('z_burst_flank', dest, { intensity: 1.0 });
      } else if (ev.type === 'directional_finisher') {
        const p = ev.pos || fighterAt(ev.victimSlot ?? ev.slot)?.pos;
        if (p) {
          const isDown = (ev.finisherDir ?? 0) < 0;
          const col = isDown ? '#f97316' : (ev.finisherDir ?? 0) > 0 ? '#38bdf8' : '#fde047';
          this.refractionPool.spawn(p, { hex: col, dir: ev.dir, maxRadius: 8.2, durationSec: 0.36, machCone: Boolean(ev.dir) });
          this.velocitySparks.spawn(p, { hex: col, count: 28, speed: 26, dir: ev.dir, lifeSec: 0.32 });
          this.pool.spawnShockwaveRing(p, { hex: col, maxRadius: 8.8, durationSec: 0.34 });
          if (isDown && worldZones) worldZones.spawnImpactCrater(p, 4.8);
          this.speedLines.trigger({ hex: col, durationMs: 145 });
        }
        if (cameraRig) cameraRig.addTrauma(0.56);
        if (audio) audio.playDBZEvent('directional_finisher', p, { intensity: 1.04 });
      } else if (ev.type === 'tag_combo_switch') {
        const p = ev.pos || fighterAt(ev.slot)?.pos;
        if (p) {
          this.shunkanPool.spawn(p, camera);
          this.refractionPool.spawn(p, { hex: '#fde047', maxRadius: 7.8, durationSec: 0.32 });
          this.pool.spawnShockwaveRing(p, { hex: '#38bdf8', maxRadius: 8.6, durationSec: 0.34 });
          this.velocitySparks.spawn(p, { hex: '#fde047', count: 30, speed: 24, lifeSec: 0.30 });
        }
        if (cameraRig) cameraRig.addTrauma(0.36);
        if (audio) audio.playDBZEvent('tag_combo_switch', p, { intensity: 1.04 });
      } else if (ev.type === 'boss_phase_shift') {
        const p = ev.pos || fighterAt(ev.slot ?? 1)?.pos || { x: 0, y: 4, z: 0 };
        this.explosionDomes.spawn(p, { hex: '#ef4444', radius: 12.5, durationSec: 0.62 });
        this.refractionPool.spawn(p, { hex: '#fbbf24', maxRadius: 15.5, durationSec: 0.54 });
        this.pool.spawnShockwaveRing(p, { hex: '#f43f5e', maxRadius: 18.0, durationSec: 0.56 });
        this.velocitySparks.spawn(p, { hex: '#fde047', count: 56, speed: 32, lifeSec: 0.46 });
        this.dustPool.spawn(p, { count: 14, colorHex: '#d97706', spread: 4.0, scale: 4.2, speed: 9.0, life: 1.05 });
        this.speedLines.trigger({ hex: '#f43f5e', durationMs: 195 });
        this._triggerImpact(95, 'bw_crimson', renderPipe);
        if (cameraRig) cameraRig.addTrauma(0.92);
        if (audio) audio.playDBZEvent('boss_phase_shift', p, { intensity: 1.15 });
      } else if (ev.type === 'boss_stagger_break') {
        const bSlot = ev.bossSlot ?? 1;
        const p = ev.pos || fighterAt(bSlot)?.pos || { x: 0, y: 4, z: 0 };
        this.explosionDomes.spawn(p, { hex: '#fbbf24', radius: 10.5, durationSec: 0.56 });
        this.refractionPool.spawn(p, { hex: '#7dd3fc', maxRadius: 14.5, durationSec: 0.48 });
        this.pool.spawnShockwaveRing(p, { hex: '#38bdf8', maxRadius: 16.0, durationSec: 0.50 });
        this.pool.spawnImpactFlare(p, camera, { hex: '#ffffff', scale: 9.6, durationSec: 0.38 });
        this.velocitySparks.spawn(p, { hex: '#fef08a', count: 68, speed: 36, lifeSec: 0.48 });
        this.speedLines.trigger({ hex: '#fde047', durationMs: 200 });
        this._triggerImpact(105, 'bw_gold', renderPipe);
        if (fighterViews?.[bSlot]) fighterViews[bSlot].triggerHitFlash();
        if (cameraRig) cameraRig.addTrauma(0.90);
        if (audio) audio.playDBZEvent('boss_stagger_break', p, { intensity: 1.16 });
      } else if (ev.type === 'dragon_ball_pickup') {
        const p = ev.pos || fighterAt(ev.slot ?? 0)?.pos;
        if (p) {
          this.pool.spawnImpactFlare(p, camera, { hex: '#fde047', scale: 6.4, durationSec: 0.34 });
          this.pool.spawnShockwaveRing(p, { hex: '#fbbf24', maxRadius: 9.0, durationSec: 0.42 });
          this.velocitySparks.spawn(p, { hex: '#fef08a', count: 34, speed: 20, lifeSec: 0.44, gravity: 8.0 });
        }
        if (cameraRig) cameraRig.addTrauma(0.28);
        if (audio) audio.playDBZEvent('dragon_ball_pickup', p, { intensity: 1.05 });
      } else if (ev.type === 'shenron_surge') {
        const p = ev.pos || fighterAt(ev.slot ?? 0)?.pos || { x: 0, y: 2, z: 0 };
        this.shenronSurgeRig.spawn(p, { durationSec: 1.65 });
        this.explosionDomes.spawn(p, { hex: '#34d399', radius: 11.5, durationSec: 0.64 });
        this.refractionPool.spawn(p, { hex: '#fde047', maxRadius: 15.0, durationSec: 0.52 });
        this.pool.spawnShockwaveRing(p, { hex: '#fbbf24', maxRadius: 18.0, durationSec: 0.56 });
        this.pool.spawnBurst(p, { hex: '#34d399', count: 80, speed: 24, lifeSec: 0.78, gravity: 10.0 });
        this.velocitySparks.spawn(p, { hex: '#fef08a', count: 52, speed: 28, lifeSec: 0.52, gravity: 6.0 });
        this.speedLines.trigger({ hex: '#fde047', durationMs: 190 });
        this._triggerImpact(100, 'bw_gold', renderPipe);
        if (cameraRig) cameraRig.addTrauma(0.86);
        if (audio) audio.playDBZEvent('shenron_surge', p, { intensity: 1.15 });
      } else if (ev.type === 'stage_scorched_crater') {
        const p = ev.pos || { x: 0, y: 2, z: 0 };
        if (worldZones) {
          worldZones.triggerScorchedCrater?.(p);
          worldZones.spawnImpactCrater(p, Math.max(6.5, Math.min(11.0, (ev.radius || 9.5) * 0.45)));
        }
        // Keep blast dome radius <= 7.2m so camera stays crystal-clear without milky screen wash!
        this.explosionDomes.spawn(p, { hex: '#f97316', radius: 7.2, durationSec: 0.46 });
        this.refractionPool.spawn(p, { hex: '#fbbf24', maxRadius: 12.5, durationSec: 0.46 });
        this.pool.spawnShockwaveRing(p, { hex: '#ea580c', maxRadius: 18.0, durationSec: 0.52 });
        this.dustPool.spawn(p, { count: 14, colorHex: '#b46a3e', spread: 4.5, scale: 4.2, speed: 9.0, life: 1.10 });
        this.speedLines.trigger({ hex: '#f97316', durationMs: 170 });
        this._triggerImpact(90, 'bw_gold', renderPipe);
        if (cameraRig) cameraRig.addTrauma(0.92);
        if (audio) audio.playDBZEvent('stage_scorched_crater', p, { intensity: 1.16 });
      } else if (ev.type === 'hazard_lava_geyser') {
        const p = ev.pos;
        const isTele = ev.phase === 'telegraph';
        if (p) {
          if (isTele) {
            this.pool.spawnShockwaveRing(p, { hex: ev.subkind === 'storm_lightning' ? '#fde047' : '#fb923c', maxRadius: 5.8, durationSec: 0.34 });
          } else {
            this.explosionDomes.spawn(p, { hex: ev.subkind === 'storm_lightning' ? '#facc15' : '#ea580c', radius: 6.2, durationSec: 0.46 });
            this.pool.spawnShockwaveRing(p, { hex: '#fb923c', maxRadius: 9.5, durationSec: 0.40 });
            this.velocitySparks.spawn(p, { hex: '#fde047', count: 28, speed: 24, lifeSec: 0.42, gravity: -12.0 });
          }
        }
        if (cameraRig) cameraRig.addTrauma(isTele ? 0.14 : 0.45);
        if (audio && !isTele) audio.playDBZEvent('hazard_lava_geyser', p, { intensity: 1.0 });
      } else if (ev.type === 'hazard_rockslide') {
        const p = ev.pos;
        const isTele = ev.phase === 'telegraph';
        if (p) {
          if (isTele) {
            this.pool.spawnShockwaveRing(p, { hex: '#f59e0b', maxRadius: 6.4, durationSec: 0.36 });
          } else {
            this.dustPool.spawn(p, { count: 12, colorHex: '#c2814c', spread: 3.6, scale: 3.8, speed: 7.5, life: 1.0 });
            this.pool.spawnShockwaveRing(p, { hex: '#d97706', maxRadius: 8.5, durationSec: 0.38 });
            if (worldZones) worldZones.spawnImpactCrater(p, 3.8);
          }
        }
        if (cameraRig) cameraRig.addTrauma(isTele ? 0.12 : 0.42);
        if (audio && !isTele) audio.playDBZEvent('hazard_rockslide', p, { intensity: 0.96 });
      } else if (ev.type === 'hazard_gravity_pulse') {
        if (ev.phase !== 'ended') {
          const p = ev.pos || { x: 0, y: 1.0, z: 0 };
          const isTele = ev.phase === 'telegraph';
          this.refractionPool.spawn(p, { hex: '#a855f7', maxRadius: isTele ? 8.5 : 14.0, durationSec: 0.50 });
          this.pool.spawnShockwaveRing(p, { hex: '#c084fc', maxRadius: isTele ? 12.0 : 18.0, durationSec: 0.52 });
          if (cameraRig) cameraRig.addTrauma(isTele ? 0.15 : 0.38);
          if (audio && !isTele) audio.playDBZEvent('hazard_gravity_pulse', p, { intensity: 0.98 });
        }
      } else if (ev.type === 'hazard_spire_shockwave' || ev.type === 'hazard_conduit_surge') {
        const p = ev.pos;
        const isTele = ev.phase === 'telegraph';
        const isConduit = ev.type === 'hazard_conduit_surge';
        if (p) {
          if (isTele) {
            this.pool.spawnShockwaveRing(p, { hex: isConduit ? '#f59e0b' : '#22d3ee', maxRadius: 6.2, durationSec: 0.34 });
          } else {
            this.refractionPool.spawn(p, { hex: '#38bdf8', maxRadius: 10.5, durationSec: 0.42 });
            this.pool.spawnShockwaveRing(p, { hex: isConduit ? '#38bdf8' : '#22d3ee', maxRadius: 11.0, durationSec: 0.40 });
            this.velocitySparks.spawn(p, { hex: isConduit ? '#fde047' : '#7dd3fc', count: 30, speed: 26, lifeSec: 0.36, gravity: -4.0 });
          }
        }
        if (cameraRig) cameraRig.addTrauma(isTele ? 0.14 : 0.48);
        if (audio && !isTele) audio.playDBZEvent('hazard_lava_geyser', p, { intensity: 1.0 });
      } else if (ev.type === 'perfect_barrier' || ev.type === 'cell_barrier') {
        const p = ev.pos || fighterAt(ev.slot)?.pos || { x: 0, y: 1.2, z: 0 };
        this.perfectBarrierPool.spawn(p, {
          outerHex: ev.colorHex || '#22c55e',
          coreHex: '#fde047',
          radius: ev.radius || 4.0,
          durationSec: ev.durationSec || 0.78,
        });
        this.pool.spawnShockwaveRing(p, { hex: '#4ade80', maxRadius: 8.6, durationSec: 0.38 });
        this.velocitySparks.spawn(p, { hex: '#bef264', count: 32, speed: 24, lifeSec: 0.34 });
        if (cameraRig) cameraRig.addTrauma(0.45);
        if (audio) audio.playDBZEvent('super_perception_parry', p, { intensity: 1.08 });
      } else if (ev.type === 'cell_jr_swarm') {
        const p = ev.pos || fighterAt(ev.slot ?? 1)?.pos || { x: 0, y: 3.0, z: 0 };
        this.perfectBarrierPool.spawn(p, { outerHex: '#22c55e', coreHex: '#38bdf8', radius: 4.4, durationSec: 0.62 });
        this.pool.spawnShockwaveRing(p, { hex: '#38bdf8', maxRadius: 11.5, durationSec: 0.44 });
        this.velocitySparks.spawn(p, { hex: '#4ade80', count: 36, speed: 26, lifeSec: 0.38 });
        if (cameraRig) cameraRig.addTrauma(0.48);
        if (audio) audio.playDBZEvent('boss_phase_shift', p, { intensity: 1.02 });
      } else if (ev.type === 'solar_kamehameha_clash') {
        const p = ev.pos || fighterAt(ev.slot ?? 1)?.pos || { x: 0, y: 4.0, z: 0 };
        this.explosionDomes.spawn(p, { hex: '#22c55e', radius: 9.8, durationSec: 0.56 });
        this.refractionPool.spawn(p, { hex: '#38bdf8', maxRadius: 15.0, durationSec: 0.48 });
        this.pool.spawnShockwaveRing(p, { hex: '#fde047', maxRadius: 18.0, durationSec: 0.50 });
        this.velocitySparks.spawn(p, { hex: '#4ade80', count: 48, speed: 32, lifeSec: 0.44 });
        this.speedLines.trigger({ hex: '#38bdf8', durationMs: 185 });
        this._triggerImpact(74, 'bw_cyan', renderPipe);
        if (cameraRig) cameraRig.addTrauma(0.84);
        if (audio) audio.playDBZEvent('cell_solar_kamehameha', p, { intensity: 1.15 });
      } else if (ev.type === 'tile_shatter') {
        const p = ev.pos || { x: 0, y: 2.0, z: 0 };
        this.pool.spawnShockwaveRing(p, { hex: '#e7e5e4', maxRadius: 7.5, durationSec: 0.36 });
        this.pool.spawnBurst(p, { hex: '#d6d3d1', count: 38, speed: 18, lifeSec: 0.56, gravity: -19.0 });
        this.dustPool.spawn(p, { count: 9, colorHex: '#d6cfc2', spread: 2.8, scale: 3.0, speed: 6.5, life: 0.85 });
        if (worldZones) worldZones.spawnImpactCrater(p, 3.2);
        if (cameraRig) cameraRig.addTrauma(0.46);
        if (audio) audio.playDBZEvent('tile_shatter_marble', p, { intensity: 1.0 });
      } else if (ev.type === 'building_collapse') {
        const p = ev.pos || { x: 0, y: 2.0, z: 0 };
        this.explosionDomes.spawn(p, { hex: '#f97316', radius: 8.4, durationSec: 0.52 });
        this.pool.spawnShockwaveRing(p, { hex: '#fb923c', maxRadius: 14.0, durationSec: 0.48 });
        this.pool.spawnBurst(p, { hex: '#78716c', count: 64, speed: 22, lifeSec: 0.72, gravity: -20.0 });
        this.velocitySparks.spawn(p, { hex: '#fbbf24', count: 28, speed: 24, lifeSec: 0.38 });
        this.dustPool.spawn(p, { count: 16, colorHex: '#7c6f64', spread: 4.5, scale: 4.8, speed: 8.5, life: 1.2 });
        if (worldZones) worldZones.spawnImpactCrater(p, 5.4);
        if (cameraRig) cameraRig.addTrauma(0.74);
        if (audio) audio.playDBZEvent('building_debris_crash', p, { intensity: 1.10 });
      } else if (ev.type === 'dramatic_finish_start' || ev.type === 'dramatic_finish') {
        const p = ev.pos || fighterAt(ev.victimSlot ?? ev.loserSlot ?? 1)?.pos || { x: 0, y: 2.0, z: 0 };
        const winner = fighterAt(ev.winnerSlot ?? ev.slot ?? 0);
        const wDef = winner ? getFighterDef(winner.fighterId) : null;
        this.triggerDramaticFinishVfx(p, {
          beamHex: ev.beamHex || wDef?.awakenedBeamHex || '#38bdf8',
          accentHex: ev.accentHex || '#fde047',
          durationSec: 2.6,
          camera,
          cameraRig,
          worldZones,
          renderPipe,
        });
        if (audio) audio.playDBZEvent('dramatic_finish_boom', p, { intensity: 1.2 });
      }
    }
  }

  update(dt, sim, camera, fighterViews = null) {
    this._elapsed += dt;
    this.pool.update(dt);
    this.dustPool.update(dt, camera);
    this.explosionDomes.update(dt);
    this.shunkanPool.update(dt, camera);
    this.refractionPool.update(dt);
    this.velocitySparks.update(dt, camera);
    this.scorchedTrenchPool.update(dt);
    this.bossTelegraphRig?.update?.(sim, this._elapsed, fighterViews);
    this.shenronSurgeRig?.update?.(dt, this._elapsed);
    this.perfectBarrierPool?.update?.(dt, this._elapsed);
    this.dramaticFinishRig?.update?.(dt, this._elapsed, camera);
    this._trenchCooldown[0] = Math.max(0, this._trenchCooldown[0] - dt);
    this._trenchCooldown[1] = Math.max(0, this._trenchCooldown[1] - dt);
    this._trenchCooldown[2] = Math.max(0, this._trenchCooldown[2] - dt);

    // 1. Update 4-Layer Volumetric Plasma Ki Auras, Volumetric Lightning Ribbons, Twin Pursuit Slipstreams & Bone-Anchored Limb Trails (2 or 3 Co-Op Raid fighters!)
    const activeFighterCount = Math.min(this.fighterFx.length, sim?.fighters?.length || 0);
    for (let i = activeFighterCount; i < this.fighterFx.length; i++) {
      const unusedFx = this.fighterFx[i];
      unusedFx.animeAura.setActive(false);
      unusedFx.lightning.group.visible = false;
      unusedFx.chargeOrb.visible = false;
      unusedFx.pebblesGrp.visible = false;
      unusedFx.auraLight.intensity = 0;
      unusedFx.trail.mesh.visible = false;
      unusedFx.meleeTrail.mesh.visible = false;
      unusedFx.pursuitTrailL.mesh.visible = false;
      unusedFx.pursuitTrailR.mesh.visible = false;
    }

    for (let i = 0; i < activeFighterCount; i++) {
      const f = sim.fighters[i];
      if (!f) continue;
      const fx = this.fighterFx[i];
      const def = getFighterDef(f.fighterId);
      const fv = fighterViews?.[i];

      const isKo = f.state === 'ko' || f.hp <= 0;
      const isSparking = Boolean(f.sparkingActive || f.sparkingMode);
      const transformTier = Number.isFinite(f.transformTier)
        ? f.transformTier
        : (f.isAwakened ? (f.fighterId === 'gohan' || f.fighterId === 'cell' ? 2 : 1) : 0);
      const hasShenronSurge = Boolean(sim?.dragonBalls?.surgeTicks && (sim.dragonBalls.surgeTicks[i] || 0) > 0);
      const auraActive =
        !isKo &&
        (f.state === 'ki_charge' ||
          f.state === 'transform' ||
          f.state === 'dragon_dash' ||
          f.state === 'dragon_pursuit' ||
          f.state === 'z_burst_flank' ||
          f.state === 'melee_clash' ||
          f.state === 'revenge_counter' ||
          f.state === 'beam_charge' ||
          f.state === 'beam_clash' ||
          f.isAwakened ||
          transformTier >= 1 ||
          isSparking ||
          hasShenronSurge);

      const intense =
        f.state === 'ki_charge' ||
        f.state === 'transform' ||
        f.state === 'beam_clash' ||
        f.state === 'melee_clash' ||
        f.state === 'revenge_counter' ||
        isSparking ||
        transformTier >= 2 ||
        hasShenronSurge;
      const isCell = f.fighterId === 'cell';
      const outerHex = hasShenronSurge
        ? '#34d399'
        : isCell
          ? (transformTier >= 2 || f.isAwakened ? '#4ade80' : '#22c55e')
          : f.isAwakened || transformTier >= 1
            ? (def.awakenedAuraHex || '#fbbf24')
            : isSparking
              ? '#ff9e00'
              : (def.auraHex || '#38bdf8');
      const innerHex = hasShenronSurge
        ? '#fef08a'
        : isCell
          ? '#fef08a'
          : f.isAwakened || transformTier >= 1
            ? '#fef08a'
            : (f.fighterId === 'frieza' ? '#fce7f3' : '#e0f2fe');
      const bioLightningHex =
        isCell
          ? '#bef264'
          : f.fighterId === 'gohan' && (f.isAwakened || transformTier >= 2)
            ? '#38bdf8'
            : transformTier >= 2
              ? '#7dd3fc'
              : isSparking
                ? '#fde047'
                : (f.fighterId === 'vegeta' ? '#38bdf8' : '#7dd3fc');

      fx.animeAura.setActive(auraActive);
      if (auraActive) {
        fx.animeAura.group.position.set(f.pos.x, f.pos.y, f.pos.z);
        fx.animeAura.setColors(innerHex, outerHex, bioLightningHex);
        const sc = isSparking ? 1.16 : intense ? 1.10 : (f.isAwakened || transformTier >= 1) ? 1.02 : 0.90;
        fx.animeAura.group.scale.set(sc, sc * (1.0 + Math.sin(this._elapsed * 19) * 0.035), sc);
        this._auraUpdateOpts.transformTier = transformTier;
        this._auraUpdateOpts.sparking = isSparking;
        this._auraUpdateOpts.groundY = sampleFloorOrWaterY(sim.zoneId || 'wasteland', f.pos.x, f.pos.z);
        this._auraUpdateOpts.lightningHex = bioLightningHex;
        fx.animeAura.update(dt, this._elapsed, intense, camera, f.pos, this._auraUpdateOpts);

        // Place dynamic aura PointLight behind torso so 1/r^2 attenuation NEVER explodes inside faces
        const auraPulse = 0.88 + 0.22 * Math.sin(this._elapsed * 18.0 + i * 1.7);
        const lx = camera ? (f.pos.x - (camera.position.x - f.pos.x) * 0.18) : f.pos.x;
        const lz = camera ? (f.pos.z - (camera.position.z - f.pos.z) * 0.18) : (f.pos.z - 0.9);
        fx.auraLight.position.set(lx, f.pos.y + 0.72, lz);
        fx.auraLight.color.set(hasShenronSurge ? '#34d399' : outerHex);
        fx.auraLight.distance = (isSparking || hasShenronSurge) ? 17 : (f.isAwakened || transformTier >= 1) ? 14.5 : 12;
        const baseLightInt = hasShenronSurge ? 1.15 : isSparking ? 1.05 : intense ? 0.78 : (f.isAwakened || transformTier >= 1) ? 0.62 : 0.30;
        fx.auraLight.intensity = baseLightInt * auraPulse;

        if ((intense || f.isAwakened || transformTier >= 1) && Math.random() < (intense ? 0.60 : 0.28)) {
          this.pool.spawnBurst(
            { x: f.pos.x + (Math.random() - 0.5) * 1.5, y: f.pos.y + 0.25, z: f.pos.z + (Math.random() - 0.5) * 1.5 },
            { hex: outerHex, count: 2, speed: 7.5, lifeSec: 0.38, gravity: 16.0 }
          );
        }
      } else {
        fx.auraLight.intensity = 0;
      }

      // Supplementary Volumetric Jagged Anime Lightning Ribbons (SSJ2 / Super Perfect Cell / Ki Charge / Sparking!)
      const lightningOn = !isKo && (transformTier >= 1 || f.isAwakened || f.state === 'ki_charge' || f.state === 'transform' || f.state === 'melee_clash' || isSparking);
      fx.lightning.update(dt, f.pos, bioLightningHex, lightningOn, camera);
      if (!isKo && (transformTier >= 2 || (f.fighterId === 'gohan' && f.isAwakened) || (isCell && f.isAwakened)) && Math.random() < 0.24) {
        this.velocitySparks.spawn(
          { x: f.pos.x + (Math.random() - 0.5) * 1.1, y: f.pos.y + 0.5 + Math.random() * 1.2, z: f.pos.z + (Math.random() - 0.5) * 1.1 },
          { hex: bioLightningHex, count: 3, speed: 12.0, lifeSec: 0.20, gravity: 2.0 }
        );
      }

      // Canonical Fighter-Specific Bone-Anchored Ki Charge Sphere during beam_charge / special_cast!
      const showChargeOrb = !isKo && !this.rosterFxGroup.visible && (f.state === 'beam_charge' || f.state === 'special_cast');
      fx.chargeOrb.visible = showChargeOrb;
      if (showChargeOrb) {
        const fr = fv?.getBoneWorldPos('Fingers.R', this._tmpBoneA) || fv?.getBoneWorldPos('Hand.R', this._tmpBoneA);
        const hl = fv?.getBoneWorldPos('Hand.L', this._tmpBoneB);
        const hr = fv?.getBoneWorldPos('Hand.R', this._tmpBoneC);
        if (f.fighterId === 'piccolo' && f.state === 'beam_charge' && fr) {
          fx.chargeOrb.position.copy(fr);
        } else if (f.fighterId === 'frieza' && f.state === 'special_cast' && fr) {
          fx.chargeOrb.position.set(fr.x, fr.y + 0.55, fr.z);
        } else if ((f.fighterId === 'frieza' || (f.fighterId === 'vegeta' && f.state === 'special_cast')) && fr) {
          fx.chargeOrb.position.copy(fr);
        } else if (hl && hr) {
          fx.chargeOrb.position.set((hl.x + hr.x) * 0.5, (hl.y + hr.y) * 0.5, (hl.z + hr.z) * 0.5);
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

      // 64-Segment Dragon Dash / Pursuit / Z-Burst Flank Flight Ribbon Contrail
      const isPursuit = f.state === 'dragon_pursuit';
      const dashRibbonOn = f.state === 'dragon_dash' || isPursuit || f.state === 'z_burst_flank' || f.state === 'z_step' || f.hitstunTicks > 6;
      if (dashRibbonOn) {
        fx.trail.mesh.visible = true;
        fx.trail.mesh.material.color.set(f.isAwakened ? '#fbbf24' : def.beamHex);
        this._limbBase.x = f.pos.x;
        this._limbBase.y = f.pos.y + 0.6;
        this._limbBase.z = f.pos.z;
        this._limbTip.x = f.pos.x;
        this._limbTip.y = f.pos.y + 1.6;
        this._limbTip.z = f.pos.z;
        fx.trail.pushSample(this._limbBase, this._limbTip, true);
      } else {
        fx.trail.pushSample(f.pos, f.pos, false);
      }

      // Twin High-Speed Slipstream Trails anchored to left/right hands during Dragon Homing Pursuit!
      if (isPursuit && !isKo) {
        fx.pursuitTrailL.mesh.material.color.set(f.isAwakened ? '#fde047' : outerHex);
        fx.pursuitTrailR.mesh.material.color.set(f.isAwakened ? '#fde047' : outerHex);
        const rightX = Math.cos(f.yaw);
        const rightZ = -Math.sin(f.yaw);
        const hl = fv?.getBoneWorldPos('Hand.L', this._tmpBoneA);
        const hr = fv?.getBoneWorldPos('Hand.R', this._tmpBoneB);
        const lx = hl ? hl.x : f.pos.x - rightX * 0.56;
        const ly = hl ? hl.y : f.pos.y + 1.18;
        const lz = hl ? hl.z : f.pos.z - rightZ * 0.56;
        const rx = hr ? hr.x : f.pos.x + rightX * 0.56;
        const ry = hr ? hr.y : f.pos.y + 1.18;
        const rz = hr ? hr.z : f.pos.z + rightZ * 0.56;
        this._pursuitBaseL.x = lx;
        this._pursuitBaseL.y = ly - 0.14;
        this._pursuitBaseL.z = lz;
        this._pursuitTipL.x = lx;
        this._pursuitTipL.y = ly + 0.14;
        this._pursuitTipL.z = lz;
        this._pursuitBaseR.x = rx;
        this._pursuitBaseR.y = ry - 0.14;
        this._pursuitBaseR.z = rz;
        this._pursuitTipR.x = rx;
        this._pursuitTipR.y = ry + 0.14;
        this._pursuitTipR.z = rz;
        fx.pursuitTrailL.pushSample(this._pursuitBaseL, this._pursuitTipL, true);
        fx.pursuitTrailR.pushSample(this._pursuitBaseR, this._pursuitTipR, true);
      } else {
        fx.pursuitTrailL.pushSample(f.pos, f.pos, false);
        fx.pursuitTrailR.pushSample(f.pos, f.pos, false);
      }

      // True Bone-Anchored 64-Segment Melee / Tail / Deflect Limb Trail (ZERO fake root-offset circles!)
      const clip = f.animClip || '';
      const activeMeleeState =
        !isKo &&
        (fx.slashTimer > 0 ||
          f.state === 'attack_rush' ||
          f.state === 'attack_heavy' ||
          f.state === 'z_vanish_strike' ||
          f.state === 'grab_attempt' ||
          f.state === 'ki_reflect' ||
          f.state === 'throw_execute');
      if (fx.slashTimer > 0) fx.slashTimer = Math.max(0, fx.slashTimer - dt);

      if (activeMeleeState) {
        let boneName = 'Hand.R';
        let fallbackBone = 'Hand.R';
        const isFriezaTailClip =
          f.fighterId === 'frieza' &&
          (clip === 'Rush_5_SpinKick' || clip === 'Attack_Heavy' || clip === 'Heavy_Up_Kick' || clip === 'Throw_Execute');
        if (isFriezaTailClip) {
          boneName = 'TailTip';
          fallbackBone = 'Foot.R';
        } else if (clip === 'Rush_2_Cross' || clip === 'Ki_Deflect_Swat') {
          boneName = 'Hand.L';
          fallbackBone = 'Hand.R';
        } else if (
          clip === 'Rush_3_Kick' ||
          clip === 'Rush_5_SpinKick' ||
          clip === 'Heavy_Up_Kick' ||
          clip === 'ZVanish_Strike' ||
          clip === 'Rush_4_KneeBarrage'
        ) {
          boneName = 'Foot.R';
          fallbackBone = 'Hand.R';
        } else if (
          clip === 'Attack_Jab' ||
          clip === 'Attack_Heavy' ||
          clip === 'Heavy_Down_Spike' ||
          clip === 'Grab_Attempt' ||
          clip === 'Throw_Execute'
        ) {
          boneName = 'Hand.R';
          fallbackBone = 'Hand.L';
        }

        // Flush previous ribbon if switching strike limbs so trail never teleports across the body
        if (fx.lastLimbBone !== boneName) {
          fx.meleeTrail.pushSample(f.pos, f.pos, false);
          fx.lastLimbBone = boneName;
        }

        const bonePos = fv?.getBoneWorldPos(boneName, this._tmpBoneA) || fv?.getBoneWorldPos(fallbackBone, this._tmpBoneA);
        const swordTip = f.fighterId === 'trunks' && boneName === 'Hand.R' ? fv?.getSwordTipWorldPos(this._tmpBoneC) : null;
        const anchorX = f.pos.x;
        const anchorY = f.pos.y + 1.08;
        const anchorZ = f.pos.z;
        if (swordTip && bonePos) {
          // True 3D Brave Sword blade edge ribbon from hilt (Hand.R) to Sword_Tip!
          this._limbBase.x = bonePos.x;
          this._limbBase.y = bonePos.y;
          this._limbBase.z = bonePos.z;
          this._limbTip.x = swordTip.x;
          this._limbTip.y = swordTip.y;
          this._limbTip.z = swordTip.z;
        } else if (bonePos) {
          let dx = bonePos.x - anchorX;
          let dy = bonePos.y - anchorY;
          let dz = bonePos.z - anchorZ;
          const dLen = Math.hypot(dx, dy, dz) || 1.0;
          dx /= dLen;
          dy /= dLen;
          dz /= dLen;
          const bladeLen = isFriezaTailClip ? 0.56 : (f.state === 'attack_heavy' || clip === 'Heavy_Down_Spike') ? 0.52 : 0.36;
          this._limbBase.x = bonePos.x - dx * 0.14;
          this._limbBase.y = bonePos.y - dy * 0.14;
          this._limbBase.z = bonePos.z - dz * 0.14;
          this._limbTip.x = bonePos.x + dx * bladeLen;
          this._limbTip.y = bonePos.y + dy * bladeLen;
          this._limbTip.z = bonePos.z + dz * bladeLen;
        } else {
          this._limbBase.x = anchorX + f.facingDir.x * 0.45;
          this._limbBase.y = anchorY;
          this._limbBase.z = anchorZ + f.facingDir.z * 0.45;
          this._limbTip.x = anchorX + f.facingDir.x * 1.15;
          this._limbTip.y = anchorY + 0.18;
          this._limbTip.z = anchorZ + f.facingDir.z * 1.15;
        }
        fx.meleeTrail.mesh.material.color.set(f.isAwakened ? '#fde047' : def.accentHex || '#ff9e00');
        fx.meleeTrail.pushSample(this._limbBase, this._limbTip, true);
      } else {
        fx.lastLimbBone = '';
        fx.meleeTrail.pushSample(f.pos, f.pos, false);
      }
    }

    // 2. Sync Signature Special GPU Shaders (Spirit Sphere, Big Bang, Hellzone + Comet Tail, Black-Core Death Ball, Death Beam, Ki Orb!)
    const consumedBySigPool = this.signatureSpecials.sync(sim.kiProjectiles, dt, this._elapsed, camera);
    // Overflow regular projectiles (> 16 simultaneous ki_orb/death_beam) fall back to lightweight pool
    let overflowIdx = 0;
    const totalProjs = sim.kiProjectiles ? sim.kiProjectiles.length : 0;
    if (totalProjs > consumedBySigPool) {
      let skippedRegular = 0;
      let sigCount = 0;
      for (let i = 0; i < totalProjs; i++) {
        const k = sim.kiProjectiles[i].kind || 'ki_orb';
        if (k === 'spirit_sphere' || k === 'big_bang' || k === 'hellzone_orb' || k === 'death_ball') sigCount++;
      }
      const regularInSig = Math.max(0, 16 - sigCount);
      for (let i = 0; i < totalProjs && overflowIdx < this.kiOrbMeshes.length; i++) {
        const p = sim.kiProjectiles[i];
        const kind = p.kind || 'ki_orb';
        if (kind === 'spirit_sphere' || kind === 'big_bang' || kind === 'hellzone_orb' || kind === 'death_ball') continue;
        if (skippedRegular < regularInSig) {
          skippedRegular++;
          continue;
        }
        const m = this.kiOrbMeshes[overflowIdx++];
        m.group.visible = true;
        m.group.position.set(p.pos.x, p.pos.y, p.pos.z);
        m.haloMat.color.set(p.colorHex || '#38bdf8');
        const isDeathBeam = kind === 'death_beam';
        m.lance.visible = isDeathBeam;
        m.darkCore.visible = false;
        m.core.visible = !isDeathBeam;
        if (isDeathBeam) {
          m.group.lookAt(p.pos.x + p.vel.x, p.pos.y + p.vel.y, p.pos.z + p.vel.z);
          m.lanceMat.color.set(p.colorHex || '#f43f5e');
          m.group.scale.set(1.0, 1.0, 1.0);
        } else {
          m.group.rotation.set(0, 0, 0);
          m.group.scale.setScalar(0.95 * (0.94 + Math.sin(this._elapsed * 28 + i) * 0.14));
        }
        if (camera) m.halo.lookAt(camera.position);
        m.halo.rotation.z = this._elapsed * 10.0 + i;
      }
    }
    for (let i = overflowIdx; i < this.kiOrbMeshes.length; i++) {
      this.kiOrbMeshes[i].group.visible = false;
    }

    // 3. Sync Character-Signature Super Beams + Low-Altitude Grazing Scorched Ember Trenches!
    for (const bv of this.beamViews) bv.group.visible = false;
    for (const b of sim.beamClash.beams) {
      const bv = this.beamViews[b.ownerSlot];
      if (!bv) continue;
      const owner = sim.fighters[b.ownerSlot];
      const fid = owner ? owner.fighterId : 'goku';
      const isPiccolo = fid === 'piccolo';
      const isFrieza = fid === 'frieza';
      const isCell = fid === 'cell';

      let origX = b.origin.x;
      let origY = b.origin.y;
      let origZ = b.origin.z;
      const fv = fighterViews?.[b.ownerSlot];
      if (fv && !sim.beamClash.clash.active) {
        const fr = fv.getBoneWorldPos('Fingers.R', this._tmpBoneA) || fv.getBoneWorldPos('Hand.R', this._tmpBoneA);
        const hl = fv.getBoneWorldPos('Hand.L', this._tmpBoneB);
        const hr = fv.getBoneWorldPos('Hand.R', this._tmpBoneC);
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

      const beamHex = isCell ? (b.beamHex || '#22c55e') : b.beamHex;
      const coreWidth = isFrieza ? b.radius * 0.36 : isPiccolo ? b.radius * 0.68 : isCell ? b.radius * 0.96 : b.radius * 0.76;
      const innerCoreW = isPiccolo ? b.radius * 0.52 : isCell ? b.radius * 0.64 : coreWidth * 0.60;
      const sheathWidth = isFrieza ? b.radius * 0.72 : isPiccolo ? b.radius * 0.78 : isCell ? b.radius * 1.62 : b.radius * 1.32;

      bv.core.scale.set(coreWidth * pulse, coreWidth * pulse, len);
      bv.coreMat.color.set(isCell ? '#dcfce7' : isPiccolo ? '#fef08a' : '#e0f2fe');
      bv.innerCore.scale.set(innerCoreW * pulse, innerCoreW * pulse, len);
      bv.sheath.scale.set(sheathWidth * pulse, sheathWidth * pulse, len);
      bv.sheathMat.uniforms.uTime.value = this._elapsed;
      bv.sheathMat.uniforms.uColor.value.set(beamHex);

      // Piccolo Special Beam Cannon: thick blinding plasma core inside TWIN counter-wound 3D helices!
      // Perfect Cell Solar Kamehameha: colossal emerald-gold wave wrapped in surging golden energy helices!
      const showTwinHelix = isPiccolo || isCell;
      bv.helixMesh.visible = showTwinHelix;
      bv.helixMeshB.visible = showTwinHelix;
      if (isPiccolo) {
        bv.helixMesh.scale.set(b.radius * 1.18, b.radius * 1.18, len);
        bv.helixMesh.rotation.z = this._elapsed * 20.0;
        bv.helixMat.color.set('#d946ef');
        bv.helixMeshB.scale.set(b.radius * 1.14, b.radius * 1.14, len);
        bv.helixMeshB.rotation.z = this._elapsed * 20.0 + Math.PI;
        bv.helixMatB.color.set('#fde047');
      } else if (isCell) {
        bv.helixMesh.scale.set(b.radius * 1.55, b.radius * 1.55, len);
        bv.helixMesh.rotation.z = this._elapsed * 14.0;
        bv.helixMat.color.set('#4ade80');
        bv.helixMeshB.scale.set(b.radius * 1.48, b.radius * 1.48, len);
        bv.helixMeshB.rotation.z = -this._elapsed * 12.0 + Math.PI;
        bv.helixMatB.color.set('#fde047');
      }

      bv.muzzle.scale.setScalar(b.radius * (isFrieza ? 0.52 : isCell ? 0.94 : isPiccolo ? 0.78 : 0.72) * pulse);
      bv.muzzleCone.visible = !isFrieza;
      bv.muzzleConeMat.color.set(beamHex);
      bv.muzzleCone.scale.set(b.radius * (isCell ? 1.25 : 0.98) * pulse, b.radius * (isCell ? 1.25 : 0.98) * pulse, Math.min(3.2, len * 0.45));
      bv.muzzleFlareMat.color.set(isPiccolo ? '#fde047' : beamHex);
      bv.muzzleFlare.rotation.z = this._elapsed * 8.5;
      bv.muzzleFlare.scale.setScalar(b.radius * (isCell ? 1.25 : isPiccolo ? 1.15 : 0.90) * pulse);

      for (const r of bv.beamRings) {
        const prog = (this._elapsed * 3.0 + r.phase) % 1.0;
        r.mesh.position.set(0, 0, prog * len);
        const rScale = b.radius * (isFrieza ? 0.65 : isCell ? 1.24 + Math.sin(prog * Math.PI) * 0.92 : 0.92 + Math.sin(prog * Math.PI) * 0.78);
        r.mesh.scale.set(rScale, rScale, 1.0);
        r.mat.color.set(isCell ? '#fde047' : beamHex);
        r.mat.opacity = Math.sin(prog * Math.PI) * 0.84;
      }

      // Low-altitude grazing Super Beam scorched earth trenches (`beamPos.y <= floorY + 3.2`)!
      const slotIdx = b.ownerSlot === 2 ? 2 : b.ownerSlot === 1 ? 1 : 0;
      if (this._trenchCooldown[slotIdx] <= 0 && len > 2.5) {
        const steps = 4;
        for (let s = 1; s <= steps; s++) {
          const distT = (s / steps) * Math.min(len, 42.0);
          const bx = b.origin.x + b.dir.x * distT;
          const by = b.origin.y + b.dir.y * distT;
          const bz = b.origin.z + b.dir.z * distT;
          const floorY = sampleFloorOrWaterY(sim.zoneId || 'wasteland', bx, bz);
          if (by <= floorY + 3.2) {
            this._beamSamplePos.x = bx;
            this._beamSamplePos.y = floorY;
            this._beamSamplePos.z = bz;
            this._beamSampleDir.x = b.dir.x;
            this._beamSampleDir.y = 0;
            this._beamSampleDir.z = b.dir.z;
            this.scorchedTrenchPool.spawn(this._beamSamplePos, {
              dir: this._beamSampleDir,
              hex: b.beamHex || '#ff7b00',
              width: Math.max(1.5, b.radius * 1.4),
              length: 3.8,
              lifeSec: 4.5,
            });
            this.dustPool.spawn(this._beamSamplePos, { count: 2, colorHex: '#c98e62', spread: 1.6, scale: 2.2, speed: 5.5, life: 0.65 });
            this._trenchCooldown[slotIdx] = 0.085;
            break;
          }
        }
      }
    }

    // 4. Central Clash Sphere, Halo & Velocity Sparks for BOTH Beam Clash AND Dragon Rush Melee Clash!
    const beamClash = sim.beamClash.clash;
    const meleeClash = sim.meleeClash?.clash;
    const isBeamClash = Boolean(beamClash?.active);
    const isMeleeClash = !isBeamClash && Boolean(meleeClash?.active);

    this.clashSphere.visible = isBeamClash || isMeleeClash;
    this.clashHalo.visible = isBeamClash || isMeleeClash;
    if (isBeamClash) {
      const p = beamClash.point3D;
      const rad = 1.05 + Math.sin(this._elapsed * 28) * 0.16;
      this.clashCoreMat.uniforms.uTime.value = this._elapsed;
      this.clashSphere.position.set(p.x, p.y, p.z);
      this.clashSphere.scale.setScalar(rad);
      this.clashHalo.position.set(p.x, p.y, p.z);
      if (camera) this.clashHalo.lookAt(camera.position);
      this.clashHalo.rotation.z = this._elapsed * 5.2;
      this.clashHalo.scale.setScalar(0.88 + Math.sin(this._elapsed * 22) * 0.12);
    } else if (isMeleeClash) {
      const p = meleeClash.point3D;
      const rad = 0.66 + Math.sin(this._elapsed * 42) * 0.14;
      this.clashCoreMat.uniforms.uTime.value = this._elapsed * 1.6;
      this.clashSphere.position.set(p.x, p.y, p.z);
      this.clashSphere.scale.setScalar(rad);
      this.clashHalo.position.set(p.x, p.y, p.z);
      if (camera) this.clashHalo.lookAt(camera.position);
      this.clashHalo.rotation.z = this._elapsed * 11.5;
      this.clashHalo.scale.setScalar(0.62 + Math.sin(this._elapsed * 34) * 0.12);

      // Continuous high-speed Dragon Rush Clash sparks & micro shockwave ripples!
      this._meleeClashSparkTimer -= dt;
      if (this._meleeClashSparkTimer <= 0) {
        this._meleeClashSparkTimer = 0.055;
        this.velocitySparks.spawn(p, {
          hex: Math.random() < 0.5 ? '#fef08a' : '#38bdf8',
          count: 10,
          speed: 24.0,
          lifeSec: 0.20,
          gravity: -4.0,
        });
      }
    }
  }
}
