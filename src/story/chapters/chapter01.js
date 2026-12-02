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
      baseGatePos: { x: 92, z: 84 },
      airstrikeTriggerX: -2,
      pursuers: ['jeep', 'technical', 'buggy'],
      chaseWaypoints: [
        { id: 'cwp1', title: 'ENTRADA DE LA ALDEA', detail: 'Toma el camino hacia el cruce oeste', type: 'reach', target: { x: -18, y: 1.5, z: -4 }, radius: 9 },
        { id: 'cwp2', title: 'BLOQUES SOVIÉTICOS', detail: 'Rodea los bloques por el norte', type: 'reach', target: { x: -18, y: 1.5, z: -50 }, radius: 10 },
        { id: 'cwp3', title: 'CAMPAMENTO ESTE (CHECKPOINT)', detail: 'Cruza la aldea hacia el campamento', type: 'reach', target: { x: 46, y: 1.5, z: -48 }, radius: 11, checkpoint: true },
        { id: 'cwp4', title: 'PUENTE DEL CANAL', detail: 'Cruza el canal seco por el puente', type: 'reach', target: { x: 64, y: 1.5, z: -4 }, radius: 9 },
        { id: 'cwp5', title: 'COLINAS DE LA ESTEPA (CHECKPOINT)', detail: 'Atraviesa las colinas hacia el oeste', type: 'reach', target: { x: 88, y: 1.5, z: 42 }, radius: 12, checkpoint: true },
        { id: 'cwp6', title: 'CAMINO SUR', detail: 'Rodea las trincheras y gira hacia la base', type: 'reach', target: { x: 24, y: 1.5, z: 72 }, radius: 12 },
        { id: 'cwp7', title: 'MINI BASE ALIADA', detail: 'Entra por la puerta principal', type: 'reach', target: { x: 92, y: 1.5, z: 84 }, radius: 10 },
      ],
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
      spawn: { x: 91, z: 90, yaw: Math.PI },
      hasPrep: true,
      objective: {
        id: 'obj_defend_1',
        title: 'DEFIENDE LA MINI BASE',
        detail: 'Repón munición, atranca la puerta [E], usa el nido MG [E] y repele el ataque',
        type: 'eliminate',
        target: { x: 92, y: 1.5, z: 84 },
      },
      openingDialogue: [
        {
          speaker: 'SARGENTO VANCE',
          faction: 'us',
          text: 'Miller está a salvo. Preparaos: reponed munición en la caja, cerrad la puerta [E] o tomad la MG fija [E].',
          duration: 5.2,
        },
      ],
      ramVehicle: { kind: 'jeep', x: 74, z: 48, yaw: 0.4 },
      waves: [
        {
          delay: 1.0,
          enemies: [
            { type: 'story_soldier', x: 78, z: 66, inX: 0.5, inZ: 0.8 },
            { type: 'story_soldier', x: 104, z: 66, inX: -0.4, inZ: 0.9 },
            { type: 'story_soldier', x: 110, z: 84, inX: -1, inZ: 0.2 },
            { type: 'story_sniper', x: 80, z: 54, inX: 0.4, inZ: 0.9 },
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
      spawn: { x: 91, z: 90, yaw: Math.PI },
      airSupportWait: 90,
      objective: {
        id: 'obj_defend_2',
        title: 'AGUANTA HASTA EL APOYO AÉREO',
        detail: 'Protege la puerta de la base durante la cuenta atrás',
        type: 'survive',
        target: { x: 92, y: 1.5, z: 84 },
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
      ramVehicle: { kind: 'technical', x: 76, z: 44, yaw: 0.3 },
      waves: [
        {
          delay: 2.0,
          enemies: [
            { type: 'story_grenadier', x: 80, z: 62, inX: 0.4, inZ: 0.9 },
            { type: 'story_mg', x: 96, z: 60, inX: -0.2, inZ: 1 },
            { type: 'story_soldier', x: 108, z: 76, inX: -0.8, inZ: 0.5 },
            { type: 'story_soldier', x: 74, z: 78, inX: 0.9, inZ: 0.4 },
          ],
        },
        {
          delay: 32.0,
          enemies: [
            { type: 'story_grenadier', x: 88, z: 58, inX: 0.2, inZ: 1 },
            { type: 'story_soldier', x: 104, z: 68, inX: -0.5, inZ: 0.8 },
            { type: 'story_mg', x: 78, z: 74, inX: 0.8, inZ: 0.5 },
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
          text: '¡Apoyo aéreo sobre el objetivo! ¡Perímetro despejado!',
          duration: 4.0,
        },
        {
          speaker: 'CAPITÁN (RADIO)',
          faction: 'us',
          radio: true,
          text: 'Reunión en la tienda de mando. El puesto antiaéreo impide la extracción.',
          duration: 4.5,
        },
      ],
    },

    // =========================================================
    //  FASE 5: EL BRIEFING Y LA NOCHE
    // =========================================================
    {
      id: 'wave_briefing',
      number: 5,
      kind: 'briefing',
      name: 'FASE 5 · EL BRIEFING Y LA NOCHE',
      spawn: { x: 87, z: 93, yaw: 0.5 },
      objective: {
        id: 'obj_briefing',
        title: 'PREPÁRATE Y SAL HACIA EL NORTE',
        detail: 'Usa la caja de equipo [E], habla con tus compañeros [E] y sal por la puerta [E]',
        type: 'reach',
        target: { x: 92, y: 1.5, z: 80 },
        radius: 4.0,
      },
      briefingDialogue: [
        { speaker: 'CAPITÁN', faction: 'us', text: 'El puesto antiaéreo al noreste sigue activo. Sin destruirlo antes del amanecer, el helicóptero no podrá bajar.', duration: 5.0 },
        { speaker: 'CABO MILLER', faction: 'us', text: 'Mi pierna aguanta... os cubriré desde aquí cuando lancéis el asalto.', duration: 4.2 },
        { speaker: 'ÁGUILA-1 (PILOTO)', faction: 'us', text: 'Tenéis ventaja de noche. Coge un silenciador y muévete entre sombras.', duration: 4.4 },
      ],
      alliesDialogue: [
        { id: 'talk_cap', name: 'CAPITÁN', x: 86, z: 94, text: 'CAPITÁN: El puesto antiaéreo tiene reflectores y patrullas. Destruye su antena si puedes.' },
        { id: 'talk_mil', name: 'CABO MILLER', x: 88, z: 94, text: 'MILLER: Gracias por sacarme de aquella casa, Bravo-2. No te confíes ahí fuera.' },
        { id: 'talk_pil', name: 'ÁGUILA-1', x: 87, z: 95.5, text: 'PILOTO: En cuanto marques el objetivo con el láser, entraré rasante.' },
      ],
    },

    // =========================================================
    //  FASE 6: INFILTRACIÓN NOCTURNA
    // =========================================================
    {
      id: 'wave_stealth',
      number: 6,
      kind: 'stealth',
      name: 'FASE 6 · INFILTRACIÓN NOCTURNA',
      spawn: { x: 86, z: 68, yaw: 0.4 },
      objective: {
        id: 'obj_stealth',
        title: 'INFÍLTRATE HASTA LA COLINA DEL PUESTO AA',
        detail: 'Sigilo opcional ([E] por la espalda · [N] visión nocturna) · Sabotea la antena [E]',
        type: 'reach',
        target: { x: 42, y: 1.5, z: -42 },
        radius: 6.5,
      },
      antennaPos: { x: 54, z: -48 },
      patrols: [
        { type: 'story_soldier', a: { x: 74, z: 32 }, b: { x: 64, z: 16 } },
        { type: 'story_soldier', a: { x: 62, z: -12 }, b: { x: 48, z: -20 } },
        { type: 'story_soldier', a: { x: 52, z: -38 }, b: { x: 40, z: -34 } },
      ],
      reinforcements: [
        { type: 'story_soldier', x: 48, z: -44 },
        { type: 'story_soldier', x: 56, z: -36 },
        { type: 'story_grenadier', x: 44, z: -50 },
      ],
      openingDialogue: [
        { speaker: 'CAPITÁN (RADIO)', faction: 'us', radio: true, text: 'Noche cerrada. Avanza al norte, evita los reflectores y sabotea la antena si puedes.', duration: 5.0 },
      ],
    },

    // =========================================================
    //  FASE 7: EL ASALTO AL PUESTO ANTIAÉREO
    // =========================================================
    {
      id: 'wave_aa_assault',
      number: 7,
      kind: 'aa_assault',
      name: 'FASE 7 · ASALTO AL PUESTO AA',
      spawn: { x: 42, z: -42, yaw: -0.7 },
      unlockDesignator: true,
      aaPos: { x: 58, z: -58 },
      miniboss: { type: 'commander', x: 54, z: -52, vehicle: { kind: 'technical', x: 50, z: -56, yaw: 0.4 } },
      objective: {
        id: 'obj_aa_clear',
        title: 'ELIMINA AL COMANDANTE Y DEFENSORES DEL PUESTO AA',
        detail: 'Usa [T] para pedir ataques aéreos contra el blindado y las defensas',
        type: 'eliminate',
        target: { x: 58, y: 1.5, z: -58 },
      },
      objectivePlant: {
        id: 'obj_aa_plant',
        title: 'COLOCA EXPLOSIVOS EN EL CAÑÓN ANTIAÉREO',
        detail: 'Acércate al cañón AA y pulsa [E]',
        type: 'reach',
        target: { x: 58, y: 1.5, z: -58 },
        radius: 4.5,
      },
      enemies: [
        { type: 'story_mg', x: 56, z: -54 },
        { type: 'story_soldier', x: 50, z: -46 },
        { type: 'story_sniper', x: 48, z: -64 },
        { type: 'story_grenadier', x: 62, z: -50 },
      ],
      openingDialogue: [
        { speaker: 'BRAVO-2 (RADIO)', faction: 'us', radio: true, text: 'Tengo visual sobre el puesto antiaéreo y un vehículo blindado del comandante.', duration: 4.6 },
        { speaker: 'ÁGUILA-1 (RADIO)', faction: 'us', radio: true, text: 'Designador [T] listo. Marca el puesto y acabemos con esto.', duration: 4.0 },
      ],
    },

    // =========================================================
    //  FASE 8: LA EXTRACCIÓN
    // =========================================================
    {
      id: 'wave_extraction',
      number: 8,
      kind: 'extraction',
      name: 'FASE 8 · LA EXTRACCIÓN',
      spawn: { x: 4, z: -4, yaw: 0.2 },
      lzPos: { x: 0, z: -4 },
      objective: {
        id: 'obj_extract',
        title: 'DEFIENDE LA ZONA DE EXTRACCIÓN',
        detail: 'Esquiva los morteros enemigos y aguanta hasta que aterrice el helicóptero',
        type: 'survive',
        target: { x: 0, y: 1.5, z: -4 },
      },
      waves: [
        {
          delay: 3.0,
          enemies: [
            { type: 'story_soldier', x: -18, z: -18 },
            { type: 'story_soldier', x: 18, z: -18 },
            { type: 'story_grenadier', x: -14, z: 12 },
          ],
        },
        {
          delay: 35.0,
          enemies: [
            { type: 'story_mg', x: 16, z: 14 },
            { type: 'story_soldier', x: -20, z: 6 },
            { type: 'story_grenadier', x: 22, z: -12 },
          ],
        },
        {
          delay: 75.0,
          enemies: [
            { type: 'story_mg', x: -16, z: -20 },
            { type: 'story_sniper', x: 26, z: -30 },
            { type: 'story_soldier', x: 14, z: 18 },
          ],
        },
      ],
      openingDialogue: [
        { speaker: 'PILOTO EXTRACCIÓN (RADIO)', faction: 'us', radio: true, text: 'Bravo-2, puesto AA neutralizado. Helicóptero en camino a la plaza central.', duration: 4.8 },
        { speaker: 'CABO MILLER (RADIO)', faction: 'us', radio: true, text: '¡Aguanta en la zona de aterrizaje! Te cubrimos con fuego de apoyo.', duration: 4.2 },
      ],
      epilogueDialogue: [
        { speaker: 'CAPITÁN (RADIO)', faction: 'us', radio: true, text: 'Todos a bordo. Despegamos sobre la estepa...', duration: 4.0 },
        { speaker: 'CAPITÁN (RADIO)', faction: 'us', radio: true, text: 'Esto solo ha sido el principio, Bravo-2. La aldea guarda respuestas que aún debemos descubrir.', duration: 5.2 },
      ],
    },
  ],
};
