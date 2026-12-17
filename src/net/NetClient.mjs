/**
 * Resilient 3-Tier Online Multiplayer Client Transport:
 *  1. Primary: Native WebSocket (`ws://<host>/ws`) for real multi-device / WAN / LAN rooms
 *     supporting `pvp_1v1`, `pvp_2v2`, and `coop_boss` mode variants, host migration & CPU takeover.
 *  2. Serverless P2P: WebRTC `RTCDataChannel` (`stun:stun.l.google.com:19302`) with manual
 *     base64 offer/answer room code exchange for zero-server static hosting (e.g. GitHub Pages).
 *  3. Same-Origin Fallback: `BroadcastChannel('dbz_sparking_horizon_net_v1')` for instant dual-tab play.
 *  4. Includes 8-second Quick-Match Bot Backfill timer and Client Prediction + Snapshot Reconciliation.
 */

import { createEmptyInput } from '../sim/battleSim.mjs';

export const WEBRTC_ICE_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }];
export const DEFAULT_BACKFILL_MS = 8000;

function encodeSignalPayload(obj) {
  const json = JSON.stringify(obj);
  if (typeof btoa === 'function') return btoa(unescape(encodeURIComponent(json)));
  return Buffer.from(json, 'utf8').toString('base64');
}

function decodeSignalPayload(str) {
  const clean = String(str || '').trim();
  const json = typeof atob === 'function'
    ? decodeURIComponent(escape(atob(clean)))
    : Buffer.from(clean, 'base64').toString('utf8');
  return JSON.parse(json);
}

export class NetClient {
  constructor({
    onStatus = () => {},
    onMatchReady = () => {},
    onRemoteInput = () => {},
    onSnapshot = () => {},
    onPeerLeft = () => {},
    onHostMigrated = () => {},
    onBotBackfill = () => {},
    onError = () => {},
  } = {}) {
    this.onStatus = onStatus;
    this.onMatchReady = onMatchReady;
    this.onRemoteInput = onRemoteInput;
    this.onSnapshot = onSnapshot;
    this.onPeerLeft = onPeerLeft;
    this.onHostMigrated = onHostMigrated;
    this.onBotBackfill = onBotBackfill;
    this.onError = onError;

    this.ws = null;
    this.bc = null;
    this.rtcPc = null;
    this.rtcChannel = null;
    this.transport = 'offline';
    this.connected = false;
    this.roomCode = null;
    this.localSlot = 0;
    this.isHost = true;
    this.modeVariant = 'pvp_1v1';
    this.rttMs = 0;
    this._pingTimer = null;
    this._backfillTimer = null;
    this._backfillInterval = null;
    this._backfillDeadlineMs = 0;
    this._localInputHistory = []; // [{ tick, input }] for client prediction reconciliation
    this._lastRemoteInput = createEmptyInput();
  }

  connect() {
    if (this.connected) return Promise.resolve(this.transport);
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || typeof WebSocket === 'undefined') {
        resolve('offline');
        return;
      }
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws`;
      let settled = false;

      try {
        const ws = new WebSocket(wsUrl);
        const failTimer = setTimeout(() => {
          if (!settled) {
            settled = true;
            try { ws.close(); } catch (_) {}
            this._initBroadcastFallback();
            resolve(this.transport);
          }
        }, 1600);

        ws.onopen = () => {
          if (settled) return;
          settled = true;
          clearTimeout(failTimer);
          this.ws = ws;
          this.transport = 'websocket';
          this.connected = true;
          this.onStatus({ connected: true, transport: 'WebSocket Online', rttMs: 1 });
          this._startPingLoop();
          resolve('websocket');
        };

        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(ev.data);
            this._handleMessage(msg);
          } catch (_) {}
        };

        ws.onerror = () => {
          if (!settled) {
            settled = true;
            clearTimeout(failTimer);
            this._initBroadcastFallback();
            resolve(this.transport);
          }
        };

        ws.onclose = () => {
          if (this.transport === 'websocket') {
            this.connected = false;
            this.cancelQuickMatchBackfill();
            this.onStatus({ connected: false, transport: 'Disconnected', rttMs: 0 });
          }
        };
      } catch (_) {
        this._initBroadcastFallback();
        resolve(this.transport);
      }
    });
  }

  _initBroadcastFallback() {
    if (typeof BroadcastChannel === 'undefined') {
      this.transport = 'offline';
      return;
    }
    this.bc = new BroadcastChannel('dbz_sparking_horizon_net_v1');
    this.transport = 'broadcast_p2p';
    this.connected = true;
    this.onStatus({ connected: true, transport: 'Local Tab P2P', rttMs: 1 });
    this.bc.onmessage = (ev) => {
      const msg = ev.data;
      if (!msg) return;
      if (msg.type === 'BC_JOIN_ROOM' && this.roomCode && msg.roomCode === this.roomCode && this.localSlot === 0) {
        const ready = {
          type: 'MATCH_READY',
          roomCode: this.roomCode,
          zoneId: this._localZoneId || msg.zoneId || 'wasteland',
          modeVariant: this.modeVariant || 'pvp_1v1',
          seed: 4201,
          fighters: [this._localFighterId || 'goku', msg.fighterId || 'vegeta'],
          teams: [this._localTeam || [this._localFighterId || 'goku'], msg.team || [msg.fighterId || 'vegeta']],
        };
        this.bc.postMessage({ ...ready, yourSlot: 1 });
        this._handleMessage({ ...ready, yourSlot: 0 });
        return;
      }
      this._handleMessage(msg);
    };
  }

  _startPingLoop() {
    if (this._pingTimer) clearInterval(this._pingTimer);
    this._pingTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.send({ type: 'PING', clientTime: performance.now() });
      }
    }, 2500);
  }

  _handleMessage(msg) {
    switch (msg.type) {
      case 'PONG':
        this.rttMs = Math.max(1, Math.round(performance.now() - (msg.clientTime || performance.now())));
        this.onStatus({ connected: true, transport: this._transportLabel(), rttMs: this.rttMs, roomCode: this.roomCode, modeVariant: this.modeVariant });
        break;
      case 'ROOM_CREATED':
        this.roomCode = msg.roomCode;
        this.localSlot = msg.slot ?? 0;
        this.isHost = this.localSlot === 0;
        this.modeVariant = msg.modeVariant || this.modeVariant;
        this.onStatus({
          connected: true,
          transport: this._transportLabel(),
          rttMs: this.rttMs,
          roomCode: this.roomCode,
          modeVariant: this.modeVariant,
          waiting: true,
        });
        break;
      case 'MATCH_READY':
        this.cancelQuickMatchBackfill();
        this.roomCode = msg.roomCode;
        this.localSlot = msg.yourSlot ?? this.localSlot;
        this.isHost = this.localSlot === 0;
        this.modeVariant = msg.modeVariant || this.modeVariant;
        this._localInputHistory = [];
        this.onMatchReady(msg);
        break;
      case 'INPUT_TICK':
        if (msg?.input) this._lastRemoteInput = { ...createEmptyInput(), ...msg.input };
        this.onRemoteInput(msg);
        break;
      case 'STATE_SNAPSHOT':
        this.onSnapshot(msg.snapshot);
        break;
      case 'HOST_MIGRATED':
        this.localSlot = msg.newSlot ?? 0;
        this.isHost = this.localSlot === 0;
        this.onHostMigrated(msg);
        break;
      case 'PEER_LEFT':
        this.cancelQuickMatchBackfill();
        if (msg.hostMigrated) {
          this.localSlot = msg.newHostSlot ?? 0;
          this.isHost = true;
          this.onHostMigrated(msg);
        }
        this.onPeerLeft(msg);
        break;
      case 'ERROR':
        this.onError(msg.message || 'Multiplayer error');
        break;
    }
  }

  _transportLabel() {
    if (this.transport === 'webrtc_p2p') return 'WebRTC P2P';
    if (this.transport === 'broadcast_p2p') return 'Local Tab P2P';
    if (this.transport === 'websocket') return 'WebSocket Online';
    return 'Offline';
  }

  send(obj) {
    if (this.rtcChannel && this.rtcChannel.readyState === 'open') {
      this.rtcChannel.send(JSON.stringify(obj));
    } else if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(obj));
    } else if (this.bc) {
      this.bc.postMessage(obj);
    }
  }

  createRoom(zoneId = 'wasteland', fighterId = 'goku', { modeVariant = 'pvp_1v1', team = null } = {}) {
    this._localZoneId = zoneId;
    this._localFighterId = fighterId;
    this._localTeam = Array.isArray(team) && team.length > 0 ? [...team] : [fighterId];
    this.modeVariant = modeVariant;
    if (this.transport === 'broadcast_p2p') {
      this.roomCode = `Z-${Math.floor(1000 + Math.random() * 9000)}`;
      this.localSlot = 0;
      this.isHost = true;
      this.onStatus({ connected: true, transport: 'Local Tab P2P', rttMs: 1, roomCode: this.roomCode, modeVariant, waiting: true });
      return;
    }
    this.send({ type: 'CREATE_ROOM', zoneId, fighterId, modeVariant, team: this._localTeam });
  }

  joinRoom(roomCode, fighterId = 'vegeta', { team = null } = {}) {
    this._localFighterId = fighterId;
    this._localTeam = Array.isArray(team) && team.length > 0 ? [...team] : [fighterId];
    const code = String(roomCode || '').trim().toUpperCase();
    if (this.transport === 'broadcast_p2p') {
      this.roomCode = code;
      this.localSlot = 1;
      this.isHost = false;
      this.bc.postMessage({ type: 'BC_JOIN_ROOM', roomCode: code, fighterId, team: this._localTeam });
      return;
    }
    this.send({ type: 'JOIN_ROOM', roomCode: code, fighterId, team: this._localTeam });
  }

  quickMatch(
    zoneId = 'wasteland',
    fighterId = 'goku',
    { modeVariant = 'pvp_1v1', team = null, backfillTimeoutMs = DEFAULT_BACKFILL_MS, onBackfill = null } = {}
  ) {
    this._localZoneId = zoneId;
    this._localFighterId = fighterId;
    this._localTeam = Array.isArray(team) && team.length > 0 ? [...team] : [fighterId];
    this.modeVariant = modeVariant;
    this.send({ type: 'QUICK_MATCH', zoneId, fighterId, modeVariant, team: this._localTeam });
    if (backfillTimeoutMs > 0) {
      this.startQuickMatchBackfillTimer(onBackfill || this.onBotBackfill, backfillTimeoutMs, {
        zoneId,
        fighterId,
        modeVariant,
        team: this._localTeam,
      });
    }
  }

  /**
   * 8-second Quick-Match Bot Backfill Helper: if no human opponent joins within `timeoutMs`,
   * automatically launches a live bot-backfilled match so players never sit stuck in a queue.
   */
  startQuickMatchBackfillTimer(callback, timeoutMs = DEFAULT_BACKFILL_MS, context = {}) {
    this.cancelQuickMatchBackfill();
    this._backfillDeadlineMs = Date.now() + timeoutMs;
    this._backfillInterval = setInterval(() => {
      const remSec = Math.max(0, Math.ceil((this._backfillDeadlineMs - Date.now()) / 1000));
      this.onStatus({
        connected: this.connected,
        transport: this._transportLabel(),
        rttMs: this.rttMs,
        roomCode: this.roomCode,
        modeVariant: this.modeVariant,
        waiting: true,
        backfillRemainingSec: remSec,
        backfillSecondsLeft: remSec,
      });
    }, 500);
    this._backfillTimer = setTimeout(() => {
      this.cancelQuickMatchBackfill();
      if (typeof callback === 'function') {
        callback({
          backfilled: true,
          zoneId: context.zoneId || this._localZoneId || 'wasteland',
          fighterId: context.fighterId || this._localFighterId || 'goku',
          modeVariant: context.modeVariant || this.modeVariant || 'pvp_1v1',
          team: context.team || this._localTeam || ['goku'],
        });
      }
    }, timeoutMs);
  }

  cancelQuickMatchBackfill() {
    if (this._backfillTimer) {
      clearTimeout(this._backfillTimer);
      this._backfillTimer = null;
    }
    if (this._backfillInterval) {
      clearInterval(this._backfillInterval);
      this._backfillInterval = null;
    }
    this._backfillDeadlineMs = 0;
  }

  // ---------------------------------------------------------------------------
  // Serverless WebRTC RTCDataChannel Offer / Answer Room Exchange
  // ---------------------------------------------------------------------------
  async createWebRtcOffer({ zoneId = 'wasteland', fighterId = 'goku', modeVariant = 'pvp_1v1', team = null } = {}) {
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('RTCPeerConnection unavailable in this environment');
    }
    this._closeRtc();
    this._localZoneId = zoneId;
    this._localFighterId = fighterId;
    this._localTeam = Array.isArray(team) && team.length > 0 ? [...team] : [fighterId];
    this.modeVariant = modeVariant;
    this.localSlot = 0;
    this.isHost = true;
    this.roomCode = `RTC-${Math.floor(1000 + Math.random() * 9000)}`;

    const pc = new RTCPeerConnection({ iceServers: WEBRTC_ICE_SERVERS });
    this.rtcPc = pc;
    const ch = pc.createDataChannel('dbz_sparking_p2p', { ordered: false, maxRetransmits: 0 });
    this._bindRtcChannel(ch);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await this._waitForIceComplete(pc);

    return encodeSignalPayload({
      kind: 'dbz_offer_v1',
      roomCode: this.roomCode,
      zoneId,
      modeVariant,
      fighterId,
      team: this._localTeam,
      seed: 4201,
      sdp: pc.localDescription,
    });
  }

  async acceptWebRtcOffer(offerCode, { fighterId = 'vegeta', team = null } = {}) {
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('RTCPeerConnection unavailable in this environment');
    }
    const payload = decodeSignalPayload(offerCode);
    if (!payload?.sdp) throw new Error('Invalid WebRTC offer code');

    this._closeRtc();
    this._localZoneId = payload.zoneId || 'wasteland';
    this._localFighterId = fighterId;
    this._localTeam = Array.isArray(team) && team.length > 0 ? [...team] : [fighterId];
    this.modeVariant = payload.modeVariant || 'pvp_1v1';
    this.roomCode = payload.roomCode || 'RTC-P2P';
    this.localSlot = 1;
    this.isHost = false;
    this._pendingRtcOfferMeta = payload;

    const pc = new RTCPeerConnection({ iceServers: WEBRTC_ICE_SERVERS });
    this.rtcPc = pc;
    pc.ondatachannel = (ev) => {
      this._bindRtcChannel(ev.channel);
    };

    await pc.setRemoteDescription(payload.sdp);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await this._waitForIceComplete(pc);

    return encodeSignalPayload({
      kind: 'dbz_answer_v1',
      roomCode: this.roomCode,
      fighterId,
      team: this._localTeam,
      sdp: pc.localDescription,
    });
  }

  async acceptWebRtcAnswer(answerCode) {
    if (!this.rtcPc) throw new Error('No pending WebRTC offer');
    const payload = decodeSignalPayload(answerCode);
    if (!payload?.sdp) throw new Error('Invalid WebRTC answer code');
    this._remoteRtcMeta = payload;
    await this.rtcPc.setRemoteDescription(payload.sdp);
    return true;
  }

  _bindRtcChannel(ch) {
    this.rtcChannel = ch;
    ch.onopen = () => {
      this.transport = 'webrtc_p2p';
      this.connected = true;
      this.onStatus({ connected: true, transport: 'WebRTC P2P', rttMs: 8, roomCode: this.roomCode, modeVariant: this.modeVariant });
      if (this.localSlot === 0) {
        const ready = {
          type: 'MATCH_READY',
          roomCode: this.roomCode,
          zoneId: this._localZoneId || 'wasteland',
          modeVariant: this.modeVariant || 'pvp_1v1',
          seed: 4201,
          fighters: [this._localFighterId || 'goku', this._remoteRtcMeta?.fighterId || 'vegeta'],
          teams: [this._localTeam || [this._localFighterId || 'goku'], this._remoteRtcMeta?.team || [this._remoteRtcMeta?.fighterId || 'vegeta']],
        };
        this.send({ ...ready, yourSlot: 1 });
        this._handleMessage({ ...ready, yourSlot: 0 });
      }
    };
    ch.onmessage = (ev) => {
      try {
        this._handleMessage(JSON.parse(ev.data));
      } catch (_) {}
    };
    ch.onclose = () => {
      if (this.transport === 'webrtc_p2p') {
        this.connected = false;
        this.onPeerLeft({ roomCode: this.roomCode, hostMigrated: true, newHostSlot: 0, cpuTakeover: true });
      }
    };
  }

  _waitForIceComplete(pc, timeoutMs = 2500) {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise((resolve) => {
      const t = setTimeout(resolve, timeoutMs);
      const onChange = () => {
        if (pc.iceGatheringState === 'complete') {
          clearTimeout(t);
          pc.removeEventListener('icegatheringstatechange', onChange);
          resolve();
        }
      };
      pc.addEventListener('icegatheringstatechange', onChange);
    });
  }

  _closeRtc() {
    try { this.rtcChannel?.close(); } catch (_) {}
    try { this.rtcPc?.close(); } catch (_) {}
    this.rtcChannel = null;
    this.rtcPc = null;
  }

  // ---------------------------------------------------------------------------
  // Client Prediction + Authoritative Snapshot Reconciliation
  // ---------------------------------------------------------------------------
  recordLocalInput(tick, input) {
    this._localInputHistory.push({ tick, input: { ...input } });
    if (this._localInputHistory.length > 90) {
      this._localInputHistory.shift();
    }
  }

  /**
   * Reconciles a predicted client simulation against an authoritative host snapshot:
   *  1. Applies the authoritative snapshot (`blendAlpha`).
   *  2. Drops acknowledged inputs `<= snapshot.tick`.
   *  3. Re-simulates up to 12 unacknowledged local input frames on top for responsive feel!
   */
  reconcileSnapshot(sim, snapshot, blendAlpha = 0.65) {
    if (!sim || !snapshot) return { replayedTicks: 0 };
    const snapTick = snapshot.tick ?? sim.tick;
    sim.applyAuthoritativeSnapshot(snapshot, blendAlpha);
    this._localInputHistory = this._localInputHistory.filter((entry) => entry.tick > snapTick);
    const toReplay = this._localInputHistory.slice(0, 12);
    for (const entry of toReplay) {
      const pair = this.localSlot === 0
        ? [entry.input, this._lastRemoteInput]
        : [this._lastRemoteInput, entry.input];
      sim.step(pair, 1 / 60);
    }
    return { replayedTicks: toReplay.length, simTick: sim.tick };
  }

  sendInputTick(tick, input) {
    this.recordLocalInput(tick, input);
    this.send({ type: 'INPUT_TICK', tick, input });
  }

  sendSnapshot(snapshot) {
    this.send({ type: 'STATE_SNAPSHOT', snapshot });
  }

  destroy() {
    this.cancelQuickMatchBackfill();
    if (this._pingTimer) clearInterval(this._pingTimer);
    try { this.ws?.close(); } catch (_) {}
    try { this.bc?.close(); } catch (_) {}
    this._closeRtc();
    this.connected = false;
  }
}
