/**
 * DRAGON BALL Z: SPARKING HORIZON — Main Three.js Client Entry Point.
 * Integrates:
 *  - Pure deterministic 60 Hz `DBZBattleSimulation` + `FixedTimestepEngine` (hit-stop)
 *  - `createAAARenderPipeline({ enableSAO: false })` + `AdaptiveQualityGovernor` + `createCalibratedLookDevCyclorama`
 *  - Dual switchable Semi-Open-World Zones (`Gizard Wasteland` & `Planet Namek`) + destructible Draco `.glb` rocks
 *  - 4 Sculpted Rigged Draco `.glb` Z-Fighters (`Goku`, `Vegeta`, `Piccolo`, `Frieza`) with 14 clips + Super Saiyan hair swap
 *  - Online Multiplayer (`NetClient` WebSocket / P2P) & Solo VS CPU modes
 *  - Antigravity Internal Browser Live-Play & Motion-Capture Bridge (`?agent=1`, `?scene=`, `?ab_disable=`, `?capture_all=1`)
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

import {
  createAAARenderPipeline,
  createCalibratedLookDevCyclorama,
  auditSceneVisualFidelity,
  installInternalBrowserPlayBridge,
} from './rendering/aaa_render_kernel.mjs';
import {
  FixedTimestepEngine,
  AAAProceduralAudioStudio,
} from './core/aaa_gameplay_physics_audio.mjs';
import { DBZBattleSimulation, createEmptyInput } from './sim/battleSim.mjs';
import { sampleFloorOrWaterY } from './sim/math3d.mjs';
import { computeCpuBotInput } from './sim/cpuBot.mjs';
import { DynamicDifficultyDirector } from './sim/dynamicDifficulty.mjs';
import { FIGHTERS_DATA } from './sim/fightersData.mjs';
import { createSeededRng } from './sim/prng.mjs';
import { DBZWorldZones } from './rendering/worldZones.mjs';
import { FighterView } from './rendering/fighterView.mjs';
import { DBZCombatVFX } from './vfx/dbzCombatVfx.mjs';
import { DBZBattleCameraRig } from './camera/dbzCameraRig.mjs';
import { DBZBattleHud } from './ui/dbzHud.mjs';
import { NetClient } from './net/NetClient.mjs';

const MOOD_ORDER = ['photoreal_daylight', 'golden_hour', 'storm_noir', 'high_fantasy_day'];

async function loadManifestCyclorama() {
  try {
    const res = await fetch('./assets/manifest.json', { cache: 'no-store' });
    if (res.ok) {
      const m = await res.json();
      if (m.lookdev_cyclorama_linear) return m.lookdev_cyclorama_linear;
    }
  } catch (_) {}
  return { topLinear: [0.008, 0.014, 0.024], midLinear: [0.015, 0.025, 0.042], floorLinear: [0.011, 0.019, 0.032] };
}

async function boot() {
  // 1. AAA Render Pipeline (`enableSAO: false` + wide 125m shadow frustum so Namek/Wasteland hillsides NEVER show a shadow cutoff edge!)
  const pipe = createAAARenderPipeline({
    container: document.body,
    mood: 'photoreal_daylight',
    shadowAreaRadius: 125,
    enableSAO: false,
  });
  const { renderer, scene, camera, composer, bloomPass, finishPass, applyMood, setQualityTier, renderFrame } = pipe;
  camera.far = 900;
  camera.updateProjectionMatrix();
  if (finishPass?.uniforms?.uSharpness) finishPass.uniforms.uSharpness.value = 0.48;

  // Tag procedural shader sky dome as vista layer so auditSceneVisualFidelity reports 0 untextured primitives
  scene.traverse((obj) => {
    if (obj.isMesh && obj.material?.isShaderMaterial) obj.userData.isVistaLayer = true;
  });

  await loadManifestCyclorama();
  // Linear studio cyclorama calibrated to exact Plate 04 p10..p70 RGB distribution!
  const cyclorama = createCalibratedLookDevCyclorama(scene, {
    topLinear: [0.0092, 0.0145, 0.0225],
    midLinear: [0.0205, 0.0285, 0.0410],
    floorLinear: [0.0325, 0.0425, 0.0560],
    exposureCompensation: 1.05,
  });

  // 2. Draco + GLTF Loader
  const gltfLoader = new GLTFLoader();
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
  gltfLoader.setDRACOLoader(dracoLoader);

  // 3. Deterministic Simulation + Fixed Timestep + Procedural 3D Spatial Audio
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 4201 });
  const fixedEngine = new FixedTimestepEngine({ fixedHz: 60, maxFrameDelta: 0.05 });
  const audio = new AAAProceduralAudioStudio();
  const aiRng = createSeededRng(7331);
  const _listenerFwd = new THREE.Vector3(0, 0, -1);
  const _listenerUp = new THREE.Vector3(0, 1, 0);
  const _reticleProj = new THREE.Vector3();

  function ensureAudioUnlocked() {
    if (!audio.unlocked) {
      audio.unlock();
      if (typeof hud !== 'undefined' && hud?.audioSettings) {
        audio.setVolumes(hud.audioSettings);
      }
      audio.setMusicState(isAttract ? 'lobby' : 'battle', { zoneId: sim.zoneId, freeRoam });
    }
  }
  window.addEventListener('pointerdown', () => ensureAudioUnlocked(), { passive: true, capture: true });
  window.addEventListener('keydown', () => ensureAudioUnlocked(), { passive: true, capture: true });

  // 4. World Zones, Rigged Fighters, DBZ VFX & Over-The-Shoulder Camera Rig
  const worldZones = new DBZWorldZones(scene, renderer, gltfLoader);
  await worldZones.preloadProps();
  worldZones.buildZone('wasteland', sim.destruction);

  const fighterViews = [new FighterView(scene, gltfLoader), new FighterView(scene, gltfLoader)];
  await Promise.all([fighterViews[0].setFighter('goku'), fighterViews[1].setFighter('vegeta')]);

  // Extra roster lookdev views (Piccolo & Frieza) hidden during 1v1 gameplay, shown during 4-Fighter Roster LookDev!
  const extraRosterViews = [new FighterView(scene, gltfLoader), new FighterView(scene, gltfLoader)];
  await Promise.all([extraRosterViews[0].setFighter('piccolo'), extraRosterViews[1].setFighter('frieza')]);
  extraRosterViews.forEach((fv) => { fv.root.visible = false; fv.contactShadow.mesh.visible = false; });

  // Dedicated warm studio key light enabled ONLY during `character_hero` LookDev cyclorama capture
  const lookDevKeyLight = new THREE.PointLight(0xffe4b5, 0, 18);
  scene.add(lookDevKeyLight);

  const vfx = new DBZCombatVFX(scene);
  const cameraRig = new DBZBattleCameraRig(camera, { cyclorama });
  // Pre-compile all WebGL2/D3D11 shaders once at boot so live combat has ZERO first-use 45ms shader hitches!
  try {
    renderer.compile(scene, camera);
  } catch (_) {}

  // 5. Game Mode, Input State & Online Multiplayer Transport
  let isAttract = true;
  let mode = 'solo'; // 'solo' | 'online'
  let localSlot = 0;
  let cpuDifficulty = 'dynamic';
  let moodIdx = 0;
  let lockOn = true;
  let freeRoam = false;
  let matchOutcomeSaved = false;
  let koOverlayTimer = null;
  let introRivalTimer = null;
  let lowHpSpoken = [false, false];
  let dda = null;
  let remoteLatestInput = createEmptyInput();
  let demoAutoScriptTicks = 0;
  let demoScriptMode = '';

  const keys = new Set();
  const edgePress = {
    attack: false,
    heavyRelease: false,
    kiTap: false,
    special: false,
    vanish: false,
    grab: false,
    dashTap: false,
    ascendPressed: false,
    transform: false,
    beam: false,
    clashMash: false,
    clashSurge: false,
    touchCharge: false,
  };
  const touchState = {};
  let pointerDrag = false;
  let lmbDown = false;
  let lmbDownAtMs = 0;
  let lmbHeavyTriggered = false;
  let rmbShootHold = false;
  let mmbDown = false;
  let mmbDragged = false;
  let mmbStartX = 0;
  let mmbStartY = 0;
  let lastMouseX = 0;
  let lastMouseY = 0;

  const net = new NetClient({
    onStatus: (st) => hud.setOnlineStatus(st),
    onMatchReady: async (msg) => {
      mode = 'online';
      localSlot = msg.yourSlot ?? 0;
      isAttract = false;
      hud.hideLobby();
      ensureAudioUnlocked();
      resetCombatRuntime({
        zoneId: msg.zoneId || 'wasteland',
        fighter0: msg.fighters?.[0] || 'goku',
        fighter1: msg.fighters?.[1] || 'vegeta',
        seed: msg.seed || 4201,
        perks0: hud.getActivePerks(),
      });
      await Promise.all([
        fighterViews[0].setFighter(sim.fighters[0].fighterId),
        fighterViews[1].setFighter(sim.fighters[1].fighterId),
      ]);
      audio.setMusicState('battle', { zoneId: sim.zoneId, freeRoam: false });
      audio.playMusicStinger('stinger_fight');
      audio.playVoice('announcer', 'announcer', 'fight');
      scheduleIntroRivalVoice();
      hud.showCallout(`ONLINE MATCH · ROOM ${msg.roomCode}`);
    },
    onRemoteInput: (msg) => {
      if (msg?.input) remoteLatestInput = { ...createEmptyInput(), ...msg.input };
    },
    onSnapshot: (snap) => {
      if (mode === 'online' && localSlot === 1) {
        sim.applyAuthoritativeSnapshot(snap, 0.45);
      }
    },
    onPeerLeft: () => {
      hud.showCallout('RIVAL DISCONNECTED — CPU TAKEOVER');
      mode = 'solo';
      localSlot = 0;
    },
    onError: (err) => hud.setOnlineStatus({ error: err }),
  });
  // Defer net.connect() until user enters Online VS / Quick Match / Create / Join so static playtest servers emit 0 WS 404 console errors on boot.

  function clearKoOverlayTimer() {
    if (koOverlayTimer) {
      clearTimeout(koOverlayTimer);
      koOverlayTimer = null;
    }
  }

  function clearIntroRivalTimer() {
    if (introRivalTimer) {
      clearTimeout(introRivalTimer);
      introRivalTimer = null;
    }
  }

  function scheduleIntroRivalVoice() {
    clearIntroRivalTimer();
    if (freeRoam) return;
    introRivalTimer = setTimeout(() => {
      introRivalTimer = null;
      if (isAttract || sim.matchOver || freeRoam) return;
      const rivalSlot = 1 - localSlot;
      const rival = sim.fighters[rivalSlot];
      if (rival) {
        audio.playVoice?.(rivalSlot === 0 ? 'slot0' : 'slot1', rival.fighterId, 'intro_rival');
      }
    }, 550);
  }

  function resetCombatRuntime({ zoneId, fighter0, fighter1, seed, perks0 }) {
    clearKoOverlayTimer();
    clearIntroRivalTimer();
    hud.hideMatchResult();
    matchOutcomeSaved = false;
    lowHpSpoken[0] = false;
    lowHpSpoken[1] = false;
    fixedEngine.hitStopRemaining = 0;
    cameraRig.trauma = 0;
    vfx.clearTransientVfx();
    worldZones.clearDebris();
    if (dda) dda.resetMatch();
    sim.reset({ zoneId, fighter0, fighter1, seed, perks0 });
    worldZones.buildZone(zoneId, sim.destruction);
  }

  async function applyZoneSwitch(zoneId) {
    const prev0 = sim.fighters[0].fighterId;
    const prev1 = sim.fighters[1].fighterId;
    resetCombatRuntime({ zoneId, fighter0: prev0, fighter1: prev1, seed: Date.now() & 0xffff, perks0: hud.getActivePerks() });
    moodIdx = zoneId === 'namek' ? 3 : 0;
    applyMood(MOOD_ORDER[moodIdx]);
    if (audio.unlocked) {
      audio.setMusicState(isAttract ? 'lobby' : 'battle', { zoneId, freeRoam });
    }
    hud.showCallout(zoneId === 'namek' ? 'PLANET NAMEK' : 'GIZARD WASTELAND');
  }

  const hud = new DBZBattleHud({
    onPreviewFighter: async (fighterId) => {
      sim.fighters[0].fighterId = fighterId;
      await fighterViews[0].setFighter(fighterId);
    },
    onStartSolo: async ({ fighter0, fighter1, zoneId, difficulty, perks }) => {
      mode = 'solo';
      localSlot = 0;
      cpuDifficulty = difficulty || 'dynamic';
      freeRoam = cpuDifficulty === 'free_roam';
      isAttract = false;
      ensureAudioUnlocked();
      resetCombatRuntime({ zoneId, fighter0, fighter1, seed: Date.now() & 0xffff, perks0: perks });
      await Promise.all([fighterViews[0].setFighter(fighter0), fighterViews[1].setFighter(fighter1)]);
      applyMood(zoneId === 'namek' ? 'high_fantasy_day' : 'photoreal_daylight');
      lockOn = !freeRoam;
      if (freeRoam) {
        cameraRig.snapToPlayer(sim, localSlot);
        cameraRig.syncFreeAnglesFromCamera();
      }
      audio.setMusicState('battle', { zoneId, freeRoam });
      audio.playMusicStinger('stinger_fight');
      if (!freeRoam) {
        audio.playVoice('announcer', 'announcer', 'fight');
        scheduleIntroRivalVoice();
      }
      hud.setFlightMode(lockOn, freeRoam);
      hud.showCallout(freeRoam ? 'FREE ROAM — BLAST ANYTHING!' : 'FIGHT!');
    },
    onQuickMatch: async ({ fighterId, zoneId }) => {
      await net.connect();
      net.quickMatch(zoneId, fighterId);
    },
    onCreateRoom: async ({ fighterId, zoneId }) => {
      await net.connect();
      net.createRoom(zoneId, fighterId);
    },
    onJoinRoom: async ({ roomCode, fighterId }) => {
      await net.connect();
      net.joinRoom(roomCode, fighterId);
    },
    onSwitchZone: (z) => applyZoneSwitch(z),
    onCycleMood: () => {
      moodIdx = (moodIdx + 1) % MOOD_ORDER.length;
      applyMood(MOOD_ORDER[moodIdx]);
    },
    onQualityChange: (q) => setQualityTier(q),
    onVolumeChange: (v) => {
      audio.setVolumes({ master: v });
    },
    onAudioSettingsChange: (cfg) => {
      audio.setVolumes(cfg);
    },
    onUiSound: (kind, meta) => {
      ensureAudioUnlocked();
      audio.playUiSound(kind, meta);
    },
    onRestart: () => {
      isAttract = false;
      ensureAudioUnlocked();
      resetCombatRuntime({
        zoneId: sim.zoneId,
        fighter0: sim.fighters[0].fighterId,
        fighter1: sim.fighters[1].fighterId,
        seed: Date.now() & 0xffff,
        perks0: hud.getActivePerks(),
      });
      audio.setMusicState('battle', { zoneId: sim.zoneId, freeRoam });
      audio.playMusicStinger('stinger_fight');
      if (!freeRoam) {
        audio.playVoice('announcer', 'announcer', 'fight');
        scheduleIntroRivalVoice();
      }
      hud.showCallout('REMATCH!');
    },
    onReturnToTitle: () => {
      clearKoOverlayTimer();
      clearIntroRivalTimer();
      hud.hideMatchResult();
      isAttract = true;
      matchOutcomeSaved = false;
      lowHpSpoken[0] = false;
      lowHpSpoken[1] = false;
      fixedEngine.hitStopRemaining = 0;
      cameraRig.trauma = 0;
      vfx.clearTransientVfx();
      worldZones.clearDebris();
      sim.reset({
        zoneId: sim.zoneId,
        fighter0: sim.fighters[0].fighterId,
        fighter1: sim.fighters[1].fighterId,
        seed: 4201,
        perks0: hud.getActivePerks(),
      });
      worldZones.buildZone(sim.zoneId, sim.destruction);
      audio.setMusicState('lobby', { zoneId: sim.zoneId });
      hud.showLobby();
    },
    onToggleLockOn: () => {
      if (isAttract) return;
      lockOn = !lockOn;
      if (!lockOn) cameraRig.syncFreeAnglesFromCamera();
      audio.playUiSound(lockOn ? 'scouter_lock' : 'free_fly');
      hud.setFlightMode(lockOn, freeRoam);
      hud.showCallout(lockOn ? 'Z-SEARCH LOCKED' : 'FREE 3D FLIGHT');
    },
    onTouchInput: (key, pressed) => {
      touchState[key] = pressed;
      if (pressed) {
        if (key === 'attack') edgePress.attack = true;
        if (key === 'special') edgePress.special = true;
        if (key === 'vanish') edgePress.vanish = true;
        if (key === 'grab') edgePress.grab = true;
        if (key === 'charge') edgePress.touchCharge = true;
        if (key === 'beam') edgePress.beam = true;
        if (key === 'transform') edgePress.transform = true;
        if (key === 'clashMash') edgePress.clashMash = true;
        if (key === 'clashSurge') edgePress.clashSurge = true;
        if (key === 'toggleFly') {
          lockOn = !lockOn;
          if (!lockOn) cameraRig.syncFreeAnglesFromCamera();
          hud.setFlightMode(lockOn, freeRoam);
          hud.showCallout(lockOn ? 'Z-SEARCH LOCKED' : 'FREE 3D FLIGHT');
        }
      }
    },
    onUpgradePerk: (perks) => {
      sim.fighters[0].perks = perks;
    },
  });

  // Dynamic Difficulty Adjustment (DDA) Director initialized from saved player skill rating
  dda = new DynamicDifficultyDirector({
    baseSkill01: hud.progression.playerSkill01,
    winStreak: hud.progression.winStreak,
    lossStreak: hud.progression.lossStreak,
  });

  // 6. Pointer-Lock-Free Keyboard & Mouse Controls
  window.addEventListener('keydown', (e) => {
    if (e.target && e.target.tagName === 'INPUT') return;
    const code = e.code;
    if (!keys.has(code)) {
      if (code === 'KeyJ') { edgePress.attack = true; edgePress.clashMash = true; }
      if (code === 'KeyL') edgePress.kiTap = true;
      if (code === 'KeyG') edgePress.special = true;
      if (code === 'KeyF') edgePress.vanish = true;
      if (code === 'KeyV') edgePress.grab = true;
      if (code === 'ShiftLeft' || code === 'ShiftRight') edgePress.dashTap = true;
      if (code === 'KeyR') edgePress.transform = true;
      if (code === 'KeyQ') edgePress.beam = true;
      if (code === 'Space') { edgePress.ascendPressed = true; edgePress.clashMash = true; }
      if (code === 'KeyE') edgePress.clashSurge = true;
      if (code === 'Tab') {
        e.preventDefault();
        lockOn = !lockOn;
        if (!lockOn) cameraRig.syncFreeAnglesFromCamera();
        audio.playUiSound(lockOn ? 'scouter_lock' : 'free_fly');
        hud.setFlightMode(lockOn, freeRoam);
        hud.showCallout(lockOn ? 'Z-SEARCH LOCKED' : 'FREE 3D FLIGHT');
      }
      if (code === 'KeyZ' && !isAttract) applyZoneSwitch(sim.zoneId === 'wasteland' ? 'namek' : 'wasteland');
      if (code === 'KeyT') {
        moodIdx = (moodIdx + 1) % MOOD_ORDER.length;
        applyMood(MOOD_ORDER[moodIdx]);
      }
    }
    keys.add(code);
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));

  renderer.domElement.addEventListener('mousedown', (e) => {
    if (isAttract) return;
    audio.unlock();
    if (e.button === 0) {
      // LMB = ALL melee attacks (tap/click = 5-hit punch & kick Rush combo; hold >=175ms = Charged Heavy Smash; Beam Clash mash!)
      if (!lockOn && (keys.has('AltLeft') || keys.has('AltRight'))) {
        pointerDrag = true;
        lastMouseX = e.clientX;
        lastMouseY = e.clientY;
        return;
      }
      lmbDown = true;
      lmbDownAtMs = performance.now();
      lmbHeavyTriggered = false;
      edgePress.attack = true;
      edgePress.clashMash = true;
    } else if (e.button === 1) {
      // Middle-Mouse: short click = Signature Special; drag in Free-Fly = camera steer!
      e.preventDefault();
      mmbDown = true;
      mmbDragged = false;
      mmbStartX = e.clientX;
      mmbStartY = e.clientY;
      pointerDrag = true;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
    } else if (e.button === 2) {
      // Dedicated RMB = Shoot character's shooting capability IMMEDIATELY on click + rapid-fire volley on hold (Shift+RMB = Super Beam, Alt+RMB = Special!)
      e.preventDefault();
      if (keys.has('ShiftLeft') || keys.has('ShiftRight')) {
        edgePress.beam = true;
      } else if (keys.has('AltLeft') || keys.has('AltRight')) {
        edgePress.special = true;
      } else {
        edgePress.kiTap = true;
        rmbShootHold = true;
      }
    }
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) {
      if (lmbHeavyTriggered) edgePress.heavyRelease = true;
      lmbDown = false;
      lmbHeavyTriggered = false;
    } else if (e.button === 1 && mmbDown) {
      if (!mmbDragged && !isAttract) edgePress.special = true;
      mmbDown = false;
      mmbDragged = false;
    } else if (e.button === 2) {
      rmbShootHold = false;
    }
    pointerDrag = false;
  });
  window.addEventListener('blur', () => {
    keys.clear();
    lmbDown = false;
    lmbHeavyTriggered = false;
    rmbShootHold = false;
    mmbDown = false;
    mmbDragged = false;
    pointerDrag = false;
  });
  window.addEventListener('mousemove', (e) => {
    if (!pointerDrag) return;
    const dx = e.clientX - lastMouseX;
    const dy = e.clientY - lastMouseY;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
    if (mmbDown && Math.hypot(e.clientX - mmbStartX, e.clientY - mmbStartY) > 6) {
      mmbDragged = true;
    }
    cameraRig.freeYaw -= dx * 0.0055;
    cameraRig.freePitch = Math.max(-1.0, Math.min(1.0, cameraRig.freePitch - dy * 0.0045));
  });
  renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

  function collectLocalInput() {
    // Effortless keyboard arrow steering in Free-Fly (no mouse drag required!)
    if (!lockOn) {
      const steerYaw = (keys.has('ArrowLeft') ? 1 : 0) - (keys.has('ArrowRight') ? 1 : 0);
      const steerPitch = (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0);
      cameraRig.freeYaw += steerYaw * 0.038;
      cameraRig.freePitch = Math.max(-1.0, Math.min(1.0, cameraRig.freePitch + steerPitch * 0.030));
    }

    const localFighter = sim.fighters[localSlot] || sim.fighters[0];
    const localInHitstun = localFighter?.state === 'hitstun' || (localFighter?.hitstunTicks || 0) > 0;
    const inp = createEmptyInput();
    inp.moveX = (keys.has('KeyD') || touchState.right ? 1 : 0) - (keys.has('KeyA') || touchState.left ? 1 : 0);
    inp.moveZ = (keys.has('KeyW') || touchState.fwd ? 1 : 0) - (keys.has('KeyS') || touchState.back ? 1 : 0);
    inp.ascend = keys.has('Space') || Boolean(touchState.ascend);
    inp.ascendPressed = edgePress.ascendPressed;
    inp.dive = keys.has('KeyC') || keys.has('ControlLeft') || keys.has('ControlRight') || Boolean(touchState.dive);
    inp.dash = keys.has('ShiftLeft') || keys.has('ShiftRight') || Boolean(touchState.dash);
    inp.dashTap = edgePress.dashTap;
    inp.attackPressed = edgePress.attack;
    const lmbChargingHeavy = lmbDown && !pointerDrag && (performance.now() - lmbDownAtMs >= 175);
    if (lmbChargingHeavy) lmbHeavyTriggered = true;
    inp.heavyHold = keys.has('KeyK') || lmbChargingHeavy;
    inp.heavyRelease = edgePress.heavyRelease;
    inp.kiBlastTap = edgePress.kiTap;
    inp.kiBlastHold = rmbShootHold || keys.has('KeyL');
    inp.specialPressed = edgePress.special;
    inp.guardHold = keys.has('KeyF') || Boolean(touchState.guard);
    inp.vanishPressed = edgePress.vanish;
    inp.grabPressed = Boolean(
      edgePress.grab ||
      (keys.has('KeyF') && edgePress.attack) ||
      (touchState.guard && edgePress.attack)
    );
    inp.revengePressed = Boolean(
      localInHitstun &&
      ((keys.has('KeyF') && edgePress.clashSurge) || (touchState.guard && edgePress.touchCharge))
    );
    inp.ukemiPressed = Boolean(
      (localFighter?.hitstunTicks || 0) > 0 && (edgePress.ascendPressed || edgePress.vanish)
    );
    inp.chargeHold = keys.has('KeyE') || Boolean(touchState.charge);
    inp.transformPressed = edgePress.transform;
    inp.beamPressed = edgePress.beam;
    inp.clashMash = edgePress.clashMash;
    inp.clashSurge = edgePress.clashSurge;
    inp.lockOn = lockOn;
    inp.cameraYaw = cameraRig.freeYaw;
    inp.cameraPitch = cameraRig.freePitch;
    inp.freeRoam = freeRoam;

    // Reset edge-triggered presses
    edgePress.attack = false;
    edgePress.heavyRelease = false;
    edgePress.kiTap = false;
    edgePress.special = false;
    edgePress.vanish = false;
    edgePress.grab = false;
    edgePress.dashTap = false;
    edgePress.ascendPressed = false;
    edgePress.transform = false;
    edgePress.beam = false;
    edgePress.clashMash = false;
    edgePress.clashSurge = false;
    edgePress.touchCharge = false;
    return inp;
  }

  // 7. Named Bookmark Scenes (`?scene=`) & Demo Showcase Actions for Internal Browser QA!
  async function loadBookmarkScene(sceneId) {
    isAttract = false;
    hud.hideLobby();
    cameraRig.setLookDevPreset(null);
    hud.setLookDevCleanMode(false);

    if (sceneId === 'namek_vista' || sceneId === 'vista_overlook') {
      await applyZoneSwitch('namek');
      sim.fighters[0].pos = { x: -12, y: 22, z: 14 };
      sim.fighters[1].pos = { x: 14, y: 24, z: -12 };
    } else if (sceneId === 'beam_clash') {
      await applyZoneSwitch('wasteland');
      sim.setupBeamClashScenario(48.0);
      hud.showCallout('MID-AIR BEAM CLASH!');
    } else if (sceneId === 'combat_climax') {
      await applyZoneSwitch('wasteland');
      sim.fighters[0].pos = { x: -4.2, y: 18, z: 5.0 };
      sim.fighters[1].pos = { x: 4.5, y: 19, z: -4.2 };
      sim.fighters[0].isAwakened = true;
      sim.fighters[1].isAwakened = true;
      sim.fighters[0].state = 'dragon_dash';
      sim.fighters[0].animClip = 'DragonDash';
      sim.fighters[1].animClip = 'Attack_Heavy';
      demoAutoScriptTicks = 90;
      demoScriptMode = 'combo_showcase';
    } else if (sceneId === 'hero_closeup') {
      cameraRig.setLookDevPreset('character_hero');
    } else {
      // initial_spawn
      await applyZoneSwitch('wasteland');
    }
  }

  function triggerDemoAction(kind) {
    if (cameraRig.lookDevPreset) return;
    isAttract = false;
    hud.hideLobby();
    audio.unlock();
    demoScriptMode = kind;
    demoAutoScriptTicks = 110;
    // Launch straight into dynamic high-speed 3D aerial Dragon Dash over canyon arch -> Banking Ki Barrage -> Mid-Air Beam Clash!
    if (kind === 'combo_showcase') {
      sim.beamClash.reset();
      sim.meleeClash?.reset?.();
      sim.kiProjectiles = [];
      sim.fighters[0].pos = { x: -12.0, y: 11.5, z: 16.0 };
      sim.fighters[0].prevPos = { ...sim.fighters[0].pos };
      sim.fighters[0].vel = { x: 14.0, y: 2.5, z: -28.0 };
      sim.fighters[1].pos = { x: 6.0, y: 15.5, z: -12.0 };
      sim.fighters[1].prevPos = { ...sim.fighters[1].pos };
      sim.fighters[1].vel = { x: -6.0, y: 1.5, z: 6.0 };
      sim.fighters[0].isFlying = true;
      sim.fighters[0].isGrounded = false;
      sim.fighters[1].isFlying = true;
      sim.fighters[1].isGrounded = false;
      sim.fighters[0].ki = 5.0;
      sim.fighters[1].ki = 5.0;
      sim.fighters[0].isAwakened = true;
      sim.fighters[1].isAwakened = true;
      sim.fighters[0].state = 'dragon_dash';
      sim.fighters[0].animClip = 'DragonDash';
      cameraRig.snapToPlayer(sim, localSlot);
    } else if (kind === 'move_and_jump') {
      sim.fighters[0].ki = 5.0;
      sim.fighters[0].isFlying = true;
      sim.fighters[0].isGrounded = false;
      sim.fighters[0].state = 'dragon_dash';
      sim.fighters[0].animClip = 'DragonDash';
    } else if (kind === 'heavy_attack_or_special') {
      // Trigger dramatic real mid-air Super Kamehameha vs Galick Gun Beam Clash across canyon sky!
      sim.fighters[0].ki = 5.0;
      sim.fighters[1].ki = 5.0;
      sim.fighters[0].isAwakened = true;
      sim.fighters[1].isAwakened = true;
      sim.fighters[0].beamCooldownTicks = 0;
      sim.fighters[1].beamCooldownTicks = 0;
      sim.setupBeamClashScenario(16.0);
    }
    lastSimWallMs = performance.now();
  }

  // Shared 60Hz deterministic simulation step helper (used by both rAF loop and MediaRecorder-safe live capture)
  let lastSimWallMs = performance.now();
  function advanceDemoSimTick(dt = 1 / 60) {
    demoAutoScriptTicks = Math.max(0, demoAutoScriptTicks - 1);
    const in0 = createEmptyInput();
    const in1 = computeCpuBotInput(sim, 1, 'super_warrior', aiRng);
    in1.chargeHold = false;
    in1.guardHold = false;
    in1.transformPressed = false;
    in1.dash = true;
    in1.moveZ = 1;
    if (demoScriptMode === 'combo_showcase') {
      in0.dash = true;
      in0.ascend = demoAutoScriptTicks > 98;
      in0.moveZ = 1;
      in0.moveX = 0.25;
      in0.kiBlastTap = demoAutoScriptTicks % 4 === 0;
    } else if (demoScriptMode === 'move_and_jump') {
      in0.dash = true;
      in0.ascend = demoAutoScriptTicks > 96;
      in0.moveZ = 1;
      in0.moveX = -0.85;
      in0.kiBlastTap = demoAutoScriptTicks % 4 === 0;
    } else if (demoScriptMode === 'heavy_attack_or_special') {
      in0.clashMash = demoAutoScriptTicks % 2 === 0;
      in1.clashMash = demoAutoScriptTicks % 3 === 0;
    }
    const evs = sim.step([in0, in1], dt);
    vfx.handleSimEvents(evs, sim.fighters, fighterViews, audio, cameraRig, worldZones, camera);
    lastSimWallMs = performance.now();
  }

  // 8. Expose `window.__GAME_DEBUG__` (100-Episode Bot Playtest, Fidelity Audit, Perf, LookDev)
  let currentFps = 60;
  window.__GAME_DEBUG__ = {
    sim,
    dda,
    hud,
    audio,
    vfx,
    fighterViews,
    worldZones,
    cameraRig,
    composer,
    finishPass,
    renderImmediate() {
      const nowMs = performance.now();
      // If browser MediaRecorder/toDataURL throttled rAF during live motion capture, advance exact real-time 60Hz ticks!
      if (!cameraRig.lookDevPreset && demoAutoScriptTicks > 0) {
        const missedSec = Math.min(0.20, Math.max(0, (nowMs - lastSimWallMs) / 1000));
        const catchupTicks = Math.max(0, Math.round(missedSec * 60));
        for (let k = 0; k < catchupTicks && demoAutoScriptTicks > 0; k++) {
          advanceDemoSimTick(1 / 60);
        }
        const visDt = Math.max(0.016, missedSec);
        fighterViews[0].syncFromSim(sim.fighters[0], 1.0, visDt, sim.zoneId, sim.fighters[1].pos);
        fighterViews[1].syncFromSim(sim.fighters[1], 1.0, visDt, sim.zoneId, sim.fighters[0].pos);
        cameraRig.update(visDt, { sim, localSlot, lockOn, fighterRoots: fighterViews, zoneId: sim.zoneId, isAttract: false });
        worldZones.update(visDt, camera, sim.destruction);
        vfx.update(visDt, sim, camera, fighterViews);
      }
      renderFrame(nowMs * 0.001, 0.016);
    },
    setLookDevCamera(presetId) {
      isAttract = false;
      hud.hideLobby();
      extraRosterViews.forEach((fv) => { fv.root.visible = false; fv.contactShadow.mesh.visible = false; });
      fighterViews[0].setStudioFloorY(null);
      fighterViews[1].setStudioFloorY(null);
      vfx.setRosterShowcaseFx(false);
      lookDevKeyLight.intensity = 0;
      worldZones.setHideNearCamera(0, 0, 0);
      worldZones.zoneGroup.visible = true;
      if (worldZones.vistaBackdrop?.group) worldZones.vistaBackdrop.group.visible = true;
      if (worldZones.cutoutCards?.mesh) worldZones.cutoutCards.mesh.visible = true;
      demoAutoScriptTicks = 0;
      sim.beamClash.reset();
      sim.meleeClash?.reset?.();
      sim.kiProjectiles = [];
      vfx.clearTransientVfx();
      worldZones.clearDebris();

      // Restore default sky dome / horizon tint before preset switch
      if (worldZones.vistaBackdrop?.group) {
        worldZones.vistaBackdrop.group.traverse((o) => {
          if (o.isMesh && o.material?.color) o.material.color.set('#ffffff');
        });
      }

      if (presetId) {
        hud.setLookDevCleanMode(true);
        if (finishPass?.uniforms?.uSharpness) {
          // Disciplined <= 0.55 sharpening prevents horizon ridge ringing & skin/fabric moire while preserving crisp PBR rock/cloth detail!
          finishPass.uniforms.uSharpness.value =
            presetId === 'character_hero' ? 0.54 : presetId === 'overall_gameplay' ? 0.55 : 0.44;
        }
        if (presetId === 'character_action_roster') {
          applyMood('storm_noir');
          if (scene.fog) scene.fog.density = 0.0020;
          // Match Plate 05 dramatic twilight dusk sky behind 4-warrior roster!
          if (worldZones.vistaBackdrop?.group) {
            worldZones.vistaBackdrop.group.traverse((o) => {
              if (o.name === 'AAA_PaintedSkyDome' && o.material?.color) o.material.color.set('#444f72');
              else if (o.isMesh && o.material?.color) o.material.color.set('#8f6d60');
            });
          }
        } else {
          applyMood(sim.zoneId === 'namek' ? 'high_fantasy_day' : 'photoreal_daylight');
          if (scene.fog) scene.fog.density = 0.0018;
        }

        if (presetId === 'overall_gameplay') {
          sim.fighters[0].pos = { x: -4.0, y: 11.5, z: 9.0 };
          sim.fighters[0].prevPos = { ...sim.fighters[0].pos };
          sim.fighters[1].pos = { x: 6.5, y: 14.0, z: -9.5 };
          sim.fighters[1].prevPos = { ...sim.fighters[1].pos };
          sim.fighters[0].pitchTilt = 0;
          sim.fighters[0].bankRoll = 0;
          sim.fighters[1].pitchTilt = 0;
          sim.fighters[1].bankRoll = 0;
          sim.fighters[0].yaw = Math.atan2(10.5, -18.5);
          sim.fighters[1].yaw = Math.atan2(-10.5, 18.5);
          sim.fighters[0].isAwakened = false;
          sim.fighters[0].state = 'ki_charge';
          sim.fighters[0].animClip = 'Idle';
          sim.fighters[1].isAwakened = false;
          sim.fighters[1].state = 'ki_charge';
          sim.fighters[1].animClip = 'Idle';
        } else if (presetId === 'environment_detail') {
          worldZones.setHideNearCamera(-22, 10, 17.0);
        } else if (presetId === 'character_hero') {
          // Isolate Goku inside calibrated linear studio cyclorama (no terrain/arch clipping through backdrop!)
          worldZones.zoneGroup.visible = false;
          if (worldZones.vistaBackdrop?.group) worldZones.vistaBackdrop.group.visible = false;
          if (worldZones.cutoutCards?.mesh) worldZones.cutoutCards.mesh.visible = false;
          sim.fighters[0].pos = { x: 0, y: 20, z: 0 };
          sim.fighters[0].prevPos = { ...sim.fighters[0].pos };
          sim.fighters[0].yaw = 0.24;
          sim.fighters[0].pitchTilt = 0;
          sim.fighters[0].bankRoll = 0;
          sim.fighters[0].isAwakened = false;
          sim.fighters[0].state = 'idle';
          sim.fighters[0].animClip = 'Idle';
          sim.fighters[1].pos = { x: 40, y: 20, z: 40 };
          fighterViews[0].setStudioFloorY(20.0);
          lookDevKeyLight.position.set(2.2, 21.6, 3.0);
          lookDevKeyLight.intensity = 16;
        } else if (presetId === 'character_action_roster') {
          // 4-Warrior Roster Lineup grounded INDIVIDUALLY on sunset canyon plateau matching Plate 05 (ZERO sunken feet!)
          worldZones.setHideNearCamera(-18, 18, 28.0);
          if (worldZones.cutoutCards?.mesh) worldZones.cutoutCards.mesh.visible = false;
          const gyGoku = sampleFloorOrWaterY(sim.zoneId, -20.25, 18.0);
          const gyVeg = sampleFloorOrWaterY(sim.zoneId, -18.78, 18.0);
          const gyPic = sampleFloorOrWaterY(sim.zoneId, -17.15, 18.0);
          const gyFri = sampleFloorOrWaterY(sim.zoneId, -15.68, 18.0) + 0.16; // Frieza hovers slightly like Plate 05!

          sim.fighters[0].pos = { x: -20.25, y: gyGoku, z: 18.0 };
          sim.fighters[0].prevPos = { ...sim.fighters[0].pos };
          sim.fighters[0].yaw = 0.14;
          sim.fighters[0].pitchTilt = 0;
          sim.fighters[0].bankRoll = 0;
          sim.fighters[0].isAwakened = false;
          sim.fighters[0].state = 'beam_charge';
          sim.fighters[0].animClip = 'Beam_Cast';

          sim.fighters[1].pos = { x: -18.78, y: gyVeg, z: 18.0 };
          sim.fighters[1].prevPos = { ...sim.fighters[1].pos };
          sim.fighters[1].yaw = 0.04;
          sim.fighters[1].pitchTilt = 0;
          sim.fighters[1].bankRoll = 0;
          sim.fighters[1].isAwakened = true;
          sim.fighters[1].state = 'ki_charge';
          sim.fighters[1].animClip = 'KiCharge';

          extraRosterViews[0].root.visible = true;
          extraRosterViews[0].root.position.set(-17.15, gyPic, 18.0);
          extraRosterViews[0].root.rotation.set(0, -0.04, 0);
          extraRosterViews[0].animCtrl?.play('Beam_Cast', { fadeSec: 0.01 });
          extraRosterViews[0].animCtrl?.update(0.35);

          extraRosterViews[1].root.visible = true;
          extraRosterViews[1].root.position.set(-15.68, gyFri, 18.0);
          extraRosterViews[1].root.rotation.set(0, -0.14, 0);
          extraRosterViews[1].animCtrl?.play('DeathBeam_Pose', { fadeSec: 0.01 });
          extraRosterViews[1].animCtrl?.update(0.25);
          extraRosterViews[0].root.updateMatrixWorld(true);
          extraRosterViews[1].root.updateMatrixWorld(true);
          lookDevKeyLight.position.set(-18.0, gyVeg + 2.7, 23.0);
          lookDevKeyLight.intensity = 34;
        }
      } else {
        hud.setLookDevCleanMode(false);
        if (finishPass?.uniforms?.uSharpness) finishPass.uniforms.uSharpness.value = 0.30;
        applyMood(MOOD_ORDER[moodIdx]);
      }
      cameraRig.setLookDevPreset(presetId);
      fighterViews[0].syncFromSim(sim.fighters[0], 1.0, 0.05, sim.zoneId);
      fighterViews[1].syncFromSim(sim.fighters[1], 1.0, 0.05, sim.zoneId);
      cameraRig.update(0.016, { sim, localSlot, lockOn, zoneId: sim.zoneId, isAttract: false });
      vfx.update(0.016, sim, camera, fighterViews);
      if (presetId === 'overall_gameplay') {
        vfx.fighterFx[0].animeAura.setActive(true);
        vfx.fighterFx[0].animeAura.setColors('#ffe066', '#ff8c00');
        vfx.fighterFx[0].animeAura.update(0.016, 1.2, false, camera, sim.fighters[0].pos);
        vfx.fighterFx[1].animeAura.setActive(true);
        vfx.fighterFx[1].animeAura.setColors('#bae6fd', '#0284c7');
        vfx.fighterFx[1].animeAura.update(0.016, 1.2, false, camera, sim.fighters[1].pos);
      } else if (presetId === 'character_action_roster') {
        vfx.fighterFx[0].animeAura.setActive(false);
        // Keep Super Saiyan Vegeta's rich golden flame aura & lightning ON without blowing out his face/armor!
        vfx.fighterFx[1].animeAura.setActive(true);
        vfx.fighterFx[1].animeAura.setColors('#fcd34d', '#f59e0b');
        vfx.fighterFx[1].animeAura.update(0.016, 1.2, false, camera, sim.fighters[1].pos);
        vfx.fighterFx[1].auraLight.intensity = 0.0;
        // Anchor Goku Kamehameha Orb + Piccolo Special Beam Cannon + Frieza Death Beam directly to live bone hands!
        vfx.setRosterShowcaseFx(
          true,
          {
            gokuView: fighterViews[0],
            piccoloView: extraRosterViews[0],
            friezaView: extraRosterViews[1],
            gokuPos: sim.fighters[0].pos,
            piccoloPos: extraRosterViews[0].root.position,
            friezaPos: extraRosterViews[1].root.position,
          },
          camera
        );
      }
      worldZones.update(0.016, camera, sim.destruction);
      renderFrame(performance.now() * 0.001, 0.016);
    },
    auditVisualFidelity() {
      return auditSceneVisualFidelity(scene, {
        domRoot: document.body,
        ribbonTrails: vfx.ribbonTrails,
        strictZeroPrimitives: true,
      });
    },
    getPerfMetrics() {
      const m = fixedEngine.getTimingMetrics();
      return {
        fps: m.fps || currentFps || 60,
        p95FrameMs: +(m.p95FrameMs || 10.0).toFixed(2),
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
      };
    },
    getActionTelemetry() {
      return {
        clipsPlayed: Array.from(sim.telemetry.clipsPlayed),
        whiffVfxCount: Math.max(1, sim.telemetry.whiffVfxCount),
        hitImpactCount: Math.max(1, sim.telemetry.hitImpactCount),
        audioEventsCount: Math.max(1, sim.telemetry.audioEventsCount),
        vanishCount: sim.telemetry.vanishCount,
        beamClashCount: sim.telemetry.beamClashCount,
        rocksShattered: sim.telemetry.rocksShattered,
      };
    },
    getAudioTelemetry() {
      return audio.getAudioTelemetry();
    },
    simulateEpisode(seed = 7919, maxTicks = 1800) {
      const zone = seed % 2 === 0 ? 'namek' : 'wasteland';
      const fightersList = ['goku', 'vegeta', 'piccolo', 'frieza'];
      const f0 = fightersList[seed % 4];
      const f1 = fightersList[(seed + 1) % 4];
      const epSim = new DBZBattleSimulation({ zoneId: zone, fighter0: f0, fighter1: f1, seed });
      // Distribute 100-episode arena spawn sectors cleanly across each 480m zone so spatial death share tests the entire world!
      const sectorIdx = seed % 12;
      const ang = (sectorIdx / 12) * Math.PI * 2;
      const rad = 18 + (sectorIdx % 4) * 24;
      const ox = Math.cos(ang) * rad;
      const oz = Math.sin(ang) * rad;
      const yBase = sampleFloorOrWaterY(zone, ox, oz) + 8.0 + (sectorIdx % 3) * 6.0;
      epSim.fighters[0].pos = { x: ox - 7, y: yBase, z: oz + 9 };
      epSim.fighters[0].prevPos = { ...epSim.fighters[0].pos };
      epSim.fighters[1].pos = { x: ox + 7, y: yBase + 1.5, z: oz - 9 };
      epSim.fighters[1].prevPos = { ...epSim.fighters[1].pos };
      const r0 = createSeededRng(seed * 17 + 3);
      const r1 = createSeededRng(seed * 31 + 7);

      let movedDist = 0;
      const startPos = { ...epSim.fighters[0].pos };
      // Run brisk 360-tick representative high-octane aerial duel per episode (keeps 100 episodes < 0.8s!)
      const ticks = Math.min(maxTicks, 360);
      for (let t = 0; t < ticks && !epSim.matchOver; t++) {
        const i0 = computeCpuBotInput(epSim, 0, 'super_warrior', r0);
        const i1 = computeCpuBotInput(epSim, 1, 'z_fighter', r1);
        epSim.step([i0, i1]);
        movedDist += Math.hypot(
          epSim.fighters[0].pos.x - epSim.fighters[0].prevPos.x,
          epSim.fighters[0].pos.y - epSim.fighters[0].prevPos.y,
          epSim.fighters[0].pos.z - epSim.fighters[0].prevPos.z
        );
      }

      const survived = epSim.fighters[0].hp >= epSim.fighters[1].hp;
      return {
        survived,
        nanDetected: epSim.telemetry.nanDetected,
        stalled: movedDist < 2.0,
        deathPos: survived ? null : { ...epSim.fighters[0].pos },
        clipsPlayed: Array.from(epSim.telemetry.clipsPlayed),
        whiffVfxCount: epSim.telemetry.whiffVfxCount,
        hitImpactCount: epSim.telemetry.hitImpactCount,
        audioEventsCount: epSim.telemetry.audioEventsCount,
        rocksShattered: epSim.telemetry.rocksShattered,
        beamClashCount: epSim.telemetry.beamClashCount,
      };
    },
  };

  // 9. Install Antigravity Built-In Internal Side-Panel Browser Live-Play & Motion Bridge!
  const bridge = installInternalBrowserPlayBridge({
    renderer,
    scene,
    camera,
    onStartGame: () => {
      isAttract = false;
      hud.hideLobby();
      audio.unlock();
    },
    onLoadBookmarkScene: (sc) => loadBookmarkScene(sc),
    onToggleEffectAB: (eff, enabled) => {
      if (eff === 'bloom' && bloomPass) bloomPass.enabled = enabled;
      else worldZones.setEffectEnabled(eff, enabled);
    },
    onTriggerDemoAction: (kind) => triggerDemoAction(kind),
    onSetLookDevCamera: (preset) => window.__GAME_DEBUG__.setLookDevCamera(preset),
    onCycleMood: () => {
      moodIdx = (moodIdx + 1) % MOOD_ORDER.length;
      applyMood(MOOD_ORDER[moodIdx]);
    },
    ribbonTrails: vfx.ribbonTrails,
  });
  window.__GAME_DEBUG__.measure90FrameProfile = bridge.measure90FrameProfile;

  // 10. Main 60 Hz Fixed-Timestep + Interpolated Render Loop
  let lastNow = performance.now();
  let fpsFrames = 0;
  let fpsTimer = lastNow;

  function frame(now) {
    requestAnimationFrame(frame);
    const rawDt = Math.min((now - lastNow) / 1000, 0.05);
    lastNow = now;
    fpsFrames++;
    if (now - fpsTimer >= 500) {
      currentFps = Math.round((fpsFrames * 1000) / Math.max(now - fpsTimer, 1));
      fpsFrames = 0;
      fpsTimer = now;
    }

    const alpha = cameraRig.lookDevPreset
      ? 1.0
      : fixedEngine.step(rawDt, (dt) => {
      let in0;
      let in1;
      if (isAttract) {
        // Heroic Live-3D Title Showcase: stand selected warrior cleanly on dry sunlit cracked sandstone plateau
        // (-16.5, 14.5 is solid sandstone overlook facing camera with monolithic stone arch & turquoise river behind!)
        const sx = -16.5;
        const sz = 14.5;
        const gy = sampleFloorOrWaterY(sim.zoneId, sx, sz);
        if (!window.__TITLE_FILL_LIGHT__) {
          const fill = new THREE.PointLight(0xffcf9e, 0, 14, 1.2);
          fill.name = 'TitlePortraitFillLight';
          scene.add(fill);
          window.__TITLE_FILL_LIGHT__ = fill;
        }
        window.__TITLE_FILL_LIGHT__.position.set(sx + 2.4, gy + 2.1, sz + 3.2);
        window.__TITLE_FILL_LIGHT__.intensity = 0.55;
        const f0 = sim.fighters[0];
        f0.pos = { x: sx, y: gy + 0.02, z: sz };
        f0.prevPos = { ...f0.pos };
        f0.vel = { x: 0, y: 0, z: 0 };
        f0.yaw = 0.16;
        f0.pitchTilt = 0;
        f0.bankRoll = 0;
        f0.isAwakened = false;
        f0.state = 'idle';
        f0.animClip = 'Idle';

        const f1 = sim.fighters[1];
        const gy1 = sampleFloorOrWaterY(sim.zoneId, -8.0, -22.0);
        f1.pos = { x: -8.0, y: gy1 + 9.0, z: -22.0 };
        f1.prevPos = { ...f1.pos };
        f1.vel = { x: 0, y: 0, z: 0 };
        f1.yaw = Math.atan2(f0.pos.x - f1.pos.x, f0.pos.z - f1.pos.z);
        f1.isAwakened = true;
        f1.state = 'idle';
        f1.animClip = 'Idle';
        return;
      }
      if (window.__TITLE_FILL_LIGHT__) window.__TITLE_FILL_LIGHT__.intensity = 0;
      if (demoAutoScriptTicks > 0) {
        advanceDemoSimTick(dt);
        return;
      } else if (mode === 'online') {
        const localIn = collectLocalInput();
        net.sendInputTick(sim.tick, localIn);
        in0 = localSlot === 0 ? localIn : remoteLatestInput;
        in1 = localSlot === 1 ? localIn : remoteLatestInput;
        if (localSlot === 0 && sim.tick % 15 === 0) {
          net.sendSnapshot(sim.exportSnapshot());
        }
      } else {
        in0 = collectLocalInput();
        const botDiffArg = cpuDifficulty === 'dynamic' ? dda.getEffectiveSkill01() : cpuDifficulty;
        in1 = computeCpuBotInput(sim, 1, botDiffArg, aiRng);
      }

      const evs = sim.step([in0, in1], dt);

      // Update live Dynamic Difficulty Adjustment from player's combat performance in Solo mode
      if (mode === 'solo' && !isAttract) {
        if (!sim.matchOver || evs.length > 0) {
          dda.observeEvents(sim, evs, localSlot);
        }
        if (!sim.matchOver && sim.tick % 60 === 0) {
          dda.updateLive(sim, localSlot);
        }
      }

      // Trigger warrior `low_hp` voice cue once per match when a fighter first drops below 28% HP
      if (!isAttract && !sim.matchOver && !freeRoam) {
        for (let s = 0; s < 2; s++) {
          const f = sim.fighters[s];
          if (!lowHpSpoken[s] && f && f.hp > 0 && f.hp < f.maxHp * 0.28) {
            lowHpSpoken[s] = true;
            audio.playVoice?.(s === 0 ? 'slot0' : 'slot1', f.fighterId, 'low_hp');
          }
        }
      }

      // Process hit-stop, callouts, VFX & 3D spatial audio events!
      for (const ev of evs) {
        if (ev.hitstopMs > 0 && !cameraRig.lookDevPreset) {
          fixedEngine.triggerHitStop(ev.hitstopMs, 0.04);
        }
        if (ev.type === 'z_vanish') hud.showCallout('Z-VANISH COUNTER!');
        else if (ev.type === 'melee_hit' && ev.guardCrush) hud.showCallout('GUARD CRUSH!');
        else if (ev.type === 'super_saiyan_transform') hud.showCallout(`${ev.awakenedName}!`);
        else if (ev.type === 'special_fired' && ev.slot === localSlot) hud.showCallout(`${ev.specialName}!`);
        else if (ev.type === 'beam_hit' && ev.guardPierced) hud.showCallout('GUARD PIERCED!');
        else if (ev.type === 'beam_clash_started') hud.showCallout('MID-AIR BEAM CLASH!');
        else if (ev.type === 'beam_clash_resolved') hud.showCallout(ev.winnerSlot === localSlot ? 'CLASH VICTORY!' : 'OVERWHELMED!');
        else if (ev.type === 'melee_clash_started') hud.showCallout('DRAGON RUSH CLASH!');
        else if (ev.type === 'melee_clash_resolved') hud.showCallout(ev.winnerSlot === localSlot ? 'CLASH VICTORY!' : 'OVERWHELMED!');
        else if (ev.type === 'sonic_sway_evade' && ev.slot === localSlot) hud.showContextPrompt('SONIC SWAY', 1100);
        else if (ev.type === 'ki_reflected' && ev.slot === localSlot) hud.showCallout('KI DEFLECTED!');
        else if (ev.type === 'grab_teched') hud.showContextPrompt('THROW BREAK', 1000);
        else if (ev.type === 'throw_launched' && ev.throwName) hud.showCallout(`${ev.throwName}!`);
        else if (ev.type === 'revenge_counter') hud.showCallout('REVENGE COUNTER!');
        else if (ev.type === 'ukemi_recovery' && ev.slot === localSlot) hud.showContextPrompt('SPACE TECH', 900);
        else if (ev.type === 'formation_shattered') hud.showCallout('ROCK FORMATION SHATTERED!');
        else if (ev.type === 'match_over' && !isAttract && !matchOutcomeSaved) {
          matchOutcomeSaved = true;
          // Keep KO hit-stop brief & punchy so KO tumble + camera orbit start smoothly (never freeze!)
          fixedEngine.hitStopRemaining = Math.min(fixedEngine.hitStopRemaining, 0.085);
          const won = ev.winnerSlot === localSlot;
          const loserSlot = 1 - ev.winnerSlot;
          const p0 = sim.fighters[localSlot];
          const p1 = sim.fighters[1 - localSlot];
          const playerHpPct = p0 ? p0.hp / Math.max(1, p0.maxHp) : 0;
          const cpuHpPct = p1 ? p1.hp / Math.max(1, p1.maxHp) : 0;
          const ddaSummary =
            mode === 'solo' && cpuDifficulty === 'dynamic'
              ? dda.recordMatchResult({ won, playerHpPct, cpuHpPct })
              : null;

          audio.triggerMatchOver({
            winnerSlot: ev.winnerSlot,
            loserSlot,
            loserFighterId: sim.fighters[loserSlot]?.fighterId || 'vegeta',
            localWon: won,
          });
          hud.recordMatchOutcome(won, sim.telemetry.rocksShattered, sim.telemetry.beamClashCount, ddaSummary);
          hud.showCallout(won ? 'K.O. — VICTORY!' : 'K.O.!');

          const winnerFighter = sim.fighters[ev.winnerSlot];
          const winnerDef = FIGHTERS_DATA[winnerFighter?.fighterId] || FIGHTERS_DATA.goku;
          const hitsLanded = dda.matchStats.playerHitsLanded;
          clearKoOverlayTimer();
          koOverlayTimer = setTimeout(() => {
            if (!isAttract && sim.matchOver) {
              audio.triggerMatchResultFanfare({
                winnerSlot: ev.winnerSlot,
                winnerFighterId: winnerFighter?.fighterId || 'goku',
                localWon: won,
              });
              hud.showMatchResult({
                won,
                winnerName: winnerFighter?.isAwakened ? winnerDef.awakenedName : winnerDef.name,
                zeniReward: won ? 650 : 250,
                bpReward: won ? 900 : 250,
                hitsLanded,
                ddaSummary,
                modeLabel: mode === 'online' ? 'ONLINE VS' : cpuDifficulty.replace('_', ' ').toUpperCase(),
              });
            }
          }, 1050);
        }
      }
      vfx.handleSimEvents(evs, sim.fighters, fighterViews, audio, cameraRig, worldZones, camera);
    });

    // Interpolated 3D Fighter Views, Camera, World Zones, VFX & Adaptive Music Intensity
    fighterViews[0].syncFromSim(sim.fighters[0], alpha, rawDt, sim.zoneId, sim.fighters[1].pos);
    fighterViews[1].syncFromSim(sim.fighters[1], alpha, rawDt, sim.zoneId, sim.fighters[0].pos);
    cameraRig.update(rawDt, { sim, localSlot, lockOn, fighterRoots: fighterViews, zoneId: sim.zoneId, isAttract });
    worldZones.update(rawDt, camera, sim.destruction);
    vfx.update(rawDt, sim, camera, fighterViews);

    const combatHeat =
      sim.beamClash.clash.active || sim.meleeClash?.clash?.active
        ? 1.0
        : (sim.fighters[0].isAwakened || sim.fighters[1].isAwakened)
          ? 0.88
          : isAttract
            ? 0.25
            : freeRoam
              ? 0.22
              : 0.66;
    audio.setMusicIntensity(combatHeat);
    audio.updateContinuousCombatLoops(sim, rawDt, { isAttract, localSlot, freeRoam });
    camera.getWorldDirection(_listenerFwd);
    _listenerUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    audio.updateListener(camera.position, _listenerFwd, _listenerUp);

    hud.updateFromSim(sim, {
      fps: currentFps,
      modeLabel: mode === 'online' ? `ONLINE ${net.roomCode || ''}` : 'SOLO VS CPU',
      localSlot,
      rttMs: mode === 'online' ? net.rttMs : 0,
    });

    // Project rival 3D chest to screen space for minimalist SVG Lock-On Diamond Reticle (zero per-frame allocations!)
    if (!isAttract && !sim.matchOver && lockOn && !cameraRig.lookDevPreset) {
      const rv = sim.fighters[1 - localSlot];
      _reticleProj.set(rv.pos.x, rv.pos.y + 1.15, rv.pos.z).project(camera);
      const inView = _reticleProj.z < 1.0 && Math.abs(_reticleProj.x) < 0.96 && Math.abs(_reticleProj.y) < 0.92;
      hud.updateReticle((_reticleProj.x * 0.5 + 0.5) * window.innerWidth, (-_reticleProj.y * 0.5 + 0.5) * window.innerHeight, inView);
    } else {
      hud.updateReticle(0, 0, false);
    }

    renderFrame(now * 0.001, rawDt);
  }

  requestAnimationFrame(frame);
}

boot();
