// =============================================================
//  Contenido extra para generator.js:
//  +16 ambientaciones y +5 layouts  =>  34 x 10 = 340 mapas generados.
//  Mismo formato que THEMES / LAYOUTS de generator.js.
// =============================================================

export const EXTRA_THEMES = [
  // ----- MILITAR (asfalto) -----
  { key: 'aurora', name: 'AURORA', sub: 'Noche polar bajo luces verdes', accent: '#7affd0', lvl: 6, kit: 'militar',
    wall: 0xdff0f0, fog: [0x1a2a3a, 0.020], sun: [-0.3, 0.4, 0.5], sunC: 0x90ffd0, sunI: 1.1, hemi: [0x3a7a8a, 0x0c1418, 0.55], flood: [0xc8fff0, 70],
    env: [0x06201f, 0x2a8a6a, 0x08141a, 0.6], glow: [0.3, 1.0, 0.7], stars: 1.4, amb: { motes: 60, smoke: false, moteColor: 0xc8fff0 } },
  { key: 'crepusculo', name: 'CREPÚSCULO', sub: 'Cielo violeta y sombras largas', accent: '#ff8a9a', lvl: 3, kit: 'militar',
    wall: 0xe8d8f0, fog: [0x4a3a5a, 0.020], sun: [-0.7, 0.15, -0.5], sunC: 0xff8a9a, sunI: 2.0, hemi: [0x8a6a9a, 0x2a1a30, 0.6], flood: [0xffe0f0, 55],
    env: [0x2a1a4a, 0xe0708a, 0x3a2438, 0.7], glow: [1.0, 0.5, 0.6], stars: 0.5, amb: { motes: 25, smoke: false, moteColor: 0xe0a0c0 } },
  { key: 'lluvia', name: 'LLUVIA', sub: 'Aguacero y visibilidad pobre', accent: '#8aa0b0', lvl: 4, kit: 'militar',
    wall: 0xb0bcc8, fog: [0x3a4650, 0.034], sun: [0.0, 0.6, -0.3], sunC: 0x9ab0c8, sunI: 1.0, hemi: [0x5a6a7a, 0x1a2028, 0.6], flood: [0xd0e8ff, 75],
    env: [0x141a22, 0x38444e, 0x1c2228, 0.55], glow: [0.4, 0.5, 0.6], stars: 0, amb: { motes: 80, smoke: true, moteColor: 0x8aa0b0 } },
  { key: 'otono', name: 'OTOÑO', sub: 'Tarde dorada y aire seco', accent: '#d89a50', lvl: 2, kit: 'militar',
    wall: 0xf0e0c8, fog: [0x9a7a4a, 0.018], sun: [-0.5, 0.4, -0.6], sunC: 0xffb860, sunI: 2.2, hemi: [0xc8a878, 0x3a2a18, 0.7], flood: [0xffe8c0, 45],
    env: [0x3a4a6a, 0xd8a050, 0x5a4020, 0.78], glow: [1.0, 0.7, 0.35], stars: 0, amb: { motes: 50, smoke: false, moteColor: 0xd89a50 } },
  { key: 'eclipse', name: 'ECLIPSE', sub: 'El sol se apaga y todo se tiñe de rojo', accent: '#ff3a2a', lvl: 9, kit: 'militar',
    wall: 0xc8a8a8, fog: [0x200808, 0.026], sun: [0.1, 0.7, -0.5], sunC: 0xff3a2a, sunI: 1.0, hemi: [0x6a1a1a, 0x100404, 0.5], flood: [0xff8070, 85],
    env: [0x0a0204, 0x6a1410, 0x080202, 0.5], glow: [1.0, 0.15, 0.1], stars: 1.0, amb: { motes: 30, smoke: false, moteColor: 0xff6a5a } },

  // ----- RUINAS (asfalto oscuro) -----
  { key: 'inundada', name: 'INUNDADA', sub: 'Calles anegadas y luz turquesa', accent: '#80ffe0', lvl: 4, kit: 'ruinas', lamps: [0x80ffe0, 0xffd080],
    wall: 0x7a8a88, fog: [0x3a5a5a, 0.026], sun: [-0.4, 0.35, 0.6], sunC: 0xa0e0d0, sunI: 1.5, hemi: [0x5a8a8a, 0x142020, 0.62], flood: [0xc8fff0, 60],
    env: [0x14282a, 0x4a8a86, 0x0e1a1a, 0.65], glow: [0.5, 1.0, 0.8], stars: 0.2, amb: { motes: 40, smoke: true, moteColor: 0x90c0b8 } },
  { key: 'nuclear', name: 'INVIERNO NUCLEAR', sub: 'Ceniza amarilla y silencio', accent: '#e0d890', lvl: 6, kit: 'ruinas', lamps: [0xffe060, 0xffa030],
    wall: 0xa8a490, fog: [0x6a6850, 0.034], sun: [0.0, 0.5, -0.6], sunC: 0xe0d890, sunI: 1.3, hemi: [0x8a8868, 0x201e12, 0.6], flood: [0xfff0a0, 60],
    env: [0x2a2a1c, 0x8a8650, 0x1a1a10, 0.6], glow: [0.9, 0.85, 0.4], stars: 0, amb: { motes: 100, smoke: true, moteColor: 0xc0b880 } },
  { key: 'pueblo', name: 'PUEBLO QUEMADO', sub: 'Atardecer entre casas calcinadas', accent: '#ff8a50', lvl: 3, kit: 'ruinas', lamps: [0xffa040, 0xff6020],
    wall: 0xb89888, fog: [0x5a3a30, 0.022], sun: [-0.7, 0.18, 0.6], sunC: 0xff8a50, sunI: 2.2, hemi: [0x9a6a5a, 0x2a1810, 0.65], flood: [0xffd0a0, 50],
    env: [0x3a2038, 0xe0704a, 0x2a1812, 0.72], glow: [1.0, 0.5, 0.25], stars: 0.3, amb: { motes: 30, smoke: true, moteColor: 0xc09070, embers: true } },
  { key: 'hielo', name: 'CIUDAD HELADA', sub: 'Ruinas cubiertas de escarcha', accent: '#80d0ff', lvl: 5, kit: 'ruinas', lamps: [0x80d0ff, 0xc0f0ff],
    wall: 0xe0f0ff, fog: [0xb0c8e0, 0.030], sun: [-0.3, 0.4, -0.6], sunC: 0xd0e8ff, sunI: 1.8, hemi: [0xc0d8f0, 0x607080, 0.85], flood: [0xe8f4ff, 50],
    env: [0x6a88b0, 0xb8d0e8, 0x90a4b8, 0.9], glow: [0.9, 0.95, 1.0], stars: 0, amb: { motes: 120, smoke: false, moteColor: 0xffffff } },

  // ----- DESIERTO (arena) -----
  { key: 'canon', name: 'CAÑÓN', sub: 'Roca roja al atardecer', accent: '#ff8a40', lvl: 4, kit: 'desierto',
    wall: 0xd09060, fog: [0xa05a30, 0.020], sun: [-0.8, 0.2, -0.3], sunC: 0xff8a40, sunI: 2.6, hemi: [0xd09060, 0x4a2a14, 0.65], flood: [0xffd0a0, 50],
    env: [0x3a2a5a, 0xf08a3a, 0x6a3416, 0.78], glow: [1.0, 0.55, 0.2], stars: 0.2, amb: { motes: 60, smoke: false, moteColor: 0xd08a50, sandstorm: true } },
  { key: 'salinas', name: 'SALINAS', sub: 'Llanura blanca y cielo cegador', accent: '#f0f0e8', lvl: 2, kit: 'desierto',
    wall: 0xf0ece0, fog: [0xe0e4e8, 0.014], sun: [0.1, 0.9, -0.3], sunC: 0xffffff, sunI: 3.2, hemi: [0xe0f0ff, 0x908c80, 0.85], flood: [0xffffff, 30],
    env: [0x5a98d8, 0xd8e8f0, 0xc8c8c0, 0.95], glow: [1.0, 1.0, 0.95], stars: 0, amb: { motes: 20, smoke: false, moteColor: 0xf0f0e8 } },
  { key: 'dunanoche', name: 'DUNAS NOCTURNAS', sub: 'Arena fría bajo las estrellas', accent: '#90a8e8', lvl: 5, kit: 'desierto',
    wall: 0x8a8a9a, fog: [0x10142a, 0.020], sun: [-0.3, 0.6, 0.4], sunC: 0x90a8e8, sunI: 1.2, hemi: [0x3a4a7a, 0x141418, 0.5], flood: [0xd8e4ff, 80],
    env: [0x040818, 0x1c2a58, 0x0a0c18, 0.55], glow: [0.5, 0.6, 1.0], stars: 1.7, amb: { motes: 30, smoke: false, moteColor: 0x8090c0, sandstorm: true } },

  // ----- INDUSTRIAL (suelo industrial) -----
  { key: 'refineria', name: 'REFINERÍA', sub: 'Antorchas y metal caliente', accent: '#ff9040', lvl: 6, kit: 'industrial', lamps: [0xff9040, 0xffc060],
    wall: 0x6a5a50, fog: [0x2a1808, 0.030], sun: [0.4, 0.3, -0.7], sunC: 0xff9040, sunI: 1.0, hemi: [0x6a4a30, 0x140c06, 0.5], flood: [0xffa050, 85],
    env: [0x100804, 0x8a4a1a, 0x0a0604, 0.5], glow: [1.0, 0.5, 0.15], stars: 0.1, amb: { motes: 30, smoke: true, moteColor: 0xc08a50, embers: true } },
  { key: 'frigorifico', name: 'FRIGORÍFICO', sub: 'Cámaras frías y luz blanca', accent: '#a0e0ff', lvl: 5, kit: 'industrial', lamps: [0xa0e0ff, 0xffffff],
    wall: 0xa8c0d0, fog: [0x5a7a90, 0.028], sun: [0.0, 0.5, -0.7], sunC: 0xb0d8ff, sunI: 1.0, hemi: [0x7a9ab8, 0x181e24, 0.6], flood: [0xd0eaff, 85],
    env: [0x0c1822, 0x4a7a9a, 0x0c1218, 0.6], glow: [0.5, 0.7, 1.0], stars: 0, amb: { motes: 50, smoke: true, moteColor: 0xd0e8ff } },
  { key: 'reactor', name: 'REACTOR', sub: 'Resplandor violeta del núcleo', accent: '#a080ff', lvl: 9, kit: 'industrial', lamps: [0x80f0ff, 0xc080ff],
    wall: 0x6a6a8a, fog: [0x14102a, 0.028], sun: [0.2, 0.4, -0.8], sunC: 0xa080ff, sunI: 1.0, hemi: [0x4a3a8a, 0x0a0818, 0.55], flood: [0x80f0ff, 90],
    env: [0x080620, 0x4a2a9a, 0x060414, 0.6], glow: [0.6, 0.4, 1.0], stars: 0.2, amb: { motes: 35, smoke: true, moteColor: 0xa090e0 } },
  { key: 'puerto', name: 'PUERTO', sub: 'Grúas y contenedores al amanecer', accent: '#ffd080', lvl: 3, kit: 'industrial', lamps: [0xffd080, 0xffa050],
    wall: 0x8a96a0, fog: [0x7a8a98, 0.022], sun: [-0.5, 0.3, -0.5], sunC: 0xffd0a8, sunI: 1.8, hemi: [0x9ab0c8, 0x2a3038, 0.7], flood: [0xfff0e0, 50],
    env: [0x3a4a6a, 0xe0a888, 0x4a4c52, 0.75], glow: [1.0, 0.7, 0.5], stars: 0.2, amb: { motes: 25, smoke: true, moteColor: 0xc0b0a0 } },
];

export const EXTRA_LAYOUTS = [
  { key: 'plaza', name: 'PLAZA', desc: 'Casi sin cobertura: líneas de tiro largas y mucho movimiento.', lvl: 1,
    big: 0.3, low: 0.4, snap: 0, lane: 0, ring: 0, towers: 0, mix: { grunt: 0.8, rifleman: 1.5, elite: 1.2, heavy: 0.8 } },
  { key: 'cuadricula', name: 'CUADRÍCULA', desc: 'Manzanas alineadas en rejilla con callejones cortos.', lvl: 2,
    big: 1.0, low: 1.3, snap: 6, lane: 0, ring: 0, towers: 1, mix: { grunt: 1.2, rifleman: 0.9, elite: 1.0, heavy: 1.1 } },
  { key: 'avenida', name: 'AVENIDA', desc: 'Una gran avenida en cruz flanqueada por estructuras pesadas.', lvl: 2,
    big: 1.3, low: 0.9, snap: 0, lane: 9, ring: 0, towers: 2, mix: { grunt: 0.9, rifleman: 1.3, elite: 1.1, heavy: 1.0 } },
  { key: 'chatarra', name: 'CHATARRERO', desc: 'Todo está lleno de restos: cada metro cuenta.', lvl: 3,
    big: 1.6, low: 1.6, snap: 0, lane: 0, ring: 0, towers: 0, mix: { grunt: 1.3, rifleman: 0.8, elite: 0.9, heavy: 1.3 } },
  { key: 'asedio', name: 'ASEDIO', desc: 'Anillo fortificado, cuatro torres y oleadas desde todos los lados.', lvl: 5,
    big: 1.0, low: 1.4, snap: 0, lane: 0, ring: 8, towers: 4, mix: { grunt: 1.0, rifleman: 1.2, elite: 1.3, heavy: 1.2 } },
];