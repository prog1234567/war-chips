// =============================================================
//  Progression: experiencia, nivel de jugador, desbloqueables,
//  equipamiento del Arsenal, misiones diarias y logros.
// =============================================================

import { CONFIG } from './config.js';

/** XP requerida para subir del nivel `lvl` al nivel `lvl + 1`. */
export function xpForLevel(lvl) {
  const c = CONFIG.progression.levelCurve;
  const k = Math.max(0, lvl - 1);
  return Math.round((c.base + k * c.step) * Math.pow(c.growth, k));
}

/** Convierte XP acumulada total en { level, xpIntoLevel, xpForNext, progress, totalXp }. */
export function levelFromTotalXp(totalXp) {
  let rem = Math.max(0, Math.floor(totalXp));
  let level = 1;
  let need = xpForLevel(level);
  while (rem >= need) {
    rem -= need;
    level++;
    need = xpForLevel(level);
  }
  return {
    level,
    xpIntoLevel: rem,
    xpForNext: need,
    progress: need > 0 ? rem / need : 1,
    totalXp: Math.max(0, Math.floor(totalXp)),
  };
}

/** Clave de fecha local YYYY-MM-DD para rotación diaria de misiones. */
function localDateKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Hash determinista simple para elegir las misiones del día. */
function seededShuffle(items, seedStr) {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    h = Math.imul(h ^ (h >>> 15), 2246822519);
    const j = (h >>> 0) % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export class ProgressionSystem {
  /**
   * @param {import('./save.js').SaveStore} store
   */
  constructor(store) {
    this.store = store;

    // Callbacks hacia main.js / UI
    this.onAchievementUnlock = null; // (ach) => void
    this.onMissionComplete = null;   // (missionCfg, state) => void
    this.onLevelUp = null;           // (oldLvl, newLvl, newUnlocks) => void
    this.onGrantBonusChips = null;   // (amount, reason) => boolean (true si se entregaron en partida)
    this.onChange = null;            // () => void

    this._run = null;
    this._saveDirty = false;
    this.ensureDailyMissions();
    this.syncUnlocks(false);
  }

  get data() { return this.store.data.progression; }
  get stats() { return this.data.stats; }
  get equipped() { return this.data.equipped; }

  getLevelInfo() {
    return levelFromTotalXp(this.data.totalXp);
  }

  getRank(level = this.getLevelInfo().level) {
    const ranks = CONFIG.progression.ranks;
    let title = ranks[0]?.title ?? 'RECLUTA';
    for (const r of ranks) {
      if (level >= r.minLevel) title = r.title;
    }
    return title;
  }

  // =============================================================
  //  Desbloqueos y Arsenal
  // =============================================================
  isUnlocked(id) {
    return this.data.unlocked.includes(id);
  }

  /** Desbloquea todo lo que corresponda al nivel actual. Devuelve los recién desbloqueados. */
  syncUnlocks(autoEquip = true) {
    const { level } = this.getLevelInfo();
    const newly = [];
    for (const item of CONFIG.progression.unlocks) {
      if (level >= item.level && !this.data.unlocked.includes(item.id)) {
        this.data.unlocked.push(item.id);
        newly.push(item);
        if (autoEquip) {
          if (item.category === 'perk' && !this.equipped.perks.includes(item.id)) {
            this.equipped.perks.push(item.id);
          }
          if (item.category === 'casino' && !this.equipped.casino.includes(item.id)) {
            this.equipped.casino.push(item.id);
          }
        }
      }
    }
    if (newly.length) this.store.save();
    return newly;
  }

  equipStartWeapon(weaponId) {
    const item = CONFIG.progression.unlocks.find((u) => u.category === 'startWeapon' && u.weaponId === weaponId);
    if (!item || !this.isUnlocked(item.id)) return false;
    this.equipped.startWeapon = weaponId;
    this.store.save();
    this.onChange?.();
    return true;
  }

  equipSkin(skinId) {
    const item = CONFIG.progression.unlocks.find((u) => u.category === 'skin' && u.skinId === skinId);
    if (!item || !this.isUnlocked(item.id)) return false;
    this.equipped.weaponSkin = skinId;
    this.store.save();
    this.onChange?.();
    return true;
  }

  togglePerk(id) {
    const item = CONFIG.progression.unlocks.find((u) => u.id === id && u.category === 'perk');
    if (!item || !this.isUnlocked(id)) return false;
    const idx = this.equipped.perks.indexOf(id);
    if (idx >= 0) this.equipped.perks.splice(idx, 1);
    else this.equipped.perks.push(id);
    this.store.save();
    this.onChange?.();
    return true;
  }

  toggleCasino(id) {
    const item = CONFIG.progression.unlocks.find((u) => u.id === id && u.category === 'casino');
    if (!item || !this.isUnlocked(id)) return false;
    const idx = this.equipped.casino.indexOf(id);
    if (idx >= 0) this.equipped.casino.splice(idx, 1);
    else this.equipped.casino.push(id);
    this.store.save();
    this.onChange?.();
    return true;
  }

  /** Modificadores efectivos para la partida según lo equipado en el Arsenal. */
  getLoadoutModifiers() {
    let bonusMaxHealth = 0;
    let bonusStartChips = 0;
    let dashCooldownMul = 1;
    const enabledMachines = new Set();
    let rouletteExpanded = false;

    for (const item of CONFIG.progression.unlocks) {
      if (!this.isUnlocked(item.id)) continue;
      if (item.category === 'perk' && this.equipped.perks.includes(item.id)) {
        if (item.effect.maxHealth) bonusMaxHealth += item.effect.maxHealth;
        if (item.effect.startChips) bonusStartChips += item.effect.startChips;
        if (item.effect.dashCooldownMul) dashCooldownMul *= item.effect.dashCooldownMul;
      }
      if (item.category === 'casino' && this.equipped.casino.includes(item.id)) {
        if (item.machineId) enabledMachines.add(item.machineId);
        if (item.rouletteExpanded) rouletteExpanded = true;
      }
    }

    const startWeapon = this.isUnlocked(`weapon_${this.equipped.startWeapon}`)
      ? this.equipped.startWeapon
      : CONFIG.weapons.startWeapon;
    const weaponSkin = this.isUnlocked(`skin_${this.equipped.weaponSkin}`)
      ? this.equipped.weaponSkin
      : 'standard';

    return {
      startWeapon,
      weaponSkin,
      bonusMaxHealth,
      bonusStartChips,
      dashCooldownMul,
      enabledMachines,
      rouletteExpanded,
    };
  }

  /** Consume fichas pendientes ganadas por misiones fuera de partida. */
  consumePendingBonusChips() {
    const n = this.data.daily.pendingBonusChips || 0;
    if (n > 0) {
      this.data.daily.pendingBonusChips = 0;
      this.store.save();
    }
    return n;
  }

  // =============================================================
  //  Misiones diarias
  // =============================================================
  ensureDailyMissions() {
    const today = localDateKey();
    if (this.data.daily.date === today && this.data.daily.missions.length > 0) return;
    const pool = CONFIG.progression.dailyMissions;
    const picked = seededShuffle(pool, today).slice(0, CONFIG.progression.dailyCount);
    this.data.daily.date = today;
    this.data.daily.missions = picked.map((m) => ({
      id: m.id,
      progress: 0,
      completed: false,
    }));
    this.store.save();
  }

  getDailyMissions() {
    this.ensureDailyMissions();
    const map = new Map(CONFIG.progression.dailyMissions.map((m) => [m.id, m]));
    return this.data.daily.missions
      .map((state) => ({ cfg: map.get(state.id), state }))
      .filter((x) => Boolean(x.cfg));
  }

  trackMissionEvent(event, value = 1) {
    this.ensureDailyMissions();
    let changed = false;
    const map = new Map(CONFIG.progression.dailyMissions.map((m) => [m.id, m]));
    for (const st of this.data.daily.missions) {
      if (st.completed) continue;
      const cfg = map.get(st.id);
      if (!cfg || cfg.event !== event) continue;

      const prev = st.progress;
      st.progress = cfg.mode === 'max'
        ? Math.min(cfg.target, Math.max(st.progress, value))
        : Math.min(cfg.target, st.progress + value);

      if (st.progress !== prev) changed = true;
      if (st.progress >= cfg.target) {
        st.completed = true;
        changed = true;
        if (cfg.rewardXp) this.addXp(cfg.rewardXp, 'missions', false);
        if (cfg.rewardChips) {
          const delivered = this.onGrantBonusChips?.(cfg.rewardChips, cfg.title);
          if (!delivered) {
            this.data.daily.pendingBonusChips = (this.data.daily.pendingBonusChips || 0) + cfg.rewardChips;
          }
        }
        this.onMissionComplete?.(cfg, st);
      }
    }
    if (changed) this._saveDirty = true;
  }

  // =============================================================
  //  Logros
  // =============================================================
  getAchievements() {
    const unlockedSet = new Set(this.data.achievements);
    const { level } = this.getLevelInfo();
    return CONFIG.progression.achievements.map((cfg) => {
      const current = cfg.stat === 'level' ? level : (this.stats[cfg.stat] ?? 0);
      return {
        cfg,
        unlocked: unlockedSet.has(cfg.id),
        current: Math.min(cfg.target, current),
      };
    });
  }

  checkAchievements() {
    const unlockedSet = new Set(this.data.achievements);
    const { level } = this.getLevelInfo();
    const newly = [];
    for (const ach of CONFIG.progression.achievements) {
      if (unlockedSet.has(ach.id)) continue;
      const val = ach.stat === 'level' ? level : (this.stats[ach.stat] ?? 0);
      if (val >= ach.target) {
        this.data.achievements.push(ach.id);
        unlockedSet.add(ach.id);
        newly.push(ach);
        this._saveDirty = true;
        if (ach.xp) this.addXp(ach.xp, 'achievements', false);
        this.onAchievementUnlock?.(ach);
      }
    }
    // Si la XP del logro subió de nivel, comprobamos logros dependientes de nivel una vez más
    if (newly.length) {
      const nextLvl = this.getLevelInfo().level;
      if (nextLvl > level) this.checkAchievements();
    }
    return newly;
  }

  // =============================================================
  //  XP y seguimiento durante la partida
  // =============================================================
  addXp(amount, source = 'other', checkAch = true) {
    if (!amount || amount <= 0) return null;
    const before = this.getLevelInfo();
    this.data.totalXp += Math.round(amount);
    if (this._run) {
      this._run.xp += Math.round(amount);
      this._run.breakdown[source] = (this._run.breakdown[source] || 0) + Math.round(amount);
    }
    const after = this.getLevelInfo();
    const newUnlocks = after.level > before.level ? this.syncUnlocks(true) : [];
    if (newUnlocks.length && this._run) {
      this._run.newUnlocks.push(...newUnlocks);
    }
    this._saveDirty = true;
    if (after.level > before.level) {
      this.onLevelUp?.(before.level, after.level, newUnlocks);
      if (checkAch) this.checkAchievements();
    }
    return { oldLevel: before.level, newLevel: after.level, newUnlocks };
  }

  beginRun() {
    const info = this.getLevelInfo();
    this.ensureDailyMissions();
    this.stats.gamesPlayed++;
    this._run = {
      startTotalXp: info.totalXp,
      startLevel: info.level,
      xp: 0,
      breakdown: { kills: 0, waves: 0, chests: 0, prizes: 0, missions: 0, achievements: 0 },
      newUnlocks: [],
    };
    this.store.save();
  }

  recordKill(enemyType) {
    this.stats.totalKills++;
    if (enemyType === 'boss') this.stats.bossesKilled++;
    const xp = CONFIG.progression.xp.kills[enemyType] ?? 10;
    this.addXp(xp, 'kills');
    this.trackMissionEvent('kill', 1);
    if (enemyType === 'elite' || enemyType === 'heavy' || enemyType === 'boss') {
      this.trackMissionEvent('kill_heavy_elite', 1);
    }
    this.checkAchievements();
  }

  recordCombo(comboCount) {
    if (comboCount > this.stats.bestCombo) {
      this.stats.bestCombo = comboCount;
      this._saveDirty = true;
    }
    this.trackMissionEvent('combo', comboCount);
    this.checkAchievements();
  }

  recordWaveClear(wave) {
    if (wave > this.stats.bestWave) {
      this.stats.bestWave = wave;
      this._saveDirty = true;
    }
    const xpCfg = CONFIG.progression.xp;
    this.addXp(xpCfg.waveBase + wave * xpCfg.waveStep, 'waves');
    this.trackMissionEvent('wave', wave);
    this.checkAchievements();
    this.flushSave();
  }

  recordChestOpen(rarity, isPaid) {
    this.stats.chestsOpened++;
    if (isPaid) this.stats.paidChestsOpened++;
    if (rarity === 'legendary') this.stats.legendaryChests++;
    const xp = CONFIG.progression.xp.chest[rarity] ?? 15;
    this.addXp(xp, 'chests');
    this.trackMissionEvent('chest_open', 1);
    this.checkAchievements();
    this.flushSave();
  }

  recordGambleOutcome({ won = false, jackpot = false } = {}) {
    this.trackMissionEvent('gamble', 1);
    if (jackpot) {
      this.stats.jackpotsWon++;
      this.addXp(CONFIG.progression.xp.jackpot, 'prizes');
      this.trackMissionEvent('jackpot', 1);
    } else if (won) {
      this.addXp(CONFIG.progression.xp.slotWin, 'prizes');
    }
    this.checkAchievements();
    this.flushSave();
  }

  recordRouletteOutcome({ won = false, jackpot = false } = {}) {
    this.trackMissionEvent('gamble', 1);
    if (jackpot) {
      this.stats.jackpotsWon++;
      this.addXp(CONFIG.progression.xp.jackpot, 'prizes');
      this.trackMissionEvent('jackpot', 1);
    } else if (won) {
      this.addXp(CONFIG.progression.xp.rouletteWin, 'prizes');
    }
    this.checkAchievements();
    this.flushSave();
  }

  recordCoinsSpent(totalSpentInRun) {
    if (totalSpentInRun > this.stats.maxCoinsSpentRun) {
      this.stats.maxCoinsSpentRun = totalSpentInRun;
      this._saveDirty = true;
      this.checkAchievements();
    }
  }

  flushSave() {
    if (this._saveDirty) {
      this._saveDirty = false;
      this.store.save();
    }
  }

  finishRun() {
    this.checkAchievements();
    this.store.save();
    const endInfo = this.getLevelInfo();
    const run = this._run ?? {
      startTotalXp: endInfo.totalXp,
      startLevel: endInfo.level,
      xp: 0,
      breakdown: { kills: 0, waves: 0, chests: 0, prizes: 0, missions: 0, achievements: 0 },
      newUnlocks: [],
    };
    this._run = null;
    this.onChange?.();
    return {
      startTotalXp: run.startTotalXp,
      startLevel: run.startLevel,
      endTotalXp: endInfo.totalXp,
      endLevel: endInfo.level,
      xpEarned: run.xp,
      breakdown: run.breakdown,
      newUnlocks: run.newUnlocks,
    };
  }

  /** Llamar tras resetProgress en opciones para refrescar estado en memoria. */
  onProgressReset() {
    this._run = null;
    this.ensureDailyMissions();
    this.syncUnlocks(false);
    this.onChange?.();
  }
}
