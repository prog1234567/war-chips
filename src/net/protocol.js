// =============================================================
//  protocol.js: constantes, tipos de mensaje y validación estricta
//  del protocolo cooperativo WebRTC (Fase 1 + Fase 2 combate).
// =============================================================

import pkg from '../../package.json' with { type: 'json' };
import { ENEMIES } from '../config/enemies.js';
import { WEAPONS } from '../config/weapons.js';

export const PROTOCOL_VERSION = 2;
export const APP_VERSION = String(pkg.version ?? '0.1.0');

export const MAX_PLAYERS = 4;
export const MIN_PLAYERS = 2;
export const SEND_RATE_HZ = 20; // 15-20 Hz (cada 50 ms)
export const MAX_MSG_BYTES = 8192;
export const MAX_MSG_PER_SEC = 100;
export const HEARTBEAT_INTERVAL_MS = 2000;
export const PEER_TIMEOUT_MS = 9000;

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin O/0/I/1
export const ROOM_CODE_LENGTH = 5;

export const PLAYER_COLORS = ['#4fb4ff', '#7dff6a', '#ffd23a', '#ff6bd6'];
export const DIFFICULTIES = ['easy', 'normal', 'hard', 'extreme'];
export const PLAYER_STATUSES = ['alive', 'downed', 'dead'];

export const ENEMY_TYPES = Object.keys(ENEMIES.types);
export const ENEMY_TYPE_TO_IDX = new Map(ENEMY_TYPES.map((k, i) => [k, i]));
export const VALID_WEAPON_IDS = new Set(Object.keys(WEAPONS.types));
export const VALID_RARITIES = new Set(['common', 'rare', 'epic', 'legendary']);
export const VALID_BULLET_STYLES = new Set(['normal', 'sniper', 'drone']);
export const VALID_HIT_KINDS = new Set(['normal', 'crit', 'head', 'blocked', 'burn', 'shock']);

export const MSG = Object.freeze({
  // Sala / Lobby
  HELLO: 'hello',
  WELCOME: 'welcome',
  JOIN_REJECT: 'join_reject',
  ROOM_STATE: 'room_state',
  START_GAME: 'start_game',
  PING: 'ping',
  PONG: 'pong',
  LEAVE: 'leave',

  // Jugadores y estado
  STATE: 'state',
  FIRE: 'fire',
  PLAYER_DAMAGE: 'player_damage',
  PLAYER_DOWNED: 'player_downed',
  PLAYER_REVIVED: 'player_revived',
  PLAYER_DIED: 'player_died',
  PLAYER_RESPAWN: 'player_respawn',

  // Oleadas y enemigos
  WAVE_STATE: 'wave_state',
  ENEMIES_SNAP: 'enemies_snap',
  ENEMY_SHOOT: 'enemy_shoot',
  ENEMY_GRENADE: 'enemy_grenade',
  ENEMY_EXPLODE: 'enemy_explode',
  SHOT_REQ: 'shot_req',
  GRENADE_REQ: 'grenade_req',
  HIT_RESULT: 'hit_result',
  ENEMY_KILL: 'enemy_kill',

  // Economía, botín, combo grupal y fin
  COIN_DROP: 'coin_drop',
  COIN_COLLECTED: 'coin_collected',
  COIN_GRANT: 'coin_grant',
  LOOT_SPAWN: 'loot_spawn',
  LOOT_CLAIM: 'loot_claim',
  LOOT_CLAIMED: 'loot_claimed',
  LOOT_GRANT: 'loot_grant',
  TEAM_COMBO: 'team_combo',
  TEAM_MSG: 'team_msg',
  GAME_OVER: 'game_over',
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

export function isIntInRange(v, min, max) {
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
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
    status: PLAYER_STATUSES.includes(p.status) ? p.status : 'alive',
    health: isFiniteNum(p.health, 0, 2000) ? Math.round(p.health) : 100,
    maxHealth: isFiniteNum(p.maxHealth, 1, 2000) ? Math.round(p.maxHealth) : 100,
    shield: isFiniteNum(p.shield, 0, 2000) ? Math.round(p.shield) : 0,
    downTimer: isFiniteNum(p.downTimer, 0, 120) ? Number(p.downTimer.toFixed(1)) : 0,
  };
}

function validateEnemyTuple(e) {
  // [id, typeIdx, x, y, z, yaw, hp, maxHp, flags]
  if (!Array.isArray(e) || e.length !== 9) return null;
  const [id, typeIdx, x, y, z, yaw, hp, maxHp, flags] = e;
  if (!isIntInRange(id, 1, 1_000_000_000)) return null;
  if (!isIntInRange(typeIdx, 0, ENEMY_TYPES.length - 1)) return null;
  if (!isFiniteNum(x, -250, 250) || !isFiniteNum(y, -20, 80) || !isFiniteNum(z, -250, 250)) return null;
  if (!isFiniteNum(yaw, -100, 100)) return null;
  if (!isFiniteNum(hp, 0, 5_000_000) || !isFiniteNum(maxHp, 1, 5_000_000)) return null;
  if (!isIntInRange(flags, 0, 255)) return null;
  return [id, typeIdx, x, y, z, yaw, hp, maxHp, flags];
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
      const status = PLAYER_STATUSES.includes(obj.status) ? obj.status : 'alive';
      const health = isFiniteNum(obj.health, 0, 2000) ? Math.round(obj.health) : 100;
      const maxHealth = isFiniteNum(obj.maxHealth, 1, 2000) ? Math.round(obj.maxHealth) : 100;
      const shield = isFiniteNum(obj.shield, 0, 2000) ? Math.round(obj.shield) : 0;
      const revivingId = obj.revivingId != null && typeof obj.revivingId === 'string' && ID_RE.test(obj.revivingId)
        ? obj.revivingId : null;
      return {
        v: PROTOCOL_VERSION,
        t: MSG.STATE,
        id: obj.id,
        x: obj.x, y: obj.y, z: obj.z,
        yaw: obj.yaw, pitch: obj.pitch,
        crouch: Boolean(obj.crouch),
        dash: Boolean(obj.dash),
        speed: obj.speed,
        weaponId: obj.weaponId,
        status, health, maxHealth, shield, revivingId,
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

    case MSG.SHOT_REQ: {
      if (typeof obj.weaponId !== 'string' || !VALID_WEAPON_IDS.has(obj.weaponId)) return null;
      if (!isFiniteNum(obj.ox, -250, 250) || !isFiniteNum(obj.oy, -20, 80) || !isFiniteNum(obj.oz, -250, 250)) return null;
      if (!isFiniteNum(obj.dx, -1.1, 1.1) || !isFiniteNum(obj.dy, -1.1, 1.1) || !isFiniteNum(obj.dz, -1.1, 1.1)) return null;
      if (!Array.isArray(obj.hits) || obj.hits.length > 24) return null;
      const hits = [];
      for (const h of obj.hits) {
        if (!h || typeof h !== 'object') return null;
        if (!isIntInRange(h.eid, 1, 1_000_000_000)) return null;
        if (h.part !== 'body' && h.part !== 'head') return null;
        if (!isFiniteNum(h.hx, -250, 250) || !isFiniteNum(h.hy, -20, 80) || !isFiniteNum(h.hz, -250, 250)) return null;
        hits.push({ eid: h.eid, part: h.part, hx: h.hx, hy: h.hy, hz: h.hz });
      }
      const charge = isFiniteNum(obj.charge, 0, 10) ? obj.charge : 1;
      const lastBullet = Boolean(obj.lastBullet);
      return {
        v: PROTOCOL_VERSION,
        t: MSG.SHOT_REQ,
        weaponId: obj.weaponId,
        ox: obj.ox, oy: obj.oy, oz: obj.oz,
        dx: obj.dx, dy: obj.dy, dz: obj.dz,
        hits,
        charge,
        lastBullet,
      };
    }

    case MSG.GRENADE_REQ: {
      if (typeof obj.weaponId !== 'string' || !VALID_WEAPON_IDS.has(obj.weaponId)) return null;
      if (!isFiniteNum(obj.ox, -250, 250) || !isFiniteNum(obj.oy, -20, 80) || !isFiniteNum(obj.oz, -250, 250)) return null;
      if (!isFiniteNum(obj.dx, -1.1, 1.1) || !isFiniteNum(obj.dy, -1.1, 1.1) || !isFiniteNum(obj.dz, -1.1, 1.1)) return null;
      return {
        v: PROTOCOL_VERSION,
        t: MSG.GRENADE_REQ,
        weaponId: obj.weaponId,
        ox: obj.ox, oy: obj.oy, oz: obj.oz,
        dx: obj.dx, dy: obj.dy, dz: obj.dz,
      };
    }

    case MSG.HIT_RESULT: {
      if (typeof obj.targetId !== 'string' || !ID_RE.test(obj.targetId)) return null;
      if (!isIntInRange(obj.eid, 1, 1_000_000_000)) return null;
      if (!isFiniteNum(obj.dealt, 0, 1_000_000)) return null;
      if (!isFiniteNum(obj.x, -250, 250) || !isFiniteNum(obj.y, -20, 80) || !isFiniteNum(obj.z, -250, 250)) return null;
      if (!VALID_HIT_KINDS.has(obj.kind)) return null;
      return {
        v: PROTOCOL_VERSION,
        t: MSG.HIT_RESULT,
        targetId: obj.targetId,
        eid: obj.eid,
        dealt: Math.round(obj.dealt),
        x: obj.x, y: obj.y, z: obj.z,
        kind: obj.kind,
        killed: Boolean(obj.killed),
      };
    }

    case MSG.WAVE_STATE: {
      if (!isIntInRange(obj.wave, 0, 10000)) return null;
      if (!['intermission', 'spawning', 'fighting'].includes(obj.state)) return null;
      if (!isIntInRange(obj.remaining, 0, 10000)) return null;
      if (!isFiniteNum(obj.timer, 0, 120)) return null;
      const labels = Array.isArray(obj.labels)
        ? obj.labels.slice(0, 8).map((s) => String(s).slice(0, 32))
        : [];
      return {
        v: PROTOCOL_VERSION,
        t: MSG.WAVE_STATE,
        wave: obj.wave,
        state: obj.state,
        remaining: obj.remaining,
        timer: Number(obj.timer.toFixed(1)),
        hasBoss: Boolean(obj.hasBoss),
        labels,
      };
    }

    case MSG.ENEMIES_SNAP: {
      if (!isIntInRange(obj.seq, 0, 1_000_000_000)) return null;
      if (!Array.isArray(obj.enemies) || obj.enemies.length > 64) return null;
      const enemies = [];
      for (const item of obj.enemies) {
        const t = validateEnemyTuple(item);
        if (!t) return null;
        enemies.push(t);
      }
      return { v: PROTOCOL_VERSION, t: MSG.ENEMIES_SNAP, seq: obj.seq, enemies };
    }

    case MSG.ENEMY_SHOOT: {
      if (!isIntInRange(obj.eid, 1, 1_000_000_000)) return null;
      if (!isFiniteNum(obj.ox, -250, 250) || !isFiniteNum(obj.oy, -20, 80) || !isFiniteNum(obj.oz, -250, 250)) return null;
      if (!isFiniteNum(obj.dx, -1.1, 1.1) || !isFiniteNum(obj.dy, -1.1, 1.1) || !isFiniteNum(obj.dz, -1.1, 1.1)) return null;
      if (!isFiniteNum(obj.speed, 1, 300) || !isFiniteNum(obj.damage, 0, 5000)) return null;
      const style = VALID_BULLET_STYLES.has(obj.style) ? obj.style : 'normal';
      return {
        v: PROTOCOL_VERSION,
        t: MSG.ENEMY_SHOOT,
        eid: obj.eid,
        ox: obj.ox, oy: obj.oy, oz: obj.oz,
        dx: obj.dx, dy: obj.dy, dz: obj.dz,
        speed: obj.speed,
        damage: Math.round(obj.damage),
        style,
      };
    }

    case MSG.ENEMY_GRENADE: {
      if (!isFiniteNum(obj.ox, -250, 250) || !isFiniteNum(obj.oy, -20, 80) || !isFiniteNum(obj.oz, -250, 250)) return null;
      if (!isFiniteNum(obj.tx, -250, 250) || !isFiniteNum(obj.tz, -250, 250)) return null;
      if (!isIntInRange(obj.typeIdx, 0, ENEMY_TYPES.length - 1)) return null;
      return {
        v: PROTOCOL_VERSION,
        t: MSG.ENEMY_GRENADE,
        ox: obj.ox, oy: obj.oy, oz: obj.oz,
        tx: obj.tx, tz: obj.tz,
        typeIdx: obj.typeIdx,
      };
    }

    case MSG.ENEMY_EXPLODE: {
      if (!isFiniteNum(obj.x, -250, 250) || !isFiniteNum(obj.y, -20, 80) || !isFiniteNum(obj.z, -250, 250)) return null;
      if (!isFiniteNum(obj.radius, 0.2, 40)) return null;
      return { v: PROTOCOL_VERSION, t: MSG.ENEMY_EXPLODE, x: obj.x, y: obj.y, z: obj.z, radius: obj.radius, big: Boolean(obj.big) };
    }

    case MSG.ENEMY_KILL: {
      if (!isIntInRange(obj.eid, 1, 1_000_000_000)) return null;
      const killerId = obj.killerId != null && typeof obj.killerId === 'string' && ID_RE.test(obj.killerId) ? obj.killerId : null;
      if (!isFiniteNum(obj.dx, -5, 5) || !isFiniteNum(obj.dz, -5, 5)) return null;
      return {
        v: PROTOCOL_VERSION,
        t: MSG.ENEMY_KILL,
        eid: obj.eid,
        killerId,
        dx: obj.dx,
        dz: obj.dz,
        rewarded: Boolean(obj.rewarded),
      };
    }

    case MSG.PLAYER_DAMAGE: {
      if (typeof obj.targetId !== 'string' || !ID_RE.test(obj.targetId)) return null;
      if (!isFiniteNum(obj.amount, 0.1, 2000)) return null;
      const kx = isFiniteNum(obj.kx, -2, 2) ? obj.kx : 0;
      const kz = isFiniteNum(obj.kz, -2, 2) ? obj.kz : 0;
      const kforce = isFiniteNum(obj.kforce, 0, 40) ? obj.kforce : 0;
      return { v: PROTOCOL_VERSION, t: MSG.PLAYER_DAMAGE, targetId: obj.targetId, amount: obj.amount, kx, kz, kforce };
    }

    case MSG.PLAYER_DOWNED: {
      if (typeof obj.targetId !== 'string' || !ID_RE.test(obj.targetId)) return null;
      if (!isFiniteNum(obj.downTimer, 0, 120)) return null;
      return { v: PROTOCOL_VERSION, t: MSG.PLAYER_DOWNED, targetId: obj.targetId, downTimer: obj.downTimer };
    }

    case MSG.PLAYER_REVIVED: {
      if (typeof obj.targetId !== 'string' || !ID_RE.test(obj.targetId)) return null;
      if (typeof obj.reviverId !== 'string' || !ID_RE.test(obj.reviverId)) return null;
      if (!isFiniteNum(obj.healthFrac, 0.05, 1)) return null;
      return { v: PROTOCOL_VERSION, t: MSG.PLAYER_REVIVED, targetId: obj.targetId, reviverId: obj.reviverId, healthFrac: obj.healthFrac };
    }

    case MSG.PLAYER_DIED: {
      if (typeof obj.targetId !== 'string' || !ID_RE.test(obj.targetId)) return null;
      return { v: PROTOCOL_VERSION, t: MSG.PLAYER_DIED, targetId: obj.targetId };
    }

    case MSG.PLAYER_RESPAWN: {
      if (typeof obj.targetId !== 'string' || !ID_RE.test(obj.targetId)) return null;
      if (!isFiniteNum(obj.x, -250, 250) || !isFiniteNum(obj.z, -250, 250) || !isFiniteNum(obj.yaw, -100, 100)) return null;
      if (!isFiniteNum(obj.healthFrac, 0.05, 1)) return null;
      return { v: PROTOCOL_VERSION, t: MSG.PLAYER_RESPAWN, targetId: obj.targetId, x: obj.x, z: obj.z, yaw: obj.yaw, healthFrac: obj.healthFrac };
    }

    case MSG.COIN_DROP: {
      if (!isIntInRange(obj.cid, 1, 1_000_000_000)) return null;
      if (!isFiniteNum(obj.x, -250, 250) || !isFiniteNum(obj.y, -10, 50) || !isFiniteNum(obj.z, -250, 250)) return null;
      if (!isIntInRange(obj.count, 1, 100) || !isIntInRange(obj.value, 1, 50)) return null;
      return { v: PROTOCOL_VERSION, t: MSG.COIN_DROP, cid: obj.cid, x: obj.x, y: obj.y, z: obj.z, count: obj.count, value: obj.value };
    }

    case MSG.COIN_COLLECTED: {
      if (!isIntInRange(obj.cid, 1, 1_000_000_000)) return null;
      if (typeof obj.collectorId !== 'string' || !ID_RE.test(obj.collectorId)) return null;
      return { v: PROTOCOL_VERSION, t: MSG.COIN_COLLECTED, cid: obj.cid, collectorId: obj.collectorId };
    }

    case MSG.COIN_GRANT: {
      if (typeof obj.targetId !== 'string' || !ID_RE.test(obj.targetId)) return null;
      if (!isIntInRange(obj.amount, 1, 5000)) return null;
      return { v: PROTOCOL_VERSION, t: MSG.COIN_GRANT, targetId: obj.targetId, amount: obj.amount };
    }

    case MSG.LOOT_SPAWN: {
      if (!isIntInRange(obj.lid, 1, 1_000_000_000)) return null;
      if (!isFiniteNum(obj.x, -250, 250) || !isFiniteNum(obj.z, -250, 250)) return null;
      if (!VALID_RARITIES.has(obj.rarity)) return null;
      return { v: PROTOCOL_VERSION, t: MSG.LOOT_SPAWN, lid: obj.lid, x: obj.x, z: obj.z, rarity: obj.rarity };
    }

    case MSG.LOOT_CLAIM: {
      if (!isIntInRange(obj.lid, 1, 1_000_000_000)) return null;
      return { v: PROTOCOL_VERSION, t: MSG.LOOT_CLAIM, lid: obj.lid };
    }

    case MSG.LOOT_CLAIMED: {
      if (!isIntInRange(obj.lid, 1, 1_000_000_000)) return null;
      if (typeof obj.claimerId !== 'string' || !ID_RE.test(obj.claimerId)) return null;
      return { v: PROTOCOL_VERSION, t: MSG.LOOT_CLAIMED, lid: obj.lid, claimerId: obj.claimerId };
    }

    case MSG.LOOT_GRANT: {
      if (typeof obj.targetId !== 'string' || !ID_RE.test(obj.targetId)) return null;
      if (!isIntInRange(obj.lid, 1, 1_000_000_000)) return null;
      if (!VALID_RARITIES.has(obj.rarity)) return null;
      if (typeof obj.rewardType !== 'string' || obj.rewardType.length > 32) return null;
      return { v: PROTOCOL_VERSION, t: MSG.LOOT_GRANT, targetId: obj.targetId, lid: obj.lid, rarity: obj.rarity, rewardType: obj.rewardType };
    }

    case MSG.TEAM_COMBO: {
      if (!isIntInRange(obj.count, 0, 100000) || !isIntInRange(obj.tier, 0, 20)) return null;
      if (!isFiniteNum(obj.timer, 0, 30) || !isFiniteNum(obj.maxTimer, 0.1, 30)) return null;
      return { v: PROTOCOL_VERSION, t: MSG.TEAM_COMBO, count: obj.count, tier: obj.tier, timer: obj.timer, maxTimer: obj.maxTimer };
    }

    case MSG.TEAM_MSG: {
      if (typeof obj.text !== 'string' || obj.text.length > 120) return null;
      const color = typeof obj.color === 'string' && /^#[0-9a-f]{6}$/i.test(obj.color) ? obj.color : '#ffd23a';
      return { v: PROTOCOL_VERSION, t: MSG.TEAM_MSG, text: sanitizeName(obj.text, '').slice(0, 100) || obj.text.slice(0, 100), color };
    }

    case MSG.GAME_OVER: {
      if (!isIntInRange(obj.wave, 0, 10000) || !isIntInRange(obj.durationS, 0, 86400)) return null;
      const reason = typeof obj.reason === 'string' ? obj.reason.slice(0, 32) : 'death';
      const teamBestCombo = isIntInRange(obj.teamBestCombo, 0, 100000) ? obj.teamBestCombo : 0;
      return { v: PROTOCOL_VERSION, t: MSG.GAME_OVER, wave: obj.wave, durationS: obj.durationS, reason, teamBestCombo };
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
