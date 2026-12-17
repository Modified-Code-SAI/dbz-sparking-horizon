/**
 * Adaptive & Human-Paced Tactical 3D Aerial DBZ CPU AI Controller.
 *
 * Accepts either a continuous `skill01` rating (`0.00..1.00`, driven by `DynamicDifficultyDirector`)
 * or a preset string (`'dynamic'`, `'z_fighter'`, `'super_warrior'`, `'sparking_master'`).
 *
 * Key Upgrades:
 *  - Archetypes for all 6 warriors: rushdown_saiyan (Goku), tactical_zoner (Vegeta/Piccolo),
 *    emperor_overwhelming (Frieza), explosive_prodigy (Gohan), perfect_apex (Cell).
 *  - Boss Phase 2 aggression patterns, Dying Namek hazard evasion, World Tournament ring-edge
 *    awareness, Super Perception counters, and smart 2v2 Tag-Switch (<30% HP) + periodic Assists.
 *  - 100% deterministic (uses only `sim.tick`, `sim._cpuState`, and the injected seeded `rng`).
 */

import { vDist, clamp, sampleTerrainHeight, getWaterLevel, isOutsideTournamentRing } from './math3d.mjs';
import { createEmptyInput } from './battleSim.mjs';
import { getFighterDef } from './fightersData.mjs';

const PRESET_SKILL_MAP = {
  rookie: 0.10,
  z_fighter: 0.22,
  dynamic: 0.32,
  super_warrior: 0.52,
  sparking_master: 0.88,
};

function lerp(a, b, t) {
  return a + (b - a) * clamp(t, 0, 1);
}

/**
 * Resolves a continuous skill rating (`0.0..1.0`) or named preset into concrete AI parameters.
 */
export function resolveBotProfile(difficultyOrSkill = 'super_warrior') {
  let skill01 = 0.52;
  if (typeof difficultyOrSkill === 'number' && Number.isFinite(difficultyOrSkill)) {
    skill01 = clamp(difficultyOrSkill, 0.0, 1.0);
  } else if (difficultyOrSkill && typeof difficultyOrSkill === 'object') {
    const val = difficultyOrSkill.skill01 ?? difficultyOrSkill.effectiveSkill01;
    skill01 = clamp(Number.isFinite(val) ? val : 0.52, 0.0, 1.0);
  } else if (typeof difficultyOrSkill === 'string') {
    skill01 = PRESET_SKILL_MAP[difficultyOrSkill] ?? 0.52;
  }

  return {
    skill01,
    // Human reaction latency before noticing an incoming attack/beam (ticks @ 60Hz)
    reactionDelayTicks: Math.round(lerp(9, 2, skill01)),
    // Tactical decision interval for melee/ranged offense bursts (ticks @ 60Hz)
    decisionCadenceTicks: Math.round(lerp(18, 5, skill01)),
    // Evaluated ONCE per incoming player melee attack window (no 60Hz compounding!)
    guardChance: lerp(0.08, 0.58, skill01),
    vanishChance: lerp(0.02, 0.48, skill01),
    perceptionChance: lerp(0.03, 0.34, skill01),
    // Evaluated ONCE per incoming player Super Beam
    beamCounterChance: lerp(0.12, 0.78, skill01),
    // Beam Clash tug-of-war mash frequency per tick (~2.1/s novice -> ~6.3/s master)
    clashMashProb: lerp(0.035, 0.105, skill01),
    clashSurgeProb: lerp(0.008, 0.038, skill01),
    // Breathing room after landing/finishing a combo or launching the player
    breatherTicks: Math.round(lerp(76, 14, skill01)),
    // Close-range melee aggression (rolled on decision cadence, not every single tick)
    meleeAttackChance: lerp(0.32, 0.88, skill01),
    heavySmashChance: lerp(0.08, 0.28, skill01),
    // Far/mid-range pressure & Dragon Dash pursuit frequency
    dashPursuitChance: lerp(0.18, 0.90, skill01),
    beamFireChance: lerp(0.05, 0.24, skill01),
    kiPokeChance: lerp(0.14, 0.42, skill01),
    // Delay Awakening at lower skill so the player gets a dramatic Phase-2 fight
    awakenHpThreshold: lerp(0.45, 1.0, skill01),
    awakenChance: lerp(0.18, 0.62, skill01),
    offensiveVanishChance: lerp(0.04, 0.36, skill01),
    // Sparking combat mechanics scaled smoothly by DDA skill01
    pursuitChance: lerp(0.14, 0.74, skill01),
    swayChance: lerp(0.05, 0.34, skill01),
    reflectChance: lerp(0.06, 0.50, skill01),
    grabVsGuardChance: lerp(0.14, 0.70, skill01),
    throwTechChance: lerp(0.08, 0.58, skill01),
    ukemiChance: lerp(0.15, 0.82, skill01),
    revengeCounterChance: lerp(0.10, 0.56, skill01),
    assistCallChance: lerp(0.08, 0.32, skill01),
  };
}

function getCpuSlotState(sim, slotIdx) {
  if (!sim._cpuState) sim._cpuState = [{}, {}];
  if (!sim._cpuState[slotIdx]) sim._cpuState[slotIdx] = {};
  const st = sim._cpuState[slotIdx];
  if (st._initTick === undefined || st._initTick > sim.tick) {
    st._initTick = sim.tick;
    st.lastAttackReactKey = '';
    st.guardUntilTick = 0;
    st.lastBeamReactTick = -999;
    st.breatherUntilTick = 0;
    st.dashUntilTick = 0;
    st.lastMeleeFinishTick = -999;
    st.lastGrabTechTick = -999;
    st.lastRevengeTick = -999;
    st.lastUkemiTick = -999;
    st.lastReflectProjId = '';
    st.lastPursuitStamp = -999;
    st.lastAssistTryTick = -999;
  }
  return st;
}

export function computeCpuBotInput(sim, slotIdx, difficultyOrSkill = 'super_warrior', rng = Math.random) {
  const inp = createEmptyInput();
  const me = sim.fighters[slotIdx];
  const rival = sim.fighters[1 - slotIdx];
  if (!me || !rival || sim.matchOver) return inp;

  const baseCfg = resolveBotProfile(difficultyOrSkill);
  const st = getCpuSlotState(sim, slotIdx);
  const def = getFighterDef(me.fighterId);
  const dist = vDist(me.pos, rival.pos);
  const tick = sim.tick;
  const orbitSign = Math.sin(tick * 0.018 + slotIdx * 1.7) >= 0 ? 1 : -1;

  // Apply fighter archetype & Boss Phase 2 behavioral tuning cleanly
  const isBossPhase2 = slotIdx === 1 && Boolean(sim.bossConfig) && sim.bossPhase >= 2;
  const cfg = { ...baseCfg };
  if (def.aiStyle === 'explosive_prodigy') {
    // Teen Gohan: explosive rushdown bursts, fast dashes, eager awakening
    cfg.meleeAttackChance = clamp(cfg.meleeAttackChance + 0.08, 0, 0.96);
    cfg.dashPursuitChance = clamp(cfg.dashPursuitChance + 0.10, 0, 0.96);
    cfg.awakenHpThreshold = Math.max(cfg.awakenHpThreshold, 0.72);
  } else if (def.aiStyle === 'perfect_apex') {
    // Perfect Cell: surgical barrier/beam control, sharper perception & vanish counters
    cfg.beamFireChance = clamp(cfg.beamFireChance + 0.06, 0, 0.45);
    cfg.perceptionChance = clamp(cfg.perceptionChance + 0.10, 0, 0.55);
    cfg.vanishChance = clamp(cfg.vanishChance + 0.06, 0, 0.65);
  }
  if (isBossPhase2) {
    cfg.decisionCadenceTicks = Math.max(4, Math.round(cfg.decisionCadenceTicks * 0.75));
    cfg.beamFireChance = clamp(cfg.beamFireChance + 0.10, 0, 0.50);
    cfg.breatherTicks = Math.max(10, Math.round(cfg.breatherTicks * 0.65));
  }

  // 0. FREE ROAM SANDBOX or SMART FREE-FLY EXPLORATION LEASH (let the player fly & blast landmarks in peace!)
  const inFreeRoam = Boolean(sim.freeRoam) || difficultyOrSkill === 'free_roam';
  const recentlyAttacked = (tick - (me.lastDamagedAtTick ?? -999)) < 180;
  const exploringInFreeFly = slotIdx === 1 && sim.playerLockOn === false && dist > 22.0 && !recentlyAttacked;
  if (inFreeRoam || exploringInFreeFly) {
    const floorY = Math.max(sampleTerrainHeight(sim.zoneId, me.pos.x, me.pos.z), getWaterLevel(sim.zoneId));
    const hoverY = floorY + 8.0 + Math.sin(tick * 0.02) * 3.0;
    if (hoverY - me.pos.y > 2.0) inp.ascend = true;
    else if (me.pos.y - hoverY > 2.5) inp.dive = true;
    inp.moveX = orbitSign * 0.45;
    if (dist < 14.0) inp.moveZ = -0.35;
    return inp;
  }

  // 1. Interactive Beam Clash & Melee Clash Mash & Surge (winnable mash pacing at lower skill!)
  if (sim.beamClash.clash.active) {
    if (rng() < cfg.clashMashProb) inp.clashMash = true;
    if (rng() < cfg.clashSurgeProb && me.ki >= 0.45) inp.clashSurge = true;
    return inp;
  }
  if (sim.meleeClash?.clash?.active) {
    if (rng() < cfg.clashMashProb) {
      inp.clashMash = true;
      inp.attackPressed = true;
    }
    if (rng() < cfg.clashSurgeProb && me.ki >= 0.45) inp.clashSurge = true;
    return inp;
  }

  // 1a. Smart 2v2 Squad Tag-Switch when active HP < 30% and bench partner is healthy & off cooldown!
  const bench = sim.bench?.[slotIdx];
  const benchAlive = bench && (bench.hp > 0 || bench.hpStocks > 1);
  if (
    benchAlive &&
    bench.tagCooldownTicks === 0 &&
    me.hitstunTicks === 0 &&
    me.state !== 'thrown' &&
    me.hp < me.maxHp * 0.30 &&
    (bench.hp > me.hp + 120 || bench.hpStocks > me.hpStocks)
  ) {
    inp.tagPressed = true;
    return inp;
  }

  // 1b. Throw Tech Break when grabbed during 8f tech window (evaluated ONCE per grab!)
  if (me.state === 'thrown' && me.grabTechWindowTicks > 0) {
    if (tick - st.lastGrabTechTick > 12) {
      st.lastGrabTechTick = tick;
      if (rng() < cfg.throwTechChance) {
        inp.grabPressed = true;
      }
    }
    return inp;
  }

  // 1c. Hitstun Defensive Escapes: Clutch Revenge Counter & Timed Ukemi Tech!
  if (me.hitstunTicks > 0) {
    if (
      me.skillStocks >= 2 &&
      dist <= 5.5 &&
      (me.comboHitsTaken >= 3 || me.hp < me.maxHp * 0.45) &&
      tick - st.lastRevengeTick > 45
    ) {
      st.lastRevengeTick = tick;
      if (rng() < cfg.revengeCounterChance) {
        inp.revengePressed = true;
        return inp;
      }
    }
    if (me.hitstunElapsedTicks >= 10 && me.ukemiBufferTicks === 0 && tick - st.lastUkemiTick > 20) {
      const floorYNow = Math.max(sampleTerrainHeight(sim.zoneId, me.pos.x, me.pos.z), getWaterLevel(sim.zoneId));
      const nearGround = me.pos.y - floorYNow < 4.5 && me.vel.y < -2.5;
      const nearEdge = Math.abs(me.pos.x) > 205 || Math.abs(me.pos.z) > 205;
      if (nearGround || nearEdge) {
        st.lastUkemiTick = tick;
        if (rng() < cfg.ukemiChance) {
          inp.ukemiPressed = true;
          return inp;
        }
      }
    }
  }

  // 1c2. World Tournament Ring-Edge Awareness: fly back toward ring center if pushed near/outside ring!
  if (sim.zoneId === 'tournament') {
    const nearRingEdge = Math.abs(me.pos.x) > 14.5 || Math.abs(me.pos.z) > 14.5 || isOutsideTournamentRing(me.pos.x, me.pos.z);
    if (nearRingEdge) {
      inp.ascend = me.pos.y < 6.0;
      const toCenterDot = -(me.pos.x * me.facingDir.x + me.pos.z * me.facingDir.z);
      inp.moveZ = toCenterDot >= 0 ? 1.0 : -1.0;
      inp.moveX = orbitSign * 0.5;
      if (isOutsideTournamentRing(me.pos.x, me.pos.z) && me.ki > 0.35) {
        inp.dash = true;
      }
      return inp;
    }
  }

  // 1c3. Dying Namek Environmental Hazard Evasion (steer away from imminent lava geysers & lightning!)
  if (Array.isArray(sim.hazards) && sim.hazards.length > 0) {
    for (const h of sim.hazards) {
      const dXZ = Math.hypot(me.pos.x - h.pos.x, me.pos.z - h.pos.z);
      if (dXZ <= h.radius + 3.2 && (h.warnTicks <= 28 || h.activeTicks > 0)) {
        inp.ascend = h.kind === 'lava_geyser' && me.pos.y < h.pos.y + 16.0;
        inp.moveX = orbitSign * 1.0;
        inp.moveZ = -0.65;
        if (me.ki >= 0.35 && dXZ <= h.radius + 1.2) inp.dashTap = true;
        return inp;
      }
    }
  }

  // 1d. Active Dragon Homing Pursuit follow-up cancel into aerial melee strike!
  if (me.state === 'dragon_pursuit') {
    if (dist <= 2.4) inp.attackPressed = true;
    return inp;
  }

  // 1e. Dragon Homing Pursuit launch chase (capped at launchChainCount < 2)
  if (
    me.pursuitWindowTicks > 0 &&
    rival.hitstunTicks >= 10 &&
    rival.launchChainCount < 2 &&
    me.ki >= 0.4 &&
    dist > 3.5 &&
    st.lastPursuitStamp !== rival.lastDamagedAtTick
  ) {
    st.lastPursuitStamp = rival.lastDamagedAtTick;
    if (rng() < cfg.pursuitChance) {
      inp.dashTap = true;
      return inp;
    }
  }

  // 1f. Active Ki Reflection against incoming reflectable projectiles (evaluated ONCE per projectile!)
  const incomingProj = sim.kiProjectiles.find(
    (p) =>
      p.ownerSlot !== me.slot &&
      (p.kind === 'ki_orb' || p.kind === 'hellzone_orb' || p.kind === 'spirit_sphere') &&
      (p.reflectCount || 0) < 3 &&
      vDist(p.pos, me.pos) <= 4.5
  );
  if (incomingProj && st.lastReflectProjId !== incomingProj.id) {
    st.lastReflectProjId = incomingProj.id;
    if (rng() < cfg.reflectChance) {
      inp.guardHold = true;
      inp.kiBlastTap = true;
      return inp;
    }
  }

  // Trigger a short natural breathing pause right after knocking the rival away!
  if (rival.hitstunTicks >= 22 && tick - st.lastMeleeFinishTick > 30) {
    st.lastMeleeFinishTick = tick;
    if (cfg.breatherTicks > 16) {
      st.breatherUntilTick = Math.max(st.breatherUntilTick, tick + cfg.breatherTicks);
    }
  }

  // 2. React to opponent's incoming Super Beam — evaluated AT MOST ONCE per beam!
  const rivalBeam = sim.beamClash.beams.find((b) => b.ownerSlot === rival.slot);
  if ((rival.state === 'beam_charge' || rivalBeam) && dist >= 7.0 && dist <= 75.0) {
    const beamStartedRecently = rival.state === 'beam_charge' && (14 - rival.beamChargeTicks) < cfg.reactionDelayTicks;
    if (!beamStartedRecently && tick - st.lastBeamReactTick > 42) {
      st.lastBeamReactTick = tick;
      const roll = rng();
      if (me.ki >= 1.5 && me.beamCooldownTicks === 0 && roll < cfg.beamCounterChance) {
        inp.beamPressed = true;
        return inp;
      }
      if (roll < cfg.beamCounterChance + cfg.vanishChance * 0.5 && (me.ki >= 0.75 || me.skillStocks >= 1)) {
        inp.vanishPressed = true;
        return inp;
      }
      if (roll < cfg.beamCounterChance + cfg.vanishChance * 0.5 + cfg.perceptionChance * 0.4 && me.perceptionCooldownTicks === 0) {
        inp.perceptionHold = true;
        return inp;
      }
      if (roll < cfg.beamCounterChance + cfg.vanishChance * 0.5 + cfg.guardChance) {
        st.guardUntilTick = tick + 22;
      }
    }
    if (tick < st.guardUntilTick) {
      inp.guardHold = true;
      return inp;
    }
  }

  // 3. Per-Attack Defensive Reaction (Z-Vanish / Super Perception / Sonic Sway / Guard) — evaluated ONCE per attack step!
  const rivalAttacking =
    rival.state === 'attack_rush' || rival.state === 'attack_heavy' || rival.state === 'z_vanish_strike';
  if ((rivalAttacking && dist < 4.5) || me.vanishWindowTicks > 0) {
    const attackKey = me.vanishWindowTicks > 0
      ? `cv_${Math.floor(tick / 12)}`
      : `${rival.state}_${rival.comboStep}_${Math.floor((tick - rival.actionTicks) / 6)}`;
    const reactedDelayPassed =
      me.vanishWindowTicks > 0 || rival.actionTicks >= Math.min(cfg.reactionDelayTicks, 5);

    if (reactedDelayPassed && st.lastAttackReactKey !== attackKey) {
      st.lastAttackReactKey = attackKey;
      const roll = rng();
      if ((me.ki >= 0.75 || me.skillStocks >= 1) && roll < cfg.vanishChance) {
        inp.vanishPressed = true;
        return inp;
      }
      if (rival.state === 'attack_heavy' && me.perceptionCooldownTicks === 0 && roll < cfg.vanishChance + cfg.perceptionChance) {
        inp.perceptionHold = true;
        return inp;
      }
      if (me.swayCooldownTicks === 0 && roll < cfg.vanishChance + cfg.swayChance) {
        inp.guardHold = true;
        inp.moveX = orbitSign * 0.85;
        return inp;
      }
      if (roll < cfg.vanishChance + cfg.swayChance + cfg.guardChance) {
        st.guardUntilTick = tick + Math.round(lerp(10, 18, cfg.skill01));
      }
    }
    if (tick < st.guardUntilTick) {
      inp.guardHold = true;
      return inp;
    }
  }

  // 4. Super Saiyan / Golden Awakening (respects Phase-2 HP threshold at lower skill!)
  const hpPct = me.hp / Math.max(1, me.maxHp);
  if (
    !me.isAwakened &&
    hpPct <= cfg.awakenHpThreshold &&
    (me.ki >= 2.2 || me.skillStocks >= 2) &&
    dist > 7.0 &&
    tick % 45 === 0 &&
    rng() < cfg.awakenChance
  ) {
    inp.transformPressed = true;
    return inp;
  }

  // 5. Natural Breather / Standoff Window (gives players fair recovery & counterplay openings!)
  if (tick < st.breatherUntilTick) {
    if (me.ki < 2.2 && dist > 10.0) {
      inp.chargeHold = true;
    } else {
      inp.moveX = orbitSign * 0.65;
      if (dist < 7.0) inp.moveZ = -0.6;
    }
    return inp;
  }

  // 6. Charge Ki when low and safely spaced
  if (me.ki < 1.35 && dist > 15.0 && !rivalAttacking) {
    inp.chargeHold = true;
    return inp;
  }

  // 7. 3D Altitude & Open-World Flight Navigation
  const floorY = Math.max(sampleTerrainHeight(sim.zoneId, me.pos.x, me.pos.z), getWaterLevel(sim.zoneId));
  const desiredY = Math.max(floorY + 3.5, rival.pos.y + Math.sin(tick * 0.025 + slotIdx * 2.1) * 5.0);
  if (desiredY - me.pos.y > 2.4) inp.ascend = true;
  else if (me.pos.y - desiredY > 3.2) inp.dive = true;

  const isDecisionTick = tick % Math.max(2, cfg.decisionCadenceTicks) === 0;

  // 7b. Periodic 2v2 Tag-Assist call-in at mid-range when target isn't blocking!
  if (
    benchAlive &&
    bench.assistCooldownTicks === 0 &&
    rival.state !== 'guard' &&
    dist >= 5.0 &&
    dist <= 24.0 &&
    isDecisionTick &&
    tick - st.lastAssistTryTick > 90
  ) {
    st.lastAssistTryTick = tick;
    if (rng() < cfg.assistCallChance) {
      inp.assistPressed = true;
    }
  }

  // 8. Distance-band tactical decisions (paced on decision cadence!)
  if (dist > 22.0) {
    if (isDecisionTick) {
      if ((me.ki >= 2.1 || me.sparkingMode) && me.beamCooldownTicks === 0 && rng() < cfg.beamFireChance) {
        inp.beamPressed = true;
        return inp;
      }
      if (me.ki >= 1.6 && me.specialCooldownTicks === 0 && rng() < cfg.beamFireChance * 0.95) {
        inp.specialPressed = true;
        return inp;
      }
      if ((me.ki > 0.7 || me.sparkingMode) && rng() < cfg.dashPursuitChance) {
        st.dashUntilTick = tick + Math.round(lerp(18, 42, cfg.skill01));
      } else if ((def.aiStyle === 'tactical_zoner' || def.aiStyle === 'perfect_apex') && me.ki >= 0.8 && rng() < cfg.kiPokeChance) {
        inp.kiBlastTap = true;
      }
    }
    inp.dash = tick < st.dashUntilTick && (me.ki > 0.55 || me.sparkingMode);
    inp.moveZ = 1.0;
    inp.moveX = orbitSign * 0.42;
  } else if (dist > 5.0) {
    if (isDecisionTick) {
      if ((me.ki >= 1.8 || me.sparkingMode) && me.beamCooldownTicks === 0 && rng() < cfg.beamFireChance * 0.75) {
        inp.beamPressed = true;
        return inp;
      }
      if (me.ki >= 1.4 && me.specialCooldownTicks === 0 && dist > 8.5 && rng() < cfg.beamFireChance * 0.85) {
        inp.specialPressed = true;
        return inp;
      }
      if (rival.hitstunTicks > 10 && me.ki >= 0.9 && rng() < cfg.offensiveVanishChance) {
        inp.vanishPressed = true;
        return inp;
      }
      if (me.ki >= 0.4 && rng() < cfg.kiPokeChance) {
        inp.kiBlastTap = true;
      } else if (dist > 11.5 && (me.ki > 0.8 || me.sparkingMode) && rng() < cfg.dashPursuitChance * 0.75) {
        st.dashUntilTick = tick + Math.round(lerp(14, 32, cfg.skill01));
      } else if (me.ki > 0.5 && rng() < 0.16 * cfg.skill01) {
        inp.dashTap = true;
      }
    }
    inp.dash = tick < st.dashUntilTick && (me.ki > 0.6 || me.sparkingMode);
    inp.moveZ = 1.0;
    inp.moveX = orbitSign * 0.55;
  } else {
    // Close range: paced Rush Combo / Grab vs Guard / Heavy Smash with fair pauses between volleys!
    inp.moveX = orbitSign * 0.45;
    if (isDecisionTick) {
      const grabReach = def.grabReachM || 2.35;
      if (rival.state === 'guard' && dist <= grabReach + 0.35 && rng() < cfg.grabVsGuardChance) {
        inp.grabPressed = true;
        return inp;
      }
      const r = rng();
      if (r < cfg.meleeAttackChance) {
        inp.attackPressed = true;
        if (me.comboStep >= 4 && !me.sparkingMode && cfg.breatherTicks > 18) {
          st.breatherUntilTick = tick + Math.round(cfg.breatherTicks * 0.65);
        }
      } else if (r < cfg.meleeAttackChance + cfg.heavySmashChance) {
        inp.heavyHold = true;
        inp.heavyRelease = true;
      } else if (dist <= grabReach && rng() < 0.14 * cfg.skill01) {
        inp.grabPressed = true;
      } else if (me.ki >= 0.35 && rng() < 0.22) {
        inp.dashTap = true;
      }
    }
  }

  return inp;
}
