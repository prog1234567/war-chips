// =============================================================
//  CONFIG.perks / CONFIG.relics / CONFIG.curses (forman parte de CONFIG).
//
//  Efectos (effects): claves de estadística de la partida (ver STAT_DEFAULTS en perks.js).
//   - Las claves que terminan en "Mul" se MULTIPLICAN (valor ^ acumulaciones).
//   - El resto se SUMAN (valor × acumulaciones).
//  Las reliquias y maldiciones pueden además activar "flags" que main.js consulta.
// =============================================================

export const PERKS = {
  // Selector de mejoras (estilo roguelike)
  picker: {
    choices: 3,               // cartas por elección
    rerollCost: 8,            // fichas por volver a tirar
    relicChance: 0.12,        // probabilidad de que una carta sea una reliquia
    curseChance: 0.55,        // tras un jefe: probabilidad de ofrecer un pacto maldito opcional
    afterBoss: true,          // elegir mejora tras cada oleada de jefe
    bossRarityBoost: 1.8,     // tras un jefe salen más épicas/legendarias
  },
  rarities: {
    common:    { label: 'COMÚN',      color: '#c9c4b0', weight: 60 },
    rare:      { label: 'RARA',       color: '#4fb4ff', weight: 28 },
    epic:      { label: 'ÉPICA',      color: '#c46bff', weight: 10 },
    legendary: { label: 'LEGENDARIA', color: '#ffd23a', weight: 3 },
  },

  // tags: sirven para las sinergias y para filtrar
  list: {
    vitality:     { name: 'Vitalidad',          icon: '❤️', rarity: 'common', maxStacks: 5, effects: { maxHealth: 20 },          desc: '+20 de vida máxima.' },
    regen:        { name: 'Regeneración',       icon: '💚', rarity: 'common', maxStacks: 4, effects: { regen: 1.5 },             desc: '+1.5 de cura pasiva por segundo.' },
    quickHands:   { name: 'Manos rápidas',      icon: '🖐️', rarity: 'common', maxStacks: 3, effects: { reloadMul: 0.82 },        desc: 'Recargas un 18% más rápido.' },
    swift:        { name: 'Pies ligeros',       icon: '👟', rarity: 'common', maxStacks: 3, effects: { moveSpeedMul: 1.08 },     desc: '+8% de velocidad de movimiento.' },
    deadeye:      { name: 'Ojo certero',        icon: '🎯', rarity: 'common', maxStacks: 4, effects: { critChance: 0.06 },       desc: '+6% de probabilidad de crítico.' },
    scavenger:    { name: 'Carroñero',          icon: '🪙', rarity: 'common', maxStacks: 3, effects: { chipsPerKill: 1 },        desc: '+1 ficha por cada baja.' },
    thrusters:    { name: 'Propulsores',        icon: '»',  rarity: 'common', maxStacks: 3, effects: { dashCooldownMul: 0.78 },  desc: 'El dash se recarga un 22% antes.' },
    plating:      { name: 'Blindaje',           icon: '🛡️', rarity: 'common', maxStacks: 4, effects: { damageTakenMul: 0.92 },   desc: 'Recibes un 8% menos de daño.' },
    quartermaster:{ name: 'Intendente',         icon: '▤',  rarity: 'common', maxStacks: 3, effects: { magazineMul: 1.25 },      desc: '+25% de capacidad de cargador.' },
    lethal:       { name: 'Golpe letal',        icon: '💥', rarity: 'rare',   maxStacks: 3, effects: { critMul: 0.5 },           desc: '+50% de daño crítico.' },
    vampire:      { name: 'Vampirismo',         icon: '🩸', rarity: 'rare',   maxStacks: 3, effects: { lifesteal: 0.04 },        desc: 'Recuperas el 4% del daño que haces.' },
    doubleJump:   { name: 'Doble salto',        icon: '🦘', rarity: 'rare',   maxStacks: 2, effects: { extraJumps: 1 },          desc: 'Un salto extra en el aire.' },
    trigger:      { name: 'Gatillo fácil',      icon: '⚡', rarity: 'rare',   maxStacks: 3, effects: { fireRateMul: 1.12 },      desc: '+12% de cadencia.' },
    engineer:     { name: 'Ingeniero',          icon: '🔧', rarity: 'rare',   maxStacks: 3, effects: { gadgetCooldownMul: 0.75 },desc: 'Los gadgets se recargan un 25% antes.' },
    magnet:       { name: 'Imán de fichas',     icon: '🧲', rarity: 'rare',   maxStacks: 2, effects: { magnetMul: 1.6 },         desc: '+60% de radio del imán de fichas.' },
    explosive:    { name: 'Munición explosiva', icon: '💣', rarity: 'epic',   maxStacks: 2, effects: { explosiveChance: 0.15 },  desc: 'Un 15% de los impactos explotan.' },
    executioner:  { name: 'Verdugo',            icon: '🪓', rarity: 'epic',   maxStacks: 2, effects: { executeBonus: 0.4 },      desc: '+40% de daño a enemigos con menos del 30% de vida.' },
    piercing:     { name: 'Penetración',        icon: '➶',  rarity: 'epic',   maxStacks: 1, effects: { pierce: 1 },              desc: 'Todas tus balas atraviesan enemigos.' },
    berserker:    { name: 'Berserker',          icon: '😡', rarity: 'legendary', maxStacks: 1, effects: { berserk: 0.7 },       desc: 'Hasta +70% de daño según la vida que te falte.' },
    overclock:    { name: 'Overclock',          icon: '🔺', rarity: 'legendary', maxStacks: 1, effects: { damageMul: 1.25, fireRateMul: 1.15 }, desc: '+25% de daño y +15% de cadencia.' },
  },

  // Sinergias: se activan solas al tener todas las mejoras de "requires"
  synergies: {
    hawkeye:   { name: 'Ojo de halcón',  icon: '🦅', requires: ['deadeye', 'lethal'],       effects: { critChance: 0.05, critMul: 0.3 },        desc: 'Ojo certero + Golpe letal: +5% crítico y +30% daño crítico.' },
    coldBlood: { name: 'Sangre fría',    icon: '🧊', requires: ['vampire', 'regen'],        effects: { lifesteal: 0.03, regenDelayMul: 0.5 },   desc: 'Vampirismo + Regeneración: +3% robo de vida y la cura empieza antes.' },
    acrobat:   { name: 'Acróbata',       icon: '🤸', requires: ['doubleJump', 'thrusters'], effects: { extraJumps: 1, dashCooldownMul: 0.85 },  desc: 'Doble salto + Propulsores: otro salto aéreo y dash más rápido.' },
    demolition:{ name: 'Demolición',     icon: '🧨', requires: ['explosive', 'engineer'],   effects: { explosiveChance: 0.1, explosiveRadiusMul: 1.4 }, desc: 'Munición explosiva + Ingeniero: más explosiones y más grandes.' },
    fortune:   { name: 'Buscafortunas',  icon: '💰', requires: ['scavenger', 'magnet'],     effects: { chipsPerKill: 1, doubleCoinChance: 0.12 }, desc: 'Carroñero + Imán: +1 ficha por baja y 12% de fichas dobles.' },
  },
};

// Reliquias: raras y con efectos que cambian el juego. flags = comportamiento especial
export const RELICS = {
  critChip:    { name: 'Moneda trucada',     icon: '🎲', flags: ['critChip'],    desc: 'Cada baja con crítico suelta una ficha extra.' },
  chaosSlots:  { name: 'Palanca del caos',   icon: '🎰', flags: ['chaosSlots'],  effects: { slotCostMul: 0.5 }, desc: 'Las tragaperras cuestan la mitad, pero el premio es totalmente aleatorio.' },
  vampFang:    { name: 'Colmillo de hierro', icon: '🦷', flags: ['killHeal'],    desc: 'Cada baja te cura 5 puntos.' },
  goldTrigger: { name: 'Gatillo dorado',     icon: '🔫', flags: ['lastBullet'],  desc: 'La última bala de cada cargador hace triple daño.' },
  phoenix:     { name: 'Pluma de fénix',     icon: '🔥', flags: ['phoenix'],     desc: 'Una vez por partida, al morir revives con el 50% de vida.' },
  luckyDice:   { name: 'Dado cargado',       icon: '🎯', flags: ['freeReroll'],  desc: 'Cada elección de mejora incluye una tirada gratis.' },
  adrenal:     { name: 'Glándula adrenal',   icon: '💉', flags: ['killDash'],    desc: 'Cada baja reduce 1 s el enfriamiento del dash.' },
  bloodChips:  { name: 'Fichas de sangre',   icon: '🩸', flags: ['bloodChips'],  effects: { chipMul: 1.5, damageTakenMul: 1.15 }, desc: '+50% de fichas por baja, pero recibes +15% de daño.' },
};

// Maldiciones opcionales: riesgo (enemigos/jugador) a cambio de recompensa
export const CURSES = {
  glass:     { name: 'Cañón de cristal', icon: '🥂', effects: { maxHealthMul: 0.7, damageMul: 1.4 },                desc: '-30% de vida máxima, +40% de daño.' },
  horde:     { name: 'Marea humana',     icon: '👥', effects: { enemyCountMul: 1.35, chipMul: 1.5 },             desc: '+35% de enemigos por oleada, +50% de fichas.' },
  brutal:    { name: 'Pacto brutal',     icon: '🗡️', effects: { enemyDamageMul: 1.3, critChance: 0.12 },         desc: 'Los enemigos hacen +30% de daño; +12% de crítico.' },
  tough:     { name: 'Carne de acero',   icon: '🦾', effects: { enemyHealthMul: 1.3, lifesteal: 0.05 },         desc: 'Enemigos con +30% de vida; +5% de robo de vida.' },
  greed:     { name: 'Codicia',          icon: '💸', effects: { regenMul: 0, chipMul: 1.8 },                     desc: 'Sin cura pasiva, pero +80% de fichas.' },
  haste:     { name: 'Frenesí enemigo',  icon: '🏃', effects: { enemySpeedMul: 1.2, fireRateMul: 1.2, moveSpeedMul: 1.08 }, desc: 'Enemigos +20% más rápidos; tú +20% cadencia y +8% velocidad.' },
};
