// =============================================================
//  Combo: kills encadenadas en poco tiempo suben el contador y el
//  multiplicador de fichas. Si se acaba el tiempo, se pierde.
//  Solo lleva el estado; main.js reparte el juice (HUD, sonido, shake).
// =============================================================

import { CONFIG } from './config.js';

export class Combo {
  constructor() {
    this.reset();
  }

  reset() {
    this.count = 0;      // kills seguidas
    this.timer = 0;      // tiempo restante para la siguiente
    this.window = CONFIG.combo.window;
    this.best = 0;
  }

  /** Nivel 0 = x1, 1 = x2... (limitado por el multiplicador máximo). */
  get level() {
    const c = CONFIG.combo;
    return Math.min(c.maxMultiplier - 1, Math.floor(this.count / c.killsPerLevel));
  }

  get multiplier() { return this.count > 0 ? this.level + 1 : 1; }
  get active() { return this.count > 0; }
  get ratio() { return this.window > 0 ? this.timer / this.window : 0; }
  get ending() { return this.active && this.ratio < CONFIG.combo.endingWarning; }

  /**
   * Registra una kill.
   * @returns {{ count, level, levelUp, multiplier, streak: string|null, streakIndex: number }}
   */
  registerKill() {
    const c = CONFIG.combo;
    const prevLevel = this.active ? this.level : 0;
    this.count = this.timer > 0 ? this.count + 1 : 1;
    this.best = Math.max(this.best, this.count);

    // La ventana se acorta con el nivel: cuanto más alto, más presión
    this.window = Math.max(c.minWindow, c.window - this.level * c.windowDecayPerLevel);
    this.timer = this.window;

    const keys = Object.keys(c.streaks).map(Number);
    const streak = c.streaks[this.count] ?? null;
    return {
      count: this.count,
      level: this.level,
      levelUp: this.level > prevLevel,
      multiplier: this.multiplier,
      streak,
      streakIndex: streak ? keys.indexOf(this.count) : -1,
    };
  }

  /** Devuelve el número de kills del combo si acaba de terminar, o 0. */
  update(dt) {
    if (!this.active) return 0;
    this.timer -= dt;
    if (this.timer > 0) return 0;
    const ended = this.count;
    this.count = 0;
    this.timer = 0;
    return ended;
  }
}
