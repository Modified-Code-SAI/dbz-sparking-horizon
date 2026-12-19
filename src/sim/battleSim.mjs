/**
 * Pure Deterministic 60 Hz 3D Dragon Ball Z Battleground Simulation Core.
 * Zero DOM / Zero Three.js dependencies so `node --test` and online lockstep/sync
 * execute bit-identically across server, headless QA, and browser clients.
 */

import {
  ARENA_HALF_SPAN,
  SKY_CEILING_Y,
  v3,
  vAdd,
  vSub,
  vScale,
  vDot,
  vLen,
  vDist,
  vNorm,
  vLerp,
  clamp,
  isFiniteVec3,
  sampleTerrainHeight,
  getWaterLevel,
  pointToSegmentDistance,
  segmentToSegmentDistance,
} from './math3d.mjs';
import { createSeededRng } from './prng.mjs';
import { getFighterDef, getFighterTransformTier } from './fightersData.mjs';
import { DestructibleFormationSystem } from './destruction.mjs';
import { BeamClashSystem, BEAM_EXTEND_SPEED_MPS, BEAM_CLASH_DURATION_TICKS } from './beamClash.mjs';
import { MeleeClashSystem } from './meleeClash.mjs';
import { MatchRulesController } from './matchRules.mjs';
import { TeamBattleManager } from './teamBattle.mjs';
import {
  DefensiveParryBuffer,
  FINISHER_DIRS,
  canAffordZVanish,
  spendZVanishCost,
  resolveFinisherDir,
  computeDirectionalFinisherOutcome,
  startZBurstFlank,
  stepZBurstFlank,
  tryTagComboSwitchCancel,
} from './combatCounters.mjs';
import { StageHazardSystem, getAerialChaseHalfSpan } from './stageHazards.mjs';
import { DragonBallStakesSystem } from './dragonBallStakes.mjs';
import { RaidBossSystem, getRaidBossDef } from './raidBoss.mjs';
import {
  MAX_SKILL_STOCKS,
  initSparkingFighterFields,
  getEffectiveTierMultipliers,
  stepSparkingTimers,
  stepSparkingOvercharge,
  tryAscendTransformTier,
  tryExecuteRevengeCounter,
  tryExecuteDragonHomingChase,
  evaluateDramaticFinish,
} from './sparkingEconomy.mjs';
import { createBanterDirector, evaluateBanterEvent, triggerIntroBanter } from '../modes/banterSystem.mjs';

function makeStatefulSimRng(seed = 4201) {
  let a = (Number(seed) >>> 0) || 1;
  const fn = () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  fn.getState = () => a;
  fn.setState = (v) => { a = v | 0; };
  return fn;
}

export const PHYSICS = {
  fixedHz: 60,
  gravityGrounded: -28.0,
  fallGravityMult: 1.5,
  groundSprintMps: 12.5,
  jumpImpulseMps: 14.5,
  flightCruiseMps: 21.0,
  dragonDashMps: 42.0,
  ascendMps: 18.5,
  diveMps: 20.5,
  zStepBurstMps: 26.5,
  zVanishWindowFrames: 9,
  counterVanishWindowFrames: 7,
  knockbackLaunchMps: 34.0,
  meleeHomingRangeM: 9.5,
  freeFlyMeleeHomingRangeM: 7.5,
  heavyHomingRangeM: 11.5,
  meleeBufferFrames: 11, // 183 ms @ 60 Hz deterministic LMB input buffer
  superCastShockwaveRadiusM: 4.2,
  superCastHyperArmorTicks: 12,
  groundBounceThresholdMps: -13.5,
  groundBounceRestitution: 0.44,
  hitstunGravityMps2: -11.5,
  hurtboxFairnessScale: 0.82,
  airBrakeRate: 15.0,
  waterBuoyancyLift: 14.0,
  waterSurfaceDrag: 0.965,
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
    tagSwitchSlot: -1, // -1 = none, 0..2 = switch to team member slot
    zBurstPressed: false, // 1.0 Ki curved Z-Burst Dash flank maneuver
    finisherDir: 0, // 0 neutral knockback, 1 Up-Launcher, -1 Meteor Down-Slam, 2 Forward Gut-Stun
    perceptionHold: false, // Just-Guard / Super Perception counter-stance
    lockOn: true,
    cameraYaw: 0,
    cameraPitch: 0,
    freeRoam: false,
  };
}

function rushClipForStep(step) {
  if (step <= 1) return 'Attack_Jab';
  if (step === 2) return 'Rush_2_Cross';
  if (step === 3) return 'Rush_3_Kick';
  if (step === 4) return 'Rush_4_KneeBarrage';
  return 'Attack_Heavy';
}

function createFighterState(slot, fighterId, startPos, facingDir, perks = {}, extra = {}) {
  const def = getFighterDef(fighterId);
  const f = {
    slot,
    fighterId: def.id,
    name: def.name,
    maxHp: def.maxHp,
    hp: def.maxHp,
    ki: 2.5, // 0..5.0 Ki bars (starts combat-ready!)
    maxKi: 5.0,
    sparkingMode: false,
    sparkingTicks: 0,
    skillStocks: 2, // 0..5 skill counts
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
    state: 'idle', // idle | move | dragon_dash | z_step | attack_rush | attack_heavy | special_cast | guard | ki_charge | beam_charge | beam_fire | beam_clash | transform | hitstun | ko | victory
    animClip: 'Hover_Air',
    actionSeq: 0,
    kiHandToggle: 0,
    kiPoseTicks: 0,
    kiPoseClip: 'Ki_Blast_R',
    comboStep: 0, // 0..5
    comboWindowTicks: 0,
    actionTicks: 0,
    actionTotalTicks: 0,
    attackActiveHitDone: false,
    heavyChargeTicks: 0,
    heavyDir: 'neutral', // neutral | up | down
    finisherDir: 0, // 0 neutral, 1 up, -1 down, 2 forward gut-stun
    zStepTicks: 0,
    zStepDir: v3(1, 0, 0),
    zBurstTicks: 0,
    zBurstSide: 1,
    vanishBufferTicks: 0,
    vanishWindowTicks: 0, // Counter-Vanish window when hit by a Vanish strike!
    vanishChainCount: 0,
    vanishChainDecayTicks: 0,
    meleeBufferTicks: 0, // 11-tick (183 ms) deterministic LMB rush/cancel buffer
    meleeBufferFinisherDir: 0,
    superArmorTicks: 0, // 12-tick light hyper-armor during beam_charge / special_cast startup
    prevLockOn: true,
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
    reflectTicks: 0,
    grabTicks: 0,
    grabTechWindowTicks: 0,
    grabTargetSlot: -1,
    skidTicks: 0,
    wallSlamTicks: 0,
    wallSlamNormal: null,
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
      vanishWindowBonus: perks.vanishWindowBonus || 0,
      baseDamageBonus: perks.baseDamageBonus || 0,
      speedBonus: perks.speedBonus || 0,
      guardChipReduction: perks.guardChipReduction || 0,
      passiveHpRegen: perks.passiveHpRegen || 0,
      startKiBonus: perks.startKiBonus || 0,
      maxHpBonus: perks.maxHpBonus || 0,
      clashBonus: perks.clashBonus || 0,
    },
    altCostume: perks.altCostume ? 1 : 0,
  };
  return initSparkingFighterFields(f, {
    teamIndex: extra.teamIndex != null ? extra.teamIndex : (slot === 0 ? 0 : 1),
    isBoss: Boolean(extra.isBoss),
  });
}

export class DBZBattleSimulation {
  constructor({
    zoneId = 'wasteland',
    mode = 'pvp_1v1',
    fighter0 = 'goku',
    fighter1 = 'vegeta',
    fighter2 = null,
    team0 = null,
    team1 = null,
    alt0 = null,
    alt1 = null,
    alt2 = null,
    seed = 4201,
    perks0 = {},
    perks1 = {},
    perks2 = {},
    raidBossId = null,
    rules = {},
  } = {}) {
    this.zoneId = zoneId;
    this.mode = (mode === 'coop_raid' || rules?.mode === 'coop_raid') ? 'coop_raid' : mode;
    this.seed = seed;
    this.rng = makeStatefulSimRng(seed);
    this.tick = 0;
    this.matchOver = false;
    this.introStagingActive = false;
    this.winnerSlot = -1;
    this.winnerTeam = -1;
    this.koTicks = 0;
    this.lastFinisherKind = 'melee';
    this.dramaticFinish = null;
    this._coopClashChallengerSlot = 0;
    this._cpuState = [{}, {}, {}];
    this.events = [];
    this.kiProjectiles = [];
    this.playerLockOn = true;
    this.freeRoam = false;
    this.destruction = new DestructibleFormationSystem(zoneId, seed);
    this.beamClash = new BeamClashSystem();
    this.meleeClash = new MeleeClashSystem();
    this.matchRules = new MatchRulesController(rules);
    this.teamBattle = new TeamBattleManager(team0 || [fighter0], team1 || [fighter1]);
    this.parryBuffer = new DefensiveParryBuffer(this.mode === 'coop_raid' ? 3 : 2);
    this.stageHazards = new StageHazardSystem(zoneId, seed);
    this.dragonBalls = new DragonBallStakesSystem(zoneId, seed);
    this.raidBoss = new RaidBossSystem();
    this.banter = createBanterDirector({ fighter0, fighter1, zoneId, raidBossId: raidBossId || rules?.raidBossId || null });

    this.telemetry = {};
    this.fighters = [null, null];
    this.reset({ zoneId, mode: this.mode, fighter0, fighter1, fighter2, team0, team1, alt0, alt1, alt2, seed, perks0, perks1, perks2, raidBossId, rules });
  }

  reset({
    zoneId = this.zoneId,
    mode = this.mode || 'pvp_1v1',
    fighter0 = this.fighters[0]?.fighterId || 'goku',
    fighter1 = this.fighters[1]?.fighterId || 'vegeta',
    fighter2 = this.fighters[2]?.fighterId || null,
    team0 = null,
    team1 = null,
    alt0 = null,
    alt1 = null,
    alt2 = null,
    seed = this.seed,
    perks0 = this.fighters[0]?.perks || {},
    perks1 = this.fighters[1]?.perks || {},
    perks2 = this.fighters[2]?.perks || {},
    raidBossId = null,
    rules = this.matchRules?.rules || {},
  } = {}) {
    this.zoneId = zoneId;
    const isCoopRaid = mode === 'coop_raid' || rules?.mode === 'coop_raid';
    this.mode = isCoopRaid ? 'coop_raid' : ((Array.isArray(team0) && team0.length > 1) || (Array.isArray(team1) && team1.length > 1) ? 'pvp_3v3' : mode || 'pvp_1v1');
    this.seed = seed;
    this.rng = makeStatefulSimRng(seed);
    this.tick = 0;
    this.matchOver = false;
    this.introStagingActive = false;
    this.winnerSlot = -1;
    this.winnerTeam = -1;
    this.koTicks = 0;
    this.lastFinisherKind = 'melee';
    this.dramaticFinish = null;
    this._coopClashChallengerSlot = 0;
    this._cpuState = isCoopRaid ? [{}, {}, {}] : [{}, {}];
    this.events = [];
    this.kiProjectiles = [];
    this.destruction.reset(zoneId, seed);
    this.beamClash.reset();
    this.meleeClash.reset();
    this.matchRules.reset(rules);
    this.parryBuffer.reset(isCoopRaid ? 3 : 2);
    this.stageHazards.reset(zoneId, seed);
    this.dragonBalls.reset(zoneId, seed);
    this.raidBoss.reset();

    const resolvedTeam0 = Array.isArray(team0) && team0.length ? team0 : [fighter0];
    const resolvedTeam1 = Array.isArray(team1) && team1.length ? team1 : [fighter1];
    this.teamBattle.reset(resolvedTeam0, resolvedTeam1);
    const active0 = this.teamBattle.getActiveEntry(0);
    const active1 = this.teamBattle.getActiveEntry(1);

    // Properly propagate altCostume from team entry, explicit alt0/alt1, or perks!
    const resolvedAlt0 = active0.altCostume ? 1 : (alt0 != null ? (alt0 ? 1 : 0) : (perks0?.altCostume ? 1 : 0));
    const resolvedAlt1 = active1.altCostume ? 1 : (alt1 != null ? (alt1 ? 1 : 0) : (perks1?.altCostume ? 1 : 0));
    active0.altCostume = resolvedAlt0;
    active1.altCostume = resolvedAlt1;

    const isRingArena = zoneId === 'tournament' || zoneId === 'cell_games';
    const hoverAdd = isRingArena || zoneId === 'time_chamber' ? 0.5 : 5.5;
    const resolvedBossId = raidBossId || rules?.raidBossId || (isCoopRaid ? 'super_perfect_cell_raid' : null);

    let maxStartY = 0;
    if (isCoopRaid) {
      const bossDef = getRaidBossDef(resolvedBossId || 'super_perfect_cell_raid');
      const bossFighterId = fighter2 || bossDef?.fighterId || 'cell';
      const resolvedAlt2 = alt2 != null ? (alt2 ? 1 : 0) : (perks2?.altCostume ? 1 : 0);
      const y0 = Math.max(sampleTerrainHeight(zoneId, -9, 11), getWaterLevel(zoneId)) + hoverAdd;
      const y1 = Math.max(sampleTerrainHeight(zoneId, 9, 11), getWaterLevel(zoneId)) + hoverAdd;
      const y2 = Math.max(sampleTerrainHeight(zoneId, 0, -12), getWaterLevel(zoneId)) + hoverAdd + (isRingArena ? 0 : 1.5);
      const p0 = v3(-9, y0, 11);
      const p1 = v3(9, y1, 11);
      const p2 = v3(0, y2, -12);
      const f0 = createFighterState(0, active0.fighterId, p0, vSub(p2, p0), { ...perks0, altCostume: resolvedAlt0 }, { teamIndex: 0, isBoss: false });
      const f1 = createFighterState(1, active1.fighterId, p1, vSub(p2, p1), { ...perks1, altCostume: resolvedAlt1 }, { teamIndex: 0, isBoss: false });
      const f2 = createFighterState(2, bossFighterId, p2, vSub(v3(0, y0, 11), p2), { ...perks2, altCostume: resolvedAlt2 }, { teamIndex: 1, isBoss: true });
      for (const ff of [f0, f1, f2]) {
        if (ff.perks.maxHpBonus > 0) { ff.maxHp += ff.perks.maxHpBonus; ff.hp = ff.maxHp; }
        if (ff.perks.startKiBonus > 0) ff.ki = Math.min(ff.maxKi, ff.ki + ff.perks.startKiBonus);
        if (isRingArena) {
          ff.isFlying = false; ff.isGrounded = true; ff.pos.y = sampleTerrainHeight(zoneId, ff.pos.x, ff.pos.z); ff.prevPos = { ...ff.pos }; ff.animClip = 'Idle';
        }
      }
      this.fighters = [f0, f1, f2];
      this.raidBoss.activate(this, resolvedBossId || 'super_perfect_cell_raid', { slot: 2, hpScale: 1.35, nameOverride: rules?.raidBossName || null });
      maxStartY = Math.max(y0, y1, y2);
      this.banter = createBanterDirector({ fighter0: f0.fighterId, fighter1: f2.fighterId, zoneId, raidBossId: this.raidBoss.bossId });
    } else {
      const spawnOffsetZ = isRingArena ? 10 : 12;
      const spawnOffsetX = isRingArena ? 6 : 8;
      const y0 = Math.max(sampleTerrainHeight(zoneId, -spawnOffsetX, spawnOffsetZ), getWaterLevel(zoneId)) + hoverAdd;
      const y1 = Math.max(sampleTerrainHeight(zoneId, spawnOffsetX, -spawnOffsetZ), getWaterLevel(zoneId)) + hoverAdd + (isRingArena ? 0 : 1.0);
      const p0 = v3(-spawnOffsetX, y0, spawnOffsetZ);
      const p1 = v3(spawnOffsetX, y1, -spawnOffsetZ);
      const f0 = createFighterState(0, active0.fighterId, p0, vSub(p1, p0), { ...perks0, altCostume: resolvedAlt0 }, { teamIndex: 0, isBoss: false });
      const f1 = createFighterState(1, active1.fighterId, p1, vSub(p0, p1), { ...perks1, altCostume: resolvedAlt1 }, { teamIndex: 1, isBoss: Boolean(resolvedBossId) });
      if (f0.perks.maxHpBonus > 0) { f0.maxHp += f0.perks.maxHpBonus; f0.hp = f0.maxHp; active0.maxHp = f0.maxHp; active0.hp = f0.hp; }
      if (f1.perks.maxHpBonus > 0) { f1.maxHp += f1.perks.maxHpBonus; f1.hp = f1.maxHp; active1.maxHp = f1.maxHp; active1.hp = f1.hp; }
      if (f0.perks.startKiBonus > 0) f0.ki = Math.min(f0.maxKi, f0.ki + f0.perks.startKiBonus);
      if (f1.perks.startKiBonus > 0) f1.ki = Math.min(f1.maxKi, f1.ki + f1.perks.startKiBonus);
      if (isRingArena) {
        f0.isFlying = false; f0.isGrounded = true; f0.pos.y = sampleTerrainHeight(zoneId, p0.x, p0.z); f0.prevPos = { ...f0.pos }; f0.animClip = 'Idle';
        f1.isFlying = false; f1.isGrounded = true; f1.pos.y = sampleTerrainHeight(zoneId, p1.x, p1.z); f1.prevPos = { ...f1.pos }; f1.animClip = 'Idle';
      }
      this.fighters = [f0, f1];
      if (resolvedBossId) {
        this.raidBoss.activate(this, resolvedBossId, { slot: 1, nameOverride: rules?.raidBossName || null });
      }
      maxStartY = Math.max(y0, y1);
      this.banter = createBanterDirector({ fighter0: f0.fighterId, fighter1: f1.fighterId, zoneId, raidBossId: this.raidBoss.bossId });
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
      reflectCount: 0,
      throwCount: 0,
      revengeCounterCount: 0,
      wallSlamCount: 0,
      ukemiCount: 0,
      rocksShattered: 0,
      transformationsCount: 0,
      maxAltitudeReached: maxStartY,
      waterWakesCount: 0,
      superParryCount: 0,
      zBurstCount: 0,
      directionalFinisherCount: 0,
      tagComboCount: 0,
      dragonBallPickupCount: 0,
      shenronSurgeCount: 0,
      bossPhaseShiftCount: 0,
      bossStaggerBreakCount: 0,
      banterCount: 0,
      sparkingIgniteCount: 0,
      transformTierUpCount: 0,
      dragonHomingChaseCount: 0,
      dramaticFinishCount: 0,
      cellJrSwarmCount: 0,
      solarKamehamehaClashCount: 0,
      tileShatterCount: 0,
      buildingCollapseCount: 0,
      nanDetected: false,
    };
  }

  _emit(ev) {
    this.events.push(ev);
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
      ev.type === 'super_perception_parry' ||
      ev.type === 'directional_finisher' ||
      ev.type === 'boss_phase_shift' ||
      ev.type === 'boss_stagger_break' ||
      ev.type === 'stage_scorched_crater' ||
      ev.type === 'shenron_surge' ||
      ev.type === 'sparking_ignite' ||
      ev.type === 'transform_tier_up' ||
      ev.type === 'dramatic_finish_start' ||
      ev.type === 'cell_jr_swarm' ||
      ev.type === 'solar_kamehameha_clash' ||
      ev.type === 'tile_shatter' ||
      ev.type === 'building_collapse'
    ) {
      this.telemetry.hitImpactCount++;
      this.telemetry.audioEventsCount++;
    } else if (
      ev.type === 'attack_whiff_vfx' ||
      ev.type === 'ki_blast_fired' ||
      ev.type === 'special_fired' ||
      ev.type === 'beam_fired' ||
      ev.type === 'z_vanish' ||
      ev.type === 'z_burst_flank' ||
      ev.type === 'tag_combo_switch' ||
      ev.type === 'super_saiyan_transform' ||
      ev.type === 'dragon_dash_start' ||
      ev.type === 'dragon_pursuit_start' ||
      ev.type === 'dragon_homing_chase' ||
      ev.type === 'melee_clash_started' ||
      ev.type === 'melee_clash_exchange' ||
      ev.type === 'sonic_sway_evade' ||
      ev.type === 'ki_reflected' ||
      ev.type === 'grab_connected' ||
      ev.type === 'grab_teched' ||
      ev.type === 'terrain_skid' ||
      ev.type === 'ukemi_recovery' ||
      ev.type === 'formation_damaged' ||
      ev.type === 'terrain_impact' ||
      ev.type === 'hazard_lava_geyser' ||
      ev.type === 'hazard_rockslide' ||
      ev.type === 'hazard_gravity_pulse' ||
      ev.type === 'hazard_spire_shockwave' ||
      ev.type === 'hazard_conduit_surge' ||
      ev.type === 'dragon_ball_pickup'
    ) {
      this.telemetry.whiffVfxCount++;
      this.telemetry.audioEventsCount++;
    } else if (ev.type === 'water_wake' || ev.type === 'footstep' || ev.type === 'banter_trigger') {
      this.telemetry.audioEventsCount++;
    }

    if (ev.type === 'z_vanish') this.telemetry.vanishCount++;
    if (ev.type === 'beam_clash_started') this.telemetry.beamClashCount++;
    if (ev.type === 'melee_clash_started') this.telemetry.meleeClashCount++;
    if (ev.type === 'dragon_pursuit_start') this.telemetry.pursuitCount++;
    if (ev.type === 'sonic_sway_evade') this.telemetry.swayCount++;
    if (ev.type === 'ki_reflected') this.telemetry.reflectCount++;
    if (ev.type === 'throw_launched') this.telemetry.throwCount++;
    if (ev.type === 'revenge_counter') this.telemetry.revengeCounterCount++;
    if (ev.type === 'wall_slam') this.telemetry.wallSlamCount++;
    if (ev.type === 'ukemi_recovery') this.telemetry.ukemiCount++;
    if (ev.type === 'formation_shattered') this.telemetry.rocksShattered++;
    if (ev.type === 'super_saiyan_transform') this.telemetry.transformationsCount++;
    if (ev.type === 'water_wake') this.telemetry.waterWakesCount++;
    if (ev.type === 'super_perception_parry') this.telemetry.superParryCount++;
    if (ev.type === 'z_burst_flank') this.telemetry.zBurstCount++;
    if (ev.type === 'directional_finisher') this.telemetry.directionalFinisherCount++;
    if (ev.type === 'tag_combo_switch') this.telemetry.tagComboCount++;
    if (ev.type === 'dragon_ball_pickup') this.telemetry.dragonBallPickupCount++;
    if (ev.type === 'shenron_surge') this.telemetry.shenronSurgeCount++;
    if (ev.type === 'boss_phase_shift') this.telemetry.bossPhaseShiftCount++;
    if (ev.type === 'boss_stagger_break') this.telemetry.bossStaggerBreakCount++;
    if (ev.type === 'banter_trigger') this.telemetry.banterCount++;
    if (ev.type === 'sparking_ignite') this.telemetry.sparkingIgniteCount++;
    if (ev.type === 'transform_tier_up') this.telemetry.transformTierUpCount++;
    if (ev.type === 'dragon_homing_chase') this.telemetry.dragonHomingChaseCount++;
    if (ev.type === 'dramatic_finish_start') this.telemetry.dramaticFinishCount++;
    if (ev.type === 'cell_jr_swarm') this.telemetry.cellJrSwarmCount++;
    if (ev.type === 'solar_kamehameha_clash') this.telemetry.solarKamehamehaClashCount++;
    if (ev.type === 'tile_shatter') this.telemetry.tileShatterCount++;
    if (ev.type === 'building_collapse') this.telemetry.buildingCollapseCount++;
  }

  setIntroStaging(active) {
    this.introStagingActive = Boolean(active);
    if (this.introStagingActive) {
      for (const f of this.fighters) {
        if (!f) continue;
        f.vel = v3(0, 0, 0);
        f.state = 'idle';
        f.animClip = f.isGrounded ? 'Idle' : 'Hover_Air';
        f.meleeBufferTicks = 0;
      }
    }
    return this.introStagingActive;
  }

  triggerIntroBanter() {
    const ev = triggerIntroBanter(this.banter, this);
    if (ev) this._emit(ev);
    return ev;
  }

  _applySuperCastProtection(f, kind, colorHex) {
    f.superArmorTicks = PHYSICS.superCastHyperArmorTicks;
    f.meleeBufferTicks = 0;
    f.zStepTicks = 0;
    const pushedSlots = [];
    for (const h of this._getHostiles(f)) {
      if (!h || h.hp <= 0 || h.state === 'ko' || h.invulnTicks > 0) continue;
      if (h.state === 'beam_clash' || h.state === 'melee_clash' || h.state === 'transform') continue;
      const d = vDist(f.pos, h.pos);
      if (d <= PHYSICS.superCastShockwaveRadiusM) {
        const pushDir = vNorm(vSub(h.pos, f.pos), f.facingDir);
        if (!this.raidBoss.hasSuperArmor(h.slot)) {
          if (h.state === 'guard' || h.state === 'super_perception') {
            h.vel = vAdd(vScale(pushDir, 12.0), v3(0, 1.5, 0));
          } else {
            h.vel = vAdd(vScale(pushDir, 18.5), v3(0, 3.2, 0));
            h.hitstunTicks = Math.max(h.hitstunTicks, 10);
            h.hitstunElapsedTicks = 0;
            h.bouncedThisHitstun = false;
            h.state = 'hitstun';
            h.hitstunClip = 'Hitstun';
            h.animClip = 'Hitstun';
          }
        }
        pushedSlots.push(h.slot);
      }
    }
    this._emit({
      type: 'ki_pressure_wave',
      slot: f.slot,
      kind,
      radius: PHYSICS.superCastShockwaveRadiusM,
      pushedSlots,
      pos: v3(f.pos.x, f.pos.y + 1.15, f.pos.z),
      colorHex,
    });
  }

  _getHostiles(f) {
    if (!f) return [];
    if (this.fighters.length === 2) {
      const r = this.fighters[1 - f.slot];
      return r ? [r] : [];
    }
    const alive = this.fighters.filter((o) => o && o.slot !== f.slot && o.teamIndex !== f.teamIndex && o.hp > 0 && o.state !== 'ko');
    if (alive.length) return alive;
    return this.fighters.filter((o) => o && o.slot !== f.slot && o.teamIndex !== f.teamIndex);
  }

  _getPrimaryRival(f) {
    if (!f) return this.fighters[1] || this.fighters[0];
    if (this.fighters.length === 2) return this.fighters[1 - f.slot];
    const hostiles = this._getHostiles(f);
    if (!hostiles.length) return this.fighters[0];
    let best = hostiles[0];
    let bestD = vDist(f.pos, best.pos);
    for (let i = 1; i < hostiles.length; i++) {
      const d = vDist(f.pos, hostiles[i].pos);
      if (d < bestD) { best = hostiles[i]; bestD = d; }
    }
    return best;
  }

  /**
   * Deterministic internal Raid Boss input generator used in `coop_raid` when a caller
   * (such as 2-input `RollbackController`) passes only `[p1Input, p2Input]`.
   */
  _computeDefaultCoopBossInput(boss) {
    const inp = createEmptyInput();
    if (!boss || boss.hp <= 0 || boss.state === 'ko' || this.matchOver) return inp;
    if (this.raidBoss?.isBossSlot?.(boss.slot) && this.raidBoss.staggeredTicks > 0) return inp;
    const target = this._getPrimaryRival(boss);
    if (!target) return inp;
    const dist = vDist(boss.pos, target.pos);
    const orbitSign = Math.sin(this.tick * 0.02 + 2.4) >= 0 ? 1 : -1;

    if (this.beamClash.clash.active) {
      if (this.rng() < 0.075) inp.clashMash = true;
      if (this.rng() < 0.022 && boss.ki >= 0.45) inp.clashSurge = true;
      return inp;
    }
    if (this.raidBoss.telegraphKind !== 'none') {
      inp.moveZ = this.raidBoss.telegraphKind === 'cyan' ? (dist < 10 ? -0.45 : 0) : (dist > 5.0 ? 0.45 : 0);
      return inp;
    }
    if (this.raidBoss.pendingReleaseKind === 'cyan') {
      this.raidBoss.consumePendingRelease();
      if (boss.ki < 1.6) boss.ki = 1.6;
      if (boss.beamCooldownTicks === 0) { inp.beamPressed = true; return inp; }
    } else if (this.raidBoss.pendingReleaseKind === 'red') {
      if (dist > 8.0 && boss.ki >= 1.5 && boss.beamCooldownTicks === 0) {
        this.raidBoss.consumePendingRelease();
        inp.beamPressed = true;
        return inp;
      }
      if (dist <= 8.5) { inp.heavyHold = true; inp.heavyRelease = true; inp.finisherDir = -1; return inp; }
      inp.dash = true; inp.moveZ = 1.0; return inp;
    } else if (this.raidBoss.pendingReleaseKind === 'gold') {
      this.raidBoss.consumePendingRelease();
      if (dist > 7.0 && boss.ki >= 1.0) inp.zBurstPressed = true;
      else inp.attackPressed = true;
      return inp;
    }

    if (boss.pos.y < target.pos.y - 2.2) inp.ascend = true;
    else if (boss.pos.y > target.pos.y + 2.6) inp.dive = true;
    inp.moveX = orbitSign * 0.45;
    if (dist > 14.0) {
      inp.moveZ = 1.0;
      if (this.tick % 12 === 0 && boss.ki >= 1.8 && boss.beamCooldownTicks === 0 && this.rng() < 0.16) inp.beamPressed = true;
      else if (this.tick % 12 === 0 && boss.ki >= 1.2 && boss.specialCooldownTicks === 0 && this.rng() < 0.22) inp.specialPressed = true;
      else if (boss.ki > 0.8) inp.dash = true;
    } else if (dist > 4.2) {
      inp.moveZ = 1.0;
      if (this.tick % 10 === 0 && boss.ki >= 0.4 && this.rng() < 0.28) inp.kiBlastTap = true;
    } else if (this.tick % 8 === 0) {
      if (this.rng() < 0.65) inp.attackPressed = true;
      else { inp.heavyHold = true; inp.heavyRelease = true; }
    }
    return inp;
  }

  _stepCoopBeams(inputs, dt) {
    const boss = this.fighters[2];
    if (!boss) return;

    if (this.beamClash.clash.active) {
      const cSlot = this._coopClashChallengerSlot === 1 ? 1 : 0;
      const challenger = this.fighters[cSlot];
      const ally = this.fighters[1 - cSlot];
      const inC = inputs[cSlot] || createEmptyInput();
      const inA = inputs[1 - cSlot] || createEmptyInput();
      const inBoss = inputs[2] || createEmptyInput();
      // Co-Op Beam Clash Assist: both allied players' mashes & surges combine against the Raid Boss!
      const combinedIn = {
        ...inC,
        clashMash: Boolean(
          inC.clashMash || inC.attackPressed || inC.ascendPressed ||
          inA.clashMash || inA.attackPressed || inA.ascendPressed
        ),
        clashSurge: Boolean(inC.clashSurge || inA.clashSurge),
      };
      const clashEvs = [];
      const savedSlots = [challenger.slot, boss.slot];
      // Temporarily map beams ownerSlot for BeamClashSystem 0 vs 1 contract
      for (const b of this.beamClash.beams) {
        if (b.ownerSlot === cSlot) b._origSlot = cSlot;
        else if (b.ownerSlot === 2) b._origSlot = 2;
        b.ownerSlot = b._origSlot === 2 ? 1 : 0;
      }
      challenger.slot = 0;
      boss.slot = 1;
      this.beamClash.step([challenger, boss], [combinedIn, inBoss], this.destruction, this.tick, dt, clashEvs);
      challenger.slot = savedSlots[0];
      boss.slot = savedSlots[1];
      for (const b of this.beamClash.beams) {
        if (b._origSlot != null) { b.ownerSlot = b._origSlot; delete b._origSlot; }
      }
      for (const ev of clashEvs) {
        if (ev.winnerSlot != null) ev.winnerSlot = ev.winnerSlot === 0 ? cSlot : 2;
        if (ev.loserSlot != null) ev.loserSlot = ev.loserSlot === 0 ? cSlot : 2;
        if (ev.slot != null) ev.slot = ev.slot === 0 ? cSlot : 2;
        if (ev.type === 'beam_clash_resolved') this.lastFinisherKind = 'beam_clash';
        this._emit(ev);
      }
      return;
    }

    // Advance all active beams
    for (const b of this.beamClash.beams) {
      b.tickAge++;
      b.length = Math.min(b.maxRange, b.length + BEAM_EXTEND_SPEED_MPS * dt);
      const owner = this.fighters[b.ownerSlot];
      if (owner) b.origin = v3(owner.pos.x, owner.pos.y + 1.18, owner.pos.z);
    }

    // Check Boss beam vs any Player beam -> trigger Co-Op Beam Clash!
    const bossBeam = this.beamClash.beams.find((b) => b.ownerSlot === 2);
    const playerBeam = this.beamClash.beams.find((b) => b.ownerSlot === 0 || b.ownerSlot === 1);
    if (bossBeam && playerBeam) {
      const endP = vAdd(playerBeam.origin, vScale(playerBeam.dir, playerBeam.length));
      const endB = vAdd(bossBeam.origin, vScale(bossBeam.dir, bossBeam.length));
      const opposingDot = vDot(playerBeam.dir, bossBeam.dir);
      const seg = segmentToSegmentDistance(playerBeam.origin, endP, bossBeam.origin, endB);
      if (opposingDot < -0.25 && seg.distance <= 5.5) {
        const cSlot = playerBeam.ownerSlot;
        this._coopClashChallengerSlot = cSlot;
        const challenger = this.fighters[cSlot];
        const cl = this.beamClash.clash;
        cl.active = true;
        cl.originA = { ...playerBeam.origin };
        cl.originB = { ...bossBeam.origin };
        cl.axisAtoB = vNorm(vSub(bossBeam.origin, playerBeam.origin), { x: 0, y: 0, z: 1 });
        cl.balance01 = 0.5;
        cl.point3D = vLerp(playerBeam.origin, bossBeam.origin, 0.5);
        cl.remainingTicks = BEAM_CLASH_DURATION_TICKS;
        cl.mashPowerA = 0; cl.mashPowerB = 0; cl.surgeCooldownA = 0; cl.surgeCooldownB = 0;
        cl.beamHexA = playerBeam.beamHex; cl.beamHexB = bossBeam.beamHex; cl.winnerSlot = -1;
        this.beamClash.beams = [playerBeam, bossBeam];
        for (const f of [challenger, boss]) {
          f.state = 'beam_clash'; f.animClip = 'Beam_Fire'; f.vel = v3(0, 0, 0); f.meleeBufferTicks = 0;
        }
        this._emit({ type: 'beam_clash_started', challengerSlot: cSlot, bossSlot: 2, pos: { ...cl.point3D }, altitudeY: +cl.point3D.y.toFixed(1), hitstopMs: 65 });
        if (boss.fighterId === 'cell') {
          this._emit({ type: 'solar_kamehameha_clash', bossId: this.raidBoss.bossId || 'super_perfect_cell_raid', slot: 2, challengerSlot: cSlot, stage: 'clash_active', pos: { ...cl.point3D }, beamHex: bossBeam.beamHex, hitstopMs: 68, tick: this.tick });
        }
        return;
      }
    }

    // Uncontested beams in Co-Op Raid: strictly hostile-only damage (zero friendly fire!)
    const surviving = [];
    for (const b of this.beamClash.beams) {
      const rockEvs = [];
      this.destruction.damageAlongRay(b.origin, b.dir, b.length, b.radius, this.tick, rockEvs, b.ownerSlot);
      for (const re of rockEvs) this._emit(re);
      const owner = this.fighters[b.ownerSlot];
      const targets = owner ? this._getHostiles(owner) : [];
      const end = vAdd(b.origin, vScale(b.dir, b.length));
      for (const victim of targets) {
        if (!victim || b.hasHitTarget || victim.invulnTicks > 0 || victim.hp <= 0) continue;
        const chest = v3(victim.pos.x, victim.pos.y + 1.1, victim.pos.z);
        const hit = pointToSegmentDistance(chest, b.origin, end);
        if (hit.distance <= b.radius + 1.15) {
          if (this.parryBuffer.canDeflectBeam(victim.slot, victim, b)) {
            b.hasHitTarget = true; b.tickAge = b.maxTicks;
            const pEv = this.parryBuffer.consumeParry(victim.slot, victim, owner, 'beam_deflect');
            if (pEv) { pEv.beamHex = b.beamHex; pEv.beamName = b.beamName; this._emit(pEv); }
            if (this.raidBoss.isBossSlot(b.ownerSlot)) {
              const stEvs = []; this.raidBoss.applyStaggerDamage(this, 120, stEvs, victim.slot);
              for (const se of stEvs) this._emit(se);
            }
            break;
          }
          b.hasHitTarget = true;
          const guardPierced = victim.state === 'guard' && Boolean(b.piercesGuard);
          const guarded = victim.state === 'guard' && !b.piercesGuard;
          const bossMult = this.raidBoss.getIncomingDamageMultiplier(victim.slot);
          const rawDmg = Math.round(195 * b.power * bossMult);
          const dmg = guarded ? Math.round(rawDmg * 0.32) : rawDmg;
          victim.hp = Math.max(0, victim.hp - dmg);
          victim.lastDamagedAtTick = this.tick;
          this.lastFinisherKind = 'beam';
          if (this.raidBoss.isBossSlot(victim.slot)) {
            const stEvs = []; this.raidBoss.applyStaggerDamage(this, 110, stEvs, b.ownerSlot);
            for (const se of stEvs) this._emit(se);
          }
          if (!guarded && !this.raidBoss.hasSuperArmor(victim.slot)) {
            victim.vel = vAdd(vScale(b.dir, 34.0), v3(0, 5.5, 0));
            victim.hitstunTicks = 32; victim.bouncedThisHitstun = false;
            victim.state = 'hitstun'; victim.animClip = 'Hitstun';
          }
          this._emit({ type: 'beam_hit', attackerSlot: b.ownerSlot, victimSlot: victim.slot, damage: dmg, guarded, guardPierced, pos: chest, beamHex: b.beamHex, hitstopMs: guarded ? 32 : 62 });
          break;
        }
      }
      if (b.tickAge < b.maxTicks) surviving.push(b);
    }
    this.beamClash.beams = surviving;
  }

  step(arg0 = [createEmptyInput(), createEmptyInput()], arg1 = 1 / 60, arg2 = null, arg3 = null) {
    this.events = [];

    // Pre-Match Cinema Intro Staging Pause: freezes match timer, damage, hitstun, cooldowns & bot aggression
    // while keeping fighters cleanly grounded/hovering in intro stance facing their rival!
    if (this.introStagingActive) {
      for (const f of this.fighters) {
        if (!f) continue;
        f.prevPos = { ...f.pos };
        f.vel = v3(0, 0, 0);
        f.pitchTilt = 0;
        f.bankRoll = 0;
        const rival = this._getPrimaryRival(f);
        if (rival && rival !== f) {
          const toR = vNorm(vSub(rival.pos, f.pos), f.facingDir);
          f.facingDir = toR;
          f.yaw = Math.atan2(toR.x, toR.z);
        }
        f.state = 'idle';
        f.animClip = f.isGrounded ? 'Idle' : 'Hover_Air';
        this.telemetry.clipsPlayed.add(f.animClip);
      }
      return this.events;
    }

    this.tick++;

    let inputsBySlot;
    let dt = 1 / 60;
    if (typeof arg0 === 'number') {
      dt = arg0;
      if (Array.isArray(arg1)) {
        inputsBySlot = arg1;
      } else {
        inputsBySlot = [arg1 || createEmptyInput(), arg2 || createEmptyInput()];
        if (arg3) inputsBySlot.push(arg3);
      }
    } else {
      inputsBySlot = Array.isArray(arg0) ? arg0 : [createEmptyInput(), createEmptyInput()];
      dt = typeof arg1 === 'number' ? arg1 : 1 / 60;
    }

    const in0 = inputsBySlot[0] || createEmptyInput();
    const in1 = inputsBySlot[1] || createEmptyInput();
    const inputs = [in0, in1];
    if (this.fighters.length >= 3) {
      inputs.push(inputsBySlot[2] || this._computeDefaultCoopBossInput(this.fighters[2]));
    }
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

        const isWinner = this.mode === 'coop_raid'
          ? (f.teamIndex === this.winnerTeam && f.hp > 0)
          : (f.slot === this.winnerSlot);

        if (isWinner) {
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

    // 1. If Beam Clash is active, BeamClashSystem owns clashing fighters' struggle ticks (mutually exclusive with Melee Clash)
    if (this.beamClash.clash.active) {
      if (this.meleeClash.clash.active) this.meleeClash.reset();
      if (this.mode === 'coop_raid') {
        this._stepCoopBeams(inputs, dt);
      } else {
        const clashEvents = [];
        this.beamClash.step(this.fighters, inputs, this.destruction, this.tick, dt, clashEvents);
        for (const ev of clashEvents) {
          if (ev.type === 'beam_clash_resolved') this.lastFinisherKind = 'beam_clash';
          this._emit(ev);
        }
      }
      for (const f of this.fighters) {
        this.telemetry.clipsPlayed.add(f.animClip);
      }
      this._checkWinCondition();
      this.matchRules.observeEvents(this, this.events);
      return this.events;
    }

    // 1b. If Melee Clash is active, MeleeClashSystem owns both fighters' tug-of-war ticks (2-fighter modes)
    if (this.meleeClash.clash.active && this.mode !== 'coop_raid') {
      const mClashEvents = [];
      this.meleeClash.step(this.fighters, inputs, this.destruction, this.tick, dt, mClashEvents, this.matchOver);
      for (const ev of mClashEvents) this._emit(ev);
      for (const f of this.fighters) {
        this.telemetry.clipsPlayed.add(f.animClip);
      }
      this._checkWinCondition();
      if (this.matchOver && this.meleeClash.clash.active) this.meleeClash.reset();
      this.matchRules.observeEvents(this, this.events);
      return this.events;
    }

    // 1c. Defensive Parry / Super Perception buffers + Team Tag-Combo Switch Cancel & bench regen
    for (let s = 0; s < this.fighters.length; s++) {
      this.parryBuffer.stepSlot(s, this.fighters[s], inputs[s], dt);
    }

    if (this.mode !== 'coop_raid') {
      this.teamBattle.tick(this, dt);
      for (let s = 0; s < 2; s++) {
        const reqSlot = inputs[s]?.tagSwitchSlot;
        if (reqSlot !== undefined && reqSlot >= 0) {
          const comboSwitched = tryTagComboSwitchCancel(this, s, reqSlot, this.events);
          if (comboSwitched) {
            this.telemetry.tagComboCount++;
            this.telemetry.whiffVfxCount++;
            this.telemetry.audioEventsCount++;
          } else if (this.teamBattle.canTagSwitch(this, s, reqSlot)) {
            this.teamBattle.executeTagSwitch(this, s, reqSlot, this.events, false);
          }
        }
      }
    }

    // 2. Step each fighter's combat state, 6-DOF flight, Ki, Multi-Tier Transform & Z-Vanish
    for (let i = 0; i < this.fighters.length; i++) {
      const f = this.fighters[i];
      if (!f) continue;
      if (this.mode === 'coop_raid' && (f.hp <= 0 || f.state === 'ko')) {
        f.state = 'ko';
        f.animClip = 'KO_Sprawl';
        f.vel = vScale(f.vel, 0.85);
        continue;
      }
      const rival = this._getPrimaryRival(f);
      const rivalInp = inputs[rival?.slot ?? 1] || createEmptyInput();
      this._stepFighter(f, rival, inputs[i], rivalInp, dt);
    }

    // 3. Step homing Ki Blasts, Super Perception Beam Deflection & Beam Clash system
    this._stepKiProjectiles(dt, inputs);

    if (this.mode === 'coop_raid') {
      this._stepCoopBeams(inputs, dt);
    } else {
      // Super Perception Ki-Beam Deflection before beam impact
      if (!this.beamClash.clash.active && this.beamClash.beams.length > 0) {
        for (const b of this.beamClash.beams) {
          if (b.hasHitTarget) continue;
          const victim = this.fighters[1 - b.ownerSlot];
          const attacker = this.fighters[b.ownerSlot];
          if (!victim || victim.invulnTicks > 0) continue;
          if (!this.parryBuffer.canDeflectBeam(victim.slot, victim, b)) continue;
          const end = vAdd(b.origin, vScale(b.dir, Math.min(b.maxRange, b.length + 3.0)));
          const chest = v3(victim.pos.x, victim.pos.y + 1.1, victim.pos.z);
          const hit = pointToSegmentDistance(chest, b.origin, end);
          if (hit.distance <= b.radius + 1.45) {
            b.hasHitTarget = true;
            b.tickAge = b.maxTicks;
            const parryEv = this.parryBuffer.consumeParry(victim.slot, victim, attacker, 'beam_deflect');
            if (parryEv) {
              parryEv.beamHex = b.beamHex;
              parryEv.beamName = b.beamName;
              this._emit(parryEv);
            }
            if (this.raidBoss.isBossSlot(b.ownerSlot)) {
              const stEvs = [];
              this.raidBoss.applyStaggerDamage(this, 120, stEvs, victim.slot);
              for (const se of stEvs) this._emit(se);
            }
          }
        }
      }

      const beamEvents = [];
      this.beamClash.step(this.fighters, inputs, this.destruction, this.tick, dt, beamEvents);
      for (const ev of beamEvents) {
        if (ev.type === 'beam_hit') this.lastFinisherKind = 'beam';
        if (ev.type === 'beam_clash_started' && (this.fighters[0]?.fighterId === 'cell' || this.fighters[1]?.fighterId === 'cell')) {
          this._emit({
            type: 'solar_kamehameha_clash',
            bossId: this.raidBoss.bossId || 'super_perfect_cell_raid',
            slot: this.fighters[1]?.fighterId === 'cell' ? 1 : 0,
            stage: 'clash_active',
            pos: { ...ev.pos },
            beamHex: '#22d3ee',
            hitstopMs: 68,
            tick: this.tick,
          });
        }
        // Apply Raid Boss stagger damage & stagger-break bonus on Super Beam impact
        if (ev.type === 'beam_hit' && this.raidBoss.isBossSlot(ev.victimSlot)) {
          const boss = this.fighters[ev.victimSlot];
          if (this.raidBoss.staggeredTicks > 0 && boss) {
            const bonus = Math.round((ev.damage || 0) * 0.5);
            boss.hp = Math.max(0, boss.hp - bonus);
            ev.damage = (ev.damage || 0) + bonus;
          } else {
            const stEvs = [];
            this.raidBoss.applyStaggerDamage(this, 110, stEvs, ev.attackerSlot);
            for (const se of stEvs) this._emit(se);
          }
        }
        this._emit(ev);
      }
    }

    // 3b. Check Dragon Rush / Melee Clash trigger (strictly mutually exclusive with Beam Clash; 2-fighter modes only)
    const meleeClashEvents = [];
    const triggeredMeleeClash = this.mode !== 'coop_raid'
      ? this.meleeClash.tryTriggerClash(this.fighters, this.beamClash.clash.active, this.tick, meleeClashEvents)
      : false;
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
      // Aerial free-flight chase gets a +18% soft boundary cushion; hitstun/grounded combat preserves crisp ARENA_HALF_SPAN wall-slams & Tournament Ring-Out!
      const aerialHalfSpan = getAerialChaseHalfSpan(ARENA_HALF_SPAN);
      const isAerialFreeChase =
        f.isFlying &&
        !f.isGrounded &&
        f.hitstunTicks <= 0 &&
        f.state !== 'hitstun' &&
        f.state !== 'wall_slam' &&
        f.state !== 'ground_skid';
      const preHorizSpeed = Math.hypot(f.vel.x, f.vel.z);
      let arenaWallHit = null;
      if (!isAerialFreeChase) {
        if (f.pos.x <= -ARENA_HALF_SPAN && f.vel.x < -1.0) {
          arenaWallHit = { normal: v3(1, 0, 0), horizSpeed: preHorizSpeed };
        } else if (f.pos.x >= ARENA_HALF_SPAN && f.vel.x > 1.0) {
          arenaWallHit = { normal: v3(-1, 0, 0), horizSpeed: preHorizSpeed };
        } else if (f.pos.z <= -ARENA_HALF_SPAN && f.vel.z < -1.0) {
          arenaWallHit = { normal: v3(0, 0, 1), horizSpeed: preHorizSpeed };
        } else if (f.pos.z >= ARENA_HALF_SPAN && f.vel.z > 1.0) {
          arenaWallHit = { normal: v3(0, 0, -1), horizSpeed: preHorizSpeed };
        }
        f.pos.x = clamp(f.pos.x, -ARENA_HALF_SPAN, ARENA_HALF_SPAN);
        f.pos.z = clamp(f.pos.z, -ARENA_HALF_SPAN, ARENA_HALF_SPAN);
      } else {
        const cushionSpan = Math.max(1.0, aerialHalfSpan - ARENA_HALF_SPAN);
        for (const ax of ['x', 'z']) {
          const absP = Math.abs(f.pos[ax]);
          if (absP > ARENA_HALF_SPAN) {
            const sign = Math.sign(f.pos[ax]);
            const ratio = clamp((absP - ARENA_HALF_SPAN) / cushionSpan, 0, 1);
            if (f.vel[ax] * sign > 0) {
              f.vel[ax] *= Math.max(0.15, 1.0 - ratio * 0.45);
            }
            f.vel[ax] -= sign * ratio * 28.0 * dt;
          }
          f.pos[ax] = clamp(f.pos[ax], -aerialHalfSpan, aerialHalfSpan);
        }
      }

      // Wall / Cliff Impact during Hitstun -> Timed Ukemi Tech OR Wall-Slam Pin (+28 dmg)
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
          f.wallSlamNormal = { ...wallHit.normal };
          f.hitstunTicks = Math.max(f.hitstunTicks, 18);
          f.animClip = 'Wall_Slam_Pin';
          f.actionSeq++;
          this._emit({
            type: 'wall_slam',
            slot: f.slot,
            victimSlot: f.slot,
            pos: { ...f.pos },
            normal: { ...wallHit.normal },
            damage: 28,
            hitstopMs: 58,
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
            // Auto-land when diving or falling cleanly onto solid ground (keep Free-Fly airborne unless diving!)
            if (
              !inputs[f.slot].ascend &&
              !(inputs[f.slot].lockOn === false && !inputs[f.slot].dive) &&
              f.state !== 'dragon_dash' &&
              f.state !== 'dragon_pursuit' &&
              f.hitstunTicks <= 0
            ) {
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

      // Water-surface buoyancy & hydro-drag + Reactive Water Wake when skimming low over water!
      if (groundY < waterY && f.pos.y <= waterY + 3.5) {
        if (f.pos.y <= waterY + 1.15 && f.hitstunTicks === 0 && f.state !== 'dragon_dash') {
          if (f.vel.y < -1.0 && !inputs[f.slot].dive) {
            f.vel.y += PHYSICS.waterBuoyancyLift * dt;
          }
          if (f.pos.y <= waterY + 0.35) {
            f.vel.x *= PHYSICS.waterSurfaceDrag;
            f.vel.z *= PHYSICS.waterSurfaceDrag;
          }
        }
        if (vLen(f.vel) > 3.5 && f.waterWakeCooldown <= 0) {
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

      // Telemetry & NaN safety check
      this.telemetry.maxAltitudeReached = Math.max(this.telemetry.maxAltitudeReached, f.pos.y);
      this.telemetry.clipsPlayed.add(f.animClip);
      if (!isFiniteVec3(f.pos) || !isFiniteVec3(f.vel) || !Number.isFinite(f.hp) || !Number.isFinite(f.ki)) {
        this.telemetry.nanDetected = true;
        f.pos = v3(0, floorY + 4.0, 0);
        f.vel = v3(0, 0, 0);
      }
    }

    // 5. v16 Stage Hazards, Dragon Ball Stakes, 3-Phase Raid Boss & Rival Banter
    const postEvs = [];
    this.stageHazards.observeEvents(this, this.events, postEvs);
    this.stageHazards.step(this, dt, postEvs);
    if (this.mode !== 'coop_raid') {
      this.dragonBalls.observeCombatEvents(this.events);
      this.dragonBalls.step(this, postEvs);
    }
    this.raidBoss.step(this, postEvs);
    for (const ev of postEvs) this._emit(ev);

    this._checkWinCondition();
    this.matchRules.observeEvents(this, this.events);
    this.matchRules.stepRules(this, this.events);

    const banterEvs = evaluateBanterEvent(this.banter, this, this.events);
    for (const bev of banterEvs) this._emit(bev);
    return this.events;
  }

  _stepFighter(f, rival, inp, rivalInp, dt) {
    const def = getFighterDef(f.fighterId);
    const tierMeta = getEffectiveTierMultipliers(f);
    const speedMult = tierMeta.speedMult * (1.0 + (f.perks.speedBonus || 0)) * (f.isFlying ? (def.airAgilityMult || 1.0) : 1.0);
    const dmgMult = (tierMeta.dmgMult + (f.isAwakened ? (f.perks.ssjDamageBonus || 0) : 0)) * (1.0 + (f.perks.baseDamageBonus || 0)) * (f.sparkingMode || f.sparkingActive ? 1.15 : 1.0);
    const kiGainMult = tierMeta.kiGainMult || def.kiGainMult || 1.0;
    if (f.perks.passiveHpRegen > 0 && f.hp > 0 && f.hp < f.maxHp && f.hitstunTicks === 0) {
      f.hp = Math.min(f.maxHp, f.hp + f.perks.passiveHpRegen * dt);
    }

    // Cooldowns & timers
    f.invulnTicks = Math.max(0, f.invulnTicks - 1);
    f.superArmorTicks = Math.max(0, (f.superArmorTicks || 0) - 1);
    f.beamCooldownTicks = Math.max(0, f.beamCooldownTicks - 1);
    f.specialCooldownTicks = Math.max(0, f.specialCooldownTicks - 1);
    f.kiBlastCooldownTicks = Math.max(0, f.kiBlastCooldownTicks - 1);
    f.kiPoseTicks = Math.max(0, f.kiPoseTicks - 1);
    f.comboWindowTicks = Math.max(0, f.comboWindowTicks - 1);
    f.vanishWindowTicks = Math.max(0, f.vanishWindowTicks - 1);
    f.pursuitWindowTicks = Math.max(0, f.pursuitWindowTicks - 1);
    f.swayCooldownTicks = Math.max(0, f.swayCooldownTicks - 1);
    if (f.state !== 'ki_reflect') f.reflectTicks = Math.max(0, f.reflectTicks - 1);
    f.ascendHoldTicks = inp.ascend ? f.ascendHoldTicks + 1 : 0;
    if (inp.vanishPressed) {
      f.vanishBufferTicks = PHYSICS.zVanishWindowFrames + (f.perks.vanishWindowBonus || 0) + (def.vanishBonusFrames || 0);
    } else {
      f.vanishBufferTicks = Math.max(0, f.vanishBufferTicks - 1);
    }
    // Per-fighter deterministic 11-tick (183 ms) LMB melee buffer across active rush frames, hitstop & z_step
    if (inp.attackPressed && !inp.heavyHold) {
      f.meleeBufferTicks = PHYSICS.meleeBufferFrames;
      f.meleeBufferFinisherDir = resolveFinisherDir(inp, { isHeavy: false });
    } else if (inp.heavyHold) {
      f.meleeBufferTicks = 0;
    } else {
      f.meleeBufferTicks = Math.max(0, (f.meleeBufferTicks || 0) - 1);
    }
    const justToggledFreeFly = f.prevLockOn !== false && inp.lockOn === false;
    f.prevLockOn = inp.lockOn !== false;

    // Sparking! Overdrive countdown, 0..5 Skill Stock accrual & Revenge Counter status sync
    stepSparkingTimers(f, dt, Boolean(inp.chargeHold));
    const toRival = vSub(rival.pos, f.pos);
    const distToRival = vLen(toRival);
    const dirToRival = vNorm(toRival, f.facingDir);
    const isFreeExploring = Boolean(inp.freeRoam) || (inp.lockOn === false && distToRival > 25.0);
    if (isFreeExploring && f.state !== 'ki_charge') {
      f.ki = Math.min(f.maxKi, f.ki + dt * 0.85);
    } else if (f.ki < 1.2 && f.state !== 'ki_charge') {
      f.ki = Math.min(1.2, f.ki + dt * 0.22);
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
      f.revengeCounterActive = true;
      f.vel = vScale(f.vel, 0.8);
      f.pos = vAdd(f.pos, vScale(f.vel, dt));
      if (f.actionTicks >= f.actionTotalTicks) {
        f.state = 'idle';
        f.revengeCounterActive = false;
      }
      return;
    }

    // --- HITSTUN / WALL-SLAM / GROUND-SKID STATES (Revenge Counter, Counter-Vanish & Ukemi Buffer!) ---
    if (f.hitstunTicks > 0 || f.wallSlamTicks > 0 || f.skidTicks > 0) {
      // Clutch Revenge Counter (costs 2 skill stocks, breaks hitstun, 65 non-lethal AoE shockburst, stuffable by Super Perception!)
      if (!this.matchOver && inp.revengePressed) {
        const rcEvs = [];
        if (tryExecuteRevengeCounter(this, f, rival, this._getHostiles(f), rcEvs)) {
          for (const ev of rcEvs) this._emit(ev);
          return;
        }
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
        if (f.wallSlamTicks <= 0 && f.hitstunTicks <= 0) {
          f.state = 'idle';
          if (f.wallSlamNormal) {
            f.vel = vAdd(vScale(f.wallSlamNormal, 5.5), v3(0, 2.2, 0));
            f.wallSlamNormal = null;
          }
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

      // Counter-Vanish chain when opponent just vanished behind you! (Escalating Ki cost!)
      const counterStep = Math.max(f.vanishChainCount || 0, rival.vanishChainCount || 0);
      if (f.vanishWindowTicks > 0 && f.vanishBufferTicks > 0 && counterStep < 4 && canAffordZVanish(f, counterStep)) {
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
        f.beamCastTicks = 38;
        f.animClip = 'Beam_Fire';
        f.actionSeq++;
        const beamHex = tierMeta.beamHex || (f.isAwakened ? def.awakenedBeamHex : def.beamHex);
        const beamName = tierMeta.beamName || (f.isAwakened ? def.awakenedBeamName : def.beamName);
        const targetPoint = inp.lockOn !== false
          ? rival.pos
          : vAdd(f.pos, vScale(f.beamAimDir, 60.0));
        this.beamClash.spawnBeam(f, targetPoint, beamHex, beamName);
        this._emit({
          type: 'beam_fired',
          slot: f.slot,
          fighterId: f.fighterId,
          transformTier: f.transformTier || 0,
          sparkingActive: Boolean(f.sparkingActive),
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
          f.meleeBufferTicks = 0;
          rival.state = 'idle';
          rival.grabTicks = 0;
          rival.grabTechWindowTicks = 0;
          rival.grabTargetSlot = -1;
          rival.hitstunTicks = 0;
          rival.meleeBufferTicks = 0;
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
        this.lastFinisherKind = 'throw';
      }
      if (f.actionTicks >= f.actionTotalTicks) {
        f.state = 'idle';
        f.grabTicks = 0;
        f.grabTargetSlot = -1;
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

    // --- Z-BURST DASH FLANK MANEUVER (`z_burst_flank`, 1.0 Ki curved flank behind target) ---
    if (f.state === 'z_burst_flank' && (f.zBurstTicks || 0) > 0) {
      if (stepZBurstFlank(this, f, rival, inp, dt)) return;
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

    // --- TRIGGER MULTI-TIER TRANSFORMATION ASCENSION (`R`, Tier 0 -> 1 -> 2) ---
    if (inp.transformPressed) {
      const trEvs = [];
      if (tryAscendTransformTier(this, f, this._getHostiles(f), trEvs)) {
        for (const ev of trEvs) this._emit(ev);
        return;
      }
    }

    // --- TRIGGER ULTIMATE SUPER BEAM (`Q` / `Shift+RMB`) ---
    if (inp.beamPressed && f.beamCooldownTicks === 0 && f.ki >= 1.5) {
      f.ki = Math.max(0, f.ki - 1.5);
      f.state = 'beam_charge';
      f.beamChargeTicks = 14;
      f.beamAimDir = { ...aimDir };
      f.animClip = 'Beam_Charge';
      f.actionSeq++;
      const beamColorHex = f.isAwakened ? def.awakenedBeamHex : def.beamHex;
      this._applySuperCastProtection(f, 'beam_charge', beamColorHex);
      this._emit({
        type: 'attack_whiff_vfx',
        kind: 'beam_charge',
        slot: f.slot,
        fighterId: f.fighterId,
        pos: v3(f.pos.x, f.pos.y + 1.18, f.pos.z),
        colorHex: beamColorHex,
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
      this._applySuperCastProtection(f, 'special_cast', specColor);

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
      } else if (f.fighterId === 'trunks') {
        // FUTURE TRUNKS: Shining Sword Slash — lunges forward firing 3 razor golden-violet crescent blade waves!
        const rightV = vNorm({ x: -aimDir.z, y: 0, z: aimDir.x }, v3(1, 0, 0));
        const bladeHex = f.isAwakened ? '#fde047' : '#a78bfa';
        f.vel = vScale(aimDir, 24.0);
        for (let k = -1; k <= 1; k++) {
          const waveDir = vNorm(vAdd(aimDir, vScale(rightV, k * 0.16)), aimDir);
          const origin = vAdd(f.pos, vAdd(vScale(waveDir, 1.5), v3(0, 1.2 + k * 0.14, 0)));
          this.kiProjectiles.push({
            id: `${this.tick}_${f.slot}_sw_${k + 1}`,
            ownerSlot: f.slot,
            kind: 'sword_slash',
            pos: origin,
            vel: vScale(waveDir, 58.0),
            colorHex: bladeHex,
            damage: Math.round(52 * dmgMult),
            hitRadius: 1.55,
            aoeRadius: 3.2,
            pierceChip: 0.35,
            homing: inp.lockOn !== false,
            homingStrength: 0.08,
            ageTicks: 0,
            maxTicks: 80,
          });
        }
        this._emit({ type: 'special_fired', slot: f.slot, fighterId: f.fighterId, specialName, pos: vAdd(f.pos, v3(0, 1.25, 0)), dir: aimDir, colorHex: bladeHex });
      } else if (f.fighterId === 'gohan') {
        // TEEN GOHAN: Soaring Dragon Strike — explosive high-velocity golden-cyan dragon surge & energy burst!
        const origin = vAdd(f.pos, vAdd(vScale(aimDir, 1.5), v3(0, 1.25, 0)));
        const gHex = f.isAwakened ? '#38bdf8' : '#facc15';
        f.vel = vAdd(vScale(aimDir, 30.0), v3(0, 5.5, 0));
        this.kiProjectiles.push({
          id: `${this.tick}_${f.slot}_sp`,
          ownerSlot: f.slot,
          kind: 'spirit_sphere',
          pos: origin,
          vel: vScale(aimDir, 56.0),
          colorHex: gHex,
          damage: Math.round(132 * dmgMult),
          hitRadius: 1.75,
          aoeRadius: 6.2,
          homing: inp.lockOn !== false,
          homingStrength: 0.14,
          ageTicks: 0,
          maxTicks: 95,
        });
        this._emit({ type: 'special_fired', slot: f.slot, fighterId: f.fighterId, specialName, pos: origin, dir: aimDir, colorHex: gHex });
      } else if (f.fighterId === 'cell') {
        // PERFECT CELL: Death Beam Barrage (Base) / Perfect Barrier Nova (Awakened / Tier >= 1)
        const rightV = vNorm({ x: -aimDir.z, y: 0, z: aimDir.x }, v3(1, 0, 0));
        const cellHex = f.isAwakened ? '#fde047' : '#22d3ee';
        if (f.isAwakened || (f.transformTier || 0) >= 1) {
          // PERFECT BARRIER: armored radial energy dome pushing nearby enemies + 3 precision beams!
          f.invulnTicks = Math.max(f.invulnTicks, 18);
          const barrierPos = vAdd(f.pos, v3(0, 1.2, 0));
          const rockEvs = [];
          this.destruction.damageInRadius(barrierPos, 9.0, 210, this.tick, rockEvs, f.slot);
          for (const ev of rockEvs) this._emit(ev);
          for (const h of this._getHostiles(f)) {
            if (!h || h.hp <= 0 || h.invulnTicks > 0) continue;
            if (vDist(h.pos, f.pos) <= 9.0) {
              const away = vNorm(vSub(h.pos, f.pos), aimDir);
              const bDmg = Math.round(115 * dmgMult * this.raidBoss.getIncomingDamageMultiplier(h.slot));
              h.hp = Math.max(0, h.hp - bDmg);
              h.lastDamagedAtTick = this.tick;
              this.lastFinisherKind = 'special';
              h.vel = vAdd(vScale(away, 28.0), v3(0, 6.5, 0));
              h.hitstunTicks = Math.max(h.hitstunTicks, 24);
              h.state = 'hitstun';
              h.animClip = 'Hitstun_Launch';
              this._emit({ type: 'ki_hit', attackerSlot: f.slot, victimSlot: h.slot, kind: 'perfect_barrier', damage: bDmg, pos: { ...h.pos }, colorHex: '#4ade80', hitstopMs: 48 });
            }
          }
          this._emit({ type: 'special_exploded', slot: f.slot, kind: 'perfect_barrier', pos: barrierPos, radius: 9.0, colorHex: '#4ade80', hitstopMs: 52 });
        }
        for (let k = -1; k <= 1; k++) {
          const beamDir = vNorm(vAdd(aimDir, vScale(rightV, k * 0.11)), aimDir);
          const origin = vAdd(f.pos, vAdd(vScale(beamDir, 1.5), v3(0, 1.28 + k * 0.12, 0)));
          this.kiProjectiles.push({
            id: `${this.tick}_${f.slot}_cell_db_${k + 1}`,
            ownerSlot: f.slot,
            kind: 'death_beam',
            pos: origin,
            vel: vScale(beamDir, 86.0),
            colorHex: cellHex,
            damage: Math.round(46 * dmgMult),
            hitRadius: 1.25,
            aoeRadius: 0,
            pierceChip: 0.42,
            homing: false,
            ageTicks: 0,
            maxTicks: 68,
          });
        }
        this._emit({ type: 'special_fired', slot: f.slot, fighterId: f.fighterId, specialName, pos: vAdd(f.pos, v3(0, 1.3, 0)), dir: aimDir, colorHex: cellHex });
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

    // --- DRAGON HOMING PURSUIT TRIGGER (Post-launch high-speed chase, 2x standard / 3x Sparking!) ---
    if (inp.dashTap || (inp.dash && distToRival > 4.5)) {
      const dhEvs = [];
      if (tryExecuteDragonHomingChase(this, f, rival, dt, dhEvs)) {
        for (const ev of dhEvs) this._emit(ev);
        return;
      }
    }

    // --- OFFENSIVE Z-VANISH PURSUIT (Press `F` right after launching enemy!) ---
    const offVanishStep = Math.max(f.vanishChainCount || 0, rival.vanishChainCount || 0);
    if (
      inp.vanishPressed &&
      rival.hitstunTicks > 8 &&
      vLen(rival.vel) > 16.0 &&
      distToRival >= 5.0 &&
      distToRival <= 48.0 &&
      offVanishStep < 4 &&
      canAffordZVanish(f, offVanishStep)
    ) {
      this._executeZVanish(f, rival);
      return;
    }

    // --- TRIGGER Z-BURST DASH FLANK MANEUVER (`zBurstPressed`, 1.0 Ki curved flank behind rival!) ---
    if (
      inp.zBurstPressed &&
      f.state !== 'attack_rush' &&
      f.state !== 'attack_heavy' &&
      f.state !== 'z_vanish_strike' &&
      f.state !== 'z_burst_flank' &&
      distToRival >= 3.5 &&
      distToRival <= 58.0
    ) {
      const zEvs = [];
      if (startZBurstFlank(this, f, rival, inp, zEvs)) {
        for (const ev of zEvs) this._emit(ev);
        return;
      }
    }

    // --- ACTIVE MELEE RUSH / HEAVY SMASH / Z-VANISH STRIKE ---
    if (f.state === 'attack_rush' || f.state === 'attack_heavy' || f.state === 'z_vanish_strike') {
      f.actionTicks++;
      const isHeavy = f.state === 'attack_heavy';
      const isVanishStrike = f.state === 'z_vanish_strike';
      const isFinisher = f.state === 'attack_rush' && f.comboStep >= 5;
      const startup = isVanishStrike ? 3 : isHeavy ? 6 : isFinisher ? 8 : 4;
      const activeEnd = startup + (isHeavy || isFinisher ? 4 : 3);

      // Smooth 3D "Dragon Homing" magnetic melee step-in (also supports forward-cone 7.5m lunge when lockOn === false!)
      const homingRange = isHeavy ? PHYSICS.heavyHomingRangeM : PHYSICS.meleeHomingRangeM;
      const freeConeAlign = Math.max(vDot(f.facingDir, dirToRival), vDot(freeAimDir, dirToRival));
      const canFreeFlyLunge =
        inp.lockOn === false &&
        distToRival > 1.70 &&
        distToRival <= PHYSICS.freeFlyMeleeHomingRangeM &&
        (freeConeAlign >= 0.45 || (inp.moveZ > 0.15 && freeConeAlign >= 0.35));
      const canLockedHoming = inp.lockOn !== false && distToRival > 1.70 && distToRival < homingRange;
      if (f.actionTicks <= startup + 2 && (canLockedHoming || canFreeFlyLunge)) {
        if (canFreeFlyLunge) {
          f.facingDir = dirToRival;
          f.yaw = Math.atan2(dirToRival.x, dirToRival.z);
        }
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
          // Check Defender's 9-Frame Z-Vanish Counter Window (with escalating Ki cost)!
          const defVanishStep = Math.max(rival.vanishChainCount || 0, f.vanishChainCount || 0);
          if (
            rival.vanishBufferTicks > 0 &&
            defVanishStep < 4 &&
            canAffordZVanish(rival, defVanishStep)
          ) {
            this._executeZVanish(rival, f);
            f.attackActiveHitDone = true;
            return;
          }

          // Check Defender's Sonic Sway Weave Evade (checked BEFORE Just-Guard so Sonic Sway routes cleanly)!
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

          // Check Defender's 242 ms Just-Guard / Super Perception Counter Parry!
          const bossRedUnblockable = this.raidBoss.isRedUnblockableActive(f.slot);
          if (this.parryBuffer.canJustGuard(rival.slot, rival, { unblockable: bossRedUnblockable })) {
            f.attackActiveHitDone = true;
            const parryEv = this.parryBuffer.consumeParry(rival.slot, rival, f, 'melee_parry');
            if (parryEv) this._emit(parryEv);
            if (this.raidBoss.isBossSlot(f.slot)) {
              const stEvs = [];
              this.raidBoss.applyStaggerDamage(this, 140, stEvs);
              for (const se of stEvs) this._emit(se);
            }
            return;
          }

          f.attackActiveHitDone = true;
          const releasedBossKind = this.raidBoss.isBossSlot(f.slot) ? this.raidBoss.consumePendingRelease() : 'none';
          const guardCrush = (isHeavy && (f.heavyChargeTicks >= 26 || f.sparkingActive)) || releasedBossKind === 'red';
          const guarded = (rival.state === 'guard' || rival.state === 'super_perception') && !guardCrush && !isVanishStrike;
          const finisherOutcome = (isFinisher || isHeavy)
            ? computeDirectionalFinisherOutcome(f.finisherDir || 0, dirToRival, PHYSICS.knockbackLaunchMps)
            : null;
          const gravSlamBonus =
            this.zoneId === 'time_chamber' &&
            this.stageHazards.gravityPulseActive &&
            finisherOutcome?.finisherDir === FINISHER_DIRS.DOWN
              ? 1.25
              : 1.0;
          const bossDmgMult = this.raidBoss.getIncomingDamageMultiplier(rival.slot);
          const baseDmg = isVanishStrike
            ? 95
            : isHeavy
              ? 110 + Math.min(45, f.heavyChargeTicks)
              : isFinisher
                ? Math.round(88 * (finisherOutcome?.damageMult || 1.0))
                : 42;
          const wardMit = this.parryBuffer.isWardActive(rival.slot) ? 0.08 : 0.0;
          const guardChipMult = Math.max(0.06, 0.28 - (rival.perks?.guardChipReduction || 0) - wardMit);
          const dmg = Math.round(baseDmg * dmgMult * gravSlamBonus * bossDmgMult * (guarded ? guardChipMult : 1.0));
          rival.hp = Math.max(0, rival.hp - dmg);
          rival.lastDamagedAtTick = this.tick;
          this.lastFinisherKind = (isHeavy || isFinisher) ? 'heavy' : 'melee';
          // Gain Ki & Skill stock on clash (Vegeta +15% offensive Ki gain!)
          f.ki = Math.min(f.maxKi, f.ki + 0.28 * kiGainMult);
          rival.ki = Math.min(rival.maxKi, rival.ki + 0.16);

          // Apply Raid Boss stagger gauge damage when challenger strikes an armored Raid Boss
          let bossArmorHeld = false;
          if (!guarded && this.raidBoss.isBossSlot(rival.slot)) {
            const staggerHit = isHeavy ? 95 : isFinisher ? 75 : isVanishStrike ? 65 : 18;
            const stEvs = [];
            const brokeArmor = this.raidBoss.applyStaggerDamage(this, staggerHit, stEvs, f.slot);
            for (const se of stEvs) this._emit(se);
            bossArmorHeld = !brokeArmor && this.raidBoss.hasSuperArmor(rival.slot) && !isHeavy && !isFinisher && !isVanishStrike;
          }

          const isLightJab = !isHeavy && !isFinisher && !isVanishStrike && !guardCrush;
          const castArmorHeld =
            !guarded &&
            isLightJab &&
            (rival.superArmorTicks || 0) > 0 &&
            (rival.state === 'beam_charge' || rival.state === 'special_cast');

          if (!guarded && !bossArmorHeld && !castArmorHeld) {
            rival.comboHitsTaken++;
            const hitstunScale = Math.max(0.45, Math.pow(0.88, Math.max(0, rival.comboHitsTaken - 4)));
            rival.bouncedThisHitstun = false;
            rival.hitstunElapsedTicks = 0;
            if (isFinisher || isHeavy || isVanishStrike) {
              let launchVec = vScale(dirToRival, PHYSICS.knockbackLaunchMps);
              let baseHitstun = isVanishStrike ? 26 : 30;
              let victimClip = (isHeavy || guardCrush) ? 'Hitstun_Gut' : 'Hitstun_Launch';
              let pursuitWin = 36;
              if ((isHeavy || isFinisher) && finisherOutcome) {
                launchVec = { ...finisherOutcome.launchVec };
                baseHitstun = finisherOutcome.baseHitstun;
                pursuitWin = finisherOutcome.pursuitWindowTicks;
                if (finisherOutcome.finisherDir === FINISHER_DIRS.FORWARD) {
                  victimClip = 'Hitstun_Gut';
                }
              } else if ((isHeavy || isFinisher) && f.heavyDir === 'up') {
                launchVec = vAdd(vScale(dirToRival, 14.0), v3(0, 32.0, 0));
              } else if ((isHeavy || isFinisher) && f.heavyDir === 'down') {
                launchVec = vAdd(vScale(dirToRival, 18.0), v3(0, -30.0, 0));
              } else {
                launchVec.y += 4.5;
              }
              rival.vel = launchVec;
              rival.hitstunTicks = Math.max(1, Math.round(baseHitstun * hitstunScale));
              rival.vanishWindowTicks = isVanishStrike ? PHYSICS.counterVanishWindowFrames : 0;
              rival.state = 'hitstun';
              rival.hitstunClip = victimClip;
              rival.animClip = victimClip;
              rival.isFlying = true;
              f.pursuitWindowTicks = pursuitWin;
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

          const hitPos = vLerp(vAdd(f.pos, v3(0, 1.15, 0)), vAdd(rival.pos, v3(0, 1.15, 0)), 0.5);
          this._emit({
            type: 'melee_hit',
            attackerSlot: f.slot,
            victimSlot: rival.slot,
            comboStep: f.comboStep,
            damage: dmg,
            isHeavy: isHeavy || isFinisher || isVanishStrike,
            guarded,
            guardCrush,
            hyperArmorAbsorbed: castArmorHeld,
            finisherDir: (isFinisher || isHeavy) ? (f.finisherDir || 0) : 0,
            pos: hitPos,
            hitstopMs: guardCrush ? 72 : (isHeavy || isFinisher || isVanishStrike) ? (finisherOutcome?.hitstopMs || 58) : f.comboStep === 4 ? 48 : 38,
          });

          if (!guarded && isFinisher && finisherOutcome) {
            this._emit({
              type: 'directional_finisher',
              attackerSlot: f.slot,
              victimSlot: rival.slot,
              fighterId: f.fighterId,
              finisherDir: finisherOutcome.finisherDir,
              kind: finisherOutcome.kind,
              damage: dmg,
              launchVec: { ...finisherOutcome.launchVec },
              pos: hitPos,
              hitstopMs: finisherOutcome.hitstopMs,
            });
          }
        }
      }

      // Cancel into next Rush combo hit on live OR buffered attackPressed, OR seamlessly chain into Charged Heavy Smash!
      if (f.state === 'attack_rush' && f.actionTicks > activeEnd) {
        if (inp.heavyHold) {
          f.state = 'idle';
          f.meleeBufferTicks = 0;
          f.heavyChargeTicks = Math.max(1, f.heavyChargeTicks);
          f.heavyDir = inp.ascend || inp.moveZ > 0.5 ? 'up' : inp.dive || inp.moveZ < -0.5 ? 'down' : 'neutral';
          f.animClip = f.heavyDir === 'up' ? 'Heavy_Up_Kick' : f.heavyDir === 'down' ? 'Heavy_Down_Spike' : 'Attack_Heavy';
          return;
        }
        const wantChainAttack = Boolean(inp.attackPressed || (f.meleeBufferTicks || 0) > 0);
        if ((f.comboStep < 5 || (f.sparkingActive && f.comboStep >= 5 && !inp.finisherDir)) && wantChainAttack) {
          f.meleeBufferTicks = 0;
          f.comboStep = f.comboStep >= 5 ? 1 : f.comboStep + 1;
          f.actionTicks = 0;
          f.actionTotalTicks = Math.max(12, Math.round((f.comboStep === 5 ? 28 : 16) * (def.rushRecoveryMult || 1.0)));
          f.attackActiveHitDone = false;
          if (f.comboStep === 5) {
            const liveFinDir = resolveFinisherDir(inp, { isHeavy: false });
            f.finisherDir = liveFinDir !== 0 ? liveFinDir : (f.meleeBufferFinisherDir || 0);
            if (f.finisherDir === FINISHER_DIRS.UP) {
              f.heavyDir = 'up';
              f.animClip = 'Heavy_Up_Kick';
            } else if (f.finisherDir === FINISHER_DIRS.DOWN) {
              f.heavyDir = 'down';
              f.animClip = 'Heavy_Down_Spike';
            } else if (f.finisherDir === FINISHER_DIRS.FORWARD) {
              f.heavyDir = 'neutral';
              f.animClip = 'Attack_Heavy';
            } else if (Math.abs(inp.moveX) > 0.35) {
              f.heavyDir = 'neutral';
              f.animClip = 'Rush_5_SpinKick';
            } else {
              f.heavyDir = 'neutral';
              f.animClip = 'Attack_Heavy';
            }
          } else {
            f.finisherDir = 0;
            f.heavyDir = 'neutral';
            f.animClip = rushClipForStep(f.comboStep);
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
        f.finisherDir = 0;
      }
      return;
    }

    // --- ACTIVE Z-STEP CONTINUATION (chains buffered LMB punch automatically on first legal cancel frame!) ---
    if (f.zStepTicks > 0) {
      const canCancelZStepToMelee = f.zStepTicks <= 3 && !inp.heavyHold && Boolean(inp.attackPressed || (f.meleeBufferTicks || 0) > 0);
      if (canCancelZStepToMelee) {
        f.zStepTicks = 0;
        f.state = 'idle';
      } else {
        f.zStepTicks--;
        f.state = 'z_step';
        f.vel = vScale(f.zStepDir, PHYSICS.zStepBurstMps * speedMult);
        f.pos = vAdd(f.pos, vScale(f.vel, dt));
        f.animClip = 'DragonDash';
        if (f.zStepTicks <= 0) f.state = 'idle';
        return;
      }
    }

    // --- GRAB & WARRIOR THROW INITIATION (Dedicated `V` / `grabPressed`; NEVER hijacked by `guardHold && attackPressed`!) ---
    const wantGrab = Boolean(inp.grabPressed) && !(inp.guardHold && inp.attackPressed);
    if (wantGrab) {
      const startup = f.fighterId === 'piccolo' ? 13 : 10;
      f.meleeBufferTicks = 0;
      f.zStepTicks = 0;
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

    // --- CHARGING HEAVY SMASH (`Hold LMB` / `K`) ---
    if (inp.heavyHold && f.state !== 'ki_charge') {
      f.heavyChargeTicks = Math.min(30, f.heavyChargeTicks + 1);
      f.heavyDir = inp.ascend || inp.moveZ > 0.5 ? 'up' : inp.dive || inp.moveZ < -0.5 ? 'down' : 'neutral';
      f.finisherDir = f.heavyDir === 'up' ? FINISHER_DIRS.UP : f.heavyDir === 'down' ? FINISHER_DIRS.DOWN : (inp.finisherDir || 0);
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

    // --- START 5-HIT RUSH COMBO (`LMB` / `J` or buffered melee, including Dragon-Dash & Free-Fly Forward Cone Lunge!) ---
    const wantStartMelee = Boolean(inp.attackPressed || ((f.meleeBufferTicks || 0) > 0 && !inp.guardHold && !inp.chargeHold));
    if (wantStartMelee) {
      const fromDash = f.state === 'dragon_dash';
      f.meleeBufferTicks = 0;
      f.zStepTicks = 0;
      f.state = 'attack_rush';
      f.comboStep = f.comboWindowTicks > 0 ? Math.min(5, f.comboStep + 1) : 1;
      f.actionTicks = 0;
      f.actionTotalTicks = Math.max(12, Math.round((f.comboStep === 5 ? 28 : 16) * (def.rushRecoveryMult || 1.0)));
      f.attackActiveHitDone = false;
      const freeConeAlign = Math.max(vDot(f.facingDir, dirToRival), vDot(freeAimDir, dirToRival));
      const freeFlyCanLunge =
        inp.lockOn === false &&
        distToRival > 1.70 &&
        distToRival <= PHYSICS.freeFlyMeleeHomingRangeM &&
        (freeConeAlign >= 0.45 || (inp.moveZ > 0.15 && freeConeAlign >= 0.35));
      if (fromDash && ((inp.lockOn !== false && distToRival < PHYSICS.heavyHomingRangeM) || freeFlyCanLunge)) {
        if (inp.lockOn === false) {
          f.facingDir = dirToRival;
          f.yaw = Math.atan2(dirToRival.x, dirToRival.z);
        }
        f.vel = vScale(dirToRival, Math.min(24.0, Math.max(14.0, distToRival * 4.2)));
      } else if (freeFlyCanLunge && distToRival > 2.6) {
        // Immediate forward-cone magnetic step-in impulse so single Free-Fly LMB clicks within 7.5m connect crisply!
        f.facingDir = dirToRival;
        f.yaw = Math.atan2(dirToRival.x, dirToRival.z);
        f.vel = vScale(dirToRival, clamp((distToRival - 1.55) * 9.5, 16.0, 38.0));
        f.pos = vAdd(f.pos, vScale(f.vel, dt));
      }
      if (f.comboStep === 5) {
        const liveFinDir = resolveFinisherDir(inp, { isHeavy: false });
        f.finisherDir = liveFinDir !== 0 ? liveFinDir : (f.meleeBufferFinisherDir || 0);
        if (f.finisherDir === FINISHER_DIRS.UP) {
          f.heavyDir = 'up';
          f.animClip = 'Heavy_Up_Kick';
        } else if (f.finisherDir === FINISHER_DIRS.DOWN) {
          f.heavyDir = 'down';
          f.animClip = 'Heavy_Down_Spike';
        } else if (f.finisherDir === FINISHER_DIRS.FORWARD) {
          f.heavyDir = 'neutral';
          f.animClip = 'Attack_Heavy';
        } else if (Math.abs(inp.moveX) > 0.35) {
          f.heavyDir = 'neutral';
          f.animClip = 'Rush_5_SpinKick';
        } else {
          f.heavyDir = 'neutral';
          f.animClip = 'Attack_Heavy';
        }
      } else {
        f.finisherDir = 0;
        f.heavyDir = 'neutral';
        f.animClip = rushClipForStep(f.comboStep);
      }
      f.actionSeq++;
      return;
    }

    // --- KI CHARGE & SPARKING! OVERDRIVE (`Hold E`, overcharge past 100% + 1 Stock -> 14s Sparking!) ---
    if (inp.chargeHold) {
      f.state = 'ki_charge';
      f.animClip = 'KiCharge';
      const rate = 1.15 * kiGainMult * (1.0 + (f.perks.kiChargeBonus || 0));
      f.ki = Math.min(f.maxKi, f.ki + rate * dt);
      const spEvs = [];
      if (stepSparkingOvercharge(f, dt, this.tick, spEvs)) {
        for (const ev of spEvs) this._emit(ev);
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

    // --- SUPER PERCEPTION COUNTER STANCE (`perceptionHold`) ---
    if (this.parryBuffer.slots[f.slot]?.perceptionActive) {
      f.state = 'super_perception';
      f.animClip = 'Guard_Block';
      f.vel = vScale(f.vel, 0.78);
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
      f.zStepTicks--;
      f.state = 'z_step';
      f.vel = vScale(f.zStepDir, PHYSICS.zStepBurstMps * speedMult);
      f.pos = vAdd(f.pos, vScale(f.vel, dt));
      f.animClip = 'DragonDash';
      return;
    }

    // Auto-Launch Free-Flight when `inp.lockOn === false` and fighter is grounded (e.g. Cell Games / Tournament ground-start arenas!)
    const wantsFreeFlyMove = Math.hypot(inp.moveX, inp.moveZ) > 0.1 || Boolean(inp.ascend) || Boolean(inp.ascendPressed) || Boolean(inp.dash);
    if (inp.lockOn === false && f.isGrounded && !inp.dive && (justToggledFreeFly || wantsFreeFlyMove)) {
      const liftFloorY = Math.max(sampleTerrainHeight(this.zoneId, f.pos.x, f.pos.z), getWaterLevel(this.zoneId));
      f.isGrounded = false;
      f.isFlying = true;
      f.groundJumpActive = false;
      f.pos.y = Math.max(f.pos.y, liftFloorY + 1.8, 1.8);
      f.vel.y = Math.max(f.vel.y, 4.2);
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

    const wantDash = inp.dash && f.ki > 0.08;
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
      if (!isFreeExploring) {
        f.ki = Math.max(0, f.ki - 0.32 * dt);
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
      // FREE 6-DOF KI FLIGHT with crisp anime air-braking & Time Chamber gravity-pulse dive boost!
      const isBraking = moveMag <= 0.08 && !inp.ascend && !inp.dive;
      f.state = isBraking ? 'idle' : 'move';
      const cruise = PHYSICS.flightCruiseMps * speedMult;
      const diveMult = this.zoneId === 'time_chamber' && this.stageHazards.gravityPulseActive ? 1.22 : 1.0;
      const desired = vAdd(
        vAdd(vScale(fwdBasis, inp.moveZ * cruise), vScale(rightBasis, inp.moveX * cruise)),
        v3(0, (inp.ascend ? PHYSICS.ascendMps * speedMult : 0) - (inp.dive ? PHYSICS.diveMps * speedMult * diveMult : 0), 0)
      );
      const blendRate = isBraking ? PHYSICS.airBrakeRate : 10.2;
      f.vel = vLerp(f.vel, desired, clamp(dt * blendRate, 0, 1));
      f.pitchTilt = clamp(-inp.moveZ * 0.25 - (f.vel.y * 0.015), -0.55, 0.55);
      f.bankRoll = clamp(-inp.moveX * 0.34, -0.45, 0.45);
      if (f.kiPoseTicks > 0) f.animClip = f.kiPoseClip;
      else if (inp.ascend && f.vel.y > 6.0) f.animClip = 'Jump';
      else if (inp.dive && f.vel.y < -6.0) f.animClip = 'Fall';
      else f.animClip = moveMag > 0.15 ? 'FlyCruise' : 'Hover_Air';
    } else {
      // GROUNDED SPRINT / WALK WITH GRAVITY (scales cleanly with Time Chamber 4.0x Gravity Pulse!)
      const sprint = PHYSICS.groundSprintMps * speedMult;
      const horizFwd = vNorm({ x: fwdBasis.x, y: 0, z: fwdBasis.z }, { x: 0, y: 0, z: -1 });
      const desiredH = vAdd(vScale(horizFwd, inp.moveZ * sprint), vScale(rightBasis, inp.moveX * sprint));
      f.vel.x = f.vel.x + (desiredH.x - f.vel.x) * clamp(dt * 12.0, 0, 1);
      f.vel.z = f.vel.z + (desiredH.z - f.vel.z) * clamp(dt * 12.0, 0, 1);
      const baseGravMult = this.matchRules?.rules?.gravityMult || 1.0;
      const gravMult = this.stageHazards.getEffectiveGravityMult(baseGravMult);
      const grav = (f.vel.y < 0 ? PHYSICS.gravityGrounded * PHYSICS.fallGravityMult : PHYSICS.gravityGrounded) * gravMult;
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

    // Reset progressive combo/pursuit & vanish chain scaling when cleanly back in neutral movement
    if (f.hitstunTicks === 0 && (f.state === 'idle' || f.state === 'move')) {
      f.comboHitsTaken = 0;
      f.launchChainCount = 0;
      f.chaseChainCount = 0;
      if (f.vanishChainCount > 0 && rival.state !== 'z_vanish_strike' && rival.vanishWindowTicks === 0 && f.vanishWindowTicks === 0) {
        f.vanishChainDecayTicks = (f.vanishChainDecayTicks || 0) + 1;
        if (f.vanishChainDecayTicks >= 30) {
          f.vanishChainCount = 0;
          f.vanishChainDecayTicks = 0;
        }
      }
    } else {
      f.vanishChainDecayTicks = 0;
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
    const chainStep = Math.max(vanisher.vanishChainCount || 0, target.vanishChainCount || 0);
    const { kiCost } = spendZVanishCost(vanisher, chainStep);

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
    vanisher.vanishChainCount = chainStep + 1;
    vanisher.vanishChainDecayTicks = 0;
    vanisher.isFlying = !vanisher.isGrounded;
    vanisher.state = 'z_vanish_strike';
    vanisher.actionTicks = 0;
    vanisher.actionTotalTicks = 18;
    vanisher.attackActiveHitDone = false;
    vanisher.animClip = 'ZVanish_Strike';
    vanisher.actionSeq++;

    // Open counter-vanish window for the target (escalating chain step)
    target.vanishWindowTicks = PHYSICS.counterVanishWindowFrames;

    this._emit({
      type: 'z_vanish',
      slot: vanisher.slot,
      targetSlot: target.slot,
      departPos,
      pos: { ...vanisher.pos },
      chain: vanisher.vanishChainCount,
      kiCost,
      hitstopMs: 55,
    });
  }

  _detonateAoE(p, hitPos, alreadyHitVictim = false) {
    if (!p.aoeRadius || p.aoeRadius <= 0) return;
    const rockEvs = [];
    this.destruction.damageInRadius(hitPos, p.aoeRadius, Math.max(180, Math.round(p.damage * 1.65)), this.tick, rockEvs, p.ownerSlot);
    for (const ev of rockEvs) this._emit(ev);

    const owner = this.fighters[p.ownerSlot];
    const targets = owner ? this._getHostiles(owner) : [this.fighters[1 - p.ownerSlot]].filter(Boolean);
    for (const target of targets) {
      if (!alreadyHitVictim && target && target.invulnTicks <= 0 && target.hp > 0) {
        const chest = vAdd(target.pos, v3(0, 1.15, 0));
        const d = vDist(hitPos, chest);
        if (d <= p.aoeRadius + 1.0) {
          const falloff = clamp(1.0 - (d / (p.aoeRadius + 1.5)) * 0.45, 0.45, 1.0);
          const bossMult = this.raidBoss.getIncomingDamageMultiplier(target.slot);
          const dmg = Math.round(p.damage * falloff * bossMult);
          target.hp = Math.max(0, target.hp - dmg);
          target.lastDamagedAtTick = this.tick;
          this.lastFinisherKind = 'special';
          const launch = vNorm(vSub(chest, hitPos), v3(0, 0.5, 1));
          if (!this.raidBoss.hasSuperArmor(target.slot)) {
            target.vel = vAdd(vScale(launch, 28.0), v3(0, 7.0, 0));
            target.hitstunTicks = Math.max(target.hitstunTicks, 24);
            target.bouncedThisHitstun = false;
            target.state = 'hitstun';
            target.animClip = 'Hitstun';
          }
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
      const owner = this.fighters[p.ownerSlot];
      const hostiles = owner ? this._getHostiles(owner) : [this.fighters[1 - p.ownerSlot]].filter(Boolean);
      let target = hostiles[0] || null;
      if (hostiles.length > 1) {
        let bestD = vDist(p.pos, target.pos);
        for (let i = 1; i < hostiles.length; i++) {
          const d = vDist(p.pos, hostiles[i].pos);
          if (d < bestD) { target = hostiles[i]; bestD = d; }
        }
      }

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

      // 3. Victim Active Ki Reflection, Super Perception Deflection & 0.82x fair hurtbox hit check
      if (target) {
        const chest = vAdd(target.pos, v3(0, 1.15, 0));
        const hitDist = (p.hitRadius || 1.05) + 0.65 * PHYSICS.hurtboxFairnessScale;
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

        if (
          target.invulnTicks <= 0 &&
          distToChest <= hitDist + 0.35 &&
          this.parryBuffer.canJustGuard(target.slot, target) &&
          !(p.aoeRadius >= 9.5)
        ) {
          const parryEv = this.parryBuffer.consumeParry(target.slot, target, this.fighters[p.ownerSlot], 'ki_deflect');
          if (parryEv) this._emit(parryEv);
          continue;
        }

        if (target.invulnTicks <= 0 && distToChest <= hitDist) {
          const guarded = (target.state === 'guard' || target.state === 'dragon_dash' || target.state === 'super_perception') && !(p.aoeRadius >= 8.0);
          if (guarded && !(p.pierceChip > 0)) {
            this._emit({
              type: 'ki_deflected',
              slot: target.slot,
              pos: { ...p.pos },
              colorHex: p.colorHex,
            });
          } else {
            const bossMult = this.raidBoss.getIncomingDamageMultiplier(target.slot);
            const rawApplied = guarded ? Math.round(p.damage * p.pierceChip) : p.damage;
            const appliedDmg = Math.round(rawApplied * bossMult);
            target.hp = Math.max(0, target.hp - appliedDmg);
            target.lastDamagedAtTick = this.tick;
            this.lastFinisherKind = p.aoeRadius > 0 ? 'special' : 'ki';
            if (!guarded && this.raidBoss.isBossSlot(target.slot)) {
              const stEvs = [];
              this.raidBoss.applyStaggerDamage(this, p.aoeRadius > 0 ? 80 : 14, stEvs, p.ownerSlot);
              for (const se of stEvs) this._emit(se);
            }
            const isLightKi = !(p.aoeRadius > 0) && p.kind === 'ki_orb';
            const castArmorHeld =
              !guarded &&
              isLightKi &&
              (target.superArmorTicks || 0) > 0 &&
              (target.state === 'beam_charge' || target.state === 'special_cast');
            if (!guarded && !this.raidBoss.hasSuperArmor(target.slot) && !castArmorHeld) {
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
    const minSep = 1.45;
    for (let i = 0; i < this.fighters.length; i++) {
      for (let j = i + 1; j < this.fighters.length; j++) {
        const a = this.fighters[i];
        const b = this.fighters[j];
        if (!a || !b || a.state === 'ko' || b.state === 'ko') continue;
        // Preserve tight grappling contact during connected grab/throw
        if (a.state === 'thrown' || b.state === 'thrown' || a.state === 'throw_execute' || b.state === 'throw_execute') {
          continue;
        }
        const delta = vSub(b.pos, a.pos);
        const dist = vLen(delta);
        if (dist < minSep) {
          const n = dist > 1e-4 ? vScale(delta, 1.0 / dist) : v3(1, 0, 0);
          const push = (minSep - dist) * 0.5;
          a.pos = vSub(a.pos, vScale(n, push));
          b.pos = vAdd(b.pos, vScale(n, push));
        }
      }
    }
  }

  _tryEmitDramaticFinish(winner, loser) {
    const df = evaluateDramaticFinish(winner, loser, this.zoneId, this.lastFinisherKind);
    if (!df) return null;
    this.dramaticFinish = df;
    this._emit({
      type: 'dramatic_finish_start',
      ...df,
      pos: { ...loser.pos },
      tick: this.tick,
      hitstopMs: 85,
    });
    return df;
  }

  _checkWinCondition() {
    // Training mode never ends in KO (auto-resets HP cleanly so combos continue seamlessly)
    if (this.matchRules?.rules?.trainingMode) {
      for (const f of this.fighters) {
        if (f.hp <= 0) f.hp = 1;
      }
      return;
    }

    if (this.mode === 'coop_raid' && this.fighters.length >= 3) {
      const p0 = this.fighters[0];
      const p1 = this.fighters[1];
      const boss = this.fighters[2];
      // Downed individual ally rests in KO while partner fights on
      for (const ally of [p0, p1]) {
        if (ally.hp <= 0 && ally.state !== 'ko') {
          ally.hp = 0;
          ally.state = 'ko';
          ally.animClip = 'KO_Sprawl';
        }
      }
      const playersAlive = p0.hp > 0 || p1.hp > 0;
      if (boss.hp <= 0 || !playersAlive) {
        this.matchOver = true;
        this.koTicks = 0;
        const playersWon = boss.hp <= 0;
        this.winnerTeam = playersWon ? 0 : 1;
        this.winnerSlot = playersWon ? (p0.hp >= p1.hp ? 0 : 1) : 2;
        const winner = this.fighters[this.winnerSlot];
        const loser = playersWon ? boss : (p0.hp <= 0 ? p0 : p1);
        for (const f of this.fighters) {
          if (f.teamIndex === this.winnerTeam && f.hp > 0) {
            f.state = 'victory'; f.animClip = 'Victory';
          } else {
            f.state = 'ko';
            const floorY = Math.max(sampleTerrainHeight(this.zoneId, f.pos.x, f.pos.z), getWaterLevel(this.zoneId));
            f.animClip = f.pos.y <= floorY + 0.15 ? 'KO_Sprawl' : 'Hitstun_Launch';
          }
        }
        this.beamClash.clash.active = false;
        this.meleeClash.reset();
        this.telemetry.clipsPlayed.add('Victory');
        this._tryEmitDramaticFinish(winner, loser);
        this._emit({ type: 'match_over', winnerSlot: this.winnerSlot, winnerTeam: this.winnerTeam, mode: 'coop_raid' });
      }
      return;
    }

    if (this.fighters[0].hp <= 0 || this.fighters[1].hp <= 0) {
      // Check 2v2 / 3v3 Team Battle bench substitution BEFORE declaring match over!
      if (this.fighters[0].hp <= 0 && this.teamBattle.trySubstituteOnKO(this, 0, this.events)) return;
      if (this.fighters[1].hp <= 0 && this.teamBattle.trySubstituteOnKO(this, 1, this.events)) return;

      this.matchOver = true;
      this.koTicks = 0;
      this.winnerSlot = this.fighters[0].hp > this.fighters[1].hp ? 0 : 1;
      this.winnerTeam = this.winnerSlot;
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
      this._tryEmitDramaticFinish(winner, loser);
      this._emit({ type: 'match_over', winnerSlot: this.winnerSlot, winnerTeam: this.winnerTeam });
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

  /**
   * Lossless deterministic serialization of the complete simulation state
   * (including all v17 Sparking! fields and 2..3-actor Co-Op Raid state) for rollback & replays.
   */
  serializeState() {
    const deepClone = (v) => (v === null || v === undefined ? v : JSON.parse(JSON.stringify(v)));
    return {
      tick: this.tick,
      zoneId: this.zoneId,
      mode: this.mode,
      seed: this.seed,
      matchOver: this.matchOver,
      winnerSlot: this.winnerSlot,
      winnerTeam: this.winnerTeam,
      koTicks: this.koTicks,
      lastFinisherKind: this.lastFinisherKind,
      dramaticFinish: deepClone(this.dramaticFinish),
      _coopClashChallengerSlot: this._coopClashChallengerSlot,
      playerLockOn: this.playerLockOn,
      freeRoam: this.freeRoam,
      introStagingActive: this.introStagingActive,
      rngState: typeof this.rng?.getState === 'function' ? this.rng.getState() : null,
      fighters: this.fighters.map((f) => deepClone(f)),
      kiProjectiles: deepClone(this.kiProjectiles),
      beamClash: { beams: deepClone(this.beamClash.beams), clash: deepClone(this.beamClash.clash) },
      meleeClash: { clash: deepClone(this.meleeClash.clash) },
      destruction: this.destruction.exportFullState(),
      teamBattle: this.teamBattle.exportSnapshot(),
      matchRules: {
        timeRemainingTicks: this.matchRules.timeRemainingTicks,
        lastAnnouncedSec: this.matchRules.lastAnnouncedSec,
        volcanicNamekActive: this.matchRules.volcanicNamekActive,
        metrics: deepClone(this.matchRules.metrics),
      },
      parryBuffer: this.parryBuffer.exportState(),
      stageHazards: this.stageHazards.exportState(),
      dragonBalls: this.dragonBalls.exportState(),
      raidBoss: this.raidBoss.exportState(),
      banter: this.banter ? {
        lastBanterTick: this.banter.lastBanterTick,
        firedKeys: [...this.banter.firedKeys],
        lowHpSpokenSlots: [...(this.banter.lowHpSpokenSlots || [])],
      } : null,
      cpuState: deepClone(this._cpuState),
    };
  }

  /** Restores a lossless snapshot produced by `serializeState()` bit-identically. */
  deserializeState(state) {
    if (!state || !Array.isArray(state.fighters)) return false;
    const deepClone = (v) => (v === null || v === undefined ? v : JSON.parse(JSON.stringify(v)));
    this.tick = state.tick ?? 0;
    this.zoneId = state.zoneId ?? this.zoneId;
    this.mode = state.mode ?? this.mode;
    this.seed = state.seed ?? this.seed;
    this.matchOver = Boolean(state.matchOver);
    this.winnerSlot = state.winnerSlot ?? -1;
    this.winnerTeam = state.winnerTeam ?? -1;
    this.koTicks = state.koTicks ?? 0;
    this.lastFinisherKind = state.lastFinisherKind ?? 'melee';
    this.dramaticFinish = deepClone(state.dramaticFinish ?? null);
    this._coopClashChallengerSlot = state._coopClashChallengerSlot ?? 0;
    this.playerLockOn = state.playerLockOn !== false;
    this.freeRoam = Boolean(state.freeRoam);
    this.introStagingActive = Boolean(state.introStagingActive);
    if (state.rngState != null && typeof this.rng?.setState === 'function') {
      this.rng.setState(state.rngState);
    }
    this.fighters = state.fighters.map((f) => deepClone(f));
    this.kiProjectiles = deepClone(state.kiProjectiles || []);
    if (state.beamClash) {
      this.beamClash.beams = deepClone(state.beamClash.beams || []);
      Object.assign(this.beamClash.clash, deepClone(state.beamClash.clash || {}));
    }
    if (state.meleeClash) {
      Object.assign(this.meleeClash.clash, deepClone(state.meleeClash.clash || {}));
    }
    if (state.destruction) this.destruction.applyFullState(state.destruction);
    if (state.teamBattle) this.teamBattle.applySnapshot(state.teamBattle);
    if (state.matchRules) {
      this.matchRules.timeRemainingTicks = state.matchRules.timeRemainingTicks;
      this.matchRules.lastAnnouncedSec = state.matchRules.lastAnnouncedSec;
      this.matchRules.volcanicNamekActive = Boolean(state.matchRules.volcanicNamekActive);
      this.matchRules.metrics = deepClone(state.matchRules.metrics);
    }
    if (state.parryBuffer) this.parryBuffer.applyState(state.parryBuffer);
    if (state.stageHazards) this.stageHazards.applyState(state.stageHazards);
    if (state.dragonBalls) this.dragonBalls.applyState(state.dragonBalls);
    if (state.raidBoss) this.raidBoss.applyState(state.raidBoss);
    if (state.banter && this.banter) {
      this.banter.lastBanterTick = state.banter.lastBanterTick;
      this.banter.firedKeys = new Set(state.banter.firedKeys || []);
      this.banter.lowHpSpokenSlots = new Set(state.banter.lowHpSpokenSlots || []);
    }
    this._cpuState = deepClone(state.cpuState || Array.from({ length: this.fighters.length }, () => ({})));
    return true;
  }

  exportSnapshot() {
    return {
      tick: this.tick,
      zoneId: this.zoneId,
      mode: this.mode,
      matchOver: this.matchOver,
      winnerSlot: this.winnerSlot,
      winnerTeam: this.winnerTeam,
      dramaticFinish: this.dramaticFinish ? { ...this.dramaticFinish } : null,
      fighters: this.fighters.map((f) => ({
        slot: f.slot,
        fighterId: f.fighterId,
        teamIndex: f.teamIndex ?? (f.slot === 0 ? 0 : 1),
        isBoss: Boolean(f.isBoss),
        hp: f.hp,
        maxHp: f.maxHp,
        ki: +f.ki.toFixed(3),
        skillStocks: f.skillStocks,
        sparkingMode: f.sparkingMode,
        sparkingActive: Boolean(f.sparkingActive),
        sparkingTimerSec: +(f.sparkingTimerSec || 0).toFixed(3),
        sparkingCharge01: +(f.sparkingCharge01 || 0).toFixed(3),
        transformTier: f.transformTier || 0,
        maxTransformTier: f.maxTransformTier || 2,
        revengeCounterActive: Boolean(f.revengeCounterActive),
        chaseChainCount: f.chaseChainCount || 0,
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
      teamBattle: this.teamBattle.exportSnapshot(),
      stageHazards: this.stageHazards.exportState(),
      dragonBalls: this.dragonBalls.exportState(),
      raidBoss: this.raidBoss.exportState(),
      timeRemainingTicks: this.matchRules.timeRemainingTicks,
      volcanicNamekActive: this.matchRules.volcanicNamekActive,
    };
  }

  applyAuthoritativeSnapshot(snap, blendAlpha = 0.55) {
    if (!snap || !Array.isArray(snap.fighters)) return;
    this.tick = snap.tick ?? this.tick;
    this.matchOver = Boolean(snap.matchOver);
    this.winnerSlot = snap.winnerSlot ?? -1;
    for (const sf of snap.fighters) {
      const f = this.fighters[sf.slot];
      if (!f) continue;
      f.hp = sf.hp;
      f.ki = sf.ki;
      f.skillStocks = sf.skillStocks;
      f.sparkingMode = sf.sparkingMode;
      if (sf.sparkingActive != null) f.sparkingActive = Boolean(sf.sparkingActive);
      if (sf.sparkingTimerSec != null) f.sparkingTimerSec = sf.sparkingTimerSec;
      if (sf.sparkingCharge01 != null) f.sparkingCharge01 = sf.sparkingCharge01;
      if (sf.transformTier != null) f.transformTier = sf.transformTier;
      if (sf.maxTransformTier != null) f.maxTransformTier = sf.maxTransformTier;
      if (sf.revengeCounterActive != null) f.revengeCounterActive = Boolean(sf.revengeCounterActive);
      if (sf.chaseChainCount != null) f.chaseChainCount = sf.chaseChainCount;
      if (sf.teamIndex != null) f.teamIndex = sf.teamIndex;
      if (sf.isBoss != null) f.isBoss = Boolean(sf.isBoss);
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
    if (snap.teamBattle) {
      this.teamBattle.applySnapshot(snap.teamBattle);
    }
    if (snap.stageHazards) {
      this.stageHazards.applyState(snap.stageHazards);
    }
    if (snap.dragonBalls) {
      this.dragonBalls.applyState(snap.dragonBalls);
    }
    if (snap.raidBoss) {
      this.raidBoss.applyState(snap.raidBoss);
    }
    if (snap.timeRemainingTicks !== undefined) {
      this.matchRules.timeRemainingTicks = snap.timeRemainingTicks;
    }
    if (snap.volcanicNamekActive !== undefined) {
      this.matchRules.volcanicNamekActive = Boolean(snap.volcanicNamekActive);
    }
  }

  resetTrainingPositions() {
    const y0 = Math.max(sampleTerrainHeight(this.zoneId, 0, 8), getWaterLevel(this.zoneId)) + (this.zoneId === 'tournament' ? 0.05 : 6.0);
    const y1 = Math.max(sampleTerrainHeight(this.zoneId, 0, -8), getWaterLevel(this.zoneId)) + (this.zoneId === 'tournament' ? 0.05 : 6.0);
    const f0 = this.fighters[0];
    const f1 = this.fighters[1];
    if (f0) {
      f0.pos = v3(0, y0, 8);
      f0.prevPos = { ...f0.pos };
      f0.vel = v3(0, 0, 0);
      f0.hp = f0.maxHp;
      f0.ki = f0.maxKi;
      f0.skillStocks = 4;
      f0.hitstunTicks = 0;
      f0.state = 'idle';
      f0.yaw = Math.PI;
    }
    if (f1) {
      f1.pos = v3(0, y1, -8);
      f1.prevPos = { ...f1.pos };
      f1.vel = v3(0, 0, 0);
      f1.hp = f1.maxHp;
      f1.ki = f1.maxKi;
      f1.hitstunTicks = 0;
      f1.state = 'idle';
      f1.yaw = 0;
    }
    this.kiProjectiles = [];
    this.beamClash.reset();
    this.meleeClash?.reset?.();
  }
}
