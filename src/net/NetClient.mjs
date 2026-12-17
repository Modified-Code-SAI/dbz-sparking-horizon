/**
 * Resilient 3-Tier Online Multiplayer Client Transport:
 *  1. Primary: Native WebSocket (`ws://<host>/ws`) for real multi-device / WAN / LAN rooms
 *  2. Fallback: Same-origin `BroadcastChannel('dbz_sparking_horizon_net_v1')` for instant dual-tab
 *     multiplayer even when served on static hosting (e.g. GitHub Pages)
 *  3. Tracks live `RTT ms`, room code (`Z-XXXX`), local slot (`0` or `1`), and remote input buffer.
 */

export class NetClient {
  constructor({ onStatus = () => {}, onMatchReady = () => {}, onRemoteInput = () => {}, onSnapshot = () => {}, onPeerLeft = () => {}, onRematchRequested = () => {}, onError = () => {} } = {}) {
    this.onStatus = onStatus;
    this.onMatchReady = onMatchReady;
    this.onRemoteInput = onRemoteInput;
    this.onSnapshot = onSnapshot;
    this.onPeerLeft = onPeerLeft;
    this.onRematchRequested = onRematchRequested;
    this.onError = onError;

    this.ws = null;
    this.bc = null;
    this.transport = 'offline';
    this.connected = false;
    this.roomCode = null;
    this.localSlot = 0;
    this.rttMs = 0;
    this._pingTimer = null;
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
          zoneId: msg.zoneId || 'wasteland',
          seed: 4201,
          fighters: [this._localFighterId || 'goku', msg.fighterId || 'vegeta'],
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
        this.onStatus({ connected: true, transport: 'WebSocket Online', rttMs: this.rttMs, roomCode: this.roomCode });
        break;
      case 'ROOM_CREATED':
        this.roomCode = msg.roomCode;
        this.localSlot = msg.slot ?? 0;
        this.onStatus({ connected: true, transport: 'WebSocket Online', rttMs: this.rttMs, roomCode: this.roomCode, waiting: true });
        break;
      case 'MATCH_READY':
      case 'REMATCH_START':
        this.roomCode = msg.roomCode;
        this.localSlot = msg.yourSlot ?? this.localSlot;
        this.onMatchReady(msg);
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
        this.onPeerLeft(msg);
        break;
      case 'ERROR':
        this.onError(msg.message || 'Multiplayer error');
        break;
    }
  }

  send(obj) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(obj));
    } else if (this.bc) {
      this.bc.postMessage(obj);
    }
  }

  createRoom(zoneId = 'wasteland', fighterId = 'goku') {
    this._localFighterId = fighterId;
    if (this.transport === 'broadcast_p2p') {
      this.roomCode = `Z-${Math.floor(1000 + Math.random() * 9000)}`;
      this.localSlot = 0;
      this.onStatus({ connected: true, transport: 'Local Tab P2P', rttMs: 1, roomCode: this.roomCode, waiting: true });
      return;
    }
    this.send({ type: 'CREATE_ROOM', zoneId, fighterId });
  }

  joinRoom(roomCode, fighterId = 'vegeta') {
    this._localFighterId = fighterId;
    const code = String(roomCode || '').trim().toUpperCase();
    if (this.transport === 'broadcast_p2p') {
      this.roomCode = code;
      this.localSlot = 1;
      this.bc.postMessage({ type: 'BC_JOIN_ROOM', roomCode: code, fighterId });
      return;
    }
    this.send({ type: 'JOIN_ROOM', roomCode: code, fighterId });
  }

  quickMatch(zoneId = 'wasteland', fighterId = 'goku') {
    this._localFighterId = fighterId;
    this.send({ type: 'QUICK_MATCH', zoneId, fighterId });
  }

  requestRematch() {
    this.send({ type: 'REMATCH_REQUEST', roomCode: this.roomCode });
  }

  async fetchOpenRooms() {
    if (typeof fetch === 'undefined') return [];
    try {
      const res = await fetch('/api/rooms', { cache: 'no-store' });
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data.rooms) ? data.rooms : [];
    } catch (_) {
      return [];
    }
  }

  sendInputTick(tick, input) {
    this.send({ type: 'INPUT_TICK', tick, input });
  }

  sendSnapshot(snapshot) {
    this.send({ type: 'STATE_SNAPSHOT', snapshot });
  }
}
