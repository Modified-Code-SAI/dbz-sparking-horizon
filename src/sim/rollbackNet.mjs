/**
 * Deterministic State Snapshots, 6-Frame Rollback Re-Simulation & Adaptive Input Delay.
 * Pure zero-DOM / zero-Three.js module for rock-solid 60 Hz online PvP parity.
 */

import { clamp } from './math3d.mjs';

export const MAX_ROLLBACK_FRAMES = 6;
export const MIN_INPUT_DELAY_FRAMES = 2;
export const MAX_INPUT_DELAY_FRAMES = 4;

function cloneVec3(v) {
  return v ? { x: v.x, y: v.y, z: v.z } : { x: 0, y: 0, z: 0 };
}

function clonePlain(obj) {
  if (obj === null || obj === undefined || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(clonePlain);
  const out = {};
  for (const k of Object.keys(obj)) out[k] = clonePlain(obj[k]);
  return out;
}

function cloneFighterFull(f) {
  return {
    ...f,
    pos: cloneVec3(f.pos), prevPos: cloneVec3(f.prevPos), vel: cloneVec3(f.vel),
    facingDir: cloneVec3(f.facingDir), zStepDir: cloneVec3(f.zStepDir), beamAimDir: cloneVec3(f.beamAimDir),
    wallSlamNormal: f.wallSlamNormal ? cloneVec3(f.wallSlamNormal) : null,
    perks: { ...(f.perks || {}) },
  };
}

/** Captures a complete lossless deterministic snapshot of `DBZBattleSimulation` for rollback. */
export function captureSimSnapshot(sim) {
  return {
    tick: sim.tick, zoneId: sim.zoneId, seed: sim.seed,
    matchOver: sim.matchOver, winnerSlot: sim.winnerSlot, koTicks: sim.koTicks,
    playerLockOn: sim.playerLockOn, freeRoam: sim.freeRoam,
    rngState: typeof sim.rng?.getState === 'function' ? sim.rng.getState() : null,
    fighters: sim.fighters.map(cloneFighterFull),
    kiProjectiles: sim.kiProjectiles.map(clonePlain),
    beamClash: { beams: sim.beamClash.beams.map(clonePlain), clash: clonePlain(sim.beamClash.clash) },
    meleeClash: { clash: clonePlain(sim.meleeClash.clash) },
    destruction: typeof sim.destruction.exportFullState === 'function'
      ? sim.destruction.exportFullState()
      : { shatteredCount: sim.destruction.shatteredCount || 0, formations: sim.destruction.exportState() },
    teamBattle: sim.teamBattle.exportSnapshot(),
    matchRules: {
      timeRemainingTicks: sim.matchRules.timeRemainingTicks,
      lastAnnouncedSec: sim.matchRules.lastAnnouncedSec,
      volcanicNamekActive: sim.matchRules.volcanicNamekActive,
      metrics: clonePlain(sim.matchRules.metrics),
    },
    parryBuffer: sim.parryBuffer ? sim.parryBuffer.exportState() : null,
    stageHazards: sim.stageHazards ? sim.stageHazards.exportState() : null,
    dragonBalls: sim.dragonBalls ? sim.dragonBalls.exportState() : null,
    raidBoss: sim.raidBoss ? sim.raidBoss.exportState() : null,
    banter: sim.banter ? { lastBanterTick: sim.banter.lastBanterTick, firedKeys: [...sim.banter.firedKeys] } : null,
    cpuState: clonePlain(sim._cpuState || [{}, {}]),
  };
}

/** Restores a complete lossless deterministic snapshot back into `DBZBattleSimulation`. */
export function restoreSimSnapshot(sim, snap) {
  if (!sim || !snap) return false;
  sim.tick = snap.tick;
  sim.zoneId = snap.zoneId;
  sim.seed = snap.seed;
  sim.matchOver = snap.matchOver;
  sim.winnerSlot = snap.winnerSlot;
  sim.koTicks = snap.koTicks;
  sim.playerLockOn = snap.playerLockOn;
  sim.freeRoam = snap.freeRoam;

  if (snap.rngState !== null && typeof sim.rng?.setState === 'function') sim.rng.setState(snap.rngState);
  for (let i = 0; i < snap.fighters.length; i++) {
    const restored = cloneFighterFull(snap.fighters[i]);
    if (sim.fighters[i]) Object.assign(sim.fighters[i], restored);
    else sim.fighters[i] = restored;
  }
  sim.kiProjectiles = snap.kiProjectiles.map(clonePlain);

  if (snap.beamClash) {
    sim.beamClash.beams = snap.beamClash.beams.map(clonePlain);
    Object.assign(sim.beamClash.clash, clonePlain(snap.beamClash.clash));
  }
  if (snap.meleeClash) Object.assign(sim.meleeClash.clash, clonePlain(snap.meleeClash.clash));
  if (snap.destruction) {
    if (typeof sim.destruction.applyFullState === 'function') sim.destruction.applyFullState(snap.destruction);
    else { sim.destruction.shatteredCount = snap.destruction.shatteredCount || 0; sim.destruction.applyState(snap.destruction.formations); }
  }
  if (snap.teamBattle) sim.teamBattle.applySnapshot(snap.teamBattle);
  if (snap.matchRules) {
    sim.matchRules.timeRemainingTicks = snap.matchRules.timeRemainingTicks;
    sim.matchRules.lastAnnouncedSec = snap.matchRules.lastAnnouncedSec;
    sim.matchRules.volcanicNamekActive = snap.matchRules.volcanicNamekActive;
    sim.matchRules.metrics = clonePlain(snap.matchRules.metrics);
  }
  if (snap.parryBuffer && sim.parryBuffer) sim.parryBuffer.applyState(snap.parryBuffer);
  if (snap.stageHazards && sim.stageHazards) sim.stageHazards.applyState(snap.stageHazards);
  if (snap.dragonBalls && sim.dragonBalls) sim.dragonBalls.applyState(snap.dragonBalls);
  if (snap.raidBoss && sim.raidBoss) sim.raidBoss.applyState(snap.raidBoss);
  if (snap.banter && sim.banter) {
    sim.banter.lastBanterTick = snap.banter.lastBanterTick;
    sim.banter.firedKeys = new Set(snap.banter.firedKeys);
  }
  sim._cpuState = clonePlain(snap.cpuState || [{}, {}]);
  return true;
}

/** Recommends adaptive 2..4 frame input delay from smoothed round-trip latency (`rttMs`). */
export function computeAdaptiveInputDelay(rttMs = 35) {
  const rtt = Number.isFinite(rttMs) ? Math.max(0, rttMs) : 35;
  return rtt < 45 ? 2 : rtt <= 95 ? 3 : 4;
}

function inputsEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  for (let i = 0; i < keys.length; i++) if (a[keys[i]] !== b[keys[i]]) return false;
  return true;
}

/**
 * Deterministic Rollback Netcode Controller supporting up to 6-frame rollback re-simulation
 * and adaptive 2..4 frame input delay from measured RTT.
 */
export class RollbackController {
  constructor({ maxRollbackFrames = MAX_ROLLBACK_FRAMES, localSlot = 0, initialDelayFrames = 2, bufferSize = 24 } = {}) {
    this.maxRollbackFrames = clamp(maxRollbackFrames, 1, MAX_ROLLBACK_FRAMES);
    this.localSlot = localSlot === 1 ? 1 : 0;
    this.remoteSlot = 1 - this.localSlot;
    this.delayFrames = clamp(initialDelayFrames, MIN_INPUT_DELAY_FRAMES, MAX_INPUT_DELAY_FRAMES);
    this.bufferSize = Math.max(bufferSize, this.maxRollbackFrames + 8);
    this.smoothedRttMs = 36;
    this.reset();
  }

  reset() {
    this.snapshots = new Map();
    this.localInputs = new Map();
    this.remoteInputs = new Map();
    this.usedRemoteInputs = new Map();
    this.lastConfirmedRemoteInput = null;
    this.confirmedRemoteTick = -1;
    this.pendingRollbackTick = -1;
    this.stats = { rollbackCount: 0, maxRollbackDepth: 0, lastRollbackFrames: 0, predictionsUsed: 0 };
  }

  updateRtt(rttMs) {
    if (!Number.isFinite(rttMs) || rttMs < 0) return this.delayFrames;
    this.smoothedRttMs = this.smoothedRttMs * 0.75 + rttMs * 0.25;
    this.delayFrames = computeAdaptiveInputDelay(this.smoothedRttMs);
    return this.delayFrames;
  }

  getInputDelayFrames() {
    return this.delayFrames;
  }

  recordLocalInput(tick, input) {
    this.localInputs.set(tick, { ...input });
    this._prune(tick);
  }

  receiveRemoteInput(tick, input) {
    const cloned = { ...input };
    this.remoteInputs.set(tick, cloned);
    if (tick > this.confirmedRemoteTick) {
      this.confirmedRemoteTick = tick;
      this.lastConfirmedRemoteInput = cloned;
    }
    const simulated = this.usedRemoteInputs.get(tick);
    if (simulated && !inputsEqual(simulated, cloned)) {
      if (this.pendingRollbackTick < 0 || tick < this.pendingRollbackTick) {
        this.pendingRollbackTick = tick;
      }
    }
    this._prune(tick);
  }

  _predictRemoteInput(tick, fallbackInput) {
    if (this.remoteInputs.has(tick)) return { input: this.remoteInputs.get(tick), predicted: false };
    if (this.lastConfirmedRemoteInput) {
      return {
        predicted: true,
        input: {
          ...this.lastConfirmedRemoteInput,
          attackPressed: false, heavyRelease: false, kiBlastTap: false, specialPressed: false,
          vanishPressed: false, transformPressed: false, beamPressed: false, grabPressed: false,
          revengePressed: false, ukemiPressed: false, dashTap: false, ascendPressed: false,
          zBurstPressed: false, clashMash: false, clashSurge: false, tagSwitchSlot: -1,
        },
      };
    }
    return { input: { ...fallbackInput }, predicted: true };
  }

  _buildPair(localInp, remoteInp) {
    return this.localSlot === 0 ? [localInp, remoteInp] : [remoteInp, localInp];
  }

  /** Executes any needed rollback (up to `maxRollbackFrames = 6`) then advances 1 tick deterministically. */
  step(sim, localInput, fallbackRemoteInput, dt = 1 / 60) {
    let rolledBackFrames = 0;
    if (this.pendingRollbackTick >= 0 && this.pendingRollbackTick < sim.tick) {
      const targetEndTick = sim.tick;
      const startTick = Math.max(this.pendingRollbackTick, Math.max(0, targetEndTick - this.maxRollbackFrames));
      const snap = this.snapshots.get(startTick);
      if (snap) {
        restoreSimSnapshot(sim, snap);
        rolledBackFrames = targetEndTick - startTick;
        this.stats.rollbackCount++;
        this.stats.lastRollbackFrames = rolledBackFrames;
        this.stats.maxRollbackDepth = Math.max(this.stats.maxRollbackDepth, rolledBackFrames);
        for (let t = startTick; t < targetEndTick; t++) {
          this.snapshots.set(t, captureSimSnapshot(sim));
          const loc = this.localInputs.get(t) || localInput;
          const rem = this._predictRemoteInput(t, fallbackRemoteInput);
          this.usedRemoteInputs.set(t, { ...rem.input });
          sim.step(this._buildPair(loc, rem.input), dt);
        }
      }
      this.pendingRollbackTick = -1;
    }

    const currentTick = sim.tick;
    this.snapshots.set(currentTick, captureSimSnapshot(sim));
    const effectiveLocal = this.localInputs.get(currentTick) || { ...localInput };
    this.localInputs.set(currentTick, effectiveLocal);
    const remRes = this._predictRemoteInput(currentTick, fallbackRemoteInput);
    if (remRes.predicted) this.stats.predictionsUsed++;
    this.usedRemoteInputs.set(currentTick, { ...remRes.input });

    const events = sim.step(this._buildPair(effectiveLocal, remRes.input), dt);
    this._prune(currentTick);
    return { events, rolledBackFrames, predictedRemote: remRes.predicted, tick: sim.tick };
  }

  _prune(currentTick) {
    const cutoff = currentTick - this.bufferSize;
    if (cutoff <= 0) return;
    for (const k of this.snapshots.keys()) if (k < cutoff) this.snapshots.delete(k);
    for (const k of this.localInputs.keys()) if (k < cutoff) this.localInputs.delete(k);
    for (const k of this.remoteInputs.keys()) if (k < cutoff) this.remoteInputs.delete(k);
    for (const k of this.usedRemoteInputs.keys()) if (k < cutoff) this.usedRemoteInputs.delete(k);
  }

  getStats() {
    return {
      ...this.stats,
      delayFrames: this.delayFrames,
      smoothedRttMs: +this.smoothedRttMs.toFixed(1),
      confirmedRemoteTick: this.confirmedRemoteTick,
    };
  }
}
