// =============================================================
//  Slots: máquinas tragaperras repartidas por la base.
//   - SlotMachine: modelo 3D con neón, bombillas, palanca y rodillos.
//   - SlotOverlay: vista cercana (HTML) con 3 rodillos animados.
//   - SlotSystem: proximidad, coste, usos por oleada, sorteo del premio,
//     casi-ganes y resolución. Los premios los aplica main.js (onPrize).
//  Todo con fichas virtuales, sin dinero real.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { getGlowTexture } from './effects.js';
import { sfx } from './audio.js';
import { mergeStatic } from './staticBatch.js';

/** Tema de una máquina (símbolos + tabla de premios). */
export function themeIdOf(cfg) {
  return cfg.theme ?? CONFIG.slots.themeByOdds?.[cfg.odds] ?? 'classic';
}
function themeOf(cfg) {
  return CONFIG.slots.themes[themeIdOf(cfg)] ?? CONFIG.slots.themes.classic;
}
const EMOJI_FONT = '"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';
export const RARITY_COLORS = {
  common: '#d8d4c4', uncommon: '#7dff6a', rare: '#4fb4ff', legendary: '#ffd23a', trap: '#ff4a3a',
};

const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeOutBack = (t) => { const c = 1.9; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };

/** Hash entero → símbolo del tema (rodillos "infinitos" deterministas). */
function symbolHash(idx, seed, keys) {
  let h = Math.imul(idx ^ seed, 2654435761) ^ (idx >>> 3);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return keys[((h >>> 0) % keys.length)];
}

// =============================================================
//  Texturas (canvas)
// =============================================================
const stripTextures = new Map();
/** Tira vertical con los símbolos de un tema (para los rodillos 3D). */
function getStripTexture(keys) {
  const cacheKey = keys.join(',');
  if (stripTextures.has(cacheKey)) return stripTextures.get(cacheKey);
  const cell = 128;
  const c = document.createElement('canvas');
  c.width = cell;
  c.height = cell * keys.length;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, cell, 0);
  grad.addColorStop(0, '#bdb6a3'); grad.addColorStop(0.5, '#fffaf0'); grad.addColorStop(1, '#bdb6a3');
  g.fillStyle = grad;
  g.fillRect(0, 0, c.width, c.height);
  g.font = `86px ${EMOJI_FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  keys.forEach((k, i) => g.fillText(CONFIG.slots.symbols[k], cell / 2, cell * i + cell / 2 + 6));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapT = THREE.RepeatWrapping;
  stripTextures.set(cacheKey, tex);
  return tex;
}

/** Cartel de neón con el nombre de la máquina. */
function signTexture(text, color, sub = '') {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 160;
  const g = c.getContext('2d');
  g.fillStyle = '#0a0508';
  g.fillRect(0, 0, 512, 160);
  const css = `#${new THREE.Color(color).getHexString()}`;
  g.strokeStyle = css;
  g.lineWidth = 6;
  g.shadowColor = css;
  g.shadowBlur = 18;
  g.strokeRect(12, 12, 488, 136);
  g.font = 'bold 64px "Black Ops One", Impact, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const y = sub ? 72 : 84;
  g.fillStyle = '#ffffff';
  g.fillText(text, 256, y);
  g.shadowBlur = 0;
  g.fillStyle = css;
  g.globalAlpha = 0.5;
  g.fillText(text, 256, y);
  if (sub) {
    g.globalAlpha = 1;
    g.font = 'bold 26px "Share Tech Mono", monospace';
    g.fillStyle = css;
    g.fillText(`· ${sub} ·`, 256, 126);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// =============================================================
//  Máquina 3D
// =============================================================
class SlotMachine {
  constructor(cfg, scene, world) {
    this.cfg = cfg;
    this.themeId = themeIdOf(cfg);
    this.theme = themeOf(cfg);
    this.symKeys = this.theme.symbols;
    this.usesLeft = cfg.usesPerWave;
    this.jammed = false;
    this.spinning = [false, false, false];
    this.celebrateT = 0;
    this.celebrateLevel = 0;
    this.leverT = 0;
    this.smokeT = 0;
    this.remoteUserId = null;
    this.remoteUserName = '';
    this.remoteAnim = null;
    this.color = new THREE.Color(cfg.color);

    const g = (this.group = new THREE.Group());
    g.position.set(cfg.x, 0, cfg.z);
    g.rotation.y = cfg.ry;
    scene.add(g);

    const body = new THREE.MeshStandardMaterial({ color: 0x1c1418, metalness: 0.5, roughness: 0.4 });
    const chrome = new THREE.MeshStandardMaterial({ color: 0xb8b8c0, metalness: 1, roughness: 0.25 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.3 });
    this.neonMat = new THREE.MeshBasicMaterial({ color: this.color.clone().multiplyScalar(2.2), toneMapped: false });

    const box = (w, h, d, mat, x, y, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
      return m;
    };

    // Mueble
    box(1.0, 1.1, 0.8, body, 0, 0.55, 0);                 // base
    box(1.0, 0.95, 0.62, body, 0, 1.575, -0.09);          // cabeza
    box(1.02, 0.08, 0.42, body, 0, 1.14, 0.28);           // repisa de botones
    box(0.86, 0.52, 0.03, chrome, 0, 1.62, 0.235);        // marco de pantalla
    box(0.8, 0.46, 0.02, dark, 0, 1.62, 0.25);
    box(0.6, 0.12, 0.18, chrome, 0, 0.32, 0.46);          // bandeja de fichas
    for (const [bx, col] of [[-0.25, 0xff3030], [0, 0x30ff60], [0.25, 0xffd030]]) {
      box(0.12, 0.04, 0.1, new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(1.6), toneMapped: false }), bx, 1.2, 0.36);
    }

    // Rodillos 3D (texturas con desplazamiento animado)
    this.reelTex = [];
    for (let i = 0; i < 3; i++) {
      const tex = getStripTexture(this.symKeys).clone();
      tex.needsUpdate = true;
      tex.repeat.set(1, 1 / this.symKeys.length);
      this.setReelSymbol(tex, this.symKeys[Math.floor(Math.random() * this.symKeys.length)]);
      const reel = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.38), new THREE.MeshBasicMaterial({ map: tex }));
      reel.position.set(-0.26 + i * 0.26, 1.62, 0.262);
      g.add(reel);
      this.reelTex.push(tex);
    }
    box(0.82, 0.012, 0.005, new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.3, 0.2), toneMapped: false }), 0, 1.62, 0.266);

    // Cartel de neón (cara frontal con textura)
    this.signMat = new THREE.MeshBasicMaterial({ map: signTexture(cfg.name, cfg.color, this.theme.label), toneMapped: false });
    this.signMat.color.setScalar(2);
    const sign = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.42, 0.16), [dark, dark, dark, dark, this.signMat, dark]);
    sign.position.set(0, 2.28, -0.05);
    g.add(sign);

    // Tubos de neón en los cantos
    for (const sx of [-0.51, 0.51]) {
      box(0.025, 1.1, 0.025, this.neonMat, sx, 0.55, 0.405);
      box(0.025, 0.95, 0.025, this.neonMat, sx, 1.575, 0.225);
    }
    box(1.04, 0.025, 0.025, this.neonMat, 0, 2.06, 0.225);
    box(1.04, 0.025, 0.025, this.neonMat, 0, 0.02, 0.405);

    // Bombillas alrededor del cartel (persecución de luces)
    const nb = 18;
    this.bulbs = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.03, 8, 6),
      new THREE.MeshBasicMaterial({ toneMapped: false }),
      nb
    );
    const d = new THREE.Object3D();
    for (let j = 0; j < nb; j++) {
      // Reparto por el perímetro de un rectángulo de 1.32 x 0.5
      const t = j / nb, W = 1.32, H = 0.5, P = 2 * (W + H);
      let s = t * P, x, y;
      if (s < W) { x = -W / 2 + s; y = H / 2; }
      else if ((s -= W) < H) { x = W / 2; y = H / 2 - s; }
      else if ((s -= H) < W) { x = W / 2 - s; y = -H / 2; }
      else { s -= W; x = -W / 2; y = -H / 2 + s; }
      d.position.set(x, 2.28 + y, 0.05);
      d.updateMatrix();
      this.bulbs.setMatrixAt(j, d.matrix);
      this.bulbs.setColorAt(j, this.color);
    }
    g.add(this.bulbs);
    this._bulbColor = new THREE.Color();

    // Halo visible desde lejos (sin niebla)
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: getGlowTexture(), color: cfg.color, blending: THREE.AdditiveBlending,
      depthWrite: false, transparent: true, opacity: 0.35, fog: false,
    }));
    this.halo.position.set(0, 2.35, 0.2);
    this.halo.scale.set(2.6, 1.4, 1);
    g.add(this.halo);

    // Palanca
    this.lever = new THREE.Group();
    this.lever.position.set(0.56, 1.3, 0.05);
    g.add(this.lever);
    const leverBase = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 0.16), chrome);
    this.lever.add(leverBase);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.5, 8).translate(0, 0.25, 0), chrome);
    this.lever.add(rod);
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(0.065, 12, 8),
      new THREE.MeshStandardMaterial({ color: 0xd01010, emissive: 0x600000, roughness: 0.3 })
    );
    ball.position.y = 0.5;
    this.lever.add(ball);

    // Luz de color (para que ilumine el suelo de la base)
    if (CONFIG.slots.machineLights) {
      this.light = new THREE.PointLight(cfg.color, 4, 8, 2);
      this.light.position.set(0, 2.0, 0.9);
      g.add(this.light);
    }

    this.world = world;
    this.collider = world.addCollider(cfg.x, 0, cfg.z, 1.25, 2.5, 0.95, cfg.ry);
    this.enabled = true;

    // Piezas fijas del mueble fusionadas por material (la palanca se anima: queda aparte)
    this.lever.userData.dynamic = true;
    mergeStatic(g, { disposeSources: true });

    g.updateMatrixWorld(true);
    this.front = g.localToWorld(new THREE.Vector3(0, 0, 1.0));       // donde se pone el jugador
    this.focusPoint = g.localToWorld(new THREE.Vector3(0, 1.62, 0.25)); // pantalla
    this.trayPoint = g.localToWorld(new THREE.Vector3(0, 0.6, 0.6));    // sale el premio
    this.signPoint = g.localToWorld(new THREE.Vector3(0, 2.3, 0.2));
  }

  setEnabled(on) {
    this.enabled = Boolean(on);
    this.group.visible = this.enabled;
    this.collider?.setActive(this.enabled);
  }

  reattachToWorld(world) {
    this.world = world;
    this.collider = world.addCollider(this.cfg.x, 0, this.cfg.z, 1.25, 2.5, 0.95, this.cfg.ry);
    this.collider.setActive(this.enabled);
  }

  /** Elimina la máquina de la escena y libera sus geometrías/materiales. */
  dispose(scene) {
    scene.remove(this.group);
    this.group.traverse((o) => {
      if (o.isInstancedMesh) o.dispose(); // atributos de instancia (matrices y colores)
      if (o.isLight) o.dispose?.();
      if (o.geometry) o.geometry.dispose();
      if (!o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) m.dispose();
    });
    for (const tex of this.reelTex ?? []) tex.dispose();
    this.signMat?.map?.dispose();
  }

  setReelSymbol(tex, key) {
    const n = this.symKeys.length;
    const k = Math.max(0, this.symKeys.indexOf(key));
    tex.offset.y = 1 - (k + 1) / n;
  }

  startSpin() {
    this.spinning = [true, true, true];
    this.leverT = 1;
  }

  stopReel(i, key) {
    this.spinning[i] = false;
    this.setReelSymbol(this.reelTex[i], key);
  }

  celebrate(level, duration) {
    this.celebrateLevel = level;
    this.celebrateT = duration;
  }

  update(dt, time) {
    // Rodillos 3D
    for (let i = 0; i < 3; i++) {
      if (this.spinning[i]) this.reelTex[i].offset.y += (CONFIG.slots.spinSpeed * dt) / this.symKeys.length;
    }
    if (this.remoteAnim) {
      const ra = this.remoteAnim;
      ra.t += dt;
      for (let i = 0; i < 3; i++) {
        if (!ra.stopped[i] && ra.t >= CONFIG.slots.reelStopTimes[i] + 0.35 * i) {
          ra.stopped[i] = true;
          this.stopReel(i, ra.symbols[i]);
        }
      }
      if (ra.stopped.every(Boolean)) {
        const prize = this.theme.prizes[ra.prizeId];
        if (prize && prize.match > 0 && prize.rarity !== 'trap') {
          const level = { common: 1, uncommon: 2, rare: 3, legendary: 4 }[prize.rarity] ?? 1;
          this.celebrate(level, prize.rarity === 'legendary' ? 6 : 1.2 + level * 0.4);
        }
        this.remoteAnim = null;
      }
    }

    // Palanca: baja rápido y vuelve despacio
    this.leverT = Math.max(0, this.leverT - dt * 1.6);
    const pull = this.leverT > 0.75 ? (1 - this.leverT) * 4 : this.leverT / 0.75;
    this.lever.rotation.x = pull * 1.1;

    // Bombillas, cartel y luz
    const nb = this.bulbs.count;
    const busy = this.spinning.some(Boolean);
    this.celebrateT = Math.max(0, this.celebrateT - dt);
    let signK = 1;
    let lightK = 1;
    if (this.jammed) {
      // Averiada: luces muertas y parpadeo rojo
      signK = Math.random() < 0.15 ? 1.2 : 0.15;
      lightK = signK * 0.5;
      for (let j = 0; j < nb; j++) this.bulbs.setColorAt(j, this._bulbColor.setRGB(0.05, 0.02, 0.02));
      this.signMat.color.setRGB(2 * signK, 0.3 * signK, 0.3 * signK);
    } else {
      const celebrating = this.celebrateT > 0;
      const speed = celebrating ? 30 : busy ? 14 : SlotMachine.hot ? 22 : 5;
      const step = Math.floor(time * speed);
      for (let j = 0; j < nb; j++) {
        if (celebrating && this.celebrateLevel >= 3) {
          this._bulbColor.setHSL(Math.random(), 1, 0.6).multiplyScalar(3);
        } else {
          const on = (step + j) % 3 === 0;
          this._bulbColor.copy(on ? this.color : WHITE).multiplyScalar(on ? 3 : 0.5);
        }
        this.bulbs.setColorAt(j, this._bulbColor);
      }
      // Parpadeo típico de neón viejo (o estroboscópico al celebrar)
      if (celebrating) signK = Math.sin(time * 40) > 0 ? 2.5 : 0.6;
      else signK = Math.sin(time * 0.9 + this.cfg.x) > 0.97 ? 0.2 : 1;
      lightK = celebrating ? 1 + this.celebrateLevel * 0.8 * (signK > 1 ? 1 : 0.3) : signK;
      this.signMat.color.setScalar(2 * signK);
    }
    this.bulbs.instanceColor.needsUpdate = true;
    this.halo.material.opacity = 0.35 * Math.min(1.5, signK);
    if (this.light) this.light.intensity = 4 * lightK;
  }
}
SlotMachine.hot = false; // Hora del jackpot: luces frenéticas en todas las máquinas
const WHITE = new THREE.Color(1, 0.9, 0.7);

// =============================================================
//  Vista cercana (HTML) con los 3 rodillos
// =============================================================
const CELL = 96;      // px por símbolo
const WINDOW_H = 240; // alto de la ventana de los rodillos
const CENTER_TOP = WINDOW_H / 2 - CELL / 2;

class SlotOverlay {
  constructor() {
    const root = (this.root = document.createElement('div'));
    root.className = 'slot-overlay hidden';
    root.innerHTML = `
      <div class="slot-cabinet">
        <div class="slot-bulbs">${'<i></i>'.repeat(22)}</div>
        <div class="slot-name"></div>
        <div class="slot-theme"></div>
        <div class="slot-window">
          ${'<div class="slot-reel"><div class="slot-cell"></div><div class="slot-cell"></div><div class="slot-cell"></div><div class="slot-cell"></div></div>'.repeat(3)}
          <div class="slot-payline"></div>
        </div>
        <div class="slot-result"><div class="slot-result-title"></div><div class="slot-result-detail"></div></div>
        <div class="slot-info"></div>
      </div>
      <div class="slot-rain"></div>`;
    document.body.appendChild(root);
    this.cabinet = root.querySelector('.slot-cabinet');
    this.name = root.querySelector('.slot-name');
    this.themeEl = root.querySelector('.slot-theme');
    this.reels = [...root.querySelectorAll('.slot-reel')];
    this.cells = this.reels.map((r) => [...r.querySelectorAll('.slot-cell')]);
    this.cellIdx = this.reels.map(() => [null, null, null, null]);
    this.resultTitle = root.querySelector('.slot-result-title');
    this.resultDetail = root.querySelector('.slot-result-detail');
    this.info = root.querySelector('.slot-info');
    this.rain = root.querySelector('.slot-rain');
  }

  open(machine) {
    const css = `#${machine.color.getHexString()}`;
    this.root.style.setProperty('--neon', css);
    this.root.className = 'slot-overlay';
    this.name.textContent = machine.cfg.name;
    this.themeEl.textContent = `${machine.theme.label} — ${machine.theme.desc ?? ''}${SlotMachine.hot ? ' · 🎰 HORA DEL JACKPOT' : ''}`;
    this.resultTitle.textContent = '';
    this.resultDetail.textContent = '';
    this.info.textContent = `${machine.lastCost ?? machine.cfg.cost} FICHAS · TIRADAS ${machine.usesLeft}/${machine.cfg.usesPerWave}`;
    this.reels.forEach((r) => r.classList.remove('win', 'stopped', 'suspense'));
    this.cellIdx = this.reels.map(() => [null, null, null, null]);
  }

  close() {
    this.root.classList.add('hidden');
    this.rain.innerHTML = '';
  }

  /** Dibuja un rodillo en la posición continua `p` (en símbolos). */
  renderReel(i, reel) {
    const base = Math.floor(reel.p) - 1;
    const cells = this.cells[i];
    for (let j = 0; j < 4; j++) {
      const idx = base + j;
      const el = cells[j];
      if (this.cellIdx[i][j] !== idx) {
        this.cellIdx[i][j] = idx;
        el.textContent = CONFIG.slots.symbols[reel.symbolAt(idx)];
      }
      el.style.transform = `translateY(${CENTER_TOP + (reel.p - idx) * CELL}px)`;
    }
    this.reels[i].classList.toggle('blur', reel.phase === 'spin');
  }

  reelStopped(i) {
    const r = this.reels[i];
    r.classList.remove('suspense');
    r.classList.add('stopped');
    r.animate([{ transform: 'translateY(6px)' }, { transform: 'translateY(0)' }], { duration: 160, easing: 'ease-out' });
    this.cabinet.animate(
      [{ transform: 'translate(-50%, -50%) translateX(-3px)' }, { transform: 'translate(-50%, -50%) translateX(3px)' }, { transform: 'translate(-50%, -50%)' }],
      { duration: 110 }
    );
  }

  suspense(on) {
    this.root.classList.toggle('suspense', on);
    this.reels[2].classList.toggle('suspense', on);
  }

  highlight(indices) {
    for (const i of indices) this.reels[i].classList.add('win');
  }

  showResult(title, detail, rarity) {
    this.root.classList.add(`r-${rarity}`);
    this.resultTitle.textContent = title;
    this.resultDetail.textContent = detail;
    this.resultTitle.animate(
      [{ transform: 'scale(2.2)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }],
      { duration: 320, easing: 'cubic-bezier(.2,1.6,.4,1)' }
    );
  }

  /** Lluvia de fichas en pantalla (jackpot / lluvia de fichas). */
  chipRain(n) {
    for (let k = 0; k < n; k++) {
      const c = document.createElement('i');
      c.className = 'rain-chip';
      c.style.left = `${Math.random() * 100}%`;
      c.style.animationDelay = `${Math.random() * 1.2}s`;
      c.style.animationDuration = `${0.9 + Math.random() * 0.8}s`;
      this.rain.appendChild(c);
    }
  }
}

// =============================================================
//  Sistema de tragaperras
// =============================================================
export class SlotSystem {
  /**
   * @param {object} deps { scene, world, effects, ui }
   */
  constructor({ scene, world, effects, ui }) {
    this.effects = effects;
    this.ui = ui;
    this.scene = scene;
    this.world = world;
    this.unlockedIds = new Set();
    this.machines = [];
    this.baseMachines = [];
    this.extraMachines = [];
    this.overlay = new SlotOverlay();
    this.spin = null;
    this.time = 0;
    this.forcedPrize = null; // depuración: premio de la siguiente tirada
    this.lightsEnabled = true;
    this.costMul = 1;        // reliquias (Palanca del caos: 0.5)
    this.chaosMode = false;  // reliquia: el premio es totalmente aleatorio
    this.oddsBoost = null;   // Hora del jackpot: { rare, legendary, trap } multiplicadores
    this._confettiColor = new THREE.Color();
    this.rebuild(world);

    // Callbacks que conecta main.js
    this.getCoins = () => 0;
    this.onSpend = null;     // (cost) => boolean   (¿se pudo pagar?)
    this.onPrize = null;     // (id, prize, machine) => { detail }
  }

  /** Reconstruye las máquinas con los puntos de aparición del mapa activo. */
  rebuild(world = this.world) {
    this.world = world;
    for (const m of this.machines) m.dispose(this.scene);
    const cfgs = world?.currentMap?.spawns?.slots ?? CONFIG.slots.machines;
    this.baseMachines = cfgs.filter((c) => !c.id).map((cfg) => new SlotMachine(cfg, this.scene, world));
    this.extraMachines = cfgs.filter((c) => c.id).map((cfg) => {
      const m = new SlotMachine(cfg, this.scene, world);
      m.setEnabled(false);
      return m;
    });
    this.machines = [...this.baseMachines, ...this.extraMachines];
    this.setUnlockedMachines(this.unlockedIds);
    this.setLightsEnabled(this.lightsEnabled);
  }

  /**
   * Luces puntuales de las máquinas: cada luz encarece TODOS los píxeles iluminados,
   * así que los presets bajos las apagan (el neón y el halo siguen visibles).
   */
  setLightsEnabled(on) {
    this.lightsEnabled = Boolean(on);
    for (const m of this.machines) if (m.light) m.light.visible = this.lightsEnabled;
  }

  /** true mientras se está jugando (el jugador no puede moverse ni disparar). */
  get busy() { return this.spin !== null; }
  get focusPoint() { return this.spin?.machine.focusPoint ?? null; }

  /** Al empezar cada oleada se recargan las tiradas y se reparan las máquinas. */
  resetUses() {
    for (const m of this.machines) {
      m.usesLeft = m.cfg.usesPerWave;
      m.jammed = false;
      m.remoteUserId = null;
      m.remoteUserName = '';
      m.remoteAnim = null;
    }
  }

  findById(id) {
    return this.machines.find((m) => m.cfg.id === id) ?? null;
  }

  startRemoteSpin(machineId, { userId, userName, usesLeft, jammed, prizeId, symbols }) {
    const m = this.findById(machineId);
    if (!m) return null;
    m.remoteUserId = userId;
    m.remoteUserName = userName || 'Aliado';
    if (typeof usesLeft === 'number') m.usesLeft = usesLeft;
    if (typeof jammed === 'boolean') m.jammed = jammed;
    m.startSpin();
    m.remoteAnim = {
      t: 0,
      prizeId: prizeId || 'nothing',
      symbols: symbols || [m.symKeys[0], m.symKeys[1] ?? m.symKeys[0], m.symKeys[0]],
      stopped: [false, false, false],
    };
    return m;
  }

  clearRemoteUser(machineId) {
    const m = this.findById(machineId);
    if (!m) return;
    m.remoteUserId = null;
    m.remoteUserName = '';
  }

  reset() {
    if (this.spin) this.overlay.close();
    this.spin = null;
    this.forcedPrize = null;
    this.resetUses();
  }

  /** Re-registra los colisionadores de las máquinas tras reconstruir el mapa. */
  reattachToWorld(world) {
    for (const m of this.machines) m.reattachToWorld(world);
  }

  /** Depuración: recorre los premios para forzar el de la siguiente tirada. */
  cycleForcedPrize() {
    const ids = Object.keys(CONFIG.slots.prizes);
    const i = this.forcedPrize ? ids.indexOf(this.forcedPrize) + 1 : 0;
    this.forcedPrize = i < ids.length ? ids[i] : null;
    return this.forcedPrize;
  }

  /** Activa o desactiva las máquinas extra desbloqueadas en el Arsenal. */
  setUnlockedMachines(enabledIds) {
    this.unlockedIds = new Set(enabledIds ?? []);
    for (const m of this.extraMachines) {
      m.setEnabled(this.unlockedIds.has(m.cfg.id));
    }
  }

  nearestMachine(player) {
    let best = null, bestD = CONFIG.slots.interactRange;
    for (const m of this.machines) {
      if (!m.enabled) continue;
      const d = Math.hypot(player.position.x - m.front.x, player.position.z - m.front.z);
      if (d < bestD) { best = m; bestD = d; }
    }
    return best;
  }

  /** Coste efectivo de una tirada (reliquias). */
  costOf(machine) {
    return Math.max(1, Math.round(machine.cfg.cost * this.costMul));
  }

  /** Activa o desactiva la Hora del jackpot (probabilidades y luces). */
  setOddsBoost(boost) {
    this.oddsBoost = boost;
    SlotMachine.hot = Boolean(boost);
  }

  /** Devuelve el aviso y datos de interacción si hay una máquina cerca. */
  nearestInteractable(player) {
    if (this.spin) return null;
    const m = this.nearestMachine(player);
    if (!m) return null;
    const dist = Math.hypot(player.position.x - m.front.x, player.position.z - m.front.z);
    const cost = this.costOf(m);
    let text, bad = false, canPlay = false;
    if (m.remoteUserId) { text = `${m.cfg.name} — EN USO POR ${m.remoteUserName}`; bad = true; }
    else if (m.jammed) { text = `${m.cfg.name} — ATASCADA hasta la próxima oleada`; bad = true; }
    else if (m.usesLeft <= 0) { text = `${m.cfg.name} — sin tiradas en esta oleada`; bad = true; }
    else {
      const enough = this.getCoins() >= cost;
      text = `[E] Jugar ${m.cfg.name} (${m.theme.label}) · coste: ${cost} fichas · tiradas ${m.usesLeft}/${m.cfg.usesPerWave}${SlotMachine.hot ? ' · 🎰 JACKPOT x' : ''}`;
      if (!enough) { text += ' · FICHAS INSUFICIENTES'; bad = true; }
      canPlay = enough;
    }
    return { machine: m, dist, text, bad, canPlay };
  }

  interact(info) {
    const cost = this.costOf(info.machine);
    if (info.canPlay && this.onSpend?.(cost)) {
      info.machine.lastCost = cost;
      this.start(info.machine);
      return true;
    }
    sfx.denied();
    this.ui.shakePrompt();
    return false;
  }

  update(dt, player, input, { managePrompt = true } = {}) {
    this.time += dt;
    for (const m of this.machines) {
      if (!m.enabled) continue;
      m.update(dt, this.time);
      // Máquina atascada: echa humo
      if (m.jammed) {
        m.smokeT -= dt;
        if (m.smokeT <= 0) {
          m.smokeT = 0.25;
          this.effects.smoke(m.signPoint);
          if (Math.random() < 0.3) this.effects.impact(m.focusPoint, 'armor');
        }
      }
      // Jackpot: confeti de colores desde el cartel
      if (m.celebrateT > 0 && m.celebrateLevel >= 3 && Math.random() < dt * 12) {
        this.effects.confetti(m.signPoint, this._confettiColor.setHSL(Math.random(), 1, 0.6), 12);
      }
    }

    if (this.spin) {
      this.updateSpin(dt);
      return;
    }

    if (!managePrompt) return;

    // --- Proximidad y aviso "[E] Jugar" ---
    const info = this.nearestInteractable(player);
    if (!info) { this.ui.showPrompt(null); return; }
    this.ui.showPrompt(info.text, info.bad);

    if (input.consumePress('KeyE')) {
      this.interact(info);
    }
  }

  // =============================================================
  //  Sorteo
  // =============================================================
  rollPrize(machine) {
    const prizes = machine.theme.prizes;
    if (this.forcedPrize) {
      const id = this.forcedPrize;
      this.forcedPrize = null;
      if (prizes[id]) return id;
    }
    // Palanca del caos: cualquier premio del tema con la misma probabilidad
    if (this.chaosMode) {
      const ids = Object.keys(prizes);
      return ids[Math.floor(Math.random() * ids.length)];
    }
    const prof = CONFIG.slots.oddsProfiles[machine.cfg.odds] ?? CONFIG.slots.oddsProfiles.standard;
    const boost = this.oddsBoost ?? {};
    const entries = Object.entries(prizes).map(([id, p]) => [id, p.weight * (prof[p.rarity] ?? 1) * (boost[p.rarity] ?? 1)]);
    const total = entries.reduce((s, [, w]) => s + w, 0);
    let r = Math.random() * total;
    for (const [id, w] of entries) {
      r -= w;
      if (r <= 0) return id;
    }
    return 'nothing';
  }

  /** Traduce el premio a símbolos (3 iguales, 2 iguales o ninguno) y decide si hay casi-gane. */
  buildSymbols(prize, machine) {
    const keys = machine.symKeys;
    const pick = (exclude) => {
      const list = keys.filter((k) => !exclude.includes(k));
      return list[Math.floor(Math.random() * list.length)];
    };
    const hasTriple = (s) => Object.values(machine.theme.prizes).some((p) => p.symbol === s && p.match === 3);
    // Símbolo de casi-gane: el del premio legendario del tema (o el 7)
    const teaseSym = Object.values(machine.theme.prizes).find((p) => p.rarity === 'legendary' && p.match === 3)?.symbol
      ?? (keys.includes('seven') ? 'seven' : keys[0]);
    const s = prize.symbol;

    if (prize.match === 3) return { symbols: [s, s, s], tease: null, win: [0, 1, 2] };
    if (prize.match === 2) {
      const o = pick([s]);
      const r = Math.random();
      if (r < 0.7) return { symbols: [s, s, o], tease: hasTriple(s) ? s : null, win: [0, 1] };
      if (r < 0.85) return { symbols: [s, o, s], tease: null, win: [0, 2] };
      return { symbols: [o, s, s], tease: null, win: [1, 2] };
    }
    // Nada: a veces casi-gane 7-7-✗ para dar emoción
    if (Math.random() < CONFIG.slots.nearMissChance) {
      return { symbols: [teaseSym, teaseSym, pick([teaseSym])], tease: teaseSym, win: [] };
    }
    const a = pick([]);
    const b = pick([a]);
    return { symbols: [a, b, pick([a, b])], tease: null, win: [] };
  }

  // =============================================================
  //  Tirada
  // =============================================================
  start(machine, forced = null) {
    if (forced && typeof forced.usesLeft === 'number') machine.usesLeft = forced.usesLeft;
    else machine.usesLeft--;
    const prizeId = forced?.prizeId && machine.theme.prizes[forced.prizeId] ? forced.prizeId : this.rollPrize(machine);
    const prize = machine.theme.prizes[prizeId];
    const { symbols, tease, win } = forced?.symbols
      ? { symbols: forced.symbols, tease: forced.tease ?? null, win: forced.win ?? [] }
      : this.buildSymbols(prize, machine);
    const keys = machine.symKeys;

    const makeReel = (i) => {
      const seed = forced?.seeds?.[i] ?? ((Math.random() * 1e9) | 0);
      const reel = {
        p: Math.random() * 20, phase: 'spin', forced: new Map(), seed,
        from: 0, to: 0, dur: 0, k: 0, f: 0, teasing: false, holdT: 0, lastIdx: 0,
      };
      reel.symbolAt = (idx) => reel.forced.get(idx) ?? symbolHash(idx, seed, keys);
      return reel;
    };

    this.spin = {
      machine, prizeId, prize, symbols, tease, win,
      t: 0, phase: 'spinning', resultT: 0,
      reels: [0, 1, 2].map(makeReel),
    };
    machine.startSpin();
    this.overlay.open(machine);
    sfx.lever();
    this.effects.addTrauma(0.1);
  }

  updateSpin(dt) {
    const s = this.spin;
    const cfg = CONFIG.slots;
    s.t += dt;

    if (s.phase === 'result') {
      s.resultT -= dt;
      if (s.resultT <= 0) {
        const doneMachine = s.machine;
        this.overlay.close();
        this.spin = null;
        this.onSpinDone?.(doneMachine);
      }
      return;
    }

    s.reels.forEach((r, i) => {
      switch (r.phase) {
        case 'spin': {
          r.p += cfg.spinSpeed * dt;
          const prevStopped = i === 0 || s.reels[i - 1].phase === 'stopped';
          if (s.t >= cfg.reelStopTimes[i] && prevStopped) this.beginStop(i);
          break;
        }
        case 'stopping': {
          r.k += dt;
          const t = Math.min(1, r.k / r.dur);
          r.p = r.from + (r.to - r.from) * easeOutCubic(t);
          if (t >= 1) {
            if (r.teasing) { r.phase = 'hold'; r.holdT = 0.45; }
            else this.reelStopped(i);
          }
          break;
        }
        case 'hold': // casi-gane: se queda a medio camino... y cae
          r.holdT -= dt;
          r.p = r.to + Math.sin(s.t * 60) * 0.015;
          if (r.holdT <= 0) { r.phase = 'snap'; r.from = r.p; r.to = r.f; r.k = 0; r.dur = 0.2; }
          break;
        case 'snap': {
          r.k += dt;
          const t = Math.min(1, r.k / r.dur);
          r.p = r.from + (r.to - r.from) * easeOutBack(t);
          if (t >= 1) this.reelStopped(i);
          break;
        }
      }
      // Clic cada vez que pasa un símbolo
      const idx = Math.floor(r.p);
      if (idx !== r.lastIdx && r.phase !== 'stopped') { r.lastIdx = idx; sfx.tick(); }
      this.overlay.renderReel(i, r);
    });

    if (s.reels.every((r) => r.phase === 'stopped')) this.resolve();
  }

  beginStop(i) {
    const s = this.spin;
    const r = s.reels[i];
    const speed = CONFIG.slots.spinSpeed;
    const tease = i === 2 && s.tease && s.symbols[0] === s.symbols[1];
    r.f = Math.ceil(r.p) + (tease ? 9 : 4);
    r.forced.set(r.f, s.symbols[i]);
    if (tease) {
      // El símbolo que completaría el trío pasa justo antes del definitivo
      r.forced.set(r.f - 1, s.tease);
      const keys = s.machine.symKeys;
      r.forced.set(r.f + 1, s.symbols[i] === s.tease ? keys.find((k) => k !== s.tease) : s.symbols[i]);
      r.teasing = true;
      this.overlay.suspense(true);
      sfx.suspense();
      this.effects.addTrauma(0.15);
    }
    r.from = r.p;
    r.to = tease ? r.f - 0.5 : r.f;
    r.dur = (3 * (r.to - r.from)) / speed + (tease ? CONFIG.slots.nearMissExtra : 0);
    r.k = 0;
    r.phase = 'stopping';
  }

  reelStopped(i) {
    const s = this.spin;
    const r = s.reels[i];
    r.p = r.f;
    r.phase = 'stopped';
    s.machine.stopReel(i, s.symbols[i]);
    this.overlay.reelStopped(i);
    this.overlay.suspense(false);
    sfx.reelStop(i);
    this.effects.addTrauma(0.12 + i * 0.05);
    // Anticipación: los dos primeros coinciden
    if (i === 1 && s.symbols[0] === s.symbols[1]) {
      this.overlay.highlight([0, 1]);
      sfx.win(0);
    }
  }

  resolve() {
    const s = this.spin;
    const { prize, machine } = s;
    s.phase = 'result';
    const legendary = prize.rarity === 'legendary';
    s.resultT = legendary ? 3.4 : CONFIG.slots.resultTime;

    const res = this.onPrize?.(s.prizeId, prize, machine) || {};
    const nearMiss = s.tease && s.symbols[2] !== s.tease;
    const title = nearMiss && prize.match === 0 ? '¡CASI!' : prize.label;
    const detail = nearMiss && prize.match === 0 ? 'Por un pelo...' : res.detail ?? '';
    this.overlay.highlight(s.win);
    this.overlay.showResult(title, detail, prize.rarity);

    // Juice según rareza
    const level = { common: 1, uncommon: 2, rare: 3, legendary: 4, trap: 0 }[prize.rarity];
    if (nearMiss) sfx.nearMiss();
    if (prize.match === 0) { if (!nearMiss) sfx.lose(); }
    else if (prize.rarity === 'trap') sfx.trap();
    else if (legendary) sfx.jackpot();
    else sfx.win(level);

    if (prize.rarity === 'trap') {
      this.effects.addTrauma(0.6);
      this.effects.explosion(machine.focusPoint, 1, false);
    } else if (prize.match > 0) {
      machine.celebrate(level, legendary ? 6 : 1.2 + level * 0.4);
      this.effects.addTrauma(legendary ? 1 : 0.1 + level * 0.1);
      this.effects.confetti(machine.signPoint, machine.color, 15 + level * 15);
      if (legendary || s.prizeId === 'chipRain') this.overlay.chipRain(legendary ? 70 : 30);
    }
  }
}
