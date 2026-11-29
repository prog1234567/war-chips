// =============================================================
//  Save: guardado unificado en localStorage con control de versión,
//  migración automática entre formatos y gestión de ajustes/récords/progreso.
// =============================================================

import { CONFIG } from './config.js';

export const SAVE_VERSION = 2;
const SAVE_KEY = 'warchips.save';
const LEGACY_SETTINGS_KEY = 'warchips.settings.v1';
const LEGACY_RECORDS_KEY = 'warchips.records.v1';

const EMPTY_RECORD = { bestScore: 0, bestWave: 0, bestCombo: 0, bestKills: 0, plays: 0 };

function readJson(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    // Modo privado o almacenamiento bloqueado: el juego sigue funcionando sin guardar
    return false;
  }
}

/** Estructura por defecto de una partida guardada en la versión actual. */
export function defaultProgression() {
  return {
    totalXp: 0,
    unlocked: ['weapon_rifle', 'skin_standard'],
    equipped: {
      startWeapon: 'rifle',
      weaponSkin: 'standard',
      perks: [],
      casino: [],
    },
    stats: {
      totalKills: 0,
      bestWave: 0,
      bestCombo: 0,
      chestsOpened: 0,
      paidChestsOpened: 0,
      legendaryChests: 0,
      jackpotsWon: 0,
      bossesKilled: 0,
      maxCoinsSpentRun: 0,
      gamesPlayed: 0,
    },
    daily: {
      date: '',
      missions: [], // [{ id, progress, completed, claimed }]
      pendingBonusChips: 0,
    },
    achievements: [], // array de ids desbloqueados
  };
}

export function defaultSave() {
  return {
    version: SAVE_VERSION,
    settings: { ...CONFIG.settings.defaults },
    records: {},
    progression: defaultProgression(),
  };
}

// =============================================================
//  Migraciones de formato
// =============================================================
const MIGRATIONS = {
  // v0 (claves separadas heredadas) -> v1
  0: (raw) => ({
    version: 1,
    settings: { ...CONFIG.settings.defaults, ...(raw.settings ?? {}) },
    records: { ...(raw.records ?? {}) },
    progression: {
      xp: raw.progression?.totalXp ?? 0,
      unlocked: raw.progression?.unlocked ?? ['weapon_rifle', 'skin_standard'],
      equipped: {
        startWeapon: raw.progression?.equipped?.startWeapon ?? 'rifle',
        weaponSkin: raw.progression?.equipped?.weaponSkin ?? 'standard',
        perks: raw.progression?.equipped?.perks ?? [],
      },
      stats: raw.progression?.stats ?? {},
      achievements: raw.progression?.achievements ?? [],
    },
  }),

  // v1 -> v2: unifica `xp` -> `totalXp`, añade `equipped.casino`, `daily` y nuevas estadísticas
  1: (raw) => {
    const def = defaultProgression();
    const p = raw.progression ?? {};
    return {
      version: 2,
      settings: { ...CONFIG.settings.defaults, ...(raw.settings ?? {}) },
      records: { ...(raw.records ?? {}) },
      progression: {
        ...def,
        totalXp: typeof p.totalXp === 'number' ? p.totalXp : (typeof p.xp === 'number' ? p.xp : 0),
        unlocked: Array.isArray(p.unlocked) ? [...new Set(['weapon_rifle', 'skin_standard', ...p.unlocked])] : [...def.unlocked],
        equipped: {
          ...def.equipped,
          ...(p.equipped ?? {}),
          perks: Array.isArray(p.equipped?.perks) ? [...p.equipped.perks] : [],
          casino: Array.isArray(p.equipped?.casino) ? [...p.equipped.casino] : [],
        },
        stats: { ...def.stats, ...(p.stats ?? {}) },
        daily: { ...def.daily, ...(p.daily ?? {}) },
        achievements: Array.isArray(p.achievements) ? [...p.achievements] : [],
      },
    };
  },
};

/** Migra cualquier objeto de guardado antiguo hasta SAVE_VERSION y rellena campos faltantes. */
export function migrateSave(raw) {
  let data = raw;
  if (!data || typeof data !== 'object') {
    const legacySettings = readJson(LEGACY_SETTINGS_KEY);
    const legacyRecords = readJson(LEGACY_RECORDS_KEY);
    if (legacySettings || legacyRecords) {
      data = { version: 0, settings: legacySettings || {}, records: legacyRecords || {} };
    } else {
      return defaultSave();
    }
  }

  let ver = typeof data.version === 'number' ? data.version : 0;
  while (ver < SAVE_VERSION) {
    const fn = MIGRATIONS[ver];
    if (!fn) break;
    data = fn(data);
    ver = data.version;
  }

  // Sanitización final contra el esquema actual
  const base = defaultSave();
  const p = data.progression ?? {};
  const bp = base.progression;
  return {
    version: SAVE_VERSION,
    settings: { ...base.settings, ...(data.settings ?? {}) },
    records: { ...(data.records ?? {}) },
    progression: {
      totalXp: Math.max(0, Number(p.totalXp) || 0),
      unlocked: Array.isArray(p.unlocked) ? [...new Set(['weapon_rifle', 'skin_standard', ...p.unlocked])] : [...bp.unlocked],
      equipped: {
        startWeapon: p.equipped?.startWeapon || bp.equipped.startWeapon,
        weaponSkin: p.equipped?.weaponSkin || bp.equipped.weaponSkin,
        perks: Array.isArray(p.equipped?.perks) ? [...p.equipped.perks] : [],
        casino: Array.isArray(p.equipped?.casino) ? [...p.equipped.casino] : [],
      },
      stats: { ...bp.stats, ...(p.stats ?? {}) },
      daily: {
        date: typeof p.daily?.date === 'string' ? p.daily.date : '',
        missions: Array.isArray(p.daily?.missions) ? p.daily.missions : [],
        pendingBonusChips: Math.max(0, Number(p.daily?.pendingBonusChips) || 0),
      },
      achievements: Array.isArray(p.achievements) ? [...new Set(p.achievements)] : [],
    },
  };
}

// =============================================================
//  SaveStore: instancia central de persistencia
// =============================================================
export class SaveStore {
  constructor() {
    const raw = readJson(SAVE_KEY);
    const hadRaw = raw !== null;
    const rawVer = raw?.version ?? 0;
    this.data = migrateSave(raw);
    if (!hadRaw || rawVer !== SAVE_VERSION) {
      this.save();
    }
  }

  save() {
    this.data.version = SAVE_VERSION;
    return writeJson(SAVE_KEY, this.data);
  }

  /** Borra todo el progreso, desbloqueos, misiones, logros y récords (mantiene ajustes de audio/vídeo). */
  resetProgress({ keepSettings = true } = {}) {
    const prevSettings = { ...this.data.settings };
    this.data = defaultSave();
    if (keepSettings) {
      this.data.settings = prevSettings;
    }
    try {
      localStorage.removeItem(LEGACY_RECORDS_KEY);
      if (!keepSettings) localStorage.removeItem(LEGACY_SETTINGS_KEY);
    } catch {
      // ignorar si localStorage no está disponible
    }
    this.save();
    return this.data;
  }
}

// =============================================================
//  Adaptadores compatibles para Opciones y Récords
// =============================================================
export class Settings {
  /** @param {SaveStore} store */
  constructor(store) {
    this.store = store;
    this.listeners = [];
  }

  get values() { return this.store.data.settings; }
  get(key) { return this.values[key]; }
  all() { return { ...this.values }; }

  /** Cambia una opción, la guarda y avisa a los oyentes. */
  set(key, value) {
    if (this.values[key] === value) return;
    this.values[key] = value;
    this.store.save();
    for (const fn of this.listeners) fn(key, value, this.values);
  }

  onChange(fn) { this.listeners.push(fn); }
}

export class Records {
  /** @param {SaveStore} store */
  constructor(store) {
    this.store = store;
  }

  get data() { return this.store.data.records; }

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
    this.store.save();
    return { record: rec, newBest: improved.includes('bestScore'), improved };
  }
}
