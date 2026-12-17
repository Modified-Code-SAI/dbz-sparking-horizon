import test from 'node:test';
import assert from 'node:assert/strict';
import { createMultiplayerAndPlaytestServer } from '../server/multiplayer_server.mjs';
import { DBZBattleSimulation, createEmptyInput } from '../src/sim/battleSim.mjs';
import { WebRTCDataTransport, buildIceServers } from '../src/net/webrtcTransport.mjs';
import { NetClient, resolveRelayWsUrl, deriveRoomsApiUrl } from '../src/net/NetClient.mjs';
import { InputConfigStore, DEFAULT_A11Y_SETTINGS } from '../src/input/inputManager.mjs';
import { OnboardingRibbonController, isAgentCaptureMode } from '../src/ui/onboardingRibbon.mjs';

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

test('Online Multiplayer v16.0: 3v3 Squads sync, WebRTC signaling relay (RTC_OFFER/ANSWER/ICE) & PEER_LEFT disconnect', async () => {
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
    ws0.send(JSON.stringify({
      type: 'CREATE_ROOM',
      zoneId: 'namek',
      fighterId: 'goku',
      teamSize: 3,
      team: ['goku', 'trunks', 'gohan'],
    }));
    const created = await createdP;
    assert.equal(created.teamSize, 3);
    assert.deepEqual(created.team, ['goku', 'trunks', 'gohan']);

    const roomsRes = await fetch(`http://127.0.0.1:${port}/api/rooms`).then((r) => r.json());
    const listed = roomsRes.rooms.find((r) => r.code === created.roomCode);
    assert.ok(listed && listed.teamSize === 3, 'Open rooms list must expose 3v3 teamSize');

    const r0P = waitForMsg(ws0, (m) => m.type === 'MATCH_READY');
    const r1P = waitForMsg(ws1, (m) => m.type === 'MATCH_READY');
    ws1.send(JSON.stringify({
      type: 'JOIN_ROOM',
      roomCode: created.roomCode,
      fighterId: 'vegeta',
      teamSize: 3,
      team: ['vegeta', 'piccolo', 'frieza'],
    }));
    const [r0, r1] = await Promise.all([r0P, r1P]);
    assert.equal(r0.teamSize, 3);
    assert.deepEqual(r0.teams, [['goku', 'trunks', 'gohan'], ['vegeta', 'piccolo', 'frieza']]);
    assert.deepEqual(r1.teams, [['goku', 'trunks', 'gohan'], ['vegeta', 'piccolo', 'frieza']]);

    // WebRTC signaling relay: RTC_OFFER -> RTC_ANSWER -> RTC_ICE
    const offerP = waitForMsg(ws1, (m) => m.type === 'RTC_OFFER');
    ws0.send(JSON.stringify({ type: 'RTC_OFFER', sdp: 'v=0 mock-offer' }));
    const offerMsg = await offerP;
    assert.equal(offerMsg.fromSlot, 0);
    assert.equal(offerMsg.sdp, 'v=0 mock-offer');

    const ansP = waitForMsg(ws0, (m) => m.type === 'RTC_ANSWER');
    ws1.send(JSON.stringify({ type: 'RTC_ANSWER', sdp: 'v=0 mock-answer' }));
    const ansMsg = await ansP;
    assert.equal(ansMsg.fromSlot, 1);
    assert.equal(ansMsg.sdp, 'v=0 mock-answer');

    const iceP = waitForMsg(ws1, (m) => m.type === 'RTC_ICE');
    ws0.send(JSON.stringify({ type: 'RTC_ICE', candidate: { candidate: 'candidate:1 1 udp 123 127.0.0.1 9000 typ host' } }));
    const iceMsg = await iceP;
    assert.equal(iceMsg.fromSlot, 0);
    assert.ok(iceMsg.candidate.candidate.includes('127.0.0.1'));

    // Disconnect peer 1 -> peer 0 receives PEER_LEFT with departedSlot=1 for AI Bot Backfill
    const leftP = waitForMsg(ws0, (m) => m.type === 'PEER_LEFT');
    ws1.close();
    const leftMsg = await leftP;
    assert.equal(leftMsg.roomCode, created.roomCode);
    assert.equal(leftMsg.departedSlot, 1);

    ws0.close();
  } finally {
    srv.close();
  }
});

test('WebRTCDataTransport v16.0: STUN/TURN config, SDP/ICE handshake, DataChannel relay & graceful fallback', async () => {
  const customIce = buildIceServers([
    { urls: 'stun:stun.example.org:3478' },
    { urls: 'turn:turn.example.org:3478', username: 'u', credential: 'p' },
  ]);
  assert.equal(customIce.length, 2);
  assert.equal(customIce[1].username, 'u');

  // Unsupported environment fallback (Node without RTCPeerConnection)
  const fallbackStates = [];
  const noRtc = new WebRTCDataTransport({
    onStateChange: (s) => fallbackStates.push(s.state),
  });
  const started = await noRtc.startAsOfferer();
  assert.equal(started, false);
  assert.equal(noRtc.send({ type: 'INPUT_TICK', tick: 1 }), false);
  assert.ok(fallbackStates.includes('unsupported'));

  // Mock paired PeerConnection factory verifying full offer/answer/ICE/DataChannel round-trip
  const channels = [];
  function createMockPC() {
    const pc = {
      connectionState: 'new',
      iceConnectionState: 'new',
      localDescription: null,
      remoteDescription: null,
      iceAdded: [],
      createDataChannel(label) {
        const ch = { label, readyState: 'connecting', send(data) { this._peer?.onmessage?.({ data }); }, close() { this.readyState = 'closed'; } };
        channels.push(ch);
        return ch;
      },
      async createOffer() { return { type: 'offer', sdp: 'mock-sdp-offer' }; },
      async createAnswer() { return { type: 'answer', sdp: 'mock-sdp-answer' }; },
      async setLocalDescription(d) {
        this.localDescription = d;
        setTimeout(() => this.onicecandidate?.({ candidate: { candidate: 'cand-local', sdpMid: '0' } }), 5);
      },
      async setRemoteDescription(d) { this.remoteDescription = d; },
      async addIceCandidate(c) { this.iceAdded.push(c); },
      close() { this.connectionState = 'closed'; },
    };
    return pc;
  }

  const rx0 = [];
  const rx1 = [];
  let t0, t1;
  t0 = new WebRTCDataTransport({
    iceServers: customIce,
    peerConnectionFactory: createMockPC,
    sendSignal: (msg) => t1.handleSignal(msg),
    onMessage: (m) => rx0.push(m),
  });
  t1 = new WebRTCDataTransport({
    iceServers: customIce,
    peerConnectionFactory: createMockPC,
    sendSignal: (msg) => t0.handleSignal(msg),
    onMessage: (m) => rx1.push(m),
  });

  t1.startAsAnswerer();
  // Queue ICE candidate BEFORE offer arrives to verify early-ICE buffering
  await t1.handleSignal({ type: 'RTC_ICE', candidate: { candidate: 'early-cand' } });
  const okOffer = await t0.startAsOfferer();
  assert.equal(okOffer, true);
  await new Promise((r) => setTimeout(r, 25));

  // Connect mock DataChannel pair
  const ch0 = channels[0];
  const ch1 = { label: ch0.label, readyState: 'open', send(data) { ch0.onmessage?.({ data }); }, close() { this.readyState = 'closed'; } };
  ch0._peer = ch1;
  ch0.readyState = 'open';
  t1.pc.ondatachannel({ channel: ch1 });
  ch0.onopen();

  assert.equal(t0.isOpen(), true);
  assert.equal(t1.isOpen(), true);
  assert.equal(t0.send({ type: 'INPUT_TICK', tick: 77, input: { beamPressed: true } }), true);
  assert.equal(rx1.length, 1);
  assert.equal(rx1[0].tick, 77);
  assert.ok(t1.pc.iceAdded.length >= 1, 'Buffered early ICE candidates must flush after remoteDescription');

  t0.close();
  t1.close();
});

test('NetClient v16.0: Configurable relay URL resolution, live 3v3 room pairing & PEER_LEFT failover', async () => {
  assert.equal(
    resolveRelayWsUrl('https://relay.example.com/ws', null, null),
    'wss://relay.example.com/ws'
  );
  assert.equal(
    resolveRelayWsUrl('', { protocol: 'https:', host: 'game.pages.dev', search: '?relay=wss://custom.relay/ws' }, null),
    'wss://custom.relay/ws'
  );
  assert.equal(
    deriveRoomsApiUrl('wss://custom.relay:8443/ws'),
    'https://custom.relay:8443/api/rooms'
  );

  const srv = createMultiplayerAndPlaytestServer({ port: 0, host: '127.0.0.1', workspace: process.cwd() });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  try {
    let ready0 = null;
    let ready1 = null;
    let rxInput1 = null;
    let peerLeft0 = null;

    const c0 = new NetClient({
      relayUrl: wsUrl,
      enableWebRTC: false,
      onMatchReady: (m) => { ready0 = m; },
      onPeerLeft: (m) => { peerLeft0 = m; },
    });
    const c1 = new NetClient({
      relayUrl: wsUrl,
      enableWebRTC: false,
      onMatchReady: (m) => { ready1 = m; },
      onRemoteInput: (m) => { rxInput1 = m; },
    });

    await Promise.all([c0.connect(), c1.connect()]);
    assert.equal(c0.transport, 'websocket');
    assert.equal(c1.transport, 'websocket');

    c0.createRoom('tournament', 'goku', { team: ['goku', 'trunks', 'gohan'], teamSize: 3 });
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(c0.roomCode && c0.roomCode.startsWith('Z-'));

    c1.joinRoom(c0.roomCode, 'vegeta', { team: ['vegeta', 'piccolo', 'frieza'], teamSize: 3 });
    await new Promise((r) => setTimeout(r, 60));

    assert.ok(ready0 && ready1);
    assert.equal(ready0.teamSize, 3);
    assert.deepEqual(ready1.teams[0], ['goku', 'trunks', 'gohan']);

    c0.sendInputTick(12, { attackPressed: true, zBurstPressed: true });
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(rxInput1 && rxInput1.tick === 12 && rxInput1.input.zBurstPressed === true);

    c1.disconnect();
    await new Promise((r) => setTimeout(r, 60));
    assert.ok(peerLeft0 && peerLeft0.departedSlot === 1, 'NetClient must trigger onPeerLeft when remote disconnects');

    c0.disconnect();
  } finally {
    srv.close();
  }
});

test('v16.0 Comfort Suite & Onboarding Ribbon: FOV/Flash/Fog/Protanopia/Opt-in PointerLock & ?agent=1 suppression', () => {
  const mem = new Map();
  const mockStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };

  const store = new InputConfigStore(mockStorage);
  assert.equal(DEFAULT_A11Y_SETTINGS.pointerLockFreeFly, false, 'Pointer lock must default OFF');
  assert.equal(store.a11y.baseFov, 62);
  store.updateA11y({ baseFov: 95, reducedFlash: true, fogRelief: true, colorblindMode: 'protanopia', pointerLockFreeFly: true });
  assert.equal(store.a11y.baseFov, 82, 'Base FOV must clamp to 82');
  store.updateA11y({ baseFov: 40 });
  assert.equal(store.a11y.baseFov, 54, 'Base FOV must clamp to 54');
  store.setActiveDevice('gamepad');
  assert.equal(store.getGlyph('guardVanish'), 'B');
  store.setActiveDevice('kbm');
  assert.equal(store.getGlyph('guardVanish'), 'F');

  // Verify persistence round-trip
  const reloaded = new InputConfigStore(mockStorage);
  assert.equal(reloaded.a11y.colorblindMode, 'protanopia');
  assert.equal(reloaded.a11y.reducedFlash, true);
  assert.equal(reloaded.a11y.fogRelief, true);

  // Onboarding ribbon auto-hides in ?agent=1
  assert.equal(isAgentCaptureMode('?agent=1'), true);
  const agentRibbon = new OnboardingRibbonController({ storage: mockStorage, agentMode: true });
  assert.equal(agentRibbon.startIfEligible('vs'), false);

  // First-run user completes 4 steps (Dash -> Rush -> Guard/Vanish -> Super Beam) and persists
  const ribbon = new OnboardingRibbonController({ storage: mockStorage, agentMode: false });
  assert.equal(ribbon.startIfEligible('vs'), true);
  assert.equal(ribbon.getCurrentStep().id, 'dash');
  ribbon.observeTick(1 / 60, { input: { dashTap: true }, events: [] });
  assert.equal(ribbon.getCurrentStep().id, 'rush');
  ribbon.observeTick(1 / 60, { input: {}, events: [{ type: 'melee_hit', attackerSlot: 0 }], localSlot: 0 });
  assert.equal(ribbon.getCurrentStep().id, 'guard_vanish');
  ribbon.observeTick(1 / 60, { input: {}, events: [{ type: 'super_perception_parry', slot: 0 }], localSlot: 0 });
  assert.equal(ribbon.getCurrentStep().id, 'beam');
  const fin = ribbon.observeTick(1 / 60, { input: {}, events: [{ type: 'beam_fired', slot: 0 }], localSlot: 0 });
  assert.equal(fin.finished, true);
  assert.equal(ribbon.completed, true);

  // Persisted across sessions
  const nextSession = new OnboardingRibbonController({ storage: mockStorage, agentMode: false });
  assert.equal(nextSession.startIfEligible('vs'), false);
});
