// =============================================================
//  WeaponSystem: inventario de armas (2-3 huecos), cambio con rueda
//  o números, recarga, munición, mejoras, raycast hitscan (con
//  perdigones y penetración), granadas, retroceso y destellos.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { getGlowTexture } from './effects.js';
import { buildWeaponModel, applyWeaponSkin } from './weaponModels.js';

export class WeaponSystem {
  constructor(camera, scene) {
    this.camera = camera;
    this.scene = scene;
    this.raycaster = new THREE.Raycaster();

    // Callbacks que conecta main.js
    this.onFire = null;    // ({ muzzle, eject, ejectVel, inst }) => void
    this.onHits = null;    // (intersections[], dir, inst) => void
    this.onLaunch = null;  // (origin, dir, inst) => void   (lanzagranadas)
    this.onChange = null;  // () => void   (inventario o arma actual cambian)
    this.onEmpty = null;   // () => void   (sin munición)
    this.onReload = null;  // (inst) => void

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
    for (let i = 0; i < 24; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(2, 1.6, 0.9), toneMapped: false, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.tracers.push({ mesh, life: 0 });
    }
    this.nextTracer = 0;
  }

  // =============================================================
  //  Inventario
  // =============================================================
  /** Crea una instancia de arma con munición llena. */
  make(id) {
    const def = CONFIG.weapons.types[id];
    return {
      id, def,
      mods: { damage: 1, fireRate: 1, magazine: 1 },
      upgrades: 0,
      mag: def.magazine,
      reserve: def.reserve,
    };
  }

  get current() { return this.inventory[this.index]; }
  magSize(inst) { return Math.round(inst.def.magazine * inst.mods.magazine); }
  fireRate(inst) { return inst.def.fireRate * inst.mods.fireRate; }
  get reloading() { return this.reloadT > 0; }

  /** FOV de apuntado (solo armas con zoom). */
  get zoomFov() { return this.aiming ? this.current.def.zoomFov : null; }

  setSkin(skinId) {
    applyWeaponSkin(skinId);
  }

  reset(startWeapon = CONFIG.weapons.startWeapon) {
    const startId = CONFIG.weapons.types[startWeapon] ? startWeapon : CONFIG.weapons.startWeapon;
    this.inventory = [this.make(startId)];
    this.index = 0;
    this.cooldown = 0;
    this.recoil = 0;
    this.flashTimer = 0;
    if (this.muzzleLight) this.muzzleLight.intensity = 0;
    this.flashSprite.visible = this.flashCone.visible = false;
    this.reloadT = 0;
    this.switchT = 0;
    this.aiming = false;
    this.pumpT = 0;
    this.lower = 0;
    for (const tr of this.tracers) { tr.life = 0; tr.mesh.visible = false; }
    this.equip(0, false);
  }

  /** Muestra el modelo del arma actual y le pasa el destello. */
  equip(index, animate = true) {
    this.index = index;
    for (const [id, m] of Object.entries(this.models)) m.group.visible = id === this.current.id;
    const model = this.models[this.current.id];
    model.muzzle.add(this.flashSprite, this.flashCone);
    this.reloadT = 0;
    this.switchT = animate ? CONFIG.weapons.switchTime : 0;
    if (animate) this.onSwitch?.();
    this.onChange?.();
  }

  switchTo(index) {
    if (index < 0 || index >= this.inventory.length || index === this.index) return;
    this.equip(index);
  }

  /**
   * Da un arma. Si ya la tienes, rellena su munición; si hay hueco, la añade;
   * si no, sustituye a la actual. Devuelve un texto para el HUD.
   */
  give(id) {
    const existing = this.inventory.findIndex((w) => w.id === id);
    const def = CONFIG.weapons.types[id];
    if (existing >= 0) {
      const w = this.inventory[existing];
      w.mag = this.magSize(w);
      w.reserve = def.reserve;
      this.onChange?.();
      return `${def.name}: munición al máximo`;
    }
    const inst = this.make(id);
    if (this.inventory.length < CONFIG.weapons.maxSlots) {
      this.inventory.push(inst);
      this.equip(this.inventory.length - 1);
      return `Nueva arma: ${def.name}`;
    }
    const old = this.current.def.name;
    this.inventory[this.index] = inst;
    this.equip(this.index);
    return `${def.name} (sustituye a ${old})`;
  }

  /** Arma al azar del pool de premios (prioriza las que no tienes). */
  giveRandom() {
    const pool = CONFIG.weapons.prizePool;
    const missing = pool.filter((id) => !this.inventory.some((w) => w.id === id));
    const list = missing.length ? missing : pool;
    return this.give(list[Math.floor(Math.random() * list.length)]);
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

  refillAll() {
    for (const w of this.inventory) {
      w.mag = this.magSize(w);
      w.reserve = w.def.reserve;
    }
    this.reloadT = 0;
    this.onChange?.();
  }

  startReload() {
    const w = this.current;
    if (this.reloadT > 0 || w.mag >= this.magSize(w) || w.reserve <= 0) return;
    this.reloadT = w.def.reloadTime;
    this.aiming = false;
    this.onReload?.(w);
  }

  /** Daño de un impacto (variación + crítico + headshot + multiplicador externo). */
  rollDamage(inst, headshot, mult = 1) {
    const cfg = CONFIG.weapon;
    const variance = 1 + (Math.random() * 2 - 1) * cfg.damageVariance;
    const crit = Math.random() < cfg.critChance;
    let m = mult * inst.mods.damage * (crit ? cfg.critMultiplier : 1);
    if (headshot) m *= inst.def.headshotMultiplier;
    return { damage: Math.round(inst.def.damage * variance * m), crit };
  }

  // =============================================================
  //  Actualización
  // =============================================================
  /**
   * @param {boolean} canAct false mientras juegas a la tragaperras
   */
  update(dt, input, targets, player, canAct) {
    const cfg = CONFIG.weapon;
    const w = this.current;

    // --- Cambio de arma: números o rueda ---
    if (canAct) {
      for (let i = 0; i < this.inventory.length; i++) {
        if (input.consumePress(`Digit${i + 1}`)) this.switchTo(i);
      }
      const wheel = input.consumeWheel();
      if (wheel !== 0 && this.inventory.length > 1) {
        const n = this.inventory.length;
        this.switchTo((this.index + (wheel > 0 ? 1 : -1) + n) % n);
      }
      if (input.consumePress('KeyR')) this.startReload();
    }

    // --- Temporizadores ---
    if (this.switchT > 0) this.switchT = Math.max(0, this.switchT - dt);
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) {
        this.reloadT = 0;
        const take = Math.min(this.magSize(w) - w.mag, w.reserve);
        w.mag += take;
        w.reserve -= take;
        this.onChange?.();
      }
    }

    const busy = this.switchT > 0 || this.reloadT > 0;
    this.aiming = canAct && !busy && input.rightDown && !!w.def.zoomFov;

    // --- Disparo ---
    this.cooldown -= dt;
    if (canAct && input.mouseDown && !busy) {
      while (this.cooldown <= 0) {
        if (w.mag <= 0) {
          if (w.reserve > 0) this.startReload();
          else this.onEmpty?.();
          this.cooldown = 0.25;
          break;
        }
        this.fire(targets, w);
        this.cooldown += 1 / this.fireRate(w);
        if (w.mag <= 0 && w.reserve > 0) { this.startReload(); break; }
      }
    } else if (this.cooldown < 0) {
      this.cooldown = 0;
    }

    // Arma bajada mientras no se puede usar (p. ej. jugando a la tragaperras)
    this.lower += ((canAct ? 0 : 1) - this.lower) * Math.min(1, 8 * dt);
    this.animate(dt, player);

    // --- Trazadores ---
    for (const tr of this.tracers) {
      if (tr.life <= 0) continue;
      tr.life -= dt;
      tr.mesh.material.opacity = Math.max(0, tr.life / cfg.tracerLife);
      if (tr.life <= 0) tr.mesh.visible = false;
    }
  }

  /** Pose del arma: retroceso, balanceo, recarga, cambio y apuntado. */
  animate(dt, player) {
    const cfg = CONFIG.weapon;
    const w = this.current;
    const model = this.models[w.id];
    this.recoil -= this.recoil * Math.min(1, cfg.recoilRecovery * dt);

    const sw = this.switchT / CONFIG.weapons.switchTime;           // 1 → 0 al sacar el arma
    const rl = this.reloadT > 0 ? Math.sin(Math.PI * (1 - this.reloadT / w.def.reloadTime)) : 0;

    const lw = this.lower;
    this.holder.position.set(
      player.bob.x * 0.6,
      player.bob.y * 0.6 + this.recoil * 0.015 - sw * 0.35 - rl * 0.08 - lw * 0.3,
      this.recoil * 0.09
    );
    this.holder.rotation.set(this.recoil * 0.12 - sw * 0.6 - rl * 0.3 - lw * 0.5, 0, rl * 0.5);
    model.group.visible = !this.aiming; // con la mira telescópica se oculta el arma

    // Piezas animadas
    this.pumpT = Math.max(0, this.pumpT - dt * 4);
    if (model.parts.pump) model.parts.pump.position.z = -0.36 + Math.sin(this.pumpT * Math.PI) * 0.08;

    // Destello
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      this.muzzleLight.intensity = 8 * Math.max(0, this.flashTimer / cfg.muzzleFlashTime);
      if (this.flashTimer <= 0) this.flashSprite.visible = this.flashCone.visible = false;
    }
  }

  fire(targets, w) {
    const def = w.def;
    w.mag--;
    this.camera.updateMatrixWorld();
    this.camera.getWorldPosition(this._origin);
    this.camera.getWorldDirection(this._baseDir);
    const model = this.models[w.id];
    model.muzzle.getWorldPosition(this._muzzlePos);
    this.camera.worldToLocal(this.muzzleLight.position.copy(this._muzzlePos));

    const spread = (this.aiming ? (def.aimSpread ?? def.spread) : def.spread) * this.spreadMul;

    if (def.projectile) {
      // Lanzagranadas: el proyectil sale de la boca hacia donde apunta la mira
      this._dir.copy(this._baseDir);
      jitter(this._dir, spread);
      this.onLaunch?.(this._muzzlePos, this._dir, w);
      if (model.parts.drum) model.parts.drum.rotation.z += Math.PI / 3;
    } else {
      // Hitscan: uno o varios perdigones
      const hits = [];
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
            if (!def.pierce) break;
          } else {
            hits.push(h); // pared / suelo: detiene la bala
            last = h;
            break;
          }
        }
        if (last) this._end.copy(last.point);
        else this._end.copy(this._origin).addScaledVector(this._dir, def.range);
        if (p < 6) this.spawnTracer(this._muzzlePos, this._end);
      }
      if (hits.length) this.onHits?.(hits, this._baseDir, w);
    }

    // Destello y retroceso
    const cfg = CONFIG.weapon;
    this.flashTimer = cfg.muzzleFlashTime;
    this.flashSprite.visible = true;
    this.flashSprite.material.rotation = Math.random() * Math.PI;
    const big = def.pellets > 1 || def.projectile ? 1.6 : 1;
    this.flashSprite.scale.setScalar((0.25 + Math.random() * 0.2) * big);
    this.flashCone.visible = !def.projectile;
    this.flashCone.scale.set(big, big, (0.7 + Math.random() * 0.6) * big);
    this.flashCone.rotation.z = Math.random() * Math.PI;
    this.recoil = Math.min(1, this.recoil + def.recoilKick * this.recoilMul);
    if (model.parts.pump) this.pumpT = 1;

    // Casquillo: sale hacia la derecha y arriba de la cámara
    model.eject.getWorldPosition(this._ejectPos);
    this._right.setFromMatrixColumn(this.camera.matrixWorld, 0);
    this._up.setFromMatrixColumn(this.camera.matrixWorld, 1);
    this._ejectVel.copy(this._right).multiplyScalar(2 + Math.random())
      .addScaledVector(this._up, 1.5 + Math.random())
      .addScaledVector(this._baseDir, -0.5);

    this.onFire?.({ muzzle: this._muzzlePos, eject: this._ejectPos, ejectVel: this._ejectVel, inst: w });
    if (w.mag <= 0) this.onChange?.();
  }

  spawnTracer(from, to) {
    const tr = this.tracers[this.nextTracer];
    this.nextTracer = (this.nextTracer + 1) % this.tracers.length;
    tr.mesh.position.copy(from);
    tr.mesh.lookAt(to);
    tr.mesh.scale.set(1, 1, from.distanceTo(to));
    tr.mesh.material.opacity = 1;
    tr.mesh.visible = true;
    tr.life = CONFIG.weapon.tracerLife;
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
