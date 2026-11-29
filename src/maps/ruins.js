// =============================================================
//  Mapa: CIUDAD EN RUINAS
//  Calles rotas, edificios derrumbados, coches abandonados y
//  columnas de humo. Mucha cobertura vertical y poca visibilidad.
//  Elemento propio: bidones explosivos que dañan a todo el que
//  esté cerca cuando les disparas.
// =============================================================

export default {
  id: 'ruins',
  nombre: 'CIUDAD EN RUINAS',
  name: 'CIUDAD EN RUINAS',
  subtitulo: 'Calles muertas bajo ceniza',
  subtitle: 'Calles muertas bajo ceniza',
  descripcion: 'Una ciudad arrasada. Edificios derrumbados, coches calcinados y escombros por todas partes. Los bidones rojos explotan al recibir un disparo: úsalos para limpiar la calle.',
  accent: '#ff8a4a',
  thumb: 'linear-gradient(160deg, #1d1a1b 0%, #7a4a32 52%, #2a2624 100%)',
  unlockLevel: 2,
  ground: 'darkAsphalt',
  wallColor: 0x8a8078,
  fogColor: 0x3a2f2a,
  fogDensity: 0.024,
  sunDir: [-0.62, 0.24, 0.74],
  lighting: {
    sunColor: 0xff9a5a,
    sunIntensity: 1.75,
    hemiSky: 0x6a5a62,
    hemiGround: 0x241c18,
    hemiIntensity: 0.62,
    floodColor: 0xffd0a0,
    floodIntensity: 46,
  },
  sky: {
    top: [0.05, 0.04, 0.07],
    mid: [0.36, 0.22, 0.17],
    low: [0.14, 0.11, 0.10],
    sunGlow: [1.0, 0.42, 0.16],
    cloudDark: [0.12, 0.10, 0.11],
    cloudLit: [0.62, 0.34, 0.22],
    starIntensity: 0.35,
    envTop: 0x241c22,
    envMid: 0x7a4a32,
    envLow: 0x161210,
    envIntensity: 0.6,
  },
  enemyMix: { grunt: 0.8, rifleman: 0.8, elite: 1.3, heavy: 1.8 },
  ambience: { motes: 20, smoke: true, moteColor: 0x8a7a6c, embers: true },

  spawns: {
    player: { x: 0, z: 22, yaw: Math.PI },
    enemies: [
      { x: -24, z: -30.5, inX: 0, inZ: 1 },
      { x: 0, z: -30.5, inX: 0, inZ: 1 },
      { x: 24, z: -30.5, inX: 0, inZ: 1 },
      { x: -30.5, z: -22, inX: 1, inZ: 0 },
      { x: -30.5, z: 2, inX: 1, inZ: 0 },
      { x: -30.5, z: 24, inX: 1, inZ: 0 },
      { x: 30.5, z: -22, inX: -1, inZ: 0 },
      { x: 30.5, z: 2, inX: -1, inZ: 0 },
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
      { name: 'NEÓN 777', x: 30.5, z: 12, ry: -Math.PI / 2, cost: 20, usesPerWave: 2, color: 0x00f0ff, odds: 'premium' },
      { name: 'CALAVERA', x: -14, z: 30.5, ry: Math.PI, cost: 8, usesPerWave: 3, color: 0x7cff3a, odds: 'risky' },
      { name: 'GRAN JACKPOT', x: 14, z: 30.5, ry: Math.PI, cost: 40, usesPerWave: 1, color: 0xff3a3a, odds: 'highroller' },
      { id: 'slot_vip', name: 'DIAMANTE NEGRO', x: -30.5, z: 8, ry: Math.PI / 2, cost: 28, usesPerWave: 2, color: 0x9b5cff, odds: 'vip' },
      { id: 'slot_platinum', name: 'FORTUNA PLATINO', x: 30.5, z: -10, ry: -Math.PI / 2, cost: 50, usesPerWave: 2, color: 0x4df3ff, odds: 'platinum' },
    ],
    chests: [
      { id: 'paid_north', name: 'CAJA TÁCTICA NORTE', x: -15, z: -26, ry: 0.2, cost: 15, usesPerWave: 1, profile: 'tactical' },
      { id: 'paid_east', name: 'CAJA BLINDADA ESTE', x: 18, z: -15, ry: -0.6, cost: 28, usesPerWave: 1, profile: 'armored' },
      { id: 'paid_west', name: 'CÁMARA DE SUMINISTRO', x: -22, z: 13, ry: 1.1, cost: 45, usesPerWave: 1, profile: 'vault' },
    ],
  },

  build(w, C) {
    // Edificios derrumbados: cobertura vertical sólida
    w.ruinedBuilding(-20, -6, 0.12, 12, 9, 7);
    w.ruinedBuilding(18, 8, -0.16, 13, 10, 8);
    w.ruinedBuilding(-4, -24, 0, 10, 7, 6);
    w.ruinedBuilding(24, -20, 0.25, 8, 8, 5);
    w.ruinedBuilding(-24, 20, -0.1, 9, 8, 5);

    // Coches abandonados y bloques de hormigón en la calle
    w.jeep(-7, 4, 0.6);
    w.truck(7, -2, Math.PI / 2 + 0.12);
    w.jeep(14, 18, -0.9);
    w.truck(-16, 12, 0.22);

    w.rubblePile(-10, -12, 1.15);
    w.rubblePile(4, 12, 0.9);
    w.rubblePile(18, -8, 1.3);
    w.rubblePile(-20, 2, 0.8);
    w.rubblePile(8, 24, 0.7);

    // Farolas rotas: iluminación puntual escasa
    w.streetLamp(-14, 2, 0xffb43a, 4.6);
    w.streetLamp(10, -12, 0xff6a2a, 4.2);
    w.streetLamp(20, 22, 0xffb43a, 4.8);

    // Cobertura baja
    w.sandbags(-2, 10, 5, 0.2);
    w.sandbags(10, 2, 4, Math.PI / 2);
    w.sandbags(-14, -14, 4, -0.4);
    w.sandbags(22, -4, 4, Math.PI / 2);
    w.jersey(-8, 18, 0.4);
    w.jersey(4, -8, -0.2);
    w.jersey(16, 4, Math.PI / 2);

    // Bidones explosivos (peligro real): dispara desde lejos
    w.explosiveBarrel(-2, 6);
    w.explosiveBarrel(12, -8);
    w.explosiveBarrel(-14, 16);
    w.explosiveBarrel(22, 4);

    // Fuegos y humo ambiental
    w.fireBarrel(-9, 8);
    w.fireBarrel(16, -16);
    w.fireBarrel(24, 24);

    // Escombros pequeños y barriles
    for (const [x, z, c] of [
      [-26, -14, C.rust], [26, 2, C.olive], [-18, 26, C.blue], [6, -26, C.rust],
    ]) w.barrel(x, z, c);
    for (const [x, z] of [[-26, 12], [26, 16], [0, -14]]) w.hedgehog(x, z);

    w.crate(-9, 0, 0, 1.1, 0.3);
    w.crate(-7.8, 0, 0, 1.0, -0.1);
    w.crate(6, 0, 14, 1.0, 0.2);
  },

  dispose(w) {
    w.releaseOwned();
  },
};
