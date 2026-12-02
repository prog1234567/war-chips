// =============================================================
//  Capítulo 2: CONTRAATAQUE EN LA ALDEA (Bloqueado · Próximamente)
//  Reutiliza los tramos de avance por el camino, la aldea y las trincheras.
// =============================================================

export default {
  id: 'chapter02',
  number: 2,
  title: 'CONTRAATAQUE EN LA ALDEA',
  missionName: 'Camino al puesto antiaéreo',
  subtitle: 'CAPÍTULO 2 · PRÓXIMAMENTE',
  description: 'Avanza por el camino de la estepa, toma la aldea casa por casa y asalta las trincheras camino del puesto antiaéreo.',
  status: 'locked',
  badge: 'PRÓXIMAMENTE',
  mapId: 'steppe_village',
  hasTrailer: false,
  enemyFaction: 'enemy',
  allyFaction: 'us',

  stages: [
    {
      id: 'ch2_road',
      number: 1,
      name: 'TRAMO 1 · EL CAMINO',
      spawn: { x: -34, z: 12, yaw: 0 },
      objective: { id: 'obj_road', title: 'CRUZA EL CAMINO HACIA LA ALDEA', type: 'reach', target: { x: -18, y: 1.5, z: -4 }, radius: 5.5 },
      waves: [
        {
          delay: 1.5,
          enemies: [
            { type: 'story_soldier', x: -29, z: -4, inX: -1, inZ: 0 },
            { type: 'story_soldier', x: -20, z: -12, inX: -0.6, inZ: 0.8 },
            { type: 'story_grenadier', x: -15, z: -2, inX: -1, inZ: 0 },
          ],
        },
      ],
    },
    {
      id: 'ch2_village',
      number: 2,
      name: 'TRAMO 2 · LA ALDEA',
      spawn: { x: -18, z: -4, yaw: -Math.PI / 2 },
      objective: { id: 'obj_village', title: 'TOMA LA ALDEA', type: 'eliminate', target: { x: 8, y: 1.5, z: -8 } },
      waves: [
        {
          delay: 1.0,
          enemies: [
            { type: 'story_soldier', x: 2, z: -16, inX: -0.5, inZ: 0.8 },
            { type: 'story_sniper', x: 26, z: -30, inX: -0.6, inZ: 0.8 },
            { type: 'story_grenadier', x: 14, z: 6, inX: -1, inZ: -0.3 },
            { type: 'story_mg', x: 10, z: -21, inX: -0.3, inZ: 1 },
          ],
        },
      ],
    },
    {
      id: 'ch2_trenches',
      number: 3,
      name: 'TRAMO 3 · LAS TRINCHERAS',
      spawn: { x: 0, z: 22, yaw: Math.PI },
      unlockDesignator: true,
      objective: { id: 'obj_trenches', title: 'ASALTA LAS TRINCHERAS', type: 'eliminate', target: { x: -2, y: 1.5, z: 42 } },
      waves: [
        {
          delay: 2.0,
          enemies: [
            { type: 'story_mg', x: -12, z: 45.5, inX: 0.3, inZ: -1 },
            { type: 'story_mg', x: 8, z: 44.5, inX: -0.3, inZ: -1 },
            { type: 'story_soldier', x: -5, z: 47, inX: 0, inZ: -1 },
            { type: 'story_grenadier', x: 14, z: 38, inX: -0.5, inZ: -1 },
          ],
        },
      ],
    },
  ],
};
