// =============================================================
//  PlayerShield: escudo del jugador por PUNTOS (sin tiempo).
//  Absorbe el daño antes que la vida y dura hasta romperse.
//  Se mantiene entre oleadas, cambios de mapa y pausas; solo se
//  vacía al romperse o al empezar una partida nueva (clear).
//  Valores en CONFIG.shield.
// =============================================================

import { CONFIG } from './config.js';

/**
 * Puntos de escudo de una fuente. Acepta:
 *   número ............ puntos exactos
 *   'small'|'medium'|'large' ... tamaño de CONFIG.shield.sizes
 *   { amount?, size?, rarity? } ... por orden de prioridad
 * Sin nada: CONFIG.shield.defaultAmount.
 */
export function shieldAmount(src) {
  const S = CONFIG.shield;
  if (typeof src === 'number') return src;
  if (typeof src === 'string') return S.sizes[src] ?? S.defaultAmount;
  if (src?.amount != null) return src.amount;
  if (src?.size) return S.sizes[src.size] ?? S.defaultAmount;
  if (src?.rarity && S.byRarity[src.rarity]) return S.sizes[S.byRarity[src.rarity]];
  return S.defaultAmount;
}

export class PlayerShield {
  constructor() {
    this.value = 0;      // puntos actuales
    this.capacity = 0;   // tamaño de la barra (el máximo alcanzado desde que se activó)
  }

  get active() { return this.value > 0; }

  get ratio() { return this.capacity > 0 ? this.value / this.capacity : 0; }

  /**
   * Da escudo según la regla de acumulación (CONFIG.shield.stacking):
   *   'add'    → suma los puntos al escudo actual, hasta maxAmount
   *   'refill' → rellena hasta los puntos del nuevo escudo (no suma)
   * @returns {number} puntos ganados realmente
   */
  add(amount) {
    const S = CONFIG.shield;
    const before = this.value;
    const target = S.stacking === 'refill' ? Math.max(this.value, amount) : this.value + amount;
    this.value = Math.min(S.maxAmount, Math.max(0, target));
    this.capacity = Math.max(this.capacity, this.value);
    return this.value - before;
  }

  /**
   * Consume escudo con un golpe.
   * @returns {{ absorbed: number, overflow: number, broke: boolean }}
   *   overflow = daño sobrante que pasa a la vida
   */
  absorb(damage) {
    if (!this.active || damage <= 0) return { absorbed: 0, overflow: damage, broke: false };
    const absorbed = Math.min(this.value, damage);
    this.value -= absorbed;
    const broke = this.value <= 0;
    if (broke) this.clear();
    return { absorbed, overflow: damage - absorbed, broke };
  }

  clear() {
    this.value = 0;
    this.capacity = 0;
  }
}
