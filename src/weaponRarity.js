// =============================================================
//  weaponRarity: sorteo de rareza, modificadores aleatorios y arma
//  de premio. Todo sale de CONFIG.weapons (rarities, modifiers, pools).
// =============================================================

import { CONFIG } from './config.js';

/** Sorteo ponderado sobre [[valor, peso], ...]. */
export function pickWeighted(entries) {
  let total = 0;
  for (const [, w] of entries) total += Math.max(0, w);
  if (total <= 0) return entries[0]?.[0];
  let r = Math.random() * total;
  for (const [v, w] of entries) {
    r -= Math.max(0, w);
    if (r <= 0) return v;
  }
  return entries[entries.length - 1][0];
}

/**
 * Rareza aleatoria.
 * @param {{minRarity?: string, boost?: number}} opts boost > 1 favorece las rarezas altas
 */
export function rollRarity({ minRarity = null, boost = 1 } = {}) {
  const W = CONFIG.weapons;
  const order = W.rarityOrder;
  const from = Math.max(0, minRarity ? order.indexOf(minRarity) : 0);
  const entries = order.slice(from).map((r) => [r, W.rarities[r].weight * Math.pow(boost, order.indexOf(r))]);
  return pickWeighted(entries);
}

/** Índice de rareza (para comparar). */
export const rarityRank = (r) => Math.max(0, CONFIG.weapons.rarityOrder.indexOf(r));

/**
 * Modificadores aleatorios según la rareza.
 * @returns {{ stats: object, traits: Set<string>, list: Array<{id, label, icon, value}> }}
 */
export function rollModifiers(rarity) {
  const W = CONFIG.weapons;
  const count = W.rarities[rarity]?.mods ?? 0;
  const stats = { damage: 0, fireRate: 0, magazine: 0, crit: 0 };
  const traits = new Set();
  const list = [];
  const usedGroups = new Set();
  const usedIds = new Set();
  for (let i = 0; i < count; i++) {
    const pool = Object.entries(W.modifiers).filter(([id, m]) =>
      !usedIds.has(id) && !(m.group && usedGroups.has(m.group)));
    if (!pool.length) break;
    const id = pickWeighted(pool.map(([k, m]) => [k, m.weight ?? 1]));
    const m = W.modifiers[id];
    usedIds.add(id);
    if (m.group) usedGroups.add(m.group);
    if (m.stat) {
      const [a, b] = m.range;
      const v = a + Math.random() * (b - a);
      stats[m.stat] += v;
      list.push({ id, label: `+${Math.round(v * 100)}% ${m.label}`, icon: m.icon, value: v });
    } else if (m.trait) {
      traits.add(m.trait);
      list.push({ id, label: m.label, icon: m.icon, value: 1 });
    }
  }
  return { stats, traits, list };
}

/**
 * Elige qué arma dar como premio.
 * Las experimentales solo salen con rareza épica o superior (o si se piden).
 */
export function pickPrizeWeapon({ rarity = 'common', experimental = false, exclude = [] } = {}) {
  const W = CONFIG.weapons;
  const highRarity = rarityRank(rarity) >= rarityRank('epic');
  let pool = W.prizePool;
  if (highRarity && (experimental || Math.random() < 0.3)) pool = W.experimentalPool;
  const missing = pool.filter((id) => !exclude.includes(id));
  const list = missing.length ? missing : pool;
  return list[Math.floor(Math.random() * list.length)];
}
