/**
 * Persistent 7-Dragon-Ball Shenron Wish Altar Meta-Progression System.
 * Pure zero-DOM / zero-Three.js module (`<= 260` lines).
 */

export const SHENRON_BALL_COUNT = 7;
export const SHENRON_SAVE_KEY = 'dbz_sparking_horizon_shenron_v17';

export const DRAGON_BALL_NAMES = Object.freeze([
  'ONE-STAR BALL', 'TWO-STAR BALL', 'THREE-STAR BALL', 'FOUR-STAR BALL',
  'FIVE-STAR BALL', 'SIX-STAR BALL', 'SEVEN-STAR BALL',
]);

export const DRAGON_BALL_EARN_SOURCES = Object.freeze({
  s_rank: 1, raid_clear: 1, coop_raid_clear: 2, tournament_win: 2,
  survival_milestone: 1, online_match: 1, dramatic_finish: 1, what_if_clear: 1,
});

export const SHENRON_WISHES = Object.freeze([
  {
    id: 'wish_super_perfect_cell_alt', name: 'SUPER PERFECT CELL ALT', category: 'costume',
    subtitle: 'Crimson Bio-Carapace', desc: 'Permanently unlock Perfect Cell\'s Crimson Bio-Carapace alt costume.',
    repeatable: false, rewards: { unlockedForm: 'cell_crimson_carapace', title: 'PERFECT BIO-EVOLUTION', battlePower: 1500 },
  },
  {
    id: 'wish_golden_frieza', name: 'GOLDEN FRIEZA FORM', category: 'costume',
    subtitle: 'Golden Emperor Awakening', desc: 'Permanently unlock Frieza\'s Golden Emperor form & aura palette.',
    repeatable: false, rewards: { unlockedForm: 'frieza_golden_emperor', title: 'GOLDEN TYRANT', battlePower: 1500 },
  },
  {
    id: 'wish_storm_west_city', name: 'STORM WEST CITY VARIANT', category: 'arena',
    subtitle: 'Apocalyptic Lightning Skyline', desc: 'Permanently unlock the Storm-Lit Ruined West City arena variant.',
    repeatable: false, rewards: { unlockedArenaVariant: 'west_city_storm', title: 'STORM SURVIVOR', battlePower: 1200 },
  },
  {
    id: 'wish_zeni_vault', name: 'CAPSULE CORP ZENI VAULT', category: 'currency',
    subtitle: '+10,000 Zeni Fortune', desc: 'Claim 10,000 Zeni and +3,500 Battle Power instantly.',
    repeatable: true, rewards: { zeni: 10000, battlePower: 3500 },
  },
  {
    id: 'wish_zsoul_pack', name: 'Z-SOUL MASTERY PACK', category: 'zsoul',
    subtitle: '3 Elite S-Tier Z-Souls', desc: 'Unlock up to 3 unowned Z-Soul Capsules and gain +2,000 Battle Power.',
    repeatable: true, rewards: { zSoulBundleCount: 3, battlePower: 2000 },
  },
  {
    id: 'wish_secret_boss_trial', name: 'SECRET CELL GAMES TRIAL', category: 'boss',
    subtitle: 'Forbidden Super Perfect Raid', desc: 'Unlock the Secret What-If Super Perfect Cell Boss Trial & Shenron Title.',
    repeatable: false, rewards: { unlockedSecretTrial: 'whatif_perfect_cell_finale', title: 'SHENRON CHOSEN WARRIOR', battlePower: 2500 },
  },
]);

export function createDefaultShenronState() {
  return {
    collectedBalls: [],
    totalBallsEarned: 0,
    summonsCompleted: 0,
    grantedWishes: [],
    unlockedArenaVariants: [],
    unlockedSecretTrials: [],
    lastWishId: null,
    earnHistory: [],
  };
}

export function ensureShenronState(prog) {
  if (!prog || typeof prog !== 'object') return createDefaultShenronState();
  const base = createDefaultShenronState();
  const cur = prog.shenron && typeof prog.shenron === 'object' ? prog.shenron : {};
  const validBalls = Array.isArray(cur.collectedBalls)
    ? [...new Set(cur.collectedBalls.map((n) => Math.floor(Number(n))).filter((n) => n >= 1 && n <= SHENRON_BALL_COUNT))].sort((a, b) => a - b)
    : [];
  prog.shenron = {
    ...base,
    ...cur,
    collectedBalls: validBalls,
    totalBallsEarned: Math.max(0, Number(cur.totalBallsEarned || 0)),
    summonsCompleted: Math.max(0, Number(cur.summonsCompleted || 0)),
    grantedWishes: Array.isArray(cur.grantedWishes) ? [...cur.grantedWishes] : [],
    unlockedArenaVariants: Array.isArray(cur.unlockedArenaVariants) ? [...cur.unlockedArenaVariants] : [],
    unlockedSecretTrials: Array.isArray(cur.unlockedSecretTrials) ? [...cur.unlockedSecretTrials] : [],
    earnHistory: Array.isArray(cur.earnHistory) ? cur.earnHistory.slice(-20) : [],
  };
  return prog.shenron;
}

export function awardDragonBall(prog, source = 's_rank', countOverride = null) {
  const st = ensureShenronState(prog);
  const count = Math.max(1, Math.floor(countOverride ?? DRAGON_BALL_EARN_SOURCES[source] ?? 1));
  const awardedBalls = [];
  let overflowZeni = 0;

  for (let i = 0; i < count; i++) {
    let nextStar = -1;
    for (let star = 1; star <= SHENRON_BALL_COUNT; star++) {
      if (!st.collectedBalls.includes(star)) { nextStar = star; break; }
    }
    if (nextStar > 0) {
      st.collectedBalls.push(nextStar);
      st.collectedBalls.sort((a, b) => a - b);
      st.totalBallsEarned++;
      awardedBalls.push({ star: nextStar, name: DRAGON_BALL_NAMES[nextStar - 1] });
      st.earnHistory.push({ source, star: nextStar });
      if (st.earnHistory.length > 20) st.earnHistory.shift();
    } else {
      overflowZeni += 450;
      if (prog && typeof prog === 'object') prog.zeni = (prog.zeni || 0) + 450;
    }
  }

  return {
    source, awardedBalls, collectedBalls: [...st.collectedBalls],
    totalHeld: st.collectedBalls.length, canSummon: st.collectedBalls.length >= SHENRON_BALL_COUNT, overflowZeni,
  };
}

export function canSummonShenron(prog) {
  return ensureShenronState(prog).collectedBalls.length >= SHENRON_BALL_COUNT;
}

export function getAvailableWishes(prog) {
  const st = ensureShenronState(prog);
  const ready = st.collectedBalls.length >= SHENRON_BALL_COUNT;
  return SHENRON_WISHES.map((w) => {
    const granted = st.grantedWishes.includes(w.id);
    return { ...w, granted, available: ready && (w.repeatable || !granted), canSummon: ready };
  });
}

export function summonShenronWish(prog, wishId, { zSoulCatalog = [] } = {}) {
  const st = ensureShenronState(prog);
  if (st.collectedBalls.length < SHENRON_BALL_COUNT) {
    return { ok: false, reason: 'insufficient_dragon_balls', held: st.collectedBalls.length };
  }
  const wish = SHENRON_WISHES.find((w) => w.id === wishId);
  if (!wish) return { ok: false, reason: 'invalid_wish' };
  if (!wish.repeatable && st.grantedWishes.includes(wish.id)) {
    return { ok: false, reason: 'already_granted', wish };
  }

  st.collectedBalls = [];
  st.summonsCompleted++;
  st.lastWishId = wish.id;
  if (!st.grantedWishes.includes(wish.id)) st.grantedWishes.push(wish.id);

  const r = wish.rewards || {};
  const rewardsApplied = { zeni: 0, battlePower: 0, unlockedSouls: [], unlockedForm: null, unlockedArenaVariant: null, unlockedSecretTrial: null, title: null };
  if (r.zeni) { prog.zeni = (prog.zeni || 0) + r.zeni; rewardsApplied.zeni = r.zeni; }
  if (r.battlePower) { prog.battlePower = (prog.battlePower || 9001) + r.battlePower; rewardsApplied.battlePower = r.battlePower; }
  if (r.unlockedForm) {
    if (!Array.isArray(prog.unlockedForms)) prog.unlockedForms = [];
    if (!prog.unlockedForms.includes(r.unlockedForm)) prog.unlockedForms.push(r.unlockedForm);
    rewardsApplied.unlockedForm = r.unlockedForm;
  }
  if (r.unlockedArenaVariant) {
    if (!st.unlockedArenaVariants.includes(r.unlockedArenaVariant)) st.unlockedArenaVariants.push(r.unlockedArenaVariant);
    rewardsApplied.unlockedArenaVariant = r.unlockedArenaVariant;
  }
  if (r.unlockedSecretTrial) {
    if (!st.unlockedSecretTrials.includes(r.unlockedSecretTrial)) st.unlockedSecretTrials.push(r.unlockedSecretTrial);
    if (!prog.campaignWhatIf || typeof prog.campaignWhatIf !== 'object') prog.campaignWhatIf = {};
    prog.campaignWhatIf.ch12_super_perfect_cell_finale = true;
    rewardsApplied.unlockedSecretTrial = r.unlockedSecretTrial;
  }
  if (r.title) {
    if (!Array.isArray(prog.unlockedTitles)) prog.unlockedTitles = [];
    if (!prog.unlockedTitles.includes(r.title)) prog.unlockedTitles.push(r.title);
    rewardsApplied.title = r.title;
  }
  if (r.zSoulBundleCount > 0 && Array.isArray(zSoulCatalog)) {
    if (!Array.isArray(prog.ownedSouls)) prog.ownedSouls = [];
    const owned = new Set(prog.ownedSouls);
    const unowned = zSoulCatalog.filter((z) => !owned.has(z.id));
    for (const soul of unowned.slice(0, r.zSoulBundleCount)) {
      prog.ownedSouls.push(soul.id);
      rewardsApplied.unlockedSouls.push(soul.id);
    }
    if (rewardsApplied.unlockedSouls.length === 0) {
      prog.zeni = (prog.zeni || 0) + 3000;
      rewardsApplied.zeni += 3000;
    }
  }
  return { ok: true, wish, rewardsApplied, summonsCompleted: st.summonsCompleted, collectedBalls: [] };
}

export function saveShenronState(prog, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return false;
  try { storage.setItem(SHENRON_SAVE_KEY, JSON.stringify(ensureShenronState(prog))); return true; } catch (_) { return false; }
}

export function loadShenronState(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  const base = createDefaultShenronState();
  if (!storage) return base;
  try {
    const raw = storage.getItem(SHENRON_SAVE_KEY);
    return raw ? ensureShenronState({ shenron: JSON.parse(raw) }) : base;
  } catch (_) { return base; }
}
