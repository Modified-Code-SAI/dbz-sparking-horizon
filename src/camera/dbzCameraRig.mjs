/**
 * True Third-Person Over-The-Shoulder 3D Lock-On DBZ Battle Camera
 * (Inspired by Dragon Ball: Sparking! ZERO, DBZ: Kakarot & Budokai Tenkaichi 3).
 *
 * Upgrades:
 *  - Dynamic cinematic cuts for Meteor Ultimates, 2v2 Tag-Switches, 4s Saga Rival Intros,
 *    and Live-3D Shenron Altar Showcase.
 *  - World Tournament ring-edge framing (elevates & frames painted Ring-Out boundary cleanly).
 *  - Accessibility comfort options: `setComfortOptions({ fovDeg, shakeScale })`.
 *  - All 6+ Look-Dev verification presets (`overall_gameplay`, `environment_vista`,
 *    `environment_detail`, `character_hero`, `character_action_roster`, `ui_hud_and_menu`,
 *    plus `tournament_ring`, `dying_namek`, `time_chamber`).
 */

import * as THREE from 'three';
import { sampleFloorOrWaterY } from '../sim/math3d.mjs';

export class DBZBattleCameraRig {
  constructor(camera, { cyclorama = null } = {}) {
    this.camera = camera;
    this.cyclorama = cyclorama;
    this.pos = new THREE.Vector3(0, 10, 22);
    this.lookTarget = new THREE.Vector3(0, 6, 0);
    this.baseFov = 62;
    this.shakeScale = 1.0;
    this.currentFov = 62;
    this.trauma = 0;
    this.time = 0;
    this.freeYaw = 0;
    this.freePitch = 0.14;
    this.lookDevPreset = null;

    // Dynamic cinematic cut timers
    this.shenronShowcase = false;
    this.meteorCut = { active: false, slot: 0, fighterId: 'goku', elapsed: 0, duration: 1.65 };
    this.tagCut = { active: false, slot: 0, elapsed: 0, duration: 0.55 };
    this.sagaIntro = { active: false, elapsed: 0, duration: 4.0 };

    this._tmpA = new THREE.Vector3();
    this._tmpB = new THREE.Vector3();
    this._tmpC = new THREE.Vector3();
    this._tmpD = new THREE.Vector3();
    this._tmpE = new THREE.Vector3();
    this._tmpRight = new THREE.Vector3();
    this._worldUp = new THREE.Vector3(0, 1, 0);
  }

  setComfortOptions({ fovDeg, shakeScale } = {}) {
    if (Number.isFinite(fovDeg)) {
      this.baseFov = Math.max(55, Math.min(78, fovDeg));
    }
    if (Number.isFinite(shakeScale)) {
      this.shakeScale = Math.max(0.0, Math.min(1.0, shakeScale));
    }
  }

  triggerMeteorCut({ slot = 0, fighterId = 'goku', durationSec = 1.65 } = {}) {
    this.meteorCut.active = true;
    this.meteorCut.slot = slot === 1 ? 1 : 0;
    this.meteorCut.fighterId = fighterId || 'goku';
    this.meteorCut.elapsed = 0;
    this.meteorCut.duration = Math.max(0.75, durationSec);
  }

  triggerTagSwitchCut({ slot = 0, durationSec = 0.55 } = {}) {
    this.tagCut.active = true;
    this.tagCut.slot = slot === 1 ? 1 : 0;
    this.tagCut.elapsed = 0;
    this.tagCut.duration = Math.max(0.30, durationSec);
  }

  startSagaIntroCut({ durationSec = 4.0 } = {}) {
    this.sagaIntro.active = true;
    this.sagaIntro.elapsed = 0;
    this.sagaIntro.duration = Math.max(1.0, durationSec);
  }

  skipSagaIntroCut() {
    this.sagaIntro.active = false;
    this.sagaIntro.elapsed = 0;
  }

  setShenronShowcase(enabled) {
    this.shenronShowcase = Boolean(enabled);
  }

  clearCinematicCuts() {
    this.meteorCut.active = false;
    this.tagCut.active = false;
    this.sagaIntro.active = false;
  }

  addTrauma(amount) {
    this.trauma = Math.min(1.0, this.trauma + amount);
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

  snapToPlayer(sim, localSlot = 0) {
    const player = sim.fighters[localSlot] || sim.fighters[0];
    const rival = sim.fighters[1 - localSlot] || sim.fighters[1];
    const pHead = new THREE.Vector3(player.pos.x, player.pos.y + 1.45, player.pos.z);
    const rHead = new THREE.Vector3(rival.pos.x, rival.pos.y + 1.25, rival.pos.z);
    const dir = rHead.clone().sub(pHead).normalize();
    const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
    this.pos.copy(pHead).addScaledVector(dir, -6.2).addScaledVector(right, 1.35);
    this.pos.y += 1.65;
    this.lookTarget.copy(pHead).lerp(rHead, 0.65);
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.lookTarget);
  }

  update(dt, { sim, localSlot = 0, lockOn = true, fighterRoots = [], zoneId = 'wasteland', isAttract = false } = {}) {
    this.time += dt;
    this.trauma = Math.max(0, this.trauma - dt * 1.45);

    const player = sim.fighters[localSlot] || sim.fighters[0];
    const rival = sim.fighters[1 - localSlot] || sim.fighters[1];

    // 1. Look-Dev Verification Presets
    if (this.lookDevPreset) {
      this._applyLookDevPreset(this.lookDevPreset, sim, fighterRoots, zoneId);
      return;
    }
    if (this.cyclorama) this.cyclorama.setVisible(false);

    // 1b. Live-3D Shenron Altar & 7 Dragon Balls Showcase Camera (Right 65% open column!)
    if (this.shenronShowcase) {
      const ax = -15.6;
      const az = 13.8;
      const ay = sampleFloorOrWaterY(zoneId, ax, az);
      const sway = Math.sin(this.time * 0.42) * 0.65;
      const desired = this._tmpA.set(ax + 4.2 + sway, ay + 2.45, az + 6.4);
      // Aim slightly left of altar so the altar & golden pillar frame cleanly in the right 65% showcase!
      const focus = this._tmpB.set(ax - 1.45, ay + 2.55, az);
      this.pos.lerp(desired, Math.min(1, dt * 4.5));
      this.lookTarget.lerp(focus, Math.min(1, dt * 5.5));
      this._setFov(48, dt);
      this.camera.position.copy(this.pos);
      this.camera.lookAt(this.lookTarget);
      return;
    }

    // 2. Attract / Title Screen Heroic Live-3D Right-Side Showcase Camera
    if (isAttract) {
      const heroY = player.pos.y;
      const sway = Math.sin(this.time * 0.32) * 0.34;
      const fwdX = Math.sin(player.yaw);
      const fwdZ = Math.cos(player.yaw);
      const rightX = Math.cos(player.yaw);
      const rightZ = -Math.sin(player.yaw);

      const camX = player.pos.x + fwdX * 4.2 + rightX * (-1.15 + sway);
      const camZ = player.pos.z + fwdZ * 4.2 + rightZ * (-1.15 + sway);
      let camY = heroY + 0.96;
      const minY = sampleFloorOrWaterY(zoneId, camX, camZ) + 0.85;
      if (camY < minY) camY = minY;

      const desired = this._tmpA.set(camX, camY, camZ);
      const aimX = player.pos.x - rightX * 0.72;
      const aimY = heroY + 1.06;
      const aimZ = player.pos.z - rightZ * 0.72;

      this.pos.lerp(desired, Math.min(1, dt * 4.5));
      this.lookTarget.lerp(this._tmpB.set(aimX, aimY, aimZ), Math.min(1, dt * 5.5));
      this._setFov(48, dt);
      this.camera.position.copy(this.pos);
      this.camera.lookAt(this.lookTarget);
      return;
    }

    // 2a. 4-Second Saga Rival Intro Sweeping Cinematic Cut (skippable!)
    if (this.sagaIntro.active && !sim.matchOver) {
      this.sagaIntro.elapsed += dt;
      if (this.sagaIntro.elapsed >= this.sagaIntro.duration) {
        this.sagaIntro.active = false;
      } else {
        const u = this.sagaIntro.elapsed / this.sagaIntro.duration;
        const firstHalf = u < 0.5;
        const localT = firstHalf ? u * 2.0 : (u - 0.5) * 2.0;
        const subject = firstHalf ? player : rival;
        const focus = this._tmpB.set(subject.pos.x, subject.pos.y + 1.25, subject.pos.z);
        const fwdX = Math.sin(subject.yaw);
        const fwdZ = Math.cos(subject.yaw);
        const rightX = Math.cos(subject.yaw);
        const rightZ = -Math.sin(subject.yaw);
        const sweep = (localT - 0.5) * 2.6;
        const desired = this._tmpA.set(
          focus.x + fwdX * 4.1 + rightX * sweep,
          focus.y + 0.35 + localT * 0.45,
          focus.z + fwdZ * 4.1 + rightZ * sweep
        );
        const minY = sampleFloorOrWaterY(zoneId, desired.x, desired.z) + 1.1;
        if (desired.y < minY) desired.y = minY;
        this.pos.lerp(desired, Math.min(1, dt * 7.5));
        this.lookTarget.lerp(focus, Math.min(1, dt * 9.5));
        this._setFov(46, dt);
        this._applyCameraWithShake();
        return;
      }
    }

    // 2b. Dramatic Post-KO / Victory Cinematic Orbit Camera
    if (sim.matchOver) {
      const winner = sim.fighters[sim.winnerSlot] || player;
      const loser = sim.fighters[1 - (sim.winnerSlot >= 0 ? sim.winnerSlot : 0)] || rival;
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

    // 2c. Meteor Ultimate Dramatic Close-Up & Whip-Pan Cinematic Cut!
    if (this.meteorCut.active) {
      this.meteorCut.elapsed += dt;
      if (this.meteorCut.elapsed >= this.meteorCut.duration) {
        this.meteorCut.active = false;
      } else {
        const caster = sim.fighters[this.meteorCut.slot] || player;
        const target = sim.fighters[1 - this.meteorCut.slot] || rival;
        const u = this.meteorCut.elapsed / this.meteorCut.duration;
        const fwd = this._tmpC.set(caster.facingDir?.x || Math.sin(caster.yaw), 0, caster.facingDir?.z || Math.cos(caster.yaw));
        if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, 1);
        else fwd.normalize();
        const side = this._tmpD.set(-fwd.z, 0, fwd.x).normalize();

        if (u < 0.44) {
          // Phase 1: Intense heroic low-angle close-up on caster unleashing Meteor Ultimate!
          const focus = this._tmpB.set(caster.pos.x, caster.pos.y + 1.32, caster.pos.z);
          const desired = this._tmpA.copy(focus).addScaledVector(fwd, 3.8).addScaledVector(side, 1.85);
          desired.y -= 0.25;
          const minY = sampleFloorOrWaterY(zoneId, desired.x, desired.z) + 1.25;
          if (desired.y < minY) desired.y = minY;
          this.pos.lerp(desired, Math.min(1, dt * 13.0));
          this.lookTarget.lerp(focus, Math.min(1, dt * 16.0));
          this._setFov(45, dt);
        } else {
          // Phase 2: Wide dramatic side-horizon whip-pan along the colossal beam / supernova!
          const mid = this._tmpB.set(
            caster.pos.x * 0.55 + target.pos.x * 0.45,
            caster.pos.y * 0.55 + target.pos.y * 0.45 + 1.35,
            caster.pos.z * 0.55 + target.pos.z * 0.45
          );
          const desired = this._tmpA.copy(mid).addScaledVector(side, 15.5).addScaledVector(fwd, -4.5);
          desired.y += 2.6;
          const minY = sampleFloorOrWaterY(zoneId, desired.x, desired.z) + 1.8;
          if (desired.y < minY) desired.y = minY;
          this.pos.lerp(desired, Math.min(1, dt * 9.5));
          this.lookTarget.lerp(mid, Math.min(1, dt * 12.5));
          this._setFov(58, dt);
        }
        this._applyCameraWithShake();
        return;
      }
    }

    // 2d. 2v2 Tag-Switch Crisp Side-Whip Partner Entry Cut!
    if (this.tagCut.active) {
      this.tagCut.elapsed += dt;
      if (this.tagCut.elapsed >= this.tagCut.duration) {
        this.tagCut.active = false;
      } else {
        const activeF = sim.fighters[this.tagCut.slot] || player;
        const focus = this._tmpB.set(activeF.pos.x, activeF.pos.y + 1.25, activeF.pos.z);
        const fwd = this._tmpC.set(Math.sin(activeF.yaw), 0, Math.cos(activeF.yaw)).normalize();
        const side = this._tmpD.set(-fwd.z, 0, fwd.x).normalize();
        const whip = (1.0 - this.tagCut.elapsed / this.tagCut.duration) * 2.2;
        const desired = this._tmpA.copy(focus).addScaledVector(fwd, -4.6).addScaledVector(side, 2.8 + whip);
        desired.y += 1.15;
        const minY = sampleFloorOrWaterY(zoneId, desired.x, desired.z) + 1.35;
        if (desired.y < minY) desired.y = minY;
        this.pos.lerp(desired, Math.min(1, dt * 14.0));
        this.lookTarget.lerp(focus, Math.min(1, dt * 16.0));
        this._setFov(54, dt);
        this._applyCameraWithShake();
        return;
      }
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

    // 3b. Close-Range DRAGON RUSH MELEE CLASH Dynamic Perpendicular Orbit Camera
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

    // 3c. Heroic Side-Whip Warrior Throw Framing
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

    // 4. Super Saiyan / Awakening Transformation Close-Up Impact Camera!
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

    // 5. Signature Over-The-Shoulder 3D Lock-On Battle Camera (with World Tournament Ring-Edge Framing!)
    const pHead = this._tmpA.set(player.pos.x, player.pos.y + 1.45, player.pos.z);
    const isPursuit = player.state === 'dragon_pursuit';
    let targetFov = this.baseFov;

    // Detect World Tournament Ring-Out edge proximity so painted perimeter stays unmistakably in frame!
    let ringEdgeFactor = 0.0;
    if (zoneId === 'tournament') {
      const edgeP = Math.max(Math.abs(player.pos.x), Math.abs(player.pos.z));
      const edgeR = Math.max(Math.abs(rival.pos.x), Math.abs(rival.pos.z));
      const maxEdge = Math.max(edgeP, edgeR);
      if (maxEdge > 12.5) {
        ringEdgeFactor = Math.min(1.0, (maxEdge - 12.5) / 6.0);
      }
    }

    if (lockOn) {
      const rHead = this._tmpB.set(rival.pos.x, rival.pos.y + 1.25, rival.pos.z);
      const toRival = this._tmpC.copy(rHead).sub(pHead);
      const dist = Math.max(toRival.length(), 0.01);
      const dir = toRival.divideScalar(dist);

      this._tmpRight.crossVectors(dir, this._worldUp);
      if (this._tmpRight.lengthSq() < 1e-4) this._tmpRight.set(1, 0, 0);
      else this._tmpRight.normalize();

      const isDashing = player.state === 'dragon_dash';
      const backDist =
        (isPursuit
          ? 4.75
          : isDashing
            ? 7.8
            : dist < 6.0
              ? 5.9
              : Math.min(8.4, 6.2 + dist * 0.025)) +
        ringEdgeFactor * 2.1;
      const rightOff = isPursuit ? 0.96 : 1.42;
      const upOff = (isPursuit ? 1.25 : 1.72) - dir.y * 1.15 + ringEdgeFactor * 1.85;

      const desiredPos = this._tmpD
        .copy(pHead)
        .addScaledVector(dir, -backDist)
        .addScaledVector(this._tmpRight, rightOff);
      desiredPos.y += upOff;

      const floorY = sampleFloorOrWaterY(zoneId, desiredPos.x, desiredPos.z) + 1.45;
      if (desiredPos.y < floorY) desiredPos.y = floorY;

      const lookBlend = isPursuit ? 0.72 : dist < 14.0 ? 0.62 : 0.78;
      const desiredLook = this._tmpE.copy(pHead).lerp(rHead, lookBlend);
      if (ringEdgeFactor > 0.05) {
        desiredLook.y -= ringEdgeFactor * 0.55; // Tilt slightly downward toward painted ring edge
      }

      const spring = isPursuit ? 15.0 : isDashing ? 11.5 : 8.5;
      this.pos.lerp(desiredPos, Math.min(1, dt * spring));
      this.lookTarget.lerp(desiredLook, Math.min(1, dt * (isPursuit ? 14.5 : 11.0)));
      targetFov = isPursuit
        ? Math.min(84, this.baseFov + 14)
        : isDashing
          ? Math.min(82, this.baseFov + 11)
          : player.state === 'ki_charge'
            ? Math.max(48, this.baseFov - 6)
            : this.baseFov + ringEdgeFactor * 4.0;
    } else {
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
        ? Math.min(84, this.baseFov + 14)
        : isDashing
          ? Math.min(82, this.baseFov + 12)
          : Math.min(80, this.baseFov + 2);
    }

    this._setFov(targetFov, dt);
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
    const shake = this.trauma * this.trauma * this.shakeScale;
    const sx = (Math.sin(this.time * 43.0) + Math.cos(this.time * 67.0)) * 0.24 * shake;
    const sy = (Math.cos(this.time * 39.0) + Math.sin(this.time * 59.0)) * 0.20 * shake;
    this.camera.position.set(this.pos.x + sx, this.pos.y + sy, this.pos.z);
    this.camera.lookAt(this.lookTarget.x + sx * 0.35, this.lookTarget.y + sy * 0.35, this.lookTarget.z);
  }

  _applyLookDevPreset(presetId, sim, fighterRoots, zoneId) {
    const p0 = sim.fighters[0];
    const p1 = sim.fighters[1];
    this.camera.fov = 56;
    if (presetId === 'overall_gameplay' || presetId === 'ui_hud_and_menu') {
      if (this.cyclorama) this.cyclorama.setVisible(false);
      const a = new THREE.Vector3(p0.pos.x, p0.pos.y + 1.38, p0.pos.z);
      const b = new THREE.Vector3(p1.pos.x, p1.pos.y + 1.25, p1.pos.z);
      const dir = b.clone().sub(a).normalize();
      const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
      this.camera.fov = presetId === 'ui_hud_and_menu' ? 56 : 51;
      this.camera.position.copy(a).addScaledVector(dir, presetId === 'ui_hud_and_menu' ? -5.8 : -1.92).addScaledVector(right, presetId === 'ui_hud_and_menu' ? 1.35 : 0.72);
      this.camera.position.y = a.y + (presetId === 'ui_hud_and_menu' ? 1.45 : 0.66);
      this.camera.lookAt(a.clone().lerp(b, 0.62).add(new THREE.Vector3(0, presetId === 'ui_hud_and_menu' ? -0.35 : -1.62, 0)));
    } else if (presetId === 'environment_vista') {
      if (this.cyclorama) this.cyclorama.setVisible(false);
      this.camera.fov = 56;
      this.camera.position.set(-34, 16.5, 36);
      this.camera.lookAt(14, 12.2, -30);
    } else if (presetId === 'environment_detail') {
      if (this.cyclorama) this.cyclorama.setVisible(false);
      this.camera.fov = 50;
      const y = sampleFloorOrWaterY(zoneId, -22, 10);
      this.camera.position.set(-22, y + 3.4, 10);
      this.camera.lookAt(0, y + 3.6, -24);
    } else if (presetId === 'character_hero') {
      const focus = new THREE.Vector3(p0.pos.x, p0.pos.y + 0.89, p0.pos.z);
      if (this.cyclorama) this.cyclorama.setVisible(true, focus);
      const fwd = new THREE.Vector3(Math.sin(p0.yaw), 0, Math.cos(p0.yaw)).normalize();
      const rgt = new THREE.Vector3(fwd.z, 0, -fwd.x);
      this.camera.fov = 34.4;
      this.camera.position.copy(focus).addScaledVector(fwd, 2.86).addScaledVector(rgt, 0.28);
      this.camera.position.y = p0.pos.y + 0.90;
      this.camera.lookAt(p0.pos.x, p0.pos.y + 0.88, p0.pos.z);
    } else if (presetId === 'character_action_roster') {
      if (this.cyclorama) this.cyclorama.setVisible(false);
      const gy = sampleFloorOrWaterY(zoneId, -18, 18);
      this.camera.fov = 41;
      this.camera.position.set(-18.0, gy + 1.05, 22.8);
      this.camera.lookAt(-18.0, gy + 1.00, 18.0);
    } else if (presetId === 'tournament_ring') {
      if (this.cyclorama) this.cyclorama.setVisible(false);
      this.camera.fov = 54;
      this.camera.position.set(-24.0, 14.5, 28.0);
      this.camera.lookAt(0, 3.2, 0);
    } else if (presetId === 'dying_namek') {
      if (this.cyclorama) this.cyclorama.setVisible(false);
      this.camera.fov = 56;
      this.camera.position.set(-28.0, 16.0, 32.0);
      this.camera.lookAt(4.0, 6.5, -18.0);
    } else if (presetId === 'time_chamber') {
      if (this.cyclorama) this.cyclorama.setVisible(false);
      this.camera.fov = 52;
      this.camera.position.set(-16.0, 8.5, 28.0);
      this.camera.lookAt(0, 6.0, -34.0);
    }
    this.camera.updateProjectionMatrix();
  }
}
