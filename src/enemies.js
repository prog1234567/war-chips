// =============================================================
//  Enemies: soldados con IA (persecución, disparo a distancia,
//  ráfagas, esquiva de obstáculos), cadáveres y oleadas.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { Soldier } from './soldier.js';

const _origin = new THREE.Vector3();
const _target = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _eye = new THREE.Vector3();

/** Diferencia angular en [-PI, PI]. */
function angleDiff(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// =============================================================
//  Un enemigo individual (estadísticas + estado de IA)
// =============================================================
class Enemy {
  constructor(typeKey, wave, modifiers = null, soldier = null) {
    const t = CONFIG.enemies.types[typeKey];
    const w = CONFIG.waves;
    const k = wave - 1;
    const healthMul = modifiers?.healthMul ?? 1;
    const speedMul = modifiers?.speedMul ?? 1;
    const damageMul = modifiers?.damageMul ?? 1;
    this.type = typeKey;
    this.cfg = t;
    this.maxHealth = Math.round(t.health * (1 + k * w.healthScalePerWave) * healthMul);
    this.health = this.maxHealth;
    this.speed = t.speed * (1 + k * w.speedScalePerWave) * speedMul;
    this.damageScale = (1 + k * w.damageScalePerWave) * damageMul;
    this.meleeDamage = Math.round(t.meleeDamage * this.damageScale);
    this.radius = 0.4 * t.scale;
    this.height = 1.85 * t.scale;
    this.alive = true;

    this.soldier = soldier ?? new Soldier(typeKey, t);
    this.root = this.soldier.root;
    this.position = this.root.position;
    this.soldier.hitBody.userData = { enemy: this, part: 'body' };
    this.soldier.hitHead.userData = { enemy: this, part: 'head' };

    // Estado
    this.state = 'dropping'; // 'dropping' (saltando el muro) → 'active'
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.flash = 0;
    this.moveSpeed = 0;
    this.lastX = 0;
    this.lastZ = 0;

    // IA
    this.losTimer = Math.random() * CONFIG.enemies.lineOfSightInterval;
    this.hasLOS = false;
    this.fireTimer = t.ranged ? t.ranged.fireInterval * (0.5 + Math.random()) : 0;
    this.burstLeft = 0;
    this.burstTimer = 0;
    this.strafeDir = Math.random() < 0.5 ? -1 : 1;
    this.strafeTimer = 1 + Math.random() * 2;
    this.avoidTimer = 0;
    this.avoidSign = Math.random() < 0.5 ? -1 : 1;
  }
}

// =============================================================
//  Gestor de enemigos
// =============================================================
export class EnemyManager {
  constructor(scene) {
    this.scene = scene;
    this.list = [];
    this.corpses = [];
    // Callbacks que conecta main.js
    this.onKill = null;           // (enemy) => void
    this.onPlayerContact = null;  // (enemy, dirX, dirZ) => void
    this.onSpawn = null;          // (enemy) => void
    this.onLand = null;           // (enemy) => void
    this.onShoot = null;          // (origin, dir, speed, damage) => void
    this.pool = new Map();        // tipo -> Soldier[] reutilizables (evita crear mallas en combate)
    this.maxPoolPerType = 16;
    this.lodDistance = 26;        // más lejos: se ocultan las piezas pequeñas
    this.shadowDistance = 30;     // más lejos: no proyectan sombra
    this._bodies = [];
  }

  get count() { return this.list.length; }

  /** Hitboxes para el raycast del arma (cuerpo y cabeza). Reutiliza el mismo array. */
  get bodies() {
    const out = this._bodies;
    out.length = 0;
    for (const e of this.list) out.push(e.soldier.hitBody, e.soldier.hitHead);
    return out;
  }

  /** Ajusta el LOD y las sombras de los soldados al preset gráfico. */
  setQuality(preset) {
    this.lodDistance = preset.enemyLodDistance ?? 26;
    this.shadowDistance = preset.enemyShadowDistance ?? 30;
  }

  /**
   * Crea un soldado de cada tipo y lo deja en la escena (lejos) para que el renderer
   * compile sus shaders y suba sus geometrías antes de jugar. Devuelve una función
   * que los retira y los guarda en el pool.
   */
  prewarm() {
    const made = [];
    for (const type of Object.keys(CONFIG.enemies.types)) {
      const s = new Soldier(type, CONFIG.enemies.types[type]);
      s.root.position.set(0, -60, 0);
      if (made.length === 0) { s.setFlash(true); s.muzzleFlash.visible = true; }
      this.scene.add(s.root);
      made.push(s);
    }
    return () => {
      for (const s of made) {
        s.setFlash(false);
        s.muzzleFlash.visible = false;
        this.releaseSoldier(s);
      }
    };
  }

  acquireSoldier(typeKey) {
    const list = this.pool.get(typeKey);
    const s = list?.pop();
    if (s) {
      s.resetForReuse();
      return s;
    }
    return new Soldier(typeKey, CONFIG.enemies.types[typeKey]);
  }

  releaseSoldier(soldier) {
    this.scene.remove(soldier.root);
    let list = this.pool.get(soldier.type);
    if (!list) this.pool.set(soldier.type, (list = []));
    if (list.length < this.maxPoolPerType) list.push(soldier);
  }

  /** Aparece en lo alto del muro y salta hacia dentro. */
  spawn(typeKey, x, z, wave, inX, inZ, modifiers = null) {
    if (!CONFIG.enemies.types[typeKey]) typeKey = 'grunt';
    const e = new Enemy(typeKey, wave, modifiers, this.acquireSoldier(typeKey));
    e.position.set(x, CONFIG.enemies.spawnDropHeight, z);
    e.vel.set(inX * 2.5, 1.5, inZ * 2.5);
    e.yaw = Math.atan2(inX, inZ);
    e.root.rotation.y = e.yaw;
    this.scene.add(e.root);
    this.list.push(e);
    this.onSpawn?.(e);
    return e;
  }

  /** Punto de aparición del mapa activo, lejos del jugador. */
  randomEdgePosition(world, player, boss = false) {
    const spawns = boss
      ? world.currentMap?.spawns?.bosses
      : world.currentMap?.spawns?.enemies;
    if (spawns?.length) {
      const valid = spawns.filter((s) =>
        Math.hypot(s.x - player.position.x, s.z - player.position.z) >= CONFIG.enemies.minSpawnDistance
      );
      const pool = valid.length ? valid : spawns;
      const s = pool[Math.floor(Math.random() * pool.length)];
      return { x: s.x, z: s.z, inX: s.inX ?? 0, inZ: s.inZ ?? 1 };
    }
    const lim = world.half - 0.4;
    let r = null;
    for (let tries = 0; tries < 12; tries++) {
      const along = (Math.random() * 2 - 1) * (lim - 2);
      switch (Math.floor(Math.random() * 4)) {
        case 0: r = { x: along, z: -lim, inX: 0, inZ: 1 }; break;
        case 1: r = { x: along, z: lim, inX: 0, inZ: -1 }; break;
        case 2: r = { x: -lim, z: along, inX: 1, inZ: 0 }; break;
        default: r = { x: lim, z: along, inX: -1, inZ: 0 };
      }
      const d = Math.hypot(r.x - player.position.x, r.z - player.position.z);
      if (d >= CONFIG.enemies.minSpawnDistance) break;
    }
    return r;
  }

  /**
   * Aplica daño (reducido por el blindaje).
   * @returns {{killed: boolean, dealt: number}}
   */
  damage(enemy, amount, dirX = 0, dirZ = 0) {
    if (!enemy.alive) return { killed: false, dealt: 0 };
    const dealt = Math.max(1, Math.round(amount * (1 - enemy.cfg.armor)));
    enemy.health -= dealt;
    enemy.flash = CONFIG.enemies.hitFlashTime;
    enemy.soldier.hit(0.6 / enemy.cfg.scale);
    if (enemy.health <= 0) {
      this.kill(enemy, dirX, dirZ);
      return { killed: true, dealt };
    }
    return { killed: false, dealt };
  }

  kill(enemy, dirX, dirZ) {
    enemy.alive = false;
    const i = this.list.indexOf(enemy);
    if (i >= 0) this.list.splice(i, 1);
    enemy.soldier.die();
    enemy.vel.set(dirX * 3, 0, dirZ * 3); // sale despedido en la dirección del disparo
    this.corpses.push(enemy);
    this.onKill?.(enemy);
  }

  update(dt, player, world) {
    const p = player.position;
    const list = this.list;
    // Apuntan a la altura actual del jugador: agachado tras los sacos estás a cubierto
    _target.set(p.x, p.y + player.eyeHeight * 0.9, p.z);

    // --- IA y movimiento deseado ---
    for (const e of list) {
      if (e.state === 'dropping') {
        e.vel.y -= 20 * dt;
        e.position.addScaledVector(e.vel, dt);
        e.soldier.animate(dt, 0, false);
        if (e.position.y <= 0) {
          e.position.y = 0;
          e.state = 'active';
          e.lastX = e.position.x;
          e.lastZ = e.position.z;
          this.onLand?.(e);
        }
        continue;
      }

      const dx = p.x - e.position.x;
      const dz = p.z - e.position.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      const nx = dx / dist, nz = dz / dist;

      // Girar suavemente hacia el jugador
      e.yaw += angleDiff(e.yaw, Math.atan2(dx, dz)) * Math.min(1, 8 * dt);
      e.root.rotation.y = e.yaw;

      // Línea de visión (no cada frame, por rendimiento)
      e.losTimer -= dt;
      if (e.losTimer <= 0) {
        e.losTimer = CONFIG.enemies.lineOfSightInterval;
        _eye.set(e.position.x, 1.5 * e.cfg.scale, e.position.z);
        e.hasLOS = !world.segmentBlocked(_eye, _target);
      }

      let mx = nx, mz = nz, speedMul = 1;
      const r = e.cfg.ranged;
      if (r) {
        // A distancia preferida y viendo al jugador: se detiene y hace strafe
        if (dist <= r.preferredRange && e.hasLOS) {
          e.strafeTimer -= dt;
          if (e.strafeTimer <= 0) {
            e.strafeDir *= -1;
            e.strafeTimer = 1 + Math.random() * 2;
          }
          mx = -nz * e.strafeDir;
          mz = nx * e.strafeDir;
          speedMul = 0.45;
          if (dist < r.preferredRange * 0.5) { mx -= nx; mz -= nz; } // retrocede si estás muy cerca
        }
        this.updateShooting(e, dt, dist);
      }

      // Esquiva de obstáculos: gira la dirección mientras dure avoidTimer
      if (e.avoidTimer > 0) {
        e.avoidTimer -= dt;
        const a = e.avoidSign * 1.2;
        const ca = Math.cos(a), sa = Math.sin(a);
        [mx, mz] = [mx * ca - mz * sa, mx * sa + mz * ca];
      }
      const ml = Math.hypot(mx, mz) || 1;
      const step = e.speed * speedMul * dt;
      e.position.x += (mx / ml) * step;
      e.position.z += (mz / ml) * step;
      e.dist = dist;
    }

    // --- Separación entre enemigos ---
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        const dx = b.position.x - a.position.x;
        const dz = b.position.z - a.position.z;
        const min = a.radius + b.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min || d2 < 1e-8) continue;
        const d = Math.sqrt(d2);
        const push = (min - d) / 2;
        const ux = dx / d, uz = dz / d;
        a.position.x -= ux * push; a.position.z -= uz * push;
        b.position.x += ux * push; b.position.z += uz * push;
      }
    }

    // --- Colisiones con el escenario, animación y contacto ---
    for (const e of list) {
      if (e.state !== 'active') continue;
      const ix = e.position.x, iz = e.position.z;
      world.resolveCircle(e.position, e.radius, 0, e.height);

      // Si el escenario nos ha frenado mucho, empezamos a rodear el obstáculo
      const corrected = Math.hypot(e.position.x - ix, e.position.z - iz);
      if (corrected > e.speed * dt * 0.4 && e.avoidTimer <= 0 && e.dist > 2) {
        e.avoidTimer = 0.8;
        if (Math.random() < 0.3) e.avoidSign *= -1;
      }

      // Velocidad real (para que la animación de caminar encaje)
      const moved = Math.hypot(e.position.x - e.lastX, e.position.z - e.lastZ) / Math.max(dt, 1e-4);
      e.moveSpeed += (moved - e.moveSpeed) * Math.min(1, 10 * dt);
      e.lastX = e.position.x;
      e.lastZ = e.position.z;

      // Anti-atasco: si lleva mucho rato sin avanzar y lejos de su objetivo, reaparece en
      // el borde (un enemigo encajado en el escenario impedía terminar la oleada)
      const wantsToMove = e.dist > (e.cfg.ranged ? e.cfg.ranged.range : 2.5);
      e.stuckT = (wantsToMove && e.moveSpeed < 0.25) ? (e.stuckT ?? 0) + dt : 0;
      if (e.stuckT > 10) {
        e.stuckT = 0;
        const s = this.randomEdgePosition(world, player, e.type === 'boss');
        e.position.set(s.x, CONFIG.enemies.spawnDropHeight, s.z);
        e.vel.set(s.inX * 2.5, 1.5, s.inZ * 2.5);
        e.state = 'dropping';
        continue;
      }

      e.flash -= dt;
      e.soldier.setFlash(e.flash > 0);
      e.soldier.animate(dt, e.moveSpeed, !e.cfg.ranged);

      // Contacto cuerpo a cuerpo
      const dx = p.x - e.position.x;
      const dz = p.z - e.position.z;
      const d = Math.hypot(dx, dz);
      if (d < e.radius + player.radius + 0.15 && p.y < e.height && d > 0.001) {
        this.onPlayerContact?.(e, dx / d, dz / d);
      }
    }

    // --- Cadáveres ---
    for (let i = this.corpses.length - 1; i >= 0; i--) {
      const c = this.corpses[i];
      c.vel.x *= Math.exp(-5 * dt);
      c.vel.z *= Math.exp(-5 * dt);
      c.position.x += c.vel.x * dt;
      c.position.z += c.vel.z * dt;
      // Si murió en el aire (saltando el muro), cae al suelo
      if (c.soldier.deathT < CONFIG.enemies.corpseTime && c.position.y > 0) {
        c.vel.y -= 20 * dt;
        c.position.y = Math.max(0, c.position.y + c.vel.y * dt);
      }
      world.resolveCircle(c.position, c.radius, 0, 0.5);
      if (c.soldier.updateDeath(dt)) {
        this.releaseSoldier(c.soldier);
        this.corpses.splice(i, 1);
      }
    }

    // --- LOD por distancia (piezas pequeñas y sombras) ---
    const lod2 = this.lodDistance * this.lodDistance;
    const sh2 = this.shadowDistance * this.shadowDistance;
    for (const e of list) {
      const dx = e.position.x - p.x, dz = e.position.z - p.z;
      const d2 = dx * dx + dz * dz;
      e.soldier.setLod(d2 > lod2, d2 < sh2);
    }
    for (const c of this.corpses) c.soldier.setLod(true, false); // los cadáveres no proyectan sombra
  }

  /** Disparo a distancia: disparos sueltos o ráfagas. */
  updateShooting(e, dt, dist) {
    const r = e.cfg.ranged;
    e.fireTimer -= dt;

    // Ráfaga en curso
    if (e.burstLeft > 0) {
      e.burstTimer -= dt;
      if (e.burstTimer <= 0) {
        this.shoot(e, r);
        e.burstLeft--;
        e.burstTimer = r.burstInterval;
      }
      return;
    }

    const facing = Math.abs(angleDiff(e.yaw, Math.atan2(_target.x - e.position.x, _target.z - e.position.z))) < 0.3;
    if (e.fireTimer <= 0 && e.hasLOS && dist <= r.range && facing) {
      e.burstLeft = r.burst;
      e.burstTimer = 0;
      e.fireTimer = r.fireInterval * (0.8 + Math.random() * 0.4);
    }
  }

  shoot(e, r) {
    e.soldier.muzzle.getWorldPosition(_origin);
    _dir.subVectors(_target, _origin).normalize();
    // Precisión limitada
    _dir.x += (Math.random() - 0.5) * 2 * r.spread;
    _dir.y += (Math.random() - 0.5) * 2 * r.spread * 0.6;
    _dir.z += (Math.random() - 0.5) * 2 * r.spread;
    _dir.normalize();
    e.soldier.fire();
    this.onShoot?.(_origin, _dir, r.bulletSpeed, Math.round(r.damage * e.damageScale));
  }

  clear() {
    for (const e of this.list) { e.alive = false; this.releaseSoldier(e.soldier); }
    for (const c of this.corpses) this.releaseSoldier(c.soldier);
    this.list.length = 0;
    this.corpses.length = 0;
  }
}

// =============================================================
//  Gestor de oleadas
//  Estados: 'intermission' → 'spawning' → 'fighting' → 'intermission'...
// =============================================================
export class WaveManager {
  constructor(enemies, world, player) {
    this.enemies = enemies;
    this.world = world;
    this.player = player;
    this.onWaveStart = null;    // (wave) => void
    this.onWaveCleared = null;  // (wave) => void
    this.reset();
  }

  reset() {
    this.wave = 0;
    this.state = 'intermission';
    this.timer = CONFIG.waves.firstDelay;
    this.toSpawn = 0;
    this.bossPending = false;
    this.spawnTimer = 0;
    // Si `locked` es true, la intermisión no avanza (ruleta de campaña activa).
    this.locked = false;
    this.nextModifiers = { extraEnemies: 0, countMul: 1, speedMul: 1, damageMul: 1, healthMul: 1, labels: [] };
    this.activeModifiers = { extraEnemies: 0, countMul: 1, speedMul: 1, damageMul: 1, healthMul: 1, labels: [] };
  }

  /** Añade un modificador (ej. trampa de la ruleta) para la siguiente oleada. */
  addNextModifier(mod) {
    if (!mod) return;
    const m = this.nextModifiers;
    if (mod.extraEnemies) m.extraEnemies += mod.extraEnemies;
    if (mod.countMul) m.countMul *= mod.countMul;
    if (mod.speedMul) m.speedMul *= mod.speedMul;
    if (mod.damageMul) m.damageMul *= mod.damageMul;
    if (mod.healthMul) m.healthMul *= mod.healthMul;
    if (mod.label) m.labels.push(mod.label);
  }

  /** Enemigos que faltan por matar en esta oleada (vivos + por aparecer). */
  get remaining() {
    return this.toSpawn + this.enemies.count;
  }

  startNextWave() {
    const w = CONFIG.waves;
    this.wave++;
    this.activeModifiers = this.nextModifiers;
    this.nextModifiers = { extraEnemies: 0, countMul: 1, speedMul: 1, damageMul: 1, healthMul: 1, labels: [] };
    const base = w.baseCount + (this.wave - 1) * w.countPerWave;
    this.toSpawn = Math.max(1, Math.round(base * this.activeModifiers.countMul) + this.activeModifiers.extraEnemies);
    this.bossPending = w.bossEvery > 0 && this.wave % w.bossEvery === 0;
    this.spawnInterval = Math.max(w.spawnIntervalMin, w.spawnInterval - (this.wave - 1) * w.spawnIntervalDecay);
    this.spawnTimer = 0;
    this.state = 'spawning';
    this.onWaveStart?.(this.wave, this.bossPending);
  }

  /** Depuración: da por completada la oleada actual al instante. */
  forceClear() {
    if (this.wave === 0) this.wave = 1;
    this.toSpawn = 0;
    this.bossPending = false;
    this.enemies.clear();
    this.state = 'intermission';
    this.timer = CONFIG.waves.intermission;
    this.onWaveCleared?.(this.wave);
  }

  /** Elige un tipo por sorteo ponderado; los pesos dependen de la oleada y del mapa. */
  pickType(wave = this.wave) {
    wave = Math.max(1, wave);
    const mix = this.world?.currentMap?.enemyMix ?? null;
    const entries = [];
    let total = 0;
    for (const [key, c] of Object.entries(CONFIG.waves.composition)) {
      if (wave < c.fromWave) continue;
      let weight = Math.min(c.max, c.weight + (wave - c.fromWave) * c.perWave);
      if (mix) weight *= mix[key] ?? 1;
      if (weight <= 0) continue;
      entries.push([key, weight]);
      total += weight;
    }
    let r = Math.random() * total;
    for (const [key, weight] of entries) {
      r -= weight;
      if (r <= 0) return key;
    }
    return entries[0]?.[0] ?? 'grunt';
  }

  update(dt) {
    switch (this.state) {
      case 'intermission':
        if (this.locked) return;
        this.timer -= dt;
        if (this.timer <= 0) this.startNextWave();
        break;

      case 'spawning':
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0 && this.enemies.count < CONFIG.waves.maxAlive) {
          const isBoss = this.bossPending && this.toSpawn <= 1;
          const s = this.enemies.randomEdgePosition(this.world, this.player, isBoss);
          const type = isBoss ? 'boss' : this.pickType();
          if (type === 'boss') this.bossPending = false;
          this.enemies.spawn(type, s.x, s.z, this.wave, s.inX, s.inZ, this.activeModifiers);
          this.toSpawn--;
          this.spawnTimer = this.spawnInterval;
          if (this.toSpawn <= 0) this.state = 'fighting';
        }
        break;

      case 'fighting':
        if (this.enemies.count === 0) {
          this.state = 'intermission';
          this.timer = CONFIG.waves.intermission;
          this.onWaveCleared?.(this.wave);
        }
        break;
    }
  }
}
