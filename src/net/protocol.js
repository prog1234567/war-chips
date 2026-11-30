// =============================================================
//  protocol.js: constantes, tipos de mensaje y validación estricta
//  del protocolo cooperativo WebRTC (Fase 1).
// =============================================================

import pkg from '../../package.json' with { type: 'json' };

export const PROTOCOL_VERSION = 1;
export const APP_VERSION = String(pkg.version ?? '0.1.0');

export const MAX_PLAYERS = 4;
export const MIN_PLAYERS = 2;
export const SEND_RATE_HZ = 20; // 15-20 Hz (cada 50 ms)
export const MAX_MSG_BYTES = 2048;
export const MAX_MSG_PER_SEC = 60;
export const HEARTBEAT_INTERVAL_MS = 2000;
export const PEER_TIMEOUT_MS = 9000;

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin O/0/I/1
export const ROOM_CODE_LENGTH = 5;

export const PLAYER_COLORS = ['#4fb4ff', '#7dff6a', '#ffd23a', '#ff6bd6'];
export const DIFFICULTIES = ['easy', 'normal', 'hard', 'extreme'];

export const MSG = Object.freeze({
  HELLO: 'hello',
  WELCOME: 'welcome',
  JOIN_REJECT: 'join_reject',
  ROOM_STATE: 'room_state',
  START_GAME: 'start_game',
  STATE: 'state',
  FIRE: 'fire',
  PING: 'ping',
  PONG: 'pong',
  LEAVE: 'leave',
});

const VALID_TYPES = new Set(Object.values(MSG));
const WEAPON_RE = /^[a-z0-9_]{1,24}$/i;
const ID_RE = /^[A-Za-z0-9_-]{1,48}$/;
const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

export function byteLengthOf(str) {
  if (encoder) return encoder.encode(str).length;
  return str.length * 2;
}

export function isFiniteNum(v, min = -Infinity, max = Infinity) {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
}

export function sanitizeName(name, fallback = 'Invitado') {
  const s = String(name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 20);
  return s || fallback;
}

export function normalizeRoomCode(code) {
  return String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, ROOM_CODE_LENGTH);
}

export function encodeMessage(type, payload = {}) {
  if (!VALID_TYPES.has(type)) throw new Error(`Tipo de mensaje desconocido: ${type}`);
  const raw = JSON.stringify({ v: PROTOCOL_VERSION, t: type, ...payload });
  if (byteLengthOf(raw) > MAX_MSG_BYTES) return null;
  return raw;
}

function validatePlayerEntry(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
  if (typeof p.id !== 'string' || !ID_RE.test(p.id)) return null;
  if (typeof p.name !== 'string') return null;
  const color = typeof p.color === 'string' && /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : PLAYER_COLORS[0];
  return {
    id: p.id,
    name: sanitizeName(p.name),
    isGuest: Boolean(p.isGuest),
    color,
    pingMs: isFiniteNum(p.pingMs, 0, 9999) ? Math.round(p.pingMs) : null,
    isHost: Boolean(p.isHost),
    connected: p.connected !== false,
  };
}

/**
 * Decodifica y valida un mensaje entrante. Devuelve null si supera el tamaño,
 * tiene JSON inválido, versión distinta o campos fuera de rango.
 */
export function decodeAndValidateMessage(raw) {
  if (typeof raw !== 'string' || !raw.length || byteLengthOf(raw) > MAX_MSG_BYTES) return null;
  let obj;
  try {
    obj = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  if (obj.v !== PROTOCOL_VERSION || typeof obj.t !== 'string' || !VALID_TYPES.has(obj.t)) return null;

  switch (obj.t) {
    case MSG.HELLO: {
      if (typeof obj.appVersion !== 'string' || obj.appVersion.length > 24) return null;
      if (typeof obj.name !== 'string' || obj.name.length > 32) return null;
      return {
        v: PROTOCOL_VERSION,
        t: MSG.HELLO,
        appVersion: obj.appVersion,
        name: sanitizeName(obj.name),
        isGuest: Boolean(obj.isGuest),
      };
    }

    case MSG.WELCOME: {
      if (typeof obj.peerId !== 'string' || !ID_RE.test(obj.peerId)) return null;
      if (typeof obj.hostId !== 'string' || !ID_RE.test(obj.hostId)) return null;
      if (typeof obj.mapId !== 'string' || obj.mapId.length > 48) return null;
      if (!DIFFICULTIES.includes(obj.difficulty)) return null;
      if (!Array.isArray(obj.players) || obj.players.length > MAX_PLAYERS) return null;
      const players = obj.players.map(validatePlayerEntry).filter(Boolean);
      if (players.length !== obj.players.length) return null;
      return {
        v: PROTOCOL_VERSION,
        t: MSG.WELCOME,
        peerId: obj.peerId,
        hostId: obj.hostId,
        mapId: obj.mapId,
        difficulty: obj.difficulty,
        players,
      };
    }

    case MSG.JOIN_REJECT: {
      if (typeof obj.code !== 'string' || obj.code.length > 32) return null;
      return { v: PROTOCOL_VERSION, t: MSG.JOIN_REJECT, code: obj.code };
    }

    case MSG.ROOM_STATE: {
      if (typeof obj.mapId !== 'string' || obj.mapId.length > 48) return null;
      if (!DIFFICULTIES.includes(obj.difficulty)) return null;
      if (obj.status !== 'lobby' && obj.status !== 'playing') return null;
      if (!Array.isArray(obj.players) || obj.players.length > MAX_PLAYERS) return null;
      const players = obj.players.map(validatePlayerEntry).filter(Boolean);
      if (players.length !== obj.players.length) return null;
      return {
        v: PROTOCOL_VERSION,
        t: MSG.ROOM_STATE,
        mapId: obj.mapId,
        difficulty: obj.difficulty,
        status: obj.status,
        players,
      };
    }

    case MSG.START_GAME: {
      if (typeof obj.mapId !== 'string' || obj.mapId.length > 48) return null;
      if (!DIFFICULTIES.includes(obj.difficulty)) return null;
      const spawns = Array.isArray(obj.spawns) && obj.spawns.length <= MAX_PLAYERS
        ? obj.spawns.filter((s) => s && typeof s.id === 'string' && ID_RE.test(s.id) &&
            isFiniteNum(s.x, -250, 250) && isFiniteNum(s.z, -250, 250) && isFiniteNum(s.yaw, -100, 100))
            .map((s) => ({ id: s.id, x: s.x, z: s.z, yaw: s.yaw }))
        : [];
      return {
        v: PROTOCOL_VERSION,
        t: MSG.START_GAME,
        mapId: obj.mapId,
        difficulty: obj.difficulty,
        spawns,
      };
    }

    case MSG.STATE: {
      if (obj.id !== undefined && (typeof obj.id !== 'string' || !ID_RE.test(obj.id))) return null;
      if (!isFiniteNum(obj.x, -250, 250) || !isFiniteNum(obj.y, -20, 80) || !isFiniteNum(obj.z, -250, 250)) return null;
      if (!isFiniteNum(obj.yaw, -1000, 1000) || !isFiniteNum(obj.pitch, -2.5, 2.5)) return null;
      if (!isFiniteNum(obj.speed, 0, 80)) return null;
      if (typeof obj.weaponId !== 'string' || !WEAPON_RE.test(obj.weaponId)) return null;
      return {
        v: PROTOCOL_VERSION,
        t: MSG.STATE,
        id: obj.id,
        x: obj.x,
        y: obj.y,
        z: obj.z,
        yaw: obj.yaw,
        pitch: obj.pitch,
        crouch: Boolean(obj.crouch),
        dash: Boolean(obj.dash),
        speed: obj.speed,
        weaponId: obj.weaponId,
      };
    }

    case MSG.FIRE: {
      if (obj.id !== undefined && (typeof obj.id !== 'string' || !ID_RE.test(obj.id))) return null;
      if (!isFiniteNum(obj.ox, -250, 250) || !isFiniteNum(obj.oy, -20, 80) || !isFiniteNum(obj.oz, -250, 250)) return null;
      if (!isFiniteNum(obj.dx, -1.1, 1.1) || !isFiniteNum(obj.dy, -1.1, 1.1) || !isFiniteNum(obj.dz, -1.1, 1.1)) return null;
      if (!isFiniteNum(obj.range, 0.1, 400)) return null;
      if (typeof obj.weaponId !== 'string' || !WEAPON_RE.test(obj.weaponId)) return null;
      const color = Array.isArray(obj.color) && obj.color.length === 3 && obj.color.every((c) => isFiniteNum(c, 0, 10))
        ? obj.color
        : [2, 1.6, 0.9];
      return {
        v: PROTOCOL_VERSION,
        t: MSG.FIRE,
        id: obj.id,
        ox: obj.ox, oy: obj.oy, oz: obj.oz,
        dx: obj.dx, dy: obj.dy, dz: obj.dz,
        range: obj.range,
        weaponId: obj.weaponId,
        color,
      };
    }

    case MSG.PING:
    case MSG.PONG: {
      if (!isFiniteNum(obj.ts, 0, 1e14)) return null;
      return { v: PROTOCOL_VERSION, t: obj.t, ts: obj.ts };
    }

    case MSG.LEAVE: {
      const reason = typeof obj.reason === 'string' ? obj.reason.slice(0, 40) : 'left';
      return { v: PROTOCOL_VERSION, t: MSG.LEAVE, reason };
    }

    default:
      return null;
  }
}
