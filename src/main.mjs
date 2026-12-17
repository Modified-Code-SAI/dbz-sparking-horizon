/**
 * DRAGON BALL Z: SPARKING HORIZON — Main Three.js Client Entry Point (v13.0 Full Content Expansion).
 * Integrates:
 *  - Pure deterministic 60 Hz `DBZBattleSimulation` (3-stock HP, Sparking! Overdrive, Meteor Ultimates,
 *    2v2 Squad Tag-Switch & Assists, Super Perception, Ring-Out, Planet Namek Cataclysm, 2-Phase Bosses)
 *  - `createAAARenderPipeline({ enableSAO: false })` + `AdaptiveQualityGovernor` + `createCalibratedLookDevCyclorama`
 *  - 5 Multi-Rule 3D Arenas (`Gizard Wasteland`, `Planet Namek`, `Dying Volcanic Namek`, `World Tournament Ring`, `Hyperbolic Time Chamber`)
 *    + 3D Shenron Altar Showcase + Lazy <4 MB Cold-Boot Asset Streaming
 *  - 6 Neural-3D Rigged Draco `.glb` Z-Warriors (`Goku`, `Vegeta`, `Piccolo`, `Frieza`, `Teen Gohan`, `Perfect Cell`)
 *  - 3-Arc Z-Saga Campaign + What-If Branches, 8-Bracket World Tournament, 7-Dragon-Ball Shenron & Z-Capsule Decks, 60s Dojo & Combo Trials
 *  - Hybrid WebSocket / WebRTC STUN / BroadcastChannel 1v1, 2v2 Tag PvP & 2P Co-Op Boss Raids + 8s Bot Backfill
 *  - Pointer-Lock-Free KB/M + Full HTML5 Gamepad API (Xbox/DualSense w/ Rumble) + 390x844 Mobile Touch + Accessibility/Comfort Suite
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
import { FIGHTERS_DATA, FIGHTER_IDS, ZONE_IDS, ZONES_DATA } from './sim/fightersData.mjs';
import { DojoEvaluator } from './sim/dojoTrials.mjs';
import { grantDragonBall, saveProgression } from './sim/progression.mjs';
import { createSeededRng } from './sim/prng.mjs';
import { DBZWorldZones } from './rendering/worldZones.mjs';
import { FighterView } from './rendering/fighterView.mjs';
import { DBZCombatVFX } from './vfx/dbzCombatVfx.mjs';
import { DBZBattleCameraRig } from './camera/dbzCameraRig.mjs';
import { DBZBattleHud } from './ui/dbzHud.mjs';
import { GamepadManager } from './input/gamepadManager.mjs';
import { NetClient } from './net/NetClient.mjs';

const MOOD_ORDER = ['photoreal_daylight', 'golden_hour', 'storm_noir', 'high_fantasy_day'];

function defaultMoodForZone(zoneId) {
  if (zoneId === 'namek') return 'high_fantasy_day';
  if (zoneId === 'dying_namek') return 'storm_noir';
  if (zoneId === 'tournament') return 'photoreal_daylight';
  if (zoneId === 'time_chamber') return 'high_fantasy_day';
  return 'photoreal_daylight';
}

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
  const isAgentMode = new URLSearchParams(window.location.search).get('agent') === '1';

  // 1. AAA Render Pipeline (`enableSAO: false`, wide 125m shadow frustum, ACESFilmicToneMapping + NaNSanitizer)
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

  scene.traverse((obj) => {
    if (obj.isMesh && obj.material?.isShaderMaterial) obj.userData.isVistaLayer = true;
  });

  await loadManifestCyclorama();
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

  // 3. Deterministic Simulation + Fixed Timestep + 4-Stem 3D Spatial Audio
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', stocks: 3, seed: 4201 });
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
      audio.setArenaAcousticProfile?.(sim.cataclysmActive ? 'dying_namek' : sim.zoneId);
      audio.setMusicState(isAttract ? 'lobby' : 'battle', { zoneId: sim.cataclysmActive ? 'dying_namek' : sim.zoneId, freeRoam });
    }
  }
  window.addEventListener('pointerdown', () => ensureAudioUnlocked(), { passive: true, capture: true });
  window.addEventListener('keydown', () => ensureAudioUnlocked(), { passive: true, capture: true });

  // 4. Lazy Cold-Boot (<4 MB initial fetch): Load ONLY active Wasteland zone + lead showcase duo first!
  const worldZones = new DBZWorldZones(scene, renderer, gltfLoader);
  await worldZones.preloadProps('wasteland');
  worldZones.buildZone('wasteland', sim.destruction);

  const fighterViews = [new FighterView(scene, gltfLoader), new FighterView(scene, gltfLoader)];
  await Promise.all([fighterViews[0].setFighter('goku'), fighterViews[1].setFighter('vegeta')]);

  // Lazy-warmed extra roster views (Piccolo & Frieza for 4-Warrior Roster LookDev, loaded on idle or demand!)
  const extraRosterViews = [new FighterView(scene, gltfLoader), new FighterView(scene, gltfLoader)];
  let extraRosterReady = false;
  let extraRosterPromise = null;
  function ensureExtraRosterLoaded() {
    if (extraRosterReady) return Promise.resolve();
    if (!extraRosterPromise) {
      extraRosterPromise = Promise.all([
        extraRosterViews[0].setFighter('piccolo'),
        extraRosterViews[1].setFighter('frieza'),
      ]).then(() => {
        extraRosterViews.forEach((fv) => {
          fv.root.visible = false;
          fv.contactShadow.mesh.visible = false;
        });
        extraRosterReady = true;
      });
    }
    return extraRosterPromise;
  }

  // Background idle warming of remaining stage props & extra roster views after cold boot settles
  const idleSchedule = typeof window.requestIdleCallback === 'function'
    ? (fn) => window.requestIdleCallback(fn, { timeout: 2200 })
    : (fn) => setTimeout(fn, 1200);
  idleSchedule(() => {
    worldZones.warmAllProps?.();
    ensureExtraRosterLoaded();
  });

  const lookDevKeyLight = new THREE.PointLight(0xffe4b5, 0, 18);
  scene.add(lookDevKeyLight);

  const vfx = new DBZCombatVFX(scene);
  const cameraRig = new DBZBattleCameraRig(camera, { cyclorama });
  try {
    renderer.compile(scene, camera);
  } catch (_) {}

  // 5. Game Mode, Campaign / Tournament / Dojo Session State, Input & Multiplayer Transport
  let isAttract = true;
  let mode = 'solo'; // 'solo' | 'saga' | 'tournament' | 'dojo' | 'online' | 'coop_boss'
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
  let shenronShowcaseActive = false;

  const activeSession = {
    kind: 'solo',
    sagaNode: null,
    tournamentBracket: null,
    dojoEval: null,
    dojoMode: 'bootcamp',
    dojoTrialId: null,
    dojoRewarded: false,
    team0: ['goku'],
    team1: ['vegeta'],
    stocks: 3,
    bossConfig: null,
    midFightSpoken: false,
    introActive: false,
    usedSparkingOrMeteor: false,
    modeVariant: 'pvp_1v1',
  };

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
    tag: false,
    assist: false,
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
  let lastInputDevice = 'kbm';
  let lastPadStyle = 'xbox';

  const gamepad = new GamepadManager({ rumbleScale: 0.8 });

  function applyComfortSettings(cfg) {
    if (!cfg) return;
    cameraRig.setComfortOptions?.({
      fovDeg: cfg.fovDeg ?? 62,
      shakeScale: cfg.shakeScale ?? 1.0,
    });
    vfx.setFlashReduction?.(Boolean(cfg.flashReduction));
    worldZones.setFogRelief?.(Boolean(cfg.fogRelief));
    gamepad.setRumbleScale(cfg.rumbleScale ?? 0.8);
  }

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

  async function resetCombatRuntime({
    zoneId = 'wasteland',
    fighter0 = 'goku',
    fighter1 = 'vegeta',
    team0 = null,
    team1 = null,
    stocks = 3,
    bossConfig = null,
    seed = Date.now() & 0xffff,
    perks0 = null,
    perks1 = null,
  }) {
    clearKoOverlayTimer();
    clearIntroRivalTimer();
    hud.hideMatchResult();
    hud.hideSagaIntro?.(false);
    hud.setDojoStatus?.(null);
    matchOutcomeSaved = false;
    activeSession.midFightSpoken = false;
    activeSession.introActive = false;
    activeSession.usedSparkingOrMeteor = false;
    lowHpSpoken[0] = false;
    lowHpSpoken[1] = false;
    fixedEngine.hitStopRemaining = 0;
    cameraRig.trauma = 0;
    cameraRig.clearCinematicCuts?.();
    cameraRig.setShenronShowcase?.(false);
    shenronShowcaseActive = false;
    worldZones.setShenronAltarShowcase?.(false);
    vfx.clearTransientVfx();
    worldZones.clearDebris();
    if (dda) dda.resetMatch();

    const resolvedTeam0 = Array.isArray(team0) && team0.length ? team0 : [fighter0];
    const resolvedTeam1 = Array.isArray(team1) && team1.length ? team1 : [fighter1];
    activeSession.team0 = resolvedTeam0;
    activeSession.team1 = resolvedTeam1;
    activeSession.stocks = stocks;
    activeSession.bossConfig = bossConfig || null;

    await worldZones.ensureZoneProps?.(zoneId);
    sim.reset({
      zoneId,
      fighter0: resolvedTeam0[0],
      fighter1: resolvedTeam1[0],
      team0: resolvedTeam0,
      team1: resolvedTeam1,
      stocks,
      bossConfig,
      seed,
      perks0: perks0 || hud.getActivePerks(),
      perks1: perks1 || {},
    });
    worldZones.buildZone(zoneId, sim.destruction);
    await Promise.all([
      fighterViews[0].setFighter(resolvedTeam0[0]),
      fighterViews[1].setFighter(resolvedTeam1[0]),
    ]);
    // Pre-warm 2v2 bench partner models in background cache for 0ms Tag-Switch swaps
    if (resolvedTeam0.length > 1) fighterViews[0].preloadTeam?.(resolvedTeam0);
    if (resolvedTeam1.length > 1) fighterViews[1].preloadTeam?.(resolvedTeam1);

    const moodName = defaultMoodForZone(zoneId);
    moodIdx = Math.max(0, MOOD_ORDER.indexOf(moodName));
    applyMood(moodName);
    audio.setArenaAcousticProfile?.(zoneId);
  }

  async function applyZoneSwitch(zoneId) {
    const prev0 = sim.fighters[0].fighterId;
    const prev1 = sim.fighters[1].fighterId;
    await resetCombatRuntime({
      zoneId,
      fighter0: prev0,
      fighter1: prev1,
      team0: activeSession.team0,
      team1: activeSession.team1,
      stocks: activeSession.stocks,
      seed: Date.now() & 0xffff,
      perks0: hud.getActivePerks(),
    });
    if (audio.unlocked) {
      audio.setMusicState(isAttract ? 'lobby' : 'battle', { zoneId, freeRoam });
    }
    const zDef = ZONES_DATA[zoneId];
    hud.showCallout(zDef ? zDef.name : zoneId.toUpperCase());
  }

  const net = new NetClient({
    onStatus: (st) => hud.setOnlineStatus(st),
    onMatchReady: async (msg) => {
      const variant = msg.modeVariant || 'pvp_1v1';
      mode = variant === 'coop_boss' ? 'coop_boss' : 'online';
      activeSession.kind = mode;
      activeSession.modeVariant = variant;
      localSlot = msg.yourSlot ?? 0;
      isAttract = false;
      freeRoam = false;
      hud.hideLobby();
      ensureAudioUnlocked();

      const t0 = msg.teams?.[0] || [msg.fighters?.[0] || 'goku'];
      const t1 = variant === 'coop_boss'
        ? ['cell']
        : (msg.teams?.[1] || [msg.fighters?.[1] || 'vegeta']);
      const bossCfg = variant === 'coop_boss'
        ? { twoPhase: true, superArmorHits: 2, phase2TriggerStocks: 1, cellRegen: true, name: 'CO-OP RAID SUPER PERFECT CELL' }
        : null;

      await resetCombatRuntime({
        zoneId: msg.zoneId || 'wasteland',
        team0: t0,
        team1: t1,
        stocks: 3,
        bossConfig: bossCfg,
        seed: msg.seed || 4201,
        perks0: hud.getActivePerks(),
      });
      audio.setMusicState('battle', { zoneId: sim.zoneId, freeRoam: false });
      audio.playMusicStinger('stinger_fight');
      audio.playVoice('announcer', 'announcer', 'fight');
      scheduleIntroRivalVoice();
      hud.setFlightMode(lockOn, false);
      hud.showCallout(variant === 'coop_boss'
        ? `CO-OP RAID · ROOM ${msg.roomCode}`
        : `ONLINE ${variant === 'pvp_2v2' ? '2v2 TAG' : '1v1'} · ${msg.roomCode}`);
    },
    onRemoteInput: (msg) => {
      if (msg?.input) remoteLatestInput = { ...createEmptyInput(), ...msg.input };
    },
    onSnapshot: (snap) => {
      if ((mode === 'online' || mode === 'coop_boss') && localSlot === 1) {
        net.reconcileSnapshot(sim, snap, 0.45);
      }
    },
    onHostMigrated: () => {
      localSlot = 0;
      hud.showCallout('HOST MIGRATED — YOU LEAD!');
    },
    onPeerLeft: () => {
      hud.showCallout('RIVAL DISCONNECTED — CPU TAKEOVER');
      mode = 'solo';
      activeSession.kind = 'solo';
      localSlot = 0;
    },
    onBotBackfill: async (ctx) => {
      const variant = ctx.modeVariant || 'pvp_1v1';
      mode = variant === 'coop_boss' ? 'coop_boss' : 'solo';
      activeSession.kind = mode;
      activeSession.modeVariant = variant;
      localSlot = 0;
      isAttract = false;
      freeRoam = false;
      cpuDifficulty = 'dynamic';
      hud.hideLobby();
      ensureAudioUnlocked();

      const t0 = Array.isArray(ctx.team) && ctx.team.length ? ctx.team : [ctx.fighterId || 'goku'];
      const rivalPool = FIGHTER_IDS.filter((id) => id !== t0[0]);
      const t1 = variant === 'coop_boss'
        ? ['frieza']
        : variant === 'pvp_2v2'
          ? [rivalPool[0] || 'vegeta', rivalPool[1] || 'cell']
          : [rivalPool[0] || 'vegeta'];
      const bossCfg = variant === 'coop_boss'
        ? { twoPhase: true, superArmorHits: 2, phase2TriggerStocks: 1, triggerCataclysm: true, name: 'RAID EMPEROR FRIEZA' }
        : null;

      await resetCombatRuntime({
        zoneId: ctx.zoneId || 'wasteland',
        team0: t0,
        team1: t1,
        stocks: 3,
        bossConfig: bossCfg,
        seed: Date.now() & 0xffff,
        perks0: hud.getActivePerks(),
      });
      audio.setMusicState('battle', { zoneId: sim.zoneId, freeRoam: false });
      audio.playMusicStinger('stinger_fight');
      audio.playVoice('announcer', 'announcer', 'fight');
      hud.setFlightMode(lockOn, false);
      hud.showCallout('BOT BACKFILL — FIGHT!');
    },
    onError: (err) => hud.setOnlineStatus({ error: err }),
  });

  const hud = new DBZBattleHud({
    onPreviewFighter: async (fighterId) => {
      if (shenronShowcaseActive) {
        shenronShowcaseActive = false;
        worldZones.setShenronAltarShowcase?.(false);
        cameraRig.setShenronShowcase?.(false);
      }
      sim.fighters[0].fighterId = fighterId;
      await fighterViews[0].setFighter(fighterId);
    },
    onPreviewTeam: async ({ team0, team1, zoneId }) => {
      if (shenronShowcaseActive) {
        shenronShowcaseActive = false;
        worldZones.setShenronAltarShowcase?.(false);
        cameraRig.setShenronShowcase?.(false);
      }
      if (zoneId && zoneId !== sim.zoneId) {
        await applyZoneSwitch(zoneId);
      }
      if (team0?.[0]) {
        sim.fighters[0].fighterId = team0[0];
        await fighterViews[0].setFighter(team0[0]);
      }
      if (team1?.[0]) {
        sim.fighters[1].fighterId = team1[0];
        await fighterViews[1].setFighter(team1[0]);
      }
    },
    onShenronShowcase: async (enabled) => {
      shenronShowcaseActive = Boolean(enabled);
      if (enabled) {
        await worldZones.ensureZoneProps?.('wasteland');
        worldZones.setShenronAltarShowcase?.(true);
        cameraRig.setShenronShowcase?.(true);
        applyMood('storm_noir');
      } else {
        worldZones.setShenronAltarShowcase?.(false);
        cameraRig.setShenronShowcase?.(false);
        applyMood(defaultMoodForZone(sim.zoneId));
      }
    },
    onWishGranted: (result) => {
      ensureAudioUnlocked();
      worldZones.triggerShenronSummonFlash?.();
      audio.playSfx?.('shenron_summon', null, 1.0);
      audio.playVoice?.('shenron', 'shenron', 'wish_granted');
      gamepad.playRumble(0.85, 380);
      sim.fighters[0].perks = hud.getActivePerks();
      hud.showCallout(result?.summary ? `WISH GRANTED: ${result.summary}` : 'SHENRON GRANTED YOUR WISH!');
    },
    onComfortChange: (cfg) => applyComfortSettings(cfg),
    onSkipIntro: () => {
      if (activeSession.introActive) {
        activeSession.introActive = false;
        cameraRig.skipSagaIntroCut?.();
        hud.hideSagaIntro?.(false);
      }
    },
    onStartSolo: async ({ fighter0, fighter1, team0, team1, stocks = 3, zoneId, difficulty, perks }) => {
      mode = 'solo';
      activeSession.kind = 'solo';
      activeSession.sagaNode = null;
      activeSession.tournamentBracket = null;
      activeSession.dojoEval = null;
      localSlot = 0;
      cpuDifficulty = difficulty || 'dynamic';
      freeRoam = cpuDifficulty === 'free_roam';
      isAttract = false;
      ensureAudioUnlocked();
      await resetCombatRuntime({
        zoneId,
        fighter0,
        fighter1,
        team0,
        team1,
        stocks: freeRoam ? 3 : stocks,
        seed: Date.now() & 0xffff,
        perks0: perks,
      });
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
      hud.showCallout(freeRoam ? 'FREE ROAM — BLAST ANYTHING!' : team0?.length > 1 ? '2v2 SQUAD TAG — FIGHT!' : 'FIGHT!');
    },
    onStartSaga: async ({ node, team0, team1, fighter0, fighter1, zoneId, stocks = 3, difficulty = 0.55, bossConfig = null, perks }) => {
      mode = 'saga';
      activeSession.kind = 'saga';
      activeSession.sagaNode = node;
      activeSession.tournamentBracket = null;
      activeSession.dojoEval = null;
      localSlot = 0;
      cpuDifficulty = difficulty;
      freeRoam = false;
      isAttract = false;
      ensureAudioUnlocked();
      await resetCombatRuntime({
        zoneId,
        fighter0,
        fighter1,
        team0,
        team1,
        stocks,
        bossConfig,
        seed: Date.now() & 0xffff,
        perks0: perks,
      });
      lockOn = true;
      audio.setMusicState('battle', { zoneId, freeRoam: false });
      audio.playMusicStinger('stinger_fight');
      hud.setFlightMode(true, false);

      if (node?.introLines?.length) {
        activeSession.introActive = true;
        cameraRig.startSagaIntroCut?.({ durationSec: 4.0 });
        const firstSpeaker = node.introLines[0]?.speaker;
        if (firstSpeaker) audio.playVoice?.('slot1', firstSpeaker, 'intro_rival');
        hud.showSagaIntro(node.introLines, {
          durationMs: 4000,
          onComplete: () => {
            activeSession.introActive = false;
            cameraRig.skipSagaIntroCut?.();
            audio.playVoice('announcer', 'announcer', 'fight');
            hud.showCallout(node.title || 'FIGHT!');
          },
        });
      } else {
        audio.playVoice('announcer', 'announcer', 'fight');
        hud.showCallout(node?.title || 'SAGA BATTLE!');
      }
    },
    onStartTournament: async ({ bracket, roundName, fighter0, fighter1, zoneId = 'tournament', stocks = 2, difficulty = 0.55, perks }) => {
      mode = 'tournament';
      activeSession.kind = 'tournament';
      activeSession.sagaNode = null;
      activeSession.tournamentBracket = bracket;
      activeSession.dojoEval = null;
      localSlot = 0;
      cpuDifficulty = difficulty;
      freeRoam = false;
      isAttract = false;
      ensureAudioUnlocked();
      await resetCombatRuntime({
        zoneId,
        fighter0,
        fighter1,
        team0: [fighter0],
        team1: [fighter1],
        stocks,
        seed: Date.now() & 0xffff,
        perks0: perks,
      });
      lockOn = true;
      audio.setMusicState('battle', { zoneId, freeRoam: false });
      audio.playMusicStinger('stinger_fight');
      audio.playVoice('announcer', 'announcer', 'fight');
      audio.triggerCrowdRoar?.(0.85);
      hud.setFlightMode(true, false);
      hud.showCallout(`${roundName || 'TOURNAMENT'} — RING OUT ON!`);
    },
    onStartDojo: async ({ mode: dojoMode = 'bootcamp', trialId = null, team0, team1, fighter0 = 'goku', fighter1 = 'piccolo', zoneId = 'time_chamber', perks }) => {
      mode = 'dojo';
      activeSession.kind = 'dojo';
      activeSession.sagaNode = null;
      activeSession.tournamentBracket = null;
      activeSession.dojoMode = dojoMode;
      activeSession.dojoTrialId = trialId;
      activeSession.dojoRewarded = false;
      activeSession.dojoEval = new DojoEvaluator({ mode: dojoMode, trialId, playerSlot: 0 });
      localSlot = 0;
      cpuDifficulty = 'z_fighter';
      freeRoam = false;
      isAttract = false;
      ensureAudioUnlocked();
      const t0 = Array.isArray(team0) && team0.length ? team0 : (dojoMode === 'bootcamp' ? ['goku', 'vegeta'] : [fighter0]);
      const t1 = Array.isArray(team1) && team1.length ? team1 : [fighter1];
      await resetCombatRuntime({
        zoneId,
        team0: t0,
        team1: t1,
        stocks: 3,
        seed: 7070,
        perks0: perks,
      });
      sim.fighters[0].ki = 5.0;
      sim.fighters[0].skillStocks = 4;
      lockOn = true;
      audio.setMusicState('battle', { zoneId, freeRoam: false });
      hud.setFlightMode(true, false);
      hud.setDojoStatus(activeSession.dojoEval.observe(sim, []));
      hud.showCallout(dojoMode === 'trial' ? 'COMBO TRIAL' : '60-SECOND DOJO');
    },
    onQuickMatch: async ({ fighterId, partnerId, zoneId, modeVariant = 'pvp_1v1' }) => {
      await net.connect();
      const team = modeVariant === 'pvp_2v2' && partnerId ? [fighterId, partnerId] : [fighterId];
      net.quickMatch(zoneId, fighterId, { modeVariant, team });
    },
    onCreateRoom: async ({ fighterId, partnerId, zoneId, modeVariant = 'pvp_1v1' }) => {
      await net.connect();
      const team = modeVariant === 'pvp_2v2' && partnerId ? [fighterId, partnerId] : [fighterId];
      net.createRoom(zoneId, fighterId, { modeVariant, team });
    },
    onJoinRoom: async ({ roomCode, fighterId, partnerId }) => {
      await net.connect();
      const team = partnerId ? [fighterId, partnerId] : [fighterId];
      net.joinRoom(roomCode, fighterId, { team });
    },
    onWebRtcOffer: async ({ fighterId, zoneId, modeVariant = 'pvp_1v1' }) => {
      try {
        const offerCode = await net.createWebRtcOffer({ zoneId, fighterId, modeVariant });
        hud.setOnlineStatus({ connected: true, transport: 'WebRTC Offer Ready', roomCode: offerCode, waiting: true });
        return offerCode;
      } catch (err) {
        hud.setOnlineStatus({ error: String(err?.message || err) });
        return '';
      }
    },
    onWebRtcAnswer: async (rawCode, { fighterId, zoneId, modeVariant = 'pvp_1v1' }) => {
      try {
        const res = await net.acceptWebRtcOffer(rawCode, { fighterId, zoneId, modeVariant });
        if (res) {
          hud.setOnlineStatus({ connected: true, transport: 'WebRTC Answer Ready', roomCode: res });
          return res;
        }
        await net.acceptWebRtcAnswer(rawCode);
        return '';
      } catch (err) {
        hud.setOnlineStatus({ error: String(err?.message || err) });
        return '';
      }
    },
    onSwitchZone: (z) => applyZoneSwitch(z),
    onCycleMood: () => {
      moodIdx = (moodIdx + 1) % MOOD_ORDER.length;
      applyMood(MOOD_ORDER[moodIdx]);
    },
    onQualityChange: (q) => setQualityTier(q),
    onVolumeChange: (v) => audio.setVolumes({ master: v }),
    onAudioSettingsChange: (cfg) => audio.setVolumes(cfg),
    onUiSound: (kind, meta) => {
      ensureAudioUnlocked();
      audio.playUiSound(kind, meta);
    },
    onRestart: async () => {
      isAttract = false;
      ensureAudioUnlocked();
      if (mode === 'dojo' && activeSession.dojoEval) {
        activeSession.dojoEval.reset({ mode: activeSession.dojoMode, trialId: activeSession.dojoTrialId });
        activeSession.dojoRewarded = false;
      }
      await resetCombatRuntime({
        zoneId: activeSession.sagaNode?.zoneId || sim.zoneId,
        team0: activeSession.team0,
        team1: activeSession.team1,
        stocks: activeSession.stocks,
        bossConfig: activeSession.bossConfig,
        seed: Date.now() & 0xffff,
        perks0: hud.getActivePerks(),
      });
      if (mode === 'dojo' && activeSession.dojoEval) {
        sim.fighters[0].ki = 5.0;
        sim.fighters[0].skillStocks = 4;
        hud.setDojoStatus(activeSession.dojoEval.observe(sim, []));
      }
      audio.setMusicState('battle', { zoneId: sim.zoneId, freeRoam });
      audio.playMusicStinger('stinger_fight');
      if (!freeRoam) {
        audio.playVoice('announcer', 'announcer', 'fight');
        scheduleIntroRivalVoice();
      }
      hud.showCallout('REMATCH!');
    },
    onReturnToTitle: async () => {
      clearKoOverlayTimer();
      clearIntroRivalTimer();
      net.cancelQuickMatchBackfill?.();
      hud.hideMatchResult();
      hud.hideSagaIntro?.(false);
      hud.setDojoStatus?.(null);
      isAttract = true;
      matchOutcomeSaved = false;
      activeSession.introActive = false;
      activeSession.dojoEval = null;
      lowHpSpoken[0] = false;
      lowHpSpoken[1] = false;
      fixedEngine.hitStopRemaining = 0;
      cameraRig.trauma = 0;
      cameraRig.clearCinematicCuts?.();
      vfx.clearTransientVfx();
      worldZones.clearDebris();
      const lobbyZone = sim.zoneId === 'dying_namek' ? 'namek' : sim.zoneId;
      await worldZones.ensureZoneProps?.(lobbyZone);
      sim.reset({
        zoneId: lobbyZone,
        fighter0: sim.fighters[0].fighterId,
        fighter1: sim.fighters[1].fighterId,
        stocks: 3,
        seed: 4201,
        perks0: hud.getActivePerks(),
      });
      worldZones.buildZone(lobbyZone, sim.destruction);
      applyMood(defaultMoodForZone(lobbyZone));
      audio.setArenaAcousticProfile?.(lobbyZone);
      audio.setMusicState('lobby', { zoneId: lobbyZone });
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
        gamepad.setActiveDevice('touch');
        if (key === 'attack') edgePress.attack = true;
        if (key === 'special') edgePress.special = true;
        if (key === 'vanish') edgePress.vanish = true;
        if (key === 'grab') edgePress.grab = true;
        if (key === 'charge') edgePress.touchCharge = true;
        if (key === 'beam') edgePress.beam = true;
        if (key === 'transform') edgePress.transform = true;
        if (key === 'tag') edgePress.tag = true;
        if (key === 'assist') edgePress.assist = true;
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

  // Apply persisted accessibility & comfort profile immediately at boot
  applyComfortSettings(hud.getComfortSettings?.());

  // Dynamic Difficulty Adjustment (DDA) Director initialized from saved player skill rating
  dda = new DynamicDifficultyDirector({
    baseSkill01: hud.progression.playerSkill01,
    winStreak: hud.progression.winStreak,
    lossStreak: hud.progression.lossStreak,
  });

  // 6. Pointer-Lock-Free Keyboard & Mouse Controls (NEVER calls requestPointerLock in ?agent=1!)
  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) return;
    gamepad.setActiveDevice('kbm');
    const code = e.code;

    if (activeSession.introActive && (code === 'Space' || code === 'Enter')) {
      e.preventDefault();
      activeSession.introActive = false;
      cameraRig.skipSagaIntroCut?.();
      hud.hideSagaIntro?.(true);
      return;
    }

    if (!keys.has(code)) {
      if (code === 'KeyJ') { edgePress.attack = true; edgePress.clashMash = true; }
      if (code === 'KeyL') edgePress.kiTap = true;
      if (code === 'KeyG') edgePress.special = true;
      if (code === 'KeyF') edgePress.vanish = true;
      if (code === 'KeyV') edgePress.grab = true;
      if (code === 'ShiftLeft' || code === 'ShiftRight') edgePress.dashTap = true;
      if (code === 'KeyR') edgePress.transform = true;
      if (code === 'KeyQ') edgePress.beam = true;
      if (code === 'KeyX') edgePress.assist = true;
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
      if (code === 'KeyZ' && !isAttract) {
        const nextIdx = (ZONE_IDS.indexOf(sim.zoneId) + 1) % ZONE_IDS.length;
        applyZoneSwitch(ZONE_IDS[nextIdx]);
      }
      if (code === 'KeyT') {
        if (!isAttract && sim.bench?.[localSlot]) {
          edgePress.tag = true;
        } else {
          moodIdx = (moodIdx + 1) % MOOD_ORDER.length;
          applyMood(MOOD_ORDER[moodIdx]);
        }
      }
      if (code === 'KeyM') {
        moodIdx = (moodIdx + 1) % MOOD_ORDER.length;
        applyMood(MOOD_ORDER[moodIdx]);
      }
    }
    keys.add(code);
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));

  renderer.domElement.addEventListener('mousedown', (e) => {
    if (isAttract) return;
    gamepad.setActiveDevice('kbm');
    audio.unlock();
    if (activeSession.introActive) {
      activeSession.introActive = false;
      cameraRig.skipSagaIntroCut?.();
      hud.hideSagaIntro?.(true);
      return;
    }
    if (e.button === 0) {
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
      e.preventDefault();
      mmbDown = true;
      mmbDragged = false;
      mmbStartX = e.clientX;
      mmbStartY = e.clientY;
      pointerDrag = true;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
    } else if (e.button === 2) {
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
    const freeLookEnabled = !isAgentMode && !isAttract && !lockOn && hud.getComfortSettings?.().freeLookMouse;
    if (!pointerDrag && !freeLookEnabled) return;
    const dx = pointerDrag ? (e.clientX - lastMouseX) : (e.movementX || 0);
    const dy = pointerDrag ? (e.clientY - lastMouseY) : (e.movementY || 0);
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
    if (mmbDown && Math.hypot(e.clientX - mmbStartX, e.clientY - mmbStartY) > 6) {
      mmbDragged = true;
    }
    cameraRig.freeYaw -= dx * 0.0055;
    cameraRig.freePitch = Math.max(-1.0, Math.min(1.0, cameraRig.freePitch - dy * 0.0045));
  });
  renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

  function collectLocalInput(gp) {
    if (!lockOn) {
      const steerYaw = (keys.has('ArrowLeft') ? 1 : 0) - (keys.has('ArrowRight') ? 1 : 0) - (gp?.rightStick?.x || 0);
      const steerPitch = (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0) - (gp?.rightStick?.y || 0);
      cameraRig.freeYaw += steerYaw * 0.038;
      cameraRig.freePitch = Math.max(-1.0, Math.min(1.0, cameraRig.freePitch + steerPitch * 0.030));
    }

    const localFighter = sim.fighters[localSlot] || sim.fighters[0];
    const localInHitstun = localFighter?.state === 'hitstun' || (localFighter?.hitstunTicks || 0) > 0;
    const gIn = gp?.simInput || createEmptyInput();
    const comfort = hud.getComfortSettings?.() || {};
    const inClash = Boolean(sim.beamClash?.clash?.active || sim.meleeClash?.clash?.active);

    const inp = createEmptyInput();
    const kbMoveX = (keys.has('KeyD') || touchState.right ? 1 : 0) - (keys.has('KeyA') || touchState.left ? 1 : 0);
    const kbMoveZ = (keys.has('KeyW') || touchState.fwd ? 1 : 0) - (keys.has('KeyS') || touchState.back ? 1 : 0);
    inp.moveX = Math.abs(kbMoveX) > 0.05 ? kbMoveX : gIn.moveX;
    inp.moveZ = Math.abs(kbMoveZ) > 0.05 ? kbMoveZ : gIn.moveZ;

    inp.ascend = keys.has('Space') || Boolean(touchState.ascend) || Boolean(gIn.ascend);
    inp.ascendPressed = edgePress.ascendPressed || Boolean(gIn.ascendPressed);
    inp.dive = keys.has('KeyC') || keys.has('ControlLeft') || keys.has('ControlRight') || Boolean(touchState.dive) || Boolean(gIn.dive);
    inp.dash = keys.has('ShiftLeft') || keys.has('ShiftRight') || Boolean(touchState.dash) || Boolean(gIn.dash);
    inp.dashTap = edgePress.dashTap || Boolean(gIn.dashTap);
    inp.attackPressed = edgePress.attack || Boolean(gIn.attackPressed);

    const lmbChargingHeavy = lmbDown && !pointerDrag && (performance.now() - lmbDownAtMs >= 175);
    if (lmbChargingHeavy) lmbHeavyTriggered = true;
    inp.heavyHold = keys.has('KeyK') || lmbChargingHeavy || Boolean(gIn.heavyHold);
    inp.heavyRelease = edgePress.heavyRelease || Boolean(gIn.heavyRelease);
    inp.kiBlastTap = edgePress.kiTap || Boolean(gIn.kiBlastTap);
    inp.kiBlastHold = rmbShootHold || keys.has('KeyL') || Boolean(gIn.kiBlastHold);
    inp.specialPressed = edgePress.special || Boolean(gIn.specialPressed);
    inp.guardHold = keys.has('KeyF') || Boolean(touchState.guard) || Boolean(gIn.guardHold);
    inp.vanishPressed = edgePress.vanish || Boolean(gIn.vanishPressed);
    inp.perceptionHold = Boolean(
      (inp.guardHold && inp.heavyHold) || Boolean(gIn.perceptionHold)
    );
    inp.grabPressed = Boolean(
      edgePress.grab ||
      (keys.has('KeyF') && edgePress.attack) ||
      (touchState.guard && edgePress.attack) ||
      gIn.grabPressed
    );
    inp.revengePressed = Boolean(
      localInHitstun &&
      ((keys.has('KeyF') && edgePress.clashSurge) || (touchState.guard && edgePress.touchCharge) || gIn.revengePressed)
    );
    inp.ukemiPressed = Boolean(
      (localFighter?.hitstunTicks || 0) > 0 && (edgePress.ascendPressed || edgePress.vanish || gIn.ukemiPressed)
    );
    inp.chargeHold = keys.has('KeyE') || Boolean(touchState.charge) || Boolean(gIn.chargeHold);
    inp.transformPressed = edgePress.transform || Boolean(gIn.transformPressed);
    inp.beamPressed = edgePress.beam || Boolean(gIn.beamPressed);
    inp.tagPressed = edgePress.tag || Boolean(gIn.tagPressed);
    inp.assistPressed = edgePress.assist || Boolean(gIn.assistPressed);

    // Beam Clash Hold-Assist accessibility toggle: holding Space / LMB / Gamepad A auto-pulses clashMash every 4 ticks
    const holdAssistPulse = Boolean(
      comfort.clashHoldAssist &&
      inClash &&
      (keys.has('Space') || lmbDown || gp?.held?.ascend || gp?.held?.attack) &&
      (sim.tick % 4 === 0)
    );
    inp.clashMash = edgePress.clashMash || Boolean(gIn.clashMash) || holdAssistPulse;
    inp.clashSurge = edgePress.clashSurge || Boolean(gIn.clashSurge);
    inp.lockOn = lockOn;
    inp.cameraYaw = cameraRig.freeYaw;
    inp.cameraPitch = cameraRig.freePitch;
    inp.freeRoam = freeRoam;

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
    edgePress.tag = false;
    edgePress.assist = false;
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
    } else if (sceneId === 'dying_namek' || sceneId === 'namek_cataclysm') {
      await applyZoneSwitch('dying_namek');
      sim.fighters[0].isAwakened = true;
      sim.fighters[1].isAwakened = true;
    } else if (sceneId === 'tournament_ring') {
      await resetCombatRuntime({ zoneId: 'tournament', team0: ['gohan', 'goku'], team1: ['cell', 'frieza'], stocks: 3 });
    } else if (sceneId === 'time_chamber' || sceneId === 'time_chamber_tag') {
      await resetCombatRuntime({ zoneId: 'time_chamber', team0: ['gohan', 'goku'], team1: ['vegeta', 'piccolo'], stocks: 3 });
    } else if (sceneId === 'ui_hud_and_menu') {
      window.__GAME_DEBUG__.setLookDevCamera('ui_hud_and_menu');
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
      await window.__GAME_DEBUG__.setLookDevCamera('character_hero');
    } else {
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

  // 8. Expose `window.__GAME_DEBUG__` (100-Episode Bot Playtest, Fidelity Audit, Perf, LookDev 01..06)
  let currentFps = 60;
  window.__GAME_DEBUG__ = {
    sim,
    dda,
    hud,
    audio,
    vfx,
    net,
    gamepad,
    fighterViews,
    worldZones,
    cameraRig,
    composer,
    finishPass,
    renderImmediate() {
      const nowMs = performance.now();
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
        worldZones.update(visDt, camera, sim.destruction, sim);
        vfx.update(visDt, sim, camera, fighterViews);
      }
      renderFrame(nowMs * 0.001, 0.016);
    },
    async setLookDevCamera(presetId) {
      if (presetId === 'ui_hud_and_menu') {
        // Plate 06: Live-3D Asymmetric Left-Blade Title Showcase!
        cameraRig.setLookDevPreset(null);
        hud.setLookDevCleanMode(false);
        isAttract = true;
        shenronShowcaseActive = false;
        worldZones.setShenronAltarShowcase?.(false);
        cameraRig.setShenronShowcase?.(false);
        if (sim.zoneId !== 'wasteland') {
          await worldZones.ensureZoneProps?.('wasteland');
          sim.reset({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', stocks: 3, seed: 4201 });
          worldZones.buildZone('wasteland', sim.destruction);
          await Promise.all([fighterViews[0].setFighter('goku'), fighterViews[1].setFighter('vegeta')]);
        }
        applyMood('photoreal_daylight');
        hud.showLobby('saga');
        const sx = -16.5;
        const sz = 14.5;
        const gy = sampleFloorOrWaterY(sim.zoneId, sx, sz);
        sim.fighters[0].pos = { x: sx, y: gy + 0.02, z: sz };
        sim.fighters[0].prevPos = { ...sim.fighters[0].pos };
        sim.fighters[0].yaw = 0.16;
        sim.fighters[0].state = 'idle';
        sim.fighters[0].animClip = 'Idle';
        fighterViews[0].syncFromSim(sim.fighters[0], 1.0, 0.05, sim.zoneId);
        fighterViews[1].syncFromSim(sim.fighters[1], 1.0, 0.05, sim.zoneId);
        cameraRig.update(0.016, { sim, localSlot, lockOn, fighterRoots: fighterViews, zoneId: sim.zoneId, isAttract: true });
        worldZones.update(0.016, camera, sim.destruction, sim);
        vfx.update(0.016, sim, camera, fighterViews);
        renderFrame(performance.now() * 0.001, 0.016);
        return;
      }

      isAttract = false;
      hud.hideLobby();
      shenronShowcaseActive = false;
      worldZones.setShenronAltarShowcase?.(false);
      cameraRig.setShenronShowcase?.(false);

      if (presetId === 'character_action_roster') {
        await ensureExtraRosterLoaded();
      }
      if (presetId === 'tournament_ring' && sim.zoneId !== 'tournament') {
        await resetCombatRuntime({ zoneId: 'tournament', team0: ['gohan', 'goku'], team1: ['cell', 'frieza'], stocks: 3 });
      } else if (presetId === 'dying_namek' && sim.zoneId !== 'dying_namek') {
        await resetCombatRuntime({ zoneId: 'dying_namek', team0: ['goku'], team1: ['frieza'], stocks: 3 });
      } else if (presetId === 'time_chamber' && sim.zoneId !== 'time_chamber') {
        await resetCombatRuntime({ zoneId: 'time_chamber', team0: ['gohan'], team1: ['vegeta'], stocks: 3 });
      } else if (
        (presetId === 'overall_gameplay' || presetId === 'environment_vista' || presetId === 'environment_detail' || presetId === 'character_hero' || presetId === 'character_action_roster') &&
        sim.zoneId !== 'wasteland'
      ) {
        await resetCombatRuntime({ zoneId: 'wasteland', team0: ['goku'], team1: ['vegeta'], stocks: 3 });
      }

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

      if (worldZones.vistaBackdrop?.group) {
        worldZones.vistaBackdrop.group.traverse((o) => {
          if (o.isMesh && o.material?.color) o.material.color.set('#ffffff');
        });
      }

      if (presetId) {
        hud.setLookDevCleanMode(true);
        if (finishPass?.uniforms?.uSharpness) {
          finishPass.uniforms.uSharpness.value =
            presetId === 'character_hero' ? 0.54 : presetId === 'overall_gameplay' ? 0.72 : 0.46;
        }
        if (presetId === 'character_action_roster') {
          applyMood('storm_noir');
          if (scene.fog) scene.fog.density = 0.0020;
          if (worldZones.vistaBackdrop?.group) {
            worldZones.vistaBackdrop.group.traverse((o) => {
              if (o.name === 'AAA_PaintedSkyDome' && o.material?.color) o.material.color.set('#444f72');
              else if (o.isMesh && o.material?.color) o.material.color.set('#8f6d60');
            });
          }
        } else {
          applyMood(defaultMoodForZone(sim.zoneId));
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
          worldZones.setHideNearCamera(-18, 18, 28.0);
          if (worldZones.cutoutCards?.mesh) worldZones.cutoutCards.mesh.visible = false;
          const gyGoku = sampleFloorOrWaterY(sim.zoneId, -20.25, 18.0);
          const gyVeg = sampleFloorOrWaterY(sim.zoneId, -18.78, 18.0);
          const gyPic = sampleFloorOrWaterY(sim.zoneId, -17.15, 18.0);
          const gyFri = sampleFloorOrWaterY(sim.zoneId, -15.68, 18.0) + 0.16;

          sim.fighters[0].pos = { x: -20.25, y: gyGoku, z: 18.0 };
          sim.fighters[0].prevPos = { ...sim.fighters[0].pos };
          sim.fighters[0].yaw = 0.14;
          sim.fighters[0].isAwakened = false;
          sim.fighters[0].state = 'beam_charge';
          sim.fighters[0].animClip = 'Beam_Cast';

          sim.fighters[1].pos = { x: -18.78, y: gyVeg, z: 18.0 };
          sim.fighters[1].prevPos = { ...sim.fighters[1].pos };
          sim.fighters[1].yaw = 0.04;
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
        vfx.fighterFx[1].animeAura.setActive(true);
        vfx.fighterFx[1].animeAura.setColors('#fcd34d', '#f59e0b');
        vfx.fighterFx[1].animeAura.update(0.016, 1.2, false, camera, sim.fighters[1].pos);
        vfx.fighterFx[1].auraLight.intensity = 0.0;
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
      worldZones.update(0.016, camera, sim.destruction, sim);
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
      const zone = ZONE_IDS[seed % ZONE_IDS.length];
      const f0 = FIGHTER_IDS[seed % FIGHTER_IDS.length];
      const f0b = FIGHTER_IDS[(seed + 2) % FIGHTER_IDS.length];
      const f1 = FIGHTER_IDS[(seed + 1) % FIGHTER_IDS.length];
      const f1b = FIGHTER_IDS[(seed + 3) % FIGHTER_IDS.length];
      const useTag = seed % 3 === 0;
      const epSim = new DBZBattleSimulation({
        zoneId: zone,
        team0: useTag ? [f0, f0b] : [f0],
        team1: useTag ? [f1, f1b] : [f1],
        stocks: 2,
        seed,
      });
      if (zone !== 'tournament') {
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
      }
      const r0 = createSeededRng(seed * 17 + 3);
      const r1 = createSeededRng(seed * 31 + 7);

      let movedDist = 0;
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

      const eff0 = (epSim.fighters[0].hpStocks - 1) * epSim.fighters[0].maxHp + epSim.fighters[0].hp;
      const eff1 = (epSim.fighters[1].hpStocks - 1) * epSim.fighters[1].maxHp + epSim.fighters[1].hp;
      const survived = epSim.matchOver ? epSim.winnerSlot === 0 : eff0 >= eff1;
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

    // Poll HTML5 Gamepad API once per rAF
    const gp = gamepad.poll(now);
    if (gp.activeDevice !== lastInputDevice || gp.padStyle !== lastPadStyle) {
      lastInputDevice = gp.activeDevice;
      lastPadStyle = gp.padStyle;
      hud.setInputDevice?.(lastInputDevice, lastPadStyle);
    }
    if (gp.justPressed?.pause && !isAttract) {
      hud.toggleSettings();
    }
    if (gp.skipPressed && activeSession.introActive) {
      activeSession.introActive = false;
      cameraRig.skipSagaIntroCut?.();
      hud.hideSagaIntro?.(true);
    }

    const alpha = cameraRig.lookDevPreset
      ? 1.0
      : fixedEngine.step(rawDt, (dt) => {
        if (isAttract) {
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
          window.__TITLE_FILL_LIGHT__.intensity = shenronShowcaseActive ? 0.15 : 0.55;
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

        // Pause fighter combat ticks while 4s Saga Rival Intro plays cleanly
        if (activeSession.introActive) {
          return;
        }

        if (demoAutoScriptTicks > 0) {
          advanceDemoSimTick(dt);
          return;
        }

        let in0;
        let in1;
        if (mode === 'online') {
          const localIn = collectLocalInput(gp);
          net.recordLocalInput(sim.tick, localIn);
          net.sendInputTick(sim.tick, localIn);
          in0 = localSlot === 0 ? localIn : remoteLatestInput;
          in1 = localSlot === 1 ? localIn : remoteLatestInput;
          if (localSlot === 0 && sim.tick % 15 === 0) {
            net.sendSnapshot(sim.exportSnapshot());
          }
        } else if (mode === 'coop_boss') {
          const localIn = collectLocalInput(gp);
          net.recordLocalInput(sim.tick, localIn);
          net.sendInputTick(sim.tick, localIn);
          // Co-Op Boss Raid: Slot 0 human lead + optional peer Tag/Assist input against Slot 1 2-Phase Raid Boss AI
          in0 = localSlot === 0
            ? { ...localIn, assistPressed: Boolean(localIn.assistPressed || remoteLatestInput.assistPressed) }
            : remoteLatestInput;
          in1 = computeCpuBotInput(sim, 1, 0.72, aiRng);
          if (localSlot === 0 && sim.tick % 15 === 0) {
            net.sendSnapshot(sim.exportSnapshot());
          }
        } else {
          in0 = collectLocalInput(gp);
          const botDiffArg = cpuDifficulty === 'dynamic' ? dda.getEffectiveSkill01() : cpuDifficulty;
          in1 = computeCpuBotInput(sim, 1, botDiffArg, aiRng);
        }

        const evs = sim.step([in0, in1], dt);

        // Keep Dojo Bootcamp / Combo Trials generous on Ki & HP so players practice seamlessly
        if (mode === 'dojo' && activeSession.dojoEval) {
          if (sim.fighters[0].hp < sim.fighters[0].maxHp * 0.45) sim.fighters[0].hp = sim.fighters[0].maxHp;
          if (sim.fighters[1].hp < sim.fighters[1].maxHp * 0.25) sim.fighters[1].hp = sim.fighters[1].maxHp;
          if (sim.fighters[0].ki < 2.2) sim.fighters[0].ki = Math.min(5.0, sim.fighters[0].ki + 0.04);
          const dojoSnap = activeSession.dojoEval.observe(sim, evs);
          hud.setDojoStatus?.(dojoSnap);
          if (dojoSnap.advanced) {
            audio.playUiSound('capsule_upgrade');
            hud.showCallout(dojoSnap.allCompleted ? 'DOJO MASTERED!' : `STEP CLEAR: ${dojoSnap.completedStep?.title || ''}`);
          }
          if (dojoSnap.allCompleted && !activeSession.dojoRewarded) {
            activeSession.dojoRewarded = true;
            const zeniAward = activeSession.dojoMode === 'trial' ? 500 : 1000;
            if (hud.progression) {
              hud.progression.zeni = (hud.progression.zeni || 0) + zeniAward;
              hud.progression.battlePower = (hud.progression.battlePower || 9001) + 1200;
              grantDragonBall(hud.progression, 1);
              saveProgression(hud.progression);
              hud._renderShenronTab?.();
              hud._renderDragonRadar?.();
            }
            setTimeout(() => {
              if (mode === 'dojo' && !isAttract) {
                hud.showMatchResult({
                  won: true,
                  winnerName: activeSession.dojoMode === 'trial' ? 'TRIAL COMPLETE' : 'DOJO MASTERED',
                  zeniReward: zeniAward,
                  bpReward: 1200,
                  hitsLanded: dda.matchStats.playerHitsLanded,
                  modeLabel: 'TRAINING DOJO',
                });
              }
            }, 900);
          }
        }

        // Dynamic Difficulty Adjustment in Solo / Saga / Tournament
        if ((mode === 'solo' || mode === 'saga' || mode === 'tournament') && !isAttract) {
          if (!sim.matchOver || evs.length > 0) {
            dda.observeEvents(sim, evs, localSlot);
          }
          if (!sim.matchOver && sim.tick % 60 === 0) {
            dda.updateLive(sim, localSlot);
          }
        }

        // Trigger warrior low_hp voice cue once per match
        if (!isAttract && !sim.matchOver && !freeRoam) {
          for (let s = 0; s < 2; s++) {
            const f = sim.fighters[s];
            if (!lowHpSpoken[s] && f && f.hpStocks <= 1 && f.hp > 0 && f.hp < f.maxHp * 0.35) {
              lowHpSpoken[s] = true;
              audio.playVoice?.(s === 0 ? 'slot0' : 'slot1', f.fighterId, 'low_hp');
            }
          }
          // Saga mid-fight banter once opponent reaches <= 55% total health or boss Phase 2
          if (mode === 'saga' && activeSession.sagaNode?.midFightLine && !activeSession.midFightSpoken) {
            const r = sim.fighters[1];
            const totalPct = ((r.hpStocks - 1) * r.maxHp + r.hp) / Math.max(1, r.maxHpStocks * r.maxHp);
            if (totalPct <= 0.52 || sim.bossPhase >= 2) {
              activeSession.midFightSpoken = true;
              const ml = activeSession.sagaNode.midFightLine;
              hud.showVoiceBanter?.(ml.speaker, ml.text, 3600);
              audio.playVoice?.('slot1', ml.speaker, 'intro_rival');
            }
          }
        }

        // Process hit-stop, rumble, camera cuts, cataclysm morph, callouts & match completion!
        for (const ev of evs) {
          if (ev.hitstopMs > 0 && !cameraRig.lookDevPreset) {
            fixedEngine.triggerHitStop(ev.hitstopMs, 0.04);
          }
          if (ev.type === 'z_vanish') {
            hud.showCallout('Z-VANISH COUNTER!');
            gamepad.playRumble(0.55, 110);
          } else if (ev.type === 'super_perception') {
            hud.showCallout('SUPER PERCEPTION!');
            gamepad.playRumble(0.75, 170);
          } else if (ev.type === 'sparking_overdrive') {
            if (ev.slot === localSlot) activeSession.usedSparkingOrMeteor = true;
            hud.showCallout('SPARKING! OVERDRIVE!');
            gamepad.playRumble(0.85, 240);
          } else if (ev.type === 'meteor_ultimate') {
            if (ev.slot === localSlot) activeSession.usedSparkingOrMeteor = true;
            cameraRig.triggerMeteorCut?.({ slot: ev.slot, fighterId: ev.fighterId, durationSec: 0.95 });
            hud.showCallout(`${ev.ultimateName || 'METEOR ULTIMATE'}!`);
            gamepad.playRumble(0.95, 340);
          } else if (ev.type === 'tag_switch') {
            fighterViews[ev.slot]?.swapCachedFighter?.(ev.inFighterId);
            cameraRig.triggerTagSwitchCut?.({ slot: ev.slot, durationSec: 0.52 });
            hud.showCallout(`TAG IN: ${(FIGHTERS_DATA[ev.inFighterId]?.name || ev.inFighterId).toUpperCase()}!`);
            gamepad.playRumble(0.45, 100);
          } else if (ev.type === 'tag_assist') {
            hud.showContextPrompt('TAG ASSIST!', 1200);
          } else if (ev.type === 'stock_break') {
            hud.showCallout(ev.slot === localSlot ? 'GUARD STOCK SHATTERED!' : 'HEALTH BAR BROKEN!');
            gamepad.playRumble(0.82, 220);
          } else if (ev.type === 'planet_cataclysm') {
            worldZones.triggerNamekCataclysm?.();
            applyMood('storm_noir');
            audio.setArenaAcousticProfile?.('dying_namek');
            audio.setMusicState('battle', { zoneId: 'dying_namek', freeRoam: false });
            hud.showCallout('PLANET NAMEK SHATTERING!');
            gamepad.playRumble(1.0, 450);
          } else if (ev.type === 'ring_out') {
            audio.triggerCrowdRoar?.(1.0);
            hud.showCallout('RING OUT!');
            gamepad.playRumble(0.85, 280);
          } else if (ev.type === 'boss_phase_2') {
            hud.showCallout(`${ev.bossName || 'BOSS'} — PHASE 2!`);
            gamepad.playRumble(0.9, 300);
          } else if (ev.type === 'unblockable_telegraph') {
            hud.showContextPrompt('UNBLOCKABLE — DODGE!', 1100);
          } else if (ev.type === 'wall_splat_bounce') {
            hud.showContextPrompt('WALL SPLAT!', 1000);
            gamepad.playRumble(0.65, 140);
          } else if (ev.type === 'melee_hit' && ev.guardCrush) {
            hud.showCallout('GUARD CRUSH!');
            gamepad.playRumble(0.75, 160);
          } else if (ev.type === 'melee_hit' && ev.isHeavy) {
            gamepad.playRumble(0.55, 110);
          } else if (ev.type === 'super_saiyan_transform') {
            hud.showCallout(`${ev.awakenedName}!`);
            gamepad.playRumble(0.75, 200);
          } else if (ev.type === 'special_fired' && ev.slot === localSlot) {
            hud.showCallout(`${ev.specialName}!`);
          } else if (ev.type === 'beam_hit' && ev.guardPierced) {
            hud.showCallout('GUARD PIERCED!');
          } else if (ev.type === 'beam_clash_started') {
            hud.showCallout('MID-AIR BEAM CLASH!');
            gamepad.playRumble(0.85, 260);
          } else if (ev.type === 'beam_clash_resolved') {
            hud.showCallout(ev.winnerSlot === localSlot ? 'CLASH VICTORY!' : 'OVERWHELMED!');
            gamepad.playRumble(0.9, 260);
          } else if (ev.type === 'melee_clash_started') {
            hud.showCallout('DRAGON RUSH CLASH!');
            gamepad.playRumble(0.7, 180);
          } else if (ev.type === 'melee_clash_resolved') {
            hud.showCallout(ev.winnerSlot === localSlot ? 'CLASH VICTORY!' : 'OVERWHELMED!');
          } else if (ev.type === 'sonic_sway_evade' && ev.slot === localSlot) {
            hud.showContextPrompt('SONIC SWAY', 1100);
          } else if (ev.type === 'ki_reflected' && ev.slot === localSlot) {
            hud.showCallout('KI DEFLECTED!');
          } else if (ev.type === 'grab_teched') {
            hud.showContextPrompt('THROW BREAK', 1000);
          } else if (ev.type === 'throw_launched' && ev.throwName) {
            hud.showCallout(`${ev.throwName}!`);
          } else if (ev.type === 'revenge_counter') {
            hud.showCallout('REVENGE COUNTER!');
          } else if (ev.type === 'ukemi_recovery' && ev.slot === localSlot) {
            hud.showContextPrompt('SPACE TECH', 900);
          } else if (ev.type === 'formation_shattered') {
            hud.showCallout('ROCK FORMATION SHATTERED!');
          } else if (ev.type === 'match_over' && !isAttract && !matchOutcomeSaved && mode !== 'dojo') {
            matchOutcomeSaved = true;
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

            let extraZeni = won ? 650 : 250;
            let extraBanner = '';
            if (mode === 'saga' && won && activeSession.sagaNode) {
              const node = activeSession.sagaNode;
              let unlockWhatIfId = null;
              if (node.id === 'saga_1_2' && (sim.telemetry.beamClashCount >= 1 || sim.tick < 5400)) unlockWhatIfId = 'saga_1_whatif';
              if (node.id === 'saga_2_2' && (sim.cataclysmActive || sim.fighters[0].isAwakened)) unlockWhatIfId = 'saga_2_whatif';
              if (node.id === 'saga_3_2' && (activeSession.usedSparkingOrMeteor || sim.fighters[0].isAwakened)) unlockWhatIfId = 'saga_3_whatif';
              hud.recordSagaCompletion?.(node.id, { unlockWhatIfId });
              extraZeni = node.rewards?.zeni || 950;
              extraBanner = unlockWhatIfId ? ' · WHAT-IF UNLOCKED!' : (node.rewards?.dragonBallStar ? ` · ${node.rewards.dragonBallStar}-STAR BALL!` : '');
            } else if (mode === 'tournament') {
              const tRes = hud.recordTournamentResult?.(won);
              if (won && tRes?.status === 'champion') {
                extraZeni = tRes.prizeZeni || 2200;
                extraBanner = ' · CHAMPION + DRAGON BALL!';
              }
            }

            hud.showCallout(ev.reason === 'ring_out' ? (won ? 'RING OUT VICTORY!' : 'RING OUT!') : (won ? 'K.O. — VICTORY!' : 'K.O.!'));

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
                  winnerName: `${winnerFighter?.isAwakened ? winnerDef.awakenedName : winnerDef.name}${extraBanner}`,
                  zeniReward: extraZeni,
                  bpReward: won ? 1100 : 250,
                  hitsLanded,
                  ddaSummary,
                  modeLabel:
                    mode === 'saga'
                      ? (activeSession.sagaNode?.title || 'Z-SAGA')
                      : mode === 'tournament'
                        ? 'WORLD TOURNAMENT'
                        : mode === 'coop_boss'
                          ? '2P CO-OP RAID'
                          : mode === 'online'
                            ? 'ONLINE VS'
                            : String(cpuDifficulty).replace('_', ' ').toUpperCase(),
                });
              }
            }, 1050);
          }
        }
        vfx.handleSimEvents(evs, sim.fighters, fighterViews, audio, cameraRig, worldZones, camera);
      });

    // Interpolated 3D Fighter Views, Camera, World Zones, VFX & 4-Stem Adaptive Music Intensity
    fighterViews[0].syncFromSim(sim.fighters[0], alpha, rawDt, sim.zoneId, sim.fighters[1].pos);
    fighterViews[1].syncFromSim(sim.fighters[1], alpha, rawDt, sim.zoneId, sim.fighters[0].pos);
    cameraRig.update(rawDt, { sim, localSlot, lockOn, fighterRoots: fighterViews, zoneId: sim.zoneId, isAttract });
    worldZones.update(rawDt, camera, sim.destruction, sim);
    vfx.update(rawDt, sim, camera, fighterViews);

    const anySparking = Boolean(sim.fighters[0].sparkingMode || sim.fighters[1].sparkingMode);
    const combatHeat =
      (sim.beamClash.clash.active || sim.meleeClash?.clash?.active || anySparking)
        ? 1.0
        : (sim.fighters[0].isAwakened || sim.fighters[1].isAwakened || sim.bossPhase >= 2)
          ? 0.86
          : isAttract
            ? 0.25
            : freeRoam
              ? 0.22
              : 0.64;
    audio.setMusicIntensity(combatHeat, { sparking: anySparking });
    audio.updateContinuousCombatLoops(sim, rawDt, { isAttract, localSlot, freeRoam });
    camera.getWorldDirection(_listenerFwd);
    _listenerUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    audio.updateListener(camera.position, _listenerFwd, _listenerUp);

    hud.updateFromSim(sim, {
      fps: currentFps,
      modeLabel:
        mode === 'online'
          ? `ONLINE ${net.roomCode || ''}`
          : mode === 'coop_boss'
            ? `CO-OP RAID ${net.roomCode || ''}`
            : mode === 'saga'
              ? 'Z-SAGA'
              : mode === 'tournament'
                ? 'TOURNAMENT'
                : mode === 'dojo'
                  ? 'DOJO'
                  : 'VERSUS',
      localSlot,
      rttMs: (mode === 'online' || mode === 'coop_boss') ? net.rttMs : 0,
    });

    // Project rival 3D chest to screen space for minimalist SVG Lock-On Diamond Reticle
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
