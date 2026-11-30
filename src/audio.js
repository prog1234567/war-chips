// =============================================================
//  Audio: todo el sonido es procedural (Web Audio API, sin archivos).
//   - sfx.*: efectos (armas, impactos, fichas, tragaperras, combos...)
//   - music: secuenciador de bajo + arpegio + batería que acelera
//     y se intensifica con la oleada y el combo.
//  Se inicializa en el primer clic (política de autoplay del navegador).
// =============================================================

import { CONFIG } from './config.js';

let ctx = null;
let master = null;   // volumen general + silencio
let sfxBus = null;
let musicBus = null;
let musicFilter = null;
let noiseBuf = null;
let muted = false;
let volume = CONFIG.audio.masterVolume;
let musicVol = CONFIG.audio.musicVolume;
let sfxVol = CONFIG.audio.sfxVolume;

const throttles = {};
/** Evita que el mismo sonido se dispare demasiadas veces seguidas. */
function throttle(key, minGap) {
  const now = ctx.currentTime;
  if (now - (throttles[key] ?? -1) < minGap) return false;
  throttles[key] = now;
  return true;
}

const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);
const vary = (amount = CONFIG.audio.pitchVariation) => 1 + (Math.random() * 2 - 1) * amount;

export function initAudio() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();

  // Cadena: sfx/música → compresor → volumen general → altavoces
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 4;
  master = ctx.createGain();
  master.gain.value = volume;
  comp.connect(master).connect(ctx.destination);

  sfxBus = ctx.createGain();
  sfxBus.gain.value = sfxVol;
  sfxBus.connect(comp);

  musicFilter = ctx.createBiquadFilter();
  musicFilter.type = 'lowpass';
  musicFilter.frequency.value = 900;
  musicBus = ctx.createGain();
  musicBus.gain.value = musicVol;
  musicFilter.connect(musicBus).connect(comp);

  // Un segundo de ruido blanco reutilizable
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}

/** Suspende/reanuda el contexto de audio (pestaña oculta: sin consumo de CPU ni sonidos colgados). */
export function setAudioSuspended(on) {
  if (!ctx) return;
  if (on && ctx.state === 'running') ctx.suspend().catch(() => {});
  else if (!on && ctx.state === 'suspended') ctx.resume().catch(() => {});
}

// ---------- Volumen ----------
export function toggleMute() {
  muted = !muted;
  if (master) master.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.02);
  return muted;
}

export function changeVolume(delta) {
  volume = Math.max(0, Math.min(1, volume + delta));
  if (muted) muted = false;
  if (master) master.gain.setTargetAtTime(volume, ctx.currentTime, 0.02);
  return volume;
}

export function setMasterVolume(v) {
  volume = Math.max(0, Math.min(1, v));
  if (muted && volume > 0) muted = false;
  if (master) master.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.02);
}

export function setMusicVolume(v) {
  musicVol = Math.max(0, Math.min(1, v));
  if (musicBus && music.playing && !music.paused) {
    musicBus.gain.setTargetAtTime(musicVol, ctx.currentTime, 0.02);
  }
}

export function setSfxVolume(v) {
  sfxVol = Math.max(0, Math.min(1, v));
  if (sfxBus) sfxBus.gain.setTargetAtTime(sfxVol, ctx.currentTime, 0.02);
}

// =============================================================
//  Primitivas
// =============================================================
/**
 * Oscilador con envolvente.
 * opts: type, vol, slideTo (frecuencia final), attack, at (tiempo absoluto), delay, bus
 */
function osc(freq, dur, o = {}) {
  if (!ctx) return;
  const t = o.at ?? ctx.currentTime + (o.delay ?? 0);
  const n = ctx.createOscillator();
  const g = ctx.createGain();
  n.type = o.type ?? 'square';
  n.frequency.setValueAtTime(freq, t);
  if (o.slideTo) n.frequency.exponentialRampToValueAtTime(Math.max(20, o.slideTo), t + dur);
  const vol = o.vol ?? 0.2;
  const atk = o.attack ?? 0.003;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + atk);
  g.gain.exponentialRampToValueAtTime(0.0001, t + atk + dur);
  n.connect(g).connect(o.bus ?? sfxBus);
  n.start(t);
  n.stop(t + atk + dur + 0.02);
}

/**
 * Ráfaga de ruido filtrado.
 * opts: vol, filter ('lowpass'|'highpass'|'bandpass'), freq, freqTo, q, rate, at, delay, bus
 */
function noise(dur, o = {}) {
  if (!ctx) return;
  const t = o.at ?? ctx.currentTime + (o.delay ?? 0);
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.playbackRate.value = o.rate ?? 1;
  const f = ctx.createBiquadFilter();
  f.type = o.filter ?? 'lowpass';
  f.frequency.setValueAtTime(o.freq ?? 2000, t);
  if (o.freqTo) f.frequency.exponentialRampToValueAtTime(o.freqTo, t + dur);
  f.Q.value = o.q ?? 0.8;
  const g = ctx.createGain();
  g.gain.setValueAtTime(o.vol ?? 0.3, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(o.bus ?? sfxBus);
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.02);
}

// =============================================================
//  Disparos: un perfil distinto por arma
// =============================================================
const SHOTS = {
  rifle(p) {
    noise(0.09, { vol: 0.45, freq: 3800 * p, freqTo: 900, rate: p });
    osc(170 * p, 0.08, { type: 'sine', vol: 0.45, slideTo: 55 });
  },
  smg(p) {
    noise(0.05, { vol: 0.32, filter: 'bandpass', freq: 3000 * p, q: 0.6, rate: p });
    osc(220 * p, 0.05, { type: 'sine', vol: 0.3, slideTo: 90 });
  },
  shotgun(p) {
    noise(0.28, { vol: 0.7, freq: 2200 * p, freqTo: 300, rate: p * 0.8 });
    osc(95 * p, 0.22, { type: 'sine', vol: 0.7, slideTo: 32 });
    // Corredera (pump) poco después
    noise(0.04, { vol: 0.25, filter: 'highpass', freq: 2500, delay: 0.32 });
    noise(0.05, { vol: 0.25, filter: 'highpass', freq: 1800, delay: 0.42 });
  },
  sniper(p) {
    noise(0.03, { vol: 0.5, filter: 'highpass', freq: 4000 });          // chasquido supersónico
    noise(0.4, { vol: 0.7, freq: 2600 * p, freqTo: 200, rate: p * 0.7 });
    osc(75 * p, 0.38, { type: 'sine', vol: 0.75, slideTo: 28 });
    noise(0.3, { vol: 0.15, freq: 800, delay: 0.18 });                  // eco
  },
  launcher(p) {
    osc(130 * p, 0.25, { type: 'sine', vol: 0.6, slideTo: 45 });        // "thoomp"
    noise(0.15, { vol: 0.35, freq: 700, freqTo: 200 });
  },
  legendary(p) {
    SHOTS.rifle(p * 1.05);
    osc(1800 * p, 0.06, { type: 'square', vol: 0.05, slideTo: 2600 });   // brillo dorado
  },
  pistol(p) {
    noise(0.06, { vol: 0.38, freq: 4200 * p, freqTo: 1200, rate: p * 1.1 });
    osc(240 * p, 0.06, { type: 'sine', vol: 0.32, slideTo: 90 });
  },
  revolver(p) {
    noise(0.22, { vol: 0.65, freq: 2600 * p, freqTo: 380, rate: p * 0.85 });
    osc(110 * p, 0.2, { type: 'sine', vol: 0.65, slideTo: 38 });
    noise(0.025, { vol: 0.2, filter: 'highpass', freq: 3500, delay: 0.24 }); // martillo
  },
  burstRifle(p) {
    noise(0.07, { vol: 0.4, freq: 4200 * p, freqTo: 1100, rate: p * 1.05 });
    osc(190 * p, 0.07, { type: 'sine', vol: 0.4, slideTo: 60 });
  },
  autoShotgun(p) {
    noise(0.2, { vol: 0.6, freq: 2400 * p, freqTo: 350, rate: p * 0.9 });
    osc(110 * p, 0.16, { type: 'sine', vol: 0.55, slideTo: 40 });
  },
  dmr(p) {
    noise(0.025, { vol: 0.35, filter: 'highpass', freq: 4200 });
    noise(0.22, { vol: 0.55, freq: 3000 * p, freqTo: 400, rate: p * 0.8 });
    osc(95 * p, 0.2, { type: 'sine', vol: 0.55, slideTo: 34 });
  },
  lmg(p) {
    noise(0.09, { vol: 0.42, freq: 3000 * p, freqTo: 700, rate: p * 0.9 });
    osc(140 * p, 0.09, { type: 'sine', vol: 0.45, slideTo: 45 });
  },
  railgun(p) {
    osc(2400 * p, 0.25, { type: 'sawtooth', vol: 0.12, slideTo: 200 });   // descarga
    osc(60, 0.5, { type: 'sine', vol: 0.8, slideTo: 25 });
    noise(0.45, { vol: 0.5, filter: 'bandpass', freq: 5000, freqTo: 300, q: 1.2 });
  },
  tesla(p) {
    if (!throttle('teslaShot', 0.05)) return;
    noise(0.06, { vol: 0.28, filter: 'bandpass', freq: 3600 * p, q: 3 });
    osc(180 * p + Math.random() * 120, 0.05, { type: 'sawtooth', vol: 0.08 });
  },
};

// =============================================================
//  Efectos
// =============================================================
let coinStep = 0;
let lastCoin = -10;
let coinQueue = 0;

export const sfx = {
  // ---------- Armas ----------
  shot(weaponId) {
    if (!ctx) return;
    (SHOTS[weaponId] ?? SHOTS.rifle)(vary());
  },
  reload() {
    noise(0.04, { vol: 0.3, filter: 'highpass', freq: 2000 });            // cargador fuera
    noise(0.05, { vol: 0.35, filter: 'bandpass', freq: 1500, delay: 0.5 });
    osc(300, 0.04, { type: 'square', vol: 0.08, delay: 0.5 });             // cargador dentro
  },
  switchWeapon() {
    noise(0.05, { vol: 0.25, filter: 'bandpass', freq: 1200, q: 2 });
  },
  empty() {
    if (!ctx || !throttle('empty', 0.2)) return;
    noise(0.02, { vol: 0.3, filter: 'highpass', freq: 3000 });
  },
  explosion(big = true) {
    if (!ctx || (!big && !throttle('smallBoom', 0.08))) return;
    const k = big ? 1 : 0.35;
    noise(0.9 * k + 0.1, { vol: 0.8 * k, freq: 1100, freqTo: 120, rate: 0.6 });
    osc(65, 0.6 * k + 0.1, { type: 'sine', vol: 0.8 * k, slideTo: 22 });
  },
  enemyShot(distance) {
    if (!ctx || !throttle('enemyShot', 0.03)) return;
    const v = Math.max(0.04, 0.3 * (1 - distance / 40));
    noise(0.07, { vol: v, freq: 1800 * vary(), freqTo: 600 });
  },

  // ---------- Impactos y muertes ----------
  hit(crit) {
    if (!ctx || !throttle('hit', 0.025)) return;
    if (crit) {
      // Crítico / headshot: "ding" agudo y brillante
      osc(2200 * vary(0.03), 0.06, { type: 'square', vol: 0.12 });
      osc(3300, 0.16, { type: 'sine', vol: 0.12, delay: 0.015 });
      osc(4400, 0.1, { type: 'sine', vol: 0.05, delay: 0.03 });
    } else {
      osc(900 * vary(0.1), 0.035, { type: 'triangle', vol: 0.16 });
      noise(0.03, { vol: 0.15, filter: 'highpass', freq: 2500 });
    }
  },
  kill(scale = 1) {
    if (!ctx) return;
    noise(0.14 * scale, { vol: 0.35, filter: 'bandpass', freq: 700 / scale, q: 1.2 });
    osc(320 / scale, 0.16 * scale, { type: 'triangle', vol: 0.25, slideTo: 90 / scale });
  },

  // ---------- Fichas: arpegio que sube con cada ficha seguida ----------
  coin() {
    if (!ctx) return;
    const c = CONFIG.audio;
    const now = ctx.currentTime;
    coinStep = now - lastCoin > c.coinStepWindow ? 0 : Math.min(coinStep + 1, c.coinMaxSteps);
    lastCoin = now;
    // Si llegan muchas a la vez, se encadenan en vez de solaparse
    coinQueue = Math.max(now, coinQueue);
    if (coinQueue - now > 0.35) return;
    const at = coinQueue;
    coinQueue += 0.035;
    const scale = [0, 2, 4, 7, 9]; // pentatónica mayor
    const semis = scale[coinStep % 5] + 12 * Math.floor(coinStep / 5);
    const f = c.coinBaseFreq * Math.pow(2, semis / 12);
    osc(f, 0.07, { type: 'square', vol: 0.07, at });
    osc(f * 2, 0.12, { type: 'sine', vol: 0.05, at });
  },

  // ---------- Movimiento ----------
  /** Dash: "whoosh" de ruido barrido + golpe grave. */
  dash() {
    noise(0.3, { vol: 0.5, filter: 'bandpass', freq: 5000, freqTo: 400, q: 1.5 });
    osc(160, 0.18, { type: 'sine', vol: 0.35, slideTo: 60 });
    osc(900, 0.12, { type: 'triangle', vol: 0.06, slideTo: 300 });
  },
  /** El dash vuelve a estar disponible. */
  dashReady() {
    osc(880, 0.08, { type: 'square', vol: 0.08 });
    osc(1320, 0.18, { type: 'sine', vol: 0.12, delay: 0.07 });
  },
  /** Deslizamiento: roce contra el suelo. */
  slide() {
    noise(CONFIG.movement.slide.duration, { vol: 0.3, filter: 'bandpass', freq: 900, freqTo: 300, q: 0.8 });
    osc(120, 0.15, { type: 'sine', vol: 0.2, slideTo: 70 });
  },
  crouch() {
    if (!ctx || !throttle('crouch', 0.15)) return;
    noise(0.08, { vol: 0.1, filter: 'lowpass', freq: 900 });
  },

  // ---------- Jugador ----------
  hurt() {
    noise(0.22, { vol: 0.5, freq: 500, freqTo: 150 });
    osc(170, 0.22, { type: 'sawtooth', vol: 0.15, slideTo: 70 });
  },
  shieldHit() {
    osc(1300, 0.15, { type: 'sine', vol: 0.2, slideTo: 600 });
    noise(0.08, { vol: 0.15, filter: 'highpass', freq: 3000 });
  },

  // ---------- Oleadas ----------
  waveStart() {
    // Sirena/cuerno militar
    osc(220, 0.7, { type: 'sawtooth', vol: 0.12, attack: 0.15 });
    osc(330, 0.7, { type: 'sawtooth', vol: 0.09, attack: 0.15 });
    osc(110, 0.9, { type: 'square', vol: 0.08, attack: 0.1 });
  },
  waveClear() {
    [523, 659, 784, 1047].forEach((f, i) => osc(f, i === 3 ? 0.45 : 0.14, { type: 'square', vol: 0.12, delay: i * 0.11 }));
    osc(262, 0.7, { type: 'triangle', vol: 0.15, delay: 0.33 });
  },
  gameOver() {
    [392, 349, 311, 233].forEach((f, i) => osc(f, 0.5, { type: 'triangle', vol: 0.2, delay: i * 0.35, slideTo: f * 0.97 }));
    noise(2, { vol: 0.25, freq: 400, freqTo: 60, delay: 0.2 });
  },

  // ---------- Combo ----------
  comboUp(level) {
    const base = 523 * Math.pow(2, Math.min(level, 8) / 6);
    osc(base, 0.1, { type: 'square', vol: 0.12 });
    osc(base * 1.5, 0.18, { type: 'square', vol: 0.12, delay: 0.07 });
    noise(0.25, { vol: 0.12, filter: 'highpass', freq: 2000, freqTo: 8000 });
  },
  streak(index) {
    // Golpe de acorde + barrido de ruido: más agudo cuanto mayor la racha
    const root = 48 + Math.min(index, 7) * 2;
    for (const iv of [0, 7, 12, 16]) osc(midi(root + iv), 0.35, { type: 'sawtooth', vol: 0.06, attack: 0.01 });
    osc(midi(root - 12), 0.4, { type: 'square', vol: 0.12 });
    noise(0.4, { vol: 0.2, filter: 'bandpass', freq: 600, freqTo: 6000, q: 2 });
  },
  comboLost() {
    osc(600, 0.25, { type: 'triangle', vol: 0.12, slideTo: 200 });
  },

  // ---------- Tragaperras ----------
  tick() {
    if (!ctx || !throttle('tick', 0.035)) return;
    osc(1800 + Math.random() * 300, 0.02, { type: 'square', vol: 0.05 });
  },
  lever() {
    noise(0.12, { vol: 0.4, freq: 800 });
    osc(220, 0.15, { type: 'triangle', vol: 0.2, slideTo: 100 });
    // Motor de los rodillos arrancando
    osc(60, 0.5, { type: 'sawtooth', vol: 0.05, slideTo: 140, delay: 0.05 });
  },
  /** Parada de rodillo: cada uno más agudo que el anterior. */
  reelStop(i) {
    noise(0.07, { vol: 0.45, freq: 900 });
    osc(440 * [1, 1.26, 1.5][i], 0.12, { type: 'square', vol: 0.12 });
    osc(110, 0.1, { type: 'sine', vol: 0.3, slideTo: 60 });
  },
  /** Suspense del tercer rodillo (tono que sube). */
  suspense() {
    osc(300, 1.3, { type: 'sawtooth', vol: 0.06, slideTo: 900, attack: 0.05 });
    osc(302, 1.3, { type: 'sawtooth', vol: 0.06, slideTo: 905, attack: 0.05 });
  },
  /** Casi-gane: "ooohh" descendente. */
  nearMiss() {
    osc(700, 0.5, { type: 'triangle', vol: 0.14, slideTo: 250 });
    osc(705, 0.5, { type: 'triangle', vol: 0.1, slideTo: 245, delay: 0.05 });
  },
  /** level 0 = anticipación (2 iguales), 1-2 = premio pequeño, 3+ = premio grande. */
  win(level = 1) {
    if (level >= 3) return sfx.bigWin();
    const notes = [523, 659, 784, 1047];
    const n = 2 + level;
    for (let i = 0; i < n; i++) osc(notes[i % 4], 0.14, { type: 'square', vol: 0.1, delay: i * 0.08 });
  },
  bigWin() {
    const notes = [523, 659, 784, 1047, 1319, 1568];
    notes.forEach((f, i) => osc(f, 0.16, { type: 'square', vol: 0.11, delay: i * 0.07 }));
    osc(262, 0.8, { type: 'sawtooth', vol: 0.08, delay: 0.42 });
    osc(1568, 0.6, { type: 'sine', vol: 0.08, delay: 0.42 });
  },
  jackpot() {
    const notes = [523, 659, 784, 1047, 784, 1047, 1319, 1568];
    for (let r = 0; r < 3; r++) {
      notes.forEach((f, i) => osc(f * (1 + r * 0.12), 0.15, { type: 'square', vol: 0.11, delay: r * 0.7 + i * 0.08 }));
    }
    // Campanas y "cascada de monedas"
    for (let i = 0; i < 24; i++) osc(1500 + Math.random() * 2500, 0.08, { type: 'sine', vol: 0.05, delay: 0.3 + i * 0.07 });
    noise(1.8, { vol: 0.15, filter: 'highpass', freq: 5000, delay: 0.1 });
  },
  lose() {
    osc(400, 0.35, { type: 'triangle', vol: 0.14, slideTo: 150 });
  },
  trap() {
    osc(110, 0.6, { type: 'sawtooth', vol: 0.18 });
    osc(116, 0.6, { type: 'sawtooth', vol: 0.18 });
    for (let i = 0; i < 3; i++) osc(880, 0.08, { type: 'square', vol: 0.1, delay: i * 0.16 }); // alarma
  },
  denied() {
    osc(180, 0.15, { type: 'square', vol: 0.12 });
  },
  uiHover() {
    if (!ctx || !throttle('uiHover', 0.04)) return;
    osc(920, 0.028, { type: 'triangle', vol: 0.06, slideTo: 1180 });
  },
  uiClick() {
    if (!ctx) return;
    osc(540, 0.05, { type: 'square', vol: 0.1, slideTo: 820 });
    noise(0.025, { vol: 0.08, filter: 'highpass', freq: 2400 });
  },
  uiBack() {
    if (!ctx) return;
    osc(420, 0.05, { type: 'triangle', vol: 0.1, slideTo: 240 });
  },

  // ---------- Ruleta de campaña ----------
  rouletteOpen() {
    if (!ctx) return;
    [330, 440, 554, 659].forEach((f, i) => osc(f, 0.14, { type: 'triangle', vol: 0.1, delay: i * 0.05 }));
    osc(110, 0.28, { type: 'sine', vol: 0.18, slideTo: 55 });
  },
  rouletteSpin() {
    if (!ctx) return;
    noise(0.32, { vol: 0.25, filter: 'bandpass', freq: 1200, freqTo: 2800, q: 1.5 });
    osc(140, 0.45, { type: 'sawtooth', vol: 0.08, slideTo: 320 });
  },
  /** Tic-tic sincronizado con el paso de la bolita por cada casilla. */
  rouletteTick(speedNorm = 1) {
    if (!ctx || !throttle('rTick', 0.022)) return;
    const pitch = 1150 + speedNorm * 750 + (Math.random() - 0.5) * 90;
    osc(pitch, 0.018, { type: 'triangle', vol: 0.09 + speedNorm * 0.04, slideTo: pitch * 0.55 });
    noise(0.014, { vol: 0.12, filter: 'highpass', freq: 3200 });
  },
  /** Rebote metálico cuando la bolita cae hacia los casilleros. */
  rouletteBounce() {
    if (!ctx || !throttle('rBounce', 0.045)) return;
    osc(620 + Math.random() * 140, 0.035, { type: 'sine', vol: 0.14, slideTo: 320 });
    noise(0.025, { vol: 0.18, filter: 'bandpass', freq: 2400, q: 2.2 });
  },
  /** Tensión en la desaceleración final / casi-gane. */
  rouletteSuspense() {
    if (!ctx || !throttle('rSusp', 0.9)) return;
    osc(260, 1.1, { type: 'sawtooth', vol: 0.055, slideTo: 620, attack: 0.06 });
    osc(263, 1.1, { type: 'sawtooth', vol: 0.055, slideTo: 626, attack: 0.06 });
  },
  /** Estallido de premio (o victoria en ruleta). */
  rouletteWin(tier = 1) {
    if (!ctx) return;
    if (tier >= 3) {
      sfx.bigWin();
      noise(0.35, { vol: 0.35, filter: 'highpass', freq: 2600 });
      for (let i = 0; i < 8; i++) osc(1200 + Math.random() * 1600, 0.08, { type: 'sine', vol: 0.06, delay: 0.08 + i * 0.05 });
      return;
    }
    const notes = [523, 659, 784, 1047, 1319];
    const count = Math.min(notes.length, 3 + tier);
    for (let i = 0; i < count; i++) {
      osc(notes[i], 0.14, { type: 'square', vol: 0.09, delay: i * 0.065 });
    }
    noise(0.22, { vol: 0.2, filter: 'highpass', freq: 3500 });
  },
  /** Estallido masivo de JACKPOT. */
  rouletteJackpot() {
    if (!ctx) return;
    sfx.explosion(true);
    sfx.jackpot();
  },

  // ---------- Cofres de botín ----------
  /** Apertura de cofre: pestillo metálico + sonido creciente de suspense. */
  chestOpen(tier = 0, dur = 1.0) {
    if (!ctx) return;
    noise(0.08, { vol: 0.35, filter: 'bandpass', freq: 1400, q: 2.0 }); // pestillo
    osc(180, 0.12, { type: 'triangle', vol: 0.22, slideTo: 95 });
    const base = 240 + tier * 65;
    osc(base, dur, { type: 'sawtooth', vol: 0.07, slideTo: base * 2.4, attack: 0.08, delay: 0.06 });
    osc(base * 1.5, dur, { type: 'triangle', vol: 0.07, slideTo: base * 3.6, attack: 0.08, delay: 0.06 });
    noise(dur * 0.9, { vol: 0.14, filter: 'bandpass', freq: 500, freqTo: 3600 + tier * 800, q: 1.8, delay: 0.06 });
  },
  /** Revelado de la carta del premio según la rareza (0..3). */
  chestReveal(tier = 0) {
    if (!ctx) return;
    if (tier >= 3) {
      sfx.bigWin();
      for (let i = 0; i < 10; i++) osc(1400 + Math.random() * 2000, 0.09, { type: 'sine', vol: 0.06, delay: i * 0.045 });
      noise(0.3, { vol: 0.28, filter: 'highpass', freq: 3000 });
      return;
    }
    const chords = [
      [440, 554, 659],
      [523, 659, 784, 1047],
      [587, 740, 880, 1175, 1480],
    ];
    const notes = chords[Math.min(tier, chords.length - 1)];
    notes.forEach((f, i) => osc(f, 0.18, { type: tier >= 2 ? 'square' : 'triangle', vol: 0.1, delay: i * 0.055 }));
    noise(0.18, { vol: 0.18, filter: 'highpass', freq: 2800 });
  },

  // ---------- Armas: recarga por cartucho, calor, carga y electricidad ----------
  shellInsert() {
    if (!ctx) return;
    noise(0.04, { vol: 0.3, filter: 'bandpass', freq: 1700, q: 2 });
    osc(500, 0.03, { type: 'square', vol: 0.06 });
  },
  overheat() {
    if (!ctx) return;
    noise(0.8, { vol: 0.3, filter: 'highpass', freq: 2500, freqTo: 6000 }); // vapor
    osc(900, 0.3, { type: 'square', vol: 0.08, slideTo: 300 });
  },
  charge(frac) {
    if (!ctx || !throttle('charge', 0.09)) return;
    osc(300 + frac * 1500, 0.1, { type: 'sawtooth', vol: 0.04 + frac * 0.04 });
  },
  zap() {
    if (!ctx || !throttle('zap', 0.06)) return;
    noise(0.08, { vol: 0.25, filter: 'bandpass', freq: 4200, q: 4 });
    osc(90 + Math.random() * 60, 0.08, { type: 'sawtooth', vol: 0.1 });
  },
  burn() {
    if (!ctx || !throttle('burn', 0.3)) return;
    noise(0.2, { vol: 0.12, filter: 'bandpass', freq: 900, q: 0.7 });
  },

  // ---------- Gadgets ----------
  throwGrenade() {
    noise(0.15, { vol: 0.2, filter: 'bandpass', freq: 1400, freqTo: 500, q: 1 });
    osc(700, 0.04, { type: 'square', vol: 0.05, delay: 0.02 }); // anilla
  },
  bounce() {
    if (!ctx || !throttle('bounce', 0.08)) return;
    osc(380 + Math.random() * 120, 0.05, { type: 'triangle', vol: 0.12, slideTo: 200 });
  },
  deploy() {
    noise(0.12, { vol: 0.3, filter: 'lowpass', freq: 900 });
    [440, 660, 880].forEach((f, i) => osc(f, 0.08, { type: 'square', vol: 0.06, delay: 0.05 + i * 0.06 }));
  },
  turretShot() {
    if (!ctx || !throttle('turret', 0.05)) return;
    noise(0.05, { vol: 0.22, filter: 'bandpass', freq: 2600, q: 1 });
    osc(260, 0.04, { type: 'square', vol: 0.05, slideTo: 120 });
  },
  smoke() {
    noise(1.6, { vol: 0.3, filter: 'highpass', freq: 1800, freqTo: 600 });
  },
  stun() {
    osc(3200, 0.9, { type: 'sine', vol: 0.12, slideTo: 3000 }); // pitido de oídos
    noise(0.4, { vol: 0.6, freq: 6000, freqTo: 400 });
    osc(80, 0.3, { type: 'sine', vol: 0.5, slideTo: 30 });
  },
  beep(fast = false) {
    if (!ctx || !throttle('beep', fast ? 0.07 : 0.18)) return;
    osc(fast ? 1800 : 1300, 0.05, { type: 'square', vol: 0.09 });
  },
  healTick() {
    if (!ctx || !throttle('healTick', 0.45)) return;
    osc(1046, 0.08, { type: 'sine', vol: 0.05 });
    osc(1568, 0.1, { type: 'sine', vol: 0.04, delay: 0.05 });
  },
  airJump() {
    noise(0.12, { vol: 0.25, filter: 'bandpass', freq: 3000, freqTo: 800, q: 1.2 });
    osc(300, 0.1, { type: 'triangle', vol: 0.1, slideTo: 600 });
  },

  // ---------- Enemigos ----------
  sniperAim() {
    if (!ctx || !throttle('sniperAim', 0.8)) return;
    osc(2200, 0.12, { type: 'sine', vol: 0.07 });
    osc(2200, 0.12, { type: 'sine', vol: 0.07, delay: 0.18 });
  },
  enemyHeal() {
    if (!ctx || !throttle('enemyHeal', 0.5)) return;
    osc(660, 0.15, { type: 'triangle', vol: 0.06, slideTo: 990 });
  },
  commanderShout() {
    if (!ctx || !throttle('shout', 4)) return;
    noise(0.35, { vol: 0.2, filter: 'bandpass', freq: 600, q: 2 });
    osc(160, 0.35, { type: 'sawtooth', vol: 0.08, slideTo: 120 });
  },

  // ---------- Eventos del mapa ----------
  siren() {
    if (!ctx) return;
    for (let i = 0; i < 3; i++) {
      osc(520, 0.5, { type: 'sawtooth', vol: 0.08, slideTo: 880, delay: i * 0.7 });
      osc(880, 0.2, { type: 'sawtooth', vol: 0.08, slideTo: 520, delay: i * 0.7 + 0.5 });
    }
  },
  whistle() {
    if (!ctx || !throttle('whistle', 0.12)) return;
    osc(2400, 0.45, { type: 'sine', vol: 0.06, slideTo: 700 });
  },
  thunder() {
    if (!ctx) return;
    noise(2.2, { vol: 0.55, freq: 800, freqTo: 60, rate: 0.4 });
    osc(45, 1.4, { type: 'sine', vol: 0.4, slideTo: 25, delay: 0.05 });
  },
  eventStart() {
    if (!ctx) return;
    [392, 523, 659].forEach((f, i) => osc(f, 0.16, { type: 'triangle', vol: 0.1, delay: i * 0.08 }));
  },
  supplyLand() {
    noise(0.3, { vol: 0.5, freq: 600, freqTo: 120 });
    osc(90, 0.25, { type: 'sine', vol: 0.4, slideTo: 40 });
  },
  jackpotHour() {
    if (!ctx) return;
    sfx.bigWin();
    for (let i = 0; i < 6; i++) osc(1200 + i * 200, 0.1, { type: 'square', vol: 0.05, delay: 0.5 + i * 0.06 });
  },

  // ---------- Mejoras roguelike ----------
  perkOpen() {
    if (!ctx) return;
    [262, 330, 392, 523].forEach((f, i) => osc(f, 0.22, { type: 'triangle', vol: 0.1, delay: i * 0.06 }));
    noise(0.4, { vol: 0.12, filter: 'highpass', freq: 2500, freqTo: 7000 });
  },
  perkPick(kind = 'perk') {
    if (!ctx) return;
    if (kind === 'curse') {
      osc(110, 0.8, { type: 'sawtooth', vol: 0.14, slideTo: 70 });
      osc(117, 0.8, { type: 'sawtooth', vol: 0.14, slideTo: 74 });
      return;
    }
    if (kind === 'relic') return sfx.bigWin();
    [523, 784, 1047].forEach((f, i) => osc(f, 0.14, { type: 'square', vol: 0.09, delay: i * 0.06 }));
  },
  synergy() {
    if (!ctx) return;
    [659, 831, 988, 1319].forEach((f, i) => osc(f, 0.16, { type: 'square', vol: 0.08, delay: i * 0.05 }));
    osc(1976, 0.4, { type: 'sine', vol: 0.06, delay: 0.25 });
  },
  revive() {
    if (!ctx) return;
    [262, 392, 523, 784, 1047].forEach((f, i) => osc(f, 0.3, { type: 'triangle', vol: 0.12, delay: i * 0.09 }));
    noise(1, { vol: 0.2, filter: 'highpass', freq: 1500, freqTo: 8000 });
  },

  // ---------- Progresión (logros, misiones, subida de nivel) ----------
  achievement() {
    if (!ctx) return;
    [523, 659, 784, 1047].forEach((f, i) => osc(f, 0.18, { type: 'triangle', vol: 0.12, delay: i * 0.07 }));
    osc(1568, 0.35, { type: 'sine', vol: 0.09, delay: 0.28 });
  },
  levelUp() {
    if (!ctx) return;
    [392, 523, 659, 784, 1047, 1319].forEach((f, i) => osc(f, 0.2, { type: 'square', vol: 0.09, delay: i * 0.065 }));
    osc(262, 0.65, { type: 'triangle', vol: 0.15, delay: 0.32 });
  },
};

// =============================================================
//  Música: secuenciador con planificación anticipada (lookahead)
// =============================================================
// Progresión en La menor: Am - F - G - E (tensión militar)
const PROG = [45, 41, 43, 40];
const MINOR = [0, 3, 7, 12];
const MAJOR = [0, 4, 7, 12];
const BASS_STEPS = new Set([0, 3, 6, 8, 10, 14]);

export const music = {
  playing: false,
  paused: false,
  wave: 1,
  combat: false,
  boost: 0,
  step: 0,
  nextTime: 0,
  timer: null,

  start() {
    if (!ctx || this.playing) return;
    this.playing = true;
    this.paused = false;
    this.step = 0;
    this.nextTime = ctx.currentTime + 0.1;
    musicBus.gain.setTargetAtTime(musicVol, ctx.currentTime, 0.1);
    this.timer = setInterval(() => this.schedule(), 25);
  },

  stop() {
    this.playing = false;
    clearInterval(this.timer);
    this.timer = null;
    if (musicBus) musicBus.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
  },

  pause(on) {
    if (!ctx || !this.playing) return;
    this.paused = on;
    musicBus.gain.setTargetAtTime(on ? 0 : musicVol, ctx.currentTime, 0.15);
  },

  setWave(w) { this.wave = Math.max(1, w); },
  setCombat(on) { this.combat = on; },
  setBoost(level) { this.boost = level; },

  get intensity() {
    return Math.min(1, (this.wave - 1) / CONFIG.audio.music.intensityWaves);
  },

  schedule() {
    if (!ctx || this.paused) {
      if (ctx) this.nextTime = ctx.currentTime + 0.05;
      return;
    }
    // En segundo plano el navegador frena setInterval: no recuperar los pasos perdidos
    // de golpe (sonaría un estallido de notas), se continúa desde ahora.
    if (this.nextTime < ctx.currentTime - 0.1) this.nextTime = ctx.currentTime + 0.05;
    const m = CONFIG.audio.music;
    const bpm = Math.min(m.maxTempo, m.baseTempo + (this.wave - 1) * m.tempoPerWave + (this.combat ? 0 : -10));
    const stepDur = 60 / bpm / 4; // semicorcheas

    // El filtro se abre en combate y con combo alto
    const cutoff = this.combat ? 1600 + this.intensity * 2000 + this.boost * 600 : 700;
    musicFilter.frequency.setTargetAtTime(cutoff, ctx.currentTime, 0.4);

    while (this.nextTime < ctx.currentTime + 0.12) {
      this.playStep(this.step, this.nextTime, stepDur);
      this.nextTime += stepDur;
      this.step = (this.step + 1) % 64;
    }
  },

  playStep(s, t, sd) {
    const bus = musicFilter;
    const I = this.intensity;
    const fight = this.combat;
    const bar = Math.floor(s / 16) % 4;
    const st = s % 16;
    const root = PROG[bar];
    const chord = bar === 3 ? MAJOR : MINOR;

    // Bombo
    if (fight && (st % 8 === 0 || (I > 0.4 && st % 4 === 0))) {
      osc(120, 0.18, { type: 'sine', vol: 0.5, slideTo: 40, at: t, bus });
    }
    // Caja (a partir de cierta intensidad)
    if (fight && I > 0.2 && (st === 4 || st === 12)) {
      noise(0.12, { vol: 0.25, filter: 'bandpass', freq: 1800, q: 0.7, at: t, bus });
    }
    // Charles
    if (fight && (st % 2 === 0 || I > 0.6)) {
      noise(0.03, { vol: st % 4 === 2 ? 0.1 : 0.05, filter: 'highpass', freq: 7000, at: t, bus });
    }
    // Bajo
    if (BASS_STEPS.has(st)) {
      const n = root + (st === 6 || st === 14 ? 12 : 0);
      osc(midi(n), sd * 1.8, { type: 'sawtooth', vol: 0.16, at: t, bus });
      osc(midi(n - 12), sd * 1.8, { type: 'square', vol: 0.08, at: t, bus });
    }
    // Arpegio: corcheas al principio, semicorcheas con intensidad alta
    const every = I > 0.35 || this.boost >= 2 ? 1 : 2;
    if (st % every === 0) {
      const k = (st / every) % chord.length;
      const up = I > 0.7 && Math.floor(st / 8) % 2 === 1 ? 12 : 0;
      osc(midi(root + 24 + chord[k] + up), sd * 0.9, { type: 'square', vol: (fight ? 0.04 : 0.025) + I * 0.03, at: t, bus });
    }
  },
};
