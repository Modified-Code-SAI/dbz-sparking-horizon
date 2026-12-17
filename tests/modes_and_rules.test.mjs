/**
 * Market-Ready Full-Game Rules, 6-Warrior Roster, 4-Arena Physics,
 * Team Tag-Switch, Campaign, Tournament, Survival, Training, Progression & Input Tests.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { DBZBattleSimulation, createEmptyInput } from '../src/sim/battleSim.mjs';
import { FIGHTERS_DATA, FIGHTER_IDS, ZONES_DATA, ZONE_IDS } from '../src/sim/fightersData.mjs';
import { sampleTerrainHeight, isInsideTournamentRing } from '../src/sim/math3d.mjs';
import { computeCpuBotInput } from '../src/sim/cpuBot.mjs';
import { createSeededRng } from '../src/sim/prng.mjs';
import { CAMPAIGN_CHAPTERS, evaluateCampaignResult } from '../src/modes/campaignData.mjs';
import { TournamentManager } from '../src/modes/tournamentManager.mjs';
import { SurvivalManager } from '../src/modes/survivalManager.mjs';
import { TrainingDirector, MASTERY_TRIALS } from '../src/modes/trainingDirector.mjs';
import {
  Z_SOUL_CATALOG,
  ACHIEVEMENTS_CATALOG,
  createDefaultProgression,
  buyOrToggleSoul,
  computeEquippedPerks,
  evaluateAchievements,
  loadProgressionV2,
  saveProgressionV2,
} from '../src/modes/progressionSystem.mjs';
import { InputConfigStore, DEFAULT_KEYBINDS } from '../src/input/inputManager.mjs';

test('M1. 6-warrior roster contract includes Future Trunks (sword) & Teen Gohan (SSJ2) plus 4 arenas', () => {
  assert.equal(FIGHTER_IDS.length, 6);
  assert.ok(FIGHTERS_DATA.trunks.hasSword);
  assert.ok(FIGHTERS_DATA.trunks.meleeReachBonus >= 1.0);
  assert.ok(FIGHTERS_DATA.gohan.isSSJ2);
  assert.equal(FIGHTERS_DATA.gohan.awakenedBeamName, 'FATHER-SON KAMEHAMEHA');
  assert.deepEqual(ZONE_IDS, ['wasteland', 'namek', 'tournament', 'time_chamber']);
  assert.ok(ZONES_DATA.tournament.supportsRingOut);
});

test('M2. Future Trunks Shining Sword Slash fires 3 crescent blade waves & Teen Gohan fires Soaring Dragon Strike', () => {
  const simT = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'trunks', fighter1: 'frieza', seed: 101 });
  simT.fighters[0].ki = 3.0;
  const iT = createEmptyInput();
  iT.specialPressed = true;
  const evT = simT.step([iT, createEmptyInput()]);
  assert.ok(evT.some((e) => e.type === 'special_fired' && e.fighterId === 'trunks'));
  assert.equal(simT.kiProjectiles.filter((p) => p.kind === 'sword_slash').length, 3);

  const simG = new DBZBattleSimulation({ zoneId: 'time_chamber', fighter0: 'gohan', fighter1: 'goku', seed: 202 });
  simG.fighters[0].ki = 3.0;
  const iG = createEmptyInput();
  iG.specialPressed = true;
  const evG = simG.step([iG, createEmptyInput()]);
  assert.ok(evG.some((e) => e.type === 'special_fired' && e.fighterId === 'gohan'));
  assert.ok(simG.kiProjectiles.length >= 1);
});

test('M3. World Tournament raised ring heightfield and Ring-Out rule triggers ONLY when grounded outside bounds', () => {
  assert.equal(sampleTerrainHeight('tournament', 0, 0), 2.0);
  assert.equal(isInsideTournamentRing(10, -10), true);
  assert.equal(isInsideTournamentRing(22, 0), false);

  const sim = new DBZBattleSimulation({
    zoneId: 'tournament',
    fighter0: 'goku',
    fighter1: 'vegeta',
    rules: { ringOutEnabled: true, timeLimitSec: 180 },
  });
  // Airborne outside ring is LEGAL (no Ring-Out!)
  sim.fighters[1].pos = { x: 24, y: 8.0, z: 0 };
  sim.fighters[1].prevPos = { x: 24, y: 8.0, z: 0 };
  sim.fighters[1].isFlying = true;
  sim.fighters[1].isGrounded = false;
  sim.step([createEmptyInput(), createEmptyInput()]);
  assert.equal(sim.matchOver, false);

  // Grounded outside ring triggers instant Ring-Out KO!
  sim.fighters[1].pos = { x: 24, y: 0.0, z: 0 };
  sim.fighters[1].prevPos = { x: 24, y: 0.0, z: 0 };
  sim.fighters[1].vel = { x: 0, y: -4.0, z: 0 };
  sim.fighters[1].isFlying = false;
  sim.fighters[1].isGrounded = true;
  const evs = sim.step([createEmptyInput(), createEmptyInput()]);
  assert.equal(sim.matchOver, true);
  assert.equal(sim.winnerSlot, 0);
  assert.ok(evs.some((e) => e.type === 'ring_out' && e.winnerSlot === 0));
});

test('M4. Hyperbolic Time Chamber 10x gravity accelerates grounded fall faster than Earth wasteland', () => {
  const earth = new DBZBattleSimulation({ zoneId: 'wasteland', rules: { gravityMult: 1.0 } });
  const chamber = new DBZBattleSimulation({ zoneId: 'time_chamber', rules: { gravityMult: 1.85 } });
  for (const s of [earth, chamber]) {
    s.fighters[0].isFlying = false;
    s.fighters[0].isGrounded = false;
    s.fighters[0].pos = { x: 0, y: 12, z: 0 };
    s.fighters[0].vel = { x: 0, y: 0, z: 0 };
  }
  for (let i = 0; i < 12; i++) {
    earth.step([createEmptyInput(), createEmptyInput()]);
    chamber.step([createEmptyInput(), createEmptyInput()]);
  }
  assert.ok(chamber.fighters[0].vel.y < earth.fighters[0].vel.y - 3.0);
});

test('M5. Match Countdown Timer triggers countdown ticks and resolves Time-Up by higher HP%', () => {
  const sim = new DBZBattleSimulation({
    zoneId: 'wasteland',
    rules: { timeLimitSec: 2 },
  });
  sim.fighters[1].hp = 400; // Slot 0 has higher HP%
  let countdownSeen = false;
  let timeUpSeen = false;
  for (let t = 0; t < 130 && !sim.matchOver; t++) {
    const evs = sim.step([createEmptyInput(), createEmptyInput()]);
    if (evs.some((e) => e.type === 'timer_countdown_tick')) countdownSeen = true;
    if (evs.some((e) => e.type === 'time_up')) timeUpSeen = true;
  }
  assert.ok(countdownSeen);
  assert.ok(timeUpSeen);
  assert.equal(sim.matchOver, true);
  assert.equal(sim.winnerSlot, 0);
});

test('M6. 3v3 Team Battle supports Tag-Switch with bench recovery & automatic KO substitution', () => {
  const sim = new DBZBattleSimulation({
    zoneId: 'wasteland',
    team0: ['goku', 'trunks', 'gohan'],
    team1: ['vegeta', 'frieza'],
  });
  assert.equal(sim.teamBattle.isTeamBattle(), true);
  assert.equal(sim.fighters[0].fighterId, 'goku');
  sim.fighters[0].hp = 600;

  // Player requests Tag-Switch to slot 1 (Trunks)
  const i0 = createEmptyInput();
  i0.tagSwitchSlot = 1;
  const evs = sim.step([i0, createEmptyInput()]);
  assert.ok(evs.some((e) => e.type === 'tag_switch' && e.toFighterId === 'trunks'));
  assert.equal(sim.fighters[0].fighterId, 'trunks');

  // Bench Goku heals over 60 ticks (1 sec -> +20 HP)
  for (let k = 0; k < 60; k++) sim.step([createEmptyInput(), createEmptyInput()]);
  assert.ok(sim.teamBattle.teams[0][0].hp > 615);

  // KO active Vegeta on Team 1 -> Frieza auto-substitutes, match stays alive!
  sim.fighters[1].hp = 0;
  const evSub = sim.step([createEmptyInput(), createEmptyInput()]);
  assert.equal(sim.matchOver, false);
  assert.equal(sim.fighters[1].fighterId, 'frieza');
  assert.ok(evSub.some((e) => e.type === 'tag_switch' && e.forcedOnKo));

  // KO final member Frieza -> Match ends cleanly!
  sim.fighters[1].hp = 0;
  sim.step([createEmptyInput(), createEmptyInput()]);
  assert.equal(sim.matchOver, true);
  assert.equal(sim.winnerSlot, 0);
});

test('M7. Dynamic Crumbling Planet Namek triggers after shattering threshold formations', () => {
  const sim = new DBZBattleSimulation({
    zoneId: 'namek',
    rules: { volcanicThresholdShatters: 3 },
  });
  assert.equal(sim.matchRules.volcanicNamekActive, false);
  const forms = sim.destruction.formations.slice(0, 3);
  for (const f of forms) sim.destruction.shatterFormation(f, { x: 0, y: 0.2, z: 1 }, 10, [], 0);
  const evs = sim.step([createEmptyInput(), createEmptyInput()]);
  assert.equal(sim.matchRules.volcanicNamekActive, true);
  assert.ok(evs.some((e) => e.type === 'volcanic_namek_triggered'));
});

test('M8. Episode Battle has 8 Saga chapters and evaluates primary & What-If Sparking routes', () => {
  assert.equal(CAMPAIGN_CHAPTERS.length, 8);
  const ch1 = CAMPAIGN_CHAPTERS[0];
  const sim = new DBZBattleSimulation({ zoneId: ch1.zoneId, fighter0: ch1.playerFighter, fighter1: ch1.rivalFighter });
  const grade = { won: true, elapsedSec: 52, grade: 'S', maxCombo: 7, hpPct: 0.72, vanishesLanded: 2, perfectGuards: 1 };
  const res = evaluateCampaignResult(ch1, grade, sim);
  assert.equal(res.cleared, true);
  assert.equal(res.whatIfCleared, true);
  assert.ok(res.zeniReward > ch1.zeniReward);
});

test('M9. World Martial Arts Tournament advances 8-seed bracket from Quarterfinals -> Champion', () => {
  const tm = new TournamentManager();
  const qf = tm.startTournament({ playerFighterId: 'trunks', ringOutEnabled: true, seed: 42 });
  assert.equal(qf.roundLabel, 'QUARTERFINALS');
  const r1 = tm.recordPlayerMatchResult(true);
  assert.equal(r1.done, false);
  assert.equal(r1.nextMatch.roundLabel, 'SEMIFINALS');
  const r2 = tm.recordPlayerMatchResult(true);
  assert.equal(r2.nextMatch.roundLabel, 'GRAND FINALS');
  const r3 = tm.recordPlayerMatchResult(true);
  assert.equal(r3.done, true);
  assert.equal(r3.wonTournament, true);
  assert.equal(r3.roundReached, 'WORLD CHAMPION');
});

test('M10. Zenkai Survival escalates waves, carries healed HP, and computes rewards on defeat', () => {
  const sm = new SurvivalManager();
  const w1 = sm.start({ playerFighterId: 'gohan', seed: 123 });
  assert.equal(w1.wave, 1);
  const res1 = sm.recordWaveResult({ won: true, remainingHp: 300, grade: 'S', score: 8200 });
  assert.equal(res1.ended, false);
  assert.equal(res1.nextWave.wave, 2);
  assert.ok(res1.healedToHp > 700);
  const res2 = sm.recordWaveResult({ won: false, remainingHp: 0, grade: 'C', score: 1500 });
  assert.equal(res2.ended, true);
  assert.equal(res2.wavesCleared, 1);
  assert.ok(res2.zeniReward >= 700);
});

test('M11. Training Dojo dummy behaviors and 8 Guided Mastery Trials validate real sim events', () => {
  assert.equal(MASTERY_TRIALS.length, 8);
  const sim = new DBZBattleSimulation({
    zoneId: 'time_chamber',
    rules: { trainingMode: true, trainingDummyBehavior: 'guard', autoRefillHp: true, autoRefillKi: true },
  });
  const rng = createSeededRng(77);
  const dummyIn = computeCpuBotInput(sim, 1, 'super_warrior', rng);
  assert.equal(dummyIn.guardHold, true);

  const td = new TrainingDirector();
  td.startTrial(6); // Trial 7: Signature Special
  const res = td.observeEvents(sim, [{ type: 'special_fired', slot: 0 }]);
  assert.ok(res?.completed);
});

test('M12. Progression v2: 12 Z-Soul Capsules, 3-slot loadout, 16 Achievements & save round-trip', () => {
  assert.equal(Z_SOUL_CATALOG.length, 12);
  assert.equal(ACHIEVEMENTS_CATALOG.length, 16);
  const mem = new Map();
  const mockStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };
  const prog = createDefaultProgression();
  prog.zeni = 5000;
  prog.wins = 1;
  prog.sRanks = 1;
  prog.tournamentsWon = 1;
  assert.equal(buyOrToggleSoul(prog, 'senzu_reserve').ok, true);
  assert.equal(buyOrToggleSoul(prog, 'saiyan_zenkai').ok, true);
  const perks = computeEquippedPerks(prog);
  assert.equal(perks.maxHpBonus, 140);
  assert.ok(perks.ssjDamageBonus >= 0.12);
  const achs = evaluateAchievements(prog);
  assert.ok(achs.some((a) => a.id === 'first_victory'));
  assert.ok(achs.some((a) => a.id === 'tournament_champ'));
  saveProgressionV2(prog, mockStorage);
  const loaded = loadProgressionV2(mockStorage);
  assert.equal(loaded.tournamentsWon, 1);
  assert.ok(loaded.equippedSouls.includes('senzu_reserve'));
});

test('M13. InputConfigStore supports conflict-free keybind remapping & standard Gamepad decoding', () => {
  const mem = new Map();
  const mockStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };
  const store = new InputConfigStore(mockStorage);
  assert.equal(store.binds.superBeam, DEFAULT_KEYBINDS.superBeam);
  // Swap superBeam ('KeyQ') with special ('KeyG') cleanly
  store.rebind('superBeam', 'KeyG');
  assert.equal(store.binds.superBeam, 'KeyG');
  assert.equal(store.binds.special, 'KeyQ');

  // Decode mock Xbox Gamepad (RT + Y = Super Beam, Left stick forward)
  const fakeBtns = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  fakeBtns[7] = { pressed: true, value: 1 }; // RT
  fakeBtns[3] = { pressed: true, value: 1 }; // Y
  const decoded = store.pollGamepadSnapshot({
    id: 'Xbox Wireless Controller',
    axes: [0.0, -0.9, 0, 0],
    buttons: fakeBtns,
  });
  assert.equal(decoded.beamPressed, true);
  assert.ok(decoded.moveZ > 0.8);
  assert.equal(store.activeDevice, 'gamepad');
});
