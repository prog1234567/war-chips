// =============================================================
//  WeaponSystem: inventario de armas, cambio rápido, modos de disparo
//  (auto / semi / ráfaga / carga), sobrecalentamiento, recarga por
//  cargador o cartucho a cartucho, munición por tipo, rarezas con
//  modificadores, raycast hitscan (perdigones y penetración),
//  granadas, retroceso y destellos.
//  El balance sale de CONFIG.weapons (src/config/weapons.js).
// =============================================================

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { getGlowTexture } from './effects.js';
import { buildWeaponModel, applyWeaponSkin } from './weaponModels.js';
import { rollRarity, rollModifiers, rarityRank, pickPrizeWeapon } from './weaponRarity.js';

const DEFAULT_TRACER = [2, 1.6, 0.9];

export class WeaponSystem {
  constructor(camera, scene) {
    this.camera = camera;
    this.scene = scene;
    this.raycaster = new THREE.Raycaster();

    // Callbacks que conecta main.js
    this.onFire = null;    // ({ muzzle, eject, ejectVel, inst }) => void
    this.onHits = null;    // (intersections[], dir, inst, { charge }) => void
    this.onLaunch = null;  // (origin, dir, inst) => void   (lanzagranadas)
    this.onChange = null;  // () => void   (inventario o arma actual cambian)
    this.onEmpty = null;   // () => void   (sin munición)
    this.onReload = null;  // (inst) => void
    this.onShellInsert = null; // (inst) => void   (recarga cartucho a cartucho)
    this.onOverheat = null;    // (inst) => void
    this.onCharge = null;      // (inst, fraction) => void   (cargando el cañón de riel)
    this.onSwitch = null;      // () => void

    // Estadísticas de mejoras (las asigna main.js: perks.stats)
    this.stats = {};

    this._origin = new THREE.Vector3();
    this._dir = new THREE.Vector3();
    this._baseDir = new THREE.Vector3();
    this._end = new THREE.Vector3();
    this._muzzlePos = new THREE.Vector3();
    this._ejectPos = new THREE.Vector3();
    this._ejectVel = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._up = new THREE.Vector3();
    this.spreadMul = 1; // lo ajusta main.js (agachado = más preciso)
    this.recoilMul = 1;

    this.buildRig();
    this.buildTracers();
    this.reset();
  }

  // =============================================================
  //  Construcción
  // =============================================================
  buildRig() {
    const o = CONFIG.weapon.viewOffset;
    this.root = new THREE.Group();
    this.root.position.set(o.x, o.y, o.z);
    this.camera.add(this.root);

    this.holder = new THREE.Group(); // recibe retroceso, balanceo, recarga y cambio
    this.root.add(this.holder);

    // Un modelo por tipo de arma (solo se ve el actual)
    this.models = {};
    for (const id of Object.keys(CONFIG.weapons.types)) {
      const m = buildWeaponModel(id);
      m.group.visible = false;
      this.holder.add(m.group);
      this.models[id] = m;
    }

    // Destello de boca: sprite + cono alargado + luz (se mueven al arma actual)
    this.flashSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: getGlowTexture(), color: 0xffb050, blending: THREE.AdditiveBlending,
      depthWrite: false, transparent: true,
    }));
    this.flashCone = new THREE.Mesh(
      new THREE.ConeGeometry(0.05, 0.3, 6, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.15),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(3, 1.8, 0.6), toneMapped: false, transparent: true, opacity: 0.8,
        blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );
    // La luz cuelga de la cámara, no del arma: three.js recompila TODOS los shaders cuando
    // cambia el número de luces visibles, y el arma se oculta en el menú y al apuntar
    // con mira (cada vez era un tirón de 1-3 s). Se coloca en la boca al disparar.
    this.muzzleLight = new THREE.PointLight(0xffaa55, 0, 8, 2);
    this.camera.add(this.muzzleLight);
    this.flashSprite.visible = this.flashCone.visible = false;
  }

  buildTracers() {
    const geo = new THREE.BoxGeometry(0.015, 0.015, 1).translate(0, 0, 0.5);
    this.tracers = [];
    for (let i = 0; i < 32; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(...DEFAULT_TRACER), toneMapped: false, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.tracers.push({ mesh, life: 0, maxLife: 1 });
    }
    this.nextTracer = 0;
  }

  // =============================================================
  //  Inventario y munición
  // =============================================================
  /**
   * Crea una instancia de arma con munición llena.
   * @param {string} id
   * @param {{rarity?: string}} opts
   */
  make(id, { rarity = 'common' } = {}) {
    const def = CONFIG.weapons.types[id];
    const rcfg = CONFIG.weapons.rarities[rarity] ?? CONFIG.weapons.rarities.common;
    const roll = rollModifiers(rarity);
    const inst = {
      id, def, rarity,
      mods: {
        damage: rcfg.statMul + roll.stats.damage,
        fireRate: 1 + roll.stats.fireRate,
        magazine: 1 + roll.stats.magazine,
        crit: roll.stats.crit,
      },
      traits: roll.traits,
      modList: roll.list,
      upgrades: 0,
      mag: 0,
      heat: 0, overheatT: 0, coolDelay: 0,
    };
    inst.mag = this.magSize(inst);
    return inst;
  }

  get current() { return this.inventory[this.index]; }
  magSize(inst) {
    return Math.max(1, Math.round(inst.def.magazine * inst.mods.magazine * (this.stats.magazineMul ?? 1)));
  }
  fireRate(inst) { return inst.def.fireRate * inst.mods.fireRate * (this.stats.fireRateMul ?? 1); }
  reloadTime(inst) { return inst.def.reloadTime * (this.stats.reloadMul ?? 1); }
  shellTime(inst) { return (inst.def.shellTime ?? 0.4) * (this.stats.reloadMul ?? 1); }
  get reloading() { return this.reloadT > 0; }

  /** Reserva de munición del arma (Infinity si es infinita). */
  reserveOf(inst) {
    return inst.def.infinite ? Infinity : (this.ammo[inst.def.ammo] ?? 0);
  }

  /** Saca hasta n balas de la reserva del tipo del arma. Devuelve cuántas se sacaron. */
  takeReserve(inst, n) {
    if (inst.def.infinite) return n;
    const have = this.ammo[inst.def.ammo] ?? 0;
    const take = Math.min(n, have);
    this.ammo[inst.def.ammo] = have - take;
    return take;
  }

  /** Añade munición a una reserva (limitada por su máximo). */
  addAmmo(type, n) {
    const t = CONFIG.weapons.ammoTypes[type];
    if (!t) return 0;
    const before = this.ammo[type] ?? 0;
    this.ammo[type] = Math.min(t.max, before + n);
    this.onChange?.();
    return this.ammo[type] - before;
  }

  /** FOV de apuntado (solo armas con zoom). */
  get zoomFov() { return this.aiming ? this.current.def.zoomFov : null; }

  /** Estado del arma actual para el HUD (calor, carga, sobrecalentada). */
  get hudInfo() {
    const w = this.current;
    return {
      heat: w.def.heat ? w.heat : null,
      overheated: w.overheatT > 0,
      charge: w.def.charge ? Math.min(1, this.chargeT / w.def.charge.time) : null,
    };
  }

  setSkin(skinId) {
    applyWeaponSkin(skinId);
  }

  reset(startWeapon = CONFIG.weapons.startWeapon) {
    const startId = CONFIG.weapons.types[startWeapon] ? startWeapon : CONFIG.weapons.startWeapon;
    this.ammo = {};
    for (const k of Object.keys(CONFIG.weapons.ammoTypes)) this.ammo[k] = 0;
    this.inventory = [this.make(startId)];
    const def = this.inventory[0].def;
    this.addAmmo(def.ammo, CONFIG.weapons.ammoTypes[def.ammo]?.grant ?? 0);
    this.index = 0;
    this.prevIndex = 0;
    this.cooldown = 0;
    this.recoil = 0;
    this.flashTimer = 0;
    if (this.muzzleLight) this.muzzleLight.intensity = 0;
    this.flashSprite.visible = this.flashCone.visible = false;
    this.reloadT = 0;
    this.reloadTotal = 1;
    this.reloadShell = false;
    this.reloadVis = 0;
    this.switchT = 0;
    this.switchTotal = CONFIG.weapons.switchTime;
    this.aiming = false;
    this.pumpT = 0;
    this.slideT = 0;
    this.lower = 0;
    this.burstLeft = 0;
    this.burstT = 0;
    this.chargeT = 0;
    this.chargeFullT = 0;
    this.semiQueued = 0;
    this.semiHoldT = 0;
    this.cylinderRot = 0;
    for (const tr of this.tracers) { tr.life = 0; tr.mesh.visible = false; }
    this.equip(0, false);
  }

  /** Muestra el modelo del arma actual y le pasa el destello. */
  equip(index, animate = true, quick = false) {
    if (index !== this.index) this.prevIndex = this.index;
    this.index = index;
    for (const [id, m] of Object.entries(this.models)) m.group.visible = id === this.current.id;
    const model = this.models[this.current.id];
    model.muzzle.add(this.flashSprite, this.flashCone);
    const energy = this.current.def.ammo === 'energy';
    this.flashSprite.material.color.setHex(energy ? 0x60e0ff : 0xffb050);
    this.muzzleLight.color.setHex(energy ? 0x60e0ff : 0xffaa55);
    this.reloadT = 0;
    this.burstLeft = 0;
    this.chargeT = 0;
    this.chargeFullT = 0;
    this.switchTotal = quick ? CONFIG.weapons.quickSwitchTime : CONFIG.weapons.switchTime;
    this.switchT = animate ? this.switchTotal : 0;
    if (animate) this.onSwitch?.();
    this.onChange?.();
  }

  switchTo(index, quick = false) {
    if (index < 0 || index >= this.inventory.length || index === this.index) return;
    this.equip(index, true, quick);
  }

  /** Cambio rápido al arma anterior. */
  quickSwitch() {
    const target = this.prevIndex < this.inventory.length && this.prevIndex !== this.index
      ? this.prevIndex
      : (this.index + 1) % this.inventory.length;
    this.switchTo(target, true);
  }

  /** Texto del HUD para un arma ("ÉPICA Magnum .44 · INCENDIARIA"). */
  describe(inst) {
    const r = CONFIG.weapons.rarities[inst.rarity];
    const mods = inst.modList.map((m) => m.label).join(', ');
    return `${r && inst.rarity !== 'common' ? `${r.label} ` : ''}${inst.def.name}${mods ? ` (${mods})` : ''}`;
  }

  /**
   * Da un arma. Si ya tienes una igual: si la nueva es de mejor rareza la sustituye,
   * si no, rellena su munición. Si hay hueco, la añade; si no, sustituye a la actual.
   * @param {string} id
   * @param {{rarity?: string}} opts
   */
  give(id, { rarity = 'common' } = {}) {
    const def = CONFIG.weapons.types[id];
    if (!def) return '';
    const grant = CONFIG.weapons.ammoTypes[def.ammo]?.grant ?? 0;
    const existing = this.inventory.findIndex((w) => w.id === id);
    if (existing >= 0) {
      const w = this.inventory[existing];
      if (rarityRank(rarity) > rarityRank(w.rarity)) {
        const inst = this.make(id, { rarity });
        inst.upgrades = w.upgrades;
        this.inventory[existing] = inst;
        this.addAmmo(def.ammo, grant);
        if (existing === this.index) this.equip(existing, false);
        else this.onChange?.();
        return `${this.describe(inst)} (mejora la anterior)`;
      }
      w.mag = this.magSize(w);
      this.addAmmo(def.ammo, grant * 2);
      this.onChange?.();
      return `${def.name}: munición recargada`;
    }
    const inst = this.make(id, { rarity });
    this.addAmmo(def.ammo, grant);
    if (this.inventory.length < CONFIG.weapons.maxSlots) {
      this.inventory.push(inst);
      this.equip(this.inventory.length - 1);
      return `Nueva arma: ${this.describe(inst)}`;
    }
    const old = this.current.def.name;
    this.inventory[this.index] = inst;
    this.equip(this.index);
    return `${this.describe(inst)} (sustituye a ${old})`;
  }

  /**
   * Arma al azar del pool de premios con rareza aleatoria (prioriza las que no tienes).
   * @param {{minRarity?: string, rarityBoost?: number, experimental?: boolean}} opts
   */
  giveRandom({ minRarity = null, rarityBoost = 1, experimental = false } = {}) {
    const rarity = rollRarity({ minRarity, boost: rarityBoost });
    const id = pickPrizeWeapon({ rarity, experimental, exclude: this.inventory.map((w) => w.id) });
    return this.give(id, { rarity });
  }

  /** Mejora al azar del arma actual. */
  upgradeCurrent() {
    const w = this.current;
    const up = CONFIG.weapons.upgrades;
    const keys = Object.keys(up);
    const k = keys[Math.floor(Math.random() * keys.length)];
    w.mods[k] += up[k];
    w.upgrades++;
    if (k === 'magazine') w.mag = this.magSize(w);
    this.onChange?.();
    const names = { damage: 'DAÑO', fireRate: 'CADENCIA', magazine: 'CARGADOR' };
    return `${w.def.short}: +${Math.round(up[k] * 100)}% ${names[k]}`;
  }

  /** Munición al máximo en todas las reservas y cargadores. */
  refillAll() {
    for (const [k, t] of Object.entries(CONFIG.weapons.ammoTypes)) this.ammo[k] = t.max;
    for (const w of this.inventory) {
      w.mag = this.magSize(w);
      w.heat = 0;
      w.overheatT = 0;
    }
    this.reloadT = 0;
    this.onChange?.();
  }

  /** Una fracción del máximo de cada reserva (cajas de suministros pequeñas). */
  addAmmoFraction(f) {
    for (const [k, t] of Object.entries(CONFIG.weapons.ammoTypes)) {
      this.ammo[k] = Math.min(t.max, (this.ammo[k] ?? 0) + Math.ceil(t.max * f));
    }
    this.onChange?.();
  }

  startReload() {
    const w = this.current;
    if (this.reloadT > 0 || w.mag >= this.magSize(w) || this.reserveOf(w) <= 0) return;
    this.burstLeft = 0;
    this.chargeT = 0;
    this.reloadShell = w.def.reloadStyle === 'shell';
    this.reloadTotal = this.reloadShell ? this.shellTime(w) : this.reloadTime(w);
    this.reloadT = this.reloadTotal;
    this.aiming = false;
    this.onReload?.(w);
  }

  /**
   * Daño de un impacto (variación + crítico + headshot + carga + multiplicador externo).
   * @returns {{damage: number, crit: boolean}}
   */
  rollDamage(inst, headshot, mult = 1, charge = 1) {
    const cfg = CONFIG.weapon;
    const s = this.stats;
    const variance = 1 + (Math.random() * 2 - 1) * cfg.damageVariance;
    const critChance = cfg.critChance + (inst.mods.crit ?? 0) + (inst.def.critBonus ?? 0) + (s.critChance ?? 0);
    const crit = Math.random() < critChance;
    const critMul = cfg.critMultiplier + (s.critMul ?? 0);
    let m = mult * inst.mods.damage * charge * (crit ? critMul : 1);
    if (headshot) m *= inst.def.headshotMultiplier;
    return { damage: Math.round(inst.def.damage * variance * m), crit };
  }

  // =============================================================
  //  Actualización
  // =============================================================
  /**
   * @param {boolean} canAct false mientras juegas a la tragaperras / ruleta / mejoras
   */
  update(dt, input, targets, player, canAct) {
    const cfg = CONFIG.weapon;
    const w = this.current;
    const def = w.def;

    // --- Cambio de arma: números, rueda o cambio rápido ---
    if (canAct) {
      for (let i = 0; i < this.inventory.length; i++) {
        if (input.consumePress(`Digit${i + 1}`)) this.switchTo(i);
      }
      if (input.consumePress(CONFIG.weapons.quickSwitchKey) && this.inventory.length > 1) this.quickSwitch();
      const wheel = input.consumeWheel();
      if (wheel !== 0 && this.inventory.length > 1) {
        const n = this.inventory.length;
        this.switchTo((this.index + (wheel > 0 ? 1 : -1) + n) % n);
      }
      if (input.consumePress('KeyR')) this.startReload();
    }
    // Si el cambio de arma ha cambiado la actual, el resto del frame trabaja con la nueva
    if (this.current !== w) { this.animate(dt, player); this.updateTracers(dt); return; }

    // --- Temporizadores ---
    if (this.switchT > 0) this.switchT = Math.max(0, this.switchT - dt);
    this.updateReload(dt, w);
    this.updateHeat(dt);

    const trigger = canAct && input.mouseDown;
    const clicked = canAct && input.consumeClick();
    // Recarga cartucho a cartucho: disparar la interrumpe si queda algo en el cargador
    if (this.reloadShell && this.reloadT > 0 && (clicked || trigger) && w.mag > 0) this.reloadT = 0;

    const busy = this.switchT > 0 || this.reloadT > 0;
    this.aiming = canAct && !busy && input.rightDown && !!def.zoomFov;

    // --- Disparo según el modo ---
    this.cooldown -= dt;
    this.semiQueued = Math.max(0, this.semiQueued - dt);
    this.semiHoldT -= dt;
    if (!canAct) { this.chargeT = 0; this.chargeFullT = 0; this.burstLeft = 0; }

    switch (def.fireMode ?? 'auto') {
      case 'semi': {
        if (clicked) this.semiQueued = 0.18; // un clic justo antes de estar listo no se pierde
        if (!busy && this.cooldown <= 0 && (this.semiQueued > 0 || (trigger && this.semiHoldT <= 0))) {
          this.semiQueued = 0;
          if (this.tryFire(targets, w)) {
            this.cooldown = 1 / this.fireRate(w);
            this.semiHoldT = 1 / (this.fireRate(w) * (def.holdRateMul ?? 0.6));
          }
        }
        if (this.cooldown < 0) this.cooldown = 0;
        break;
      }
      case 'burst': {
        if (this.burstLeft > 0) {
          this.burstT -= dt;
          while (this.burstT <= 0 && this.burstLeft > 0) {
            if (!this.tryFire(targets, w)) { this.burstLeft = 0; break; }
            this.burstLeft--;
            this.burstT += def.burst.interval;
          }
        } else if (trigger && !busy && this.cooldown <= 0) {
          this.burstLeft = def.burst.count;
          this.burstT = 0;
          this.cooldown = 1 / this.fireRate(w) + def.burst.count * def.burst.interval;
        }
        if (this.cooldown < 0 && this.burstLeft <= 0) this.cooldown = 0;
        break;
      }
      case 'charge': {
        const c = def.charge;
        if (trigger && !busy && this.cooldown <= 0 && w.mag > 0) {
          this.chargeT = Math.min(c.time, this.chargeT + dt);
          this.onCharge?.(w, this.chargeT / c.time);
          if (this.chargeT >= c.time) this.chargeFullT += dt;
          // Mantener la carga completa demasiado tiempo dispara solo
          if (this.chargeFullT >= c.autoFireAfter) this.releaseCharge(targets, w);
        } else if (this.chargeT > 0 && !trigger) {
          this.releaseCharge(targets, w);
        } else if (trigger && !busy && w.mag <= 0) {
          this.tryFire(targets, w); // recarga o "clic" vacío
        }
        if (this.cooldown < 0) this.cooldown = 0;
        break;
      }
      default: { // 'auto'
        if (trigger && !busy) {
          while (this.cooldown <= 0) {
            if (!this.tryFire(targets, w)) break;
            this.cooldown += 1 / this.fireRate(w);
            if (w.mag <= 0 || w.overheatT > 0) break;
          }
        } else if (this.cooldown < 0) {
          this.cooldown = 0;
        }
      }
    }

    // Arma bajada mientras no se puede usar (p. ej. jugando a la tragaperras)
    this.lower += ((canAct ? 0 : 1) - this.lower) * Math.min(1, 8 * dt);
    this.animate(dt, player);
    this.updateTracers(dt);
  }

  updateTracers(dt) {
    for (const tr of this.tracers) {
      if (tr.life <= 0) continue;
      tr.life -= dt;
      tr.mesh.material.opacity = Math.max(0, tr.life / tr.maxLife);
      if (tr.life <= 0) tr.mesh.visible = false;
    }
  }

  updateReload(dt, w) {
    if (this.reloadT <= 0) return;
    this.reloadT -= dt;
    if (this.reloadT > 0) return;
    if (this.reloadShell) {
      // Un cartucho más; si falta, el siguiente
      w.mag += this.takeReserve(w, 1);
      this.onShellInsert?.(w);
      if (w.mag < this.magSize(w) && this.reserveOf(w) > 0) {
        this.reloadTotal = this.shellTime(w);
        this.reloadT = this.reloadTotal;
      } else {
        this.reloadT = 0;
      }
    } else {
      this.reloadT = 0;
      w.mag += this.takeReserve(w, this.magSize(w) - w.mag);
    }
    this.onChange?.();
  }

  /** Enfría todas las armas con sobrecalentamiento (aunque no estén en la mano). */
  updateHeat(dt) {
    for (const inst of this.inventory) {
      const h = inst.def.heat;
      if (!h) continue;
      if (inst.overheatT > 0) {
        inst.overheatT = Math.max(0, inst.overheatT - dt);
        inst.heat = inst.overheatT / h.overheatTime;
      } else if (inst.heat > 0) {
        inst.coolDelay -= dt;
        if (inst.coolDelay <= 0) inst.heat = Math.max(0, inst.heat - h.coolRate * dt);
      }
    }
  }

  /** Intenta disparar: gestiona cargador vacío y sobrecalentamiento. */
  tryFire(targets, w, charge = 1) {
    if (w.overheatT > 0) {
      this.onEmpty?.();
      this.cooldown = Math.max(this.cooldown, 0.2);
      return false;
    }
    if (w.mag <= 0) {
      if (this.reserveOf(w) > 0) this.startReload();
      else this.onEmpty?.();
      this.cooldown = Math.max(this.cooldown, 0.25);
      return false;
    }
    this.fire(targets, w, charge);
    if (w.mag <= 0 && this.reserveOf(w) > 0) this.startReload();
    return true;
  }

  /** Suelta el disparo cargado (cañón de riel). Por debajo del mínimo no dispara. */
  releaseCharge(targets, w) {
    const c = w.def.charge;
    const frac = this.chargeT / c.time;
    this.chargeT = 0;
    this.chargeFullT = 0;
    this.onCharge?.(w, 0);
    if (frac < c.min) return;
    const k = (frac - c.min) / Math.max(1e-6, 1 - c.min);
    const charge = c.damage[0] + (c.damage[1] - c.damage[0]) * k;
    if (this.tryFire(targets, w, charge)) this.cooldown = 1 / this.fireRate(w);
  }

  /** Pose del arma: retroceso, balanceo, recarga, cambio, apuntado y piezas móviles. */
  animate(dt, player) {
    const cfg = CONFIG.weapon;
    const w = this.current;
    const model = this.models[w.id];
    const parts = model.parts;
    this.recoil -= this.recoil * Math.min(1, cfg.recoilRecovery * dt);

    const sw = this.switchT / this.switchTotal;           // 1 → 0 al sacar el arma
    // Recarga: con cargador, el arma gira y baja; cartucho a cartucho, un pequeño golpe por cartucho
    const reloading = this.reloadT > 0;
    this.reloadVis += ((reloading ? 1 : 0) - this.reloadVis) * Math.min(1, 10 * dt);
    const p = reloading ? 1 - this.reloadT / this.reloadTotal : 1;
    let rl, tilt;
    if (this.reloadShell) {
      rl = this.reloadVis * (0.45 + Math.sin(Math.PI * p) * 0.25);
      tilt = this.reloadVis * 0.35;
    } else {
      rl = reloading ? Math.sin(Math.PI * p) : 0;
      tilt = rl * 0.5;
    }

    const lw = this.lower;
    this.holder.position.set(
      player.bob.x * 0.6,
      player.bob.y * 0.6 + this.recoil * 0.015 - sw * 0.35 - rl * 0.08 - lw * 0.3,
      this.recoil * 0.09
    );
    this.holder.rotation.set(this.recoil * 0.12 - sw * 0.6 - rl * 0.3 - lw * 0.5, 0, tilt);
    model.group.visible = !this.aiming; // con la mira telescópica se oculta el arma

    // Cargador: sale hacia abajo y vuelve a entrar
    if (parts.mag) {
      const base = parts.mag.userData.base;
      let off = 0;
      if (reloading && !this.reloadShell) {
        if (p < 0.35) off = p / 0.35;
        else if (p < 0.6) off = 1;
        else if (p < 0.9) off = 1 - (p - 0.6) / 0.3;
      }
      parts.mag.position.y = base.y - off * 0.24;
      parts.mag.visible = off < 0.95;
    }
    // Corredera / cerrojo
    this.slideT = Math.max(0, this.slideT - dt * 10);
    if (parts.slide) parts.slide.position.z = parts.slide.userData.base.z + this.slideT * 0.05;
    // Bomba de la escopeta
    this.pumpT = Math.max(0, this.pumpT - dt * 4);
    if (parts.pump) parts.pump.position.z = parts.pump.userData.base.z + Math.sin(this.pumpT * Math.PI) * 0.08;
    // Tambor del revólver: gira suave hasta la siguiente recámara
    if (parts.cylinder) parts.cylinder.rotation.z += (this.cylinderRot - parts.cylinder.rotation.z) * Math.min(1, 18 * dt);
    // Calor del cañón (ametralladora / tesla)
    if (parts.heat) {
      const k = w.heat ?? 0;
      parts.heat.material.emissiveIntensity = k * k * 3;
    }
    // Carga del cañón de riel
    if (parts.charge) {
      const k = w.def.charge ? this.chargeT / w.def.charge.time : 0;
      parts.charge.material.color.setRGB(0.2 + k * 1.2, 0.6 + k * 2.4, 0.8 + k * 2.6);
    }
    if (parts.coil) parts.coil.rotation.z += dt * (this.cooldown > 0 ? 18 : 2);

    // Destello
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      this.muzzleLight.intensity = 8 * Math.max(0, this.flashTimer / cfg.muzzleFlashTime);
      if (this.flashTimer <= 0) this.flashSprite.visible = this.flashCone.visible = false;
    }
  }

  fire(targets, w, charge = 1) {
    const def = w.def;
    w.mag--;
    this.camera.updateMatrixWorld();
    this.camera.getWorldPosition(this._origin);
    this.camera.getWorldDirection(this._baseDir);
    const model = this.models[w.id];
    model.muzzle.getWorldPosition(this._muzzlePos);
    this.camera.worldToLocal(this.muzzleLight.position.copy(this._muzzlePos));

    const heatSpread = def.heat ? 1 + (w.heat ?? 0) * ((def.heat.spreadMul ?? 1) - 1) : 1;
    const spread = (this.aiming ? (def.aimSpread ?? def.spread) : def.spread) * this.spreadMul * heatSpread;
    const pierce = def.pierce || w.traits.has('pierce') || (this.stats.pierce ?? 0) > 0;

    if (def.projectile) {
      // Lanzagranadas: el proyectil sale de la boca hacia donde apunta la mira
      this._dir.copy(this._baseDir);
      jitter(this._dir, spread);
      this.onLaunch?.(this._muzzlePos, this._dir, w);
      if (model.parts.drum) model.parts.drum.rotation.z += Math.PI / 3;
    } else {
      // Hitscan: uno o varios perdigones
      const hits = [];
      const tracer = def.tracer ?? DEFAULT_TRACER;
      for (let p = 0; p < def.pellets; p++) {
        this._dir.copy(this._baseDir);
        jitter(this._dir, spread);
        this.raycaster.set(this._origin, this._dir);
        this.raycaster.far = def.range;
        const all = this.raycaster.intersectObjects(targets, false);

        let last = null;
        const seen = new Set();
        for (const h of all) {
          const enemy = h.object.userData.enemy;
          if (enemy) {
            if (seen.has(enemy)) continue; // cabeza y cuerpo del mismo enemigo
            seen.add(enemy);
            hits.push(h);
            last = h;
            if (!pierce) break;
          } else {
            hits.push(h); // pared / suelo: detiene la bala
            last = h;
            break;
          }
        }
        if (last) this._end.copy(last.point);
        else this._end.copy(this._origin).addScaledVector(this._dir, def.range);
        if (p < 6) this.spawnTracer(this._muzzlePos, this._end, tracer, def.tracerWidth ?? 1, def.tracerWidth ? 0.18 : undefined);
      }
      if (hits.length) this.onHits?.(hits, this._baseDir, w, { charge });
      if (model.parts.drum) model.parts.drum.rotation.z += Math.PI / 6;
    }

    // Calor
    if (def.heat) {
      w.heat = Math.min(1, (w.heat ?? 0) + def.heat.perShot);
      w.coolDelay = def.heat.coolDelay;
      if (w.heat >= 1) {
        w.overheatT = def.heat.overheatTime;
        this.burstLeft = 0;
        this.onOverheat?.(w);
      }
    }

    // Destello y retroceso
    const cfg = CONFIG.weapon;
    this.flashTimer = cfg.muzzleFlashTime;
    this.flashSprite.visible = true;
    this.flashSprite.material.rotation = Math.random() * Math.PI;
    const big = def.pellets > 1 || def.projectile || def.charge ? 1.6 : 1;
    this.flashSprite.scale.setScalar((0.25 + Math.random() * 0.2) * big);
    this.flashCone.visible = !def.projectile && def.ammo !== 'energy';
    this.flashCone.scale.set(big, big, (0.7 + Math.random() * 0.6) * big);
    this.flashCone.rotation.z = Math.random() * Math.PI;
    this.recoil = Math.min(1, this.recoil + def.recoilKick * this.recoilMul * (def.charge ? charge : 1));
    if (model.parts.pump) this.pumpT = 1;
    this.slideT = 1;
    if (model.parts.cylinder) this.cylinderRot += Math.PI / 3;

    // Casquillo: sale hacia la derecha y arriba de la cámara
    model.eject.getWorldPosition(this._ejectPos);
    this._right.setFromMatrixColumn(this.camera.matrixWorld, 0);
    this._up.setFromMatrixColumn(this.camera.matrixWorld, 1);
    this._ejectVel.copy(this._right).multiplyScalar(2 + Math.random())
      .addScaledVector(this._up, 1.5 + Math.random())
      .addScaledVector(this._baseDir, -0.5);

    this.onFire?.({ muzzle: this._muzzlePos, eject: this._ejectPos, ejectVel: this._ejectVel, inst: w, charge });
    if (w.mag <= 0) this.onChange?.();
  }

  /**
   * Trazador de bala (también lo usan la torreta y los arcos eléctricos).
   * @param {number[]} color color HDR [r, g, b]
   */
  spawnTracer(from, to, color = DEFAULT_TRACER, width = 1, life = undefined) {
    const tr = this.tracers[this.nextTracer];
    this.nextTracer = (this.nextTracer + 1) % this.tracers.length;
    tr.mesh.position.copy(from);
    tr.mesh.lookAt(to);
    tr.mesh.scale.set(width, width, Math.max(0.01, from.distanceTo(to)));
    tr.mesh.material.color.setRGB(color[0], color[1], color[2]);
    tr.mesh.material.opacity = 1;
    tr.mesh.visible = true;
    tr.maxLife = tr.life = life ?? CONFIG.weapon.tracerLife;
  }
}

/** Desvía una dirección al azar (dispersión). */
function jitter(dir, spread) {
  if (spread <= 0) return;
  dir.x += (Math.random() - 0.5) * spread * 2;
  dir.y += (Math.random() - 0.5) * spread * 2;
  dir.z += (Math.random() - 0.5) * spread * 2;
  dir.normalize();
}
