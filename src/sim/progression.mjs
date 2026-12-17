/**
 * Dragon Balls, Shenron Repeatable Wishes, 12 Z-Capsules Deck Crafting &
 * Persistent Save Migration (`dbz_sparking_horizon_save_v1` -> `v2`).
 * Pure ES module — safe in headless Node tests and browser localStorage.
 */

import { DEFAULT_PLAYER_SKILL } from './dynamicDifficulty.mjs';
import { SAGA_NODES } from './campaignData.mjs';

export const LEGACY_SAVE_KEY = 'dbz_sparking_horizon_save_v1';
export const SAVE_KEY = 'dbz_sparking_horizon_save_v2';

export const Z_CAPSULES = [
  // OFFENSE (3)
  {
    id: 'saiyan_zenkai',
    name: 'SAIYAN ZENKAI BOOST',
    category: 'offense',
    cost: 500,
    shortDesc: '+10% Awakened Damage',
    effects: { ssjDamageBonus: 0.10 },
  },
  {
    id: 'meteor_breaker',
    name: 'METEOR BREAKER CORE',
    category: 'offense',
    cost: 900,
    shortDesc: '+12% Heavy & Beam Damage',
    effects: { damageBonus: 0.12 },
  },
  {
    id: 'sparking_surge',
    name: 'SPARKING! LIMIT BREAKER',
    category: 'offense',
    cost: 1100,
    shortDesc: '+3s Sparking! Overdrive',
    effects: { sparkingDurationBonus: 180 },
  },
  // KI (3)
  {
    id: 'ki_overdrive',
    name: 'KI OVERDRIVE TURBINE',
    category: 'ki',
    cost: 500,
    shortDesc: '+25% Ki Charge Speed',
    effects: { kiChargeBonus: 0.25 },
  },
  {
    id: 'fighting_spirit',
    name: 'FIGHTING SPIRIT SPARK',
    category: 'ki',
    cost: 1000,
    shortDesc: 'Start +1.0 Ki & +1 Stock',
    effects: { startKiBonus: 1.0, startSkillStockBonus: 1 },
  },
  {
    id: 'dragon_flow',
    name: 'DRAGON FLOW EFFICIENCY',
    category: 'ki',
    cost: 800,
    shortDesc: '-30% Dragon Dash Ki Drain',
    effects: { dashKiCostMult: 0.70 },
  },
  // DEFENSE (3)
  {
    id: 'vanish_mastery',
    name: 'INSTANT VANISH MASTERY',
    category: 'defense',
    cost: 600,
    shortDesc: '+2f Z-Vanish & Perception',
    effects: { vanishWindowBonus: 2 },
  },
  {
    id: 'namekian_vitality',
    name: 'NAMEKIAN VITALITY CELL',
    category: 'defense',
    cost: 850,
    shortDesc: '+120 Max HP per Stock',
    effects: { maxHpBonus: 120 },
  },
  {
    id: 'iron_guard',
    name: 'IRON GUARD BARRIER',
    category: 'defense',
    cost: 750,
    shortDesc: '-35% Blocked Chip Damage',
    effects: { guardChipMult: 0.65 },
  },
  // TAG (3)
  {
    id: 'tag_synergy',
    name: 'SQUAD TAG SYNERGY',
    category: 'tag',
    cost: 700,
    shortDesc: '-25% Tag-Switch Cooldown',
    effects: { tagCooldownMult: 0.75 },
  },
  {
    id: 'rapid_assist',
    name: 'RAPID ASSIST CALL-IN',
    category: 'tag',
    cost: 750,
    shortDesc: '-25% Partner Assist Cooldown',
    effects: { assistCooldownMult: 0.75 },
  },
  {
    id: 'senzu_bench',
    name: 'SENZU BENCH RECOVERY',
    category: 'tag',
    cost: 950,
    shortDesc: '+50% Bench Grey-HP Regen',
    effects: { benchRegenMult: 1.50 },
  },
];

export const SHENRON_WISHES = [
  {
    id: 'wish_zeni',
    title: 'GRANT ME VAST FORTUNE',
    subtitle: 'Receive +3,000 Zeni immediately for Capsule crafting',
    rewardTag: '+3,000 ZENI',
  },
  {
    id: 'wish_power',
    title: 'UNLEASH HIDDEN POTENTIAL',
    subtitle: '+2,500 Battle Power & unlock 2 random Z-Capsules',
    rewardTag: '+2,500 BP + 2 CAPSULES',
  },
  {
    id: 'wish_unlock',
    title: 'AWAKEN ALL WHAT-IF TIMELINES',
    subtitle: 'Unlock Teen Gohan, Perfect Cell & all 3 What-If Sparking Nodes + 1,000 Zeni',
    rewardTag: 'ALL WHAT-IF + 1,000 ZENI',
  },
  {
    id: 'wish_capsules',
    title: 'CAPSULE CORP TREASURY',
    subtitle: 'Unlock every Z-Capsule in the 12-Capsule Vault + 1,200 Zeni',
    rewardTag: 'ALL 12 CAPSULES + 1,200 ZENI',
  },
];

export const DEFAULT_PROGRESSION = {
  version: 2,
  zeni: 1500,
  battlePower: 9001,
  wins: 0,
  beamClashesWon: 0,
  rocksShattered: 0,
  tournamentsWon: 0,
  wishesGranted: 0,
  playerSkill01: DEFAULT_PLAYER_SKILL,
  winStreak: 0,
  lossStreak: 0,
  dragonBalls: [], // Unique stars 1..7
  unlockedFighters: ['goku', 'vegeta', 'piccolo', 'frieza', 'gohan', 'cell'],
  completedSagaNodes: [],
  unlockedWhatIfNodes: [],
  completedDojoSteps: [],
  completedComboTrials: [],
  ownedCapsules: ['saiyan_zenkai', 'ki_overdrive', 'vanish_mastery'],
  equippedCapsules: ['saiyan_zenkai', 'ki_overdrive', null],
  perks: {
    kiOverdriveLvl: 0,
    saiyanZenkaiLvl: 0,
    vanishMasteryLvl: 0,
  },
};

function cloneDefaults() {
  return {
    ...DEFAULT_PROGRESSION,
    dragonBalls: [...DEFAULT_PROGRESSION.dragonBalls],
    unlockedFighters: [...DEFAULT_PROGRESSION.unlockedFighters],
    completedSagaNodes: [...DEFAULT_PROGRESSION.completedSagaNodes],
    unlockedWhatIfNodes: [...DEFAULT_PROGRESSION.unlockedWhatIfNodes],
    completedDojoSteps: [...DEFAULT_PROGRESSION.completedDojoSteps],
    completedComboTrials: [...DEFAULT_PROGRESSION.completedComboTrials],
    ownedCapsules: [...DEFAULT_PROGRESSION.ownedCapsules],
    equippedCapsules: [...DEFAULT_PROGRESSION.equippedCapsules],
    perks: { ...DEFAULT_PROGRESSION.perks },
  };
}

function getStorage(storageOverride) {
  if (storageOverride) return storageOverride;
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch (_) {}
  return null;
}

function normalizeProgression(raw) {
  const base = cloneDefaults();
  if (!raw || typeof raw !== 'object') return base;

  const merged = {
    ...base,
    ...raw,
    version: 2,
    dragonBalls: Array.isArray(raw.dragonBalls)
      ? Array.from(new Set(raw.dragonBalls.map((n) => Math.trunc(Number(n))).filter((n) => n >= 1 && n <= 7))).sort((a, b) => a - b)
      : base.dragonBalls,
    unlockedFighters: Array.isArray(raw.unlockedFighters) && raw.unlockedFighters.length > 0
      ? Array.from(new Set([...base.unlockedFighters, ...raw.unlockedFighters]))
      : base.unlockedFighters,
    completedSagaNodes: Array.isArray(raw.completedSagaNodes) ? Array.from(new Set(raw.completedSagaNodes)) : [],
    unlockedWhatIfNodes: Array.isArray(raw.unlockedWhatIfNodes) ? Array.from(new Set(raw.unlockedWhatIfNodes)) : [],
    completedDojoSteps: Array.isArray(raw.completedDojoSteps) ? Array.from(new Set(raw.completedDojoSteps)) : [],
    completedComboTrials: Array.isArray(raw.completedComboTrials) ? Array.from(new Set(raw.completedComboTrials)) : [],
    ownedCapsules: Array.isArray(raw.ownedCapsules)
      ? Array.from(new Set([...base.ownedCapsules, ...raw.ownedCapsules]))
      : base.ownedCapsules,
    equippedCapsules: Array.isArray(raw.equippedCapsules)
      ? [raw.equippedCapsules[0] || null, raw.equippedCapsules[1] || null, raw.equippedCapsules[2] || null]
      : base.equippedCapsules,
    perks: { ...base.perks, ...(raw.perks || {}) },
  };

  return merged;
}

export function loadProgression(storageOverride = null) {
  const store = getStorage(storageOverride);
  if (!store) return cloneDefaults();

  try {
    const rawV2 = store.getItem(SAVE_KEY);
    if (rawV2) {
      return normalizeProgression(JSON.parse(rawV2));
    }
    // Seamless migration from legacy dbz_sparking_horizon_save_v1!
    const rawV1 = store.getItem(LEGACY_SAVE_KEY);
    if (rawV1) {
      const legacy = JSON.parse(rawV1);
      const migrated = normalizeProgression(legacy);
      // Carry forward legacy perk investments into starter Z-Capsules + bonus Zeni refund if upgraded
      if (migrated.perks.kiOverdriveLvl > 0 && !migrated.ownedCapsules.includes('fighting_spirit')) {
        migrated.ownedCapsules.push('fighting_spirit');
      }
      if (migrated.perks.saiyanZenkaiLvl > 0 && !migrated.ownedCapsules.includes('meteor_breaker')) {
        migrated.ownedCapsules.push('meteor_breaker');
      }
      if (migrated.perks.vanishMasteryLvl > 0 && !migrated.ownedCapsules.includes('iron_guard')) {
        migrated.ownedCapsules.push('iron_guard');
      }
      saveProgression(migrated, store);
      return migrated;
    }
  } catch (_) {}

  return cloneDefaults();
}

export function saveProgression(prog, storageOverride = null) {
  const store = getStorage(storageOverride);
  const normalized = normalizeProgression(prog);
  if (store) {
    try {
      store.setItem(SAVE_KEY, JSON.stringify(normalized));
    } catch (_) {}
  }
  return normalized;
}

/**
 * Grants a Dragon Ball (1..7). If the requested star is already owned, automatically awards the
 * lowest missing star so players never get stuck on duplicate drops. If all 7 are already held,
 * grants +400 Zeni overflow bonus.
 */
export function grantDragonBall(prog, star = null) {
  if (!prog) return { granted: false, star: null, overflowZeni: 0 };
  if (!Array.isArray(prog.dragonBalls)) prog.dragonBalls = [];
  const held = new Set(prog.dragonBalls);

  let targetStar = Number.isInteger(star) && star >= 1 && star <= 7 ? star : null;
  if (!targetStar || held.has(targetStar)) {
    targetStar = null;
    for (let s = 1; s <= 7; s++) {
      if (!held.has(s)) {
        targetStar = s;
        break;
      }
    }
  }

  if (targetStar !== null) {
    prog.dragonBalls.push(targetStar);
    prog.dragonBalls.sort((a, b) => a - b);
    return { granted: true, star: targetStar, overflowZeni: 0, allSeven: prog.dragonBalls.length >= 7 };
  }

  prog.zeni = (prog.zeni || 0) + 400;
  return { granted: false, star: null, overflowZeni: 400, allSeven: true };
}

export function canSummonShenron(prog) {
  if (!prog || !Array.isArray(prog.dragonBalls)) return false;
  const unique = new Set(prog.dragonBalls.filter((s) => s >= 1 && s <= 7));
  return unique.size >= 7;
}

export function applyShenronWish(prog, wishId) {
  if (!canSummonShenron(prog)) {
    return { ok: false, reason: 'Collect all 7 Dragon Balls first.' };
  }
  const wish = SHENRON_WISHES.find((w) => w.id === wishId);
  if (!wish) {
    return { ok: false, reason: `Unknown wish: ${wishId}` };
  }

  // Consume all 7 Dragon Balls (Shenron disperses them so wishes are endlessly repeatable!)
  prog.dragonBalls = [];
  prog.wishesGranted = (prog.wishesGranted || 0) + 1;
  if (!Array.isArray(prog.ownedCapsules)) prog.ownedCapsules = [];
  if (!Array.isArray(prog.unlockedWhatIfNodes)) prog.unlockedWhatIfNodes = [];
  if (!Array.isArray(prog.unlockedFighters)) prog.unlockedFighters = ['goku', 'vegeta', 'piccolo', 'frieza', 'gohan', 'cell'];

  let summary = '';
  if (wishId === 'wish_zeni') {
    prog.zeni = (prog.zeni || 0) + 3000;
    summary = '+3,000 Zeni granted!';
  } else if (wishId === 'wish_power') {
    prog.battlePower = (prog.battlePower || 9001) + 2500;
    const locked = Z_CAPSULES.filter((c) => !prog.ownedCapsules.includes(c.id));
    const unlockedNow = locked.slice(0, 2);
    for (const c of unlockedNow) prog.ownedCapsules.push(c.id);
    summary = unlockedNow.length > 0
      ? `+2,500 Battle Power & unlocked ${unlockedNow.map((c) => c.name).join(', ')}!`
      : '+2,500 Battle Power & +800 Zeni mastery bonus!';
    if (unlockedNow.length === 0) prog.zeni = (prog.zeni || 0) + 800;
  } else if (wishId === 'wish_unlock') {
    for (const fid of ['gohan', 'cell']) {
      if (!prog.unlockedFighters.includes(fid)) prog.unlockedFighters.push(fid);
    }
    for (const node of SAGA_NODES) {
      if (node.isWhatIf && !prog.unlockedWhatIfNodes.includes(node.id)) {
        prog.unlockedWhatIfNodes.push(node.id);
      }
    }
    prog.zeni = (prog.zeni || 0) + 1000;
    summary = 'All What-If Sparking branches & fighters awakened (+1,000 Zeni)!';
  } else if (wishId === 'wish_capsules') {
    for (const c of Z_CAPSULES) {
      if (!prog.ownedCapsules.includes(c.id)) prog.ownedCapsules.push(c.id);
    }
    prog.zeni = (prog.zeni || 0) + 1200;
    summary = 'All 12 Z-Capsules unlocked (+1,200 Zeni)!';
  }

  return { ok: true, wishId, title: wish.title, summary };
}

export function buyCapsule(prog, capsuleId) {
  if (!prog) return { ok: false, reason: 'No progression state.' };
  const cap = Z_CAPSULES.find((c) => c.id === capsuleId);
  if (!cap) return { ok: false, reason: 'Unknown capsule.' };
  if (!Array.isArray(prog.ownedCapsules)) prog.ownedCapsules = [];
  if (prog.ownedCapsules.includes(cap.id)) return { ok: true, alreadyOwned: true };
  if ((prog.zeni || 0) < cap.cost) return { ok: false, reason: 'Insufficient Zeni.' };
  prog.zeni -= cap.cost;
  prog.ownedCapsules.push(cap.id);
  return { ok: true, capsule: cap };
}

export function equipCapsule(prog, slotIndex, capsuleId) {
  if (!prog || slotIndex < 0 || slotIndex > 2) {
    return { ok: false, reason: 'Invalid capsule slot (must be 0..2).' };
  }
  if (!Array.isArray(prog.equippedCapsules)) prog.equippedCapsules = [null, null, null];
  if (!capsuleId) {
    prog.equippedCapsules[slotIndex] = null;
    return { ok: true, equippedCapsules: [...prog.equippedCapsules] };
  }
  const cap = Z_CAPSULES.find((c) => c.id === capsuleId);
  if (!cap) return { ok: false, reason: 'Unknown capsule.' };
  if (!Array.isArray(prog.ownedCapsules) || !prog.ownedCapsules.includes(capsuleId)) {
    return { ok: false, reason: 'Capsule not owned yet.' };
  }
  // Prevent duplicate capsule in two slots by clearing previous slot if already equipped
  for (let i = 0; i < 3; i++) {
    if (prog.equippedCapsules[i] === capsuleId) prog.equippedCapsules[i] = null;
  }
  prog.equippedCapsules[slotIndex] = capsuleId;
  return { ok: true, equippedCapsules: [...prog.equippedCapsules] };
}

/**
 * Aggregates legacy perk levels + equipped 3-slot Z-Capsule Deck into flat numeric perks
 * consumed directly by `DBZBattleSimulation`.
 */
export function computeCapsulePerks(prog) {
  const perks = {
    kiChargeBonus: 0,
    ssjDamageBonus: 0,
    damageBonus: 0,
    vanishWindowBonus: 0,
    sparkingDurationBonus: 0,
    startKiBonus: 0,
    startSkillStockBonus: 0,
    dashKiCostMult: 1.0,
    maxHpBonus: 0,
    guardChipMult: 1.0,
    tagCooldownMult: 1.0,
    assistCooldownMult: 1.0,
    benchRegenMult: 1.0,
  };
  if (!prog) return perks;

  // Legacy v1 perk compatibility
  if (prog.perks) {
    perks.kiChargeBonus += (prog.perks.kiOverdriveLvl || 0) * 0.15;
    perks.ssjDamageBonus += (prog.perks.saiyanZenkaiLvl || 0) * 0.06;
    perks.vanishWindowBonus += (prog.perks.vanishMasteryLvl || 0);
  }

  const equipped = Array.isArray(prog.equippedCapsules) ? prog.equippedCapsules : [];
  const seen = new Set();
  for (const id of equipped) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const cap = Z_CAPSULES.find((c) => c.id === id);
    if (!cap || !cap.effects) continue;
    const fx = cap.effects;
    if (fx.kiChargeBonus) perks.kiChargeBonus += fx.kiChargeBonus;
    if (fx.ssjDamageBonus) perks.ssjDamageBonus += fx.ssjDamageBonus;
    if (fx.damageBonus) perks.damageBonus += fx.damageBonus;
    if (fx.vanishWindowBonus) perks.vanishWindowBonus += fx.vanishWindowBonus;
    if (fx.sparkingDurationBonus) perks.sparkingDurationBonus += fx.sparkingDurationBonus;
    if (fx.startKiBonus) perks.startKiBonus += fx.startKiBonus;
    if (fx.startSkillStockBonus) perks.startSkillStockBonus += fx.startSkillStockBonus;
    if (fx.dashKiCostMult) perks.dashKiCostMult *= fx.dashKiCostMult;
    if (fx.maxHpBonus) perks.maxHpBonus += fx.maxHpBonus;
    if (fx.guardChipMult) perks.guardChipMult *= fx.guardChipMult;
    if (fx.tagCooldownMult) perks.tagCooldownMult *= fx.tagCooldownMult;
    if (fx.assistCooldownMult) perks.assistCooldownMult *= fx.assistCooldownMult;
    if (fx.benchRegenMult) perks.benchRegenMult *= fx.benchRegenMult;
  }

  return perks;
}
