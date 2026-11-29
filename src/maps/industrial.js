// =============================================================
//  Mapa: COMPLEJO INDUSTRIAL / BÚNKER NOCTURNO
//  Pasillos estrechos entre tuberías y contenedores, focos de
//  emergencia rojos y muy poca luz natural. Claustrofóbico.
//  Elemento propio: bidones explosivos en pasillos y pórticos que
//  obligan a pelear en embudos.
// =============================================================

export default {
  id: 'industrial',
  nombre: 'BÚNKER INDUSTRIAL',
  name: 'BÚNKER INDUSTRIAL',
  subtitulo: 'Pasillos de acero y luces de emergencia',
  subtitle: 'Pasillos de acero y luces de emergencia',
  descripcion: 'Un complejo industrial subterráneo. Pasillos estrechos, tuberías a media altura y focos de emergencia rojos. Los pórticos y bidones convierten cada esquina en una emboscada.',
  accent: '#ff5a3a',
  thumb: 'linear-gradient(160deg, #0b1014 0%, #3b2020 55%, #14181c 100%)',
  unlockLevel: 4,
  ground: 'industrial',
  wallColor: 0x5a6068,
  fogColor: 0x171b20,
  fogDensity: 0.03,
  sunDir: [0.22, 0.34, -0.91],
  lighting: {
    sunColor: 0x8fa8c8,
    sunIntensity: 0.85,
    hemiSky: 0x2c3a4a,
    hemiGround: 0x0e1012,
    hemiIntensity: 0.5,
    floodColor: 0xff3a2a,
    floodIntensity: 78,
  },
  sky: {
    top: [0.01, 0.015, 0.025],
    mid: [0.05, 0.06, 0.09],
    low: [0.02, 0.02, 0.025],
    sunGlow: [0.55, 0.16, 0.10],
    cloudDark: [0.03, 0.035, 0.05],
    cloudLit: [0.12, 0.14, 0.18],
    starIntensity: 0.15,
    envTop: 0x0b1018,
    envMid: 0x222a32,
    envLow: 0x080a0c,
    envIntensity: 0.5,
  },
  enemyMix: { grunt: 1.1, rifleman: 1.0, elite: 1.2, heavy: 1.3 },
  ambience: { motes: 16, smoke: true, moteColor: 0x8a8f96, embers: true },

  spawns: {
    player: { x: 10, z: 24, yaw: Math.PI },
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
      { name: 'CEREZA LOCA', x: -30.5, z: -22, ry: Math.PI / 2, cost: 5, usesPerWave: 4, color: 0xff2bd6, odds: 'cheap' },
      { name: 'BALA DE ORO', x: -10, z: -30.5, ry: 0, cost: 12, usesPerWave: 3, color: 0xffc400, odds: 'standard' },
      { name: 'NEÓN 777', x: 30.5, z: 8, ry: -Math.PI / 2, cost: 20, usesPerWave: 2, color: 0x00f0ff, odds: 'premium' },
      { name: 'CALAVERA', x: 12, z: 30.5, ry: Math.PI, cost: 8, usesPerWave: 3, color: 0x7cff3a, odds: 'risky' },
      { name: 'GRAN JACKPOT', x: 24, z: 30.5, ry: Math.PI, cost: 40, usesPerWave: 1, color: 0xff3a3a, odds: 'highroller' },
      { id: 'slot_vip', name: 'DIAMANTE NEGRO', x: -30.5, z: 6, ry: Math.PI / 2, cost: 28, usesPerWave: 2, color: 0x9b5cff, odds: 'vip' },
      { id: 'slot_platinum', name: 'FORTUNA PLATINO', x: 30.5, z: -10, ry: -Math.PI / 2, cost: 50, usesPerWave: 2, color: 0x4df3ff, odds: 'platinum' },
    ],
    chests: [
      { id: 'paid_north', name: 'CAJA TÁCTICA NORTE', x: -14, z: -26, ry: 0.2, cost: 15, usesPerWave: 1, profile: 'tactical' },
      { id: 'paid_east', name: 'CAJA BLINDADA ESTE', x: 20, z: -12, ry: -0.6, cost: 28, usesPerWave: 1, profile: 'armored' },
      { id: 'paid_west', name: 'CÁMARA DE SUMINISTRO', x: -22, z: 14, ry: 1.1, cost: 45, usesPerWave: 1, profile: 'vault' },
    ],
  },

  build(w, C) {
    // Pasillos: contenedores alineados que dejan embudos estrechos
    w.container(-16, -12, 0, C.blue);
    w.container(-16, -12, 0.03, C.rust, 2.6);
    w.container(16, -12, 0, C.olive);
    w.container(16, 12, Math.PI / 2, C.blue);
    w.container(-16, 12, Math.PI / 2, C.rust);
    w.container(0, -24, Math.PI / 2, C.olive);
    w.container(0, 22, Math.PI / 2, C.blue);

    // Pórticos industriales
    w.gantryArch(0, -10);
    w.gantryArch(0, 10);

    // Tuberías elevadas que cruzan los pasillos
    w.pipeRun(-24, -2, Math.PI / 2, 12, 2.9, 0x8a4a2a);
    w.pipeRun(24, 2, Math.PI / 2, 12, 3.1, 0x4a5a6a);
    w.pipeRun(-8, -18, 0, 10, 2.6, 0x6a6a3a);
    w.pipeRun(8, 18, 0, 10, 2.8, 0x8a4a2a);

    // Luces de emergencia rojas / ámbar
    w.streetLamp(-8, 2, 0xff3a2a, 4.2);
    w.streetLamp(8, -2, 0xff3a2a, 4.2);
    w.streetLamp(-22, -20, 0xff8a2a, 4.6);
    w.streetLamp(22, 20, 0xff8a2a, 4.6);

    w.truck(-22, 22, Math.PI / 2 - 0.1);
    w.watchtower(-27.5, -27.5);
    w.watchtower(27.5, 27.5);

    // Cobertura baja
    w.sandbags(-4, 6, 5, Math.PI / 2);
    w.sandbags(4, -6, 5, Math.PI / 2);
    w.sandbags(0, -14, 4, 0);
    w.jersey(-12, 0, 0.2);
    w.jersey(12, 0, -0.2);
    w.jersey(0, 14, Math.PI / 2);

    // Bidones explosivos en los embudos
    w.explosiveBarrel(-6, -4);
    w.explosiveBarrel(6, 4);
    w.explosiveBarrel(0, -16);
    w.explosiveBarrel(-18, 8);

    for (const [x, z] of [[-26, -14], [26, 14], [-4, 26], [6, -26]]) w.hedgehog(x, z);
    for (const [x, z, c] of [
      [-24, 16, C.blue], [-23.2, 16.8, C.rust],
      [24, -16, C.olive], [23.2, -16.8, C.blue],
      [10, -14, C.rust], [-10, 14, C.olive],
    ]) w.barrel(x, z, c);
    w.fireBarrel(12, 16);
    w.fireBarrel(-12, -16);

    w.crate(-6, 0, -8, 1.1, 0.1);
    w.crate(-4.8, 0, -8, 1.0, -0.1);
    w.crate(6, 0, 8, 1.05, 0.3);
  },

  dispose(w) {
    w.releaseOwned();
  },
};
