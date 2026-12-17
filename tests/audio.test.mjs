import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { DBZAudioDirector } from '../src/audio/dbzAudioDirector.mjs';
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
  const makeNode = (extra = {}) => ({
    connect() { return this; },
    disconnect() {},
    ...extra,
  });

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
    get pannerCreates() { return pannerCreates; },
    get startedSources() { return startedSources; },
    get createdFilters() { return createdFilters; },
  };
  return ctx;
}

const MANIFEST_PATH = path.resolve('assets/audio/manifest.json');
const MANIFEST = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));

test('1. Audio manifest indexes 107+ SFX, 10 music suites/stingers, and 158+ voice cues all valid OggS on disk', () => {
  assert.equal(MANIFEST.version, 2);
  const sfxKeys = Object.keys(MANIFEST.sfx);
  assert.ok(sfxKeys.length >= 107, `Expected >= 107 SFX assets, got ${sfxKeys.length}`);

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
    // Expansion mechanics, Gohan/Cell beams & 3 new stage ambiences
    'tag_switch', 'tag_assist', 'stock_break', 'ring_out', 'super_perception',
    'meteor_ultimate', 'lava_geyser', 'shenron_summon',
    'beam_charge_masenko', 'beam_fire_masenko', 'beam_charge_solarkame', 'beam_fire_solarkame',
    'ambience_tournament', 'ambience_time_chamber', 'ambience_dying_namek',
  ];
  for (const k of requiredNewSfx) {
    assert.ok(MANIFEST.sfx[k], `Missing required SFX key in manifest: ${k}`);
  }

  for (const mk of ['lobby', 'wasteland', 'namek', 'dying_namek', 'tournament', 'time_chamber', 'sparking_overdrive', 'stinger_fight', 'stinger_victory', 'stinger_defeat']) {
    assert.ok(MANIFEST.music[mk], `Missing required music entry in manifest: ${mk}`);
  }
  for (const paired of ['wasteland', 'namek', 'dying_namek', 'tournament', 'time_chamber']) {
    assert.ok(MANIFEST.music[paired].tracks.rhythm, `Missing rhythm stem for ${paired}`);
    assert.ok(MANIFEST.music[paired].tracks.lead, `Missing lead stem for ${paired}`);
  }

  const voiceSpeakers = Object.keys(MANIFEST.voices);
  assert.deepEqual(voiceSpeakers.sort(), ['announcer', 'cell', 'frieza', 'gohan', 'goku', 'piccolo', 'shenron', 'vegeta']);

  const totalVoiceCues = Object.values(MANIFEST.voices).reduce((sum, v) => sum + Object.keys(v).length, 0);
  assert.ok(totalVoiceCues >= 158, `Expected >= 158 voice cues, got ${totalVoiceCues}`);

  const requiredWarriorCues = [
    'select', 'intro_rival', 'kiai_1', 'kiai_2', 'kiai_3', 'kiai_4', 'heavy_smash',
    'vanish', 'pursuit', 'melee_clash', 'sway', 'deflect', 'throw', 'revenge_counter',
    'ukemi', 'special', 'beam_charge', 'beam_fire', 'awaken', 'hit_1', 'hit_2', 'hit_3',
    'low_hp', 'ko', 'victory',
  ];
  for (const spk of ['goku', 'vegeta', 'piccolo', 'frieza', 'gohan', 'cell']) {
    for (const cue of requiredWarriorCues) {
      assert.ok(MANIFEST.voices[spk][cue], `Missing required voice cue ${spk}/${cue}`);
    }
  }
  assert.ok(MANIFEST.voices.vegeta.beam_charge_ssj);
  assert.ok(MANIFEST.voices.vegeta.beam_fire_ssj);
  assert.ok(MANIFEST.voices.shenron.summon);
  assert.ok(MANIFEST.voices.shenron.wish_granted);
  for (const ac of ['fight', 'beam_clash', 'melee_clash', 'guard_crush', 'counter', 'ko', 'victory', 'defeat']) {
    assert.ok(MANIFEST.voices.announcer[ac], `Missing required announcer cue ${ac}`);
  }

  const allPaths = [
    ...Object.values(MANIFEST.sfx),
    ...Object.values(MANIFEST.music).flatMap((m) => Object.values(m.tracks)),
    ...Object.values(MANIFEST.voices).flatMap((v) => Object.values(v)),
  ];
  assert.ok(allPaths.length >= 280, `Expected >= 280 total audio files, got ${allPaths.length}`);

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
  const peakingFilters = ctx.createdFilters.filter((f) => f.type === 'peaking');
  assert.ok(peakingFilters.length >= 30, 'Expected peaking anti-fatigue filters on combat SFX');
  for (const pf of peakingFilters) {
    assert.ok(pf.frequency.value >= 1400 && pf.frequency.value <= 3200, `EQ freq out of range: ${pf.frequency.value}`);
    assert.ok(pf.gain.value >= -1.81 && pf.gain.value <= 1.81, `EQ gain out of range: ${pf.gain.value}`);
  }

  // Set custom user volume, then trigger negative-space cataclysms -> userGain MUST remain preserved!
  audio.setVolumes({ master: 0.75, music: 0.60, sfx: 0.80, voice: 0.90 });
  const expectedMusicUserGain = 0.50 * 0.60;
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
  ctx.advanceTime(1.0);
  assert.equal(dir.playVoice('slot0', 'vegeta', 'beam_charge', { isAwakened: true }), true);
  assert.equal(dir.telemetry.lastVoiceKey, 'vegeta/beam_charge_ssj');
  assert.equal(dir.playVoice('slot0', 'vegeta', 'beam_fire', { isAwakened: true }), true);
  assert.equal(dir.telemetry.lastVoiceKey, 'vegeta/beam_fire_ssj');

  // Low-priority kiai MUST NOT interrupt awaken (92)
  ctx.advanceTime(1.0);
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

  // Gizard Wasteland 168 BPM (3 synchronized stems: rhythm + lead + sparking_overdrive started at exact same timestamp!)
  audio.setMusicState('battle', { zoneId: 'wasteland', freeRoam: false });
  tel = audio.getAudioTelemetry();
  assert.equal(tel.music.bpm, 168);
  assert.ok(tel.music.activeSources >= 3, `Expected >= 3 phase-locked battle stems (rhythm+lead+overdrive), got ${tel.music.activeSources}`);
  const lastThree = ctx.startedSources.slice(-3);
  assert.equal(lastThree[0].startedAt, lastThree[1].startedAt, 'Rhythm and Lead stems must start at identical sample timestamp');
  assert.equal(lastThree[1].startedAt, lastThree[2].startedAt, 'Lead and Sparking Overdrive stems must start at identical sample timestamp');

  // Planet Namek 174 BPM + 3 expansion arenas (Dying Namek, Tournament, Time Chamber)
  audio.setMusicState('battle', { zoneId: 'namek', freeRoam: false });
  assert.equal(audio.getAudioTelemetry().music.bpm, 174);
  audio.setMusicState('battle', { zoneId: 'dying_namek', freeRoam: false });
  assert.equal(audio.getAudioTelemetry().music.zoneId, 'dying_namek');
  assert.ok(audio.getAudioTelemetry().music.bpm >= 178);
  audio.setMusicState('battle', { zoneId: 'tournament', freeRoam: false });
  assert.equal(audio.getAudioTelemetry().music.zoneId, 'tournament');
  assert.ok(audio.getAudioTelemetry().music.bpm >= 150);
  audio.setMusicState('battle', { zoneId: 'time_chamber', freeRoam: false });
  assert.equal(audio.getAudioTelemetry().music.zoneId, 'time_chamber');
  assert.ok(audio.getAudioTelemetry().music.bpm >= 140);
  audio.setMusicState('battle', { zoneId: 'namek', freeRoam: false });

  // Verify Gohan, Cell, and Shenron cues resolve cleanly
  assert.equal(audio.director.resolveSfxKey('beam_charge', { fighterId: 'gohan' }), 'beam_charge_masenko');
  assert.equal(audio.director.resolveSfxKey('beam_charge', { fighterId: 'cell' }), 'beam_charge_solarkame');
  assert.equal(audio.director.playVoice('slot0', 'gohan', 'beam_charge'), true);
  assert.equal(audio.director.playVoice('slot1', 'cell', 'select'), true);
  assert.equal(audio.director.playVoice('shenron', 'shenron', 'summon'), true);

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
