/**
 * Adaptive & Human-Paced Tactical 3D Aerial DBZ CPU AI Controller.
 *
 * Accepts either a continuous `skill01` rating (`0.00..1.00`, driven by `DynamicDifficultyDirector`)
 * or a preset string (`'dynamic'`, `'z_fighter'`, `'super_warrior'`, `'sparking_master'`).
 *
 * Key Fairness Upgrades:
 *  - Evaluates defensive reactions (Guard, Z-Vanish, Beam Counter) ONCE per incoming attack/beam
 *    window after a human-realistic reaction delay instead of re-rolling 60 times/sec!
 *  - Inserts natural post-combo / post-launch breathing pauses so struggling players get clear
 *    windows to recover, charge Ki, land combos, and mount comebacks.
 *  - 100% deterministic (uses only `sim.tick`, `sim._cpuState`, and the injected seeded `rng`).
 */

import { vDist, clamp, sampleTerrainHeight, getWaterLevel, isInsideTournamentRing } from './math3d.mjs';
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
    // New Sparking combat mechanics scaled smoothly by DDA skill01
    pursuitChance: lerp(0.14, 0.74, skill01),
    swayChance: lerp(0.05, 0.34, skill01),
    reflectChance: lerp(0.06, 0.50, skill01),
    grabVsGuardChance: lerp(0.14, 0.70, skill01),
    throwTechChance: lerp(0.08, 0.58, skill01),
    ukemiChance: lerp(0.15, 0.82, skill01),
    revengeCounterChance: lerp(0.10, 0.56, skill01),
    // v16 Sparking! ZERO counterplay & flank mechanics
    parryChance: lerp(0.06, 0.44, skill01),
    zBurstChance: lerp(0.05, 0.34, skill01),
  };
}

function getCpuSlotState(sim, slotIdx) {
  if (!sim._cpuState) sim._cpuState = [{}, {}, {}];
  while (sim._cpuState.length <= slotIdx) sim._cpuState.push({});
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
    st.rivalMashStreak = 0;
    st.lastRivalSeq = -1;
    st.lastRivalVarietyTick = -999;
  }
  return st;
}

function applyArchetypeTuning(cfg, def) {
  const arch = def?.archetype || 'rushdown';
  if (arch === 'zoner_pride') {
    return { ...cfg, kiPokeChance: Math.min(0.85, cfg.kiPokeChance * 1.32), beamFireChance: Math.min(0.65, cfg.beamFireChance * 1.25) };
  }
  if (arch === 'strategist') {
    return { ...cfg, swayChance: Math.min(0.65, cfg.swayChance * 1.35), parryChance: Math.min(0.70, cfg.parryChance * 1.3), grabVsGuardChance: Math.min(0.92, cfg.grabVsGuardChance * 1.28) };
  }
  if (arch === 'emperor_sniper') {
    return { ...cfg, kiPokeChance: Math.min(0.85, cfg.kiPokeChance * 1.35), zBurstChance: Math.min(0.60, cfg.zBurstChance * 1.25) };
  }
  if (arch === 'sword_vanguard') {
    return { ...cfg, parryChance: Math.min(0.68, cfg.parryChance * 1.22), meleeAttackChance: Math.min(0.94, cfg.meleeAttackChance * 1.1) };
  }
  if (arch === 'prodigy_burst') {
    return { ...cfg, pursuitChance: Math.min(0.90, cfg.pursuitChance * 1.22), meleeAttackChance: Math.min(0.95, cfg.meleeAttackChance * 1.12) };
  }
  if (arch === 'adaptive_mimic') {
    return {
      ...cfg,
      parryChance: Math.min(0.72, cfg.parryChance * 1.22),
      beamFireChance: Math.min(0.60, cfg.beamFireChance * 1.18),
      zBurstChance: Math.min(0.62, cfg.zBurstChance * 1.20),
      pursuitChance: Math.min(0.88, cfg.pursuitChance * 1.18),
      kiPokeChance: Math.min(0.75, cfg.kiPokeChance * 1.15),
      grabVsGuardChance: Math.min(0.88, cfg.grabVsGuardChance * 1.18),
    };
  }
  return { ...cfg, zBurstChance: Math.min(0.55, cfg.zBurstChance * 1.15) };
}

function resolveBotRival(sim, me, slotIdx) {
  if (!sim?.fighters?.length) return null;
  if (sim.fighters.length === 2) return sim.fighters[1 - slotIdx] || null;
  const hostiles = sim.fighters.filter(
    (f) => f && f.slot !== slotIdx && (f.teamIndex ?? (f.slot === 0 ? 0 : 1)) !== (me.teamIndex ?? (slotIdx === 0 ? 0 : 1)) && f.hp > 0 && f.state !== 'ko'
  );
  if (!hostiles.length) {
    return sim.fighters.find((f) => f && f.slot !== slotIdx) || null;
  }
  let best = hostiles[0];
  let bestDist = vDist(me.pos, best.pos);
  for (let i = 1; i < hostiles.length; i++) {
    const d = vDist(me.pos, hostiles[i].pos);
    if (d < bestDist) {
      best = hostiles[i];
      bestDist = d;
    }
  }
  return best;
}

/**
 * Seamless DDA AI Bot Backfill takeover when a remote multiplayer peer disconnects mid-match.
 */
export function computeDisconnectTakeoverInput(sim, slotIdx, difficultyOrSkill = 'dynamic', rng = Math.random) {
  return computeCpuBotInput(sim, slotIdx, difficultyOrSkill, rng);
}

export function computeCpuBotInput(sim, slotIdx, difficultyOrSkill = 'super_warrior', rng = Math.random) {
  const inp = createEmptyInput();
  const me = sim.fighters[slotIdx];
  const rival = me ? resolveBotRival(sim, me, slotIdx) : null;
  if (!me || !rival || sim.matchOver || me.hp <= 0 || me.state === 'ko') return inp;

  const def = getFighterDef(me.fighterId);
  const cfg = applyArchetypeTuning(resolveBotProfile(difficultyOrSkill), def);
  const st = getCpuSlotState(sim, slotIdx);
  const dist = vDist(me.pos, rival.pos);
  const tick = sim.tick;
  const orbitSign = Math.sin(tick * 0.018 + slotIdx * 1.7) >= 0 ? 1 : -1;

  // Track rival predictable button-mashing so CPU punishes degenerate attack-spam cleanly!
  if (rival.state === 'guard' || rival.state === 'super_perception' || rival.state === 'beam_charge' || rival.state === 'special_cast' || rival.state === 'z_vanish_strike' || rival.state === 'z_burst_flank' || rival.state === 'dragon_dash') {
    st.rivalMashStreak = Math.max(0, (st.rivalMashStreak || 0) - 2);
    st.lastRivalVarietyTick = tick;
  } else if (rival.state === 'attack_rush' && rival.actionSeq !== st.lastRivalSeq) {
    st.lastRivalSeq = rival.actionSeq;
    const noVarietyRecently = tick - (st.lastRivalVarietyTick ?? -999) > 48;
    st.rivalMashStreak = noVarietyRecently ? Math.min(12, (st.rivalMashStreak || 0) + 1) : 1;
  }

  // 0. RAID BOSS AI PHASE & TELEGRAPH OVERRIDE
  if (sim.raidBoss?.isBossSlot?.(slotIdx)) {
    // Full 4.5s Stagger-Break punish window: boss cannot attack/block while staggered!
    if (sim.raidBoss.staggeredTicks > 0) return inp;

    // Telegraph charging stance (Gold = parryable/vanishable, Red = unblockable, Cyan = Solar Kamehameha Beam-Clash!)
    if (sim.raidBoss.telegraphKind === 'gold' || sim.raidBoss.telegraphKind === 'red' || sim.raidBoss.telegraphKind === 'cyan') {
      inp.moveZ = sim.raidBoss.telegraphKind === 'cyan' ? (dist < 10.0 ? -0.55 : 0) : (dist > 5.0 ? 0.45 : 0);
      if (me.pos.y < rival.pos.y - 2.0) inp.ascend = true;
      else if (me.pos.y > rival.pos.y + 2.5) inp.dive = true;
      return inp;
    }

    // Telegraph release frame -> unleash telegraphed Cyan / Red / Gold boss attack!
    if (sim.raidBoss.pendingReleaseKind === 'cyan') {
      sim.raidBoss.consumePendingRelease();
      if (me.ki < 1.6) me.ki = 1.6;
      if (me.beamCooldownTicks === 0) {
        inp.beamPressed = true;
        return inp;
      }
    }
    if (sim.raidBoss.pendingReleaseKind === 'red') {
      if (dist > 8.0 && me.ki >= 1.5 && me.beamCooldownTicks === 0) {
        sim.raidBoss.consumePendingRelease();
        inp.beamPressed = true;
        return inp;
      }
      if (dist <= 8.5) {
        inp.heavyHold = true;
        inp.heavyRelease = true;
        inp.finisherDir = -1;
        return inp;
      }
      inp.dash = true;
      inp.moveZ = 1.0;
      return inp;
    }
    if (sim.raidBoss.pendingReleaseKind === 'gold') {
      sim.raidBoss.consumePendingRelease();
      if (dist > 7.0 && me.ki >= 1.0) {
        inp.zBurstPressed = true;
      } else {
        inp.attackPressed = true;
        inp.finisherDir = def.preferredFinisherDir || 0;
      }
      return inp;
    }
  }

  // 0a. TRAINING DOJO DUMMY BEHAVIORS (stand | guard | auto_vanish | counter | active_cpu)
  if (sim.matchRules?.rules?.trainingMode && slotIdx === 1) {
    const beh = sim.matchRules.rules.trainingDummyBehavior || 'stand';
    if (beh === 'stand') return inp;
    if (beh === 'guard') {
      inp.guardHold = true;
      return inp;
    }
    if (beh === 'auto_vanish') {
      const incoming = rival.state === 'attack_rush' || rival.state === 'attack_heavy' || rival.state === 'beam_fire';
      if (incoming && dist < 5.0) inp.vanishPressed = true;
      else inp.guardHold = true;
      return inp;
    }
    if (beh === 'counter') {
      if (dist < 4.2 && tick % 24 === 0) inp.attackPressed = true;
      else if (dist > 6.5) inp.moveZ = 0.65;
      return inp;
    }
    // 'active_cpu' falls through to standard adaptive bot AI!
  }

  // 0b. WORLD TOURNAMENT RING-OUT SAFETY: if knocked near/outside ring edge, ascend & steer back inside!
  if (sim.zoneId === 'tournament' && sim.matchRules?.rules?.ringOutEnabled && !isInsideTournamentRing(me.pos.x, me.pos.z)) {
    inp.ascend = true;
    inp.dash = me.ki > 0.6;
    const toCenterDist = Math.hypot(me.pos.x, me.pos.z) || 1;
    const towardX = -me.pos.x / toCenterDist;
    const towardZ = -me.pos.z / toCenterDist;
    const fwdX = Math.sin(me.yaw);
    const fwdZ = Math.cos(me.yaw);
    const rightX = -fwdZ;
    const rightZ = fwdX;
    inp.moveZ = clamp(towardX * fwdX + towardZ * fwdZ, -1, 1);
    inp.moveX = clamp(towardX * rightX + towardZ * rightZ, -1, 1);
    return inp;
  }

  // 0c. TEAM BATTLE TACTICAL TAG-SWITCH: CPU swaps out when wounded below 34% HP and a fresh teammate is waiting!
  if (sim.teamBattle?.isTeamBattle?.() && me.hp < me.maxHp * 0.34 && dist > 9.0 && tick % 90 === 0) {
    const nextIdx = sim.teamBattle.findNextAliveIndex(slotIdx);
    if (nextIdx >= 0 && sim.teamBattle.canTagSwitch(sim, slotIdx, nextIdx) && rng() < 0.55) {
      inp.tagSwitchSlot = nextIdx;
      return inp;
    }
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

  // 2. React to opponent's incoming Super Beam or Cyan Solar Kamehameha Telegraph — evaluated AT MOST ONCE per beam!
  const rivalBeam = sim.beamClash.beams.find((b) => b.ownerSlot === rival.slot);
  const rivalCyanTelegraph = sim.raidBoss?.isCyanClashableActive?.(rival.slot);
  if ((rival.state === 'beam_charge' || rivalBeam || rivalCyanTelegraph) && dist >= 7.0 && dist <= 75.0) {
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
      if (roll < cfg.beamCounterChance + cfg.vanishChance * 0.5 + cfg.guardChance) {
        st.guardUntilTick = tick + 22;
      }
    }
    if (tick < st.guardUntilTick) {
      inp.guardHold = true;
      return inp;
    }
  }

  // 3. Per-Attack Defensive Reaction (Z-Vanish / Sonic Sway / Guard) — evaluated ONCE per attack step!
  const rivalAttacking =
    rival.state === 'attack_rush' || rival.state === 'attack_heavy' || rival.state === 'z_vanish_strike';
  const reactRange = lerp(4.6, 6.8, cfg.skill01);
  if ((rivalAttacking && dist < reactRange) || me.vanishWindowTicks > 0) {
    const attackKey = me.vanishWindowTicks > 0
      ? `cv_${Math.floor(tick / 12)}`
      : `${rival.state}_${rival.comboStep}_${rival.actionSeq || Math.floor(tick / 8)}`;
    const elapsedInSwing = Math.max(0, (rival.actionTotalTicks || 12) - (rival.actionTicks || 0));
    const reactedDelayPassed =
      me.vanishWindowTicks > 0 || elapsedInSwing >= Math.min(cfg.reactionDelayTicks, 4);

    if (reactedDelayPassed && st.lastAttackReactKey !== attackKey) {
      st.lastAttackReactKey = attackKey;
      const roll = rng();
      const mashPunishBoost = (st.rivalMashStreak || 0) >= 3 ? 0.45 : 0.0;
      const effParry = Math.min(0.82, cfg.parryChance + mashPunishBoost);
      if (me.vanishWindowTicks === 0 && me.ki >= 0.4 && roll < effParry) {
        inp.perceptionHold = true;
        return inp;
      }
      if ((me.ki >= 0.75 || me.skillStocks >= 1) && roll < effParry + cfg.vanishChance) {
        inp.vanishPressed = true;
        return inp;
      }
      if (me.swayCooldownTicks === 0 && roll < effParry + cfg.vanishChance + cfg.swayChance) {
        inp.guardHold = true;
        inp.moveX = orbitSign * 0.85;
        return inp;
      }
      if (roll < effParry + cfg.vanishChance + cfg.swayChance + cfg.guardChance) {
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

  // 8. Distance-band tactical decisions (paced on decision cadence!)
  if (dist > 22.0) {
    if (isDecisionTick) {
      if (me.ki >= 2.1 && me.beamCooldownTicks === 0 && rng() < cfg.beamFireChance) {
        inp.beamPressed = true;
        return inp;
      }
      if (me.ki >= 1.6 && me.specialCooldownTicks === 0 && rng() < cfg.beamFireChance * 0.95) {
        inp.specialPressed = true;
        return inp;
      }
      if (me.ki > 0.7 && rng() < cfg.dashPursuitChance) {
        st.dashUntilTick = tick + Math.round(lerp(18, 42, cfg.skill01));
      } else if (def.aiStyle === 'tactical_zoner' && me.ki >= 0.8 && rng() < cfg.kiPokeChance) {
        inp.kiBlastTap = true;
      }
    }
    inp.dash = tick < st.dashUntilTick && me.ki > 0.55;
    inp.moveZ = 1.0;
    inp.moveX = orbitSign * 0.42;
  } else if (dist > 5.0) {
    if (isDecisionTick) {
      if (me.ki >= 1.8 && me.beamCooldownTicks === 0 && rng() < cfg.beamFireChance * 0.75) {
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
      if (me.ki >= 1.2 && dist >= 7.0 && dist <= 22.0 && rng() < cfg.zBurstChance * 0.65) {
        inp.zBurstPressed = true;
        inp.moveX = orbitSign;
        return inp;
      }
      if (me.ki >= 0.4 && rng() < cfg.kiPokeChance) {
        inp.kiBlastTap = true;
      } else if (dist > 11.5 && me.ki > 0.8 && rng() < cfg.dashPursuitChance * 0.75) {
        st.dashUntilTick = tick + Math.round(lerp(14, 32, cfg.skill01));
      } else if (me.ki > 0.5 && rng() < 0.16 * cfg.skill01) {
        inp.dashTap = true;
      }
    }
    inp.dash = tick < st.dashUntilTick && me.ki > 0.6;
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
        if (me.comboStep >= 4) {
          inp.finisherDir = def.preferredFinisherDir ?? 0;
          if (cfg.breatherTicks > 18 && (st.rivalMashStreak || 0) < 3) {
            st.breatherUntilTick = tick + Math.round(cfg.breatherTicks * 0.65);
          }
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
