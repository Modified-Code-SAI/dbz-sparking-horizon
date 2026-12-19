/**
 * Zero-Backend Multi-Relay Internet P2P Signaling over Public TLS MQTT-WSS (v18.0).
 * Pure zero-dependency MQTT 3.1.1 binary framing over WebSocket (`wss://`, subprotocol `'mqtt'`).
 * Brokers ordered fastest live-verified first: HiveMQ + EMQX parallel, Eclipse standby failover.
 */

export const MQTT_NAMESPACE = 'dbz-sh/v18';
export const ROOM_TTL_MS = 90000;
export const ROOM_HEARTBEAT_MS = 20000;
export const DEFAULT_MQTT_BROKERS = Object.freeze([
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://broker.emqx.io:8084/mqtt',
  'wss://mqtt.eclipseprojects.io:443/mqtt',
]);

const _enc = new TextEncoder();
const _dec = new TextDecoder();
const _randId = (p) => `${p}_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36).slice(-4)}`;

export const roomDirectoryTopic = (code, ns = MQTT_NAMESPACE) => `${ns}/rooms/${String(code || '').trim().toUpperCase()}`;
export const roomDirectoryWildcard = (ns = MQTT_NAMESPACE) => `${ns}/rooms/+`;
export const roomSignalTopic = (code, ns = MQTT_NAMESPACE) => `${ns}/sig/${String(code || '').trim().toUpperCase()}`;

function concatBytes(...parts) {
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Uint8Array(len);
  for (let i = 0, off = 0; i < parts.length; i++) { out.set(parts[i], off); off += parts[i].length; }
  return out;
}

function encodeMqttString(str) {
  const b = _enc.encode(String(str ?? ''));
  const out = new Uint8Array(2 + b.length);
  out[0] = (b.length >>> 8) & 0xff; out[1] = b.length & 0xff; out.set(b, 2);
  return out;
}

function encodeVarInt(n) {
  let v = Math.max(0, n | 0);
  const out = [];
  do { let d = v & 0x7f; v >>>= 7; if (v > 0) d |= 0x80; out.push(d); } while (v > 0);
  return new Uint8Array(out);
}

function decodeVarInt(buf, start) {
  let value = 0, mult = 1, pos = start;
  for (let i = 0; i < 4; i++) {
    if (pos >= buf.length) return null;
    const b = buf[pos++];
    value += (b & 0x7f) * mult;
    if ((b & 0x80) === 0) return { value, nextOffset: pos };
    mult *= 128;
  }
  throw new Error('Malformed MQTT remaining length');
}

function framePacket(hdr, body) {
  const rem = encodeVarInt(body.length);
  const out = new Uint8Array(1 + rem.length + body.length);
  out[0] = hdr; out.set(rem, 1); out.set(body, 1 + rem.length);
  return out;
}

export function encodeMqttConnect(clientId, { keepAliveSec = 30, cleanSession = true } = {}) {
  const ka = Math.max(5, Math.min(65535, Number(keepAliveSec) || 30));
  const vh = new Uint8Array([0, 4, 77, 81, 84, 84, 4, cleanSession ? 2 : 0, (ka >>> 8) & 0xff, ka & 0xff]);
  return framePacket(0x10, concatBytes(vh, encodeMqttString(clientId)));
}

export function encodeMqttSubscribe(packetId, topics) {
  const chunks = [new Uint8Array([(packetId >>> 8) & 0xff, packetId & 0xff])];
  for (const t of Array.isArray(topics) ? topics : [topics]) chunks.push(encodeMqttString(t), new Uint8Array([0]));
  return framePacket(0x82, concatBytes(...chunks));
}

export function encodeMqttUnsubscribe(packetId, topics) {
  const chunks = [new Uint8Array([(packetId >>> 8) & 0xff, packetId & 0xff])];
  for (const t of Array.isArray(topics) ? topics : [topics]) chunks.push(encodeMqttString(t));
  return framePacket(0xa2, concatBytes(...chunks));
}

export function encodeMqttPublish(topic, payload = '', { retain = false, qos = 0, dup = false, packetId = 0 } = {}) {
  const hdr = 0x30 | (dup ? 8 : 0) | ((qos & 3) << 1) | (retain ? 1 : 0);
  const tBytes = encodeMqttString(topic);
  const pBytes = payload instanceof Uint8Array ? payload
    : (payload === null || payload === undefined || payload === '') ? new Uint8Array(0)
    : _enc.encode(typeof payload === 'string' ? payload : JSON.stringify(payload));
  const body = qos > 0 ? concatBytes(tBytes, new Uint8Array([(packetId >>> 8) & 0xff, packetId & 0xff]), pBytes) : concatBytes(tBytes, pBytes);
  return framePacket(hdr, body);
}

export const encodeMqttPingReq = () => new Uint8Array([0xc0, 0x00]);
export const encodeMqttDisconnect = () => new Uint8Array([0xe0, 0x00]);

export function decodeMqttPackets(input) {
  const buf = input instanceof Uint8Array ? input : new Uint8Array(input || 0);
  const packets = [];
  let off = 0;
  while (off < buf.length) {
    const b0 = buf[off], len = decodeVarInt(buf, off + 1);
    if (!len) break;
    const start = len.nextOffset, end = start + len.value;
    if (end > buf.length) break;
    const typeCode = b0 & 0xf0, flags = b0 & 0x0f;
    if (typeCode === 0x20 && len.value >= 2) {
      packets.push({ type: 'CONNACK', sessionPresent: (buf[start] & 1) !== 0, returnCode: buf[start + 1] });
    } else if (typeCode === 0x30 && len.value >= 2) {
      const tLen = (buf[start] << 8) | buf[start + 1];
      let p = start + 2;
      if (p + tLen <= end) {
        const topic = _dec.decode(buf.subarray(p, p + tLen));
        p += tLen;
        const qos = (flags >>> 1) & 3;
        let packetId = 0;
        if (qos > 0 && p + 2 <= end) { packetId = (buf[p] << 8) | buf[p + 1]; p += 2; }
        const payload = buf.slice(p, end);
        packets.push({ type: 'PUBLISH', dup: (flags & 8) !== 0, qos, retain: (flags & 1) !== 0, topic, packetId, payload, text: _dec.decode(payload) });
      }
    } else if (typeCode === 0x90 && len.value >= 2) {
      packets.push({ type: 'SUBACK', packetId: (buf[start] << 8) | buf[start + 1], returnCodes: Array.from(buf.subarray(start + 2, end)) });
    } else if (typeCode === 0xb0 && len.value >= 2) {
      packets.push({ type: 'UNSUBACK', packetId: (buf[start] << 8) | buf[start + 1] });
    } else if (typeCode === 0xd0) packets.push({ type: 'PINGRESP' });
    else packets.push({ type: 'OTHER', typeCode, flags });
    off = end;
  }
  return { packets, remaining: buf.slice(off) };
}

export class ServerlessSignalingClient {
  constructor(opts = {}) {
    const customList = Array.isArray(opts.brokers) && opts.brokers.length > 0;
    this.brokers = customList ? [...opts.brokers] : [...DEFAULT_MQTT_BROKERS];
    this.namespace = opts.namespace || MQTT_NAMESPACE;
    this.peerId = opts.peerId || _randId('dbzp');
    this.connectTimeoutMs = Math.max(800, Number(opts.connectTimeoutMs) || 4500);
    this.standbyDelayMs = Math.max(400, Number(opts.standbyDelayMs) || 2000);
    this.roomTtlMs = Math.max(1000, Number(opts.roomTtlMs) || ROOM_TTL_MS);
    this.heartbeatMs = Math.max(1000, Number(opts.heartbeatMs) || ROOM_HEARTBEAT_MS);
    this.primaryParallelCount = customList || opts.dialAllBrokers ? this.brokers.length : Math.max(1, opts.primaryParallelCount || 2);
    this.webSocketFactory = opts.webSocketFactory || null;
    this.nowFn = opts.nowFn || (() => Date.now());
    this.onSignal = opts.onSignal || (() => {});
    this.onRoomsChange = opts.onRoomsChange || (() => {});
    this.onStatusChange = opts.onStatusChange || (() => {});
    this._conns = new Map(); this._rooms = new Map(); this._seenMsgIds = new Set();
    this._packetId = 1; this._msgSeq = 1; this._activeRoomCode = null; this._hostedRoom = null;
    this._heartbeatTimer = null; this._standbyTimer = null; this._standbyDialed = false;
    this._connectPromise = null; this._closed = false; this.rttMs = 35;
  }

  _nextPid() { return (this._packetId = (this._packetId % 65534) + 1); }
  getReadyBrokers() { return Array.from(this._conns.values()).filter((c) => c.ready).map((c) => c.url); }
  isConnected() { return this.getReadyBrokers().length > 0; }
  _sendRaw(c, bytes) { if (!c?.ws || c.ws.readyState !== 1) return false; try { c.ws.send(bytes); return true; } catch (_) { return false; } }
  _broadcast(bytes) { let ok = false; for (const c of this._conns.values()) if (c.ready && this._sendRaw(c, bytes)) ok = true; return ok; }
  connect() {
    if (this.isConnected()) return Promise.resolve({ connected: true, activeBrokers: this.getReadyBrokers(), rttMs: this.rttMs });
    if (this._connectPromise) return this._connectPromise;
    this._closed = false; this._standbyDialed = false;
    const p = new Promise((resolve) => {
      let settled = false, failedCount = 0;
      const done = (ok) => {
        if (settled) return;
        settled = true; clearTimeout(overallTimer);
        if (this._standbyTimer) { clearTimeout(this._standbyTimer); this._standbyTimer = null; }
        if (this._connectPromise === p) this._connectPromise = null;
        resolve({ connected: ok, activeBrokers: this.getReadyBrokers(), rttMs: this.rttMs });
      };
      const overallTimer = setTimeout(() => done(this.isConnected()), this.connectTimeoutMs);
      const primaries = this.brokers.slice(0, this.primaryParallelCount), standbys = this.brokers.slice(this.primaryParallelCount);
      const dialStandbys = () => {
        if (this._standbyDialed || this._closed || !standbys.length) return;
        this._standbyDialed = true;
        for (const u of standbys) this._dialBroker(u, onReady, onFail);
      };
      const onReady = () => { if (this._standbyTimer) { clearTimeout(this._standbyTimer); this._standbyTimer = null; } done(true); };
      const onFail = () => {
        failedCount++;
        if (!this.isConnected() && failedCount >= primaries.length && !this._standbyDialed && standbys.length) return dialStandbys();
        if (!this.isConnected() && failedCount >= this.brokers.length) done(false);
      };
      if (standbys.length) this._standbyTimer = setTimeout(() => { if (!this.isConnected()) dialStandbys(); }, this.standbyDelayMs);
      if (!primaries.length) return done(false);
      for (const u of primaries) this._dialBroker(u, onReady, onFail);
    });
    return (this._connectPromise = p);
  }
  _dialBroker(url, onReady, onFail) {
    if (this._closed || this._conns.has(url)) return;
    if (!this.webSocketFactory && typeof WebSocket === 'undefined') return onFail();
    const startedAt = this.nowFn();
    let ws;
    try { ws = this.webSocketFactory ? this.webSocketFactory(url, 'mqtt') : new WebSocket(url, 'mqtt'); ws.binaryType = 'arraybuffer'; }
    catch (_) { return onFail(); }
    const conn = { url, ws, ready: false, rxBuf: new Uint8Array(0), pingTimer: null, failed: false };
    this._conns.set(url, conn);
    const markFailed = () => {
      if (conn.pingTimer) { clearInterval(conn.pingTimer); conn.pingTimer = null; }
      const wasReady = conn.ready; conn.ready = false; this._conns.delete(url);
      if (!wasReady && !conn.failed) { conn.failed = true; onFail(); }
      else if (wasReady && !this._closed) this.onStatusChange({ connected: this.isConnected(), activeBrokers: this.getReadyBrokers(), rttMs: this.rttMs });
    };
    ws.onopen = () => { if (!this._closed && !this._sendRaw(conn, encodeMqttConnect(_randId('dbzsh'), { keepAliveSec: 30, cleanSession: true }))) markFailed(); };
    ws.onmessage = async (ev) => {
      if (this._closed) return;
      const d = ev?.data;
      const chunk = d instanceof Uint8Array ? d : d instanceof ArrayBuffer ? new Uint8Array(d)
        : ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength)
        : d && typeof d.arrayBuffer === 'function' ? new Uint8Array(await d.arrayBuffer()) : null;
      if (!chunk) return;
      conn.rxBuf = conn.rxBuf.length ? concatBytes(conn.rxBuf, chunk) : chunk;
      let decoded; try { decoded = decodeMqttPackets(conn.rxBuf); } catch (_) { return markFailed(); }
      conn.rxBuf = decoded.remaining;
      for (const pkt of decoded.packets) this._onPacket(conn, pkt, startedAt, onReady);
    };
    ws.onerror = markFailed; ws.onclose = markFailed;
  }
  _onPacket(conn, pkt, startedAt, onReady) {
    if (pkt.type === 'CONNACK') {
      if (pkt.returnCode !== 0) { try { conn.ws.close(); } catch (_) {} return; }
      conn.ready = true;
      this.rttMs = Math.max(8, Math.min(400, Math.round((this.nowFn() - startedAt) * 0.5)));
      const topics = [roomDirectoryWildcard(this.namespace)];
      if (this._activeRoomCode) topics.push(roomSignalTopic(this._activeRoomCode, this.namespace));
      this._sendRaw(conn, encodeMqttSubscribe(this._nextPid(), topics));
      if (this._hostedRoom) this._sendRaw(conn, encodeMqttPublish(roomDirectoryTopic(this._hostedRoom.roomCode, this.namespace), JSON.stringify({ ...this._hostedRoom, updatedAt: this.nowFn() }), { retain: true }));
      conn.pingTimer = setInterval(() => this._sendRaw(conn, encodeMqttPingReq()), 25000);
      this.onStatusChange({ connected: true, activeBrokers: this.getReadyBrokers(), rttMs: this.rttMs });
      onReady();
    } else if (pkt.type === 'PUBLISH') this._handlePublish(conn.url, pkt);
  }
  _handlePublish(brokerUrl, pkt) {
    const dirPrefix = `${this.namespace}/rooms/`, sigPrefix = `${this.namespace}/sig/`;
    if (pkt.topic.startsWith(dirPrefix)) {
      const code = pkt.topic.slice(dirPrefix.length).trim().toUpperCase();
      if (!code) return;
      if (!pkt.text || !pkt.text.trim()) { if (this._rooms.delete(code)) this.onRoomsChange(this.getOpenRooms()); return; }
      let data; try { data = JSON.parse(pkt.text); } catch (_) { return; }
      const now = this.nowFn(), ts = Number(data.updatedAt || data.createdAt || 0);
      if (!ts || now - ts > this.roomTtlMs) { if (this._rooms.delete(code)) this.onRoomsChange(this.getOpenRooms()); return; }
      if ((this._rooms.get(code)?.updatedAt || 0) > ts) return;
      const roomCode = String(data.roomCode || data.code || code).toUpperCase();
      const players = Number(data.players) || 1, maxPlayers = Number(data.maxPlayers) || 2;
      this._rooms.set(roomCode, {
        code: roomCode, roomCode, hostId: data.hostId || '', mode: data.mode || 'pvp_1v1',
        zoneId: data.zoneId || 'wasteland', raidBossId: data.raidBossId || null,
        hostFighter: data.hostFighter || data.hostFighterId || 'goku', hostFighterId: data.hostFighterId || data.hostFighter || 'goku',
        teamSize: Number(data.teamSize) || (data.mode === 'pvp_3v3' ? 3 : 1), players, maxPlayers, open: players < maxPlayers,
        createdAt: Number(data.createdAt) || ts, updatedAt: ts,
      });
      this.onRoomsChange(this.getOpenRooms());
      return;
    }
    if (!pkt.topic.startsWith(sigPrefix)) return;
    const roomCode = pkt.topic.slice(sigPrefix.length).trim().toUpperCase();
    let env; try { env = JSON.parse(pkt.text); } catch (_) { return; }
    if (!env || typeof env !== 'object' || env.senderId === this.peerId) return;
    if (env.targetPeerId && env.targetPeerId !== this.peerId) return;
    if (env.msgId) {
      if (this._seenMsgIds.has(env.msgId)) return;
      this._seenMsgIds.add(env.msgId);
      if (this._seenMsgIds.size > 512) this._seenMsgIds.delete(this._seenMsgIds.values().next().value);
    }
    this.onSignal(env.payload && typeof env.payload === 'object' ? env.payload : env, { roomCode, brokerUrl, senderId: env.senderId || '', msgId: env.msgId || '' });
  }
  getOpenRooms() {
    const now = this.nowFn(), out = [];
    for (const [code, r] of this._rooms) {
      if (now - (r.updatedAt || r.createdAt || 0) > this.roomTtlMs) { this._rooms.delete(code); continue; }
      if (r.open && (r.players || 1) < (r.maxPlayers || 2)) out.push({ ...r });
    }
    return out.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }
  subscribeRoom(roomCode) {
    const code = String(roomCode || '').trim().toUpperCase();
    if (!code) return false;
    this._activeRoomCode = code;
    return this._broadcast(encodeMqttSubscribe(this._nextPid(), roomSignalTopic(code, this.namespace)));
  }
  unsubscribeRoom(roomCode = this._activeRoomCode) {
    const code = String(roomCode || '').trim().toUpperCase();
    if (!code) return;
    if (this._activeRoomCode === code) this._activeRoomCode = null;
    this._broadcast(encodeMqttUnsubscribe(this._nextPid(), roomSignalTopic(code, this.namespace)));
  }
  publishRoomDirectory(info) {
    const code = String(info?.roomCode || info?.code || '').trim().toUpperCase();
    if (!code) return false;
    const now = this.nowFn();
    this._hostedRoom = {
      roomCode: code, hostId: info.hostId || this.peerId, mode: info.mode || 'pvp_1v1',
      zoneId: info.zoneId || 'wasteland', raidBossId: info.raidBossId || null,
      hostFighter: info.hostFighter || info.hostFighterId || 'goku',
      teamSize: Number(info.teamSize) || (info.mode === 'pvp_3v3' ? 3 : 1),
      players: Number(info.players) || 1, maxPlayers: Number(info.maxPlayers) || 2,
      createdAt: this._hostedRoom?.roomCode === code ? this._hostedRoom.createdAt : (Number(info.createdAt) || now), updatedAt: now,
    };
    const sendDir = () => this._hostedRoom && this._broadcast(encodeMqttPublish(roomDirectoryTopic(this._hostedRoom.roomCode, this.namespace), JSON.stringify({ ...this._hostedRoom, updatedAt: this.nowFn() }), { retain: true }));
    const sent = Boolean(sendDir());
    if (!this._heartbeatTimer) this._heartbeatTimer = setInterval(sendDir, this.heartbeatMs);
    return sent;
  }
  clearRoomDirectory(roomCode = this._hostedRoom?.roomCode) {
    if (this._heartbeatTimer) { clearInterval(this._heartbeatTimer); this._heartbeatTimer = null; }
    const code = String(roomCode || '').trim().toUpperCase();
    if (this._hostedRoom?.roomCode === code) this._hostedRoom = null;
    if (!code) return;
    if (this._rooms.delete(code)) this.onRoomsChange(this.getOpenRooms());
    this._broadcast(encodeMqttPublish(roomDirectoryTopic(code, this.namespace), '', { retain: true }));
  }
  publishSignal(roomCode, payload, { targetPeerId = null } = {}) {
    const code = String(roomCode || this._activeRoomCode || '').trim().toUpperCase();
    if (!code || !payload) return false;
    const env = { msgId: `${this.peerId}:${this._msgSeq++}`, senderId: this.peerId, sentAt: this.nowFn(), ...(targetPeerId ? { targetPeerId } : {}), payload };
    return this._broadcast(encodeMqttPublish(roomSignalTopic(code, this.namespace), JSON.stringify(env), { retain: false }));
  }
  disconnect({ clearHosted = true } = {}) {
    this._closed = true;
    if (this._standbyTimer) { clearTimeout(this._standbyTimer); this._standbyTimer = null; }
    if (clearHosted && this._hostedRoom) this.clearRoomDirectory(this._hostedRoom.roomCode);
    else if (this._heartbeatTimer) { clearInterval(this._heartbeatTimer); this._heartbeatTimer = null; }
    const disc = encodeMqttDisconnect();
    for (const c of this._conns.values()) {
      if (c.pingTimer) clearInterval(c.pingTimer);
      if (c.ready) this._sendRaw(c, disc);
      try { c.ws.close(); } catch (_) {}
    }
    this._conns.clear(); this._activeRoomCode = null; this._connectPromise = null;
  }
}
