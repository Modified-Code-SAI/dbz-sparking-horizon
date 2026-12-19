/**
 * Resilient Dual-Channel WebRTC DataChannel P2P Transport (v18.0).
 * Opens two DataChannels over a single RTCPeerConnection:
 *  - `'dbz-inputs'` (`{ ordered: false, maxRetransmits: 0 }`) for zero-jitter 60 Hz rollback inputs
 *  - `'dbz-ctrl'`   (`{ ordered: true }`) for handshake, 30-tick FNV-1a checksums, RTT ping/pong & Rematch
 * Includes redundant public STUN servers, configurable TURN (`iceServers` / `?turn=` / presets),
 * and automatic ICE-restart retry on transient `'disconnected'` state before failing over to relay.
 */

export const RTC_INPUT_CHANNEL_LABEL = 'dbz-inputs';
export const RTC_CONTROL_CHANNEL_LABEL = 'dbz-ctrl';

const CONTROL_MESSAGE_TYPES = new Set([
  'PING', 'PONG', 'CHECKSUM_SYNC', 'REMATCH_READY', 'REMATCH_REQUEST',
  'REMATCH_REQUESTED', 'REMATCH_START', 'STATE_SNAPSHOT', 'ROOM_SYNC',
  'HANDSHAKE', 'PEER_LEFT', 'COOP_SYNC', 'LOBBY_STATE', 'PLAYER_UPDATE', 'PLAYER_READY',
]);

export const DEFAULT_ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.relay.metered.ca:80' },
];

export function createTurnIceServerPreset({ urls, username = '', credential = '' } = {}) {
  if (!urls || (typeof urls !== 'string' && !Array.isArray(urls))) return null;
  const entry = { urls };
  if (username) entry.username = String(username);
  if (credential) entry.credential = String(credential);
  return entry;
}

export function parseTurnServerSpec(raw, { username = '', credential = '' } = {}) {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.filter((s) => s && (typeof s.urls === 'string' || Array.isArray(s.urls))).map((s) => ({ ...s }));
  }
  if (typeof raw === 'object' && (typeof raw.urls === 'string' || Array.isArray(raw.urls))) {
    return [{ ...raw }];
  }
  const str = String(raw).trim();
  if (!str) return [];
  if (str.startsWith('[') || str.startsWith('{')) {
    try {
      return parseTurnServerSpec(JSON.parse(str));
    } catch (_) {}
  }
  const out = [];
  for (const part of str.split(',').map((s) => s.trim()).filter(Boolean)) {
    const m = part.match(/^(turns?:)\/\/?([^:@]+):([^@]+)@(.+)$/i) || part.match(/^(turns?:)([^:@]+):([^@]+)@(.+)$/i);
    if (m) {
      out.push({ urls: `${m[1].toLowerCase()}${m[4]}`, username: decodeURIComponent(m[2]), credential: decodeURIComponent(m[3]) });
    } else {
      const entry = { urls: part };
      if (username) entry.username = String(username);
      if (credential) entry.credential = String(credential);
      out.push(entry);
    }
  }
  return out;
}

export function buildIceServers(
  customServers = null,
  { loc = typeof window !== 'undefined' ? window.location : null, turn = null } = {}
) {
  const explicit = parseTurnServerSpec(customServers);
  const list = explicit.length > 0 ? explicit : DEFAULT_ICE_SERVERS.map((s) => ({ ...s }));

  if (turn) {
    for (const s of parseTurnServerSpec(turn)) list.push(s);
  }
  if (loc?.search) {
    try {
      const params = new URLSearchParams(loc.search);
      const turnParam = String(params.get('turn') || '').trim();
      if (turnParam) {
        const turnUser = String(params.get('turnUser') || '').trim();
        const turnCred = String(params.get('turnCred') || params.get('turnPass') || '').trim();
        for (const s of parseTurnServerSpec(turnParam, { username: turnUser, credential: turnCred })) {
          list.push(s);
        }
      }
    } catch (_) {}
  }
  return list;
}

export class WebRTCDataTransport {
  constructor({
    iceServers = null,
    turnServer = null,
    sendSignal = () => {},
    onMessage = () => {},
    onStateChange = () => {},
    connectTimeoutMs = 5500,
    iceRestartDelayMs = 1500,
    iceRecoveryTimeoutMs = 4500,
    maxIceRestarts = 1,
    peerConnectionFactory = null,
  } = {}) {
    this.iceServers = buildIceServers(iceServers, { turn: turnServer });
    this.sendSignal = sendSignal;
    this.onMessage = onMessage;
    this.onStateChange = onStateChange;
    this.connectTimeoutMs = connectTimeoutMs;
    this.iceRestartDelayMs = Math.max(50, Number(iceRestartDelayMs) || 1500);
    this.iceRecoveryTimeoutMs = Math.max(100, Number(iceRecoveryTimeoutMs) || 4500);
    this.maxIceRestarts = Math.max(0, Number(maxIceRestarts ?? 1));
    this.peerConnectionFactory = peerConnectionFactory;

    this.pc = null;
    this.inputChannel = null;
    this.controlChannel = null;
    this.channel = null; // Backwards-compatible primary channel alias
    this.role = null; // 'offerer' | 'answerer'
    this.state = 'idle'; // idle | connecting | open | reconnecting | fallback | closed | unsupported
    this._pendingIce = [];
    this._remoteDescSet = false;
    this._timeoutTimer = null;
    this._iceRetryTimer = null;
    this._iceRecoveryTimer = null;
    this._iceRestartAttempts = 0;
    this.iceRestartCount = 0;
    this._lastDualFlag = false;
  }

  isSupported() {
    if (typeof this.peerConnectionFactory === 'function') return true;
    return typeof RTCPeerConnection !== 'undefined';
  }

  isInputChannelOpen() {
    return Boolean(this.inputChannel && this.inputChannel.readyState === 'open');
  }

  isControlChannelOpen() {
    return Boolean(this.controlChannel && this.controlChannel.readyState === 'open');
  }

  isDualChannelOpen() {
    return this.isInputChannelOpen() && this.isControlChannelOpen();
  }

  isOpen() {
    return this.isInputChannelOpen() || this.isControlChannelOpen();
  }

  getChannelStatus() {
    const inputOpen = this.isInputChannelOpen();
    const controlOpen = this.isControlChannelOpen();
    return {
      open: inputOpen || controlOpen,
      dualChannel: inputOpen && controlOpen,
      inputOpen,
      controlOpen,
      inputLabel: this.inputChannel?.label || RTC_INPUT_CHANNEL_LABEL,
      controlLabel: this.controlChannel?.label || RTC_CONTROL_CHANNEL_LABEL,
      iceRestartCount: this.iceRestartCount,
    };
  }

  _setState(next, detail = '', { forceNotify = false } = {}) {
    const dualNow = this.isDualChannelOpen();
    if (!forceNotify && this.state === next && dualNow === this._lastDualFlag) return;
    this.state = next;
    this._lastDualFlag = dualNow;
    try {
      this.onStateChange({
        state: next,
        detail,
        open: this.isOpen(),
        dualChannel: dualNow,
        inputOpen: this.isInputChannelOpen(),
        controlOpen: this.isControlChannelOpen(),
      });
    } catch (_) {}
  }

  _createPeerConnection() {
    this.close({ silent: true });
    if (!this.isSupported()) {
      this._setState('unsupported', 'RTCPeerConnection unavailable');
      return null;
    }

    const config = { iceServers: this.iceServers };
    const pc = typeof this.peerConnectionFactory === 'function'
      ? this.peerConnectionFactory(config)
      : new RTCPeerConnection(config);

    this.pc = pc;
    this._pendingIce = [];
    this._remoteDescSet = false;
    this._setState('connecting', 'Negotiating dual-channel WebRTC DataChannels');

    pc.onicecandidate = (ev) => {
      if (ev?.candidate) {
        const cand = typeof ev.candidate.toJSON === 'function' ? ev.candidate.toJSON() : ev.candidate;
        this.sendSignal({ type: 'RTC_ICE', candidate: cand });
      }
    };

    pc.onconnectionstatechange = () => {
      const cs = pc.connectionState;
      if (cs === 'connected') {
        this._clearIceTimers();
        this._iceRestartAttempts = 0;
        if (this.isOpen()) this._setState('open', 'WebRTC P2P connection restored', { forceNotify: true });
      } else if (cs === 'disconnected') {
        this._scheduleIceRestart('PeerConnection disconnected — attempting ICE recovery');
      } else if (cs === 'failed') {
        if (this._iceRestartAttempts < this.maxIceRestarts && this.role === 'offerer' && this.state !== 'closed') {
          this._triggerIceRestartNow('PeerConnection failed — retrying with ICE restart');
        } else {
          this._clearTimeout();
          this._clearIceTimers();
          if (this.state !== 'closed') this._setState('fallback', `PeerConnection ${cs}`);
        }
      } else if (cs === 'closed') {
        this._clearTimeout();
        this._clearIceTimers();
        if (this.state !== 'closed') this._setState('fallback', 'PeerConnection closed');
      }
    };

    pc.oniceconnectionstatechange = () => {
      const ics = pc.iceConnectionState;
      if (ics === 'connected' || ics === 'completed') {
        this._clearIceTimers();
        this._iceRestartAttempts = 0;
        if (this.isOpen()) this._setState('open', 'WebRTC ICE connected', { forceNotify: true });
      } else if (ics === 'disconnected') {
        this._scheduleIceRestart('ICE transiently disconnected — waiting/restarting');
      } else if (ics === 'failed') {
        if (this._iceRestartAttempts < this.maxIceRestarts && this.role === 'offerer' && this.state !== 'closed') {
          this._triggerIceRestartNow('ICE failed — retrying with ICE restart');
        } else {
          this._clearTimeout();
          this._clearIceTimers();
          if (this.state !== 'closed') this._setState('fallback', 'ICE negotiation failed');
        }
      }
    };

    this._clearTimeout();
    if (this.connectTimeoutMs > 0) {
      this._timeoutTimer = setTimeout(() => {
        if (!this.isOpen() && this.state === 'connecting') {
          this._setState('fallback', 'WebRTC handshake timed out — using relay');
        }
      }, this.connectTimeoutMs);
    }

    return pc;
  }

  _clearTimeout() {
    if (this._timeoutTimer) {
      clearTimeout(this._timeoutTimer);
      this._timeoutTimer = null;
    }
  }

  _clearIceTimers() {
    if (this._iceRetryTimer) {
      clearTimeout(this._iceRetryTimer);
      this._iceRetryTimer = null;
    }
    if (this._iceRecoveryTimer) {
      clearTimeout(this._iceRecoveryTimer);
      this._iceRecoveryTimer = null;
    }
  }

  _scheduleIceRestart(reason) {
    if (this.state === 'closed' || this.state === 'fallback' || this._iceRetryTimer || this._iceRecoveryTimer) return;
    this._setState('reconnecting', reason);
    this._iceRetryTimer = setTimeout(() => {
      this._iceRetryTimer = null;
      if (!this.pc || this.state === 'closed') return;
      const cs = this.pc.connectionState;
      const ics = this.pc.iceConnectionState;
      const stillDegraded = cs === 'disconnected' || cs === 'failed' || ics === 'disconnected' || ics === 'failed';
      if (!stillDegraded && (cs === 'connected' || ics === 'connected' || ics === 'completed')) {
        this._iceRestartAttempts = 0;
        if (this.isOpen()) this._setState('open', 'WebRTC connection self-recovered');
        return;
      }
      if (this._iceRestartAttempts < this.maxIceRestarts && this.role === 'offerer') {
        this._triggerIceRestartNow(reason);
      } else {
        this._startIceRecoveryDeadline('Waiting for remote ICE restart');
      }
    }, this.iceRestartDelayMs);
  }

  async _triggerIceRestartNow(reason) {
    if (!this.pc || this.state === 'closed') return false;
    this._clearIceTimers();
    this._iceRestartAttempts++;
    this.iceRestartCount++;
    this._setState('reconnecting', reason);
    this._startIceRecoveryDeadline('ICE restart timed out — falling back to relay');
    try {
      if (typeof this.pc.restartIce === 'function') this.pc.restartIce();
      const offer = await this.pc.createOffer({ iceRestart: true });
      await this.pc.setLocalDescription(offer);
      this.sendSignal({ type: 'RTC_OFFER', sdp: offer.sdp || offer, offer, iceRestart: true });
      return true;
    } catch (err) {
      this._clearIceTimers();
      this._setState('fallback', `ICE restart failed: ${err?.message || err}`);
      return false;
    }
  }

  _startIceRecoveryDeadline(failMsg) {
    if (this._iceRecoveryTimer) clearTimeout(this._iceRecoveryTimer);
    this._iceRecoveryTimer = setTimeout(() => {
      this._iceRecoveryTimer = null;
      if (!this.pc || this.state === 'closed') return;
      const cs = this.pc.connectionState;
      const ics = this.pc.iceConnectionState;
      const stillDegraded = cs === 'disconnected' || cs === 'failed' || ics === 'disconnected' || ics === 'failed';
      if (stillDegraded || (cs !== 'connected' && ics !== 'connected' && ics !== 'completed')) {
        this._setState('fallback', failMsg);
      }
    }, this.iceRecoveryTimeoutMs);
  }

  _syncPrimaryAlias() {
    this.channel = this.isInputChannelOpen()
      ? this.inputChannel
      : this.isControlChannelOpen()
        ? this.controlChannel
        : (this.inputChannel || this.controlChannel || null);
  }

  _bindChannel(ch, kindHint = null) {
    const label = String(ch?.label || '');
    const kind =
      kindHint ||
      (label === RTC_CONTROL_CHANNEL_LABEL
        ? 'ctrl'
        : label === RTC_INPUT_CHANNEL_LABEL || label === 'dbz_sparking_p2p'
          ? 'inputs'
          : !this.inputChannel
            ? 'inputs'
            : 'ctrl');

    if (kind === 'ctrl') this.controlChannel = ch;
    else this.inputChannel = ch;
    this._syncPrimaryAlias();

    const handleOpen = () => {
      this._clearTimeout();
      this._syncPrimaryAlias();
      const dual = this.isDualChannelOpen();
      this._setState(
        'open',
        dual
          ? 'Dual-channel WebRTC P2P active (dbz-inputs + dbz-ctrl)'
          : `WebRTC P2P active (${kind === 'ctrl' ? RTC_CONTROL_CHANNEL_LABEL : RTC_INPUT_CHANNEL_LABEL} single-channel)`,
        { forceNotify: dual && !this._lastDualFlag }
      );
    };

    ch.onopen = handleOpen;
    ch.onclose = () => {
      this._syncPrimaryAlias();
      if (this.state === 'closed') return;
      if (this.isOpen()) {
        this._setState('open', 'Single-channel WebRTC fallback active', { forceNotify: true });
      } else {
        this._setState('fallback', 'DataChannels closed — using relay');
      }
    };
    ch.onerror = () => {
      this._syncPrimaryAlias();
      if (this.state !== 'closed' && !this.isOpen()) {
        this._setState('fallback', 'DataChannel error — using relay');
      }
    };
    ch.onmessage = (ev) => {
      try {
        const msg = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data;
        if (msg) this.onMessage(msg, { channel: kind, label: ch.label || label });
      } catch (_) {}
    };
    if (ch.readyState === 'open') handleOpen();
  }

  async startAsOfferer() {
    this.role = 'offerer';
    const pc = this._createPeerConnection();
    if (!pc) return false;
    try {
      // 1. Unordered zero-retransmit channel created FIRST for 60 Hz rollback inputs
      const inputCh = pc.createDataChannel(RTC_INPUT_CHANNEL_LABEL, { ordered: false, maxRetransmits: 0 });
      this._bindChannel(inputCh, 'inputs');
      // 2. Reliable ordered channel for handshake, 30-tick checksums, RTT ping/pong & Rematch
      try {
        const ctrlCh = pc.createDataChannel(RTC_CONTROL_CHANNEL_LABEL, { ordered: true });
        if (ctrlCh) this._bindChannel(ctrlCh, 'ctrl');
      } catch (_) {
        // Single-channel graceful degradation if peer/mock rejects second channel
      }
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      this.sendSignal({ type: 'RTC_OFFER', sdp: offer.sdp || offer, offer });
      return true;
    } catch (err) {
      this._setState('fallback', String(err?.message || err));
      return false;
    }
  }

  startAsAnswerer() {
    this.role = 'answerer';
    const pc = this._createPeerConnection();
    if (!pc) return false;
    pc.ondatachannel = (ev) => {
      if (ev?.channel) this._bindChannel(ev.channel);
    };
    return true;
  }

  async _flushPendingIce() {
    if (!this.pc || !this._remoteDescSet) return;
    while (this._pendingIce.length > 0) {
      const cand = this._pendingIce.shift();
      try {
        await this.pc.addIceCandidate(cand);
      } catch (_) {}
    }
  }

  async handleSignal(msg) {
    if (!msg || !msg.type) return false;
    try {
      if (msg.type === 'RTC_OFFER') {
        if (!this.pc) this.startAsAnswerer();
        if (!this.pc) return false;
        const desc = msg.offer && msg.offer.type ? msg.offer : { type: 'offer', sdp: msg.sdp };
        await this.pc.setRemoteDescription(desc);
        this._remoteDescSet = true;
        await this._flushPendingIce();
        const answer = await this.pc.createAnswer();
        await this.pc.setLocalDescription(answer);
        this.sendSignal({ type: 'RTC_ANSWER', sdp: answer.sdp || answer, answer });
        return true;
      }

      if (msg.type === 'RTC_ANSWER') {
        if (!this.pc) return false;
        const desc = msg.answer && msg.answer.type ? msg.answer : { type: 'answer', sdp: msg.sdp };
        await this.pc.setRemoteDescription(desc);
        this._remoteDescSet = true;
        await this._flushPendingIce();
        return true;
      }

      if (msg.type === 'RTC_ICE' && msg.candidate) {
        if (!this.pc || !this._remoteDescSet) {
          this._pendingIce.push(msg.candidate);
          return true;
        }
        await this.pc.addIceCandidate(msg.candidate);
        return true;
      }
    } catch (err) {
      this._setState('fallback', String(err?.message || err));
      return false;
    }
    return false;
  }

  _pickChannel(obj, { channel = 'auto', reliable = undefined } = {}) {
    const wantCtrl =
      channel === 'ctrl' ||
      reliable === true ||
      (channel === 'auto' && reliable !== false && CONTROL_MESSAGE_TYPES.has(obj?.type));

    if (wantCtrl) {
      if (this.isControlChannelOpen()) return this.controlChannel;
      if (this.isInputChannelOpen()) return this.inputChannel; // Graceful 1-channel fallback
      return null;
    }
    if (this.isInputChannelOpen()) return this.inputChannel;
    if (this.isControlChannelOpen()) return this.controlChannel; // Graceful 1-channel fallback
    return null;
  }

  send(obj, opts = {}) {
    const ch = this._pickChannel(obj, opts);
    if (!ch) return false;
    try {
      ch.send(JSON.stringify(obj));
      return true;
    } catch (_) {
      return false;
    }
  }

  /** Sends a 60 Hz input bundle on the fast unordered `'dbz-inputs'` channel (falls back to `'dbz-ctrl'`). */
  sendInput(obj) {
    return this.send(obj, { channel: 'inputs', reliable: false });
  }

  /** Sends handshake, checksum, RTT ping/pong or Rematch signaling on reliable `'dbz-ctrl'` (falls back to `'dbz-inputs'`). */
  sendControl(obj) {
    return this.send(obj, { channel: 'ctrl', reliable: true });
  }

  _disposeChannel(ch) {
    if (!ch) return;
    try {
      ch.onopen = null;
      ch.onclose = null;
      ch.onerror = null;
      ch.onmessage = null;
      ch.close();
    } catch (_) {}
  }

  close({ silent = false } = {}) {
    this._clearTimeout();
    this._clearIceTimers();
    this._pendingIce = [];
    this._remoteDescSet = false;
    this._iceRestartAttempts = 0;
    this._lastDualFlag = false;
    this._disposeChannel(this.inputChannel);
    this._disposeChannel(this.controlChannel);
    this.inputChannel = null;
    this.controlChannel = null;
    this.channel = null;
    if (this.pc) {
      try {
        this.pc.onicecandidate = null;
        this.pc.ondatachannel = null;
        this.pc.onconnectionstatechange = null;
        this.pc.oniceconnectionstatechange = null;
        this.pc.close();
      } catch (_) {}
      this.pc = null;
    }
    if (!silent) this._setState('closed', 'Closed');
  }
}
