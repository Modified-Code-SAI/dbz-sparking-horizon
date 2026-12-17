/**
 * AAA Cel-Shaded 3D DBZ Fighter View Controller (Sparking! ZERO / FighterZ Shader Parity).
 *
 * Upgrades:
 *  - Supports all 6 warriors: Goku, Vegeta, Piccolo, Frieza, Teen Gohan (Base -> SSJ2 golden hair +
 *    cyan-gold bio-lightning), and Perfect Cell (Perfect -> Super Perfect golden lightning carapace).
 *  - Constant-pixel GPU-skinned Inverted-Hull Anime Ink Outline (scales cleanly with view distance
 *    so silhouettes stay razor-crisp close-up and at 40m range).
 *  - 3-Band Stepped Anime Cel-Shading + Kajiya-Kay Anisotropic Hair Sheen + Warm Shadow Tinting.
 *  - Progressive `uBattleDamage` uniform (0.0 -> 1.0 driven by missing stocks/HP) applying anime
 *    hatch scuff & scorch marks without blowing HDR bloom (strict <= 0.90 clamp on skin/white armor).
 *  - Prepared GLTF instance cache (`preloadFighter`, `preloadTeam`, `swapCachedFighter`, `setFighter`)
 *    enabling 0 ms network/parse stall on 2v2 Squad Tag-Switch!
 */

import * as THREE from 'three';
import {
  createGroundedContactShadow,
  triggerTintedHitFlash,
} from './aaa_render_kernel.mjs';
import { AAAAnimationController } from '../core/aaa_gameplay_physics_audio.mjs';
import { getFighterDef } from '../sim/fightersData.mjs';
import { sampleFloorOrWaterY } from '../sim/math3d.mjs';

function createAnimeInkOutlineMaterial(thickness = 0.0078, colorHex = 0x160e12) {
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
         vec4 outMvPos = modelViewMatrix * vec4(transformed, 1.0);
         float outDist = max(1.0, length(outMvPos.xyz));
         float constPxWidth = clamp(uOutlineWidth * (0.62 + outDist * 0.085), uOutlineWidth * 0.72, uOutlineWidth * 2.45);
         transformed += normalize(objectNormal) * constPxWidth;`
      );
  };
  mat.customProgramCacheKey = () => `dbz-anime-ink-outline-constpx-${thickness}`;
  return mat;
}

function applyAnimeCelAndSuperSaiyanShader(modelRoot, {
  fighterId = 'goku',
  rimHex = '#fbbf24',
  awakenedRimHex = '#fde047',
  modelHeight = 1.76,
} = {}) {
  const isSaiyan = fighterId === 'goku' || fighterId === 'vegeta' || fighterId === 'gohan';
  const isGohan = fighterId === 'gohan';
  const isFrieza = fighterId === 'frieza';
  const isCell = fighterId === 'cell';
  const uniformsList = [];

  modelRoot.traverse((obj) => {
    if (!obj.isMesh || !obj.material || obj.userData.isOutline || obj.userData.isVFX) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    mats.forEach((mat) => {
      if (!mat.isMeshStandardMaterial && !mat.isMeshPhysicalMaterial) return;
      mat.roughness = isFrieza ? 0.64 : isCell ? 0.56 : Math.max(0.88, mat.roughness ?? 0.88);
      mat.metalness = isFrieza ? 0.10 : isCell ? 0.14 : 0.01;

      const uAwakened = { value: 0.0 };
      const uBattleDamage = { value: 0.0 };
      const uRimColor = { value: new THREE.Color(rimHex) };
      const uAwakenedRim = { value: new THREE.Color(awakenedRimHex) };
      // Strictly above eye/browline per warrior so SSJ / SSJ2 Gold NEVER paints over brows or eyes!
      const hairMinRatio =
        fighterId === 'vegeta' ? 0.808 :
        fighterId === 'gohan' ? 0.822 :
        fighterId === 'piccolo' ? 0.935 :
        fighterId === 'frieza' ? 0.900 :
        fighterId === 'cell' ? 0.880 : 0.872;
      const uHairMinY = { value: modelHeight * hairMinRatio };
      const uIsSaiyan = { value: isSaiyan ? 1.0 : 0.0 };
      const uIsGohan = { value: isGohan ? 1.0 : 0.0 };
      const uIsFrieza = { value: isFrieza ? 1.0 : 0.0 };
      const uIsCell = { value: isCell ? 1.0 : 0.0 };
      uniformsList.push({ uAwakened, uBattleDamage, uRimColor, uAwakenedRim });

      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uAwakened = uAwakened;
        shader.uniforms.uBattleDamage = uBattleDamage;
        shader.uniforms.uRimColor = uRimColor;
        shader.uniforms.uAwakenedRim = uAwakenedRim;
        shader.uniforms.uHairMinY = uHairMinY;
        shader.uniforms.uIsSaiyan = uIsSaiyan;
        shader.uniforms.uIsGohan = uIsGohan;
        shader.uniforms.uIsFrieza = uIsFrieza;
        shader.uniforms.uIsCell = uIsCell;

        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
             varying float vLocalPosY;
             varying vec3 vLocalPos3;`
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
             vLocalPosY = position.y;
             vLocalPos3 = position;`
          );

        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
             varying float vLocalPosY;
             varying vec3 vLocalPos3;
             uniform float uAwakened;
             uniform float uBattleDamage;
             uniform vec3 uRimColor;
             uniform vec3 uAwakenedRim;
             uniform float uHairMinY;
             uniform float uIsSaiyan;
             uniform float uIsGohan;
             uniform float uIsFrieza;
             uniform float uIsCell;

             float dbzDmgHash(vec2 p) {
               p = fract(p * vec2(127.1, 311.7));
               p += dot(p, p + 34.5);
               return fract(p.x * p.y);
             }
             float dbzDmgNoise(vec2 p) {
               vec2 i = floor(p);
               vec2 f = fract(p);
               f = f * f * (3.0 - 2.0 * f);
               return mix(
                 mix(dbzDmgHash(i), dbzDmgHash(i + vec2(1.0, 0.0)), f.x),
                 mix(dbzDmgHash(i + vec2(0.0, 1.0)), dbzDmgHash(i + vec2(1.0, 1.0)), f.x),
                 f.y
               );
             }`
          )
          // 1. Vibrant anime albedo contrast + SSJ/SSJ2 Golden Hair + Golden Frieza / Super Perfect Cell + Battle Damage Scuffs!
          .replace(
            '#include <map_fragment>',
            `#include <map_fragment>
             float vUnlitSkinMask = 0.0;
             float vSsjHairMask = 0.0;
             float vHairRegion = 0.0;
             {
               float luma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
               float maxA = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
               float minA = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
               float satA = (maxA - minA) / max(maxA, 0.001);
               float warmSkin = smoothstep(0.06, 0.16, diffuseColor.r)
                 * smoothstep(0.95, 1.08, diffuseColor.r / max(diffuseColor.g, 0.01))
                 * (1.0 - smoothstep(0.46, 0.64, satA))
                 * (1.0 - smoothstep(2.6, 3.6, diffuseColor.r / max(diffuseColor.b, 0.01)));
               float whiteArmor = smoothstep(0.40, 0.58, minA) * (1.0 - smoothstep(0.22, 0.38, satA));
               vUnlitSkinMask = clamp(max(warmSkin, whiteArmor), 0.0, 1.0);

               diffuseColor.rgb = max(vec3(0.0), mix(vec3(luma), diffuseColor.rgb, 1.20));
               diffuseColor.rgb = pow(max(diffuseColor.rgb, vec3(0.0001)), vec3(1.05)) * 1.02;

               float headMask = smoothstep(uHairMinY - 0.04, uHairMinY + 0.05, vLocalPosY);
               float darkHairMask = smoothstep(0.16, 0.035, luma);
               vHairRegion = headMask * darkHairMask * uIsSaiyan;

               // SUPER SAIYAN / SSJ2 GOHAN GOLDEN HAIR TRANSFORM
               if (uAwakened > 0.01 && uIsSaiyan > 0.5) {
                 float ssjMask = headMask * darkHairMask * uAwakened;
                 vSsjHairMask = ssjMask;
                 vec3 ssjGold = uIsGohan > 0.5
                   ? mix(vec3(0.95, 0.72, 0.08), vec3(1.0, 0.96, 0.42), smoothstep(0.0, 0.10, luma))
                   : mix(vec3(0.92, 0.62, 0.05), vec3(1.0, 0.91, 0.28), smoothstep(0.0, 0.10, luma));
                 diffuseColor.rgb = mix(diffuseColor.rgb, ssjGold, ssjMask);
               }
               // 100% FULL POWER FRIEZA OVERDRIVE
               if (uAwakened > 0.01 && uIsFrieza > 0.5) {
                 float whiteBody = smoothstep(0.32, 0.68, luma);
                 vec3 fullPowerSheen = mix(diffuseColor.rgb * 1.12, vec3(1.0, 0.90, 0.96), 0.28);
                 diffuseColor.rgb = mix(diffuseColor.rgb, fullPowerSheen, whiteBody * uAwakened * 0.72);
               }
               // SUPER PERFECT CELL BIO-CARAPACE SURGE (vibrant emerald-gold energy tint!)
               if (uAwakened > 0.01 && uIsCell > 0.5) {
                 float greenArmor = smoothstep(0.06, 0.22, diffuseColor.g - diffuseColor.r * 0.7);
                 vec3 superCellGlow = mix(diffuseColor.rgb * 1.10, vec3(0.74, 0.96, 0.28), 0.26);
                 diffuseColor.rgb = mix(diffuseColor.rgb, superCellGlow, greenArmor * uAwakened * 0.65);
               }

               // Progressive Anime Battle-Damage Scuffs & Scorch Hatch Marks (uBattleDamage 0 -> 1)
               if (uBattleDamage > 0.02) {
                 vec2 dmgCoord = vec2(vLocalPos3.x * 7.5 + vLocalPos3.z * 5.2, vLocalPos3.y * 6.8);
                 float patchN = dbzDmgNoise(dmgCoord * 0.85);
                 float scorch = smoothstep(0.68 - uBattleDamage * 0.36, 0.84 - uBattleDamage * 0.22, patchN);
                 // Diagonal manga scuff-hatch scratches inside damaged patches
                 float hatchA = smoothstep(0.72, 0.94, abs(sin((dmgCoord.x * 4.8 + dmgCoord.y * 5.6) * 3.14159)));
                 float hatchB = smoothstep(0.76, 0.95, abs(sin((dmgCoord.x * 3.4 - dmgCoord.y * 6.2) * 3.14159)));
                 float scuffLines = max(hatchA, hatchB * 0.75) * scorch;
                 // Keep eye/mouth center clean by softening battle-damage weight on upper face
                 float faceSoft = 1.0 - smoothstep(uHairMinY - 0.14, uHairMinY - 0.02, vLocalPosY) * 0.55;
                 float dmgAmt = clamp((scorch * 0.32 + scuffLines * 0.42) * uBattleDamage * faceSoft, 0.0, 0.62);
                 vec3 sootTint = mix(vec3(0.18, 0.13, 0.12), vec3(0.28, 0.16, 0.14), vUnlitSkinMask);
                 diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * sootTint, dmgAmt);
               }
             }`
          )
          // 2. Stepped 3-Band Anime Cel-Shading + Kajiya-Kay Hair Sheen + Warm Rim + Safe <= 0.90 Skin/Armor Clamp!
          .replace(
            '#include <dithering_fragment>',
            `{
               vec3 Nv = normalize(normal);
               vec3 Vv = normalize(vViewPosition);
               float ndv = clamp(dot(Nv, Vv), 0.0, 1.0);
               float rim = pow(1.0 - ndv, 2.85);

               float faceZone = smoothstep(uHairMinY - 0.12, uHairMinY - 0.03, vLocalPosY);
               float lumOut = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
               float celBand = mix(0.72, 1.0, smoothstep(0.09, 0.22, lumOut)) * mix(0.94, 1.09, smoothstep(0.36, 0.52, lumOut));
               celBand = mix(celBand, max(celBand, 0.88), faceZone * 0.85);
               vec3 shadowWarm = mix(vec3(1.08, 0.95, 0.87), vec3(1.0), smoothstep(0.08, 0.34, lumOut));
               gl_FragColor.rgb *= celBand * shadowWarm;

               // Kajiya-Kay Anisotropic Hair Sheen Halo on spiky Saiyan hair (Base & Super Saiyan / SSJ2!)
               if (vHairRegion > 0.05 || vSsjHairMask > 0.05) {
                 vec3 hairBitangent = normalize(vec3(0.0, 1.0, 0.0) - Nv * Nv.y + vec3(0.0001, 0.0, 0.0));
                 vec3 keyDirV = normalize(vec3(0.38, 0.76, 0.52));
                 vec3 halfV = normalize(keyDirV + Vv);
                 float shift = (sin(vLocalPos3.x * 38.0 + vLocalPos3.z * 32.0) * 0.18);
                 vec3 shiftedT = normalize(hairBitangent + Nv * shift);
                 float tdoth = dot(shiftedT, halfV);
                 float sinTH = sqrt(max(0.0, 1.0 - tdoth * tdoth));
                 float kkSpec = pow(sinTH, 26.0) * smoothstep(0.10, 0.45, dot(Nv, keyDirV) + 0.35);
                 float kkBand = smoothstep(0.28, 0.58, kkSpec);
                 vec3 sheenCol = vSsjHairMask > 0.05
                   ? vec3(1.0, 0.96, 0.62)
                   : vec3(0.68, 0.78, 0.95);
                 float hairMask = max(vHairRegion, vSsjHairMask);
                 gl_FragColor.rgb += sheenCol * kkBand * hairMask * mix(0.18, 0.30, uAwakened);
               }

               // Screen-Space Inner Anime Ink Creases — 100% DISABLED on skin & face regions!
               float curv = length(fwidth(Nv));
               float skinSafe = clamp(max(vUnlitSkinMask, faceZone), 0.0, 1.0);
               float clothOnly = 1.0 - skinSafe;
               float innerInk = smoothstep(0.24, 0.52, curv) * (1.0 - uAwakened * 0.35) * clothOnly;
               gl_FragColor.rgb *= (1.0 - innerInk * 0.46);

               // Crisp anime Fresnel rim highlight (Gohan SSJ2 cyan-gold accent & Super Perfect Cell golden-lime!)
               vec3 activeRimCol = mix(uRimColor, uAwakenedRim, uAwakened);
               if (uAwakened > 0.01 && uIsGohan > 0.5) {
                 activeRimCol = mix(vec3(0.99, 0.88, 0.28), vec3(0.40, 0.92, 1.0), 0.36);
               } else if (uAwakened > 0.01 && uIsCell > 0.5) {
                 activeRimCol = mix(vec3(0.98, 0.88, 0.24), vec3(0.64, 0.92, 0.22), 0.42);
               }
               float skinRimScale = mix(1.0, 0.12, skinSafe);
               float rimBoost = mix(0.19, 0.44, uAwakened) * skinRimScale;
               gl_FragColor.rgb += activeRimCol * rim * rimBoost;

               // Radiant golden shine STRICTLY on Super Saiyan / SSJ2 hair spikes
               if (uAwakened > 0.01 && uIsSaiyan > 0.5) {
                 gl_FragColor.rgb += vec3(0.95, 0.76, 0.14) * vSsjHairMask * (0.12 + rim * 0.28);
               }

               // Keep face skin & white Saiyan/Frieza/Cell armor strictly <= 0.90 so HDR bloom NEVER washes out!
               gl_FragColor.rgb = mix(gl_FragColor.rgb, min(gl_FragColor.rgb, vec3(0.90)), skinSafe * (1.0 - vSsjHairMask));
             }
             #include <dithering_fragment>`
          );
      };
      mat.customProgramCacheKey = () => `dbz-anime-cel-ssj-v2-${fighterId}`;
      mat.needsUpdate = true;
    });
  });

  return {
    setAwakened(val) {
      const f = val ? 1.0 : 0.0;
      for (const u of uniformsList) u.uAwakened.value = f;
    },
    setBattleDamage(val01) {
      const d = Math.max(0.0, Math.min(1.0, Number.isFinite(val01) ? val01 : 0.0));
      for (const u of uniformsList) u.uBattleDamage.value = d;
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

const CLIP_FALLBACKS = {
  Meteor_Ultimate: 'Beam_Fire',
  Meteor_Charge: 'Beam_Charge',
  Super_Perception: 'Sonic_Sway_Weave',
  Tag_Switch_In: 'DragonDash',
  Lift_Strike: 'Heavy_Up_Kick',
  Rolling_Hammer: 'Rush_5_SpinKick',
  Ground_Slash: 'Heavy_Down_Spike',
  Wall_Splat: 'Wall_Slam_Pin',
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
    this.isAwakenedVisual = false;
    this.battleDamage01 = 0.0;
    this.currentClip = '';
    this.lastActionSeq = -1;
    this.studioFloorY = null;

    // Prepared internal template cache -> 0 ms network/parse/shader stall on 2v2 Tag-Switch!
    this._cache = new Map();
    this._preparedCache = new Map();
    this._loadPromises = new Map();
    this._boneCache = new Map();

    // Pre-allocated procedural kinesthetics scratch state (zero per-frame heap allocs!)
    this._aimPitchRad = 0.0;
    this._prevSpineAimQ = new THREE.Quaternion();
    this._prevChestAimQ = new THREE.Quaternion();
    this._hasPrevAim = false;
    this._tmpAimQ = new THREE.Quaternion();
    this._tmpInvQ = new THREE.Quaternion();
    this._axisX = new THREE.Vector3(1, 0, 0);
    this._shudderPhase = 0.0;
    this._stretchArcTime = 0.0;
    this._armStretched = false;
  }

  setStudioFloorY(yVal) {
    this.studioFloorY = yVal;
  }

  setBattleDamage(val01) {
    const clamped = Math.max(0.0, Math.min(1.0, Number.isFinite(val01) ? val01 : 0.0));
    if (Math.abs(clamped - this.battleDamage01) > 0.005) {
      this.battleDamage01 = clamped;
      if (this.celShaderCtrl) {
        this.celShaderCtrl.setBattleDamage(clamped);
      }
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

  async _loadAndPrepare(fighterId) {
    if (this._preparedCache.has(fighterId)) {
      return this._preparedCache.get(fighterId);
    }
    if (this._loadPromises.has(fighterId)) {
      return this._loadPromises.get(fighterId);
    }

    const promise = (async () => {
      const def = getFighterDef(fighterId);
      let gltf = this._cache.get(fighterId);
      if (!gltf) {
        try {
          gltf = await this.gltfLoader.loadAsync(def.modelPath);
        } catch (err) {
          // Graceful fallback to Goku if a brand-new fighter GLB is still being forged
          if (fighterId !== 'goku') {
            const fallbackDef = getFighterDef('goku');
            gltf = await this.gltfLoader.loadAsync(fallbackDef.modelPath);
          } else {
            throw err;
          }
        }
        this._cache.set(fighterId, gltf);
      }

      const model = gltf.scene;
      let hairAwakenedNode = null;
      const boneCache = new Map();

      const box = new THREE.Box3().setFromObject(model);
      const modelHeight = Math.max(1.2, box.max.y - box.min.y);

      const outlineMat = createAnimeInkOutlineMaterial(0.0078, 0x160e12);
      const bodyMeshes = [];
      model.traverse((obj) => {
        if (obj.isBone) {
          const key = normalizeBoneName(obj.name);
          if (key && !boneCache.has(key)) {
            boneCache.set(key, obj);
          }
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
      ];
      for (const [alias, src] of boneAliases) {
        if (!boneCache.has(alias) && boneCache.has(src)) {
          boneCache.set(alias, boneCache.get(src));
        }
      }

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
        rimHex: def.auraHex || '#ffb703',
        awakenedRimHex: def.awakenedAuraHex || '#fde047',
        modelHeight,
      });

      const animCtrl = new AAAAnimationController(THREE, model, gltf.animations || []);
      const prepared = { fighterId, model, animCtrl, celShaderCtrl, hairAwakenedNode, boneCache };
      this._preparedCache.set(fighterId, prepared);
      return prepared;
    })();

    this._loadPromises.set(fighterId, promise);
    try {
      return await promise;
    } finally {
      this._loadPromises.delete(fighterId);
    }
  }

  _activatePrepared(prepared) {
    if (!prepared) return;
    if (this.modelRoot && this.modelRoot !== prepared.model) {
      this._resetProceduralBones();
      this.root.remove(this.modelRoot);
    }
    this.fighterId = prepared.fighterId;
    this.modelRoot = prepared.model;
    this.animCtrl = prepared.animCtrl;
    this.celShaderCtrl = prepared.celShaderCtrl;
    this.hairAwakenedNode = prepared.hairAwakenedNode;
    this._boneCache = prepared.boneCache;

    this._aimPitchRad = 0.0;
    this._hasPrevAim = false;
    this._stretchArcTime = 0.0;
    this._armStretched = false;

    if (this.modelRoot.parent !== this.root) {
      this.root.add(this.modelRoot);
    }
    this.animCtrl.play('Idle', { fadeSec: 0.04 });
    this.currentClip = 'Idle';
    this.lastActionSeq = -1;
    this.isAwakenedVisual = false;
    this.battleDamage01 = 0.0;
    if (this.hairAwakenedNode) this.hairAwakenedNode.visible = false;
    if (this.celShaderCtrl) {
      this.celShaderCtrl.setAwakened(false);
      this.celShaderCtrl.setBattleDamage(0.0);
    }
  }

  /** Preload & pre-compile a fighter into the internal cache for 0 ms 2v2 Tag-Switch! */
  async preloadFighter(fighterId) {
    if (!fighterId) return null;
    return this._loadAndPrepare(fighterId);
  }

  /** Preload an array of fighters (e.g., 2v2 lead + bench partner) in parallel */
  async preloadTeam(fighterIds = []) {
    const unique = Array.from(new Set(fighterIds.filter(Boolean)));
    await Promise.all(unique.map((id) => this.preloadFighter(id)));
  }

  /**
   * Synchronous 0 ms Tag-Switch swap using the prepared GLTF template cache!
   * Returns `true` if swapped immediately with 0 ms stall, or `false` if not yet cached.
   */
  swapCachedFighter(fighterId) {
    if (!fighterId) return false;
    if (this.fighterId === fighterId && this.modelRoot) return true;
    const prepared = this._preparedCache.get(fighterId);
    if (!prepared) return false;
    this._activatePrepared(prepared);
    return true;
  }

  async setFighter(fighterId) {
    if (this.fighterId === fighterId && this.modelRoot) return;
    if (this.swapCachedFighter(fighterId)) return;
    const prepared = await this._loadAndPrepare(fighterId);
    this._activatePrepared(prepared);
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

  triggerHitFlash() {
    if (this.modelRoot) {
      triggerTintedHitFlash(this.modelRoot, { tintHex: 0xffd28a, intensity: 0.30, durationMs: 95 });
    }
  }

  syncFromSim(fighterState, alpha, dt, zoneId = 'wasteland', rivalPos = null) {
    if (!fighterState) return;

    // Seamless 0 ms auto-swap if 2v2 Tag-Switch changed fighterState.fighterId!
    if (fighterState.fighterId && fighterState.fighterId !== this.fighterId) {
      if (!this.swapCachedFighter(fighterState.fighterId)) {
        this.setFighter(fighterState.fighterId).catch(() => {});
      }
    }
    if (!this.modelRoot) return;

    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const ix = fighterState.prevPos.x + (fighterState.pos.x - fighterState.prevPos.x) * alpha;
    const iy = fighterState.prevPos.y + (fighterState.pos.y - fighterState.prevPos.y) * alpha;
    const iz = fighterState.prevPos.z + (fighterState.pos.z - fighterState.prevPos.z) * alpha;

    // Victim hitstop/impact micro-shudder during fresh damage
    let shudderX = 0.0;
    let shudderZ = 0.0;
    const isFreshVictim =
      (fighterState.state === 'hitstun' || fighterState.state === 'wall_slam' || fighterState.state === 'wall_splat') &&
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

    // Super Saiyan / SSJ2 / Super Perfect Cell / 100% Frieza Awakening shift
    if (Boolean(fighterState.isAwakened) !== this.isAwakenedVisual) {
      this.isAwakenedVisual = Boolean(fighterState.isAwakened);
      if (this.hairAwakenedNode) {
        this.hairAwakenedNode.visible = this.isAwakenedVisual;
      }
      if (this.celShaderCtrl) {
        this.celShaderCtrl.setAwakened(this.isAwakenedVisual);
      }
    }

    // Progressive uBattleDamage (0.0 -> 1.0 driven by missing stocks & HP!)
    const maxStocks = Math.max(1, fighterState.maxHpStocks || 1);
    const curStocks = Math.max(0, fighterState.hpStocks ?? maxStocks);
    const hpRatio = Math.max(0.0, Math.min(1.0, (fighterState.hp ?? 1000) / Math.max(1, fighterState.maxHp || 1000)));
    const totalVitality = curStocks > 0 ? ((curStocks - 1) + hpRatio) / maxStocks : 0.0;
    const targetDamage = Math.max(0.0, Math.min(1.0, (1.0 - totalVitality) * 1.18 - 0.14));
    this.setBattleDamage(targetDamage);

    // Undo previous frame's procedural spine/chest aim pitch BEFORE mixer update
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

    const rawClip = fighterState.animClip || 'Idle';
    const targetClip = this.animCtrl?.actions?.has(rawClip)
      ? rawClip
      : (CLIP_FALLBACKS[rawClip] || rawClip);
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

    // Post-mixer procedural kinesthetic: 3D aerial spine/chest aim pitch (±0.38 rad)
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

    // Post-mixer procedural kinesthetic: Piccolo Demon Stretch-Arm ForeArm Y-scale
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

    const floorY = this.studioFloorY !== null ? this.studioFloorY : sampleFloorOrWaterY(zoneId, ix, iz);
    this.contactShadow.syncToActor({ x: ix, y: iy, z: iz }, floorY, 16.0);
  }
}
