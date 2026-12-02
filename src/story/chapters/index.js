// =============================================================
//  Registro de capítulos del Modo Historia (src/story/chapters/index.js)
//  Para añadir un capítulo nuevo: crea chapter02.js e impórtalo aquí.
// =============================================================

import chapter01 from './chapter01.js';
import chapter02 from './chapter02.js';

const CHAPTERS = [
  chapter01,
  chapter02,
  {
    id: 'chapter03',
    number: 3,
    title: 'EL PUESTO ANTIAÉREO',
    missionName: 'Batería Noreste',
    subtitle: 'CAPÍTULO 3 · PRÓXIMAMENTE',
    description: 'Asalta el puesto de defensa antiaérea que derribó al Equipo Bravo en la estepa.',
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
