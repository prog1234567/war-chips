// =============================================================
//  Capítulo 1: TERRITORIO ENEMIGO — Campaña de 4 Tramos
//  Cada tramo tiene su propio bloque de datos: punto de control,
//  objetivos, diálogos por radio, enemigos, recursos y eventos aéreos.
// =============================================================

export default {
  id: 'chapter01',
  number: 1,
  title: 'TERRITORIO ENEMIGO',
  missionName: 'De la casa a las trincheras',
  subtitle: 'CAPÍTULO 1 · TERRITORIO ENEMIGO',
  description: 'Avanza por la estepa kazaja en 4 tramos: resiste en la casa, cruza el camino, toma la aldea y asalta las trincheras con apoyo aéreo.',
  status: 'available',
  mapId: 'steppe_village',
  hasTrailer: true,
  enemyFaction: 'enemy',
  allyFaction: 'us',

  rules: {
    allowCasino: false,
    startWeapon: 'rifle',
    allowAmmoDrops: true,
    hasInitialMedkitOnTable: true,
    hasBarricadeDoors: true,
  },

  stages: [
    // =========================================================
    //  TRAMO 1: LA CASA
    // =========================================================
    {
      id: 'stage_house',
      number: 1,
      name: 'TRAMO 1 · LA CASA',
      spawn: { x: -40.2, z: 27.4, yaw: 0.4 },
      objective: {
        id: 'obj_house',
        title: 'RESISTE EN LA CASA',
        detail: 'Recoge el botiquín de la mesa y elimina a los 5 atacantes',
        type: 'eliminate',
        target: { x: -36, y: 1.5, z: 24 },
      },
      openingDialogue: [
        {
          speaker: 'CAPITÁN (RADIO)',
          faction: 'us',
          radio: true,
          text: 'Bravo-2, ¿me recibes? Estás solo. Atrinchérate y aguanta hasta que lleguemos.',
          duration: 5.2,
        },
      ],
      waves: [
        {
          delay: 6.0,
          enemies: [
            { type: 'story_soldier', x: -60, z: 32, inX: 1, inZ: -0.2 },
            { type: 'story_soldier', x: -56, z: 6, inX: 1, inZ: 0.4 },
          ],
          onStartDialogue: {
            speaker: 'CAPITÁN (RADIO)',
            faction: 'us',
            radio: true,
            text: 'Patrulla enemiga acercándose desde el oeste. ¡Usa las puertas y cúbrete!',
            duration: 4.5,
          },
        },
        {
          delay: 3.5,
          enemies: [
            { type: 'story_soldier', x: -18, z: 8, inX: -0.8, inZ: 0.6 },
            { type: 'story_soldier', x: -16, z: 40, inX: -0.8, inZ: -0.6 },
            { type: 'story_soldier', x: -34, z: 54, inX: 0, inZ: -1 },
          ],
          onStartDialogue: {
            speaker: 'CAPITÁN (RADIO)',
            faction: 'us',
            radio: true,
            text: 'Segundo grupo flanqueando la casa. ¡Aguanta, Bravo-2!',
            duration: 4.2,
          },
        },
      ],
      completionDialogue: [
        {
          speaker: 'CAPITÁN (RADIO)',
          faction: 'us',
          radio: true,
          text: 'Buen trabajo. Enviamos apoyo aéreo ligero. Sal hacia el camino y avanza hasta la aldea.',
          duration: 5.0,
        },
      ],
    },

    // =========================================================
    //  TRAMO 2: EL CAMINO
    // =========================================================
    {
      id: 'stage_road',
      number: 2,
      name: 'TRAMO 2 · EL CAMINO',
      spawn: { x: -34, z: 12, yaw: 0 },
      objective: {
        id: 'obj_road',
        title: 'CRUZA EL CAMINO HACIA LA ALDEA',
        detail: 'Usa los muros y vehículos como cobertura hasta llegar a la entrada oeste',
        type: 'reach',
        target: { x: -18, y: 1.5, z: -4 },
        radius: 5.5,
      },
      openingDialogue: [
        {
          speaker: 'ÁGUILA-1 (PILOTO)',
          faction: 'us',
          radio: true,
          text: 'Bravo-2, aquí Águila-1 en vuelo bajo. Te abrimos paso sobre la estepa.',
          duration: 4.6,
        },
      ],
      onEnterFlyby: { formation: true },
      pickups: [
        { kind: 'medkit', x: -30, y: 0.2, z: -2 },
        { kind: 'ammo', x: -24, y: 0.2, z: -9, amount: 24 },
      ],
      storyProps: [
        {
          id: 'wounded_ally',
          kind: 'ally',
          x: -34, z: 2,
          dialogue: {
            speaker: 'CABO MILLER (HERIDO)',
            faction: 'us',
            text: 'Sigue hacia la aldea, Bravo-2... Han montado nidos de ametralladora en las casas.',
            duration: 5.0,
          },
        },
        {
          id: 'intel_map',
          kind: 'intel',
          x: -26, z: -6,
          dialogue: {
            speaker: 'BRAVO-2',
            faction: 'us',
            text: 'Mapa enemigo: marcan una batería antiaérea al noreste... La que nos derribó.',
            duration: 4.6,
          },
        },
      ],
      waves: [
        {
          delay: 1.5,
          enemies: [
            { type: 'story_soldier', x: -29, z: -4, inX: -1, inZ: 0 },
            { type: 'story_soldier', x: -20, z: -12, inX: -0.6, inZ: 0.8 },
            { type: 'story_grenadier', x: -15, z: -2, inX: -1, inZ: 0 },
            { type: 'story_soldier', x: -12, z: -14, inX: -1, inZ: 0.3 },
          ],
        },
      ],
      completionDialogue: [
        {
          speaker: 'BRAVO-1 (COMPAÑERO)',
          faction: 'us',
          radio: true,
          text: '¡Te vemos entrando en la aldea, Bravo-2! Cuidado con los tejados y el nido del norte.',
          duration: 4.8,
        },
      ],
    },

    // =========================================================
    //  TRAMO 3: LA ALDEA
    // =========================================================
    {
      id: 'stage_village',
      number: 3,
      name: 'TRAMO 3 · LA ALDEA',
      spawn: { x: -18, z: -4, yaw: -Math.PI / 2 },
      objective: {
        id: 'obj_village',
        title: 'TOMA LA ALDEA',
        detail: 'Despeja las casas, francotiradores en tejados y el nido de ametralladora',
        type: 'eliminate',
        target: { x: 8, y: 1.5, z: -8 },
      },
      openingDialogue: [
        {
          speaker: 'CAPITÁN (RADIO)',
          faction: 'us',
          radio: true,
          text: 'Asegura la plaza y las casas. Águila-1 está listo para bombardear el nido norte cuando te acerques.',
          duration: 5.0,
        },
      ],
      pickups: [
        { kind: 'ammo', x: -4, y: 0.2, z: -4, amount: 26 },
        { kind: 'medkit', x: 14, y: 0.2, z: -14 },
      ],
      triggerAirstrike: {
        triggerPos: { x: -2, z: -4 },
        radius: 10,
        targetId: 'village_north',
        dialogue: {
          speaker: 'ÁGUILA-1 (PILOTO)',
          faction: 'us',
          radio: true,
          text: '¡Objetivo fijado en el edificio norte! ¡Ponte a cubierto, bombas en camino!',
          duration: 4.2,
        },
      },
      waves: [
        {
          delay: 1.0,
          enemies: [
            { type: 'story_soldier', x: 2, z: -16, inX: -0.5, inZ: 0.8 },
            { type: 'story_soldier', x: 16, z: -16, inX: -1, inZ: 0.4 },
            { type: 'story_sniper', x: 26, z: -30, inX: -0.6, inZ: 0.8 },
            { type: 'story_grenadier', x: 14, z: 6, inX: -1, inZ: -0.3 },
            { type: 'story_mg', x: 10, z: -21, inX: -0.3, inZ: 1 },
          ],
        },
      ],
      completionDialogue: [
        {
          speaker: 'CAPITÁN (RADIO)',
          faction: 'us',
          radio: true,
          text: 'Aldea asegurada. Última línea enemiga en las trincheras del sur. Te autorizo el designador láser [T].',
          duration: 5.2,
        },
      ],
    },

    // =========================================================
    //  TRAMO 4: LAS TRINCHERAS
    // =========================================================
    {
      id: 'stage_trenches',
      number: 4,
      name: 'TRAMO 4 · LAS TRINCHERAS',
      spawn: { x: 0, z: 22, yaw: Math.PI },
      unlockDesignator: true,
      objective: {
        id: 'obj_trenches',
        title: 'ASALTA LAS TRINCHERAS',
        detail: 'Aprovecha la brecha aérea y usa [T] para pedir ataques aéreos',
        type: 'eliminate',
        target: { x: -2, y: 1.5, z: 42 },
      },
      openingDialogue: [
        {
          speaker: 'ÁGUILA-1 (PILOTO)',
          faction: 'us',
          radio: true,
          text: '¡Abriendo brecha en la trinchera sur! ¡Entra antes de que se reorganicen!',
          duration: 4.8,
        },
      ],
      onEnterAirstrike: 'trench_south',
      pickups: [
        { kind: 'ammo', x: 4, y: 0.2, z: 28, amount: 30 },
      ],
      waves: [
        {
          delay: 2.0,
          enemies: [
            { type: 'story_mg', x: -12, z: 45.5, inX: 0.3, inZ: -1 },
            { type: 'story_mg', x: 8, z: 44.5, inX: -0.3, inZ: -1 },
            { type: 'story_soldier', x: -5, z: 47, inX: 0, inZ: -1 },
            { type: 'story_grenadier', x: 14, z: 38, inX: -0.5, inZ: -1 },
            { type: 'story_soldier', x: 28, z: 26, inX: -1, inZ: 0.3 },
          ],
        },
      ],
      endingDialogue: [
        {
          speaker: 'CAPITÁN (RADIO)',
          faction: 'us',
          radio: true,
          text: '¡Trincheras limpias! Equipo de extracción en tierra. Sube al helicóptero, Bravo-2.',
          duration: 4.8,
        },
        {
          speaker: 'BRAVO-1 (COMPAÑERO)',
          faction: 'us',
          radio: true,
          text: 'El puesto antiaéreo al noreste sigue activo... En el próximo asalto vamos a por él.',
          duration: 5.0,
        },
      ],
    },
  ],
};
