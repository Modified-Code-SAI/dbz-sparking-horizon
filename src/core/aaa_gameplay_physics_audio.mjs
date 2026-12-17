/**
 * AAA Gameplay Feel, Deterministic Physics, Analytical Two-Bone IK & Procedural Audio Studio Kernel
 * Copy directly into `src/core/aaa_gameplay_physics_audio.js` in any Three.js (3D, Open-World, or 2.5D) build.
 * Zero hard dependency on global DOM at import time so pure math/physics/IK classes run natively in `node --test`!
 */

import { DBZAudioDirector } from '../audio/dbzAudioDirector.mjs';

// ---------------------------------------------------------------------------
// 1. Lightweight Vector3 Math Helpers (works identically with THREE.Vector3 or plain {x,y,z})
// ---------------------------------------------------------------------------
export function v3(x = 0, y = 0, z = 0) {
  return { x, y, z };
}
export function vAdd(a, b) {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}
export function vSub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
export function vScale(a, s) {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}
export function vDot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
export function vCross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}
export function vLen(a) {
  return Math.hypot(a.x, a.y, a.z);
}
export function vNorm(a) {
  const l = Math.hypot(a.x, a.y, a.z);
  return l > 1e-7 ? { x: a.x / l, y: a.y / l, z: a.z / l } : { x: 0, y: 1, z: 0 };
}
export function vLerp(a, b, t) {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

// ---------------------------------------------------------------------------
// 2. Fixed-Timestep Simulation Loop + Hit-Stop Time Dilation ("Game Juice")
// ---------------------------------------------------------------------------
export class FixedTimestepEngine {
  constructor({ fixedHz = 60, maxFrameDelta = 0.05 } = {}) {
    this.fixedDt = 1.0 / fixedHz;
    this.maxFrameDelta = maxFrameDelta;
    this.accumulator = 0.0;
    this.hitStopRemaining = 0.0;
    this.hitStopScale = 0.05;
    this.elapsedSimSec = 0.0;
    this.frameHistoryMs = [];
  }

  /**
   * Freezes or ultra-slows simulation for 35-70ms on heavy melee/ballistic/spell impacts.
   */
  triggerHitStop(durationMs = 48, slowScale = 0.04) {
    this.hitStopRemaining = Math.max(this.hitStopRemaining, durationMs / 1000.0);
    this.hitStopScale = slowScale;
  }

  step(rawDeltaSec, stepCallback) {
    const clamped = Math.min(Math.max(rawDeltaSec, 0.0), this.maxFrameDelta);
    this.frameHistoryMs.push(rawDeltaSec * 1000.0);
    if (this.frameHistoryMs.length > 180) this.frameHistoryMs.shift();

    let effectiveDt = clamped;
    if (this.hitStopRemaining > 0.0) {
      this.hitStopRemaining = Math.max(0.0, this.hitStopRemaining - clamped);
      effectiveDt *= this.hitStopScale;
    }

    this.accumulator += effectiveDt;
    let substeps = 0;
    while (this.accumulator >= this.fixedDt && substeps < 8) {
      stepCallback(this.fixedDt, this.elapsedSimSec);
      this.elapsedSimSec += this.fixedDt;
      this.accumulator -= this.fixedDt;
      substeps++;
    }
    return this.accumulator / this.fixedDt; // alpha in [0, 1) for visual render interpolation
  }

  getTimingMetrics() {
    if (this.frameHistoryMs.length === 0) return { fps: 60, p95FrameMs: 16.6 };
    const sorted = [...this.frameHistoryMs].sort((a, b) => a - b);
    const meanMs = sorted.reduce((s, v) => s + v, 0) / sorted.length;
    const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
    return {
      fps: Math.round(1000.0 / Math.max(meanMs, 1.0)),
      p95FrameMs: +p95.toFixed(2),
    };
  }
}

// ---------------------------------------------------------------------------
// 3. Unconditionally Stable Critically Damped Springs (Capes, Recoil, Suspension, Camera)
// ---------------------------------------------------------------------------
export class CriticallyDampedSpring {
  constructor(initial = 0, omega = 14.0) {
    this.value = initial;
    this.velocity = 0.0;
    this.omega = omega;
  }

  impulse(dv) {
    this.velocity += dv;
  }

  update(target, dt) {
    const w = this.omega;
    const x = this.value - target;
    const exp = Math.exp(-w * dt);
    const nextX = (x + (this.velocity + w * x) * dt) * exp;
    this.velocity = (this.velocity - (this.velocity + w * x) * w * dt) * exp;
    this.value = target + nextX;
    return this.value;
  }
}

export class SpringVec3 {
  constructor(init = { x: 0, y: 0, z: 0 }, omega = 14.0) {
    this.sx = new CriticallyDampedSpring(init.x, omega);
    this.sy = new CriticallyDampedSpring(init.y, omega);
    this.sz = new CriticallyDampedSpring(init.z, omega);
  }

  impulse(dv) {
    this.sx.impulse(dv.x || 0);
    this.sy.impulse(dv.y || 0);
    this.sz.impulse(dv.z || 0);
  }

  update(target, dt) {
    return {
      x: this.sx.update(target.x, dt),
      y: this.sy.update(target.y, dt),
      z: this.sz.update(target.z, dt),
    };
  }
}

// ---------------------------------------------------------------------------
// 4. Exact Analytical 3D Two-Bone Law-of-Cosines IK Solver (Foot Placement & Aim/Arm Reach)
// ---------------------------------------------------------------------------
export function solveTwoBoneIK(rootPos, targetPos, poleVector, lenUpper, lenLower) {
  const toTarget = vSub(targetPos, rootPos);
  const rawDist = vLen(toTarget);
  const minReach = Math.abs(lenUpper - lenLower) + 1e-4;
  const maxReach = lenUpper + lenLower - 1e-4;
  const dist = Math.min(Math.max(rawDist, minReach), maxReach);

  const dir = rawDist > 1e-6 ? vScale(toTarget, 1.0 / rawDist) : { x: 0, y: -1, z: 0 };

  // Orthogonal bend plane from poleVector
  let planeNormal = vCross(dir, poleVector);
  if (vLen(planeNormal) < 1e-5) {
    planeNormal = vCross(dir, Math.abs(dir.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 });
  }
  planeNormal = vNorm(planeNormal);
  const bendDir = vNorm(vCross(planeNormal, dir));

  // Law of Cosines for upper bone angle alpha
  const cosAlpha = Math.min(
    1.0,
    Math.max(-1.0, (lenUpper * lenUpper + dist * dist - lenLower * lenLower) / (2.0 * lenUpper * dist))
  );
  const sinAlpha = Math.sqrt(Math.max(0.0, 1.0 - cosAlpha * cosAlpha));

  const midJointPos = vAdd(
    rootPos,
    vAdd(vScale(dir, cosAlpha * lenUpper), vScale(bendDir, sinAlpha * lenUpper))
  );
  const effectorPos = vAdd(rootPos, vScale(dir, dist));

  return {
    midJointPos,
    effectorPos,
    upperDir: vNorm(vSub(midJointPos, rootPos)),
    lowerDir: vNorm(vSub(effectorPos, midJointPos)),
    clamped: rawDist > maxReach || rawDist < minReach,
  };
}

// ---------------------------------------------------------------------------
// 5. Tactile Character Controller with Swept CCD, Wall-Slide, Coyote Time & Jump Buffering
// ---------------------------------------------------------------------------
export class SweepCapsuleCollider {
  constructor({
    radius = 0.42,
    height = 1.75,
    gravity = -24.0,
    moveSpeed = 7.5,
    accelGround = 42.0,
    accelAir = 16.0,
    jumpSpeed = 9.4,
    coyoteTimeSec = 0.13,
    jumpBufferSec = 0.14,
    maxSlopeCos = 0.58,
  } = {}) {
    this.radius = radius;
    this.height = height;
    this.gravity = gravity;
    this.moveSpeed = moveSpeed;
    this.accelGround = accelGround;
    this.accelAir = accelAir;
    this.jumpSpeed = jumpSpeed;
    this.coyoteTimeSec = coyoteTimeSec;
    this.jumpBufferSec = jumpBufferSec;
    this.maxSlopeCos = maxSlopeCos;

    this.prevPos = { x: 0, y: 0, z: 0 };
    this.pos = { x: 0, y: 0, z: 0 };
    this.vel = { x: 0, y: 0, z: 0 };
    this.grounded = false;
    this.coyoteTimer = 0.0;
    this.jumpBufferTimer = 0.0;
  }

  queueJump() {
    this.jumpBufferTimer = this.jumpBufferSec;
  }

  /**
   * Steps deterministic character movement with sub-stepped CCD against `aabbObstacles`
   * (`[{minX, maxX, minY, maxY, minZ, maxZ}]`) and `heightFn(x, z)`.
   */
  step(dt, wishDirXZ, speedMultiplier = 1.0, heightFn = () => 0.0, aabbObstacles = []) {
    this.prevPos = { ...this.pos };

    // Smooth responsive acceleration / deceleration curves (zero floaty ice-skating)
    const wishLen = Math.hypot(wishDirXZ.x, wishDirXZ.z);
    const nx = wishLen > 1e-5 ? wishDirXZ.x / wishLen : 0;
    const nz = wishLen > 1e-5 ? wishDirXZ.z / wishLen : 0;
    const targetVx = nx * this.moveSpeed * speedMultiplier;
    const targetVz = nz * this.moveSpeed * speedMultiplier;
    const accel = this.grounded ? this.accelGround : this.accelAir;
    const blend = Math.min(1.0, accel * dt);

    this.vel.x += (targetVx - this.vel.x) * blend;
    this.vel.z += (targetVz - this.vel.z) * blend;
    this.vel.y += this.gravity * dt;

    this.coyoteTimer = this.grounded ? this.coyoteTimeSec : Math.max(0.0, this.coyoteTimer - dt);
    this.jumpBufferTimer = Math.max(0.0, this.jumpBufferTimer - dt);

    if (this.jumpBufferTimer > 0.0 && this.coyoteTimer > 0.0) {
      this.vel.y = this.jumpSpeed;
      this.grounded = false;
      this.coyoteTimer = 0.0;
      this.jumpBufferTimer = 0.0;
    }

    // Sub-stepped CCD integration prevents tunneling through thin walls at high dash/projectile speeds
    const stepDisp = Math.hypot(this.vel.x * dt, this.vel.y * dt, this.vel.z * dt);
    const substeps = Math.max(1, Math.min(6, Math.ceil(stepDisp / Math.max(this.radius * 0.5, 0.15))));
    const subDt = dt / substeps;

    this.grounded = false;
    for (let s = 0; s < substeps; s++) {
      this.pos.x += this.vel.x * subDt;
      this.pos.y += this.vel.y * subDt;
      this.pos.z += this.vel.z * subDt;

      // Resolve horizontal capsule push-out & wall-sliding against AABB obstacles
      for (const box of aabbObstacles) {
        if (this.pos.y + this.height <= box.minY || this.pos.y >= box.maxY) continue;
        const cx = Math.max(box.minX, Math.min(this.pos.x, box.maxX));
        const cz = Math.max(box.minZ, Math.min(this.pos.z, box.maxZ));
        const dx = this.pos.x - cx;
        const dz = this.pos.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 < this.radius * this.radius) {
          const d = Math.sqrt(d2);
          if (d > 1e-5) {
            const push = this.radius - d;
            const px = dx / d;
            const pz = dz / d;
            this.pos.x += px * push;
            this.pos.z += pz * push;
            const vn = this.vel.x * px + this.vel.z * pz;
            if (vn < 0) {
              this.vel.x -= px * vn;
              this.vel.z -= pz * vn;
            }
          } else {
            this.pos.x = box.maxX + this.radius;
          }
        }
      }

      // Ground heightfield & AABB top landing check
      let floorY = heightFn(this.pos.x, this.pos.z);
      for (const box of aabbObstacles) {
        if (
          this.pos.x + this.radius * 0.7 > box.minX &&
          this.pos.x - this.radius * 0.7 < box.maxX &&
          this.pos.z + this.radius * 0.7 > box.minZ &&
          this.pos.z - this.radius * 0.7 < box.maxZ &&
          this.prevPos.y >= box.maxY - 0.25
        ) {
          floorY = Math.max(floorY, box.maxY);
        }
      }

      if (this.pos.y <= floorY) {
        this.pos.y = floorY;
        if (this.vel.y < 0) this.vel.y = 0;
        this.grounded = true;
      }
    }

    return this.pos;
  }

  getInterpolatedPos(alpha) {
    return vLerp(this.prevPos, this.pos, alpha);
  }
}

// ---------------------------------------------------------------------------
// 6. Trauma-Squared Camera Shake, Terrain-Clamped Spring Arm & Look-Dev Presets
// ---------------------------------------------------------------------------
export class CameraTraumaRig {
  constructor(camera, { baseFov = 65, distance = 5.2, shoulderOffset = 0.65, heightOffset = 1.55 } = {}) {
    this.camera = camera;
    this.baseFov = baseFov;
    this.distance = distance;
    this.shoulderOffset = shoulderOffset;
    this.heightOffset = heightOffset;
    this.yaw = 0.0;
    this.pitch = 0.22;
    this.trauma = 0.0;
    this.time = 0.0;
    this.fovSpring = new CriticallyDampedSpring(baseFov, 12.0);
    this.posSpring = null;
    this.lockedPreset = null;
  }

  addTrauma(amount = 0.35) {
    this.trauma = Math.min(1.0, this.trauma + amount);
  }

  setLookDevPreset(presetName, focusPos = { x: 0, y: 1, z: 0 }) {
    if (!presetName || presetName === 'gameplay') {
      this.lockedPreset = null;
      return;
    }
    const presets = {
      // Canonical v7.1 Stage 2 <-> Stage 5 5-Plate Greenlight Camera Presets
      overall_gameplay: { offset: { x: 0, y: 3.4, z: 7.2 }, lookOffset: { x: 0, y: 1.2, z: -2.5 }, fov: this.baseFov },
      environment_vista: { offset: { x: -16, y: 9.5, z: 20 }, lookOffset: { x: 0, y: 2.4, z: -12 }, fov: 62 },
      environment_detail: { offset: { x: 3.8, y: 2.2, z: 4.6 }, lookOffset: { x: 0, y: 0.45, z: -1.8 }, fov: 55 },
      character_hero: { offset: { x: 1.85, y: 1.42, z: 2.45 }, lookOffset: { x: 0, y: 1.05, z: 0 }, fov: 46 },
      character_action_roster: { offset: { x: -3.8, y: 2.5, z: 5.2 }, lookOffset: { x: 0, y: 1.15, z: -1.2 }, fov: 58 },
      // Legacy aliases
      hero_vista: { offset: { x: -14, y: 8.5, z: 18 }, lookOffset: { x: 0, y: 2.0, z: -6 }, fov: 62 },
      character_front: { offset: { x: 0, y: 1.35, z: 3.1 }, lookOffset: { x: 0, y: 1.1, z: 0 }, fov: 46 },
      character_three_quarter: { offset: { x: 2.2, y: 1.5, z: 2.5 }, lookOffset: { x: 0, y: 1.05, z: 0 }, fov: 46 },
      combat_vfx: { offset: { x: -4.2, y: 2.8, z: 5.4 }, lookOffset: { x: 0, y: 1.1, z: -1.5 }, fov: 58 },
    };
    const p = presets[presetName] || presets.hero_vista;
    if (p.fov && this.camera) {
      this.camera.fov = p.fov;
      this.camera.updateProjectionMatrix();
    }
    this.lockedPreset = {
      pos: vAdd(focusPos, p.offset),
      look: vAdd(focusPos, p.lookOffset),
    };
    this.camera.position.set(this.lockedPreset.pos.x, this.lockedPreset.pos.y, this.lockedPreset.pos.z);
    this.camera.lookAt(this.lockedPreset.look.x, this.lockedPreset.look.y, this.lockedPreset.look.z);
  }

  update(dt, targetPos, { sprinting = false, heightFn = () => 0.0 } = {}) {
    if (this.lockedPreset) {
      this.camera.position.set(this.lockedPreset.pos.x, this.lockedPreset.pos.y, this.lockedPreset.pos.z);
      this.camera.lookAt(this.lockedPreset.look.x, this.lockedPreset.look.y, this.lockedPreset.look.z);
      return;
    }
    this.time += dt;
    this.trauma = Math.max(0.0, this.trauma - dt * 1.45);
    const shake = this.trauma * this.trauma; // trauma^2 curve feels punchy without nauseating tail

    const desiredFov = sprinting ? this.baseFov + 7.5 : this.baseFov;
    this.camera.fov = this.fovSpring.update(desiredFov, dt);
    this.camera.updateProjectionMatrix();

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const cosP = Math.cos(this.pitch);
    const sinP = Math.sin(this.pitch);

    const pivot = {
      x: targetPos.x + cosY * this.shoulderOffset,
      y: targetPos.y + this.heightOffset,
      z: targetPos.z - sinY * this.shoulderOffset,
    };
    const desiredCam = {
      x: pivot.x + sinY * cosP * this.distance,
      y: pivot.y + sinP * this.distance,
      z: pivot.z + cosY * cosP * this.distance,
    };

    // Terrain anti-clip floor clamp (+0.45m clearance above hillside/ground)
    const minGroundY = heightFn(desiredCam.x, desiredCam.z) + 0.45;
    if (desiredCam.y < minGroundY) desiredCam.y = minGroundY;

    if (!this.posSpring) this.posSpring = new SpringVec3(desiredCam, 20.0);
    const smoothPos = this.posSpring.update(desiredCam, dt);

    const sx = (Math.sin(this.time * 43.0) + Math.cos(this.time * 29.0)) * 0.14 * shake;
    const sy = (Math.cos(this.time * 37.0) + Math.sin(this.time * 53.0)) * 0.14 * shake;

    this.camera.position.set(smoothPos.x + sx, smoothPos.y + sy, smoothPos.z);
    this.camera.lookAt(
      targetPos.x - sinY * 6.0,
      pivot.y - sinP * 3.2 + sy * 0.5,
      targetPos.z - cosY * 6.0
    );
  }
}

// ---------------------------------------------------------------------------
// 7. Procedural 3D HRTF Spatial Audio, Convolution Reverb & 4-Stem Adaptive Music Studio
// ---------------------------------------------------------------------------
export class AAAProceduralAudioStudio {
  constructor() {
    this.ctx = null;
    this.unlocked = false;
    this.buses = {};
    this.musicIntensity = 0.15;
    this.director = new DBZAudioDirector();
    this._pendingMusic = null;
  }

  unlock(injectedCtx = null) {
    if (this.unlocked && this.ctx) {
      if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
        this.ctx.resume();
      }
      return true;
    }
    const AudioCtx = injectedCtx
      ? null
      : (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
    if (!injectedCtx && !AudioCtx) return false;

    this.ctx = injectedCtx || new AudioCtx();
    if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
      this.ctx.resume();
    }

    this.director.attachContext(this.ctx);

    // Expose backward-compatible bus aliases pointing at the 5-bus userGain / input nodes
    this.buses = {
      master: this.director.masterComp,
      sfx: this.director.buses.sfx.input,
      voices: this.director.buses.voices.input,
      ambience: this.director.buses.ambience.input,
      music: this.director.buses.music.input,
      ui: this.director.buses.ui.input,
    };

    const rate = this.ctx.sampleRate || 44100;
    if (typeof this.ctx.createBuffer === 'function') {
      this._noiseBuf = this.ctx.createBuffer(1, rate * 2, rate);
      const nd = this._noiseBuf.getChannelData(0);
      for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2.0 - 1.0;

      // Warm 1/f Pink-Noise buffer for zero-latency procedural fallback while .ogg bank decodes
      this._pinkNoiseBuf = this.ctx.createBuffer(1, rate * 2, rate);
      const pd = this._pinkNoiseBuf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < pd.length; i++) {
        const white = Math.random() * 2.0 - 1.0;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        pd[i] = Math.max(-1.0, Math.min(1.0, (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.14));
        b6 = white * 0.115926;
      }
    }

    this._satCurve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i * 2) / 255 - 1;
      this._satCurve[i] = Math.tanh(x * 2.8);
    }

    this._auraLoop = null;
    this._clashLoop = null;
    this._sparkCooldown = 0;

    this.unlocked = true;
    if (!injectedCtx) {
      this.director.loadManifest();
    }
    if (this._pendingMusic) {
      this.director.setMusicState(this._pendingMusic.mode, this._pendingMusic.opts);
    } else {
      this.director.setMusicState('lobby', { zoneId: 'wasteland' });
    }
    return true;
  }

  setVolumes(vols) {
    this.director.setVolumes(vols);
  }

  setVoiceCaptionHandler(fn) {
    this.director.onVoiceCaption = typeof fn === 'function' ? fn : null;
  }

  setMusicState(mode, opts = {}) {
    this._pendingMusic = { mode, opts };
    if (this.unlocked) {
      this.director.setMusicState(mode, opts);
    }
  }

  playMusicStinger(key) {
    if (!this.unlocked) return false;
    return this.director.playMusicStinger(key);
  }

  playVoice(channel, speakerId, cue, opts = {}) {
    if (!this.unlocked) return false;
    return this.director.playVoice(channel, speakerId, cue, opts);
  }

  playUiSound(kind, meta = {}) {
    if (!this.unlocked) this.unlock();
    if (!this.unlocked) return;
    const map = {
      hover: 'ui_hover',
      confirm: 'ui_confirm',
      back: 'ui_back',
      select_fighter: 'ui_confirm',
      zone_switch: 'ui_scouter_lock',
      scouter_lock: 'ui_scouter_lock',
      free_fly: 'ui_back',
      capsule_upgrade: 'ui_capsule_upgrade',
      awaken_ready: 'ui_awaken_ready',
    };
    const key = map[kind] || 'ui_confirm';
    const played = this.director.playSfxBuffer(key, null, { intensity: kind === 'hover' ? 0.55 : 0.85, playbackRate: 1.0 });
    if (!played && this.ctx && this.buses.ui) {
      // Crisp micro-fallback if UI .ogg is still decoding
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = kind === 'hover' ? 'sine' : 'triangle';
      const f0 = kind === 'back' ? 520 : kind === 'hover' ? 1180 : 720;
      const f1 = kind === 'back' ? 280 : kind === 'hover' ? 1480 : 1240;
      osc.frequency.setValueAtTime(f0, now);
      osc.frequency.exponentialRampToValueAtTime(f1, now + 0.065);
      g.gain.setValueAtTime(kind === 'hover' ? 0.06 : 0.12, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      osc.connect(g);
      g.connect(this.buses.ui);
      osc.start(now);
      osc.stop(now + 0.08);
    }
    if (kind === 'select_fighter' && meta?.fighterId) {
      this.playVoice('slot0', meta.fighterId, 'select', { gain: 0.98 });
    }
  }

  triggerNegativeSpaceDuck(dropMs = 50, recoverSec = 0.40) {
    if (!this.unlocked) return;
    this.director.triggerNegativeSpaceDuck(dropMs, recoverSec);
  }

  triggerMatchOver({ winnerSlot = 0, loserSlot = 1, loserFighterId = 'vegeta', localWon = true } = {}) {
    if (!this.unlocked) return;
    this.director.triggerNegativeSpaceDuck(60, 0.55);
    this.playDBZEvent('ko_finish_impact', null, { intensity: 1.12 });
    this.director.setMusicState('silent');
    this.playVoice(loserSlot === 0 ? 'slot0' : 'slot1', loserFighterId, 'ko', { gain: 1.05 });
    this.playVoice('announcer', 'announcer', 'ko', { gain: 1.08 });
  }

  triggerMatchResultFanfare({ winnerSlot = 0, winnerFighterId = 'goku', localWon = true } = {}) {
    if (!this.unlocked) return;
    this.director.setMusicState(localWon ? 'victory' : 'defeat');
    this.playVoice(winnerSlot === 0 ? 'slot0' : 'slot1', winnerFighterId, 'victory', { gain: 1.0 });
    this.playVoice('announcer', 'announcer', localWon ? 'victory' : 'defeat', { gain: 1.0 });
  }

  getAudioTelemetry() {
    return this.director.getAudioTelemetry();
  }

  _makeSaturator() {
    const ws = this.ctx.createWaveShaper();
    ws.curve = this._satCurve;
    ws.oversample = '2x';
    return ws;
  }

  _playNoiseBurst({ out, start, dur, pink = true, filterType = 'bandpass', f0 = 1200, f1 = 400, q = 1.6, gain = 0.4, attack = 0.008 }) {
    const src = this.ctx.createBufferSource();
    src.buffer = pink ? this._pinkNoiseBuf : this._noiseBuf;
    src.loop = true;
    const filt = this.ctx.createBiquadFilter();
    filt.type = filterType;
    filt.frequency.setValueAtTime(Math.max(30, f0), start);
    filt.frequency.exponentialRampToValueAtTime(Math.max(30, f1), start + Math.max(0.02, dur));
    filt.Q.value = q;
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0008, start);
    env.gain.linearRampToValueAtTime(Math.max(0.002, gain), start + attack);
    env.gain.exponentialRampToValueAtTime(0.0008, start + dur);
    src.connect(filt);
    filt.connect(env);
    env.connect(out);
    src.start(start, Math.random() * 0.9);
    src.stop(start + dur + 0.03);
  }

  /**
   * Hidenori Arai / Fizz Sound Creation Inspired Multi-Layer DBZ Procedural Sound Synthesizer!
   * 14 acoustically distinct patches correlated 1:1 with martial-arts punches/kicks, Ki volleys,
   * Frieza Death Beams, Kamehameha/Makankosappo charges & discharges, Shunkan-Ido teleports,
   * Dragon Dash sonic booms, Super Saiyan lightning awakenings, ground-bounces, and rock shatters.
   */
  playDBZEvent(kind, worldPos = null, opts = {}) {
    if (!this.unlocked || !this.ctx) return;
    if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') this.ctx.resume();

    // Water skim throttle so rapid 10Hz water_wake events never machine-gun click!
    if (kind === 'water_skim' && !this.director.canPlayWaterSkim()) return;

    // Dramatic negative-space micro-duck on anime climax impacts
    const resolvedBase = this.director.resolveSfxKey(kind, opts);
    const reqIntensity = Math.max(0.15, Math.min(1.4, opts.intensity ?? 1.0));
    const isCataclysmDuck =
      resolvedBase === 'guard_crush' ||
      resolvedBase === 'beam_clash_cataclysm' ||
      resolvedBase === 'melee_clash_cataclysm' ||
      resolvedBase === 'ko_finish_impact' ||
      (resolvedBase === 'explosion_large' && reqIntensity >= 1.05);

    if (kind === 'beam_fire' || kind === 'super_saiyan_transform' || kind === 'revenge_counter_burst' || kind === 'revenge_counter') {
      this.director.triggerNegativeSpaceDuck(45, 0.40);
    } else if (!isCataclysmDuck && (kind === 'melee_hit_heavy' || kind === 'ground_bounce' || kind === 'wall_slam' || kind === 'wall_slam_crater' || kind === 'explosion' || kind === 'rock_shatter')) {
      this._duckBackground(0.32);
    }

    // Primary path: play mastered 44.1 kHz .ogg SFX buffer via 16-slot pooled 3D panner!
    // (playSfxBuffer automatically triggers negative-space duck + vacuum for cataclysm keys!)
    if (this.director.playSfxBuffer(kind, worldPos, opts)) {
      return;
    }

    // If bank buffer wasn't loaded yet, still ensure cataclysm negative-space duck fires!
    if (isCataclysmDuck) {
      this.director.triggerNegativeSpaceDuck(55, 0.44);
    }

    // Zero-latency procedural fallback ONLY if .ogg bank is still decoding on first frame
    if (!this._noiseBuf || !this._pinkNoiseBuf) return;
    const now = this.ctx.currentTime;
    const intensity = Math.max(0.15, Math.min(1.3, opts.intensity ?? 1.0));
    const jitter = 0.93 + Math.random() * 0.14;
    const out = this._spatialTarget(worldPos, this.buses.sfx);

    if (kind === 'melee_whiff') {
      const stepPitch = 1.0 + ((opts.comboStep || 1) - 1) * 0.08;
      const isKick = (opts.comboStep || 1) >= 3 || opts.isHeavy;
      this._playNoiseBurst({
        out,
        start: now,
        dur: isKick ? 0.16 : 0.11,
        pink: true,
        filterType: 'bandpass',
        f0: (isKick ? 340 : 520) * stepPitch * jitter,
        f1: (isKick ? 1380 : 1650) * stepPitch * jitter,
        q: 2.4,
        gain: (isKick ? 0.36 : 0.26) * intensity,
        attack: 0.014,
      });
      // Low air displacement puff
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime((isKick ? 135 : 170) * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(58, now + 0.09);
      g.gain.setValueAtTime(0.16 * intensity, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.10);
      osc.connect(g).connect(out);
      osc.start(now);
      osc.stop(now + 0.11);
      return;
    }

    if (kind === 'melee_hit_light') {
      // 1. High-speed martial-arts transient snap (Arai signature pitch-drop crack!)
      const snapOsc = this.ctx.createOscillator();
      const snapG = this.ctx.createGain();
      snapOsc.type = 'triangle';
      snapOsc.frequency.setValueAtTime(1920 * jitter, now);
      snapOsc.frequency.exponentialRampToValueAtTime(185 * jitter, now + 0.022);
      snapG.gain.setValueAtTime(0.55 * intensity, now);
      snapG.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
      snapOsc.connect(snapG).connect(out);
      snapOsc.start(now);
      snapOsc.stop(now + 0.038);

      // 2. Crisp gi/flesh slap crack noise
      this._playNoiseBurst({
        out, start: now, dur: 0.045, pink: false, filterType: 'bandpass',
        f0: 2500 * jitter, f1: 880, q: 1.4, gain: 0.44 * intensity, attack: 0.002,
      });

      // 3. Punchy saturated sub-bass body thud
      const bodyOsc = this.ctx.createOscillator();
      const sat = this._makeSaturator();
      const bodyG = this.ctx.createGain();
      bodyOsc.type = 'sine';
      bodyOsc.frequency.setValueAtTime(175 * jitter, now);
      bodyOsc.frequency.exponentialRampToValueAtTime(46, now + 0.11);
      bodyG.gain.setValueAtTime(0.68 * intensity, now);
      bodyG.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      bodyOsc.connect(sat).connect(bodyG).connect(out);
      bodyOsc.start(now);
      bodyOsc.stop(now + 0.14);

      // 4. Short superhuman speed ring tail
      const ring = this.ctx.createOscillator();
      const rg = this.ctx.createGain();
      ring.type = 'sine';
      ring.frequency.setValueAtTime(690 * jitter, now);
      ring.frequency.exponentialRampToValueAtTime(410, now + 0.075);
      rg.gain.setValueAtTime(0.11 * intensity, now);
      rg.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      ring.connect(rg).connect(out);
      ring.start(now);
      ring.stop(now + 0.085);
      return;
    }

    if (kind === 'melee_hit_heavy' || kind === 'ground_bounce') {
      this._duckBackground(0.32);
      const sat = this._makeSaturator();
      // 1. Supersonic whip-crack transient
      const crack = this.ctx.createOscillator();
      const cg = this.ctx.createGain();
      crack.type = 'sawtooth';
      crack.frequency.setValueAtTime(3250 * jitter, now);
      crack.frequency.exponentialRampToValueAtTime(280, now + 0.036);
      cg.gain.setValueAtTime(0.58 * intensity, now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      crack.connect(sat).connect(cg).connect(out);
      crack.start(now);
      crack.stop(now + 0.055);

      // 2. Chest-rattling waveshaped sub-bass drop
      const sub = this.ctx.createOscillator();
      const subSat = this._makeSaturator();
      const sg = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime((kind === 'ground_bounce' ? 120 : 148) * jitter, now);
      sub.frequency.exponentialRampToValueAtTime(28, now + 0.34);
      sg.gain.setValueAtTime(0.88 * intensity, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
      sub.connect(subSat).connect(sg).connect(out);
      sub.start(now);
      sub.stop(now + 0.40);

      // 3. Sonic-boom air tear & debris crunch
      this._playNoiseBurst({
        out, start: now, dur: 0.36, pink: true, filterType: 'lowpass',
        f0: 2400, f1: 185, q: 1.2, gain: 0.62 * intensity, attack: 0.004,
      });
      if (kind === 'ground_bounce') {
        for (let k = 0; k < 3; k++) {
          this._playNoiseBurst({
            out, start: now + 0.03 + k * 0.055, dur: 0.09, pink: false, filterType: 'bandpass',
            f0: 950 + k * 280, f1: 420, q: 2.2, gain: 0.24 * intensity, attack: 0.003,
          });
        }
      }
      return;
    }

    if (kind === 'guard_block' || kind === 'ki_deflected') {
      const freqs = kind === 'ki_deflected' ? [1540 * jitter, 2420 * jitter] : [1180 * jitter, 1790 * jitter];
      for (const f of freqs) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(f, now);
        osc.frequency.exponentialRampToValueAtTime(f * 0.52, now + 0.095);
        g.gain.setValueAtTime(0.28 * intensity, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
        osc.connect(g).connect(out);
        osc.start(now);
        osc.stop(now + 0.12);
      }
      const th = this.ctx.createOscillator();
      const tg = this.ctx.createGain();
      th.type = 'sine';
      th.frequency.setValueAtTime(240 * jitter, now);
      th.frequency.exponentialRampToValueAtTime(88, now + 0.07);
      tg.gain.setValueAtTime(0.36 * intensity, now);
      tg.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      th.connect(tg).connect(out);
      th.start(now);
      th.stop(now + 0.085);
      return;
    }

    if (kind === 'z_vanish') {
      // Iconic Hidenori Arai Shunkan-Ido / Instant Transmission bi-directional FM spatial snap!
      const osc1 = this.ctx.createOscillator();
      const g1 = this.ctx.createGain();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(2950 * jitter, now);
      osc1.frequency.exponentialRampToValueAtTime(410 * jitter, now + 0.036);
      osc1.frequency.exponentialRampToValueAtTime(3480 * jitter, now + 0.072);
      osc1.frequency.exponentialRampToValueAtTime(760 * jitter, now + 0.115);
      g1.gain.setValueAtTime(0.46 * intensity, now);
      g1.gain.exponentialRampToValueAtTime(0.001, now + 0.125);
      osc1.connect(g1).connect(out);
      osc1.start(now);
      osc1.stop(now + 0.13);

      // FM harmonic carrier giving that crisp space-time tear metallic edge
      const mod = this.ctx.createOscillator();
      const modG = this.ctx.createGain();
      mod.frequency.setValueAtTime(640, now);
      modG.gain.setValueAtTime(980, now);
      modG.gain.exponentialRampToValueAtTime(40, now + 0.11);
      mod.connect(modG).connect(osc1.frequency);
      mod.start(now);
      mod.stop(now + 0.12);

      this._playNoiseBurst({
        out, start: now, dur: 0.085, pink: false, filterType: 'bandpass',
        f0: 2100, f1: 780, q: 5.5, gain: 0.34 * intensity, attack: 0.003,
      });
      return;
    }

    if (kind === 'ki_blast_orb') {
      // Punchy DBZ palm plasma discharge
      const osc = this.ctx.createOscillator();
      const filt = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(960 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(205 * jitter, now + 0.14);
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(1650 * jitter, now);
      filt.frequency.exponentialRampToValueAtTime(440, now + 0.14);
      filt.Q.value = 2.0;
      g.gain.setValueAtTime(0.42 * intensity, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(filt).connect(g).connect(out);
      osc.start(now);
      osc.stop(now + 0.17);

      const punch = this.ctx.createOscillator();
      const pg = this.ctx.createGain();
      punch.type = 'sine';
      punch.frequency.setValueAtTime(185 * jitter, now);
      punch.frequency.exponentialRampToValueAtTime(66, now + 0.085);
      pg.gain.setValueAtTime(0.38 * intensity, now);
      pg.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      punch.connect(pg).connect(out);
      punch.start(now);
      punch.stop(now + 0.10);

      this._playNoiseBurst({
        out, start: now, dur: 0.12, pink: false, filterType: 'bandpass',
        f0: 2600, f1: 820, q: 1.8, gain: 0.25 * intensity, attack: 0.003,
      });
      return;
    }

    if (kind === 'death_beam') {
      // Frieza razor-sharp high-voltage ring-modulated fingertip laser whip!
      const c1 = this.ctx.createOscillator();
      const c2 = this.ctx.createOscillator();
      const rm = this.ctx.createOscillator();
      const rmG = this.ctx.createGain();
      const g = this.ctx.createGain();
      c1.type = 'sawtooth';
      c2.type = 'square';
      c1.frequency.setValueAtTime(2480 * jitter, now);
      c1.frequency.exponentialRampToValueAtTime(520 * jitter, now + 0.16);
      c2.frequency.setValueAtTime(3620 * jitter, now);
      c2.frequency.exponentialRampToValueAtTime(780 * jitter, now + 0.16);
      rm.frequency.setValueAtTime(48, now);
      rmG.gain.setValueAtTime(340, now);
      rm.connect(rmG).connect(c1.frequency);

      const hp = this.ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(2200, now);
      hp.frequency.exponentialRampToValueAtTime(750, now + 0.16);
      hp.Q.value = 2.4;

      g.gain.setValueAtTime(0.46 * intensity, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      c1.connect(hp);
      c2.connect(hp);
      hp.connect(g).connect(out);
      c1.start(now); c2.start(now); rm.start(now);
      c1.stop(now + 0.19); c2.stop(now + 0.19); rm.stop(now + 0.19);
      this._playNoiseBurst({
        out, start: now, dur: 0.06, pink: false, filterType: 'highpass',
        f0: 3200, f1: 1800, q: 1.0, gain: 0.28 * intensity, attack: 0.002,
      });
      return;
    }

    if (kind === 'beam_charge') {
      // Hidenori Arai 3-layer Kamehameha / Galick Gun / Makankosappo charge build!
      const dur = 0.42;
      // Layer 1: Rising cyclical FM turbine/capacitor whine
      const car = this.ctx.createOscillator();
      const lfo = this.ctx.createOscillator();
      const lfoG = this.ctx.createGain();
      const cg = this.ctx.createGain();
      car.type = 'sawtooth';
      car.frequency.setValueAtTime(185 * jitter, now);
      car.frequency.exponentialRampToValueAtTime(940 * jitter, now + dur);
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(14, now);
      lfo.frequency.linearRampToValueAtTime(28, now + dur);
      lfoG.gain.setValueAtTime(42, now);
      lfoG.gain.linearRampToValueAtTime(135, now + dur);
      lfo.connect(lfoG).connect(car.frequency);

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(420, now);
      bp.frequency.exponentialRampToValueAtTime(2200, now + dur);
      bp.Q.value = 3.2;

      cg.gain.setValueAtTime(0.02, now);
      cg.gain.linearRampToValueAtTime(0.42 * intensity, now + dur * 0.88);
      cg.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.04);
      car.connect(bp).connect(cg).connect(out);
      car.start(now); lfo.start(now);
      car.stop(now + dur + 0.05); lfo.stop(now + dur + 0.05);

      // Layer 2: Inverted-envelope rushing air suction into hands
      this._playNoiseBurst({
        out, start: now, dur, pink: true, filterType: 'bandpass',
        f0: 260, f1: 2800, q: 1.5, gain: 0.36 * intensity, attack: dur * 0.78,
      });

      // Layer 3: Sub-bass gravity drone
      const dr = this.ctx.createOscillator();
      const dg = this.ctx.createGain();
      dr.type = 'sine';
      dr.frequency.setValueAtTime(56, now);
      dr.frequency.linearRampToValueAtTime(84, now + dur);
      dg.gain.setValueAtTime(0.08, now);
      dg.gain.linearRampToValueAtTime(0.45 * intensity, now + dur * 0.85);
      dg.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.05);
      dr.connect(dg).connect(out);
      dr.start(now);
      dr.stop(now + dur + 0.06);
      return;
    }

    if (kind === 'beam_fire') {
      // Colossal Kamehameha / Galick Gun / Special Beam Cannon discharge roar!
      this._duckBackground(0.55);
      const dur = 0.86;
      const isPiccolo = opts.fighterId === 'piccolo';
      // 1. Compressed ignition shockwave boom
      const boom = this.ctx.createOscillator();
      const bSat = this._makeSaturator();
      const bg = this.ctx.createGain();
      boom.type = 'sine';
      boom.frequency.setValueAtTime(160 * jitter, now);
      boom.frequency.exponentialRampToValueAtTime(30, now + 0.42);
      bg.gain.setValueAtTime(0.92 * intensity, now);
      bg.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
      boom.connect(bSat).connect(bg).connect(out);
      boom.start(now);
      boom.stop(now + 0.50);

      // 2. Dual detuned plasma torrent roar (with 26Hz helical corkscrew modulation for Piccolo!)
      const p1 = this.ctx.createOscillator();
      const p2 = this.ctx.createOscillator();
      p1.type = 'sawtooth';
      p2.type = 'sawtooth';
      p1.frequency.setValueAtTime((isPiccolo ? 410 : 230) * jitter, now);
      p1.frequency.exponentialRampToValueAtTime(isPiccolo ? 280 : 125, now + dur);
      p2.frequency.setValueAtTime((isPiccolo ? 620 : 345) * jitter, now);
      p2.frequency.exponentialRampToValueAtTime(isPiccolo ? 420 : 186, now + dur);

      if (isPiccolo) {
        const helixLfo = this.ctx.createOscillator();
        const hG = this.ctx.createGain();
        helixLfo.frequency.value = 26.0;
        hG.gain.value = 95.0;
        helixLfo.connect(hG).connect(p1.frequency);
        helixLfo.start(now);
        helixLfo.stop(now + dur + 0.05);
      }

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2800, now);
      lp.frequency.exponentialRampToValueAtTime(640, now + dur);
      lp.Q.value = 2.6;

      const pSat = this._makeSaturator();
      const pg = this.ctx.createGain();
      pg.gain.setValueAtTime(0.01, now);
      pg.gain.linearRampToValueAtTime(0.46 * intensity, now + 0.025);
      pg.gain.setValueAtTime(0.42 * intensity, now + dur * 0.58);
      pg.gain.exponentialRampToValueAtTime(0.001, now + dur);
      p1.connect(lp); p2.connect(lp);
      lp.connect(pSat).connect(pg).connect(out);
      p1.start(now); p2.start(now);
      p1.stop(now + dur + 0.04); p2.stop(now + dur + 0.04);

      // 3. Roaring jet-plasma wind noise tail
      this._playNoiseBurst({
        out, start: now, dur: dur + 0.08, pink: true, filterType: 'bandpass',
        f0: 2100, f1: 360, q: 0.9, gain: 0.65 * intensity, attack: 0.012,
      });
      return;
    }

    if (kind === 'special_fired') {
      // Signature Special plasma surge (Spirit Sphere / Big Bang / Hellzone / Death Ball)
      const baseF = opts.fighterId === 'frieza' ? 115 : opts.fighterId === 'piccolo' ? 240 : 165;
      for (const ratio of [1.0, 1.5, 2.02]) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = ratio > 1.8 ? 'sawtooth' : 'triangle';
        osc.frequency.setValueAtTime(baseF * ratio * jitter, now);
        osc.frequency.exponentialRampToValueAtTime(baseF * ratio * 2.6 * jitter, now + 0.14);
        osc.frequency.exponentialRampToValueAtTime(baseF * ratio * 0.72, now + 0.38);
        g.gain.setValueAtTime(0.24 * intensity, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.40);
        osc.connect(g).connect(out);
        osc.start(now);
        osc.stop(now + 0.42);
      }
      this._playNoiseBurst({
        out, start: now, dur: 0.34, pink: true, filterType: 'bandpass',
        f0: 1900, f1: 420, q: 1.6, gain: 0.42 * intensity, attack: 0.01,
      });
      return;
    }

    if (kind === 'dragon_dash' || kind === 'z_step' || kind === 'jump_launch') {
      const dur = kind === 'dragon_dash' ? 0.34 : 0.18;
      // Mach-cone ignition boom
      const sub = this.ctx.createOscillator();
      const sg = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime((kind === 'dragon_dash' ? 132 : 175) * jitter, now);
      sub.frequency.exponentialRampToValueAtTime(44, now + dur * 0.65);
      sg.gain.setValueAtTime((kind === 'dragon_dash' ? 0.56 : 0.34) * intensity, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.75);
      sub.connect(sg).connect(out);
      sub.start(now);
      sub.stop(now + dur);

      this._playNoiseBurst({
        out, start: now, dur, pink: true, filterType: 'bandpass',
        f0: 260, f1: kind === 'dragon_dash' ? 2350 : 1450, q: 1.4,
        gain: (kind === 'dragon_dash' ? 0.52 : 0.32) * intensity, attack: 0.015,
      });
      return;
    }

    if (kind === 'super_saiyan_transform' || kind === 'sparking_overdrive') {
      this._duckBackground(0.65);
      // 1. Thunderous lightning crack + earth-shaking 30Hz shockwave
      const sub = this.ctx.createOscillator();
      const sat = this._makeSaturator();
      const sg = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(110, now);
      sub.frequency.exponentialRampToValueAtTime(28, now + 0.75);
      sg.gain.setValueAtTime(0.95 * intensity, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
      sub.connect(sat).connect(sg).connect(out);
      sub.start(now);
      sub.stop(now + 0.88);

      // 2. Shimmering golden awakening harmonic chord
      for (const hz of [220, 329.63, 440, 659.25]) {
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = 'sawtooth';
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(600, now);
        lp.frequency.exponentialRampToValueAtTime(3400, now + 0.45);
        o.frequency.setValueAtTime(hz, now);
        o.frequency.exponentialRampToValueAtTime(hz * 1.12, now + 0.72);
        g.gain.setValueAtTime(0.01, now);
        g.gain.linearRampToValueAtTime(0.14 * intensity, now + 0.08);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.82);
        o.connect(lp).connect(g).connect(out);
        o.start(now);
        o.stop(now + 0.85);
      }

      // 3. Roaring aura burst + 3 crackling bio-lightning snaps
      this._playNoiseBurst({
        out, start: now, dur: 0.85, pink: true, filterType: 'bandpass',
        f0: 1800, f1: 320, q: 0.8, gain: 0.66 * intensity, attack: 0.01,
      });
      for (let k = 0; k < 3; k++) {
        this._playNoiseBurst({
          out, start: now + 0.08 + k * 0.14, dur: 0.045, pink: false, filterType: 'highpass',
          f0: 3600, f1: 2400, q: 1.5, gain: 0.34 * intensity, attack: 0.002,
        });
      }
      return;
    }

    if (kind === 'explosion' || kind === 'rock_shatter' || kind === 'wall_slam' || kind === 'wall_slam_crater' || kind === 'melee_clash_cataclysm' || kind === 'beam_clash_cataclysm') {
      this._duckBackground(0.48);
      // 1. Massive waveshaped sub-bass shockwave
      const sub = this.ctx.createOscillator();
      const sat = this._makeSaturator();
      const sg = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(122 * jitter, now);
      sub.frequency.exponentialRampToValueAtTime(24, now + 0.72);
      sg.gain.setValueAtTime(0.92 * intensity, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.78);
      sub.connect(sat).connect(sg).connect(out);
      sub.start(now);
      sub.stop(now + 0.80);

      // 2. Roaring fire & shockwave rumble
      this._playNoiseBurst({
        out, start: now, dur: 0.88, pink: true, filterType: 'lowpass',
        f0: 1950, f1: 145, q: 0.9, gain: 0.74 * intensity, attack: 0.006,
      });

      // 3. Cascading granular stone debris impacts for rock formations / wall slams!
      if (kind === 'rock_shatter' || kind === 'wall_slam' || kind === 'wall_slam_crater') {
        for (let k = 0; k < 5; k++) {
          const delay = 0.03 + k * 0.075 + Math.random() * 0.03;
          this._playNoiseBurst({
            out, start: now + delay, dur: 0.085, pink: false, filterType: 'bandpass',
            f0: 750 + k * 210, f1: 360, q: 2.8, gain: (0.34 - k * 0.04) * intensity, attack: 0.003,
          });
        }
      }
      return;
    }

    if (kind === 'dragon_pursuit_launch' || kind === 'dragon_pursuit_start' || kind === 'throw_launch' || kind === 'throw_launched') {
      const sub = this.ctx.createOscillator();
      const sg = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(170 * jitter, now);
      sub.frequency.exponentialRampToValueAtTime(38, now + 0.24);
      sg.gain.setValueAtTime(0.65 * intensity, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      sub.connect(sg).connect(out);
      sub.start(now);
      sub.stop(now + 0.30);
      this._playNoiseBurst({
        out, start: now, dur: 0.32, pink: true, filterType: 'bandpass',
        f0: 380, f1: 3200, q: 1.8, gain: 0.56 * intensity, attack: 0.01,
      });
      return;
    }

    if (kind === 'melee_clash_lock' || kind === 'melee_clash_started' || kind === 'melee_clash_hit' || kind === 'melee_clash_exchange') {
      const isLock = kind === 'melee_clash_lock' || kind === 'melee_clash_started';
      const sat = this._makeSaturator();
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime((isLock ? 1420 : 1850) * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(120, now + (isLock ? 0.14 : 0.06));
      g.gain.setValueAtTime((isLock ? 0.68 : 0.52) * intensity, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + (isLock ? 0.22 : 0.09));
      osc.connect(sat).connect(g).connect(out);
      osc.start(now);
      osc.stop(now + (isLock ? 0.24 : 0.10));
      this._playNoiseBurst({
        out, start: now, dur: isLock ? 0.28 : 0.08, pink: false, filterType: 'bandpass',
        f0: 2800 * jitter, f1: 920, q: 1.8, gain: 0.48 * intensity, attack: 0.002,
      });
      return;
    }

    if (kind === 'sonic_sway_whoosh' || kind === 'sonic_sway' || kind === 'sonic_sway_evade' || kind === 'ukemi_snap' || kind === 'ukemi_recovery') {
      this._playNoiseBurst({
        out, start: now, dur: 0.18, pink: true, filterType: 'bandpass',
        f0: 460 * jitter, f1: 2650 * jitter, q: 2.8, gain: 0.42 * intensity, attack: 0.012,
      });
      const ch = this.ctx.createOscillator();
      const cg = this.ctx.createGain();
      ch.type = 'sine';
      ch.frequency.setValueAtTime(1320 * jitter, now);
      ch.frequency.exponentialRampToValueAtTime(2200 * jitter, now + 0.12);
      cg.gain.setValueAtTime(0.18 * intensity, now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      ch.connect(cg).connect(out);
      ch.start(now);
      ch.stop(now + 0.15);
      return;
    }

    if (kind === 'ki_reflect_ping' || kind === 'ki_reflected') {
      for (const hz of [2420 * jitter, 3640 * jitter]) {
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(hz, now);
        o.frequency.exponentialRampToValueAtTime(hz * 1.18, now + 0.14);
        g.gain.setValueAtTime(0.30 * intensity, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        o.connect(g).connect(out);
        o.start(now);
        o.stop(now + 0.19);
      }
      return;
    }

    if (kind === 'grab_lock' || kind === 'grab_connected' || kind === 'piccolo_arm_stretch') {
      const isStretch = kind === 'piccolo_arm_stretch';
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = isStretch ? 'sawtooth' : 'sine';
      o.frequency.setValueAtTime((isStretch ? 185 : 230) * jitter, now);
      o.frequency.exponentialRampToValueAtTime(isStretch ? 620 : 68, now + (isStretch ? 0.20 : 0.08));
      g.gain.setValueAtTime(0.40 * intensity, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + (isStretch ? 0.24 : 0.10));
      o.connect(g).connect(out);
      o.start(now);
      o.stop(now + (isStretch ? 0.25 : 0.11));
      return;
    }

    if (kind === 'revenge_counter_burst' || kind === 'revenge_counter') {
      const sub = this.ctx.createOscillator();
      const sat = this._makeSaturator();
      const sg = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(155 * jitter, now);
      sub.frequency.exponentialRampToValueAtTime(30, now + 0.36);
      sg.gain.setValueAtTime(0.92 * intensity, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      sub.connect(sat).connect(sg).connect(out);
      sub.start(now);
      sub.stop(now + 0.44);
      this._playNoiseBurst({
        out, start: now, dur: 0.38, pink: true, filterType: 'bandpass',
        f0: 2600, f1: 240, q: 1.2, gain: 0.68 * intensity, attack: 0.006,
      });
      return;
    }

    if (kind === 'terrain_skid' || kind === 'projectile_whizby_ki' || kind === 'projectile_whizby_beam' || kind === 'negative_space_vacuum') {
      const isVacuum = kind === 'negative_space_vacuum';
      this._playNoiseBurst({
        out, start: now, dur: isVacuum ? 0.20 : 0.32, pink: true, filterType: 'bandpass',
        f0: isVacuum ? 2200 : kind === 'terrain_skid' ? 1600 : 1850,
        f1: isVacuum ? 160 : 360,
        q: isVacuum ? 2.4 : 1.6,
        gain: 0.50 * intensity,
        attack: isVacuum ? 0.12 : 0.02,
      });
      return;
    }

    // Fallback to legacy playImpact for any unknown tag
    this.playImpact('melee_hit', worldPos, intensity);
  }

  _ensureContinuousLoops() {
    if (!this.ctx || !this.unlocked) return;
    const now = this.ctx.currentTime;
    if (!this._auraLoop) {
      // Hidenori Arai's famous pulsing womb-heartbeat + flame-roar Ki Aura continuous synth!
      const throbOsc = this.ctx.createOscillator();
      throbOsc.type = 'triangle';
      throbOsc.frequency.value = 74;
      const throbFilt = this.ctx.createBiquadFilter();
      throbFilt.type = 'lowpass';
      throbFilt.frequency.value = 210;

      const pulseLfo = this.ctx.createOscillator();
      pulseLfo.type = 'sine';
      pulseLfo.frequency.value = 8.4; // Classic pulsing DBZ Super Saiyan aura cadence!
      const pulseDepth = this.ctx.createGain();
      pulseDepth.gain.value = 0.35;

      const pulseModGain = this.ctx.createGain();
      pulseModGain.gain.value = 0.65;
      pulseLfo.connect(pulseDepth).connect(pulseModGain.gain);

      const windSrc = this.ctx.createBufferSource();
      windSrc.buffer = this._pinkNoiseBuf;
      windSrc.loop = true;
      const windFilt = this.ctx.createBiquadFilter();
      windFilt.type = 'bandpass';
      windFilt.frequency.value = 520;
      windFilt.Q.value = 1.2;

      const masterGain = this.ctx.createGain();
      masterGain.gain.setValueAtTime(0.0001, now);

      throbOsc.connect(throbFilt).connect(pulseModGain);
      windSrc.connect(windFilt).connect(pulseModGain);
      pulseModGain.connect(masterGain).connect(this.buses.sfx);

      throbOsc.start(now);
      pulseLfo.start(now);
      windSrc.start(now);
      this._auraLoop = { throbOsc, pulseLfo, windFilt, masterGain };
    }
    if (!this._clashLoop) {
      // Oscillating dual-beam Beam Clash struggle roar!
      const b1 = this.ctx.createOscillator();
      const b2 = this.ctx.createOscillator();
      b1.type = 'sawtooth';
      b2.type = 'sawtooth';
      b1.frequency.value = 108;
      b2.frequency.value = 115;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 580;
      bp.Q.value = 2.0;

      const nSrc = this.ctx.createBufferSource();
      nSrc.buffer = this._pinkNoiseBuf;
      nSrc.loop = true;
      const nLp = this.ctx.createBiquadFilter();
      nLp.type = 'lowpass';
      nLp.frequency.value = 1400;

      const sat = this._makeSaturator();
      const masterGain = this.ctx.createGain();
      masterGain.gain.setValueAtTime(0.0001, now);

      b1.connect(bp); b2.connect(bp);
      bp.connect(sat);
      nSrc.connect(nLp).connect(sat);
      sat.connect(masterGain).connect(this.buses.sfx);

      b1.start(now); b2.start(now); nSrc.start(now);
      this._clashLoop = { b1, b2, bp, masterGain };
    }
  }

  /**
   * Drives continuous state-reactive DBZ Ki Charge / Super Saiyan Aura, 6-DOF Flight Wind,
   * Zone Ambience, Charged Heavy Smash windup & Beam Clash struggle loops cleanly!
   */
  updateContinuousCombatLoops(sim, dt = 0.016, optsOrAttract = false) {
    if (!this.unlocked || !this.ctx) return;
    const opts =
      typeof optsOrAttract === 'boolean'
        ? { isAttract: optsOrAttract, localSlot: 0, freeRoam: false }
        : (optsOrAttract || { isAttract: false, localSlot: 0, freeRoam: false });
    this.director.observeSimFrame(sim, dt, opts);
  }

  updateListener(pos, forward = { x: 0, y: 0, z: -1 }, up = { x: 0, y: 1, z: 0 }) {
    if (!this.ctx || !this.ctx.listener) return;
    const L = this.ctx.listener;
    if (L.positionX) {
      L.positionX.value = pos.x;
      L.positionY.value = pos.y;
      L.positionZ.value = pos.z;
      L.forwardX.value = forward.x;
      L.forwardY.value = forward.y;
      L.forwardZ.value = forward.z;
      L.upX.value = up.x;
      L.upY.value = up.y;
      L.upZ.value = up.z;
    }
  }

  _duckBackground(durationSec = 0.28) {
    this.director.duckBackground({ musicScale: 0.48, ambienceScale: 0.55, holdSec: 0.03, recoverSec: durationSec });
  }

  _spatialTarget(worldPos, bus) {
    if (!worldPos || !this.ctx) return bus;
    const acq = this.director.acquirePanner(worldPos);
    if (acq.slot) {
      // Auto-release pooled panner for short procedural fallback bursts
      setTimeout(() => this.director.releasePanner(acq.slot), 900);
    }
    return acq.target || bus;
  }

  /**
   * Anti-repetition surface-aware procedural footsteps (`stone`, `metal`, `grass`, `water`).
   */
  playFootstep(surface = 'stone', worldPos = null, velocity01 = 0.7) {
    if (!this.unlocked) return;
    const now = this.ctx.currentTime;
    const jitter = 0.91 + Math.random() * 0.18;
    const out = this._spatialTarget(worldPos, this.buses.sfx);

    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuf;
    src.playbackRate.value = jitter;

    const filt = this.ctx.createBiquadFilter();
    const profiles = {
      stone: { type: 'bandpass', freq: 950, q: 2.2, dur: 0.085 },
      metal: { type: 'bandpass', freq: 1850, q: 4.5, dur: 0.11 },
      grass: { type: 'lowpass', freq: 680, q: 0.9, dur: 0.12 },
      water: { type: 'bandpass', freq: 1400, q: 1.3, dur: 0.16 },
    };
    const pf = profiles[surface] || profiles.stone;
    filt.type = pf.type;
    filt.frequency.value = pf.freq * jitter;
    filt.Q.value = pf.q;

    const env = this.ctx.createGain();
    const peak = Math.max(0.08, Math.min(0.65, velocity01 * 0.45));
    env.gain.setValueAtTime(0.001, now);
    env.gain.exponentialRampToValueAtTime(peak, now + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0008, now + pf.dur);

    src.connect(filt);
    filt.connect(env);
    env.connect(out);
    src.start(now);
    src.stop(now + pf.dur + 0.02);
  }

  /**
   * Layered transient punch + modal body resonance + noise burst (`melee_hit`, `explosion`, `energy_cast`, `pickup`).
   */
  playImpact(archetype = 'melee_hit', worldPos = null, intensity = 1.0) {
    if (!this.unlocked) return;
    const now = this.ctx.currentTime;
    const jitter = 0.92 + Math.random() * 0.16;
    const out = this._spatialTarget(worldPos, this.buses.sfx);
    if (intensity > 0.75) this._duckBackground(0.32);

    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();

    if (archetype === 'explosion') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(125 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(28, now + 0.55);
      env.gain.setValueAtTime(0.8 * intensity, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.62);

      // Noise blast tail
      const nSrc = this.ctx.createBufferSource();
      nSrc.buffer = this._noiseBuf;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1600, now);
      lp.frequency.exponentialRampToValueAtTime(180, now + 0.7);
      const nEnv = this.ctx.createGain();
      nEnv.gain.setValueAtTime(0.65 * intensity, now);
      nEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.75);
      nSrc.connect(lp);
      lp.connect(nEnv);
      nEnv.connect(out);
      nSrc.start(now);
      nSrc.stop(now + 0.78);
    } else if (archetype === 'energy_cast') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(260 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(780 * jitter, now + 0.22);
      env.gain.setValueAtTime(0.35 * intensity, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    } else if (archetype === 'pickup') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.06);
      osc.frequency.setValueAtTime(783.99, now + 0.12);
      env.gain.setValueAtTime(0.28, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    } else {
      // Heavy melee / metallic strike
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(190 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(52, now + 0.16);
      env.gain.setValueAtTime(0.62 * intensity, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    }

    osc.connect(env);
    env.connect(out);
    osc.start(now);
    osc.stop(now + 0.65);
  }

  setMusicIntensity(level01) {
    this.musicIntensity = Math.max(0.0, Math.min(1.0, level01));
    if (this.director) {
      this.director.musicState.intensity = this.musicIntensity;
      this.director._updateBattleStemMix();
    }
  }
}

// ---------------------------------------------------------------------------
// 8. Baked glTF Keyframe Animation Controller (`THREE.AnimationMixer` + `crossFadeTo`)
//    Drives the 10-20 baked `.glb` clips (`Idle`, `Walk`, `Run`, `Jump`, `DoubleJump`,
//    `Attack_Jab`, `Attack_Heavy`, `Special_Cast`, `Hitstun`, `Victory`) with velocity-scaled
//    locomotion and clean one-shot combat transitions back to locomotion!
// ---------------------------------------------------------------------------
export class AAAAnimationController {
  constructor(THREE_NS, rootObject3D, gltfAnimations = []) {
    this.THREE = THREE_NS;
    this.mixer = new THREE_NS.AnimationMixer(rootObject3D);
    this.actions = new Map();
    this.activeAction = null;
    this.activeName = '';

    for (const clip of gltfAnimations) {
      const act = this.mixer.clipAction(clip);
      this.actions.set(clip.name, act);
    }

    this.mixer.addEventListener('finished', (e) => {
      if (e?.action?.clampWhenFinished) return;
      if (this.fallbackLocomotion && this.actions.has(this.fallbackLocomotion)) {
        this.play(this.fallbackLocomotion, { fadeSec: 0.12 });
      }
    });
    this.fallbackLocomotion = this.actions.has('Idle') ? 'Idle' : (gltfAnimations[0]?.name || '');
  }

  play(clipName, { fadeSec = 0.12, timeScale = 1.0, once = false, clampWhenFinished = true, forceRestart = false } = {}) {
    const next = this.actions.get(clipName);
    if (!next) return false;
    if (this.activeName === clipName && !once && !forceRestart) {
      next.setEffectiveTimeScale(timeScale);
      return true;
    }

    next.enabled = true;
    next.setEffectiveWeight(1.0);
    next.setEffectiveTimeScale(timeScale);
    next.setLoop(once ? this.THREE.LoopOnce : this.THREE.LoopRepeat, once ? 1 : Infinity);
    next.clampWhenFinished = once && clampWhenFinished;
    next.reset().play();

    if (this.activeAction && this.activeAction !== next) {
      this.activeAction.crossFadeTo(next, fadeSec, false);
    }
    this.activeAction = next;
    this.activeName = clipName;
    return true;
  }

  update(dt, horizontalSpeed = null, baseRunSpeed = 7.0) {
    if (horizontalSpeed !== null && (this.activeName === 'Run' || this.activeName === 'Walk') && this.activeAction) {
      const ratio = Math.max(0.55, Math.min(1.65, horizontalSpeed / Math.max(baseRunSpeed, 0.1)));
      this.activeAction.setEffectiveTimeScale(ratio);
    }
    this.mixer.update(dt);
  }
}

// ---------------------------------------------------------------------------
// 9. Shared Simulation-Visual Reactive Water, Wake & Elemental Field Grid (v9.0)
//    (OpenAI Astra `Sunwake` & `Hollowflux` Architecture: the EXACT same wave/ripple/charge
//    simulation drives both the visible surface mesh/shader AND gameplay buoyancy, current
//    push, footstep/spear/hammer wakes, and elemental water conductivity!)
// ---------------------------------------------------------------------------
export class ReactiveWaterAndFieldSim {
  constructor({
    gridSize = 48,
    worldSpan = 36.0,
    waveHeight = 0.28,
    waveSpeed = 1.65,
    damping = 0.965,
    flowDir = { x: 0.35, z: 0.15 },
  } = {}) {
    this.N = gridSize;
    this.worldSpan = worldSpan;
    this.halfSpan = worldSpan * 0.5;
    this.cellSize = worldSpan / gridSize;
    this.waveHeight = waveHeight;
    this.waveSpeed = waveSpeed;
    this.damping = damping;
    this.flowDir = flowDir;
    this.time = 0.0;

    const total = gridSize * gridSize;
    this.hCurr = new Float32Array(total);
    this.hPrev = new Float32Array(total);
    this.charge = new Float32Array(total); // Elemental/electric charge propagation (Hollowflux pattern)
  }

  _idx(gx, gz) {
    const x = Math.max(0, Math.min(this.N - 1, gx));
    const z = Math.max(0, Math.min(this.N - 1, gz));
    return z * this.N + x;
  }

  worldToGrid(wx, wz) {
    return {
      gx: Math.floor(((wx + this.halfSpan) / this.worldSpan) * this.N),
      gz: Math.floor(((wz + this.halfSpan) / this.worldSpan) * this.N),
    };
  }

  disturb(wx, wz, { impulse = 0.45, radiusCells = 2, electricCharge = 0.0 } = {}) {
    const { gx, gz } = this.worldToGrid(wx, wz);
    for (let dz = -radiusCells; dz <= radiusCells; dz++) {
      for (let dx = -radiusCells; dx <= radiusCells; dx++) {
        const d2 = dx * dx + dz * dz;
        if (d2 > radiusCells * radiusCells) continue;
        const falloff = Math.exp(-d2 / Math.max(1, radiusCells * 0.8));
        const id = this._idx(gx + dx, gz + dz);
        this.hCurr[id] += impulse * falloff;
        if (electricCharge > 0) {
          this.charge[id] = Math.min(1.0, this.charge[id] + electricCharge * falloff);
        }
      }
    }
  }

  step(dt) {
    this.time += dt;
    const N = this.N;
    const next = this.hPrev;
    const curr = this.hCurr;
    for (let z = 1; z < N - 1; z++) {
      for (let x = 1; x < N - 1; x++) {
        const i = z * N + x;
        const lap = curr[i - 1] + curr[i + 1] + curr[i - N] + curr[i + N] - 4.0 * curr[i];
        next[i] = (2.0 * curr[i] - next[i] + lap * 0.24) * this.damping;
        // Propagate & decay elemental water charge across connected fluid cells
        const maxNbrCharge = Math.max(this.charge[i - 1], this.charge[i + 1], this.charge[i - N], this.charge[i + N]);
        this.charge[i] = Math.max(this.charge[i], maxNbrCharge * 0.92) * Math.max(0.0, 1.0 - dt * 1.6);
      }
    }
    this.hPrev = curr;
    this.hCurr = next;
  }

  sampleSurface(wx, wz) {
    const { gx, gz } = this.worldToGrid(wx, wz);
    const id = this._idx(gx, gz);
    const gerstner =
      Math.sin(wx * 0.38 + this.time * this.waveSpeed) * this.waveHeight * 0.65 +
      Math.cos(wz * 0.44 - this.time * this.waveSpeed * 0.82) * this.waveHeight * 0.35;
    const ripple = this.hCurr[id];
    const eps = this.cellSize;
    const hR = this.hCurr[this._idx(gx + 1, gz)];
    const hL = this.hCurr[this._idx(gx - 1, gz)];
    const hD = this.hCurr[this._idx(gx, gz + 1)];
    const hU = this.hCurr[this._idx(gx, gz - 1)];
    return {
      height: gerstner + ripple,
      ripple,
      charge: this.charge[id],
      normal: vNorm({ x: -(hR - hL) / (2 * eps), y: 1.0, z: -(hD - hU) / (2 * eps) }),
      currentVel: { x: this.flowDir.x, z: this.flowDir.z },
    };
  }
}
