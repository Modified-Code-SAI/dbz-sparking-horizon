/**
 * Deterministic State Snapshots, 6-Frame Rollback Re-Simulation, 30-Tick FNV-1a Checksums
 * & Adaptive Input Delay for 1v1, 3v3 Squads, and 2P Co-Op Raid (`mode: 'coop_raid'`).
 * Pure zero-DOM / zero-Three.js module for rock-solid 60 Hz online parity.
 */

import { clamp } from './math3d.mjs';

export const MAX_ROLLBACK_FRAMES = 6;
export const MIN_INPUT_DELAY_FRAMES = 2;
export const MAX_INPUT_DELAY_FRAMES = 4;
export const CHECKSUM_INTERVAL_TICKS = 30;
export const ONLINE_MODES = Object.freeze(['pvp_1v1', 'pvp_3v3', 'coop_raid']);

const FNV_OFFSET_32 = 0x811c9dc5;
const FNV_PRIME_32 = 0x01000193;

const OPTIONAL_EDGE_KEYS = [
  'sparkingPressed', 'revengeCounterPressed', 'homingPressed', 'chasePressed',
];

export function normalizeOnlineMode(mode, teamSize = 1) {
  if (mode === 'coop_raid' || mode === 'pvp_3v3' || mode === 'pvp_1v1') return mode;
  return teamSize === 3 ? 'pvp_3v3' : 'pvp_1v1';
}

function fnvByte(h, b) {
  return Math.imul((h ^ (b & 0xff)) >>> 0, FNV_PRIME_32) >>> 0;
}

function fnvInt(h, n) {
  const v = (Number.isFinite(n) ? (n | 0) : 0) >>> 0;
  h = fnvByte(h, v & 0xff);
  h = fnvByte(h, (v >>> 8) & 0xff);
  h = fnvByte(h, (v >>> 16) & 0xff);
  return fnvByte(h, (v >>> 24) & 0xff);
}

function fnvFloat(h, v, scale = 100) {
  const q = Number.isFinite(v) ? Math.round(v * scale) : 0;
  return fnvInt(h, q === 0 ? 0 : q);
}

function fnvStr(h, s) {
  const str = String(s ?? '');
  h = fnvInt(h, str.length);
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h = fnvByte(h, c & 0xff);
    if (c > 0xff) h = fnvByte(h, (c >>> 8) & 0xff);
  }
  return h;
}

/** Deterministic 32-bit FNV-1a hash of an arbitrary string (8-char uppercase hex). */
export function computeFnv1a32(str) {
  let h = FNV_OFFSET_32;
  const s = String(str ?? '');
  for (let i = 0; i < s.length; i++) h = fnvByte(h, s.charCodeAt(i));
  return (h >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

/**
 * Computes a deterministic 32-bit FNV-1a state checksum over all active actors
 * (slots 0 & 1 in PvP, plus deterministic Raid Boss slot 2 in `coop_raid`),
 * boss phases, clashes, projectiles, and destructibles.
 */
export function computeSimChecksum(sim) {
  let h = FNV_OFFSET_32;
  const fighters = Array.isArray(sim?.fighters) ? sim.fighters : [];
  h = fnvInt(h, sim?.tick || 0);
  h = fnvStr(h, sim?.zoneId || 'wasteland');
  h = fnvStr(h, sim?.mode || (fighters.length >= 3 ? 'coop_raid' : 'pvp_1v1'));
  h = fnvInt(h, sim?.matchOver ? 1 : 0);
  h = fnvInt(h, sim?.winnerSlot ?? -1);
  h = fnvInt(h, fighters.length);

  for (let i = 0; i < fighters.length; i++) {
    const f = fighters[i];
    if (!f) continue;
    h = fnvInt(h, f.slot ?? i);
    h = fnvStr(h, f.fighterId || '');
    h = fnvInt(h, f.teamIndex ?? (i === 0 ? 0 : 1));
    h = fnvInt(h, f.isBoss ? 1 : 0);
    h = fnvFloat(h, f.pos?.x, 100);
    h = fnvFloat(h, f.pos?.y, 100);
    h = fnvFloat(h, f.pos?.z, 100);
    h = fnvFloat(h, f.vel?.x, 100);
    h = fnvFloat(h, f.vel?.y, 100);
    h = fnvFloat(h, f.vel?.z, 100);
    h = fnvFloat(h, f.hp, 10);
    h = fnvFloat(h, f.maxHp, 10);
    h = fnvFloat(h, f.ki, 100);
    h = fnvInt(h, f.skillStocks | 0);
    h = fnvInt(h, f.transformTier | 0);
    h = fnvInt(h, (f.sparkingMode || f.sparkingActive) ? 1 : 0);
    h = fnvInt(h, f.isAwakened ? 1 : 0);
    h = fnvStr(h, f.state || 'idle');
    h = fnvInt(h, f.hitstunTicks | 0);
    h = fnvInt(h, f.actionSeq | 0);
  }

  const rb = sim?.raidBoss;
  h = fnvInt(h, rb?.active ? 1 : 0);
  if (rb?.active) {
    h = fnvStr(h, rb.bossId || '');
    h = fnvInt(h, rb.phase | 0);
    h = fnvFloat(h, rb.staggerHp, 10);
    h = fnvInt(h, rb.staggeredTicks | 0);
    h = fnvStr(h, rb.telegraphKind || 'none');
  }

  const bc = sim?.beamClash?.clash;
  h = fnvInt(h, bc?.active ? 1 : 0);
  if (bc?.active) {
    h = fnvFloat(h, bc.balance01, 1000);
    h = fnvInt(h, bc.remainingTicks | 0);
  }
  const mc = sim?.meleeClash?.clash;
  h = fnvInt(h, mc?.active ? 1 : 0);
  if (mc?.active) {
    h = fnvFloat(h, mc.balance01, 1000);
    h = fnvInt(h, mc.remainingTicks | 0);
  }
  h = fnvInt(h, sim?.kiProjectiles?.length || 0);
  h = fnvInt(h, sim?.destruction?.shatteredCount || 0);

  const hash = h >>> 0;
  return {
    tick: sim?.tick || 0,
    hash,
    hex: hash.toString(16).toUpperCase().padStart(8, '0'),
    actorCount: fighters.length,
  };
}

function cloneVec3(v) {
  return v ? { x: v.x, y: v.y, z: v.z } : { x: 0, y: 0, z: 0 };
}

function clonePlain(obj) {
  if (obj === null || obj === undefined || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(clonePlain);
  if (obj instanceof Set) return [...obj].map(clonePlain);
  const out = {};
  for (const k of Object.keys(obj)) out[k] = clonePlain(obj[k]);
  return out;
}

function cloneFighterFull(f) {
  const out = clonePlain(f);
  out.pos = cloneVec3(f.pos);
  out.prevPos = cloneVec3(f.prevPos);
  out.vel = cloneVec3(f.vel);
  out.facingDir = cloneVec3(f.facingDir);
  out.zStepDir = cloneVec3(f.zStepDir);
  out.beamAimDir = cloneVec3(f.beamAimDir);
  out.wallSlamNormal = f.wallSlamNormal ? cloneVec3(f.wallSlamNormal) : null;
  out.perks = { ...(f.perks || {}) };
  return out;
}

/** Captures a complete lossless deterministic snapshot of `DBZBattleSimulation` for rollback. */
export function captureSimSnapshot(sim) {
  return {
    tick: sim.tick,
    zoneId: sim.zoneId,
    mode: sim.mode || (sim.fighters?.length >= 3 ? 'coop_raid' : 'pvp_1v1'),
    seed: sim.seed,
    matchOver: sim.matchOver,
    winnerSlot: sim.winnerSlot,
    koTicks: sim.koTicks,
    playerLockOn: sim.playerLockOn,
    freeRoam: sim.freeRoam,
    rngState: typeof sim.rng?.getState === 'function' ? sim.rng.getState() : null,
    fighters: sim.fighters.map(cloneFighterFull),
    kiProjectiles: sim.kiProjectiles.map(clonePlain),
    beamClash: { beams: sim.beamClash.beams.map(clonePlain), clash: clonePlain(sim.beamClash.clash) },
    meleeClash: { clash: clonePlain(sim.meleeClash.clash) },
    destruction: typeof sim.destruction?.exportFullState === 'function'
      ? sim.destruction.exportFullState()
      : { shatteredCount: sim.destruction?.shatteredCount || 0, formations: sim.destruction?.exportState?.() || [] },
    teamBattle: sim.teamBattle?.exportSnapshot?.() || null,
    matchRules: sim.matchRules ? {
      timeRemainingTicks: sim.matchRules.timeRemainingTicks,
      lastAnnouncedSec: sim.matchRules.lastAnnouncedSec,
      volcanicNamekActive: sim.matchRules.volcanicNamekActive,
      metrics: clonePlain(sim.matchRules.metrics),
    } : null,
    parryBuffer: sim.parryBuffer ? sim.parryBuffer.exportState() : null,
    stageHazards: sim.stageHazards ? sim.stageHazards.exportState() : null,
    dragonBalls: sim.dragonBalls ? sim.dragonBalls.exportState() : null,
    raidBoss: sim.raidBoss ? sim.raidBoss.exportState() : null,
    banter: sim.banter ? { lastBanterTick: sim.banter.lastBanterTick, firedKeys: [...sim.banter.firedKeys] } : null,
    cpuState: clonePlain(sim._cpuState || [{}, {}]),
    dramaticFinish: sim.dramaticFinish ? clonePlain(sim.dramaticFinish) : null,
    cellJrs: Array.isArray(sim.cellJrs) ? sim.cellJrs.map(clonePlain) : null,
    serialized: typeof sim.serializeState === 'function' && typeof sim.deserializeState === 'function'
      ? clonePlain(sim.serializeState())
      : null,
  };
}

/** Restores a complete lossless deterministic snapshot back into `DBZBattleSimulation`. */
export function restoreSimSnapshot(sim, snap) {
  if (!sim || !snap) return false;
  if (snap.serialized != null && typeof sim.deserializeState === 'function') {
    sim.deserializeState(clonePlain(snap.serialized));
  }
  sim.tick = snap.tick;
  sim.zoneId = snap.zoneId;
  if ('mode' in sim || snap.mode) sim.mode = snap.mode;
  sim.seed = snap.seed;
  sim.matchOver = snap.matchOver;
  sim.winnerSlot = snap.winnerSlot;
  sim.koTicks = snap.koTicks;
  sim.playerLockOn = snap.playerLockOn;
  sim.freeRoam = snap.freeRoam;

  if (snap.rngState !== null && typeof sim.rng?.setState === 'function') sim.rng.setState(snap.rngState);
  for (let i = 0; i < snap.fighters.length; i++) {
    const restored = cloneFighterFull(snap.fighters[i]);
    if (sim.fighters[i]) {
      for (const k of Object.keys(sim.fighters[i])) {
        if (!(k in restored)) delete sim.fighters[i][k];
      }
      Object.assign(sim.fighters[i], restored);
    } else {
      sim.fighters[i] = restored;
    }
  }
  sim.fighters.length = snap.fighters.length;
  sim.kiProjectiles = snap.kiProjectiles.map(clonePlain);

  if (snap.beamClash) {
    sim.beamClash.beams = snap.beamClash.beams.map(clonePlain);
    Object.assign(sim.beamClash.clash, clonePlain(snap.beamClash.clash));
  }
  if (snap.meleeClash) Object.assign(sim.meleeClash.clash, clonePlain(snap.meleeClash.clash));
  if (snap.destruction && sim.destruction) {
    if (typeof sim.destruction.applyFullState === 'function') sim.destruction.applyFullState(snap.destruction);
    else { sim.destruction.shatteredCount = snap.destruction.shatteredCount || 0; sim.destruction.applyState(snap.destruction.formations); }
  }
  if (snap.teamBattle && sim.teamBattle) sim.teamBattle.applySnapshot(snap.teamBattle);
  if (snap.matchRules && sim.matchRules) {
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
  if (snap.dramaticFinish !== undefined && ('dramaticFinish' in sim || snap.dramaticFinish !== null)) {
    sim.dramaticFinish = snap.dramaticFinish ? clonePlain(snap.dramaticFinish) : null;
  }
  if (snap.cellJrs !== null) sim.cellJrs = snap.cellJrs.map(clonePlain);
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
 * Deterministic Rollback Netcode Controller supporting up to 6-frame rollback re-simulation,
 * adaptive 2..4 frame input delay, 30-tick FNV-1a checksum verification, and `pvp_1v1`,
 * `pvp_3v3`, and `coop_raid` (Host P1 slot 0 + Guest P2 slot 1 vs deterministic Boss slot 2).
 */
export class RollbackController {
  constructor({
    maxRollbackFrames = MAX_ROLLBACK_FRAMES,
    localSlot = 0,
    initialDelayFrames = 2,
    bufferSize = 24,
    mode = 'pvp_1v1',
    checksumInterval = CHECKSUM_INTERVAL_TICKS,
    maxWaitFrames = 240,
    bossInputProvider = null,
  } = {}) {
    this.maxRollbackFrames = clamp(maxRollbackFrames, 1, MAX_ROLLBACK_FRAMES);
    this.localSlot = localSlot === 1 ? 1 : 0;
    this.remoteSlot = 1 - this.localSlot;
    this.mode = normalizeOnlineMode(mode);
    this.delayFrames = clamp(initialDelayFrames, MIN_INPUT_DELAY_FRAMES, MAX_INPUT_DELAY_FRAMES);
    this.bufferSize = Math.max(bufferSize, this.maxRollbackFrames + 8);
    this.checksumInterval = Math.max(1, Number(checksumInterval) || CHECKSUM_INTERVAL_TICKS);
    this.maxWaitFrames = Math.max(0, Number(maxWaitFrames) || 0);
    this.bossInputProvider = typeof bossInputProvider === 'function' ? bossInputProvider : null;
    this.smoothedRttMs = 36;
    this.reset();
  }

  reset() {
    this.snapshots = new Map();
    this.localInputs = new Map();
    this.remoteInputs = new Map();
    this.usedRemoteInputs = new Map();
    this.localChecksums = new Map();
    this.remoteChecksums = new Map();
    this.verifiedChecksums = new Set();
    this._sentChecksums = new Set();
    this.lastConfirmedRemoteInput = null;
    this.confirmedRemoteTick = -1;
    this.highestRemoteTick = -1;
    this.pendingRollbackTick = -1;
    this.lastChecksumTick = -1;
    this.lastLocalChecksum = null;
    this.lastRemoteChecksum = null;
    this._stallTicks = 0;
    this.stats = {
      rollbackCount: 0,
      maxRollbackDepth: 0,
      lastRollbackFrames: 0,
      predictionsUsed: 0,
      stallFrames: 0,
      desyncCount: 0,
      checksumVerifiedCount: 0,
      checksumMatch: true,
      lastDesyncTick: -1,
    };
  }

  setMode(mode, { bossInputProvider } = {}) {
    this.mode = normalizeOnlineMode(mode);
    if (bossInputProvider !== undefined) {
      this.bossInputProvider = typeof bossInputProvider === 'function' ? bossInputProvider : null;
    }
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
    if (!Number.isFinite(tick) || tick < 0) return;
    const cloned = { ...input };
    this.remoteInputs.set(tick, cloned);
    if (tick > this.highestRemoteTick) {
      this.highestRemoteTick = tick;
      this.lastConfirmedRemoteInput = cloned;
      this._stallTicks = 0;
    }
    // Advance confirmedRemoteTick strictly contiguously so out-of-order UDP ticks
    // never let popConfirmedChecksum() lock a 30-tick checksum on a predicted frame.
    while (this.remoteInputs.has(this.confirmedRemoteTick + 1)) {
      this.confirmedRemoteTick++;
      this._stallTicks = 0;
    }
    // Safety valve: if an unrecoverable gap exceeds the full input history buffer,
    // advance past the expired gap so rollback cannot deadlock permanently.
    if (this.highestRemoteTick - this.confirmedRemoteTick > this.bufferSize) {
      const floorTick = Math.max(this.confirmedRemoteTick, this.highestRemoteTick - this.maxRollbackFrames - 1);
      this.confirmedRemoteTick = floorTick;
      while (this.remoteInputs.has(this.confirmedRemoteTick + 1)) {
        this.confirmedRemoteTick++;
      }
      this._stallTicks = 0;
    }
    const simulated = this.usedRemoteInputs.get(tick);
    if (simulated && !inputsEqual(simulated, cloned)) {
      if (this.pendingRollbackTick < 0 || tick < this.pendingRollbackTick) {
        this.pendingRollbackTick = tick;
      }
    }
    this._prune(tick);
  }

  /** Registers a peer's 30-tick FNV-1a checksum and verifies parity once inputs through `tick` are confirmed. */
  receiveRemoteChecksum(tick, checksumHex, { forceCompare = false } = {}) {
    if (!Number.isFinite(tick) || !checksumHex) return null;
    const normalized = String(checksumHex).trim().toUpperCase();
    this.remoteChecksums.set(tick, normalized);
    this.lastRemoteChecksum = normalized;
    const rollbackPendingForTick = this.pendingRollbackTick >= 0 && this.pendingRollbackTick <= tick;
    if (forceCompare || (!rollbackPendingForTick && (tick <= this.confirmedRemoteTick || (this.confirmedRemoteTick < 0 && this.localChecksums.has(tick))))) {
      return this._compareChecksumAt(tick);
    }
    return null;
  }

  _compareChecksumAt(tick) {
    if (this.verifiedChecksums.has(tick)) return null;
    const localHex = this.localChecksums.get(tick);
    const remoteHex = this.remoteChecksums.get(tick);
    if (!localHex || !remoteHex) return null;
    this.verifiedChecksums.add(tick);
    const match = localHex === remoteHex;
    if (match) {
      this.stats.checksumVerifiedCount++;
      this.stats.checksumMatch = true;
    } else {
      this.stats.desyncCount++;
      this.stats.checksumMatch = false;
      this.stats.lastDesyncTick = tick;
    }
    return { tick, match, localChecksum: localHex, remoteChecksum: remoteHex };
  }

  _reconcileChecksums() {
    let lastResult = null;
    for (const tick of this.remoteChecksums.keys()) {
      const rollbackPendingForTick = this.pendingRollbackTick >= 0 && this.pendingRollbackTick <= tick;
      if (!rollbackPendingForTick && tick <= this.confirmedRemoteTick && !this.verifiedChecksums.has(tick) && this.localChecksums.has(tick)) {
        const res = this._compareChecksumAt(tick);
        if (res) lastResult = res;
      }
    }
    return lastResult;
  }

  /** Returns the next unsent confirmed 30-tick checksum ready to send on the reliable control channel. */
  popConfirmedChecksum() {
    let candidateTick = -1;
    for (const tick of this.localChecksums.keys()) {
      const rollbackPendingForTick = this.pendingRollbackTick >= 0 && this.pendingRollbackTick <= tick;
      if (!rollbackPendingForTick && tick <= this.confirmedRemoteTick && !this._sentChecksums.has(tick)) {
        if (candidateTick < 0 || tick < candidateTick) candidateTick = tick;
      }
    }
    if (candidateTick < 0) return null;
    this._sentChecksums.add(candidateTick);
    return {
      tick: candidateTick,
      checksum: this.localChecksums.get(candidateTick),
      mode: this.mode,
    };
  }

  _recordChecksumIfBoundary(sim) {
    if (!sim || sim.tick <= 0 || sim.tick % this.checksumInterval !== 0) return null;
    const cs = computeSimChecksum(sim);
    this.localChecksums.set(sim.tick, cs.hex);
    this.lastChecksumTick = sim.tick;
    this.lastLocalChecksum = cs.hex;
    return cs;
  }

  _predictRemoteInput(tick, fallbackInput) {
    if (this.remoteInputs.has(tick)) return { input: this.remoteInputs.get(tick), predicted: false };
    if (this.lastConfirmedRemoteInput) {
      const pred = {
        ...this.lastConfirmedRemoteInput,
        attackPressed: false, heavyRelease: false, kiBlastTap: false, specialPressed: false,
        vanishPressed: false, transformPressed: false, beamPressed: false, grabPressed: false,
        revengePressed: false, ukemiPressed: false, dashTap: false, ascendPressed: false,
        zBurstPressed: false, clashMash: false, clashSurge: false, tagSwitchSlot: -1,
      };
      for (const k of OPTIONAL_EDGE_KEYS) {
        if (k in this.lastConfirmedRemoteInput) pred[k] = false;
      }
      return { predicted: true, input: pred };
    }
    return { input: { ...fallbackInput }, predicted: true };
  }

  _buildInputs(sim, localInp, remoteInp) {
    const pair = this.localSlot === 0 ? [localInp, remoteInp] : [remoteInp, localInp];
    const isCoop = this.mode === 'coop_raid' || (sim?.fighters?.length >= 3);
    if (isCoop && this.bossInputProvider) {
      pair.push(this.bossInputProvider(sim, sim.tick));
    }
    return pair;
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
          sim.step(this._buildInputs(sim, loc, rem.input), dt);
          this._recordChecksumIfBoundary(sim);
        }
      }
      this.pendingRollbackTick = -1;
    }

    // GGPO Rollback Window Barrier: hold briefly when peer falls > maxRollbackFrames behind
    // (e.g. asymmetric GLB/zone preload on match start) so rollback stays bit-identical from tick 0.
    if (
      this.maxWaitFrames > 0 &&
      (sim.tick - this.confirmedRemoteTick) > this.maxRollbackFrames &&
      this._stallTicks < this.maxWaitFrames
    ) {
      this._stallTicks++;
      this.stats.stallFrames++;
      const checksumCheck = this._reconcileChecksums();
      return {
        events: [],
        rolledBackFrames,
        predictedRemote: false,
        stalledForRemote: true,
        tick: sim.tick,
        checksum: null,
        checksumCheck,
      };
    }
    this._stallTicks = 0;

    const currentTick = sim.tick;
    this.snapshots.set(currentTick, captureSimSnapshot(sim));
    const effectiveLocal = this.localInputs.get(currentTick) || { ...localInput };
    this.localInputs.set(currentTick, effectiveLocal);
    const remRes = this._predictRemoteInput(currentTick, fallbackRemoteInput);
    if (remRes.predicted) this.stats.predictionsUsed++;
    this.usedRemoteInputs.set(currentTick, { ...remRes.input });

    const events = sim.step(this._buildInputs(sim, effectiveLocal, remRes.input), dt);
    const checksum = this._recordChecksumIfBoundary(sim);
    const checksumCheck = this._reconcileChecksums();
    this._prune(currentTick);
    return {
      events,
      rolledBackFrames,
      predictedRemote: remRes.predicted,
      tick: sim.tick,
      checksum,
      checksumCheck,
    };
  }

  _prune(currentTick) {
    const cutoff = currentTick - this.bufferSize;
    if (cutoff > 0) {
      for (const k of this.snapshots.keys()) if (k < cutoff) this.snapshots.delete(k);
      for (const k of this.localInputs.keys()) if (k < cutoff) this.localInputs.delete(k);
      for (const k of this.remoteInputs.keys()) if (k < cutoff) this.remoteInputs.delete(k);
      for (const k of this.usedRemoteInputs.keys()) if (k < cutoff) this.usedRemoteInputs.delete(k);
    }
    const csCutoff = currentTick - Math.max(this.bufferSize, this.checksumInterval * 4);
    if (csCutoff > 0) {
      for (const k of this.localChecksums.keys()) if (k < csCutoff) this.localChecksums.delete(k);
      for (const k of this.remoteChecksums.keys()) if (k < csCutoff) this.remoteChecksums.delete(k);
      for (const k of this.verifiedChecksums) if (k < csCutoff) this.verifiedChecksums.delete(k);
      for (const k of this._sentChecksums) if (k < csCutoff) this._sentChecksums.delete(k);
    }
  }

  getTelemetry() {
    return {
      mode: this.mode,
      localSlot: this.localSlot,
      rttMs: +this.smoothedRttMs.toFixed(1),
      inputDelayFrames: this.delayFrames,
      rollbackCount: this.stats.rollbackCount,
      maxRollbackDepth: this.stats.maxRollbackDepth,
      lastRollbackFrames: this.stats.lastRollbackFrames,
      predictionsUsed: this.stats.predictionsUsed,
      desyncCount: this.stats.desyncCount,
      checksumMatch: this.stats.checksumMatch,
      checksumVerifiedCount: this.stats.checksumVerifiedCount,
      lastChecksumTick: this.lastChecksumTick,
      lastLocalChecksum: this.lastLocalChecksum,
      lastRemoteChecksum: this.lastRemoteChecksum,
      confirmedRemoteTick: this.confirmedRemoteTick,
    };
  }

  getStats() {
    return {
      ...this.stats,
      mode: this.mode,
      delayFrames: this.delayFrames,
      inputDelayFrames: this.delayFrames,
      smoothedRttMs: +this.smoothedRttMs.toFixed(1),
      rttMs: +this.smoothedRttMs.toFixed(1),
      confirmedRemoteTick: this.confirmedRemoteTick,
      lastChecksumTick: this.lastChecksumTick,
      lastLocalChecksum: this.lastLocalChecksum,
      lastRemoteChecksum: this.lastRemoteChecksum,
    };
  }
}
