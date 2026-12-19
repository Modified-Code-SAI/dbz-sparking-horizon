/**
 * Deterministic Super Beam & Mid-Air / Grounded Beam Clash Tug-of-War System.
 * Handles Kamehameha vs Galick Gun / Special Beam Cannon / Death Wave intersections
 * anywhere in 3D space (from canyon floor up to 145m sky altitude!).
 */

import {
  v3,
  vAdd,
  vSub,
  vScale,
  vDot,
  vNorm,
  vDist,
  vLerp,
  clamp,
  segmentToSegmentDistance,
  pointToSegmentDistance,
} from './math3d.mjs';
import { getFighterDef } from './fightersData.mjs';

export const BEAM_CLASH_DURATION_TICKS = 192; // 3.2 seconds @ 60 Hz
export const BEAM_MAX_RANGE = 135.0;
export const BEAM_EXTEND_SPEED_MPS = 145.0;

export class BeamClashSystem {
  constructor() {
    this.beams = []; // Active Super Beams (at most 1 per fighter slot)
    this.clash = {
      active: false,
      point3D: v3(0, 10, 0),
      originA: v3(0, 10, 0),
      originB: v3(0, 10, 10),
      axisAtoB: v3(0, 0, 1),
      balance01: 0.5, // 0 = slot 1 wins, 1 = slot 0 wins
      remainingTicks: 0,
      maxTicks: BEAM_CLASH_DURATION_TICKS,
      mashPowerA: 0,
      mashPowerB: 0,
      surgeCooldownA: 0,
      surgeCooldownB: 0,
      beamHexA: '#38bdf8',
      beamHexB: '#c084fc',
      winnerSlot: -1,
    };
  }

  reset() {
    this.beams = [];
    this.clash.active = false;
    this.clash.balance01 = 0.5;
    this.clash.remainingTicks = 0;
    this.clash.mashPowerA = 0;
    this.clash.mashPowerB = 0;
    this.clash.surgeCooldownA = 0;
    this.clash.surgeCooldownB = 0;
    this.clash.winnerSlot = -1;
  }

  spawnBeam(fighter, targetPos, beamHex, beamName) {
    // Replace any existing beam owned by this slot
    this.beams = this.beams.filter((b) => b.ownerSlot !== fighter.slot);
    const def = getFighterDef(fighter.fighterId);
    const origin = v3(fighter.pos.x, fighter.pos.y + 1.18, fighter.pos.z);
    const targetChest = v3(targetPos.x, targetPos.y + 1.12, targetPos.z);
    const dir = vNorm(vSub(targetChest, origin), fighter.facingDir);
    const power = 1.0 * (fighter.isAwakened ? 1.25 : 1.0) * (fighter.sparkingMode ? 1.15 : 1.0);
    const radius = fighter.isAwakened ? 1.75 + (def.awakenedBeamRadiusBonus || 0) : 1.45;
    const beam = {
      ownerSlot: fighter.slot,
      fighterId: def.id,
      origin,
      dir,
      length: 4.0,
      maxRange: BEAM_MAX_RANGE,
      radius,
      power,
      piercesGuard: Boolean(def.beamPiercesGuard),
      beamHex,
      beamName,
      tickAge: 0,
      maxTicks: 54, // 0.9s active sweep if uncontested
      hasHitTarget: false,
    };
    this.beams.push(beam);
    return beam;
  }

  step(fighters, inputsBySlot, destructionSys, tick, dt, eventsOut) {
    // 1. If already inside an interactive Mid-Air / Grounded Beam Clash
    if (this.clash.active) {
      const f0 = fighters[0];
      const f1 = fighters[1];
      const in0 = inputsBySlot[0] || {};
      const in1 = inputsBySlot[1] || {};

      // Keep origins locked to fighters' palms
      this.clash.originA = v3(f0.pos.x, f0.pos.y + 1.18, f0.pos.z);
      this.clash.originB = v3(f1.pos.x, f1.pos.y + 1.18, f1.pos.z);
      this.clash.axisAtoB = vNorm(vSub(this.clash.originB, this.clash.originA), { x: 0, y: 0, z: 1 });

      // Decay surge cooldowns
      this.clash.surgeCooldownA = Math.max(0, this.clash.surgeCooldownA - 1);
      this.clash.surgeCooldownB = Math.max(0, this.clash.surgeCooldownB - 1);

      const powerMult0 = (f0.isAwakened ? 1.18 : 1.0) * (f0.sparkingMode ? 1.12 : 1.0);
      const powerMult1 = (f1.isAwakened ? 1.18 : 1.0) * (f1.sparkingMode ? 1.12 : 1.0);

      let pushA = 0.0;
      let pushB = 0.0;

      if (in0.clashMash || in0.attackPressed || in0.ascendPressed) {
        pushA += 0.024 * powerMult0;
        this.clash.mashPowerA += 1;
      }
      if (in1.clashMash || in1.attackPressed || in1.ascendPressed) {
        pushB += 0.024 * powerMult1;
        this.clash.mashPowerB += 1;
      }

      // Timed Ki Boost Surge (consumes 0.35 Ki bar for a big clash shove!)
      if (in0.clashSurge && this.clash.surgeCooldownA === 0 && f0.ki >= 0.35) {
        f0.ki -= 0.35;
        pushA += 0.085 * powerMult0;
        this.clash.surgeCooldownA = 26;
        eventsOut.push({ type: 'beam_clash_surge', slot: 0, pos: { ...this.clash.point3D } });
      }
      if (in1.clashSurge && this.clash.surgeCooldownB === 0 && f1.ki >= 0.35) {
        f1.ki -= 0.35;
        pushB += 0.085 * powerMult1;
        this.clash.surgeCooldownB = 26;
        eventsOut.push({ type: 'beam_clash_surge', slot: 1, pos: { ...this.clash.point3D } });
      }

      // Gentle equilibrium tension + mash delta
      const delta = (pushA - pushB) + (powerMult0 - powerMult1) * 0.0012;
      this.clash.balance01 = clamp(this.clash.balance01 + delta, 0.0, 1.0);
      this.clash.point3D = vLerp(this.clash.originA, this.clash.originB, this.clash.balance01);
      this.clash.remainingTicks = Math.max(0, this.clash.remainingTicks - 1);

      // Update active beam lengths to meet exactly at clash point3D
      for (const b of this.beams) {
        if (b.ownerSlot === 0) {
          b.origin = { ...this.clash.originA };
          b.dir = vNorm(vSub(this.clash.point3D, b.origin), this.clash.axisAtoB);
          b.length = Math.max(1.5, vDist(b.origin, this.clash.point3D));
        } else {
          b.origin = { ...this.clash.originB };
          b.dir = vNorm(vSub(this.clash.point3D, b.origin), vScale(this.clash.axisAtoB, -1));
          b.length = Math.max(1.5, vDist(b.origin, this.clash.point3D));
        }
      }

      // Check clash resolution!
      const resolved =
        this.clash.balance01 >= 0.96 ||
        this.clash.balance01 <= 0.04 ||
        this.clash.remainingTicks <= 0;

      if (resolved) {
        const winnerSlot = this.clash.balance01 >= 0.5 ? 0 : 1;
        const loserSlot = winnerSlot === 0 ? 1 : 0;
        const winner = fighters[winnerSlot];
        const loser = fighters[loserSlot];
        this.clash.winnerSlot = winnerSlot;
        this.clash.active = false;
        this.beams = [];

        // Colossal clash explosion payoff!
        const dmg = Math.round(285 * (winner.isAwakened ? 1.2 : 1.0));
        loser.hp = Math.max(0, loser.hp - dmg);
        const launchDir = vNorm(vSub(loser.pos, winner.pos), { x: 0, y: 0.25, z: 1 });
        loser.vel = vAdd(vScale(launchDir, 38.0), v3(0, 7.5, 0));
        loser.hitstunTicks = 42;
        loser.bouncedThisHitstun = false;
        loser.state = 'hitstun';
        loser.animClip = 'Hitstun';

        winner.state = 'idle';
        winner.beamCastTicks = 0;
        winner.beamCooldownTicks = 30;
        winner.meleeBufferTicks = 0;
        loser.beamCastTicks = 0;
        loser.meleeBufferTicks = 0;

        const explodePos = v3(loser.pos.x, loser.pos.y + 1.2, loser.pos.z);
        if (destructionSys) {
          destructionSys.damageInRadius(explodePos, 15.0, 260, tick, eventsOut, winnerSlot);
        }

        eventsOut.push({
          type: 'beam_clash_resolved',
          winnerSlot,
          loserSlot,
          damage: dmg,
          pos: explodePos,
          hitstopMs: 75,
        });
      }
      return;
    }

    // 2. Advance free-flying Super Beams & detect Mid-Air Beam Clash intersection
    for (const b of this.beams) {
      b.tickAge++;
      b.length = Math.min(b.maxRange, b.length + BEAM_EXTEND_SPEED_MPS * dt);
      const owner = fighters[b.ownerSlot];
      if (owner) {
        b.origin = v3(owner.pos.x, owner.pos.y + 1.18, owner.pos.z);
      }
    }

    // Check if BOTH fighters have active opposing Super Beams -> TRIGGER BEAM CLASH!
    if (this.beams.length >= 2) {
      const b0 = this.beams.find((b) => b.ownerSlot === 0);
      const b1 = this.beams.find((b) => b.ownerSlot === 1);
      if (b0 && b1) {
        const end0 = vAdd(b0.origin, vScale(b0.dir, b0.length));
        const end1 = vAdd(b1.origin, vScale(b1.dir, b1.length));
        const opposingDot = vDot(b0.dir, b1.dir);
        const seg = segmentToSegmentDistance(b0.origin, end0, b1.origin, end1);

        if (opposingDot < -0.25 && seg.distance <= 5.5) {
          this.clash.active = true;
          this.clash.originA = { ...b0.origin };
          this.clash.originB = { ...b1.origin };
          this.clash.axisAtoB = vNorm(vSub(b1.origin, b0.origin), { x: 0, y: 0, z: 1 });
          this.clash.balance01 = 0.5;
          this.clash.point3D = vLerp(b0.origin, b1.origin, 0.5);
          this.clash.remainingTicks = BEAM_CLASH_DURATION_TICKS;
          this.clash.mashPowerA = 0;
          this.clash.mashPowerB = 0;
          this.clash.surgeCooldownA = 0;
          this.clash.surgeCooldownB = 0;
          this.clash.beamHexA = b0.beamHex;
          this.clash.beamHexB = b1.beamHex;
          this.clash.winnerSlot = -1;

          // Lock both fighters in braced Beam_Fire clash stance (zero re-cupping loop!)
          for (const f of fighters) {
            f.state = 'beam_clash';
            f.animClip = 'Beam_Fire';
            f.vel = v3(0, 0, 0);
            f.meleeBufferTicks = 0;
          }

          eventsOut.push({
            type: 'beam_clash_started',
            pos: { ...this.clash.point3D },
            altitudeY: +this.clash.point3D.y.toFixed(1),
            hitstopMs: 65,
          });
          return;
        }
      }
    }

    // 3. Single uncontested beam hits destructible rocks & opponent
    const surviving = [];
    for (const b of this.beams) {
      if (destructionSys) {
        destructionSys.damageAlongRay(b.origin, b.dir, b.length, b.radius, tick, eventsOut, b.ownerSlot);
      }

      const victim = fighters[b.ownerSlot === 0 ? 1 : 0];
      if (victim && !b.hasHitTarget && victim.invulnTicks <= 0) {
        const end = vAdd(b.origin, vScale(b.dir, b.length));
        const chest = v3(victim.pos.x, victim.pos.y + 1.1, victim.pos.z);
        const hit = pointToSegmentDistance(chest, b.origin, end);
        if (hit.distance <= b.radius + 0.95) {
          // Check Z-Vanish evasion against Super Beam!
          const victimIn = inputsBySlot[victim.slot] || {};
          if (victimIn.vanishPressed && (victim.ki >= 0.75 || victim.skillStocks >= 1)) {
            if (victim.ki >= 0.75) victim.ki -= 0.75;
            else victim.skillStocks -= 1;
            const attacker = fighters[b.ownerSlot];
            const behind = vAdd(attacker.pos, vScale(attacker.facingDir, -2.4));
            victim.pos = v3(behind.x, Math.max(attacker.pos.y, 1.0), behind.z);
            victim.invulnTicks = 16;
            victim.animClip = 'ZVanish_Strike';
            eventsOut.push({
              type: 'z_vanish',
              slot: victim.slot,
              targetSlot: attacker.slot,
              pos: { ...victim.pos },
              hitstopMs: 52,
            });
          } else {
            b.hasHitTarget = true;
            const guardPierced = victim.state === 'guard' && Boolean(b.piercesGuard);
            const guarded = victim.state === 'guard' && !b.piercesGuard;
            const rawDmg = Math.round(195 * b.power);
            const dmg = guarded ? Math.round(rawDmg * 0.32) : rawDmg;
            victim.hp = Math.max(0, victim.hp - dmg);
            if (!guarded) {
              victim.vel = vAdd(vScale(b.dir, 34.0), v3(0, 5.5, 0));
              victim.hitstunTicks = 32;
              victim.bouncedThisHitstun = false;
              victim.state = 'hitstun';
              victim.animClip = 'Hitstun';
            }
            eventsOut.push({
              type: 'beam_hit',
              attackerSlot: b.ownerSlot,
              victimSlot: victim.slot,
              damage: dmg,
              guarded,
              guardPierced,
              pos: chest,
              beamHex: b.beamHex,
              hitstopMs: guarded ? 32 : 62,
            });
          }
        }
      }

      if (b.tickAge < b.maxTicks) {
        surviving.push(b);
      }
    }
    this.beams = surviving;
  }
}
