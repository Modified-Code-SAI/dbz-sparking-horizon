/**
 * Bold Manga-Panel & Comic-Burst Stepped Live-3D Menu Orchestrator (v18.0).
 * Orchestrates:
 *   - Step 1: Zero-Scroll Main Mode Hub (`mangaHubMenu.mjs`) — >= 60% right live 3D arena wide open!
 *   - Step 2A: Live 3D Dual Face-Off Fighter & 6-Arena Thumbnail Select (`fighterSelectStage.mjs`)
 *   - Step 2B: Dedicated Online & Co-Op Rollback Lobby (`onlineLobbyUi.mjs`)
 *   - Step 3A: 12-Chapter Branching Manga Saga Timeline DAG (`sagaTimelineUi.mjs`)
 *   - Step 3B: 7-Dragon-Ball Shenron Wish Altar, Z-Souls & Profile (`sagaTimelineUi.mjs`)
 * 100% backwards-compatible with v16/v17 `buildMenuBlade(...)` callbacks plus clean v18 lobby hooks.
 */

import { CAMPAIGN_CHAPTERS } from '../modes/campaignData.mjs';
import { injectMangaMenuStyles } from './mangaStyles.mjs';
import { renderMangaHubMenu, getResolvedRoster } from './mangaHubMenu.mjs';
import { renderFighterSelectStage } from './fighterSelectStage.mjs';
import { renderOnlineLobbyStage } from './onlineLobbyUi.mjs';
import { renderSagaTimelineStage, renderShenronShrineStage } from './sagaTimelineUi.mjs';

const RELAY_SAVE_KEY = 'dbz_sparking_horizon_relay_url_v1';

function loadSavedRelayUrl() {
  try {
    const q = new URLSearchParams(window.location.search).get('relay');
    if (q) return q.trim();
    return localStorage.getItem(RELAY_SAVE_KEY) || '';
  } catch (_) {
    return '';
  }
}

function saveRelayUrl(url) {
  try {
    const clean = String(url || '').trim();
    if (clean) localStorage.setItem(RELAY_SAVE_KEY, clean);
    else localStorage.removeItem(RELAY_SAVE_KEY);
  } catch (_) {}
}

function readInviteRoomFromQuery() {
  try {
    return (new URLSearchParams(window.location.search).get('room') || '').trim().toUpperCase();
  } catch (_) {
    return '';
  }
}

export function buildMenuBlade({
  progression,
  onSaveProgression = () => {},
  onPreviewFighter = () => {},
  onSwitchZone = () => {},
  onStartVs = () => {},
  onStartCampaign = () => {},
  onStartTournament = () => {},
  onStartTraining = () => {},
  onStartSurvival = () => {},
  onQuickMatch = () => {},
  onCreateRoom = () => {},
  onJoinRoom = () => {},
  onRefreshRooms = async () => [],
  onRelayUrlChange = () => {},
  onCancelRoom = () => {},
  onLobbyUpdate = () => {},
  onLobbyReady = () => {},
  onOnlineEnter = () => {},
  onUpgradePerk = () => {},
  onUiSound = () => {},
  onMenuStageChange = () => {},
  onStartCoopRaid = null,
  onSummonShenron = null,
  onPreviewTransform = () => {},
  onCopyInviteLink = () => {},
  onRematch = null,
  onOpenOptions = () => {},
  synth = { hover: () => {}, confirm: () => {}, back: () => {} },
} = {}) {
  injectMangaMenuStyles();

  const backdrop = document.createElement('div');
  backdrop.className = 'manga-overlay stage-hub aaa-blade-screen';
  backdrop.id = 'dbz-lobby-overlay';

  const initialInviteRoom = readInviteRoomFromQuery();
  const state = {
    step: initialInviteRoom ? 'online' : 'hub', // 'hub' | 'faceoff' | 'online' | 'saga' | 'shenron'
    subMode: initialInviteRoom ? 'online' : 'vs', // 'vs' | 'online' | 'tournament' | 'survival' | 'training'
    tab: initialInviteRoom ? 'online' : 'vs',
    fighter0: 'goku',
    alt0: 0,
    previewTier: 0,
    fighter1: 'vegeta',
    pickingSlot: 0,
    vsFormat: '1v1',
    teamSize: 1,
    onlineMode: 'pvp_1v1',
    onlineTeamSize: 1,
    raidBossId: 'super_perfect_cell_raid',
    relayUrl: loadSavedRelayUrl(),
    pendingRoomCode: initialInviteRoom,
    onlineStatus: {},
    lobbyState: {},
    lobbyLocalReady: false,
    openRooms: [],
    team0: ['goku', 'trunks', 'gohan'],
    zoneId: 'wasteland',
    difficulty: 'dynamic',
    ringOut: true,
    chapterId: CAMPAIGN_CHAPTERS[0]?.id || 'ch1_saiyan_arrival',
    trialIdx: 0,
    dummyBehavior: 'stand',
    soulsSubTab: 'shenron',
  };

  const callbacks = {
    onSaveProgression,
    onPreviewFighter,
    onSwitchZone,
    onStartVs,
    onStartCampaign,
    onStartTournament,
    onStartTraining,
    onStartSurvival,
    onQuickMatch,
    onCreateRoom,
    onJoinRoom,
    onRefreshRooms,
    onRelayUrlChange,
    onCancelRoom,
    onLobbyUpdate,
    onLobbyReady,
    onOnlineEnter,
    onUpgradePerk,
    onUiSound,
    onMenuStageChange,
    onStartCoopRaid,
    onSummonShenron,
    onPreviewTransform,
    onCopyInviteLink,
    onRematch,
    onOpenOptions,
  };

  let activeCleanup = null;
  let onlineCtrl = null;

  const disposeActiveStage = () => {
    if (onlineCtrl) {
      onlineCtrl.cleanup?.();
      onlineCtrl = null;
    }
    if (typeof activeCleanup === 'function') {
      activeCleanup();
      activeCleanup = null;
    }
  };

  const notifyStage = () => {
    const stageTag =
      state.step === 'hub' ? 'hub_showcase'
      : state.step === 'faceoff' || state.step === 'online' ? 'faceoff'
      : state.step === 'shenron' ? 'shenron_altar'
      : 'saga_timeline';
    onMenuStageChange(stageTag, {
      step: state.step,
      subMode: state.subMode,
      fighter0: state.fighter0,
      fighter1: state.fighter1,
      alt0: state.alt0,
      transformTier: state.previewTier,
      zoneId: state.zoneId,
    });
  };

  const render = () => {
    disposeActiveStage();

    if (state.step === 'hub') {
      activeCleanup = renderMangaHubMenu(backdrop, {
        progression,
        state,
        synth,
        onOpenOptions,
        onSelectMode: (modeId) => {
          state.tab = modeId;
          if (modeId === 'episode') {
            state.step = 'saga';
          } else if (modeId === 'souls') {
            state.step = 'shenron';
          } else if (modeId === 'online') {
            state.step = 'online';
            state.subMode = 'online';
            onPreviewFighter(state.fighter0, state.alt0, { slot: 0, rivalId: state.fighter1, transformTier: state.previewTier });
          } else {
            state.step = 'faceoff';
            state.subMode = modeId;
            onPreviewFighter(state.fighter0, state.alt0, { slot: 0, rivalId: state.fighter1, transformTier: state.previewTier });
          }
          notifyStage();
          render();
        },
        onQuickFight: () => {
          const { ids } = getResolvedRoster();
          const rival = state.fighter1 && ids.includes(state.fighter1) ? state.fighter1 : 'cell';
          onStartVs({
            fighter0: state.fighter0,
            alt0: state.alt0,
            fighter1: rival,
            team0: [{ fighterId: state.fighter0, altCostume: state.alt0 }],
            team1: [rival],
            zoneId: state.zoneId,
            difficulty: state.difficulty,
            ringOutEnabled: state.zoneId === 'tournament',
          });
        },
      });
      return;
    }

    const goBackToHub = () => {
      state.step = 'hub';
      state.pickingSlot = 0;
      notifyStage();
      render();
    };

    if (state.step === 'online') {
      onlineCtrl = renderOnlineLobbyStage(backdrop, {
        state,
        progression,
        synth,
        callbacks,
        saveRelayUrl,
        onBack: goBackToHub,
      });
      if (state.openRooms?.length) onlineCtrl.patchRooms(state.openRooms);
    } else if (state.step === 'faceoff') {
      activeCleanup = renderFighterSelectStage(backdrop, {
        state,
        progression,
        synth,
        callbacks,
        saveRelayUrl,
        onBack: goBackToHub,
        onRerender: render,
      });
    } else if (state.step === 'saga') {
      activeCleanup = renderSagaTimelineStage(backdrop, {
        state,
        progression,
        synth,
        callbacks,
        onBack: goBackToHub,
        onRerender: render,
      });
    } else if (state.step === 'shenron') {
      activeCleanup = renderShenronShrineStage(backdrop, {
        state,
        progression,
        synth,
        callbacks,
        onBack: goBackToHub,
        onRerender: render,
      });
    }
  };

  render();

  return {
    el: backdrop,
    state,
    refresh() {
      render();
    },
    setStep(step, subMode = null) {
      if (step === 'faceoff' && subMode === 'online') {
        state.step = 'online';
        state.subMode = 'online';
        state.tab = 'online';
      } else {
        state.step = step || 'hub';
        if (subMode) {
          state.subMode = subMode;
          state.tab = subMode;
        }
      }
      notifyStage();
      render();
    },
    openOnlineWithRoomCode(roomCode = '', mode = null) {
      state.step = 'online';
      state.subMode = 'online';
      state.tab = 'online';
      if (mode) state.onlineMode = mode;
      if (roomCode) state.pendingRoomCode = String(roomCode).trim().toUpperCase();
      notifyStage();
      render();
    },
    setOnlineStatus(statusPatch = {}) {
      state.onlineStatus = { ...(state.onlineStatus || {}), ...(statusPatch || {}) };
      if (onlineCtrl) {
        onlineCtrl.patchStatus(state.onlineStatus);
      }
    },
    setOpenRooms(rooms = []) {
      state.openRooms = Array.isArray(rooms) ? rooms : [];
      if (onlineCtrl) {
        onlineCtrl.patchRooms(state.openRooms);
      }
    },
    setLobbyState(lobby = {}) {
      state.lobbyState = { ...(state.lobbyState || {}), ...(lobby || {}) };
      if (onlineCtrl) {
        onlineCtrl.patchLobbyState(state.lobbyState);
      }
    },
  };
}
