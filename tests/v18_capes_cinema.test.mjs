/**
 * Dragon Ball Z: Sparking Horizon (v18.0) — Verlet Cloth Capes, West City Decal & 3-Cut Anime Cinema Suite.
 * Runs natively headless in Node (`node --test tests/v18_capes_cinema.test.mjs`) with zero DOM/Three.js deps.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  createCapeClothState,
  resetCapeClothPose,
  stepCapeClothGrid,
  computeCapeNormalsInPlace,
} from '../src/rendering/capeClothSim.mjs';
import {
  DBZBattleCameraRig,
  computeIntroBeatState,
} from '../src/camera/dbzCameraRig.mjs';
import { DBZBattleSimulation } from '../src/sim/battleSim.mjs';

function makeMockCamera() {
  const pos = {
    x: 0, y: 10, z: 22,
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; },
    copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; },
    addScaledVector(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; },
  };
  const up = {
    x: 0, y: 1, z: 0,
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; },
  };
  const lookAtPt = { x: 0, y: 0, z: 0 };
  return {
    fov: 62,
    position: pos,
    up,
    lookAtPt,
    projUpdates: 0,
    lookAt(x, y, z) {
      if (typeof x === 'object' && x !== null) {
        lookAtPt.x = x.x; lookAtPt.y = x.y; lookAtPt.z = x.z;
      } else {
        lookAtPt.x = x; lookAtPt.y = y; lookAtPt.z = z;
      }
    },
    getWorldDirection(out) {
      const dx = lookAtPt.x - pos.x, dy = lookAtPt.y - pos.y, dz = lookAtPt.z - pos.z;
      const l = Math.hypot(dx, dy, dz) || 1;
      return out.set(dx / l, dy / l, dz / l);
    },
    updateProjectionMatrix() { this.projUpdates++; },
  };
}

function hemCenter(state) {
  const r = state.rows - 1;
  let sx = 0, sy = 0, sz = 0;
  for (let c = 0; c < state.cols; c++) {
    const i3 = (r * state.cols + c) * 3;
    sx += state.pos[i3];
    sy += state.pos[i3 + 1];
    sz += state.pos[i3 + 2];
  }
  return { x: sx / state.cols, y: sy / state.cols, z: sz / state.cols };
}

function measureRollDeg(cam) {
  const fx = cam.lookAtPt.x - cam.position.x;
  const fy = cam.lookAtPt.y - cam.position.y;
  const fz = cam.lookAtPt.z - cam.position.z;
  const fl = Math.hypot(fx, fy, fz) || 1;
  const fnx = fx / fl, fny = fy / fl, fnz = fz / fl;
  // R = normalize(F x worldUp(0,1,0)) = (-fnz, 0, fnx)
  const rl = Math.hypot(-fnz, fnx) || 1;
  const rx = -fnz / rl, ry = 0, rz = fnx / rl;
  // U = R x F
  const ux = ry * fnz - rz * fny;
  const uy = rz * fnx - rx * fnz;
  const uz = rx * fny - ry * fnx;
  const sinR = cam.up.x * rx + cam.up.y * ry + cam.up.z * rz;
  const cosR = cam.up.x * ux + cam.up.y * uy + cam.up.z * uz;
  return (Math.atan2(sinR, cosR) * 180) / Math.PI;
}

test('V18-CAPE-01. Verlet 9x12 cloth stability: 0 NaNs across 1000 ticks at 52 m/s Dragon Dash flight', () => {
  const st = createCapeClothState({ cols: 9, rows: 12, length: 1.34 });
  assert.equal(st.cols, 9);
  assert.equal(st.rows, 12);
  assert.equal(st.count, 108);

  const dt = 1 / 60;
  let px = 0, py = 22, pz = 0;
  for (let t = 0; t < 1000; t++) {
    const ang = t * 0.03;
    const vx = Math.sin(ang) * 52.0;
    const vy = Math.cos(ang * 0.7) * 16.0;
    const vz = Math.cos(ang) * 52.0;
    px += vx * dt;
    py = Math.max(5.0, py + vy * dt);
    pz += vz * dt;
    const spdXZ = Math.hypot(vx, vz) || 1;
    const fwdX = vx / spdXZ, fwdZ = vz / spdXZ;
    stepCapeClothGrid(st, dt, {
      anchorPos: { x: px, y: py + 1.5, z: pz },
      rightDir: { x: fwdZ, y: 0, z: -fwdX },
      upDir: { x: 0, y: 1, z: 0 },
      backDir: { x: -fwdX, y: 0, z: -fwdZ },
      vel: { x: vx, y: vy, z: vz },
      yawVel: 4.5 * Math.sin(ang * 2.0),
      kiCharge01: t % 120 < 40 ? 1.0 : 0.25,
      wind: { x: 2.0, y: 0.2, z: -1.4 },
      floorY: 0,
      capsuleA: { x: px, y: py + 1.35, z: pz },
      capsuleB: { x: px, y: py + 0.45, z: pz },
    });
  }

  for (let i = 0; i < st.pos.length; i++) {
    assert.ok(Number.isFinite(st.pos[i]), `Non-finite vertex coord at index ${i}: ${st.pos[i]}`);
    assert.ok(Number.isFinite(st.prevPos[i]), `Non-finite prevPos coord at index ${i}`);
  }
  // Tether length bound check: bottom hem must stay within 1.25x rest length of top clasps
  for (let c = 0; c < st.cols; c++) {
    const top3 = c * 3;
    const bot3 = ((st.rows - 1) * st.cols + c) * 3;
    const dist = Math.hypot(
      st.pos[bot3] - st.pos[top3],
      st.pos[bot3 + 1] - st.pos[top3 + 1],
      st.pos[bot3 + 2] - st.pos[top3 + 2]
    );
    assert.ok(dist <= st.length * 1.25, `Cape over-stretched at 52 m/s: ${dist.toFixed(3)}m`);
  }
});

test('V18-CAPE-02. Gravity drape, velocity drag streaming backward & ground clearance', () => {
  const idle = createCapeClothState({ length: 1.32 });
  const dash = createCapeClothState({ length: 1.32 });
  const basis = {
    rightDir: { x: 1, y: 0, z: 0 },
    upDir: { x: 0, y: 1, z: 0 },
    backDir: { x: 0, y: 0, z: -1 },
  };
  for (let t = 0; t < 120; t++) {
    stepCapeClothGrid(idle, 1 / 60, {
      ...basis,
      anchorPos: { x: 0, y: 1.54, z: 0 },
      vel: { x: 0, y: 0, z: 0 },
      wind: { x: 0, y: 0, z: 0 },
      floorY: 0.0,
    });
    const zDash = (t + 1) * (42.0 / 60.0);
    stepCapeClothGrid(dash, 1 / 60, {
      ...basis,
      anchorPos: { x: 0, y: 12.0, z: zDash },
      vel: { x: 0, y: 0, z: 42.0 },
      wind: { x: 0, y: 0, z: 0 },
      floorY: 0.0,
    });
  }

  const idleHem = hemCenter(idle);
  assert.ok(idleHem.y < 0.72, `Idle cape must drape down under gravity (hemY=${idleHem.y.toFixed(3)})`);
  for (let i = 0; i < idle.count; i++) {
    assert.ok(idle.pos[i * 3 + 1] >= 0.055, 'Cape must never penetrate below ground floor');
  }

  const dashAnchorZ = 120 * (42.0 / 60.0);
  const dashHem = hemCenter(dash);
  const dashTrailBack = dashAnchorZ - dashHem.z;
  const idleTrailBack = 0 - idleHem.z;
  assert.ok(
    dashTrailBack > idleTrailBack + 0.55,
    `42 m/s dash must stream cape backward (dashTrail=${dashTrailBack.toFixed(3)}m vs idle=${idleTrailBack.toFixed(3)}m)`
  );
  assert.ok(dashHem.y > 12.0 - 0.65, `High-speed horizontal dash must lift cape horizontally behind fighter`);
});

test('V18-CAPE-03. Turn yaw centrifugal whip, vertical dive/ascend lift & Ki-charge radial billowing', () => {
  const basis = {
    anchorPos: { x: 0, y: 20.0, z: 0 },
    rightDir: { x: 1, y: 0, z: 0 },
    upDir: { x: 0, y: 1, z: 0 },
    backDir: { x: 0, y: 0, z: -1 },
    wind: { x: 0, y: 0, z: 0 },
    floorY: 0,
  };

  // 1. Opposite yaw spin velocities whip hem laterally in opposite X directions
  const spinPos = createCapeClothState();
  const spinNeg = createCapeClothState();
  for (let t = 0; t < 45; t++) {
    stepCapeClothGrid(spinPos, 1 / 60, { ...basis, yawVel: 10.0 });
    stepCapeClothGrid(spinNeg, 1 / 60, { ...basis, yawVel: -10.0 });
  }
  const xPos = hemCenter(spinPos).x;
  const xNeg = hemCenter(spinNeg).x;
  assert.ok(xPos < -0.18 && xNeg > 0.18, `Yaw whip must deflect hem laterally (pos=${xPos.toFixed(3)}, neg=${xNeg.toFixed(3)})`);

  // 2. Vertical dive lifts cape up; vertical ascend pulls cape cleanly down
  const dive = createCapeClothState();
  const ascend = createCapeClothState();
  for (let t = 0; t < 50; t++) {
    stepCapeClothGrid(dive, 1 / 60, { ...basis, anchorPos: { x: 0, y: 40 - t * 0.45, z: 0 }, vel: { x: 0, y: -27.0, z: 0 } });
    stepCapeClothGrid(ascend, 1 / 60, { ...basis, anchorPos: { x: 0, y: 10 + t * 0.45, z: 0 }, vel: { x: 0, y: 27.0, z: 0 } });
  }
  const diveRelY = hemCenter(dive).y - (40 - 49 * 0.45);
  const ascendRelY = hemCenter(ascend).y - (10 + 49 * 0.45);
  assert.ok(diveRelY > ascendRelY + 0.85, `Diving must billow cape higher than ascending (diveRelY=${diveRelY.toFixed(3)} vs ascendRelY=${ascendRelY.toFixed(3)})`);

  // 3. Ki-charge updraft billows cape upward & outward vs idle
  const calm = createCapeClothState();
  const charge = createCapeClothState();
  for (let t = 0; t < 60; t++) {
    stepCapeClothGrid(calm, 1 / 60, { ...basis, kiCharge01: 0.0 });
    stepCapeClothGrid(charge, 1 / 60, { ...basis, kiCharge01: 1.0 });
  }
  const calmHem = hemCenter(calm);
  const chargeHem = hemCenter(charge);
  assert.ok(chargeHem.y > calmHem.y + 0.45, `Ki-charge updraft must lift cape hem (chargeY=${chargeHem.y.toFixed(3)} vs calmY=${calmHem.y.toFixed(3)})`);
  assert.ok(chargeHem.z < calmHem.z - 0.18, `Ki-charge radial updraft must billow cape outward behind fighter`);
});

test('V18-CAPE-03B. Anti-inversion vertical ceiling: cape NEVER flips above shoulders during Ki charge, Sparking! or Victory', () => {
  const anchorY = 1.5;
  const basis = {
    anchorPos: { x: 0, y: anchorY, z: 0 },
    rightDir: { x: 1, y: 0, z: 0 },
    upDir: { x: 0, y: 1, z: 0 },
    backDir: { x: 0, y: 0, z: -1 },
    capsuleA: { x: 0, y: 1.38, z: 0 },
    capsuleB: { x: 0, y: 0.35, z: 0 },
    capsuleRadius: 0.25,
    wind: { x: -2.4, y: 1.5, z: -3.2 },
    floorY: 0,
  };
  const maxVertexY = (st) => {
    let m = -Infinity;
    for (let i = 1; i < st.pos.length; i += 3) if (st.pos[i] > m) m = st.pos[i];
    return m;
  };
  const scenarios = [
    { name: 'full_ki_charge', params: { kiCharge01: 1.0, sparkingMode: false, vel: { x: 0, y: 0, z: 0 } } },
    { name: 'sparking_overdrive', params: { kiCharge01: 1.0, sparkingMode: true, vel: { x: 4.5, y: 1.2, z: -6.0 }, yawVel: 5.0 } },
    { name: 'victory_hover', params: { kiCharge01: 0.72, sparkingMode: true, vel: { x: 0, y: 0.6, z: 0 } } },
  ];
  for (const sc of scenarios) {
    const st = createCapeClothState();
    resetCapeClothPose(st, basis.anchorPos, basis.rightDir, basis.upDir, basis.backDir);
    let peakY = -Infinity;
    for (let t = 0; t < 180; t++) {
      stepCapeClothGrid(st, 1 / 60, { ...basis, ...sc.params });
      const yNow = maxVertexY(st);
      if (yNow > peakY) peakY = yNow;
    }
    const hemY = hemCenter(st).y;
    assert.ok(
      peakY <= anchorY + 0.08,
      `${sc.name} inverted cape above shoulder ceiling (peakY=${peakY.toFixed(3)} > ${(anchorY + 0.08).toFixed(3)})`
    );
    assert.ok(
      hemY <= anchorY - 0.14,
      `${sc.name} cape hem must drape below shoulder level (hemY=${hemY.toFixed(3)} > ${(anchorY - 0.14).toFixed(3)})`
    );
  }
});

test('V18-CAPE-04. Ambient biome wind ripples, capsule collision push-out, Z-Vanish teleport & smooth normals', () => {
  const st = createCapeClothState({ capsuleRadius: 0.26, length: 1.3 });
  const basis = {
    anchorPos: { x: 0, y: 1.5, z: 0 },
    rightDir: { x: 1, y: 0, z: 0 },
    upDir: { x: 0, y: 1, z: 0 },
    backDir: { x: 0, y: 0, z: -1 },
    capsuleA: { x: 0, y: 1.35, z: 0 },
    capsuleB: { x: 0, y: 0.35, z: 0 },
    capsuleRadius: 0.26,
    wind: { x: 3.2, y: 0.25, z: -2.4 },
    floorY: 0,
  };
  resetCapeClothPose(st, basis.anchorPos, basis.rightDir, basis.upDir, basis.backDir);

  // Force lower cloth particles directly inside torso capsule -> solver must push them cleanly outside!
  for (let r = 2; r < st.rows; r++) {
    for (let c = 0; c < st.cols; c++) {
      const i3 = (r * st.cols + c) * 3;
      st.pos[i3] = 0.01;
      st.pos[i3 + 1] = 0.9;
      st.pos[i3 + 2] = 0.02;
    }
  }
  stepCapeClothGrid(st, 1 / 60, basis);
  for (let r = 2; r < st.rows; r++) {
    for (let c = 0; c < st.cols; c++) {
      const i3 = (r * st.cols + c) * 3;
      const py = Math.max(0.35, Math.min(1.35, st.pos[i3 + 1]));
      const dist = Math.hypot(st.pos[i3], st.pos[i3 + 1] - py, st.pos[i3 + 2]);
      assert.ok(dist >= 0.258, `Particle (${r},${c}) still clipped torso capsule (dist=${dist.toFixed(4)})`);
    }
  }

  // Wind ripple motion check across frames
  const snapA = hemCenter(st);
  for (let t = 0; t < 25; t++) stepCapeClothGrid(st, 1 / 60, basis);
  const snapB = hemCenter(st);
  const windDelta = Math.hypot(snapB.x - snapA.x, snapB.y - snapA.y, snapB.z - snapA.z);
  assert.ok(windDelta > 0.01, `Ambient biome wind must drive continuous cloth ripples (delta=${windDelta.toFixed(4)})`);

  // Instant 30m Z-Vanish teleport continuity guard
  stepCapeClothGrid(st, 1 / 60, {
    ...basis,
    anchorPos: { x: 30, y: 14, z: -22 },
    capsuleA: { x: 30, y: 13.85, z: -22 },
    capsuleB: { x: 30, y: 12.85, z: -22 },
  });
  const postTeleHem = hemCenter(st);
  assert.ok(Math.hypot(postTeleHem.x - 30, postTeleHem.y - 14, postTeleHem.z + 22) < 1.8, 'Z-Vanish teleport must shift cloth seamlessly without stretching');

  // In-place smooth vertex normals must be finite unit length
  const normals = new Float32Array(st.count * 3);
  computeCapeNormalsInPlace(st, normals);
  for (let i = 0; i < st.count; i++) {
    const i3 = i * 3;
    const len = Math.hypot(normals[i3], normals[i3 + 1], normals[i3 + 2]);
    assert.ok(Number.isFinite(len) && Math.abs(len - 1.0) < 1e-4, `Normal ${i} not unit length: ${len}`);
  }
});

test('V18-CAM-01. Pure computeIntroBeatState & 3-Cut Anime Cinema timing (0..1.4s, 1.4..2.8s, 2.8..4.2s)', () => {
  const b0 = computeIntroBeatState(0.05, 4.2, -1);
  assert.equal(b0.active, true);
  assert.equal(b0.beatIndex, 0);
  assert.equal(b0.justCut, true);
  assert.equal(b0.durationSec, 4.2);

  const b0Mid = computeIntroBeatState(0.7, 4.2, 0);
  assert.equal(b0Mid.beatIndex, 0);
  assert.equal(b0Mid.justCut, false);

  const b1 = computeIntroBeatState(1.42, 4.2, 0);
  assert.equal(b1.beatIndex, 1);
  assert.equal(b1.justCut, true);

  const b2 = computeIntroBeatState(2.85, 4.2, 1);
  assert.equal(b2.beatIndex, 2);
  assert.equal(b2.justCut, true);

  const end = computeIntroBeatState(4.2, 4.2, 2);
  assert.equal(end.active, false);
  assert.equal(end.remainingSec, 0);
  assert.equal(end.progress01, 1);
});

test('V18-CAM-02. DBZBattleCameraRig 3-Cut Intro: Instant Cut 1 snap (+6 deg, FOV 42->38), Cut 2 Rival (-6 deg, FOV 44->39), Cut 3 OTS swoop', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'cell_games', fighter0: 'gohan', fighter1: 'cell', seed: 1802 });
  const cam = makeMockCamera();
  const rig = new DBZBattleCameraRig(cam);
  rig.setBaseFov(64);

  // Start far away at a distant menu position to verify ZERO slow drift on Cut 1!
  rig.pos.set(48, 22, 48);
  rig.lookTarget.set(0, 12, 0);
  assert.equal(rig.startIntroFaceOff(), 4.2);
  assert.equal(rig.isIntroFaceOffActive(), true);

  // Frame 1 (Cut 1 start): must SNAP instantaneously near P1 (zero slow menu drift!), +6 deg Dutch tilt, FOV ~42
  rig.update(1 / 60, { sim, localSlot: 0, lockOn: true, zoneId: 'cell_games' });
  const beat0Start = rig.getIntroBeat();
  assert.equal(beat0Start.active, true);
  assert.equal(beat0Start.beatIndex, 0);
  assert.equal(beat0Start.justCut, true);
  const p0 = sim.fighters[0].pos;
  const distToP0 = Math.hypot(cam.position.x - p0.x, cam.position.y - (p0.y + 1.0), cam.position.z - p0.z);
  assert.ok(distToP0 < 3.6, `Cut 1 must snap instantly near P1 with ZERO menu drift (dist=${distToP0.toFixed(2)}m)`);
  assert.ok(Math.abs(cam.fov - 42.0) < 0.35, `Cut 1 start FOV must snap to ~42 (got ${cam.fov.toFixed(2)})`);
  const rollCut1 = measureRollDeg(cam);
  assert.ok(Math.abs(rollCut1 - 6.0) < 0.35, `Cut 1 must apply +6 deg Dutch tilt (got ${rollCut1.toFixed(2)} deg)`);

  // Step through rest of Cut 1 up to 1.38s -> justCut false, FOV pushed toward 38
  for (let i = 0; i < 81; i++) rig.update(1 / 60, { sim, localSlot: 0, lockOn: true, zoneId: 'cell_games' });
  const beat0End = rig.getIntroBeat();
  assert.equal(beat0End.beatIndex, 0);
  assert.equal(beat0End.justCut, false);
  assert.ok(cam.fov < 38.4 && cam.fov >= 37.9, `Cut 1 end FOV must push in to ~38 (got ${cam.fov.toFixed(2)})`);

  // Cross 1.4s boundary -> HARD CUT to Cut 2 (Rival close-up, -6 deg Dutch tilt, FOV ~44)
  let cut2Triggered = false;
  for (let i = 0; i < 5 && !cut2Triggered; i++) {
    rig.update(1 / 60, { sim, localSlot: 0, lockOn: true, zoneId: 'cell_games' });
    const b = rig.getIntroBeat();
    if (b.beatIndex === 1 && b.justCut) cut2Triggered = true;
  }
  assert.equal(cut2Triggered, true, 'Must hard-cut to beatIndex 1 at 1.4s');
  const p1 = sim.fighters[1].pos;
  const distToP1 = Math.hypot(cam.position.x - p1.x, cam.position.y - (p1.y + 1.0), cam.position.z - p1.z);
  assert.ok(distToP1 < 3.8, `Cut 2 must hard-cut near Rival (dist=${distToP1.toFixed(2)}m)`);
  assert.ok(Math.abs(cam.fov - 44.0) < 0.6, `Cut 2 start FOV must snap to ~44 (got ${cam.fov.toFixed(2)})`);
  const rollCut2 = measureRollDeg(cam);
  assert.ok(Math.abs(rollCut2 + 6.0) < 0.35, `Cut 2 must apply opposing -6 deg Dutch tilt (got ${rollCut2.toFixed(2)} deg)`);

  // Advance near end of Cut 2 -> FOV pushes toward 39
  for (let i = 0; i < 80; i++) rig.update(1 / 60, { sim, localSlot: 0, lockOn: true, zoneId: 'cell_games' });
  assert.equal(rig.getIntroBeat().beatIndex, 1);
  assert.ok(cam.fov < 39.6 && cam.fov >= 38.9, `Cut 2 end FOV must push in to ~39 (got ${cam.fov.toFixed(2)})`);

  // Cross 2.8s boundary -> HARD CUT to Cut 3 (Wide 2-shot -> Elastic swoop to OTS at baseFov=64)
  let cut3Triggered = false;
  for (let i = 0; i < 10 && !cut3Triggered; i++) {
    rig.update(1 / 60, { sim, localSlot: 0, lockOn: true, zoneId: 'cell_games' });
    const b = rig.getIntroBeat();
    if (b.beatIndex === 2 && b.justCut) cut3Triggered = true;
  }
  assert.equal(cut3Triggered, true, 'Must hard-cut to beatIndex 2 at 2.8s');
  assert.ok(Math.abs(measureRollDeg(cam)) < 0.1, 'Cut 3 must level Dutch tilt back to 0 deg');

  // Finish Cut 3 to 4.2s -> must arrive smoothly at baseFov (64), leveled up (0,1,0), intro inactive
  for (let i = 0; i < 95; i++) rig.update(1 / 60, { sim, localSlot: 0, lockOn: true, zoneId: 'cell_games' });
  assert.equal(rig.isIntroFaceOffActive(), false);
  assert.equal(rig.getIntroBeat().active, false);
  assert.ok(Math.abs(cam.fov - 64.0) < 0.5, `Cut 3 must settle into baseFov 64 (got ${cam.fov.toFixed(2)})`);
  assert.ok(Math.abs(cam.up.x) < 1e-4 && Math.abs(cam.up.y - 1.0) < 1e-4, 'Camera up must be cleanly leveled after intro');
});

test('V18-CAM-03. skipIntroFaceOff resets Dutch tilt & hub_showcase frames low-angle right-third hero shot', () => {
  const sim = new DBZBattleSimulation({ zoneId: 'cell_games', fighter0: 'goku', fighter1: 'cell', seed: 1803 });
  const cam = makeMockCamera();
  const rig = new DBZBattleCameraRig(cam);

  // Mid Cut 1 skip must instantly restore level horizon and snap behind P1
  rig.startIntroFaceOff(4.2);
  rig.update(0.1, { sim, localSlot: 0, lockOn: true, zoneId: 'cell_games' });
  assert.ok(Math.abs(measureRollDeg(cam) - 6.0) < 0.4);
  rig.skipIntroFaceOff(sim, 0);
  assert.equal(rig.isIntroFaceOffActive(), false);
  assert.equal(rig.getIntroBeat().active, false);
  assert.ok(Math.abs(cam.up.x) < 1e-5 && Math.abs(cam.up.y - 1.0) < 1e-5);

  // Upgraded hub_showcase: stage Goku at hub coordinates & settle camera
  sim.fighters[0].pos = { x: 1.25, y: 2.42, z: 8.5 };
  sim.fighters[0].yaw = 0.24;
  rig.setMenuCameraStage('hub_showcase');
  for (let i = 0; i < 90; i++) {
    rig.update(1 / 30, { sim, localSlot: 0, lockOn: true, zoneId: 'cell_games', isAttract: true, menuStage: 'hub_showcase' });
  }
  // Low-angle upward heroic pitch: lookTarget.y strictly higher than camera pos.y!
  assert.ok(rig.lookTarget.y > rig.pos.y + 0.30, `hub_showcase must look upward from low hero angle (camY=${rig.pos.y.toFixed(2)}, aimY=${rig.lookTarget.y.toFixed(2)})`);
  assert.ok(cam.fov <= 43.0, `hub_showcase must use imposing telephoto lens (~42 deg, got ${cam.fov.toFixed(1)})`);
  // Verify Goku projects to the right of screen center (right-third hero framing!)
  const fx = rig.lookTarget.x - rig.pos.x, fz = rig.lookTarget.z - rig.pos.z;
  const fl = Math.hypot(fx, fz) || 1;
  const screenRightX = -fz / fl, screenRightZ = fx / fl;
  const relX = sim.fighters[0].pos.x - rig.lookTarget.x, relZ = sim.fighters[0].pos.z - rig.lookTarget.z;
  const rightProj = relX * screenRightX + relZ * screenRightZ;
  assert.ok(rightProj > 0.55, `Hero must sit cleanly in the right third beside left Manga Hub (rightProj=${rightProj.toFixed(2)}m)`);
});

test('V18-CAM-04. applyCursorFreeSteer deadzone, smooth unlocked steering, invertY, pitch clamp & NaN safety', () => {
  const cam = makeMockCamera();
  const rig = new DBZBattleCameraRig(cam);
  rig.freeYaw = 0;
  rig.freePitch = 0;

  // Inside deadzone -> zero drift
  for (let i = 0; i < 10; i++) rig.applyCursorFreeSteer(0.03, -0.02, 1 / 60);
  assert.equal(rig.freeYaw, 0);
  assert.equal(rig.freePitch, 0);

  // Moving cursor right (+normX) turns camera right (decreases freeYaw, matching applyPointerLockDelta!)
  for (let i = 0; i < 15; i++) rig.applyCursorFreeSteer(0.8, 0, 1 / 60, { sensitivity: 1.0 });
  assert.ok(rig.freeYaw < -0.15, `Positive normX must steer yaw right (got ${rig.freeYaw.toFixed(3)})`);

  // Moving cursor up (-normY) pitches up (+freePitch); invertY flips sign
  rig.freePitch = 0;
  rig._cursorPitchRate = 0;
  for (let i = 0; i < 15; i++) rig.applyCursorFreeSteer(0, -0.8, 1 / 60, { invertY: false });
  assert.ok(rig.freePitch > 0.10, `Negative normY must pitch camera up (got ${rig.freePitch.toFixed(3)})`);

  rig.freePitch = 0;
  rig._cursorPitchRate = 0;
  for (let i = 0; i < 15; i++) rig.applyCursorFreeSteer(0, -0.8, 1 / 60, { invertY: true });
  assert.ok(rig.freePitch < -0.10, `invertY=true must invert vertical cursor steer (got ${rig.freePitch.toFixed(3)})`);

  // Extreme pitch stays clamped to [-1.05, 1.05] & NaN inputs ignored safely
  for (let i = 0; i < 120; i++) rig.applyCursorFreeSteer(0, -1.0, 1 / 30, { sensitivity: 3.0 });
  assert.ok(rig.freePitch <= 1.05 && rig.freePitch >= -1.05);
  const snapYaw = rig.freeYaw, snapPitch = rig.freePitch;
  rig.applyCursorFreeSteer(Number.NaN, 0.5, 1 / 60);
  assert.equal(rig.freeYaw, snapYaw);
  assert.equal(rig.freePitch, snapPitch);
});

test('V18-CONTRACT-01. Module line budget, manifest 25.0 MB ceiling, West City decal fix & fighterView shader/spring/dispose hygiene', () => {
  const clothSrc = fs.readFileSync(path.resolve('src/rendering/capeClothSim.mjs'), 'utf8');
  const clothLines = clothSrc.split(/\r?\n/).length;
  assert.ok(clothLines <= 340, `src/rendering/capeClothSim.mjs must be <= 340 lines (got ${clothLines})`);
  assert.equal(/\bfrom\s+['"]three['"]/.test(clothSrc), false, 'capeClothSim.mjs must have zero top-level Three.js import');

  const manifest = JSON.parse(fs.readFileSync(path.resolve('assets/manifest.json'), 'utf8'));
  assert.equal(manifest.max_total_mb, 25.0, 'assets/manifest.json max_total_mb must be updated to 25.0');

  const arenaSrc = fs.readFileSync(path.resolve('src/rendering/arenaExtras.mjs'), 'utf8');
  assert.equal(/\(i\s*\/\s*18\)\s*\*\s*Math\.PI\s*\*\s*2/.test(arenaSrc), false, 'Stark 18-spoke radial bicycle-wheel cracks must be removed from West City road decal');
  assert.ok(arenaSrc.includes('drawWeatheredCrack'), 'West City road decal must use natural weathered hairline cracks');

  const fvSrc = fs.readFileSync(path.resolve('src/rendering/fighterView.mjs'), 'utf8');
  assert.equal(/max\(warmSkin,\s*whiteArmor\)/.test(fvSrc), false, 'White fabric/capes must no longer be misclassified as whiteArmor/skinSafe');
  assert.equal(/PiccoloWeightedCape\|AnimeFaceMat/.test(fvSrc), false, 'Ink outline pass must not blanket-skip cape materials');
  assert.ok(fvSrc.includes('CapeClothSim'), 'fighterView.mjs must wire CapeClothSim');
  assert.ok(fvSrc.includes('setGohanCapeEnabled'), 'fighterView.mjs must expose setGohanCapeEnabled(bool)');
  assert.ok(fvSrc.includes('CriticallyDampedSpring'), 'fighterView.mjs must wire CriticallyDampedSpring for Frieza tail & Cell wings');
  assert.ok(fvSrc.includes('dispose()'), 'fighterView.mjs must expose clean GPU dispose()');
});
