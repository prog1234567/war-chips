// =============================================================
//  Mapa: BASE MILITAR
//  Puesto avanzado al atardecer. Cobertura clásica de sacos,
//  contenedores apilados y dos torres de vigilancia con focos.
//  Elemento propio: cobertura elevada (torres) y pasillos de sacos.
// =============================================================

export default {
  id: 'outpost',
  nombre: 'BASE MILITAR',
  name: 'BASE MILITAR',
  subtitulo: 'Atardecer en el puesto avanzado',
  subtitle: 'Atardecer en el puesto avanzado',
  descripcion: 'Un puesto avanzado abandonado. Contenedores, sacos terreros y dos torres de vigilancia con focos. Cobertura equilibrada y pasillos amplios.',
  accent: '#ffb27a',
  thumb: 'linear-gradient(160deg, #283552 0%, #d28b54 55%, #3a2e23 100%)',
  unlockLevel: 1,
  ground: 'asphalt',
  wallColor: 0xffffff,
  fogColor: 0x8a7258,
  fogDensity: 0.019,
  sunDir: [-0.55, 0.3, -0.78],
  lighting: {
    sunColor: 0xffb27a,
    sunIntensity: 2.4,
    hemiSky: 0x9fb0c8,
    hemiGround: 0x3b2f24,
    hemiIntensity: 0.6,
    floodColor: 0xdfe8ff,
    floodIntensity: 60,
  },
  sky: {
    top: [0.08, 0.11, 0.21],
    mid: [0.76, 0.45, 0.25],
    low: [0.28, 0.21, 0.16],
    sunGlow: [1.0, 0.62, 0.30],
    cloudDark: [0.24, 0.21, 0.26],
    cloudLit: [0.98, 0.68, 0.44],
    starIntensity: 0.9,
    envTop: 0x283552,
    envMid: 0xd28b54,
    envLow: 0x3a2e23,
    envIntensity: 0.72,
  },
  // Multiplicadores sobre la composición base de enemigos.
  enemyMix: { grunt: 1.0, rifleman: 1.0, elite: 1.0, heavy: 1.0 },
  ambience: { motes: 25, smoke: true, moteColor: 0x9c8a6c },

  spawns: {
    player: { x: 0, z: 8, yaw: 0 },
    enemies: [
      { x: -24, z: -30.5, inX: 0, inZ: 1 },
      { x: 0, z: -30.5, inX: 0, inZ: 1 },
      { x: 24, z: -30.5, inX: 0, inZ: 1 },
      { x: -30.5, z: -24, inX: 1, inZ: 0 },
      { x: -30.5, z: 0, inX: 1, inZ: 0 },
      { x: -30.5, z: 24, inX: 1, inZ: 0 },
      { x: 30.5, z: -24, inX: -1, inZ: 0 },
      { x: 30.5, z: 0, inX: -1, inZ: 0 },
      { x: 30.5, z: 24, inX: -1, inZ: 0 },
      { x: -24, z: 30.5, inX: 0, inZ: -1 },
      { x: 24, z: 30.5, inX: 0, inZ: -1 },
    ],
    bosses: [
      { x: -26, z: -26, inX: 0.7, inZ: 0.7 },
      { x: 26, z: 26, inX: -0.7, inZ: -0.7 },
      { x: 0, z: -28, inX: 0, inZ: 1 },
    ],
    slots: [
      { name: 'CEREZA LOCA', x: -30.5, z: -20, ry: Math.PI / 2, cost: 5, usesPerWave: 4, color: 0xff2bd6, odds: 'cheap' },
      { name: 'BALA DE ORO', x: 12, z: -30.5, ry: 0, cost: 12, usesPerWave: 3, color: 0xffc400, odds: 'standard' },
      { name: 'NEÓN 777', x: 30.5, z: 4, ry: -Math.PI / 2, cost: 20, usesPerWave: 2, color: 0x00f0ff, odds: 'premium' },
      { name: 'CALAVERA', x: -6, z: 30.5, ry: Math.PI, cost: 8, usesPerWave: 3, color: 0x7cff3a, odds: 'risky' },
      { name: 'GRAN JACKPOT', x: 18.8, z: 8.6, ry: -Math.PI / 2, cost: 40, usesPerWave: 1, color: 0xff3a3a, odds: 'highroller' },
      { id: 'slot_vip', name: 'DIAMANTE NEGRO', x: -30.5, z: 16, ry: Math.PI / 2, cost: 28, usesPerWave: 2, color: 0x9b5cff, odds: 'vip' },
      { id: 'slot_platinum', name: 'FORTUNA PLATINO', x: 30.5, z: -18, ry: -Math.PI / 2, cost: 50, usesPerWave: 2, color: 0x4df3ff, odds: 'platinum' },
    ],
    chests: [
      { id: 'paid_north', name: 'CAJA TÁCTICA NORTE', x: -15, z: -26, ry: 0.2, cost: 15, usesPerWave: 1, profile: 'tactical' },
      { id: 'paid_east', name: 'CAJA BLINDADA ESTE', x: 18, z: -15, ry: -0.6, cost: 28, usesPerWave: 1, profile: 'armored' },
      { id: 'paid_west', name: 'CÁMARA DE SUMINISTRO', x: -22, z: 13, ry: 1.1, cost: 45, usesPerWave: 1, profile: 'vault' },
    ],
  },

  build(w, C) {
    w.container(-23, -10, Math.PI / 2, C.rust);
    w.container(-23, -10, Math.PI / 2 + 0.04, C.olive, 2.6);
    w.container(-23, 2, Math.PI / 2, C.blue);
    w.container(22, 16, 0, C.olive);
    w.container(14, -24, 0, C.rust);
    w.container(25, -6, Math.PI / 2, C.blue);

    w.watchtower(-27.5, 27.5);
    w.watchtower(27.5, -27.5);

    w.truck(11, 23, Math.PI / 2 + 0.08);
    w.jeep(-14, 20, -0.5);

    w.sandbags(0, -11, 6, 0);
    w.sandbags(-8, 7, 4, Math.PI / 2);
    w.sandbags(9, 6, 5, 0.35);
    w.sandbags(-13, -18, 5, 0.6);
    w.sandbags(17, 0, 4, Math.PI / 2);
    w.sandbags(-4, 22, 4, 0);

    w.jersey(-3, -20, Math.PI / 2);
    w.jersey(0.2, -20, Math.PI / 2);
    w.jersey(20, 7, 0);
    w.jersey(20, 10.2, 0);
    w.jersey(-18, -2, 0.3);

    for (const [x, z] of [[-8, -25], [-4, -27], [6, -17], [26, 8], [-26, 15]]) w.hedgehog(x, z);
    for (const [x, z, c] of [
      [-27, 6, C.rust], [-26.2, 6.8, C.olive], [-27.3, 7.5, C.blue],
      [26, 24, C.rust], [25.2, 25, C.olive], [5, -27, C.blue], [-17, 25, C.rust],
    ]) w.barrel(x, z, c);
    w.fireBarrel(-1, 14);
    w.fireBarrel(24, -16);

    w.crate(12, 0, -4, 1.0, 0.1);
    w.crate(13.1, 0, -4, 1.0, -0.05);
    w.crate(12.5, 1.0, -4, 0.9, 0.3);
    w.crate(-10, 0, -6, 1.1, 0.4);
    w.crate(-19, 0, 24, 1.0, 0);
  },

  /** La limpieza automática del World se encarga de geometrías y materiales. */
  dispose(w) {
    w.releaseOwned();
  },
};
