/**
 * Non-Blocking Kinetic In-Fight Rival Banter & Lore Cue Director.
 * Triggers authentic DBZ matchup dialogue on intro, 60%/25% HP, Awakening,
 * Beam Clash, Boss Phase Shift, and Shenron Surge without halting gameplay.
 * Zero DOM / Zero Three.js / Zero emojis.
 */

import { getFighterDef } from '../sim/fightersData.mjs';

const PAIR_LINES = {
  'goku:vegeta': {
    intro: { slot: 1, line: 'Show me every ounce of that lower-class power, Kakarot!' },
    hp_60: { slot: 0, line: 'Getting warmed up, Vegeta? Now the real fight begins!' },
    hp_25: { slot: 1, line: 'Impossible! No one surpasses the Prince of all Saiyans!' },
    awakened: { slot: 0, line: 'Golden lightning — feel the fury of a Super Saiyan!' },
    beam_clash: { slot: 0, line: 'Kamehameha versus Galick Gun — push past your limits!' },
  },
  'goku:frieza': {
    intro: { slot: 1, line: 'Let us see how long a Saiyan monkey survives on Namek.' },
    hp_60: { slot: 0, line: 'Your tyranny ends right here, Frieza!' },
    hp_25: { slot: 1, line: 'Insolent worm! I will turn this whole planet to ash!' },
    awakened: { slot: 0, line: 'I am the hope of the universe — the Super Saiyan Son Goku!' },
    beam_clash: { slot: 1, line: 'Drown in the Emperor\'s full power!' },
  },
  'vegeta:frieza': {
    intro: { slot: 0, line: 'Everything you took from Planet Vegeta ends tonight, Frieza!' },
    hp_60: { slot: 1, line: 'Bark all you like, Prince. You are still beneath me.' },
    hp_25: { slot: 0, line: 'I will not kneel to you ever again!' },
    awakened: { slot: 0, line: 'Witness the Super Saiyan you feared most!' },
  },
  'piccolo:frieza': {
    intro: { slot: 0, line: 'For every Namekian you struck down, I will make you pay.' },
    hp_60: { slot: 0, line: 'Speed alone will not save you from my Makankosappo.' },
    hp_25: { slot: 1, line: 'A stubborn Namekian — how tedious!' },
  },
  'trunks:frieza': {
    intro: { slot: 0, line: 'You are not the only Super Saiyan anymore, Frieza.' },
    hp_60: { slot: 0, line: 'My blade carries the hope of an entire timeline!' },
    hp_25: { slot: 1, line: 'Who are you?! Another golden-haired Saiyan?!' },
  },
  'gohan:goku': {
    intro: { slot: 1, line: 'Don\'t hold back, Gohan! Let out the power sleeping inside you!' },
    hp_60: { slot: 0, line: 'I can keep up with you now, Dad — watch this!' },
    hp_25: { slot: 0, line: 'I won\'t freeze up anymore! I\'ll protect everyone!' },
    awakened: { slot: 0, line: 'This is Super Saiyan Two — full power unleashed!' },
  },
  'piccolo:vegeta': {
    intro: { slot: 0, line: 'Arrogance leaves openings, Vegeta. Let me show you.' },
    hp_60: { slot: 1, line: 'Hmph. Not bad for a Namekian strategist.' },
  },
  'trunks:vegeta': {
    intro: { slot: 1, line: 'Show me if you truly carry royal Saiyan blood, boy.' },
    hp_60: { slot: 0, line: 'I trained in a ruined world, Father. I won\'t fall here!' },
  },
};

const FIGHTER_FALLBACK_LINES = {
  goku: {
    intro: 'Alright! Let\'s see what you\'ve got at full power!',
    hp_60: 'Whoa, you\'re strong! Time to kick it up a notch!',
    hp_25: 'I\'m not done yet — push past every limit!',
    awakened: 'Haaaah! Feel the blazing power of Super Saiyan!',
    beam_clash: 'Here goes everything — Kamehameha full throttle!',
    boss_phase: 'Careful! That energy spike just shook the whole arena!',
    dragon_surge: 'Shenron\'s light! My Ki is overflowing!',
  },
  vegeta: {
    intro: 'Prepare yourself to witness royal Saiyan supremacy!',
    hp_60: 'Tch — lucky strike. Now I stop holding back!',
    hp_25: 'My Saiyan pride refuses to bend!',
    awakened: 'Behold the true pinnacle of Super Saiyan might!',
    beam_clash: 'You dare challenge my Final Flash?!',
    boss_phase: 'A mere power surge? Pathetic — I will crush it!',
    dragon_surge: 'The Dragon Balls answer to the Prince of Saiyans!',
  },
  piccolo: {
    intro: 'Stay sharp. One lapse in focus and this match is mine.',
    hp_60: 'I have already read your rhythm.',
    hp_25: 'Weighted or not, a Namekian warrior never yields.',
    awakened: 'Focus sharpened — Super Namekian power awakened!',
    beam_clash: 'Pierce straight through — Special Beam Cannon!',
    boss_phase: 'Watch the telegraph — break that armor when it opens!',
    dragon_surge: 'Earth\'s Dragon Balls resonate — seizing momentum now!',
  },
  frieza: {
    intro: 'Ohohoho! Allow me to demonstrate true galactic terror.',
    hp_60: 'How amusing — you actually scratched my pride.',
    hp_25: 'Enough games! I will obliterate everything in sight!',
    awakened: 'One hundred percent full power — tremble before me!',
    beam_clash: 'Your feeble beam will vanish into nothingness!',
    boss_phase: 'Phase shift! Behold the true wrath of the Emperor!',
    dragon_surge: 'At last — the Dragon Balls grant me absolute supremacy!',
  },
  trunks: {
    intro: 'I came from the future to end threats like this quickly.',
    hp_60: 'Every second counts — sharpening my edge!',
    hp_25: 'No matter the odds, I will carve a brighter timeline!',
    awakened: 'Super Saiyan ignited — Brave Sword ready!',
    beam_clash: 'Burning Attack — straight through the storm!',
    boss_phase: 'Their aura just spiked! Wait for the parry window!',
    dragon_surge: 'Shenron Surge active — ending this battle now!',
  },
  gohan: {
    intro: 'I\'m ready! I won\'t back down from anyone!',
    hp_60: 'I can feel my hidden power waking up!',
    hp_25: 'I have to surpass my limits — right here, right now!',
    awakened: 'Super Saiyan Two — lightning unleashed!',
    beam_clash: 'With everything I have — Father-Son Kamehameha!',
    boss_phase: 'That pressure is intense — break their stagger gauge!',
    dragon_surge: 'All three Dragon Balls! Maximum Ki surge!',
  },
};

const VOICE_CUE_BY_TRIGGER = {
  intro: 'intro_rival',
  hp_60: 'taunt',
  hp_25: 'low_hp',
  awakened: 'awaken',
  beam_clash: 'beam',
  boss_phase: 'awaken',
  dragon_surge: 'awaken',
};

function resolvePairEntry(f0Id, f1Id, trigger) {
  const direct = PAIR_LINES[`${f0Id}:${f1Id}`]?.[trigger];
  if (direct) return direct;
  const rev = PAIR_LINES[`${f1Id}:${f0Id}`]?.[trigger];
  if (rev) return { slot: 1 - rev.slot, line: rev.line };
  return null;
}

export function createBanterDirector({
  fighter0 = 'goku',
  fighter1 = 'vegeta',
  raidBossId = null,
  zoneId = 'wasteland',
  cooldownTicks = 210,
} = {}) {
  return {
    fighter0,
    fighter1,
    raidBossId,
    zoneId,
    cooldownTicks,
    lastBanterTick: -999,
    firedKeys: new Set(),
  };
}

function buildBanterPayload(sim, trigger, speakerSlot, lineOverride = null) {
  const f = sim.fighters[speakerSlot] || sim.fighters[0];
  const fId = f?.fighterId || 'goku';
  const def = getFighterDef(fId);
  const bank = FIGHTER_FALLBACK_LINES[fId] || FIGHTER_FALLBACK_LINES.goku;
  const line = lineOverride || bank[trigger] || bank.intro;
  return {
    type: 'banter_trigger',
    trigger,
    speakerSlot: f?.slot ?? speakerSlot,
    speakerId: fId,
    speakerName: def.name,
    line,
    durationMs: 3200,
    voiceCue: VOICE_CUE_BY_TRIGGER[trigger] || 'taunt',
    tick: sim.tick,
  };
}

/**
 * Evaluates deterministic banter cues for the current tick without blocking simulation.
 * Returns any newly emitted `banter_trigger` event objects (0 or 1 per tick).
 */
export function evaluateBanterEvent(director, sim, events = []) {
  if (!director || !sim || sim.matchOver) return [];
  if (sim.matchRules?.rules?.trainingMode || sim.freeRoam) return [];

  const tick = sim.tick;
  const f0 = sim.fighters[0];
  const f1 = sim.fighters[1];
  if (!f0 || !f1) return [];

  const canSpeak = (priority = false) =>
    priority || tick - director.lastBanterTick >= director.cooldownTicks;

  const tryFire = (key, trigger, preferredSlot, priority = false) => {
    if (director.firedKeys.has(key) || !canSpeak(priority)) return null;
    director.firedKeys.add(key);
    director.lastBanterTick = tick;
    const pair = resolvePairEntry(f0.fighterId, f1.fighterId, trigger);
    const slot = pair ? pair.slot : preferredSlot;
    const line = pair ? pair.line : null;
    return buildBanterPayload(sim, trigger, slot, line);
  };

  // 1. High-priority combat event triggers (Boss Phase Shift, Shenron Surge, Beam Clash, Awakening)
  for (const ev of events) {
    if (ev.type === 'boss_phase_shift') {
      const b = tryFire(`boss_phase_${ev.phase}`, 'boss_phase', ev.slot ?? 1, true);
      if (b) return [b];
    } else if (ev.type === 'shenron_surge') {
      const b = tryFire(`dragon_surge_${ev.slot}_${tick}`, 'dragon_surge', ev.slot ?? 0, true);
      if (b) return [b];
    } else if (ev.type === 'beam_clash_started') {
      const b = tryFire('beam_clash', 'beam_clash', 0, true);
      if (b) return [b];
    } else if (ev.type === 'super_saiyan_transform') {
      const b = tryFire(`awakened_${ev.slot}`, 'awakened', ev.slot ?? 0, true);
      if (b) return [b];
    }
  }

  // 2. Opening match rival banter (non-blocking at tick 1)
  if (tick === 1) {
    const b = tryFire('intro', 'intro', 1, true);
    if (b) return [b];
  }

  // 3. Dramatic HP threshold banter (60% and 25%)
  const r0 = f0.hp / Math.max(1, f0.maxHp);
  const r1 = f1.hp / Math.max(1, f1.maxHp);

  if (r0 <= 0.25 || r1 <= 0.25) {
    const lowSlot = r0 <= 0.25 ? 0 : 1;
    const b = tryFire('hp_25', 'hp_25', lowSlot, false);
    if (b) return [b];
  } else if (r0 <= 0.60 || r1 <= 0.60) {
    const midSlot = r1 <= 0.60 ? 0 : 1;
    const b = tryFire('hp_60', 'hp_60', midSlot, false);
    if (b) return [b];
  }

  return [];
}
