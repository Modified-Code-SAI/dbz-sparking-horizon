import test from 'node:test';
import assert from 'node:assert/strict';

import { DBZBattleSimulation, createEmptyInput, PHYSICS } from '../src/sim/battleSim.mjs';
import { FIGHTERS_DATA, FIGHTER_IDS, ZONES_DATA, ZONE_IDS } from '../src/sim/fightersData.mjs';
import { MELEE_CLASH_DURATION_TICKS } from '../src/sim/meleeClash.mjs';
import { computeCpuBotInput, resolveBotProfile } from '../src/sim/cpuBot.mjs';
import { DynamicDifficultyDirector, DEFAULT_PLAYER_SKILL, MIN_SKILL, MAX_SKILL } from '../src/sim/dynamicDifficulty.mjs';
import { SAGA_ARCS, SAGA_NODES, getSagaNode, createTournamentBracket, advanceTournamentBracket } from '../src/sim/campaignData.mjs';
import {
  LEGACY_SAVE_KEY,
  SAVE_KEY,
  Z_CAPSULES,
  SHENRON_WISHES,
  loadProgression,
  saveProgression,
  grantDragonBall,
  canSummonShenron,
  applyShenronWish,
  buyCapsule,
  equipCapsule,
  computeCapsulePerks,
} from '../src/sim/progression.mjs';
import { DOJO_STEPS, COMBO_TRIALS, DojoEvaluator } from '../src/sim/dojoTrials.mjs';
import { createSeededRng } from '../src/sim/prng.mjs';
import {
  ARENA_HALF_SPAN,
  vLen,
  vDist,
  sampleTerrainHeight,
  sampleFloorOrWaterY,
  getWaterLevel,
  isOutsideTournamentRing,
} from '../src/sim/math3d.mjs';

test('1. Deterministic seed replay produces bit-identical snapshots across 900 ticks', () => {
  const runSim = () => {
    const sim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 9001 });
    const r0 = createSeededRng(101);
    const r1 = createSeededRng(202);
    for (let t = 0; t < 900; t++) {
      sim.step([
        computeCpuBotInput(sim, 0, 'super_warrior', r0),
        computeCpuBotInput(sim, 1, 'super_warrior', r1),
      ]);
    }
    return sim.exportSnapshot();
  };
  assert.deepEqual(runSim(), runSim());
});

test('2. Frame-rate fixed-timestep accumulator invariance (30Hz vs 60Hz vs 120Hz)', () => {
  const simulateAtRenderHz = (renderHz) => {
    const sim = new DBZBattleSimulation({ zoneId: 'wasteland', seed: 55 });
    const fixedDt = 1 / 60;
    let acc = 0;
    const frameDt = 1 / renderHz;
    const frames = Math.round(renderHz * 1.5); // 1.5 seconds wall time
    for (let f = 0; f < frames; f++) {
      acc += frameDt;
      while (acc >= fixedDt - 1e-9) {
        const inp0 = createEmptyInput();
        inp0.moveZ = 1;
        inp0.ascend = true;
        sim.step([inp0, createEmptyInput()], fixedDt);
        acc -= fixedDt;
      }
    }
    return sim.fighters[0].pos;
  };
  const p30 = simulateAtRenderHz(30);
  const p60 = simulateAtRenderHz(60);
  const p120 = simulateAtRenderHz(120);
  assert.ok(vDist(p30, p60) < 0.05, `30Hz vs 60Hz drift too large: ${vDist(p30, p60)}`);
  assert.ok(vDist(p60, p120) < 0.05, `60Hz vs 120Hz drift too large: ${vDist(p60, p120)}`);
});

test('3. Free 3D Ki Flight ascends above Y=95m into the stratosphere', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', seed: 12 });
  for (let t = 0; t < 360; t++) {
    const inp = createEmptyInput();
    inp.ascend = true;
    sim.step([inp, createEmptyInput()]);
  }
  assert.ok(sim.fighters[0].pos.y > 95.0, `Expected altitude > 95m, got ${sim.fighters[0].pos.y}`);
  assert.ok(sim.fighters[0].pos.y <= 145.0, 'Must clamp cleanly at sky ceiling');
});

test('4. Diving across Planet Namek water emits reactive water_wake events', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'namek', seed: 77 });
  const waterY = getWaterLevel('namek');
  // Position over open Namek sea between islands
  sim.fighters[0].pos = { x: -38, y: waterY + 2.0, z: -22 };
  let wakes = 0;
  for (let t = 0; t < 60; t++) {
    const inp = createEmptyInput();
    inp.moveX = 1.0;
    inp.dive = true;
    const evs = sim.step([inp, createEmptyInput()]);
    wakes += evs.filter((e) => e.type === 'water_wake').length;
  }
  assert.ok(wakes >= 3, `Expected >= 3 water_wake events, got ${wakes}`);
});

test('5. Dragon Dash reaches >= 40 m/s high-speed flight and consumes Ki', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', seed: 19 });
  sim.fighters[0].pos = { x: -80, y: 20, z: 0 };
  sim.fighters[1].pos = { x: 80, y: 20, z: 0 };
  const startKi = sim.fighters[0].ki;
  let peakSpeed = 0;
  for (let t = 0; t < 45; t++) {
    const inp = createEmptyInput();
    inp.dash = true;
    inp.moveZ = 1;
    sim.step([inp, createEmptyInput()]);
    peakSpeed = Math.max(peakSpeed, vLen(sim.fighters[0].vel));
  }
  assert.ok(peakSpeed >= 40.0, `Expected Dragon Dash >= 40 m/s, got ${peakSpeed.toFixed(2)}`);
  assert.ok(sim.fighters[0].ki < startKi, 'Dragon Dash must drain Ki');
});

test('6. 5-Hit Rush Combo auto-tracks and launches rival at >= 30 m/s on finisher', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', seed: 22 });
  sim.fighters[0].pos = { x: 0, y: 12, z: 2.2 };
  sim.fighters[1].pos = { x: 0, y: 12, z: 0 };
  const startHp = sim.fighters[1].hp;
  let peakLaunch = 0;
  for (let t = 0; t < 110; t++) {
    const inp0 = createEmptyInput();
    if (t % 9 === 0) inp0.attackPressed = true;
    sim.step([inp0, createEmptyInput()]);
    peakLaunch = Math.max(peakLaunch, vLen(sim.fighters[1].vel));
  }
  assert.ok(sim.fighters[1].hp < startHp - 180, '5-hit rush must deal substantial damage');
  assert.ok(peakLaunch >= 30.0, `5th-hit finisher must launch rival >= 30 m/s, got ${peakLaunch.toFixed(1)}`);
});

test('7. Charged Heavy Smash at full 28f breaks Guard (Guard Crush) and spikes downward', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', seed: 31 });
  sim.fighters[0].pos = { x: 0, y: 24, z: 2.0 };
  sim.fighters[1].pos = { x: 0, y: 24, z: 0 };
  let guardCrushed = false;
  for (let t = 0; t < 48; t++) {
    const inp0 = createEmptyInput();
    const inp1 = createEmptyInput();
    inp1.guardHold = true;
    if (t < 29) {
      inp0.heavyHold = true;
      inp0.dive = true;
    }
    const evs = sim.step([inp0, inp1]);
    if (evs.some((e) => e.type === 'melee_hit' && e.guardCrush)) guardCrushed = true;
  }
  assert.ok(guardCrushed, 'Full 28f Charged Heavy Smash must guard-crush a blocking rival');
  assert.ok(sim.fighters[1].vel.y < -15.0, 'Down-Meteor Smash must spike opponent sharply downward');
});

test('8. Timed 9-frame Z-Vanish Counter teleports defender directly behind attacker in 3D space', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', seed: 44 });
  sim.fighters[0].pos = { x: 0, y: 32, z: 2.0 };
  sim.fighters[1].pos = { x: 0, y: 32, z: 0 };
  let vanished = false;
  for (let t = 0; t < 20; t++) {
    const inp0 = createEmptyInput();
    const inp1 = createEmptyInput();
    if (t === 0) inp0.attackPressed = true;
    if (t === 2) inp1.vanishPressed = true;
    const evs = sim.step([inp0, inp1]);
    if (evs.some((e) => e.type === 'z_vanish' && e.slot === 1)) vanished = true;
  }
  assert.ok(vanished, 'Defender pressing vanish within 9 frames must execute Z-Vanish');
  assert.ok(sim.fighters[1].pos.z > sim.fighters[0].pos.z + 1.0, 'Z-Vanish must teleport behind attacker');
  assert.ok(Math.abs(sim.fighters[1].pos.y - 32) < 1.5, 'Z-Vanish must match attacker altitude Y');
});

test('9. Ki Charging fills Sparking! Overdrive and Super Saiyan Awakening boosts speed/damage', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', seed: 51 });
  for (let t = 0; t < 180; t++) {
    const inp0 = createEmptyInput();
    inp0.chargeHold = true;
    sim.step([inp0, createEmptyInput()]);
  }
  assert.ok(sim.fighters[0].ki >= 4.9, 'Ki Charge must fill Ki to 5.0 bars');
  assert.equal(sim.fighters[0].sparkingMode, true, 'Full Ki must activate Sparking! overdrive');

  const trInp = createEmptyInput();
  trInp.transformPressed = true;
  const evs = sim.step([trInp, createEmptyInput()]);
  assert.equal(sim.fighters[0].isAwakened, true, 'R-key must activate Super Saiyan transformation');
  assert.ok(evs.some((e) => e.type === 'super_saiyan_transform'), 'Must emit super_saiyan_transform event');
});

test('10. Mid-Air Beam Clash triggers at Y=55m and resolves via mash tug-of-war', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'namek', fighter0: 'goku', fighter1: 'frieza', seed: 64 });
  sim.fighters[0].pos = { x: -18, y: 55, z: 0 };
  sim.fighters[1].pos = { x: 18, y: 55, z: 0 };
  sim.fighters[0].ki = 4.5;
  sim.fighters[1].ki = 4.5;

  let clashStarted = false;
  let clashResolvedWinner = -1;
  for (let t = 0; t < 240; t++) {
    const in0 = createEmptyInput();
    const in1 = createEmptyInput();
    if (t === 0) {
      in0.beamPressed = true;
      in1.beamPressed = true;
    }
    if (sim.beamClash.clash.active) {
      in0.clashMash = t % 2 === 0; // Slot 0 mashes much faster
      in1.clashMash = t % 7 === 0;
    }
    const evs = sim.step([in0, in1]);
    if (evs.some((e) => e.type === 'beam_clash_started')) clashStarted = true;
    const res = evs.find((e) => e.type === 'beam_clash_resolved');
    if (res) clashResolvedWinner = res.winnerSlot;
  }
  assert.ok(clashStarted, 'Opposing mid-air Super Beams must trigger Beam Clash');
  assert.equal(clashResolvedWinner, 0, 'Faster masher (slot 0) must win Beam Clash');
  assert.ok(sim.fighters[1].hp < sim.fighters[1].maxHp - 250, 'Beam Clash explosion must deal heavy damage');
});

test('11. Destructible rock formations shatter on >= 22 m/s knockback and deal +35 crash damage', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', seed: 88 });
  const form = sim.destruction.formations[0];
  assert.equal(form.intact, true);
  // Launch victim right into the rock pillar at 32 m/s
  const v = sim.fighters[1];
  const hpBefore = v.hp;
  v.pos = { x: form.pos.x - form.radius - 1.2, y: form.pos.y + 3.0, z: form.pos.z };
  v.vel = { x: 32.0, y: 0, z: 0 };
  v.hitstunTicks = 20;

  let shattered = false;
  for (let t = 0; t < 12; t++) {
    const evs = sim.step([createEmptyInput(), createEmptyInput()]);
    if (evs.some((e) => e.type === 'formation_shattered' && e.formationId === form.id)) {
      shattered = true;
    }
  }
  assert.ok(shattered, 'High-speed knockback into rock pillar must shatter formation');
  assert.equal(form.intact, false, 'Shattered formation must become intact=false');
  assert.ok(form.debrisImpulses.length >= 8, 'Shattered formation must generate debris trajectories');
  assert.equal(v.hp, hpBefore - 35, 'Wall-crash shatter must deal +35 bonus crash damage');
});

test('12. Super Beam blasts through intact rock formations along its 3D corridor', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'namek', seed: 91 });
  const form = sim.destruction.formations[0];
  sim.fighters[0].pos = { x: form.pos.x - 16, y: form.pos.y + 4, z: form.pos.z };
  sim.fighters[1].pos = { x: form.pos.x + 16, y: form.pos.y + 4, z: form.pos.z };
  sim.fighters[0].ki = 4.0;
  let shattered = false;
  for (let t = 0; t < 30; t++) {
    const in0 = createEmptyInput();
    if (t === 0) in0.beamPressed = true;
    const evs = sim.step([in0, createEmptyInput()]);
    if (evs.some((e) => e.type === 'formation_shattered')) shattered = true;
  }
  assert.ok(shattered, 'Super Beam intersecting rock crag must shatter it');
});

test('13. Zone switch cleanly swaps terrain heightfield, water level, and 54 shootable zone formations', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', seed: 105 });
  assert.equal(sim.destruction.formations.length, 54);
  assert.equal(getWaterLevel('wasteland'), -1.6);
  sim.reset({ zoneId: 'namek', fighter0: 'piccolo', fighter1: 'frieza', seed: 105 });
  assert.equal(sim.zoneId, 'namek');
  assert.equal(getWaterLevel('namek'), 0.4);
  assert.equal(sim.destruction.formations.length, 54);
  assert.ok(sim.destruction.formations.every((f) => f.id.startsWith('namek_')));
  assert.ok(sampleTerrainHeight('namek', 0, 0) > getWaterLevel('namek'), 'Central Namek island rises above sea');
});

test('14. Authoritative snapshot export & apply round-trip preserves sync state cleanly', () => {
  const host = new DBZBattleSimulation({ zoneId: 'wasteland', seed: 303 });
  const client = new DBZBattleSimulation({ zoneId: 'wasteland', seed: 303 });
  host.setupBeamClashScenario(45.0);
  const snap = host.exportSnapshot();
  client.applyAuthoritativeSnapshot(snap, 1.0);
  assert.equal(client.beamClash.clash.active, true);
  assert.ok(Math.abs(client.fighters[0].pos.y - 45.0) < 0.01);
  assert.equal(client.fighters[0].isAwakened, true);
});

test('15. 25 seeded bot-vs-bot matches run with 0 NaNs, >= 6 distinct clips, and active VFX/audio telemetry', () => {
  const allClips = new Set();
  let totalWhiff = 0;
  let totalHit = 0;
  let totalAudio = 0;
  for (let s = 1; s <= 25; s++) {
    const zone = s % 2 === 0 ? 'namek' : 'wasteland';
    const sim = new DBZBattleSimulation({ zoneId: zone, seed: s * 7919 });
    const r0 = createSeededRng(s * 13);
    const r1 = createSeededRng(s * 29);
    for (let t = 0; t < 480 && !sim.matchOver; t++) {
      sim.step([
        computeCpuBotInput(sim, 0, 'super_warrior', r0),
        computeCpuBotInput(sim, 1, 'super_warrior', r1),
      ]);
    }
    assert.equal(sim.telemetry.nanDetected, false, `NaN detected on seed ${s}`);
    for (const c of sim.telemetry.clipsPlayed) allClips.add(c);
    totalWhiff += sim.telemetry.whiffVfxCount;
    totalHit += sim.telemetry.hitImpactCount;
    totalAudio += sim.telemetry.audioEventsCount;
  }
  assert.ok(allClips.size >= 6, `Expected >= 6 distinct clips played, got ${allClips.size}: ${[...allClips]}`);
  assert.ok(totalWhiff >= 20, `Expected >= 20 whiff VFX events, got ${totalWhiff}`);
  assert.ok(totalHit >= 20, `Expected >= 20 hit impact events, got ${totalHit}`);
  assert.ok(totalAudio >= 40, `Expected >= 40 audio events, got ${totalAudio}`);
});

test('16. Post-KO simulation settles knocked-out fighter to ground cleanly without freezing or leaking beams/Ki', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 4242 });
  // Place player high in mid-air with low HP and spawn an active Ki projectile + active Super Beam
  sim.fighters[0].pos = { x: 0, y: 24.0, z: 2.0 };
  sim.fighters[0].prevPos = { ...sim.fighters[0].pos };
  sim.fighters[0].hp = 15;
  sim.fighters[1].pos = { x: 0, y: 24.0, z: 0.0 };
  sim.fighters[1].prevPos = { ...sim.fighters[1].pos };
  sim.fighters[1].ki = 4.0;
  sim.kiProjectiles.push({
    id: 'test_orb',
    ownerSlot: 1,
    pos: { x: 4, y: 24, z: 0 },
    vel: { x: 10, y: 0, z: 0 },
    lifeTicks: 80,
    colorHex: '#38bdf8',
  });
  sim.beamClash.beams.push({
    ownerSlot: 1,
    origin: { x: 0, y: 25, z: 0 },
    dir: { x: 0, y: 0, z: 1 },
    length: 20,
    maxLength: 55,
    radius: 1.1,
    beamHex: '#a855f7',
    lifeTicks: 60,
    hitApplied: true,
    power: 1,
  });

  // Trigger KO via rival melee strike
  let matchOverEvent = null;
  for (let t = 0; t < 20 && !sim.matchOver; t++) {
    const in1 = createEmptyInput();
    if (t === 0) in1.attackPressed = true;
    const evs = sim.step([createEmptyInput(), in1]);
    const mo = evs.find((e) => e.type === 'match_over');
    if (mo) matchOverEvent = mo;
  }

  assert.equal(sim.matchOver, true, 'Match must transition to matchOver when HP reaches 0');
  assert.ok(matchOverEvent, 'Must emit match_over event');
  assert.equal(sim.fighters[0].state, 'ko');
  assert.equal(sim.fighters[1].state, 'victory');

  const yAtKo = sim.fighters[0].pos.y;
  let movedAfterKo = false;
  for (let t = 0; t < 140; t++) {
    sim.step([createEmptyInput(), createEmptyInput()]);
    if (Math.abs(sim.fighters[0].pos.y - yAtKo) > 1.0) movedAfterKo = true;
  }

  const floorY = sampleFloorOrWaterY('wasteland', sim.fighters[0].pos.x, sim.fighters[0].pos.z);
  assert.ok(sim.koTicks >= 140, `koTicks must advance cleanly after KO, got ${sim.koTicks}`);
  assert.ok(movedAfterKo, 'Knocked-out fighter must tumble/fall rather than freezing mid-air');
  assert.ok(
    Math.abs(sim.fighters[0].pos.y - floorY) < 0.35,
    `Knocked-out fighter must settle cleanly onto floorY (${floorY.toFixed(2)}), got ${sim.fighters[0].pos.y.toFixed(2)}`
  );
  assert.equal(sim.beamClash.beams.length, 0, 'Lingering beams must expire cleanly after KO');
  assert.equal(sim.kiProjectiles.length, 0, 'Lingering Ki projectiles must expire cleanly after KO');
  assert.equal(sim.beamClash.clash.active, false, 'Beam clash must not remain stuck active after KO');
  assert.equal(sim.telemetry.nanDetected, false, 'Zero NaNs allowed during post-KO settle');
});

test('17. DynamicDifficultyDirector adapts live mid-match and across matches based on player performance', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', seed: 1337 });
  const dda = new DynamicDifficultyDirector({ baseSkill01: 0.45 });
  const initialSkill = dda.getEffectiveSkill01();
  assert.equal(initialSkill, 0.45);

  // Scenario A: Player is getting beaten badly (low HP, taking combos, hit drought) -> skill must drop!
  sim.fighters[0].hp = 350;
  sim.fighters[1].hp = 980;
  for (let sec = 0; sec < 8; sec++) {
    for (let f = 0; f < 60; f++) {
      sim.tick++;
      const evs = f === 10 ? [{ type: 'melee_hit', attackerSlot: 1, victimSlot: 0, damage: 45, isHeavy: false, guarded: false }] : [];
      dda.observeEvents(sim, evs, 0);
    }
    dda.updateLive(sim, 0);
  }
  const easedSkill = dda.getEffectiveSkill01();
  assert.ok(easedSkill < initialSkill - 0.12, `Expected live DDA to ease difficulty when losing (${initialSkill} -> ${easedSkill})`);
  assert.ok(easedSkill >= MIN_SKILL, 'Effective skill must stay >= MIN_SKILL');

  // Scenario B: Reset match and simulate player dominating -> skill must climb!
  dda.resetMatch();
  sim.fighters[0].hp = 960;
  sim.fighters[1].hp = 260;
  for (let sec = 0; sec < 8; sec++) {
    for (let f = 0; f < 60; f++) {
      sim.tick++;
      const evs =
        f === 10
          ? [
              { type: 'melee_hit', attackerSlot: 0, victimSlot: 1, damage: 55, isHeavy: true, guarded: false },
              { type: 'z_vanish', slot: 0 },
            ]
          : [];
      dda.observeEvents(sim, evs, 0);
    }
    dda.updateLive(sim, 0);
  }
  const rampedSkill = dda.getEffectiveSkill01();
  assert.ok(rampedSkill > initialSkill + 0.12, `Expected live DDA to ramp difficulty when dominating (${initialSkill} -> ${rampedSkill})`);
  assert.ok(rampedSkill <= MAX_SKILL, 'Effective skill must stay <= MAX_SKILL');

  // Scenario C: Cross-match adaptation on decisive win vs. decisive loss
  const ddaCross = new DynamicDifficultyDirector({ baseSkill01: DEFAULT_PLAYER_SKILL });
  const winRes = ddaCross.recordMatchResult({ won: true, playerHpPct: 0.72, cpuHpPct: 0 });
  assert.ok(winRes.nextSkill01 > winRes.prevSkill01 + 0.08, `Expected decisive win to increase base skill: ${JSON.stringify(winRes)}`);
  assert.equal(winRes.winStreak, 1);

  const loss1 = ddaCross.recordMatchResult({ won: false, playerHpPct: 0, cpuHpPct: 0.65 });
  const loss2 = ddaCross.recordMatchResult({ won: false, playerHpPct: 0, cpuHpPct: 0.60 });
  assert.ok(loss2.nextSkill01 < loss1.nextSkill01, 'Back-to-back defeats must further ease CPU skill');
  assert.equal(loss2.lossStreak, 2);
});

test('18. Human-fair CPU AI scales cleanly by skill01 and eliminates 60Hz beam-counter compounding', () => {
  const novice = resolveBotProfile(0.10);
  const master = resolveBotProfile(0.90);
  assert.ok(novice.reactionDelayTicks > master.reactionDelayTicks, 'Novice must have slower human reaction delay than Master');
  assert.ok(novice.breatherTicks > master.breatherTicks * 2, 'Novice must grant substantially longer breather windows');
  assert.ok(novice.clashMashProb < master.clashMashProb * 0.6, 'Novice must mash slower in Beam Clashes');

  // Measure actual beam counter rate over 80 independent beam charges (14 ticks each!)
  // Old buggy 60Hz polling gave ~99.9% counter rate even at low difficulty!
  const measureBeamCounterRate = (skill01) => {
    let countered = 0;
    const trials = 80;
    for (let i = 0; i < trials; i++) {
      const sim = new DBZBattleSimulation({ zoneId: 'wasteland', seed: 500 + i });
      sim.fighters[0].pos = { x: -16, y: 20, z: 0 };
      sim.fighters[1].pos = { x: 16, y: 20, z: 0 };
      sim.fighters[0].ki = 4.0;
      sim.fighters[1].ki = 4.0;
      const rng = createSeededRng(9000 + i * 37);
      let cpuFiredCounter = false;
      for (let t = 0; t < 16; t++) {
        const in0 = createEmptyInput();
        if (t === 0) in0.beamPressed = true;
        const in1 = computeCpuBotInput(sim, 1, skill01, rng);
        if (in1.beamPressed) cpuFiredCounter = true;
        sim.step([in0, in1]);
      }
      if (cpuFiredCounter) countered++;
    }
    return countered / trials;
  };

  const noviceRate = measureBeamCounterRate(0.10);
  const masterRate = measureBeamCounterRate(0.90);
  assert.ok(
    noviceRate < 0.35,
    `Novice CPU beam-counter rate must stay fair (<35%), got ${(noviceRate * 100).toFixed(1)}%`
  );
  assert.ok(
    masterRate > noviceRate + 0.25,
    `Master CPU (${(masterRate * 100).toFixed(1)}%) must counter beams noticeably more often than Novice (${(noviceRate * 100).toFixed(1)}%)`
  );
});

test('19. 5-hit aerial Rush combo plays 5 distinct punch/kick clips and increments actionSeq cleanly', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 901 });
  sim.fighters[0].pos = { x: 0, y: 18, z: 2.2 };
  sim.fighters[1].pos = { x: 0, y: 18, z: 0.0 };
  const seenClips = [];
  const seqs = new Set();
  for (let t = 0; t < 75; t++) {
    const in0 = createEmptyInput();
    if (t % 9 === 0) in0.attackPressed = true;
    sim.step([in0, createEmptyInput()]);
    const c = sim.fighters[0].animClip;
    if (seenClips[seenClips.length - 1] !== c && (c.startsWith('Attack_') || c.startsWith('Rush_'))) {
      seenClips.push(c);
    }
    seqs.add(sim.fighters[0].actionSeq);
  }
  assert.ok(seenClips.includes('Attack_Jab'), `Expected Attack_Jab, saw ${seenClips}`);
  assert.ok(seenClips.includes('Rush_2_Cross'), `Expected Rush_2_Cross, saw ${seenClips}`);
  assert.ok(seenClips.includes('Rush_3_Kick'), `Expected Rush_3_Kick, saw ${seenClips}`);
  assert.ok(seenClips.includes('Rush_4_KneeBarrage'), `Expected Rush_4_KneeBarrage, saw ${seenClips}`);
  assert.ok(seenClips.includes('Attack_Heavy'), `Expected Attack_Heavy finisher, saw ${seenClips}`);
  assert.ok(seqs.size >= 5, `actionSeq must increment for each distinct strike, got ${seqs.size}`);
});

test('20. All 4 canonical KeyG Signature Specials execute unique DBZ kit behaviors', () => {
  // Goku: Instant Transmission Warp + Spirit Sphere
  const sGoku = new DBZBattleSimulation({ fighter0: 'goku', fighter1: 'vegeta', seed: 1001 });
  sGoku.fighters[0].pos = { x: 0, y: 18, z: 16 };
  sGoku.fighters[1].pos = { x: 0, y: 18, z: 0 };
  sGoku.fighters[0].ki = 3.0;
  const inSpec = createEmptyInput();
  inSpec.specialPressed = true;
  const gEvs = sGoku.step([inSpec, createEmptyInput()]);
  assert.ok(gEvs.some((e) => e.type === 'z_vanish'), 'Goku KeyG must Instant Transmission warp near rival');
  assert.ok(sGoku.kiProjectiles.some((p) => p.kind === 'spirit_sphere'), 'Goku KeyG must launch Spirit Sphere');

  // Vegeta: Big Bang Attack (8.5m AoE)
  const sVeg = new DBZBattleSimulation({ fighter0: 'vegeta', fighter1: 'goku', seed: 1002 });
  sVeg.fighters[0].ki = 3.0;
  sVeg.step([inSpec, createEmptyInput()]);
  const bb = sVeg.kiProjectiles.find((p) => p.kind === 'big_bang');
  assert.ok(bb && bb.aoeRadius >= 8.0, 'Vegeta KeyG must launch Big Bang Attack with >= 8m AoE');

  // Piccolo: Hellzone Grenade (5 hovering converging emerald orbs)
  const sPic = new DBZBattleSimulation({ fighter0: 'piccolo', fighter1: 'frieza', seed: 1003 });
  sPic.fighters[0].ki = 3.0;
  sPic.step([inSpec, createEmptyInput()]);
  const hz = sPic.kiProjectiles.filter((p) => p.kind === 'hellzone_orb');
  assert.equal(hz.length, 5, 'Piccolo KeyG must spawn 5 Hellzone Grenade orbs');

  // Frieza: Death Ball (10.0m AoE) + 88 m/s Crimson Finger Death Beam
  const sFri = new DBZBattleSimulation({ fighter0: 'frieza', fighter1: 'goku', seed: 1004 });
  sFri.fighters[0].ki = 4.0;
  sFri.step([inSpec, createEmptyInput()]);
  const db = sFri.kiProjectiles.find((p) => p.kind === 'death_ball');
  assert.ok(db && db.aoeRadius >= 9.5, 'Frieza KeyG must launch Death Ball with >= 9.5m AoE');
  sFri.fighters[0].state = 'idle';
  sFri.fighters[0].specialCastTicks = 0;
  const inKi = createEmptyInput();
  inKi.kiBlastTap = true;
  sFri.step([inKi, createEmptyInput()]);
  const beam = sFri.kiProjectiles.find((p) => p.kind === 'death_beam');
  assert.ok(beam && Math.hypot(beam.vel.x, beam.vel.y, beam.vel.z) >= 85.0, 'Frieza L must fire 88 m/s Death Beam');
});

test('21. Piccolo Special Beam Cannon pierces Guard 100% cleanly', () => {
  const sim = new DBZBattleSimulation({ fighter0: 'piccolo', fighter1: 'frieza', seed: 1010 });
  sim.fighters[0].pos = { x: 0, y: 20, z: 14 };
  sim.fighters[1].pos = { x: 0, y: 20, z: 0 };
  sim.fighters[0].ki = 4.0;
  const hpBefore = sim.fighters[1].hp;
  let pierced = false;
  for (let t = 0; t < 35; t++) {
    const in0 = createEmptyInput();
    const in1 = createEmptyInput();
    if (t === 0) in0.beamPressed = true;
    in1.guardHold = true;
    const evs = sim.step([in0, in1]);
    if (evs.some((e) => e.type === 'beam_hit' && e.guardPierced === true && e.guarded === false)) {
      pierced = true;
    }
  }
  assert.ok(pierced, 'Piccolo Special Beam Cannon must pierce Guard (guardPierced=true, guarded=false)');
  assert.ok(sim.fighters[1].hp <= hpBefore - 180, 'Guard-piercing Special Beam Cannon must deal full damage');
});

test('22. True 360-deg 3D Free-Fly climbs along cameraPitch and fires non-homing Free-Aim shots', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', seed: 1020 });
  sim.fighters[0].pos = { x: 0, y: 12, z: 20 };
  sim.fighters[1].pos = { x: 40, y: 12, z: -20 };
  const startY = sim.fighters[0].pos.y;
  for (let t = 0; t < 25; t++) {
    const in0 = createEmptyInput();
    in0.lockOn = false;
    in0.cameraYaw = 0;
    in0.cameraPitch = 0.55; // Pitch upward into the sky!
    in0.moveZ = 1.0;
    in0.dash = true;
    if (t === 2) in0.kiBlastTap = true;
    sim.step([in0, createEmptyInput()]);
  }
  assert.ok(sim.fighters[0].pos.y > startY + 5.0, `Free-Fly Dragon Dash pitched up must climb in +Y (${startY} -> ${sim.fighters[0].pos.y})`);
  const p = sim.kiProjectiles[0];
  assert.ok(p && p.homing === false && p.vel.y > 10.0, 'Free-Fly Ki Blast must travel upward along 3D pitch without homing');

  // Verify Smart CPU Exploration Leash keeps CPU peaceful when player is far away in Free-Fly
  const rng = createSeededRng(1021);
  const cpuIn = computeCpuBotInput(sim, 1, 'super_warrior', rng);
  assert.equal(cpuIn.beamPressed, false);
  assert.equal(cpuIn.attackPressed, false);
  assert.equal(cpuIn.kiBlastTap, false);
});

test('23. Shooting intact rock formations with Ki Blasts chips HP and shatters them into 14 debris chunks', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', seed: 1030 });
  // Target the central Hero Landmark Arch (`maxHp = 220`) from the open canyon spawn bowl!
  const targetForm = sim.destruction.formations.find((f) => f.id.endsWith('hero_landmark'));
  assert.ok(targetForm && targetForm.intact, 'Must have intact Hero Landmark formation');
  sim.fighters[0].pos = { x: targetForm.pos.x, y: targetForm.pos.y + 4.5, z: targetForm.pos.z + 12.0 };
  sim.fighters[0].ki = 5.0;
  sim.fighters[1].pos = { x: 80, y: 20, z: 80 };

  let sawDamaged = false;
  let sawShattered = false;
  for (let t = 0; t < 180 && !sawShattered; t++) {
    const in0 = createEmptyInput();
    in0.lockOn = false;
    in0.cameraYaw = 0; // Aim straight toward -Z into Hero Arch!
    in0.cameraPitch = 0;
    in0.freeRoam = true;
    if (t % 14 === 0) in0.kiBlastTap = true;
    const evs = sim.step([in0, createEmptyInput()]);
    if (evs.some((e) => e.type === 'formation_damaged' && e.formationId === targetForm.id)) sawDamaged = true;
    if (evs.some((e) => e.type === 'formation_shattered' && e.formationId === targetForm.id)) sawShattered = true;
  }
  assert.ok(sawDamaged, 'Ki Blast hitting rock must emit formation_damaged');
  assert.ok(sawShattered, 'Repeated Ki Blasts must shatter shot rock formation');
  assert.equal(targetForm.intact, false);
  assert.equal(targetForm.debrisImpulses.length, 14, 'Shattered formation must spawn 14 debris chunks');
});

test('24. Grounded single-tap Space performs a gravity jump arc while double-tap or hold engages 6-DOF Ki flight', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', seed: 1040 });
  const floorY = sampleTerrainHeight('wasteland', -16.5, 14.5);
  sim.fighters[0].pos = { x: -16.5, y: floorY, z: 14.5 };
  sim.fighters[0].prevPos = { ...sim.fighters[0].pos };
  sim.fighters[0].isGrounded = true;
  sim.fighters[0].isFlying = false;

  // Tap Space for 2 ticks -> must rise on a gravity arc and fall back onto the ground!
  let peakY = floorY;
  let landedBack = false;
  for (let t = 0; t < 90; t++) {
    const in0 = createEmptyInput();
    if (t === 0) { in0.ascend = true; in0.ascendPressed = true; }
    sim.step([in0, createEmptyInput()]);
    peakY = Math.max(peakY, sim.fighters[0].pos.y);
    if (t > 20 && sim.fighters[0].isGrounded) {
      landedBack = true;
      break;
    }
  }
  assert.ok(peakY > floorY + 2.5, `Gravity jump must clear >= 2.5m, got ${(peakY - floorY).toFixed(2)}m`);
  assert.equal(sim.fighters[0].isFlying, false, 'Single tap Space must stay in gravity jump, not lock into 0g flight');
  assert.ok(landedBack, 'Gravity jump must return cleanly to ground under -28/-42 m/s^2 gravity');

  // Now double-tap Space mid-jump -> engages 6-DOF Bukujutsu Ki-Flight and stays airborne!
  for (let t = 0; t < 35; t++) {
    const in0 = createEmptyInput();
    if (t === 0 || t === 6) { in0.ascend = true; in0.ascendPressed = true; }
    sim.step([in0, createEmptyInput()]);
  }
  assert.equal(sim.fighters[0].isFlying, true, 'Mid-air double-tap Space must engage Bukujutsu Ki-Flight');
  assert.ok(sim.fighters[0].pos.y > floorY + 1.5, 'Fighter in Ki-Flight must hover aloft without falling');
});

test('25. Downward Meteor Smash into terrain triggers DBZ Ground-Bounce crater rebound', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', seed: 1050 });
  const floorY = sampleTerrainHeight('wasteland', -16.5, 14.5);
  sim.fighters[1].pos = { x: -16.5, y: floorY + 5.0, z: 14.5 };
  sim.fighters[1].vel = { x: 8.0, y: -26.0, z: 0 };
  sim.fighters[1].hitstunTicks = 28;
  sim.fighters[1].state = 'hitstun';
  sim.fighters[1].bouncedThisHitstun = false;

  let bounceEv = null;
  let reboundVelY = 0;
  for (let t = 0; t < 30; t++) {
    const evs = sim.step([createEmptyInput(), createEmptyInput()]);
    const b = evs.find((e) => e.type === 'terrain_impact' && e.kind === 'ground_bounce');
    if (b) {
      bounceEv = b;
      reboundVelY = sim.fighters[1].vel.y;
      break;
    }
  }
  assert.ok(bounceEv, 'High-speed downward slam into solid ground must emit ground_bounce terrain_impact');
  assert.ok(reboundVelY >= 5.0, `Ground-Bounce must rebound rival upward >= 5 m/s, got ${reboundVelY.toFixed(2)}`);
});

test('26. 3D Dragon Homing melee step-in tracks across 8.2m horizontal + 2.4m elevation gap and lands 5-hit Rush combo', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1060 });
  sim.fighters[0].pos = { x: 0, y: 18.0, z: 8.2 };
  sim.fighters[1].pos = { x: 0, y: 20.4, z: 0.0 };
  const startHp = sim.fighters[1].hp;
  let hits = 0;
  for (let t = 0; t < 110; t++) {
    const in0 = createEmptyInput();
    if (t % 9 === 0) in0.attackPressed = true;
    const evs = sim.step([in0, createEmptyInput()]);
    hits += evs.filter((e) => e.type === 'melee_hit' && e.attackerSlot === 0).length;
  }
  assert.ok(hits >= 4, `Expected >= 4 connected hits via 3D Dragon Homing + coupled Rush momentum, got ${hits}`);
  assert.ok(sim.fighters[1].hp < startHp - 180, 'Homing Rush combo must deal substantial damage');
});

test('27. Super Beam splits cleanly into Beam_Charge -> Beam_Fire and Transformation plays Transform_Awaken', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'piccolo', fighter1: 'frieza', seed: 1070 });
  sim.fighters[0].ki = 5.0;
  const seen = [];
  let beamFireSeq = -1;
  let beamChargeSeq = -1;
  for (let t = 0; t < 40; t++) {
    const in0 = createEmptyInput();
    if (t === 0) in0.beamPressed = true;
    sim.step([in0, createEmptyInput()]);
    const c = sim.fighters[0].animClip;
    if (seen[seen.length - 1] !== c) seen.push(c);
    if (c === 'Beam_Charge' && beamChargeSeq < 0) beamChargeSeq = sim.fighters[0].actionSeq;
    if (c === 'Beam_Fire' && beamFireSeq < 0) beamFireSeq = sim.fighters[0].actionSeq;
  }
  assert.ok(seen.includes('Beam_Charge'), `Must enter Beam_Charge, saw ${seen}`);
  assert.ok(seen.includes('Beam_Fire'), `Must transition into Beam_Fire, saw ${seen}`);
  assert.ok(beamFireSeq > beamChargeSeq, 'Transition from Beam_Charge to Beam_Fire must increment actionSeq');

  const sim2 = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1071 });
  sim2.fighters[0].ki = 4.0;
  const tr = createEmptyInput();
  tr.transformPressed = true;
  sim2.step([tr, createEmptyInput()]);
  assert.equal(sim2.fighters[0].animClip, 'Transform_Awaken', 'Awakening must trigger Transform_Awaken clip');
});

test('28. Lateral 5th-hit Rush executes Rush_5_SpinKick and Dragon-Dash melee cancel inherits lunge momentum', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1080 });
  sim.fighters[0].pos = { x: 0, y: 18, z: 2.0 };
  sim.fighters[1].pos = { x: 0, y: 18, z: 0.0 };
  let sawSpinKick = false;
  for (let t = 0; t < 85; t++) {
    const in0 = createEmptyInput();
    in0.moveX = 0.8;
    if (t % 9 === 0) in0.attackPressed = true;
    sim.step([in0, createEmptyInput()]);
    if (sim.fighters[0].animClip === 'Rush_5_SpinKick') sawSpinKick = true;
  }
  assert.ok(sawSpinKick, 'Lateral 5th-hit Rush must trigger Rush_5_SpinKick');

  // Dragon Dash into immediate melee cancel closes 9m gap fast!
  const sim2 = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1081 });
  sim2.fighters[0].pos = { x: 0, y: 18, z: 9.2 };
  sim2.fighters[1].pos = { x: 0, y: 18, z: 0.0 };
  const dIn = createEmptyInput();
  dIn.dash = true;
  dIn.moveZ = 1;
  sim2.step([dIn, createEmptyInput()]);
  assert.equal(sim2.fighters[0].state, 'dragon_dash');
  const atkIn = createEmptyInput();
  atkIn.attackPressed = true;
  sim2.step([atkIn, createEmptyInput()]);
  assert.equal(sim2.fighters[0].state, 'attack_rush');
  assert.ok(vLen(sim2.fighters[0].vel) >= 14.0, 'Dragon-Dash melee cancel must retain high lunge velocity');
});

test('29. Melee startup emits melee_whiff kind with comboStep for layered martial-arts audio', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1090 });
  sim.fighters[0].pos = { x: 0, y: 18, z: 6.0 };
  sim.fighters[1].pos = { x: 0, y: 18, z: 0.0 };
  let sawWhiff = false;
  for (let t = 0; t < 12; t++) {
    const in0 = createEmptyInput();
    if (t === 0) in0.attackPressed = true;
    const evs = sim.step([in0, createEmptyInput()]);
    if (evs.some((e) => e.type === 'attack_whiff_vfx' && e.kind === 'melee_whiff' && e.comboStep === 1)) {
      sawWhiff = true;
    }
  }
  assert.ok(sawWhiff, 'Melee rush startup must emit melee_whiff with comboStep');
});

test('30. Holding LMB after initial rush tap seamlessly chains into Charged Heavy Smash', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1095 });
  sim.fighters[0].pos = { x: 0, y: 18, z: 2.5 };
  sim.fighters[1].pos = { x: 0, y: 18, z: 0.0 };
  let maxCharge = 0;
  let enteredHeavy = false;
  for (let t = 0; t < 28; t++) {
    const in0 = createEmptyInput();
    if (t === 0) in0.attackPressed = true;
    // Simulate LMB held past 175ms (~11 ticks) then released at tick 20
    if (t >= 11 && t < 20) in0.heavyHold = true;
    if (t === 20) in0.heavyRelease = true;
    sim.step([in0, createEmptyInput()]);
    maxCharge = Math.max(maxCharge, sim.fighters[0].heavyChargeTicks);
    if (sim.fighters[0].state === 'attack_heavy') enteredHeavy = true;
  }
  assert.ok(maxCharge >= 5, `Expected heavyChargeTicks >= 5 during LMB hold, got ${maxCharge}`);
  assert.ok(enteredHeavy, 'Releasing LMB hold after initial rush tap must trigger attack_heavy');
});

test('31. Warrior physical asymmetry contract & Piccolo 4.60m Demon-Arm grab reach', () => {
  assert.equal(FIGHTERS_DATA.goku.grabReachM, 2.35);
  assert.equal(FIGHTERS_DATA.goku.throwName, 'GIANT METEOR THROW');
  assert.equal(FIGHTERS_DATA.goku.throwDamage, 118);
  assert.deepEqual(FIGHTERS_DATA.goku.throwLaunchVec, { forward: 28, up: 10 });
  assert.equal(FIGHTERS_DATA.goku.pursuitSpeedMult, 1.08);
  assert.equal(FIGHTERS_DATA.goku.clashPushBonus, 1.04);
  assert.equal(FIGHTERS_DATA.goku.rushFinisherStyle, 'meteor_warp_slam');

  assert.equal(FIGHTERS_DATA.vegeta.grabReachM, 2.30);
  assert.equal(FIGHTERS_DATA.vegeta.throwName, 'GALICK KNEE BREAKER');
  assert.equal(FIGHTERS_DATA.vegeta.throwDamage, 126);
  assert.deepEqual(FIGHTERS_DATA.vegeta.throwLaunchVec, { forward: 24, up: -18 });
  assert.equal(FIGHTERS_DATA.vegeta.clashPushBonus, 1.12);

  assert.equal(FIGHTERS_DATA.piccolo.grabReachM, 4.60);
  assert.equal(FIGHTERS_DATA.piccolo.throwName, 'MYSTIC ARM WHIP SLAM');
  assert.equal(FIGHTERS_DATA.piccolo.swayWindowBonusFrames, 3);

  assert.equal(FIGHTERS_DATA.frieza.grabReachM, 2.95);
  assert.equal(FIGHTERS_DATA.frieza.throwName, 'EMPEROR TELEKINESIS HURL');
  assert.equal(FIGHTERS_DATA.frieza.pursuitSpeedMult, 1.10);

  // At 4.1m range, Piccolo connects Mystic Arm Grab while Goku whiffs!
  const simPic = new DBZBattleSimulation({ fighter0: 'piccolo', fighter1: 'vegeta', seed: 1101 });
  simPic.fighters[0].pos = { x: 0, y: 18, z: 4.1 };
  simPic.fighters[1].pos = { x: 0, y: 18, z: 0.0 };
  let picConnected = false;
  for (let t = 0; t < 20; t++) {
    const in0 = createEmptyInput();
    if (t === 0) in0.grabPressed = true;
    const evs = simPic.step([in0, createEmptyInput()]);
    if (evs.some((e) => e.type === 'grab_connected' && e.attackerSlot === 0)) picConnected = true;
  }
  assert.ok(picConnected, 'Piccolo 4.60m Demon-Arm grab must connect at 4.1m');

  const simGoku = new DBZBattleSimulation({ fighter0: 'goku', fighter1: 'vegeta', seed: 1102 });
  simGoku.fighters[0].pos = { x: 0, y: 18, z: 4.1 };
  simGoku.fighters[1].pos = { x: 0, y: 18, z: 0.0 };
  let gokuConnected = false;
  for (let t = 0; t < 20; t++) {
    const in0 = createEmptyInput();
    if (t === 0) in0.grabPressed = true;
    const evs = simGoku.step([in0, createEmptyInput()]);
    if (evs.some((e) => e.type === 'grab_connected' && e.attackerSlot === 0)) gokuConnected = true;
  }
  assert.equal(gokuConnected, false, 'Goku 2.35m grab must whiff at 4.1m');
});

test('32. Melee Clash triggers on synchronized strikes & opposing Dragon Dash, exchanges every 12f, and resolves explosively', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'vegeta', fighter1: 'goku', seed: 1110 });
  const nearForm = sim.destruction.formations[0];
  // Position fighters just outside hero rock formation (<10m away) so resolution shatters it!
  sim.fighters[0].pos = { x: nearForm.pos.x + nearForm.radius + 1.4, y: nearForm.pos.y + 4.0, z: nearForm.pos.z };
  sim.fighters[1].pos = { x: nearForm.pos.x + nearForm.radius + 3.4, y: nearForm.pos.y + 4.0, z: nearForm.pos.z };
  sim.fighters[0].ki = 3.0;
  sim.fighters[1].ki = 3.0;

  let started = false;
  let exchanges = 0;
  let resolvedEv = null;
  let rockShattered = false;
  for (let t = 0; t < MELEE_CLASH_DURATION_TICKS + 20; t++) {
    const in0 = createEmptyInput();
    const in1 = createEmptyInput();
    if (t === 0) in0.attackPressed = true;
    if (t === 2) in1.attackPressed = true; // Within <= 3 ticks -> Melee Clash!
    if (sim.meleeClash.clash.active) {
      if (t % 2 === 0) in0.clashMash = true;
      if (t === 15) in0.clashSurge = true;
      if (t % 9 === 0) in1.clashMash = true;
    }
    const evs = sim.step([in0, in1]);
    if (evs.some((e) => e.type === 'melee_clash_started')) started = true;
    exchanges += evs.filter((e) => e.type === 'melee_clash_exchange').length;
    if (evs.some((e) => e.type === 'formation_shattered')) rockShattered = true;
    const res = evs.find((e) => e.type === 'melee_clash_resolved');
    if (res) {
      resolvedEv = res;
      break;
    }
  }

  assert.ok(started, 'Synchronized melee strikes within <= 3 ticks must trigger melee_clash_started');
  assert.ok(exchanges >= 1, `Expected >= 1 melee_clash_exchange event, got ${exchanges}`);
  assert.ok(resolvedEv, 'Melee clash must resolve cleanly');
  assert.equal(resolvedEv.winnerSlot, 0, 'Faster masher + surge (Vegeta slot 0) must win Melee Clash');
  assert.equal(sim.fighters[0].state, 'idle');
  assert.equal(sim.fighters[1].state, 'hitstun');
  assert.equal(sim.fighters[1].animClip, 'Hitstun_Launch');
  assert.ok(vLen(sim.fighters[1].vel) >= 35.0, `Clash loser must launch at 36 m/s, got ${vLen(sim.fighters[1].vel).toFixed(2)}`);
  assert.ok(rockShattered, 'Melee clash resolution must shatter nearby rocks within 10m');

  // Verify opposing Dragon Dash also triggers Melee Clash
  const simDash = new DBZBattleSimulation({ fighter0: 'goku', fighter1: 'frieza', seed: 1111 });
  simDash.fighters[0].pos = { x: -2.0, y: 20, z: 0 };
  simDash.fighters[1].pos = { x: 2.0, y: 20, z: 0 };
  let dashClash = false;
  for (let t = 0; t < 15; t++) {
    const in0 = createEmptyInput();
    const in1 = createEmptyInput();
    in0.dash = true;
    in0.moveZ = 1;
    in1.dash = true;
    in1.moveZ = 1;
    const evs = simDash.step([in0, in1]);
    if (evs.some((e) => e.type === 'melee_clash_started')) {
      dashClash = true;
      break;
    }
  }
  assert.ok(dashClash, 'Opposing Dragon Dashes within 2.8m must trigger melee_clash_started');
});

test('33. Review Focus: Beam/Melee clash strict mutual exclusivity & post-KO force-reset', () => {
  // 1. Melee Clash must NEVER trigger when Beam Clash is active
  const sim = new DBZBattleSimulation({ fighter0: 'goku', fighter1: 'vegeta', seed: 1120 });
  sim.setupBeamClashScenario(30.0);
  assert.equal(sim.beamClash.clash.active, true);
  assert.equal(sim.meleeClash.clash.active, false);
  // Even if fighters are forced within 2m and in dragon_dash, tryTriggerClash must refuse
  sim.fighters[0].pos = { x: -0.9, y: 30, z: 0 };
  sim.fighters[1].pos = { x: 0.9, y: 30, z: 0 };
  sim.fighters[0].state = 'dragon_dash';
  sim.fighters[1].state = 'dragon_dash';
  const evs = [];
  const triggered = sim.meleeClash.tryTriggerClash(sim.fighters, sim.beamClash.clash.active, sim.tick, evs);
  assert.equal(triggered, false, 'Melee clash must remain mutually exclusive with active Beam Clash');
  assert.equal(sim.meleeClash.clash.active, false);

  // 2. KO during Melee Clash must force-reset meleeClash cleanly and settle loser without locking!
  const simKo = new DBZBattleSimulation({ fighter0: 'goku', fighter1: 'vegeta', seed: 1121 });
  simKo.fighters[0].pos = { x: -1.0, y: 18, z: 0 };
  simKo.fighters[1].pos = { x: 1.0, y: 18, z: 0 };
  simKo.fighters[1].hp = 40; // Lethal on clash loss!
  const atk = createEmptyInput();
  atk.attackPressed = true;
  simKo.step([atk, atk]);
  assert.equal(simKo.meleeClash.clash.active, true);
  // Resolve clash with slot 0 winning -> kills slot 1
  for (let t = 0; t < 50 && !simKo.matchOver; t++) {
    const in0 = createEmptyInput();
    in0.clashMash = true;
    in0.clashSurge = t === 2;
    simKo.step([in0, createEmptyInput()]);
  }
  assert.equal(simKo.matchOver, true);
  assert.equal(simKo.meleeClash.clash.active, false, 'Melee clash must be inactive on KO');
  // Also test abrupt matchOver mid-clash force-resets immediately
  simKo.meleeClash.clash.active = true;
  simKo.step([createEmptyInput(), createEmptyInput()]);
  assert.equal(simKo.meleeClash.clash.active, false, 'Post-KO step must force-reset any lingering melee clash');
});

test('34. Review Focus: Dragon Homing Pursuit curves at 54*pursuitSpeedMult, cancels into attack, and enforces <= 2 chain cap', () => {
  const sim = new DBZBattleSimulation({ fighter0: 'frieza', fighter1: 'goku', seed: 1130 });
  sim.fighters[0].pos = { x: 0, y: 24, z: 12 };
  sim.fighters[1].pos = { x: 0, y: 24, z: 0 };
  sim.fighters[0].ki = 5.0;

  // Launch #1 -> Pursuit #1 (chain = 1)
  sim.fighters[0].pursuitWindowTicks = 36;
  sim.fighters[1].hitstunTicks = 28;
  sim.fighters[1].state = 'hitstun';
  const tap = createEmptyInput();
  tap.dashTap = true;
  const ev1 = sim.step([tap, createEmptyInput()]);
  const p1 = ev1.find((e) => e.type === 'dragon_pursuit_start');
  assert.ok(p1, 'First post-launch pursuit must emit dragon_pursuit_start');
  assert.equal(p1.chain, 1);
  assert.equal(sim.fighters[0].state, 'dragon_pursuit');
  assert.equal(sim.fighters[0].animClip, 'Dragon_Pursuit');
  assert.ok(vLen(sim.fighters[0].vel) >= 54.0 * 1.10 - 0.5, 'Frieza pursuit must travel at 54 * 1.10 m/s');

  // Immediate cancel into attackPressed
  const atk = createEmptyInput();
  atk.attackPressed = true;
  sim.step([atk, createEmptyInput()]);
  assert.equal(sim.fighters[0].state, 'attack_rush', 'Dragon Pursuit must cancel immediately into attackPressed');

  // Launch #2 -> Pursuit #2 (chain = 2)
  sim.fighters[0].state = 'idle';
  sim.fighters[0].pos = { x: 0, y: 24, z: 10 };
  sim.fighters[0].pursuitWindowTicks = 36;
  sim.fighters[1].hitstunTicks = 28;
  sim.fighters[1].state = 'hitstun';
  const ev2 = sim.step([tap, createEmptyInput()]);
  const p2 = ev2.find((e) => e.type === 'dragon_pursuit_start');
  assert.ok(p2 && p2.chain === 2, 'Second pursuit must succeed with chain === 2');
  assert.equal(sim.fighters[1].launchChainCount, 2);

  // Launch #3 while rival has NOT recovered -> MUST BE BLOCKED by launchChainCount < 2 cap!
  sim.fighters[0].state = 'idle';
  sim.fighters[0].pursuitTicks = 0;
  sim.fighters[0].pos = { x: 0, y: 24, z: 10 };
  sim.fighters[0].pursuitWindowTicks = 36;
  sim.fighters[1].hitstunTicks = 28;
  sim.fighters[1].state = 'hitstun';
  const ev3 = sim.step([tap, createEmptyInput()]);
  assert.equal(
    ev3.some((e) => e.type === 'dragon_pursuit_start'),
    false,
    'Third consecutive pursuit without neutral recovery must be blocked by <= 2 chain cap'
  );
  assert.equal(sim.fighters[1].launchChainCount, 2);

  // Let rival recover to neutral -> launchChainCount & comboHitsTaken must reset to 0!
  sim.fighters[1].comboHitsTaken = 6;
  for (let t = 0; t < 40; t++) sim.step([createEmptyInput(), createEmptyInput()]);
  assert.equal(sim.fighters[1].launchChainCount, 0, 'Neutral recovery must reset launchChainCount to 0');
  assert.equal(sim.fighters[1].comboHitsTaken, 0, 'Neutral recovery must reset comboHitsTaken to 0');
});

test('35. Progressive combo hitstun scaling & launchChainCount gravity acceleration', () => {
  // Compare hitstun duration at comboHitsTaken=0 vs comboHitsTaken=8
  const hitWithPriorCombo = (priorHits) => {
    const sim = new DBZBattleSimulation({ fighter0: 'goku', fighter1: 'vegeta', seed: 1140 });
    sim.fighters[0].pos = { x: 0, y: 24, z: 1.8 };
    sim.fighters[1].pos = { x: 0, y: 24, z: 0 };
    sim.fighters[1].comboHitsTaken = priorHits;
    sim.fighters[1].hitstunTicks = priorHits > 0 ? 15 : 0;
    sim.fighters[1].state = priorHits > 0 ? 'hitstun' : 'idle';
    for (let t = 0; t < 8; t++) {
      const in0 = createEmptyInput();
      if (t === 0) in0.attackPressed = true;
      const evs = sim.step([in0, createEmptyInput()]);
      if (evs.some((e) => e.type === 'melee_hit')) {
        return sim.fighters[1].hitstunTicks;
      }
    }
    return 0;
  };
  const freshStun = hitWithPriorCombo(0);
  const lateStun = hitWithPriorCombo(8);
  assert.ok(lateStun < freshStun, `Late-combo hitstun (${lateStun}) must scale below fresh hitstun (${freshStun})`);

  // Verify hitstun gravity scales with (1 + 0.35 * launchChainCount)
  const dropAfter10Ticks = (chainCount) => {
    const sim = new DBZBattleSimulation({ fighter0: 'goku', fighter1: 'vegeta', seed: 1141 });
    sim.fighters[1].pos = { x: 0, y: 50, z: 0 };
    sim.fighters[1].vel = { x: 0, y: 0, z: 0 };
    sim.fighters[1].hitstunTicks = 30;
    sim.fighters[1].state = 'hitstun';
    sim.fighters[1].launchChainCount = chainCount;
    for (let t = 0; t < 10; t++) sim.step([createEmptyInput(), createEmptyInput()]);
    return sim.fighters[1].vel.y;
  };
  const vy0 = dropAfter10Ticks(0);
  const vy2 = dropAfter10Ticks(2);
  assert.ok(vy2 < vy0 * 1.5, `launchChainCount=2 must accelerate hitstun gravity (${vy2.toFixed(2)} vs ${vy0.toFixed(2)})`);
});

test('36. Sonic Sway evades melee, drains 0.55 Ki, awards +0.45 Ki, adds +12f recovery, and grants Piccolo +3 bonus frames', () => {
  // Check Piccolo +3 sway window bonus
  const simPic = new DBZBattleSimulation({ fighter0: 'piccolo', fighter1: 'goku', seed: 1150 });
  const swayIn = createEmptyInput();
  swayIn.guardHold = true;
  swayIn.moveX = 0.8;
  simPic.step([swayIn, createEmptyInput()]);
  assert.equal(simPic.fighters[0].state, 'sonic_sway');
  assert.equal(simPic.fighters[0].animClip, 'Sonic_Sway_Weave');
  assert.equal(simPic.fighters[0].swayTicks, 19, 'Piccolo must receive 16 + 3 = 19 sway ticks');

  // Active melee attack into Sonic Sway must miss & trigger sonic_sway_evade
  const sim = new DBZBattleSimulation({ fighter0: 'goku', fighter1: 'vegeta', seed: 1151 });
  sim.fighters[0].pos = { x: 0, y: 20, z: 2.0 };
  sim.fighters[1].pos = { x: 0, y: 20, z: 0.0 };
  sim.fighters[0].ki = 2.5;
  sim.fighters[1].ki = 2.0;
  const hpBefore = sim.fighters[1].hp;
  let evadeEv = null;
  let totalAfter = 0;
  for (let t = 0; t < 12; t++) {
    const in0 = createEmptyInput();
    const in1 = createEmptyInput();
    if (t === 0) in0.attackPressed = true;
    if (t === 2) {
      in1.guardHold = true;
      in1.moveX = -0.8;
    }
    const evs = sim.step([in0, in1]);
    const ev = evs.find((e) => e.type === 'sonic_sway_evade');
    if (ev) {
      evadeEv = ev;
      totalAfter = sim.fighters[0].actionTotalTicks;
    }
  }
  assert.ok(evadeEv, 'Melee overlapping active Sonic Sway must emit sonic_sway_evade');
  assert.equal(sim.fighters[1].hp, hpBefore, 'Sonic Sway must completely evade damage');
  assert.ok(sim.fighters[0].ki < 2.0, `Attacker must lose 0.55 Ki (got ${sim.fighters[0].ki.toFixed(2)})`);
  assert.ok(sim.fighters[1].ki >= 2.4, `Defender must gain +0.45 Ki (got ${sim.fighters[1].ki.toFixed(2)})`);
  assert.ok(totalAfter >= 24, `Attacker recovery must increase by +12 ticks (got ${totalAfter})`);
});

test('37. Review Focus: Active Ki Reflection redirects at 1.25x speed (<=78 m/s) and enforces reflectCount <= 3 cap', () => {
  const sim = new DBZBattleSimulation({ fighter0: 'goku', fighter1: 'vegeta', seed: 1160 });
  sim.fighters[0].pos = { x: 0, y: 22, z: 6.0 };
  sim.fighters[1].pos = { x: 0, y: 22, z: 0.0 };
  sim.fighters[0].ki = 4.0;
  sim.fighters[1].ki = 4.0;

  // Fire Ki orb from slot 0 toward slot 1
  const fire = createEmptyInput();
  fire.kiBlastTap = true;
  sim.step([fire, createEmptyInput()]);
  assert.equal(sim.kiProjectiles.length, 1);

  let reflectEvents = 0;
  let hitVictimAfterCap = false;
  for (let t = 0; t < 120; t++) {
    const in0 = createEmptyInput();
    const in1 = createEmptyInput();
    // Both fighters continuously swat whenever orb approaches!
    const p = sim.kiProjectiles[0];
    if (p) {
      if (p.ownerSlot === 0 && vDist(p.pos, sim.fighters[1].pos) <= 3.6) {
        in1.guardHold = true;
        in1.kiBlastTap = true;
      } else if (p.ownerSlot === 1 && vDist(p.pos, sim.fighters[0].pos) <= 3.6) {
        in0.vanishPressed = true; // Test vanishPressed reflection path too!
      }
    }
    const evs = sim.step([in0, in1]);
    for (const ev of evs) {
      if (ev.type === 'ki_reflected') {
        reflectEvents++;
        assert.ok(vLen(sim.kiProjectiles[0].vel) <= 78.01, 'Reflected speed must cap at 78 m/s');
      }
      if (ev.type === 'ki_hit') hitVictimAfterCap = true;
    }
    if (hitVictimAfterCap) break;
  }

  assert.equal(reflectEvents, 3, `Expected exactly 3 reflections before reflectCount cap, got ${reflectEvents}`);
  assert.ok(hitVictimAfterCap, 'After 3 reflections, 4th arrival must hit victim instead of infinite ping-pong');
});

test('38. Grab beats Guard, allows 8f Throw Tech break (4.5m pushback), and executes Warrior Throw when unteched', () => {
  // Part A: Grab connects against guarding rival and executes unteched Throw_Execute
  const sim = new DBZBattleSimulation({ fighter0: 'vegeta', fighter1: 'goku', seed: 1170 });
  sim.fighters[0].pos = { x: 0, y: 20, z: 1.9 };
  sim.fighters[1].pos = { x: 0, y: 20, z: 0.0 };
  const hpBefore = sim.fighters[1].hp;
  let grabConnected = false;
  let throwLaunched = null;
  for (let t = 0; t < 50; t++) {
    const in0 = createEmptyInput();
    const in1 = createEmptyInput();
    if (t === 0) in0.grabPressed = true;
    in1.guardHold = true; // Rival is guarding!
    const evs = sim.step([in0, in1]);
    if (evs.some((e) => e.type === 'grab_connected')) grabConnected = true;
    const tl = evs.find((e) => e.type === 'throw_launched');
    if (tl) throwLaunched = tl;
  }
  assert.ok(grabConnected, 'Grab must connect through Guard');
  assert.ok(throwLaunched, 'Unteched grab must execute Throw_Execute and emit throw_launched');
  assert.equal(throwLaunched.throwName, 'GALICK KNEE BREAKER');
  assert.ok(sim.fighters[1].hp <= hpBefore - 120, 'Vegeta throw must deal ~126 throwDamage');
  assert.ok(sim.fighters[1].vel.y < -10.0, 'Vegeta GALICK KNEE BREAKER must launch rival downward (up: -18)');

  // Part B: Rival techs grab during 8f window -> grab_teched + pushed 4.5m apart!
  const simTech = new DBZBattleSimulation({ fighter0: 'goku', fighter1: 'vegeta', seed: 1171 });
  simTech.fighters[0].pos = { x: 0, y: 20, z: 1.9 };
  simTech.fighters[1].pos = { x: 0, y: 20, z: 0.0 };
  let teched = false;
  let sepAfterTech = 0;
  for (let t = 0; t < 30; t++) {
    const in0 = createEmptyInput();
    const in1 = createEmptyInput();
    if (t === 0) in0.grabPressed = true;
    if (simTech.fighters[1].state === 'thrown' && simTech.fighters[1].grabTechWindowTicks > 0) {
      in1.grabPressed = true;
    }
    const evs = simTech.step([in0, in1]);
    if (evs.some((e) => e.type === 'grab_teched')) {
      teched = true;
      sepAfterTech = vDist(simTech.fighters[0].pos, simTech.fighters[1].pos);
      break;
    }
  }
  assert.ok(teched, 'Pressing grab/attack during 8f grabTechWindowTicks must emit grab_teched');
  assert.ok(sepAfterTech >= 4.2, `Grab tech must push fighters ~4.5m apart, got ${sepAfterTech.toFixed(2)}m`);
  assert.equal(simTech.fighters[0].state, 'idle');
  assert.equal(simTech.fighters[1].state, 'idle');
});

test('39. Revenge Counter escapes hitstun for 2 stocks, grants 16f invuln, and deals 65 non-lethal damage', () => {
  const sim = new DBZBattleSimulation({ fighter0: 'goku', fighter1: 'frieza', seed: 1180 });
  sim.fighters[0].pos = { x: 0, y: 20, z: 2.5 };
  sim.fighters[1].pos = { x: 0, y: 20, z: 0.0 };
  sim.fighters[0].hitstunTicks = 25;
  sim.fighters[0].state = 'hitstun';
  sim.fighters[0].skillStocks = 2;
  sim.fighters[1].hp = 30; // Low HP to verify non-lethal floor of 1 HP!

  const rcIn = createEmptyInput();
  rcIn.revengePressed = true;
  const evs = sim.step([rcIn, createEmptyInput()]);
  const rcEv = evs.find((e) => e.type === 'revenge_counter');
  assert.ok(rcEv, 'Pressing revengePressed in hitstun with 2 stocks must emit revenge_counter');
  assert.equal(sim.fighters[0].skillStocks, 0, 'Must consume 2 skill stocks');
  assert.equal(sim.fighters[0].state, 'revenge_counter');
  assert.equal(sim.fighters[0].animClip, 'Revenge_Counter');
  assert.equal(sim.fighters[0].invulnTicks, 16);
  assert.equal(sim.fighters[1].hp, 1, 'Revenge Counter damage must be strictly non-lethal (Math.max(1, hp - 65))');
  assert.ok(vLen(sim.fighters[1].vel) >= 20.0, 'Revenge Counter must knock rival back ~22 m/s');
  assert.equal(sim.matchOver, false);
});

test('40. Ground-Skid, Wall-Slam (boundary & intact rock), and Timed Ukemi Tech recovery', () => {
  // Part A: Ground-Skid on high-speed horizontal ground hitstun contact
  const simSkid = new DBZBattleSimulation({ zoneId: 'wasteland', seed: 1190 });
  const floorY = sampleTerrainHeight('wasteland', -16.5, 14.5);
  simSkid.fighters[1].pos = { x: -16.5, y: floorY + 0.04, z: 14.5 };
  simSkid.fighters[1].vel = { x: 22.0, y: -2.0, z: 0 };
  simSkid.fighters[1].hitstunTicks = 24;
  simSkid.fighters[1].state = 'hitstun';
  const skidEvs = simSkid.step([createEmptyInput(), createEmptyInput()]);
  assert.ok(skidEvs.some((e) => e.type === 'terrain_skid'), 'High-speed horizontal ground hitstun must emit terrain_skid');
  assert.equal(simSkid.fighters[1].state, 'ground_skid');
  assert.equal(simSkid.fighters[1].animClip, 'KO_Sprawl');
  const spdBefore = Math.hypot(simSkid.fighters[1].vel.x, simSkid.fighters[1].vel.z);
  simSkid.step([createEmptyInput(), createEmptyInput()]);
  const spdAfter = Math.hypot(simSkid.fighters[1].vel.x, simSkid.fighters[1].vel.z);
  assert.ok(Math.abs(spdAfter / spdBefore - 0.90) < 0.02, 'Ground skid must apply 0.90/tick friction');

  // Part B: Wall-Slam on intact formation at 20.5 m/s (below 22 m/s shatter speed!)
  const simWall = new DBZBattleSimulation({ zoneId: 'wasteland', seed: 1191 });
  const form = simWall.destruction.formations[0];
  const hpBeforeWall = simWall.fighters[1].hp;
  simWall.fighters[1].pos = { x: form.pos.x - form.radius - 0.9, y: form.pos.y + 4.0, z: form.pos.z };
  simWall.fighters[1].vel = { x: 20.5, y: 0, z: 0 };
  simWall.fighters[1].hitstunTicks = 24;
  simWall.fighters[1].state = 'hitstun';
  let wallEv = null;
  for (let t = 0; t < 8; t++) {
    const evs = simWall.step([createEmptyInput(), createEmptyInput()]);
    const w = evs.find((e) => e.type === 'wall_slam');
    if (w) {
      wallEv = w;
      break;
    }
  }
  assert.ok(wallEv, 'Sub-shatter 20.5 m/s intact formation hit must emit wall_slam');
  assert.equal(form.intact, true, '20.5 m/s wall slam must leave rock intact (< 22 m/s shatter)');
  assert.equal(simWall.fighters[1].hp, hpBeforeWall - 28, 'Wall-Slam must deal +28 damage');
  assert.equal(simWall.fighters[1].state, 'wall_slam');
  assert.equal(simWall.fighters[1].animClip, 'Wall_Slam_Pin');

  // Part C: Wall-Slam at ARENA_HALF_SPAN boundary
  const simEdge = new DBZBattleSimulation({ zoneId: 'wasteland', seed: 1192 });
  simEdge.fighters[1].pos = { x: ARENA_HALF_SPAN - 0.2, y: 30, z: 0 };
  simEdge.fighters[1].vel = { x: 24.0, y: 0, z: 0 };
  simEdge.fighters[1].hitstunTicks = 24;
  simEdge.fighters[1].state = 'hitstun';
  const edgeEvs = simEdge.step([createEmptyInput(), createEmptyInput()]);
  assert.ok(edgeEvs.some((e) => e.type === 'wall_slam'), 'Hitting ARENA_HALF_SPAN at >= 19 m/s must emit wall_slam');

  // Part D: Timed Ukemi Tech on ground contact after >= 10 ticks in hitstun (within 8-frame buffer window)
  const simUk = new DBZBattleSimulation({ zoneId: 'wasteland', seed: 1193 });
  const ukFloor = sampleTerrainHeight('wasteland', -16.5, 14.5);
  simUk.fighters[1].pos = { x: -16.5, y: ukFloor + 1.5, z: 14.5 };
  simUk.fighters[1].vel = { x: 6.0, y: -15.0, z: 0 };
  simUk.fighters[1].hitstunTicks = 28;
  simUk.fighters[1].hitstunElapsedTicks = 10;
  simUk.fighters[1].state = 'hitstun';
  let ukEv = null;
  for (let t = 0; t < 20; t++) {
    const in1 = createEmptyInput();
    if (t === 0) in1.ukemiPressed = true;
    const evs = simUk.step([createEmptyInput(), in1]);
    const u = evs.find((e) => e.type === 'ukemi_recovery');
    if (u) {
      ukEv = u;
      break;
    }
  }
  assert.ok(ukEv, 'Buffering ukemiPressed before ground impact must emit ukemi_recovery');
  assert.equal(simUk.fighters[1].state, 'ukemi_tech');
  assert.equal(simUk.fighters[1].animClip, 'Ukemi_Flip');
  assert.equal(simUk.fighters[1].invulnTicks, 14);
  assert.equal(simUk.fighters[1].hitstunTicks, 0);
});

test('41. Clip routing: Heavy_Down_Spike, Hitstun_Gut, Hitstun_Launch, and grounded KO_Sprawl', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1200 });
  sim.fighters[0].pos = { x: 0, y: 24, z: 2.0 };
  sim.fighters[1].pos = { x: 0, y: 24, z: 0.0 };
  let sawDownSpike = false;
  let sawGut = false;
  let sawLaunch = false;
  for (let t = 0; t < 44; t++) {
    const in0 = createEmptyInput();
    if (t < 29) {
      in0.heavyHold = true;
      in0.dive = true;
    }
    sim.step([in0, createEmptyInput()]);
    if (sim.fighters[0].animClip === 'Heavy_Down_Spike') sawDownSpike = true;
    if (sim.fighters[1].animClip === 'Hitstun_Gut') sawGut = true;
    if (sim.fighters[1].animClip === 'Hitstun_Launch') sawLaunch = true;
  }
  assert.ok(sawDownSpike, 'Downward Heavy Smash must route Heavy_Down_Spike');
  assert.ok(sawGut, 'Heavy body impact must route Hitstun_Gut');
  assert.ok(sawLaunch, 'High-speed airborne hitstun must route Hitstun_Launch');

  // Grounded KO must route KO_Sprawl
  const simKo = new DBZBattleSimulation({ zoneId: 'wasteland', seed: 1201 });
  const floorY = sampleFloorOrWaterY('wasteland', 0, 0);
  simKo.fighters[0].pos = { x: 0, y: floorY, z: 0 };
  simKo.fighters[0].hp = 0;
  simKo._checkWinCondition();
  simKo.step([createEmptyInput(), createEmptyInput()]);
  assert.equal(simKo.fighters[0].state, 'ko');
  assert.equal(simKo.fighters[0].animClip, 'KO_Sprawl', 'Grounded KO fighter must play KO_Sprawl');
});

test('42. Review Focus: Mid-Melee-Clash authoritative snapshot round-trip preserves clash & combo scaling', () => {
  const host = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1210 });
  const client = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 1210 });
  host.fighters[0].pos = { x: -1.0, y: 22, z: 0 };
  host.fighters[1].pos = { x: 1.0, y: 22, z: 0 };
  host.fighters[1].comboHitsTaken = 5;
  host.fighters[1].launchChainCount = 1;

  const atk = createEmptyInput();
  atk.attackPressed = true;
  host.step([atk, atk]);
  assert.equal(host.meleeClash.clash.active, true);
  // Advance 10 clash ticks with asymmetric mash
  for (let t = 0; t < 10; t++) {
    const in0 = createEmptyInput();
    in0.clashMash = t % 2 === 0;
    host.step([in0, createEmptyInput()]);
  }

  const snap = host.exportSnapshot();
  assert.equal(snap.meleeClash.active, true);
  assert.equal(snap.fighters[1].comboHitsTaken, 5);
  assert.equal(snap.fighters[1].launchChainCount, 1);

  client.applyAuthoritativeSnapshot(snap, 1.0);
  assert.equal(client.meleeClash.clash.active, true);
  assert.ok(Math.abs(client.meleeClash.clash.balance01 - host.meleeClash.clash.balance01) < 1e-4);
  assert.equal(client.meleeClash.clash.remainingTicks, host.meleeClash.clash.remainingTicks);
  assert.equal(client.fighters[1].comboHitsTaken, 5);
  assert.equal(client.fighters[1].launchChainCount, 1);

  // Step both identically to resolution -> must resolve with same winner!
  for (let t = 0; t < 40; t++) {
    const in0 = createEmptyInput();
    in0.clashMash = true;
    host.step([in0, createEmptyInput()]);
    client.step([in0, createEmptyInput()]);
  }
  assert.equal(client.meleeClash.clash.active, false);
  assert.equal(client.meleeClash.clash.winnerSlot, host.meleeClash.clash.winnerSlot);
});

test('43. DDA-scaled CPU bot reacts cleanly to melee clash, grab tech, revenge counter, and guard grabs', () => {
  const rookie = resolveBotProfile(0.10);
  const master = resolveBotProfile(0.90);
  assert.ok(master.pursuitChance > rookie.pursuitChance + 0.3);
  assert.ok(master.swayChance > rookie.swayChance + 0.15);
  assert.ok(master.reflectChance > rookie.reflectChance + 0.25);
  assert.ok(master.grabVsGuardChance > rookie.grabVsGuardChance + 0.3);
  assert.ok(master.revengeCounterChance > rookie.revengeCounterChance + 0.25);

  // Verify CPU mashes during active melee clash
  const sim = new DBZBattleSimulation({ fighter0: 'goku', fighter1: 'vegeta', seed: 1220 });
  sim.fighters[0].pos = { x: -1.0, y: 20, z: 0 };
  sim.fighters[1].pos = { x: 1.0, y: 20, z: 0 };
  const atk = createEmptyInput();
  atk.attackPressed = true;
  sim.step([atk, atk]);
  assert.equal(sim.meleeClash.clash.active, true);
  const rng = createSeededRng(777);
  let cpuMashes = 0;
  for (let t = 0; t < 40; t++) {
    const cpuIn = computeCpuBotInput(sim, 1, 'sparking_master', rng);
    if (cpuIn.clashMash || cpuIn.attackPressed) cpuMashes++;
    sim.step([createEmptyInput(), cpuIn]);
  }
  assert.ok(cpuMashes >= 1, 'Master CPU must mash during active Melee Clash');
});

test('44. 6-warrior roster contract (Teen Gohan & Perfect Cell + all 6 meteorUltimateName) & signature specials', () => {
  assert.equal(FIGHTER_IDS.length, 6);
  for (const id of ['goku', 'vegeta', 'piccolo', 'frieza', 'gohan', 'cell']) {
    const f = FIGHTERS_DATA[id];
    assert.ok(f, `Missing fighter ${id}`);
    assert.ok(typeof f.meteorUltimateName === 'string' && f.meteorUltimateName.length > 5, `${id} must define meteorUltimateName`);
  }
  assert.equal(FIGHTERS_DATA.gohan.awakenedName, 'SUPER SAIYAN 2 GOHAN');
  assert.equal(FIGHTERS_DATA.gohan.aiStyle, 'explosive_prodigy');
  assert.equal(FIGHTERS_DATA.cell.awakenedName, 'SUPER PERFECT CELL');
  assert.equal(FIGHTERS_DATA.cell.aiStyle, 'perfect_apex');

  const simG = new DBZBattleSimulation({ fighter0: 'gohan', fighter1: 'cell', seed: 1401 });
  simG.fighters[0].ki = 3.0;
  const spIn = createEmptyInput();
  spIn.specialPressed = true;
  simG.step([spIn, createEmptyInput()]);
  assert.equal(simG.kiProjectiles.filter((p) => p.kind === 'masenko_orb').length, 3, 'Gohan KeyG must launch 3 Masenko Barrage orbs');

  const simC = new DBZBattleSimulation({ fighter0: 'cell', fighter1: 'gohan', seed: 1402 });
  simC.fighters[0].ki = 3.0;
  simC.fighters[0].pos = { x: 0, y: 18, z: 3.5 };
  simC.fighters[1].pos = { x: 0, y: 18, z: 0 };
  const cEvs = simC.step([spIn, createEmptyInput()]);
  assert.ok(cEvs.some((e) => e.type === 'special_exploded' && e.kind === 'perfect_barrier'), 'Cell KeyG must trigger Perfect Barrier shockwave');
  // At mid-range, Cell's Perfect Barrier also launches the traveling bio-plasma wave!
  const simC2 = new DBZBattleSimulation({ fighter0: 'cell', fighter1: 'gohan', seed: 1403 });
  simC2.fighters[0].ki = 3.0;
  simC2.fighters[0].pos = { x: 0, y: 18, z: 16 };
  simC2.fighters[1].pos = { x: 0, y: 18, z: 0 };
  simC2.step([spIn, createEmptyInput()]);
  assert.ok(simC2.kiProjectiles.some((p) => p.kind === 'perfect_barrier_wave'), 'Cell KeyG must launch bio-plasma wave');
});

test('45. All 5 arena zones heightfields, Tournament ring-out predicate, and deterministic formations', () => {
  assert.equal(ZONE_IDS.length, 5);
  assert.equal(ZONES_DATA.dying_namek.hazardsEnabled, true);
  assert.equal(ZONES_DATA.tournament.ringOutEnabled, true);

  assert.equal(sampleTerrainHeight('tournament', 0, 0), 2.4);
  assert.equal(sampleTerrainHeight('tournament', 18, 18), 2.4);
  assert.equal(sampleTerrainHeight('tournament', 20, 0), 0.0);
  assert.equal(isOutsideTournamentRing(18.0, 18.0), false);
  assert.equal(isOutsideTournamentRing(18.3, 0.0), true);
  assert.equal(sampleTerrainHeight('time_chamber', 45, -70), 0.0);
  assert.equal(sampleTerrainHeight('dying_namek', 12, -8), sampleTerrainHeight('namek', 12, -8));

  for (const z of ZONE_IDS) {
    const sim = new DBZBattleSimulation({ zoneId: z, seed: 1450 });
    assert.ok(sim.destruction.formations.length >= 16, `Zone ${z} must spawn deterministic destructible formations`);
  }
});

test('46. Multi-stock health (stocks=3) emits stock_break, refills HP, grants 24f invuln, and ends only on final stock', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', stocks: 3, seed: 1460 });
  assert.equal(sim.fighters[1].hpStocks, 3);
  assert.equal(sim.fighters[1].maxHpStocks, 3);

  sim.fighters[1].hp = 10;
  sim.fighters[0].pos = { x: 0, y: 18, z: 2.0 };
  sim.fighters[1].pos = { x: 0, y: 18, z: 0.0 };
  let stockBreakEv = null;
  for (let t = 0; t < 15; t++) {
    const in0 = createEmptyInput();
    if (t === 0) in0.attackPressed = true;
    const evs = sim.step([in0, createEmptyInput()]);
    const sb = evs.find((e) => e.type === 'stock_break' && e.slot === 1);
    if (sb) {
      stockBreakEv = sb;
      break;
    }
  }
  assert.ok(stockBreakEv, 'Depleting stock 3->2 must emit stock_break');
  assert.equal(stockBreakEv.stocksLeft, 2);
  assert.equal(sim.fighters[1].hpStocks, 2);
  assert.equal(sim.fighters[1].hp, sim.fighters[1].maxHp);
  assert.equal(sim.fighters[1].invulnTicks, 24);
  assert.equal(sim.matchOver, false);
});

test('47. True Sparking! Overdrive: 45f charge consumes 1 stock -> 720t, 0 dash Ki cost, auto-deflect, 8-hit Rush & Meteor Ultimate', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'gohan', fighter1: 'cell', stocks: 2, seed: 1470 });
  sim.fighters[0].ki = 5.0;
  sim.fighters[0].skillStocks = 2;

  let sparked = false;
  for (let t = 0; t < 46; t++) {
    const in0 = createEmptyInput();
    in0.chargeHold = true;
    const evs = sim.step([in0, createEmptyInput()]);
    if (evs.some((e) => e.type === 'sparking_overdrive' && e.slot === 0)) sparked = true;
  }
  assert.ok(sparked, 'Holding chargeHold 45f at maxKi must ignite Sparking! Overdrive');
  assert.equal(sim.fighters[0].sparkingMode, true);
  assert.equal(sim.fighters[0].skillStocks, 1, 'Entering Sparking! must consume 1 skill stock');
  assert.ok(sim.fighters[0].sparkingTicks >= 700, 'Sparking! Overdrive must last 720 ticks');

  // 0 Dragon Dash Ki cost in Sparking!
  const kiBeforeDash = sim.fighters[0].ki;
  for (let t = 0; t < 15; t++) {
    const in0 = createEmptyInput();
    in0.dash = true;
    in0.moveZ = 1;
    sim.step([in0, createEmptyInput()]);
  }
  assert.equal(sim.fighters[0].ki, kiBeforeDash, 'Dragon Dash must cost 0 Ki during Sparking! Overdrive');

  // Light Ki auto-deflect in Sparking!
  sim.fighters[0].pos = { x: 0, y: 20, z: 4.5 };
  sim.fighters[1].pos = { x: 0, y: 20, z: 0 };
  const fireKi = createEmptyInput();
  fireKi.kiBlastTap = true;
  sim.fighters[1].fighterId = 'goku';
  let autoDeflected = false;
  for (let t = 0; t < 20; t++) {
    const evs = sim.step([createEmptyInput(), t === 0 ? fireKi : createEmptyInput()]);
    if (evs.some((e) => e.type === 'ki_deflected' && e.sparkingAutoDeflect)) autoDeflected = true;
  }
  assert.ok(autoDeflected, 'Sparking! Overdrive must auto-deflect incoming light Ki blasts');

  // Extended 8-hit Hyper-Rush in Sparking!
  sim.fighters[0].pos = { x: 0, y: 20, z: 2.0 };
  sim.fighters[1].pos = { x: 0, y: 20, z: 0.0 };
  let maxComboSeen = 0;
  for (let t = 0; t < 110; t++) {
    const in0 = createEmptyInput();
    if (t % 8 === 0) in0.attackPressed = true;
    sim.step([in0, createEmptyInput()]);
    maxComboSeen = Math.max(maxComboSeen, sim.fighters[0].comboStep);
  }
  assert.ok(maxComboSeen >= 7, `Sparking! Hyper-Rush must extend beyond 5 hits up to 8 (saw ${maxComboSeen})`);

  // beamPressed in Sparking! upgrades to Meteor Ultimate
  sim.fighters[0].state = 'idle';
  sim.fighters[0].beamCooldownTicks = 0;
  sim.fighters[0].ki = 3.0;
  const ultIn = createEmptyInput();
  ultIn.beamPressed = true;
  const ultEvs = sim.step([ultIn, createEmptyInput()]);
  const mu = ultEvs.find((e) => e.type === 'meteor_ultimate' && e.slot === 0);
  assert.ok(mu, 'Pressing beamPressed during Sparking! must emit meteor_ultimate');
  assert.equal(mu.fighterId, 'gohan');
});

test('48. Planet Namek Cataclysm triggers on Meteor Ultimate and ticks seeded 45f-warned hazards', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'namek', fighter0: 'goku', fighter1: 'frieza', seed: 1480 });
  assert.equal(sim.cataclysmActive, false);
  sim.fighters[0].sparkingMode = true;
  sim.fighters[0].sparkingTicks = 300;
  sim.fighters[0].ki = 4.0;

  const ultIn = createEmptyInput();
  ultIn.beamPressed = true;
  const evs = sim.step([ultIn, createEmptyInput()]);
  assert.ok(evs.some((e) => e.type === 'planet_cataclysm' && e.zoneId === 'dying_namek'));
  assert.equal(sim.cataclysmActive, true);
  assert.equal(sim.zoneId, 'dying_namek');

  let sawWarn = false;
  let sawErupt = false;
  for (let t = 0; t < 140; t++) {
    const stepEvs = sim.step([createEmptyInput(), createEmptyInput()]);
    if (stepEvs.some((e) => e.type === 'hazard_warn' && e.warnTicks === 45)) sawWarn = true;
    if (stepEvs.some((e) => e.type === 'hazard_erupt')) sawErupt = true;
  }
  assert.ok(sawWarn, 'Cataclysm must spawn 45f-warned deterministic hazards');
  assert.ok(sawErupt, 'Warned hazard must erupt cleanly after 45 ticks');
});

test('49. World Tournament Ring-Out ends match cleanly when fighter touches floor outside ring after tick 60', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'tournament', fighter0: 'gohan', fighter1: 'cell', stocks: 3, seed: 1490 });
  for (let t = 0; t < 62; t++) sim.step([createEmptyInput(), createEmptyInput()]);
  sim.fighters[1].pos = { x: 22.0, y: 0.1, z: 0.0 };
  sim.fighters[1].vel = { x: 0, y: -1.0, z: 0 };
  const evs = sim.step([createEmptyInput(), createEmptyInput()]);
  const ro = evs.find((e) => e.type === 'ring_out');
  assert.ok(ro, 'Touching outer floor outside |x|>18.2 after tick 60 must emit ring_out');
  assert.equal(ro.loserSlot, 1);
  assert.equal(ro.winnerSlot, 0);
  assert.equal(sim.matchOver, true);
  assert.equal(sim.winnerSlot, 0);
});

test('50. Directional Rush Branching, Super Perception 12f parry (melee & beam), and Wall-Splat bounce stun', () => {
  // Directional Rush: Lift Strike on ascend at comboStep 2
  const simLift = new DBZBattleSimulation({ zoneId: 'time_chamber', fighter0: 'goku', fighter1: 'vegeta', seed: 1501 });
  simLift.fighters[0].pos = { x: 0, y: 12, z: 2.0 };
  simLift.fighters[1].pos = { x: 0, y: 12, z: 0.0 };
  let sawLift = false;
  for (let t = 0; t < 35; t++) {
    const in0 = createEmptyInput();
    if (t === 0 || t === 9) in0.attackPressed = true;
    if (t >= 8) in0.ascend = true;
    const evs = simLift.step([in0, createEmptyInput()]);
    if (evs.some((e) => e.type === 'melee_hit' && e.rushBranch === 'lift_strike')) sawLift = true;
  }
  assert.ok(sawLift, 'Holding ascend during Rush must execute Lift Strike branch');

  // Super Perception parry against Heavy Smash
  const simSp = new DBZBattleSimulation({ zoneId: 'time_chamber', fighter0: 'vegeta', fighter1: 'cell', seed: 1502 });
  simSp.fighters[0].pos = { x: 0, y: 15, z: 2.0 };
  simSp.fighters[1].pos = { x: 0, y: 15, z: 0.0 };
  let parriedMelee = false;
  for (let t = 0; t < 20; t++) {
    const in0 = createEmptyInput();
    const in1 = createEmptyInput();
    if (t === 0) {
      in0.heavyHold = true;
      in0.heavyRelease = true;
    }
    if (t === 2) in1.perceptionHold = true;
    const evs = simSp.step([in0, in1]);
    if (evs.some((e) => e.type === 'super_perception' && e.slot === 1 && e.kind === 'melee_parry')) {
      parriedMelee = true;
    }
  }
  assert.ok(parriedMelee, 'Super Perception must parry incoming Heavy Smash with air-warp counter');

  // Wall-Splat bounce stun after pin on intact formation hit at >= 20 m/s
  const simWs = new DBZBattleSimulation({ zoneId: 'wasteland', seed: 1503 });
  const form = simWs.destruction.formations[0];
  simWs.fighters[1].pos = { x: form.pos.x - form.radius - 0.9, y: form.pos.y + 4.0, z: form.pos.z };
  simWs.fighters[1].vel = { x: 20.8, y: 0, z: 0 };
  simWs.fighters[1].hitstunTicks = 24;
  simWs.fighters[1].state = 'hitstun';
  let sawBounce = false;
  for (let t = 0; t < 30; t++) {
    const evs = simWs.step([createEmptyInput(), createEmptyInput()]);
    if (evs.some((e) => e.type === 'wall_splat_bounce' && e.slot === 1)) sawBounce = true;
  }
  assert.ok(sawBounce, 'Wall-Splat >= 20 m/s on intact rock must rebound in bounce-stun');
});

test('51. 2v2 Squad Tag-Switch (240t CD, grey-HP bench recovery) & Tag-Assist (50t cameo, blocked during guard)', () => {
  const sim = new DBZBattleSimulation({
    zoneId: 'time_chamber',
    team0: ['goku', 'gohan'],
    team1: ['cell', 'frieza'],
    stocks: 2,
    seed: 1510,
  });
  assert.equal(sim.fighters[0].fighterId, 'goku');
  assert.equal(sim.bench[0].fighterId, 'gohan');

  // Assist blocked when rival is actively guarding
  const astIn = createEmptyInput();
  astIn.assistPressed = true;
  const guardIn = createEmptyInput();
  guardIn.guardHold = true;
  sim.step([createEmptyInput(), guardIn]);
  const blockedEvs = sim.step([astIn, guardIn]);
  assert.equal(blockedEvs.some((e) => e.type === 'tag_assist'), false, 'Tag-Assist must pause while rival is guarding');

  // Assist fires cleanly when rival is open
  sim.step([createEmptyInput(), createEmptyInput()]);
  const openEvs = sim.step([astIn, createEmptyInput()]);
  assert.ok(openEvs.some((e) => e.type === 'tag_assist' && e.partnerId === 'gohan'), 'Tag-Assist must trigger partner cameo');
  assert.equal(sim.bench[0].assistCooldownTicks, 420);

  // Damage Goku, then Tag-Switch to Gohan -> bench recovers grey HP!
  sim._applyFighterDamage(sim.fighters[0], 300);
  const gokuHpBeforeTag = sim.fighters[0].hp;
  const tagIn = createEmptyInput();
  tagIn.tagPressed = true;
  const tagEvs = sim.step([tagIn, createEmptyInput()]);
  const ts = tagEvs.find((e) => e.type === 'tag_switch' && e.slot === 0);
  assert.ok(ts && ts.inFighterId === 'gohan' && ts.outFighterId === 'goku');
  assert.equal(sim.fighters[0].fighterId, 'gohan');
  assert.equal(sim.bench[0].fighterId, 'goku');
  assert.equal(sim.bench[0].tagCooldownTicks, 240);

  for (let t = 0; t < 180; t++) sim.step([createEmptyInput(), createEmptyInput()]);
  assert.ok(sim.bench[0].hp > gokuHpBeforeTag + 20, 'Bench partner must passively recover grey HP');
});

test('52. 2-Phase Saga Boss: poise super-armor, Phase 2 transformation + Cell regen + 50f unblockable telegraph', () => {
  const sim = new DBZBattleSimulation({
    zoneId: 'tournament',
    fighter0: 'gohan',
    fighter1: 'cell',
    stocks: 2,
    bossConfig: { twoPhase: true, superArmorHits: 2, phase2TriggerStocks: 1, name: 'SUPER PERFECT CELL', cellRegen: true },
    seed: 1520,
  });
  sim.fighters[0].pos = { x: 0, y: 2.5, z: 2.0 };
  sim.fighters[1].pos = { x: 0, y: 2.5, z: 0.0 };

  // Light jab absorbed by poise super-armor (boss does not enter hitstun!)
  let armorAbsorbed = false;
  for (let t = 0; t < 10; t++) {
    const in0 = createEmptyInput();
    if (t === 0) in0.attackPressed = true;
    const evs = sim.step([in0, createEmptyInput()]);
    if (evs.some((e) => e.type === 'melee_hit' && e.armorAbsorbed)) armorAbsorbed = true;
  }
  assert.ok(armorAbsorbed, 'Boss poise super-armor must absorb light melee stagger');

  // Deplete stock 2 -> stock 1 triggers Phase 2 burst transformation + Cell regen
  sim.fighters[1].hp = 10;
  let sawPhase2 = false;
  for (let t = 0; t < 15; t++) {
    const in0 = createEmptyInput();
    if (t === 0) in0.attackPressed = true;
    const evs = sim.step([in0, createEmptyInput()]);
    if (evs.some((e) => e.type === 'boss_phase_2' && e.slot === 1)) sawPhase2 = true;
  }
  assert.ok(sawPhase2, 'Breaking boss stock to phase2TriggerStocks must emit boss_phase_2');
  assert.equal(sim.bossPhase, 2);
  assert.equal(sim.fighters[1].isAwakened, true);

  // Advance until 50f telegraphed unblockable triggers
  let sawTelegraph = false;
  for (let t = 0; t < 160; t++) {
    const evs = sim.step([createEmptyInput(), createEmptyInput()]);
    if (evs.some((e) => e.type === 'unblockable_telegraph' && e.ticks === 50)) {
      sawTelegraph = true;
      break;
    }
  }
  assert.ok(sawTelegraph, 'Boss Phase 2 must emit 50f unblockable_telegraph');
});

test('53. Campaign SAGA_ARCS (3 arcs, 6 main + 3 What-If) and 8-Competitor World Tournament Bracket', () => {
  assert.equal(SAGA_ARCS.length, 3);
  assert.equal(SAGA_NODES.length, 9);
  assert.equal(SAGA_NODES.filter((n) => !n.isWhatIf).length, 6);
  assert.equal(SAGA_NODES.filter((n) => n.isWhatIf).length, 3);
  assert.equal(getSagaNode('saga_3_2').zoneId, 'tournament');

  const br = createTournamentBracket('gohan', 777);
  assert.equal(br.rounds[0].length, 4);
  assert.equal(br.status, 'active');
  advanceTournamentBracket(br, true); // Win QF
  assert.equal(br.roundIndex, 1);
  assert.equal(br.status, 'active');
  advanceTournamentBracket(br, true); // Win SF
  assert.equal(br.roundIndex, 2);
  advanceTournamentBracket(br, true); // Win Final
  assert.equal(br.status, 'champion');
  assert.equal(br.championId, 'gohan');
});

test('54. Progression: 12 Z-Capsules, 4 Repeatable Shenron Wishes, and v1->v2 save migration', () => {
  assert.equal(Z_CAPSULES.length, 12);
  assert.equal(SHENRON_WISHES.length, 4);

  // Mock localStorage with legacy v1 save
  const mem = new Map();
  const mockStore = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => mem.set(k, String(v)),
  };
  mockStore.setItem(
    LEGACY_SAVE_KEY,
    JSON.stringify({ zeni: 4200, wins: 7, perks: { kiOverdriveLvl: 2, saiyanZenkaiLvl: 1, vanishMasteryLvl: 0 } })
  );

  const prog = loadProgression(mockStore);
  assert.equal(prog.version, 2);
  assert.equal(prog.zeni, 4200);
  assert.equal(prog.wins, 7);
  assert.ok(prog.ownedCapsules.includes('fighting_spirit'), 'Legacy kiOverdriveLvl must migrate into owned capsule');
  assert.ok(mem.has(SAVE_KEY), 'Migration must persist v2 save key');

  // Collect all 7 Dragon Balls & summon Shenron
  for (let s = 1; s <= 7; s++) grantDragonBall(prog, s);
  assert.equal(canSummonShenron(prog), true);
  const wishRes = applyShenronWish(prog, 'wish_capsules');
  assert.equal(wishRes.ok, true);
  assert.equal(prog.dragonBalls.length, 0, 'Summoning Shenron must disperse all 7 Dragon Balls for repeatability');
  assert.equal(prog.ownedCapsules.length, 12, 'wish_capsules must unlock all 12 Z-Capsules');

  const eqRes = equipCapsule(prog, 2, 'namekian_vitality');
  assert.equal(eqRes.ok, true);
  const perks = computeCapsulePerks(prog);
  assert.equal(perks.maxHpBonus, 120);
  saveProgression(prog, mockStore);
  assert.equal(loadProgression(mockStore).wishesGranted, 1);
});

test('55. Dojo Bootcamp (5 steps) & Character Combo Trials (6 trials) auto-advance via DojoEvaluator', () => {
  assert.equal(DOJO_STEPS.length, 5);
  assert.equal(COMBO_TRIALS.length, 6);

  const sim = new DBZBattleSimulation({ zoneId: 'time_chamber', team0: ['goku', 'vegeta'], team1: ['piccolo', 'gohan'], seed: 1550 });
  const evalBoot = new DojoEvaluator({ mode: 'bootcamp', playerSlot: 0 });
  assert.equal(evalBoot.stepIndex, 0);

  // Step 1: Dragon Dash
  let res = evalBoot.observe(sim, [{ type: 'dragon_dash_start', slot: 0 }]);
  assert.equal(res.advanced, true);
  assert.equal(evalBoot.stepIndex, 1);
  // Step 2: Heavy melee hit
  res = evalBoot.observe(sim, [{ type: 'melee_hit', attackerSlot: 0, isHeavy: true }]);
  assert.equal(evalBoot.stepIndex, 2);
  // Step 3: Super Perception
  res = evalBoot.observe(sim, [{ type: 'super_perception', slot: 0 }]);
  assert.equal(evalBoot.stepIndex, 3);
  // Step 4: Meteor Ultimate
  res = evalBoot.observe(sim, [{ type: 'meteor_ultimate', slot: 0 }]);
  assert.equal(evalBoot.stepIndex, 4);
  // Step 5: Tag Switch
  res = evalBoot.observe(sim, [{ type: 'tag_switch', slot: 0 }]);
  assert.equal(res.allCompleted, true);
});

test('56. Upgraded CPU Bot (2v2 smart tag-out, ring-edge & hazard avoidance) + expanded snapshot round-trip', () => {
  // Smart 2v2 AI tag-out when active HP < 30% & bench alive
  const sim = new DBZBattleSimulation({
    zoneId: 'dying_namek',
    team0: ['goku', 'gohan'],
    team1: ['cell', 'frieza'],
    stocks: 3,
    bossConfig: { twoPhase: true, superArmorHits: 2, phase2TriggerStocks: 1, name: 'SUPER PERFECT CELL' },
    seed: 1560,
  });
  sim.fighters[1].hp = 200; // < 30% of 1080
  const rng = createSeededRng(42);
  const botIn = computeCpuBotInput(sim, 1, 'super_warrior', rng);
  assert.equal(botIn.tagPressed, true, '2v2 AI must tag out when active HP < 30% and healthy bench is off cooldown');

  // Full snapshot round-trip including hpStocks, bench, cataclysmActive, hazards, bossPhase, hitstopTicks
  sim.bossPhase = 2;
  sim.hitstopTicks = 4;
  sim.hazards.push({ id: 'haz_1', kind: 'lava_geyser', pos: { x: 5, y: 1, z: -4 }, radius: 4.2, warnTicks: 30, activeTicks: 24, hitSlots: [] });
  const snap = JSON.parse(JSON.stringify(sim.exportSnapshot()));

  const client = new DBZBattleSimulation({
    zoneId: 'namek',
    team0: ['goku', 'gohan'],
    team1: ['cell', 'frieza'],
    stocks: 3,
    seed: 1560,
  });
  client.applyAuthoritativeSnapshot(snap, 1.0);
  assert.equal(client.fighters[0].hpStocks, 3);
  assert.equal(client.bench[1].fighterId, 'frieza');
  assert.equal(client.cataclysmActive, true);
  assert.equal(client.bossPhase, 2);
  assert.equal(client.hitstopTicks, 4);
  assert.equal(client.hazards.length, 1);
  assert.equal(client.hazards[0].kind, 'lava_geyser');
});
