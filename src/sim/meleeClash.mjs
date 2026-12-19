/**
 * Deterministic Melee / Dragon Rush Clash Tug-of-War System.
 * Zero DOM / Zero Three.js dependencies.
 * Triggers when opposing Dragon Dashes or synchronized melee strikes collide within 2.8m
 * while no Beam Clash is active.
 */

import {
  ARENA_HALF_SPAN,
  SKY_CEILING_Y,
  v3,
  vAdd,
  vSub,
  vScale,
  vDot,
  vNorm,
  vDist,
  vLerp,
  clamp,
} from './math3d.mjs';
import { getFighterDef } from './fightersData.mjs';

export const MELEE_CLASH_DURATION_TICKS = 132; // 2.2 seconds @ 60 Hz

function isClashEligibleFighter(f) {
  if (!f || f.hp <= 0 || f.hitstunTicks > 0) return false;
  return (
    f.state !== 'hitstun' &&
    f.state !== 'ko' &&
    f.state !== 'thrown' &&
    f.state !== 'victory' &&
    f.state !== 'wall_slam' &&
    f.state !== 'ground_skid' &&
    f.state !== 'beam_clash'
  );
}

function isMeleeStartupOrActive(f) {
  if (f.state === 'dragon_pursuit') return (f.pursuitTicks || 0) > 0;
  if (f.state === 'attack_rush' || f.state === 'attack_heavy') {
    return !f.attackActiveHitDone && (f.actionTicks || 0) <= 12;
  }
  return false;
}

function meleeStartAge(f) {
  if (f.state === 'dragon_pursuit') return Math.max(0, 22 - (f.pursuitTicks || 0));
  return f.actionTicks || 0;
}

export class MeleeClashSystem {
  constructor() {
    this.clash = {
      active: false,
      point3D: v3(0, 10, 0),
      axisAtoB: v3(0, 0, 1),
      balance01: 0.5,
      remainingTicks: 0,
      maxTicks: MELEE_CLASH_DURATION_TICKS,
      mashPowerA: 0,
      mashPowerB: 0,
      surgeCooldownA: 0,
      surgeCooldownB: 0,
      winnerSlot: -1,
    };
  }

  reset() {
    this.clash.active = false;
    this.clash.point3D = v3(0, 10, 0);
    this.clash.axisAtoB = v3(0, 0, 1);
    this.clash.balance01 = 0.5;
    this.clash.remainingTicks = 0;
    this.clash.maxTicks = MELEE_CLASH_DURATION_TICKS;
    this.clash.mashPowerA = 0;
    this.clash.mashPowerB = 0;
    this.clash.surgeCooldownA = 0;
    this.clash.surgeCooldownB = 0;
    this.clash.winnerSlot = -1;
  }

  tryTriggerClash(fighters, beamClashActive, tick, eventsOut) {
    if (this.clash.active || beamClashActive) return false;
    const f0 = fighters?.[0];
    const f1 = fighters?.[1];
    if (!isClashEligibleFighter(f0) || !isClashEligibleFighter(f1)) return false;

    const dist = vDist(f0.pos, f1.pos);
    if (dist > 2.8) return false;

    const bothOpposingDash =
      f0.state === 'dragon_dash' &&
      f1.state === 'dragon_dash' &&
      vDot(f0.facingDir, f1.facingDir) < -0.25;

    const bothMelee =
      isMeleeStartupOrActive(f0) &&
      isMeleeStartupOrActive(f1) &&
      Math.abs(meleeStartAge(f0) - meleeStartAge(f1)) <= 3;

    if (!bothOpposingDash && !bothMelee) return false;

    const midFeet = vLerp(f0.pos, f1.pos, 0.5);
    const point3D = v3(midFeet.x, midFeet.y + 1.15, midFeet.z);
    const rawAxis = vSub(f1.pos, f0.pos);
    const horizAxis = vNorm(v3(rawAxis.x, 0, rawAxis.z), v3(0, 0, 1));

    this.clash.active = true;
    this.clash.point3D = point3D;
    this.clash.axisAtoB = horizAxis;
    this.clash.balance01 = 0.5;
    this.clash.remainingTicks = MELEE_CLASH_DURATION_TICKS;
    this.clash.maxTicks = MELEE_CLASH_DURATION_TICKS;
    this.clash.mashPowerA = 0;
    this.clash.mashPowerB = 0;
    this.clash.surgeCooldownA = 0;
    this.clash.surgeCooldownB = 0;
    this.clash.winnerSlot = -1;

    for (const f of [f0, f1]) {
      f.state = 'melee_clash';
      f.animClip = 'Melee_Clash_Flurry';
      f.vel = v3(0, 0, 0);
      f.pursuitTicks = 0;
      f.actionTicks = 0;
      f.attackActiveHitDone = false;
      f.meleeBufferTicks = 0;
      f.actionSeq = (f.actionSeq || 0) + 1;
    }

    const halfSep = 1.55 * 0.5;
    f0.pos = v3(
      clamp(midFeet.x - horizAxis.x * halfSep, -ARENA_HALF_SPAN, ARENA_HALF_SPAN),
      clamp(midFeet.y, -4.0, SKY_CEILING_Y),
      clamp(midFeet.z - horizAxis.z * halfSep, -ARENA_HALF_SPAN, ARENA_HALF_SPAN)
    );
    f1.pos = v3(
      clamp(midFeet.x + horizAxis.x * halfSep, -ARENA_HALF_SPAN, ARENA_HALF_SPAN),
      clamp(midFeet.y, -4.0, SKY_CEILING_Y),
      clamp(midFeet.z + horizAxis.z * halfSep, -ARENA_HALF_SPAN, ARENA_HALF_SPAN)
    );
    f0.facingDir = { ...horizAxis };
    f1.facingDir = vScale(horizAxis, -1);
    f0.yaw = Math.atan2(f0.facingDir.x, f0.facingDir.z);
    f1.yaw = Math.atan2(f1.facingDir.x, f1.facingDir.z);

    if (eventsOut) {
      eventsOut.push({
        type: 'melee_clash_started',
        pos: { ...point3D },
        hitstopMs: 55,
      });
    }
    return true;
  }

  step(fighters, inputsBySlot, destructionSys, tick, dt, eventsOut, matchOver = false) {
    if (!this.clash.active) return;

    const f0 = fighters?.[0];
    const f1 = fighters?.[1];
    if (matchOver || !f0 || !f1 || f0.hp <= 0 || f1.hp <= 0) {
      this.reset();
      return;
    }

    const in0 = inputsBySlot?.[0] || {};
    const in1 = inputsBySlot?.[1] || {};
    const def0 = getFighterDef(f0.fighterId);
    const def1 = getFighterDef(f1.fighterId);

    // Keep fighters locked 1.55m apart facing each other around point3D
    const axis = vNorm(this.clash.axisAtoB, v3(0, 0, 1));
    const halfSep = 1.55 * 0.5;
    const baseFeetY = this.clash.point3D.y - 1.15;
    f0.pos = v3(
      clamp(this.clash.point3D.x - axis.x * halfSep, -ARENA_HALF_SPAN, ARENA_HALF_SPAN),
      clamp(baseFeetY, -4.0, SKY_CEILING_Y),
      clamp(this.clash.point3D.z - axis.z * halfSep, -ARENA_HALF_SPAN, ARENA_HALF_SPAN)
    );
    f1.pos = v3(
      clamp(this.clash.point3D.x + axis.x * halfSep, -ARENA_HALF_SPAN, ARENA_HALF_SPAN),
      clamp(baseFeetY, -4.0, SKY_CEILING_Y),
      clamp(this.clash.point3D.z + axis.z * halfSep, -ARENA_HALF_SPAN, ARENA_HALF_SPAN)
    );
    f0.vel = v3(0, 0, 0);
    f1.vel = v3(0, 0, 0);
    f0.state = 'melee_clash';
    f1.state = 'melee_clash';
    f0.animClip = 'Melee_Clash_Flurry';
    f1.animClip = 'Melee_Clash_Flurry';
    f0.facingDir = { ...axis };
    f1.facingDir = vScale(axis, -1);
    f0.yaw = Math.atan2(f0.facingDir.x, f0.facingDir.z);
    f1.yaw = Math.atan2(f1.facingDir.x, f1.facingDir.z);

    // Decay surge cooldowns
    this.clash.surgeCooldownA = Math.max(0, this.clash.surgeCooldownA - 1);
    this.clash.surgeCooldownB = Math.max(0, this.clash.surgeCooldownB - 1);

    const awakenedMult0 = (f0.isAwakened ? 1.15 : 1.0) * (f0.sparkingMode ? 1.10 : 1.0);
    const awakenedMult1 = (f1.isAwakened ? 1.15 : 1.0) * (f1.sparkingMode ? 1.10 : 1.0);
    const pushBonus0 = def0.clashPushBonus || 1.0;
    const pushBonus1 = def1.clashPushBonus || 1.0;

    let pushA = 0.0;
    let pushB = 0.0;

    if (in0.attackPressed || in0.clashMash || in0.ascendPressed) {
      pushA += 0.028 * pushBonus0 * awakenedMult0;
      this.clash.mashPowerA += 1;
    }
    if (in1.attackPressed || in1.clashMash || in1.ascendPressed) {
      pushB += 0.028 * pushBonus1 * awakenedMult1;
      this.clash.mashPowerB += 1;
    }

    if (in0.clashSurge && this.clash.surgeCooldownA === 0 && f0.ki >= 0.35) {
      f0.ki = Math.max(0, f0.ki - 0.35);
      pushA += 0.09;
      this.clash.surgeCooldownA = 24;
    }
    if (in1.clashSurge && this.clash.surgeCooldownB === 0 && f1.ki >= 0.35) {
      f1.ki = Math.max(0, f1.ki - 0.35);
      pushB += 0.09;
      this.clash.surgeCooldownB = 24;
    }

    this.clash.balance01 = clamp(this.clash.balance01 + (pushA - pushB), 0.0, 1.0);
    this.clash.remainingTicks = Math.max(0, this.clash.remainingTicks - 1);

    const elapsed = this.clash.maxTicks - this.clash.remainingTicks;
    const resolved =
      this.clash.balance01 >= 0.95 ||
      this.clash.balance01 <= 0.05 ||
      this.clash.remainingTicks <= 0;

    if (!resolved && elapsed > 0 && elapsed % 12 === 0 && eventsOut) {
      eventsOut.push({
        type: 'melee_clash_exchange',
        pos: { ...this.clash.point3D },
        balance01: +this.clash.balance01.toFixed(4),
        leadSlot: this.clash.balance01 >= 0.5 ? 0 : 1,
      });
    }

    if (resolved) {
      const winnerSlot = this.clash.balance01 >= 0.5 ? 0 : 1;
      const loserSlot = winnerSlot === 0 ? 1 : 0;
      const winner = fighters[winnerSlot];
      const loser = fighters[loserSlot];
      const winDef = getFighterDef(winner.fighterId);
      const dmgMult =
        (winner.isAwakened
          ? winDef.awakenedDmgMult + (winner.perks?.ssjDamageBonus || 0)
          : winDef.baseDmgMult) * (winner.sparkingMode ? 1.15 : 1.0);
      const damage = Math.round(145 * dmgMult);

      this.clash.winnerSlot = winnerSlot;
      this.clash.active = false;

      loser.hp = Math.max(0, loser.hp - damage);
      loser.lastDamagedAtTick = tick;
      const awayDir = winnerSlot === 0 ? axis : vScale(axis, -1);
      const launchDir = vNorm(vAdd(awayDir, v3(0, 0.16, 0)), awayDir);
      loser.vel = vScale(launchDir, 36.0);
      loser.state = 'hitstun';
      loser.animClip = 'Hitstun_Launch';
      loser.hitstunClip = 'Hitstun_Launch';
      loser.hitstunTicks = 34;
      loser.hitstunElapsedTicks = 0;
      loser.bouncedThisHitstun = false;
      loser.isFlying = true;
      loser.isGrounded = false;
      loser.actionSeq = (loser.actionSeq || 0) + 1;

      winner.state = 'idle';
      winner.vel = v3(0, 0, 0);
      winner.pursuitWindowTicks = 36;
      winner.meleeBufferTicks = 0;
      loser.meleeBufferTicks = 0;
      winner.actionSeq = (winner.actionSeq || 0) + 1;

      if (destructionSys) {
        destructionSys.damageInRadius(this.clash.point3D, 10.0, 220, tick, eventsOut, winnerSlot);
      }

      if (eventsOut) {
        eventsOut.push({
          type: 'melee_clash_resolved',
          winnerSlot,
          loserSlot,
          damage,
          pos: { ...this.clash.point3D },
          hitstopMs: 68,
        });
      }
    }
  }
}
