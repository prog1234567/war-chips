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

/**
 * Lee y parsea una clave. Distingue "no existe" de "corrupto" y de
 * "localStorage no disponible" para poder avisar al jugador.
 * @returns {{ value: any, raw: string|null, status: 'ok'|'missing'|'corrupt'|'unavailable' }}
 */
function readJsonDetailed(key) {
  let raw = null;
  try {
    raw = localStorage.getItem(key);
  } catch {
    return { value: null, raw: null, status: 'unavailable' };
  }
  if (raw == null || raw === '') return { value: null, raw: null, status: 'missing' };
  try {
    return { value: JSON.parse(raw), raw, status: 'ok' };
  } catch {
    return { value: null, raw, status: 'corrupt' };
  }
}

function readJson(key) {
  return readJsonDetailed(key).value;
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    // Modo privado, cuota llena o almacenamiento bloqueado: el juego sigue sin guardar
    return false;
  }
}

/** Número finito dentro de [min, max]; si no lo es, `fallback`. */
function num(v, fallback, min = -Infinity, max = Infinity) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

const strArray = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []);

/** Ajustes con tipos y rangos válidos (un guardado editado a mano no puede romper el juego). */
function sanitizeSettings(s) {
  const d = CONFIG.settings.defaults;
  const r = CONFIG.settings.ranges;
  const src = s && typeof s === 'object' ? s : {};
  const out = { ...d };
  for (const k of Object.keys(src)) {
    if (!(k in d)) out[k] = src[k]; // claves futuras: se conservan tal cual
  }
  out.masterVolume = num(src.masterVolume, d.masterVolume, 0, 1);
  out.musicVolume = num(src.musicVolume, d.musicVolume, 0, 1);
  out.sfxVolume = num(src.sfxVolume, d.sfxVolume, 0, 1);
  out.sensitivity = num(src.sensitivity, d.sensitivity, r.sensitivity[0], r.sensitivity[1]);
  out.fov = num(src.fov, d.fov, r.fov[0], r.fov[1]);
  out.quality = CONFIG.render.presets[src.quality] ? src.quality : d.quality;
  out.showFps = typeof src.showFps === 'boolean' ? src.showFps : d.showFps;
  out.lastMode = typeof src.lastMode === 'string' ? src.lastMode : d.lastMode;
  out.mapMode = src.mapMode === 'fixed' || src.mapMode === 'rotation' ? src.mapMode : d.mapMode;
  out.mapId = typeof src.mapId === 'string' ? src.mapId : d.mapId;
  out.mapOrder = src.mapOrder === 'random' || src.mapOrder === 'fixed' ? src.mapOrder : d.mapOrder;
  out.reduceFlashes = typeof src.reduceFlashes === 'boolean' ? src.reduceFlashes : d.reduceFlashes;
  out.reduceShake = typeof src.reduceShake === 'boolean' ? src.reduceShake : d.reduceShake;
  out.lowViolence = typeof src.lowViolence === 'boolean' ? src.lowViolence : d.lowViolence;
  out.brightness = num(src.brightness, d.brightness, r.brightness[0], r.brightness[1]);
  out.enemyContrast = typeof src.enemyContrast === 'boolean' ? src.enemyContrast : d.enemyContrast;
  return out;
}

function sanitizeRecords(rec) {
  const out = {};
  if (!rec || typeof rec !== 'object') return out;
  for (const [mode, r] of Object.entries(rec)) {
    if (!r || typeof r !== 'object') continue;
    out[mode] = {};
    for (const k of Object.keys(EMPTY_RECORD)) out[mode][k] = num(r[k], 0, 0, 1e12);
  }
  return out;
}

/** Mejor oleada superada en cada mapa: { mapId: oleada }. */
function sanitizeMapRecords(rec) {
  const out = {};
  if (!rec || typeof rec !== 'object') return out;
  for (const [id, wave] of Object.entries(rec)) {
    const n = Math.floor(num(wave, 0, 0, 1e6));
    if (n > 0) out[id] = n;
  }
  return out;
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

export function defaultStoryProgress() {
  return {
    trailerWatched: false,
    completedChapters: {}, // { chapterId: { stars, bestTime, bestHealth, bestAccuracy, kills, plays } }
  };
}

function sanitizeStoryProgress(st) {
  const def = defaultStoryProgress();
  if (!st || typeof st !== 'object') return def;
  const completed = {};
  if (st.completedChapters && typeof st.completedChapters === 'object') {
    for (const [id, c] of Object.entries(st.completedChapters)) {
      if (!c || typeof c !== 'object') continue;
      completed[id] = {
        stars: Math.floor(num(c.stars, 1, 1, 3)),
        bestTime: num(c.bestTime, 999, 0, 1e6),
        bestHealth: Math.floor(num(c.bestHealth, 0, 0, 1000)),
        bestAccuracy: Math.floor(num(c.bestAccuracy, 0, 0, 100)),
        kills: Math.floor(num(c.kills, 0, 0, 1e6)),
        plays: Math.floor(num(c.plays, 1, 0, 1e6)),
      };
    }
  }
  return {
    trailerWatched: st.trailerWatched === true,
    completedChapters: completed,
  };
}

export function defaultSave() {
  return {
    version: SAVE_VERSION,
    settings: { ...CONFIG.settings.defaults },
    records: {},
    mapRecords: {},
    story: defaultStoryProgress(),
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
  const p = data.progression && typeof data.progression === 'object' ? data.progression : {};
  const bp = base.progression;
  const stats = {};
  for (const k of Object.keys(bp.stats)) stats[k] = num(p.stats?.[k], 0, 0, 1e12);
  return {
    version: SAVE_VERSION,
    settings: sanitizeSettings(data.settings),
    records: sanitizeRecords(data.records),
    mapRecords: sanitizeMapRecords(data.mapRecords),
    story: sanitizeStoryProgress(data.story),
    progression: {
      // Tope finito: levelFromTotalXp(Infinity) sería un bucle infinito al cargar
      totalXp: Math.floor(num(p.totalXp, 0, 0, 1e9)),
      unlocked: [...new Set(['weapon_rifle', 'skin_standard', ...strArray(p.unlocked)])],
      equipped: {
        startWeapon: typeof p.equipped?.startWeapon === 'string' ? p.equipped.startWeapon : bp.equipped.startWeapon,
        weaponSkin: typeof p.equipped?.weaponSkin === 'string' ? p.equipped.weaponSkin : bp.equipped.weaponSkin,
        perks: strArray(p.equipped?.perks),
        casino: strArray(p.equipped?.casino),
      },
      stats,
      daily: {
        date: typeof p.daily?.date === 'string' ? p.daily.date : '',
        missions: (Array.isArray(p.daily?.missions) ? p.daily.missions : [])
          .filter((m) => m && typeof m === 'object' && typeof m.id === 'string')
          .map((m) => ({ id: m.id, progress: num(m.progress, 0, 0, 1e9), completed: m.completed === true })),
        pendingBonusChips: Math.floor(num(p.daily?.pendingBonusChips, 0, 0, 1e6)),
      },
      achievements: [...new Set(strArray(p.achievements))],
    },
  };
}

// =============================================================
//  SaveStore: instancia central de persistencia
// =============================================================
export class SaveStore {
  constructor() {
    /** Avisos para mostrar al jugador (guardado corrupto, almacenamiento bloqueado...). */
    this.warnings = [];
    this.writeFailed = false;

    const read = readJsonDetailed(SAVE_KEY);
    let raw = read.value;
    if (read.status === 'unavailable') {
      this.warnings.push('ALMACENAMIENTO BLOQUEADO: EL PROGRESO NO SE GUARDARÁ');
    } else if (read.status === 'corrupt' || (read.status === 'ok' && (!raw || typeof raw !== 'object' || Array.isArray(raw)))) {
      // Se guarda una copia del original para poder recuperarlo a mano
      try { localStorage.setItem(`${SAVE_KEY}.corrupt`, read.raw ?? JSON.stringify(raw)); } catch { /* sin espacio */ }
      this.warnings.push('GUARDADO DAÑADO: SE HA RESTABLECIDO (COPIA EN warchips.save.corrupt)');
      raw = null;
    }

    const hadRaw = raw !== null;
    const rawVer = raw?.version ?? 0;
    try {
      this.data = migrateSave(hadRaw ? raw : (read.status === 'missing' ? null : {}));
    } catch (err) {
      console.error('[save] guardado ilegible, se restablece', err);
      try { localStorage.setItem(`${SAVE_KEY}.corrupt`, read.raw ?? ''); } catch { /* ignorar */ }
      this.warnings.push('GUARDADO INCOMPATIBLE: SE HA RESTABLECIDO');
      this.data = defaultSave();
    }
    if (!hadRaw || rawVer !== SAVE_VERSION) {
      this.save();
    }
  }

  save() {
    this.data.version = SAVE_VERSION;
    const ok = writeJson(SAVE_KEY, this.data);
    if (!ok && !this.writeFailed) {
      this.writeFailed = true;
      this.onWriteError?.();
    }
    return ok;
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

  /** Mejor oleada superada en un mapa (0 si nunca se ha jugado). */
  getMapBest(mapId) {
    return this.store.data.mapRecords?.[mapId] ?? 0;
  }

  /** Registra una oleada superada en un mapa. Devuelve true si es récord. */
  submitMapWave(mapId, wave) {
    if (!mapId || !(wave > this.getMapBest(mapId))) return false;
    (this.store.data.mapRecords ??= {})[mapId] = wave;
    this.store.save();
    return true;
  }

  /** Progreso del Modo Historia (tráiler visto y capítulos completados). */
  getStoryProgress() {
    return this.store.data.story ?? (this.store.data.story = defaultStoryProgress());
  }

  setStoryTrailerWatched(watched = true) {
    const st = this.getStoryProgress();
    st.trailerWatched = Boolean(watched);
    this.store.save();
  }

  submitStoryChapter(chapterId, result) {
    if (!chapterId || !result?.victory) return null;
    const st = this.getStoryProgress();
    const prev = st.completedChapters[chapterId];
    const stars = Math.max(prev?.stars ?? 0, result.stars ?? 1);
    const bestTime = prev ? Math.min(prev.bestTime, result.time ?? 999) : (result.time ?? 999);
    const bestHealth = Math.max(prev?.bestHealth ?? 0, result.healthLeft ?? 0);
    const bestAccuracy = Math.max(prev?.bestAccuracy ?? 0, result.accuracy ?? 0);
    st.completedChapters[chapterId] = {
      stars,
      bestTime,
      bestHealth,
      bestAccuracy,
      kills: Math.max(prev?.kills ?? 0, result.kills ?? 0),
      plays: (prev?.plays ?? 0) + 1,
    };
    this.store.save();
    return st.completedChapters[chapterId];
  }
}
