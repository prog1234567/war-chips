// =============================================================
//  room.js: gestión de salas cooperativas (crear, unirse, lobby,
//  selector de mapa/dificultad del anfitrión y control de errores).
//  El anfitrión es la autoridad de la sala y de la partida.
// =============================================================

import { NetworkTransport } from './network.js';
import { newRunUuid } from './squadReport.js';
import {
  APP_VERSION,
  MAX_PLAYERS,
  PLAYER_COLORS,
  DIFFICULTIES,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  MSG,
  normalizeRoomCode,
  sanitizeName,
} from './protocol.js';

export const ROOM_ERRORS = Object.freeze({
  SALA_INEXISTENTE: 'No se encontró ninguna sala con ese código.',
  SALA_LLENA: 'La sala está llena (máximo 4 jugadores).',
  CONEXION_FALLIDA: 'No se pudo conectar con la sala. Comprueba tu red o inténtalo de nuevo.',
  ANFITRION_DESCONECTADO: 'El anfitrión se ha desconectado de la sala.',
  VERSION_DISTINTA: 'Tu versión del juego es distinta a la del anfitrión.',
  PARTIDA_YA_INICIADA: 'La partida en esta sala ya ha comenzado.',
  OLEADA_EN_CURSO: 'Hay una oleada en curso. Espera al descanso entre oleadas para unirte.',
  CODIGO_INVALIDO: 'Introduce un código válido de 5 caracteres.',
  NO_SIGNALING: 'No hay servicio de conexión disponible.',
  SIGNAL_TIMEOUT: 'Tiempo de espera agotado al conectar con el servidor de salas.',
  SIGNAL_ERROR: 'No se pudo conectar al canal de salas. Revisa tu conexión.',
});

export function roomErrorMessage(code) {
  return ROOM_ERRORS[code] ?? ROOM_ERRORS.CONEXION_FALLIDA;
}

export function generateRoomCode() {
  const bytes = new Uint8Array(ROOM_CODE_LENGTH);
  if (globalThis.crypto?.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  let out = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    out += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return out;
}

export class RoomManager {
  /**
   * @param {{ account?: import('../online/auth.js').Account, defaultMapId?: string }} [opts]
   */
  constructor({ account = null, defaultMapId = 'outpost' } = {}) {
    this.account = account;
    this.transport = new NetworkTransport();
    this.code = null;
    this.status = 'idle'; // 'idle' | 'creating' | 'joining' | 'lobby' | 'playing'
    this.isHost = false;
    this.hostId = null;
    this.localId = this.transport.localId;
    this.mapId = defaultMapId;
    this.difficulty = 'normal';
    this.allowLateJoin = true;
    this.currentRunId = null;
    this.players = []; // [{ id, name, isGuest, color, pingMs, isHost, connected }]
    this._pingSyncTimer = null;
    this._pendingJoinResolve = null;
    this._pendingJoinReject = null;

    // Callbacks hacia la UI y el motor
    this.onChange = null;       // (room) => void
    this.onError = null;        // (code, message) => void
    this.onGameStart = null;    // ({ mapId, difficulty, spawns }) => void
    this.onLateJoinStart = null;// (lateJoinMsg) => void
    this.onLateJoinPeer = null; // (peerId) => void
    this.isLateJoinAllowed = null; // () => boolean
    this.onGameMessage = null;  // (senderId, msg) => void
    this.onPeerLeft = null;     // (peerId) => void

    this._bindTransport();

    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', () => this.leaveRoom({ silent: true }));
    }
  }

  get inRoom() {
    return this.status === 'lobby' || this.status === 'playing';
  }

  get localPlayer() {
    return this.players.find((p) => p.id === this.localId) ?? null;
  }

  _emit() {
    try { this.onChange?.(this); } catch (e) { console.error('[net/room]', e); }
  }

  _emitError(code) {
    try { this.onError?.(code, roomErrorMessage(code)); } catch (e) { console.error('[net/room]', e); }
  }

  async _resolveIdentity() {
    if (this.account?.enabled) {
      if (this.account.state === 'loading') await this.account.init();
      if (this.account.signedIn) {
        return {
          name: sanitizeName(this.account.username || 'Operador', 'Operador'),
          isGuest: false,
        };
      }
      // Invitado: garantiza sesión anónima válida de Supabase (signInAnonymously)
      await this.account.ensureAnonSession().catch(() => {});
    }
    return { name: 'Invitado', isGuest: true };
  }

  _nextFreeColor() {
    const used = new Set(this.players.map((p) => p.color));
    return PLAYER_COLORS.find((c) => !used.has(c)) ?? PLAYER_COLORS[this.players.length % PLAYER_COLORS.length];
  }

  _formatGuestName(baseName, isGuest) {
    if (!isGuest) return sanitizeName(baseName);
    let n = 0;
    for (const p of this.players) if (p.isGuest) n++;
    return n === 0 ? 'Invitado' : `Invitado ${n + 1}`;
  }

  // ----------------------------------------------------------- crear / unirse
  async createRoom({ mapId, difficulty = 'normal' } = {}) {
    this.leaveRoom({ silent: true });
    this.status = 'creating';
    this.isHost = true;
    this.mapId = mapId || this.mapId || 'outpost';
    this.difficulty = DIFFICULTIES.includes(difficulty) ? difficulty : 'normal';
    this._emit();

    try {
      const ident = await this._resolveIdentity();
      const code = generateRoomCode();
      this.code = code;
      this.localId = await this.transport.hostRoom(code);
      this.hostId = this.localId;
      this.players = [{
        id: this.localId,
        name: ident.isGuest ? 'Invitado' : ident.name,
        isGuest: ident.isGuest,
        color: PLAYER_COLORS[0],
        pingMs: 0,
        isHost: true,
        connected: true,
        status: 'alive',
        health: 100,
        maxHealth: 100,
        shield: 0,
        downTimer: 0,
      }];
      this.status = 'lobby';
      this._startPingSync();
      this._emit();
      return code;
    } catch (err) {
      const code = err?.message in ROOM_ERRORS ? err.message : 'CONEXION_FALLIDA';
      this.leaveRoom({ silent: true });
      this._emitError(code);
      throw err;
    }
  }

  async joinRoom(rawCode) {
    const code = normalizeRoomCode(rawCode);
    if (code.length < 4) {
      this._emitError('CODIGO_INVALIDO');
      return false;
    }

    this.leaveRoom({ silent: true });
    this.status = 'joining';
    this.isHost = false;
    this.code = code;
    this._emit();

    try {
      const ident = await this._resolveIdentity();
      this.localId = await this.transport.joinRoom(code);
      const hostPeerId = [...this.transport.peers.keys()][0];
      if (!hostPeerId) throw new Error('CONEXION_FALLIDA');
      this.hostId = hostPeerId;

      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('CONEXION_FALLIDA')), 6000);
        this._pendingJoinResolve = () => { clearTimeout(timer); resolve(); };
        this._pendingJoinReject = (reason) => { clearTimeout(timer); reject(new Error(reason)); };
        this.transport.sendTo(hostPeerId, MSG.HELLO, {
          appVersion: APP_VERSION,
          name: ident.name,
          isGuest: ident.isGuest,
        }, true);
      });

      this._pendingJoinResolve = this._pendingJoinReject = null;
      this._emit();
      return true;
    } catch (err) {
      this._pendingJoinResolve = this._pendingJoinReject = null;
      const errCode = err?.message in ROOM_ERRORS ? err.message : 'CONEXION_FALLIDA';
      this.leaveRoom({ silent: true });
      this._emitError(errCode);
      return false;
    }
  }

  leaveRoom({ silent = false } = {}) {
    clearInterval(this._pingSyncTimer);
    this._pingSyncTimer = null;
    this._pendingJoinResolve = this._pendingJoinReject = null;
    this.transport.close();
    this.code = null;
    this.status = 'idle';
    this.isHost = false;
    this.hostId = null;
    this.players = [];
    if (!silent) this._emit();
  }

  // ----------------------------------------------------------- acciones del anfitrión
  setMap(mapId) {
    if (!this.isHost || this.status !== 'lobby' || !mapId) return;
    this.mapId = String(mapId);
    this._broadcastRoomState();
    this._emit();
  }

  setDifficulty(difficulty) {
    if (!this.isHost || this.status !== 'lobby' || !DIFFICULTIES.includes(difficulty)) return;
    this.difficulty = difficulty;
    this._broadcastRoomState();
    this._emit();
  }

  setAllowLateJoin(allow) {
    if (!this.isHost || !this.inRoom) return;
    this.allowLateJoin = Boolean(allow);
    this._broadcastRoomState();
    this._emit();
  }

  startGame(baseSpawn = { x: 0, z: 0, yaw: 0 }) {
    if (!this.isHost || this.status !== 'lobby') return false;
    this.status = 'playing';
    const runId = newRunUuid();
    this.currentRunId = runId;
    const spawns = this.players.map((p, i) => {
      if (i === 0) return { id: p.id, x: baseSpawn.x ?? 0, z: baseSpawn.z ?? 0, yaw: baseSpawn.yaw ?? 0 };
      const ang = ((i - 1) * Math.PI * 2) / Math.max(1, this.players.length - 1);
      const dist = 2.4;
      return {
        id: p.id,
        x: Number(((baseSpawn.x ?? 0) + Math.cos(ang) * dist).toFixed(2)),
        z: Number(((baseSpawn.z ?? 0) + Math.sin(ang) * dist).toFixed(2)),
        yaw: baseSpawn.yaw ?? 0,
      };
    });
    const payload = { runId, mapId: this.mapId, difficulty: this.difficulty, spawns };
    this._broadcastRoomState();
    this.transport.broadcast(MSG.START_GAME, payload, { reliable: true });
    this._emit();
    this.onGameStart?.(payload);
    return true;
  }

  /** Devuelve el spawn asignado para este jugador en START_GAME. */
  spawnForSelf(startPayload) {
    const list = startPayload?.spawns ?? [];
    return list.find((s) => s.id === this.localId) ?? null;
  }

  // ----------------------------------------------------------- transporte y protocolo
  _bindTransport() {
    this.transport.onProbeCheck = (probe) => {
      if (!this.isHost) return { ok: false, reason: 'SALA_INEXISTENTE' };
      if (probe?.appVersion && probe.appVersion !== APP_VERSION) return { ok: false, reason: 'VERSION_DISTINTA' };
      if (this.status === 'playing') {
        if (!this.allowLateJoin) return { ok: false, reason: 'PARTIDA_YA_INICIADA' };
        if (this.isLateJoinAllowed && !this.isLateJoinAllowed()) return { ok: false, reason: 'OLEADA_EN_CURSO' };
      } else if (this.status !== 'lobby') {
        return { ok: false, reason: 'PARTIDA_YA_INICIADA' };
      }
      if (this.players.length >= MAX_PLAYERS) return { ok: false, reason: 'SALA_LLENA' };
      return { ok: true };
    };

    this.transport.onPeerDisconnected = (peerId) => {
      if (this.isHost) {
        const left = this.players.find((p) => p.id === peerId);
        const before = this.players.length;
        this.players = this.players.filter((p) => p.id !== peerId);
        if (this.players.length !== before) {
          this._broadcastRoomState();
          this._emit();
          this.onPeerLeft?.(peerId, left?.name ?? null);
        }
      } else if (peerId === this.hostId) {
        if (this._pendingJoinReject) {
          this._pendingJoinReject('ANFITRION_DESCONECTADO');
          return;
        }
        const wasActive = this.inRoom;
        this.leaveRoom({ silent: true });
        this._emit();
        if (wasActive) this._emitError('ANFITRION_DESCONECTADO');
      }
    };

    this.transport.onMessage = (peerId, msg) => {
      if (this.isHost) this._handleHostMessage(peerId, msg);
      else this._handleClientMessage(peerId, msg);
    };
  }

  _handleHostMessage(peerId, msg) {
    if (msg.t === MSG.HELLO) {
      if (msg.appVersion !== APP_VERSION) {
        this.transport.sendTo(peerId, MSG.JOIN_REJECT, { code: 'VERSION_DISTINTA' }, true);
        return;
      }
      if (this.status === 'playing') {
        if (!this.allowLateJoin) {
          this.transport.sendTo(peerId, MSG.JOIN_REJECT, { code: 'PARTIDA_YA_INICIADA' }, true);
          return;
        }
        if (this.isLateJoinAllowed && !this.isLateJoinAllowed()) {
          this.transport.sendTo(peerId, MSG.JOIN_REJECT, { code: 'OLEADA_EN_CURSO' }, true);
          return;
        }
      } else if (this.status !== 'lobby') {
        this.transport.sendTo(peerId, MSG.JOIN_REJECT, { code: 'PARTIDA_YA_INICIADA' }, true);
        return;
      }
      if (this.players.length >= MAX_PLAYERS && !this.players.some((p) => p.id === peerId)) {
        this.transport.sendTo(peerId, MSG.JOIN_REJECT, { code: 'SALA_LLENA' }, true);
        return;
      }

      const isLateJoin = this.status === 'playing';
      if (!this.players.some((p) => p.id === peerId)) {
        this.players.push({
          id: peerId,
          name: this._formatGuestName(msg.name, msg.isGuest),
          isGuest: msg.isGuest,
          color: this._nextFreeColor(),
          pingMs: this.transport.peers.get(peerId)?.pingMs ?? null,
          isHost: false,
          connected: true,
          status: 'alive',
          health: 100,
          maxHealth: 100,
          shield: 0,
          downTimer: 0,
        });
      }

      this.transport.sendTo(peerId, MSG.WELCOME, {
        peerId,
        hostId: this.localId,
        mapId: this.mapId,
        difficulty: this.difficulty,
        allowLateJoin: this.allowLateJoin,
        inMatch: isLateJoin,
        players: this.players,
      }, true);
      this._broadcastRoomState();
      this._emit();
      if (isLateJoin) this.onLateJoinPeer?.(peerId);
      return;
    }

    // Solo el anfitrión reenvía STATE / FIRE del cliente al resto con el id autenticado del emisor
    if (msg.t === MSG.STATE || msg.t === MSG.FIRE) {
      if (this.status !== 'playing') return;
      if (msg.t === MSG.STATE) {
        const p = this.players.find((pl) => pl.id === peerId);
        if (p) {
          p.health = msg.health;
          p.maxHealth = msg.maxHealth;
          p.shield = msg.shield;
        }
      }
      const relayed = { ...msg, id: peerId };
      this.transport.broadcast(msg.t, relayed, {
        reliable: msg.t === MSG.FIRE,
        excludeId: peerId,
      });
      this.onGameMessage?.(peerId, relayed);
      return;
    }

    // Solicitudes autoritativas de combate, botín, gambling, mapas y comunicación hacia el anfitrión
    if (
      msg.t === MSG.SHOT_REQ || msg.t === MSG.GRENADE_REQ || msg.t === MSG.LOOT_CLAIM ||
      msg.t === MSG.SLOT_REQ || msg.t === MSG.ROULETTE_BET || msg.t === MSG.ROULETTE_READY ||
      msg.t === MSG.PAID_CHEST_REQ || msg.t === MSG.PERK_REROLL_REQ || msg.t === MSG.PERK_PICK ||
      msg.t === MSG.MAP_LOADED || msg.t === MSG.PING_MARKER || msg.t === MSG.QUICK_CHAT
    ) {
      if (this.status !== 'playing') return;
      this.onGameMessage?.(peerId, msg);
    }
  }

  _handleClientMessage(peerId, msg) {
    if (peerId !== this.hostId) return;
    switch (msg.t) {
      case MSG.WELCOME:
        this.mapId = msg.mapId;
        this.difficulty = msg.difficulty;
        this.allowLateJoin = msg.allowLateJoin !== false;
        this.players = msg.players;
        this.status = msg.inMatch ? 'playing' : 'lobby';
        this._pendingJoinResolve?.();
        this._emit();
        break;

      case MSG.JOIN_REJECT:
        this._pendingJoinReject?.(msg.code || 'CONEXION_FALLIDA');
        break;

      case MSG.ROOM_STATE: {
        const prevMap = new Map(this.players.map((p) => [p.id, p]));
        this.mapId = msg.mapId;
        this.difficulty = msg.difficulty;
        this.allowLateJoin = msg.allowLateJoin !== false;
        this.status = msg.status;
        this.players = msg.players;
        const curIds = new Set(this.players.map((p) => p.id));
        for (const [id, oldP] of prevMap) {
          if (!curIds.has(id) && id !== this.localId) this.onPeerLeft?.(id, oldP?.name ?? null);
        }
        this._emit();
        break;
      }

      case MSG.LATE_JOIN_STATE:
        this.currentRunId = msg.runId ?? this.currentRunId;
        this.mapId = msg.mapId;
        this.difficulty = msg.difficulty;
        this.status = 'playing';
        this._emit();
        this.onLateJoinStart?.(msg);
        break;

      case MSG.START_GAME:
        this.currentRunId = msg.runId ?? null;
        this.mapId = msg.mapId;
        this.difficulty = msg.difficulty;
        this.status = 'playing';
        for (const p of this.players) {
          p.status = 'alive';
          p.downTimer = 0;
        }
        this._emit();
        this.onGameStart?.(msg);
        break;

      case MSG.STATE:
      case MSG.FIRE:
        if (this.status === 'playing' && msg.id && msg.id !== this.localId) {
          if (msg.t === MSG.STATE) {
            const p = this.players.find((pl) => pl.id === msg.id);
            if (p) {
              p.health = msg.health;
              p.maxHealth = msg.maxHealth;
              p.shield = msg.shield;
            }
          }
          this.onGameMessage?.(msg.id, msg);
        }
        break;

      default:
        // Todos los mensajes autoritativos del anfitrión en partida (enemigos, daño, botín, oleadas...)
        if (this.status === 'playing') {
          this.onGameMessage?.(peerId, msg);
        }
        break;
    }
  }

  _broadcastRoomState() {
    if (!this.isHost) return;
    this.transport.broadcast(MSG.ROOM_STATE, {
      mapId: this.mapId,
      difficulty: this.difficulty,
      status: this.status === 'playing' ? 'playing' : 'lobby',
      allowLateJoin: this.allowLateJoin,
      players: this.players,
    }, { reliable: true });
  }

  _startPingSync() {
    clearInterval(this._pingSyncTimer);
    this._pingSyncTimer = setInterval(() => {
      if (!this.isHost || !this.inRoom) return;
      let changed = false;
      for (const p of this.players) {
        if (p.isHost) continue;
        const peer = this.transport.peers.get(p.id);
        const ping = peer?.pingMs ?? null;
        if (ping !== p.pingMs) {
          p.pingMs = ping;
          changed = true;
        }
      }
      if (changed) {
        if (this.status === 'lobby') this._broadcastRoomState();
        this._emit();
      }
    }, 2000);
  }

  // ----------------------------------------------------------- envío y métricas
  sendState(state) {
    if (!this.inRoom) return;
    if (this.isHost) {
      this.transport.broadcast(MSG.STATE, { ...state, id: this.localId }, { reliable: false });
    } else if (this.hostId) {
      this.transport.sendTo(this.hostId, MSG.STATE, state, false);
    }
  }

  sendFire(fireEvent) {
    if (!this.inRoom) return;
    if (this.isHost) {
      this.transport.broadcast(MSG.FIRE, { ...fireEvent, id: this.localId }, { reliable: true });
    } else if (this.hostId) {
      this.transport.sendTo(this.hostId, MSG.FIRE, fireEvent, true);
    }
  }

  sendToHost(type, payload = {}, reliable = true) {
    if (!this.inRoom || this.isHost || !this.hostId) return false;
    return this.transport.sendTo(this.hostId, type, payload, reliable);
  }

  sendToPeer(peerId, type, payload = {}, reliable = true) {
    if (!this.inRoom || !this.isHost) return false;
    return this.transport.sendTo(peerId, type, payload, reliable);
  }

  broadcastHost(type, payload = {}, opts = { reliable: true }) {
    if (!this.inRoom || !this.isHost) return;
    this.transport.broadcast(type, payload, opts);
  }

  getHostSilenceMs() {
    if (this.isHost || !this.hostId) return 0;
    const peer = this.transport.peers.get(this.hostId);
    if (!peer) return 0;
    return Math.max(0, Date.now() - peer.lastSeen);
  }

  getDebugStats() {
    const hostPeer = !this.isHost && this.hostId ? this.transport.peers.get(this.hostId) : null;
    const pingMs = this.isHost ? this.transport.getAveragePingMs() : (hostPeer?.pingMs ?? null);
    return {
      active: this.inRoom,
      role: this.isHost ? 'ANFITRIÓN' : 'CLIENTE',
      players: this.players.length,
      peers: this.transport.getConnectedPeerCount(),
      pingMs,
      msgPerSec: this.transport.stats.msgPerSec,
      bytesPerSec: this.transport.stats.bytesPerSec,
    };
  }
}
