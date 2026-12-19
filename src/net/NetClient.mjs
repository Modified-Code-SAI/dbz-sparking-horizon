/**
 * Resilient Internet-First 4-Tier Online Multiplayer Client Transport (v18.0):
 *  Tier 1: Explicit Custom WebSocket Relay (`?relay=wss://...` / Online Lobby) or Auto-Probed Local/LAN `/ws` (1200 ms)
 *  Tier 2: Zero-Backend Multi-Relay Internet P2P Signaling (`ServerlessSignalingClient` over public TLS MQTT-WSS)
 *          + Dual-Channel WebRTC DataChannel P2P (`'dbz-inputs'` + `'dbz-ctrl'`, redundant STUN + configurable TURN)
 *  Tier 3: Emergency Serverless MQTT-WSS Relay fallback when strict corporate NAT/firewalls block WebRTC UDP
 *  Tier 4: Honest `BroadcastChannel` (`Local Same-PC Only`, `isLocalOnly: true`) ONLY when completely offline
 *
 * Supports `pvp_1v1`, `pvp_3v3`, and `coop_raid` modes, live Internet Open Rooms directory, `?room=Z-XXXX`
 * 1-click invite links, Waiting Room sync (`sendLobbyUpdate`, `sendLobbyReady`, `cancelRoom`),
 * 30-tick FNV-1a checksum sync, Instant Rematch signaling, and `PEER_LEFT` DDA AI Bot Backfill takeover.
 */

import { WebRTCDataTransport, buildIceServers } from './webrtcTransport.mjs';
import { ServerlessSignalingClient } from './serverlessSignaling.mjs';

const RELAY_SAVE_KEY = 'dbz_sparking_horizon_relay_url_v1';
const STATIC_HOST_SUFFIXES = [
  '.github.io',
  '.pages.dev',
  '.netlify.app',
  '.vercel.app',
  '.gitlab.io',
  '.surge.sh',
];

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

export function isLocalOrLanHost(hostname = '') {
  const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return false;
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '0.0.0.0' || h.endsWith('.local')) {
    return true;
  }
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  const m172 = h.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (m172) {
    const oct = Number(m172[1]);
    if (oct >= 16 && oct <= 31) return true;
  }
  return false;
}

export function isStaticHostOrigin(loc = typeof window !== 'undefined' ? window.location : null) {
  if (!loc) return false;
  try {
    if (loc.search) {
      const p = new URLSearchParams(loc.search);
      if (p.get('serverless') === '1' || p.get('p2p') === '1') return true;
    }
  } catch (_) {}
  const host = String(loc.hostname || loc.host || '').split(':')[0].trim().toLowerCase();
  if (!host) return false;
  return STATIC_HOST_SUFFIXES.some((sfx) => host === sfx.slice(1) || host.endsWith(sfx));
}

export function getExplicitRelayUrl(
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
  return raw;
}

function normalizeWsUrl(raw, loc = null) {
  let u = String(raw || '').trim();
  if (!u) return null;
  if (u.startsWith('http://')) u = `ws://${u.slice(7)}`;
  else if (u.startsWith('https://')) u = `wss://${u.slice(8)}`;
  else if (!u.startsWith('ws://') && !u.startsWith('wss://')) {
    const proto = loc?.protocol === 'https:' ? 'wss://' : 'ws://';
    u = `${proto}${u}`;
  }
  return u;
}

export function resolveRelayWsUrl(
  explicitUrl = '',
  loc = typeof window !== 'undefined' ? window.location : null,
  storage = typeof localStorage !== 'undefined' ? localStorage : null
) {
  const raw = getExplicitRelayUrl(explicitUrl, loc, storage);
  if (raw) return normalizeWsUrl(raw, loc);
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
    turnServer = null,
    enableWebRTC = true,
    enableServerless = true,
    forceServerless = false,
    mqttBrokers = null,
    mqttNamespace = undefined,
    signalingClient = null,
    webSocketFactory = null,
    peerConnectionFactory = null,
    broadcastChannelFactory = null,
    location = undefined,
    storage = undefined,
    wsConnectTimeoutMs = 4500,
    wsAutoProbeTimeoutMs = 1200,
    joinTimeoutMs = 4500,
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
    onLobbyUpdate = () => {},
    onOpenRoomsUpdate = () => {},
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
    this.onLobbyUpdate = onLobbyUpdate;
    this.onOpenRoomsUpdate = onOpenRoomsUpdate;
    this.onError = onError;

    this._location = location !== undefined ? location : (typeof window !== 'undefined' ? window.location : null);
    this._storage = storage !== undefined ? storage : (typeof localStorage !== 'undefined' ? localStorage : null);
    this._webSocketFactory = webSocketFactory;
    this._peerConnectionFactory = peerConnectionFactory;
    this._broadcastChannelFactory = broadcastChannelFactory;

    this.relayUrl = String(relayUrl || '').trim();
    this.activeWsUrl = '';
    this.iceServers = buildIceServers(iceServers, { loc: this._location, turn: turnServer });
    this.enableWebRTC = Boolean(enableWebRTC);
    this.enableServerless = Boolean(enableServerless);
    this.forceServerless = Boolean(forceServerless);
    this._mqttBrokers = mqttBrokers;
    this._mqttNamespace = mqttNamespace;
    this.wsConnectTimeoutMs = Math.max(800, Number(wsConnectTimeoutMs) || 4500);
    this.wsAutoProbeTimeoutMs = Math.max(300, Number(wsAutoProbeTimeoutMs) || 1200);
    this.joinTimeoutMs = Math.max(500, Number(joinTimeoutMs) || 4500);
    this._connectPromise = null;
    this._connectTargetKey = '';

    this.ws = null;
    this.bc = null;
    this.rtc = null;
    this.signaling = signalingClient || null;
    this.transport = 'offline'; // offline | websocket | serverless_p2p | broadcast_p2p
    this.connected = false;
    this.isLocalOnly = false;
    this.roomCode = null;
    this.mode = 'pvp_1v1'; // pvp_1v1 | pvp_3v3 | coop_raid
    this.raidBossId = null;
    this.bossSlot = -1;
    this.localSlot = 0;
    this.rttMs = 0;
    this._pingTimer = null;
    this._joinTimeoutTimer = null;
    this._joinRetryTimer = null;
    this._localFighterId = 'goku';
    this._localTeam = ['goku'];
    this._localTeamSize = 1;
    this._localZoneId = 'wasteland';
    this._remoteFighterId = 'vegeta';
    this._remoteTeam = ['vegeta'];
    this._guestPeerId = null;
    this._remoteJoined = false;
    this._waitingForPeer = false;
    this._waitForReady = false;
    this._localLobbyReady = false;
    this._remoteLobbyReady = false;
    this._matchActive = false;
    this._peerLeftSent = false;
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
    if (this.transport === 'serverless_p2p') return 'Internet P2P';
    if (this.transport === 'broadcast_p2p') return 'Local Same-PC Only';
    return 'Offline';
  }

  getInviteUrl(options = {}) {
    if (!this.roomCode) return '';
    const base = buildInviteRoomUrl(this.roomCode, this.relayUrl, {
      mode: this.mode,
      raidBossId: this.raidBossId,
      zoneId: this._localZoneId,
      ...options,
    });
    if (this._location?.search) {
      try {
        const sp = new URLSearchParams(this._location.search);
        if (sp.get('serverless') === '1' || sp.get('p2p') === '1') {
          const u = new URL(base);
          u.searchParams.set('serverless', '1');
          return u.toString();
        }
      } catch (_) {}
    }
    return base;
  }

  getLobbyState() {
    const isHost = this.localSlot === 0;
    const hostFighter = isHost ? this._localFighterId : this._remoteFighterId;
    const hostTeam = isHost ? [...this._localTeam] : [...this._remoteTeam];
    const guestFighter = isHost ? this._remoteFighterId : this._localFighterId;
    const guestTeam = isHost ? [...this._remoteTeam] : [...this._localTeam];
    return {
      active: Boolean(this.roomCode),
      roomCode: this.roomCode,
      mode: this.mode,
      zoneId: this._localZoneId,
      raidBossId: this.raidBossId,
      teamSize: this._localTeamSize,
      localSlot: this.localSlot,
      waiting: this._waitingForPeer,
      host: {
        fighterId: hostFighter,
        team: hostTeam,
        ready: isHost ? this._localLobbyReady : this._remoteLobbyReady,
      },
      guest: this._remoteJoined || !isHost
        ? {
            fighterId: guestFighter,
            team: guestTeam,
            ready: isHost ? this._remoteLobbyReady : this._localLobbyReady,
          }
        : null,
    };
  }

  _emitStatus(extra = {}) {
    this.onStatus({
      connected: this.connected,
      transport: this.getTransportLabel(),
      transportTier: this.rtc?.isOpen() ? 'webrtc_p2p' : this.transport,
      isLocalOnly: this.isLocalOnly,
      rttMs: this.rttMs || 1,
      roomCode: this.roomCode,
      mode: this.mode,
      raidBossId: this.raidBossId,
      waiting: this._waitingForPeer,
      activeBrokers: this.signaling?.getReadyBrokers?.() || [],
      ...extra,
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
      iceRestartCount: 0,
    };
    return {
      connected: this.connected,
      transport: this.getTransportLabel(),
      transportTier: this.rtc?.isOpen() ? 'webrtc_p2p' : this.transport,
      isLocalOnly: this.isLocalOnly,
      activeBrokers: this.signaling?.getReadyBrokers?.() || [],
      dualChannelWebRTC: Boolean(rtcStatus.dualChannel),
      webrtcChannels: rtcStatus,
      webrtcIceRestarts: rtcStatus.iceRestartCount || 0,
      roomCode: this.roomCode,
      mode: this.mode,
      raidBossId: this.raidBossId,
      localSlot: this.localSlot,
      bossSlot: this.bossSlot,
      waiting: this._waitingForPeer,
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
        const nextUrl = resolveRelayWsUrl(this.relayUrl, this._location, this._storage);
        if (nextUrl && nextUrl !== this.activeWsUrl) {
          this.disconnect({ notifyPeer: false });
        }
      }
    }
  }

  _bindUnloadHandlers() {
    if (this._unloadBound || typeof window === 'undefined') return;
    this._unloadBound = true;
    const handleLeave = () => {
      if (!this.roomCode) return;
      if (this.transport === 'serverless_p2p' && this.signaling?.isConnected()) {
        if (this.localSlot === 0 && this._waitingForPeer) {
          this.signaling.clearRoomDirectory(this.roomCode);
        }
        if (!this._peerLeftSent) {
          this._peerLeftSent = true;
          const leftPayload = {
            type: 'PEER_LEFT',
            roomCode: this.roomCode,
            fromSlot: this.localSlot,
            departedSlot: this.localSlot,
            mode: this.mode,
            raidBossId: this.raidBossId,
            backfillRole: this.mode === 'coop_raid' ? 'coop_ally' : 'pvp_rival',
            reason: 'tab_closed',
          };
          if (this.rtc?.isOpen()) this.rtc.sendControl(leftPayload);
          this.signaling.publishSignal(this.roomCode, leftPayload);
        }
      } else if (this.bc && this.roomCode && !this._peerLeftSent) {
        this._peerLeftSent = true;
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
    };
    window.addEventListener('pagehide', handleLeave);
    window.addEventListener('beforeunload', handleLeave);
  }

  _tryWebSocket(targetUrl, timeoutMs, { isExplicit = false } = {}) {
    return new Promise((resolve) => {
      if (typeof WebSocket === 'undefined' && !this._webSocketFactory) {
        if (isExplicit) this.onError(`Custom relay "${targetUrl}" unavailable: WebSocket unsupported.`);
        resolve(false);
        return;
      }

      if (isExplicit && this._location?.protocol === 'https:' && targetUrl.startsWith('ws://')) {
        let targetHost = '';
        try { targetHost = new URL(targetUrl).hostname; } catch (_) {}
        if (!isLocalOrLanHost(targetHost)) {
          this.onError(`Custom relay "${targetUrl}" blocked on HTTPS (mixed content) — use a wss:// relay URL.`);
          resolve(false);
          return;
        }
      }

      let settled = false;
      let ws = null;
      const fail = (reason = '') => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (ws) {
          try { ws.close(); } catch (_) {}
        }
        if (isExplicit) {
          this.onError(`Custom relay "${targetUrl}" failed${reason ? `: ${reason}` : ' to connect'} — falling back to Internet P2P.`);
        }
        resolve(false);
      };

      const timer = setTimeout(() => fail('connection timed out'), timeoutMs);
      try {
        ws = this._webSocketFactory ? this._webSocketFactory(targetUrl) : new WebSocket(targetUrl);
      } catch (err) {
        fail(err?.name === 'SecurityError' ? 'mixed-content SecurityError (use wss://)' : String(err?.message || err));
        return;
      }

      ws.onopen = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.ws = ws;
        this.activeWsUrl = targetUrl;
        this.transport = 'websocket';
        this.connected = true;
        this.isLocalOnly = false;
        this.rttMs = 1;
        this._emitStatus();
        this._startPingLoop();
        resolve(true);
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          this._handleMessage(msg);
        } catch (_) {}
      };

      ws.onerror = () => fail('unreachable or refused');
      ws.onclose = () => {
        if (!settled) {
          fail('closed before handshake');
          return;
        }
        if (this.ws === ws && this.transport === 'websocket') {
          this.connected = false;
          this._closeWebRTC();
          this._clearJoinTimers();
          this.onStatus({ connected: false, transport: 'Disconnected', transportTier: 'offline', isLocalOnly: false, rttMs: 0 });
        }
      };
    });
  }

  async _connectServerless() {
    if (!this.enableServerless) return false;
    if (!this.signaling) {
      this.signaling = new ServerlessSignalingClient({
        brokers: this._mqttBrokers,
        namespace: this._mqttNamespace,
        webSocketFactory: this._webSocketFactory,
        onSignal: (payload, meta) => this._handleServerlessSignal(payload, meta),
        onRoomsChange: (rooms) => this.onOpenRoomsUpdate(rooms),
        onStatusChange: (st) => {
          if (this.transport === 'serverless_p2p') {
            this.connected = Boolean(st?.connected);
            this._emitStatus({ connected: this.connected, activeBrokers: st?.activeBrokers || [] });
          }
        },
      });
    } else {
      this.signaling.onSignal = (payload, meta) => this._handleServerlessSignal(payload, meta);
      this.signaling.onRoomsChange = (rooms) => this.onOpenRoomsUpdate(rooms);
    }

    const res = await this.signaling.connect();
    if (!res?.connected) return false;

    this.transport = 'serverless_p2p';
    this.connected = true;
    this.isLocalOnly = false;
    this.rttMs = res.rttMs || 35;
    this._bindUnloadHandlers();
    this._startPingLoop();
    this._emitStatus({ activeBrokers: res.activeBrokers || [] });
    return true;
  }

  connect({ relayUrl = undefined, forceReconnect = false } = {}) {
    if (relayUrl !== undefined) this.setRelayUrl(relayUrl);
    const explicitRaw = getExplicitRelayUrl(this.relayUrl, this._location, this._storage);
    const explicitUrl = explicitRaw ? normalizeWsUrl(explicitRaw, this._location) : null;
    const isStatic = this.forceServerless || isStaticHostOrigin(this._location);
    const localHost = this._location?.host ? isLocalOrLanHost(this._location.hostname || this._location.host.split(':')[0]) : false;
    const autoProbeUrl = !explicitUrl && !isStatic && localHost
      ? `${this._location.protocol === 'https:' ? 'wss:' : 'ws:'}//${this._location.host}/ws`
      : null;

    const targetKey = explicitUrl || autoProbeUrl || 'serverless_p2p';

    if (!forceReconnect && this.connected) {
      if (this.transport === 'websocket' && this.ws?.readyState === 1 && (!explicitUrl || this.activeWsUrl === explicitUrl)) {
        return Promise.resolve('websocket');
      }
      if (this.transport === 'serverless_p2p' && !explicitUrl && this.signaling?.isConnected()) {
        return Promise.resolve('serverless_p2p');
      }
      if (this.transport === 'broadcast_p2p' && !explicitUrl && !autoProbeUrl && !this.enableServerless) {
        return Promise.resolve('broadcast_p2p');
      }
    }
    if (!forceReconnect && this._connectPromise && this._connectTargetKey === targetKey) {
      return this._connectPromise;
    }

    this._connectTargetKey = targetKey;
    const p = (async () => {
      try {
        // Tier 1A: Explicit custom relay URL
        if (explicitUrl) {
          const ok = await this._tryWebSocket(explicitUrl, this.wsConnectTimeoutMs, { isExplicit: true });
          if (ok) return 'websocket';
        }
        // Tier 1B: Fast auto-probe on localhost / LAN hosts (never on static GitHub Pages!)
        else if (autoProbeUrl) {
          const ok = await this._tryWebSocket(autoProbeUrl, this.wsAutoProbeTimeoutMs, { isExplicit: false });
          if (ok) return 'websocket';
        }

        // Tier 2: Zero-Backend Multi-Relay Internet P2P Signaling (default on GitHub Pages & static hosts!)
        const slOk = await this._connectServerless();
        if (slOk) return 'serverless_p2p';

        // Tier 4: Honest Local Same-PC Only fallback (ONLY when offline / every internet broker unreachable)
        this._initBroadcastFallback();
        return this.transport;
      } finally {
        if (this._connectPromise === p) {
          this._connectPromise = null;
          this._connectTargetKey = '';
        }
      }
    })();

    this._connectPromise = p;
    return p;
  }

  _initBroadcastFallback() {
    if (!this._broadcastChannelFactory && typeof BroadcastChannel === 'undefined') {
      this.transport = 'offline';
      this.connected = false;
      this.isLocalOnly = true;
      this._emitStatus({ connected: false });
      return;
    }
    if (!this.bc) {
      this.bc = this._broadcastChannelFactory
        ? this._broadcastChannelFactory('dbz_sparking_horizon_net_v1')
        : new BroadcastChannel('dbz_sparking_horizon_net_v1');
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
    this._bindUnloadHandlers();
    this.transport = 'broadcast_p2p';
    this.connected = true;
    this.isLocalOnly = true;
    this.rttMs = 1;
    this._emitStatus({ transport: 'Local Same-PC Only', transportTier: 'broadcast_p2p', isLocalOnly: true });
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

  _launchServerlessMatch() {
    if (this.localSlot !== 0 || !this.roomCode || !this.signaling?.isConnected()) return;
    this._waitingForPeer = false;
    this._matchActive = true;
    this._peerLeftSent = false;
    const t0 = this._localTeam?.length ? this._localTeam : [this._localFighterId || 'goku'];
    const t1 = this._remoteTeam?.length ? this._remoteTeam : [this._remoteFighterId || 'vegeta'];
    const ready = {
      type: 'MATCH_READY',
      roomCode: this.roomCode,
      mode: this.mode,
      raidBossId: this.raidBossId,
      bossSlot: this.mode === 'coop_raid' ? 2 : -1,
      zoneId: this._localZoneId || 'wasteland',
      teamSize: this._localTeamSize || 1,
      seed: Math.floor(1000 + Math.random() * 900000),
      fighters: [t0[0], t1[0]],
      teams: [t0, t1],
    };
    this._lastMatchPayload = ready;
    this.signaling.clearRoomDirectory(this.roomCode);
    this.signaling.publishSignal(this.roomCode, { ...ready, yourSlot: 1 }, { targetPeerId: this._guestPeerId });
    this._handleMessage({ ...ready, yourSlot: 0 });
  }

  _handleServerlessSignal(msg, meta = {}) {
    if (!msg || !msg.type) return;
    if (msg.roomCode && this.roomCode && normalizeRoomCode(msg.roomCode) !== this.roomCode) return;

    if (msg.type === 'JOIN_ROOM' && this.localSlot === 0 && this.roomCode) {
      const code = normalizeRoomCode(msg.roomCode || meta.roomCode);
      if (code !== this.roomCode) return;
      const senderId = meta.senderId || msg.peerId || '';
      if (this._guestPeerId && senderId && this._guestPeerId !== senderId) {
        this.signaling.publishSignal(this.roomCode, { type: 'ERROR', roomCode: this.roomCode, message: `Room ${this.roomCode} is full.` }, { targetPeerId: senderId });
        return;
      }
      // Idempotent reply if same guest retried while match already launched
      if (this._guestPeerId && senderId === this._guestPeerId && this._matchActive && this._lastMatchPayload) {
        this.signaling.publishSignal(this.roomCode, { ...this._lastMatchPayload, yourSlot: 1 }, { targetPeerId: senderId });
        return;
      }
      this._guestPeerId = senderId || 'guest';
      this._remoteJoined = true;
      this._remoteTeam = Array.isArray(msg.team) && msg.team.length ? msg.team.slice(0, this._localTeamSize) : [msg.fighterId || 'vegeta'];
      this._remoteFighterId = this._remoteTeam[0] || msg.fighterId || 'vegeta';
      this._remoteLobbyReady = Boolean(msg.ready);
      const lobbyState = this.getLobbyState();
      this.signaling.publishSignal(this.roomCode, { type: 'LOBBY_STATE', roomCode: this.roomCode, lobby: lobbyState }, { targetPeerId: this._guestPeerId });
      this.onLobbyUpdate(lobbyState);
      if (this._waitForReady) {
        this._initWebRTC(0);
        this.signaling.publishRoomDirectory({
          roomCode: this.roomCode,
          mode: this.mode,
          zoneId: this._localZoneId,
          raidBossId: this.raidBossId,
          hostFighter: this._localFighterId,
          teamSize: this._localTeamSize,
          players: 2,
          maxPlayers: 2,
        });
      } else {
        this._launchServerlessMatch();
      }
      return;
    }

    if (msg.type === 'LOBBY_STATE') {
      this._clearJoinTimers();
      this._remoteJoined = true;
      if (msg.lobby) {
        if (msg.lobby.mode) this.mode = resolveMode(msg.lobby.mode, msg.lobby.teamSize, msg.lobby.raidBossId);
        if (msg.lobby.zoneId) this._localZoneId = msg.lobby.zoneId;
        if (msg.lobby.raidBossId !== undefined) this.raidBossId = resolveRaidBoss(msg.lobby.raidBossId, this.mode);
        if (this.localSlot === 1 && msg.lobby.host) {
          this._remoteFighterId = msg.lobby.host.fighterId || this._remoteFighterId;
          this._remoteTeam = msg.lobby.host.team || [this._remoteFighterId];
          this._remoteLobbyReady = Boolean(msg.lobby.host.ready);
        }
      }
      this.onLobbyUpdate(this.getLobbyState());
      return;
    }

    if (msg.type === 'PLAYER_UPDATE') {
      if (msg.fighterId) this._remoteFighterId = msg.fighterId;
      if (Array.isArray(msg.team) && msg.team.length) this._remoteTeam = [...msg.team];
      if (this.localSlot === 1) {
        if (msg.zoneId) this._localZoneId = msg.zoneId;
        if (msg.mode) this.mode = resolveMode(msg.mode, msg.teamSize, msg.raidBossId);
        if (msg.raidBossId !== undefined) this.raidBossId = resolveRaidBoss(msg.raidBossId, this.mode);
      }
      this.onLobbyUpdate(this.getLobbyState());
      return;
    }

    if (msg.type === 'PLAYER_READY' || msg.type === 'LOBBY_READY') {
      this._remoteLobbyReady = msg.ready !== false;
      this.onLobbyUpdate(this.getLobbyState());
      if (this.localSlot === 0 && this._waitForReady && this._remoteJoined && this._localLobbyReady && this._remoteLobbyReady) {
        this._launchServerlessMatch();
      }
      return;
    }

    if (msg.type === 'CANCEL_ROOM') {
      this._clearJoinTimers();
      if (this._matchActive) {
        this._handleMessage({
          type: 'PEER_LEFT',
          roomCode: this.roomCode,
          mode: this.mode,
          raidBossId: this.raidBossId,
          departedSlot: msg.fromSlot ?? (1 - this.localSlot),
          backfillRole: this.mode === 'coop_raid' ? 'coop_ally' : 'pvp_rival',
          reason: 'canceled',
        });
      } else {
        this._remoteJoined = false;
        this._guestPeerId = null;
        this._remoteLobbyReady = false;
        this.onLobbyUpdate(this.getLobbyState());
      }
      return;
    }

    this._handleMessage(msg);
  }

  _initWebRTC(slot) {
    this._closeWebRTC();
    if (!this.enableWebRTC || (this.transport !== 'websocket' && this.transport !== 'serverless_p2p')) return;
    const rtc = new WebRTCDataTransport({
      iceServers: this.iceServers,
      peerConnectionFactory: this._peerConnectionFactory,
      sendSignal: (sig) => this._sendViaControl({ ...sig, roomCode: this.roomCode }),
      onMessage: (msg) => this._handleMessage(msg),
      onStateChange: (st) => {
        this.onWebRTCState(st);
        this._emitStatus({ dualChannelWebRTC: Boolean(st?.dualChannel) });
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

  _clearJoinTimers() {
    if (this._joinTimeoutTimer) {
      clearTimeout(this._joinTimeoutTimer);
      this._joinTimeoutTimer = null;
    }
    if (this._joinRetryTimer) {
      clearTimeout(this._joinRetryTimer);
      this._joinRetryTimer = null;
    }
  }

  _startPingLoop() {
    if (this._pingTimer) clearInterval(this._pingTimer);
    this._pingTimer = setInterval(() => {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (this.rtc?.isOpen()) {
        this.rtc.sendControl({ type: 'PING', clientTime: now });
      } else if (this.ws && this.ws.readyState === 1) {
        this._sendViaControl({ type: 'PING', clientTime: now });
      } else if (this.transport === 'serverless_p2p' && this.roomCode && this._matchActive) {
        this._sendViaControl({ type: 'PING', clientTime: now, roomCode: this.roomCode });
      }
    }, 2500);
  }

  _tryCompletePeerRematch() {
    if (this.localSlot !== 0 || !this._localRematchReady || !this._remoteRematchReady) return;
    if (this.ws && this.ws.readyState === 1) return; // WS server coordinates seed authoritatively
    const base = this._lastMatchPayload || {
      roomCode: this.roomCode,
      mode: this.mode,
      raidBossId: this.raidBossId,
      bossSlot: this.mode === 'coop_raid' ? 2 : -1,
      zoneId: this._localZoneId || 'wasteland',
      teamSize: this._localTeamSize || 1,
      fighters: [this._localFighterId || 'goku', this._remoteFighterId || 'vegeta'],
      teams: [this._localTeam || ['goku'], this._remoteTeam || ['vegeta']],
    };
    const nextSeed = Math.floor(1000 + Math.random() * 900000);
    const rematchStart = { ...base, type: 'REMATCH_START', seed: nextSeed };
    this._localRematchReady = false;
    this._remoteRematchReady = false;
    if (this.rtc?.isOpen()) this.rtc.sendControl({ ...rematchStart, yourSlot: 1 });
    else if (this.transport === 'serverless_p2p' && this.signaling?.isConnected()) {
      this.signaling.publishSignal(this.roomCode, { ...rematchStart, yourSlot: 1 }, { targetPeerId: this._guestPeerId });
    } else if (this.bc) this.bc.postMessage({ ...rematchStart, yourSlot: 1 });
    this._handleMessage({ ...rematchStart, yourSlot: 0 });
  }

  _handleMessage(msg) {
    if (!msg || !msg.type) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    switch (msg.type) {
      case 'PING':
        if (this.rtc?.isOpen()) this.rtc.sendControl({ type: 'PONG', clientTime: msg.clientTime });
        else if (this.transport === 'serverless_p2p' && this.roomCode) {
          this._sendViaControl({ type: 'PONG', clientTime: msg.clientTime, roomCode: this.roomCode });
        }
        break;
      case 'PONG':
        this.rttMs = Math.max(1, Math.round(now - (msg.clientTime || now)));
        if (this._rollbackRef?.updateRtt) this._rollbackRef.updateRtt(this.rttMs);
        // Preserve waiting: this._waitingForPeer so periodic PONG never wipes WAITING · Z-XXXX!
        this._emitStatus({ connected: true, rttMs: this.rttMs, waiting: this._waitingForPeer });
        break;
      case 'ROOM_CREATED':
        this._clearJoinTimers();
        this.roomCode = msg.roomCode;
        this.localSlot = msg.slot ?? 0;
        this.mode = resolveMode(msg.mode, msg.teamSize, msg.raidBossId);
        this.raidBossId = resolveRaidBoss(msg.raidBossId, this.mode);
        this.bossSlot = this.mode === 'coop_raid' ? 2 : -1;
        this._localZoneId = msg.zoneId || this._localZoneId;
        this._waitingForPeer = true;
        this._matchActive = false;
        this._remoteJoined = false;
        this._localLobbyReady = false;
        this._remoteLobbyReady = false;
        this._localRematchReady = false;
        this._remoteRematchReady = false;
        this._emitStatus({ connected: true, waiting: true });
        this.onLobbyUpdate(this.getLobbyState());
        break;
      case 'MATCH_READY':
      case 'REMATCH_START':
        this._clearJoinTimers();
        this._waitingForPeer = false;
        this._matchActive = true;
        this._remoteJoined = true;
        this._peerLeftSent = false;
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
        if (Array.isArray(msg.fighters) && msg.fighters.length >= 2) {
          this._remoteFighterId = msg.fighters[1 - this.localSlot] || this._remoteFighterId;
        }
        if (Array.isArray(msg.teams) && msg.teams.length >= 2) {
          this._remoteTeam = msg.teams[1 - this.localSlot] || [this._remoteFighterId];
        }
        this._lastMatchPayload = { ...msg };
        if (msg.type === 'MATCH_READY' && (!this.rtc || this.rtc.state === 'closed' || this.rtc.state === 'fallback')) {
          this._initWebRTC(this.localSlot);
        }
        this._emitStatus({ connected: true, waiting: false });
        this.onLobbyUpdate(this.getLobbyState());
        if (msg.type === 'REMATCH_START') this.onRematchStart(msg);
        this.onMatchReady(msg);
        break;
      case 'LOBBY_READY':
      case 'FIGHTER_UPDATED':
      case 'ZONE_UPDATED':
      case 'MODE_UPDATED':
        if (msg.type === 'LOBBY_READY' && msg.fromSlot !== undefined && msg.fromSlot !== this.localSlot) {
          this._remoteLobbyReady = msg.ready !== false;
        } else if (msg.type === 'FIGHTER_UPDATED' && msg.slot !== this.localSlot) {
          this._remoteFighterId = msg.fighterId || this._remoteFighterId;
          if (Array.isArray(msg.team)) this._remoteTeam = [...msg.team];
        } else if (msg.type === 'ZONE_UPDATED' && msg.zoneId) {
          this._localZoneId = msg.zoneId;
        } else if (msg.type === 'MODE_UPDATED') {
          if (msg.mode) this.mode = resolveMode(msg.mode, msg.teamSize, msg.raidBossId);
          this.raidBossId = resolveRaidBoss(msg.raidBossId, this.mode);
        }
        this.onLobbyUpdate(this.getLobbyState());
        break;
      case 'ROOM_CANCELED':
        this._clearJoinTimers();
        if (msg.fromSlot === this.localSlot) {
          this._waitingForPeer = false;
          this.roomCode = null;
          this._emitStatus({ waiting: false, roomCode: null });
        }
        this.onLobbyUpdate(this.getLobbyState());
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
        this._matchActive = false;
        this._remoteJoined = false;
        this._guestPeerId = null;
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
        this._clearJoinTimers();
        this.onError(msg.message || 'Multiplayer error');
        break;
    }
  }

  _sendViaControl(obj) {
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify(obj));
      return true;
    }
    if (this.transport === 'serverless_p2p' && this.signaling?.isConnected()) {
      const code = obj.roomCode || this.roomCode;
      if (!code) return false;
      return this.signaling.publishSignal(code, { ...obj, roomCode: code, fromSlot: obj.fromSlot ?? this.localSlot });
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
    { team = null, teamSize = 1, mode = null, raidBossId = null, ringOutEnabled = false, waitForReady = false } = {}
  ) {
    this._clearJoinTimers();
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
    this._waitForReady = Boolean(waitForReady);
    this._guestPeerId = null;
    this._remoteJoined = false;
    this._localLobbyReady = false;
    this._remoteLobbyReady = false;
    this._matchActive = false;
    this._peerLeftSent = false;

    if (this.transport === 'serverless_p2p' && this.signaling?.isConnected()) {
      if (this.roomCode) {
        this.signaling.clearRoomDirectory(this.roomCode);
        this.signaling.unsubscribeRoom(this.roomCode);
      }
      const code = `Z-${Math.floor(1000 + Math.random() * 9000)}`;
      this.roomCode = code;
      this.localSlot = 0;
      this._waitingForPeer = true;
      this.signaling.subscribeRoom(code);
      this.signaling.publishRoomDirectory({
        roomCode: code,
        mode: this.mode,
        zoneId: this._localZoneId,
        raidBossId: this.raidBossId,
        hostFighter: this._localFighterId,
        teamSize: this._localTeamSize,
        players: 1,
        maxPlayers: 2,
      });
      this._emitStatus({ connected: true, waiting: true });
      this.onLobbyUpdate(this.getLobbyState());
      return;
    }

    if (this.transport === 'broadcast_p2p') {
      this.roomCode = `Z-${Math.floor(1000 + Math.random() * 9000)}`;
      this.localSlot = 0;
      this._waitingForPeer = true;
      this._emitStatus({
        connected: true,
        transport: 'Local Same-PC Only',
        transportTier: 'broadcast_p2p',
        isLocalOnly: true,
        waiting: true,
      });
      this.onLobbyUpdate(this.getLobbyState());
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
    this._clearJoinTimers();
    const resolvedMode = resolveMode(mode, teamSize, raidBossId, team);
    const resolvedSize = resolvedMode === 'pvp_3v3' ? 3 : 1;
    this._localFighterId = fighterId;
    this._localTeamSize = resolvedSize;
    this._localTeam = Array.isArray(team) && team.length ? team.slice(0, resolvedSize) : [fighterId];
    if (mode) this.mode = resolvedMode;
    if (raidBossId) this.raidBossId = resolveRaidBoss(raidBossId, this.mode);
    this._peerLeftSent = false;

    const code = normalizeRoomCode(roomCode);
    if (!code) {
      this.onError('Enter a valid room code (e.g. Z-1234).');
      return;
    }

    const startJoinTimeout = () => {
      this._joinTimeoutTimer = setTimeout(() => {
        this._joinTimeoutTimer = null;
        if (this._joinRetryTimer) { clearTimeout(this._joinRetryTimer); this._joinRetryTimer = null; }
        if (this.transport === 'serverless_p2p' && this.signaling && this.roomCode === code && !this._matchActive && !this._remoteJoined) {
          this.signaling.unsubscribeRoom(code);
          this.roomCode = null;
        }
        this.onError(`Room ${code} not found or expired — create a room or pick one from Open Rooms.`);
      }, this.joinTimeoutMs);
    };

    if (this.transport === 'serverless_p2p' && this.signaling?.isConnected()) {
      if (this.roomCode && this.roomCode !== code) this.signaling.unsubscribeRoom(this.roomCode);
      this.roomCode = code;
      this.localSlot = 1;
      this._waitingForPeer = false;
      this._remoteJoined = false;
      this._matchActive = false;
      this.signaling.subscribeRoom(code);
      const joinPayload = {
        type: 'JOIN_ROOM',
        roomCode: code,
        fighterId,
        team: this._localTeam,
        teamSize: this._localTeamSize,
        mode: this.mode,
        raidBossId: this.raidBossId,
        peerId: this.signaling.peerId,
      };
      this.signaling.publishSignal(code, joinPayload);
      // One idempotent retry in case MQTT subscription was still propagating across brokers
      this._joinRetryTimer = setTimeout(() => {
        this._joinRetryTimer = null;
        if (this.roomCode === code && !this._matchActive && !this._remoteJoined && this.signaling?.isConnected()) {
          this.signaling.publishSignal(code, joinPayload);
        }
      }, 1100);
      startJoinTimeout();
      return;
    }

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
    startJoinTimeout();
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

    if (this.transport === 'serverless_p2p' && this.signaling?.isConnected()) {
      const rooms = this.signaling.getOpenRooms().filter((r) => r.hostId !== this.signaling.peerId);
      const match =
        (resolvedMode === 'coop_raid' && resolvedBoss && rooms.find((r) => r.mode === 'coop_raid' && r.raidBossId === resolvedBoss)) ||
        rooms.find((r) => r.mode === resolvedMode) ||
        (!mode && !raidBossId && rooms[0]) ||
        null;
      if (match) {
        this.joinRoom(match.code || match.roomCode, fighterId, {
          team: this._localTeam,
          teamSize: this._localTeamSize,
          mode: match.mode,
          raidBossId: match.raidBossId,
        });
      } else {
        this.createRoom(zoneId, fighterId, {
          team: this._localTeam,
          teamSize: this._localTeamSize,
          mode: this.mode,
          raidBossId: this.raidBossId,
        });
      }
      return;
    }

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

  /** Cancels or leaves the current waiting/active room cleanly without dropping signaling. */
  cancelRoom() {
    this._clearJoinTimers();
    const prevCode = this.roomCode;
    this._closeWebRTC();
    if (prevCode) {
      if (this.transport === 'websocket' && this.ws?.readyState === 1) {
        this._sendViaControl({ type: 'CANCEL_ROOM', roomCode: prevCode });
      } else if (this.transport === 'serverless_p2p' && this.signaling?.isConnected()) {
        if (this.localSlot === 0) this.signaling.clearRoomDirectory(prevCode);
        this.signaling.publishSignal(prevCode, { type: 'CANCEL_ROOM', roomCode: prevCode, fromSlot: this.localSlot });
        this.signaling.unsubscribeRoom(prevCode);
      } else if (this.bc && this._matchActive) {
        this.bc.postMessage({ type: 'BC_PEER_LEFT', roomCode: prevCode, fromSlot: this.localSlot, mode: this.mode, raidBossId: this.raidBossId });
      }
    }
    this.roomCode = null;
    this._waitingForPeer = false;
    this._matchActive = false;
    this._remoteJoined = false;
    this._guestPeerId = null;
    this._localLobbyReady = false;
    this._remoteLobbyReady = false;
    this._localRematchReady = false;
    this._remoteRematchReady = false;
    this._emitStatus({ roomCode: null, waiting: false });
    this.onLobbyUpdate(this.getLobbyState());
  }

  /** Syncs fighter, zone, mode, raidBossId, or team changes inside an open waiting room. */
  sendLobbyUpdate({ fighterId, zoneId, mode, raidBossId, team } = {}) {
    if (mode !== undefined) {
      this.mode = resolveMode(mode, this._localTeamSize, raidBossId ?? this.raidBossId, team);
      this._localTeamSize = this.mode === 'pvp_3v3' ? 3 : 1;
      this.bossSlot = this.mode === 'coop_raid' ? 2 : -1;
    }
    if (raidBossId !== undefined || this.mode === 'coop_raid') {
      this.raidBossId = resolveRaidBoss(raidBossId ?? this.raidBossId, this.mode);
    }
    if (zoneId) this._localZoneId = zoneId;
    if (fighterId) this._localFighterId = fighterId;
    if (Array.isArray(team) && team.length) {
      this._localTeam = team.slice(0, this._localTeamSize);
      this._localFighterId = this._localTeam[0] || this._localFighterId;
    } else if (fighterId) {
      this._localTeam = [fighterId];
    }

    if (this.transport === 'websocket' && this.ws?.readyState === 1 && this.roomCode) {
      if (fighterId || team) this._sendViaControl({ type: 'SELECT_FIGHTER', fighterId: this._localFighterId, team: this._localTeam });
      if (zoneId) this._sendViaControl({ type: 'SELECT_ZONE', zoneId: this._localZoneId });
      if (mode !== undefined || raidBossId !== undefined) {
        this._sendViaControl({ type: 'SELECT_MODE', mode: this.mode, raidBossId: this.raidBossId });
      }
    } else if (this.transport === 'serverless_p2p' && this.signaling?.isConnected() && this.roomCode) {
      if (this.localSlot === 0 && this._waitingForPeer) {
        this.signaling.publishRoomDirectory({
          roomCode: this.roomCode,
          mode: this.mode,
          zoneId: this._localZoneId,
          raidBossId: this.raidBossId,
          hostFighter: this._localFighterId,
          teamSize: this._localTeamSize,
          players: this._remoteJoined ? 2 : 1,
          maxPlayers: 2,
        });
      }
      this.signaling.publishSignal(this.roomCode, {
        type: 'PLAYER_UPDATE',
        roomCode: this.roomCode,
        fromSlot: this.localSlot,
        fighterId: this._localFighterId,
        team: this._localTeam,
        zoneId: this._localZoneId,
        mode: this.mode,
        raidBossId: this.raidBossId,
      });
    }
    this.onLobbyUpdate(this.getLobbyState());
  }

  /** Toggles local Waiting Room ready state and notifies peer/server. */
  sendLobbyReady(ready = true) {
    this._localLobbyReady = Boolean(ready);
    if (!this.roomCode) return false;
    if (this.transport === 'websocket' && this.ws?.readyState === 1) {
      this._sendViaControl({ type: 'LOBBY_READY', roomCode: this.roomCode, ready: this._localLobbyReady, fromSlot: this.localSlot });
    } else if (this.transport === 'serverless_p2p' && this.signaling?.isConnected()) {
      this.signaling.publishSignal(this.roomCode, {
        type: 'PLAYER_READY',
        roomCode: this.roomCode,
        ready: this._localLobbyReady,
        fromSlot: this.localSlot,
      });
      if (this.localSlot === 0 && this._waitForReady && this._remoteJoined && this._localLobbyReady && this._remoteLobbyReady) {
        this._launchServerlessMatch();
      }
    }
    this.onLobbyUpdate(this.getLobbyState());
    return true;
  }

  /** Instant Rematch signaling across WebSocket, WebRTC `'dbz-ctrl'`, Serverless MQTT-WSS, and `BroadcastChannel`. */
  sendRematchReady() {
    if (!this.roomCode) return false;
    this._localRematchReady = true;
    const payload = { type: 'REMATCH_READY', roomCode: this.roomCode, fromSlot: this.localSlot };
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify(payload));
      return true;
    }
    if (this.rtc?.isOpen()) {
      this.rtc.sendControl(payload);
      this._tryCompletePeerRematch();
      return true;
    }
    if (this.transport === 'serverless_p2p' && this.signaling?.isConnected()) {
      this.signaling.publishSignal(this.roomCode, payload, { targetPeerId: this._guestPeerId });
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
    if (!this.connected && this.enableServerless && (this.forceServerless || isStaticHostOrigin(this._location))) {
      await this.connect();
    }
    if (this.transport === 'serverless_p2p' && this.signaling?.isConnected()) {
      return this.signaling.getOpenRooms();
    }
    if (this.transport === 'broadcast_p2p' || typeof fetch === 'undefined') return [];
    try {
      const apiUrl = deriveRoomsApiUrl(this.activeWsUrl || resolveRelayWsUrl(this.relayUrl, this._location, this._storage), this._location);
      const res = await fetch(apiUrl, { cache: 'no-store' });
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data.rooms) ? data.rooms : [];
    } catch (_) {
      return [];
    }
  }

  /** Sends 60 Hz rollback input tick + redundant 5-tick bundle over unreliable WebRTC `'dbz-inputs'` (fallback WS/MQTT/BC). */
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

  /** Sends 30-tick FNV-1a checksum over reliable WebRTC `'dbz-ctrl'` (fallback WS/MQTT/BC). */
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
    this._clearJoinTimers();
    if (this._pingTimer) {
      clearInterval(this._pingTimer);
      this._pingTimer = null;
    }
    if (notifyPeer && this.roomCode && !this._peerLeftSent) {
      this._peerLeftSent = true;
      const leftPayload = {
        type: 'PEER_LEFT',
        roomCode: this.roomCode,
        fromSlot: this.localSlot,
        departedSlot: this.localSlot,
        mode: this.mode,
        raidBossId: this.raidBossId,
        backfillRole: this.mode === 'coop_raid' ? 'coop_ally' : 'pvp_rival',
        reason: 'disconnect',
      };
      if (this.rtc?.isOpen()) this.rtc.sendControl(leftPayload);
      if (this.transport === 'serverless_p2p' && this.signaling?.isConnected()) {
        if (this.localSlot === 0) this.signaling.clearRoomDirectory(this.roomCode);
        this.signaling.publishSignal(this.roomCode, leftPayload);
      } else if (this.bc) {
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
    }
    this._closeWebRTC();
    if (this.signaling) {
      this.signaling.disconnect({ clearHosted: true });
    }
    if (this.ws) {
      try { this.ws.close(); } catch (_) {}
      this.ws = null;
    }
    if (this.bc) {
      try { this.bc.close(); } catch (_) {}
      this.bc = null;
    }
    this.connected = false;
    this.isLocalOnly = false;
    this._waitingForPeer = false;
    this._matchActive = false;
    this._remoteJoined = false;
    this._guestPeerId = null;
    this._localLobbyReady = false;
    this._remoteLobbyReady = false;
    this._localRematchReady = false;
    this._remoteRematchReady = false;
    this._recentLocalInputs = [];
    this._receivedInputTicks.clear();
    this.roomCode = null;
    this.transport = 'offline';
  }
}
