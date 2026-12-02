// =============================================================
//  Registro de capítulos del Modo Historia (src/story/chapters/index.js)
//  Para añadir un capítulo nuevo: crea chapter02.js e impórtalo aquí.
// =============================================================

import chapter01 from './chapter01.js';

const CHAPTERS = [
  chapter01,
  {
    id: 'chapter02',
    number: 2,
    title: 'EXTRACCIÓN FALLIDA',
    missionName: 'La carretera',
    subtitle: 'CAPÍTULO 2 · PRÓXIMAMENTE',
    description: 'Ábrete paso entre el convoy enemigo hacia el punto de extracción al norte de la estepa.',
    status: 'locked',
    badge: 'PRÓXIMAMENTE',
  },
  {
    id: 'chapter03',
    number: 3,
    title: 'EL BÚNKER',
    missionName: 'Instalación 7',
    subtitle: 'CAPÍTULO 3 · PRÓXIMAMENTE',
    description: 'Descubre qué oculta la base subterránea bajo la estepa kazaja.',
    status: 'locked',
    badge: 'PRÓXIMAMENTE',
  },
];

const byId = new Map(CHAPTERS.map((c) => [c.id, c]));

export function listChapters() {
  return CHAPTERS;
}

export function getChapter(id) {
  return byId.get(id) ?? CHAPTERS[0];
}
