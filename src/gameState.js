// =============================================================
//  GameState: máquina de estados del flujo de la partida.
//
//    MENU ──► PLAYING ◄──► PAUSED
//              │  ▲          │
//              ▼  │          ▼
//            GAMEOVER ───► MENU
//
//  Cada estado puede tener enter(prev, data), exit(next) y update(dt).
//  Solo se permiten las transiciones de la tabla TRANSITIONS.
// =============================================================

export const STATES = Object.freeze({
  MENU: 'MENU',
  PLAYING: 'PLAYING',
  PAUSED: 'PAUSED',
  GAMEOVER: 'GAMEOVER',
});

const TRANSITIONS = {
  MENU: ['PLAYING'],
  PLAYING: ['PAUSED', 'GAMEOVER', 'MENU'],
  PAUSED: ['PLAYING', 'MENU'],
  GAMEOVER: ['PLAYING', 'MENU'],
};

export class GameStateMachine {
  constructor(initial = STATES.MENU) {
    this.state = initial;
    this.handlers = {};
    this.listeners = [];
  }

  /** Registra los callbacks de un estado: { enter, exit, update }. */
  on(state, handlers) {
    this.handlers[state] = handlers;
    return this;
  }

  /** Escucha todos los cambios: (next, prev, data) => void */
  onChange(fn) {
    this.listeners.push(fn);
  }

  is(state) {
    return this.state === state;
  }

  can(next) {
    return TRANSITIONS[this.state]?.includes(next) ?? false;
  }

  /** Cambia de estado. Devuelve false si la transición no está permitida. */
  set(next, data) {
    if (next === this.state) return false;
    if (!this.can(next)) {
      console.warn(`[GameState] transición no permitida: ${this.state} → ${next}`);
      return false;
    }
    const prev = this.state;
    this.handlers[prev]?.exit?.(next);
    this.state = next;
    this.handlers[next]?.enter?.(prev, data);
    for (const fn of this.listeners) fn(next, prev, data);
    return true;
  }

  /** Arranca el estado inicial (llama a su enter). */
  start(data) {
    this.handlers[this.state]?.enter?.(null, data);
  }

  update(dt) {
    this.handlers[this.state]?.update?.(dt);
  }
}
