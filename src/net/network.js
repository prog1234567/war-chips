// =============================================================
//  network.js: transporte P2P WebRTC (RTCPeerConnection + DataChannel)
//  con señalización por Supabase Realtime Broadcast (y respaldo
//  BroadcastChannel si Supabase no está configurado en local).
//
//  Topología en estrella: el anfitrión mantiene conexiones directas
//  con hasta 3 clientes; sin servidor propio ni coste adicional.
// =============================================================

import { getSupabase, onlineConfigurado } from '../online/supabase.js';
import {
  PROTOCOL_VERSION,
  APP_VERSION,
  MAX_MSG_PER_SEC,
  HEARTBEAT_INTERVAL_MS,
  PEER_TIMEOUT_MS,
  MSG,
  encodeMessage,
  decodeAndValidateMessage,
  byteLengthOf,
} from './protocol.js';

const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];
const JOIN_PROBE_TIMEOUT_MS = 4000;
const RTC_CONNECT_TIMEOUT_MS = 10000;

function randomPeerId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  return Math.random().toString(36).slice(2, 14) + Date.now().toString(36).slice(-4);
}

/**
 * Capa de señalización desacoplada: Supabase Realtime si está configurado,
 * o BroadcastChannel local entre pestañas del mismo navegador como respaldo.
 */
class SignalingBridge {
  constructor(roomCode, onSignal) {
    this.roomCode = roomCode;
    this.onSignal = onSignal;
    this.channel = null;
    this.bc = null;
    this.sb = null;
    this.closed = false;
  }

  async connect() {
    const topic = `warchips-coop-${this.roomCode}`;
    if (onlineConfigurado) {
      const sb = await getSupabase();
      if (sb && !this.closed) {
        this.sb = sb;
        await new Promise((resolve, reject) => {
          const ch = sb.channel(topic, { config: { broadcast: { self: false } } });
          this.channel = ch;
          const timer = setTimeout(() => reject(new Error('SIGNAL_TIMEOUT')), 7000);
          ch.on('broadcast', { event: 'sig' }, ({ payload }) => {
            if (!this.closed && payload) this.onSignal(payload);
          });
          ch.subscribe((status) => {
            if (status === 'SUBSCRIBED') {
              clearTimeout(timer);
              resolve();
            } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
              clearTimeout(timer);
              reject(new Error('SIGNAL_ERROR'));
            }
          });
        });
        return 'supabase';
      }
    }
    if (typeof BroadcastChannel !== 'undefined' && !this.closed) {
      this.bc = new BroadcastChannel(topic);
      this.bc.onmessage = (e) => {
        if (!this.closed && e?.data) this.onSignal(e.data);
      };
      return 'broadcast-channel';
    }
    throw new Error('NO_SIGNALING');
  }

  send(payload) {
    if (this.closed) return;
    if (this.channel) {
      this.channel.send({ type: 'broadcast', event: 'sig', payload }).catch(() => {});
    } else if (this.bc) {
      try { this.bc.postMessage(payload); } catch { /* canal cerrado */ }
    }
  }

  close() {
    this.closed = true;
    if (this.channel && this.sb) {
      try { this.sb.removeChannel(this.channel); } catch { /* ignorar */ }
    }
    this.channel = null;
    if (this.bc) {
      try { this.bc.close(); } catch { /* ignorar */ }
      this.bc = null;
    }
  }
}

export class NetworkTransport {
  constructor() {
    this.localId = randomPeerId();
    this.isHost = false;
    this.roomCode = null;
    this.signaling = null;
    this.signalingMode = null;
    this.peers = new Map(); // peerId -> { id, pc, ctrl, state, pendingIce, remoteSet, lastSeen, pingMs, rateCount, rateWinStart, open }
    this._hbTimer = null;
    this._statTimer = null;
    this._joinTimer = null;
    this._probeRetryTimer = null;
    this._closed = true;

    // Métricas de red (ventana de 1s para F3)
    this._curMsgs = 0;
    this._curBytes = 0;
    this.stats = { msgPerSec: 0, bytesPerSec: 0, droppedInvalid: 0, droppedRate: 0 };

    // Callbacks hacia RoomManager / CoopSync
    this.onMessage = null;          // (peerId, msg) => void
    this.onPeerConnected = null;    // (peerId) => void
    this.onPeerDisconnected = null; // (peerId, reason) => void
    this.onProbeCheck = null;       // () => { ok, reason?, ...info }
    this.onJoinFailed = null;       // (code, detail?) => void
  }

  // ----------------------------------------------------------- ciclo de vida
  async hostRoom(code) {
    this.close();
    this._closed = false;
    this.isHost = true;
    this.roomCode = code;
    this._startLoops();
    this.signaling = new SignalingBridge(code, (p) => this._onSignalHost(p));
    this.signalingMode = await this.signaling.connect();
    return this.localId;
  }

  async joinRoom(code) {
    this.close();
    this._closed = false;
    this.isHost = false;
    this.roomCode = code;
    this._startLoops();
    this.signaling = new SignalingBridge(code, (p) => this._onSignalClient(p));
    this.signalingMode = await this.signaling.connect();

    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (errCode) => {
        if (settled) return;
        settled = true;
        clearTimeout(this._joinTimer);
        clearTimeout(this._probeRetryTimer);
        this.close();
        reject(new Error(errCode));
      };
      this._joinResolve = () => {
        if (settled) return;
        settled = true;
        clearTimeout(this._joinTimer);
        clearTimeout(this._probeRetryTimer);
        resolve(this.localId);
      };
      this._joinFail = fail;

      const sendProbe = () => {
        this.signaling?.send({
          from: this.localId,
          to: 'host',
          kind: 'probe',
          data: { protocolVersion: PROTOCOL_VERSION, appVersion: APP_VERSION },
        });
      };

      sendProbe();
      this._probeRetryTimer = setTimeout(() => { if (!settled && !this.peers.size) sendProbe(); }, 1300);
      this._joinTimer = setTimeout(() => fail('SALA_INEXISTENTE'), JOIN_PROBE_TIMEOUT_MS);
    });
  }

  close() {
    if (!this._closed) {
      for (const id of this.peers.keys()) {
        this.sendTo(id, MSG.LEAVE, { reason: 'closed' }, true);
      }
    }
    this._closed = true;
    clearInterval(this._hbTimer);
    clearInterval(this._statTimer);
    clearTimeout(this._joinTimer);
    clearTimeout(this._probeRetryTimer);
    this._hbTimer = this._statTimer = this._joinTimer = this._probeRetryTimer = null;
    this._joinResolve = this._joinFail = null;

    for (const peer of this.peers.values()) this._destroyPeer(peer);
    this.peers.clear();
    if (this.signaling) {
      this.signaling.close();
      this.signaling = null;
    }
    this.roomCode = null;
    this.stats = { msgPerSec: 0, bytesPerSec: 0, droppedInvalid: 0, droppedRate: 0 };
    this._curMsgs = 0;
    this._curBytes = 0;
  }

  // ----------------------------------------------------------- señalización
  async _onSignalHost(sig) {
    if (this._closed || !this.isHost || !sig || sig.from === this.localId) return;
    if (sig.to !== 'host' && sig.to !== this.localId) return;

    if (sig.kind === 'probe') {
      const check = this.onProbeCheck?.(sig.data) ?? { ok: true };
      this.signaling?.send({
        from: this.localId,
        to: sig.from,
        kind: 'probe_ack',
        data: {
          hostId: this.localId,
          protocolVersion: PROTOCOL_VERSION,
          appVersion: APP_VERSION,
          ...check,
        },
      });
      if (!check.ok) return;

      // Si había una conexión previa rota con el mismo peerId, la limpia
      if (this.peers.has(sig.from)) this._removePeer(sig.from, 'reconnect');
      const peer = this._createPeer(sig.from, true);
      try {
        const offer = await peer.pc.createOffer();
        await peer.pc.setLocalDescription(offer);
        this.signaling?.send({
          from: this.localId,
          to: sig.from,
          kind: 'offer',
          data: peer.pc.localDescription,
        });
      } catch {
        this._removePeer(sig.from, 'webrtc_error');
      }
      return;
    }

    const peer = this.peers.get(sig.from);
    if (!peer) return;

    if (sig.kind === 'answer' && sig.data) {
      try {
        await peer.pc.setRemoteDescription(new RTCSessionDescription(sig.data));
        peer.remoteSet = true;
        for (const cand of peer.pendingIce) {
          await peer.pc.addIceCandidate(cand).catch(() => {});
        }
        peer.pendingIce.length = 0;
      } catch {
        this._removePeer(sig.from, 'webrtc_error');
      }
    } else if (sig.kind === 'ice' && sig.data) {
      const cand = new RTCIceCandidate(sig.data);
      if (peer.remoteSet) await peer.pc.addIceCandidate(cand).catch(() => {});
      else if (peer.pendingIce.length < 32) peer.pendingIce.push(cand);
    }
  }

  async _onSignalClient(sig) {
    if (this._closed || this.isHost || !sig || sig.from === this.localId) return;
    if (sig.to !== this.localId) return;

    if (sig.kind === 'probe_ack' && sig.data) {
      clearTimeout(this._joinTimer);
      clearTimeout(this._probeRetryTimer);
      const d = sig.data;
      if (d.protocolVersion !== PROTOCOL_VERSION || d.appVersion !== APP_VERSION) {
        this._joinFail?.('VERSION_DISTINTA');
        return;
      }
      if (!d.ok) {
        this._joinFail?.(d.reason || 'CONEXION_FALLIDA');
        return;
      }
      // Esperando la oferta SDP del anfitrión (timeout de conexión WebRTC)
      this._joinTimer = setTimeout(() => this._joinFail?.('CONEXION_FALLIDA'), RTC_CONNECT_TIMEOUT_MS);
      return;
    }

    if (sig.kind === 'offer' && sig.data) {
      clearTimeout(this._joinTimer);
      this._joinTimer = setTimeout(() => this._joinFail?.('CONEXION_FALLIDA'), RTC_CONNECT_TIMEOUT_MS);
      if (this.peers.has(sig.from)) this._removePeer(sig.from, 'reconnect');
      const peer = this._createPeer(sig.from, false);
      try {
        await peer.pc.setRemoteDescription(new RTCSessionDescription(sig.data));
        peer.remoteSet = true;
        for (const cand of peer.pendingIce) {
          await peer.pc.addIceCandidate(cand).catch(() => {});
        }
        peer.pendingIce.length = 0;
        const answer = await peer.pc.createAnswer();
        await peer.pc.setLocalDescription(answer);
        this.signaling?.send({
          from: this.localId,
          to: sig.from,
          kind: 'answer',
          data: peer.pc.localDescription,
        });
      } catch {
        this._joinFail?.('CONEXION_FALLIDA');
      }
      return;
    }

    const peer = this.peers.get(sig.from);
    if (!peer) return;
    if (sig.kind === 'ice' && sig.data) {
      const cand = new RTCIceCandidate(sig.data);
      if (peer.remoteSet) await peer.pc.addIceCandidate(cand).catch(() => {});
      else if (peer.pendingIce.length < 32) peer.pendingIce.push(cand);
    }
  }

  // ----------------------------------------------------------- WebRTC peers
  _createPeer(peerId, initiator) {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const peer = {
      id: peerId,
      pc,
      ctrl: null,
      state: null,
      pendingIce: [],
      remoteSet: false,
      lastSeen: Date.now(),
      pingMs: null,
      rateCount: 0,
      rateWinStart: performance.now(),
      open: false,
    };
    this.peers.set(peerId, peer);

    pc.onicecandidate = (e) => {
      if (e.candidate && !this._closed) {
        this.signaling?.send({
          from: this.localId,
          to: peerId,
          kind: 'ice',
          data: e.candidate.toJSON(),
        });
      }
    };

    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === 'failed' || st === 'closed' || st === 'disconnected') {
        if (!this.isHost && !peer.open) {
          this._joinFail?.('CONEXION_FALLIDA');
        } else if (peer.open) {
          this._removePeer(peerId, st === 'failed' ? 'connection_failed' : 'disconnected');
        }
      }
    };

    const bindChannel = (ch) => {
      if (ch.label === 'state') peer.state = ch;
      else peer.ctrl = ch;

      ch.onopen = () => {
        if (this._closed || peer.open) return;
        if (peer.ctrl?.readyState === 'open') {
          peer.open = true;
          peer.lastSeen = Date.now();
          if (!this.isHost) this._joinResolve?.();
          this.onPeerConnected?.(peerId);
        }
      };
      ch.onclose = () => {
        if (peer.open && !this._closed) this._removePeer(peerId, 'channel_closed');
      };
      ch.onmessage = (ev) => this._handleIncoming(peer, ev.data);
    };

    if (initiator) {
      bindChannel(pc.createDataChannel('ctrl', { ordered: true }));
      bindChannel(pc.createDataChannel('state', { ordered: false, maxRetransmits: 0 }));
    } else {
      pc.ondatachannel = (e) => bindChannel(e.channel);
    }

    return peer;
  }

  _destroyPeer(peer) {
    try { peer.ctrl?.close(); } catch { /* ignorar */ }
    try { peer.state?.close(); } catch { /* ignorar */ }
    try { peer.pc?.close(); } catch { /* ignorar */ }
  }

  _removePeer(peerId, reason) {
    const peer = this.peers.get(peerId);
    if (!peer) return;
    const wasOpen = peer.open;
    this.peers.delete(peerId);
    this._destroyPeer(peer);
    if (wasOpen && !this._closed) this.onPeerDisconnected?.(peerId, reason);
  }

  // ----------------------------------------------------------- mensajes + seguridad
  _handleIncoming(peer, raw) {
    if (this._closed) return;
    const now = performance.now();
    if (now - peer.rateWinStart >= 1000) {
      peer.rateWinStart = now;
      peer.rateCount = 0;
    }
    peer.rateCount++;
    if (peer.rateCount > MAX_MSG_PER_SEC) {
      this.stats.droppedRate++;
      return;
    }

    const msg = decodeAndValidateMessage(raw);
    if (!msg) {
      this.stats.droppedInvalid++;
      return;
    }

    peer.lastSeen = Date.now();
    this._curMsgs++;
    this._curBytes += byteLengthOf(raw);

    if (msg.t === MSG.PING) {
      this.sendTo(peer.id, MSG.PONG, { ts: msg.ts }, true);
      return;
    }
    if (msg.t === MSG.PONG) {
      const rtt = Math.round(Math.max(0, Math.min(9999, performance.now() - msg.ts)));
      peer.pingMs = rtt;
      return;
    }
    if (msg.t === MSG.LEAVE) {
      this._removePeer(peer.id, msg.reason || 'left');
      return;
    }

    this.onMessage?.(peer.id, msg);
  }

  sendTo(peerId, type, payload = {}, reliable = true) {
    const peer = this.peers.get(peerId);
    if (!peer) return false;
    const ch = reliable ? peer.ctrl : (peer.state?.readyState === 'open' ? peer.state : peer.ctrl);
    if (!ch || ch.readyState !== 'open') return false;
    const raw = encodeMessage(type, payload);
    if (!raw) return false;
    try {
      ch.send(raw);
      this._curMsgs++;
      this._curBytes += byteLengthOf(raw);
      return true;
    } catch {
      return false;
    }
  }

  broadcast(type, payload = {}, { reliable = true, excludeId = null } = {}) {
    const raw = encodeMessage(type, payload);
    if (!raw) return;
    const bytes = byteLengthOf(raw);
    for (const peer of this.peers.values()) {
      if (peer.id === excludeId) continue;
      const ch = reliable ? peer.ctrl : (peer.state?.readyState === 'open' ? peer.state : peer.ctrl);
      if (!ch || ch.readyState !== 'open') continue;
      try {
        ch.send(raw);
        this._curMsgs++;
        this._curBytes += bytes;
      } catch { /* ignorar error transitorio */ }
    }
  }

  // ----------------------------------------------------------- latido y métricas
  _startLoops() {
    clearInterval(this._hbTimer);
    clearInterval(this._statTimer);
    this._hbTimer = setInterval(() => {
      if (this._closed) return;
      const nowMs = Date.now();
      const ts = Math.round(performance.now());
      for (const peer of [...this.peers.values()]) {
        if (!peer.open) continue;
        if (nowMs - peer.lastSeen > PEER_TIMEOUT_MS) {
          this._removePeer(peer.id, 'timeout');
          continue;
        }
        this.sendTo(peer.id, MSG.PING, { ts }, true);
      }
    }, HEARTBEAT_INTERVAL_MS);

    this._statTimer = setInterval(() => {
      this.stats.msgPerSec = this._curMsgs;
      this.stats.bytesPerSec = this._curBytes;
      this._curMsgs = 0;
      this._curBytes = 0;
    }, 1000);
  }

  getAveragePingMs() {
    const pings = [];
    for (const peer of this.peers.values()) {
      if (peer.open && peer.pingMs != null) pings.push(peer.pingMs);
    }
    if (!pings.length) return null;
    return Math.round(pings.reduce((a, b) => a + b, 0) / pings.length);
  }

  getConnectedPeerCount() {
    let n = 0;
    for (const peer of this.peers.values()) if (peer.open) n++;
    return n;
  }
}
