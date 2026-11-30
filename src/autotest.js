// =============================================================
//  AutoTest: modo de "test automático" con un bot sencillo que juega
//  solo durante unos minutos y registra errores, cuelgues y bloqueos.
//
//  Uso:   tecla F8 (inicia / detiene con los valores por defecto)
//         consola: warchipsTest.start({ minutes: 5, god: true, speed: 1 })
//                  warchipsTest.stop()   warchipsTest.report()
//
//  Qué hace el bot: dispara al enemigo más cercano, se mueve, salta,
//  se agacha, hace dash, cambia de arma, juega tragaperras, abre cofres,
//  apuesta en la ruleta y la cierra. Además fuerza situaciones límite:
//  pausas, muertes, volver al menú, cambio de calidad y de mapa.
//
//  Qué vigila: errores JS, transiciones de estado inválidas, frames muy
//  largos, estados que no avanzan (waves.locked, tragaperras, ruleta,
//  transición de mapa) y crecimiento de geometrías/texturas entre partidas.
// =============================================================

import { CONFIG } from './config.js';

const DEFAULTS = {
  minutes: 5,        // duración total
  god: true,         // el bot no recibe daño (para llegar a oleadas altas)...
  deathEvery: 150,   // ...pero se "muere" a propósito cada N s para probar el fin de partida
  menuEvery: 210,    // vuelve al menú principal cada N s
  pauseEvery: 40,    // pausa y reanuda cada N s
  qualityEvery: 75,  // cambia el preset gráfico cada N s
  mapEvery: 95,      // fuerza un cambio de mapa (depuración) cada N s
  speed: 1,          // pasos de simulación por frame (1-4) para avanzar más rápido
  bot: true,         // false = modo vigilancia: juegas tú y el test solo registra problemas
};

const STALL_LIMITS = {
  progress: 60,      // s sin ningún cambio en la partida
  locked: 25,        // s con waves.locked sin ruleta / transición / espera que lo justifique
  slot: 15,          // s con una tirada de tragaperras en marcha
  transition: 12,    // s con la pantalla de cambio de mapa
  rouletteSpin: 15,  // s con la bolita girando
  waitingRoulette: 30,
};

export class AutoTest {
  /** @param {object} ctx sistemas y acciones que expone main.js */
  constructor(ctx) {
    this.ctx = ctx;
    this.active = false;
    this.lastReport = null;
    this.panel = document.createElement('div');
    this.panel.id = 'autotest-panel';
    this.panel.className = 'hidden';
    document.body.appendChild(this.panel);

    ctx.errors.listeners.push((entry) => {
      if (this.active) this.log('error', entry.message, { source: entry.source, stack: entry.stack.split('\n').slice(0, 4).join(' | ') });
    });
    // Las transiciones de estado inválidas solo avisan por consola: también se registran
    const warn = console.warn.bind(console);
    console.warn = (...args) => {
      if (this.active && typeof args[0] === 'string' && args[0].startsWith('[GameState]')) this.log('warn', args[0]);
      warn(...args);
    };
  }

  // =============================================================
  //  Control
  // =============================================================
  start(opts = {}) {
    if (this.active) this.stop('reiniciado');
    this.o = { ...DEFAULTS, ...opts };
    this.o.speed = this.o.bot === false ? 1 : Math.max(1, Math.min(4, Math.round(this.o.speed)));
    this.active = true;
    this.t = 0;
    this.events = [];
    this.counts = { error: 0, warn: 0, stall: 0 };
    this.runs = 0;
    this.maxWave = 0;
    this.totalKills = 0;
    this.longFrames = 0;
    this.worstFrame = 0;
    this.fpsSamples = [];
    this.peaks = { enemies: 0, bullets: 0, coins: 0, particles: 0, drawCalls: 0, chests: 0 };
    this.memRuns = [];
    this.timers = { death: this.o.deathEvery, menu: this.o.menuEvery, pause: this.o.pauseEvery, quality: this.o.qualityEvery, map: this.o.mapEvery };
    this.stall = { sig: '', sigT: 0, locked: 0, slot: 0, transition: 0, spin: 0, waiting: 0, reported: new Set() };
    this.bot = { strafe: 1, strafeT: 0, goal: null, goalT: 0, lastPos: null, stuckT: 0, switchT: 6, jumpT: 3, dashT: 5, crouchT: 4, stateT: 0, lastState: '' };
    this.ctx.setGod(this.o.bot !== false && this.o.god);
    this.panel.classList.remove('hidden');
    this.log('info', this.o.bot === false
      ? `Vigilancia iniciada: ${this.o.minutes} min (juegas tú)`
      : `Test iniciado: ${this.o.minutes} min, dios=${this.o.god}, velocidad x${this.o.speed}`);
    this.ctx.ui.toast(this.o.bot === false ? 'VIGILANCIA DE ERRORES ACTIVA (F8 PARA DETENER)' : 'TEST AUTOMÁTICO INICIADO (F8 PARA DETENER)', '#ffb43a');
    return this;
  }

  stop(reason = 'detenido') {
    if (!this.active) return this.lastReport;
    this.active = false;
    this.ctx.setGod(false);
    if (this.o.bot !== false) this.ctx.input.resetState();
    this.log('info', `Test finalizado (${reason})`);
    this.lastReport = this.buildReport(reason);
    this.renderPanel(true);
    try { localStorage.setItem('warchips.autotest.last', JSON.stringify(this.lastReport)); } catch { /* sin almacenamiento */ }
    console.groupCollapsed(`%c[AutoTest] ${this.lastReport.verdict}`, 'color:#ffb43a;font-weight:bold');
    console.log(this.lastReport);
    if (this.lastReport.problems.length) console.table(this.lastReport.problems);
    console.groupEnd();
    this.ctx.ui.toast(`TEST: ${this.lastReport.verdict}`, this.lastReport.ok ? '#7dff6a' : '#ff6e61');
    return this.lastReport;
  }

  toggle() { return this.active ? this.stop('F8') : this.start(); }

  /** true si el bot está jugando (con `bot: false` solo vigila y juegas tú). */
  get botActive() { return this.active && this.o.bot !== false; }

  report() { return this.active ? this.buildReport('en curso') : this.lastReport; }

  log(kind, message, extra = null) {
    if (kind in this.counts) this.counts[kind]++;
    const entry = { t: Math.round(this.t ?? 0), kind, message, ...(extra ?? {}) };
    this.events?.push(entry);
    if (this.events && this.events.length > 300) this.events.splice(1, 1);
    const fn = kind === 'error' || kind === 'stall' ? console.error : kind === 'warn' ? console.warn : console.log;
    fn(`[AutoTest ${entry.t}s] ${kind.toUpperCase()}: ${message}`, extra ?? '');
  }

  // =============================================================
  //  Bucle (main.js lo llama cada frame antes de actualizar el juego)
  // =============================================================
  /** @returns {number} pasos de simulación a ejecutar este frame */
  update(realDt) {
    if (!this.active) return 1;
    const c = this.ctx;
    this.t += realDt;
    if (realDt > 0.1) {
      this.longFrames++;
      if (realDt > 0.25) {
        // El frame largo es el anterior: se compara con el estado de entonces
        this.log('warn', `Frame muy largo: ${(realDt * 1000).toFixed(0)} ms`, { antes: this._prevSnap, ahora: c.snapshot() });
      }
    }
    this.worstFrame = Math.max(this.worstFrame, realDt);
    if (realDt > 0) this.fpsSamples.push(1 / realDt);
    if (this.fpsSamples.length > 4000) this.fpsSamples.splice(0, 1000);

    this.sampleState(realDt);
    if (this.botActive) {
      // Aviso de error en pantalla: se anota y se sigue probando
      if (c.errors.visible && !c.errors.fatal) {
        c.errors.hide();
        if (c.fsm.is(c.STATES.PAUSED)) c.resume();
      }
      this.handleStates(realDt);
    } else if (c.fsm.is(c.STATES.PLAYING)) {
      this.sampleMemoryOnRunStart();
    }
    this._prevSnap = c.snapshot();
    if (this.t >= this.o.minutes * 60) this.stop('tiempo cumplido');
    else if (this._panelT === undefined || (this._panelT -= realDt) <= 0) { this._panelT = 0.5; this.renderPanel(false); }
    return this.o.speed;
  }

  /** Inyecta la entrada del bot (llamar antes de cada paso de simulación en PLAYING). */
  drive(dt) {
    if (!this.botActive) return;
    const c = this.ctx;
    if (!c.fsm.is(c.STATES.PLAYING)) return;
    const input = c.input;
    input.keys.clear();
    input.mouseDown = false;
    input.rightDown = false;
    input.mouseDX = input.mouseDY = 0;

    // Elección de mejora: carta al azar tras una breve pausa (también encima de la ruleta)
    if (c.perkPicker?.isOpen) {
      this.bot.pickT = (this.bot.pickT ?? 0.6) - dt;
      if (this.bot.pickT <= 0) { this.bot.pickT = 0.6; c.perkPicker.pickRandom(); }
      return;
    }
    if (c.roulette.isOpen) { this.playRoulette(dt); return; }
    if (c.slots.busy || c.game.transitioning) return;

    const b = this.bot;
    const p = c.player;
    const target = this.pickTarget();
    if (target) {
      this.fight(target, dt);
      // Gadgets de vez en cuando (cubre granadas, desplegables y minas)
      b.gadgetT = (b.gadgetT ?? 4) - dt;
      if (b.gadgetT <= 0 && c.gadgets) {
        b.gadgetT = 5 + Math.random() * 8;
        const keys = Object.values(CONFIG.gadgets.types).map((g) => g.key);
        input.pressed.add(keys[Math.floor(Math.random() * keys.length)]);
      }
    } else {
      this.wander(dt);
    }

    // Acciones sueltas para cubrir más código (salto, agacharse, dash, cambio de arma)
    if ((b.jumpT -= dt) <= 0) { b.jumpT = 2 + Math.random() * 5; input.keys.add('Space'); }
    if ((b.crouchT -= dt) <= 0) { b.crouchT = 3 + Math.random() * 5; input.pressed.add('KeyC'); input.keys.add('KeyC'); b.crouchHold = 0.6; }
    if (b.crouchHold > 0) { b.crouchHold -= dt; input.keys.add('KeyC'); }
    if ((b.dashT -= dt) <= 0) { b.dashT = 4 + Math.random() * 8; input.pressed.add('KeyQ'); }
    if ((b.switchT -= dt) <= 0) {
      b.switchT = 5 + Math.random() * 8;
      const n = c.weapons.inventory.length;
      input.pressed.add(`Digit${1 + Math.floor(Math.random() * n)}`);
    }
    // Atascado contra algo: cambia de rumbo
    if (b.lastPos) {
      const moved = Math.hypot(p.position.x - b.lastPos.x, p.position.z - b.lastPos.z);
      b.stuckT = moved < 0.02 && input.keys.size > 0 ? b.stuckT + dt : 0;
      if (b.stuckT > 1.5) { b.stuckT = 0; b.goal = null; b.strafe *= -1; input.keys.add('Space'); }
    }
    b.lastPos = { x: p.position.x, z: p.position.z };
  }

  // =============================================================
  //  Comportamiento del bot
  // =============================================================
  pickTarget() {
    const p = this.ctx.player.position;
    let best = null, bestD = Infinity;
    for (const e of this.ctx.enemies.list) {
      if (!e.alive || e.state !== 'active') continue;
      const d = Math.hypot(e.position.x - p.x, e.position.z - p.z);
      if (d < bestD) { best = e; bestD = d; }
    }
    return best;
  }

  aimAt(x, y, z, dt) {
    const p = this.ctx.player;
    const eyeY = p.position.y + p.eyeHeight;
    const dx = x - p.position.x, dz = z - p.position.z, dy = y - eyeY;
    const yaw = Math.atan2(-dx, -dz);
    const pitch = Math.atan2(dy, Math.hypot(dx, dz));
    let d = yaw - p.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const k = Math.min(1, 12 * dt);
    p.yaw += d * k;
    p.pitch += (pitch - p.pitch) * k;
    return Math.abs(d) + Math.abs(pitch - p.pitch);
  }

  fight(e, dt) {
    const c = this.ctx;
    const input = c.input;
    const b = this.bot;
    const p = c.player.position;
    const err = this.aimAt(e.position.x, e.position.y + e.height * 0.6, e.position.z, dt);
    const dist = Math.hypot(e.position.x - p.x, e.position.z - p.z);
    if (err < 0.12) input.mouseDown = true;
    if (c.weapons.current.def.zoomFov && dist > 15) input.rightDown = true;
    if (dist > 14) input.keys.add('KeyW');
    else if (dist < 6) input.keys.add('KeyS');
    if ((b.strafeT -= dt) <= 0) { b.strafeT = 0.8 + Math.random() * 1.6; b.strafe *= -1; }
    input.keys.add(b.strafe > 0 ? 'KeyD' : 'KeyA');
    if (dist > 18 && Math.random() < dt * 0.5) input.keys.add('ShiftLeft');
    const w = c.weapons.current;
    if (w.mag === 0 || (dist > 20 && w.mag < c.weapons.magSize(w) * 0.3)) input.pressed.add('KeyR');
  }

  /** Sin enemigos: recorre el mapa, juega tragaperras y abre cofres. */
  wander(dt) {
    const c = this.ctx;
    const input = c.input;
    const b = this.bot;
    const p = c.player.position;
    b.goalT -= dt;
    if (!b.goal || b.goalT <= 0) {
      b.goalT = 7;
      const options = [];
      for (const m of c.slots.machines) if (m.enabled && !m.jammed && m.usesLeft > 0 && c.game.coins >= m.cfg.cost) options.push(m.front);
      for (const ch of c.chests.droppedChests) if (ch.state === 'idle') options.push(ch.worldPos, ch.worldPos);
      for (const ch of c.chests.paidChests) if (ch.state === 'idle' && ch.usesLeft > 0 && c.game.coins >= ch.paidCfg.cost) options.push(ch.worldPos);
      const lim = c.world.half - 3;
      options.push({ x: (Math.random() * 2 - 1) * lim, z: (Math.random() * 2 - 1) * lim });
      b.goal = options[Math.floor(Math.random() * options.length)];
    }
    const g = b.goal;
    const dist = Math.hypot(g.x - p.x, g.z - p.z);
    this.aimAt(g.x, 1.3, g.z, dt);
    if (dist > 1.2) input.keys.add('KeyW');
    if (dist < 2.3) {
      input.pressed.add('KeyE');
      if (dist < 1.6) b.goal = null;
    }
  }

  playRoulette(dt) {
    const r = this.ctx.roulette;
    const b = this.bot;
    b.rouletteT = (b.rouletteT ?? 0.8) - dt;
    if (b.rouletteT > 0 || r.spinning) return;
    b.rouletteT = 0.6 + Math.random() * 0.8;
    const el = r.el;
    if (r.phase === 'bet') {
      if (Math.random() < 0.2 || this.ctx.game.coins <= 0) { el.btnSkip.click(); return; }
      const types = [...el.betTypes.querySelectorAll('.rl-type-btn')];
      types[Math.floor(Math.random() * types.length)]?.click();
      if (r.betType === 'pleno') {
        const nums = [...el.numGrid.querySelectorAll('.rl-num-btn')];
        nums[Math.floor(Math.random() * nums.length)]?.click();
      }
      const quick = [...r.root.querySelectorAll('.rl-quick')];
      quick[Math.floor(Math.random() * quick.length)]?.click();
      el.btnSpin.click();
    } else if (r.phase === 'double_bet') {
      el.btnSpin.click();
    } else if (r.phase === 'summary') {
      if (!el.btnDouble.classList.contains('hidden') && Math.random() < 0.35) el.btnDouble.click();
      else el.btnCollect.click();
    }
  }

  // =============================================================
  //  Estados del juego y situaciones límite
  // =============================================================
  handleStates(dt) {
    const c = this.ctx;
    const S = c.STATES;
    const b = this.bot;
    if (c.fsm.state !== b.lastState) { b.lastState = c.fsm.state; b.stateT = 0; }
    b.stateT += dt;

    if (c.fsm.is(S.MENU) && b.stateT > 1.0) { this.runs++; c.play(); return; }
    if (c.fsm.is(S.GAMEOVER) && b.stateT > 2.0) { this.runs++; c.retry(); return; }
    if (c.fsm.is(S.PAUSED) && b.stateT > 1.0) { c.resume(); return; }
    if (!c.fsm.is(S.PLAYING)) return;

    if (b.stateT < 0.5) this.sampleMemory();
    const T = this.timers;
    for (const k of Object.keys(T)) T[k] -= dt;
    if (T.pause <= 0) {
      T.pause = this.o.pauseEvery;
      c.pause();
      return;
    }
    if (T.quality <= 0) {
      T.quality = this.o.qualityEvery;
      const q = ['low', 'medium', 'high', 'ultra'][Math.floor(Math.random() * 4)];
      this.log('info', `Calidad → ${q}`);
      c.settings.set('quality', q);
    }
    if (T.map <= 0) {
      T.map = this.o.mapEvery;
      if (c.debugNextMap()) this.log('info', `Cambio de mapa forzado → ${c.world.currentMap.id} (enemigos vivos: ${c.enemies.count})`);
    }
    if (T.death <= 0) {
      T.death = this.o.deathEvery;
      this.log('info', `Muerte forzada en oleada ${c.waves.wave} (ruleta abierta: ${c.roulette.isOpen}, tragaperras: ${c.slots.busy})`);
      c.killPlayer();
      return;
    }
    if (T.menu <= 0) {
      T.menu = this.o.menuEvery;
      this.log('info', 'Vuelta al menú principal');
      c.quitToMenu();
    }
  }

  /** Detecta estados que no avanzan y guarda picos de entidades. */
  sampleState(dt) {
    const c = this.ctx;
    const w = c.waves;
    if (!c.fsm.is(c.STATES.PLAYING)) { this.stall.sigT = 0; return; }
    this.maxWave = Math.max(this.maxWave, w.wave);
    this.totalKills = Math.max(this.totalKills, c.game.kills);
    const pk = this.peaks;
    pk.enemies = Math.max(pk.enemies, c.enemies.count);
    pk.bullets = Math.max(pk.bullets, c.bullets.active.length);
    pk.coins = Math.max(pk.coins, c.coins.count);
    pk.particles = Math.max(pk.particles, c.effects.particleCount);
    pk.chests = Math.max(pk.chests, c.chests.count);
    pk.drawCalls = Math.max(pk.drawCalls, c.perf.frame.calls);

    const s = this.stall;
    const sig = [w.wave, w.state, w.toSpawn, c.enemies.count, c.game.kills, c.game.coins, c.roulette.isOpen, c.roulette.phase,
      c.slots.busy, c.game.transitioning, Math.ceil(w.timer)].join('|');
    if (sig !== s.sig) { s.sig = sig; s.sigT = 0; } else s.sigT += dt;
    this.check('progress', s.sigT > STALL_LIMITS.progress, 'La partida no avanza');

    const lockJustified = c.roulette.isOpen || c.game.waitingRoulette || c.game.transitioning || c.game.pendingMapId || c.game.intermissionPending;
    s.locked = w.locked && !lockJustified ? s.locked + dt : 0;
    this.check('locked', s.locked > STALL_LIMITS.locked, 'waves.locked bloqueado sin ruleta ni transición');
    s.slot = c.slots.busy ? s.slot + dt : 0;
    this.check('slot', s.slot > STALL_LIMITS.slot, 'Tirada de tragaperras que no termina');
    s.transition = c.game.transitioning ? s.transition + dt : 0;
    this.check('transition', s.transition > STALL_LIMITS.transition, 'Cambio de mapa que no termina');
    s.spin = c.roulette.spinning ? s.spin + dt : 0;
    this.check('rouletteSpin', s.spin > STALL_LIMITS.rouletteSpin, 'Ruleta girando sin resolver');
    s.waiting = c.game.waitingRoulette ? s.waiting + dt : 0;
    this.check('waitingRoulette', s.waiting > STALL_LIMITS.waitingRoulette, 'La ruleta no llega a abrirse');
  }

  check(key, bad, message) {
    const s = this.stall;
    if (!bad) { s.reported.delete(key); return; }
    if (s.reported.has(key)) return;
    s.reported.add(key);
    this.log('stall', message, { snapshot: this.ctx.snapshot() });
  }

  /** Modo vigilancia: cuenta partidas y toma la muestra de memoria al empezar cada una. */
  sampleMemoryOnRunStart() {
    const c = this.ctx;
    if (c.game.kills === 0 && c.waves.wave <= 1 && this._lastRunKills !== 0) this.runs++;
    this._lastRunKills = c.game.kills;
    this.sampleMemory();
  }

  sampleMemory() {
    const mem = this.ctx.renderer.info.memory;
    const last = this.memRuns[this.memRuns.length - 1];
    if (last && last.run === this.runs) return;
    this.memRuns.push({ run: this.runs, geometries: mem.geometries, textures: mem.textures, map: this.ctx.world.currentMap.id });
  }

  // =============================================================
  //  Informe
  // =============================================================
  buildReport(reason) {
    const fps = [...this.fpsSamples].sort((a, b) => a - b);
    const avg = fps.length ? fps.reduce((s, v) => s + v, 0) / fps.length : 0;
    const p1 = fps.length ? fps[Math.floor(fps.length * 0.01)] : 0;
    // Crecimiento de memoria GPU: compara partidas en el mismo mapa (cada mapa carga sus recursos)
    const byMap = new Map();
    for (const m of this.memRuns) {
      if (!byMap.has(m.map)) byMap.set(m.map, []);
      byMap.get(m.map).push(m);
    }
    // La primera partida en cada mapa llena cachés acotadas (geometrías de cada tipo de
    // soldado, texturas del mapa...): se compara a partir de la segunda visita.
    const leaks = [];
    for (const [map, list] of byMap) {
      if (list.length < 3) continue;
      const first = list[1], last = list[list.length - 1];
      const dg = last.geometries - first.geometries, dt = last.textures - first.textures;
      if (dg > 25 || dt > 5) leaks.push({ map, geometries: `${first.geometries} → ${last.geometries}`, textures: `${first.textures} → ${last.textures}` });
    }
    const problems = this.events
      .filter((e) => e.kind === 'error' || e.kind === 'stall' || e.kind === 'warn')
      .map((e) => ({ t: e.t, tipo: e.kind, mensaje: e.message }));
    for (const l of leaks) problems.push({ t: '-', tipo: 'memoria', mensaje: `Crecimiento en ${l.map}: geo ${l.geometries}, tex ${l.textures}` });
    const ok = this.counts.error === 0 && this.counts.stall === 0 && leaks.length === 0;
    return {
      verdict: ok ? 'SIN PROBLEMAS DETECTADOS' : `${this.counts.error} ERRORES · ${this.counts.stall} BLOQUEOS · ${leaks.length} FUGAS`,
      ok,
      reason,
      seconds: Math.round(this.t),
      runs: this.runs,
      maxWave: this.maxWave,
      kills: this.totalKills,
      fps: { avg: Math.round(avg), low1: Math.round(p1), worstFrameMs: Math.round(this.worstFrame * 1000), longFrames: this.longFrames },
      peaks: this.peaks,
      memory: this.memRuns,
      counts: this.counts,
      problems,
      events: this.events,
    };
  }

  renderPanel(final) {
    const r = final ? this.lastReport : null;
    const c = this.ctx;
    const lines = final
      ? [
        `<div class="at-title">TEST AUTOMÁTICO · RESULTADO</div>${r.verdict}`,
        `Duración ${r.seconds}s · partidas ${r.runs} · oleada máx ${r.maxWave}`,
        `FPS medio ${r.fps.avg} · 1% bajo ${r.fps.low1} · peor frame ${r.fps.worstFrameMs} ms`,
        ...r.problems.slice(0, 6).map((p) => `· [${p.tipo}] ${p.mensaje}`),
        'Informe completo: consola o warchipsTest.report()',
      ]
      : [
        `<div class="at-title">TEST AUTOMÁTICO · F8 DETIENE</div>${Math.round(this.t)}s / ${this.o.minutes * 60}s · x${this.o.speed}`,
        `Estado ${c.fsm.state} · oleada ${c.waves.wave} (${c.waves.state}${c.waves.locked ? ', bloqueada' : ''})`,
        `Enemigos ${c.enemies.count} · fichas ${c.game.coins} · partidas ${this.runs}`,
        `Errores ${this.counts.error} · bloqueos ${this.counts.stall} · avisos ${this.counts.warn}`,
      ];
    this.panel.innerHTML = lines.join('\n');
    if (final) {
      clearTimeout(this._hideT);
      this._hideT = setTimeout(() => { if (!this.active) this.panel.classList.add('hidden'); }, 20000);
    }
  }
}
