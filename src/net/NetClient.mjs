/**
 * Resilient 4-Tier Online Multiplayer Client Transport (v17.0):
 *  1. Direct Dual-Channel WebRTC DataChannel P2P (`webrtcTransport.mjs`: `'dbz-inputs'` + `'dbz-ctrl'`, STUN/TURN configurable)
 *  2. Configurable External or Same-Host WebSocket Relay (`?relay=wss://...`, Online tab URL, or `/ws`)
 *  3. Same-origin `BroadcastChannel('dbz_sparking_horizon_net_v1')` for instant static-host dual-tab P2P
 *  4. Seamless `PEER_LEFT` detection -> local DDA AI Bot Backfill takeover (PvP rivals & 2P Co-Op Raid allies)
 * Supports `pvp_1v1`, `pvp_3v3`, and `coop_raid` modes, `?room=Z-XXXX` 1-click invite links,
 * 30-tick FNV-1a checksum sync, Instant Rematch signaling, and unified live rollback telemetry.
 */

import { WebRTCDataTransport, buildIceServers } from './webrtcTransport.mjs';

const RELAY_SAVE_KEY = 'dbz_sparking_horizon_relay_url_v1';

export const VALID_ONLINE_MODES = Object.freeze(['pvp_1v1', 'pvp_3v3', 'coop_raid']);
export const VALID_RAID_BOSSES = Object.freeze([
  'emperor_frieza_raid',
  'saiyan_prince_raid',
  'ascended_gohan_raid',
  'super_perfect_cell_raid',
]);
export const VALID_ZONES = Object.freeze([
  'wasteland',
  'namek',
  'tournament',
  'time_chamber',
  'cell_games',
  'west_city',
]);
export const VALID_FIGHTERS = Object.freeze([
  'goku',
  'vegeta',
  'piccolo',
  'frieza',
  'trunks',
  'gohan',
  'cell',
]);

function normalizeRoomCode(raw) {
  let code = String(raw || '').trim().toUpperCase();
  if (/^\d{4}$/.test(code)) code = `Z-${code}`;
  return code;
}

function resolveMode(mode, teamSize = 1, raidBossId = null, team = null) {
  if (VALID_ONLINE_MODES.includes(mode)) return mode;
  if (raidBossId && VALID_RAID_BOSSES.includes(raidBossId)) return 'coop_raid';
  if (teamSize === 3 || (Array.isArray(team) && team.length >= 3)) return 'pvp_3v3';
  return 'pvp_1v1';
}

function resolveRaidBoss(raidBossId, mode) {
  if (raidBossId && VALID_RAID_BOSSES.includes(raidBossId)) return raidBossId;
  return mode === 'coop_raid' ? 'super_perfect_cell_raid' : null;
}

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

/**
 * Parses a `?room=Z-XXXX` shareable invite URL (with optional `relay`, `mode`, `boss`, `zone` params).
 * Returns `{ roomCode, relayUrl, mode, raidBossId, zoneId }` or `null` if no valid room code is present.
 */
export function parseInviteRoomFromUrl(urlStr = typeof window !== 'undefined' ? window.location.href : '') {
  const raw = String(urlStr || '').trim();
  if (!raw) return null;
  let search = '';
  try {
    if (raw.includes('://')) search = new URL(raw).search;
    else if (raw.startsWith('?')) search = raw;
    else if (raw.includes('?')) search = raw.slice(raw.indexOf('?'));
    else if (raw.includes('room=')) search = `?${raw}`;
    else return null;
  } catch (_) {
    return null;
  }
  const params = new URLSearchParams(search);
  const roomCode = normalizeRoomCode(params.get('room'));
  if (!/^Z-[A-Z0-9]{3,8}$/.test(roomCode)) return null;

  const relayUrl = String(params.get('relay') || '').trim();
  const rawMode = String(params.get('mode') || '').trim();
  const mode = VALID_ONLINE_MODES.includes(rawMode) ? rawMode : null;
  const rawBoss = String(params.get('boss') || params.get('raidBoss') || '').trim();
  const raidBossId = VALID_RAID_BOSSES.includes(rawBoss) ? rawBoss : null;
  const rawZone = String(params.get('zone') || '').trim();
  const zoneId = VALID_ZONES.includes(rawZone) ? rawZone : null;

  return { roomCode, relayUrl, mode, raidBossId, zoneId };
}

/**
 * Builds a 1-click shareable `?room=Z-XXXX` invite URL preserving optional relay, mode, boss & zone params.
 */
export function buildInviteRoomUrl(roomCode, relayUrl = '', options = {}) {
  const code = normalizeRoomCode(roomCode);
  if (!code) return '';
  const defaultBase =
    typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}${window.location.pathname || '/'}`
      : 'http://127.0.0.1:4173/';
  const baseStr = String(options?.baseUrl || defaultBase);
  let url;
  try {
    url = new URL(baseStr);
  } catch (_) {
    url = new URL('http://127.0.0.1:4173/');
  }
  url.search = '';
  url.searchParams.set('room', code);
  const cleanRelay = String(relayUrl || '').trim();
  if (cleanRelay) url.searchParams.set('relay', cleanRelay);
  if (options?.mode && VALID_ONLINE_MODES.includes(options.mode)) {
    url.searchParams.set('mode', options.mode);
  }
  if (options?.raidBossId && VALID_RAID_BOSSES.includes(options.raidBossId)) {
    url.searchParams.set('boss', options.raidBossId);
  }
  if (options?.zoneId && VALID_ZONES.includes(options.zoneId)) {
    url.searchParams.set('zone', options.zoneId);
  }
  return url.toString();
}

export class NetClient {
  constructor({
    relayUrl = '',
    iceServers = null,
    enableWebRTC = true,
    wsConnectTimeoutMs = 5000,
    onStatus = () => {},
    onMatchReady = () => {},
    onRemoteInput = () => {},
    onSnapshot = () => {},
    onChecksumSync = () => {},
    onPeerLeft = () => {},
    onRematchRequested = () => {},
    onRematchReady = () => {},
    onRematchStart = () => {},
    onWebRTCState = () => {},
    onError = () => {},
  } = {}) {
    this.onStatus = onStatus;
    this.onMatchReady = onMatchReady;
    this.onRemoteInput = onRemoteInput;
    this.onSnapshot = onSnapshot;
    this.onChecksumSync = onChecksumSync;
    this.onPeerLeft = onPeerLeft;
    this.onRematchRequested = onRematchRequested;
    this.onRematchReady = onRematchReady;
    this.onRematchStart = onRematchStart;
    this.onWebRTCState = onWebRTCState;
    this.onError = onError;

    this.relayUrl = String(relayUrl || '').trim();
    this.activeWsUrl = '';
    this.iceServers = buildIceServers(iceServers);
    this.enableWebRTC = Boolean(enableWebRTC);
    this.wsConnectTimeoutMs = Math.max(1500, Number(wsConnectTimeoutMs) || 5000);
    this._connectPromise = null;
    this._connectTargetUrl = '';

    this.ws = null;
    this.bc = null;
    this.rtc = null;
    this.transport = 'offline'; // offline | websocket | webrtc_p2p | broadcast_p2p
    this.connected = false;
    this.roomCode = null;
    this.mode = 'pvp_1v1'; // pvp_1v1 | pvp_3v3 | coop_raid
    this.raidBossId = null;
    this.bossSlot = -1;
    this.localSlot = 0;
    this.rttMs = 0;
    this._pingTimer = null;
    this._localFighterId = 'goku';
    this._localTeam = ['goku'];
    this._localTeamSize = 1;
    this._localZoneId = 'wasteland';
    this._waitingForPeer = false;
    this._localRematchReady = false;
    this._remoteRematchReady = false;
    this._lastMatchPayload = null;
    this._rollbackRef = null;
    this._recentLocalInputs = [];
    this._receivedInputTicks = new Set();
    this._unloadBound = false;
  }

  attachRollbackController(rollbackCtrl) {
    this._rollbackRef = rollbackCtrl || null;
  }

  getTransportLabel() {
    if (this.rtc?.isOpen()) return 'WebRTC P2P';
    if (this.transport === 'websocket') return 'WebSocket Online';
    if (this.transport === 'broadcast_p2p') return 'Local Tab P2P';
    return 'Offline';
  }

  getInviteUrl(options = {}) {
    if (!this.roomCode) return '';
    return buildInviteRoomUrl(this.roomCode, this.relayUrl, {
      mode: this.mode,
      raidBossId: this.raidBossId,
      zoneId: this._localZoneId,
      ...options,
    });
  }

  getNetTelemetry(rollbackCtrl = this._rollbackRef) {
    const rb =
      rollbackCtrl && typeof rollbackCtrl.getTelemetry === 'function'
        ? rollbackCtrl.getTelemetry()
        : rollbackCtrl && typeof rollbackCtrl.getStats === 'function'
          ? rollbackCtrl.getStats()
          : null;
    const rtcStatus = this.rtc?.getChannelStatus?.() || {
      open: false,
      dualChannel: false,
      inputOpen: false,
      controlOpen: false,
    };
    return {
      connected: this.connected,
      transport: this.getTransportLabel(),
      transportTier: this.rtc?.isOpen() ? 'webrtc_p2p' : this.transport,
      dualChannelWebRTC: Boolean(rtcStatus.dualChannel),
      webrtcChannels: rtcStatus,
      roomCode: this.roomCode,
      mode: this.mode,
      raidBossId: this.raidBossId,
      localSlot: this.localSlot,
      bossSlot: this.bossSlot,
      rttMs: this.rttMs || rb?.rttMs || 0,
      inputDelayFrames: rb?.inputDelayFrames ?? rb?.delayFrames ?? 2,
      rollbackCount: rb?.rollbackCount ?? 0,
      maxRollbackDepth: rb?.maxRollbackDepth ?? 0,
      desyncCount: rb?.desyncCount ?? 0,
      checksumMatch: rb?.checksumMatch ?? true,
      rematchLocalReady: this._localRematchReady,
      rematchRemoteReady: this._remoteRematchReady,
    };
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

  connect({ relayUrl = undefined, forceReconnect = false } = {}) {
    if (relayUrl !== undefined) this.setRelayUrl(relayUrl);
    const targetUrl = resolveRelayWsUrl(this.relayUrl);
    const wsAlreadyOpen =
      this.connected &&
      this.transport === 'websocket' &&
      this.ws &&
      this.ws.readyState === WebSocket.OPEN &&
      (!targetUrl || this.activeWsUrl === targetUrl);
    if (!forceReconnect && wsAlreadyOpen) {
      return Promise.resolve('websocket');
    }
    if (!forceReconnect && this.connected && !targetUrl) {
      return Promise.resolve(this.transport);
    }
    if (!forceReconnect && this._connectPromise && this._connectTargetUrl === (targetUrl || '')) {
      return this._connectPromise;
    }

    this._connectTargetUrl = targetUrl || '';
    const p = new Promise((resolve) => {
      const finish = (result) => {
        if (this._connectPromise === p) {
          this._connectPromise = null;
          this._connectTargetUrl = '';
        }
        resolve(result);
      };

      if (typeof WebSocket === 'undefined' || !targetUrl) {
        this._initBroadcastFallback();
        finish(this.transport);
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
            finish(this.transport);
          }
        }, this.wsConnectTimeoutMs);

        ws.onopen = () => {
          if (settled) return;
          settled = true;
          clearTimeout(failTimer);
          this.ws = ws;
          this.activeWsUrl = targetUrl;
          this.transport = 'websocket';
          this.connected = true;
          this.onStatus({ connected: true, transport: this.getTransportLabel(), rttMs: 1, mode: this.mode });
          this._startPingLoop();
          finish('websocket');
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
            finish(this.transport);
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
        finish(this.transport);
      }
    });

    this._connectPromise = p;
    return p;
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
          const modeMatches = !msg.mode || msg.mode === this.mode;
          const sizeMatches = !msg.teamSize || msg.teamSize === this._localTeamSize;
          if (modeMatches && sizeMatches) {
            this._launchBroadcastMatch(msg);
            return;
          }
        }
        if (msg.type === 'BC_PEER_LEFT' && this.roomCode && msg.roomCode === this.roomCode) {
          this._handleMessage({
            type: 'PEER_LEFT',
            roomCode: this.roomCode,
            mode: msg.mode || this.mode,
            raidBossId: msg.raidBossId ?? this.raidBossId,
            departedSlot: msg.fromSlot,
            backfillRole: (msg.mode || this.mode) === 'coop_raid' ? 'coop_ally' : 'pvp_rival',
            reason: 'tab_closed',
          });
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
            this.bc.postMessage({
              type: 'BC_PEER_LEFT',
              roomCode: this.roomCode,
              fromSlot: this.localSlot,
              mode: this.mode,
              raidBossId: this.raidBossId,
            });
          } catch (_) {}
        }
      });
    }
    this.transport = 'broadcast_p2p';
    this.connected = true;
    this.onStatus({ connected: true, transport: 'Local Tab P2P', rttMs: 1, mode: this.mode });
  }

  _launchBroadcastMatch(joinMsg) {
    this._waitingForPeer = false;
    const t0 = this._localTeam?.length ? this._localTeam : [this._localFighterId || 'goku'];
    const t1 = Array.isArray(joinMsg.team) && joinMsg.team.length ? joinMsg.team : [joinMsg.fighterId || 'vegeta'];
    const ready = {
      type: 'MATCH_READY',
      roomCode: this.roomCode,
      mode: this.mode,
      raidBossId: this.raidBossId,
      bossSlot: this.mode === 'coop_raid' ? 2 : -1,
      zoneId: this._localZoneId || joinMsg.zoneId || 'wasteland',
      teamSize: this._localTeamSize || 1,
      seed: 4201,
      fighters: [t0[0], t1[0]],
      teams: [t0, t1],
    };
    this._lastMatchPayload = ready;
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
          mode: this.mode,
          dualChannelWebRTC: Boolean(st?.dualChannel),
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
        this.rtc.sendControl({ type: 'PING', clientTime: now });
      } else if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this._sendViaControl({ type: 'PING', clientTime: now });
      }
    }, 2500);
  }

  _tryCompletePeerRematch() {
    if (this.localSlot !== 0 || !this._localRematchReady || !this._remoteRematchReady) return;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return; // WS server coordinates seed authoritatively
    const base = this._lastMatchPayload || {
      roomCode: this.roomCode,
      mode: this.mode,
      raidBossId: this.raidBossId,
      bossSlot: this.mode === 'coop_raid' ? 2 : -1,
      zoneId: this._localZoneId || 'wasteland',
      teamSize: this._localTeamSize || 1,
      fighters: [this._localFighterId || 'goku', 'vegeta'],
      teams: [this._localTeam || ['goku'], ['vegeta']],
    };
    const nextSeed = Math.floor(1000 + Math.random() * 900000);
    const rematchStart = { ...base, type: 'REMATCH_START', seed: nextSeed };
    this._localRematchReady = false;
    this._remoteRematchReady = false;
    if (this.rtc?.isOpen()) this.rtc.sendControl({ ...rematchStart, yourSlot: 1 });
    else if (this.bc) this.bc.postMessage({ ...rematchStart, yourSlot: 1 });
    this._handleMessage({ ...rematchStart, yourSlot: 0 });
  }

  _handleMessage(msg) {
    if (!msg || !msg.type) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    switch (msg.type) {
      case 'PING':
        if (this.rtc?.isOpen()) this.rtc.sendControl({ type: 'PONG', clientTime: msg.clientTime });
        break;
      case 'PONG':
        this.rttMs = Math.max(1, Math.round(now - (msg.clientTime || now)));
        if (this._rollbackRef?.updateRtt) this._rollbackRef.updateRtt(this.rttMs);
        this.onStatus({
          connected: true,
          transport: this.getTransportLabel(),
          rttMs: this.rttMs,
          roomCode: this.roomCode,
          mode: this.mode,
        });
        break;
      case 'ROOM_CREATED':
        this.roomCode = msg.roomCode;
        this.localSlot = msg.slot ?? 0;
        this.mode = resolveMode(msg.mode, msg.teamSize, msg.raidBossId);
        this.raidBossId = resolveRaidBoss(msg.raidBossId, this.mode);
        this.bossSlot = this.mode === 'coop_raid' ? 2 : -1;
        this._localZoneId = msg.zoneId || this._localZoneId;
        this._waitingForPeer = true;
        this._localRematchReady = false;
        this._remoteRematchReady = false;
        this.onStatus({
          connected: true,
          transport: this.getTransportLabel(),
          rttMs: this.rttMs || 1,
          roomCode: this.roomCode,
          mode: this.mode,
          raidBossId: this.raidBossId,
          waiting: true,
        });
        break;
      case 'MATCH_READY':
      case 'REMATCH_START':
        this._waitingForPeer = false;
        this._localRematchReady = false;
        this._remoteRematchReady = false;
        this._recentLocalInputs = [];
        this._receivedInputTicks.clear();
        this.roomCode = msg.roomCode;
        this.localSlot = msg.yourSlot ?? this.localSlot;
        this.mode = resolveMode(msg.mode, msg.teamSize, msg.raidBossId);
        this.raidBossId = resolveRaidBoss(msg.raidBossId, this.mode);
        this.bossSlot = msg.bossSlot ?? (this.mode === 'coop_raid' ? 2 : -1);
        this._localZoneId = msg.zoneId || this._localZoneId;
        this._lastMatchPayload = { ...msg };
        if (msg.type === 'MATCH_READY') this._initWebRTC(this.localSlot);
        this.onStatus({
          connected: true,
          transport: this.getTransportLabel(),
          rttMs: this.rttMs || 1,
          roomCode: this.roomCode,
          mode: this.mode,
          raidBossId: this.raidBossId,
        });
        if (msg.type === 'REMATCH_START') this.onRematchStart(msg);
        this.onMatchReady(msg);
        break;
      case 'RTC_OFFER':
      case 'RTC_ANSWER':
      case 'RTC_ICE':
        if (!this.rtc && this.enableWebRTC) this._initWebRTC(this.localSlot);
        this.rtc?.handleSignal(msg);
        break;
      case 'REMATCH_READY':
        if (msg.fromSlot !== undefined && msg.fromSlot !== this.localSlot) {
          this._remoteRematchReady = true;
        }
        this.onRematchReady(msg);
        this._tryCompletePeerRematch();
        break;
      case 'REMATCH_REQUESTED':
        this._remoteRematchReady = true;
        this.onRematchRequested(msg);
        break;
      case 'INPUT_TICK':
      case 'INPUT_BUNDLE':
        if (Array.isArray(msg.bundle)) {
          for (let i = 0; i < msg.bundle.length; i++) {
            const item = msg.bundle[i];
            if (!item || !Number.isFinite(item.tick) || !item.input) continue;
            if (this._receivedInputTicks.has(item.tick)) continue;
            this._receivedInputTicks.add(item.tick);
            this.onRemoteInput({ type: 'INPUT_TICK', tick: item.tick, input: item.input, fromSlot: msg.fromSlot });
          }
        }
        if (!Number.isFinite(msg.tick) || !this._receivedInputTicks.has(msg.tick)) {
          if (Number.isFinite(msg.tick)) this._receivedInputTicks.add(msg.tick);
          this.onRemoteInput(msg);
        }
        if (this._receivedInputTicks.size > 128) {
          const cutoff = (Number.isFinite(msg.tick) ? msg.tick : 0) - 64;
          for (const tk of this._receivedInputTicks) {
            if (tk < cutoff) this._receivedInputTicks.delete(tk);
          }
        }
        break;
      case 'CHECKSUM_SYNC':
        if (this._rollbackRef?.receiveRemoteChecksum && Number.isFinite(msg.tick) && msg.checksum) {
          this._rollbackRef.receiveRemoteChecksum(msg.tick, msg.checksum);
        }
        this.onChecksumSync(msg);
        break;
      case 'STATE_SNAPSHOT':
        this.onSnapshot(msg.snapshot);
        break;
      case 'PEER_LEFT': {
        this._closeWebRTC();
        const mode = msg.mode || this.mode;
        const enriched = {
          ...msg,
          roomCode: msg.roomCode || this.roomCode,
          mode,
          raidBossId: msg.raidBossId ?? this.raidBossId,
          departedSlot: Number.isInteger(msg.departedSlot) ? msg.departedSlot : (1 - this.localSlot),
          backfillRole: msg.backfillRole || (mode === 'coop_raid' ? 'coop_ally' : 'pvp_rival'),
        };
        this.onPeerLeft(enriched);
        break;
      }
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

  send(obj, { preferWebRTC = false, reliable = undefined, channel = 'auto' } = {}) {
    if (preferWebRTC && this.rtc?.isOpen()) {
      if (this.rtc.send(obj, { reliable, channel })) return true;
    }
    return this._sendViaControl(obj);
  }

  createRoom(
    zoneId = 'wasteland',
    fighterId = 'goku',
    { team = null, teamSize = 1, mode = null, raidBossId = null, ringOutEnabled = false } = {}
  ) {
    const resolvedMode = resolveMode(mode, teamSize, raidBossId, team);
    const resolvedBoss = resolveRaidBoss(raidBossId, resolvedMode);
    const resolvedSize = resolvedMode === 'pvp_3v3' ? 3 : 1;

    this.mode = resolvedMode;
    this.raidBossId = resolvedBoss;
    this.bossSlot = resolvedMode === 'coop_raid' ? 2 : -1;
    this._localFighterId = fighterId;
    this._localZoneId = zoneId;
    this._localTeamSize = resolvedSize;
    this._localTeam = Array.isArray(team) && team.length ? team.slice(0, resolvedSize) : [fighterId];

    if (this.transport === 'broadcast_p2p') {
      this.roomCode = `Z-${Math.floor(1000 + Math.random() * 9000)}`;
      this.localSlot = 0;
      this._waitingForPeer = true;
      this.onStatus({
        connected: true,
        transport: 'Local Tab P2P',
        rttMs: 1,
        roomCode: this.roomCode,
        mode: this.mode,
        raidBossId: this.raidBossId,
        waiting: true,
      });
      return;
    }
    this.roomCode = null;
    this._sendViaControl({
      type: 'CREATE_ROOM',
      mode: this.mode,
      raidBossId: this.raidBossId,
      zoneId,
      ringOutEnabled: Boolean(ringOutEnabled),
      fighterId,
      team: this._localTeam,
      teamSize: this._localTeamSize,
    });
  }

  joinRoom(
    roomCode,
    fighterId = 'vegeta',
    { team = null, teamSize = 1, mode = null, raidBossId = null } = {}
  ) {
    const resolvedMode = resolveMode(mode, teamSize, raidBossId, team);
    const resolvedSize = resolvedMode === 'pvp_3v3' ? 3 : 1;
    this._localFighterId = fighterId;
    this._localTeamSize = resolvedSize;
    this._localTeam = Array.isArray(team) && team.length ? team.slice(0, resolvedSize) : [fighterId];
    if (mode) this.mode = resolvedMode;
    if (raidBossId) this.raidBossId = resolveRaidBoss(raidBossId, this.mode);

    const code = normalizeRoomCode(roomCode);
    if (this.transport === 'broadcast_p2p') {
      this.roomCode = code;
      this.localSlot = 1;
      this.bc.postMessage({
        type: 'BC_JOIN_ROOM',
        roomCode: code,
        fighterId,
        team: this._localTeam,
        teamSize: this._localTeamSize,
        mode: this.mode,
        raidBossId: this.raidBossId,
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

  /** Connects and joins a room directly from a `?room=Z-XXXX` shareable invite URL. */
  async joinFromInviteUrl(urlStr, fighterId = 'vegeta', opts = {}) {
    const invite = parseInviteRoomFromUrl(urlStr);
    if (!invite) return { ok: false, invite: null };
    await this.connect({ relayUrl: invite.relayUrl || opts.relayUrl });
    this.joinRoom(invite.roomCode, fighterId, {
      ...opts,
      mode: opts.mode || invite.mode || undefined,
      raidBossId: opts.raidBossId || invite.raidBossId || undefined,
    });
    return { ok: true, invite };
  }

  quickMatch(
    zoneId = 'wasteland',
    fighterId = 'goku',
    { team = null, teamSize = 1, mode = null, raidBossId = null } = {}
  ) {
    const resolvedMode = resolveMode(mode, teamSize, raidBossId, team);
    const resolvedBoss = resolveRaidBoss(raidBossId, resolvedMode);
    const resolvedSize = resolvedMode === 'pvp_3v3' ? 3 : 1;

    this.mode = resolvedMode;
    this.raidBossId = resolvedBoss;
    this.bossSlot = resolvedMode === 'coop_raid' ? 2 : -1;
    this._localFighterId = fighterId;
    this._localZoneId = zoneId;
    this._localTeamSize = resolvedSize;
    this._localTeam = Array.isArray(team) && team.length ? team.slice(0, resolvedSize) : [fighterId];

    if (this.transport === 'broadcast_p2p') {
      this.bc.postMessage({
        type: 'BC_QUICK_MATCH',
        mode: this.mode,
        raidBossId: this.raidBossId,
        zoneId,
        fighterId,
        team: this._localTeam,
        teamSize: this._localTeamSize,
      });
      setTimeout(() => {
        if (!this.roomCode && this.transport === 'broadcast_p2p') {
          this.createRoom(zoneId, fighterId, {
            team: this._localTeam,
            teamSize: this._localTeamSize,
            mode: this.mode,
            raidBossId: this.raidBossId,
          });
        }
      }, 350);
      return;
    }

    this._sendViaControl({
      type: 'QUICK_MATCH',
      mode: this.mode,
      raidBossId: this.raidBossId,
      zoneId,
      fighterId,
      team: this._localTeam,
      teamSize: this._localTeamSize,
    });
  }

  /** Instant Rematch signaling across WebSocket, WebRTC `'dbz-ctrl'`, and `BroadcastChannel`. */
  sendRematchReady() {
    if (!this.roomCode) return false;
    this._localRematchReady = true;
    const payload = { type: 'REMATCH_READY', roomCode: this.roomCode, fromSlot: this.localSlot };
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
      return true;
    }
    if (this.rtc?.isOpen()) {
      this.rtc.sendControl(payload);
      this._tryCompletePeerRematch();
      return true;
    }
    if (this.bc) {
      this.bc.postMessage(payload);
      this._tryCompletePeerRematch();
      return true;
    }
    return false;
  }

  /** Backwards-compatible alias for `sendRematchReady()`. */
  requestRematch() {
    return this.sendRematchReady();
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

  /** Sends 60 Hz rollback input tick + redundant 5-tick bundle over unreliable WebRTC `'dbz-inputs'` (fallback WS/BC). */
  sendInputTick(tick, input) {
    if (Number.isFinite(tick) && input) {
      const existingIdx = this._recentLocalInputs.findIndex((e) => e.tick === tick);
      if (existingIdx >= 0) this._recentLocalInputs[existingIdx] = { tick, input };
      else this._recentLocalInputs.push({ tick, input });
      if (this._recentLocalInputs.length > 6) {
        this._recentLocalInputs.splice(0, this._recentLocalInputs.length - 6);
      }
    }
    const bundle = this._recentLocalInputs.length > 1 ? this._recentLocalInputs.slice(-5) : undefined;
    return this.send(
      bundle ? { type: 'INPUT_TICK', tick, input, bundle } : { type: 'INPUT_TICK', tick, input },
      { preferWebRTC: true, channel: 'inputs', reliable: false }
    );
  }

  /** Sends 30-tick FNV-1a checksum over reliable WebRTC `'dbz-ctrl'` (fallback WS/BC). */
  sendChecksumSync(tick, checksum, meta = {}) {
    return this.send(
      { type: 'CHECKSUM_SYNC', tick, checksum, mode: this.mode, ...meta },
      { preferWebRTC: true, channel: 'ctrl', reliable: true }
    );
  }

  sendSnapshot(snapshot) {
    return this.send({ type: 'STATE_SNAPSHOT', snapshot }, { preferWebRTC: true, channel: 'ctrl', reliable: true });
  }

  disconnect({ notifyPeer = true } = {}) {
    if (this._pingTimer) {
      clearInterval(this._pingTimer);
      this._pingTimer = null;
    }
    this._closeWebRTC();
    if (notifyPeer && this.bc && this.roomCode) {
      try {
        this.bc.postMessage({
          type: 'BC_PEER_LEFT',
          roomCode: this.roomCode,
          fromSlot: this.localSlot,
          mode: this.mode,
          raidBossId: this.raidBossId,
        });
      } catch (_) {}
    }
    if (this.ws) {
      try { this.ws.close(); } catch (_) {}
      this.ws = null;
    }
    this.connected = false;
    this._waitingForPeer = false;
    this._localRematchReady = false;
    this._remoteRematchReady = false;
    this._recentLocalInputs = [];
    this._receivedInputTicks.clear();
    this.roomCode = null;
    this.transport = 'offline';
  }
}
