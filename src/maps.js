import outpost from './maps/outpost.js';
import ruins from './maps/ruins.js';
import desert from './maps/desert.js';
import industrial from './maps/industrial.js';
import { createGeneratedMaps } from './maps/generator.js';

// reseed: true => cada partida genera un layout distinto aunque sea el mismo mapa
export const MAPS = [outpost, desert, industrial, ...createGeneratedMaps({ reseed: true })];

const byId = new Map(MAPS.map((m) => [m.id, m]));
const RECENT_MAX = 6;
const recent = [];
const remember = (id) => { recent.push(id); if (recent.length > RECENT_MAX) recent.shift(); };

export function getMap(id) { return byId.get(id) ?? MAPS[0]; }
export function getMapIndex(id) { return MAPS.findIndex((m) => m.id === id); }
export function mapUnlockLevel(map) { return map.unlockLevel ?? 1; }
export function unlockedMaps(level = 1) { return MAPS.filter((m) => mapUnlockLevel(m) <= level); }

/** Aleatorio evitando el actual y los últimos RECENT_MAX (si hay suficientes). */
function randomFrom(allowed, avoidId) {
  if (allowed.length === 0) return null;
  let pool = allowed.filter((m) => m.id !== avoidId && !recent.includes(m.id));
  if (!pool.length) pool = allowed.filter((m) => m.id !== avoidId);
  if (!pool.length) pool = allowed;
  return pool[Math.floor(Math.random() * pool.length)];
}

export function nextMapId(currentId, order = 'fixed', allowedIds = null) {
  const allowed = MAPS.filter((m) => !allowedIds || allowedIds.includes(m.id));
  if (allowed.length === 0) return currentId;
  if (allowed.length === 1) return allowed[0].id;

  if (order === 'random') {
    const chosen = randomFrom(allowed, currentId);
    remember(chosen.id);
    return chosen.id;
  }
  const start = Math.max(0, getMapIndex(currentId));
  for (let i = 1; i <= MAPS.length; i++) {
    const m = MAPS[(start + i) % MAPS.length];
    if (allowed.some((a) => a.id === m.id)) return m.id;
  }
  return allowed[0].id;
}

export function pickRandomMap(allowedIds = null) {
  const allowed = MAPS.filter((m) => !allowedIds || allowedIds.includes(m.id));
  const chosen = randomFrom(allowed.length ? allowed : MAPS, recent[recent.length - 1]);
  remember(chosen.id);
  return chosen;
}

/** Mapa inicial aleatorio según el nivel del jugador. */
export function pickStartMap(level = 1) {
  return pickRandomMap(unlockedMaps(level).map((m) => m.id));
}