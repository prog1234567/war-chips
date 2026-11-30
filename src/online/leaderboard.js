// =============================================================
//  Ranking online: consulta (funciones SQL ranking / mi_posicion) y
//  envío de resultados a la Edge Function "enviar-puntuacion".
//
//  Sin conexión, el resultado se guarda en una cola local
//  (localStorage) y se envía solo al volver internet, al iniciar el
//  juego o al iniciar sesión. Cada partida lleva un run_id único: si
//  un reintento llega dos veces, el servidor no la duplica.
// =============================================================

import { getSupabase, esErrorDeRed } from './supabase.js';
import { mensajeDeError } from './auth.js';
import pkg from '../../package.json';

export const PAGE_SIZE = 50;
const QUEUE_KEY = 'warchips.online.pendientes';
const QUEUE_MAX = 20;
const QUEUE_MAX_AGE_MS = 14 * 24 * 3600 * 1000;
const RETRY_MS = 60_000; // reintento de la cola sin conexión
const VERSION = `web-${pkg.version}`;

/** Motivos de rechazo del servidor → texto para el jugador. */
const MOTIVOS = {
  PUNTUACION_INCOHERENTE: 'la puntuación no cuadra con la partida',
  OLEADA_DEMASIADO_RAPIDA: 'demasiadas oleadas para la duración de la partida',
  DEMASIADAS_BAJAS_POR_SEGUNDO: 'demasiadas bajas por segundo',
  DEMASIADAS_BAJAS_PARA_LA_OLEADA: 'demasiadas bajas para esa oleada',
  PARTIDA_SIN_OLEADAS: 'la partida terminó antes de la primera oleada',
  MODO_INVALIDO: 'modo de juego no válido',
  MAPA_INVALIDO: 'mapa no válido (¿versión del juego antigua?)',
  DEMASIADOS_ENVIOS: 'demasiados envíos seguidos',
};
export const textoMotivo = (m) => MOTIVOS[m] ?? 'datos no válidos';

const ls = {
  get(k) { try { return JSON.parse(localStorage.getItem(k) ?? 'null'); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } },
};

export function nuevoRunId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  // Respaldo (contextos sin HTTPS): UUID v4 con getRandomValues
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export class Leaderboard {
  /** @param {import('./auth.js').Account} account */
  constructor(account) {
    this.account = account;
    this._flushing = null;
    if (typeof window !== 'undefined') {
      // El evento "online" no siempre llega (redes que vuelven sin que el navegador lo note):
      // además se reintenta al volver a la pestaña y cada minuto mientras haya pendientes.
      window.addEventListener('online', () => this.flushPending());
      document.addEventListener('visibilitychange', () => { if (!document.hidden) this.flushPending(); });
      setInterval(() => { if (this.pending().length) this.flushPending(); }, RETRY_MS);
    }
    account.onChange((a) => { if (a.signedIn) this.flushPending(); });
  }

  // ---------------------------------------------------------- consulta
  /**
   * Una página del ranking.
   * @param {{modo: string, mapa?: string|null, periodo: 'global'|'semanal'|'mensual', pagina?: number}} q
   * @returns {Promise<{ok: true, filas: any[], total: number} | {ok: false, error: string, offline: boolean}>}
   */
  async fetchPage({ modo, mapa = null, periodo = 'global', pagina = 0 }) {
    try {
      const sb = await getSupabase();
      if (!sb) return { ok: false, offline: true, error: 'Ranking no disponible sin conexión.' };
      const { data, error } = await sb.rpc('ranking', {
        p_modo: modo, p_mapa: mapa, p_periodo: periodo, p_limite: PAGE_SIZE, p_desde: pagina * PAGE_SIZE,
      });
      if (error) throw error;
      const filas = data ?? [];
      return { ok: true, filas, total: Number(filas[0]?.total ?? 0) };
    } catch (err) {
      return { ok: false, offline: esErrorDeRed(err), error: mensajeDeError(err) };
    }
  }

  /** Mi mejor posición en ese filtro (null si no he jugado o no hay sesión). */
  async fetchMine({ modo, mapa = null, periodo = 'global' }) {
    if (!this.account.signedIn) return null;
    try {
      const sb = await getSupabase();
      if (!sb) return null;
      const { data, error } = await sb.rpc('mi_posicion', { p_modo: modo, p_mapa: mapa, p_periodo: periodo });
      if (error) throw error;
      return (Array.isArray(data) ? data[0] : data) ?? null;
    } catch {
      return null;
    }
  }

  // ---------------------------------------------------------- envío
  /**
   * Envía el resultado de una partida.
   * @returns {Promise<{estado: 'enviado'|'pendiente'|'rechazado'|'invitado'|'desactivado'|'error', respuesta?: object, motivo?: string, error?: string}>}
   */
  async submit(payload) {
    if (!this.account.enabled) return { estado: 'desactivado' };
    if (!this.account.signedIn || !this.account.user) return { estado: 'invitado' };
    const entry = { payload: { ...payload, version: VERSION }, userId: this.account.user.id, creado: Date.now() };
    const r = await this._send(entry.payload);
    if (r.estado === 'pendiente') this._enqueue(entry);
    else if (r.estado === 'enviado') this.flushPending(); // hay red: aprovecha para enviar lo atrasado
    return r;
  }

  async _send(payload) {
    try {
      const sb = await getSupabase();
      if (!sb || (typeof navigator !== 'undefined' && navigator.onLine === false)) return { estado: 'pendiente' };
      const { data, error } = await sb.functions.invoke('enviar-puntuacion', { body: payload });
      if (!error) return { estado: 'enviado', respuesta: data };

      const status = error.context?.status;
      let body = null;
      try { body = await error.context?.json?.(); } catch { /* sin cuerpo JSON */ }
      if (status === 422 || status === 400) return { estado: 'rechazado', motivo: body?.motivo ?? 'DATOS_INVALIDOS' };
      if (status === 429) return { estado: 'pendiente', motivo: 'DEMASIADOS_ENVIOS' };
      if (status === 401) return { estado: 'pendiente', motivo: 'SESION_CADUCADA' };
      if (esErrorDeRed(error) || !status || status >= 500) return { estado: 'pendiente' };
      return { estado: 'error', error: mensajeDeError(error) };
    } catch (err) {
      if (esErrorDeRed(err)) return { estado: 'pendiente' };
      return { estado: 'error', error: mensajeDeError(err) };
    }
  }

  // ---------------------------------------------------------- cola sin conexión
  pending() {
    const q = ls.get(QUEUE_KEY);
    return Array.isArray(q) ? q : [];
  }

  _enqueue(entry) {
    const q = this.pending().filter((e) => e.payload?.run_id !== entry.payload.run_id);
    q.push(entry);
    ls.set(QUEUE_KEY, q.slice(-QUEUE_MAX));
  }

  /**
   * Envía las partidas pendientes del usuario con sesión. Las de otros usuarios
   * se quedan hasta que esos usuarios vuelvan a entrar. Nunca lanza.
   */
  flushPending() {
    if (this._flushing) return this._flushing;
    // El cerrojo se libera con .finally() sobre la promesa, NO con un finally dentro de la
    // función async: si la cola está vacía, la función termina sin ningún await (de forma
    // síncrona) y ese finally se ejecutaría antes de esta asignación, dejando el cerrojo
    // puesto para siempre y bloqueando todos los reenvíos posteriores.
    this._flushing = this._flushQueue().finally(() => { this._flushing = null; });
    return this._flushing;
  }

  async _flushQueue() {
    const enviados = [];
    try {
      if (!this.account.signedIn || !this.account.user) return enviados;
      const now = Date.now();
      for (const entry of this.pending()) {
        if (now - entry.creado > QUEUE_MAX_AGE_MS) { this._drop(entry); continue; }
        if (entry.userId !== this.account.user.id) continue;
        const r = await this._send(entry.payload);
        if (r.estado === 'pendiente') break;           // sigue sin red: lo intentaremos luego
        this._drop(entry);                             // enviado, rechazado o error definitivo
        if (r.estado === 'enviado') enviados.push(r.respuesta);
      }
    } catch (err) {
      console.warn('[online] cola de envíos:', err);
    }
    if (enviados.length) this.onFlushed?.(enviados);
    return enviados;
  }

  _drop(entry) {
    ls.set(QUEUE_KEY, this.pending().filter((e) => e.payload?.run_id !== entry.payload?.run_id));
  }
}
