/**
 * Tactical 3D Aerial DBZ CPU AI Controller (`z_fighter`, `super_warrior`, `sparking_master`).
 * Drives 6-DOF altitude matching, Dragon Dash gap-closing, Z-Vanish counter timing,
 * Ki charging, Super Saiyan Awakening, and reactive Mid-Air Beam Clashes!
 */

import { vDist, sampleTerrainHeight, getWaterLevel } from './math3d.mjs';
import { createEmptyInput } from './battleSim.mjs';
import { getFighterDef } from './fightersData.mjs';

const DIFFICULTY_CFG = {
  z_fighter: {
    aggression: 0.42,
    vanishProb: 0.18,
    beamClashCounterProb: 0.55,
    clashMashProb: 0.05,
    guardProb: 0.22,
  },
  super_warrior: {
    aggression: 0.68,
    vanishProb: 0.38,
    beamClashCounterProb: 0.72,
    clashMashProb: 0.08,
    guardProb: 0.38,
  },
  sparking_master: {
    aggression: 0.88,
    vanishProb: 0.62,
    beamClashCounterProb: 0.85,
    clashMashProb: 0.12,
    guardProb: 0.54,
  },
};

export function computeCpuBotInput(sim, slotIdx, difficulty = 'super_warrior', rng = Math.random) {
  const inp = createEmptyInput();
  const me = sim.fighters[slotIdx];
  const rival = sim.fighters[1 - slotIdx];
  if (!me || !rival || sim.matchOver) return inp;

  const cfg = DIFFICULTY_CFG[difficulty] || DIFFICULTY_CFG.super_warrior;
  const def = getFighterDef(me.fighterId);
  const dist = vDist(me.pos, rival.pos);
  const dy = rival.pos.y - me.pos.y;
  const tick = sim.tick;

  // 1. Interactive Beam Clash Mash & Surge!
  if (sim.beamClash.clash.active) {
    if (rng() < cfg.clashMashProb) inp.clashMash = true;
    if (rng() < 0.045 && me.ki >= 0.4) inp.clashSurge = true;
    return inp;
  }

  // 2. React to opponent's incoming Super Beam -> Fire Counter-Beam to trigger Mid-Air BEAM CLASH!
  const rivalBeam = sim.beamClash.beams.find((b) => b.ownerSlot === rival.slot);
  if ((rival.state === 'beam_charge' || rivalBeam) && dist >= 7.0 && dist <= 75.0) {
    if (me.ki >= 1.5 && me.beamCooldownTicks === 0 && rng() < cfg.beamClashCounterProb) {
      inp.beamPressed = true;
      return inp;
    }
    if (rng() < cfg.vanishProb && (me.ki >= 0.75 || me.skillStocks >= 1)) {
      inp.vanishPressed = true;
      return inp;
    }
    inp.guardHold = true;
    return inp;
  }

  // 3. Z-Vanish Counter Timing when rival is actively swinging in melee range OR counter-vanishing!
  const rivalAttacking =
    rival.state === 'attack_rush' || rival.state === 'attack_heavy' || rival.state === 'z_vanish_strike';
  if ((rivalAttacking && dist < 4.4) || me.vanishWindowTicks > 0) {
    if ((me.ki >= 0.75 || me.skillStocks >= 1) && rng() < cfg.vanishProb * 0.45) {
      inp.vanishPressed = true;
      return inp;
    }
    if (rng() < cfg.guardProb) {
      inp.guardHold = true;
      return inp;
    }
  }

  // 4. Super Saiyan / Golden Awakening when Ki >= 2.2 and safe distance!
  if (!me.isAwakened && (me.ki >= 2.2 || me.skillStocks >= 2) && dist > 6.5 && (tick % 35 === 0) && rng() < 0.55) {
    inp.transformPressed = true;
    return inp;
  }

  // 5. Charge Ki when low and safely spaced
  if (me.ki < 1.35 && dist > 16.0 && !rivalAttacking) {
    inp.chargeHold = true;
    return inp;
  }

  // 6. 3D Altitude & Open-World Flight Navigation (soar into sky, dive toward valleys/water)
  const floorY = Math.max(sampleTerrainHeight(sim.zoneId, me.pos.x, me.pos.z), getWaterLevel(sim.zoneId));
  const desiredY = Math.max(floorY + 3.5, rival.pos.y + Math.sin(tick * 0.025 + slotIdx * 2.1) * 5.0);
  if (desiredY - me.pos.y > 2.2) inp.ascend = true;
  else if (me.pos.y - desiredY > 3.0) inp.dive = true;

  // Periodic cinematic orbit strafing in 3D space
  const orbitSign = Math.sin(tick * 0.018 + slotIdx * 1.7) >= 0 ? 1 : -1;

  // 7. Distance-band tactical decisions
  if (dist > 22.0) {
    // Far range: Dragon Dash pursuit, or fire Super Beam / Ki Volley
    if (me.ki >= 2.1 && me.beamCooldownTicks === 0 && rng() < 0.032 * cfg.aggression) {
      inp.beamPressed = true;
    } else if (def.aiStyle === 'tactical_zoner' && me.ki >= 0.8 && rng() < 0.14) {
      inp.kiBlastTap = true;
      inp.moveX = orbitSign * 0.8;
    } else {
      inp.dash = me.ki > 0.65;
      inp.moveZ = 1.0;
      inp.moveX = orbitSign * 0.35;
    }
  } else if (dist > 5.2) {
    // Mid range: Close in with flight/Z-step, poke with Ki Blasts, or unleash Super Beam
    if (me.ki >= 1.8 && me.beamCooldownTicks === 0 && rng() < 0.024 * cfg.aggression) {
      inp.beamPressed = true;
    } else if (rival.hitstunTicks > 10 && me.ki >= 0.9 && rng() < 0.25) {
      inp.vanishPressed = true; // Offensive Z-Vanish follow-up!
    } else if (rng() < 0.065 && me.ki >= 0.4) {
      inp.kiBlastTap = true;
      inp.moveX = orbitSign;
    } else {
      inp.moveZ = 1.0;
      inp.moveX = orbitSign * 0.55;
      if (rng() < 0.05 && me.ki > 0.5) inp.dashTap = true;
      if (dist > 11.0 && me.ki > 0.8) inp.dash = true;
    }
  } else {
    // Close range: 5-hit Rush Combo, Charged Heavy Smash, or defensive Z-Step
    inp.moveX = orbitSign * 0.4;
    if (rng() < 0.28 * cfg.aggression) {
      inp.attackPressed = true;
    } else if (rng() < 0.06 * cfg.aggression) {
      inp.heavyHold = true;
      inp.heavyRelease = true;
    } else if (rng() < 0.05 && me.ki >= 0.35) {
      inp.dashTap = true;
    }
  }

  return inp;
}
