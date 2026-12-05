// =============================================================
//  CONFIG: todos los valores de balance y ajuste del juego.
//  Cambia números aquí para afinar la sensación sin tocar la lógica.
// =============================================================

import { WEAPONS } from './config/weapons.js';
import { ENEMIES } from './config/enemies.js';
import { SLOTS } from './config/slots.js';
import { PERKS, RELICS, CURSES } from './config/perks.js';
import { EVENTS } from './config/events.js';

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
      kernelRadius: 0.65,
      minDistance: 0.006,
      maxDistance: 0.14,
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
    // enemyLodDistance: a partir de aquí los soldados ocultan piezas pequeñas
    // enemyShadowDistance: más lejos no proyectan sombra · particleCap: fracción del tope de partículas
    // machineLights: luces puntuales de las tragaperras (caras en GPU modestas)
    presets: {
      low: {
        pixelRatio: 0.85, msaa: 0, shadows: false, shadowMapSize: 0, towerShadows: false,
        ssao: false, bloom: false, godrays: false, dof: false,
        particleScale: 0.35, maxDecals: 40, motesPerSecond: 6,
        enemyLodDistance: 14, enemyShadowDistance: 0, particleCap: 0.35, machineLights: false,
        story: { vegetation: 0.35, flowers: 0.3, life: false, tumbleweeds: 0.3, dust: 0.35, heatHaze: false, terrainDetail: false, cloudRim: false },
      },
      medium: {
        pixelRatio: 1.0, msaa: 2, shadows: true, shadowMapSize: 1024, towerShadows: false,
        ssao: false, bloom: true, godrays: false, dof: false,
        particleScale: 0.65, maxDecals: 80, motesPerSecond: 14,
        enemyLodDistance: 20, enemyShadowDistance: 18, particleCap: 0.6, machineLights: false,
        story: { vegetation: 0.65, flowers: 0.6, life: true, tumbleweeds: 0.6, dust: 0.65, heatHaze: false, terrainDetail: true, cloudRim: true },
      },
      high: {
        pixelRatio: 1.25, msaa: 4, shadows: true, shadowMapSize: 2048, towerShadows: false,
        ssao: true, bloom: true, godrays: true, dof: true,
        particleScale: 1.0, maxDecals: 140, motesPerSecond: 25,
        enemyLodDistance: 26, enemyShadowDistance: 28, particleCap: 1, machineLights: true,
        story: { vegetation: 1.0, flowers: 1.0, life: true, tumbleweeds: 1.0, dust: 1.0, heatHaze: true, terrainDetail: true, cloudRim: true },
      },
      ultra: {
        pixelRatio: 1.5, msaa: 4, shadows: true, shadowMapSize: 2048, towerShadows: true,
        ssao: true, bloom: true, godrays: true, dof: true,
        particleScale: 1.25, maxDecals: 200, motesPerSecond: 36,
        enemyLodDistance: 34, enemyShadowDistance: 40, particleCap: 1, machineLights: true,
        story: { vegetation: 1.4, flowers: 1.4, life: true, tumbleweeds: 1.4, dust: 1.35, heatHaze: true, terrainDetail: true, cloudRim: true },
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

  // --- Mapas y rotación automática ---
  maps: {
    defaultId: 'outpost',     // mapa inicial si no hay selección guardada
    rotation: {
      enabled: true,          // la rotación se activa desde el menú de mapas
      everyWaves: 3,          // cambia de mapa tras completar estas oleadas
      order: 'fixed',         // 'fixed' = orden de MAPS · 'random' = sin repetir
      nextWaveCountdown: 4,   // cuenta atrás tras el fundido del nuevo mapa
    },
    transition: {
      loadDelay: 0.45,        // tiempo con la pantalla de carga antes de construir
      holdTime: 1.15,         // tiempo mínimo visible con el nombre de la zona
      fadeOut: 0.35,          // duración del fundido a negro (CSS)
      fadeIn: 0.45,           // duración del fundido de vuelta (CSS)
    },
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

    // --- Cura pasiva (regeneración de salud con el tiempo) ---
    regen: {
      enabled: true,          // regenerar vida sola con el tiempo
      delay: 3.0,             // segundos sin recibir daño antes de empezar a curar
      rate: 1,                // puntos de salud restaurados por segundo
    },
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

  // --- Arsenal: armas, munición por tipo, rarezas y modificadores (config/weapons.js) ---
  weapons: WEAPONS,

  // --- Potenciadores temporales ---
  buffs: {
    doubleDamage: { name: 'DAÑO x2', icon: '🔥', duration: 12 },
    speed: { name: 'VELOCIDAD', icon: '⚡', duration: 15, multiplier: 1.4 },
    invuln: { name: 'INVULNERABLE', icon: '✨', duration: 5 },
    regenBoost: { name: 'ESTIMULANTE', icon: '💉', duration: 15, regen: 6 }, // +6 de cura por segundo
  },
  randomBuffs: ['doubleDamage', 'speed', 'invuln'], // los que salen en "POTENCIADOR"

  // --- Escudo del jugador (por puntos, sin tiempo: dura hasta romperse) ---
  // Cada fuente de escudo indica `amount` (puntos exactos), `size` (small/medium/large)
  // o nada: entonces se usa la rareza del premio (byRarity) o defaultAmount.
  shield: {
    defaultAmount: 50,        // puntos si la fuente no indica tamaño ni rareza
    maxAmount: 150,           // tope de puntos acumulados
    stacking: 'add',          // 'add': suma al escudo actual (hasta maxAmount) · 'refill': rellena hasta el nuevo valor sin sumar
    sizes: { small: 30, medium: 50, large: 80 },
    // Tamaño según la rareza del premio (tragaperras: common/uncommon/rare/legendary; cofres: common/rare/epic/legendary)
    byRarity: { common: 'small', uncommon: 'medium', rare: 'medium', epic: 'large', legendary: 'large' },
  },

  // --- Mejoras roguelike, reliquias y maldiciones (config/perks.js) ---
  perks: PERKS,
  relics: RELICS,
  curses: CURSES,

  // --- Eventos dinámicos del mapa (config/events.js) ---
  events: EVENTS,

  // --- Tragaperras: máquinas, temas, símbolos y premios (config/slots.js) ---
  slots: SLOTS,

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
    coop: {
      score: {
        perKill: 100,
        perWave: 1000,
        perComboKill: 50,
        perCoin: 2,
      },
    },
  },

  // --- Cooperativo online (balance, escalado por equipo, derribo/reanimación y combo grupal) ---
  coop: {
    scaling: {
      extraCountPerPlayer: 0.45,       // +45% de enemigos por aliado (2j=1.45x, 3j=1.9x, 4j=2.35x)
      extraHealthPerPlayer: 0.35,      // +35% de vida en enemigos normales por aliado
      extraBossHealthPerPlayer: 0.6,   // +60% de vida en jefes y comandantes por aliado
      extraMaxAlivePerPlayer: 6,       // +6 enemigos vivos simultáneos por aliado
    },
    difficulties: {
      easy:    { label: 'FÁCIL',   healthMul: 0.85, damageMul: 0.8,  countMul: 0.85, speedMul: 0.95 },
      normal:  { label: 'NORMAL',  healthMul: 1.0,  damageMul: 1.0,  countMul: 1.0,  speedMul: 1.0  },
      hard:    { label: 'DURO',    healthMul: 1.25, damageMul: 1.2,  countMul: 1.15, speedMul: 1.08 },
      extreme: { label: 'EXTREMO', healthMul: 1.55, damageMul: 1.45, countMul: 1.3,  speedMul: 1.15 },
    },
    downedTime: 22,                    // segundos en el suelo antes de morir si no te reaniman
    reviveTime: 2.6,                   // segundos manteniendo [E] cerca para reanimar
    reviveRange: 3.0,                  // distancia máxima (m) para reanimar a un aliado
    reviveHealthFrac: 0.45,            // fracción de vida al despertar tras ser reanimado
    respawnHealthFrac: 0.75,           // fracción de vida al reaparecer en la siguiente oleada
    teamCombo: {
      window: 4.5,                     // segundos para encadenar bajas entre todo el equipo
      killsPerBonus: 5,                // bajas por nivel de bonus grupal
      bonusPerTier: 0.15,              // +15% fichas extra por nivel de combo de equipo
      maxTier: 5,                      // tope de nivel (+75% fichas)
    },
    enemySyncHz: 18,                   // instantáneas de enemigos por segundo (15-20 Hz)
    maxSnapshotEnemies: 48,
    lagWarnMs: 3200,                   // aviso de lag si no llegan paquetes del anfitrión
    rouletteBetWindow: 15,             // segundos comunes para apostar en la ruleta de equipo
    roulettePostSpinTime: 4.5,         // tiempo tras girar para confirmar "Listo"
    mapLoadTimeout: 10,                // tiempo máximo de espera al cambiar de mapa
    lateJoinChips: 30,                 // fichas iniciales al entrar a mitad de partida (entre oleadas)
    pingKey: 'KeyT',                   // marcador rápido en el punto apuntado
    pingDuration: 6.0,                 // duración del marcador rápido en pantalla
    pingCooldown: 0.7,                 // tiempo mínimo entre pings
    quickChats: [
      { id: 'help', key: 'KeyZ', label: 'Z', text: 'Necesito ayuda', color: '#ff6e61' },
      { id: 'cover', key: 'KeyX', label: 'X', text: 'Cubridme', color: '#ffd23a' },
      { id: 'thanks', key: 'KeyV', label: 'V', text: 'Gracias', color: '#7dff6a' },
      { id: 'push', key: 'KeyB', label: 'B', text: '¡Vamos!', color: '#4fb4ff' },
    ],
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
      parity: 2,              // Par / Impar: x2
      pleno: 12,              // Número concreto (1-14): x12
      jackpot: 10,            // Multiplicador extra sobre la apuesta al caer en JACKPOT
      chaos: 5,               // Apuesta al CAOS: gana si cae en Pérdida o Trampa (sin modificador)
      jackpotDirect: 25,      // Apuesta directa al 777
    },

    // Tipos de apuesta (orden de los botones). label/sub se muestran en el panel
    betTypes: [
      { id: 'red',     label: 'ROJO',         dot: 'red' },
      { id: 'black',   label: 'NEGRO',        dot: 'black' },
      { id: 'even',    label: 'PAR',          dot: 'even',  icon: '2' },
      { id: 'odd',     label: 'IMPAR',        dot: 'odd',   icon: '1' },
      { id: 'prize',   label: 'ZONA PREMIOS', dot: 'prize', icon: '★' },
      { id: 'pleno',   label: 'NÚMERO PLENO', dot: 'pleno', icon: '#' },
      { id: 'chaos',   label: 'CAOS',         dot: 'chaos', icon: '☣' },
      { id: 'jackpot', label: '777 DIRECTO',  dot: 'jackpot', icon: '7' },
    ],

    // Modificadores de tirada: se activan antes de girar, cuestan un % extra de la apuesta
    // y se desbloquean por nivel de jugador (unlockLevel)
    modifiers: {
      insurance:  { label: 'SEGURO',        icon: '☂', unlockLevel: 1, costPct: 0.25, refund: 0.5,    desc: 'Si pierdes, recuperas el 50% de la apuesta.' },
      loaded:     { label: 'BOLA CARGADA',  icon: '🎱', unlockLevel: 3, costPct: 0.5, winWeightMul: 1.6, desc: 'Las casillas ganadoras pesan un 60% más.' },
      highStakes: { label: 'ALTO VOLTAJE',  icon: '⚡', unlockLevel: 5, costPct: 0, payoutMul: 1.5, badWeightMul: 2, desc: 'Pagos x1.5, pero Pérdida y Trampa salen el doble.' },
      trapWard:   { label: 'ANTITRAMPA',    icon: '🧿', unlockLevel: 7, costPct: 0.2, blocksTrap: true, desc: 'Una Trampa no modifica la siguiente oleada.' },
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
      shield:  { label: 'ESCUDO',         short: 'ESC.',   icon: '🛡️', color: '#5ac8ff', weight: 20, payout: 2.5, size: 'medium' },
      buff:    { label: 'POTENCIADOR',    short: 'POT.',   icon: '⚡', color: '#c46bff', weight: 16, payout: 3.0 },
      upgrade: { label: 'MEJORA DE ARMA', short: 'MEJ.',   icon: '🔧', color: '#ff9a2a', weight: 11, payout: 4.0 },
      perk:    { label: 'MEJORA ROGUELIKE', short: 'PERK', icon: '🧬', color: '#ff6bd6', weight: 9, payout: 3.0 },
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

    // Ruleta expandida desbloqueable por nivel (28 casillas en lugar de 24)
    expanded: {
      extraNumbers: [
        { num: 15, color: 'red' },
        { num: 16, color: 'black' },
      ],
      extraPrizeId: 'upgrade',
      extraJackpots: 1,       // añade una segunda casilla ★777
      plenoPayout: 14,        // mayor pago en Pleno al haber 16 números
    },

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
      mapMode: 'rotation',     // 'rotation' | 'fixed'
      mapId: 'outpost',        // mapa fijo elegido en el menú de mapas
      mapOrder: 'fixed',       // 'fixed' | 'random'
      reduceFlashes: false,    // accesibilidad: reduce parpadeos intensos
      reduceShake: false,      // accesibilidad: reduce vibraciones de cámara
      lowViolence: false,      // contenido: sustituye sangre mínima por chispas/polvo
      brightness: 1.0,         // brillo / exposición general (0.7 .. 1.5)
      enemyContrast: false,    // accesibilidad: realza la silueta de los enemigos
    },
    ranges: {
      sensitivity: [0.2, 3, 0.05],
      fov: [60, 110, 1],
      brightness: [0.7, 1.5, 0.05],
    },
  },

  // --- Depuración ---
  debug: {
    enabled: false,
    chipsKey: 'KeyK',         // da fichas
    chipsAmount: 100,
    forcePrizeKey: 'KeyJ',    // elige el premio de la siguiente tirada (pulsa varias veces)
    clearWaveKey: 'KeyL',     // termina la oleada actual y da fichas (para probar la ruleta rápido)
    nextMapKey: 'KeyN',       // salta al siguiente mapa al instante
    statsKey: 'KeyP',         // muestra/oculta el panel de rendimiento (igual que F3)
    showStats: true,          // arranca con el panel de rendimiento visible
    perfKey: 'F3',            // panel de rendimiento (funciona aunque `enabled` sea false)
    collisionKey: 'F4',       // muestra/oculta cajas de colisión + malla de navegación (con `enabled: true`)
    vehicleTestKey: 'F6',     // carrera de prueba en coche con 3 perseguidores (con `enabled: true`)
    autotestKey: 'F8',        // inicia/detiene el test automático con bot
    eventKey: 'KeyU',         // lanza el siguiente evento del mapa (los recorre en orden)
    perkKey: 'KeyY',          // abre una elección de mejora de prueba
  },

  // --- Enemigos: tipos, IA y estados (config/enemies.js) ---
  enemies: ENEMIES,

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
    bossEvery: 5,             // cada cuántas oleadas aparece un Jefe Comandante
    healthScalePerWave: 0.1,  // +10% de vida por oleada
    damageScalePerWave: 0.05, // +5% de daño por oleada
    speedScalePerWave: 0.02,  // +2% de velocidad por oleada
    // Peso de cada tipo: weight + (oleada - fromWave) * perWave, limitado a max.
    // La proporción de élites/pesados crece con cada oleada.
    composition: {
      grunt:       { fromWave: 1, weight: 1.0, perWave: 0, max: 1 },
      rifleman:    { fromWave: 1, weight: 0.3, perWave: 0.1, max: 1 },
      kamikaze:    { fromWave: 2, weight: 0.12, perWave: 0.04, max: 0.5 },
      elite:       { fromWave: 3, weight: 0.15, perWave: 0.07, max: 0.9 },
      sniper:      { fromWave: 3, weight: 0.1, perWave: 0.03, max: 0.4 },
      drone:       { fromWave: 3, weight: 0.12, perWave: 0.04, max: 0.5 },
      heavy:       { fromWave: 4, weight: 0.1, perWave: 0.05, max: 0.6 },
      grenadier:   { fromWave: 4, weight: 0.1, perWave: 0.04, max: 0.45 },
      shield:      { fromWave: 4, weight: 0.1, perWave: 0.04, max: 0.45 },
      medic:       { fromWave: 5, weight: 0.08, perWave: 0.03, max: 0.35 },
      infiltrator: { fromWave: 6, weight: 0.08, perWave: 0.04, max: 0.4 },
      commander:   { fromWave: 7, weight: 0.05, perWave: 0.02, max: 0.2 },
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

  // --- Cofres de botín (cajas de suministros militares; solo fichas virtuales) ---
  chests: {
    interactRange: 2.5,       // distancia para interactuar con [E]
    dropLifetime: 48,         // segundos antes de que desaparezca una caja caída sin abrir
    suspenseTime: 1.0,        // segundos de animación/suspense antes de revelar la carta
    revealTime: 2.3,          // segundos que se muestra la carta revelada
    rarities: {
      common:    { label: 'COMÚN',      color: '#a9bd7a', hex: 0xa9bd7a, tier: 0, beamHeight: 2.2 },
      rare:      { label: 'RARA',       color: '#4fb4ff', hex: 0x4fb4ff, tier: 1, beamHeight: 3.0 },
      epic:      { label: 'ÉPICA',      color: '#c46bff', hex: 0xc46bff, tier: 2, beamHeight: 3.8 },
      legendary: { label: 'LEGENDARIA', color: '#ffd23a', hex: 0xffd23a, tier: 3, beamHeight: 4.8 },
    },
    // Probabilidad de soltar caja al morir
    dropChances: {
      elite: 0.25,
      heavy: 0.45,
      boss:  0.75,
      shield: 0.25,
      medic: 0.2,
      grenadier: 0.15,
      sniper: 0.2,
      commander: 0.7,
    },
    // Pesos de rareza según quién suelte la caja
    dropRarityWeights: {
      elite: { common: 56, rare: 30, epic: 11, legendary: 3 },
      heavy: { common: 36, rare: 38, epic: 19, legendary: 7 },
      boss:  { common: 8,  rare: 34, epic: 36, legendary: 22 },
      commander: { common: 20, rare: 40, epic: 28, legendary: 12 },
    },
    // Cofres especiales de pago en puntos fijos del mapa (mejores probabilidades)
    paidRarityWeights: {
      tactical: { common: 18, rare: 46, epic: 26, legendary: 10 },
      armored:  { common: 6,  rare: 36, epic: 40, legendary: 18 },
      vault:    { common: 0,  rare: 22, epic: 46, legendary: 32 },
    },
    paidChests: [
      { id: 'paid_north', name: 'CAJA TÁCTICA NORTE',   x: -15, z: -26, ry: 0.2,  cost: 15, usesPerWave: 1, profile: 'tactical' },
      { id: 'paid_east',  name: 'CAJA BLINDADA ESTE',   x: 18,  z: -15, ry: -0.6, cost: 28, usesPerWave: 1, profile: 'armored' },
      { id: 'paid_west',  name: 'CÁMARA DE SUMINISTRO', x: -22, z: 13,  ry: 1.1,  cost: 45, usesPerWave: 1, profile: 'vault' },
    ],
    // Contenido posible por rareza (pesos relativos)
    rewards: {
      common: [
        { type: 'chips',   weight: 36, min: 8,  max: 14, label: 'RESERVA DE FICHAS', icon: '🪙' },
        { type: 'heal',    weight: 28, amount: 35,       label: 'VENDAS DE COMBATE', icon: '❤️' },
        { type: 'ammo',    weight: 22, chips: 4,         label: 'CAJA DE MUNICIÓN',  icon: '📦' },
        { type: 'buff',    weight: 14, buff: 'speed',    label: 'ESTIMULANTE',       icon: '⚡' },
      ],
      rare: [
        { type: 'chips',   weight: 26, min: 18, max: 30, label: 'LOTE DE FICHAS',    icon: '🪙' },
        { type: 'heal',    weight: 18, amount: 65,       label: 'BOTIQUÍN TÁCTICO',  icon: '🩹' },
        { type: 'shield',  weight: 20,                   label: 'PLACA BALÍSTICA',   icon: '🛡️' },
        { type: 'upgrade', weight: 20, count: 1,         label: 'MEJORA DE ARMA',    icon: '🔧' },
        { type: 'weapon',  weight: 16,                   label: 'ARMA DE CAMPAÑA',   icon: '🔫' },
      ],
      epic: [
        { type: 'chips',   weight: 22, min: 36, max: 56, label: 'ALijo DE FICHAS',   icon: '💰' },
        { type: 'weapon',  weight: 24, upgrade: true, minRarity: 'rare', label: 'ARMA MEJORADA', icon: '🔫' },
        { type: 'perkPick', weight: 14,                  label: 'PROTOCOLO DE MEJORA', icon: '🧬' },
        { type: 'upgrade', weight: 24, count: 1, shield: 'small', label: 'KIT DE ARMERÍA', icon: '🔧' },
        { type: 'buff',    weight: 18, buff: 'doubleDamage', label: 'MUNICIÓN CALIBRADA', icon: '🔥' },
        { type: 'heal',    weight: 12, full: true, shield: 'small', label: 'TRAJE MÉDICO', icon: '✚' },
      ],
      legendary: [
        { type: 'legendaryWeapon', weight: 28, chips: 30, label: 'AURUM-777 + FICHAS', icon: '★' },
        { type: 'chips',   weight: 22, min: 75, max: 115, label: 'BOTÍN MILLONARIO',  icon: '💎' },
        { type: 'upgrade', weight: 26, count: 2,          label: 'DOBLE MEJORA',      icon: '⚒️' },
        { type: 'buff',    weight: 24, buff: 'invuln', extra: 'doubleDamage', label: 'SOBRECARGA TOTAL', icon: '✨' },
        { type: 'relic',   weight: 16,                    label: 'RELIQUIA ANTIGUA',  icon: '🏺' },
        { type: 'weapon',  weight: 14, minRarity: 'epic', experimental: true, label: 'PROTOTIPO EXPERIMENTAL', icon: '⚗️' },
      ],
    },
  },

  // --- Progresión entre partidas, desbloqueables, misiones y logros ---
  progression: {
    xp: {
      kills: {
        grunt: 10, rifleman: 15, elite: 35, heavy: 55, boss: 160,
        sniper: 25, grenadier: 25, kamikaze: 15, shield: 40, medic: 30, infiltrator: 30, drone: 20, commander: 90,
      },
      waveBase: 70,           // XP base al superar una oleada
      waveStep: 15,           // XP adicional por número de oleada
      chest: { common: 15, rare: 30, epic: 60, legendary: 120 },
      slotWin: 15,
      rouletteWin: 20,
      jackpot: 150,
    },
    levelCurve: {
      base: 140,              // XP necesaria para pasar del nivel 1 al 2
      step: 75,               // incremento base por nivel
      growth: 1.12,           // multiplicador suave de escala
    },
    ranks: [
      { minLevel: 1,  title: 'RECLUTA' },
      { minLevel: 3,  title: 'SOLDADO' },
      { minLevel: 5,  title: 'CABO TÁCTICO' },
      { minLevel: 8,  title: 'SARGENTO' },
      { minLevel: 11, title: 'TENIENTE' },
      { minLevel: 15, title: 'COMANDANTE' },
      { minLevel: 20, title: 'LEYENDA 777' },
    ],
    // Apariencias visuales de armas (se aplican a los modelos 3D)
    skins: {
      standard: { name: 'Oliva Táctico',      metal: 0x313438, dark: 0x1d1f22, polymer: 0x4b5232, tan: 0x8a7a58, accent: null },
      desert:   { name: 'Tormenta Arena',     metal: 0x5c5343, dark: 0x383229, polymer: 0xb69c6d, tan: 0xcab48a, accent: null },
      carbon:   { name: 'Obsidiana Neón',     metal: 0x181b20, dark: 0x0d0f12, polymer: 0x1f2630, tan: 0x00d8ff, accent: 0x00f0ff },
      crimson:  { name: 'Vanguardia Carmesí', metal: 0x2a1c1e, dark: 0x140d0e, polymer: 0x8a1c24, tan: 0xb82e38, accent: 0xff3a4d },
      gold:     { name: 'Dorado 777',         metal: 0xd4a017, dark: 0x262014, polymer: 0x9e7410, tan: 0xf2c14e, accent: 0xffd23a },
    },
    // Catálogo de desbloqueables por nivel (añadir uno aquí lo registra en el Arsenal)
    unlocks: [
      { id: 'weapon_rifle',    level: 1,  category: 'startWeapon', weaponId: 'rifle',    icon: '🔫', name: 'Fusil de asalto',    desc: 'Arma inicial equilibrada con munición de reserva infinita.' },
      { id: 'skin_standard',   level: 1,  category: 'skin',        skinId: 'standard',   icon: '🎨', name: 'Oliva Táctico',      desc: 'Acabado militar estándar de campaña.' },
      { id: 'weapon_smg',      level: 2,  category: 'startWeapon', weaponId: 'smg',      icon: '🔫', name: 'Subfusil inicial',   desc: 'Empieza la partida con el Subfusil táctico.' },
      { id: 'perk_chips_1',    level: 2,  category: 'perk',        effect: { startChips: 10 }, icon: '🪙', name: 'Banca Inicial I',    desc: '+10 fichas virtuales al comenzar cada partida.' },
      { id: 'skin_desert',     level: 3,  category: 'skin',        skinId: 'desert',     icon: '🏜️', name: 'Tormenta Arena',     desc: 'Camuflaje del desierto para todo tu arsenal.' },
      { id: 'perk_hp_1',       level: 3,  category: 'perk',        effect: { maxHealth: 15 },  icon: '❤️', name: 'Blindaje Ligero I',  desc: '+15 de salud máxima inicial (115 PS).' },
      { id: 'weapon_shotgun',  level: 4,  category: 'startWeapon', weaponId: 'shotgun',  icon: '💥', name: 'Escopeta inicial',   desc: 'Empieza la partida con la Escopeta táctica.' },
      { id: 'casino_slot_vip', level: 4,  category: 'casino',      machineId: 'slot_vip', icon: '🎰', name: 'Tragaperras VIP',    desc: 'Desbloquea la máquina "DIAMANTE NEGRO" en el muro oeste.' },
      { id: 'skin_carbon',     level: 5,  category: 'skin',        skinId: 'carbon',     icon: '💠', name: 'Obsidiana Neón',     desc: 'Acabado negro mate con detalles en cian neón.' },
      { id: 'perk_dash_1',     level: 5,  category: 'perk',        effect: { dashCooldownMul: 0.85 }, icon: '»', name: 'Propulsores I', desc: 'Reduce un 15% el enfriamiento del dash.' },
      { id: 'casino_roulette_28', level: 6, category: 'casino',    rouletteExpanded: true, icon: '🎡', name: 'Ruleta Expandida', desc: 'Amplía la ruleta a 28 casillas (números 15-16, +Premio y +Jackpot).' },
      { id: 'weapon_sniper',   level: 7,  category: 'startWeapon', weaponId: 'sniper',   icon: '🎯', name: 'Rifle de precisión', desc: 'Empieza la partida con el Rifle de precisión.' },
      { id: 'perk_hp_2',       level: 7,  category: 'perk',        effect: { maxHealth: 20 },  icon: '🛡️', name: 'Blindaje Pesado II', desc: '+20 de salud máxima inicial adicional.' },
      { id: 'skin_crimson',    level: 8,  category: 'skin',        skinId: 'crimson',    icon: '🩸', name: 'Vanguardia Carmesí', desc: 'Acabado de asalto en acero oscuro y rojo sangre.' },
      { id: 'perk_chips_2',    level: 8,  category: 'perk',        effect: { startChips: 15 }, icon: '💰', name: 'Banca Inicial II',   desc: '+15 fichas virtuales iniciales adicionales.' },
      { id: 'casino_slot_plat',level: 9,  category: 'casino',      machineId: 'slot_platinum', icon: '💎', name: 'Tragaperras Platino', desc: 'Desbloquea "FORTUNA PLATINO" en el muro este.' },
      { id: 'weapon_launcher', level: 10, category: 'startWeapon', weaponId: 'launcher', icon: '💣', name: 'Lanzagranadas inicial', desc: 'Empieza la partida con el Lanzagranadas.' },
      { id: 'perk_dash_2',     level: 10, category: 'perk',        effect: { dashCooldownMul: 0.85 }, icon: '⚡', name: 'Propulsores II', desc: 'Reduce otro 15% adicional el enfriamiento del dash.' },
      { id: 'skin_gold',       level: 11, category: 'skin',        skinId: 'gold',       icon: '👑', name: 'Dorado 777',         desc: 'Chapado en oro de alta jerarquía para todas las armas.' },
    ],
    dailyCount: 3,
    dailyMissions: [
      { id: 'dm_kills_50',   title: 'Cazador de Base',     desc: 'Mata 50 soldados',                    event: 'kill',       target: 50, rewardXp: 140, rewardChips: 25 },
      { id: 'dm_kills_120',  title: 'Tormenta de Plomo',   desc: 'Mata 120 soldados',                   event: 'kill',       target: 120, rewardXp: 260, rewardChips: 45 },
      { id: 'dm_wave_10',    title: 'Resistencia Extrema', desc: 'Llega a la oleada 10 en una partida', event: 'wave',       target: 10, mode: 'max', rewardXp: 240, rewardChips: 40 },
      { id: 'dm_wave_5',     title: 'Primera Línea',       desc: 'Llega a la oleada 5 en una partida',  event: 'wave',       target: 5,  mode: 'max', rewardXp: 120, rewardChips: 20 },
      { id: 'dm_jackpot_1',  title: 'Golpe de Suerte',     desc: 'Gana un jackpot (tragaperras o ruleta)', event: 'jackpot', target: 1,  rewardXp: 220, rewardChips: 50 },
      { id: 'dm_chests_4',   title: 'Saqueador Táctico',   desc: 'Abre 4 cofres de botín',              event: 'chest_open', target: 4,  rewardXp: 150, rewardChips: 30 },
      { id: 'dm_elites_10',  title: 'Caza de Élites',      desc: 'Elimina 10 enemigos Élite o Pesado',  event: 'kill_heavy_elite', target: 10, rewardXp: 180, rewardChips: 35 },
      { id: 'dm_combo_10',   title: 'Ritmo Letal',         desc: 'Consigue un combo de 10 bajas',       event: 'combo',      target: 10, mode: 'max', rewardXp: 160, rewardChips: 30 },
      { id: 'dm_gamble_6',   title: 'Cliente Habitual',    desc: 'Juega 6 veces en tragaperras o ruleta', event: 'gamble',   target: 6,  rewardXp: 130, rewardChips: 25 },
    ],
    // Logros permanentes (añadir uno aquí lo registra y evalúa automáticamente)
    achievements: [
      { id: 'ach_first_blood', name: 'Primera Baja',       desc: 'Elimina a tu primer soldado.',                icon: '🎖️', stat: 'totalKills',       target: 1,   xp: 40 },
      { id: 'ach_slayer_250',  name: 'Veterano de Acero',  desc: 'Acumula 250 bajas en total.',                 icon: '💀', stat: 'totalKills',       target: 250, xp: 200 },
      { id: 'ach_wave_5',      name: 'Superviviente',      desc: 'Alcanza la oleada 5.',                        icon: '🛡️', stat: 'bestWave',         target: 5,   xp: 80 },
      { id: 'ach_wave_10',     name: 'Señor de la Guerra', desc: 'Alcanza la oleada 10.',                       icon: '⚔️', stat: 'bestWave',         target: 10,  xp: 220 },
      { id: 'ach_combo_10',    name: 'Imparable',          desc: 'Consigue un combo de 10 bajas.',              icon: '🔥', stat: 'bestCombo',        target: 10,  xp: 100 },
      { id: 'ach_combo_20',    name: 'Masacre Total',      desc: 'Consigue un combo de 20 bajas.',              icon: '⚡', stat: 'bestCombo',        target: 20,  xp: 220 },
      { id: 'ach_chest_1',     name: 'Buscador de Botín',  desc: 'Abre tu primer cofre de suministros.',        icon: '📦', stat: 'chestsOpened',     target: 1,   xp: 50 },
      { id: 'ach_chest_paid',  name: 'Suministro VIP',     desc: 'Abre un cofre especial de pago.',             icon: '🔑', stat: 'paidChestsOpened', target: 1,   xp: 90 },
      { id: 'ach_chest_leg',   name: 'Tesoro Legendario',  desc: 'Abre un cofre de rareza Legendaria.',         icon: '👑', stat: 'legendaryChests',  target: 1,   xp: 180 },
      { id: 'ach_jackpot',     name: '¡777!',              desc: 'Gana un Jackpot en tragaperras o ruleta.',    icon: '🎰', stat: 'jackpotsWon',      target: 1,   xp: 200 },
      { id: 'ach_boss',        name: 'Matagigantes',       desc: 'Elimina a un Jefe Comandante.',               icon: '☠️', stat: 'bossesKilled',     target: 1,   xp: 160 },
      { id: 'ach_high_roller', name: 'Gran Apostador',     desc: 'Gasta 200 fichas en una sola partida.',       icon: '💎', stat: 'maxCoinsSpentRun', target: 200, xp: 150 },
      { id: 'ach_level_5',     name: 'Rango Cabo',         desc: 'Alcanza el nivel 5 de jugador.',              icon: '★',  stat: 'level',            target: 5,   xp: 120 },
    ],
  },

  // --- Modo Historia (balance centralizado) ---
  story: {
    trailer: {
      duration: 46,            // duración total en segundos (40-60 s)
      skipKeys: ['Space', 'Escape'],
    },
    chapter01: {
      playerStartHealth: 45,   // herido al despertar
      playerMaxHealth: 100,
      startMagAmmo: 18,        // munición inicial en el cargador
      startReserveAmmo: 24,    // munición inicial en reserva
      medkitKey: 'KeyH',       // tecla para usar el botiquín
      medkitHeal: 45,          // vida restaurada (fija)
      medkitUseTime: 2.6,      // segundos que tarda en aplicarse
      ammoDropMin: 8,          // munición mínima que suelta cada enemigo caído
      ammoDropMax: 14,         // munición máxima que suelta cada enemigo caído
      ammoPickupRadius: 2.0,   // distancia para recoger munición o botiquín
      doorInteractRadius: 2.6, // distancia para abrir/cerrar/atrancar puertas
      doorBarricadeHp: 90,     // resistencia de una puerta atrancada frente a enemigos
      stunDuration: 4.0,       // segundos de aturdimiento/desenfoque inicial
      totalEnemies: 20,        // total aproximado de la campaña (4 oleadas)
      shoutInterval: [5.5, 9.5], // intervalo entre gritos tácticos enemigos
      designatorKey: 'KeyT',   // tecla del designador láser aéreo
      designatorUses: 2,       // usos limitados del designador aéreo
      designatorCooldown: 14,  // espera entre llamadas aéreas
      baseMaxHealth: 400,      // integridad de la puerta/muro principal de la mini base
      prepTime: 16,            // segundos de preparación antes de la oleada 3
      airSupportWait: 90,      // cuenta atrás de apoyo aéreo en la oleada 4 (segundos)
      extractionWait: 120,     // cuenta atrás de llegada del helicóptero en la Fase 8
      mgFireInterval: 0.11,    // cadencia del nido de ametralladora fijo
      mgDamage: 34,            // daño por bala del nido fijo
      stars: {
        threeMinHealth: 45,    // vida mínima para 3 estrellas
        threeMinBasePct: 60,   // integridad mínima de la base (%) para 3 estrellas
        threeMaxTime: 420,     // tiempo máximo (s) para 3 estrellas
        twoMaxTime: 600,       // tiempo máximo (s) para 2 estrellas
      },
    },
    air: {
      flybyIntervalMin: 40,    // s mínimos entre pasadas de avioneta aliada
      flybyIntervalMax: 90,    // s máximos entre pasadas
      formationChance: 0.28,   // probabilidad de pasada en formación de 2
      farIntervalMin: 55,      // s entre cazas/helicópteros lejanos de ambiente
      farIntervalMax: 110,
      planeSpeed: 42,
      planeAltitude: 26,
      jetSpeed: 95,
      jetAltitude: 68,
      dopplerVolume: 0.22,
    },
    airstrikes: {
      ambientIntervalMin: 48,  // s entre bombardeos ambientales lejanos
      ambientIntervalMax: 85,
      warningTime: 4.5,        // cuenta atrás de aviso antes del impacto guiado
      bombCount: 4,            // bombas en línea por pasada
      bombSpacing: 6.5,        // metros entre bombas
      blastRadius: 7.5,        // radio de daño de cada bomba
      playerMaxDamage: 55,
      enemyDamage: 180,
      dangerWarnRadius: 12,    // distancia a la que la radio avisa "¡Alejaos de la zona!"
    },
    steppe: {
      grassLow: 1200,
      grassMedium: 3200,
      grassHigh: 5200,
      bushCount: 160,          // arbustos secos instanciados
      treeCount: 48,           // álamos y abedules instanciados
      rockCount: 95,           // rocas y gravilla en relieve
      propDensity: 1.0,        // multiplicador de props (neumáticos, palés, cajas, etc.)
      terrainRes: 128,         // resolución de la malla de terreno (segmentos por lado)
      texSize: 512,            // resolución de textura procedural y normal map del suelo
      minDusk: 0.72,           // límite mínimo de luz al oscurecer el atardecer
    },
    // ---------------------------------------------------------------
    //  LOOK del Modo Historia (desierto y estepa a la hora dorada).
    //  Todo se aplica en vivo; los recuentos de vegetación/vida se
    //  multiplican además por el preset de calidad (render.presets.*.story).
    // ---------------------------------------------------------------
    look: {
      // Etapa de color (se aplica antes del tone mapping ACES)
      exposure: 1.06,          // exposición extra del look (el brillo de Opciones se suma aparte)
      saturation: 1.1,         // 1 = neutro · más = colores más ricos
      vibrance: 0.25,          // satura sobre todo los colores apagados (no quema pieles ni neones)
      contrast: 1.07,
      warmth: 0.32,            // 0..1 · tono cálido general (ocres y dorados)
      shadowWarmth: 0.18,      // 0..1 · sombras ámbar en vez de grises
      highlightWarmth: 0.3,    // 0..1 · luces doradas
      lift: 0.012,             // levanta los negros (visibilidad en sombras)
      nightGrade: 0.35,        // de noche: baja saturación y enfría el tono (0 = igual que de día)
      // Cielo y atmósfera
      sunSize: 1.6,            // tamaño del disco solar (1 = el de antes)
      sunHalo: 1.5,            // halo alrededor del sol
      cloudCover: 0.55,        // 0..1 · cantidad de nubes
      cloudRim: 0.9,           // bordes de nube iluminados por el sol
      hazeColor: 0xb7a6b8,     // color de la niebla/perspectiva aérea (lejos: azul-violeta)
      hazeSkyMix: 0.55,        // cuánto toma la niebla del color del horizonte del cielo
      fogDensity: 0.0042,
      nightHaze: 0x2c3550,     // niebla de noche (azulada, no negra)
      // Mundo
      vegetation: 1.0,         // multiplicador de hierba, pasto de plumas, ajenjo y saxaul
      flowers: 1.0,            // multiplicador de parches de amapolas y tulipanes
      tumbleweeds: 10,         // cardos rodadores activos a la vez
      dust: 1.0,               // polvo en suspensión y ráfagas de arena
      wind: 1.0,               // fuerza del viento (hierba, copas, ráfagas y cardos)
      butterflies: 28,         // mariposas e insectos cerca de las flores (de día)
      birds: 9,                // aves planeando en el cielo
      heatHaze: 0.55,          // calima en el horizonte (0 = sin calima)
      chimneySmoke: true,      // humo en las chimeneas de la aldea
      facadeWear: 0.8,         // desconchones, óxido y suciedad en la base de las fachadas
      puddleReflect: 1.0,      // reflejo del cielo en los charcos
      interiorWarmth: 1.0,     // multiplicador de las lámparas anaranjadas de interiores
      nightLight: 0.62,        // luz de luna en fases nocturnas (fracción del sol de día; más = noche más clara)
    },
    vehicles: {
      player: {
        maxHealth: 240,
        maxSpeed: 18,          // m/s (~65 km/h arcade manejable)
        reverseMaxSpeed: 8,
        accel: 15,
        brakeDecel: 26,
        drag: 3.2,
        turnSpeed: 2.2,
        normalGrip: 0.90,
        handbrakeGrip: 0.44,   // derrape controlable con Espacio
        turboSpeedMul: 1.25,
        turboDuration: 1.4,
        turboCooldown: 7.0,
        gravity: 26,
        bounceRestitution: 0.3,
        crashDamageThreshold: 11,
        stuckRelocateDelay: 2.5,
        radius: 1.65,
        height: 1.8,
        hornKey: 'KeyF',
      },
      chase: {
        maxSimultaneous: 3,
        rubberBandDist: 75,
        dangerWarnDist: 18,
        types: {
          jeep: {
            name: 'Todoterreno Hostil',
            maxHealth: 110, maxSpeed: 19.5, accel: 16, turnRate: 2.2,
            fireInterval: 1.8, burst: 3, burstInterval: 0.12, damage: 6, bulletSpeed: 42, spread: 0.14,
            ramDamage: 12,
          },
          technical: {
            name: 'Camioneta MG',
            maxHealth: 150, maxSpeed: 18.8, accel: 14, turnRate: 1.9,
            fireInterval: 2.1, burst: 5, burstInterval: 0.09, damage: 7, bulletSpeed: 44, spread: 0.16,
            ramDamage: 15,
          },
          buggy: {
            name: 'Buggy de Asalto',
            maxHealth: 85, maxSpeed: 21.0, accel: 18, turnRate: 2.5,
            fireInterval: 0, burst: 0, burstInterval: 0, damage: 0, bulletSpeed: 0, spread: 0,
            ramDamage: 18,
          },
        },
      },
    },
  },
};
