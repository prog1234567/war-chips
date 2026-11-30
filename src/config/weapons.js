// =============================================================
//  CONFIG.weapons — arsenal del jugador (forma parte de CONFIG).
//
//  Campos de cada arma (types.<id>):
//   name / short ......... nombre completo y corto (HUD)
//   ammo ................. tipo de munición (clave de ammoTypes); comparten reserva
//   infinite ............. reserva infinita (armas iniciales)
//   fireMode ............. 'auto' | 'semi' | 'burst' | 'charge'
//   holdRateMul .......... (semi) cadencia relativa si se mantiene el gatillo
//   burst ................ (burst) { count, interval }
//   charge ............... (charge) { time, min, damage: [min, max], autoFireAfter }
//   heat ................. sobrecalentamiento { perShot, coolRate, coolDelay, overheatTime, spreadMul }
//   chain ................ arco eléctrico entre enemigos { jumps, range, falloff }
//   damage · fireRate · pellets · spread · aimSpread · range
//   magazine · reloadTime · reloadStyle ('mag' | 'shell') · shellTime
//   headshotMultiplier · critBonus · pierce · zoomFov · projectile · splash
//   recoilKick · cameraKick · shootTrauma · tracer (color HDR [r,g,b]) · tracerWidth
//   experimental ......... solo sale con rareza épica o superior
// =============================================================

export const WEAPONS = {
  maxSlots: 4,              // armas que puedes llevar a la vez (teclas 1-4)
  startWeapon: 'rifle',
  switchTime: 0.3,          // segundos para cambiar de arma
  quickSwitchKey: 'KeyF',   // vuelve al arma anterior al instante
  quickSwitchTime: 0.16,
  // Armas que pueden salir en premios normales (tragaperras, cofres)
  prizePool: ['pistol', 'revolver', 'smg', 'burstRifle', 'shotgun', 'autoShotgun', 'dmr', 'sniper', 'lmg', 'launcher'],
  // Armas experimentales: solo con rareza épica o legendaria
  experimentalPool: ['railgun', 'tesla'],
  upgrades: {               // mejora de arma (premio 🔧): una al azar
    damage: 0.2,            // +20% daño
    fireRate: 0.15,         // +15% cadencia
    magazine: 0.3,          // +30% cargador
  },

  // --- Munición por tipo (reserva compartida entre armas del mismo calibre) ---
  // grant: munición que se añade a la reserva al conseguir un arma de ese tipo
  ammoTypes: {
    pistol:    { name: '9 mm',       icon: '⁍', max: 180, grant: 60 },
    rifle:     { name: '5.56 mm',    icon: '⁌', max: 420, grant: 150 },
    shells:    { name: 'Cartuchos',  icon: '◉', max: 56,  grant: 24 },
    sniper:    { name: '.338',       icon: '▮', max: 40,  grant: 15 },
    explosive: { name: 'Granadas',   icon: '●', max: 20,  grant: 8 },
    energy:    { name: 'Celdas',     icon: 'ϟ', max: 240, grant: 90 },
    gold:      { name: 'Oro',        icon: '★', max: 777, grant: 777 },
  },

  // --- Rarezas de arma (al conseguir un arma se sortea) ---
  // mods: nº de modificadores aleatorios · statMul: multiplicador de daño base
  rarities: {
    common:    { label: 'COMÚN',      color: '#c9c4b0', mods: 0, statMul: 1.0,  weight: 55 },
    rare:      { label: 'RARA',       color: '#4fb4ff', mods: 1, statMul: 1.06, weight: 28 },
    epic:      { label: 'ÉPICA',      color: '#c46bff', mods: 2, statMul: 1.12, weight: 13 },
    legendary: { label: 'LEGENDARIA', color: '#ffd23a', mods: 3, statMul: 1.2,  weight: 4 },
  },
  rarityOrder: ['common', 'rare', 'epic', 'legendary'],

  // --- Modificadores aleatorios ---
  // stat: suma a inst.mods[stat] un valor en [range] · trait: propiedad especial
  // group: dos modificadores del mismo grupo no salen juntos
  modifiers: {
    damage:     { label: 'DAÑO',        icon: '✚', stat: 'damage',   range: [0.1, 0.25], weight: 10 },
    fireRate:   { label: 'CADENCIA',    icon: '»', stat: 'fireRate', range: [0.08, 0.2], weight: 9 },
    magazine:   { label: 'CARGADOR',    icon: '▤', stat: 'magazine', range: [0.25, 0.6], weight: 8 },
    crit:       { label: 'CRÍTICO',     icon: '✦', stat: 'crit',     range: [0.06, 0.14], weight: 8 },
    pierce:     { label: 'PERFORANTE',  icon: '➶', trait: 'pierce', weight: 5 },
    incendiary: { label: 'INCENDIARIA', icon: '🔥', trait: 'incendiary', group: 'element', weight: 5 },
    electric:   { label: 'ELÉCTRICA',   icon: 'ϟ', trait: 'electric', group: 'element', weight: 5 },
  },

  // --- Efectos de estado que aplican las balas especiales ---
  status: {
    incendiary: { chance: 0.4, dps: 16, duration: 3 },               // quemadura (daño por segundo)
    electric:   { chance: 0.25, jumps: 2, range: 6, damage: 0.5, stun: 0.4 }, // arco + aturdimiento breve
  },

  types: {
    // ------------------------------------------------------------ pistolas
    pistol: {
      name: 'Pistola P9', short: 'P9', ammo: 'pistol', infinite: true,
      fireMode: 'semi', holdRateMul: 0.6,
      damage: 27, fireRate: 7, pellets: 1, spread: 0.009, range: 120,
      magazine: 15, reloadTime: 1.1, headshotMultiplier: 2.6,
      recoilKick: 0.4, cameraKick: 0.012, shootTrauma: 0.07,
    },
    revolver: {
      name: 'Magnum .44', short: 'MAGNUM', ammo: 'pistol',
      fireMode: 'semi', holdRateMul: 0.75,
      damage: 72, fireRate: 2.4, pellets: 1, spread: 0.006, range: 140,
      magazine: 6, reloadTime: 2.0, reloadStyle: 'shell', shellTime: 0.32, headshotMultiplier: 3, critBonus: 0.1,
      recoilKick: 1, cameraKick: 0.05, shootTrauma: 0.25,
    },
    // ------------------------------------------------------------ subfusiles
    smg: {
      name: 'Subfusil', short: 'SUBFUSIL', ammo: 'pistol',
      fireMode: 'auto',
      damage: 13, fireRate: 15, pellets: 1, spread: 0.022, range: 80,
      magazine: 40, reloadTime: 1.3, headshotMultiplier: 2,
      recoilKick: 0.22, cameraKick: 0.007, shootTrauma: 0.06,
    },
    // ------------------------------------------------------------ rifles de asalto
    rifle: {
      name: 'Fusil de asalto', short: 'FUSIL', ammo: 'rifle', infinite: true,
      fireMode: 'auto',
      damage: 20, fireRate: 9, pellets: 1, spread: 0.008, range: 150,
      magazine: 30, reloadTime: 1.6, headshotMultiplier: 2.5,
      recoilKick: 0.35, cameraKick: 0.012, shootTrauma: 0.1,
    },
    burstRifle: {
      name: 'Fusil de ráfaga BR-3', short: 'BR-3', ammo: 'rifle',
      fireMode: 'burst', burst: { count: 3, interval: 0.065 },
      damage: 26, fireRate: 3.4, pellets: 1, spread: 0.005, range: 170,
      magazine: 30, reloadTime: 1.7, headshotMultiplier: 2.6,
      recoilKick: 0.3, cameraKick: 0.01, shootTrauma: 0.08,
    },
    // ------------------------------------------------------------ escopetas
    shotgun: {
      name: 'Escopeta táctica', short: 'ESCOPETA', ammo: 'shells',
      fireMode: 'semi', holdRateMul: 1,
      damage: 15, fireRate: 1.6, pellets: 9, spread: 0.075, range: 40,
      magazine: 6, reloadTime: 2.2, reloadStyle: 'shell', shellTime: 0.42, headshotMultiplier: 1.5,
      recoilKick: 1, cameraKick: 0.05, shootTrauma: 0.4,
    },
    autoShotgun: {
      name: 'Escopeta automática AA-12', short: 'AA-12', ammo: 'shells',
      fireMode: 'auto',
      damage: 11, fireRate: 4.6, pellets: 7, spread: 0.09, range: 32,
      magazine: 12, reloadTime: 2.6, headshotMultiplier: 1.4,
      recoilKick: 0.7, cameraKick: 0.03, shootTrauma: 0.25,
    },
    // ------------------------------------------------------------ precisión (con zoom)
    dmr: {
      name: 'Tirador designado M14', short: 'M14', ammo: 'sniper',
      fireMode: 'semi', holdRateMul: 0.7,
      damage: 64, fireRate: 3.6, pellets: 1, spread: 0.014, aimSpread: 0.002, range: 220,
      magazine: 12, reloadTime: 2.0, headshotMultiplier: 2.6, zoomFov: 45,
      recoilKick: 0.6, cameraKick: 0.03, shootTrauma: 0.16,
    },
    sniper: {
      name: 'Rifle de precisión', short: 'PRECISIÓN', ammo: 'sniper',
      fireMode: 'semi', holdRateMul: 1,
      damage: 170, fireRate: 1.2, pellets: 1, spread: 0.03, aimSpread: 0, range: 300,
      magazine: 5, reloadTime: 2.4, headshotMultiplier: 3, pierce: true, zoomFov: 28,
      recoilKick: 1, cameraKick: 0.06, shootTrauma: 0.35,
    },
    // ------------------------------------------------------------ ametralladora ligera (sobrecalentamiento)
    lmg: {
      name: 'Ametralladora ligera M60', short: 'M60', ammo: 'rifle',
      fireMode: 'auto',
      damage: 19, fireRate: 11, pellets: 1, spread: 0.02, range: 160,
      magazine: 100, reloadTime: 3.6, headshotMultiplier: 2,
      heat: { perShot: 0.013, coolRate: 0.4, coolDelay: 0.3, overheatTime: 2.2, spreadMul: 2.2 },
      recoilKick: 0.3, cameraKick: 0.011, shootTrauma: 0.1,
    },
    // ------------------------------------------------------------ lanzagranadas
    launcher: {
      name: 'Lanzagranadas', short: 'LANZAGR.', ammo: 'explosive',
      fireMode: 'semi', holdRateMul: 1,
      damage: 160, fireRate: 1.1, pellets: 1, spread: 0.01, range: 0,
      magazine: 4, reloadTime: 2.6, reloadStyle: 'shell', shellTime: 0.6, headshotMultiplier: 1,
      projectile: { speed: 28, gravity: 14, radius: 4.5 }, // radio de explosión
      recoilKick: 1, cameraKick: 0.05, shootTrauma: 0.3,
    },
    // ------------------------------------------------------------ experimentales / energía
    railgun: {
      name: 'Cañón de riel XR-9', short: 'XR-9 ϟ', ammo: 'energy', experimental: true,
      fireMode: 'charge', charge: { time: 1.1, min: 0.25, damage: [0.3, 1], autoFireAfter: 0.5 },
      damage: 280, fireRate: 1.4, pellets: 1, spread: 0, range: 320,
      magazine: 5, reloadTime: 2.4, headshotMultiplier: 2.2, pierce: true, zoomFov: 40,
      tracer: [0.6, 2.6, 3.2], tracerWidth: 4,
      recoilKick: 1, cameraKick: 0.07, shootTrauma: 0.45,
    },
    tesla: {
      name: 'Arco Tesla', short: 'TESLA ϟ', ammo: 'energy', experimental: true,
      fireMode: 'auto',
      damage: 10, fireRate: 12, pellets: 1, spread: 0.012, range: 28,
      magazine: 60, reloadTime: 2.0, headshotMultiplier: 1.5,
      chain: { jumps: 3, range: 7, falloff: 0.7 },
      heat: { perShot: 0.018, coolRate: 0.55, coolDelay: 0.2, overheatTime: 1.8, spreadMul: 1.4 },
      tracer: [1.2, 1.8, 3.4], tracerWidth: 2,
      recoilKick: 0.1, cameraKick: 0.004, shootTrauma: 0.04,
    },
    // ------------------------------------------------------------ legendaria del casino
    legendary: {
      name: 'AURUM-777', short: 'AURUM ★', ammo: 'gold', legendary: true,
      fireMode: 'auto',
      damage: 32, fireRate: 13, pellets: 1, spread: 0.01, range: 200,
      magazine: 77, reloadTime: 1.4, headshotMultiplier: 2.5,
      splash: { radius: 1.8, factor: 0.5 }, // balas explosivas: 50% del daño en área
      tracer: [3, 2.2, 0.6],
      recoilKick: 0.3, cameraKick: 0.01, shootTrauma: 0.12,
    },
  },
};
