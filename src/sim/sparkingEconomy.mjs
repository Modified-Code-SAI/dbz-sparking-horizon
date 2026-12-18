/**
 * Sparking! ZERO Combat Economy & Ascension Engine (Zero DOM / Zero Three.js).
 * Sparking! Overdrive (14s), Multi-Tier Transforms (0->1->2), Revenge Counter (2-stock),
 * Dragon Homing Pursuit Chains (`chaseChainCount`), and Dramatic Finish Evaluator.
 */

import { v3, vAdd, vSub, vScale, vNorm, vDist, clamp } from './math3d.mjs';
import { getFighterDef, getFighterTransformTier } from './fightersData.mjs';

export const MAX_SKILL_STOCKS = 5;
export const SPARKING_DURATION_SEC = 14.0;
export const SPARKING_DURATION_TICKS = Math.round(SPARKING_DURATION_SEC * 60); // 840 ticks
export const SPARKING_STOCK_COST = 1;
export const SPARKING_OVERCHARGE_RATE = 2.25;
export const REVENGE_COUNTER_STOCK_COST = 2;
export const STANDARD_CHASE_CHAIN_CAP = 2;
export const SPARKING_CHASE_CHAIN_CAP = 3;

export const DRAMATIC_FINISH_DEFS = Object.freeze([
  { id: 'df_gohan_cell_ring', winnerId: 'gohan', loserId: 'cell', zones: ['cell_games'], minTier: 1, title: 'FATHER-SON SOLAR OBLITERATION', subtitle: 'SSJ2 Gohan erases Super Perfect Cell from the Cell Games Ring!', beamHex: '#38bdf8', cameraPreset: 'dramatic_beam_sky' },
  { id: 'df_goku_frieza_namek', winnerId: 'goku', loserId: 'frieza', zones: ['namek'], minTier: 1, title: 'WRATH OF THE LEGENDARY SUPER SAIYAN', subtitle: 'Goku ends Frieza\'s tyranny above Crumbling Planet Namek!', beamHex: '#fbbf24', cameraPreset: 'dramatic_namek_flare' },
  { id: 'df_trunks_frieza_blade', winnerId: 'trunks', loserId: 'frieza', zones: ['wasteland', 'west_city'], minTier: 0, title: 'SHINING SWORD EXECUTION', subtitle: 'Future Trunks cleaves the Galactic Emperor cleanly in half!', beamHex: '#fde047', cameraPreset: 'dramatic_sword_cleave' },
  { id: 'df_goku_vegeta_earth', winnerId: 'goku', loserId: 'vegeta', zones: ['wasteland'], minTier: 0, title: 'EARTHSHAKER KAMEHAMEHA', subtitle: 'Goku blasts the Saiyan Prince skyward over Gizard Wasteland!', beamHex: '#38bdf8', cameraPreset: 'dramatic_beam_sky' },
  { id: 'df_vegeta_cell_flash', winnerId: 'vegeta', loserId: 'cell', zones: ['cell_games', 'west_city'], minTier: 1, title: 'FINAL FLASH CATACLYSM', subtitle: 'Super Vegeta incinerates Perfect Cell in a pillar of golden light!', beamHex: '#facc15', cameraPreset: 'dramatic_beam_sky' },
  { id: 'df_trunks_cell_future', winnerId: 'trunks', loserId: 'cell', zones: ['west_city', 'cell_games'], minTier: 1, title: 'HOPE OF THE FUTURE FINALE', subtitle: 'Future Trunks avenges West City with Heat Dome annihilation!', beamHex: '#f59e0b', cameraPreset: 'dramatic_city_dawn' },
  { id: 'df_cell_gohan_solar', winnerId: 'cell', loserId: 'gohan', zones: ['cell_games'], minTier: 1, title: 'PERFECT SOLAR ANNIHILATION', subtitle: 'Super Perfect Cell unleashes the Solar Kamehameha across the Earth!', beamHex: '#22d3ee', cameraPreset: 'dramatic_solar_burst' },
]);

export function initSparkingFighterFields(fighter, { teamIndex = 0, isBoss = false } = {}) {
  const def = getFighterDef(fighter.fighterId);
  const maxTier = Array.isArray(def.transformTiers) ? Math.max(1, def.transformTiers.length - 1) : 2;
  fighter.transformTier = fighter.transformTier || 0;
  fighter.maxTransformTier = maxTier;
  fighter.sparkingActive = Boolean(fighter.sparkingMode);
  fighter.sparkingTimerSec = +((fighter.sparkingTicks || 0) / 60).toFixed(3);
  fighter.sparkingCharge01 = fighter.sparkingCharge01 || 0;
  fighter.revengeCounterActive = fighter.state === 'revenge_counter';
  fighter.chaseChainCount = fighter.chaseChainCount || 0;
  fighter.teamIndex = teamIndex;
  fighter.isBoss = Boolean(isBoss);
  return fighter;
}

export function getEffectiveTierMultipliers(fighter) {
  const inferredTier = fighter.transformTier > 0 ? fighter.transformTier : (fighter.isAwakened ? 1 : 0);
  const tierDef = getFighterTransformTier(fighter.fighterId, inferredTier);
  return {
    tier: inferredTier,
    tierDef,
    speedMult: tierDef.speedMult,
    dmgMult: tierDef.dmgMult,
    kiGainMult: tierDef.kiGainMult,
    auraHex: tierDef.auraHex,
    beamName: tierDef.beamName,
    beamHex: tierDef.beamHex,
    electricArcs: Boolean(tierDef.electricArcs),
  };
}

export function stepSparkingTimers(fighter, dt = 1 / 60, isChargingKi = false) {
  if (fighter.sparkingMode && !fighter.sparkingActive) {
    fighter.sparkingActive = true;
    if ((fighter.sparkingTicks || 0) <= 0) fighter.sparkingTicks = SPARKING_DURATION_TICKS;
  } else if (fighter.sparkingActive && !fighter.sparkingMode) {
    fighter.sparkingMode = true;
  }

  fighter.skillAccrual = (fighter.skillAccrual || 0) + dt * (fighter.sparkingActive ? 0.22 : 0.14);
  if (fighter.skillAccrual >= 1.0 && fighter.skillStocks < MAX_SKILL_STOCKS) {
    fighter.skillStocks = Math.min(MAX_SKILL_STOCKS, fighter.skillStocks + 1);
    fighter.skillAccrual -= 1.0;
  }

  if (fighter.sparkingActive || fighter.sparkingMode) {
    fighter.sparkingTicks = Math.max(0, (fighter.sparkingTicks || 0) - 1);
    fighter.sparkingTimerSec = +(fighter.sparkingTicks / 60).toFixed(3);
    if (fighter.sparkingTicks <= 0) {
      fighter.sparkingMode = false;
      fighter.sparkingActive = false;
      fighter.sparkingTimerSec = 0;
      fighter.sparkingCharge01 = 0;
    }
  } else {
    fighter.sparkingTimerSec = 0;
    if (!isChargingKi && (fighter.sparkingCharge01 || 0) > 0) {
      fighter.sparkingCharge01 = Math.max(0, +(fighter.sparkingCharge01 - dt * 0.65).toFixed(4));
    }
  }
  fighter.revengeCounterActive = fighter.state === 'revenge_counter';
}

export function stepSparkingOvercharge(fighter, dt, tick, eventsOut) {
  if (fighter.sparkingActive || fighter.sparkingMode) return false;
  if (fighter.ki < fighter.maxKi - 0.01 || (fighter.skillStocks || 0) < SPARKING_STOCK_COST) return false;

  fighter.sparkingCharge01 = clamp((fighter.sparkingCharge01 || 0) + SPARKING_OVERCHARGE_RATE * dt, 0, 1);
  if (fighter.sparkingCharge01 < 1.0) return false;

  fighter.skillStocks = Math.max(0, fighter.skillStocks - SPARKING_STOCK_COST);
  fighter.sparkingMode = true;
  fighter.sparkingActive = true;
  fighter.sparkingTicks = SPARKING_DURATION_TICKS;
  fighter.sparkingTimerSec = SPARKING_DURATION_SEC;
  fighter.sparkingCharge01 = 1.0;

  const { auraHex } = getEffectiveTierMultipliers(fighter);
  if (eventsOut) {
    eventsOut.push({ type: 'sparking_overdrive', slot: fighter.slot, fighterId: fighter.fighterId, pos: { ...fighter.pos }, durationSec: SPARKING_DURATION_SEC });
    eventsOut.push({
      type: 'sparking_ignite', slot: fighter.slot, fighterId: fighter.fighterId, transformTier: fighter.transformTier || 0,
      durationSec: SPARKING_DURATION_SEC, durationTicks: SPARKING_DURATION_TICKS, pos: { ...fighter.pos }, auraHex, hitstopMs: 52, tick,
    });
  }
  return true;
}

export function tryAscendTransformTier(sim, fighter, hostiles, eventsOut) {
  const curTier = fighter.transformTier > 0 ? fighter.transformTier : (fighter.isAwakened ? 1 : 0);
  const maxTier = fighter.maxTransformTier || 2;
  if (curTier >= maxTier) return false;

  const nextTier = curTier + 1;
  const tierDef = getFighterTransformTier(fighter.fighterId, nextTier);
  const stockCost = tierDef.stockCost || (nextTier === 1 ? 1 : 2);
  if (nextTier === 1) {
    if (fighter.skillStocks >= stockCost) fighter.skillStocks -= stockCost;
    else if (fighter.ki >= 2.0) fighter.ki = Math.max(0, fighter.ki - 1.5);
    else return false;
  } else {
    if (fighter.skillStocks >= stockCost) fighter.skillStocks -= stockCost;
    else if (fighter.skillStocks >= 1 && fighter.ki >= 3.0) { fighter.skillStocks -= 1; fighter.ki = Math.max(0, fighter.ki - 2.0); }
    else return false;
  }

  fighter.transformTier = nextTier;
  fighter.isAwakened = true;
  fighter.state = 'transform';
  fighter.awakeningTicks = 36;
  fighter.invulnTicks = 36;
  fighter.animClip = 'Transform_Awaken';
  fighter.actionSeq = (fighter.actionSeq || 0) + 1;

  for (const h of hostiles) {
    if (!h || h.hp <= 0 || h.state === 'ko' || vDist(fighter.pos, h.pos) >= 11.0) continue;
    const dir = vNorm(vSub(h.pos, fighter.pos), fighter.facingDir);
    h.vel = vAdd(vScale(dir, nextTier >= 2 ? 24.0 : 20.0), v3(0, nextTier >= 2 ? 6.5 : 5.0, 0));
    h.hitstunTicks = Math.max(h.hitstunTicks, 14);
    h.bouncedThisHitstun = false;
  }
  const rockEvs = [];
  sim.destruction?.damageInRadius?.(fighter.pos, 10.5, 190, sim.tick, rockEvs, fighter.slot);
  for (const ev of rockEvs) eventsOut.push(ev);

  eventsOut.push({
    type: 'super_saiyan_transform', slot: fighter.slot, fighterId: fighter.fighterId,
    transformTier: nextTier, awakenedName: tierDef.name, auraHex: tierDef.auraHex, pos: { ...fighter.pos }, hitstopMs: 55,
  });
  eventsOut.push({
    type: 'transform_tier_up', slot: fighter.slot, fighterId: fighter.fighterId, fromTier: curTier, toTier: nextTier,
    tierName: tierDef.name, shortName: tierDef.shortName, electricArcs: Boolean(tierDef.electricArcs),
    auraHex: tierDef.auraHex, beamName: tierDef.beamName, beamHex: tierDef.beamHex, pos: { ...fighter.pos }, hitstopMs: 60, tick: sim.tick,
  });
  return true;
}

export function tryExecuteRevengeCounter(sim, fighter, primaryRival, hostiles, eventsOut) {
  if (sim.matchOver || (fighter.skillStocks || 0) < REVENGE_COUNTER_STOCK_COST) return false;
  fighter.skillStocks -= REVENGE_COUNTER_STOCK_COST;
  fighter.hitstunTicks = 0; fighter.hitstunElapsedTicks = 0; fighter.wallSlamTicks = 0; fighter.skidTicks = 0;
  fighter.ukemiBufferTicks = 0; fighter.comboHitsTaken = 0; fighter.launchChainCount = 0; fighter.chaseChainCount = 0;
  fighter.bouncedThisHitstun = false; fighter.invulnTicks = 16; fighter.state = 'revenge_counter';
  fighter.revengeCounterActive = true; fighter.actionTicks = 0; fighter.actionTotalTicks = 18;
  fighter.animClip = 'Revenge_Counter'; fighter.vel = v3(0, 0, 0); fighter.actionSeq = (fighter.actionSeq || 0) + 1;

  if (primaryRival && vDist(fighter.pos, primaryRival.pos) <= 5.8 && sim.parryBuffer?.slots?.[primaryRival.slot]?.perceptionActive) {
    const stuffEv = sim.parryBuffer.consumeParry(primaryRival.slot, primaryRival, fighter, 'melee_parry');
    fighter.revengeCounterActive = false;
    fighter.invulnTicks = 0;
    if (stuffEv) { stuffEv.stuffedRevenge = true; eventsOut.push(stuffEv); }
    return true;
  }

  let rcDamage = 0;
  for (const h of hostiles) {
    if (!h || h.hp <= 0 || h.state === 'ko' || vDist(fighter.pos, h.pos) > 5.8) continue;
    const dir = vNorm(vSub(h.pos, fighter.pos), fighter.facingDir);
    h.hp = Math.max(1, h.hp - 65); rcDamage = 65; h.lastDamagedAtTick = sim.tick;
    h.vel = vAdd(vScale(dir, 22.0), v3(0, 4.0, 0));
    h.hitstunTicks = 18; h.hitstunElapsedTicks = 0; h.bouncedThisHitstun = false;
    h.state = 'hitstun'; h.animClip = 'Hitstun_Launch'; h.hitstunClip = 'Hitstun_Launch'; h.isFlying = true;
  }

  const def = getFighterDef(fighter.fighterId);
  eventsOut.push({
    type: 'revenge_counter', slot: fighter.slot, victimSlot: primaryRival?.slot ?? (fighter.slot === 0 ? 1 : 0),
    fighterId: fighter.fighterId, damage: rcDamage, pos: { ...fighter.pos }, colorHex: def.auraHex, hitstopMs: 58, tick: sim.tick,
  });
  return true;
}

export function tryExecuteDragonHomingChase(sim, fighter, rival, dt, eventsOut) {
  const maxChains = (fighter.sparkingActive || fighter.sparkingMode) ? SPARKING_CHASE_CHAIN_CAP : STANDARD_CHASE_CHAIN_CAP;
  if (!rival || (fighter.pursuitWindowTicks || 0) <= 0 || rival.hitstunTicks < 10) return false;
  if ((rival.launchChainCount || 0) >= maxChains || fighter.ki < 0.35) return false;

  const def = getFighterDef(fighter.fighterId);
  const dirToRival = vNorm(vSub(rival.pos, fighter.pos), fighter.facingDir);
  fighter.ki = Math.max(0, fighter.ki - 0.35);
  rival.launchChainCount = (rival.launchChainCount || 0) + 1;
  fighter.chaseChainCount = (fighter.chaseChainCount || 0) + 1;
  fighter.pursuitWindowTicks = 0; fighter.pursuitTicks = 22; fighter.state = 'dragon_pursuit';
  fighter.animClip = 'Dragon_Pursuit'; fighter.isFlying = true; fighter.isGrounded = false;
  fighter.actionTicks = 0; fighter.actionSeq = (fighter.actionSeq || 0) + 1;
  fighter.vel = vScale(dirToRival, 54.0 * (def.pursuitSpeedMult || 1.0));
  fighter.pos = vAdd(fighter.pos, vScale(fighter.vel, dt));

  const payload = {
    slot: fighter.slot, targetSlot: rival.slot, fighterId: fighter.fighterId, pos: { ...fighter.pos }, dir: { ...dirToRival },
    chain: rival.launchChainCount, chaseChainCount: fighter.chaseChainCount,
    sparkingBoosted: Boolean(fighter.sparkingActive || fighter.sparkingMode),
    colorHex: fighter.sparkingActive ? '#fde047' : def.auraHex, hitstopMs: 28, tick: sim.tick,
  };
  eventsOut.push({ type: 'dragon_pursuit_start', ...payload });
  eventsOut.push({ type: 'dragon_homing_chase', ...payload });
  return true;
}

export function evaluateDramaticFinish(winner, loser, zoneId, lastFinisherKind = 'ultimate') {
  if (!winner || !loser) return null;
  const heavyOrUltimate =
    lastFinisherKind === 'beam' || lastFinisherKind === 'ultimate' || lastFinisherKind === 'beam_clash' ||
    lastFinisherKind === 'heavy' || lastFinisherKind === 'special' || Boolean(winner.sparkingActive || winner.sparkingMode);
  if (!heavyOrUltimate) return null;

  const tier = winner.transformTier > 0 ? winner.transformTier : (winner.isAwakened ? 1 : 0);
  const match = DRAMATIC_FINISH_DEFS.find(
    (d) => d.winnerId === winner.fighterId && d.loserId === loser.fighterId && d.zones.includes(zoneId) && tier >= d.minTier
  );
  if (!match) return null;

  return {
    eligible: true, finishId: match.id, title: match.title, subtitle: match.subtitle,
    winnerSlot: winner.slot, loserSlot: loser.slot, winnerId: winner.fighterId, loserId: loser.fighterId,
    zoneId, finisherKind: lastFinisherKind, beamHex: match.beamHex, cameraPreset: match.cameraPreset, durationSec: 5.0,
  };
}
