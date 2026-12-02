// =============================================================
//  Capítulo 1: TERRITORIO ENEMIGO — 4 Oleadas con Historia
//   1. La Casa (5 soldados AK-47)
//   2. El Rescate de Miller y la Persecución en vehículo
//   3. Defensa de la Mini Base I (preparación + asalto + vehículo ariete)
//   4. Defensa de la Mini Base II (resistir 90 s hasta el apoyo aéreo)
// =============================================================

export default {
  id: 'chapter01',
  number: 1,
  title: 'TERRITORIO ENEMIGO',
  missionName: 'La casa, el rescate y la base',
  subtitle: 'CAPÍTULO 1 · TERRITORIO ENEMIGO',
  description: 'Resiste en la casa, rescata al cabo Miller en coche huyendo por la aldea y defiende la mini base aliada hasta el apoyo aéreo.',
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
    //  OLEADA 1: LA CASA
    // =========================================================
    {
      id: 'wave_house',
      number: 1,
      kind: 'combat',
      name: 'OLEADA 1 · LA CASA',
      spawn: { x: -40.2, z: 27.4, yaw: 0.4 },
      objective: {
        id: 'obj_house',
        title: 'RESISTE EN LA CASA',
        detail: 'Recoge el botiquín de la mesa y elimina a los 5 soldados',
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
          text: 'Bien hecho, Bravo-2, qué alivio oírte. Tienes un respiro: recarga y recoge munición.',
          duration: 4.8,
        },
      ],
    },

    // =========================================================
    //  OLEADA 2: EL RESCATE DE MILLER Y LA PERSECUCIÓN
    // =========================================================
    {
      id: 'wave_rescue_chase',
      number: 2,
      kind: 'rescue_chase',
      name: 'OLEADA 2 · RESCATE Y PERSECUCIÓN',
      spawn: { x: -34, z: 16, yaw: Math.PI },
      millerPos: { x: -32, z: 6 },
      carPos: { x: -34, z: 11, yaw: 0.15 },
      baseGatePos: { x: 24, z: 44 },
      airstrikeTriggerX: -2,
      pursuers: ['jeep', 'technical', 'buggy'],
      objectiveFindMiller: {
        id: 'obj_miller',
        title: 'ENCUENTRA AL CABO MILLER',
        detail: 'Sigue la baliza y mantén [E] para recogerlo',
        type: 'reach',
        target: { x: -32, y: 1.0, z: 6 },
        radius: 3.0,
      },
      objectiveReachBase: {
        id: 'obj_base',
        title: 'CONDUCE HASTA LA MINI BASE ALIADA',
        detail: 'Esquiva a los perseguidores por la aldea hasta la puerta de la base',
        type: 'reach',
        target: { x: 24, y: 1.5, z: 44 },
        radius: 9.0,
      },
      openingDialogue: [
        {
          speaker: 'CAPITÁN (RADIO)',
          faction: 'us',
          radio: true,
          text: 'Detectamos la baliza del cabo Miller al norte de la casa. Ve a buscarlo antes de que vuelvan.',
          duration: 5.0,
        },
      ],
      millerComments: [
        { speaker: 'CABO MILLER', faction: 'us', text: '¡A la izquierda, entre las casas! ¡Corta por los patios!', duration: 3.6 },
        { speaker: 'CABO MILLER', faction: 'us', text: '¡Detrás de ti! ¡No sueltes el acelerador!', duration: 3.4 },
        { speaker: 'ÁGUILA-1 (RADIO)', faction: 'us', radio: true, text: 'Bravo-2, barremos la carretera detrás de vosotros. ¡Seguid hacia la base!', duration: 4.0 },
      ],
    },

    // =========================================================
    //  OLEADA 3: DEFENSA DE LA BASE I
    // =========================================================
    {
      id: 'wave_base_1',
      number: 3,
      kind: 'base_defense',
      name: 'OLEADA 3 · DEFENSA DE LA BASE I',
      spawn: { x: 23, z: 50, yaw: Math.PI },
      hasPrep: true,
      objective: {
        id: 'obj_defend_1',
        title: 'DEFIENDE LA MINI BASE',
        detail: 'Repón munición, atranca la puerta [E], usa el nido MG [E] y repele el ataque',
        type: 'eliminate',
        target: { x: 24, y: 1.5, z: 44 },
      },
      openingDialogue: [
        {
          speaker: 'SARGENTO VANCE',
          faction: 'us',
          text: 'Miller está a salvo. Preparaos: reponed munición en la caja, cerrad la puerta [E] o tomad la MG fija [E].',
          duration: 5.2,
        },
      ],
      ramVehicle: { kind: 'jeep', x: 8, z: 12, yaw: 0.4 },
      waves: [
        {
          delay: 1.0,
          enemies: [
            { type: 'story_soldier', x: 10, z: 24, inX: 0.5, inZ: 0.8 },
            { type: 'story_soldier', x: 36, z: 26, inX: -0.4, inZ: 0.9 },
            { type: 'story_soldier', x: 42, z: 44, inX: -1, inZ: 0.2 },
            { type: 'story_sniper', x: 14, z: 18, inX: 0.4, inZ: 0.9 },
          ],
          onStartDialogue: {
            speaker: 'VIGÍA ALIADO',
            faction: 'us',
            text: '¡Enemigos desde el norte y francotirador en las casas! ¡Un todoterreno viene hacia la puerta!',
            duration: 4.6,
          },
        },
      ],
      completionDialogue: [
        {
          speaker: 'CAPITÁN (RADIO)',
          faction: 'us',
          radio: true,
          text: 'Primer asalto rechazado. ¡Reorganizaos, detectamos blindados ligeros aproximándose!',
          duration: 4.6,
        },
      ],
    },

    // =========================================================
    //  OLEADA 4: DEFENSA DE LA BASE II (AGUANTAR 90 S)
    // =========================================================
    {
      id: 'wave_base_2',
      number: 4,
      kind: 'base_survival',
      name: 'OLEADA 4 · ASALTO FINAL (90 S)',
      spawn: { x: 23, z: 50, yaw: Math.PI },
      airSupportWait: 90,
      objective: {
        id: 'obj_defend_2',
        title: 'AGUANTA HASTA EL APOYO AÉREO',
        detail: 'Protege la puerta de la base durante la cuenta atrás',
        type: 'survive',
        target: { x: 24, y: 1.5, z: 44 },
      },
      openingDialogue: [
        {
          speaker: 'CAPITÁN (RADIO)',
          faction: 'us',
          radio: true,
          text: '¡Aguantad! El apoyo aéreo llegará en 90 segundos para barrer el perímetro.',
          duration: 5.0,
        },
      ],
      ramVehicle: { kind: 'technical', x: 12, z: 8, yaw: 0.3 },
      waves: [
        {
          delay: 2.0,
          enemies: [
            { type: 'story_grenadier', x: 14, z: 24, inX: 0.4, inZ: 0.9 },
            { type: 'story_mg', x: 28, z: 22, inX: -0.2, inZ: 1 },
            { type: 'story_soldier', x: 40, z: 36, inX: -0.8, inZ: 0.5 },
            { type: 'story_soldier', x: 6, z: 38, inX: 0.9, inZ: 0.4 },
          ],
        },
        {
          delay: 32.0,
          enemies: [
            { type: 'story_grenadier', x: 20, z: 20, inX: 0.2, inZ: 1 },
            { type: 'story_soldier', x: 36, z: 28, inX: -0.5, inZ: 0.8 },
            { type: 'story_mg', x: 10, z: 34, inX: 0.8, inZ: 0.5 },
          ],
          onStartDialogue: {
            speaker: 'SARGENTO VANCE',
            faction: 'us',
            text: '¡Segunda oleada sobre la puerta! ¡No dejéis que la derriben!',
            duration: 4.0,
          },
        },
      ],
      endingDialogue: [
        {
          speaker: 'ÁGUILA-1 (RADIO)',
          faction: 'us',
          radio: true,
          text: '¡Apoyo aéreo sobre el objetivo! ¡Perímetro despejado, extracción en tierra!',
          duration: 4.8,
        },
        {
          speaker: 'CAPITÁN (RADIO)',
          faction: 'us',
          radio: true,
          text: 'Buen trabajo, Bravo-2. Ahora toca ir a por el puesto antiaéreo al noreste. Continuará...',
          duration: 5.0,
        },
      ],
    },
  ],
};
