/**
 * DRAGON BALL Z: SPARKING HORIZON — 5-Bus 3D Spatial Audio, Adaptive Stem Music &
 * Monophonic Voice Priority Director.
 *
 * Zero hard dependency on DOM / window / fetch at import time so `node --test`
 * runs headless unit tests cleanly with an injected mock AudioContext.
 */

const VOICE_PRIORITY = {
  ko: 100,
  fight: 95,
  beam_clash: 94,
  awaken: 92,
  beam_fire: 92,
  beam_fire_ssj: 92,
  guard_crush: 88,
  victory: 85,
  defeat: 85,
  beam_charge: 84,
  beam_charge_ssj: 84,
  special: 84,
  select: 80,
  vanish: 70,
  heavy_smash: 70,
  hit: 65,
  kiai: 35,
};

const HIT_INTERRUPTABLE_CUES = new Set([
  'beam_charge',
  'beam_charge_ssj',
  'special',
  'vanish',
  'heavy_smash',
  'kiai',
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
};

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

    // Synchronized music state
    this.musicState = {
      mode: 'silent', // 'silent' | 'lobby' | 'battle' | 'victory' | 'defeat'
      zoneId: 'wasteland',
      bpm: 122,
      intensity: 0.25,
      freeRoam: false,
      activeKey: '',
      nodes: [], // active looping AudioBufferSourceNodes
      rhythmGain: null,
      leadGain: null,
      rhythmFilter: null,
      groupGain: null,
    };

    // Monophonic voice channels
    this.voiceChannels = {
      slot0: { src: null, gain: null, priority: 0, cue: '', endsAt: 0, lastKiaiAt: -9, lastHitAt: -9, lastKiaiIdx: -1, lastHitIdx: -1 },
      slot1: { src: null, gain: null, priority: 0, cue: '', endsAt: 0, lastKiaiAt: -9, lastHitAt: -9, lastKiaiIdx: -1, lastHitIdx: -1 },
      announcer: { src: null, gain: null, priority: 0, cue: '', endsAt: 0, lastKiaiAt: -9, lastHitAt: -9, lastKiaiIdx: -1, lastHitIdx: -1 },
    };

    // Continuous loop rigs (started lazily once buffers decode)
    this._loops = {
      auraBase: null,
      auraSsj: null,
      flightWind: null,
      dragonDash: null,
      beamClash: null,
      ambienceWasteland: null,
      ambienceNamek: null,
    };

    // Read-only sim observation edge trackers (NEVER mutates sim!)
    this._obs = {
      prevHeavyCharge: [0, 0],
      prevMashA: 0,
      prevMashB: 0,
      prevHellzoneConvergeTick: -999,
      lastWaterSkimAt: -9,
      sparkCooldown: 0,
    };

    // Telemetry for automated & browser QA
    this.telemetry = {
      sfxPlayed: 0,
      voicesPlayed: 0,
      uiPlayed: 0,
      stingersPlayed: 0,
      lastSfxKey: '',
      lastVoiceKey: '',
      recentSfx: [],
      recentVoices: [],
      lastMusicMode: 'silent',
      totalPannersAllocated: 0,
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
  triggerNegativeSpaceDuck(dropMs = 50, recoverSec = 0.42) {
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

  resolveSfxKey(kind, opts = {}) {
    if (kind === 'beam_charge') {
      const fid = opts.fighterId || 'goku';
      if (fid === 'vegeta') return 'beam_charge_galick';
      if (fid === 'piccolo') return 'beam_charge_makankosappo';
      if (fid === 'frieza') return 'beam_charge_deathwave';
      return 'beam_charge_kamehameha';
    }
    if (kind === 'beam_fire') {
      const fid = opts.fighterId || 'goku';
      if (fid === 'vegeta') return 'beam_fire_galick';
      if (fid === 'piccolo') return 'beam_fire_makankosappo';
      if (fid === 'frieza') return 'beam_fire_deathwave';
      return 'beam_fire_kamehameha';
    }
    if (kind === 'special_fired') {
      const fid = opts.fighterId || 'goku';
      if (fid === 'vegeta') return 'special_big_bang';
      if (fid === 'piccolo') return 'special_hellzone_scatter';
      if (fid === 'frieza') return 'special_death_ball';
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
   * Plays a pre-baked SFX buffer through the 16-slot spatial panner pool (returns true if played from bank).
   */
  playSfxBuffer(kind, worldPos = null, opts = {}) {
    if (!this.ctx || !this.buses.sfx) return false;
    const key = this.resolveSfxKey(kind, opts);
    const buf = this.buffers.sfx.get(key);
    if (!buf) return false;

    const now = this.ctx.currentTime;
    const intensity = Math.max(0.15, Math.min(1.4, opts.intensity ?? 1.0));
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
    if (src.playbackRate) src.playbackRate.value = rate;

    const gain = this.ctx.createGain();
    gain.gain.value = intensity;

    let pannerSlot = null;
    if (isUi || !worldPos) {
      const bus = isUi ? this.buses.ui.input : this.buses.sfx.input;
      src.connect(gain);
      gain.connect(bus);
    } else {
      const acq = this.acquirePanner(worldPos);
      pannerSlot = acq.slot;
      src.connect(gain);
      gain.connect(acq.target);
    }

    src.onended = () => {
      try { src.disconnect(); } catch (_) {}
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
    const spk = channel === 'announcer' ? 'announcer' : (speakerId || 'goku');
    let resolvedCue = cue;

    // Canonical Base Vegeta ("Galick Gun") vs Super Saiyan Vegeta ("Final Flash")!
    if (spk === 'vegeta' && opts.isAwakened && (cue === 'beam_charge' || cue === 'beam_fire')) {
      resolvedCue = `${cue}_ssj`;
    }

    // Anti-repeat shuffle & cadence throttling for rapid Rush kiais and hit grunts
    if (resolvedCue === 'kiai') {
      if (now - ch.lastKiaiAt < (opts.minInterval ?? 0.36)) return false;
      const pool = ['kiai_1', 'kiai_2', 'kiai_3'];
      let idx = Math.floor(Math.random() * pool.length);
      if (idx === ch.lastKiaiIdx) idx = (idx + 1) % pool.length;
      ch.lastKiaiIdx = idx;
      resolvedCue = pool[idx];
    } else if (resolvedCue === 'hit') {
      if (now - ch.lastHitAt < (opts.minInterval ?? 0.42)) return false;
      const pool = ['hit_1', 'hit_2'];
      let idx = ch.lastHitIdx === 0 ? 1 : 0;
      ch.lastHitIdx = idx;
      resolvedCue = pool[idx];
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

    const mapKey = `${spk}/${resolvedCue}`;
    const buf = this.buffers.voices.get(mapKey);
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
  // Sample-Accurate Synchronized Multi-Stem Music Engine
  // -------------------------------------------------------------------------
  setMusicState(mode, { zoneId, intensity, freeRoam } = {}) {
    if (zoneId) this.musicState.zoneId = zoneId;
    if (intensity !== undefined) this.musicState.intensity = clamp01(intensity);
    if (freeRoam !== undefined) this.musicState.freeRoam = Boolean(freeRoam);

    const prevMode = this.musicState.mode;
    const prevKey = this.musicState.activeKey;
    this.musicState.mode = mode;
    this.telemetry.lastMusicMode = mode;

    const targetKey =
      mode === 'lobby'
        ? 'lobby'
        : mode === 'battle'
          ? (this.musicState.zoneId === 'namek' ? 'namek' : 'wasteland')
          : mode === 'victory'
            ? 'stinger_victory'
            : mode === 'defeat'
              ? 'stinger_defeat'
              : '';

    this.musicState.bpm =
      targetKey === 'lobby' ? 122 :
      targetKey === 'wasteland' ? 168 :
      targetKey === 'namek' ? 174 :
      targetKey === 'stinger_victory' ? 136 :
      targetKey === 'stinger_defeat' ? 92 : 0;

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
    this.musicState.rhythmGain = null;
    this.musicState.leadGain = null;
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
    const stems = this.buffers.music.get(key);
    if (!stems) return;

    const isLoop = key === 'lobby' || key === 'wasteland' || key === 'namek';
    const now = this.ctx.currentTime;
    const startAt = now + 0.025;

    if (key === 'wasteland' || key === 'namek') {
      if (!stems.rhythm || !stems.lead) return; // Wait until BOTH stems decode so they stay phase-locked!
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

      // Start BOTH stems at identical AudioContext timestamp for 0-sample phase drift!
      rSrc.start(startAt);
      lSrc.start(startAt);

      this.musicState.groupGain = groupGain;
      this.musicState.rhythmFilter = rhythmFilter;
      this.musicState.rhythmGain = rhythmGain;
      this.musicState.leadGain = leadGain;
      this.musicState.nodes = [rSrc, lSrc];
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

  observeSimFrame(sim, dt = 0.016, { isAttract = false, localSlot = 0, freeRoam = false } = {}) {
    if (!this.ctx || !sim) return;
    if (this.ctx.state && this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const silentCombat = isAttract || sim.matchOver;

    // 1. Zone Environmental Ambience (Wasteland desert canyon wind vs Planet Namek emerald sea!)
    const ambW = this._ensureLoop('ambienceWasteland', 'zone_wasteland_ambience', 'ambience');
    const ambN = this._ensureLoop('ambienceNamek', 'zone_namek_ambience', 'ambience');
    const ambLevel = sim.matchOver ? 0.05 : isAttract || freeRoam ? 0.78 : 0.34;
    if (ambW) safeParam(ambW.gain.gain, 'setTargetAtTime', sim.zoneId === 'wasteland' ? ambLevel : 0.0001, now, 0.35);
    if (ambN) safeParam(ambN.gain.gain, 'setTargetAtTime', sim.zoneId === 'namek' ? ambLevel : 0.0001, now, 0.35);

    // 2. Continuous Fetal-Heartbeat Ki Aura Loops (checks BOTH fighters!)
    const f0 = sim.fighters[0];
    const f1 = sim.fighters[1];
    const localF = sim.fighters[localSlot] || f0;
    const auraBase = this._ensureLoop('auraBase', 'aura_base_loop', 'sfx', 1400);
    const auraSsj = this._ensureLoop('auraSsj', 'aura_ssj_loop', 'sfx', 2400);

    let baseAuraTarget = 0.0001;
    let ssjAuraTarget = 0.0001;
    let auraCutoff = 1200;
    let sparkChance = 0.0;

    if (!silentCombat && f0 && f1) {
      const anyCharging = f0.state === 'ki_charge' || f1.state === 'ki_charge' || f0.state === 'transform' || f1.state === 'transform';
      const anyAwakened = f0.isAwakened || f1.isAwakened || f0.sparkingMode || f1.sparkingMode;
      const kiRatio = Math.max(f0.ki / Math.max(1, f0.maxKi), f1.ki / Math.max(1, f1.maxKi));
      if (anyCharging) {
        if (anyAwakened) {
          ssjAuraTarget = 0.44;
          baseAuraTarget = 0.14;
          sparkChance = 0.34;
        } else {
          baseAuraTarget = 0.42;
          sparkChance = 0.18;
        }
        auraCutoff = 1400 + kiRatio * 3400;
      } else if (anyAwakened) {
        ssjAuraTarget = 0.14;
        auraCutoff = 1850;
        sparkChance = 0.08;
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

    // 3. 6-DOF Flight Wind & Dragon Dash Jet Stream (velocity + altitude reactive!)
    const fWind = this._ensureLoop('flightWind', 'flight_wind_loop', 'ambience', 900);
    const dDash = this._ensureLoop('dragonDash', 'dragon_dash_loop', 'sfx', 2400);
    if (!silentCombat && localF) {
      const spd = Math.hypot(localF.vel.x, localF.vel.y, localF.vel.z);
      const speed01 = clamp01((spd - 6.0) / 36.0);
      const alt01 = clamp01(localF.pos.y / 110.0);
      if (fWind) {
        safeParam(fWind.gain.gain, 'setTargetAtTime', Math.max(0.0001, speed01 * 0.42 + alt01 * 0.14), now, 0.08);
        if (fWind.filt) safeParam(fWind.filt.frequency, 'setTargetAtTime', 550 + speed01 * 2800 + alt01 * 700, now, 0.08);
      }
      const dashing = localF.state === 'dragon_dash' || (f1 && f1.state === 'dragon_dash');
      if (dDash) {
        safeParam(dDash.gain.gain, 'setTargetAtTime', dashing ? 0.30 : 0.0001, now, 0.06);
      }
    } else {
      if (fWind) safeParam(fWind.gain.gain, 'setTargetAtTime', 0.0001, now, 0.12);
      if (dDash) safeParam(dDash.gain.gain, 'setTargetAtTime', 0.0001, now, 0.08);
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

    // 7. Periodic Zappu! High-Voltage Bio-Lightning Snaps
    this._obs.sparkCooldown = Math.max(0, this._obs.sparkCooldown - dt);
    if (sparkChance > 0 && this._obs.sparkCooldown <= 0 && Math.random() < sparkChance) {
      this._obs.sparkCooldown = 0.16 + Math.random() * 0.24;
      const zKey = Math.random() < 0.5 ? 'electric_zappu_1' : 'electric_zappu_2';
      this.playSfxBuffer(zKey, localF?.pos || null, { intensity: 0.42 });
    }

    // 8. Adaptive Music Intensity Update
    if (this.musicState.mode === 'battle') {
      const heat = clashOn
        ? 1.0
        : (f0?.isAwakened || f1?.isAwakened || f0?.sparkingMode || f1?.sparkingMode)
          ? 0.88
          : freeRoam
            ? 0.22
            : 0.66;
      this.musicState.intensity = heat;
      this.musicState.freeRoam = Boolean(freeRoam);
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
      },
      counters: {
        sfxPlayed: this.telemetry.sfxPlayed,
        voicesPlayed: this.telemetry.voicesPlayed,
        uiPlayed: this.telemetry.uiPlayed,
        stingersPlayed: this.telemetry.stingersPlayed,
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
