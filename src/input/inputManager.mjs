/**
 * Unified Market-Ready Input Manager (v17.0 AAA Evolution):
 *  - Standard (Sparking! ZERO) vs. Classic Tenkaichi control presets + Custom Keybind Remapping (localStorage persisted)
 *  - Alt hold-to-peek Technique/Transform Radial Wheel, Revenge Counter, Sparking! Overdrive charge, Tier Ascension & Co-Op Target Switch
 *  - Plug-and-Play Web Gamepad API (`navigator.getGamepads()`) + Dual-Rumble Haptics
 *  - Accessibility & Camera Comfort Settings (Sensitivity, Invert Y, Screen Shake, Base FOV, Flash/Fog Relief, Subtitles, Colorblind Palette)
 *  - Free-Fly Pointer Lock enabled by default for live play (`pointerLockFreeFly: true`) and STRICTLY disabled in `?agent=1`.
 * Pure zero-DOM-at-import design so headless Node unit tests can test presets, remapping & gamepad decoding cleanly.
 */

export const KEYBINDS_SAVE_KEY = 'dbz_sparking_horizon_keybinds_v1';
export const ACCESSIBILITY_SAVE_KEY = 'dbz_sparking_horizon_a11y_v1';
export const CONTROL_PRESET_SAVE_KEY = 'dbz_sparking_horizon_ctrl_preset_v1';

export const DEFAULT_KEYBINDS = {
  moveForward: 'KeyW',
  moveBack: 'KeyS',
  moveLeft: 'KeyA',
  moveRight: 'KeyD',
  ascend: 'Space',
  dive: 'KeyC',
  dash: 'ShiftLeft',
  zBurst: 'KeyX',
  kiCharge: 'KeyE',
  guardVanish: 'KeyF',
  grab: 'KeyV',
  revengeCounter: 'KeyB',
  special: 'KeyG',
  superBeam: 'KeyQ',
  awaken: 'KeyR',
  radialPeek: 'AltLeft',
  lockOn: 'Tab',
  targetSwitch: 'KeyN',
  tagNext: 'Digit1',
  tagPrev: 'Digit2',
  resetTraining: 'Backspace',
};

export const CONTROL_PRESETS = Object.freeze({
  standard: Object.freeze({
    id: 'standard',
    label: 'STANDARD (SPARKING)',
    hint: 'SPACE Ascend · SHIFT Dash · E Charge Ki · F Guard/Vanish · R Transform · Q Ultimate · ALT Tech Wheel',
    binds: Object.freeze({ ...DEFAULT_KEYBINDS }),
  }),
  classic_tenkaichi: Object.freeze({
    id: 'classic_tenkaichi',
    label: 'CLASSIC TENKAICHI',
    hint: 'R/F Ascend-Dive · SPACE Dash · SHIFT Charge Ki · C Guard/Vanish · T Transform · Q Ultimate · ALT Tech Wheel',
    binds: Object.freeze({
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
    }),
  }),
});

export const KEYBIND_LABELS = {
  moveForward: 'Forward',
  moveBack: 'Backward',
  moveLeft: 'Strafe Left',
  moveRight: 'Strafe Right',
  ascend: 'Jump / Ascend',
  dive: 'Dive Down',
  dash: 'Dragon Dash / Z-Step',
  zBurst: 'Z-Burst Flank Dash',
  kiCharge: 'Charge Ki / Sparking!',
  guardVanish: 'Guard / Just-Guard / Vanish',
  grab: 'Grab / Throw Break',
  revengeCounter: 'Revenge Counter',
  special: 'Signature Special',
  superBeam: 'Ultimate Super Beam',
  awaken: 'Ascend Tier / Transform',
  radialPeek: 'Technique Radial Wheel',
  lockOn: 'Lock-On / Free-Fly',
  targetSwitch: 'Co-Op Target Switch',
  tagNext: 'Tag Switch Next',
  tagPrev: 'Tag Switch Prev',
  resetTraining: 'Training Reset',
};

export const VALID_COLORBLIND_MODES = ['none', 'protanopia', 'deuteranopia', 'tritanopia'];
export const VALID_VOICE_CHATTER_LEVELS = ['reduced', 'classic', 'minimal'];
export const VALID_SUBTITLE_MODES = ['major', 'all', 'off'];

export const DEFAULT_A11Y_SETTINGS = {
  cameraSensitivity: 1.0, // 0.4 .. 2.0
  invertY: false,
  screenShake: 1.0, // 0.0 .. 1.0
  baseFov: 62, // 54 .. 82 degrees
  reducedFlash: false, // Impact-Flash / Motion Relief
  fogRelief: false, // Fog / Volcanic Darkness Relief
  pointerLockFreeFly: true, // Free-Fly Pointer Lock (default ON in live play, strictly OFF in ?agent=1!)
  subtitles: true, // Backwards-compatible boolean mirror (`subtitleMode !== 'off'`)
  subtitleMode: 'major', // 'major' | 'all' | 'off'
  voiceChatterLevel: 'reduced', // 'reduced' | 'classic' | 'minimal'
  colorblindMode: 'none', // none | protanopia | deuteranopia | tritanopia
  rumbleEnabled: true,
};

function sanitizeA11ySettings(raw = {}) {
  const merged = { ...DEFAULT_A11Y_SETTINGS, ...(raw || {}) };
  merged.cameraSensitivity = Math.max(0.4, Math.min(2.0, Number.isFinite(Number(merged.cameraSensitivity)) ? Number(merged.cameraSensitivity) : 1.0));
  merged.screenShake = Math.max(0.0, Math.min(1.0, Number.isFinite(Number(merged.screenShake)) ? Number(merged.screenShake) : 1.0));
  merged.baseFov = Math.max(54, Math.min(82, Math.round(Number.isFinite(Number(merged.baseFov)) ? Number(merged.baseFov) : 62)));
  merged.invertY = Boolean(merged.invertY);
  merged.reducedFlash = Boolean(merged.reducedFlash);
  merged.fogRelief = Boolean(merged.fogRelief);
  merged.pointerLockFreeFly = Boolean(merged.pointerLockFreeFly);
  merged.voiceChatterLevel = VALID_VOICE_CHATTER_LEVELS.includes(merged.voiceChatterLevel) ? merged.voiceChatterLevel : 'reduced';
  const hasExplicitMode = Boolean(raw && typeof raw === 'object' && 'subtitleMode' in raw && VALID_SUBTITLE_MODES.includes(raw.subtitleMode));
  const hasExplicitBool = Boolean(raw && typeof raw === 'object' && 'subtitles' in raw && !hasExplicitMode);
  if (hasExplicitMode) {
    merged.subtitleMode = raw.subtitleMode;
    merged.subtitles = merged.subtitleMode !== 'off';
  } else if (hasExplicitBool) {
    merged.subtitles = raw.subtitles !== false;
    merged.subtitleMode = merged.subtitles
      ? (VALID_SUBTITLE_MODES.includes(merged.subtitleMode) && merged.subtitleMode !== 'off' ? merged.subtitleMode : 'major')
      : 'off';
  } else {
    merged.subtitleMode = VALID_SUBTITLE_MODES.includes(merged.subtitleMode) ? merged.subtitleMode : 'major';
    merged.subtitles = merged.subtitleMode !== 'off';
  }
  merged.rumbleEnabled = merged.rumbleEnabled !== false;
  merged.colorblindMode = VALID_COLORBLIND_MODES.includes(merged.colorblindMode) ? merged.colorblindMode : 'none';
  return merged;
}

export function formatKeyCodeLabel(code) {
  if (!code) return '?';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'SHIFT';
  if (code === 'ControlLeft' || code === 'ControlRight') return 'CTRL';
  if (code === 'AltLeft' || code === 'AltRight') return 'ALT';
  if (code === 'Space') return 'SPACE';
  if (code === 'Tab') return 'TAB';
  if (code === 'Backspace') return 'BKSP';
  return code.toUpperCase().slice(0, 6);
}

export class InputConfigStore {
  constructor(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
    this.storage = storage;
    this.controlPreset = 'standard';
    this.binds = { ...DEFAULT_KEYBINDS };
    this.a11y = { ...DEFAULT_A11Y_SETTINGS };
    this.activeDevice = 'kbm'; // 'kbm' | 'gamepad'
    this._prevGpButtons = new Array(20).fill(false);
    this.load();
  }

  load() {
    if (!this.storage) return;
    try {
      const savedPreset = this.storage.getItem(CONTROL_PRESET_SAVE_KEY);
      if (savedPreset && CONTROL_PRESETS[savedPreset]) {
        this.controlPreset = savedPreset;
        this.binds = { ...DEFAULT_KEYBINDS, ...CONTROL_PRESETS[savedPreset].binds };
      }
    } catch (_) {}
    try {
      const rawK = this.storage.getItem(KEYBINDS_SAVE_KEY);
      if (rawK) {
        const parsed = JSON.parse(rawK);
        if (parsed && typeof parsed === 'object') {
          this.binds = { ...this.binds, ...parsed };
        }
      }
    } catch (_) {}
    try {
      const rawA = this.storage.getItem(ACCESSIBILITY_SAVE_KEY);
      if (rawA) this.a11y = sanitizeA11ySettings(JSON.parse(rawA));
    } catch (_) {}
  }

  setActiveDevice(device) {
    if (device === 'kbm' || device === 'gamepad') {
      this.activeDevice = device;
    }
  }

  save() {
    if (!this.storage) return;
    try {
      this.storage.setItem(CONTROL_PRESET_SAVE_KEY, this.controlPreset);
      this.storage.setItem(KEYBINDS_SAVE_KEY, JSON.stringify(this.binds));
      this.storage.setItem(ACCESSIBILITY_SAVE_KEY, JSON.stringify(this.a11y));
    } catch (_) {}
  }

  getControlPreset() {
    return this.controlPreset;
  }

  setControlPreset(presetId = 'standard') {
    const preset = CONTROL_PRESETS[presetId] || CONTROL_PRESETS.standard;
    this.controlPreset = preset.id;
    this.binds = { ...DEFAULT_KEYBINDS, ...preset.binds };
    this.save();
    return { preset: this.controlPreset, binds: { ...this.binds } };
  }

  rebind(action, newCode) {
    if (!(action in DEFAULT_KEYBINDS) || !newCode) return false;
    // Swap if another action already uses this key so zero duplicate conflicts exist!
    const prevCode = this.binds[action];
    for (const [k, v] of Object.entries(this.binds)) {
      if (k !== action && v === newCode) {
        this.binds[k] = prevCode;
      }
    }
    this.binds[action] = newCode;
    this.save();
    return true;
  }

  resetBinds() {
    const preset = CONTROL_PRESETS[this.controlPreset] || CONTROL_PRESETS.standard;
    this.binds = { ...DEFAULT_KEYBINDS, ...preset.binds };
    this.save();
  }

  updateA11y(partial) {
    const patch = { ...(partial || {}) };
    if ('subtitles' in patch && !('subtitleMode' in patch)) {
      patch.subtitleMode = patch.subtitles === false
        ? 'off'
        : (this.a11y.subtitleMode === 'off' ? 'major' : this.a11y.subtitleMode);
    } else if ('subtitleMode' in patch && VALID_SUBTITLE_MODES.includes(patch.subtitleMode)) {
      patch.subtitles = patch.subtitleMode !== 'off';
    }
    this.a11y = sanitizeA11ySettings({ ...this.a11y, ...patch });
    this.save();
  }

  /**
   * Strict guard for Free-Fly Pointer Lock: ON by default in live Free-Fly and NEVER allowed in `?agent=1`.
   */
  shouldAllowPointerLock({ isAgentMode = false, lockOn = true, isAttract = false, settingsOpen = false } = {}) {
    if (isAgentMode || lockOn || isAttract || settingsOpen) return false;
    return Boolean(this.a11y.pointerLockFreeFly);
  }

  getGlyph(action) {
    if (this.activeDevice === 'gamepad') {
      const gpMap = {
        attack: 'X',
        ki: 'Y',
        special: 'LB+Y',
        superBeam: 'RT+Y',
        guardVanish: 'B',
        revengeCounter: 'B+LT',
        awaken: 'R3',
        radialPeek: 'VIEW',
        ascend: 'A',
        dash: 'RB',
        zBurst: 'LT+RB',
        kiCharge: 'LT',
        targetSwitch: 'D-D',
        tagNext: 'D-R',
        tagPrev: 'D-L',
        lockOn: 'L3',
      };
      if (gpMap[action]) return gpMap[action];
    }
    if (action === 'attack') return 'LMB';
    if (action === 'ki') return 'RMB';
    return formatKeyCodeLabel(this.binds[action] || DEFAULT_KEYBINDS[action]);
  }

  /**
   * Decodes a standard W3C Gamepad snapshot (Xbox/DualSense/Switch Pro layout) into clean DBZ combat actions.
   */
  pollGamepadSnapshot(gp = null) {
    const pad = gp || (typeof navigator !== 'undefined' && navigator.getGamepads ? Array.from(navigator.getGamepads()).find((g) => g && g.connected) : null);
    if (!pad) return null;

    const btns = pad.buttons || [];
    const axes = pad.axes || [];
    const dead = (v, dz = 0.16) => (Math.abs(v || 0) < dz ? 0 : Math.max(-1, Math.min(1, v)));
    const held = (i) => Boolean(btns[i]?.pressed || (btns[i]?.value || 0) > 0.45);
    const edge = (i) => held(i) && !this._prevGpButtons[i];

    const moveX = dead(axes[0], 0.16);
    const moveZ = -dead(axes[1], 0.16);
    const camX = dead(axes[2], 0.18);
    const camY = dead(axes[3], 0.18);

    // Standard W3C Mapping:
    // 0=A (Jump/Ascend), 1=B (Guard/Vanish), 2=X (Melee Rush/Heavy), 3=Y (Ki Blast)
    // 4=LB (Dive / Mod), 5=RB (Dragon Dash/Z-Step), 6=LT (Ki Charge / Sparking), 7=RT (Beam/Special Mod)
    // 8=View/Share (Radial Tech Wheel), 9=Start (Pause), 10=L3 (Lock-On), 11=R3 (Tier Ascend)
    // 12=D-Up (Special), 13=D-Down (Co-Op Target Switch), 14=D-Left (Tag Prev), 15=D-Right (Tag Next)
    const rt = held(7);
    const lb = held(4);
    const out = {
      connected: true,
      id: pad.id || 'Gamepad',
      moveX,
      moveZ,
      camX,
      camY,
      ascend: held(0),
      ascendPressed: edge(0),
      dive: lb && !held(2) && !held(3),
      dash: held(5),
      dashTap: edge(5),
      zBurstPressed: (held(6) && edge(5)) || (held(5) && edge(6)),
      attackPressed: edge(2) && !rt && !held(1),
      heavyHold: held(2) && rt,
      finisherDir: held(0) ? 1 : lb ? -1 : moveZ > 0.55 ? 2 : 0,
      kiBlastTap: edge(3) && !rt && !lb,
      kiBlastHold: held(3) && !rt && !lb,
      specialPressed: (lb && edge(3)) || edge(12),
      beamPressed: rt && edge(3),
      guardHold: held(1),
      perceptionHold: held(1) && held(4),
      vanishPressed: edge(1),
      grabPressed: held(1) && edge(2),
      revengePressed: (held(1) && edge(6)) || (lb && edge(1)),
      chargeHold: held(6),
      sparkingChargeHold: held(6),
      transformPressed: edge(11) || (lb && edge(7)),
      radialPeek: held(8),
      targetSwitchPressed: edge(13),
      clashMash: edge(0) || edge(2),
      clashSurge: edge(6),
      toggleLockOn: edge(10),
      tagNext: edge(15),
      tagPrev: edge(14),
      pausePressed: edge(9),
    };

    const anyInput =
      Math.abs(moveX) > 0.2 ||
      Math.abs(moveZ) > 0.2 ||
      btns.some((b) => b?.pressed);
    if (anyInput) this.activeDevice = 'gamepad';

    for (let i = 0; i < Math.min(20, btns.length); i++) {
      this._prevGpButtons[i] = held(i);
    }
    return out;
  }

  triggerRumble(strong = 0.55, weak = 0.35, durationMs = 110) {
    if (!this.a11y.rumbleEnabled || this.activeDevice !== 'gamepad') return;
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
    const pad = Array.from(navigator.getGamepads()).find((g) => g && g.connected);
    const act = pad?.vibrationActuator;
    if (!act) return;
    try {
      if (typeof act.playEffect === 'function') {
        act.playEffect('dual-rumble', {
          startDelay: 0,
          duration: durationMs,
          weakMagnitude: Math.max(0, Math.min(1, weak)),
          strongMagnitude: Math.max(0, Math.min(1, strong)),
        }).catch(() => {});
      } else if (typeof act.pulse === 'function') {
        act.pulse(Math.max(strong, weak), durationMs).catch(() => {});
      }
    } catch (_) {}
  }
}
