// =============================================================
//  Mapa: DESIERTO / CAMPAMENTO
//  Dunas abiertas, tiendas de campaña y muy poca cobertura.
//  La tormenta de arena reduce la visibilidad y premia el
//  combate a larga distancia (más fusileros y élites).
// =============================================================

export default {
  id: 'desert',
  nombre: 'DESIERTO / CAMPAMENTO',
  name: 'DESIERTO / CAMPAMENTO',
  subtitulo: 'Tormenta de arena en el cañón',
  subtitle: 'Tormenta de arena en el cañón',
  descripcion: 'Un campamento improvisado entre dunas. Cobertura escasa, líneas de tiro largas y una tormenta de arena que difumina el horizonte. Los fusileros enemigos dominan las distancias.',
  accent: '#ffcf6e',
  thumb: 'linear-gradient(160deg, #4573a8 0%, #d9b88c 55%, #6b5236 100%)',
  unlockLevel: 3,
  ground: 'sand',
  wallColor: 0xd4be9a,
  fogColor: 0xb8966e,
  fogDensity: 0.028,
  sunDir: [-0.35, 0.62, -0.7],
  lighting: {
    sunColor: 0xffe2b0,
    sunIntensity: 2.85,
    hemiSky: 0x9ec8e8,
    hemiGround: 0x705434,
    hemiIntensity: 0.72,
    floodColor: 0xfff0cc,
    floodIntensity: 42,
  },
  sky: {
    top: [0.18, 0.38, 0.64],
    mid: [0.85, 0.72, 0.54],
    low: [0.56, 0.44, 0.30],
    sunGlow: [1.0, 0.85, 0.52],
    cloudDark: [0.64, 0.58, 0.52],
    cloudLit: [1.0, 0.94, 0.82],
    starIntensity: 0.0,
    envTop: 0x4573a8,
    envMid: 0xd9b88c,
    envLow: 0x6b5236,
    envIntensity: 0.82,
  },
  // Más fusileros/élites a distancia, menos pesados.
  enemyMix: { grunt: 0.8, rifleman: 1.9, elite: 1.4, heavy: 0.45 },
  ambience: { motes: 44, smoke: false, moteColor: 0xc9b48a, sandstorm: true },

  spawns: {
    player: { x: 0, z: 20, yaw: Math.PI },
    enemies: [
      { x: -24, z: -30.5, inX: 0, inZ: 1 },
      { x: 0, z: -30.5, inX: 0, inZ: 1 },
      { x: 24, z: -30.5, inX: 0, inZ: 1 },
      { x: -30.5, z: -22, inX: 1, inZ: 0 },
      { x: -30.5, z: 4, inX: 1, inZ: 0 },
      { x: -30.5, z: 24, inX: 1, inZ: 0 },
      { x: 30.5, z: -22, inX: -1, inZ: 0 },
      { x: 30.5, z: 4, inX: -1, inZ: 0 },
      { x: 30.5, z: 24, inX: -1, inZ: 0 },
      { x: -22, z: 30.5, inX: 0, inZ: -1 },
      { x: 22, z: 30.5, inX: 0, inZ: -1 },
    ],
    bosses: [
      { x: -26, z: -26, inX: 0.7, inZ: 0.7 },
      { x: 26, z: -24, inX: -0.7, inZ: 0.7 },
      { x: 0, z: -27, inX: 0, inZ: 1 },
    ],
    slots: [
      { name: 'CEREZA LOCA', x: -30.5, z: -24, ry: Math.PI / 2, cost: 5, usesPerWave: 4, color: 0xff2bd6, odds: 'cheap' },
      { name: 'BALA DE ORO', x: 0, z: -30.5, ry: 0, cost: 12, usesPerWave: 3, color: 0xffc400, odds: 'standard' },
      { name: 'NEÓN 777', x: 30.5, z: 10, ry: -Math.PI / 2, cost: 20, usesPerWave: 2, color: 0x00f0ff, odds: 'premium' },
      { name: 'CALAVERA', x: -16, z: 30.5, ry: Math.PI, cost: 8, usesPerWave: 3, color: 0x7cff3a, odds: 'risky' },
      { name: 'GRAN JACKPOT', x: 16, z: 30.5, ry: Math.PI, cost: 40, usesPerWave: 1, color: 0xff3a3a, odds: 'highroller' },
      { id: 'slot_vip', name: 'DIAMANTE NEGRO', x: -30.5, z: 6, ry: Math.PI / 2, cost: 28, usesPerWave: 2, color: 0x9b5cff, odds: 'vip' },
      { id: 'slot_platinum', name: 'FORTUNA PLATINO', x: 30.5, z: -12, ry: -Math.PI / 2, cost: 50, usesPerWave: 2, color: 0x4df3ff, odds: 'platinum' },
    ],
    chests: [
      { id: 'paid_north', name: 'CAJA TÁCTICA NORTE', x: -12, z: -26, ry: 0.2, cost: 15, usesPerWave: 1, profile: 'tactical' },
      { id: 'paid_east', name: 'CAJA BLINDADA ESTE', x: 20, z: -10, ry: -0.6, cost: 28, usesPerWave: 1, profile: 'armored' },
      { id: 'paid_west', name: 'CÁMARA DE SUMINISTRO', x: -24, z: 14, ry: 1.1, cost: 45, usesPerWave: 1, profile: 'vault' },
    ],
  },

  build(w, C) {
    // Dunas: elevación visual y cambios de silueta
    w.dune(-18, -12, 10, 7, 1.4);
    w.dune(14, 8, 11, 8, 1.1);
    w.dune(0, -26, 14, 8, 1.6);
    w.dune(-24, 22, 8, 6, 0.9);
    w.dune(22, -22, 9, 7, 1.2);

    // Campamento: tiendas y vehículos
    w.tent(-10, 8, 0.3, C.sand);
    w.tent(8, -6, -0.4, C.olive);
    w.tent(-20, -18, 0.8, C.khaki);
    w.truck(10, 22, 0.1);
    w.jeep(-14, -6, 0.5);
    w.jeep(18, 14, -1.2);

    // Rocas y poca cobertura dura
    w.rockCluster(-26, 0, 1.2);
    w.rockCluster(26, 20, 1.3);
    w.rockCluster(-6, 24, 0.8);
    w.rockCluster(12, -24, 1.0);
    w.rockCluster(-28, 12, 0.9);

    w.watchtower(-27.5, 27.5);

    w.sandbags(0, -10, 5, 0);
    w.sandbags(-12, 12, 4, Math.PI / 2);
    w.sandbags(16, -2, 4, 0.4);
    w.sandbags(22, -18, 3, 0);
    w.jersey(-4, 16, 0.2);
    w.jersey(8, 4, Math.PI / 2);

    w.crate(-8, 0, 2, 1.0, 0.2);
    w.crate(-6.9, 0, 2, 1.0, -0.1);
    w.crate(14, 0, 18, 1.1, 0.4);

    for (const [x, z, c] of [
      [-12, 6, C.sand], [-11.1, 5.4, C.rust], [10, -8, C.sand], [10.8, -7.2, C.olive],
      [24, 14, C.rust], [-20, 20, C.sand],
    ]) w.barrel(x, z, c);
    w.explosiveBarrel(4, -14);
    w.fireBarrel(0, 14);
    w.fireBarrel(-16, -22);

    for (const [x, z] of [[-22, -6], [22, 6], [0, 26]]) w.hedgehog(x, z);
  },

  dispose(w) {
    w.releaseOwned();
  },
};
