/**
 * DRAGON BALL Z: SPARKING HORIZON (v18.0 AAA Evolution) — Main Three.js Client Entry Point.
 * Integrates ALL v18.0 Systems:
 *  - 7 Playable Sculpted Rigged Draco GLB Warriors (incl. Perfect Cell) + Verlet 9x12 Cloth Capes + 3-Slot Co-Op Pool
 *  - 6 Destructible Interactive Biomes (Wasteland, Namek, Tournament, Time Chamber, Cell Games Ring, Ruined West City)
 *  - Sparking! ZERO Combat Economy (Buffered LMB, Free-Flight Mouse Steer, 3-Cut Staged Pre-Match Cinema, Tempo-Adaptive AI)
 *  - Instant 0ms Manga Boot Loader + FighterZ Manga Hub & Dedicated Online Lobby + Illustrated 7-Tile Action Dock
 *  - 4-Tier Beat-Synced Cinema Audio + Arena PA Announcer Bus + Qwen3-TTS 1.7B Voices + >55% Chatter Reduction
 *  - Internet-First 4-Tier Online Multiplayer (Serverless MQTT-WSS Signaling + Dual-Channel WebRTC P2P, WS Relay,
 *    6-Frame Rollback w/ 30-Tick FNV-1a Checksums, 2P Co-Op Raid Sync, Instant Rematch & PEER_LEFT DDA Bot Backfill)
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

import {
  createAAARenderPipeline,
  createCalibratedLookDevCyclorama,
  installInternalBrowserPlayBridge,
  detectGraphicsBackend,
} from './rendering/aaa_render_kernel.mjs';
import { FixedTimestepEngine, AAAProceduralAudioStudio } from './core/aaa_gameplay_physics_audio.mjs';
import { DBZBattleSimulation, createEmptyInput } from './sim/battleSim.mjs';
import { sampleFloorOrWaterY } from './sim/math3d.mjs';
import { computeCpuBotInput, computeDisconnectTakeoverInput } from './sim/cpuBot.mjs';
import { DynamicDifficultyDirector } from './sim/dynamicDifficulty.mjs';
import { RollbackController } from './sim/rollbackNet.mjs';
import { FIGHTERS_DATA, ZONES_DATA, ZONE_IDS } from './sim/fightersData.mjs';
import { getRaidBossDef } from './sim/raidBoss.mjs';
import { createSeededRng } from './sim/prng.mjs';
import { DBZWorldZones } from './rendering/worldZones.mjs';
import { FighterView, createFighterViewPool } from './rendering/fighterView.mjs';
import { DBZCombatVFX } from './vfx/dbzCombatVfx.mjs';
import { DBZBattleCameraRig } from './camera/dbzCameraRig.mjs';
import { DBZBattleHud } from './ui/dbzHud.mjs';
import { createLoadingScreen } from './ui/loadingScreen.mjs';
import { isAgentCaptureMode } from './ui/onboardingRibbon.mjs';
import { NetClient, parseInviteRoomFromUrl, buildInviteRoomUrl } from './net/NetClient.mjs';
import { CAMPAIGN_CHAPTERS, evaluateCampaignResult } from './modes/campaignData.mjs';
import { markLowHpSpoken, hasLowHpSpoken } from './modes/banterSystem.mjs';
import { Z_SOUL_CATALOG, saveProgressionV2 } from './modes/progressionSystem.mjs';
import { summonShenronWish, awardDragonBall, ensureShenronState } from './modes/shenronAltar.mjs';
import { TournamentManager } from './modes/tournamentManager.mjs';
import { SurvivalManager } from './modes/survivalManager.mjs';
import { TrainingDirector } from './modes/trainingDirector.mjs';
import { installDebugAndLookDevBridge } from './core/debugAndLookDev.mjs';

const MOOD_ORDER = [
  'cell_games_noon',
  'west_city_dusk',
  'west_city_storm',
  'photoreal_daylight',
  'high_fantasy_day',
  'tournament_noon',
  'time_chamber_white',
  'volcanic_namek',
  'golden_hour',
  'storm_noir',
];

function moodForZone(zoneId, volcanic = false, storm = false) {
  if (zoneId === 'cell_games') return 'cell_games_noon';
  if (zoneId === 'west_city') return storm ? 'west_city_storm' : 'west_city_dusk';
  if (zoneId === 'namek') return volcanic ? 'volcanic_namek' : 'high_fantasy_day';
  if (zoneId === 'tournament') return 'tournament_noon';
  if (zoneId === 'time_chamber') return 'time_chamber_white';
  return 'photoreal_daylight';
}

function slotVoiceChannel(slot) {
  return slot === 0 ? 'slot0' : slot === 1 ? 'slot1' : 'slot2';
}

const DIFFICULTY_FLOOR_MAP = {
  rookie: 0.10,
  z_fighter: 0.22,
  super_warrior: 0.52,
  sparking_master: 0.84,
};

const MAJOR_CAPTION_CUES = new Set([
  'intro_rival',
  'awaken',
  'transform_tier2',
  'sparking_mode',
  'dramatic_finish',
  'beam_charge',
  'beam_charge_ssj',
  'beam_fire',
  'beam_fire_ssj',
  'special',
  'low_hp',
  'ko',
  'victory',
  'defeat',
  'select',
  'banter_gohan',
  'banter_goku',
  'banter_vegeta',
  'banter_trunks',
]);

function resolveAdaptiveBotConfig(difficultyPreset, ddaDirector, { floorBonus = 0 } = {}) {
  if (difficultyPreset === 'free_roam') return 'free_roam';
  const baseCfg = ddaDirector?.getBotConfig?.() || { skill01: 0.45, effectiveSkill01: 0.45, playerTempo01: 0.5 };
  if (difficultyPreset === 'dynamic' || typeof difficultyPreset === 'number') {
    const raw = typeof difficultyPreset === 'number'
      ? Math.max(difficultyPreset, baseCfg.skill01)
      : baseCfg.skill01;
    const clamped = +Math.max(0.05, Math.min(0.95, raw + floorBonus)).toFixed(3);
    return { ...baseCfg, skill01: clamped, effectiveSkill01: clamped };
  }
  const presetFloor = DIFFICULTY_FLOOR_MAP[difficultyPreset] ?? 0.52;
  const liveDelta = Math.max(-0.10, Math.min(0.10, (ddaDirector?.liveOffset || 0) * 0.55));
  const blended = +Math.max(presetFloor - 0.04, Math.min(0.95, presetFloor + liveDelta + floorBonus)).toFixed(3);
  return { ...baseCfg, skill01: blended, effectiveSkill01: blended };
}

function adaptLobbyStateForHud(lobby = null) {
  if (!lobby || typeof lobby !== 'object') return {};
  return {
    ...lobby,
    hostFighter: lobby.host?.fighterId ?? lobby.hostFighter ?? '',
    hostReady: Boolean(lobby.host?.ready ?? lobby.hostReady),
    guestFighter: lobby.guest?.fighterId ?? lobby.guestFighter ?? '',
    guestReady: Boolean(lobby.guest?.ready ?? lobby.guestReady),
  };
}

function resolveAnnouncerStartCue(zoneId, isCoop = false) {
  if (isCoop) return 'coop_raid';
  if (zoneId === 'cell_games') return 'cell_games';
  if (zoneId === 'west_city') return 'west_city';
  return 'fight';
}

function formatBattleModeLabel(modeName, { isCoop = false, freeRoam = false, team0 = null, team1 = null } = {}) {
  if (isCoop) return '2P CO-OP RAID';
  if (freeRoam) return 'FREE ROAM SANDBOX';
  if (modeName === 'campaign') return 'EPISODE SAGA';
  if (modeName === 'tournament') return 'WORLD TOURNAMENT';
  if (modeName === 'survival') return 'ZENKAI SURVIVAL';
  if (modeName === 'training') return 'TRAINING DOJO';
  if ((team0?.length || 1) > 1 || (team1?.length || 1) > 1) return '3V3 SQUAD BATTLE';
  return 'VERSUS BATTLE';
}

let _errorToastEl = null;
let _errorToastTimer = null;
function showOnlineErrorToast(message) {
  const cleanMsg = String(message || '').replace(/\p{Extended_Pictographic}/gu, '').trim();
  if (!cleanMsg || typeof document === 'undefined') return;
  if (!_errorToastEl) {
    _errorToastEl = document.createElement('div');
    _errorToastEl.id = 'dbz-net-error-toast';
    _errorToastEl.setAttribute('role', 'alert');
    _errorToastEl.style.cssText = [
      'position:fixed', 'top:76px', 'right:20px', 'z-index:75', 'max-width:360px',
      'padding:9px 14px', 'background:rgba(15,10,18,0.96)', 'color:#fee2e2',
      'border:2.5px solid #080a10', 'border-left:5px solid #ef4444',
      'box-shadow:5px 5px 0 #080a10', 'font-family:var(--dbz-ui,sans-serif)',
      'font-size:11px', 'font-weight:800', 'letter-spacing:0.06em', 'display:none',
      'pointer-events:none', 'text-transform:uppercase',
    ].join(';');
    document.body.appendChild(_errorToastEl);
  }
  _errorToastEl.textContent = `ONLINE NOTICE: ${cleanMsg}`;
  _errorToastEl.style.display = 'block';
  clearTimeout(_errorToastTimer);
  _errorToastTimer = setTimeout(() => {
    if (_errorToastEl) _errorToastEl.style.display = 'none';
  }, 4400);
}

async function boot() {
  const bootLoader = createLoadingScreen();
  bootLoader.setProgress(12, 'INITIALIZING ANIME RENDERER...');

  const isAgentMode = isAgentCaptureMode();
  const urlParams = new URLSearchParams(window.location.search);
  const hasDebugFlag = urlParams.get('debug') === '1';
  const inviteInfo = parseInviteRoomFromUrl(window.location.href);

  const bootZoneId = inviteInfo?.zoneId || (inviteInfo?.mode === 'coop_raid' ? 'cell_games' : inviteInfo ? 'wasteland' : 'cell_games');
  let inviteAutoJoining = Boolean(inviteInfo && !isAgentMode);

  // 1. AAA v18.0 Render Pipeline + Non-Blocking WebGPU Detection
  const pipe = createAAARenderPipeline({
    container: document.body,
    mood: moodForZone(bootZoneId),
    shadowAreaRadius: 125,
    enableSAO: false,
  });
  detectGraphicsBackend().catch(() => {});
  const { renderer, scene, camera, bloomPass, finishPass, applyMood, setQualityTier, renderFrame } = pipe;
  camera.far = 900;
  camera.updateProjectionMatrix();
  if (finishPass?.uniforms?.uSharpness) finishPass.uniforms.uSharpness.value = 0.44;

  scene.traverse((obj) => {
    if (obj.isMesh && obj.material?.isShaderMaterial) obj.userData.isVistaLayer = true;
  });

  const cyclorama = createCalibratedLookDevCyclorama(scene, {
    topLinear: [0.0178, 0.0212, 0.0262],
    midLinear: [0.0314, 0.0360, 0.0415],
    floorLinear: [0.1044, 0.1162, 0.1289],
    exposureCompensation: 1.0,
  });

  // 2. Draco + GLTF Loader
  const gltfLoader = new GLTFLoader();
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
  gltfLoader.setDRACOLoader(dracoLoader);

  // 3. Deterministic Simulation, Modes & Spatial Cinema Audio Studio (Plate 06 Boot Showcase: Cell Games Ring, Goku vs Cell!)
  const sim = new DBZBattleSimulation({ zoneId: bootZoneId, fighter0: 'goku', fighter1: 'cell', seed: 4201 });
  const fixedEngine = new FixedTimestepEngine({ fixedHz: 60, maxFrameDelta: 0.05 });
  const audio = new AAAProceduralAudioStudio();
  const tournamentMgr = new TournamentManager();
  const survivalMgr = new SurvivalManager();
  const trainingDir = new TrainingDirector();
  const aiRng = createSeededRng(7331);
  const _listenerFwd = new THREE.Vector3(0, 0, -1);
  const _listenerUp = new THREE.Vector3(0, 1, 0);
  const _reticleProj = new THREE.Vector3();

  // 4. Desktop-First Lazy 6-Biome World Zones, 3-Slot Rigged Fighter Pool, VFX Pre-Warm & Camera Rig
  const worldZones = new DBZWorldZones(scene, renderer, gltfLoader);
  const fighterViews = createFighterViewPool(scene, gltfLoader, 3);
  fighterViews[2].setVisible(false);

  // When `?room=Z-XXXX` is present, defer heavy showcase GLB decodes until signaling handshake initiates so Tab 2 joins Tab 1 immediately!
  if (!inviteAutoJoining) {
    bootLoader.setProgress(42, 'LOADING DESTRUCTIBLE ARENA...');
    await worldZones.preloadZoneProps(bootZoneId);
    worldZones.buildZone(bootZoneId, sim.destruction);
    bootLoader.setProgress(70, 'SUMMONING Z-FIGHTERS...');
    await Promise.all([fighterViews[0].setFighter('goku'), fighterViews[1].setFighter('cell')]);
  } else {
    bootLoader.setProgress(42, 'JOINING ONLINE ROOM...');
    worldZones.buildZone(bootZoneId, sim.destruction);
  }

  // Extra 5 roster views for the full 7-warrior Plate 05 LookDev lineup (lazy-streamed in background idle!)
  const extraRosterIds = ['gohan', 'vegeta', 'trunks', 'piccolo', 'frieza'];
  const extraRosterViews = extraRosterIds.map(() => new FighterView(scene, gltfLoader));
  extraRosterViews.forEach((fv) => { fv.setVisible(false); });
  let extraRosterPromise = null;
  const ensureExtraRosterLoaded = () => {
    if (!extraRosterPromise) {
      extraRosterPromise = Promise.all(
        extraRosterViews.map((fv, idx) => fv.setFighter(extraRosterIds[idx]))
      ).then(() => {
        extraRosterViews.forEach((fv) => { fv.setVisible(false); });
      }).catch(() => {});
    }
    return extraRosterPromise;
  };
  if (isAgentMode) {
    await ensureExtraRosterLoaded();
  } else if (!inviteAutoJoining) {
    setTimeout(() => { ensureExtraRosterLoaded(); }, 750);
  }

  // Pre-allocated showcase & LookDev lights (ZERO per-frame Three.js allocations!)
  const lookDevKeyLight = new THREE.PointLight(0xffe4b5, 0, 18);
  scene.add(lookDevKeyLight);
  const titleFillLight = new THREE.PointLight(0xffcf9e, 0, 16, 1.2);
  titleFillLight.name = 'TitlePortraitFillLight';
  scene.add(titleFillLight);

  const vfx = new DBZCombatVFX(scene);
  vfx.setRenderPipeline?.(pipe);
  if (!inviteAutoJoining) {
    bootLoader.setProgress(92, 'PREWARMING ANIME SHADERS...');
    vfx.prewarmShaders?.(renderer, camera);
  }
  const cameraRig = new DBZBattleCameraRig(camera, { cyclorama });
  cameraRig.setMenuCameraStage('hub_showcase');
  if (!inviteAutoJoining) {
    try { renderer.compile(scene, camera); } catch (_) {}
  }

  // 5. Game State & Controllers
  let isAttract = true;
  let menuStage = 'hub_showcase';
  let previewTransformTier = 0;
  let activeMode = 'vs'; // 'vs' | 'coop_raid' | 'campaign' | 'tournament' | 'training' | 'survival' | 'online'
  let localSlot = 0;
  let coopTargetSlot = -1;
  let cpuDifficulty = 'dynamic';
  let moodIdx = 0;
  let lockOn = true;
  let freeRoam = false;
  let altCostumes = [0, 0, 0];
  let activeCampaignChapter = null;
  let trainingConfig = { dummyBehavior: 'stand', infiniteKi: true, autoRegenHp: true };
  let matchOutcomeSaved = false;
  let koOverlayTimer = null;
  let bootLoaderHidden = false;
  let introCinemaActive = false;
  let introCinemaCalloutText = 'FIGHT!';
  let introCinemaAnnouncerCue = 'fight';
  let introCinemaBanterPlayed = false;
  let pendingIntroBanter = null;
  const introCinemaMeta = { p1Name: 'GOKU', p2Name: 'RIVAL', zoneName: 'ARENA', lastBeatIndex: -1 };
  let lowHpSpoken = [false, false, false];
  let dda = null;
  let rollback = new RollbackController({ maxRollbackFrames: 6, localSlot: 0, initialDelayFrames: 2, maxWaitFrames: 240, mode: 'pvp_1v1', checksumInterval: 30 });
  let onlineMatchReady = true;
  let peerDisconnectedTakeover = false;
  let peerBackfillRole = 'pvp_rival';
  let remoteTakeoverSlot = 1;
  let lastSentLocalTick = -1;
  let remoteLatestInput = createEmptyInput();
  let currentFps = 60;
  let lastDashTapAtMs = 0;
  let lastMusicTier = -1;

  const keys = new Set();
  const touchState = {};
  const touchAnalog = { x: 0, z: 0 };
  const edgePress = {
    attack: false, heavyRelease: false, kiTap: false, special: false,
    vanish: false, grab: false, revenge: false, dashTap: false, zBurst: false, ascendPressed: false,
    transform: false, beam: false, clashMash: false, clashSurge: false,
    touchCharge: false, tagSwitchSlot: -1,
  };
  let pointerDrag = false, lmbDown = false, lmbDownAtMs = 0, lmbHeavyTriggered = false;
  let rmbShootHold = false, mmbDown = false, mmbDragged = false, mmbStartX = 0, mmbStartY = 0;
  let lastMouseX = 0, lastMouseY = 0;
  let cursorNormX = 0, cursorNormY = 0, cursorActive = false;
  let prevGamepadRadialPeek = false;

  function exitFreeFlyPointerLock() {
    if (typeof document !== 'undefined' && document.pointerLockElement === renderer.domElement) {
      try { document.exitPointerLock?.(); } catch (_) {}
    }
  }

  function tryRequestFreeFlyPointerLock() {
    if (
      hud.inputStore.shouldAllowPointerLock({
        isAgentMode,
        lockOn,
        isAttract,
        settingsOpen: hud.settings.style.display !== 'none',
      }) &&
      document.pointerLockElement !== renderer.domElement
    ) {
      try {
        const p = renderer.domElement.requestPointerLock?.();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (_) {}
    }
  }

  function setFlightLockOn(nextLock, { announce = true } = {}) {
    lockOn = Boolean(nextLock);
    cursorActive = false;
    if (lockOn) {
      exitFreeFlyPointerLock();
    } else {
      cameraRig.syncFreeAnglesFromCamera();
      tryRequestFreeFlyPointerLock();
    }
    audio.director?.playUiFoley?.(lockOn ? 'scouter_lock' : 'manga_back');
    hud.setFlightMode(lockOn, freeRoam);
    if (announce) {
      hud.showCallout(lockOn ? 'Z-SEARCH LOCKED' : 'FREE 3D FLIGHT');
    }
  }

  function applyComfortSettings(a11y = {}) {
    const reducedFlash = Boolean(a11y.reducedFlash);
    const fogRelief = Boolean(a11y.fogRelief);
    const baseFov = Math.max(54, Math.min(82, Math.round(a11y.baseFov ?? 62)));
    cameraRig.shakeScale = reducedFlash ? Math.min(0.35, a11y.screenShake ?? 1.0) : (a11y.screenShake ?? 1.0);
    cameraRig.setBaseFov?.(baseFov);
    pipe.setComfortOptions?.({ reducedFlash, fogRelief, baseFov });
    vfx.setReducedFlash?.(reducedFlash);
    worldZones.setReducedFlash?.(reducedFlash);
    if (a11y.voiceChatterLevel) {
      audio.director?.setVoiceChatterLevel?.(a11y.voiceChatterLevel);
    }
    if (!a11y.pointerLockFreeFly) exitFreeFlyPointerLock();
  }

  function ensureAudioUnlocked() {
    if (!audio.unlocked) {
      audio.unlock();
      if (hud?.audioSettings) audio.setVolumes(hud.audioSettings);
      const chatterLvl = hud?.audioSettings?.voiceChatterLevel || hud?.inputStore?.a11y?.voiceChatterLevel || 'reduced';
      audio.director?.setVoiceChatterLevel?.(chatterLvl);
      audio.director?.setZoneAmbience?.(sim.zoneId);
      audio.setMusicState(isAttract ? 'lobby' : 'battle', { zoneId: sim.zoneId, freeRoam });
    }
  }
  window.addEventListener('pointerdown', () => ensureAudioUnlocked(), { passive: true, capture: true });
  window.addEventListener('keydown', () => ensureAudioUnlocked(), { passive: true, capture: true });

  function clearTimers() {
    if (koOverlayTimer) { clearTimeout(koOverlayTimer); koOverlayTimer = null; }
  }

  function playFightStartSlam(calloutText = 'FIGHT!', announcerCue = 'fight') {
    if (activeMode !== 'training') audio.playMusicStinger('stinger_fight');
    if (!freeRoam && activeMode !== 'training') {
      audio.playVoice('announcer', 'announcer', announcerCue || 'fight');
    }
    hud.showCallout(calloutText || 'FIGHT!', {
      dramatic: calloutText === 'FIGHT!' || calloutText === 'REMATCH!',
      durationMs: 1350,
    });
  }

  function startStagedIntroCinema({ calloutText = 'FIGHT!', announcerCue = 'fight' } = {}) {
    sim.setIntroStaging(true);
    cameraRig.startIntroFaceOff(4.2);
    introCinemaActive = true;
    introCinemaCalloutText = calloutText || 'FIGHT!';
    introCinemaAnnouncerCue = announcerCue || 'fight';
    introCinemaBanterPlayed = false;
    pendingIntroBanter = sim.triggerIntroBanter?.() || null;

    const f0 = sim.fighters[localSlot] || sim.fighters[0];
    const f1 = sim.fighters.length >= 3
      ? (sim.fighters[sim.raidBoss?.slot ?? 2] || sim.fighters[2])
      : (sim.fighters[1 - localSlot] || sim.fighters[1]);
    introCinemaMeta.p1Name = FIGHTERS_DATA[f0?.fighterId]?.name || f0?.fighterId || 'GOKU';
    introCinemaMeta.p2Name = FIGHTERS_DATA[f1?.fighterId]?.name || f1?.fighterId || 'RIVAL';
    introCinemaMeta.zoneName = ZONES_DATA[sim.zoneId]?.name || sim.zoneId || 'ARENA';
    introCinemaMeta.lastBeatIndex = -1;
    hud.setIntroCinemaOverlay({
      active: true,
      p1Name: introCinemaMeta.p1Name,
      p2Name: introCinemaMeta.p2Name,
      zoneName: introCinemaMeta.zoneName,
      beatIndex: 0,
    });
  }

  function finishOrSkipIntroCinema(wasSkipped = false) {
    if (!introCinemaActive && !cameraRig.isIntroFaceOffActive?.() && !sim.introStagingActive) return;
    if (wasSkipped && cameraRig.isIntroFaceOffActive?.()) {
      cameraRig.skipIntroFaceOff?.(sim, localSlot, coopTargetSlot);
    }
    introCinemaActive = false;
    pendingIntroBanter = null;
    introCinemaMeta.lastBeatIndex = -1;
    sim.setIntroStaging(false);
    hud.setIntroCinemaOverlay({ active: false });
    hud.setFlightMode(lockOn, freeRoam);
    playFightStartSlam(introCinemaCalloutText, introCinemaAnnouncerCue);
  }

  function getActiveStormMood(zoneId) {
    if (zoneId !== 'west_city') return false;
    const unlocked = hud?.progression?.shenron?.unlockedArenaVariants || [];
    return unlocked.includes('west_city_storm');
  }

  function resetCombatRuntime({
    zoneId,
    mode = 'pvp_1v1',
    fighter0,
    fighter1,
    fighter2 = null,
    team0 = null,
    team1 = null,
    alt0 = 0,
    alt1 = 0,
    alt2 = 0,
    raidBossId = null,
    seed,
    perks0 = {},
    rules = {},
  }) {
    clearTimers();
    exitFreeFlyPointerLock();
    introCinemaActive = false;
    pendingIntroBanter = null;
    introCinemaBanterPlayed = false;
    introCinemaMeta.lastBeatIndex = -1;
    hud.setIntroCinemaOverlay?.({ active: false });
    hud.hideMatchResult();
    hud.clearSubtitle?.();
    hud.clearBanter?.();
    hud.showNetBanner?.('');
    hud.setRadialPeekOpen?.(false);
    matchOutcomeSaved = false;
    lowHpSpoken[0] = false;
    lowHpSpoken[1] = false;
    lowHpSpoken[2] = false;
    coopTargetSlot = -1;
    lastMusicTier = -1;
    fixedEngine.hitStopRemaining = 0;
    cameraRig.trauma = 0;
    cameraRig.skipDramaticFinishCam?.();
    vfx.clearTransientVfx();
    worldZones.clearDebris();
    fighterViews.forEach((fv) => fv?.clearHitFlash?.());
    if (dda) dda.resetMatch();

    sim.reset({
      zoneId,
      mode,
      fighter0,
      fighter1,
      fighter2,
      team0,
      team1,
      alt0,
      alt1,
      alt2,
      raidBossId,
      seed,
      perks0,
      rules,
    });
    if (fighterViews[2]) fighterViews[2].setVisible(sim.fighters.length >= 3);

    worldZones.buildZone(zoneId, sim.destruction);
    if (rules.volcanicNamekForced && zoneId === 'namek') {
      worldZones.triggerVolcanicNamek();
      applyMood('volcanic_namek');
    } else {
      applyMood(moodForZone(zoneId, false, getActiveStormMood(zoneId)));
    }
    audio.director?.setZoneAmbience?.(zoneId);
  }

  async function launchBattleSession({
    modeName = 'vs',
    simMode = 'pvp_1v1',
    zoneId = 'cell_games',
    fighter0 = 'goku',
    fighter1 = 'cell',
    fighter2 = null,
    team0 = null,
    team1 = null,
    alt0 = 0,
    alt1 = 0,
    alt2 = 0,
    raidBossId = null,
    difficulty = 'dynamic',
    rules = {},
    perks0 = null,
    calloutText = 'FIGHT!',
    startHp0 = null,
    skipIntro = false,
  }) {
    activeMode = modeName;
    localSlot = 0;
    peerDisconnectedTakeover = false;
    cpuDifficulty = difficulty;
    freeRoam = difficulty === 'free_roam';
    altCostumes = [alt0 ? 1 : 0, alt1 ? 1 : 0, alt2 ? 1 : 0];
    isAttract = false;
    ensureAudioUnlocked();

    const isCoop = simMode === 'coop_raid' || modeName === 'coop_raid';
    if (!isAgentMode) {
      const zName = ZONES_DATA[zoneId]?.name || zoneId.replace(/_/g, ' ').toUpperCase();
      const modeLabel = formatBattleModeLabel(modeName, { isCoop, freeRoam, team0, team1 });
      bootLoader.showBattleTransition(zName, modeLabel, 550);
    }
    const effectiveRules = {
      ...rules,
      mode: isCoop ? 'coop_raid' : simMode,
      raidBossId: raidBossId || rules.raidBossId || (isCoop ? 'super_perfect_cell_raid' : null),
      timeLimitSec: freeRoam || modeName === 'training' ? 0 : (rules.timeLimitSec ?? (isCoop ? 240 : 180)),
      ringOutEnabled: Boolean(rules.ringOutEnabled ?? (zoneId === 'tournament')),
      gravityMult: rules.gravityMult ?? (zoneId === 'time_chamber' ? 1.85 : 1.0),
      trainingMode: modeName === 'training',
      trainingDummyBehavior: trainingConfig.dummyBehavior || 'stand',
      autoRefillKi: modeName === 'training' && trainingConfig.infiniteKi,
      autoRefillHp: modeName === 'training' && trainingConfig.autoRegenHp,
      volcanicNamekForced: Boolean(rules.volcanicNamekForced),
      dragonBallsEnabled: rules.dragonBallsEnabled ?? (modeName !== 'training' && !freeRoam),
      hazardsEnabled: rules.hazardsEnabled ?? (modeName !== 'training'),
    };

    const f0Id = typeof team0?.[0] === 'string' ? team0[0] : (team0?.[0]?.fighterId || fighter0);
    const f1Id = typeof team1?.[0] === 'string' ? team1[0] : (team1?.[0]?.fighterId || fighter1);
    const bossDef = effectiveRules.raidBossId ? getRaidBossDef(effectiveRules.raidBossId) : null;
    const f2Id = isCoop ? (fighter2 || bossDef?.fighterId || 'cell') : null;
    const allMatchFighters = [
      f0Id,
      f1Id,
      ...(f2Id ? [f2Id] : []),
      ...(Array.isArray(team0) ? team0.map((x) => (typeof x === 'string' ? x : x?.fighterId)).filter(Boolean) : []),
      ...(Array.isArray(team1) ? team1.map((x) => (typeof x === 'string' ? x : x?.fighterId)).filter(Boolean) : []),
    ];

    // Lazy-stream target arena GLBs & match voice banks before starting
    await worldZones.preloadZoneProps(zoneId);
    audio.director?.preloadMatchContext?.({ zoneId, fighters: allMatchFighters });

    resetCombatRuntime({
      zoneId,
      mode: isCoop ? 'coop_raid' : (team0?.length > 1 || team1?.length > 1 ? 'pvp_3v3' : 'pvp_1v1'),
      fighter0: f0Id,
      fighter1: f1Id,
      fighter2: f2Id,
      team0,
      team1,
      alt0: altCostumes[0],
      alt1: altCostumes[1],
      alt2: altCostumes[2],
      raidBossId: effectiveRules.raidBossId,
      seed: Date.now() & 0xffff,
      perks0: perks0 || hud.getActivePerks(),
      rules: effectiveRules,
    });
    if (startHp0 !== null && Number.isFinite(startHp0)) {
      sim.fighters[0].hp = Math.min(sim.fighters[0].maxHp, Math.max(120, startHp0));
    }

    const viewLoads = [
      fighterViews[0].setFighter(sim.fighters[0].fighterId, { altCostume: altCostumes[0] }),
      fighterViews[1].setFighter(sim.fighters[1].fighterId, { altCostume: altCostumes[1] }),
    ];
    if (sim.fighters[2] && fighterViews[2]) {
      viewLoads.push(fighterViews[2].setFighter(sim.fighters[2].fighterId, { altCostume: altCostumes[2] }));
    }
    await Promise.all(viewLoads);
    if (fighterViews[2]) fighterViews[2].setVisible(sim.fighters.length >= 3);

    lockOn = !freeRoam;
    const announcerCue = resolveAnnouncerStartCue(zoneId, isCoop);
    const runIntroCinema = !skipIntro && !freeRoam && modeName !== 'training' && !isAgentMode;

    audio.setMusicState('battle', { zoneId, freeRoam });
    hud.setFlightMode(lockOn, freeRoam);
    hud.setTrainingOverlay({ active: false });
    hud.onboardingRibbon?.startIfEligible(modeName);

    if (runIntroCinema) {
      startStagedIntroCinema({ calloutText: 'FIGHT!', announcerCue });
    } else {
      sim.setIntroStaging(false);
      cameraRig.introTimerSec = 0;
      cameraRig.snapToPlayer(sim, localSlot);
      if (freeRoam) cameraRig.syncFreeAnglesFromCamera();
      playFightStartSlam(calloutText, announcerCue);
    }
  }

  async function applyZoneSwitch(zoneId, { volcanic = false } = {}) {
    await worldZones.preloadZoneProps(zoneId);
    audio.director?.ensureZoneLoaded?.(zoneId);
    const prev0 = sim.fighters[0].fighterId;
    const prev1 = sim.fighters[1].fighterId;
    const prev2 = sim.fighters[2]?.fighterId || null;
    resetCombatRuntime({
      zoneId,
      mode: sim.mode,
      fighter0: prev0,
      fighter1: prev1,
      fighter2: prev2,
      alt0: altCostumes[0],
      alt1: altCostumes[1],
      alt2: altCostumes[2],
      raidBossId: sim.raidBoss?.active ? sim.raidBoss.bossId : null,
      seed: Date.now() & 0xffff,
      perks0: hud.getActivePerks(),
      rules: {
        mode: sim.mode,
        raidBossId: sim.raidBoss?.active ? sim.raidBoss.bossId : null,
        ringOutEnabled: zoneId === 'tournament',
        gravityMult: zoneId === 'time_chamber' ? 1.85 : 1.0,
        volcanicNamekForced: volcanic && zoneId === 'namek',
      },
    });
    const zName = ZONES_DATA[zoneId]?.name || zoneId;
    if (audio.unlocked) audio.setMusicState(isAttract ? 'lobby' : 'battle', { zoneId, freeRoam });
    if (!isAttract) {
      hud.showCallout(volcanic && zoneId === 'namek' ? 'CRUMBLING PLANET NAMEK' : zName.toUpperCase());
    }
  }

  function getUnifiedNetTelemetry() {
    if (activeMode !== 'online') return null;
    const netTel = net.getNetTelemetry?.(rollback) || {};
    const rbStats = rollback.getTelemetry?.() || rollback.getStats?.() || {};
    return {
      active: true,
      connected: net.connected,
      mode: sim.mode,
      transport: netTel.transport || net.getTransportLabel(),
      dualChannelWebRTC: Boolean(netTel.dualChannelWebRTC),
      rttMs: net.rttMs || rbStats.rttMs || 1,
      rollbackFrames: rbStats.lastRollbackFrames || rbStats.maxRollbackDepth || 0,
      rollbackCount: rbStats.rollbackCount || 0,
      inputDelayFrames: rbStats.inputDelayFrames || rollback.getInputDelayFrames(),
      checksumMatch: rbStats.checksumMatch !== false,
      desyncCount: rbStats.desyncCount || 0,
      peerDisconnectedTakeover,
      backfillRole: peerDisconnectedTakeover ? peerBackfillRole : null,
    };
  }

  // Online NetClient (Internet-First Serverless MQTT-WSS + Dual-Channel WebRTC P2P + WS Relay + Local Fallback + 2P Co-Op Raid)
  let hudRef = null;
  const net = new NetClient({
    onStatus: (st) => {
      const enriched = {
        connecting: false,
        error: '',
        isLocalOnly: Boolean(st?.isLocalOnly ?? net.isLocalOnly),
        waiting: Boolean(st?.waiting ?? net._waitingForPeer),
        roomCode: st?.roomCode ?? net.roomCode ?? '',
        transport: st?.transport || net.getTransportLabel(),
        transportTier: st?.transportTier || net.transport,
        rttMs: st?.rttMs ?? net.rttMs ?? 0,
        ...st,
      };
      if (enriched.roomCode && !enriched.inviteUrl) {
        enriched.inviteUrl = net.getInviteUrl?.() || buildInviteRoomUrl(enriched.roomCode, net.relayUrl, {
          mode: enriched.mode || net.mode,
          raidBossId: enriched.raidBossId || net.raidBossId,
          zoneId: sim.zoneId,
        });
      }
      hudRef?.setOnlineStatus(enriched);
      hudRef?.setLobbyState?.(adaptLobbyStateForHud(net.getLobbyState?.()));
      if (enriched.rttMs > 0) rollback.updateRtt(enriched.rttMs);
    },
    onOpenRoomsUpdate: (rooms) => hudRef?.setOpenRooms(rooms || []),
    onLobbyUpdate: (lobby) => hudRef?.setLobbyState(adaptLobbyStateForHud(lobby)),
    onMatchReady: async (msg) => {
      inviteAutoJoining = false;
      onlineMatchReady = false;
      isAttract = true;
      const onlineMode = msg.mode || ((msg.teams?.[0]?.length || 1) >= 3 ? 'pvp_3v3' : 'pvp_1v1');
      const isOnlineCoop = onlineMode === 'coop_raid';
      activeMode = 'online';
      localSlot = msg.yourSlot ?? 0;
      peerDisconnectedTakeover = false;
      peerBackfillRole = isOnlineCoop ? 'coop_ally' : 'pvp_rival';
      remoteTakeoverSlot = 1 - localSlot;
      rollback = new RollbackController({
        maxRollbackFrames: 6,
        localSlot,
        initialDelayFrames: 2,
        maxWaitFrames: 240,
        mode: onlineMode,
        checksumInterval: 30,
      });
      net.attachRollbackController?.(rollback);
      rollback.updateRtt(net.rttMs || 25);
      remoteLatestInput = createEmptyInput();
      lastSentLocalTick = -1;
      freeRoam = false;
      hud.hideLobby();
      ensureAudioUnlocked();

      const zId = msg.zoneId || (isOnlineCoop ? 'cell_games' : 'wasteland');
      const team0 = Array.isArray(msg.teams?.[0]) && msg.teams[0].length > 1 ? msg.teams[0] : null;
      const team1 = Array.isArray(msg.teams?.[1]) && msg.teams[1].length > 1 ? msg.teams[1] : null;
      const f0 = msg.fighters?.[0] || team0?.[0] || 'goku';
      const f1 = msg.fighters?.[1] || team1?.[0] || 'vegeta';
      const rBossId = isOnlineCoop ? (msg.raidBossId || 'super_perfect_cell_raid') : null;
      const bossDef = rBossId ? getRaidBossDef(rBossId) : null;
      const f2 = isOnlineCoop ? (msg.fighters?.[2] || bossDef?.fighterId || 'cell') : null;

      await worldZones.preloadZoneProps(zId);
      audio.director?.preloadMatchContext?.({
        zoneId: zId,
        fighters: [...(team0 || [f0]), ...(team1 || [f1]), ...(f2 ? [f2] : [])],
      });

      // Deterministic online match init (symmetric zero local-perk drift so both tabs match <= 0.01 m & exact FNV-1a checksum!)
      resetCombatRuntime({
        zoneId: zId,
        mode: onlineMode,
        fighter0: f0,
        fighter1: f1,
        fighter2: f2,
        team0: isOnlineCoop ? null : team0,
        team1: isOnlineCoop ? null : team1,
        raidBossId: rBossId,
        seed: msg.seed || 4201,
        perks0: {},
        rules: {
          mode: onlineMode,
          raidBossId: rBossId,
          ringOutEnabled: zId === 'tournament',
          gravityMult: zId === 'time_chamber' ? 1.85 : 1.0,
          timeLimitSec: isOnlineCoop ? 240 : 180,
        },
      });

      const loads = [
        fighterViews[0].setFighter(sim.fighters[0].fighterId),
        fighterViews[1].setFighter(sim.fighters[1].fighterId),
      ];
      if (sim.fighters[2] && fighterViews[2]) {
        loads.push(fighterViews[2].setFighter(sim.fighters[2].fighterId));
      }
      await Promise.all(loads);
      if (fighterViews[2]) fighterViews[2].setVisible(sim.fighters.length >= 3);

      // Prime initial delay window inputs (`0..delayFrames-1`) so both peers confirm tick 0 immediately
      const initDelay = rollback.getInputDelayFrames();
      const emptyInit = createEmptyInput();
      lastSentLocalTick = -1;
      for (let t = 0; t < initDelay; t++) {
        rollback.recordLocalInput(t, emptyInit);
        net.sendInputTick(t, emptyInit);
        lastSentLocalTick = t;
      }

      onlineMatchReady = true;
      isAttract = false;
      lockOn = true;
      sim.setIntroStaging(false);
      hud.setFlightMode(lockOn, false);
      cameraRig.introTimerSec = 0;
      cameraRig.snapToPlayer(sim, localSlot);
      audio.setMusicState('battle', { zoneId: sim.zoneId, freeRoam: false });
      audio.playMusicStinger('stinger_fight');
      audio.playVoice('announcer', 'announcer', isOnlineCoop ? 'coop_raid' : 'fight');
      const fmt = isOnlineCoop ? '2P CO-OP RAID · ' : (team0?.length || 1) >= 3 ? '3V3 · ' : '';
      hud.showCallout(`ONLINE ${fmt}ROOM ${msg.roomCode}`);
    },
    onChecksumSync: (msg) => {
      if (activeMode === 'online' && !peerDisconnectedTakeover && Number.isFinite(msg?.tick) && msg?.checksum) {
        rollback.receiveRemoteChecksum(msg.tick, msg.checksum);
      }
    },
    onRematchRequested: () => hud.showCallout('PEER WANTS REMATCH — PRESS REMATCH!'),
    onRematchReady: () => hud.showCallout('PEER READY FOR REMATCH!'),
    onRematchStart: () => hud.showCallout('INSTANT REMATCH!'),
    onRemoteInput: (msg) => {
      if (msg?.input) {
        const cleanIn = { ...createEmptyInput(), ...msg.input };
        remoteLatestInput = cleanIn;
        if (activeMode === 'online' && !peerDisconnectedTakeover && Number.isFinite(msg.tick)) {
          rollback.receiveRemoteInput(msg.tick, cleanIn);
        }
      }
    },
    onSnapshot: (snap) => {
      if (activeMode === 'online' && onlineMatchReady && !peerDisconnectedTakeover && localSlot === 1 && snap) {
        const tickDrift = Math.abs((snap.tick ?? sim.tick) - sim.tick);
        if (rollback.stats.desyncCount > 0 || tickDrift > 45) {
          sim.applyAuthoritativeSnapshot(snap, 1.0);
        }
      }
    },
    onPeerLeft: (info) => {
      if (activeMode !== 'online' || (isAttract && onlineMatchReady)) return;
      peerDisconnectedTakeover = true;
      peerBackfillRole = info?.backfillRole || (sim.mode === 'coop_raid' ? 'coop_ally' : 'pvp_rival');
      remoteTakeoverSlot = Number.isInteger(info?.departedSlot) ? info.departedSlot : (1 - localSlot);
      const banner = peerBackfillRole === 'coop_ally'
        ? 'ALLY DISCONNECTED — DDA ALLY BOT BACKFILL TAKEOVER'
        : 'RIVAL DISCONNECTED — AI BOT BACKFILL TAKEOVER';
      hud.showNetBanner(banner, 6500);
      hud.showCallout(peerBackfillRole === 'coop_ally' ? 'ALLY BOT TAKEOVER' : 'AI TAKEOVER');
    },
    onError: (err) => {
      const msg = String(err || 'Connection error');
      hudRef?.setOnlineStatus({ error: msg, connecting: false });
      showOnlineErrorToast(msg);
    },
  });

  // 6. Bold Manga-Panel Stepped Menu & Sparking! ZERO Corner HUD Wiring
  const hud = new DBZBattleHud({
    onMenuStageChange: async (stageTag, meta = {}) => {
      menuStage = stageTag || 'hub_showcase';
      cameraRig.setMenuCameraStage(menuStage);
      if (inviteAutoJoining) return;
      ensureAudioUnlocked();
      audio.director?.playUiFoley?.(menuStage === 'faceoff' ? 'faceoff_clash' : 'manga_slash');
      if (meta.fighter0 && sim.fighters[0].fighterId !== meta.fighter0) {
        sim.fighters[0].fighterId = meta.fighter0;
        await fighterViews[0].setFighter(meta.fighter0, { altCostume: meta.alt0 ? 1 : 0 });
      }
      if (meta.fighter1 && sim.fighters[1].fighterId !== meta.fighter1) {
        sim.fighters[1].fighterId = meta.fighter1;
        await fighterViews[1].setFighter(meta.fighter1, { altCostume: 0 });
      }
      if (Number.isFinite(meta.transformTier)) {
        previewTransformTier = meta.transformTier;
        fighterViews[0].setTransformTier?.(previewTransformTier);
      }
      if (meta.zoneId && meta.zoneId !== sim.zoneId && isAttract) {
        await applyZoneSwitch(meta.zoneId);
      }
    },
    onPreviewFighter: async (fighterId, altIdx = 0, meta = {}) => {
      altCostumes[0] = altIdx ? 1 : 0;
      sim.fighters[0].fighterId = fighterId;
      audio.director?.ensureSpeakerLoaded?.(fighterId);
      const loads = [fighterViews[0].setFighter(fighterId, { altCostume: altCostumes[0] })];
      if (meta?.rivalId) {
        sim.fighters[1].fighterId = meta.rivalId;
        audio.director?.ensureSpeakerLoaded?.(meta.rivalId);
        loads.push(fighterViews[1].setFighter(meta.rivalId, { altCostume: 0 }));
      }
      await Promise.all(loads);
      if (Number.isFinite(meta?.transformTier)) {
        previewTransformTier = meta.transformTier;
        fighterViews[0].setTransformTier?.(previewTransformTier);
      }
    },
    onPreviewTransform: (fighterId, tier = 0, altIdx = 0) => {
      previewTransformTier = Math.max(0, Math.min(2, Number(tier) || 0));
      sim.fighters[0].transformTier = previewTransformTier;
      sim.fighters[0].isAwakened = previewTransformTier >= 1;
      fighterViews[0].setAltCostume?.(altIdx ? 1 : 0);
      fighterViews[0].setTransformTier?.(previewTransformTier);
      ensureAudioUnlocked();
      const p = sim.fighters[0].pos;
      if (previewTransformTier >= 1) {
        const col = fighterId === 'cell' ? '#22c55e' : previewTransformTier >= 2 ? '#fde047' : '#fbbf24';
        vfx.pool.spawnShockwaveRing(p, { hex: col, maxRadius: previewTransformTier >= 2 ? 9.5 : 6.8, durationSec: 0.44 });
        vfx.velocitySparks.spawn(p, { hex: previewTransformTier >= 2 ? '#38bdf8' : '#fef08a', count: 32, speed: 24, lifeSec: 0.36 });
        audio.playDBZEvent(previewTransformTier >= 2 ? 'transform_tier2' : 'super_saiyan_transform', p, { intensity: 0.92 });
        audio.playVoice('slot0', fighterId || sim.fighters[0].fighterId, previewTransformTier >= 2 ? 'transform_tier2' : 'awaken');
      }
    },
    onStartSolo: async ({ fighter0, fighter1, team0, team1, alt0, zoneId, difficulty, ringOutEnabled, perks, raidBossId, coopRaid }) => {
      trainingDir.active = false;
      activeCampaignChapter = null;
      if (coopRaid) {
        await launchBattleSession({
          modeName: 'coop_raid',
          simMode: 'coop_raid',
          zoneId: zoneId || 'cell_games',
          fighter0,
          fighter1: fighter0 === 'gohan' ? 'goku' : 'gohan',
          fighter2: fighter1 || 'cell',
          alt0,
          raidBossId: raidBossId || 'super_perfect_cell_raid',
          difficulty: difficulty || 'sparking_master',
          perks0: perks,
          calloutText: '2P CO-OP RAID!',
        });
        return;
      }
      await launchBattleSession({
        modeName: 'vs',
        simMode: team0?.length > 1 || team1?.length > 1 ? 'pvp_3v3' : 'pvp_1v1',
        zoneId,
        fighter0,
        fighter1,
        team0,
        team1,
        alt0,
        raidBossId: raidBossId || null,
        difficulty: difficulty || 'dynamic',
        rules: { ringOutEnabled: Boolean(ringOutEnabled) },
        perks0: perks,
        calloutText: difficulty === 'free_roam' ? 'FREE ROAM — BLAST ANYTHING!' : team0?.length > 1 ? `${team0.length}V${team1.length} TEAM BATTLE!` : 'FIGHT!',
      });
    },
    onStartCoopRaid: async ({ fighter0, alt0, allyFighter, raidBossId, bossFighter, zoneId, difficulty, perks }) => {
      trainingDir.active = false;
      activeCampaignChapter = null;
      const bossDef = getRaidBossDef(raidBossId || 'super_perfect_cell_raid');
      await launchBattleSession({
        modeName: 'coop_raid',
        simMode: 'coop_raid',
        zoneId: zoneId || bossDef?.zoneId || 'cell_games',
        fighter0: fighter0 || 'goku',
        fighter1: allyFighter || (fighter0 === 'gohan' ? 'goku' : 'gohan'),
        fighter2: bossFighter || bossDef?.fighterId || 'cell',
        alt0: alt0 ? 1 : 0,
        raidBossId: raidBossId || 'super_perfect_cell_raid',
        difficulty: difficulty || 'sparking_master',
        perks0: perks,
        calloutText: `CO-OP RAID · ${bossDef?.name || 'SUPER PERFECT CELL'}`,
      });
    },
    onSummonShenron: (wishId) => {
      ensureAudioUnlocked();
      const prog = hud.progression;
      const st = ensureShenronState(prog);
      // Mirror legacy numeric dragonBalls if needed so Altar UI & shenronAltar.mjs stay 100% synced
      while (st.collectedBalls.length < Math.min(7, Number(prog.dragonBalls || 0))) {
        awardDragonBall(prog, 's_rank', 1);
      }
      const res = summonShenronWish(prog, wishId, { zSoulCatalog: Z_SOUL_CATALOG });
      if (res.ok) {
        prog.dragonBalls = st.collectedBalls.length;
        prog.shenronWishesGranted = [...st.grantedWishes];
        saveProgressionV2(prog);
        audio.playDBZEvent('shenron_summon_thunder', sim.fighters[0]?.pos || { x: 0, y: 2, z: 0 }, { intensity: 1.18 });
        audio.director?.triggerSidechainDuck?.({ duckDb: -4.5, durationMs: 420, preDropMs: 50 });
        vfx.triggerDramaticFinishVfx?.(sim.fighters[0]?.pos || { x: 0, y: 2, z: 0 }, {
          beamHex: '#22c55e',
          accentHex: '#fde047',
          durationSec: 2.2,
          camera,
          cameraRig,
          worldZones,
          renderPipe: pipe,
        });
        if (res.rewardsApplied?.unlockedArenaVariant === 'west_city_storm' && sim.zoneId === 'west_city') {
          applyMood('west_city_storm');
        }
        hud.showAchievementToast({ title: `SHENRON WISH: ${res.wish.name}` });
      }
    },
    onCopyInviteLink: (url, roomCode) => {
      const canonical = net.getInviteUrl?.() || buildInviteRoomUrl(roomCode || net.roomCode, net.relayUrl, {
        mode: net.mode,
        raidBossId: net.raidBossId,
        zoneId: sim.zoneId,
      }) || url;
      if (canonical && navigator.clipboard) navigator.clipboard.writeText(canonical).catch(() => {});
      ensureAudioUnlocked();
      audio.director?.playUiFoley?.('manga_confirm');
    },
    onRematch: () => {
      if (activeMode === 'online' && !peerDisconnectedTakeover) {
        net.sendRematchReady?.();
        hud.showCallout('REMATCH READY — WAITING FOR PEER...');
        return;
      }
      hud.callbacks.onRestart();
    },
    onControlPresetChange: (presetId) => {
      hud.inputStore.setControlPreset(presetId);
      hud.syncSkillGlyphs();
      ensureAudioUnlocked();
      audio.director?.playUiFoley?.('manga_confirm');
      hud.showContextPrompt(presetId === 'classic_tenkaichi' ? 'CLASSIC TENKAICHI' : 'STANDARD CONTROLS', 1400);
    },
    onStartCampaign: async (chapter, perks) => {
      trainingDir.active = false;
      activeCampaignChapter = chapter;
      const chapRules = {
        ...(chapter.rules || {}),
        raidBossId: chapter.raidBossId || chapter.rules?.raidBossId || null,
      };
      await launchBattleSession({
        modeName: 'campaign',
        zoneId: chapter.zoneId,
        fighter0: chapter.playerFighter,
        fighter1: chapter.rivalFighter,
        team0: chapter.playerTeam || null,
        team1: chapter.rivalTeam || null,
        alt1: chapter.rivalAltCostume || 0,
        raidBossId: chapRules.raidBossId,
        difficulty: chapter.difficulty,
        rules: chapRules,
        perks0: perks,
        calloutText: chapter.isRaidBoss ? `RAID BOSS · ${chapter.title}` : `CH.${chapter.number} · ${chapter.title}`,
      });
    },
    onStartTournament: async ({ playerFighterId, playerAltCostume, alt0, zoneId, ringOutEnabled }, perks) => {
      trainingDir.active = false;
      activeCampaignChapter = null;
      const useAlt = alt0 ?? playerAltCostume ?? 0;
      const match = tournamentMgr.startTournament({ playerFighterId, playerAltCostume: useAlt, zoneId, ringOutEnabled, seed: Date.now() & 0xffff });
      if (!match) return;
      await launchBattleSession({
        modeName: 'tournament',
        zoneId: match.zoneId,
        fighter0: match.playerFighterId,
        fighter1: match.rivalFighterId,
        alt0: match.playerAltCostume,
        alt1: match.rivalAltCostume,
        difficulty: match.difficulty,
        rules: match.rules,
        perks0: perks,
        calloutText: `${match.roundLabel} · VS ${match.rivalName.toUpperCase()}`,
      });
    },
    onStartTraining: async ({ trialIdx, fighter0, fighter1, zoneId, alt0, dummyBehavior }, perks) => {
      activeCampaignChapter = null;
      if (trialIdx >= 0) {
        const trial = trainingDir.startTrial(trialIdx);
        trainingConfig.dummyBehavior = trial.dummyBehavior;
      } else {
        trainingDir.startFreeDojo();
        if (dummyBehavior) trainingConfig.dummyBehavior = dummyBehavior;
      }
      await launchBattleSession({
        modeName: 'training',
        zoneId: zoneId || 'time_chamber',
        fighter0,
        fighter1,
        alt0,
        difficulty: 'z_fighter',
        rules: { timeLimitSec: 0, ringOutEnabled: false },
        perks0: perks,
        calloutText: trialIdx >= 0 ? `TRIAL ${trialIdx + 1}: ${trainingDir.getCurrentTrial().title}` : 'TRAINING DOJO — [BACKSPACE] RESET',
        skipIntro: true,
      });
    },
    onStartSurvival: async ({ playerFighterId, playerAltCostume, alt0 }, perks) => {
      trainingDir.active = false;
      activeCampaignChapter = null;
      const useAlt = alt0 ?? playerAltCostume ?? 0;
      const waveCfg = survivalMgr.start({ playerFighterId, playerAltCostume: useAlt, maxHpBonus: perks?.maxHpBonus || 0, seed: Date.now() & 0xffff });
      await launchBattleSession({
        modeName: 'survival',
        zoneId: waveCfg.zoneId,
        fighter0: waveCfg.playerFighterId,
        fighter1: waveCfg.rivalFighterId,
        alt0: waveCfg.playerAltCostume,
        alt1: waveCfg.rivalAltCostume,
        raidBossId: waveCfg.raidBossId || waveCfg.rules?.raidBossId || null,
        difficulty: waveCfg.difficulty,
        rules: { ...(waveCfg.rules || {}), raidBossId: waveCfg.raidBossId || waveCfg.rules?.raidBossId || null },
        perks0: perks,
        startHp0: waveCfg.playerStartHp,
        calloutText: waveCfg.isBossWave ? `RAID BOSS · WAVE 1` : `ZENKAI SURVIVAL · WAVE 1`,
      });
    },
    onContinueMode: async () => {
      if (activeMode === 'campaign' && activeCampaignChapter) {
        const nextIdx = CAMPAIGN_CHAPTERS.findIndex((c) => c.id === activeCampaignChapter.id) + 1;
        const nextCh = CAMPAIGN_CHAPTERS[nextIdx];
        if (nextCh) {
          activeCampaignChapter = nextCh;
          await launchBattleSession({
            modeName: 'campaign',
            zoneId: nextCh.zoneId,
            fighter0: nextCh.playerFighter,
            fighter1: nextCh.rivalFighter,
            team0: nextCh.playerTeam || null,
            team1: nextCh.rivalTeam || null,
            alt1: nextCh.rivalAltCostume || 0,
            raidBossId: nextCh.raidBossId || nextCh.rules?.raidBossId || null,
            difficulty: nextCh.difficulty,
            rules: { ...(nextCh.rules || {}), raidBossId: nextCh.raidBossId || nextCh.rules?.raidBossId || null },
            calloutText: nextCh.isRaidBoss ? `RAID BOSS · ${nextCh.title}` : `CH.${nextCh.number} · ${nextCh.title}`,
          });
          return;
        }
      } else if (activeMode === 'tournament') {
        const nextMatch = tournamentMgr.getCurrentPlayerMatch();
        if (nextMatch) {
          await launchBattleSession({
            modeName: 'tournament',
            zoneId: nextMatch.zoneId,
            fighter0: nextMatch.playerFighterId,
            fighter1: nextMatch.rivalFighterId,
            alt0: nextMatch.playerAltCostume,
            alt1: nextMatch.rivalAltCostume,
            difficulty: nextMatch.difficulty,
            rules: nextMatch.rules,
            calloutText: `${nextMatch.roundLabel} · VS ${nextMatch.rivalName.toUpperCase()}`,
          });
          return;
        }
      } else if (activeMode === 'survival' && survivalMgr.active) {
        const nextWave = survivalMgr.getCurrentWaveConfig();
        if (nextWave) {
          await launchBattleSession({
            modeName: 'survival',
            zoneId: nextWave.zoneId,
            fighter0: nextWave.playerFighterId,
            fighter1: nextWave.rivalFighterId,
            alt0: nextWave.playerAltCostume,
            alt1: nextWave.rivalAltCostume,
            raidBossId: nextWave.raidBossId || nextWave.rules?.raidBossId || null,
            difficulty: nextWave.difficulty,
            rules: { ...(nextWave.rules || {}), raidBossId: nextWave.raidBossId || nextWave.rules?.raidBossId || null },
            startHp0: nextWave.playerStartHp,
            calloutText: nextWave.isBossWave ? `RAID BOSS · WAVE ${nextWave.wave}` : `ZENKAI SURVIVAL · WAVE ${nextWave.wave}`,
          });
          return;
        }
      }
      menuStage = 'hub_showcase';
      cameraRig.setMenuCameraStage('hub_showcase');
      hud.showLobby();
      isAttract = true;
    },
    onOnlineEnter: async ({ relayUrl } = {}) => {
      if (inviteAutoJoining || !hudRef) return;
      try {
        if (relayUrl !== undefined) net.setRelayUrl(relayUrl);
        hudRef.setOnlineStatus({ connecting: true, error: '' });
        await net.connect({ relayUrl });
        hudRef.setLobbyState(adaptLobbyStateForHud(net.getLobbyState?.()));
        const rooms = await net.fetchOpenRooms();
        hudRef.setOpenRooms(rooms || []);
      } catch (err) {
        const msg = String(err?.message || err || 'Unable to connect');
        hudRef.setOnlineStatus({ connecting: false, error: msg });
        showOnlineErrorToast(msg);
      }
    },
    onCancelRoom: () => {
      net.cancelRoom?.();
      hud.setLobbyState(adaptLobbyStateForHud(net.getLobbyState?.()));
    },
    onLobbyUpdate: (partial) => { net.sendLobbyUpdate?.(partial); },
    onLobbyReady: (ready) => { net.sendLobbyReady?.(ready); },
    onSkipIntro: () => finishOrSkipIntroCinema(true),
    onQuickMatch: async ({ fighterId, zoneId, team, teamSize, mode, raidBossId, relayUrl }) => {
      await net.connect({ relayUrl });
      net.quickMatch(zoneId, fighterId, { team, teamSize, mode, raidBossId });
    },
    onCreateRoom: async ({ fighterId, zoneId, team, teamSize, mode, raidBossId, relayUrl }) => {
      await net.connect({ relayUrl });
      net.createRoom(zoneId, fighterId, { team, teamSize, mode, raidBossId });
    },
    onJoinRoom: async ({ roomCode, fighterId, team, teamSize, mode, raidBossId, relayUrl }) => {
      await net.connect({ relayUrl });
      net.joinRoom(roomCode, fighterId, { team, teamSize, mode, raidBossId });
    },
    onRelayUrlChange: async (url) => {
      net.setRelayUrl(url);
      hud.setOnlineStatus({ connecting: true, error: '' });
      await net.connect({ relayUrl: url, forceReconnect: true });
      const rooms = await net.fetchOpenRooms();
      hud.setOpenRooms(rooms || []);
    },
    onRefreshRooms: async () => {
      const rooms = await net.fetchOpenRooms();
      hud.setOpenRooms(rooms || []);
      return rooms || [];
    },
    onSwitchZone: (z) => applyZoneSwitch(z),
    onCycleMood: () => { moodIdx = (moodIdx + 1) % MOOD_ORDER.length; applyMood(MOOD_ORDER[moodIdx]); },
    onQualityChange: (q) => setQualityTier(q),
    onVolumeChange: (v) => audio.setVolumes({ master: v }),
    onAudioSettingsChange: (cfg) => {
      audio.setVolumes(cfg);
      if (cfg?.voiceChatterLevel) {
        audio.director?.setVoiceChatterLevel?.(cfg.voiceChatterLevel);
      }
    },
    onUiSound: (kind, meta) => {
      ensureAudioUnlocked();
      const foleyMap = {
        hover: 'hover',
        confirm: 'manga_confirm',
        back: 'manga_back',
        select_fighter: 'faceoff_clash',
        zone_switch: 'manga_slash',
        scouter_lock: 'scouter_lock',
        free_fly: 'manga_back',
        capsule_upgrade: 'capsule_upgrade',
        awaken_ready: 'awaken_ready',
        shenron_surge: 'manga_confirm',
      };
      const foleyPlayed = audio.director?.playUiFoley?.(foleyMap[kind] || kind);
      if (!foleyPlayed) audio.playUiSound(kind, meta);
      else if (kind === 'select_fighter' && meta?.fighterId) {
        audio.playVoice('slot0', meta.fighterId, 'select', { gain: 0.98 });
      }
    },
    onA11yChange: (a11y) => applyComfortSettings(a11y),
    onTrainingConfigChange: (cfg) => {
      trainingConfig = { ...trainingConfig, ...cfg };
      sim.matchRules.rules.trainingDummyBehavior = trainingConfig.dummyBehavior || 'stand';
      sim.matchRules.rules.autoRefillKi = Boolean(trainingConfig.infiniteKi);
      sim.matchRules.rules.autoRefillHp = Boolean(trainingConfig.autoRegenHp);
    },
    onResetTrainingPositions: () => {
      if (activeMode !== 'training') return;
      sim.resetTrainingPositions();
      hud.showCallout('POSITIONS RESET');
    },
    onTagSwitch: (teamIdx) => { edgePress.tagSwitchSlot = teamIdx; },
    onRestart: () => {
      if (activeMode === 'online' && !peerDisconnectedTakeover) {
        net.sendRematchReady?.();
        hud.showCallout('REMATCH READY...');
        return;
      }
      if (activeMode === 'online' && peerDisconnectedTakeover) {
        activeMode = sim.mode === 'coop_raid' ? 'coop_raid' : 'vs';
        peerDisconnectedTakeover = false;
        localSlot = 0;
      }
      isAttract = false;
      ensureAudioUnlocked();
      resetCombatRuntime({
        zoneId: sim.zoneId,
        mode: sim.mode,
        fighter0: sim.fighters[0].fighterId,
        fighter1: sim.fighters[1].fighterId,
        fighter2: sim.fighters[2]?.fighterId || null,
        team0: sim.teamBattle.isTeamBattle() ? sim.teamBattle.teams[0].map((m) => m.fighterId) : null,
        team1: sim.teamBattle.isTeamBattle() ? sim.teamBattle.teams[1].map((m) => m.fighterId) : null,
        raidBossId: sim.raidBoss?.active ? sim.raidBoss.bossId : null,
        seed: Date.now() & 0xffff,
        perks0: hud.getActivePerks(),
        rules: sim.matchRules.rules,
      });
      audio.setMusicState('battle', { zoneId: sim.zoneId, freeRoam });
      const rematchCue = resolveAnnouncerStartCue(sim.zoneId, sim.mode === 'coop_raid');
      if (!freeRoam && activeMode !== 'training' && !isAgentMode) {
        startStagedIntroCinema({ calloutText: 'FIGHT!', announcerCue: rematchCue });
      } else {
        sim.setIntroStaging(false);
        cameraRig.introTimerSec = 0;
        cameraRig.snapToPlayer(sim, localSlot);
        if (freeRoam) cameraRig.syncFreeAnglesFromCamera();
        playFightStartSlam('REMATCH!', rematchCue);
      }
    },
    onReturnToTitle: () => {
      clearTimers();
      exitFreeFlyPointerLock();
      if (activeMode === 'online' || net.roomCode) {
        net.disconnect({ notifyPeer: true });
      }
      hud.hideMatchResult();
      hud.setTrainingOverlay({ active: false });
      hud.onboardingRibbon?.hide();
      hud.clearBanter?.();
      hud.showNetBanner?.('');
      hud.setNetTelemetry?.({ active: false });
      trainingDir.active = false;
      peerDisconnectedTakeover = false;
      isAttract = true;
      menuStage = 'hub_showcase';
      cameraRig.setMenuCameraStage('hub_showcase');
      matchOutcomeSaved = false;
      resetCombatRuntime({
        zoneId: sim.zoneId,
        mode: 'pvp_1v1',
        fighter0: sim.fighters[0].fighterId,
        fighter1: sim.fighters[1]?.fighterId || 'cell',
        seed: 4201,
        perks0: hud.getActivePerks(),
      });
      audio.setMusicState('lobby', { zoneId: sim.zoneId });
      hud.showLobby();
      hud.menuBlade.setStep('hub');
    },
    onToggleLockOn: () => {
      if (isAttract) return;
      setFlightLockOn(!lockOn);
    },
    onTouchAnalog: (mx, mz) => { touchAnalog.x = mx; touchAnalog.z = mz; },
    onTouchInput: (key, pressed) => {
      touchState[key] = pressed;
      if (!pressed) return;
      if (key === 'attack') edgePress.attack = true;
      if (key === 'special') edgePress.special = true;
      if (key === 'vanish') edgePress.vanish = true;
      if (key === 'grab') edgePress.grab = true;
      if (key === 'revenge') edgePress.revenge = true;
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
    },
    onUpgradePerk: (perks) => { sim.fighters[0].perks = perks; },
  });
  hudRef = hud;

  // Sync default Hub showcase metadata to Plate 06 (`cell_games`, Goku vs Perfect Cell)
  if (!inviteInfo) {
    hud.menuBlade.state.zoneId = 'cell_games';
    hud.menuBlade.state.fighter0 = 'goku';
    hud.menuBlade.state.fighter1 = 'cell';
    hud.menuBlade.refresh();
  }

  applyComfortSettings(hud.inputStore.a11y);
  const initialChatterLevel = hud.audioSettings?.voiceChatterLevel || hud.inputStore?.a11y?.voiceChatterLevel || 'reduced';
  audio.director?.setVoiceChatterLevel?.(initialChatterLevel);
  audio.setVoiceCaptionHandler((speaker, text, durMs, meta = null) => {
    const subMode = hud.inputStore.a11y.subtitleMode || (hud.inputStore.a11y.subtitles ? 'major' : 'off');
    if (subMode === 'off') return;
    if (subMode === 'major' && meta) {
      const isMajorDialogue = Boolean(
        meta.isAnnouncer ||
        meta.isMajor ||
        speaker === 'announcer' ||
        MAJOR_CAPTION_CUES.has(meta.cue)
      );
      if (!isMajorDialogue || meta.isEffort) return;
    }
    hud.showSubtitle(speaker, text, durMs);
  });
  if (isAgentMode) {
    bootLoaderHidden = true;
    bootLoader.setProgress(100, 'ARENA READY');
    bootLoader.hideWithWipe({ immediate: true });
  }

  dda = new DynamicDifficultyDirector({
    baseSkill01: hud.progression.playerSkill01,
    winStreak: hud.progression.winStreak,
    lossStreak: hud.progression.lossStreak,
  });

  // 7. Remappable Keyboard, Mouse & Gamepad Input Handlers (Standard & Classic Tenkaichi + Radial Wheel + Co-Op Target Switch)
  const actionMatches = (action, code) => hud.inputStore.binds[action] === code;
  const isActionHeld = (action) => keys.has(hud.inputStore.binds[action]);

  function cycleCoopTarget() {
    if (sim.fighters.length < 3) return;
    const bossSlot = sim.raidBoss?.active ? (sim.raidBoss.slot ?? 2) : 2;
    const allySlot = localSlot === 0 ? 1 : 0;
    coopTargetSlot = coopTargetSlot === allySlot ? bossSlot : (coopTargetSlot === bossSlot ? allySlot : bossSlot);
    const tgt = sim.fighters[coopTargetSlot];
    audio.director?.playUiFoley?.('scouter_lock');
    hud.showContextPrompt(`LOCK: ${FIGHTERS_DATA[tgt?.fighterId]?.name || 'BOSS'}`, 1000);
  }

  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
    const code = e.code;
    if (code === 'Escape') exitFreeFlyPointerLock();
    if (!isAttract && (code === 'Space' || code === 'Enter' || code === 'KeyJ')) {
      if (introCinemaActive || cameraRig.isIntroFaceOffActive?.()) {
        e.preventDefault();
        finishOrSkipIntroCinema(true);
        return;
      }
      if (cameraRig.isDramaticFinishCamActive?.()) cameraRig.skipDramaticFinishCam?.();
    }
    if (hud.inputStore.activeDevice !== 'kbm') {
      hud.inputStore.setActiveDevice('kbm');
      hud.syncSkillGlyphs();
    }
    if (!isAttract && (actionMatches('radialPeek', code) || code === 'AltLeft' || code === 'AltRight')) {
      hud.setRadialPeekOpen?.(true);
    }
    if (!keys.has(code)) {
      if (code === 'KeyJ' || actionMatches('attack', code)) { edgePress.attack = true; edgePress.clashMash = true; }
      if (code === 'KeyL' || actionMatches('ki', code)) edgePress.kiTap = true;
      if (actionMatches('special', code)) edgePress.special = true;
      if (actionMatches('guardVanish', code)) edgePress.vanish = true;
      if (actionMatches('grab', code)) edgePress.grab = true;
      if (actionMatches('revengeCounter', code)) edgePress.revenge = true;
      if (actionMatches('zBurst', code)) edgePress.zBurst = true;
      if (actionMatches('dash', code) || code === 'ShiftRight') {
        const nowTap = performance.now();
        if (nowTap - lastDashTapAtMs <= 240) edgePress.zBurst = true;
        lastDashTapAtMs = nowTap;
        edgePress.dashTap = true;
      }
      if (actionMatches('awaken', code)) edgePress.transform = true;
      if (actionMatches('superBeam', code)) edgePress.beam = true;
      if (actionMatches('ascend', code)) { edgePress.ascendPressed = true; edgePress.clashMash = true; }
      if (actionMatches('kiCharge', code)) {
        edgePress.clashSurge = true;
        if (isActionHeld('dash') || keys.has('ShiftRight')) edgePress.zBurst = true;
      }
      if (actionMatches('targetSwitch', code) && !isAttract) {
        cycleCoopTarget();
      }
      if (actionMatches('tagNext', code)) {
        const b = sim.teamBattle.findNextAliveIndex(localSlot);
        if (b >= 0) edgePress.tagSwitchSlot = b;
      }
      if (actionMatches('tagPrev', code)) {
        const benches = sim.teamBattle.teams[localSlot].map((m, idx) => ({ m, idx })).filter((x) => x.idx !== sim.teamBattle.activeIdx[localSlot] && !x.m.ko);
        if (benches.length) edgePress.tagSwitchSlot = benches[benches.length - 1].idx;
      }
      if ((actionMatches('resetTraining', code) || code === 'Backspace') && activeMode === 'training' && !isAttract) {
        sim.resetTrainingPositions();
        hud.showCallout('POSITIONS RESET');
      }
      if (actionMatches('lockOn', code)) {
        e.preventDefault();
        setFlightLockOn(!lockOn);
      }
      if (code === 'KeyT' && (isAgentMode || hasDebugFlag) && !actionMatches('awaken', code)) {
        moodIdx = (moodIdx + 1) % MOOD_ORDER.length;
        applyMood(MOOD_ORDER[moodIdx]);
      }
    }
    keys.add(code);
  });
  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
    if (actionMatches('radialPeek', e.code) || e.code === 'AltLeft' || e.code === 'AltRight') {
      hud.setRadialPeekOpen?.(false);
    }
  });

  renderer.domElement.addEventListener('mousedown', (e) => {
    if (isAttract) return;
    ensureAudioUnlocked();
    if (introCinemaActive || cameraRig.isIntroFaceOffActive?.()) {
      finishOrSkipIntroCinema(true);
      return;
    }
    if (cameraRig.isDramaticFinishCamActive?.()) cameraRig.skipDramaticFinishCam?.();

    // Free-Fly Pointer Lock (enabled by default in live Free-Fly, STRICTLY disabled in `?agent=1`!)
    tryRequestFreeFlyPointerLock();
    if (e.button === 0) {
      if (!lockOn && (keys.has('AltLeft') || keys.has('AltRight'))) {
        pointerDrag = true; lastMouseX = e.clientX; lastMouseY = e.clientY; return;
      }
      lmbDown = true; lmbDownAtMs = performance.now(); lmbHeavyTriggered = false;
      edgePress.attack = true; edgePress.clashMash = true;
    } else if (e.button === 1) {
      e.preventDefault();
      mmbDown = true; mmbDragged = false; mmbStartX = e.clientX; mmbStartY = e.clientY;
      pointerDrag = true; lastMouseX = e.clientX; lastMouseY = e.clientY;
    } else if (e.button === 2) {
      e.preventDefault();
      if (keys.has('ShiftLeft') || keys.has('ShiftRight')) edgePress.beam = true;
      else if (keys.has('AltLeft') || keys.has('AltRight')) edgePress.special = true;
      else { edgePress.kiTap = true; rmbShootHold = true; }
    }
  });
  window.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || isAttract) return;
    if (e.target === renderer.domElement) return;
    if (hud.settings.style.display !== 'none') return;
    if (e.target?.closest?.('button, input, select, textarea, a, label, #dbz-ko-overlay, #dbz-settings-blade')) return;
    ensureAudioUnlocked();
    if (introCinemaActive || cameraRig.isIntroFaceOffActive?.()) {
      finishOrSkipIntroCinema(true);
      return;
    }
    if (cameraRig.isDramaticFinishCamActive?.()) {
      cameraRig.skipDramaticFinishCam?.();
      return;
    }
    const clashActive = Boolean(sim.beamClash?.clash?.active || sim.meleeClash?.clash?.active);
    if (clashActive) {
      edgePress.clashMash = true;
    } else if (!sim.matchOver) {
      lmbDown = true; lmbDownAtMs = performance.now(); lmbHeavyTriggered = false;
      edgePress.attack = true; edgePress.clashMash = true;
    }
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) { if (lmbHeavyTriggered) edgePress.heavyRelease = true; lmbDown = false; lmbHeavyTriggered = false; }
    else if (e.button === 1 && mmbDown) { if (!mmbDragged && !isAttract) edgePress.special = true; mmbDown = false; mmbDragged = false; }
    else if (e.button === 2) rmbShootHold = false;
    pointerDrag = false;
  });
  window.addEventListener('blur', () => {
    exitFreeFlyPointerLock();
    keys.clear(); lmbDown = false; lmbHeavyTriggered = false; rmbShootHold = false; mmbDown = false; mmbDragged = false; pointerDrag = false;
    cursorNormX = 0; cursorNormY = 0; cursorActive = false;
    hud.setRadialPeekOpen?.(false);
  });
  document.addEventListener('mouseleave', () => {
    cursorNormX = 0; cursorNormY = 0; cursorActive = false;
  });
  window.addEventListener('mousemove', (e) => {
    const sens = hud.inputStore.a11y.cameraSensitivity ?? 1.0;
    const invY = Boolean(hud.inputStore.a11y.invertY);
    if (!lockOn && !isAttract && document.pointerLockElement === renderer.domElement) {
      cameraRig.applyPointerLockDelta?.(e.movementX || 0, e.movementY || 0, { sensitivity: sens, invertY: invY });
      return;
    }
    const vw = Math.max(1, window.innerWidth || 1280);
    const vh = Math.max(1, window.innerHeight || 720);
    cursorNormX = Math.max(-1, Math.min(1, (e.clientX / vw) * 2 - 1));
    cursorNormY = Math.max(-1, Math.min(1, (e.clientY / vh) * 2 - 1));
    cursorActive = true;
    if (!pointerDrag) return;
    const dx = e.clientX - lastMouseX;
    const dy = e.clientY - lastMouseY;
    lastMouseX = e.clientX; lastMouseY = e.clientY;
    if (mmbDown && Math.hypot(e.clientX - mmbStartX, e.clientY - mmbStartY) > 6) mmbDragged = true;
    const invSign = invY ? -1 : 1;
    cameraRig.freeYaw -= dx * 0.0055 * sens;
    cameraRig.freePitch = Math.max(-1.0, Math.min(1.0, cameraRig.freePitch - dy * 0.0045 * sens * invSign));
  });
  renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

  function collectLocalInput() {
    const prevDev = hud.inputStore.activeDevice;
    const gp = hud.inputStore.pollGamepadSnapshot();
    if (hud.inputStore.activeDevice !== prevDev) hud.syncSkillGlyphs();
    if (gp && (gp.ascendPressed || gp.attackPressed)) {
      if (introCinemaActive || cameraRig.isIntroFaceOffActive?.()) {
        finishOrSkipIntroCinema(true);
        return createEmptyInput();
      }
      if (cameraRig.isDramaticFinishCamActive?.()) cameraRig.skipDramaticFinishCam?.();
    }
    if (gp) {
      if (Boolean(gp.radialPeek) !== prevGamepadRadialPeek) {
        prevGamepadRadialPeek = Boolean(gp.radialPeek);
        hud.setRadialPeekOpen?.(prevGamepadRadialPeek);
      }
      if (gp.targetSwitchPressed) cycleCoopTarget();
    }

    if (!lockOn) {
      const steerYaw = (keys.has('ArrowLeft') ? 1 : 0) - (keys.has('ArrowRight') ? 1 : 0) - (gp?.camX || 0);
      const invY = hud.inputStore.a11y.invertY ? -1 : 1;
      const steerPitch = ((keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0) - (gp?.camY || 0)) * invY;
      const sens = hud.inputStore.a11y.cameraSensitivity ?? 1.0;
      cameraRig.freeYaw += steerYaw * 0.038 * sens;
      cameraRig.freePitch = Math.max(-1.0, Math.min(1.0, cameraRig.freePitch + steerPitch * 0.030 * sens));
    }
    if (gp?.toggleLockOn) {
      setFlightLockOn(!lockOn, { announce: false });
    }

    const localFighter = sim.fighters[localSlot] || sim.fighters[0];
    const localInHitstun = localFighter?.state === 'hitstun' || (localFighter?.hitstunTicks || 0) > 0;
    const inp = createEmptyInput();
    const kbX = (isActionHeld('moveRight') || touchState.right ? 1 : 0) - (isActionHeld('moveLeft') || touchState.left ? 1 : 0);
    const kbZ = (isActionHeld('moveForward') || touchState.fwd ? 1 : 0) - (isActionHeld('moveBack') || touchState.back ? 1 : 0);
    inp.moveX = Math.max(-1, Math.min(1, kbX + touchAnalog.x + (gp?.moveX || 0)));
    inp.moveZ = Math.max(-1, Math.min(1, kbZ + touchAnalog.z + (gp?.moveZ || 0)));
    inp.ascend = isActionHeld('ascend') || Boolean(touchState.ascend) || Boolean(gp?.ascend);
    inp.ascendPressed = edgePress.ascendPressed || Boolean(gp?.ascendPressed);
    inp.dive = isActionHeld('dive') || keys.has('ControlLeft') || keys.has('ControlRight') || Boolean(touchState.dive) || Boolean(gp?.dive);
    inp.dash = isActionHeld('dash') || keys.has('ShiftRight') || Boolean(touchState.dash) || Boolean(gp?.dash);
    inp.dashTap = edgePress.dashTap || Boolean(gp?.dashTap);
    inp.zBurstPressed = Boolean(edgePress.zBurst || gp?.zBurstPressed);
    inp.attackPressed = edgePress.attack || Boolean(gp?.attackPressed);
    const lmbChargingHeavy = lmbDown && !pointerDrag && (performance.now() - lmbDownAtMs >= 340);
    if (lmbChargingHeavy) lmbHeavyTriggered = true;
    inp.heavyHold = keys.has('KeyK') || isActionHeld('heavy') || lmbChargingHeavy || Boolean(gp?.heavyHold);
    inp.heavyRelease = edgePress.heavyRelease || Boolean(gp?.heavyRelease);
    inp.finisherDir = gp?.finisherDir || (inp.ascend ? 1 : inp.dive ? -1 : inp.moveZ > 0.45 ? 2 : 0);
    inp.kiBlastTap = edgePress.kiTap || Boolean(gp?.kiBlastTap);
    inp.kiBlastHold = rmbShootHold || keys.has('KeyL') || isActionHeld('ki') || Boolean(gp?.kiBlastHold);
    inp.specialPressed = edgePress.special || Boolean(gp?.specialPressed);
    inp.guardHold = isActionHeld('guardVanish') || Boolean(touchState.guard) || Boolean(gp?.guardHold);
    inp.perceptionHold = Boolean((inp.guardHold && (isActionHeld('grab') || keys.has('KeyB'))) || gp?.perceptionHold);
    inp.vanishPressed = edgePress.vanish || Boolean(gp?.vanishPressed);
    inp.grabPressed = Boolean(edgePress.grab || gp?.grabPressed);
    inp.revengePressed = Boolean(
      edgePress.revenge ||
      gp?.revengePressed ||
      (localInHitstun && inp.guardHold && (edgePress.clashSurge || edgePress.touchCharge || gp?.clashSurge))
    );
    inp.ukemiPressed = Boolean((localFighter?.hitstunTicks || 0) > 0 && (inp.ascendPressed || inp.vanishPressed));
    inp.chargeHold = isActionHeld('kiCharge') || Boolean(touchState.charge) || Boolean(gp?.chargeHold) || Boolean(gp?.sparkingChargeHold);
    inp.transformPressed = edgePress.transform || Boolean(gp?.transformPressed);
    inp.beamPressed = edgePress.beam || Boolean(gp?.beamPressed);
    inp.clashMash = edgePress.clashMash || Boolean(gp?.clashMash);
    inp.clashSurge = edgePress.clashSurge || Boolean(gp?.clashSurge);
    inp.tagSwitchSlot = edgePress.tagSwitchSlot;
    if (gp?.tagNext) {
      const b = sim.teamBattle.findNextAliveIndex(localSlot);
      if (b >= 0) inp.tagSwitchSlot = b;
    } else if (gp?.tagPrev) {
      const benches = sim.teamBattle.teams[localSlot].map((m, idx) => ({ m, idx })).filter((x) => x.idx !== sim.teamBattle.activeIdx[localSlot] && !x.m.ko);
      if (benches.length) inp.tagSwitchSlot = benches[benches.length - 1].idx;
    }
    inp.lockOn = lockOn;
    inp.cameraYaw = cameraRig.freeYaw;
    inp.cameraPitch = cameraRig.freePitch;
    inp.freeRoam = freeRoam;

    Object.keys(edgePress).forEach((k) => { edgePress[k] = k === 'tagSwitchSlot' ? -1 : false; });
    return inp;
  }

  // 8. Install v17.0 Debug, LookDev 6-Plate Parity & Internal Browser Bridge
  const debugApi = installDebugAndLookDevBridge({
    pipe, sim, fixedEngine, audio, worldZones, fighterViews, extraRosterViews,
    ensureExtraRosterLoaded, lookDevKeyLight, vfx, cameraRig, hud, dda, aiRng,
    moodForZone, applyZoneSwitch, resetCombatRuntime,
    getNetTelemetry: getUnifiedNetTelemetry,
    getState: () => ({ isAttract, activeMode, menuStage, localSlot, lockOn, freeRoam, currentFps }),
    setState: (patch) => {
      if (patch.isAttract !== undefined) isAttract = patch.isAttract;
      if (patch.activeMode !== undefined) activeMode = patch.activeMode;
      if (patch.menuStage !== undefined) menuStage = patch.menuStage;
      if (patch.localSlot !== undefined) localSlot = patch.localSlot;
    },
  });
  debugApi.net = net;
  debugApi.getRollbackStats = () => rollback.getStats();
  debugApi.isAiTakeoverActive = () => peerDisconnectedTakeover;

  // Enrich window.inspectGame() with v18.0 online, rollback, tempo-DDA, cinema, audio & comfort telemetry
  const baseInspectGame = window.inspectGame;
  window.inspectGame = () => {
    const base = typeof baseInspectGame === 'function' ? baseInspectGame() : {};
    return {
      ...base,
      version: '18.0',
      graphicsBackend: pipe.graphicsBackend || null,
      comfort: { ...hud.inputStore.a11y },
      voiceChatterLevel: audio.director?.voiceChatterLevel || hud.audioSettings?.voiceChatterLevel || 'reduced',
      introStagingActive: Boolean(sim.introStagingActive),
      introCinemaActive: Boolean(introCinemaActive),
      playerTempo01: dda?.getPlayerTempo01?.() ?? 0.5,
      controlPreset: hud.inputStore.getControlPreset(),
      raidBoss: sim.raidBoss?.active
        ? {
            active: true,
            bossId: sim.raidBoss.bossId,
            slot: sim.raidBoss.slot ?? (sim.fighters.length >= 3 ? 2 : 1),
            name: sim.raidBoss.name,
            phase: sim.raidBoss.phase,
            maxPhases: sim.raidBoss.maxPhases,
            staggerHp: Math.round(sim.raidBoss.staggerHp || 0),
            maxStaggerHp: Math.round(sim.raidBoss.maxStaggerHp || 100),
            staggeredTicks: sim.raidBoss.staggeredTicks || 0,
            telegraphKind: sim.raidBoss.telegraphKind || 'none',
          }
        : { active: false },
      dragonBalls: sim.dragonBalls
        ? {
            orbsCount: sim.dragonBalls.orbs?.length || 0,
            collectedBySlot: [...(sim.dragonBalls.collectedBySlot || [0, 0])],
            surgeTicks: [...(sim.dragonBalls.surgeTicks || [0, 0])],
          }
        : null,
      online: {
        active: activeMode === 'online',
        mode: sim.mode,
        connected: net.connected,
        transport: net.getTransportLabel(),
        transportTier: net.rtc?.isOpen() ? 'webrtc_p2p' : net.transport,
        isLocalOnly: Boolean(net.isLocalOnly),
        activeBrokers: net.signaling?.getReadyBrokers?.() || [],
        roomCode: net.roomCode,
        localSlot,
        rttMs: net.rttMs,
        peerDisconnectedTakeover,
        backfillRole: peerDisconnectedTakeover ? peerBackfillRole : null,
        rollback: rollback.getStats(),
      },
      botBackfillActive: peerDisconnectedTakeover,
    };
  };

  const bridge = installInternalBrowserPlayBridge({
    renderer, scene, camera,
    onStartGame: () => { isAttract = false; hud.hideLobby(); ensureAudioUnlocked(); },
    onLoadBookmarkScene: (sc) => debugApi.loadBookmarkScene(sc),
    onToggleEffectAB: (eff, enabled) => {
      if (eff === 'bloom' && bloomPass) bloomPass.enabled = enabled;
      else worldZones.setEffectEnabled(eff, enabled);
    },
    onTriggerDemoAction: (kind) => debugApi.triggerDemoAction(kind),
    onSetLookDevCamera: (preset) => debugApi.setLookDevCamera(preset),
    onCycleMood: () => { moodIdx = (moodIdx + 1) % MOOD_ORDER.length; applyMood(MOOD_ORDER[moodIdx]); },
    ribbonTrails: vfx.ribbonTrails,
  });
  debugApi.measure90FrameProfile = bridge.measure90FrameProfile;

  // Boot-Time `?room=Z-XXXX` Invite URL Auto-Join -> route straight to dedicated Online Lobby!
  const sceneParam = urlParams.get('scene');
  if (inviteInfo && !isAgentMode) {
    hud.menuBlade.state.zoneId = inviteInfo.zoneId || (inviteInfo.mode === 'coop_raid' ? 'cell_games' : 'wasteland');
    if (inviteInfo.raidBossId) hud.menuBlade.state.raidBossId = inviteInfo.raidBossId;
    menuStage = 'faceoff';
    cameraRig.setMenuCameraStage('faceoff');
    hud.menuBlade.openOnlineWithRoomCode(inviteInfo.roomCode, inviteInfo.mode || 'pvp_1v1');
    hud.setOnlineStatus({ connecting: true, roomCode: inviteInfo.roomCode, waiting: true, error: '' });
    const guestFighter = inviteInfo.mode === 'coop_raid' ? 'goku' : 'vegeta';
    net.joinFromInviteUrl(window.location.href, guestFighter, {
      mode: inviteInfo.mode,
      raidBossId: inviteInfo.raidBossId,
      zoneId: inviteInfo.zoneId,
    }).catch(() => {}).finally(() => {
      inviteAutoJoining = false;
      vfx.prewarmShaders?.(renderer, camera);
      if (isAttract && !fighterViews[0].modelRoot) {
        Promise.all([fighterViews[0].setFighter('goku'), fighterViews[1].setFighter('vegeta')]).catch(() => {});
      }
    });
  } else if (sceneParam) {
    debugApi.loadBookmarkScene(sceneParam).catch(() => {});
  }

  // 9. Main 60 Hz Fixed-Timestep + Interpolated Render Loop (ZERO per-frame Three.js heap allocations!)
  let lastNow = performance.now();
  let fpsFrames = 0;
  let fpsTimer = lastNow;

  function stageLiveMenuActors() {
    const f0 = sim.fighters[0];
    const f1 = sim.fighters[1];
    if (!f0 || !f1) return;

    if (menuStage === 'faceoff') {
      const gx0 = -2.15, gz0 = 4.0;
      const gx1 = 2.15, gz1 = 4.0;
      const gy0 = sampleFloorOrWaterY(sim.zoneId, gx0, gz0);
      const gy1 = sampleFloorOrWaterY(sim.zoneId, gx1, gz1);
      titleFillLight.position.set(0, Math.max(gy0, gy1) + 2.5, gz0 + 4.2);
      titleFillLight.intensity = 0.65;

      f0.pos.x = gx0; f0.pos.y = gy0 + 0.02; f0.pos.z = gz0;
      f0.prevPos.x = gx0; f0.prevPos.y = gy0 + 0.02; f0.prevPos.z = gz0;
      f0.vel.x = 0; f0.vel.y = 0; f0.vel.z = 0;
      f0.yaw = 0.52; f0.pitchTilt = 0; f0.bankRoll = 0;
      f0.transformTier = previewTransformTier;
      f0.isAwakened = previewTransformTier >= 1;
      f0.state = 'idle'; f0.animClip = 'Idle';

      f1.pos.x = gx1; f1.pos.y = gy1 + 0.02; f1.pos.z = gz1;
      f1.prevPos.x = gx1; f1.prevPos.y = gy1 + 0.02; f1.prevPos.z = gz1;
      f1.vel.x = 0; f1.vel.y = 0; f1.vel.z = 0;
      f1.yaw = -0.52; f1.pitchTilt = 0; f1.bankRoll = 0;
      f1.transformTier = 1;
      f1.isAwakened = true;
      f1.state = 'idle'; f1.animClip = 'Idle';
      return;
    }

    // Default Hub Showcase / Title Attract / Saga / Shenron: Goku (~63% X) & Perfect Cell (~84% X) unclipped on open Cell Games marble ring!
    const sx0 = 1.25, sz0 = 8.5;
    const gy0 = sampleFloorOrWaterY(sim.zoneId, sx0, sz0);
    titleFillLight.position.set(sx0 + 2.4, gy0 + 2.2, sz0 + 3.4);
    titleFillLight.intensity = 0.58;

    f0.pos.x = sx0; f0.pos.y = gy0 + 0.02; f0.pos.z = sz0;
    f0.prevPos.x = sx0; f0.prevPos.y = gy0 + 0.02; f0.prevPos.z = sz0;
    f0.vel.x = 0; f0.vel.y = 0; f0.vel.z = 0;
    f0.yaw = 0.24; f0.pitchTilt = 0; f0.bankRoll = 0;
    f0.transformTier = previewTransformTier || 1;
    f0.isAwakened = f0.transformTier >= 1;
    f0.state = 'idle'; f0.animClip = 'Idle';

    const sx1 = 2.85, sz1 = 6.9;
    const gy1 = sampleFloorOrWaterY(sim.zoneId, sx1, sz1);
    f1.pos.x = sx1; f1.pos.y = gy1 + 0.04; f1.pos.z = sz1;
    f1.prevPos.x = sx1; f1.prevPos.y = gy1 + 0.04; f1.prevPos.z = sz1;
    f1.vel.x = 0; f1.vel.y = 0; f1.vel.z = 0;
    f1.yaw = Math.atan2(sx0 - sx1, sz0 - sz1);
    f1.pitchTilt = 0; f1.bankRoll = 0;
    f1.transformTier = 0;
    f1.isAwakened = false;
    f1.state = 'idle'; f1.animClip = 'Idle';
  }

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

    const settingsHidden = hud.settings.style.display === 'none';
    if (!settingsHidden && document.pointerLockElement === renderer.domElement) {
      exitFreeFlyPointerLock();
    }
    if (
      !lockOn &&
      !isAttract &&
      !sim.matchOver &&
      !introCinemaActive &&
      !cameraRig.lookDevPreset &&
      settingsHidden &&
      !isAgentMode &&
      cursorActive &&
      !pointerDrag &&
      document.pointerLockElement !== renderer.domElement
    ) {
      cameraRig.applyCursorFreeSteer?.(cursorNormX, cursorNormY, rawDt, {
        sensitivity: hud.inputStore.a11y.cameraSensitivity ?? 1.0,
        invertY: Boolean(hud.inputStore.a11y.invertY),
      });
    }

    const alpha = cameraRig.lookDevPreset
      ? 1.0
      : fixedEngine.step(rawDt, (dt) => {
          if (activeMode === 'online' && !onlineMatchReady) {
            return;
          }
          if (isAttract) {
            stageLiveMenuActors();
            return;
          }
          titleFillLight.intensity = 0;
          if (debugApi.hasDemoScript()) { debugApi.stepDemoScript(dt); return; }

          let evs = [];
          let localInputForStep = null;

          if (activeMode === 'online') {
            const localIn = collectLocalInput();
            localInputForStep = localIn;
            if (peerDisconnectedTakeover) {
              if (!sim.matchOver && !sim.introStagingActive) dda.observePlayerTempo(localIn, dt);
              const botIn = computeDisconnectTakeoverInput(sim, remoteTakeoverSlot, dda.getBotConfig(), aiRng);
              const in0 = localSlot === 0 ? localIn : botIn;
              const in1 = localSlot === 1 ? localIn : botIn;
              evs = sim.step([in0, in1], dt);
            } else {
              const delayFrames = rollback.getInputDelayFrames();
              const sendTick = sim.tick + delayFrames;
              const startSend = Math.max(sim.tick, lastSentLocalTick + 1);
              for (let t = startSend; t <= sendTick; t++) {
                rollback.recordLocalInput(t, localIn);
                net.sendInputTick(t, localIn);
              }
              lastSentLocalTick = Math.max(lastSentLocalTick, sendTick);
              const rbRes = rollback.step(sim, createEmptyInput(), remoteLatestInput, dt);
              evs = rbRes.events || [];
              let confirmedCs;
              while ((confirmedCs = rollback.popConfirmedChecksum())) {
                net.sendChecksumSync(confirmedCs.tick, confirmedCs.checksum, { mode: confirmedCs.mode });
              }
              if (localSlot === 0 && sim.tick % 45 === 0) net.sendSnapshot(sim.exportSnapshot());
            }
          } else if (activeMode === 'coop_raid' || sim.mode === 'coop_raid') {
            const in0 = collectLocalInput();
            localInputForStep = in0;
            if (!sim.matchOver && !sim.introStagingActive) dda.observePlayerTempo(in0, dt);
            const in1 = computeCpuBotInput(sim, 1, resolveAdaptiveBotConfig('super_warrior', dda), aiRng);
            const bossDiff = cpuDifficulty === 'dynamic' ? 'sparking_master' : cpuDifficulty;
            const in2 = computeCpuBotInput(sim, 2, resolveAdaptiveBotConfig(bossDiff, dda), aiRng);
            evs = sim.step([in0, in1, in2], dt);
          } else {
            const in0 = collectLocalInput();
            localInputForStep = in0;
            let in1;
            if (activeMode === 'training') {
              trainingDir.recordInput(in0, sim.tick);
              sim.matchRules.rules.trainingDummyBehavior = trainingConfig.dummyBehavior || 'stand';
              in1 = computeCpuBotInput(sim, 1, 'z_fighter', aiRng);
            } else {
              if (!sim.matchOver && !sim.introStagingActive && !freeRoam) {
                dda.observePlayerTempo(in0, dt);
              }
              const botCfg = resolveAdaptiveBotConfig(cpuDifficulty, dda);
              in1 = computeCpuBotInput(sim, 1, botCfg, aiRng);
            }
            evs = sim.step([in0, in1], dt);
          }

          if (!isAttract && !sim.matchOver && !introCinemaActive && !sim.introStagingActive && !hud._koVisible && hud.onboardingRibbon) {
            hud.onboardingRibbon.observeTick(dt, { input: localInputForStep, events: evs, sim, localSlot });
          }

          if (activeMode === 'training' && trainingDir.active) {
            const trRes = trainingDir.observeEvents(sim, evs);
            if (trRes?.completed) {
              hud.showCallout(`TRIAL CLEAR! +${trRes.trial.zeniReward} ZENI`);
              audio.director?.playUiFoley?.('capsule_upgrade');
              hud.progression.zeni += trRes.trial.zeniReward;
              if (!hud.progression.trialsCleared.includes(trRes.trial.id)) hud.progression.trialsCleared.push(trRes.trial.id);
              hud.recordMatchOutcome(true, 0, 0, null, null, { zeniReward: 0, bpReward: 200 });
            }
            const curTrial = trainingDir.trialMode ? trainingDir.getCurrentTrial() : null;
            const cleared = curTrial && trainingDir.completedTrials.has(curTrial.id);
            hud.setTrainingOverlay({
              active: true,
              trialText: curTrial ? `TRIAL ${curTrial.index}/8 · ${curTrial.title}: ${curTrial.objective}${cleared ? ' [CLEAR]' : ''}` : 'TRAINING DOJO · [ESC] DUMMY SETTINGS · [BACKSPACE] RESET',
              showNextTrial: Boolean(curTrial && cleared && trainingDir.currentTrialIdx < 7),
              onNextTrial: () => {
                const nt = trainingDir.startTrial(trainingDir.currentTrialIdx + 1);
                trainingConfig.dummyBehavior = nt.dummyBehavior;
                sim.resetTrainingPositions();
                hud.showCallout(`TRIAL ${nt.index}: ${nt.title}`);
              },
              inputHistory: trainingDir.inputHistory,
            });
          }

          const isAdaptiveDdaMode =
            activeMode === 'vs' ||
            activeMode === 'campaign' ||
            activeMode === 'tournament' ||
            activeMode === 'survival' ||
            activeMode === 'coop_raid';
          if (isAdaptiveDdaMode && !isAttract && !freeRoam && !sim.introStagingActive) {
            if (!sim.matchOver || evs.length > 0) dda.observeEvents(sim, evs, localSlot);
            if (!sim.matchOver && sim.tick > 0 && sim.tick % 60 === 0) dda.updateLive(sim, localSlot);
          }

          if (!isAttract && !sim.matchOver && !freeRoam && activeMode !== 'training') {
            for (let s = 0; s < sim.fighters.length; s++) {
              const f = sim.fighters[s];
              if (!lowHpSpoken[s] && !hasLowHpSpoken(sim.banter, s) && f && f.hp > 0 && f.hp < f.maxHp * 0.28) {
                lowHpSpoken[s] = true;
                markLowHpSpoken(sim.banter, s);
                audio.playVoice?.(slotVoiceChannel(s), f.fighterId, 'low_hp');
              }
            }
          }

          const hasTierUpSlotInEvs = new Set();
          for (let i = 0; i < evs.length; i++) {
            if (evs[i].type === 'transform_tier_up') hasTierUpSlotInEvs.add(evs[i].slot);
          }

          for (const ev of evs) {
            if (ev.hitstopMs > 0 && !cameraRig.lookDevPreset) fixedEngine.triggerHitStop(ev.hitstopMs, 0.04);

            if (ev.type === 'tag_switch') {
              fighterViews[ev.slot]?.setFighter(ev.toFighterId, { altCostume: altCostumes[ev.slot] });
              hud.showCallout(`TAG IN: ${FIGHTERS_DATA[ev.toFighterId]?.name || ev.toFighterId}!`);
            } else if (ev.type === 'tag_combo_switch') {
              hud.showCallout('TAG COMBO!');
            } else if (ev.type === 'banter_trigger') {
              hud.showBanter?.(ev.speakerId, ev.line, ev.durationMs || 2800);
              if (ev.trigger === 'hp_25' || ev.dedupedLowHp) {
                const spSlot = ev.speakerSlot ?? 1;
                lowHpSpoken[spSlot] = true;
                markLowHpSpoken(sim.banter, spSlot);
              }
              const voicedByPrimaryEvent =
                ev.trigger === 'awakened' ||
                ev.trigger === 'sparking_ignite' ||
                ev.trigger === 'dramatic_finish';
              if (ev.voiceCue && !voicedByPrimaryEvent) {
                audio.playVoice?.(slotVoiceChannel(ev.speakerSlot ?? 1), ev.speakerId, ev.voiceCue, { caption: ev.line });
              }
            } else if (ev.type === 'sparking_ignite' || ev.type === 'sparking_overdrive') {
              const sf = sim.fighters[ev.slot];
              hud.showDramaticBanner('SPARKING! OVERDRIVE!', 1600);
              audio.director?.triggerSidechainDuck?.({ duckDb: -4.5, durationMs: 360, preDropMs: 50 });
              if (sf) audio.playVoice?.(slotVoiceChannel(ev.slot), sf.fighterId, 'sparking_mode');
              audio.playVoice?.('announcer', 'announcer', 'sparking_mode');
              hud.inputStore.triggerRumble(0.92, 0.68, 220);
            } else if (ev.type === 'transform_tier_up') {
              const tf = sim.fighters[ev.slot];
              const toTier = Number(ev.toTier ?? ev.tier ?? tf?.transformTier ?? 1);
              hud.showCallout(ev.tierName || ev.awakenedName || 'ASCENSION!', { dramatic: toTier >= 2, durationMs: 1600 });
              audio.director?.triggerSidechainDuck?.({ duckDb: -4.5, durationMs: 350, preDropMs: 50 });
              hud.inputStore.triggerRumble(0.88, 0.62, 200);
            } else if (ev.type === 'revenge_counter') {
              hud.showCallout('REVENGE COUNTER!');
              audio.director?.triggerSidechainDuck?.({ duckDb: -4.5, durationMs: 280, preDropMs: 40 });
              hud.inputStore.triggerRumble(0.82, 0.56, 160);
            } else if (ev.type === 'dragon_homing_chase') {
              if (ev.slot === localSlot) {
                const chain = ev.chaseChainCount || 1;
                hud.showContextPrompt(chain > 1 ? `DRAGON HOMING x${chain}` : 'DRAGON HOMING', 950);
                cameraRig.triggerPursuitWhip?.(chain % 2 === 0 ? -1 : 1);
              }
            } else if (ev.type === 'dramatic_finish_start') {
              const wSlot = ev.winnerSlot ?? 0;
              const lSlot = ev.victimSlot ?? ev.loserSlot ?? (sim.fighters.length >= 3 ? 2 : 1 - wSlot);
              const wF = sim.fighters[wSlot];
              hud.showDramaticBanner(ev.title || 'DRAMATIC FINISH!', 3200);
              cameraRig.startDramaticFinishCam?.({
                winnerSlot: wSlot,
                loserSlot: lSlot,
                durationSec: 5.0,
                pos: ev.pos,
                finishId: ev.finishId,
              });
              pipe.triggerDramaticImpactCut?.(120);
              audio.director?.setCombatIntensityTier?.(3, { beatSync: false, holdSec: 5.0 });
              audio.director?.triggerSidechainDuck?.({ duckDb: -4.5, durationMs: 450, preDropMs: 50 });
              if (wF) audio.playVoice?.(slotVoiceChannel(wSlot), wF.fighterId, 'dramatic_finish');
              audio.playVoice?.('announcer', 'announcer', 'dramatic_finish');
              hud.inputStore.triggerRumble(1.0, 0.85, 340);
            } else if (ev.type === 'cell_jr_swarm') {
              hud.showCallout('CELL JR. SWARM!', { dramatic: true, durationMs: 1600 });
              hud.inputStore.triggerRumble(0.85, 0.60, 200);
            } else if (ev.type === 'solar_kamehameha_clash') {
              hud.showDramaticBanner('SOLAR KAMEHAMEHA — CLASH READY!', 2000);
              audio.director?.triggerSidechainDuck?.({ duckDb: -4.5, durationMs: 380, preDropMs: 50 });
              hud.inputStore.triggerRumble(0.95, 0.72, 250);
            } else if (ev.type === 'tile_shatter') {
              if (ev.slot === localSlot) hud.showContextPrompt('RING TILE SHATTERED', 950);
            } else if (ev.type === 'building_collapse') {
              hud.showCallout('BUILDING COLLAPSE!', { durationMs: 1200 });
              hud.inputStore.triggerRumble(0.75, 0.55, 180);
            } else if (ev.type === 'super_perception_parry') {
              hud.showCallout('SUPER PERCEPTION!');
              hud.inputStore.triggerRumble(0.75, 0.5, 140);
            } else if (ev.type === 'z_burst_flank') {
              if (ev.slot === localSlot) hud.showContextPrompt('Z-BURST FLANK', 900);
            } else if (ev.type === 'directional_finisher') {
              if (ev.slot === localSlot && ev.finisherName) hud.showContextPrompt(ev.finisherName, 1000);
            } else if (ev.type === 'stage_scorched_crater') {
              hud.showCallout('SCORCHED CRATER!');
            } else if (ev.type === 'hazard_gravity_pulse' && ev.phase !== 'ended') {
              hud.showContextPrompt('GRAVITY SURGE', 1400);
            } else if (ev.type === 'dragon_ball_pickup') {
              if (ev.slot === localSlot) hud.showContextPrompt(`DRAGON BALL ${ev.count || 1}/3`, 1200);
            } else if (ev.type === 'shenron_surge') {
              hud.showCallout('SHENRON SURGE!');
              hud.inputStore.triggerRumble(0.95, 0.7, 240);
            } else if (ev.type === 'boss_phase_shift') {
              hud.showCallout(`BOSS PHASE ${ev.phase || 2}!`);
              hud.inputStore.triggerRumble(0.9, 0.65, 220);
            } else if (ev.type === 'boss_stagger_break') {
              hud.showCallout('STAGGER BREAK!');
              hud.inputStore.triggerRumble(0.95, 0.75, 240);
            } else if (ev.type === 'volcanic_namek_triggered') {
              worldZones.triggerVolcanicNamek();
              applyMood('volcanic_namek');
              hud.showCallout('PLANET NAMEK IS CRUMBLING!');
            } else if (ev.type === 'ring_out') {
              hud.showCallout('RING OUT!');
              hud.inputStore.triggerRumble(0.9, 0.6, 220);
            } else if (ev.type === 'z_vanish') {
              hud.showCallout('Z-VANISH COUNTER!');
            } else if (ev.type === 'melee_hit' && ev.guardCrush) {
              hud.showCallout('GUARD CRUSH!');
              hud.inputStore.triggerRumble(0.85, 0.5, 180);
            } else if (ev.type === 'melee_hit' && ev.isHeavy) {
              hud.inputStore.triggerRumble(0.55, 0.35, 110);
            } else if (ev.type === 'super_saiyan_transform') {
              if (!hasTierUpSlotInEvs.has(ev.slot)) {
                hud.showCallout(`${ev.awakenedName}!`);
              }
            } else if (ev.type === 'special_fired' && ev.slot === localSlot) {
              hud.showCallout(`${ev.specialName}!`);
            } else if (ev.type === 'beam_hit' && ev.guardPierced) {
              hud.showCallout('GUARD PIERCED!');
            } else if (ev.type === 'beam_clash_started') {
              hud.showCallout('MID-AIR BEAM CLASH!');
              hud.inputStore.triggerRumble(0.95, 0.7, 240);
            } else if (ev.type === 'beam_clash_resolved') {
              hud.showCallout(ev.winnerSlot === localSlot ? 'CLASH VICTORY!' : 'OVERWHELMED!');
            } else if (ev.type === 'melee_clash_started') {
              hud.showCallout('DRAGON RUSH CLASH!');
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
            } else if (ev.type === 'ukemi_recovery' && ev.slot === localSlot) {
              hud.showContextPrompt('SPACE TECH', 900);
            } else if (ev.type === 'formation_shattered') {
              hud.showCallout('ROCK FORMATION SHATTERED!');
            } else if (ev.type === 'match_over' && !isAttract && !matchOutcomeSaved) {
              matchOutcomeSaved = true;
              fixedEngine.hitStopRemaining = Math.min(fixedEngine.hitStopRemaining, 0.085);
              const isCoopMatch = sim.mode === 'coop_raid' || sim.fighters.length >= 3;
              const won = isCoopMatch
                ? (ev.winnerTeam === 0 || ev.winnerSlot === 0 || ev.winnerSlot === 1)
                : ev.winnerSlot === localSlot;
              const loserSlot = isCoopMatch ? (won ? 2 : localSlot) : (1 - ev.winnerSlot);
              const p0 = sim.fighters[localSlot] || sim.fighters[0];
              const p1 = isCoopMatch ? (sim.fighters[2] || sim.fighters[1]) : (sim.fighters[1 - localSlot] || sim.fighters[1]);
              const gradeData = sim.matchRules.computeBattleGrade(sim, localSlot);
              const ddaSummary = activeMode === 'vs' && cpuDifficulty === 'dynamic'
                ? dda.recordMatchResult({ won, playerHpPct: p0.hp / Math.max(1, p0.maxHp), cpuHpPct: p1.hp / Math.max(1, p1.maxHp) })
                : null;

              let zeniReward = won ? (isCoopMatch ? 1200 : 650) : 250;
              let bpReward = won ? (isCoopMatch ? 1600 : 900) : 250;
              let continueLabel = '';
              let extraNote = ev.reason === 'ring_out' ? 'RING OUT' : ev.reason === 'time_over' ? 'TIME OVER' : '';
              const extras = {};

              if (activeMode === 'campaign' && activeCampaignChapter) {
                const cRes = evaluateCampaignResult(activeCampaignChapter, gradeData, sim);
                zeniReward = cRes.zeniReward;
                bpReward = cRes.bpReward;
                extras.campaignResult = cRes;
                if (cRes.whatIfCleared) extraNote = 'WHAT-IF CLEARED!';
                const nextIdx = CAMPAIGN_CHAPTERS.findIndex((c) => c.id === activeCampaignChapter.id) + 1;
                if (won && CAMPAIGN_CHAPTERS[nextIdx]) continueLabel = `NEXT: CH.${CAMPAIGN_CHAPTERS[nextIdx].number}`;
              } else if (activeMode === 'tournament') {
                const tRes = tournamentMgr.recordPlayerMatchResult(won);
                if (tRes.wonTournament) {
                  zeniReward = tRes.zeniReward; bpReward = tRes.bpReward;
                  extras.wonTournament = true;
                  extraNote = 'WORLD CHAMPION!';
                } else if (!tRes.done) {
                  continueLabel = `NEXT: ${tournamentMgr.getCurrentRoundLabel()}`;
                } else {
                  zeniReward = tRes.zeniReward || 350; bpReward = tRes.bpReward || 500;
                }
              } else if (activeMode === 'survival') {
                const sRes = survivalMgr.recordWaveResult({ won, remainingHp: p0.hp, grade: gradeData.grade, score: gradeData.score });
                extras.survivalWavesCleared = sRes.wavesCleared;
                if (!sRes.ended) {
                  continueLabel = `WAVE ${sRes.nextWave.wave} (HP HEALED)`;
                  extraNote = `WAVE ${sRes.wavesCleared} CLEARED`;
                } else {
                  zeniReward = sRes.zeniReward; bpReward = sRes.bpReward;
                  extraNote = `CLEARED ${sRes.wavesCleared} WAVES`;
                }
              }

              // Award Persistent 7-Dragon-Ball Shenron Orbs on milestones!
              if (won) {
                if (isCoopMatch) awardDragonBall(hud.progression, 'coop_raid_clear');
                else if (sim.dramaticFinish) awardDragonBall(hud.progression, 'dramatic_finish');
                else if (sim.raidBoss?.active) awardDragonBall(hud.progression, 'raid_clear');
                else if (extras.wonTournament) awardDragonBall(hud.progression, 'tournament_win');
                else if (activeMode === 'online') awardDragonBall(hud.progression, 'online_match');
                else if (gradeData?.grade === 'S') awardDragonBall(hud.progression, 's_rank');
                const sh = ensureShenronState(hud.progression);
                hud.progression.dragonBalls = sh.collectedBalls.length;
              }

              extras.zeniReward = zeniReward;
              extras.bpReward = bpReward;
              extras.fighterId = p0?.fighterId || 'goku';
              extras.raidBossId = sim.raidBoss?.active ? sim.raidBoss.bossId : null;
              extras.bountyMultiplier = sim.dragonBalls?.getBountyMultiplier?.(localSlot) || 1.0;
              exitFreeFlyPointerLock();
              audio.triggerMatchOver({ winnerSlot: ev.winnerSlot, loserSlot, loserFighterId: sim.fighters[loserSlot]?.fighterId || 'vegeta', localWon: won });
              hud.recordMatchOutcome(won, sim.telemetry.rocksShattered, sim.telemetry.beamClashCount, ddaSummary, gradeData, extras);
              const isDramatic = Boolean(sim.dramaticFinish);
              if (!isDramatic) {
                hud.showCallout(ev.reason === 'ring_out' ? 'RING OUT!' : ev.reason === 'time_over' ? 'TIME OVER!' : won ? 'K.O. — VICTORY!' : 'K.O.!');
              }

              const winnerFighter = sim.fighters[ev.winnerSlot] || p0;
              const winnerDef = FIGHTERS_DATA[winnerFighter?.fighterId] || FIGHTERS_DATA.goku;
              clearTimers();
              koOverlayTimer = setTimeout(() => {
                if (!isAttract && sim.matchOver) {
                  audio.triggerMatchResultFanfare({ winnerSlot: ev.winnerSlot, winnerFighterId: winnerFighter?.fighterId || 'goku', localWon: won });
                  hud.showMatchResult({
                    won,
                    winnerName: winnerFighter?.isAwakened ? winnerDef.awakenedName : winnerDef.name,
                    zeniReward,
                    bpReward,
                    grade: gradeData.grade,
                    maxCombo: gradeData.maxCombo,
                    hitsLanded: gradeData.hitsLanded,
                    vanishesLanded: gradeData.vanishesLanded,
                    ddaSummary,
                    extraNote,
                    continueLabel,
                    modeLabel: isCoopMatch
                      ? 'CO-OP RAID'
                      : activeMode === 'campaign'
                        ? 'SAGA'
                        : activeMode === 'vs'
                          ? ((sim.teamBattle?.teams?.[0]?.length || 1) >= 3 ? '3V3 VS' : (sim.teamBattle?.teams?.[0]?.length || 1) === 2 ? '2V2 VS' : '1V1 VS')
                          : activeMode.toUpperCase(),
                    dramaticFinish: isDramatic,
                  });
                }
              }, isDramatic ? 2200 : 1050);
            }
          }
          vfx.handleSimEvents(evs, sim.fighters, fighterViews, audio, cameraRig, worldZones, camera, pipe);
        });

    // Interpolated 3-Slot Fighter Views, Camera, World Zones, Stabilized Shadows & VFX
    const focusPos = sim.fighters[localSlot]?.pos || sim.fighters[0].pos;
    const activeCount = sim.fighters.length;
    for (let i = 0; i < fighterViews.length; i++) {
      const fv = fighterViews[i];
      if (!fv) continue;
      if (i < activeCount && sim.fighters[i]) {
        if (!cameraRig.lookDevPreset) fv.setVisible(true);
        const rivalPos = activeCount >= 3
          ? (i === 2 ? sim.fighters[0].pos : sim.fighters[2].pos)
          : (sim.fighters[1 - i]?.pos || null);
        fv.syncFromSim(sim.fighters[i], alpha, rawDt, sim.zoneId, rivalPos, sim.raidBoss);
      } else {
        fv.setVisible(false);
      }
    }

    cameraRig.update(rawDt, {
      sim,
      localSlot,
      targetSlot: coopTargetSlot,
      lockOn,
      fighterRoots: fighterViews,
      zoneId: sim.zoneId,
      isAttract,
      menuStage,
    });

    // Staged 3-Cut Anime Pre-Match Cinema beats (Beat 0 P1 flare -> Beat 1 Rival flare + single intro line -> FIGHT! slam)
    if (introCinemaActive && !isAttract) {
      const beat = cameraRig.getIntroBeat?.();
      if (beat?.active) {
        if (beat.justCut || introCinemaMeta.lastBeatIndex !== beat.beatIndex) {
          introCinemaMeta.lastBeatIndex = beat.beatIndex;
          hud.setIntroCinemaOverlay({
            active: true,
            p1Name: introCinemaMeta.p1Name,
            p2Name: introCinemaMeta.p2Name,
            zoneName: introCinemaMeta.zoneName,
            beatIndex: beat.beatIndex,
          });
          if (beat.beatIndex === 0) {
            const p1F = sim.fighters[localSlot] || sim.fighters[0];
            const p1Def = FIGHTERS_DATA[p1F?.fighterId] || FIGHTERS_DATA.goku;
            if (p1F) {
              vfx.pool.spawnShockwaveRing(p1F.pos, { hex: p1Def.auraHex || '#38bdf8', maxRadius: 6.2, durationSec: 0.42 });
              vfx.velocitySparks.spawn(p1F.pos, { hex: '#fde047', count: 24, speed: 18, lifeSec: 0.34 });
              audio.playDBZEvent('dragon_dash_start', p1F.pos, { intensity: 0.72 });
            }
          } else if (beat.beatIndex === 1) {
            const rivalSlot = sim.fighters.length >= 3 ? (sim.raidBoss?.slot ?? 2) : (1 - localSlot);
            const rivalF = sim.fighters[rivalSlot] || sim.fighters[1];
            const rDef = FIGHTERS_DATA[rivalF?.fighterId] || FIGHTERS_DATA.cell;
            if (rivalF) {
              vfx.pool.spawnShockwaveRing(rivalF.pos, { hex: rDef.auraHex || '#f97316', maxRadius: 6.8, durationSec: 0.44 });
              vfx.velocitySparks.spawn(rivalF.pos, { hex: rDef.auraHex || '#fde047', count: 26, speed: 20, lifeSec: 0.36 });
              audio.playDBZEvent('dragon_dash_start', rivalF.pos, { intensity: 0.78 });
            }
            if (!introCinemaBanterPlayed) {
              introCinemaBanterPlayed = true;
              const b = pendingIntroBanter;
              if (b) {
                hud.showBanter?.(b.speakerId, b.line, b.durationMs || 2800);
                if (b.voiceCue) {
                  audio.playVoice?.(slotVoiceChannel(b.speakerSlot ?? rivalSlot), b.speakerId, b.voiceCue, { caption: b.line });
                }
              } else if (rivalF) {
                audio.playVoice?.(slotVoiceChannel(rivalSlot), rivalF.fighterId, 'intro_rival');
              }
            }
          }
        }
      } else {
        finishOrSkipIntroCinema(false);
      }
    }
    pipe.updateStabilizedSunShadow(focusPos);
    worldZones.update(rawDt, camera, sim.destruction, focusPos, (cameraRig.lookDevPreset || isAttract) ? null : sim);
    // Preserve calibrated LookDev VFX states (e.g., ZERO aura/lightning on Plate 04 `character_hero` & crisp Plate 05/06 fighters!)
    if (!cameraRig.lookDevPreset) {
      vfx.update(rawDt, sim, camera, fighterViews);
    } else if (cameraRig.lookDevPreset === 'character_hero') {
      vfx.fighterFx[0].animeAura.setActive(false);
      vfx.fighterFx[0].lightning.group.visible = false;
      vfx.fighterFx[0].auraLight.intensity = 0;
    }

    // 4-Tier Adaptive Cinema Battle Music Mapping (0 Neutral -> 1 Exchange -> 2 Sparking/Tier2 -> 3 Clash/Dramatic/<25% HP Climax)
    let combatTier = 0;
    if (!isAttract && !freeRoam) {
      let anyLowHp = false;
      let anySparkOrT2 = false;
      let anyExchange = false;
      for (let i = 0; i < activeCount; i++) {
        const f = sim.fighters[i];
        if (!f) continue;
        if (f.hp > 0 && f.hp / Math.max(1, f.maxHp) <= 0.25) anyLowHp = true;
        if (f.sparkingActive || f.sparkingMode || (f.transformTier || 0) >= 2) anySparkOrT2 = true;
        if ((f.comboStep || 0) >= 1 || f.state === 'attack_rush' || f.state === 'dragon_dash' || f.state === 'dragon_pursuit' || f.isAwakened) {
          anyExchange = true;
        }
      }
      if (
        sim.beamClash.clash.active ||
        sim.meleeClash?.clash?.active ||
        Boolean(sim.dramaticFinish) ||
        anyLowHp ||
        (sim.raidBoss?.active && (sim.raidBoss.phase || 1) >= 3)
      ) {
        combatTier = 3;
      } else if (anySparkOrT2) {
        combatTier = 2;
      } else if (anyExchange || (sim.matchRules?.metrics?.comboHits?.[localSlot] || 0) >= 2) {
        combatTier = 1;
      }
    }
    if (combatTier !== lastMusicTier && audio.unlocked) {
      lastMusicTier = combatTier;
      audio.director?.setCombatIntensityTier?.(combatTier, { beatSync: true });
    }
    audio.updateContinuousCombatLoops(sim, rawDt, { isAttract, localSlot, freeRoam });
    camera.getWorldDirection(_listenerFwd);
    _listenerUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    audio.updateListener(camera.position, _listenerFwd, _listenerUp);

    hud.updateFromSim(sim, {
      fps: currentFps,
      localSlot,
      netTelemetry: activeMode === 'online' ? getUnifiedNetTelemetry() : null,
    });

    // Shape-Coded Scouter Reticle (Gold Diamond / Red Triangle / Cyan Hexagon for Solar Kamehameha Clash!)
    if (!isAttract && !sim.matchOver && lockOn && !cameraRig.lookDevPreset) {
      const { player: meF, target: rv } = cameraRig.resolveTargetActor(sim, localSlot, coopTargetSlot);
      if (meF && rv) {
        _reticleProj.set(rv.pos.x, rv.pos.y + 1.15, rv.pos.z).project(camera);
        const inView = _reticleProj.z < 1.0 && Math.abs(_reticleProj.x) < 0.96 && Math.abs(_reticleProj.y) < 0.92;
        const distM = Math.hypot(rv.pos.x - meF.pos.x, rv.pos.y - meF.pos.y, rv.pos.z - meF.pos.z);
        let telegraphKind = null;
        let telegraphProgress = 0;
        if (sim.raidBoss?.active && sim.raidBoss.slot === rv.slot && sim.raidBoss.telegraphKind && sim.raidBoss.telegraphKind !== 'none') {
          telegraphKind = sim.raidBoss.telegraphKind;
          telegraphProgress = sim.raidBoss.telegraphProgress || 0;
        } else if (rv.state === 'beam_charge' || rv.state === 'heavy_charge') {
          telegraphKind = rv.state === 'beam_charge' ? 'red' : 'gold';
          telegraphProgress = 0.7;
        }
        hud.updateReticle(
          (_reticleProj.x * 0.5 + 0.5) * window.innerWidth,
          (-_reticleProj.y * 0.5 + 0.5) * window.innerHeight,
          inView,
          { distanceM: distM, telegraphKind, telegraphProgress }
        );
      } else {
        hud.updateReticle(0, 0, false);
      }
    } else {
      hud.updateReticle(0, 0, false);
    }

    renderFrame(now * 0.001, rawDt);
    if (!bootLoaderHidden) {
      bootLoaderHidden = true;
      bootLoader.setProgress(100, 'ARENA READY');
      bootLoader.hideWithWipe({ immediate: isAgentMode });
    }
  }

  requestAnimationFrame(frame);
}

boot();
