/**
 * Dragon Ball Z: Sparking Horizon (v17.0 AAA Evolution) — Lane 1 Comprehensive Verification Suite.
 * Covers Perfect Cell, 6 Biomes, Sparking! Overdrive (14s), Multi-Tier Transformations,
 * Revenge Counter vs Super Perception, Dragon Homing Pursuit Chains, Dramatic Finishes,
 * Super Perfect Cell Raid Boss, 2P Co-Op Raid 3-Actor Determinism & 6-Frame Rollback,
 * 30/60/120 Hz Invariance, 7-Dragon-Ball Shenron Wish Altar, 12-Chapter Branching Saga DAG,
 * Rival Banter, and Zero-DOM / Module-Hygiene Contracts.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { DBZBattleSimulation, createEmptyInput } from '../src/sim/battleSim.mjs';
import { FIGHTERS_DATA, FIGHTER_IDS, ZONES_DATA, ZONE_IDS, getFighterDef, getFighterTransformTier } from '../src/sim/fightersData.mjs';
import {
  MAX_SKILL_STOCKS,
  SPARKING_DURATION_SEC,
  SPARKING_DURATION_TICKS,
  DRAMATIC_FINISH_DEFS,
  evaluateDramaticFinish,
} from '../src/sim/sparkingEconomy.mjs';
import { sampleTerrainHeight, sampleFloorOrWaterY, getWaterLevel, isInsideCellGamesRing, CELL_GAMES_RING_HALF, vDist, vLen } from '../src/sim/math3d.mjs';
import { RAID_BOSS_DEFS, getRaidBossDef } from '../src/sim/raidBoss.mjs';
import { computeCpuBotInput, computeDisconnectTakeoverInput } from '../src/sim/cpuBot.mjs';
import { RollbackController } from '../src/sim/rollbackNet.mjs';
import { FixedTimestepEngine } from '../src/core/aaa_gameplay_physics_audio.mjs';
import { createSeededRng } from '../src/sim/prng.mjs';
import {
  SHENRON_BALL_COUNT,
  SHENRON_WISHES,
  awardDragonBall,
  canSummonShenron,
  getAvailableWishes,
  summonShenronWish,
  saveShenronState,
  loadShenronState,
} from '../src/modes/shenronAltar.mjs';
import {
  CAMPAIGN_CHAPTERS,
  WHAT_IF_CHAPTERS,
  getAllCampaignChapters,
  getSagaTimelineGraph,
  isWhatIfChapterUnlocked,
} from '../src/modes/campaignData.mjs';
import {
  Z_SOUL_CATALOG,
  UNLOCKABLE_TECHNIQUES,
  UNLOCKABLE_FORMS,
  createDefaultProgression,
  loadProgressionV2,
  saveProgressionV2,
  grantShenronWish,
} from '../src/modes/progressionSystem.mjs';
import { createBanterDirector, evaluateBanterEvent, triggerIntroBanter } from '../src/modes/banterSystem.mjs';

const EMOJI_REGEX = /\p{Extended_Pictographic}/u;

test('V17-01. 7th Playable Fighter Perfect Cell contract & Multi-Tier transformTiers on all 7 fighters', () => {
  assert.equal(FIGHTER_IDS.length, 7);
  assert.ok(FIGHTER_IDS.includes('cell'));
  const cell = getFighterDef('cell');
  assert.equal(cell.name, 'PERFECT CELL');
  assert.equal(cell.awakenedName, 'SUPER PERFECT CELL');
  assert.equal(cell.modelPath, './assets/models/fighter_cell.glb');
  assert.equal(cell.portraitPath, './assets/ui/portrait_cell.png');
  assert.equal(cell.awakenedBeamName, 'SOLAR KAMEHAMEHA');
  assert.equal(cell.specialName, 'DEATH BEAM BARRAGE');
  assert.equal(cell.awakenedSpecialName, 'PERFECT BARRIER');
  assert.ok(cell.altCostumes.includes('CRIMSON BIO-CARAPACE'));
  assert.equal(cell.hasWings, true);

  for (const fid of FIGHTER_IDS) {
    const def = getFighterDef(fid);
    assert.ok(Array.isArray(def.transformTiers) && def.transformTiers.length === 3, `${fid} must define 3 transformTiers (0/1/2)`);
    const t0 = getFighterTransformTier(fid, 0);
    const t1 = getFighterTransformTier(fid, 1);
    const t2 = getFighterTransformTier(fid, 2);
    assert.ok(t1.dmgMult > t0.dmgMult && t2.dmgMult > t1.dmgMult, `${fid} tier dmgMult must scale strictly upward`);
    assert.ok(t1.speedMult > t0.speedMult && t2.speedMult > t1.speedMult, `${fid} tier speedMult must scale strictly upward`);
    assert.equal(t2.electricArcs, true, `${fid} Tier 2 must enable bio-electric arcs`);
  }
});

test('V17-02. 6-Arena ZONES_DATA & deterministic heightfields for Cell Games Ring and Ruined West City', () => {
  assert.deepEqual(ZONE_IDS, ['wasteland', 'namek', 'tournament', 'time_chamber', 'cell_games', 'west_city']);
  assert.ok(ZONES_DATA.cell_games && ZONES_DATA.west_city);
  assert.equal(CELL_GAMES_RING_HALF, 18.0);
  assert.equal(isInsideCellGamesRing(0, 0), true);
  assert.equal(isInsideCellGamesRing(17.5, -17.5), true);
  assert.equal(isInsideCellGamesRing(22.0, 0), false);
  assert.ok(Math.abs(sampleTerrainHeight('cell_games', 0, 0) - 2.4) < 0.05, 'Cell Games Ring slab must elevate to ~2.4m');
  assert.ok(sampleTerrainHeight('cell_games', 30, 0) < 1.8, 'Canyon floor outside Cell Games Ring must step down');
  assert.ok(sampleTerrainHeight('cell_games', 200, 0) > 15.0, 'Outer Cell Games canyon cliffs must rise high');
  assert.equal(getWaterLevel('cell_games'), -12.0);
  assert.equal(getWaterLevel('west_city'), -12.0);
  for (const z of ['cell_games', 'west_city']) {
    for (const [x, zz] of [[0, 0], [18, -18], [-45, 32], [110, -85]]) {
      assert.ok(Number.isFinite(sampleFloorOrWaterY(z, x, zz)), `${z} height must be finite at (${x},${zz})`);
    }
  }
});

test('V17-03. Perfect Cell Signature Specials: Death Beam Barrage (Base) & Perfect Barrier (Awakened)', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'cell_games', fighter0: 'cell', fighter1: 'gohan', seed: 1703 });
  sim.fighters[0].ki = 5.0;
  const spec = createEmptyInput();
  spec.specialPressed = true;
  const evBase = sim.step([spec, createEmptyInput()]);
  assert.ok(evBase.some((e) => e.type === 'special_fired' && e.fighterId === 'cell' && e.specialName === 'DEATH BEAM BARRAGE'));
  assert.equal(sim.kiProjectiles.filter((p) => p.ownerSlot === 0 && p.kind === 'death_beam').length, 3);

  // Awakened Tier 1 -> Perfect Barrier armored AoE burst + beams!
  sim.fighters[0].state = 'idle';
  sim.fighters[0].specialCooldownTicks = 0;
  sim.fighters[0].isAwakened = true;
  sim.fighters[0].transformTier = 1;
  sim.fighters[0].ki = 5.0;
  sim.fighters[0].pos = { x: 0, y: 12, z: 4.0 };
  sim.fighters[1].pos = { x: 0, y: 12, z: 0.0 };
  const hpBefore = sim.fighters[1].hp;
  const evAwk = sim.step([spec, createEmptyInput()]);
  assert.ok(evAwk.some((e) => e.type === 'special_fired' && e.specialName === 'PERFECT BARRIER'));
  assert.ok(evAwk.some((e) => e.type === 'special_exploded' && e.kind === 'perfect_barrier'));
  assert.ok(sim.fighters[1].hp < hpBefore, 'Perfect Barrier must damage nearby enemy');
  assert.ok(sim.fighters[0].invulnTicks >= 15, 'Perfect Barrier must grant armored invuln frames');
});

test('V17-04. Sparking! Overdrive Mode: overcharge past 100% + 1 Stock -> 14s surge, infinite rush & guard-breaking heavy', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'cell_games', fighter0: 'goku', fighter1: 'cell', seed: 1704 });
  const f0 = sim.fighters[0];
  f0.ki = f0.maxKi;
  f0.skillStocks = 2;

  let ignitedEv = null;
  for (let t = 0; t < 40 && !ignitedEv; t++) {
    const inp = createEmptyInput();
    inp.chargeHold = true;
    const evs = sim.step([inp, createEmptyInput()]);
    ignitedEv = evs.find((e) => e.type === 'sparking_ignite' && e.slot === 0) || null;
  }
  assert.ok(ignitedEv, 'Overcharging past 100% Ki with >=1 Skill Stock must emit sparking_ignite');
  assert.equal(ignitedEv.durationSec, SPARKING_DURATION_SEC);
  assert.equal(f0.sparkingActive, true);
  assert.equal(f0.sparkingMode, true);
  assert.ok(f0.sparkingTicks >= SPARKING_DURATION_TICKS - 2);
  assert.ok(f0.sparkingTimerSec > 13.5);
  assert.equal(f0.skillStocks, 1, 'Sparking! Overdrive ignition must spend 1 Skill Stock');

  // Guard-breaking uncharged heavy smash during Sparking! Mode (after defender's initial 15f Just-Guard window expires!)
  f0.pos = { x: 0, y: 16, z: 2.0 };
  sim.fighters[1].pos = { x: 0, y: 16, z: 0.0 };
  for (let w = 0; w < 20; w++) {
    const holdG = createEmptyInput();
    holdG.guardHold = true;
    sim.step([createEmptyInput(), holdG]);
  }
  let guardCrushed = false;
  for (let t = 0; t < 24; t++) {
    const in0 = createEmptyInput();
    const in1 = createEmptyInput();
    in1.guardHold = true;
    if (t === 0) { in0.heavyHold = true; in0.heavyRelease = true; }
    const evs = sim.step([in0, in1]);
    if (evs.some((e) => e.type === 'melee_hit' && e.guardCrush)) guardCrushed = true;
  }
  assert.ok(guardCrushed, 'Sparking! Overdrive must allow even fast heavy smashes to Guard Crush');

  // Infinite rush chain wrap (comboStep 5 -> 1) while Sparking! Active
  f0.state = 'attack_rush';
  f0.comboStep = 5;
  f0.actionTicks = 14;
  f0.actionTotalTicks = 24;
  f0.attackActiveHitDone = true;
  const atk = createEmptyInput();
  atk.attackPressed = true;
  sim.step([atk, createEmptyInput()]);
  assert.equal(f0.comboStep, 1, 'Sparking! Overdrive rush combo must wrap 5 -> 1 for infinite rush chains');
});

test('V17-05. Multi-Tier Transformation Ascension (Tier 0 -> 1 -> 2) spends Skill Stocks & emits transform_tier_up', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'cell_games', fighter0: 'gohan', fighter1: 'cell', seed: 1705 });
  const f0 = sim.fighters[0];
  f0.skillStocks = 4;
  assert.equal(f0.transformTier, 0);
  assert.equal(f0.maxTransformTier, 2);

  // Tier 0 -> Tier 1 (costs 1 Skill Stock)
  const tr = createEmptyInput();
  tr.transformPressed = true;
  const ev1 = sim.step([tr, createEmptyInput()]);
  const tUp1 = ev1.find((e) => e.type === 'transform_tier_up' && e.slot === 0);
  assert.ok(tUp1 && tUp1.fromTier === 0 && tUp1.toTier === 1);
  assert.equal(f0.transformTier, 1);
  assert.equal(f0.isAwakened, true);
  assert.equal(f0.skillStocks, 3);

  // Wait for transform recovery, then Tier 1 -> Tier 2 (SSJ2 Unleashed, costs 2 Skill Stocks)
  for (let t = 0; t < 38; t++) sim.step([createEmptyInput(), createEmptyInput()]);
  const ev2 = sim.step([tr, createEmptyInput()]);
  const tUp2 = ev2.find((e) => e.type === 'transform_tier_up' && e.slot === 0);
  assert.ok(tUp2 && tUp2.fromTier === 1 && tUp2.toTier === 2);
  assert.equal(tUp2.electricArcs, true);
  assert.equal(tUp2.beamName, 'FATHER-SON KAMEHAMEHA');
  assert.equal(f0.transformTier, 2);
  assert.equal(f0.skillStocks, 1);
});

test('V17-06. Revenge Counter sets revengeCounterActive and can be stuffed by Super Perception', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1706 });
  sim.fighters[0].pos = { x: 0, y: 18, z: 2.4 };
  sim.fighters[1].pos = { x: 0, y: 18, z: 0.0 };
  sim.fighters[0].hitstunTicks = 24;
  sim.fighters[0].state = 'hitstun';
  sim.fighters[0].skillStocks = 2;

  // Prime slot 1 in Super Perception stance first
  const pHold = createEmptyInput();
  pHold.perceptionHold = true;
  sim.step([createEmptyInput(), pHold]);
  assert.equal(sim.parryBuffer.slots[1].perceptionActive, true);

  // Slot 0 fires Revenge Counter into active Super Perception -> stuffed!
  const rc = createEmptyInput();
  rc.revengePressed = true;
  const evs = sim.step([rc, pHold]);
  const parry = evs.find((e) => e.type === 'super_perception_parry' && e.stuffedRevenge === true);
  assert.ok(parry, 'Active Super Perception must stuff Revenge Counter cleanly');
  assert.equal(sim.fighters[0].revengeCounterActive, false);
});

test('V17-07. Dragon Homing Pursuit Chains emit dragon_homing_chase & allow 3 chains during Sparking! Mode', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'gohan', fighter1: 'cell', seed: 1707 });
  const f0 = sim.fighters[0];
  const f1 = sim.fighters[1];
  f0.ki = 5.0;
  f0.sparkingActive = true;
  f0.sparkingMode = true;
  f0.sparkingTicks = 600;

  let chaseEvsCount = 0;
  for (let chain = 1; chain <= 3; chain++) {
    f0.state = 'idle';
    f0.pursuitTicks = 0;
    f0.pos = { x: 0, y: 26, z: 10 };
    f1.pos = { x: 0, y: 26, z: 0 };
    f0.pursuitWindowTicks = 36;
    f1.hitstunTicks = 28;
    f1.state = 'hitstun';
    const tap = createEmptyInput();
    tap.dashTap = true;
    const evs = sim.step([tap, createEmptyInput()]);
    const ev = evs.find((e) => e.type === 'dragon_homing_chase' && e.slot === 0);
    assert.ok(ev, `Sparking! chase #${chain} must emit dragon_homing_chase`);
    assert.equal(ev.chaseChainCount, chain);
    assert.equal(ev.sparkingBoosted, true);
    chaseEvsCount++;
  }
  assert.equal(chaseEvsCount, 3);
  assert.equal(f0.chaseChainCount, 3);
});

test('V17-08. Dramatic Finish evaluator & live KO emission for Gohan vs Cell (Cell Games) and Goku vs Frieza (Namek)', () => {
  assert.ok(DRAMATIC_FINISH_DEFS.length >= 7);
  const dfCheck = evaluateDramaticFinish(
    { slot: 0, fighterId: 'gohan', transformTier: 2, isAwakened: true, sparkingActive: true },
    { slot: 1, fighterId: 'cell' },
    'cell_games',
    'beam'
  );
  assert.ok(dfCheck && dfCheck.finishId === 'df_gohan_cell_ring');

  // Live match KO with Father-Son Kamehameha on Cell Games Ring -> emits dramatic_finish_start!
  const sim = new DBZBattleSimulation({ zoneId: 'cell_games', fighter0: 'gohan', fighter1: 'cell', seed: 1708 });
  sim.fighters[0].pos = { x: 0, y: 14, z: 10 };
  sim.fighters[1].pos = { x: 0, y: 14, z: 0 };
  sim.fighters[0].transformTier = 2;
  sim.fighters[0].isAwakened = true;
  sim.fighters[0].ki = 5.0;
  sim.fighters[1].hp = 40;
  let dfEv = null;
  for (let t = 0; t < 40 && !sim.matchOver; t++) {
    const in0 = createEmptyInput();
    if (t === 0) in0.beamPressed = true;
    const evs = sim.step([in0, createEmptyInput()]);
    const found = evs.find((e) => e.type === 'dramatic_finish_start');
    if (found) dfEv = found;
  }
  assert.equal(sim.matchOver, true);
  assert.ok(dfEv, 'SSJ2 Gohan finishing Perfect Cell with Super Beam on cell_games must emit dramatic_finish_start');
  assert.equal(dfEv.finishId, 'df_gohan_cell_ring');
  assert.equal(sim.dramaticFinish?.finishId, 'df_gohan_cell_ring');
});

test('V17-09. Cell Games Ring destructibles (spires + pedestals) and 16 shatterable marble tiles emit tile_shatter', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'cell_games', fighter0: 'gohan', fighter1: 'cell', seed: 1709 });
  assert.ok(sim.destruction.formations.length >= 25, 'Cell Games must spawn rich destructible spires and pedestals');
  assert.ok(sim.destruction.formations.some((f) => f.kind === 'cell_games_ring'));
  assert.ok(sim.destruction.formations.some((f) => f.kind === 'cell_games_spire'));
  assert.equal(sim.stageHazards.crackedRingTiles.length, 16, 'Cell Games Ring must have 16 shatterable marble tiles');

  const tile = sim.stageHazards.crackedRingTiles[0];
  const evs = [];
  sim.stageHazards.damageRingSlabs({ x: tile.x, z: tile.z }, 3.0, 110, evs, 15);
  assert.equal(tile.state, 'shattered');
  assert.ok(evs.some((e) => e.type === 'tile_shatter' && e.tileId === tile.id), 'Shattering Cell Games marble tile must emit tile_shatter');

  const haz = sim.stageHazards.spawnHazard(sim, 'spire_shockwave', { x: 0, z: 0 }, evs);
  assert.ok(haz && evs.some((e) => e.type === 'hazard_spire_shockwave'));
});

test('V17-10. Ruined West City destructible towers emit building_collapse + falling debris & electrical conduit hazards', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'west_city', fighter0: 'trunks', fighter1: 'cell', seed: 1710 });
  const tower = sim.destruction.formations.find((f) => f.kind === 'west_city_tower');
  assert.ok(tower, 'Ruined West City must spawn destructible west_city_tower formations');
  assert.ok(sim.destruction.formations.some((f) => f.kind === 'west_city_archway'));

  const evs = [];
  sim.destruction.shatterFormation(tower, { x: 0, y: 0.2, z: 1 }, 20, evs, 0);
  assert.ok(evs.some((e) => e.type === 'building_collapse' && e.formationId === tower.id), 'Shattering West City tower must emit building_collapse');

  const hEvs = [];
  sim.stageHazards.spawnHazard(sim, 'falling_debris', { x: 4, z: -4 }, hEvs);
  sim.stageHazards.spawnHazard(sim, 'conduit_surge', { x: -4, z: 4 }, hEvs);
  assert.ok(hEvs.some((e) => e.type === 'building_collapse' && e.subkind === 'falling_debris'));
  assert.ok(hEvs.some((e) => e.type === 'hazard_conduit_surge'));
  sim.stageHazards.triggerScorchedCrater(sim, { x: 0, y: 0, z: 0 }, hEvs);
  assert.equal(sim.stageHazards.westCityDevastated, true);
});

test('V17-11. 4th Raid Boss Super Perfect Cell: Phase 2 Cell Jr. Swarm (@66%) & Phase 3 Solar Kamehameha Cyan Clash (@33%)', () => {
  assert.ok(RAID_BOSS_DEFS.super_perfect_cell_raid);
  const def = getRaidBossDef('super_perfect_cell_raid');
  assert.equal(def.fighterId, 'cell');

  const sim = new DBZBattleSimulation({
    zoneId: 'cell_games',
    fighter0: 'gohan',
    fighter1: 'cell',
    seed: 1711,
    rules: { raidBossId: 'super_perfect_cell_raid' },
  });
  assert.equal(sim.raidBoss.active, true);
  assert.equal(sim.raidBoss.bossId, 'super_perfect_cell_raid');
  assert.equal(sim.fighters[1].isBoss, true);

  // Drop to <= 66% -> Phase 2 triggers Cell Jr. Swarm + marble shatter!
  sim.fighters[1].hp = Math.floor(sim.fighters[1].maxHp * 0.62);
  const evP2 = sim.step([createEmptyInput(), createEmptyInput()]);
  assert.equal(sim.raidBoss.phase, 2);
  assert.ok(evP2.some((e) => e.type === 'cell_jr_swarm'), 'Super Perfect Cell Phase 2 must emit cell_jr_swarm');
  assert.ok(sim.stageHazards.activeHazards.some((h) => h.kind === 'cell_jr_swarm'));

  // Drop to <= 33% -> Phase 3 ascends to Tier 2 Super Perfect + Cyan Solar Kamehameha telegraph!
  sim.fighters[1].hp = Math.floor(sim.fighters[1].maxHp * 0.28);
  const evP3 = sim.step([createEmptyInput(), createEmptyInput()]);
  assert.equal(sim.raidBoss.phase, 3);
  assert.equal(sim.fighters[1].transformTier, 2);
  assert.equal(sim.raidBoss.telegraphKind, 'cyan');
  assert.equal(sim.raidBoss.isCyanClashableActive(1), true);
  assert.ok(evP3.some((e) => e.type === 'solar_kamehameha_clash'), 'Super Perfect Cell Phase 3 must emit solar_kamehameha_clash');
});

test('V17-12. Perfect Cell adaptive_mimic AI & Anti-Masher Balance (<=20% masher vs >=60% skilled) on Cell Games Ring', () => {
  const bouts = 15;
  let masherWins = 0;
  let skilledWins = 0;
  for (let b = 0; b < bouts; b++) {
    const simM = new DBZBattleSimulation({ zoneId: 'cell_games', fighter0: 'gohan', fighter1: 'cell', seed: 1720 + b });
    const rM = createSeededRng(2720 + b);
    for (let t = 0; t < 1600 && !simM.matchOver; t++) {
      const mash = createEmptyInput();
      mash.attackPressed = t % 4 === 0;
      simM.step([mash, computeCpuBotInput(simM, 1, 'sparking_master', rM)]);
    }
    if (simM.winnerSlot === 0 || (!simM.matchOver && simM.fighters[0].hp > simM.fighters[1].hp)) masherWins++;

    const simS = new DBZBattleSimulation({ zoneId: 'west_city', fighter0: 'cell', fighter1: 'vegeta', seed: 3720 + b });
    const rA = createSeededRng(4720 + b);
    const rB = createSeededRng(5720 + b);
    for (let t = 0; t < 1600 && !simS.matchOver; t++) {
      simS.step([
        computeCpuBotInput(simS, 0, 'sparking_master', rA),
        computeCpuBotInput(simS, 1, 'z_fighter', rB),
      ]);
    }
    if (simS.winnerSlot === 0 || (!simS.matchOver && simS.fighters[0].hp > simS.fighters[1].hp)) skilledWins++;
  }
  assert.ok(masherWins / bouts <= 0.20, `Cell anti-masher failed: ${masherWins}/${bouts}`);
  assert.ok(skilledWins / bouts >= 0.60, `Cell skilled win rate failed: ${skilledWins}/${bouts}`);
});

test('V17-13. 2P Co-Op Raid 3-actor layout (P1 + P2 vs Super Perfect Cell Boss) & zero friendly fire', () => {
  const sim = new DBZBattleSimulation({
    mode: 'coop_raid',
    zoneId: 'cell_games',
    fighter0: 'goku',
    fighter1: 'gohan',
    raidBossId: 'super_perfect_cell_raid',
    seed: 1713,
  });
  assert.equal(sim.mode, 'coop_raid');
  assert.equal(sim.fighters.length, 3);
  assert.equal(sim.fighters[0].teamIndex, 0);
  assert.equal(sim.fighters[1].teamIndex, 0);
  assert.equal(sim.fighters[2].teamIndex, 1);
  assert.equal(sim.fighters[2].isBoss, true);
  assert.equal(sim.fighters[2].fighterId, 'cell');
  assert.equal(sim.raidBoss.slot, 2);

  // Place P1 & P2 right next to each other and attack + shoot Ki -> zero friendly fire!
  sim.fighters[0].pos = { x: 0, y: 12, z: 2.0 };
  sim.fighters[1].pos = { x: 0, y: 12, z: 0.0 };
  sim.fighters[2].pos = { x: 0, y: 12, z: -24.0 };
  const p0Hp = sim.fighters[0].hp;
  const p1Hp = sim.fighters[1].hp;
  for (let t = 0; t < 30; t++) {
    const in0 = createEmptyInput();
    const in1 = createEmptyInput();
    if (t === 0) { in0.attackPressed = true; in1.kiBlastTap = true; }
    sim.step([in0, in1, createEmptyInput()]);
  }
  assert.equal(sim.fighters[0].hp, p0Hp, 'P2 must never deal friendly-fire damage to P1');
  assert.equal(sim.fighters[1].hp, p1Hp, 'P1 must never deal friendly-fire damage to P2');
});

test('V17-14. 2P Co-Op Raid Cooperative Beam Clash Assist vs Super Perfect Cell Solar Kamehameha', () => {
  const sim = new DBZBattleSimulation({
    mode: 'coop_raid',
    zoneId: 'cell_games',
    fighter0: 'gohan',
    fighter1: 'goku',
    raidBossId: 'super_perfect_cell_raid',
    seed: 1714,
  });
  sim.fighters[0].pos = { x: -12, y: 24, z: 12 };
  sim.fighters[1].pos = { x: 12, y: 24, z: 12 };
  sim.fighters[2].pos = { x: 0, y: 24, z: -12 };
  sim.fighters[0].ki = 5.0;
  sim.fighters[2].ki = 5.0;

  let sawSolarClash = false;
  let clashWinner = -1;
  for (let t = 0; t < 240; t++) {
    const in0 = createEmptyInput();
    const in1 = createEmptyInput();
    const in2 = createEmptyInput();
    if (t === 0) { in0.beamPressed = true; in2.beamPressed = true; }
    if (sim.beamClash.clash.active) {
      // P2 assists P1 during the beam clash!
      in1.clashMash = t % 2 === 0;
      in0.clashMash = t % 3 === 0;
      in2.clashMash = t % 9 === 0;
    }
    const evs = sim.step([in0, in1, in2]);
    if (evs.some((e) => e.type === 'solar_kamehameha_clash')) sawSolarClash = true;
    const res = evs.find((e) => e.type === 'beam_clash_resolved');
    if (res) { clashWinner = res.winnerSlot; break; }
  }
  assert.ok(sawSolarClash, 'Clashing with Super Perfect Cell in Co-Op Raid must emit solar_kamehameha_clash');
  assert.equal(clashWinner, 0, 'Co-Op allied P1+P2 assist mash must win the Solar Kamehameha Beam Clash');
});

test('V17-15. 2P Co-Op Raid Win/Loss rules: single downed ally continues raid; Boss KO wins for Team 0', () => {
  const sim = new DBZBattleSimulation({
    mode: 'coop_raid',
    zoneId: 'cell_games',
    fighter0: 'goku',
    fighter1: 'gohan',
    raidBossId: 'super_perfect_cell_raid',
    seed: 1715,
  });
  // Down P2 alone -> match must continue!
  sim.fighters[1].hp = 0;
  sim.step([createEmptyInput(), createEmptyInput(), createEmptyInput()]);
  assert.equal(sim.matchOver, false, 'Raid must continue while at least one player survives');
  assert.equal(sim.fighters[1].state, 'ko');

  // Now KO Boss -> Team 0 wins!
  sim.fighters[2].hp = 0;
  const evs = sim.step([createEmptyInput(), createEmptyInput(), createEmptyInput()]);
  assert.equal(sim.matchOver, true);
  assert.equal(sim.winnerTeam, 0);
  assert.equal(sim.winnerSlot, 0);
  assert.ok(evs.some((e) => e.type === 'match_over' && e.winnerTeam === 0));

  // Separate check: both players down -> Boss (Team 1) wins!
  const simLoss = new DBZBattleSimulation({ mode: 'coop_raid', zoneId: 'west_city', fighter0: 'trunks', fighter1: 'vegeta', seed: 1716 });
  simLoss.fighters[0].hp = 0;
  simLoss.fighters[1].hp = 0;
  simLoss.step([createEmptyInput(), createEmptyInput(), createEmptyInput()]);
  assert.equal(simLoss.matchOver, true);
  assert.equal(simLoss.winnerTeam, 1);
  assert.equal(simLoss.winnerSlot, 2);
});

test('V17-16. step() multi-signature backwards compatibility: step([i0,i1], dt) === step(dt, [i0,i1]) === step(dt, i0, i1)', () => {
  const simA = new DBZBattleSimulation({ zoneId: 'cell_games', fighter0: 'gohan', fighter1: 'cell', seed: 1716 });
  const simB = new DBZBattleSimulation({ zoneId: 'cell_games', fighter0: 'gohan', fighter1: 'cell', seed: 1716 });
  const simC = new DBZBattleSimulation({ zoneId: 'cell_games', fighter0: 'gohan', fighter1: 'cell', seed: 1716 });
  for (let t = 0; t < 45; t++) {
    const i0 = createEmptyInput();
    const i1 = createEmptyInput();
    i0.moveZ = 1; i0.attackPressed = t % 8 === 0;
    i1.moveX = 0.6; i1.kiBlastTap = t % 15 === 0;
    simA.step([i0, i1], 1 / 60);
    simB.step(1 / 60, [i0, i1]);
    simC.step(1 / 60, i0, i1);
  }
  assert.deepEqual(simA.serializeState(), simB.serializeState());
  assert.deepEqual(simA.serializeState(), simC.serializeState());
});

test('V17-17. Lossless serializeState() / deserializeState() round-trip bit-identical for 2-actor PvP & 3-actor Co-Op Raid', () => {
  const sim = new DBZBattleSimulation({
    mode: 'coop_raid',
    zoneId: 'cell_games',
    fighter0: 'goku',
    fighter1: 'gohan',
    raidBossId: 'super_perfect_cell_raid',
    seed: 1717,
  });
  const r0 = createSeededRng(1701);
  const r1 = createSeededRng(1702);
  for (let t = 0; t < 50; t++) {
    sim.step([computeCpuBotInput(sim, 0, 'super_warrior', r0), computeCpuBotInput(sim, 1, 'super_warrior', r1)]);
  }
  const saved = sim.serializeState();
  assert.equal(saved.fighters.length, 3);
  assert.equal(saved.mode, 'coop_raid');

  const clone = new DBZBattleSimulation({ mode: 'coop_raid', zoneId: 'cell_games', seed: 9999 });
  assert.equal(clone.deserializeState(saved), true);
  assert.deepEqual(clone.serializeState(), saved);

  // Step both identically for 40 more ticks -> must stay bit-for-bit identical!
  for (let t = 0; t < 40; t++) {
    const i0 = createEmptyInput();
    const i1 = createEmptyInput();
    i0.moveZ = 1; i0.attackPressed = t % 7 === 0;
    i1.moveX = -0.5; i1.kiBlastTap = t % 12 === 0;
    sim.step([i0, i1]);
    clone.step([i0, i1]);
  }
  assert.deepEqual(clone.serializeState(), sim.serializeState());
});

test('V17-18. 2P Co-Op Raid 6-Frame Deterministic Rollback Parity across all 3 actors (P1, P2 & Raid Boss)', () => {
  const seed = 1718;
  const truth = new DBZBattleSimulation({ mode: 'coop_raid', zoneId: 'cell_games', fighter0: 'goku', fighter1: 'gohan', raidBossId: 'super_perfect_cell_raid', seed });
  const rolled = new DBZBattleSimulation({ mode: 'coop_raid', zoneId: 'cell_games', fighter0: 'goku', fighter1: 'gohan', raidBossId: 'super_perfect_cell_raid', seed });
  const rb = new RollbackController({ maxRollbackFrames: 6, localSlot: 0, initialDelayFrames: 2 });

  const p0Seq = [];
  const p1Seq = [];
  for (let t = 0; t < 48; t++) {
    const i0 = createEmptyInput();
    i0.moveZ = 1;
    i0.attackPressed = t % 9 === 0;
    i0.kiBlastTap = t === 20;
    const i1 = createEmptyInput();
    i1.moveZ = 1;
    i1.moveX = t > 18 ? 0.8 : -0.8;
    i1.dash = t >= 12 && t <= 22;
    i1.attackPressed = t === 16 || t === 32;
    p0Seq.push(i0);
    p1Seq.push(i1);
  }

  const LATENCY = 4;
  for (let t = 0; t < 48; t++) {
    truth.step([p0Seq[t], p1Seq[t]], 1 / 60);
    if (t >= LATENCY) rb.receiveRemoteInput(t - LATENCY, p1Seq[t - LATENCY]);
    rb.recordLocalInput(t, p0Seq[t]);
    rb.step(rolled, p0Seq[t], createEmptyInput(), 1 / 60);
  }
  for (let t = 48 - LATENCY; t < 48; t++) rb.receiveRemoteInput(t, p1Seq[t]);
  truth.step([createEmptyInput(), createEmptyInput()], 1 / 60);
  rb.receiveRemoteInput(48, createEmptyInput());
  rb.recordLocalInput(48, createEmptyInput());
  rb.step(rolled, createEmptyInput(), createEmptyInput(), 1 / 60);

  assert.ok(rb.getStats().rollbackCount >= 1, '2P Co-Op Raid must execute rollback on late remote P2 inputs');
  assert.deepEqual(rolled.exportSnapshot(), truth.exportSnapshot(), 'Rolled-back 3-actor Co-Op Raid must match ground truth bit-for-bit');
});

test('V17-19. Fixed-Timestep 30/60/120 Hz Invariance for Perfect Cell on Cell Games & Ruined West City', () => {
  const runAtHz = (hz, zoneId) => {
    const sim = new DBZBattleSimulation({ mode: 'coop_raid', zoneId, fighter0: 'gohan', fighter1: 'trunks', raidBossId: 'super_perfect_cell_raid', seed: 1719 });
    const eng = new FixedTimestepEngine({ fixedHz: 60, maxFrameDelta: 0.05 });
    const dtFrame = 1 / hz;
    const r0 = createSeededRng(701);
    const r1 = createSeededRng(702);
    for (let f = 0; f < hz * 2; f++) {
      eng.step(dtFrame, (dt) => {
        sim.step([computeCpuBotInput(sim, 0, 'super_warrior', r0), computeCpuBotInput(sim, 1, 'super_warrior', r1)], dt);
      });
    }
    return { tick: sim.tick, hp2: sim.fighters[2].hp, pos2: sim.fighters[2].pos };
  };
  for (const zone of ['cell_games', 'west_city']) {
    const a30 = runAtHz(30, zone);
    const a60 = runAtHz(60, zone);
    const a120 = runAtHz(120, zone);
    assert.ok(Math.abs(a30.tick - a60.tick) <= 1);
    assert.ok(Math.abs(a60.tick - a120.tick) <= 1);
    assert.equal(a60.hp2, a120.hp2);
    assert.ok(vDist(a60.pos2, a120.pos2) < 1e-2);
  }
});

test('V17-20. Persistent 7-Dragon-Ball Shenron Wish Altar earns balls, summons wishes & persists via ProgressionV2', () => {
  assert.equal(SHENRON_BALL_COUNT, 7);
  assert.equal(SHENRON_WISHES.length, 6);

  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
  const prog = createDefaultProgression();
  assert.equal(canSummonShenron(prog), false);

  // Earn 7 balls across S-Rank, Raid, Tournament, Online & Co-Op Raid!
  awardDragonBall(prog, 's_rank'); // 1
  awardDragonBall(prog, 'raid_clear'); // 2
  awardDragonBall(prog, 'tournament_win'); // 4
  awardDragonBall(prog, 'online_match'); // 5
  const finalEarn = awardDragonBall(prog, 'coop_raid_clear'); // 7
  assert.equal(finalEarn.totalHeld, 7);
  assert.equal(canSummonShenron(prog), true);

  // Overflow ball converts to +450 Zeni
  const zeniBefore = prog.zeni;
  const ov = awardDragonBall(prog, 'dramatic_finish');
  assert.equal(ov.overflowZeni, 450);
  assert.equal(prog.zeni, zeniBefore + 450);

  // Summon Shenron -> unlock Super Perfect Cell Alt
  const w1 = grantShenronWish(prog, 'wish_super_perfect_cell_alt');
  assert.equal(w1.ok, true);
  assert.equal(prog.shenron.collectedBalls.length, 0);
  assert.equal(prog.shenron.summonsCompleted, 1);
  assert.ok(prog.unlockedForms.includes('cell_crimson_carapace'));

  // Non-repeatable wish cannot be granted twice
  awardDragonBall(prog, 's_rank', 7);
  const dup = grantShenronWish(prog, 'wish_super_perfect_cell_alt');
  assert.equal(dup.ok, false);
  assert.equal(dup.reason, 'already_granted');

  // Grant Z-Soul Mastery Pack & Secret Boss Trial
  const wSoul = grantShenronWish(prog, 'wish_zsoul_pack');
  assert.equal(wSoul.ok, true);
  assert.equal(wSoul.rewardsApplied.unlockedSouls.length, 3);

  awardDragonBall(prog, 's_rank', 7);
  const wSecret = summonShenronWish(prog, 'wish_secret_boss_trial', { zSoulCatalog: Z_SOUL_CATALOG });
  assert.equal(wSecret.ok, true);
  assert.ok(prog.shenron.unlockedSecretTrials.includes('whatif_perfect_cell_finale'));

  // Persistence round-trip through ProgressionV2 + standalone Shenron save
  saveProgressionV2(prog, storage);
  saveShenronState(prog, storage);
  const loaded = loadProgressionV2(storage);
  assert.equal(loaded.shenron.summonsCompleted, 3);
  assert.ok(loaded.unlockedForms.includes('cell_crimson_carapace'));
  assert.equal(loadShenronState(storage).summonsCompleted, 3);
  assert.equal(getAvailableWishes(loaded).length, 6);
});

test('V17-21. 12-Chapter Branching Sparking! Saga DAG & Shenron Secret Trial unlock', () => {
  assert.equal(CAMPAIGN_CHAPTERS.length, 12);
  assert.ok(WHAT_IF_CHAPTERS.length >= 4);
  const ids = new Set(getAllCampaignChapters().map((c) => c.id));
  for (const ch of getAllCampaignChapters()) {
    assert.ok(ch.sagaNode && Number.isInteger(ch.sagaNode.col) && Number.isInteger(ch.sagaNode.row), `Missing sagaNode on ${ch.id}`);
    assert.ok(['canon', 'what_if', 'raid'].includes(ch.sagaNode.branchType), `Invalid branchType on ${ch.id}`);
    if (ch.sagaNode.parentId) assert.ok(ids.has(ch.sagaNode.parentId), `Dangling parentId ${ch.sagaNode.parentId} on ${ch.id}`);
    assert.ok(FIGHTER_IDS.includes(ch.playerFighter));
    assert.ok(FIGHTER_IDS.includes(ch.rivalFighter));
    assert.ok(ZONE_IDS.includes(ch.zoneId));
  }
  const ch12 = CAMPAIGN_CHAPTERS.find((c) => c.id === 'ch12_super_perfect_cell_finale');
  assert.equal(ch12.raidBossId, 'super_perfect_cell_raid');
  assert.equal(ch12.zoneId, 'cell_games');

  const prog = createDefaultProgression();
  const secretCh = WHAT_IF_CHAPTERS.find((c) => c.id === 'whatif_perfect_cell_finale');
  assert.equal(isWhatIfChapterUnlocked(secretCh, prog), false);
  awardDragonBall(prog, 's_rank', 7);
  grantShenronWish(prog, 'wish_secret_boss_trial');
  assert.equal(isWhatIfChapterUnlocked(secretCh, prog), true, 'Shenron Secret Boss Trial wish must unlock whatif_perfect_cell_finale');

  const graph = getSagaTimelineGraph(prog);
  assert.equal(graph.nodes.length, CAMPAIGN_CHAPTERS.length + WHAT_IF_CHAPTERS.length);
  assert.ok(graph.edges.length >= 14);
});

test('V17-22. Perfect Cell & Dramatic Finish Rival Banter emits clean zero-emoji lines', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'cell_games', fighter0: 'gohan', fighter1: 'cell', seed: 1722 });
  const dir = createBanterDirector({ fighter0: 'gohan', fighter1: 'cell', zoneId: 'cell_games', cooldownTicks: 0 });
  sim.tick = 1;
  assert.equal(evaluateBanterEvent(dir, sim, []).length, 0, 'Tick 1 must not auto-fire intro banter');
  const intro = triggerIntroBanter(dir, sim);
  assert.ok(intro);
  assert.equal(intro.trigger, 'intro');
  assert.equal(intro.voiceCue, 'banter_gohan');
  assert.ok(intro.line.toLowerCase().includes('cell games'));

  sim.tick = 120;
  const spark = evaluateBanterEvent(dir, sim, [{ type: 'sparking_ignite', slot: 0 }]);
  assert.equal(spark[0]?.trigger, 'sparking_ignite');

  sim.tick = 240;
  sim.matchOver = true;
  const df = evaluateBanterEvent(dir, sim, [{ type: 'dramatic_finish_start', winnerSlot: 0 }]);
  assert.equal(df[0]?.trigger, 'dramatic_finish');
  for (const b of [intro, spark[0], df[0]]) {
    assert.equal(EMOJI_REGEX.test(b.line), false, `Banter line must contain 0 emojis: ${b.line}`);
  }
});

test('V17-23. Full 7-Fighter x 6-Arena Simulation Matrix (42 bouts, 0 NaNs, active telemetry)', () => {
  for (let zi = 0; zi < ZONE_IDS.length; zi++) {
    const z = ZONE_IDS[zi];
    for (let fi = 0; fi < FIGHTER_IDS.length; fi++) {
      const f0 = FIGHTER_IDS[fi];
      const f1 = FIGHTER_IDS[(fi + 3) % FIGHTER_IDS.length];
      const sim = new DBZBattleSimulation({ zoneId: z, fighter0: f0, fighter1: f1, seed: 1730 + zi * 41 + fi * 13 });
      const r0 = createSeededRng(801 + fi);
      const r1 = createSeededRng(901 + zi);
      for (let t = 0; t < 90 && !sim.matchOver; t++) {
        sim.step([computeCpuBotInput(sim, 0, 'super_warrior', r0), computeCpuBotInput(sim, 1, 'super_warrior', r1)]);
      }
      assert.equal(sim.telemetry.nanDetected, false, `NaN detected in ${z} (${f0} vs ${f1})`);
      assert.ok(sim.telemetry.clipsPlayed.size >= 2);
    }
  }
});

test('V17-24. Co-Op Raid PEER_LEFT Disconnect Bot Backfill actively fights Boss slot 2 with 0 friendly fire', () => {
  const sim = new DBZBattleSimulation({
    mode: 'coop_raid',
    zoneId: 'west_city',
    fighter0: 'trunks',
    fighter1: 'vegeta',
    raidBossId: 'super_perfect_cell_raid',
    seed: 1724,
  });
  const startPos = { ...sim.fighters[1].pos };
  const rBackfill = createSeededRng(7724);
  for (let t = 0; t < 90; t++) {
    const botP2 = computeDisconnectTakeoverInput(sim, 1, 0.65, rBackfill);
    sim.step([createEmptyInput(), botP2]);
  }
  assert.equal(sim.telemetry.nanDetected, false);
  assert.ok(vDist(sim.fighters[1].pos, startPos) > 2.0, 'Backfill bot in Co-Op Raid must actively pursue and engage Boss');
  assert.equal(sim.fighters[0].hp, sim.fighters[0].maxHp, 'Backfill ally bot must never harm P1');
});

test('V17-25. Skill Stock 0..5 ceiling & exportSnapshot / applyAuthoritativeSnapshot v17 fields round-trip', () => {
  assert.equal(MAX_SKILL_STOCKS, 5);
  const host = new DBZBattleSimulation({ zoneId: 'cell_games', fighter0: 'cell', fighter1: 'gohan', seed: 1725 });
  host.fighters[0].skillStocks = 4;
  host.fighters[0].skillAccrual = 0.99;
  host.fighters[0].transformTier = 2;
  host.fighters[0].sparkingActive = true;
  host.fighters[0].sparkingMode = true;
  host.fighters[0].sparkingTicks = 420;
  for (let t = 0; t < 5; t++) host.step([createEmptyInput(), createEmptyInput()]);
  assert.equal(host.fighters[0].skillStocks, 5, 'Skill stocks must accrue up to cap 5');

  const snap = host.exportSnapshot();
  const client = new DBZBattleSimulation({ zoneId: 'cell_games', fighter0: 'cell', fighter1: 'gohan', seed: 1725 });
  client.applyAuthoritativeSnapshot(snap, 1.0);
  assert.equal(client.fighters[0].skillStocks, 5);
  assert.equal(client.fighters[0].transformTier, 2);
  assert.equal(client.fighters[0].sparkingActive, true);
  assert.ok(client.fighters[0].sparkingTimerSec > 6.5);
});

test('V17-26. Architectural Hygiene: Zero DOM/Three.js imports in Lane 1 modules & <= 350 lines on new modules', () => {
  const newMods = [
    { file: 'src/sim/sparkingEconomy.mjs', maxLines: 320 },
    { file: 'src/modes/shenronAltar.mjs', maxLines: 260 },
  ];
  for (const m of newMods) {
    const src = fs.readFileSync(path.resolve(m.file), 'utf8');
    const lineCount = src.split(/\r?\n/).length;
    assert.ok(lineCount <= m.maxLines, `${m.file} exceeded line budget: ${lineCount} > ${m.maxLines}`);
  }
  const pureFiles = [
    'src/sim/fightersData.mjs', 'src/sim/sparkingEconomy.mjs', 'src/sim/math3d.mjs',
    'src/sim/destruction.mjs', 'src/sim/stageHazards.mjs', 'src/sim/combatCounters.mjs',
    'src/sim/raidBoss.mjs', 'src/sim/cpuBot.mjs', 'src/sim/battleSim.mjs',
    'src/modes/shenronAltar.mjs', 'src/modes/campaignData.mjs', 'src/modes/banterSystem.mjs',
    'src/modes/progressionSystem.mjs',
  ];
  for (const pf of pureFiles) {
    const src = fs.readFileSync(path.resolve(pf), 'utf8');
    assert.equal(/\bfrom\s+['"]three['"]|document\.|window\./.test(src), false, `Forbidden DOM/Three.js ref in ${pf}`);
  }
  assert.equal(UNLOCKABLE_TECHNIQUES.length, 7);
  assert.equal(UNLOCKABLE_FORMS.length, 7);
});
