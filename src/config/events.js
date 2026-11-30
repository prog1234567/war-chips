// =============================================================
//  CONFIG.events — eventos dinámicos del mapa (forma parte de CONFIG).
//  El director (mapEvents.js) comprueba cada checkInterval segundos durante
//  las oleadas si lanza alguno, según minWave, chance y cooldown.
//  kind decide el comportamiento: 'supplyDrop' | 'airstrike' | 'weather' |
//  'jackpotHour' | 'chipRain'.
// =============================================================

export const EVENTS = {
  checkInterval: 320,          // segundos entre sorteos de evento
  firstCheckDelay: 10,        // espera desde el inicio de la oleada
  maxActive: 2,               // eventos simultáneos como máximo
  types: {
    supplyDrop: {
      name: 'SUMINISTROS', icon: '🪂', color: '#7dff6a', kind: 'supplyDrop',
      minWave: 2, chance: 0.35, cooldown: 50,
      dropHeight: 38, fallSpeed: 7, minDistance: 7, maxDistance: 18,
      rarityWeights: { common: 30, rare: 42, epic: 22, legendary: 6 },
      banner: 'Una caja de suministros cae del cielo',
    },
    airstrike: {
      name: 'ATAQUE AÉREO', icon: '✈️', color: '#ff4a3a', kind: 'airstrike',
      minWave: 3, chance: 0.3, cooldown: 55,
      strikes: 7, spread: 11, warnTime: 2.6, stagger: 0.22,
      radius: 4.6, damage: 55, enemyDamage: 120, // también hiere a los enemigos
      banner: '¡Busca cobertura! Impactos marcados en rojo',
    },
    storm: {
      name: 'TORMENTA', icon: '⛈️', color: '#6fa8ff', kind: 'weather',
      minWave: 2, chance: 0.22, cooldown: 90, duration: 38,
      fogMul: 2.3, fogColor: 0x3a4250, sightMul: 0.55, lightning: [3.5, 8], overlay: 'storm',
      banner: 'Visibilidad reducida · relámpagos',
    },
    fog: {
      name: 'NIEBLA DENSA', icon: '🌫️', color: '#d8d4c4', kind: 'weather',
      minWave: 3, chance: 0.2, cooldown: 90, duration: 42,
      fogMul: 3.4, fogColor: 0xb8b4aa, sightMul: 0.4, overlay: 'fog',
      banner: 'Los enemigos tampoco ven lejos',
    },
    jackpotHour: {
      name: 'HORA DEL JACKPOT', icon: '🎰', color: '#ffd23a', kind: 'jackpotHour',
      minWave: 2, chance: 0.2, cooldown: 120, duration: 60,
      slotOdds: { rare: 2, legendary: 3.5, trap: 0.5 }, // multiplicadores sobre el perfil de cada máquina
      rouletteJackpotMul: 4,
      banner: '¡Probabilidades aumentadas en tragaperras y ruleta!',
    },
    chipRain: {
      name: 'LLUVIA DE FICHAS', icon: '🪙', color: '#f2c14e', kind: 'chipRain',
      minWave: 1, chance: 0.02, cooldown: 70, duration: 10,
      interval: 0.12, radius: 13, height: 14,
      banner: '¡Recoge todas las que puedas!',
    },
  },
};
