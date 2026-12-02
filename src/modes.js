// =============================================================
//  Modes: registro de modos de juego.
//
//  Cada modo es un objeto con:
//    id, name, subtitle, description, icon, order
//    status: 'available' | 'locked'      badge: texto si está bloqueado
//    recordFields: [{ key, label }]      qué récords se muestran en su tarjeta
//    start(ctx)          prepara la partida (el mundo ya está limpio)
//    update(dt, ctx)     lógica propia del modo cada frame (mientras se juega)
//    end(ctx, reason)    termina ('death' | 'quit' | 'victory') y devuelve
//                        el resultado { score, wave, kills, ... } o null
//
//  `ctx` es el contexto del núcleo que crea main.js: da acceso a los
//  sistemas (world, player, weapons, enemies, waves, coins, slots, combo,
//  buffs, effects, ui, stats...) y a ctx.endRun(reason) para acabar la partida.
//  Añadir un modo = registerMode({...}) aquí, sin tocar el núcleo.
// =============================================================

import { CONFIG } from './config.js';
import { storyMode } from './story/storyMode.js';

const registry = new Map();

export function registerMode(mode) {
  for (const key of ['id', 'name', 'status', 'start', 'update', 'end']) {
    if (mode[key] === undefined) throw new Error(`[modes] al modo "${mode.id}" le falta "${key}"`);
  }
  registry.set(mode.id, { order: 99, recordFields: [], ...mode });
}

export const getMode = (id) => registry.get(id);
export const listModes = () => [...registry.values()].sort((a, b) => a.order - b.order);
export const isPlayable = (id) => getMode(id)?.status === 'available';

// =============================================================
//  ARCADE / SUPERVIVENCIA: oleadas infinitas (el juego actual)
// =============================================================
registerMode({
  id: 'arcade',
  order: 1,
  name: 'ARCADE',
  subtitle: 'SUPERVIVENCIA',
  icon: '☠',
  description: 'Oleadas infinitas de soldados cada vez mejor equipados. Gana fichas, apuesta en las tragaperras y en la ruleta de campaña.',
  status: 'available',
  roulette: CONFIG.modes.arcade.roulette,
  recordFields: [
    { key: 'bestWave', label: 'OLEADA MÁX.' },
    { key: 'bestScore', label: 'PUNTOS' },
    { key: 'bestCombo', label: 'COMBO' },
  ],

  start(ctx) {
    ctx.waves.reset();
  },

  update(dt, ctx) {
    const { waves, ui } = ctx;
    waves.update(dt);
    if (waves.state === 'intermission') {
      if (waves.locked) {
        ui.setStatus('CASINO DE CAMPAÑA');
      } else {
        ui.setStatus(waves.wave === 0
          ? `PRIMERA OLEADA EN ${Math.ceil(waves.timer)}`
          : `SIGUIENTE OLEADA EN ${Math.ceil(waves.timer)}`);
      }
    } else {
      ui.setStatus(`HOSTILES: ${waves.remaining}`);
    }
  },

  end(ctx) {
    const s = CONFIG.modes.arcade.score;
    const wave = ctx.waves.wave;
    const { kills, coinsEarned, coinsLost } = ctx.stats;
    const bestCombo = ctx.combo.best;
    const score = kills * s.perKill + Math.max(0, wave - 1) * s.perWave
      + bestCombo * s.perComboKill + coinsEarned * s.perCoin;
    return { score, wave, kills, coins: coinsEarned, coinsLost, bestCombo };
  },
});

// =============================================================
//  COOPERATIVO ONLINE (2-4 jugadores) — Fase 2: combate autoritativo
// =============================================================
registerMode({
  id: 'coop',
  order: 2,
  name: 'COOPERATIVO ONLINE',
  subtitle: 'ESCUADRÓN · 2-4 JUGADORES',
  icon: '🛡',
  description: 'Combate cooperativo por oleadas (2-4 jugadores) con escalado, derribo/reanimación, combo grupal y botín compartido.',
  status: 'available',
  onlineRanking: true,
  roulette: CONFIG.modes.arcade.roulette,

  start(ctx) {
    ctx.waves.reset();
    if (ctx.isCoopHost?.()) {
      ctx.waves.locked = false;
      ctx.waves.coopScale = ctx.getCoopScale?.() ?? null;
      ctx.waves.getTargets = () => ctx.getCoopTargets?.() ?? [ctx.player];
    } else {
      ctx.waves.locked = true;
    }
  },

  update(dt, ctx) {
    const { waves, ui } = ctx;
    if (ctx.isCoopHost?.()) {
      waves.update(dt);
      ctx.syncCoopWave?.(dt);
      if (waves.state === 'intermission') {
        ui.setStatus(waves.wave === 0
          ? `PRIMERA OLEADA EN ${Math.ceil(waves.timer)}`
          : `SIGUIENTE OLEADA EN ${Math.ceil(waves.timer)}`);
      } else {
        ui.setStatus(`HOSTILES: ${waves.remaining}`);
      }
    }
  },

  end(ctx) {
    const sq = ctx.getCoopSquadResult?.();
    const s = CONFIG.modes.coop.score;
    const wave = sq?.wave ?? ctx.waves.wave;
    const kills = sq?.kills ?? ctx.stats.kills;
    const bestCombo = sq?.bestCombo ?? ctx.combo.best;
    const coins = sq?.coins ?? ctx.stats.coinsEarned;
    const coinsLost = sq?.coinsLost ?? ctx.stats.coinsLost;
    const score = sq?.score ?? (
      kills * s.perKill + Math.max(0, wave - 1) * s.perWave
      + bestCombo * s.perComboKill + coins * s.perCoin
    );
    return {
      score,
      wave,
      kills,
      coins,
      coinsLost,
      bestCombo,
      squad: sq ?? null,
      contributions: sq?.contributions ?? null,
    };
  },
});

// =============================================================
//  Modos futuros (bloqueados de momento)
// =============================================================
registerMode({
  id: 'campaign',
  order: 3,
  name: 'CAMPAÑA',
  subtitle: 'OPERACIONES',
  icon: '★',
  description: 'Misiones con objetivos, mapas y jefes. Desbloquea mejoras permanentes entre operaciones.',
  status: 'locked',
  badge: 'PRÓXIMAMENTE',
  start() {},
  update() {},
  end() { return null; },
});

registerMode({
  id: 'story',
  order: 4,
  name: 'MODO HISTORIA',
  subtitle: 'TERRITORIO ENEMIGO',
  icon: '♠',
  description: 'Supervivencia táctica por capítulos. Tráiler en tiempo real, diálogos por radio, recursos limitados y combate en la estepa.',
  status: 'available',
  onlineRanking: false,
  roulette: false,
  start(ctx, options) {
    storyMode.start(ctx, options?.chapterId ?? 'chapter01');
  },
  update(dt, ctx) {
    storyMode.update(dt, ctx);
  },
  end(ctx, reason) {
    return storyMode.end(ctx, reason);
  },
});
