// =============================================================
//  CONFIG.slots — tragaperras (forma parte de CONFIG). Solo fichas virtuales.
//
//  Cada máquina tiene un TEMA (themes.<id>) con sus símbolos y su tabla de premios.
//  Si la máquina del mapa no indica `theme`, se elige por su perfil `odds`
//  (themeByOdds).
//
//  Premios: { label, rarity, weight, symbol, match (0/2/3), effect, ...parámetros }
//   rarity: 'common' | 'uncommon' | 'rare' | 'legendary' | 'trap'
//   effect (lo aplica rewards.js):
//     none · refund · chips{multiplier} · heal{amount|full} · ammo
//     shield{amount|size} (sin ninguno: tamaño por rareza, ver CONFIG.shield.byRarity)
//     buff{buff|random} · upgrade{count} · weapon{minRarity, rarityBoost}
//     jam · ambush{count:[a,b]} · jackpot{chips} · perkPick · relic
//     curse{multiplier} · maxHealth{amount}
// =============================================================

const CLASSIC_PRIZES = {
  nothing:   { label: 'NADA', rarity: 'common', weight: 30, symbol: null, match: 0, effect: 'none' },
  refund:    { label: 'FICHAS DEVUELTAS', rarity: 'common', weight: 16, symbol: 'cherry', match: 2, effect: 'refund' },
  chipRain:  { label: 'LLUVIA DE FICHAS', rarity: 'uncommon', weight: 5, symbol: 'cherry', match: 3, effect: 'chips', multiplier: 4 },
  healSmall: { label: 'CURA PEQUEÑA', rarity: 'common', weight: 10, symbol: 'heart', match: 2, effect: 'heal', amount: 25 },
  healBig:   { label: 'CURA GRANDE', rarity: 'uncommon', weight: 6, symbol: 'heart', match: 3, effect: 'heal', amount: 60 },
  medkit:    { label: 'BOTIQUÍN COMPLETO', rarity: 'rare', weight: 2.5, symbol: 'medkit', match: 3, effect: 'heal', full: true },
  ammo:      { label: 'MUNICIÓN', rarity: 'common', weight: 9, symbol: 'ammo', match: 2, effect: 'ammo' },
  shield:    { label: 'ESCUDO', rarity: 'uncommon', weight: 6, symbol: 'shield', match: 2, effect: 'shield' },
  shieldBig: { label: 'ESCUDO GRANDE', rarity: 'rare', weight: 2, symbol: 'shield', match: 3, effect: 'shield', size: 'large' },
  powerup:   { label: 'POTENCIADOR', rarity: 'uncommon', weight: 7, symbol: 'bolt', match: 2, effect: 'buff', random: true },
  upgrade:   { label: 'MEJORA DE ARMA', rarity: 'rare', weight: 5, symbol: 'wrench', match: 2, effect: 'upgrade', count: 1 },
  weapon:    { label: 'ARMA NUEVA', rarity: 'rare', weight: 4, symbol: 'gun', match: 3, effect: 'weapon' },
  jam:       { label: '¡ATASCADA!', rarity: 'trap', weight: 4, symbol: 'skull', match: 2, effect: 'jam' },
  ambush:    { label: '¡EMBOSCADA!', rarity: 'trap', weight: 3, symbol: 'skull', match: 3, effect: 'ambush', count: [2, 4] },
  jackpot:   { label: 'J A C K P O T', rarity: 'legendary', weight: 0.6, symbol: 'seven', match: 3, effect: 'jackpot', chips: 60 },
};

export const SLOTS = {
  interactRange: 2.4,       // distancia para que aparezca "[E] Jugar"
  spinSpeed: 24,            // símbolos por segundo mientras giran
  reelStopTimes: [0.9, 1.5, 2.1], // cuándo empieza a frenar cada rodillo
  nearMissExtra: 1.1,       // segundos extra de suspense en el tercer rodillo
  nearMissChance: 0.35,     // en un "NADA", probabilidad de mostrar 7-7-✗
  resultTime: 1.8,          // cuánto se muestra el resultado
  machineLights: true,      // luz puntual de color en cada máquina (rendimiento)
  // Máquinas por defecto (los mapas definen las suyas en spawns.slots)
  machines: [
    { name: 'CEREZA LOCA', x: -31.4, z: -20, ry: Math.PI / 2, cost: 5, usesPerWave: 4, color: 0xff2bd6, odds: 'cheap' },
    { name: 'BALA DE ORO', x: 12, z: -31.4, ry: 0, cost: 12, usesPerWave: 3, color: 0xffc400, odds: 'standard' },
    { name: 'NEÓN 777', x: 31.4, z: 4, ry: -Math.PI / 2, cost: 20, usesPerWave: 2, color: 0x00f0ff, odds: 'premium' },
    { name: 'CALAVERA', x: -6, z: 31.4, ry: Math.PI, cost: 8, usesPerWave: 3, color: 0x7cff3a, odds: 'risky' },
    { name: 'GRAN JACKPOT', x: 18.8, z: 8.6, ry: -Math.PI / 2, cost: 40, usesPerWave: 1, color: 0xff3a3a, odds: 'highroller' },
  ],
  extraMachines: [
    { id: 'slot_vip', name: 'DIAMANTE NEGRO', x: -31.4, z: 16, ry: Math.PI / 2, cost: 28, usesPerWave: 2, color: 0x9b5cff, odds: 'vip' },
    { id: 'slot_platinum', name: 'FORTUNA PLATINO', x: 31.4, z: -18, ry: -Math.PI / 2, cost: 50, usesPerWave: 2, color: 0x4df3ff, odds: 'platinum' },
  ],
  // Multiplicadores de peso por rareza según el perfil de la máquina
  oddsProfiles: {
    cheap:      { common: 1.3, uncommon: 0.9, rare: 0.6, legendary: 0.4, trap: 1.0 },
    standard:   { common: 1.0, uncommon: 1.0, rare: 1.0, legendary: 1.0, trap: 1.0 },
    premium:    { common: 0.7, uncommon: 1.2, rare: 1.6, legendary: 2.2, trap: 0.8 },
    risky:      { common: 0.8, uncommon: 1.0, rare: 1.8, legendary: 1.5, trap: 2.2 },
    highroller: { common: 0.5, uncommon: 1.0, rare: 2.2, legendary: 5.0, trap: 1.2 },
    vip:        { common: 0.55, uncommon: 1.25, rare: 2.4, legendary: 3.4, trap: 0.6 },
    platinum:   { common: 0.35, uncommon: 1.15, rare: 2.8, legendary: 6.2, trap: 0.5 },
  },
  // Tema por defecto según el perfil de la máquina
  themeByOdds: {
    cheap: 'heals', standard: 'weapons', premium: 'upgrades', risky: 'highRisk',
    highroller: 'classic', vip: 'classic', platinum: 'upgrades',
  },
  // Todos los símbolos posibles (cada tema usa un subconjunto)
  symbols: {
    cherry: '🍒', heart: '❤️', medkit: '🧰', ammo: '📦', shield: '🛡️',
    bolt: '⚡', wrench: '🔧', gun: '🔫', skull: '💀', seven: '7️⃣',
    grenade: '💣', syringe: '💉', diamond: '💎', crown: '👑', star: '⭐', dice: '🎲',
  },

  themes: {
    classic: {
      label: 'CLÁSICA', desc: 'Un poco de todo',
      symbols: ['cherry', 'heart', 'medkit', 'ammo', 'shield', 'bolt', 'wrench', 'gun', 'skull', 'seven'],
      prizes: CLASSIC_PRIZES,
    },
    weapons: {
      label: 'ARSENAL', desc: 'Armas con rareza y munición',
      symbols: ['gun', 'ammo', 'wrench', 'crown', 'skull', 'star'],
      prizes: {
        nothing:   { label: 'NADA', rarity: 'common', weight: 28, symbol: null, match: 0, effect: 'none' },
        ammo:      { label: 'MUNICIÓN', rarity: 'common', weight: 18, symbol: 'ammo', match: 2, effect: 'ammo' },
        upgrade:   { label: 'MEJORA DE ARMA', rarity: 'uncommon', weight: 10, symbol: 'wrench', match: 2, effect: 'upgrade', count: 1 },
        weapon:    { label: 'ARMA NUEVA', rarity: 'uncommon', weight: 10, symbol: 'gun', match: 3, effect: 'weapon', rarityBoost: 1.5 },
        weaponEpic:{ label: 'ARMA ÉPICA', rarity: 'rare', weight: 3.5, symbol: 'star', match: 3, effect: 'weapon', minRarity: 'epic' },
        doubleUp:  { label: 'DOBLE MEJORA', rarity: 'rare', weight: 3, symbol: 'wrench', match: 3, effect: 'upgrade', count: 2 },
        jam:       { label: '¡ATASCADA!', rarity: 'trap', weight: 5, symbol: 'skull', match: 2, effect: 'jam' },
        ambush:    { label: '¡EMBOSCADA!', rarity: 'trap', weight: 3, symbol: 'skull', match: 3, effect: 'ambush', count: [2, 4] },
        jackpot:   { label: 'ARMA LEGENDARIA', rarity: 'legendary', weight: 0.8, symbol: 'crown', match: 3, effect: 'weapon', minRarity: 'legendary', experimental: true },
      },
    },
    heals: {
      label: 'ENFERMERÍA', desc: 'Curas, escudos y vida extra',
      symbols: ['heart', 'medkit', 'syringe', 'shield', 'cherry', 'skull', 'star'],
      prizes: {
        nothing:   { label: 'NADA', rarity: 'common', weight: 24, symbol: null, match: 0, effect: 'none' },
        refund:    { label: 'FICHAS DEVUELTAS', rarity: 'common', weight: 14, symbol: 'cherry', match: 2, effect: 'refund' },
        healSmall: { label: 'CURA', rarity: 'common', weight: 18, symbol: 'heart', match: 2, effect: 'heal', amount: 35 },
        healBig:   { label: 'CURA GRANDE', rarity: 'uncommon', weight: 9, symbol: 'heart', match: 3, effect: 'heal', amount: 75 },
        shield:    { label: 'ESCUDO', rarity: 'uncommon', weight: 9, symbol: 'shield', match: 2, effect: 'shield' },
        shieldBig: { label: 'ESCUDO GRANDE', rarity: 'rare', weight: 3, symbol: 'shield', match: 3, effect: 'shield', size: 'large' },
        stim:      { label: 'ESTIMULANTE', rarity: 'uncommon', weight: 7, symbol: 'syringe', match: 2, effect: 'buff', buff: 'regenBoost' },
        medkit:    { label: 'BOTIQUÍN COMPLETO', rarity: 'rare', weight: 4, symbol: 'medkit', match: 3, effect: 'heal', full: true },
        maxHp:     { label: '+VIDA MÁXIMA', rarity: 'rare', weight: 2.5, symbol: 'syringe', match: 3, effect: 'maxHealth', amount: 15 },
        jam:       { label: '¡ATASCADA!', rarity: 'trap', weight: 4, symbol: 'skull', match: 2, effect: 'jam' },
        jackpot:   { label: 'MILAGRO', rarity: 'legendary', weight: 0.7, symbol: 'star', match: 3, effect: 'maxHealth', amount: 40, full: true },
      },
    },
    upgrades: {
      label: 'LABORATORIO', desc: 'Mejoras roguelike y reliquias',
      symbols: ['star', 'diamond', 'dice', 'wrench', 'bolt', 'skull', 'seven'],
      prizes: {
        nothing:   { label: 'NADA', rarity: 'common', weight: 30, symbol: null, match: 0, effect: 'none' },
        powerup:   { label: 'POTENCIADOR', rarity: 'common', weight: 14, symbol: 'bolt', match: 2, effect: 'buff', random: true },
        upgrade:   { label: 'MEJORA DE ARMA', rarity: 'uncommon', weight: 10, symbol: 'wrench', match: 2, effect: 'upgrade', count: 1 },
        perk:      { label: 'ELIGE UNA MEJORA', rarity: 'rare', weight: 9, symbol: 'dice', match: 3, effect: 'perkPick' },
        relic:     { label: 'RELIQUIA', rarity: 'legendary', weight: 1.2, symbol: 'diamond', match: 3, effect: 'relic' },
        jam:       { label: '¡ATASCADA!', rarity: 'trap', weight: 4, symbol: 'skull', match: 2, effect: 'jam' },
        ambush:    { label: '¡EMBOSCADA!', rarity: 'trap', weight: 2.5, symbol: 'skull', match: 3, effect: 'ambush', count: [2, 3] },
        jackpot:   { label: 'J A C K P O T', rarity: 'legendary', weight: 0.5, symbol: 'seven', match: 3, effect: 'jackpot', chips: 50 },
      },
    },
    highRisk: {
      label: 'ALTO RIESGO', desc: 'Pagos enormes... o maldiciones',
      symbols: ['skull', 'diamond', 'crown', 'seven', 'grenade', 'dice'],
      prizes: {
        nothing:   { label: 'NADA', rarity: 'common', weight: 38, symbol: null, match: 0, effect: 'none' },
        double:    { label: 'x3 FICHAS', rarity: 'uncommon', weight: 12, symbol: 'dice', match: 2, effect: 'chips', multiplier: 3 },
        bigWin:    { label: 'x8 FICHAS', rarity: 'rare', weight: 4, symbol: 'diamond', match: 3, effect: 'chips', multiplier: 8 },
        relic:     { label: 'RELIQUIA', rarity: 'legendary', weight: 1.5, symbol: 'crown', match: 3, effect: 'relic' },
        curse:     { label: '¡PACTO MALDITO!', rarity: 'trap', weight: 6, symbol: 'skull', match: 3, effect: 'curse', multiplier: 6 },
        ambush:    { label: '¡EMBOSCADA!', rarity: 'trap', weight: 6, symbol: 'grenade', match: 3, effect: 'ambush', count: [3, 5] },
        jam:       { label: '¡ATASCADA!', rarity: 'trap', weight: 5, symbol: 'skull', match: 2, effect: 'jam' },
        jackpot:   { label: 'J A C K P O T', rarity: 'legendary', weight: 1.2, symbol: 'seven', match: 3, effect: 'jackpot', chips: 120 },
      },
    },
  },
  // Alias: tabla clásica (la usa la depuración para forzar premios)
  prizes: CLASSIC_PRIZES,
};
