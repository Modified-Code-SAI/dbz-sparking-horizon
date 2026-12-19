import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { DBZAudioDirector, BASE_BUS_GAINS, ANNOUNCER_BUS_BASE_GAIN } from '../src/audio/dbzAudioDirector.mjs';
import { AAAProceduralAudioStudio } from '../src/core/aaa_gameplay_physics_audio.mjs';
import { DBZBattleSimulation } from '../src/sim/battleSim.mjs';

function makeAudioParam(init = 0) {
  return {
    value: init,
    history: [],
    setValueAtTime(v, t) { this.value = v; this.history.push(['set', v, t]); },
    linearRampToValueAtTime(v, t) { this.value = v; this.history.push(['lin', v, t]); },
    exponentialRampToValueAtTime(v, t) { this.value = v; this.history.push(['exp', v, t]); },
    setTargetAtTime(v, t) { this.value = v; this.history.push(['target', v, t]); },
    cancelScheduledValues(t) { this.history.push(['cancel', t]); },
  };
}

function createMockAudioContext() {
  let now = 0.0;
  let pannerCreates = 0;
  const startedSources = [];
  const createdFilters = [];
  const createdConvolvers = [];
  const createdDelays = [];
  const makeNode = (extra = {}) => {
    const connections = [];
    return {
      connections,
      connect(dest) { connections.push(dest); return this; },
      disconnect() {},
      ...extra,
    };
  };

  const ctx = {
    get currentTime() { return now; },
    advanceTime(sec) { now += sec; },
    sampleRate: 44100,
    state: 'running',
    destination: makeNode({ name: 'destination' }),
    listener: {
      positionX: makeAudioParam(0), positionY: makeAudioParam(0), positionZ: makeAudioParam(0),
      forwardX: makeAudioParam(0), forwardY: makeAudioParam(0), forwardZ: makeAudioParam(-1),
      upX: makeAudioParam(0), upY: makeAudioParam(1), upZ: makeAudioParam(0),
    },
    resume() { this.state = 'running'; },
    createGain() { return makeNode({ gain: makeAudioParam(1.0) }); },
    createBiquadFilter() {
      const f = makeNode({
        type: 'lowpass',
        frequency: makeAudioParam(1000),
        Q: makeAudioParam(1),
        gain: makeAudioParam(0),
      });
      createdFilters.push(f);
      return f;
    },
    createConvolver() {
      const c = makeNode({ buffer: null, normalize: true });
      createdConvolvers.push(c);
      return c;
    },
    createDelay(maxDelayTime = 1.0) {
      const d = makeNode({ maxDelayTime, delayTime: makeAudioParam(0) });
      createdDelays.push(d);
      return d;
    },
    createDynamicsCompressor() {
      return makeNode({
        threshold: makeAudioParam(-10), knee: makeAudioParam(12), ratio: makeAudioParam(8),
        attack: makeAudioParam(0.003), release: makeAudioParam(0.18),
      });
    },
    createWaveShaper() { return makeNode({ curve: null, oversample: 'none' }); },
    createStereoPanner() { return makeNode({ pan: makeAudioParam(0) }); },
    createPanner() {
      pannerCreates++;
      return makeNode({
        panningModel: 'HRTF', distanceModel: 'inverse', refDistance: 1, maxDistance: 100, rolloffFactor: 1,
        positionX: makeAudioParam(0), positionY: makeAudioParam(0), positionZ: makeAudioParam(0),
      });
    },
    createBuffer(ch, len, sr) {
      const chans = Array.from({ length: ch }, () => new Float32Array(len));
      return { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: (i) => chans[i] };
    },
    createBufferSource() {
      const src = makeNode({
        buffer: null,
        loop: false,
        playbackRate: makeAudioParam(1.0),
        onended: null,
        startedAt: null,
        stoppedAt: null,
        start(t = now) { this.startedAt = t; startedSources.push(this); },
        stop(t = now) { this.stoppedAt = t; },
      });
      return src;
    },
    async decodeAudioData() {
      return { duration: 0.65, sampleRate: 44100, numberOfChannels: 2 };
    },
    get pannerCreates() { return pannerCreates; },
    get startedSources() { return startedSources; },
    get createdFilters() { return createdFilters; },
    get createdConvolvers() { return createdConvolvers; },
    get createdDelays() { return createdDelays; },
  };
  return ctx;
}

const MANIFEST_PATH = path.resolve('assets/audio/manifest.json');
const MANIFEST = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));

test('1. Audio manifest indexes 108+ SFX/ambience, 8 music suites/stingers, and 160+ voice cues all valid OggS on disk', () => {
  assert.equal(MANIFEST.version, 2);
  const sfxKeys = Object.keys(MANIFEST.sfx);
  assert.ok(sfxKeys.length >= 108, `Expected >= 108 SFX assets, got ${sfxKeys.length}`);

  const requiredNewSfx = [
    'melee_hit_jab_1', 'melee_hit_jab_2', 'melee_hit_jab_3',
    'melee_hit_heavy_1', 'melee_hit_heavy_2', 'melee_hit_heavy_3',
    'ki_blast_fire_1', 'ki_blast_fire_2', 'ki_blast_fire_3',
    'explosion_large_1', 'explosion_large_2', 'explosion_large_3',
    'melee_clash_hit_1', 'melee_clash_hit_2', 'melee_clash_hit_3',
    'dragon_pursuit_launch', 'melee_clash_lock', 'melee_clash_loop', 'melee_clash_cataclysm',
    'sonic_sway_whoosh', 'ki_reflect_ping', 'grab_lock', 'piccolo_arm_stretch',
    'throw_launch', 'revenge_counter_burst', 'terrain_skid_loop', 'terrain_skid',
    'wall_slam_crater', 'ukemi_snap', 'projectile_whizby_ki', 'projectile_whizby_beam',
    'negative_space_vacuum',
    // v16.0 zone ambiences, stage hazards, Dragon Balls, counterplay & Raid Boss cues
    'zone_tournament_ambience', 'zone_time_chamber_ambience',
    'hazard_lava_geyser', 'hazard_rockslide', 'hazard_gravity_pulse',
    'dragon_ball_pickup', 'shenron_surge',
    'super_perception_parry', 'z_burst_flank',
    'boss_phase_shift', 'boss_stagger_break',
  ];
  for (const k of requiredNewSfx) {
    assert.ok(MANIFEST.sfx[k], `Missing required SFX key in manifest: ${k}`);
  }

  const voiceSpeakers = Object.keys(MANIFEST.voices);
  assert.deepEqual(voiceSpeakers.sort(), ['announcer', 'cell', 'frieza', 'gohan', 'goku', 'piccolo', 'trunks', 'vegeta']);

  const totalVoiceCues = Object.values(MANIFEST.voices).reduce((sum, v) => sum + Object.keys(v).length, 0);
  assert.ok(totalVoiceCues >= 160, `Expected >= 160 unified voice cues, got ${totalVoiceCues}`);

  const requiredWarriorCues = [
    'select', 'intro_rival', 'kiai_1', 'kiai_2', 'kiai_3', 'kiai_4', 'heavy_smash',
    'vanish', 'pursuit', 'melee_clash', 'sway', 'deflect', 'throw', 'revenge_counter',
    'ukemi', 'special', 'beam_charge', 'beam_fire', 'awaken', 'hit_1', 'hit_2', 'hit_3',
    'low_hp', 'ko', 'victory',
  ];
  for (const spk of ['goku', 'vegeta', 'piccolo', 'frieza', 'trunks', 'gohan']) {
    for (const cue of requiredWarriorCues) {
      assert.ok(MANIFEST.voices[spk][cue], `Missing required voice cue ${spk}/${cue}`);
    }
  }
  assert.ok(MANIFEST.voices.vegeta.beam_charge_ssj);
  assert.ok(MANIFEST.voices.vegeta.beam_fire_ssj);
  assert.ok(MANIFEST.voices.cell.sparking_mode, 'Missing v18 Perfect Cell sparking_mode clip');
  assert.ok(MANIFEST.voices.cell.transform_tier2, 'Missing v18 Perfect Cell transform_tier2 clip');
  assert.ok(Object.keys(MANIFEST.voices.cell).length >= 32, 'Expected >= 32 Perfect Cell voice cues');
  for (const ac of ['fight', 'beam_clash', 'melee_clash', 'guard_crush', 'counter', 'ko', 'victory', 'defeat']) {
    assert.ok(MANIFEST.voices.announcer[ac], `Missing required announcer cue ${ac}`);
  }

  const allPaths = [
    ...Object.values(MANIFEST.sfx),
    ...Object.values(MANIFEST.music).flatMap((m) => Object.values(m.tracks)),
    ...Object.values(MANIFEST.voices).flatMap((v) => Object.values(v)),
  ];
  assert.ok(allPaths.length >= 205, `Expected >= 205 total audio files, got ${allPaths.length}`);

  for (const rel of allPaths) {
    const abs = path.resolve(rel.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(abs), `Missing manifest audio file: ${rel}`);
    const stat = fs.statSync(abs);
    assert.ok(stat.size > 512, `Audio file too small (${stat.size} B): ${rel}`);
    const fd = fs.openSync(abs, 'r');
    const hdr = Buffer.alloc(4);
    fs.readSync(fd, hdr, 0, 4, 0);
    fs.closeSync(fd);
    assert.equal(hdr.toString('ascii'), 'OggS', `Invalid OggS header in ${rel}`);
  }
});

test('2. Character-distinct SFX resolution, non-repeating round-robin variants, anti-fatigue EQ, negative-space ducking, and 0 leaked transient panners over 600 events', () => {
  const ctx = createMockAudioContext();
  const audio = new AAAProceduralAudioStudio();
  audio.unlock(ctx);
  audio.director.registerMockBuffers(MANIFEST);

  // Verify character-specific beam, special & melee resolution
  assert.equal(audio.director.resolveSfxKey('beam_charge', { fighterId: 'goku' }), 'beam_charge_kamehameha');
  assert.equal(audio.director.resolveSfxKey('beam_charge', { fighterId: 'vegeta' }), 'beam_charge_galick');
  assert.equal(audio.director.resolveSfxKey('beam_charge', { fighterId: 'piccolo' }), 'beam_charge_makankosappo');
  assert.equal(audio.director.resolveSfxKey('beam_charge', { fighterId: 'frieza' }), 'beam_charge_deathwave');
  assert.equal(audio.director.resolveSfxKey('special_fired', { fighterId: 'vegeta' }), 'special_big_bang');
  assert.equal(audio.director.resolveSfxKey('special_fired', { fighterId: 'piccolo' }), 'special_hellzone_scatter');
  assert.equal(audio.director.resolveSfxKey('special_fired', { fighterId: 'frieza' }), 'special_death_ball');
  assert.equal(audio.director.resolveSfxKey('melee_hit_light', { comboStep: 1 }), 'melee_hit_jab');
  assert.equal(audio.director.resolveSfxKey('melee_hit_light', { comboStep: 2 }), 'melee_hit_cross');
  assert.equal(audio.director.resolveSfxKey('melee_hit_light', { comboStep: 3 }), 'melee_hit_kick');
  assert.equal(audio.director.resolveSfxKey('melee_hit_light', { comboStep: 4 }), 'melee_hit_flurry');
  assert.equal(audio.director.resolveSfxKey('dragon_pursuit_start'), 'dragon_pursuit_launch');
  assert.equal(audio.director.resolveSfxKey('melee_clash_started'), 'melee_clash_lock');
  assert.equal(audio.director.resolveSfxKey('melee_clash_exchange'), 'melee_clash_hit');
  assert.equal(audio.director.resolveSfxKey('melee_clash_resolved'), 'melee_clash_cataclysm');
  assert.equal(audio.director.resolveSfxKey('sonic_sway_evade'), 'sonic_sway_whoosh');
  assert.equal(audio.director.resolveSfxKey('ki_reflected'), 'ki_reflect_ping');
  assert.equal(audio.director.resolveSfxKey('grab_connected'), 'grab_lock');
  assert.equal(audio.director.resolveSfxKey('throw_launched'), 'throw_launch');
  assert.equal(audio.director.resolveSfxKey('revenge_counter'), 'revenge_counter_burst');
  assert.equal(audio.director.resolveSfxKey('wall_slam'), 'wall_slam_crater');
  assert.equal(audio.director.resolveSfxKey('ukemi_recovery'), 'ukemi_snap');
  // v16.0 combat counterplay, stage hazards, Dragon Balls & Raid Boss event mappings
  assert.equal(audio.director.resolveSfxKey('super_perception_parry'), 'super_perception_parry');
  assert.equal(audio.director.resolveSfxKey('z_burst_flank'), 'z_burst_flank');
  assert.equal(audio.director.resolveSfxKey('hazard_lava_geyser'), 'hazard_lava_geyser');
  assert.equal(audio.director.resolveSfxKey('hazard_rockslide'), 'hazard_rockslide');
  assert.equal(audio.director.resolveSfxKey('hazard_gravity_pulse'), 'hazard_gravity_pulse');
  assert.equal(audio.director.resolveSfxKey('dragon_ball_pickup'), 'dragon_ball_pickup');
  assert.equal(audio.director.resolveSfxKey('shenron_surge'), 'shenron_surge');
  assert.equal(audio.director.resolveSfxKey('boss_phase_shift'), 'boss_phase_shift');
  assert.equal(audio.director.resolveSfxKey('boss_stagger_break'), 'boss_stagger_break');

  // Verify non-repeating round-robin variants across all 5 sets
  for (const baseKey of ['melee_hit_jab', 'melee_hit_heavy', 'ki_blast_fire', 'explosion_large', 'melee_clash_hit']) {
    let prev = '';
    const seen = new Set();
    for (let i = 0; i < 36; i++) {
      audio.director.playSfxBuffer(baseKey, { x: 2, y: 5, z: -2 }, { intensity: 0.9 });
      const played = audio.director.telemetry.lastSfxKey;
      assert.ok(played.startsWith(`${baseKey}_`), `Expected round-robin variant of ${baseKey}, got ${played}`);
      assert.notEqual(played, prev, `Round-robin MUST NOT repeat ${played} consecutively!`);
      prev = played;
      seen.add(played);
    }
    assert.equal(seen.size, 3, `Expected all 3 variants of ${baseKey} to play, saw ${[...seen].join(', ')}`);
  }

  // Verify anti-fatigue peaking EQ filter created with gain in [-1.8, +1.8] dB and freq in [1400, 3200] Hz
  // (excluding the dedicated announcer Arena PA horn presence filter)
  const announcerPresence = audio.director.buses.announcer?.presenceFilter;
  const peakingFilters = ctx.createdFilters.filter((f) => f.type === 'peaking' && f !== announcerPresence);
  assert.ok(peakingFilters.length >= 30, 'Expected peaking anti-fatigue filters on combat SFX');
  for (const pf of peakingFilters) {
    assert.ok(pf.frequency.value >= 1400 && pf.frequency.value <= 3200, `EQ freq out of range: ${pf.frequency.value}`);
    assert.ok(pf.gain.value >= -1.81 && pf.gain.value <= 1.81, `EQ gain out of range: ${pf.gain.value}`);
  }

  // Set custom user volume, then trigger negative-space cataclysms -> userGain MUST remain preserved!
  audio.setVolumes({ master: 0.75, music: 0.60, sfx: 0.80, voice: 0.90 });
  const expectedMusicUserGain = BASE_BUS_GAINS.music * 0.60;
  assert.ok(Math.abs(audio.director.buses.music.userGain.gain.value - expectedMusicUserGain) < 1e-6);

  const ducksBefore = audio.getAudioTelemetry().counters.negativeSpaceDucks;
  audio.playDBZEvent('guard_crush', { x: 4, y: 12, z: -2 }, { intensity: 1.1 });
  audio.playDBZEvent('beam_clash_cataclysm', { x: 0, y: 20, z: 0 }, { intensity: 1.2 });
  audio.playDBZEvent('melee_clash_cataclysm', { x: 2, y: 15, z: 1 }, { intensity: 1.15 });
  audio.playDBZEvent('explosion_large', { x: -3, y: 8, z: 4 }, { intensity: 1.12 });
  assert.ok(
    audio.getAudioTelemetry().counters.negativeSpaceDucks >= ducksBefore + 4,
    'Expected automatic negative-space ducks on cataclysm keys'
  );
  assert.ok(
    audio.getAudioTelemetry().last.recentSfx.includes('negative_space_vacuum'),
    'Expected negative_space_vacuum layer triggered on cataclysm impacts'
  );
  assert.ok(
    Math.abs(audio.director.buses.music.userGain.gain.value - expectedMusicUserGain) < 1e-6,
    'Background ducking must NEVER overwrite user music volume!'
  );

  // Fire 600 spatialized transient SFX events and verify strictly 16 pooled PannerNodes allocated (0 leaks!)
  const kinds = [
    'melee_whiff', 'melee_hit_light', 'melee_hit_heavy', 'guard_block', 'guard_crush',
    'z_vanish', 'ki_blast_fire', 'ki_deflect', 'ki_hit_explode', 'death_beam_fire',
    'rock_chip', 'rock_shatter', 'ground_bounce', 'dragon_dash_start', 'water_splash_heavy',
    'dragon_pursuit_launch', 'melee_clash_lock', 'melee_clash_hit', 'sonic_sway_whoosh',
    'ki_reflect_ping', 'grab_lock', 'piccolo_arm_stretch', 'throw_launch',
    'revenge_counter_burst', 'terrain_skid', 'wall_slam_crater', 'ukemi_snap',
  ];
  for (let i = 0; i < 600; i++) {
    audio.playDBZEvent(kinds[i % kinds.length], { x: i % 20, y: 10, z: -i % 15 }, { comboStep: (i % 4) + 1, chain: (i % 4) + 1 });
  }
  const tel = audio.getAudioTelemetry();
  assert.equal(ctx.pannerCreates, 16, `Expected strictly 16 pooled PannerNodes before loop init, got ${ctx.pannerCreates}`);
  assert.equal(tel.pannerPool.totalAllocated, 16, `Expected pannerPool.totalAllocated === 16, got ${tel.pannerPool.totalAllocated}`);
  assert.equal(tel.pannerPool.leaked, 0, 'Must have 0 leaked panner nodes');
  assert.ok(tel.counters.sfxPlayed >= 600);
});

test('3. Monophonic per-slot voice priority interruption, new cues, kiai_1..4/hit_1..3 pools, and Base vs SSJ Vegeta', () => {
  const ctx = createMockAudioContext();
  const dir = new DBZAudioDirector();
  dir.attachContext(ctx);
  dir.registerMockBuffers(MANIFEST);
  dir.setVoiceChatterLevel('classic');

  // Base Vegeta: Galick Gun!
  assert.equal(dir.playVoice('slot0', 'vegeta', 'beam_charge', { isAwakened: false }), true);
  assert.equal(dir.telemetry.lastVoiceKey, 'vegeta/beam_charge');

  // Low-priority kiai MUST NOT interrupt beam_charge (84)
  assert.equal(dir.playVoice('slot0', 'vegeta', 'kiai'), false);
  assert.equal(dir.telemetry.lastVoiceKey, 'vegeta/beam_charge');

  // Taking a hit MUST interrupt beam_charge!
  assert.equal(dir.playVoice('slot0', 'vegeta', 'hit'), true);
  assert.ok(dir.telemetry.lastVoiceKey.startsWith('vegeta/hit_'));

  // Revenge Counter (90) interrupts hit (65) and melee_clash (89)
  ctx.advanceTime(1.1);
  assert.equal(dir.playVoice('slot0', 'vegeta', 'melee_clash'), true);
  assert.equal(dir.telemetry.lastVoiceKey, 'vegeta/melee_clash');
  assert.equal(dir.playVoice('slot0', 'vegeta', 'revenge_counter'), true);
  assert.equal(dir.telemetry.lastVoiceKey, 'vegeta/revenge_counter');

  // Announcer new cues ("Dragon Rush!", "Counter!")
  assert.equal(dir.playVoice('announcer', 'announcer', 'counter'), true);
  assert.equal(dir.telemetry.lastVoiceKey, 'announcer/counter');
  assert.equal(dir.playVoice('announcer', 'announcer', 'melee_clash'), true);
  assert.equal(dir.telemetry.lastVoiceKey, 'announcer/melee_clash');

  // Awakened Super Saiyan Vegeta: Final... FLASH!
  ctx.advanceTime(1.2);
  assert.equal(dir.playVoice('slot0', 'vegeta', 'beam_charge', { isAwakened: true }), true);
  assert.equal(dir.telemetry.lastVoiceKey, 'vegeta/beam_charge_ssj');
  assert.equal(dir.playVoice('slot0', 'vegeta', 'beam_fire', { isAwakened: true }), true);
  assert.equal(dir.telemetry.lastVoiceKey, 'vegeta/beam_fire_ssj');

  // Low-priority kiai MUST NOT interrupt awaken (92)
  ctx.advanceTime(1.2);
  assert.equal(dir.playVoice('slot1', 'goku', 'awaken'), true);
  assert.equal(dir.playVoice('slot1', 'goku', 'kiai'), false);
  assert.equal(dir.telemetry.lastVoiceKey, 'goku/awaken');

  // K.O. (100) interrupts anything immediately
  assert.equal(dir.playVoice('slot1', 'goku', 'ko'), true);
  assert.equal(dir.telemetry.lastVoiceKey, 'goku/ko');

  // Verify kiai_1..4 and hit_1..3 pools are non-repeating and draw from expanded pools
  ctx.advanceTime(2.0);
  const seenKiai = new Set();
  let prevKiai = '';
  for (let i = 0; i < 40; i++) {
    ctx.advanceTime(0.8);
    assert.equal(dir.playVoice('slot1', 'goku', 'kiai'), true);
    assert.notEqual(dir.telemetry.lastVoiceKey, prevKiai);
    prevKiai = dir.telemetry.lastVoiceKey;
    seenKiai.add(prevKiai);
  }
  assert.ok(seenKiai.has('goku/kiai_4'), `Expected goku/kiai_4 in kiai pool, saw ${[...seenKiai].join(', ')}`);

  const seenHit = new Set();
  let prevHit = '';
  for (let i = 0; i < 30; i++) {
    ctx.advanceTime(0.8);
    assert.equal(dir.playVoice('slot1', 'piccolo', 'hit'), true);
    assert.notEqual(dir.telemetry.lastVoiceKey, prevHit);
    prevHit = dir.telemetry.lastVoiceKey;
    seenHit.add(prevHit);
  }
  assert.ok(seenHit.has('piccolo/hit_3'), `Expected piccolo/hit_3 in hit pool, saw ${[...seenHit].join(', ')}`);
});

test('4. Distant rival (80m) 3D spatial loop isolation, melee_clash_loop, and 3D Doppler projectile/beam whiz-by', () => {
  const ctx = createMockAudioContext();
  const audio = new AAAProceduralAudioStudio();
  audio.unlock(ctx);
  audio.director.registerMockBuffers(MANIFEST);

  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 901 });
  // Fighter 0 idle at origin; Fighter 1 charging Ki 80m away on +X axis!
  sim.fighters[0].pos = { x: 0, y: 10, z: 0 };
  sim.fighters[0].state = 'idle';
  sim.fighters[0].isAwakened = false;
  sim.fighters[0].sparkingMode = false;

  sim.fighters[1].pos = { x: 80, y: 10, z: 0 };
  sim.fighters[1].state = 'ki_charge';
  sim.fighters[1].isAwakened = false;

  audio.updateContinuousCombatLoops(sim, 1 / 60, { isAttract: false, localSlot: 0, freeRoam: false });

  const f0Loops = audio.director._fighterLoops[0];
  const f1Loops = audio.director._fighterLoops[1];
  assert.ok(f0Loops.auraBase && f1Loops.auraBase, 'Per-fighter auraBase loop rigs must exist');
  assert.equal(f1Loops.auraBase.panner.panningModel, 'HRTF');
  assert.equal(f1Loops.auraBase.panner.refDistance, 4.2);
  assert.equal(f1Loops.auraBase.panner.maxDistance, 135);
  assert.equal(f1Loops.auraBase.panner.rolloffFactor, 1.15);
  assert.equal(f1Loops.auraBase.panner.positionX.value, 80, 'Fighter 1 auraBase panner must track x=80');
  assert.ok(f1Loops.auraBase.gain.gain.value >= 0.35, `Fighter 1 auraBase gain must be active, got ${f1Loops.auraBase.gain.gain.value}`);
  assert.ok(f0Loops.auraBase.gain.gain.value <= 0.001, `Fighter 0 auraBase gain must stay <= 0.001 while idle, got ${f0Loops.auraBase.gain.gain.value}`);
  assert.ok(f0Loops.auraSsj.gain.gain.value <= 0.001, `Fighter 0 auraSsj gain must stay <= 0.001 while idle, got ${f0Loops.auraSsj.gain.gain.value}`);

  // Fighter 1 terrain skid loop isolated at x=80
  sim.fighters[1].state = 'ground_skid';
  audio.updateContinuousCombatLoops(sim, 1 / 60, { isAttract: false, localSlot: 0, freeRoam: false });
  assert.equal(f1Loops.terrainSkid.panner.positionX.value, 80);
  assert.ok(f1Loops.terrainSkid.gain.gain.value >= 0.25);
  assert.ok(f0Loops.terrainSkid.gain.gain.value <= 0.001);

  // Dragon Rush Melee Clash loop & mash pulse
  sim.meleeClash = {
    clash: { active: true, point3D: { x: 10, y: 12, z: 0 }, balance01: 0.72, mashPowerA: 1, mashPowerB: 0 },
  };
  audio.updateContinuousCombatLoops(sim, 1 / 60, { isAttract: false, localSlot: 0, freeRoam: false });
  assert.ok(audio.director._loops.meleeClash, 'meleeClash loop rig must be created');
  assert.ok(audio.director._loops.meleeClash.gain.gain.value >= 0.35, 'meleeClash loop must be active');
  assert.ok(
    audio.getAudioTelemetry().last.recentSfx.some((k) => k.startsWith('melee_clash_hit')),
    'Melee clash mash must trigger melee_clash_hit'
  );
  sim.meleeClash.clash.active = false;

  // 3D Doppler Projectile Whiz-By (fires ONCE per opposing projectile within 4.5m)
  const whizBefore = audio.getAudioTelemetry().counters.whizbyPlayed;
  sim.kiProjectiles.push({
    id: 'opp_ki_42',
    ownerSlot: 1,
    kind: 'ki_orb',
    pos: { x: 2.5, y: 11.0, z: 1.0 },
    vel: { x: -45, y: 0, z: 0 },
  });
  audio.updateContinuousCombatLoops(sim, 1 / 60, { isAttract: false, localSlot: 0, freeRoam: false });
  assert.equal(audio.getAudioTelemetry().counters.whizbyPlayed, whizBefore + 1);
  assert.equal(audio.getAudioTelemetry().last.sfx, 'projectile_whizby_ki');

  // Verify Doppler pitch sweep scheduled on the started BufferSource
  const whizSrc = ctx.startedSources[ctx.startedSources.length - 1];
  assert.ok(
    whizSrc.playbackRate.history.some((e) => e[0] === 'exp'),
    'Doppler whiz-by must schedule exponential pitch sweep on playbackRate'
  );

  // Calling observeSimFrame again with same projectile ID MUST NOT re-trigger!
  audio.updateContinuousCombatLoops(sim, 1 / 60, { isAttract: false, localSlot: 0, freeRoam: false });
  assert.equal(audio.getAudioTelemetry().counters.whizbyPlayed, whizBefore + 1);

  // Opposing Super Beam grazing within 4.5m triggers projectile_whizby_beam ONCE!
  sim.beamClash.beams.push({
    id: 'opp_beam_7',
    ownerSlot: 1,
    origin: { x: 30, y: 11.1, z: 2.0 },
    dir: { x: -1, y: 0, z: 0 },
    length: 50,
  });
  audio.updateContinuousCombatLoops(sim, 1 / 60, { isAttract: false, localSlot: 0, freeRoam: false });
  assert.equal(audio.getAudioTelemetry().counters.whizbyPlayed, whizBefore + 2);
  assert.equal(audio.getAudioTelemetry().last.sfx, 'projectile_whizby_beam');
  audio.updateContinuousCombatLoops(sim, 1 / 60, { isAttract: false, localSlot: 0, freeRoam: false });
  assert.equal(audio.getAudioTelemetry().counters.whizbyPlayed, whizBefore + 2);

  // Transient pannerPool count remains strictly 16 with 0 leaks even with fixed 3D fighter loop panners active!
  const tel = audio.getAudioTelemetry();
  assert.equal(tel.pannerPool.totalAllocated, 16);
  assert.equal(tel.pannerPool.leaked, 0);
  assert.equal(tel.pannerPool.fixedLoopPanners, 8);
});

test('5. Adaptive music state machine (122/168/174 BPM phase-locked stems) and read-only sim state observer', () => {
  const ctx = createMockAudioContext();
  const audio = new AAAProceduralAudioStudio();
  audio.unlock(ctx);
  audio.director.registerMockBuffers(MANIFEST);

  // Lobby 122 BPM
  audio.setMusicState('lobby', { zoneId: 'wasteland' });
  let tel = audio.getAudioTelemetry();
  assert.equal(tel.music.mode, 'lobby');
  assert.equal(tel.music.bpm, 122);
  assert.equal(tel.music.activeSources, 1);

  // Gizard Wasteland 168 BPM (4 synchronized beat-locked vertical stems started at exact same timestamp!)
  audio.setMusicState('battle', { zoneId: 'wasteland', freeRoam: false });
  tel = audio.getAudioTelemetry();
  assert.equal(tel.music.bpm, 168);
  assert.equal(tel.music.activeSources, 4);
  const lastFour = ctx.startedSources.slice(-4);
  assert.ok(lastFour.every((s) => s.startedAt === lastFour[0].startedAt), 'All 4 vertical battle stems must start at identical sample timestamp');

  // Planet Namek 174 BPM
  audio.setMusicState('battle', { zoneId: 'namek', freeRoam: false });
  assert.equal(audio.getAudioTelemetry().music.bpm, 174);

  // Read-only sim observer triggers heavy charge coil + frame-26 Guard-Crush glint + clash mash pulse
  const sim = new DBZBattleSimulation({ zoneId: 'namek', fighter0: 'goku', fighter1: 'frieza', seed: 404 });
  const snapBefore = JSON.stringify(sim.exportSnapshot());

  sim.fighters[0].heavyChargeTicks = 1;
  audio.updateContinuousCombatLoops(sim, 1 / 60, { isAttract: false, localSlot: 0, freeRoam: false });
  assert.equal(audio.getAudioTelemetry().last.sfx, 'heavy_charge_coil');

  sim.fighters[0].heavyChargeTicks = 26;
  audio.updateContinuousCombatLoops(sim, 1 / 60, { isAttract: false, localSlot: 0, freeRoam: false });
  assert.equal(audio.getAudioTelemetry().last.sfx, 'heavy_charge_glint');

  // Reset heavyChargeTicks and confirm sim export snapshot wasn't mutated by observer
  sim.fighters[0].heavyChargeTicks = 0;
  assert.equal(JSON.stringify(sim.exportSnapshot()), snapBefore);

  // Beam clash mash pulse + climax lead gain = 1.0
  sim.setupBeamClashScenario(45.0);
  sim.beamClash.clash.mashPowerA = 1;
  audio.updateContinuousCombatLoops(sim, 1 / 60, { isAttract: false, localSlot: 0, freeRoam: false });
  assert.ok(audio.getAudioTelemetry().last.recentSfx.includes('beam_clash_mash'));
  assert.equal(audio.director.musicState.leadGain.gain.value, 1.0);

  // Match Over -> Victory fanfare 136 BPM
  audio.triggerMatchOver({ winnerSlot: 0, loserSlot: 1, loserFighterId: 'frieza', localWon: true });
  assert.equal(audio.getAudioTelemetry().music.mode, 'silent');
  audio.triggerMatchResultFanfare({ winnerSlot: 0, winnerFighterId: 'goku', localWon: true });
  assert.equal(audio.getAudioTelemetry().music.mode, 'victory');
  assert.equal(audio.getAudioTelemetry().music.bpm, 136);
});

test('6. v16 rebalanced 5-bus mix, voices high-shelf de-harsh filter, 4-zone ambience switching, and lazy speaker streaming', async () => {
  const ctx = createMockAudioContext();
  const dir = new DBZAudioDirector();
  dir.attachContext(ctx);

  // 1. Rebalanced BASE_BUS_GAINS & default userVolumes.voice === 0.78
  assert.deepEqual(BASE_BUS_GAINS, {
    sfx: 0.92,
    voices: 0.72,
    music: 0.54,
    ambience: 0.44,
    ui: 0.60,
  });
  assert.equal(dir.userVolumes.voice, 0.78);
  assert.ok(Math.abs(dir.buses.voices.userGain.gain.value - (0.72 * 0.78)) < 1e-6);

  // 2. Gentle high-shelf de-harsh filter (-2.5 dB @ 5.2 kHz) wired on voices bus
  const deharsh = dir.buses.voices.deharshFilter;
  assert.ok(deharsh, 'voices bus must include a high-shelf de-harsh BiquadFilter');
  assert.equal(deharsh.type, 'highshelf');
  assert.equal(deharsh.frequency.value, 5200);
  assert.equal(deharsh.gain.value, -2.5);

  // 3. 4-zone ambience switching (wasteland / namek / tournament / time_chamber)
  dir.registerMockBuffers(MANIFEST, { lazySpeakers: ['piccolo', 'frieza', 'trunks', 'gohan'] });
  const zones = [
    ['wasteland', 'ambienceWasteland'],
    ['namek', 'ambienceNamek'],
    ['tournament', 'ambienceTournament'],
    ['time_chamber', 'ambienceTimeChamber'],
  ];
  for (const [zId, slot] of zones) {
    assert.equal(dir.setZoneAmbience(zId, { level: 0.52 }), zId);
    assert.equal(dir.activeAmbienceZone, zId);
    assert.ok(dir._loops[slot], `Expected loop rig created for ${zId}`);
    assert.ok(Math.abs(dir._loops[slot].gain.gain.value - 0.52) < 1e-6);
    for (const [otherId, otherSlot] of zones) {
      if (otherId !== zId && dir._loops[otherSlot]) {
        assert.ok(dir._loops[otherSlot].gain.gain.value <= 0.001, `${otherId} ambience should fade down when ${zId} is active`);
      }
    }
  }

  // Verify observeSimFrame routes tournament & time_chamber zones seamlessly
  const simT = new DBZBattleSimulation({ zoneId: 'tournament', fighter0: 'goku', fighter1: 'vegeta', seed: 1601 });
  dir.observeSimFrame(simT, 1 / 60, { isAttract: false, localSlot: 0, freeRoam: false });
  assert.equal(dir.activeAmbienceZone, 'tournament');
  assert.ok(dir._loops.ambienceTournament.gain.gain.value >= 0.30);

  const simC = new DBZBattleSimulation({ zoneId: 'time_chamber', fighter0: 'trunks', fighter1: 'gohan', seed: 1602 });
  dir.observeSimFrame(simC, 1 / 60, { isAttract: false, localSlot: 0, freeRoam: false });
  assert.equal(dir.activeAmbienceZone, 'time_chamber');
  assert.ok(dir._loops.ambienceTimeChamber.gain.gain.value >= 0.30);

  // 4. Lazy voice streaming via ensureSpeakerLoaded() & priority loadManifest()
  assert.equal(dir.buffers.voices.has('goku/select'), true);
  assert.equal(dir.buffers.voices.has('piccolo/special'), false);

  const fetchedUrls = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    fetchedUrls.push(String(url));
    return { ok: true, arrayBuffer: async () => new ArrayBuffer(16) };
  };
  try {
    const okPiccolo = await dir.ensureSpeakerLoaded('piccolo');
    assert.equal(okPiccolo, true);
    assert.equal(dir.buffers.voices.has('piccolo/special'), true);
    assert.equal(dir.playVoice('slot1', 'piccolo', 'special'), true);
    assert.equal(dir.telemetry.lastVoiceKey, 'piccolo/special');

    const countAfterFirst = fetchedUrls.length;
    assert.ok(countAfterFirst >= 25, `Expected Piccolo's 25 cues streamed, got ${countAfterFirst}`);
    // Second call is an instant cached no-op (zero extra fetches)
    assert.equal(await dir.ensureSpeakerLoaded('piccolo'), true);
    assert.equal(fetchedUrls.length, countAfterFirst);

    // Priority loadManifest decodes UI, core SFX, active zone, and active 2 fighters + announcer first
    const ctx2 = createMockAudioContext();
    const dir2 = new DBZAudioDirector();
    dir2.attachContext(ctx2);
    fetchedUrls.length = 0;
    const loaded = await dir2.loadManifest(MANIFEST, {
      priorityZone: 'tournament',
      prioritySpeakers: ['trunks', 'gohan'],
      backgroundStream: false,
    });
    assert.equal(loaded, true);
    assert.equal(dir2.manifestLoaded, true);
    assert.equal(dir2.buffers.sfx.has('ui_confirm'), true);
    assert.equal(dir2.buffers.sfx.has('zone_tournament_ambience'), true);
    assert.equal(dir2.buffers.sfx.has('zone_time_chamber_ambience'), false, 'Non-active zone ambience deferred from priority batch');
    assert.equal(dir2.buffers.voices.has('trunks/select'), true);
    assert.equal(dir2.buffers.voices.has('gohan/select'), true);
    assert.equal(dir2.buffers.voices.has('announcer/fight'), true);
    assert.equal(dir2.buffers.voices.has('frieza/select'), false, 'Inactive fighter voice bank deferred from priority batch');

    // On-demand streaming loads Frieza & Time Chamber cleanly when needed
    assert.equal(await dir2.ensureSpeakerLoaded('frieza'), true);
    assert.equal(dir2.buffers.voices.has('frieza/select'), true);
    assert.equal(await dir2.ensureZoneLoaded('time_chamber'), true);
    assert.equal(dir2.buffers.sfx.has('zone_time_chamber_ambience'), true);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('7. v18.0 Dedicated Boxing-Arena PA Announcer Bus (165Hz HP, +4dB @ 2250Hz horn, 35ms pre-delay, 2.1s stereo stadium IR, no deharsh dulling)', () => {
  const ctx = createMockAudioContext();
  const dir = new DBZAudioDirector();
  dir.attachContext(ctx);
  dir.registerMockBuffers(MANIFEST);

  const ann = dir.buses.announcer;
  assert.ok(ann, 'Dedicated buses.announcer PA bus must exist separately from buses.voices');
  assert.notEqual(ann.input, dir.buses.voices.input, 'Announcer bus input must be isolated from fighter voices bus');

  // No stacked -2.5 dB @ 5.2 kHz dulling filter on announcer (kept exclusively on fighter voices!)
  assert.equal(ann.deharshFilter, null, 'Announcer bus must NOT carry the -2.5 dB @ 5.2 kHz fighter de-harsh filter');
  assert.ok(dir.buses.voices.deharshFilter, 'Fighter voices bus must retain gentle de-harsh filter');

  // Verify exact Stadium PA DSP chain parameters
  assert.equal(ann.highpassFilter.type, 'highpass');
  assert.equal(ann.highpassFilter.frequency.value, 165);

  assert.equal(ann.presenceFilter.type, 'peaking');
  assert.equal(ann.presenceFilter.frequency.value, 2250);
  assert.equal(ann.presenceFilter.Q.value, 1.35);
  assert.equal(ann.presenceFilter.gain.value, 4.0);

  assert.ok(ann.saturator && ann.saturator.curve instanceof Float32Array && ann.saturator.curve.length === 256);
  assert.ok(ann.compressor, 'Announcer bus must have broadcast DynamicsCompressorNode');

  assert.ok(Math.abs(ann.dryGain.gain.value - 0.78) < 1e-6, 'Parallel dry gain must be 0.78');
  assert.ok(ann.preDelay, 'Stadium wet path must have a pre-delay DelayNode');
  assert.ok(Math.abs(ann.preDelay.delayTime.value - 0.035) < 1e-6, 'Pre-delay must be 35 ms (0.035 s)');

  assert.ok(ann.arenaConvolver && ann.arenaConvolver.buffer, 'Stadium Arena Hall ConvolverNode must have stereo IR buffer');
  assert.equal(ann.arenaConvolver.buffer.numberOfChannels, 2, 'Stadium IR must be stereo');
  assert.ok(Math.abs(ann.arenaConvolver.buffer.duration - 2.1) < 0.02, `Stadium IR duration must be ~2.1 s, got ${ann.arenaConvolver.buffer.duration}`);
  // Verify IR has non-zero early reflections and decays over time
  const ch0 = ann.arenaConvolver.buffer.getChannelData(0);
  let earlyEnergy = 0;
  let lateEnergy = 0;
  for (let i = 0; i < 4410; i++) earlyEnergy += ch0[i] * ch0[i];
  for (let i = ch0.length - 4410; i < ch0.length; i++) lateEnergy += ch0[i] * ch0[i];
  assert.ok(earlyEnergy > 0.01 && earlyEnergy > lateEnergy * 10, 'Stadium IR must have punchy early reflections decaying smoothly over 2.1 s');

  assert.equal(ann.wetLowpass.type, 'lowpass');
  assert.equal(ann.wetLowpass.frequency.value, 3800);
  assert.ok(Math.abs(ann.wetGain.gain.value - 0.36) < 1e-6, 'Stadium reverb wet gain must be 0.36');

  // Verify routing: announcer voices route into buses.announcer.input (NOT buses.voices.input)
  assert.equal(dir.playVoice('announcer', 'announcer', 'fight'), true);
  assert.ok(dir.voiceChannels.announcer.gain.connections.includes(ann.input), 'Announcer cues must connect to buses.announcer.input');
  assert.equal(dir.voiceChannels.announcer.gain.connections.includes(dir.buses.voices.input), false);

  // Verify user voice volume scales both fighter voices and announcer bus cleanly
  dir.setVolumes({ voice: 0.50 });
  assert.ok(Math.abs(ann.userGain.gain.value - ANNOUNCER_BUS_BASE_GAIN * 0.50) < 1e-6);
  assert.ok(Math.abs(dir.buses.voices.userGain.gain.value - BASE_BUS_GAINS.voices * 0.50) < 1e-6);
});

test('8. v18.0 >55% Voice Chatter Reduction, Global Cross-Channel Pacing, Equal-Priority Non-Interruption & Minimal Mode', () => {
  const ctx = createMockAudioContext();
  const dir = new DBZAudioDirector();
  dir.attachContext(ctx);
  dir.registerMockBuffers(MANIFEST);

  // Default mode must be 'reduced'
  assert.equal(dir.voiceChatterLevel, 'reduced');
  assert.equal(dir.getAudioTelemetry().voiceChatterLevel, 'reduced');

  // 1. Equal-priority interruption bug fix: active voice must NOT be chopped mid-word by equal priority unless forceInterrupt!
  assert.equal(dir.playVoice('slot0', 'goku', 'beam_charge'), true); // prio 84, duration 0.65s
  assert.equal(dir.playVoice('slot0', 'goku', 'special'), false, 'Equal priority (84 <= 84) must NOT chop active voice');
  assert.equal(dir.telemetry.lastVoiceKey, 'goku/beam_charge');
  assert.equal(dir.playVoice('slot0', 'goku', 'special', { forceInterrupt: true }), true, 'forceInterrupt explicitly overrides equal priority');
  assert.equal(dir.telemetry.lastVoiceKey, 'goku/special');

  // Same equal-priority protection on announcer bus (counter=88 vs guard_crush=88)
  assert.equal(dir.playVoice('announcer', 'announcer', 'counter'), true);
  assert.equal(dir.playVoice('announcer', 'announcer', 'guard_crush'), false, 'Equal-priority announcer cue (88 <= 88) must NOT interrupt mid-word');
  assert.equal(dir.telemetry.lastVoiceKey, 'announcer/counter');

  // 2. Global cross-channel spoken pacing (2.0 s in reduced) + critical (>= 90) bypass!
  ctx.advanceTime(3.0);
  assert.equal(dir.playVoice('slot0', 'goku', 'special'), true); // prio 84 at t=3.0
  ctx.advanceTime(1.2); // t=4.2 (< 2.0s global spoken cooldown)
  assert.equal(dir.playVoice('slot1', 'vegeta', 'special'), false, 'Cross-channel spoken line on slot1 must wait 2.0s in reduced mode');
  // Critical cue (awaken=92 >= 90) bypasses global spoken cooldown immediately!
  assert.equal(dir.playVoice('slot1', 'vegeta', 'awaken'), true, 'Critical priority >= 90 must bypass global spoken cooldown');
  ctx.advanceTime(2.05); // past 2.0s cooldown
  assert.equal(dir.playVoice('slot0', 'goku', 'special'), true);

  // 3. Global cross-channel effort pacing (1.15 s) & per-cue cooldowns (even when caller passes tiny minInterval!)
  dir._voiceRng = () => 0.1; // deterministic pass on probability checks
  ctx.advanceTime(4.0);
  assert.equal(dir.playVoice('slot0', 'goku', 'vanish'), true);
  ctx.advanceTime(0.8); // < 1.15s global effort cooldown
  assert.equal(dir.playVoice('slot1', 'vegeta', 'hit', { minInterval: 0.12 }), false, 'Cross-channel effort blocked within 1.15s global cooldown');
  ctx.advanceTime(0.5); // 1.3s since slot0 vanish -> global effort clear, slot1 hit allowed
  assert.equal(dir.playVoice('slot1', 'vegeta', 'hit', { minInterval: 0.12 }), true);
  ctx.advanceTime(1.2); // 1.2s since slot1 hit -> passes 1.15s global effort, STILL blocked by 1.35s per-cue hit cooldown despite minInterval:0.12!
  assert.equal(dir.playVoice('slot1', 'vegeta', 'hit', { minInterval: 0.12 }), false, 'Per-cue hit cooldown >= 1.35s enforced in reduced mode');
  ctx.advanceTime(0.2); // 1.4s since slot1 hit (2.7s since slot0 vanish -> vanish still blocked < 2.8s!)
  assert.equal(dir.playVoice('slot0', 'goku', 'vanish'), false, 'Per-cue vanish cooldown >= 2.8s enforced in reduced mode');
  ctx.advanceTime(0.2); // 2.9s since slot0 vanish -> now allowed!
  assert.equal(dir.playVoice('slot0', 'goku', 'vanish'), true);

  // 4. Minimal mode blocks ALL non-major cues (< 80) and efforts, enforces 3.2s spoken pacing
  dir.setVoiceChatterLevel('minimal');
  ctx.advanceTime(5.0);
  assert.equal(dir.playVoice('slot0', 'goku', 'kiai'), false);
  assert.equal(dir.playVoice('slot0', 'goku', 'hit'), false);
  assert.equal(dir.playVoice('slot0', 'goku', 'vanish'), false);
  assert.equal(dir.playVoice('slot0', 'goku', 'low_hp'), false);
  assert.equal(dir.playVoice('slot0', 'goku', 'special'), true); // prio 84 >= 80
  ctx.advanceTime(2.5); // < 3.2s minimal spoken cooldown
  assert.equal(dir.playVoice('slot1', 'vegeta', 'special'), false);
  ctx.advanceTime(0.8); // 3.3s >= 3.2s
  assert.equal(dir.playVoice('slot1', 'vegeta', 'special'), true);

  // 5. Quantitative >55% chatter reduction benchmark: identical 60s dense combat stream across classic / reduced / minimal
  const simulateCombatChatter = (level) => {
    const c = createMockAudioContext();
    const d = new DBZAudioDirector();
    d.attachContext(c);
    d.registerMockBuffers(MANIFEST);
    d.setVoiceChatterLevel(level);
    let rngState = 133742;
    d._voiceRng = () => {
      rngState = (Math.imul(rngState, 1664525) + 1013904223) >>> 0;
      return rngState / 0x100000000;
    };
    const routineStream = [
      ['slot0', 'goku', 'kiai', { minInterval: 0.15 }],
      ['slot1', 'vegeta', 'hit', { minInterval: 0.14 }],
      ['slot0', 'goku', 'kiai', {}],
      ['slot1', 'vegeta', 'vanish', {}],
      ['slot0', 'goku', 'sway', {}],
      ['slot1', 'vegeta', 'heavy_smash', {}],
      ['slot0', 'goku', 'hit', { minInterval: 0.18 }],
      ['slot0', 'goku', 'deflect', {}],
      ['slot1', 'vegeta', 'pursuit', {}],
      ['slot0', 'goku', 'ukemi', {}],
      ['slot1', 'vegeta', 'throw', {}],
      ['slot0', 'goku', 'kiai', {}],
      ['slot1', 'vegeta', 'hit', { minInterval: 0.12 }],
      ['slot0', 'goku', 'vanish', {}],
    ];
    for (let step = 0; step < 240; step++) {
      c.advanceTime(0.25); // 60 seconds total at 4 combat voice triggers/sec
      if (step > 0 && step % 30 === 0) {
        d.playVoice('slot0', 'goku', 'special', {});
      } else if (step > 0 && step % 45 === 0) {
        d.playVoice('slot1', 'vegeta', 'beam_charge', {});
      } else if (step > 0 && step % 45 === 2) {
        d.playVoice('slot1', 'vegeta', 'beam_fire', {});
      } else {
        const [slot, spk, cue, opts] = routineStream[step % routineStream.length];
        d.playVoice(slot, spk, cue, opts);
      }
    }
    return d.telemetry.voicesPlayed;
  };

  const classicCount = simulateCombatChatter('classic');
  const reducedCount = simulateCombatChatter('reduced');
  const minimalCount = simulateCombatChatter('minimal');
  const reductionRatio = (classicCount - reducedCount) / Math.max(1, classicCount);
  const minimalReduction = (classicCount - minimalCount) / Math.max(1, classicCount);
  assert.ok(
    reductionRatio >= 0.55,
    `Expected >= 55% chatter reduction in 'reduced' mode vs 'classic', got ${(reductionRatio * 100).toFixed(1)}% (${classicCount} -> ${reducedCount})`
  );
  assert.ok(
    minimalReduction >= 0.78,
    `Expected >= 78% chatter reduction in 'minimal' mode vs 'classic', got ${(minimalReduction * 100).toFixed(1)}% (${classicCount} -> ${minimalCount})`
  );
});
