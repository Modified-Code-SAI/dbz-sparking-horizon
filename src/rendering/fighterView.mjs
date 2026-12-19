/**
 * AAA Cel-Shaded 3D DBZ Fighter View Controller (v17.0 Sparking! ZERO Modern Anime-Hybrid).
 *
 * Upgrades:
 *  - Crisp 2-Tone Sunlit Anime-Hybrid Cel Shader (`onBeforeCompile`) — ZERO screen-space
 *    `gl_FragCoord` moiré hatch or `fwidth` speckle grain!
 *  - Warm peach/terracotta skin shadow tinting (never muddy gray), protected bright face floor
 *    for razor-sharp anime eyes/expression, smooth offline `COLOR_0` crevice AO (`0.84..1.0`
 *    strictly on cloth folds, `1.0` on face/skin), and Kajiya-Kay anisotropic hair highlight sheen.
 *  - Distance-clamped GPU-skinned Inverted-Hull Dark Ink Outlines (`0x140c16`) sharing exact
 *    Skeleton & bindMatrix at zero CPU overhead.
 *  - Multi-Tier Transformation Uniform (`uTransformTier`: `0.0` Base, `1.0` SSJ / Full Power,
 *    `2.0` SSJ2 / Golden / Super Perfect blazing highlights + electric rim shimmer).
 *  - Full Perfect Cell (`uIsCell`) bio-carapace specular, Super Perfect emerald-gold bio-glow,
 *    crimson-gold alt carapace, dorsal `Wing_L`/`Wing_R` articulation & 3-slot Co-Op Raid pool!
 */

import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import {
  createGroundedContactShadow,
  triggerTintedHitFlash,
} from './aaa_render_kernel.mjs';
import { AAAAnimationController, CriticallyDampedSpring } from '../core/aaa_gameplay_physics_audio.mjs';
import { CapeClothSim, createAnimeClothCelMaterial } from './capeClothSim.mjs';
import { getFighterDef } from '../sim/fightersData.mjs';
import { sampleFloorOrWaterY } from '../sim/math3d.mjs';

// Shared module-level lazy GLB cache so unused fighters never block initial boot,
// and mirror matches / 3v3 tag switches never re-download or re-decode Draco GLBs!
const _sharedFighterGltfCache = new Map();
const _sharedFighterGltfPromises = new Map();

export async function ensureFighterModel(fighterId, gltfLoader) {
  const def = getFighterDef(fighterId);
  const key = fighterId === 'cell' ? 'cell' : (def.id || fighterId);
  if (_sharedFighterGltfCache.has(key)) {
    return _sharedFighterGltfCache.get(key);
  }
  if (_sharedFighterGltfPromises.has(key)) {
    return _sharedFighterGltfPromises.get(key);
  }
  if (!gltfLoader || typeof gltfLoader.loadAsync !== 'function') {
    throw new Error(`ensureFighterModel(${key}): valid GLTFLoader required`);
  }
  const modelUrl = key === 'cell' && def.id !== 'cell'
    ? './assets/models/fighter_cell.glb'
    : (def.modelPath || `./assets/models/fighter_${key}.glb`);
  const promise = gltfLoader
    .loadAsync(modelUrl)
    .then((gltf) => {
      _sharedFighterGltfCache.set(key, gltf);
      return gltf;
    })
    .catch(async (err) => {
      _sharedFighterGltfPromises.delete(key);
      // Resilient fallback during parallel asset generation if a new fighter GLB isn't on disk yet
      if (key === 'cell') {
        try {
          return await gltfLoader.loadAsync('./assets/models/fighter_piccolo.glb');
        } catch (_) {}
      }
      throw err;
    });
  _sharedFighterGltfPromises.set(key, promise);
  return promise;
}

export function getLoadedFighterIds() {
  return Array.from(_sharedFighterGltfCache.keys());
}

function createAnimeInkOutlineMaterial(thickness = 0.0056, colorHex = 0x140c16) {
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    side: THREE.BackSide,
    polygonOffset: true,
    polygonOffsetFactor: 1.5,
    polygonOffsetUnits: 1.5,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uOutlineWidth = { value: thickness };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uOutlineWidth;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec4 mvOutlineRef = modelViewMatrix * vec4(transformed, 1.0);
         float camDist = max(1.8, -mvOutlineRef.z);
         float distScale = clamp(camDist * 0.165, 0.56, 1.68);
         transformed += normalize(normal) * (uOutlineWidth * distScale);`
      );
  };
  mat.customProgramCacheKey = () => `dbz-anime-ink-outline-v17-${thickness}-${colorHex}`;
  return mat;
}

function createSculptedWingPauldronGeometry(sideSign = 1, scale = 1.0) {
  // Closed sculpted beveled Demon-Clan weighted shoulder pauldron (top + underside + stitched rim, zero spheres!)
  const cols = 10, rows = 8;
  const layerVerts = cols * rows;
  const positions = new Float32Array(layerVerts * 2 * 3);
  const clothData = new Float32Array(layerVerts * 2 * 3);
  const indices = [];

  for (let layer = 0; layer < 2; layer++) {
    const isBottom = layer === 1;
    const baseV = layer * layerVerts;
    for (let r = 0; r < rows; r++) {
      const v = r / (rows - 1);
      const zSpan = (0.5 - v) * 0.24 * scale;
      for (let c = 0; c < cols; c++) {
        const u = c / (cols - 1);
        const arch = Math.sin(v * Math.PI);
        const flareUp = Math.pow(u, 1.35) * 0.085 * scale;
        const crown = arch * (0.048 * (1.0 - 0.35 * u) + 0.018 * u) * scale;
        const ridge = Math.sin(u * Math.PI * 2.5) * 0.008 * scale * arch;
        const thick = isBottom ? -(0.012 + 0.018 * arch) * scale : 0.0;
        const x = sideSign * (0.095 + u * 0.275) * scale;
        const y = (0.012 + flareUp + crown + ridge - (1.0 - arch) * 0.036 * scale) + thick;
        const z = zSpan * (0.82 + 0.36 * u) - 0.025 * scale - u * 0.032 * scale;
        const idx = (baseV + r * cols + c) * 3;
        positions[idx] = x; positions[idx + 1] = y; positions[idx + 2] = z;
        clothData[idx] = u; clothData[idx + 1] = v;
        clothData[idx + 2] = isBottom ? 0.78 : (0.85 + 0.15 * arch);
      }
    }
  }

  const pushQuad = (a, b, c, d, flip) => {
    if (!flip) indices.push(a, b, c, a, c, d);
    else indices.push(a, c, b, a, d, c);
  };
  const flipTop = sideSign > 0;
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const t00 = r * cols + c, t10 = t00 + 1, t01 = t00 + cols, t11 = t01 + 1;
      pushQuad(t00, t01, t11, t10, flipTop);
      const b00 = layerVerts + t00, b10 = layerVerts + t10, b01 = layerVerts + t01, b11 = layerVerts + t11;
      pushQuad(b00, b01, b11, b10, !flipTop);
    }
  }
  // Stitch front, back, inner, and outer beveled rim walls so BackSide ink outline wraps 360 deg cleanly
  for (let c = 0; c < cols - 1; c++) {
    const f0 = c, f1 = c + 1;
    pushQuad(f0, f1, layerVerts + f1, layerVerts + f0, flipTop);
    const k0 = (rows - 1) * cols + c, k1 = k0 + 1;
    pushQuad(k0, layerVerts + k0, layerVerts + k1, k1, flipTop);
  }
  for (let r = 0; r < rows - 1; r++) {
    const in0 = r * cols, in1 = in0 + cols;
    pushQuad(in0, layerVerts + in0, layerVerts + in1, in1, flipTop);
    const out0 = r * cols + (cols - 1), out1 = out0 + cols;
    pushQuad(out0, out1, layerVerts + out1, layerVerts + out0, flipTop);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aClothData', new THREE.BufferAttribute(clothData, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createDemonClanMantle({ isGohan = false, rimHex = '#fbbf24', awakenedRimHex = '#fde047', outlineMat } = {}) {
  const scale = isGohan ? 0.78 : 1.0;
  const group = new THREE.Group();
  group.name = isGohan ? 'Gohan_DemonClanMantle' : 'Piccolo_DemonClanMantle';
  const mat = createAnimeClothCelMaterial(THREE, {
    baseHex: 0xf5f2eb,
    shadowTint: [0.76, 0.80, 0.90],
    liningTint: [0.72, 0.76, 0.86],
    rimHex,
    awakenedRimHex,
    doubleSided: false,
    useClothDataAttr: true,
    cacheTag: isGohan ? 'gohan-mantle' : 'piccolo-mantle',
  });
  const collarMat = createAnimeClothCelMaterial(THREE, {
    baseHex: 0xf4f1ea,
    shadowTint: [0.76, 0.80, 0.90],
    liningTint: [0.74, 0.78, 0.88],
    rimHex,
    awakenedRimHex,
    doubleSided: false,
    useClothDataAttr: false,
    cacheTag: isGohan ? 'gohan-collar' : 'piccolo-collar',
  });
  const geos = [];

  // Sculpted draped Demon-Clan cowl collar around upper chest / neck (lowered & sloped down for Gohan so chin/mouth stay 100% clear!)
  const collarGeo = new THREE.TorusGeometry((isGohan ? 0.155 : 0.145) * scale, (isGohan ? 0.030 : 0.044) * scale, 10, 22);
  collarGeo.scale(1.12, 0.88, 0.94);
  geos.push(collarGeo);
  const collar = new THREE.Mesh(collarGeo, collarMat);
  collar.position.set(0, isGohan ? 0.052 : 0.175, (isGohan ? -0.028 : -0.015) * scale);
  collar.rotation.set(Math.PI * 0.5 + (isGohan ? -0.16 : 0.24), 0, 0);
  collar.castShadow = true;
  collar.receiveShadow = true;
  group.add(collar);

  const collarOut = new THREE.Mesh(collarGeo, outlineMat);
  collarOut.position.copy(collar.position);
  collarOut.rotation.copy(collar.rotation);
  collarOut.userData.isOutline = true;
  collarOut.userData.isVFX = true;
  group.add(collarOut);

  // Left & Right sculpted winged Demon-Clan pauldrons
  const yMount = isGohan ? 0.070 : 0.168;
  for (const sgn of [-1, 1]) {
    const pGeo = createSculptedWingPauldronGeometry(sgn, scale);
    geos.push(pGeo);
    const pad = new THREE.Mesh(pGeo, mat);
    pad.position.set(0, yMount, 0);
    pad.castShadow = true;
    pad.receiveShadow = true;
    group.add(pad);

    const padOut = new THREE.Mesh(pGeo, outlineMat);
    padOut.position.copy(pad.position);
    padOut.userData.isOutline = true;
    padOut.userData.isVFX = true;
    group.add(padOut);
  }

  return {
    group,
    materials: [mat, collarMat],
    geometries: geos,
    setShaderState({ transformTier = 0, sparking = false } = {}) {
      const t = Math.max(0, Math.min(2, Number(transformTier) || 0));
      const sp = sparking ? 1.0 : 0.0;
      for (const m of [mat, collarMat]) {
        const u = m.userData?.clothUniforms;
        if (u) { u.uTransformTier.value = t; u.uSparking.value = sp; }
      }
    },
    dispose() {
      if (group.parent) group.parent.remove(group);
      for (const g of geos) g.dispose();
      mat.dispose();
      collarMat.dispose();
    },
  };
}

function applyAnimeCelAndSuperSaiyanShader(modelRoot, {
  fighterId = 'goku',
  rimHex = '#fbbf24',
  awakenedRimHex = '#fde047',
  modelHeight = 1.76,
} = {}) {
  const isSaiyan = fighterId === 'goku' || fighterId === 'vegeta' || fighterId === 'trunks' || fighterId === 'gohan';
  const isFrieza = fighterId === 'frieza';
  const isTrunks = fighterId === 'trunks';
  const isGohan = fighterId === 'gohan';
  const isPiccolo = fighterId === 'piccolo';
  const isCell = fighterId === 'cell';
  const uniformsList = [];

  modelRoot.traverse((obj) => {
    if (!obj.isMesh || !obj.material || obj.userData.isOutline || obj.userData.isVFX) return;
    const hasVertexColor = Boolean(obj.geometry?.attributes?.color);
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    mats.forEach((mat) => {
      if (!mat.isMeshStandardMaterial && !mat.isMeshPhysicalMaterial) return;
      // Keep vertexColors off in Three's default multiply path so we apply baked COLOR_0 AO smoothly inside our cel pass!
      mat.vertexColors = false;
      mat.roughness = isCell ? 0.44 : isFrieza ? 0.54 : Math.max(0.86, mat.roughness ?? 0.88);
      mat.metalness = isCell ? 0.18 : isFrieza ? 0.14 : 0.01;

      const uAwakened = { value: 0.0 };
      const uTransformTier = { value: 0.0 };
      const uSparking = { value: 0.0 };
      const uAltCostume = { value: 0.0 };
      const uBossTelegraph = { value: 0.0 };
      const uTelegraphPulse = { value: 0.0 };
      const uTime = { value: 0.0 };
      const uRimColor = { value: new THREE.Color(rimHex) };
      const uAwakenedRim = { value: new THREE.Color(awakenedRimHex) };
      const hairMinRatio =
        fighterId === 'vegeta' ? 0.808 :
        fighterId === 'piccolo' ? 0.935 :
        fighterId === 'frieza' ? 0.900 :
        fighterId === 'cell' ? 0.875 :
        fighterId === 'trunks' ? 0.835 :
        fighterId === 'gohan' ? 0.845 : 0.872;
      const uHairMinY = { value: modelHeight * hairMinRatio };
      const uIsSaiyan = { value: isSaiyan ? 1.0 : 0.0 };
      const uIsFrieza = { value: isFrieza ? 1.0 : 0.0 };
      const uIsTrunks = { value: isTrunks ? 1.0 : 0.0 };
      const uIsGohan = { value: isGohan ? 1.0 : 0.0 };
      const uIsPiccolo = { value: isPiccolo ? 1.0 : 0.0 };
      const uIsCell = { value: isCell ? 1.0 : 0.0 };
      const uHasBakedAo = { value: hasVertexColor ? 1.0 : 0.0 };
      uniformsList.push({
        uAwakened,
        uTransformTier,
        uSparking,
        uAltCostume,
        uBossTelegraph,
        uTelegraphPulse,
        uTime,
        uRimColor,
        uAwakenedRim,
      });

      if (mat.map) {
        mat.map.anisotropy = 8;
        mat.map.minFilter = THREE.LinearFilter;
        mat.map.needsUpdate = true;
      }
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uAwakened = uAwakened;
        shader.uniforms.uTransformTier = uTransformTier;
        shader.uniforms.uSparking = uSparking;
        shader.uniforms.uAltCostume = uAltCostume;
        shader.uniforms.uBossTelegraph = uBossTelegraph;
        shader.uniforms.uTelegraphPulse = uTelegraphPulse;
        shader.uniforms.uTime = uTime;
        shader.uniforms.uRimColor = uRimColor;
        shader.uniforms.uAwakenedRim = uAwakenedRim;
        shader.uniforms.uHairMinY = uHairMinY;
        shader.uniforms.uIsSaiyan = uIsSaiyan;
        shader.uniforms.uIsFrieza = uIsFrieza;
        shader.uniforms.uIsTrunks = uIsTrunks;
        shader.uniforms.uIsGohan = uIsGohan;
        shader.uniforms.uIsPiccolo = uIsPiccolo;
        shader.uniforms.uIsCell = uIsCell;
        shader.uniforms.uHasBakedAo = uHasBakedAo;

        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
             ${hasVertexColor ? 'attribute vec3 color;' : ''}
             varying float vLocalPosY;
             varying vec3 vObjNormal;
             varying float vBakedAo;`
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
             vLocalPosY = position.y;
             vObjNormal = normalize(objectNormal);
             vBakedAo = ${hasVertexColor ? 'clamp(dot(color.rgb, vec3(0.3333)), 0.35, 1.0)' : '1.0'};`
          );

        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
             varying float vLocalPosY;
             varying vec3 vObjNormal;
             varying float vBakedAo;
             uniform float uAwakened;
             uniform float uTransformTier;
             uniform float uSparking;
             uniform float uAltCostume;
             uniform float uBossTelegraph;
             uniform float uTelegraphPulse;
             uniform float uTime;
             uniform vec3 uRimColor;
             uniform vec3 uAwakenedRim;
             uniform float uHairMinY;
             uniform float uIsSaiyan;
             uniform float uIsFrieza;
             uniform float uIsTrunks;
             uniform float uIsGohan;
             uniform float uIsPiccolo;
             uniform float uIsCell;
             uniform float uHasBakedAo;`
          )
          // 1. Vibrant Sparking! ZERO Albedo + Multi-Tier Ascension + Alternate Costumes (incl. Perfect Cell!)
          .replace(
            '#include <map_fragment>',
            `#include <map_fragment>
             float vUnlitSkinMask = 0.0;
             float vWarmSkinOnly = 0.0;
             float vWhiteClothMask = 0.0;
             float vSsjHairMask = 0.0;
             float vHairZoneMask = 0.0;
             float vCellCarapaceMask = 0.0;
             {
               float luma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
               float maxA = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
               float minA = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
               float satA = (maxA - minA) / max(maxA, 0.001);
               float warmSkin = smoothstep(0.06, 0.16, diffuseColor.r)
                 * smoothstep(0.95, 1.08, diffuseColor.r / max(diffuseColor.g, 0.01))
                 * (1.0 - smoothstep(0.46, 0.64, satA))
                 * (1.0 - smoothstep(2.6, 3.6, diffuseColor.r / max(diffuseColor.b, 0.01)));
               float whiteSurface = smoothstep(0.42, 0.60, minA) * (1.0 - smoothstep(0.20, 0.36, satA));
               float cellFaceWhite = uIsCell > 0.5
                 ? whiteSurface * smoothstep(uHairMinY - 0.14, uHairMinY - 0.02, vLocalPosY)
                 : 0.0;
               float friezaShellWhite = uIsFrieza > 0.5 ? whiteSurface : 0.0;
               vWarmSkinOnly = clamp(warmSkin, 0.0, 1.0);
               // v18.0 FIX: Never classify white fabric/capes/turbans as unlit skinSafe!
               vUnlitSkinMask = clamp(max(warmSkin, cellFaceWhite), 0.0, 1.0);
               vWhiteClothMask = clamp(whiteSurface * (1.0 - vWarmSkinOnly) * (1.0 - uIsFrieza) * (1.0 - cellFaceWhite), 0.0, 1.0);

               // Perfect Cell Bio-Carapace mask (green bio-plates + glossy dark chest/shoulder chitin, excludes white face!)
               if (uIsCell > 0.5) {
                 float greenBio = smoothstep(0.06, 0.18, diffuseColor.g - max(diffuseColor.r * 0.85, diffuseColor.b * 0.95));
                 float darkChitin = smoothstep(0.22, 0.06, luma) * (1.0 - smoothstep(uHairMinY - 0.12, uHairMinY - 0.02, vLocalPosY));
                 vCellCarapaceMask = clamp(max(greenBio, darkChitin * 0.75) * (1.0 - cellFaceWhite), 0.0, 1.0);
               }

               // Alternate Costume zero-MB palette swap (preserves skin, eyes & face!)
               if (uAltCostume > 0.5 && vLocalPosY < uHairMinY - 0.03) {
                 float costumeMask = (1.0 - vUnlitSkinMask) * smoothstep(0.14, 0.32, satA);
                 if (uIsCell > 0.5) {
                   // Perfect Cell Alt: Crimson-Gold Bio-Carapace (Cell Max homage)
                   float greenPlates = smoothstep(0.04, 0.16, diffuseColor.g - diffuseColor.b);
                   vec3 crimsonGold = mix(vec3(0.68, 0.08, 0.14), vec3(0.96, 0.72, 0.16), smoothstep(0.32, 0.76, luma));
                   diffuseColor.rgb = mix(diffuseColor.rgb, crimsonGold * (0.55 + luma * 0.85), greenPlates * (1.0 - cellFaceWhite) * 0.92);
                 } else if (uIsFrieza > 0.5) {
                   // Golden Frieza Emperor Palette
                   vec3 goldBody = mix(vec3(0.84, 0.62, 0.12), vec3(1.0, 0.88, 0.36), smoothstep(0.35, 0.85, luma));
                   diffuseColor.rgb = mix(diffuseColor.rgb, goldBody, friezaShellWhite * 0.88);
                 } else if (uIsGohan > 0.5) {
                   // Gohan Alt: Classic Orange Turtle Gi Homage
                   vec3 orangeGi = vec3(0.95, 0.42, 0.07) * (0.65 + luma * 0.9);
                   diffuseColor.rgb = mix(diffuseColor.rgb, orangeGi, costumeMask * 0.86);
                 } else if (uIsTrunks > 0.5) {
                   // Trunks Alt: Dark Slate Capsule Battle Jacket
                   vec3 slateJacket = vec3(0.18, 0.24, 0.36) * (0.7 + luma * 0.8);
                   diffuseColor.rgb = mix(diffuseColor.rgb, slateJacket, costumeMask * 0.78);
                 } else {
                   // Goku End-of-Z Teal / Vegeta Training Royal Blue / Piccolo Unweighted Navy
                   vec3 shifted = vec3(diffuseColor.b * 0.85 + 0.05, diffuseColor.g * 0.96 + 0.04, diffuseColor.r * 0.92 + 0.14);
                   diffuseColor.rgb = mix(diffuseColor.rgb, shifted, costumeMask * 0.84);
                 }
               }

               // Crisp vibrant anime palette saturation without crushing dark outlines or skin
               diffuseColor.rgb = max(vec3(0.0), mix(vec3(luma), diffuseColor.rgb, 1.24));
               diffuseColor.rgb = pow(max(diffuseColor.rgb, vec3(0.0001)), vec3(1.01)) * 1.05;

               float headMask = smoothstep(uHairMinY - 0.035, uHairMinY + 0.045, vLocalPosY);
               float hairTintMask = uIsTrunks > 0.5
                 ? smoothstep(0.08, 0.20, satA) * (1.0 - warmSkin)
                 : smoothstep(0.17, 0.04, luma);
               vHairZoneMask = headMask * hairTintMask * (1.0 - uIsCell);

               float effTier = max(uTransformTier, uAwakened);
               float tier1Mix = clamp(effTier, 0.0, 1.0);
               float tier2Mix = clamp(effTier - 1.0, 0.0, 1.0);

               // MULTI-TIER SUPER SAIYAN / SSJ2 GOLDEN HAIR TRANSFORM (works on black hair & Trunks' lavender!)
               if (tier1Mix > 0.01 && uIsSaiyan > 0.5) {
                 float ssjMask = vHairZoneMask * tier1Mix;
                 vSsjHairMask = ssjMask;
                 vec3 ssj1Gold = mix(vec3(0.95, 0.68, 0.08), vec3(1.0, 0.93, 0.36), smoothstep(0.0, 0.16, luma));
                 vec3 ssj2Gold = mix(vec3(1.0, 0.80, 0.14), vec3(1.0, 0.98, 0.62), smoothstep(0.0, 0.18, luma));
                 vec3 targetGold = mix(ssj1Gold, ssj2Gold, tier2Mix);
                 diffuseColor.rgb = mix(diffuseColor.rgb, targetGold, ssjMask);
               }
               // FRIEZA TIER 1 (100% Full Power) -> TIER 2 (Golden Frieza Emperor!)
               if (tier1Mix > 0.01 && uIsFrieza > 0.5) {
                 float whiteBody = smoothstep(0.32, 0.68, luma);
                 vec3 fullPowerSheen = mix(diffuseColor.rgb * 1.12, vec3(1.0, 0.90, 0.96), 0.28);
                 vec3 goldenForm = mix(vec3(0.92, 0.68, 0.14), vec3(1.0, 0.92, 0.42), smoothstep(0.35, 0.85, luma));
                 vec3 friezaCol = mix(fullPowerSheen, goldenForm, max(tier2Mix, uAltCostume * 0.9));
                 diffuseColor.rgb = mix(diffuseColor.rgb, friezaCol, whiteBody * tier1Mix * 0.78);
               }
               // PERFECT CELL -> SUPER PERFECT CELL BIO-EMERALD / GOLD RADIANCE
               if (tier1Mix > 0.01 && uIsCell > 0.5) {
                 vec3 superBio = uAltCostume > 0.5
                   ? vec3(1.0, 0.72, 0.22)
                   : mix(vec3(0.42, 0.96, 0.36), vec3(0.98, 0.92, 0.34), tier2Mix * 0.65);
                 diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.78 + superBio * 0.34, vCellCarapaceMask * (0.22 + tier2Mix * 0.26));
               }
             }`
          )
          // 2. v17.0 Sparking! ZERO Crisp 2-Tone Sunlit Anime-Hybrid Cel Shader (ZERO moiré hatch, ZERO fwidth speckle!)
          .replace(
            '#include <dithering_fragment>',
            `{
               vec3 Nv = normalize(normal);
               vec3 Vv = normalize(vViewPosition);
               float ndv = clamp(dot(Nv, Vv), 0.0, 1.0);
               float rim = pow(1.0 - ndv, 2.55);

               float effTier = max(uTransformTier, uAwakened);
               float tier1 = clamp(effTier, 0.0, 1.0);
               float tier2 = clamp(effTier - 1.0, 0.0, 1.0);

               // Crisp 2-band sunlit anime cel threshold driven by hero key direction + scene diffuse luminance
               vec3 keyDirV = normalize(vec3(0.36, 0.74, 0.56));
               float faceZone = smoothstep(uHairMinY - 0.13, uHairMinY - 0.03, vLocalPosY);
               // v18.0 FIX: skinSafe protects warm skin & actual face ONLY — white fabric/capes get full cel shading, AO & rim!
               float skinSafe = clamp(max(vUnlitSkinMask, faceZone * (1.0 - vWhiteClothMask * 0.75)), 0.0, 1.0);
               float ndlKey = dot(Nv, keyDirV) * 0.5 + 0.5;
               float lumOut = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
               float celMetric = mix(ndlKey, clamp(lumOut * 1.45, 0.0, 1.0), 0.42);

               // Hard-stepped 2-tone anime diffuse band (narrow anti-aliased 0.06 transition edge — zero muddy clay!)
               float sunlitMask = smoothstep(0.42, 0.48, celMetric);
               float shadowFloor = mix(mix(0.73, 0.82, vWarmSkinOnly), 0.67, vWhiteClothMask);
               float celBand = mix(shadowFloor, 1.06, sunlitMask);
               // Subtle procedural fabric fold shadow gradient on white cloth/turbans so they never read flat chalky!
               celBand *= mix(1.0, 0.92 + 0.08 * smoothstep(-0.35, 0.55, vObjNormal.y), vWhiteClothMask);
               // Protected bright face floor so anime eyes, brows & jaw expression stay razor-sharp!
               celBand = mix(celBand, max(celBand, 0.93), faceZone * (1.0 - vWhiteClothMask * 0.75) * 0.90);

               // Warm anime peach/terracotta shadow tinting on skin/gi + crisp cool lavender shadow tint on white cloth!
               float inShadow = 1.0 - sunlitMask;
               vec3 skinShadowTint = vec3(1.07, 0.89, 0.80);
               vec3 clothShadowTint = vec3(1.04, 0.94, 0.89);
               vec3 whiteClothShadowTint = vec3(0.84, 0.88, 0.98);
               vec3 targetShadowTint = mix(mix(clothShadowTint, whiteClothShadowTint, vWhiteClothMask), skinShadowTint, vWarmSkinOnly);
               vec3 shadowWarm = mix(vec3(1.0), targetShadowTint, inShadow * 0.88);

               // Smooth subtle offline Cycles-baked COLOR_0 crevice AO (full 0.82..1.0 on cloth/white fabric folds, 1.0 on skin/face!)
               float smoothAo = mix(0.82, 1.0, smoothstep(0.22, 0.94, vBakedAo));
               float aoFactor = mix(mix(1.0, smoothAo, uHasBakedAo), 1.0, skinSafe * (1.0 - vWhiteClothMask));

               gl_FragColor.rgb *= celBand * shadowWarm * aoFactor;

               // Perfect Cell glossy chitin bio-carapace anime specular band
               if (uIsCell > 0.5 && vCellCarapaceMask > 0.05) {
                 vec3 Hcell = normalize(Vv + keyDirV);
                 float cellSpec = smoothstep(0.45, 0.72, pow(max(dot(Nv, Hcell), 0.0), 26.0));
                 vec3 bioSpecCol = uAltCostume > 0.5 ? vec3(1.0, 0.82, 0.46) : vec3(0.76, 1.0, 0.68);
                 gl_FragColor.rgb += bioSpecCol * cellSpec * vCellCarapaceMask * (0.24 + tier2 * 0.16);
               }

               // Kajiya-Kay anisotropic anime hair angel-ring specular sheen!
               if (vHairZoneMask > 0.08) {
                 vec3 Hhair = normalize(Vv + normalize(vec3(0.35, 0.82, 0.45)));
                 vec3 Thair = normalize(cross(Nv, vec3(1.0, 0.01, 0.0)));
                 float tdoth = dot(Thair, Hhair);
                 float sinTH = sqrt(max(0.0, 1.0 - tdoth * tdoth));
                 float kkSpec = smoothstep(0.56, 0.76, pow(sinTH, 11.0));
                 vec3 sheenCol = tier1 > 0.01
                   ? mix(vec3(1.0, 0.96, 0.62), vec3(1.0, 0.99, 0.84), tier2)
                   : (uIsTrunks > 0.5 ? vec3(0.82, 0.76, 0.96) : vec3(0.58, 0.68, 0.88));
                 gl_FragColor.rgb += sheenCol * kkSpec * vHairZoneMask * (0.28 + tier2 * 0.14);
               }

               // Crisp anime Fresnel rim highlight + Tier 2 / Sparking electric aura rim shimmer!
               float rimStepped = mix(rim, smoothstep(0.24, 0.66, rim), clamp(max(tier1, uSparking) * 0.75 + 0.25, 0.0, 1.0));
               vec3 tier2RimCol = uIsCell > 0.5
                 ? vec3(0.48, 1.0, 0.58)
                 : uIsPiccolo > 0.5
                   ? vec3(1.0, 0.72, 0.24)
                   : vec3(0.68, 0.94, 1.0);
               vec3 activeRimCol = mix(uRimColor, uAwakenedRim, max(tier1, uSparking * 0.85));
               activeRimCol = mix(activeRimCol, tier2RimCol, tier2 * 0.52);
               float electricPulse = 1.0 + (tier2 * 0.45 + uSparking * 0.35) * (0.5 + 0.5 * sin(vLocalPosY * 22.0 - uTime * 26.0));
               float skinRimScale = mix(1.0, 0.16, skinSafe * (1.0 - vWhiteClothMask));
               float rimBoost = (mix(0.22, 0.52, max(tier1, uSparking * 0.85)) + tier2 * 0.22 + uSparking * 0.14) * electricPulse * skinRimScale;
               gl_FragColor.rgb += activeRimCol * rimStepped * rimBoost;

               // Raid Boss Shape-Coded Telegraph Rim: Gold (1=Parry), Red (2=Unblockable), Cyan (3=Beam-Clash / Stagger)
               if (uBossTelegraph > 0.5) {
                 vec3 teleCol = uBossTelegraph > 2.5
                   ? vec3(0.32, 0.88, 1.0)
                   : (uBossTelegraph > 1.5 ? vec3(1.0, 0.18, 0.28) : vec3(1.0, 0.84, 0.18));
                 float teleRim = smoothstep(0.18, 0.62, pow(1.0 - ndv, 2.0));
                 gl_FragColor.rgb += teleCol * teleRim * (0.40 + uTelegraphPulse * 0.52) * mix(1.0, 0.32, skinSafe);
               }

               // Radiant golden luminance STRICTLY on Super Saiyan / SSJ2 hair spikes
               if (tier1 > 0.01 && uIsSaiyan > 0.5) {
                 float ssj2Boost = 1.0 + tier2 * 0.42 + (uIsGohan > 0.5 ? 0.18 : 0.0);
                 gl_FragColor.rgb += vec3(0.98, 0.82, 0.22) * vSsjHairMask * (0.14 + rim * 0.30) * ssj2Boost;
               }

               // Keep face skin cleanly below HDR UnrealBloomPass threshold (1.10) while keeping white cloth crisp sunlit (<= 1.04)!
               gl_FragColor.rgb = mix(gl_FragColor.rgb, min(gl_FragColor.rgb, vec3(0.93)), skinSafe * (1.0 - vSsjHairMask));
               gl_FragColor.rgb = mix(gl_FragColor.rgb, min(gl_FragColor.rgb, vec3(1.04)), vWhiteClothMask * (1.0 - vSsjHairMask));
             }
             #include <dithering_fragment>`
          );
      };
      mat.customProgramCacheKey = () => `dbz-anime-cel-v18-${fighterId}-${hasVertexColor ? 'ao' : 'noao'}`;
      mat.needsUpdate = true;
    });
  });

  return {
    setAwakened(val) {
      const f = val ? 1.0 : 0.0;
      for (const u of uniformsList) {
        u.uAwakened.value = f;
        if (f > 0.5 && u.uTransformTier.value < 1.0) u.uTransformTier.value = 1.0;
        else if (f < 0.5 && u.uTransformTier.value <= 1.0) u.uTransformTier.value = 0.0;
      }
    },
    setTransformTier(tier = 0) {
      const t = Math.max(0.0, Math.min(2.0, Number(tier) || 0.0));
      for (const u of uniformsList) {
        u.uTransformTier.value = t;
        u.uAwakened.value = t >= 0.5 ? 1.0 : 0.0;
      }
    },
    setTime(elapsedSec = 0) {
      for (const u of uniformsList) u.uTime.value = elapsedSec;
    },
    setSparking(val) {
      const f = val ? 1.0 : 0.0;
      for (const u of uniformsList) u.uSparking.value = f;
    },
    setAltCostume(altIdx) {
      const f = altIdx ? 1.0 : 0.0;
      for (const u of uniformsList) u.uAltCostume.value = f;
    },
    setBossTelegraph(kind = 0, pulse = 0) {
      const kStr = typeof kind === 'string' ? kind.toLowerCase() : '';
      const code =
        kind === 3 || kStr.includes('stagger') || kStr.includes('cyan') || kStr.includes('clash') ? 3.0
        : kind === 2 || kStr.includes('red') || kStr.includes('unblock') ? 2.0
        : kind === 1 || kStr.includes('gold') || kStr.includes('parry') ? 1.0
        : 0.0;
      const p = Math.max(0.0, Math.min(1.0, Number(pulse) || 0.0));
      for (const u of uniformsList) {
        u.uBossTelegraph.value = code;
        u.uTelegraphPulse.value = p;
      }
    },
  };
}

function normalizeBoneName(name) {
  return String(name || '').replace(/[._\s-]/g, '').toLowerCase();
}

const STRIKE_CLIPS = new Set([
  'Attack_Jab',
  'Rush_2_Cross',
  'Rush_3_Kick',
  'Rush_4_KneeBarrage',
  'Rush_5_SpinKick',
  'Attack_Heavy',
  'Heavy_Up_Kick',
  'Heavy_Down_Spike',
  'ZVanish_Strike',
  'Ki_Blast_L',
  'Ki_Blast_R',
  'DeathBeam_Pose',
  'Beam_Charge',
  'Beam_Fire',
  'Transform_Awaken',
  'Special_Cast',
  'Dragon_Pursuit',
  'Melee_Clash_Flurry',
  'Sonic_Sway_Weave',
  'Ki_Deflect_Swat',
  'Grab_Attempt',
  'Throw_Execute',
  'Revenge_Counter',
  'Hitstun_Gut',
  'Hitstun_Launch',
  'Wall_Slam_Pin',
  'KO_Sprawl',
  'Ukemi_Flip',
]);

const CLAMPED_ABILITY_CLIPS = new Set([
  'Beam_Charge',
  'Beam_Fire',
  'Transform_Awaken',
  'Special_Cast',
  'Rush_5_SpinKick',
  'Heavy_Down_Spike',
  'Sonic_Sway_Weave',
  'Ki_Deflect_Swat',
  'Grab_Attempt',
  'Throw_Execute',
  'Revenge_Counter',
  'Wall_Slam_Pin',
  'KO_Sprawl',
  'Ukemi_Flip',
]);

const CLIP_TIME_SCALES = {
  Beam_Charge: 3.30,
  Beam_Fire: 1.85,
  Special_Cast: 2.55,
  Transform_Awaken: 1.72,
  Rush_5_SpinKick: 1.85,
  Attack_Jab: 2.10,
  Rush_2_Cross: 2.10,
  Rush_3_Kick: 2.10,
  Rush_4_KneeBarrage: 2.10,
  Attack_Heavy: 1.75,
  Heavy_Up_Kick: 1.75,
  Heavy_Down_Spike: 1.85,
  ZVanish_Strike: 1.75,
  Ki_Blast_L: 2.35,
  Ki_Blast_R: 2.35,
  DeathBeam_Pose: 2.35,
  Dragon_Pursuit: 1.55,
  Melee_Clash_Flurry: 2.35,
  Sonic_Sway_Weave: 2.15,
  Ki_Deflect_Swat: 2.30,
  Grab_Attempt: 2.15,
  Throw_Execute: 2.50,
  Revenge_Counter: 2.35,
  Hitstun_Gut: 1.65,
  Hitstun_Launch: 1.35,
  Wall_Slam_Pin: 2.10,
  KO_Sprawl: 1.25,
  Ukemi_Flip: 2.45,
};

const AIM_PITCH_CLIPS = new Set([
  'Hover_Air',
  'FlyCruise',
  'Beam_Charge',
  'Beam_Fire',
]);

export class FighterView {
  constructor(scene, gltfLoader) {
    this.scene = scene;
    this.gltfLoader = gltfLoader;
    this.root = new THREE.Group();
    this.scene.add(this.root);

    this.modelRoot = null;
    this.animCtrl = null;
    this.celShaderCtrl = null;
    this.hairAwakenedNode = null;
    this.contactShadow = createGroundedContactShadow(0.92, { opacity: 0.48, yOffset: 0.04 });
    this.scene.add(this.contactShadow.mesh);

    this.fighterId = null;
    this.altCostume = 0;
    this.isAwakenedVisual = false;
    this.transformTierVisual = 0;
    this.gohanCapeEnabled = true;
    this.capeNodes = [];
    this.capeSim = null;
    this.demonMantle = null;
    this.swordTipNode = null;
    this.currentClip = '';
    this.lastActionSeq = -1;
    this.studioFloorY = null;
    this._cache = new Map();
    this._boneCache = new Map();
    this._elapsedSec = 0.0;

    // Pre-allocated procedural kinesthetics & cloth scratch state (zero per-frame heap allocs!)
    this._aimPitchRad = 0.0;
    this._prevYaw = 0.0;
    this._hasPrevYaw = false;
    this._prevSpineAimQ = new THREE.Quaternion();
    this._prevChestAimQ = new THREE.Quaternion();
    this._hasPrevAim = false;
    this._prevWingLQ = new THREE.Quaternion();
    this._prevWingRQ = new THREE.Quaternion();
    this._hasPrevWings = false;
    this._prevTail1Q = new THREE.Quaternion();
    this._prevTail2Q = new THREE.Quaternion();
    this._hasPrevTail = false;
    this._tmpAimQ = new THREE.Quaternion();
    this._tmpInvQ = new THREE.Quaternion();
    this._tmpAuxQ = new THREE.Quaternion();
    this._axisX = new THREE.Vector3(1, 0, 0);
    this._axisY = new THREE.Vector3(0, 1, 0);
    this._axisZ = new THREE.Vector3(0, 0, 1);
    this._shudderPhase = 0.0;
    this._stretchArcTime = 0.0;
    this._armStretched = false;

    // CriticallyDampedSpring secondary motion for Frieza Tail_01/Tail_02 & Cell Wing_L/Wing_R
    this._tailYawSpring1 = new CriticallyDampedSpring(0, 11.5);
    this._tailPitchSpring1 = new CriticallyDampedSpring(0, 10.5);
    this._tailYawSpring2 = new CriticallyDampedSpring(0, 7.8);
    this._tailPitchSpring2 = new CriticallyDampedSpring(0, 7.2);
    this._wingFlareSpring = new CriticallyDampedSpring(0, 13.5);
    this._wingPitchSpring = new CriticallyDampedSpring(0, 12.0);
    this._wingBankSpring = new CriticallyDampedSpring(0, 11.0);

    // Pre-allocated Verlet cape cloth update buffers (ZERO per-frame object/Vector3 allocations!)
    this._tmpAnchorPos = { x: 0, y: 1.4, z: 0 };
    this._tmpRight = { x: 1, y: 0, z: 0 };
    this._tmpUp = { x: 0, y: 1, z: 0 };
    this._tmpBack = { x: 0, y: 0, z: -1 };
    this._tmpCapA = { x: 0, y: 1.3, z: 0 };
    this._tmpCapB = { x: 0, y: 0.45, z: 0 };
    this._tmpVel = { x: 0, y: 0, z: 0 };
    this._tmpWind = { x: 1.15, y: 0.15, z: -0.65 };
    this._capeShaderState = { transformTier: 0, sparking: false };
    this._capeParams = {
      anchorPos: this._tmpAnchorPos,
      rightDir: this._tmpRight,
      upDir: this._tmpUp,
      backDir: this._tmpBack,
      vel: this._tmpVel,
      yawVel: 0,
      kiCharge01: 0,
      wind: this._tmpWind,
      gravityMult: 1.0,
      floorY: -100,
      capsuleA: this._tmpCapA,
      capsuleB: this._tmpCapB,
    };
  }

  setStudioFloorY(yVal) {
    this.studioFloorY = yVal;
  }

  _syncCapeVisibility() {
    // Always hide Piccolo's rigid 30mm solidified plastic cape primitive (`PiccoloWeightedCapeMat`)!
    if (this.fighterId === 'piccolo' && this.capeNodes.length > 0) {
      for (const n of this.capeNodes) n.visible = false;
    }
    const baseVisible = Boolean(this.root.visible);
    const showCape =
      baseVisible &&
      this.altCostume === 0 &&
      (this.fighterId === 'piccolo' || (this.fighterId === 'gohan' && this.gohanCapeEnabled));
    if (this.demonMantle?.group) {
      this.demonMantle.group.visible = showCape;
    }
    if (this.capeSim) {
      this.capeSim.setVisible(showCape);
    }
  }

  setGohanCapeEnabled(enabled) {
    this.gohanCapeEnabled = Boolean(enabled);
    this._syncCapeVisibility();
  }

  setVisible(visible) {
    const v = Boolean(visible);
    this.root.visible = v;
    if (!v && this.contactShadow?.mesh) {
      this.contactShadow.mesh.visible = false;
    }
    this._syncCapeVisibility();
  }

  setTransformTier(tier = 0) {
    const t = Math.max(0, Math.min(2, Number(tier) || 0));
    this.transformTierVisual = t;
    this.isAwakenedVisual = t >= 1;
    if (this.hairAwakenedNode) {
      this.hairAwakenedNode.visible = this.isAwakenedVisual;
    }
    if (this.celShaderCtrl?.setTransformTier) {
      this.celShaderCtrl.setTransformTier(t);
    } else if (this.celShaderCtrl?.setAwakened) {
      this.celShaderCtrl.setAwakened(this.isAwakenedVisual);
    }
    this.capeSim?.setShaderState?.({ transformTier: t });
    this.demonMantle?.setShaderState?.({ transformTier: t });
  }

  getBoneNode(boneName) {
    if (!this.modelRoot || !boneName) return null;
    return this._boneCache.get(normalizeBoneName(boneName)) || null;
  }

  getBoneWorldPos(boneName, outVec = null) {
    const bone = this.getBoneNode(boneName);
    if (!bone) return null;
    bone.updateWorldMatrix(true, false);
    const out = outVec || new THREE.Vector3();
    bone.getWorldPosition(out);
    return out;
  }

  setAltCostume(altIdx = 0) {
    this.altCostume = altIdx ? 1 : 0;
    if (this.celShaderCtrl) {
      this.celShaderCtrl.setAltCostume(this.altCostume);
    }
    this._syncCapeVisibility();
  }

  getSwordTipWorldPos(outVec = null) {
    if (this.swordTipNode) {
      this.swordTipNode.updateWorldMatrix(true, false);
      const out = outVec || new THREE.Vector3();
      this.swordTipNode.getWorldPosition(out);
      return out;
    }
    return this.getBoneWorldPos('Hand_R', outVec);
  }

  async ensureFighterModel(fighterId) {
    return ensureFighterModel(fighterId, this.gltfLoader);
  }

  setBossTelegraph(kind = 0, pulse = 0) {
    if (this.celShaderCtrl?.setBossTelegraph) {
      this.celShaderCtrl.setBossTelegraph(kind, pulse);
    }
  }

  async setFighter(fighterId, { altCostume = 0 } = {}) {
    if (this.fighterId === fighterId && this.modelRoot) {
      this.setAltCostume(altCostume);
      return;
    }
    this.fighterId = fighterId;
    const def = getFighterDef(fighterId);

    if (this.capeSim) {
      this.capeSim.setVisible(false);
      this.capeSim = null;
    }
    if (this.demonMantle?.group) {
      this.demonMantle.group.visible = false;
      this.demonMantle = null;
    }
    if (this.modelRoot) {
      this._resetProceduralBones();
      this.root.remove(this.modelRoot);
      this.modelRoot = null;
    }

    // Per-view instance cache backed by module-level lazy GLB cache (`ensureFighterModel`)
    let instRecord = this._cache.get(fighterId);
    if (!instRecord) {
      const gltf = await ensureFighterModel(fighterId, this.gltfLoader);
      const model = SkeletonUtils.clone(gltf.scene);
      const clonedMaterials = [];
      // Clone materials per FighterView instance so mirror matches have isolated shader uniforms & hitFlash!
      model.traverse((obj) => {
        if (obj.isMesh && obj.material) {
          if (Array.isArray(obj.material)) {
            obj.material = obj.material.map((m) => {
              const c = m?.clone ? m.clone() : m;
              if (c && c !== m) clonedMaterials.push(c);
              return c;
            });
          } else {
            const c = obj.material.clone ? obj.material.clone() : obj.material;
            if (c && c !== obj.material) clonedMaterials.push(c);
            obj.material = c;
          }
        }
      });
      const box = new THREE.Box3().setFromObject(model);
      const modelHeight = Math.max(1.2, box.max.y - box.min.y);
      const boneCache = new Map();
      let hairAwakenedNode = null;
      const capeNodes = [];
      let swordTipNode = null;
      const bodyMeshes = [];

      model.traverse((obj) => {
        if (obj.isBone) {
          const key = normalizeBoneName(obj.name);
          if (key && !boneCache.has(key)) boneCache.set(key, obj);
        }
        if (obj.name === 'tip' || obj.name === 'Sword_Tip' || obj.name === 'Socket_Tip') {
          swordTipNode = obj;
        }
        if (obj.isMesh && !obj.userData.isOutline) {
          obj.castShadow = true;
          obj.receiveShadow = true;
          obj.frustumCulled = false;
          bodyMeshes.push(obj);
          if (obj.name === 'Hair_Awakened' || obj.name.includes('AwakenedHair')) {
            hairAwakenedNode = obj;
            obj.visible = false;
          }
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          if (mats.some((mm) => mm && typeof mm.name === 'string' && /PiccoloWeightedCape/i.test(mm.name))) {
            capeNodes.push(obj);
            // v18.0: Rigid 30mm plastic cape primitive is replaced by real-time Verlet CapeClothSim + sculpted pauldrons!
            obj.visible = false;
          }
        }
      });

      const boneAliases = [
        ['spine1', 'spine'],
        ['tail1', 'tail01'],
        ['tail2', 'tail02'],
        ['tailtip', 'tail02'],
        ['cape1', 'cape01'],
        ['cape2', 'cape02'],
        ['capetip', 'cape02'],
        ['wingl', 'dorsalwingl'],
        ['wingr', 'dorsalwingr'],
        ['wingl', 'leftwing'],
        ['wingr', 'rightwing'],
      ];
      for (const [alias, src] of boneAliases) {
        if (!boneCache.has(alias) && boneCache.has(src)) {
          boneCache.set(alias, boneCache.get(src));
        }
      }

      const outlineMat = createAnimeInkOutlineMaterial(0.0056, 0x140c16);
      for (const m of bodyMeshes) {
        if (m.userData._hasOutline) continue;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        // v18.0 FIX: Only exclude AnimeFaceMat & hidden rigid PiccoloWeightedCape primitive; all cloth receives crisp ink outlines!
        if (mats.some((mm) => mm && typeof mm.name === 'string' && /AnimeFaceMat/i.test(mm.name))) continue;
        if (fighterId === 'piccolo' && capeNodes.includes(m)) continue;
        m.userData._hasOutline = true;
        let outline;
        if (m.isSkinnedMesh && m.skeleton) {
          outline = new THREE.SkinnedMesh(m.geometry, outlineMat);
          outline.bind(m.skeleton, m.bindMatrix);
        } else {
          outline = new THREE.Mesh(m.geometry, outlineMat);
        }
        outline.name = `${m.name}_InkOutline`;
        outline.castShadow = false;
        outline.receiveShadow = false;
        outline.frustumCulled = false;
        outline.userData.isOutline = true;
        outline.userData.isVFX = true;
        if (m.parent) {
          outline.position.copy(m.position);
          outline.quaternion.copy(m.quaternion);
          outline.scale.copy(m.scale);
          m.parent.add(outline);
        }
      }

      const rimHex = fighterId === 'cell' ? '#34d399' : (def.auraHex || '#ffb703');
      const awakenedRimHex = fighterId === 'cell' ? '#bef264' : (def.awakenedAuraHex || '#fde047');
      const celShaderCtrl = applyAnimeCelAndSuperSaiyanShader(model, {
        fighterId,
        rimHex,
        awakenedRimHex,
        modelHeight,
      });

      // v18.0 Real-Time Verlet Cloth Capes & Sculpted Demon-Clan Pauldrons (Piccolo + Teen Gohan!)
      let capeSim = null;
      let demonMantle = null;
      if (fighterId === 'piccolo' || fighterId === 'gohan') {
        const isGohan = fighterId === 'gohan';
        const chestBone = boneCache.get('chest') || boneCache.get('spine') || model;
        demonMantle = createDemonClanMantle({ isGohan, rimHex, awakenedRimHex, outlineMat });
        chestBone.add(demonMantle.group);

        capeSim = new CapeClothSim(THREE, {
          name: isGohan ? 'Gohan_DemonClanCape' : 'Piccolo_WeightedClothCape',
          topHalfWidth: isGohan ? 0.255 : 0.34,
          bottomHalfWidth: isGohan ? 0.44 : 0.58,
          length: isGohan ? 1.04 : 1.34,
          backOffset: isGohan ? 0.125 : 0.15,
          pleatAmp: isGohan ? 0.026 : 0.034,
          capsuleRadius: isGohan ? 0.21 : 0.255,
          rimHex,
          awakenedRimHex,
          cacheTag: isGohan ? 'gohan-cape' : 'piccolo-cape',
        });
        capeSim.setVisible(false);
        this.scene.add(capeSim.group);
      }

      const animCtrl = new AAAAnimationController(THREE, model, gltf.animations || []);
      instRecord = {
        model,
        animCtrl,
        celShaderCtrl,
        boneCache,
        hairAwakenedNode,
        capeNodes,
        capeSim,
        demonMantle,
        outlineMat,
        clonedMaterials,
        swordTipNode,
      };
      this._cache.set(fighterId, instRecord);
    }

    this.modelRoot = instRecord.model;
    this.animCtrl = instRecord.animCtrl;
    this.celShaderCtrl = instRecord.celShaderCtrl;
    this.hairAwakenedNode = instRecord.hairAwakenedNode;
    this.capeNodes = instRecord.capeNodes;
    this.capeSim = instRecord.capeSim || null;
    this.demonMantle = instRecord.demonMantle || null;
    this.swordTipNode = instRecord.swordTipNode;
    this._boneCache = instRecord.boneCache;
    this._aimPitchRad = 0.0;
    this._hasPrevAim = false;
    this._hasPrevYaw = false;
    this._hasPrevTail = false;
    this._hasPrevWings = false;
    this._stretchArcTime = 0.0;
    this._armStretched = false;

    this.setAltCostume(altCostume);
    if (this.hairAwakenedNode) this.hairAwakenedNode.visible = false;
    this.celShaderCtrl?.setTransformTier?.(0);
    this.celShaderCtrl?.setSparking?.(false);
    this.celShaderCtrl?.setBossTelegraph?.(0, 0);
    this.capeSim?.setShaderState?.({ transformTier: 0, sparking: false });
    this.demonMantle?.setShaderState?.({ transformTier: 0, sparking: false });
    if (this.capeSim) this.capeSim.state.initialized = false;

    this.root.add(this.modelRoot);
    this.animCtrl.play('Idle', { fadeSec: 0.05 });
    this.currentClip = 'Idle';
    this.lastActionSeq = -1;
    this.isAwakenedVisual = false;
    this.transformTierVisual = 0;
    this._syncCapeVisibility();
  }

  _resetProceduralBones() {
    if (this._hasPrevAim) {
      const spine = this._boneCache.get('spine') || this._boneCache.get('spine1');
      const chest = this._boneCache.get('chest');
      if (spine) {
        this._tmpInvQ.copy(this._prevSpineAimQ).invert();
        spine.quaternion.multiply(this._tmpInvQ);
      }
      if (chest) {
        this._tmpInvQ.copy(this._prevChestAimQ).invert();
        chest.quaternion.multiply(this._tmpInvQ);
      }
      this._hasPrevAim = false;
    }
    if (this._hasPrevWings) {
      const wingL = this._boneCache.get('wingl');
      const wingR = this._boneCache.get('wingr');
      if (wingL) {
        this._tmpInvQ.copy(this._prevWingLQ).invert();
        wingL.quaternion.multiply(this._tmpInvQ);
      }
      if (wingR) {
        this._tmpInvQ.copy(this._prevWingRQ).invert();
        wingR.quaternion.multiply(this._tmpInvQ);
      }
      this._hasPrevWings = false;
    }
    if (this._hasPrevTail) {
      const tail1 = this._boneCache.get('tail01') || this._boneCache.get('tail1');
      const tail2 = this._boneCache.get('tail02') || this._boneCache.get('tail2');
      if (tail1) {
        this._tmpInvQ.copy(this._prevTail1Q).invert();
        tail1.quaternion.multiply(this._tmpInvQ);
      }
      if (tail2) {
        this._tmpInvQ.copy(this._prevTail2Q).invert();
        tail2.quaternion.multiply(this._tmpInvQ);
      }
      this._hasPrevTail = false;
    }
    if (this._armStretched) {
      const faL = this._boneCache.get('forearml');
      const faR = this._boneCache.get('forearmr');
      const haL = this._boneCache.get('handl');
      const haR = this._boneCache.get('handr');
      if (faL) faL.scale.set(1, 1, 1);
      if (faR) faR.scale.set(1, 1, 1);
      if (haL) haL.scale.set(1, 1, 1);
      if (haR) haR.scale.set(1, 1, 1);
      this._armStretched = false;
    }
  }

  clearHitFlash() {
    if (this._hitFlashTimer) {
      clearTimeout(this._hitFlashTimer);
      this._hitFlashTimer = null;
    }
    if (!this.modelRoot) return;
    this.modelRoot.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m.emissive) {
          m.emissive.setHex(0x000000);
          m.emissiveIntensity = 0.0;
        }
      }
    });
  }

  triggerHitFlash() {
    if (!this.modelRoot) return;
    this.clearHitFlash();
    this.modelRoot.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m.emissive) {
          m.emissive.setHex(0xffd28a);
          m.emissiveIntensity = 0.24;
        }
      }
    });
    this._hitFlashTimer = setTimeout(() => {
      this._hitFlashTimer = null;
      this.clearHitFlash();
    }, 90);
  }

  syncFromSim(fighterState, alpha, dt, zoneId = 'wasteland', rivalPos = null, raidBossState = null) {
    if (!fighterState || !this.modelRoot) return;

    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    this._elapsedSec += safeDt;
    const ix = fighterState.prevPos.x + (fighterState.pos.x - fighterState.prevPos.x) * alpha;
    const iy = fighterState.prevPos.y + (fighterState.pos.y - fighterState.prevPos.y) * alpha;
    const iz = fighterState.prevPos.z + (fighterState.pos.z - fighterState.prevPos.z) * alpha;

    // Victim hitstop/impact micro-shudder during fresh damage (hitstun / wall_slam with hitstunTicks > 10)
    let shudderX = 0.0;
    let shudderZ = 0.0;
    const isFreshVictim =
      (fighterState.state === 'hitstun' || fighterState.state === 'wall_slam') &&
      (fighterState.hitstunTicks || 0) > 10;
    if (isFreshVictim) {
      this._shudderPhase += Math.max(safeDt, 1 / 60);
      const damp = Math.min(1.0, ((fighterState.hitstunTicks || 0) - 10) / 14.0);
      const vib = Math.sin(this._shudderPhase * 92.0) * 0.03 * damp;
      const yaw = Number.isFinite(fighterState.yaw) ? fighterState.yaw : 0;
      shudderX = Math.cos(yaw) * vib;
      shudderZ = -Math.sin(yaw) * vib;
    } else {
      this._shudderPhase = 0.0;
    }

    this.root.position.set(ix + shudderX, iy, iz + shudderZ);
    this.root.rotation.set(fighterState.pitchTilt * 0.55, fighterState.yaw, fighterState.bankRoll * 0.45, 'YXZ');

    // v17.0 Multi-Tier Ascension (`uTransformTier`: 0 Base, 1 SSJ/Full Power, 2 SSJ2/Super Perfect) + Sparking + Raid Boss Telegraph sync!
    const targetTier = Number.isFinite(fighterState.transformTier)
      ? Math.max(0, Math.min(2, fighterState.transformTier))
      : (fighterState.isAwakened ? (this.fighterId === 'gohan' ? 2 : 1) : 0);
    if (targetTier !== this.transformTierVisual || Boolean(fighterState.isAwakened) !== this.isAwakenedVisual) {
      this.setTransformTier(targetTier);
    }
    this.celShaderCtrl?.setTime?.(this._elapsedSec);
    if (this.celShaderCtrl?.setSparking) {
      this.celShaderCtrl.setSparking(Boolean(fighterState.sparkingActive || fighterState.sparkingMode || fighterState.shenronSurge));
    }
    if (raidBossState && this.celShaderCtrl?.setBossTelegraph) {
      const bossSlot = raidBossState.slot ?? (fighterState.isBoss ? fighterState.slot : 1);
      if (raidBossState.active && (fighterState.slot === bossSlot || fighterState.isBoss)) {
        if ((raidBossState.staggeredTicks || 0) > 0) {
          this.celShaderCtrl.setBossTelegraph('staggered', 0.85);
        } else if (raidBossState.telegraphKind && raidBossState.telegraphKind !== 'none') {
          const kind = String(raidBossState.telegraphKind).toLowerCase();
          const prog = Math.max(0.25, Math.min(1.0, Number(raidBossState.telegraphProgress) || 0.6));
          const teleName =
            kind.includes('cyan') || kind.includes('clash') || kind.includes('solar') ? 'cyan'
            : kind.includes('red') || kind.includes('unblock') ? 'red'
            : 'gold';
          this.celShaderCtrl.setBossTelegraph(teleName, prog);
        } else {
          this.celShaderCtrl.setBossTelegraph(0, 0);
        }
      } else {
        this.celShaderCtrl.setBossTelegraph(0, 0);
      }
    }

    // Undo previous frame's procedural aim pitch, Cell wings & Frieza tail BEFORE mixer update so rotations never accumulate!
    this._resetProceduralBones();

    const targetClip = fighterState.animClip || 'Idle';
    if (this.animCtrl) {
      const seq = Number.isFinite(fighterState.actionSeq) ? fighterState.actionSeq : -1;
      const seqChanged = seq >= 0 && seq !== this.lastActionSeq;
      if (targetClip !== this.currentClip || seqChanged) {
        const isStrike = STRIKE_CLIPS.has(targetClip);
        const isClampedAbility = CLAMPED_ABILITY_CLIPS.has(targetClip);
        const clipTimeScale = CLIP_TIME_SCALES[targetClip] || 1.0;
        const played = this.animCtrl.play(targetClip, {
          fadeSec: isStrike ? 0.045 : 0.11,
          timeScale: clipTimeScale,
          once: isClampedAbility,
          clampWhenFinished: isClampedAbility,
          forceRestart: isStrike && seqChanged,
        });
        if (!played && targetClip !== 'Idle') {
          this.animCtrl.play('Idle', { fadeSec: 0.1 });
        }
        this.currentClip = targetClip;
        this.lastActionSeq = seq;
      }
      const horizSpeed = Math.hypot(fighterState.vel.x, fighterState.vel.z);
      this.animCtrl.update(dt, horizSpeed, 12.0);
    }

    // Post-mixer procedural kinesthetic (a): 3D aerial spine/chest aim pitch (±0.38 rad) toward steep elevated/lower facingDir.y
    let targetAimPitch = 0.0;
    if (AIM_PITCH_CLIPS.has(targetClip)) {
      let aimY = Number.isFinite(fighterState.facingDir?.y) ? fighterState.facingDir.y : 0.0;
      if (rivalPos && Number.isFinite(rivalPos.y) && Math.abs(aimY) < 0.01) {
        const dx = rivalPos.x - ix;
        const dy = rivalPos.y - iy;
        const dz = rivalPos.z - iz;
        const d = Math.hypot(dx, dy, dz);
        if (d > 0.25) aimY = dy / d;
      }
      const clampedY = Math.max(-1.0, Math.min(1.0, aimY));
      // Negative local-X pitches torso upward toward elevated target; positive pitches downward
      targetAimPitch = Math.max(-0.38, Math.min(0.38, -Math.asin(clampedY) * 0.65));
    }
    const aimBlend = safeDt > 0 ? (1.0 - Math.exp(-12.0 * safeDt)) : 1.0;
    this._aimPitchRad += (targetAimPitch - this._aimPitchRad) * aimBlend;
    if (Math.abs(this._aimPitchRad) > 1e-4) {
      const spine = this._boneCache.get('spine') || this._boneCache.get('spine1');
      const chest = this._boneCache.get('chest');
      this._prevSpineAimQ.setFromAxisAngle(this._axisX, this._aimPitchRad * 0.45);
      this._prevChestAimQ.setFromAxisAngle(this._axisX, this._aimPitchRad * 0.55);
      if (spine) spine.quaternion.multiply(this._prevSpineAimQ);
      if (chest) chest.quaternion.multiply(this._prevChestAimQ);
      this._hasPrevAim = true;
    }

    // Post-mixer procedural kinesthetic (c): Piccolo Demon Stretch-Arm ForeArm Y-scale (up to 2.25x) + 1/stretch Hand compensation
    const faL = this._boneCache.get('forearml');
    const faR = this._boneCache.get('forearmr');
    const haL = this._boneCache.get('handl');
    const haR = this._boneCache.get('handr');
    if (this.fighterId === 'piccolo' && fighterState.state === 'grab_attempt') {
      this._stretchArcTime += safeDt;
      let u;
      if (Number.isFinite(fighterState.actionTotalTicks) && fighterState.actionTotalTicks > 0) {
        u = Math.max(0.0, Math.min(1.0, (fighterState.actionTicks || 0) / fighterState.actionTotalTicks));
      } else {
        u = Math.max(0.0, Math.min(1.0, this._stretchArcTime / 0.22));
      }
      const arc = u < 0.55
        ? Math.sin((u / 0.55) * Math.PI * 0.5)
        : Math.cos(((u - 0.55) / 0.45) * Math.PI * 0.5);
      const stretch = 1.0 + 1.25 * Math.max(0.0, Math.min(1.0, arc));
      const invStretch = 1.0 / stretch;
      if (faL) faL.scale.set(1.0, stretch, 1.0);
      if (faR) faR.scale.set(1.0, stretch, 1.0);
      if (haL) haL.scale.set(1.0, invStretch, 1.0);
      if (haR) haR.scale.set(1.0, invStretch, 1.0);
      this._armStretched = true;
    } else {
      this._stretchArcTime = 0.0;
      if (this._armStretched) {
        if (faL) faL.scale.set(1.0, 1.0, 1.0);
        if (faR) faR.scale.set(1.0, 1.0, 1.0);
        if (haL) haL.scale.set(1.0, 1.0, 1.0);
        if (haR) haR.scale.set(1.0, 1.0, 1.0);
        this._armStretched = false;
      }
    }

    const curYaw = Number.isFinite(fighterState.yaw) ? fighterState.yaw : 0;
    let yawVel = 0;
    if (this._hasPrevYaw && safeDt > 1e-4) {
      let dYaw = curYaw - this._prevYaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      yawVel = Math.max(-16.0, Math.min(16.0, dYaw / safeDt));
    }
    this._prevYaw = curYaw;
    this._hasPrevYaw = true;

    const vx = Number.isFinite(fighterState.vel?.x) ? fighterState.vel.x : 0;
    const vy = Number.isFinite(fighterState.vel?.y) ? fighterState.vel.y : 0;
    const vz = Number.isFinite(fighterState.vel?.z) ? fighterState.vel.z : 0;
    const horizSpeed = Math.hypot(vx, vz);
    const speed3D = Math.hypot(vx, vy, vz);
    const sparkingOn = Boolean(fighterState.sparkingActive || fighterState.sparkingMode || fighterState.shenronSurge);

    // Post-mixer procedural kinesthetic (b): Perfect Cell dorsal Wing_L / Wing_R velocity-reactive aerodynamic flutter!
    if (this.fighterId === 'cell') {
      const wingL = this._boneCache.get('wingl');
      const wingR = this._boneCache.get('wingr');
      if (wingL || wingR) {
        const charging = fighterState.state === 'ki_charge' || fighterState.state === 'transform' || fighterState.state === 'beam_charge' || sparkingOn;
        const dashing = fighterState.state === 'dragon_dash' || fighterState.state === 'dragon_pursuit' || fighterState.state === 'z_burst_flank';
        const speedNorm = Math.min(1.0, speed3D / 42.0);
        const aeroFreq = charging ? 19.5 : 4.2 + speedNorm * 16.0;
        const aeroBuffet = (charging ? 0.13 : 0.038 + speedNorm * 0.14) * Math.sin(this._elapsedSec * aeroFreq);
        const targetFlare = (dashing ? 0.24 : charging ? 0.15 : 0.04) + speedNorm * 0.16 + Math.max(0, -vy * 0.008);
        const targetPitch = Math.max(-0.26, Math.min(0.30, -vy * 0.011 + speedNorm * 0.12));
        const targetBank = Math.max(-0.22, Math.min(0.22, yawVel * 0.025 + (fighterState.bankRoll || 0) * 0.35));

        const flare = this._wingFlareSpring.update(targetFlare, safeDt) + aeroBuffet;
        const wPitch = this._wingPitchSpring.update(targetPitch, safeDt);
        const wBank = this._wingBankSpring.update(targetBank, safeDt);

        this._prevWingLQ.setFromAxisAngle(this._axisY, -(flare + wBank));
        this._tmpAuxQ.setFromAxisAngle(this._axisX, wPitch + aeroBuffet * 0.35);
        this._prevWingLQ.multiply(this._tmpAuxQ);

        this._prevWingRQ.setFromAxisAngle(this._axisY, flare - wBank);
        this._tmpAuxQ.setFromAxisAngle(this._axisX, wPitch - aeroBuffet * 0.35);
        this._prevWingRQ.multiply(this._tmpAuxQ);

        if (wingL) wingL.quaternion.multiply(this._prevWingLQ);
        if (wingR) wingR.quaternion.multiply(this._prevWingRQ);
        this._hasPrevWings = true;
      }
    }

    // Post-mixer procedural kinesthetic (d): Frieza CriticallyDampedSpring Tail_01 / Tail_02 secondary lag & whip!
    if (this.fighterId === 'frieza') {
      const tail1 = this._boneCache.get('tail01') || this._boneCache.get('tail1');
      const tail2 = this._boneCache.get('tail02') || this._boneCache.get('tail2');
      if (tail1 || tail2) {
        const idleSway = Math.sin(this._elapsedSec * 2.75) * (0.14 + Math.min(0.16, horizSpeed * 0.008));
        const targetYaw1 = Math.max(-0.52, Math.min(0.52, -yawVel * 0.075 + idleSway));
        const targetPitch1 = Math.max(-0.38, Math.min(0.46, -vy * 0.022 + Math.min(horizSpeed, 38) * 0.010));
        const t1Yaw = this._tailYawSpring1.update(targetYaw1, safeDt);
        const t1Pitch = this._tailPitchSpring1.update(targetPitch1, safeDt);
        const targetYaw2 = Math.max(-0.68, Math.min(0.68, t1Yaw * 1.25 - yawVel * 0.05 + Math.cos(this._elapsedSec * 3.4) * 0.10));
        const targetPitch2 = Math.max(-0.48, Math.min(0.54, t1Pitch * 1.15 - vy * 0.014));
        const t2Yaw = this._tailYawSpring2.update(targetYaw2, safeDt);
        const t2Pitch = this._tailPitchSpring2.update(targetPitch2, safeDt);

        this._prevTail1Q.setFromAxisAngle(this._axisY, t1Yaw);
        this._tmpAuxQ.setFromAxisAngle(this._axisX, t1Pitch);
        this._prevTail1Q.multiply(this._tmpAuxQ);

        this._prevTail2Q.setFromAxisAngle(this._axisY, t2Yaw);
        this._tmpAuxQ.setFromAxisAngle(this._axisX, t2Pitch);
        this._prevTail2Q.multiply(this._tmpAuxQ);

        if (tail1) tail1.quaternion.multiply(this._prevTail1Q);
        if (tail2) tail2.quaternion.multiply(this._prevTail2Q);
        this._hasPrevTail = true;
      }
    }

    const floorY = this.studioFloorY !== null ? this.studioFloorY : sampleFloorOrWaterY(zoneId, ix, iz);
    this.contactShadow.syncToActor({ x: ix, y: iy, z: iz }, floorY, 16.0);

    // Real-Time Flowing Verlet Cloth Cape update (Piccolo & Teen Gohan — ZERO per-frame allocations!)
    if (this.capeSim && this.capeSim.group.visible) {
      this._capeShaderState.transformTier = this.transformTierVisual;
      this._capeShaderState.sparking = sparkingOn;
      this.capeSim.setShaderState(this._capeShaderState);
      this.demonMantle?.setShaderState?.(this._capeShaderState);
      this.root.updateMatrixWorld(true);
      const chest = this._boneCache.get('chest') || this._boneCache.get('spine');
      const hips = this._boneCache.get('hips');
      const isGohan = this.fighterId === 'gohan';
      const shY = isGohan ? 0.125 : 0.175;
      if (chest) {
        const e = chest.matrixWorld.elements;
        const rLen = Math.hypot(e[0], e[1], e[2]) || 1.0;
        const uLen = Math.hypot(e[4], e[5], e[6]) || 1.0;
        const fLen = Math.hypot(e[8], e[9], e[10]) || 1.0;
        const rx = e[0] / rLen, ry = e[1] / rLen, rz = e[2] / rLen;
        const ux = e[4] / uLen, uy = e[5] / uLen, uz = e[6] / uLen;
        const bx = -e[8] / fLen, by = -e[9] / fLen, bz = -e[10] / fLen;
        this._tmpRight.x = rx; this._tmpRight.y = ry; this._tmpRight.z = rz;
        this._tmpUp.x = ux; this._tmpUp.y = uy; this._tmpUp.z = uz;
        this._tmpBack.x = bx; this._tmpBack.y = by; this._tmpBack.z = bz;
        this._tmpAnchorPos.x = e[12] + ux * shY;
        this._tmpAnchorPos.y = e[13] + uy * shY;
        this._tmpAnchorPos.z = e[14] + uz * shY;
        this._tmpCapA.x = e[12]; this._tmpCapA.y = e[13] + 0.04; this._tmpCapA.z = e[14];
      } else {
        const sy = Math.sin(curYaw), cy = Math.cos(curYaw);
        this._tmpRight.x = cy; this._tmpRight.y = 0; this._tmpRight.z = -sy;
        this._tmpUp.x = 0; this._tmpUp.y = 1; this._tmpUp.z = 0;
        this._tmpBack.x = -sy; this._tmpBack.y = 0; this._tmpBack.z = -cy;
        this._tmpAnchorPos.x = ix; this._tmpAnchorPos.y = iy + (isGohan ? 1.24 : 1.54); this._tmpAnchorPos.z = iz;
        this._tmpCapA.x = ix; this._tmpCapA.y = iy + (isGohan ? 1.12 : 1.38); this._tmpCapA.z = iz;
      }
      if (hips) {
        const he = hips.matrixWorld.elements;
        this._tmpCapB.x = he[12]; this._tmpCapB.y = Math.max(iy + 0.28, he[13] - 0.36); this._tmpCapB.z = he[14];
      } else {
        this._tmpCapB.x = ix; this._tmpCapB.y = iy + 0.42; this._tmpCapB.z = iz;
      }

      const windMag = zoneId === 'namek' ? 2.4 : zoneId === 'time_chamber' ? 0.55 : zoneId === 'west_city' ? 2.0 : 1.45;
      const windAng = this._elapsedSec * 0.25 + (zoneId === 'namek' ? 1.2 : 0.4);
      this._tmpWind.x = Math.cos(windAng) * windMag;
      this._tmpWind.y = 0.18 + Math.sin(this._elapsedSec * 0.9) * 0.14;
      this._tmpWind.z = Math.sin(windAng) * windMag;

      const isKiActive = fighterState.state === 'ki_charge' || fighterState.state === 'transform' || fighterState.state === 'beam_charge';
      this._tmpVel.x = vx; this._tmpVel.y = vy; this._tmpVel.z = vz;
      this._capeParams.yawVel = yawVel;
      this._capeParams.kiCharge01 = isKiActive ? 1.0 : sparkingOn ? 0.72 : (this.transformTierVisual >= 2 ? 0.58 : this.transformTierVisual >= 1 ? 0.28 : 0.0);
      this._capeParams.gravityMult = zoneId === 'time_chamber' ? 1.45 : 1.0;
      this._capeParams.floorY = floorY;
      this.capeSim.update(safeDt, this._capeParams);
    }
  }

  /**
   * Poses & settles the real-time Verlet cloth cape for static showcase/LookDev poses
   * (e.g., Plate 05 `character_action_roster`) without disturbing the current animation clip.
   */
  poseStaticCape(zoneId = 'wasteland', { transformTier = 0, kiCharge01 = 0.2, steps = 14, wind = null } = {}) {
    if (!this.capeSim) return;
    this._syncCapeVisibility();
    if (!this.capeSim.group.visible) return;
    this._capeShaderState.transformTier = Math.max(0, Math.min(2, Number(transformTier) || 0));
    this._capeShaderState.sparking = false;
    this.capeSim.setShaderState(this._capeShaderState);
    this.demonMantle?.setShaderState?.(this._capeShaderState);
    this.root.updateMatrixWorld(true);
    const ix = this.root.position.x, iy = this.root.position.y, iz = this.root.position.z;
    const curYaw = this.root.rotation.y || 0;
    const chest = this._boneCache.get('chest') || this._boneCache.get('spine');
    const hips = this._boneCache.get('hips');
    const isGohan = this.fighterId === 'gohan';
    const shY = isGohan ? 0.125 : 0.175;
    if (chest) {
      const e = chest.matrixWorld.elements;
      const rLen = Math.hypot(e[0], e[1], e[2]) || 1.0;
      const uLen = Math.hypot(e[4], e[5], e[6]) || 1.0;
      const fLen = Math.hypot(e[8], e[9], e[10]) || 1.0;
      const ux = e[4] / uLen, uy = e[5] / uLen, uz = e[6] / uLen;
      this._tmpRight.x = e[0] / rLen; this._tmpRight.y = e[1] / rLen; this._tmpRight.z = e[2] / rLen;
      this._tmpUp.x = ux; this._tmpUp.y = uy; this._tmpUp.z = uz;
      this._tmpBack.x = -e[8] / fLen; this._tmpBack.y = -e[9] / fLen; this._tmpBack.z = -e[10] / fLen;
      this._tmpAnchorPos.x = e[12] + ux * shY;
      this._tmpAnchorPos.y = e[13] + uy * shY;
      this._tmpAnchorPos.z = e[14] + uz * shY;
      this._tmpCapA.x = e[12]; this._tmpCapA.y = e[13] + 0.04; this._tmpCapA.z = e[14];
    } else {
      const sy = Math.sin(curYaw), cy = Math.cos(curYaw);
      this._tmpRight.x = cy; this._tmpRight.y = 0; this._tmpRight.z = -sy;
      this._tmpUp.x = 0; this._tmpUp.y = 1; this._tmpUp.z = 0;
      this._tmpBack.x = -sy; this._tmpBack.y = 0; this._tmpBack.z = -cy;
      this._tmpAnchorPos.x = ix; this._tmpAnchorPos.y = iy + (isGohan ? 1.24 : 1.54); this._tmpAnchorPos.z = iz;
      this._tmpCapA.x = ix; this._tmpCapA.y = iy + (isGohan ? 1.12 : 1.38); this._tmpCapA.z = iz;
    }
    if (hips) {
      const he = hips.matrixWorld.elements;
      this._tmpCapB.x = he[12]; this._tmpCapB.y = Math.max(iy + 0.28, he[13] - 0.36); this._tmpCapB.z = he[14];
    } else {
      this._tmpCapB.x = ix; this._tmpCapB.y = iy + 0.42; this._tmpCapB.z = iz;
    }
    this._tmpVel.x = 0; this._tmpVel.y = 0; this._tmpVel.z = 0;
    this._tmpWind.x = Number.isFinite(wind?.x) ? wind.x : 1.1;
    this._tmpWind.y = Number.isFinite(wind?.y) ? wind.y : 0.22;
    this._tmpWind.z = Number.isFinite(wind?.z) ? wind.z : -1.6;
    this._capeParams.yawVel = 0;
    this._capeParams.kiCharge01 = kiCharge01;
    this._capeParams.gravityMult = 1.0;
    this._capeParams.floorY = sampleFloorOrWaterY(zoneId, ix, iz);
    this.capeSim.reset(this._tmpAnchorPos, this._tmpRight, this._tmpUp, this._tmpBack);
    const n = Math.max(1, Math.min(36, steps | 0));
    for (let i = 0; i < n; i++) this.capeSim.update(1 / 60, this._capeParams);
  }

  dispose() {
    this.clearHitFlash();
    this._resetProceduralBones();
    for (const rec of this._cache.values()) {
      rec.capeSim?.dispose?.();
      rec.demonMantle?.dispose?.();
      rec.outlineMat?.dispose?.();
      if (Array.isArray(rec.clonedMaterials)) {
        for (const m of rec.clonedMaterials) m?.dispose?.();
      }
      if (rec.model?.parent) rec.model.parent.remove(rec.model);
    }
    this._cache.clear();
    this.modelRoot = null;
    this.animCtrl = null;
    this.celShaderCtrl = null;
    this.capeSim = null;
    this.demonMantle = null;
    this.capeNodes = [];
    this._boneCache = new Map();
    if (this.contactShadow?.mesh) {
      if (this.contactShadow.mesh.parent) this.contactShadow.mesh.parent.remove(this.contactShadow.mesh);
      this.contactShadow.mesh.geometry?.dispose?.();
      this.contactShadow.mesh.material?.dispose?.();
    }
    if (this.root.parent) this.root.parent.remove(this.root);
  }
}

/**
 * Creates a reusable pool of `FighterView` instances (`count = 3` supports 1v1, 3v3 tag & 2P Co-Op Raid!).
 */
export function createFighterViewPool(scene, gltfLoader, count = 3) {
  const views = [];
  for (let i = 0; i < count; i++) {
    const fv = new FighterView(scene, gltfLoader);
    if (i >= 2) fv.setVisible(false);
    views.push(fv);
  }
  return views;
}
