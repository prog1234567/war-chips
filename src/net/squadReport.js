// =============================================================
//  squadReport.js: seguimiento de miembros, contribuciones, tamaño
//  y construcción del informe SQUAD para enviar-puntuacion-squad.
//  Puro (sin DOM/Three.js) para poder probarlo con node --test.
// =============================================================

import { CONFIG } from '../config.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function newRunUuid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const b = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function isValidUuid(v) {
  return typeof v === 'string' && UUID_RE.test(v);
}

/** Fórmula de puntuación cooperativa (idéntica a la del modo solitario). */
export function computeCoopTeamScore({ kills = 0, wave = 0, bestCombo = 0, coins = 0 } = {}) {
  const s = CONFIG.modes.coop?.score ?? CONFIG.modes.arcade.score;
  return (
    Math.max(0, Math.round(kills)) * s.perKill +
    Math.max(0, Math.round(wave) - 1) * s.perWave +
    Math.max(0, Math.round(bestCombo)) * s.perComboKill +
    Math.max(0, Math.round(coins)) * s.perCoin
  );
}

/** Calcula tamaño de squad, quórum y si la partida cumple las reglas del servidor. */
export function computeSquadSizeAndQuorum({
  peakPlayers = 1,
  activePlayersAtEnd = 1,
  durationS = 0,
  timeWithTwoPlus = 0,
  hostDisconnected = false,
} = {}) {
  const peak = Math.min(4, Math.max(1, Math.round(peakPlayers || 1)));
  const active = Math.max(0, Math.round(activePlayersAtEnd || 0));
  const tamano = Math.min(4, Math.max(2, peak));
  const quorumNeeded = Math.floor(tamano / 2) + 1;
  const dur = Math.max(1, Math.floor(durationS || 0));
  const t2 = Math.max(0, Math.round(timeWithTwoPlus || 0));
  const frac2Plus = t2 / dur;

  if (hostDisconnected) {
    return {
      eligible: false,
      tamano,
      quorumNeeded,
      canReachQuorum: false,
      motivo: 'El anfitrión se desconectó antes del final: esta partida no puntúa para Squad.',
    };
  }
  if (active < 2) {
    return {
      eligible: false,
      tamano,
      quorumNeeded,
      canReachQuorum: false,
      motivo: 'Solo quedaba un jugador al final de la partida: no puntúa para Squad.',
    };
  }
  if (peak < 2 || frac2Plus < 0.6) {
    return {
      eligible: false,
      tamano,
      quorumNeeded,
      canReachQuorum: false,
      motivo: 'No hubo 2 o más jugadores durante al menos el 60 % de la partida.',
    };
  }
  return {
    eligible: true,
    tamano,
    quorumNeeded,
    canReachQuorum: active >= quorumNeeded,
    motivo: active < quorumNeeded
      ? `Faltan jugadores presentes (${active}/${quorumNeeded} necesarios para el quórum de ${tamano}).`
      : '',
  };
}

/** Construye el payload para enviar-puntuacion-squad o devuelve motivo de exclusión. */
export function buildSquadReportPayload({
  runId,
  modo = 'coop',
  mapa = 'outpost',
  teamResult,
  hostDisconnected = false,
} = {}) {
  if (!isValidUuid(runId)) {
    return { payload: null, motivo: 'Identificador de partida (run_id) no válido.' };
  }
  const wave = Math.round(teamResult?.wave ?? 0);
  if (wave < 1) {
    return { payload: null, motivo: 'Has caído antes de la primera oleada: no cuenta para el ranking.' };
  }
  const check = computeSquadSizeAndQuorum({
    peakPlayers: teamResult?.peakPlayers,
    activePlayersAtEnd: teamResult?.activePlayersAtEnd,
    durationS: teamResult?.durationS,
    timeWithTwoPlus: teamResult?.timeWithTwoPlus,
    hostDisconnected,
  });
  if (!check.eligible) {
    return { payload: null, motivo: check.motivo };
  }
  const kills = Math.max(0, Math.round(teamResult?.kills ?? 0));
  const bestCombo = Math.min(kills, Math.max(0, Math.round(teamResult?.bestCombo ?? 0)));
  const coins = Math.max(0, Math.round(teamResult?.coins ?? 0));
  const durationS = Math.max(1, Math.floor(teamResult?.durationS ?? 1));
  const score = computeCoopTeamScore({ kills, wave, bestCombo, coins });

  return {
    payload: {
      run_id: runId.toLowerCase(),
      modo,
      mapa,
      tamano: check.tamano,
      oleada: wave,
      kills,
      puntuacion: score,
      mejor_combo: bestCombo,
      fichas: coins,
      duracion_s: durationS,
      tiempo_con_2plus_s: Math.min(durationS, Math.max(0, Math.round(teamResult?.timeWithTwoPlus ?? 0))),
      jugadores_pico: Math.min(check.tamano, Math.max(2, Math.round(teamResult?.peakPlayers ?? check.tamano))),
    },
    motivo: check.motivo,
    quorum: check,
  };
}

/** Seguimiento en memoria del squad y contribuciones durante la partida. */
export class SquadTracker {
  constructor() {
    this.reset(null, []);
  }

  reset(runId = null, players = []) {
    this.runId = runId;
    this.members = new Map();
    this.peakPlayers = 0;
    this.timeWithTwoPlus = 0;
    for (const p of players) this.addMember(p);
    this.peakPlayers = Math.min(4, Math.max(this.peakPlayers, players.length));
  }

  addMember(p) {
    if (!p?.id) return;
    const prev = this.members.get(p.id);
    if (prev) {
      prev.left = false;
      prev.name = p.name || prev.name;
      if (p.supabaseUserId) prev.supabaseUserId = p.supabaseUserId;
      return;
    }
    this.members.set(p.id, {
      id: p.id,
      name: p.name || 'Invitado',
      isGuest: Boolean(p.isGuest),
      color: p.color || '#4fb4ff',
      supabaseUserId: p.supabaseUserId ?? null,
      damage: 0,
      kills: 0,
      revives: 0,
      coinsEarned: 0,
      coinsLost: 0,
      left: false,
    });
    const active = this.activeCount();
    if (active > this.peakPlayers) this.peakPlayers = Math.min(4, active);
  }

  markLeft(id) {
    const m = this.members.get(id);
    if (m) m.left = true;
  }

  activeCount() {
    let n = 0;
    for (const m of this.members.values()) if (!m.left) n++;
    return n;
  }

  tick(dt, currentCount = this.activeCount()) {
    if (currentCount > this.peakPlayers) this.peakPlayers = Math.min(4, currentCount);
    if (currentCount >= 2) this.timeWithTwoPlus += dt;
  }

  recordStats(id, { damage = 0, kills = 0, revives = 0, coinsEarned = 0, coinsLost = 0 } = {}) {
    const m = this.members.get(id);
    if (!m) return;
    if (damage > 0) m.damage += Math.round(damage);
    if (kills > 0) m.kills += kills;
    if (revives > 0) m.revives += revives;
    if (coinsEarned > 0) m.coinsEarned += Math.round(coinsEarned);
    if (coinsLost > 0) m.coinsLost += Math.round(coinsLost);
  }

  getContributions() {
    return [...this.members.values()].map((m) => ({ ...m }));
  }
}
