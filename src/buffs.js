// =============================================================
//  Buffs: potenciadores temporales (doble daño, velocidad,
//  invulnerabilidad, escudo). Solo guarda el estado; main.js decide
//  cómo afectan al juego.
// =============================================================

import { CONFIG } from './config.js';

export class Buffs {
  constructor() {
    this.active = new Map(); // id → { time, duration, value }
  }

  /** Activa (o renueva) un potenciador. `value` sirve para el escudo (puntos restantes). */
  add(id, value = 0) {
    const cfg = CONFIG.buffs[id];
    const prev = this.active.get(id);
    this.active.set(id, {
      time: cfg.duration,
      duration: cfg.duration,
      value: prev ? Math.max(prev.value, value) : value,
    });
  }

  has(id) { return this.active.has(id); }

  get(id) { return this.active.get(id); }

  remove(id) { this.active.delete(id); }

  update(dt) {
    for (const [id, b] of this.active) {
      b.time -= dt;
      if (b.time <= 0) this.active.delete(id);
    }
  }

  /** Lista para el HUD. */
  list() {
    const out = [];
    for (const [id, b] of this.active) {
      const cfg = CONFIG.buffs[id];
      out.push({ id, icon: cfg.icon, name: cfg.name, time: b.time, ratio: b.time / b.duration, value: b.value });
    }
    return out;
  }

  clear() { this.active.clear(); }
}
