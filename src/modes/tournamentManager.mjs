/**
 * World Martial Arts Tournament (Tenkaichi Budokai) 8-Seed Knockout Bracket Manager.
 * Pure deterministic zero-DOM bracket simulation with Ring-Out rules option.
 */

import { FIGHTER_IDS, getFighterDef } from '../sim/fightersData.mjs';
import { createSeededRng } from '../sim/prng.mjs';

const ROUND_LABELS = ['QUARTERFINALS', 'SEMIFINALS', 'GRAND FINALS'];
const ROUND_DIFFICULTIES = ['z_fighter', 'super_warrior', 'sparking_master'];

export class TournamentManager {
  constructor() {
    this.active = false;
    this.ringOutEnabled = true;
    this.zoneId = 'tournament';
    this.playerFighterId = 'goku';
    this.playerAltCostume = 0;
    this.roundIdx = 0; // 0 = QF, 1 = SF, 2 = Final
    this.eliminated = false;
    this.champion = null;
    this.seeds = []; // 8 entries: { slot, fighterId, name, isPlayer, altCostume }
    this.rounds = [[], [], []]; // Matches per round
  }

  startTournament({ playerFighterId = 'goku', playerAltCostume = 0, ringOutEnabled = true, zoneId = 'tournament', seed = 2026 } = {}) {
    const rng = createSeededRng(seed);
    this.active = true;
    this.ringOutEnabled = Boolean(ringOutEnabled);
    this.zoneId = zoneId || 'tournament';
    this.playerFighterId = playerFighterId;
    this.playerAltCostume = playerAltCostume ? 1 : 0;
    this.roundIdx = 0;
    this.eliminated = false;
    this.champion = null;

    // Build 8-fighter tournament roster (Player in Seed 0 + 7 seeded rivals across the 6-fighter cast)
    const pool = FIGHTER_IDS.filter((id) => id !== playerFighterId);
    const extras = [...pool, ...FIGHTER_IDS];
    const picked = [];
    for (let i = 0; i < 7; i++) {
      const idx = Math.floor(rng() * extras.length);
      picked.push(extras.splice(idx, 1)[0] || FIGHTER_IDS[i % FIGHTER_IDS.length]);
    }

    this.seeds = [
      {
        id: 'seed_0',
        fighterId: playerFighterId,
        name: getFighterDef(playerFighterId).name,
        isPlayer: true,
        altCostume: this.playerAltCostume,
      },
      ...picked.map((fid, i) => ({
        id: `seed_${i + 1}`,
        fighterId: fid,
        name: getFighterDef(fid).name,
        isPlayer: false,
        altCostume: i >= 5 ? 1 : 0,
      })),
    ];

    this.rounds = [
      [
        { a: this.seeds[0], b: this.seeds[1], winner: null },
        { a: this.seeds[2], b: this.seeds[3], winner: null },
        { a: this.seeds[4], b: this.seeds[5], winner: null },
        { a: this.seeds[6], b: this.seeds[7], winner: null },
      ],
      [
        { a: null, b: null, winner: null },
        { a: null, b: null, winner: null },
      ],
      [{ a: null, b: null, winner: null }],
    ];
    this._rng = rng;
    return this.getCurrentPlayerMatch();
  }

  getCurrentRoundLabel() {
    return ROUND_LABELS[this.roundIdx] || 'CHAMPIONSHIP';
  }

  getCurrentPlayerMatch() {
    if (!this.active || this.eliminated || this.champion) return null;
    const round = this.rounds[this.roundIdx];
    const match = round.find((m) => m.a?.isPlayer || m.b?.isPlayer);
    if (!match) return null;
    const rival = match.a.isPlayer ? match.b : match.a;
    return {
      roundIdx: this.roundIdx,
      roundLabel: this.getCurrentRoundLabel(),
      playerFighterId: this.playerFighterId,
      playerAltCostume: this.playerAltCostume,
      rivalFighterId: rival.fighterId,
      rivalAltCostume: rival.altCostume,
      rivalName: rival.name,
      zoneId: this.zoneId,
      difficulty: ROUND_DIFFICULTIES[this.roundIdx] || 'sparking_master',
      rules: {
        timeLimitSec: 180,
        ringOutEnabled: this.ringOutEnabled,
        gravityMult: this.zoneId === 'time_chamber' ? 1.85 : 1.0,
      },
    };
  }

  recordPlayerMatchResult(playerWon) {
    if (!this.active || this.eliminated || this.champion) return { done: true, wonTournament: Boolean(this.champion?.isPlayer) };
    const round = this.rounds[this.roundIdx];
    const rng = this._rng || createSeededRng(777 + this.roundIdx * 97);

    for (const m of round) {
      if (m.a?.isPlayer || m.b?.isPlayer) {
        const playerEnt = m.a.isPlayer ? m.a : m.b;
        const rivalEnt = m.a.isPlayer ? m.b : m.a;
        m.winner = playerWon ? playerEnt : rivalEnt;
      } else if (m.a && m.b && !m.winner) {
        const powerA = (getFighterDef(m.a.fighterId).stats?.power || 85) + rng() * 14;
        const powerB = (getFighterDef(m.b.fighterId).stats?.power || 85) + rng() * 14;
        m.winner = powerA >= powerB ? m.a : m.b;
      }
    }

    if (!playerWon) {
      this.eliminated = true;
      this.active = false;
      return {
        done: true,
        wonTournament: false,
        roundReached: this.getCurrentRoundLabel(),
        zeniReward: 350 + this.roundIdx * 350,
        bpReward: 500 + this.roundIdx * 500,
      };
    }

    if (this.roundIdx === 2) {
      this.champion = round[0].winner;
      this.active = false;
      return {
        done: true,
        wonTournament: true,
        roundReached: 'WORLD CHAMPION',
        zeniReward: 2600,
        bpReward: 4200,
      };
    }

    // Advance winners to next bracket round
    const nextRound = this.rounds[this.roundIdx + 1];
    for (let i = 0; i < nextRound.length; i++) {
      nextRound[i].a = round[i * 2].winner;
      nextRound[i].b = round[i * 2 + 1].winner;
    }
    this.roundIdx += 1;
    return {
      done: false,
      wonTournament: false,
      nextMatch: this.getCurrentPlayerMatch(),
    };
  }
}
