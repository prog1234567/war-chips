// =============================================================
//  Capítulo 1: TERRITORIO ENEMIGO — Misión "La casa"
//  Archivo de datos puro para poder añadir capítulos nuevos
//  sin tocar el núcleo del juego.
// =============================================================

export default {
  id: 'chapter01',
  number: 1,
  title: 'TERRITORIO ENEMIGO',
  missionName: 'La casa',
  subtitle: 'CAPÍTULO 1 · LA CASA',
  description: 'Tras el derribo del helicóptero en la estepa kazaja, despiertas herido dentro de una casa aislada en las afueras de la aldea. Atrinchérate y sobrevive hasta la extracción.',
  status: 'available',
  mapId: 'steppe_village',
  hasTrailer: true,
  enemyFaction: 'enemy',
  allyFaction: 'us',

  // Reglas de supervivencia de la misión (balance en CONFIG.story.chapter01)
  rules: {
    allowCasino: false,      // sin tragaperras, ruleta ni cofres
    startWeapon: 'rifle',    // solo su fusil de asalto
    allowWeaponPickups: false,
    allowAmmoDrops: true,    // munición escasa que sueltan los caídos
    hasInitialMedkitOnTable: true,
    hasBarricadeDoors: true,
  },

  // Diálogo de apertura por radio al despertar
  openingDialogue: [
    {
      speaker: 'CAPITÁN (RADIO)',
      faction: 'us',
      radio: true,
      text: 'Bravo-2, ¿me recibes? Estás solo. Atrinchérate y aguanta hasta que lleguemos.',
      duration: 5.5,
    },
  ],

  // Oleadas pequeñas de 2 y 3 soldados (total 5)
  waves: [
    {
      delay: 6.5, // tiempo tras despertar antes de la primera oleada
      enemies: [
        { type: 'story_soldier', spawnIndex: 0 },
        { type: 'story_soldier', spawnIndex: 1 },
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
      delay: 4.0, // pausa breve tras limpiar la primera oleada
      enemies: [
        { type: 'story_soldier', spawnIndex: 2 },
        { type: 'story_soldier', spawnIndex: 3 },
        { type: 'story_soldier', spawnIndex: 4 },
      ],
      airstrikeTarget: 'trench_south', // bombardeo guiado en el guion sobre la trinchera sur
      onStartDialogue: {
        speaker: 'CAPITÁN (RADIO)',
        faction: 'us',
        radio: true,
        text: 'Segundo grupo en camino. Flanquean por detrás de la casa. ¡Aguanta, Bravo-2!',
        duration: 4.8,
      },
    },
  ],

  // Diálogo de cierre al eliminar a los 5 enemigos
  endingDialogue: [
    {
      speaker: 'CAPITÁN (RADIO)',
      faction: 'us',
      radio: true,
      text: '¡Atención Bravo-2! Detectamos más vehículos enemigos dirigiéndose a tu posición.',
      duration: 4.5,
    },
    {
      speaker: 'CAPITÁN (RADIO)',
      faction: 'us',
      radio: true,
      text: 'Pájaro de extracción en camino. Mantente con vida. ¡Vamos a sacarte de ahí!',
      duration: 4.5,
    },
  ],

  // Tutorial contextual ligero
  tutorialHints: [
    { id: 'medkit_pickup', text: 'Recoge el botiquín de la mesa [E]', condition: 'nearMedkit' },
    { id: 'door', text: 'Cierra o atranca la puerta [E]', condition: 'nearDoor' },
    { id: 'medkit_use', text: 'Pulsa [H] para usar el botiquín (tarda unos segundos)', condition: 'hasMedkitAndHurt' },
    { id: 'aim_reload', text: 'Clic der. apuntar · [R] recargar · [C] agacharse · [Q] dash', condition: 'combat' },
  ],
};
