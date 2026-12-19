/**
 * Deterministic 60 Hz Interactive Arena Stage Hazards & Ultimate Transitions.
 * - Wasteland: canyon rockslides, thermal updraft vents, Ultimate `scorchedCrater`
 * - Namek: volcanic lava geysers & storm lightning when volcanic Namek activates
 * - Tournament: destructible perimeter ring slabs (`crackedRingTiles`)
 * - Time Chamber: periodic telegraphed 1.85x -> 4.0x gravity surge pulses
 * Pure zero-DOM / zero-Three.js module.
 */

import { ARENA_HALF_SPAN, v3, vAdd, vSub, vNorm, vScale, clamp, sampleTerrainHeight, getWaterLevel } from './math3d.mjs';

export const AERIAL_BOUNDARY_CUSHION_SCALE = 1.18;

export function getAerialChaseHalfSpan(baseHalfSpan = ARENA_HALF_SPAN) {
  return +(baseHalfSpan * AERIAL_BOUNDARY_CUSHION_SCALE).toFixed(2);
}

function makeStatefulRng(seed = 7711) {
  let a = (Number(seed) >>> 0) || 1;
  const fn = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  fn.getState = () => a;
  fn.setState = (v) => { a = v | 0; };
  return fn;
}

const TOURNAMENT_PERIMETER = [
  [-14.5, -14.5], [-5.0, -14.8], [5.0, -14.8], [14.5, -14.5],
  [14.8, -5.0], [14.8, 5.0], [14.5, 14.5], [5.0, 14.8],
  [-5.0, 14.8], [-14.5, 14.5], [-14.8, 5.0], [-14.8, -5.0],
];

const CELL_GAMES_TILE_GRID = [-13.5, -4.5, 4.5, 13.5].flatMap((x) =>
  [-13.5, -4.5, 4.5, 13.5].map((z) => [x, z])
);

const HAZARD_SPECS = {
  rockslide: { radius: 6.2, height: 16.0, telegraphTicks: 78, activeTicks: 72, damage: 56, colorHex: '#d97706', evType: 'hazard_rockslide' },
  updraft: { radius: 5.5, height: 28.0, telegraphTicks: 0, activeTicks: 300, damage: 0, colorHex: '#38bdf8', evType: null },
  lava_geyser: { radius: 5.6, height: 24.0, telegraphTicks: 76, activeTicks: 90, damage: 64, colorHex: '#ef4444', evType: 'hazard_lava_geyser' },
  storm_lightning: { radius: 4.8, height: 48.0, telegraphTicks: 62, activeTicks: 22, damage: 48, colorHex: '#facc15', evType: 'hazard_lava_geyser' },
  spire_shockwave: { radius: 6.4, height: 22.0, telegraphTicks: 70, activeTicks: 54, damage: 58, colorHex: '#22d3ee', evType: 'hazard_spire_shockwave' },
  cell_jr_swarm: { radius: 5.2, height: 32.0, telegraphTicks: 56, activeTicks: 110, damage: 52, colorHex: '#38bdf8', evType: 'cell_jr_swarm' },
  falling_debris: { radius: 6.5, height: 28.0, telegraphTicks: 72, activeTicks: 64, damage: 62, colorHex: '#f97316', evType: 'building_collapse' },
  conduit_surge: { radius: 5.8, height: 18.0, telegraphTicks: 64, activeTicks: 84, damage: 54, colorHex: '#38bdf8', evType: 'hazard_conduit_surge' },
};

export class StageHazardSystem {
  constructor(zoneId = 'wasteland', seed = 4201) {
    this.zoneId = zoneId;
    this.seed = seed;
    this.reset(zoneId, seed);
  }

  reset(zoneId = this.zoneId, seed = this.seed) {
    this.zoneId = zoneId;
    this.seed = seed;
    this._rng = makeStatefulRng(seed + 4129);
    this.activeHazards = [];
    this.scorchedCrater = false;
    this.scorchedCraterPos = v3(0, 0, 0);
    this.gravityPulseActive = false;
    this.gravityPulsePhase = 'idle'; // idle | telegraph | active
    this.gravityPulseTicks = 0;
    this.nextGravityPulseTick = 1260;
    this.nextHazardTick = zoneId === 'namek' ? 540 : 720;
    this.hazardSeq = 0;
    this.bossEscalationLevel = 0;
    this.westCityDevastated = false;
    this.crackedRingTiles = zoneId === 'tournament'
      ? TOURNAMENT_PERIMETER.map(([x, z], idx) => ({ id: `ring_slab_${idx}`, index: idx, x, z, y: 2.0, radius: 3.4, hp: 100, maxHp: 100, state: 'intact' }))
      : zoneId === 'cell_games'
        ? CELL_GAMES_TILE_GRID.map(([x, z], idx) => ({ id: `cell_marble_${idx}`, index: idx, x, z, y: 2.4, radius: 4.2, hp: 100, maxHp: 100, state: 'intact' }))
        : [];
  }

  getEffectiveGravityMult(baseGravityMult = 1.0) {
    return this.zoneId === 'time_chamber' && this.gravityPulseActive ? 4.0 : baseGravityMult;
  }

  triggerScorchedCrater(sim, pos, eventsOut) {
    if ((this.zoneId !== 'wasteland' && this.zoneId !== 'cell_games' && this.zoneId !== 'west_city') || this.scorchedCrater) return false;
    const cx = clamp(pos?.x || 0, -106, 106);
    const cz = clamp(pos?.z || 0, -106, 106);
    this.scorchedCrater = true;
    this.scorchedCraterPos = v3(+cx.toFixed(2), +sampleTerrainHeight(this.zoneId, cx, cz).toFixed(2), +cz.toFixed(2));
    if (this.zoneId === 'west_city') this.westCityDevastated = true;
    eventsOut?.push({ type: 'stage_scorched_crater', zoneId: this.zoneId, pos: { ...this.scorchedCraterPos }, radius: 22.0, tick: sim?.tick || 0 });
    return true;
  }

  damageRingSlabs(pos, radius = 4.0, damage = 65, eventsOut = null, tick = 0) {
    if ((this.zoneId !== 'tournament' && this.zoneId !== 'cell_games') || !this.crackedRingTiles.length) return 0;
    const isCell = this.zoneId === 'cell_games';
    let affected = 0;
    for (const tile of this.crackedRingTiles) {
      if (tile.state === 'shattered') continue;
      if (Math.hypot((pos?.x || 0) - tile.x, (pos?.z || 0) - tile.z) <= tile.radius + radius) {
        tile.hp = Math.max(0, tile.hp - damage);
        const prev = tile.state;
        tile.state = tile.hp <= 0 ? 'shattered' : tile.hp <= 55 ? 'cracked' : 'intact';
        if (tile.state !== prev) {
          affected++;
          eventsOut?.push({
            type: 'terrain_impact', kind: tile.state === 'shattered' ? 'ring_slab_shattered' : 'ring_slab_cracked',
            tileId: tile.id, zoneId: this.zoneId, pos: v3(tile.x, tile.y, tile.z), isWater: false, radius: tile.radius,
            colorHex: isCell ? '#22d3ee' : '#f59e0b', tick,
          });
          if (isCell && tile.state === 'shattered') {
            eventsOut?.push({
              type: 'tile_shatter', tileId: tile.id, index: tile.index, zoneId: 'cell_games',
              pos: v3(tile.x, tile.y, tile.z), radius: tile.radius, tick, hitstopMs: 36,
            });
          }
        }
      }
    }
    return affected;
  }

  spawnHazard(sim, kind, posOverride = null, eventsOut = null) {
    const spec = HAZARD_SPECS[kind];
    if (!spec) return null;
    const f0 = sim?.fighters?.[0];
    const f1 = sim?.fighters?.[1];
    const midX = f0 && f1 ? (f0.pos.x + f1.pos.x) * 0.5 : 0;
    const midZ = f0 && f1 ? (f0.pos.z + f1.pos.z) * 0.5 : 0;
    const ang = this._rng() * Math.PI * 2;
    const offset = 5.0 + this._rng() * 11.0;
    const x = posOverride ? posOverride.x : clamp(midX + Math.cos(ang) * offset, -77, 77);
    const z = posOverride ? posOverride.z : clamp(midZ + Math.sin(ang) * offset, -77, 77);
    const floorY = Math.max(sampleTerrainHeight(this.zoneId, x, z), getWaterLevel(this.zoneId));

    this.hazardSeq++;
    const h = {
      id: `${this.zoneId}_haz_${this.hazardSeq}`,
      kind,
      zoneId: this.zoneId,
      pos: v3(+x.toFixed(2), +floorY.toFixed(2), +z.toFixed(2)),
      radius: spec.radius,
      height: spec.height,
      phase: spec.telegraphTicks > 0 ? 'telegraph' : 'active',
      timerTicks: 0,
      telegraphTicks: spec.telegraphTicks,
      activeTicks: spec.activeTicks,
      progress01: spec.telegraphTicks > 0 ? 0 : 1,
      damage: spec.damage,
      colorHex: spec.colorHex,
      hitSlots: [],
    };
    this.activeHazards.push(h);
    if (spec.evType && eventsOut) {
      eventsOut.push({ type: spec.evType, subkind: kind, phase: h.phase, id: h.id, pos: { ...h.pos }, radius: h.radius, tick: sim?.tick || 0 });
    }
    return h;
  }

  triggerGravityPulse(sim, eventsOut = null, immediate = false) {
    if (this.zoneId !== 'time_chamber') return false;
    this.gravityPulsePhase = immediate ? 'active' : 'telegraph';
    this.gravityPulseActive = immediate;
    this.gravityPulseTicks = immediate ? 360 : 84;
    eventsOut?.push({
      type: 'hazard_gravity_pulse', phase: this.gravityPulsePhase, active: this.gravityPulseActive,
      gravityMult: this.gravityPulseActive ? 4.0 : 1.85, durationTicks: this.gravityPulseTicks, tick: sim?.tick || 0,
    });
    return true;
  }

  escalateForBossPhase(sim, phase, eventsOut) {
    this.bossEscalationLevel = Math.max(this.bossEscalationLevel, phase);
    if (this.zoneId === 'wasteland') {
      this.triggerScorchedCrater(sim, sim.fighters[1]?.pos || v3(0, 0, 0), eventsOut);
      this.spawnHazard(sim, 'rockslide', null, eventsOut);
    } else if (this.zoneId === 'namek') {
      if (sim.matchRules && !sim.matchRules.volcanicNamekActive) {
        sim.matchRules.volcanicNamekActive = true;
        eventsOut?.push({ type: 'volcanic_namek_triggered', tick: sim.tick, reason: 'boss_phase' });
      }
      this.spawnHazard(sim, 'lava_geyser', null, eventsOut);
      if (phase >= 3) this.spawnHazard(sim, 'storm_lightning', null, eventsOut);
    } else if (this.zoneId === 'time_chamber') {
      this.triggerGravityPulse(sim, eventsOut, true);
    } else if (this.zoneId === 'tournament') {
      this.damageRingSlabs(sim.fighters[1]?.pos || v3(14, 2, 0), 9.0, 70, eventsOut, sim.tick);
    } else if (this.zoneId === 'cell_games') {
      const bossPos = sim.fighters[sim.raidBoss?.slot ?? 1]?.pos || v3(0, 2.4, 0);
      this.damageRingSlabs(bossPos, 11.5, 105, eventsOut, sim.tick);
      if (phase === 2 && sim.raidBoss?.bossId === 'super_perfect_cell_raid') {
        this.spawnHazard(sim, 'cell_jr_swarm', null, eventsOut);
      } else {
        this.spawnHazard(sim, 'spire_shockwave', null, eventsOut);
      }
      if (phase >= 3) this.triggerScorchedCrater(sim, bossPos, eventsOut);
    } else if (this.zoneId === 'west_city') {
      this.westCityDevastated = true;
      const bossPos = sim.fighters[sim.raidBoss?.slot ?? 1]?.pos || v3(0, 0, 0);
      this.triggerScorchedCrater(sim, bossPos, eventsOut);
      this.spawnHazard(sim, phase >= 3 ? 'conduit_surge' : 'falling_debris', null, eventsOut);
    }
  }

  observeEvents(sim, events, eventsOut) {
    if (!events?.length) return;
    for (const ev of events) {
      if ((this.zoneId === 'wasteland' || this.zoneId === 'cell_games' || this.zoneId === 'west_city') && !this.scorchedCrater) {
        if (ev.type === 'beam_clash_resolved' || (ev.type === 'beam_hit' && !ev.guarded) || (ev.type === 'special_exploded' && (ev.radius || 0) >= 8.0)) {
          this.triggerScorchedCrater(sim, ev.pos, eventsOut);
        }
      }
      if (this.zoneId === 'tournament' || this.zoneId === 'cell_games') {
        if (ev.type === 'beam_hit' || ev.type === 'special_exploded' || (ev.type === 'terrain_impact' && ev.kind === 'ground_bounce')) {
          this.damageRingSlabs(ev.pos, ev.radius || 5.0, this.zoneId === 'cell_games' ? 75 : 60, eventsOut, sim.tick);
        } else if (ev.type === 'melee_hit' && ev.isHeavy) {
          this.damageRingSlabs(ev.pos, 3.8, 55, eventsOut, sim.tick);
        }
      }
    }
  }

  step(sim, dt = 1 / 60, eventsOut = []) {
    if (!sim || sim.matchOver) return;
    const rules = sim.matchRules?.rules || {};
    if (rules.hazardsEnabled === false || rules.trainingMode || sim.freeRoam) return;
    const tick = sim.tick;

    // 1. Time Chamber periodic 1.85x -> 4.0x gravity surge scheduler
    if (this.zoneId === 'time_chamber') {
      if (this.gravityPulsePhase === 'idle' && tick >= this.nextGravityPulseTick) {
        this.triggerGravityPulse(sim, eventsOut, false);
      } else if (this.gravityPulsePhase === 'telegraph' && --this.gravityPulseTicks <= 0) {
        this.gravityPulsePhase = 'active';
        this.gravityPulseActive = true;
        this.gravityPulseTicks = 360;
        eventsOut.push({ type: 'hazard_gravity_pulse', phase: 'active', active: true, gravityMult: 4.0, durationTicks: 360, tick });
      } else if (this.gravityPulsePhase === 'active' && --this.gravityPulseTicks <= 0) {
        this.gravityPulsePhase = 'idle';
        this.gravityPulseActive = false;
        this.nextGravityPulseTick = tick + (this.bossEscalationLevel >= 2 ? 960 : 1440);
        eventsOut.push({ type: 'hazard_gravity_pulse', phase: 'ended', active: false, gravityMult: 1.85, durationTicks: 0, tick });
      }
    }

    // 2. Wasteland & Namek periodic hazard spawns
    if (tick >= this.nextHazardTick && this.activeHazards.length < 3) {
      const accel = this.bossEscalationLevel >= 2 ? 0.68 : 1.0;
      if (this.zoneId === 'wasteland') {
        this.spawnHazard(sim, this._rng() < 0.62 ? 'rockslide' : 'updraft', null, eventsOut);
        this.nextHazardTick = tick + Math.round((840 + this._rng() * 420) * accel);
      } else if (this.zoneId === 'namek' && sim.matchRules?.volcanicNamekActive) {
        this.spawnHazard(sim, this._rng() < 0.65 ? 'lava_geyser' : 'storm_lightning', null, eventsOut);
        this.nextHazardTick = tick + Math.round((540 + this._rng() * 320) * accel);
      } else if (this.zoneId === 'cell_games') {
        this.spawnHazard(sim, 'spire_shockwave', null, eventsOut);
        this.nextHazardTick = tick + Math.round((780 + this._rng() * 360) * accel);
      } else if (this.zoneId === 'west_city') {
        this.spawnHazard(sim, this._rng() < 0.55 ? 'falling_debris' : 'conduit_surge', null, eventsOut);
        this.nextHazardTick = tick + Math.round((660 + this._rng() * 340) * accel);
      } else {
        this.nextHazardTick = tick + 240;
      }
    }

    // 3. Advance active hazards & evaluate fighter interactions (with 0.82x fair hurtbox!)
    const survivors = [];
    for (const h of this.activeHazards) {
      h.timerTicks++;
      if (h.phase === 'telegraph') {
        h.progress01 = clamp(h.timerTicks / Math.max(1, h.telegraphTicks), 0, 1);
        if (h.timerTicks >= h.telegraphTicks) {
          h.phase = 'active';
          h.timerTicks = 0;
          h.progress01 = 1.0;
          const evType = HAZARD_SPECS[h.kind]?.evType || 'hazard_lava_geyser';
          eventsOut.push({ type: evType, subkind: h.kind, phase: 'active', id: h.id, pos: { ...h.pos }, radius: h.radius, tick });
        }
        survivors.push(h);
        continue;
      }

      h.progress01 = clamp(1.0 - h.timerTicks / Math.max(1, h.activeTicks), 0, 1);
      for (const f of sim.fighters) {
        if (!f || f.hp <= 0 || f.state === 'ko') continue;
        const distXZ = Math.hypot(f.pos.x - h.pos.x, f.pos.z - h.pos.z);
        if (f.pos.y < h.pos.y - 1.5 || f.pos.y > h.pos.y + h.height) continue;

        if (h.kind === 'updraft') {
          if (distXZ <= h.radius) {
            f.isFlying = true;
            f.vel.y = Math.min(20.0, f.vel.y + 34.0 * dt);
            f.ki = Math.min(f.maxKi, f.ki + 0.18 * dt);
          }
          continue;
        }

        if (distXZ <= h.radius * 0.82 && f.invulnTicks <= 0 && !h.hitSlots.includes(f.slot)) {
          h.hitSlots.push(f.slot);
          const guarded = f.state === 'guard';
          const dmg = guarded ? Math.round(h.damage * 0.35) : h.damage;
          f.hp = Math.max(1, f.hp - dmg);
          f.lastDamagedAtTick = tick;
          if (!guarded) {
            const away = vNorm(vSub(f.pos, h.pos), v3(0, 1, 0));
            f.vel = vAdd(vScale(away, 16.0), v3(0, h.kind === 'lava_geyser' ? 22.0 : 9.0, 0));
            f.hitstunTicks = Math.max(f.hitstunTicks, 18);
            f.state = 'hitstun';
            f.hitstunClip = 'Hitstun_Launch';
            f.animClip = 'Hitstun_Launch';
            f.isFlying = true;
          }
          eventsOut.push({
            type: HAZARD_SPECS[h.kind]?.evType || 'hazard_lava_geyser',
            subkind: h.kind, phase: 'hit', id: h.id, victimSlot: f.slot, damage: dmg, guarded, pos: { ...f.pos }, hitstopMs: guarded ? 24 : 42, tick,
          });
        }
      }
      if (h.timerTicks < h.activeTicks) survivors.push(h);
    }
    this.activeHazards = survivors;
  }

  exportState() {
    return {
      zoneId: this.zoneId, rngState: this._rng.getState(),
      activeHazards: this.activeHazards.map((h) => ({ ...h, pos: { ...h.pos }, hitSlots: [...h.hitSlots] })),
      scorchedCrater: this.scorchedCrater, scorchedCraterPos: { ...this.scorchedCraterPos },
      gravityPulseActive: this.gravityPulseActive, gravityPulsePhase: this.gravityPulsePhase,
      gravityPulseTicks: this.gravityPulseTicks, nextGravityPulseTick: this.nextGravityPulseTick,
      nextHazardTick: this.nextHazardTick, hazardSeq: this.hazardSeq, bossEscalationLevel: this.bossEscalationLevel,
      westCityDevastated: this.westCityDevastated,
      crackedRingTiles: this.crackedRingTiles.map((t) => ({ ...t })),
    };
  }

  applyState(snap) {
    if (!snap) return;
    this.zoneId = snap.zoneId ?? this.zoneId;
    if (snap.rngState != null) this._rng.setState(snap.rngState);
    this.activeHazards = (snap.activeHazards || []).map((h) => ({ ...h, pos: { ...h.pos }, hitSlots: [...(h.hitSlots || [])] }));
    this.scorchedCrater = Boolean(snap.scorchedCrater);
    if (snap.scorchedCraterPos) this.scorchedCraterPos = { ...snap.scorchedCraterPos };
    this.gravityPulseActive = Boolean(snap.gravityPulseActive);
    this.gravityPulsePhase = snap.gravityPulsePhase || 'idle';
    this.gravityPulseTicks = snap.gravityPulseTicks || 0;
    this.nextGravityPulseTick = snap.nextGravityPulseTick ?? 1260;
    this.nextHazardTick = snap.nextHazardTick ?? 720;
    this.hazardSeq = snap.hazardSeq || 0;
    this.bossEscalationLevel = snap.bossEscalationLevel || 0;
    this.westCityDevastated = Boolean(snap.westCityDevastated);
    this.crackedRingTiles = (snap.crackedRingTiles || []).map((t) => ({ ...t }));
  }
}
