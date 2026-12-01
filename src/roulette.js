// =============================================================
//  Roulette: casino de campaña entre oleadas (solo fichas virtuales).
//   - Ruleta neón sobre fondo militar (canvas 2D de alta densidad + UI HTML).
//   - Apuestas: Color (Rojo/Negro x2), Zona de Premios, Pleno (1-14),
//     Jackpot 777, Pérdida Total y Trampa (modificador en la siguiente oleada).
//   - Física visual de giro, rebote de bolita, casi-ganes con suspense,
//     tic-tic sincronizado, luces, partículas, screen shake, racha de
//     victorias y "DOBLAR O NADA".
// =============================================================

import { CONFIG } from './config.js';
import { initAudio, sfx } from './audio.js';

const TAU = Math.PI * 2;
const mod2Pi = (a) => ((a % TAU) + TAU) % TAU;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// =============================================================
//  Distribución de las casillas de la ruleta (24 base / 28 expandida)
// =============================================================
const BASE_SLOTS = [
  { kind: 'jackpot', color: 'jackpot', label: '777',    short: '777 ★', icon: '★' },
  { kind: 'number',  color: 'red',     num: 1,  label: '1',  short: '1' },
  { kind: 'number',  color: 'black',   num: 2,  label: '2',  short: '2' },
  { kind: 'prize',   color: 'prize',   prizeId: 'heal',    label: 'CURA',   short: '❤️' },
  { kind: 'number',  color: 'red',     num: 3,  label: '3',  short: '3' },
  { kind: 'number',  color: 'black',   num: 4,  label: '4',  short: '4' },
  { kind: 'trap',    color: 'trap',    label: 'TRAMPA', short: '☣', icon: '☣' },
  { kind: 'number',  color: 'red',     num: 5,  label: '5',  short: '5' },
  { kind: 'number',  color: 'black',   num: 6,  label: '6',  short: '6' },
  { kind: 'prize',   color: 'prize',   prizeId: 'ammo',    label: 'MUN.',   short: '📦' },
  { kind: 'number',  color: 'red',     num: 7,  label: '7',  short: '7' },
  { kind: 'number',  color: 'black',   num: 8,  label: '8',  short: '8' },
  { kind: 'loss',    color: 'loss',    label: 'PIERDE', short: '💀', icon: '💀' },
  { kind: 'number',  color: 'red',     num: 9,  label: '9',  short: '9' },
  { kind: 'number',  color: 'black',   num: 10, label: '10', short: '10' },
  { kind: 'prize',   color: 'prize',   prizeId: 'shield',  label: 'ESCUDO', short: '🛡️' },
  { kind: 'number',  color: 'red',     num: 11, label: '11', short: '11' },
  { kind: 'number',  color: 'black',   num: 12, label: '12', short: '12' },
  { kind: 'trap',    color: 'trap',    label: 'TRAMPA', short: '☣', icon: '☣' },
  { kind: 'prize',   color: 'prize',   prizeId: 'buff',    label: 'POT.',   short: '⚡' },
  { kind: 'prize',   color: 'prize',   prizeId: 'perk',    label: 'PERK',   short: '🧬' },
  { kind: 'number',  color: 'red',     num: 13, label: '13', short: '13' },
  { kind: 'number',  color: 'black',   num: 14, label: '14', short: '14' },
  { kind: 'loss',    color: 'loss',    label: 'PIERDE', short: '💀', icon: '💀' },
  { kind: 'prize',   color: 'prize',   prizeId: 'upgrade', label: 'MEJORA', short: '🔧' },
];

function buildWheelSlots(expanded) {
  const list = BASE_SLOTS.map((s) => ({ ...s }));
  if (expanded) {
    const exp = CONFIG.roulette.expanded;
    list.splice(12, 0, { kind: 'jackpot', color: 'jackpot', label: '777', short: '777 ★', icon: '★' });
    list.splice(19, 0, { kind: 'prize', color: 'prize', prizeId: exp.extraPrizeId || 'upgrade', label: 'MEJORA', short: '🔧' });
    list.splice(24, 0,
      { kind: 'number', color: 'red', num: 15, label: '15', short: '15' },
      { kind: 'number', color: 'black', num: 16, label: '16', short: '16' }
    );
  }
  return list.map((s, index) => ({ ...s, index }));
}

let WHEEL_SLOTS = buildWheelSlots(false);
let N_SLOTS = WHEEL_SLOTS.length;
let SLOT_ARC = TAU / N_SLOTS;
let NUMBERS_BY_COLOR = WHEEL_SLOTS
  .filter((s) => s.kind === 'number')
  .map((s) => ({ num: s.num, color: s.color, index: s.index }));

// =============================================================
//  Utilidades de sorteo ponderado
// =============================================================
function pickWeighted(items) {
  const total = items.reduce((s, [, w]) => s + Math.max(0, w), 0);
  if (total <= 0) return items[0][0];
  let r = Math.random() * total;
  for (const [val, w] of items) {
    r -= Math.max(0, w);
    if (r <= 0) return val;
  }
  return items[0][0];
}

function slotWeight(slot, ctx = {}) {
  const cfg = CONFIG.roulette;
  const W = cfg.weights;
  const bad = ctx.badMul ?? 1;
  if (slot.kind === 'number') {
    const count = NUMBERS_BY_COLOR.filter((n) => n.color === slot.color).length || 7;
    return (slot.color === 'red' ? W.red : W.black) / count;
  }
  if (slot.kind === 'prize') {
    const prizes = cfg.prizes;
    const sumP = Object.values(prizes).reduce((s, p) => s + p.weight, 0) || 1;
    return W.prize * ((prizes[slot.prizeId]?.weight ?? 1) / sumP);
  }
  if (slot.kind === 'loss') return bad * W.loss / (WHEEL_SLOTS.filter((s) => s.kind === 'loss').length || 2);
  if (slot.kind === 'trap') return bad * W.trap / (WHEEL_SLOTS.filter((s) => s.kind === 'trap').length || 2);
  if (slot.kind === 'jackpot') return W.jackpot * (ctx.jackpotMul ?? 1);
  return 1;
}

/** Texto pequeño bajo cada tipo de apuesta. */
function betTypeSub(id) {
  const P = CONFIG.roulette.payouts;
  switch (id) {
    case 'red': case 'black': return `Pago x${P.color}`;
    case 'even': case 'odd': return `Pago x${P.parity}`;
    case 'prize': return 'Botín + x1.8–x4';
    case 'pleno': return `Pago x${P.pleno}`;
    case 'chaos': return `💀/☣ x${P.chaos}`;
    case 'jackpot': return `Solo 777 x${P.jackpotDirect}`;
  }
  return '';
}

// =============================================================
//  Curvas de animación física de la rueda y la bolita
// =============================================================
function wheelProgress(t, dur) {
  const accelT = Math.min(0.42, dur * 0.12);
  // Integral analítica de: subida sinusoidal [0..accelT] + frenada polinómica [accelT..dur]
  const p = 2.35;
  const aArea = accelT * (2 / Math.PI);
  const decDur = Math.max(0.1, dur - accelT);
  const dArea = decDur / (p + 1);
  const total = aArea + dArea;
  if (t <= 0) return 0;
  if (t >= dur) return 1;
  if (t <= accelT) {
    const u = t / accelT;
    return ((accelT * (2 / Math.PI)) * (1 - Math.cos(u * Math.PI * 0.5))) / total;
  }
  const rem = 1 - (t - accelT) / decDur;
  const dProg = dArea * (1 - Math.pow(rem, p + 1));
  return (aArea + dProg) / total;
}

// =============================================================
//  Sistema de Ruleta
// =============================================================
export class RouletteSystem {
  /**
   * @param {{ effects: import('./effects.js').Effects, ui: import('./ui.js').UI }} deps
   */
  constructor({ effects, ui }) {
    this.effects = effects;
    this.ui = ui;

    // Callbacks hacia main.js
    this.getCoins = () => 0;
    this.onSpend = null;          // (amount) => boolean
    this.onAddCoins = null;       // (amount) => void
    this.onPrize = null;          // (prizeId, prizeCfg) => string (texto detalle)
    this.onTrap = null;           // (trapCfg) => void
    this.onHistoryChange = null;  // (history) => void
    this.onClose = null;          // ({ skipped }) => void
    this.onSpinResolved = null;   // ({ outcome, stake, chipsWon, jackpot }) => void
    this.onCoopBet = null;        // ({ betType, betNumber, stake, mods }) => void
    this.onCoopReady = null;      // () => void
    this.coopMode = false;
    this.coopLocked = false;
    this.coopReady = false;
    this.coopTimer = 0;
    this.coopBets = [];
    this.coopTrapIdx = null;
    this.expanded = false;
    this.playerLevel = 1;         // desbloquea modificadores
    this.jackpotMul = 1;          // Hora del jackpot
    this.mods = new Set();        // modificadores elegidos para la próxima tirada
    this.spinMods = new Set();    // modificadores de la tirada en curso

    // Estado de sesión
    this.isOpen = false;
    this.pausedHidden = false;
    this.wave = 0;
    this.streak = 0;
    this.history = [];

    // Estado de apuesta actual
    this.phase = 'bet';           // 'bet' | 'spin' | 'summary' | 'double_bet'
    this.betType = 'red';         // 'red' | 'black' | 'prize' | 'pleno'
    this.betNumber = 7;
    this.betAmount = 10;
    this.pendingChips = 0;
    this.doublesUsed = 0;
    this.activeStake = 0;

    // Estado de la rueda / animación
    this.wheelAngle = 0;
    this.ballAngle = -Math.PI / 2;
    this.ballRadiusNorm = 0.875;
    this.spinState = null;
    this.flashSlot = -1;
    this.flashTimer = 0;
    this.settledSlot = -1;
    this.particles = [];
    this.time = 0;

    this.buildDOM();
    this.bindEvents();
    this.resizeCanvas();
  }

  get spinning() {
    return this.phase === 'spin';
  }

  get streakMultiplier() {
    const s = CONFIG.roulette.streak;
    return Math.min(s.maxMultiplier, 1 + this.streak * s.bonusPerWin);
  }

  // =============================================================
  //  Construcción del DOM
  // =============================================================
  buildDOM() {
    const root = (this.root = document.createElement('div'));
    root.className = 'roulette-overlay hidden';
    root.innerHTML = `
      <div class="roulette-rain"></div>
      <div class="roulette-stage">
        <div class="roulette-header">
          <div class="rl-title-block">
            <div class="rl-kicker">CASINO DE CAMPAÑA // SECTOR 777</div>
            <h2 class="rl-title">RULETA TÁCTICA — OLEADA <span id="rl-wave">1</span> SUPERADA</h2>
          </div>
          <div class="rl-status-pills">
            <div class="rl-wallet">
              <span class="chip-icon"></span>
              <div>
                <div class="rl-tag">FICHAS</div>
                <b id="rl-coins">0</b>
              </div>
            </div>
            <div class="rl-streak" id="rl-streak-box">
              <div class="rl-tag">RACHA</div>
              <b id="rl-streak-val">x1.00</b>
            </div>
            <button type="button" id="rl-btn-skip" class="rl-skip-btn">SALTAR Y SEGUIR ▸</button>
          </div>
        </div>

        <div class="roulette-body">
          <!-- Columna izquierda: rueda + historial -->
          <div class="rl-wheel-col">
            <div class="rl-wheel-wrap">
              <canvas id="rl-canvas"></canvas>
              <div class="rl-live-readout" id="rl-readout">ELIGE TU APUESTA</div>
            </div>
            <div class="rl-history-bar">
              <span class="rl-tag">ÚLTIMAS TIRADAS</span>
              <div class="rl-history-list" id="rl-history"></div>
            </div>
          </div>

          <!-- Columna derecha: apuestas o resumen -->
          <div class="rl-panel">
            <div class="rl-coop-bar hidden" id="rl-coop-bar">
              <div class="rl-coop-head">
                <span>APUESTAS DEL EQUIPO</span>
                <b id="rl-coop-timer">15s</b>
              </div>
              <div class="rl-coop-bets" id="rl-coop-bets"></div>
            </div>
            <!-- Panel de apuesta -->
            <div id="rl-bet-view">
              <div class="rl-double-banner hidden" id="rl-double-banner">
                <span>🎲 DOBLAR O NADA</span>
                <b id="rl-double-info">EN JUEGO: 0 FICHAS</b>
              </div>

              <div class="rl-section-label">1. TIPO DE APUESTA</div>
              <div class="rl-bet-types" id="rl-bet-types">
                ${CONFIG.roulette.betTypes.map((b) => `
                <button type="button" class="rl-type-btn" data-type="${b.id}">
                  <span class="rl-dot ${b.dot}">${b.icon ?? ''}</span>
                  <div><b>${b.label}</b><small>${betTypeSub(b.id)}</small></div>
                </button>`).join('')}
              </div>

              <!-- Rejilla de números para Pleno -->
              <div class="rl-pleno-box hidden" id="rl-pleno-box">
                <div class="rl-tag">ELIGE NÚMERO (1–14)</div>
                <div class="rl-num-grid" id="rl-num-grid"></div>
              </div>

              <!-- Leyenda compacta de la Zona de Premios / Especiales -->
              <div class="rl-legend" id="rl-legend"></div>

              <!-- Selector de fichas -->
              <div id="rl-wager-section">
                <div class="rl-section-label">2. CANTIDAD DE FICHAS</div>
                <div class="rl-wager-row">
                  <button type="button" class="rl-step" data-delta="-${CONFIG.roulette.stepLarge}">-${CONFIG.roulette.stepLarge}</button>
                  <button type="button" class="rl-step" data-delta="-${CONFIG.roulette.stepSmall}">-${CONFIG.roulette.stepSmall}</button>
                  <div class="rl-bet-display">
                    <span id="rl-bet-amount">10</span>
                    <small>FICHAS</small>
                  </div>
                  <button type="button" class="rl-step" data-delta="${CONFIG.roulette.stepSmall}">+${CONFIG.roulette.stepSmall}</button>
                  <button type="button" class="rl-step" data-delta="${CONFIG.roulette.stepLarge}">+${CONFIG.roulette.stepLarge}</button>
                </div>
                <div class="rl-quick-row">
                  <button type="button" class="rl-quick" data-pct="0.1">10 %</button>
                  <button type="button" class="rl-quick" data-pct="0.5">50 %</button>
                  <button type="button" class="rl-quick" data-pct="1">TODO</button>
                </div>
              </div>

              <div id="rl-mods-section">
                <div class="rl-section-label">3. MODIFICADORES (OPCIONAL)</div>
                <div class="rl-mods" id="rl-mods">
                  ${Object.entries(CONFIG.roulette.modifiers).map(([id, m]) => `
                  <button type="button" class="rl-mod-btn" data-mod="${id}" title="${m.desc}">
                    <span class="rl-mod-icon">${m.icon}</span>
                    <div><b>${m.label}</b><small>${m.costPct ? `+${Math.round(m.costPct * 100)}% coste` : 'sin coste'}</small></div>
                    <span class="rl-mod-lock">🔒 NV ${m.unlockLevel}</span>
                  </button>`).join('')}
                </div>
              </div>

              <div class="rl-payout-preview" id="rl-payout-preview"></div>
              <div class="rl-no-chips hidden" id="rl-no-chips">
                SIN FICHAS DISPONIBLES — PASA A LA SIGUIENTE OLEADA
              </div>

              <button type="button" id="rl-btn-spin" class="rl-cta primary">🎰 GIRAR RULETA</button>
            </div>

            <!-- Panel de resumen tras la tirada -->
            <div id="rl-summary-view" class="hidden">
              <div class="rl-res-badge" id="rl-res-badge">RESULTADO</div>
              <h3 class="rl-res-title" id="rl-res-title">¡VICTORIA!</h3>
              <p class="rl-res-sub" id="rl-res-sub"></p>

              <div class="rl-res-cards" id="rl-res-cards"></div>

              <div class="rl-res-actions">
                <button type="button" id="rl-btn-double" class="rl-cta double hidden">🎲 DOBLAR O NADA</button>
                <button type="button" id="rl-btn-collect" class="rl-cta primary">▶ SIGUIENTE OLEADA</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(root);

    this.stage = root.querySelector('.roulette-stage');
    this.rain = root.querySelector('.roulette-rain');
    this.canvas = root.querySelector('#rl-canvas');
    this.g = this.canvas.getContext('2d');
    this.el = {
      wave: root.querySelector('#rl-wave'),
      coins: root.querySelector('#rl-coins'),
      streakBox: root.querySelector('#rl-streak-box'),
      streakVal: root.querySelector('#rl-streak-val'),
      btnSkip: root.querySelector('#rl-btn-skip'),
      readout: root.querySelector('#rl-readout'),
      history: root.querySelector('#rl-history'),
      betView: root.querySelector('#rl-bet-view'),
      coopBar: root.querySelector('#rl-coop-bar'),
      coopTimer: root.querySelector('#rl-coop-timer'),
      coopBets: root.querySelector('#rl-coop-bets'),
      summaryView: root.querySelector('#rl-summary-view'),
      doubleBanner: root.querySelector('#rl-double-banner'),
      doubleInfo: root.querySelector('#rl-double-info'),
      betTypes: root.querySelector('#rl-bet-types'),
      plenoBox: root.querySelector('#rl-pleno-box'),
      numGrid: root.querySelector('#rl-num-grid'),
      legend: root.querySelector('#rl-legend'),
      wagerSection: root.querySelector('#rl-wager-section'),
      betAmount: root.querySelector('#rl-bet-amount'),
      payoutPreview: root.querySelector('#rl-payout-preview'),
      mods: root.querySelector('#rl-mods'),
      modsSection: root.querySelector('#rl-mods-section'),
      noChips: root.querySelector('#rl-no-chips'),
      btnSpin: root.querySelector('#rl-btn-spin'),
      resBadge: root.querySelector('#rl-res-badge'),
      resTitle: root.querySelector('#rl-res-title'),
      resSub: root.querySelector('#rl-res-sub'),
      resCards: root.querySelector('#rl-res-cards'),
      btnDouble: root.querySelector('#rl-btn-double'),
      btnCollect: root.querySelector('#rl-btn-collect'),
    };

    // Rellenar botones de números (1-14 o 1-16 si está expandida)
    this.rebuildNumberGrid();
    this.plenoBoxTitle = root.querySelector('#rl-pleno-box .rl-tag');
    this.plenoPayoutLabel = root.querySelector('.rl-type-btn[data-type="pleno"] small');

    // Leyenda de premios especiales
    const prizesHtml = Object.values(CONFIG.roulette.prizes)
      .map((p) => `<span style="color:${p.color}">${p.icon} ${p.short} x${p.payout}</span>`)
      .join('');
    this.el.legend.innerHTML = `
      <div class="rl-legend-row">${prizesHtml}</div>
      <div class="rl-legend-row specials">
        <span style="color:#ffd23a">★ JACKPOT x${CONFIG.roulette.payouts.jackpot}+Arma (x${CONFIG.roulette.payouts.jackpotDirect} directo)</span>
        <span style="color:#ff5555">💀 PIERDE</span>
        <span style="color:#b8ff3a">☣ TRAMPA (CAOS x${CONFIG.roulette.payouts.chaos})</span>
      </div>`;
  }

  /** Nivel del jugador: desbloquea modificadores de tirada. */
  setPlayerLevel(level) {
    this.playerLevel = level;
    for (const id of [...this.mods]) if (!this.isModUnlocked(id)) this.mods.delete(id);
    if (this.isOpen) this.syncUI();
  }

  isModUnlocked(id) {
    return this.playerLevel >= (CONFIG.roulette.modifiers[id]?.unlockLevel ?? 99);
  }

  /** Hora del jackpot: multiplica el peso de las casillas 777. */
  setJackpotMul(m) {
    this.jackpotMul = m;
  }

  /** Fichas extra que cuestan los modificadores activos para una apuesta. */
  modsCost(stake) {
    let pct = 0;
    for (const id of this.mods) pct += CONFIG.roulette.modifiers[id]?.costPct ?? 0;
    return Math.ceil(stake * pct);
  }

  /** Multiplicador de pago de una apuesta ganadora según el tipo. */
  basePayout(slot) {
    const cfg = CONFIG.roulette;
    if (slot.kind === 'jackpot') return this.betType === 'jackpot' ? cfg.payouts.jackpotDirect : cfg.payouts.jackpot;
    if (this.betType === 'pleno') return this.expanded ? cfg.expanded.plenoPayout : cfg.payouts.pleno;
    if (this.betType === 'even' || this.betType === 'odd') return cfg.payouts.parity;
    if (this.betType === 'chaos') return cfg.payouts.chaos;
    return cfg.payouts.color;
  }

  /** Activa o desactiva la ruleta expandida (28 casillas, desbloqueable en Arsenal). */
  setExpanded(on) {
    // Subir de nivel con la ruleta abierta (por el XP de una tirada) no debe cambiar
    // la rueda bajo la bolita: se aplica al cerrar.
    if (this.isOpen) {
      this._pendingExpanded = Boolean(on);
      return;
    }
    this._pendingExpanded = undefined;
    if (this.expanded === Boolean(on) && this.el?.numGrid?.childElementCount) return;
    this.expanded = Boolean(on);
    WHEEL_SLOTS = buildWheelSlots(this.expanded);
    N_SLOTS = WHEEL_SLOTS.length;
    SLOT_ARC = TAU / N_SLOTS;
    NUMBERS_BY_COLOR = WHEEL_SLOTS
      .filter((s) => s.kind === 'number')
      .map((s) => ({ num: s.num, color: s.color, index: s.index }));
    if (!NUMBERS_BY_COLOR.some((n) => n.num === this.betNumber)) {
      this.betNumber = 7;
    }
    this.rebuildNumberGrid();
    if (this.plenoBoxTitle) {
      this.plenoBoxTitle.textContent = `ELIGE NÚMERO (1–${NUMBERS_BY_COLOR.length})`;
    }
    if (this.plenoPayoutLabel) {
      const pay = this.expanded ? CONFIG.roulette.expanded.plenoPayout : CONFIG.roulette.payouts.pleno;
      this.plenoPayoutLabel.textContent = `Pago x${pay}`;
    }
  }

  rebuildNumberGrid() {
    if (!this.el?.numGrid) return;
    this.el.numGrid.innerHTML = NUMBERS_BY_COLOR.map((n) => `
      <button type="button" class="rl-num-btn ${n.color}" data-num="${n.num}">${n.num}</button>
    `).join('');
  }

  resizeCanvas() {
    const size = 440;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = size * dpr;
    this.canvas.height = size * dpr;
    this.canvasSize = size;
    this.dpr = dpr;
  }

  // =============================================================
  //  Eventos UI
  // =============================================================
  bindEvents() {
    window.addEventListener('resize', () => this.resizeCanvas());

    // Hover sfx en botones de la ruleta
    this.root.addEventListener('mouseover', (e) => {
      const btn = e.target.closest('button');
      if (!btn || btn.disabled || btn === this._hoverBtn) return;
      this._hoverBtn = btn;
      sfx.uiHover();
    });
    this.root.addEventListener('mouseout', (e) => {
      const btn = e.target.closest('button');
      if (btn && btn === this._hoverBtn) this._hoverBtn = null;
    });

    // Tipo de apuesta
    this.el.betTypes.addEventListener('click', (e) => {
      const btn = e.target.closest('.rl-type-btn');
      if (!btn || btn.disabled || this.spinning) return;
      initAudio();
      sfx.uiClick();
      this.betType = btn.dataset.type;
      this.syncUI();
    });

    // Modificadores
    this.el.mods.addEventListener('click', (e) => {
      const btn = e.target.closest('.rl-mod-btn');
      if (!btn || btn.disabled || this.spinning || this.phase === 'double_bet') return;
      initAudio();
      const id = btn.dataset.mod;
      if (this.mods.has(id)) this.mods.delete(id); else this.mods.add(id);
      sfx.uiClick();
      this.syncUI();
    });

    // Número pleno
    this.el.numGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('.rl-num-btn');
      if (!btn || this.spinning) return;
      initAudio();
      sfx.uiClick();
      this.betNumber = Number(btn.dataset.num);
      this.betType = 'pleno';
      this.syncUI();
    });

    // Botones +/-
    this.root.querySelectorAll('.rl-step').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (this.spinning || this.phase === 'double_bet') return;
        initAudio();
        const delta = Number(btn.dataset.delta);
        const coins = this.getCoins();
        if (coins <= 0) { sfx.denied(); return; }
        this.betAmount = clamp(this.betAmount + delta, CONFIG.roulette.minBet, coins);
        sfx.uiClick();
        this.syncUI();
      });
    });

    // Botones rápidos 10% / 50% / TODO
    this.root.querySelectorAll('.rl-quick').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (this.spinning || this.phase === 'double_bet') return;
        initAudio();
        const coins = this.getCoins();
        if (coins <= 0) { sfx.denied(); return; }
        const pct = Number(btn.dataset.pct);
        this.betAmount = clamp(Math.max(1, Math.round(coins * pct)), CONFIG.roulette.minBet, coins);
        sfx.uiClick();
        this.syncUI();
      });
    });

    // Girar (o confirmar apuesta en cooperativo)
    this.el.btnSpin.addEventListener('click', () => {
      if (this.spinning) return;
      initAudio();
      if (this.coopMode) {
        this.submitCoopBet();
        return;
      }
      this.startSpin();
    });

    // Saltar ruleta
    this.el.btnSkip.addEventListener('click', () => {
      if (this.spinning) return;
      initAudio();
      sfx.uiBack();
      if (this.coopMode) {
        this.submitCoopBet({ skip: true });
        return;
      }
      this.close(true);
    });

    // Doblar o nada
    this.el.btnDouble.addEventListener('click', () => {
      if (this.coopMode || this.spinning || this.pendingChips <= 0) return;
      if (this.doublesUsed >= CONFIG.roulette.maxDoubles) return;
      initAudio();
      sfx.uiClick();
      this.enterDoubleBet();
    });

    // Cobrar y pasar a la siguiente oleada
    this.el.btnCollect.addEventListener('click', () => {
      if (this.spinning) return;
      initAudio();
      sfx.uiClick();
      if (this.coopMode) {
        if (!this.coopReady) {
          this.coopReady = true;
          this.onCoopReady?.();
          this.syncUI();
        }
        return;
      }
      this.close(false);
    });
  }

  // =============================================================
  //  Ciclo de vida (abrir / cerrar / reiniciar / pausa)
  // =============================================================
  open(wave) {
    if (this.isOpen) return;
    this.coopMode = false;
    this.coopLocked = false;
    this.coopReady = false;
    this.coopTrapIdx = null;
    this.isOpen = true;
    this.pausedHidden = false;
    this.wave = wave;
    this.phase = 'bet';
    this.pendingChips = 0;
    this.doublesUsed = 0;
    this.activeStake = 0;
    this.spinState = null;
    this.settledSlot = -1;
    this.ballRadiusNorm = 0.875;
    this.particles.length = 0;
    this.rain.innerHTML = '';

    const coins = this.getCoins();
    this.betAmount = coins > 0 ? clamp(Math.max(1, Math.round(coins * 0.2)), CONFIG.roulette.minBet, coins) : 0;
    if (!CONFIG.roulette.betTypes.some((b) => b.id === this.betType)) this.betType = 'red';
    for (const id of [...this.mods]) if (!this.isModUnlocked(id)) this.mods.delete(id);

    this.root.className = 'roulette-overlay';
    this.el.readout.textContent = coins > 0 ? 'ELIGE TU APUESTA' : 'SIN FICHAS DISPONIBLES';
    this.syncUI();
    sfx.rouletteOpen();
  }

  openCoop({ wave, durationS, expanded = false, jackpotMul = 1 }) {
    if (this.isOpen) this.closeCoop();
    this.setExpanded(Boolean(expanded));
    this.setJackpotMul(jackpotMul ?? 1);
    this.coopMode = true;
    this.coopLocked = false;
    this.coopReady = false;
    this.coopTimer = durationS;
    this.coopBets = [];
    this.coopTrapIdx = null;
    this.isOpen = true;
    this.pausedHidden = false;
    this.wave = wave;
    this.phase = 'bet';
    this.pendingChips = 0;
    this.doublesUsed = 0;
    this.activeStake = 0;
    this.spinState = null;
    this.settledSlot = -1;
    this.ballRadiusNorm = 0.875;
    this.particles.length = 0;
    this.rain.innerHTML = '';

    const coins = this.getCoins();
    this.betAmount = coins > 0 ? clamp(Math.max(1, Math.round(coins * 0.2)), CONFIG.roulette.minBet, coins) : 0;
    if (!CONFIG.roulette.betTypes.some((b) => b.id === this.betType)) this.betType = 'red';
    for (const id of [...this.mods]) if (!this.isModUnlocked(id)) this.mods.delete(id);

    this.root.className = 'roulette-overlay';
    this.el.readout.textContent = coins > 0 ? 'ELIGE TU APUESTA DEL EQUIPO' : 'SIN FICHAS · OBSERVA LA TIRADA';
    this.syncUI();
    sfx.rouletteOpen();
  }

  submitCoopBet({ skip = false } = {}) {
    if (!this.coopMode || this.coopLocked || this.phase !== 'bet') return;
    if (skip || this.getCoins() <= 0 || this.betAmount <= 0) {
      this.coopLocked = true;
      this.activeStake = 0;
      this.spinMods = new Set();
      this.onCoopBet?.({ betType: this.betType, betNumber: this.betNumber, stake: 0, mods: [] });
      this.syncUI();
      return;
    }
    const stake = this.betAmount;
    const extra = this.modsCost(stake);
    if (!this.onSpend?.(stake + extra)) { sfx.denied(); return; }
    this.coopLocked = true;
    this.activeStake = stake;
    this.initialStake = stake;
    this.spinMods = new Set(this.mods);
    this.doublesUsed = 0;
    this.pendingChips = 0;
    this.onCoopBet?.({ betType: this.betType, betNumber: this.betNumber, stake, mods: [...this.mods] });
    this.syncUI();
  }

  updateCoopBets({ timer, bets }) {
    if (!this.coopMode) return;
    if (typeof timer === 'number') this.coopTimer = timer;
    if (Array.isArray(bets)) this.coopBets = bets;
    this.renderCoopBar();
  }

  renderCoopBar() {
    if (!this.el?.coopBar) return;
    this.el.coopBar.classList.toggle('hidden', !this.coopMode);
    if (!this.coopMode) return;
    this.el.coopTimer.textContent = `${Math.max(0, Math.ceil(this.coopTimer))}s`;
    const LABELS = { red: 'ROJO', black: 'NEGRO', even: 'PAR', odd: 'IMPAR', prize: 'PREMIOS', chaos: 'CAOS', jackpot: '777' };
    this.el.coopBets.innerHTML = this.coopBets.map((b) => {
      const betTxt = b.stake > 0
        ? `${b.betType === 'pleno' ? `#${b.betNumber}` : (LABELS[b.betType] ?? b.betType)} · ${b.stake}`
        : (b.ready ? 'SALTA' : 'PENSANDO…');
      return `<div class="rl-coop-pill ${b.ready ? 'ready' : ''}" style="--pc:${b.color}">
        <span class="rl-coop-dot"></span>
        <b>${b.name}</b>
        <small>${betTxt}${b.ready ? ' ✓' : ''}</small>
      </div>`;
    }).join('');
  }

  rollCoopOutcome() {
    const { target, nearMissDir } = this.rollOutcome();
    const trapIdx = target.kind === 'trap' ? Math.floor(Math.random() * CONFIG.roulette.traps.length) : -1;
    const wheelDelta = (4 + Math.random() * 1.8) * TAU;
    const relLaps = 6 + Math.floor(Math.random() * 2);
    return { slotIndex: target.index, nearMissDir, wheelDelta, relLaps, trapIdx };
  }

  startForcedSpin({ slotIndex, nearMissDir = 0, wheelDelta = 4.5 * TAU, relLaps = 6, trapIdx = -1 }) {
    const target = WHEEL_SLOTS[slotIndex] ?? WHEEL_SLOTS[0];
    this.coopLocked = true;
    this.coopTrapIdx = trapIdx >= 0 ? trapIdx : null;
    this.phase = 'spin';
    this.settledSlot = -1;
    const anim = CONFIG.roulette.animation;
    const nearMiss = nearMissDir !== 0;
    const duration = anim.spinDuration + (nearMiss ? anim.nearMissExtra : 0);
    const wheelStart = this.wheelAngle;
    const relStart = mod2Pi(this.ballAngle - wheelStart);
    const relTarget = (target.index + 0.5) * SLOT_ARC;
    const relTravel = relLaps * TAU + mod2Pi(relStart - relTarget);

    this.spinState = {
      t: 0,
      duration,
      target,
      nearMiss,
      nearMissDir,
      wheelStart,
      wheelDelta,
      relStart,
      relTravel,
      lastSlot: -1,
      bouncedStage: 0,
      suspensePlayed: false,
    };
    this.el.readout.textContent = 'GIRANDO PARA EL EQUIPO...';
    sfx.rouletteSpin();
    this.effects.addTrauma(0.12);
    this.syncUI();
  }

  closeCoop() {
    if (!this.isOpen) return;
    this.coopMode = false;
    this.coopLocked = false;
    this.coopReady = false;
    this.close(false);
  }

  /** Calcula el pago en fichas para una apuesta remota (autoridad del anfitrión). */
  computeCoopWin(slotIndex, bet) {
    if (!bet || bet.stake <= 0) return 0;
    const slot = WHEEL_SLOTS[slotIndex];
    if (!slot) return 0;
    const cfg = CONFIG.roulette;
    const stake = bet.stake;
    const mods = new Set(bet.mods || []);
    const mul = mods.has('highStakes') ? cfg.modifiers.highStakes.payoutMul : 1;

    if (slot.kind === 'jackpot') {
      const base = bet.betType === 'jackpot' ? cfg.payouts.jackpotDirect : cfg.payouts.jackpot;
      return Math.round(stake * base * mul) + cfg.jackpot.chips;
    }
    if ((slot.kind === 'loss' || slot.kind === 'trap') && bet.betType === 'chaos') {
      return Math.round(stake * cfg.payouts.chaos * mul);
    }
    if (slot.kind === 'prize' && bet.betType === 'prize') {
      const pCfg = cfg.prizes[slot.prizeId];
      return Math.round(stake * (pCfg?.payout ?? 2) * mul);
    }
    if (slot.kind === 'number') {
      const win = (bet.betType === 'red' && slot.color === 'red') ||
        (bet.betType === 'black' && slot.color === 'black') ||
        (bet.betType === 'even' && slot.num % 2 === 0) ||
        (bet.betType === 'odd' && slot.num % 2 === 1) ||
        (bet.betType === 'pleno' && slot.num === bet.betNumber);
      if (!win) return 0;
      const base = bet.betType === 'pleno'
        ? (this.expanded ? cfg.expanded.plenoPayout : cfg.payouts.pleno)
        : (bet.betType === 'even' || bet.betType === 'odd' ? cfg.payouts.parity : cfg.payouts.color);
      return Math.round(stake * base * mul);
    }
    if (mods.has('insurance')) return Math.floor(stake * cfg.modifiers.insurance.refund);
    return 0;
  }

  close(skipped = false) {
    if (!this.isOpen) return;
    // Asegurar entrega de fichas pendientes si el jugador cierra tras ganar
    if (this.pendingChips > 0) {
      this.onAddCoins?.(this.pendingChips);
      this.pendingChips = 0;
    }
    this.isOpen = false;
    this.pausedHidden = false;
    this.spinState = null;
    this.settledSlot = -1;
    this.ballRadiusNorm = 0.875;
    this.particles.length = 0;
    this.rain.innerHTML = '';
    this.root.classList.add('hidden');
    this.phase = 'bet';
    if (this._pendingExpanded !== undefined) this.setExpanded(this._pendingExpanded);
    this.onClose?.({ skipped });
  }

  setHidden(hidden) {
    this.pausedHidden = hidden;
    if (this.isOpen) this.root.classList.toggle('hidden', hidden);
  }

  reset() {
    this.coopMode = false;
    this.coopLocked = false;
    this.coopReady = false;
    this.coopBets = [];
    this.coopTrapIdx = null;
    this.isOpen = false;
    this.pausedHidden = false;
    this.phase = 'bet';
    this.streak = 0;
    this.history = [];
    this.pendingChips = 0;
    this.doublesUsed = 0;
    this.spinState = null;
    this.settledSlot = -1;
    this.ballRadiusNorm = 0.875;
    this.particles.length = 0;
    this.rain.innerHTML = '';
    this.root.classList.add('hidden');
    if (this._pendingExpanded !== undefined) this.setExpanded(this._pendingExpanded);
    this.onHistoryChange?.(this.history);
  }

  // =============================================================
  //  Sincronización de UI
  // =============================================================
  syncUI() {
    const cfg = CONFIG.roulette;
    const coins = this.getCoins();
    const isDouble = this.phase === 'double_bet';
    // Tras perder, la apuesta elegida puede superar las fichas que quedan
    if (this.phase === 'bet') {
      if (coins <= 0) this.betAmount = 0;
      else this.betAmount = clamp(this.betAmount || cfg.minBet, Math.min(cfg.minBet, coins), coins);
    }
    const stake = isDouble ? this.activeStake : this.betAmount;

    this.el.wave.textContent = this.wave;
    this.el.coins.textContent = coins + (this.pendingChips > 0 ? this.pendingChips : 0);
    this.el.streakVal.textContent = `x${this.streakMultiplier.toFixed(2)}`;
    this.el.streakBox.classList.toggle('hot', this.streak > 0);
    this.el.btnSkip.disabled = this.spinning || isDouble || this.pendingChips > 0;
    this.el.btnSkip.classList.toggle('hidden', isDouble || this.pendingChips > 0 || this.phase === 'summary');

    const showSummary = this.phase === 'summary';
    this.el.betView.classList.toggle('hidden', showSummary);
    this.el.summaryView.classList.toggle('hidden', !showSummary);
    this.renderCoopBar();

    const lockedCoop = this.coopMode && this.coopLocked;
    // En Doblar o Nada solo se elige Rojo o Negro y el bote es fijo
    this.el.doubleBanner.classList.toggle('hidden', !isDouble);
    if (isDouble) {
      this.el.doubleInfo.textContent = `EN JUEGO: ${stake} FICHAS (${this.doublesUsed}/${cfg.maxDoubles})`;
    }
    this.el.wagerSection.classList.toggle('hidden', isDouble);
    this.el.modsSection.classList.toggle('hidden', isDouble);
    for (const btn of this.el.mods.querySelectorAll('.rl-mod-btn')) {
      const id = btn.dataset.mod;
      const unlocked = this.isModUnlocked(id);
      btn.disabled = this.spinning || lockedCoop || !unlocked;
      btn.classList.toggle('locked', !unlocked);
      btn.classList.toggle('active', this.mods.has(id));
    }

    for (const btn of this.el.betTypes.querySelectorAll('.rl-type-btn')) {
      const t = btn.dataset.type;
      const lockedInDouble = isDouble && t !== 'red' && t !== 'black';
      btn.disabled = this.spinning || lockedCoop || lockedInDouble;
      btn.classList.toggle('active', t === this.betType);
    }

    this.el.plenoBox.classList.toggle('hidden', this.betType !== 'pleno' || isDouble);
    for (const btn of this.el.numGrid.querySelectorAll('.rl-num-btn')) {
      btn.disabled = this.spinning || lockedCoop;
      btn.classList.toggle('active', Number(btn.dataset.num) === this.betNumber);
    }

    this.el.betAmount.textContent = stake;

    const noChips = !isDouble && coins <= 0 && !lockedCoop;
    const extra = isDouble ? 0 : this.modsCost(stake);
    const cantAfford = !isDouble && !lockedCoop && stake + extra > coins;
    this.el.noChips.classList.toggle('hidden', !noChips);
    this.el.btnSkip.disabled = this.spinning || lockedCoop || isDouble || this.pendingChips > 0;
    this.el.btnSpin.disabled = this.spinning || lockedCoop || noChips || stake <= 0 || cantAfford;
    this.el.btnSpin.textContent = this.coopMode
      ? (lockedCoop ? '✓ APUESTA CONFIRMADA · ESPERANDO...' : (extra > 0 ? `✓ APOSTAR (${stake} + ${extra})` : `✓ APOSTAR (${stake} FICHAS)`))
      : isDouble
        ? `🎲 GIRAR DOBLE O NADA (${stake})`
        : extra > 0 ? `🎰 GIRAR (${stake} + ${extra} MODIF.)` : '🎰 GIRAR RULETA';

    // Vista previa de pago potencial
    if (noChips) {
      this.el.payoutPreview.textContent = '';
    } else {
      const mul = this.streakMultiplier * (this.mods.has('highStakes') && !isDouble ? cfg.modifiers.highStakes.payoutMul : 1);
      let text = '';
      if (this.betType === 'even' || this.betType === 'odd') {
        const win = Math.round(stake * cfg.payouts.parity * mul);
        text = `PREMIO ${this.betType === 'even' ? 'PAR' : 'IMPAR'}: +${win} FICHAS (x${cfg.payouts.parity})`;
      } else if (this.betType === 'chaos') {
        const win = Math.round(stake * cfg.payouts.chaos * mul);
        text = `CAOS (💀 o ☣): +${win} FICHAS (x${cfg.payouts.chaos}) · sin modificador de trampa`;
      } else if (this.betType === 'jackpot') {
        const win = Math.round(stake * cfg.payouts.jackpotDirect * mul);
        text = `777 DIRECTO: +${win} FICHAS (x${cfg.payouts.jackpotDirect}) + arma legendaria`;
      } else if (this.betType === 'red' || this.betType === 'black') {
        const win = Math.round(stake * cfg.payouts.color * mul);
        text = `PREMIO ESTIMADO: +${win} FICHAS (x${cfg.payouts.color}${mul > 1 ? ` × ${mul.toFixed(2)} racha` : ''})`;
      } else if (this.betType === 'pleno') {
        const pPay = this.expanded ? cfg.expanded.plenoPayout : cfg.payouts.pleno;
        const win = Math.round(stake * pPay * mul);
        text = `PREMIO PLENO #${this.betNumber}: +${win} FICHAS (x${pPay}${mul > 1 ? ` × ${mul.toFixed(2)} racha` : ''})`;
      } else {
        const minW = Math.round(stake * 1.8 * mul);
        const maxW = Math.round(stake * 4.0 * mul);
        text = `PREMIO TÁCTICO + ${minW}–${maxW} FICHAS`;
      }
      this.el.payoutPreview.textContent = text;
    }

    this.renderHistory();
  }

  renderHistory() {
    if (!this.history.length) {
      this.el.history.innerHTML = '<span class="rl-hist-empty">Sin tiradas aún</span>';
      return;
    }
    this.el.history.innerHTML = this.history.map((h) => `
      <span class="rl-hist-pill k-${h.kind} c-${h.color} ${h.won ? 'won' : ''}" title="${h.tooltip}">
        ${h.badge}
      </span>
    `).join('');
  }

  enterDoubleBet() {
    this.activeStake = this.pendingChips;
    this.pendingChips = 0;
    this.doublesUsed++;
    this.phase = 'double_bet';
    if (this.betType !== 'red' && this.betType !== 'black') this.betType = 'red';
    this.el.readout.textContent = 'DOBLAR O NADA: ELIGE COLOR';
    this.syncUI();
  }

  // =============================================================
  //  Lanzamiento de tirada y selección con near-miss
  // =============================================================
  rollOutcome() {
    const cfg = CONFIG.roulette;
    const M = cfg.modifiers;
    const ctx = {
      jackpotMul: this.jackpotMul,
      badMul: this.spinMods.has('highStakes') ? M.highStakes.badWeightMul : 1,
    };
    const loadedMul = this.spinMods.has('loaded') ? M.loaded.winWeightMul : 1;
    const weighted = WHEEL_SLOTS.map((s) => [s, slotWeight(s, ctx) * (this.doesSlotWin(s) ? loadedMul : 1)]);
    let target = pickWeighted(weighted);

    // Evaluar si la tirada resulta en fallo (para posible casi-gane dramático)
    const isWin = this.doesSlotWin(target);
    let nearMissDir = 0; // -1 o +1 indica hacia qué lado está la casilla que casi toca

    if (!isWin && target.kind !== 'trap' && target.kind !== 'loss' && this.betType !== 'chaos' && Math.random() < cfg.nearMissChance) {
      // Buscar una casilla emocionante para hacer casi-gane (JACKPOT o el Pleno del jugador)
      const teaseIdx = this.betType === 'pleno'
        ? (NUMBERS_BY_COLOR.find((n) => n.num === this.betNumber)?.index ?? 0)
        : 0; // JACKPOT en índice 0
      const leftIdx = (teaseIdx - 1 + N_SLOTS) % N_SLOTS;
      const rightIdx = (teaseIdx + 1) % N_SLOTS;
      const candidates = [
        { slot: WHEEL_SLOTS[leftIdx], dir: 1 },
        { slot: WHEEL_SLOTS[rightIdx], dir: -1 },
      ].filter((c) => !this.doesSlotWin(c.slot));

      if (candidates.length) {
        const pick = candidates[Math.floor(Math.random() * candidates.length)];
        target = pick.slot;
        nearMissDir = pick.dir;
      }
    }

    return { target, nearMissDir };
  }

  doesSlotWin(slot) {
    if (slot.kind === 'jackpot') return true;
    if (this.betType === 'chaos') return slot.kind === 'loss' || slot.kind === 'trap';
    if (slot.kind === 'loss' || slot.kind === 'trap') return false;
    if (this.betType === 'jackpot') return false;
    if (this.betType === 'even') return slot.kind === 'number' && slot.num % 2 === 0;
    if (this.betType === 'odd') return slot.kind === 'number' && slot.num % 2 === 1;
    if (this.betType === 'red') return slot.color === 'red';
    if (this.betType === 'black') return slot.color === 'black';
    if (this.betType === 'prize') return slot.kind === 'prize';
    if (this.betType === 'pleno') return slot.kind === 'number' && slot.num === this.betNumber;
    return false;
  }

  startSpin() {
    const isDouble = this.phase === 'double_bet';
    const stake = isDouble ? this.activeStake : this.betAmount;
    if (stake <= 0) { sfx.denied(); return; }

    if (!isDouble) {
      const extra = this.modsCost(stake);
      if (!this.onSpend?.(stake + extra)) { sfx.denied(); return; }
      this.spinMods = new Set(this.mods);
      this.initialStake = stake;
      this.activeStake = stake;
      this.doublesUsed = 0;
      this.pendingChips = 0;
    }

    if (isDouble) this.spinMods = new Set(); // Doblar o nada: sin modificadores
    this.phase = 'spin';
    this.settledSlot = -1;
    const { target, nearMissDir } = this.rollOutcome();
    const anim = CONFIG.roulette.animation;
    const nearMiss = nearMissDir !== 0;
    const duration = anim.spinDuration + (nearMiss ? anim.nearMissExtra : 0);

    const wheelStart = this.wheelAngle;
    const wheelDelta = (4 + Math.random() * 1.8) * TAU;

    const relStart = mod2Pi(this.ballAngle - wheelStart);
    const relTarget = (target.index + 0.5) * SLOT_ARC;
    const relLaps = 6 + Math.floor(Math.random() * 2);
    const relTravel = relLaps * TAU + mod2Pi(relStart - relTarget);

    this.spinState = {
      t: 0,
      duration,
      target,
      nearMiss,
      nearMissDir,
      wheelStart,
      wheelDelta,
      relStart,
      relTravel,
      lastSlot: -1,
      bouncedStage: 0,
      suspensePlayed: false,
    };

    this.el.readout.textContent = 'GIRANDO...';
    sfx.rouletteSpin();
    this.effects.addTrauma(0.12);
    this.syncUI();
  }

  // =============================================================
  //  Update por frame (física visual + partículas)
  // =============================================================
  update(dt) {
    if (!this.isOpen || this.pausedHidden) return;
    this.time += dt;
    if (this.flashTimer > 0) this.flashTimer = Math.max(0, this.flashTimer - dt);

    if (this.spinState) {
      this.updateSpin(dt);
    } else {
      // Giro suave de exhibición en reposo
      this.wheelAngle += dt * 0.14;
      this.ballAngle += dt * 0.14;
    }

    this.updateParticles(dt);
    this.drawWheel();
  }

  updateSpin(dt) {
    const s = this.spinState;
    s.t += dt;
    const u = clamp(s.t / s.duration, 0, 1);

    // 1. Rueda: aceleración + frenada progresiva
    const wp = wheelProgress(s.t, s.duration);
    this.wheelAngle = s.wheelStart + s.wheelDelta * wp;

    // 2. Bolita: órbita rápida -> caída con rebotes -> desaceleración lenta/suspense -> casilla exacta
    let ballProgress;
    if (s.nearMiss) {
      // Se acerca antes al entorno de la casilla objetivo, frena en el borde del casi-gane y salta al final
      const teaseFrac = 1 - (s.nearMissDir * SLOT_ARC * 0.92) / s.relTravel;
      if (u < 0.78) {
        const k = u / 0.78;
        ballProgress = teaseFrac * (1 - Math.pow(1 - k, 2.6));
      } else if (u < 0.93) {
        if (!s.suspensePlayed) {
          s.suspensePlayed = true;
          sfx.rouletteSuspense();
          this.el.readout.textContent = '¡CASI...!';
        }
        const k = (u - 0.78) / 0.15;
        // Oscilación tensa sobre el traste antes de caer
        ballProgress = teaseFrac + (1 - teaseFrac) * (0.15 * k) + Math.sin(k * Math.PI * 3) * 0.0012;
      } else {
        const k = (u - 0.93) / 0.07;
        const startP = teaseFrac + (1 - teaseFrac) * 0.15;
        ballProgress = startP + (1 - startP) * (1 - Math.pow(1 - k, 2));
      }
    } else {
      // Curva con aceleración muy rápida y larga desaceleración final con suspense
      if (u < 0.08) {
        ballProgress = 0.12 * Math.pow(u / 0.08, 1.5);
      } else {
        const k = (u - 0.08) / 0.92;
        ballProgress = 0.12 + 0.88 * (1 - Math.pow(1 - k, 3.1));
      }
      if (u > 0.76 && !s.suspensePlayed) {
        s.suspensePlayed = true;
        sfx.rouletteSuspense();
      }
    }

    const relAngle = s.relStart - s.relTravel * ballProgress;
    this.ballAngle = this.wheelAngle + relAngle;

    // Radio y rebotes de la bolita entre casillas
    if (u < 0.50) {
      this.ballRadiusNorm = 0.875;
    } else if (u < 0.84) {
      const k = (u - 0.50) / 0.34;
      const baseR = 0.875 - 0.435 * Math.pow(k, 1.3);
      const bounce = Math.abs(Math.sin(k * Math.PI * 5.2)) * (1 - k) * 0.11;
      this.ballRadiusNorm = baseR + bounce;
      const stage = Math.floor(k * 5);
      if (stage > s.bouncedStage) {
        s.bouncedStage = stage;
        sfx.rouletteBounce();
        this.effects.addTrauma(0.05);
      }
    } else {
      const k = (u - 0.84) / 0.16;
      const settleBounce = Math.abs(Math.sin(k * Math.PI * 2.5)) * (1 - k) * 0.032;
      this.ballRadiusNorm = 0.44 + settleBounce;
    }

    // Tic-tic sincronizado al cruzar cada casilla
    const currentIdx = Math.floor(mod2Pi(relAngle) / SLOT_ARC);
    if (currentIdx !== s.lastSlot && u < 0.985) {
      s.lastSlot = currentIdx;
      this.flashSlot = currentIdx;
      this.flashTimer = 0.09;
      sfx.rouletteTick(Math.max(0.05, 1 - u));
      if (u > 0.55) {
        const sl = WHEEL_SLOTS[currentIdx];
        this.el.readout.textContent = sl.kind === 'number' ? `${sl.num} · ${sl.color === 'red' ? 'ROJO' : 'NEGRO'}` : sl.label;
      }
    }

    if (u >= 1) {
      const target = s.target;
      const wasNearMiss = s.nearMiss;
      this.spinState = null;
      this.settledSlot = target.index;
      this.ballRadiusNorm = 0.44;
      this.ballAngle = this.wheelAngle + (target.index + 0.5) * SLOT_ARC;
      this.resolveSpin(target, wasNearMiss);
    }
  }

  // =============================================================
  //  Resolución de premio, racha, trampa y resumen
  // =============================================================
  resolveSpin(slot, nearMiss) {
    const cfg = CONFIG.roulette;
    const stake = this.activeStake;
    const streakBefore = this.streak;
    const M = cfg.modifiers;
    const mult = this.streakMultiplier * (this.spinMods.has('highStakes') ? M.highStakes.payoutMul : 1);

    let outcome = 'lose'; // 'win' | 'prize' | 'jackpot' | 'lose' | 'bust' | 'trap'
    let chipsWon = 0;
    let detailLines = [];
    let title = 'SIN PREMIO';
    let badge = 'FALLO';
    let sub = `Cayó en ${slot.label}`;
    let trapInfo = null;

    if (this.coopMode && stake <= 0) {
      if (slot.kind === 'trap') {
        outcome = 'trap';
        trapInfo = cfg.traps[this.coopTrapIdx ?? Math.floor(Math.random() * cfg.traps.length)];
        this.onTrap?.(trapInfo);
        title = '¡TRAMPA DE EQUIPO!';
        badge = 'ALERTA TÁCTICA ☣';
        sub = 'La siguiente oleada tendrá un modificador negativo para todo el equipo';
        detailLines.push({ k: 'MODIFICADOR OLEADA', v: `${trapInfo.label}: ${trapInfo.desc}`, tone: 'trap' });
        sfx.trap();
      } else {
        outcome = 'lose';
        title = 'SIN APUESTA';
        badge = 'OBSERVADOR';
        sub = `La bolita cayó en ${slot.kind === 'number' ? `${slot.num} (${slot.color === 'red' ? 'Rojo' : 'Negro'})` : slot.label}`;
        detailLines.push({ k: 'TU APUESTA', v: '0 fichas', tone: 'muted' });
      }
    } else if (slot.kind === 'jackpot') {
      outcome = 'jackpot';
      this.streak++;
      const betWin = Math.round(stake * this.basePayout(slot) * mult);
      chipsWon = betWin + cfg.jackpot.chips;
      this.pendingChips = chipsWon;
      title = '★ ¡JACKPOT 777! ★';
      badge = 'PREMIO LEGENDARIO';
      sub = `¡La casilla dorada! +${chipsWon} fichas y arsenal legendario`;
      const rewardText = this.onPrize?.('jackpot', cfg.jackpot) || 'AURUM-777 + Cura total';
      detailLines.push({ k: 'PAGO DE APUESTA', v: `+${betWin} fichas`, tone: 'gold' });
      detailLines.push({ k: 'LLUVIA DE FICHAS', v: `+${cfg.jackpot.chips} fichas`, tone: 'gold' });
      detailLines.push({ k: 'BOTÍN LEGENDARIO', v: rewardText, tone: 'gold' });
      if (mult > 1) detailLines.push({ k: 'RACHA APLICADA', v: `x${mult.toFixed(2)}`, tone: 'amber' });

      sfx.rouletteJackpot();
      this.effects.addTrauma(1.0);
      this.spawnParticles(110, '#ffd23a');
      this.spawnChipRain(cfg.animation.chipRainJackpot);
      this.shakeStage(true);
    } else if ((slot.kind === 'loss' || slot.kind === 'trap') && this.betType === 'chaos') {
      outcome = 'win';
      this.streak++;
      chipsWon = Math.round(stake * cfg.payouts.chaos * mult);
      this.pendingChips = chipsWon;
      title = '☣ ¡EL CAOS PAGA! ☣';
      badge = `CAOS x${cfg.payouts.chaos}`;
      sub = `Cayó en ${slot.label}: la banca pierde esta vez`;
      detailLines.push({ k: 'EN JUEGO / GANADO', v: `+${chipsWon} fichas`, tone: 'gold' });
      detailLines.push({ k: 'TRAMPA', v: 'Anulada por tu apuesta', tone: 'green' });
      sfx.rouletteWin(3);
      this.effects.addTrauma(0.5);
      this.spawnParticles(60, '#b8ff3a');
      this.spawnChipRain(cfg.animation.chipRainWin);
    } else if (slot.kind === 'loss') {
      outcome = 'bust';
      this.streak = 0;
      this.pendingChips = 0;
      title = 'PÉRDIDA TOTAL';
      badge = 'CALAVERA 💀';
      sub = 'La banca se queda toda tu apuesta';
      detailLines.push({ k: 'FICHAS PERDIDAS', v: `-${stake}`, tone: 'red' });
      detailLines.push({ k: 'RACHA', v: 'Reiniciada (x1.00)', tone: 'muted' });
      sfx.lose();
      this.effects.addTrauma(0.5);
      this.spawnParticles(28, '#ff3a3a');
      this.shakeStage(false);
    } else if (slot.kind === 'trap') {
      outcome = 'trap';
      this.streak = 0;
      this.pendingChips = 0;
      trapInfo = cfg.traps[this.coopTrapIdx ?? Math.floor(Math.random() * cfg.traps.length)];
      const warded = !this.coopMode && this.spinMods.has('trapWard');
      if (!warded) this.onTrap?.(trapInfo);
      title = '¡TRAMPA ACTIVADA!';
      badge = 'ALERTA TÁCTICA ☣';
      sub = 'Pierdes la apuesta y la siguiente oleada se complica';
      detailLines.push({ k: 'FICHAS PERDIDAS', v: `-${stake}`, tone: 'red' });
      detailLines.push(warded
        ? { k: 'ANTITRAMPA', v: `${trapInfo.label} bloqueada`, tone: 'green' }
        : { k: 'MODIFICADOR OLEADA', v: `${trapInfo.label}: ${trapInfo.desc}`, tone: 'trap' });
      sfx.trap();
      this.effects.addTrauma(0.75);
      this.spawnParticles(36, '#b8ff3a');
      this.shakeStage(true);
    } else if (slot.kind === 'prize' && this.betType === 'prize') {
      outcome = 'prize';
      this.streak++;
      const pCfg = cfg.prizes[slot.prizeId];
      chipsWon = Math.round(stake * pCfg.payout * mult);
      this.pendingChips = chipsWon;
      const rewardDetail = this.onPrize?.(slot.prizeId, pCfg) || pCfg.label;
      title = `${pCfg.icon} ${pCfg.label}`;
      badge = 'ZONA DE PREMIOS';
      sub = `Recompensa entregada y pago x${pCfg.payout}`;
      detailLines.push({ k: 'BOTÍN ENTREGADO', v: rewardDetail, tone: 'green' });
      detailLines.push({ k: 'FICHAS GANADAS', v: `+${chipsWon}`, tone: 'gold' });
      if (mult > 1) detailLines.push({ k: 'RACHA APLICADA', v: `x${mult.toFixed(2)}`, tone: 'amber' });

      sfx.rouletteWin(3);
      this.effects.addTrauma(0.42);
      this.spawnParticles(55, pCfg.color);
      this.spawnChipRain(cfg.animation.chipRainWin);
      this.shakeStage(false);
    } else if (slot.kind === 'number' && this.doesSlotWin(slot)) {
      outcome = 'win';
      this.streak++;
      const baseMul = this.basePayout(slot);
      const parity = this.betType === 'even' || this.betType === 'odd';
      chipsWon = Math.round(stake * baseMul * mult);
      this.pendingChips = chipsWon;
      title = this.betType === 'pleno' ? `★ ¡PLENO #${slot.num}! ★`
        : parity ? `¡ACIERTO ${this.betType === 'even' ? 'PAR' : 'IMPAR'}!`
          : `¡ACIERTO ${slot.color === 'red' ? 'ROJO' : 'NEGRO'}!`;
      badge = this.betType === 'pleno' ? `PLENO x${baseMul}` : parity ? `PARIDAD x${baseMul}` : `COLOR x${baseMul}`;
      sub = `La bolita cayó en el ${slot.num} (${slot.color === 'red' ? 'Rojo' : 'Negro'})`;
      detailLines.push({ k: 'EN JUEGO / GANADO', v: `+${chipsWon} fichas`, tone: 'gold' });
      if (mult > 1) detailLines.push({ k: 'RACHA APLICADA', v: `x${mult.toFixed(2)} (${streakBefore} seguidas)`, tone: 'amber' });
      detailLines.push({ k: 'NUEVA RACHA', v: `${this.streak} (próximo pago x${this.streakMultiplier.toFixed(2)})`, tone: 'green' });

      const tier = this.betType === 'pleno' ? 3 : 2;
      sfx.rouletteWin(tier);
      this.effects.addTrauma(this.betType === 'pleno' ? 0.55 : 0.3);
      this.spawnParticles(this.betType === 'pleno' ? 65 : 42, slot.color === 'red' ? '#ff4057' : '#00f0ff');
      if (this.betType === 'pleno' || chipsWon >= 40) this.spawnChipRain(cfg.animation.chipRainWin);
    } else {
      outcome = 'lose';
      this.streak = 0;
      this.pendingChips = 0;
      title = nearMiss ? '¡POR UN PELO!' : 'LA BANCA GANA';
      badge = 'APUESTA FALLIDA';
      const landedText = slot.kind === 'number'
        ? `${slot.num} (${slot.color === 'red' ? 'Rojo' : 'Negro'})`
        : slot.label;
      sub = nearMiss ? `Casi aciertas, pero cayó en ${landedText}` : `La bolita se detuvo en ${landedText}`;
      detailLines.push({ k: 'FICHAS PERDIDAS', v: `-${stake}`, tone: 'red' });
      detailLines.push({ k: 'RACHA', v: 'Reiniciada (x1.00)', tone: 'muted' });
      if (nearMiss) sfx.nearMiss();
      else sfx.lose();
      this.effects.addTrauma(0.2);
    }

    // Seguro: si se pierde, devuelve parte de la apuesta
    if ((outcome === 'lose' || outcome === 'bust' || outcome === 'trap') && this.spinMods.has('insurance')) {
      const refund = Math.floor(stake * M.insurance.refund);
      if (refund > 0) {
        this.onAddCoins?.(refund);
        detailLines.push({ k: 'SEGURO', v: `+${refund} fichas devueltas`, tone: 'green' });
      }
    }

    // Registrar en historial
    const won = chipsWon > 0;
    const histBadge = slot.kind === 'number'
      ? `${slot.num}`
      : slot.short;
    this.history.unshift({
      badge: histBadge,
      kind: slot.kind,
      color: slot.color,
      won,
      tooltip: `${title} (${won ? `+${chipsWon}` : `-${stake}`} fichas)`,
    });
    if (this.history.length > cfg.maxHistory) this.history.length = cfg.maxHistory;
    this.onHistoryChange?.(this.history);

    // Mostrar resumen
    this.phase = 'summary';
    this.el.readout.textContent = slot.kind === 'number'
      ? `RESULTADO: ${slot.num} ${slot.color === 'red' ? 'ROJO' : 'NEGRO'}`
      : `RESULTADO: ${slot.label}`;
    this.renderSummary(outcome, title, badge, sub, detailLines);
    this.syncUI();
    this.onSpinResolved?.({
      outcome,
      stake,
      initialStake: this.initialStake ?? stake,
      isDouble: this.doublesUsed > 0,
      chipsWon,
      jackpot: outcome === 'jackpot',
    });
  }

  renderSummary(outcome, title, badge, sub, lines) {
    const cfg = CONFIG.roulette;
    this.el.summaryView.className = `outcome-${outcome}`;
    this.el.resBadge.textContent = badge;
    this.el.resTitle.textContent = title;
    this.el.resSub.textContent = sub;

    this.el.resCards.innerHTML = lines.map((l) => `
      <div class="rl-res-row tone-${l.tone}">
        <span>${l.k}</span>
        <b>${l.v}</b>
      </div>
    `).join('');

    const canDouble = !this.coopMode && this.pendingChips > 0 && this.doublesUsed < cfg.maxDoubles;
    this.el.btnDouble.classList.toggle('hidden', !canDouble);
    if (this.coopMode) {
      if (this.pendingChips > 0) {
        this.onAddCoins?.(this.pendingChips);
        this.pendingChips = 0;
      }
      this.el.btnCollect.disabled = this.coopReady;
      this.el.btnCollect.textContent = this.coopReady
        ? '✓ LISTO · ESPERANDO AL EQUIPO...'
        : '✓ LISTO PARA SIGUIENTE OLEADA';
    } else if (canDouble) {
      this.el.btnCollect.disabled = false;
      this.el.btnDouble.textContent = `🎲 DOBLAR O NADA (${this.doublesUsed + 1}/${cfg.maxDoubles}) · ARRIESGAR ${this.pendingChips}`;
      this.el.btnCollect.textContent = `💰 COBRAR (+${this.pendingChips}) Y SEGUIR`;
    } else if (this.pendingChips > 0) {
      this.el.btnCollect.disabled = false;
      this.el.btnCollect.textContent = `💰 COBRAR (+${this.pendingChips}) Y SIGUIENTE OLEADA`;
    } else {
      this.el.btnCollect.disabled = false;
      this.el.btnCollect.textContent = '▶ SIGUIENTE OLEADA';
    }
  }

  // =============================================================
  //  Partículas, lluvia de fichas y screen shake DOM
  // =============================================================
  spawnParticles(count, color) {
    const cx = this.canvasSize / 2;
    const cy = this.canvasSize / 2;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU;
      const sp = 90 + Math.random() * 240;
      this.particles.push({
        x: cx + Math.cos(a) * (20 + Math.random() * 60),
        y: cy + Math.sin(a) * (20 + Math.random() * 60),
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 40,
        size: 3 + Math.random() * 5,
        rot: Math.random() * TAU,
        vRot: (Math.random() - 0.5) * 14,
        life: 0.7 + Math.random() * 0.7,
        maxLife: 1.4,
        color: i % 3 === 0 ? '#ffd23a' : color,
        chip: i % 2 === 0,
      });
    }
  }

  spawnChipRain(n) {
    this.rain.innerHTML = '';
    for (let i = 0; i < n; i++) {
      const c = document.createElement('i');
      c.className = 'rain-chip';
      c.style.left = `${Math.random() * 100}%`;
      c.style.animationDelay = `${Math.random() * 1.1}s`;
      c.style.animationDuration = `${0.9 + Math.random() * 0.8}s`;
      this.rain.appendChild(c);
    }
  }

  shakeStage(heavy) {
    const amp = heavy ? 10 : 5;
    this.stage.animate(
      [
        { transform: `translate(${-amp}px, ${amp * 0.5}px)` },
        { transform: `translate(${amp}px, ${-amp * 0.5}px)` },
        { transform: `translate(${-amp * 0.6}px, ${-amp * 0.4}px)` },
        { transform: `translate(${amp * 0.4}px, ${amp * 0.4}px)` },
        { transform: 'none' },
      ],
      { duration: heavy ? 380 : 200 }
    );
  }

  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) { this.particles.splice(i, 1); continue; }
      p.vy += 260 * dt;
      p.vx *= Math.exp(-1.5 * dt);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vRot * dt;
    }
  }

  // =============================================================
  //  Renderizado de la ruleta en Canvas 2D
  // =============================================================
  drawWheel() {
    const g = this.g;
    const S = this.canvasSize;
    const cx = S / 2;
    const cy = S / 2;
    const R = S * 0.46;

    g.save();
    g.scale(this.dpr, this.dpr);
    g.clearRect(0, 0, S, S);

    // Resplandor exterior neón
    const aura = g.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 1.08);
    aura.addColorStop(0, 'rgba(255, 180, 58, 0.08)');
    aura.addColorStop(0.7, 'rgba(255, 43, 214, 0.14)');
    aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = aura;
    g.beginPath();
    g.arc(cx, cy, R * 1.08, 0, TAU);
    g.fill();

    // Aro exterior metálico oscuro (pista de la bolita)
    g.beginPath();
    g.arc(cx, cy, R, 0, TAU);
    g.fillStyle = '#141118';
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = this.spinState?.suspensePlayed ? '#ffb43a' : '#ff2bd6';
    g.stroke();

    // Pista interior de la bolita
    const R_TRACK = R * 0.85;
    g.beginPath();
    g.arc(cx, cy, R_TRACK, 0, TAU);
    g.strokeStyle = 'rgba(242, 193, 78, 0.35)';
    g.lineWidth = 2;
    g.stroke();

    // 24 Bombillas neón alrededor del bisel
    const nBulbs = 24;
    const isSusp = Boolean(this.spinState?.suspensePlayed);
    const isSpin = Boolean(this.spinState);
    const chaseSpeed = isSusp ? 26 : isSpin ? 14 : 4;
    const step = Math.floor(this.time * chaseSpeed);
    for (let i = 0; i < nBulbs; i++) {
      const a = (i / nBulbs) * TAU;
      const bx = cx + Math.cos(a) * (R * 0.945);
      const by = cy + Math.sin(a) * (R * 0.945);
      const on = isSusp ? (i + step) % 2 === 0 : (i + step) % 3 === 0;
      g.beginPath();
      g.arc(bx, by, on ? 4.2 : 2.6, 0, TAU);
      g.fillStyle = isSusp
        ? (on ? '#ffb43a' : '#4a2b08')
        : (on ? (i % 2 === 0 ? '#00f0ff' : '#ff2bd6') : '#2b1c2e');
      if (on) {
        g.shadowColor = g.fillStyle;
        g.shadowBlur = 10;
      }
      g.fill();
      g.shadowBlur = 0;
    }

    // 8 Deflectores diamantados en la pista
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      const dx = cx + Math.cos(a) * (R * 0.80);
      const dy = cy + Math.sin(a) * (R * 0.80);
      g.save();
      g.translate(dx, dy);
      g.rotate(a);
      g.fillStyle = '#d9b561';
      g.fillRect(-4, -2.5, 8, 5);
      g.restore();
    }

    // Plato giratorio de las 24 casillas
    const R_OUT = R * 0.76;
    const R_IN = R * 0.30;
    g.save();
    g.translate(cx, cy);
    g.rotate(this.wheelAngle);

    for (let i = 0; i < N_SLOTS; i++) {
      const sl = WHEEL_SLOTS[i];
      const a0 = i * SLOT_ARC;
      const a1 = a0 + SLOT_ARC;
      const mid = a0 + SLOT_ARC / 2;

      let fill = '#181a20';
      let accent = '#d9b561';
      if (sl.color === 'red') fill = '#b81d2a';
      else if (sl.color === 'black') fill = '#13151b';
      else if (sl.color === 'prize') fill = '#122936';
      else if (sl.color === 'jackpot') fill = '#694a06';
      else if (sl.color === 'loss') fill = '#240b0e';
      else if (sl.color === 'trap') fill = '#222b0b';

      g.beginPath();
      g.moveTo(Math.cos(a0) * R_IN, Math.sin(a0) * R_IN);
      g.arc(0, 0, R_OUT, a0, a1);
      g.arc(0, 0, R_IN, a1, a0, true);
      g.closePath();
      g.fillStyle = fill;
      g.fill();

      // Destello cuando la bolita pasa por esta casilla, o brillo fijo en la ganadora
      if (i === this.settledSlot) {
        const pulse = 0.32 + 0.16 * Math.sin(this.time * 8);
        g.fillStyle = `rgba(255, 224, 120, ${pulse})`;
        g.fill();
      } else if (i === this.flashSlot && this.flashTimer > 0) {
        g.fillStyle = `rgba(255, 230, 140, ${(this.flashTimer / 0.09) * 0.38})`;
        g.fill();
      }

      // Banda neón exterior de cada casilla
      const bandColor = sl.color === 'red' ? '#ff3a4d'
        : sl.color === 'black' ? '#4a5568'
        : sl.color === 'jackpot' ? '#ffd23a'
        : sl.color === 'prize' ? (CONFIG.roulette.prizes[sl.prizeId]?.color ?? '#00f0ff')
        : sl.color === 'trap' ? '#b8ff3a'
        : '#ff3030';
      g.beginPath();
      g.arc(0, 0, R_OUT - 3, a0 + 0.015, a1 - 0.015);
      g.strokeStyle = bandColor;
      g.lineWidth = 4;
      g.stroke();

      // Traste divisor dorado
      g.beginPath();
      g.moveTo(Math.cos(a0) * R_IN, Math.sin(a0) * R_IN);
      g.lineTo(Math.cos(a0) * R_OUT, Math.sin(a0) * R_OUT);
      g.strokeStyle = accent;
      g.lineWidth = 1.6;
      g.stroke();

      // Etiqueta / número / icono
      g.save();
      g.rotate(mid);
      g.translate(R_OUT * 0.79, 0);
      g.rotate(Math.PI / 2);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      if (sl.kind === 'number') {
        g.font = 'bold 14px "Share Tech Mono", monospace';
        g.fillStyle = '#fff8ea';
        g.fillText(sl.label, 0, 0);
      } else if (sl.kind === 'jackpot') {
        g.font = 'bold 13px "Black Ops One", sans-serif';
        g.fillStyle = '#ffd23a';
        g.fillText('★777', 0, 0);
      } else {
        g.font = '15px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
        g.fillText(sl.short, 0, 0);
      }
      g.restore();
    }

    // Anillo interior de los casilleros
    g.beginPath();
    g.arc(0, 0, R_IN, 0, TAU);
    g.fillStyle = '#181410';
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = '#d9b561';
    g.stroke();

    // Torretas / radios centrales giratorios
    for (let k = 0; k < 4; k++) {
      const ka = k * (Math.PI / 2);
      g.beginPath();
      g.moveTo(Math.cos(ka) * 14, Math.sin(ka) * 14);
      g.lineTo(Math.cos(ka) * (R_IN - 4), Math.sin(ka) * (R_IN - 4));
      g.strokeStyle = '#f2c14e';
      g.lineWidth = 4;
      g.stroke();
    }
    g.restore();

    // Cubo central fijo con logo neón
    const hubGrad = g.createRadialGradient(cx - 6, cy - 6, 4, cx, cy, R_IN * 0.62);
    hubGrad.addColorStop(0, '#ffe08a');
    hubGrad.addColorStop(0.4, '#b88322');
    hubGrad.addColorStop(1, '#2a1d08');
    g.beginPath();
    g.arc(cx, cy, R_IN * 0.56, 0, TAU);
    g.fillStyle = hubGrad;
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = '#ff2bd6';
    g.stroke();

    g.font = 'bold 11px "Black Ops One", sans-serif';
    g.fillStyle = '#fff8ea';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('777', cx, cy);

    // Bolita (con sombra y brillo especular)
    const ballR = R * this.ballRadiusNorm;
    const bx = cx + Math.cos(this.ballAngle) * ballR;
    const by = cy + Math.sin(this.ballAngle) * ballR;
    g.save();
    g.shadowColor = '#ffffff';
    g.shadowBlur = 12;
    const bGrad = g.createRadialGradient(bx - 2, by - 2, 1, bx, by, 7.5);
    bGrad.addColorStop(0, '#ffffff');
    bGrad.addColorStop(0.55, '#eef4ff');
    bGrad.addColorStop(1, '#9fb0c8');
    g.fillStyle = bGrad;
    g.beginPath();
    g.arc(bx, by, 7.2, 0, TAU);
    g.fill();
    g.restore();

    // Partículas de fichas y chispas
    for (const p of this.particles) {
      const alpha = clamp(p.life / 0.7, 0, 1);
      g.save();
      g.globalAlpha = alpha;
      g.translate(p.x, p.y);
      g.rotate(p.rot);
      if (p.chip) {
        g.scale(Math.cos(p.rot * 1.5), 1);
        g.beginPath();
        g.arc(0, 0, p.size * 1.3, 0, TAU);
        g.fillStyle = '#f2c14e';
        g.fill();
        g.lineWidth = 1.5;
        g.strokeStyle = '#c0121e';
        g.stroke();
      } else {
        g.fillStyle = p.color;
        g.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
      }
      g.restore();
    }

    g.restore();
  }
}
