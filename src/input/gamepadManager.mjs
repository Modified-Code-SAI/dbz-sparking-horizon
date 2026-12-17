/**
 * HTML5 Gamepad + Unified Input Device Manager (Xbox / DualSense Standard Layout).
 * Features:
 *  - Per-frame navigator.getGamepads() polling with gamepadconnected / gamepaddisconnected listeners
 *  - Radial 0.15 deadzone rescaling for Left & Right analog sticks
 *  - Frame-over-frame edge detection (held, justPressed, justReleased) + Hold-Heavy detection
 *  - Active input device tracking ('kbm' | 'gamepad' | 'touch') + Xbox / PlayStation glyph detection
 *  - Comfort-scaled try/catch Dual-Rumble haptics (playRumble)
 */

export const GAMEPAD_DEADZONE = 0.15;

export const STANDARD_BUTTONS = Object.freeze({
  A: 0,          // Cross -> Ascend / Confirm / Mash
  B: 1,          // Circle -> Ki Shoot / Volley / Cancel
  X: 2,          // Square -> Melee Rush / Hold Heavy
  Y: 3,          // Triangle -> Signature Special
  LB: 4,         // L1 -> 2v2 Tag Switch
  RB: 5,         // R1 -> 2v2 Tag Assist
  LT: 6,         // L2 -> Guard / Z-Vanish
  RT: 7,         // R2 -> Dragon Dash / Z-Step
  BACK: 8,       // View / Share -> Lock-On / Free-Fly Toggle
  START: 9,      // Menu / Options -> Pause
  L3: 10,        // Left Stick Click -> Grab / Dive assist
  R3: 11,        // Right Stick Click -> Awaken / Transform
  DPAD_UP: 12,   // D-Up -> Awaken / Transform
  DPAD_DOWN: 13, // D-Down -> Ultimate Super Beam / Meteor
  DPAD_LEFT: 14, // D-Left -> Ki Charge / Sparking Surge
  DPAD_RIGHT: 15,// D-Right -> Ki Charge / Sparking Surge
});

export const ACTION_GLYPHS = Object.freeze({
  strike:  { kbm: 'LMB', xbox: 'X',   playstation: 'SQ',  touch: 'RUSH' },
  shoot:   { kbm: 'RMB', xbox: 'B',   playstation: 'CIR', touch: 'KI' },
  special: { kbm: 'G',   xbox: 'Y',   playstation: 'TRI', touch: 'SPEC' },
  beam:    { kbm: 'Q',   xbox: 'D-DN',playstation: 'D-DN',touch: 'BEAM' },
  vanish:  { kbm: 'F',   xbox: 'LT',  playstation: 'L2',  touch: 'GRD' },
  awaken:  { kbm: 'R',   xbox: 'D-UP',playstation: 'D-UP',touch: 'AWKN' },
  tag:     { kbm: 'T',   xbox: 'LB',  playstation: 'L1',  touch: 'TAG' },
  assist:  { kbm: 'X',   xbox: 'RB',  playstation: 'R1',  touch: 'ASST' },
  dash:    { kbm: 'SHF', xbox: 'RT',  playstation: 'R2',  touch: 'DASH' },
  charge:  { kbm: 'E',   xbox: 'D-LR',playstation: 'D-LR',touch: 'CHG' },
  ascend:  { kbm: 'SPC', xbox: 'A',   playstation: 'CRS', touch: 'UP' },
  lockOn:  { kbm: 'TAB', xbox: 'VIEW',playstation: 'SHR', touch: 'FLY' },
  pause:   { kbm: 'ESC', xbox: 'MENU',playstation: 'OPT', touch: 'MENU' },
});

export function getActionGlyph(action, device = 'kbm', padStyle = 'xbox') {
  const row = ACTION_GLYPHS[action];
  if (!row) return '';
  if (device === 'gamepad') {
    return padStyle === 'playstation' ? row.playstation : row.xbox;
  }
  if (device === 'touch') return row.touch;
  return row.kbm;
}

export function applyRadialDeadzone(rawX, rawY, deadzone = GAMEPAD_DEADZONE) {
  const x = Number.isFinite(rawX) ? rawX : 0;
  const y = Number.isFinite(rawY) ? rawY : 0;
  const dz = Math.max(0, Math.min(0.85, deadzone));
  const mag = Math.hypot(x, y);
  if (mag <= dz || mag < 1e-6) {
    return { x: 0, y: 0, magnitude: 0 };
  }
  const scaled = Math.min(1, (mag - dz) / (1 - dz));
  const factor = scaled / mag;
  return {
    x: x * factor,
    y: y * factor,
    magnitude: scaled,
  };
}

function detectPadStyle(idStr = '') {
  return /dualsense|dualshock|playstation|sony|wireless controller|054c/i.test(String(idStr || ''))
    ? 'playstation'
    : 'xbox';
}

const ACTION_KEYS = [
  'ascend',
  'kiShoot',
  'attack',
  'special',
  'tag',
  'assist',
  'guard',
  'dash',
  'toggleLockOn',
  'pause',
  'grab',
  'awaken',
  'beam',
  'charge',
  'dive',
];

function createActionFlags() {
  const out = {};
  for (const k of ACTION_KEYS) out[k] = false;
  return out;
}

export class GamepadManager {
  constructor({
    deadzone = GAMEPAD_DEADZONE,
    rumbleScale = 1.0,
    heavyHoldMs = 175,
    onDeviceChange = null,
    onConnectionChange = null,
  } = {}) {
    this.deadzone = Math.max(0.02, Math.min(0.45, deadzone));
    this.rumbleScale = Math.max(0, Math.min(1, rumbleScale));
    this.heavyHoldMs = Math.max(80, heavyHoldMs);
    this.onDeviceChange = typeof onDeviceChange === 'function' ? onDeviceChange : null;
    this.onConnectionChange = typeof onConnectionChange === 'function' ? onConnectionChange : null;

    this.activeDevice = 'kbm'; // 'kbm' | 'gamepad' | 'touch'
    this.padStyle = 'xbox';    // 'xbox' | 'playstation'
    this.connectedIndex = -1;
    this.connected = false;
    this.padId = '';

    this._prevHeld = createActionFlags();
    this._attackDownAtMs = 0;
    this._heavyTriggered = false;
    this.lastState = this._buildEmptyState();

    this._boundConnect = (e) => this._handleConnect(e);
    this._boundDisconnect = (e) => this._handleDisconnect(e);
    this._boundKeyOrMouse = () => this.setActiveDevice('kbm');
    this._boundTouch = () => this.setActiveDevice('touch');

    if (typeof window !== 'undefined') {
      window.addEventListener('gamepadconnected', this._boundConnect);
      window.addEventListener('gamepaddisconnected', this._boundDisconnect);
      window.addEventListener('keydown', this._boundKeyOrMouse, { passive: true });
      window.addEventListener('mousedown', this._boundKeyOrMouse, { passive: true });
      window.addEventListener('touchstart', this._boundTouch, { passive: true });
    }
  }

  _buildEmptyState() {
    return {
      connected: false,
      padId: '',
      padStyle: this.padStyle,
      activeDevice: this.activeDevice,
      leftStick: { x: 0, y: 0, magnitude: 0 },
      rightStick: { x: 0, y: 0, magnitude: 0 },
      lt: 0,
      rt: 0,
      held: createActionFlags(),
      justPressed: createActionFlags(),
      justReleased: createActionFlags(),
      heavyHold: false,
      heavyRelease: false,
      skipPressed: false,
      simInput: {
        moveX: 0,
        moveZ: 0,
        ascend: false,
        ascendPressed: false,
        dive: false,
        dash: false,
        dashTap: false,
        attackPressed: false,
        heavyHold: false,
        heavyRelease: false,
        kiBlastTap: false,
        kiBlastHold: false,
        specialPressed: false,
        beamPressed: false,
        guardHold: false,
        vanishPressed: false,
        chargeHold: false,
        transformPressed: false,
        tagPressed: false,
        assistPressed: false,
        perceptionHold: false,
        grabPressed: false,
        revengePressed: false,
        ukemiPressed: false,
        clashMash: false,
        clashSurge: false,
      },
    };
  }

  _handleConnect(e) {
    const gp = e?.gamepad;
    if (!gp) return;
    this.connectedIndex = gp.index;
    this.connected = true;
    this.padId = gp.id || 'Standard Gamepad';
    this.padStyle = detectPadStyle(this.padId);
    this.setActiveDevice('gamepad');
    if (this.onConnectionChange) {
      this.onConnectionChange({ connected: true, index: gp.index, id: this.padId, padStyle: this.padStyle });
    }
  }

  _handleDisconnect(e) {
    const gp = e?.gamepad;
    if (gp && gp.index === this.connectedIndex) {
      this.connectedIndex = -1;
      this.connected = false;
      this.padId = '';
      this._prevHeld = createActionFlags();
      this._heavyTriggered = false;
      this.setActiveDevice('kbm');
      if (this.onConnectionChange) {
        this.onConnectionChange({ connected: false, index: gp.index, id: gp.id || '', padStyle: this.padStyle });
      }
    }
  }

  setActiveDevice(device) {
    if (device !== 'kbm' && device !== 'gamepad' && device !== 'touch') return;
    if (this.activeDevice !== device) {
      this.activeDevice = device;
      if (this.onDeviceChange) this.onDeviceChange(this.activeDevice, this.padStyle);
    }
  }

  setRumbleScale(scale01) {
    const n = Number(scale01);
    if (Number.isFinite(n)) {
      this.rumbleScale = Math.max(0, Math.min(1, n));
    }
  }

  setDeadzone(dz) {
    const n = Number(dz);
    if (Number.isFinite(n)) {
      this.deadzone = Math.max(0.02, Math.min(0.45, n));
    }
  }

  _getActiveGamepad() {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return null;
    }
    let pads = null;
    try {
      pads = navigator.getGamepads();
    } catch (_) {
      return null;
    }
    if (!pads) return null;

    if (this.connectedIndex >= 0 && pads[this.connectedIndex]?.connected) {
      return pads[this.connectedIndex];
    }

    let fallback = null;
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i];
      if (!p || !p.connected) continue;
      if (p.mapping === 'standard') {
        this.connectedIndex = p.index;
        return p;
      }
      if (!fallback) fallback = p;
    }
    if (fallback) {
      this.connectedIndex = fallback.index;
      return fallback;
    }
    return null;
  }

  poll(nowMs = (typeof performance !== 'undefined' ? performance.now() : Date.now())) {
    const gp = this._getActiveGamepad();
    if (!gp) {
      if (this.connected) {
        this.connected = false;
        this.padId = '';
        this._prevHeld = createActionFlags();
        this._heavyTriggered = false;
      }
      this.lastState = this._buildEmptyState();
      return this.lastState;
    }

    const wasConnected = this.connected;
    this.connected = true;
    this.padId = gp.id || 'Standard Gamepad';
    this.padStyle = detectPadStyle(this.padId);
    if (!wasConnected && this.onConnectionChange) {
      this.onConnectionChange({ connected: true, index: gp.index, id: this.padId, padStyle: this.padStyle });
    }

    const btns = gp.buttons || [];
    const axes = gp.axes || [];
    const btnVal = (idx) => {
      const b = btns[idx];
      if (!b) return 0;
      if (typeof b.value === 'number' && Number.isFinite(b.value)) return b.value;
      return b.pressed ? 1 : 0;
    };
    const btnDown = (idx, threshold = 0.5) => {
      const b = btns[idx];
      if (!b) return false;
      return Boolean(b.pressed || btnVal(idx) >= threshold);
    };

    const leftStick = applyRadialDeadzone(axes[0] || 0, axes[1] || 0, this.deadzone);
    const rightStick = applyRadialDeadzone(axes[2] || 0, axes[3] || 0, this.deadzone);
    const lt = btnVal(STANDARD_BUTTONS.LT);
    const rt = btnVal(STANDARD_BUTTONS.RT);

    const held = createActionFlags();
    held.ascend = btnDown(STANDARD_BUTTONS.A);
    held.kiShoot = btnDown(STANDARD_BUTTONS.B);
    held.attack = btnDown(STANDARD_BUTTONS.X);
    held.special = btnDown(STANDARD_BUTTONS.Y);
    held.tag = btnDown(STANDARD_BUTTONS.LB);
    held.assist = btnDown(STANDARD_BUTTONS.RB);
    held.guard = btnDown(STANDARD_BUTTONS.LT, 0.35);
    held.dash = btnDown(STANDARD_BUTTONS.RT, 0.35);
    held.toggleLockOn = btnDown(STANDARD_BUTTONS.BACK);
    held.pause = btnDown(STANDARD_BUTTONS.START);
    held.grab = btnDown(STANDARD_BUTTONS.L3);
    held.awaken = btnDown(STANDARD_BUTTONS.DPAD_UP) || btnDown(STANDARD_BUTTONS.R3);
    held.beam = btnDown(STANDARD_BUTTONS.DPAD_DOWN);
    held.charge = btnDown(STANDARD_BUTTONS.DPAD_LEFT) || btnDown(STANDARD_BUTTONS.DPAD_RIGHT);
    held.dive = held.grab && !held.guard && rightStick.y > 0.5;

    const justPressed = createActionFlags();
    const justReleased = createActionFlags();
    let anyActivity = leftStick.magnitude > 0.05 || rightStick.magnitude > 0.05 || lt > 0.15 || rt > 0.15;

    for (const k of ACTION_KEYS) {
      const cur = held[k];
      const prev = this._prevHeld[k];
      justPressed[k] = cur && !prev;
      justReleased[k] = !cur && prev;
      if (cur) anyActivity = true;
      this._prevHeld[k] = cur;
    }

    if (anyActivity) {
      this.setActiveDevice('gamepad');
    }

    // Hold-Heavy detection on X / Square
    let heavyHold = false;
    let heavyRelease = false;
    if (justPressed.attack) {
      this._attackDownAtMs = nowMs;
      this._heavyTriggered = false;
    }
    if (held.attack) {
      if (nowMs - this._attackDownAtMs >= this.heavyHoldMs) {
        this._heavyTriggered = true;
        heavyHold = true;
      }
    }
    if (justReleased.attack) {
      if (this._heavyTriggered) {
        heavyRelease = true;
      }
      this._heavyTriggered = false;
    }

    const perceptionHold = held.guard && (held.attack || held.special);
    const grabPressed = justPressed.grab || (held.guard && justPressed.attack);

    this.lastState = {
      connected: true,
      padId: this.padId,
      padStyle: this.padStyle,
      activeDevice: this.activeDevice,
      leftStick,
      rightStick,
      lt,
      rt,
      held,
      justPressed,
      justReleased,
      heavyHold,
      heavyRelease,
      skipPressed: justPressed.ascend || justPressed.pause,
      simInput: {
        moveX: leftStick.x,
        moveZ: -leftStick.y, // Standard gamepad stick-up is -1; battleSim forward (W) is +1
        ascend: held.ascend,
        ascendPressed: justPressed.ascend,
        dive: held.dive || (rightStick.y > 0.72 && held.dash),
        dash: held.dash,
        dashTap: justPressed.dash,
        attackPressed: justPressed.attack,
        heavyHold,
        heavyRelease,
        kiBlastTap: justPressed.kiShoot,
        kiBlastHold: held.kiShoot,
        specialPressed: justPressed.special,
        beamPressed: justPressed.beam,
        guardHold: held.guard,
        vanishPressed: justPressed.guard,
        chargeHold: held.charge,
        transformPressed: justPressed.awaken,
        tagPressed: justPressed.tag,
        assistPressed: justPressed.assist,
        perceptionHold,
        grabPressed,
        revengePressed: held.guard && justPressed.charge,
        ukemiPressed: justPressed.ascend || justPressed.guard,
        clashMash: justPressed.ascend || justPressed.attack,
        clashSurge: justPressed.charge || justPressed.beam,
      },
    };
    return this.lastState;
  }

  playRumble(intensity = 0.5, durationMs = 120, weakScale = 0.65) {
    try {
      const scaled = Math.max(0, Math.min(1, Number(intensity) * this.rumbleScale));
      const dur = Math.max(15, Math.min(2000, Number(durationMs) || 120));
      if (scaled <= 0.005) return false;

      const gp = this._getActiveGamepad();
      if (!gp) return false;

      const act = gp.vibrationActuator;
      if (act && typeof act.playEffect === 'function') {
        act.playEffect('dual-rumble', {
          startDelay: 0,
          duration: dur,
          strongMagnitude: scaled,
          weakMagnitude: Math.max(0, Math.min(1, scaled * weakScale)),
        }).catch?.(() => {});
        return true;
      }
      if (act && typeof act.pulse === 'function') {
        act.pulse(scaled, dur);
        return true;
      }
      if (Array.isArray(gp.hapticActuators) && gp.hapticActuators[0]?.pulse) {
        gp.hapticActuators[0].pulse(scaled, dur);
        return true;
      }
    } catch (_) {
      // Silently ignore unsupported browser haptics / permissions
    }
    return false;
  }

  getGlyph(action) {
    return getActionGlyph(action, this.activeDevice, this.padStyle);
  }

  getStatus() {
    return {
      connected: this.connected,
      padId: this.padId,
      padStyle: this.padStyle,
      activeDevice: this.activeDevice,
      deadzone: this.deadzone,
      rumbleScale: this.rumbleScale,
    };
  }

  dispose() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('gamepadconnected', this._boundConnect);
      window.removeEventListener('gamepaddisconnected', this._boundDisconnect);
      window.removeEventListener('keydown', this._boundKeyOrMouse);
      window.removeEventListener('mousedown', this._boundKeyOrMouse);
      window.removeEventListener('touchstart', this._boundTouch);
    }
  }
}
