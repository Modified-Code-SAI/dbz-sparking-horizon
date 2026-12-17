/**
 * 60-Second 5-Step Guided Dojo Bootcamp & 6 Character Combo Trials.
 * Pure deterministic event evaluator — zero DOM / zero Three.js imports.
 */

export const DOJO_STEPS = [
  {
    id: 'dojo_flight_dash',
    title: 'FLIGHT & DRAGON DASH',
    prompt: 'Ascend & Trigger Dragon Dash (Shift / RT)',
    hint: 'Hold Space to fly, then hold Shift to Dragon Dash across the chamber.',
    targetCount: 1,
    zoneId: 'time_chamber',
    team0: ['goku', 'vegeta'],
    team1: ['piccolo'],
  },
  {
    id: 'dojo_rush_heavy',
    title: '5-HIT RUSH & HEAVY SMASH',
    prompt: 'Land 3 Melee Strikes or a Heavy Smash (LMB / X)',
    hint: 'Tap Attack repeatedly for a Rush Combo, or hold for Charged Heavy Smash.',
    targetCount: 3,
    zoneId: 'time_chamber',
    team0: ['goku', 'vegeta'],
    team1: ['piccolo'],
  },
  {
    id: 'dojo_guard_vanish',
    title: 'GUARD, SWAY & Z-VANISH',
    prompt: 'Execute Z-Vanish, Sonic Sway, or Super Perception (F / LT)',
    hint: 'Tap F on impact for Z-Vanish, Hold F+Move for Sway, or Hold F+K for Perception.',
    targetCount: 1,
    zoneId: 'time_chamber',
    team0: ['goku', 'vegeta'],
    team1: ['piccolo'],
  },
  {
    id: 'dojo_sparking_meteor',
    title: 'SPARKING! & METEOR BEAM',
    prompt: 'Enter Sparking! (Hold E past Full Ki) & Fire Beam (Q)',
    hint: 'Hold E past 5.0 Ki to ignite Sparking! Overdrive, then press Q for Meteor Ultimate.',
    targetCount: 1,
    zoneId: 'time_chamber',
    team0: ['goku', 'vegeta'],
    team1: ['piccolo'],
  },
  {
    id: 'dojo_tag_assist',
    title: '2v2 TAG-SWITCH & ASSIST',
    prompt: 'Call Tag-Assist (X / RB) or Tag-Switch (T / LB)',
    hint: 'In 2v2 Squad battles, press T to swap partners or X to summon an Assist strike.',
    targetCount: 1,
    zoneId: 'time_chamber',
    team0: ['goku', 'vegeta'],
    team1: ['piccolo', 'gohan'],
  },
];

export const COMBO_TRIALS = [
  {
    id: 'trial_goku',
    fighterId: 'goku',
    opponentId: 'vegeta',
    zoneId: 'time_chamber',
    title: 'GOKU: INSTANT METEOR CHAIN',
    subtitle: '3-Hit Rush -> Instant Spirit Sphere -> Super Kamehameha',
    steps: ['Land 3 Rush Hits', 'Fire Special (G)', 'Land Super Beam (Q)'],
    requiredStages: ['rush_3', 'special', 'beam'],
    rewardZeni: 450,
  },
  {
    id: 'trial_vegeta',
    fighterId: 'vegeta',
    opponentId: 'goku',
    zoneId: 'wasteland',
    title: 'VEGETA: ROYAL BARRAGE',
    subtitle: 'Ki Volley -> Big Bang Attack -> Final Flash',
    steps: ['Fire Ki Blast (RMB)', 'Fire Big Bang (G)', 'Fire Galick/Final Flash (Q)'],
    requiredStages: ['ki_blast', 'special', 'beam'],
    rewardZeni: 450,
  },
  {
    id: 'trial_piccolo',
    fighterId: 'piccolo',
    opponentId: 'frieza',
    zoneId: 'namek',
    title: 'PICCOLO: NAMEKIAN TRAP',
    subtitle: 'Mystic Arm Grab -> Hellzone Grenade -> Special Beam Cannon',
    steps: ['Connect Grab (V)', 'Cast Hellzone (G)', 'Fire Special Beam Cannon (Q)'],
    requiredStages: ['grab', 'special', 'beam'],
    rewardZeni: 500,
  },
  {
    id: 'trial_frieza',
    fighterId: 'frieza',
    opponentId: 'goku',
    zoneId: 'dying_namek',
    title: 'FRIEZA: EMPEROR EXECUTION',
    subtitle: 'Death Beam Snipe -> Death Ball -> Death Wave',
    steps: ['Fire Death Beam (RMB)', 'Launch Death Ball (G)', 'Fire Super Beam (Q)'],
    requiredStages: ['ki_blast', 'special', 'beam'],
    rewardZeni: 500,
  },
  {
    id: 'trial_gohan',
    fighterId: 'gohan',
    opponentId: 'cell',
    zoneId: 'tournament',
    title: 'TEEN GOHAN: PRODIGY AWAKENING',
    subtitle: 'Ascend SSJ2 -> Soaring Dragon Strike -> Father-Son Meteor',
    steps: ['Awaken SSJ2 (R)', 'Cast Special (G)', 'Fire Masenko / Meteor (Q)'],
    requiredStages: ['transform', 'special', 'beam'],
    rewardZeni: 600,
  },
  {
    id: 'trial_cell',
    fighterId: 'cell',
    opponentId: 'gohan',
    zoneId: 'tournament',
    title: 'PERFECT CELL: SOLAR APEX',
    subtitle: 'Heavy Smash -> Perfect Barrier -> Solar Kamehameha',
    steps: ['Land Heavy/Rush Hit', 'Trigger Perfect Barrier (G)', 'Fire Solar Kamehameha (Q)'],
    requiredStages: ['melee_hit', 'special', 'beam'],
    rewardZeni: 600,
  },
];

export function getComboTrial(idOrFighterId) {
  return (
    COMBO_TRIALS.find((t) => t.id === idOrFighterId || t.fighterId === idOrFighterId) ||
    COMBO_TRIALS[0]
  );
}

/**
 * Stateful deterministic tracker for the 5-step Dojo Bootcamp and 6 Character Combo Trials.
 */
export class DojoEvaluator {
  constructor({ mode = 'bootcamp', trialId = null, playerSlot = 0 } = {}) {
    this.mode = mode; // 'bootcamp' | 'trial'
    this.playerSlot = playerSlot;
    this.trial = mode === 'trial' ? getComboTrial(trialId) : null;
    this.stepIndex = 0;
    this.stepProgress = 0;
    this.completedSteps = [];
    this.allCompleted = false;
    this.elapsedTicks = 0;
    this._stageHits = 0;
  }

  reset({ mode = this.mode, trialId = this.trial?.id } = {}) {
    this.mode = mode;
    this.trial = mode === 'trial' ? getComboTrial(trialId) : null;
    this.stepIndex = 0;
    this.stepProgress = 0;
    this.completedSteps = [];
    this.allCompleted = false;
    this.elapsedTicks = 0;
    this._stageHits = 0;
  }

  getTotalSteps() {
    if (this.mode === 'trial' && this.trial) return this.trial.requiredStages.length;
    return DOJO_STEPS.length;
  }

  getCurrentStep() {
    if (this.allCompleted) return null;
    if (this.mode === 'trial' && this.trial) {
      return {
        id: `${this.trial.id}_${this.stepIndex}`,
        title: this.trial.title,
        prompt: this.trial.steps[this.stepIndex] || 'COMPLETE',
        stageKey: this.trial.requiredStages[this.stepIndex],
      };
    }
    return DOJO_STEPS[this.stepIndex] || null;
  }

  observe(sim, events = []) {
    this.elapsedTicks++;
    if (this.allCompleted) {
      return this._snapshot(false, null);
    }

    const slot = this.playerSlot;
    const cur = this.getCurrentStep();
    if (!cur) {
      this.allCompleted = true;
      return this._snapshot(false, null);
    }

    let advanced = false;
    let completedStep = null;

    if (this.mode === 'bootcamp') {
      const target = cur.targetCount || 1;
      for (const ev of events) {
        if (cur.id === 'dojo_flight_dash') {
          if (ev.type === 'dragon_dash_start' && ev.slot === slot) {
            this.stepProgress++;
          }
        } else if (cur.id === 'dojo_rush_heavy') {
          if (ev.type === 'melee_hit' && ev.attackerSlot === slot) {
            this.stepProgress += ev.isHeavy ? target : 1;
          }
        } else if (cur.id === 'dojo_guard_vanish') {
          if (
            (ev.type === 'z_vanish' && ev.slot === slot) ||
            (ev.type === 'sonic_sway_evade' && ev.slot === slot) ||
            (ev.type === 'super_perception' && ev.slot === slot) ||
            (ev.type === 'melee_hit' && ev.victimSlot === slot && ev.guarded)
          ) {
            this.stepProgress++;
          }
        } else if (cur.id === 'dojo_sparking_meteor') {
          if (
            (ev.type === 'sparking_overdrive' && ev.slot === slot) ||
            (ev.type === 'beam_fired' && ev.slot === slot) ||
            (ev.type === 'meteor_ultimate' && ev.slot === slot)
          ) {
            this.stepProgress++;
          }
        } else if (cur.id === 'dojo_tag_assist') {
          if (
            (ev.type === 'tag_switch' && ev.slot === slot) ||
            (ev.type === 'tag_assist' && ev.slot === slot)
          ) {
            this.stepProgress++;
          }
        }
      }
      if (this.stepProgress >= target) {
        completedStep = cur;
        this.completedSteps.push(cur.id);
        this.stepIndex++;
        this.stepProgress = 0;
        advanced = true;
        if (this.stepIndex >= DOJO_STEPS.length) {
          this.allCompleted = true;
        }
      }
    } else if (this.mode === 'trial' && this.trial) {
      const stage = cur.stageKey;
      let stageMet = false;
      for (const ev of events) {
        if (stage === 'rush_3' && ev.type === 'melee_hit' && ev.attackerSlot === slot) {
          this._stageHits++;
          if (this._stageHits >= 3) stageMet = true;
        } else if (stage === 'melee_hit' && ev.type === 'melee_hit' && ev.attackerSlot === slot) {
          stageMet = true;
        } else if (stage === 'ki_blast' && ev.type === 'ki_blast_fired' && ev.slot === slot) {
          stageMet = true;
        } else if (stage === 'special' && ev.type === 'special_fired' && ev.slot === slot) {
          stageMet = true;
        } else if (stage === 'grab' && (ev.type === 'grab_connected' || ev.type === 'throw_launched') && ev.attackerSlot === slot) {
          stageMet = true;
        } else if (stage === 'transform' && ev.type === 'super_saiyan_transform' && ev.slot === slot) {
          stageMet = true;
        } else if (stage === 'beam' && (ev.type === 'beam_fired' || ev.type === 'meteor_ultimate') && ev.slot === slot) {
          stageMet = true;
        }
      }
      if (stageMet) {
        completedStep = cur;
        this.completedSteps.push(cur.id);
        this.stepIndex++;
        this._stageHits = 0;
        advanced = true;
        if (this.stepIndex >= this.trial.requiredStages.length) {
          this.allCompleted = true;
        }
      }
    }

    return this._snapshot(advanced, completedStep);
  }

  _snapshot(advanced, completedStep) {
    const total = this.getTotalSteps();
    const cur = this.getCurrentStep();
    return {
      advanced,
      completedStep,
      allCompleted: this.allCompleted,
      stepIndex: this.stepIndex,
      totalSteps: total,
      currentStep: cur,
      progressText: this.allCompleted
        ? 'DOJO COMPLETE'
        : `${this.stepIndex + 1}/${total} · ${cur?.prompt || ''}`,
    };
  }
}
