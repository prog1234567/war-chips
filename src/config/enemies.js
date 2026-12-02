// =============================================================
//  CONFIG.enemies — tipos de enemigo y su IA (forma parte de CONFIG).
//
//  Campos comunes:
//   health · speed (m/s) · meleeDamage · armor (0..1) · scale · coins [min, max]
//   uniform / vest / helmet ... colores del modelo
//   ai ...... comportamiento (ver enemyAI.js): 'assault' | 'sniper' | 'grenadier' |
//             'kamikaze' | 'shield' | 'medic' | 'stealth' | 'drone' | 'commander'
//   model ... 'soldier' (por defecto) | 'drone'
//   ranged .. null = solo cuerpo a cuerpo, o { range, preferredRange, fireInterval,
//             burst, burstInterval, damage, bulletSpeed, spread, style }
//   gear .... piezas visuales extra del soldado (antenna, pads, heavyHelmet, goggles,
//             optic, bigGun, longGun, shield, medic, bomb, tank, beret)
//   maxAlive  tope de enemigos de este tipo vivos a la vez
//   Parámetros propios de cada IA: sniper, grenade, explosion, shield, heal, cloak, aura, hover
// =============================================================

export const ENEMIES = {
  types: {
    grunt: {
      name: 'Soldado raso', ai: 'assault',
      health: 90, speed: 3.2, meleeDamage: 15, armor: 0, scale: 1.0,
      uniform: 0x5b6b3a, vest: 0x4a5530, helmet: 0x4f5a34,
      coins: [1, 2], ranged: null, gear: {},
    },
    rifleman: {
      name: 'Fusilero', ai: 'assault',
      health: 120, speed: 4.6, meleeDamage: 12, armor: 0, scale: 1.0,
      uniform: 0x6e6247, vest: 0x584e37, helmet: 0x5a5440,
      coins: [2, 3], gear: { antenna: true, optic: true },
      ranged: {
        range: 24,            // distancia máxima a la que dispara
        preferredRange: 13,   // se detiene a esta distancia y hace strafe
        fireInterval: 1.5,    // segundos entre disparos/ráfagas
        burst: 1,             // balas por ráfaga
        burstInterval: 0,
        damage: 10,
        bulletSpeed: 36,      // balas visibles y esquivables
        spread: 0.07,         // imprecisión
      },
    },
    elite: {
      name: 'Élite', ai: 'assault',
      health: 320, speed: 4.0, meleeDamage: 20, armor: 0.15, scale: 1.06,
      uniform: 0x2f3236, vest: 0x1b1d20, helmet: 0x7a1e1a,
      coins: [4, 6], gear: { antenna: true, optic: true, goggles: true },
      ranged: {
        range: 28, preferredRange: 15, fireInterval: 2.4,
        burst: 4, burstInterval: 0.09, damage: 9, bulletSpeed: 44, spread: 0.045,
      },
    },
    heavy: {
      name: 'Pesado', ai: 'assault',
      health: 750, speed: 2.1, meleeDamage: 35, armor: 0.3, scale: 1.45,
      uniform: 0x4a4a42, vest: 0x2d2e29, helmet: 0x3a3b35,
      coins: [7, 10], ranged: null, gear: { pads: true, heavyHelmet: true, bigGun: true },
    },
    boss: {
      name: 'Jefe Comandante', ai: 'assault',
      health: 2200, speed: 2.6, meleeDamage: 45, armor: 0.35, scale: 1.72,
      uniform: 0x2b1d24, vest: 0x18151a, helmet: 0xb8860b,
      coins: [20, 30], gear: { antenna: true, optic: true, pads: true, heavyHelmet: true, bigGun: true },
      ranged: {
        range: 34, preferredRange: 17, fireInterval: 2.1,
        burst: 5, burstInterval: 0.08, damage: 11, bulletSpeed: 46, spread: 0.04,
      },
    },

    // ---------------------------------------------------------------- nuevos
    // Francotirador: se queda lejos, apunta con un láser rojo de aviso y dispara una bala muy rápida
    sniper: {
      name: 'Francotirador', ai: 'sniper',
      health: 95, speed: 3.4, meleeDamage: 10, armor: 0, scale: 1.0,
      uniform: 0x6b6a4a, vest: 0x4d4c33, helmet: 0x55553a,
      coins: [3, 5], gear: { longGun: true, optic: true, goggles: true },
      ranged: { range: 70, preferredRange: 32, fireInterval: 0, burst: 1, burstInterval: 0, damage: 34, bulletSpeed: 140, spread: 0.004, style: 'sniper' },
      sniper: {
        aimTime: 1.7,         // segundos con el láser encima antes de disparar
        cooldown: 2.6,        // tras disparar
        laserColor: [4, 0.25, 0.2],
        retreatRange: 12,     // si te acercas más, se retira
      },
    },
    // Granadero: mantiene distancia media y lanza granadas con aviso en el suelo
    grenadier: {
      name: 'Granadero', ai: 'grenadier',
      health: 150, speed: 3.6, meleeDamage: 14, armor: 0.1, scale: 1.04,
      uniform: 0x5e5038, vest: 0x3f3626, helmet: 0x4b4130,
      coins: [3, 5], ranged: null, gear: { tank: true, pads: true },
      grenade: {
        interval: 4.6,        // segundos entre lanzamientos
        minRange: 6, maxRange: 26, preferredRange: 16,
        flightTime: 1.15,     // duración del arco
        fuse: 1.1,            // tras caer (el aviso rojo se ve todo ese tiempo)
        radius: 4.2, damage: 38,
      },
    },
    // Kamikaze: corre hacia ti, pita y explota (también si lo matas cerca de otros)
    kamikaze: {
      name: 'Kamikaze', ai: 'kamikaze',
      health: 55, speed: 6.8, meleeDamage: 8, armor: 0, scale: 0.95,
      uniform: 0x7a3a2a, vest: 0x2a2220, helmet: 0x3a2a24,
      coins: [2, 3], ranged: null, gear: { bomb: true },
      explosion: {
        triggerRange: 2.6,    // empieza la cuenta atrás a esta distancia
        fuse: 0.55,
        radius: 4.2, damage: 42,       // al jugador
        enemyDamage: 160,              // a otros enemigos (al detonar o morir)
        onDeath: true,                 // explota también al morir
      },
    },
    // Escudero: escudo antidisturbios frontal; hay que rodearlo o usar explosivos
    shield: {
      name: 'Escudero', ai: 'shield',
      health: 280, speed: 2.9, meleeDamage: 24, armor: 0.05, scale: 1.1,
      uniform: 0x3c4a5a, vest: 0x26303b, helmet: 0x2e3a48,
      coins: [4, 6], gear: { shield: true, pads: true },
      turnRate: 2.2,          // gira despacio: puedes flanquearlo
      shield: { arc: 70, block: 0.92 }, // grados a cada lado del frente y % de daño bloqueado
      ranged: { range: 14, preferredRange: 5, fireInterval: 1.4, burst: 1, burstInterval: 0, damage: 8, bulletSpeed: 34, spread: 0.09 },
    },
    // Médico: se queda detrás y cura a sus compañeros heridos
    medic: {
      name: 'Médico', ai: 'medic',
      health: 110, speed: 4.4, meleeDamage: 10, armor: 0, scale: 1.0,
      uniform: 0xd4d0c4, vest: 0x9a968c, helmet: 0xe0ddd2,
      coins: [3, 5], gear: { medic: true },
      heal: { range: 9, interval: 0.6, amount: 0.07, searchRange: 26, keepAway: 11 }, // amount = % de vida máx.
      ranged: { range: 16, preferredRange: 12, fireInterval: 1.8, burst: 1, burstInterval: 0, damage: 7, bulletSpeed: 34, spread: 0.08 },
    },
    // Infiltrado: casi invisible hasta que está cerca; intenta atacarte por la espalda
    infiltrator: {
      name: 'Infiltrado', ai: 'stealth',
      health: 100, speed: 5.6, meleeDamage: 30, armor: 0, scale: 0.98,
      uniform: 0x1c1f24, vest: 0x121417, helmet: 0x15171a,
      coins: [4, 6], ranged: null, gear: { goggles: true },
      cloak: { opacity: 0.1, revealRange: 5.5, revealTime: 2.2, flankDistance: 5 },
    },
    // Dron: vuela en círculos sobre ti y dispara ráfagas cortas
    drone: {
      name: 'Dron', ai: 'drone', model: 'drone',
      health: 70, speed: 6.5, meleeDamage: 0, armor: 0, scale: 1.0,
      uniform: 0x3a3f46, vest: 0x22262b, helmet: 0xff3a2a,
      coins: [2, 4],
      hover: { height: 4.6, bob: 0.35, orbitRadius: 12, orbitSpeed: 0.45 },
      ranged: { range: 26, preferredRange: 12, fireInterval: 1.9, burst: 3, burstInterval: 0.1, damage: 6, bulletSpeed: 40, spread: 0.06, style: 'drone' },
    },
    // Comandante: da bonus a los aliados cercanos (daño, velocidad, blindaje)
    commander: {
      name: 'Comandante', ai: 'commander', maxAlive: 1,
      health: 620, speed: 3.0, meleeDamage: 25, armor: 0.2, scale: 1.18,
      uniform: 0x3a2f22, vest: 0x2a2219, helmet: 0x8a6a2a,
      coins: [8, 12], gear: { antenna: true, beret: true, pads: true, optic: true },
      aura: { radius: 11, damageMul: 1.25, speedMul: 1.15, armorAdd: 0.1, color: 0xffc23a },
      ranged: { range: 30, preferredRange: 20, fireInterval: 2.0, burst: 3, burstInterval: 0.1, damage: 9, bulletSpeed: 42, spread: 0.05 },
    },
    // Soldado enemigo (AK-47) del Modo Historia (colores de facción aplicados desde factions.js)
    story_soldier: {
      name: 'Soldado enemigo (AK-47)', ai: 'assault',
      health: 105, speed: 4.2, meleeDamage: 12, armor: 0, scale: 1.0,
      uniform: 0x625a3e, vest: 0x423d2b, helmet: 0x4e4833,
      coins: [0, 0], gear: { pads: true, ak47: true },
      ranged: {
        range: 28,
        preferredRange: 10,
        fireInterval: 1.7,
        burst: 3,
        burstInterval: 0.11,
        damage: 9,
        bulletSpeed: 38,
        spread: 0.065,
      },
    },
    story_mg: {
      name: 'Ametrallador (Nido)', ai: 'assault',
      health: 185, speed: 2.3, meleeDamage: 14, armor: 0.15, scale: 1.08,
      uniform: 0x625a3e, vest: 0x423d2b, helmet: 0x4e4833,
      coins: [0, 0], gear: { bigGun: true, pads: true, heavyHelmet: true, ammoBelt: true, ak47: true },
      ranged: {
        range: 34,
        preferredRange: 18,
        fireInterval: 2.2,
        burst: 6,
        burstInterval: 0.085,
        damage: 8,
        bulletSpeed: 40,
        spread: 0.075,
      },
    },
    story_sniper: {
      name: 'Francotirador (Tejado)', ai: 'sniper',
      health: 90, speed: 2.8, meleeDamage: 10, armor: 0, scale: 1.0,
      uniform: 0x625a3e, vest: 0x423d2b, helmet: 0x4e4833,
      coins: [0, 0], gear: { longGun: true, optic: true, goggles: true, ghillie: true },
      ranged: { range: 75, preferredRange: 34, fireInterval: 0, burst: 1, burstInterval: 0, damage: 30, bulletSpeed: 135, spread: 0.005, style: 'sniper' },
      sniper: {
        aimTime: 1.9,
        cooldown: 2.8,
        laserColor: [4, 0.25, 0.2],
        retreatRange: 10,
      },
    },
    story_grenadier: {
      name: 'Granadero', ai: 'grenadier',
      health: 130, speed: 3.6, meleeDamage: 12, armor: 0.05, scale: 1.02,
      uniform: 0x625a3e, vest: 0x423d2b, helmet: 0x4e4833,
      coins: [0, 0], gear: { tank: true, pads: true, satchel: true, ak47: true },
      ranged: null,
      grenade: {
        interval: 4.8,
        minRange: 6, maxRange: 28, preferredRange: 15,
        flightTime: 1.15,
        fuse: 1.15,
        radius: 4.0, damage: 32,
      },
    },
  },

  // --- IA general ---
  ai: {
    sightRange: 70,           // distancia máxima de visión (la niebla/tormenta la reduce)
    feelerDistance: 1.3,      // "antenas" para esquivar obstáculos
    feelerAngles: [0.6, 1.2, 1.8],
    flankChance: 0.45,        // probabilidad de que un tirador tome el rol de flanqueador
    flankOffset: 9,           // metros laterales del punto de flanqueo
    coverHealth: 0.4,         // con menos vida que esto busca cobertura
    coverTime: 2.6,           // segundos a cubierto antes de volver
    coverCooldown: 7,
    coverSearchRadius: 7,
    shareIntel: true,         // los que no te ven van a tu última posición conocida
  },

  // --- Estados alterados ---
  status: {
    burnTick: 0.25,           // cada cuánto aplica daño la quemadura
    stunSpeedMul: 0,          // aturdido: no se mueve
  },

  hitFlashTime: 0.07,         // duración del flash al recibir un impacto
  spawnDropHeight: 4.5,       // saltan desde lo alto del muro
  corpseTime: 4,              // segundos que el cuerpo queda en el suelo
  lineOfSightInterval: 0.25,  // cada cuánto comprueban si te ven
  minSpawnDistance: 14,       // distancia mínima al jugador al aparecer
};
