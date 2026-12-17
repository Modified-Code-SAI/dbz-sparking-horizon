/**
 * True Third-Person Over-The-Shoulder 3D Lock-On DBZ Battle Camera
 * (Inspired by Dragon Ball: Sparking! ZERO, DBZ: Kakarot & Budokai Tenkaichi 3).
 *
 * Features:
 *  - Over-the-shoulder 3D framing looking past player fighter directly toward locked rival
 *    across 360-degree horizontal and 0m..145m sky verticality (ZERO 2D side-view lock!).
 *  - Dynamic FOV warp: 62 deg neutral -> 73 deg Dragon Dash -> 50 deg Beam Clash / Awakening.
 *  - Dramatic cinematic Beam Clash side-orbit framing both straining fighters + clash sphere.
 *  - Pointer-lock-free mouse drag orbit when Z-Search is unlocked.
 *  - Terrain/water anti-clip clamping & Trauma-squared Perlin camera shake.
 *  - All 5 Stage 2 `setLookDevCamera` presets + `createCalibratedLookDevCyclorama`.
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
    this.currentFov = 62;
    this.trauma = 0;
    this.shakeScale = 1.0;
    this.introDurationSec = 4.0;
    this.introTimerSec = 0;
    this._introSnapPending = false;
    this.time = 0;
    this.freeYaw = 0;
    this.freePitch = 0.14;
    this.lookDevPreset = null;
    this._tmpA = new THREE.Vector3();
    this._tmpB = new THREE.Vector3();
    this._tmpC = new THREE.Vector3();
    this._tmpD = new THREE.Vector3();
    this._tmpE = new THREE.Vector3();
    this._tmpRight = new THREE.Vector3();
    this._worldUp = new THREE.Vector3(0, 1, 0);
  }

  addTrauma(amount) {
    this.trauma = Math.min(1.0, this.trauma + amount);
  }

  /**
   * Starts a skippable live-3D pre-fight dramatic face-off sweep (default 4.0s).
   */
  startIntroFaceOff(durationSec = 4.0) {
    const dur = Math.max(0.5, Math.min(8.0, Number(durationSec) || 4.0));
    this.introDurationSec = dur;
    this.introTimerSec = dur;
    this._introSnapPending = false;
    return dur;
  }

  /**
   * Immediately skips the pre-fight dramatic face-off and snaps cleanly behind the player.
   */
  skipIntroFaceOff(sim = null, localSlot = 0) {
    this.introTimerSec = 0;
    if (sim) {
      this._introSnapPending = false;
      this.snapToPlayer(sim, localSlot);
    } else {
      this._introSnapPending = true;
    }
  }

  isIntroFaceOffActive() {
    return this.introTimerSec > 0;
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

    // 1. Look-Dev 5-Plate Verification Presets (exact framing parity with assets/references/01..05)
    if (this.lookDevPreset) {
      this._applyLookDevPreset(this.lookDevPreset, sim, fighterRoots, zoneId);
      return;
    }
    if (this.cyclorama) this.cyclorama.setVisible(false);

    // 2. Attract / Title Screen Heroic Live-3D Right-Side Showcase Camera (Sparking! ZERO style!)
    // Frames the selected sculpted 3D warrior heroically across the open right 65% of the viewport
    // with the monolithic sandstone arch, turquoise canyon river, and anime clouds sweeping behind!
    if (isAttract) {
      const heroY = player.pos.y;
      const sway = Math.sin(this.time * 0.32) * 0.34;
      const fwdX = Math.sin(player.yaw);
      const fwdZ = Math.cos(player.yaw);
      const rightX = Math.cos(player.yaw);
      const rightZ = -Math.sin(player.yaw);

      // Place camera 4.3m in front of the selected fighter at heroic waist-level upward angle (peeks cleanly under bangs so pupils read crisp!)
      const camX = player.pos.x + fwdX * 4.2 + rightX * (-1.15 + sway);
      const camZ = player.pos.z + fwdZ * 4.2 + rightZ * (-1.15 + sway);
      let camY = heroY + 0.96;
      const minY = sampleFloorOrWaterY(zoneId, camX, camZ) + 0.85;
      if (camY < minY) camY = minY;

      const desired = this._tmpA.set(camX, camY, camZ);
      // Aim slightly to the left of the warrior so they occupy the right ~62% open column cleanly!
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

    if (this._introSnapPending) {
      this._introSnapPending = false;
      this.snapToPlayer(sim, localSlot);
    }

    // 2a. Skippable 4.0s Live-3D Pre-Fight Dramatic Face-Off Sweep (Hero -> Rival -> 2-Warrior Standoff -> OTS)
    if (!isAttract && this.introTimerSec > 0 && !sim.matchOver) {
      const totalDur = Math.max(0.5, this.introDurationSec || 1.9);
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
        const dist = 3.95 - u * 0.3;
        const desired = this._tmpA.set(fx + Math.sin(ang) * dist, fy + 0.28 + Math.sin(u * Math.PI) * 0.25, fz + Math.cos(ang) * dist);
        const minY = sampleFloorOrWaterY(zoneId, desired.x, desired.z) + 1.05;
        if (desired.y < minY) desired.y = minY;
        this.pos.lerp(desired, Math.min(1, dt * 9.0));
        this.lookTarget.lerp(this._tmpB.set(fx, fy, fz), Math.min(1, dt * 11.0));
        this._setFov(48, dt);
      } else {
        // Beat 3: Dramatic two-fighter standoff sweep settling seamlessly into over-the-shoulder combat stance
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

        // Wide side-standoff start position -> OTS player combat end position
        const mid = this._tmpE.copy(pHead).lerp(rHead, 0.5);
        const widePosX = mid.x + this._tmpRight.x * Math.min(14.0, Math.max(8.5, distBetween * 0.65));
        const widePosY = mid.y + 1.85;
        const widePosZ = mid.z + this._tmpRight.z * Math.min(14.0, Math.max(8.5, distBetween * 0.65));

        const otsPos = this._tmpA
          .copy(pHead)
          .addScaledVector(dir, -6.2)
          .addScaledVector(this._tmpRight, 1.42);
        otsPos.y += 1.72 - dir.y * 1.15;

        const desired = this._tmpA.set(
          widePosX + (otsPos.x - widePosX) * smoothU,
          widePosY + (otsPos.y - widePosY) * smoothU,
          widePosZ + (otsPos.z - widePosZ) * smoothU
        );
        const minY = sampleFloorOrWaterY(zoneId, desired.x, desired.z) + 1.35;
        if (desired.y < minY) desired.y = minY;
        const aimEnd = this._tmpE.copy(pHead).lerp(rHead, 0.68);
        const aimStartX = (pHead.x + rHead.x) * 0.5;
        const aimStartY = (pHead.y + rHead.y) * 0.5;
        const aimStartZ = (pHead.z + rHead.z) * 0.5;
        this.pos.lerp(desired, Math.min(1, dt * 10.5));
        this.lookTarget.lerp(
          this._tmpB.set(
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

    // 2b. Dramatic Post-KO / Victory Cinematic Orbit Camera (keeps 3D world alive and fluid on KO!)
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

    // 5. Signature Over-The-Shoulder 3D Lock-On Battle Camera (Sparking! ZERO / BT3)
    const pHead = this._tmpA.set(player.pos.x, player.pos.y + 1.45, player.pos.z);
    const isPursuit = player.state === 'dragon_pursuit' || player.state === 'z_burst_flank';
    const baseFov = this.baseFov || 62;
    let targetFov = baseFov;

    if (lockOn) {
      const rHead = this._tmpB.set(rival.pos.x, rival.pos.y + 1.25, rival.pos.z);
      const toRival = this._tmpC.copy(rHead).sub(pHead);
      const dist = Math.max(toRival.length(), 0.01);
      const dir = toRival.divideScalar(dist);

      // Right shoulder vector perpendicular to 3D line-of-sight
      this._tmpRight.crossVectors(dir, this._worldUp);
      if (this._tmpRight.lengthSq() < 1e-4) this._tmpRight.set(1, 0, 0);
      else this._tmpRight.normalize();

      const isDashing = player.state === 'dragon_dash';
      // Dragon Pursuit tightens behind player into a fierce `FOV 76` high-speed slipstream chase tuck!
      const backDist = isPursuit
        ? 4.75
        : isDashing
          ? 7.8
          : dist < 6.0
            ? 5.9
            : Math.min(8.4, 6.2 + dist * 0.025);
      const rightOff = isPursuit ? 0.96 : 1.42;
      const upOff = (isPursuit ? 1.25 : 1.72) - dir.y * 1.15;

      const desiredPos = this._tmpD
        .copy(pHead)
        .addScaledVector(dir, -backDist)
        .addScaledVector(this._tmpRight, rightOff);
      desiredPos.y += upOff;

      // Clamp smoothly above terrain & water surface so camera NEVER clips underground
      const floorY = sampleFloorOrWaterY(zoneId, desiredPos.x, desiredPos.z) + 1.45;
      if (desiredPos.y < floorY) desiredPos.y = floorY;

      // Aim point blends rival position with forward shoulder sightline so both fighters stay crisp in frame
      const lookBlend = isPursuit ? 0.72 : dist < 14.0 ? 0.62 : 0.78;
      const desiredLook = this._tmpE.copy(pHead).lerp(rHead, lookBlend);

      const spring = isPursuit ? 15.0 : isDashing ? 11.5 : 8.5;
      this.pos.lerp(desiredPos, Math.min(1, dt * spring));
      this.lookTarget.lerp(desiredLook, Math.min(1, dt * (isPursuit ? 14.5 : 11.0)));
      targetFov = isPursuit
        ? Math.min(94, baseFov + 14)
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
      // Exact Over-The-Shoulder 3D aerial standoff matching Plate 01 (close Goku shoulder + rich canyon cliffs + Vegeta!)
      if (this.cyclorama) this.cyclorama.setVisible(false);
      const a = new THREE.Vector3(p0.pos.x, p0.pos.y + 1.38, p0.pos.z);
      const b = new THREE.Vector3(p1.pos.x, p1.pos.y + 1.25, p1.pos.z);
      const dir = b.clone().sub(a).normalize();
      const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
      this.camera.fov = 52;
      this.camera.position.copy(a).addScaledVector(dir, -1.92).addScaledVector(right, 0.72);
      this.camera.position.y = a.y + 0.48;
      this.camera.lookAt(a.clone().lerp(b, 0.62).add(new THREE.Vector3(0, -1.18, 0)));
    } else if (presetId === 'environment_vista') {
      // Sweeping elevated canyon & river vista matching Plate 02 (airy bright sky top 40%, red-ochre canyon left, river right!)
      if (this.cyclorama) this.cyclorama.setVisible(false);
      this.camera.fov = 56;
      this.camera.position.set(-34, 16.5, 36);
      this.camera.lookAt(14, 12.2, -30);
    } else if (presetId === 'environment_detail') {
      // Unobstructed sunlit cracked 1024px sandstone plateau foreground looking toward Hero Stone Arch & river (Plate 03!)
      if (this.cyclorama) this.cyclorama.setVisible(false);
      this.camera.fov = 50;
      const y = sampleFloorOrWaterY(zoneId, -22, 10);
      this.camera.position.set(-22, y + 3.4, 10);
      this.camera.lookAt(0, y + 3.6, -24);
    } else if (presetId === 'character_hero') {
      // Calibrated Linear Studio Cyclorama full-body 3/4 hero lookdev matching Plate 04 (100% uncropped hair-to-boots!)
      const focus = new THREE.Vector3(p0.pos.x, p0.pos.y + 0.89, p0.pos.z);
      if (this.cyclorama) this.cyclorama.setVisible(true, focus);
      const fwd = new THREE.Vector3(Math.sin(p0.yaw), 0, Math.cos(p0.yaw)).normalize();
      const rgt = new THREE.Vector3(fwd.z, 0, -fwd.x);
      this.camera.fov = 34.4;
      this.camera.position.copy(focus).addScaledVector(fwd, 2.86).addScaledVector(rgt, 0.28);
      this.camera.position.y = p0.pos.y + 0.90;
      this.camera.lookAt(p0.pos.x, p0.pos.y + 0.88, p0.pos.z);
    } else if (presetId === 'character_action_roster') {
      // 4-Fighter Roster Lineup grounded on twilight sunset canyon plateau (fills ~80% height matching Plate 05!)
      if (this.cyclorama) this.cyclorama.setVisible(false);
      const gy = sampleFloorOrWaterY(zoneId, -18, 18);
      this.camera.fov = 41;
      this.camera.position.set(-18.0, gy + 1.05, 22.8);
      this.camera.lookAt(-18.0, gy + 1.00, 18.0);
    } else if (presetId === 'ui_hud_and_menu') {
      // Plate 06 Live-3D Left-Blade Title/HUD framing: hero occupies right 65% sunlit canyon overlook
      if (this.cyclorama) this.cyclorama.setVisible(false);
      this.camera.fov = 48;
      const fwdX = Math.sin(p0.yaw);
      const fwdZ = Math.cos(p0.yaw);
      const rightX = Math.cos(p0.yaw);
      const rightZ = -Math.sin(p0.yaw);
      this.camera.position.set(p0.pos.x + fwdX * 4.2 - rightX * 1.15, p0.pos.y + 1.02, p0.pos.z + fwdZ * 4.2 - rightZ * 1.15);
      this.camera.lookAt(p0.pos.x - rightX * 0.72, p0.pos.y + 1.08, p0.pos.z - rightZ * 0.72);
    }
    this.camera.updateProjectionMatrix();
  }
}
