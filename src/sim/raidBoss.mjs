/**
 * 3-Phase Raid Boss State Machine (`emperor_frieza_raid`, `ascended_gohan_raid`, `saiyan_prince_raid`).
 * - Phase transitions at 66% & 33% HP with armor shockwave and arena hazard escalation
 * - Gold (parryable/vanishable) vs Red (unblockable) attack telegraphs
 * - `staggerHp` armor gauge opening a 4.5s (270-tick) 1.5x Stagger-Break punish window
 * Pure deterministic 60 Hz module (Zero DOM / Zero Three.js).
 */

import { v3, vAdd, vSub, vScale, vNorm, vDist, clamp } from './math3d.mjs';
import { getFighterDef } from './fightersData.mjs';

export const STAGGER_BREAK_DURATION_TICKS = Math.round(4.5 * 60); // 270 ticks (4.5s)
export const STAGGER_BREAK_DMG_MULT = 1.5;
export const BOSS_ARMOR_DMG_REDUCTION = 0.85;
export const PHASE_THRESHOLDS = Object.freeze([0.66, 0.33]);

export const RAID_BOSS_DEFS = Object.freeze({
  emperor_frieza_raid: {
    bossId: 'emperor_frieza_raid',
    fighterId: 'frieza',
    name: 'EMPEROR FRIEZA',
    title: 'TYRANT OF CRUMBLING NAMEK',
    hpMult: 2.15,
    maxStaggerHp: 320,
    phaseCadenceTicks: [210, 165, 130],
    goldMoves: ['EMPEROR TAIL BARRAGE', 'NOVA VANISH FLURRY'],
    redMoves: ['DEATH SUPERNOVA', 'PLANET CRUSHER WAVE'],
  },
  ascended_gohan_raid: {
    bossId: 'ascended_gohan_raid',
    fighterId: 'gohan',
    name: 'ASCENDED SSJ2 GOHAN',
    title: 'UNLEASHED TIME CHAMBER PRODIGY',
    hpMult: 2.10,
    maxStaggerHp: 340,
    phaseCadenceTicks: [200, 155, 120],
    goldMoves: ['LIGHTNING DRAGON RUSH', 'SOARING UPPER FLURRY'],
    redMoves: ['FATHER-SON OVERDRIVE', 'GRAVITY METEOR CRASH'],
  },
  saiyan_prince_raid: {
    bossId: 'saiyan_prince_raid',
    fighterId: 'vegeta',
    name: 'SAIYAN PRINCE VEGETA',
    title: 'PRIDE OVERLOAD RAID',
    hpMult: 2.10,
    maxStaggerHp: 330,
    phaseCadenceTicks: [205, 160, 125],
    goldMoves: ['ROYAL PRIDE BARRAGE', 'GALICK BLITZ ASSAULT'],
    redMoves: ['FINAL FLASH ANNIHILATION', 'BIG BANG CATACLYSM'],
  },
});

export function getRaidBossDef(bossId) {
  return RAID_BOSS_DEFS[bossId] || null;
}

export class RaidBossSystem {
  constructor() {
    this.reset();
  }

  reset() {
    this.active = false;
    this.bossId = null;
    this.name = '';
    this.title = '';
    this.slot = 1;
    this.phase = 1;
    this.maxPhases = 3;
    this.staggerHp = 0;
    this.maxStaggerHp = 0;
    this.staggeredTicks = 0;
    this.armorActive = false;
    this.telegraphKind = 'none'; // 'none' | 'gold' | 'red'
    this.telegraphProgress = 0;
    this.telegraphTicks = 0;
    this.telegraphDurationTicks = 0;
    this.telegraphMoveName = '';
    this.pendingReleaseKind = 'none';
    this.nextTelegraphTick = 150;
    this.telegraphSeq = 0;
    this.staggerBreaksCount = 0;
  }

  activate(sim, bossId, { slot = 1, nameOverride = null } = {}) {
    const def = getRaidBossDef(bossId);
    if (!def || !sim?.fighters?.[slot]) {
      this.reset();
      return false;
    }

    const boss = sim.fighters[slot];
    const fighterDef = getFighterDef(boss.fighterId);

    this.reset();
    this.active = true;
    this.bossId = def.bossId;
    this.slot = slot;
    this.name = nameOverride || (boss.fighterId === def.fighterId ? def.name : `ASCENDED ${fighterDef.name}`);
    this.title = def.title;
    this.phase = 1;
    this.maxPhases = 3;
    this.maxStaggerHp = def.maxStaggerHp;
    this.staggerHp = def.maxStaggerHp;
    this.armorActive = true;
    this.nextTelegraphTick = 120;

    // Scale Raid Boss HP cleanly for a 3-phase endurance clash
    const scaledMaxHp = Math.round(fighterDef.maxHp * def.hpMult);
    boss.maxHp = scaledMaxHp;
    boss.hp = scaledMaxHp;
    boss.ki = Math.max(boss.ki, 3.0);

    // Keep TeamBattle entry synchronized if active
    const teamEntry = sim.teamBattle?.getActiveEntry?.(slot);
    if (teamEntry) {
      teamEntry.maxHp = scaledMaxHp;
      teamEntry.hp = scaledMaxHp;
    }
    return true;
  }

  isBossSlot(slot) {
    return this.active && this.slot === slot;
  }

  getIncomingDamageMultiplier(victimSlot) {
    if (!this.isBossSlot(victimSlot)) return 1.0;
    if (this.staggeredTicks > 0) return STAGGER_BREAK_DMG_MULT;
    return this.armorActive ? BOSS_ARMOR_DMG_REDUCTION : 1.0;
  }

  hasSuperArmor(victimSlot) {
    return this.isBossSlot(victimSlot) && this.armorActive && this.staggeredTicks <= 0;
  }

  isRedUnblockableActive(attackerSlot) {
    return this.isBossSlot(attackerSlot) && this.pendingReleaseKind === 'red';
  }

  applyStaggerDamage(sim, amount, eventsOut = []) {
    if (!this.active || this.staggeredTicks > 0 || amount <= 0) return false;
    const boss = sim.fighters[this.slot];
    if (!boss || boss.hp <= 0) return false;

    this.staggerHp = Math.max(0, this.staggerHp - amount);
    if (this.staggerHp <= 0) {
      this.staggeredTicks = STAGGER_BREAK_DURATION_TICKS;
      this.armorActive = false;
      this.telegraphKind = 'none';
      this.telegraphProgress = 0;
      this.telegraphTicks = 0;
      this.pendingReleaseKind = 'none';
      this.staggerBreaksCount++;

      boss.hitstunTicks = Math.max(boss.hitstunTicks, 72);
      boss.hitstunElapsedTicks = 0;
      boss.state = 'hitstun';
      boss.hitstunClip = 'Hitstun_Gut';
      boss.animClip = 'Hitstun_Gut';
      boss.vel = v3(0, 0, 0);
      boss.actionSeq = (boss.actionSeq || 0) + 1;

      eventsOut.push({
        type: 'boss_stagger_break',
        bossId: this.bossId,
        name: this.name,
        slot: 1 - this.slot,
        bossSlot: this.slot,
        durationTicks: STAGGER_BREAK_DURATION_TICKS,
        damageMult: STAGGER_BREAK_DMG_MULT,
        pos: { ...boss.pos },
        hitstopMs: 74,
        tick: sim.tick,
      });
      return true;
    }
    return false;
  }

  startTelegraph(sim, kind = 'gold') {
    if (!this.active || this.staggeredTicks > 0 || this.telegraphKind !== 'none') return false;
    const def = getRaidBossDef(this.bossId);
    const isRed = kind === 'red';
    const dur = isRed ? Math.max(36, 48 - this.phase * 4) : Math.max(28, 38 - this.phase * 3);
    const pool = isRed ? (def?.redMoves || ['UNBLOCKABLE SURGE']) : (def?.goldMoves || ['RAID FLURRY']);
    this.telegraphSeq++;
    this.telegraphKind = isRed ? 'red' : 'gold';
    this.telegraphDurationTicks = dur;
    this.telegraphTicks = 0;
    this.telegraphProgress = 0;
    this.telegraphMoveName = pool[this.telegraphSeq % pool.length];
    this.pendingReleaseKind = 'none';
    return true;
  }

  consumePendingRelease() {
    const k = this.pendingReleaseKind;
    this.pendingReleaseKind = 'none';
    return k;
  }

  _triggerPhaseTransition(sim, newPhase, eventsOut) {
    const boss = sim.fighters[this.slot];
    const challenger = sim.fighters[1 - this.slot];
    this.phase = newPhase;
    this.staggerHp = this.maxStaggerHp;
    this.staggeredTicks = 0;
    this.armorActive = true;
    this.telegraphKind = 'none';
    this.telegraphProgress = 0;
    this.telegraphTicks = 0;
    this.pendingReleaseKind = 'none';

    boss.hitstunTicks = 0;
    boss.invulnTicks = 24;
    boss.ki = Math.min(boss.maxKi, boss.ki + 2.2);
    if (newPhase >= 2) boss.isAwakened = true;
    if (newPhase >= 3) {
      boss.sparkingMode = true;
      boss.sparkingTicks = Math.max(boss.sparkingTicks || 0, 600);
    }

    // Armor phase-shift shockwave pushes close challenger back cleanly
    if (challenger && vDist(boss.pos, challenger.pos) < 12.5) {
      const away = vNorm(vSub(challenger.pos, boss.pos), v3(0, 0, 1));
      challenger.vel = vAdd(vScale(away, 22.0), v3(0, 5.5, 0));
      challenger.hitstunTicks = Math.max(challenger.hitstunTicks, 16);
      challenger.state = 'hitstun';
      challenger.hitstunClip = 'Hitstun_Launch';
      challenger.animClip = 'Hitstun_Launch';
    }

    // Escalate arena stage hazards on boss phase shift!
    sim.stageHazards?.escalateForBossPhase?.(sim, newPhase, eventsOut);

    eventsOut.push({
      type: 'boss_phase_shift',
      bossId: this.bossId,
      name: this.name,
      slot: this.slot,
      phase: this.phase,
      maxPhases: this.maxPhases,
      hpRatio: +(boss.hp / Math.max(1, boss.maxHp)).toFixed(3),
      pos: { ...boss.pos },
      hitstopMs: 68,
      tick: sim.tick,
    });
  }

  step(sim, eventsOut = []) {
    if (!this.active || !sim || sim.matchOver) return;
    const boss = sim.fighters[this.slot];
    if (!boss || boss.hp <= 0) return;

    // 1. Check 66% -> Phase 2 and 33% -> Phase 3 transitions
    const hpRatio = boss.hp / Math.max(1, boss.maxHp);
    if (this.phase === 1 && hpRatio <= PHASE_THRESHOLDS[0]) {
      this._triggerPhaseTransition(sim, 2, eventsOut);
      return;
    }
    if (this.phase === 2 && hpRatio <= PHASE_THRESHOLDS[1]) {
      this._triggerPhaseTransition(sim, 3, eventsOut);
      return;
    }

    // 2. Count down Stagger-Break punish window (4.5s)
    if (this.staggeredTicks > 0) {
      this.staggeredTicks--;
      if (this.staggeredTicks <= 0) {
        this.staggeredTicks = 0;
        this.staggerHp = this.maxStaggerHp;
        this.armorActive = true;
      }
      return;
    }

    // 3. Advance active Gold/Red telegraph windup
    if (this.telegraphKind !== 'none') {
      this.telegraphTicks++;
      this.telegraphProgress = clamp(this.telegraphTicks / Math.max(1, this.telegraphDurationTicks), 0, 1);
      if (this.telegraphTicks >= this.telegraphDurationTicks) {
        this.pendingReleaseKind = this.telegraphKind;
        this.telegraphKind = 'none';
        this.telegraphProgress = 0;
        this.telegraphTicks = 0;
        const def = getRaidBossDef(this.bossId);
        const cad = def?.phaseCadenceTicks?.[this.phase - 1] || 180;
        this.nextTelegraphTick = sim.tick + cad;
      }
      return;
    }

    // 4. Schedule next Gold (parryable) or Red (unblockable) telegraph deterministically
    if (sim.tick >= this.nextTelegraphTick && boss.hitstunTicks === 0 && boss.state !== 'beam_fire' && boss.state !== 'beam_charge') {
      const nextKind = (this.telegraphSeq + this.phase) % 2 === 0 ? 'gold' : 'red';
      this.startTelegraph(sim, nextKind);
    }
  }

  exportState() {
    return {
      active: this.active,
      bossId: this.bossId,
      name: this.name,
      title: this.title,
      slot: this.slot,
      phase: this.phase,
      maxPhases: this.maxPhases,
      staggerHp: this.staggerHp,
      maxStaggerHp: this.maxStaggerHp,
      staggeredTicks: this.staggeredTicks,
      armorActive: this.armorActive,
      telegraphKind: this.telegraphKind,
      telegraphProgress: +this.telegraphProgress.toFixed(4),
      telegraphTicks: this.telegraphTicks,
      telegraphDurationTicks: this.telegraphDurationTicks,
      telegraphMoveName: this.telegraphMoveName,
      pendingReleaseKind: this.pendingReleaseKind,
      nextTelegraphTick: this.nextTelegraphTick,
      telegraphSeq: this.telegraphSeq,
      staggerBreaksCount: this.staggerBreaksCount,
    };
  }

  applyState(snap) {
    if (!snap) return;
    Object.assign(this, snap);
  }
}
