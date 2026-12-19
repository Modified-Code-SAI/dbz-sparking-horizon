/**
 * Sparking! ZERO Corner HUD & Bold Manga-Panel Full-Game Orchestrator (v18.0).
 * Strictly enforces:
 *  - hudScreenCoverageRatio <= 0.15, hudWordCount <= 28, maxSingleHudElementWords <= 6, 0 emojis, 0 overlaps
 *  - Illustrated bottom-right Action Dock (7 bespoke anime SVG action tiles + ALT radial peek + cost dots + cooldowns)
 *  - Fixed RMB shoot readiness, Tier-2 Ascend readiness, radialPeek data-glyph & [B] Revenge Counter sync
 *  - K.O. overlay cleanly hides skill dock & onboarding ribbon; click-through Clash banner
 *  - Pre-Match Cinema widescreen overlay (`setIntroCinemaOverlay`)
 *  - Tenkaichi 5-Layer HP Bars, Curved Sparking! Ki Arc SVG, 0-5 Skill Stocks & Shape-Coded Scouter
 */

import { FIGHTERS_DATA } from '../sim/fightersData.mjs';
import { AAA_SVG_ICONS } from './aaa_ui_ux_studio_kit.mjs';
import { injectDBZStudioStyles } from './uiStyles.mjs';
import { buildMobileTouchPadMarkup, bindMobileTouchControls } from './mobileControls.mjs';
import { buildMenuBlade } from './menuBlade.mjs';
import { buildSettingsBlade } from './settingsBlade.mjs';
import { OnboardingRibbonUI } from './onboardingRibbon.mjs';
import { FALLBACK_CELL_DEF, getPortraitObjectPosition } from './mangaHubMenu.mjs';
import { createLoadingScreen } from './loadingScreen.mjs';
import {
  loadProgressionV2,
  saveProgressionV2,
  computeEquippedPerks,
  evaluateAchievements,
  awardFighterMastery,
} from '../modes/progressionSystem.mjs';
import { InputConfigStore } from '../input/inputManager.mjs';

const AUDIO_SAVE_KEY = 'dbz_sparking_horizon_audio_v2';
const LEGACY_AUDIO_SAVE_KEY = 'dbz_sparking_horizon_audio_v1';
const ZONE_CYCLE_ORDER = ['wasteland', 'namek', 'tournament', 'time_chamber', 'cell_games', 'west_city'];
const HP_LAYER_VARS = ['var(--dbz-hp-l0)', 'var(--dbz-hp-l1)', 'var(--dbz-hp-l2)', 'var(--dbz-hp-l3)', 'var(--dbz-hp-l4)'];
const KI_ARC_CIRC = 113.1; // 2 * PI * 18

const ICON_KBM_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h2M10 10h2M14 10h2M7 14h10"/></svg>';
const ICON_PAD_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 8h12a4 4 0 0 1 3.8 5.2l-1 3.2A2.5 2.5 0 0 1 18.4 18a2.5 2.5 0 0 1-2-.9L14.8 15H9.2l-1.6 2.1a2.5 2.5 0 0 1-4.4-.7l-1-3.2A4 4 0 0 1 6 8Z"/><circle cx="15.5" cy="11.5" r="0.9" fill="currentColor"/><circle cx="17.5" cy="13" r="0.9" fill="currentColor"/></svg>';
const SCOUTER_RING_SVG = '<svg viewBox="0 0 46 46" width="46" height="46" fill="none" stroke="currentColor" stroke-width="2"><circle cx="23" cy="23" r="18" stroke-dasharray="14 6" stroke-opacity="0.9"/><path d="M23 2v6M23 38v6M2 23h6M38 23h6"/><circle cx="23" cy="23" r="2.2" fill="currentColor"/></svg>';
const TELE_GOLD_DIAMOND_SVG = '<svg viewBox="0 0 46 46" width="46" height="46" fill="none" stroke="currentColor" stroke-width="2.6"><polygon points="23,4 42,23 23,42 4,23"/><polygon points="23,11 35,23 23,35 11,23" stroke-opacity="0.7"/></svg>';
const TELE_RED_TRIANGLE_SVG = '<svg viewBox="0 0 46 46" width="46" height="46" fill="none" stroke="currentColor" stroke-width="2.6"><polygon points="23,4 43,39 3,39"/><path d="M23 15v12M23 32v2" stroke-width="3" stroke-linecap="round"/></svg>';
const TELE_CYAN_HEXAGON_SVG = '<svg viewBox="0 0 46 46" width="46" height="46" fill="none" stroke="currentColor" stroke-width="2.6"><polygon points="23,4 40,13.5 40,32.5 23,42 6,32.5 6,13.5"/><circle cx="23" cy="23" r="5" stroke-opacity="0.8"/></svg>';
const RADIAL_ICON_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2.4" fill="currentColor"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/></svg>';

/** Bespoke custom inline anime SVG icons for all 7 Action Dock combat tiles (ZERO emojis!) */
export const ACTION_DOCK_SVGS = Object.freeze({
  strike: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 12V7.5a1.5 1.5 0 0 1 3 0V11m0-3a1.5 1.5 0 0 1 3 0V11m0-2a1.4 1.4 0 0 1 2.8 0v4.5a5.5 5.5 0 0 1-5.5 5.5H10a4.5 4.5 0 0 1-4.2-3l-1.3-3.4a1.4 1.4 0 0 1 2.4-1.3L9 13"/><path d="M3 5l2.5 1.5M19 3l-1.5 2.5M21 9l-2.5.8" stroke-width="1.8"/></svg>',
  shoot: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="16.5" cy="9" r="3.4" fill="currentColor" fill-opacity="0.28"/><circle cx="17.5" cy="16.5" r="2.3" fill="currentColor" fill-opacity="0.28"/><path d="M2.5 9h9.5M4.5 6l5.5 1.2M4.5 12l5.5-1.2M3.5 16.5h10"/></svg>',
  special: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="4.4" fill="currentColor" fill-opacity="0.35"/><ellipse cx="12" cy="12" rx="9.5" ry="4.2" transform="rotate(-28 12 12)"/><ellipse cx="12" cy="12" rx="9.5" ry="4.2" transform="rotate(28 12 12)"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3" stroke-linecap="round"/></svg>',
  beam: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="5.5" cy="12" r="3.2" fill="currentColor" fill-opacity="0.4"/><path d="M8.5 9.6L21.5 6.5v11L8.5 14.4Z" fill="currentColor" fill-opacity="0.22"/><path d="M9 12h12.5M13 8.8l8.5-2.1M13 15.2l8.5 2.1"/></svg>',
  vanish: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><polygon points="12,2.5 20,6.8 20,16.2 12,21.5 4,16.2 4,6.8" fill="currentColor" fill-opacity="0.18"/><polygon points="12,6.2 16.5,8.8 16.5,14.5 12,17.5 7.5,14.5 7.5,8.8"/><path d="M12 2.5v3.7M20 6.8l-3.5 2M4 6.8l3.5 2"/></svg>',
  awaken: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 2.2l2.6 5.4 5.2-2.2-2.2 5.8 3.6 3.2-4.8 1.4 1 5.5-5.4-2.8-5.4 2.8 1-5.5-4.8-1.4 3.6-3.2-2.2-5.8 5.2 2.2L12 2.2Z" fill="currentColor" fill-opacity="0.24"/><path d="M12 8.5l1.6 3.5-1.6 4.5-1.6-4.5L12 8.5Z" fill="currentColor"/></svg>',
  charge: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3.5a8.5 8.5 0 0 1 8 5.7M20 4.5v4.7h-4.7"/><path d="M12 20.5a8.5 8.5 0 0 1-8-5.7M4 19.5v-4.7h4.7"/><circle cx="12" cy="12" r="3" fill="currentColor" fill-opacity="0.45"/><path d="M12 7v2M12 15v2M7 12h2M15 12h2"/></svg>',
});

/** Canonical v18.0 Illustrated Action Dock specification (exported for unit tests & DOM builder) */
export const ACTION_DOCK_DEFS = Object.freeze([
  { id: 'dbz-sk-strike', key: 'strike', label: 'MELEE', glyphAction: 'attack', defaultGlyph: 'LMB', tone: 'gold', wide: false, costType: null, costCount: 0, icon: ACTION_DOCK_SVGS.strike },
  { id: 'dbz-sk-shoot', key: 'shoot', label: 'KI BLAST', glyphAction: 'ki', defaultGlyph: 'RMB', tone: 'cyan', wide: true, costType: 'ki', costCount: 1, icon: ACTION_DOCK_SVGS.shoot },
  { id: 'dbz-sk-special', key: 'special', label: 'SPECIAL', glyphAction: 'special', defaultGlyph: 'G', tone: 'cyan', wide: false, costType: 'ki', costCount: 1, icon: ACTION_DOCK_SVGS.special },
  { id: 'dbz-sk-beam', key: 'beam', label: 'BEAM', glyphAction: 'superBeam', defaultGlyph: 'Q', tone: 'cyan', wide: false, costType: 'ki', costCount: 2, icon: ACTION_DOCK_SVGS.beam },
  { id: 'dbz-sk-vanish', key: 'vanish', label: 'GUARD', glyphAction: 'guardVanish', defaultGlyph: 'F', tone: 'gold', wide: false, costType: 'ki', costCount: 1, icon: ACTION_DOCK_SVGS.vanish },
  { id: 'dbz-sk-awaken', key: 'awaken', label: 'ASCEND', glyphAction: 'awaken', defaultGlyph: 'R', tone: 'gold', wide: false, costType: 'stock', costCount: 1, icon: ACTION_DOCK_SVGS.awaken },
  { id: 'dbz-sk-charge', key: 'charge', label: 'CHARGE', glyphAction: 'kiCharge', defaultGlyph: 'E', tone: 'gold', wide: false, costType: null, costCount: 0, icon: ACTION_DOCK_SVGS.charge },
]);

/**
 * Pure deterministic evaluator for all 7 Action Dock readiness states, Tier-1/Tier-2 Ascension rules,
 * RMB Ki-Blast affordability, and normalized cooldown curtain percentages (0..100).
 */
export function evaluateSkillDockReadiness(me = {}) {
  const state = me.state || 'idle';
  const alive = state !== 'ko';
  const actionable = alive && state !== 'hitstun';
  const ki = Number(me.ki || 0);
  const stocks = Number(me.skillStocks || 0);
  const isSpark = Boolean(me.sparkingMode || (me.sparkingTicks || 0) > 0);
  const specCd = Math.max(0, Number(me.specialCooldownTicks || 0));
  const beamCd = Math.max(0, Number(me.beamCooldownTicks || 0));
  const tier = Number(me.transformTier !== undefined ? me.transformTier : (me.isAwakened ? 1 : 0));

  const awakenMaxed = tier >= 2;
  const canTier1 = stocks >= 1 || ki >= 2.0;
  const canTier2 = stocks >= 2 || (stocks >= 1 && ki >= 3.0);
  const awakenReady = alive && !awakenMaxed && (tier <= 0 ? canTier1 : canTier2);

  return {
    strike: { ready: actionable, cooldownPct: 0, activeFlare: state === 'attack_rush' || state === 'attack_heavy', maxed: false },
    shoot: { ready: actionable && (ki >= 0.18 || isSpark), cooldownPct: 0, activeFlare: false, maxed: false },
    special: { ready: actionable && (ki >= 1.0 || isSpark) && specCd === 0, cooldownPct: Math.min(100, Math.round((specCd / 90) * 100)), activeFlare: false, maxed: false },
    beam: { ready: actionable && (ki >= 1.5 || isSpark) && beamCd === 0, cooldownPct: Math.min(100, Math.round((beamCd / 150) * 100)), activeFlare: isSpark && beamCd === 0, maxed: false },
    vanish: { ready: alive && (ki >= 0.5 || stocks >= 1 || state === 'guard'), cooldownPct: 0, activeFlare: state === 'guard' || state === 'sonic_sway', maxed: false },
    awaken: { ready: awakenReady, cooldownPct: 0, activeFlare: awakenReady && stocks >= (tier === 0 ? 1 : 2), maxed: awakenMaxed, stockDots: tier >= 1 ? 2 : 1 },
    charge: { ready: actionable, cooldownPct: 0, activeFlare: state === 'ki_charge' || isSpark, maxed: false },
  };
}

const stripHudEmojis = (s) => String(s || '').replace(/\p{Extended_Pictographic}/gu, '').trim();

function resolveFighterDef(id) {
  if (id === 'cell' && !FIGHTERS_DATA.cell) return FALLBACK_CELL_DEF;
  return FIGHTERS_DATA[id] || FIGHTERS_DATA.goku;
}

function buildKiArcHtml(prefix) {
  return `
    <div class="dbz-ki-arc-wrap" id="dbz-${prefix}-ki-wrap">
      <svg class="dbz-ki-arc-svg" viewBox="0 0 46 46" aria-hidden="true">
        <circle class="dbz-ki-arc-bg" cx="23" cy="23" r="18" stroke-dasharray="84.8 113.1" transform="rotate(135 23 23)" />
        <circle class="dbz-ki-arc-fill" id="dbz-${prefix}-ki" cx="23" cy="23" r="18" stroke-dasharray="${KI_ARC_CIRC}" stroke-dashoffset="${KI_ARC_CIRC * 0.6}" transform="rotate(135 23 23)" />
      </svg>
      <span class="dbz-ki-arc-num" id="dbz-${prefix}-ki-num">2</span>
    </div>
  `;
}

function buildActionDockHtml() {
  const slots = ACTION_DOCK_DEFS.map((def) => {
    const dots = def.costType
      ? `<span class="dbz-skill-costs" data-cost-for="${def.key}">${Array.from({ length: def.costCount }, () => `<i class="dbz-cost-dot ${def.costType}"></i>`).join('')}</span>`
      : '';
    return `
      <div class="dbz-skill-slot ${def.tone === 'cyan' ? 'cyan' : ''} ${def.wide ? 'wide' : ''}" id="${def.id}" data-skill-key="${def.key}">
        <span class="dbz-skill-key" data-glyph="${def.glyphAction}">${def.defaultGlyph}</span>
        ${dots}
        <span class="dbz-skill-icon" aria-hidden="true">${def.icon}</span>
        <span class="dbz-skill-lbl">${def.label}</span>
        <div class="dbz-skill-cd" id="${def.id}-cd"></div>
      </div>
    `;
  }).join('');

  return `
    <div class="dbz-skill-dock" id="dbz-skill-dock">
      <div class="dbz-device-pill" id="dbz-device-pill" title="Active Input Device">
        <span id="dbz-device-icon">${ICON_KBM_SVG}</span>
      </div>
      ${slots}
      <button class="dbz-skill-slot peek-btn" id="dbz-sk-radial" type="button" title="Hold Technique Wheel">
        <span class="dbz-skill-key" data-glyph="radialPeek">ALT</span>
        <span class="dbz-skill-icon" aria-hidden="true">${RADIAL_ICON_SVG}</span>
      </button>
    </div>
  `;
}

function resolveTierLabel(f, def) {
  const tier = Number(f.transformTier || (f.isAwakened ? 1 : 0));
  if (tier <= 0 && !f.isAwakened) return '';
  if (f.fighterId === 'cell') return tier >= 2 ? 'S.PERF' : 'PERF+';
  if (f.fighterId === 'frieza') return tier >= 2 ? 'GOLD' : 'FULL';
  if (f.fighterId === 'piccolo') return tier >= 2 ? 'AWKN' : 'MAX';
  if (f.fighterId === 'gohan') return tier >= 2 || def.isSSJ2 ? 'SSJ2' : 'SSJ';
  return tier >= 2 ? 'SSJ2' : 'SSJ';
}

export function loadAudioSettings() {
  const defaults = { master: 0.85, music: 0.82, sfx: 0.90, voice: 0.78, voiceChatterLevel: 'reduced' };
  try {
    const raw = localStorage.getItem(AUDIO_SAVE_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      return {
        master: Number.isFinite(p.master) ? p.master : defaults.master,
        music: Number.isFinite(p.music) ? p.music : defaults.music,
        sfx: Number.isFinite(p.sfx) ? p.sfx : defaults.sfx,
        voice: Number.isFinite(p.voice) ? p.voice : defaults.voice,
        voiceChatterLevel: ['reduced', 'classic', 'minimal'].includes(p.voiceChatterLevel) ? p.voiceChatterLevel : defaults.voiceChatterLevel,
      };
    }
    const legacy = localStorage.getItem(LEGACY_AUDIO_SAVE_KEY);
    if (legacy) {
      const p = JSON.parse(legacy);
      return {
        master: Number.isFinite(p.master) ? p.master : defaults.master,
        music: Number.isFinite(p.music) ? p.music : defaults.music,
        sfx: Number.isFinite(p.sfx) ? p.sfx : defaults.sfx,
        voice: defaults.voice,
        voiceChatterLevel: defaults.voiceChatterLevel,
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

export class DBZBattleHud {
  constructor(callbacks = {}) {
    this.callbacks = {
      onStartSolo: () => {},
      onStartCampaign: () => {},
      onStartTournament: () => {},
      onStartTraining: () => {},
      onStartSurvival: () => {},
      onStartCoopRaid: null,
      onMenuStageChange: () => {},
      onSummonShenron: null,
      onPreviewTransform: () => {},
      onCopyInviteLink: () => {},
      onRematch: null,
      onCancelRoom: () => {},
      onLobbyUpdate: () => {},
      onLobbyReady: () => {},
      onOnlineEnter: () => {},
      onSkipIntro: null,
      onControlPresetChange: () => {},
      onPreviewFighter: () => {},
      onQuickMatch: () => {},
      onCreateRoom: () => {},
      onJoinRoom: () => {},
      onRefreshRooms: async () => [],
      onRelayUrlChange: () => {},
      onSwitchZone: () => {},
      onCycleMood: () => {},
      onQualityChange: () => {},
      onVolumeChange: () => {},
      onAudioSettingsChange: () => {},
      onUiSound: () => {},
      onRestart: () => {},
      onContinueMode: () => {},
      onReturnToTitle: () => {},
      onTouchInput: () => {},
      onTouchAnalog: () => {},
      onTagSwitch: () => {},
      onUpgradePerk: () => {},
      onToggleLockOn: () => {},
      onA11yChange: () => {},
      onTrainingConfigChange: () => {},
      onResetTrainingPositions: () => {},
      ...callbacks,
    };

    this.progression = loadProgressionV2();
    this.audioSettings = loadAudioSettings();
    this.inputStore = new InputConfigStore();
    this.showFpsOverlay = new URLSearchParams(window.location.search).get('agent') === '1';
    this.synth = {
      hover: () => this.callbacks.onUiSound('hover'),
      confirm: () => this.callbacks.onUiSound('confirm'),
      back: () => this.callbacks.onUiSound('back'),
    };

    this._lastPromptText = '';
    this._promptTimer = null;
    this._calloutTimer = null;
    this._subtitleTimer = null;
    this._toastTimer = null;
    this._banterTimer = null;
    this._netBannerTimer = null;
    this._clashActive = false;
    this._koVisible = false;
    this._introCinemaActive = false;
    this._lastComboHits = 0;
    this._lastLockOnState = { isLockOn: true, isFreeRoam: false };
    this._radialOpen = false;
    this._lastSparkState = [false, false];

    injectDBZStudioStyles();
    this._applyA11yClasses(this.inputStore.a11y);
    this._buildDom();

    // Cooperate seamlessly with the 0ms inline manga boot loader in index.html
    this.loadingScreen = createLoadingScreen();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        const st = this.loadingScreen.getState();
        if (!st.hidden && !st.wiping) {
          this.loadingScreen.setProgress(100, 'ARENA READY');
          this.loadingScreen.hideWithWipe();
        }
      });
    }
  }

  _applyA11yClasses(a11y) {
    document.body.classList.remove('cb-protanopia', 'cb-deuteranopia', 'cb-tritanopia', 'dbz-reduced-flash');
    if (a11y?.colorblindMode === 'protanopia') document.body.classList.add('cb-protanopia');
    if (a11y?.colorblindMode === 'deuteranopia') document.body.classList.add('cb-deuteranopia');
    if (a11y?.colorblindMode === 'tritanopia') document.body.classList.add('cb-tritanopia');
    if (a11y?.reducedFlash) document.body.classList.add('dbz-reduced-flash');
  }

  _buildDom() {
    this.root = document.createElement('div');
    this.root.className = 'dbz-root aaa-hud-root';
    this.root.innerHTML = `
      <div class="dbz-top-hud aaa-hud-root" id="dbz-top-hud">
        <div class="dbz-side-stack">
          <div class="dbz-fighter-card" id="dbz-p0-card">
            <div class="dbz-portrait-frame">
              <img class="dbz-portrait" id="dbz-p0-img" src="./assets/ui/portrait_goku.png" alt="Player" />
            </div>
            <div class="dbz-bars">
              <div class="dbz-name-row">
                <span class="dbz-fname" id="dbz-p0-name">GOKU</span>
                <span class="dbz-ssj-tag" id="dbz-p0-ssj">SSJ</span>
                <span class="dbz-spark-tag" id="dbz-p0-spark">SPARKING!</span>
              </div>
              <div class="dbz-hp-track">
                <div class="dbz-hp-under" id="dbz-p0-hp-under"></div>
                <div class="dbz-hp-trail" id="dbz-p0-hp-trail"></div>
                <div class="dbz-hp-fill" id="dbz-p0-hp-fill"></div>
              </div>
              <div class="dbz-hp-meta">
                <div class="dbz-hp-pips" id="dbz-p0-pips"></div>
                <div class="dbz-stocks" id="dbz-p0-stocks"></div>
              </div>
            </div>
            ${buildKiArcHtml('p0')}
          </div>
          <div class="dbz-ally-card" id="dbz-ally-card">
            <img id="dbz-ally-img" src="./assets/ui/portrait_gohan.png" alt="Ally" />
            <div class="dbz-ally-bars">
              <span class="dbz-ally-name" id="dbz-ally-name">ALLY</span>
              <div class="dbz-ally-hp"><div id="dbz-ally-hp-fill"></div></div>
            </div>
          </div>
          <div class="dbz-bench-row" id="dbz-p0-bench"></div>
          <div class="dbz-dball-row" id="dbz-p0-dballs">
            <span class="dbz-dball-pip"></span><span class="dbz-dball-pip"></span><span class="dbz-dball-pip"></span>
            <span class="dbz-dball-surge">SURGE</span>
          </div>
        </div>

        <div class="dbz-center-top">
          <div class="dbz-timer-box" id="dbz-timer">180</div>
          <button class="dbz-fly-pill" id="dbz-fly-pill" type="button" title="Toggle Lock-On / Free-Fly">[TAB]·LOCK</button>
          <div class="dbz-net-pill" id="dbz-net-pill">0MS · RB 0F</div>
          <div class="dbz-boss-bar" id="dbz-boss-bar">
            <div class="dbz-boss-head">
              <span id="dbz-boss-name">RAID BOSS</span>
              <span class="dbz-boss-phase" id="dbz-boss-phase">P1/3</span>
            </div>
            <div class="dbz-boss-stagger-track"><div class="dbz-boss-stagger-fill" id="dbz-boss-stagger"></div></div>
          </div>
          <div class="dbz-net-banner" id="dbz-net-banner"></div>
          <div class="dbz-fps-badge" id="dbz-fps-badge" title="Pause / Settings (Esc)">60 FPS</div>
        </div>

        <button class="dbz-mobile-menu-btn" id="dbz-mobile-menu-btn" type="button">MENU</button>

        <div class="dbz-side-stack right">
          <div class="dbz-fighter-card right" id="dbz-p1-card">
            <div class="dbz-portrait-frame">
              <img class="dbz-portrait" id="dbz-p1-img" src="./assets/ui/portrait_vegeta.png" alt="Rival" />
            </div>
            <div class="dbz-bars">
              <div class="dbz-name-row">
                <span class="dbz-fname" id="dbz-p1-name">VEGETA</span>
                <span class="dbz-ssj-tag" id="dbz-p1-ssj">SSJ</span>
                <span class="dbz-spark-tag" id="dbz-p1-spark">SPARKING!</span>
              </div>
              <div class="dbz-hp-track">
                <div class="dbz-hp-under" id="dbz-p1-hp-under"></div>
                <div class="dbz-hp-trail" id="dbz-p1-hp-trail"></div>
                <div class="dbz-hp-fill" id="dbz-p1-hp-fill"></div>
              </div>
              <div class="dbz-hp-meta">
                <div class="dbz-hp-pips" id="dbz-p1-pips"></div>
                <div class="dbz-stocks" id="dbz-p1-stocks"></div>
              </div>
            </div>
            ${buildKiArcHtml('p1')}
          </div>
          <div class="dbz-bench-row" id="dbz-p1-bench"></div>
          <div class="dbz-dball-row" id="dbz-p1-dballs">
            <span class="dbz-dball-pip"></span><span class="dbz-dball-pip"></span><span class="dbz-dball-pip"></span>
            <span class="dbz-dball-surge">SURGE</span>
          </div>
        </div>
      </div>

      <div class="dbz-cinema-overlay" id="dbz-cinema-overlay" aria-hidden="true">
        <div class="dbz-cinema-bar top"></div>
        <div class="dbz-cinema-bar bottom"></div>
        <div class="dbz-cinema-slash" id="dbz-cinema-slash">
          <div class="dbz-cinema-slash-inner">
            <div class="dbz-cinema-zone" id="dbz-cinema-zone">CELL GAMES RING</div>
            <div class="dbz-cinema-matchup" id="dbz-cinema-matchup">
              <span id="dbz-cinema-p1">GOKU</span>
              <span class="dbz-cinema-vs" id="dbz-cinema-vs">VS</span>
              <span id="dbz-cinema-p2">PERFECT CELL</span>
            </div>
          </div>
        </div>
        <button class="dbz-cinema-skip" id="dbz-cinema-skip-btn" type="button">SKIP [SPACE / CLICK]</button>
      </div>

      <div class="dbz-combo-box" id="dbz-combo-box">
        <div class="dbz-combo-hits" id="dbz-combo-hits">2 HITS</div>
        <div class="dbz-combo-dmg" id="dbz-combo-dmg">180 DMG</div>
      </div>

      <div class="dbz-trial-bar" id="dbz-trial-bar">
        <span id="dbz-trial-text" style="color:#fff;"></span>
        <button class="dbz-pill gold" id="btn-next-trial" style="flex:0;padding:3px 9px;font-size:9px;display:none;" type="button">NEXT TRIAL</button>
      </div>
      <div class="dbz-input-tape" id="dbz-input-tape"></div>

      <div class="dbz-callout" id="dbz-callout" style="display:none;"></div>
      <div class="dbz-reticle aaa-reticle" id="dbz-reticle">
        ${SCOUTER_RING_SVG}
        <span class="dbz-scouter-tele gold">${TELE_GOLD_DIAMOND_SVG}</span>
        <span class="dbz-scouter-tele red">${TELE_RED_TRIANGLE_SVG}</span>
        <span class="dbz-scouter-tele cyan">${TELE_CYAN_HEXAGON_SVG}</span>
        <span class="dbz-scouter-dist" id="dbz-scouter-dist"></span>
      </div>
      <div class="dbz-free-crosshair aaa-reticle" id="dbz-free-crosshair">${AAA_SVG_ICONS.reticle}</div>
      <div class="dbz-banter-pill" id="dbz-banter-pill">
        <img class="dbz-banter-avatar" id="dbz-banter-img" src="./assets/ui/portrait_vegeta.png" alt="" />
        <div class="dbz-banter-body">
          <span class="dbz-banter-speaker" id="dbz-banter-speaker">VEGETA</span>
          <div class="dbz-banter-lines" id="dbz-banter-lines"></div>
        </div>
      </div>
      <div class="dbz-subtitle-bar" id="dbz-subtitle-bar"></div>
      <div class="dbz-context-prompt" id="dbz-context-prompt" style="display:none;"></div>
      <div class="dbz-toast" id="dbz-toast"></div>

      <div class="dbz-clash-banner" id="dbz-clash-banner">
        <div class="dbz-clash-title" id="dbz-clash-title">BEAM CLASH</div>
        <div class="dbz-clash-track">
          <div class="dbz-clash-fill" id="dbz-clash-fill"></div>
          <div class="dbz-clash-marker" id="dbz-clash-marker"></div>
        </div>
        <div style="display:flex;gap:10px;">
          <button class="dbz-btn" style="padding:8px 16px;font-size:12px;" id="dbz-clash-mash-btn">MASH [SPACE]</button>
          <button class="dbz-btn sec" style="padding:8px 14px;font-size:11px;" id="dbz-clash-surge-btn">SURGE [E]</button>
        </div>
      </div>

      <div class="dbz-radial-wheel" id="dbz-radial-wheel">
        <div class="dbz-radial-core">TECH</div>
        <div class="dbz-radial-node n-top" id="dbz-rad-transform">[R] ASCEND</div>
        <div class="dbz-radial-node n-right" id="dbz-rad-beam">[Q] ULTIMATE</div>
        <div class="dbz-radial-node n-bottom" id="dbz-rad-revenge">[B] REVENGE</div>
        <div class="dbz-radial-node n-left" id="dbz-rad-special">[G] SPECIAL</div>
      </div>

      ${buildActionDockHtml()}

      ${buildMobileTouchPadMarkup()}

      <div class="dbz-ko-overlay" id="dbz-ko-overlay">
        <div class="dbz-ko-card" id="dbz-ko-card">
          <div class="dbz-ko-header">
            <div>
              <div class="dbz-ko-title" id="dbz-ko-title">VICTORY</div>
              <div class="dbz-ko-sub" id="dbz-ko-sub">GOKU WINS</div>
            </div>
            <div class="dbz-rank-badge" id="dbz-ko-rank">S</div>
          </div>
          <div class="dbz-ko-stats" id="dbz-ko-stats"></div>
          <div class="dbz-ko-actions">
            <button class="dbz-btn" id="btn-ko-continue" style="display:none;" type="button">NEXT BATTLE</button>
            <button class="dbz-btn" id="btn-ko-rematch" type="button">REMATCH [ENTER]</button>
            <button class="dbz-btn sec" id="btn-ko-arena" type="button">NEXT ARENA</button>
            <button class="dbz-btn sec" id="btn-ko-title" type="button">MAIN MENU</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(this.root);

    this.menuBlade = buildMenuBlade({
      progression: this.progression,
      onSaveProgression: () => saveProgressionV2(this.progression),
      onPreviewFighter: (fid, alt, meta) => this.callbacks.onPreviewFighter(fid, alt, meta),
      onPreviewTransform: (fid, tier, alt) => this.callbacks.onPreviewTransform(fid, tier, alt),
      onMenuStageChange: (stage, meta) => this.callbacks.onMenuStageChange(stage, meta),
      onSwitchZone: (z) => this.callbacks.onSwitchZone(z),
      onStartVs: (cfg) => {
        this.hideLobby();
        this.callbacks.onStartSolo({ ...cfg, perks: this.getActivePerks() });
        this.showContextPrompt('[E] CHARGE KI', 1800);
      },
      onStartCoopRaid: this.callbacks.onStartCoopRaid
        ? (cfg) => {
          this.hideLobby();
          this.callbacks.onStartCoopRaid({ ...cfg, perks: this.getActivePerks() });
        }
        : null,
      onStartCampaign: (ch) => {
        this.hideLobby();
        this.callbacks.onStartCampaign(ch, this.getActivePerks());
      },
      onStartTournament: (cfg) => {
        this.hideLobby();
        this.callbacks.onStartTournament(cfg, this.getActivePerks());
      },
      onStartTraining: (cfg) => {
        this.hideLobby();
        this.callbacks.onStartTraining(cfg, this.getActivePerks());
      },
      onStartSurvival: (cfg) => {
        this.hideLobby();
        this.callbacks.onStartSurvival(cfg, this.getActivePerks());
      },
      onQuickMatch: (cfg) => this.callbacks.onQuickMatch(cfg),
      onCreateRoom: (cfg) => this.callbacks.onCreateRoom(cfg),
      onJoinRoom: (cfg) => this.callbacks.onJoinRoom(cfg),
      onRefreshRooms: () => this.callbacks.onRefreshRooms(),
      onRelayUrlChange: (url) => this.callbacks.onRelayUrlChange(url),
      onCancelRoom: () => this.callbacks.onCancelRoom(),
      onLobbyUpdate: (cfg) => this.callbacks.onLobbyUpdate(cfg),
      onLobbyReady: (ready) => this.callbacks.onLobbyReady(ready),
      onOnlineEnter: (cfg) => this.callbacks.onOnlineEnter(cfg),
      onCopyInviteLink: (url, code) => this.callbacks.onCopyInviteLink(url, code),
      onSummonShenron: this.callbacks.onSummonShenron,
      onRematch: this.callbacks.onRematch,
      onOpenOptions: () => this.toggleSettings(true),
      onUpgradePerk: () => this.callbacks.onUpgradePerk(this.getActivePerks()),
      onUiSound: (k, m) => this.callbacks.onUiSound(k, m),
      synth: this.synth,
    });
    this.lobby = this.menuBlade.el;
    this.lobby.classList.add('aaa-blade-screen');
    document.body.appendChild(this.lobby);

    this.settingsBlade = buildSettingsBlade({
      audioSettings: this.audioSettings,
      inputStore: this.inputStore,
      showFpsOverlay: this.showFpsOverlay,
      onResume: () => this.toggleSettings(false),
      onRestart: () => { this.toggleSettings(false); this.callbacks.onRestart(); },
      onReturnToTitle: () => { this.toggleSettings(false); this.hideMatchResult(); this.callbacks.onReturnToTitle(); },
      onQualityChange: (q) => this.callbacks.onQualityChange(q),
      onAudioChange: (cfg) => {
        this.audioSettings = cfg;
        saveAudioSettings(cfg);
        this.callbacks.onAudioSettingsChange(cfg);
        this.callbacks.onVolumeChange(cfg.master);
      },
      onFpsToggle: (v) => { this.showFpsOverlay = v; },
      onA11yChange: (a11y) => {
        this._applyA11yClasses(a11y);
        this.callbacks.onA11yChange(a11y);
      },
      onKeybindChange: () => this.syncSkillGlyphs(),
      onControlPresetChange: (preset) => {
        this.syncSkillGlyphs();
        this.callbacks.onControlPresetChange(preset);
      },
      onTrainingConfigChange: (cfg) => this.callbacks.onTrainingConfigChange(cfg),
      onResetTrainingPositions: () => this.callbacks.onResetTrainingPositions(),
      synth: this.synth,
    });
    this.settings = this.settingsBlade.el;
    this.settings.classList.add('aaa-blade-screen');
    document.body.appendChild(this.settings);

    this.onboardingRibbon = new OnboardingRibbonUI(this.root, {
      inputStore: this.inputStore,
      onComplete: () => {
        this.callbacks.onUiSound('capsule_upgrade');
        this.showContextPrompt('DRILL COMPLETE', 1600);
      },
      onSkip: () => this.synth.back(),
    });

    this._bindCoreEvents();
    this.syncSkillGlyphs();
    this._syncHudVisibility(false);
  }

  _bindCoreEvents() {
    this.root.querySelector('#dbz-clash-mash-btn').addEventListener('click', () => this.callbacks.onTouchInput('clashMash', true));
    this.root.querySelector('#dbz-clash-surge-btn').addEventListener('click', () => this.callbacks.onTouchInput('clashSurge', true));
    this.root.querySelector('#dbz-fly-pill')?.addEventListener('click', () => { this.synth.hover(); this.callbacks.onToggleLockOn(); });
    this.root.querySelector('#dbz-fps-badge')?.addEventListener('click', () => this.toggleSettings());
    this.root.querySelector('#dbz-mobile-menu-btn')?.addEventListener('click', () => { this.synth.hover(); this.toggleSettings(); });
    this.root.querySelector('#dbz-sk-radial')?.addEventListener('click', () => {
      this.synth.hover();
      this.setRadialPeekOpen(!this._radialOpen);
    });
    this.root.querySelector('#dbz-cinema-skip-btn')?.addEventListener('click', () => {
      this.synth.confirm();
      if (typeof this.callbacks.onSkipIntro === 'function') {
        this.callbacks.onSkipIntro();
      } else {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true }));
      }
      this.setIntroCinemaOverlay({ active: false });
    });

    this.root.querySelector('#btn-ko-continue')?.addEventListener('click', () => {
      this.synth.confirm();
      this.hideMatchResult();
      this.callbacks.onContinueMode();
    });
    this.root.querySelector('#btn-ko-rematch')?.addEventListener('click', () => {
      this.synth.confirm();
      this.hideMatchResult();
      if (typeof this.callbacks.onRematch === 'function') this.callbacks.onRematch();
      else this.callbacks.onRestart();
    });
    this.root.querySelector('#btn-ko-arena')?.addEventListener('click', () => {
      this.synth.confirm();
      this.hideMatchResult();
      const cur = this.menuBlade.state.zoneId;
      const next = ZONE_CYCLE_ORDER[(ZONE_CYCLE_ORDER.indexOf(cur) + 1) % ZONE_CYCLE_ORDER.length];
      this.menuBlade.state.zoneId = next;
      this.callbacks.onSwitchZone(next);
    });
    this.root.querySelector('#btn-ko-title')?.addEventListener('click', () => {
      this.synth.back();
      this.hideMatchResult();
      this.callbacks.onReturnToTitle();
    });

    bindMobileTouchControls(
      this.root,
      (key, pressed) => this.callbacks.onTouchInput(key, pressed),
      (mx, mz) => this.callbacks.onTouchAnalog(mx, mz)
    );

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Alt' && this.lobby.style.display === 'none' && this.settings.style.display === 'none' && !this._koVisible && !this._introCinemaActive) {
        this.setRadialPeekOpen(true);
      }
      const koOverlay = this.root.querySelector('#dbz-ko-overlay');
      const koVisible = koOverlay && koOverlay.style.display === 'flex';
      if (e.key === 'Enter' && koVisible && this.lobby.style.display === 'none' && this.settings.style.display === 'none') {
        e.preventDefault();
        this.synth.confirm();
        this.hideMatchResult();
        const contBtn = this.root.querySelector('#btn-ko-continue');
        if (contBtn && contBtn.style.display !== 'none') this.callbacks.onContinueMode();
        else if (typeof this.callbacks.onRematch === 'function') this.callbacks.onRematch();
        else this.callbacks.onRestart();
        return;
      }
      if (e.key === 'Escape' && this.lobby.style.display === 'none') {
        this.synth.back();
        this.toggleSettings();
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.key === 'Alt') this.setRadialPeekOpen(false);
    });
  }

  /**
   * Renders the v18.0 widescreen Pre-Match Anime Cinema letterbox + dramatic VS nameplate slash
   * while cleanly hiding combat HUD bars until `FIGHT!`.
   */
  setIntroCinemaOverlay({ active = false, p1Name = '', p2Name = '', zoneName = '', beatIndex = 0 } = {}) {
    const nextActive = Boolean(active && this.lobby.style.display === 'none');
    const changed = nextActive !== this._introCinemaActive;
    this._introCinemaActive = nextActive;

    const overlay = this.root.querySelector('#dbz-cinema-overlay');
    if (overlay) {
      overlay.classList.toggle('active', nextActive);
      overlay.setAttribute('aria-hidden', nextActive ? 'false' : 'true');
      if (nextActive) {
        const zEl = overlay.querySelector('#dbz-cinema-zone');
        const p1El = overlay.querySelector('#dbz-cinema-p1');
        const p2El = overlay.querySelector('#dbz-cinema-p2');
        const vsEl = overlay.querySelector('#dbz-cinema-vs');
        const cleanP1 = stripHudEmojis(p1Name || 'GOKU').toUpperCase();
        const cleanP2 = stripHudEmojis(p2Name || 'RIVAL').toUpperCase();
        const cleanZone = stripHudEmojis(zoneName || 'ARENA').toUpperCase();
        if (zEl) zEl.textContent = cleanZone;
        if (beatIndex === 0) {
          if (p1El) { p1El.textContent = cleanP1; p1El.style.display = 'inline'; }
          if (vsEl) vsEl.style.display = 'none';
          if (p2El) p2El.style.display = 'none';
        } else if (beatIndex === 1) {
          if (p1El) p1El.style.display = 'none';
          if (vsEl) vsEl.style.display = 'none';
          if (p2El) { p2El.textContent = cleanP2; p2El.style.display = 'inline'; }
        } else {
          if (p1El) { p1El.textContent = cleanP1; p1El.style.display = 'inline'; }
          if (vsEl) vsEl.style.display = 'inline-block';
          if (p2El) { p2El.textContent = cleanP2; p2El.style.display = 'inline'; }
        }
      }
    }

    if (changed) {
      if (nextActive) this.clearCallout();
      this._syncHudVisibility(this.lobby.style.display === 'none' && !nextActive);
    }
  }

  setRadialPeekOpen(open) {
    this._radialOpen = Boolean(open && this.lobby.style.display === 'none' && !this._koVisible && !this._introCinemaActive);
    const wheel = this.root.querySelector('#dbz-radial-wheel');
    if (wheel) wheel.classList.toggle('show', this._radialOpen);
  }

  setNetTelemetry({ active = false, rttMs = 0, rollbackFrames = 0, transport = '' } = {}) {
    const pill = this.root.querySelector('#dbz-net-pill');
    if (!pill) return;
    if (!active || this.lobby.style.display !== 'none' || this._introCinemaActive) {
      pill.style.display = 'none';
      return;
    }
    const ms = Math.max(1, Math.round(rttMs || 0));
    const rb = Math.max(0, Math.round(rollbackFrames || 0));
    const tag = transport === 'webrtc' ? 'P2P' : transport === 'broadcast' ? 'BC' : 'NET';
    pill.textContent = `${tag} ${ms}MS · RB ${rb}F`;
    pill.style.display = 'block';
  }

  syncSkillGlyphs() {
    this.root.querySelectorAll('[data-glyph]').forEach((el) => {
      el.textContent = this.inputStore.getGlyph(el.dataset.glyph);
    });
    const g = (a) => this.inputStore.getGlyph(a);
    const setRad = (id, txt) => { const el = this.root.querySelector(id); if (el) el.textContent = txt; };
    setRad('#dbz-rad-transform', `[${g('awaken')}] ASCEND`);
    setRad('#dbz-rad-beam', `[${g('superBeam')}] ULTIMATE`);
    setRad('#dbz-rad-special', `[${g('special')}] SPECIAL`);
    setRad('#dbz-rad-revenge', `[${g('revengeCounter')}] REVENGE`);

    const isPad = this.inputStore.activeDevice === 'gamepad';
    const devPill = this.root.querySelector('#dbz-device-pill');
    const devIcon = this.root.querySelector('#dbz-device-icon');
    if (devPill) devPill.classList.toggle('pad', isPad);
    if (devIcon) devIcon.innerHTML = isPad ? ICON_PAD_SVG : ICON_KBM_SVG;
    this.setFlightMode(this._lastLockOnState.isLockOn, this._lastLockOnState.isFreeRoam);
    this.settingsBlade.setGamepadBadge(this.inputStore.activeDevice);
    this.onboardingRibbon?.render();
  }

  getActivePerks() {
    return computeEquippedPerks(this.progression);
  }

  _syncHudVisibility(gameplayVisible) {
    const showCombat = Boolean(gameplayVisible && !this._introCinemaActive);
    const disp = showCombat ? '' : 'none';
    const topHud = this.root.querySelector('#dbz-top-hud');
    const dock = this.root.querySelector('#dbz-skill-dock');
    if (topHud) topHud.style.display = disp;
    if (dock) dock.style.display = showCombat && !this._koVisible ? '' : 'none';
    if (!showCombat) {
      this.setRadialPeekOpen(false);
      this.root.querySelector('#dbz-combo-box').style.display = 'none';
      this.root.querySelector('#dbz-trial-bar').style.display = 'none';
      this.root.querySelector('#dbz-input-tape').style.display = 'none';
      this.root.querySelector('#dbz-subtitle-bar').style.display = 'none';
      this.root.querySelector('#dbz-free-crosshair').style.display = 'none';
      this.root.querySelector('#dbz-net-pill').style.display = 'none';
      this.clearBanter();
      this.onboardingRibbon?.setVisible(false);
    } else {
      this.onboardingRibbon?.setVisible(!this._koVisible);
    }
  }

  setFlightMode(isLockOn, isFreeRoam = false) {
    this._lastLockOnState = { isLockOn: Boolean(isLockOn), isFreeRoam: Boolean(isFreeRoam) };
    const pill = this.root.querySelector('#dbz-fly-pill');
    const crosshair = this.root.querySelector('#dbz-free-crosshair');
    const lockGlyph = this.inputStore?.getGlyph?.('lockOn') || 'TAB';
    if (pill) {
      pill.textContent = isFreeRoam ? `[${lockGlyph}]·ROAM` : isLockOn ? `[${lockGlyph}]·LOCK` : `[${lockGlyph}]·FLY`;
      pill.classList.toggle('free', !isLockOn || isFreeRoam);
    }
    if (crosshair) {
      crosshair.style.display = (!isLockOn && !this._introCinemaActive && this.lobby.style.display === 'none' && this.root.style.display !== 'none') ? 'block' : 'none';
    }
  }

  clearBanter() {
    clearTimeout(this._banterTimer);
    const el = this.root.querySelector('#dbz-banter-pill');
    if (el) el.style.display = 'none';
  }

  showBanter(speakerId, text, durationMs = 2800) {
    if (!text || this.lobby.style.display !== 'none' || this.root.style.display === 'none' || this._clashActive) return;
    const pill = this.root.querySelector('#dbz-banter-pill');
    if (!pill) return;
    const cleanText = stripHudEmojis(text);
    if (!cleanText) return;
    this.clearSubtitle();
    const def = resolveFighterDef(speakerId);
    const img = pill.querySelector('#dbz-banter-img');
    const spk = pill.querySelector('#dbz-banter-speaker');
    const lines = pill.querySelector('#dbz-banter-lines');
    if (img) {
      img.src = def.portraitPath;
      img.style.objectPosition = getPortraitObjectPosition(speakerId);
    }
    if (spk) spk.textContent = (def.name || String(speakerId || 'RIVAL')).replace('FUTURE ', '').replace('TEEN ', '');
    const words = cleanText.split(/\s+/).filter(Boolean).slice(0, 12);
    const chunks = [];
    for (let i = 0; i < words.length; i += 4) chunks.push(`<span>${words.slice(i, i + 4).join(' ')}</span>`);
    if (lines) lines.innerHTML = chunks.join('');
    pill.style.display = 'flex';
    clearTimeout(this._banterTimer);
    this._banterTimer = setTimeout(() => { pill.style.display = 'none'; }, durationMs);
  }

  showNetBanner(text, durationMs = 4500) {
    const el = this.root.querySelector('#dbz-net-banner');
    if (!el) return;
    const clean = stripHudEmojis(text);
    if (!clean) { el.style.display = 'none'; return; }
    el.textContent = clean;
    el.style.display = 'block';
    clearTimeout(this._netBannerTimer);
    if (durationMs > 0) this._netBannerTimer = setTimeout(() => { el.style.display = 'none'; }, durationMs);
  }

  clearSubtitle() {
    clearTimeout(this._subtitleTimer);
    const el = this.root.querySelector('#dbz-subtitle-bar');
    if (el) { el.style.display = 'none'; el.textContent = ''; }
  }

  showSubtitle(speaker, text, durationMs = 2400) {
    if (!this.inputStore.a11y.subtitles || !text || this.lobby.style.display !== 'none') return;
    const banterPill = this.root.querySelector('#dbz-banter-pill');
    if (banterPill && banterPill.style.display === 'flex') return;
    const el = this.root.querySelector('#dbz-subtitle-bar');
    if (!el) return;
    const clean = stripHudEmojis(text);
    if (!clean) return;
    const words = clean.split(/\s+/).filter(Boolean).slice(0, 10);
    const spkHtml = speaker ? `<span>${stripHudEmojis(speaker).toUpperCase()}:</span> ` : '';
    const chunks = [];
    for (let i = 0; i < words.length; i += 5) chunks.push(`<span>${words.slice(i, i + 5).join(' ')}</span>`);
    el.innerHTML = `${spkHtml}${chunks.join(' ')}`;
    el.style.display = 'block';
    clearTimeout(this._subtitleTimer);
    this._subtitleTimer = setTimeout(() => { el.style.display = 'none'; }, durationMs);
  }

  showAchievementToast(ach) {
    const el = this.root.querySelector('#dbz-toast');
    if (!el || !ach) return;
    el.innerHTML = `<div><div style="font-size:9px;color:var(--dbz-cyan);font-weight:800;letter-spacing:0.14em;">ACHIEVEMENT UNLOCKED</div><div style="font-family:var(--dbz-display);font-size:13px;color:var(--dbz-gold-hi);">${stripHudEmojis(ach.title)}</div></div>`;
    el.style.display = 'flex';
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => { el.style.display = 'none'; }, 3400);
  }

  setTrainingOverlay({ active, trialText = '', showNextTrial = false, onNextTrial = null, inputHistory = [] } = {}) {
    const bar = this.root.querySelector('#dbz-trial-bar');
    const tape = this.root.querySelector('#dbz-input-tape');
    if (!active || this.lobby.style.display !== 'none') {
      if (bar) bar.style.display = 'none';
      if (tape) tape.style.display = 'none';
      return;
    }
    if (bar && trialText) {
      bar.style.display = 'flex';
      bar.querySelector('#dbz-trial-text').textContent = stripHudEmojis(trialText);
      const nb = bar.querySelector('#btn-next-trial');
      nb.style.display = showNextTrial ? 'inline-block' : 'none';
      if (onNextTrial) nb.onclick = () => { this.synth.confirm(); onNextTrial(); };
    } else if (bar) {
      bar.style.display = 'none';
    }
    if (tape) {
      tape.style.display = inputHistory.length ? 'flex' : 'none';
      tape.innerHTML = inputHistory.slice(0, 6).map((x) => `<div class="dbz-input-chip">${stripHudEmojis(x.label)}</div>`).join('');
    }
  }

  showContextPrompt(text, durationMs = 1900) {
    const clean = stripHudEmojis(text);
    if (!clean || clean === this._lastPromptText || this._clashActive || this._koVisible || this._introCinemaActive) return;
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

  clearCallout() {
    clearTimeout(this._calloutTimer);
    const el = this.root.querySelector('#dbz-callout');
    if (el) {
      el.style.opacity = '0';
      el.style.display = 'none';
      el.textContent = '';
      el.classList.remove('dramatic');
    }
  }

  showCallout(text, { dramatic = false, durationMs = 1200 } = {}) {
    if (this.lobby.style.display !== 'none' || this._clashActive) return;
    const clean = stripHudEmojis(text).toUpperCase();
    if (!clean) return;
    const el = this.root.querySelector('#dbz-callout');
    el.classList.toggle('dramatic', Boolean(dramatic));
    el.textContent = clean;
    el.style.display = 'block';
    el.style.opacity = '1';
    clearTimeout(this._calloutTimer);
    this._calloutTimer = setTimeout(() => {
      el.style.opacity = '0';
      el.style.display = 'none';
      el.textContent = '';
      el.classList.remove('dramatic');
    }, durationMs);
  }

  showDramaticBanner(title = 'DRAMATIC FINISH!', durationMs = 2400) {
    this.showCallout(title, { dramatic: true, durationMs });
  }

  showMatchResult({
    won = false,
    winnerName = 'GOKU',
    zeniReward = 650,
    bpReward = 900,
    grade = 'A',
    maxCombo = 0,
    hitsLanded = 0,
    vanishesLanded = 0,
    modeLabel = 'SOLO',
    extraNote = '',
    continueLabel = '',
    ddaSummary = null,
    dramaticFinish = false,
  } = {}) {
    if (this.lobby.style.display !== 'none' || this.root.style.display === 'none') return;
    this._koVisible = true;
    this.setRadialPeekOpen(false);
    const dock = this.root.querySelector('#dbz-skill-dock');
    if (dock) dock.style.display = 'none';
    this.onboardingRibbon?.setVisible(false);

    const overlay = this.root.querySelector('#dbz-ko-overlay');
    const card = this.root.querySelector('#dbz-ko-card');
    card.classList.toggle('defeat', !won);
    this.root.querySelector('#dbz-ko-title').textContent = dramaticFinish ? 'DRAMATIC FINISH!' : won ? 'VICTORY' : 'K.O. — DEFEAT';
    this.root.querySelector('#dbz-ko-sub').textContent = `${stripHudEmojis(winnerName).toUpperCase()} WINS${extraNote ? ` · ${stripHudEmojis(extraNote)}` : ''}`;
    this.root.querySelector('#dbz-ko-rank').textContent = grade;

    const pills = [
      `<span class="dbz-ko-pill gold">+${zeniReward} ZENI · +${bpReward} BP</span>`,
      `<span class="dbz-ko-pill">MAX COMBO: ${maxCombo}</span>`,
      `<span class="dbz-ko-pill">HITS: ${hitsLanded} · VANISH: ${vanishesLanded}</span>`,
    ];
    if (ddaSummary?.tierLabel) pills.push(`<span class="dbz-ko-pill">CPU: ${ddaSummary.tierLabel}</span>`);
    else if (modeLabel) pills.push(`<span class="dbz-ko-pill">${stripHudEmojis(modeLabel)}</span>`);
    this.root.querySelector('#dbz-ko-stats').innerHTML = pills.join('');

    const contBtn = this.root.querySelector('#btn-ko-continue');
    if (contBtn) {
      contBtn.style.display = continueLabel ? 'inline-block' : 'none';
      if (continueLabel) contBtn.textContent = stripHudEmojis(continueLabel);
    }
    overlay.style.display = 'flex';
  }

  hideMatchResult() {
    this._koVisible = false;
    const o = this.root.querySelector('#dbz-ko-overlay');
    if (o) o.style.display = 'none';
    if (this.lobby.style.display === 'none' && !this._introCinemaActive) {
      const dock = this.root.querySelector('#dbz-skill-dock');
      if (dock) dock.style.display = '';
      this.onboardingRibbon?.setVisible(true);
    }
  }

  hideLobby() {
    this.lobby.style.display = 'none';
    this.hideMatchResult();
    this._syncHudVisibility(true);
  }

  showLobby() {
    this.setIntroCinemaOverlay({ active: false });
    this.hideMatchResult();
    this.menuBlade.refresh();
    this.lobby.style.display = 'flex';
    this._syncHudVisibility(false);
  }

  toggleSettings(force) {
    const show = force !== undefined ? force : this.settings.style.display === 'none';
    this.settings.style.display = show ? 'flex' : 'none';
  }

  setLookDevCleanMode(hidden) {
    this.root.style.display = hidden ? 'none' : 'block';
    if (hidden) {
      this.lobby.style.display = 'none';
      this.setIntroCinemaOverlay({ active: false });
      this.hideMatchResult();
    }
  }

  setOnlineStatus(st) {
    this.menuBlade.setOnlineStatus(st);
    if (st && (st.rttMs || st.transport) && this.lobby.style.display === 'none') {
      this.setNetTelemetry({ active: true, rttMs: st.rttMs || 1, rollbackFrames: st.rollbackFrames || 0, transport: st.transport || '' });
    }
  }

  setOpenRooms(rooms) {
    this.menuBlade.setOpenRooms?.(rooms);
  }

  setLobbyState(lobby) {
    this.menuBlade.setLobbyState?.(lobby);
  }

  recordMatchOutcome(won, rocksShattered = 0, beamClashes = 0, ddaSummary = null, gradeData = null, extras = {}) {
    const p = this.progression;
    p.zeni += extras.zeniReward ?? (won ? 650 : 250);
    p.battlePower += extras.bpReward ?? (won ? 900 : 250);
    if (won) p.wins = (p.wins || 0) + 1;
    else p.losses = (p.losses || 0) + 1;
    p.rocksShattered = (p.rocksShattered || 0) + rocksShattered;
    p.beamClashesWon = (p.beamClashesWon || 0) + beamClashes;
    if (gradeData) {
      if (gradeData.grade === 'S' && won) {
        p.sRanks = (p.sRanks || 0) + 1;
        p.dragonBalls = Math.min(7, (p.dragonBalls || 0) + 1);
      }
      if (gradeData.maxCombo > (p.bestCombo || 0)) p.bestCombo = gradeData.maxCombo;
      p.vanishesLanded = (p.vanishesLanded || 0) + (gradeData.vanishesLanded || 0);
      if (gradeData.ringOut) p.ringOuts = (p.ringOuts || 0) + 1;
    }
    if (extras.campaignResult?.cleared) {
      p.campaignCleared[extras.campaignResult.chapterId] = extras.campaignResult.grade;
      if (extras.campaignResult.whatIfCleared) p.campaignWhatIf[extras.campaignResult.chapterId] = true;
      if (extras.campaignResult.unlockTitle && !p.unlockedTitles.includes(extras.campaignResult.unlockTitle)) {
        p.unlockedTitles.push(extras.campaignResult.unlockTitle);
        p.activeTitle = extras.campaignResult.unlockTitle;
      }
    }
    if (extras.wonTournament) {
      p.tournamentsWon = (p.tournamentsWon || 0) + 1;
      p.dragonBalls = Math.min(7, (p.dragonBalls || 0) + 1);
    }
    if (extras.survivalWavesCleared > (p.bestSurvivalWave || 0)) p.bestSurvivalWave = extras.survivalWavesCleared;
    if (extras.fighterId) {
      awardFighterMastery(p, extras.fighterId, won ? 450 : 180, {
        raidBossId: won ? extras.raidBossId || null : null,
        bountyMultiplier: extras.bountyMultiplier || 1.0,
      });
    }
    if (ddaSummary && Number.isFinite(ddaSummary.nextSkill01)) {
      p.playerSkill01 = ddaSummary.nextSkill01;
      p.winStreak = ddaSummary.winStreak ?? p.winStreak;
      p.lossStreak = ddaSummary.lossStreak ?? p.lossStreak;
    }
    const newly = evaluateAchievements(p);
    if (newly.length > 0) this.showAchievementToast(newly[0]);
    saveProgressionV2(p);
    this.menuBlade.refresh();
  }

  updateReticle(screenX, screenY, visible, { distanceM = null, telegraphKind = null, telegraphProgress = 0 } = {}) {
    const el = this.root.querySelector('#dbz-reticle');
    if (!el) return;
    if (!visible || this._introCinemaActive || this.lobby.style.display !== 'none' || this.root.style.display === 'none') {
      el.style.display = 'none';
      return;
    }
    el.style.display = 'block';
    const scale = telegraphKind ? 1.0 + Math.min(0.28, Math.max(0, telegraphProgress) * 0.28) : 1.0;
    el.style.transform = `translate3d(${Math.round(screenX)}px, ${Math.round(screenY)}px, 0) scale(${scale.toFixed(2)})`;
    el.classList.toggle('tele-gold', telegraphKind === 'gold');
    el.classList.toggle('tele-red', telegraphKind === 'red');
    el.classList.toggle('tele-cyan', telegraphKind === 'cyan');
    const distEl = el.querySelector('#dbz-scouter-dist');
    if (distEl) {
      if (Number.isFinite(distanceM)) {
        distEl.textContent = `${Math.max(1, Math.round(distanceM))}M`;
        distEl.style.display = 'block';
      } else {
        distEl.textContent = '';
        distEl.style.display = 'none';
      }
    }
  }

  _renderBench(side, teamBattle) {
    const row = this.root.querySelector(`#dbz-p${side}-bench`);
    if (!row) return;
    if (!teamBattle || !teamBattle.isTeamBattle()) { row.style.display = 'none'; return; }
    const team = teamBattle.teams[side];
    const act = teamBattle.activeIdx[side];
    row.style.display = 'flex';
    const html = [];
    let keyNum = 1;
    for (let i = 0; i < team.length; i++) {
      if (i === act) continue;
      const m = team[i];
      const def = resolveFighterDef(m.fighterId);
      const pct = Math.max(0, Math.min(100, (m.hp / Math.max(1, m.maxHp)) * 100));
      html.push(`<div class="dbz-bench-pill ${m.ko ? 'ko' : ''}" data-side="${side}" data-tidx="${i}">${side === 0 ? `<span class="dbz-bench-key">[${keyNum++}]</span>` : ''}<img src="${def.portraitPath}" alt="${def.name}" style="object-position:${getPortraitObjectPosition(m.fighterId)};" /><div class="dbz-bench-hp"><div style="width:${pct}%;"></div></div></div>`);
    }
    row.innerHTML = html.join('');
    if (side === 0) {
      row.querySelectorAll('[data-tidx]').forEach((el) => el.addEventListener('click', () => this.callbacks.onTagSwitch(Number(el.dataset.tidx))));
    }
  }

  _updateTenkaichiHpBar(prefix, hp, maxHp) {
    const ratio = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
    const layers = 5;
    const scaled = ratio * layers;
    const activeLayer = ratio <= 0 ? 0 : Math.min(layers - 1, Math.floor(scaled - 0.0001));
    const segPct = ratio <= 0 ? 0 : Math.max(0, Math.min(100, (scaled - activeLayer) * 100));

    const underEl = this.root.querySelector(`#dbz-${prefix}-hp-under`);
    const fillEl = this.root.querySelector(`#dbz-${prefix}-hp-fill`);
    const trailEl = this.root.querySelector(`#dbz-${prefix}-hp-trail`);
    if (underEl) underEl.style.background = activeLayer > 0 ? HP_LAYER_VARS[activeLayer - 1] : 'transparent';
    if (fillEl) {
      fillEl.style.background = HP_LAYER_VARS[activeLayer];
      fillEl.style.width = `${segPct}%`;
    }
    if (trailEl) trailEl.style.width = `${segPct}%`;

    const pipsEl = this.root.querySelector(`#dbz-${prefix}-pips`);
    if (pipsEl) {
      if (pipsEl.children.length !== 5) {
        pipsEl.innerHTML = '<span class="dbz-hp-pip"></span><span class="dbz-hp-pip"></span><span class="dbz-hp-pip"></span><span class="dbz-hp-pip"></span><span class="dbz-hp-pip"></span>';
      }
      for (let i = 0; i < 5; i++) {
        const pip = pipsEl.children[i];
        pip.className = `dbz-hp-pip ${ratio > 0 && i <= activeLayer ? `l${i}` : ''}`;
      }
    }
  }

  updateFromSim(sim, { fps = 60, localSlot = 0, netTelemetry = null } = {}) {
    const isCoop = Boolean(sim.coopRaidActive || (sim.fighters?.length || 0) >= 3);
    const f0 = sim.fighters[localSlot] || sim.fighters[0];
    const f1 = isCoop ? (sim.fighters[sim.raidBoss?.slot ?? 2] || sim.fighters[2] || sim.fighters[1]) : (sim.fighters[1 - localSlot] || sim.fighters[1]);
    const ally = isCoop ? sim.fighters[localSlot === 0 ? 1 : 0] : null;
    const d0 = resolveFighterDef(f0.fighterId);
    const d1 = resolveFighterDef(f1.fighterId);

    const updateCard = (prefix, idx, f, def) => {
      const card = this.root.querySelector(`#dbz-${prefix}-card`);
      const isSpark = Boolean(f.sparkingMode || (f.sparkingTicks || 0) > 0);
      if (card) {
        card.classList.toggle('awakened', Boolean(f.isAwakened || (f.transformTier || 0) > 0));
        card.classList.toggle('sparking', isSpark);
      }
      if (isSpark && !this._lastSparkState[idx] && this.lobby.style.display === 'none' && !this._introCinemaActive) {
        this.showCallout('SPARKING!', { dramatic: true, durationMs: 1300 });
      }
      this._lastSparkState[idx] = isSpark;

      const img = this.root.querySelector(`#dbz-${prefix}-img`);
      if (img) {
        if (!img.src.endsWith(def.portraitPath.replace('./', ''))) img.src = def.portraitPath;
        img.style.objectPosition = getPortraitObjectPosition(f.fighterId);
      }
      const hudName = def.name.replace('FUTURE ', '').replace('TEEN ', '').replace('PERFECT ', '');
      this.root.querySelector(`#dbz-${prefix}-name`).textContent = hudName;
      const ssjTag = this.root.querySelector(`#dbz-${prefix}-ssj`);
      if (ssjTag) {
        const tLbl = resolveTierLabel(f, def);
        ssjTag.textContent = tLbl || 'SSJ';
        ssjTag.style.display = tLbl && !isSpark ? 'inline-block' : 'none';
      }
      const spkTag = this.root.querySelector(`#dbz-${prefix}-spark`);
      if (spkTag) spkTag.style.display = isSpark ? 'inline-block' : 'none';

      this._updateTenkaichiHpBar(prefix, f.hp, f.maxHp);

      const kiRatio = isSpark
        ? Math.max(0.08, Math.min(1, (f.sparkingTicks || 600) / Math.max(1, f.sparkingMaxTicks || 840)))
        : Math.max(0, Math.min(1, f.ki / Math.max(1, f.maxKi || 5)));
      const arcFill = this.root.querySelector(`#dbz-${prefix}-ki`);
      const arcWrap = this.root.querySelector(`#dbz-${prefix}-ki-wrap`);
      const arcNum = this.root.querySelector(`#dbz-${prefix}-ki-num`);
      if (arcFill) arcFill.style.strokeDashoffset = (KI_ARC_CIRC * (1 - kiRatio * 0.75)).toFixed(1);
      if (arcWrap) {
        arcWrap.classList.toggle('maxed', !isSpark && kiRatio >= 0.95);
        arcWrap.classList.toggle('sparking', isSpark);
      }
      if (arcNum) arcNum.textContent = isSpark ? 'MAX' : String(Math.floor(f.ki || 0));

      const stEl = this.root.querySelector(`#dbz-${prefix}-stocks`);
      if (stEl.children.length !== 5) {
        stEl.innerHTML = '<span class="dbz-stock-pip"></span><span class="dbz-stock-pip"></span><span class="dbz-stock-pip"></span><span class="dbz-stock-pip"></span><span class="dbz-stock-pip"></span>';
      }
      const stocks = Math.min(5, Math.max(0, Math.floor(f.skillStocks || 0)));
      for (let i = 0; i < 5; i++) {
        stEl.children[i].classList.toggle('on', i < stocks && i < 3);
        stEl.children[i].classList.toggle('cyan', i < stocks && i >= 3);
      }
    };

    updateCard('p0', 0, f0, d0);
    updateCard('p1', 1, f1, d1);

    const allyCard = this.root.querySelector('#dbz-ally-card');
    if (allyCard) {
      if (ally && this.lobby.style.display === 'none' && !this._introCinemaActive) {
        const ad = resolveFighterDef(ally.fighterId);
        allyCard.style.display = 'flex';
        const aImg = allyCard.querySelector('#dbz-ally-img');
        if (aImg) {
          if (!aImg.src.endsWith(ad.portraitPath.replace('./', ''))) aImg.src = ad.portraitPath;
          aImg.style.objectPosition = getPortraitObjectPosition(ally.fighterId);
        }
        allyCard.querySelector('#dbz-ally-name').textContent = `ALLY · ${ad.name.replace('FUTURE ', '').replace('TEEN ', '')}`;
        allyCard.querySelector('#dbz-ally-hp-fill').style.width = `${Math.max(0, Math.min(100, (ally.hp / Math.max(1, ally.maxHp)) * 100))}%`;
      } else {
        allyCard.style.display = 'none';
      }
    }

    if (sim.tick % 10 === 0) {
      this._renderBench(0, sim.teamBattle);
      this._renderBench(1, sim.teamBattle);
    }

    if (netTelemetry) this.setNetTelemetry(netTelemetry);

    const timerEl = this.root.querySelector('#dbz-timer');
    if (timerEl) {
      const sec = sim.matchRules?.getTimeRemainingSec?.() ?? -1;
      if (sec < 0 || sim.freeRoam || sim.matchRules?.rules?.trainingMode) {
        timerEl.textContent = 'INF';
        timerEl.classList.remove('urgent');
      } else {
        timerEl.textContent = String(sec).padStart(2, '0');
        timerEl.classList.toggle('urgent', sec <= 15);
      }
    }

    const bossBar = this.root.querySelector('#dbz-boss-bar');
    if (bossBar) {
      const rb = sim.raidBoss;
      if (rb?.active && this.lobby.style.display === 'none' && !this._introCinemaActive) {
        bossBar.style.display = 'flex';
        const isBroken = (rb.staggeredTicks || 0) > 0;
        bossBar.classList.toggle('broken', isBroken);
        const nameEl = bossBar.querySelector('#dbz-boss-name');
        const phaseEl = bossBar.querySelector('#dbz-boss-phase');
        const stagEl = bossBar.querySelector('#dbz-boss-stagger');
        const shortBoss = stripHudEmojis(rb.name || 'BOSS').split(/\s+/).slice(0, 3).join(' ');
        if (nameEl) nameEl.textContent = isBroken ? 'STAGGER BREAK' : shortBoss;
        if (phaseEl) phaseEl.textContent = `P${rb.phase || 1}/${rb.maxPhases || 3}`;
        const stagPct = isBroken
          ? Math.max(0, Math.min(100, ((rb.staggeredTicks || 0) / 270) * 100))
          : Math.max(0, Math.min(100, ((rb.staggerHp ?? 0) / Math.max(1, rb.maxStaggerHp ?? 100)) * 100));
        if (stagEl) stagEl.style.width = `${stagPct}%`;
      } else {
        bossBar.style.display = 'none';
      }
    }

    const dbState = sim.dragonBalls;
    for (let s = 0; s < 2; s++) {
      const row = this.root.querySelector(`#dbz-p${s}-dballs`);
      if (!row) continue;
      const count = dbState?.collectedBySlot?.[s] || 0;
      const surge = (dbState?.surgeTicks?.[s] || 0) > 0;
      const hasOrbs = Boolean(dbState && ((dbState.orbs?.length || 0) > 0 || count > 0 || surge));
      if (hasOrbs && this.lobby.style.display === 'none' && !this._introCinemaActive) {
        row.style.display = 'flex';
        row.classList.toggle('surge', surge);
        row.querySelectorAll('.dbz-dball-pip').forEach((p, idx) => p.classList.toggle('on', surge || idx < count));
      } else {
        row.style.display = 'none';
      }
    }

    const comboBox = this.root.querySelector('#dbz-combo-box');
    const hits = sim.matchRules?.metrics?.comboHits?.[localSlot] || 0;
    const dmg = sim.matchRules?.metrics?.comboDamage?.[localSlot] || 0;
    if (comboBox) {
      if (hits >= 2 && this.lobby.style.display === 'none' && !this._clashActive && !this._introCinemaActive) {
        comboBox.style.display = 'flex';
        this.root.querySelector('#dbz-combo-hits').textContent = `${hits} HITS`;
        this.root.querySelector('#dbz-combo-dmg').textContent = `${dmg} DMG`;
        if (hits !== this._lastComboHits) {
          comboBox.classList.add('pop');
          setTimeout(() => comboBox.classList.remove('pop'), 95);
        }
      } else {
        comboBox.style.display = 'none';
      }
      this._lastComboHits = hits;
    }

    // Update all 7 illustrated Action Dock slots (ready glow, cooldown curtain & Tier-2 cost dots!)
    const me = f0;
    const rival = f1;
    const dockState = evaluateSkillDockReadiness(me);
    for (const def of ACTION_DOCK_DEFS) {
      const st = dockState[def.key];
      const slotEl = this.root.querySelector(`#${def.id}`);
      if (!slotEl || !st) continue;
      slotEl.classList.toggle('ready', Boolean(st.ready));
      slotEl.classList.toggle('active-flare', Boolean(st.activeFlare));
      slotEl.classList.toggle('maxed', Boolean(st.maxed));
      const cdEl = slotEl.querySelector(`#${def.id}-cd`);
      if (cdEl) cdEl.style.height = `${st.cooldownPct || 0}%`;
    }
    const awakenCosts = this.root.querySelector('[data-cost-for="awaken"]');
    if (awakenCosts) {
      const needed = dockState.awaken.stockDots || 1;
      if (awakenCosts.children.length !== needed) {
        awakenCosts.innerHTML = Array.from({ length: needed }, () => '<i class="dbz-cost-dot stock"></i>').join('');
      }
    }

    const beamClash = sim.beamClash?.clash;
    const meleeClash = sim.meleeClash?.clash;
    const activeClash = beamClash?.active ? beamClash : meleeClash?.active ? meleeClash : null;
    this._clashActive = Boolean(activeClash);
    const clashEl = this.root.querySelector('#dbz-clash-banner');
    if (activeClash && this.lobby.style.display === 'none' && !this._introCinemaActive) {
      clashEl.style.display = 'flex';
      this.root.querySelector('#dbz-clash-title').textContent = beamClash?.active ? 'BEAM CLASH' : 'RUSH CLASH';
      const pct = Math.max(4, Math.min(96, Math.round((activeClash.balance01 ?? 0.5) * 100)));
      this.root.querySelector('#dbz-clash-fill').style.width = `${pct}%`;
      this.root.querySelector('#dbz-clash-marker').style.left = `${pct}%`;
    } else {
      clashEl.style.display = 'none';
    }

    if (this.lobby.style.display === 'none' && !sim.matchOver && !activeClash && !this._introCinemaActive && !this._koVisible) {
      const canPursuit = (me.pursuitWindowTicks || 0) > 0 && (rival.hitstunTicks || 0) >= 10 && me.ki >= 0.35;
      if ((me.grabTechWindowTicks || 0) > 0) this.showContextPrompt('THROW BREAK', 900);
      else if (me.state === 'sonic_sway') this.showContextPrompt('SONIC SWAY', 900);
      else if (canPursuit) this.showContextPrompt('SHIFT PURSUIT', 950);
      else if (!me.isAwakened && me.skillStocks >= 1 && !this._notifiedAwaken) {
        this._notifiedAwaken = true;
        this.callbacks.onUiSound('awaken_ready');
        this.showContextPrompt(`[${this.inputStore.getGlyph('awaken')}] TRANSFORM`, 1800);
      }
    }
    if (me.isAwakened) this._notifiedAwaken = false;

    const fpsEl = this.root.querySelector('#dbz-fps-badge');
    if (fpsEl) {
      fpsEl.style.display = this.showFpsOverlay && this.lobby.style.display === 'none' && !this._introCinemaActive ? 'block' : 'none';
      if (this.showFpsOverlay) fpsEl.textContent = `${Math.round(fps)} FPS`;
    }
  }
}
