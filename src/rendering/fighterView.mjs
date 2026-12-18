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
import { AAAAnimationController } from '../core/aaa_gameplay_physics_audio.mjs';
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
      mat.roughness = isCell ? 0.44 : isFrieza ? 0.54 : Math.max(0.84, mat.roughness ?? 0.86);
      mat.metalness = isCell ? 0.18 : isFrieza ? 0.14 : 0.02;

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
               float whiteArmor = smoothstep(0.42, 0.60, minA) * (1.0 - smoothstep(0.20, 0.36, satA));
               vWarmSkinOnly = clamp(warmSkin, 0.0, 1.0);
               vUnlitSkinMask = clamp(max(warmSkin, whiteArmor), 0.0, 1.0);

               // Perfect Cell Bio-Carapace mask (green bio-plates + glossy dark chest/shoulder chitin, excludes white face!)
               if (uIsCell > 0.5) {
                 float greenBio = smoothstep(0.06, 0.18, diffuseColor.g - max(diffuseColor.r * 0.85, diffuseColor.b * 0.95));
                 float darkChitin = smoothstep(0.22, 0.06, luma) * (1.0 - smoothstep(uHairMinY - 0.12, uHairMinY - 0.02, vLocalPosY));
                 vCellCarapaceMask = clamp(max(greenBio, darkChitin * 0.75) * (1.0 - whiteArmor), 0.0, 1.0);
               }

               // Alternate Costume zero-MB palette swap (preserves skin, eyes & face!)
               if (uAltCostume > 0.5 && vLocalPosY < uHairMinY - 0.03) {
                 float costumeMask = (1.0 - vUnlitSkinMask) * smoothstep(0.14, 0.32, satA);
                 if (uIsCell > 0.5) {
                   // Perfect Cell Alt: Crimson-Gold Bio-Carapace (Cell Max homage)
                   float greenPlates = smoothstep(0.04, 0.16, diffuseColor.g - diffuseColor.b);
                   vec3 crimsonGold = mix(vec3(0.68, 0.08, 0.14), vec3(0.96, 0.72, 0.16), smoothstep(0.32, 0.76, luma));
                   diffuseColor.rgb = mix(diffuseColor.rgb, crimsonGold * (0.55 + luma * 0.85), greenPlates * (1.0 - whiteArmor) * 0.92);
                 } else if (uIsFrieza > 0.5) {
                   // Golden Frieza Emperor Palette
                   vec3 goldBody = mix(vec3(0.84, 0.62, 0.12), vec3(1.0, 0.88, 0.36), smoothstep(0.35, 0.85, luma));
                   diffuseColor.rgb = mix(diffuseColor.rgb, goldBody, whiteArmor * 0.88);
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
               float skinSafe = clamp(max(vUnlitSkinMask, faceZone), 0.0, 1.0);
               float ndlKey = dot(Nv, keyDirV) * 0.5 + 0.5;
               float lumOut = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
               float celMetric = mix(ndlKey, clamp(lumOut * 1.45, 0.0, 1.0), 0.42);

               // Hard-stepped 2-tone anime diffuse band (narrow anti-aliased 0.055 transition edge — zero muddy clay!)
               float sunlitMask = smoothstep(0.42, 0.48, celMetric);
               float shadowFloor = mix(0.73, 0.82, vWarmSkinOnly);
               float celBand = mix(shadowFloor, 1.06, sunlitMask);
               // Protected bright face floor so anime eyes, brows & jaw expression stay razor-sharp!
               celBand = mix(celBand, max(celBand, 0.93), faceZone * 0.90);

               // Warm anime peach/terracotta shadow tinting (NEVER muddy gray on skin or orange gi!)
               float inShadow = 1.0 - sunlitMask;
               vec3 skinShadowTint = vec3(1.07, 0.89, 0.80);
               vec3 clothShadowTint = vec3(1.04, 0.94, 0.89);
               vec3 targetShadowTint = mix(clothShadowTint, skinShadowTint, vWarmSkinOnly);
               vec3 shadowWarm = mix(vec3(1.0), targetShadowTint, inShadow * 0.85);

               // Smooth subtle offline Cycles-baked COLOR_0 crevice AO (strictly 0.84..1.0 on cloth folds, 1.0 on face/skin!)
               float smoothAo = mix(0.84, 1.0, smoothstep(0.22, 0.94, vBakedAo));
               float aoFactor = mix(mix(1.0, smoothAo, uHasBakedAo), 1.0, skinSafe);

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
               float skinRimScale = mix(1.0, 0.14, skinSafe);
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

               // Keep face skin & white armor cleanly below HDR UnrealBloomPass threshold (1.12) so faces stay crystal-sharp!
               gl_FragColor.rgb = mix(gl_FragColor.rgb, min(gl_FragColor.rgb, vec3(0.92)), skinSafe * (1.0 - vSsjHairMask));
             }
             #include <dithering_fragment>`
          );
      };
      mat.customProgramCacheKey = () => `dbz-anime-cel-v17-${fighterId}-${hasVertexColor ? 'ao' : 'noao'}`;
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
    this.capeNodes = [];
    this.swordTipNode = null;
    this.currentClip = '';
    this.lastActionSeq = -1;
    this.studioFloorY = null;
    this._cache = new Map();
    this._boneCache = new Map();
    this._elapsedSec = 0.0;

    // Pre-allocated procedural kinesthetics scratch state (zero per-frame heap allocs!)
    this._aimPitchRad = 0.0;
    this._prevSpineAimQ = new THREE.Quaternion();
    this._prevChestAimQ = new THREE.Quaternion();
    this._hasPrevAim = false;
    this._prevWingLQ = new THREE.Quaternion();
    this._prevWingRQ = new THREE.Quaternion();
    this._hasPrevWings = false;
    this._tmpAimQ = new THREE.Quaternion();
    this._tmpInvQ = new THREE.Quaternion();
    this._axisX = new THREE.Vector3(1, 0, 0);
    this._axisY = new THREE.Vector3(0, 1, 0);
    this._shudderPhase = 0.0;
    this._stretchArcTime = 0.0;
    this._armStretched = false;
  }

  setStudioFloorY(yVal) {
    this.studioFloorY = yVal;
  }

  setVisible(visible) {
    const v = Boolean(visible);
    this.root.visible = v;
    if (!v && this.contactShadow?.mesh) {
      this.contactShadow.mesh.visible = false;
    }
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
    // Piccolo Alt Costume = Unweighted Training Gi (cape hidden cleanly!)
    if (this.fighterId === 'piccolo' && this.capeNodes.length > 0) {
      for (const n of this.capeNodes) n.visible = this.altCostume === 0;
    }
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
      // Clone materials per FighterView instance so mirror matches have isolated shader uniforms & hitFlash!
      model.traverse((obj) => {
        if (obj.isMesh && obj.material) {
          obj.material = Array.isArray(obj.material)
            ? obj.material.map((m) => (m?.clone ? m.clone() : m))
            : (obj.material.clone ? obj.material.clone() : obj.material);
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
        if (mats.some((mm) => mm && typeof mm.name === 'string' && /PiccoloWeightedCape|AnimeFaceMat/i.test(mm.name))) continue;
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

      const celShaderCtrl = applyAnimeCelAndSuperSaiyanShader(model, {
        fighterId,
        rimHex: fighterId === 'cell' ? '#34d399' : (def.auraHex || '#ffb703'),
        awakenedRimHex: fighterId === 'cell' ? '#bef264' : (def.awakenedAuraHex || '#fde047'),
        modelHeight,
      });

      const animCtrl = new AAAAnimationController(THREE, model, gltf.animations || []);
      instRecord = {
        model,
        animCtrl,
        celShaderCtrl,
        boneCache,
        hairAwakenedNode,
        capeNodes,
        swordTipNode,
      };
      this._cache.set(fighterId, instRecord);
    }

    this.modelRoot = instRecord.model;
    this.animCtrl = instRecord.animCtrl;
    this.celShaderCtrl = instRecord.celShaderCtrl;
    this.hairAwakenedNode = instRecord.hairAwakenedNode;
    this.capeNodes = instRecord.capeNodes;
    this.swordTipNode = instRecord.swordTipNode;
    this._boneCache = instRecord.boneCache;
    this._aimPitchRad = 0.0;
    this._hasPrevAim = false;
    this._stretchArcTime = 0.0;
    this._armStretched = false;

    this.setAltCostume(altCostume);
    if (this.hairAwakenedNode) this.hairAwakenedNode.visible = false;
    this.celShaderCtrl?.setTransformTier?.(0);
    this.celShaderCtrl?.setSparking?.(false);
    this.celShaderCtrl?.setBossTelegraph?.(0, 0);

    this.root.add(this.modelRoot);
    this.animCtrl.play('Idle', { fadeSec: 0.05 });
    this.currentClip = 'Idle';
    this.lastActionSeq = -1;
    this.isAwakenedVisual = false;
    this.transformTierVisual = 0;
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

    // Undo previous frame's procedural spine/chest aim pitch & Cell wing flutter BEFORE mixer update so rotations never accumulate!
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

    // Post-mixer procedural kinesthetic (b): Perfect Cell dorsal Wing_L / Wing_R subtle bio-flare during flight/charge!
    if (this.fighterId === 'cell') {
      const wingL = this._boneCache.get('wingl');
      const wingR = this._boneCache.get('wingr');
      if (wingL || wingR) {
        const charging = fighterState.state === 'ki_charge' || fighterState.state === 'transform' || fighterState.state === 'beam_charge' || fighterState.sparkingActive;
        const dashing = fighterState.state === 'dragon_dash' || fighterState.state === 'dragon_pursuit' || fighterState.state === 'z_burst_flank';
        const freq = charging ? 18.0 : dashing ? 12.0 : 3.2;
        const amp = charging ? 0.14 : dashing ? 0.22 : 0.045;
        const baseFlare = dashing ? 0.18 : charging ? 0.12 : 0.03;
        const flareAngle = baseFlare + Math.sin(this._elapsedSec * freq) * amp;
        this._prevWingLQ.setFromAxisAngle(this._axisY, -flareAngle);
        this._prevWingRQ.setFromAxisAngle(this._axisY, flareAngle);
        if (wingL) wingL.quaternion.multiply(this._prevWingLQ);
        if (wingR) wingR.quaternion.multiply(this._prevWingRQ);
        this._hasPrevWings = true;
      }
    }

    const floorY = this.studioFloorY !== null ? this.studioFloorY : sampleFloorOrWaterY(zoneId, ix, iz);
    this.contactShadow.syncToActor({ x: ix, y: iy, z: iz }, floorY, 16.0);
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
