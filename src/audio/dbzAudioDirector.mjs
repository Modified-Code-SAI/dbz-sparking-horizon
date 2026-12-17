/**
 * DRAGON BALL Z: SPARKING HORIZON — 5-Bus 3D Spatial Audio, Adaptive Stem Music &
 * Monophonic Voice Priority Director.
 *
 * Zero hard dependency on DOM / window / fetch at import time so `node --test`
 * runs headless unit tests cleanly with an injected mock AudioContext.
 */

const VOICE_PRIORITY = {
  ko: 100,
  meteor_ultimate: 96,
  fight: 95,
  shenron_summon: 95,
  summon: 95,
  wish_granted: 94,
  ring_out: 94,
  beam_clash: 94,
  awaken: 92,
  beam_fire: 92,
  beam_fire_ssj: 92,
  revenge_counter: 90,
  melee_clash: 89,
  guard_crush: 88,
  stock_break: 88,
  super_perception: 88,
  counter: 88,
  victory: 85,
  defeat: 85,
  beam_charge: 84,
  beam_charge_ssj: 84,
  special: 84,
  intro_rival: 82,
  select: 80,
  tag_switch: 80,
  throw: 78,
  low_hp: 76,
  tag_assist: 76,
  pursuit: 74,
  deflect: 72,
  sway: 72,
  vanish: 70,
  heavy_smash: 70,
  ukemi: 68,
  hit: 65,
  kiai: 35,
};

const VOICE_CUE_FALLBACKS = {
  meteor_ultimate: ['beam_fire_ssj', 'beam_fire', 'awaken'],
  super_perception: ['deflect', 'sway', 'counter'],
  tag_switch: ['pursuit', 'select', 'intro_rival'],
  tag_assist: ['special', 'heavy_smash', 'kiai_1'],
  stock_break: ['hit_1', 'low_hp'],
  ring_out: ['ko', 'victory'],
  shenron_summon: ['summon'],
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
  'stock_break',
  'meteor_ultimate',
  'ring_out',
]);

const BASE_BUS_GAINS = {
  sfx: 0.92,
  voices: 0.98,
  music: 0.50,
  ambience: 0.42,
  ui: 0.62,
};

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
  // Content Expansion SFX (2v2 Tag, Multi-Stock, Tournament Ring-Out, Super Perception, Meteor Ultimates, Dying Namek, Shenron)
  tag_switch: 'tag_switch',
  tag_assist: 'tag_assist',
  stock_break: 'stock_break',
  ring_out: 'ring_out',
  super_perception: 'super_perception',
  meteor_ultimate: 'meteor_ultimate',
  lava_geyser: 'lava_geyser',
  shenron_summon: 'shenron_summon',
  beam_charge_masenko: 'beam_charge_masenko',
  beam_fire_masenko: 'beam_fire_masenko',
  beam_charge_solarkame: 'beam_charge_solarkame',
  beam_fire_solarkame: 'beam_fire_solarkame',
  ambience_tournament: 'ambience_tournament',
  ambience_time_chamber: 'ambience_time_chamber',
  ambience_dying_namek: 'ambience_dying_namek',
};

const BATTLE_ZONE_KEYS = new Set(['wasteland', 'namek', 'dying_namek', 'tournament', 'time_chamber']);

const ZONE_BPM_MAP = {
  lobby: 122,
  wasteland: 168,
  namek: 174,
  dying_namek: 182,
  tournament: 158,
  time_chamber: 146,
  stinger_victory: 136,
  stinger_defeat: 92,
};

/**
 * True velocity-projected Doppler pitch shift ratio: f' = f * (c - vL) / (c - vS),
 * clamped strictly to [0.65, 1.55] for clean WebAudio playbackRate modulation.
 */
export function computeDopplerPitchRatio(sourcePos, sourceVel, listenerPos, listenerVel = null, speedOfSound = 160.0) {
  const rx = (listenerPos?.x || 0) - (sourcePos?.x || 0);
  const ry = (listenerPos?.y || 0) - (sourcePos?.y || 0);
  const rz = (listenerPos?.z || 0) - (sourcePos?.z || 0);
  const rLen = Math.hypot(rx, ry, rz);
  if (rLen < 1e-4) {
    return { approachRatio: 1.0, recedeRatio: 0.86 };
  }
  const ux = rx / rLen;
  const uy = ry / rLen;
  const uz = rz / rLen;
  const vS = (sourceVel?.x || 0) * ux + (sourceVel?.y || 0) * uy + (sourceVel?.z || 0) * uz;
  const vL = (listenerVel?.x || 0) * ux + (listenerVel?.y || 0) * uy + (listenerVel?.z || 0) * uz;
  const c = Math.max(40.0, speedOfSound);
  const rawApproach = (c - vL) / Math.max(12.0, c - vS);
  const rawRecede = (c + vL) / Math.max(12.0, c + Math.abs(vS));
  return {
    approachRatio: Math.max(0.65, Math.min(1.55, rawApproach)),
    recedeRatio: Math.max(0.65, Math.min(1.55, rawRecede)),
  };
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

    this.pannerPoolSize = pannerPoolSize;
    this._pannerPool = [];

    this.buffers = {
      sfx: new Map(),
      music: new Map(), // key -> { rhythm/main/lead: AudioBuffer }
      voices: new Map(), // `${speaker}/${cue}` -> AudioBuffer
    };

    this.userVolumes = {
      master: 0.85,
      music: 0.85,
      sfx: 0.90,
      voice: 0.95,
    };

    this.buses = {};
    this.masterVolGain = null;
    this.masterComp = null;

    // Synchronized 4-stem adaptive music state (rhythm, lead, symphonic, Sparking! Overdrive)
    this.musicState = {
      mode: 'silent', // 'silent' | 'lobby' | 'battle' | 'victory' | 'defeat'
      zoneId: 'wasteland',
      bpm: 122,
      intensity: 0.25,
      freeRoam: false,
      sparkingActive: false,
      activeKey: '',
      nodes: [], // active looping AudioBufferSourceNodes
      rhythmGain: null,
      leadGain: null,
      symphonicGain: null,
      overdriveGain: null,
      rhythmFilter: null,
      groupGain: null,
    };

    // Per-arena acoustic reverb & crowd roar state
    this._reverbNode = null;
    this._reverbSend = null;
    this._reverbIrs = new Map();
    this._activeAcousticZone = 'wasteland';
    this._crowdRoarEnergy = 0.0;
    this._volcanicThunderCooldown = 4.0;

    // Monophonic voice channels
    this.voiceChannels = {
      slot0: { src: null, gain: null, priority: 0, cue: '', endsAt: 0, lastKiaiAt: -9, lastHitAt: -9, lastKiaiIdx: -1, lastHitIdx: -1 },
      slot1: { src: null, gain: null, priority: 0, cue: '', endsAt: 0, lastKiaiAt: -9, lastHitAt: -9, lastKiaiIdx: -1, lastHitIdx: -1 },
      announcer: { src: null, gain: null, priority: 0, cue: '', endsAt: 0, lastKiaiAt: -9, lastHitAt: -9, lastKiaiIdx: -1, lastHitIdx: -1 },
      shenron: { src: null, gain: null, priority: 0, cue: '', endsAt: 0, lastKiaiAt: -9, lastHitAt: -9, lastKiaiIdx: -1, lastHitIdx: -1 },
    };

    // Continuous global loop rigs (started lazily once buffers decode)
    this._loops = {
      flightWind: null,
      beamClash: null,
      meleeClash: null,
      ambienceWasteland: null,
      ambienceNamek: null,
      ambienceDyingNamek: null,
      ambienceTournament: null,
      ambienceTimeChamber: null,
    };

    // Dedicated per-fighter 3D HRTF spatial loop rigs (kept strictly separate from 16-slot transient panner pool!)
    this._fighterLoops = [
      { auraBase: null, auraSsj: null, dragonDash: null, terrainSkid: null },
      { auraBase: null, auraSsj: null, dragonDash: null, terrainSkid: null },
    ];

    // Non-repeating round-robin variant index tracker
    this._lastVariantIdx = new Map();

    // Read-only sim observation edge trackers (NEVER mutates sim!)
    this._obs = {
      prevHeavyCharge: [0, 0],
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
      uiPlayed: 0,
      stingersPlayed: 0,
      whizbyPlayed: 0,
      negativeSpaceDucks: 0,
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

    // Per-arena acoustic convolver reverb send for SFX & Voices (gracefully skipped in headless mocks!)
    let reverbSend = null;
    if (typeof ctx.createConvolver === 'function' && typeof ctx.createBuffer === 'function') {
      try {
        const rev = ctx.createConvolver();
        const buildIr = (durSec, decayPow, amp, dark = false) => {
          const rate = ctx.sampleRate || 44100;
          const len = Math.floor(rate * durSec);
          const ir = ctx.createBuffer(2, len, rate);
          for (let ch = 0; ch < 2; ch++) {
            const d = ir.getChannelData(ch);
            let lp = 0;
            for (let i = 0; i < len; i++) {
              const t = i / len;
              const raw = (Math.random() * 2 - 1) * Math.pow(1 - t, decayPow) * amp;
              lp = dark ? lp * 0.78 + raw * 0.22 : raw;
              d[i] = lp;
            }
          }
          return ir;
        };
        this._reverbIrs.set('wasteland', buildIr(1.35, 3.0, 0.38, false));
        this._reverbIrs.set('namek', buildIr(1.45, 2.8, 0.40, false));
        this._reverbIrs.set('dying_namek', buildIr(1.85, 2.5, 0.44, true));
        this._reverbIrs.set('tournament', buildIr(1.65, 2.6, 0.42, false));
        this._reverbIrs.set('time_chamber', buildIr(2.55, 1.9, 0.48, false));
        rev.buffer = this._reverbIrs.get('wasteland');
        reverbSend = ctx.createGain();
        reverbSend.gain.value = 0.20;
        reverbSend.connect(rev);
        rev.connect(masterVol);
        this._reverbNode = rev;
        this._reverbSend = reverbSend;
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
      input.connect(duckGain);
      duckGain.connect(userGain);
      userGain.connect(masterVol);
      if (reverbSend && reverbAmount > 0) {
        const send = ctx.createGain();
        send.gain.value = reverbAmount;
        userGain.connect(send);
        send.connect(reverbSend);
      }
      return { input, duckGain, userGain };
    };

    this.buses = {
      sfx: makeBus('sfx', 0.16),
      voices: makeBus('voices', 0.10),
      music: makeBus('music', 0.0),
      ambience: makeBus('ambience', 0.0),
      ui: makeBus('ui', 0.0),
    };

    this._initPannerPool();
    this.setVolumes(this.userVolumes);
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
   * Classic Dragon Ball FighterZ / anime "negative space" pre-explosion micro-duck!
   */
  triggerNegativeSpaceDuck(dropMs = 55, recoverSec = 0.44) {
    this.telemetry.negativeSpaceDucks++;
    this.duckBackground({
      musicScale: 0.16,
      ambienceScale: 0.18,
      holdSec: Math.max(0.02, dropMs / 1000.0),
      recoverSec,
    });
  }

  async loadManifest(customManifest = null) {
    if (this.manifestLoaded || this.manifestLoading || !this.ctx) return false;
    this.manifestLoading = true;
    try {
      if (customManifest) {
        this.manifest = customManifest;
      } else if (typeof fetch === 'function') {
        const res = await fetch(this.manifestUrl, { cache: 'no-store' });
        if (!res.ok) throw new Error(`Manifest HTTP ${res.status}`);
        this.manifest = await res.json();
      } else {
        this.manifestLoading = false;
        return false;
      }

      const decodeUrl = async (url) => {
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
        }
      };

      // Priority 1: Decode active Lobby / Wasteland music + UI + common loops first for instant feel!
      const tasks = [];
      for (const [mKey, entry] of Object.entries(this.manifest.music || {})) {
        const stemMap = {};
        this.buffers.music.set(mKey, stemMap);
        for (const [stem, url] of Object.entries(entry.tracks || {})) {
          tasks.push(async () => {
            const buf = await decodeUrl(url);
            if (buf) {
              stemMap[stem] = buf;
              this._onMusicBufferReady(mKey);
            }
          });
        }
      }
      for (const [sKey, url] of Object.entries(this.manifest.sfx || {})) {
        tasks.push(async () => {
          const buf = await decodeUrl(url);
          if (buf) this.buffers.sfx.set(sKey, buf);
        });
      }
      for (const [spk, cues] of Object.entries(this.manifest.voices || {})) {
        for (const [cue, url] of Object.entries(cues || {})) {
          tasks.push(async () => {
            const buf = await decodeUrl(url);
            if (buf) this.buffers.voices.set(`${spk}/${cue}`, buf);
          });
        }
      }

      // Bounded concurrency pool (8 parallel fetches) so browser never stalls frame pacing
      const concurrency = 8;
      let cursor = 0;
      const worker = async () => {
        while (cursor < tasks.length) {
          const idx = cursor++;
          await tasks[idx]();
        }
      };
      await Promise.all(Array.from({ length: concurrency }, worker));
      this.manifestLoaded = true;
      this._onMusicBufferReady(this.musicState.activeKey || 'lobby');
      return true;
    } catch (_) {
      this.telemetry.fetchErrors++;
      return false;
    } finally {
      this.manifestLoading = false;
    }
  }

  /** Helper for unit tests to inject synthetic buffers cleanly without fetch */
  registerMockBuffers(manifest) {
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
    }
    for (const [spk, cues] of Object.entries(manifest.voices || {})) {
      for (const cue of Object.keys(cues || {})) {
        this.buffers.voices.set(`${spk}/${cue}`, makeFakeBuf(0.65));
      }
    }
    this.manifestLoaded = true;
  }

  setArenaAcousticProfile(zoneId = 'wasteland') {
    this._activeAcousticZone = zoneId;
    if (!this.ctx || !this._reverbSend) return;
    const now = this.ctx.currentTime;
    const wetMap = {
      wasteland: 0.20,
      namek: 0.22,
      dying_namek: 0.28,
      tournament: 0.26,
      time_chamber: 0.34,
    };
    const wet = wetMap[zoneId] ?? 0.20;
    safeParam(this._reverbSend.gain, 'setTargetAtTime', wet, now, 0.12);
    const ir = this._reverbIrs.get(zoneId) || this._reverbIrs.get('wasteland');
    if (this._reverbNode && ir && this._reverbNode.buffer !== ir) {
      try { this._reverbNode.buffer = ir; } catch (_) {}
    }
  }

  triggerCrowdRoar(amount = 0.65) {
    this._crowdRoarEnergy = Math.min(1.0, this._crowdRoarEnergy + Math.max(0.1, amount));
  }

  resolveSfxKey(kind, opts = {}) {
    if (kind === 'beam_charge') {
      const fid = opts.fighterId || 'goku';
      if (fid === 'vegeta') return 'beam_charge_galick';
      if (fid === 'piccolo') return 'beam_charge_makankosappo';
      if (fid === 'frieza') return 'beam_charge_deathwave';
      if (fid === 'gohan') return opts.isAwakened ? 'beam_charge_kamehameha' : 'beam_charge_masenko';
      if (fid === 'cell') return 'beam_charge_solarkame';
      return 'beam_charge_kamehameha';
    }
    if (kind === 'beam_fire') {
      const fid = opts.fighterId || 'goku';
      if (fid === 'vegeta') return 'beam_fire_galick';
      if (fid === 'piccolo') return 'beam_fire_makankosappo';
      if (fid === 'frieza') return 'beam_fire_deathwave';
      if (fid === 'gohan') return opts.isAwakened ? 'beam_fire_kamehameha' : 'beam_fire_masenko';
      if (fid === 'cell') return 'beam_fire_solarkame';
      return 'beam_fire_kamehameha';
    }
    if (kind === 'special_fired') {
      const fid = opts.fighterId || 'goku';
      if (fid === 'vegeta') return 'special_big_bang';
      if (fid === 'piccolo') return 'special_hellzone_scatter';
      if (fid === 'frieza') return 'special_death_ball';
      if (fid === 'gohan') return this.buffers.sfx.has('beam_fire_masenko') ? 'beam_fire_masenko' : 'special_spirit_sphere';
      if (fid === 'cell') return this.buffers.sfx.has('beam_fire_solarkame') ? 'beam_fire_solarkame' : 'special_big_bang';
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

    // Automatic FighterZ/anime negative-space micro-duck + vacuum layer on cataclysm impacts!
    const triggersNegativeSpace =
      !opts._skipVacuum &&
      baseKey !== 'negative_space_vacuum' &&
      (NEGATIVE_SPACE_KEYS.has(baseKey) || (baseKey === 'explosion_large' && intensity >= 1.05));
    if (triggersNegativeSpace) {
      this.triggerNegativeSpaceDuck(55, 0.44);
      if (this.buffers.sfx.has('negative_space_vacuum')) {
        this.playSfxBuffer('negative_space_vacuum', worldPos, {
          intensity: Math.min(0.92, intensity * 0.78),
          playbackRate: 1.0,
          _skipVacuum: true,
        });
      }
    }

    const key = opts.noVariant ? baseKey : this.resolveVariantKey(baseKey);
    const buf = this.buffers.sfx.get(key) || this.buffers.sfx.get(baseKey);
    if (!buf) return false;

    const now = this.ctx.currentTime;
    const isUi = key.startsWith('ui_');

    // Dynamic pitch expression (e.g., Z-Vanish counter chain +1.5 st per step!)
    let rate = opts.playbackRate ?? (0.95 + Math.random() * 0.10);
    if (kind === 'z_vanish' && opts.chain && opts.chain > 1) {
      rate = Math.pow(2, (Math.min(4, opts.chain) - 1) * 1.5 / 12);
    } else if (kind === 'beam_clash_mash' && opts.balance01 !== undefined) {
      rate = 0.88 + clamp01(opts.balance01) * 0.34;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    if (src.playbackRate) {
      if (opts.dopplerSweep) {
        const startRate = Math.max(0.65, Math.min(1.55, opts.dopplerStartRate ?? (rate * 1.16)));
        const endRate = Math.max(0.65, Math.min(1.55, opts.dopplerEndRate ?? (rate * 0.76)));
        safeParam(src.playbackRate, 'setValueAtTime', startRate, now);
        safeParam(src.playbackRate, 'exponentialRampToValueAtTime', endRate, now + 0.24);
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
   * Monophonic Per-Slot & Announcer Voice Priority Channel Player.
   */
  playVoice(channel, speakerId, cue, opts = {}) {
    if (!this.ctx || !this.buses.voices) return false;
    const ch = this.voiceChannels[channel];
    if (!ch) return false;

    const now = this.ctx.currentTime;
    const spk = channel === 'announcer' ? 'announcer' : channel === 'shenron' ? 'shenron' : (speakerId || 'goku');
    let resolvedCue = cue;

    // Canonical Base Vegeta ("Galick Gun") vs Super Saiyan Vegeta ("Final Flash")!
    if (spk === 'vegeta' && opts.isAwakened && (cue === 'beam_charge' || cue === 'beam_fire')) {
      resolvedCue = `${cue}_ssj`;
    }

    // Anti-repeat shuffle & cadence throttling for rapid Rush kiais (1..4) and hit grunts (1..3)
    if (resolvedCue === 'kiai') {
      if (now - ch.lastKiaiAt < (opts.minInterval ?? 0.36)) return false;
      const pool = ['kiai_1', 'kiai_2', 'kiai_3', 'kiai_4'].filter((c) => this.buffers.voices.has(`${spk}/${c}`));
      const effectivePool = pool.length > 0 ? pool : ['kiai_1', 'kiai_2', 'kiai_3'];
      let idx = Math.floor(Math.random() * effectivePool.length);
      if (idx === ch.lastKiaiIdx && effectivePool.length > 1) idx = (idx + 1) % effectivePool.length;
      ch.lastKiaiIdx = idx;
      resolvedCue = effectivePool[idx];
    } else if (resolvedCue === 'hit') {
      if (now - ch.lastHitAt < (opts.minInterval ?? 0.42)) return false;
      const pool = ['hit_1', 'hit_2', 'hit_3'].filter((c) => this.buffers.voices.has(`${spk}/${c}`));
      const effectivePool = pool.length > 0 ? pool : ['hit_1', 'hit_2'];
      let idx = Math.floor(Math.random() * effectivePool.length);
      if (idx === ch.lastHitIdx && effectivePool.length > 1) idx = (idx + 1) % effectivePool.length;
      ch.lastHitIdx = idx;
      resolvedCue = effectivePool[idx];
    }

    const baseCueForPriority = resolvedCue.startsWith('kiai_')
      ? 'kiai'
      : resolvedCue.startsWith('hit_')
        ? 'hit'
        : resolvedCue;
    const priority = VOICE_PRIORITY[baseCueForPriority] ?? 50;

    // Check active voice priority & fighting-game interruption rules
    const isStillPlaying = ch.src && now < ch.endsAt;
    if (isStillPlaying) {
      const hitCanInterrupt = baseCueForPriority === 'hit' && HIT_INTERRUPTABLE_CUES.has(ch.cue);
      const beamFireReplacesCharge =
        (baseCueForPriority === 'beam_fire' || baseCueForPriority === 'beam_fire_ssj') &&
        (ch.cue === 'beam_charge' || ch.cue === 'beam_charge_ssj');
      if (!hitCanInterrupt && !beamFireReplacesCharge && priority < ch.priority) {
        return false;
      }
      // Fade/stop previous voice cleanly on same monophonic channel
      try {
        if (ch.gain) safeParam(ch.gain.gain, 'setTargetAtTime', 0.0001, now, 0.015);
        ch.src.stop(now + 0.025);
      } catch (_) {}
      ch.src = null;
    }

    let mapKey = `${spk}/${resolvedCue}`;
    let buf = this.buffers.voices.get(mapKey);
    if (!buf && VOICE_CUE_FALLBACKS[resolvedCue]) {
      for (const fb of VOICE_CUE_FALLBACKS[resolvedCue]) {
        const candKey = `${spk}/${fb}`;
        if (this.buffers.voices.has(candKey)) {
          mapKey = candKey;
          buf = this.buffers.voices.get(candKey);
          break;
        }
      }
    }
    if (!buf) return false;

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    if (src.playbackRate) {
      src.playbackRate.value = opts.playbackRate ?? (0.98 + Math.random() * 0.04);
    }

    const g = this.ctx.createGain();
    g.gain.value = opts.gain ?? (channel === 'announcer' ? 1.05 : 0.96);

    // Subtle stereo panning by fighter slot so P1 & P2 voices stay crystal clear during clashes!
    if (typeof this.ctx.createStereoPanner === 'function' && channel !== 'announcer') {
      const pan = this.ctx.createStereoPanner();
      pan.pan.value = channel === 'slot0' ? -0.14 : 0.14;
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
    if (baseCueForPriority === 'kiai') ch.lastKiaiAt = now;
    if (baseCueForPriority === 'hit') ch.lastHitAt = now;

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

    this.telemetry.voicesPlayed++;
    this.telemetry.lastVoiceKey = mapKey;
    this.telemetry.recentVoices.push(mapKey);
    if (this.telemetry.recentVoices.length > 16) this.telemetry.recentVoices.shift();
    return true;
  }

  // -------------------------------------------------------------------------
  // Sample-Accurate Synchronized 4-Stem Adaptive Music Engine
  // (rhythm, lead, optional symphonic, optional Sparking! Overdrive climax stem)
  // -------------------------------------------------------------------------
  setMusicState(mode, { zoneId, intensity, freeRoam, sparkingActive } = {}) {
    if (zoneId) {
      this.musicState.zoneId = zoneId;
      this.setArenaAcousticProfile(zoneId);
    }
    if (intensity !== undefined) this.musicState.intensity = clamp01(intensity);
    if (freeRoam !== undefined) this.musicState.freeRoam = Boolean(freeRoam);
    if (sparkingActive !== undefined) this.musicState.sparkingActive = Boolean(sparkingActive);

    const prevMode = this.musicState.mode;
    const prevKey = this.musicState.activeKey;
    this.musicState.mode = mode;
    this.telemetry.lastMusicMode = mode;

    const zId = this.musicState.zoneId || 'wasteland';
    const targetKey =
      mode === 'lobby'
        ? 'lobby'
        : mode === 'battle'
          ? (BATTLE_ZONE_KEYS.has(zId) ? zId : 'wasteland')
          : mode === 'victory'
            ? 'stinger_victory'
            : mode === 'defeat'
              ? 'stinger_defeat'
              : '';

    this.musicState.bpm = ZONE_BPM_MAP[targetKey] || 0;

    if (targetKey === prevKey && mode === prevMode && this.musicState.nodes.length > 0) {
      this._updateBattleStemMix();
      return;
    }

    this.musicState.activeKey = targetKey;
    this._stopActiveMusic(0.32);
    if (targetKey) {
      this._startMusicKey(targetKey);
    }
  }

  _onMusicBufferReady(key) {
    if (!key) return;
    if (key === this.musicState.activeKey && this.musicState.nodes.length === 0) {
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
    this.musicState.rhythmGain = null;
    this.musicState.leadGain = null;
    this.musicState.symphonicGain = null;
    this.musicState.overdriveGain = null;
    this.musicState.rhythmFilter = null;

    if (oldGroup) {
      safeParam(oldGroup.gain, 'setTargetAtTime', 0.0001, now, Math.max(0.03, fadeSec * 0.35));
    }
    for (const s of oldNodes) {
      try { s.stop(now + fadeSec + 0.05); } catch (_) {}
    }
  }

  _startMusicKey(key) {
    if (!this.ctx || !this.buses.music) return;
    let stems = this.buffers.music.get(key);
    // Graceful fallback if new arena stems (dying_namek/tournament/time_chamber) aren't in manifest yet
    if ((!stems || (BATTLE_ZONE_KEYS.has(key) && (!stems.rhythm || !stems.lead))) && BATTLE_ZONE_KEYS.has(key)) {
      const fbKey = key === 'dying_namek' ? 'namek' : 'wasteland';
      stems = this.buffers.music.get(fbKey);
    }
    if (!stems) return;

    const isBattleKey = BATTLE_ZONE_KEYS.has(key);
    const isLoop = key === 'lobby' || isBattleKey;
    const now = this.ctx.currentTime;
    const startAt = now + 0.025;

    if (isBattleKey) {
      if (!stems.rhythm || !stems.lead) return;
      const groupGain = this.ctx.createGain();
      groupGain.gain.setValueAtTime(0.001, now);
      safeParam(groupGain.gain, 'linearRampToValueAtTime', 1.0, startAt + 0.38);
      groupGain.connect(this.buses.music.input);

      const rhythmFilter = this.ctx.createBiquadFilter();
      rhythmFilter.type = 'lowpass';
      rhythmFilter.frequency.value = 18000;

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

      const activeNodes = [rSrc, lSrc];

      // Optional Stem 3: Symphonic layer (phase-locked at identical startAt)
      let symphonicGain = null;
      const symBuf = stems.symphonic || null;
      if (symBuf) {
        symphonicGain = this.ctx.createGain();
        symphonicGain.gain.value = 0.0001;
        const symSrc = this.ctx.createBufferSource();
        symSrc.buffer = symBuf;
        symSrc.loop = true;
        symSrc.connect(symphonicGain);
        symphonicGain.connect(groupGain);
        activeNodes.push(symSrc);
      }

      // Optional Stem 4: Sparking! Overdrive climax stem (phase-locked at identical startAt)
      let overdriveGain = null;
      const odEntry = this.buffers.music.get('sparking_overdrive');
      const odBuf = stems.sparking_overdrive || stems.overdrive || odEntry?.main || odEntry?.overdrive || odEntry?.rhythm || null;
      if (odBuf) {
        overdriveGain = this.ctx.createGain();
        overdriveGain.gain.value = 0.0001;
        const odSrc = this.ctx.createBufferSource();
        odSrc.buffer = odBuf;
        odSrc.loop = true;
        odSrc.connect(overdriveGain);
        overdriveGain.connect(groupGain);
        activeNodes.push(odSrc);
      }

      // Start ALL battle stems at identical AudioContext timestamp for 0-sample phase drift!
      for (const node of activeNodes) {
        node.start(startAt);
      }

      this.musicState.groupGain = groupGain;
      this.musicState.rhythmFilter = rhythmFilter;
      this.musicState.rhythmGain = rhythmGain;
      this.musicState.leadGain = leadGain;
      this.musicState.symphonicGain = symphonicGain;
      this.musicState.overdriveGain = overdriveGain;
      this.musicState.nodes = activeNodes;
      this._updateBattleStemMix();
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

  _updateBattleStemMix() {
    if (!this.ctx || !this.musicState.leadGain || !this.musicState.rhythmFilter) return;
    const now = this.ctx.currentTime;
    const intensity = this.musicState.intensity;
    const freeRoam = this.musicState.freeRoam;
    const sparking = this.musicState.sparkingActive;

    let leadTarget = 0.72;
    let symTarget = 0.34;
    let overdriveTarget = 0.0001;
    let cutoffTarget = 17500;
    if (freeRoam) {
      leadTarget = 0.10;
      symTarget = 0.0001;
      overdriveTarget = 0.0001;
      cutoffTarget = 2400;
    } else if (sparking) {
      leadTarget = 1.0;
      symTarget = 0.90;
      overdriveTarget = 1.0;
      cutoffTarget = 20000;
    } else if (intensity >= 0.80) {
      leadTarget = 1.0;
      symTarget = 0.82;
      overdriveTarget = 0.32;
      cutoffTarget = 20000;
    } else if (intensity < 0.45) {
      leadTarget = 0.34;
      symTarget = 0.12;
      overdriveTarget = 0.0001;
      cutoffTarget = 11000;
    }

    safeParam(this.musicState.leadGain.gain, 'setTargetAtTime', leadTarget, now, 0.25);
    safeParam(this.musicState.rhythmFilter.frequency, 'setTargetAtTime', cutoffTarget, now, 0.28);
    if (this.musicState.symphonicGain) {
      safeParam(this.musicState.symphonicGain.gain, 'setTargetAtTime', symTarget, now, 0.28);
    }
    if (this.musicState.overdriveGain) {
      safeParam(this.musicState.overdriveGain.gain, 'setTargetAtTime', overdriveTarget, now, 0.22);
    }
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

  observeSimFrame(sim, dt = 0.016, { isAttract = false, localSlot = 0, freeRoam = false } = {}) {
    if (!this.ctx || !sim) return;
    if (this.ctx.state && this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const silentCombat = isAttract || sim.matchOver;

    // 1. Per-Arena Environmental Ambience & Acoustic Reverb Profiles (all 5 arenas!)
    const effectiveZone = (sim.zoneId === 'namek' && sim.cataclysmActive) ? 'dying_namek' : (sim.zoneId || 'wasteland');
    if (effectiveZone !== this._activeAcousticZone) {
      this.setArenaAcousticProfile(effectiveZone);
    }
    this._crowdRoarEnergy = Math.max(0.0, this._crowdRoarEnergy - dt * 0.45);
    const ambW = this._ensureLoop('ambienceWasteland', 'zone_wasteland_ambience', 'ambience');
    const ambN = this._ensureLoop('ambienceNamek', 'zone_namek_ambience', 'ambience');
    const ambDN = this._ensureLoop('ambienceDyingNamek', 'ambience_dying_namek', 'ambience');
    const ambT = this._ensureLoop('ambienceTournament', 'ambience_tournament', 'ambience');
    const ambTC = this._ensureLoop('ambienceTimeChamber', 'ambience_time_chamber', 'ambience');
    const ambLevel = sim.matchOver ? 0.05 : isAttract || freeRoam ? 0.78 : 0.34;
    if (ambW) safeParam(ambW.gain.gain, 'setTargetAtTime', effectiveZone === 'wasteland' ? ambLevel : 0.0001, now, 0.35);
    if (ambN) safeParam(ambN.gain.gain, 'setTargetAtTime', effectiveZone === 'namek' ? ambLevel : 0.0001, now, 0.35);
    if (ambDN) safeParam(ambDN.gain.gain, 'setTargetAtTime', effectiveZone === 'dying_namek' ? Math.min(0.88, ambLevel * 1.25) : 0.0001, now, 0.35);
    if (ambT) {
      const crowdBoost = effectiveZone === 'tournament' ? Math.min(0.95, ambLevel + this._crowdRoarEnergy * 0.55) : 0.0001;
      safeParam(ambT.gain.gain, 'setTargetAtTime', crowdBoost, now, 0.22);
    }
    if (ambTC) safeParam(ambTC.gain.gain, 'setTargetAtTime', effectiveZone === 'time_chamber' ? ambLevel : 0.0001, now, 0.35);

    if (!silentCombat && effectiveZone === 'dying_namek') {
      this._volcanicThunderCooldown = Math.max(0, this._volcanicThunderCooldown - dt);
      if (this._volcanicThunderCooldown <= 0) {
        this._volcanicThunderCooldown = 4.5 + Math.random() * 5.5;
        if (this.buffers.sfx.has('lava_geyser')) {
          this.playSfxBuffer('lava_geyser', null, { intensity: 0.36, playbackRate: 0.78 + Math.random() * 0.16 });
        }
      }
    }

    // 2. Per-Fighter 3D HRTF Spatialized Loop Rigs (slot 0 & slot 1 isolated in 3D space!)
    const f0 = sim.fighters[0];
    const f1 = sim.fighters[1];
    const localF = sim.fighters[localSlot] || f0;
    let sparkChance = 0.0;
    let sparkPos = localF?.pos || null;

    for (let slot = 0; slot < 2; slot++) {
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
        const isAwakened = Boolean(f.isAwakened || f.sparkingMode);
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
          ssjAuraTarget = 0.14;
          auraCutoff = 1850;
          if (0.08 > sparkChance) {
            sparkChance = 0.08;
            sparkPos = f.pos;
          }
        }

        if (f.state === 'dragon_dash' || f.state === 'dragon_pursuit') {
          dashTarget = f.state === 'dragon_pursuit' ? 0.36 : 0.30;
          dashRate = f.state === 'dragon_pursuit' ? 1.14 : 1.0;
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
              // True velocity-projected Doppler formula: f' = f * (c - vL) / (c - vS), clamped [0.65, 1.55]
              const doppler = computeDopplerPitchRatio(p.pos, p.vel, lp, localF.vel, 160.0);
              if (this.playSfxBuffer('projectile_whizby_ki', p.pos, {
                intensity: 0.80,
                playbackRate: doppler.approachRatio,
                dopplerSweep: true,
                dopplerStartRate: doppler.approachRatio,
                dopplerEndRate: doppler.recedeRatio,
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
              const beamVel = { x: ux * 70.0, y: uy * 70.0, z: uz * 70.0 };
              const doppler = computeDopplerPitchRatio({ x: cx, y: cy, z: cz }, beamVel, lp, localF.vel, 160.0);
              if (this.playSfxBuffer('projectile_whizby_beam', { x: cx, y: cy, z: cz }, {
                intensity: 0.88,
                playbackRate: doppler.approachRatio,
                dopplerSweep: true,
                dopplerStartRate: doppler.approachRatio,
                dopplerEndRate: doppler.recedeRatio,
              })) {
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

    // 8. Adaptive 4-Stem Music Intensity & Sparking! Overdrive Escalation Update
    if (this.musicState.mode === 'battle') {
      const sparkingNow = Boolean(
        f0?.sparkingMode ||
        f1?.sparkingMode ||
        f0?.state === 'meteor_ultimate' ||
        f1?.state === 'meteor_ultimate'
      );
      const heat = (clashOn || meleeClashOn || sparkingNow)
        ? 1.0
        : (f0?.isAwakened || f1?.isAwakened)
          ? 0.88
          : freeRoam
            ? 0.22
            : 0.66;
      this.musicState.intensity = heat;
      this.musicState.freeRoam = Boolean(freeRoam);
      this.musicState.sparkingActive = sparkingNow;
      this._updateBattleStemMix();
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
      loadedCounts: {
        sfx: this.buffers.sfx.size,
        music: this.buffers.music.size,
        voices: this.buffers.voices.size,
      },
      music: {
        mode: this.musicState.mode,
        zoneId: this.musicState.zoneId,
        bpm: this.musicState.bpm,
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
        uiPlayed: this.telemetry.uiPlayed,
        stingersPlayed: this.telemetry.stingersPlayed,
        whizbyPlayed: this.telemetry.whizbyPlayed,
        negativeSpaceDucks: this.telemetry.negativeSpaceDucks,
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
