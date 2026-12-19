import test from 'node:test';
import assert from 'node:assert/strict';
import { createMultiplayerAndPlaytestServer, parseCli } from '../server/multiplayer_server.mjs';
import { DBZBattleSimulation, createEmptyInput } from '../src/sim/battleSim.mjs';
import { WebRTCDataTransport, buildIceServers, DEFAULT_ICE_SERVERS, createTurnIceServerPreset } from '../src/net/webrtcTransport.mjs';
import {
  NetClient,
  resolveRelayWsUrl,
  deriveRoomsApiUrl,
  isStaticHostOrigin,
  isLocalOrLanHost,
  parseInviteRoomFromUrl,
  buildInviteRoomUrl,
} from '../src/net/NetClient.mjs';
import {
  ServerlessSignalingClient,
  encodeMqttConnect,
  encodeMqttSubscribe,
  encodeMqttUnsubscribe,
  encodeMqttPublish,
  encodeMqttPingReq,
  encodeMqttDisconnect,
  decodeMqttPackets,
  DEFAULT_MQTT_BROKERS,
  roomDirectoryTopic,
  roomSignalTopic,
} from '../src/net/serverlessSignaling.mjs';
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
  assert.equal(typeof DEFAULT_A11Y_SETTINGS.pointerLockFreeFly, 'boolean');
  assert.equal(
    store.shouldAllowPointerLock({ isAgentMode: true, lockOn: false, isAttract: false }),
    false,
    'Pointer lock must NEVER enable in ?agent=1 mode'
  );
  assert.equal(
    store.shouldAllowPointerLock({ isAgentMode: false, lockOn: true, isAttract: false }),
    false,
    'Pointer lock must stay disabled while locked on'
  );
  assert.equal(store.a11y.baseFov, 62);
  store.updateA11y({ baseFov: 95, reducedFlash: true, fogRelief: true, colorblindMode: 'protanopia', pointerLockFreeFly: true });
  assert.equal(
    store.shouldAllowPointerLock({ isAgentMode: false, lockOn: false, isAttract: false }),
    true,
    'Pointer lock must enable for live human free-flight when enabled'
  );
  assert.equal(
    store.shouldAllowPointerLock({ isAgentMode: true, lockOn: false, isAttract: false }),
    false,
    'Agent mode guard must override pointerLockFreeFly=true'
  );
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

// ---------------------------------------------------------------------------
// In-Memory Mock MQTT 3.1.1 Broker Network for Deterministic Multi-Relay Tests
// ---------------------------------------------------------------------------
function mqttTopicMatches(filter, topic) {
  const f = filter.split('/');
  const t = topic.split('/');
  for (let i = 0; i < f.length; i++) {
    if (f[i] === '#') return true;
    if (i >= t.length) return false;
    if (f[i] !== '+' && f[i] !== t[i]) return false;
  }
  return f.length === t.length;
}

function createMockMqttCluster({ failUrls = new Set(), latencyMs = 2 } = {}) {
  const brokers = new Map();
  function getBroker(url) {
    if (!brokers.has(url)) brokers.set(url, { clients: new Set(), retained: new Map() });
    return brokers.get(url);
  }
  function createWs(url) {
    const ws = { url, readyState: 0, binaryType: 'arraybuffer', onopen: null, onmessage: null, onerror: null, onclose: null };
    const broker = getBroker(url);
    const subs = new Set();
    let rxBuf = new Uint8Array(0);
    const deliver = (bytes) => {
      if (ws.readyState !== 1) return;
      const copy = new Uint8Array(bytes);
      setTimeout(() => { if (ws.readyState === 1) ws.onmessage?.({ data: copy.buffer }); }, latencyMs);
    };
    const clientRec = { ws, subs, deliver };

    setTimeout(() => {
      if (failUrls.has(url)) {
        ws.readyState = 3;
        ws.onerror?.(new Error('mock broker offline'));
        ws.onclose?.({ code: 1006 });
        return;
      }
      ws.readyState = 1;
      broker.clients.add(clientRec);
      ws.onopen?.();
    }, latencyMs);

    ws.send = (data) => {
      if (ws.readyState !== 1) return;
      const chunk = data instanceof Uint8Array ? data : new Uint8Array(data);
      const merged = new Uint8Array(rxBuf.length + chunk.length);
      merged.set(rxBuf, 0);
      merged.set(chunk, rxBuf.length);
      const { packets, remaining } = decodeMqttPackets(merged);
      rxBuf = remaining;
      for (const pkt of packets) {
        if (pkt.type === 'OTHER' && pkt.typeCode === 0x10) {
          deliver(new Uint8Array([0x20, 0x02, 0x00, 0x00])); // CONNACK OK
        } else if (pkt.type === 'OTHER' && pkt.typeCode === 0x80) {
          // Parse SUBSCRIBE topics directly from the raw packet buffer for exact broker emulation
          // Extract length-prefixed strings after 2-byte packetId
          const subRaw = chunk;
          let idx = 1;
          while (subRaw[idx] & 0x80) idx++;
          idx += 1; // skip remaining length byte
          const pidHi = subRaw[idx], pidLo = subRaw[idx + 1];
          let p = idx + 2;
          const added = [];
          while (p + 2 <= subRaw.length) {
            const tl = (subRaw[p] << 8) | subRaw[p + 1];
            p += 2;
            const filter = new TextDecoder().decode(subRaw.subarray(p, p + tl));
            p += tl + 1; // + QoS byte
            subs.add(filter);
            added.push(filter);
          }
          deliver(new Uint8Array([0x90, 2 + added.length, pidHi, pidLo, ...added.map(() => 0)]));
          for (const [rTopic, rPayload] of broker.retained) {
            if (added.some((flt) => mqttTopicMatches(flt, rTopic))) {
              deliver(encodeMqttPublish(rTopic, rPayload, { retain: true }));
            }
          }
        } else if (pkt.type === 'OTHER' && pkt.typeCode === 0xa0) {
          const unsubRaw = chunk;
          let idx = 1;
          while (unsubRaw[idx] & 0x80) idx++;
          idx += 1;
          const pidHi = unsubRaw[idx], pidLo = unsubRaw[idx + 1];
          let p = idx + 2;
          while (p + 2 <= unsubRaw.length) {
            const tl = (unsubRaw[p] << 8) | unsubRaw[p + 1];
            p += 2;
            const filter = new TextDecoder().decode(unsubRaw.subarray(p, p + tl));
            p += tl;
            subs.delete(filter);
          }
          deliver(new Uint8Array([0xb0, 0x02, pidHi, pidLo]));
        } else if (pkt.type === 'OTHER' && pkt.typeCode === 0xc0) {
          deliver(new Uint8Array([0xd0, 0x00])); // PINGRESP
        } else if (pkt.type === 'PUBLISH') {
          if (pkt.retain) {
            if (pkt.payload.length === 0) broker.retained.delete(pkt.topic);
            else broker.retained.set(pkt.topic, pkt.payload);
          }
          const out = encodeMqttPublish(pkt.topic, pkt.payload, { retain: false });
          for (const c of broker.clients) {
            for (const flt of c.subs) {
              if (mqttTopicMatches(flt, pkt.topic)) { c.deliver(out); break; }
            }
          }
        }
      }
    };
    ws.close = () => {
      if (ws.readyState === 3) return;
      ws.readyState = 3;
      broker.clients.delete(clientRec);
      ws.onclose?.({ code: 1000 });
    };
    return ws;
  }
  return { brokers, createWs };
}

test('v18.0 MQTT 3.1.1 Binary Codec: CONNECT, SUBSCRIBE, PUBLISH (retain + >127B varint) & partial/coalesced stream decode', () => {
  const connPkt = encodeMqttConnect('dbz_unit_client', { keepAliveSec: 45, cleanSession: true });
  assert.equal(connPkt[0], 0x10);
  // Protocol string "MQTT" (0x00, 0x04, 'M','Q','T','T'), level 4, cleanSession=0x02, keepAlive=45
  assert.deepEqual(Array.from(connPkt.slice(2, 12)), [0, 4, 77, 81, 84, 84, 4, 2, 0, 45]);

  const subPkt = encodeMqttSubscribe(7, ['dbz-sh/v18/rooms/+', 'dbz-sh/v18/sig/Z-1234']);
  assert.equal(subPkt[0], 0x82);
  const unsubPkt = encodeMqttUnsubscribe(8, 'dbz-sh/v18/sig/Z-1234');
  assert.equal(unsubPkt[0], 0xa2);
  assert.deepEqual(Array.from(encodeMqttPingReq()), [0xc0, 0x00]);
  assert.deepEqual(Array.from(encodeMqttDisconnect()), [0xe0, 0x00]);

  // Multi-byte Variable Byte Integer (>127 bytes payload) + retain flag
  const bigPayload = JSON.stringify({ roomCode: 'Z-7777', pad: 'KAMEHAMEHA'.repeat(25) });
  const pubBig = encodeMqttPublish('dbz-sh/v18/rooms/Z-7777', bigPayload, { retain: true });
  assert.equal(pubBig[0], 0x31, 'PUBLISH with retain=true must set header 0x31');
  assert.ok((pubBig[1] & 0x80) !== 0, 'Payload >127 bytes must use multi-byte MQTT Remaining Length');

  // Empty retained payload (room clear)
  const pubClear = encodeMqttPublish('dbz-sh/v18/rooms/Z-7777', '', { retain: true });
  const decClear = decodeMqttPackets(pubClear);
  assert.equal(decClear.packets.length, 1);
  assert.equal(decClear.packets[0].retain, true);
  assert.equal(decClear.packets[0].payload.length, 0);
  assert.equal(decClear.packets[0].text, '');

  // Coalesced stream: CONNACK + SUBACK + big PUBLISH + PINGRESP split across arbitrary chunks!
  const connack = new Uint8Array([0x20, 0x02, 0x00, 0x00]);
  const suback = new Uint8Array([0x90, 0x03, 0x00, 0x07, 0x00]);
  const pingresp = new Uint8Array([0xd0, 0x00]);
  const combined = new Uint8Array(connack.length + suback.length + pubBig.length + pingresp.length);
  let off = 0;
  for (const part of [connack, suback, pubBig, pingresp]) { combined.set(part, off); off += part.length; }

  // Feed in 11-byte chunks to verify partial-packet buffering!
  let rem = new Uint8Array(0);
  const allDecoded = [];
  for (let i = 0; i < combined.length; i += 11) {
    const piece = combined.subarray(i, Math.min(combined.length, i + 11));
    const buf = new Uint8Array(rem.length + piece.length);
    buf.set(rem, 0);
    buf.set(piece, rem.length);
    const res = decodeMqttPackets(buf);
    allDecoded.push(...res.packets);
    rem = res.remaining;
  }
  assert.equal(rem.length, 0);
  assert.equal(allDecoded.length, 4);
  assert.equal(allDecoded[0].type, 'CONNACK');
  assert.equal(allDecoded[0].returnCode, 0);
  assert.equal(allDecoded[1].type, 'SUBACK');
  assert.equal(allDecoded[1].packetId, 7);
  assert.equal(allDecoded[2].type, 'PUBLISH');
  assert.equal(allDecoded[2].retain, true);
  assert.equal(allDecoded[2].topic, 'dbz-sh/v18/rooms/Z-7777');
  assert.equal(allDecoded[2].text, bigPayload);
  assert.equal(allDecoded[3].type, 'PINGRESP');
});

test('v18.0 ServerlessSignalingClient: 90s room TTL expiry, multi-broker msgId dedupe & standby broker failover', async () => {
  assert.equal(DEFAULT_MQTT_BROKERS[0], 'wss://broker.hivemq.com:8884/mqtt');
  assert.equal(DEFAULT_MQTT_BROKERS[1], 'wss://broker.emqx.io:8084/mqtt');

  let clock = 1_700_000_000_000;
  const cluster = createMockMqttCluster({
    failUrls: new Set(['wss://dead1.mock/mqtt', 'wss://dead2.mock/mqtt']),
  });

  // Standby failover: 2 primary brokers fail -> 3rd standby connects automatically!
  const standbyClient = new ServerlessSignalingClient({
    brokers: ['wss://dead1.mock/mqtt', 'wss://dead2.mock/mqtt', 'wss://standby.mock/mqtt'],
    primaryParallelCount: 2,
    dialAllBrokers: false,
    standbyDelayMs: 400,
    connectTimeoutMs: 1500,
    webSocketFactory: cluster.createWs,
    nowFn: () => clock,
  });
  const sRes = await standbyClient.connect();
  assert.equal(sRes.connected, true);
  assert.deepEqual(sRes.activeBrokers, ['wss://standby.mock/mqtt']);
  standbyClient.disconnect();

  // Multi-broker parallel connect + msgId dedupe + 90s TTL expiry
  const dualBrokers = ['wss://b1.mock/mqtt', 'wss://b2.mock/mqtt'];
  const receivedSignals = [];
  const hostSig = new ServerlessSignalingClient({
    brokers: dualBrokers,
    webSocketFactory: cluster.createWs,
    nowFn: () => clock,
    heartbeatMs: 60000,
  });
  const guestSig = new ServerlessSignalingClient({
    brokers: dualBrokers,
    webSocketFactory: cluster.createWs,
    nowFn: () => clock,
    onSignal: (payload) => receivedSignals.push(payload),
  });

  await Promise.all([hostSig.connect(), guestSig.connect()]);
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(hostSig.getReadyBrokers().length, 2, 'Host must connect to both redundant brokers in parallel');
  assert.equal(guestSig.getReadyBrokers().length, 2, 'Guest must connect to both redundant brokers in parallel');

  hostSig.publishRoomDirectory({ roomCode: 'Z-5501', mode: 'coop_raid', zoneId: 'cell_games', raidBossId: 'super_perfect_cell_raid', hostFighter: 'gohan', players: 1 });
  await new Promise((r) => setTimeout(r, 30));
  const openNow = guestSig.getOpenRooms();
  assert.equal(openNow.length, 1);
  assert.equal(openNow[0].roomCode, 'Z-5501');
  assert.equal(openNow[0].raidBossId, 'super_perfect_cell_raid');

  // Verify msgId dedupe when host publishes once across BOTH brokers
  guestSig.subscribeRoom('Z-5501');
  await new Promise((r) => setTimeout(r, 20));
  hostSig.publishSignal('Z-5501', { type: 'PLAYER_UPDATE', fighterId: 'gohan' });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(receivedSignals.length, 1, 'Duplicate delivery across 2 redundant brokers must be deduplicated by msgId');

  // Advance clock past 90s TTL -> room auto-expires from Open Rooms!
  clock += 95_000;
  assert.equal(guestSig.getOpenRooms().length, 0, 'Rooms older than 90s must be pruned');

  hostSig.disconnect();
  guestSig.disconnect();
});

test('v18.0 NetClient GitHub Pages Serverless P2P: Open Rooms -> Waiting Room Sync -> WebRTC Handshake -> Rematch -> PEER_LEFT', async () => {
  assert.equal(isStaticHostOrigin({ hostname: 'modified-code-sai.github.io', search: '' }), true);
  assert.equal(isStaticHostOrigin({ hostname: '127.0.0.1', search: '' }), false);
  assert.equal(isStaticHostOrigin({ hostname: '127.0.0.1', search: '?serverless=1' }), true);
  assert.equal(isLocalOrLanHost('192.168.1.42'), true);
  assert.equal(isLocalOrLanHost('modified-code-sai.github.io'), false);

  const cluster = createMockMqttCluster();
  const mockBrokers = ['wss://gh1.mock/mqtt', 'wss://gh2.mock/mqtt'];
  const ghLocation = { protocol: 'https:', host: 'modified-code-sai.github.io', hostname: 'modified-code-sai.github.io', pathname: '/dbz-sparking-horizon/', origin: 'https://modified-code-sai.github.io', search: '' };

  // Mock WebRTC PeerConnection pair to verify WebRTC now activates over serverless_p2p too!
  const rtcSignalsLog = [];
  const createdChannels = [];
  function createPairedMockPC() {
    return {
      connectionState: 'connected',
      iceConnectionState: 'connected',
      localDescription: null,
      remoteDescription: null,
      createDataChannel(label) {
        const ch = { label, readyState: 'connecting', send(d) { this._peer?.onmessage?.({ data: d }); }, close() { this.readyState = 'closed'; } };
        createdChannels.push(ch);
        return ch;
      },
      async createOffer() { return { type: 'offer', sdp: 'v=0 serverless-offer' }; },
      async createAnswer() { return { type: 'answer', sdp: 'v=0 serverless-answer' }; },
      async setLocalDescription(d) {
        this.localDescription = d;
        setTimeout(() => this.onicecandidate?.({ candidate: { candidate: 'cand-p2p', sdpMid: '0' } }), 5);
      },
      async setRemoteDescription(d) { this.remoteDescription = d; },
      async addIceCandidate() {},
      close() { this.connectionState = 'closed'; },
    };
  }

  let matchHost = null, matchGuest = null, rematchHost = null, rematchGuest = null, peerLeftHost = null;
  let guestSeenRooms = [];
  const hostStatuses = [];
  const guestLobbyUpdates = [];

  const host = new NetClient({
    location: ghLocation,
    storage: null,
    mqttBrokers: mockBrokers,
    webSocketFactory: cluster.createWs,
    peerConnectionFactory: createPairedMockPC,
    onStatus: (s) => hostStatuses.push(s),
    onMatchReady: (m) => { matchHost = m; },
    onRematchStart: (m) => { rematchHost = m; },
    onPeerLeft: (m) => { peerLeftHost = m; },
  });
  const guest = new NetClient({
    location: ghLocation,
    storage: null,
    mqttBrokers: mockBrokers,
    webSocketFactory: cluster.createWs,
    peerConnectionFactory: createPairedMockPC,
    onOpenRoomsUpdate: (rooms) => { guestSeenRooms = rooms; },
    onLobbyUpdate: (l) => guestLobbyUpdates.push(l),
    onMatchReady: (m) => { matchGuest = m; },
    onRematchStart: (m) => { rematchGuest = m; },
  });

  const [tHost, tGuest] = await Promise.all([host.connect(), guest.connect()]);
  assert.equal(tHost, 'serverless_p2p', 'GitHub Pages must select serverless_p2p without trying /ws');
  assert.equal(tGuest, 'serverless_p2p');
  assert.equal(host.isLocalOnly, false);
  assert.equal(host.getTransportLabel(), 'Internet P2P');

  // Host creates room -> Guest sees it live in Open Rooms!
  host.createRoom('cell_games', 'gohan', { mode: 'coop_raid', raidBossId: 'super_perfect_cell_raid' });
  await new Promise((r) => setTimeout(r, 35));
  assert.ok(host.roomCode && host.roomCode.startsWith('Z-'));
  const fetched = await guest.fetchOpenRooms();
  assert.ok(fetched.some((r) => r.code === host.roomCode && r.mode === 'coop_raid' && r.zoneId === 'cell_games'));
  assert.ok(guestSeenRooms.some((r) => r.code === host.roomCode));

  // Verify PONG preserves waiting: true while host waits for guest!
  host._handleMessage({ type: 'PONG', clientTime: Date.now() - 20 });
  const lastHostStatus = hostStatuses[hostStatuses.length - 1];
  assert.equal(lastHostStatus.waiting, true, 'PONG must preserve waiting: true so WAITING · Z-XXXX is never wiped');

  // Guest joins via 1-click invite URL
  const inviteUrl = host.getInviteUrl({ baseUrl: 'https://modified-code-sai.github.io/dbz-sparking-horizon/' });
  assert.ok(inviteUrl.includes(`room=${host.roomCode}`));
  const parsed = parseInviteRoomFromUrl(inviteUrl);
  assert.equal(parsed.roomCode, host.roomCode);
  assert.equal(parsed.mode, 'coop_raid');

  guest.joinRoom(host.roomCode, 'goku', { mode: 'coop_raid', raidBossId: 'super_perfect_cell_raid' });
  await new Promise((r) => setTimeout(r, 60));

  assert.ok(matchHost && matchGuest, 'Both Host and Guest must receive MATCH_READY over serverless_p2p');
  assert.equal(matchHost.yourSlot, 0);
  assert.equal(matchGuest.yourSlot, 1);
  assert.equal(matchHost.seed, matchGuest.seed);
  assert.equal(matchHost.mode, 'coop_raid');
  assert.equal(guest.signaling.getOpenRooms().length, 0, 'Started room must be cleared from Open Rooms directory');

  // Verify WebRTC automatically negotiated over serverless_p2p!
  assert.ok(host.rtc && guest.rtc, 'WebRTC must initialize over serverless_p2p (not websocket-only!)');
  assert.equal(host.rtc.pc.remoteDescription?.type, 'answer', 'Host WebRTC must receive RTC_ANSWER via serverless signaling');
  assert.equal(guest.rtc.pc.remoteDescription?.type, 'offer', 'Guest WebRTC must receive RTC_OFFER via serverless signaling');

  // Test Instant Rematch over serverless_p2p!
  host.sendRematchReady();
  await new Promise((r) => setTimeout(r, 25));
  guest.sendRematchReady();
  await new Promise((r) => setTimeout(r, 45));
  assert.ok(rematchHost && rematchGuest, 'Both peers must receive REMATCH_START over serverless_p2p');
  assert.equal(rematchHost.seed, rematchGuest.seed);

  // Test Guest disconnect -> Host receives PEER_LEFT with coop_ally backfill role!
  guest.disconnect();
  await new Promise((r) => setTimeout(r, 40));
  assert.ok(peerLeftHost && peerLeftHost.departedSlot === 1 && peerLeftHost.backfillRole === 'coop_ally');

  host.disconnect();
});

test('v18.0 NetClient Protocol Guards: join timeout error, explicit broken/mixed-content relay error & honest Local Same-PC Only offline fallback', async () => {
  // 1. Explicit mixed-content ws:// relay on HTTPS emits clear onError instead of silently swallowing
  const mixedErrors = [];
  const mixedClient = new NetClient({
    relayUrl: 'ws://insecure.relay.example.com/ws',
    enableServerless: false,
    location: { protocol: 'https:', host: 'modified-code-sai.github.io', hostname: 'modified-code-sai.github.io', search: '' },
    storage: null,
    onError: (e) => mixedErrors.push(e),
  });
  await mixedClient.connect();
  assert.ok(mixedErrors.some((e) => e.toLowerCase().includes('mixed') || e.toLowerCase().includes('wss://')));
  assert.equal(mixedClient.isLocalOnly, true, 'Offline BroadcastChannel fallback must set isLocalOnly: true');
  assert.equal(mixedClient.getTransportLabel(), 'Local Same-PC Only');
  mixedClient.disconnect();

  // 2. Explicit broken wss:// relay emits clear onError + offline fallback emits isLocalOnly: true in onStatus
  const brokenErrors = [];
  const offlineStatuses = [];
  const brokenCluster = createMockMqttCluster({ failUrls: new Set(['wss://broken.relay.invalid/ws', 'wss://down.mock/mqtt']) });
  const brokenClient = new NetClient({
    relayUrl: 'wss://broken.relay.invalid/ws',
    mqttBrokers: ['wss://down.mock/mqtt'],
    webSocketFactory: brokenCluster.createWs,
    location: null,
    storage: null,
    wsConnectTimeoutMs: 800,
    onError: (e) => brokenErrors.push(e),
    onStatus: (s) => offlineStatuses.push(s),
  });
  const tier = await brokenClient.connect();
  assert.ok(brokenErrors.length >= 1 && brokenErrors[0].includes('broken.relay.invalid'));
  assert.equal(tier, 'broadcast_p2p');
  assert.equal(brokenClient.isLocalOnly, true);
  assert.ok(offlineStatuses.some((s) => s.isLocalOnly === true && s.transport === 'Local Same-PC Only'));
  brokenClient.disconnect();

  // 3. joinRoom() to non-existent room emits actionable timeout error instead of doing nothing
  const okCluster = createMockMqttCluster();
  const joinErrors = [];
  const joiner = new NetClient({
    forceServerless: true,
    mqttBrokers: ['wss://live.mock/mqtt'],
    webSocketFactory: okCluster.createWs,
    joinTimeoutMs: 550,
    onError: (e) => joinErrors.push(e),
  });
  await joiner.connect();
  joiner.joinRoom('Z-9999', 'vegeta');
  await new Promise((r) => setTimeout(r, 650));
  assert.ok(joinErrors.some((e) => e.includes('Z-9999') && e.toLowerCase().includes('not found or expired')));
  joiner.disconnect();
});

test('v18.0 WebRTC STUN/TURN Expansion & Transient Disconnected ICE-Restart Recovery', async () => {
  assert.ok(DEFAULT_ICE_SERVERS.length >= 4);
  assert.ok(DEFAULT_ICE_SERVERS.some((s) => s.urls.includes('cloudflare')));
  assert.ok(DEFAULT_ICE_SERVERS.some((s) => s.urls.includes('metered')));

  const preset = createTurnIceServerPreset({ urls: 'turn:relay.example.org:3478', username: 'goku', credential: 'ki9001' });
  assert.equal(preset.username, 'goku');
  const fromQuery = buildIceServers(null, { loc: { search: '?turn=turn:alice:secret@turn.example.org:3478' } });
  const turnEntry = fromQuery.find((s) => s.urls === 'turn:turn.example.org:3478');
  assert.ok(turnEntry && turnEntry.username === 'alice' && turnEntry.credential === 'secret');

  // Verify transient 'disconnected' triggers ICE restart instead of instant fallback
  const states = [];
  const signals = [];
  let offerCalls = 0;
  let mockPc = null;
  const rtc = new WebRTCDataTransport({
    iceRestartDelayMs: 60,
    iceRecoveryTimeoutMs: 400,
    maxIceRestarts: 1,
    sendSignal: (s) => signals.push(s),
    onStateChange: (s) => states.push(s.state),
    peerConnectionFactory: () => {
      mockPc = {
        connectionState: 'connected',
        iceConnectionState: 'connected',
        restarted: false,
        restartIce() { this.restarted = true; },
        createDataChannel(label) { return { label, readyState: 'open', send() {}, close() {} }; },
        async createOffer(opts) { offerCalls++; return { type: 'offer', sdp: opts?.iceRestart ? 'offer-restart' : 'offer-init' }; },
        async setLocalDescription() {},
        async setRemoteDescription() {},
        async addIceCandidate() {},
        close() {},
      };
      return mockPc;
    },
  });
  await rtc.startAsOfferer();
  assert.equal(rtc.state, 'open');

  // Simulate transient Wi-Fi blip ('disconnected') -> enters 'reconnecting', sends iceRestart offer, recovers to 'open'!
  mockPc.connectionState = 'disconnected';
  mockPc.onconnectionstatechange();
  assert.equal(rtc.state, 'reconnecting');
  await new Promise((r) => setTimeout(r, 95));
  assert.equal(mockPc.restarted, true);
  assert.equal(rtc.iceRestartCount, 1);
  assert.ok(signals.some((s) => s.type === 'RTC_OFFER' && s.iceRestart === true));
  assert.equal(offerCalls, 2);

  mockPc.connectionState = 'connected';
  mockPc.onconnectionstatechange();
  assert.equal(rtc.state, 'open');
  assert.equal(states.includes('fallback'), false, 'Recovered ICE restart must not drop to fallback');
  rtc.close();
});

test('v18.0 Server CLI --lan / HOST env & LOBBY_READY / CANCEL_ROOM WS handlers', async () => {
  assert.equal(parseCli(['node', 'srv.mjs'], {}).host, '127.0.0.1');
  assert.equal(parseCli(['node', 'srv.mjs', '--lan'], {}).host, '0.0.0.0');
  assert.equal(parseCli(['node', 'srv.mjs', '--host', '0.0.0.0'], {}).host, '0.0.0.0');
  assert.equal(parseCli(['node', 'srv.mjs'], { HOST: '0.0.0.0', PORT: '5050' }).host, '0.0.0.0');
  assert.equal(parseCli(['node', 'srv.mjs'], { HOST: '0.0.0.0', PORT: '5050' }).port, 5050);

  const srv = createMultiplayerAndPlaytestServer({ port: 0, host: '127.0.0.1', workspace: process.cwd() });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();
  try {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    const createdP = waitForMsg(ws, (m) => m.type === 'ROOM_CREATED');
    ws.send(JSON.stringify({ type: 'CREATE_ROOM', zoneId: 'cell_games', fighterId: 'cell' }));
    const created = await createdP;

    const readyP = waitForMsg(ws, (m) => m.type === 'LOBBY_READY');
    ws.send(JSON.stringify({ type: 'LOBBY_READY', roomCode: created.roomCode, ready: true }));
    const readyMsg = await readyP;
    assert.equal(readyMsg.ready, true);
    assert.deepEqual(readyMsg.readySlots, [0]);

    const cancelP = waitForMsg(ws, (m) => m.type === 'ROOM_CANCELED');
    ws.send(JSON.stringify({ type: 'CANCEL_ROOM', roomCode: created.roomCode }));
    const canceled = await cancelP;
    assert.equal(canceled.roomCode, created.roomCode);

    const api = await fetch(`http://127.0.0.1:${port}/api/rooms`).then((r) => r.json());
    assert.equal(api.rooms.some((r) => r.code === created.roomCode), false, 'Canceled room must be removed from /api/rooms');
    ws.close();
  } finally {
    srv.close();
  }
});

test('v18.0 Serverless Waiting Room (sendLobbyUpdate/sendLobbyReady/cancelRoom), Quick Match & Tier 3 MQTT Relay', async () => {
  const cluster = createMockMqttCluster();
  const brokers = ['wss://wr1.mock/mqtt', 'wss://wr2.mock/mqtt'];
  let readyH = null, readyG = null, rxInputG = null, rxChecksumG = null;
  const hostLobbies = [], guestLobbies = [];

  const h = new NetClient({
    forceServerless: true,
    enableWebRTC: false, // Force Tier 3 emergency MQTT-WSS relay!
    mqttBrokers: brokers,
    webSocketFactory: cluster.createWs,
    onLobbyUpdate: (l) => hostLobbies.push(l),
    onMatchReady: (m) => { readyH = m; },
  });
  const g = new NetClient({
    forceServerless: true,
    enableWebRTC: false,
    mqttBrokers: brokers,
    webSocketFactory: cluster.createWs,
    onLobbyUpdate: (l) => guestLobbies.push(l),
    onMatchReady: (m) => { readyG = m; },
    onRemoteInput: (m) => { rxInputG = m; },
    onChecksumSync: (m) => { rxChecksumG = m; },
  });

  try {
    await Promise.all([h.connect(), g.connect()]);

    // 1. Create room and cancelRoom() -> immediately removed from Open Rooms
    h.createRoom('wasteland', 'goku');
    await new Promise((r) => setTimeout(r, 30));
    const tempCode = h.roomCode;
    assert.ok((await g.fetchOpenRooms()).some((r) => r.code === tempCode));
    h.cancelRoom();
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(h.roomCode, null);
    assert.equal((await g.fetchOpenRooms()).some((r) => r.code === tempCode), false);

    // 2. Waiting Room with waitForReady: true -> update fighter/zone -> both ready -> MATCH_READY!
    h.createRoom('wasteland', 'goku', { waitForReady: true });
    await new Promise((r) => setTimeout(r, 30));
    g.joinRoom(h.roomCode, 'vegeta');
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(readyH, null, 'waitForReady room must stay in Waiting Room until both players ready up');

    h.sendLobbyUpdate({ fighterId: 'gohan', zoneId: 'cell_games' });
    g.sendLobbyUpdate({ fighterId: 'cell' });
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(guestLobbies[guestLobbies.length - 1]?.zoneId, 'cell_games');
    assert.equal(hostLobbies[hostLobbies.length - 1]?.guest?.fighterId, 'cell');

    h.sendLobbyReady(true);
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(readyH, null);
    g.sendLobbyReady(true);
    await new Promise((r) => setTimeout(r, 45));
    assert.ok(readyH && readyG, 'Both peers ready must launch MATCH_READY');
    assert.equal(readyG.zoneId, 'cell_games');
    assert.deepEqual(readyG.fighters, ['gohan', 'cell']);

    // 3. Tier 3 Emergency MQTT-WSS Relay carries INPUT_TICK & CHECKSUM_SYNC when WebRTC is unavailable
    h.sendInputTick(55, { beamPressed: true, attackPressed: true });
    h.sendChecksumSync(60, '0xdeadbeef');
    await new Promise((r) => setTimeout(r, 45));
    assert.ok(rxInputG && rxInputG.tick === 55 && rxInputG.input.beamPressed === true);
    assert.ok(rxChecksumG && rxChecksumG.tick === 60 && rxChecksumG.checksum === '0xdeadbeef');

    // 4. Quick Match across Internet Open Rooms directory
    h.cancelRoom();
    g.cancelRoom();
    readyH = null; readyG = null;
    h.quickMatch('namek', 'piccolo', { mode: 'pvp_1v1' });
    await new Promise((r) => setTimeout(r, 35));
    assert.ok(h.roomCode && h.roomCode.startsWith('Z-'));
    g.quickMatch('namek', 'frieza', { mode: 'pvp_1v1' });
    await new Promise((r) => setTimeout(r, 60));
    assert.ok(readyH && readyG && readyH.roomCode === readyG.roomCode);
    assert.deepEqual(readyH.fighters, ['piccolo', 'frieza']);
  } finally {
    h.disconnect();
    g.disconnect();
  }
});
