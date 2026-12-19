/**
 * Deterministic Dynamic Difficulty Adjustment (DDA) Director for Dragon Ball Z: Sparking Horizon.
 *
 * Pure zero-DOM module (safe in `node --test`) that continuously tunes CPU bot skill (`0.05..0.95`)
 * based on both live in-match performance (HP advantage, hits landed, combos, Z-Vanishes, Beam Clashes,
 * and damage drought) and persistent cross-match outcomes.
 */

import { clamp } from './math3d.mjs';

export const DEFAULT_PLAYER_SKILL = 0.28;
export const MIN_SKILL = 0.05;
export const MAX_SKILL = 0.95;

export function getSkillTierLabel(skill01) {
  const s = clamp(Number.isFinite(skill01) ? skill01 : DEFAULT_PLAYER_SKILL, 0, 1);
  if (s < 0.22) return 'ROOKIE';
  if (s < 0.40) return 'Z-FIGHTER';
  if (s < 0.60) return 'WARRIOR';
  if (s < 0.78) return 'SUPER WARRIOR';
  return 'SPARKING MASTER';
}

export class DynamicDifficultyDirector {
  constructor({
    baseSkill01 = DEFAULT_PLAYER_SKILL,
    winStreak = 0,
    lossStreak = 0,
  } = {}) {
    this.baseSkill01 = clamp(
      Number.isFinite(baseSkill01) ? baseSkill01 : DEFAULT_PLAYER_SKILL,
      0.08,
      0.92
    );
    this.winStreak = Math.max(0, Math.floor(winStreak || 0));
    this.lossStreak = Math.max(0, Math.floor(lossStreak || 0));
    this.resetMatch();
  }

  resetMatch() {
    this.liveOffset = 0.0;
    this.performanceImpulse = 0.0;
    this.lastEvalTick = 0;
    this.playerHitDroughtTicks = 0;
    this.playerTempo01 = 0.5;
    this._tempoActionEma = 0.5;
    this._tempoIdleSec = 0.0;
    this._tempoObservedSec = 0.0;
    this.matchStats = {
      playerHitsLanded: 0,
      playerHeavyOrBeamHits: 0,
      playerVanishes: 0,
      playerClashesWon: 0,
      cpuHitsLanded: 0,
      playerDamageDealt: 0,
      playerDamageTaken: 0,
    };
  }

  /**
   * Deterministically tracks live player pacing/APM (`0.0 = relaxed/casual` .. `1.0 = high-intensity`)
   * so the AI mirrors player energy with wider neutral breathers when eased off and sharper pressure when intense.
   */
  observePlayerTempo(input = null, dtSec = 1 / 60) {
    const dt = Number.isFinite(dtSec) && dtSec > 0 ? clamp(dtSec, 0.001, 0.25) : 1 / 60;
    const inp = input || {};
    const edgeEnergy =
      (inp.attackPressed ? 1.0 : 0) +
      (inp.heavyRelease ? 1.1 : 0) +
      (inp.kiBlastTap ? 0.75 : 0) +
      (inp.specialPressed ? 1.35 : 0) +
      (inp.beamPressed ? 1.45 : 0) +
      (inp.vanishPressed ? 1.25 : 0) +
      (inp.grabPressed ? 1.05 : 0) +
      (inp.zBurstPressed ? 1.35 : 0) +
      (inp.dashTap ? 0.95 : 0) +
      (inp.revengePressed ? 1.25 : 0) +
      (inp.transformPressed ? 1.15 : 0);

    const moving = Math.hypot(inp.moveX || 0, inp.moveZ || 0) > 0.15 || Boolean(inp.ascend) || Boolean(inp.dive);
    const highHold = Boolean(inp.dash || inp.heavyHold || inp.kiBlastHold || inp.perceptionHold);
    const mildHold = Boolean(inp.guardHold || inp.chargeHold);
    const sustained = (moving ? 0.18 : 0.0) + (highHold ? 0.26 : mildHold ? 0.10 : 0.0);

    if (edgeEnergy === 0 && sustained < 0.05) {
      this._tempoIdleSec += dt;
    } else {
      this._tempoIdleSec = Math.max(0, this._tempoIdleSec - dt * 2.5);
    }

    const alpha = 1.0 - Math.exp(-dt / 2.6);
    const edgeImpulse = Math.min(0.42, edgeEnergy * 0.075);
    const idlePull = this._tempoIdleSec > 1.5 ? -Math.min(0.08, (this._tempoIdleSec - 1.5) * 0.02) * alpha : 0.0;
    this._tempoActionEma = clamp(
      this._tempoActionEma + (sustained - this._tempoActionEma) * alpha + edgeImpulse + idlePull,
      0.0,
      1.35
    );
    this._tempoObservedSec += dt;
    this.playerTempo01 = +clamp(this._tempoActionEma, 0.0, 1.0).toFixed(3);
    return this.playerTempo01;
  }

  getPlayerTempo01() {
    return this.playerTempo01;
  }

  getTempoLabel() {
    if (this.playerTempo01 < 0.30) return 'RELAXED';
    if (this.playerTempo01 < 0.68) return 'BALANCED';
    return 'INTENSE';
  }

  getBotConfig() {
    const skill01 = this.getEffectiveSkill01();
    return {
      skill01,
      effectiveSkill01: skill01,
      playerTempo01: this.playerTempo01,
    };
  }

  getEffectiveSkill01() {
    return +clamp(this.baseSkill01 + this.liveOffset, MIN_SKILL, MAX_SKILL).toFixed(3);
  }

  getTierLabel() {
    return getSkillTierLabel(this.getEffectiveSkill01());
  }

  /**
   * Processes deterministic combat events emitted by `DBZBattleSimulation.step()` each tick.
   */
  observeEvents(sim, events = [], playerSlot = 0) {
    if (!sim) return;
    let playerLandedHit = false;

    for (const ev of events) {
      if (!ev || !ev.type) continue;
      if (ev.type === 'melee_hit' || ev.type === 'ki_hit' || ev.type === 'beam_hit') {
        const dmg = Number(ev.damage || 0);
        if (ev.attackerSlot === playerSlot) {
          playerLandedHit = true;
          this.matchStats.playerHitsLanded++;
          this.matchStats.playerDamageDealt += dmg;
          if (ev.type === 'beam_hit') {
            this.matchStats.playerHeavyOrBeamHits++;
            this.performanceImpulse += 0.022;
          } else if (ev.isHeavy) {
            this.matchStats.playerHeavyOrBeamHits++;
            this.performanceImpulse += 0.014;
          } else {
            this.performanceImpulse += ev.guarded ? 0.003 : 0.008;
          }
        } else if (ev.victimSlot === playerSlot) {
          this.matchStats.cpuHitsLanded++;
          this.matchStats.playerDamageTaken += dmg;
          if (ev.type === 'beam_hit') {
            this.performanceImpulse -= 0.022;
          } else if (!ev.guarded) {
            this.performanceImpulse -= ev.isHeavy ? 0.016 : 0.011;
          }
        }
      } else if (ev.type === 'z_vanish') {
        if (ev.slot === playerSlot) {
          this.matchStats.playerVanishes++;
          this.performanceImpulse += 0.024;
        }
      } else if (ev.type === 'beam_clash_resolved') {
        if (ev.winnerSlot === playerSlot) {
          playerLandedHit = true;
          this.matchStats.playerClashesWon++;
          this.performanceImpulse += 0.030;
        } else if (ev.loserSlot === playerSlot) {
          this.performanceImpulse -= 0.024;
        }
      }
    }

    if (playerLandedHit) {
      this.playerHitDroughtTicks = 0;
    } else {
      this.playerHitDroughtTicks++;
    }
    this.performanceImpulse = clamp(this.performanceImpulse, -0.28, 0.28);
  }

  /**
   * Smoothly adjusts live in-match difficulty offset (call every 60 ticks / 1.0 second).
   */
  updateLive(sim, playerSlot = 0) {
    if (!sim || sim.matchOver) return this.getEffectiveSkill01();
    const player = sim.fighters[playerSlot];
    const cpu = sim.fighters[1 - playerSlot];
    if (!player || !cpu) return this.getEffectiveSkill01();

    const pHp = player.hp / Math.max(1, player.maxHp);
    const cHp = cpu.hp / Math.max(1, cpu.maxHp);
    const hpDelta = pHp - cHp; // +1 = player dominating, -1 = player losing badly

    // Gentle drought relief when the player hasn't landed a hit in > 5 seconds
    const droughtRelief =
      this.playerHitDroughtTicks > 300
        ? -Math.min(0.10, ((this.playerHitDroughtTicks - 300) / 360) * 0.10)
        : 0.0;

    // Live casual-vs-intense tempo mirroring when `observePlayerTempo()` is active
    const tempoOffset =
      this._tempoObservedSec >= 1.0
        ? clamp((this.playerTempo01 - 0.50) * 0.22, -0.10, 0.10)
        : 0.0;

    // Target offset blends live HP advantage, rolling combat proficiency, drought relief & live player tempo
    const targetOffset = clamp(
      hpDelta * 0.28 + this.performanceImpulse * 0.72 + droughtRelief + tempoOffset,
      -0.26,
      0.26
    );

    // Bounded slew rate (+/-0.035 per evaluation) prevents jarring difficulty snaps
    const maxStep = 0.035;
    const diff = targetOffset - this.liveOffset;
    this.liveOffset = clamp(
      this.liveOffset + clamp(diff, -maxStep, maxStep),
      -0.26,
      0.26
    );

    // Decay rolling impulse gently so recent play matters most
    this.performanceImpulse *= 0.84;
    this.lastEvalTick = sim.tick;
    return this.getEffectiveSkill01();
  }

  /**
   * Updates persistent cross-match base skill after a completed match.
   */
  recordMatchResult({ won, playerHpPct = 0, cpuHpPct = 0 } = {}) {
    const prevSkill01 = this.baseSkill01;
    let delta = 0;

    if (won) {
      this.winStreak++;
      this.lossStreak = 0;
      const streakBoost = Math.min(0.03, Math.max(0, this.winStreak - 1) * 0.015);
      if (playerHpPct >= 0.55) {
        delta = 0.095 + (playerHpPct - 0.55) * 0.08 + streakBoost;
      } else if (playerHpPct >= 0.30) {
        delta = 0.055 + streakBoost * 0.5;
      } else {
        // Nail-biter close victory — stay right around this sweet spot!
        delta = 0.025;
      }
    } else {
      this.lossStreak++;
      this.winStreak = 0;
      const lossRelief = Math.min(0.04, Math.max(0, this.lossStreak - 1) * 0.02);
      if (cpuHpPct >= 0.55) {
        delta = -(0.095 + (cpuHpPct - 0.55) * 0.08 + lossRelief);
      } else if (cpuHpPct >= 0.30) {
        delta = -(0.055 + lossRelief * 0.5);
      } else {
        // Close defeat — slight relief so next match feels winnable
        delta = -(0.028 + lossRelief * 0.4);
      }
    }

    this.baseSkill01 = +clamp(this.baseSkill01 + delta, 0.08, 0.92).toFixed(3);
    const nextSkill01 = this.baseSkill01;
    const actualDelta = +(nextSkill01 - prevSkill01).toFixed(3);
    return {
      prevSkill01,
      nextSkill01,
      delta: actualDelta,
      tierLabel: getSkillTierLabel(nextSkill01),
      winStreak: this.winStreak,
      lossStreak: this.lossStreak,
    };
  }
}
