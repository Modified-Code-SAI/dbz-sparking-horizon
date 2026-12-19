/**
 * DRAGON BALL Z: SPARKING HORIZON — 5-Bus 3D Spatial Audio, Adaptive Stem Music &
 * Monophonic Voice Priority Director.
 *
 * Zero hard dependency on DOM / window / fetch at import time so `node --test`
 * runs headless unit tests cleanly with an injected mock AudioContext.
 */

const VOICE_PRIORITY = {
  ko: 100,
  dramatic_finish: 98,
  fight: 95,
  beam_clash: 94,
  transform_tier2: 93,
  awaken: 92,
  beam_fire: 92,
  beam_fire_ssj: 92,
  sparking_mode: 91,
  coop_raid: 90,
  revenge_counter: 90,
  melee_clash: 89,
  guard_crush: 88,
  counter: 88,
  cell_games: 88,
  west_city: 88,
  victory: 85,
  defeat: 85,
  beam_charge: 84,
  beam_charge_ssj: 84,
  special: 84,
  intro_rival: 82,
  banter_gohan: 82,
  banter_goku: 82,
  banter_vegeta: 82,
  banter_trunks: 82,
  select: 80,
  throw: 78,
  low_hp: 76,
  pursuit: 74,
  deflect: 72,
  sway: 72,
  vanish: 70,
  heavy_smash: 70,
  ukemi: 68,
  hit: 65,
  kiai: 35,
};

const HIT_INTERRUPTABLE_CUES = new Set([
  'beam_charge',
  'beam_charge_ssj',
  'special',
  'vanish',
  'pursuit',
  'sway',
  'deflect',
  'throw',
  'heavy_smash',
  'ukemi',
  'intro_rival',
  'kiai',
]);

const ROUND_ROBIN_SETS = {
  melee_hit_jab: ['melee_hit_jab_1', 'melee_hit_jab_2', 'melee_hit_jab_3'],
  melee_hit_heavy: ['melee_hit_heavy_1', 'melee_hit_heavy_2', 'melee_hit_heavy_3'],
  ki_blast_fire: ['ki_blast_fire_1', 'ki_blast_fire_2', 'ki_blast_fire_3'],
  explosion_large: ['explosion_large_1', 'explosion_large_2', 'explosion_large_3'],
  melee_clash_hit: ['melee_clash_hit_1', 'melee_clash_hit_2', 'melee_clash_hit_3'],
};

const NEGATIVE_SPACE_KEYS = new Set([
  'guard_crush',
  'beam_clash_cataclysm',
  'melee_clash_cataclysm',
  'ko_finish_impact',
  'boss_stagger_break',
  'dramatic_finish_boom',
  'boss_phase_shift',
  'cell_solar_kamehameha',
]);

const SIDECHAIN_DUCK_KEYS = new Set([
  'sparking_ignite',
  'transform_tier2',
  'super_saiyan_transform',
  'revenge_counter_burst',
  'shenron_summon_thunder',
  'beam_fire_kamehameha',
  'beam_fire_galick',
  'beam_fire_makankosappo',
  'beam_fire_deathwave',
]);

const BATTLE_ZONE_BPMS = {
  wasteland: 168,
  namek: 174,
  tournament: 162,
  time_chamber: 154,
  cell_games: 164,
  west_city: 158,
};

const BATTLE_TIERS = ['neutral', 'exchange', 'sparking', 'climax'];

export const BASE_BUS_GAINS = {
  sfx: 0.92,
  voices: 0.72,
  music: 0.54,
  ambience: 0.44,
  ui: 0.60,
};

export const ANNOUNCER_BUS_BASE_GAIN = 0.78;

export const EFFORT_VOICE_CUES = new Set([
  'kiai',
  'hit',
  'heavy_smash',
  'vanish',
  'sway',
  'deflect',
  'ukemi',
  'throw',
  'pursuit',
]);

export const VOICE_CHATTER_PROFILES = {
  classic: {
    globalSpokenCooldownSec: 1.0,
    globalEffortCooldownSec: 0.55,
    effortMinIntervals: {
      kiai: 0.36,
      hit: 0.42,
      heavy_smash: 0.85,
      vanish: 1.0,
      sway: 1.0,
      deflect: 1.0,
      throw: 1.1,
      ukemi: 1.1,
      pursuit: 1.0,
    },
    nonMajorProbScale: 1.0,
    probRejectCooldownSec: 0.0,
    spokenQuietGuardSec: 0.0,
    blockBelowPriority: 0,
    effortsEnabled: true,
  },
  reduced: {
    globalSpokenCooldownSec: 2.0,
    globalEffortCooldownSec: 1.15,
    effortMinIntervals: {
      kiai: 1.25,
      hit: 1.35,
      heavy_smash: 2.2,
      vanish: 2.8,
      sway: 2.8,
      deflect: 2.8,
      throw: 2.8,
      ukemi: 2.8,
      pursuit: 2.8,
    },
    nonMajorProbScale: 0.42,
    probRejectCooldownSec: 0.90,
    spokenQuietGuardSec: 0.95,
    blockBelowPriority: 0,
    effortsEnabled: true,
  },
  minimal: {
    globalSpokenCooldownSec: 3.2,
    globalEffortCooldownSec: Infinity,
    effortMinIntervals: {
      kiai: Infinity,
      hit: Infinity,
      heavy_smash: Infinity,
      vanish: Infinity,
      sway: Infinity,
      deflect: Infinity,
      throw: Infinity,
      ukemi: Infinity,
      pursuit: Infinity,
    },
    nonMajorProbScale: 0.0,
    probRejectCooldownSec: 0.0,
    spokenQuietGuardSec: 1.2,
    blockBelowPriority: 80,
    effortsEnabled: false,
  },
};

const ZONE_AMBIENCE_SLOTS = {
  wasteland: { slot: 'ambienceWasteland', key: 'zone_wasteland_ambience' },
  namek: { slot: 'ambienceNamek', key: 'zone_namek_ambience' },
  tournament: { slot: 'ambienceTournament', key: 'zone_tournament_ambience' },
  time_chamber: { slot: 'ambienceTimeChamber', key: 'zone_time_chamber_ambience' },
  cell_games: { slot: 'ambienceCellGames', key: 'zone_cell_games_ambience' },
  west_city: { slot: 'ambienceWestCity', key: 'zone_west_city_ambience' },
};

const SIDECHAIN_WORKLET_CODE = `
class DBZSidechainDuckerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.gain = 1.0;
    this.phase = 'idle';
    this.remaining = 0;
    this.preDropScale = 0.16;
    this.duckScale = 0.59566;
    this.recoverSamples = 15435;
    this.recoverElapsed = 0;
    this.port.onmessage = (e) => {
      const d = e.data || {};
      this.preDropScale = Math.max(0.05, Math.min(1.0, d.preDropScale ?? 0.16));
      this.duckScale = Math.max(0.08, Math.min(1.0, d.duckScale ?? 0.59566));
      const preSamp = Math.max(0, Math.round(((d.preDropMs || 0) / 1000) * sampleRate));
      this.recoverSamples = Math.max(64, Math.round(((d.durationMs || 350) / 1000) * sampleRate));
      this.recoverElapsed = 0;
      if (preSamp > 0) {
        this.phase = 'predrop';
        this.remaining = preSamp;
      } else {
        this.phase = 'recover';
        this.gain = this.duckScale;
      }
    };
  }
  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || !output) return true;
    const chCount = Math.min(input.length, output.length);
    const blockLen = chCount > 0 ? output[0].length : 128;
    for (let i = 0; i < blockLen; i++) {
      if (this.phase === 'predrop') {
        this.gain += (this.preDropScale - this.gain) * 0.18;
        this.remaining--;
        if (this.remaining <= 0) {
          this.phase = 'recover';
          this.recoverElapsed = 0;
        }
      } else if (this.phase === 'recover') {
        const t = Math.min(1.0, this.recoverElapsed / this.recoverSamples);
        const target = this.duckScale + (1.0 - this.duckScale) * t;
        this.gain += (target - this.gain) * 0.08;
        this.recoverElapsed++;
        if (t >= 1.0 && Math.abs(1.0 - this.gain) < 0.002) {
          this.gain = 1.0;
          this.phase = 'idle';
        }
      }
      for (let ch = 0; ch < chCount; ch++) {
        output[ch][i] = input[ch][i] * this.gain;
      }
    }
    return true;
  }
}
registerProcessor('dbz-sidechain-ducker', DBZSidechainDuckerProcessor);
`;

const SFX_EVENT_TO_KEY = {
  melee_whiff_light: 'melee_whiff_light',
  melee_whiff_heavy: 'melee_whiff_heavy',
  melee_hit_jab: 'melee_hit_jab',
  melee_hit_cross: 'melee_hit_cross',
  melee_hit_kick: 'melee_hit_kick',
  melee_hit_flurry: 'melee_hit_flurry',
  melee_hit_light: 'melee_hit_jab',
  melee_hit_heavy: 'melee_hit_heavy',
  heavy_charge_coil: 'heavy_charge_coil',
  heavy_charge_glint: 'heavy_charge_glint',
  guard_block: 'guard_block',
  guard_crush: 'guard_crush',
  ki_deflected: 'ki_deflect',
  ki_deflect: 'ki_deflect',
  z_vanish: 'z_vanish',
  z_step: 'z_step',
  jump_launch: 'jump_launch',
  dragon_dash: 'dragon_dash_start',
  dragon_dash_start: 'dragon_dash_start',
  water_skim: 'water_skim',
  water_splash_heavy: 'water_splash_heavy',
  sparking_overdrive: 'sparking_overdrive',
  super_saiyan_transform: 'super_saiyan_transform',
  ki_blast_orb: 'ki_blast_fire',
  ki_blast_fire: 'ki_blast_fire',
  ki_hit_explode: 'ki_hit_explode',
  death_beam: 'death_beam_fire',
  death_beam_fire: 'death_beam_fire',
  special_spirit_sphere: 'special_spirit_sphere',
  special_big_bang: 'special_big_bang',
  special_hellzone_scatter: 'special_hellzone_scatter',
  special_hellzone_converge: 'special_hellzone_converge',
  special_death_ball: 'special_death_ball',
  beam_charge_kamehameha: 'beam_charge_kamehameha',
  beam_charge_galick: 'beam_charge_galick',
  beam_charge_makankosappo: 'beam_charge_makankosappo',
  beam_charge_deathwave: 'beam_charge_deathwave',
  beam_fire_kamehameha: 'beam_fire_kamehameha',
  beam_fire_galick: 'beam_fire_galick',
  beam_fire_makankosappo: 'beam_fire_makankosappo',
  beam_fire_deathwave: 'beam_fire_deathwave',
  beam_clash_lock: 'beam_clash_lock',
  beam_clash_mash: 'beam_clash_mash',
  beam_clash_surge: 'beam_clash_surge',
  beam_clash_cataclysm: 'beam_clash_cataclysm',
  explosion: 'explosion_large',
  explosion_large: 'explosion_large',
  rock_chip: 'rock_chip',
  rock_shatter: 'rock_shatter',
  ground_bounce: 'ground_bounce',
  electric_zappu_1: 'electric_zappu_1',
  electric_zappu_2: 'electric_zappu_2',
  ui_hover: 'ui_hover',
  ui_confirm: 'ui_confirm',
  ui_back: 'ui_back',
  ui_scouter_lock: 'ui_scouter_lock',
  ui_capsule_upgrade: 'ui_capsule_upgrade',
  ui_awaken_ready: 'ui_awaken_ready',
  ko_finish_impact: 'ko_finish_impact',
  // New BT3 / Sparking! ZERO Combat Mechanics & Doppler Cues
  dragon_pursuit_start: 'dragon_pursuit_launch',
  dragon_pursuit_launch: 'dragon_pursuit_launch',
  melee_clash_started: 'melee_clash_lock',
  melee_clash_lock: 'melee_clash_lock',
  melee_clash_exchange: 'melee_clash_hit',
  melee_clash_hit: 'melee_clash_hit',
  melee_clash_resolved: 'melee_clash_cataclysm',
  melee_clash_cataclysm: 'melee_clash_cataclysm',
  sonic_sway: 'sonic_sway_whoosh',
  sonic_sway_evade: 'sonic_sway_whoosh',
  sonic_sway_whoosh: 'sonic_sway_whoosh',
  ki_reflected: 'ki_reflect_ping',
  ki_reflect_ping: 'ki_reflect_ping',
  grab_connected: 'grab_lock',
  grab_lock: 'grab_lock',
  grab_teched: 'guard_block',
  piccolo_arm_stretch: 'piccolo_arm_stretch',
  throw_launched: 'throw_launch',
  throw_launch: 'throw_launch',
  revenge_counter: 'revenge_counter_burst',
  revenge_counter_burst: 'revenge_counter_burst',
  terrain_skid: 'terrain_skid',
  wall_slam: 'wall_slam_crater',
  wall_slam_crater: 'wall_slam_crater',
  ukemi_recovery: 'ukemi_snap',
  ukemi_snap: 'ukemi_snap',
  projectile_whizby_ki: 'projectile_whizby_ki',
  projectile_whizby_beam: 'projectile_whizby_beam',
  negative_space_vacuum: 'negative_space_vacuum',
  // v15.0 Full-Game Expansion Cues (Trunks Sword, Team Tag-Switch, Ring-Out, Countdown)
  sword_slash_wave: 'sword_slash_wave',
  special_sword_slash: 'sword_slash_wave',
  tag_switch: 'tag_switch_burst',
  tag_switch_burst: 'tag_switch_burst',
  ring_out: 'ring_out_gong',
  ring_out_gong: 'ring_out_gong',
  timer_tick: 'timer_tick',
  timer_countdown_tick: 'timer_tick',
  // v16.0 Combat Counterplay, Interactive Hazards, Dragon Ball Stakes & Raid Boss Cues
  super_perception_parry: 'super_perception_parry',
  just_guard_parry: 'super_perception_parry',
  z_burst_flank: 'z_burst_flank',
  z_burst_dash: 'z_burst_flank',
  hazard_lava_geyser: 'hazard_lava_geyser',
  hazard_rockslide: 'hazard_rockslide',
  hazard_gravity_pulse: 'hazard_gravity_pulse',
  dragon_ball_pickup: 'dragon_ball_pickup',
  shenron_surge: 'shenron_surge',
  boss_phase_shift: 'boss_phase_shift',
  boss_stagger_break: 'boss_stagger_break',
  stage_scorched_crater: 'explosion_large',
  directional_finisher: 'melee_hit_heavy',
  tag_combo_switch: 'tag_switch_burst',
  // v17.0 Sparking! Overdrive, Multi-Tier Transform, Dramatic Finish, Cell Games, West City & Manga UI
  sparking_ignite: 'sparking_ignite',
  sparking_mode: 'sparking_ignite',
  transform_tier2: 'transform_tier2',
  dramatic_finish: 'dramatic_finish_boom',
  dramatic_finish_boom: 'dramatic_finish_boom',
  beam_charge_cell: 'beam_charge_cell',
  cell_solar_kamehameha: 'cell_solar_kamehameha',
  shenron_summon_thunder: 'shenron_summon_thunder',
  shenron_wish: 'shenron_summon_thunder',
  tile_shatter_marble: 'tile_shatter_marble',
  marble_tile_shatter: 'tile_shatter_marble',
  ring_slab_shattered: 'tile_shatter_marble',
  building_debris_crash: 'building_debris_crash',
  west_city_debris: 'building_debris_crash',
  ui_manga_slash: 'ui_manga_slash',
  ui_manga_confirm: 'ui_manga_confirm',
  ui_manga_back: 'ui_manga_back',
  ui_faceoff_clash: 'ui_faceoff_clash',
};

const VOICE_CAPTIONS = {
  announcer: {
    fight: 'READY... FIGHT!',
    ko: 'KNOCK OUT!',
    victory: 'VICTORY!',
    defeat: 'MATCH OVER!',
    beam_clash: 'BEAM CLASH!',
    melee_clash: 'DRAGON RUSH CLASH!',
    guard_crush: 'GUARD CRUSH!',
    counter: 'REVENGE COUNTER!',
    dramatic_finish: 'DRAMATIC FINISH!',
    sparking_mode: 'SPARKING MODE!',
    cell_games: 'WELCOME TO THE CELL GAMES!',
    west_city: 'BATTLE AT RUINED WEST CITY!',
    coop_raid: 'CO-OP RAID! UNITE AND DEFEAT THE BOSS!',
  },
  goku: {
    select: "Let's test our limits!",
    intro_rival: "Show me everything you've got!",
    special: 'Spirit Sphere!',
    beam_charge: 'Kame... hame...',
    beam_fire: 'HAAA!',
    awaken: 'I am a Super Saiyan!',
    transform_tier2: "I'm going even further beyond! Super Saiyan Two!",
    sparking_mode: 'Sparking overdrive! My power is overflowing!',
    dramatic_finish: 'This ends right now! Full power Kamehameha!',
    low_hp: "I'm not done yet!",
    victory: 'That was an awesome fight!',
  },
  vegeta: {
    select: 'Prepare to face the Prince of all Saiyans!',
    intro_rival: 'Do not bore me!',
    special: 'Big Bang Attack!',
    beam_charge: 'Galick Gun...',
    beam_fire: 'FIRE!',
    beam_charge_ssj: 'FINAL...',
    beam_fire_ssj: 'FLASH!',
    awaken: 'Witness true Saiyan royalty!',
    transform_tier2: 'Witness Super Vegeta! Feel my ultimate wrath!',
    sparking_mode: 'Maximum power! Try stopping me now!',
    dramatic_finish: 'Turn to stardust! Final Flash!',
    victory: 'Hmph. Know your place.',
  },
  piccolo: {
    select: 'Focus your mind.',
    intro_rival: "Don't drop your guard.",
    special: 'Hellzone Grenade!',
    beam_charge: 'Special Beam Cannon...',
    beam_fire: 'FIRE!',
    awaken: 'True Namekian power unleashed!',
    transform_tier2: 'Limitless Namekian potential, awakened!',
    sparking_mode: 'My energy is surging to its peak!',
    dramatic_finish: 'Piercing right through! Maximum Special Beam Cannon!',
    victory: 'Strategy always prevails.',
  },
  frieza: {
    select: 'Ohohoho! How amusing.',
    intro_rival: 'Kneel before the Emperor!',
    special: 'Death Ball!',
    beam_charge: 'Disappear forever...',
    beam_fire: 'Imperial Death Wave!',
    awaken: 'One hundred percent full power!',
    transform_tier2: 'Behold the radiant splendor of Golden Frieza!',
    sparking_mode: 'Marvel at my overwhelming power!',
    dramatic_finish: 'Disappear along with this miserable world!',
    victory: 'Utterly pathetic!',
  },
  trunks: {
    select: 'I will not let the future fall!',
    intro_rival: 'Draw your power!',
    special: 'Shining Sword Slash!',
    beam_charge: 'Burning Attack!',
    beam_fire: 'Heat Dome, fire!',
    awaken: 'Super Saiyan! Full power!',
    transform_tier2: 'Ascending past every limit! Super Trunks!',
    sparking_mode: 'Burning spirit! Pushing into overdrive!',
    dramatic_finish: 'For everyone we lost! Shining Sword Finish!',
    low_hp: "I have to protect everyone's future!",
    victory: 'The future is safe now.',
  },
  gohan: {
    select: 'I will not hold back anymore!',
    intro_rival: 'I will protect everyone here!',
    special: 'Soaring Dragon Strike!',
    beam_charge: 'Ma... sen... ko!',
    beam_fire: 'Kamehameha!',
    awaken: 'I have had enough! Super Saiyan Two!',
    transform_tier2: 'No more holding back! Feel the fury of Super Saiyan Two!',
    sparking_mode: 'Everything I have! Full overdrive!',
    dramatic_finish: 'Now, Father! Father-Son Kamehameha!',
    low_hp: 'Dad, lend me strength!',
    victory: 'We did it! Incredible match!',
  },
  cell: {
    select: 'Behold perfection. Let the Cell Games begin.',
    intro_rival: 'Show me if you can entertain a perfect being.',
    special: 'Perfect Barrier! Witness absolute power!',
    revenge_counter: 'Perfect Barrier!',
    beam_charge: 'Prepare to be erased! Solar Kamehameha!',
    beam_fire: 'Solar Kamehameha! Fire!',
    awaken: 'Behold, Super Perfect Cell!',
    transform_tier2: 'Behold my ultimate evolution! Super Perfect Cell!',
    sparking_mode: 'Perfection unleashed! Tremble before maximum power!',
    dramatic_finish: 'Perish with this planet! Solar Kamehameha!',
    banter_gohan: 'Show me that hidden rage, Gohan!',
    banter_goku: 'A worthy warm-up, Goku. Now let us fight for real!',
    banter_vegeta: 'Still clinging to Saiyan pride, Vegeta? How quaint.',
    banter_trunks: 'Your timeline could not stop me, Trunks!',
    low_hp: 'Enough games! I will blow this entire solar system away!',
    ko: 'No! How could perfection be defeated!',
    victory: 'Magnificent. Perfection stands victorious once again.',
  },
};

/**
 * Pure 3D radial Doppler pitch ratio helper (arcade-tuned speed of sound for expressive anime flybys).
 */
export function computeDopplerPitchRatio(sourcePos, sourceVel, listenerPos, listenerVel = null, speedOfSound = 140.0) {
  if (!sourcePos || !sourceVel || !listenerPos) return 1.0;
  const dx = (listenerPos.x || 0) - (sourcePos.x || 0);
  const dy = (listenerPos.y || 0) - (sourcePos.y || 0);
  const dz = (listenerPos.z || 0) - (sourcePos.z || 0);
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.25) return 1.0;
  const ux = dx / dist;
  const uy = dy / dist;
  const uz = dz / dist;
  const rvx = (sourceVel.x || 0) - (listenerVel?.x || 0);
  const rvy = (sourceVel.y || 0) - (listenerVel?.y || 0);
  const rvz = (sourceVel.z || 0) - (listenerVel?.z || 0);
  const closingSpeed = Math.max(-48.0, Math.min(48.0, rvx * ux + rvy * uy + rvz * uz));
  const c = Math.max(60.0, speedOfSound);
  return Math.max(0.76, Math.min(1.32, c / (c - closingSpeed)));
}

function clamp01(v) {
  return Math.max(0.0, Math.min(1.0, Number.isFinite(v) ? v : 0.0));
}

function safeParam(param, method, ...args) {
  if (!param) return;
  if (typeof param[method] === 'function') {
    try {
      param[method](...args);
    } catch (_) {
      if (method === 'setTargetAtTime' || method === 'setValueAtTime' || method === 'linearRampToValueAtTime' || method === 'exponentialRampToValueAtTime') {
        param.value = args[0];
      }
    }
  } else if (args.length > 0) {
    param.value = args[0];
  }
}

export class DBZAudioDirector {
  constructor({ pannerPoolSize = 16, manifestUrl = './assets/audio/manifest.json' } = {}) {
    this.ctx = null;
    this.manifestUrl = manifestUrl;
    this.manifest = null;
    this.manifestLoading = false;
    this.manifestLoaded = false;
    this._manifestReadyPromise = null;
    this._loadedSpeakers = new Set();
    this._speakerLoadPromises = new Map();
    this._loadedZones = new Set();
    this._zoneLoadPromises = new Map();
    this._urlDecodePromises = new Map();
    this._prioritySpeakers = ['announcer', 'goku', 'vegeta'];
    this._priorityZone = 'wasteland';
    this.activeAmbienceZone = 'wasteland';

    this.pannerPoolSize = pannerPoolSize;
    this._pannerPool = [];
    this.onVoiceCaption = null;

    this.buffers = {
      sfx: new Map(),
      music: new Map(), // key -> { rhythm/main/lead: AudioBuffer }
      voices: new Map(), // `${speaker}/${cue}` -> AudioBuffer
    };

    this.userVolumes = {
      master: 0.85,
      music: 0.85,
      sfx: 0.90,
      voice: 0.78,
    };

    this.buses = {};
    this.masterVolGain = null;
    this.masterComp = null;
    this.sidechainMode = 'gain_fallback';
    this._sidechainWorklets = [];

    // Synchronized 4-tier adaptive music state
    this.musicState = {
      mode: 'silent', // 'silent' | 'lobby' | 'battle' | 'victory' | 'defeat'
      zoneId: 'wasteland',
      bpm: 122,
      tier: 0, // 0=neutral, 1=exchange, 2=sparking, 3=climax
      intensity: 0.25,
      freeRoam: false,
      activeKey: '',
      startedAt: 0,
      tierLockedUntil: 0,
      nodes: [], // active looping AudioBufferSourceNodes
      stemGains: { neutral: null, exchange: null, sparking: null, climax: null },
      rhythmGain: null,
      leadGain: null,
      rhythmFilter: null,
      groupGain: null,
    };

    // Monophonic voice channels (supports 1v1, 3v3 & 3-actor 2P Co-Op Raid!)
    this.voiceChatterLevel = 'reduced'; // 'reduced' | 'classic' | 'minimal'
    this._lastFighterSpokenAt = -999;
    this._lastFighterEffortAt = -999;
    this._lastFighterEffortRejectAt = -999;
    this._lastAnnouncerAt = -999;
    this._voiceRng = () => Math.random();

    this.voiceChannels = {
      slot0: { src: null, gain: null, priority: 0, cue: '', endsAt: 0, lastKiaiAt: -999, lastHitAt: -999, lastKiaiIdx: -1, lastHitIdx: -1, lastCueAt: {} },
      slot1: { src: null, gain: null, priority: 0, cue: '', endsAt: 0, lastKiaiAt: -999, lastHitAt: -999, lastKiaiIdx: -1, lastHitIdx: -1, lastCueAt: {} },
      slot2: { src: null, gain: null, priority: 0, cue: '', endsAt: 0, lastKiaiAt: -999, lastHitAt: -999, lastKiaiIdx: -1, lastHitIdx: -1, lastCueAt: {} },
      announcer: { src: null, gain: null, priority: 0, cue: '', endsAt: 0, lastKiaiAt: -999, lastHitAt: -999, lastKiaiIdx: -1, lastHitIdx: -1, lastCueAt: {} },
    };

    // Continuous global loop rigs (started lazily once buffers decode)
    this._loops = {
      flightWind: null,
      beamClash: null,
      meleeClash: null,
      ambienceWasteland: null,
      ambienceNamek: null,
      ambienceTournament: null,
      ambienceTimeChamber: null,
      ambienceCellGames: null,
      ambienceWestCity: null,
    };

    // Dedicated per-fighter 3D HRTF spatial loop rigs (kept strictly separate from 16-slot transient panner pool!)
    this._fighterLoops = [
      { auraBase: null, auraSsj: null, dragonDash: null, terrainSkid: null },
      { auraBase: null, auraSsj: null, dragonDash: null, terrainSkid: null },
    ];
    this._lastListenerPos = null;
    this._lastListenerVel = null;

    // Non-repeating round-robin variant index tracker
    this._lastVariantIdx = new Map();

    // Read-only sim observation edge trackers (NEVER mutates sim!)
    this._obs = {
      prevHeavyCharge: [0, 0, 0],
      prevMashA: 0,
      prevMashB: 0,
      prevMeleeMashA: 0,
      prevMeleeMashB: 0,
      prevHellzoneConvergeTick: -999,
      lastWaterSkimAt: -9,
      sparkCooldown: 0,
      whizbyIds: new Set(),
      whizbyObjs: new WeakSet(),
    };

    // Telemetry for automated & browser QA
    this.telemetry = {
      sfxPlayed: 0,
      voicesPlayed: 0,
      voicesSuppressed: 0,
      uiPlayed: 0,
      stingersPlayed: 0,
      whizbyPlayed: 0,
      negativeSpaceDucks: 0,
      sidechainDucks: 0,
      dopplerEvents: 0,
      lastSfxKey: '',
      lastVoiceKey: '',
      recentSfx: [],
      recentVoices: [],
      lastMusicMode: 'silent',
      totalPannersAllocated: 0,
      fixedLoopPannersAllocated: 0,
      pannerPoolSize: pannerPoolSize,
      leakedPanners: 0,
      fetchErrors: 0,
    };
  }

  attachContext(ctx) {
    if (this.ctx === ctx) return;
    this.ctx = ctx;

    // Master Limiter/Compressor + Soft Safety Ceiling
    const comp = ctx.createDynamicsCompressor();
    if (comp.threshold) comp.threshold.value = -9;
    if (comp.knee) comp.knee.value = 10;
    if (comp.ratio) comp.ratio.value = 8;
    if (comp.attack) comp.attack.value = 0.002;
    if (comp.release) comp.release.value = 0.16;

    const sat = ctx.createWaveShaper ? ctx.createWaveShaper() : null;
    if (sat) {
      const curve = new Float32Array(256);
      for (let i = 0; i < 256; i++) {
        const x = (i * 2) / 255 - 1;
        curve[i] = Math.tanh(x * 1.45) / Math.tanh(1.45);
      }
      sat.curve = curve;
      sat.oversample = '2x';
    }

    const masterVol = ctx.createGain();
    masterVol.gain.value = this.userVolumes.master;

    if (sat) {
      masterVol.connect(sat);
      sat.connect(comp);
    } else {
      masterVol.connect(comp);
    }
    comp.connect(ctx.destination);
    this.masterVolGain = masterVol;
    this.masterComp = comp;

    // Short stereo outdoor canyon reverb send for SFX & Voices
    let reverbSend = null;
    if (typeof ctx.createConvolver === 'function' && typeof ctx.createBuffer === 'function') {
      try {
        const rev = ctx.createConvolver();
        const rate = ctx.sampleRate || 44100;
        const len = Math.floor(rate * 1.35);
        const ir = ctx.createBuffer(2, len, rate);
        for (let ch = 0; ch < 2; ch++) {
          const d = ir.getChannelData(ch);
          for (let i = 0; i < len; i++) {
            const t = i / len;
            d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 3.0) * 0.38;
          }
        }
        rev.buffer = ir;
        reverbSend = ctx.createGain();
        reverbSend.gain.value = 0.20;
        reverbSend.connect(rev);
        rev.connect(masterVol);
      } catch (_) {
        reverbSend = null;
      }
    }

    const makeBus = (name, reverbAmount = 0) => {
      const input = ctx.createGain();
      const duckGain = ctx.createGain();
      const userGain = ctx.createGain();
      input.gain.value = 1.0;
      duckGain.gain.value = 1.0;
      userGain.gain.value = BASE_BUS_GAINS[name];

      let deharshFilter = null;
      if (name === 'voices' && typeof ctx.createBiquadFilter === 'function') {
        deharshFilter = ctx.createBiquadFilter();
        deharshFilter.type = 'highshelf';
        if (deharshFilter.frequency) deharshFilter.frequency.value = 5200;
        if (deharshFilter.gain) deharshFilter.gain.value = -2.5;
        input.connect(deharshFilter);
        deharshFilter.connect(duckGain);
      } else {
        input.connect(duckGain);
      }

      duckGain.connect(userGain);
      userGain.connect(masterVol);
      if (reverbSend && reverbAmount > 0) {
        const send = ctx.createGain();
        send.gain.value = reverbAmount;
        userGain.connect(send);
        send.connect(reverbSend);
      }
      return deharshFilter ? { input, deharshFilter, duckGain, userGain } : { input, duckGain, userGain };
    };

    this.buses = {
      sfx: makeBus('sfx', 0.16),
      voices: makeBus('voices', 0.10),
      announcer: this._createAnnouncerBus(ctx, masterVol),
      music: makeBus('music', 0.0),
      ambience: makeBus('ambience', 0.0),
      ui: makeBus('ui', 0.0),
    };

    this._initPannerPool();
    this._initSidechainWorklet();
    this.setVolumes(this.userVolumes);
  }

  /**
   * Generates a 2.1 s stereo Boxing-Arena / World Tournament Stadium Impulse Response
   * with concrete bowl early reflections and warm air-absorbed decaying reverberation.
   */
  _buildStadiumArenaImpulseResponse(ctx, durationSec = 2.1) {
    const rate = ctx.sampleRate || 44100;
    const len = Math.max(1024, Math.floor(rate * durationSec));
    const ir = ctx.createBuffer(2, len, rate);

    // Deterministic seeded PRNG (LCG) for clean, repeatable stadium IR texture
    let seed = 0x57ad1001;
    const nextRand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed / 0xffffffff) * 2.0 - 1.0;
    };

    // Stadium concrete canopy / bleacher early reflection taps (ms, ampL, ampR)
    const earlyTaps = [
      [11, 0.42, 0.31],
      [19, 0.28, 0.40],
      [29, 0.34, 0.24],
      [43, 0.24, 0.32],
      [58, 0.21, 0.19],
      [74, 0.17, 0.22],
      [96, 0.14, 0.13],
    ];

    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (const [ms, ampL, ampR] of earlyTaps) {
        const idx = Math.min(len - 1, Math.floor((ms / 1000) * rate) + (ch === 1 ? 17 : 0));
        d[idx] += (ch === 0 ? ampL : ampR) * (ch === 0 ? 1 : -1);
      }

      // Smooth diffuse stadium tail with progressive air-absorption lowpass
      let lpState = 0.0;
      const tailStart = Math.floor(0.022 * rate);
      for (let i = tailStart; i < len; i++) {
        const tSec = i / rate;
        const frac = i / len;
        const fadeIn = Math.min(1.0, (i - tailStart) / (0.045 * rate));
        const env = (0.62 * Math.exp(-tSec * 2.35) + 0.38 * Math.exp(-tSec * 1.18)) * (1.0 - frac * 0.35);
        const raw = nextRand();
        const alpha = Math.max(0.08, 0.42 - frac * 0.28);
        lpState += (raw - lpState) * alpha;
        d[i] += lpState * env * fadeIn * 0.32;
      }
    }
    return ir;
  }

  /**
   * Dedicated Boxing-Arena / World Tournament Stadium PA Announcer Bus:
   * High-pass 165 Hz -> Horn Presence Peaking (+4.0 dB @ 2250 Hz, Q=1.35) ->
   * Subtle PA Megaphone Warmth WaveShaper -> Broadcast DynamicsCompressor ->
   * Parallel Dry (0.78) + 35 ms Pre-Delay -> 2.1 s Stereo Stadium Hall Convolver ->
   * Wet Low-Pass (3.8 kHz) -> Wet Gain (0.36).
   * Intentionally omits the -2.5 dB @ 5.2 kHz fighter de-harsh dulling filter!
   */
  _createAnnouncerBus(ctx, masterVol) {
    const input = ctx.createGain();
    input.gain.value = 1.0;

    let chainTail = input;

    let highpassFilter = null;
    let presenceFilter = null;
    if (typeof ctx.createBiquadFilter === 'function') {
      highpassFilter = ctx.createBiquadFilter();
      highpassFilter.type = 'highpass';
      if (highpassFilter.frequency) highpassFilter.frequency.value = 165;
      if (highpassFilter.Q) highpassFilter.Q.value = 0.72;
      chainTail.connect(highpassFilter);
      chainTail = highpassFilter;

      presenceFilter = ctx.createBiquadFilter();
      presenceFilter.type = 'peaking';
      if (presenceFilter.frequency) presenceFilter.frequency.value = 2250;
      if (presenceFilter.Q) presenceFilter.Q.value = 1.35;
      if (presenceFilter.gain) presenceFilter.gain.value = 4.0;
      chainTail.connect(presenceFilter);
      chainTail = presenceFilter;
    }

    let saturator = null;
    if (typeof ctx.createWaveShaper === 'function') {
      saturator = ctx.createWaveShaper();
      const curve = new Float32Array(256);
      const drive = 1.35;
      const norm = Math.tanh(drive);
      for (let i = 0; i < 256; i++) {
        const x = (i * 2) / 255 - 1;
        curve[i] = Math.tanh(x * drive) / norm;
      }
      saturator.curve = curve;
      saturator.oversample = '2x';
      chainTail.connect(saturator);
      chainTail = saturator;
    }

    let compressor = null;
    if (typeof ctx.createDynamicsCompressor === 'function') {
      compressor = ctx.createDynamicsCompressor();
      if (compressor.threshold) compressor.threshold.value = -16;
      if (compressor.knee) compressor.knee.value = 14;
      if (compressor.ratio) compressor.ratio.value = 5.5;
      if (compressor.attack) compressor.attack.value = 0.004;
      if (compressor.release) compressor.release.value = 0.14;
      chainTail.connect(compressor);
      chainTail = compressor;
    }

    const mixGain = ctx.createGain();
    mixGain.gain.value = 1.0;

    const dryGain = ctx.createGain();
    dryGain.gain.value = 0.78;
    chainTail.connect(dryGain);
    dryGain.connect(mixGain);

    let preDelay = null;
    let arenaConvolver = null;
    let wetLowpass = null;
    let wetGain = null;
    if (typeof ctx.createConvolver === 'function' && typeof ctx.createBuffer === 'function') {
      try {
        arenaConvolver = ctx.createConvolver();
        arenaConvolver.buffer = this._buildStadiumArenaImpulseResponse(ctx, 2.1);

        let wetHead = chainTail;
        if (typeof ctx.createDelay === 'function') {
          preDelay = ctx.createDelay(0.2);
          if (preDelay.delayTime) preDelay.delayTime.value = 0.035;
          wetHead.connect(preDelay);
          wetHead = preDelay;
        }
        wetHead.connect(arenaConvolver);

        let wetTail = arenaConvolver;
        if (typeof ctx.createBiquadFilter === 'function') {
          wetLowpass = ctx.createBiquadFilter();
          wetLowpass.type = 'lowpass';
          if (wetLowpass.frequency) wetLowpass.frequency.value = 3800;
          if (wetLowpass.Q) wetLowpass.Q.value = 0.7;
          wetTail.connect(wetLowpass);
          wetTail = wetLowpass;
        }

        wetGain = ctx.createGain();
        wetGain.gain.value = 0.36;
        wetTail.connect(wetGain);
        wetGain.connect(mixGain);
      } catch (_) {
        preDelay = null;
        arenaConvolver = null;
        wetLowpass = null;
        wetGain = null;
      }
    }

    const duckGain = ctx.createGain();
    duckGain.gain.value = 1.0;
    const userGain = ctx.createGain();
    userGain.gain.value = ANNOUNCER_BUS_BASE_GAIN;

    mixGain.connect(duckGain);
    duckGain.connect(userGain);
    userGain.connect(masterVol);

    return {
      input,
      highpassFilter,
      presenceFilter,
      saturator,
      compressor,
      dryGain,
      preDelay,
      arenaConvolver,
      wetLowpass,
      wetGain,
      mixGain,
      duckGain,
      userGain,
      deharshFilter: null,
    };
  }

  /**
   * Optional AudioWorkletNode sidechain ducker on music & ambience buses (with automatic GainNode fallback).
   */
  _initSidechainWorklet() {
    this._sidechainWorklets = [];
    this.sidechainMode = 'gain_fallback';
    if (
      !this.ctx ||
      !this.ctx.audioWorklet ||
      typeof this.ctx.audioWorklet.addModule !== 'function' ||
      typeof AudioWorkletNode !== 'function' ||
      typeof Blob !== 'function' ||
      typeof URL === 'undefined' ||
      typeof URL.createObjectURL !== 'function'
    ) {
      return;
    }
    const ctxRef = this.ctx;
    let blobUrl = null;
    try {
      blobUrl = URL.createObjectURL(new Blob([SIDECHAIN_WORKLET_CODE], { type: 'application/javascript' }));
      ctxRef.audioWorklet
        .addModule(blobUrl)
        .then(() => {
          if (this.ctx !== ctxRef) return;
          const attachBusWorklet = (bus, scaleMult) => {
            if (!bus?.input || !bus?.duckGain) return;
            try {
              const wn = new AudioWorkletNode(ctxRef, 'dbz-sidechain-ducker', {
                numberOfInputs: 1,
                numberOfOutputs: 1,
                outputChannelCount: [2],
              });
              bus.input.disconnect(bus.duckGain);
              bus.input.connect(wn);
              wn.connect(bus.duckGain);
              bus.sidechainNode = wn;
              this._sidechainWorklets.push({ node: wn, scaleMult });
            } catch (_) {}
          };
          attachBusWorklet(this.buses.music, 1.0);
          attachBusWorklet(this.buses.ambience, 1.08);
          if (this._sidechainWorklets.length > 0) {
            this.sidechainMode = 'audio_worklet';
          }
        })
        .catch(() => {
          this.sidechainMode = 'gain_fallback';
        })
        .finally(() => {
          try { if (blobUrl && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(blobUrl); } catch (_) {}
        });
    } catch (_) {
      this.sidechainMode = 'gain_fallback';
    }
  }

  _initPannerPool() {
    this._pannerPool = [];
    if (!this.ctx || !this.buses.sfx) return;
    for (let i = 0; i < this.pannerPoolSize; i++) {
      let node;
      if (typeof this.ctx.createPanner === 'function') {
        node = this.ctx.createPanner();
        node.panningModel = 'HRTF';
        node.distanceModel = 'inverse';
        node.refDistance = 3.2;
        node.maxDistance = 135;
        node.rolloffFactor = 1.05;
      } else {
        node = this.ctx.createGain();
      }
      node.connect(this.buses.sfx.input);
      this._pannerPool.push({ node, inUse: false, startedAt: 0 });
      this.telemetry.totalPannersAllocated++;
    }
  }

  acquirePanner(worldPos) {
    if (!worldPos || this._pannerPool.length === 0) {
      return { target: this.buses.sfx?.input || null, slot: null };
    }
    const now = this.ctx ? this.ctx.currentTime : 0;
    let chosen = this._pannerPool.find((s) => !s.inUse);
    if (!chosen) {
      // Steal oldest slot cleanly (0 new allocations!)
      chosen = this._pannerPool.reduce((a, b) => (a.startedAt <= b.startedAt ? a : b));
    }
    chosen.inUse = true;
    chosen.startedAt = now;
    const p = chosen.node;
    if (p.positionX) {
      safeParam(p.positionX, 'setValueAtTime', worldPos.x || 0, now);
      safeParam(p.positionY, 'setValueAtTime', worldPos.y || 0, now);
      safeParam(p.positionZ, 'setValueAtTime', worldPos.z || 0, now);
    }
    return { target: p, slot: chosen };
  }

  releasePanner(slot) {
    if (slot) slot.inUse = false;
  }

  setVolumes(partial = {}) {
    if (partial.master !== undefined) this.userVolumes.master = clamp01(partial.master);
    if (partial.music !== undefined) this.userVolumes.music = clamp01(partial.music);
    if (partial.sfx !== undefined) this.userVolumes.sfx = clamp01(partial.sfx);
    if (partial.voice !== undefined) this.userVolumes.voice = clamp01(partial.voice);

    if (!this.ctx || !this.masterVolGain) return;
    const now = this.ctx.currentTime;
    safeParam(this.masterVolGain.gain, 'setTargetAtTime', this.userVolumes.master, now, 0.02);
    if (this.buses.music) {
      safeParam(this.buses.music.userGain.gain, 'setTargetAtTime', BASE_BUS_GAINS.music * this.userVolumes.music, now, 0.025);
    }
    if (this.buses.sfx) {
      safeParam(this.buses.sfx.userGain.gain, 'setTargetAtTime', BASE_BUS_GAINS.sfx * this.userVolumes.sfx, now, 0.02);
    }
    if (this.buses.ambience) {
      safeParam(this.buses.ambience.userGain.gain, 'setTargetAtTime', BASE_BUS_GAINS.ambience * this.userVolumes.sfx, now, 0.03);
    }
    if (this.buses.ui) {
      safeParam(this.buses.ui.userGain.gain, 'setTargetAtTime', BASE_BUS_GAINS.ui * this.userVolumes.sfx, now, 0.02);
    }
    if (this.buses.voices) {
      safeParam(this.buses.voices.userGain.gain, 'setTargetAtTime', BASE_BUS_GAINS.voices * this.userVolumes.voice, now, 0.02);
    }
    if (this.buses.announcer) {
      safeParam(this.buses.announcer.userGain.gain, 'setTargetAtTime', ANNOUNCER_BUS_BASE_GAIN * this.userVolumes.voice, now, 0.02);
    }
  }

  /**
   * Configures voice chatter density & global cross-channel pacing:
   * - `'reduced'` (default): >55% chatter reduction, 2.0s spoken / 1.15s effort pacing, 0.42x non-major prob.
   * - `'classic'`: 1.0s spoken / 0.55s effort pacing, full non-major frequency.
   * - `'minimal'`: iconic/major cues only (priority >= 80), 3.2s spoken pacing, routine efforts muted.
   */
  setVoiceChatterLevel(level) {
    const norm = String(level || '').toLowerCase();
    if (norm === 'reduced' || norm === 'classic' || norm === 'minimal') {
      this.voiceChatterLevel = norm;
    } else {
      this.voiceChatterLevel = 'reduced';
    }
    return this.voiceChatterLevel;
  }

  /**
   * Ducks ONLY the dedicated duckGain multiplier (NEVER overwrites userVolumes!).
   */
  duckBackground({ musicScale = 0.48, ambienceScale = 0.55, holdSec = 0.03, recoverSec = 0.28 } = {}) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const applyDuck = (bus, scale) => {
      if (!bus?.duckGain) return;
      const g = bus.duckGain.gain;
      if (typeof g.cancelScheduledValues === 'function') g.cancelScheduledValues(now);
      safeParam(g, 'setValueAtTime', Math.max(0.05, scale), now);
      if (holdSec > 0) safeParam(g, 'setValueAtTime', Math.max(0.05, scale), now + holdSec);
      safeParam(g, 'linearRampToValueAtTime', 1.0, now + holdSec + recoverSec);
    };
    applyDuck(this.buses.music, musicScale);
    applyDuck(this.buses.ambience, ambienceScale);
  }

  /**
   * Cinema-grade sidechain ducker (`-4.5 dB` for `350 ms` + optional `50 ms` negative-space pre-drop).
   * Routes through AudioWorkletNode when active, with identical zero-latency GainNode fallback.
   * NEVER overwrites userVolumes / userGain!
   */
  triggerSidechainDuck({
    duckDb = -4.5,
    durationMs = 350,
    preDropMs = 0,
    preDropScale = 0.16,
    ambienceDuckDb = -3.8,
  } = {}) {
    if (!this.ctx) return false;
    this.telemetry.sidechainDucks++;
    if (preDropMs > 0) this.telemetry.negativeSpaceDucks++;

    const musicScale = Math.max(0.08, Math.min(1.0, Math.pow(10, duckDb / 20)));
    const ambScale = Math.max(0.10, Math.min(1.0, Math.pow(10, ambienceDuckDb / 20)));
    const durSec = Math.max(0.05, durationMs / 1000.0);
    const preSec = Math.max(0.0, preDropMs / 1000.0);

    if (this.sidechainMode === 'audio_worklet' && this._sidechainWorklets.length > 0) {
      for (const entry of this._sidechainWorklets) {
        try {
          entry.node.port.postMessage({
            preDropMs,
            preDropScale,
            duckScale: Math.min(1.0, musicScale * entry.scaleMult),
            durationMs,
          });
        } catch (_) {}
      }
      return true;
    }

    const now = this.ctx.currentTime;
    const schedule = (bus, targetScale) => {
      if (!bus?.duckGain) return;
      const g = bus.duckGain.gain;
      if (typeof g.cancelScheduledValues === 'function') g.cancelScheduledValues(now);
      if (preSec > 0) {
        safeParam(g, 'setValueAtTime', Math.max(0.05, preDropScale), now);
        safeParam(g, 'setValueAtTime', targetScale, now + preSec);
        safeParam(g, 'linearRampToValueAtTime', 1.0, now + preSec + durSec);
      } else {
        safeParam(g, 'setValueAtTime', targetScale, now);
        safeParam(g, 'linearRampToValueAtTime', 1.0, now + durSec);
      }
    };
    schedule(this.buses.music, musicScale);
    schedule(this.buses.ambience, ambScale);
    return true;
  }

  /**
   * Classic Dragon Ball FighterZ / anime "negative space" pre-explosion micro-duck!
   */
  triggerNegativeSpaceDuck(dropMs = 50, recoverSec = 0.35) {
    this.triggerSidechainDuck({
      duckDb: -4.5,
      durationMs: Math.round(Math.max(0.12, recoverSec) * 1000),
      preDropMs: Math.max(20, dropMs),
      preDropScale: 0.16,
    });
  }

  async _decodeUrl(url) {
    if (!url || !this.ctx || typeof fetch !== 'function') return null;
    if (this._urlDecodePromises.has(url)) return this._urlDecodePromises.get(url);
    const p = (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) {
          this.telemetry.fetchErrors++;
          return null;
        }
        const ab = await res.arrayBuffer();
        return await this.ctx.decodeAudioData(ab);
      } catch (_) {
        this.telemetry.fetchErrors++;
        return null;
      } finally {
        this._urlDecodePromises.delete(url);
      }
    })();
    this._urlDecodePromises.set(url, p);
    return p;
  }

  async _runBounded(tasks, concurrency = 6) {
    let cursor = 0;
    const worker = async () => {
      while (cursor < tasks.length) {
        const idx = cursor++;
        await tasks[idx]();
      }
    };
    const count = Math.min(concurrency, Math.max(1, tasks.length));
    await Promise.all(Array.from({ length: count }, worker));
  }

  /**
   * Lazy on-demand voice bank streaming for a specific speaker (e.g., 'trunks', 'gohan', 'piccolo').
   * Deduplicates concurrent calls and returns true once the speaker's cues are ready.
   */
  async ensureSpeakerLoaded(speakerId) {
    if (!speakerId || !this.ctx) return false;
    if (this._loadedSpeakers.has(speakerId)) return true;
    if (this._speakerLoadPromises.has(speakerId)) {
      return this._speakerLoadPromises.get(speakerId);
    }
    if (!this.manifest && this._manifestReadyPromise) {
      await this._manifestReadyPromise;
    }
    const cues = this.manifest?.voices?.[speakerId];
    if (!cues) return false;

    const loadPromise = (async () => {
      const tasks = [];
      for (const [cue, url] of Object.entries(cues)) {
        const mapKey = `${speakerId}/${cue}`;
        if (this.buffers.voices.has(mapKey)) continue;
        tasks.push(async () => {
          const buf = await this._decodeUrl(url);
          if (buf) this.buffers.voices.set(mapKey, buf);
        });
      }
      if (tasks.length > 0) {
        await this._runBounded(tasks, 4);
      }
      const loadedAny = Object.keys(cues).some((cue) => this.buffers.voices.has(`${speakerId}/${cue}`));
      if (loadedAny || tasks.length === 0) {
        this._loadedSpeakers.add(speakerId);
      }
      return loadedAny || tasks.length === 0;
    })();

    this._speakerLoadPromises.set(speakerId, loadPromise);
    try {
      return await loadPromise;
    } finally {
      this._speakerLoadPromises.delete(speakerId);
    }
  }

  /**
   * Lazy on-demand zone music stems & ambience streaming for a specific arena zone.
   */
  async ensureZoneLoaded(zoneId) {
    const z = ZONE_AMBIENCE_SLOTS[zoneId] ? zoneId : 'wasteland';
    if (!this.ctx) return false;
    if (this._loadedZones.has(z)) return true;
    if (this._zoneLoadPromises.has(z)) return this._zoneLoadPromises.get(z);
    if (!this.manifest && this._manifestReadyPromise) {
      await this._manifestReadyPromise;
    }
    if (!this.manifest) return false;

    const loadPromise = (async () => {
      const tasks = [];
      const musicEntry = this.manifest.music?.[z];
      if (musicEntry) {
        let stemMap = this.buffers.music.get(z);
        if (!stemMap) {
          stemMap = {};
          this.buffers.music.set(z, stemMap);
        }
        for (const [stem, url] of Object.entries(musicEntry.tracks || {})) {
          if (stemMap[stem]) continue;
          tasks.push(async () => {
            const buf = await this._decodeUrl(url);
            if (buf) {
              stemMap[stem] = buf;
              this._onMusicBufferReady(z);
            }
          });
        }
      }
      const ambKey = ZONE_AMBIENCE_SLOTS[z]?.key;
      const ambUrl = ambKey ? this.manifest.sfx?.[ambKey] : null;
      if (ambUrl && !this.buffers.sfx.has(ambKey)) {
        tasks.push(async () => {
          const buf = await this._decodeUrl(ambUrl);
          if (buf) {
            this.buffers.sfx.set(ambKey, buf);
            if (this.activeAmbienceZone === z) {
              this.setZoneAmbience(z);
            }
          }
        });
      }
      if (tasks.length > 0) {
        await this._runBounded(tasks, 4);
      }
      this._loadedZones.add(z);
      return true;
    })();

    this._zoneLoadPromises.set(z, loadPromise);
    try {
      return await loadPromise;
    } finally {
      this._zoneLoadPromises.delete(z);
    }
  }

  /**
   * Hints priority match context (active zone + active fighters) for immediate lazy streaming.
   */
  preloadMatchContext({ zoneId = null, fighters = [] } = {}) {
    if (zoneId && ZONE_AMBIENCE_SLOTS[zoneId]) {
      this._priorityZone = zoneId;
      this.ensureZoneLoaded(zoneId);
    }
    const speakers = new Set(['announcer']);
    for (const f of fighters) {
      if (f) speakers.add(f);
    }
    this._prioritySpeakers = [...speakers];
    for (const spk of speakers) {
      this.ensureSpeakerLoaded(spk);
    }
  }

  async loadManifest(customManifest = null, { priorityZone = null, prioritySpeakers = null, backgroundStream = true } = {}) {
    if (this.manifestLoaded || this.manifestLoading || !this.ctx) return false;
    this.manifestLoading = true;
    let resolveManifestReady = null;
    this._manifestReadyPromise = new Promise((res) => { resolveManifestReady = res; });
    try {
      if (customManifest) {
        this.manifest = customManifest;
      } else if (typeof fetch === 'function') {
        const res = await fetch(this.manifestUrl, { cache: 'no-store' });
        if (!res.ok) throw new Error(`Manifest HTTP ${res.status}`);
        this.manifest = await res.json();
      } else {
        this.manifestLoading = false;
        resolveManifestReady?.(false);
        return false;
      }
      resolveManifestReady?.(true);

      const activeZone = ZONE_AMBIENCE_SLOTS[priorityZone || this.musicState.zoneId || this._priorityZone]
        ? (priorityZone || this.musicState.zoneId || this._priorityZone)
        : 'wasteland';
      const activeSpeakers = new Set(
        Array.isArray(prioritySpeakers) && prioritySpeakers.length > 0
          ? ['announcer', ...prioritySpeakers]
          : this._prioritySpeakers
      );
      const otherZoneAmbKeys = new Set(
        Object.entries(ZONE_AMBIENCE_SLOTS)
          .filter(([z]) => z !== activeZone)
          .map(([, cfg]) => cfg.key)
      );

      // Phase 1 (Priority): Lobby + Active Zone music + stingers, UI & core SFX, active zone ambience, active 2 fighters + announcer
      const priorityMusicKeys = new Set(['lobby', activeZone, 'stinger_fight', 'stinger_victory', 'stinger_defeat']);
      const priorityTasks = [];

      for (const mKey of priorityMusicKeys) {
        const entry = this.manifest.music?.[mKey];
        if (!entry) continue;
        let stemMap = this.buffers.music.get(mKey);
        if (!stemMap) {
          stemMap = {};
          this.buffers.music.set(mKey, stemMap);
        }
        for (const [stem, url] of Object.entries(entry.tracks || {})) {
          if (stemMap[stem]) continue;
          priorityTasks.push(async () => {
            const buf = await this._decodeUrl(url);
            if (buf) {
              stemMap[stem] = buf;
              this._onMusicBufferReady(mKey);
            }
          });
        }
      }

      // Priority SFX: UI first, then active zone ambience, then core combat SFX
      const sfxEntries = Object.entries(this.manifest.sfx || {});
      sfxEntries.sort(([a], [b]) => {
        const rank = (k) => (k.startsWith('ui_') ? 0 : k === ZONE_AMBIENCE_SLOTS[activeZone]?.key ? 1 : 2);
        return rank(a) - rank(b);
      });
      for (const [sKey, url] of sfxEntries) {
        if (otherZoneAmbKeys.has(sKey)) continue;
        if (this.buffers.sfx.has(sKey)) continue;
        priorityTasks.push(async () => {
          const buf = await this._decodeUrl(url);
          if (buf) this.buffers.sfx.set(sKey, buf);
        });
      }

      await this._runBounded(priorityTasks, 8);
      this._loadedZones.add(activeZone);

      // Load active priority speakers (announcer + active 2 fighters)
      await Promise.all([...activeSpeakers].map((spk) => this.ensureSpeakerLoaded(spk)));

      this.manifestLoaded = true;
      this._onMusicBufferReady(this.musicState.activeKey || 'lobby');

      // Phase 2 (Background idle streaming): remaining zones & remaining roster voices
      if (backgroundStream) {
        const remainingZones = Object.keys(ZONE_AMBIENCE_SLOTS).filter((z) => z !== activeZone);
        const remainingSpeakers = Object.keys(this.manifest.voices || {}).filter((spk) => !activeSpeakers.has(spk));
        const scheduleBg = () => {
          (async () => {
            for (const z of remainingZones) {
              await this.ensureZoneLoaded(z);
            }
            for (const spk of remainingSpeakers) {
              await this.ensureSpeakerLoaded(spk);
            }
          })();
        };
        if (typeof setTimeout === 'function') {
          setTimeout(scheduleBg, 40);
        } else {
          scheduleBg();
        }
      }

      return true;
    } catch (_) {
      this.telemetry.fetchErrors++;
      resolveManifestReady?.(false);
      return false;
    } finally {
      this.manifestLoading = false;
    }
  }

  /** Helper for unit tests to inject synthetic buffers cleanly without fetch */
  registerMockBuffers(manifest, { lazySpeakers = null } = {}) {
    this.manifest = manifest;
    const makeFakeBuf = (dur = 1.0) => ({ duration: dur, sampleRate: 44100, numberOfChannels: 2 });
    for (const key of Object.keys(manifest.sfx || {})) {
      this.buffers.sfx.set(key, makeFakeBuf(0.4));
    }
    for (const [mKey, entry] of Object.entries(manifest.music || {})) {
      const m = {};
      for (const stem of Object.keys(entry.tracks || {})) {
        m[stem] = makeFakeBuf(entry.loop ? 22.0 : 4.5);
      }
      this.buffers.music.set(mKey, m);
      if (ZONE_AMBIENCE_SLOTS[mKey]) this._loadedZones.add(mKey);
    }
    const skipSet = lazySpeakers ? new Set(lazySpeakers) : null;
    for (const [spk, cues] of Object.entries(manifest.voices || {})) {
      if (skipSet && skipSet.has(spk)) continue;
      for (const cue of Object.keys(cues || {})) {
        this.buffers.voices.set(`${spk}/${cue}`, makeFakeBuf(0.65));
      }
      this._loadedSpeakers.add(spk);
    }
    this.manifestLoaded = true;
  }

  resolveSfxKey(kind, opts = {}) {
    if (kind === 'beam_charge') {
      const fid = opts.fighterId || 'goku';
      if (fid === 'vegeta') return 'beam_charge_galick';
      if (fid === 'piccolo') return 'beam_charge_makankosappo';
      if (fid === 'frieza') return 'beam_charge_deathwave';
      if (fid === 'trunks') return 'beam_charge_galick';
      if (fid === 'cell') return 'beam_charge_cell';
      return 'beam_charge_kamehameha';
    }
    if (kind === 'beam_fire') {
      const fid = opts.fighterId || 'goku';
      if (fid === 'vegeta') return 'beam_fire_galick';
      if (fid === 'piccolo') return 'beam_fire_makankosappo';
      if (fid === 'frieza') return 'beam_fire_deathwave';
      if (fid === 'trunks') return 'beam_fire_galick';
      if (fid === 'cell') return 'cell_solar_kamehameha';
      return 'beam_fire_kamehameha';
    }
    if (kind === 'special_fired') {
      const fid = opts.fighterId || 'goku';
      if (fid === 'vegeta') return 'special_big_bang';
      if (fid === 'piccolo') return 'special_hellzone_scatter';
      if (fid === 'frieza') return 'special_death_ball';
      if (fid === 'trunks') return 'sword_slash_wave';
      if (fid === 'gohan') return 'special_big_bang';
      if (fid === 'cell') return 'revenge_counter_burst';
      return 'special_spirit_sphere';
    }
    if (kind === 'melee_whiff') {
      return opts.isHeavy || (opts.comboStep || 1) >= 3 ? 'melee_whiff_heavy' : 'melee_whiff_light';
    }
    if (kind === 'melee_hit_light') {
      const step = opts.comboStep || 1;
      if (step === 2) return 'melee_hit_cross';
      if (step === 3) return 'melee_hit_kick';
      if (step >= 4) return 'melee_hit_flurry';
      return 'melee_hit_jab';
    }
    return SFX_EVENT_TO_KEY[kind] || kind;
  }

  /**
   * Isolated crisp Manga-Panel / Scouter UI foley helper (routes strictly through UI bus, zero reverb/EQ jitter).
   */
  playUiFoley(kind, opts = {}) {
    const map = {
      manga_slash: 'ui_manga_slash',
      manga_confirm: 'ui_manga_confirm',
      manga_back: 'ui_manga_back',
      faceoff_clash: 'ui_faceoff_clash',
      scouter_lock: 'ui_scouter_lock',
      hover: 'ui_hover',
      confirm: 'ui_confirm',
      back: 'ui_back',
      capsule_upgrade: 'ui_capsule_upgrade',
      awaken_ready: 'ui_awaken_ready',
    };
    const key = map[kind] || (String(kind || '').startsWith('ui_') ? kind : 'ui_manga_confirm');
    return this.playSfxBuffer(key, null, {
      intensity: opts.intensity ?? (key === 'ui_hover' ? 0.58 : 0.88),
      playbackRate: opts.playbackRate ?? 1.0,
      noVariant: true,
    });
  }

  /**
   * Resolves a non-repeating `_1.._3` round-robin variant when available in the SFX bank.
   */
  resolveVariantKey(baseKey) {
    const candidates = ROUND_ROBIN_SETS[baseKey];
    if (!candidates) return baseKey;
    const available = candidates.filter((k) => this.buffers.sfx.has(k));
    if (available.length < 2) return available[0] || baseKey;
    const prevIdx = this._lastVariantIdx.has(baseKey) ? this._lastVariantIdx.get(baseKey) : -1;
    let idx = Math.floor(Math.random() * available.length);
    if (idx === prevIdx) {
      idx = (idx + 1 + Math.floor(Math.random() * (available.length - 1))) % available.length;
    }
    this._lastVariantIdx.set(baseKey, idx);
    return available[idx];
  }

  /**
   * Plays a pre-baked SFX buffer through the 16-slot spatial panner pool (returns true if played from bank).
   */
  playSfxBuffer(kind, worldPos = null, opts = {}) {
    if (!this.ctx || !this.buses.sfx) return false;
    const baseKey = this.resolveSfxKey(kind, opts);
    const intensity = Math.max(0.15, Math.min(1.4, opts.intensity ?? 1.0));

    // Automatic FighterZ/anime negative-space 50ms pre-drop + -4.5 dB/350ms sidechain duck on Ultimates & Cataclysms!
    const triggersNegativeSpace =
      !opts._skipVacuum &&
      baseKey !== 'negative_space_vacuum' &&
      (NEGATIVE_SPACE_KEYS.has(baseKey) || (baseKey === 'explosion_large' && intensity >= 1.05));
    if (triggersNegativeSpace) {
      this.triggerSidechainDuck({ duckDb: -4.5, durationMs: 350, preDropMs: 50, preDropScale: 0.16 });
      if (this.buffers.sfx.has('negative_space_vacuum')) {
        this.playSfxBuffer('negative_space_vacuum', worldPos, {
          intensity: Math.min(0.92, intensity * 0.78),
          playbackRate: 1.0,
          _skipVacuum: true,
        });
      }
    } else if (!opts._skipVacuum && SIDECHAIN_DUCK_KEYS.has(baseKey)) {
      this.triggerSidechainDuck({ duckDb: -4.5, durationMs: 350, preDropMs: 0 });
    }

    const key = opts.noVariant ? baseKey : this.resolveVariantKey(baseKey);
    const buf = this.buffers.sfx.get(key) || this.buffers.sfx.get(baseKey);
    if (!buf) return false;

    const now = this.ctx.currentTime;
    const isUi = key.startsWith('ui_');

    // Dynamic pitch expression (e.g., Z-Vanish counter chain +1.5 st per step + 3D HRTF Doppler pitch shift!)
    let rate = opts.playbackRate ?? (0.95 + Math.random() * 0.10);
    if (kind === 'z_vanish' && opts.chain && opts.chain > 1) {
      rate = Math.pow(2, (Math.min(4, opts.chain) - 1) * 1.5 / 12);
    } else if (kind === 'beam_clash_mash' && opts.balance01 !== undefined) {
      rate = 0.88 + clamp01(opts.balance01) * 0.34;
    }
    if (!isUi && worldPos && opts.dopplerVel) {
      const lPos = opts.listenerPos || this._lastListenerPos;
      const lVel = opts.listenerVel || this._lastListenerVel;
      if (lPos) {
        rate *= computeDopplerPitchRatio(worldPos, opts.dopplerVel, lPos, lVel);
        this.telemetry.dopplerEvents++;
      }
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    if (src.playbackRate) {
      if (opts.dopplerSweep) {
        safeParam(src.playbackRate, 'setValueAtTime', rate * 1.16, now);
        safeParam(src.playbackRate, 'exponentialRampToValueAtTime', Math.max(0.55, rate * 0.76), now + 0.24);
      } else {
        src.playbackRate.value = rate;
      }
    }

    // Subtle anti-fatigue peaking EQ jitter (±1.8 dB @ 1.4–3.2 kHz) on non-UI combat SFX
    let eq = null;
    if (!isUi && typeof this.ctx.createBiquadFilter === 'function') {
      eq = this.ctx.createBiquadFilter();
      eq.type = 'peaking';
      if (eq.frequency) eq.frequency.value = 1400 + Math.random() * 1800;
      if (eq.Q) eq.Q.value = 1.2;
      if (eq.gain) eq.gain.value = (Math.random() * 2 - 1) * 1.8;
    }

    const gain = this.ctx.createGain();
    gain.gain.value = intensity;

    let pannerSlot = null;
    const chainTail = gain;
    if (eq) {
      src.connect(eq);
      eq.connect(gain);
    } else {
      src.connect(gain);
    }

    if (isUi || !worldPos) {
      const bus = isUi ? this.buses.ui.input : this.buses.sfx.input;
      chainTail.connect(bus);
    } else {
      const acq = this.acquirePanner(worldPos);
      pannerSlot = acq.slot;
      chainTail.connect(acq.target);
    }

    src.onended = () => {
      try { src.disconnect(); } catch (_) {}
      try { if (eq) eq.disconnect(); } catch (_) {}
      try { gain.disconnect(); } catch (_) {}
      if (pannerSlot) this.releasePanner(pannerSlot);
    };

    src.start(now);
    if (isUi) {
      this.telemetry.uiPlayed++;
    } else {
      this.telemetry.sfxPlayed++;
      this.telemetry.lastSfxKey = key;
      this.telemetry.recentSfx.push(key);
      if (this.telemetry.recentSfx.length > 16) this.telemetry.recentSfx.shift();
    }
    return true;
  }

  /**
   * Monophonic Per-Slot & Stadium PA Announcer Voice Priority Channel Player
   * with v18.0 Global Cross-Channel Pacing & Chatter Reduction Engine.
   */
  playVoice(channel, speakerId, cue, opts = {}) {
    if (!this.ctx || !this.buses.voices) return false;
    const ch = this.voiceChannels[channel];
    if (!ch) return false;

    const now = this.ctx.currentTime;
    const isAnnouncer = channel === 'announcer';
    const spk = isAnnouncer ? 'announcer' : (speakerId || 'goku');
    let resolvedCue = cue;

    // Canonical Base Vegeta ("Galick Gun") vs Super Saiyan Vegeta ("Final Flash")!
    if (spk === 'vegeta' && opts.isAwakened && (cue === 'beam_charge' || cue === 'beam_fire')) {
      resolvedCue = `${cue}_ssj`;
    }
    // Perfect Cell Tier-2 Ascension aliases cleanly to Super Perfect Cell awaken cue if missing
    if (spk === 'cell' && resolvedCue === 'transform_tier2' && !this.buffers.voices.has('cell/transform_tier2')) {
      resolvedCue = 'awaken';
    }

    const baseCueForPriority = resolvedCue.startsWith('kiai_')
      ? 'kiai'
      : resolvedCue.startsWith('hit_')
        ? 'hit'
        : resolvedCue;
    const priority = VOICE_PRIORITY[baseCueForPriority] ?? 50;
    const isEffort = !isAnnouncer && EFFORT_VOICE_CUES.has(baseCueForPriority);
    const forceInterrupt = Boolean(opts.forceInterrupt);
    const isCritical = priority >= 90 || forceInterrupt;
    const isMajor = priority >= 80 || isCritical;
    const profile = VOICE_CHATTER_PROFILES[this.voiceChatterLevel] || VOICE_CHATTER_PROFILES.reduced;

    // 1. Chatter level & global cross-channel pacing gates
    if (!forceInterrupt) {
      if (profile.blockBelowPriority > 0 && !isCritical && priority < profile.blockBelowPriority) {
        this.telemetry.voicesSuppressed++;
        return false;
      }
      if (isEffort && !profile.effortsEnabled) {
        this.telemetry.voicesSuppressed++;
        return false;
      }

      // Per-cue cooldown on effort bursts (enforces reduced-mode floors even when callers pass smaller minInterval)
      if (isEffort) {
        const profileMin = profile.effortMinIntervals[baseCueForPriority] ?? 0;
        const effectiveMin =
          this.voiceChatterLevel === 'classic'
            ? (opts.minInterval ?? profileMin)
            : Math.max(profileMin, opts.minInterval ?? 0);
        const lastCueTime =
          baseCueForPriority === 'kiai'
            ? ch.lastKiaiAt
            : baseCueForPriority === 'hit'
              ? ch.lastHitAt
              : (ch.lastCueAt?.[baseCueForPriority] ?? -999);
        if (now - lastCueTime < effectiveMin) {
          this.telemetry.voicesSuppressed++;
          return false;
        }
      }

      // Global cross-channel fighter pacing so slots 0/1/2 never chatter nonstop over each other
      const isStillPlayingHere = ch.src && now < ch.endsAt;
      const hitInterruptsOwnCharge = isStillPlayingHere && baseCueForPriority === 'hit' && HIT_INTERRUPTABLE_CUES.has(ch.cue);
      if (!isAnnouncer && !isCritical) {
        if (isEffort) {
          if (now - this._lastFighterEffortAt < profile.globalEffortCooldownSec) {
            this.telemetry.voicesSuppressed++;
            return false;
          }
          if (!hitInterruptsOwnCharge && profile.spokenQuietGuardSec > 0 && now - this._lastFighterSpokenAt < profile.spokenQuietGuardSec) {
            this.telemetry.voicesSuppressed++;
            return false;
          }
        } else if (now - this._lastFighterSpokenAt < profile.globalSpokenCooldownSec) {
          this.telemetry.voicesSuppressed++;
          return false;
        }
      }

      // Probability gating + automatic non-major scaling in reduced/minimal modes
      // (with global retry debounce so rapid multi-hit combos across slots don't re-roll 4x/sec)
      if (profile.probRejectCooldownSec > 0 && !isMajor && !isAnnouncer) {
        if (now - this._lastFighterEffortRejectAt < profile.probRejectCooldownSec) {
          this.telemetry.voicesSuppressed++;
          return false;
        }
      }
      const baseProb = opts.probability !== undefined ? clamp01(opts.probability) : 1.0;
      const effectiveProb = !isMajor && !isAnnouncer ? baseProb * profile.nonMajorProbScale : baseProb;
      if (effectiveProb <= 0 || (effectiveProb < 1.0 && this._voiceRng() >= effectiveProb)) {
        if (!isMajor && !isAnnouncer && profile.probRejectCooldownSec > 0) {
          this._lastFighterEffortRejectAt = now;
        }
        this.telemetry.voicesSuppressed++;
        return false;
      }
    }

    // 2. Check active voice priority & fighting-game interruption rules
    //    Equal-priority cues (priority <= ch.priority) are rejected unless forceInterrupt is set
    //    so active voice lines are never chopped mid-word!
    const isStillPlaying = ch.src && now < ch.endsAt;
    if (isStillPlaying) {
      const hitCanInterrupt = baseCueForPriority === 'hit' && HIT_INTERRUPTABLE_CUES.has(ch.cue);
      const beamFireReplacesCharge =
        (baseCueForPriority === 'beam_fire' || baseCueForPriority === 'beam_fire_ssj') &&
        (ch.cue === 'beam_charge' || ch.cue === 'beam_charge_ssj');
      if (!forceInterrupt && !hitCanInterrupt && !beamFireReplacesCharge && priority <= ch.priority) {
        this.telemetry.voicesSuppressed++;
        return false;
      }
    }

    // 3. Resolve pooled effort variants (anti-repeat shuffle for kiai_1..4 & hit_1..3)
    let nextKiaiIdx = ch.lastKiaiIdx;
    let nextHitIdx = ch.lastHitIdx;
    if (resolvedCue === 'kiai') {
      const pool = ['kiai_1', 'kiai_2', 'kiai_3', 'kiai_4'].filter((c) => this.buffers.voices.has(`${spk}/${c}`));
      const effectivePool = pool.length > 0 ? pool : ['kiai_1', 'kiai_2', 'kiai_3'];
      let idx = Math.floor(this._voiceRng() * effectivePool.length);
      if (idx === ch.lastKiaiIdx && effectivePool.length > 1) idx = (idx + 1) % effectivePool.length;
      nextKiaiIdx = idx;
      resolvedCue = effectivePool[idx];
    } else if (resolvedCue === 'hit') {
      const pool = ['hit_1', 'hit_2', 'hit_3'].filter((c) => this.buffers.voices.has(`${spk}/${c}`));
      const effectivePool = pool.length > 0 ? pool : ['hit_1', 'hit_2'];
      let idx = Math.floor(this._voiceRng() * effectivePool.length);
      if (idx === ch.lastHitIdx && effectivePool.length > 1) idx = (idx + 1) % effectivePool.length;
      nextHitIdx = idx;
      resolvedCue = effectivePool[idx];
    }

    const mapKey = `${spk}/${resolvedCue}`;
    const buf = this.buffers.voices.get(mapKey);
    if (!buf) {
      if (!this._loadedSpeakers.has(spk) && this.manifest?.voices?.[spk]) {
        this.ensureSpeakerLoaded(spk);
      }
      return false;
    }

    // Fade/stop previous voice cleanly on same monophonic channel only once new buffer is verified
    if (isStillPlaying) {
      try {
        if (ch.gain) safeParam(ch.gain.gain, 'setTargetAtTime', 0.0001, now, 0.015);
        ch.src.stop(now + 0.025);
      } catch (_) {}
      ch.src = null;
    }

    ch.lastKiaiIdx = nextKiaiIdx;
    ch.lastHitIdx = nextHitIdx;

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    if (src.playbackRate) {
      src.playbackRate.value = opts.playbackRate ?? (0.98 + Math.random() * 0.04);
    }

    const g = this.ctx.createGain();
    g.gain.value = opts.gain ?? (isAnnouncer ? 1.05 : 0.96);

    // Route announcer through dedicated Boxing-Arena PA bus; fighter slots stay crisp/dry-spatial on voices bus!
    if (isAnnouncer) {
      const announcerTarget = (this.buses.announcer || this.buses.voices).input;
      src.connect(g);
      g.connect(announcerTarget);
    } else if (typeof this.ctx.createStereoPanner === 'function') {
      const pan = this.ctx.createStereoPanner();
      pan.pan.value = channel === 'slot0' ? -0.14 : channel === 'slot1' ? 0.14 : 0.0;
      src.connect(g);
      g.connect(pan);
      pan.connect(this.buses.voices.input);
    } else {
      src.connect(g);
      g.connect(this.buses.voices.input);
    }

    const dur = buf.duration || 0.7;
    ch.src = src;
    ch.gain = g;
    ch.priority = priority;
    ch.cue = baseCueForPriority;
    ch.endsAt = now + dur;
    if (!ch.lastCueAt) ch.lastCueAt = {};
    ch.lastCueAt[baseCueForPriority] = now;
    if (baseCueForPriority === 'kiai') ch.lastKiaiAt = now;
    if (baseCueForPriority === 'hit') ch.lastHitAt = now;
    if (isAnnouncer) {
      this._lastAnnouncerAt = now;
    } else if (isEffort) {
      this._lastFighterEffortAt = now;
    } else {
      this._lastFighterSpokenAt = now;
    }

    src.onended = () => {
      if (ch.src === src) {
        ch.src = null;
        ch.priority = 0;
        ch.cue = '';
      }
      try { src.disconnect(); } catch (_) {}
      try { g.disconnect(); } catch (_) {}
    };

    src.start(now);

    // Duck BGM cleanly (-4.5 dB) on high-priority iconic callouts ("KAMEHAMEHA!", "FINAL FLASH!", "FIGHT!")
    if (priority >= 84) {
      this.duckBackground({ musicScale: 0.58, ambienceScale: 0.72, holdSec: Math.min(0.6, dur * 0.65), recoverSec: 0.35 });
    }

    if (typeof this.onVoiceCaption === 'function') {
      const caption = opts.caption || VOICE_CAPTIONS[spk]?.[resolvedCue] || VOICE_CAPTIONS[spk]?.[baseCueForPriority];
      if (caption) {
        this.onVoiceCaption(spk, caption, Math.round(Math.max(1.5, dur + 0.55) * 1000), {
          cue: baseCueForPriority,
          resolvedCue,
          priority,
          isMajor,
          isAnnouncer,
          isEffort,
        });
      }
    }

    this.telemetry.voicesPlayed++;
    this.telemetry.lastVoiceKey = mapKey;
    this.telemetry.recentVoices.push(mapKey);
    if (this.telemetry.recentVoices.length > 16) this.telemetry.recentVoices.shift();
    return true;
  }

  // -------------------------------------------------------------------------
  // Sample-Accurate Synchronized 4-Tier Adaptive Music Engine (All 6 Arenas)
  // -------------------------------------------------------------------------
  setCombatIntensityTier(tier, { beatSync = true, holdSec = 0 } = {}) {
    const clamped = Math.max(0, Math.min(3, Math.round(Number(tier) || 0)));
    this.musicState.tier = clamped;
    this.musicState.intensity = [0.25, 0.56, 0.86, 1.0][clamped];
    if (holdSec > 0 && this.ctx) {
      this.musicState.tierLockedUntil = this.ctx.currentTime + holdSec;
    }
    this._updateBattleStemMix({ beatSync });
    return clamped;
  }

  setMusicState(mode, { zoneId, intensity, tier, freeRoam } = {}) {
    if (zoneId) {
      this.musicState.zoneId = zoneId;
      if (ZONE_AMBIENCE_SLOTS[zoneId]) {
        this.activeAmbienceZone = zoneId;
        if (this.manifest && !this._loadedZones.has(zoneId)) {
          this.ensureZoneLoaded(zoneId);
        }
      }
    }
    if (tier !== undefined) {
      const clamped = Math.max(0, Math.min(3, Math.round(Number(tier) || 0)));
      this.musicState.tier = clamped;
      this.musicState.intensity = [0.25, 0.56, 0.86, 1.0][clamped];
    } else if (intensity !== undefined) {
      this.musicState.intensity = clamp01(intensity);
      this.musicState.tier = this._intensityToTier(this.musicState.intensity);
    }
    if (freeRoam !== undefined) this.musicState.freeRoam = Boolean(freeRoam);

    const prevMode = this.musicState.mode;
    const prevKey = this.musicState.activeKey;
    this.musicState.mode = mode;
    this.telemetry.lastMusicMode = mode;

    const battleTrackKey = (z) => (BATTLE_ZONE_BPMS[z] ? z : 'wasteland');

    const targetKey =
      mode === 'lobby'
        ? 'lobby'
        : mode === 'battle'
          ? battleTrackKey(this.musicState.zoneId)
          : mode === 'victory'
            ? 'stinger_victory'
            : mode === 'defeat'
              ? 'stinger_defeat'
              : '';

    this.musicState.bpm =
      targetKey === 'lobby' ? 122 :
      BATTLE_ZONE_BPMS[targetKey] ? BATTLE_ZONE_BPMS[targetKey] :
      targetKey === 'stinger_victory' ? 136 :
      targetKey === 'stinger_defeat' ? 92 : 0;

    if (targetKey === prevKey && mode === prevMode && this.musicState.nodes.length > 0) {
      this._updateBattleStemMix({ beatSync: true });
      return;
    }

    this.musicState.activeKey = targetKey;
    this._stopActiveMusic(0.32);
    if (targetKey) {
      this._startMusicKey(targetKey);
    }
  }

  _intensityToTier(intensity01) {
    if (intensity01 >= 0.92) return 3;
    if (intensity01 >= 0.74) return 2;
    if (intensity01 >= 0.45) return 1;
    return 0;
  }

  _onMusicBufferReady(key) {
    if (!key || key !== this.musicState.activeKey) return;
    if (this.musicState.nodes.length === 0) {
      this._startMusicKey(key);
    }
  }

  _stopActiveMusic(fadeSec = 0.30) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const oldGroup = this.musicState.groupGain;
    const oldNodes = this.musicState.nodes;
    this.musicState.nodes = [];
    this.musicState.groupGain = null;
    this.musicState.stemGains = { neutral: null, exchange: null, sparking: null, climax: null };
    this.musicState.rhythmGain = null;
    this.musicState.leadGain = null;
    this.musicState.rhythmFilter = null;
    this.musicState.startedAt = 0;

    if (oldGroup) {
      safeParam(oldGroup.gain, 'setTargetAtTime', 0.0001, now, Math.max(0.03, fadeSec * 0.35));
    }
    for (const s of oldNodes) {
      try { s.stop(now + fadeSec + 0.05); } catch (_) {}
    }
  }

  _startMusicKey(key) {
    if (!this.ctx || !this.buses.music) return;
    const stems = this.buffers.music.get(key);
    if (!stems) return;

    const isBattleStemLoop = Boolean(BATTLE_ZONE_BPMS[key]);
    const isLoop = key === 'lobby' || isBattleStemLoop;
    const now = this.ctx.currentTime;
    const startAt = now + 0.025;

    if (isBattleStemLoop) {
      const has4Tier = BATTLE_TIERS.every((t) => Boolean(stems[t]));
      const hasLegacy2 = Boolean(stems.rhythm && stems.lead);
      if (!has4Tier && !hasLegacy2) return; // Wait until all paired stems decode so they stay phase-locked!

      const groupGain = this.ctx.createGain();
      groupGain.gain.setValueAtTime(0.001, now);
      safeParam(groupGain.gain, 'linearRampToValueAtTime', 1.0, startAt + 0.38);
      groupGain.connect(this.buses.music.input);

      const rhythmFilter = this.ctx.createBiquadFilter();
      rhythmFilter.type = 'lowpass';
      rhythmFilter.frequency.value = 18000;

      if (has4Tier) {
        const stemGains = {};
        const srcs = [];
        for (const tierName of BATTLE_TIERS) {
          const g = this.ctx.createGain();
          g.gain.value = tierName === 'neutral' ? 0.94 : 0.0001;
          const src = this.ctx.createBufferSource();
          src.buffer = stems[tierName];
          src.loop = true;
          if (tierName === 'neutral') {
            src.connect(rhythmFilter);
            rhythmFilter.connect(g);
          } else {
            src.connect(g);
          }
          g.connect(groupGain);
          stemGains[tierName] = g;
          srcs.push(src);
        }
        // Start ALL 4 stems at identical AudioContext timestamp for 0-sample beat-locked phase drift!
        for (const src of srcs) src.start(startAt);

        this.musicState.groupGain = groupGain;
        this.musicState.rhythmFilter = rhythmFilter;
        this.musicState.stemGains = stemGains;
        this.musicState.rhythmGain = stemGains.neutral;
        this.musicState.leadGain = stemGains.climax;
        this.musicState.nodes = srcs;
        this.musicState.startedAt = startAt;
        this._updateBattleStemMix({ beatSync: false });
        return;
      }

      // Legacy 2-stem fallback ({ rhythm, lead })
      const rhythmGain = this.ctx.createGain();
      rhythmGain.gain.value = 0.92;
      const leadGain = this.ctx.createGain();
      leadGain.gain.value = 0.65;

      const rSrc = this.ctx.createBufferSource();
      rSrc.buffer = stems.rhythm;
      rSrc.loop = true;
      const lSrc = this.ctx.createBufferSource();
      lSrc.buffer = stems.lead;
      lSrc.loop = true;

      rSrc.connect(rhythmFilter);
      rhythmFilter.connect(rhythmGain);
      rhythmGain.connect(groupGain);

      lSrc.connect(leadGain);
      leadGain.connect(groupGain);

      rSrc.start(startAt);
      lSrc.start(startAt);

      this.musicState.groupGain = groupGain;
      this.musicState.rhythmFilter = rhythmFilter;
      this.musicState.rhythmGain = rhythmGain;
      this.musicState.leadGain = leadGain;
      this.musicState.nodes = [rSrc, lSrc];
      this.musicState.startedAt = startAt;
      this._updateBattleStemMix({ beatSync: false });
      return;
    }

    if (!stems.main) return;
    const groupGain = this.ctx.createGain();
    groupGain.gain.setValueAtTime(isLoop ? 0.001 : 0.95, now);
    if (isLoop) safeParam(groupGain.gain, 'linearRampToValueAtTime', 0.95, startAt + 0.45);
    groupGain.connect(this.buses.music.input);

    const src = this.ctx.createBufferSource();
    src.buffer = stems.main;
    src.loop = isLoop;
    src.connect(groupGain);
    src.start(startAt);

    this.musicState.groupGain = groupGain;
    this.musicState.nodes = [src];
    this.musicState.startedAt = startAt;
    if (!isLoop) this.telemetry.stingersPlayed++;
  }

  playMusicStinger(key) {
    if (!this.ctx || !this.buses.music) return false;
    const stems = this.buffers.music.get(key);
    if (!stems?.main) return false;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = stems.main;
    const g = this.ctx.createGain();
    g.gain.value = 0.95;
    src.connect(g);
    g.connect(this.buses.music.input);
    src.onended = () => {
      try { src.disconnect(); } catch (_) {}
      try { g.disconnect(); } catch (_) {}
    };
    src.start(now);
    this.telemetry.stingersPlayed++;
    return true;
  }

  _updateBattleStemMix({ beatSync = false } = {}) {
    if (!this.ctx || !this.musicState.rhythmFilter) return;
    const now = this.ctx.currentTime;
    const freeRoam = this.musicState.freeRoam;
    const sg = this.musicState.stemGains;
    const beatSec = this.musicState.bpm > 0 ? 60.0 / this.musicState.bpm : 0.37;
    const tau = beatSync ? Math.min(0.28, beatSec * 0.45) : 0.18;

    if (sg?.neutral && sg?.exchange && sg?.sparking && sg?.climax) {
      const tier = freeRoam ? -1 : this.musicState.tier;
      let targets;
      let cutoffTarget;
      if (tier < 0) {
        targets = { neutral: 0.72, exchange: 0.10, sparking: 0.0001, climax: 0.0001 };
        cutoffTarget = 2400;
      } else if (tier === 0) {
        targets = { neutral: 0.96, exchange: 0.10, sparking: 0.0001, climax: 0.0001 };
        cutoffTarget = 11500;
      } else if (tier === 1) {
        targets = { neutral: 0.92, exchange: 0.88, sparking: 0.18, climax: 0.0001 };
        cutoffTarget = 16500;
      } else if (tier === 2) {
        targets = { neutral: 0.90, exchange: 0.92, sparking: 0.96, climax: 0.24 };
        cutoffTarget = 19500;
      } else {
        targets = { neutral: 0.88, exchange: 0.92, sparking: 1.0, climax: 1.0 };
        cutoffTarget = 20000;
      }

      for (const tierName of BATTLE_TIERS) {
        safeParam(sg[tierName].gain, 'setTargetAtTime', targets[tierName], now, tau);
      }
      safeParam(this.musicState.rhythmFilter.frequency, 'setTargetAtTime', cutoffTarget, now, Math.max(0.18, tau));
      return;
    }

    // Legacy 2-stem mix path
    if (!this.musicState.leadGain) return;
    const intensity = this.musicState.intensity;
    let leadTarget = 0.72;
    let cutoffTarget = 17500;
    if (freeRoam) {
      leadTarget = 0.10;
      cutoffTarget = 2400;
    } else if (intensity >= 0.80) {
      leadTarget = 1.0;
      cutoffTarget = 20000;
    } else if (intensity < 0.45) {
      leadTarget = 0.34;
      cutoffTarget = 11000;
    }

    safeParam(this.musicState.leadGain.gain, 'setTargetAtTime', leadTarget, now, 0.25);
    safeParam(this.musicState.rhythmFilter.frequency, 'setTargetAtTime', cutoffTarget, now, 0.28);
  }

  // -------------------------------------------------------------------------
  // Continuous Loops & Read-Only Simulation Frame Observer
  // -------------------------------------------------------------------------
  _ensureLoop(slotName, sfxKey, busName, initialFilterHz = null) {
    if (this._loops[slotName]) return this._loops[slotName];
    if (!this.ctx || !this.buses[busName]) return null;
    const buf = this.buffers.sfx.get(sfxKey);
    if (!buf) return null;

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);

    let filt = null;
    if (initialFilterHz !== null) {
      filt = this.ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = initialFilterHz;
      src.connect(filt);
      filt.connect(gain);
    } else {
      src.connect(gain);
    }

    gain.connect(this.buses[busName].input);
    src.start(now);
    const rig = { src, gain, filt };
    this._loops[slotName] = rig;
    return rig;
  }

  _ensureFighterLoop(slot, loopName, sfxKey, initialFilterHz = null) {
    while (this._fighterLoops.length <= slot) {
      this._fighterLoops.push({ auraBase: null, auraSsj: null, dragonDash: null, terrainSkid: null });
    }
    const slotBag = this._fighterLoops[slot];
    if (!slotBag) return null;
    if (slotBag[loopName]) return slotBag[loopName];
    if (!this.ctx || !this.buses.sfx) return null;
    const buf = this.buffers.sfx.get(sfxKey);
    if (!buf) return null;

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);

    let filt = null;
    if (initialFilterHz !== null && typeof this.ctx.createBiquadFilter === 'function') {
      filt = this.ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = initialFilterHz;
      src.connect(filt);
      filt.connect(gain);
    } else {
      src.connect(gain);
    }

    // Dedicated per-fighter 3D HRTF PannerNode (strictly separate from 16-slot transient _pannerPool!)
    let panner = null;
    if (typeof this.ctx.createPanner === 'function') {
      panner = this.ctx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = 4.2;
      panner.maxDistance = 135;
      panner.rolloffFactor = 1.15;
      gain.connect(panner);
      panner.connect(this.buses.sfx.input);
      this.telemetry.fixedLoopPannersAllocated++;
    } else {
      gain.connect(this.buses.sfx.input);
    }

    src.start(now);
    const rig = { src, gain, filt, panner };
    slotBag[loopName] = rig;
    return rig;
  }

  _updatePannerPos(panner, pos, now) {
    if (!panner || !pos) return;
    if (panner.positionX) {
      safeParam(panner.positionX, 'setValueAtTime', pos.x || 0, now);
      safeParam(panner.positionY, 'setValueAtTime', pos.y || 0, now);
      safeParam(panner.positionZ, 'setValueAtTime', pos.z || 0, now);
    }
  }

  /**
   * Switches and smoothly crossfades environmental ambience across all 4 arenas
   * (`wasteland`, `namek`, `tournament`, `time_chamber`).
   */
  setZoneAmbience(zoneId, { level = 0.38, fadeSec = 0.35 } = {}) {
    const normalized = ZONE_AMBIENCE_SLOTS[zoneId] ? zoneId : 'wasteland';
    this.activeAmbienceZone = normalized;
    if (!this.ctx || !this.buses.ambience) return normalized;

    const now = this.ctx.currentTime;
    const targetLevel = Math.max(0.0001, clamp01(level));
    const activeCfg = ZONE_AMBIENCE_SLOTS[normalized];

    if (activeCfg && !this.buffers.sfx.has(activeCfg.key) && this.manifest?.sfx?.[activeCfg.key]) {
      this.ensureZoneLoaded(normalized);
    }

    for (const [zId, cfg] of Object.entries(ZONE_AMBIENCE_SLOTS)) {
      const isTarget = zId === normalized;
      const rig = isTarget ? this._ensureLoop(cfg.slot, cfg.key, 'ambience') : this._loops[cfg.slot];
      if (rig) {
        safeParam(rig.gain.gain, 'setTargetAtTime', isTarget ? targetLevel : 0.0001, now, Math.max(0.02, fadeSec));
      }
    }
    return normalized;
  }

  observeSimFrame(sim, dt = 0.016, { isAttract = false, localSlot = 0, freeRoam = false } = {}) {
    if (!this.ctx || !sim) return;
    if (this.ctx.state && this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const silentCombat = isAttract || sim.matchOver;

    // 1. 6-Zone Environmental Ambience (Wasteland, Namek, Tournament, Time Chamber, Cell Games, West City)
    const ambLevel = sim.matchOver ? 0.05 : isAttract || freeRoam ? 0.78 : 0.34;
    this.setZoneAmbience(sim.zoneId || this.activeAmbienceZone, { level: ambLevel, fadeSec: 0.35 });

    // 2. Per-Fighter 3D HRTF Spatialized Loop Rigs (supports 2 actors in PvP & 3 actors in 2P Co-Op Raid!)
    const activeCount = Math.min(3, Math.max(2, Array.isArray(sim.fighters) ? sim.fighters.length : 2));
    const f0 = sim.fighters[0];
    const f1 = sim.fighters[1];
    const localF = sim.fighters[localSlot] || f0;
    this._lastListenerPos = localF?.pos || null;
    this._lastListenerVel = localF?.vel || null;
    let sparkChance = 0.0;
    let sparkPos = localF?.pos || null;

    for (let slot = 0; slot < activeCount; slot++) {
      const f = sim.fighters[slot];
      const auraBase = this._ensureFighterLoop(slot, 'auraBase', 'aura_base_loop', 1400);
      const auraSsj = this._ensureFighterLoop(slot, 'auraSsj', 'aura_ssj_loop', 2400);
      const dDash = this._ensureFighterLoop(slot, 'dragonDash', 'dragon_dash_loop', 2400);
      const tSkid = this._ensureFighterLoop(slot, 'terrainSkid', 'terrain_skid_loop', 1800);

      if (f?.pos) {
        this._updatePannerPos(auraBase?.panner, f.pos, now);
        this._updatePannerPos(auraSsj?.panner, f.pos, now);
        this._updatePannerPos(dDash?.panner, f.pos, now);
        this._updatePannerPos(tSkid?.panner, f.pos, now);
      }

      let baseAuraTarget = 0.0001;
      let ssjAuraTarget = 0.0001;
      let auraCutoff = 1200;
      let dashTarget = 0.0001;
      let dashRate = 1.0;
      let skidTarget = 0.0001;

      if (!silentCombat && f) {
        const isCharging = f.state === 'ki_charge' || f.state === 'transform';
        const isAwakened = Boolean(f.isAwakened || f.sparkingMode || (f.transformTier || 0) >= 1);
        const kiRatio = (f.ki || 0) / Math.max(1, f.maxKi || 5);
        if (isCharging) {
          if (isAwakened) {
            ssjAuraTarget = 0.44;
            baseAuraTarget = 0.14;
            if (0.34 > sparkChance) {
              sparkChance = 0.34;
              sparkPos = f.pos;
            }
          } else {
            baseAuraTarget = 0.42;
            if (0.18 > sparkChance) {
              sparkChance = 0.18;
              sparkPos = f.pos;
            }
          }
          auraCutoff = 1400 + kiRatio * 3400;
        } else if (isAwakened) {
          ssjAuraTarget = (f.transformTier || 0) >= 2 || f.sparkingMode ? 0.20 : 0.14;
          auraCutoff = (f.transformTier || 0) >= 2 ? 2350 : 1850;
          const sc = (f.transformTier || 0) >= 2 ? 0.16 : 0.08;
          if (sc > sparkChance) {
            sparkChance = sc;
            sparkPos = f.pos;
          }
        }

        if (f.state === 'dragon_dash' || f.state === 'dragon_pursuit' || f.state === 'z_burst_dash') {
          dashTarget = f.state === 'dragon_pursuit' || f.state === 'z_burst_dash' ? 0.36 : 0.30;
          dashRate = f.state === 'dragon_pursuit' ? 1.14 : f.state === 'z_burst_dash' ? 1.18 : 1.0;
          // 3D HRTF Doppler pitch shift on rival/ally high-speed Dragon Dash flybys!
          if (slot !== localSlot && f.pos && f.vel && localF?.pos) {
            dashRate *= computeDopplerPitchRatio(f.pos, f.vel, localF.pos, localF.vel);
          }
        }
        if (f.state === 'ground_skid' || (f.skidTicks || 0) > 0) {
          skidTarget = 0.34;
        }
      }

      if (auraBase) {
        safeParam(auraBase.gain.gain, 'setTargetAtTime', baseAuraTarget, now, 0.07);
        if (auraBase.filt) safeParam(auraBase.filt.frequency, 'setTargetAtTime', auraCutoff, now, 0.08);
      }
      if (auraSsj) {
        safeParam(auraSsj.gain.gain, 'setTargetAtTime', ssjAuraTarget, now, 0.07);
        if (auraSsj.filt) safeParam(auraSsj.filt.frequency, 'setTargetAtTime', auraCutoff * 1.35, now, 0.08);
      }
      if (dDash) {
        safeParam(dDash.gain.gain, 'setTargetAtTime', dashTarget, now, 0.06);
        if (dDash.src.playbackRate) safeParam(dDash.src.playbackRate, 'setTargetAtTime', dashRate, now, 0.05);
      }
      if (tSkid) {
        safeParam(tSkid.gain.gain, 'setTargetAtTime', skidTarget, now, 0.05);
      }
    }

    // 3. 6-DOF Local Flight Wind (velocity + altitude reactive!)
    const fWind = this._ensureLoop('flightWind', 'flight_wind_loop', 'ambience', 900);
    if (!silentCombat && localF) {
      const spd = Math.hypot(localF.vel.x, localF.vel.y, localF.vel.z);
      const speed01 = clamp01((spd - 6.0) / 36.0);
      const alt01 = clamp01(localF.pos.y / 110.0);
      if (fWind) {
        safeParam(fWind.gain.gain, 'setTargetAtTime', Math.max(0.0001, speed01 * 0.42 + alt01 * 0.14), now, 0.08);
        if (fWind.filt) safeParam(fWind.filt.frequency, 'setTargetAtTime', 550 + speed01 * 2800 + alt01 * 700, now, 0.08);
      }
    } else if (fWind) {
      safeParam(fWind.gain.gain, 'setTargetAtTime', 0.0001, now, 0.12);
    }

    // 4. Charged Heavy Smash Windup Coil & Frame-26 Guard-Crush Glint (Read-Only State Edge Detection!)
    if (!silentCombat) {
      for (let i = 0; i < 2; i++) {
        const f = sim.fighters[i];
        if (!f) continue;
        const prev = this._obs.prevHeavyCharge[i];
        const curr = f.heavyChargeTicks || 0;
        if (prev === 0 && curr > 0) {
          this.playSfxBuffer('heavy_charge_coil', f.pos, { intensity: 0.72 });
        } else if (prev < 26 && curr >= 26) {
          this.playSfxBuffer('heavy_charge_glint', f.pos, { intensity: 0.92 });
        }
        this._obs.prevHeavyCharge[i] = curr;
      }

      // 5. Piccolo Hellzone Grenade Hover -> Converge Snap!
      if (Array.isArray(sim.kiProjectiles) && sim.tick !== this._obs.prevHellzoneConvergeTick) {
        const converging = sim.kiProjectiles.find(
          (p) => p.kind === 'hellzone_orb' && p.hoverTicks && p.ageTicks === p.hoverTicks
        );
        if (converging) {
          this._obs.prevHellzoneConvergeTick = sim.tick;
          this.playSfxBuffer('special_hellzone_converge', converging.pos, { intensity: 0.95 });
        }
      }

      // 5b. 3D Doppler Projectile & Super Beam Whiz-By Detection (<= 4.5m from local fighter, once per projectile!)
      if (localF?.pos) {
        const lp = localF.pos;
        const lChestY = (lp.y || 0) + 1.15;
        if (this._obs.whizbyIds.size > 160) this._obs.whizbyIds.clear();

        if (Array.isArray(sim.kiProjectiles)) {
          for (const p of sim.kiProjectiles) {
            if (!p || !p.pos || p.ownerSlot === localSlot) continue;
            const pid = p.id !== undefined && p.id !== null ? String(p.id) : null;
            if (pid ? this._obs.whizbyIds.has(pid) : this._obs.whizbyObjs.has(p)) continue;
            const dx = (p.pos.x || 0) - (lp.x || 0);
            const dz = (p.pos.z || 0) - (lp.z || 0);
            const dyFeet = (p.pos.y || 0) - (lp.y || 0);
            const dyChest = (p.pos.y || 0) - lChestY;
            const dist = Math.min(Math.hypot(dx, dyFeet, dz), Math.hypot(dx, dyChest, dz));
            if (dist <= 4.5) {
              if (pid) this._obs.whizbyIds.add(pid);
              else this._obs.whizbyObjs.add(p);
              const spd = p.vel ? Math.hypot(p.vel.x || 0, p.vel.y || 0, p.vel.z || 0) : 38.0;
              const rate = 0.92 + clamp01(spd / 72.0) * 0.28;
              if (this.playSfxBuffer('projectile_whizby_ki', p.pos, {
                intensity: 0.80,
                playbackRate: rate,
                dopplerSweep: true,
                dopplerVel: p.vel,
                listenerPos: lp,
                listenerVel: localF?.vel || null,
              })) {
                this.telemetry.whizbyPlayed++;
              }
            }
          }
        }

        const beams = sim.beamClash?.beams;
        if (Array.isArray(beams)) {
          for (const b of beams) {
            if (!b || !b.origin || !b.dir || b.ownerSlot === localSlot) continue;
            const bid = b.id !== undefined && b.id !== null ? `beam_${b.id}` : null;
            if (bid ? this._obs.whizbyIds.has(bid) : this._obs.whizbyObjs.has(b)) continue;
            const len = Math.max(0.5, b.length || 1.0);
            const ox = b.origin.x || 0;
            const oy = b.origin.y || 0;
            const oz = b.origin.z || 0;
            const dLen = Math.hypot(b.dir.x || 0, b.dir.y || 0, b.dir.z || 0) || 1.0;
            const ux = (b.dir.x || 0) / dLen;
            const uy = (b.dir.y || 0) / dLen;
            const uz = (b.dir.z || 0) / dLen;
            const proj = Math.max(0, Math.min(len, ((lp.x || 0) - ox) * ux + (lChestY - oy) * uy + ((lp.z || 0) - oz) * uz));
            const cx = ox + ux * proj;
            const cy = oy + uy * proj;
            const cz = oz + uz * proj;
            const dist = Math.min(
              Math.hypot(cx - (lp.x || 0), cy - (lp.y || 0), cz - (lp.z || 0)),
              Math.hypot(cx - (lp.x || 0), cy - lChestY, cz - (lp.z || 0))
            );
            if (dist <= 4.5) {
              if (bid) this._obs.whizbyIds.add(bid);
              else this._obs.whizbyObjs.add(b);
              if (this.playSfxBuffer('projectile_whizby_beam', { x: cx, y: cy, z: cz }, { intensity: 0.88, playbackRate: 1.04, dopplerSweep: true })) {
                this.telemetry.whizbyPlayed++;
              }
            }
          }
        }
      }
    }

    // 6. Interactive Mid-Air Beam Clash Struggle Loop & Per-Mash Pulse!
    const clash = sim.beamClash?.clash;
    const clashOn = !silentCombat && Boolean(clash?.active);
    const clashLoop = this._ensureLoop('beamClash', 'beam_clash_loop', 'sfx', 1800);
    if (clashLoop) {
      safeParam(clashLoop.gain.gain, 'setTargetAtTime', clashOn ? 0.48 : 0.0001, now, 0.05);
      if (clashOn) {
        const bal = clash.balance01 ?? 0.5;
        const tension = Math.abs(bal - 0.5) * 2.0;
        if (clashLoop.src.playbackRate) {
          safeParam(clashLoop.src.playbackRate, 'setTargetAtTime', 0.92 + tension * 0.24, now, 0.05);
        }
        if (clashLoop.filt) {
          safeParam(clashLoop.filt.frequency, 'setTargetAtTime', 1400 + tension * 2600, now, 0.05);
        }
        sparkChance = Math.max(sparkChance, 0.42);
      }
    }

    if (clashOn) {
      const mA = clash.mashPowerA || 0;
      const mB = clash.mashPowerB || 0;
      if (mA > this._obs.prevMashA || mB > this._obs.prevMashB) {
        this.playSfxBuffer('beam_clash_mash', clash.point3D, {
          intensity: 0.78,
          balance01: localSlot === 0 ? clash.balance01 : 1.0 - (clash.balance01 ?? 0.5),
        });
      }
      this._obs.prevMashA = mA;
      this._obs.prevMashB = mB;
    } else {
      this._obs.prevMashA = 0;
      this._obs.prevMashB = 0;
    }

    // 6b. Dragon Rush Melee Clash Continuous Flurry Loop & Mash Pulses!
    const mClash = sim.meleeClash?.clash;
    const meleeClashOn = !silentCombat && Boolean(mClash?.active);
    const meleeClashLoop = this._ensureLoop('meleeClash', 'melee_clash_loop', 'sfx', 2200);
    if (meleeClashLoop) {
      safeParam(meleeClashLoop.gain.gain, 'setTargetAtTime', meleeClashOn ? 0.46 : 0.0001, now, 0.05);
      if (meleeClashOn) {
        const bal = mClash.balance01 ?? 0.5;
        const tension = Math.abs(bal - 0.5) * 2.0;
        if (meleeClashLoop.src.playbackRate) {
          safeParam(meleeClashLoop.src.playbackRate, 'setTargetAtTime', 0.96 + tension * 0.22, now, 0.05);
        }
        if (meleeClashLoop.filt) {
          safeParam(meleeClashLoop.filt.frequency, 'setTargetAtTime', 1800 + tension * 2400, now, 0.05);
        }
        sparkChance = Math.max(sparkChance, 0.36);
      }
    }
    if (meleeClashOn) {
      const mmA = mClash.mashPowerA || 0;
      const mmB = mClash.mashPowerB || 0;
      if (mmA > this._obs.prevMeleeMashA || mmB > this._obs.prevMeleeMashB) {
        this.playSfxBuffer('melee_clash_hit', mClash.point3D, { intensity: 0.80 });
      }
      this._obs.prevMeleeMashA = mmA;
      this._obs.prevMeleeMashB = mmB;
    } else {
      this._obs.prevMeleeMashA = 0;
      this._obs.prevMeleeMashB = 0;
    }

    // 7. Periodic Zappu! High-Voltage Bio-Lightning Snaps
    this._obs.sparkCooldown = Math.max(0, this._obs.sparkCooldown - dt);
    if (sparkChance > 0 && this._obs.sparkCooldown <= 0 && Math.random() < sparkChance) {
      this._obs.sparkCooldown = 0.16 + Math.random() * 0.24;
      const zKey = Math.random() < 0.5 ? 'electric_zappu_1' : 'electric_zappu_2';
      this.playSfxBuffer(zKey, sparkPos || localF?.pos || null, { intensity: 0.42 });
    }

    // 8. 4-Tier Beat-Synced Adaptive Battle Music Intensity Update
    if (this.musicState.mode === 'battle') {
      this.musicState.freeRoam = Boolean(freeRoam);
      if (now >= (this.musicState.tierLockedUntil || 0)) {
        const fighters = Array.isArray(sim.fighters) ? sim.fighters.filter(Boolean) : [];
        const anyLowHp = fighters.some((f) => (f.hp || 0) > 0 && (f.hp || 0) / Math.max(1, f.maxHp || 1000) <= 0.26);
        const bossClimax = Boolean(sim.raidBoss?.active && (sim.raidBoss.phase || 1) >= 3);
        const anySparking = fighters.some((f) => Boolean(f.sparkingMode || f.isAwakened || (f.transformTier || 0) >= 1));
        const anyExchange = fighters.some(
          (f) => (f.comboCount || 0) >= 2 || f.state === 'attack_rush' || f.state === 'dragon_dash' || f.state === 'dragon_pursuit'
        );
        const closeFight =
          f0?.pos && f1?.pos
            ? Math.hypot((f0.pos.x || 0) - (f1.pos.x || 0), (f0.pos.y || 0) - (f1.pos.y || 0), (f0.pos.z || 0) - (f1.pos.z || 0)) < 16.0
            : false;

        let targetTier = 0;
        if (freeRoam) {
          targetTier = 0;
        } else if (clashOn || meleeClashOn || anyLowHp || bossClimax) {
          targetTier = 3;
        } else if (anySparking) {
          targetTier = 2;
        } else if (anyExchange || closeFight) {
          targetTier = 1;
        }
        this.musicState.tier = targetTier;
        this.musicState.intensity = freeRoam ? 0.22 : [0.25, 0.58, 0.88, 1.0][targetTier];
      }
      this._updateBattleStemMix({ beatSync: true });
    }
  }

  canPlayWaterSkim() {
    if (!this.ctx) return false;
    const now = this.ctx.currentTime;
    if (now - this._obs.lastWaterSkimAt < 0.28) return false;
    this._obs.lastWaterSkimAt = now;
    return true;
  }

  getAudioTelemetry() {
    const activePanners = this._pannerPool.filter((s) => s.inUse).length;
    return {
      manifestLoaded: this.manifestLoaded,
      activeAmbienceZone: this.activeAmbienceZone,
      sidechainMode: this.sidechainMode,
      voiceChatterLevel: this.voiceChatterLevel,
      loadedSpeakers: [...this._loadedSpeakers].sort(),
      loadedCounts: {
        sfx: this.buffers.sfx.size,
        music: this.buffers.music.size,
        voices: this.buffers.voices.size,
      },
      music: {
        mode: this.musicState.mode,
        zoneId: this.musicState.zoneId,
        bpm: this.musicState.bpm,
        tier: this.musicState.tier,
        stemMode: this.musicState.stemGains?.neutral ? '4-tier' : '2-stem',
        intensity: +this.musicState.intensity.toFixed(2),
        activeSources: this.musicState.nodes.length,
      },
      volumes: { ...this.userVolumes },
      pannerPool: {
        size: this.pannerPoolSize,
        totalAllocated: this.telemetry.totalPannersAllocated,
        active: activePanners,
        leaked: Math.max(0, this.telemetry.totalPannersAllocated - this.pannerPoolSize),
        fixedLoopPanners: this.telemetry.fixedLoopPannersAllocated,
      },
      counters: {
        sfxPlayed: this.telemetry.sfxPlayed,
        voicesPlayed: this.telemetry.voicesPlayed,
        voicesSuppressed: this.telemetry.voicesSuppressed,
        uiPlayed: this.telemetry.uiPlayed,
        stingersPlayed: this.telemetry.stingersPlayed,
        whizbyPlayed: this.telemetry.whizbyPlayed,
        negativeSpaceDucks: this.telemetry.negativeSpaceDucks,
        sidechainDucks: this.telemetry.sidechainDucks,
        dopplerEvents: this.telemetry.dopplerEvents,
        fetchErrors: this.telemetry.fetchErrors,
      },
      last: {
        sfx: this.telemetry.lastSfxKey,
        voice: this.telemetry.lastVoiceKey,
        recentSfx: [...this.telemetry.recentSfx],
        recentVoices: [...this.telemetry.recentVoices],
      },
    };
  }
}
