/**
 * Dragon Ball Z: Sparking Horizon (v16.0 Evolution) — Comprehensive Adversarial QA Suite.
 *
 * Covers every v16.0 gameplay, physics, boss, hazard, stakes, rollback netcode, banter,
 * AI anti-masher, comfort/accessibility, audio mix, and multiplayer failover invariant.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { DBZBattleSimulation, createEmptyInput, PHYSICS } from '../src/sim/battleSim.mjs';
import {
  JUST_GUARD_WINDOW_MS,
  WARD_BUFFER_MS,
  Z_VANISH_KI_COSTS,
  FINISHER_DIRS,
  DefensiveParryBuffer,
  getZVanishKiCost,
  canAffordZVanish,
  spendZVanishCost,
  computeDirectionalFinisherOutcome,
  tryTagComboSwitchCancel,
} from '../src/sim/combatCounters.mjs';
import { StageHazardSystem } from '../src/sim/stageHazards.mjs';
import {
  DRAGON_BALLS_FOR_SURGE,
  SHENRON_SURGE_DURATION_TICKS,
  SHENRON_BOUNTY_MULTIPLIER,
} from '../src/sim/dragonBallStakes.mjs';
import {
  RAID_BOSS_DEFS,
  STAGGER_BREAK_DURATION_TICKS,
  STAGGER_BREAK_DMG_MULT,
} from '../src/sim/raidBoss.mjs';
import {
  RollbackController,
  captureSimSnapshot,
  restoreSimSnapshot,
  computeAdaptiveInputDelay,
} from '../src/sim/rollbackNet.mjs';
import { computeCpuBotInput, computeDisconnectTakeoverInput } from '../src/sim/cpuBot.mjs';
import { createSeededRng } from '../src/sim/prng.mjs';
import { createBanterDirector, evaluateBanterEvent, triggerIntroBanter, DEFAULT_BANTER_COOLDOWN_TICKS } from '../src/modes/banterSystem.mjs';
import { CAMPAIGN_CHAPTERS, WHAT_IF_CHAPTERS, getUnlockedWhatIfChapters } from '../src/modes/campaignData.mjs';
import { SurvivalManager } from '../src/modes/survivalManager.mjs';
import {
  MASTERY_RANKS,
  getMasteryRank,
  createDefaultProgression,
  awardFighterMastery,
  getFighterMasteryRank,
} from '../src/modes/progressionSystem.mjs';
import { InputConfigStore, DEFAULT_A11Y_SETTINGS, VALID_COLORBLIND_MODES } from '../src/input/inputManager.mjs';
import { DBZAudioDirector, BASE_BUS_GAINS } from '../src/audio/dbzAudioDirector.mjs';
import { createMultiplayerAndPlaytestServer } from '../server/multiplayer_server.mjs';

const AUDIO_MANIFEST = JSON.parse(fs.readFileSync(path.resolve('assets/audio/manifest.json'), 'utf8'));
const EMOJI_REGEX = /\p{Extended_Pictographic}/u;

function makeMockAudioCtx() {
  let t = 0;
  const param = (v = 1) => ({ value: v, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
  const node = (ex = {}) => ({ connect() { return this; }, disconnect() {}, ...ex });
  return {
    get currentTime() { return t; },
    advance(s) { t += s; },
    sampleRate: 44100,
    state: 'running',
    destination: node(),
    createGain: () => node({ gain: param(1) }),
    createBiquadFilter: () => node({ type: 'lowpass', frequency: param(1000), Q: param(1), gain: param(0) }),
    createDynamicsCompressor: () => node({ threshold: param(-10), knee: param(12), ratio: param(8), attack: param(0.003), release: param(0.18) }),
    createWaveShaper: () => node({ curve: null, oversample: 'none' }),
    createStereoPanner: () => node({ pan: param(0) }),
    createPanner: () => node({ panningModel: 'HRTF', distanceModel: 'inverse', positionX: param(0), positionY: param(0), positionZ: param(0) }),
    createBufferSource: () => node({ buffer: null, loop: false, playbackRate: param(1), start() {}, stop() {} }),
  };
}

test('V16-01. Just-Guard / Super Perception (242ms parry + 104ms ward) parries melee, deflects beams, and respects unblockables', () => {
  assert.equal(JUST_GUARD_WINDOW_MS, 242);
  assert.equal(WARD_BUFFER_MS, 104);

  const pb = new DefensiveParryBuffer();
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1601 });
  const f0 = sim.fighters[0];
  const f1 = sim.fighters[1];
  f0.ki = 3.0;
  f1.ki = 3.0;

  // Rising edge guard opens 242ms parry window + 104ms ward buffer
  pb.stepSlot(0, f0, { guardHold: true, perceptionHold: false }, 1 / 60);
  assert.equal(pb.canJustGuard(0, f0), true);
  assert.equal(pb.isWardActive(0), true);
  assert.equal(pb.canJustGuard(0, f0, { unblockable: true }), false, 'Red unblockable attacks must bypass Just-Guard');

  // Consume melee parry: drains attacker Ki, stuns attacker, emits super_perception_parry
  const kiBeforeAttacker = f1.ki;
  const ev = pb.consumeParry(0, f0, f1, 'melee_parry');
  assert.equal(ev.type, 'super_perception_parry');
  assert.equal(ev.kind, 'melee_parry');
  assert.ok(f1.ki < kiBeforeAttacker, 'Melee Super Perception parry must drain attacker Ki');
  assert.ok(f1.hitstunTicks >= 18, 'Melee Super Perception parry must stun attacker for punish');

  // Live sim Super Perception melee parry integration
  const liveSim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1602 });
  liveSim.fighters[0].pos = { x: 0, y: 18, z: 2.0 };
  liveSim.fighters[1].pos = { x: 0, y: 18, z: 0.0 };
  liveSim.fighters[1].ki = 3.0;
  const hp1Before = liveSim.fighters[1].hp;
  let sawParry = false;
  for (let t = 0; t < 15; t++) {
    const in0 = createEmptyInput();
    const in1 = createEmptyInput();
    if (t === 0) in0.attackPressed = true;
    if (t === 1 || t === 2) in1.perceptionHold = true;
    const evs = liveSim.step([in0, in1]);
    if (evs.some((e) => e.type === 'super_perception_parry' && e.slot === 1)) sawParry = true;
  }
  assert.ok(sawParry, 'Live simulation must emit super_perception_parry on timed perceptionHold');
  assert.equal(liveSim.fighters[1].hp, hp1Before, 'Parrying defender must take zero melee damage');

  // Beam deflection via Super Perception stance
  const pbBeam = new DefensiveParryBuffer();
  f0.hitstunTicks = 0;
  f0.state = 'idle';
  f0.ki = 2.0;
  pbBeam.stepSlot(0, f0, { guardHold: false, perceptionHold: true }, 1 / 60);
  assert.equal(pbBeam.canDeflectBeam(0, f0, { piercesGuard: false }), true);
  assert.equal(pbBeam.canDeflectBeam(0, f0, { piercesGuard: true }), true);
  const bEv = pbBeam.consumeParry(0, f0, f1, 'beam_deflect');
  assert.equal(bEv.kind, 'beam_deflect');
});

test('V16-02. Directional Rush Finishers (Up-Launcher, Meteor Down-Slam, Forward Gut-Stun) & Z-Burst Flank + 3v3 Tag-Combo Switch', () => {
  const dir = { x: 0, y: 0, z: -1 };
  const upOut = computeDirectionalFinisherOutcome(FINISHER_DIRS.UP, dir);
  const downOut = computeDirectionalFinisherOutcome(FINISHER_DIRS.DOWN, dir);
  const fwdOut = computeDirectionalFinisherOutcome(FINISHER_DIRS.FORWARD, dir);
  assert.equal(upOut.kind, 'up_launcher');
  assert.ok(upOut.launchVec.y >= 28.0);
  assert.equal(downOut.kind, 'meteor_down_slam');
  assert.ok(downOut.launchVec.y <= -28.0);
  assert.equal(fwdOut.kind, 'forward_gut_stun');
  assert.equal(fwdOut.victimClip, 'Hitstun_Gut');
  assert.ok(fwdOut.baseHitstun >= 40);

  // Live 5th-hit directional Up-Launcher finisher in DBZBattleSimulation
  const simFin = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1603 });
  simFin.fighters[0].pos = { x: 0, y: 18, z: 2.0 };
  simFin.fighters[1].pos = { x: 0, y: 18, z: 0.0 };
  let sawUpFinisher = false;
  for (let t = 0; t < 100; t++) {
    const in0 = createEmptyInput();
    if (t % 9 === 0) in0.attackPressed = true;
    in0.finisherDir = FINISHER_DIRS.UP;
    const evs = simFin.step([in0, createEmptyInput()]);
    if (evs.some((e) => e.type === 'directional_finisher' && e.kind === 'up_launcher')) sawUpFinisher = true;
  }
  assert.ok(sawUpFinisher, '5-hit Rush with finisherDir=UP must emit directional_finisher up_launcher');

  // Z-Burst Dash flank spends 1.0 Ki, emits z_burst_flank, and flanks behind rival
  const simZ = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'trunks', fighter1: 'frieza', seed: 1604 });
  simZ.fighters[0].pos = { x: 0, y: 18, z: 12.0 };
  simZ.fighters[1].pos = { x: 0, y: 18, z: 0.0 };
  simZ.fighters[1].facingDir = { x: 0, y: 0, z: 1 };
  simZ.fighters[0].ki = 3.0;
  let sawZBurst = false;
  for (let t = 0; t < 24; t++) {
    const in0 = createEmptyInput();
    if (t === 0) in0.zBurstPressed = true;
    const evs = simZ.step([in0, createEmptyInput()]);
    if (evs.some((e) => e.type === 'z_burst_flank' && e.slot === 0)) sawZBurst = true;
  }
  assert.ok(sawZBurst, 'zBurstPressed must emit z_burst_flank');
  assert.ok(simZ.fighters[0].ki <= 2.1, 'Z-Burst Dash must spend 1.0 Ki');
  assert.ok(simZ.fighters[0].pos.z < 2.0, 'Z-Burst Dash must rapidly close & flank rival');

  // 3v3 Tag-Combo Switch cancel
  const simTag = new DBZBattleSimulation({
    zoneId: 'wasteland',
    team0: ['goku', 'trunks', 'gohan'],
    team1: ['vegeta', 'piccolo', 'frieza'],
    seed: 1605,
  });
  simTag.fighters[0].ki = 3.0;
  simTag.fighters[0].state = 'attack_rush';
  simTag.fighters[1].hitstunTicks = 15;
  const tagEvs = [];
  const switched = tryTagComboSwitchCancel(simTag, 0, 1, tagEvs);
  assert.equal(switched, true);
  assert.equal(simTag.fighters[0].fighterId, 'trunks');
  assert.ok(tagEvs.some((e) => e.type === 'tag_combo_switch' && e.toFighterId === 'trunks'));
});

test('V16-03. Escalating Z-Vanish Ki cost (0.50 -> 0.85 -> 1.25 -> 1.75) prevents infinite vanish chains', () => {
  assert.deepEqual([...Z_VANISH_KI_COSTS], [0.50, 0.85, 1.25, 1.75]);
  assert.equal(getZVanishKiCost(0), 0.50);
  assert.equal(getZVanishKiCost(1), 0.85);
  assert.equal(getZVanishKiCost(2), 1.25);
  assert.equal(getZVanishKiCost(3), 1.75);
  assert.equal(getZVanishKiCost(8), 1.75);

  const f = { ki: 3.0, skillStocks: 0 };
  const costs = [];
  for (let step = 0; step < 6; step++) {
    if (!canAffordZVanish(f, step)) break;
    costs.push(spendZVanishCost(f, step).kiCost);
  }
  // 0.50 + 0.85 + 1.25 = 2.60 (remaining 0.40 < 1.75 -> 4th vanish cleanly blocked!)
  assert.deepEqual(costs, [0.50, 0.85, 1.25]);
  assert.equal(canAffordZVanish(f, 3), false, 'Escalating Ki cost must stop infinite Z-Vanish loops');
});

test('V16-04. Interactive Stage Hazards across all 4 arenas (Wasteland, Namek, Tournament, Time Chamber)', () => {
  // 1. Wasteland rockslide + Ultimate scorchedCrater transition
  const simW = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1610 });
  const wEvs = [];
  simW.stageHazards.triggerScorchedCrater(simW, { x: 4, y: 0, z: -6 }, wEvs);
  assert.equal(simW.stageHazards.scorchedCrater, true);
  assert.ok(wEvs.some((e) => e.type === 'stage_scorched_crater'));
  const rock = simW.stageHazards.spawnHazard(simW, 'rockslide', { x: 0, z: 0 }, wEvs);
  assert.ok(rock && wEvs.some((e) => e.type === 'hazard_rockslide'));

  // 2. Namek volcanic lava geyser + storm lightning
  const simN = new DBZBattleSimulation({
    zoneId: 'namek',
    fighter0: 'goku',
    fighter1: 'frieza',
    seed: 1611,
    rules: { volcanicNamekForced: true },
  });
  const nEvs = [];
  simN.stageHazards.spawnHazard(simN, 'lava_geyser', { x: 2, z: 2 }, nEvs);
  assert.ok(nEvs.some((e) => e.type === 'hazard_lava_geyser'));

  // 3. Tournament destructible perimeter ring slabs
  const simT = new DBZBattleSimulation({ zoneId: 'tournament', fighter0: 'trunks', fighter1: 'gohan', seed: 1612 });
  assert.equal(simT.stageHazards.crackedRingTiles.length, 12);
  const firstSlab = simT.stageHazards.crackedRingTiles[0];
  const tEvs = [];
  simT.stageHazards.damageRingSlabs({ x: firstSlab.x, z: firstSlab.z }, 2.0, 50, tEvs, 10);
  assert.equal(firstSlab.state, 'cracked');
  simT.stageHazards.damageRingSlabs({ x: firstSlab.x, z: firstSlab.z }, 2.0, 60, tEvs, 12);
  assert.equal(firstSlab.state, 'shattered');
  assert.ok(tEvs.some((e) => e.kind === 'ring_slab_shattered'));

  // 4. Time Chamber gravity surge pulse (1.85x -> 4.0x)
  const simC = new DBZBattleSimulation({ zoneId: 'time_chamber', fighter0: 'gohan', fighter1: 'goku', seed: 1613, rules: { gravityMult: 1.85 } });
  assert.equal(simC.stageHazards.getEffectiveGravityMult(1.85), 1.85);
  const cEvs = [];
  simC.stageHazards.triggerGravityPulse(simC, cEvs, true);
  assert.equal(simC.stageHazards.gravityPulseActive, true);
  assert.equal(simC.stageHazards.getEffectiveGravityMult(1.85), 4.0);
  assert.ok(cEvs.some((e) => e.type === 'hazard_gravity_pulse' && e.gravityMult === 4.0));
});

test('V16-05. Mid-Match Dragon Ball Landmark Stakes & 3-Orb Shenron Surge (Max Ki, +2 Stocks, 1.35x Overdrive)', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1620 });
  sim.fighters[0].ki = 1.0;
  sim.fighters[0].skillStocks = 0;

  let pickups = 0;
  let surges = 0;
  for (let i = 0; i < DRAGON_BALLS_FOR_SURGE; i++) {
    const p = sim.fighters[0].pos;
    sim.dragonBalls.spawnOrbNow(sim, i + 1, { x: p.x, y: p.y + 1.0, z: p.z });
    const evs = sim.step([createEmptyInput(), createEmptyInput()]);
    pickups += evs.filter((e) => e.type === 'dragon_ball_pickup' && e.slot === 0).length;
    surges += evs.filter((e) => e.type === 'shenron_surge' && e.slot === 0).length;
  }

  assert.equal(pickups, 3, 'All 3 Dragon Balls must emit dragon_ball_pickup');
  assert.equal(surges, 1, 'Collecting 3 Dragon Balls must trigger Shenron Surge');
  assert.equal(sim.fighters[0].ki, sim.fighters[0].maxKi, 'Shenron Surge must grant instant Max Ki');
  assert.ok(sim.fighters[0].skillStocks >= 2, 'Shenron Surge must grant +2 Skill Stocks');
  assert.equal(sim.fighters[0].sparkingMode, true, 'Shenron Surge must activate Sparking! Overdrive');
  assert.ok(sim.dragonBalls.surgeTicks[0] >= SHENRON_SURGE_DURATION_TICKS - 5);
  assert.ok(sim.dragonBalls.getBountyMultiplier(0) >= SHENRON_BOUNTY_MULTIPLIER);
});

test('V16-06. 3-Phase Raid Boss (66%/33% transitions, Gold/Red Telegraphs, 4.5s 1.5x Stagger-Break Punish Window)', () => {
  assert.ok(RAID_BOSS_DEFS.emperor_frieza_raid);
  assert.ok(RAID_BOSS_DEFS.ascended_gohan_raid);
  assert.ok(RAID_BOSS_DEFS.saiyan_prince_raid);

  const sim = new DBZBattleSimulation({
    zoneId: 'namek',
    fighter0: 'goku',
    fighter1: 'frieza',
    seed: 1630,
    rules: { raidBossId: 'emperor_frieza_raid' },
  });
  assert.equal(sim.raidBoss.active, true);
  assert.equal(sim.raidBoss.phase, 1);
  assert.equal(sim.raidBoss.hasSuperArmor(1), true);
  assert.ok(sim.fighters[1].maxHp > 2000, 'Raid Boss must scale HP cleanly for 3-phase battle');

  // Telegraph gold -> red progression
  sim.raidBoss.startTelegraph(sim, 'red');
  assert.equal(sim.raidBoss.telegraphKind, 'red');

  // Stagger-Break depletes armor and opens 4.5s (270-tick) 1.5x damage window
  const breakEvs = [];
  const broke = sim.raidBoss.applyStaggerDamage(sim, sim.raidBoss.maxStaggerHp + 10, breakEvs);
  assert.equal(broke, true);
  assert.ok(breakEvs.some((e) => e.type === 'boss_stagger_break'));
  assert.equal(sim.raidBoss.hasSuperArmor(1), false);
  assert.equal(sim.raidBoss.staggeredTicks, STAGGER_BREAK_DURATION_TICKS);
  assert.equal(sim.raidBoss.getIncomingDamageMultiplier(1), STAGGER_BREAK_DMG_MULT);

  // Drop HP <= 66% -> Phase 2 + volcanic hazard escalation!
  sim.fighters[1].hp = Math.floor(sim.fighters[1].maxHp * 0.64);
  const p2Evs = sim.step([createEmptyInput(), createEmptyInput()]);
  assert.equal(sim.raidBoss.phase, 2);
  assert.equal(sim.fighters[1].isAwakened, true);
  assert.ok(p2Evs.some((e) => e.type === 'boss_phase_shift' && e.phase === 2));
  assert.equal(sim.matchRules.volcanicNamekActive, true, 'Namek Raid Boss Phase 2 must escalate Crumbling Namek');

  // Drop HP <= 33% -> Phase 3 + Sparking! overdrive
  sim.fighters[1].hp = Math.floor(sim.fighters[1].maxHp * 0.30);
  const p3Evs = sim.step([createEmptyInput(), createEmptyInput()]);
  assert.equal(sim.raidBoss.phase, 3);
  assert.ok(p3Evs.some((e) => e.type === 'boss_phase_shift' && e.phase === 3));
});

test('V16-07. Deterministic 6-Frame Rollback Re-Simulation matches Ground Truth Bit-for-Bit & Adaptive Input Delay', () => {
  assert.equal(computeAdaptiveInputDelay(20), 2);
  assert.equal(computeAdaptiveInputDelay(70), 3);
  assert.equal(computeAdaptiveInputDelay(130), 4);

  const seed = 1640;
  const truthSim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed });
  const rollSim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed });
  const rb = new RollbackController({ maxRollbackFrames: 6, localSlot: 0, initialDelayFrames: 2 });

  // Pre-generate 60 frames of deterministic inputs for Slot 0 and Slot 1
  const p0Script = [];
  const p1Script = [];
  for (let t = 0; t < 60; t++) {
    const i0 = createEmptyInput();
    i0.moveZ = t < 35 ? 1 : -0.5;
    i0.moveX = Math.sin(t * 0.2) > 0 ? 0.5 : -0.5;
    i0.attackPressed = t % 11 === 0;
    i0.kiBlastTap = t === 25;
    p0Script.push(i0);

    const i1 = createEmptyInput();
    i1.moveZ = 1;
    i1.dash = t >= 15 && t <= 28;
    i1.attackPressed = t === 22 || t === 38;
    i1.guardHold = t >= 30 && t <= 36;
    p1Script.push(i1);
  }

  // Step Ground Truth with immediate inputs; Step Rollback Sim with 4-frame delayed remote inputs!
  const REMOTE_LATENCY = 4;
  for (let t = 0; t < 60; t++) {
    truthSim.step([p0Script[t], p1Script[t]], 1 / 60);

    // Deliver remote input from (t - REMOTE_LATENCY) late!
    if (t >= REMOTE_LATENCY) {
      rb.receiveRemoteInput(t - REMOTE_LATENCY, p1Script[t - REMOTE_LATENCY]);
    }
    rb.recordLocalInput(t, p0Script[t]);
    rb.step(rollSim, p0Script[t], createEmptyInput(), 1 / 60);
  }
  // Deliver the final 4 remote inputs and step 1 confirmation tick so rollback catches up cleanly
  for (let t = 60 - REMOTE_LATENCY; t < 60; t++) {
    rb.receiveRemoteInput(t, p1Script[t]);
  }
  truthSim.step([createEmptyInput(), createEmptyInput()], 1 / 60);
  rb.receiveRemoteInput(60, createEmptyInput());
  rb.recordLocalInput(60, createEmptyInput());
  rb.step(rollSim, createEmptyInput(), createEmptyInput(), 1 / 60);

  const stats = rb.getStats();
  assert.ok(stats.rollbackCount >= 1, `Expected rollback re-simulations to execute, got ${stats.rollbackCount}`);
  assert.ok(stats.maxRollbackDepth <= 6, `Rollback depth must stay <= 6, got ${stats.maxRollbackDepth}`);

  const truthSnap = captureSimSnapshot(truthSim);
  const rollSnap = captureSimSnapshot(rollSim);
  assert.equal(rollSnap.tick, truthSnap.tick);
  assert.deepEqual(rollSnap.fighters[0].pos, truthSnap.fighters[0].pos);
  assert.deepEqual(rollSnap.fighters[1].pos, truthSnap.fighters[1].pos);
  assert.equal(rollSnap.fighters[0].hp, truthSnap.fighters[0].hp);
  assert.equal(rollSnap.fighters[1].hp, truthSnap.fighters[1].hp);
  assert.equal(rollSnap.fighters[0].ki, truthSnap.fighters[0].ki);
  assert.equal(rollSnap.fighters[1].ki, truthSnap.fighters[1].ki);

  // Verify snapshot restore round-trip
  const backup = captureSimSnapshot(truthSim);
  truthSim.step([p0Script[0], p1Script[0]], 1 / 60);
  restoreSimSnapshot(truthSim, backup);
  assert.equal(truthSim.tick, backup.tick);
  assert.deepEqual(captureSimSnapshot(truthSim).fighters[0].pos, backup.fighters[0].pos);
});

test('V16-08. Anti-Masher Balance (<= 20% masher vs >= 60% skilled) & Instant Disconnect AI Bot Backfill Takeover', () => {
  const bouts = 20;
  let masherWins = 0;
  let skilledWins = 0;

  for (let b = 0; b < bouts; b++) {
    const simM = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1650 + b });
    const rM = createSeededRng(2650 + b);
    for (let t = 0; t < 1800 && !simM.matchOver; t++) {
      const mash = createEmptyInput();
      mash.attackPressed = t % 4 === 0;
      simM.step([mash, computeCpuBotInput(simM, 1, 'sparking_master', rM)]);
    }
    if (simM.winnerSlot === 0 || (!simM.matchOver && simM.fighters[0].hp > simM.fighters[1].hp)) masherWins++;

    const simS = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'trunks', fighter1: 'frieza', seed: 3650 + b });
    const rA = createSeededRng(4650 + b);
    const rB = createSeededRng(5650 + b);
    for (let t = 0; t < 1800 && !simS.matchOver; t++) {
      simS.step([
        computeCpuBotInput(simS, 0, 'sparking_master', rA),
        computeCpuBotInput(simS, 1, 'z_fighter', rB),
      ]);
    }
    if (simS.winnerSlot === 0 || (!simS.matchOver && simS.fighters[0].hp > simS.fighters[1].hp)) skilledWins++;
  }

  const mashRate = masherWins / bouts;
  const skillRate = skilledWins / bouts;
  assert.ok(mashRate <= 0.20, `Anti-masher gate FAILED: masher win rate ${(mashRate * 100).toFixed(0)}% > 20%`);
  assert.ok(skillRate >= 0.60, `Skilled warrior gate FAILED: skilled win rate ${(skillRate * 100).toFixed(0)}% < 60%`);

  // Disconnect AI Bot Backfill produces active, finite combat inputs cleanly
  const simBot = new DBZBattleSimulation({ zoneId: 'namek', fighter0: 'goku', fighter1: 'vegeta', seed: 1659 });
  const rBot = createSeededRng(9911);
  const p1Start = { ...simBot.fighters[1].pos };
  for (let t = 0; t < 90; t++) {
    const botIn = computeDisconnectTakeoverInput(simBot, 1, 0.55, rBot);
    simBot.step([createEmptyInput(), botIn]);
  }
  const moved = Math.hypot(
    simBot.fighters[1].pos.x - p1Start.x,
    simBot.fighters[1].pos.y - p1Start.y,
    simBot.fighters[1].pos.z - p1Start.z
  );
  assert.equal(simBot.telemetry.nanDetected, false);
  assert.ok(moved > 1.0, `Disconnect AI Bot Backfill must actively move & fight (moved=${moved.toFixed(2)}m)`);
});

test('V16-09. Non-Blocking Rival Banter emits clean emoji-free dialogue across intro, HP thresholds, Awakening & Boss Phases', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'namek', fighter0: 'goku', fighter1: 'frieza', seed: 1660 });
  const dir = createBanterDirector({ fighter0: 'goku', fighter1: 'frieza', zoneId: 'namek' });

  sim.tick = 1;
  assert.equal(evaluateBanterEvent(dir, sim, []).length, 0, 'Tick 1 must not auto-fire intro banter');
  const introEv = triggerIntroBanter(dir, sim);
  assert.ok(introEv);
  assert.equal(introEv.type, 'banter_trigger');
  assert.equal(introEv.trigger, 'intro');
  assert.equal(EMOJI_REGEX.test(introEv.line), false, 'Banter must never contain emojis');

  assert.equal(DEFAULT_BANTER_COOLDOWN_TICKS, 960, 'v18 banter cooldown must be 960 ticks (16s)');
  sim.tick = 1 + DEFAULT_BANTER_COOLDOWN_TICKS;
  sim.fighters[1].hp = Math.floor(sim.fighters[1].maxHp * 0.55);
  const hp60Evs = evaluateBanterEvent(dir, sim, []);
  assert.equal(hp60Evs.length, 1);
  assert.equal(hp60Evs[0].trigger, 'hp_60');

  sim.tick = 20 + DEFAULT_BANTER_COOLDOWN_TICKS;
  const bossEvs = evaluateBanterEvent(dir, sim, [{ type: 'boss_phase_shift', phase: 2, slot: 1 }]);
  assert.equal(bossEvs.length, 1);
  assert.equal(bossEvs[0].trigger, 'boss_phase');
  assert.equal(EMOJI_REGEX.test(bossEvs[0].line), false);
});

test('V16-10. Comfort Settings, Physics Spec Sync (jumpImpulseMps=14.5), altCostume Propagation, Raid Chapters & Mastery Ranks', () => {
  assert.equal(PHYSICS.jumpImpulseMps, 14.5, 'jumpImpulseMps must match locked 14.5 spec');
  assert.equal(PHYSICS.hurtboxFairnessScale, 0.82);

  // Comfort Settings defaults & clamping + persistence (v18: Pointer Lock ON in live Free-Fly, strictly OFF in ?agent=1!)
  assert.equal(DEFAULT_A11Y_SETTINGS.pointerLockFreeFly, true, 'v18 Pointer Lock Free-Fly defaults ON for human play');
  assert.deepEqual(VALID_COLORBLIND_MODES, ['none', 'protanopia', 'deuteranopia', 'tritanopia']);

  const mem = new Map();
  const mockStore = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
  const inputCfg = new InputConfigStore(mockStore);
  assert.equal(inputCfg.shouldAllowPointerLock({ isAgentMode: true, lockOn: false }), false, '?agent=1 must strictly suppress Pointer Lock');
  assert.equal(inputCfg.shouldAllowPointerLock({ isAgentMode: false, lockOn: true }), false, 'Lock-On mode must suppress Pointer Lock');
  assert.equal(inputCfg.shouldAllowPointerLock({ isAgentMode: false, lockOn: false }), true, 'Human Free-Fly mode enables Pointer Lock by default');
  inputCfg.updateA11y({ baseFov: 99, reducedFlash: true, fogRelief: true, pointerLockFreeFly: true, colorblindMode: 'protanopia' });
  assert.equal(inputCfg.a11y.baseFov, 82, 'Base FOV must clamp cleanly to max 82');
  inputCfg.updateA11y({ baseFov: 40 });
  assert.equal(inputCfg.a11y.baseFov, 54, 'Base FOV must clamp cleanly to min 54');

  const reloaded = new InputConfigStore(mockStore);
  assert.equal(reloaded.a11y.baseFov, 54);
  assert.equal(reloaded.a11y.reducedFlash, true);
  assert.equal(reloaded.a11y.fogRelief, true);
  assert.equal(reloaded.a11y.pointerLockFreeFly, true);
  assert.equal(reloaded.a11y.colorblindMode, 'protanopia');

  // altCostume propagation in sim.reset()
  const simAlt = new DBZBattleSimulation({ zoneId: 'tournament', fighter0: 'trunks', fighter1: 'gohan', alt0: 1, alt1: 1 });
  assert.equal(simAlt.fighters[0].altCostume, 1);
  assert.equal(simAlt.fighters[1].altCostume, 1);

  // Campaign Raid Boss flags on Ch 5 & Ch 7 + What-If Sparking chapters
  assert.equal(CAMPAIGN_CHAPTERS[4].raidBossId, 'emperor_frieza_raid');
  assert.equal(CAMPAIGN_CHAPTERS[6].raidBossId, 'ascended_gohan_raid');
  assert.ok(WHAT_IF_CHAPTERS.length >= 2);
  const prog = createDefaultProgression();
  prog.campaignWhatIf = { ch5_crumbling_namek: true, ch7_time_chamber: true };
  assert.ok(getUnlockedWhatIfChapters(prog).length >= 1);

  // Survival Raid Boss every 3rd wave + altCostume preserved
  const surv = new SurvivalManager();
  surv.start({ playerFighterId: 'trunks', playerAltCostume: 1, seed: 77 });
  surv.recordWaveResult({ won: true, remainingHp: 800, grade: 'S', score: 9000 });
  const w3 = surv.recordWaveResult({ won: true, remainingHp: 800, grade: 'S', score: 9500 }).nextWave;
  assert.equal(w3.wave, 3);
  assert.equal(w3.isBossWave, true);
  assert.ok(w3.raidBossId, 'Every 3rd Survival wave must schedule a Raid Boss');
  assert.equal(w3.playerAltCostume, 1);

  // Mastery Ranks D -> Z-GOD
  assert.equal(MASTERY_RANKS[0].rank, 'D');
  assert.equal(MASTERY_RANKS[MASTERY_RANKS.length - 1].rank, 'Z-GOD');
  assert.equal(getMasteryRank(9001).rank, 'D');
  assert.equal(getMasteryRank(999999).rank, 'Z-GOD');
  awardFighterMastery(prog, 'goku', 2500);
  assert.ok(getFighterMasteryRank(prog, 'goku').xp >= 2500);
});

test('V16-11. Audio Studio v16.0 Rebalanced 5-Bus Gains (voice 0.72 / default 78%), De-Harsh EQ, 4-Zone Ambience & v16 SFX Keys', () => {
  assert.equal(BASE_BUS_GAINS.voices, 0.72);
  assert.equal(BASE_BUS_GAINS.sfx, 0.92);
  assert.equal(BASE_BUS_GAINS.music, 0.54);
  assert.equal(BASE_BUS_GAINS.ambience, 0.44);
  assert.equal(BASE_BUS_GAINS.ui, 0.60);

  const dir = new DBZAudioDirector();
  assert.equal(dir.userVolumes.voice, 0.78);
  dir.attachContext(makeMockAudioCtx());
  dir.registerMockBuffers(AUDIO_MANIFEST);
  assert.ok(dir.buses.voices.deharshFilter, 'Voices bus must have high-shelf de-harshing filter');

  for (const zone of ['wasteland', 'namek', 'tournament', 'time_chamber']) {
    assert.doesNotThrow(() => dir.setZoneAmbience(zone));
  }
  for (const key of [
    'super_perception_parry',
    'z_burst_flank',
    'hazard_lava_geyser',
    'hazard_rockslide',
    'hazard_gravity_pulse',
    'dragon_ball_pickup',
    'shenron_surge',
    'boss_phase_shift',
    'boss_stagger_break',
  ]) {
    const resolved = dir.resolveSfxKey(key);
    assert.ok(AUDIO_MANIFEST.sfx[resolved], `Missing v16 manifest audio for ${key} -> ${resolved}`);
  }
});

test('V16-12. Online Multiplayer Server PEER_LEFT Bot Backfill Signal & 3v3 Squad Handshake', async () => {
  const srv = createMultiplayerAndPlaytestServer({ port: 0, host: '127.0.0.1', workspace: process.cwd() });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();

  const waitMsg = (ws, pred, ms = 4000) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WS timeout')), ms);
      const fn = (ev) => {
        const m = JSON.parse(ev.data);
        if (pred(m)) {
          clearTimeout(timer);
          ws.removeEventListener('message', fn);
          resolve(m);
        }
      };
      ws.addEventListener('message', fn);
    });

  try {
    const ws0 = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const ws1 = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await Promise.all([
      new Promise((r) => ws0.addEventListener('open', r, { once: true })),
      new Promise((r) => ws1.addEventListener('open', r, { once: true })),
    ]);

    const createdP = waitMsg(ws0, (m) => m.type === 'ROOM_CREATED');
    ws0.send(JSON.stringify({ type: 'CREATE_ROOM', zoneId: 'namek', fighterId: 'goku', team: ['goku', 'trunks', 'gohan'] }));
    const created = await createdP;

    const r0P = waitMsg(ws0, (m) => m.type === 'MATCH_READY');
    const r1P = waitMsg(ws1, (m) => m.type === 'MATCH_READY');
    ws1.send(JSON.stringify({ type: 'JOIN_ROOM', roomCode: created.roomCode, fighterId: 'frieza', team: ['frieza', 'vegeta', 'piccolo'] }));
    const [r0, r1] = await Promise.all([r0P, r1P]);
    assert.deepEqual(r0.teams[0], ['goku', 'trunks', 'gohan']);
    assert.deepEqual(r1.teams[1], ['frieza', 'vegeta', 'piccolo']);

    // Closing peer 1 must immediately notify peer 0 with PEER_LEFT for AI Bot Backfill!
    const peerLeftP = waitMsg(ws0, (m) => m.type === 'PEER_LEFT');
    ws1.close();
    const peerLeft = await peerLeftP;
    assert.equal(peerLeft.roomCode, created.roomCode);

    ws0.close();
  } finally {
    srv.close();
  }
});
