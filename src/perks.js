// =============================================================
//  PerkSystem: mejoras roguelike de la partida, sinergias, reliquias y
//  maldiciones. Solo calcula el estado (stats y flags); main.js aplica
//  los efectos a los sistemas. Los datos están en src/config/perks.js.
// =============================================================

import { CONFIG } from './config.js';
import { pickWeighted } from './weaponRarity.js';

/**
 * Estadísticas que pueden modificar mejoras, reliquias y maldiciones.
 * Claves que terminan en "Mul" se multiplican; el resto se suman.
 */
export const STAT_DEFAULTS = {
  maxHealth: 0, maxHealthMul: 1, regen: 0, regenMul: 1, regenDelayMul: 1,
  critChance: 0, critMul: 0, damageMul: 1, fireRateMul: 1, reloadMul: 1, magazineMul: 1,
  moveSpeedMul: 1, dashCooldownMul: 1, lifesteal: 0, chipsPerKill: 0, chipMul: 1, doubleCoinChance: 0,
  extraJumps: 0, explosiveChance: 0, explosiveRadiusMul: 1, gadgetCooldownMul: 1, magnetMul: 1,
  damageTakenMul: 1, executeBonus: 0, berserk: 0, pierce: 0, slotCostMul: 1,
  enemyHealthMul: 1, enemyDamageMul: 1, enemySpeedMul: 1, enemyCountMul: 1,
};

const isMul = (k) => k.endsWith('Mul');

export class PerkSystem {
  constructor() {
    this.onChange = null; // () => void   (main.js reaplica los efectos)
    this.stats = { ...STAT_DEFAULTS };
    this.reset();
  }

  reset() {
    this.owned = new Map();   // id → acumulaciones
    this.relics = new Set();
    this.curses = new Set();
    this.synergies = new Set();
    this.flags = new Set();
    this.phoenixUsed = false;
    this.recompute();
  }

  stacks(id) { return this.owned.get(id) ?? 0; }
  hasFlag(flag) { return this.flags.has(flag); }

  /** Aplica un bloque de efectos `times` veces sobre stats. */
  static applyEffects(stats, effects, times = 1) {
    for (const [k, v] of Object.entries(effects ?? {})) {
      if (!(k in stats)) continue;
      if (isMul(k)) stats[k] *= Math.pow(v, times);
      else stats[k] += v * times;
    }
  }

  /** Recalcula stats, sinergias y flags a partir de lo que tienes. */
  recompute() {
    // Se muta el mismo objeto: otros sistemas guardan la referencia (weapons.stats)
    for (const k of Object.keys(this.stats)) delete this.stats[k];
    Object.assign(this.stats, STAT_DEFAULTS);
    const s = this.stats;
    for (const [id, n] of this.owned) PerkSystem.applyEffects(s, CONFIG.perks.list[id]?.effects, n);

    const before = new Set(this.synergies);
    this.synergies.clear();
    for (const [id, syn] of Object.entries(CONFIG.perks.synergies)) {
      if (syn.requires.every((r) => this.owned.has(r))) {
        this.synergies.add(id);
        PerkSystem.applyEffects(s, syn.effects);
      }
    }
    this.flags.clear();
    for (const id of this.relics) {
      const r = CONFIG.relics[id];
      PerkSystem.applyEffects(s, r.effects);
      for (const f of r.flags ?? []) this.flags.add(f);
    }
    for (const id of this.curses) PerkSystem.applyEffects(s, CONFIG.curses[id].effects);
    return [...this.synergies].filter((id) => !before.has(id));
  }

  /**
   * Añade una mejora, reliquia o maldición.
   * @param {'perk'|'relic'|'curse'} kind
   * @returns {string[]} sinergias recién activadas
   */
  add(kind, id) {
    if (kind === 'perk') this.owned.set(id, this.stacks(id) + 1);
    else if (kind === 'relic') this.relics.add(id);
    else if (kind === 'curse') this.curses.add(id);
    const newSyn = this.recompute();
    this.onChange?.();
    return newSyn;
  }

  /** Mejoras que aún se pueden coger (no al máximo de acumulaciones). */
  availablePerks() {
    return Object.entries(CONFIG.perks.list).filter(([id, p]) => this.stacks(id) < (p.maxStacks ?? 1));
  }

  /**
   * Cartas para elegir.
   * @param {{count?: number, rarityBoost?: number, allowRelic?: boolean}} opts
   * @returns {Array<{kind: 'perk'|'relic', id: string, def: object}>}
   */
  rollChoices({ count = CONFIG.perks.picker.choices, rarityBoost = 1, allowRelic = true } = {}) {
    const rarOrder = Object.keys(CONFIG.perks.rarities);
    const out = [];
    const taken = new Set();
    let relicOffered = false;
    for (let i = 0; i < count; i++) {
      const relicPool = Object.keys(CONFIG.relics).filter((id) => !this.relics.has(id) && !taken.has(`relic:${id}`));
      if (allowRelic && !relicOffered && relicPool.length && Math.random() < CONFIG.perks.picker.relicChance) {
        const id = relicPool[Math.floor(Math.random() * relicPool.length)];
        out.push({ kind: 'relic', id, def: CONFIG.relics[id] });
        taken.add(`relic:${id}`);
        relicOffered = true;
        continue;
      }
      const pool = this.availablePerks().filter(([id]) => !taken.has(`perk:${id}`));
      if (!pool.length) break;
      const id = pickWeighted(pool.map(([pid, p]) => {
        const r = CONFIG.perks.rarities[p.rarity];
        const tier = Math.max(0, rarOrder.indexOf(p.rarity));
        // Las que completan una sinergia salen un poco más
        const synergy = Object.values(CONFIG.perks.synergies)
          .some((sy) => sy.requires.includes(pid) && sy.requires.some((q) => q !== pid && this.owned.has(q)));
        return [pid, (r?.weight ?? 1) * Math.pow(rarityBoost, tier) * (synergy ? 1.6 : 1)];
      }));
      out.push({ kind: 'perk', id, def: CONFIG.perks.list[id] });
      taken.add(`perk:${id}`);
    }
    return out;
  }

  /** Una maldición al azar que aún no tengas (o null). */
  rollCurse() {
    const pool = Object.keys(CONFIG.curses).filter((id) => !this.curses.has(id));
    if (!pool.length) return null;
    const id = pool[Math.floor(Math.random() * pool.length)];
    return { kind: 'curse', id, def: CONFIG.curses[id] };
  }

  /** Una reliquia al azar que aún no tengas (o null). */
  rollRelic() {
    const pool = Object.keys(CONFIG.relics).filter((id) => !this.relics.has(id));
    if (!pool.length) return null;
    const id = pool[Math.floor(Math.random() * pool.length)];
    return { kind: 'relic', id, def: CONFIG.relics[id] };
  }

  /** Iconos para el HUD: mejoras (con acumulaciones), sinergias, reliquias y maldiciones. */
  hudList() {
    const out = [];
    for (const [id, n] of this.owned) {
      const p = CONFIG.perks.list[id];
      out.push({ kind: 'perk', icon: p.icon, name: p.name, stacks: n, color: CONFIG.perks.rarities[p.rarity]?.color });
    }
    for (const id of this.synergies) {
      const sy = CONFIG.perks.synergies[id];
      out.push({ kind: 'synergy', icon: sy.icon, name: sy.name, stacks: 1, color: '#7dff6a' });
    }
    for (const id of this.relics) {
      const r = CONFIG.relics[id];
      out.push({ kind: 'relic', icon: r.icon, name: r.name, stacks: 1, color: '#ffd23a' });
    }
    for (const id of this.curses) {
      const c = CONFIG.curses[id];
      out.push({ kind: 'curse', icon: c.icon, name: c.name, stacks: 1, color: '#ff4a3a' });
    }
    return out;
  }
}
