// =============================================================
//  Maps: registro de mapas de arena.
//
//  Cada mapa vive en su propio módulo (src/maps/<id>.js) y exporta:
//    id, nombre/name, descripcion/description, accent, thumb
//    unlockLevel, ground, wallColor, fogColor, fogDensity, sunDir
//    lighting, sky, enemyMix, ambience
//    spawns: { player, enemies[], bosses[], slots[], chests[] }
//    build(world, COLORS)   construye geometría, luces y props
//    dispose(world)         libera lo que haya creado
//
//  Añadir un mapa nuevo = crear el módulo, importarlo aquí y añadirlo
//  a MAPS. No hace falta tocar el resto del juego.
// =============================================================

import outpost from './maps/outpost.js';
import ruins from './maps/ruins.js';
import desert from './maps/desert.js';
import industrial from './maps/industrial.js';

export const MAPS = [outpost, ruins, desert, industrial];

const byId = new Map(MAPS.map((m) => [m.id, m]));
let lastMapId = null;

/** Devuelve un mapa por id (o el primero como fallback). */
export function getMap(id) {
  return byId.get(id) ?? MAPS[0];
}

/** Índice del mapa dentro del orden fijo de rotación. */
export function getMapIndex(id) {
  return MAPS.findIndex((m) => m.id === id);
}

/** Nivel mínimo para desbloquear un mapa. */
export function mapUnlockLevel(map) {
  return map.unlockLevel ?? 1;
}

/** Mapas desbloqueados para un nivel de jugador. */
export function unlockedMaps(level = 1) {
  return MAPS.filter((m) => mapUnlockLevel(m) <= level);
}

/**
 * Siguiente mapa de la rotación.
 * @param {string} currentId
 * @param {'fixed'|'random'} order
 * @param {string[]} [allowedIds] ids desbloqueados (si se omite, todos)
 */
export function nextMapId(currentId, order = 'fixed', allowedIds = null) {
  const allowed = MAPS.filter((m) => !allowedIds || allowedIds.includes(m.id));
  if (allowed.length === 0) return currentId;
  if (allowed.length === 1) return allowed[0].id;
  if (order === 'random') {
    const pool = allowed.filter((m) => m.id !== currentId);
    return (pool.length ? pool : allowed)[Math.floor(Math.random() * (pool.length || allowed.length))].id;
  }
  const start = Math.max(0, getMapIndex(currentId));
  for (let i = 1; i <= MAPS.length; i++) {
    const m = MAPS[(start + i) % MAPS.length];
    if (allowed.some((a) => a.id === m.id)) return m.id;
  }
  return allowed[0].id;
}

/** Elige un mapa aleatorio evitando repetir el inmediatamente anterior. */
export function pickRandomMap() {
  const pool = MAPS.length > 1 && lastMapId ? MAPS.filter((m) => m.id !== lastMapId) : MAPS;
  const chosen = pool[Math.floor(Math.random() * pool.length)];
  lastMapId = chosen.id;
  return chosen;
}
