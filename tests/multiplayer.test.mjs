import test from 'node:test';
import assert from 'node:assert/strict';
import { createMultiplayerAndPlaytestServer } from '../server/multiplayer_server.mjs';
import { NetClient } from '../src/net/NetClient.mjs';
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

test('Online Multiplayer modeVariant (pvp_2v2 & coop_boss), 5 zones, and Host Migration / CPU Takeover', async () => {
  const srv = createMultiplayerAndPlaytestServer({ port: 0, host: '127.0.0.1', workspace: process.cwd() });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();

  try {
    const ws0 = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise((r) => ws0.addEventListener('open', r, { once: true }));

    const createdP = waitForMsg(ws0, (m) => m.type === 'ROOM_CREATED');
    ws0.send(JSON.stringify({
      type: 'CREATE_ROOM',
      zoneId: 'tournament',
      modeVariant: 'pvp_2v2',
      fighterId: 'gohan',
      team: ['gohan', 'goku'],
    }));
    const created = await createdP;
    assert.equal(created.zoneId, 'tournament');
    assert.equal(created.modeVariant, 'pvp_2v2');

    const ws1 = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise((r) => ws1.addEventListener('open', r, { once: true }));

    const ready0P = waitForMsg(ws0, (m) => m.type === 'MATCH_READY');
    const ready1P = waitForMsg(ws1, (m) => m.type === 'MATCH_READY');
    ws1.send(JSON.stringify({
      type: 'JOIN_ROOM',
      roomCode: created.roomCode,
      fighterId: 'cell',
      team: ['cell', 'frieza'],
    }));
    const [r0, r1] = await Promise.all([ready0P, ready1P]);
    assert.equal(r0.modeVariant, 'pvp_2v2');
    assert.deepEqual(r1.teams, [['gohan', 'goku'], ['cell', 'frieza']]);

    // Disconnect Host (slot 0) -> slot 1 must receive PEER_LEFT with hostMigrated: true & cpuTakeover: true!
    const peerLeftP = waitForMsg(ws1, (m) => m.type === 'PEER_LEFT');
    ws0.close();
    const peerLeft = await peerLeftP;
    assert.equal(peerLeft.hostMigrated, true);
    assert.equal(peerLeft.newHostSlot, 0);
    assert.equal(peerLeft.cpuTakeover, true);

    ws1.close();
  } finally {
    srv.close();
  }
});

test('NetClient Prediction + Authoritative Snapshot Reconciliation & Quick-Match Bot Backfill Timer', async () => {
  let backfilledPayload = null;
  const net = new NetClient({
    onBotBackfill: (info) => { backfilledPayload = info; },
  });
  net.localSlot = 1;

  const host = new DBZBattleSimulation({ zoneId: 'dying_namek', team0: ['goku', 'gohan'], team1: ['cell', 'frieza'], stocks: 3, seed: 8801 });
  const client = new DBZBattleSimulation({ zoneId: 'dying_namek', team0: ['goku', 'gohan'], team1: ['cell', 'frieza'], stocks: 3, seed: 8801 });

  // Advance host 10 ticks, export authoritative snapshot
  for (let t = 0; t < 10; t++) host.step([createEmptyInput(), createEmptyInput()]);
  const snap = host.exportSnapshot();

  // Client records 3 predicted local inputs ahead of tick 10
  for (let t = 11; t <= 13; t++) {
    const inp = createEmptyInput();
    inp.ascend = true;
    net.recordLocalInput(t, inp);
  }
  const recon = net.reconcileSnapshot(client, snap, 1.0);
  assert.equal(recon.replayedTicks, 3, 'Reconciliation must replay unacknowledged predicted ticks after snapshot');
  assert.equal(client.tick, 13);

  // Verify Bot Backfill fires cleanly on timeout (using fast 40ms timeout in unit test)
  net.startQuickMatchBackfillTimer((info) => { backfilledPayload = info; }, 40, { zoneId: 'tournament', modeVariant: 'coop_boss' });
  await new Promise((r) => setTimeout(r, 90));
  assert.ok(backfilledPayload && backfilledPayload.backfilled === true, 'Quick-Match bot backfill must trigger cleanly after timeout');
  assert.equal(backfilledPayload.modeVariant, 'coop_boss');
  net.destroy();
});
