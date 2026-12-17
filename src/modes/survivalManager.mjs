/**
 * Zenkai Survival Gauntlet — Endless Escalating DBZ Wave Challenge (Pure Zero-DOM).
 */

import { FIGHTER_IDS, ZONE_IDS, getFighterDef } from '../sim/fightersData.mjs';
import { createSeededRng } from '../sim/prng.mjs';

export class SurvivalManager {
  constructor() {
    this.active = false;
    this.wave = 0;
    this.playerFighterId = 'goku';
    this.playerAltCostume = 0;
    this.carryHp = 1000;
    this.maxHp = 1000;
    this.totalScore = 0;
    this._rng = createSeededRng(9001);
  }

  start({ playerFighterId = 'goku', playerAltCostume = 0, maxHpBonus = 0, seed = 9001 } = {}) {
    const def = getFighterDef(playerFighterId);
    this.active = true;
    this.wave = 1;
    this.playerFighterId = def.id;
    this.playerAltCostume = playerAltCostume ? 1 : 0;
    this.maxHp = def.maxHp + maxHpBonus;
    this.carryHp = this.maxHp;
    this.totalScore = 0;
    this._rng = createSeededRng(seed);
    return this.getCurrentWaveConfig();
  }

  getCurrentWaveConfig() {
    if (!this.active) return null;
    const rivals = FIGHTER_IDS.filter((id) => id !== this.playerFighterId);
    const rivalId = rivals[(this.wave - 1 + Math.floor(this._rng() * rivals.length)) % rivals.length] || 'vegeta';
    const zoneId = ZONE_IDS[(this.wave - 1) % ZONE_IDS.length];
    const skill01 = Math.min(0.95, 0.24 + (this.wave - 1) * 0.11);
    return {
      wave: this.wave,
      playerFighterId: this.playerFighterId,
      playerAltCostume: this.playerAltCostume,
      playerStartHp: Math.max(120, Math.round(this.carryHp)),
      rivalFighterId: rivalId,
      rivalAltCostume: this.wave % 3 === 0 ? 1 : 0,
      zoneId,
      difficulty: skill01,
      rules: {
        timeLimitSec: 150,
        ringOutEnabled: zoneId === 'tournament',
        gravityMult: zoneId === 'time_chamber' ? 1.5 : 1.0,
        volcanicNamekForced: zoneId === 'namek' && this.wave >= 4,
      },
    };
  }

  recordWaveResult({ won, remainingHp = 0, grade = 'B', score = 0 }) {
    if (!this.active) return { ended: true, wavesCleared: this.wave };
    this.totalScore += Math.round(score || 0);
    if (!won) {
      const cleared = Math.max(0, this.wave - 1);
      this.active = false;
      return {
        ended: true,
        wavesCleared: cleared,
        totalScore: this.totalScore,
        zeniReward: 300 + cleared * 420,
        bpReward: 400 + cleared * 650,
      };
    }

    // Recover 35% max HP (+15% S-rank Zenkai bonus!) between waves
    const healPct = grade === 'S' ? 0.50 : grade === 'A' ? 0.42 : 0.35;
    this.carryHp = Math.min(this.maxHp, Math.max(150, remainingHp) + Math.round(this.maxHp * healPct));
    this.wave += 1;
    return {
      ended: false,
      wavesCleared: this.wave - 1,
      nextWave: this.getCurrentWaveConfig(),
      healedToHp: this.carryHp,
    };
  }
}
