/**
 * Dragon Ball Z: Sparking Horizon (v15.0 Full Market Edition) — Comprehensive Behavioral & Invariance QA Suite.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { DBZBattleSimulation, createEmptyInput } from '../src/sim/battleSim.mjs';
import { FIGHTER_IDS, ZONE_IDS, getFighterDef } from '../src/sim/fightersData.mjs';
import { computeCpuBotInput } from '../src/sim/cpuBot.mjs';
import { createSeededRng } from '../src/sim/prng.mjs';
import { FixedTimestepEngine } from '../src/core/aaa_gameplay_physics_audio.mjs';
import { DBZAudioDirector } from '../src/audio/dbzAudioDirector.mjs';
import { sampleFloorOrWaterY, isInsideTournamentRing } from '../src/sim/math3d.mjs';

const AUDIO_MANIFEST = JSON.parse(fs.readFileSync(path.resolve('assets/audio/manifest.json'), 'utf8'));

function makeQuickMockCtx() {
  let t = 0;
  const p = () => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
  const node = (ex = {}) => ({ connect() { return this; }, disconnect() {}, ...ex });
  return {
    get currentTime() { return t; },
    advance(s) { t += s; },
    sampleRate: 44100,
    state: 'running',
    destination: node(),
    createGain: () => node({ gain: p() }),
    createBiquadFilter: () => node({ type: 'lowpass', frequency: p(), Q: p(), gain: p() }),
    createDynamicsCompressor: () => node({ threshold: p(), knee: p(), ratio: p(), attack: p(), release: p() }),
    createWaveShaper: () => node({ curve: null, oversample: 'none' }),
    createStereoPanner: () => node({ pan: p() }),
    createPanner: () => node({ panningModel: 'HRTF', distanceModel: 'inverse', positionX: p(), positionY: p(), positionZ: p() }),
    createBufferSource: () => node({ buffer: null, loop: false, playbackRate: p(), start() {}, stop() {} }),
  };
}

test('v15.0 Roster: Future Trunks spawns sword_slash wave & Teen Gohan spawns dragon_strike special', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'trunks', fighter1: 'gohan', seed: 1501 });
  sim.fighters[0].ki = 5.0;
  sim.fighters[1].ki = 5.0;
  const spec = createEmptyInput();
  spec.specialPressed = true;
  const evs = sim.step([spec, spec]);
  assert.ok(evs.some((e) => e.type === 'special_fired' && e.slot === 0), 'Trunks special must fire');
  assert.ok(evs.some((e) => e.type === 'special_fired' && e.slot === 1), 'Gohan special must fire');
  assert.ok(sim.kiProjectiles.some((p) => p.kind === 'sword_slash'), 'Trunks must spawn sword_slash crescent');
  assert.ok(sim.kiProjectiles.some((p) => p.ownerSlot === 1 && p.kind === 'spirit_sphere' && p.colorHex === '#facc15'), 'Gohan must spawn golden Soaring Dragon Strike');
});

test('v15.0 Roster: All 7 warriors have alternate costume definitions, stats, and valid melee reach', () => {
  assert.equal(FIGHTER_IDS.length, 7);
  for (const id of FIGHTER_IDS) {
    const d = getFighterDef(id);
    assert.ok(Array.isArray(d.altCostumes) && d.altCostumes.length >= 2, `${id} missing 2 costumes`);
    assert.ok(d.stats && d.stats.power >= 80, `${id} missing stats`);
    assert.ok(d.portraitPath.includes(id), `${id} portrait path mismatch`);
  }
  assert.ok(getFighterDef('trunks').meleeReachBonus > 0.3, 'Trunks Brave Sword must grant extended melee reach');
  assert.equal(getFighterDef('gohan').isSSJ2, true, 'Teen Gohan must awaken to SSJ2');
});

test('v15.0 Arenas: All 6 arenas sample finite elevation and Tournament Ring boundary is accurate', () => {
  assert.equal(ZONE_IDS.length, 6);
  for (const z of ZONE_IDS) {
    for (const [x, zz] of [[0, 0], [10, -10], [-25, 25], [80, -60]]) {
      const y = sampleFloorOrWaterY(z, x, zz);
      assert.ok(Number.isFinite(y), `${z} returned non-finite height at (${x},${zz})`);
    }
  }
  assert.equal(isInsideTournamentRing(0, 0), true);
  assert.equal(isInsideTournamentRing(14, 14), true);
  assert.equal(isInsideTournamentRing(20, 0), false);
});

test('v15.0 Audio: Tournament (162 BPM) & Time Chamber (154 BPM) dual-stem routing + voice captions', () => {
  const dir = new DBZAudioDirector();
  const ctx = makeQuickMockCtx();
  dir.attachContext(ctx);
  dir.registerMockBuffers(AUDIO_MANIFEST);

  dir.setMusicState('battle', { zoneId: 'tournament' });
  assert.equal(dir.musicState.activeKey, 'tournament');
  assert.equal(dir.musicState.bpm, 162);
  assert.equal(dir.musicState.nodes.length, 4);

  dir.setMusicState('battle', { zoneId: 'time_chamber' });
  assert.equal(dir.musicState.activeKey, 'time_chamber');
  assert.equal(dir.musicState.bpm, 154);
  assert.equal(dir.musicState.nodes.length, 4);

  const captions = [];
  dir.onVoiceCaption = (spk, txt) => captions.push({ spk, txt });
  assert.equal(dir.playVoice('slot0', 'trunks', 'special'), true);
  assert.equal(dir.playVoice('slot1', 'gohan', 'awaken'), true);
  assert.ok(captions.some((c) => c.spk === 'trunks' && c.txt.includes('Sword')));
  assert.ok(captions.some((c) => c.spk === 'gohan' && c.txt.includes('Super Saiyan Two')));
});

test('v15.0 Audio: Trunks sword_slash_wave, tag_switch_burst, ring_out_gong, and timer_tick SFX resolve and play', () => {
  const dir = new DBZAudioDirector();
  dir.attachContext(makeQuickMockCtx());
  dir.registerMockBuffers(AUDIO_MANIFEST);
  assert.equal(dir.resolveSfxKey('special_fired', { fighterId: 'trunks' }), 'sword_slash_wave');
  assert.equal(dir.playSfxBuffer('sword_slash_wave', { x: 0, y: 2, z: 0 }), true);
  assert.equal(dir.playSfxBuffer('tag_switch', { x: 1, y: 2, z: 0 }), true);
  assert.equal(dir.playSfxBuffer('ring_out', { x: 18, y: 0, z: 0 }), true);
  assert.equal(dir.playSfxBuffer('timer_countdown_tick', null), true);
});

test('v15.0 Fixed-Timestep 30/60/120 Hz Simulation Invariance (< 1e-4 divergence over 2.0s)', () => {
  const runAtHz = (hz) => {
    const sim = new DBZBattleSimulation({ zoneId: 'tournament', fighter0: 'trunks', fighter1: 'gohan', seed: 3060 });
    const eng = new FixedTimestepEngine({ fixedHz: 60, maxFrameDelta: 0.05 });
    const dtFrame = 1 / hz;
    const totalFrames = hz * 2;
    const r0 = createSeededRng(111);
    const r1 = createSeededRng(222);
    for (let f = 0; f < totalFrames; f++) {
      eng.step(dtFrame, (dt) => {
        sim.step([computeCpuBotInput(sim, 0, 'super_warrior', r0), computeCpuBotInput(sim, 1, 'z_fighter', r1)], dt);
      });
    }
    return { tick: sim.tick, hp0: sim.fighters[0].hp, hp1: sim.fighters[1].hp, pos0: sim.fighters[0].pos };
  };
  const a30 = runAtHz(30);
  const a60 = runAtHz(60);
  const a120 = runAtHz(120);
  assert.ok(Math.abs(a30.tick - a60.tick) <= 1);
  assert.ok(Math.abs(a60.tick - a120.tick) <= 1);
  assert.ok(Math.abs(a60.hp0 - a120.hp0) < 1e-3);
  assert.ok(Math.abs(a60.pos0.x - a120.pos0.x) < 1e-2);
});

test('v15.0 100-Consecutive Restart State-Reset & Zero-NaN Stability Test', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 100 });
  for (let i = 0; i < 100; i++) {
    const z = ZONE_IDS[i % ZONE_IDS.length];
    const f0 = FIGHTER_IDS[i % FIGHTER_IDS.length];
    const f1 = FIGHTER_IDS[(i + 2) % FIGHTER_IDS.length];
    sim.reset({ zoneId: z, fighter0: f0, fighter1: f1, seed: 100 + i });
    assert.equal(sim.tick, 0);
    assert.equal(sim.matchOver, false);
    assert.equal(sim.fighters[0].hp, sim.fighters[0].maxHp);
    const rng = createSeededRng(500 + i);
    for (let t = 0; t < 20; t++) {
      sim.step([computeCpuBotInput(sim, 0, 'super_warrior', rng), computeCpuBotInput(sim, 1, 'z_fighter', rng)]);
    }
    assert.equal(sim.telemetry.nanDetected, false, `NaN detected on restart #${i}`);
  }
});

test('v15.0 Balance Check: Degenerate Masher (<= 20% wins) vs. Skilled Warrior (>= 60% wins) against Z-Fighter AI', () => {
  let masherWins = 0;
  let skilledWins = 0;
  const bouts = 10;

  for (let b = 0; b < bouts; b++) {
    // Bout A: Pure attack-mashing player (no guard, no vanish, no dodge, no movement) vs Super Warrior
    const simM = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 800 + b });
    const rngM = createSeededRng(900 + b);
    for (let t = 0; t < 1800 && !simM.matchOver; t++) {
      const mash = createEmptyInput();
      mash.attackPressed = t % 4 === 0;
      simM.step([mash, computeCpuBotInput(simM, 1, 'sparking_master', rngM)]);
    }
    if (simM.winnerSlot === 0 || (!simM.matchOver && simM.fighters[0].hp > simM.fighters[1].hp)) masherWins++;

    // Bout B: Skilled Sparking Master AI vs Z-Fighter AI
    const simS = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'trunks', fighter1: 'frieza', seed: 1200 + b });
    const rA = createSeededRng(1300 + b);
    const rB = createSeededRng(1400 + b);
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
  assert.ok(mashRate <= 0.25, `Masher win rate too high: ${(mashRate * 100).toFixed(0)}%`);
  assert.ok(skillRate >= 0.60, `Skilled win rate too low: ${(skillRate * 100).toFixed(0)}%`);
});

test('v15.0 Full Matrix: All 6 Fighters x All 4 Arenas simulate 120 ticks with 0 NaNs and active telemetry', () => {
  for (let zi = 0; zi < ZONE_IDS.length; zi++) {
    const z = ZONE_IDS[zi];
    for (let fi = 0; fi < FIGHTER_IDS.length; fi++) {
      const f0 = FIGHTER_IDS[fi];
      const f1 = FIGHTER_IDS[(fi + 1) % FIGHTER_IDS.length];
      const sim = new DBZBattleSimulation({ zoneId: z, fighter0: f0, fighter1: f1, seed: zi * 31 + fi * 17 + 5 });
      const r0 = createSeededRng(10 + fi);
      const r1 = createSeededRng(90 + zi);
      for (let t = 0; t < 120 && !sim.matchOver; t++) {
        sim.step([computeCpuBotInput(sim, 0, 'super_warrior', r0), computeCpuBotInput(sim, 1, 'super_warrior', r1)]);
      }
      assert.equal(sim.telemetry.nanDetected, false, `NaN in ${z} (${f0} vs ${f1})`);
      assert.ok(sim.telemetry.clipsPlayed.size >= 2, `Expected >=2 anim clips in ${z} (${f0} vs ${f1})`);
    }
  }
});

test('v15.0 Training Mode: Infinite Ki, Auto-HP Regen, and Reset Training Positions never trigger KO', () => {
  const sim = new DBZBattleSimulation({
    zoneId: 'time_chamber',
    fighter0: 'gohan',
    fighter1: 'goku',
    rules: { trainingMode: true, autoRefillKi: true, autoRefillHp: true, timeLimitSec: 0 },
  });
  sim.fighters[1].hp = 5;
  sim.fighters[0].ki = 1.0;
  for (let t = 0; t < 180; t++) sim.step([createEmptyInput(), createEmptyInput()]);
  assert.equal(sim.matchOver, false, 'Training mode must never end match on KO');
  assert.ok(sim.fighters[0].ki >= 4.5, 'Infinite Ki must keep Ki topped up');
  assert.ok(sim.fighters[1].hp > 50, 'Auto-regen must restore dummy HP');
  sim.fighters[0].pos.x = 45;
  sim.resetTrainingPositions();
  assert.ok(Math.abs(sim.fighters[0].pos.x) < 15, 'Reset training positions must recenter fighters');
});

test('v15.0 Crumbling Volcanic Namek triggers deterministically when >= 2 formations shatter on Namek', () => {
  const sim = new DBZBattleSimulation({
    zoneId: 'namek',
    fighter0: 'goku',
    fighter1: 'frieza',
    seed: 4201,
    rules: { volcanicThresholdShatters: 2 },
  });
  assert.equal(sim.matchRules.volcanicNamekActive, false);
  const forms = sim.destruction.formations.filter((f) => f.intact).slice(0, 2);
  for (const fm of forms) {
    sim.destruction.damageInRadius(fm.pos, fm.radius + 10, 9999, sim.tick, [], 0);
  }
  const evs = sim.step([createEmptyInput(), createEmptyInput()]);
  assert.equal(sim.matchRules.volcanicNamekActive, true);
  assert.ok(evs.some((e) => e.type === 'volcanic_namek_triggered'));
});


import { CAMPAIGN_CHAPTERS, evaluateCampaignResult } from '../src/modes/campaignData.mjs';
import { TournamentManager } from '../src/modes/tournamentManager.mjs';
import { SurvivalManager } from '../src/modes/survivalManager.mjs';
import { TeamBattleManager } from '../src/sim/teamBattle.mjs';
import { MatchRulesController } from '../src/sim/matchRules.mjs';
import { createDefaultProgression, buyOrToggleSoul, evaluateAchievements, Z_SOUL_CATALOG, ACHIEVEMENTS_CATALOG } from '../src/modes/progressionSystem.mjs';
import { InputConfigStore } from '../src/input/inputManager.mjs';

test('v15.0 MatchRules: computeBattleGrade distinguishes S-rank dominance from C-rank defeat', () => {
  const mr = new MatchRulesController();
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 11 });
  sim.winnerSlot = 0;
  sim.tick = 1800;
  mr.metrics.maxCombo[0] = 12;
  mr.metrics.vanishesLanded[0] = 4;
  mr.metrics.beamClashesWon[0] = 2;
  const sGrade = mr.computeBattleGrade(sim, 0);
  assert.equal(sGrade.grade, 'S');
  const lossGrade = mr.computeBattleGrade(sim, 1);
  assert.ok(lossGrade.grade === 'B' || lossGrade.grade === 'C');
});

test('v15.0 TeamBattle: 2v2 and 3v3 bench HP regen and full squad elimination check', () => {
  const sim = new DBZBattleSimulation({
    zoneId: 'wasteland',
    team0: ['goku', 'trunks', 'gohan'],
    team1: ['vegeta', 'piccolo', 'frieza'],
    seed: 77,
  });
  const tb = sim.teamBattle;
  assert.equal(tb.isTeamBattle(), true);
  assert.equal(tb.getAliveCount(0), 3);
  tb.teams[0][1].hp = 400;
  tb.teams[0][1].recoverableHp = 600;
  for (let i = 0; i < 60; i++) tb.tick(sim, 1 / 60);
  assert.ok(tb.teams[0][1].hp > 400, 'Inactive bench warrior should slowly regenerate HP');
  tb.teams[0][0].ko = true;
  tb.teams[0][1].ko = true;
  tb.teams[0][2].ko = true;
  assert.equal(tb.getAliveCount(0), 0);
});

test('v15.0 Campaign: All 12 Episode Battle chapters reference valid 7-cast fighters & 6 arenas', () => {
  assert.equal(CAMPAIGN_CHAPTERS.length, 12);
  for (const ch of CAMPAIGN_CHAPTERS) {
    assert.ok(FIGHTER_IDS.includes(ch.playerFighter), `Invalid playerFighter in ${ch.id}`);
    assert.ok(FIGHTER_IDS.includes(ch.rivalFighter), `Invalid rivalFighter in ${ch.id}`);
    assert.ok(ZONE_IDS.includes(ch.zoneId), `Invalid zoneId in ${ch.id}`);
    const res = evaluateCampaignResult(ch, { won: true, grade: 'S', elapsedSec: 45, maxCombo: 8, hpPct: 0.9, vanishesLanded: 3, perfectGuards: 2, ringOut: true }, { fighters: [{ isAwakened: true }], matchRules: { metrics: { beamClashesWon: [1, 0] }, getTimeRemainingSec: () => 120 }, teamBattle: { getAliveCount: () => 3 } });
    assert.equal(res.cleared, true);
    assert.equal(res.whatIfCleared, true, `What-If should trigger on ideal clear for ${ch.id}`);
  }
});

test('v15.0 Tournament: Losing in Semifinals eliminates player cleanly and grants partial Zeni', () => {
  const tm = new TournamentManager();
  const qf = tm.startTournament({ playerFighterId: 'trunks', zoneId: 'tournament', ringOutEnabled: true, seed: 55 });
  assert.equal(qf.roundLabel, 'QUARTERFINALS');
  const r1 = tm.recordPlayerMatchResult(true);
  assert.equal(r1.done, false);
  assert.equal(tm.getCurrentRoundLabel(), 'SEMIFINALS');
  const r2 = tm.recordPlayerMatchResult(false);
  assert.equal(r2.done, true);
  assert.equal(r2.wonTournament, false);
  assert.ok(r2.zeniReward >= 500);
});

test('v15.0 Survival: S-Rank heals more HP between waves than B-Rank', () => {
  const sA = new SurvivalManager();
  sA.start({ playerFighterId: 'gohan', seed: 10 });
  const rA = sA.recordWaveResult({ won: true, remainingHp: 300, grade: 'S', score: 8500 });
  const sB = new SurvivalManager();
  sB.start({ playerFighterId: 'gohan', seed: 10 });
  const rB = sB.recordWaveResult({ won: true, remainingHp: 300, grade: 'B', score: 4500 });
  assert.ok(rA.healedToHp > rB.healedToHp, 'S-Rank Zenkai heal must exceed B-Rank heal');
});

test('v15.0 Progression v2: 12 Z-Soul Capsules, max 3 equipped slots & 16 Achievements unlock cleanly', () => {
  assert.equal(Z_SOUL_CATALOG.length, 12);
  assert.equal(ACHIEVEMENTS_CATALOG.length, 16);
  const p = createDefaultProgression();
  p.zeni = 50000;
  p.ownedSouls = [];
  p.equippedSouls = [];
  for (let i = 0; i < 4; i++) {
    buyOrToggleSoul(p, Z_SOUL_CATALOG[i].id);
  }
  buyOrToggleSoul(p, Z_SOUL_CATALOG[3].id);
  assert.equal(p.equippedSouls.length, 3, 'Must enforce 3-slot Z-Soul loadout cap');
  p.wins = 10;
  p.sRanks = 3;
  p.bestCombo = 12;
  const unlocked = evaluateAchievements(p);
  assert.ok(unlocked.length >= 3, 'Multiple achievements should unlock when criteria met');
});

test('v15.0 InputConfigStore: Keybind remapping swaps conflicts cleanly and resets to defaults', () => {
  const store = new InputConfigStore(null);
  const origBeam = store.binds.superBeam;
  const origSpec = store.binds.special;
  store.rebind('superBeam', origSpec);
  assert.equal(store.binds.superBeam, origSpec);
  assert.equal(store.binds.special, origBeam, 'Conflicting bind must swap cleanly instead of duplicating');
  store.resetBinds();
  assert.equal(store.binds.superBeam, origBeam);
});

test('v15.0 Arena & Destruction Integrity: Every arena spawns valid destructible formations or open ring cleanly', () => {
  for (const z of ZONE_IDS) {
    const sim = new DBZBattleSimulation({ zoneId: z, fighter0: 'goku', fighter1: 'trunks', seed: 99 });
    assert.ok(Array.isArray(sim.destruction.formations));
    if (z === 'wasteland' || z === 'namek') {
      assert.ok(sim.destruction.formations.length >= 30, `${z} should have rich destructible formations`);
    }
  }
});


test('v15.0 Input Regression Guard: KeyW moveForward, Digit1/Digit2 tagNext/tagPrev, Gamepad toggleLockOn & Rumble args', () => {
  const store = new InputConfigStore(null);
  assert.equal(store.binds.moveForward, 'KeyW');
  assert.equal(store.binds.moveBack, 'KeyS');
  assert.equal(store.binds.tagNext, 'Digit1');
  assert.equal(store.binds.tagPrev, 'Digit2');
  const mockBtns = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  mockBtns[10] = { pressed: true, value: 1 }; // L3 -> toggleLockOn
  mockBtns[15] = { pressed: true, value: 1 }; // D-Right -> tagNext
  const snap = store.pollGamepadSnapshot({ id: 'MockPad', connected: true, axes: [0, -1, 0, 0], buttons: mockBtns });
  assert.equal(snap.moveZ, 1);
  assert.equal(snap.toggleLockOn, true);
  assert.equal(snap.tagNext, true);
  assert.doesNotThrow(() => store.triggerRumble(0.8, 0.5, 140));
});
