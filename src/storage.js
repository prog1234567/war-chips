// =============================================================
//  Storage: opciones del jugador y récords por modo, guardados
//  automáticamente en localStorage (si el navegador lo permite).
// =============================================================

import { CONFIG } from './config.js';

const SETTINGS_KEY = 'warchips.settings.v1';
const RECORDS_KEY = 'warchips.records.v1';

function load(key) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? {};
  } catch {
    return {};
  }
}

function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Modo privado o almacenamiento bloqueado: se juega igual, sin guardar
  }
}

// =============================================================
//  Opciones
// =============================================================
export class Settings {
  constructor() {
    this.values = { ...CONFIG.settings.defaults, ...load(SETTINGS_KEY) };
    this.listeners = [];
  }

  get(key) { return this.values[key]; }
  all() { return { ...this.values }; }

  /** Cambia una opción, la guarda y avisa a los oyentes. */
  set(key, value) {
    if (this.values[key] === value) return;
    this.values[key] = value;
    save(SETTINGS_KEY, this.values);
    for (const fn of this.listeners) fn(key, value, this.values);
  }

  onChange(fn) { this.listeners.push(fn); }
}

// =============================================================
//  Récords por modo
// =============================================================
const EMPTY_RECORD = { bestScore: 0, bestWave: 0, bestCombo: 0, bestKills: 0, plays: 0 };

export class Records {
  constructor() {
    this.data = load(RECORDS_KEY);
  }

  get(modeId) {
    return { ...EMPTY_RECORD, ...this.data[modeId] };
  }

  /**
   * Registra el resultado de una partida.
   * @returns {{ record, newBest: boolean, improved: string[] }}
   */
  submit(modeId, result) {
    const rec = this.get(modeId);
    const improved = [];
    const bump = (recKey, value) => {
      if (value !== undefined && value > rec[recKey]) { rec[recKey] = value; improved.push(recKey); }
    };
    bump('bestScore', result.score);
    bump('bestWave', result.wave);
    bump('bestCombo', result.bestCombo);
    bump('bestKills', result.kills);
    rec.plays++;
    this.data[modeId] = rec;
    save(RECORDS_KEY, this.data);
    return { record: rec, newBest: improved.includes('bestScore'), improved };
  }
}
