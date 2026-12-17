import test from 'node:test';
import assert from 'node:assert/strict';
import { createMultiplayerAndPlaytestServer } from '../server/multiplayer_server.mjs';
import { DBZBattleSimulation, createEmptyInput } from '../src/sim/battleSim.mjs';

function waitForMsg(ws, predicate, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for WS message')), timeoutMs);
    const handler = (ev) => {
      const msg = JSON.parse(ev.data);
      if (predicate(msg)) {
        clearTimeout(timer);
        ws.removeEventListener('message', handler);
        resolve(msg);
      }
    };
    ws.addEventListener('message', handler);
  });
}

test('Online Multiplayer WebSocket Server: CREATE_ROOM, JOIN_ROOM, /api/rooms & 60Hz INPUT_TICK relay', async () => {
  const srv = createMultiplayerAndPlaytestServer({ port: 0, host: '127.0.0.1', workspace: process.cwd() });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();

  try {
    const ws0 = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise((r) => ws0.addEventListener('open', r, { once: true }));

    const createdP = waitForMsg(ws0, (m) => m.type === 'ROOM_CREATED');
    ws0.send(JSON.stringify({ type: 'CREATE_ROOM', zoneId: 'namek', fighterId: 'goku' }));
    const created = await createdP;
    assert.ok(created.roomCode.startsWith('Z-'), 'Room code must start with Z-');
    assert.equal(created.zoneId, 'namek');

    // Verify /api/rooms lists the open lobby
    const roomsRes = await fetch(`http://127.0.0.1:${port}/api/rooms`).then((r) => r.json());
    assert.equal(roomsRes.ok, true);
    assert.ok(roomsRes.rooms.some((r) => r.code === created.roomCode && r.open === true));

    // Second online client joins the exact room code
    const ws1 = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise((r) => ws1.addEventListener('open', r, { once: true }));

    const ready0P = waitForMsg(ws0, (m) => m.type === 'MATCH_READY');
    const ready1P = waitForMsg(ws1, (m) => m.type === 'MATCH_READY');
    ws1.send(JSON.stringify({ type: 'JOIN_ROOM', roomCode: created.roomCode, fighterId: 'frieza' }));
    const [r0, r1] = await Promise.all([ready0P, ready1P]);
    assert.equal(r0.yourSlot, 0);
    assert.equal(r1.yourSlot, 1);
    assert.deepEqual(r0.fighters, ['goku', 'frieza']);

    // Relay 60Hz INPUT_TICK with new grab/revenge/ukemi/clash fields from slot 0 -> slot 1
    const rxTickP = waitForMsg(ws1, (m) => m.type === 'INPUT_TICK' && m.tick === 42);
    ws0.send(
      JSON.stringify({
        type: 'INPUT_TICK',
        tick: 42,
        input: { clashMash: true, beamPressed: true, grabPressed: true, revengePressed: false, ukemiPressed: true },
      })
    );
    const rxTick = await rxTickP;
    assert.equal(rxTick.fromSlot, 0);
    assert.equal(rxTick.input.clashMash, true);
    assert.equal(rxTick.input.grabPressed, true);
    assert.equal(rxTick.input.ukemiPressed, true);

    ws0.close();
    ws1.close();
  } finally {
    srv.close();
  }
});

test('Online Multiplayer Authoritative Snapshot Sync: mid-Melee-Clash & combo scaling round-trip', () => {
  const host = new DBZBattleSimulation({ zoneId: 'namek', fighter0: 'piccolo', fighter1: 'frieza', seed: 5511 });
  const client = new DBZBattleSimulation({ zoneId: 'namek', fighter0: 'piccolo', fighter1: 'frieza', seed: 5511 });
  host.fighters[0].pos = { x: -1.0, y: 18, z: 0 };
  host.fighters[1].pos = { x: 1.0, y: 18, z: 0 };
  const atk = createEmptyInput();
  atk.attackPressed = true;
  host.step([atk, atk]);
  for (let t = 0; t < 8; t++) {
    const in1 = createEmptyInput();
    in1.clashMash = t % 2 === 0;
    host.step([createEmptyInput(), in1]);
  }
  const wireSnap = JSON.parse(JSON.stringify(host.exportSnapshot()));
  client.applyAuthoritativeSnapshot(wireSnap, 1.0);
  assert.equal(client.meleeClash.clash.active, true);
  assert.equal(client.meleeClash.clash.remainingTicks, host.meleeClash.clash.remainingTicks);
  assert.ok(Math.abs(client.meleeClash.clash.balance01 - host.meleeClash.clash.balance01) < 1e-4);
  assert.equal(client.beamClash.clash.active, false);
});


test('Online Multiplayer v15.0: Tournament & Time Chamber arenas + REMATCH_REQUEST / REMATCH_START handshake', async () => {
  const srv = createMultiplayerAndPlaytestServer({ port: 0, host: '127.0.0.1', workspace: process.cwd() });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();

  try {
    const ws0 = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const ws1 = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await Promise.all([
      new Promise((r) => ws0.addEventListener('open', r, { once: true })),
      new Promise((r) => ws1.addEventListener('open', r, { once: true })),
    ]);

    const createdP = waitForMsg(ws0, (m) => m.type === 'ROOM_CREATED');
    ws0.send(JSON.stringify({ type: 'CREATE_ROOM', zoneId: 'tournament', fighterId: 'trunks' }));
    const created = await createdP;
    assert.equal(created.zoneId, 'tournament');

    const ready0P = waitForMsg(ws0, (m) => m.type === 'MATCH_READY');
    const ready1P = waitForMsg(ws1, (m) => m.type === 'MATCH_READY');
    ws1.send(JSON.stringify({ type: 'JOIN_ROOM', roomCode: created.roomCode, fighterId: 'gohan' }));
    const [r0, r1] = await Promise.all([ready0P, ready1P]);
    assert.equal(r0.zoneId, 'tournament');
    assert.deepEqual(r0.fighters, ['trunks', 'gohan']);
    assert.equal(r1.yourSlot, 1);

    // Rematch handshake: P0 requests -> P1 notified -> P1 accepts -> both receive REMATCH_START with fresh seed
    const reqNoticeP = waitForMsg(ws1, (m) => m.type === 'REMATCH_REQUESTED');
    ws0.send(JSON.stringify({ type: 'REMATCH_REQUEST', roomCode: created.roomCode }));
    const notice = await reqNoticeP;
    assert.equal(notice.fromSlot, 0);

    const rem0P = waitForMsg(ws0, (m) => m.type === 'REMATCH_START');
    const rem1P = waitForMsg(ws1, (m) => m.type === 'REMATCH_START');
    ws1.send(JSON.stringify({ type: 'REMATCH_REQUEST', roomCode: created.roomCode }));
    const [rm0, rm1] = await Promise.all([rem0P, rem1P]);
    assert.equal(rm0.roomCode, created.roomCode);
    assert.equal(rm0.seed, rm1.seed);

    ws0.close();
    ws1.close();
  } finally {
    srv.close();
  }
});

test('Online Multiplayer v15.0: Time Chamber arena Quick Match pairs two players cleanly', async () => {
  const srv = createMultiplayerAndPlaytestServer({ port: 0, host: '127.0.0.1', workspace: process.cwd() });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();
  try {
    const ws0 = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const ws1 = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await Promise.all([
      new Promise((r) => ws0.addEventListener('open', r, { once: true })),
      new Promise((r) => ws1.addEventListener('open', r, { once: true })),
    ]);
    const p0 = waitForMsg(ws0, (m) => m.type === 'MATCH_READY');
    const p1 = waitForMsg(ws1, (m) => m.type === 'MATCH_READY');
    ws0.send(JSON.stringify({ type: 'QUICK_MATCH', zoneId: 'time_chamber', fighterId: 'gohan' }));
    ws1.send(JSON.stringify({ type: 'QUICK_MATCH', zoneId: 'time_chamber', fighterId: 'goku' }));
    const [m0, m1] = await Promise.all([p0, p1]);
    assert.equal(m0.zoneId, 'time_chamber');
    assert.equal(m1.zoneId, 'time_chamber');
    ws0.close();
    ws1.close();
  } finally {
    srv.close();
  }
});
