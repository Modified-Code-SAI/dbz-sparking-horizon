/**
 * DRAGON BALL Z: SPARKING HORIZON (v16.0 Evolution) — Main Three.js Client Entry Point.
 * Integrates:
 *  - 6 Playable Sculpted Rigged Draco GLB Warriors (lazy-loaded + cached) + 2 Costumes each
 *  - 4 Living 3D Arenas (lazy-streamed per zone) with Interactive Stage Hazards, Scorched Crater & Dragon Ball Stakes
 *  - 3-Phase Raid Bosses, Kinetic Rival Banter, Optional 45s First-Run Onboarding Ribbon, Skippable 4s Face-Off
 *  - Full Comfort & Accessibility Suite (Base FOV 54-82°, Flash/Motion Relief, Fog Relief, Protan/Deuteran/Tritan, Opt-In Pointer Lock)
 *  - Resilient 2P Online PvP (1v1 & 3v3 Squads) with 6-Frame Rollback, WebRTC DataChannel + Configurable WS Relay + DDA AI Takeover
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
import { FIGHTERS_DATA, ZONES_DATA } from './sim/fightersData.mjs';
import { createSeededRng } from './sim/prng.mjs';
import { DBZWorldZones } from './rendering/worldZones.mjs';
import { FighterView } from './rendering/fighterView.mjs';
import { DBZCombatVFX } from './vfx/dbzCombatVfx.mjs';
import { DBZBattleCameraRig } from './camera/dbzCameraRig.mjs';
import { DBZBattleHud } from './ui/dbzHud.mjs';
import { isAgentCaptureMode } from './ui/onboardingRibbon.mjs';
import { NetClient } from './net/NetClient.mjs';
import { CAMPAIGN_CHAPTERS, evaluateCampaignResult } from './modes/campaignData.mjs';
import { TournamentManager } from './modes/tournamentManager.mjs';
import { SurvivalManager } from './modes/survivalManager.mjs';
import { TrainingDirector } from './modes/trainingDirector.mjs';
import { installDebugAndLookDevBridge } from './core/debugAndLookDev.mjs';

const MOOD_ORDER = [
  'photoreal_daylight',
  'high_fantasy_day',
  'tournament_noon',
  'time_chamber_white',
  'volcanic_namek',
  'golden_hour',
  'storm_noir',
];

function moodForZone(zoneId, volcanic = false) {
  if (zoneId === 'namek') return volcanic ? 'volcanic_namek' : 'high_fantasy_day';
  if (zoneId === 'tournament') return 'tournament_noon';
  if (zoneId === 'time_chamber') return 'time_chamber_white';
  return 'photoreal_daylight';
}

async function boot() {
  const isAgentMode = isAgentCaptureMode();

  // 1. AAA v16.0 Render Pipeline + Non-Blocking WebGPU Detection
  const pipe = createAAARenderPipeline({
    container: document.body,
    mood: 'photoreal_daylight',
    shadowAreaRadius: 125,
    enableSAO: false,
  });
  detectGraphicsBackend().catch(() => {});
  const { renderer, scene, camera, bloomPass, finishPass, applyMood, setQualityTier, renderFrame } = pipe;
  camera.far = 900;
  camera.updateProjectionMatrix();
  if (finishPass?.uniforms?.uSharpness) finishPass.uniforms.uSharpness.value = 0.48;

  scene.traverse((obj) => {
    if (obj.isMesh && obj.material?.isShaderMaterial) obj.userData.isVistaLayer = true;
  });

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

  // 3. Deterministic Simulation, Modes & Spatial Audio Studio
  const sim = new DBZBattleSimulation({ zoneId: 'wasteland', fighter0: 'goku', fighter1: 'vegeta', seed: 4201 });
  const fixedEngine = new FixedTimestepEngine({ fixedHz: 60, maxFrameDelta: 0.05 });
  const audio = new AAAProceduralAudioStudio();
  const tournamentMgr = new TournamentManager();
  const survivalMgr = new SurvivalManager();
  const trainingDir = new TrainingDirector();
  const aiRng = createSeededRng(7331);
  const _listenerFwd = new THREE.Vector3(0, 0, -1);
  const _listenerUp = new THREE.Vector3(0, 1, 0);
  const _reticleProj = new THREE.Vector3();

  // 4. Desktop-First Lazy World Zones, Cached Rigged Fighters, DBZ VFX & Camera Rig
  const worldZones = new DBZWorldZones(scene, renderer, gltfLoader);
  await worldZones.preloadZoneProps('wasteland');
  worldZones.buildZone('wasteland', sim.destruction);

  const fighterViews = [new FighterView(scene, gltfLoader), new FighterView(scene, gltfLoader)];
  await Promise.all([fighterViews[0].setFighter('goku'), fighterViews[1].setFighter('vegeta')]);

  // Lazy-stream extra roster views in background idle (await immediately only in ?agent=1 LookDev mode)
  const extraRosterViews = [new FighterView(scene, gltfLoader), new FighterView(scene, gltfLoader)];
  const loadExtraRoster = async () => {
    await Promise.all([extraRosterViews[0].setFighter('piccolo'), extraRosterViews[1].setFighter('frieza')]);
    extraRosterViews.forEach((fv) => { fv.root.visible = false; fv.contactShadow.mesh.visible = false; });
  };
  if (isAgentMode) {
    await loadExtraRoster();
  } else {
    setTimeout(() => { loadExtraRoster().catch(() => {}); }, 600);
  }

  const lookDevKeyLight = new THREE.PointLight(0xffe4b5, 0, 18);
  scene.add(lookDevKeyLight);

  const vfx = new DBZCombatVFX(scene);
  vfx.setRenderPipeline?.(pipe);
  const cameraRig = new DBZBattleCameraRig(camera, { cyclorama });
  try { renderer.compile(scene, camera); } catch (_) {}

  // 5. Game State & Controllers
  let isAttract = true;
  let activeMode = 'vs'; // 'vs' | 'campaign' | 'tournament' | 'training' | 'survival' | 'online'
  let localSlot = 0;
  let cpuDifficulty = 'dynamic';
  let moodIdx = 0;
  let lockOn = true;
  let freeRoam = false;
  let altCostumes = [0, 0];
  let activeCampaignChapter = null;
  let trainingConfig = { dummyBehavior: 'stand', infiniteKi: true, autoRegenHp: true };
  let matchOutcomeSaved = false;
  let koOverlayTimer = null;
  let introRivalTimer = null;
  let lowHpSpoken = [false, false];
  let dda = null;
  let rollback = new RollbackController({ maxRollbackFrames: 6, localSlot: 0, initialDelayFrames: 2 });
  let peerDisconnectedTakeover = false;
  let remoteTakeoverSlot = 1;
  let remoteLatestInput = createEmptyInput();
  let currentFps = 60;
  let lastDashTapAtMs = 0;

  const keys = new Set();
  const touchState = {};
  const touchAnalog = { x: 0, z: 0 };
  const edgePress = {
    attack: false, heavyRelease: false, kiTap: false, special: false,
    vanish: false, grab: false, dashTap: false, zBurst: false, ascendPressed: false,
    transform: false, beam: false, clashMash: false, clashSurge: false,
    touchCharge: false, tagSwitchSlot: -1,
  };
  let pointerDrag = false, lmbDown = false, lmbDownAtMs = 0, lmbHeavyTriggered = false;
  let rmbShootHold = false, mmbDown = false, mmbDragged = false, mmbStartX = 0, mmbStartY = 0;
  let lastMouseX = 0, lastMouseY = 0;

  function exitFreeFlyPointerLock() {
    if (typeof document !== 'undefined' && document.pointerLockElement === renderer.domElement) {
      try { document.exitPointerLock?.(); } catch (_) {}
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
    if (!a11y.pointerLockFreeFly) exitFreeFlyPointerLock();
  }

  function ensureAudioUnlocked() {
    if (!audio.unlocked) {
      audio.unlock();
      if (hud?.audioSettings) audio.setVolumes(hud.audioSettings);
      audio.director?.setZoneAmbience?.(sim.zoneId);
      audio.setMusicState(isAttract ? 'lobby' : 'battle', { zoneId: sim.zoneId, freeRoam });
    }
  }
  window.addEventListener('pointerdown', () => ensureAudioUnlocked(), { passive: true, capture: true });
  window.addEventListener('keydown', () => ensureAudioUnlocked(), { passive: true, capture: true });

  function clearTimers() {
    if (koOverlayTimer) { clearTimeout(koOverlayTimer); koOverlayTimer = null; }
    if (introRivalTimer) { clearTimeout(introRivalTimer); introRivalTimer = null; }
  }

  function scheduleIntroRivalVoice() {
    if (introRivalTimer) clearTimeout(introRivalTimer);
    if (freeRoam || activeMode === 'training') return;
    introRivalTimer = setTimeout(() => {
      introRivalTimer = null;
      if (isAttract || sim.matchOver || freeRoam) return;
      const rivalSlot = 1 - localSlot;
      const rival = sim.fighters[rivalSlot];
      if (rival) audio.playVoice?.(rivalSlot === 0 ? 'slot0' : 'slot1', rival.fighterId, 'intro_rival');
    }, 550);
  }

  function resetCombatRuntime({ zoneId, fighter0, fighter1, team0 = null, team1 = null, alt0 = 0, alt1 = 0, seed, perks0, rules = {} }) {
    clearTimers();
    exitFreeFlyPointerLock();
    hud.hideMatchResult();
    hud.clearSubtitle?.();
    hud.clearBanter?.();
    hud.showNetBanner?.('');
    matchOutcomeSaved = false;
    lowHpSpoken[0] = false;
    lowHpSpoken[1] = false;
    fixedEngine.hitStopRemaining = 0;
    cameraRig.trauma = 0;
    vfx.clearTransientVfx();
    worldZones.clearDebris();
    fighterViews[0].clearHitFlash?.();
    fighterViews[1].clearHitFlash?.();
    if (dda) dda.resetMatch();
    sim.reset({ zoneId, fighter0, fighter1, team0, team1, alt0, alt1, seed, perks0, rules });
    worldZones.buildZone(zoneId, sim.destruction);
    if (rules.volcanicNamekForced && zoneId === 'namek') {
      worldZones.triggerVolcanicNamek();
      applyMood('volcanic_namek');
    } else {
      applyMood(moodForZone(zoneId, false));
    }
    audio.director?.setZoneAmbience?.(zoneId);
  }

  async function launchBattleSession({
    modeName = 'vs',
    zoneId = 'wasteland',
    fighter0 = 'goku',
    fighter1 = 'vegeta',
    team0 = null,
    team1 = null,
    alt0 = 0,
    alt1 = 0,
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
    altCostumes = [alt0 ? 1 : 0, alt1 ? 1 : 0];
    isAttract = false;
    ensureAudioUnlocked();

    const effectiveRules = {
      ...rules,
      timeLimitSec: freeRoam || modeName === 'training' ? 0 : (rules.timeLimitSec ?? 180),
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
    const allMatchFighters = [
      f0Id,
      f1Id,
      ...(Array.isArray(team0) ? team0.map((x) => (typeof x === 'string' ? x : x?.fighterId)).filter(Boolean) : []),
      ...(Array.isArray(team1) ? team1.map((x) => (typeof x === 'string' ? x : x?.fighterId)).filter(Boolean) : []),
    ];

    // Lazy-stream target arena GLBs & match voice banks before starting
    await worldZones.preloadZoneProps(zoneId);
    audio.director?.preloadMatchContext?.({ zoneId, fighters: allMatchFighters });

    resetCombatRuntime({
      zoneId,
      fighter0: f0Id,
      fighter1: f1Id,
      team0,
      team1,
      alt0: altCostumes[0],
      alt1: altCostumes[1],
      seed: Date.now() & 0xffff,
      perks0: perks0 || hud.getActivePerks(),
      rules: effectiveRules,
    });
    if (startHp0 !== null && Number.isFinite(startHp0)) {
      sim.fighters[0].hp = Math.min(sim.fighters[0].maxHp, Math.max(120, startHp0));
    }
    await Promise.all([
      fighterViews[0].setFighter(sim.fighters[0].fighterId, { altCostume: altCostumes[0] }),
      fighterViews[1].setFighter(sim.fighters[1].fighterId, { altCostume: altCostumes[1] }),
    ]);

    lockOn = !freeRoam;
    if (freeRoam) {
      cameraRig.snapToPlayer(sim, localSlot);
      cameraRig.syncFreeAnglesFromCamera();
      cameraRig.introTimerSec = 0;
    } else if (!skipIntro && modeName !== 'training' && !isAgentMode) {
      if (typeof cameraRig.startIntroFaceOff === 'function') cameraRig.startIntroFaceOff(4.0);
      else cameraRig.introTimerSec = 4.0;
    } else {
      cameraRig.introTimerSec = 0;
      cameraRig.snapToPlayer(sim, localSlot);
    }

    audio.setMusicState('battle', { zoneId, freeRoam });
    if (modeName !== 'training') audio.playMusicStinger('stinger_fight');
    if (!freeRoam && modeName !== 'training') {
      audio.playVoice('announcer', 'announcer', 'fight');
      scheduleIntroRivalVoice();
    }
    hud.setFlightMode(lockOn, freeRoam);
    hud.setTrainingOverlay({ active: false });
    hud.onboardingRibbon?.startIfEligible(modeName);
    hud.showCallout(calloutText);
  }

  async function applyZoneSwitch(zoneId, { volcanic = false } = {}) {
    await worldZones.preloadZoneProps(zoneId);
    audio.director?.ensureZoneLoaded?.(zoneId);
    const prev0 = sim.fighters[0].fighterId;
    const prev1 = sim.fighters[1].fighterId;
    resetCombatRuntime({
      zoneId,
      fighter0: prev0,
      fighter1: prev1,
      alt0: altCostumes[0],
      alt1: altCostumes[1],
      seed: Date.now() & 0xffff,
      perks0: hud.getActivePerks(),
      rules: {
        ringOutEnabled: zoneId === 'tournament',
        gravityMult: zoneId === 'time_chamber' ? 1.85 : 1.0,
        volcanicNamekForced: volcanic && zoneId === 'namek',
      },
    });
    const zName = ZONES_DATA[zoneId]?.name || zoneId;
    if (audio.unlocked) audio.setMusicState(isAttract ? 'lobby' : 'battle', { zoneId, freeRoam });
    hud.showCallout(volcanic && zoneId === 'namek' ? 'CRUMBLING PLANET NAMEK' : zName.toUpperCase());
  }

  // Online NetClient (WebRTC DataChannel + Configurable External WS Relay + BroadcastChannel P2P)
  const net = new NetClient({
    onStatus: (st) => {
      hud.setOnlineStatus(st);
      if (st?.rttMs > 0) rollback.updateRtt(st.rttMs);
    },
    onMatchReady: async (msg) => {
      activeMode = 'online';
      localSlot = msg.yourSlot ?? 0;
      peerDisconnectedTakeover = false;
      remoteTakeoverSlot = 1 - localSlot;
      rollback = new RollbackController({ maxRollbackFrames: 6, localSlot, initialDelayFrames: 2 });
      rollback.updateRtt(net.rttMs || 25);
      remoteLatestInput = createEmptyInput();
      isAttract = false;
      freeRoam = false;
      hud.hideLobby();
      ensureAudioUnlocked();
      const zId = msg.zoneId || 'wasteland';
      const team0 = Array.isArray(msg.teams?.[0]) && msg.teams[0].length > 1 ? msg.teams[0] : null;
      const team1 = Array.isArray(msg.teams?.[1]) && msg.teams[1].length > 1 ? msg.teams[1] : null;
      const f0 = msg.fighters?.[0] || team0?.[0] || 'goku';
      const f1 = msg.fighters?.[1] || team1?.[0] || 'vegeta';
      await worldZones.preloadZoneProps(zId);
      audio.director?.preloadMatchContext?.({ zoneId: zId, fighters: [...(team0 || [f0]), ...(team1 || [f1])] });
      resetCombatRuntime({
        zoneId: zId,
        fighter0: f0,
        fighter1: f1,
        team0,
        team1,
        seed: msg.seed || 4201,
        perks0: hud.getActivePerks(),
        rules: { ringOutEnabled: zId === 'tournament', gravityMult: zId === 'time_chamber' ? 1.85 : 1.0 },
      });
      await Promise.all([
        fighterViews[0].setFighter(sim.fighters[0].fighterId),
        fighterViews[1].setFighter(sim.fighters[1].fighterId),
      ]);
      lockOn = true;
      hud.setFlightMode(lockOn, false);
      cameraRig.snapToPlayer(sim, localSlot);
      audio.setMusicState('battle', { zoneId: sim.zoneId, freeRoam: false });
      audio.playMusicStinger('stinger_fight');
      audio.playVoice('announcer', 'announcer', 'fight');
      scheduleIntroRivalVoice();
      const fmt = (team0?.length || 1) >= 3 ? '3V3 ' : '';
      hud.showCallout(`ONLINE ${fmt}· ROOM ${msg.roomCode}`);
    },
    onRematchRequested: () => hud.showCallout('RIVAL WANTS REMATCH — PRESS REMATCH!'),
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
      if (activeMode === 'online' && !peerDisconnectedTakeover && localSlot === 1 && snap) {
        if (Math.abs((snap.tick ?? sim.tick) - sim.tick) > 6 || sim.tick % 45 === 0) {
          sim.applyAuthoritativeSnapshot(snap, 0.40);
        }
      }
    },
    onPeerLeft: (info) => {
      if (activeMode !== 'online' || isAttract) return;
      peerDisconnectedTakeover = true;
      remoteTakeoverSlot = Number.isInteger(info?.departedSlot) ? info.departedSlot : (1 - localSlot);
      hud.showNetBanner('RIVAL DISCONNECTED — AI TAKEOVER', 6000);
      hud.showCallout('AI TAKEOVER');
    },
    onError: (err) => hud.setOnlineStatus({ error: err }),
  });

  // 6. Full-Game HUD & Menu Wiring
  const hud = new DBZBattleHud({
    onPreviewFighter: async (fighterId, altIdx = 0) => {
      altCostumes[0] = altIdx ? 1 : 0;
      sim.fighters[0].fighterId = fighterId;
      audio.director?.ensureSpeakerLoaded?.(fighterId);
      await fighterViews[0].setFighter(fighterId, { altCostume: altCostumes[0] });
    },
    onStartSolo: async ({ fighter0, fighter1, team0, team1, alt0, zoneId, difficulty, ringOutEnabled, perks }) => {
      trainingDir.active = false;
      activeCampaignChapter = null;
      await launchBattleSession({
        modeName: 'vs',
        zoneId,
        fighter0,
        fighter1,
        team0,
        team1,
        alt0,
        difficulty: difficulty || 'dynamic',
        rules: { ringOutEnabled: Boolean(ringOutEnabled) },
        perks0: perks,
        calloutText: difficulty === 'free_roam' ? 'FREE ROAM — BLAST ANYTHING!' : team0?.length > 1 ? `${team0.length}V${team1.length} TEAM BATTLE!` : 'FIGHT!',
      });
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
    onStartTraining: async ({ trialIdx, fighter0, fighter1, zoneId, alt0 }, perks) => {
      activeCampaignChapter = null;
      if (trialIdx >= 0) {
        const trial = trainingDir.startTrial(trialIdx);
        trainingConfig.dummyBehavior = trial.dummyBehavior;
      } else {
        trainingDir.startFreeDojo();
      }
      await launchBattleSession({
        modeName: 'training',
        zoneId,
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
            difficulty: nextWave.difficulty,
            rules: { ...(nextWave.rules || {}), raidBossId: nextWave.raidBossId || nextWave.rules?.raidBossId || null },
            startHp0: nextWave.playerStartHp,
            calloutText: nextWave.isBossWave ? `RAID BOSS · WAVE ${nextWave.wave}` : `ZENKAI SURVIVAL · WAVE ${nextWave.wave}`,
          });
          return;
        }
      }
      hud.showLobby();
      isAttract = true;
    },
    onQuickMatch: async ({ fighterId, zoneId, team, teamSize, relayUrl }) => {
      await net.connect({ relayUrl });
      net.quickMatch(zoneId, fighterId, { team, teamSize });
    },
    onCreateRoom: async ({ fighterId, zoneId, team, teamSize, relayUrl }) => {
      await net.connect({ relayUrl });
      net.createRoom(zoneId, fighterId, { team, teamSize });
    },
    onJoinRoom: async ({ roomCode, fighterId, team, teamSize, relayUrl }) => {
      await net.connect({ relayUrl });
      net.joinRoom(roomCode, fighterId, { team, teamSize });
    },
    onRelayUrlChange: (url) => { net.setRelayUrl(url); },
    onRefreshRooms: () => net.fetchOpenRooms(),
    onSwitchZone: (z) => applyZoneSwitch(z),
    onCycleMood: () => { moodIdx = (moodIdx + 1) % MOOD_ORDER.length; applyMood(MOOD_ORDER[moodIdx]); },
    onQualityChange: (q) => setQualityTier(q),
    onVolumeChange: (v) => audio.setVolumes({ master: v }),
    onAudioSettingsChange: (cfg) => audio.setVolumes(cfg),
    onUiSound: (kind, meta) => { ensureAudioUnlocked(); audio.playUiSound(kind, meta); },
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
        net.requestRematch();
        hud.showCallout('REMATCH REQUESTED...');
        return;
      }
      if (activeMode === 'online' && peerDisconnectedTakeover) {
        activeMode = 'vs';
        peerDisconnectedTakeover = false;
        localSlot = 0;
      }
      isAttract = false;
      ensureAudioUnlocked();
      resetCombatRuntime({
        zoneId: sim.zoneId,
        fighter0: sim.fighters[0].fighterId,
        fighter1: sim.fighters[1].fighterId,
        team0: sim.teamBattle.isTeamBattle() ? sim.teamBattle.teams[0].map((m) => m.fighterId) : null,
        team1: sim.teamBattle.isTeamBattle() ? sim.teamBattle.teams[1].map((m) => m.fighterId) : null,
        seed: Date.now() & 0xffff,
        perks0: hud.getActivePerks(),
        rules: sim.matchRules.rules,
      });
      audio.setMusicState('battle', { zoneId: sim.zoneId, freeRoam });
      audio.playMusicStinger('stinger_fight');
      if (!freeRoam && activeMode !== 'training') {
        audio.playVoice('announcer', 'announcer', 'fight');
        scheduleIntroRivalVoice();
      }
      hud.showCallout('REMATCH!');
    },
    onReturnToTitle: () => {
      clearTimers();
      exitFreeFlyPointerLock();
      hud.hideMatchResult();
      hud.setTrainingOverlay({ active: false });
      hud.onboardingRibbon?.hide();
      hud.clearBanter?.();
      hud.showNetBanner?.('');
      trainingDir.active = false;
      peerDisconnectedTakeover = false;
      isAttract = true;
      matchOutcomeSaved = false;
      resetCombatRuntime({
        zoneId: sim.zoneId,
        fighter0: sim.fighters[0].fighterId,
        fighter1: sim.fighters[1].fighterId,
        seed: 4201,
        perks0: hud.getActivePerks(),
      });
      audio.setMusicState('lobby', { zoneId: sim.zoneId });
      hud.showLobby();
    },
    onToggleLockOn: () => {
      if (isAttract) return;
      lockOn = !lockOn;
      if (lockOn) exitFreeFlyPointerLock();
      else cameraRig.syncFreeAnglesFromCamera();
      audio.playUiSound(lockOn ? 'scouter_lock' : 'free_fly');
      hud.setFlightMode(lockOn, freeRoam);
      hud.showCallout(lockOn ? 'Z-SEARCH LOCKED' : 'FREE 3D FLIGHT');
    },
    onTouchAnalog: (mx, mz) => { touchAnalog.x = mx; touchAnalog.z = mz; },
    onTouchInput: (key, pressed) => {
      touchState[key] = pressed;
      if (!pressed) return;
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
    },
    onUpgradePerk: (perks) => { sim.fighters[0].perks = perks; },
  });

  applyComfortSettings(hud.inputStore.a11y);
  audio.setVoiceCaptionHandler((speaker, text, durMs) => hud.showSubtitle(speaker, text, durMs));

  dda = new DynamicDifficultyDirector({
    baseSkill01: hud.progression.playerSkill01,
    winStreak: hud.progression.winStreak,
    lossStreak: hud.progression.lossStreak,
  });

  // 7. Remappable Keyboard, Mouse & Gamepad Input Handlers
  const actionMatches = (action, code) => hud.inputStore.binds[action] === code;
  const isActionHeld = (action) => keys.has(hud.inputStore.binds[action]);

  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
    const code = e.code;
    if (code === 'Escape') exitFreeFlyPointerLock();
    if (!isAttract && cameraRig.isIntroFaceOffActive?.() && (code === 'Space' || code === 'Enter' || code === 'KeyJ')) {
      cameraRig.skipIntroFaceOff?.(sim, localSlot);
    }
    if (hud.inputStore.activeDevice !== 'kbm') {
      hud.inputStore.setActiveDevice('kbm');
      hud.syncSkillGlyphs();
    }
    if (!keys.has(code)) {
      if (code === 'KeyJ' || actionMatches('attack', code)) { edgePress.attack = true; edgePress.clashMash = true; }
      if (code === 'KeyL' || actionMatches('ki', code)) edgePress.kiTap = true;
      if (actionMatches('special', code)) edgePress.special = true;
      if (actionMatches('guardVanish', code)) edgePress.vanish = true;
      if (actionMatches('grab', code)) edgePress.grab = true;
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
        lockOn = !lockOn;
        if (lockOn) exitFreeFlyPointerLock();
        else cameraRig.syncFreeAnglesFromCamera();
        audio.playUiSound(lockOn ? 'scouter_lock' : 'free_fly');
        hud.setFlightMode(lockOn, freeRoam);
        hud.showCallout(lockOn ? 'Z-SEARCH LOCKED' : 'FREE 3D FLIGHT');
      }
      if (code === 'KeyZ' && !isAttract) {
        const order = ['wasteland', 'namek', 'tournament', 'time_chamber'];
        applyZoneSwitch(order[(order.indexOf(sim.zoneId) + 1) % order.length]);
      }
      if (code === 'KeyT') { moodIdx = (moodIdx + 1) % MOOD_ORDER.length; applyMood(MOOD_ORDER[moodIdx]); }
    }
    keys.add(code);
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));

  renderer.domElement.addEventListener('mousedown', (e) => {
    if (isAttract) return;
    ensureAudioUnlocked();
    if (cameraRig.isIntroFaceOffActive?.()) {
      cameraRig.skipIntroFaceOff?.(sim, localSlot);
    }
    // Opt-in Free-Fly Pointer Lock (STRICTLY disabled by default and never trapping ?agent=1!)
    if (
      !lockOn &&
      !isAgentMode &&
      hud.inputStore.a11y.pointerLockFreeFly &&
      hud.settings.style.display === 'none' &&
      document.pointerLockElement !== renderer.domElement
    ) {
      try {
        const p = renderer.domElement.requestPointerLock?.();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (_) {}
    }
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
  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) { if (lmbHeavyTriggered) edgePress.heavyRelease = true; lmbDown = false; lmbHeavyTriggered = false; }
    else if (e.button === 1 && mmbDown) { if (!mmbDragged && !isAttract) edgePress.special = true; mmbDown = false; mmbDragged = false; }
    else if (e.button === 2) rmbShootHold = false;
    pointerDrag = false;
  });
  window.addEventListener('blur', () => {
    exitFreeFlyPointerLock();
    keys.clear(); lmbDown = false; lmbHeavyTriggered = false; rmbShootHold = false; mmbDown = false; mmbDragged = false; pointerDrag = false;
  });
  window.addEventListener('mousemove', (e) => {
    const sens = hud.inputStore.a11y.cameraSensitivity ?? 1.0;
    const invY = Boolean(hud.inputStore.a11y.invertY);
    if (!lockOn && !isAttract && document.pointerLockElement === renderer.domElement) {
      cameraRig.applyPointerLockDelta?.(e.movementX || 0, e.movementY || 0, { sensitivity: sens, invertY: invY });
      return;
    }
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
    if (gp && (gp.ascendPressed || gp.attackPressed) && cameraRig.isIntroFaceOffActive?.()) {
      cameraRig.skipIntroFaceOff?.(sim, localSlot);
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
      lockOn = !lockOn;
      if (lockOn) exitFreeFlyPointerLock();
      else cameraRig.syncFreeAnglesFromCamera();
      hud.setFlightMode(lockOn, freeRoam);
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
    const lmbChargingHeavy = lmbDown && !pointerDrag && (performance.now() - lmbDownAtMs >= 175);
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
    inp.grabPressed = Boolean(edgePress.grab || gp?.grabPressed || (inp.guardHold && inp.attackPressed));
    inp.revengePressed = Boolean(localInHitstun && ((inp.guardHold && (edgePress.clashSurge || edgePress.touchCharge || gp?.clashSurge))));
    inp.ukemiPressed = Boolean((localFighter?.hitstunTicks || 0) > 0 && (inp.ascendPressed || inp.vanishPressed));
    inp.chargeHold = isActionHeld('kiCharge') || Boolean(touchState.charge) || Boolean(gp?.chargeHold);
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

  // 8. Install v16.0 Debug, LookDev 6-Plate Parity & Internal Browser Bridge
  const debugApi = installDebugAndLookDevBridge({
    pipe, sim, fixedEngine, audio, worldZones, fighterViews, extraRosterViews,
    lookDevKeyLight, vfx, cameraRig, hud, dda, aiRng, moodForZone, applyZoneSwitch,
    resetCombatRuntime,
    getState: () => ({ isAttract, activeMode, localSlot, lockOn, freeRoam, currentFps }),
    setState: (patch) => {
      if (patch.isAttract !== undefined) isAttract = patch.isAttract;
      if (patch.activeMode !== undefined) activeMode = patch.activeMode;
      if (patch.localSlot !== undefined) localSlot = patch.localSlot;
    },
  });
  debugApi.net = net;
  debugApi.getRollbackStats = () => rollback.getStats();
  debugApi.isAiTakeoverActive = () => peerDisconnectedTakeover;

  // Preserve window.inspectGame() contract while adding v16 telemetry (online, rollback, raidBoss, comfort, graphicsBackend)
  const baseInspectGame = window.inspectGame;
  window.inspectGame = () => {
    const base = typeof baseInspectGame === 'function' ? baseInspectGame() : {};
    return {
      ...base,
      version: '16.0',
      graphicsBackend: pipe.graphicsBackend || null,
      comfort: { ...hud.inputStore.a11y },
      raidBoss: sim.raidBoss?.active
        ? {
            active: true,
            bossId: sim.raidBoss.bossId,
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
        connected: net.connected,
        transport: net.getTransportLabel(),
        roomCode: net.roomCode,
        localSlot,
        rttMs: net.rttMs,
        peerDisconnectedTakeover,
        rollback: rollback.getStats(),
      },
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

  // 9. Main 60 Hz Fixed-Timestep + Interpolated Render Loop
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
          if (isAttract) {
            const sx = -16.5, sz = 14.5;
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
            f0.yaw = 0.16; f0.pitchTilt = 0; f0.bankRoll = 0;
            f0.isAwakened = false; f0.state = 'idle'; f0.animClip = 'Idle';
            const f1 = sim.fighters[1];
            const gy1 = sampleFloorOrWaterY(sim.zoneId, -8.0, -22.0);
            f1.pos = { x: -8.0, y: gy1 + 9.0, z: -22.0 };
            f1.prevPos = { ...f1.pos };
            f1.vel = { x: 0, y: 0, z: 0 };
            f1.yaw = Math.atan2(f0.pos.x - f1.pos.x, f0.pos.z - f1.pos.z);
            f1.isAwakened = true; f1.state = 'idle'; f1.animClip = 'Idle';
            return;
          }
          if (window.__TITLE_FILL_LIGHT__) window.__TITLE_FILL_LIGHT__.intensity = 0;
          if (debugApi.hasDemoScript()) { debugApi.stepDemoScript(dt); return; }

          let evs = [];
          let localInputForStep = null;
          if (activeMode === 'online') {
            const localIn = collectLocalInput();
            localInputForStep = localIn;
            if (peerDisconnectedTakeover) {
              const botIn = computeDisconnectTakeoverInput(sim, remoteTakeoverSlot, dda.getEffectiveSkill01(), aiRng);
              const in0 = localSlot === 0 ? localIn : botIn;
              const in1 = localSlot === 1 ? localIn : botIn;
              evs = sim.step([in0, in1], dt);
            } else {
              const delayFrames = rollback.getInputDelayFrames();
              const sendTick = sim.tick + delayFrames;
              rollback.recordLocalInput(sendTick, localIn);
              net.sendInputTick(sendTick, localIn);
              const rbRes = rollback.step(sim, createEmptyInput(), remoteLatestInput, dt);
              evs = rbRes.events || [];
              if (localSlot === 0 && sim.tick % 20 === 0) net.sendSnapshot(sim.exportSnapshot());
            }
          } else {
            const in0 = collectLocalInput();
            localInputForStep = in0;
            let in1;
            if (activeMode === 'training') {
              trainingDir.recordInput(in0, sim.tick);
              sim.matchRules.rules.trainingDummyBehavior = trainingConfig.dummyBehavior || 'stand';
              in1 = computeCpuBotInput(sim, 1, 'z_fighter', aiRng);
            } else {
              const botDiff = cpuDifficulty === 'dynamic' ? dda.getEffectiveSkill01() : cpuDifficulty;
              in1 = computeCpuBotInput(sim, 1, botDiff, aiRng);
            }
            evs = sim.step([in0, in1], dt);
          }

          if (!isAttract && !sim.matchOver && hud.onboardingRibbon) {
            hud.onboardingRibbon.observeTick(dt, { input: localInputForStep, events: evs, sim, localSlot });
          }

          if (activeMode === 'training' && trainingDir.active) {
            const trRes = trainingDir.observeEvents(sim, evs);
            if (trRes?.completed) {
              hud.showCallout(`TRIAL CLEAR! +${trRes.trial.zeniReward} ZENI`);
              audio.playUiSound('capsule_upgrade');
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

          if (activeMode === 'vs' && !isAttract) {
            if (!sim.matchOver || evs.length > 0) dda.observeEvents(sim, evs, localSlot);
            if (!sim.matchOver && sim.tick % 60 === 0) dda.updateLive(sim, localSlot);
          }

          if (!isAttract && !sim.matchOver && !freeRoam && activeMode !== 'training') {
            for (let s = 0; s < 2; s++) {
              const f = sim.fighters[s];
              if (!lowHpSpoken[s] && f && f.hp > 0 && f.hp < f.maxHp * 0.28) {
                lowHpSpoken[s] = true;
                audio.playVoice?.(s === 0 ? 'slot0' : 'slot1', f.fighterId, 'low_hp');
              }
            }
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
              if (ev.voiceCue) {
                audio.playVoice?.(ev.speakerSlot === 0 ? 'slot0' : 'slot1', ev.speakerId, ev.voiceCue, { caption: ev.line });
              }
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
            } else if (ev.type === 'z_vanish') hud.showCallout('Z-VANISH COUNTER!');
            else if (ev.type === 'melee_hit' && ev.guardCrush) {
              hud.showCallout('GUARD CRUSH!');
              hud.inputStore.triggerRumble(0.85, 0.5, 180);
            } else if (ev.type === 'melee_hit' && ev.isHeavy) {
              hud.inputStore.triggerRumble(0.55, 0.35, 110);
            } else if (ev.type === 'super_saiyan_transform') hud.showCallout(`${ev.awakenedName}!`);
            else if (ev.type === 'special_fired' && ev.slot === localSlot) hud.showCallout(`${ev.specialName}!`);
            else if (ev.type === 'beam_hit' && ev.guardPierced) hud.showCallout('GUARD PIERCED!');
            else if (ev.type === 'beam_clash_started') {
              hud.showCallout('MID-AIR BEAM CLASH!');
              hud.inputStore.triggerRumble(0.95, 0.7, 240);
            } else if (ev.type === 'beam_clash_resolved') hud.showCallout(ev.winnerSlot === localSlot ? 'CLASH VICTORY!' : 'OVERWHELMED!');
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
              fixedEngine.hitStopRemaining = Math.min(fixedEngine.hitStopRemaining, 0.085);
              const won = ev.winnerSlot === localSlot;
              const loserSlot = 1 - ev.winnerSlot;
              const p0 = sim.fighters[localSlot];
              const p1 = sim.fighters[1 - localSlot];
              const gradeData = sim.matchRules.computeBattleGrade(sim, localSlot);
              const ddaSummary = activeMode === 'vs' && cpuDifficulty === 'dynamic'
                ? dda.recordMatchResult({ won, playerHpPct: p0.hp / Math.max(1, p0.maxHp), cpuHpPct: p1.hp / Math.max(1, p1.maxHp) })
                : null;

              let zeniReward = won ? 650 : 250;
              let bpReward = won ? 900 : 250;
              let continueLabel = '';
              let extraNote = ev.reason === 'ring_out' ? 'RING OUT' : ev.reason === 'time_over' ? 'TIME OVER' : '';
              const extras = {};

              if (activeMode === 'campaign' && activeCampaignChapter) {
                const cRes = evaluateCampaignResult(activeCampaignChapter, gradeData, sim);
                zeniReward = cRes.zeniReward;
                bpReward = cRes.bpReward;
                extras.campaignResult = cRes;
                if (cRes.whatIfCleared) extraNote = `WHAT-IF CLEARED!`;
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

              extras.zeniReward = zeniReward;
              extras.bpReward = bpReward;
              extras.fighterId = p0?.fighterId || 'goku';
              extras.raidBossId = sim.raidBoss?.active ? sim.raidBoss.bossId : null;
              extras.bountyMultiplier = sim.dragonBalls?.getBountyMultiplier?.(localSlot) || 1.0;
              exitFreeFlyPointerLock();
              audio.triggerMatchOver({ winnerSlot: ev.winnerSlot, loserSlot, loserFighterId: sim.fighters[loserSlot]?.fighterId || 'vegeta', localWon: won });
              hud.recordMatchOutcome(won, sim.telemetry.rocksShattered, sim.telemetry.beamClashCount, ddaSummary, gradeData, extras);
              hud.showCallout(ev.reason === 'ring_out' ? 'RING OUT!' : ev.reason === 'time_over' ? 'TIME OVER!' : won ? 'K.O. — VICTORY!' : 'K.O.!');

              const winnerFighter = sim.fighters[ev.winnerSlot];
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
                    modeLabel: activeMode.toUpperCase(),
                  });
                }
              }, 1050);
            }
          }
          vfx.handleSimEvents(evs, sim.fighters, fighterViews, audio, cameraRig, worldZones, camera, pipe);
        });

    // Interpolated 3D Fighter Views, Camera, World Zones, Stabilized Shadows & VFX
    const focusPos = sim.fighters[localSlot]?.pos || sim.fighters[0].pos;
    fighterViews[0].syncFromSim(sim.fighters[0], alpha, rawDt, sim.zoneId, sim.fighters[1].pos, sim.raidBoss);
    fighterViews[1].syncFromSim(sim.fighters[1], alpha, rawDt, sim.zoneId, sim.fighters[0].pos, sim.raidBoss);
    cameraRig.update(rawDt, { sim, localSlot, lockOn, fighterRoots: fighterViews, zoneId: sim.zoneId, isAttract });
    pipe.updateStabilizedSunShadow(focusPos);
    worldZones.update(rawDt, camera, sim.destruction, focusPos, (cameraRig.lookDevPreset || isAttract) ? null : sim);
    vfx.update(rawDt, sim, camera, fighterViews);

    const combatHeat =
      sim.beamClash.clash.active || sim.meleeClash?.clash?.active ? 1.0
      : (sim.fighters[0].isAwakened || sim.fighters[1].isAwakened || sim.raidBoss?.active) ? 0.88
      : isAttract ? 0.25 : freeRoam ? 0.22 : 0.66;
    audio.setMusicIntensity(combatHeat);
    audio.updateContinuousCombatLoops(sim, rawDt, { isAttract, localSlot, freeRoam });
    camera.getWorldDirection(_listenerFwd);
    _listenerUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    audio.updateListener(camera.position, _listenerFwd, _listenerUp);

    hud.updateFromSim(sim, { fps: currentFps, localSlot });

    if (!isAttract && !sim.matchOver && lockOn && !cameraRig.lookDevPreset) {
      const meF = sim.fighters[localSlot] || sim.fighters[0];
      const rv = sim.fighters[1 - localSlot] || sim.fighters[1];
      _reticleProj.set(rv.pos.x, rv.pos.y + 1.15, rv.pos.z).project(camera);
      const inView = _reticleProj.z < 1.0 && Math.abs(_reticleProj.x) < 0.96 && Math.abs(_reticleProj.y) < 0.92;
      const distM = Math.hypot(rv.pos.x - meF.pos.x, rv.pos.y - meF.pos.y, rv.pos.z - meF.pos.z);
      let telegraphKind = null;
      let telegraphProgress = 0;
      if (sim.raidBoss?.active && sim.raidBoss.slot === (1 - localSlot) && sim.raidBoss.telegraphKind && sim.raidBoss.telegraphKind !== 'none') {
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

    renderFrame(now * 0.001, rawDt);
  }

  requestAnimationFrame(frame);
}

boot();
