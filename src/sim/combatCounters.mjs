/**
 * Precision Sparking! ZERO Combat Counterplay, Directional Rush Finishers,
 * Z-Burst Dash Flank, 3v3 Tag-Combo Switch Cancel & Escalating Z-Vanish Costs.
 * Pure deterministic 60 Hz simulation module (Zero DOM / Zero Three.js).
 */

import { ARENA_HALF_SPAN, SKY_CEILING_Y, v3, vAdd, vSub, vScale, vNorm, vDist, vLerp, clamp, sampleTerrainHeight, getWaterLevel } from './math3d.mjs';
import { getFighterDef } from './fightersData.mjs';

export const JUST_GUARD_WINDOW_MS = 242;
export const WARD_BUFFER_MS = 104;
export const JUST_GUARD_TICKS = Math.round((JUST_GUARD_WINDOW_MS / 1000) * 60); // 15 ticks
export const WARD_BUFFER_TICKS = Math.round((WARD_BUFFER_MS / 1000) * 60); // 6 ticks
export const PERCEPTION_STAMINA_DRAIN_PER_SEC = 0.65;
export const PERCEPTION_BEAM_DEFLECT_KI_COST = 0.45;
export const Z_BURST_KI_COST = 1.0;
export const Z_BURST_DURATION_TICKS = 18;
export const Z_BURST_SPEED_MPS = 52.0;
export const TAG_COMBO_SWITCH_KI_COST = 1.0;

/** Escalating Z-Vanish Ki cost per consecutive vanish chain step. */
export const Z_VANISH_KI_COSTS = Object.freeze([0.50, 0.85, 1.25, 1.75]);

export const FINISHER_DIRS = Object.freeze({ NEUTRAL: 0, UP: 1, DOWN: -1, FORWARD: 2 });

export function getZVanishKiCost(chainStep = 0) {
  return Z_VANISH_KI_COSTS[clamp(Math.floor(chainStep || 0), 0, Z_VANISH_KI_COSTS.length - 1)];
}

export function canAffordZVanish(fighter, chainStep = 0) {
  if (!fighter) return false;
  if (fighter.ki >= getZVanishKiCost(chainStep) - 1e-6) return true;
  return chainStep < 2 && fighter.skillStocks >= 1;
}

export function spendZVanishCost(fighter, chainStep = 0) {
  const cost = getZVanishKiCost(chainStep);
  if (fighter.ki >= cost - 1e-6) {
    fighter.ki = Math.max(0, fighter.ki - cost);
    return { paidWith: 'ki', kiCost: cost };
  }
  fighter.skillStocks = Math.max(0, fighter.skillStocks - 1);
  return { paidWith: 'stock', kiCost: 0 };
}

function createSlotParryState() {
  return {
    parryWindowTicks: 0,
    wardBufferTicks: 0,
    cooldownTicks: 0,
    prevGuardHeld: false,
    prevPerceptionHeld: false,
    perceptionActive: false,
    fatigueTicks: 0,
    totalParries: 0,
  };
}

/**
 * Tracks 242 ms Just-Guard / Super Perception window, 104 ms ward buffer,
 * counter-stance stamina drain, and Ki-beam deflection eligibility for both slots.
 */
export class DefensiveParryBuffer {
  constructor(slotCount = 2) {
    this.slots = Array.from({ length: Math.max(2, slotCount) }, () => createSlotParryState());
  }

  reset(slotCount = 2) {
    this.slots = Array.from({ length: Math.max(2, slotCount) }, () => createSlotParryState());
  }

  _ensureSlot(slot) {
    while (this.slots.length <= slot) this.slots.push(createSlotParryState());
    return this.slots[slot];
  }

  stepSlot(slot, fighter, input, dt = 1 / 60) {
    const st = this._ensureSlot(slot);
    if (!st || !fighter) return st;

    st.parryWindowTicks = Math.max(0, st.parryWindowTicks - 1);
    st.wardBufferTicks = Math.max(0, st.wardBufferTicks - 1);
    st.cooldownTicks = Math.max(0, st.cooldownTicks - 1);
    st.fatigueTicks = Math.max(0, st.fatigueTicks - 1);

    const guardHeld = Boolean(input?.guardHold);
    const perceptionHeld = Boolean(input?.perceptionHold);
    const rising = (guardHeld && !st.prevGuardHeld) || (perceptionHeld && !st.prevPerceptionHeld);
    const canStart =
      st.cooldownTicks === 0 && st.fatigueTicks === 0 &&
      fighter.state !== 'ko' && fighter.state !== 'victory' && fighter.state !== 'thrown' &&
      fighter.state !== 'beam_clash' && fighter.state !== 'melee_clash';

    if (canStart && rising) {
      if (fighter.hitstunTicks > 0 || fighter.state === 'attack_rush' || fighter.state === 'attack_heavy') {
        st.wardBufferTicks = WARD_BUFFER_TICKS;
      } else {
        st.parryWindowTicks = JUST_GUARD_TICKS;
        st.wardBufferTicks = WARD_BUFFER_TICKS;
      }
    }

    const neutralState = fighter.state === 'idle' || fighter.state === 'move' || fighter.state === 'guard' || fighter.state === 'super_perception';
    if (st.wardBufferTicks > 0 && st.parryWindowTicks === 0 && canStart && fighter.hitstunTicks === 0 && neutralState && (perceptionHeld || guardHeld)) {
      st.parryWindowTicks = JUST_GUARD_TICKS;
    }

    if (perceptionHeld && st.fatigueTicks === 0 && fighter.hitstunTicks === 0 && fighter.ki > 0.08 && neutralState) {
      st.perceptionActive = true;
      fighter.ki = Math.max(0, fighter.ki - PERCEPTION_STAMINA_DRAIN_PER_SEC * dt);
      if (fighter.ki <= 0.05) {
        st.perceptionActive = false;
        st.parryWindowTicks = 0;
        st.fatigueTicks = 24;
      }
    } else {
      if (st.perceptionActive && !perceptionHeld) {
        st.wardBufferTicks = Math.max(st.wardBufferTicks, WARD_BUFFER_TICKS);
        st.cooldownTicks = Math.max(st.cooldownTicks, 8);
      }
      st.perceptionActive = false;
    }

    st.prevGuardHeld = guardHeld;
    st.prevPerceptionHeld = perceptionHeld;
    return st;
  }

  canJustGuard(slot, fighter, { unblockable = false } = {}) {
    if (unblockable) return false;
    const st = this.slots[slot];
    if (!st || !fighter || fighter.hitstunTicks > 0 || st.fatigueTicks > 0) return false;
    return st.parryWindowTicks > 0 || st.perceptionActive;
  }

  canDeflectBeam(slot, fighter, beam) {
    const st = this.slots[slot];
    if (!st || !fighter || fighter.hitstunTicks > 0 || st.fatigueTicks > 0) return false;
    if (fighter.ki < PERCEPTION_BEAM_DEFLECT_KI_COST - 1e-6) return false;
    return beam?.piercesGuard ? st.perceptionActive : (st.perceptionActive || st.parryWindowTicks > 0);
  }

  isWardActive(slot) {
    return (this.slots[slot]?.wardBufferTicks || 0) > 0;
  }

  consumeParry(slot, fighter, attacker, kind = 'melee_parry') {
    const st = this.slots[slot];
    if (!st) return null;
    st.parryWindowTicks = 0;
    st.wardBufferTicks = WARD_BUFFER_TICKS;
    st.cooldownTicks = 6;
    st.totalParries++;

    const kiGained = kind === 'beam_deflect' ? 0.30 : 0.55;
    if (kind === 'beam_deflect') {
      fighter.ki = Math.max(0, fighter.ki - PERCEPTION_BEAM_DEFLECT_KI_COST);
    } else {
      fighter.ki = Math.min(fighter.maxKi, fighter.ki + kiGained);
      fighter.skillAccrual = Math.min(3.9, (fighter.skillAccrual || 0) + 0.35);
    }
    fighter.invulnTicks = Math.max(fighter.invulnTicks || 0, 12);
    fighter.state = 'idle';
    fighter.animClip = 'Ki_Deflect_Swat';
    fighter.actionSeq = (fighter.actionSeq || 0) + 1;

    let kiDrained = 0;
    if (kind === 'melee_parry' && attacker) {
      kiDrained = Math.min(attacker.ki, 0.45);
      attacker.ki = Math.max(0, attacker.ki - kiDrained);
      attacker.hitstunTicks = Math.max(attacker.hitstunTicks, 20);
      attacker.hitstunElapsedTicks = 0;
      attacker.state = 'hitstun';
      attacker.hitstunClip = 'Hitstun_Gut';
      attacker.animClip = 'Hitstun_Gut';
      attacker.vel = vScale(vNorm(vSub(attacker.pos, fighter.pos), fighter.facingDir), 5.5);
    }

    return {
      type: 'super_perception_parry',
      slot: fighter.slot,
      attackerSlot: attacker ? attacker.slot : 1 - fighter.slot,
      fighterId: fighter.fighterId,
      kind,
      perfect: true,
      kiGained,
      kiDrained,
      counterAdvantageTicks: kind === 'melee_parry' ? 20 : 12,
      pos: { ...fighter.pos },
      hitstopMs: kind === 'beam_deflect' ? 62 : 56,
    };
  }

  exportState() {
    return this.slots.map((s) => ({ ...s }));
  }

  applyState(snap) {
    if (!Array.isArray(snap) || snap.length < 2) return;
    this.slots = snap.map((s) => ({ ...createSlotParryState(), ...s }));
  }
}

export function resolveFinisherDir(input, { isHeavy = false } = {}) {
  if (input && (input.finisherDir === 1 || input.finisherDir === -1 || input.finisherDir === 2)) return input.finisherDir;
  if (input?.ascend) return FINISHER_DIRS.UP;
  if (input?.dive) return FINISHER_DIRS.DOWN;
  if (!isHeavy && (input?.moveZ || 0) > 0.65 && Math.abs(input?.moveX || 0) < 0.35) return FINISHER_DIRS.FORWARD;
  return FINISHER_DIRS.NEUTRAL;
}

export function computeDirectionalFinisherOutcome(finisherDir, dirToRival, baseLaunchMps = 34.0) {
  if (finisherDir === FINISHER_DIRS.UP) {
    return {
      finisherDir: 1, kind: 'up_launcher', attackerClip: 'Heavy_Up_Kick', victimClip: 'Hitstun_Launch',
      launchVec: vAdd(vScale(dirToRival, 14.0), v3(0, 32.0, 0)), baseHitstun: 34, pursuitWindowTicks: 42, damageMult: 1.05, hitstopMs: 60,
    };
  }
  if (finisherDir === FINISHER_DIRS.DOWN) {
    return {
      finisherDir: -1, kind: 'meteor_down_slam', attackerClip: 'Heavy_Down_Spike', victimClip: 'Hitstun_Launch',
      launchVec: vAdd(vScale(dirToRival, 18.0), v3(0, -32.0, 0)), baseHitstun: 32, pursuitWindowTicks: 36, damageMult: 1.12, hitstopMs: 64,
    };
  }
  if (finisherDir === FINISHER_DIRS.FORWARD) {
    return {
      finisherDir: 2, kind: 'forward_gut_stun', attackerClip: 'Attack_Heavy', victimClip: 'Hitstun_Gut',
      launchVec: vAdd(vScale(dirToRival, 5.5), v3(0, 0.5, 0)), baseHitstun: 42, pursuitWindowTicks: 24, damageMult: 0.96, hitstopMs: 62,
    };
  }
  const vec = vScale(dirToRival, baseLaunchMps);
  vec.y += 4.5;
  return {
    finisherDir: 0, kind: 'neutral_knockback', attackerClip: 'Attack_Heavy', victimClip: 'Hitstun_Launch',
    launchVec: vec, baseHitstun: 30, pursuitWindowTicks: 36, damageMult: 1.0, hitstopMs: 58,
  };
}

export function startZBurstFlank(sim, fighter, rival, input, eventsOut) {
  if (!fighter || !rival || fighter.ki < Z_BURST_KI_COST - 1e-6) return false;
  if (fighter.hitstunTicks > 0 || fighter.state === 'ko' || fighter.state === 'thrown') return false;

  fighter.ki = Math.max(0, fighter.ki - Z_BURST_KI_COST);
  const side = Math.abs(input?.moveX || 0) > 0.2 ? Math.sign(input.moveX) : (fighter.slot === 0 ? 1 : -1);
  fighter.state = 'z_burst_flank';
  fighter.zBurstTicks = Z_BURST_DURATION_TICKS;
  fighter.zBurstSide = side;
  fighter.invulnTicks = Math.max(fighter.invulnTicks || 0, 8);
  fighter.isFlying = true;
  fighter.isGrounded = false;
  fighter.animClip = 'Dragon_Pursuit';
  fighter.actionSeq = (fighter.actionSeq || 0) + 1;

  const def = getFighterDef(fighter.fighterId);
  if (eventsOut) {
    eventsOut.push({
      type: 'z_burst_flank', slot: fighter.slot, targetSlot: rival.slot, fighterId: fighter.fighterId, side,
      startPos: { ...fighter.pos }, targetPos: vAdd(rival.pos, vScale(rival.facingDir, -2.5)),
      kiCost: Z_BURST_KI_COST, colorHex: fighter.isAwakened ? def.awakenedAuraHex : def.auraHex, hitstopMs: 24,
    });
  }
  return true;
}

export function stepZBurstFlank(sim, fighter, rival, input, dt = 1 / 60) {
  if (fighter.state !== 'z_burst_flank' || (fighter.zBurstTicks || 0) <= 0) return false;

  const behindPt = vAdd(rival.pos, vScale(rival.facingDir, -2.35));
  const floorY = Math.max(sampleTerrainHeight(sim.zoneId, behindPt.x, behindPt.z), getWaterLevel(sim.zoneId));
  const clampedTarget = v3(
    clamp(behindPt.x, -ARENA_HALF_SPAN, ARENA_HALF_SPAN),
    clamp(Math.max(rival.pos.y + 0.35, floorY + 0.6), floorY + 0.4, SKY_CEILING_Y),
    clamp(behindPt.z, -ARENA_HALF_SPAN, ARENA_HALF_SPAN)
  );
  const distToBehind = vDist(fighter.pos, clampedTarget);

  if ((input?.attackPressed || input?.heavyHold) && distToBehind <= 3.6) {
    fighter.zBurstTicks = 0;
    fighter.state = 'idle';
    fighter.comboWindowTicks = 24;
    return false;
  }

  fighter.zBurstTicks--;
  const progress = 1.0 - fighter.zBurstTicks / Z_BURST_DURATION_TICKS;
  const toGoalDir = vNorm(vSub(clampedTarget, fighter.pos), fighter.facingDir);
  const lateral = vNorm({ x: -toGoalDir.z, y: 0, z: toGoalDir.x }, v3(1, 0, 0));
  const curvedDir = vNorm(vAdd(toGoalDir, vScale(lateral, Math.sin(progress * Math.PI) * 0.72 * (fighter.zBurstSide || 1))), toGoalDir);

  const def = getFighterDef(fighter.fighterId);
  const spd = Z_BURST_SPEED_MPS * (fighter.isAwakened ? def.awakenedSpeedMult : def.baseSpeedMult);
  fighter.vel = vLerp(fighter.vel, vScale(curvedDir, spd), 0.72);
  fighter.pos = vAdd(fighter.pos, vScale(fighter.vel, dt));
  fighter.facingDir = vNorm(vSub(rival.pos, fighter.pos), fighter.facingDir);
  fighter.yaw = Math.atan2(fighter.facingDir.x, fighter.facingDir.z);
  fighter.bankRoll = clamp(-(fighter.zBurstSide || 1) * 0.62, -0.65, 0.65);
  fighter.animClip = 'Dragon_Pursuit';

  if (distToBehind <= 1.85 || fighter.zBurstTicks <= 0) {
    fighter.zBurstTicks = 0;
    fighter.state = 'idle';
    fighter.vel = vScale(fighter.vel, 0.2);
    fighter.comboWindowTicks = 24;
  }
  return true;
}

export function tryTagComboSwitchCancel(sim, side, targetIdx, eventsOut) {
  if (!sim?.teamBattle?.isTeamBattle?.()) return false;
  const f = sim.fighters[side];
  const rival = sim.fighters[1 - side];
  if (!f || !rival || sim.matchOver || f.ki < TAG_COMBO_SWITCH_KI_COST - 1e-6) return false;

  const inCombo =
    f.state === 'attack_rush' || f.state === 'attack_heavy' || f.state === 'dragon_pursuit' ||
    f.state === 'z_burst_flank' || (f.pursuitWindowTicks || 0) > 0;
  const rivalVulnerable = rival.hitstunTicks > 0 || rival.state === 'wall_slam' || rival.state === 'ground_skid';
  if (!inCombo || !rivalVulnerable) return false;

  const prevId = f.fighterId;
  const prevCooldown = sim.teamBattle.switchCooldownTicks[side];
  if (prevCooldown > 180) return false;
  sim.teamBattle.switchCooldownTicks[side] = 0;
  if (!sim.teamBattle.canTagSwitch(sim, side, targetIdx)) {
    sim.teamBattle.switchCooldownTicks[side] = prevCooldown;
    return false;
  }

  f.ki = Math.max(0, f.ki - TAG_COMBO_SWITCH_KI_COST);
  if (!sim.teamBattle.executeTagSwitch(sim, side, targetIdx, eventsOut, false)) return false;

  const toRival = vNorm(vSub(rival.pos, f.pos), f.facingDir);
  f.pos = vSub(rival.pos, vScale(toRival, 4.4));
  const floorY = Math.max(sampleTerrainHeight(sim.zoneId, f.pos.x, f.pos.z), getWaterLevel(sim.zoneId));
  f.pos.y = Math.max(f.pos.y, floorY + 0.8);
  f.prevPos = { ...f.pos };
  f.state = 'dragon_pursuit';
  f.pursuitTicks = 18;
  f.animClip = 'Dragon_Pursuit';
  f.vel = vScale(toRival, 48.0);
  rival.hitstunTicks = Math.max(rival.hitstunTicks, 26);

  if (eventsOut) {
    eventsOut.push({
      type: 'tag_combo_switch', slot: side, fromFighterId: prevId, toFighterId: f.fighterId,
      pos: { ...f.pos }, rivalPos: { ...rival.pos }, kiCost: TAG_COMBO_SWITCH_KI_COST, hitstopMs: 42,
    });
  }
  return true;
}
