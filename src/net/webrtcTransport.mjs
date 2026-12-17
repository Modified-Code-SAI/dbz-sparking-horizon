/**
 * Resilient WebRTC DataChannel P2P Transport (v16.0).
 * Supports configurable STUN/TURN iceServers, SDP Offer/Answer + ICE candidate relay
 * (`RTC_OFFER` / `RTC_ANSWER` / `RTC_ICE`) over the active WebSocket relay,
 * and automatic graceful fallback when WebRTC is unavailable or blocked by strict NAT.
 * Pure factory-injectable design so Node unit tests verify full signaling & fallback.
 */

export const DEFAULT_ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export function buildIceServers(customServers = null) {
  const list = [];
  if (Array.isArray(customServers)) {
    for (const s of customServers) {
      if (s && (typeof s.urls === 'string' || Array.isArray(s.urls))) {
        list.push({ ...s });
      }
    }
  } else if (typeof customServers === 'string' && customServers.trim()) {
    try {
      const parsed = JSON.parse(customServers);
      if (Array.isArray(parsed)) return buildIceServers(parsed);
    } catch (_) {
      list.push({ urls: customServers.trim() });
    }
  }
  return list.length > 0 ? list : DEFAULT_ICE_SERVERS.map((s) => ({ ...s }));
}

export class WebRTCDataTransport {
  constructor({
    iceServers = null,
    sendSignal = () => {},
    onMessage = () => {},
    onStateChange = () => {},
    connectTimeoutMs = 5500,
    peerConnectionFactory = null,
  } = {}) {
    this.iceServers = buildIceServers(iceServers);
    this.sendSignal = sendSignal;
    this.onMessage = onMessage;
    this.onStateChange = onStateChange;
    this.connectTimeoutMs = connectTimeoutMs;
    this.peerConnectionFactory = peerConnectionFactory;

    this.pc = null;
    this.channel = null;
    this.role = null; // 'offerer' | 'answerer'
    this.state = 'idle'; // idle | connecting | open | fallback | closed | unsupported
    this._pendingIce = [];
    this._remoteDescSet = false;
    this._timeoutTimer = null;
  }

  isSupported() {
    if (typeof this.peerConnectionFactory === 'function') return true;
    return typeof RTCPeerConnection !== 'undefined';
  }

  isOpen() {
    return Boolean(this.channel && this.channel.readyState === 'open');
  }

  _setState(next, detail = '') {
    if (this.state === next) return;
    this.state = next;
    try {
      this.onStateChange({ state: next, detail, open: this.isOpen() });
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
    this._setState('connecting', 'Negotiating WebRTC DataChannel');

    pc.onicecandidate = (ev) => {
      if (ev?.candidate) {
        const cand = typeof ev.candidate.toJSON === 'function' ? ev.candidate.toJSON() : ev.candidate;
        this.sendSignal({ type: 'RTC_ICE', candidate: cand });
      }
    };

    pc.onconnectionstatechange = () => {
      const cs = pc.connectionState;
      if (cs === 'failed' || cs === 'disconnected' || cs === 'closed') {
        this._clearTimeout();
        if (this.state !== 'closed') {
          this._setState('fallback', `PeerConnection ${cs}`);
        }
      }
    };

    pc.oniceconnectionstatechange = () => {
      const ics = pc.iceConnectionState;
      if (ics === 'failed') {
        this._clearTimeout();
        if (this.state !== 'closed') {
          this._setState('fallback', 'ICE negotiation failed');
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

  _bindChannel(ch) {
    this.channel = ch;
    ch.onopen = () => {
      this._clearTimeout();
      this._setState('open', 'WebRTC P2P DataChannel active');
    };
    ch.onclose = () => {
      if (this.state !== 'closed') {
        this._setState('fallback', 'DataChannel closed — using relay');
      }
    };
    ch.onerror = () => {
      if (this.state !== 'closed' && !this.isOpen()) {
        this._setState('fallback', 'DataChannel error — using relay');
      }
    };
    ch.onmessage = (ev) => {
      try {
        const msg = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data;
        if (msg) this.onMessage(msg);
      } catch (_) {}
    };
    if (ch.readyState === 'open') {
      this._clearTimeout();
      this._setState('open', 'WebRTC P2P DataChannel active');
    }
  }

  async startAsOfferer() {
    this.role = 'offerer';
    const pc = this._createPeerConnection();
    if (!pc) return false;
    try {
      // Unordered zero-retransmit channel gives lowest jitter for 60 Hz rollback inputs
      const ch = pc.createDataChannel('dbz_sparking_p2p', { ordered: false, maxRetransmits: 0 });
      this._bindChannel(ch);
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

  send(obj) {
    if (!this.isOpen()) return false;
    try {
      this.channel.send(JSON.stringify(obj));
      return true;
    } catch (_) {
      return false;
    }
  }

  close({ silent = false } = {}) {
    this._clearTimeout();
    this._pendingIce = [];
    this._remoteDescSet = false;
    if (this.channel) {
      try {
        this.channel.onopen = null;
        this.channel.onclose = null;
        this.channel.onerror = null;
        this.channel.onmessage = null;
        this.channel.close();
      } catch (_) {}
      this.channel = null;
    }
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
