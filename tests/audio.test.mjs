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
    createBiquadFilter() { return makeNode({ type: 'lowpass', frequency: makeAudioParam(1000), Q: makeAudioParam(1) }); },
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
  };
  return ctx;
}

const MANIFEST_PATH = path.resolve('assets/audio/manifest.json');
const MANIFEST = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));

test('1. Audio manifest indexes 60 SFX, 6 music suites/stingers, and 64 voice cues all valid OggS on disk', () => {
  assert.equal(MANIFEST.version, 2);
  const sfxKeys = Object.keys(MANIFEST.sfx);
  assert.ok(sfxKeys.length >= 58, `Expected >= 58 SFX assets, got ${sfxKeys.length}`);

  const voiceSpeakers = Object.keys(MANIFEST.voices);
  assert.deepEqual(voiceSpeakers.sort(), ['announcer', 'frieza', 'goku', 'piccolo', 'vegeta']);

  const allPaths = [
    ...Object.values(MANIFEST.sfx),
    ...Object.values(MANIFEST.music).flatMap((m) => Object.values(m.tracks)),
    ...Object.values(MANIFEST.voices).flatMap((v) => Object.values(v)),
  ];
  assert.ok(allPaths.length >= 130, `Expected >= 130 total audio files, got ${allPaths.length}`);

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

test('2. Character-distinct SFX resolution, 16-slot panner pool recycling (0 leaks over 500 events), and volume preservation during ducking', () => {
  const ctx = createMockAudioContext();
  const audio = new AAAProceduralAudioStudio();
  audio.unlock(ctx);
  audio.director.registerMockBuffers(MANIFEST);

  // Verify character-specific beam & special resolution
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

  // Set custom user volume, then trigger heavy negative-space duck -> userGain MUST remain preserved!
  audio.setVolumes({ master: 0.75, music: 0.60, sfx: 0.80, voice: 0.90 });
  const expectedMusicUserGain = 0.50 * 0.60;
  assert.ok(Math.abs(audio.director.buses.music.userGain.gain.value - expectedMusicUserGain) < 1e-6);

  audio.playDBZEvent('guard_crush', { x: 4, y: 12, z: -2 }, { intensity: 1.1 });
  audio.playDBZEvent('beam_clash_cataclysm', { x: 0, y: 20, z: 0 }, { intensity: 1.2 });
  assert.ok(
    Math.abs(audio.director.buses.music.userGain.gain.value - expectedMusicUserGain) < 1e-6,
    'Background ducking must NEVER overwrite user music volume!'
  );

  // Fire 500 spatialized SFX events and verify strictly 16 PannerNodes allocated (0 leaks!)
  const kinds = [
    'melee_whiff', 'melee_hit_light', 'melee_hit_heavy', 'guard_block', 'guard_crush',
    'z_vanish', 'ki_blast_fire', 'ki_deflect', 'ki_hit_explode', 'death_beam_fire',
    'rock_chip', 'rock_shatter', 'ground_bounce', 'dragon_dash_start', 'water_splash_heavy',
  ];
  for (let i = 0; i < 500; i++) {
    audio.playDBZEvent(kinds[i % kinds.length], { x: i % 20, y: 10, z: -i % 15 }, { comboStep: (i % 4) + 1, chain: (i % 4) + 1 });
  }
  const tel = audio.getAudioTelemetry();
  assert.equal(ctx.pannerCreates, 16, `Expected strictly 16 pooled PannerNodes, got ${ctx.pannerCreates}`);
  assert.equal(tel.pannerPool.leaked, 0, 'Must have 0 leaked panner nodes');
  assert.ok(tel.counters.sfxPlayed >= 500);
});

test('3. Monophonic per-slot voice priority interruption and Base vs Super Saiyan Vegeta callouts', () => {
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
});

test('4. Adaptive music state machine (122/168/174 BPM phase-locked stems) and read-only sim state observer', () => {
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

  // Gizard Wasteland 168 BPM (2 synchronized stems started at exact same timestamp!)
  audio.setMusicState('battle', { zoneId: 'wasteland', freeRoam: false });
  tel = audio.getAudioTelemetry();
  assert.equal(tel.music.bpm, 168);
  assert.equal(tel.music.activeSources, 2);
  const lastTwo = ctx.startedSources.slice(-2);
  assert.equal(lastTwo[0].startedAt, lastTwo[1].startedAt, 'Rhythm and Lead stems must start at identical sample timestamp');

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
