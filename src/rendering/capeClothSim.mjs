/**
 * Zero-Allocation Real-Time Verlet Anime Cloth Cape Solver & Renderer (v18.0).
 * Pure solver (`createCapeClothState`, `resetCapeClothPose`, `stepCapeClothGrid`,
 * `computeCapeNormalsInPlace`) has ZERO Three.js/DOM deps for native Node tests.
 */

const num = (v, fb) => (Number.isFinite(v) ? v : fb);

export function createCapeClothState({
  cols = 9, rows = 12, topHalfWidth = 0.34, bottomHalfWidth = 0.56, length = 1.32,
  backOffset = 0.14, pleatAmp = 0.032, capsuleRadius = 0.25, gravity = 14.5, damping = 0.935,
} = {}) {
  const count = cols * rows, segLen = length / (rows - 1);
  const pos = new Float32Array(count * 3), prevPos = new Float32Array(count * 3);
  const colSpacing = new Float32Array(rows), rowSpacing = new Float32Array(rows - 1), diagSpacing = new Float32Array(rows - 1);
  for (let r = 0; r < rows; r++) {
    const halfW = topHalfWidth + (bottomHalfWidth - topHalfWidth) * Math.pow(r / (rows - 1), 0.88);
    colSpacing[r] = (halfW * 2.0) / (cols - 1);
  }
  for (let r = 0; r < rows - 1; r++) {
    rowSpacing[r] = segLen;
    diagSpacing[r] = Math.hypot(0.5 * (colSpacing[r] + colSpacing[r + 1]), segLen);
  }
  return {
    cols, rows, count, topHalfWidth, bottomHalfWidth, length, backOffset, pleatAmp, capsuleRadius, gravity, damping,
    pos, prevPos, colSpacing, rowSpacing, diagSpacing, lastAnchor: new Float32Array(3), initialized: false, time: 0,
  };
}

function writeAnchorRow(st, ax, ay, az, rx, ry, rz, ux, uy, uz, bx, by, bz) {
  const { cols, topHalfWidth, backOffset, pos, prevPos } = st;
  for (let c = 0; c < cols; c++) {
    const u = (c / (cols - 1)) * 2.0 - 1.0, e = u * u;
    const side = u * topHalfWidth, back = backOffset - e * 0.065, drop = -e * 0.032, i3 = c * 3;
    pos[i3] = prevPos[i3] = ax + rx * side + ux * drop + bx * back;
    pos[i3 + 1] = prevPos[i3 + 1] = ay + ry * side + uy * drop + by * back;
    pos[i3 + 2] = prevPos[i3 + 2] = az + rz * side + uz * drop + bz * back;
  }
}

export function resetCapeClothPose(state, anchorPos, rightDir, upDir, backDir) {
  const ax = num(anchorPos?.x, 0), ay = num(anchorPos?.y, 1.4), az = num(anchorPos?.z, 0);
  const rx = num(rightDir?.x, 1), ry = num(rightDir?.y, 0), rz = num(rightDir?.z, 0);
  const ux = num(upDir?.x, 0), uy = num(upDir?.y, 1), uz = num(upDir?.z, 0);
  const bx = num(backDir?.x, 0), by = num(backDir?.y, 0), bz = num(backDir?.z, -1);
  const { cols, rows, topHalfWidth, bottomHalfWidth, length, backOffset, pleatAmp, pos, prevPos } = state;

  writeAnchorRow(state, ax, ay, az, rx, ry, rz, ux, uy, uz, bx, by, bz);
  for (let r = 1; r < rows; r++) {
    const v = r / (rows - 1), drop = v * length, flare = backOffset + 0.06 + v * 0.22;
    const halfW = topHalfWidth + (bottomHalfWidth - topHalfWidth) * Math.pow(v, 0.88);
    for (let c = 0; c < cols; c++) {
      const u = (c / (cols - 1)) * 2.0 - 1.0, i3 = (r * cols + c) * 3;
      const back = flare - u * u * 0.045 + Math.sin(u * Math.PI * 3.0) * pleatAmp * (0.25 + 0.75 * v);
      const side = u * halfW;
      pos[i3] = prevPos[i3] = ax + rx * side - ux * drop + bx * back;
      pos[i3 + 1] = prevPos[i3 + 1] = ay + ry * side - uy * drop + by * back;
      pos[i3 + 2] = prevPos[i3 + 2] = az + rz * side - uz * drop + bz * back;
    }
  }
  state.lastAnchor[0] = ax; state.lastAnchor[1] = ay; state.lastAnchor[2] = az;
  state.initialized = true;
}

function solvePair(pos, iA, iB, restLen, stiff, pinA) {
  const dx = pos[iB] - pos[iA], dy = pos[iB + 1] - pos[iA + 1], dz = pos[iB + 2] - pos[iA + 2];
  const d2 = dx * dx + dy * dy + dz * dz;
  if (d2 < 1e-12) return;
  const d = Math.sqrt(d2), diff = ((d - restLen) / d) * stiff;
  if (pinA) { pos[iB] -= dx * diff; pos[iB + 1] -= dy * diff; pos[iB + 2] -= dz * diff; }
  else {
    const h = diff * 0.5;
    pos[iA] += dx * h; pos[iA + 1] += dy * h; pos[iA + 2] += dz * h;
    pos[iB] -= dx * h; pos[iB + 1] -= dy * h; pos[iB + 2] -= dz * h;
  }
}

export function stepCapeClothGrid(state, dt, params = {}) {
  const ax = num(params.anchorPos?.x, 0), ay = num(params.anchorPos?.y, 1.4), az = num(params.anchorPos?.z, 0);
  const rx = num(params.rightDir?.x, 1), ry = num(params.rightDir?.y, 0), rz = num(params.rightDir?.z, 0);
  const ux = num(params.upDir?.x, 0), uy = num(params.upDir?.y, 1), uz = num(params.upDir?.z, 0);
  const bx = num(params.backDir?.x, 0), by = num(params.backDir?.y, 0), bz = num(params.backDir?.z, -1);
  if (!state.initialized) {
    resetCapeClothPose(state, { x: ax, y: ay, z: az }, { x: rx, y: ry, z: rz }, { x: ux, y: uy, z: uz }, { x: bx, y: by, z: bz });
  }
  const rawDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.04) : 0;
  if (rawDt <= 1e-6) { writeAnchorRow(state, ax, ay, az, rx, ry, rz, ux, uy, uz, bx, by, bz); return state; }

  const { cols, rows, count, pos, prevPos, colSpacing, rowSpacing, diagSpacing, damping, length } = state;
  const jx = ax - state.lastAnchor[0], jy = ay - state.lastAnchor[1], jz = az - state.lastAnchor[2];
  if (Math.hypot(jx, jy, jz) > 2.2) {
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      pos[i3] = prevPos[i3] = pos[i3] + jx; pos[i3 + 1] = prevPos[i3 + 1] = pos[i3 + 1] + jy; pos[i3 + 2] = prevPos[i3 + 2] = pos[i3 + 2] + jz;
    }
  }
  state.lastAnchor[0] = ax; state.lastAnchor[1] = ay; state.lastAnchor[2] = az;
  const substeps = rawDt > 0.019 ? 2 : 1, subDt = rawDt / substeps, dt2 = subDt * subDt;
  const velX = Math.max(-62, Math.min(62, num(params.vel?.x, 0))), velY = Math.max(-62, Math.min(62, num(params.vel?.y, 0))), velZ = Math.max(-62, Math.min(62, num(params.vel?.z, 0)));
  const speed = Math.hypot(velX, velY, velZ), yawVel = Math.max(-18, Math.min(18, num(params.yawVel, 0)));
  const kiCharge = Math.max(0, Math.min(1.5, num(params.kiCharge01, 0)));
  const windX = num(params.wind?.x, 1.15), windY = num(params.wind?.y, 0.15), windZ = num(params.wind?.z, -0.65);
  const gravY = -state.gravity * Math.max(0.4, Math.min(3.0, num(params.gravityMult, 1.0))), floorY = num(params.floorY, -1000);
  const capAx = num(params.capsuleA?.x, ax - bx * 0.04), capAy = num(params.capsuleA?.y, ay - 0.12), capAz = num(params.capsuleA?.z, az - bz * 0.04);
  const capBx = num(params.capsuleB?.x, ax - ux * length * 0.88), capBy = num(params.capsuleB?.y, ay - uy * length * 0.88), capBz = num(params.capsuleB?.z, az - uz * length * 0.88);
  const capR = Math.max(0.08, num(params.capsuleRadius, state.capsuleRadius)), capR2 = capR * capR;
  const abx = capBx - capAx, aby = capBy - capAy, abz = capBz - capAz, abLen2 = Math.max(1e-5, abx * abx + aby * aby + abz * abz);
  const relAirX = -velX + windX, relAirY = -velY + windY, relAirZ = -velZ + windZ, airMag = Math.hypot(relAirX, relAirY, relAirZ);
  const dragGain = Math.min(68.0, 1.45 * airMag + 0.045 * airMag * airMag) / Math.max(1.0, airMag);
  const diveLift = velY < -0.5 ? Math.min(38.0, -velY * 1.15) : 0.0, ascendPull = velY > 0.5 ? Math.min(18.0, velY * 0.42) : 0.0;
  const fFreq = 4.6 + Math.min(speed * 0.45, 16.0) + kiCharge * 14.0, fAmp = 1.65 + Math.min(speed * 0.22, 9.5) + kiCharge * 8.5;
  const stepDamp = Math.pow(damping, subDt * 60.0);

  for (let s = 0; s < substeps; s++) {
    state.time += subDt;
    const t = state.time;
    writeAnchorRow(state, ax, ay, az, rx, ry, rz, ux, uy, uz, bx, by, bz);

    for (let r = 1; r < rows; r++) {
      const v = r / (rows - 1), flow = 0.28 + 0.72 * v;
      const kiUp = kiCharge * (3.6 + 3.0 * v), kiOut = kiCharge * (12.5 + 13.5 * v);
      const yawOut = Math.abs(yawVel) * (0.45 + 1.15 * v);
      for (let c = 0; c < cols; c++) {
        const i3 = (r * cols + c) * 3, px = pos[i3], py = pos[i3 + 1], pz = pos[i3 + 2];
        let dvx = (px - prevPos[i3]) * stepDamp, dvy = (py - prevPos[i3 + 1]) * stepDamp, dvz = (pz - prevPos[i3 + 2]) * stepDamp;
        const sl = Math.hypot(dvx, dvy, dvz);
        if (sl > 0.58) { const sc = 0.58 / sl; dvx *= sc; dvy *= sc; dvz *= sc; }
        prevPos[i3] = px; prevPos[i3 + 1] = py; prevPos[i3 + 2] = pz;

        const u = (c / (cols - 1)) * 2.0 - 1.0;
        const wave = Math.sin(t * fFreq - r * 0.62 + c * 0.48);
        const whip = -yawVel * (1.65 + 3.4 * v) * (0.65 + 0.35 * Math.abs(u));
        const backPush = 1.45 + kiOut + yawOut + wave * fAmp * flow + Math.sin(u * Math.PI * 3.0) * (1.2 + 2.1 * v);
        const sideSpread = u * (1.2 + kiCharge * 3.2) * v + whip + Math.cos(t * fFreq * 0.7 - r * 0.45) * 0.55 * flow;

        pos[i3] = px + dvx + (relAirX * dragGain * flow + bx * backPush + rx * sideSpread) * dt2;
        pos[i3 + 1] = py + dvy + (gravY + relAirY * dragGain * flow + (diveLift - ascendPull) * flow + kiUp + by * backPush) * dt2;
        pos[i3 + 2] = pz + dvz + (relAirZ * dragGain * flow + bz * backPush + rz * sideSpread) * dt2;
      }
    }

    for (let it = 0; it < 5; it++) {
      for (let r = 0; r < rows; r++) {
        const top = r === 0, hLen = colSpacing[r];
        for (let c = 0; c < cols; c++) {
          const iA = (r * cols + c) * 3;
          if (!top && c < cols - 1) solvePair(pos, iA, iA + 3, hLen, 0.88, false);
          if (r < rows - 1) {
            const iD = ((r + 1) * cols + c) * 3;
            solvePair(pos, iA, iD, rowSpacing[r], 0.96, top);
            if (c < cols - 1) solvePair(pos, iA, iD + 3, diagSpacing[r], 0.38, top);
            if (c > 0) solvePair(pos, iA, iD - 3, diagSpacing[r], 0.38, top);
          }
          if (r < rows - 2 && it < 2) solvePair(pos, iA, ((r + 2) * cols + c) * 3, rowSpacing[r] + rowSpacing[r + 1], 0.24, top);
        }
      }
      for (let r = 1; r < rows; r++) {
        const vRow = r / (rows - 1), maxD = vRow * length * 1.12 + 0.04, maxD2 = maxD * maxD;
        const maxCeilY = ay + 0.16 + 0.10 * vRow;
        for (let c = 0; c < cols; c++) {
          const top3 = c * 3, i3 = (r * cols + c) * 3;
          let px = pos[i3], py = pos[i3 + 1], pz = pos[i3 + 2];
          const tdx = px - pos[top3], tdy = py - pos[top3 + 1], tdz = pz - pos[top3 + 2];
          const td2 = tdx * tdx + tdy * tdy + tdz * tdz;
          if (td2 > maxD2) { const sc = maxD / Math.sqrt(td2); px = pos[top3] + tdx * sc; py = pos[top3 + 1] + tdy * sc; pz = pos[top3 + 2] + tdz * sc; }
          const segT = Math.max(0, Math.min(1, ((px - capAx) * abx + (py - capAy) * aby + (pz - capAz) * abz) / abLen2));
          const cx = capAx + abx * segT, cy = capAy + aby * segT, cz = capAz + abz * segT;
          let cdx = px - cx, cdy = py - cy, cdz = pz - cz;
          const cd2 = cdx * cdx + cdy * cdy + cdz * cdz;
          if (cd2 < capR2) {
            if (cd2 < 1e-6 || (cdx * bx + cdy * by + cdz * bz) < -capR * 0.25) { cdx = bx; cdy = by * 0.25; cdz = bz; }
            const inv = (capR + 0.008) / (Math.hypot(cdx, cdy, cdz) || 1.0);
            px = cx + cdx * inv; py = cy + cdy * inv; pz = cz + cdz * inv;
          }
          if (py > maxCeilY) py = maxCeilY;
          if (py < floorY + 0.06) py = floorY + 0.06;
          pos[i3] = px; pos[i3 + 1] = py; pos[i3 + 2] = pz;
        }
      }
    }
  }
  return state;
}

function accTriNorm(pos, out, a, b, c) {
  const e1x = pos[b] - pos[a], e1y = pos[b + 1] - pos[a + 1], e1z = pos[b + 2] - pos[a + 2];
  const e2x = pos[c] - pos[a], e2y = pos[c + 1] - pos[a + 1], e2z = pos[c + 2] - pos[a + 2];
  const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
  out[a] += nx; out[a + 1] += ny; out[a + 2] += nz;
  out[b] += nx; out[b + 1] += ny; out[b + 2] += nz;
  out[c] += nx; out[c + 1] += ny; out[c + 2] += nz;
}

export function computeCapeNormalsInPlace(state, outNormals) {
  const { cols, rows, pos, count } = state;
  outNormals.fill(0);
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const i00 = (r * cols + c) * 3, i01 = ((r + 1) * cols + c) * 3;
      accTriNorm(pos, outNormals, i00, i01, i00 + 3);
      accTriNorm(pos, outNormals, i00 + 3, i01, i01 + 3);
    }
  }
  for (let i = 0; i < count; i++) {
    const i3 = i * 3, l = Math.hypot(outNormals[i3], outNormals[i3 + 1], outNormals[i3 + 2]);
    if (l > 1e-7) { const inv = 1.0 / l; outNormals[i3] *= inv; outNormals[i3 + 1] *= inv; outNormals[i3 + 2] *= inv; }
    else { outNormals[i3] = 0; outNormals[i3 + 1] = 0; outNormals[i3 + 2] = -1; }
  }
  return outNormals;
}

export function createAnimeClothCelMaterial(THREE, {
  baseHex = 0xf4f1ea, shadowTint = [0.76, 0.80, 0.90], liningTint = [0.72, 0.76, 0.86],
  rimHex = '#fbbf24', awakenedRimHex = '#fde047', doubleSided = true, useClothDataAttr = true, cacheTag = 'cape',
} = {}) {
  const mat = new THREE.MeshStandardMaterial({
    color: baseHex, roughness: 0.90, metalness: 0.0,
    side: doubleSided ? THREE.DoubleSide : THREE.FrontSide, vertexColors: false,
  });
  const uniforms = {
    uRimColor: { value: new THREE.Color(rimHex) }, uAwakenedRim: { value: new THREE.Color(awakenedRimHex) },
    uTransformTier: { value: 0.0 }, uSparking: { value: 0.0 },
    uShadowTint: { value: new THREE.Vector3(...shadowTint) }, uLiningTint: { value: new THREE.Vector3(...liningTint) },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${useClothDataAttr ? 'attribute vec3 aClothData;' : ''}\nvarying vec3 vClothData;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvClothData = ${useClothDataAttr ? 'aClothData' : 'vec3(0.5, 0.3, 0.94)'};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vClothData;\nuniform vec3 uRimColor, uAwakenedRim, uShadowTint, uLiningTint;\nuniform float uTransformTier, uSparking;`)
      .replace('#include <dithering_fragment>', `{
        vec3 Nv = normalize(normal), Vv = normalize(vViewPosition);
        float ndv = clamp(dot(Nv, Vv), 0.0, 1.0), rim = pow(1.0 - ndv, 2.35);
        float ndl = dot(Nv, normalize(vec3(0.36, 0.74, 0.56))) * 0.5 + 0.5;
        float pleat = 0.93 + 0.07 * sin(vClothData.x * 18.8495) * (0.35 + 0.65 * vClothData.y);
        vec3 celCol = mix(uShadowTint * 0.80, vec3(1.04), smoothstep(0.41, 0.49, ndl * pleat));
        if (!gl_FrontFacing) celCol *= uLiningTint;
        gl_FragColor.rgb *= celCol * clamp(vClothData.z, 0.70, 1.0) * mix(1.0, 0.90, vClothData.y * 0.65);
        float t1 = clamp(uTransformTier, 0.0, 1.0), t2 = clamp(uTransformTier - 1.0, 0.0, 1.0);
        vec3 rCol = mix(uRimColor, uAwakenedRim, max(t1, uSparking * 0.85));
        gl_FragColor.rgb += rCol * smoothstep(0.20, 0.68, rim) * (mix(0.24, 0.54, max(t1, uSparking * 0.85)) + t2 * 0.24);
        gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(1.04));
      }\n#include <dithering_fragment>`);
  };
  mat.customProgramCacheKey = () => `dbz-anime-cloth-v18-${cacheTag}-${doubleSided ? 'ds' : 'fs'}-${useClothDataAttr ? 'cd' : 'nc'}`;
  mat.userData.clothUniforms = uniforms;
  return mat;
}

export class CapeClothSim {
  constructor(THREE, opts = {}) {
    this.THREE = THREE;
    this.state = createCapeClothState(opts);
    const { cols, rows, count, pos } = this.state;
    const normals = new Float32Array(count * 3), clothData = new Float32Array(count * 3), indices = [];
    for (let r = 0; r < rows; r++) {
      const v = r / (rows - 1);
      for (let c = 0; c < cols; c++) {
        const u = c / (cols - 1), idx = (r * cols + c) * 3;
        const pleatAo = 0.89 + 0.11 * Math.cos((u * 2.0 - 1.0) * Math.PI * 3.0) * (0.3 + 0.7 * v);
        clothData[idx] = u; clothData[idx + 1] = v;
        clothData[idx + 2] = Math.max(0.75, Math.min(1.0, pleatAo * (0.86 + 0.14 * Math.min(1.0, v * 3.0))));
        if (r < rows - 1 && c < cols - 1) {
          const i00 = r * cols + c, i01 = (r + 1) * cols + c;
          indices.push(i00, i01, i00 + 1, i00 + 1, i01, i01 + 1);
        }
      }
    }
    this.geometry = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.normAttr = new THREE.BufferAttribute(normals, 3).setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('normal', this.normAttr);
    this.geometry.setAttribute('aClothData', new THREE.BufferAttribute(clothData, 3));
    this.geometry.setIndex(indices);
    this.material = createAnimeClothCelMaterial(THREE, { ...opts, useClothDataAttr: true });
    this._anchorUniform = { value: new THREE.Vector3(0, 1.4, 0) };
    this.outlineMaterial = new THREE.MeshBasicMaterial({
      color: 0x140c16, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 3.0, polygonOffsetUnits: 3.0,
    });
    this.outlineMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.uAnchorCenter = this._anchorUniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 aClothData;\nuniform vec3 uAnchorCenter;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float dSc = clamp(max(1.8, -(modelViewMatrix * vec4(transformed, 1.0)).z) * 0.16, 0.58, 1.65);
          float border = max(step(0.95, abs(aClothData.x * 2.0 - 1.0)) * step(0.06, aClothData.y), step(0.95, aClothData.y));
          transformed += normalize(transformed - uAnchorCenter + vec3(0.0, -0.001, 0.0)) * (border * 0.010 * dSc);`)
        .replace('#include <project_vertex>', `#include <project_vertex>
          mvPosition.z -= 0.024 * clamp(max(1.8, -mvPosition.z) * 0.16, 0.58, 1.65);
          gl_Position = projectionMatrix * mvPosition;`);
    };
    this.outlineMaterial.customProgramCacheKey = () => 'dbz-cape-ink-outline-v18';

    this.group = new THREE.Group();
    this.group.name = opts.name || 'DBZ_VerletClothCape';
    this.group.frustumCulled = false;
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.outlineMesh = new THREE.Mesh(this.geometry, this.outlineMaterial);
    this.outlineMesh.castShadow = this.outlineMesh.receiveShadow = this.outlineMesh.frustumCulled = false;
    this.outlineMesh.userData.isOutline = this.outlineMesh.userData.isVFX = true;
    this.group.add(this.mesh, this.outlineMesh);
  }
  setVisible(visible) { this.group.visible = Boolean(visible); }
  setShaderState({ transformTier = 0, sparking = false } = {}) {
    const u = this.material.userData.clothUniforms;
    if (!u) return;
    u.uTransformTier.value = Math.max(0, Math.min(2, Number(transformTier) || 0));
    u.uSparking.value = sparking ? 1.0 : 0.0;
  }
  reset(anchorPos, rightDir, upDir, backDir) {
    resetCapeClothPose(this.state, anchorPos, rightDir, upDir, backDir);
    computeCapeNormalsInPlace(this.state, this.normAttr.array);
    this._anchorUniform.value.set(num(anchorPos?.x, 0), num(anchorPos?.y, 1.4), num(anchorPos?.z, 0));
    this.posAttr.needsUpdate = this.normAttr.needsUpdate = true;
  }
  update(dt, params) {
    stepCapeClothGrid(this.state, dt, params);
    computeCapeNormalsInPlace(this.state, this.normAttr.array);
    if (params?.anchorPos) this._anchorUniform.value.set(params.anchorPos.x, params.anchorPos.y, params.anchorPos.z);
    this.posAttr.needsUpdate = this.normAttr.needsUpdate = true;
  }
  dispose() {
    if (this.group.parent) this.group.parent.remove(this.group);
    this.geometry.dispose(); this.material.dispose(); this.outlineMaterial.dispose();
  }
}
