/**
 * AAA Anime Kinetic Dragon Ball Z HUD, Live-3D Asymmetric Left-Blade 6-Tab Mode Hub,
 * 3-Stock Color-Layered Gauges, 2v2 Tag Partner Mini-Plates, Sparking! Flare,
 * 60s Dojo & Combo Trials UI, Shenron Altar & 12 Z-Capsule Deck Builder,
 * Accessibility/Comfort Suite & Dynamic KB/M + Gamepad + Touch Controls (v11.0).
 *
 * Enforces all AAA UI/UX & Accessibility Budgets:
 *  - Live-3D Asymmetric Left-Blade Lobby (~35% left, >=65% unobstructed 3D showcase right!)
 *  - Gameplay HUD <= 18% screen coverage, 0 center-zone blockage, <= 28 words total, <= 6 words/element
 *  - Crisp inline SVG vector icons ONLY (ZERO Unicode emojis!)
 *  - Debug FPS badge hidden by default unless toggled in Esc settings or ?agent=1
 *  - Pointer-lock-free in ?agent=1 mode
 */

import {
  FIGHTERS_DATA,
  FIGHTER_IDS,
  ZONES_DATA,
  ZONE_IDS,
  getFighterDef,
  getZoneDef,
} from '../sim/fightersData.mjs';
import {
  SAGA_ARCS,
  SAGA_NODES,
  getSagaNode,
  isSagaNodeUnlocked,
  createTournamentBracket,
  advanceTournamentBracket,
} from '../sim/campaignData.mjs';
import {
  Z_CAPSULES,
  SHENRON_WISHES,
  loadProgression,
  saveProgression,
  grantDragonBall,
  canSummonShenron,
  applyShenronWish,
  buyCapsule,
  equipCapsule,
  computeCapsulePerks,
} from '../sim/progression.mjs';
import { DOJO_STEPS, COMBO_TRIALS, getComboTrial } from '../sim/dojoTrials.mjs';
import { getSkillTierLabel } from '../sim/dynamicDifficulty.mjs';
import { AAA_SVG_ICONS } from './aaa_ui_ux_studio_kit.mjs';
import { getActionGlyph } from '../input/gamepadManager.mjs';

export { loadProgression, saveProgression };

const AUDIO_SAVE_KEY = 'dbz_sparking_horizon_audio_v1';
export const COMFORT_SAVE_KEY = 'dbz_sparking_horizon_a11y_v1';

export const DEFAULT_COMFORT_SETTINGS = Object.freeze({
  colorblindMode: 'off', // 'off' | 'deuteranopia' | 'protanopia' | 'tritanopia'
  shakeScale: 1.0,       // 0.0 .. 1.0
  fovDeg: 64,            // 55 .. 78
  rumbleScale: 1.0,      // 0.0 .. 1.0
  flashReduction: false, // <= 3Hz flash/strobe cap
  fogRelief: false,      // Reduces dense volcanic/storm fog
  clashHoldAssist: false,// Hold instead of rapid mash during clashes
  freeLookMouse: false,  // Optional desktop free-look mouse toggle (never locks pointer in ?agent=1)
});

export function loadAudioSettings() {
  const defaults = { master: 0.85, music: 0.85, sfx: 0.90, voice: 0.95 };
  try {
    const raw = localStorage.getItem(AUDIO_SAVE_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      return {
        master: Number.isFinite(p.master) ? p.master : defaults.master,
        music: Number.isFinite(p.music) ? p.music : defaults.music,
        sfx: Number.isFinite(p.sfx) ? p.sfx : defaults.sfx,
        voice: Number.isFinite(p.voice) ? p.voice : defaults.voice,
      };
    }
  } catch (_) {}
  return defaults;
}

export function saveAudioSettings(cfg) {
  try {
    localStorage.setItem(AUDIO_SAVE_KEY, JSON.stringify(cfg));
  } catch (_) {}
}

export function loadComfortSettings() {
  const validCb = new Set(['off', 'deuteranopia', 'protanopia', 'tritanopia']);
  try {
    const raw = localStorage.getItem(COMFORT_SAVE_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      return {
        colorblindMode: validCb.has(p.colorblindMode) ? p.colorblindMode : DEFAULT_COMFORT_SETTINGS.colorblindMode,
        shakeScale: Number.isFinite(p.shakeScale) ? Math.max(0, Math.min(1, p.shakeScale)) : DEFAULT_COMFORT_SETTINGS.shakeScale,
        fovDeg: Number.isFinite(p.fovDeg) ? Math.max(55, Math.min(78, Math.round(p.fovDeg))) : DEFAULT_COMFORT_SETTINGS.fovDeg,
        rumbleScale: Number.isFinite(p.rumbleScale) ? Math.max(0, Math.min(1, p.rumbleScale)) : DEFAULT_COMFORT_SETTINGS.rumbleScale,
        flashReduction: Boolean(p.flashReduction),
        fogRelief: Boolean(p.fogRelief),
        clashHoldAssist: Boolean(p.clashHoldAssist),
        freeLookMouse: Boolean(p.freeLookMouse),
      };
    }
  } catch (_) {}
  return { ...DEFAULT_COMFORT_SETTINGS };
}

export function saveComfortSettings(cfg) {
  try {
    localStorage.setItem(COMFORT_SAVE_KEY, JSON.stringify(cfg));
  } catch (_) {}
}

function clampHudWords(text, maxWords = 6) {
  return String(text || '')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, maxWords)
    .join(' ');
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function shortFighterLabel(id) {
  const def = getFighterDef(id);
  const parts = def.name.split(/\s+/);
  return parts.length > 1 ? parts[parts.length - 1] : def.name;
}

export class DBZBattleHud {
  constructor({
    onStartSolo = () => {},
    onStartSaga = () => {},
    onStartTournament = () => {},
    onStartDojo = () => {},
    onPreviewFighter = () => {},
    onPreviewTeam = () => {},
    onShenronShowcase = () => {},
    onWishGranted = () => {},
    onComfortChange = () => {},
    onQuickMatch = () => {},
    onCreateRoom = () => {},
    onJoinRoom = () => {},
    onWebRtcOffer = () => {},
    onWebRtcAnswer = () => {},
    onSwitchZone = () => {},
    onCycleMood = () => {},
    onQualityChange = () => {},
    onVolumeChange = () => {},
    onAudioSettingsChange = () => {},
    onUiSound = () => {},
    onRestart = () => {},
    onReturnToTitle = () => {},
    onTouchInput = () => {},
    onUpgradePerk = () => {},
    onToggleLockOn = () => {},
    onSkipIntro = () => {},
  } = {}) {
    this.callbacks = {
      onStartSolo,
      onStartSaga,
      onStartTournament,
      onStartDojo,
      onPreviewFighter,
      onPreviewTeam,
      onShenronShowcase,
      onWishGranted,
      onComfortChange,
      onQuickMatch,
      onCreateRoom,
      onJoinRoom,
      onWebRtcOffer,
      onWebRtcAnswer,
      onSwitchZone,
      onCycleMood,
      onQualityChange,
      onVolumeChange,
      onAudioSettingsChange,
      onUiSound,
      onRestart,
      onReturnToTitle,
      onTouchInput,
      onUpgradePerk,
      onToggleLockOn,
      onSkipIntro,
    };

    this.isAgentMode =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('agent') === '1';

    this.selectedTab = 'versus'; // 'saga' | 'tournament' | 'versus' | 'online' | 'dojo' | 'shenron'
    this.selectedMode = 'solo';  // backward compat mirror
    this.isTag2v2 = false;
    this.selectedFighter0 = 'goku';
    this.selectedPartner0 = 'vegeta';
    this.selectedFighter1 = 'vegeta';
    this.selectedPartner1 = 'frieza';
    this.selectedZone = 'wasteland';
    this.selectedDiff = 'dynamic';
    this.selectedOnlineVariant = 'pvp_1v1'; // 'pvp_1v1' | 'pvp_2v2' | 'coop_boss'
    this.selectedSagaId = 'saga_1_1';
    this.selectedTrialId = COMBO_TRIALS[0]?.id || 'trial_goku';
    this.selectedCapsuleSlot = 0;
    this.selectedCapsuleCat = 'all';
    this.tournamentFighterId = 'goku';
    this.tournamentBracket = createTournamentBracket(this.tournamentFighterId, 4201);

    this.progression = loadProgression();
    this.audioSettings = loadAudioSettings();
    this.comfortSettings = loadComfortSettings();
    if (this.isAgentMode) {
      this.comfortSettings.freeLookMouse = false;
    }

    this.activeDevice = 'kbm';
    this.padStyle = 'xbox';
    this.inTagMatch = false;

    this.synth = {
      hover: () => this.callbacks.onUiSound('hover'),
      confirm: () => this.callbacks.onUiSound('confirm'),
      back: () => this.callbacks.onUiSound('back'),
    };
    this.showFpsOverlay = this.isAgentMode;

    this._lastPromptText = '';
    this._promptTimer = null;
    this._calloutTimer = null;
    this._banterTimer = null;
    this._introTimer = null;
    this._introActive = false;
    this._introOnComplete = null;
    this._backfillTimer = null;
    this._backfillSec = 0;
    this._clashActive = false;
    this._lastStocks = [1, 1];
    this._shenronActive = false;
    this._pauseTab = 'controls'; // 'controls' | 'comfort'

    this._injectFontsAndStyles();
    this._buildDom();
    this._applyComfortClasses();
    this.callbacks.onComfortChange({ ...this.comfortSettings });
  }

  _injectFontsAndStyles() {
    if (!document.getElementById('dbz-aaa-fonts')) {
      const link = document.createElement('link');
      link.id = 'dbz-aaa-fonts';
      link.rel = 'stylesheet';
      link.href = 'https://fonts.googleapis.com/css2?family=Chakra+Petch:ital,wght@0,600;0,700;1,700&family=Russo+One&display=swap';
      document.head.appendChild(link);
    }

    if (document.getElementById('dbz-aaa-hud-styles')) return;

    const style = document.createElement('style');
    style.id = 'dbz-aaa-hud-styles';
    style.textContent = `
      :root {
        --dbz-display: 'Russo One', 'Chakra Petch', sans-serif;
        --dbz-ui: 'Chakra Petch', sans-serif;
        --dbz-gold: #f59e0b;
        --dbz-gold-hi: #fde047;
        --dbz-cyan: #38bdf8;
        --dbz-dark: rgba(6, 10, 20, 0.86);
        --dbz-plate: polygon(14px 0%, 100% 0%, calc(100% - 14px) 100%, 0% 100%);
        --dbz-plate-sm: polygon(8px 0%, 100% 0%, calc(100% - 8px) 100%, 0% 100%);
        --dbz-hp-s3: linear-gradient(90deg, #16a34a 0%, #4ade80 68%, #dcfce7 100%);
        --dbz-hp-s2: linear-gradient(90deg, #d97706 0%, #fbbf24 68%, #fef3c7 100%);
        --dbz-hp-s1: linear-gradient(90deg, #b91c1c 0%, #ef4444 68%, #fecaca 100%);
        --dbz-hp-s3-bg: #14532d;
        --dbz-hp-s2-bg: #78350f;
        --dbz-hp-s1-bg: #450a0a;
        --dbz-ki-grad: linear-gradient(90deg, #0284c7 0%, #38bdf8 60%, #fef08a 100%);
        --dbz-sparking-grad: linear-gradient(90deg, #f59e0b 0%, #fde047 55%, #ffffff 100%);
        --dbz-danger: #ef4444;
        --dbz-recover: #60a5fa;
      }

      /* Colorblind High-Contrast Palette Overrides */
      [data-cb-mode="deuteranopia"] {
        --dbz-hp-s3: linear-gradient(90deg, #0284c7 0%, #38bdf8 70%, #e0f2fe 100%);
        --dbz-hp-s2: linear-gradient(90deg, #ca8a04 0%, #facc15 70%, #fef9c3 100%);
        --dbz-hp-s1: linear-gradient(90deg, #c2410c 0%, #fb923c 70%, #ffedd5 100%);
        --dbz-hp-s3-bg: #0c4a6e;
        --dbz-hp-s2-bg: #713f12;
        --dbz-hp-s1-bg: #431407;
        --dbz-ki-grad: linear-gradient(90deg, #4f46e5 0%, #a5b4fc 70%, #f8fafc 100%);
        --dbz-danger: #f97316;
      }
      [data-cb-mode="protanopia"] {
        --dbz-hp-s3: linear-gradient(90deg, #0369a1 0%, #38bdf8 70%, #e0f2fe 100%);
        --dbz-hp-s2: linear-gradient(90deg, #a16207 0%, #fde047 70%, #fefce8 100%);
        --dbz-hp-s1: linear-gradient(90deg, #7c3aed 0%, #c084fc 70%, #f3e8ff 100%);
        --dbz-hp-s3-bg: #0c4a6e;
        --dbz-hp-s2-bg: #713f12;
        --dbz-hp-s1-bg: #3b0764;
        --dbz-ki-grad: linear-gradient(90deg, #0d9488 0%, #5eead4 70%, #ffffff 100%);
        --dbz-danger: #c084fc;
      }
      [data-cb-mode="tritanopia"] {
        --dbz-hp-s3: linear-gradient(90deg, #0f766e 0%, #2dd4bf 70%, #ccfbf1 100%);
        --dbz-hp-s2: linear-gradient(90deg, #be185d 0%, #f472b6 70%, #fce7f3 100%);
        --dbz-hp-s1: linear-gradient(90deg, #b91c1c 0%, #f87171 70%, #fee2e2 100%);
        --dbz-hp-s3-bg: #134e4a;
        --dbz-hp-s2-bg: #831843;
        --dbz-hp-s1-bg: #450a0a;
        --dbz-ki-grad: linear-gradient(90deg, #0891b2 0%, #67e8f9 70%, #ffffff 100%);
        --dbz-danger: #f43f5e;
      }

      .dbz-cb-shape { display:none; align-items:center; justify-content:center; flex-shrink:0; opacity:0.95; }
      [data-cb-mode]:not([data-cb-mode="off"]) .dbz-cb-shape { display:inline-flex; }

      .dbz-root { position:fixed; inset:0; pointer-events:none; z-index:20; font-family:var(--dbz-ui); color:#f8fafc; user-select:none; }
      .dbz-reduce-flash *, .dbz-reduce-flash *::before, .dbz-reduce-flash *::after {
        animation-duration: 0.9s !important;
      }

      /* === TOP CORNER COMBAT GAUGES (<= 18% COVERAGE, 0 CENTER BLOCKAGE) === */
      .dbz-top-hud { position:fixed; top:12px; left:16px; right:16px; display:flex; justify-content:space-between; align-items:flex-start; gap:10px; }
      .dbz-corner-stack { display:flex; flex-direction:column; gap:5px; align-items:flex-start; }
      .dbz-corner-stack.right { align-items:flex-end; }

      .dbz-fighter-card {
        display:flex; align-items:center; gap:10px; padding:6px 13px 6px 9px;
        width:316px; max-width:36vw;
        background:linear-gradient(135deg, rgba(6,10,20,0.88), rgba(15,23,42,0.74));
        border-left:4px solid var(--dbz-gold);
        clip-path:var(--dbz-plate);
        box-shadow:0 6px 24px rgba(0,0,0,0.48);
        backdrop-filter:blur(8px);
      }
      .dbz-fighter-card.right {
        flex-direction:row-reverse; text-align:right;
        padding:6px 9px 6px 13px;
        border-left:none; border-right:4px solid var(--dbz-cyan);
      }
      .dbz-fighter-card.awakened {
        border-color:var(--dbz-gold-hi);
        box-shadow:0 0 20px rgba(251,191,36,0.44), 0 6px 24px rgba(0,0,0,0.52);
      }
      .dbz-fighter-card.sparking-active {
        border-color:#fef08a;
        box-shadow:0 0 26px rgba(250,204,21,0.72), 0 0 8px rgba(255,255,255,0.45);
      }

      .dbz-portrait-frame {
        position:relative; width:48px; height:48px; flex-shrink:0;
        clip-path:polygon(10% 0%, 100% 0%, 90% 100%, 0% 100%);
        background:linear-gradient(135deg, #f59e0b, #ea580c); padding:2px;
      }
      .dbz-fighter-card.right .dbz-portrait-frame { background:linear-gradient(135deg, #38bdf8, #818cf8); }
      .dbz-portrait { width:100%; height:100%; object-fit:cover; object-position:center 18%; display:block; background:#0b1120; clip-path:polygon(10% 0%, 100% 0%, 90% 100%, 0% 100%); }
      .dbz-bars { flex:1; min-width:0; }
      .dbz-name-row { display:flex; justify-content:space-between; align-items:center; gap:5px; margin-bottom:3px; }
      .dbz-fighter-card.right .dbz-name-row { flex-direction:row-reverse; }
      .dbz-name-left { display:flex; align-items:center; gap:5px; min-width:0; }
      .dbz-fighter-card.right .dbz-name-left { flex-direction:row-reverse; }
      .dbz-fname { font-family:var(--dbz-display); font-size:13px; letter-spacing:0.06em; text-transform:uppercase; color:#ffffff; text-shadow:0 2px 6px rgba(0,0,0,0.85); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .dbz-ssj-tag { display:none; padding:1px 6px; clip-path:var(--dbz-plate-sm); background:linear-gradient(90deg,#f59e0b,#fef08a); color:#090d16; font-size:9px; font-weight:800; letter-spacing:0.08em; }
      .dbz-hp-stocks { display:flex; align-items:center; gap:3px; }
      .dbz-hp-pip { width:7px; height:7px; transform:rotate(45deg); background:rgba(255,255,255,0.16); border:1px solid rgba(255,255,255,0.35); }
      .dbz-hp-pip.s3 { background:#4ade80; border-color:#dcfce7; box-shadow:0 0 6px rgba(74,222,128,0.7); }
      .dbz-hp-pip.s2 { background:#fbbf24; border-color:#fef3c7; box-shadow:0 0 6px rgba(251,191,36,0.7); }
      .dbz-hp-pip.s1 { background:#ef4444; border-color:#fecaca; box-shadow:0 0 6px rgba(239,68,68,0.7); }

      /* 3-Stock Color-Layered HP Bar */
      .dbz-hp-track {
        position:relative; height:12px; background:rgba(15,23,42,0.9);
        transform:skewX(-12deg); overflow:hidden; margin-bottom:4px;
        border:1px solid rgba(255,255,255,0.2);
      }
      .dbz-hp-underlay { position:absolute; inset:0; width:100%; background:transparent; }
      .dbz-hp-trail { position:absolute; inset:0; width:100%; background:#ffffff; transition:width 0.42s cubic-bezier(0.22,1,0.36,1); }
      .dbz-hp-fill { position:absolute; inset:0; width:100%; background:var(--dbz-hp-s3); transition:width 0.06s linear; }
      .dbz-hp-fill.stock-3 { background:var(--dbz-hp-s3); }
      .dbz-hp-fill.stock-2 { background:var(--dbz-hp-s2); }
      .dbz-hp-fill.stock-1 { background:var(--dbz-hp-s1); }

      /* Ki Bar + Sparking! Overdrive Flare */
      .dbz-ki-row { display:flex; align-items:center; gap:7px; }
      .dbz-fighter-card.right .dbz-ki-row { flex-direction:row-reverse; }
      .dbz-ki-track {
        flex:1; height:7px; background:rgba(15,23,42,0.88);
        transform:skewX(-12deg); overflow:hidden; position:relative;
        border:1px solid rgba(56,189,248,0.34);
      }
      .dbz-ki-track.sparking {
        border-color:#fde047;
        box-shadow:0 0 12px rgba(250,204,21,0.85), inset 0 0 6px rgba(255,255,255,0.5);
      }
      .dbz-ki-fill {
        position:absolute; inset:0; width:50%;
        background:var(--dbz-ki-grad);
        transition:width 0.06s linear;
      }
      .dbz-ki-fill.maxed { background:var(--dbz-sparking-grad); box-shadow:0 0 10px #fde047; }
      .dbz-ki-fill.sparking {
        background:linear-gradient(90deg, #f59e0b 0%, #fde047 45%, #ffffff 75%, #fbbf24 100%);
        animation: dbzSparkPulse 0.48s ease-in-out infinite alternate;
      }
      @keyframes dbzSparkPulse {
        from { filter:brightness(1.0); }
        to { filter:brightness(1.38); }
      }
      .dbz-stocks { display:flex; gap:3px; }
      .dbz-stock-pip {
        width:8px; height:8px; transform:rotate(45deg);
        background:rgba(255,255,255,0.12); border:1px solid rgba(251,191,36,0.45);
        transition:all 0.16s ease;
      }
      .dbz-stock-pip.on { background:var(--dbz-gold-hi); border-color:#ffffff; box-shadow:0 0 7px var(--dbz-gold); }

      /* Compact 2v2 Tag Partner Mini-Plate (Hidden in 1v1!) */
      .dbz-partner-plate {
        display:none; align-items:center; gap:7px; padding:4px 10px 4px 7px;
        width:186px; max-width:26vw;
        background:rgba(6,10,20,0.82); border-left:3px solid var(--dbz-cyan);
        clip-path:var(--dbz-plate-sm); backdrop-filter:blur(6px);
      }
      .dbz-corner-stack.right .dbz-partner-plate {
        flex-direction:row-reverse; padding:4px 7px 4px 10px;
        border-left:none; border-right:3px solid var(--dbz-gold);
      }
      .dbz-partner-avatar {
        position:relative; width:28px; height:28px; flex-shrink:0;
      }
      .dbz-partner-avatar img {
        width:28px; height:28px; object-fit:cover; object-position:center 18%;
        border-radius:50%; border:1.5px solid rgba(255,255,255,0.35); background:#0b1120; display:block;
      }
      .dbz-partner-ring {
        position:absolute; inset:-3px; width:34px; height:34px; transform:rotate(-90deg); pointer-events:none;
      }
      .dbz-partner-meta { flex:1; min-width:0; display:flex; flex-direction:column; gap:3px; }
      .dbz-partner-top { display:flex; align-items:center; justify-content:space-between; gap:4px; font-size:9px; font-weight:800; letter-spacing:0.06em; color:#cbd5e1; }
      .dbz-corner-stack.right .dbz-partner-top { flex-direction:row-reverse; }
      .dbz-partner-bar { position:relative; height:6px; background:rgba(15,23,42,0.9); transform:skewX(-10deg); overflow:hidden; border:1px solid rgba(255,255,255,0.16); }
      .dbz-partner-rec { position:absolute; inset:0; background:var(--dbz-recover); opacity:0.65; transition:width 0.14s linear; }
      .dbz-partner-hp { position:absolute; inset:0; background:var(--dbz-hp-s3); transition:width 0.1s linear; }
      .dbz-partner-key { color:var(--dbz-gold-hi); font-family:var(--dbz-display); font-size:9px; }

      /* Center-Top Compact Pills */
      .dbz-fly-pill {
        position:fixed; top:12px; left:50%; transform:translateX(-50%);
        padding:4px 12px; clip-path:var(--dbz-plate-sm);
        background:rgba(6,10,20,0.80); border:1px solid rgba(251,191,36,0.55);
        font-family:var(--dbz-display); font-size:10px; letter-spacing:0.09em; color:var(--dbz-gold-hi);
        pointer-events:auto; cursor:pointer; text-transform:uppercase;
        transition:all 0.14s ease; backdrop-filter:blur(6px);
      }
      .dbz-fly-pill:hover { filter:brightness(1.18); }
      .dbz-fly-pill.free { border-color:var(--dbz-cyan); color:#7dd3fc; box-shadow:0 0 12px rgba(56,189,248,0.35); }

      .dbz-dojo-pill {
        display:none; position:fixed; top:40px; left:50%; transform:translateX(-50%);
        padding:4px 14px; clip-path:var(--dbz-plate-sm);
        background:rgba(6,10,20,0.88); border:1px solid #38bdf8;
        font-family:var(--dbz-display); font-size:11px; letter-spacing:0.08em; color:#e0f2fe;
        text-transform:uppercase; pointer-events:none; backdrop-filter:blur(6px);
        align-items:center; gap:7px;
      }
      .dbz-dojo-pill.done { border-color:#4ade80; color:#bbf7d0; }

      .dbz-fps-badge {
        position:fixed; top:68px; left:50%; transform:translateX(-50%);
        padding:2px 10px; clip-path:var(--dbz-plate-sm);
        background:rgba(6,10,20,0.72); border:1px solid rgba(56,189,248,0.35);
        font-size:10px; font-weight:700; letter-spacing:0.08em; color:#7dd3fc;
        display:none; pointer-events:auto; cursor:pointer;
      }

      .dbz-free-crosshair {
        position:fixed; left:50%; top:50%; width:28px; height:28px;
        margin:-14px 0 0 -14px; pointer-events:none; display:none;
        color:rgba(125,211,252,0.78); filter:drop-shadow(0 0 5px rgba(56,189,248,0.85));
      }

      /* === BOTTOM-RIGHT SLEEK SVG VECTOR ABILITY HOTBAR === */
      .dbz-skill-dock {
        position:fixed; bottom:16px; right:18px; display:flex; gap:7px; align-items:flex-end;
      }
      .dbz-skill-slot {
        position:relative; width:44px; height:44px;
        display:flex; align-items:center; justify-content:center;
        background:rgba(6,10,20,0.84); border:1px solid rgba(255,255,255,0.22);
        clip-path:polygon(7px 0%, 100% 0%, calc(100% - 7px) 100%, 0% 100%);
        color:#e2e8f0; transition:transform 0.14s ease, border-color 0.14s ease, color 0.14s ease;
        backdrop-filter:blur(6px);
      }
      .dbz-skill-slot.ready { border-color:var(--dbz-gold); color:var(--dbz-gold-hi); box-shadow:0 0 12px rgba(245,158,11,0.35); }
      .dbz-skill-slot.cyan.ready { border-color:var(--dbz-cyan); color:#7dd3fc; box-shadow:0 0 12px rgba(56,189,248,0.35); }
      .dbz-skill-slot.tag-only { display:none; }
      .dbz-skill-key {
        position:absolute; top:2px; left:5px; font-size:8px; font-weight:800;
        color:var(--dbz-gold-hi); letter-spacing:0.03em; opacity:0.95;
      }

      /* === VOICE BANTER PILL & SAGA RIVAL INTRO LOWER-THIRD === */
      .dbz-banter-pill {
        display:none; position:fixed; bottom:18px; left:18px;
        align-items:center; gap:8px; padding:5px 12px 5px 6px;
        max-width:300px; background:rgba(6,10,20,0.88);
        border-left:3px solid var(--dbz-gold); clip-path:var(--dbz-plate-sm);
        backdrop-filter:blur(8px); pointer-events:none;
      }
      .dbz-banter-pill img { width:28px; height:28px; object-fit:cover; object-position:center 18%; clip-path:polygon(10% 0%, 100% 0%, 90% 100%, 0% 100%); }
      .dbz-banter-text { font-size:11px; font-weight:700; color:#f8fafc; letter-spacing:0.04em; text-transform:uppercase; }

      .dbz-saga-intro {
        display:none; position:fixed; bottom:24px; left:50%; transform:translateX(-50%);
        width:min(620px, 92vw); padding:12px 18px;
        background:linear-gradient(135deg, rgba(6,10,20,0.94), rgba(15,23,42,0.86));
        border-top:2px solid var(--dbz-gold-hi); border-left:4px solid var(--dbz-cyan);
        clip-path:var(--dbz-plate); pointer-events:auto; z-index:38;
        align-items:center; gap:14px; backdrop-filter:blur(10px);
      }
      .dbz-saga-intro img { width:54px; height:54px; object-fit:cover; object-position:center 18%; clip-path:polygon(10% 0%,100% 0%,90% 100%,0% 100%); flex-shrink:0; border:1px solid var(--dbz-gold); }
      .dbz-saga-intro-body { flex:1; min-width:0; }
      .dbz-saga-intro-speaker { font-family:var(--dbz-display); font-size:12px; letter-spacing:0.12em; color:var(--dbz-gold-hi); text-transform:uppercase; }
      .dbz-saga-intro-line { font-size:13px; font-weight:700; color:#f8fafc; margin-top:2px; }
      .dbz-saga-skip {
        cursor:pointer; padding:6px 12px; border:1px solid rgba(255,255,255,0.28);
        clip-path:var(--dbz-plate-sm); background:rgba(15,23,42,0.9); color:var(--dbz-cyan);
        font-family:var(--dbz-display); font-size:10px; letter-spacing:0.08em; flex-shrink:0;
      }

      /* === AUTO-FADING CONTEXTUAL PROMPT, CALLOUT & CLASH === */
      .dbz-context-prompt {
        position:fixed; bottom:22px; left:50%; transform:translateX(-50%);
        padding:6px 16px; clip-path:var(--dbz-plate);
        background:rgba(6,10,20,0.88); border-bottom:2px solid var(--dbz-gold);
        font-family:var(--dbz-display); font-size:13px; letter-spacing:0.1em; color:#ffffff;
        opacity:0; transition:opacity 0.2s ease, transform 0.2s ease;
        pointer-events:none; text-transform:uppercase;
      }
      .dbz-context-prompt.show { opacity:1; transform:translateX(-50%) translateY(-4px); }

      .dbz-callout {
        position:fixed; top:16%; left:50%; transform:translateX(-50%) skewX(-9deg);
        width:90vw; max-width:680px; text-align:center;
        font-family:var(--dbz-display); font-size:28px; letter-spacing:0.1em;
        color:var(--dbz-gold-hi); text-shadow:0 4px 20px rgba(0,0,0,0.95), 0 0 18px rgba(245,158,11,0.65);
        opacity:0; transition:opacity 0.18s ease; text-transform:uppercase; pointer-events:none;
      }
      .dbz-reticle {
        position:fixed; left:0; top:0; width:38px; height:38px;
        margin:-19px 0 0 -19px; pointer-events:none; display:none;
        color:rgba(253,224,71,0.88); filter:drop-shadow(0 0 6px rgba(245,158,11,0.75));
      }
      .dbz-clash-banner {
        position:fixed; bottom:82px; left:50%; transform:translateX(-50%);
        width:410px; max-width:90vw; padding:12px 20px;
        background:rgba(6,10,20,0.92); border-top:2px solid var(--dbz-gold-hi); border-bottom:2px solid var(--dbz-cyan);
        clip-path:var(--dbz-plate); display:none; flex-direction:column; align-items:center; gap:8px;
        pointer-events:auto; z-index:35; backdrop-filter:blur(10px);
      }
      .dbz-clash-title { font-family:var(--dbz-display); font-size:18px; letter-spacing:0.12em; color:var(--dbz-gold-hi); text-transform:uppercase; }
      .dbz-clash-track { width:100%; height:15px; transform:skewX(-12deg); background:#9333ea; overflow:hidden; border:1px solid rgba(255,255,255,0.45); position:relative; }
      .dbz-clash-fill { height:100%; width:50%; background:linear-gradient(90deg,#0284c7,#38bdf8,#ffffff); transition:width 0.05s linear; }
      .dbz-clash-marker { position:absolute; top:-2px; bottom:-2px; width:5px; background:#ffffff; left:50%; transform:translateX(-50%); box-shadow:0 0 12px #ffffff; }

      /* === LIVE-3D ASYMMETRIC LEFT-BLADE MODE HUB (~35% LEFT, >=65% OPEN 3D SHOWCASE!) === */
      .dbz-blade-backdrop {
        position:fixed; inset:0; z-index:45; pointer-events:none;
        background:linear-gradient(90deg, rgba(5,9,18,0.94) 0%, rgba(5,9,18,0.76) 35%, rgba(5,9,18,0.14) 58%, rgba(5,9,18,0.0) 100%);
        display:flex; align-items:stretch;
      }
      .dbz-blade {
        pointer-events:auto; width:clamp(380px, 34.5vw, 446px); max-width:94vw;
        padding:18px 20px 16px 22px;
        display:flex; flex-direction:column; gap:10px; overflow-y:auto;
        scrollbar-width:thin; scrollbar-color:rgba(245,158,11,0.5) transparent;
      }
      .dbz-logo-kicker { font-size:9px; font-weight:700; letter-spacing:0.24em; color:var(--dbz-cyan); text-transform:uppercase; }
      .dbz-logo-title {
        font-family:var(--dbz-display); font-size:26px; line-height:1.02; letter-spacing:0.04em;
        color:#ffffff; text-transform:uppercase; transform:skewX(-7deg);
        text-shadow:0 4px 18px rgba(0,0,0,0.85), 0 0 24px rgba(245,158,11,0.35);
      }
      .dbz-logo-title span { color:var(--dbz-gold-hi); }

      /* Header Stat + 7-Orb SVG Dragon Radar Strip */
      .dbz-header-meta { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; }
      .dbz-bp-strip { font-size:10px; font-weight:700; letter-spacing:0.08em; color:#cbd5e1; border-left:3px solid var(--dbz-gold); padding-left:8px; }
      .dbz-radar-strip {
        display:flex; align-items:center; gap:3px; padding:3px 7px;
        background:rgba(15,23,42,0.86); border:1px solid rgba(251,191,36,0.35);
        clip-path:var(--dbz-plate-sm); cursor:pointer;
      }
      .dbz-radar-orb { width:16px; height:16px; display:inline-flex; align-items:center; justify-content:center; color:rgba(148,163,184,0.32); transition:transform 0.15s ease, color 0.15s ease; }
      .dbz-radar-orb.lit { color:#fbbf24; filter:drop-shadow(0 0 5px rgba(251,191,36,0.85)); }
      .dbz-radar-orb svg { width:15px; height:15px; }

      /* 6-Tab Mode Hub Navigation (3x2 grid) */
      .dbz-tabs-6 { display:grid; grid-template-columns:repeat(3,1fr); gap:5px; }
      .dbz-tab {
        display:inline-flex; align-items:center; justify-content:center; gap:5px;
        padding:7px 6px; border:none; clip-path:var(--dbz-plate-sm);
        background:rgba(15,23,42,0.84); color:#cbd5e1;
        font-family:var(--dbz-ui); font-weight:700; font-size:10px; letter-spacing:0.08em;
        text-transform:uppercase; cursor:pointer; transition:all 0.14s ease;
      }
      .dbz-tab svg { width:13px; height:13px; flex-shrink:0; }
      .dbz-tab:hover { background:rgba(30,41,59,0.96); color:#ffffff; transform:translateY(-1px); }
      .dbz-tab.active { background:linear-gradient(135deg,#f59e0b,#ea580c); color:#090d16; font-weight:800; }

      .dbz-sec-label { font-size:9px; font-weight:800; letter-spacing:0.16em; color:#94a3b8; text-transform:uppercase; margin:2px 0 4px; display:flex; align-items:center; justify-content:space-between; }
      .dbz-grid-6 { display:grid; grid-template-columns:repeat(3,1fr); gap:6px; margin-bottom:6px; }
      .dbz-pick {
        display:flex; flex-direction:column; align-items:center; gap:3px; padding:4px;
        clip-path:polygon(7px 0%, 100% 0%, calc(100% - 7px) 100%, 0% 100%);
        border:none; background:rgba(15,23,42,0.84); cursor:pointer; color:#e2e8f0;
        font-family:var(--dbz-ui); font-size:9px; font-weight:700; letter-spacing:0.05em;
        transition:all 0.14s ease; outline:2px solid transparent; position:relative;
      }
      .dbz-pick:hover { background:rgba(30,41,59,0.96); transform:translateY(-1px); }
      .dbz-pick.active { background:linear-gradient(180deg, rgba(245,158,11,0.34), rgba(15,23,42,0.96)); color:var(--dbz-gold-hi); outline:2px solid var(--dbz-gold-hi); }
      .dbz-pick.partner { outline:2px solid var(--dbz-cyan); color:#7dd3fc; }
      .dbz-pick img { width:48px; height:48px; object-fit:cover; object-position:center 18%; clip-path:polygon(8% 0%, 100% 0%, 92% 100%, 0% 100%); }
      .dbz-pick-tag { position:absolute; top:2px; right:5px; font-size:8px; font-weight:800; padding:0 4px; background:#090d16; color:var(--dbz-gold-hi); }

      .dbz-zone-grid { display:grid; grid-template-columns:repeat(2,1fr); gap:5px; margin-bottom:6px; }
      .dbz-zone-btn {
        padding:6px 8px; border:none; clip-path:var(--dbz-plate-sm);
        background:rgba(15,23,42,0.84); color:#cbd5e1; text-align:left;
        font-family:var(--dbz-ui); font-size:9px; font-weight:700; letter-spacing:0.05em;
        cursor:pointer; display:flex; align-items:center; justify-content:space-between; gap:4px;
      }
      .dbz-zone-btn.active { background:linear-gradient(135deg, rgba(245,158,11,0.28), rgba(15,23,42,0.96)); color:var(--dbz-gold-hi); border-left:3px solid var(--dbz-gold-hi); }
      .dbz-zone-pill { font-size:8px; padding:1px 4px; background:rgba(56,189,248,0.2); color:#7dd3fc; }

      .dbz-pane { display:none; flex-direction:column; gap:8px; }
      .dbz-pane.active { display:flex; }

      .dbz-card {
        padding:8px 11px; background:rgba(15,23,42,0.86); border-left:3px solid rgba(255,255,255,0.24);
        clip-path:var(--dbz-plate-sm); display:flex; flex-direction:column; gap:4px;
      }
      .dbz-card.gold { border-left-color:var(--dbz-gold-hi); }
      .dbz-card.cyan { border-left-color:var(--dbz-cyan); }
      .dbz-card.whatif { border-left-color:#c084fc; background:linear-gradient(135deg, rgba(88,28,135,0.34), rgba(15,23,42,0.9)); }
      .dbz-card.clickable { cursor:pointer; transition:transform 0.12s ease, background 0.12s ease; }
      .dbz-card.clickable:hover { transform:translateX(3px); background:rgba(30,41,59,0.94); }
      .dbz-card.selected { outline:1.5px solid var(--dbz-gold-hi); }
      .dbz-card.locked { opacity:0.54; }

      .dbz-row { display:flex; align-items:center; justify-content:space-between; gap:6px; }
      .dbz-badge { display:inline-flex; align-items:center; gap:3px; padding:2px 6px; font-size:8px; font-weight:800; letter-spacing:0.08em; text-transform:uppercase; background:rgba(30,41,59,0.9); color:#cbd5e1; clip-path:var(--dbz-plate-sm); }
      .dbz-badge.gold { background:rgba(245,158,11,0.24); color:var(--dbz-gold-hi); }
      .dbz-badge.green { background:rgba(34,197,94,0.22); color:#86efac; }
      .dbz-badge.purple { background:rgba(168,85,247,0.28); color:#e9d5ff; }
      .dbz-badge.cyan { background:rgba(56,189,248,0.22); color:#7dd3fc; }

      /* Tournament Bracket */
      .dbz-bracket { display:grid; grid-template-columns:1.15fr 1fr 0.9fr; gap:6px; align-items:center; }
      .dbz-br-col { display:flex; flex-direction:column; gap:6px; }
      .dbz-br-match { padding:4px 6px; background:rgba(15,23,42,0.88); border-left:2px solid rgba(148,163,184,0.35); clip-path:var(--dbz-plate-sm); font-size:9px; font-weight:700; }
      .dbz-br-match.player-match { border-left-color:var(--dbz-gold-hi); }
      .dbz-br-slot { display:flex; justify-content:space-between; color:#cbd5e1; padding:1px 0; }
      .dbz-br-slot.me { color:var(--dbz-gold-hi); }
      .dbz-br-slot.won { color:#86efac; }

      /* Shenron 7-Orb Altar & Capsule Deck */
      .dbz-shenron-orbs { display:grid; grid-template-columns:repeat(7,1fr); gap:4px; padding:6px; background:rgba(9,13,24,0.9); clip-path:var(--dbz-plate-sm); }
      .dbz-orb-cell { display:flex; flex-direction:column; align-items:center; gap:1px; font-size:8px; font-weight:800; color:#64748b; }
      .dbz-orb-cell.lit { color:#fde047; }
      .dbz-orb-cell.lit svg { color:#f59e0b; filter:drop-shadow(0 0 6px rgba(251,191,36,0.9)); }
      .dbz-deck-slots { display:grid; grid-template-columns:repeat(3,1fr); gap:5px; }
      .dbz-deck-slot {
        padding:6px; background:rgba(15,23,42,0.9); border:1px solid rgba(255,255,255,0.2);
        clip-path:var(--dbz-plate-sm); cursor:pointer; text-align:left; color:#e2e8f0;
        font-family:var(--dbz-ui); font-size:9px; font-weight:700;
      }
      .dbz-deck-slot.active { border-color:var(--dbz-gold-hi); background:rgba(245,158,11,0.18); color:var(--dbz-gold-hi); }
      .dbz-scroll-list { display:flex; flex-direction:column; gap:5px; max-height:190px; overflow-y:auto; padding-right:2px; }

      .dbz-btn {
        cursor:pointer; padding:10px 18px; border:none; clip-path:var(--dbz-plate);
        background:linear-gradient(135deg,#f59e0b 0%,#ea580c 100%); color:#090d16;
        font-family:var(--dbz-display); font-size:13px; letter-spacing:0.1em; text-transform:uppercase;
        transition:transform 0.14s ease, filter 0.14s ease; display:inline-flex; align-items:center; justify-content:center; gap:7px;
      }
      .dbz-btn:hover:not(:disabled) { transform:translateX(3px); filter:brightness(1.12); }
      .dbz-btn:disabled { opacity:0.42; cursor:not-allowed; }
      .dbz-btn.sec {
        background:rgba(15,23,42,0.92); color:#e2e8f0; border-left:3px solid var(--dbz-cyan);
        font-family:var(--dbz-ui); font-weight:700; font-size:11px; padding:8px 12px;
      }
      .dbz-btn.sec:hover:not(:disabled) { background:rgba(30,41,59,0.96); color:#ffffff; }
      .dbz-input, .dbz-textarea {
        padding:7px 10px; border:1px solid rgba(56,189,248,0.45); clip-path:var(--dbz-plate-sm);
        background:rgba(8,14,28,0.92); color:#f8fafc; font-family:var(--dbz-ui);
        font-size:11px; font-weight:700; letter-spacing:0.06em; outline:none;
      }
      .dbz-input { font-family:var(--dbz-display); width:110px; text-transform:uppercase; }
      .dbz-textarea { width:100%; min-height:46px; resize:vertical; box-sizing:border-box; font-size:10px; font-family:monospace; }
      .dbz-select {
        padding:5px 9px; border:1px solid rgba(255,255,255,0.2); clip-path:var(--dbz-plate-sm);
        background:rgba(15,23,42,0.94); color:#f8fafc; font-family:var(--dbz-ui); font-size:10px; font-weight:700;
      }

      /* === TOUCH PAD (390x844 MOBILE ONLY) === */
      .dbz-touch-pad { display:none; position:fixed; inset:0; pointer-events:none; z-index:30; }
      .dbz-touch-left { position:fixed; bottom:16px; left:12px; display:grid; grid-template-columns:repeat(3,44px); gap:5px; pointer-events:auto; }
      .dbz-touch-right { position:fixed; bottom:16px; right:12px; display:grid; grid-template-columns:repeat(3,48px); gap:5px; pointer-events:auto; }
      .dbz-tbtn { height:42px; clip-path:var(--dbz-plate-sm); border:1px solid rgba(255,255,255,0.24); background:rgba(6,10,20,0.82); color:#f8fafc; font-family:var(--dbz-ui); font-size:10px; font-weight:800; cursor:pointer; }
      .dbz-tbtn.gold { border-color:var(--dbz-gold); color:var(--dbz-gold-hi); }
      .dbz-tbtn.cyan { border-color:var(--dbz-cyan); color:#7dd3fc; }
      .dbz-tbtn.tag-only { display:none; }

      /* === PAUSE / ACCESSIBILITY & COMFORT BLADE === */
      #dbz-settings-blade {
        z-index:55;
        background:linear-gradient(90deg, rgba(5,9,18,0.96) 0%, rgba(5,9,18,0.90) 48%, rgba(5,9,18,0.52) 100%);
        backdrop-filter:blur(6px);
      }
      .dbz-ctrl-table { display:grid; grid-template-columns:1fr; gap:4px; font-size:10px; color:#cbd5e1; margin:4px 0 8px; }
      .dbz-ctrl-row { display:grid; grid-template-columns:1.25fr 0.9fr 0.85fr; gap:6px; padding:3px 6px; background:rgba(15,23,42,0.72); align-items:center; }
      .dbz-ctrl-head { font-weight:800; color:#94a3b8; font-size:9px; letter-spacing:0.1em; background:transparent; }
      .dbz-ctrl-key { color:var(--dbz-gold-hi); font-weight:800; }
      .dbz-ctrl-pad { color:#7dd3fc; font-weight:800; }
      .dbz-slider-row { display:flex; align-items:center; justify-content:space-between; gap:8px; font-size:10px; font-weight:700; color:#cbd5e1; }
      .dbz-toggle-row { display:flex; align-items:center; justify-content:space-between; gap:8px; font-size:10px; font-weight:700; color:#cbd5e1; cursor:pointer; padding:3px 0; }

      /* === POST-MATCH KO OVERLAY === */
      .dbz-ko-overlay {
        position:fixed; inset:0; z-index:42; display:none; align-items:flex-end; justify-content:center;
        padding:0 18px 34px; pointer-events:none;
        background:linear-gradient(180deg, rgba(5,9,18,0.0) 35%, rgba(5,9,18,0.78) 100%);
      }
      .dbz-ko-card {
        pointer-events:auto; width:560px; max-width:94vw; padding:20px 26px 18px;
        background:linear-gradient(135deg, rgba(7,12,24,0.94), rgba(15,23,42,0.88));
        border-top:3px solid var(--dbz-gold-hi); border-left:4px solid var(--dbz-gold);
        clip-path:var(--dbz-plate); box-shadow:0 16px 42px rgba(0,0,0,0.72);
        backdrop-filter:blur(10px); display:flex; flex-direction:column; gap:12px;
      }
      .dbz-ko-card.defeat { border-top-color:#f97316; border-left-color:#ef4444; }
      .dbz-ko-header { display:flex; align-items:baseline; justify-content:space-between; gap:12px; flex-wrap:wrap; }
      .dbz-ko-title { font-family:var(--dbz-display); font-size:28px; letter-spacing:0.08em; text-transform:uppercase; color:var(--dbz-gold-hi); transform:skewX(-7deg); }
      .dbz-ko-card.defeat .dbz-ko-title { color:#fca5a5; }
      .dbz-ko-sub { font-size:12px; font-weight:700; letter-spacing:0.14em; color:#cbd5e1; text-transform:uppercase; }
      .dbz-ko-stats { display:flex; flex-wrap:wrap; gap:7px; }
      .dbz-ko-pill { padding:4px 10px; clip-path:var(--dbz-plate-sm); background:rgba(30,41,59,0.78); border-left:2px solid var(--dbz-cyan); font-size:10px; font-weight:700; letter-spacing:0.08em; color:#e2e8f0; text-transform:uppercase; }
      .dbz-ko-pill.gold { border-left-color:var(--dbz-gold-hi); color:var(--dbz-gold-hi); }
      .dbz-ko-actions { display:flex; gap:8px; flex-wrap:wrap; margin-top:2px; }
      .dbz-ko-actions .dbz-btn { flex:1; min-width:120px; padding:10px 14px; font-size:12px; }

      .dbz-mobile-menu-btn {
        display:none; position:fixed; top:12px; left:50%; transform:translateX(-50%); z-index:34;
        pointer-events:auto; cursor:pointer; padding:4px 12px; border:1px solid rgba(251,191,36,0.55);
        clip-path:var(--dbz-plate-sm); background:rgba(6,10,20,0.84); color:var(--dbz-gold-hi);
        font-family:var(--dbz-display); font-size:10px; letter-spacing:0.12em; text-transform:uppercase;
      }

      @media (max-width: 760px) {
        .dbz-top-hud { top:8px; left:8px; right:8px; gap:6px; }
        .dbz-fighter-card { width:calc(48vw - 4px); max-width:calc(48vw - 4px); padding:5px 7px; gap:6px; }
        .dbz-fighter-card.right { padding:5px 7px; }
        .dbz-portrait-frame { width:34px; height:34px; }
        .dbz-fname { font-size:10px; }
        .dbz-partner-plate { width:44vw; max-width:44vw; }
        .dbz-skill-dock { display:none; }
        .dbz-fly-pill { display:none !important; }
        .dbz-fps-badge { display:none !important; }
        .dbz-touch-pad { display:block; }
        .dbz-mobile-menu-btn { display:block; top:64px; padding:3px 12px; font-size:10px; }
        .dbz-callout { top:16%; font-size:20px; }
        .dbz-context-prompt { bottom:126px; font-size:11px; padding:5px 14px; }
        .dbz-banter-pill { bottom:126px; left:10px; max-width:70vw; }
        .dbz-ko-overlay { padding:0 10px 24px; }
        .dbz-ko-card { padding:16px 16px 14px; }
        .dbz-ko-title { font-size:22px; }
        #dbz-settings-blade .dbz-blade { padding-top:70px; }
      }
    `;
    document.head.appendChild(style);
  }

  _buildDom() {
    this.root = document.createElement('div');
    this.root.className = 'dbz-root';
    this.root.innerHTML = `
      <div class="dbz-top-hud" id="dbz-top-hud">
        <div class="dbz-corner-stack">
          <div class="dbz-fighter-card" id="dbz-p0-card">
            <div class="dbz-portrait-frame">
              <img class="dbz-portrait" id="dbz-p0-img" src="./assets/ui/portrait_goku.png" alt="Player" />
            </div>
            <div class="dbz-bars">
              <div class="dbz-name-row">
                <div class="dbz-name-left">
                  <span class="dbz-cb-shape" style="color:#4ade80;">${AAA_SVG_ICONS.shapeDiamond}</span>
                  <span class="dbz-fname" id="dbz-p0-name">GOKU</span>
                  <span class="dbz-ssj-tag" id="dbz-p0-ssj">SSJ</span>
                </div>
                <div class="dbz-hp-stocks" id="dbz-p0-hp-stocks"></div>
              </div>
              <div class="dbz-hp-track">
                <div class="dbz-hp-underlay" id="dbz-p0-hp-under"></div>
                <div class="dbz-hp-trail" id="dbz-p0-hp-trail"></div>
                <div class="dbz-hp-fill stock-3" id="dbz-p0-hp-fill"></div>
              </div>
              <div class="dbz-ki-row">
                <span class="dbz-cb-shape" style="color:#38bdf8;">${AAA_SVG_ICONS.shapeBolt}</span>
                <div class="dbz-ki-track" id="dbz-p0-ki-track"><div class="dbz-ki-fill" id="dbz-p0-ki"></div></div>
                <div class="dbz-stocks" id="dbz-p0-stocks"></div>
              </div>
            </div>
          </div>

          <div class="dbz-partner-plate" id="dbz-p0-partner">
            <div class="dbz-partner-avatar">
              <img id="dbz-p0-partner-img" src="./assets/ui/portrait_vegeta.png" alt="Partner" />
              <svg class="dbz-partner-ring" viewBox="0 0 36 36">
                <circle cx="18" cy="18" r="15.5" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="2.5"/>
                <circle id="dbz-p0-partner-ring" cx="18" cy="18" r="15.5" fill="none" stroke="#38bdf8" stroke-width="2.5" stroke-dasharray="97.4" stroke-dashoffset="0"/>
              </svg>
            </div>
            <div class="dbz-partner-meta">
              <div class="dbz-partner-top">
                <span id="dbz-p0-partner-name">VEGETA</span>
                <span class="dbz-partner-key" id="dbz-p0-partner-key">T</span>
              </div>
              <div class="dbz-partner-bar">
                <div class="dbz-partner-rec" id="dbz-p0-partner-rec" style="width:100%;"></div>
                <div class="dbz-partner-hp" id="dbz-p0-partner-hp" style="width:100%;"></div>
              </div>
            </div>
          </div>
        </div>

        <button class="dbz-fly-pill" id="dbz-fly-pill" type="button" title="Toggle Lock-On / Free-Fly (Tab)">[TAB] LOCK-ON</button>
        <div class="dbz-dojo-pill" id="dbz-dojo-pill">${AAA_SVG_ICONS.dojo}<span id="dbz-dojo-pill-txt"></span></div>
        <div class="dbz-fps-badge" id="dbz-fps-badge" title="Pause / Settings (Esc)">60 FPS</div>
        <button class="dbz-mobile-menu-btn" id="dbz-mobile-menu-btn" type="button">MENU</button>

        <div class="dbz-corner-stack right">
          <div class="dbz-fighter-card right" id="dbz-p1-card">
            <div class="dbz-portrait-frame">
              <img class="dbz-portrait" id="dbz-p1-img" src="./assets/ui/portrait_vegeta.png" alt="Rival" />
            </div>
            <div class="dbz-bars">
              <div class="dbz-name-row">
                <div class="dbz-name-left">
                  <span class="dbz-cb-shape" style="color:var(--dbz-danger);">${AAA_SVG_ICONS.shapeOctagon}</span>
                  <span class="dbz-fname" id="dbz-p1-name">VEGETA</span>
                  <span class="dbz-ssj-tag" id="dbz-p1-ssj">SSJ</span>
                </div>
                <div class="dbz-hp-stocks" id="dbz-p1-hp-stocks"></div>
              </div>
              <div class="dbz-hp-track">
                <div class="dbz-hp-underlay" id="dbz-p1-hp-under"></div>
                <div class="dbz-hp-trail" id="dbz-p1-hp-trail"></div>
                <div class="dbz-hp-fill stock-3" id="dbz-p1-hp-fill"></div>
              </div>
              <div class="dbz-ki-row">
                <span class="dbz-cb-shape" style="color:#38bdf8;">${AAA_SVG_ICONS.shapeBolt}</span>
                <div class="dbz-ki-track" id="dbz-p1-ki-track"><div class="dbz-ki-fill" id="dbz-p1-ki"></div></div>
                <div class="dbz-stocks" id="dbz-p1-stocks"></div>
              </div>
            </div>
          </div>

          <div class="dbz-partner-plate" id="dbz-p1-partner">
            <div class="dbz-partner-avatar">
              <img id="dbz-p1-partner-img" src="./assets/ui/portrait_frieza.png" alt="Rival Partner" />
              <svg class="dbz-partner-ring" viewBox="0 0 36 36">
                <circle cx="18" cy="18" r="15.5" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="2.5"/>
                <circle id="dbz-p1-partner-ring" cx="18" cy="18" r="15.5" fill="none" stroke="#f59e0b" stroke-width="2.5" stroke-dasharray="97.4" stroke-dashoffset="0"/>
              </svg>
            </div>
            <div class="dbz-partner-meta">
              <div class="dbz-partner-top">
                <span id="dbz-p1-partner-name">FRIEZA</span>
              </div>
              <div class="dbz-partner-bar">
                <div class="dbz-partner-rec" id="dbz-p1-partner-rec" style="width:100%;"></div>
                <div class="dbz-partner-hp" id="dbz-p1-partner-hp" style="width:100%;"></div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="dbz-callout" id="dbz-callout" style="display:none;"></div>
      <div class="dbz-reticle" id="dbz-reticle">${AAA_SVG_ICONS.reticle}</div>
      <div class="dbz-free-crosshair" id="dbz-free-crosshair">${AAA_SVG_ICONS.reticle}</div>
      <div class="dbz-context-prompt" id="dbz-context-prompt" style="display:none;"></div>

      <div class="dbz-banter-pill" id="dbz-banter-pill">
        <img id="dbz-banter-img" src="./assets/ui/portrait_goku.png" alt="" />
        <span class="dbz-banter-text" id="dbz-banter-text"></span>
      </div>

      <div class="dbz-saga-intro" id="dbz-saga-intro">
        <img id="dbz-intro-img" src="./assets/ui/portrait_vegeta.png" alt="" />
        <div class="dbz-saga-intro-body">
          <div class="dbz-saga-intro-speaker" id="dbz-intro-speaker">VEGETA</div>
          <div class="dbz-saga-intro-line" id="dbz-intro-line"></div>
        </div>
        <button class="dbz-saga-skip" id="dbz-intro-skip" type="button">SKIP [SPC]</button>
      </div>

      <div class="dbz-clash-banner" id="dbz-clash-banner">
        <div class="dbz-clash-title" id="dbz-clash-title">BEAM CLASH</div>
        <div class="dbz-clash-track">
          <div class="dbz-clash-fill" id="dbz-clash-fill"></div>
          <div class="dbz-clash-marker" id="dbz-clash-marker"></div>
        </div>
        <div style="display:flex;gap:10px;">
          <button class="dbz-btn" style="padding:7px 14px;font-size:11px;" id="dbz-clash-mash-btn">MASH [SPC]</button>
          <button class="dbz-btn sec" style="padding:7px 12px;font-size:10px;" id="dbz-clash-surge-btn">SURGE [E]</button>
        </div>
      </div>

      <div class="dbz-skill-dock" id="dbz-skill-dock">
        <div class="dbz-skill-slot" id="dbz-sk-strike" data-glyph="strike" title="Melee Rush (Tap) / Charged Heavy (Hold)">
          <span class="dbz-skill-key">LMB</span>${AAA_SVG_ICONS.strike}
        </div>
        <div class="dbz-skill-slot cyan" id="dbz-sk-shoot" data-glyph="shoot" title="Ki Shoot / Volley">
          <span class="dbz-skill-key">RMB</span><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="15" cy="12" r="4.5"/><path d="M3 12H10.5M5 8L10.5 10M5 16L10.5 14"/></svg>
        </div>
        <div class="dbz-skill-slot cyan" id="dbz-sk-special" data-glyph="special" title="Signature Special">
          <span class="dbz-skill-key">G</span>${AAA_SVG_ICONS.reticle}
        </div>
        <div class="dbz-skill-slot cyan" id="dbz-sk-beam" data-glyph="beam" title="Ultimate Super Beam / Meteor">
          <span class="dbz-skill-key">Q</span>${AAA_SVG_ICONS.beam}
        </div>
        <div class="dbz-skill-slot" id="dbz-sk-vanish" data-glyph="vanish" title="Guard / Z-Vanish / Super Perception">
          <span class="dbz-skill-key">F</span>${AAA_SVG_ICONS.guard}
        </div>
        <div class="dbz-skill-slot" id="dbz-sk-awaken" data-glyph="awaken" title="Super Saiyan / Awaken">
          <span class="dbz-skill-key">R</span>${AAA_SVG_ICONS.aura}
        </div>
        <div class="dbz-skill-slot cyan tag-only" id="dbz-sk-tag" data-glyph="tag" title="2v2 Tag-Switch">
          <span class="dbz-skill-key">T</span>${AAA_SVG_ICONS.tagSwitch}
        </div>
        <div class="dbz-skill-slot tag-only" id="dbz-sk-assist" data-glyph="assist" title="2v2 Tag Assist">
          <span class="dbz-skill-key">X</span>${AAA_SVG_ICONS.tagAssist}
        </div>
      </div>

      <div class="dbz-touch-pad" id="dbz-touch-pad">
        <div class="dbz-touch-left">
          <button class="dbz-tbtn" data-t="ascend">UP</button>
          <button class="dbz-tbtn" data-t="fwd">FWD</button>
          <button class="dbz-tbtn" data-t="dive">DIVE</button>
          <button class="dbz-tbtn" data-t="left">LEFT</button>
          <button class="dbz-tbtn" data-t="back">BACK</button>
          <button class="dbz-tbtn" data-t="right">RIGHT</button>
        </div>
        <div class="dbz-touch-right">
          <button class="dbz-tbtn gold" data-t="attack">RUSH</button>
          <button class="dbz-tbtn" data-t="special">SPEC</button>
          <button class="dbz-tbtn gold" data-t="beam">BEAM</button>
          <button class="dbz-tbtn" data-t="toggleFly">FLY</button>
          <button class="dbz-tbtn" data-t="charge">KI</button>
          <button class="dbz-tbtn gold" data-t="transform">AWKN</button>
          <button class="dbz-tbtn cyan tag-only" data-t="tag">TAG</button>
          <button class="dbz-tbtn cyan tag-only" data-t="assist">ASST</button>
          <button class="dbz-tbtn tag-only" data-t="guard">GRD</button>
        </div>
      </div>

      <div class="dbz-ko-overlay" id="dbz-ko-overlay">
        <div class="dbz-ko-card" id="dbz-ko-card">
          <div class="dbz-ko-header">
            <div class="dbz-ko-title" id="dbz-ko-title">VICTORY</div>
            <div class="dbz-ko-sub" id="dbz-ko-sub">GOKU WINS</div>
          </div>
          <div class="dbz-ko-stats" id="dbz-ko-stats"></div>
          <div class="dbz-ko-actions">
            <button class="dbz-btn" id="btn-ko-rematch" type="button">REMATCH [ENTER]</button>
            <button class="dbz-btn sec" id="btn-ko-arena" type="button">SWITCH ARENA</button>
            <button class="dbz-btn sec" id="btn-ko-title" type="button">MODE HUB</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(this.root);

    // === LIVE-3D ASYMMETRIC LEFT-BLADE 6-TAB MODE HUB ===
    this.lobby = document.createElement('div');
    this.lobby.className = 'dbz-blade-backdrop';
    this.lobby.id = 'dbz-lobby-overlay';
    this.lobby.innerHTML = `
      <div class="dbz-blade">
        <div>
          <div class="dbz-logo-kicker">3D AERIAL BATTLEGROUND</div>
          <div class="dbz-logo-title">DRAGON BALL Z<br/><span>SPARKING HORIZON</span></div>
        </div>

        <div class="dbz-header-meta">
          <div class="dbz-bp-strip" id="dbz-bp-readout">BP 9,001 · ZENI 1,500</div>
          <button class="dbz-radar-strip" id="dbz-radar-strip" type="button" title="Dragon Radar — Open Shenron Tab"></button>
        </div>

        <div class="dbz-tabs-6">
          <button class="dbz-tab" data-hub-tab="saga" id="tab-saga">${AAA_SVG_ICONS.aura}<span>SAGA</span></button>
          <button class="dbz-tab" data-hub-tab="tournament" id="tab-tournament">${AAA_SVG_ICONS.trophy}<span>TOURNEY</span></button>
          <button class="dbz-tab active" data-hub-tab="versus" id="tab-solo">${AAA_SVG_ICONS.strike}<span>VERSUS</span></button>
          <button class="dbz-tab" data-hub-tab="online" id="tab-online">${AAA_SVG_ICONS.gamepad}<span>ONLINE</span></button>
          <button class="dbz-tab" data-hub-tab="dojo" id="tab-dojo">${AAA_SVG_ICONS.dojo}<span>DOJO</span></button>
          <button class="dbz-tab" data-hub-tab="shenron" id="tab-capsules">${AAA_SVG_ICONS.shenron}<span>SHENRON</span></button>
        </div>

        <!-- 1. SAGA TAB -->
        <div class="dbz-pane" id="pane-saga">
          <div class="dbz-sec-label"><span>Z-SAGA CAMPAIGN (3 ARCS · 9 EPISODES)</span><span id="dbz-saga-progress">0/9</span></div>
          <div class="dbz-scroll-list" id="dbz-saga-list" style="max-height:245px;"></div>
          <div class="dbz-card gold" id="dbz-saga-detail"></div>
          <button class="dbz-btn" id="btn-enter-saga">ENTER EPISODE</button>
        </div>

        <!-- 2. TOURNAMENT TAB -->
        <div class="dbz-pane" id="pane-tournament">
          <div class="dbz-row">
            <span class="dbz-badge gold">${AAA_SVG_ICONS.trophy} WORLD TOURNAMENT RING</span>
            <span class="dbz-badge cyan">RING-OUT RULES</span>
          </div>
          <div class="dbz-row" style="gap:6px;">
            <select class="dbz-select" id="dbz-tourney-fighter" style="flex:1;" title="Tournament Fighter"></select>
            <button class="dbz-btn sec" id="btn-tourney-reset" style="padding:6px 10px;font-size:10px;">NEW BRACKET</button>
          </div>
          <div class="dbz-bracket" id="dbz-tourney-bracket"></div>
          <div class="dbz-card gold" id="dbz-tourney-summary"></div>
          <button class="dbz-btn" id="btn-enter-tourney">ENTER TOURNAMENT MATCH</button>
        </div>

        <!-- 3. VERSUS TAB -->
        <div class="dbz-pane active" id="pane-versus">
          <div class="dbz-row" style="gap:6px;">
            <button class="dbz-tab active" id="btn-vs-1v1" style="flex:1;">1v1 DUEL</button>
            <button class="dbz-tab" id="btn-vs-2v2" style="flex:1;">${AAA_SVG_ICONS.tagSwitch} 2v2 SQUAD TAG</button>
          </div>

          <div class="dbz-sec-label">
            <span id="dbz-vs-pick-label">LEAD WARRIOR</span>
            <span id="dbz-vs-slot-toggle" style="display:none;gap:4px;">
              <button class="dbz-badge gold" id="btn-pick-lead" type="button" style="border:none;cursor:pointer;">LEAD</button>
              <button class="dbz-badge" id="btn-pick-partner" type="button" style="border:none;cursor:pointer;">PARTNER</button>
            </span>
          </div>
          <div class="dbz-grid-6" id="grid-p0"></div>

          <div class="dbz-sec-label">BATTLEGROUND (5 ARENAS)</div>
          <div class="dbz-zone-grid" id="grid-zones"></div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
            <select class="dbz-select" id="dbz-rival-sel" title="Rival Lead"></select>
            <select class="dbz-select" id="dbz-diff-sel" title="CPU Difficulty / Mode">
              <option value="dynamic" selected>ADAPTIVE CPU</option>
              <option value="z_fighter">Z-FIGHTER</option>
              <option value="super_warrior">SUPER WARRIOR</option>
              <option value="sparking_master">SPARKING MASTER</option>
              <option value="free_roam">FREE ROAM</option>
            </select>
          </div>
          <div id="dbz-rival-partner-row" style="display:none;">
            <select class="dbz-select" id="dbz-rival-partner-sel" style="width:100%;" title="Rival Tag Partner"></select>
          </div>
          <button class="dbz-btn" id="btn-enter-solo">ENTER BATTLE</button>
        </div>

        <!-- 4. ONLINE TAB -->
        <div class="dbz-pane" id="pane-online">
          <div class="dbz-sec-label">ONLINE MODE</div>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:5px;">
            <button class="dbz-tab active" data-online-mode="pvp_1v1">1v1 PVP</button>
            <button class="dbz-tab" data-online-mode="pvp_2v2">2v2 TAG</button>
            <button class="dbz-tab" data-online-mode="coop_boss">2P RAID</button>
          </div>
          <div class="dbz-card cyan">
            <div class="dbz-row">
              <span style="font-size:10px;font-weight:800;color:var(--dbz-cyan);" id="dbz-online-status">ONLINE RELAY READY</span>
              <span class="dbz-badge gold" id="dbz-backfill-badge" style="display:none;">BOT IN 8S</span>
            </div>
            <div class="dbz-row" style="margin-top:2px;">
              <span style="font-family:var(--dbz-display);font-size:13px;color:var(--dbz-gold-hi);" id="dbz-room-code-display"></span>
              <button class="dbz-badge cyan" id="btn-copy-room" type="button" style="display:none;border:none;cursor:pointer;">COPY CODE</button>
            </div>
          </div>
          <button class="dbz-btn" id="btn-quick-match">QUICK MATCH (8S AUTO-FILL)</button>
          <div style="display:flex;gap:6px;align-items:center;">
            <button class="dbz-btn sec" style="flex:1;" id="btn-create-room">CREATE ROOM</button>
            <input class="dbz-input" id="input-room-code" placeholder="Z-1234" maxlength="8" />
            <button class="dbz-btn sec" id="btn-join-room">JOIN</button>
          </div>
          <button class="dbz-btn sec" id="btn-toggle-webrtc" style="justify-content:space-between;">
            <span>SERVERLESS WEBRTC P2P DRAWER</span><span>+</span>
          </button>
          <div id="dbz-webrtc-drawer" style="display:none;flex-direction:column;gap:6px;">
            <textarea class="dbz-textarea" id="dbz-webrtc-sdp" placeholder="Paste Offer or Answer JSON here..."></textarea>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
              <button class="dbz-btn sec" id="btn-webrtc-offer" style="font-size:10px;">CREATE OFFER</button>
              <button class="dbz-btn sec" id="btn-webrtc-answer" style="font-size:10px;">ACCEPT / ANSWER</button>
            </div>
          </div>
        </div>

        <!-- 5. DOJO TAB -->
        <div class="dbz-pane" id="pane-dojo">
          <div class="dbz-card gold">
            <div class="dbz-row">
              <span style="font-family:var(--dbz-display);font-size:13px;color:var(--dbz-gold-hi);">60-SECOND BOOTCAMP</span>
              <span class="dbz-badge green" id="dbz-dojo-count">0/5 DONE</span>
            </div>
            <div style="font-size:10px;color:#cbd5e1;">Flight, 5-Hit Rush, Z-Vanish, Sparking! Meteor &amp; 2v2 Tag</div>
            <div id="dbz-dojo-steps-preview" style="display:flex;flex-wrap:wrap;gap:4px;margin-top:3px;"></div>
            <button class="dbz-btn" id="btn-start-bootcamp" style="margin-top:4px;">LAUNCH 60S BOOTCAMP</button>
          </div>
          <div class="dbz-sec-label">CHARACTER COMBO TRIALS (6 WARRIORS)</div>
          <div class="dbz-scroll-list" id="dbz-trials-list" style="max-height:195px;"></div>
        </div>

        <!-- 6. SHENRON & Z-CAPSULE DECK TAB -->
        <div class="dbz-pane" id="pane-shenron">
          <div class="dbz-sec-label">
            <span>DRAGON BALLS ALTAR</span>
            <span id="dbz-db-count" style="color:var(--dbz-gold-hi);">0/7 COLLECTED</span>
          </div>
          <div class="dbz-shenron-orbs" id="dbz-shenron-orbs"></div>
          <div id="dbz-wishes-list" style="display:flex;flex-direction:column;gap:5px;"></div>

          <div class="dbz-sec-label" style="margin-top:4px;">
            <span>3-SLOT Z-CAPSULE DECK</span>
            <span style="color:var(--dbz-cyan);">12 CAPSULES</span>
          </div>
          <div class="dbz-deck-slots" id="dbz-deck-slots"></div>
          <div style="display:flex;gap:4px;">
            <button class="dbz-badge gold" data-cap-cat="all" style="border:none;cursor:pointer;">ALL</button>
            <button class="dbz-badge" data-cap-cat="offense" style="border:none;cursor:pointer;">OFFENSE</button>
            <button class="dbz-badge" data-cap-cat="ki" style="border:none;cursor:pointer;">KI</button>
            <button class="dbz-badge" data-cap-cat="defense" style="border:none;cursor:pointer;">DEFENSE</button>
            <button class="dbz-badge" data-cap-cat="tag" style="border:none;cursor:pointer;">TAG</button>
          </div>
          <div class="dbz-scroll-list" id="dbz-capsules-list" style="max-height:145px;"></div>
        </div>

        <div class="dbz-row" style="margin-top:auto;padding-top:4px;border-top:1px solid rgba(255,255,255,0.08);">
          <span style="font-size:9px;color:#64748b;letter-spacing:0.1em;">[ESC] CONTROLS &amp; ACCESSIBILITY</span>
          <button class="dbz-badge cyan" id="btn-hub-options" type="button" style="border:none;cursor:pointer;">OPTIONS</button>
        </div>
      </div>
    `;
    document.body.appendChild(this.lobby);

    // === ESC PAUSE, CONTROLS & ACCESSIBILITY / COMFORT BLADE ===
    this.settings = document.createElement('div');
    this.settings.id = 'dbz-settings-blade';
    this.settings.className = 'dbz-blade-backdrop';
    this.settings.style.display = 'none';
    this.settings.innerHTML = `
      <div class="dbz-blade">
        <div class="dbz-logo-title" style="font-size:22px;">PAUSED <span>&amp; OPTIONS</span></div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
          <button class="dbz-tab active" id="btn-pause-tab-controls">CONTROLS &amp; AUDIO</button>
          <button class="dbz-tab" id="btn-pause-tab-comfort">${AAA_SVG_ICONS.colorblindDanger} ACCESSIBILITY</button>
        </div>

        <div id="pane-pause-controls" style="display:flex;flex-direction:column;gap:8px;">
          <div class="dbz-sec-label">KB/M + GAMEPAD (XBOX / DUALSENSE)</div>
          <div class="dbz-ctrl-table">
            <div class="dbz-ctrl-row dbz-ctrl-head"><span>ACTION</span><span>KB / MOUSE</span><span>GAMEPAD</span></div>
            <div class="dbz-ctrl-row"><span>Move / Flight</span><span class="dbz-ctrl-key">WASD + SPC/CTRL</span><span class="dbz-ctrl-pad">L-Stick + A</span></div>
            <div class="dbz-ctrl-row"><span>Rush / Heavy</span><span class="dbz-ctrl-key">LMB Tap/Hold</span><span class="dbz-ctrl-pad">X / Square</span></div>
            <div class="dbz-ctrl-row"><span>Ki Shoot / Volley</span><span class="dbz-ctrl-key">RMB / L</span><span class="dbz-ctrl-pad">B / Circle</span></div>
            <div class="dbz-ctrl-row"><span>Special / Beam</span><span class="dbz-ctrl-key">G / Q</span><span class="dbz-ctrl-pad">Y / D-Down</span></div>
            <div class="dbz-ctrl-row"><span>Guard / Vanish</span><span class="dbz-ctrl-key">F (F+K Percept)</span><span class="dbz-ctrl-pad">LT / L2</span></div>
            <div class="dbz-ctrl-row"><span>Dragon Dash</span><span class="dbz-ctrl-key">Shift</span><span class="dbz-ctrl-pad">RT / R2</span></div>
            <div class="dbz-ctrl-row"><span>Ki Charge / Spark</span><span class="dbz-ctrl-key">Hold E</span><span class="dbz-ctrl-pad">D-Left/Right</span></div>
            <div class="dbz-ctrl-row"><span>Awaken / Lock-On</span><span class="dbz-ctrl-key">R / Tab</span><span class="dbz-ctrl-pad">D-Up/R3 / View</span></div>
            <div class="dbz-ctrl-row"><span>2v2 Tag / Assist</span><span class="dbz-ctrl-key">T / X</span><span class="dbz-ctrl-pad">LB / RB</span></div>
          </div>

          <div class="dbz-sec-label">GRAPHICS QUALITY</div>
          <select class="dbz-select" id="dbz-qual-sel" style="width:100%;">
            <option value="auto">Auto (60 FPS Governor)</option>
            <option value="ultra">Ultra (HiDPI + Bloom)</option>
            <option value="high">High</option>
            <option value="balanced">Balanced</option>
            <option value="performance">Performance</option>
          </select>

          <div class="dbz-sec-label">AUDIO MIXER</div>
          <div style="display:flex;flex-direction:column;gap:5px;">
            <label class="dbz-slider-row"><span>MASTER</span><input id="dbz-vol-rng" type="range" min="0" max="100" value="${Math.round(this.audioSettings.master * 100)}" style="flex:1;accent-color:#f59e0b;" /></label>
            <label class="dbz-slider-row"><span>MUSIC</span><input id="dbz-vol-music" type="range" min="0" max="100" value="${Math.round(this.audioSettings.music * 100)}" style="flex:1;accent-color:#38bdf8;" /></label>
            <label class="dbz-slider-row"><span>SFX &amp; VOICE</span><input id="dbz-vol-sfx" type="range" min="0" max="100" value="${Math.round(this.audioSettings.sfx * 100)}" style="flex:1;accent-color:#f59e0b;" /></label>
          </div>

          <label class="dbz-toggle-row">
            <span>SHOW FPS TELEMETRY</span>
            <input type="checkbox" id="dbz-fps-chk" ${this.showFpsOverlay ? 'checked' : ''} style="accent-color:#38bdf8;" />
          </label>
        </div>

        <div id="pane-pause-comfort" style="display:none;flex-direction:column;gap:8px;">
          <div class="dbz-sec-label">COLORBLIND PALETTE &amp; SVG SHAPE MARKERS</div>
          <select class="dbz-select" id="dbz-cb-sel" style="width:100%;">
            <option value="off">Off (Standard Anime Palette)</option>
            <option value="deuteranopia">Deuteranopia (Blue / Gold / Orange + Shapes)</option>
            <option value="protanopia">Protanopia (Cyan / Yellow / Violet + Shapes)</option>
            <option value="tritanopia">Tritanopia (Teal / Magenta / Crimson + Shapes)</option>
          </select>

          <div class="dbz-sec-label">MOTION, CAMERA &amp; HAPTIC COMFORT</div>
          <label class="dbz-slider-row">
            <span>SCREEN SHAKE <b id="dbz-lbl-shake">${Math.round(this.comfortSettings.shakeScale * 100)}%</b></span>
            <input id="dbz-rng-shake" type="range" min="0" max="100" value="${Math.round(this.comfortSettings.shakeScale * 100)}" style="width:140px;accent-color:#f59e0b;" />
          </label>
          <label class="dbz-slider-row">
            <span>CAMERA FOV <b id="dbz-lbl-fov">${this.comfortSettings.fovDeg} DEG</b></span>
            <input id="dbz-rng-fov" type="range" min="55" max="78" value="${this.comfortSettings.fovDeg}" style="width:140px;accent-color:#38bdf8;" />
          </label>
          <label class="dbz-slider-row">
            <span>HAPTIC RUMBLE <b id="dbz-lbl-rumble">${Math.round(this.comfortSettings.rumbleScale * 100)}%</b></span>
            <input id="dbz-rng-rumble" type="range" min="0" max="100" value="${Math.round(this.comfortSettings.rumbleScale * 100)}" style="width:140px;accent-color:#f59e0b;" />
          </label>

          <div class="dbz-sec-label">VISUAL &amp; INPUT ASSISTS</div>
          <label class="dbz-toggle-row">
            <span>FLASH / STROBE REDUCTION (&lt;= 3HZ CAP)</span>
            <input type="checkbox" id="dbz-chk-flash" ${this.comfortSettings.flashReduction ? 'checked' : ''} style="accent-color:#f59e0b;" />
          </label>
          <label class="dbz-toggle-row">
            <span>FOG / DARKNESS RELIEF</span>
            <input type="checkbox" id="dbz-chk-fog" ${this.comfortSettings.fogRelief ? 'checked' : ''} style="accent-color:#38bdf8;" />
          </label>
          <label class="dbz-toggle-row">
            <span>BEAM CLASH HOLD-ASSIST</span>
            <input type="checkbox" id="dbz-chk-clash-hold" ${this.comfortSettings.clashHoldAssist ? 'checked' : ''} style="accent-color:#f59e0b;" />
          </label>
          <label class="dbz-toggle-row">
            <span>DESKTOP FREE-LOOK MOUSE (OPTIONAL)</span>
            <input type="checkbox" id="dbz-chk-freelook" ${this.comfortSettings.freeLookMouse ? 'checked' : ''} ${this.isAgentMode ? 'disabled' : ''} style="accent-color:#38bdf8;" />
          </label>
        </div>

        <div style="display:flex;flex-direction:column;gap:7px;margin-top:auto;">
          <button class="dbz-btn" id="btn-settings-resume">RESUME</button>
          <div style="display:flex;gap:7px;">
            <button class="dbz-btn sec" style="flex:1;" id="btn-settings-restart">REMATCH</button>
            <button class="dbz-btn sec" style="flex:1;" id="btn-settings-lobby">MODE HUB</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(this.settings);

    this._pickingSlot = 'lead';
    this._populateSelectControls();
    this._populateFighterGrid();
    this._populateZoneGrid();
    this._renderHeaderAndRadar();
    this._renderSagaTab();
    this._renderTournamentTab();
    this._renderDojoTab();
    this._renderShenronTab();
    this._bindEvents();
    this._syncHudVisibility(false);
    this.setInputDevice(this.activeDevice, this.padStyle);
  }

  _populateSelectControls() {
    const rivalSel = this.lobby.querySelector('#dbz-rival-sel');
    const rivalPartnerSel = this.lobby.querySelector('#dbz-rival-partner-sel');
    const tourneySel = this.lobby.querySelector('#dbz-tourney-fighter');
    const opts = FIGHTER_IDS.map((id) => {
      const d = getFighterDef(id);
      return `<option value="${id}">${escapeHtml(d.name)}</option>`;
    }).join('');
    if (rivalSel) {
      rivalSel.innerHTML = FIGHTER_IDS.map((id) => `<option value="${id}" ${id === this.selectedFighter1 ? 'selected' : ''}>VS ${escapeHtml(getFighterDef(id).name)}</option>`).join('');
    }
    if (rivalPartnerSel) {
      rivalPartnerSel.innerHTML = FIGHTER_IDS.map((id) => `<option value="${id}" ${id === this.selectedPartner1 ? 'selected' : ''}>RIVAL PARTNER: ${escapeHtml(getFighterDef(id).name)}</option>`).join('');
    }
    if (tourneySel) {
      tourneySel.innerHTML = opts;
      tourneySel.value = this.tournamentFighterId;
    }
    const cbSel = this.settings.querySelector('#dbz-cb-sel');
    if (cbSel) cbSel.value = this.comfortSettings.colorblindMode;
  }

  _applyComfortClasses() {
    const cb = this.comfortSettings.colorblindMode || 'off';
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-cb-mode', cb);
    }
    this.root.classList.toggle('dbz-reduce-flash', Boolean(this.comfortSettings.flashReduction));
    this.lobby.classList.toggle('dbz-reduce-flash', Boolean(this.comfortSettings.flashReduction));
    const mashBtn = this.root.querySelector('#dbz-clash-mash-btn');
    if (mashBtn) {
      const g = getActionGlyph('ascend', this.activeDevice, this.padStyle);
      mashBtn.textContent = this.comfortSettings.clashHoldAssist ? `HOLD [${g}]` : `MASH [${g}]`;
    }
  }

  _syncHudVisibility(gameplayVisible) {
    const topHud = this.root.querySelector('#dbz-top-hud');
    const skillDock = this.root.querySelector('#dbz-skill-dock');
    const callout = this.root.querySelector('#dbz-callout');
    const prompt = this.root.querySelector('#dbz-context-prompt');
    const crosshair = this.root.querySelector('#dbz-free-crosshair');
    const banter = this.root.querySelector('#dbz-banter-pill');
    const dojoPill = this.root.querySelector('#dbz-dojo-pill');
    const disp = gameplayVisible ? '' : 'none';
    if (topHud) topHud.style.display = disp;
    if (skillDock) skillDock.style.display = disp;
    if (callout && !gameplayVisible) {
      callout.style.opacity = '0';
      callout.style.display = 'none';
    }
    if (prompt && !gameplayVisible) {
      prompt.classList.remove('show');
      prompt.style.display = 'none';
    }
    if (crosshair && !gameplayVisible) crosshair.style.display = 'none';
    if (banter && !gameplayVisible) banter.style.display = 'none';
    if (dojoPill && !gameplayVisible) dojoPill.style.display = 'none';
    if (!gameplayVisible) this.hideSagaIntro();
  }

  _renderHeaderAndRadar() {
    const p = this.progression;
    const cpuRank = getSkillTierLabel(p.playerSkill01);
    const bpEl = this.lobby.querySelector('#dbz-bp-readout');
    if (bpEl) {
      bpEl.textContent = `BP ${(p.battlePower || 9001).toLocaleString()} · ZENI ${(p.zeni || 0).toLocaleString()} · CPU ${cpuRank}`;
    }
    const radar = this.lobby.querySelector('#dbz-radar-strip');
    if (radar) {
      const owned = new Set(p.dragonBalls || []);
      let html = '';
      for (let star = 1; star <= 7; star++) {
        html += `<span class="dbz-radar-orb ${owned.has(star) ? 'lit' : ''}" title="${star}-Star Dragon Ball">${AAA_SVG_ICONS.dragonBall}</span>`;
      }
      radar.innerHTML = html;
    }
  }

  _populateFighterGrid() {
    const grid = this.lobby.querySelector('#grid-p0');
    if (!grid) return;
    grid.innerHTML = '';
    for (const id of FIGHTER_IDS) {
      const def = getFighterDef(id);
      const isLead = id === this.selectedFighter0;
      const isPartner = this.isTag2v2 && id === this.selectedPartner0;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `dbz-pick ${isLead ? 'active' : ''} ${isPartner && !isLead ? 'partner' : ''}`;
      btn.dataset.fid = id;
      const badge = isLead ? '<span class="dbz-pick-tag">P1</span>' : isPartner ? '<span class="dbz-pick-tag" style="color:#38bdf8;">TAG</span>' : '';
      btn.innerHTML = `${badge}<img src="${def.portraitPath}" alt="${escapeHtml(def.name)}" /><span>${escapeHtml(shortFighterLabel(id))}</span>`;
      btn.addEventListener('mouseenter', () => this.synth.hover());
      btn.addEventListener('click', () => {
        this.callbacks.onUiSound('select_fighter', { fighterId: id });
        if (this.isTag2v2 && this._pickingSlot === 'partner') {
          if (id === this.selectedFighter0) {
            this.selectedFighter0 = this.selectedPartner0;
          }
          this.selectedPartner0 = id;
        } else {
          if (this.isTag2v2 && id === this.selectedPartner0) {
            this.selectedPartner0 = this.selectedFighter0;
          }
          this.selectedFighter0 = id;
        }
        this._populateFighterGrid();
        this.callbacks.onPreviewFighter(this.selectedFighter0);
        this.callbacks.onPreviewTeam({
          team0: this.isTag2v2 ? [this.selectedFighter0, this.selectedPartner0] : [this.selectedFighter0],
          team1: this.isTag2v2 ? [this.selectedFighter1, this.selectedPartner1] : [this.selectedFighter1],
          zoneId: this.selectedZone,
        });
      });
      grid.appendChild(btn);
    }
  }

  _populateZoneGrid() {
    const grid = this.lobby.querySelector('#grid-zones');
    if (!grid) return;
    grid.innerHTML = '';
    for (const zId of ZONE_IDS) {
      const z = getZoneDef(zId);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `dbz-zone-btn ${zId === this.selectedZone ? 'active' : ''}`;
      btn.dataset.zone = zId;
      const tag = z.ringOutEnabled ? '<span class="dbz-zone-pill">RING-OUT</span>' : z.hazardsEnabled ? '<span class="dbz-zone-pill" style="color:#fca5a5;">LAVA</span>' : '';
      btn.innerHTML = `<span>${escapeHtml(z.name)}</span>${tag}`;
      btn.addEventListener('mouseenter', () => this.synth.hover());
      btn.addEventListener('click', () => {
        this.selectedZone = zId;
        this.callbacks.onUiSound('zone_switch', { zoneId: zId });
        this._populateZoneGrid();
        this.callbacks.onSwitchZone(zId);
      });
      grid.appendChild(btn);
    }
  }

  _renderSagaTab() {
    const list = this.lobby.querySelector('#dbz-saga-list');
    const detail = this.lobby.querySelector('#dbz-saga-detail');
    const progEl = this.lobby.querySelector('#dbz-saga-progress');
    if (!list || !detail) return;

    const completed = new Set(this.progression.completedSagaNodes || []);
    if (progEl) progEl.textContent = `${completed.size}/${SAGA_NODES.length} CLEAR`;

    list.innerHTML = '';
    for (const arc of SAGA_ARCS) {
      const arcHeader = document.createElement('div');
      arcHeader.className = 'dbz-sec-label';
      arcHeader.style.color = arc.accentHex;
      arcHeader.innerHTML = `<span>${escapeHtml(arc.title)}</span><span style="color:#94a3b8;">${escapeHtml(arc.subtitle)}</span>`;
      list.appendChild(arcHeader);

      for (const node of arc.nodes) {
        const unlocked = isSagaNodeUnlocked(node, this.progression);
        const isDone = completed.has(node.id);
        const isSel = node.id === this.selectedSagaId;
        const card = document.createElement('div');
        card.className = `dbz-card clickable ${node.isWhatIf ? 'whatif' : 'gold'} ${isSel ? 'selected' : ''} ${!unlocked ? 'locked' : ''}`;
        card.dataset.sagaId = node.id;
        const statusBadge = isDone
          ? `<span class="dbz-badge green">CLEAR</span>`
          : !unlocked
            ? `<span class="dbz-badge">LOCKED</span>`
            : node.isWhatIf
              ? `<span class="dbz-badge purple">WHAT-IF</span>`
              : `<span class="dbz-badge gold">PLAY</span>`;
        const dbBadge = node.rewards?.dragonBallStar
          ? `<span class="dbz-badge gold">${AAA_SVG_ICONS.dragonBall} ${node.rewards.dragonBallStar}-STAR</span>`
          : '';
        card.innerHTML = `
          <div class="dbz-row">
            <span style="font-family:var(--dbz-display);font-size:11px;color:${node.isWhatIf ? '#e9d5ff' : '#ffffff'};">${escapeHtml(node.title)}</span>
            <span style="display:flex;gap:4px;">${dbBadge}${statusBadge}</span>
          </div>
          <div style="font-size:9px;color:#94a3b8;">${escapeHtml(node.subtitle)}</div>
        `;
        card.addEventListener('click', () => {
          this.synth.hover();
          this.selectedSagaId = node.id;
          this._renderSagaTab();
          this.callbacks.onPreviewFighter(node.team0[0]);
          this.callbacks.onPreviewTeam({ team0: node.team0, team1: node.team1, zoneId: node.zoneId });
          if (node.zoneId !== this.selectedZone) {
            this.selectedZone = node.zoneId;
            this._populateZoneGrid();
            this.callbacks.onSwitchZone(node.zoneId);
          }
        });
        list.appendChild(card);
      }
    }

    const sel = getSagaNode(this.selectedSagaId);
    const unlocked = isSagaNodeUnlocked(sel, this.progression);
    const zDef = getZoneDef(sel.zoneId);
    const team0Str = sel.team0.map((id) => shortFighterLabel(id)).join(' + ');
    const team1Str = sel.team1.map((id) => shortFighterLabel(id)).join(' + ');
    detail.innerHTML = `
      <div class="dbz-row">
        <span style="font-family:var(--dbz-display);font-size:12px;color:var(--dbz-gold-hi);">${escapeHtml(sel.title)}</span>
        <span class="dbz-badge cyan">${escapeHtml(zDef.name)}</span>
      </div>
      <div style="font-size:10px;color:#e2e8f0;">${escapeHtml(team0Str)} VS ${escapeHtml(team1Str)} · ${sel.stocks} STOCKS</div>
      <div style="font-size:9px;color:#94a3b8;">${unlocked ? `REWARD: +${sel.rewards?.zeni || 500} ZENI · ${sel.rewards?.dragonBallStar || 1}-STAR DRAGON BALL` : `UNLOCK: ${escapeHtml(sel.unlockCondition?.label || 'Clear previous episode')}`}</div>
    `;
    const enterBtn = this.lobby.querySelector('#btn-enter-saga');
    if (enterBtn) {
      enterBtn.disabled = !unlocked;
      enterBtn.textContent = unlocked ? 'ENTER EPISODE' : 'EPISODE LOCKED';
    }
  }

  _renderTournamentTab() {
    const br = this.tournamentBracket;
    const brEl = this.lobby.querySelector('#dbz-tourney-bracket');
    const sumEl = this.lobby.querySelector('#dbz-tourney-summary');
    const enterBtn = this.lobby.querySelector('#btn-enter-tourney');
    if (!br || !brEl || !sumEl) return;

    const renderSlot = (ent, winner) => {
      if (!ent) return `<div class="dbz-br-slot"><span>TBD</span></div>`;
      const cls = ent.isPlayer ? 'me' : winner && winner.slotIndex === ent.slotIndex ? 'won' : '';
      return `<div class="dbz-br-slot ${cls}"><span>${escapeHtml(shortFighterLabel(ent.fighterId))}</span>${winner && winner.slotIndex === ent.slotIndex ? '<span>W</span>' : ''}</div>`;
    };

    const [qf, sf, fin] = br.rounds;
    brEl.innerHTML = `
      <div class="dbz-br-col">
        ${qf.map((m) => `<div class="dbz-br-match ${(m.a?.isPlayer || m.b?.isPlayer) ? 'player-match' : ''}">${renderSlot(m.a, m.winner)}${renderSlot(m.b, m.winner)}</div>`).join('')}
      </div>
      <div class="dbz-br-col">
        ${sf.map((m) => `<div class="dbz-br-match ${(m.a?.isPlayer || m.b?.isPlayer) ? 'player-match' : ''}">${renderSlot(m.a, m.winner)}${renderSlot(m.b, m.winner)}</div>`).join('')}
      </div>
      <div class="dbz-br-col">
        ${fin.map((m) => `<div class="dbz-br-match player-match"><div style="font-size:8px;color:var(--dbz-gold-hi);margin-bottom:2px;">FINAL</div>${renderSlot(m.a, m.winner)}${renderSlot(m.b, m.winner)}</div>`).join('')}
      </div>
    `;

    const roundName = br.roundNames[br.roundIndex] || 'FINAL';
    const statusLine =
      br.status === 'champion'
        ? `CHAMPION! +${br.prizeZeni} ZENI &amp; ${br.prizeDragonBallStar}-STAR DRAGON BALL`
        : br.status === 'eliminated'
          ? 'ELIMINATED — START A NEW BRACKET TO RE-ENTER'
          : `${roundName}: VS ${escapeHtml(br.currentOpponentName || 'RIVAL')} · PRIZE ${br.prizeDragonBallStar}-STAR BALL + ${br.prizeZeni} Z`;

    sumEl.innerHTML = `
      <div class="dbz-row">
        <span style="font-family:var(--dbz-display);font-size:11px;color:var(--dbz-gold-hi);">${escapeHtml(roundName)}</span>
        <span class="dbz-badge gold">${AAA_SVG_ICONS.dragonBall} ${br.prizeDragonBallStar}-STAR PRIZE</span>
      </div>
      <div style="font-size:10px;color:#e2e8f0;">${statusLine}</div>
    `;
    if (enterBtn) {
      enterBtn.textContent = br.status === 'active' ? `ENTER ${roundName}` : 'START NEW TOURNAMENT';
    }
  }

  _renderDojoTab() {
    const doneSteps = new Set(this.progression.completedDojoSteps || []);
    const doneTrials = new Set(this.progression.completedComboTrials || []);
    const countEl = this.lobby.querySelector('#dbz-dojo-count');
    if (countEl) countEl.textContent = `${doneSteps.size}/${DOJO_STEPS.length} DONE`;

    const preview = this.lobby.querySelector('#dbz-dojo-steps-preview');
    if (preview) {
      preview.innerHTML = DOJO_STEPS.map((st, idx) =>
        `<span class="dbz-badge ${doneSteps.has(st.id) ? 'green' : ''}">${idx + 1}. ${escapeHtml(st.title.split(' ')[0])}</span>`
      ).join('');
    }

    const list = this.lobby.querySelector('#dbz-trials-list');
    if (!list) return;
    list.innerHTML = '';
    for (const tr of COMBO_TRIALS) {
      const def = getFighterDef(tr.fighterId);
      const cleared = doneTrials.has(tr.id);
      const card = document.createElement('div');
      card.className = `dbz-card clickable cyan ${tr.id === this.selectedTrialId ? 'selected' : ''}`;
      card.innerHTML = `
        <div class="dbz-row">
          <div style="display:flex;align-items:center;gap:7px;">
            <img src="${def.portraitPath}" alt="" style="width:28px;height:28px;object-fit:cover;object-position:center 18%;clip-path:polygon(10% 0%,100% 0%,90% 100%,0% 100%);" />
            <div>
              <div style="font-family:var(--dbz-display);font-size:10px;color:#ffffff;">${escapeHtml(tr.title)}</div>
              <div style="font-size:9px;color:#94a3b8;">${escapeHtml(tr.subtitle)}</div>
            </div>
          </div>
          <span class="dbz-badge ${cleared ? 'green' : 'gold'}">${cleared ? 'CLEAR' : `+${tr.rewardZeni} Z`}</span>
        </div>
      `;
      card.addEventListener('click', () => {
        this.synth.confirm();
        this.selectedTrialId = tr.id;
        this.hideLobby();
        this.callbacks.onStartDojo({
          mode: 'trial',
          trialId: tr.id,
          trial: tr,
          fighter0: tr.fighterId,
          fighter1: tr.opponentId,
          zoneId: tr.zoneId,
          perks: this.getActivePerks(),
        });
      });
      list.appendChild(card);
    }
  }

  _renderShenronTab() {
    this._renderHeaderAndRadar();
    const p = this.progression;
    const ownedBalls = new Set(p.dragonBalls || []);
    const ready = canSummonShenron(p);

    const cntEl = this.lobby.querySelector('#dbz-db-count');
    if (cntEl) cntEl.textContent = ready ? '7/7 — SUMMON SHENRON!' : `${ownedBalls.size}/7 COLLECTED`;

    const orbsEl = this.lobby.querySelector('#dbz-shenron-orbs');
    if (orbsEl) {
      let html = '';
      for (let star = 1; star <= 7; star++) {
        const lit = ownedBalls.has(star);
        html += `<div class="dbz-orb-cell ${lit ? 'lit' : ''}">${AAA_SVG_ICONS.dragonBall}<span>${star}S</span></div>`;
      }
      orbsEl.innerHTML = html;
    }

    const wishesEl = this.lobby.querySelector('#dbz-wishes-list');
    if (wishesEl) {
      wishesEl.innerHTML = '';
      for (const w of SHENRON_WISHES) {
        const card = document.createElement('div');
        card.className = `dbz-card ${ready ? 'gold' : ''}`;
        card.innerHTML = `
          <div class="dbz-row">
            <div>
              <div style="font-family:var(--dbz-display);font-size:10px;color:${ready ? 'var(--dbz-gold-hi)' : '#cbd5e1'};">${escapeHtml(w.title)}</div>
              <div style="font-size:9px;color:#94a3b8;">${escapeHtml(w.rewardTag)}</div>
            </div>
            <button class="dbz-btn ${ready ? '' : 'sec'}" style="padding:5px 10px;font-size:9px;" ${ready ? '' : 'disabled'}>WISH</button>
          </div>
        `;
        card.querySelector('button').addEventListener('click', () => {
          if (!canSummonShenron(this.progression)) return;
          const res = applyShenronWish(this.progression, w.id);
          if (res.ok) {
            this.callbacks.onUiSound('capsule_upgrade');
            saveProgression(this.progression);
            this._renderShenronTab();
            this._renderSagaTab();
            this.callbacks.onUpgradePerk(this.getActivePerks());
            this.callbacks.onWishGranted(res, this.progression);
          }
        });
        wishesEl.appendChild(card);
      }
    }

    // 3-Slot Z-Capsule Deck
    const slotsEl = this.lobby.querySelector('#dbz-deck-slots');
    if (slotsEl) {
      slotsEl.innerHTML = '';
      const eq = p.equippedCapsules || [null, null, null];
      for (let i = 0; i < 3; i++) {
        const cap = Z_CAPSULES.find((c) => c.id === eq[i]);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `dbz-deck-slot ${this.selectedCapsuleSlot === i ? 'active' : ''}`;
        btn.innerHTML = `<div style="font-size:8px;color:#94a3b8;">SLOT ${i + 1}</div><div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${cap ? escapeHtml(cap.name.split(' ')[0]) : 'EMPTY'}</div>`;
        btn.addEventListener('click', () => {
          this.synth.hover();
          this.selectedCapsuleSlot = i;
          this._renderShenronTab();
        });
        slotsEl.appendChild(btn);
      }
    }

    const listEl = this.lobby.querySelector('#dbz-capsules-list');
    if (!listEl) return;
    listEl.innerHTML = '';
    const owned = new Set(p.ownedCapsules || []);
    const equipped = p.equippedCapsules || [null, null, null];
    const filtered = this.selectedCapsuleCat === 'all'
      ? Z_CAPSULES
      : Z_CAPSULES.filter((c) => c.category === this.selectedCapsuleCat);

    for (const cap of filtered) {
      const isOwned = owned.has(cap.id);
      const eqIdx = equipped.indexOf(cap.id);
      const card = document.createElement('div');
      card.className = `dbz-card ${eqIdx >= 0 ? 'gold' : 'cyan'}`;
      const btnLabel = eqIdx >= 0 ? `SLOT ${eqIdx + 1}` : isOwned ? `EQUIP S${this.selectedCapsuleSlot + 1}` : `${cap.cost} Z`;
      const canBuy = !isOwned && (p.zeni || 0) >= cap.cost;
      card.innerHTML = `
        <div class="dbz-row">
          <div>
            <div style="font-size:10px;font-weight:800;color:${eqIdx >= 0 ? '#fde047' : '#f8fafc'};">${escapeHtml(cap.name)}</div>
            <div style="font-size:9px;color:#94a3b8;">${escapeHtml(cap.shortDesc)}</div>
          </div>
          <button class="dbz-btn sec" style="padding:4px 9px;font-size:9px;" ${(!isOwned && !canBuy) ? 'disabled' : ''}>${btnLabel}</button>
        </div>
      `;
      card.querySelector('button').addEventListener('click', () => {
        if (!isOwned) {
          const bought = buyCapsule(this.progression, cap.id);
          if (!bought.ok) return;
          equipCapsule(this.progression, this.selectedCapsuleSlot, cap.id);
        } else if (eqIdx >= 0) {
          equipCapsule(this.progression, eqIdx, null);
        } else {
          equipCapsule(this.progression, this.selectedCapsuleSlot, cap.id);
        }
        this.callbacks.onUiSound('capsule_upgrade');
        saveProgression(this.progression);
        this._renderShenronTab();
        this.callbacks.onUpgradePerk(this.getActivePerks());
      });
      listEl.appendChild(card);
    }
  }

  _renderCapsules() {
    // Backward-compatible internal alias
    this._renderShenronTab();
  }

  getActivePerks() {
    return computeCapsulePerks(this.progression);
  }

  getComfortSettings() {
    return { ...this.comfortSettings };
  }

  setInputDevice(device = 'kbm', padStyle = 'xbox') {
    this.activeDevice = device;
    this.padStyle = padStyle;
    this.root.querySelectorAll('[data-glyph]').forEach((slot) => {
      const action = slot.dataset.glyph;
      const keyEl = slot.querySelector('.dbz-skill-key');
      if (keyEl) keyEl.textContent = getActionGlyph(action, device, padStyle);
    });
    const partnerKey = this.root.querySelector('#dbz-p0-partner-key');
    if (partnerKey) partnerKey.textContent = getActionGlyph('tag', device, padStyle);
    const skipBtn = this.root.querySelector('#dbz-intro-skip');
    if (skipBtn) skipBtn.textContent = `SKIP [${getActionGlyph('ascend', device, padStyle)}]`;
    const mashBtn = this.root.querySelector('#dbz-clash-mash-btn');
    if (mashBtn) {
      const g = getActionGlyph('ascend', device, padStyle);
      mashBtn.textContent = this.comfortSettings.clashHoldAssist ? `HOLD [${g}]` : `MASH [${g}]`;
    }
    const surgeBtn = this.root.querySelector('#dbz-clash-surge-btn');
    if (surgeBtn) surgeBtn.textContent = `SURGE [${getActionGlyph('charge', device, padStyle)}]`;
  }

  setFlightMode(isLockOn, isFreeRoam = false) {
    const pill = this.root.querySelector('#dbz-fly-pill');
    const crosshair = this.root.querySelector('#dbz-free-crosshair');
    const g = getActionGlyph('lockOn', this.activeDevice, this.padStyle);
    if (pill) {
      pill.textContent = isFreeRoam ? `[${g}] ROAM` : isLockOn ? `[${g}] LOCK` : `[${g}] FLY`;
      pill.classList.toggle('free', !isLockOn || isFreeRoam);
    }
    if (crosshair) {
      const visible = !isLockOn && this.lobby.style.display === 'none' && this.root.style.display !== 'none';
      crosshair.style.display = visible ? 'block' : 'none';
    }
  }

  showContextPrompt(text, durationMs = 2000) {
    const clean = clampHudWords(text, 4);
    if (!clean || clean === this._lastPromptText || this._clashActive) return;
    this._lastPromptText = clean;
    const el = this.root.querySelector('#dbz-context-prompt');
    el.textContent = clean;
    el.style.display = 'block';
    el.classList.add('show');
    clearTimeout(this._promptTimer);
    this._promptTimer = setTimeout(() => {
      el.classList.remove('show');
      el.style.display = 'none';
      el.textContent = '';
      this._lastPromptText = '';
    }, durationMs);
  }

  showVoiceBanter(speakerId, text, durationMs = 2500) {
    if (this.lobby.style.display !== 'none' || this._clashActive || this._introActive) return;
    const el = this.root.querySelector('#dbz-banter-pill');
    if (!el) return;
    const def = getFighterDef(speakerId);
    const img = this.root.querySelector('#dbz-banter-img');
    const txt = this.root.querySelector('#dbz-banter-text');
    if (img) img.src = def.portraitPath;
    if (txt) txt.textContent = clampHudWords(text, 6);
    el.style.display = 'flex';
    clearTimeout(this._banterTimer);
    this._banterTimer = setTimeout(() => {
      el.style.display = 'none';
    }, durationMs);
  }

  showSagaIntro(lines = [], { durationMs = 4000, onComplete = null } = {}) {
    this.hideSagaIntro();
    if (!Array.isArray(lines) || lines.length === 0) {
      if (typeof onComplete === 'function') onComplete();
      return;
    }
    const el = this.root.querySelector('#dbz-saga-intro');
    if (!el) return;
    this._introActive = true;
    this._introOnComplete = onComplete;

    const showLine = (idx) => {
      const entry = lines[idx] || lines[0];
      const def = getFighterDef(entry.speaker);
      this.root.querySelector('#dbz-intro-img').src = def.portraitPath;
      this.root.querySelector('#dbz-intro-speaker').textContent = def.name;
      this.root.querySelector('#dbz-intro-line').textContent = clampHudWords(entry.text, 12);
    };

    showLine(0);
    el.style.display = 'flex';

    const halfMs = Math.max(1200, Math.floor(durationMs / Math.max(1, lines.length)));
    if (lines.length > 1) {
      this._introSwapTimer = setTimeout(() => {
        if (this._introActive) showLine(1);
      }, halfMs);
    }
    this._introTimer = setTimeout(() => {
      this.hideSagaIntro(true);
    }, durationMs);
  }

  hideSagaIntro(fireCallback = false) {
    clearTimeout(this._introTimer);
    clearTimeout(this._introSwapTimer);
    this._introTimer = null;
    this._introSwapTimer = null;
    const wasActive = this._introActive;
    this._introActive = false;
    const cb = this._introOnComplete;
    this._introOnComplete = null;
    const el = this.root.querySelector('#dbz-saga-intro');
    if (el) el.style.display = 'none';
    if (fireCallback && wasActive) {
      this.callbacks.onSkipIntro();
      if (typeof cb === 'function') cb();
    }
  }

  setDojoStatus(snapshot = null) {
    const pill = this.root.querySelector('#dbz-dojo-pill');
    const txt = this.root.querySelector('#dbz-dojo-pill-txt');
    if (!pill || !txt) return;
    if (!snapshot || this.lobby.style.display !== 'none') {
      pill.style.display = 'none';
      return;
    }
    pill.style.display = 'inline-flex';
    pill.classList.toggle('done', Boolean(snapshot.allCompleted));
    if (snapshot.allCompleted) {
      txt.textContent = 'DOJO COMPLETE';
    } else {
      const stepLabel = clampHudWords(snapshot.currentStep?.title || snapshot.progressText || 'TRAINING', 4);
      txt.textContent = `${snapshot.stepIndex + 1}/${snapshot.totalSteps} ${stepLabel}`;
    }
  }

  recordTournamentResult(playerWon) {
    if (!this.tournamentBracket) return null;
    advanceTournamentBracket(this.tournamentBracket, Boolean(playerWon));
    if (this.tournamentBracket.status === 'champion') {
      this.progression.tournamentsWon = (this.progression.tournamentsWon || 0) + 1;
      this.progression.zeni = (this.progression.zeni || 0) + (this.tournamentBracket.prizeZeni || 2200);
      grantDragonBall(this.progression, this.tournamentBracket.prizeDragonBallStar);
      saveProgression(this.progression);
    }
    this._renderTournamentTab();
    this._renderShenronTab();
    return this.tournamentBracket;
  }

  recordSagaCompletion(nodeId, { unlockWhatIfId = null } = {}) {
    const node = getSagaNode(nodeId);
    if (!node) return null;
    if (!Array.isArray(this.progression.completedSagaNodes)) this.progression.completedSagaNodes = [];
    if (!this.progression.completedSagaNodes.includes(node.id)) {
      this.progression.completedSagaNodes.push(node.id);
    }
    if (unlockWhatIfId) {
      if (!Array.isArray(this.progression.unlockedWhatIfNodes)) this.progression.unlockedWhatIfNodes = [];
      if (!this.progression.unlockedWhatIfNodes.includes(unlockWhatIfId)) {
        this.progression.unlockedWhatIfNodes.push(unlockWhatIfId);
      }
    }
    this.progression.zeni = (this.progression.zeni || 0) + (node.rewards?.zeni || 650);
    const dbRes = grantDragonBall(this.progression, node.rewards?.dragonBallStar || null);
    saveProgression(this.progression);
    this._renderSagaTab();
    this._renderShenronTab();
    return { node, dbRes };
  }

  _switchHubTab(tabId) {
    this.synth.hover();
    this.selectedTab = tabId;
    this.selectedMode = tabId === 'online' ? 'online' : tabId === 'shenron' ? 'capsules' : 'solo';

    this.lobby.querySelectorAll('[data-hub-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.hubTab === tabId);
    });
    ['saga', 'tournament', 'versus', 'online', 'dojo', 'shenron'].forEach((id) => {
      const pane = this.lobby.querySelector(`#pane-${id}`);
      if (pane) pane.classList.toggle('active', id === tabId);
    });

    const wantShenron = tabId === 'shenron';
    if (wantShenron !== this._shenronActive) {
      this._shenronActive = wantShenron;
      this.callbacks.onShenronShowcase(wantShenron);
    }

    if (tabId === 'saga') this._renderSagaTab();
    else if (tabId === 'tournament') this._renderTournamentTab();
    else if (tabId === 'dojo') this._renderDojoTab();
    else if (tabId === 'shenron') this._renderShenronTab();
  }

  _bindEvents() {
    // 6-Tab Mode Hub navigation
    this.lobby.querySelectorAll('[data-hub-tab]').forEach((btn) => {
      btn.addEventListener('click', () => this._switchHubTab(btn.dataset.hubTab));
    });
    this.lobby.querySelector('#dbz-radar-strip')?.addEventListener('click', () => this._switchHubTab('shenron'));
    this.lobby.querySelector('#btn-hub-options')?.addEventListener('click', () => {
      this.synth.confirm();
      this.toggleSettings(true);
    });

    // SAGA launch
    this.lobby.querySelector('#btn-enter-saga')?.addEventListener('click', () => {
      const node = getSagaNode(this.selectedSagaId);
      if (!isSagaNodeUnlocked(node, this.progression)) return;
      this.synth.confirm();
      this.hideLobby();
      this.callbacks.onStartSaga({
        node,
        nodeId: node.id,
        team0: [...node.team0],
        team1: [...node.team1],
        fighter0: node.team0[0],
        fighter1: node.team1[0],
        zoneId: node.zoneId,
        stocks: node.stocks || 3,
        difficulty: node.difficulty,
        bossConfig: node.bossConfig,
        perks: this.getActivePerks(),
      });
    });

    // TOURNAMENT controls
    this.lobby.querySelector('#dbz-tourney-fighter')?.addEventListener('change', (e) => {
      this.tournamentFighterId = e.target.value;
      this.tournamentBracket = createTournamentBracket(this.tournamentFighterId, (Date.now() & 0xffff) || 4201);
      this._renderTournamentTab();
      this.callbacks.onPreviewFighter(this.tournamentFighterId);
    });
    this.lobby.querySelector('#btn-tourney-reset')?.addEventListener('click', () => {
      this.synth.hover();
      this.tournamentBracket = createTournamentBracket(this.tournamentFighterId, (Date.now() & 0xffff) || 4201);
      this._renderTournamentTab();
    });
    this.lobby.querySelector('#btn-enter-tourney')?.addEventListener('click', () => {
      this.synth.confirm();
      if (!this.tournamentBracket || this.tournamentBracket.status !== 'active') {
        this.tournamentBracket = createTournamentBracket(this.tournamentFighterId, (Date.now() & 0xffff) || 4201);
        this._renderTournamentTab();
      }
      const br = this.tournamentBracket;
      this.hideLobby();
      this.callbacks.onStartTournament({
        bracket: br,
        roundIndex: br.roundIndex,
        roundName: br.roundNames[br.roundIndex] || 'QUARTER-FINAL',
        fighter0: br.playerFighterId,
        fighter1: br.currentOpponentId || 'vegeta',
        zoneId: 'tournament',
        stocks: br.stocks || 2,
        difficulty: br.roundDifficulties[br.roundIndex] ?? 0.5,
        perks: this.getActivePerks(),
      });
    });

    // VERSUS 1v1 vs 2v2 toggle
    const syncVsMode = (tag2v2) => {
      this.isTag2v2 = Boolean(tag2v2);
      if (this.isTag2v2 && this.selectedPartner0 === this.selectedFighter0) {
        this.selectedPartner0 = FIGHTER_IDS.find((id) => id !== this.selectedFighter0) || 'vegeta';
      }
      this.lobby.querySelector('#btn-vs-1v1')?.classList.toggle('active', !this.isTag2v2);
      this.lobby.querySelector('#btn-vs-2v2')?.classList.toggle('active', this.isTag2v2);
      const slotToggle = this.lobby.querySelector('#dbz-vs-slot-toggle');
      const rivalPartnerRow = this.lobby.querySelector('#dbz-rival-partner-row');
      if (slotToggle) slotToggle.style.display = this.isTag2v2 ? 'inline-flex' : 'none';
      if (rivalPartnerRow) rivalPartnerRow.style.display = this.isTag2v2 ? 'block' : 'none';
      if (!this.isTag2v2) this._pickingSlot = 'lead';
      this._populateFighterGrid();
    };
    this.lobby.querySelector('#btn-vs-1v1')?.addEventListener('click', () => { this.synth.hover(); syncVsMode(false); });
    this.lobby.querySelector('#btn-vs-2v2')?.addEventListener('click', () => { this.synth.hover(); syncVsMode(true); });
    this.lobby.querySelector('#btn-pick-lead')?.addEventListener('click', () => {
      this._pickingSlot = 'lead';
      this.lobby.querySelector('#dbz-vs-pick-label').textContent = 'LEAD WARRIOR';
      this.lobby.querySelector('#btn-pick-lead').className = 'dbz-badge gold';
      this.lobby.querySelector('#btn-pick-partner').className = 'dbz-badge';
    });
    this.lobby.querySelector('#btn-pick-partner')?.addEventListener('click', () => {
      this._pickingSlot = 'partner';
      this.lobby.querySelector('#dbz-vs-pick-label').textContent = 'TAG PARTNER';
      this.lobby.querySelector('#btn-pick-lead').className = 'dbz-badge';
      this.lobby.querySelector('#btn-pick-partner').className = 'dbz-badge cyan';
    });

    this.lobby.querySelector('#dbz-diff-sel')?.addEventListener('change', (e) => { this.selectedDiff = e.target.value; });
    this.lobby.querySelector('#dbz-rival-sel')?.addEventListener('change', (e) => { this.selectedFighter1 = e.target.value; });
    this.lobby.querySelector('#dbz-rival-partner-sel')?.addEventListener('change', (e) => { this.selectedPartner1 = e.target.value; });

    this.lobby.querySelector('#btn-enter-solo')?.addEventListener('click', () => {
      this.synth.confirm();
      this.hideLobby();
      const team0 = this.isTag2v2 ? [this.selectedFighter0, this.selectedPartner0] : [this.selectedFighter0];
      const team1 = this.isTag2v2 ? [this.selectedFighter1, this.selectedPartner1] : [this.selectedFighter1];
      this.callbacks.onStartSolo({
        fighter0: this.selectedFighter0,
        fighter1: this.selectedFighter1,
        team0,
        team1,
        isTag2v2: this.isTag2v2,
        stocks: 3,
        zoneId: this.selectedZone,
        difficulty: this.selectedDiff,
        perks: this.getActivePerks(),
      });
      this.showContextPrompt('[E] CHARGE KI', 2000);
    });

    // ONLINE controls
    this.lobby.querySelectorAll('[data-online-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.synth.hover();
        this.selectedOnlineVariant = btn.dataset.onlineMode;
        this.lobby.querySelectorAll('[data-online-mode]').forEach((x) => x.classList.toggle('active', x === btn));
      });
    });
    this.lobby.querySelector('#btn-quick-match')?.addEventListener('click', () => {
      this.synth.confirm();
      this._startBackfillCountdown(8);
      this.callbacks.onQuickMatch({
        fighterId: this.selectedFighter0,
        partnerId: this.selectedPartner0,
        zoneId: this.selectedZone,
        modeVariant: this.selectedOnlineVariant,
      });
    });
    this.lobby.querySelector('#btn-create-room')?.addEventListener('click', () => {
      this.synth.confirm();
      this.callbacks.onCreateRoom({
        fighterId: this.selectedFighter0,
        partnerId: this.selectedPartner0,
        zoneId: this.selectedZone,
        modeVariant: this.selectedOnlineVariant,
      });
    });
    this.lobby.querySelector('#btn-join-room')?.addEventListener('click', () => {
      this.synth.confirm();
      const code = this.lobby.querySelector('#input-room-code').value.trim().toUpperCase();
      this.callbacks.onJoinRoom({
        roomCode: code,
        fighterId: this.selectedFighter0,
        partnerId: this.selectedPartner0,
        modeVariant: this.selectedOnlineVariant,
      });
    });
    this.lobby.querySelector('#btn-copy-room')?.addEventListener('click', () => {
      const code = this._lastRoomCode || '';
      if (code && navigator.clipboard) {
        navigator.clipboard.writeText(code).catch(() => {});
        const btn = this.lobby.querySelector('#btn-copy-room');
        btn.textContent = 'COPIED';
        setTimeout(() => { btn.textContent = 'COPY CODE'; }, 1400);
      }
    });
    this.lobby.querySelector('#btn-toggle-webrtc')?.addEventListener('click', () => {
      const drawer = this.lobby.querySelector('#dbz-webrtc-drawer');
      if (drawer) drawer.style.display = drawer.style.display === 'none' ? 'flex' : 'none';
    });
    this.lobby.querySelector('#btn-webrtc-offer')?.addEventListener('click', async () => {
      this.synth.confirm();
      const out = await this.callbacks.onWebRtcOffer({
        fighterId: this.selectedFighter0,
        zoneId: this.selectedZone,
        modeVariant: this.selectedOnlineVariant,
      });
      if (out) {
        const ta = this.lobby.querySelector('#dbz-webrtc-sdp');
        ta.value = typeof out === 'string' ? out : JSON.stringify(out);
        if (navigator.clipboard) navigator.clipboard.writeText(ta.value).catch(() => {});
      }
    });
    this.lobby.querySelector('#btn-webrtc-answer')?.addEventListener('click', async () => {
      this.synth.confirm();
      const ta = this.lobby.querySelector('#dbz-webrtc-sdp');
      const raw = ta.value.trim();
      if (!raw) return;
      const out = await this.callbacks.onWebRtcAnswer(raw, {
        fighterId: this.selectedFighter0,
        zoneId: this.selectedZone,
        modeVariant: this.selectedOnlineVariant,
      });
      if (out) {
        ta.value = typeof out === 'string' ? out : JSON.stringify(out);
        if (navigator.clipboard) navigator.clipboard.writeText(ta.value).catch(() => {});
      }
    });

    // DOJO Bootcamp launch
    this.lobby.querySelector('#btn-start-bootcamp')?.addEventListener('click', () => {
      this.synth.confirm();
      this.hideLobby();
      this.callbacks.onStartDojo({
        mode: 'bootcamp',
        steps: DOJO_STEPS,
        team0: ['goku', 'vegeta'],
        team1: ['piccolo', 'gohan'],
        fighter0: 'goku',
        fighter1: 'piccolo',
        zoneId: 'time_chamber',
        perks: this.getActivePerks(),
      });
    });

    // SHENRON Capsule category filters
    this.lobby.querySelectorAll('[data-cap-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.synth.hover();
        this.selectedCapsuleCat = btn.dataset.capCat;
        this.lobby.querySelectorAll('[data-cap-cat]').forEach((x) => {
          x.className = `dbz-badge ${x === btn ? 'gold' : ''}`;
        });
        this._renderShenronTab();
      });
    });

    // In-game HUD clicks
    this.root.querySelector('#dbz-intro-skip')?.addEventListener('click', () => this.hideSagaIntro(true));
    this.root.querySelector('#dbz-clash-mash-btn')?.addEventListener('click', () => this.callbacks.onTouchInput('clashMash', true));
    this.root.querySelector('#dbz-clash-surge-btn')?.addEventListener('click', () => this.callbacks.onTouchInput('clashSurge', true));
    this.root.querySelector('#dbz-fly-pill')?.addEventListener('click', () => {
      this.synth.hover();
      this.callbacks.onToggleLockOn();
    });
    this.root.querySelector('#dbz-fps-badge')?.addEventListener('click', () => this.toggleSettings());
    this.root.querySelector('#dbz-mobile-menu-btn')?.addEventListener('click', () => {
      this.synth.hover();
      this.toggleSettings();
    });

    // KO overlay
    this.root.querySelector('#btn-ko-rematch')?.addEventListener('click', () => {
      this.synth.confirm();
      this.hideMatchResult();
      this.callbacks.onRestart();
    });
    this.root.querySelector('#btn-ko-arena')?.addEventListener('click', () => {
      this.synth.confirm();
      this.hideMatchResult();
      const idx = ZONE_IDS.indexOf(this.selectedZone);
      const nextZone = ZONE_IDS[(idx + 1) % ZONE_IDS.length];
      this.selectedZone = nextZone;
      this._populateZoneGrid();
      this.callbacks.onSwitchZone(nextZone);
    });
    this.root.querySelector('#btn-ko-title')?.addEventListener('click', () => {
      this.synth.back();
      this.hideMatchResult();
      this.callbacks.onReturnToTitle();
    });

    // Touch pad buttons (including 2v2 TAG & ASST)
    this.root.querySelectorAll('[data-t]').forEach((btn) => {
      const key = btn.dataset.t;
      const down = (e) => { e.preventDefault(); this.setInputDevice('touch', this.padStyle); this.callbacks.onTouchInput(key, true); };
      const up = (e) => { e.preventDefault(); this.callbacks.onTouchInput(key, false); };
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointerleave', up);
    });

    // Pause Blade Tabs & Settings
    const setPauseTab = (tab) => {
      this._pauseTab = tab;
      this.settings.querySelector('#btn-pause-tab-controls').classList.toggle('active', tab === 'controls');
      this.settings.querySelector('#btn-pause-tab-comfort').classList.toggle('active', tab === 'comfort');
      this.settings.querySelector('#pane-pause-controls').style.display = tab === 'controls' ? 'flex' : 'none';
      this.settings.querySelector('#pane-pause-comfort').style.display = tab === 'comfort' ? 'flex' : 'none';
    };
    this.settings.querySelector('#btn-pause-tab-controls')?.addEventListener('click', () => { this.synth.hover(); setPauseTab('controls'); });
    this.settings.querySelector('#btn-pause-tab-comfort')?.addEventListener('click', () => { this.synth.hover(); setPauseTab('comfort'); });

    this.settings.querySelector('#btn-settings-resume')?.addEventListener('click', () => { this.synth.confirm(); this.toggleSettings(false); });
    this.settings.querySelector('#btn-settings-restart')?.addEventListener('click', () => {
      this.synth.confirm();
      this.toggleSettings(false);
      this.callbacks.onRestart();
    });
    this.settings.querySelector('#btn-settings-lobby')?.addEventListener('click', () => {
      this.synth.back();
      this.toggleSettings(false);
      this.hideMatchResult();
      this.callbacks.onReturnToTitle();
    });
    this.settings.querySelector('#dbz-qual-sel')?.addEventListener('change', (e) => this.callbacks.onQualityChange(e.target.value));

    const emitAudioCfg = () => {
      saveAudioSettings(this.audioSettings);
      this.callbacks.onAudioSettingsChange({ ...this.audioSettings });
      this.callbacks.onVolumeChange(this.audioSettings.master);
    };
    this.settings.querySelector('#dbz-vol-rng')?.addEventListener('input', (e) => { this.audioSettings.master = Number(e.target.value) / 100; emitAudioCfg(); });
    this.settings.querySelector('#dbz-vol-music')?.addEventListener('input', (e) => { this.audioSettings.music = Number(e.target.value) / 100; emitAudioCfg(); });
    this.settings.querySelector('#dbz-vol-sfx')?.addEventListener('input', (e) => {
      const v = Number(e.target.value) / 100;
      this.audioSettings.sfx = v;
      this.audioSettings.voice = v;
      emitAudioCfg();
    });
    this.settings.querySelector('#dbz-fps-chk')?.addEventListener('change', (e) => {
      this.showFpsOverlay = Boolean(e.target.checked);
    });

    // Accessibility & Comfort listeners
    const emitComfort = () => {
      if (this.isAgentMode) this.comfortSettings.freeLookMouse = false;
      saveComfortSettings(this.comfortSettings);
      this._applyComfortClasses();
      this.callbacks.onComfortChange({ ...this.comfortSettings });
    };
    this.settings.querySelector('#dbz-cb-sel')?.addEventListener('change', (e) => {
      this.comfortSettings.colorblindMode = e.target.value;
      emitComfort();
    });
    this.settings.querySelector('#dbz-rng-shake')?.addEventListener('input', (e) => {
      const pct = Number(e.target.value);
      this.comfortSettings.shakeScale = pct / 100;
      this.settings.querySelector('#dbz-lbl-shake').textContent = `${pct}%`;
      emitComfort();
    });
    this.settings.querySelector('#dbz-rng-fov')?.addEventListener('input', (e) => {
      const deg = Number(e.target.value);
      this.comfortSettings.fovDeg = deg;
      this.settings.querySelector('#dbz-lbl-fov').textContent = `${deg} DEG`;
      emitComfort();
    });
    this.settings.querySelector('#dbz-rng-rumble')?.addEventListener('input', (e) => {
      const pct = Number(e.target.value);
      this.comfortSettings.rumbleScale = pct / 100;
      this.settings.querySelector('#dbz-lbl-rumble').textContent = `${pct}%`;
      emitComfort();
    });
    this.settings.querySelector('#dbz-chk-flash')?.addEventListener('change', (e) => {
      this.comfortSettings.flashReduction = Boolean(e.target.checked);
      emitComfort();
    });
    this.settings.querySelector('#dbz-chk-fog')?.addEventListener('change', (e) => {
      this.comfortSettings.fogRelief = Boolean(e.target.checked);
      emitComfort();
    });
    this.settings.querySelector('#dbz-chk-clash-hold')?.addEventListener('change', (e) => {
      this.comfortSettings.clashHoldAssist = Boolean(e.target.checked);
      emitComfort();
    });
    this.settings.querySelector('#dbz-chk-freelook')?.addEventListener('change', (e) => {
      this.comfortSettings.freeLookMouse = this.isAgentMode ? false : Boolean(e.target.checked);
      emitComfort();
    });

    // Global keyboard shortcuts for Skip Intro, KO Rematch, Esc Pause
    window.addEventListener('keydown', (e) => {
      if (this._introActive && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
        this.hideSagaIntro(true);
        return;
      }
      const koOverlay = this.root.querySelector('#dbz-ko-overlay');
      const koVisible = koOverlay && koOverlay.style.display === 'flex';
      if (e.key === 'Enter' && koVisible && this.lobby.style.display === 'none' && this.settings.style.display === 'none') {
        e.preventDefault();
        this.synth.confirm();
        this.hideMatchResult();
        this.callbacks.onRestart();
        return;
      }
      if (e.key === 'Escape') {
        if (this.settings.style.display !== 'none') {
          this.synth.back();
          this.toggleSettings(false);
        } else if (this.lobby.style.display === 'none') {
          this.synth.back();
          this.toggleSettings(true);
        }
      }
    });
  }

  _startBackfillCountdown(seconds = 8) {
    clearInterval(this._backfillTimer);
    this._backfillSec = seconds;
    const badge = this.lobby.querySelector('#dbz-backfill-badge');
    if (badge) {
      badge.style.display = 'inline-flex';
      badge.textContent = `BOT IN ${this._backfillSec}S`;
    }
    this._backfillTimer = setInterval(() => {
      this._backfillSec = Math.max(0, this._backfillSec - 1);
      if (badge) {
        if (this._backfillSec > 0) {
          badge.textContent = `BOT IN ${this._backfillSec}S`;
        } else {
          badge.textContent = 'CPU READY';
          clearInterval(this._backfillTimer);
        }
      }
    }, 1000);
  }

  _stopBackfillCountdown() {
    clearInterval(this._backfillTimer);
    this._backfillTimer = null;
    const badge = this.lobby.querySelector('#dbz-backfill-badge');
    if (badge) badge.style.display = 'none';
  }

  showMatchResult({
    won = false,
    winnerName = 'GOKU',
    zeniReward = 250,
    bpReward = 250,
    hitsLanded = 0,
    ddaSummary = null,
    modeLabel = 'SOLO',
    dragonBallStar = null,
    extraNote = '',
  } = {}) {
    if (this.lobby.style.display !== 'none' || this.root.style.display === 'none') return;
    const overlay = this.root.querySelector('#dbz-ko-overlay');
    const card = this.root.querySelector('#dbz-ko-card');
    const title = this.root.querySelector('#dbz-ko-title');
    const sub = this.root.querySelector('#dbz-ko-sub');
    const stats = this.root.querySelector('#dbz-ko-stats');
    if (!overlay || !card) return;

    card.classList.toggle('defeat', !won);
    title.textContent = won ? 'VICTORY' : 'K.O. — DEFEAT';
    sub.textContent = `${String(winnerName).toUpperCase()} WINS`;

    const pills = [
      `<span class="dbz-ko-pill gold">+${zeniReward} ZENI · +${bpReward} BP</span>`,
      `<span class="dbz-ko-pill">HITS: ${hitsLanded}</span>`,
    ];
    if (dragonBallStar) {
      pills.push(`<span class="dbz-ko-pill gold">${dragonBallStar}-STAR DRAGON BALL</span>`);
    }
    if (extraNote) {
      pills.push(`<span class="dbz-ko-pill">${escapeHtml(extraNote)}</span>`);
    } else if (ddaSummary && ddaSummary.tierLabel) {
      const arrow = ddaSummary.delta > 0.01 ? 'UP' : ddaSummary.delta < -0.01 ? 'EASED' : 'STEADY';
      pills.push(`<span class="dbz-ko-pill">CPU (${arrow}): ${escapeHtml(ddaSummary.tierLabel)}</span>`);
    } else if (modeLabel) {
      pills.push(`<span class="dbz-ko-pill">${escapeHtml(modeLabel)}</span>`);
    }
    stats.innerHTML = pills.join('');
    overlay.style.display = 'flex';
  }

  hideMatchResult() {
    const overlay = this.root.querySelector('#dbz-ko-overlay');
    if (overlay) overlay.style.display = 'none';
  }

  hideLobby() {
    this._stopBackfillCountdown();
    if (this._shenronActive) {
      this._shenronActive = false;
      this.callbacks.onShenronShowcase(false);
    }
    this.lobby.style.display = 'none';
    this.hideMatchResult();
    this._syncHudVisibility(true);
  }

  showLobby(tabId = null) {
    this.hideMatchResult();
    this.setDojoStatus(null);
    this._renderHeaderAndRadar();
    this._renderSagaTab();
    this._renderTournamentTab();
    this._renderDojoTab();
    this._renderShenronTab();
    this.lobby.style.display = 'flex';
    this._syncHudVisibility(false);
    if (tabId) {
      this._switchHubTab(tabId);
    } else if (this.selectedTab === 'shenron' && !this._shenronActive) {
      this._shenronActive = true;
      this.callbacks.onShenronShowcase(true);
    }
  }

  toggleSettings(force) {
    const show = force !== undefined ? force : this.settings.style.display === 'none';
    this.settings.style.display = show ? 'flex' : 'none';
  }

  setLookDevCleanMode(hidden) {
    this.root.style.display = hidden ? 'none' : 'block';
    if (hidden) {
      this.lobby.style.display = 'none';
      this.hideMatchResult();
    }
  }

  setOnlineStatus({ transport, rttMs, roomCode, waiting, error, backfillSecondsLeft } = {}) {
    const st = this.lobby.querySelector('#dbz-online-status');
    const rc = this.lobby.querySelector('#dbz-room-code-display');
    const copyBtn = this.lobby.querySelector('#btn-copy-room');
    const bfBadge = this.lobby.querySelector('#dbz-backfill-badge');
    if (error) {
      st.textContent = `ERROR: ${error}`;
      this._stopBackfillCountdown();
      return;
    }
    if (Number.isFinite(backfillSecondsLeft) && bfBadge) {
      clearInterval(this._backfillTimer);
      bfBadge.style.display = backfillSecondsLeft > 0 ? 'inline-flex' : 'none';
      bfBadge.textContent = `BOT IN ${Math.ceil(backfillSecondsLeft)}S`;
    } else if (!waiting) {
      this._stopBackfillCountdown();
    }
    st.textContent = waiting
      ? `WAITING · ${roomCode || 'MATCHMAKING'}`
      : `${transport || 'ONLINE'} · ${rttMs || 1} MS`;
    if (roomCode) {
      this._lastRoomCode = roomCode;
      rc.textContent = `ROOM ${roomCode}`;
      if (copyBtn) copyBtn.style.display = 'inline-flex';
    }
  }

  showCallout(text) {
    if (this.lobby.style.display !== 'none' || this._clashActive) return;
    const el = this.root.querySelector('#dbz-callout');
    el.textContent = clampHudWords(String(text || '').toUpperCase(), 5);
    el.style.display = 'block';
    el.style.opacity = '1';
    clearTimeout(this._calloutTimer);
    this._calloutTimer = setTimeout(() => {
      el.style.opacity = '0';
      el.style.display = 'none';
      el.textContent = '';
    }, 1150);
  }

  recordMatchOutcome(won, rocksShattered = 0, beamClashes = 0, ddaSummary = null) {
    const p = this.progression;
    p.zeni = (p.zeni || 0) + (won ? 650 : 250);
    p.battlePower = (p.battlePower || 9001) + (won ? 900 : 250);
    if (won) p.wins = (p.wins || 0) + 1;
    p.rocksShattered = (p.rocksShattered || 0) + rocksShattered;
    p.beamClashesWon = (p.beamClashesWon || 0) + beamClashes;
    if (ddaSummary && Number.isFinite(ddaSummary.nextSkill01)) {
      p.playerSkill01 = ddaSummary.nextSkill01;
      p.winStreak = ddaSummary.winStreak ?? p.winStreak;
      p.lossStreak = ddaSummary.lossStreak ?? p.lossStreak;
    }
    saveProgression(p);
    this._renderHeaderAndRadar();
    this._renderShenronTab();
  }

  updateReticle(screenX, screenY, visible) {
    const el = this.root.querySelector('#dbz-reticle');
    if (!el) return;
    if (!visible || this.lobby.style.display !== 'none' || this.root.style.display === 'none') {
      el.style.display = 'none';
      return;
    }
    el.style.display = 'block';
    el.style.transform = `translate3d(${Math.round(screenX)}px, ${Math.round(screenY)}px, 0)`;
  }

  _syncTagVisibility(hasTag) {
    if (this.inTagMatch === hasTag) return;
    this.inTagMatch = hasTag;
    this.root.querySelectorAll('.tag-only').forEach((el) => {
      el.style.display = hasTag ? 'flex' : 'none';
    });
    this.root.querySelectorAll('.dbz-tbtn.tag-only').forEach((el) => {
      el.style.display = hasTag ? 'block' : 'none';
    });
  }

  updateFromSim(sim, { fps = 60, modeLabel = 'SOLO', localSlot = 0, rttMs = 0 } = {}) {
    const f0 = sim.fighters[0];
    const f1 = sim.fighters[1];
    const d0 = getFighterDef(f0.fighterId);
    const d1 = getFighterDef(f1.fighterId);

    const bench = Array.isArray(sim.bench) ? sim.bench : [null, null];
    const hasTag = Boolean(bench[0] || bench[1]);
    this._syncTagVisibility(hasTag);

    const updateCard = (prefix, slotIdx, f, def, benchMember) => {
      const card = this.root.querySelector(`#dbz-${prefix}-card`);
      if (card) {
        card.classList.toggle('awakened', Boolean(f.isAwakened));
        card.classList.toggle('sparking-active', Boolean(f.sparkingMode));
      }
      const img = this.root.querySelector(`#dbz-${prefix}-img`);
      if (img && !img.src.endsWith(def.portraitPath.replace('./', ''))) img.src = def.portraitPath;
      this.root.querySelector(`#dbz-${prefix}-name`).textContent = shortFighterLabel(def.id);

      const ssjTag = this.root.querySelector(`#dbz-${prefix}-ssj`);
      if (ssjTag) {
        ssjTag.textContent = f.fighterId === 'gohan' ? 'SSJ2' : (f.fighterId === 'goku' || f.fighterId === 'vegeta') ? 'SSJ' : 'MAX';
        ssjTag.style.display = f.isAwakened ? 'inline-block' : 'none';
      }

      // 3-Stock color-layered HP bar (Green -> Amber -> Crimson + next-stock underlay + diamond pips)
      const hpStocks = Math.max(1, Math.min(3, Math.trunc(f.hpStocks ?? 1)));
      const maxHpStocks = Math.max(hpStocks, Math.min(3, Math.trunc(f.maxHpStocks ?? hpStocks)));
      const hpPct = Math.max(0, Math.min(100, (f.hp / Math.max(1, f.maxHp)) * 100));

      const fillEl = this.root.querySelector(`#dbz-${prefix}-hp-fill`);
      const trailEl = this.root.querySelector(`#dbz-${prefix}-hp-trail`);
      const underEl = this.root.querySelector(`#dbz-${prefix}-hp-under`);
      if (fillEl) {
        fillEl.style.width = `${hpPct}%`;
        fillEl.className = `dbz-hp-fill stock-${hpStocks}`;
      }
      if (underEl) {
        underEl.style.background =
          hpStocks >= 3 ? 'var(--dbz-hp-s2-bg)' : hpStocks === 2 ? 'var(--dbz-hp-s1-bg)' : 'transparent';
      }
      if (trailEl) {
        if (this._lastStocks[slotIdx] !== hpStocks) {
          trailEl.style.transition = 'none';
          trailEl.style.width = `${hpPct}%`;
          this._lastStocks[slotIdx] = hpStocks;
          requestAnimationFrame(() => { if (trailEl) trailEl.style.transition = ''; });
        } else {
          trailEl.style.width = `${hpPct}%`;
        }
      }

      const hpPipsEl = this.root.querySelector(`#dbz-${prefix}-hp-stocks`);
      if (hpPipsEl) {
        if (maxHpStocks <= 1) {
          hpPipsEl.style.display = 'none';
        } else {
          hpPipsEl.style.display = 'flex';
          if (hpPipsEl.children.length !== maxHpStocks) {
            hpPipsEl.innerHTML = Array.from({ length: maxHpStocks }, () => '<span class="dbz-hp-pip"></span>').join('');
          }
          for (let i = 0; i < maxHpStocks; i++) {
            const pip = hpPipsEl.children[i];
            const active = i < hpStocks;
            const cls = !active ? 'dbz-hp-pip' : i === 2 ? 'dbz-hp-pip s3' : i === 1 ? 'dbz-hp-pip s2' : 'dbz-hp-pip s1';
            pip.className = cls;
          }
        }
      }

      // Ki + Sparking! Overdrive flare
      const kiPct = Math.max(0, Math.min(100, (f.ki / Math.max(0.01, f.maxKi)) * 100));
      const kiEl = this.root.querySelector(`#dbz-${prefix}-ki`);
      const kiTrack = this.root.querySelector(`#dbz-${prefix}-ki-track`);
      const isSparking = Boolean(f.sparkingMode || (f.sparkingChargeTicks || 0) > 10);
      if (kiEl) {
        kiEl.style.width = `${f.sparkingMode ? 100 : kiPct}%`;
        kiEl.classList.toggle('maxed', kiPct >= 95 || isSparking);
        kiEl.classList.toggle('sparking', isSparking);
      }
      if (kiTrack) kiTrack.classList.toggle('sparking', isSparking);

      const stEl = this.root.querySelector(`#dbz-${prefix}-stocks`);
      if (stEl.children.length !== 4) {
        stEl.innerHTML = '<span class="dbz-stock-pip"></span><span class="dbz-stock-pip"></span><span class="dbz-stock-pip"></span><span class="dbz-stock-pip"></span>';
      }
      for (let i = 0; i < 4; i++) {
        stEl.children[i].classList.toggle('on', i < (f.skillStocks || 0));
      }

      // 2v2 Tag Partner Mini-Plate
      const pPlate = this.root.querySelector(`#dbz-${prefix}-partner`);
      if (pPlate) {
        if (!benchMember) {
          pPlate.style.display = 'none';
        } else {
          pPlate.style.display = 'flex';
          const bDef = getFighterDef(benchMember.fighterId);
          const pImg = this.root.querySelector(`#dbz-${prefix}-partner-img`);
          if (pImg && !pImg.src.endsWith(bDef.portraitPath.replace('./', ''))) pImg.src = bDef.portraitPath;
          const pName = this.root.querySelector(`#dbz-${prefix}-partner-name`);
          if (pName) pName.textContent = shortFighterLabel(bDef.id);
          const bMax = Math.max(1, benchMember.maxHp || 1000);
          const bHpPct = Math.max(0, Math.min(100, ((benchMember.hp || 0) / bMax) * 100));
          const bRecPct = Math.max(bHpPct, Math.min(100, (((benchMember.hp || 0) + (benchMember.recoverableHp || 0)) / bMax) * 100));
          this.root.querySelector(`#dbz-${prefix}-partner-hp`).style.width = `${bHpPct}%`;
          this.root.querySelector(`#dbz-${prefix}-partner-rec`).style.width = `${bRecPct}%`;

          // Radial SVG cooldown progress ring (circumference = 2 * pi * 15.5 ~= 97.4)
          const ring = this.root.querySelector(`#dbz-${prefix}-partner-ring`);
          if (ring) {
            const cdFrac = Math.max(0, Math.min(1, (benchMember.tagCooldownTicks || 0) / 240));
            ring.style.strokeDashoffset = (cdFrac * 97.4).toFixed(1);
            ring.style.stroke = cdFrac <= 0.01 ? '#4ade80' : '#38bdf8';
          }
        }
      }
    };

    updateCard('p0', 0, f0, d0, bench[0]);
    updateCard('p1', 1, f1, d1, bench[1]);

    // Highlight ready SVG skill slots
    const me = sim.fighters[localSlot] || f0;
    const rival = sim.fighters[1 - localSlot] || f1;
    const myBench = bench[localSlot];
    const myDef = getFighterDef(me.fighterId);
    this.root.querySelector('#dbz-sk-strike')?.classList.toggle('ready', me.state !== 'hitstun');
    const specSlot = this.root.querySelector('#dbz-sk-special');
    if (specSlot) {
      specSlot.classList.toggle('ready', me.ki >= 1.0 && (me.specialCooldownTicks || 0) === 0);
      specSlot.title = `${me.isAwakened ? myDef.awakenedSpecialName : myDef.specialName}`;
    }
    this.root.querySelector('#dbz-sk-beam')?.classList.toggle('ready', (me.sparkingMode || me.ki >= 1.5) && (me.beamCooldownTicks || 0) === 0);
    this.root.querySelector('#dbz-sk-vanish')?.classList.toggle('ready', me.ki >= 0.75 || (me.skillStocks || 0) >= 1);
    this.root.querySelector('#dbz-sk-awaken')?.classList.toggle('ready', !me.isAwakened && (me.ki >= 2.0 || (me.skillStocks || 0) >= 2));
    if (myBench) {
      this.root.querySelector('#dbz-sk-tag')?.classList.toggle('ready', (myBench.hp || 0) > 0 && (myBench.tagCooldownTicks || 0) === 0);
      this.root.querySelector('#dbz-sk-assist')?.classList.toggle('ready', (myBench.hp || 0) > 0 && (myBench.assistCooldownTicks || 0) === 0);
    }

    const beamClash = sim.beamClash?.clash;
    const meleeClash = sim.meleeClash?.clash;
    const activeClash = beamClash?.active ? beamClash : meleeClash?.active ? meleeClash : null;
    this._clashActive = Boolean(activeClash);

    // Contextual 2-word prompts
    if (this.lobby.style.display === 'none' && !sim.matchOver && !activeClash && !this._introActive) {
      const inGrabTechWindow =
        (me.grabTechWindowTicks || 0) > 0 ||
        ((rival.grabTechWindowTicks || 0) > 0 && rival.grabTargetSlot === me.slot);
      const canPursuit =
        (me.pursuitWindowTicks || 0) > 0 &&
        (rival.hitstunTicks || 0) >= 10 &&
        (rival.launchChainCount || 0) < 2 &&
        me.ki >= 0.35;
      const inHitstun = me.state === 'hitstun' || (me.hitstunTicks || 0) > 0;
      const launchSpd = Math.hypot(me.vel?.x || 0, me.vel?.y || 0, me.vel?.z || 0);

      if (inGrabTechWindow) {
        this.showContextPrompt('THROW BREAK', 900);
      } else if (me.state === 'sonic_sway') {
        this.showContextPrompt('SONIC SWAY', 1000);
      } else if (inHitstun && (me.skillStocks || 0) >= 2 && (me.hitstunTicks || 0) >= 8) {
        this.showContextPrompt('COUNTER BURST', 1200);
      } else if (inHitstun && launchSpd >= 14.0 && !me.isGrounded) {
        this.showContextPrompt('SPACE TECH', 1100);
      } else if (canPursuit) {
        this.showContextPrompt('SHIFT PURSUIT', 1100);
      } else if (!me.isAwakened && (me.skillStocks || 0) >= 2) {
        if (!this._notifiedAwaken) {
          this._notifiedAwaken = true;
          this.callbacks.onUiSound('awaken_ready');
          this.showContextPrompt(`[${getActionGlyph('awaken', this.activeDevice, this.padStyle)}] AWAKEN`, 2000);
        }
      }
    }
    if (me.isAwakened) this._notifiedAwaken = false;

    // Optional FPS telemetry badge (hidden by default unless toggled or ?agent=1)
    const fpsEl = this.root.querySelector('#dbz-fps-badge');
    if (fpsEl) {
      fpsEl.style.display = this.showFpsOverlay ? 'block' : 'none';
      if (this.showFpsOverlay) {
        fpsEl.textContent = rttMs > 0 ? `${rttMs}MS ${fps} FPS` : `${fps} FPS`;
      }
    }

    // Beam / Dragon Rush Clash Banner
    const clashBanner = this.root.querySelector('#dbz-clash-banner');
    const clashTitle = this.root.querySelector('#dbz-clash-title');
    if (activeClash) {
      const calloutEl = this.root.querySelector('#dbz-callout');
      if (calloutEl) {
        clearTimeout(this._calloutTimer);
        calloutEl.style.opacity = '0';
        calloutEl.style.display = 'none';
        calloutEl.textContent = '';
      }
      const promptEl = this.root.querySelector('#dbz-context-prompt');
      if (promptEl) {
        clearTimeout(this._promptTimer);
        promptEl.classList.remove('show');
        promptEl.style.display = 'none';
        promptEl.textContent = '';
        this._lastPromptText = '';
      }
      clashBanner.style.display = 'flex';
      if (clashTitle) {
        clashTitle.textContent = beamClash?.active ? 'BEAM CLASH' : 'RUSH CLASH';
      }
      const pct = Math.round(activeClash.balance01 * 100);
      this.root.querySelector('#dbz-clash-fill').style.width = `${pct}%`;
      this.root.querySelector('#dbz-clash-marker').style.left = `${pct}%`;
    } else {
      clashBanner.style.display = 'none';
    }
  }
}
