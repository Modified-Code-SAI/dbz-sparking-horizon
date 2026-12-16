import test from 'node:test';
import assert from 'node:assert/strict';

import { DBZBattleSimulation, createEmptyInput, PHYSICS } from '../src/sim/battleSim.mjs';
import { computeCpuBotInput, resolveBotProfile } from '../src/sim/cpuBot.mjs';
import { DynamicDifficultyDirector, DEFAULT_PLAYER_SKILL, MIN_SKILL, MAX_SKILL } from '../src/sim/dynamicDifficulty.mjs';
import { createSeededRng } from '../src/sim/prng.mjs';
import { vLen, vDist, sampleTerrainHeight, sampleFloorOrWaterY, getWaterLevel } from '../src/sim/math3d.mjs';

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

test('13. Zone switch cleanly swaps terrain heightfield, water level, and 18 zone formations', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', seed: 105 });
  assert.equal(sim.destruction.formations.length, 18);
  assert.equal(getWaterLevel('wasteland'), -1.6);
  sim.reset({ zoneId: 'namek', fighter0: 'piccolo', fighter1: 'frieza', seed: 105 });
  assert.equal(sim.zoneId, 'namek');
  assert.equal(getWaterLevel('namek'), 0.4);
  assert.equal(sim.destruction.formations.length, 18);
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
