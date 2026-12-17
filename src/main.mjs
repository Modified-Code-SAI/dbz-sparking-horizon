/**
 * DRAGON BALL Z: SPARKING HORIZON (v15.0 Full Market Edition) — Main Three.js Client Entry Point.
 * Integrates:
 *  - 6 Playable Sculpted Rigged Draco GLB Warriors (Goku, Vegeta, Piccolo, Frieza, Future Trunks, Teen Gohan) + 2 Costumes each
 *  - 4 Living 3D Arenas (Gizard Wasteland, Planet Namek + Crumbling Volcanic Namek, World Martial Arts Tournament, Hyperbolic Time Chamber)
 *  - Full Game Modes: Episode Battle (8 Chapters + What-If), World Tournament (8-Seed Bracket), VS Battle (1v1/2v2/3v3 Tag-Switch & Free Roam),
 *    Training Dojo & 8 Guided Mastery Trials, Zenkai Survival Gauntlet, and Online VS (Room Browser + Rematch Handshake)
 *  - Web Gamepad API + Rumble + Custom Keybind Remapping + Colorblind Palettes + Voice Captions + 4-Bus Independent Audio Mixer
 *  - v15.0 Render Kernel (Texel-Stabilized Sun Shadows, Atmospheric Height Fog, Terrain Skirts, AI Foliage Cards, Camera Dither)
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

import {
  createAAARenderPipeline,
  createCalibratedLookDevCyclorama,
  installInternalBrowserPlayBridge,
} from './rendering/aaa_render_kernel.mjs';
import { FixedTimestepEngine, AAAProceduralAudioStudio } from './core/aaa_gameplay_physics_audio.mjs';
import { DBZBattleSimulation, createEmptyInput } from './sim/battleSim.mjs';
import { sampleFloorOrWaterY } from './sim/math3d.mjs';
import { computeCpuBotInput } from './sim/cpuBot.mjs';
import { DynamicDifficultyDirector } from './sim/dynamicDifficulty.mjs';
import { FIGHTERS_DATA, ZONES_DATA } from './sim/fightersData.mjs';
import { createSeededRng } from './sim/prng.mjs';
import { DBZWorldZones } from './rendering/worldZones.mjs';
import { FighterView } from './rendering/fighterView.mjs';
import { DBZCombatVFX } from './vfx/dbzCombatVfx.mjs';
import { DBZBattleCameraRig } from './camera/dbzCameraRig.mjs';
import { DBZBattleHud } from './ui/dbzHud.mjs';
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
  // 1. AAA v15.0 Render Pipeline
  const pipe = createAAARenderPipeline({
    container: document.body,
    mood: 'photoreal_daylight',
    shadowAreaRadius: 125,
    enableSAO: false,
  });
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

  // 4. World Zones, Rigged Fighters, DBZ VFX & Camera Rig
  const worldZones = new DBZWorldZones(scene, renderer, gltfLoader);
  await worldZones.preloadProps();
  worldZones.buildZone('wasteland', sim.destruction);

  const fighterViews = [new FighterView(scene, gltfLoader), new FighterView(scene, gltfLoader)];
  await Promise.all([fighterViews[0].setFighter('goku'), fighterViews[1].setFighter('vegeta')]);

  const extraRosterViews = [new FighterView(scene, gltfLoader), new FighterView(scene, gltfLoader)];
  await Promise.all([extraRosterViews[0].setFighter('piccolo'), extraRosterViews[1].setFighter('frieza')]);
  extraRosterViews.forEach((fv) => { fv.root.visible = false; fv.contactShadow.mesh.visible = false; });

  const lookDevKeyLight = new THREE.PointLight(0xffe4b5, 0, 18);
  scene.add(lookDevKeyLight);

  const vfx = new DBZCombatVFX(scene);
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
  let remoteLatestInput = createEmptyInput();
  let currentFps = 60;

  const keys = new Set();
  const touchState = {};
  const touchAnalog = { x: 0, z: 0 };
  const edgePress = {
    attack: false, heavyRelease: false, kiTap: false, special: false,
    vanish: false, grab: false, dashTap: false, ascendPressed: false,
    transform: false, beam: false, clashMash: false, clashSurge: false,
    touchCharge: false, tagSwitchSlot: -1,
  };
  let pointerDrag = false, lmbDown = false, lmbDownAtMs = 0, lmbHeavyTriggered = false;
  let rmbShootHold = false, mmbDown = false, mmbDragged = false, mmbStartX = 0, mmbStartY = 0;
  let lastMouseX = 0, lastMouseY = 0;

  function ensureAudioUnlocked() {
    if (!audio.unlocked) {
      audio.unlock();
      if (hud?.audioSettings) audio.setVolumes(hud.audioSettings);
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

  function resetCombatRuntime({ zoneId, fighter0, fighter1, team0 = null, team1 = null, seed, perks0, rules = {} }) {
    clearTimers();
    hud.hideMatchResult();
    hud.clearSubtitle?.();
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
    sim.reset({ zoneId, fighter0, fighter1, team0, team1, seed, perks0, rules });
    worldZones.buildZone(zoneId, sim.destruction);
    if (rules.volcanicNamekForced && zoneId === 'namek') {
      worldZones.triggerVolcanicNamek();
      applyMood('volcanic_namek');
    } else {
      applyMood(moodForZone(zoneId, false));
    }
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
    cpuDifficulty = difficulty;
    freeRoam = difficulty === 'free_roam';
    altCostumes = [alt0 ? 1 : 0, alt1 ? 1 : 0];
    isAttract = false;
    ensureAudioUnlocked();

    const effectiveRules = {
      timeLimitSec: freeRoam || modeName === 'training' ? 0 : (rules.timeLimitSec ?? 180),
      ringOutEnabled: Boolean(rules.ringOutEnabled ?? (zoneId === 'tournament')),
      gravityMult: rules.gravityMult ?? (zoneId === 'time_chamber' ? 1.85 : 1.0),
      trainingMode: modeName === 'training',
      trainingDummyBehavior: trainingConfig.dummyBehavior || 'stand',
      autoRefillKi: modeName === 'training' && trainingConfig.infiniteKi,
      autoRefillHp: modeName === 'training' && trainingConfig.autoRegenHp,
      volcanicNamekForced: Boolean(rules.volcanicNamekForced),
    };

    const f0Id = typeof team0?.[0] === 'string' ? team0[0] : (team0?.[0]?.fighterId || fighter0);
    const f1Id = typeof team1?.[0] === 'string' ? team1[0] : (team1?.[0]?.fighterId || fighter1);

    resetCombatRuntime({
      zoneId,
      fighter0: f0Id,
      fighter1: f1Id,
      team0,
      team1,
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
    } else if (!skipIntro && modeName !== 'training') {
      cameraRig.introTimerSec = 1.6;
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
    hud.showCallout(calloutText);
  }

  async function applyZoneSwitch(zoneId, { volcanic = false } = {}) {
    const prev0 = sim.fighters[0].fighterId;
    const prev1 = sim.fighters[1].fighterId;
    resetCombatRuntime({
      zoneId,
      fighter0: prev0,
      fighter1: prev1,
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

  // Online NetClient
  const net = new NetClient({
    onStatus: (st) => hud.setOnlineStatus(st),
    onMatchReady: async (msg) => {
      activeMode = 'online';
      localSlot = msg.yourSlot ?? 0;
      isAttract = false;
      freeRoam = false;
      hud.hideLobby();
      ensureAudioUnlocked();
      const zId = msg.zoneId || 'wasteland';
      resetCombatRuntime({
        zoneId: zId,
        fighter0: msg.fighters?.[0] || 'goku',
        fighter1: msg.fighters?.[1] || 'vegeta',
        seed: msg.seed || 4201,
        perks0: hud.getActivePerks(),
        rules: { ringOutEnabled: zId === 'tournament', gravityMult: zId === 'time_chamber' ? 1.85 : 1.0 },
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
    onRematchRequested: () => hud.showCallout('RIVAL WANTS REMATCH — PRESS REMATCH!'),
    onRemoteInput: (msg) => { if (msg?.input) remoteLatestInput = { ...createEmptyInput(), ...msg.input }; },
    onSnapshot: (snap) => { if (activeMode === 'online' && localSlot === 1) sim.applyAuthoritativeSnapshot(snap, 0.45); },
    onPeerLeft: () => {
      hud.showCallout('RIVAL DISCONNECTED — CPU TAKEOVER');
      activeMode = 'vs';
      localSlot = 0;
    },
    onError: (err) => hud.setOnlineStatus({ error: err }),
  });

  // 6. Full-Game HUD & Menu Wiring
  const hud = new DBZBattleHud({
    onPreviewFighter: async (fighterId, altIdx = 0) => {
      altCostumes[0] = altIdx ? 1 : 0;
      sim.fighters[0].fighterId = fighterId;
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
      await launchBattleSession({
        modeName: 'campaign',
        zoneId: chapter.zoneId,
        fighter0: chapter.playerFighter,
        fighter1: chapter.rivalFighter,
        team0: chapter.playerTeam || null,
        team1: chapter.rivalTeam || null,
        difficulty: chapter.difficulty,
        rules: chapter.rules || {},
        perks0: perks,
        calloutText: `CH.${chapter.number} · ${chapter.title}`,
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
        rules: waveCfg.rules,
        perks0: perks,
        startHp0: waveCfg.playerStartHp,
        calloutText: `ZENKAI SURVIVAL · WAVE 1`,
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
            difficulty: nextCh.difficulty,
            rules: nextCh.rules || {},
            calloutText: `CH.${nextCh.number} · ${nextCh.title}`,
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
            rules: nextWave.rules,
            startHp0: nextWave.playerStartHp,
            calloutText: `ZENKAI SURVIVAL · WAVE ${nextWave.wave}`,
          });
          return;
        }
      }
      hud.showLobby();
      isAttract = true;
    },
    onQuickMatch: async ({ fighterId, zoneId }) => { await net.connect(); net.quickMatch(zoneId, fighterId); },
    onCreateRoom: async ({ fighterId, zoneId }) => { await net.connect(); net.createRoom(zoneId, fighterId); },
    onJoinRoom: async ({ roomCode, fighterId }) => { await net.connect(); net.joinRoom(roomCode, fighterId); },
    onRefreshRooms: () => net.fetchOpenRooms(),
    onSwitchZone: (z) => applyZoneSwitch(z),
    onCycleMood: () => { moodIdx = (moodIdx + 1) % MOOD_ORDER.length; applyMood(MOOD_ORDER[moodIdx]); },
    onQualityChange: (q) => setQualityTier(q),
    onVolumeChange: (v) => audio.setVolumes({ master: v }),
    onAudioSettingsChange: (cfg) => audio.setVolumes(cfg),
    onUiSound: (kind, meta) => { ensureAudioUnlocked(); audio.playUiSound(kind, meta); },
    onA11yChange: (a11y) => { cameraRig.shakeScale = a11y.screenShake ?? 1.0; },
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
      if (activeMode === 'online') {
        net.requestRematch();
        hud.showCallout('REMATCH REQUESTED...');
        return;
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
      hud.hideMatchResult();
      hud.setTrainingOverlay({ active: false });
      trainingDir.active = false;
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
      if (!lockOn) cameraRig.syncFreeAnglesFromCamera();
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

  cameraRig.shakeScale = hud.inputStore.a11y.screenShake ?? 1.0;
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
      if (actionMatches('dash', code) || code === 'ShiftRight') edgePress.dashTap = true;
      if (actionMatches('awaken', code)) edgePress.transform = true;
      if (actionMatches('superBeam', code)) edgePress.beam = true;
      if (actionMatches('ascend', code)) { edgePress.ascendPressed = true; edgePress.clashMash = true; }
      if (actionMatches('kiCharge', code)) edgePress.clashSurge = true;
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
        if (!lockOn) cameraRig.syncFreeAnglesFromCamera();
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
    keys.clear(); lmbDown = false; lmbHeavyTriggered = false; rmbShootHold = false; mmbDown = false; mmbDragged = false; pointerDrag = false;
  });
  window.addEventListener('mousemove', (e) => {
    if (!pointerDrag) return;
    const dx = e.clientX - lastMouseX;
    const dy = e.clientY - lastMouseY;
    lastMouseX = e.clientX; lastMouseY = e.clientY;
    if (mmbDown && Math.hypot(e.clientX - mmbStartX, e.clientY - mmbStartY) > 6) mmbDragged = true;
    const sens = hud.inputStore.a11y.cameraSensitivity ?? 1.0;
    const invY = hud.inputStore.a11y.invertY ? -1 : 1;
    cameraRig.freeYaw -= dx * 0.0055 * sens;
    cameraRig.freePitch = Math.max(-1.0, Math.min(1.0, cameraRig.freePitch - dy * 0.0045 * sens * invY));
  });
  renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

  function collectLocalInput() {
    const prevDev = hud.inputStore.activeDevice;
    const gp = hud.inputStore.pollGamepadSnapshot();
    if (hud.inputStore.activeDevice !== prevDev) hud.syncSkillGlyphs();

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
      if (!lockOn) cameraRig.syncFreeAnglesFromCamera();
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
    inp.attackPressed = edgePress.attack || Boolean(gp?.attackPressed);
    const lmbChargingHeavy = lmbDown && !pointerDrag && (performance.now() - lmbDownAtMs >= 175);
    if (lmbChargingHeavy) lmbHeavyTriggered = true;
    inp.heavyHold = keys.has('KeyK') || isActionHeld('heavy') || lmbChargingHeavy || Boolean(gp?.heavyHold);
    inp.heavyRelease = edgePress.heavyRelease || Boolean(gp?.heavyRelease);
    inp.kiBlastTap = edgePress.kiTap || Boolean(gp?.kiBlastTap);
    inp.kiBlastHold = rmbShootHold || keys.has('KeyL') || isActionHeld('ki') || Boolean(gp?.kiBlastHold);
    inp.specialPressed = edgePress.special || Boolean(gp?.specialPressed);
    inp.guardHold = isActionHeld('guardVanish') || Boolean(touchState.guard) || Boolean(gp?.guardHold);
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

  // 8. Install v15.0 Debug, LookDev 6-Plate Parity & Internal Browser Bridge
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

          let in0, in1;
          if (activeMode === 'online') {
            const localIn = collectLocalInput();
            net.sendInputTick(sim.tick, localIn);
            in0 = localSlot === 0 ? localIn : remoteLatestInput;
            in1 = localSlot === 1 ? localIn : remoteLatestInput;
            if (localSlot === 0 && sim.tick % 15 === 0) net.sendSnapshot(sim.exportSnapshot());
          } else {
            in0 = collectLocalInput();
            if (activeMode === 'training') {
              trainingDir.recordInput(in0, sim.tick);
              sim.matchRules.rules.trainingDummyBehavior = trainingConfig.dummyBehavior || 'stand';
              in1 = computeCpuBotInput(sim, 1, 'z_fighter', aiRng);
            } else {
              const botDiff = cpuDifficulty === 'dynamic' ? dda.getEffectiveSkill01() : cpuDifficulty;
              in1 = computeCpuBotInput(sim, 1, botDiff, aiRng);
            }
          }

          const evs = sim.step([in0, in1], dt);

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
          vfx.handleSimEvents(evs, sim.fighters, fighterViews, audio, cameraRig, worldZones, camera);
        });

    // Interpolated 3D Fighter Views, Camera, World Zones, Stabilized Shadows & VFX
    const focusPos = sim.fighters[localSlot]?.pos || sim.fighters[0].pos;
    fighterViews[0].syncFromSim(sim.fighters[0], alpha, rawDt, sim.zoneId, sim.fighters[1].pos);
    fighterViews[1].syncFromSim(sim.fighters[1], alpha, rawDt, sim.zoneId, sim.fighters[0].pos);
    cameraRig.update(rawDt, { sim, localSlot, lockOn, fighterRoots: fighterViews, zoneId: sim.zoneId, isAttract });
    pipe.updateStabilizedSunShadow(focusPos);
    worldZones.update(rawDt, camera, sim.destruction, focusPos);
    vfx.update(rawDt, sim, camera, fighterViews);

    const combatHeat =
      sim.beamClash.clash.active || sim.meleeClash?.clash?.active ? 1.0
      : (sim.fighters[0].isAwakened || sim.fighters[1].isAwakened) ? 0.88
      : isAttract ? 0.25 : freeRoam ? 0.22 : 0.66;
    audio.setMusicIntensity(combatHeat);
    audio.updateContinuousCombatLoops(sim, rawDt, { isAttract, localSlot, freeRoam });
    camera.getWorldDirection(_listenerFwd);
    _listenerUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    audio.updateListener(camera.position, _listenerFwd, _listenerUp);

    hud.updateFromSim(sim, { fps: currentFps, localSlot });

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
