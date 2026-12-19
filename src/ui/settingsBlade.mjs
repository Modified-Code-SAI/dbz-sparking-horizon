/**
 * Bold Manga-Panel Pause, Dual Control Presets (Standard vs. Classic Tenkaichi),
 * Interactive Keybind Remapping, Independent 4-Bus Audio Mixer + Voice Chatter Pacing
 * (REDUCED / CLASSIC / MINIMAL), Graphics Quality, Full Comfort Suite (FOV 54-82,
 * Flash/Motion Relief, Fog Relief, Colorblind, Captions, Free-Fly Mouse Lock) & Training Dojo (v18.0).
 * Zero Unicode emojis anywhere.
 */

import { DEFAULT_KEYBINDS, KEYBIND_LABELS, formatKeyCodeLabel } from '../input/inputManager.mjs';

export const CONTROL_PRESET_SAVE_KEY = 'dbz_sparking_horizon_ctrl_preset_v1';

export const VOICE_CHATTER_OPTIONS = Object.freeze([
  { id: 'reduced', label: 'REDUCED', hint: 'Crisp anime pacing (default — athletic efforts + key moments)' },
  { id: 'classic', label: 'CLASSIC', hint: 'Frequent combat callouts and banter exchanges' },
  { id: 'minimal', label: 'MINIMAL', hint: 'Major dramatic moments, Ultimates & Announcer only' },
]);

export const CONTROL_PRESETS = Object.freeze({
  standard: {
    id: 'standard',
    label: 'STANDARD (SPARKING)',
    hint: 'SPACE Ascend · SHIFT Dash · E Charge Ki · F Guard/Vanish · R Transform · Q Ultimate',
    binds: { ...DEFAULT_KEYBINDS },
  },
  classic_tenkaichi: {
    id: 'classic_tenkaichi',
    label: 'CLASSIC TENKAICHI',
    hint: 'R/F Ascend-Dive · SPACE Dash · SHIFT Charge Ki · C Guard/Vanish · T Transform · Q Ultimate',
    binds: {
      moveForward: 'KeyW',
      moveBack: 'KeyS',
      moveLeft: 'KeyA',
      moveRight: 'KeyD',
      ascend: 'KeyR',
      dive: 'KeyF',
      dash: 'Space',
      zBurst: 'KeyX',
      kiCharge: 'ShiftLeft',
      guardVanish: 'KeyC',
      grab: 'KeyV',
      revengeCounter: 'KeyB',
      special: 'KeyE',
      superBeam: 'KeyQ',
      awaken: 'KeyT',
      radialPeek: 'AltLeft',
      lockOn: 'Tab',
      targetSwitch: 'KeyN',
      tagNext: 'Digit1',
      tagPrev: 'Digit2',
      resetTraining: 'Backspace',
    },
  },
});

function loadSavedControlPreset() {
  try {
    const val = localStorage.getItem(CONTROL_PRESET_SAVE_KEY);
    return val && CONTROL_PRESETS[val] ? val : 'standard';
  } catch (_) {
    return 'standard';
  }
}

function saveControlPreset(id) {
  try {
    localStorage.setItem(CONTROL_PRESET_SAVE_KEY, id);
  } catch (_) {}
}

export function buildSettingsBlade({
  audioSettings,
  inputStore,
  showFpsOverlay,
  onResume,
  onRestart,
  onReturnToTitle,
  onQualityChange,
  onAudioChange,
  onFpsToggle,
  onA11yChange,
  onKeybindChange,
  onControlPresetChange = () => {},
  onTrainingConfigChange,
  onResetTrainingPositions,
  synth,
}) {
  const wrap = document.createElement('div');
  wrap.id = 'dbz-settings-blade';
  wrap.className = 'dbz-blade-backdrop';
  wrap.style.display = 'none';

  let activeTab = 'controls';
  let activeQuality = 'auto';
  let activePreset = loadSavedControlPreset();
  let activeChatter =
    audioSettings?.voiceChatterLevel ||
    inputStore?.a11y?.voiceChatterLevel ||
    'reduced';
  if (!VOICE_CHATTER_OPTIONS.some((x) => x.id === activeChatter)) activeChatter = 'reduced';
  let listeningAction = null;
  let trainingState = { active: false, dummyBehavior: 'stand', autoRefillHp: true, autoRefillKi: true };
  const initialPtrLock = inputStore.a11y?.pointerLockFreeFly !== undefined
    ? Boolean(inputStore.a11y.pointerLockFreeFly)
    : true;

  wrap.innerHTML = `
    <div class="dbz-blade">
      <div class="dbz-logo-title" style="font-size:22px;">PAUSED <span>&amp; OPTIONS</span></div>
      <div class="dbz-mode-nav" style="grid-template-columns:repeat(3,1fr);">
        <button class="dbz-tab active" data-stab="controls">CONTROLS</button>
        <button class="dbz-tab" data-stab="audio">AUDIO</button>
        <button class="dbz-tab" data-stab="display">COMFORT &amp; A11Y</button>
      </div>

      <div id="stab-controls" style="display:flex;flex-direction:column;gap:7px;">
        <div class="dbz-sec-label">
          <span>CONTROL SCHEME PRESET</span>
          <span id="dbz-gp-badge" style="color:var(--dbz-gold-hi);">KB + MOUSE</span>
        </div>
        <div class="dbz-pill-row" id="dbz-preset-pills">
          <button class="dbz-pill gold ${activePreset === 'standard' ? 'active' : ''}" data-preset="standard" type="button">STANDARD</button>
          <button class="dbz-pill gold ${activePreset === 'classic_tenkaichi' ? 'active' : ''}" data-preset="classic_tenkaichi" type="button">CLASSIC TENKAICHI</button>
        </div>
        <div id="dbz-preset-hint" style="font-size:9.5px;font-weight:700;color:#cbd5e1;padding:4px 8px;background:#10172b;border-left:3px solid var(--dbz-gold);">
          ${CONTROL_PRESETS[activePreset].hint}
        </div>
        <div class="dbz-sec-label">
          <span>KEYBIND REMAPPING (CLICK TO REBIND)</span>
          <span style="color:#94a3b8;">ALT = TECH WHEEL</span>
        </div>
        <div id="dbz-binds-list" style="display:flex;flex-direction:column;gap:4px;max-height:228px;overflow-y:auto;"></div>
        <button class="dbz-btn sec" id="btn-reset-binds" type="button">RESET PRESET DEFAULTS</button>
      </div>

      <div id="stab-audio" style="display:none;flex-direction:column;gap:10px;">
        <div class="dbz-sec-label">4-BUS STUDIO MIXER</div>
        ${[
          ['master', 'MASTER', '#f97316', 0.85],
          ['music', 'MUSIC', '#38bdf8', 0.82],
          ['sfx', 'COMBAT SFX', '#fde047', 0.90],
          ['voice', 'WARRIOR VOICES', '#a855f7', 0.78],
        ]
          .map(
            ([k, lbl, col, defVal]) => `
          <label style="display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:11px;font-weight:800;color:#e2e8f0;padding:5px 8px;background:#10172b;border:1.5px solid var(--dbz-ink);">
            <span style="width:110px;">${lbl}</span>
            <input data-aud="${k}" type="range" min="0" max="100" value="${Math.round((audioSettings[k] ?? defVal) * 100)}" style="flex:1;accent-color:${col};" />
            <span data-aud-val="${k}" style="width:36px;text-align:right;color:${col};">${Math.round((audioSettings[k] ?? defVal) * 100)}%</span>
          </label>
        `
          )
          .join('')}
        <div class="dbz-sec-label" style="margin-top:4px;">
          <span>VOICE CHATTER</span>
          <span style="color:var(--dbz-gold-hi);">COMBAT PACING</span>
        </div>
        <div class="dbz-pill-row" id="dbz-chatter-pills">
          ${VOICE_CHATTER_OPTIONS.map(
            (opt) => `<button class="dbz-pill gold ${activeChatter === opt.id ? 'active' : ''}" data-chatter="${opt.id}" type="button">${opt.label}</button>`
          ).join('')}
        </div>
        <div id="dbz-chatter-hint" style="font-size:9.5px;font-weight:700;color:#cbd5e1;padding:5px 8px;background:#10172b;border-left:3px solid var(--dbz-cyan);">
          ${(VOICE_CHATTER_OPTIONS.find((x) => x.id === activeChatter) || VOICE_CHATTER_OPTIONS[0]).hint}
        </div>
      </div>

      <div id="stab-display" style="display:none;flex-direction:column;gap:8px;">
        <div class="dbz-sec-label">GRAPHICS QUALITY</div>
        <div class="dbz-pill-row" id="dbz-qual-pills">
          ${['auto', 'ultra', 'high', 'balanced', 'performance']
            .map((q) => `<button class="dbz-pill ${q === 'auto' ? 'active' : ''}" data-qual="${q}" type="button">${q.toUpperCase()}</button>`)
            .join('')}
        </div>

        <div class="dbz-sec-label">CAMERA &amp; COMFORT SUITE</div>
        <label style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:10px;font-weight:800;color:#cbd5e1;">
          <span style="width:112px;">BASE FOV</span>
          <input id="a11y-base-fov" type="range" min="54" max="82" value="${Math.round(inputStore.a11y.baseFov ?? 62)}" style="flex:1;accent-color:#f97316;" />
          <span id="a11y-fov-val" style="width:36px;text-align:right;color:#fde047;">${Math.round(inputStore.a11y.baseFov ?? 62)}DEG</span>
        </label>
        <label style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:10px;font-weight:800;color:#cbd5e1;">
          <span style="width:112px;">CAM SENSITIVITY</span>
          <input id="a11y-cam-sens" type="range" min="40" max="200" value="${Math.round((inputStore.a11y.cameraSensitivity ?? 1) * 100)}" style="flex:1;accent-color:#38bdf8;" />
        </label>
        <label style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:10px;font-weight:800;color:#cbd5e1;">
          <span style="width:112px;">SCREEN SHAKE</span>
          <input id="a11y-shake" type="range" min="0" max="100" value="${Math.round((inputStore.a11y.screenShake ?? 1) * 100)}" style="flex:1;accent-color:#f97316;" />
        </label>

        <div class="dbz-sec-label">COLORBLIND PALETTE (SHAPE-CODED)</div>
        <div class="dbz-pill-row" id="dbz-cb-pills">
          ${[
            ['none', 'STANDARD'],
            ['protanopia', 'PROTAN'],
            ['deuteranopia', 'DEUTERAN'],
            ['tritanopia', 'TRITAN'],
          ]
            .map(([id, lbl]) => `<button class="dbz-pill ${(inputStore.a11y.colorblindMode || 'none') === id ? 'active' : ''}" data-cb="${id}" type="button">${lbl}</button>`)
            .join('')}
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;margin-top:3px;font-size:10px;font-weight:800;color:#cbd5e1;">
          <label style="display:flex;align-items:center;gap:5px;cursor:pointer;"><input type="checkbox" id="a11y-reduced-flash" ${inputStore.a11y.reducedFlash ? 'checked' : ''} style="accent-color:#f97316;" />FLASH / MOTION RELIEF</label>
          <label style="display:flex;align-items:center;gap:5px;cursor:pointer;"><input type="checkbox" id="a11y-fog-relief" ${inputStore.a11y.fogRelief ? 'checked' : ''} style="accent-color:#38bdf8;" />FOG RELIEF</label>
          <label style="display:flex;align-items:center;gap:5px;cursor:pointer;"><input type="checkbox" id="a11y-ptr-lock" ${initialPtrLock ? 'checked' : ''} style="accent-color:#f97316;" />FREE-FLY MOUSE LOCK</label>
          <label style="display:flex;align-items:center;gap:5px;cursor:pointer;"><input type="checkbox" id="a11y-subtitles" ${inputStore.a11y.subtitles ? 'checked' : ''} style="accent-color:#f97316;" />VOICE CAPTIONS</label>
          <label style="display:flex;align-items:center;gap:5px;cursor:pointer;"><input type="checkbox" id="a11y-invert-y" ${inputStore.a11y.invertY ? 'checked' : ''} style="accent-color:#38bdf8;" />INVERT Y-AXIS</label>
          <label style="display:flex;align-items:center;gap:5px;cursor:pointer;"><input type="checkbox" id="a11y-rumble" ${inputStore.a11y.rumbleEnabled ? 'checked' : ''} style="accent-color:#f97316;" />PAD RUMBLE</label>
          <label style="display:flex;align-items:center;gap:5px;cursor:pointer;"><input type="checkbox" id="dbz-fps-chk" ${showFpsOverlay ? 'checked' : ''} style="accent-color:#38bdf8;" />SHOW FPS</label>
        </div>
      </div>

      <div id="dbz-training-pause-box" style="display:none;flex-direction:column;gap:6px;padding-top:6px;border-top:2px solid var(--dbz-ink);">
        <div class="dbz-sec-label">TRAINING DOJO DUMMY</div>
        <div class="dbz-pill-row" id="dbz-dummy-pills">
          ${['stand', 'guard', 'auto_vanish', 'counter', 'active_cpu']
            .map((b) => `<button class="dbz-pill ${b === 'stand' ? 'active' : ''}" data-dummy="${b}" type="button">${b.replace('_', ' ')}</button>`)
            .join('')}
        </div>
        <button class="dbz-btn sec" id="btn-train-reset-pos" type="button">RESET POSITIONS [BKSP]</button>
      </div>

      <div style="display:flex;flex-direction:column;gap:7px;margin-top:auto;padding-top:8px;">
        <button class="dbz-btn" id="btn-settings-resume" type="button">RESUME</button>
        <div style="display:flex;gap:7px;">
          <button class="dbz-btn sec" style="flex:1;" id="btn-settings-restart" type="button">REMATCH</button>
          <button class="dbz-btn sec" style="flex:1;" id="btn-settings-lobby" type="button">MAIN MENU</button>
        </div>
      </div>
    </div>
  `;

  const applyControlPreset = (presetId) => {
    const preset = CONTROL_PRESETS[presetId] || CONTROL_PRESETS.standard;
    activePreset = preset.id;
    saveControlPreset(activePreset);
    if (typeof inputStore.setControlPreset === 'function') {
      inputStore.setControlPreset(activePreset);
    } else {
      inputStore.binds = { ...preset.binds };
      inputStore.save();
    }
    wrap.querySelectorAll('[data-preset]').forEach((b) => b.classList.toggle('active', b.dataset.preset === activePreset));
    const hintEl = wrap.querySelector('#dbz-preset-hint');
    if (hintEl) hintEl.textContent = preset.hint;
    onControlPresetChange(activePreset, inputStore.binds);
    onKeybindChange(inputStore.binds);
    renderBinds();
  };

  const renderBinds = () => {
    const list = wrap.querySelector('#dbz-binds-list');
    list.innerHTML = '';
    for (const action of Object.keys(DEFAULT_KEYBINDS)) {
      const row = document.createElement('div');
      row.className = 'dbz-bind-row';
      const isListen = listeningAction === action;
      row.innerHTML = `
        <span>${KEYBIND_LABELS[action] || action}</span>
        <button class="dbz-bind-btn ${isListen ? 'listening' : ''}" type="button" data-act="${action}">
          ${isListen ? 'PRESS KEY...' : formatKeyCodeLabel(inputStore.binds[action])}
        </button>
      `;
      row.querySelector('button').addEventListener('click', () => {
        synth.hover();
        listeningAction = action;
        renderBinds();
      });
      list.appendChild(row);
    }
  };
  renderBinds();

  window.addEventListener('keydown', (e) => {
    if (!listeningAction) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.code !== 'Escape') {
      inputStore.rebind(listeningAction, e.code);
      onKeybindChange(inputStore.binds);
    }
    listeningAction = null;
    synth.confirm();
    renderBinds();
  }, { capture: true });

  wrap.querySelectorAll('[data-stab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      synth.hover();
      activeTab = btn.dataset.stab;
      wrap.querySelectorAll('[data-stab]').forEach((b) => b.classList.toggle('active', b.dataset.stab === activeTab));
      ['controls', 'audio', 'display'].forEach((t) => {
        wrap.querySelector(`#stab-${t}`).style.display = t === activeTab ? 'flex' : 'none';
      });
    });
  });

  wrap.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      synth.confirm();
      applyControlPreset(btn.dataset.preset);
    });
  });

  wrap.querySelector('#btn-reset-binds').addEventListener('click', () => {
    synth.confirm();
    applyControlPreset(activePreset);
  });

  wrap.querySelectorAll('[data-aud]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const k = inp.dataset.aud;
      const pct = Number(inp.value);
      audioSettings[k] = pct / 100;
      const lbl = wrap.querySelector(`[data-aud-val="${k}"]`);
      if (lbl) lbl.textContent = `${pct}%`;
      onAudioChange({ ...audioSettings });
    });
  });

  wrap.querySelectorAll('[data-chatter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      synth.hover();
      const lvl = btn.dataset.chatter;
      activeChatter = lvl;
      audioSettings.voiceChatterLevel = lvl;
      wrap.querySelectorAll('[data-chatter]').forEach((b) => b.classList.toggle('active', b.dataset.chatter === lvl));
      const hint = VOICE_CHATTER_OPTIONS.find((x) => x.id === lvl)?.hint || '';
      const hintEl = wrap.querySelector('#dbz-chatter-hint');
      if (hintEl) hintEl.textContent = hint;
      onAudioChange({ ...audioSettings });
      inputStore.updateA11y({ voiceChatterLevel: lvl });
      onA11yChange({ ...inputStore.a11y, voiceChatterLevel: lvl });
    });
  });

  wrap.querySelectorAll('[data-qual]').forEach((btn) => {
    btn.addEventListener('click', () => {
      synth.hover();
      activeQuality = btn.dataset.qual;
      wrap.querySelectorAll('[data-qual]').forEach((b) => b.classList.toggle('active', b.dataset.qual === activeQuality));
      onQualityChange(activeQuality);
    });
  });

  wrap.querySelectorAll('[data-cb]').forEach((btn) => {
    btn.addEventListener('click', () => {
      synth.hover();
      const cb = btn.dataset.cb;
      inputStore.updateA11y({ colorblindMode: cb });
      wrap.querySelectorAll('[data-cb]').forEach((b) => b.classList.toggle('active', b.dataset.cb === cb));
      onA11yChange({ ...inputStore.a11y });
    });
  });

  wrap.querySelector('#a11y-base-fov').addEventListener('input', (e) => {
    const fov = Number(e.target.value);
    const lbl = wrap.querySelector('#a11y-fov-val');
    if (lbl) lbl.textContent = `${Math.round(fov)}DEG`;
    inputStore.updateA11y({ baseFov: fov });
    onA11yChange({ ...inputStore.a11y });
  });
  wrap.querySelector('#a11y-cam-sens').addEventListener('input', (e) => {
    inputStore.updateA11y({ cameraSensitivity: Number(e.target.value) / 100 });
    onA11yChange({ ...inputStore.a11y });
  });
  wrap.querySelector('#a11y-shake').addEventListener('input', (e) => {
    inputStore.updateA11y({ screenShake: Number(e.target.value) / 100 });
    onA11yChange({ ...inputStore.a11y });
  });
  wrap.querySelector('#a11y-reduced-flash').addEventListener('change', (e) => {
    inputStore.updateA11y({ reducedFlash: Boolean(e.target.checked) });
    onA11yChange({ ...inputStore.a11y });
  });
  wrap.querySelector('#a11y-fog-relief').addEventListener('change', (e) => {
    inputStore.updateA11y({ fogRelief: Boolean(e.target.checked) });
    onA11yChange({ ...inputStore.a11y });
  });
  wrap.querySelector('#a11y-ptr-lock').addEventListener('change', (e) => {
    inputStore.updateA11y({ pointerLockFreeFly: Boolean(e.target.checked) });
    onA11yChange({ ...inputStore.a11y });
  });
  wrap.querySelector('#a11y-subtitles').addEventListener('change', (e) => {
    inputStore.updateA11y({ subtitles: Boolean(e.target.checked) });
    onA11yChange({ ...inputStore.a11y });
  });
  wrap.querySelector('#a11y-invert-y').addEventListener('change', (e) => {
    inputStore.updateA11y({ invertY: Boolean(e.target.checked) });
    onA11yChange({ ...inputStore.a11y });
  });
  wrap.querySelector('#a11y-rumble').addEventListener('change', (e) => {
    inputStore.updateA11y({ rumbleEnabled: Boolean(e.target.checked) });
    onA11yChange({ ...inputStore.a11y });
  });
  wrap.querySelector('#dbz-fps-chk').addEventListener('change', (e) => onFpsToggle(Boolean(e.target.checked)));

  wrap.querySelectorAll('[data-dummy]').forEach((btn) => {
    btn.addEventListener('click', () => {
      synth.hover();
      trainingState.dummyBehavior = btn.dataset.dummy;
      wrap.querySelectorAll('[data-dummy]').forEach((b) => b.classList.toggle('active', b.dataset.dummy === trainingState.dummyBehavior));
      onTrainingConfigChange({ ...trainingState });
    });
  });
  wrap.querySelector('#btn-train-reset-pos').addEventListener('click', () => {
    synth.confirm();
    onResetTrainingPositions();
    onResume();
  });

  wrap.querySelector('#btn-settings-resume').addEventListener('click', () => { synth.confirm(); onResume(); });
  wrap.querySelector('#btn-settings-restart').addEventListener('click', () => { synth.confirm(); onRestart(); });
  wrap.querySelector('#btn-settings-lobby').addEventListener('click', () => { synth.back(); onReturnToTitle(); });

  return {
    el: wrap,
    getControlPreset: () => activePreset,
    getVoiceChatterLevel: () => activeChatter,
    setControlPreset: applyControlPreset,
    setTrainingVisible(visible, dummyBeh = 'stand') {
      trainingState.active = Boolean(visible);
      trainingState.dummyBehavior = dummyBeh;
      wrap.querySelector('#dbz-training-pause-box').style.display = visible ? 'flex' : 'none';
      wrap.querySelectorAll('[data-dummy]').forEach((b) => b.classList.toggle('active', b.dataset.dummy === dummyBeh));
    },
    setGamepadBadge(activeDevice) {
      const b = wrap.querySelector('#dbz-gp-badge');
      if (b) b.textContent = activeDevice === 'gamepad' ? 'GAMEPAD ACTIVE' : 'KB + MOUSE';
    },
  };
}
