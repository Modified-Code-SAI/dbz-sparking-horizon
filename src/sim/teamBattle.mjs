/**
 * Pure Deterministic 2v2 / 3v3 Team Battle & Tag-Switch Roster Engine (Zero DOM).
 * Manages active + bench reserve fighters, tag-switch cooldowns, bench blue-bar health
 * regeneration, and automatic next-fighter entry on KO.
 */

import { getFighterDef } from './fightersData.mjs';
import { v3, vNorm } from './math3d.mjs';

export const TAG_SWITCH_COOLDOWN_TICKS = 420; // 7.0 seconds at 60Hz
export const BENCH_HEAL_PER_SEC = 20.0;
export const BENCH_RECOVERABLE_CAP = 260;

function normalizeEntry(entry) {
  const id = typeof entry === 'string' ? entry : entry?.fighterId || 'goku';
  const altCostume = typeof entry === 'object' ? (entry?.altCostume ? 1 : 0) : 0;
  const def = getFighterDef(id);
  return {
    fighterId: def.id,
    name: def.name,
    altCostume,
    hp: def.maxHp,
    maxHp: def.maxHp,
    recoverableHp: def.maxHp,
    isAwakened: false,
    ko: false,
  };
}

export class TeamBattleManager {
  constructor(team0 = ['goku'], team1 = ['vegeta']) {
    this.reset(team0, team1);
  }

  reset(team0 = ['goku'], team1 = ['vegeta']) {
    const list0 = Array.isArray(team0) && team0.length ? team0.slice(0, 3) : ['goku'];
    const list1 = Array.isArray(team1) && team1.length ? team1.slice(0, 3) : ['vegeta'];
    this.teams = [list0.map(normalizeEntry), list1.map(normalizeEntry)];
    this.activeIdx = [0, 0];
    this.switchCooldownTicks = [0, 0];
  }

  isTeamBattle() {
    return this.teams[0].length > 1 || this.teams[1].length > 1;
  }

  getActiveEntry(side) {
    const team = this.teams[side];
    return team[this.activeIdx[side]] || team[0];
  }

  getAliveCount(side) {
    return this.teams[side].filter((m) => !m.ko && m.hp > 0).length;
  }

  getTeamHpRatio(side, activeFighter = null) {
    const team = this.teams[side];
    let cur = 0;
    let max = 0;
    for (let i = 0; i < team.length; i++) {
      const m = team[i];
      max += m.maxHp;
      if (i === this.activeIdx[side] && activeFighter) {
        cur += Math.max(0, activeFighter.hp);
      } else {
        cur += Math.max(0, m.hp);
      }
    }
    return cur / Math.max(1, max);
  }

  syncActiveFromSim(sim) {
    for (let side = 0; side < 2; side++) {
      const f = sim.fighters[side];
      const entry = this.getActiveEntry(side);
      if (!f || !entry) continue;
      entry.hp = Math.max(0, f.hp);
      entry.maxHp = f.maxHp;
      entry.isAwakened = Boolean(f.isAwakened);
      if (entry.hp <= 0) entry.ko = true;
    }
  }

  tick(sim, dt = 1 / 60) {
    this.syncActiveFromSim(sim);
    for (let side = 0; side < 2; side++) {
      if (this.switchCooldownTicks[side] > 0) this.switchCooldownTicks[side] -= 1;
      const team = this.teams[side];
      const act = this.activeIdx[side];
      for (let i = 0; i < team.length; i++) {
        if (i === act) continue;
        const m = team[i];
        if (!m.ko && m.hp > 0 && m.hp < m.recoverableHp) {
          m.hp = Math.min(m.recoverableHp, m.hp + BENCH_HEAL_PER_SEC * dt);
        }
      }
    }
  }

  canTagSwitch(sim, side, targetIdx) {
    if (sim.matchOver) return false;
    if (sim.beamClash?.clash?.active || sim.meleeClash?.clash?.active) return false;
    const team = this.teams[side];
    if (!team || team.length <= 1) return false;
    if (this.switchCooldownTicks[side] > 0) return false;
    const f = sim.fighters[side];
    if (!f || f.hp <= 0 || f.state === 'hitstun' || f.state === 'thrown' || f.state === 'beam_fire') return false;
    const idx = targetIdx !== undefined && targetIdx >= 0 ? targetIdx : this.findNextAliveIndex(side);
    if (idx < 0 || idx === this.activeIdx[side] || idx >= team.length) return false;
    return !team[idx].ko && team[idx].hp > 0;
  }

  findNextAliveIndex(side) {
    const team = this.teams[side];
    const n = team.length;
    for (let step = 1; step < n; step++) {
      const idx = (this.activeIdx[side] + step) % n;
      if (!team[idx].ko && team[idx].hp > 0) return idx;
    }
    return -1;
  }

  executeTagSwitch(sim, side, targetIdx, eventsOut, forcedOnKo = false) {
    const team = this.teams[side];
    const nextIdx = targetIdx !== undefined && targetIdx >= 0 ? targetIdx : this.findNextAliveIndex(side);
    if (nextIdx < 0 || nextIdx === this.activeIdx[side] || nextIdx >= team.length) return false;
    const nextEntry = team[nextIdx];
    if (nextEntry.ko || nextEntry.hp <= 0) return false;

    const f = sim.fighters[side];
    const rival = sim.fighters[1 - side];
    const prevEntry = this.getActiveEntry(side);

    // Save outgoing warrior state & blue recoverable health ceiling
    if (prevEntry) {
      prevEntry.hp = Math.max(0, f.hp);
      prevEntry.ko = prevEntry.hp <= 0;
      prevEntry.isAwakened = Boolean(f.isAwakened);
      prevEntry.recoverableHp = prevEntry.ko
        ? 0
        : Math.min(prevEntry.maxHp, prevEntry.hp + BENCH_RECOVERABLE_CAP);
    }

    // Activate incoming warrior with crisp Tag-In Dragon Dash entrance!
    this.activeIdx[side] = nextIdx;
    if (!forcedOnKo) this.switchCooldownTicks[side] = TAG_SWITCH_COOLDOWN_TICKS;

    const def = getFighterDef(nextEntry.fighterId);
    f.fighterId = def.id;
    f.name = def.name;
    f.altCostume = nextEntry.altCostume;
    f.maxHp = def.maxHp;
    f.hp = Math.max(1, Math.round(nextEntry.hp));
    f.isAwakened = Boolean(nextEntry.isAwakened);
    f.hitstunTicks = 0;
    f.hitstunElapsedTicks = 0;
    f.comboStep = 0;
    f.actionTicks = 0;
    f.actionTotalTicks = 0;
    f.beamChargeTicks = 0;
    f.beamCastTicks = 0;
    f.specialCastTicks = 0;
    f.invulnTicks = 28;
    f.isFlying = true;
    f.isGrounded = false;
    f.state = 'dragon_dash';
    f.animClip = 'DragonDash';
    f.actionSeq = (f.actionSeq || 0) + 1;

    // Position incoming warrior slightly back & elevated, dashing toward rival
    const toRival = rival ? vNorm({ x: rival.pos.x - f.pos.x, y: 0, z: rival.pos.z - f.pos.z }) : v3(0, 0, -1);
    f.pos.x = f.pos.x - toRival.x * 6.5;
    f.pos.y = Math.max(f.pos.y + 2.2, 4.0);
    f.pos.z = f.pos.z - toRival.z * 6.5;
    f.prevPos = { ...f.pos };
    f.vel = v3(toRival.x * 26.0, 0, toRival.z * 26.0);
    f.facingDir = { ...toRival };
    f.yaw = Math.atan2(toRival.x, toRival.z);

    if (eventsOut) {
      eventsOut.push({
        type: 'tag_switch',
        slot: side,
        fromFighterId: prevEntry?.fighterId || f.fighterId,
        toFighterId: def.id,
        altCostume: nextEntry.altCostume,
        forcedOnKo,
        pos: { ...f.pos },
        hitstopMs: forcedOnKo ? 45 : 32,
      });
    }
    return true;
  }

  /**
   * Checks if a KO'd active fighter has a surviving bench teammate; if so, swaps them in and returns true (match continues!).
   */
  trySubstituteOnKO(sim, koSide, eventsOut) {
    this.syncActiveFromSim(sim);
    const nextIdx = this.findNextAliveIndex(koSide);
    if (nextIdx < 0) return false;
    return this.executeTagSwitch(sim, koSide, nextIdx, eventsOut, true);
  }

  exportSnapshot() {
    return {
      activeIdx: [...this.activeIdx],
      switchCooldownTicks: [...this.switchCooldownTicks],
      teams: this.teams.map((t) => t.map((m) => ({ ...m }))),
    };
  }

  exportState() {
    return this.exportSnapshot();
  }

  applySnapshot(snap) {
    if (!snap || !Array.isArray(snap.teams)) return;
    this.activeIdx = [...(snap.activeIdx || [0, 0])];
    this.switchCooldownTicks = [...(snap.switchCooldownTicks || [0, 0])];
    this.teams = snap.teams.map((t) => t.map((m) => ({ ...m })));
  }
}
