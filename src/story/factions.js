// =============================================================
//  Facciones del Modo Historia (src/story/factions.js)
//  Cambia aquí el nombre, etiquetas y colores del uniforme de
//  la facción aliada ("us") o enemiga ("enemy") en un solo sitio.
// =============================================================

export const FACTIONS = {
  us: {
    id: 'us',
    name: 'Ejército de EE. UU.',
    shortName: 'EE. UU.',
    tag: 'BRAVO',
    colors: {
      uniform: 0x4b573b, // verde oliva táctico
      vest: 0x353d2a,
      helmet: 0x3e4733,
      accent: '#78c878',
    },
  },
  enemy: {
    id: 'enemy',
    name: 'Ejército Kazajo',
    shortName: 'KAZ',
    tag: 'HOSTIL',
    language: 'kk',
    colors: {
      uniform: 0x625a3e, // caqui / estepa
      vest: 0x423d2b,
      helmet: 0x4e4833,
      accent: '#e86a50',
    },
    // Gritos tácticos en su idioma con traducción entre corchetes para subtítulos
    shouts: [
      'Тоқта! Атыңдар! [¡Alto! ¡Fuego!]',
      'Үйді қоршаңдар! [¡Rodead la casa!]',
      'Ана жақта! Алға! [¡Por allí! ¡Adelante!]',
      'Есікті бұзыңдар! [¡Abrid la puerta!]',
      'Қайта оқтау! [¡Recargando!]',
      'Беріл! [¡Ríndete!]',
    ],
  },
};

export function getFaction(id = 'enemy') {
  return FACTIONS[id] ?? FACTIONS.enemy;
}

export function getEnemyFaction() {
  return FACTIONS.enemy;
}

/**
 * Devuelve una copia de la configuración de enemigo aplicando los colores
 * de la facción indicada (si no se especifica, usa la facción enemiga).
 */
export function applyFactionToEnemyConfig(baseCfg, factionId = 'enemy') {
  const faction = getFaction(factionId);
  return {
    ...baseCfg,
    uniform: faction.colors.uniform,
    vest: faction.colors.vest,
    helmet: faction.colors.helmet,
    factionId: faction.id,
    factionName: faction.name,
  };
}
