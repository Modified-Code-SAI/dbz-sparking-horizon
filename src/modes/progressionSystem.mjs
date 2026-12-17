/**
 * Market-Ready Progression, 12 Equippable Z-Soul Capsules (3 Loadout Slots),
 * 16 Unlockable Achievements / Titles, Fighter Mastery XP & Save Persistence (v2).
 * Pure zero-DOM storage helpers (injected storage adapter for Node unit tests!).
 */

import { DEFAULT_PLAYER_SKILL } from '../sim/dynamicDifficulty.mjs';

export const SAVE_KEY_V2 = 'dbz_sparking_horizon_save_v2';
const LEGACY_SAVE_KEY = 'dbz_sparking_horizon_save_v1';

export const Z_SOUL_CATALOG = [
  { id: 'ki_overdrive', name: 'KI OVERDRIVE', tier: 'A', cost: 400, desc: '+22% Ki Charge speed', mods: { kiChargeBonus: 0.22 } },
  { id: 'saiyan_zenkai', name: 'SAIYAN ZENKAI', tier: 'S', cost: 650, desc: '+12% Awakened DMG', mods: { ssjDamageBonus: 0.12 } },
  { id: 'instant_vanish', name: 'INSTANT VANISH', tier: 'A', cost: 500, desc: '+2f Z-Vanish counter window', mods: { vanishWindowBonus: 2 } },
  { id: 'senzu_reserve', name: 'SENZU RESERVE', tier: 'A', cost: 550, desc: '+140 Max HP', mods: { maxHpBonus: 140 } },
  { id: 'kaioken_tempo', name: 'KAIOKEN TEMPO', tier: 'A', cost: 600, desc: '+9% Flight & Rush speed', mods: { speedBonus: 0.09 } },
  { id: 'gravity_weights', name: '10X GRAVITY WEIGHTS', tier: 'S', cost: 750, desc: '+9% Base Attack DMG', mods: { baseDamageBonus: 0.09 } },
  { id: 'namekian_regen', name: 'NAMEKIAN CELLS', tier: 'S', cost: 800, desc: 'Regen +8 HP/s out of hitstun', mods: { passiveHpRegen: 8.0 } },
  { id: 'steel_guard', name: 'WEIGHTED MANTLE', tier: 'B', cost: 450, desc: '-12% Guard chip damage', mods: { guardChipReduction: 0.12 } },
  { id: 'clash_overclock', name: 'LIMIT BREAKER CLASH', tier: 'S', cost: 700, desc: '+14% Clash push power', mods: { clashBonus: 0.14 } },
  { id: 'sparking_prodigy', name: 'SPARKING PRODIGY', tier: 'A', cost: 550, desc: 'Start battle with +1.5 Ki', mods: { startKiBonus: 1.5 } },
  { id: 'emperor_cruelty', name: 'EMPEROR CRUELTY', tier: 'S', cost: 900, desc: '+7% Base DMG & +1.0 Start Ki', mods: { baseDamageBonus: 0.07, startKiBonus: 1.0 } },
  { id: 'horizon_mastery', name: 'HORIZON SPIRIT', tier: 'S', cost: 1200, desc: '+100 HP, +15% Ki Charge, +1f Vanish', mods: { maxHpBonus: 100, kiChargeBonus: 0.15, vanishWindowBonus: 1 } },
];

export const ACHIEVEMENTS_CATALOG = [
  { id: 'first_victory', title: 'FIRST BLOOD', desc: 'Win your first battle', check: (p) => p.wins >= 1 },
  { id: 'ten_wins', title: 'Z-FIGHTER VETERAN', desc: 'Win 10 total matches', check: (p) => p.wins >= 10 },
  { id: 's_rank_ace', title: 'SPARKING PERFECTION', desc: 'Earn an S-Rank victory', check: (p) => (p.sRanks || 0) >= 1 },
  { id: 'combo_master', title: 'RUSH VIRTUOSO', desc: 'Land an 8+ hit combo', check: (p) => (p.bestCombo || 0) >= 8 },
  { id: 'clash_victor', title: 'BEAM OVERLOAD', desc: 'Win a Mid-Air Beam Clash', check: (p) => (p.beamClashesWon || 0) >= 1 },
  { id: 'vanish_shadow', title: 'AFTERIMAGE MASTER', desc: 'Land 10 lifetime Z-Vanishes', check: (p) => (p.vanishesLanded || 0) >= 10 },
  { id: 'rock_breaker', title: 'LANDSCAPE SHATTERER', desc: 'Shatter 25 arena formations', check: (p) => (p.rocksShattered || 0) >= 25 },
  { id: 'ring_out_king', title: 'RING-OUT SPECIALIST', desc: 'Score a World Tournament Ring-Out', check: (p) => (p.ringOuts || 0) >= 1 },
  { id: 'tournament_champ', title: 'TENKAICHI CHAMPION', desc: 'Win a World Martial Arts Tournament', check: (p) => (p.tournamentsWon || 0) >= 1 },
  { id: 'saga_half', title: 'NAMEK SURVIVOR', desc: 'Clear 4 Episode Battle chapters', check: (p) => Object.keys(p.campaignCleared || {}).length >= 4 },
  { id: 'saga_complete', title: 'LEGEND OF HORIZON', desc: 'Clear all 8 Episode Battle chapters', check: (p) => Object.keys(p.campaignCleared || {}).length >= 8 },
  { id: 'what_if_breaker', title: 'TIMELINE BREAKER', desc: 'Unlock a Secret What-If route', check: (p) => Object.keys(p.campaignWhatIf || {}).length >= 1 },
  { id: 'dojo_graduate', title: 'DOJO MASTER', desc: 'Complete all 8 Training Mastery Trials', check: (p) => (p.trialsCleared || []).length >= 8 },
  { id: 'survival_5', title: 'ZENKAI ENDURANCE', desc: 'Clear Wave 5 in Zenkai Survival', check: (p) => (p.bestSurvivalWave || 0) >= 5 },
  { id: 'capsule_collector', title: 'CAPSULE CORP VIP', desc: 'Own 5 or more Z-Soul Capsules', check: (p) => (p.ownedSouls || []).length >= 5 },
  { id: 'power_over_9000', title: 'OVER 25,000!', desc: 'Reach 25,000 Battle Power', check: (p) => (p.battlePower || 0) >= 25000 },
];

export function createDefaultProgression() {
  return {
    schemaVersion: 2,
    zeni: 2000,
    battlePower: 9001,
    wins: 0,
    losses: 0,
    sRanks: 0,
    bestCombo: 0,
    vanishesLanded: 0,
    beamClashesWon: 0,
    rocksShattered: 0,
    ringOuts: 0,
    tournamentsWon: 0,
    bestSurvivalWave: 0,
    playerSkill01: DEFAULT_PLAYER_SKILL,
    winStreak: 0,
    lossStreak: 0,
    ownedSouls: ['ki_overdrive'],
    equippedSouls: ['ki_overdrive'], // Up to 3 active slots
    campaignCleared: {}, // chapterId -> bestGrade
    campaignWhatIf: {}, // chapterId -> true
    trialsCleared: [], // trialId[]
    achievements: [], // achievementId[]
    unlockedTitles: ['Z-FIGHTER ROOKIE'],
    activeTitle: 'Z-FIGHTER ROOKIE',
    fighterMastery: {}, // fighterId -> xp
  };
}

export function loadProgressionV2(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  const base = createDefaultProgression();
  if (!storage) return base;
  try {
    const rawV2 = storage.getItem(SAVE_KEY_V2);
    if (rawV2) {
      const parsed = JSON.parse(rawV2);
      return {
        ...base,
        ...parsed,
        ownedSouls: Array.isArray(parsed.ownedSouls) ? parsed.ownedSouls : base.ownedSouls,
        equippedSouls: Array.isArray(parsed.equippedSouls) ? parsed.equippedSouls.slice(0, 3) : base.equippedSouls,
        campaignCleared: { ...base.campaignCleared, ...(parsed.campaignCleared || {}) },
        campaignWhatIf: { ...base.campaignWhatIf, ...(parsed.campaignWhatIf || {}) },
        trialsCleared: Array.isArray(parsed.trialsCleared) ? parsed.trialsCleared : [],
        achievements: Array.isArray(parsed.achievements) ? parsed.achievements : [],
        unlockedTitles: Array.isArray(parsed.unlockedTitles) ? parsed.unlockedTitles : base.unlockedTitles,
        fighterMastery: { ...(parsed.fighterMastery || {}) },
      };
    }
    // Migrate legacy v1 save seamlessly
    const rawV1 = storage.getItem(LEGACY_SAVE_KEY);
    if (rawV1) {
      const old = JSON.parse(rawV1);
      base.zeni = Math.max(base.zeni, Number(old.zeni || 0));
      base.battlePower = Math.max(base.battlePower, Number(old.battlePower || 9001));
      base.wins = Number(old.wins || 0);
      base.beamClashesWon = Number(old.beamClashesWon || 0);
      base.rocksShattered = Number(old.rocksShattered || 0);
      if (Number.isFinite(old.playerSkill01)) base.playerSkill01 = old.playerSkill01;
    }
  } catch (_) {}
  return base;
}

export function saveProgressionV2(prog, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return;
  try {
    storage.setItem(SAVE_KEY_V2, JSON.stringify(prog));
  } catch (_) {}
}

export function computeEquippedPerks(prog) {
  const perks = {
    kiChargeBonus: 0,
    ssjDamageBonus: 0,
    vanishWindowBonus: 0,
    baseDamageBonus: 0,
    speedBonus: 0,
    guardChipReduction: 0,
    passiveHpRegen: 0,
    startKiBonus: 0,
    maxHpBonus: 0,
    clashBonus: 0,
  };
  const equipped = Array.isArray(prog?.equippedSouls) ? prog.equippedSouls.slice(0, 3) : [];
  for (const sid of equipped) {
    const soul = Z_SOUL_CATALOG.find((z) => z.id === sid);
    if (!soul?.mods) continue;
    for (const [k, v] of Object.entries(soul.mods)) {
      perks[k] = (perks[k] || 0) + v;
    }
  }
  return perks;
}

export function buyOrToggleSoul(prog, soulId) {
  const soul = Z_SOUL_CATALOG.find((z) => z.id === soulId);
  if (!soul) return { ok: false, action: 'invalid' };
  const owned = new Set(prog.ownedSouls || []);
  if (!owned.has(soulId)) {
    if ((prog.zeni || 0) < soul.cost) return { ok: false, action: 'insufficient_zeni' };
    prog.zeni -= soul.cost;
    prog.battlePower = (prog.battlePower || 9001) + 950;
    prog.ownedSouls = [...owned, soulId];
    if ((prog.equippedSouls || []).length < 3) {
      prog.equippedSouls = [...(prog.equippedSouls || []), soulId];
    }
    return { ok: true, action: 'purchased', soul };
  }
  const eq = [...(prog.equippedSouls || [])];
  const idx = eq.indexOf(soulId);
  if (idx >= 0) {
    eq.splice(idx, 1);
    prog.equippedSouls = eq;
    return { ok: true, action: 'unequipped', soul };
  }
  if (eq.length >= 3) eq.shift();
  eq.push(soulId);
  prog.equippedSouls = eq;
  return { ok: true, action: 'equipped', soul };
}

export function evaluateAchievements(prog) {
  const unlocked = new Set(prog.achievements || []);
  const newlyUnlocked = [];
  for (const ach of ACHIEVEMENTS_CATALOG) {
    if (!unlocked.has(ach.id) && ach.check(prog)) {
      unlocked.add(ach.id);
      newlyUnlocked.push(ach);
      if (prog.unlockedTitles && !prog.unlockedTitles.includes(ach.title)) {
        prog.unlockedTitles.push(ach.title);
      }
    }
  }
  prog.achievements = [...unlocked];
  return newlyUnlocked;
}
