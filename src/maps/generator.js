// =============================================================
//  Generador de mapas: 18 ambientaciones x 5 layouts = 90 mapas.
//  Cada ambientación pertenece a un "kit" (militar, ruinas,
//  desierto, industrial) que decide suelo y props.
// =============================================================
import outpost from './outpost.js';
import { EXTRA_THEMES, EXTRA_LAYOUTS } from './generatorExtra.js';

const BASE_SPAWNS = outpost.spawns; // se clona por mapa
const MAX_LIGHTS = 10;              // tope de PointLights (fuegos, farolas, jeeps)

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hex = (n) => '#' + n.toString(16).padStart(6, '0');
const rgb = (n, k = 1) =>
  [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => +Math.min(1, (v / 255) * k).toFixed(3));
const mulMix = (a, b) => ({
  grunt: a.grunt * b.grunt, rifleman: a.rifleman * b.rifleman,
  elite: a.elite * b.elite, heavy: a.heavy * b.heavy,
});

function buildZones(sp) {
  return [
    { x: sp.player.x, z: sp.player.z, r: 7 },
    ...sp.enemies.map((e) => ({ x: e.x, z: e.z, r: 5.5 })),
    ...sp.bosses.map((b) => ({ x: b.x, z: b.z, r: 6 })),
    ...sp.slots.map((s) => ({ x: s.x, z: s.z, r: 4.5 })),
    ...sp.chests.map((c) => ({ x: c.x, z: c.z, r: 4.5 })),
  ];
}

// ---------- KITS: qué props usa cada estilo ----------
// n = cantidad base, r = radio de reserva, p = probabilidad, light = cuenta para MAX_LIGHTS
// f(w, x, z, u): u = { R, pick, C, col(), rot(), lamps }
const KITS = {
  militar: {
    ground: 'asphalt', mix: { grunt: 1, rifleman: 1, elite: 1, heavy: 1 },
    ring: { r: 5, f: (w, x, z, a, u) => w.container(x, z, a + Math.PI / 2, u.col()) },
    pre: [],
    big: [
      { n: 4, r: 4.5, f: (w, x, z, u) => { const rot = u.rot(); w.container(x, z, rot, u.col()); if (u.R(0, 1) < 0.25) w.container(x, z, rot + 0.04, u.col(), 2.6); } },
      { n: 1, r: 4, p: 0.7, f: (w, x, z, u) => w.truck(x, z, u.rot()) },
      { n: 1, r: 3, p: 0.7, light: true, f: (w, x, z, u) => w.jeep(x, z, u.rot()) },
    ],
    low: [
      { n: 6, r: 2.5, f: (w, x, z, u) => w.sandbags(x, z, Math.round(u.R(3, 6)), u.rot()) },
      { n: 3, r: 1.8, f: (w, x, z, u) => w.jersey(x, z, u.rot()) },
      { n: 5, r: 1.2, f: (w, x, z) => w.hedgehog(x, z) },
      { n: 5, r: 1.3, f: (w, x, z, u) => w.crate(x, 0, z, u.R(0.9, 1.2), u.R(0, Math.PI)) },
    ],
    fx: [
      { n: 8, r: 0.8, f: (w, x, z, u) => w.barrel(x, z, u.col()) },
      { n: 2, r: 1, light: true, f: (w, x, z) => w.fireBarrel(x, z) },
    ],
  },
  ruinas: {
    ground: 'darkAsphalt', mix: { grunt: 0.85, rifleman: 0.85, elite: 1.2, heavy: 1.6 },
    ring: { r: 5.5, f: (w, x, z, a) => w.ruinedBuilding(x, z, a + Math.PI / 2, 9, 7, 5) },
    pre: [],
    big: [
      { n: 4, r: 6.5, f: (w, x, z, u) => w.ruinedBuilding(x, z, u.snap ? 0 : u.R(-0.3, 0.3), u.R(8, 13), u.R(5, 8), u.R(5, 8)) },
      { n: 1, r: 3, p: 0.6, light: true, f: (w, x, z, u) => w.jeep(x, z, u.rot()) },
      { n: 1, r: 4, p: 0.6, f: (w, x, z, u) => w.truck(x, z, u.rot()) },
    ],
    low: [
      { n: 5, r: 2, f: (w, x, z, u) => w.rubblePile(x, z, u.R(0.7, 1.3)) },
      { n: 3, r: 2.5, f: (w, x, z, u) => w.sandbags(x, z, Math.round(u.R(3, 5)), u.rot()) },
      { n: 3, r: 1.8, f: (w, x, z, u) => w.jersey(x, z, u.rot()) },
      { n: 3, r: 1.2, f: (w, x, z) => w.hedgehog(x, z) },
    ],
    fx: [
      { n: 4, r: 1, f: (w, x, z) => w.explosiveBarrel(x, z) },
      { n: 3, r: 1, light: true, f: (w, x, z) => w.fireBarrel(x, z) },
      { n: 3, r: 0.8, light: true, f: (w, x, z, u) => w.streetLamp(x, z, u.pick(u.lamps), u.R(4.2, 4.8)) },
      { n: 4, r: 0.8, f: (w, x, z, u) => w.barrel(x, z, u.col()) },
      { n: 3, r: 1.3, f: (w, x, z, u) => w.crate(x, 0, z, u.R(0.9, 1.2), u.R(0, Math.PI)) },
    ],
  },
  desierto: {
    ground: 'sand', mix: { grunt: 0.8, rifleman: 1.8, elite: 1.4, heavy: 0.5 },
    ring: { r: 3.5, f: (w, x, z) => w.rockCluster(x, z, 1.5) },
    pre: [
      { n: 5, r: 0, f: (w, x, z, u) => w.dune(x, z, u.R(8, 12), u.R(6, 9), u.R(0.9, 1.6)) },
    ],
    big: [
      { n: 3, r: 3, f: (w, x, z, u) => w.tent(x, z, u.rot(), u.pick([u.C.sand, u.C.olive, u.C.khaki])) },
      { n: 5, r: 2.3, f: (w, x, z, u) => w.rockCluster(x, z, u.R(0.8, 1.3)) },
      { n: 2, r: 3, p: 0.8, light: true, f: (w, x, z, u) => w.jeep(x, z, u.rot()) },
      { n: 1, r: 4, p: 0.7, f: (w, x, z, u) => w.truck(x, z, u.rot()) },
    ],
    low: [
      { n: 4, r: 2.5, f: (w, x, z, u) => w.sandbags(x, z, Math.round(u.R(3, 5)), u.rot()) },
      { n: 2, r: 1.8, f: (w, x, z, u) => w.jersey(x, z, u.rot()) },
      { n: 3, r: 1.2, f: (w, x, z) => w.hedgehog(x, z) },
      { n: 4, r: 1.3, f: (w, x, z, u) => w.crate(x, 0, z, u.R(0.9, 1.2), u.R(0, Math.PI)) },
    ],
    fx: [
      { n: 6, r: 0.8, f: (w, x, z, u) => w.barrel(x, z, u.pick([u.C.sand, u.C.rust, u.C.olive])) },
      { n: 2, r: 1, f: (w, x, z) => w.explosiveBarrel(x, z) },
      { n: 2, r: 1, light: true, f: (w, x, z) => w.fireBarrel(x, z) },
    ],
  },
  industrial: {
    ground: 'industrial', mix: { grunt: 1.1, rifleman: 1, elite: 1.2, heavy: 1.3 },
    ring: { r: 5, f: (w, x, z, a, u) => w.container(x, z, a + Math.PI / 2, u.col()) },
    pre: [],
    big: [
      { n: 5, r: 4.5, f: (w, x, z, u) => w.container(x, z, u.rot(), u.col()) },
      { n: 2, r: 3.5, f: (w, x, z, u) => w.gantryArch(x, z, u.rot()) },
      { n: 4, r: 5, f: (w, x, z, u) => w.pipeRun(x, z, u.rot(), u.R(8, 12), u.R(2.6, 3.1), u.pick([0x8a4a2a, 0x4a5a6a, 0x6a6a3a])) },
      { n: 1, r: 4, p: 0.5, f: (w, x, z, u) => w.truck(x, z, u.rot()) },
    ],
    low: [
      { n: 4, r: 2.5, f: (w, x, z, u) => w.sandbags(x, z, Math.round(u.R(3, 5)), u.rot()) },
      { n: 5, r: 1.8, f: (w, x, z, u) => w.jersey(x, z, u.rot()) },
      { n: 4, r: 1.3, f: (w, x, z, u) => w.crate(x, 0, z, u.R(0.9, 1.2), u.R(0, Math.PI)) },
    ],
    fx: [
      { n: 4, r: 1, f: (w, x, z) => w.explosiveBarrel(x, z) },
      { n: 4, r: 0.8, light: true, f: (w, x, z, u) => w.streetLamp(x, z, u.pick(u.lamps), u.R(4.2, 4.6)) },
      { n: 3, r: 1.2, f: (w, x, z) => w.hedgehog(x, z) },
      { n: 6, r: 0.8, f: (w, x, z, u) => w.barrel(x, z, u.col()) },
      { n: 2, r: 1, light: true, f: (w, x, z) => w.fireBarrel(x, z) },
    ],
  },
};

// ---------- AMBIENTACIONES ----------
// fog: [color, densidad] · hemi: [cielo, suelo, intensidad] · flood: [color, intensidad]
// env: [top, mid, low, intensidad] (el cielo se deriva de aquí)
const THEMES = [
  // ----- MILITAR (asfalto) -----
  { key: 'amanecer', name: 'AMANECER', sub: 'Primera luz sobre el campamento', accent: '#ffc9a0', lvl: 1, kit: 'militar',
    wall: 0xffffff, fog: [0xb59a86, 0.016], sun: [0.6, 0.25, -0.7], sunC: 0xffc9a0, sunI: 2.2, hemi: [0xb8c4e0, 0x4a3a30, 0.65], flood: [0xfff0dd, 50],
    env: [0x2e3a66, 0xf09a73, 0x66504a, 0.75], glow: [1.0, 0.7, 0.45], stars: 0.3, amb: { motes: 20, smoke: true, moteColor: 0xd8b89c } },
  { key: 'mediodia', name: 'MEDIODÍA', sub: 'Sol de justicia, sin sombras', accent: '#fff2b0', lvl: 1, kit: 'militar',
    wall: 0xffffff, fog: [0xbfd0e0, 0.010], sun: [0.1, 0.95, -0.2], sunC: 0xfff4d6, sunI: 3.0, hemi: [0xcfe4ff, 0x6b6254, 0.8], flood: [0xffffff, 30],
    env: [0x4c8be0, 0x9cc4f0, 0xc0d0e0, 0.9], glow: [1.0, 0.96, 0.8], stars: 0, amb: { motes: 30, smoke: false, moteColor: 0xe8e0c0 } },
  { key: 'noche', name: 'NOCTURNO', sub: 'Oscuridad total y focos', accent: '#7aa8ff', lvl: 2, kit: 'militar',
    wall: 0xb8c4e0, fog: [0x0b1020, 0.026], sun: [-0.3, 0.5, 0.6], sunC: 0x7a90d0, sunI: 0.9, hemi: [0x2a3a66, 0x0c0f18, 0.45], flood: [0xdfe8ff, 90],
    env: [0x050a1f, 0x141f40, 0x080a14, 0.5], glow: [0.3, 0.4, 0.8], stars: 1.6, amb: { motes: 18, smoke: false, moteColor: 0x6c7ca8 } },
  { key: 'nevado', name: 'NEVADO', sub: 'Frío polar y visibilidad corta', accent: '#d6ecff', lvl: 3, kit: 'militar',
    wall: 0xf4fbff, fog: [0xcfdde8, 0.024], sun: [-0.4, 0.45, -0.5], sunC: 0xe6f2ff, sunI: 2.0, hemi: [0xdceaf8, 0x8a96a2, 0.9], flood: [0xf0f8ff, 45],
    env: [0x88a0c8, 0xccdbeb, 0xd8e0ea, 0.95], glow: [1, 1, 1], stars: 0, amb: { motes: 90, smoke: false, moteColor: 0xffffff } },
  { key: 'dorada', name: 'HORA DORADA', sub: 'Luz cálida y sombras largas', accent: '#ffd36a', lvl: 4, kit: 'militar',
    wall: 0xfff0d0, fog: [0xc8a060, 0.014], sun: [-0.8, 0.2, -0.4], sunC: 0xffc860, sunI: 2.8, hemi: [0xe0c898, 0x4a3820, 0.7], flood: [0xfff0c8, 45],
    env: [0x34427f, 0xffb84d, 0x805c2e, 0.8], glow: [1.0, 0.8, 0.3], stars: 0.1, amb: { motes: 40, smoke: false, moteColor: 0xf0cc80 } },
  { key: 'tormenta', name: 'TORMENTA', sub: 'Cielo plomizo y aire eléctrico', accent: '#9fb4c8', lvl: 5, kit: 'militar',
    wall: 0xd0d8e0, fog: [0x4a525c, 0.030], sun: [-0.2, 0.6, -0.4], sunC: 0xbcc8d8, sunI: 1.2, hemi: [0x6a7684, 0x22262c, 0.6], flood: [0xe0ecff, 70],
    env: [0x1c2026, 0x474d56, 0x2a2e34, 0.55], glow: [0.5, 0.55, 0.6], stars: 0, amb: { motes: 45, smoke: true, moteColor: 0x8a96a4 } },
  { key: 'niebla', name: 'NIEBLA', sub: 'No ves más allá de veinte metros', accent: '#c8d4d8', lvl: 6, kit: 'militar',
    wall: 0xe8eef0, fog: [0x8a9498, 0.040], sun: [-0.1, 0.5, -0.5], sunC: 0xdfe6e8, sunI: 1.4, hemi: [0xaab4b8, 0x3a4044, 0.75], flood: [0xf0f8ff, 65],
    env: [0x7a8488, 0x9aa4a8, 0x70787c, 0.8], glow: [0.9, 0.92, 0.9], stars: 0, amb: { motes: 35, smoke: true, moteColor: 0xb8c4c8 } },

  // ----- RUINAS (asfalto oscuro) -----
  { key: 'ceniza', name: 'CENIZA', sub: 'Calles muertas bajo ceniza', accent: '#ff8a4a', lvl: 2, kit: 'ruinas', lamps: [0xffb43a, 0xff6a2a],
    wall: 0x8a8078, fog: [0x3a2f2a, 0.024], sun: [-0.62, 0.24, 0.74], sunC: 0xff9a5a, sunI: 1.75, hemi: [0x6a5a62, 0x241c18, 0.62], flood: [0xffd0a0, 46],
    env: [0x241c22, 0x7a4a32, 0x161210, 0.6], glow: [1.0, 0.42, 0.16], stars: 0.35, amb: { motes: 20, smoke: true, moteColor: 0x8a7a6c, embers: true } },
  { key: 'toxico', name: 'TÓXICO', sub: 'Neblina verde y aire irrespirable', accent: '#8dff5a', lvl: 5, kit: 'ruinas', lamps: [0xb0ff80, 0xd8ff60],
    wall: 0xd8ffc8, fog: [0x4c6a2a, 0.028], sun: [0.4, 0.4, -0.6], sunC: 0xc8ff80, sunI: 1.8, hemi: [0x88b060, 0x1e2a12, 0.6], flood: [0xc8ffa0, 70],
    env: [0x14280e, 0x66992f, 0x26380f, 0.65], glow: [0.7, 1.0, 0.4], stars: 0.2, amb: { motes: 60, smoke: true, moteColor: 0x9cd060 } },
  { key: 'apocalipsis', name: 'APOCALIPSIS', sub: 'El cielo arde sobre la ciudad', accent: '#ff5a2a', lvl: 7, kit: 'ruinas', lamps: [0xff5a2a, 0xff8a2a],
    wall: 0x7a6860, fog: [0x5a1a10, 0.026], sun: [0.5, 0.2, -0.7], sunC: 0xff5a2a, sunI: 2.0, hemi: [0x8a3a2a, 0x1a0c08, 0.6], flood: [0xffa070, 60],
    env: [0x2a0c0c, 0xc03a1a, 0x1a0a08, 0.7], glow: [1.0, 0.3, 0.1], stars: 0, amb: { motes: 55, smoke: true, moteColor: 0xff8a5a, embers: true } },
  { key: 'neon', name: 'NEÓN', sub: 'Ciudad cyberpunk bajo la lluvia', accent: '#ff2bd6', lvl: 8, kit: 'ruinas', lamps: [0xff2bd6, 0x4df3ff],
    wall: 0xe0c8ff, fog: [0x1a0a30, 0.024], sun: [0.3, 0.5, 0.5], sunC: 0xff5ce0, sunI: 1.4, hemi: [0x5a2a9a, 0x0a0618, 0.55], flood: [0x6cf0ff, 95],
    env: [0x14083a, 0x8a2a8a, 0x120828, 0.7], glow: [1.0, 0.2, 0.8], stars: 0.6, amb: { motes: 40, smoke: true, moteColor: 0xff7ae8 } },

  // ----- DESIERTO (arena) -----
  { key: 'arenas', name: 'ARENAS', sub: 'Campamento entre dunas', accent: '#ffcf6e', lvl: 3, kit: 'desierto',
    wall: 0xd4be9a, fog: [0xb8966e, 0.020], sun: [-0.35, 0.62, -0.7], sunC: 0xffe2b0, sunI: 2.85, hemi: [0x9ec8e8, 0x705434, 0.72], flood: [0xfff0cc, 42],
    env: [0x4573a8, 0xd9b88c, 0x6b5236, 0.82], glow: [1.0, 0.85, 0.52], stars: 0, amb: { motes: 44, smoke: false, moteColor: 0xc9b48a, sandstorm: true } },
  { key: 'simun', name: 'SIMÚN', sub: 'Tormenta de arena cerrada', accent: '#e0a860', lvl: 6, kit: 'desierto',
    wall: 0xc8a878, fog: [0x9a7a4a, 0.045], sun: [-0.2, 0.5, -0.5], sunC: 0xe8b070, sunI: 1.8, hemi: [0xb09060, 0x4a3a20, 0.7], flood: [0xffe0a0, 55],
    env: [0x6a5030, 0xb88a50, 0x4a3820, 0.65], glow: [0.9, 0.7, 0.4], stars: 0, amb: { motes: 110, smoke: false, moteColor: 0xc9a070, sandstorm: true } },
  { key: 'marte', name: 'MARTE', sub: 'Polvo rojo y cielo anaranjado', accent: '#ff7a4a', lvl: 9, kit: 'desierto',
    wall: 0xffd8c0, fog: [0x9a4a2a, 0.022], sun: [0.5, 0.35, -0.6], sunC: 0xffa070, sunI: 2.4, hemi: [0xd09070, 0x4a2418, 0.65], flood: [0xffd8b0, 55],
    env: [0x5c2e24, 0xd9733f, 0x803f26, 0.75], glow: [1.0, 0.65, 0.4], stars: 0.1, amb: { motes: 70, smoke: false, moteColor: 0xd8805a, sandstorm: true } },

  // ----- INDUSTRIAL (suelo industrial) -----
  { key: 'bunker', name: 'BÚNKER', sub: 'Luces de emergencia rojas', accent: '#ff5a3a', lvl: 4, kit: 'industrial', lamps: [0xff3a2a, 0xff8a2a],
    wall: 0x5a6068, fog: [0x171b20, 0.030], sun: [0.22, 0.34, -0.91], sunC: 0x8fa8c8, sunI: 0.85, hemi: [0x2c3a4a, 0x0e1012, 0.5], flood: [0xff3a2a, 78],
    env: [0x0b1018, 0x222a32, 0x080a0c, 0.5], glow: [0.55, 0.16, 0.10], stars: 0.15, amb: { motes: 16, smoke: true, moteColor: 0x8a8f96, embers: true } },
  { key: 'fabrica', name: 'FÁBRICA', sub: 'Acero frío y luz azul', accent: '#6cc8ff', lvl: 5, kit: 'industrial', lamps: [0x6cc8ff, 0x9ad8ff],
    wall: 0x6a7684, fog: [0x0e1822, 0.026], sun: [-0.3, 0.4, -0.8], sunC: 0x7aa8d8, sunI: 1.1, hemi: [0x3a5068, 0x0e1418, 0.55], flood: [0x6cc8ff, 80],
    env: [0x0c1826, 0x2a4a68, 0x0a1016, 0.55], glow: [0.3, 0.55, 0.9], stars: 0.1, amb: { motes: 20, smoke: true, moteColor: 0x8aa0b8 } },
  { key: 'mina', name: 'MINA', sub: 'Galerías a la luz del ámbar', accent: '#ffb050', lvl: 7, kit: 'industrial', lamps: [0xffb050, 0xff8a2a],
    wall: 0x6a5a48, fog: [0x2a1c10, 0.032], sun: [0.3, 0.3, -0.8], sunC: 0xffa050, sunI: 0.9, hemi: [0x5a4028, 0x120c08, 0.5], flood: [0xffb050, 80],
    env: [0x140c08, 0x6a4020, 0x0c0804, 0.5], glow: [1.0, 0.55, 0.2], stars: 0, amb: { motes: 28, smoke: true, moteColor: 0xb08a5a, embers: true } },
  { key: 'planta', name: 'PLANTA QUÍMICA', sub: 'Fugas verdes entre tuberías', accent: '#b0ff80', lvl: 8, kit: 'industrial', lamps: [0xb0ff80, 0x80ff60],
    wall: 0x7a8a70, fog: [0x1e2c14, 0.030], sun: [0.2, 0.4, -0.8], sunC: 0xb0e870, sunI: 1.0, hemi: [0x4a6a38, 0x0e140a, 0.55], flood: [0xb0ff80, 80],
    env: [0x0a1408, 0x3a6a28, 0x080e06, 0.55], glow: [0.5, 0.9, 0.3], stars: 0.1, amb: { motes: 40, smoke: true, moteColor: 0x90c060 } },
];

// ---------- LAYOUTS ----------
// big/low = multiplicadores de estructuras grandes / cobertura baja
// snap = rejilla (pasillos), lane = ancho de calles libres en cruz, ring = anillo central
const LAYOUTS = [
  { key: 'campo', name: 'CAMPO ABIERTO', desc: 'Cobertura dispersa y mucho espacio para moverse.', lvl: 0,
    big: 0.8, low: 0.8, snap: 0, lane: 0, ring: 0, towers: 2, mix: { grunt: 1.0, rifleman: 1.1, elite: 1.0, heavy: 0.9 } },
  { key: 'cruce', name: 'CRUCE', desc: 'Dos calles despejadas en cruz y cuatro bloques de cobertura.', lvl: 1,
    big: 1.1, low: 1.0, snap: 0, lane: 6, ring: 0, towers: 1, mix: { grunt: 1.0, rifleman: 1.2, elite: 1.0, heavy: 1.0 } },
  { key: 'laberinto', name: 'LABERINTO', desc: 'Pasillos estrechos alineados. Combate a corta distancia.', lvl: 2,
    big: 1.2, low: 1.7, snap: 9, lane: 0, ring: 0, towers: 0, mix: { grunt: 1.3, rifleman: 0.8, elite: 1.0, heavy: 1.1 } },
  { key: 'fortaleza', name: 'FORTALEZA', desc: 'Un anillo de estructuras protege el centro del mapa.', lvl: 3,
    big: 0.8, low: 1.0, snap: 0, lane: 0, ring: 6, towers: 2, mix: { grunt: 0.9, rifleman: 1.2, elite: 1.2, heavy: 1.0 } },
  { key: 'barricadas', name: 'BARRICADAS', desc: 'Línea tras línea de defensas improvisadas.', lvl: 4,
    big: 0.5, low: 2.0, snap: 0, lane: 0, ring: 0, towers: 1, mix: { grunt: 1.0, rifleman: 1.0, elite: 0.9, heavy: 1.3 } },
];

THEMES.push(...EXTRA_THEMES);
LAYOUTS.push(...EXTRA_LAYOUTS);

// ---------- Construcción del layout ----------
function makeBuilder(seed, reseed, T, L, zones) {
  const kit = KITS[T.kit];
  return function build(w, C) {
    const rng = mulberry32(reseed ? (Math.random() * 2 ** 32) >>> 0 : seed);
    const R = (a, b) => a + rng() * (b - a);
    const pick = (arr) => arr[Math.floor(rng() * arr.length)];
    const cols = [C.rust, C.olive, C.blue];
    const u = {
      R, pick, C, snap: !!L.snap, lamps: T.lamps ?? [0xffb43a, 0xff6a2a],
      col: () => pick(cols),
      rot: L.snap ? () => pick([0, Math.PI / 2]) + R(-0.08, 0.08) : () => R(0, Math.PI * 2),
    };
    const placed = [];
    let lights = 0;

    const free = (x, z, r) => {
      const lim = 27.5 - r * 0.5;
      if (Math.abs(x) > lim || Math.abs(z) > lim) return false;
      if (L.lane && r > 1.5 && (Math.abs(x) < L.lane + r * 0.5 || Math.abs(z) < L.lane + r * 0.5)) return false;
      return !zones.some((q) => Math.hypot(x - q.x, z - q.z) < q.r + r * 0.6) &&
             !placed.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + r);
    };
    const place = (r, fn, tries = 60) => {
      for (let i = 0; i < tries; i++) {
        let x = R(-26, 26), z = R(-26, 26);
        if (L.snap) {
          x = Math.round(x / L.snap) * L.snap + R(-0.6, 0.6);
          z = Math.round(z / L.snap) * L.snap + R(-0.6, 0.6);
        }
        if (free(x, z, r)) { placed.push({ x, z, r }); fn(x, z); return true; }
      }
      return false;
    };
    const run = (list, mul) => {
      for (const e of list) {
        if (e.p !== undefined && rng() > e.p) continue;
        const n = Math.max(e.p !== undefined ? 1 : 0, Math.round(e.n * mul));
        for (let i = 0; i < n; i++) {
          if (e.light && lights >= MAX_LIGHTS) break;
          if (place(e.r, (x, z) => e.f(w, x, z, u)) && e.light) lights++;
        }
      }
    };

    // Torres en esquinas
    const towerSpots = [[-27.5, 27.5], [27.5, -27.5], [-27.5, -27.5], [27.5, 27.5]];
    for (let i = 0; i < L.towers; i++) {
      const [x, z] = towerSpots[i];
      placed.push({ x, z, r: 3 });
      w.watchtower(x, z);
    }

    run(kit.pre, 1);

    if (L.ring) {
      const rad = R(12, 15), off = R(0, Math.PI * 2);
      for (let i = 0; i < L.ring; i++) {
        const a = off + (i / L.ring) * Math.PI * 2;
        const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
        if (free(x, z, kit.ring.r)) { placed.push({ x, z, r: kit.ring.r }); kit.ring.f(w, x, z, a, u); }
      }
    }

    run(kit.big, L.big);
    run(kit.low, L.low);
    run(kit.fx, 1);
  };
}

// ---------- Fábrica ----------
/** @param {{reseed?: boolean}} opts reseed: true => layout distinto en cada partida */
export function createGeneratedMaps({ reseed = false } = {}) {
  const maps = [];
  for (const T of THEMES) {
    for (const L of LAYOUTS) {
      const id = `${T.key}_${L.key}`;
      const spawns = structuredClone(BASE_SPAWNS);
      const zones = buildZones(spawns);
      const name = `${T.name} · ${L.name}`;
      const [eTop, eMid, eLow, eInt] = T.env;
      maps.push({
        id, nombre: name, name,
        subtitulo: T.sub, subtitle: T.sub,
        descripcion: L.desc, description: L.desc,
        accent: T.accent,
        thumb: `linear-gradient(160deg, ${hex(eTop)} 0%, ${hex(eMid)} 55%, ${hex(eLow)} 100%)`,
        unlockLevel: Math.min(20, T.lvl + L.lvl),
        ground: KITS[T.kit].ground,
        wallColor: T.wall,
        fogColor: T.fog[0],
        fogDensity: T.fog[1],
        sunDir: T.sun,
        lighting: {
          sunColor: T.sunC, sunIntensity: T.sunI,
          hemiSky: T.hemi[0], hemiGround: T.hemi[1], hemiIntensity: T.hemi[2],
          floodColor: T.flood[0], floodIntensity: T.flood[1],
        },
        sky: {
          top: rgb(eTop, 0.7), mid: rgb(eMid, 0.9), low: rgb(eLow, 0.85),
          sunGlow: T.glow, cloudDark: rgb(eTop, 0.9), cloudLit: rgb(eMid, 1.2),
          starIntensity: T.stars,
          envTop: eTop, envMid: eMid, envLow: eLow, envIntensity: eInt,
        },
        enemyMix: mulMix(L.mix, KITS[T.kit].mix),
        ambience: T.amb,
        spawns,
        build: makeBuilder(hashStr(id), reseed, T, L, zones),
        dispose(w) { w.releaseOwned(); },
      });
    }
  }
  return maps;
}