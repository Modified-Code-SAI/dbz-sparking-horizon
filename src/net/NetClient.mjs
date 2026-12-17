/**
 * Resilient 4-Tier Online Multiplayer Client Transport (v16.0):
 *  1. Direct WebRTC DataChannel P2P (`webrtcTransport.mjs`, STUN/TURN configurable) signaled via WS relay
 *  2. Configurable External or Same-Host WebSocket Relay (`?relay=wss://...`, Online tab URL, or `/ws`)
 *  3. Same-origin `BroadcastChannel('dbz_sparking_horizon_net_v1')` for instant static-host dual-tab P2P
 *  4. Seamless `PEER_LEFT` detection -> local DDA AI Bot Backfill takeover
 * Supports 1v1 and 3v3 squad sync, RTT telemetry, and rollback `INPUT_TICK` exchange.
 */

import { WebRTCDataTransport, buildIceServers } from './webrtcTransport.mjs';

const RELAY_SAVE_KEY = 'dbz_sparking_horizon_relay_url_v1';

export function resolveRelayWsUrl(
  explicitUrl = '',
  loc = typeof window !== 'undefined' ? window.location : null,
  storage = typeof localStorage !== 'undefined' ? localStorage : null
) {
  let raw = String(explicitUrl || '').trim();
  if (!raw && loc?.search) {
    try {
      raw = String(new URLSearchParams(loc.search).get('relay') || '').trim();
    } catch (_) {}
  }
  if (!raw && storage) {
    try {
      raw = String(storage.getItem(RELAY_SAVE_KEY) || '').trim();
    } catch (_) {}
  }
  if (raw) {
    if (raw.startsWith('http://')) raw = `ws://${raw.slice(7)}`;
    else if (raw.startsWith('https://')) raw = `wss://${raw.slice(8)}`;
    else if (!raw.startsWith('ws://') && !raw.startsWith('wss://')) {
      const proto = loc?.protocol === 'https:' ? 'wss://' : 'ws://';
      raw = `${proto}${raw}`;
    }
    return raw;
  }
  if (!loc?.host) return null;
  const proto = loc.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${loc.host}/ws`;
}

export function deriveRoomsApiUrl(wsUrl = '', loc = typeof window !== 'undefined' ? window.location : null) {
  if (wsUrl) {
    try {
      const u = new URL(wsUrl);
      const httpProto = u.protocol === 'wss:' ? 'https:' : 'http:';
      return `${httpProto}//${u.host}/api/rooms`;
    } catch (_) {}
  }
  if (loc?.origin) return `${loc.origin}/api/rooms`;
  return '/api/rooms';
}

export class NetClient {
  constructor({
    relayUrl = '',
    iceServers = null,
    enableWebRTC = true,
    onStatus = () => {},
    onMatchReady = () => {},
    onRemoteInput = () => {},
    onSnapshot = () => {},
    onPeerLeft = () => {},
    onRematchRequested = () => {},
    onWebRTCState = () => {},
    onError = () => {},
  } = {}) {
    this.onStatus = onStatus;
    this.onMatchReady = onMatchReady;
    this.onRemoteInput = onRemoteInput;
    this.onSnapshot = onSnapshot;
    this.onPeerLeft = onPeerLeft;
    this.onRematchRequested = onRematchRequested;
    this.onWebRTCState = onWebRTCState;
    this.onError = onError;

    this.relayUrl = String(relayUrl || '').trim();
    this.activeWsUrl = '';
    this.iceServers = buildIceServers(iceServers);
    this.enableWebRTC = Boolean(enableWebRTC);

    this.ws = null;
    this.bc = null;
    this.rtc = null;
    this.transport = 'offline'; // offline | websocket | webrtc_p2p | broadcast_p2p
    this.connected = false;
    this.roomCode = null;
    this.localSlot = 0;
    this.rttMs = 0;
    this._pingTimer = null;
    this._localFighterId = 'goku';
    this._localTeam = ['goku'];
    this._localTeamSize = 1;
    this._localZoneId = 'wasteland';
    this._unloadBound = false;
  }

  getTransportLabel() {
    if (this.rtc?.isOpen()) return 'WebRTC P2P';
    if (this.transport === 'websocket') return 'WebSocket Online';
    if (this.transport === 'broadcast_p2p') return 'Local Tab P2P';
    return 'Offline';
  }

  setRelayUrl(url = '') {
    const clean = String(url || '').trim();
    if (clean !== this.relayUrl) {
      this.relayUrl = clean;
      if (this.connected && this.transport === 'websocket') {
        const nextUrl = resolveRelayWsUrl(this.relayUrl);
        if (nextUrl && nextUrl !== this.activeWsUrl) {
          this.disconnect({ notifyPeer: false });
        }
      }
    }
  }

  connect({ relayUrl = undefined } = {}) {
    if (relayUrl !== undefined) this.setRelayUrl(relayUrl);
    const targetUrl = resolveRelayWsUrl(this.relayUrl);
    if (this.connected && (this.transport !== 'websocket' || !targetUrl || this.activeWsUrl === targetUrl)) {
      return Promise.resolve(this.transport);
    }

    return new Promise((resolve) => {
      if (typeof WebSocket === 'undefined' || !targetUrl) {
        this._initBroadcastFallback();
        resolve(this.transport);
        return;
      }

      let settled = false;
      try {
        const ws = new WebSocket(targetUrl);
        const failTimer = setTimeout(() => {
          if (!settled) {
            settled = true;
            try { ws.close(); } catch (_) {}
            this._initBroadcastFallback();
            resolve(this.transport);
          }
        }, 1800);

        ws.onopen = () => {
          if (settled) return;
          settled = true;
          clearTimeout(failTimer);
          this.ws = ws;
          this.activeWsUrl = targetUrl;
          this.transport = 'websocket';
          this.connected = true;
          this.onStatus({ connected: true, transport: this.getTransportLabel(), rttMs: 1 });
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
          if (this.ws === ws && this.transport === 'websocket') {
            this.connected = false;
            this._closeWebRTC();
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
    if (!this.bc) {
      this.bc = new BroadcastChannel('dbz_sparking_horizon_net_v1');
      this.bc.onmessage = (ev) => {
        const msg = ev.data;
        if (!msg) return;
        if (msg.type === 'BC_JOIN_ROOM' && this.roomCode && msg.roomCode === this.roomCode && this.localSlot === 0) {
          this._launchBroadcastMatch(msg);
          return;
        }
        if (msg.type === 'BC_QUICK_MATCH' && this.roomCode && this._waitingForPeer && this.localSlot === 0) {
          if (!msg.teamSize || msg.teamSize === this._localTeamSize) {
            this._launchBroadcastMatch(msg);
            return;
          }
        }
        if (msg.type === 'BC_PEER_LEFT' && this.roomCode && msg.roomCode === this.roomCode) {
          this._handleMessage({ type: 'PEER_LEFT', roomCode: this.roomCode, departedSlot: msg.fromSlot, reason: 'tab_closed' });
          return;
        }
        if (msg.roomCode && this.roomCode && msg.roomCode !== this.roomCode) return;
        this._handleMessage(msg);
      };
    }
    if (!this._unloadBound && typeof window !== 'undefined') {
      this._unloadBound = true;
      window.addEventListener('beforeunload', () => {
        if (this.bc && this.roomCode) {
          try {
            this.bc.postMessage({ type: 'BC_PEER_LEFT', roomCode: this.roomCode, fromSlot: this.localSlot });
          } catch (_) {}
        }
      });
    }
    this.transport = 'broadcast_p2p';
    this.connected = true;
    this.onStatus({ connected: true, transport: 'Local Tab P2P', rttMs: 1 });
  }

  _launchBroadcastMatch(joinMsg) {
    this._waitingForPeer = false;
    const t0 = this._localTeam?.length ? this._localTeam : [this._localFighterId || 'goku'];
    const t1 = Array.isArray(joinMsg.team) && joinMsg.team.length ? joinMsg.team : [joinMsg.fighterId || 'vegeta'];
    const ready = {
      type: 'MATCH_READY',
      roomCode: this.roomCode,
      zoneId: this._localZoneId || joinMsg.zoneId || 'wasteland',
      teamSize: this._localTeamSize || 1,
      seed: 4201,
      fighters: [t0[0], t1[0]],
      teams: [t0, t1],
    };
    this.bc.postMessage({ ...ready, yourSlot: 1 });
    this._handleMessage({ ...ready, yourSlot: 0 });
  }

  _initWebRTC(slot) {
    this._closeWebRTC();
    if (!this.enableWebRTC || this.transport !== 'websocket') return;
    const rtc = new WebRTCDataTransport({
      iceServers: this.iceServers,
      sendSignal: (sig) => this._sendViaControl({ ...sig, roomCode: this.roomCode }),
      onMessage: (msg) => this._handleMessage(msg),
      onStateChange: (st) => {
        this.onWebRTCState(st);
        this.onStatus({
          connected: this.connected,
          transport: this.getTransportLabel(),
          rttMs: this.rttMs || 1,
          roomCode: this.roomCode,
        });
      },
    });
    if (!rtc.isSupported()) return;
    this.rtc = rtc;
    if (slot === 0) rtc.startAsOfferer();
    else rtc.startAsAnswerer();
  }

  _closeWebRTC() {
    if (this.rtc) {
      this.rtc.close({ silent: true });
      this.rtc = null;
    }
  }

  _startPingLoop() {
    if (this._pingTimer) clearInterval(this._pingTimer);
    this._pingTimer = setInterval(() => {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (this.rtc?.isOpen()) {
        this.rtc.send({ type: 'PING', clientTime: now });
      } else if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this._sendViaControl({ type: 'PING', clientTime: now });
      }
    }, 2500);
  }

  _handleMessage(msg) {
    if (!msg || !msg.type) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    switch (msg.type) {
      case 'PING':
        if (this.rtc?.isOpen()) this.rtc.send({ type: 'PONG', clientTime: msg.clientTime });
        break;
      case 'PONG':
        this.rttMs = Math.max(1, Math.round(now - (msg.clientTime || now)));
        this.onStatus({ connected: true, transport: this.getTransportLabel(), rttMs: this.rttMs, roomCode: this.roomCode });
        break;
      case 'ROOM_CREATED':
        this.roomCode = msg.roomCode;
        this.localSlot = msg.slot ?? 0;
        this._waitingForPeer = true;
        this.onStatus({ connected: true, transport: this.getTransportLabel(), rttMs: this.rttMs || 1, roomCode: this.roomCode, waiting: true });
        break;
      case 'MATCH_READY':
      case 'REMATCH_START':
        this._waitingForPeer = false;
        this.roomCode = msg.roomCode;
        this.localSlot = msg.yourSlot ?? this.localSlot;
        if (msg.type === 'MATCH_READY') this._initWebRTC(this.localSlot);
        this.onStatus({ connected: true, transport: this.getTransportLabel(), rttMs: this.rttMs || 1, roomCode: this.roomCode });
        this.onMatchReady(msg);
        break;
      case 'RTC_OFFER':
      case 'RTC_ANSWER':
      case 'RTC_ICE':
        if (!this.rtc && this.enableWebRTC) this._initWebRTC(this.localSlot);
        this.rtc?.handleSignal(msg);
        break;
      case 'REMATCH_REQUESTED':
        this.onRematchRequested(msg);
        break;
      case 'INPUT_TICK':
        this.onRemoteInput(msg);
        break;
      case 'STATE_SNAPSHOT':
        this.onSnapshot(msg.snapshot);
        break;
      case 'PEER_LEFT':
        this._closeWebRTC();
        this.onPeerLeft(msg);
        break;
      case 'ERROR':
        this.onError(msg.message || 'Multiplayer error');
        break;
    }
  }

  _sendViaControl(obj) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(obj));
      return true;
    }
    if (this.bc) {
      this.bc.postMessage({ ...obj, roomCode: obj.roomCode || this.roomCode });
      return true;
    }
    return false;
  }

  send(obj, { preferWebRTC = false } = {}) {
    if (preferWebRTC && this.rtc?.isOpen()) {
      if (this.rtc.send(obj)) return true;
    }
    return this._sendViaControl(obj);
  }

  createRoom(zoneId = 'wasteland', fighterId = 'goku', { team = null, teamSize = 1 } = {}) {
    this._localFighterId = fighterId;
    this._localZoneId = zoneId;
    this._localTeamSize = teamSize === 3 || (Array.isArray(team) && team.length >= 3) ? 3 : 1;
    this._localTeam = Array.isArray(team) && team.length ? team.slice(0, this._localTeamSize) : [fighterId];

    if (this.transport === 'broadcast_p2p') {
      this.roomCode = `Z-${Math.floor(1000 + Math.random() * 9000)}`;
      this.localSlot = 0;
      this._waitingForPeer = true;
      this.onStatus({ connected: true, transport: 'Local Tab P2P', rttMs: 1, roomCode: this.roomCode, waiting: true });
      return;
    }
    this._sendViaControl({
      type: 'CREATE_ROOM',
      zoneId,
      fighterId,
      team: this._localTeam,
      teamSize: this._localTeamSize,
    });
  }

  joinRoom(roomCode, fighterId = 'vegeta', { team = null, teamSize = 1 } = {}) {
    this._localFighterId = fighterId;
    this._localTeamSize = teamSize === 3 || (Array.isArray(team) && team.length >= 3) ? 3 : 1;
    this._localTeam = Array.isArray(team) && team.length ? team.slice(0, this._localTeamSize) : [fighterId];
    const code = String(roomCode || '').trim().toUpperCase();
    if (this.transport === 'broadcast_p2p') {
      this.roomCode = code;
      this.localSlot = 1;
      this.bc.postMessage({
        type: 'BC_JOIN_ROOM',
        roomCode: code,
        fighterId,
        team: this._localTeam,
        teamSize: this._localTeamSize,
      });
      return;
    }
    this._sendViaControl({
      type: 'JOIN_ROOM',
      roomCode: code,
      fighterId,
      team: this._localTeam,
      teamSize: this._localTeamSize,
    });
  }

  quickMatch(zoneId = 'wasteland', fighterId = 'goku', { team = null, teamSize = 1 } = {}) {
    this._localFighterId = fighterId;
    this._localZoneId = zoneId;
    this._localTeamSize = teamSize === 3 || (Array.isArray(team) && team.length >= 3) ? 3 : 1;
    this._localTeam = Array.isArray(team) && team.length ? team.slice(0, this._localTeamSize) : [fighterId];

    if (this.transport === 'broadcast_p2p') {
      // Broadcast a quick-match probe; if no host answers in 350ms, host a room!
      this.bc.postMessage({
        type: 'BC_QUICK_MATCH',
        zoneId,
        fighterId,
        team: this._localTeam,
        teamSize: this._localTeamSize,
      });
      setTimeout(() => {
        if (!this.roomCode && this.transport === 'broadcast_p2p') {
          this.createRoom(zoneId, fighterId, { team: this._localTeam, teamSize: this._localTeamSize });
        }
      }, 350);
      return;
    }

    this._sendViaControl({
      type: 'QUICK_MATCH',
      zoneId,
      fighterId,
      team: this._localTeam,
      teamSize: this._localTeamSize,
    });
  }

  requestRematch() {
    this._sendViaControl({ type: 'REMATCH_REQUEST', roomCode: this.roomCode });
  }

  async fetchOpenRooms() {
    if (typeof fetch === 'undefined') return [];
    try {
      const apiUrl = deriveRoomsApiUrl(this.activeWsUrl || resolveRelayWsUrl(this.relayUrl));
      const res = await fetch(apiUrl, { cache: 'no-store' });
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data.rooms) ? data.rooms : [];
    } catch (_) {
      return [];
    }
  }

  sendInputTick(tick, input) {
    this.send({ type: 'INPUT_TICK', tick, input }, { preferWebRTC: true });
  }

  sendSnapshot(snapshot) {
    this._sendViaControl({ type: 'STATE_SNAPSHOT', snapshot });
  }

  disconnect({ notifyPeer = true } = {}) {
    if (this._pingTimer) {
      clearInterval(this._pingTimer);
      this._pingTimer = null;
    }
    this._closeWebRTC();
    if (notifyPeer && this.bc && this.roomCode) {
      try {
        this.bc.postMessage({ type: 'BC_PEER_LEFT', roomCode: this.roomCode, fromSlot: this.localSlot });
      } catch (_) {}
    }
    if (this.ws) {
      try { this.ws.close(); } catch (_) {}
      this.ws = null;
    }
    this.connected = false;
    this._waitingForPeer = false;
    this.roomCode = null;
    this.transport = 'offline';
  }
}
