/**
 * True Third-Person Over-The-Shoulder 3D Lock-On DBZ Battle Camera (v17.0 AAA Evolution)
 * (Inspired by Dragon Ball: Sparking! ZERO, Dragon Ball FighterZ & Budokai Tenkaichi 3).
 *
 * Features:
 *  - Live 3D Menu Camera Choreography presets:
 *      'title_attract' | 'hub_showcase' | 'faceoff' | 'saga_timeline' | 'shenron_altar'
 *  - Skippable 5.0s Dramatic Intro Face-Off & 5.0s Dramatic Finish 3-Beat Spline Cuts
 *  - Dragon Homing Pursuit dynamic camera whips + 3-Actor 2P Co-Op Raid Boss framing helper
 *  - Over-the-shoulder 3D framing across 360-deg horizontal & 0m..145m sky verticality
 *  - Terrain/water anti-clip clamping & Trauma-squared Perlin camera shake
 *  - All 6 v17.0 Nano Banana 3 LookDev parity camera presets (`01..06_*.png`)
 *  - STRICT ZERO per-frame `new THREE.*` allocations inside `update()`, `snapToPlayer()` & LookDev!
 */

import * as THREE from 'three';
import { sampleFloorOrWaterY } from '../sim/math3d.mjs';

const VALID_MENU_STAGES = new Set([
  'title_attract',
  'hub_showcase',
  'faceoff',
  'saga_timeline',
  'shenron_altar',
]);

export class DBZBattleCameraRig {
  constructor(camera, { cyclorama = null } = {}) {
    this.camera = camera;
    this.cyclorama = cyclorama;
    this.pos = new THREE.Vector3(0, 10, 22);
    this.lookTarget = new THREE.Vector3(0, 6, 0);
    this.baseFov = 62;
    this.currentFov = 62;
    this.trauma = 0;
    this.shakeScale = 1.0;

    this.menuStage = 'hub_showcase';

    // Skippable 5.0s Dramatic Pre-Fight Intro Sweep
    this.introDurationSec = 5.0;
    this.introTimerSec = 0;
    this._introSnapPending = false;

    // Skippable 5.0s Dramatic Finish 3-Beat Dynamic Spline Cut
    this.dramaticFinishDurationSec = 5.0;
    this.dramaticFinishTimerSec = 0;
    this.dramaticFinishWinnerSlot = 0;
    this.dramaticFinishLoserSlot = 1;
    this.dramaticFinishId = '';
    this._dramaticPos = new THREE.Vector3(0, 4, 0);

    // Dragon Homing Pursuit lateral camera whip state
    this.pursuitWhipTimerSec = 0;
    this.pursuitWhipDurationSec = 0.42;
    this.pursuitWhipSign = 1;

    this.time = 0;
    this.freeYaw = 0;
    this.freePitch = 0.14;
    this.lookDevPreset = null;

    // Pre-allocated scratch vectors (STRICT ZERO per-frame heap allocs!)
    this._tmpA = new THREE.Vector3();
    this._tmpB = new THREE.Vector3();
    this._tmpC = new THREE.Vector3();
    this._tmpD = new THREE.Vector3();
    this._tmpE = new THREE.Vector3();
    this._tmpF = new THREE.Vector3();
    this._tmpG = new THREE.Vector3();
    this._tmpH = new THREE.Vector3();
    this._tmpRight = new THREE.Vector3();
    this._worldUp = new THREE.Vector3(0, 1, 0);
  }

  addTrauma(amount) {
    this.trauma = Math.min(1.0, this.trauma + amount);
  }

  /**
   * Switches Live 3D Menu Camera Choreography preset:
   * `'title_attract' | 'hub_showcase' | 'faceoff' | 'saga_timeline' | 'shenron_altar'`.
   */
  setMenuCameraStage(stage = 'hub_showcase') {
    const clean = VALID_MENU_STAGES.has(stage) ? stage : 'hub_showcase';
    this.menuStage = clean;
    return this.menuStage;
  }

  /**
   * Starts a skippable 5.0s live-3D pre-fight dramatic face-off sweep.
   */
  startIntroFaceOff(durationSec = 5.0) {
    const dur = Math.max(0.5, Math.min(8.0, Number(durationSec) || 5.0));
    this.introDurationSec = dur;
    this.introTimerSec = dur;
    this._introSnapPending = false;
    return dur;
  }

  /**
   * Immediately skips the pre-fight dramatic face-off and snaps cleanly behind the player.
   */
  skipIntroFaceOff(sim = null, localSlot = 0, targetSlotOverride = -1) {
    this.introTimerSec = 0;
    if (sim) {
      this._introSnapPending = false;
      this.snapToPlayer(sim, localSlot, targetSlotOverride);
    } else {
      this._introSnapPending = true;
    }
  }

  isIntroFaceOffActive() {
    return this.introTimerSec > 0;
  }

  /**
   * Starts a skippable 5.0s Dramatic Finish dynamic 3-beat spline cut (Hero Charge -> Beam Whip -> Planetary Pullback).
   */
  startDramaticFinishCam({
    winnerSlot = 0,
    loserSlot = 1,
    durationSec = 5.0,
    pos = null,
    finishId = '',
  } = {}) {
    const dur = Math.max(1.2, Math.min(8.0, Number(durationSec) || 5.0));
    this.dramaticFinishDurationSec = dur;
    this.dramaticFinishTimerSec = dur;
    this.dramaticFinishWinnerSlot = winnerSlot;
    this.dramaticFinishLoserSlot = loserSlot;
    this.dramaticFinishId = finishId || '';
    if (pos) {
      this._dramaticPos.set(pos.x || 0, pos.y || 2.0, pos.z || 0);
    } else {
      this._dramaticPos.set(0, 4.0, 0);
    }
    return dur;
  }

  skipDramaticFinishCam() {
    this.dramaticFinishTimerSec = 0;
  }

  isDramaticFinishCamActive() {
    return this.dramaticFinishTimerSec > 0;
  }

  /**
   * Triggers a fierce lateral camera whip impulse on Dragon Homing pursuit chains!
   */
  triggerPursuitWhip(dirSign = 1, durationSec = 0.42) {
    this.pursuitWhipSign = dirSign < 0 ? -1 : 1;
    this.pursuitWhipDurationSec = Math.max(0.18, Math.min(0.8, Number(durationSec) || 0.42));
    this.pursuitWhipTimerSec = this.pursuitWhipDurationSec;
  }

  /**
   * 3-Actor framing helper for 2P Co-Op Raid mode (tracks local player -> Raid Boss `slot 2` cleanly,
   * while supporting explicit Co-Op target overrides and 2-actor PvP fallback).
   */
  resolveTargetActor(sim, localSlot = 0, targetSlotOverride = -1) {
    const fighters = sim?.fighters || [];
    const player = fighters[localSlot] || fighters[0];
    const isCoop = sim?.mode === 'coop_raid' || fighters.length >= 3;

    if (targetSlotOverride >= 0 && targetSlotOverride !== localSlot && fighters[targetSlotOverride] && (fighters[targetSlotOverride].hp || 0) > 0) {
      const allySlot = isCoop ? (localSlot === 0 ? 1 : 0) : -1;
      return {
        player,
        target: fighters[targetSlotOverride],
        ally: allySlot >= 0 && allySlot !== targetSlotOverride ? fighters[allySlot] : null,
        isCoop,
      };
    }

    if (isCoop) {
      const bossSlot = sim?.raidBoss?.active && Number.isInteger(sim.raidBoss.slot) ? sim.raidBoss.slot : 2;
      const boss = fighters[bossSlot] || fighters[2] || fighters[1 - localSlot] || fighters[1];
      const allySlot = localSlot === 0 ? 1 : 0;
      const ally = allySlot !== bossSlot ? fighters[allySlot] : null;
      return { player, target: boss, ally, isCoop: true };
    }

    const rival = fighters[1 - localSlot] || fighters[1] || player;
    return { player, target: rival, ally: null, isCoop: false };
  }

  /**
   * Sets comfort Base FOV in degrees (clamped 54..82 deg); dynamic dash/pursuit/charge warps scale from this base.
   */
  setBaseFov(deg = 62) {
    const clamped = Math.max(54, Math.min(82, Number.isFinite(Number(deg)) ? Number(deg) : 62));
    this.baseFov = clamped;
    if (!this.lookDevPreset) {
      this.currentFov = clamped;
      this.camera.fov = clamped;
      this.camera.updateProjectionMatrix();
    }
    return this.baseFov;
  }

  /**
   * Applies opt-in Free-Fly Pointer Lock mouse movement deltas (`movementX`, `movementY`).
   * Pure math helper: never invokes `requestPointerLock()` so `?agent=1` automation is never trapped.
   */
  applyPointerLockDelta(dx, dy, { sensitivity = 1.0, invertY = false } = {}) {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
      return { freeYaw: this.freeYaw, freePitch: this.freePitch };
    }
    const clampedDx = Math.max(-180, Math.min(180, dx));
    const clampedDy = Math.max(-180, Math.min(180, dy));
    const sens = Math.max(0.15, Math.min(4.0, Number(sensitivity) || 1.0));
    const invY = invertY ? -1 : 1;
    this.freeYaw -= clampedDx * 0.0032 * sens;
    this.freePitch = Math.max(-1.05, Math.min(1.05, this.freePitch - clampedDy * 0.0028 * sens * invY));
    return { freeYaw: this.freeYaw, freePitch: this.freePitch };
  }

  syncFreeAnglesFromCamera() {
    const dir = this._tmpA;
    this.camera.getWorldDirection(dir);
    this.freeYaw = Math.atan2(-dir.x, -dir.z);
    this.freePitch = Math.max(-1.0, Math.min(1.0, Math.asin(Math.max(-0.98, Math.min(0.98, dir.y)))));
  }

  setLookDevPreset(presetId) {
    this.lookDevPreset = presetId || null;
    if (this.cyclorama && presetId !== 'character_hero') {
      this.cyclorama.setVisible(false);
    }
  }

  snapToPlayer(sim, localSlot = 0, targetSlotOverride = -1) {
    const { player, target: rival, isCoop } = this.resolveTargetActor(sim, localSlot, targetSlotOverride);
    if (!player || !rival) return;
    const pHead = this._tmpA.set(player.pos.x, player.pos.y + 1.45, player.pos.z);
    const rHead = this._tmpB.set(rival.pos.x, rival.pos.y + 1.25, rival.pos.z);
    const dir = this._tmpC.copy(rHead).sub(pHead);
    if (dir.lengthSq() < 1e-4) dir.set(0, 0, -1);
    else dir.normalize();
    this._tmpRight.crossVectors(dir, this._worldUp);
    if (this._tmpRight.lengthSq() < 1e-4) this._tmpRight.set(1, 0, 0);
    else this._tmpRight.normalize();

    const backDist = isCoop ? 7.0 : 6.2;
    const rightOff = isCoop ? 1.55 : 1.35;
    this.pos.copy(pHead).addScaledVector(dir, -backDist).addScaledVector(this._tmpRight, rightOff);
    this.pos.y += isCoop ? 1.95 : 1.65;
    this.lookTarget.copy(pHead).lerp(rHead, 0.65);
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.lookTarget);
  }

  update(dt, {
    sim,
    localSlot = 0,
    targetSlot = -1,
    lockOn = true,
    fighterRoots = [],
    zoneId = 'wasteland',
    isAttract = false,
    menuStage = null,
  } = {}) {
    this.time += dt;
    this.trauma = Math.max(0, this.trauma - dt * 1.45);
    if (this.pursuitWhipTimerSec > 0) {
      this.pursuitWhipTimerSec = Math.max(0, this.pursuitWhipTimerSec - dt);
    }
    if (menuStage && VALID_MENU_STAGES.has(menuStage)) {
      this.menuStage = menuStage;
    }

    const { player, target: rival, ally, isCoop } = this.resolveTargetActor(sim, localSlot, targetSlot);

    // 1. Look-Dev 6-Plate Verification Presets (exact framing parity with v17.0 assets/references/01..06)
    if (this.lookDevPreset) {
      this._applyLookDevPreset(this.lookDevPreset, sim, fighterRoots, zoneId);
      return;
    }
    if (this.cyclorama) this.cyclorama.setVisible(false);

    // 2. Live 3D Menu Choreography Presets (Bold Manga-Panel Hub / Dual 3D Face-Off / Saga / Shenron Altar)
    if (isAttract) {
      this._updateMenuChoreography(dt, sim, player, rival, zoneId);
      return;
    }

    if (this._introSnapPending) {
      this._introSnapPending = false;
      this.snapToPlayer(sim, localSlot, targetSlot);
    }

    // 2a. Skippable 5.0s Dramatic Finish 3-Beat Dynamic Spline Cut!
    if (this.dramaticFinishTimerSec > 0) {
      this._updateDramaticFinishSpline(dt, sim, zoneId);
      return;
    }

    // 2b. Skippable 5.0s Live-3D Pre-Fight Dramatic Face-Off Sweep (Hero -> Rival/Boss -> Standoff -> OTS)
    if (this.introTimerSec > 0 && !sim.matchOver) {
      const totalDur = Math.max(0.5, this.introDurationSec || 5.0);
      this.introTimerSec = Math.max(0, this.introTimerSec - dt);
      const t = Math.max(0, Math.min(1, 1.0 - this.introTimerSec / totalDur));

      if (t < 0.34) {
        // Beat 1: Hero low-angle heroic arc pan
        const u = t / 0.34;
        const fx = player.pos.x;
        const fy = player.pos.y + 1.24;
        const fz = player.pos.z;
        const ang = player.yaw + (u - 0.5) * 0.95;
        const dist = 3.85 - u * 0.35;
        const desired = this._tmpA.set(fx + Math.sin(ang) * dist, fy - 0.05 + u * 0.32, fz + Math.cos(ang) * dist);
        const minY = sampleFloorOrWaterY(zoneId, desired.x, desired.z) + 0.95;
        if (desired.y < minY) desired.y = minY;
        this.pos.lerp(desired, Math.min(1, dt * 8.0));
        this.lookTarget.lerp(this._tmpB.set(fx, fy + 0.06, fz), Math.min(1, dt * 10.0));
        this._setFov(46, dt);
      } else if (t < 0.68) {
        // Beat 2: Rival / Raid Boss dramatic intimidating counter-orbit
        const u = (t - 0.34) / 0.34;
        const fx = rival.pos.x;
        const fy = rival.pos.y + 1.28;
        const fz = rival.pos.z;
        const ang = rival.yaw - (u - 0.5) * 1.05;
        const dist = (isCoop ? 4.35 : 3.95) - u * 0.3;
        const desired = this._tmpA.set(fx + Math.sin(ang) * dist, fy + 0.28 + Math.sin(u * Math.PI) * 0.25, fz + Math.cos(ang) * dist);
        const minY = sampleFloorOrWaterY(zoneId, desired.x, desired.z) + 1.05;
        if (desired.y < minY) desired.y = minY;
        this.pos.lerp(desired, Math.min(1, dt * 9.0));
        this.lookTarget.lerp(this._tmpB.set(fx, fy, fz), Math.min(1, dt * 11.0));
        this._setFov(48, dt);
      } else {
        // Beat 3: Dramatic two/three-fighter standoff sweep settling seamlessly into OTS combat stance
        const u = (t - 0.68) / 0.32;
        const smoothU = u * u * (3 - 2 * u);
        const pHead = this._tmpB.set(player.pos.x, player.pos.y + 1.45, player.pos.z);
        const rHead = this._tmpC.set(rival.pos.x, rival.pos.y + 1.25, rival.pos.z);
        const toRival = this._tmpD.copy(rHead).sub(pHead);
        const distBetween = Math.max(toRival.length(), 0.01);
        const dir = toRival.divideScalar(distBetween);
        this._tmpRight.crossVectors(dir, this._worldUp);
        if (this._tmpRight.lengthSq() < 1e-4) this._tmpRight.set(1, 0, 0);
        else this._tmpRight.normalize();

        const mid = this._tmpE.copy(pHead).lerp(rHead, 0.5);
        const wideSpan = Math.min(16.0, Math.max(9.0, distBetween * 0.65));
        const widePosX = mid.x + this._tmpRight.x * wideSpan;
        const widePosY = mid.y + (isCoop ? 2.4 : 1.85);
        const widePosZ = mid.z + this._tmpRight.z * wideSpan;

        const otsPos = this._tmpF
          .copy(pHead)
          .addScaledVector(dir, isCoop ? -7.0 : -6.2)
          .addScaledVector(this._tmpRight, isCoop ? 1.55 : 1.42);
        otsPos.y += (isCoop ? 1.95 : 1.72) - dir.y * 1.15;

        const desired = this._tmpA.set(
          widePosX + (otsPos.x - widePosX) * smoothU,
          widePosY + (otsPos.y - widePosY) * smoothU,
          widePosZ + (otsPos.z - widePosZ) * smoothU
        );
        const minY = sampleFloorOrWaterY(zoneId, desired.x, desired.z) + 1.35;
        if (desired.y < minY) desired.y = minY;
        const aimEnd = this._tmpG.copy(pHead).lerp(rHead, 0.68);
        const aimStartX = (pHead.x + rHead.x) * 0.5;
        const aimStartY = (pHead.y + rHead.y) * 0.5;
        const aimStartZ = (pHead.z + rHead.z) * 0.5;
        this.pos.lerp(desired, Math.min(1, dt * 10.5));
        this.lookTarget.lerp(
          this._tmpH.set(
            aimStartX + (aimEnd.x - aimStartX) * smoothU,
            aimStartY + (aimEnd.y - aimStartY) * smoothU,
            aimStartZ + (aimEnd.z - aimStartZ) * smoothU
          ),
          Math.min(1, dt * 12.0)
        );
        this._setFov(52 + (this.baseFov - 52) * smoothU, dt);
      }

      this._applyCameraWithShake();
      return;
    }

    // 2c. Dramatic Post-KO / Victory Cinematic Orbit Camera (keeps 3D world alive and fluid on KO!)
    if (sim.matchOver) {
      const winner = sim.fighters[sim.winnerSlot] || player;
      const loserSlot = isCoop ? (sim.winnerTeam === 0 ? 2 : localSlot) : (1 - (sim.winnerSlot >= 0 ? sim.winnerSlot : 0));
      const loser = sim.fighters[loserSlot] || rival;
      const focus = this._tmpB.set(
        winner.pos.x * 0.72 + loser.pos.x * 0.28,
        winner.pos.y + 1.15,
        winner.pos.z * 0.72 + loser.pos.z * 0.28
      );
      const orbitAng = this.time * 0.42;
      const orbitRadius = 6.8;
      const desired = this._tmpA.set(
        focus.x + Math.sin(orbitAng) * orbitRadius,
        focus.y + 1.55,
        focus.z + Math.cos(orbitAng) * orbitRadius
      );
      const minY = sampleFloorOrWaterY(zoneId, desired.x, desired.z) + 1.5;
      if (desired.y < minY) desired.y = minY;
      this.pos.lerp(desired, Math.min(1, dt * 3.8));
      this.lookTarget.lerp(focus, Math.min(1, dt * 5.2));
      this._setFov(52, dt);
      this._applyCameraWithShake();
      return;
    }

    // 3. Dramatic Mid-Air / Grounded BEAM CLASH Side-Horizon Cinematic Camera!
    if (sim.beamClash.clash.active) {
      const c = sim.beamClash.clash;
      const mid = this._tmpB.set(c.point3D.x, c.point3D.y, c.point3D.z);
      const axis = this._tmpC.set(c.axisAtoB.x, c.axisAtoB.y, c.axisAtoB.z);
      if (axis.lengthSq() < 1e-4) axis.set(0, 0, 1);
      else axis.normalize();
      const perp = this._tmpD.set(-axis.z, 0.0, axis.x);
      if (perp.lengthSq() < 1e-4) perp.set(1, 0, 0);
      else perp.normalize();
      const orbit = Math.sin(this.time * 0.8) * 2.4;
      const desired = this._tmpA.copy(mid).addScaledVector(perp, 24.0).addScaledVector(axis, orbit);
      desired.y = mid.y + 2.2;
      const minY = sampleFloorOrWaterY(zoneId, desired.x, desired.z) + 2.0;
      if (desired.y < minY) desired.y = minY;
      this.pos.lerp(desired, Math.min(1, dt * 8.5));
      this.lookTarget.lerp(mid, Math.min(1, dt * 11.0));
      this._setFov(56, dt);
      this._applyCameraWithShake();
      return;
    }

    // 3b. Close-Range DRAGON RUSH MELEE CLASH Dynamic Perpendicular Orbit Camera (`5.6m`, `FOV 54`)!
    if (sim.meleeClash?.clash?.active) {
      const mc = sim.meleeClash.clash;
      const mid = this._tmpB.set(mc.point3D.x, mc.point3D.y, mc.point3D.z);
      const axis = this._tmpC.set(mc.axisAtoB.x, mc.axisAtoB.y, mc.axisAtoB.z);
      if (axis.lengthSq() < 1e-4) axis.set(0, 0, 1);
      else axis.normalize();
      const perp = this._tmpD.set(-axis.z, 0.0, axis.x);
      if (perp.lengthSq() < 1e-4) perp.set(1, 0, 0);
      else perp.normalize();
      const orbitAng = Math.sin(this.time * 1.95) * 0.42;
      const desired = this._tmpA
        .copy(mid)
        .addScaledVector(perp, Math.cos(orbitAng) * 5.6)
        .addScaledVector(axis, Math.sin(orbitAng) * 2.2);
      desired.y = mid.y + 0.88 + Math.sin(this.time * 2.8) * 0.22;
      const minY = sampleFloorOrWaterY(zoneId, desired.x, desired.z) + 1.35;
      if (desired.y < minY) desired.y = minY;
      this.pos.lerp(desired, Math.min(1, dt * 11.5));
      this.lookTarget.lerp(mid, Math.min(1, dt * 14.0));
      this._setFov(54, dt);
      this._applyCameraWithShake();
      return;
    }

    // 3c. Heroic Side-Whip Warrior Throw Framing (`FOV 55`)!
    if (player.state === 'throw_execute' || rival.state === 'throw_execute') {
      const thrower = player.state === 'throw_execute' ? player : rival;
      const victim = thrower === player ? rival : player;
      const focus = this._tmpB.set(
        thrower.pos.x * 0.58 + victim.pos.x * 0.42,
        thrower.pos.y * 0.58 + victim.pos.y * 0.42 + 1.22,
        thrower.pos.z * 0.58 + victim.pos.z * 0.42
      );
      const fwd = this._tmpC.set(thrower.facingDir.x, 0, thrower.facingDir.z);
      if (fwd.lengthSq() < 1e-4) fwd.set(Math.sin(thrower.yaw), 0, Math.cos(thrower.yaw));
      else fwd.normalize();
      const side = this._tmpD.set(-fwd.z, 0, fwd.x).normalize();
      const whip = Math.sin(this.time * 4.2) * 1.35;
      const desired = this._tmpA
        .copy(focus)
        .addScaledVector(side, 5.4)
        .addScaledVector(fwd, -1.35 + whip);
      desired.y = focus.y + 0.72;
      const minY = sampleFloorOrWaterY(zoneId, desired.x, desired.z) + 1.35;
      if (desired.y < minY) desired.y = minY;
      this.pos.lerp(desired, Math.min(1, dt * 10.5));
      this.lookTarget.lerp(focus, Math.min(1, dt * 13.5));
      this._setFov(55, dt);
      this._applyCameraWithShake();
      return;
    }

    // 4. Super Saiyan / Tier Ascension / Sparking! Close-Up Impact Camera!
    if (player.state === 'transform' && player.awakeningTicks > 0) {
      const p = this._tmpB.set(player.pos.x, player.pos.y + 1.25, player.pos.z);
      const fwd = this._tmpC.set(player.facingDir.x, 0, player.facingDir.z);
      if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, 1);
      else fwd.normalize();
      const desired = this._tmpA.copy(p).addScaledVector(fwd, 4.4);
      desired.x += 1.1;
      desired.y += 0.7;
      this.pos.lerp(desired, Math.min(1, dt * 9.0));
      this.lookTarget.lerp(p, Math.min(1, dt * 12.0));
      this._setFov(50, dt);
      this._applyCameraWithShake();
      return;
    }

    // 5. Signature Over-The-Shoulder 3D Lock-On Battle Camera (Sparking! ZERO / BT3 + 3-Actor Co-Op Raid)
    const pHead = this._tmpA.set(player.pos.x, player.pos.y + 1.45, player.pos.z);
    const isPursuit = player.state === 'dragon_pursuit' || player.state === 'z_burst_flank';
    const whipEnv = this.pursuitWhipTimerSec > 0
      ? Math.sin((this.pursuitWhipTimerSec / Math.max(0.01, this.pursuitWhipDurationSec)) * Math.PI)
      : 0;
    const baseFov = this.baseFov || 62;
    let targetFov = baseFov;

    if (lockOn) {
      const rHead = this._tmpB.set(rival.pos.x, rival.pos.y + 1.25, rival.pos.z);
      const toRival = this._tmpC.copy(rHead).sub(pHead);
      const dist = Math.max(toRival.length(), 0.01);
      const dir = toRival.divideScalar(dist);

      this._tmpRight.crossVectors(dir, this._worldUp);
      if (this._tmpRight.lengthSq() < 1e-4) this._tmpRight.set(1, 0, 0);
      else this._tmpRight.normalize();

      const isDashing = player.state === 'dragon_dash';
      const coopExtraBack = isCoop ? 0.95 : 0.0;
      const backDist = isPursuit
        ? 4.75 + coopExtraBack * 0.4
        : isDashing
          ? 7.8 + coopExtraBack * 0.5
          : dist < 6.0
            ? 5.9 + coopExtraBack * 0.6
            : Math.min(9.4, 6.2 + dist * 0.025 + coopExtraBack);
      const whipRightOff = whipEnv * 1.45 * this.pursuitWhipSign;
      const rightOff = (isPursuit ? 0.96 : isCoop ? 1.56 : 1.42) + whipRightOff;
      const upOff = (isPursuit ? 1.25 : isCoop ? 1.98 : 1.72) - dir.y * 1.15;

      const desiredPos = this._tmpD
        .copy(pHead)
        .addScaledVector(dir, -backDist)
        .addScaledVector(this._tmpRight, rightOff);
      desiredPos.y += upOff;

      // Clamp smoothly above terrain & water surface so camera NEVER clips underground
      const floorY = sampleFloorOrWaterY(zoneId, desiredPos.x, desiredPos.z) + 1.45;
      if (desiredPos.y < floorY) desiredPos.y = floorY;

      // In 2P Co-Op Raid, gently bias aim point 8% toward alive ally if close so 3-actor arena stays legible!
      const lookBlend = isPursuit ? 0.72 : dist < 14.0 ? 0.62 : 0.78;
      const desiredLook = this._tmpE.copy(pHead).lerp(rHead, lookBlend);
      if (isCoop && ally && (ally.hp || 0) > 0) {
        const allyFocus = this._tmpF.set(ally.pos.x, ally.pos.y + 1.2, ally.pos.z);
        desiredLook.lerp(allyFocus, 0.07);
      }

      const spring = isPursuit || whipEnv > 0.05 ? 15.5 : isDashing ? 11.5 : 8.5;
      this.pos.lerp(desiredPos, Math.min(1, dt * spring));
      this.lookTarget.lerp(desiredLook, Math.min(1, dt * (isPursuit ? 14.5 : 11.0)));
      targetFov = isPursuit
        ? Math.min(94, baseFov + 14 + whipEnv * 4)
        : whipEnv > 0.05
          ? Math.min(92, baseFov + whipEnv * 12)
          : isDashing
            ? Math.min(92, baseFov + 11)
            : player.state === 'ki_charge'
              ? Math.max(48, baseFov - 6)
              : baseFov;
    } else {
      // True 360-deg Spherical 3D Free-Fly & Free-Aim Camera (aligns center crosshair exactly with sim aimDir!)
      const cy = Math.cos(this.freeYaw);
      const sy = Math.sin(this.freeYaw);
      const cp = Math.cos(this.freePitch);
      const sp = Math.sin(this.freePitch);
      const aimDir = this._tmpC.set(-sy * cp, sp, -cy * cp).normalize();
      const right = this._tmpRight.set(cy, 0, -sy).normalize();
      const isDashing = player.state === 'dragon_dash';
      const backDist = isPursuit ? 5.0 : isDashing ? 8.0 : 6.6;
      const desiredPos = this._tmpD
        .copy(pHead)
        .addScaledVector(aimDir, -backDist)
        .addScaledVector(right, isPursuit ? 0.72 : 0.92);
      desiredPos.y += 1.05;
      const floorY = sampleFloorOrWaterY(zoneId, desiredPos.x, desiredPos.z) + 1.45;
      if (desiredPos.y < floorY) desiredPos.y = floorY;
      this.pos.lerp(desiredPos, Math.min(1, dt * (isPursuit ? 14.5 : 10.5)));
      const aimFar = this._tmpE.copy(pHead).addScaledVector(aimDir, 52.0);
      this.lookTarget.lerp(aimFar, Math.min(1, dt * 13.0));
      targetFov = isPursuit
        ? Math.min(94, baseFov + 14)
        : isDashing
          ? Math.min(92, baseFov + 12)
          : Math.min(86, baseFov + 2);
    }

    this._setFov(targetFov, dt);
    this._applyCameraWithShake();
  }

  _updateMenuChoreography(dt, sim, player, rival, zoneId) {
    const stage = this.menuStage || 'hub_showcase';

    if (stage === 'faceoff') {
      // Dramatic Dual 3D Face-Off staging P1 (left) vs P2 (right) in the clear center viewport band!
      const p0 = sim.fighters[0] || player;
      const p1 = sim.fighters[1] || rival;
      const midX = (p0.pos.x + p1.pos.x) * 0.5;
      const midY = (p0.pos.y + p1.pos.y) * 0.5 + 1.12;
      const midZ = (p0.pos.z + p1.pos.z) * 0.5;
      const axis = this._tmpC.set(p1.pos.x - p0.pos.x, 0, p1.pos.z - p0.pos.z);
      const sep = Math.max(2.6, axis.length());
      if (axis.lengthSq() < 1e-4) axis.set(1, 0, 0);
      else axis.normalize();
      // Front-facing perpendicular vector placing P0 left and P1 right on screen!
      const front = this._tmpD.set(-axis.z, 0, axis.x).normalize();
      const sway = Math.sin(this.time * 0.55) * 0.24;
      const camDist = Math.max(5.1, Math.min(7.2, sep * 1.45));
      const desired = this._tmpA.set(
        midX + front.x * camDist + axis.x * sway,
        midY + 0.16 + Math.cos(this.time * 0.42) * 0.08,
        midZ + front.z * camDist + axis.z * sway
      );
      const minY = sampleFloorOrWaterY(zoneId, desired.x, desired.z) + 0.95;
      if (desired.y < minY) desired.y = minY;
      this.pos.lerp(desired, Math.min(1, dt * 6.5));
      this.lookTarget.lerp(this._tmpB.set(midX, midY - 0.04, midZ), Math.min(1, dt * 7.5));
      this._setFov(46, dt);
      this.camera.position.copy(this.pos);
      this.camera.lookAt(this.lookTarget);
      return;
    }

    if (stage === 'saga_timeline') {
      // Sweeping elevated cinematic panorama behind the horizontal 12-Chapter Saga Timeline DAG
      const orbAng = this.time * 0.11;
      const baseY = sampleFloorOrWaterY(zoneId, 0, 0);
      const desired = this._tmpA.set(Math.sin(orbAng) * 28.0, baseY + 13.5 + Math.sin(this.time * 0.28) * 1.1, Math.cos(orbAng) * 28.0);
      const minY = sampleFloorOrWaterY(zoneId, desired.x, desired.z) + 3.5;
      if (desired.y < minY) desired.y = minY;
      this.pos.lerp(desired, Math.min(1, dt * 3.5));
      this.lookTarget.lerp(this._tmpB.set(0, baseY + 4.8, 0), Math.min(1, dt * 4.5));
      this._setFov(54, dt);
      this.camera.position.copy(this.pos);
      this.camera.lookAt(this.lookTarget);
      return;
    }

    if (stage === 'shenron_altar') {
      // Low-angle upward heroic shrine framing looking past the glowing hero into the dramatic dragon sky
      const fx = player.pos.x;
      const fy = player.pos.y;
      const fz = player.pos.z;
      const ang = player.yaw + 0.32 + Math.sin(this.time * 0.26) * 0.18;
      const desired = this._tmpA.set(fx + Math.sin(ang) * 4.6, fy + 0.85, fz + Math.cos(ang) * 4.6);
      const minY = sampleFloorOrWaterY(zoneId, desired.x, desired.z) + 0.80;
      if (desired.y < minY) desired.y = minY;
      this.pos.lerp(desired, Math.min(1, dt * 4.5));
      this.lookTarget.lerp(this._tmpB.set(fx, fy + 1.85, fz), Math.min(1, dt * 5.2));
      this._setFov(49, dt);
      this.camera.position.copy(this.pos);
      this.camera.lookAt(this.lookTarget);
      return;
    }

    // Default `'hub_showcase'` & `'title_attract'` (Plate 06 Parity!):
    // Frames right 60% unobstructed live 3D showcase with Goku foreground-right & Perfect Cell rival across the arena!
    const p0 = sim.fighters[0] || player;
    const p1 = sim.fighters[1] || rival;
    const sway = Math.sin(this.time * 0.34) * 0.26;
    const fwdX = Math.sin(p0.yaw);
    const fwdZ = Math.cos(p0.yaw);
    const rightX = Math.cos(p0.yaw);
    const rightZ = -Math.sin(p0.yaw);

    // Position camera slightly in front-left of P0 aiming left of P0 so BOTH P0 (~63% X) & P1 (~84% X) sit 100% unclipped in the right 60%!
    const camX = p0.pos.x + fwdX * 4.45 + rightX * (-0.55 + sway);
    const camZ = p0.pos.z + fwdZ * 4.45 + rightZ * (-0.55 + sway);
    let camY = p0.pos.y + 1.08;
    const minY = sampleFloorOrWaterY(zoneId, camX, camZ) + 0.90;
    if (camY < minY) camY = minY;

    const desired = this._tmpA.set(camX, camY, camZ);
    const aimX = p0.pos.x - rightX * 0.98 - fwdX * 0.65;
    const aimY = p0.pos.y + 1.12;
    const aimZ = p0.pos.z - rightZ * 0.98 - fwdZ * 0.65;

    this.pos.lerp(desired, Math.min(1, dt * 4.5));
    this.lookTarget.lerp(this._tmpB.set(aimX, aimY, aimZ), Math.min(1, dt * 5.5));
    this._setFov(48, dt);
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.lookTarget);
  }

  _updateDramaticFinishSpline(dt, sim, zoneId) {
    const totalDur = Math.max(1.2, this.dramaticFinishDurationSec || 5.0);
    this.dramaticFinishTimerSec = Math.max(0, this.dramaticFinishTimerSec - dt);
    const t = Math.max(0, Math.min(1, 1.0 - this.dramaticFinishTimerSec / totalDur));

    const winner = sim.fighters[this.dramaticFinishWinnerSlot] || sim.fighters[0];
    const loser = sim.fighters[this.dramaticFinishLoserSlot] || sim.fighters[1] || winner;

    if (t < 0.32) {
      // Beat 1: Heroic close-up low-angle surge around the finisher
      const u = t / 0.32;
      const fx = winner.pos.x;
      const fy = winner.pos.y + 1.25;
      const fz = winner.pos.z;
      const ang = winner.yaw + (u - 0.35) * 1.15;
      const dist = 3.55 - u * 0.45;
      const desired = this._tmpA.set(fx + Math.sin(ang) * dist, fy - 0.12 + u * 0.35, fz + Math.cos(ang) * dist);
      const minY = sampleFloorOrWaterY(zoneId, desired.x, desired.z) + 0.95;
      if (desired.y < minY) desired.y = minY;
      this.pos.lerp(desired, Math.min(1, dt * 11.0));
      this.lookTarget.lerp(this._tmpB.set(fx, fy + 0.08, fz), Math.min(1, dt * 13.0));
      this._setFov(44, dt);
    } else if (t < 0.68) {
      // Beat 2: High-speed spline whip sweeping along the finishing beam into the sky-pillar explosion!
      const u = (t - 0.32) / 0.36;
      const smoothU = u * u * (3 - 2 * u);
      const startPt = this._tmpC.set(winner.pos.x, winner.pos.y + 1.35, winner.pos.z);
      const endPt = this._tmpD.set(
        loser.pos.x * 0.5 + this._dramaticPos.x * 0.5,
        Math.max(loser.pos.y + 1.5, this._dramaticPos.y + 1.2),
        loser.pos.z * 0.5 + this._dramaticPos.z * 0.5
      );
      const axis = this._tmpE.copy(endPt).sub(startPt);
      if (axis.lengthSq() < 1e-4) axis.set(0, 0, -1);
      else axis.normalize();
      const perp = this._tmpF.set(-axis.z, 0, axis.x).normalize();

      const focus = this._tmpB.copy(startPt).lerp(endPt, smoothU);
      const desired = this._tmpA
        .copy(focus)
        .addScaledVector(perp, 8.5 + smoothU * 9.5)
        .addScaledVector(axis, -3.2 + smoothU * 2.4);
      desired.y = focus.y + 1.4 + smoothU * 3.8;
      const minY = sampleFloorOrWaterY(zoneId, desired.x, desired.z) + 1.5;
      if (desired.y < minY) desired.y = minY;
      this.pos.lerp(desired, Math.min(1, dt * 10.0));
      this.lookTarget.lerp(focus, Math.min(1, dt * 12.5));
      this._setFov(56 + smoothU * 12, dt);
    } else {
      // Beat 3: Grand planetary pullback orbiting the victorious fighter & smoldering crater
      const u = (t - 0.68) / 0.32;
      const smoothU = u * u * (3 - 2 * u);
      const orbAng = winner.yaw + 0.55 + smoothU * 1.25;
      const rad = 7.5 + smoothU * 11.5;
      const desired = this._tmpA.set(
        winner.pos.x + Math.sin(orbAng) * rad,
        winner.pos.y + 2.2 + smoothU * 5.2,
        winner.pos.z + Math.cos(orbAng) * rad
      );
      const minY = sampleFloorOrWaterY(zoneId, desired.x, desired.z) + 1.6;
      if (desired.y < minY) desired.y = minY;
      this.pos.lerp(desired, Math.min(1, dt * 6.0));
      this.lookTarget.lerp(this._tmpB.set(winner.pos.x, winner.pos.y + 1.25, winner.pos.z), Math.min(1, dt * 8.0));
      this._setFov(62 - smoothU * 12, dt);
    }

    this._applyCameraWithShake();
  }

  _setFov(target, dt) {
    this.currentFov += (target - this.currentFov) * Math.min(1, dt * 7.5);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.05) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
  }

  _applyCameraWithShake() {
    const shake = this.trauma * this.trauma * (this.shakeScale ?? 1.0);
    const sx = (Math.sin(this.time * 43.0) + Math.cos(this.time * 67.0)) * 0.24 * shake;
    const sy = (Math.cos(this.time * 39.0) + Math.sin(this.time * 59.0)) * 0.20 * shake;
    this.camera.position.set(this.pos.x + sx, this.pos.y + sy, this.pos.z);
    this.camera.lookAt(this.lookTarget.x + sx * 0.35, this.lookTarget.y + sy * 0.35, this.lookTarget.z);
  }

  _applyLookDevPreset(presetId, sim, fighterRoots, zoneId) {
    const p0 = sim.fighters[0];
    const p1 = sim.fighters[1];
    this.camera.fov = 56;
    if (presetId === 'overall_gameplay') {
      // Plate 01 (v17.0): Tight close 3/4 side-clash angled ~12 deg so open bright sky sits behind timer 178 & canyon spires flank left/right!
      if (this.cyclorama) this.cyclorama.setVisible(false);
      const a = this._tmpA.set(p0.pos.x, p0.pos.y + 1.04, p0.pos.z);
      const b = this._tmpB.set(p1.pos.x, p1.pos.y + 1.08, p1.pos.z);
      const mid = this._tmpC.copy(a).lerp(b, 0.5);
      this.camera.fov = 44;
      this.camera.position.set(mid.x - 0.55, mid.y + 0.08, mid.z + 2.95);
      this.camera.lookAt(mid.x, mid.y - 0.18, mid.z);
    } else if (presetId === 'environment_vista') {
      // Plate 02 (v17.0): Bright sunlit wide vista — ruined Capsule Corp towers LEFT, warm canyon mesas RIGHT, blue sky top 43%, clear foreground!
      if (this.cyclorama) this.cyclorama.setVisible(false);
      this.camera.fov = 56;
      if (zoneId === 'west_city') {
        const yBase = sampleFloorOrWaterY(zoneId, 34, 42);
        this.camera.position.set(34, yBase + 19.5, 42);
        this.camera.lookAt(6, yBase + 13.0, -34);
      } else {
        this.camera.position.set(-34, 16.5, 36);
        this.camera.lookAt(14, 12.2, -30);
      }
    } else if (presetId === 'environment_detail') {
      // Plate 03 (v17.0): Mid-close Cell Games marble tournament ring & corner spires
      if (this.cyclorama) this.cyclorama.setVisible(false);
      this.camera.fov = 48;
      if (zoneId === 'cell_games') {
        const ringY = sampleFloorOrWaterY(zoneId, 0, 0);
        this.camera.position.set(-22.5, ringY + 6.2, 23.5);
        this.camera.lookAt(0, ringY + 1.4, -2.0);
      } else {
        const y = sampleFloorOrWaterY(zoneId, -22, 10);
        this.camera.position.set(-22, y + 3.4, 10);
        this.camera.lookAt(0, y + 3.6, -24);
      }
    } else if (presetId === 'character_hero') {
      // Plate 04 (v17.0): Full-body 3/4 SSJ Goku on calibrated neutral dark-slate cyclorama (clean headroom & boots margin!)
      const focus = this._tmpA.set(p0.pos.x, p0.pos.y + 0.94, p0.pos.z);
      if (this.cyclorama) this.cyclorama.setVisible(true, focus);
      const fwd = this._tmpB.set(Math.sin(p0.yaw), 0, Math.cos(p0.yaw)).normalize();
      const rgt = this._tmpC.set(fwd.z, 0, -fwd.x);
      this.camera.fov = 34.4;
      this.camera.position.copy(focus).addScaledVector(fwd, 3.30).addScaledVector(rgt, 0.24);
      this.camera.position.y = p0.pos.y + 0.96;
      this.camera.lookAt(p0.pos.x, p0.pos.y + 0.93, p0.pos.z);
    } else if (presetId === 'character_action_roster') {
      // Plate 05 (v17.0): Tight close 7-warrior framing angled slightly right so dark canyon mesas frame BOTH top-left & top-right corners!
      if (this.cyclorama) this.cyclorama.setVisible(false);
      const gy = sampleFloorOrWaterY(zoneId, -18.0, 18.0);
      this.camera.fov = 46;
      this.camera.position.set(-18.55, gy + 1.60, 21.25);
      this.camera.lookAt(-17.85, gy + 1.02, 17.55);
    } else if (presetId === 'ui_hud_and_menu') {
      // Plate 06 (v17.0): Bold Manga-Panel Hub over live 3D Cell Games showcase (Goku ~63% X & Perfect Cell ~84% X unclipped!)
      if (this.cyclorama) this.cyclorama.setVisible(false);
      this.camera.fov = 48;
      const fwdX = Math.sin(p0.yaw);
      const fwdZ = Math.cos(p0.yaw);
      const rightX = Math.cos(p0.yaw);
      const rightZ = -Math.sin(p0.yaw);
      this.camera.position.set(
        p0.pos.x + fwdX * 4.45 - rightX * 0.55,
        p0.pos.y + 1.08,
        p0.pos.z + fwdZ * 4.45 - rightZ * 0.55
      );
      this.camera.lookAt(
        p0.pos.x - rightX * 0.98 - fwdX * 0.65,
        p0.pos.y + 1.12,
        p0.pos.z - rightZ * 0.98 - fwdZ * 0.65
      );
    }
    this.camera.updateProjectionMatrix();
  }
}
