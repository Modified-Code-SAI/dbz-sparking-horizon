/**
 * Pure Deterministic 60 Hz 3D Dragon Ball Z Battleground Simulation Core.
 * Zero DOM / Zero Three.js dependencies so `node --test` and online lockstep/sync
 * execute bit-identically across server, headless QA, and browser clients.
 */

import {
  ARENA_HALF_SPAN,
  SKY_CEILING_Y,
  TOURNAMENT_RING_DECK_Y,
  v3,
  vAdd,
  vSub,
  vScale,
  vLen,
  vDist,
  vNorm,
  vLerp,
  clamp,
  isFiniteVec3,
  sampleTerrainHeight,
  getWaterLevel,
  isOutsideTournamentRing,
  pointToSegmentDistance,
} from './math3d.mjs';
import { createSeededRng } from './prng.mjs';
import { getFighterDef } from './fightersData.mjs';
import { DestructibleFormationSystem } from './destruction.mjs';
import { BeamClashSystem } from './beamClash.mjs';
import { MeleeClashSystem } from './meleeClash.mjs';

export const PHYSICS = {
  fixedHz: 60,
  gravityGrounded: -28.0,
  fallGravityMult: 1.5,
  groundSprintMps: 12.5,
  jumpImpulseMps: 15.2,
  flightCruiseMps: 21.0,
  dragonDashMps: 42.0,
  ascendMps: 18.5,
  diveMps: 20.5,
  zStepBurstMps: 26.5,
  zVanishWindowFrames: 9,
  counterVanishWindowFrames: 7,
  knockbackLaunchMps: 34.0,
  meleeHomingRangeM: 9.5,
  heavyHomingRangeM: 11.5,
  groundBounceThresholdMps: -13.5,
  groundBounceRestitution: 0.44,
  hitstunGravityMps2: -11.5,
};

export function createEmptyInput() {
  return {
    moveX: 0, // -1..1 (orbit left/right)
    moveZ: 0, // -1..1 (forward/back toward rival or camera)
    ascend: false, // Space hold
    ascendPressed: false, // Space edge press (double-tap mid-air flight toggle)
    dive: false, // C / Ctrl
    dash: false, // Shift hold = Dragon Dash
    dashTap: false, // Shift tap = Z-Step / Z-Burst
    attackPressed: false, // LMB / J (Rush combo)
    heavyHold: false, // K / Hold LMB (Charged Heavy Smash)
    heavyRelease: false,
    kiBlastTap: false, // RMB / L
    kiBlastHold: false,
    specialPressed: false, // G / Middle-Mouse (Canonical Signature Special)
    guardHold: false, // F hold
    vanishPressed: false, // F tap
    chargeHold: false, // E hold (Ki Charge)
    transformPressed: false, // R (Super Saiyan / Awakening)
    beamPressed: false, // Q (Ultimate Super Beam)
    clashMash: false, // Beam / Melee Clash mash
    clashSurge: false, // Beam / Melee Clash E boost
    grabPressed: false, // V / F+LMB (Grab & Warrior Throw / Tech Break)
    revengePressed: false, // F+E in hitstun (Revenge Counter Burst)
    ukemiPressed: false, // Space/F timed Ukemi tech recovery
    tagPressed: false, // T / LB (2v2 Squad Tag-Switch)
    assistPressed: false, // X / RB (2v2 Partner Cameo Assist)
    perceptionHold: false, // Super Perception parry stance
    lockOn: true,
    cameraYaw: 0,
    cameraPitch: 0,
    freeRoam: false,
  };
}

function rushClipForStep(step) {
  if (step <= 1) return 'Attack_Jab';
  if (step === 2 || step === 5) return 'Rush_2_Cross';
  if (step === 3 || step === 6) return 'Rush_3_Kick';
  if (step === 4 || step === 7) return 'Rush_4_KneeBarrage';
  return 'Attack_Heavy';
}

function createBenchState(fighterId, stocks = 1, perks = {}) {
  const def = getFighterDef(fighterId);
  const maxHp = def.maxHp + (perks.maxHpBonus || 0);
  return {
    fighterId: def.id,
    name: def.name,
    hp: maxHp,
    maxHp,
    hpStocks: stocks,
    maxHpStocks: stocks,
    ki: Math.min(5.0, 2.5 + (perks.startKiBonus || 0)),
    isAwakened: false,
    tagCooldownTicks: 0,
    assistCooldownTicks: 0,
    recoverableHp: 0,
  };
}

function createFighterState(slot, fighterId, startPos, facingDir, perks = {}, stocks = 1) {
  const def = getFighterDef(fighterId);
  const maxHp = def.maxHp + (perks.maxHpBonus || 0);
  const startKi = Math.min(5.0, 2.5 + (perks.startKiBonus || 0));
  const startStocks = Math.min(4, 2 + (perks.startSkillStockBonus || 0));
  return {
    slot,
    fighterId: def.id,
    name: def.name,
    maxHp,
    hp: maxHp,
    hpStocks: stocks,
    maxHpStocks: stocks,
    recoverableHp: 0,
    ki: startKi, // 0..5.0 Ki bars (starts combat-ready!)
    maxKi: 5.0,
    sparkingMode: false,
    sparkingTicks: 0,
    sparkingChargeTicks: 0,
    pendingMeteorUltimate: false,
    skillStocks: startStocks, // 0..4 skill counts
    skillAccrual: 0.0,
    pos: { ...startPos },
    prevPos: { ...startPos },
    vel: v3(0, 0, 0),
    facingDir: vNorm(facingDir, { x: 0, y: 0, z: -1 }),
    yaw: Math.atan2(facingDir.x, facingDir.z),
    pitchTilt: 0,
    bankRoll: 0,
    isGrounded: false,
    isFlying: true, // Begins airborne/hovering or smoothly transitions ground <-> sky
    ascendHoldTicks: 0,
    groundJumpActive: false,
    bouncedThisHitstun: false,
    isAwakened: false,
    awakeningTicks: 0,
    state: 'idle', // idle | move | dragon_dash | z_step | attack_rush | attack_heavy | special_cast | guard | super_perception | ki_charge | beam_charge | beam_fire | beam_clash | transform | hitstun | ko | victory
    animClip: 'Hover_Air',
    actionSeq: 0,
    kiHandToggle: 0,
    kiPoseTicks: 0,
    kiPoseClip: 'Ki_Blast_R',
    comboStep: 0, // 0..5 (or 0..8 in Sparking! Overdrive)
    rushBranch: 'neutral', // neutral | lift_strike | rolling_hammer | ground_slash
    comboWindowTicks: 0,
    actionTicks: 0,
    actionTotalTicks: 0,
    attackActiveHitDone: false,
    heavyChargeTicks: 0,
    heavyDir: 'neutral', // neutral | up | down
    zStepTicks: 0,
    zStepDir: v3(1, 0, 0),
    vanishBufferTicks: 0,
    vanishWindowTicks: 0, // Counter-Vanish window when hit by a Vanish strike!
    vanishChainCount: 0,
    invulnTicks: 0,
    hitstunTicks: 0,
    hitstunElapsedTicks: 0,
    hitstunClip: 'Hitstun',
    comboHitsTaken: 0,
    launchChainCount: 0,
    pursuitWindowTicks: 0,
    pursuitTicks: 0,
    swayTicks: 0,
    swayCooldownTicks: 0,
    perceptionTicks: 0,
    perceptionCooldownTicks: 0,
    reflectTicks: 0,
    grabTicks: 0,
    grabTechWindowTicks: 0,
    grabTargetSlot: -1,
    skidTicks: 0,
    wallSlamTicks: 0,
    wallSplatBouncePending: false,
    wallSplatNormal: v3(0, 0, 1),
    ukemiBufferTicks: 0,
    ukemiTicks: 0,
    beamChargeTicks: 0,
    beamCastTicks: 0,
    beamCooldownTicks: 0,
    beamAimDir: vNorm(facingDir, { x: 0, y: 0, z: -1 }),
    specialCastTicks: 0,
    specialCooldownTicks: 0,
    kiVolleyTicks: 0,
    kiBlastCooldownTicks: 0,
    waterWakeCooldown: 0,
    lastDamagedAtTick: -999,
    perks: {
      kiChargeBonus: perks.kiChargeBonus || 0,
      ssjDamageBonus: perks.ssjDamageBonus || 0,
      damageBonus: perks.damageBonus || 0,
      vanishWindowBonus: perks.vanishWindowBonus || 0,
      sparkingDurationBonus: perks.sparkingDurationBonus || 0,
      startKiBonus: perks.startKiBonus || 0,
      startSkillStockBonus: perks.startSkillStockBonus || 0,
      dashKiCostMult: perks.dashKiCostMult || 1.0,
      maxHpBonus: perks.maxHpBonus || 0,
      guardChipMult: perks.guardChipMult || 1.0,
      tagCooldownMult: perks.tagCooldownMult || 1.0,
      assistCooldownMult: perks.assistCooldownMult || 1.0,
      benchRegenMult: perks.benchRegenMult || 1.0,
    },
  };
}

export class DBZBattleSimulation {
  constructor({
    zoneId = 'wasteland',
    fighter0 = 'goku',
    fighter1 = 'vegeta',
    team0 = null,
    team1 = null,
    stocks = 1,
    bossConfig = null,
    seed = 4201,
    perks0 = {},
    perks1 = {},
  } = {}) {
    this.zoneId = zoneId;
    this.seed = seed;
    this.rng = createSeededRng(seed);
    this.tick = 0;
    this.matchOver = false;
    this.winnerSlot = -1;
    this.koTicks = 0;
    this.hitstopTicks = 0;
    this.stocks = Math.max(1, Math.trunc(stocks || 1));
    this.team0 = Array.isArray(team0) && team0.length > 0 ? [...team0] : null;
    this.team1 = Array.isArray(team1) && team1.length > 0 ? [...team1] : null;
    this.bench = [null, null];
    this.activeAssists = [];
    this.cataclysmActive = false;
    this.hazards = [];
    this._nextHazardId = 1;
    this._hazardCooldownTicks = 90;
    this.bossConfig = bossConfig || null;
    this.bossPhase = 1;
    this.bossArmorHitsLeft = 0;
    this.bossArmorRegenTicks = 0;
    this.bossUnblockableTicks = 0;
    this.bossUnblockableCooldown = 240;
    this._cpuState = [{}, {}];
    this.events = [];
    this.kiProjectiles = [];
    this.playerLockOn = true;
    this.freeRoam = false;
    this.destruction = new DestructibleFormationSystem(zoneId, seed);
    this.beamClash = new BeamClashSystem();
    this.meleeClash = new MeleeClashSystem();

    this.telemetry = {
      clipsPlayed: new Set(),
      whiffVfxCount: 0,
      hitImpactCount: 0,
      audioEventsCount: 0,
      vanishCount: 0,
      beamClashCount: 0,
      meleeClashCount: 0,
      pursuitCount: 0,
      swayCount: 0,
      perceptionCount: 0,
      reflectCount: 0,
      throwCount: 0,
      revengeCounterCount: 0,
      wallSlamCount: 0,
      ukemiCount: 0,
      tagSwitchCount: 0,
      tagAssistCount: 0,
      stockBreaksCount: 0,
      meteorUltimatesCount: 0,
      rocksShattered: 0,
      transformationsCount: 0,
      maxAltitudeReached: 0,
      waterWakesCount: 0,
      nanDetected: false,
    };

    this.fighters = [null, null];
    this.reset({ zoneId, fighter0, fighter1, team0, team1, stocks: this.stocks, bossConfig, seed, perks0, perks1 });
  }

  reset({
    zoneId = this.zoneId,
    fighter0 = undefined,
    fighter1 = undefined,
    team0 = undefined,
    team1 = undefined,
    stocks = this.stocks ?? 1,
    bossConfig = undefined,
    seed = this.seed,
    perks0 = this.fighters[0]?.perks || {},
    perks1 = this.fighters[1]?.perks || {},
  } = {}) {
    this.zoneId = zoneId;
    this.seed = seed;
    this.rng = createSeededRng(seed);
    this.tick = 0;
    this.matchOver = false;
    this.winnerSlot = -1;
    this.koTicks = 0;
    this.hitstopTicks = 0;
    this.stocks = Math.max(1, Math.trunc(stocks || 1));

    const resolvedTeam0 = team0 !== undefined
      ? (Array.isArray(team0) && team0.length > 0 ? [...team0] : null)
      : (fighter0 ? null : this.team0);
    const resolvedTeam1 = team1 !== undefined
      ? (Array.isArray(team1) && team1.length > 0 ? [...team1] : null)
      : (fighter1 ? null : this.team1);
    this.team0 = resolvedTeam0;
    this.team1 = resolvedTeam1;

    const lead0 = resolvedTeam0?.[0] || fighter0 || this.fighters[0]?.fighterId || 'goku';
    const lead1 = resolvedTeam1?.[0] || fighter1 || this.fighters[1]?.fighterId || 'vegeta';

    this.bench = [
      resolvedTeam0 && resolvedTeam0.length >= 2 ? createBenchState(resolvedTeam0[1], this.stocks, perks0) : null,
      resolvedTeam1 && resolvedTeam1.length >= 2 ? createBenchState(resolvedTeam1[1], this.stocks, perks1) : null,
    ];
    this.activeAssists = [];

    this.cataclysmActive = zoneId === 'dying_namek';
    this.hazards = [];
    this._nextHazardId = 1;
    this._hazardCooldownTicks = 75;

    if (bossConfig !== undefined) {
      this.bossConfig = bossConfig;
    }
    this.bossPhase = 1;
    this.bossArmorHitsLeft = this.bossConfig?.superArmorHits || 0;
    this.bossArmorRegenTicks = 0;
    this.bossUnblockableTicks = 0;
    this.bossUnblockableCooldown = 210;

    this._cpuState = [{}, {}];
    this.events = [];
    this.kiProjectiles = [];
    this.destruction.reset(zoneId, seed);
    this.beamClash.reset();
    this.meleeClash.reset();

    let p0;
    let p1;
    if (zoneId === 'tournament') {
      p0 = v3(-6, TOURNAMENT_RING_DECK_Y + 0.1, 8);
      p1 = v3(6, TOURNAMENT_RING_DECK_Y + 0.1, -8);
    } else {
      const y0 = Math.max(sampleTerrainHeight(zoneId, -8, 12), getWaterLevel(zoneId)) + 5.5;
      const y1 = Math.max(sampleTerrainHeight(zoneId, 8, -12), getWaterLevel(zoneId)) + 6.5;
      p0 = v3(-8, y0, 12);
      p1 = v3(8, y1, -12);
    }

    this.fighters = [
      createFighterState(0, lead0, p0, vSub(p1, p0), perks0, this.stocks),
      createFighterState(1, lead1, p1, vSub(p0, p1), perks1, this.stocks),
    ];
    if (zoneId === 'tournament') {
      this.fighters[0].isGrounded = true;
      this.fighters[0].isFlying = false;
      this.fighters[1].isGrounded = true;
      this.fighters[1].isFlying = false;
    }

    this.telemetry = {
      clipsPlayed: new Set(['Idle', 'FlyCruise']),
      whiffVfxCount: 0,
      hitImpactCount: 0,
      audioEventsCount: 0,
      vanishCount: 0,
      beamClashCount: 0,
      meleeClashCount: 0,
      pursuitCount: 0,
      swayCount: 0,
      perceptionCount: 0,
      reflectCount: 0,
      throwCount: 0,
      revengeCounterCount: 0,
      wallSlamCount: 0,
      ukemiCount: 0,
      tagSwitchCount: 0,
      tagAssistCount: 0,
      stockBreaksCount: 0,
      meteorUltimatesCount: 0,
      rocksShattered: 0,
      transformationsCount: 0,
      maxAltitudeReached: Math.max(p0.y, p1.y),
      waterWakesCount: 0,
      nanDetected: false,
    };
  }

  _emit(ev) {
    this.events.push(ev);
    if (ev.hitstopMs && ev.hitstopMs > 0) {
      this.hitstopTicks = Math.max(this.hitstopTicks, Math.max(1, Math.round(ev.hitstopMs / 16.67)));
    }
    if (
      ev.type === 'melee_hit' ||
      ev.type === 'beam_hit' ||
      ev.type === 'ki_hit' ||
      ev.type === 'special_exploded' ||
      ev.type === 'beam_clash_resolved' ||
      ev.type === 'melee_clash_resolved' ||
      ev.type === 'throw_launched' ||
      ev.type === 'revenge_counter' ||
      ev.type === 'wall_slam' ||
      ev.type === 'formation_shattered' ||
      ev.type === 'stock_break' ||
      ev.type === 'hazard_hit' ||
      ev.type === 'unblockable_burst'
    ) {
      this.telemetry.hitImpactCount++;
      this.telemetry.audioEventsCount++;
    } else if (
      ev.type === 'attack_whiff_vfx' ||
      ev.type === 'ki_blast_fired' ||
      ev.type === 'special_fired' ||
      ev.type === 'beam_fired' ||
      ev.type === 'meteor_ultimate' ||
      ev.type === 'z_vanish' ||
      ev.type === 'super_saiyan_transform' ||
      ev.type === 'dragon_dash_start' ||
      ev.type === 'dragon_pursuit_start' ||
      ev.type === 'melee_clash_started' ||
      ev.type === 'melee_clash_exchange' ||
      ev.type === 'sonic_sway_evade' ||
      ev.type === 'super_perception' ||
      ev.type === 'ki_reflected' ||
      ev.type === 'grab_connected' ||
      ev.type === 'grab_teched' ||
      ev.type === 'terrain_skid' ||
      ev.type === 'ukemi_recovery' ||
      ev.type === 'formation_damaged' ||
      ev.type === 'terrain_impact' ||
      ev.type === 'tag_switch' ||
      ev.type === 'tag_assist' ||
      ev.type === 'planet_cataclysm' ||
      ev.type === 'boss_phase_2' ||
      ev.type === 'unblockable_telegraph' ||
      ev.type === 'ring_out'
    ) {
      this.telemetry.whiffVfxCount++;
      this.telemetry.audioEventsCount++;
    } else if (ev.type === 'water_wake' || ev.type === 'footstep') {
      this.telemetry.audioEventsCount++;
    }

    if (ev.type === 'z_vanish') this.telemetry.vanishCount++;
    if (ev.type === 'beam_clash_started') this.telemetry.beamClashCount++;
    if (ev.type === 'melee_clash_started') this.telemetry.meleeClashCount++;
    if (ev.type === 'dragon_pursuit_start') this.telemetry.pursuitCount++;
    if (ev.type === 'sonic_sway_evade') this.telemetry.swayCount++;
    if (ev.type === 'super_perception') this.telemetry.perceptionCount++;
    if (ev.type === 'ki_reflected') this.telemetry.reflectCount++;
    if (ev.type === 'throw_launched') this.telemetry.throwCount++;
    if (ev.type === 'revenge_counter') this.telemetry.revengeCounterCount++;
    if (ev.type === 'wall_slam') this.telemetry.wallSlamCount++;
    if (ev.type === 'ukemi_recovery') this.telemetry.ukemiCount++;
    if (ev.type === 'tag_switch') this.telemetry.tagSwitchCount++;
    if (ev.type === 'tag_assist') this.telemetry.tagAssistCount++;
    if (ev.type === 'stock_break') this.telemetry.stockBreaksCount++;
    if (ev.type === 'meteor_ultimate') this.telemetry.meteorUltimatesCount++;
    if (ev.type === 'formation_shattered') this.telemetry.rocksShattered++;
    if (ev.type === 'super_saiyan_transform') this.telemetry.transformationsCount++;
    if (ev.type === 'water_wake') this.telemetry.waterWakesCount++;
  }

  step(inputsBySlot = [createEmptyInput(), createEmptyInput()], dt = 1 / 60) {
    this.events = [];
    this.tick++;
    this.hitstopTicks = Math.max(0, this.hitstopTicks - 1);

    const in0 = inputsBySlot[0] || createEmptyInput();
    const in1 = inputsBySlot[1] || createEmptyInput();
    const inputs = [in0, in1];
    this.playerLockOn = in0.lockOn !== false;
    this.freeRoam = Boolean(in0.freeRoam);

    // Post-KO settling physics & projectile/beam cleanup (NEVER freeze mid-air or leave frozen beams!)
    if (this.matchOver) {
      this.koTicks++;
      if (this.meleeClash.clash.active) this.meleeClash.reset();
      for (const f of this.fighters) {
        f.prevPos = { ...f.pos };
        const groundY = sampleTerrainHeight(this.zoneId, f.pos.x, f.pos.z);
        const waterY = getWaterLevel(this.zoneId);
        const floorY = Math.max(groundY, waterY);

        if (f.slot === this.winnerSlot) {
          f.state = 'victory';
          f.animClip = 'Victory';
          f.vel = vScale(f.vel, 0.86);
          f.pos = vAdd(f.pos, vScale(f.vel, dt));
          f.pitchTilt *= 0.88;
          f.bankRoll *= 0.88;
        } else {
          f.state = 'ko';
          if (f.pos.y > floorY + 0.05) {
            f.vel.y += PHYSICS.gravityGrounded * 0.85 * dt;
            f.vel.x *= 0.96;
            f.vel.z *= 0.96;
          } else {
            f.pos.y = floorY;
            f.vel.y = 0;
            f.vel.x *= 0.82;
            f.vel.z *= 0.82;
            f.isGrounded = true;
            f.isFlying = false;
          }
          f.pos = vAdd(f.pos, vScale(f.vel, dt));
          if (f.pos.y <= floorY) {
            f.pos.y = floorY;
            f.vel.y = 0;
            f.isGrounded = groundY >= waterY - 0.1;
          }
          f.animClip = f.pos.y <= floorY + 0.15 ? 'KO_Sprawl' : 'Hitstun_Launch';
          f.pitchTilt *= 0.90;
          f.bankRoll *= 0.90;
        }

        f.pos.x = clamp(f.pos.x, -ARENA_HALF_SPAN, ARENA_HALF_SPAN);
        f.pos.z = clamp(f.pos.z, -ARENA_HALF_SPAN, ARENA_HALF_SPAN);
        f.pos.y = clamp(f.pos.y, floorY, SKY_CEILING_Y);
        if (!isFiniteVec3(f.pos) || !isFiniteVec3(f.vel)) {
          this.telemetry.nanDetected = true;
          f.pos = v3(0, floorY + 1.0, 0);
          f.vel = v3(0, 0, 0);
        }
        this.telemetry.clipsPlayed.add(f.animClip);
      }

      // Clear lingering beams & Ki orbs cleanly after brief dramatic KO finish
      if (this.koTicks >= 18) {
        this.beamClash.beams = [];
        this.beamClash.clash.active = false;
      }
      if (this.kiProjectiles.length > 0) {
        this.kiProjectiles = this.koTicks >= 24
          ? []
          : this.kiProjectiles.map((p) => ({ ...p, pos: vAdd(p.pos, vScale(p.vel, dt)) }));
      }
      return this.events;
    }

    // Save previous positions for render interpolation
    for (const f of this.fighters) {
      f.prevPos = { ...f.pos };
    }

    // 1. If Beam Clash is active, BeamClashSystem owns both fighters' struggle ticks (mutually exclusive with Melee Clash)
    if (this.beamClash.clash.active) {
      if (this.meleeClash.clash.active) this.meleeClash.reset();
      const clashEvents = [];
      this.beamClash.step(this.fighters, inputs, this.destruction, this.tick, dt, clashEvents);
      for (const ev of clashEvents) this._emit(ev);
      for (const f of this.fighters) {
        this.telemetry.clipsPlayed.add(f.animClip);
      }
      this._checkWinCondition();
      return this.events;
    }

    // 1b. If Melee Clash is active, MeleeClashSystem owns both fighters' tug-of-war ticks
    if (this.meleeClash.clash.active) {
      const mClashEvents = [];
      this.meleeClash.step(this.fighters, inputs, this.destruction, this.tick, dt, mClashEvents, this.matchOver);
      for (const ev of mClashEvents) this._emit(ev);
      for (const f of this.fighters) {
        this.telemetry.clipsPlayed.add(f.animClip);
      }
      this._checkWinCondition();
      if (this.matchOver && this.meleeClash.clash.active) this.meleeClash.reset();
      return this.events;
    }

    // 2. Step bench recovery/cooldowns, active Tag-Assists, and each fighter's combat state
    this._stepBenchAndAssists(dt);
    for (let i = 0; i < 2; i++) {
      this._stepFighter(this.fighters[i], this.fighters[1 - i], inputs[i], inputs[1 - i], dt);
    }

    // 3. Step homing Ki Blasts & Super Perception beam deflection check before beamClash.step
    this._stepKiProjectiles(dt, inputs);
    this._checkSuperPerceptionBeamDeflect();

    const beamEvents = [];
    this.beamClash.step(this.fighters, inputs, this.destruction, this.tick, dt, beamEvents);
    for (const ev of beamEvents) {
      this._emit(ev);
      if (this.zoneId === 'namek' && !this.cataclysmActive) {
        const attacker = this.fighters[ev.attackerSlot ?? ev.causeSlot ?? -1];
        const isMeteorOrAwakenedBeam =
          (ev.type === 'beam_hit' && attacker && (attacker.isAwakened || ev.isMeteorUltimate)) ||
          (ev.type === 'formation_shattered' && attacker && attacker.isAwakened && this.beamClash.beams.some((b) => b.ownerSlot === attacker.slot));
        if (isMeteorOrAwakenedBeam) {
          this._triggerNamekCataclysm(attacker.slot);
        }
      }
    }
    // Check if an awakened/meteor beam ray struck Namek terrain directly
    if (this.zoneId === 'namek' && !this.cataclysmActive && this.beamClash.beams.length > 0) {
      for (const b of this.beamClash.beams) {
        const owner = this.fighters[b.ownerSlot];
        if (!owner || (!owner.isAwakened && !b.isMeteorUltimate)) continue;
        const end = vAdd(b.origin, vScale(b.dir, b.length));
        const endFloor = Math.max(sampleTerrainHeight(this.zoneId, end.x, end.z), getWaterLevel(this.zoneId));
        if (b.isMeteorUltimate || end.y <= endFloor + 0.8) {
          this._triggerNamekCataclysm(b.ownerSlot);
          break;
        }
      }
    }

    // 3a. Step Planet Namek Cataclysm environmental hazards & 2-Phase Saga Boss patterns
    if (this.cataclysmActive) {
      this._stepCataclysmHazards(dt);
    }
    if (this.bossConfig) {
      this._stepBossBehavior(dt);
    }

    // 3b. Check Dragon Rush / Melee Clash trigger (strictly mutually exclusive with Beam Clash)
    const meleeClashEvents = [];
    const triggeredMeleeClash = this.meleeClash.tryTriggerClash(
      this.fighters,
      this.beamClash.clash.active,
      this.tick,
      meleeClashEvents
    );
    for (const ev of meleeClashEvents) this._emit(ev);

    // 4. Fighter-to-fighter capsule separation & rock formation collisions
    if (!triggeredMeleeClash && !this.meleeClash.clash.active && !this.beamClash.clash.active) {
      this._resolveFighterSeparation();
    }
    for (const f of this.fighters) {
      const rockEvents = [];
      const colRes = this.destruction.resolveFighterCollision(f, this.tick, rockEvents);
      for (const ev of rockEvents) this._emit(ev);

      // Detect arena boundary wall impact BEFORE clamping position
      const preHorizSpeed = Math.hypot(f.vel.x, f.vel.z);
      let arenaWallHit = null;
      if (f.pos.x <= -ARENA_HALF_SPAN && f.vel.x < -1.0) {
        arenaWallHit = { normal: v3(1, 0, 0), horizSpeed: preHorizSpeed };
      } else if (f.pos.x >= ARENA_HALF_SPAN && f.vel.x > 1.0) {
        arenaWallHit = { normal: v3(-1, 0, 0), horizSpeed: preHorizSpeed };
      } else if (f.pos.z <= -ARENA_HALF_SPAN && f.vel.z < -1.0) {
        arenaWallHit = { normal: v3(0, 0, 1), horizSpeed: preHorizSpeed };
      } else if (f.pos.z >= ARENA_HALF_SPAN && f.vel.z > 1.0) {
        arenaWallHit = { normal: v3(0, 0, -1), horizSpeed: preHorizSpeed };
      }

      // Arena bounds & stratosphere clamp + finite guard
      f.pos.x = clamp(f.pos.x, -ARENA_HALF_SPAN, ARENA_HALF_SPAN);
      f.pos.z = clamp(f.pos.z, -ARENA_HALF_SPAN, ARENA_HALF_SPAN);

      // Wall / Cliff Impact during Hitstun -> Timed Ukemi Tech OR Wall-Slam Pin (+28 dmg) + Wall-Splat bounce stun (>=20 m/s)
      const wallHit = arenaWallHit || colRes?.wallImpact || null;
      if (wallHit && f.hitstunTicks > 0 && f.state === 'hitstun') {
        if (f.ukemiBufferTicks > 0) {
          this._triggerUkemiRecovery(f, wallHit.normal);
        } else if (wallHit.horizSpeed >= 19.0 && f.wallSlamTicks <= 0) {
          f.hp = Math.max(0, f.hp - 28);
          f.lastDamagedAtTick = this.tick;
          f.vel = v3(0, 0, 0);
          f.state = 'wall_slam';
          f.wallSlamTicks = 18;
          f.hitstunTicks = Math.max(f.hitstunTicks, 18);
          f.animClip = 'Wall_Slam_Pin';
          f.wallSplatBouncePending = wallHit.horizSpeed >= 20.0;
          f.wallSplatNormal = { ...wallHit.normal };
          f.actionSeq++;
          this._emit({
            type: 'wall_slam',
            slot: f.slot,
            victimSlot: f.slot,
            pos: { ...f.pos },
            normal: { ...wallHit.normal },
            damage: 28,
            wallSplat: f.wallSplatBouncePending,
            hitstopMs: 52,
          });
        }
      }

      const groundY = sampleTerrainHeight(this.zoneId, f.pos.x, f.pos.z);
      const waterY = getWaterLevel(this.zoneId);
      const floorY = Math.max(groundY, waterY);

      if (f.pos.y <= floorY + 0.05) {
        const prevVelY = f.vel.y;
        const onSolidGround = groundY >= waterY - 0.1;
        const horizSpeed = Math.hypot(f.vel.x, f.vel.z);

        // Timed Ukemi Tech on ground contact during hitstun!
        if (f.hitstunTicks > 0 && f.state === 'hitstun' && f.ukemiBufferTicks > 0) {
          f.pos.y = floorY + 0.12;
          this._triggerUkemiRecovery(f, v3(0, 1, 0));
        } else if (
          // High-speed Sparking! ZERO Ground-Bounce Crater Impact during active hitstun!
          onSolidGround &&
          f.hitstunTicks > 3 &&
          f.state === 'hitstun' &&
          !f.bouncedThisHitstun &&
          prevVelY <= PHYSICS.groundBounceThresholdMps
        ) {
          f.bouncedThisHitstun = true;
          f.pos.y = floorY + 0.08;
          f.vel.y = Math.min(14.0, -prevVelY * PHYSICS.groundBounceRestitution);
          f.vel.x *= 0.78;
          f.vel.z *= 0.78;
          f.hitstunTicks = Math.max(f.hitstunTicks, 16);
          f.animClip = 'Hitstun_Launch';
          f.isGrounded = false;
          this._emit({
            type: 'terrain_impact',
            kind: 'ground_bounce',
            slot: f.slot,
            pos: v3(f.pos.x, floorY, f.pos.z),
            isWater: false,
            radius: 4.2,
            colorHex: '#f59e0b',
            hitstopMs: 46,
          });
        } else if (
          // Unteched high-speed horizontal Ground-Skid furrow during hitstun!
          onSolidGround &&
          f.hitstunTicks > 0 &&
          f.state === 'hitstun' &&
          horizSpeed >= 18.0
        ) {
          f.pos.y = floorY;
          f.vel.y = 0;
          f.isGrounded = true;
          f.isFlying = false;
          f.state = 'ground_skid';
          f.skidTicks = 16;
          f.hitstunTicks = Math.max(f.hitstunTicks, 16);
          f.animClip = 'KO_Sprawl';
          f.actionSeq++;
          this._emit({
            type: 'terrain_skid',
            slot: f.slot,
            pos: v3(f.pos.x, floorY, f.pos.z),
            dir: vNorm(v3(f.vel.x, 0, f.vel.z), f.facingDir),
            speed: +horizSpeed.toFixed(2),
            isWater: false,
          });
        } else {
          f.pos.y = floorY;
          if (f.vel.y < 0) f.vel.y = 0;
          if (onSolidGround) {
            if (!f.isGrounded && prevVelY < -9.0 && f.hitstunTicks <= 0) {
              this._emit({
                type: 'footstep',
                surface: 'stone',
                slot: f.slot,
                pos: v3(f.pos.x, floorY, f.pos.z),
                speed: +Math.abs(prevVelY).toFixed(2),
              });
            }
            f.isGrounded = true;
            f.groundJumpActive = false;
            // Auto-land when diving or falling cleanly onto solid ground
            if (!inputs[f.slot].ascend && f.state !== 'dragon_dash' && f.state !== 'dragon_pursuit' && f.hitstunTicks <= 0) {
              f.isFlying = false;
            }
          } else {
            // Skimming above water surface! Hover & emit reactive water wake!
            f.isGrounded = false;
            f.groundJumpActive = false;
            f.isFlying = true;
          }
        }
      } else {
        f.isGrounded = false;
      }

      if (f.pos.y > SKY_CEILING_Y) {
        f.pos.y = SKY_CEILING_Y;
        if (f.vel.y > 0) f.vel.y = 0;
      }

      // Reactive Water Wake when flying low (< 3.5m) over water!
      if (groundY < waterY && f.pos.y <= waterY + 3.5 && vLen(f.vel) > 3.5) {
        if (f.waterWakeCooldown <= 0) {
          f.waterWakeCooldown = 6;
          this._emit({
            type: 'water_wake',
            slot: f.slot,
            pos: v3(f.pos.x, waterY, f.pos.z),
            speed: +vLen(f.vel).toFixed(2),
          });
        }
      }
      f.waterWakeCooldown = Math.max(0, f.waterWakeCooldown - 1);

      // World Tournament Ring-Out check (after tick 60, touching outer grass floor y <= 0.35 outside |x|>18.2 || |z|>18.2)
      if (
        this.zoneId === 'tournament' &&
        !this.matchOver &&
        !this.freeRoam &&
        this.tick > 60 &&
        f.pos.y <= 0.35 &&
        isOutsideTournamentRing(f.pos.x, f.pos.z)
      ) {
        const loserSlot = f.slot;
        const winnerSlot = 1 - loserSlot;
        this._emit({
          type: 'ring_out',
          loserSlot,
          winnerSlot,
          pos: { ...f.pos },
          hitstopMs: 65,
        });
        this.matchOver = true;
        this.koTicks = 0;
        this.winnerSlot = winnerSlot;
        const winner = this.fighters[winnerSlot];
        f.state = 'ko';
        f.animClip = 'KO_Sprawl';
        if (winner) {
          winner.state = 'victory';
          winner.animClip = 'Victory';
        }
        this.beamClash.clash.active = false;
        this.meleeClash.reset();
        this.telemetry.clipsPlayed.add('Victory');
        this._emit({ type: 'match_over', winnerSlot, reason: 'ring_out' });
        return this.events;
      }

      // Telemetry & NaN safety check
      this.telemetry.maxAltitudeReached = Math.max(this.telemetry.maxAltitudeReached, f.pos.y);
      this.telemetry.clipsPlayed.add(f.animClip);
      if (!isFiniteVec3(f.pos) || !isFiniteVec3(f.vel) || !Number.isFinite(f.hp) || !Number.isFinite(f.ki)) {
        this.telemetry.nanDetected = true;
        f.pos = v3(0, floorY + 4.0, 0);
        f.vel = v3(0, 0, 0);
      }
    }

    this._checkWinCondition();
    return this.events;
  }

  _stepFighter(f, rival, inp, rivalInp, dt) {
    const def = getFighterDef(f.fighterId);
    const speedMult =
      (f.isAwakened ? def.awakenedSpeedMult : def.baseSpeedMult) *
      (f.isFlying ? (def.airAgilityMult || 1.0) : 1.0) *
      (f.sparkingMode ? 1.18 : 1.0);
    const dmgMult =
      (f.isAwakened ? def.awakenedDmgMult + f.perks.ssjDamageBonus : def.baseDmgMult) *
      (f.sparkingMode ? 1.18 : 1.0) *
      (1.0 + (f.perks.damageBonus || 0));
    const kiGainMult = def.kiGainMult || 1.0;

    // Cooldowns & timers
    f.invulnTicks = Math.max(0, f.invulnTicks - 1);
    f.beamCooldownTicks = Math.max(0, f.beamCooldownTicks - 1);
    f.specialCooldownTicks = Math.max(0, f.specialCooldownTicks - 1);
    f.kiBlastCooldownTicks = Math.max(0, f.kiBlastCooldownTicks - 1);
    f.kiPoseTicks = Math.max(0, f.kiPoseTicks - 1);
    f.comboWindowTicks = Math.max(0, f.comboWindowTicks - 1);
    f.vanishWindowTicks = Math.max(0, f.vanishWindowTicks - 1);
    f.pursuitWindowTicks = Math.max(0, f.pursuitWindowTicks - 1);
    f.swayCooldownTicks = Math.max(0, f.swayCooldownTicks - 1);
    f.perceptionCooldownTicks = Math.max(0, f.perceptionCooldownTicks - 1);
    if (f.state !== 'ki_reflect') f.reflectTicks = Math.max(0, f.reflectTicks - 1);
    if (!inp.chargeHold) f.sparkingChargeTicks = Math.max(0, f.sparkingChargeTicks - 2);
    f.ascendHoldTicks = inp.ascend ? f.ascendHoldTicks + 1 : 0;
    if (inp.vanishPressed) {
      f.vanishBufferTicks = PHYSICS.zVanishWindowFrames + (f.perks.vanishWindowBonus || 0) + (def.vanishBonusFrames || 0);
    } else {
      f.vanishBufferTicks = Math.max(0, f.vanishBufferTicks - 1);
    }

    // Passive Skill Stock & slow base Ki recovery (generous Ki recovery during Free-Roam / distant Free-Fly!)
    f.skillAccrual += dt * 0.14;
    if (f.skillAccrual >= 1.0 && f.skillStocks < 4) {
      f.skillStocks++;
      f.skillAccrual -= 1.0;
    }
    const toRival = vSub(rival.pos, f.pos);
    const distToRival = vLen(toRival);
    const dirToRival = vNorm(toRival, f.facingDir);
    const isFreeExploring = Boolean(inp.freeRoam) || (inp.lockOn === false && distToRival > 25.0);
    if (isFreeExploring && f.state !== 'ki_charge') {
      f.ki = Math.min(f.maxKi, f.ki + dt * 0.85);
    } else if (f.ki < 1.2 && f.state !== 'ki_charge') {
      f.ki = Math.min(1.2, f.ki + dt * 0.22);
    }
    if (f.sparkingMode) {
      f.sparkingTicks--;
      if (f.sparkingTicks <= 0) f.sparkingMode = false;
    }

    // Compute 3D aim direction & movement basis (Lock-On vs true 360-deg spherical 3D Free-Fly!)
    const camYaw = inp.cameraYaw || 0;
    const camPitch = clamp(inp.cameraPitch || 0, -1.15, 1.15);
    const sy = Math.sin(camYaw);
    const cy = Math.cos(camYaw);
    const sp = Math.sin(camPitch);
    const cp = Math.cos(camPitch);
    const freeAimDir = vNorm(v3(-sy * cp, sp, -cy * cp), f.facingDir);
    const aimDir = inp.lockOn !== false ? dirToRival : freeAimDir;

    if (inp.lockOn !== false) {
      f.facingDir = dirToRival;
      f.yaw = Math.atan2(dirToRival.x, dirToRival.z);
    } else if (inp.beamPressed || inp.specialPressed || inp.kiBlastTap || inp.kiBlastHold) {
      f.facingDir = freeAimDir;
      f.yaw = Math.atan2(freeAimDir.x, freeAimDir.z);
    } else if (Math.hypot(inp.moveX, inp.moveZ) > 0.15 || inp.dash) {
      const rgt = v3(cy, 0, -sy);
      const fwdMove = inp.moveZ !== 0 ? inp.moveZ : (inp.dash ? 1.0 : 0.0);
      const moveDir = vNorm(vAdd(vScale(freeAimDir, fwdMove), vScale(rgt, inp.moveX)), freeAimDir);
      f.facingDir = moveDir;
      f.yaw = Math.atan2(moveDir.x, moveDir.z);
    } else {
      f.facingDir = freeAimDir;
      f.yaw = Math.atan2(freeAimDir.x, freeAimDir.z);
    }

    // Skip re-consuming the tech-break button as a fresh grab/attack on the exact tick a fighter teched out of a grab
    if (f._grabTechedAtTick === this.tick) {
      f.pos = vAdd(f.pos, vScale(f.vel, dt));
      return;
    }

    // --- THROWN LOCKED STATE (Victim held during Grab Tech Window / Throw Execute) ---
    if (f.state === 'thrown') {
      const rivalHolding =
        (rival.state === 'grab_attempt' || rival.state === 'throw_execute') &&
        rival.grabTargetSlot === f.slot;
      if (!rivalHolding) {
        f.state = 'idle';
        f.grabTechWindowTicks = 0;
      } else {
        f.vel = v3(0, 0, 0);
        f.animClip = 'Hitstun_Gut';
        return;
      }
    }

    // --- UKEMI TECH RECOVERY FLIP (`ukemi_tech`) ---
    if (f.ukemiTicks > 0) {
      f.ukemiTicks--;
      f.state = 'ukemi_tech';
      f.animClip = 'Ukemi_Flip';
      f.comboHitsTaken = 0;
      f.launchChainCount = 0;
      f.vel.x *= 0.94;
      f.vel.z *= 0.94;
      f.vel.y *= 0.92;
      f.pos = vAdd(f.pos, vScale(f.vel, dt));
      if (f.ukemiTicks <= 0) {
        f.state = 'idle';
        f.isFlying = !f.isGrounded;
      }
      return;
    }

    // --- REVENGE COUNTER ACTIVE STATE (`revenge_counter`) ---
    if (f.state === 'revenge_counter') {
      f.actionTicks++;
      f.animClip = 'Revenge_Counter';
      f.vel = vScale(f.vel, 0.8);
      f.pos = vAdd(f.pos, vScale(f.vel, dt));
      if (f.actionTicks >= f.actionTotalTicks) {
        f.state = 'idle';
      }
      return;
    }

    // --- HITSTUN / WALL-SLAM / GROUND-SKID STATES (Revenge Counter, Counter-Vanish & Ukemi Buffer!) ---
    if (f.hitstunTicks > 0 || f.wallSlamTicks > 0 || f.skidTicks > 0) {
      // Clutch Revenge Counter (costs 2 skill stocks, breaks hitstun, 65 non-lethal AoE shockburst!)
      if (!this.matchOver && inp.revengePressed && f.skillStocks >= 2) {
        f.skillStocks -= 2;
        f.hitstunTicks = 0;
        f.hitstunElapsedTicks = 0;
        f.wallSlamTicks = 0;
        f.skidTicks = 0;
        f.ukemiBufferTicks = 0;
        f.comboHitsTaken = 0;
        f.launchChainCount = 0;
        f.bouncedThisHitstun = false;
        f.invulnTicks = 16;
        f.state = 'revenge_counter';
        f.actionTicks = 0;
        f.actionTotalTicks = 18;
        f.animClip = 'Revenge_Counter';
        f.vel = v3(0, 0, 0);
        f.actionSeq++;

        let rcDamage = 0;
        if (distToRival <= 5.8) {
          rival.hp = Math.max(1, rival.hp - 65);
          rcDamage = 65;
          rival.lastDamagedAtTick = this.tick;
          rival.vel = vAdd(vScale(dirToRival, 22.0), v3(0, 4.0, 0));
          rival.hitstunTicks = 18;
          rival.hitstunElapsedTicks = 0;
          rival.bouncedThisHitstun = false;
          rival.state = 'hitstun';
          rival.animClip = 'Hitstun_Launch';
          rival.hitstunClip = 'Hitstun_Launch';
          rival.isFlying = true;
        }
        this._emit({
          type: 'revenge_counter',
          slot: f.slot,
          victimSlot: rival.slot,
          fighterId: f.fighterId,
          damage: rcDamage,
          pos: { ...f.pos },
          colorHex: def.auraHex,
          hitstopMs: 58,
        });
        return;
      }

      f.hitstunElapsedTicks++;
      if (f.hitstunElapsedTicks >= 10 && (inp.ukemiPressed || inp.ascendPressed || inp.vanishPressed)) {
        f.ukemiBufferTicks = 8;
      } else {
        f.ukemiBufferTicks = Math.max(0, f.ukemiBufferTicks - 1);
      }

      if (f.wallSlamTicks > 0) {
        f.wallSlamTicks--;
        f.hitstunTicks = Math.max(0, f.hitstunTicks - 1);
        f.state = 'wall_slam';
        f.animClip = 'Wall_Slam_Pin';
        f.vel = v3(0, 0, 0);
        if (f.wallSlamTicks <= 0) {
          if (f.wallSplatBouncePending) {
            // Wall-Splat bounce stun: pop fighter back off the rock/barrier for combo follow-up!
            f.wallSplatBouncePending = false;
            const n = f.wallSplatNormal || v3(0, 0, 1);
            f.state = 'hitstun';
            f.hitstunTicks = 18;
            f.hitstunElapsedTicks = 0;
            f.animClip = 'Hitstun_Launch';
            f.hitstunClip = 'Hitstun_Launch';
            f.isFlying = true;
            f.isGrounded = false;
            f.vel = v3(n.x * 7.5, 5.2, n.z * 7.5);
            this._emit({
              type: 'wall_splat_bounce',
              slot: f.slot,
              pos: { ...f.pos },
              normal: { ...n },
            });
            return;
          }
          if (f.hitstunTicks <= 0) {
            f.state = 'idle';
            f.comboHitsTaken = 0;
            f.launchChainCount = 0;
            f.hitstunElapsedTicks = 0;
            f.ukemiBufferTicks = 0;
            f.bouncedThisHitstun = false;
            f.hitstunClip = 'Hitstun';
            f.isFlying = !f.isGrounded;
          }
        }
        return;
      }

      if (f.skidTicks > 0) {
        f.skidTicks--;
        f.hitstunTicks = Math.max(0, f.hitstunTicks - 1);
        f.state = 'ground_skid';
        f.animClip = 'KO_Sprawl';
        f.vel.x *= 0.90;
        f.vel.z *= 0.90;
        f.vel.y = 0;
        f.pos = vAdd(f.pos, vScale(f.vel, dt));
        if (f.skidTicks <= 0 && f.hitstunTicks <= 0) {
          f.state = 'idle';
          f.comboHitsTaken = 0;
          f.launchChainCount = 0;
          f.hitstunElapsedTicks = 0;
          f.ukemiBufferTicks = 0;
          f.bouncedThisHitstun = false;
          f.hitstunClip = 'Hitstun';
          f.isFlying = !f.isGrounded;
        }
        return;
      }

      f.hitstunTicks--;
      f.state = 'hitstun';
      if (f.hitstunClip === 'Hitstun_Gut' && f.hitstunElapsedTicks <= 6) {
        f.animClip = 'Hitstun_Gut';
      } else if (!f.isGrounded && vLen(f.vel) >= 16.0) {
        f.animClip = 'Hitstun_Launch';
      } else {
        f.animClip = f.hitstunClip || 'Hitstun';
      }

      // Counter-Vanish chain when opponent just vanished behind you!
      if (f.vanishWindowTicks > 0 && f.vanishBufferTicks > 0 && (f.ki >= 0.75 || f.skillStocks >= 1)) {
        this._executeZVanish(f, rival);
        return;
      }

      // Ballistic gravity & aerodynamic drag on launched victim (scales with launchChainCount!)
      const gravityScale = 1.0 + 0.35 * (f.launchChainCount || 0);
      f.vel.x *= 0.968;
      f.vel.z *= 0.968;
      f.vel.y = f.vel.y * 0.978 + PHYSICS.hitstunGravityMps2 * gravityScale * dt;
      f.pos = vAdd(f.pos, vScale(f.vel, dt));
      if (f.hitstunTicks <= 0) {
        f.state = 'idle';
        f.comboHitsTaken = 0;
        f.launchChainCount = 0;
        f.hitstunElapsedTicks = 0;
        f.ukemiBufferTicks = 0;
        f.bouncedThisHitstun = false;
        f.hitstunClip = 'Hitstun';
        f.isFlying = !f.isGrounded;
      }
      return;
    }

    // --- SUPER SAIYAN / AWAKENING TRANSFORMATION STATE ---
    if (f.state === 'transform') {
      f.awakeningTicks--;
      f.vel = vScale(f.vel, 0.84);
      f.pos = vAdd(f.pos, vScale(f.vel, dt));
      f.animClip = 'Transform_Awaken';
      if (f.awakeningTicks <= 0) {
        f.state = 'idle';
      }
      return;
    }

    // --- SUPER BEAM CHARGE & FIRE STATE ---
    if (f.state === 'beam_charge') {
      f.beamChargeTicks--;
      f.vel = vScale(f.vel, 0.82);
      f.pos = vAdd(f.pos, vScale(f.vel, dt));
      f.animClip = 'Beam_Charge';
      if (inp.lockOn !== false) {
        f.beamAimDir = { ...dirToRival };
      } else {
        f.beamAimDir = { ...freeAimDir };
      }
      if (f.beamChargeTicks <= 0) {
        f.state = 'beam_fire';
        f.beamCastTicks = f.pendingMeteorUltimate ? 46 : 38;
        f.animClip = 'Beam_Fire';
        f.actionSeq++;
        const isMeteor = Boolean(f.pendingMeteorUltimate);
        f.pendingMeteorUltimate = false;
        const beamHex = (isMeteor || f.isAwakened) ? def.awakenedBeamHex : def.beamHex;
        const beamName = isMeteor
          ? (def.meteorUltimateName || def.awakenedBeamName)
          : (f.isAwakened ? def.awakenedBeamName : def.beamName);
        const targetPoint = inp.lockOn !== false
          ? rival.pos
          : vAdd(f.pos, vScale(f.beamAimDir, 60.0));
        const spawnedBeam = this.beamClash.spawnBeam(f, targetPoint, beamHex, beamName);
        if (spawnedBeam && isMeteor) {
          spawnedBeam.power *= 1.45;
          spawnedBeam.radius += 0.65;
          spawnedBeam.isMeteorUltimate = true;
        }
        this._emit({
          type: 'beam_fired',
          slot: f.slot,
          fighterId: f.fighterId,
          isMeteorUltimate: isMeteor,
          pos: v3(f.pos.x, f.pos.y + 1.18, f.pos.z),
          dir: { ...f.beamAimDir },
          beamHex,
          beamName,
        });
      }
      return;
    }

    if (f.state === 'beam_fire') {
      f.beamCastTicks--;
      f.vel = vScale(f.vel, 0.85);
      f.pos = vAdd(f.pos, vScale(f.vel, dt));
      f.animClip = 'Beam_Fire';
      if (f.beamCastTicks <= 0) {
        f.state = 'idle';
        f.beamCooldownTicks = 28;
      }
      return;
    }

    // --- SIGNATURE SECONDARY SPECIAL CAST RECOVERY (`G`) ---
    if (f.state === 'special_cast') {
      f.specialCastTicks--;
      f.vel = vScale(f.vel, 0.84);
      f.pos = vAdd(f.pos, vScale(f.vel, dt));
      f.animClip = 'Special_Cast';
      if (f.specialCastTicks <= 0) {
        f.state = 'idle';
      }
      return;
    }

    // --- GRAB ATTEMPT & THROW TECH WINDOW (`grab_attempt`) ---
    if (f.state === 'grab_attempt') {
      const startup = f.fighterId === 'piccolo' ? 13 : 10;
      f.grabTicks++;
      f.actionTicks++;
      f.animClip = 'Grab_Attempt';

      if (f.grabTargetSlot >= 0 && f.grabTechWindowTicks > 0) {
        // Rival tech break check during 8f grabTechWindowTicks!
        if (rivalInp.grabPressed || rivalInp.attackPressed) {
          const pushDir = vNorm(vSub(rival.pos, f.pos), f.facingDir);
          const mid = vLerp(f.pos, rival.pos, 0.5);
          f.pos = v3(
            clamp(mid.x - pushDir.x * 2.25, -ARENA_HALF_SPAN, ARENA_HALF_SPAN),
            f.pos.y,
            clamp(mid.z - pushDir.z * 2.25, -ARENA_HALF_SPAN, ARENA_HALF_SPAN)
          );
          rival.pos = v3(
            clamp(mid.x + pushDir.x * 2.25, -ARENA_HALF_SPAN, ARENA_HALF_SPAN),
            rival.pos.y,
            clamp(mid.z + pushDir.z * 2.25, -ARENA_HALF_SPAN, ARENA_HALF_SPAN)
          );
          f.vel = vScale(pushDir, -10.0);
          rival.vel = vScale(pushDir, 10.0);
          f.state = 'idle';
          f.grabTicks = 0;
          f.grabTechWindowTicks = 0;
          f.grabTargetSlot = -1;
          rival.state = 'idle';
          rival.grabTicks = 0;
          rival.grabTechWindowTicks = 0;
          rival.grabTargetSlot = -1;
          rival.hitstunTicks = 0;
          rival._grabTechedAtTick = this.tick;
          this._emit({
            type: 'grab_teched',
            attackerSlot: f.slot,
            defenderSlot: rival.slot,
            pos: { ...mid },
            hitstopMs: 30,
          });
          return;
        }
        f.grabTechWindowTicks--;
        rival.grabTechWindowTicks = f.grabTechWindowTicks;
        f.vel = v3(0, 0, 0);
        if (f.grabTechWindowTicks <= 0) {
          f.state = 'throw_execute';
          f.actionTicks = 0;
          f.actionTotalTicks = 18;
          f.animClip = 'Throw_Execute';
          f.actionSeq++;
        }
        return;
      }

      f.vel = vScale(f.vel, 0.82);
      f.pos = vAdd(f.pos, vScale(f.vel, dt));

      // Active grab connect frames (beats guard!)
      if (f.grabTargetSlot < 0 && f.grabTicks >= startup && f.grabTicks <= startup + 3) {
        const reach = def.grabReachM || 2.35;
        const canGrabRival =
          distToRival <= reach &&
          rival.invulnTicks <= 0 &&
          rival.state !== 'ko' &&
          rival.state !== 'thrown' &&
          rival.state !== 'throw_execute' &&
          rival.state !== 'transform' &&
          rival.state !== 'revenge_counter' &&
          rival.state !== 'ukemi_tech';
        if (canGrabRival) {
          f.grabTargetSlot = rival.slot;
          f.grabTechWindowTicks = 8;
          rival.grabTechWindowTicks = 8;
          rival.state = 'thrown';
          rival.animClip = 'Hitstun_Gut';
          rival.vel = v3(0, 0, 0);
          rival.hitstunTicks = 0;
          f.vel = v3(0, 0, 0);
          this._emit({
            type: 'grab_connected',
            attackerSlot: f.slot,
            victimSlot: rival.slot,
            fighterId: f.fighterId,
            pos: { ...rival.pos },
            hitstopMs: 32,
          });
          return;
        }
      }

      if (f.grabTargetSlot < 0 && f.grabTicks >= f.actionTotalTicks) {
        f.state = 'idle';
        f.grabTicks = 0;
      }
      return;
    }

    // --- WARRIOR THROW EXECUTION (`throw_execute`, 18f, launch at frame 12) ---
    if (f.state === 'throw_execute') {
      f.actionTicks++;
      f.animClip = 'Throw_Execute';
      f.vel = v3(0, 0, 0);
      if (f.actionTicks < 12 && f.grabTargetSlot === rival.slot) {
        // Pull victim cleanly into throw grip (especially dramatic for Piccolo's Mystic Arm Whip!)
        const holdPos = vAdd(f.pos, vScale(dirToRival, 1.35));
        const holdFloor = Math.max(sampleTerrainHeight(this.zoneId, holdPos.x, holdPos.z), getWaterLevel(this.zoneId));
        rival.pos = vLerp(
          rival.pos,
          v3(
            clamp(holdPos.x, -ARENA_HALF_SPAN, ARENA_HALF_SPAN),
            clamp(Math.max(f.pos.y, holdFloor + 0.1), holdFloor, SKY_CEILING_Y),
            clamp(holdPos.z, -ARENA_HALF_SPAN, ARENA_HALF_SPAN)
          ),
          0.35
        );
        rival.vel = v3(0, 0, 0);
        rival.state = 'thrown';
      } else if (f.actionTicks === 12) {
        const damage = Math.round((def.throwDamage || 118) * dmgMult);
        rival.hp = Math.max(0, rival.hp - damage);
        rival.lastDamagedAtTick = this.tick;
        rival.comboHitsTaken++;
        const tv = def.throwLaunchVec || { forward: 28, up: 10 };
        const launchDir = vNorm(v3(dirToRival.x, 0, dirToRival.z), v3(0, 0, -1));
        rival.vel = vAdd(vScale(launchDir, tv.forward), v3(0, tv.up, 0));
        rival.hitstunTicks = 30;
        rival.hitstunElapsedTicks = 0;
        rival.bouncedThisHitstun = false;
        rival.state = 'hitstun';
        rival.animClip = 'Hitstun_Launch';
        rival.hitstunClip = 'Hitstun_Launch';
        rival.isFlying = true;
        rival.isGrounded = false;
        f.pursuitWindowTicks = 36;
        f.grabTargetSlot = -1;
        this._emit({
          type: 'throw_launched',
          attackerSlot: f.slot,
          victimSlot: rival.slot,
          fighterId: f.fighterId,
          throwName: def.throwName || 'THROW',
          damage,
          pos: { ...rival.pos },
          dir: launchDir,
          hitstopMs: 60,
        });
      }
      if (f.actionTicks >= f.actionTotalTicks) {
        f.state = 'idle';
        f.grabTicks = 0;
        f.grabTargetSlot = -1;
      }
      return;
    }

    // --- SUPER PERCEPTION PARRY STANCE (`super_perception`) ---
    if (f.state === 'super_perception' && f.perceptionTicks > 0) {
      f.perceptionTicks--;
      f.animClip = 'Sonic_Sway_Weave';
      f.vel = vScale(f.vel, 0.78);
      f.pos = vAdd(f.pos, vScale(f.vel, dt));
      if (f.perceptionTicks <= 0) {
        f.state = 'idle';
      }
      return;
    }

    // --- SONIC SWAY WEAVE STATE (`sonic_sway`) ---
    if (f.state === 'sonic_sway' && f.swayTicks > 0) {
      f.swayTicks--;
      f.animClip = 'Sonic_Sway_Weave';
      f.vel = vScale(f.vel, 0.8);
      f.pos = vAdd(f.pos, vScale(f.vel, dt));
      if (f.swayTicks <= 0) {
        f.state = 'idle';
      }
      return;
    }

    // --- ACTIVE KI REFLECTION SWAT STATE (`ki_reflect`) ---
    if (f.state === 'ki_reflect' && f.reflectTicks > 0) {
      f.reflectTicks--;
      f.animClip = 'Ki_Deflect_Swat';
      f.vel = vScale(f.vel, 0.82);
      f.pos = vAdd(f.pos, vScale(f.vel, dt));
      if (f.reflectTicks <= 0) {
        f.state = 'idle';
      }
      return;
    }

    // --- DRAGON HOMING PURSUIT STATE (`dragon_pursuit`) ---
    if (f.state === 'dragon_pursuit' && f.pursuitTicks > 0) {
      if (inp.attackPressed || inp.heavyHold) {
        // Immediate cancel into melee attack / heavy smash!
        f.pursuitTicks = 0;
        f.state = 'idle';
        f.comboWindowTicks = 20;
      } else {
        f.pursuitTicks--;
        f.actionTicks++;
        f.state = 'dragon_pursuit';
        f.animClip = 'Dragon_Pursuit';
        const pursueSpd = 54.0 * (def.pursuitSpeedMult || 1.0);
        f.vel = vLerp(f.vel, vScale(dirToRival, pursueSpd), 0.65);
        f.pos = vAdd(f.pos, vScale(f.vel, dt));
        f.pitchTilt = clamp(-f.vel.y * 0.025, -0.75, 0.75);
        const newDist = vDist(f.pos, rival.pos);
        if (newDist <= 2.0 || f.pursuitTicks <= 0) {
          f.pursuitTicks = 0;
          f.state = 'idle';
          f.comboWindowTicks = 20;
          f.vel = vScale(f.vel, 0.25);
        }
        return;
      }
    }

    // --- 2v2 SQUAD TAG-SWITCH (`tagPressed`) & PARTNER ASSIST (`assistPressed`) ---
    if (inp.assistPressed && this.bench[f.slot]) {
      this._triggerTagAssist(f.slot);
    }
    if (inp.tagPressed && this.bench[f.slot] && f.state !== 'grab_attempt' && f.state !== 'throw_execute') {
      if (this._performTagSwitch(f.slot, false)) {
        return;
      }
    }

    // --- TRIGGER SUPER SAIYAN / GOLDEN AWAKENING (`R`) ---
    if (inp.transformPressed && !f.isAwakened && (f.ki >= 2.0 || f.skillStocks >= 2)) {
      if (f.ki >= 2.0) f.ki -= 1.5;
      else f.skillStocks -= 2;
      f.isAwakened = true;
      f.state = 'transform';
      f.awakeningTicks = 36;
      f.invulnTicks = 36;
      f.animClip = 'Transform_Awaken';
      f.actionSeq++;
      // Radial transformation shockwave pushes close enemies and shatters nearby rocks!
      if (distToRival < 11.0) {
        rival.vel = vAdd(vScale(dirToRival, 20.0), v3(0, 5.0, 0));
        rival.hitstunTicks = Math.max(rival.hitstunTicks, 14);
        rival.bouncedThisHitstun = false;
      }
      const rockEvs = [];
      this.destruction.damageInRadius(f.pos, 10.5, 190, this.tick, rockEvs, f.slot);
      for (const ev of rockEvs) this._emit(ev);
      this._emit({
        type: 'super_saiyan_transform',
        slot: f.slot,
        fighterId: f.fighterId,
        awakenedName: def.awakenedName,
        auraHex: def.awakenedAuraHex,
        pos: { ...f.pos },
        hitstopMs: 55,
      });
      return;
    }

    // --- TRIGGER ULTIMATE SUPER BEAM (`Q` / `Shift+RMB`) OR SPARKING! METEOR ULTIMATE ---
    if (inp.beamPressed && f.beamCooldownTicks === 0 && (f.ki >= 1.5 || f.sparkingMode)) {
      const isMeteor = Boolean(f.sparkingMode);
      f.ki = Math.max(0, f.ki - (isMeteor ? 1.5 : 1.5));
      if (isMeteor) {
        f.sparkingMode = false;
        f.sparkingTicks = 0;
        f.pendingMeteorUltimate = true;
      } else {
        f.pendingMeteorUltimate = false;
      }
      f.state = 'beam_charge';
      f.beamChargeTicks = isMeteor ? 16 : 14;
      f.beamAimDir = { ...aimDir };
      f.animClip = 'Beam_Charge';
      f.actionSeq++;
      if (isMeteor) {
        this._emit({
          type: 'meteor_ultimate',
          slot: f.slot,
          fighterId: f.fighterId,
          ultimateName: def.meteorUltimateName || def.awakenedBeamName,
          pos: v3(f.pos.x, f.pos.y + 1.18, f.pos.z),
          colorHex: def.awakenedBeamHex,
          hitstopMs: 70,
        });
        if (this.zoneId === 'namek' && !this.cataclysmActive) {
          this._triggerNamekCataclysm(f.slot);
        }
      }
      this._emit({
        type: 'attack_whiff_vfx',
        kind: isMeteor ? 'meteor_charge' : 'beam_charge',
        slot: f.slot,
        fighterId: f.fighterId,
        pos: v3(f.pos.x, f.pos.y + 1.18, f.pos.z),
        colorHex: (isMeteor || f.isAwakened) ? def.awakenedBeamHex : def.beamHex,
      });
      return;
    }

    // --- TRIGGER CANONICAL SIGNATURE SECONDARY SPECIAL (`G` / Middle-Mouse / Mobile `SPEC`) ---
    if (inp.specialPressed && f.specialCooldownTicks === 0 && f.ki >= 1.0) {
      f.ki = Math.max(0, f.ki - 1.0);
      f.specialCooldownTicks = 48;
      f.state = 'special_cast';
      f.specialCastTicks = 24;
      f.animClip = 'Special_Cast';
      f.actionSeq++;
      const specialName = f.isAwakened ? def.awakenedSpecialName : def.specialName;
      const specColor = f.isAwakened ? def.awakenedBeamHex : def.beamHex;

      if (f.fighterId === 'goku') {
        // GOKU: Instant Transmission Warp + Condensed Azure Spirit Sphere!
        let fireDir = aimDir;
        if (inp.lockOn !== false && distToRival <= 34.0) {
          const departPos = { ...f.pos };
          const flank = vAdd(rival.pos, vAdd(vScale(rival.facingDir, -5.2), v3(0, 2.2, 0)));
          const floorY = Math.max(sampleTerrainHeight(this.zoneId, flank.x, flank.z), getWaterLevel(this.zoneId));
          f.pos = v3(
            clamp(flank.x, -ARENA_HALF_SPAN, ARENA_HALF_SPAN),
            clamp(Math.max(flank.y, floorY + 1.2), floorY + 0.5, SKY_CEILING_Y),
            clamp(flank.z, -ARENA_HALF_SPAN, ARENA_HALF_SPAN)
          );
          f.vel = v3(0, 0, 0);
          fireDir = vNorm(vSub(vAdd(rival.pos, v3(0, 1.1, 0)), vAdd(f.pos, v3(0, 1.2, 0))), dirToRival);
          f.facingDir = fireDir;
          f.yaw = Math.atan2(fireDir.x, fireDir.z);
          this._emit({
            type: 'z_vanish',
            slot: f.slot,
            targetSlot: rival.slot,
            departPos,
            pos: { ...f.pos },
            chain: 1,
            hitstopMs: 36,
          });
        }
        const origin = vAdd(f.pos, vAdd(vScale(fireDir, 1.45), v3(0, 1.22, 0)));
        this.kiProjectiles.push({
          id: `${this.tick}_${f.slot}_sp`,
          ownerSlot: f.slot,
          kind: 'spirit_sphere',
          pos: origin,
          vel: vScale(fireDir, 52.0),
          colorHex: '#38bdf8',
          damage: Math.round(115 * dmgMult),
          hitRadius: 1.55,
          aoeRadius: 4.8,
          homing: inp.lockOn !== false,
          homingStrength: 0.11,
          ageTicks: 0,
          maxTicks: 100,
        });
        this._emit({ type: 'special_fired', slot: f.slot, fighterId: f.fighterId, specialName, pos: origin, dir: fireDir, colorHex: '#38bdf8' });
      } else if (f.fighterId === 'vegeta') {
        // VEGETA: Big Bang Attack — blazing cobalt-gold sphere that erupts in an 8.5m AoE dome!
        const origin = vAdd(f.pos, vAdd(vScale(aimDir, 1.55), v3(0, 1.24, 0)));
        const bbColor = f.isAwakened ? '#facc15' : '#38bdf8';
        this.kiProjectiles.push({
          id: `${this.tick}_${f.slot}_sp`,
          ownerSlot: f.slot,
          kind: 'big_bang',
          pos: origin,
          vel: vScale(aimDir, 44.0),
          colorHex: bbColor,
          damage: Math.round(135 * dmgMult),
          hitRadius: 1.85,
          aoeRadius: 8.5,
          homing: inp.lockOn !== false,
          homingStrength: 0.08,
          ageTicks: 0,
          maxTicks: 110,
        });
        this._emit({ type: 'special_fired', slot: f.slot, fighterId: f.fighterId, specialName, pos: origin, dir: aimDir, colorHex: bbColor });
      } else if (f.fighterId === 'piccolo') {
        // PICCOLO: Hellzone Grenade — 5 emerald orbs hover around target, then converge simultaneously!
        const freeTarget = vAdd(f.pos, vScale(aimDir, 28.0));
        const rightV = vNorm({ x: -aimDir.z, y: 0, z: aimDir.x }, v3(1, 0, 0));
        const upV = v3(0, 1, 0);
        for (let k = 0; k < 5; k++) {
          const ang = (k / 5) * Math.PI * 2 + 0.3;
          const spreadDir = vNorm(
            vAdd(vScale(aimDir, 0.72), vAdd(vScale(rightV, Math.cos(ang) * 0.65), vScale(upV, Math.sin(ang) * 0.52 + 0.16))),
            aimDir
          );
          const origin = vAdd(f.pos, vAdd(vScale(spreadDir, 1.3), v3(0, 1.25, 0)));
          this.kiProjectiles.push({
            id: `${this.tick}_${f.slot}_hz_${k}`,
            ownerSlot: f.slot,
            kind: 'hellzone_orb',
            pos: origin,
            vel: vScale(spreadDir, 26.0),
            colorHex: '#34d399',
            damage: Math.round(34 * dmgMult),
            hitRadius: 1.25,
            aoeRadius: 2.8,
            homing: inp.lockOn !== false,
            homingStrength: 0.18,
            hoverTicks: 24,
            convergeSpeed: 48.0,
            convergeTargetPos: inp.lockOn !== false ? null : freeTarget,
            ageTicks: 0,
            maxTicks: 120,
          });
        }
        this._emit({ type: 'special_fired', slot: f.slot, fighterId: f.fighterId, specialName, pos: vAdd(f.pos, v3(0, 1.3, 0)), dir: aimDir, colorHex: '#34d399' });
      } else if (f.fighterId === 'gohan') {
        // TEEN GOHAN: Soaring Dragon Strike / Raging Masenko Barrage (3 explosive golden-violet Masenko orbs!)
        const rightV = vNorm({ x: -aimDir.z, y: 0, z: aimDir.x }, v3(1, 0, 0));
        for (let k = -1; k <= 1; k++) {
          const spreadDir = vNorm(vAdd(aimDir, vScale(rightV, k * 0.16)), aimDir);
          const origin = vAdd(f.pos, vAdd(vScale(spreadDir, 1.35), v3(0, 1.2 + Math.abs(k) * 0.15, 0)));
          this.kiProjectiles.push({
            id: `${this.tick}_${f.slot}_ms_${k + 1}`,
            ownerSlot: f.slot,
            kind: 'masenko_orb',
            pos: origin,
            vel: vScale(spreadDir, 54.0),
            colorHex: f.isAwakened ? '#fde047' : '#a855f7',
            damage: Math.round(52 * dmgMult),
            hitRadius: 1.45,
            aoeRadius: 4.2,
            homing: inp.lockOn !== false,
            homingStrength: 0.14,
            ageTicks: 0,
            maxTicks: 95,
          });
        }
        this._emit({ type: 'special_fired', slot: f.slot, fighterId: f.fighterId, specialName, pos: vAdd(f.pos, v3(0, 1.25, 0)), dir: aimDir, colorHex: f.isAwakened ? '#fde047' : '#a855f7' });
      } else if (f.fighterId === 'cell') {
        // PERFECT CELL: Perfect Barrier — 6.8m emerald bio-dome shockwave + invuln + twin bio-plasma wave!
        f.invulnTicks = Math.max(f.invulnTicks, 14);
        const rockEvs = [];
        this.destruction.damageInRadius(f.pos, 7.2, 180, this.tick, rockEvs, f.slot);
        for (const ev of rockEvs) this._emit(ev);
        if (distToRival <= 6.8 && rival.invulnTicks <= 0) {
          const barrierDmg = Math.round(118 * dmgMult);
          this._applyFighterDamage(rival, barrierDmg);
          rival.vel = vAdd(vScale(dirToRival, 26.0), v3(0, 6.5, 0));
          rival.hitstunTicks = 24;
          rival.state = 'hitstun';
          rival.animClip = 'Hitstun_Launch';
          if (rival.slot === 1 && this.bossConfig) this._breakBossArmor(rival);
          this._emit({
            type: 'special_exploded',
            slot: f.slot,
            kind: 'perfect_barrier',
            pos: { ...f.pos },
            radius: 6.8,
            colorHex: '#22c55e',
            hitstopMs: 48,
          });
        }
        const origin = vAdd(f.pos, vAdd(vScale(aimDir, 1.5), v3(0, 1.35, 0)));
        this.kiProjectiles.push({
          id: `${this.tick}_${f.slot}_pb`,
          ownerSlot: f.slot,
          kind: 'perfect_barrier_wave',
          pos: origin,
          vel: vScale(aimDir, 48.0),
          colorHex: f.isAwakened ? '#fde047' : '#22c55e',
          damage: Math.round(115 * dmgMult),
          hitRadius: 1.75,
          aoeRadius: 6.5,
          homing: inp.lockOn !== false,
          homingStrength: 0.10,
          ageTicks: 0,
          maxTicks: 105,
        });
        this._emit({ type: 'special_fired', slot: f.slot, fighterId: f.fighterId, specialName, pos: origin, dir: aimDir, colorHex: '#22c55e' });
      } else {
        // FRIEZA: Death Ball / Emperor Supernova — giant black-core crimson sun sphere (10m AoE crater)!
        const origin = vAdd(f.pos, vAdd(vScale(aimDir, 1.9), v3(0, 2.25, 0)));
        this.kiProjectiles.push({
          id: `${this.tick}_${f.slot}_sp`,
          ownerSlot: f.slot,
          kind: 'death_ball',
          pos: origin,
          vel: vScale(aimDir, 32.0),
          colorHex: '#f43f5e',
          damage: Math.round(155 * dmgMult),
          hitRadius: 2.25,
          aoeRadius: 10.0,
          homing: inp.lockOn !== false,
          homingStrength: 0.06,
          ageTicks: 0,
          maxTicks: 130,
        });
        this._emit({ type: 'special_fired', slot: f.slot, fighterId: f.fighterId, specialName, pos: origin, dir: aimDir, colorHex: '#f43f5e' });
      }
      return;
    }

    // --- ACTIVE KI REFLECTION TRIGGER (`Guard+KiBlast` OR `Vanish` vs incoming projectile <= 3.8m) ---
    const hasIncomingReflectableProj = this.kiProjectiles.some((p) => {
      if (p.ownerSlot === f.slot) return false;
      if (p.kind !== 'ki_orb' && p.kind !== 'hellzone_orb' && p.kind !== 'spirit_sphere') return false;
      if ((p.reflectCount || 0) >= 3) return false;
      const chest = vAdd(f.pos, v3(0, 1.15, 0));
      return vDist(p.pos, chest) <= 3.8 || vDist(p.pos, f.pos) <= 3.8;
    });
    if ((inp.guardHold && inp.kiBlastTap) || (inp.vanishPressed && hasIncomingReflectableProj)) {
      f.state = 'ki_reflect';
      f.reflectTicks = 12;
      f.animClip = 'Ki_Deflect_Swat';
      f.actionSeq++;
      f.vel = vScale(f.vel, 0.8);
      f.pos = vAdd(f.pos, vScale(f.vel, dt));
      return;
    }

    // --- DRAGON HOMING PURSUIT TRIGGER (Post-launch high-speed chase, capped at launchChainCount < 2) ---
    if (
      (inp.dashTap || (inp.dash && distToRival > 4.5)) &&
      f.pursuitWindowTicks > 0 &&
      rival.hitstunTicks >= 10 &&
      rival.launchChainCount < 2 &&
      f.ki >= 0.35
    ) {
      f.ki = Math.max(0, f.ki - 0.35);
      rival.launchChainCount++;
      f.pursuitWindowTicks = 0;
      f.pursuitTicks = 22;
      f.state = 'dragon_pursuit';
      f.animClip = 'Dragon_Pursuit';
      f.isFlying = true;
      f.isGrounded = false;
      f.actionTicks = 0;
      f.actionSeq++;
      f.vel = vScale(dirToRival, 54.0 * (def.pursuitSpeedMult || 1.0));
      f.pos = vAdd(f.pos, vScale(f.vel, dt));
      this._emit({
        type: 'dragon_pursuit_start',
        slot: f.slot,
        targetSlot: rival.slot,
        fighterId: f.fighterId,
        pos: { ...f.pos },
        dir: { ...dirToRival },
        chain: rival.launchChainCount,
        colorHex: def.auraHex,
        hitstopMs: 28,
      });
      return;
    }

    // --- OFFENSIVE Z-VANISH PURSUIT (Press `F` right after launching enemy!) ---
    if (
      inp.vanishPressed &&
      rival.hitstunTicks > 8 &&
      vLen(rival.vel) > 16.0 &&
      distToRival >= 5.0 &&
      distToRival <= 48.0 &&
      (f.ki >= 0.75 || f.skillStocks >= 1)
    ) {
      this._executeZVanish(f, rival);
      return;
    }

    // --- ACTIVE MELEE RUSH / HEAVY SMASH / Z-VANISH STRIKE ---
    if (f.state === 'attack_rush' || f.state === 'attack_heavy' || f.state === 'z_vanish_strike') {
      f.actionTicks++;
      const isHeavy = f.state === 'attack_heavy';
      const isVanishStrike = f.state === 'z_vanish_strike';
      const maxRushSteps = f.sparkingMode ? 8 : 5;
      const isFinisher = f.state === 'attack_rush' && f.comboStep >= maxRushSteps;
      const startup = isVanishStrike ? 3 : isHeavy ? 6 : isFinisher ? 8 : 4;
      const activeEnd = startup + (isHeavy || isFinisher ? 4 : 3);

      // Smooth 3D "Dragon Homing" magnetic melee step-in (zips smoothly into 1.65m martial-arts contact across 3D elevation!)
      const homingRange = isHeavy ? PHYSICS.heavyHomingRangeM : PHYSICS.meleeHomingRangeM;
      if (f.actionTicks <= startup + 2 && inp.lockOn !== false && distToRival > 1.70 && distToRival < homingRange) {
        const isGapClose = distToRival > 3.1;
        const stepSpeed = isGapClose
          ? clamp((distToRival - 1.55) * 18.0, 14.0, 44.0)
          : clamp((distToRival - 1.60) * 11.5, 4.0, 22.0);
        f.vel = vLerp(f.vel, vScale(dirToRival, stepSpeed), isGapClose ? 0.78 : 0.55);
      } else if (distToRival <= 1.70) {
        f.vel = vScale(f.vel, 0.72);
      }

      if (f.actionTicks === startup) {
        this._emit({
          type: 'attack_whiff_vfx',
          kind: isHeavy ? 'heavy_smash' : isVanishStrike ? 'vanish_kick' : 'melee_whiff',
          slot: f.slot,
          comboStep: f.comboStep,
          isHeavy: isHeavy || isFinisher,
          pos: vAdd(f.pos, vAdd(vScale(aimDir, 1.25), v3(0, 1.15, 0))),
          colorHex: f.isAwakened ? def.awakenedAuraHex : def.accentHex,
        });
      }

      // Active hit check
      if (!f.attackActiveHitDone && f.actionTicks >= startup && f.actionTicks <= activeEnd) {
        const reach = (isHeavy || isVanishStrike ? 3.45 : 3.0) + ((isHeavy || isFinisher) ? (def.meleeReachBonus || 0) : 0);
        if (distToRival <= reach && rival.invulnTicks <= 0) {
          // Check Defender's 9-Frame Z-Vanish Counter Window!
          if (
            rival.vanishBufferTicks > 0 &&
            (rival.ki >= 0.75 || rival.skillStocks >= 1) &&
            rival.vanishChainCount < 4
          ) {
            this._executeZVanish(rival, f);
            f.attackActiveHitDone = true;
            return;
          }

          // Check Defender's Super Perception Parry (12f window vs Heavy/Finisher/Vanish Strike -> Air-Warp Counter!)
          if (rival.state === 'super_perception' && rival.perceptionTicks > 0 && (isHeavy || isFinisher || isVanishStrike)) {
            f.attackActiveHitDone = true;
            rival.perceptionTicks = 0;
            rival.state = 'idle';
            rival.invulnTicks = 14;
            rival.ki = Math.min(rival.maxKi, rival.ki + 0.65);
            f.ki = Math.max(0, f.ki - 0.6);
            this._applyFighterDamage(f, 55);
            if (f.slot === 1 && this.bossConfig) this._breakBossArmor(f);
            const awayDir = vNorm(vSub(f.pos, rival.pos), v3(0, 0, 1));
            f.vel = vAdd(vScale(awayDir, 24.0), v3(0, 6.0, 0));
            f.hitstunTicks = 24;
            f.hitstunElapsedTicks = 0;
            f.bouncedThisHitstun = false;
            f.state = 'hitstun';
            f.animClip = 'Hitstun_Launch';
            f.hitstunClip = 'Hitstun_Launch';
            f.isFlying = true;
            this._emit({
              type: 'super_perception',
              slot: rival.slot,
              attackerSlot: f.slot,
              fighterId: rival.fighterId,
              kind: 'melee_parry',
              pos: { ...rival.pos },
              damage: 55,
              hitstopMs: 60,
            });
            return;
          }

          // Check Defender's Sonic Sway Weave Evade!
          if (rival.state === 'sonic_sway' && rival.swayTicks > 3) {
            f.attackActiveHitDone = true;
            f.ki = Math.max(0, f.ki - 0.55);
            rival.ki = Math.min(rival.maxKi, rival.ki + 0.45);
            f.actionTotalTicks += 12;
            this._emit({
              type: 'sonic_sway_evade',
              slot: rival.slot,
              attackerSlot: f.slot,
              fighterId: rival.fighterId,
              pos: { ...rival.pos },
              kiDrained: 0.55,
              hitstopMs: 34,
            });
            return;
          }

          f.attackActiveHitDone = true;
          const guardCrush = isHeavy && f.heavyChargeTicks >= 26;
          const guarded = rival.state === 'guard' && !guardCrush && !isVanishStrike;
          const baseDmg = isVanishStrike ? 95 : isHeavy ? 110 + Math.min(45, f.heavyChargeTicks) : isFinisher ? 88 : 42;
          const guardMult = 0.28 * (rival.perks.guardChipMult || 1.0);
          const dmg = Math.round(baseDmg * dmgMult * (guarded ? guardMult : 1.0));
          this._applyFighterDamage(rival, dmg);
          // Gain Ki & Skill stock on clash (Vegeta +15% offensive Ki gain!)
          f.ki = Math.min(f.maxKi, f.ki + 0.28 * kiGainMult);
          rival.ki = Math.min(rival.maxKi, rival.ki + 0.16);

          // Check 2-Phase Boss Poise Super-Armor on slot 1 (broken by Charged Heavy / Finisher / Guard Crush!)
          let armorAbsorbed = false;
          if (!guarded && rival.slot === 1 && this.bossConfig && this.bossArmorHitsLeft > 0) {
            if (isHeavy || guardCrush) {
              this._breakBossArmor(rival);
            } else if (!isFinisher && !isVanishStrike) {
              this.bossArmorHitsLeft = Math.max(0, this.bossArmorHitsLeft - 1);
              if (this.bossArmorHitsLeft === 0) this.bossArmorRegenTicks = 280;
              armorAbsorbed = true;
            }
          }

          const branch = f.state === 'attack_rush' ? (f.rushBranch || 'neutral') : 'neutral';
          if (!guarded && !armorAbsorbed) {
            rival.comboHitsTaken++;
            const hitstunScale = Math.max(0.45, Math.pow(0.88, Math.max(0, rival.comboHitsTaken - 4)));
            rival.bouncedThisHitstun = false;
            rival.hitstunElapsedTicks = 0;
            if (isFinisher || isHeavy || isVanishStrike) {
              let launchVec = vScale(dirToRival, PHYSICS.knockbackLaunchMps);
              if ((isHeavy || isFinisher) && f.heavyDir === 'up') {
                launchVec = vAdd(vScale(dirToRival, 14.0), v3(0, 32.0, 0));
              } else if ((isHeavy || isFinisher) && f.heavyDir === 'down') {
                launchVec = vAdd(vScale(dirToRival, 18.0), v3(0, -30.0, 0));
              } else {
                launchVec.y += 4.5;
              }
              rival.vel = launchVec;
              const baseHitstun = isVanishStrike ? 26 : 30;
              rival.hitstunTicks = Math.max(1, Math.round(baseHitstun * hitstunScale));
              rival.vanishWindowTicks = isVanishStrike ? PHYSICS.counterVanishWindowFrames : 0;
              rival.state = 'hitstun';
              rival.hitstunClip = (isHeavy || guardCrush) ? 'Hitstun_Gut' : 'Hitstun_Launch';
              rival.animClip = (isHeavy || guardCrush) ? 'Hitstun_Gut' : 'Hitstun_Launch';
              rival.isFlying = true;
              f.pursuitWindowTicks = 36;
            } else if (branch === 'lift_strike') {
              // Directional Rush Branch: Lift Strike pops rival skyward for air combo follow-up!
              rival.vel = vAdd(vScale(dirToRival, 6.0), v3(0, 20.5, 0));
              rival.hitstunTicks = Math.max(1, Math.round(20 * hitstunScale));
              rival.state = 'hitstun';
              rival.hitstunClip = 'Hitstun_Launch';
              rival.animClip = 'Hitstun_Launch';
              rival.isFlying = true;
              rival.isGrounded = false;
              f.pursuitWindowTicks = 28;
            } else if (branch === 'ground_slash') {
              // Directional Rush Branch: Ground-Slash drives rival sharply downward toward floor bounce!
              rival.vel = vAdd(vScale(dirToRival, 8.0), v3(0, -20.5, 0));
              rival.hitstunTicks = Math.max(1, Math.round(20 * hitstunScale));
              rival.state = 'hitstun';
              rival.hitstunClip = 'Hitstun_Launch';
              rival.animClip = 'Hitstun_Launch';
              rival.isFlying = true;
            } else if (branch === 'rolling_hammer') {
              // Directional Rush Branch: Rolling Hammer spins attacker around behind rival + extra stagger!
              const behindPos = vAdd(rival.pos, vScale(dirToRival, 1.85));
              f.pos.x = clamp(behindPos.x, -ARENA_HALF_SPAN, ARENA_HALF_SPAN);
              f.pos.z = clamp(behindPos.z, -ARENA_HALF_SPAN, ARENA_HALF_SPAN);
              f.facingDir = vNorm(vSub(rival.pos, f.pos), f.facingDir);
              f.yaw = Math.atan2(f.facingDir.x, f.facingDir.z);
              rival.vel = vScale(dirToRival, 4.5);
              rival.hitstunTicks = Math.max(1, Math.round(17 * hitstunScale));
              rival.state = 'hitstun';
              rival.hitstunClip = 'Hitstun_Gut';
              rival.animClip = 'Hitstun_Gut';
            } else {
              // Coupled Rush momentum: attacker advances smoothly with defender so all 5 hits stay in crisp contact!
              rival.vel = vScale(dirToRival, 6.2);
              f.vel = vScale(dirToRival, distToRival > 1.75 ? 5.6 : 3.2);
              rival.hitstunTicks = Math.max(1, Math.round(13 * hitstunScale));
              rival.state = 'hitstun';
              rival.hitstunClip = 'Hitstun';
              rival.animClip = 'Hitstun';
            }
          }

          this._emit({
            type: 'melee_hit',
            attackerSlot: f.slot,
            victimSlot: rival.slot,
            comboStep: f.comboStep,
            rushBranch: branch,
            armorAbsorbed,
            damage: dmg,
            isHeavy: isHeavy || isFinisher || isVanishStrike,
            guarded,
            guardCrush,
            pos: vLerp(vAdd(f.pos, v3(0, 1.15, 0)), vAdd(rival.pos, v3(0, 1.15, 0)), 0.5),
            hitstopMs: guardCrush ? 72 : (isHeavy || isFinisher || isVanishStrike) ? 58 : f.comboStep === 4 ? 48 : 38,
          });
        }
      }

      // Cancel into next Rush combo hit on attackPressed OR seamlessly chain into Charged Heavy Smash when holding LMB!
      if (f.state === 'attack_rush' && f.actionTicks > activeEnd) {
        if (inp.heavyHold) {
          f.state = 'idle';
          f.heavyChargeTicks = Math.max(1, f.heavyChargeTicks);
          f.heavyDir = inp.ascend || inp.moveZ > 0.5 ? 'up' : inp.dive || inp.moveZ < -0.5 ? 'down' : 'neutral';
          f.animClip = f.heavyDir === 'up' ? 'Heavy_Up_Kick' : f.heavyDir === 'down' ? 'Heavy_Down_Spike' : 'Attack_Heavy';
          return;
        }
        if (f.comboStep < maxRushSteps && inp.attackPressed) {
          f.comboStep++;
          f.actionTicks = 0;
          const nextIsFinisher = f.comboStep >= maxRushSteps;
          f.actionTotalTicks = Math.max(12, Math.round((nextIsFinisher ? 28 : 16) * (def.rushRecoveryMult || 1.0)));
          f.attackActiveHitDone = false;
          if (nextIsFinisher) {
            f.rushBranch = 'neutral';
            if (inp.ascend) {
              f.heavyDir = 'up';
              f.animClip = 'Heavy_Up_Kick';
            } else if (inp.dive) {
              f.heavyDir = 'down';
              f.animClip = 'Heavy_Down_Spike';
            } else if (Math.abs(inp.moveX) > 0.35) {
              f.heavyDir = 'neutral';
              f.animClip = 'Rush_5_SpinKick';
            } else {
              f.heavyDir = 'neutral';
              f.animClip = 'Attack_Heavy';
            }
          } else {
            f.heavyDir = 'neutral';
            if (f.comboStep >= 2 && inp.ascend) {
              f.rushBranch = 'lift_strike';
              f.animClip = 'Heavy_Up_Kick';
            } else if (f.comboStep >= 2 && inp.dive) {
              f.rushBranch = 'ground_slash';
              f.animClip = 'Heavy_Down_Spike';
            } else if (f.comboStep >= 2 && Math.abs(inp.moveX) > 0.5) {
              f.rushBranch = 'rolling_hammer';
              f.animClip = rushClipForStep(f.comboStep);
            } else {
              f.rushBranch = 'neutral';
              f.animClip = rushClipForStep(f.comboStep);
            }
          }
          f.actionSeq++;
          return;
        }
      }

      f.vel = vScale(f.vel, 0.85);
      f.pos = vAdd(f.pos, vScale(f.vel, dt));

      if (f.actionTicks >= f.actionTotalTicks) {
        f.state = 'idle';
        f.comboWindowTicks = 20;
        f.heavyChargeTicks = 0;
        f.heavyDir = 'neutral';
      }
      return;
    }

    // --- GRAB & WARRIOR THROW INITIATION (`V` / `F+LMB`) ---
    if (inp.grabPressed) {
      const startup = f.fighterId === 'piccolo' ? 13 : 10;
      f.state = 'grab_attempt';
      f.grabTicks = 0;
      f.actionTicks = 0;
      f.actionTotalTicks = startup + 10;
      f.grabTargetSlot = -1;
      f.animClip = 'Grab_Attempt';
      f.actionSeq++;
      f.vel = vScale(dirToRival, Math.min(8.0, distToRival * 2.5));
      f.pos = vAdd(f.pos, vScale(f.vel, dt));
      this._emit({
        type: 'attack_whiff_vfx',
        kind: 'grab_attempt',
        slot: f.slot,
        fighterId: f.fighterId,
        pos: vAdd(f.pos, vAdd(vScale(f.facingDir, 0.9), v3(0, 1.15, 0))),
        colorHex: def.accentHex || '#fbbf24',
        isHeavy: false,
      });
      return;
    }

    // --- SUPER PERCEPTION PARRY STANCE (`perceptionHold` OR `guardHold + heavyHold`, 12f window) ---
    if ((inp.perceptionHold || (inp.guardHold && inp.heavyHold)) && f.perceptionCooldownTicks === 0) {
      f.state = 'super_perception';
      f.perceptionTicks = 12 + (f.perks.vanishWindowBonus || 0);
      f.perceptionCooldownTicks = 30;
      f.animClip = 'Sonic_Sway_Weave';
      f.actionSeq++;
      f.vel = vScale(f.vel, 0.78);
      f.pos = vAdd(f.pos, vScale(f.vel, dt));
      return;
    }

    // --- CHARGING HEAVY SMASH (`Hold LMB` / `K`) ---
    if (inp.heavyHold && f.state !== 'ki_charge') {
      f.heavyChargeTicks = Math.min(30, f.heavyChargeTicks + 1);
      f.heavyDir = inp.ascend || inp.moveZ > 0.5 ? 'up' : inp.dive || inp.moveZ < -0.5 ? 'down' : 'neutral';
      f.vel = vScale(f.vel, 0.86);
      f.pos = vAdd(f.pos, vScale(f.vel, dt));
      f.animClip = f.heavyDir === 'up' ? 'Heavy_Up_Kick' : f.heavyDir === 'down' ? 'Heavy_Down_Spike' : 'Attack_Heavy';
      if (f.heavyChargeTicks >= 28 || inp.heavyRelease) {
        f.state = 'attack_heavy';
        f.actionTicks = 0;
        f.actionTotalTicks = 28;
        f.attackActiveHitDone = false;
        f.actionSeq++;
      }
      return;
    } else if (f.heavyChargeTicks > 0) {
      f.state = 'attack_heavy';
      f.actionTicks = 0;
      f.actionTotalTicks = 26;
      f.attackActiveHitDone = false;
      f.animClip = f.heavyDir === 'up' ? 'Heavy_Up_Kick' : f.heavyDir === 'down' ? 'Heavy_Down_Spike' : 'Attack_Heavy';
      f.actionSeq++;
      return;
    }

    // --- START 5-HIT RUSH COMBO (or 8-HIT SPARKING! HYPER-RUSH) ---
    if (inp.attackPressed) {
      const fromDash = f.state === 'dragon_dash';
      const maxRushSteps = f.sparkingMode ? 8 : 5;
      f.state = 'attack_rush';
      f.comboStep = f.comboWindowTicks > 0 ? Math.min(maxRushSteps, f.comboStep + 1) : 1;
      f.actionTicks = 0;
      const isFinisherStep = f.comboStep >= maxRushSteps;
      f.actionTotalTicks = Math.max(12, Math.round((isFinisherStep ? 28 : 16) * (def.rushRecoveryMult || 1.0)));
      f.attackActiveHitDone = false;
      if (fromDash && inp.lockOn !== false && distToRival < PHYSICS.heavyHomingRangeM) {
        f.vel = vScale(dirToRival, Math.min(24.0, Math.max(14.0, distToRival * 4.2)));
      }
      if (isFinisherStep) {
        f.rushBranch = 'neutral';
        if (inp.ascend) {
          f.heavyDir = 'up';
          f.animClip = 'Heavy_Up_Kick';
        } else if (inp.dive) {
          f.heavyDir = 'down';
          f.animClip = 'Heavy_Down_Spike';
        } else if (Math.abs(inp.moveX) > 0.35) {
          f.heavyDir = 'neutral';
          f.animClip = 'Rush_5_SpinKick';
        } else {
          f.heavyDir = 'neutral';
          f.animClip = 'Attack_Heavy';
        }
      } else {
        f.heavyDir = 'neutral';
        if (f.comboStep >= 2 && inp.ascend) {
          f.rushBranch = 'lift_strike';
          f.animClip = 'Heavy_Up_Kick';
        } else if (f.comboStep >= 2 && inp.dive) {
          f.rushBranch = 'ground_slash';
          f.animClip = 'Heavy_Down_Spike';
        } else if (f.comboStep >= 2 && Math.abs(inp.moveX) > 0.5) {
          f.rushBranch = 'rolling_hammer';
          f.animClip = rushClipForStep(f.comboStep);
        } else {
          f.rushBranch = 'neutral';
          f.animClip = rushClipForStep(f.comboStep);
        }
      }
      f.actionSeq++;
      return;
    }

    // --- KI CHARGE & TRUE SPARKING! OVERDRIVE (`Hold E` past Full Ki for 45f consuming 1 Skill Stock -> 720t!) ---
    if (inp.chargeHold) {
      f.state = 'ki_charge';
      f.animClip = 'KiCharge';
      const rate = 1.15 * kiGainMult * (1.0 + (f.perks.kiChargeBonus || 0));
      f.ki = Math.min(f.maxKi, f.ki + rate * dt);
      if (f.ki >= f.maxKi - 0.01 && !f.sparkingMode && f.skillStocks >= 1) {
        f.sparkingChargeTicks++;
        if (f.sparkingChargeTicks >= 45) {
          f.skillStocks = Math.max(0, f.skillStocks - 1);
          f.sparkingChargeTicks = 0;
          f.sparkingMode = true;
          f.sparkingTicks = 720 + (f.perks.sparkingDurationBonus || 0); // 12 seconds Sparking! overdrive
          this._emit({
            type: 'sparking_overdrive',
            slot: f.slot,
            fighterId: f.fighterId,
            durationTicks: f.sparkingTicks,
            pos: { ...f.pos },
            hitstopMs: 45,
          });
        }
      }
      f.vel = vScale(f.vel, 0.8);
      f.pos = vAdd(f.pos, vScale(f.vel, dt));
      return;
    }

    // --- SONIC SWAY WEAVE (`Hold F` + Lateral/Back) ---
    if (inp.guardHold && f.swayCooldownTicks === 0 && (Math.abs(inp.moveX) > 0.35 || inp.moveZ < -0.35)) {
      f.state = 'sonic_sway';
      f.swayTicks = 16 + (def.swayWindowBonusFrames || 0);
      f.swayCooldownTicks = 26;
      f.animClip = 'Sonic_Sway_Weave';
      f.actionSeq++;
      f.vel = vScale(f.vel, 0.75);
      f.pos = vAdd(f.pos, vScale(f.vel, dt));
      return;
    }

    // --- GUARD STANCE (`Hold F`) ---
    if (inp.guardHold) {
      f.state = 'guard';
      f.animClip = 'Guard_Block';
      f.vel = vScale(f.vel, 0.8);
      f.pos = vAdd(f.pos, vScale(f.vel, dt));
      return;
    }

    // --- KI BLAST, LUCORA VOLLEY & FINGER DEATH BEAM (`RMB` / `L`) ---
    if ((inp.kiBlastTap || inp.kiBlastHold) && f.kiBlastCooldownTicks === 0 && f.ki >= 0.18) {
      f.ki = Math.max(0, f.ki - 0.18);
      const holdCadence = def.kiHoldCadence || 8;
      f.kiBlastCooldownTicks = inp.kiBlastHold ? holdCadence : 12;
      const isDeathBeam = def.kiStyle === 'death_beam';
      const handSide = f.kiHandToggle % 2 === 0 ? 1 : -1;
      f.kiHandToggle++;
      f.kiPoseTicks = 11;
      f.kiPoseClip = isDeathBeam ? 'DeathBeam_Pose' : (handSide > 0 ? 'Ki_Blast_R' : 'Ki_Blast_L');
      f.actionSeq++;

      const rightOff = vNorm({ x: -aimDir.z, y: 0, z: aimDir.x }, v3(1, 0, 0));
      const origin = vAdd(
        f.pos,
        vAdd(vScale(aimDir, 1.2), vAdd(vScale(rightOff, isDeathBeam ? 0.18 : handSide * 0.24), v3(0, 1.24, 0)))
      );
      const spreadMag = isDeathBeam ? 0.0 : (inp.kiBlastHold ? 0.11 : 0.0);
      const spread = spreadMag > 0 ? (this.rng() - 0.5) * spreadMag : 0.0;
      const blastDir = vNorm(vAdd(aimDir, v3(spread, spreadMag > 0 ? (this.rng() - 0.5) * 0.05 : 0, -spread)), aimDir);
      const colorHex = isDeathBeam
        ? '#f43f5e'
        : def.kiStyle === 'homing_emerald'
          ? '#34d399'
          : (f.isAwakened ? def.awakenedAuraHex : def.beamHex);
      const speed = isDeathBeam ? 88.0 : 44.0;
      const baseBlastDmg = isDeathBeam ? 34 : def.kiStyle === 'lucora_volley' ? 24 : def.kiStyle === 'homing_emerald' ? 30 : 29;
      this.kiProjectiles.push({
        id: `${this.tick}_${f.slot}_${f.kiHandToggle}`,
        ownerSlot: f.slot,
        kind: isDeathBeam ? 'death_beam' : 'ki_orb',
        pos: origin,
        vel: vScale(blastDir, speed),
        colorHex,
        damage: Math.round(baseBlastDmg * dmgMult),
        hitRadius: isDeathBeam ? 1.15 : 1.05,
        aoeRadius: 0,
        pierceChip: isDeathBeam ? 0.40 : 0.0,
        homing: inp.lockOn !== false && !isDeathBeam,
        homingStrength: def.kiStyle === 'homing_emerald' ? 0.16 : 0.09,
        ageTicks: 0,
        maxTicks: isDeathBeam ? 65 : 95,
      });
      this._emit({
        type: 'ki_blast_fired',
        slot: f.slot,
        kind: isDeathBeam ? 'death_beam' : 'ki_orb',
        pos: origin,
        dir: blastDir,
        colorHex,
      });
    }

    // --- 6-DOF FREE FLIGHT, ASCEND, DIVE, ORBIT STRAFE, Z-STEP & DRAGON DASH ---
    // Compute basis vectors relative to rival (lock-on 3D orbit) or spherical 3D camera aim (Free-Fly!)
    let fwdBasis;
    let rightBasis;
    if (inp.lockOn !== false) {
      const horiz = vNorm({ x: dirToRival.x, y: 0, z: dirToRival.z }, { x: 0, y: 0, z: -1 });
      fwdBasis = dirToRival; // Full 3D pitch toward elevated or lower opponent!
      rightBasis = vNorm({ x: -horiz.z, y: 0, z: horiz.x }, { x: 1, y: 0, z: 0 });
    } else {
      fwdBasis = freeAimDir; // True 360-deg spherical 3D pitch + yaw flight!
      rightBasis = v3(cy, 0, -sy);
    }

    // Z-Step snappy burst (`Shift` tap)
    if (inp.dashTap && f.zStepTicks === 0 && f.ki >= 0.25) {
      f.ki -= 0.25;
      f.zStepTicks = 10;
      const moveH = vAdd(vScale(rightBasis, inp.moveX || 1), vScale(fwdBasis, inp.moveZ || 0));
      f.zStepDir = vNorm(moveH, rightBasis);
      f.invulnTicks = Math.max(f.invulnTicks, 5);
      this._emit({ type: 'attack_whiff_vfx', kind: 'z_step', slot: f.slot, pos: { ...f.pos }, colorHex: def.auraHex });
    }

    if (f.zStepTicks > 0) {
      f.zStepTicks--;
      f.state = 'z_step';
      f.vel = vScale(f.zStepDir, PHYSICS.zStepBurstMps * speedMult);
      f.pos = vAdd(f.pos, vScale(f.vel, dt));
      f.animClip = 'DragonDash';
      return;
    }

    // Ground -> Superhuman Gravity Jump (single tap Space) vs Seamless Bukujutsu 6-DOF Ki Flight (hold >= 9f, double-tap Space, or Shift Dash)
    if (inp.ascend && f.isGrounded) {
      f.vel.y = PHYSICS.jumpImpulseMps;
      f.isGrounded = false;
      f.groundJumpActive = true;
      f.isFlying = false;
      f.animClip = 'Jump';
      this._emit({
        type: 'attack_whiff_vfx',
        kind: 'jump_launch',
        slot: f.slot,
        pos: { ...f.pos },
        colorHex: def.auraHex,
      });
    } else if (
      inp.dash ||
      (!f.isGrounded && f.groundJumpActive && (inp.ascendPressed || f.ascendHoldTicks >= 9)) ||
      (!f.isGrounded && inp.ascend && !f.groundJumpActive)
    ) {
      f.isFlying = true;
      f.groundJumpActive = false;
    }

    const wantDash = inp.dash && (f.ki > 0.08 || f.sparkingMode);
    const moveMag = Math.hypot(inp.moveX, inp.moveZ);

    if (wantDash) {
      // DRAGON DASH (`42 m/s` high-speed 3D aerial pursuit or 3D Free-Fly supersonic cruise!)
      if (f.state !== 'dragon_dash') {
        this._emit({
          type: 'dragon_dash_start',
          slot: f.slot,
          pos: { ...f.pos },
          colorHex: f.isAwakened ? def.awakenedAuraHex : def.auraHex,
        });
      }
      f.state = 'dragon_dash';
      f.isFlying = true;
      if (!isFreeExploring && !f.sparkingMode) {
        f.ki = Math.max(0, f.ki - 0.32 * (f.perks.dashKiCostMult || 1.0) * dt);
      }

      const defaultDashDir = inp.lockOn !== false ? dirToRival : fwdBasis;
      let dashDir = defaultDashDir;
      if (moveMag > 0.12 || inp.ascend || inp.dive) {
        dashDir = vNorm(
          vAdd(
            vAdd(vScale(fwdBasis, inp.moveZ !== 0 ? inp.moveZ : 1.0), vScale(rightBasis, inp.moveX * 0.85)),
            v3(0, (inp.ascend ? 0.72 : 0) - (inp.dive ? 0.78 : 0), 0)
          ),
          defaultDashDir
        );
      }
      const targetVel = vScale(dashDir, PHYSICS.dragonDashMps * speedMult);
      f.vel = vLerp(f.vel, targetVel, clamp(dt * 11.0, 0, 1));
      f.pitchTilt = clamp(-f.vel.y * 0.025, -0.75, 0.75);
      f.bankRoll = clamp(-inp.moveX * 0.45, -0.5, 0.5);
      f.animClip = 'DragonDash';
    } else if (f.isFlying) {
      // FREE 6-DOF KI FLIGHT (Hover, 3D Orbit Strafe, Ascend high into sky, Dive across valleys & water)
      f.state = moveMag > 0.1 || inp.ascend || inp.dive ? 'move' : 'idle';
      const cruise = PHYSICS.flightCruiseMps * speedMult;
      const desired = vAdd(
        vAdd(vScale(fwdBasis, inp.moveZ * cruise), vScale(rightBasis, inp.moveX * cruise)),
        v3(0, (inp.ascend ? PHYSICS.ascendMps * speedMult : 0) - (inp.dive ? PHYSICS.diveMps * speedMult : 0), 0)
      );
      f.vel = vLerp(f.vel, desired, clamp(dt * 9.5, 0, 1));
      f.pitchTilt = clamp(-inp.moveZ * 0.25 - (f.vel.y * 0.015), -0.55, 0.55);
      f.bankRoll = clamp(-inp.moveX * 0.32, -0.4, 0.4);
      if (f.kiPoseTicks > 0) f.animClip = f.kiPoseClip;
      else if (inp.ascend && f.vel.y > 6.0) f.animClip = 'Jump';
      else if (inp.dive && f.vel.y < -6.0) f.animClip = 'Fall';
      else f.animClip = moveMag > 0.15 ? 'FlyCruise' : 'Hover_Air';
    } else {
      // GROUNDED SPRINT / WALK WITH GRAVITY
      const sprint = PHYSICS.groundSprintMps * speedMult;
      const horizFwd = vNorm({ x: fwdBasis.x, y: 0, z: fwdBasis.z }, { x: 0, y: 0, z: -1 });
      const desiredH = vAdd(vScale(horizFwd, inp.moveZ * sprint), vScale(rightBasis, inp.moveX * sprint));
      f.vel.x = f.vel.x + (desiredH.x - f.vel.x) * clamp(dt * 12.0, 0, 1);
      f.vel.z = f.vel.z + (desiredH.z - f.vel.z) * clamp(dt * 12.0, 0, 1);
      const grav = f.vel.y < 0 ? PHYSICS.gravityGrounded * PHYSICS.fallGravityMult : PHYSICS.gravityGrounded;
      f.vel.y += grav * dt;
      f.pitchTilt *= 0.85;
      f.bankRoll *= 0.85;

      const hSpd = Math.hypot(f.vel.x, f.vel.z);
      f.state = hSpd > 0.5 ? 'move' : 'idle';
      if (f.kiPoseTicks > 0) f.animClip = f.kiPoseClip;
      else if (!f.isGrounded) f.animClip = f.vel.y >= 0 ? 'Jump' : 'Fall';
      else if (hSpd > 7.5) f.animClip = 'Run';
      else if (hSpd > 0.8) f.animClip = 'Walk';
      else f.animClip = 'Idle';
    }

    // Reset progressive combo/pursuit scaling when cleanly back in neutral movement
    if (f.hitstunTicks === 0 && (f.state === 'idle' || f.state === 'move')) {
      f.comboHitsTaken = 0;
      f.launchChainCount = 0;
    }

    f.pos = vAdd(f.pos, vScale(f.vel, dt));
  }

  _triggerUkemiRecovery(f, surfaceNormal = v3(0, 1, 0)) {
    f.hitstunTicks = 0;
    f.hitstunElapsedTicks = 0;
    f.ukemiBufferTicks = 0;
    f.wallSlamTicks = 0;
    f.skidTicks = 0;
    f.comboHitsTaken = 0;
    f.launchChainCount = 0;
    f.bouncedThisHitstun = false;
    f.hitstunClip = 'Hitstun';
    f.state = 'ukemi_tech';
    f.ukemiTicks = 14;
    f.invulnTicks = 14;
    f.animClip = 'Ukemi_Flip';
    f.isFlying = true;
    f.isGrounded = false;
    f.actionSeq++;
    // Nudge slightly away from wall normal so fighter never clips into boundary
    if (surfaceNormal && (surfaceNormal.x !== 0 || surfaceNormal.z !== 0)) {
      f.pos.x = clamp(f.pos.x + surfaceNormal.x * 0.4, -ARENA_HALF_SPAN, ARENA_HALF_SPAN);
      f.pos.z = clamp(f.pos.z + surfaceNormal.z * 0.4, -ARENA_HALF_SPAN, ARENA_HALF_SPAN);
    }
    f.vel = v3(-f.facingDir.x * 6, 8.5, -f.facingDir.z * 6);
    this._emit({
      type: 'ukemi_recovery',
      slot: f.slot,
      fighterId: f.fighterId,
      pos: { ...f.pos },
      surface: 'ground_or_wall',
    });
  }

  _executeZVanish(vanisher, target) {
    if (vanisher.ki >= 0.75) vanisher.ki -= 0.75;
    else vanisher.skillStocks = Math.max(0, vanisher.skillStocks - 1);

    const departPos = { ...vanisher.pos };
    const behind = vAdd(target.pos, vScale(target.facingDir, -2.2));
    const floorY = Math.max(sampleTerrainHeight(this.zoneId, behind.x, behind.z), getWaterLevel(this.zoneId));
    vanisher.pos = v3(
      clamp(behind.x, -ARENA_HALF_SPAN, ARENA_HALF_SPAN),
      clamp(Math.max(target.pos.y, floorY + 0.5), floorY, SKY_CEILING_Y),
      clamp(behind.z, -ARENA_HALF_SPAN, ARENA_HALF_SPAN)
    );
    vanisher.vel = v3(0, 0, 0);
    vanisher.facingDir = vNorm(vSub(target.pos, vanisher.pos), vanisher.facingDir);
    vanisher.yaw = Math.atan2(vanisher.facingDir.x, vanisher.facingDir.z);
    vanisher.hitstunTicks = 0;
    vanisher.hitstunElapsedTicks = 0;
    vanisher.ukemiBufferTicks = 0;
    vanisher.comboHitsTaken = 0;
    vanisher.launchChainCount = 0;
    vanisher.invulnTicks = 10;
    vanisher.vanishBufferTicks = 0;
    vanisher.vanishWindowTicks = 0;
    vanisher.vanishChainCount = (vanisher.vanishChainCount || 0) + 1;
    vanisher.isFlying = !vanisher.isGrounded;
    vanisher.state = 'z_vanish_strike';
    vanisher.actionTicks = 0;
    vanisher.actionTotalTicks = 18;
    vanisher.attackActiveHitDone = false;
    vanisher.animClip = 'ZVanish_Strike';
    vanisher.actionSeq++;

    // Reset target chain count slightly when hitstun starts fresh
    target.vanishWindowTicks = PHYSICS.counterVanishWindowFrames;

    this._emit({
      type: 'z_vanish',
      slot: vanisher.slot,
      targetSlot: target.slot,
      departPos,
      pos: { ...vanisher.pos },
      chain: vanisher.vanishChainCount,
      hitstopMs: 55,
    });
  }

  _detonateAoE(p, hitPos, alreadyHitVictim = false) {
    if (!p.aoeRadius || p.aoeRadius <= 0) return;
    const rockEvs = [];
    this.destruction.damageInRadius(hitPos, p.aoeRadius, Math.max(180, Math.round(p.damage * 1.65)), this.tick, rockEvs, p.ownerSlot);
    for (const ev of rockEvs) this._emit(ev);

    const target = this.fighters[1 - p.ownerSlot];
    if (!alreadyHitVictim && target && target.invulnTicks <= 0) {
      const chest = vAdd(target.pos, v3(0, 1.15, 0));
      const d = vDist(hitPos, chest);
      if (d <= p.aoeRadius + 1.0) {
        const falloff = clamp(1.0 - (d / (p.aoeRadius + 1.5)) * 0.45, 0.45, 1.0);
        const dmg = Math.round(p.damage * falloff);
        target.hp = Math.max(0, target.hp - dmg);
        target.lastDamagedAtTick = this.tick;
        const launch = vNorm(vSub(chest, hitPos), v3(0, 0.5, 1));
        target.vel = vAdd(vScale(launch, 28.0), v3(0, 7.0, 0));
        target.hitstunTicks = Math.max(target.hitstunTicks, 24);
        target.bouncedThisHitstun = false;
        target.state = 'hitstun';
        target.animClip = 'Hitstun';
        this._emit({
          type: 'ki_hit',
          attackerSlot: p.ownerSlot,
          victimSlot: target.slot,
          damage: dmg,
          pos: chest,
          colorHex: p.colorHex,
          hitstopMs: 42,
        });
      }
    }

    this._emit({
      type: 'special_exploded',
      slot: p.ownerSlot,
      kind: p.kind || 'special',
      pos: { ...hitPos },
      radius: p.aoeRadius,
      colorHex: p.colorHex,
      hitstopMs: 44,
    });
  }

  _stepKiProjectiles(dt, inputs) {
    const next = [];
    for (const p of this.kiProjectiles) {
      p.ageTicks++;
      const target = this.fighters[1 - p.ownerSlot];

      // Piccolo Hellzone Grenade hover-then-snap-converge phase!
      if (p.kind === 'hellzone_orb' && p.hoverTicks) {
        if (p.ageTicks < p.hoverTicks) {
          p.vel = vScale(p.vel, 0.90);
        } else if (p.ageTicks === p.hoverTicks) {
          const aimPt = p.convergeTargetPos
            ? p.convergeTargetPos
            : (target ? vAdd(target.pos, v3(0, 1.15, 0)) : vAdd(p.pos, v3(0, 0, -20)));
          const cDir = vNorm(vSub(aimPt, p.pos), v3(0, 0, -1));
          p.vel = vScale(cDir, p.convergeSpeed || 48.0);
        }
      } else if (p.homing !== false && target && p.ageTicks < 50) {
        // Subtle 3D homing curve when locked on (disabled in Free-Fly Free-Aim and sniper Death Beam!)
        const toT = vNorm(vSub(vAdd(target.pos, v3(0, 1.15, 0)), p.pos), vNorm(p.vel));
        const spd = vLen(p.vel);
        p.vel = vScale(vNorm(vLerp(vNorm(p.vel), toT, p.homingStrength || 0.09)), spd);
      }

      p.pos = vAdd(p.pos, vScale(p.vel, dt));

      // 1. 100% Shootable Destructible Environment check (rocks, arches, spires, Ajisa trees!)
      const rockEvs = [];
      const rockRes = this.destruction.damageAtPoint(
        p.pos,
        p.hitRadius || 1.15,
        p.damage,
        vNorm(p.vel, v3(0, 0.3, 1)),
        this.tick,
        rockEvs,
        p.ownerSlot
      );
      for (const ev of rockEvs) this._emit(ev);
      if (rockRes.hit) {
        if (p.aoeRadius > 0) this._detonateAoE(p, p.pos, false);
        continue;
      }

      // 2. Terrain / Water surface impact + scorched crater / splash event!
      const groundY = sampleTerrainHeight(this.zoneId, p.pos.x, p.pos.z);
      const waterY = getWaterLevel(this.zoneId);
      const floorY = Math.max(groundY, waterY);
      if (p.pos.y <= floorY) {
        const hitPos = v3(p.pos.x, floorY, p.pos.z);
        this._emit({
          type: 'terrain_impact',
          slot: p.ownerSlot,
          kind: p.kind || 'ki_orb',
          pos: hitPos,
          isWater: waterY > groundY + 0.05,
          radius: p.aoeRadius > 0 ? p.aoeRadius : 2.2,
          colorHex: p.colorHex,
        });
        if (p.aoeRadius > 0) this._detonateAoE(p, hitPos, false);
        continue;
      }

      // 3. Victim Active Ki Reflection & hit / guard deflection check
      if (target) {
        const chest = vAdd(target.pos, v3(0, 1.15, 0));
        const hitDist = (p.hitRadius || 1.05) + 0.65;
        const distToChest = vDist(p.pos, chest);
        const isReflectable = p.kind === 'ki_orb' || p.kind === 'hellzone_orb' || p.kind === 'spirit_sphere';

        if (
          (target.reflectTicks > 0 || target.state === 'ki_reflect') &&
          isReflectable &&
          (p.reflectCount || 0) < 3 &&
          distToChest <= hitDist + 0.9
        ) {
          const newTarget = this.fighters[p.ownerSlot];
          p.ownerSlot = target.slot;
          p.reflectCount = (p.reflectCount || 0) + 1;
          p.ageTicks = 0;
          p.hoverTicks = 0;
          const newChest = newTarget ? vAdd(newTarget.pos, v3(0, 1.15, 0)) : vAdd(p.pos, vScale(target.facingDir, 20.0));
          const newDir = vNorm(vSub(newChest, p.pos), target.facingDir);
          const newSpeed = Math.min(78.0, Math.max(20.0, vLen(p.vel) * 1.25));
          p.vel = vScale(newDir, newSpeed);
          this._emit({
            type: 'ki_reflected',
            slot: target.slot,
            targetSlot: 1 - target.slot,
            fighterId: target.fighterId,
            pos: { ...p.pos },
            dir: newDir,
            colorHex: p.colorHex,
            kind: p.kind,
            reflectCount: p.reflectCount,
            hitstopMs: 24,
          });
          next.push(p);
          continue;
        }

        if (target.invulnTicks <= 0 && distToChest <= hitDist) {
          // Sparking! Overdrive automatically deflects light ki_orb blasts!
          const sparkingAutoDeflect = target.sparkingMode && p.kind === 'ki_orb';
          const guarded = sparkingAutoDeflect || ((target.state === 'guard' || target.state === 'dragon_dash') && !(p.aoeRadius >= 8.0));
          if (guarded && !(p.pierceChip > 0)) {
            this._emit({
              type: 'ki_deflected',
              slot: target.slot,
              sparkingAutoDeflect,
              pos: { ...p.pos },
              colorHex: p.colorHex,
            });
          } else {
            const appliedDmg = guarded ? Math.round(p.damage * p.pierceChip) : p.damage;
            this._applyFighterDamage(target, appliedDmg);
            if (!guarded) {
              if (target.slot === 1 && this.bossConfig && p.aoeRadius > 0) {
                this._breakBossArmor(target);
              }
              target.comboHitsTaken++;
              target.hitstunTicks = Math.max(target.hitstunTicks, p.aoeRadius > 0 ? 22 : 9);
              target.hitstunElapsedTicks = 0;
              if (p.aoeRadius > 0) {
                target.vel = vAdd(vScale(vNorm(p.vel, v3(0, 0.3, 1)), 26.0), v3(0, 6.0, 0));
                target.bouncedThisHitstun = false;
                target.state = 'hitstun';
                target.animClip = 'Hitstun_Launch';
                target.hitstunClip = 'Hitstun_Launch';
              }
            }
            this._emit({
              type: 'ki_hit',
              attackerSlot: p.ownerSlot,
              victimSlot: target.slot,
              kind: p.kind || 'ki_orb',
              damage: appliedDmg,
              guarded,
              pos: { ...p.pos },
              colorHex: p.colorHex,
              hitstopMs: p.kind === 'death_beam' ? 28 : p.aoeRadius > 0 ? 44 : 22,
            });
            if (p.aoeRadius > 0) this._detonateAoE(p, p.pos, true);
          }
          continue;
        }
      }

      if (p.ageTicks < p.maxTicks) {
        next.push(p);
      }
    }
    this.kiProjectiles = next;
  }

  _resolveFighterSeparation() {
    const a = this.fighters[0];
    const b = this.fighters[1];
    // Preserve tight grappling contact during connected grab/throw
    if (
      a.state === 'thrown' ||
      b.state === 'thrown' ||
      a.state === 'throw_execute' ||
      b.state === 'throw_execute'
    ) {
      return;
    }
    const delta = vSub(b.pos, a.pos);
    const dist = vLen(delta);
    const minSep = 1.45;
    if (dist < minSep) {
      const n = dist > 1e-4 ? vScale(delta, 1.0 / dist) : v3(1, 0, 0);
      const push = (minSep - dist) * 0.5;
      a.pos = vSub(a.pos, vScale(n, push));
      b.pos = vAdd(b.pos, vScale(n, push));
    }
  }

  _applyFighterDamage(fighter, amount) {
    if (!fighter || amount <= 0) return;
    fighter.hp = Math.max(0, fighter.hp - amount);
    fighter.lastDamagedAtTick = this.tick;
    if (this.bench[fighter.slot]) {
      const maxRecov = Math.round(fighter.maxHp * 0.18);
      fighter.recoverableHp = Math.min(maxRecov, (fighter.recoverableHp || 0) + Math.round(amount * 0.35));
    }
  }

  _stepBenchAndAssists(dt) {
    // 1. Passive bench grey-HP recovery (up to +18% of maxHp) & tag/assist cooldown decay
    for (let slot = 0; slot < 2; slot++) {
      const b = this.bench[slot];
      if (!b) continue;
      b.tagCooldownTicks = Math.max(0, (b.tagCooldownTicks || 0) - 1);
      b.assistCooldownTicks = Math.max(0, (b.assistCooldownTicks || 0) - 1);
      if (b.hp > 0 && b.recoverableHp > 0 && b.hp < b.maxHp) {
        const regenMult = this.fighters[slot]?.perks?.benchRegenMult || 1.0;
        const heal = Math.min(b.recoverableHp, 18.0 * regenMult * dt, b.maxHp - b.hp);
        if (heal > 0) {
          b.hp = Math.min(b.maxHp, b.hp + heal);
          b.recoverableHp = Math.max(0, b.recoverableHp - heal);
        }
      }
    }

    // 2. Step 50-tick 2v2 Partner Cameo Assists
    if (this.activeAssists.length === 0) return;
    const remaining = [];
    for (const ast of this.activeAssists) {
      ast.ticksLeft--;
      const target = this.fighters[ast.targetSlot];
      if (!ast.hitDone && ast.ticksLeft === 26 && target) {
        ast.hitDone = true;
        const targetChest = vAdd(target.pos, v3(0, 1.15, 0));
        const dir = vNorm(vSub(targetChest, ast.pos), ast.dir || v3(0, 0, -1));
        this.kiProjectiles.push({
          id: `${this.tick}_${ast.slot}_ast`,
          ownerSlot: ast.slot,
          kind: 'assist_strike',
          pos: { ...ast.pos },
          vel: vScale(dir, 56.0),
          colorHex: ast.colorHex || '#38bdf8',
          damage: 65,
          hitRadius: 1.5,
          aoeRadius: 3.5,
          homing: true,
          homingStrength: 0.16,
          ageTicks: 0,
          maxTicks: 45,
        });
      }
      if (ast.ticksLeft > 0) {
        remaining.push(ast);
      }
    }
    this.activeAssists = remaining;
  }

  _performTagSwitch(slot, forcedOnKo = false) {
    const f = this.fighters[slot];
    const b = this.bench[slot];
    if (!f || !b) return false;
    const benchAlive = b.hp > 0 || b.hpStocks > 1;
    if (!benchAlive) return false;
    if (!forcedOnKo && b.tagCooldownTicks > 0) return false;

    const rival = this.fighters[1 - slot];
    const outFighterId = f.fighterId;
    const inFighterId = b.fighterId;
    const inDef = getFighterDef(inFighterId);

    // Swap active vitals <-> bench vitals cleanly
    const prevActive = {
      fighterId: f.fighterId,
      name: f.name,
      hp: Math.max(0, Math.round(f.hp)),
      maxHp: f.maxHp,
      hpStocks: forcedOnKo ? 0 : f.hpStocks,
      maxHpStocks: f.maxHpStocks,
      ki: f.ki,
      isAwakened: f.isAwakened,
      recoverableHp: forcedOnKo ? 0 : (f.recoverableHp || 0),
    };

    f.fighterId = inDef.id;
    f.name = inDef.name;
    f.hp = Math.max(1, Math.round(b.hp));
    f.maxHp = b.maxHp;
    f.hpStocks = Math.max(1, b.hpStocks);
    f.maxHpStocks = b.maxHpStocks;
    f.isAwakened = Boolean(b.isAwakened);
    f.recoverableHp = b.recoverableHp || 0;
    f.invulnTicks = forcedOnKo ? 28 : 14;
    f.hitstunTicks = 0;
    f.hitstunElapsedTicks = 0;
    f.wallSlamTicks = 0;
    f.skidTicks = 0;
    f.comboStep = 0;
    f.state = 'idle';
    f.animClip = 'DragonDash';
    f.actionSeq++;

    const cdMult = f.perks?.tagCooldownMult || 1.0;
    this.bench[slot] = {
      ...prevActive,
      tagCooldownTicks: forcedOnKo ? 240 : Math.round(240 * cdMult),
      assistCooldownTicks: Math.max(b.assistCooldownTicks || 0, 120),
    };

    let chaseAttack = false;
    if (!forcedOnKo && rival && (rival.hitstunTicks > 0 || vDist(f.pos, rival.pos) <= 18.0)) {
      chaseAttack = true;
      const toR = vNorm(vSub(rival.pos, f.pos), f.facingDir);
      f.vel = vScale(toR, 34.0);
      f.isFlying = true;
      f.state = 'dragon_dash';
    }

    this._emit({
      type: 'tag_switch',
      slot,
      inFighterId,
      outFighterId,
      chaseAttack,
      forcedOnKo,
      pos: { ...f.pos },
      hitstopMs: 36,
    });
    return true;
  }

  _triggerTagAssist(slot) {
    const f = this.fighters[slot];
    const b = this.bench[slot];
    const rival = this.fighters[1 - slot];
    if (!f || !b || !rival) return false;
    if (b.hp <= 0 && b.hpStocks <= 1) return false;
    if (b.assistCooldownTicks > 0) return false;
    // Paused / blocked while target is actively guarding in blockstun so assists cannot create cheap unblockable loops!
    if (rival.state === 'guard') return false;

    const partnerDef = getFighterDef(b.fighterId);
    const toRival = vNorm(vSub(rival.pos, f.pos), f.facingDir);
    const right = vNorm({ x: -toRival.z, y: 0, z: toRival.x }, v3(1, 0, 0));
    const flankPos = vAdd(f.pos, vAdd(vScale(right, 3.2), v3(0, 1.4, 0)));
    const cdMult = f.perks?.assistCooldownMult || 1.0;
    b.assistCooldownTicks = Math.round(420 * cdMult);

    this.activeAssists.push({
      slot,
      partnerId: b.fighterId,
      targetSlot: rival.slot,
      pos: flankPos,
      dir: toRival,
      ticksLeft: 50,
      hitDone: false,
      colorHex: partnerDef.beamHex,
    });

    this._emit({
      type: 'tag_assist',
      slot,
      partnerId: b.fighterId,
      pos: { ...flankPos },
      targetSlot: rival.slot,
      colorHex: partnerDef.beamHex,
    });
    return true;
  }

  _checkSuperPerceptionBeamDeflect() {
    if (this.beamClash.clash.active || this.beamClash.beams.length === 0) return;
    for (const b of this.beamClash.beams) {
      if (b.hasHitTarget) continue;
      const victim = this.fighters[1 - b.ownerSlot];
      if (!victim || victim.state !== 'super_perception' || victim.perceptionTicks <= 0) continue;
      const end = vAdd(b.origin, vScale(b.dir, Math.min(b.maxRange, b.length + 4.5)));
      const chest = v3(victim.pos.x, victim.pos.y + 1.1, victim.pos.z);
      const hit = pointToSegmentDistance(chest, b.origin, end);
      if (hit.distance <= b.radius + 1.8) {
        b.hasHitTarget = true;
        b.tickAge = b.maxTicks;
        victim.perceptionTicks = 0;
        victim.state = 'idle';
        victim.invulnTicks = 18;
        victim.ki = Math.min(victim.maxKi, victim.ki + 0.8);
        this._emit({
          type: 'super_perception',
          slot: victim.slot,
          attackerSlot: b.ownerSlot,
          fighterId: victim.fighterId,
          kind: 'beam_deflect',
          pos: { ...victim.pos },
          beamName: b.beamName,
          hitstopMs: 65,
        });
      }
    }
  }

  _triggerNamekCataclysm(causeSlot = -1) {
    if (this.cataclysmActive) return;
    if (this.zoneId !== 'namek' && this.zoneId !== 'dying_namek') return;
    this.cataclysmActive = true;
    this.zoneId = 'dying_namek';
    this._hazardCooldownTicks = 30;
    this._emit({
      type: 'planet_cataclysm',
      zoneId: 'dying_namek',
      causeSlot,
      hitstopMs: 65,
    });
  }

  _stepCataclysmHazards(dt) {
    this._hazardCooldownTicks = Math.max(0, this._hazardCooldownTicks - 1);
    if (this._hazardCooldownTicks <= 0 && this.hazards.length < 3 && !this.freeRoam) {
      this._hazardCooldownTicks = 110;
      const anchor = this.fighters[this.rng() < 0.55 ? 0 : 1];
      const ang = this.rng() * Math.PI * 2;
      const dist = 3.5 + this.rng() * 14.0;
      const hx = clamp(anchor.pos.x + Math.cos(ang) * dist, -150, 150);
      const hz = clamp(anchor.pos.z + Math.sin(ang) * dist, -150, 150);
      const hy = Math.max(sampleTerrainHeight(this.zoneId, hx, hz), getWaterLevel(this.zoneId));
      const kind = this.rng() < 0.55 ? 'lava_geyser' : 'lightning_strike';
      const radius = kind === 'lava_geyser' ? 4.2 : 3.6;
      const haz = {
        id: `haz_${this._nextHazardId++}`,
        kind,
        pos: v3(+hx.toFixed(2), +hy.toFixed(2), +hz.toFixed(2)),
        radius,
        warnTicks: 45,
        activeTicks: 24,
        hitSlots: [],
      };
      this.hazards.push(haz);
      this._emit({
        type: 'hazard_warn',
        id: haz.id,
        kind: haz.kind,
        pos: { ...haz.pos },
        radius: haz.radius,
        warnTicks: haz.warnTicks,
      });
    }

    const nextHaz = [];
    for (const h of this.hazards) {
      if (h.warnTicks > 0) {
        h.warnTicks--;
        if (h.warnTicks === 0) {
          this._emit({
            type: 'hazard_erupt',
            id: h.id,
            kind: h.kind,
            pos: { ...h.pos },
            radius: h.radius,
          });
        }
        nextHaz.push(h);
        continue;
      }
      if (h.activeTicks > 0) {
        h.activeTicks--;
        for (const f of this.fighters) {
          if (f.invulnTicks > 0 || h.hitSlots.includes(f.slot)) continue;
          const dx = f.pos.x - h.pos.x;
          const dz = f.pos.z - h.pos.z;
          const maxAlt = h.kind === 'lava_geyser' ? h.pos.y + 18.0 : SKY_CEILING_Y;
          if (Math.hypot(dx, dz) <= h.radius + 0.85 && f.pos.y <= maxAlt) {
            h.hitSlots.push(f.slot);
            const guarded = f.state === 'guard';
            const dmg = guarded ? 30 : 75;
            this._applyFighterDamage(f, dmg);
            if (!guarded) {
              f.vel = v3(dx * 1.4, 16.0, dz * 1.4);
              f.hitstunTicks = 18;
              f.state = 'hitstun';
              f.animClip = 'Hitstun_Launch';
              f.isFlying = true;
            }
            this._emit({
              type: 'hazard_hit',
              id: h.id,
              kind: h.kind,
              victimSlot: f.slot,
              damage: dmg,
              pos: { ...f.pos },
              hitstopMs: 36,
            });
          }
        }
        if (h.activeTicks > 0) nextHaz.push(h);
      }
    }
    this.hazards = nextHaz;
  }

  _breakBossArmor(boss) {
    if (!this.bossConfig || this.bossArmorHitsLeft <= 0) return;
    this.bossArmorHitsLeft = 0;
    this.bossArmorRegenTicks = 300;
    this._emit({
      type: 'boss_armor_broken',
      slot: boss.slot,
      fighterId: boss.fighterId,
      pos: { ...boss.pos },
      hitstopMs: 42,
    });
  }

  _triggerBossPhase2() {
    if (!this.bossConfig || !this.bossConfig.twoPhase || this.bossPhase >= 2) return;
    const boss = this.fighters[1];
    if (!boss) return;
    this.bossPhase = 2;
    boss.isAwakened = true;
    boss.ki = boss.maxKi;
    boss.invulnTicks = 36;
    boss.state = 'transform';
    boss.awakeningTicks = 36;
    boss.animClip = 'Transform_Awaken';
    boss.actionSeq++;
    this.bossArmorHitsLeft = (this.bossConfig.superArmorHits || 2) + 1;
    this.bossUnblockableCooldown = 90;

    const didCellRegen = Boolean(this.bossConfig.cellRegen || boss.fighterId === 'cell');
    if (didCellRegen) {
      boss.hp = Math.min(boss.maxHp, boss.hp + 220);
    }
    if ((this.bossConfig.triggerCataclysm || this.zoneId === 'namek') && this.zoneId === 'namek') {
      this._triggerNamekCataclysm(1);
    }
    this._emit({
      type: 'boss_phase_2',
      slot: 1,
      fighterId: boss.fighterId,
      name: this.bossConfig.name || boss.name,
      cellRegen: didCellRegen,
      pos: { ...boss.pos },
      hitstopMs: 70,
    });
  }

  _stepBossBehavior(dt) {
    const boss = this.fighters[1];
    const player = this.fighters[0];
    if (!boss || !player || this.matchOver) return;

    // Regenerate poise super-armor after break cooldown
    if (this.bossArmorHitsLeft <= 0 && (this.bossConfig.superArmorHits || 0) > 0) {
      if (this.bossArmorRegenTicks > 0) {
        this.bossArmorRegenTicks--;
      } else {
        this.bossArmorHitsLeft = this.bossConfig.superArmorHits + (this.bossPhase >= 2 ? 1 : 0);
      }
    }

    // Single-stock Phase 2 fallback trigger at <= 50% HP
    if (
      this.bossConfig.twoPhase &&
      this.bossPhase === 1 &&
      boss.maxHpStocks === 1 &&
      boss.hp > 0 &&
      boss.hp <= boss.maxHp * 0.5
    ) {
      this._triggerBossPhase2();
    }

    // Phase 2 50f telegraphed unblockable energy burst
    if (this.bossPhase >= 2) {
      if (this.bossUnblockableTicks > 0) {
        this.bossUnblockableTicks--;
        if (this.bossUnblockableTicks === 0) {
          const d = vDist(boss.pos, player.pos);
          if (d <= 9.5 && player.invulnTicks <= 0) {
            if (player.state === 'super_perception' && player.perceptionTicks > 0) {
              player.perceptionTicks = 0;
              player.state = 'idle';
              player.invulnTicks = 16;
              this._breakBossArmor(boss);
              this._emit({
                type: 'super_perception',
                slot: player.slot,
                attackerSlot: 1,
                fighterId: player.fighterId,
                kind: 'unblockable_parry',
                pos: { ...player.pos },
                hitstopMs: 65,
              });
            } else {
              this._applyFighterDamage(player, 130);
              const away = vNorm(vSub(player.pos, boss.pos), v3(0, 0.3, 1));
              player.vel = vAdd(vScale(away, 32.0), v3(0, 9.0, 0));
              player.hitstunTicks = 30;
              player.state = 'hitstun';
              player.animClip = 'Hitstun_Launch';
              player.isFlying = true;
            }
          }
          this._emit({
            type: 'unblockable_burst',
            slot: 1,
            fighterId: boss.fighterId,
            pos: { ...boss.pos },
            radius: 9.5,
            hitstopMs: 56,
          });
        }
      } else {
        this.bossUnblockableCooldown = Math.max(0, this.bossUnblockableCooldown - 1);
        if (
          this.bossUnblockableCooldown <= 0 &&
          (boss.state === 'idle' || boss.state === 'move') &&
          vDist(boss.pos, player.pos) <= 22.0
        ) {
          this.bossUnblockableTicks = 50;
          this.bossUnblockableCooldown = 340;
          this._emit({
            type: 'unblockable_telegraph',
            slot: 1,
            fighterId: boss.fighterId,
            ticks: 50,
            pos: { ...boss.pos },
            radius: 9.5,
          });
        }
      }
    }
  }

  _checkWinCondition() {
    // 1. Check Multi-Stock Break, Boss Phase 2 Trigger, and 2v2 Forced Tag-In BEFORE finalizing KO!
    for (const f of this.fighters) {
      if (f.hp <= 0) {
        if (f.hpStocks > 1) {
          f.hpStocks--;
          f.hp = f.maxHp;
          f.recoverableHp = 0;
          f.invulnTicks = 24;
          f.hitstunTicks = 0;
          f.wallSlamTicks = 0;
          f.skidTicks = 0;
          f.state = 'idle';
          f.vel = v3(0, 6.0, 0);
          this._emit({
            type: 'stock_break',
            slot: f.slot,
            fighterId: f.fighterId,
            stocksLeft: f.hpStocks,
            pos: { ...f.pos },
            hitstopMs: 68,
          });
          if (
            f.slot === 1 &&
            this.bossConfig?.twoPhase &&
            this.bossPhase === 1 &&
            f.hpStocks <= (this.bossConfig.phase2TriggerStocks ?? 1)
          ) {
            this._triggerBossPhase2();
          }
        } else if (this.bench[f.slot] && (this.bench[f.slot].hp > 0 || this.bench[f.slot].hpStocks > 1)) {
          // Active fighter's last stock depleted, but 2v2 bench partner is alive -> forced tag-in!
          this._performTagSwitch(f.slot, true);
        }
      }
    }

    if (this.fighters[0].hp <= 0 || this.fighters[1].hp <= 0) {
      this.matchOver = true;
      this.koTicks = 0;
      this.winnerSlot = this.fighters[0].hp > this.fighters[1].hp ? 0 : 1;
      const loser = this.fighters[1 - this.winnerSlot];
      const winner = this.fighters[this.winnerSlot];
      const floorY = Math.max(
        sampleTerrainHeight(this.zoneId, loser.pos.x, loser.pos.z),
        getWaterLevel(this.zoneId)
      );
      loser.state = 'ko';
      loser.animClip = loser.pos.y <= floorY + 0.15 ? 'KO_Sprawl' : 'Hitstun_Launch';
      // Ensure a dramatic KO knockback tumble even if finishing blow was a jab or Ki orb
      if (vLen(loser.vel) < 8.0) {
        const away = vNorm(vSub(loser.pos, winner.pos), { x: 0, y: 0, z: 1 });
        loser.vel = vAdd(vScale(away, 14.0), v3(0, 4.5, 0));
      }
      winner.state = 'victory';
      winner.animClip = 'Victory';
      this.beamClash.clash.active = false;
      this.meleeClash.reset();
      this.telemetry.clipsPlayed.add('Victory');
      this._emit({ type: 'match_over', winnerSlot: this.winnerSlot });
    }
  }

  /**
   * Forces a dramatic mid-air Beam Clash bookmark state (`?scene=beam_clash`) deterministically!
   */
  setupBeamClashScenario(altitudeY = 48.0) {
    this.beamClash.reset();
    this.meleeClash.reset();
    const f0 = this.fighters[0];
    const f1 = this.fighters[1];
    f0.pos = v3(-16, altitudeY, 10);
    f1.pos = v3(16, altitudeY + 2.5, -10);
    f0.prevPos = { ...f0.pos };
    f1.prevPos = { ...f1.pos };
    f0.vel = v3(0, 0, 0);
    f1.vel = v3(0, 0, 0);
    f0.isFlying = true;
    f1.isFlying = true;
    f0.isAwakened = true;
    f1.isAwakened = true;
    f0.ki = 4.2;
    f1.ki = 4.2;
    f0.facingDir = vNorm(vSub(f1.pos, f0.pos));
    f1.facingDir = vNorm(vSub(f0.pos, f1.pos));
    f0.yaw = Math.atan2(f0.facingDir.x, f0.facingDir.z);
    f1.yaw = Math.atan2(f1.facingDir.x, f1.facingDir.z);

    const d0 = getFighterDef(f0.fighterId);
    const d1 = getFighterDef(f1.fighterId);
    this.beamClash.spawnBeam(f0, f1.pos, d0.awakenedBeamHex, d0.awakenedBeamName);
    this.beamClash.spawnBeam(f1, f0.pos, d1.awakenedBeamHex, d1.awakenedBeamName);
    // Advance 6 ticks so the two opposing beams lock mid-air into an active clash
    for (let k = 0; k < 8; k++) {
      const evs = [];
      this.beamClash.step(this.fighters, [createEmptyInput(), createEmptyInput()], this.destruction, this.tick + k, 1 / 60, evs);
      for (const e of evs) this._emit(e);
    }
    this.beamClash.clash.remainingTicks = 360; // 6 full seconds of interactive mid-air Beam Clash!
    this.beamClash.clash.maxTicks = 360;
    this.beamClash.clash.balance01 = 0.5;
  }

  exportSnapshot() {
    return {
      tick: this.tick,
      zoneId: this.zoneId,
      matchOver: this.matchOver,
      winnerSlot: this.winnerSlot,
      cataclysmActive: this.cataclysmActive,
      bossPhase: this.bossPhase,
      hitstopTicks: this.hitstopTicks,
      bench: this.bench.map((b) =>
        b
          ? {
              fighterId: b.fighterId,
              name: b.name,
              hp: Math.round(b.hp),
              maxHp: b.maxHp,
              hpStocks: b.hpStocks,
              maxHpStocks: b.maxHpStocks,
              ki: +b.ki.toFixed(3),
              isAwakened: b.isAwakened,
              tagCooldownTicks: b.tagCooldownTicks,
              assistCooldownTicks: b.assistCooldownTicks,
              recoverableHp: Math.round(b.recoverableHp || 0),
            }
          : null
      ),
      hazards: this.hazards.map((h) => ({
        id: h.id,
        kind: h.kind,
        pos: { ...h.pos },
        radius: h.radius,
        warnTicks: h.warnTicks,
        activeTicks: h.activeTicks,
      })),
      activeAssists: this.activeAssists.map((a) => ({
        slot: a.slot,
        partnerId: a.partnerId,
        targetSlot: a.targetSlot,
        pos: { ...a.pos },
        ticksLeft: a.ticksLeft,
        colorHex: a.colorHex,
      })),
      fighters: this.fighters.map((f) => ({
        slot: f.slot,
        fighterId: f.fighterId,
        hp: f.hp,
        maxHp: f.maxHp,
        hpStocks: f.hpStocks,
        maxHpStocks: f.maxHpStocks,
        recoverableHp: Math.round(f.recoverableHp || 0),
        ki: +f.ki.toFixed(3),
        skillStocks: f.skillStocks,
        sparkingMode: f.sparkingMode,
        sparkingChargeTicks: f.sparkingChargeTicks,
        isAwakened: f.isAwakened,
        isFlying: f.isFlying,
        isGrounded: f.isGrounded,
        state: f.state,
        animClip: f.animClip,
        actionSeq: f.actionSeq,
        pos: { x: +f.pos.x.toFixed(3), y: +f.pos.y.toFixed(3), z: +f.pos.z.toFixed(3) },
        vel: { x: +f.vel.x.toFixed(3), y: +f.vel.y.toFixed(3), z: +f.vel.z.toFixed(3) },
        yaw: +f.yaw.toFixed(4),
        hitstunTicks: f.hitstunTicks,
        comboHitsTaken: f.comboHitsTaken,
        launchChainCount: f.launchChainCount,
        pursuitWindowTicks: f.pursuitWindowTicks,
        pursuitTicks: f.pursuitTicks,
        swayTicks: f.swayTicks,
        perceptionTicks: f.perceptionTicks,
        reflectTicks: f.reflectTicks,
        wallSlamTicks: f.wallSlamTicks,
        skidTicks: f.skidTicks,
        ukemiTicks: f.ukemiTicks,
      })),
      clash: {
        active: this.beamClash.clash.active,
        balance01: +this.beamClash.clash.balance01.toFixed(4),
        remainingTicks: this.beamClash.clash.remainingTicks,
        point3D: { ...this.beamClash.clash.point3D },
      },
      meleeClash: {
        active: this.meleeClash.clash.active,
        balance01: +this.meleeClash.clash.balance01.toFixed(4),
        remainingTicks: this.meleeClash.clash.remainingTicks,
        maxTicks: this.meleeClash.clash.maxTicks,
        point3D: { ...this.meleeClash.clash.point3D },
        axisAtoB: { ...this.meleeClash.clash.axisAtoB },
        winnerSlot: this.meleeClash.clash.winnerSlot,
      },
      formations: this.destruction.exportState(),
    };
  }

  applyAuthoritativeSnapshot(snap, blendAlpha = 0.55) {
    if (!snap || !Array.isArray(snap.fighters)) return;
    this.tick = snap.tick ?? this.tick;
    if (snap.zoneId) this.zoneId = snap.zoneId;
    this.matchOver = Boolean(snap.matchOver);
    this.winnerSlot = snap.winnerSlot ?? -1;
    if (snap.cataclysmActive != null) this.cataclysmActive = Boolean(snap.cataclysmActive);
    if (snap.bossPhase != null) this.bossPhase = snap.bossPhase;
    if (snap.hitstopTicks != null) this.hitstopTicks = snap.hitstopTicks;
    if (Array.isArray(snap.bench)) {
      this.bench = snap.bench.map((b) => (b ? { ...b } : null));
    }
    if (Array.isArray(snap.hazards)) {
      this.hazards = snap.hazards.map((h) => ({ ...h, pos: { ...h.pos }, hitSlots: [] }));
    }
    if (Array.isArray(snap.activeAssists)) {
      this.activeAssists = snap.activeAssists.map((a) => ({ ...a, pos: { ...a.pos } }));
    }
    for (const sf of snap.fighters) {
      const f = this.fighters[sf.slot];
      if (!f) continue;
      if (sf.fighterId) f.fighterId = sf.fighterId;
      f.hp = sf.hp;
      if (sf.maxHp != null) f.maxHp = sf.maxHp;
      if (sf.hpStocks != null) f.hpStocks = sf.hpStocks;
      if (sf.maxHpStocks != null) f.maxHpStocks = sf.maxHpStocks;
      if (sf.recoverableHp != null) f.recoverableHp = sf.recoverableHp;
      f.ki = sf.ki;
      f.skillStocks = sf.skillStocks;
      f.sparkingMode = sf.sparkingMode;
      if (sf.sparkingChargeTicks != null) f.sparkingChargeTicks = sf.sparkingChargeTicks;
      f.isAwakened = sf.isAwakened;
      f.isFlying = sf.isFlying;
      f.isGrounded = sf.isGrounded;
      f.state = sf.state;
      f.animClip = sf.animClip;
      if (Number.isFinite(sf.actionSeq)) f.actionSeq = sf.actionSeq;
      f.pos = vLerp(f.pos, sf.pos, blendAlpha);
      f.vel = { ...sf.vel };
      f.yaw = sf.yaw;
      f.hitstunTicks = sf.hitstunTicks;
      if (sf.comboHitsTaken != null) f.comboHitsTaken = sf.comboHitsTaken;
      if (sf.launchChainCount != null) f.launchChainCount = sf.launchChainCount;
      if (sf.pursuitWindowTicks != null) f.pursuitWindowTicks = sf.pursuitWindowTicks;
      if (sf.pursuitTicks != null) f.pursuitTicks = sf.pursuitTicks;
      if (sf.swayTicks != null) f.swayTicks = sf.swayTicks;
      if (sf.perceptionTicks != null) f.perceptionTicks = sf.perceptionTicks;
      if (sf.reflectTicks != null) f.reflectTicks = sf.reflectTicks;
      if (sf.wallSlamTicks != null) f.wallSlamTicks = sf.wallSlamTicks;
      if (sf.skidTicks != null) f.skidTicks = sf.skidTicks;
      if (sf.ukemiTicks != null) f.ukemiTicks = sf.ukemiTicks;
    }
    if (snap.clash) {
      this.beamClash.clash.active = Boolean(snap.clash.active);
      this.beamClash.clash.balance01 = snap.clash.balance01;
      this.beamClash.clash.remainingTicks = snap.clash.remainingTicks;
      if (snap.clash.point3D) this.beamClash.clash.point3D = { ...snap.clash.point3D };
    }
    if (snap.meleeClash) {
      this.meleeClash.clash.active = Boolean(snap.meleeClash.active);
      this.meleeClash.clash.balance01 = snap.meleeClash.balance01 ?? 0.5;
      this.meleeClash.clash.remainingTicks = snap.meleeClash.remainingTicks ?? 0;
      if (snap.meleeClash.maxTicks != null) this.meleeClash.clash.maxTicks = snap.meleeClash.maxTicks;
      if (snap.meleeClash.point3D) this.meleeClash.clash.point3D = { ...snap.meleeClash.point3D };
      if (snap.meleeClash.axisAtoB) this.meleeClash.clash.axisAtoB = { ...snap.meleeClash.axisAtoB };
      if (snap.meleeClash.winnerSlot != null) this.meleeClash.clash.winnerSlot = snap.meleeClash.winnerSlot;
      if (this.meleeClash.clash.active) this.beamClash.clash.active = false;
    }
    if (snap.formations) {
      this.destruction.applyState(snap.formations);
    }
  }
}
