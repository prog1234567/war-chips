// =============================================================
//  UI: HUD militar en HTML/CSS superpuesto al canvas (vida, oleada,
//  fichas, mira, hit marker, números de daño, banners y pantallas).
// =============================================================

import * as THREE from 'three';
import { CONFIG } from './config.js';

const $ = (id) => document.getElementById(id);
const MAX_DAMAGE_NUMBERS = 40;
const NOTIF_KICKERS = {
  mission: 'MISIÓN COMPLETADA', level: 'ASCENSO DE NIVEL', achievement: 'LOGRO DESBLOQUEADO',
  event: 'EVENTO EN EL MAPA', perk: 'MEJORA OBTENIDA', synergy: 'SINERGIA ACTIVADA',
  relic: 'RELIQUIA OBTENIDA', curse: 'PACTO MALDITO', weapon: 'ARMA OBTENIDA',
};

/** Nombre legible de una tecla (KeyboardEvent.code). */
function keyLabel(code) {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const names = {
    ControlLeft: 'CTRL', ControlRight: 'CTRL DER.', ShiftLeft: 'SHIFT', ShiftRight: 'SHIFT DER.',
    AltLeft: 'ALT', Space: 'ESPACIO', Tab: 'TAB', CapsLock: 'BLOQ MAYÚS',
  };
  return names[code] ?? code.toUpperCase();
}

export class UI {
  constructor() {
    this.el = {
      hud: $('hud'),
      healthFill: $('health-fill'),
      healthText: $('health-text'),
      wave: $('wave-value'),
      status: $('wave-status'),
      coins: $('coins-value'),
      coinBox: $('coins'),
      crosshair: $('crosshair'),
      hitmarker: $('hitmarker'),
      damageFlash: $('damage-flash'),
      vignette: $('vignette'),
      banner: $('wave-banner'),
      bannerTitle: $('banner-title'),
      bannerSub: $('banner-sub'),
      numbers: $('damage-numbers'),
      fps: $('fps'),
      debugStats: $('debug-stats'),
      mapName: $('map-name'),
      mapLoading: $('map-loading'),
      mlTitle: $('ml-title'),
      mlSub: $('ml-sub'),
      mlBarFill: $('ml-bar-fill'),
      waveMod: $('wave-mod'),
      rouletteHud: $('roulette-hud'),
      rouletteHudHist: $('roulette-hud-hist'),
    };
    this.spread = 0;          // apertura extra de la mira (px)
    this.coinsTarget = 0;
    this.coinsShown = 0;      // valor mostrado (sube con efecto "contador")
    this.numbers = [];        // números de daño activos
    this.numberPool = [];     // elementos DOM reutilizables
    this.lastStatus = '';
    this._v = new THREE.Vector3();

    // Elementos añadidos con las tragaperras y el arsenal
    Object.assign(this.el, {
      weapons: $('weapons'),
      weaponList: $('weapon-list'),
      ammoMag: $('ammo-mag'),
      ammoReserve: $('ammo-reserve'),
      reloadBar: $('reload-bar'),
      buffs: $('buffs'),
      prompt: $('prompt'),
      toasts: $('toasts'),
      scope: $('scope'),
      shieldFlash: $('shield-flash'),
      combo: $('combo'),
      comboInner: $('combo-inner'),
      comboCount: $('combo-count'),
      comboMult: $('combo-mult'),
      comboBar: $('combo-bar'),
      comboFlash: $('combo-flash'),
      streaks: $('streaks'),
      notifications: $('notifications'),
    });
    this.lastComboCount = 0;
    this.notifQueue = [];
    this.notifBusy = false;

    // Movimiento: dash, postura, líneas de velocidad
    Object.assign(this.el, {
      dash: $('dash'),
      stance: $('stance'),
      speedlines: $('speedlines'),
    });
    this.dashWasReady = true;
    this.lastStance = '';
    this.gap = 6;
    this.crouchAim = false;
    this.buffEls = new Map();
    this.lastAmmo = '';
    this.lastPrompt = null;
    this.fillControls();
  }

  /** Rellena los controles de la pantalla de inicio/pausa a partir de CONFIG. */
  fillControls() {
    const mv = CONFIG.movement;
    const crouch = mv.crouch.keys.map(keyLabel).join(' / ');
    const dash = [...mv.dash.keys.map(keyLabel), ...(mv.dash.doubleTapEnabled ? [`${keyLabel(mv.dash.doubleTapKey)} x2`] : [])].join(' / ');
    $('ctl-crouch').textContent = crouch;
    $('ctl-crouch-mode').textContent = mv.crouch.mode === 'toggle' ? 'alternar' : 'mantener';
    $('ctl-dash').textContent = dash;
    $('dash-key').textContent = keyLabel(mv.dash.keys[0] ?? mv.dash.doubleTapKey);
    const quick = $('ctl-quick');
    if (quick) quick.textContent = keyLabel(CONFIG.weapons.quickSwitchKey);
  }

  // ---------- Estado del arma (calor / carga) ----------
  /** @param {{heat: number|null, overheated: boolean, charge: number|null}} info */
  setWeaponStatus(info) {
    const heatEl = this.el.heat ??= $('heat');
    const bar = this.el.heatBar ??= $('heat-bar');
    const label = this.el.heatLabel ??= $('heat-label');
    const ring = this.el.chargeRing ??= $('charge-ring');
    const hasHeat = info.heat !== null;
    heatEl.classList.toggle('hidden', !hasHeat);
    label.classList.toggle('hidden', !info.overheated);
    if (hasHeat) {
      bar.style.width = `${Math.round(info.heat * 100)}%`;
      heatEl.classList.toggle('hot', info.heat > 0.7 || info.overheated);
    }
    const charging = info.charge !== null && info.charge > 0;
    ring.classList.toggle('hidden', !charging);
    if (charging) {
      ring.style.setProperty('--p', info.charge.toFixed(3));
      ring.classList.toggle('full', info.charge >= 1);
    }
  }

  // ---------- Mejoras roguelike ----------
  setPerks(list) {
    const box = this.el.perks ??= $('perks-hud');
    const key = list.map((p) => `${p.kind}${p.name}${p.stacks}`).join('|');
    if (key === this.lastPerks) return;
    this.lastPerks = key;
    box.innerHTML = list.map((p) =>
      `<span class="perk-pill k-${p.kind}" style="--pc:${p.color ?? '#ccc'}" title="${p.name}">${p.icon}${p.stacks > 1 ? `<i>${p.stacks}</i>` : ''}</span>`
    ).join('');
  }

  // ---------- Eventos del mapa ----------
  setEvents(list) {
    const box = this.el.events ??= $('events-hud');
    const key = list.map((e) => `${e.id}${Math.ceil(e.remaining)}`).join('|');
    if (key === this.lastEvents) return;
    this.lastEvents = key;
    box.innerHTML = list.map((e) =>
      `<div class="event-pill" style="--ec:${e.color}">${e.icon} ${e.name}${e.remaining > 0 ? ` · ${Math.ceil(e.remaining)}s` : ''}</div>`
    ).join('');
  }

  /** Capa de clima: overlay = 'storm' | 'fog', k = 0..1 */
  setWeather(overlay, k) {
    const el = overlay === 'storm' ? (this.el.storm ??= $('weather-storm')) : (this.el.fog ??= $('weather-fog'));
    if (el) el.style.opacity = k.toFixed(3);
  }

  lightning() {
    const el = this.el.lightning ??= $('lightning-flash');
    el.animate(
      [{ opacity: 0 }, { opacity: 0.85, offset: 0.05 }, { opacity: 0.1, offset: 0.2 }, { opacity: 0.6, offset: 0.3 }, { opacity: 0 }],
      { duration: 600, easing: 'ease-out' }
    );
  }

  /** Destello de pantalla de color (aturdidora, resurrección...). */
  screenFlash(color = '#ffffff', opacity = 0.8, duration = 500) {
    const f = this.el.comboFlash;
    f.style.background = color;
    f.animate([{ opacity }, { opacity: 0 }], { duration, easing: 'ease-out' });
  }

  // ---------- Movimiento ----------
  /** Carga del dash (0..1) en el indicador circular. */
  setDash(charge) {
    const ready = charge >= 1;
    this.el.dash.style.setProperty('--p', charge.toFixed(3));
    if (ready !== this.dashWasReady) {
      this.dashWasReady = ready;
      this.el.dash.classList.toggle('ready', ready);
    }
  }

  dashReady() {
    this.el.dash.animate(
      [{ transform: 'scale(1.6)', filter: 'brightness(2.5)' }, { transform: 'scale(1)', filter: 'brightness(1)' }],
      { duration: 400, easing: 'cubic-bezier(.2,1.6,.4,1)' }
    );
  }

  dashDenied() {
    this.el.dash.animate(
      [{ transform: 'translateX(-5px)' }, { transform: 'translateX(5px)' }, { transform: 'none' }],
      { duration: 150 }
    );
  }

  setStance(crouching, sliding) {
    const s = sliding ? 'slide' : crouching ? 'crouch' : '';
    if (s === this.lastStance) return;
    this.lastStance = s;
    this.el.stance.classList.toggle('hidden', !s);
    this.el.stance.textContent = sliding ? '» DESLIZANDO' : '▼ AGACHADO';
    this.el.speedlines.classList.toggle('slide', sliding);
  }

  /** Destello de líneas de velocidad en los bordes. */
  speedLines(strength = 1, duration = 350) {
    this.el.speedlines.animate(
      [{ opacity: strength, transform: 'scale(1.15)' }, { opacity: 0, transform: 'scale(1)' }],
      { duration, easing: 'ease-out' }
    );
  }

  // ---------- Arsenal ----------
  /** Lista de armas que llevas (se llama solo cuando cambia el inventario). */
  setWeapons(inventory, index) {
    this.el.weaponList.innerHTML = inventory.map((w, i) => {
      const r = CONFIG.weapons.rarities[w.rarity];
      const color = w.def.legendary ? '' : (w.rarity !== 'common' ? `style="--wr:${r.color}"` : '');
      const icons = w.modList?.map((m) => m.icon).join('') ?? '';
      return `
      <div class="wslot ${i === index ? 'active' : ''} ${w.def.legendary ? 'legendary' : ''} wr-${w.rarity}" ${color}>
        <span class="wmods">${icons}</span>
        <span class="key">${i + 1}</span>
        <span class="wname">${w.def.short}</span>
        <span class="stars">${'★'.repeat(w.upgrades)}</span>
      </div>`;
    }).join('');
    // Detalle del arma actual: rareza + modificadores + munición
    const cur = inventory[index];
    const mods = $('weapon-mods');
    if (mods && cur) {
      const r = CONFIG.weapons.rarities[cur.rarity];
      const ammo = CONFIG.weapons.ammoTypes[cur.def.ammo];
      mods.innerHTML = `<span style="color:${r.color}">${r.label}</span>`
        + (cur.modList.length ? ` · ${cur.modList.map((m) => `${m.icon} ${m.label}`).join(' · ')}` : '')
        + (ammo ? ` · <span class="ammo-type">${ammo.icon} ${ammo.name}</span>` : '');
    }
    this.lastAmmo = '';
  }

  /** Munición del arma actual + barra de recarga (0..1, o null si no recarga). */
  setAmmo(mag, magSize, reserve, reload) {
    const res = reserve === Infinity ? '∞' : reserve;
    const key = `${mag}|${magSize}|${res}|${reload !== null}`;
    if (key !== this.lastAmmo) {
      this.lastAmmo = key;
      this.el.ammoMag.textContent = mag;
      this.el.ammoReserve.textContent = `/ ${res}`;
      this.el.ammoMag.classList.toggle('low', mag <= Math.ceil(magSize * 0.25));
      this.el.weapons.classList.toggle('reloading', reload !== null);
    }
    this.el.reloadBar.style.width = reload !== null ? `${reload * 100}%` : '0%';
  }

  setScope(on) {
    this.el.scope.classList.toggle('hidden', !on);
    this.el.crosshair.style.opacity = on ? 0 : 1;
  }

  // ---------- Potenciadores ----------
  setBuffs(list) {
    const seen = new Set();
    for (const b of list) {
      seen.add(b.id);
      let el = this.buffEls.get(b.id);
      if (!el) {
        el = document.createElement('div');
        el.className = `buff b-${b.id}`;
        el.innerHTML = `<span class="icon">${b.icon}</span><span class="bname">${b.name}</span><span class="btime"></span><div class="bbar"><i></i></div>`;
        this.el.buffs.appendChild(el);
        el.animate([{ transform: 'translateX(-40px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 250 });
        this.buffEls.set(b.id, el);
      }
      el.querySelector('.btime').textContent = `${Math.ceil(b.time)}s`;
      el.querySelector('.bbar i').style.width = `${b.ratio * 100}%`;
      el.classList.toggle('ending', b.time < 3);
    }
    for (const [id, el] of this.buffEls) {
      if (!seen.has(id)) { el.remove(); this.buffEls.delete(id); }
    }
  }

  // ---------- Interacción y avisos ----------
  showPrompt(text, bad = false) {
    const key = text ? `${text}|${bad}` : null;
    if (key === this.lastPrompt) return;
    this.lastPrompt = key;
    this.el.prompt.classList.toggle('hidden', !text);
    if (text) {
      this.el.prompt.textContent = text;
      this.el.prompt.classList.toggle('bad', bad);
    }
  }

  shakePrompt() {
    this.el.prompt.animate(
      [{ transform: 'translateX(-50%) translateX(-8px)' }, { transform: 'translateX(-50%) translateX(8px)' }, { transform: 'translateX(-50%)' }],
      { duration: 180 }
    );
  }

  /** Notificación emergente (logros, misiones, subida de nivel). */
  pushNotification({ kind = 'achievement', icon = '★', title = '', subtitle = '', reward = '', color = '#ffd23a' }) {
    if (!this.el.notifications) return;
    this.notifQueue.push({ kind, icon, title, subtitle, reward, color });
    this._flushNotifications();
  }

  _flushNotifications() {
    if (this.notifBusy || this.notifQueue.length === 0) return;
    const item = this.notifQueue.shift();
    this.notifBusy = true;

    const el = document.createElement('div');
    el.className = `notif-toast k-${item.kind}`;
    el.style.setProperty('--notif-color', item.color);
    el.innerHTML = `
      <div class="nt-icon">${item.icon}</div>
      <div class="nt-body">
        <div class="nt-kicker">${NOTIF_KICKERS[item.kind] ?? 'LOGRO DESBLOQUEADO'}</div>
        <div class="nt-title">${item.title}</div>
        ${item.subtitle ? `<div class="nt-sub">${item.subtitle}</div>` : ''}
      </div>
      ${item.reward ? `<div class="nt-reward">${item.reward}</div>` : ''}
    `;
    this.el.notifications.appendChild(el);
    el.animate(
      [
        { opacity: 0, transform: 'translateX(40px) scale(0.95)' },
        { opacity: 1, transform: 'translateX(0) scale(1)', offset: 0.1 },
        { opacity: 1, transform: 'translateX(0) scale(1)', offset: 0.86 },
        { opacity: 0, transform: 'translateX(20px) scale(0.97)' },
      ],
      { duration: 3400, easing: 'ease-out' }
    ).onfinish = () => {
      el.remove();
      this.notifBusy = false;
      this._flushNotifications();
    };
  }

  /** Mensaje temporal en el centro de la pantalla. */
  toast(text, color = '#ffb43a') {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = text;
    el.style.color = color;
    this.el.toasts.appendChild(el);
    el.animate(
      [{ opacity: 0, transform: 'scale(1.4)' }, { opacity: 1, transform: 'scale(1)', offset: 0.1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }],
      { duration: 2600, easing: 'ease-out' }
    ).onfinish = () => el.remove();
  }

  /** Feedback de fichas gastadas. */
  spendCoins(n) {
    this.coinsTarget = n;
    this.coinsShown = n;
    this.el.coins.textContent = n;
    this.el.coinBox.animate(
      [{ transform: 'scale(1)', filter: 'hue-rotate(0deg)' }, { transform: 'scale(0.85)', filter: 'hue-rotate(-40deg) brightness(0.7)' }, { transform: 'scale(1)' }],
      { duration: 250 }
    );
  }

  // ---------- Combo ----------
  /**
   * Estado del combo (cada frame).
   * @param {{count:number, multiplier:number, level:number, ratio:number, ending:boolean}} c
   */
  setCombo(c, color) {
    const el = this.el.combo;
    if (!el) return;
    const visible = c.count > 0;
    el.classList.toggle('active', visible);
    if (!visible) return;
    el.style.setProperty('--combo-color', color);
    // Crece con el número de kills
    el.style.setProperty('--combo-scale', (1 + Math.min(c.count, 30) * 0.025).toFixed(3));
    if (this.lastComboCount !== c.count) {
      this.lastComboCount = c.count;
      this.el.comboCount.textContent = c.count;
      this.el.comboMult.textContent = `x${c.multiplier}`;
    }
    this.el.comboBar.style.width = `${c.ratio * 100}%`;
    el.classList.toggle('ending', c.ending);
  }

  /** Pulso en cada kill. */
  comboPulse(levelUp) {
    this.el.comboInner.animate(
      [{ transform: `scale(${levelUp ? 1.7 : 1.35}) rotate(${levelUp ? -6 : -3}deg)` }, { transform: 'scale(1)' }],
      { duration: levelUp ? 380 : 220, easing: 'cubic-bezier(.2,1.6,.4,1)' }
    );
  }

  comboEnd(count) {
    this.lastComboCount = 0;
    if (count >= 3) this.toast(`COMBO x${count} TERMINADO`, '#9a9a8a');
  }

  /** Flash de pantalla del color del nivel. */
  comboFlash(color, opacity) {
    const f = this.el.comboFlash;
    f.style.background = `radial-gradient(ellipse at center, transparent 30%, ${color})`;
    f.animate([{ opacity }, { opacity: 0 }], { duration: 300, easing: 'ease-out' });
  }

  /** Mensaje de racha ("DOUBLE KILL", "RAMPAGE"...). */
  streak(text, color, index) {
    const el = document.createElement('div');
    el.className = 'streak';
    el.textContent = text;
    el.style.color = color;
    el.style.fontSize = `${36 + Math.min(index, 7) * 5}px`;
    this.el.streaks.innerHTML = '';
    this.el.streaks.appendChild(el);
    el.animate(
      [
        { opacity: 0, transform: 'scale(3) skewX(-15deg)', filter: 'blur(6px)' },
        { opacity: 1, transform: 'scale(0.92) skewX(-8deg)', filter: 'blur(0)', offset: 0.1 },
        { opacity: 1, transform: 'scale(1) skewX(-8deg)', offset: 0.2 },
        { opacity: 1, transform: 'scale(1.04) skewX(-8deg)', offset: 0.8 },
        { opacity: 0, transform: 'scale(1.2) skewX(-8deg) translateY(-20px)' },
      ],
      { duration: 1500, easing: 'ease-out' }
    ).onfinish = () => el.remove();
  }

  /** Destello al absorber un golpe con el escudo. */
  shieldFlash() {
    this.el.shieldFlash.animate([{ opacity: 0.7 }, { opacity: 0 }], { duration: 300, easing: 'ease-out' });
    this.el.shieldHud?.animate([{ filter: 'brightness(2.2)' }, { filter: 'none' }], { duration: 220 });
  }

  /**
   * Barra de escudo (sin cuenta atrás). Se oculta con 0 puntos.
   * @param {number} value puntos actuales · @param {number} capacity tamaño de la barra
   */
  setShield(value, capacity) {
    const hud = this.el.shieldHud ??= $('shield-hud');
    if (!hud) return;
    const v = Math.ceil(value);
    const key = `${v}/${Math.ceil(capacity)}`;
    if (key === this.lastShield) return; // evita tocar el DOM cada frame
    this.lastShield = key;
    const on = v > 0;
    hud.classList.toggle('hidden', !on);
    (this.el.shieldAura ??= $('shield-aura'))?.classList.toggle('on', on);
    if (!on) return;
    (this.el.shieldFill ??= $('shield-fill')).style.width = `${Math.min(1, value / Math.max(1, capacity)) * 100}%`;
    (this.el.shieldText ??= $('shield-text')).textContent = v;
  }

  /** Pulso al conseguir escudo. */
  shieldGain() {
    this.el.shieldHud?.animate(
      [{ transform: 'scale(1.08)', filter: 'brightness(1.8)' }, { transform: 'none', filter: 'none' }],
      { duration: 350, easing: 'ease-out' },
    );
  }

  /** El escudo se rompe: destello fuerte y la barra "estalla" antes de ocultarse. */
  shieldBreak() {
    this.screenFlash('#5ac8ff', 0.55, 450);
    const hud = this.el.shieldHud;
    if (!hud) return;
    hud.classList.remove('hidden'); // se queda visible durante la animación
    this.el.shieldFill.style.width = '0%';
    this.el.shieldText.textContent = '0';
    hud.animate([
      { transform: 'none', opacity: 1, filter: 'brightness(3)' },
      { transform: 'translateX(-4px) scaleY(1.6)', opacity: 0.9, offset: 0.2 },
      { transform: 'translateX(4px) scaleX(1.05)', opacity: 0.6, offset: 0.45 },
      { transform: 'scale(1.25)', opacity: 0, filter: 'blur(3px)' },
    ], { duration: 500, easing: 'ease-out' }).onfinish = () => {
      if (this.lastShield?.startsWith('0/')) hud.classList.add('hidden');
    };
    this.lastShield = '0/0';
    this.el.shieldAura?.classList.remove('on');
  }

  // ---------- HUD ----------
  setHealth(health, max) {
    const ratio = Math.max(0, health / max);
    this.el.healthFill.style.width = `${ratio * 100}%`;
    this.el.healthText.textContent = Math.ceil(health);
    this.el.vignette.classList.toggle('danger', ratio <= 0.3 && health > 0);
  }

  setWave(n) {
    this.el.wave.textContent = n;
  }

  setStatus(text) {
    if (text === this.lastStatus) return; // evita tocar el DOM cada frame
    this.lastStatus = text;
    this.el.status.textContent = text;
  }

  /** Muestra el modificador negativo activo de la oleada (por trampa de ruleta). */
  setWaveModifier(labels = []) {
    const el = this.el.waveMod;
    if (!el) return;
    const has = labels.length > 0;
    el.classList.toggle('hidden', !has);
    el.textContent = has ? `☣ ${labels.join(' · ')}` : '';
  }

  /** Actualiza el historial compacto de la ruleta en el HUD. */
  setRouletteHistory(history = []) {
    const box = this.el.rouletteHud;
    const list = this.el.rouletteHudHist;
    if (!box || !list) return;
    box.classList.toggle('hidden', history.length === 0);
    list.innerHTML = history.slice(0, 6).map((h) =>
      `<span class="rh-pill k-${h.kind} c-${h.color}" title="${h.tooltip}">${h.badge}</span>`
    ).join('');
  }

  /** Oculta la mira y avisos de proximidad mientras está abierto el casino. */
  setRouletteMode(open) {
    this.el.crosshair.style.opacity = open ? 0 : 1;
    if (open) this.showPrompt(null);
  }

  /** Actualiza el contador de monedas; con `pop` hace la animación de rebote. */
  setCoins(n, pop = false) {
    this.coinsTarget = n;
    if (!pop) {
      this.coinsShown = n;
      this.el.coins.textContent = n;
      return;
    }
    this.el.coinBox.animate(
      [
        { transform: 'scale(1)', filter: 'brightness(1)' },
        { transform: 'scale(1.35) rotate(-4deg)', filter: 'brightness(1.8)' },
        { transform: 'scale(1)', filter: 'brightness(1)' },
      ],
      { duration: 220, easing: 'cubic-bezier(.2,1.6,.4,1)' }
    );
  }

  // ---------- Mira ----------
  kickCrosshair() {
    this.spread = Math.min(18, this.spread + 6);
  }

  hitMarker(kill) {
    const hm = this.el.hitmarker;
    hm.classList.toggle('kill', kill);
    hm.animate(
      [
        { opacity: 1, transform: `rotate(45deg) scale(${kill ? 1.6 : 1.25})` },
        { opacity: 0, transform: 'rotate(45deg) scale(1)' },
      ],
      { duration: kill ? 380 : 180, easing: 'ease-out' }
    );
  }

  // ---------- Feedback de daño ----------
  damageFlash() {
    this.el.damageFlash.animate([{ opacity: 0.75 }, { opacity: 0 }], { duration: 350, easing: 'ease-out' });
  }

  /**
   * Número de daño flotante en una posición del mundo 3D.
   * @param {'normal'|'crit'|'head'} kind
   */
  damageNumber(worldPos, amount, kind = 'normal') {
    if (!(amount > 0)) return; // impactos a enemigos ya muertos (0 de daño) no se muestran
    // Tope: si hay demasiados en pantalla, se recicla el más viejo
    let n;
    if (this.numbers.length >= MAX_DAMAGE_NUMBERS) n = this.numbers.shift();
    else n = this.numberPool.pop();
    if (!n) {
      const el = document.createElement('div');
      this.el.numbers.appendChild(el);
      n = { el, pos: new THREE.Vector3() };
    }
    const big = kind === 'head' || kind === 'crit';
    n.el.className = `dmg ${kind}`;
    n.el.textContent = kind === 'head' ? `✛${amount}`
      : kind === 'crit' ? `${amount}!`
        : kind === 'heal' ? `+${amount}`
          : kind === 'blocked' ? `🛡${amount}`
            : amount;
    n.el.style.display = '';
    n.el.style.opacity = 0;
    n.pos.copy(worldPos);
    n.pos.x += (Math.random() - 0.5) * 0.5;
    n.pos.y += 0.2;
    n.pos.z += (Math.random() - 0.5) * 0.5;
    n.age = 0;
    n.life = big ? 0.9 : 0.7;
    n.crit = big;
    this.numbers.push(n);
  }

  releaseNumber(n) {
    n.el.style.display = 'none';
    this.numberPool.push(n);
  }

  get damageNumberCount() { return this.numbers.length; }

  // ---------- Banners ----------
  showBanner(title, sub = '') {
    this.el.bannerTitle.textContent = title;
    this.el.bannerSub.textContent = sub;
    this.el.banner.animate(
      [
        { opacity: 0, transform: 'translate(-50%, -50%) scale(1.8)' },
        { opacity: 1, transform: 'translate(-50%, -50%) scale(1)', offset: 0.12 },
        { opacity: 1, transform: 'translate(-50%, -50%) scale(1.03)', offset: 0.8 },
        { opacity: 0, transform: 'translate(-50%, -50%) scale(0.95)' },
      ],
      { duration: 2000, easing: 'ease-out', fill: 'forwards' }
    );
  }

  // ---------- Visibilidad del HUD (las pantallas de menú están en menu.js) ----------
  /** @param {'hidden'|'dim'|'visible'} mode */
  setHudMode(mode) {
    this.el.hud.classList.toggle('hud-hidden', mode === 'hidden');
    this.el.hud.classList.toggle('dim', mode === 'dim');
  }

  /** Contador de FPS (opción "Mostrar FPS"). */
  setFps(visible, fps) {
    const el = this.el.fps;
    el.classList.toggle('hidden', !visible);
    if (visible) el.textContent = `${Math.round(fps)} FPS`;
  }

  /** Nombre de la zona activa bajo el indicador de oleada. */
  setMapName(name) {
    if (this.el.mapName) this.el.mapName.textContent = name || '';
  }

  /** Telemetría de memoria de renderer.info (geometrías y texturas). */
  setDebugStats(text) {
    const el = this.el.debugStats;
    if (!el) return;
    el.classList.toggle('hidden', !text);
    if (text) el.textContent = text;
  }

  /** Pantalla breve de carga/transición al rotar de mapa. */
  showMapLoading(map, tr) {
    const el = this.el.mapLoading;
    if (!el) return;
    el.style.setProperty('--ml-accent', map.accent || '#ffb43a');
    this.el.mlTitle.textContent = `ZONA: ${map.nombre || map.name}`;
    this.el.mlSub.textContent = map.subtitulo || map.subtitle || '';
    const bar = this.el.mlBarFill;
    if (bar) {
      const total = Math.max(0.2, (tr?.loadDelay ?? 0.4) + (tr?.holdTime ?? 1.1));
      bar.style.transition = 'none';
      bar.style.width = '0%';
      void bar.offsetWidth;
      bar.style.transition = `width ${total}s ease-out`;
      bar.style.width = '100%';
    }
    el.classList.remove('hidden');
    el.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(() => el.classList.add('active'));
  }

  hideMapLoading() {
    const el = this.el.mapLoading;
    if (!el) return;
    el.classList.remove('active');
    el.classList.add('hidden');
    el.setAttribute('aria-hidden', 'true');
  }

  clearDamageNumbers() {
    for (const n of this.numbers) this.releaseNumber(n);
    this.numbers.length = 0;
    this.el.toasts.innerHTML = '';
    this.el.streaks.innerHTML = '';
    // Un banner de la partida anterior no debe quedarse a medias en la nueva
    for (const a of this.el.banner.getAnimations()) a.cancel();
    this.lastComboCount = 0;
    this.lastStatus = '';
    this.setBuffs([]);
    this.showPrompt(null);
    this.setScope(false);
    this.clearCoopHud();
  }

  // ---------- HUD Cooperativo (Fase 2 + Fase 3) ----------
  clearCoopHud() {
    const ids = ['coop-hud', 'coop-team-combo', 'coop-feed', 'coop-markers', 'coop-revive-bar', 'coop-state-banner', 'coop-lag-banner', 'coop-quick-bar'];
    for (const id of ids) $(id)?.classList.add('hidden');
    if ($('coop-feed')) $('coop-feed').innerHTML = '';
    if ($('coop-hud')) $('coop-hud').innerHTML = '';
    if ($('coop-markers')) $('coop-markers').innerHTML = '';
    this._lastCoopHudKey = '';
  }

  pushCoopFeed(text, color = '#ffd23a') {
    const box = $('coop-feed');
    if (!box) return;
    box.classList.remove('hidden');
    const item = document.createElement('div');
    item.className = 'cf-item';
    item.style.borderLeftColor = color;
    item.textContent = text;
    box.appendChild(item);
    while (box.children.length > 5) box.firstChild.remove();
    setTimeout(() => {
      item.remove();
      if (!box.children.length) box.classList.add('hidden');
    }, 4500);
  }

  updateCoopHud({ squad, teamCombo, localStatus, downTimer, spectateName, reviveInfo, lagged, camera, slotUsers = [], pings = [] }) {
    $('coop-quick-bar')?.classList.remove('hidden');
    const hud = $('coop-hud');
    if (hud) {
      const allies = squad.filter((p) => !p.isLocal);
      hud.classList.toggle('hidden', allies.length === 0);
      const key = allies.map((a) => `${a.id}:${a.status}:${a.health}:${Math.round(a.downTimer)}`).join('|');
      if (key !== this._lastCoopHudKey) {
        this._lastCoopHudKey = key;
        hud.innerHTML = allies.map((a) => {
          const pct = Math.max(0, Math.min(100, Math.round((a.health / Math.max(1, a.maxHealth)) * 100)));
          const stTxt = a.status === 'downed'
            ? `DERRIBADO ${Math.ceil(a.downTimer)}s`
            : a.status === 'dead'
              ? 'MUERTO'
              : `${a.health}/${a.maxHealth}`;
          return `<div class="ch-ally ${a.status}" style="--ac:${a.color}">
            <div class="ch-row"><span class="ch-name">${a.name}</span><span class="ch-hp">${stTxt}</span></div>
            <div class="ch-bar"><div class="ch-fill" style="width:${a.status === 'downed' ? 100 : pct}%"></div></div>
          </div>`;
        }).join('');
      }
    }

    // Combo de equipo
    const tcBox = $('coop-team-combo');
    if (tcBox) {
      const active = teamCombo && teamCombo.count > 0 && teamCombo.timer > 0;
      tcBox.classList.toggle('hidden', !active);
      if (active) {
        const pctBonus = Math.round((teamCombo.tier ?? 0) * CONFIG.coop.teamCombo.bonusPerTier * 100);
        const barPct = Math.max(0, Math.min(100, (teamCombo.timer / Math.max(0.1, teamCombo.maxTimer)) * 100));
        tcBox.innerHTML = `<div class="ctc-title">COMBO EQUIPO x${teamCombo.count}</div>
          <div class="ctc-sub">${pctBonus > 0 ? `+${pctBonus}% FICHAS DE EQUIPO` : 'MANTENED EL RITMO'}</div>
          <div class="ctc-track"><div class="ctc-fill" style="width:${barPct.toFixed(1)}%"></div></div>`;
      }
    }

    // Marcadores 3D de aliados derribados, máquinas en uso y pings rápidos
    const markers = $('coop-markers');
    if (markers && camera) {
      const downed = squad.filter((a) => !a.isLocal && a.status === 'downed' && a.position);
      const anyMarkers = downed.length > 0 || slotUsers.length > 0 || pings.length > 0;
      markers.classList.toggle('hidden', !anyMarkers);
      if (anyMarkers) {
        const w = window.innerWidth, h = window.innerHeight;
        const html = [];
        const proj = (pos, clampEdge = true) => {
          this._v.set(pos.x, pos.y, pos.z).project(camera);
          if (!clampEdge && this._v.z > 1) return null;
          let sx = (this._v.x * 0.5 + 0.5) * w;
          let sy = (-this._v.y * 0.5 + 0.5) * h;
          if (this._v.z > 1) { sx = w - sx; sy = h - 40; }
          return {
            sx: Math.max(80, Math.min(w - 80, sx)),
            sy: Math.max(44, Math.min(h - 40, sy)),
          };
        };
        for (const a of downed) {
          const p = proj({ x: a.position.x, y: a.position.y + 1.4, z: a.position.z }, true);
          html.push(`<div class="cm-down" style="left:${p.sx.toFixed(0)}px;top:${p.sy.toFixed(0)}px">✚ REANIMAR ${a.name} (${Math.ceil(a.downTimer)}s)</div>`);
        }
        for (const su of slotUsers) {
          const p = proj(su.pos, false);
          if (!p) continue;
          html.push(`<div class="cm-slot-user" style="left:${p.sx.toFixed(0)}px;top:${p.sy.toFixed(0)}px">🎰 ${su.userName}</div>`);
        }
        for (const pg of pings) {
          const p = proj({ x: pg.x, y: pg.y + 0.8, z: pg.z }, true);
          const icon = pg.kind === 'enemy' ? '🎯' : pg.kind === 'loot' ? '📦' : '📍';
          html.push(`<div class="cm-ping" style="left:${p.sx.toFixed(0)}px;top:${p.sy.toFixed(0)}px;--pc:${pg.color}"><b>${icon} ${pg.senderName}</b> · ${pg.label}</div>`);
        }
        markers.innerHTML = html.join('');
      }
    }

    // Barra de progreso de reanimación
    const revBox = $('coop-revive-bar');
    if (revBox) {
      revBox.classList.toggle('hidden', !reviveInfo);
      if (reviveInfo) {
        $('coop-revive-label').textContent = `REANIMANDO A ${reviveInfo.name.toUpperCase()}…`;
        $('coop-revive-fill').style.width = `${Math.min(100, Math.round(reviveInfo.progress * 100))}%`;
      }
    }

    // Banner derribado / espectador
    const stBanner = $('coop-state-banner');
    if (stBanner) {
      const show = localStatus === 'downed' || localStatus === 'dead';
      stBanner.classList.toggle('hidden', !show);
      stBanner.classList.toggle('dead', localStatus === 'dead');
      if (localStatus === 'downed') {
        stBanner.textContent = `ESTÁS DERRIBADO · Esperando reanimación (${Math.ceil(downTimer)}s)`;
      } else if (localStatus === 'dead') {
        stBanner.textContent = spectateName
          ? `CAÍDO EN COMBATE · Observando a ${spectateName} · Reapareces en la siguiente oleada (A/D o Clic)`
          : 'CAÍDO EN COMBATE · Reapareces en la siguiente oleada';
      }
    }

    $('coop-lag-banner')?.classList.toggle('hidden', !lagged);
  }

  // ---------- Actualización por frame ----------
  update(dt, camera) {
    // Mira: se cierra poco a poco tras disparar
    this.spread -= this.spread * Math.min(1, 10 * dt);
    // La mira se cierra al agacharse (más precisión)
    this.gap += ((this.crouchAim ? 3 : 6) - this.gap) * Math.min(1, 10 * dt);
    this.el.crosshair.style.setProperty('--gap', `${this.gap + this.spread}px`);

    // Contador de monedas que "rueda" hasta el valor real
    if (this.coinsShown < this.coinsTarget) {
      this.coinsShown = Math.min(this.coinsTarget, this.coinsShown + Math.max(1, (this.coinsTarget - this.coinsShown) * 10 * dt));
      this.el.coins.textContent = Math.floor(this.coinsShown);
    }

    // Números de daño: suben, se proyectan a pantalla y se desvanecen
    const w = window.innerWidth, h = window.innerHeight;
    for (let i = this.numbers.length - 1; i >= 0; i--) {
      const n = this.numbers[i];
      n.age += dt;
      if (n.age >= n.life) {
        this.releaseNumber(n);
        this.numbers.splice(i, 1);
        continue;
      }
      n.pos.y += dt * 1.6;
      const v = this._v.copy(n.pos).project(camera);
      if (v.z > 1) { n.el.style.opacity = 0; continue; } // detrás de la cámara
      const x = (v.x * 0.5 + 0.5) * w;
      const y = (-v.y * 0.5 + 0.5) * h;
      const t = n.age / n.life;
      const pop = 1 + Math.max(0, 1 - n.age / 0.12) * (n.crit ? 1.2 : 0.7); // "pop" inicial
      n.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${pop})`;
      n.el.style.opacity = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
    }
  }
}
