/**
 * AAA Anime Kinetic Dragon Ball Z HUD & Full-Game Mode Orchestrator (Plate 06 Parity).
 * Modularized across `uiStyles.mjs`, `menuBlade.mjs`, `settingsBlade.mjs`, and `mobileControls.mjs`.
 *
 * Strictly enforces ALL v15.0 AAA UI/UX Laws:
 *  - Plate-06 Live-3D Slanted Obsidian-Glass Left-Blade (right 65%+ unobstructed!)
 *  - >= 85% Open Gameplay Viewport (<= 18% HUD coverage, <= 28 live HUD words, 0 emojis)
 *  - Top-Center 180 Match Timer + Delayed-Trail HP/Ki/Skill-Pip + 2v2/3v3 Bench Portraits
 *  - Kinetic Gutter Combo Counter + Training Trial Bar + Voice Captions + Achievement Toast
 *  - Tabbed Esc Pause with Keybind Remapping, Independent 4-Bus Audio Mixer & Colorblind Palettes
 */

import { FIGHTERS_DATA } from '../sim/fightersData.mjs';
import { AAA_SVG_ICONS } from './aaa_ui_ux_studio_kit.mjs';
import { injectDBZStudioStyles } from './uiStyles.mjs';
import { buildMobileTouchPadMarkup, bindMobileTouchControls } from './mobileControls.mjs';
import { buildMenuBlade } from './menuBlade.mjs';
import { buildSettingsBlade } from './settingsBlade.mjs';
import {
  loadProgressionV2,
  saveProgressionV2,
  computeEquippedPerks,
  evaluateAchievements,
} from '../modes/progressionSystem.mjs';
import { InputConfigStore } from '../input/inputManager.mjs';

const AUDIO_SAVE_KEY = 'dbz_sparking_horizon_audio_v1';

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

export class DBZBattleHud {
  constructor(callbacks = {}) {
    this.callbacks = {
      onStartSolo: () => {},
      onStartCampaign: () => {},
      onStartTournament: () => {},
      onStartTraining: () => {},
      onStartSurvival: () => {},
      onPreviewFighter: () => {},
      onQuickMatch: () => {},
      onCreateRoom: () => {},
      onJoinRoom: () => {},
      onRefreshRooms: async () => [],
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
    this._clashActive = false;
    this._lastComboHits = 0;

    injectDBZStudioStyles();
    this._applyA11yClasses(this.inputStore.a11y);
    this._buildDom();
  }

  _applyA11yClasses(a11y) {
    document.body.classList.remove('cb-deuteranopia', 'cb-tritanopia');
    if (a11y?.colorblindMode === 'deuteranopia') document.body.classList.add('cb-deuteranopia');
    if (a11y?.colorblindMode === 'tritanopia') document.body.classList.add('cb-tritanopia');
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
              </div>
              <div class="dbz-hp-track">
                <div class="dbz-hp-trail" id="dbz-p0-hp-trail"></div>
                <div class="dbz-hp-fill" id="dbz-p0-hp-fill"></div>
              </div>
              <div class="dbz-ki-row">
                <div class="dbz-ki-track"><div class="dbz-ki-fill" id="dbz-p0-ki"></div></div>
                <div class="dbz-stocks" id="dbz-p0-stocks"></div>
              </div>
            </div>
          </div>
          <div class="dbz-bench-row" id="dbz-p0-bench"></div>
        </div>

        <div class="dbz-center-top">
          <div class="dbz-timer-box" id="dbz-timer">180</div>
          <button class="dbz-fly-pill" id="dbz-fly-pill" type="button" title="Toggle Lock-On / Free-Fly (Tab)">[TAB] LOCK-ON</button>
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
              </div>
              <div class="dbz-hp-track">
                <div class="dbz-hp-trail" id="dbz-p1-hp-trail"></div>
                <div class="dbz-hp-fill rival" id="dbz-p1-hp-fill"></div>
              </div>
              <div class="dbz-ki-row">
                <div class="dbz-ki-track"><div class="dbz-ki-fill" id="dbz-p1-ki"></div></div>
                <div class="dbz-stocks" id="dbz-p1-stocks"></div>
              </div>
            </div>
          </div>
          <div class="dbz-bench-row" id="dbz-p1-bench"></div>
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
      <div class="dbz-reticle aaa-reticle" id="dbz-reticle">${AAA_SVG_ICONS.reticle}</div>
      <div class="dbz-free-crosshair aaa-reticle" id="dbz-free-crosshair">${AAA_SVG_ICONS.reticle}</div>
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

      <div class="dbz-skill-dock" id="dbz-skill-dock">
        <div class="dbz-skill-slot" id="dbz-sk-strike"><span class="dbz-skill-key" data-glyph="attack">LMB</span>${AAA_SVG_ICONS.strike}</div>
        <div class="dbz-skill-slot cyan" id="dbz-sk-shoot"><span class="dbz-skill-key" data-glyph="ki">RMB</span><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="15" cy="12" r="4.5"/><path d="M3 12H10.5M5 8L10.5 10M5 16L10.5 14"/></svg></div>
        <div class="dbz-skill-slot cyan" id="dbz-sk-special"><span class="dbz-skill-key" data-glyph="special">G</span>${AAA_SVG_ICONS.reticle}</div>
        <div class="dbz-skill-slot cyan" id="dbz-sk-beam"><span class="dbz-skill-key" data-glyph="superBeam">Q</span>${AAA_SVG_ICONS.beam}</div>
        <div class="dbz-skill-slot" id="dbz-sk-vanish"><span class="dbz-skill-key" data-glyph="guardVanish">F</span>${AAA_SVG_ICONS.guard}</div>
        <div class="dbz-skill-slot" id="dbz-sk-awaken"><span class="dbz-skill-key" data-glyph="awaken">R</span>${AAA_SVG_ICONS.aura}</div>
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
      onPreviewFighter: (fid, alt) => this.callbacks.onPreviewFighter(fid, alt),
      onSwitchZone: (z) => this.callbacks.onSwitchZone(z),
      onStartVs: (cfg) => {
        this.hideLobby();
        this.callbacks.onStartSolo({ ...cfg, perks: this.getActivePerks() });
        this.showContextPrompt('[E] CHARGE KI', 2000);
      },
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
      onTrainingConfigChange: (cfg) => this.callbacks.onTrainingConfigChange(cfg),
      onResetTrainingPositions: () => this.callbacks.onResetTrainingPositions(),
      synth: this.synth,
    });
    this.settings = this.settingsBlade.el;
    this.settings.classList.add('aaa-blade-screen');
    document.body.appendChild(this.settings);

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

    this.root.querySelector('#btn-ko-continue')?.addEventListener('click', () => {
      this.synth.confirm();
      this.hideMatchResult();
      this.callbacks.onContinueMode();
    });
    this.root.querySelector('#btn-ko-rematch')?.addEventListener('click', () => {
      this.synth.confirm();
      this.hideMatchResult();
      this.callbacks.onRestart();
    });
    this.root.querySelector('#btn-ko-arena')?.addEventListener('click', () => {
      this.synth.confirm();
      this.hideMatchResult();
      const order = ['wasteland', 'namek', 'tournament', 'time_chamber'];
      const cur = this.menuBlade.state.zoneId;
      const next = order[(order.indexOf(cur) + 1) % order.length];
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
      const koOverlay = this.root.querySelector('#dbz-ko-overlay');
      const koVisible = koOverlay && koOverlay.style.display === 'flex';
      if (e.key === 'Enter' && koVisible && this.lobby.style.display === 'none' && this.settings.style.display === 'none') {
        e.preventDefault();
        this.synth.confirm();
        this.hideMatchResult();
        const contBtn = this.root.querySelector('#btn-ko-continue');
        if (contBtn && contBtn.style.display !== 'none') this.callbacks.onContinueMode();
        else this.callbacks.onRestart();
        return;
      }
      if (e.key === 'Escape' && this.lobby.style.display === 'none') {
        this.synth.back();
        this.toggleSettings();
      }
    });
  }

  syncSkillGlyphs() {
    this.root.querySelectorAll('[data-glyph]').forEach((el) => {
      el.textContent = this.inputStore.getGlyph(el.dataset.glyph);
    });
    this.settingsBlade.setGamepadBadge(this.inputStore.activeDevice);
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
      this.root.querySelector('#dbz-combo-box').style.display = 'none';
      this.root.querySelector('#dbz-trial-bar').style.display = 'none';
      this.root.querySelector('#dbz-input-tape').style.display = 'none';
      this.root.querySelector('#dbz-subtitle-bar').style.display = 'none';
      this.root.querySelector('#dbz-free-crosshair').style.display = 'none';
    }
  }

  setFlightMode(isLockOn, isFreeRoam = false) {
    const pill = this.root.querySelector('#dbz-fly-pill');
    const crosshair = this.root.querySelector('#dbz-free-crosshair');
    if (pill) {
      pill.textContent = isFreeRoam ? '[TAB] FREE ROAM' : isLockOn ? '[TAB] LOCK-ON' : '[TAB] FREE FLY';
      pill.classList.toggle('free', !isLockOn || isFreeRoam);
    }
    if (crosshair) {
      crosshair.style.display = (!isLockOn && this.lobby.style.display === 'none' && this.root.style.display !== 'none') ? 'block' : 'none';
    }
  }

  clearSubtitle() {
    clearTimeout(this._subtitleTimer);
    const el = this.root.querySelector('#dbz-subtitle-bar');
    if (el) {
      el.style.display = 'none';
      el.textContent = '';
    }
  }

  showSubtitle(speaker, text, durationMs = 2400) {
    if (!this.inputStore.a11y.subtitles || !text || this.lobby.style.display !== 'none') return;
    const el = this.root.querySelector('#dbz-subtitle-bar');
    if (!el) return;
    el.textContent = speaker ? `${String(speaker).toUpperCase()}: "${text}"` : text;
    el.style.display = 'block';
    clearTimeout(this._subtitleTimer);
    this._subtitleTimer = setTimeout(() => { el.style.display = 'none'; }, durationMs);
  }

  showAchievementToast(ach) {
    const el = this.root.querySelector('#dbz-toast');
    if (!el || !ach) return;
    el.innerHTML = `<div><div style="font-size:9px;color:var(--dbz-cyan);font-weight:800;letter-spacing:0.14em;">ACHIEVEMENT UNLOCKED</div><div style="font-family:var(--dbz-display);font-size:13px;color:var(--dbz-gold-hi);">${ach.title}</div></div>`;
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
      bar.querySelector('#dbz-trial-text').textContent = trialText;
      const nb = bar.querySelector('#btn-next-trial');
      nb.style.display = showNextTrial ? 'inline-block' : 'none';
      if (onNextTrial) nb.onclick = () => { this.synth.confirm(); onNextTrial(); };
    } else if (bar) {
      bar.style.display = 'none';
    }
    if (tape) {
      tape.style.display = inputHistory.length ? 'flex' : 'none';
      tape.innerHTML = inputHistory.slice(0, 6).map((x) => `<div class="dbz-input-chip">${x.label}</div>`).join('');
    }
  }

  showContextPrompt(text, durationMs = 1900) {
    if (!text || text === this._lastPromptText || this._clashActive) return;
    this._lastPromptText = text;
    const el = this.root.querySelector('#dbz-context-prompt');
    el.textContent = text;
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

  showCallout(text) {
    if (this.lobby.style.display !== 'none' || this._clashActive) return;
    const el = this.root.querySelector('#dbz-callout');
    el.textContent = String(text || '').toUpperCase();
    el.style.display = 'block';
    el.style.opacity = '1';
    clearTimeout(this._calloutTimer);
    this._calloutTimer = setTimeout(() => {
      el.style.opacity = '0';
      el.style.display = 'none';
      el.textContent = '';
    }, 1150);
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
  } = {}) {
    if (this.lobby.style.display !== 'none' || this.root.style.display === 'none') return;
    const overlay = this.root.querySelector('#dbz-ko-overlay');
    const card = this.root.querySelector('#dbz-ko-card');
    card.classList.toggle('defeat', !won);
    this.root.querySelector('#dbz-ko-title').textContent = won ? 'VICTORY' : 'K.O. — DEFEAT';
    this.root.querySelector('#dbz-ko-sub').textContent = `${String(winnerName).toUpperCase()} WINS${extraNote ? ` · ${extraNote}` : ''}`;
    this.root.querySelector('#dbz-ko-rank').textContent = grade;

    const pills = [
      `<span class="dbz-ko-pill gold">+${zeniReward} ZENI · +${bpReward} BP</span>`,
      `<span class="dbz-ko-pill">MAX COMBO: ${maxCombo}</span>`,
      `<span class="dbz-ko-pill">HITS: ${hitsLanded} · VANISH: ${vanishesLanded}</span>`,
    ];
    if (ddaSummary?.tierLabel) pills.push(`<span class="dbz-ko-pill">CPU: ${ddaSummary.tierLabel}</span>`);
    else if (modeLabel) pills.push(`<span class="dbz-ko-pill">${modeLabel}</span>`);
    this.root.querySelector('#dbz-ko-stats').innerHTML = pills.join('');

    const contBtn = this.root.querySelector('#btn-ko-continue');
    if (contBtn) {
      contBtn.style.display = continueLabel ? 'inline-block' : 'none';
      if (continueLabel) contBtn.textContent = continueLabel;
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
      if (gradeData.grade === 'S' && won) p.sRanks = (p.sRanks || 0) + 1;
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
    if (extras.wonTournament) p.tournamentsWon = (p.tournamentsWon || 0) + 1;
    if (extras.survivalWavesCleared > (p.bestSurvivalWave || 0)) p.bestSurvivalWave = extras.survivalWavesCleared;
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

  _renderBench(side, teamBattle) {
    const row = this.root.querySelector(`#dbz-p${side}-bench`);
    if (!row) return;
    if (!teamBattle || !teamBattle.isTeamBattle()) {
      row.style.display = 'none';
      return;
    }
    const team = teamBattle.teams[side];
    const act = teamBattle.activeIdx[side];
    row.style.display = 'flex';
    const html = [];
    let keyNum = 1;
    for (let i = 0; i < team.length; i++) {
      if (i === act) continue;
      const m = team[i];
      const def = FIGHTERS_DATA[m.fighterId] || FIGHTERS_DATA.goku;
      const pct = Math.max(0, Math.min(100, (m.hp / Math.max(1, m.maxHp)) * 100));
      html.push(`
        <div class="dbz-bench-pill ${m.ko ? 'ko' : ''}" data-side="${side}" data-tidx="${i}">
          ${side === 0 ? `<span class="dbz-bench-key">[${keyNum++}]</span>` : ''}
          <img src="${def.portraitPath}" alt="${def.name}" />
          <div class="dbz-bench-hp"><div style="width:${pct}%;"></div></div>
        </div>
      `);
    }
    row.innerHTML = html.join('');
    if (side === 0) {
      row.querySelectorAll('[data-tidx]').forEach((el) => {
        el.addEventListener('click', () => this.callbacks.onTagSwitch(Number(el.dataset.tidx)));
      });
    }
  }

  updateFromSim(sim, { fps = 60, localSlot = 0 } = {}) {
    const f0 = sim.fighters[0];
    const f1 = sim.fighters[1];
    const d0 = FIGHTERS_DATA[f0.fighterId] || FIGHTERS_DATA.goku;
    const d1 = FIGHTERS_DATA[f1.fighterId] || FIGHTERS_DATA.vegeta;

    const updateCard = (prefix, f, def) => {
      const card = this.root.querySelector(`#dbz-${prefix}-card`);
      if (card) card.classList.toggle('awakened', Boolean(f.isAwakened || f.sparkingMode));
      const img = this.root.querySelector(`#dbz-${prefix}-img`);
      if (img && !img.src.endsWith(def.portraitPath.replace('./', ''))) img.src = def.portraitPath;
      this.root.querySelector(`#dbz-${prefix}-name`).textContent = def.name.replace('FUTURE ', '').replace('TEEN ', '');
      const ssjTag = this.root.querySelector(`#dbz-${prefix}-ssj`);
      if (ssjTag) {
        ssjTag.textContent = def.isSSJ2 ? 'SSJ2' : (f.fighterId === 'goku' || f.fighterId === 'vegeta' || f.fighterId === 'trunks') ? 'SSJ' : 'MAX';
        ssjTag.style.display = f.isAwakened ? 'inline-block' : 'none';
      }
      const hpPct = Math.max(0, Math.min(100, (f.hp / Math.max(1, f.maxHp)) * 100));
      this.root.querySelector(`#dbz-${prefix}-hp-fill`).style.width = `${hpPct}%`;
      this.root.querySelector(`#dbz-${prefix}-hp-trail`).style.width = `${hpPct}%`;
      const kiPct = Math.max(0, Math.min(100, (f.ki / f.maxKi) * 100));
      const kiEl = this.root.querySelector(`#dbz-${prefix}-ki`);
      kiEl.style.width = `${kiPct}%`;
      kiEl.classList.toggle('maxed', kiPct >= 95 || f.sparkingMode);

      const stEl = this.root.querySelector(`#dbz-${prefix}-stocks`);
      if (stEl.children.length !== 4) {
        stEl.innerHTML = '<span class="dbz-stock-pip"></span><span class="dbz-stock-pip"></span><span class="dbz-stock-pip"></span><span class="dbz-stock-pip"></span>';
      }
      for (let i = 0; i < 4; i++) stEl.children[i].classList.toggle('on', i < f.skillStocks);
    };

    updateCard('p0', f0, d0);
    updateCard('p1', f1, d1);
    if (sim.tick % 10 === 0) {
      this._renderBench(0, sim.teamBattle);
      this._renderBench(1, sim.teamBattle);
    }

    // Top-center 180 Match Timer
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

    // Kinetic Gutter Combo Counter (shows only on active 2+ hit combos!)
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

    // Skill Dock readiness highlights
    const me = sim.fighters[localSlot] || f0;
    const rival = sim.fighters[1 - localSlot] || f1;
    this.root.querySelector('#dbz-sk-strike')?.classList.toggle('ready', me.state !== 'hitstun');
    this.root.querySelector('#dbz-sk-special')?.classList.toggle('ready', me.ki >= 1.0 && me.specialCooldownTicks === 0);
    this.root.querySelector('#dbz-sk-beam')?.classList.toggle('ready', me.ki >= 1.5 && me.beamCooldownTicks === 0);
    this.root.querySelector('#dbz-sk-vanish')?.classList.toggle('ready', me.ki >= 0.75 || me.skillStocks >= 1);
    this.root.querySelector('#dbz-sk-awaken')?.classList.toggle('ready', !me.isAwakened && (me.ki >= 2.0 || me.skillStocks >= 2));

    // Clash Banner & Contextual Prompts (<= 28 total HUD words!)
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
      else if (!me.isAwakened && me.skillStocks >= 2 && !this._notifiedAwaken) {
        this._notifiedAwaken = true;
        this.callbacks.onUiSound('awaken_ready');
        this.showContextPrompt('[R] AWAKEN', 2000);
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
