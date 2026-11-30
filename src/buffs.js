// =============================================================
//  Buffs: potenciadores temporales (doble daño, velocidad,
//  invulnerabilidad, estimulante). Solo guarda el estado; main.js decide
//  cómo afectan al juego. El escudo NO es un buff: va por puntos (shield.js).
// =============================================================

import { CONFIG } from './config.js';

export class Buffs {
  constructor() {
    this.active = new Map(); // id → { time, duration }
  }

  /** Activa (o renueva) un potenciador. */
  add(id) {
    const cfg = CONFIG.buffs[id];
    this.active.set(id, { time: cfg.duration, duration: cfg.duration });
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
      out.push({ id, icon: cfg.icon, name: cfg.name, time: b.time, ratio: b.time / b.duration });
    }
    return out;
  }

  clear() { this.active.clear(); }
}
