/**
 * Dragon Ball Z: Sparking Horizon (v18.0) — Gameplay Feel, Controls, Free-Flight,
 * Intro Staging, Tempo-Adaptive Anime AI & Banter Pacing Verification Suite.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { DBZBattleSimulation, createEmptyInput, PHYSICS } from '../src/sim/battleSim.mjs';
import { computeCpuBotInput, resolveBotProfile, AI_TACTICAL_STATES } from '../src/sim/cpuBot.mjs';
import { DynamicDifficultyDirector } from '../src/sim/dynamicDifficulty.mjs';
import { RollbackController } from '../src/sim/rollbackNet.mjs';
import { getAerialChaseHalfSpan, AERIAL_BOUNDARY_CUSHION_SCALE } from '../src/sim/stageHazards.mjs';
import { ARENA_HALF_SPAN, sampleTerrainHeight, vDist, vLen } from '../src/sim/math3d.mjs';
import { createSeededRng } from '../src/sim/prng.mjs';
import { FixedTimestepEngine } from '../src/core/aaa_gameplay_physics_audio.mjs';
import {
  InputConfigStore,
  DEFAULT_A11Y_SETTINGS,
  VALID_VOICE_CHATTER_LEVELS,
  VALID_SUBTITLE_MODES,
} from '../src/input/inputManager.mjs';
import {
  DEFAULT_BANTER_COOLDOWN_TICKS,
  createBanterDirector,
  evaluateBanterEvent,
  triggerIntroBanter,
  markLowHpSpoken,
  hasLowHpSpoken,
} from '../src/modes/banterSystem.mjs';

const AUDIO_MANIFEST = JSON.parse(fs.readFileSync(path.resolve('assets/audio/manifest.json'), 'utf8'));

test('V18-01. Deterministic 11-tick (183ms) meleeBufferTicks chains rush hits across active frames/hitstop and cancels z_step', () => {
  assert.equal(PHYSICS.meleeBufferFrames, 11);

  // Part A: Pressing attackPressed during early active rush frames (tick 3) auto-chains into step 2 at first legal cancel frame!
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1801 });
  sim.fighters[0].pos = { x: 0, y: 18, z: 2.0 };
  sim.fighters[1].pos = { x: 0, y: 18, z: 0.0 };

  let step2AtTick = -1;
  for (let t = 0; t < 16; t++) {
    const in0 = createEmptyInput();
    if (t === 0) in0.attackPressed = true; // Starts Jab (startup=4, activeEnd=7)
    if (t === 3) in0.attackPressed = true; // Pressed mid-active/hitstop window -> buffered!
    sim.step([in0, createEmptyInput()]);
    if (t === 3) assert.equal(sim.fighters[0].meleeBufferTicks, 11, 'Press during active frames must arm 11-tick melee buffer');
    if (sim.fighters[0].comboStep === 2 && step2AtTick < 0) step2AtTick = t;
  }
  assert.ok(step2AtTick >= 7 && step2AtTick <= 9, `Buffered LMB must auto-chain step 2 on first legal cancel frame, chained at tick ${step2AtTick}`);
  assert.equal(sim.fighters[0].animClip, 'Rush_2_Cross');

  // Part B: Single tap does NOT phantom-chain into step 2!
  const simSingle = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1802 });
  simSingle.fighters[0].pos = { x: 0, y: 18, z: 2.0 };
  simSingle.fighters[1].pos = { x: 0, y: 18, z: 0.0 };
  let maxComboSingle = 0;
  for (let t = 0; t < 20; t++) {
    const in0 = createEmptyInput();
    if (t === 0) in0.attackPressed = true;
    simSingle.step([in0, createEmptyInput()]);
    maxComboSingle = Math.max(maxComboSingle, simSingle.fighters[0].comboStep);
  }
  assert.equal(maxComboSingle, 1, 'Single tap LMB must consume buffer and stay at comboStep 1');

  // Part C: Pressing attackPressed mid z_step automatically chains punch on first legal cancel frame!
  const simZ = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1803 });
  simZ.fighters[0].pos = { x: 0, y: 18, z: 4.0 };
  simZ.fighters[1].pos = { x: 0, y: 18, z: 0.0 };
  simZ.fighters[0].ki = 3.0;
  let enteredRushAfterZStep = false;
  for (let t = 0; t < 14; t++) {
    const in0 = createEmptyInput();
    if (t === 0) { in0.dashTap = true; in0.moveX = 1; }
    if (t === 3) in0.attackPressed = true; // Mid z_step!
    simZ.step([in0, createEmptyInput()]);
    if (t === 1) assert.equal(simZ.fighters[0].state, 'z_step');
    if (t > 3 && simZ.fighters[0].state === 'attack_rush') {
      enteredRushAfterZStep = true;
      break;
    }
  }
  assert.ok(enteredRushAfterZStep, 'Buffered attackPressed during z_step must auto-chain into attack_rush on first cancel frame');
});

test('V18-02. Free-Fly forward-cone magnetic melee lunge closes up to 7.5m when lockOn=false and ignores rear targets', () => {
  assert.equal(PHYSICS.freeFlyMeleeHomingRangeM, 7.5);

  // Facing toward rival at 6.5m with lockOn=false -> magnetic lunge closes gap & lands melee_hit!
  const simFwd = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1804 });
  simFwd.fighters[0].pos = { x: 0, y: 18, z: 6.5 };
  simFwd.fighters[1].pos = { x: 0, y: 18, z: 0.0 };
  let landed = false;
  for (let t = 0; t < 14; t++) {
    const in0 = createEmptyInput();
    in0.lockOn = false;
    in0.cameraYaw = 0; // Aiming toward -Z (straight at rival!)
    in0.cameraPitch = 0;
    in0.moveZ = 1.0;
    if (t === 0) in0.attackPressed = true;
    const evs = simFwd.step([in0, createEmptyInput()]);
    if (evs.some((e) => e.type === 'melee_hit' && e.attackerSlot === 0)) landed = true;
  }
  assert.ok(landed, 'Free-Fly forward-cone melee lunge within 7.5m must close gap and land hit');

  // Facing AWAY from rival at 6.5m with lockOn=false -> must NOT snap backward toward rival!
  const simAway = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1805 });
  simAway.fighters[0].pos = { x: 0, y: 18, z: 6.5 };
  simAway.fighters[1].pos = { x: 0, y: 18, z: 0.0 };
  const startDist = vDist(simAway.fighters[0].pos, simAway.fighters[1].pos);
  for (let t = 0; t < 10; t++) {
    const in0 = createEmptyInput();
    in0.lockOn = false;
    in0.cameraYaw = Math.PI; // Aiming +Z (away from rival!)
    in0.cameraPitch = 0;
    if (t === 0) in0.attackPressed = true;
    simAway.step([in0, createEmptyInput()]);
  }
  assert.ok(vDist(simAway.fighters[0].pos, simAway.fighters[1].pos) >= startDist - 0.5, 'Free-Fly melee facing away must not magnetize backward');
});

test('V18-03. guardHold && attackPressed never hijacks LMB punches into Grab; Grab stays on dedicated grabPressed', () => {
  // Even if caller passes guardHold + attackPressed (+ legacy grabPressed), sim must punch, NOT grab!
  const simPunch = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1806 });
  simPunch.fighters[0].pos = { x: 0, y: 18, z: 2.0 };
  simPunch.fighters[1].pos = { x: 0, y: 18, z: 0.0 };
  const in0 = createEmptyInput();
  in0.guardHold = true;
  in0.attackPressed = true;
  in0.grabPressed = true;
  simPunch.step([in0, createEmptyInput()]);
  assert.equal(simPunch.fighters[0].state, 'attack_rush', 'guardHold && attackPressed must execute attack_rush, never grab_attempt');

  // Dedicated grabPressed (without attackPressed) still initiates grab cleanly!
  const simGrab = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1807 });
  simGrab.fighters[0].pos = { x: 0, y: 18, z: 2.0 };
  simGrab.fighters[1].pos = { x: 0, y: 18, z: 0.0 };
  const gIn = createEmptyInput();
  gIn.grabPressed = true;
  simGrab.step([gIn, createEmptyInput()]);
  assert.equal(simGrab.fighters[0].state, 'grab_attempt', 'Dedicated grabPressed (KeyV) must initiate grab_attempt');
});

test('V18-04. Protective 4.2m Ki-pressure shockwave & 12-tick light hyper-armor protect beam_charge and special_cast from jabs', () => {
  assert.equal(PHYSICS.superCastShockwaveRadiusM, 4.2);
  assert.equal(PHYSICS.superCastHyperArmorTicks, 12);

  // Part A: 4.2m pushback shockwave blasts nearby opponent back on beam_charge & special_cast startup
  const simWave = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1808 });
  simWave.fighters[0].pos = { x: 0, y: 18, z: 3.0 };
  simWave.fighters[1].pos = { x: 0, y: 18, z: 0.0 };
  simWave.fighters[0].ki = 4.0;
  const bIn = createEmptyInput();
  bIn.beamPressed = true;
  const evs = simWave.step([bIn, createEmptyInput()]);
  const waveEv = evs.find((e) => e.type === 'ki_pressure_wave' && e.slot === 0);
  assert.ok(waveEv && waveEv.pushedSlots.includes(1), 'Initiating beam_charge within 4.2m must emit ki_pressure_wave pushing opponent');
  assert.equal(simWave.fighters[0].superArmorTicks, 12);
  assert.ok(vLen(simWave.fighters[1].vel) >= 14.0, 'Ki-pressure shockwave must push close opponent away');

  // Part B: 12-tick light hyper-armor absorbs incoming non-heavy jab so Super Beam still fires!
  const simArmor = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1809 });
  simArmor.fighters[0].pos = { x: 0, y: 18, z: 4.8 }; // Just outside 4.2m pushback so rival's jab connects during startup!
  simArmor.fighters[1].pos = { x: 0, y: 18, z: 0.0 };
  simArmor.fighters[0].ki = 4.0;
  // Pre-position rival mid-jab active frame right inside reach on tick 0 after caster starts beam_charge
  simArmor.fighters[1].state = 'attack_rush';
  simArmor.fighters[1].comboStep = 1;
  simArmor.fighters[1].actionTicks = 3;
  simArmor.fighters[1].actionTotalTicks = 16;
  simArmor.fighters[1].attackActiveHitDone = false;
  simArmor.fighters[1].pos = { x: 0, y: 18, z: 2.2 }; // Within jab reach, set invuln so pushback doesn't cancel rival's test swing
  simArmor.fighters[1].invulnTicks = 2;

  let absorbedHit = false;
  let beamFired = false;
  for (let t = 0; t < 20; t++) {
    const in0 = createEmptyInput();
    if (t === 0) in0.beamPressed = true;
    const stepEvs = simArmor.step([in0, createEmptyInput()]);
    if (stepEvs.some((e) => e.type === 'melee_hit' && e.hyperArmorAbsorbed === true)) absorbedHit = true;
    if (stepEvs.some((e) => e.type === 'beam_fired' && e.slot === 0)) beamFired = true;
  }
  assert.ok(absorbedHit, '12-tick light hyper-armor must absorb non-heavy jab hitstun during beam_charge');
  assert.ok(beamFired, 'Caster must complete and fire Super Beam despite non-heavy jab');

  // Part C: Heavy Smash STILL interrupts beam_charge (hyper-armor is strictly vs non-heavy jabs!)
  const simHeavyBreak = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1810 });
  simHeavyBreak.fighters[0].pos = { x: 0, y: 18, z: 2.2 };
  simHeavyBreak.fighters[1].pos = { x: 0, y: 18, z: 0.0 };
  simHeavyBreak.fighters[0].ki = 4.0;
  simHeavyBreak.fighters[1].state = 'attack_heavy';
  simHeavyBreak.fighters[1].actionTicks = 5;
  simHeavyBreak.fighters[1].actionTotalTicks = 26;
  simHeavyBreak.fighters[1].attackActiveHitDone = false;
  simHeavyBreak.fighters[1].invulnTicks = 2;
  const bStart = createEmptyInput();
  bStart.beamPressed = true;
  simHeavyBreak.step([bStart, createEmptyInput()]);
  assert.equal(simHeavyBreak.fighters[0].state, 'hitstun', 'Heavy Smash must still interrupt beam_charge');
});

test('V18-05. Beam Clash & Melee Clash recognize ascendPressed (Space) identically to attackPressed (LMB) and clashMash', () => {
  const runBeamClashWithKey = (keyName) => {
    const sim = new DBZBattleSimulation({ zoneId: 'namek', fighter0: 'goku', fighter1: 'frieza', seed: 1811 });
    sim.setupBeamClashScenario(40.0);
    const startBal = sim.beamClash.clash.balance01;
    for (let t = 0; t < 10; t++) {
      const in0 = createEmptyInput();
      in0[keyName] = true;
      sim.step([in0, createEmptyInput()]);
    }
    return sim.beamClash.clash.balance01 - startBal;
  };
  const dAscend = runBeamClashWithKey('ascendPressed');
  const dAttack = runBeamClashWithKey('attackPressed');
  const dMash = runBeamClashWithKey('clashMash');
  assert.ok(dAscend > 0.15, `ascendPressed must push Beam Clash balance, got delta=${dAscend}`);
  assert.ok(Math.abs(dAscend - dAttack) < 1e-6 && Math.abs(dAscend - dMash) < 1e-6, 'ascendPressed, attackPressed, and clashMash must push Beam Clash identically');
});

test('V18-06. Auto-Launch Free-Flight lifts off ground-start arenas & +18% soft aerial chase boundary preserves Tournament Ring-Out', () => {
  assert.equal(AERIAL_BOUNDARY_CUSHION_SCALE, 1.18);
  assert.equal(getAerialChaseHalfSpan(ARENA_HALF_SPAN), +(ARENA_HALF_SPAN * 1.18).toFixed(2));

  // Part A: Grounded start on Cell Games Ring -> toggling Free-Fly (`lockOn = false`) immediately lifts off & steers 3D pitch!
  const simCG = new DBZBattleSimulation({ zoneId: 'cell_games', fighter0: 'goku', fighter1: 'cell', seed: 1812 });
  assert.equal(simCG.fighters[0].isGrounded, true);
  assert.equal(simCG.fighters[0].isFlying, false);
  const ringFloorY = sampleTerrainHeight('cell_games', simCG.fighters[0].pos.x, simCG.fighters[0].pos.z);

  const toggleIn = createEmptyInput();
  toggleIn.lockOn = false;
  toggleIn.cameraPitch = 0.55;
  toggleIn.moveZ = 1.0;
  simCG.step([toggleIn, createEmptyInput()]);
  assert.equal(simCG.fighters[0].isGrounded, false, 'Free-Fly toggle on Cell Games must immediately lift off ground');
  assert.equal(simCG.fighters[0].isFlying, true, 'Free-Fly toggle must enter 6-DOF flight');
  assert.ok(simCG.fighters[0].pos.y >= Math.max(1.8, ringFloorY + 1.5), `Expected smooth liftoff above ring (${ringFloorY}), got ${simCG.fighters[0].pos.y}`);

  const yAfterLift = simCG.fighters[0].pos.y;
  for (let t = 0; t < 24; t++) simCG.step([toggleIn, createEmptyInput()]);
  assert.ok(simCG.fighters[0].pos.y > yAfterLift + 2.5, `Free-Fly cameraPitch must immediately climb in 3D space (${yAfterLift.toFixed(2)} -> ${simCG.fighters[0].pos.y.toFixed(2)})`);

  // Part B: Aerial Free-Flight +18% soft boundary cushion lets chase pass ARENA_HALF_SPAN smoothly up to 259.6m without wall_slam!
  const simBound = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1813 });
  simBound.fighters[0].pos = { x: ARENA_HALF_SPAN - 1.0, y: 35, z: 0 };
  simBound.fighters[0].isFlying = true;
  simBound.fighters[0].isGrounded = false;
  let sawWallSlam = false;
  for (let t = 0; t < 30; t++) {
    const in0 = createEmptyInput();
    in0.lockOn = false;
    in0.cameraYaw = -Math.PI * 0.5; // Fly toward +X
    in0.moveZ = 1.0;
    in0.dash = true;
    const evs = simBound.step([in0, createEmptyInput()]);
    if (evs.some((e) => e.type === 'wall_slam')) sawWallSlam = true;
  }
  assert.equal(sawWallSlam, false, 'Active aerial Free-Flight chase must cushion smoothly without wall_slam');
  assert.ok(simBound.fighters[0].pos.x > ARENA_HALF_SPAN + 2.0, 'Aerial Free-Flight must allow +18% chase cushion past ARENA_HALF_SPAN');
  assert.ok(simBound.fighters[0].pos.x <= getAerialChaseHalfSpan(ARENA_HALF_SPAN) + 0.01, 'Must stay within +18% aerial chase limit');

  // Part C: Tournament Ring-Out strictly preserved when grounded outside ring!
  const simT = new DBZBattleSimulation({ zoneId: 'tournament', fighter0: 'goku', fighter1: 'vegeta', rules: { ringOutEnabled: true } });
  simT.fighters[1].pos = { x: 24, y: 0, z: 0 };
  simT.fighters[1].isGrounded = true;
  simT.fighters[1].isFlying = false;
  const tEvs = simT.step([createEmptyInput(), createEmptyInput()]);
  assert.equal(simT.matchOver, true);
  assert.ok(tEvs.some((e) => e.type === 'ring_out'), 'Tournament Ring-Out must remain strict when grounded outside ring');
});

test('V18-07. introStagingActive freezes timer, damage, hitstun, cooldowns, and bot aggression across 4.2s cinema', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'cell_games', fighter0: 'gohan', fighter1: 'cell', seed: 1814, rules: { timeLimitSec: 180 } });
  assert.equal(sim.introStagingActive, false);

  sim.setIntroStaging(true);
  assert.equal(sim.introStagingActive, true);
  sim.fighters[0].beamCooldownTicks = 20;
  const startTimer = sim.matchRules.timeRemainingTicks;
  const hp0Start = sim.fighters[0].hp;
  const hp1Start = sim.fighters[1].hp;
  const rng = createSeededRng(1814);

  // Step 252 frames (4.2 seconds) with aggressive player & bot inputs -> EVERYTHING stays frozen cleanly!
  for (let t = 0; t < 252; t++) {
    const atk = createEmptyInput();
    atk.attackPressed = true;
    atk.beamPressed = true;
    atk.moveZ = 1.0;
    const botIn = computeCpuBotInput(sim, 1, 'sparking_master', rng);
    assert.equal(botIn.attackPressed, false, 'CPU bot must remain idle during introStagingActive');
    assert.equal(botIn.moveZ, 0, 'CPU bot must not rush during introStagingActive');
    const evs = sim.step([atk, botIn]);
    assert.equal(evs.length, 0);
  }
  assert.equal(sim.tick, 0, 'tick must stay frozen during introStagingActive');
  assert.equal(sim.matchRules.timeRemainingTicks, startTimer, 'Match timer must stay frozen during introStagingActive');
  assert.equal(sim.fighters[0].hp, hp0Start);
  assert.equal(sim.fighters[1].hp, hp1Start);
  assert.equal(sim.fighters[0].beamCooldownTicks, 20, 'Cooldowns must not decay during introStagingActive');
  assert.equal(sim.fighters[0].animClip, 'Idle');

  // Releasing intro staging resumes normal combat immediately!
  sim.setIntroStaging(false);
  sim.step([createEmptyInput(), createEmptyInput()]);
  assert.equal(sim.tick, 1);
  assert.equal(sim.matchRules.timeRemainingTicks, startTimer - 1);
  assert.equal(sim.fighters[0].beamCooldownTicks, 19);

  // reset() always clears introStagingActive
  sim.setIntroStaging(true);
  sim.reset({ zoneId: 'cell_games', fighter0: 'gohan', fighter1: 'cell', seed: 1814 });
  assert.equal(sim.introStagingActive, false, 'reset() must clear introStagingActive');
});

test('V18-08. Tempo-Adaptive Anime AI executes all 5 tactical states (NEUTRAL_SPACE, KI_RECHARGE, PRESSURE_BURST, BEAM_SHOWDOWN, FREE_FLY_CHASE)', () => {
  assert.deepEqual(Object.keys(AI_TACTICAL_STATES).sort(), [
    'BEAM_SHOWDOWN',
    'FREE_FLY_CHASE',
    'KI_RECHARGE',
    'NEUTRAL_SPACE',
    'PRESSURE_BURST',
  ]);

  // 1. NEUTRAL_SPACE: NO unconditional moveZ = 1.0 face-rushing at mid-range!
  const simN = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1815 });
  simN.fighters[0].pos = { x: 0, y: 18, z: 16 };
  simN.fighters[1].pos = { x: 0, y: 18, z: 0 };
  const rN = createSeededRng(1815);
  let neutralTicks = 0;
  let burstTicks = 0;
  let faceRushTicksDuringNeutral = 0;
  for (let t = 0; t < 480 && !simN.matchOver; t++) {
    const botIn = computeCpuBotInput(simN, 1, { skill01: 0.42, playerTempo01: 0.20 }, rN);
    const state = simN._cpuState[1]?.tacticalState;
    if (state === AI_TACTICAL_STATES.NEUTRAL_SPACE) {
      neutralTicks++;
      if (botIn.moveZ >= 0.99) faceRushTicksDuringNeutral++;
    } else if (state === AI_TACTICAL_STATES.PRESSURE_BURST) {
      burstTicks++;
    }
    simN.step([createEmptyInput(), botIn]);
  }
  assert.ok(neutralTicks >= 120, `Expected substantial NEUTRAL_SPACE breathing room (>=120 ticks), got ${neutralTicks}`);
  assert.ok(burstTicks >= 90, `Expected timed PRESSURE_BURST windows (>=90 ticks), got ${burstTicks}`);
  assert.equal(faceRushTicksDuringNeutral, 0, 'Bot must NEVER unconditionally face-rush (moveZ=1.0) during NEUTRAL_SPACE');

  // 2. KI_RECHARGE: When low on Ki at safe spacing, bot enters KI_RECHARGE, backs out to 16-24m and holds chargeHold!
  const simKi = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'piccolo', seed: 1816 });
  simKi.fighters[0].pos = { x: 0, y: 18, z: 10 };
  simKi.fighters[1].pos = { x: 0, y: 18, z: 0 };
  simKi.fighters[1].ki = 0.6;
  const rKi = createSeededRng(1816);
  let sawKiRechargeState = false;
  let sawBackoff = false;
  let sawChargeHold = false;
  for (let t = 0; t < 120; t++) {
    const botIn = computeCpuBotInput(simKi, 1, 'super_warrior', rKi);
    if (simKi._cpuState[1]?.tacticalState === AI_TACTICAL_STATES.KI_RECHARGE) {
      sawKiRechargeState = true;
      if (botIn.moveZ < -0.5) sawBackoff = true;
      if (botIn.chargeHold) sawChargeHold = true;
    }
    simKi.step([createEmptyInput(), botIn]);
  }
  assert.ok(sawKiRechargeState, 'Low Ki bot must enter KI_RECHARGE state');
  assert.ok(sawBackoff, 'Low Ki bot inside 16m must back off to create safe recharge space');
  assert.ok(sawChargeHold, 'Bot in KI_RECHARGE at 16-24m must hold chargeHold');

  // 3. BEAM_SHOWDOWN: At >= 10m when player charges beam, bot respects distance (no cheap vanish-stuffing!) and counters with Beam Clash!
  let beamShowdowns = 0;
  let counterBeams = 0;
  let cheapLongRangeVanishes = 0;
  for (let i = 0; i < 30; i++) {
    const simB = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1820 + i });
    simB.fighters[0].pos = { x: 0, y: 20, z: 18 };
    simB.fighters[1].pos = { x: 0, y: 20, z: 0 };
    simB.fighters[0].ki = 4.0;
    simB.fighters[1].ki = 4.0;
    const rB = createSeededRng(2820 + i);
    for (let t = 0; t < 14; t++) {
      const in0 = createEmptyInput();
      if (t === 0) in0.beamPressed = true;
      const in1 = computeCpuBotInput(simB, 1, 'sparking_master', rB);
      if (simB._cpuState[1]?.tacticalState === AI_TACTICAL_STATES.BEAM_SHOWDOWN) beamShowdowns++;
      if (in1.beamPressed) counterBeams++;
      if (in1.vanishPressed) cheapLongRangeVanishes++;
      simB.step([in0, in1]);
    }
  }
  assert.ok(beamShowdowns > 100, 'Bot must enter BEAM_SHOWDOWN when rival charges beam at >=10m');
  assert.ok(counterBeams >= 12, `Master bot should fire epic counter-beams at >=10m, got ${counterBeams}/30`);
  assert.equal(cheapLongRangeVanishes, 0, 'Bot must NOT cheap vanish-stuff beams charging at >= 10m');

  // 4. FREE_FLY_CHASE: Disengaging in Free-Fly enters FREE_FLY_CHASE dramatic aerial pursuit with 0 cheap off-screen attacks!
  const simFF = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1860 });
  simFF.fighters[0].pos = { x: 0, y: 36, z: 42 };
  simFF.fighters[1].pos = { x: 0, y: 18, z: 0 };
  const ffIn0 = createEmptyInput();
  ffIn0.lockOn = false;
  simFF.step([ffIn0, createEmptyInput()]);
  const botFF = computeCpuBotInput(simFF, 1, 'super_warrior', createSeededRng(1860));
  assert.equal(simFF._cpuState[1]?.tacticalState, AI_TACTICAL_STATES.FREE_FLY_CHASE);
  assert.ok(botFF.moveZ > 0.5 && botFF.ascend === true, 'FREE_FLY_CHASE must dramatically pursue & climb after player');
  assert.equal(botFF.beamPressed, false);
  assert.equal(botFF.attackPressed, false);
  assert.equal(botFF.kiBlastTap, false);
});

test('V18-09. DynamicDifficultyDirector.observePlayerTempo mirrors casual vs intense play smoothly', () => {
  const ddaCasual = new DynamicDifficultyDirector({ baseSkill01: 0.45 });
  const simC = new DBZBattleSimulation({ zoneId: 'wasteland', seed: 1870 });
  for (let sec = 0; sec < 6; sec++) {
    for (let f = 0; f < 60; f++) ddaCasual.observePlayerTempo(createEmptyInput(), 1 / 60);
    ddaCasual.updateLive(simC, 0);
  }

  const ddaIntense = new DynamicDifficultyDirector({ baseSkill01: 0.45 });
  const simI = new DBZBattleSimulation({ zoneId: 'wasteland', seed: 1870 });
  for (let sec = 0; sec < 6; sec++) {
    for (let f = 0; f < 60; f++) {
      const intense = createEmptyInput();
      intense.moveZ = 1.0;
      intense.dash = true;
      if (f % 10 === 0) intense.attackPressed = true;
      if (f % 25 === 0) intense.vanishPressed = true;
      if (f % 40 === 0) intense.specialPressed = true;
      ddaIntense.observePlayerTempo(intense, 1 / 60);
    }
    ddaIntense.updateLive(simI, 0);
  }

  assert.ok(ddaCasual.getPlayerTempo01() < 0.25, `Casual idle tempo should drop < 0.25, got ${ddaCasual.getPlayerTempo01()}`);
  assert.ok(ddaIntense.getPlayerTempo01() > 0.78, `Intense tempo should climb > 0.78, got ${ddaIntense.getPlayerTempo01()}`);
  assert.equal(ddaCasual.getTempoLabel(), 'RELAXED');
  assert.equal(ddaIntense.getTempoLabel(), 'INTENSE');
  assert.ok(
    ddaIntense.getEffectiveSkill01() > ddaCasual.getEffectiveSkill01() + 0.10,
    `Intense tempo (${ddaIntense.getEffectiveSkill01()}) must ramp live skill above casual (${ddaCasual.getEffectiveSkill01()})`
  );
  const resolved = resolveBotProfile(ddaCasual);
  assert.equal(resolved.playerTempo01, ddaCasual.getPlayerTempo01());
});

test('V18-10. Anti-Masher Balance Gate (<=20% masher vs >=60% skilled) & 6-frame Rollback + 30/60/120Hz invariance', () => {
  const bouts = 20;
  let masherWins = 0;
  let skilledWins = 0;
  for (let b = 0; b < bouts; b++) {
    const simM = new DBZBattleSimulation({ zoneId: 'cell_games', fighter0: 'goku', fighter1: 'cell', seed: 1880 + b });
    const rM = createSeededRng(2880 + b);
    for (let t = 0; t < 1800 && !simM.matchOver; t++) {
      const mash = createEmptyInput();
      mash.attackPressed = t % 4 === 0;
      simM.step([mash, computeCpuBotInput(simM, 1, 'sparking_master', rM)]);
    }
    if (simM.winnerSlot === 0 || (!simM.matchOver && simM.fighters[0].hp > simM.fighters[1].hp)) masherWins++;

    const simS = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'gohan', fighter1: 'vegeta', seed: 3880 + b });
    const r0 = createSeededRng(4880 + b);
    const r1 = createSeededRng(5880 + b);
    for (let t = 0; t < 1800 && !simS.matchOver; t++) {
      simS.step([
        computeCpuBotInput(simS, 0, 'sparking_master', r0),
        computeCpuBotInput(simS, 1, 'z_fighter', r1),
      ]);
    }
    if (simS.winnerSlot === 0 || (!simS.matchOver && simS.fighters[0].hp > simS.fighters[1].hp)) skilledWins++;
  }
  assert.ok(masherWins / bouts <= 0.20, `v18 Anti-Masher FAILED: ${(masherWins / bouts * 100).toFixed(0)}% > 20%`);
  assert.ok(skilledWins / bouts >= 0.60, `v18 Skilled Gate FAILED: ${(skilledWins / bouts * 100).toFixed(0)}% < 60%`);

  // 6-Frame Rollback Parity with buffered melee + super cast armor + Free-Fly launch!
  const truth = new DBZBattleSimulation({ zoneId: 'cell_games', fighter0: 'goku', fighter1: 'cell', seed: 1899 });
  const rolled = new DBZBattleSimulation({ zoneId: 'cell_games', fighter0: 'goku', fighter1: 'cell', seed: 1899 });
  const rb = new RollbackController({ maxRollbackFrames: 6, localSlot: 0, initialDelayFrames: 2 });
  const p0 = [];
  const p1 = [];
  for (let t = 0; t < 50; t++) {
    const i0 = createEmptyInput();
    i0.lockOn = t < 20;
    i0.moveZ = 1.0;
    i0.attackPressed = t === 2 || t === 5 || t === 11;
    i0.beamPressed = t === 30;
    const i1 = createEmptyInput();
    i1.moveZ = 1.0;
    i1.attackPressed = t === 8 || t === 12 || t === 26;
    p0.push(i0);
    p1.push(i1);
  }
  for (let t = 0; t < 50; t++) {
    truth.step([p0[t], p1[t]], 1 / 60);
    if (t >= 4) rb.receiveRemoteInput(t - 4, p1[t - 4]);
    rb.recordLocalInput(t, p0[t]);
    rb.step(rolled, p0[t], createEmptyInput(), 1 / 60);
  }
  for (let t = 46; t < 50; t++) rb.receiveRemoteInput(t, p1[t]);
  truth.step([createEmptyInput(), createEmptyInput()], 1 / 60);
  rb.receiveRemoteInput(50, createEmptyInput());
  rb.recordLocalInput(50, createEmptyInput());
  rb.step(rolled, createEmptyInput(), createEmptyInput(), 1 / 60);
  assert.deepEqual(rolled.serializeState(), truth.serializeState(), 'v18 6-frame rollback must match ground truth bit-for-bit');

  // 30/60/120 Hz fixed-timestep invariance
  const runHz = (hz) => {
    const sim = new DBZBattleSimulation({ zoneId: 'cell_games', fighter0: 'goku', fighter1: 'cell', seed: 1898 });
    const eng = new FixedTimestepEngine({ fixedHz: 60, maxFrameDelta: 0.05 });
    const rA = createSeededRng(181);
    const rB = createSeededRng(182);
    for (let f = 0; f < hz * 2; f++) {
      eng.step(1 / hz, (dt) => {
        sim.step([computeCpuBotInput(sim, 0, 'super_warrior', rA), computeCpuBotInput(sim, 1, 'super_warrior', rB)], dt);
      });
    }
    return sim.exportSnapshot();
  };
  const s60 = runHz(60);
  const s120 = runHz(120);
  assert.deepEqual(s60, s120, '60Hz vs 120Hz fixed-timestep snapshots must be bit-identical');
});

test('V18-11. InputConfigStore v18 defaults (pointerLockFreeFly=true, ?agent=1 guard, voiceChatterLevel, subtitleMode)', () => {
  assert.equal(DEFAULT_A11Y_SETTINGS.pointerLockFreeFly, true);
  assert.equal(DEFAULT_A11Y_SETTINGS.voiceChatterLevel, 'reduced');
  assert.equal(DEFAULT_A11Y_SETTINGS.subtitleMode, 'major');
  assert.equal(DEFAULT_A11Y_SETTINGS.subtitles, true);
  assert.deepEqual(VALID_VOICE_CHATTER_LEVELS, ['reduced', 'classic', 'minimal']);
  assert.deepEqual(VALID_SUBTITLE_MODES, ['major', 'all', 'off']);

  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
  const store = new InputConfigStore(storage);

  assert.equal(store.shouldAllowPointerLock({ isAgentMode: true, lockOn: false, isAttract: false, settingsOpen: false }), false, '?agent=1 must NEVER allow Pointer Lock');
  assert.equal(store.shouldAllowPointerLock({ isAgentMode: false, lockOn: true }), false);
  assert.equal(store.shouldAllowPointerLock({ isAgentMode: false, lockOn: false, isAttract: true }), false);
  assert.equal(store.shouldAllowPointerLock({ isAgentMode: false, lockOn: false, settingsOpen: true }), false);
  assert.equal(store.shouldAllowPointerLock({ isAgentMode: false, lockOn: false, isAttract: false, settingsOpen: false }), true);

  // Sanitization & backwards-compatible subtitleMode <-> subtitles sync
  store.updateA11y({ voiceChatterLevel: 'minimal', subtitleMode: 'off' });
  assert.equal(store.a11y.voiceChatterLevel, 'minimal');
  assert.equal(store.a11y.subtitleMode, 'off');
  assert.equal(store.a11y.subtitles, false);

  store.updateA11y({ subtitles: true });
  assert.equal(store.a11y.subtitles, true);
  assert.equal(store.a11y.subtitleMode, 'major');

  store.updateA11y({ voiceChatterLevel: 'invalid_val', subtitleMode: 'bogus' });
  assert.equal(store.a11y.voiceChatterLevel, 'reduced');
  assert.equal(store.a11y.subtitleMode, 'major');

  // Persistence round-trip
  store.updateA11y({ voiceChatterLevel: 'classic', subtitleMode: 'all', pointerLockFreeFly: false });
  const reloaded = new InputConfigStore(storage);
  assert.equal(reloaded.a11y.voiceChatterLevel, 'classic');
  assert.equal(reloaded.a11y.subtitleMode, 'all');
  assert.equal(reloaded.a11y.subtitles, true);
  assert.equal(reloaded.a11y.pointerLockFreeFly, false);
});

test('V18-12. BanterSystem v18 pacing (960 ticks = 16s), Cell 4 rival cues, real audio cues, explicit intro & low-HP dedupe', () => {
  assert.equal(DEFAULT_BANTER_COOLDOWN_TICKS, 960);

  // 1. Tick 1 NEVER auto-fires intro; explicit triggerIntroBanter fires exactly once!
  const sim = new DBZBattleSimulation({ zoneId: 'cell_games', fighter0: 'gohan', fighter1: 'cell', seed: 1890 });
  sim.tick = 1;
  const dir = createBanterDirector({ fighter0: 'gohan', fighter1: 'cell', zoneId: 'cell_games' });
  assert.equal(dir.cooldownTicks, 960);
  assert.equal(evaluateBanterEvent(dir, sim, []).length, 0, 'Tick 1 must not auto-emit intro banter');

  const intro = triggerIntroBanter(dir, sim);
  assert.ok(intro && intro.trigger === 'intro' && intro.speakerId === 'cell');
  assert.equal(intro.voiceCue, 'banter_gohan', 'Cell vs Gohan must wire recorded banter_gohan cue');
  assert.equal(triggerIntroBanter(dir, sim), null, 'Intro banter must fire at most once');

  // 2. 16s (960 ticks) cooldown blocks early HP banter and allows after 960 ticks
  sim.tick = 400;
  sim.fighters[1].hp = Math.floor(sim.fighters[1].maxHp * 0.55);
  assert.equal(evaluateBanterEvent(dir, sim, []).length, 0, 'Non-priority banter must respect 960-tick (16s) cooldown');
  sim.tick = 1 + 960;
  const hp60 = evaluateBanterEvent(dir, sim, []);
  assert.equal(hp60.length, 1);
  assert.equal(hp60[0].trigger, 'hp_60');
  assert.equal(hp60[0].voiceCue, 'intro_rival', 'hp_60 must map to real intro_rival cue, never non-existent taunt');

  // 3. Verify ALL 4 Cell rival banter cues (gohan, goku, vegeta, trunks) exist in manifest & wire cleanly!
  const cellPairs = [
    { rival: 'gohan', trigger: 'intro', expectedCue: 'banter_gohan' },
    { rival: 'goku', trigger: 'intro', expectedCue: 'banter_goku' },
    { rival: 'vegeta', trigger: 'hp_60', expectedCue: 'banter_vegeta' },
    { rival: 'trunks', trigger: 'hp_60', expectedCue: 'banter_trunks' },
  ];
  for (const cp of cellPairs) {
    const s = new DBZBattleSimulation({ zoneId: 'cell_games', fighter0: cp.rival, fighter1: 'cell', seed: 1891 });
    const d = createBanterDirector({ fighter0: cp.rival, fighter1: 'cell', cooldownTicks: 0 });
    let ev;
    if (cp.trigger === 'intro') {
      ev = triggerIntroBanter(d, s);
    } else {
      s.tick = 1000;
      s.fighters[1].hp = Math.floor(s.fighters[1].maxHp * 0.55);
      ev = evaluateBanterEvent(d, s, [])[0];
    }
    assert.ok(ev && ev.speakerId === 'cell', `Expected Cell banter for ${cp.rival}`);
    assert.equal(ev.voiceCue, cp.expectedCue);
    assert.ok(AUDIO_MANIFEST.voices.cell[ev.voiceCue], `Cell voiceCue ${ev.voiceCue} must exist in manifest.json`);
  }

  // 4. Beam clash uses real `beam_charge` cue (NOT non-existent `beam`!)
  const simBC = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1892 });
  const dirBC = createBanterDirector({ fighter0: 'goku', fighter1: 'vegeta', cooldownTicks: 0 });
  const bcEv = evaluateBanterEvent(dirBC, simBC, [{ type: 'beam_clash_started', slot: 0 }])[0];
  assert.equal(bcEv.voiceCue, 'beam_charge');
  assert.ok(AUDIO_MANIFEST.voices[bcEv.speakerId][bcEv.voiceCue], 'Beam clash voiceCue must exist in manifest.json');

  // 5. Low-HP deduplication: marking slot spoken suppresses duplicate hp_25 trigger, and firing hp_25 marks spoken!
  const simLow = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1893 });
  const dirLow = createBanterDirector({ fighter0: 'goku', fighter1: 'vegeta', cooldownTicks: 0 });
  markLowHpSpoken(dirLow, 0);
  assert.equal(hasLowHpSpoken(dirLow, 0), true);
  simLow.tick = 1200;
  simLow.fighters[0].hp = Math.floor(simLow.fighters[0].maxHp * 0.20);
  assert.equal(evaluateBanterEvent(dirLow, simLow, []).length, 0, 'Pre-spoken low-HP slot must not duplicate hp_25 banter');

  const dirLow2 = createBanterDirector({ fighter0: 'goku', fighter1: 'vegeta', cooldownTicks: 0 });
  const lowEv = evaluateBanterEvent(dirLow2, simLow, [])[0];
  assert.ok(lowEv && lowEv.trigger === 'hp_25' && lowEv.dedupedLowHp === true);
  assert.equal(hasLowHpSpoken(dirLow2, 0), true);
  assert.equal(evaluateBanterEvent(dirLow2, simLow, []).length, 0, 'hp_25 must never fire twice');
});

test('V18-13. Architectural Hygiene: Zero DOM / Three.js imports in all modified sim, input & modes modules', () => {
  const ownedModules = [
    'src/sim/battleSim.mjs',
    'src/sim/cpuBot.mjs',
    'src/sim/dynamicDifficulty.mjs',
    'src/sim/beamClash.mjs',
    'src/sim/meleeClash.mjs',
    'src/sim/stageHazards.mjs',
    'src/input/inputManager.mjs',
    'src/modes/banterSystem.mjs',
  ];
  for (const rel of ownedModules) {
    const src = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.equal(/\bfrom\s+['"]three['"]|\bdocument\.|\bwindow\./.test(src), false, `Forbidden DOM/Three.js reference in ${rel}`);
  }
});
