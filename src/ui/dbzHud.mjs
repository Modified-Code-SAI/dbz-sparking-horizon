/**
 * Sparking! ZERO Corner HUD & Bold Manga-Panel Full-Game Orchestrator (v17.0 — Plate 06 Parity).
 * Strictly enforces:
 *  - hudScreenCoverageRatio <= 0.15, hudWordCount <= 28, maxSingleHudElementWords <= 6, 0 emojis, 0 overlaps
 *  - Tenkaichi 5-Layer Color-Stacked HP Bars (Blue -> Green -> Yellow -> Orange -> Red + lag trail + pips)
 *  - Curved Sparking! Overdrive Ki Arc SVG + glowing 0-5 Skill Count diamonds + Tier badge
 *  - Hold-to-Peek Technique & Transform Radial Wheel (Alt / peek button)
 *  - Shape-Coded Colorblind Scouter Ring (Gold Diamond / Red Triangle / Cyan Hexagon)
 *  - 2P Co-Op Ally Mini HP Card + Live Online RTT/Rollback Pill + Dramatic Finish Callouts
 */

import { FIGHTERS_DATA } from '../sim/fightersData.mjs';
import { AAA_SVG_ICONS } from './aaa_ui_ux_studio_kit.mjs';
import { injectDBZStudioStyles } from './uiStyles.mjs';
import { buildMobileTouchPadMarkup, bindMobileTouchControls } from './mobileControls.mjs';
import { buildMenuBlade } from './menuBlade.mjs';
import { buildSettingsBlade } from './settingsBlade.mjs';
import { OnboardingRibbonUI } from './onboardingRibbon.mjs';
import { FALLBACK_CELL_DEF, getPortraitObjectPosition } from './mangaHubMenu.mjs';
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

const ICON_KBM_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h2M10 10h2M14 10h2M7 14h10"/></svg>';
const ICON_PAD_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 8h12a4 4 0 0 1 3.8 5.2l-1 3.2A2.5 2.5 0 0 1 18.4 18a2.5 2.5 0 0 1-2-.9L14.8 15H9.2l-1.6 2.1a2.5 2.5 0 0 1-4.4-.7l-1-3.2A4 4 0 0 1 6 8Z"/><circle cx="15.5" cy="11.5" r="0.9" fill="currentColor"/><circle cx="17.5" cy="13" r="0.9" fill="currentColor"/></svg>';
const SCOUTER_RING_SVG = '<svg viewBox="0 0 46 46" width="46" height="46" fill="none" stroke="currentColor" stroke-width="2"><circle cx="23" cy="23" r="18" stroke-dasharray="14 6" stroke-opacity="0.9"/><path d="M23 2v6M23 38v6M2 23h6M38 23h6"/><circle cx="23" cy="23" r="2.2" fill="currentColor"/></svg>';
const TELE_GOLD_DIAMOND_SVG = '<svg viewBox="0 0 46 46" width="46" height="46" fill="none" stroke="currentColor" stroke-width="2.6"><polygon points="23,4 42,23 23,42 4,23"/><polygon points="23,11 35,23 23,35 11,23" stroke-opacity="0.7"/></svg>';
const TELE_RED_TRIANGLE_SVG = '<svg viewBox="0 0 46 46" width="46" height="46" fill="none" stroke="currentColor" stroke-width="2.6"><polygon points="23,4 43,39 3,39"/><path d="M23 15v12M23 32v2" stroke-width="3" stroke-linecap="round"/></svg>';
const TELE_CYAN_HEXAGON_SVG = '<svg viewBox="0 0 46 46" width="46" height="46" fill="none" stroke="currentColor" stroke-width="2.6"><polygon points="23,4 40,13.5 40,32.5 23,42 6,32.5 6,13.5"/><circle cx="23" cy="23" r="5" stroke-opacity="0.8"/></svg>';
const RADIAL_ICON_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5"/><path d="M12 4v3M12 17v3M4 12h3M17 12h3"/></svg>';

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
  const defaults = { master: 0.85, music: 0.82, sfx: 0.90, voice: 0.78 };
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
    const legacy = localStorage.getItem(LEGACY_AUDIO_SAVE_KEY);
    if (legacy) {
      const p = JSON.parse(legacy);
      return {
        master: Number.isFinite(p.master) ? p.master : defaults.master,
        music: Number.isFinite(p.music) ? p.music : defaults.music,
        sfx: Number.isFinite(p.sfx) ? p.sfx : defaults.sfx,
        voice: defaults.voice,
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
    this._lastComboHits = 0;
    this._lastLockOnState = { isLockOn: true, isFreeRoam: false };
    this._radialOpen = false;
    this._lastSparkState = [false, false];

    injectDBZStudioStyles();
    this._applyA11yClasses(this.inputStore.a11y);
    this._buildDom();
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
          <button class="dbz-fly-pill" id="dbz-fly-pill" type="button" title="Toggle Lock-On / Free-Fly">[TAB] LOCK-ON</button>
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
        <div class="dbz-radial-node n-bottom" id="dbz-rad-revenge">[F+E] REVENGE</div>
        <div class="dbz-radial-node n-left" id="dbz-rad-special">[G] SPECIAL</div>
      </div>

      <div class="dbz-skill-dock" id="dbz-skill-dock">
        <div class="dbz-device-pill" id="dbz-device-pill" title="Active Input Device">
          <span id="dbz-device-icon">${ICON_KBM_SVG}</span>
          <span id="dbz-device-label">KBM</span>
        </div>
        <div class="dbz-skill-slot" id="dbz-sk-strike"><span class="dbz-skill-key" data-glyph="attack">LMB</span>${AAA_SVG_ICONS.strike}</div>
        <div class="dbz-skill-slot cyan" id="dbz-sk-shoot"><span class="dbz-skill-key" data-glyph="ki">RMB</span><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="15" cy="12" r="4.5"/><path d="M3 12H10.5M5 8L10.5 10M5 16L10.5 14"/></svg></div>
        <div class="dbz-skill-slot cyan" id="dbz-sk-special"><span class="dbz-skill-key" data-glyph="special">G</span>${AAA_SVG_ICONS.reticle}</div>
        <div class="dbz-skill-slot cyan" id="dbz-sk-beam"><span class="dbz-skill-key" data-glyph="superBeam">Q</span>${AAA_SVG_ICONS.beam}</div>
        <div class="dbz-skill-slot" id="dbz-sk-vanish"><span class="dbz-skill-key" data-glyph="guardVanish">F</span>${AAA_SVG_ICONS.guard}</div>
        <div class="dbz-skill-slot" id="dbz-sk-awaken"><span class="dbz-skill-key" data-glyph="awaken">R</span>${AAA_SVG_ICONS.aura}</div>
        <button class="dbz-skill-slot peek-btn" id="dbz-sk-radial" type="button" title="Hold [ALT] Technique Wheel"><span class="dbz-skill-key">ALT</span>${RADIAL_ICON_SVG}</button>
      </div>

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
      if (e.key === 'Alt' && this.lobby.style.display === 'none' && this.settings.style.display === 'none') {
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

  setRadialPeekOpen(open) {
    this._radialOpen = Boolean(open && this.lobby.style.display === 'none');
    const wheel = this.root.querySelector('#dbz-radial-wheel');
    if (wheel) wheel.classList.toggle('show', this._radialOpen);
  }

  setNetTelemetry({ active = false, rttMs = 0, rollbackFrames = 0, transport = '' } = {}) {
    const pill = this.root.querySelector('#dbz-net-pill');
    if (!pill) return;
    if (!active || this.lobby.style.display !== 'none') {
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
    setRad('#dbz-rad-revenge', `[${g('guardVanish')}+${g('kiCharge')}] REVENGE`);

    const isPad = this.inputStore.activeDevice === 'gamepad';
    const devPill = this.root.querySelector('#dbz-device-pill');
    const devIcon = this.root.querySelector('#dbz-device-icon');
    const devLbl = this.root.querySelector('#dbz-device-label');
    if (devPill) devPill.classList.toggle('pad', isPad);
    if (devIcon) devIcon.innerHTML = isPad ? ICON_PAD_SVG : ICON_KBM_SVG;
    if (devLbl) devLbl.textContent = isPad ? 'PAD' : 'KBM';
    this.setFlightMode(this._lastLockOnState.isLockOn, this._lastLockOnState.isFreeRoam);
    this.settingsBlade.setGamepadBadge(this.inputStore.activeDevice);
    this.onboardingRibbon?.render();
  }

  getActivePerks() {
    return computeEquippedPerks(this.progression);
  }

  _syncHudVisibility(gameplayVisible) {
    const disp = gameplayVisible ? '' : 'none';
    const topHud = this.root.querySelector('#dbz-top-hud');
    const dock = this.root.querySelector('#dbz-skill-dock');
    if (topHud) topHud.style.display = disp;
    if (dock) dock.style.display = disp;
    if (!gameplayVisible) {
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
      this.onboardingRibbon?.setVisible(true);
    }
  }

  setFlightMode(isLockOn, isFreeRoam = false) {
    this._lastLockOnState = { isLockOn: Boolean(isLockOn), isFreeRoam: Boolean(isFreeRoam) };
    const pill = this.root.querySelector('#dbz-fly-pill');
    const crosshair = this.root.querySelector('#dbz-free-crosshair');
    const lockGlyph = this.inputStore?.getGlyph?.('lockOn') || 'TAB';
    if (pill) {
      pill.textContent = isFreeRoam ? `[${lockGlyph}] FREE ROAM` : isLockOn ? `[${lockGlyph}] LOCK-ON` : `[${lockGlyph}] FREE FLY`;
      pill.classList.toggle('free', !isLockOn || isFreeRoam);
    }
    if (crosshair) {
      crosshair.style.display = (!isLockOn && this.lobby.style.display === 'none' && this.root.style.display !== 'none') ? 'block' : 'none';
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
    const o = this.root.querySelector('#dbz-ko-overlay');
    if (o) o.style.display = 'none';
  }

  hideLobby() {
    this.lobby.style.display = 'none';
    this.hideMatchResult();
    this._syncHudVisibility(true);
  }

  showLobby() {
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
      this.hideMatchResult();
    }
  }

  setOnlineStatus(st) {
    this.menuBlade.setOnlineStatus(st);
    if (st && (st.rttMs || st.transport) && this.lobby.style.display === 'none') {
      this.setNetTelemetry({ active: true, rttMs: st.rttMs || 1, rollbackFrames: st.rollbackFrames || 0, transport: st.transport || '' });
    }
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
    if (!visible || this.lobby.style.display !== 'none' || this.root.style.display === 'none') {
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
      if (isSpark && !this._lastSparkState[idx] && this.lobby.style.display === 'none') {
        this.showCallout('SPARKING! OVERDRIVE', { dramatic: true, durationMs: 1400 });
      }
      this._lastSparkState[idx] = isSpark;

      const img = this.root.querySelector(`#dbz-${prefix}-img`);
      if (img) {
        if (!img.src.endsWith(def.portraitPath.replace('./', ''))) img.src = def.portraitPath;
        img.style.objectPosition = getPortraitObjectPosition(f.fighterId);
      }
      const isCompactViewport = typeof window !== 'undefined' && window.innerWidth <= 760;
      const baseHudName = def.name.replace('FUTURE ', '').replace('TEEN ', '');
      this.root.querySelector(`#dbz-${prefix}-name`).textContent = isCompactViewport ? baseHudName.replace('PERFECT ', '') : baseHudName;
      const ssjTag = this.root.querySelector(`#dbz-${prefix}-ssj`);
      if (ssjTag) {
        const tLbl = resolveTierLabel(f, def);
        ssjTag.textContent = tLbl || 'SSJ';
        ssjTag.style.display = tLbl ? 'inline-block' : 'none';
      }
      const spkTag = this.root.querySelector(`#dbz-${prefix}-spark`);
      if (spkTag) spkTag.style.display = isSpark ? 'inline-block' : 'none';

      this._updateTenkaichiHpBar(prefix, f.hp, f.maxHp);

      // Curved Sparking! Overdrive Ki Arc (270-degree sweep = 0.75 * KI_ARC_CIRC)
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

      // Glowing 0-5 Skill Count Stocks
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

    // 2P Co-Op Ally Mini HP Card
    const allyCard = this.root.querySelector('#dbz-ally-card');
    if (allyCard) {
      if (ally && this.lobby.style.display === 'none') {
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
      if (rb?.active && this.lobby.style.display === 'none') {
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
      if (hasOrbs && this.lobby.style.display === 'none') {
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
      if (hits >= 2 && this.lobby.style.display === 'none' && !this._clashActive) {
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

    const me = f0;
    const rival = f1;
    this.root.querySelector('#dbz-sk-strike')?.classList.toggle('ready', me.state !== 'hitstun');
    this.root.querySelector('#dbz-sk-special')?.classList.toggle('ready', me.ki >= 1.0 && me.specialCooldownTicks === 0);
    this.root.querySelector('#dbz-sk-beam')?.classList.toggle('ready', (me.ki >= 1.5 || me.sparkingMode) && me.beamCooldownTicks === 0);
    this.root.querySelector('#dbz-sk-vanish')?.classList.toggle('ready', me.ki >= 0.5 || me.skillStocks >= 1);
    this.root.querySelector('#dbz-sk-awaken')?.classList.toggle('ready', (me.transformTier || 0) < 2 && (me.ki >= 2.0 || me.skillStocks >= 1));

    const beamClash = sim.beamClash?.clash;
    const meleeClash = sim.meleeClash?.clash;
    const activeClash = beamClash?.active ? beamClash : meleeClash?.active ? meleeClash : null;
    this._clashActive = Boolean(activeClash);
    const clashEl = this.root.querySelector('#dbz-clash-banner');
    if (activeClash && this.lobby.style.display === 'none') {
      clashEl.style.display = 'flex';
      this.root.querySelector('#dbz-clash-title').textContent = beamClash?.active ? 'BEAM CLASH' : 'RUSH CLASH';
      const pct = Math.max(4, Math.min(96, Math.round((activeClash.balance01 ?? 0.5) * 100)));
      this.root.querySelector('#dbz-clash-fill').style.width = `${pct}%`;
      this.root.querySelector('#dbz-clash-marker').style.left = `${pct}%`;
    } else {
      clashEl.style.display = 'none';
    }

    if (this.lobby.style.display === 'none' && !sim.matchOver && !activeClash) {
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
      fpsEl.style.display = this.showFpsOverlay && this.lobby.style.display === 'none' ? 'block' : 'none';
      if (this.showFpsOverlay) fpsEl.textContent = `${Math.round(fps)} FPS`;
    }
  }
}
