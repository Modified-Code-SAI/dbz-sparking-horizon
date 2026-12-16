/**
 * AAA Cel-Shaded 3D DBZ Fighter View Controller (Sparking! ZERO / FighterZ Shader Parity).
 *
 * Upgrades:
 *  - True GPU-skinned Inverted-Hull Anime Ink Outline mesh (shares exact Skeleton & bindMatrix
 *    so dark ink silhouettes around spiky hair, muscles, gi folds, and Frieza's tail deform cleanly
 *    across all 14 animations at zero CPU overhead!)
 *  - 3-Band Stepped Anime Cel-Shading + Warm Shadow Tinting + Crisp Golden/Aura Rim Shader
 *    (`onBeforeCompile`) eliminating muddy smooth Lambert 3D clay shading!
 *  - Dynamic Super Saiyan Golden Hair & Golden Frieza Shader: shifts dark hair spikes above
 *    chin height into blazing radiant Super Saiyan Gold (#fde047 / #f59e0b) upon Awakening
 *    while keeping face, skin, and costume crisp and unwashed!
 *  - Smooth 14-clip `AAAAnimationController` playback + grounded altitude-aware contact shadow.
 */

import * as THREE from 'three';
import {
  createGroundedContactShadow,
  triggerTintedHitFlash,
} from './aaa_render_kernel.mjs';
import { AAAAnimationController } from '../core/aaa_gameplay_physics_audio.mjs';
import { getFighterDef } from '../sim/fightersData.mjs';
import { sampleFloorOrWaterY } from '../sim/math3d.mjs';

function createAnimeInkOutlineMaterial(thickness = 0.0085, colorHex = 0x160e12) {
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
         transformed += normalize(objectNormal) * uOutlineWidth;`
      );
  };
  mat.customProgramCacheKey = () => `dbz-anime-ink-outline-${thickness}`;
  return mat;
}

function applyAnimeCelAndSuperSaiyanShader(modelRoot, {
  fighterId = 'goku',
  rimHex = '#fbbf24',
  awakenedRimHex = '#fde047',
  modelHeight = 1.76,
} = {}) {
  const isSaiyan = fighterId === 'goku' || fighterId === 'vegeta';
  const isFrieza = fighterId === 'frieza';
  const uniformsList = [];

  modelRoot.traverse((obj) => {
    if (!obj.isMesh || !obj.material || obj.userData.isOutline || obj.userData.isVFX) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    mats.forEach((mat) => {
      if (!mat.isMeshStandardMaterial && !mat.isMeshPhysicalMaterial) return;
      mat.roughness = isFrieza ? 0.64 : Math.max(0.88, mat.roughness ?? 0.88);
      mat.metalness = isFrieza ? 0.10 : 0.01;

      const uAwakened = { value: 0.0 };
      const uRimColor = { value: new THREE.Color(rimHex) };
      const uAwakenedRim = { value: new THREE.Color(awakenedRimHex) };
      // Strictly above eye/browline (matched to exact probed forehead height per warrior!) so SSJ Gold NEVER paints over brows or eyes!
      const hairMinRatio =
        fighterId === 'vegeta' ? 0.808 :
        fighterId === 'piccolo' ? 0.935 :
        fighterId === 'frieza' ? 0.900 : 0.872;
      const uHairMinY = { value: modelHeight * hairMinRatio };
      const uIsSaiyan = { value: isSaiyan ? 1.0 : 0.0 };
      const uIsFrieza = { value: isFrieza ? 1.0 : 0.0 };
      uniformsList.push({ uAwakened, uRimColor, uAwakenedRim });

      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uAwakened = uAwakened;
        shader.uniforms.uRimColor = uRimColor;
        shader.uniforms.uAwakenedRim = uAwakenedRim;
        shader.uniforms.uHairMinY = uHairMinY;
        shader.uniforms.uIsSaiyan = uIsSaiyan;
        shader.uniforms.uIsFrieza = uIsFrieza;

        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
             varying float vLocalPosY;`
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
             vLocalPosY = position.y;`
          );

        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
             varying float vLocalPosY;
             uniform float uAwakened;
             uniform vec3 uRimColor;
             uniform vec3 uAwakenedRim;
             uniform float uHairMinY;
             uniform float uIsSaiyan;
             uniform float uIsFrieza;`
          )
          // 1. Vibrant anime albedo contrast + Super Saiyan Golden Hair / Golden Frieza color shift + unlit Skin Mask!
          .replace(
            '#include <map_fragment>',
            `#include <map_fragment>
             float vUnlitSkinMask = 0.0;
             float vSsjHairMask = 0.0;
             {
               float luma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
               float maxA = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
               float minA = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
               float satA = (maxA - minA) / max(maxA, 0.001);
               // Identify warm skin, pale neck/arm highlights & Frieza white armor BEFORE lighting shadows darken it
               float warmSkin = smoothstep(0.06, 0.16, diffuseColor.r)
                 * smoothstep(0.95, 1.08, diffuseColor.r / max(diffuseColor.g, 0.01))
                 * (1.0 - smoothstep(0.46, 0.64, satA))
                 * (1.0 - smoothstep(2.6, 3.6, diffuseColor.r / max(diffuseColor.b, 0.01)));
               float whiteArmor = smoothstep(0.40, 0.58, minA) * (1.0 - smoothstep(0.22, 0.38, satA));
               vUnlitSkinMask = clamp(max(warmSkin, whiteArmor), 0.0, 1.0);

               // Crisp anime color saturation & dark-line contrast (keeps eyes, brows & ink creases razor-sharp!)
               diffuseColor.rgb = max(vec3(0.0), mix(vec3(luma), diffuseColor.rgb, 1.20));
               diffuseColor.rgb = pow(max(diffuseColor.rgb, vec3(0.0001)), vec3(1.05)) * 1.02;

               // SUPER SAIYAN GOLDEN HAIR TRANSFORM: turns dark hair spikes above chin height blazing gold!
               if (uAwakened > 0.01 && uIsSaiyan > 0.5) {
                 float headMask = smoothstep(uHairMinY - 0.04, uHairMinY + 0.05, vLocalPosY);
                 float darkHairMask = smoothstep(0.14, 0.035, luma);
                 float ssjMask = headMask * darkHairMask * uAwakened;
                 vSsjHairMask = ssjMask;
                 vec3 ssjGold = mix(vec3(0.92, 0.62, 0.05), vec3(1.0, 0.91, 0.28), smoothstep(0.0, 0.10, luma));
                 diffuseColor.rgb = mix(diffuseColor.rgb, ssjGold, ssjMask);
               }
               // CLASSIC DBZ 100% FULL POWER FRIEZA OVERDRIVE (pearl bio-armor + crimson-violet power surge!)
               if (uAwakened > 0.01 && uIsFrieza > 0.5) {
                 float whiteBody = smoothstep(0.32, 0.68, luma);
                 vec3 fullPowerSheen = mix(diffuseColor.rgb * 1.12, vec3(1.0, 0.90, 0.96), 0.28);
                 diffuseColor.rgb = mix(diffuseColor.rgb, fullPowerSheen, whiteBody * uAwakened * 0.72);
               }
             }`
          )
          // 2. Stepped 3-Band Anime Cel-Shading + Warm Rim Light + Clean Cloth-Only Ink Creases (ZERO screen-door moire!)
          .replace(
            '#include <dithering_fragment>',
            `{
               vec3 Nv = normalize(normal);
               vec3 Vv = normalize(vViewPosition);
               float ndv = clamp(dot(Nv, Vv), 0.0, 1.0);
               float rim = pow(1.0 - ndv, 2.85);

               // Quantize lighting gently toward crisp anime cel-shaded tonal bands + ArcSys soft convex face shadow floor!
               float faceZone = smoothstep(uHairMinY - 0.12, uHairMinY - 0.03, vLocalPosY);
               float lumOut = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
               float celBand = mix(0.72, 1.0, smoothstep(0.09, 0.22, lumOut)) * mix(0.94, 1.09, smoothstep(0.36, 0.52, lumOut));
               celBand = mix(celBand, max(celBand, 0.88), faceZone * 0.85);
               // Warm anime shadow tint (terracotta/peach warmth instead of muddy gray shadows)
               vec3 shadowWarm = mix(vec3(1.08, 0.95, 0.87), vec3(1.0), smoothstep(0.08, 0.34, lumOut));
               gl_FragColor.rgb *= celBand * shadowWarm;

               // Screen-Space Inner Anime Ink Creases — 100% DISABLED on ALL lit & shaded skin and face regions!
               float curv = length(fwidth(Nv));
               float skinSafe = clamp(max(vUnlitSkinMask, faceZone), 0.0, 1.0);
               float clothOnly = 1.0 - skinSafe;
               float innerInk = smoothstep(0.24, 0.52, curv) * (1.0 - uAwakened * 0.35) * clothOnly;
               gl_FragColor.rgb *= (1.0 - innerInk * 0.46);

               // Crisp anime Fresnel rim highlight (ALWAYS clamped on skin/face/white armor even when Awakened so face NEVER blows out!)
               vec3 activeRimCol = mix(uRimColor, uAwakenedRim, uAwakened);
               float skinRimScale = mix(1.0, 0.12, skinSafe);
               float rimBoost = mix(0.19, 0.44, uAwakened) * skinRimScale;
               gl_FragColor.rgb += activeRimCol * rim * rimBoost;

               // Radiant golden shine STRICTLY on Super Saiyan hair spikes (ZERO yellow emission on face/forehead/eyes!)
               if (uAwakened > 0.01 && uIsSaiyan > 0.5) {
                 gl_FragColor.rgb += vec3(0.95, 0.76, 0.14) * vSsjHairMask * (0.12 + rim * 0.28);
               }

               // Keep face skin & white Saiyan/Frieza armor below HDR UnrealBloomPass threshold (1.08) so features stay razor-crisp!
               gl_FragColor.rgb = mix(gl_FragColor.rgb, min(gl_FragColor.rgb, vec3(0.90)), skinSafe * (1.0 - vSsjHairMask));
             }
             #include <dithering_fragment>`
          );
      };
      mat.customProgramCacheKey = () => `dbz-anime-cel-ssj-${fighterId}`;
      mat.needsUpdate = true;
    });
  });

  return {
    setAwakened(val) {
      const f = val ? 1.0 : 0.0;
      for (const u of uniformsList) u.uAwakened.value = f;
    },
  };
}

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
    this.currentClip = '';
    this.lastActionSeq = -1;
    this.studioFloorY = null;
    this._cache = new Map();
  }

  setStudioFloorY(yVal) {
    this.studioFloorY = yVal;
  }

  getBoneWorldPos(boneName) {
    if (!this.modelRoot) return null;
    this.root.updateMatrixWorld(true);
    // Normalize dots/underscores/spaces because Three.js GLTFLoader sanitizes "Hand.L" -> "HandL"!
    const norm = (s) => String(s || '').replace(/[._\s-]/g, '').toLowerCase();
    const target = norm(boneName);
    let found = null;
    this.modelRoot.traverse((obj) => {
      if (found) return;
      if (obj.isBone && norm(obj.name) === target) {
        found = new THREE.Vector3();
        obj.getWorldPosition(found);
      }
    });
    return found;
  }

  async setFighter(fighterId) {
    if (this.fighterId === fighterId && this.modelRoot) return;
    this.fighterId = fighterId;
    const def = getFighterDef(fighterId);

    if (this.modelRoot) {
      this.root.remove(this.modelRoot);
      this.modelRoot = null;
    }

    let gltf = this._cache.get(fighterId);
    if (!gltf) {
      gltf = await this.gltfLoader.loadAsync(def.modelPath);
      this._cache.set(fighterId, gltf);
    }

    const model = gltf.scene;
    this.modelRoot = model;
    this.hairAwakenedNode = null;

    // Measure actual metric height for accurate Super Saiyan hair threshold
    const box = new THREE.Box3().setFromObject(model);
    const modelHeight = Math.max(1.2, box.max.y - box.min.y);

    // Attach GPU-skinned Inverted-Hull Anime Ink Outline meshes to every fighter body mesh!
    const outlineMat = createAnimeInkOutlineMaterial(0.0078, 0x160e12);
    const bodyMeshes = [];
    model.traverse((obj) => {
      if (obj.isMesh && !obj.userData.isOutline) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.frustumCulled = false;
        bodyMeshes.push(obj);
        if (obj.name === 'Hair_Awakened' || obj.name.includes('AwakenedHair')) {
          this.hairAwakenedNode = obj;
          obj.visible = false;
        }
      }
    });

    for (const m of bodyMeshes) {
      if (m.userData._hasOutline) continue;
      // Skip inverted-hull dark outline on thin double-sided PiccoloWeightedCapeMat AND flush AnimeFaceMat patches so ZERO black borders poke across capes or cheeks!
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
      outline.userData.isVFX = true; // Excluded from primitive checks
      if (m.parent) {
        outline.position.copy(m.position);
        outline.quaternion.copy(m.quaternion);
        outline.scale.copy(m.scale);
        m.parent.add(outline);
      }
    }

    this.celShaderCtrl = applyAnimeCelAndSuperSaiyanShader(model, {
      fighterId,
      rimHex: def.auraHex || '#ffb703',
      awakenedRimHex: def.awakenedAuraHex || '#fde047',
      modelHeight,
    });

    this.root.add(model);
    this.animCtrl = new AAAAnimationController(THREE, model, gltf.animations || []);
    this.animCtrl.play('Idle', { fadeSec: 0.05 });
    this.currentClip = 'Idle';
    this.lastActionSeq = -1;
    this.isAwakenedVisual = false;
  }

  triggerHitFlash() {
    if (this.modelRoot) {
      triggerTintedHitFlash(this.modelRoot, { tintHex: 0xffd28a, intensity: 0.30, durationMs: 95 });
    }
  }

  syncFromSim(fighterState, alpha, dt, zoneId = 'wasteland') {
    if (!fighterState || !this.modelRoot) return;

    const ix = fighterState.prevPos.x + (fighterState.pos.x - fighterState.prevPos.x) * alpha;
    const iy = fighterState.prevPos.y + (fighterState.pos.y - fighterState.prevPos.y) * alpha;
    const iz = fighterState.prevPos.z + (fighterState.pos.z - fighterState.prevPos.z) * alpha;

    this.root.position.set(ix, iy, iz);
    this.root.rotation.set(fighterState.pitchTilt * 0.55, fighterState.yaw, fighterState.bankRoll * 0.45, 'YXZ');

    // Super Saiyan / Golden Awakening visual shift via dedicated GPU shader (crisp golden hair + golden rim!)
    if (fighterState.isAwakened !== this.isAwakenedVisual) {
      this.isAwakenedVisual = fighterState.isAwakened;
      if (this.hairAwakenedNode) {
        this.hairAwakenedNode.visible = this.isAwakenedVisual;
      }
      if (this.celShaderCtrl) {
        this.celShaderCtrl.setAwakened(this.isAwakenedVisual);
      }
    }

    if (this.animCtrl) {
      const targetClip = fighterState.animClip || 'Idle';
      const seq = Number.isFinite(fighterState.actionSeq) ? fighterState.actionSeq : -1;
      const seqChanged = seq >= 0 && seq !== this.lastActionSeq;
      if (targetClip !== this.currentClip || seqChanged) {
        const isStrike =
          targetClip === 'Attack_Jab' ||
          targetClip === 'Rush_2_Cross' ||
          targetClip === 'Rush_3_Kick' ||
          targetClip === 'Rush_4_KneeBarrage' ||
          targetClip === 'Rush_5_SpinKick' ||
          targetClip === 'Attack_Heavy' ||
          targetClip === 'Heavy_Up_Kick' ||
          targetClip === 'ZVanish_Strike' ||
          targetClip === 'Ki_Blast_L' ||
          targetClip === 'Ki_Blast_R' ||
          targetClip === 'DeathBeam_Pose' ||
          targetClip === 'Beam_Charge' ||
          targetClip === 'Beam_Fire' ||
          targetClip === 'Transform_Awaken' ||
          targetClip === 'Special_Cast';
        const isClampedAbility =
          targetClip === 'Beam_Charge' ||
          targetClip === 'Beam_Fire' ||
          targetClip === 'Transform_Awaken' ||
          targetClip === 'Special_Cast' ||
          targetClip === 'Rush_5_SpinKick';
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
          ZVanish_Strike: 1.75,
          Ki_Blast_L: 2.35,
          Ki_Blast_R: 2.35,
          DeathBeam_Pose: 2.35,
        };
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

    const floorY = this.studioFloorY !== null ? this.studioFloorY : sampleFloorOrWaterY(zoneId, ix, iz);
    this.contactShadow.syncToActor({ x: ix, y: iy, z: iz }, floorY, 16.0);
  }
}
