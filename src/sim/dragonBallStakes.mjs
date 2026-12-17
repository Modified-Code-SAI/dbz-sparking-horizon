/**
 * Mid-Match Landmark Dragon Ball Orb Stakes, Shenron Surge & Overdrive Bounty Streak System.
 * - Spawns glowing Dragon Balls at arena landmark sightlines every 28-35 seconds
 * - Collecting 3 triggers Shenron Surge: instant Max Ki, +2 Skill Stocks, 15s 1.35x Overdrive Bounty multiplier
 * Pure deterministic 60 Hz module (Zero DOM / Zero Three.js).
 */

import { v3, vDist, sampleTerrainHeight, getWaterLevel } from './math3d.mjs';

export const DRAGON_BALL_SPAWN_MIN_TICKS = 28 * 60; // 1680 ticks (28s)
export const DRAGON_BALL_SPAWN_MAX_TICKS = 35 * 60; // 2100 ticks (35s)
export const DRAGON_BALLS_FOR_SURGE = 3;
export const SHENRON_SURGE_DURATION_TICKS = 15 * 60; // 900 ticks (15s)
export const SHENRON_BOUNTY_MULTIPLIER = 1.35;
export const ORB_PICKUP_RADIUS_M = 2.95;

const ZONE_SIGHTLINES = {
  wasteland: [
    { id: 'canyon_arch_crest', x: 0, z: -18, yOff: 5.5 },
    { id: 'river_bend_overlook', x: -22, z: 6, yOff: 4.5 },
    { id: 'mesa_ridge_east', x: 24, z: 4, yOff: 6.0 },
    { id: 'south_canyon_spire', x: 2, z: 24, yOff: 5.0 },
  ],
  namek: [
    { id: 'central_island_spire', x: 0, z: -18, yOff: 6.0 },
    { id: 'emerald_lagoon_west', x: -26, z: -8, yOff: 4.5 },
    { id: 'ajisa_grove_east', x: 25, z: 10, yOff: 5.0 },
    { id: 'archipelago_crest', x: 0, z: 24, yOff: 5.5 },
  ],
  tournament: [
    { id: 'dragon_gate_front', x: 0, z: -12, yOff: 3.2 },
    { id: 'ring_east_corner', x: 11, z: 0, yOff: 2.8 },
    { id: 'ring_west_corner', x: -11, z: 0, yOff: 2.8 },
    { id: 'ring_south_edge', x: 0, z: 12, yOff: 3.0 },
  ],
  time_chamber: [
    { id: 'sanctuary_hourglass', x: 0, z: -16, yOff: 5.0 },
    { id: 'chamber_west_axis', x: -20, z: 2, yOff: 4.5 },
    { id: 'chamber_east_axis', x: 20, z: 2, yOff: 4.5 },
    { id: 'infinite_south_floor', x: 0, z: 20, yOff: 4.5 },
  ],
};

function makeStatefulRng(seed = 7777) {
  let a = (Number(seed) >>> 0) || 1;
  const fn = () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  fn.getState = () => a;
  fn.setState = (v) => { a = v | 0; };
  return fn;
}

export class DragonBallStakesSystem {
  constructor(zoneId = 'wasteland', seed = 4201) {
    this.zoneId = zoneId;
    this.seed = seed;
    this.reset(zoneId, seed);
  }

  reset(zoneId = this.zoneId, seed = this.seed) {
    this.zoneId = zoneId;
    this.seed = seed;
    this._rng = makeStatefulRng(seed + 7771);
    this.orbs = [];
    this.collectedBySlot = [0, 0];
    this.totalCollected = [0, 0];
    this.surgeTicks = [0, 0];
    this.overdriveMultiplier = [1.0, 1.0];
    this.streaks = [0, 0];
    this.bestStreak = [0, 0];
    this.surgesTriggered = [0, 0];
    this.orbSeq = 0;
    this.nextSpawnTick = this._rollNextSpawnInterval();
  }

  _rollNextSpawnInterval() {
    const span = DRAGON_BALL_SPAWN_MAX_TICKS - DRAGON_BALL_SPAWN_MIN_TICKS;
    return DRAGON_BALL_SPAWN_MIN_TICKS + Math.floor(this._rng() * (span + 1));
  }

  getBountyMultiplier(slot = 0) {
    const surgeBonus = this.surgeTicks[slot] > 0 ? SHENRON_BOUNTY_MULTIPLIER : 1.0;
    const streakBonus = Math.min(0.25, Math.floor((this.streaks[slot] || 0) / 5) * 0.05);
    return +(surgeBonus + streakBonus).toFixed(2);
  }

  spawnOrbNow(sim, starCount = null, posOverride = null) {
    const spots = ZONE_SIGHTLINES[this.zoneId] || ZONE_SIGHTLINES.wasteland;
    const idx = Math.floor(this._rng() * spots.length);
    const spot = spots[idx] || spots[0];
    this.orbSeq++;
    const stars = starCount != null ? starCount : ((this.orbSeq - 1) % 7) + 1;

    let pos;
    if (posOverride) {
      pos = v3(posOverride.x, posOverride.y, posOverride.z);
    } else {
      const floorY = Math.max(sampleTerrainHeight(this.zoneId, spot.x, spot.z), getWaterLevel(this.zoneId));
      pos = v3(+spot.x.toFixed(2), +(floorY + spot.yOff).toFixed(2), +spot.z.toFixed(2));
    }

    const orb = {
      id: `db_${this.orbSeq}`,
      starCount: stars,
      landmarkId: spot.id,
      pos,
      spawnTick: sim?.tick || 0,
      active: true,
    };
    this.orbs.push(orb);
    return orb;
  }

  observeCombatEvents(events) {
    if (!Array.isArray(events)) return;
    for (const ev of events) {
      if (ev.type === 'melee_hit' || ev.type === 'ki_hit' || ev.type === 'beam_hit' || ev.type === 'throw_launched') {
        const atk = ev.attackerSlot ?? ev.slot;
        const vic = ev.victimSlot ?? (atk === 0 ? 1 : 0);
        if ((atk === 0 || atk === 1) && !ev.guarded && !ev.blocked) {
          this.streaks[atk] = (this.streaks[atk] || 0) + 1;
          if (this.streaks[atk] > this.bestStreak[atk]) this.bestStreak[atk] = this.streaks[atk];
          if (vic === 0 || vic === 1) this.streaks[vic] = 0;
        }
      } else if (ev.type === 'super_perception_parry' || ev.type === 'boss_stagger_break') {
        const s = ev.slot;
        if (s === 0 || s === 1) {
          this.streaks[s] = (this.streaks[s] || 0) + 3;
          if (this.streaks[s] > this.bestStreak[s]) this.bestStreak[s] = this.streaks[s];
        }
      }
    }
  }

  _collectOrb(sim, fighter, orb, eventsOut) {
    const slot = fighter.slot;
    this.collectedBySlot[slot]++;
    this.totalCollected[slot]++;
    this.streaks[slot] = (this.streaks[slot] || 0) + 2;
    if (this.streaks[slot] > this.bestStreak[slot]) this.bestStreak[slot] = this.streaks[slot];

    fighter.ki = Math.min(fighter.maxKi, fighter.ki + 0.75);
    eventsOut.push({
      type: 'dragon_ball_pickup',
      slot,
      fighterId: fighter.fighterId,
      orbId: orb.id,
      starCount: orb.starCount,
      pos: { ...orb.pos },
      countForSlot: this.collectedBySlot[slot],
      needed: DRAGON_BALLS_FOR_SURGE,
      tick: sim.tick,
    });

    if (this.collectedBySlot[slot] >= DRAGON_BALLS_FOR_SURGE) {
      this.collectedBySlot[slot] = 0;
      this.surgeTicks[slot] = SHENRON_SURGE_DURATION_TICKS;
      this.overdriveMultiplier[slot] = SHENRON_BOUNTY_MULTIPLIER;
      this.surgesTriggered[slot]++;

      fighter.ki = fighter.maxKi;
      fighter.skillStocks = Math.min(4, fighter.skillStocks + 2);
      fighter.sparkingMode = true;
      fighter.sparkingTicks = Math.max(fighter.sparkingTicks || 0, SHENRON_SURGE_DURATION_TICKS);

      eventsOut.push({
        type: 'shenron_surge',
        slot,
        fighterId: fighter.fighterId,
        pos: { ...fighter.pos },
        durationTicks: SHENRON_SURGE_DURATION_TICKS,
        bountyMultiplier: SHENRON_BOUNTY_MULTIPLIER,
        hitstopMs: 64,
        tick: sim.tick,
      });
    }
  }

  step(sim, eventsOut = []) {
    if (!sim || sim.matchOver) return;
    const rules = sim.matchRules?.rules || {};
    if (rules.dragonBallsEnabled === false || rules.trainingMode || sim.freeRoam) return;

    // 1. Decay active Shenron Surge timers
    for (let s = 0; s < 2; s++) {
      if (this.surgeTicks[s] > 0) {
        this.surgeTicks[s]--;
        this.overdriveMultiplier[s] = SHENRON_BOUNTY_MULTIPLIER;
        if (this.surgeTicks[s] <= 0) {
          this.surgeTicks[s] = 0;
          this.overdriveMultiplier[s] = 1.0;
        }
      }
    }

    // 2. Spawn landmark Dragon Ball pickup every 28-35s (max 2 live on field)
    if (sim.tick >= this.nextSpawnTick) {
      if (this.orbs.length < 2) {
        this.spawnOrbNow(sim);
      }
      this.nextSpawnTick = sim.tick + this._rollNextSpawnInterval();
    }

    // 3. Check fighter pickup proximity (3D distance to torso)
    if (this.orbs.length > 0) {
      const remaining = [];
      for (const orb of this.orbs) {
        let picked = false;
        for (const f of sim.fighters) {
          if (!f || f.hp <= 0 || f.state === 'ko') continue;
          const chest = v3(f.pos.x, f.pos.y + 1.1, f.pos.z);
          if (vDist(chest, orb.pos) <= ORB_PICKUP_RADIUS_M || vDist(f.pos, orb.pos) <= ORB_PICKUP_RADIUS_M) {
            this._collectOrb(sim, f, orb, eventsOut);
            picked = true;
            break;
          }
        }
        if (!picked) remaining.push(orb);
      }
      this.orbs = remaining;
    }
  }

  exportState() {
    return {
      zoneId: this.zoneId,
      rngState: this._rng.getState(),
      orbs: this.orbs.map((o) => ({ ...o, pos: { ...o.pos } })),
      collectedBySlot: [...this.collectedBySlot],
      totalCollected: [...this.totalCollected],
      surgeTicks: [...this.surgeTicks],
      overdriveMultiplier: [...this.overdriveMultiplier],
      streaks: [...this.streaks],
      bestStreak: [...this.bestStreak],
      surgesTriggered: [...this.surgesTriggered],
      orbSeq: this.orbSeq,
      nextSpawnTick: this.nextSpawnTick,
    };
  }

  applyState(snap) {
    if (!snap) return;
    this.zoneId = snap.zoneId ?? this.zoneId;
    if (snap.rngState != null) this._rng.setState(snap.rngState);
    this.orbs = (snap.orbs || []).map((o) => ({ ...o, pos: { ...o.pos } }));
    this.collectedBySlot = [...(snap.collectedBySlot || [0, 0])];
    this.totalCollected = [...(snap.totalCollected || [0, 0])];
    this.surgeTicks = [...(snap.surgeTicks || [0, 0])];
    this.overdriveMultiplier = [...(snap.overdriveMultiplier || [1.0, 1.0])];
    this.streaks = [...(snap.streaks || [0, 0])];
    this.bestStreak = [...(snap.bestStreak || [0, 0])];
    this.surgesTriggered = [...(snap.surgesTriggered || [0, 0])];
    this.orbSeq = snap.orbSeq || 0;
    this.nextSpawnTick = snap.nextSpawnTick ?? DRAGON_BALL_SPAWN_MIN_TICKS;
  }
}
