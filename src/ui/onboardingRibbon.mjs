/**
 * First-Run Skippable 60-Second Interactive Live-Combat Onboarding Drill (v17.0).
 * Live UI Drill (`mode: 'drill60'`):
 *   1. FLY & DASH -> 2. RUSH & GUARD -> 3. SPARKING CHARGE -> 4. TRANSFORM -> 5. ULTIMATE
 * Preserves legacy 4-step `ONBOARDING_STEPS` on default headless `OnboardingRibbonController`
 * for 100% backwards-compatibility with v16 tests, while auto-hiding in `?agent=1` capture modes.
 * Zero-DOM controller class exported for deterministic Node unit testing. Zero emojis.
 */

export const ONBOARDING_SAVE_KEY = 'dbz_sparking_horizon_onboarding_v1';
export const ONBOARDING_DURATION_SEC = 60.0;

export const ONBOARDING_STEPS = [
  { id: 'dash', label: 'DRAGON DASH', glyphAction: 'dash' },
  { id: 'rush', label: 'RUSH COMBO', glyphAction: 'attack' },
  { id: 'guard_vanish', label: 'GUARD / VANISH', glyphAction: 'guardVanish' },
  { id: 'beam', label: 'SUPER BEAM', glyphAction: 'superBeam' },
];

export const DRILL_60S_STEPS = [
  { id: 'fly_dash', label: 'FLY & DASH', glyphAction: 'dash' },
  { id: 'rush_guard', label: 'RUSH & GUARD', glyphAction: 'attack' },
  { id: 'sparking_charge', label: 'SPARKING CHARGE', glyphAction: 'kiCharge' },
  { id: 'transform', label: 'TRANSFORM', glyphAction: 'awaken' },
  { id: 'ultimate', label: 'ULTIMATE', glyphAction: 'superBeam' },
];

export function isAgentCaptureMode(search = typeof window !== 'undefined' ? window.location?.search || '' : '') {
  try {
    const params = new URLSearchParams(search);
    return params.get('agent') === '1' || params.has('lookdev') || params.has('capture_all');
  } catch (_) {
    return false;
  }
}

export class OnboardingRibbonController {
  constructor({
    storage = typeof localStorage !== 'undefined' ? localStorage : null,
    agentMode = isAgentCaptureMode(),
    durationSec = ONBOARDING_DURATION_SEC,
    mode = 'classic',
    steps = null,
  } = {}) {
    this.storage = storage;
    this.agentMode = Boolean(agentMode);
    this.durationSec = durationSec;
    this.mode = mode;
    this.steps = Array.isArray(steps) && steps.length
      ? steps
      : mode === 'drill60'
        ? DRILL_60S_STEPS
        : ONBOARDING_STEPS;
    this.completed = this._loadCompleted();
    this.active = false;
    this.stepIndex = 0;
    this.remainingSec = durationSec;
    this.stepFlashTicks = 0;
  }

  _loadCompleted() {
    if (!this.storage) return false;
    try {
      const raw = this.storage.getItem(ONBOARDING_SAVE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      return Boolean(parsed?.completed || parsed?.skipped);
    } catch (_) {
      return false;
    }
  }

  _persist(payload) {
    if (!this.storage) return;
    try {
      this.storage.setItem(ONBOARDING_SAVE_KEY, JSON.stringify({ ...payload, updatedAt: Date.now() }));
    } catch (_) {}
  }

  shouldShowForSession(modeName = 'vs') {
    if (this.agentMode || this.completed) return false;
    return modeName === 'vs' || modeName === 'campaign' || modeName === 'coop_raid';
  }

  startIfEligible(modeName = 'vs') {
    if (!this.shouldShowForSession(modeName)) {
      this.active = false;
      return false;
    }
    this.active = true;
    this.stepIndex = 0;
    this.remainingSec = this.durationSec;
    this.stepFlashTicks = 0;
    return true;
  }

  skip() {
    this.active = false;
    this.completed = true;
    this._persist({ completed: false, skipped: true });
  }

  reset() {
    this.completed = false;
    this.active = false;
    this.stepIndex = 0;
    this.remainingSec = this.durationSec;
    if (this.storage) {
      try { this.storage.removeItem(ONBOARDING_SAVE_KEY); } catch (_) {}
    }
  }

  getCurrentStep() {
    return this.steps[this.stepIndex] || null;
  }

  observeTick(dt, { input = null, events = [], sim = null, localSlot = 0 } = {}) {
    if (!this.active || this.completed) return { active: false, advanced: false, finished: false };

    this.remainingSec = Math.max(0, this.remainingSec - Math.max(0, dt));
    if (this.stepFlashTicks > 0) this.stepFlashTicks--;

    if (this.remainingSec <= 0) {
      this.active = false;
      this.completed = true;
      this._persist({ completed: true, skipped: false, reason: 'timeout' });
      return { active: false, advanced: false, finished: true };
    }

    const step = this.getCurrentStep();
    if (!step) {
      this.active = false;
      return { active: false, advanced: false, finished: true };
    }

    const fighter = sim?.fighters?.[localSlot];
    let stepDone = false;

    if (step.id === 'dash' || step.id === 'fly_dash') {
      stepDone = Boolean(
        input?.dash ||
        input?.dashTap ||
        input?.zBurstPressed ||
        (step.id === 'fly_dash' && (input?.ascend || input?.ascendPressed || fighter?.isFlying)) ||
        fighter?.state === 'dragon_dash' ||
        fighter?.state === 'z_burst' ||
        events.some((e) => e.slot === localSlot && (e.type === 'z_burst_flank' || e.type === 'dragon_dash'))
      );
    } else if (step.id === 'rush') {
      stepDone = Boolean(
        events.some((e) => (e.attackerSlot === localSlot || e.slot === localSlot) && (e.type === 'melee_hit' || e.type === 'directional_finisher')) ||
        (input?.attackPressed && fighter?.state === 'attack_rush')
      );
    } else if (step.id === 'guard_vanish') {
      stepDone = Boolean(
        input?.guardHold ||
        input?.vanishPressed ||
        input?.perceptionHold ||
        fighter?.state === 'guard' ||
        fighter?.state === 'sonic_sway' ||
        events.some((e) => e.slot === localSlot && (e.type === 'z_vanish' || e.type === 'super_perception_parry' || e.type === 'sonic_sway_evade' || e.type === 'ki_reflected'))
      );
    } else if (step.id === 'rush_guard') {
      stepDone = Boolean(
        input?.attackPressed ||
        input?.guardHold ||
        input?.perceptionHold ||
        input?.vanishPressed ||
        fighter?.state === 'attack_rush' ||
        fighter?.state === 'guard' ||
        events.some((e) => (e.attackerSlot === localSlot || e.slot === localSlot) && (e.type === 'melee_hit' || e.type === 'directional_finisher' || e.type === 'z_vanish' || e.type === 'super_perception_parry'))
      );
    } else if (step.id === 'sparking_charge') {
      stepDone = Boolean(
        input?.chargeHold ||
        fighter?.sparkingMode ||
        fighter?.state === 'ki_charge' ||
        (fighter?.ki || 0) >= 4.5 ||
        events.some((e) => e.slot === localSlot && (e.type === 'sparking_ignite' || e.type === 'sparking_mode_started'))
      );
    } else if (step.id === 'transform') {
      stepDone = Boolean(
        input?.transformPressed ||
        fighter?.isAwakened ||
        (fighter?.transformTier || 0) >= 1 ||
        events.some((e) => e.slot === localSlot && (e.type === 'awaken' || e.type === 'transformed' || e.type === 'transform_tier_up'))
      );
    } else if (step.id === 'beam' || step.id === 'ultimate') {
      stepDone = Boolean(
        input?.beamPressed ||
        events.some((e) => e.slot === localSlot && (e.type === 'beam_fired' || e.type === 'special_fired' || e.type === 'beam_clash_started' || e.type === 'dramatic_finish'))
      );
    }

    if (stepDone) {
      this.stepIndex++;
      this.stepFlashTicks = 18;
      if (this.stepIndex >= this.steps.length) {
        this.active = false;
        this.completed = true;
        this._persist({ completed: true, skipped: false, reason: 'all_steps' });
        return { active: false, advanced: true, finished: true };
      }
      return { active: true, advanced: true, finished: false, nextStep: this.getCurrentStep() };
    }

    return { active: true, advanced: false, finished: false };
  }
}

export class OnboardingRibbonUI {
  constructor(parentEl, { inputStore = null, onComplete = () => {}, onSkip = () => {}, storage = undefined, mode = 'drill60' } = {}) {
    this.inputStore = inputStore;
    this.onComplete = onComplete;
    this.onSkip = onSkip;
    this.controller = new OnboardingRibbonController({ storage, mode, durationSec: ONBOARDING_DURATION_SEC });
    this.el = null;

    if (typeof document !== 'undefined' && parentEl) {
      this._mount(parentEl);
    }
  }

  _mount(parentEl) {
    const bar = document.createElement('div');
    bar.id = 'dbz-onboarding-ribbon';
    bar.className = 'dbz-onboarding-ribbon';
    bar.style.display = 'none';
    const dotsHtml = this.controller.steps.map(() => '<i class="dbz-onb-dot"></i>').join('');
    bar.innerHTML = `
      <span class="dbz-onb-dots" id="dbz-onb-dots">${dotsHtml}</span>
      <span class="dbz-onb-step" id="dbz-onb-step">1/${this.controller.steps.length}</span>
      <span class="dbz-onb-action" id="dbz-onb-action">${this.controller.steps[0]?.label || 'FLY & DASH'}</span>
      <span class="dbz-onb-key" id="dbz-onb-key">SHIFT</span>
      <span class="dbz-onb-time" id="dbz-onb-time">60S</span>
      <button class="dbz-onb-skip" id="dbz-onb-skip" type="button">SKIP</button>
    `;
    bar.querySelector('#dbz-onb-skip')?.addEventListener('click', () => {
      this.controller.skip();
      this.hide();
      this.onSkip();
    });
    parentEl.appendChild(bar);
    this.el = bar;
  }

  startIfEligible(modeName = 'vs') {
    const started = this.controller.startIfEligible(modeName);
    if (started) this.render();
    else this.hide();
    return started;
  }

  hide() {
    if (this.el) this.el.style.display = 'none';
  }

  setVisible(visible) {
    if (!this.el) return;
    if (!visible || !this.controller.active) this.el.style.display = 'none';
    else this.el.style.display = 'flex';
  }

  observeTick(dt, ctx) {
    if (!this.controller.active) return;
    const res = this.controller.observeTick(dt, ctx);
    if (res.finished) {
      this.hide();
      if (res.advanced) this.onComplete();
      return;
    }
    this.render();
  }

  render() {
    if (!this.el) return;
    if (!this.controller.active) {
      this.el.style.display = 'none';
      return;
    }
    const step = this.controller.getCurrentStep();
    if (!step) {
      this.el.style.display = 'none';
      return;
    }
    this.el.style.display = 'flex';
    const idx = this.controller.stepIndex;
    this.el.querySelectorAll('.dbz-onb-dot').forEach((d, i) => {
      d.classList.toggle('done', i < idx);
      d.classList.toggle('cur', i === idx);
    });
    const glyph = this.inputStore?.getGlyph?.(step.glyphAction) || 'SHIFT';
    const stepEl = this.el.querySelector('#dbz-onb-step');
    const actEl = this.el.querySelector('#dbz-onb-action');
    const keyEl = this.el.querySelector('#dbz-onb-key');
    const timeEl = this.el.querySelector('#dbz-onb-time');
    if (stepEl) stepEl.textContent = `${idx + 1}/${this.controller.steps.length}`;
    if (actEl) actEl.textContent = step.label;
    if (keyEl) keyEl.textContent = `[${glyph}]`;
    if (timeEl) timeEl.textContent = `${Math.ceil(this.controller.remainingSec)}S`;
    this.el.classList.toggle('flash', this.controller.stepFlashTicks > 0);
  }
}
