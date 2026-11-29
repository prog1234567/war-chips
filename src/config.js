// =============================================================
//  CONFIG: todos los valores de balance y ajuste del juego.
//  Cambia números aquí para afinar la sensación sin tocar la lógica.
// =============================================================

export const CONFIG = {
  // --- Render y postprocesado ---
  render: {
    maxPixelRatio: 1.5,       // limita la resolución en pantallas retina (rendimiento)
    exposure: 1.05,           // exposición del tone mapping ACES
    fogColor: 0x8a7258,       // niebla de polvo (marrón arena)
    fogDensity: 0.019,
    shadows: true,            // sombras del sol (desactívalo si va lento)
    shadowMapSize: 2048,
    bloom: {
      strength: 0.28,         // bloom sutil: el neón queda reservado al gambling y luces
      radius: 0.4,
      threshold: 0.88,
    },
    ssao: {
      kernelSize: 16,
      kernelRadius: 0.85,
      minDistance: 0.001,
      maxDistance: 0.08,
    },
    dof: {
      focus: 19,
      aperture: 0.00014,
      maxblur: 0.0045,
    },
    postfx: {
      baseAberration: 0.00045, // ligera aberración cromática en los bordes
      baseVignette: 0.22,      // viñeta cinematográfica suave
      grain: 0.022,            // grano de película sutil
      contrast: 1.06,
      saturation: 1.08,
    },
    dynamicRes: {
      enabled: true,
      minFps: 52,             // si baja de este umbral, reduce la escala de resolución
      recoverFps: 58,         // si supera este umbral de forma estable, la recupera
      minScale: 0.65,
      step: 0.08,
      checkInterval: 1.5,     // segundos entre comprobaciones
    },
    presets: {
      low: {
        pixelRatio: 0.85, msaa: 0, shadows: false, shadowMapSize: 0, towerShadows: false,
        ssao: false, bloom: false, godrays: false, dof: false,
        particleScale: 0.35, maxDecals: 40, motesPerSecond: 6,
      },
      medium: {
        pixelRatio: 1.0, msaa: 2, shadows: true, shadowMapSize: 1024, towerShadows: false,
        ssao: false, bloom: true, godrays: false, dof: false,
        particleScale: 0.65, maxDecals: 80, motesPerSecond: 14,
      },
      high: {
        pixelRatio: 1.25, msaa: 4, shadows: true, shadowMapSize: 2048, towerShadows: false,
        ssao: true, bloom: true, godrays: true, dof: true,
        particleScale: 1.0, maxDecals: 140, motesPerSecond: 25,
      },
      ultra: {
        pixelRatio: 1.5, msaa: 4, shadows: true, shadowMapSize: 2048, towerShadows: true,
        ssao: true, bloom: true, godrays: true, dof: true,
        particleScale: 1.25, maxDecals: 200, motesPerSecond: 36,
      },
    },
  },

  // --- Iluminación (atardecer) ---
  lighting: {
    sunColor: 0xffb27a,
    sunIntensity: 2.4,
    hemiSky: 0x9fb0c8,
    hemiGround: 0x3b2f24,
    hemiIntensity: 0.6,
    floodColor: 0xdfe8ff,     // focos de las torres de vigilancia
    floodIntensity: 60,
  },

  // --- Arena ---
  arena: {
    size: 64,                 // lado de la base (unidades ≈ metros)
    wallHeight: 4.5,
    wallThickness: 1,
  },

  // --- Jugador ---
  player: {
    maxHealth: 100,
    walkSpeed: 7,
    sprintSpeed: 11.5,
    groundAccel: 14,          // qué tan rápido alcanza la velocidad objetivo en el suelo
    airAccel: 4,              // control en el aire
    jumpForce: 8,
    gravity: 24,
    eyeHeight: 1.7,
    bodyHeight: 1.8,          // altura para colisiones y balas enemigas
    radius: 0.45,             // radio de colisión
    mouseSensitivity: 0.0022,
    baseFov: 75,
    sprintFov: 86,            // FOV al esprintar (sensación de velocidad)
    fovLerpSpeed: 8,
    invulnerabilityTime: 0.3, // segundos de invulnerabilidad tras recibir daño
    knockbackForce: 8,        // empuje al recibir un golpe cuerpo a cuerpo
    headBobAmount: 0.045,
  },

  // --- Movimiento avanzado: agacharse, deslizarse y dash ---
  movement: {
    crouch: {
      keys: ['KeyC', 'ControlLeft'], // ⚠ Ctrl+W cierra la pestaña en algunos navegadores
      mode: 'hold',             // 'hold' = mantener · 'toggle' = alternar
      eyeHeight: 1.0,           // altura de la cámara agachado (de pie: player.eyeHeight)
      bodyHeight: 1.1,          // altura de colisión agachado (de pie: player.bodyHeight)
      transitionSpeed: 10,      // suavizado de la cámara al bajar/subir
      speedMultiplier: 0.5,     // velocidad agachado
      spreadMultiplier: 0.45,   // dispersión de disparo agachado (menos = más preciso)
      recoilMultiplier: 0.6,    // retroceso agachado
    },
    slide: {
      minSpeed: 8,              // velocidad mínima para que agacharse al correr sea un slide
      boost: 5,                 // impulso extra al empezar (m/s)
      duration: 0.8,            // duración máxima
      friction: 2.2,            // cuánto frena (decaimiento exponencial)
      endSpeed: 4,              // si baja de esta velocidad, termina
      cameraTilt: 0.09,         // inclinación de cámara (radianes)
      fovPunch: 5,
      cooldown: 0.5,
    },
    dash: {
      keys: ['KeyQ'],
      doubleTapKey: 'ShiftLeft', // doble toque de esta tecla también hace dash
      doubleTapEnabled: true,
      doubleTapWindow: 0.25,    // s entre los dos toques
      distance: 7,              // metros recorridos
      duration: 0.18,           // segundos que dura el impulso
      cooldown: 10,
      invulnerability: 0.25,    // s de invulnerabilidad al empezar
      endSpeedKeep: 0.3,        // fracción de la velocidad del dash que se conserva al acabar
      fovPunch: 12,
      radialBlur: 0.06,         // desenfoque radial al hacer dash
      cameraTilt: 0.05,         // inclinación si el dash es lateral
    },
  },

  // --- Valores comunes a todas las armas del jugador ---
  weapon: {
    damageVariance: 0.12,     // ±12% de daño aleatorio
    critChance: 0.08,         // probabilidad de crítico aleatorio
    critMultiplier: 1.8,
    recoilRecovery: 14,
    cameraKickRecovery: 10,
    tracerLife: 0.05,
    muzzleFlashTime: 0.05,
    viewOffset: { x: 0.2, y: -0.22, z: -0.38 }, // posición del arma respecto a la cámara
  },

  // --- Arsenal ---
  // damage: por bala/perdigón · fireRate: disparos/s · pellets: perdigones por disparo
  // spread: dispersión · magazine: cargador · reserve: munición de reserva (Infinity = infinita)
  // reloadTime: s · recoilKick: retroceso del modelo · cameraKick: salto de cámara
  // shootTrauma: screen shake por disparo · pierce: atraviesa enemigos
  // zoomFov: apuntado con clic derecho · projectile: dispara granadas · splash: balas explosivas
  weapons: {
    maxSlots: 3,              // armas que puedes llevar a la vez
    startWeapon: 'rifle',
    switchTime: 0.3,          // segundos para cambiar de arma
    prizePool: ['smg', 'shotgun', 'sniper', 'launcher'], // armas que puede dar una tragaperras
    upgrades: {               // mejora de arma (premio 🔧🔧): una al azar
      damage: 0.2,            // +20% daño
      fireRate: 0.15,         // +15% cadencia
      magazine: 0.3,          // +30% cargador
    },
    types: {
      rifle: {
        name: 'Fusil de asalto', short: 'FUSIL',
        damage: 20, fireRate: 9, pellets: 1, spread: 0.008, range: 150,
        magazine: 30, reserve: Infinity, reloadTime: 1.6, headshotMultiplier: 2.5,
        recoilKick: 0.35, cameraKick: 0.012, shootTrauma: 0.1,
      },
      smg: {
        name: 'Subfusil', short: 'SUBFUSIL',
        damage: 13, fireRate: 15, pellets: 1, spread: 0.022, range: 80,
        magazine: 40, reserve: 240, reloadTime: 1.3, headshotMultiplier: 2,
        recoilKick: 0.22, cameraKick: 0.007, shootTrauma: 0.06,
      },
      shotgun: {
        name: 'Escopeta táctica', short: 'ESCOPETA',
        damage: 15, fireRate: 1.6, pellets: 9, spread: 0.075, range: 40,
        magazine: 6, reserve: 36, reloadTime: 2.2, headshotMultiplier: 1.5,
        recoilKick: 1, cameraKick: 0.05, shootTrauma: 0.4,
      },
      sniper: {
        name: 'Rifle de precisión', short: 'PRECISIÓN',
        damage: 170, fireRate: 1.2, pellets: 1, spread: 0.03, aimSpread: 0, range: 300,
        magazine: 5, reserve: 25, reloadTime: 2.4, headshotMultiplier: 3, pierce: true, zoomFov: 28,
        recoilKick: 1, cameraKick: 0.06, shootTrauma: 0.35,
      },
      launcher: {
        name: 'Lanzagranadas', short: 'LANZAGR.',
        damage: 160, fireRate: 1.1, pellets: 1, spread: 0.01, range: 0,
        magazine: 4, reserve: 16, reloadTime: 2.6, headshotMultiplier: 1,
        projectile: { speed: 28, gravity: 14, radius: 4.5 }, // radio de explosión
        recoilKick: 1, cameraKick: 0.05, shootTrauma: 0.3,
      },
      legendary: {
        name: 'AURUM-777', short: 'AURUM ★', legendary: true,
        damage: 32, fireRate: 13, pellets: 1, spread: 0.01, range: 200,
        magazine: 77, reserve: 777, reloadTime: 1.4, headshotMultiplier: 2.5,
        splash: { radius: 1.8, factor: 0.5 }, // balas explosivas: 50% del daño en área
        recoilKick: 0.3, cameraKick: 0.01, shootTrauma: 0.12,
      },
    },
  },

  // --- Potenciadores temporales ---
  buffs: {
    doubleDamage: { name: 'DAÑO x2', icon: '🔥', duration: 12 },
    speed: { name: 'VELOCIDAD', icon: '⚡', duration: 15, multiplier: 1.4 },
    invuln: { name: 'INVULNERABLE', icon: '✨', duration: 5 },
    shield: { name: 'ESCUDO', icon: '🛡️', duration: 20, amount: 60 }, // absorbe 60 de daño
  },

  // --- Tragaperras ---
  slots: {
    interactRange: 2.4,       // distancia para que aparezca "[E] Jugar"
    spinSpeed: 24,            // símbolos por segundo mientras giran
    reelStopTimes: [0.9, 1.5, 2.1], // cuándo empieza a frenar cada rodillo
    nearMissExtra: 1.1,       // segundos extra de suspense en el tercer rodillo
    nearMissChance: 0.35,     // en un "NADA", probabilidad de mostrar 7-7-✗
    resultTime: 1.8,          // cuánto se muestra el resultado
    machineLights: true,      // luz puntual de color en cada máquina (rendimiento)
    // Máquinas: posición fija, coste, usos por oleada y perfil de probabilidades
    machines: [
      { name: 'CEREZA LOCA', x: -31.4, z: -20, ry: Math.PI / 2, cost: 5, usesPerWave: 4, color: 0xff2bd6, odds: 'cheap' },
      { name: 'BALA DE ORO', x: 12, z: -31.4, ry: 0, cost: 12, usesPerWave: 3, color: 0xffc400, odds: 'standard' },
      { name: 'NEÓN 777', x: 31.4, z: 4, ry: -Math.PI / 2, cost: 20, usesPerWave: 2, color: 0x00f0ff, odds: 'premium' },
      { name: 'CALAVERA', x: -6, z: 31.4, ry: Math.PI, cost: 8, usesPerWave: 3, color: 0x7cff3a, odds: 'risky' },
      { name: 'GRAN JACKPOT', x: 18.8, z: 8.6, ry: -Math.PI / 2, cost: 40, usesPerWave: 1, color: 0xff3a3a, odds: 'highroller' },
    ],
    // Multiplicadores de peso por rareza según el perfil de la máquina
    oddsProfiles: {
      cheap:      { common: 1.3, uncommon: 0.9, rare: 0.6, legendary: 0.4, trap: 1.0 },
      standard:   { common: 1.0, uncommon: 1.0, rare: 1.0, legendary: 1.0, trap: 1.0 },
      premium:    { common: 0.7, uncommon: 1.2, rare: 1.6, legendary: 2.2, trap: 0.8 },
      risky:      { common: 0.8, uncommon: 1.0, rare: 1.8, legendary: 1.5, trap: 2.2 },
      highroller: { common: 0.5, uncommon: 1.0, rare: 2.2, legendary: 5.0, trap: 1.2 },
    },
    symbols: {
      cherry: '🍒', heart: '❤️', medkit: '🧰', ammo: '📦', shield: '🛡️',
      bolt: '⚡', wrench: '🔧', gun: '🔫', skull: '💀', seven: '7️⃣',
    },
    // Tabla de premios: symbol + match (2 o 3 iguales) definen lo que sale en los rodillos.
    // weight = probabilidad relativa (antes de aplicar el perfil de la máquina).
    prizes: {
      nothing:   { label: 'NADA', rarity: 'common', weight: 30, symbol: null, match: 0 },
      refund:    { label: 'FICHAS DEVUELTAS', rarity: 'common', weight: 16, symbol: 'cherry', match: 2 },
      chipRain:  { label: 'LLUVIA DE FICHAS', rarity: 'uncommon', weight: 5, symbol: 'cherry', match: 3, multiplier: 4 },
      healSmall: { label: 'CURA PEQUEÑA', rarity: 'common', weight: 10, symbol: 'heart', match: 2, amount: 25 },
      healBig:   { label: 'CURA GRANDE', rarity: 'uncommon', weight: 6, symbol: 'heart', match: 3, amount: 60 },
      medkit:    { label: 'BOTIQUÍN COMPLETO', rarity: 'rare', weight: 2.5, symbol: 'medkit', match: 3 },
      ammo:      { label: 'MUNICIÓN', rarity: 'common', weight: 9, symbol: 'ammo', match: 2 },
      shield:    { label: 'ESCUDO', rarity: 'uncommon', weight: 6, symbol: 'shield', match: 2 },
      powerup:   { label: 'POTENCIADOR', rarity: 'uncommon', weight: 7, symbol: 'bolt', match: 2 },
      upgrade:   { label: 'MEJORA DE ARMA', rarity: 'rare', weight: 5, symbol: 'wrench', match: 2 },
      weapon:    { label: 'ARMA NUEVA', rarity: 'rare', weight: 4, symbol: 'gun', match: 3 },
      jam:       { label: '¡ATASCADA!', rarity: 'trap', weight: 4, symbol: 'skull', match: 2 },
      ambush:    { label: '¡EMBOSCADA!', rarity: 'trap', weight: 3, symbol: 'skull', match: 3, count: [2, 4] },
      jackpot:   { label: 'J A C K P O T', rarity: 'legendary', weight: 0.6, symbol: 'seven', match: 3, chips: 60 },
    },
  },

  // --- Audio (sintetizado con Web Audio, sin archivos) ---
  audio: {
    masterVolume: 0.7,        // volumen general (0..1)
    sfxVolume: 0.9,
    musicVolume: 0.35,
    volumeStep: 0.1,          // cuánto sube/baja con + / -
    muteKey: 'KeyM',
    volumeUpKeys: ['Equal', 'NumpadAdd', 'BracketRight'],
    volumeDownKeys: ['Minus', 'NumpadSubtract', 'Slash'],
    pitchVariation: 0.08,     // ±8% de tono aleatorio en cada disparo
    coinStepWindow: 0.6,      // s entre fichas para que el arpegio siga subiendo
    coinMaxSteps: 14,         // escalones máximos del arpegio de fichas
    coinBaseFreq: 880,
    music: {
      baseTempo: 96,          // BPM en la oleada 1
      tempoPerWave: 4,        // BPM extra por oleada
      maxTempo: 150,
      intensityWaves: 8,      // oleadas hasta llegar a la intensidad máxima
    },
  },

  // --- Combo ---
  combo: {
    window: 3.0,              // segundos para encadenar la siguiente kill
    windowDecayPerLevel: 0.2, // la ventana se acorta en cada nivel...
    minWindow: 1.6,           // ...hasta este mínimo
    killsPerLevel: 3,         // kills por nivel: nivel 1 = x2, nivel 2 = x3...
    maxMultiplier: 6,         // tope del multiplicador de fichas
    endingWarning: 0.3,       // fracción de tiempo restante a partir de la que tiembla
    levelUpTrauma: 0.25,      // shake al subir de nivel
    levelUpFlash: 0.35,       // opacidad del flash al subir de nivel
    killFovPunch: 2.5,        // grados de FOV extra en cada kill
    // Aberración cromática y viñeta con combo alto
    fxFromLevel: 2,
    aberrationPerLevel: 0.004,
    maxAberration: 0.018,
    vignettePerLevel: 0.12,
    maxVignette: 0.5,
    // Mensajes de racha (kills seguidas → texto)
    streaks: {
      2: 'DOUBLE KILL', 3: 'TRIPLE KILL', 5: 'RAMPAGE', 8: 'KILLING SPREE',
      12: 'UNSTOPPABLE', 16: 'GODLIKE', 20: 'MASSACRE', 30: 'LEYENDA DE GUERRA',
    },
    // Color por nivel de combo (0 = x1)
    levelColors: ['#a9bd7a', '#ffd23a', '#ff9a2a', '#ff4a3a', '#ff3ad0', '#9a6bff', '#3affea'],
  },

  // --- Modos de juego (valores de balance propios de cada modo) ---
  modes: {
    defaultMode: 'arcade',
    arcade: {
      roulette: true,         // casino de campaña activo entre oleadas
      score: {
        perKill: 100,
        perWave: 1000,        // por cada oleada superada
        perComboKill: 50,     // por cada kill del mejor combo
        perCoin: 2,           // por ficha ganada
      },
    },
  },

  // --- Ruleta de campaña (entre oleadas, fichas virtuales) ---
  roulette: {
    openDelay: 2.0,           // segundos tras el banner "OLEADA SUPERADA"
    nextWaveCountdown: 4,     // cuenta atrás tras cerrar la ruleta antes de la siguiente oleada
    minBet: 1,
    stepSmall: 1,
    stepLarge: 10,
    maxDoubles: 3,            // máximo de "DOBLAR O NADA" seguidos tras una victoria
    maxHistory: 8,            // últimas tiradas visibles en el historial
    nearMissChance: 0.42,     // probabilidad de casi-gane al fallar (tease junto a Jackpot/Pleno)

    // Multiplicador de racha de victorias consecutivas
    streak: {
      bonusPerWin: 0.25,      // +25% al pago por cada victoria seguida (0 -> x1.0, 1 -> x1.25...)
      maxMultiplier: 3.0,     // tope del multiplicador de racha
    },

    // Pagos base según tipo de apuesta
    payouts: {
      color: 2,               // Rojo / Negro: x2
      pleno: 12,              // Número concreto (1-14): x12
      jackpot: 10,            // Multiplicador extra sobre la apuesta al caer en JACKPOT
    },

    // Probabilidades relativas (pesos) por categoría de casilla en la ruleta
    weights: {
      red: 36,                // 7 números rojos (1,3,5,7,9,11,13)
      black: 36,              // 7 números negros (2,4,6,8,10,12,14)
      prize: 20,              // 5 casillas de Zona de Premios
      loss: 4,                // 2 casillas de Pérdida Total
      trap: 3,                // 2 casillas de Trampa
      jackpot: 1,             // 1 casilla JACKPOT (muy rara)
    },

    // Zona de premios: recompensas de juego + pago propio en fichas (multiplicador)
    prizes: {
      ammo:    { label: 'MUNICIÓN',       short: 'MUN.',   icon: '📦', color: '#4fb4ff', weight: 28, payout: 1.8 },
      heal:    { label: 'CURA TÁCTICA',   short: 'CURA',   icon: '❤️', color: '#7dff6a', weight: 25, payout: 2.0, amount: 60 },
      shield:  { label: 'ESCUDO',         short: 'ESC.',   icon: '🛡️', color: '#5ac8ff', weight: 20, payout: 2.5, amount: 60 },
      buff:    { label: 'POTENCIADOR',    short: 'POT.',   icon: '⚡', color: '#c46bff', weight: 16, payout: 3.0 },
      upgrade: { label: 'MEJORA DE ARMA', short: 'MEJ.',   icon: '🔧', color: '#ff9a2a', weight: 11, payout: 4.0 },
    },

    // Premio enorme del JACKPOT
    jackpot: {
      chips: 80,              // lluvia de fichas base adicional
      weapon: 'legendary',    // AURUM-777
      fullHeal: true,
    },

    // Modificadores negativos al caer en TRAMPA (se aplican en la siguiente oleada)
    traps: [
      { id: 'horde', label: 'HORDA EXTRA', desc: '+4 enemigos y +25% oleada siguiente', extraEnemies: 4, countMul: 1.25 },
      { id: 'frenzy', label: 'ADRENALINA HOSTIL', desc: 'Enemigos +25% más rápidos en la siguiente oleada', speedMul: 1.25 },
      { id: 'brutal', label: 'ASALTO BRUTAL', desc: '+2 enemigos y +20% daño enemigo en la siguiente oleada', extraEnemies: 2, damageMul: 1.2 },
    ],

    // Animación y efectos visuales
    animation: {
      spinDuration: 4.4,
      nearMissExtra: 1.35,
      chipRainWin: 28,
      chipRainJackpot: 80,
    },
  },

  // --- Menú principal ---
  menu: {
    cameraRadius: 19,         // radio de la vuelta de cámara alrededor de la base
    cameraHeight: 7,
    cameraSpeed: 0.05,        // radianes por segundo
    cameraSway: 0.02,         // balanceo (radianes)
    fov: 60,
    fadeTime: 0.25,           // segundos del fundido entre pantallas
    motesPerSecond: 25,       // motas de polvo flotando frente a la cámara
    fireSmokeInterval: 0.12,  // humo de los bidones en llamas
  },

  // --- Opciones del jugador (valores por defecto; se guardan en localStorage) ---
  settings: {
    defaults: {
      masterVolume: 0.7,
      musicVolume: 0.35,
      sfxVolume: 0.9,
      sensitivity: 1,         // multiplicador de player.mouseSensitivity
      fov: 75,
      quality: 'high',        // 'low' | 'medium' | 'high' | 'ultra' (se conectará más adelante)
      showFps: false,
      lastMode: 'arcade',
    },
    ranges: {
      sensitivity: [0.2, 3, 0.05],
      fov: [60, 110, 1],
    },
  },

  // --- Depuración ---
  debug: {
    enabled: true,
    chipsKey: 'KeyK',         // da fichas
    chipsAmount: 100,
    forcePrizeKey: 'KeyJ',    // elige el premio de la siguiente tirada (pulsa varias veces)
    clearWaveKey: 'KeyL',     // termina la oleada actual y da fichas (para probar la ruleta rápido)
  },

  // --- Enemigos (soldados) ---
  // health: vida base · speed: m/s · meleeDamage: daño al contacto
  // armor: % de daño que absorbe (0..1) · scale: tamaño del modelo
  // coins: [min, max] fichas que suelta · ranged: null = solo cuerpo a cuerpo
  enemies: {
    types: {
      grunt: {
        name: 'Soldado raso',
        health: 90, speed: 3.2, meleeDamage: 15, armor: 0, scale: 1.0,
        uniform: 0x5b6b3a, vest: 0x4a5530, helmet: 0x4f5a34,
        coins: [1, 2], ranged: null,
      },
      rifleman: {
        name: 'Fusilero',
        health: 120, speed: 4.6, meleeDamage: 12, armor: 0, scale: 1.0,
        uniform: 0x6e6247, vest: 0x584e37, helmet: 0x5a5440,
        coins: [2, 3],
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
        name: 'Élite',
        health: 320, speed: 4.0, meleeDamage: 20, armor: 0.15, scale: 1.06,
        uniform: 0x2f3236, vest: 0x1b1d20, helmet: 0x7a1e1a, // casco granate, chaleco negro
        coins: [4, 6],
        ranged: {
          range: 28, preferredRange: 15, fireInterval: 2.4,
          burst: 4, burstInterval: 0.09, damage: 9, bulletSpeed: 44, spread: 0.045,
        },
      },
      heavy: {
        name: 'Pesado',
        health: 750, speed: 2.1, meleeDamage: 35, armor: 0.3, scale: 1.45,
        uniform: 0x4a4a42, vest: 0x2d2e29, helmet: 0x3a3b35,
        coins: [7, 10], ranged: null,
      },
    },
    hitFlashTime: 0.07,       // duración del flash al recibir un impacto
    spawnDropHeight: 4.5,     // saltan desde lo alto del muro
    corpseTime: 4,            // segundos que el cuerpo queda en el suelo
    lineOfSightInterval: 0.25,// cada cuánto comprueban si te ven
    minSpawnDistance: 14,     // distancia mínima al jugador al aparecer
  },

  // --- Balas enemigas ---
  enemyBullets: {
    life: 2,                  // segundos antes de desaparecer
    hitRadius: 0.12,          // grosor efectivo de la bala
  },

  // --- Oleadas ---
  waves: {
    firstDelay: 3,            // espera antes de la primera oleada
    intermission: 5,          // pausa entre oleadas (aquí irá la ruleta)
    baseCount: 5,             // enemigos en la oleada 1
    countPerWave: 3,          // enemigos extra por oleada
    spawnInterval: 1.0,
    spawnIntervalMin: 0.35,
    spawnIntervalDecay: 0.06, // cada oleada aparecen más rápido
    maxAlive: 24,             // tope de enemigos vivos a la vez
    healthScalePerWave: 0.1,  // +10% de vida por oleada
    damageScalePerWave: 0.05, // +5% de daño por oleada
    speedScalePerWave: 0.02,  // +2% de velocidad por oleada
    // Peso de cada tipo: weight + (oleada - fromWave) * perWave, limitado a max.
    // La proporción de élites/pesados crece con cada oleada.
    composition: {
      grunt:    { fromWave: 1, weight: 1.0, perWave: 0, max: 1 },
      rifleman: { fromWave: 1, weight: 0.3, perWave: 0.1, max: 1 },
      elite:    { fromWave: 3, weight: 0.15, perWave: 0.07, max: 0.9 },
      heavy:    { fromWave: 4, weight: 0.1, perWave: 0.05, max: 0.6 },
    },
  },

  // --- Fichas (moneda virtual) ---
  coins: {
    radius: 0.17,
    value: 1,
    burstSpeed: 4.5,          // fuerza del "estallido" al soltarse
    gravity: 18,
    bounce: 0.45,
    magnetDelay: 0.35,        // tiempo antes de que el imán empiece a actuar
    magnetRadius: 7,          // radio del imán
    magnetSpeed: 14,
    magnetAccel: 10,
    pickupRadius: 0.9,
  },

  // --- Efectos / juice ---
  effects: {
    shakeMaxOffset: 0.16,     // desplazamiento máximo de cámara
    shakeMaxRoll: 0.03,       // giro máximo (radianes)
    shakeDecay: 2.2,          // cuánto "trauma" se pierde por segundo
    shakeFrequency: 25,
    shootTrauma: 0.1,
    hurtTrauma: 0.55,
    killTrauma: 0.28,
    landTrauma: 0.15,
    hitStopTime: 0.045,       // micro-congelación al matar
    hitStopScale: 0.15,       // velocidad del juego durante el hit-stop
    maxSparks: 1500,
    maxDust: 1200,
    maxDebris: 1500,
    maxCasings: 300,
    casingLife: 3,
    deathDust: 30,
    deathCasings: 8,
  },
};
