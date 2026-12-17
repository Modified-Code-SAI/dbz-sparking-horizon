/**
 * Interactive Training Dojo & 8 Guided Combat Mastery Trials (Pure Zero-DOM).
 * Validates real simulation events from `DBZBattleSimulation.step()` to teach every
 * high-level Dragon Ball Z mechanic interactively!
 */

export const MASTERY_TRIALS = [
  {
    id: 'trial_rush_combo',
    index: 1,
    title: '5-HIT RUSH COMBO',
    objective: 'Chain a 5-hit aerial melee Rush Combo (LMB x5)',
    dummyBehavior: 'stand',
    zeniReward: 350,
    checkEvent: (ev, sim) => (sim?.matchRules?.metrics?.comboHits?.[0] || 0) >= 5,
  },
  {
    id: 'trial_guard_crush',
    index: 2,
    title: 'HEAVY GUARD CRUSH',
    objective: 'Hold LMB to charge Heavy Smash and shatter the guarding dummy',
    dummyBehavior: 'guard',
    zeniReward: 400,
    checkEvent: (ev) => ev.type === 'melee_hit' && ev.attackerSlot === 0 && Boolean(ev.guardCrush),
  },
  {
    id: 'trial_dragon_pursuit',
    index: 3,
    title: 'DRAGON HOMING PURSUIT',
    objective: 'Launch rival (5th hit or Heavy) then tap Shift to chase mid-air',
    dummyBehavior: 'stand',
    zeniReward: 450,
    checkEvent: (ev) => ev.type === 'dragon_pursuit_start' && ev.slot === 0,
  },
  {
    id: 'trial_z_vanish',
    index: 4,
    title: 'Z-VANISH TELEPORT COUNTER',
    objective: 'Tap F right before the dummy strikes to teleport behind them',
    dummyBehavior: 'counter',
    zeniReward: 500,
    checkEvent: (ev) => ev.type === 'z_vanish' && ev.slot === 0,
  },
  {
    id: 'trial_sonic_sway',
    index: 5,
    title: 'SONIC SWAY WEAVE',
    objective: 'Hold F + A/D as the dummy swings to weave and drain their Ki',
    dummyBehavior: 'counter',
    zeniReward: 500,
    checkEvent: (ev) => ev.type === 'sonic_sway_evade' && ev.slot === 0,
  },
  {
    id: 'trial_grab_throw',
    index: 6,
    title: 'WARRIOR THROW',
    objective: 'Press V (or F+LMB) close to break Guard and hurl the dummy',
    dummyBehavior: 'guard',
    zeniReward: 450,
    checkEvent: (ev) => ev.type === 'throw_launched' && ev.attackerSlot === 0,
  },
  {
    id: 'trial_signature_special',
    index: 7,
    title: 'SIGNATURE SPECIAL',
    objective: 'Unleash your fighter\'s Signature Special (G / Middle Mouse)',
    dummyBehavior: 'stand',
    zeniReward: 400,
    checkEvent: (ev) => ev.type === 'special_fired' && ev.slot === 0,
  },
  {
    id: 'trial_awaken_beam',
    index: 8,
    title: 'AWAKENED SUPER BEAM',
    objective: 'Press R to Awaken, then fire an Ultimate Super Beam (Q / Shift+RMB)',
    dummyBehavior: 'stand',
    zeniReward: 650,
    checkEvent: (ev, sim) => ev.type === 'beam_fired' && ev.slot === 0 && Boolean(sim?.fighters?.[0]?.isAwakened),
  },
];

export class TrainingDirector {
  constructor() {
    this.active = false;
    this.trialMode = false;
    this.currentTrialIdx = 0;
    this.completedTrials = new Set();
    this.inputHistory = []; // Ring buffer of latest 10 crisp input tags
    this._lastSig = '';
  }

  startFreeDojo() {
    this.active = true;
    this.trialMode = false;
    this.inputHistory = [];
  }

  startTrial(index = 0) {
    this.active = true;
    this.trialMode = true;
    this.currentTrialIdx = Math.max(0, Math.min(MASTERY_TRIALS.length - 1, index));
    this.inputHistory = [];
    return this.getCurrentTrial();
  }

  getCurrentTrial() {
    return MASTERY_TRIALS[this.currentTrialIdx] || MASTERY_TRIALS[0];
  }

  recordInput(inp, tick) {
    if (!this.active || !inp) return;
    const tags = [];
    if (inp.attackPressed) tags.push('RUSH');
    if (inp.heavyRelease) tags.push('HEAVY');
    if (inp.kiBlastTap) tags.push('KI');
    if (inp.specialPressed) tags.push('SPEC');
    if (inp.beamPressed) tags.push('BEAM');
    if (inp.vanishPressed) tags.push('VANISH');
    if (inp.grabPressed) tags.push('GRAB');
    if (inp.transformPressed) tags.push('AWAKEN');
    if (inp.dashTap) tags.push('Z-STEP');
    if (inp.revengePressed) tags.push('REVENGE');
    if (inp.tagSwitchSlot >= 0) tags.push(`TAG-${inp.tagSwitchSlot + 1}`);
    if (!tags.length) return;
    const sig = `${tick}:${tags.join('+')}`;
    if (sig === this._lastSig) return;
    this._lastSig = sig;
    this.inputHistory.unshift({ label: tags.join(' + '), tick });
    if (this.inputHistory.length > 8) this.inputHistory.pop();
  }

  observeEvents(sim, events) {
    if (!this.active || !this.trialMode) return null;
    const trial = this.getCurrentTrial();
    if (!trial || this.completedTrials.has(trial.id)) return null;
    for (const ev of events) {
      if (trial.checkEvent(ev, sim)) {
        this.completedTrials.add(trial.id);
        return {
          completed: true,
          trial,
          allComplete: this.completedTrials.size >= MASTERY_TRIALS.length,
        };
      }
    }
    return null;
  }
}
