/**
 * Deterministic Destructible Rock Formation & Debris Physics System.
 * Spawns 18 formations per zone (`wasteland` mesas/arches, `namek` crag spires/ajisa trees).
 * Supports swept collision push-out AND dynamic knockback/beam shattering (`+35` crash damage).
 */

import { sampleTerrainHeight, v3, vNorm, vScale, vSub, vLen } from './math3d.mjs';
import { createSeededRng, rngRange } from './prng.mjs';

export const ROCK_SHATTER_THRESHOLD_MPS = 22.0;

export class DestructibleFormationSystem {
  constructor(zoneId = 'wasteland', seed = 4201) {
    this.zoneId = zoneId;
    this.seed = seed;
    this.formations = [];
    this.reset(zoneId, seed);
  }

  reset(zoneId = this.zoneId, seed = this.seed) {
    this.zoneId = zoneId;
    this.seed = seed;
    this.shatteredCount = 0;
    const rng = createSeededRng(seed + (zoneId === 'namek' ? 997 : zoneId === 'tournament' ? 541 : zoneId === 'time_chamber' ? 773 : 101));
    this.formations = [];

    if (zoneId === 'tournament') {
      // Hero Tenkaichi Budokai Dragon Gate Pavilion standing cleanly north of the 33m x 33m ring!
      const archY = sampleTerrainHeight(zoneId, 0, -28);
      this.formations.push({
        id: 'tournament_hero_landmark',
        kind: 'tournament_arch',
        pos: v3(0, +archY.toFixed(2), -28),
        yaw: 0.0,
        scale: 1.25,
        radius: 6.8,
        height: 14.0,
        hp: 260,
        maxHp: 260,
        intact: true,
        shatteredAtTick: -1,
        debrisImpulses: [],
      });
      // Perimeter destructible tournament marble pillars outside the ring slab (single grand north entrance arch only — zero duplicate arches!)
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2 + 0.26;
        const dist = i % 2 === 0 ? 31.0 : 44.0;
        const x = Math.cos(ang) * dist;
        const z = Math.sin(ang) * dist;
        if (Math.hypot(x, z + 28) < 12.0) continue;
        const y = sampleTerrainHeight(zoneId, x, z);
        this.formations.push({
          id: `tournament_col_${i}`,
          kind: 'sandstone_outcrop',
          pos: v3(+x.toFixed(2), +y.toFixed(2), +z.toFixed(2)),
          yaw: +(ang + Math.PI * 0.5).toFixed(3),
          scale: 0.42,
          radius: 2.2,
          height: 5.2,
          hp: 90,
          maxHp: 90,
          intact: true,
          shatteredAtTick: -1,
          debrisImpulses: [],
        });
      }
      return;
    }

    if (zoneId === 'time_chamber') {
      // Iconic Hyperbolic Time Chamber Domed Sanctuary & Hourglass Pavilion looming heroically at z=-24!
      const domeY = sampleTerrainHeight(zoneId, 0, -24);
      this.formations.push({
        id: 'time_chamber_hero_landmark',
        kind: 'time_chamber_dome',
        pos: v3(0, +domeY.toFixed(2), -24),
        yaw: 0.0,
        scale: 1.48,
        radius: 9.2,
        height: 16.5,
        hp: 340,
        maxHp: 340,
        intact: true,
        shatteredAtTick: -1,
        debrisImpulses: [],
      });
      // Outer symmetrical sanctuary hourglass pillars flanking the training expanse
      const coords = [
        [-28, -36], [28, -36], [-44, -10], [44, -10], [-42, 26], [42, 26], [-22, 48], [22, 48],
      ];
      coords.forEach(([x, z], idx) => {
        const y = sampleTerrainHeight(zoneId, x, z);
        this.formations.push({
          id: `time_chamber_pillar_${idx}`,
          kind: 'sandstone_outcrop',
          pos: v3(x, +y.toFixed(2), z),
          yaw: +(idx * 0.78).toFixed(3),
          scale: 0.48,
          radius: 2.6,
          height: 7.4,
          hp: 110,
          maxHp: 110,
          intact: true,
          shatteredAtTick: -1,
          debrisImpulses: [],
        });
      });
      return;
    }

    // 1. Hero Landmark right behind central arena (100% shootable & shatterable!)
    const heroY = sampleTerrainHeight(zoneId, 0, -24);
    this.formations.push({
      id: `${zoneId}_hero_landmark`,
      kind: zoneId === 'wasteland' ? 'rock_arch' : 'namek_crag_spire',
      pos: v3(0, +heroY.toFixed(2), -24),
      yaw: zoneId === 'wasteland' ? 0.14 : 0.22,
      scale: zoneId === 'wasteland' ? 1.15 : 1.18,
      radius: zoneId === 'wasteland' ? 6.2 : 5.5,
      height: zoneId === 'wasteland' ? 15.5 : 22.0,
      hp: 220,
      maxHp: 220,
      intact: true,
      shatteredAtTick: -1,
      debrisImpulses: [],
    });

    // 2. 18 major arena ring formations around the central aerial arena (clear central 24m spawn bowl)
    const rings = [
      { count: 6, rMin: 26, rMax: 52 },
      { count: 6, rMin: 62, rMax: 108 },
      { count: 6, rMin: 118, rMax: 168 },
    ];

    let idx = 0;
    for (let rIdx = 0; rIdx < rings.length; rIdx++) {
      const ring = rings[rIdx];
      for (let k = 0; k < ring.count; k++) {
        const baseAngle = (k / ring.count) * Math.PI * 2 + rIdx * 0.45 + rngRange(rng, -0.22, 0.22);
        const dist = rngRange(rng, ring.rMin, ring.rMax);
        const x = Math.cos(baseAngle) * dist;
        const z = Math.sin(baseAngle) * dist;
        const y = sampleTerrainHeight(zoneId, x, z);

        const isArchOrTree = (idx % 3 === 1);
        let kind = 'mesa_pillar';
        let radius = rngRange(rng, 3.4, 5.2);
        let height = rngRange(rng, 13.0, 24.0);
        let maxHp = 150;

        if (zoneId === 'wasteland') {
          kind = isArchOrTree ? 'rock_arch' : 'mesa_pillar';
          if (kind === 'rock_arch') {
            radius = rngRange(rng, 5.2, 6.8);
            height = rngRange(rng, 12.0, 17.5);
            maxHp = 180;
          }
        } else {
          kind = isArchOrTree ? 'namek_ajisa_tree' : 'namek_crag_spire';
          if (kind === 'namek_ajisa_tree') {
            radius = rngRange(rng, 3.0, 4.2);
            height = rngRange(rng, 10.5, 14.5);
            maxHp = 110;
          } else {
            radius = rngRange(rng, 3.6, 5.0);
            height = rngRange(rng, 15.0, 26.0);
            maxHp = 165;
          }
        }

        this.formations.push({
          id: `${zoneId}_form_${idx}`,
          kind,
          pos: v3(+x.toFixed(2), +y.toFixed(2), +z.toFixed(2)),
          yaw: +(baseAngle + rngRange(rng, -0.8, 0.8)).toFixed(3),
          scale: +(rngRange(rng, 0.88, 1.24)).toFixed(3),
          radius: +radius.toFixed(2),
          height: +height.toFixed(2),
          hp: maxHp,
          maxHp,
          intact: true,
          shatteredAtTick: -1,
          debrisImpulses: [],
        });
        idx++;
      }
    }

    // 3. 35 mid/foreground destructible sandstone outcrops & Namek Ajisa trees (total = 54 shootable landmarks!)
    let outIdx = 0;
    let attempts = 0;
    while (outIdx < 35 && attempts < 220) {
      attempts++;
      const ang = (outIdx / 35) * Math.PI * 2 + rngRange(rng, -0.25, 0.25);
      const dist = rngRange(rng, 16.5, 145.0);
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist;
      // Keep clear of hero landmark at (0, -24) and fighter spawn lanes
      if (Math.hypot(x, z + 24) < 8.5) continue;
      const y = sampleTerrainHeight(zoneId, x, z);
      if (y < -2.6) continue; // Don't bury underwater in deep river/sea floor

      const isTree = zoneId === 'namek' && outIdx % 3 !== 0;
      const kind = isTree ? 'namek_ajisa_tree' : 'sandstone_outcrop';
      const radius = isTree ? rngRange(rng, 2.5, 3.4) : rngRange(rng, 2.2, 3.2);
      const height = isTree ? rngRange(rng, 7.5, 11.0) : rngRange(rng, 3.8, 6.8);
      const maxHp = isTree ? 80 : 70;
      const scale = isTree ? rngRange(rng, 0.68, 0.94) : rngRange(rng, 0.36, 0.56);

      this.formations.push({
        id: `${zoneId}_prop_${outIdx}`,
        kind,
        pos: v3(+x.toFixed(2), +y.toFixed(2), +z.toFixed(2)),
        yaw: +(rngRange(rng, 0, Math.PI * 2)).toFixed(3),
        scale: +scale.toFixed(3),
        radius: +radius.toFixed(2),
        height: +height.toFixed(2),
        hp: maxHp,
        maxHp,
        intact: true,
        shatteredAtTick: -1,
        debrisImpulses: [],
      });
      outIdx++;
    }
  }

  /**
   * Resolves fighter capsule collision vs intact rock formations.
   * If fighter is in high-speed knockback (`speed >= ROCK_SHATTER_THRESHOLD_MPS`),
   * shatters the rock formation dynamically and awards crash impulse + event!
   */
  resolveFighterCollision(fighter, tick, eventsOut) {
    const fRadius = 0.85;
    const speed = vLen(fighter.vel);
    let shatteredAny = false;
    let wallImpact = null;

    for (const form of this.formations) {
      if (!form.intact) continue;
      if (fighter.pos.y > form.pos.y + form.height + 0.8) continue;
      if (fighter.pos.y + 1.8 < form.pos.y - 1.5) continue;

      const dx = fighter.pos.x - form.pos.x;
      const dz = fighter.pos.z - form.pos.z;
      const distXZ = Math.hypot(dx, dz);
      const minDist = form.radius + fRadius;

      if (distXZ < minDist) {
        const shouldShatter =
          (fighter.hitstunTicks > 0 && speed >= ROCK_SHATTER_THRESHOLD_MPS) ||
          (fighter.state === 'dragon_dash' && speed >= 38.0 && form.hp <= 130);

        if (shouldShatter) {
          const dir = vNorm(fighter.vel, { x: dx, y: 0.25, z: dz });
          this.shatterFormation(form, dir, tick, eventsOut, fighter.slot);
          if (fighter.hitstunTicks > 0) {
            fighter.hp = Math.max(0, fighter.hp - 35);
            fighter.hitstunTicks = Math.max(fighter.hitstunTicks, 24);
            // Wall-crash damping with slight rebound
            fighter.vel.x *= 0.42;
            fighter.vel.y = Math.max(fighter.vel.y * 0.4, 3.5);
            fighter.vel.z *= 0.42;
          }
          shatteredAny = true;
        } else {
          // Smooth slide push-out around intact rock pillar + report sub-shatter wall impact
          const horizSpeed = Math.hypot(fighter.vel.x, fighter.vel.z);
          const nx = distXZ > 1e-4 ? dx / distXZ : 1.0;
          const nz = distXZ > 1e-4 ? dz / distXZ : 0.0;
          fighter.pos.x = form.pos.x + nx * minDist;
          fighter.pos.z = form.pos.z + nz * minDist;
          const vn = fighter.vel.x * nx + fighter.vel.z * nz;
          if (vn < -1.0 && !wallImpact) {
            wallImpact = {
              formationId: form.id,
              normal: v3(nx, 0, nz),
              horizSpeed,
              pos: v3(fighter.pos.x, fighter.pos.y, fighter.pos.z),
            };
          }
          if (vn < 0) {
            fighter.vel.x -= nx * vn;
            fighter.vel.z -= nz * vn;
          }
        }
      }
    }
    return { shattered: shatteredAny, wallImpact };
  }

  /**
   * Tests a Ki Blast, Death Beam, or Special projectile point against intact destructible landmarks.
   * Chips rock HP with `formation_damaged` visual shake/sparks, and shatters cleanly when HP <= 0!
   */
  damageAtPoint(point, hitRadius, damage, impactDir, tick, eventsOut, causeSlot = -1) {
    for (const form of this.formations) {
      if (!form.intact) continue;
      if (point.y < form.pos.y - 1.5 || point.y > form.pos.y + form.height + hitRadius) continue;
      const dx = point.x - form.pos.x;
      const dz = point.z - form.pos.z;
      if (Math.hypot(dx, dz) <= form.radius + hitRadius) {
        form.hp -= damage;
        if (form.hp <= 0) {
          this.shatterFormation(form, impactDir || v3(0, 0.35, 1), tick, eventsOut, causeSlot);
          return { hit: true, shattered: true, form };
        }
        if (eventsOut) {
          eventsOut.push({
            type: 'formation_damaged',
            formationId: form.id,
            kind: form.kind,
            pos: { ...point },
            basePos: { ...form.pos },
            hp: form.hp,
            maxHp: form.maxHp,
            causeSlot,
          });
        }
        return { hit: true, shattered: false, form };
      }
    }
    return { hit: false, shattered: false, form: null };
  }

  /**
   * Shatters any intact formations intersecting a blast sphere (Awakening, Beam Explosion, Charged Smash).
   */
  damageInRadius(centerPos, blastRadius, damage, tick, eventsOut, causeSlot = -1) {
    let count = 0;
    for (const form of this.formations) {
      if (!form.intact) continue;
      const formMid = v3(form.pos.x, form.pos.y + form.height * 0.45, form.pos.z);
      const d = vLen(vSub(formMid, centerPos));
      if (d <= blastRadius + form.radius) {
        form.hp -= damage;
        if (form.hp <= 0) {
          const dir = vNorm(vSub(formMid, centerPos), { x: 0, y: 0.6, z: 1 });
          this.shatterFormation(form, dir, tick, eventsOut, causeSlot);
          count++;
        }
      }
    }
    return count;
  }

  /**
   * Tests a Super Beam ray segment against intact rock formations, blasting through them cleanly!
   */
  damageAlongRay(origin, dir, length, beamRadius, tick, eventsOut, causeSlot = -1) {
    let count = 0;
    for (const form of this.formations) {
      if (!form.intact) continue;
      const formMid = v3(form.pos.x, form.pos.y + form.height * 0.45, form.pos.z);
      const toForm = vSub(formMid, origin);
      const proj = toForm.x * dir.x + toForm.y * dir.y + toForm.z * dir.z;
      if (proj < -form.radius || proj > length + form.radius) continue;
      const closest = {
        x: origin.x + dir.x * Math.max(0, Math.min(length, proj)),
        y: origin.y + dir.y * Math.max(0, Math.min(length, proj)),
        z: origin.z + dir.z * Math.max(0, Math.min(length, proj)),
      };
      const dist = vLen(vSub(formMid, closest));
      if (dist <= form.radius + beamRadius) {
        this.shatterFormation(form, dir, tick, eventsOut, causeSlot);
        count++;
      }
    }
    return count;
  }

  shatterFormation(form, impactDir, tick, eventsOut, causeSlot = -1) {
    if (!form.intact) return;
    form.intact = false;
    form.hp = 0;
    form.shatteredAtTick = tick;
    this.shatteredCount = (this.shatteredCount || 0) + 1;

    const rng = createSeededRng(this.seed + tick * 31 + form.id.length * 17);
    const debris = [];
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2 + rngRange(rng, -0.25, 0.25);
      const spd = rngRange(rng, 10.0, 24.0);
      const v = {
        x: impactDir.x * spd * 0.65 + Math.cos(ang) * spd * 0.55,
        y: rngRange(rng, 6.5, 16.5),
        z: impactDir.z * spd * 0.65 + Math.sin(ang) * spd * 0.55,
      };
      debris.push({
        offset: v3(
          Math.cos(ang) * form.radius * 0.45,
          rngRange(rng, 1.2, form.height * 0.72),
          Math.sin(ang) * form.radius * 0.45
        ),
        vel: v,
        scale: +rngRange(rng, 0.75, 1.65).toFixed(2),
      });
    }
    form.debrisImpulses = debris;

    if (eventsOut) {
      eventsOut.push({
        type: 'formation_shattered',
        formationId: form.id,
        kind: form.kind,
        pos: v3(form.pos.x, form.pos.y + form.height * 0.4, form.pos.z),
        basePos: { ...form.pos },
        radius: form.radius,
        debris,
        causeSlot,
        hitstopMs: 58,
      });
    }
  }

  exportState() {
    return this.formations.map((f) => ({ id: f.id, intact: f.intact, hp: f.hp }));
  }

  applyState(list) {
    if (!Array.isArray(list)) return;
    const byId = new Map(list.map((x) => [x.id, x]));
    for (const f of this.formations) {
      const st = byId.get(f.id);
      if (st) {
        f.intact = Boolean(st.intact);
        f.hp = Number(st.hp ?? f.hp);
      }
    }
  }

  exportFullState() {
    return {
      shatteredCount: this.shatteredCount || 0,
      formations: this.formations.map((f) => ({
        id: f.id,
        intact: f.intact,
        hp: f.hp,
        shatteredAtTick: f.shatteredAtTick,
      })),
    };
  }

  applyFullState(state) {
    if (!state) return;
    this.shatteredCount = Number(state.shatteredCount || 0);
    if (!Array.isArray(state.formations)) return;
    const byId = new Map(state.formations.map((x) => [x.id, x]));
    for (const f of this.formations) {
      const st = byId.get(f.id);
      if (st) {
        f.intact = Boolean(st.intact);
        f.hp = Number(st.hp ?? f.hp);
        f.shatteredAtTick = Number(st.shatteredAtTick ?? -1);
      }
    }
  }
}
