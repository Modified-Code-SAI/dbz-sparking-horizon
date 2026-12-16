import test from 'node:test';
import assert from 'node:assert/strict';

import { DBZBattleSimulation, createEmptyInput, PHYSICS } from '../src/sim/battleSim.mjs';
import { computeCpuBotInput } from '../src/sim/cpuBot.mjs';
import { createSeededRng } from '../src/sim/prng.mjs';
import { vLen, vDist, sampleTerrainHeight, getWaterLevel } from '../src/sim/math3d.mjs';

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
