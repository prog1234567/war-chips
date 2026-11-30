// =============================================================
//  CONFIG.gadgets — equipamiento táctico con tecla propia y cooldown
//  (forma parte de CONFIG). kind decide el comportamiento en gadgets.js:
//   'grenade'  → se lanza con arco y rebota; effect = 'frag' | 'smoke' | 'stun'
//   'medkit'   → estación de curación desplegable
//   'barrier'  → escudo desplegable (bloquea balas enemigas, no las tuyas)
//   'turret'   → torreta portátil automática
//   'mine'     → mina de proximidad
// =============================================================

export const GADGETS = {
  throwSpeed: 17,             // velocidad de lanzamiento de granadas
  throwUp: 3.2,               // impulso vertical extra
  deployDistance: 1.7,        // a cuántos metros delante se coloca un desplegable
  types: {
    frag: {
      name: 'Granada de fragmentación', short: 'FRAG', icon: '💣', key: 'KeyG', kind: 'grenade', effect: 'frag',
      cooldown: 9, fuse: 1.8, bounce: 0.35, radius: 5.2, damage: 150, selfDamage: 0.35,
    },
    smoke: {
      name: 'Granada de humo', short: 'HUMO', icon: '🌫️', key: 'KeyT', kind: 'grenade', effect: 'smoke',
      cooldown: 16, fuse: 1.2, bounce: 0.3, radius: 5.5, duration: 9, // los enemigos no ven a través
    },
    stun: {
      name: 'Granada aturdidora', short: 'ATURD.', icon: '⚡', key: 'KeyB', kind: 'grenade', effect: 'stun',
      cooldown: 13, fuse: 1.3, bounce: 0.35, radius: 7, stunTime: 3.2, damage: 15,
    },
    medkit: {
      name: 'Botiquín desplegable', short: 'BOTIQ.', icon: '✚', key: 'KeyH', kind: 'medkit',
      cooldown: 28, duration: 7, radius: 3.2, healPerSecond: 11, maxActive: 1,
    },
    barrier: {
      name: 'Escudo desplegable', short: 'ESCUDO', icon: '🛡️', key: 'KeyZ', kind: 'barrier',
      cooldown: 24, duration: 12, width: 3.2, height: 2.1, maxActive: 1,
    },
    turret: {
      name: 'Torreta portátil', short: 'TORRETA', icon: '🔫', key: 'KeyX', kind: 'turret',
      cooldown: 40, duration: 20, range: 24, fireRate: 7, damage: 11, turnSpeed: 7, maxActive: 1,
    },
    mine: {
      name: 'Mina de proximidad', short: 'MINA', icon: '⭘', key: 'KeyV', kind: 'mine',
      cooldown: 7, armTime: 1.0, triggerRadius: 1.8, radius: 4.6, damage: 230, maxActive: 3, life: 90,
    },
  },
};
