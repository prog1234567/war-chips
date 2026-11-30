// =============================================================
//  Validación de plausibilidad de un resultado de partida.
//  Módulo puro (sin Deno ni red): lo usa la Edge Function
//  enviar-puntuacion y se puede probar con Node.
//
//  OJO: esto NO hace imposible hacer trampas (el cliente es del
//  jugador); solo descarta resultados imposibles o incoherentes con
//  las reglas reales del juego (ver reglas.ts, generado desde el código).
// =============================================================

import { REGLAS } from './reglas.ts';

/** Límites ajustables. Si rechaza partidas legítimas, afloja estos números. */
export const LIMITES = {
  oleadaMax: 1000,
  duracionMaxS: 6 * 3600,          // 6 horas
  killsMax: 200_000,
  killsPorSegundoMax: 4,           // media de toda la partida (explosiones incluidas)
  margenTiempo: 0.6,               // se acepta hasta un 40% más rápido que el mínimo teórico
  multiplicadorEnemigosMax: 2.2,   // maldición "Marea humana" × trampas "Horda extra" acumuladas
  extraEnemigosPorOleada: 90,      // emboscadas de tragaperras, +4 de la trampa, jefe...
  fichasBase: 300,
  fichasPorBaja: 12,
  fichasPorOleada: 1500,           // premios de tragaperras, ruleta y eventos
  enviosPorMinuto: 3,              // límite por usuario (lo aplica la función)
  versionMaxLargo: 32,
};

export type Datos = {
  run_id: string;
  modo: string;
  mapa: string;
  oleada: number;
  kills: number;
  puntuacion: number;
  mejor_combo: number;
  fichas: number;
  duracion_s: number;
  version: string | null;
};

export type Validacion = { ok: true; datos: Datos } | { ok: false; motivo: string; detalle?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ENTEROS = ['oleada', 'kills', 'puntuacion', 'mejor_combo', 'fichas', 'duracion_s'] as const;

const O = REGLAS.oleadas;
const enemigosBase = (i: number) => O.base + (i - 1) * O.porOleada;
const intervalo = (i: number) => Math.max(O.intervaloMin, O.intervalo - (i - 1) * O.intervaloBajada);

/**
 * Segundos mínimos para LLEGAR a la oleada `oleada` (las anteriores superadas):
 * espera inicial + por cada oleada previa, el tiempo de aparición de todos sus
 * enemigos (no se puede acabar antes de que aparezcan) + la pausa entre oleadas.
 */
export function duracionMinimaS(oleada: number): number {
  let t = O.primeraEspera;
  for (let i = 1; i < oleada; i++) t += (enemigosBase(i) - 1) * intervalo(i) + O.pausa;
  return t;
}

/** Bajas máximas posibles hasta la oleada `oleada` incluida (cota generosa). */
export function killsMaximas(oleada: number): number {
  let k = 0;
  for (let i = 1; i <= oleada; i++) {
    k += Math.ceil(enemigosBase(i) * LIMITES.multiplicadorEnemigosMax) + LIMITES.extraEnemigosPorOleada;
  }
  return k;
}

export function fichasMaximas(oleada: number, kills: number): number {
  return LIMITES.fichasBase + kills * LIMITES.fichasPorBaja + oleada * LIMITES.fichasPorOleada;
}

/** Puntuación que da el juego para esos datos (misma fórmula que src/modes.js). */
export function puntuacionEsperada(modo: string, d: { oleada: number; kills: number; mejor_combo: number; fichas: number }): number | null {
  const p = (REGLAS.puntuacion as Record<string, { porBaja: number; porOleada: number; porBajaCombo: number; porFicha: number }>)[modo];
  if (!p) return null;
  return d.kills * p.porBaja + Math.max(0, d.oleada - 1) * p.porOleada + d.mejor_combo * p.porBajaCombo + d.fichas * p.porFicha;
}

const rechazo = (motivo: string, detalle?: string): Validacion => ({ ok: false, motivo, detalle });

export function validarResultado(body: unknown): Validacion {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return rechazo('FORMATO_INVALIDO');
  const b = body as Record<string, unknown>;

  // --- Tipos ---
  if (typeof b.run_id !== 'string' || !UUID.test(b.run_id)) return rechazo('RUN_ID_INVALIDO');
  if (typeof b.modo !== 'string' || typeof b.mapa !== 'string') return rechazo('FORMATO_INVALIDO', 'modo/mapa');
  for (const k of ENTEROS) {
    const v = b[k];
    if (typeof v !== 'number' || !Number.isInteger(v)) return rechazo('FORMATO_INVALIDO', k);
    if (v < 0) return rechazo('VALORES_NEGATIVOS', k);
  }
  const version = b.version == null ? null : String(b.version).slice(0, LIMITES.versionMaxLargo);
  const d: Datos = {
    run_id: b.run_id.toLowerCase(), modo: b.modo, mapa: b.mapa,
    oleada: b.oleada as number, kills: b.kills as number, puntuacion: b.puntuacion as number,
    mejor_combo: b.mejor_combo as number, fichas: b.fichas as number, duracion_s: b.duracion_s as number,
    version,
  };

  // --- Modo y mapa válidos ---
  if (!(REGLAS.modos as readonly string[]).includes(d.modo)) return rechazo('MODO_INVALIDO');
  if (!(REGLAS.mapas as readonly string[]).includes(d.mapa)) return rechazo('MAPA_INVALIDO');

  // --- Límites absolutos ---
  if (d.oleada < 1) return rechazo('PARTIDA_SIN_OLEADAS');
  if (d.oleada > LIMITES.oleadaMax) return rechazo('OLEADA_IMPOSIBLE');
  if (d.duracion_s < 1 || d.duracion_s > LIMITES.duracionMaxS) return rechazo('DURACION_IMPOSIBLE');
  if (d.kills > LIMITES.killsMax) return rechazo('DEMASIADAS_BAJAS');

  // --- Coherencia interna ---
  if (d.mejor_combo > d.kills) return rechazo('COMBO_IMPOSIBLE');
  const esperada = puntuacionEsperada(d.modo, d);
  if (esperada === null) return rechazo('MODO_SIN_REGLAS');
  if (d.puntuacion !== esperada) return rechazo('PUNTUACION_INCOHERENTE', `esperada ${esperada}`);

  // --- Plausibilidad con el ritmo real del juego ---
  if (d.kills / d.duracion_s > LIMITES.killsPorSegundoMax) return rechazo('DEMASIADAS_BAJAS_POR_SEGUNDO');
  if (d.kills > killsMaximas(d.oleada)) return rechazo('DEMASIADAS_BAJAS_PARA_LA_OLEADA');
  const minimo = duracionMinimaS(d.oleada) * LIMITES.margenTiempo;
  if (d.duracion_s < minimo) return rechazo('OLEADA_DEMASIADO_RAPIDA', `mínimo ${Math.ceil(minimo)} s`);
  if (d.fichas > fichasMaximas(d.oleada, d.kills)) return rechazo('FICHAS_IMPOSIBLES');

  return { ok: true, datos: d };
}
