/**
 * Market-Ready Progression, 12 Equippable Z-Soul Capsules (3 Loadout Slots),
 * 16 Unlockable Achievements / Titles, Fighter Mastery XP & Save Persistence (v2).
 * Pure zero-DOM storage helpers (injected storage adapter for Node unit tests!).
 */

import { DEFAULT_PLAYER_SKILL } from '../sim/dynamicDifficulty.mjs';
import {
  SHENRON_BALL_COUNT,
  SHENRON_WISHES,
  createDefaultShenronState,
  ensureShenronState,
  awardDragonBall,
  canSummonShenron,
  getAvailableWishes,
  summonShenronWish,
} from './shenronAltar.mjs';

export {
  SHENRON_BALL_COUNT,
  SHENRON_WISHES,
  createDefaultShenronState,
  ensureShenronState,
  awardDragonBall,
  canSummonShenron,
  getAvailableWishes,
  summonShenronWish,
};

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

export const MASTERY_RANKS = Object.freeze([
  { rank: 'D', title: 'NOVICE FIGHTER', minBp: 0, minFighterXp: 0, colorHex: '#94a3b8' },
  { rank: 'C', title: 'EARTH DEFENDER', minBp: 12000, minFighterXp: 400, colorHex: '#38bdf8' },
  { rank: 'B', title: 'ELITE WARRIOR', minBp: 18000, minFighterXp: 1000, colorHex: '#34d399' },
  { rank: 'A', title: 'SUPER WARRIOR', minBp: 26000, minFighterXp: 1900, colorHex: '#a78bfa' },
  { rank: 'S', title: 'SPARKING ACE', minBp: 38000, minFighterXp: 3200, colorHex: '#fbbf24' },
  { rank: 'Z', title: 'LEGENDARY Z-WARRIOR', minBp: 55000, minFighterXp: 5000, colorHex: '#f97316' },
  { rank: 'Z-GOD', title: 'SPARKING HORIZON GOD', minBp: 80000, minFighterXp: 7500, colorHex: '#f43f5e' },
]);

export const UNLOCKABLE_TECHNIQUES = Object.freeze([
  { id: 'goku_warp_meteor', fighterId: 'goku', name: 'WARP METEOR FINISHER', minRank: 'B', desc: 'Enhanced Z-Burst follow-up & Meteor Down-Slam mastery' },
  { id: 'vegeta_final_impact', fighterId: 'vegeta', name: 'FINAL IMPACT VOLLEY', minRank: 'B', desc: 'High-pressure Lucora Volley into Gut-Stun cancel' },
  { id: 'piccolo_light_grenade', fighterId: 'piccolo', name: 'LIGHT GRENADE TRAP', minRank: 'B', desc: 'Extended Hellzone converge & Super Perception mastery' },
  { id: 'frieza_death_saucer', fighterId: 'frieza', name: 'EMPEROR DEATH SAUCER', minRank: 'B', desc: 'Homing crimson slash cadence & air superiority' },
  { id: 'trunks_heat_dome', fighterId: 'trunks', name: 'HEAT DOME COUNTER', minRank: 'B', desc: 'Blade parry counter-burst & Up-Launcher combo route' },
  { id: 'gohan_lightning_dragon', fighterId: 'gohan', name: 'LIGHTNING DRAGON BURST', minRank: 'B', desc: 'SSJ2 Sparking rush extension & Stagger-Break surge' },
  { id: 'cell_solar_barrier', fighterId: 'cell', name: 'SOLAR BARRIER OVERDRIVE', minRank: 'B', desc: 'Armored Perfect Barrier blast & Solar Kamehameha mastery' },
]);

export const UNLOCKABLE_FORMS = Object.freeze([
  { id: 'goku_end_of_z', fighterId: 'goku', name: 'END-OF-Z MASTER GI', minRank: 'A', altCostume: 1 },
  { id: 'vegeta_royal_pride', fighterId: 'vegeta', name: 'ROYAL TRAINING ARMOR', minRank: 'A', altCostume: 1 },
  { id: 'piccolo_unweighted', fighterId: 'piccolo', name: 'UNWEIGHTED NAMEKIAN', minRank: 'A', altCostume: 1 },
  { id: 'frieza_golden_emperor', fighterId: 'frieza', name: 'GOLDEN EMPEROR FORM', minRank: 'S', altCostume: 1, raidBossUnlock: 'emperor_frieza_raid' },
  { id: 'trunks_slate_vanguard', fighterId: 'trunks', name: 'FUTURE SLATE COMBAT', minRank: 'A', altCostume: 1 },
  { id: 'gohan_turtle_hermit', fighterId: 'gohan', name: 'TURTLE HERMIT PRODIGY', minRank: 'S', altCostume: 1, raidBossUnlock: 'ascended_gohan_raid' },
  { id: 'cell_crimson_carapace', fighterId: 'cell', name: 'CRIMSON BIO-CARAPACE', minRank: 'S', altCostume: 1, raidBossUnlock: 'super_perfect_cell_raid' },
]);

function rankIndexByCode(code) {
  return Math.max(0, MASTERY_RANKS.findIndex((r) => r.rank === code));
}

export function getMasteryRank(battlePower = 9001) {
  const bp = Math.max(0, Number(battlePower || 0));
  let idx = 0;
  for (let i = 0; i < MASTERY_RANKS.length; i++) {
    if (bp >= MASTERY_RANKS[i].minBp) idx = i;
  }
  const cur = MASTERY_RANKS[idx];
  const next = MASTERY_RANKS[idx + 1] || null;
  const progress01 = next
    ? Math.max(0, Math.min(1, (bp - cur.minBp) / Math.max(1, next.minBp - cur.minBp)))
    : 1.0;
  return {
    ...cur,
    tierIndex: idx,
    nextRank: next?.rank || null,
    nextBp: next?.minBp || null,
    progress01: +progress01.toFixed(3),
  };
}

export function getFighterMasteryRank(prog, fighterId) {
  const xp = Math.max(0, Number(prog?.fighterMastery?.[fighterId] || 0));
  let idx = 0;
  for (let i = 0; i < MASTERY_RANKS.length; i++) {
    if (xp >= MASTERY_RANKS[i].minFighterXp) idx = i;
  }
  const cur = MASTERY_RANKS[idx];
  const next = MASTERY_RANKS[idx + 1] || null;
  const progress01 = next
    ? Math.max(0, Math.min(1, (xp - cur.minFighterXp) / Math.max(1, next.minFighterXp - cur.minFighterXp)))
    : 1.0;
  return {
    ...cur,
    fighterId,
    xp,
    tierIndex: idx,
    nextRank: next?.rank || null,
    nextXp: next?.minFighterXp || null,
    progress01: +progress01.toFixed(3),
  };
}

export function getUnlockedTechniques(prog, fighterId = null) {
  const explicit = new Set(prog?.unlockedTechniques || []);
  return UNLOCKABLE_TECHNIQUES.filter((t) => {
    if (fighterId && t.fighterId !== fighterId) return false;
    if (explicit.has(t.id)) return true;
    return getFighterMasteryRank(prog, t.fighterId).tierIndex >= rankIndexByCode(t.minRank);
  });
}

export function getUnlockedForms(prog, fighterId = null) {
  const explicit = new Set(prog?.unlockedForms || []);
  const defeatedBosses = new Set(prog?.raidBossesDefeated || []);
  return UNLOCKABLE_FORMS.filter((fm) => {
    if (fighterId && fm.fighterId !== fighterId) return false;
    if (explicit.has(fm.id)) return true;
    if (fm.raidBossUnlock && defeatedBosses.has(fm.raidBossUnlock)) return true;
    return getFighterMasteryRank(prog, fm.fighterId).tierIndex >= rankIndexByCode(fm.minRank);
  });
}

export function awardFighterMastery(prog, fighterId, baseXp = 350, { raidBossId = null, bountyMultiplier = 1.0 } = {}) {
  if (!prog || !fighterId) return null;
  if (!prog.fighterMastery) prog.fighterMastery = {};
  if (!Array.isArray(prog.unlockedTechniques)) prog.unlockedTechniques = [];
  if (!Array.isArray(prog.unlockedForms)) prog.unlockedForms = [];
  if (!Array.isArray(prog.raidBossesDefeated)) prog.raidBossesDefeated = [];

  const prevTech = new Set(getUnlockedTechniques(prog, fighterId).map((t) => t.id));
  const prevForms = new Set(getUnlockedForms(prog, fighterId).map((f) => f.id));

  const xpAdded = Math.max(0, Math.round(baseXp * Math.max(1.0, bountyMultiplier)));
  prog.fighterMastery[fighterId] = (prog.fighterMastery[fighterId] || 0) + xpAdded;
  if (raidBossId && !prog.raidBossesDefeated.includes(raidBossId)) {
    prog.raidBossesDefeated.push(raidBossId);
  }

  const nowTech = getUnlockedTechniques(prog, fighterId);
  const nowForms = getUnlockedForms(prog, fighterId);
  const newlyUnlockedTechniques = nowTech.filter((t) => !prevTech.has(t.id));
  const newlyUnlockedForms = nowForms.filter((f) => !prevForms.has(f.id));
  for (const t of newlyUnlockedTechniques) {
    if (!prog.unlockedTechniques.includes(t.id)) prog.unlockedTechniques.push(t.id);
  }
  for (const f of newlyUnlockedForms) {
    if (!prog.unlockedForms.includes(f.id)) prog.unlockedForms.push(f.id);
  }

  return {
    fighterId,
    xpAdded,
    totalXp: prog.fighterMastery[fighterId],
    rankInfo: getFighterMasteryRank(prog, fighterId),
    globalRank: getMasteryRank(prog.battlePower),
    newlyUnlockedTechniques,
    newlyUnlockedForms,
  };
}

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
    unlockedTechniques: [],
    unlockedForms: [],
    raidBossesDefeated: [],
    shenronSurgesTriggered: 0,
    superParriesLanded: 0,
    dramaticFinishesLanded: 0,
    shenron: createDefaultShenronState(),
  };
}

export function loadProgressionV2(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  const base = createDefaultProgression();
  if (!storage) return base;
  try {
    const rawV2 = storage.getItem(SAVE_KEY_V2);
    if (rawV2) {
      const parsed = JSON.parse(rawV2);
      const merged = {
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
        unlockedTechniques: Array.isArray(parsed.unlockedTechniques) ? parsed.unlockedTechniques : [],
        unlockedForms: Array.isArray(parsed.unlockedForms) ? parsed.unlockedForms : [],
        raidBossesDefeated: Array.isArray(parsed.raidBossesDefeated) ? parsed.raidBossesDefeated : [],
      };
      ensureShenronState(merged);
      return merged;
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

export function grantShenronWish(prog, wishId) {
  return summonShenronWish(prog, wishId, { zSoulCatalog: Z_SOUL_CATALOG });
}
