/**
 * Bold Manga-Panel & Comic-Burst Stepped Live-3D Menu Orchestrator (v17.0 — Plate 06 Parity).
 * Orchestrates:
 *   - Step 1: Main Mode Hub (`mangaHubMenu.mjs`) — >= 60% right live 3D arena wide open!
 *   - Step 2: Live 3D Dual Face-Off Fighter & 6-Arena Select + Online / 2P Co-Op Raid (`fighterSelectStage.mjs`)
 *   - Step 3A: 12-Chapter Branching Manga Saga Timeline DAG (`sagaTimelineUi.mjs`)
 *   - Step 3B: 7-Dragon-Ball Shenron Wish Altar, Z-Souls & Profile (`sagaTimelineUi.mjs`)
 * 100% backwards-compatible with v16 `buildMenuBlade(...)` callbacks plus optional v17 hooks.
 */

import { CAMPAIGN_CHAPTERS } from '../modes/campaignData.mjs';
import { injectMangaMenuStyles } from './mangaStyles.mjs';
import { renderMangaHubMenu, getResolvedRoster } from './mangaHubMenu.mjs';
import { renderFighterSelectStage } from './fighterSelectStage.mjs';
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
    step: initialInviteRoom ? 'faceoff' : 'hub', // 'hub' | 'faceoff' | 'saga' | 'shenron'
    subMode: initialInviteRoom ? 'online' : 'vs', // 'vs' | 'online' | 'tournament' | 'survival' | 'training'
    tab: initialInviteRoom ? 'online' : 'vs', // legacy alias kept in sync
    fighter0: 'goku',
    alt0: 0,
    previewTier: 0,
    fighter1: 'vegeta',
    pickingSlot: 0,
    vsFormat: '1v1', // '1v1' | '2v2' | '3v3' | 'coop_raid'
    teamSize: 1,
    onlineMode: 'pvp_1v1', // 'pvp_1v1' | 'pvp_3v3' | 'coop_raid'
    onlineTeamSize: 1,
    raidBossId: 'super_perfect_cell_raid',
    relayUrl: loadSavedRelayUrl(),
    pendingRoomCode: initialInviteRoom,
    onlineStatus: {},
    team0: ['goku', 'trunks', 'gohan'],
    zoneId: 'wasteland',
    difficulty: 'dynamic',
    ringOut: true,
    chapterId: CAMPAIGN_CHAPTERS[0]?.id || 'ch1_saiyan_arrival',
    trialIdx: 0,
    dummyBehavior: 'stand',
    soulsSubTab: 'shenron', // 'shenron' | 'souls' | 'profile'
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

  const notifyStage = () => {
    const stageTag =
      state.step === 'hub' ? 'hub_showcase'
      : state.step === 'faceoff' ? 'faceoff'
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
    if (state.step === 'hub') {
      renderMangaHubMenu(backdrop, {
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

    if (state.step === 'faceoff') {
      renderFighterSelectStage(backdrop, {
        state,
        progression,
        synth,
        callbacks,
        saveRelayUrl,
        onBack: goBackToHub,
        onRerender: render,
      });
    } else if (state.step === 'saga') {
      renderSagaTimelineStage(backdrop, {
        state,
        progression,
        synth,
        callbacks,
        onBack: goBackToHub,
        onRerender: render,
      });
    } else if (state.step === 'shenron') {
      renderShenronShrineStage(backdrop, {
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
      state.step = step || 'hub';
      if (subMode) {
        state.subMode = subMode;
        state.tab = subMode;
      }
      notifyStage();
      render();
    },
    openOnlineWithRoomCode(roomCode = '', mode = null) {
      state.step = 'faceoff';
      state.subMode = 'online';
      state.tab = 'online';
      if (mode) state.onlineMode = mode;
      if (roomCode) state.pendingRoomCode = String(roomCode).trim().toUpperCase();
      notifyStage();
      render();
    },
    setOnlineStatus({ transport, rttMs, roomCode, waiting, error, inviteUrl } = {}) {
      state.onlineStatus = { transport, rttMs, roomCode, waiting, error, inviteUrl };
      const st = backdrop.querySelector('#dbz-online-status');
      const rc = backdrop.querySelector('#dbz-room-code-display');
      const cp = backdrop.querySelector('#btn-copy-room');
      if (!st) return;
      if (error) {
        st.textContent = `ERROR: ${error}`;
        return;
      }
      st.textContent = waiting ? `WAITING · ${roomCode || ''}` : `${transport || 'ONLINE'} · ${rttMs || 1} MS`;
      if (roomCode && rc) {
        rc.textContent = `ROOM ${roomCode}`;
        if (cp) cp.style.display = 'inline-block';
      }
    },
  };
}
