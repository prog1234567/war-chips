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
import pkg from '../../package.json' with { type: 'json' };

export const PAGE_SIZE = 50;
const QUEUE_KEY = 'warchips.online.pendientes';
const SQUAD_QUEUE_KEY = 'warchips.online.pendientes.squad';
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
  TAMANO_SQUAD_INVALIDO: 'tamaño de squad no válido (2, 3 o 4 jugadores)',
  SALA_SIN_JUGADORES: 'la sala no tuvo al menos 2 jugadores durante la mayor parte de la partida',
  DISCREPANCIA_SQUAD: 'los informes de los miembros del squad no coinciden',
  USUARIO_DUPLICADO_EN_RUN: 'un mismo jugador aparece duplicado en la partida',
  PERFIL_NO_ENCONTRADO: 'no se encontró tu perfil de operador',
};
export const textoMotivo = (m) => MOTIVOS[m] ?? 'datos no válidos';

/** Formatea "Nombre1 + Nombre2 + Nombre3" con recorte elegante y etiqueta para invitados. */
export function formatSquadNames(miembros, { maxLength = 42, guestLabel = 'Invitado' } = {}) {
  const lista = Array.isArray(miembros) ? miembros : [];
  let guestIdx = 0;
  const nombres = lista.map((m) => {
    if (m?.es_invitado || !m?.nombre) {
      guestIdx += 1;
      return guestIdx === 1 ? guestLabel : `${guestLabel} ${guestIdx}`;
    }
    return String(m.nombre);
  });
  const full = nombres.join(' + ');
  if (!full || full.length <= maxLength) return { text: full, full, truncated: false };
  const sepLen = 3 * Math.max(0, nombres.length - 1);
  const budget = Math.max(8, Math.floor((maxLength - sepLen) / Math.max(1, nombres.length)));
  const compact = nombres.map((n) => (n.length > budget && budget >= 5 ? `${n.slice(0, budget - 1)}…` : n)).join(' + ');
  if (compact.length <= maxLength) return { text: compact, full, truncated: true };
  return { text: `${compact.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`, full, truncated: true };
}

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
      window.addEventListener('online', () => { this.flushPending(); this.flushPendingSquad(); });
      document.addEventListener('visibilitychange', () => { if (!document.hidden) { this.flushPending(); this.flushPendingSquad(); } });
      setInterval(() => {
        if (this.pending().length) this.flushPending();
        if (this.pendingSquad().length) this.flushPendingSquad();
      }, RETRY_MS);
    }
    account.onChange((a) => {
      if (a.signedIn) this.flushPending();
      if (a.hasSession) this.flushPendingSquad();
    });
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

  // ---------------------------------------------------------- SQUAD (consulta)
  /**
   * Una página del ranking SQUAD.
   * @param {{modo: string, mapa?: string|null, tamano?: number|null, periodo?: 'global'|'semanal'|'mensual', pagina?: number}} q
   */
  async fetchSquadPage({ modo, mapa = null, tamano = 2, periodo = 'global', pagina = 0 }) {
    try {
      const sb = await getSupabase();
      if (!sb) return { ok: false, offline: true, error: 'Ranking no disponible sin conexión.' };
      const { data, error } = await sb.rpc('squad_ranking', {
        p_modo: modo,
        p_mapa: mapa,
        p_tamano: tamano,
        p_periodo: periodo,
        p_limite: PAGE_SIZE,
        p_desde: pagina * PAGE_SIZE,
      });
      if (error) throw error;
      const filas = data ?? [];
      return { ok: true, filas, total: Number(filas[0]?.total ?? 0) };
    } catch (err) {
      return { ok: false, offline: esErrorDeRed(err), error: mensajeDeError(err) };
    }
  }

  /** Mejor posición de squad del usuario con cuenta en ese filtro. */
  async fetchSquadMine({ modo, mapa = null, tamano = 2, periodo = 'global' }) {
    if (!this.account.signedIn) return null;
    try {
      const sb = await getSupabase();
      if (!sb) return null;
      const { data, error } = await sb.rpc('mi_posicion_squad', {
        p_modo: modo,
        p_mapa: mapa,
        p_tamano: tamano,
        p_periodo: periodo,
      });
      if (error) throw error;
      return (Array.isArray(data) ? data[0] : data) ?? null;
    } catch {
      return null;
    }
  }

  /** Historial de partidas de squad para el miembro con cuenta. */
  async fetchSquadHistory({ modo = null, tamano = null, pagina = 0, limite = 10 } = {}) {
    if (!this.account.signedIn) return { ok: false, filas: [], total: 0 };
    try {
      const sb = await getSupabase();
      if (!sb) return { ok: false, offline: true, error: 'Sin conexión.' };
      const { data, error } = await sb.rpc('mi_historial_squad', {
        p_modo: modo,
        p_tamano: tamano,
        p_limite: limite,
        p_desde: pagina * limite,
      });
      if (error) throw error;
      const filas = data ?? [];
      return { ok: true, filas, total: Number(filas[0]?.total ?? 0) };
    } catch (err) {
      return { ok: false, offline: esErrorDeRed(err), error: mensajeDeError(err) };
    }
  }

  /** Consulta ligera del estado de consenso de un run_id ya enviado. */
  async fetchSquadRunStatus(runId) {
    if (!runId) return null;
    try {
      const sb = await getSupabase();
      if (!sb) return null;
      const { data, error } = await sb.rpc('estado_squad_run', { p_run_id: runId });
      if (error) return null;
      return data ?? null;
    } catch {
      return null;
    }
  }

  // ---------------------------------------------------------- SQUAD (envío y reintento)
  /**
   * Envía el informe de un miembro del squad a "enviar-puntuacion-squad".
   * Funciona tanto con cuenta registrada como con sesión anónima (signInAnonymously).
   */
  async submitSquad(payload) {
    if (!this.account.enabled) return { estado: 'desactivado' };
    if (!this.account.user) {
      const anon = await this.account.ensureAnonSession();
      if (!anon.ok) {
        if (anon.offline) {
          this._enqueueSquad({ payload: { ...payload, version: VERSION }, userId: null, creado: Date.now() });
          return { estado: 'pendiente' };
        }
        return { estado: 'error', error: anon.error ?? 'No se pudo autenticar como invitado.' };
      }
    }
    const entry = { payload: { ...payload, version: VERSION }, userId: this.account.user.id, creado: Date.now() };
    const r = await this._sendSquad(entry.payload);
    if (r.estado === 'pendiente') this._enqueueSquad(entry);
    else if (r.estado === 'aceptado' || r.estado === 'pendiente_consenso') this.flushPendingSquad();
    return r;
  }

  async _sendSquad(payload) {
    try {
      const sb = await getSupabase();
      if (!sb || (typeof navigator !== 'undefined' && navigator.onLine === false)) return { estado: 'pendiente' };
      const { data, error } = await sb.functions.invoke('enviar-puntuacion-squad', { body: payload });
      if (!error) return { estado: data?.estado ?? 'aceptado', respuesta: data };

      const status = error.context?.status;
      let body = null;
      try { body = await error.context?.json?.(); } catch { /* sin cuerpo JSON */ }
      if (status === 422 || status === 400 || status === 409) {
        return {
          estado: body?.estado === 'descartado' ? 'descartado' : 'rechazado',
          motivo: body?.motivo ?? 'DATOS_INVALIDOS',
        };
      }
      if (status === 429) return { estado: 'pendiente', motivo: 'DEMASIADOS_ENVIOS' };
      if (status === 401) return { estado: 'pendiente', motivo: 'SESION_CADUCADA' };
      if (esErrorDeRed(error) || !status || status >= 500) return { estado: 'pendiente' };
      return { estado: 'error', error: mensajeDeError(error) };
    } catch (err) {
      if (esErrorDeRed(err)) return { estado: 'pendiente' };
      return { estado: 'error', error: mensajeDeError(err) };
    }
  }

  pendingSquad() {
    const q = ls.get(SQUAD_QUEUE_KEY);
    return Array.isArray(q) ? q : [];
  }

  _enqueueSquad(entry) {
    const q = this.pendingSquad().filter((e) => e.payload?.run_id !== entry.payload.run_id);
    q.push(entry);
    ls.set(SQUAD_QUEUE_KEY, q.slice(-QUEUE_MAX));
  }

  flushPendingSquad() {
    if (this._flushingSquad) return this._flushingSquad;
    this._flushingSquad = this._flushSquadQueue().finally(() => { this._flushingSquad = null; });
    return this._flushingSquad;
  }

  async _flushSquadQueue() {
    const enviados = [];
    try {
      if (!this.account.enabled || !this.pendingSquad().length) return enviados;
      if (!this.account.user) {
        const anon = await this.account.ensureAnonSession();
        if (!anon.ok) return enviados;
      }
      const now = Date.now();
      for (const entry of this.pendingSquad()) {
        if (now - entry.creado > QUEUE_MAX_AGE_MS) { this._dropSquad(entry); continue; }
        if (entry.userId && entry.userId !== this.account.user.id) continue;
        const r = await this._sendSquad(entry.payload);
        if (r.estado === 'pendiente') break;
        this._dropSquad(entry);
        if (r.estado === 'aceptado' || r.estado === 'pendiente_consenso') enviados.push(r.respuesta);
      }
    } catch (err) {
      console.warn('[online] cola squad:', err);
    }
    if (enviados.length) this.onSquadFlushed?.(enviados);
    return enviados;
  }

  _dropSquad(entry) {
    ls.set(SQUAD_QUEUE_KEY, this.pendingSquad().filter((e) => e.payload?.run_id !== entry.payload?.run_id));
  }
}
