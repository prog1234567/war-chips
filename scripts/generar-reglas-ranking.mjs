// =============================================================
//  Genera supabase/functions/_shared/reglas.ts a partir del código
//  del juego (modos jugables, IDs de mapas, ritmo de oleadas y
//  fórmula de puntuación) para que la Edge Function valide con los
//  mismos números que usa el juego.
//
//  Uso:  npm run ranking:reglas
//  Vuelve a ejecutarlo (y a desplegar la función) cuando cambies
//  mapas, modos, CONFIG.waves o CONFIG.modes.*.score.
// =============================================================

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const { CONFIG } = await import('../src/config.js');
const { MAPS } = await import('../src/maps.js');
const { listModes } = await import('../src/modes.js');

const W = CONFIG.waves;
const modos = listModes().filter((m) => m.status === 'available' && m.onlineRanking !== false).map((m) => m.id);

// Fórmula de puntuación de cada modo jugable (ver end() en src/modes.js)
const puntuacion = {};
for (const id of modos) {
  const s = CONFIG.modes[id]?.score;
  if (!s) throw new Error(`El modo "${id}" no tiene CONFIG.modes.${id}.score: añade su fórmula aquí y en validar.ts`);
  puntuacion[id] = { porBaja: s.perKill, porOleada: s.perWave, porBajaCombo: s.perComboKill, porFicha: s.perCoin };
}

const reglas = {
  modos,
  mapas: ['rotation', ...MAPS.map((m) => m.id)],
  puntuacion,
  oleadas: {
    primeraEspera: W.firstDelay,
    pausa: W.intermission,
    base: W.baseCount,
    porOleada: W.countPerWave,
    intervalo: W.spawnInterval,
    intervaloMin: W.spawnIntervalMin,
    intervaloBajada: W.spawnIntervalDecay,
  },
};

const out = fileURLToPath(new URL('../supabase/functions/_shared/reglas.ts', import.meta.url));
writeFileSync(out, `// =============================================================
//  ARCHIVO GENERADO por scripts/generar-reglas-ranking.mjs — no lo edites a mano.
//  Regenerar: npm run ranking:reglas  (y vuelve a desplegar la función)
//  ${reglas.modos.length} modo(s) jugable(s) · ${reglas.mapas.length - 1} mapas + "rotation"
// =============================================================

export const REGLAS = ${JSON.stringify(reglas, null, 2)} as const;
`);
console.log(`reglas.ts generado: ${reglas.modos.join(', ')} · ${reglas.mapas.length} mapas → ${out}`);
