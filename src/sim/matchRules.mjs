/**
 * Deterministic Match Rules, Countdown Timer, Ring-Out Physics, Live Combo Tracker,
 * Training Dummy Controls & S/A/B/C Battle Rank Grader (Pure Zero-DOM).
 */

import { isInsideTournamentRing } from './math3d.mjs';

export const DEFAULT_MATCH_RULES = {
  timeLimitSec: 180, // 0 = infinite (Free Roam / Training)
  roundsToWin: 1,
  ringOutEnabled: false,
  gravityMult: 1.0,
  trainingMode: false,
  trainingDummyBehavior: 'stand', // stand | guard | auto_vanish | counter | active_cpu
  autoRefillHp: false,
  autoRefillKi: false,
  volcanicNamekForced: false,
  volcanicThresholdShatters: 8,
  hazardsEnabled: true,
  dragonBallsEnabled: true,
  raidBossId: null,
  raidBossName: null,
};

export function createMatchMetrics() {
  return {
    comboHits: [0, 0],
    comboDamage: [0, 0],
    comboExpireTick: [0, 0],
    maxCombo: [0, 0],
    totalDamageDealt: [0, 0],
    hitsLanded: [0, 0],
    vanishesLanded: [0, 0],
    beamClashesWon: [0, 0],
    meleeClashesWon: [0, 0],
    perfectGuards: [0, 0],
    throwsLanded: [0, 0],
    guardCrushes: [0, 0],
    superParries: [0, 0],
    zBurstFlanks: [0, 0],
    directionalFinishers: [0, 0],
    dragonBallsCollected: [0, 0],
    shenronSurges: [0, 0],
    bossStaggerBreaks: [0, 0],
    ringOutWinner: -1,
    timeoutWinner: -1,
  };
}

export class MatchRulesController {
  constructor(rules = {}) {
    this.rules = { ...DEFAULT_MATCH_RULES, ...rules };
    this.timeRemainingTicks = this.rules.timeLimitSec > 0 ? Math.round(this.rules.timeLimitSec * 60) : -1;
    this.lastAnnouncedSec = -1;
    this.volcanicNamekActive = Boolean(this.rules.volcanicNamekForced);
    this.metrics = createMatchMetrics();
  }

  reset(rules = {}) {
    this.rules = { ...DEFAULT_MATCH_RULES, ...rules };
    this.timeRemainingTicks = this.rules.timeLimitSec > 0 ? Math.round(this.rules.timeLimitSec * 60) : -1;
    this.lastAnnouncedSec = -1;
    this.volcanicNamekActive = Boolean(this.rules.volcanicNamekForced);
    this.metrics = createMatchMetrics();
  }

  getTimeRemainingSec() {
    if (this.timeRemainingTicks < 0) return -1;
    return Math.ceil(this.timeRemainingTicks / 60);
  }

  observeEvents(sim, events) {
    const tick = sim.tick;
    for (const ev of events) {
      if (ev.type === 'melee_hit' || ev.type === 'ki_hit' || ev.type === 'beam_hit' || ev.type === 'throw_launched') {
        const attacker = ev.attackerSlot ?? ev.slot;
        const dmg = Math.max(0, Math.round(ev.damage || 0));
        if ((attacker === 0 || attacker === 1) && dmg > 0 && !ev.blocked) {
          this.metrics.comboHits[attacker] += 1;
          this.metrics.comboDamage[attacker] += dmg;
          this.metrics.comboExpireTick[attacker] = tick + 105; // 1.75s combo display linger
          this.metrics.hitsLanded[attacker] += 1;
          this.metrics.totalDamageDealt[attacker] += dmg;
          if (this.metrics.comboHits[attacker] > this.metrics.maxCombo[attacker]) {
            this.metrics.maxCombo[attacker] = this.metrics.comboHits[attacker];
          }
          if (ev.guardCrush) this.metrics.guardCrushes[attacker] += 1;
          if (ev.type === 'throw_launched') this.metrics.throwsLanded[attacker] += 1;
        }
      } else if (ev.type === 'z_vanish') {
        if (ev.slot === 0 || ev.slot === 1) this.metrics.vanishesLanded[ev.slot] += 1;
      } else if (ev.type === 'sonic_sway_evade' || ev.type === 'ki_reflected') {
        if (ev.slot === 0 || ev.slot === 1) this.metrics.perfectGuards[ev.slot] += 1;
      } else if (ev.type === 'beam_clash_resolved') {
        if (ev.winnerSlot === 0 || ev.winnerSlot === 1) this.metrics.beamClashesWon[ev.winnerSlot] += 1;
      } else if (ev.type === 'melee_clash_resolved') {
        if (ev.winnerSlot === 0 || ev.winnerSlot === 1) this.metrics.meleeClashesWon[ev.winnerSlot] += 1;
      } else if (ev.type === 'super_perception_parry') {
        if (ev.slot === 0 || ev.slot === 1) {
          this.metrics.perfectGuards[ev.slot] += 1;
          this.metrics.superParries[ev.slot] += 1;
        }
      } else if (ev.type === 'z_burst_flank') {
        if (ev.slot === 0 || ev.slot === 1) this.metrics.zBurstFlanks[ev.slot] += 1;
      } else if (ev.type === 'directional_finisher') {
        if (ev.attackerSlot === 0 || ev.attackerSlot === 1) this.metrics.directionalFinishers[ev.attackerSlot] += 1;
      } else if (ev.type === 'dragon_ball_pickup') {
        if (ev.slot === 0 || ev.slot === 1) this.metrics.dragonBallsCollected[ev.slot] += 1;
      } else if (ev.type === 'shenron_surge') {
        if (ev.slot === 0 || ev.slot === 1) this.metrics.shenronSurges[ev.slot] += 1;
      } else if (ev.type === 'boss_stagger_break') {
        if (ev.slot === 0 || ev.slot === 1) this.metrics.bossStaggerBreaks[ev.slot] += 1;
      }
    }

    // Expire inactive combos cleanly
    for (let s = 0; s < 2; s++) {
      const rival = sim.fighters[1 - s];
      const stillComboing = rival && (rival.hitstunTicks > 0 || rival.state === 'thrown' || rival.state === 'wall_slam');
      if (!stillComboing && this.metrics.comboHits[s] > 0 && tick > this.metrics.comboExpireTick[s]) {
        this.metrics.comboHits[s] = 0;
        this.metrics.comboDamage[s] = 0;
      }
    }
  }

  /**
   * Step match timer, Crumbling Namek volcanic trigger, Training auto-refill, and World Tournament Ring-Out rules.
   */
  stepRules(sim, events) {
    if (sim.matchOver) return;

    // 1. Dynamic Crumbling Volcanic Namek trigger (shatters, forced, or < 35% HP in live battle!)
    if (sim.zoneId === 'namek' && !this.volcanicNamekActive) {
      const shatters = sim.destruction?.shatteredCount || sim.telemetry?.rocksShattered || 0;
      const lowHpTrigger =
        !this.rules.trainingMode &&
        !sim.freeRoam &&
        sim.fighters.some((f) => f && f.maxHp > 0 && f.hp / f.maxHp < 0.35);
      if (this.rules.volcanicNamekForced || shatters >= this.rules.volcanicThresholdShatters || lowHpTrigger) {
        this.volcanicNamekActive = true;
        events.push({ type: 'volcanic_namek_triggered', tick: sim.tick });
      }
    }

    // 2. Training Dojo Auto-Refill (HP recovers when out of hitstun; Ki refills rapidly when idle)
    if (this.rules.trainingMode) {
      for (const f of sim.fighters) {
        if (this.rules.autoRefillHp && f.hitstunTicks === 0 && f.hp < f.maxHp && (sim.tick - f.lastDamagedAtTick) > 75) {
          f.hp = Math.min(f.maxHp, f.hp + 18);
        }
        if (this.rules.autoRefillKi && f.ki < f.maxKi) {
          f.ki = Math.min(f.maxKi, f.ki + 0.04);
          if (f.skillStocks < 4 && sim.tick % 45 === 0) f.skillStocks += 1;
        }
      }
    }

    // 3. World Martial Arts Tournament Ring-Out Rule (grounded contact outside 33m x 33m tiled ring = instant Ring-Out!)
    if (this.rules.ringOutEnabled && sim.zoneId === 'tournament' && !this.rules.trainingMode) {
      for (const f of sim.fighters) {
        if (f.isGrounded && !f.isFlying && !isInsideTournamentRing(f.pos.x, f.pos.z)) {
          const winnerSlot = 1 - f.slot;
          f.hp = 0;
          f.state = 'ko';
          f.animClip = 'KO_Sprawl';
          this.metrics.ringOutWinner = winnerSlot;
          events.push({
            type: 'ring_out',
            loserSlot: f.slot,
            winnerSlot,
            pos: { ...f.pos },
            hitstopMs: 65,
          });
          sim.matchOver = true;
          sim.winnerSlot = winnerSlot;
          events.push({
            type: 'match_over',
            winnerSlot,
            reason: 'ring_out',
            hitstopMs: 65,
          });
          return;
        }
      }
    }

    // 4. Match Countdown Timer (180s / 300s) -> Time-Up HP% Resolution
    if (this.timeRemainingTicks > 0 && !this.rules.trainingMode && !sim.freeRoam) {
      this.timeRemainingTicks -= 1;
      const sec = Math.ceil(this.timeRemainingTicks / 60);
      if (sec <= 10 && sec > 0 && sec !== this.lastAnnouncedSec) {
        this.lastAnnouncedSec = sec;
        events.push({ type: 'timer_countdown_tick', secondsLeft: sec });
      }
      if (this.timeRemainingTicks === 0) {
        const p0Pct = sim.teamBattle ? sim.teamBattle.getTeamHpRatio(0, sim.fighters[0]) : sim.fighters[0].hp / Math.max(1, sim.fighters[0].maxHp);
        const p1Pct = sim.teamBattle ? sim.teamBattle.getTeamHpRatio(1, sim.fighters[1]) : sim.fighters[1].hp / Math.max(1, sim.fighters[1].maxHp);
        const winnerSlot = p0Pct >= p1Pct ? 0 : 1;
        this.metrics.timeoutWinner = winnerSlot;
        sim.matchOver = true;
        sim.winnerSlot = winnerSlot;
        events.push({
          type: 'time_up',
          winnerSlot,
          p0Pct: +p0Pct.toFixed(3),
          p1Pct: +p1Pct.toFixed(3),
        });
        events.push({
          type: 'match_over',
          winnerSlot,
          reason: 'time_up',
          hitstopMs: 45,
        });
      }
    }
  }

  /**
   * Computes AAA Post-Match Rank Grade (`S`, `A`, `B`, `C`) and breakdown score.
   */
  computeBattleGrade(sim, localSlot = 0) {
    const won = sim.winnerSlot === localSlot;
    const me = sim.fighters[localSlot];
    const hpPct = me ? Math.max(0, me.hp / Math.max(1, me.maxHp)) : 0;
    const m = this.metrics;
    const elapsedSec = Math.max(1, sim.tick / 60);
    const speedBonus = won ? Math.max(0, 1400 - elapsedSec * 10) : 0;
    const score = Math.round(
      (won ? 4000 : 1200) +
      hpPct * 2600 +
      m.maxCombo[localSlot] * 145 +
      m.vanishesLanded[localSlot] * 260 +
      m.beamClashesWon[localSlot] * 600 +
      m.meleeClashesWon[localSlot] * 450 +
      m.perfectGuards[localSlot] * 220 +
      m.guardCrushes[localSlot] * 300 +
      (m.superParries?.[localSlot] || 0) * 180 +
      (m.shenronSurges?.[localSlot] || 0) * 500 +
      (m.bossStaggerBreaks?.[localSlot] || 0) * 450 +
      speedBonus
    );
    const grade = !won ? (score >= 2400 ? 'B' : 'C') : score >= 7600 ? 'S' : score >= 5800 ? 'A' : score >= 4400 ? 'B' : 'C';
    const bountyMultiplier = sim.dragonBalls?.getBountyMultiplier?.(localSlot) || ((m.shenronSurges?.[localSlot] || 0) > 0 ? 1.35 : 1.0);
    return {
      grade,
      score,
      won,
      elapsedSec: +elapsedSec.toFixed(1),
      hpPct: +hpPct.toFixed(3),
      maxCombo: m.maxCombo[localSlot],
      totalDamage: m.totalDamageDealt[localSlot],
      hitsLanded: m.hitsLanded[localSlot],
      vanishesLanded: m.vanishesLanded[localSlot],
      clashesWon: m.beamClashesWon[localSlot] + m.meleeClashesWon[localSlot],
      perfectGuards: m.perfectGuards[localSlot],
      superParries: m.superParries?.[localSlot] || 0,
      shenronSurges: m.shenronSurges?.[localSlot] || 0,
      bossStaggerBreaks: m.bossStaggerBreaks?.[localSlot] || 0,
      bountyMultiplier,
      ringOut: m.ringOutWinner === localSlot,
    };
  }
}
