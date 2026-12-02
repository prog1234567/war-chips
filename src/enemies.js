// =============================================================
//  Enemies: gestor de enemigos (soldados y drones), estados alterados
//  (quemadura, aturdimiento), auras de comandante, láser de
//  francotirador, cadáveres y oleadas.
//  La IA de cada tipo está en enemyAI.js; el balance en
//  src/config/enemies.js; la navegación (flow field + A*) en nav.js;
//  el modo debug en aiDebug.js.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { Soldier } from './soldier.js';
import { Drone } from './drone.js';
import { AI, steer, perceive, search, usesSearch, aiv } from './enemyAI.js';

const _origin = new THREE.Vector3();
const _target = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _eye = new THREE.Vector3();
const _laserEnd = new THREE.Vector3();
const _aim = new THREE.Vector3();
const _sup = new THREE.Vector3();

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
    const isBoss = typeKey === 'boss' || typeKey === 'commander';
    const healthMul = (modifiers?.healthMul ?? 1) * (isBoss ? (modifiers?.bossHealthMul ?? 1) : 1);
    const speedMul = modifiers?.speedMul ?? 1;
    const damageMul = modifiers?.damageMul ?? 1;
    this.netId = 0;
    this.damageByPeer = new Map();
    this.type = typeKey;
    this.cfg = t;
    this.wave = wave;
    this.flying = t.model === 'drone';
    this.maxHealth = Math.round(t.health * (1 + k * w.healthScalePerWave) * healthMul);
    this.health = this.maxHealth;
    this.speed = t.speed * (1 + k * w.speedScalePerWave) * speedMul;
    this.damageScale = (1 + k * w.damageScalePerWave) * damageMul;
    this.meleeDamage = Math.round(t.meleeDamage * this.damageScale);
    this.radius = (this.flying ? 0.6 : 0.4) * t.scale;
    this.height = this.flying ? 0.5 : 1.85 * t.scale;
    this.alive = true;

    this.soldier = soldier ?? createModel(typeKey);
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
    this.mx = 0; this.mz = 0; this.speedMul = 1;
    this.faceX = null; this.faceZ = null;
    this.dist = Infinity;

    // IA general
    const ai = CONFIG.enemies.ai;
    this.losTimer = Math.random() * CONFIG.enemies.lineOfSightInterval;
    this.hasLOS = false;
    this.fireTimer = t.ranged ? t.ranged.fireInterval * (0.5 + Math.random()) : 0;
    this.burstLeft = 0;
    this.burstTimer = 0;
    this.strafeDir = Math.random() < 0.5 ? -1 : 1;
    this.strafeTimer = 1 + Math.random() * 2;
    this.avoidSign = Math.random() < 0.5 ? -1 : 1;
    // Rol inicial; EnemyManager lo reasigna cada ~2 s ('rush' | 'flank' | 'hold').
    // rolePref es la preferencia estable (cuando no carga): evita el parpadeo de roles.
    this.role = Math.random() < (t.ranged ? ai.flankChance : 0.5) ? 'flank' : 'hold';
    this.rolePref = this.role;
    this.roleSince = -Infinity;
    this.flankSide = Math.random() < 0.5 ? -1 : 1;
    this.cover = null; this.coverT = 0; this.coverCd = 2 + Math.random() * 3;

    // Percepción y memoria
    this.lastSeen = null;        // { x, z, t }: se crea en perceive()
    this.mode = 'hunt';          // 'hunt' (va a lastSeen) | 'search' (rastrea alrededor)
    this.huntT = 0; this.searchLeft = 0; this.searchPt = null; this.searchPtT = 0;
    this.knownX = 0; this.knownZ = 0;
    this.visT = 0;               // s de visión continua (decae al perderte)
    this.reactNeeded = 0.5;      // s de visión necesarios antes de disparar

    // Puntería y combate táctico
    this.leadScale = Math.min(1, aiv('leadStart') + k * aiv('leadPerWave'));
    this.windupT = 0;            // aviso previo a la ráfaga
    this.sidestepT = 0; this.sidestepDir = 1;
    this.exposedT = 0;
    this.peekAfter = aiv('peekExposeMin') + Math.random() * (aiv('peekExposeMax') - aiv('peekExposeMin'));
    this.peekCd = Math.random() * 2;

    // Navegación
    this.path = null;
    this.pathT = Math.random() * 0.5;
    this.pathGoal = null;
    this.navPt = null;
    this.navT = Math.random() * 0.2;

    // IA específica
    this.aimT = 0; this.sniperCd = 1 + Math.random();
    this.throwT = 1.5 + Math.random() * 2;
    this.fuseT = -1; this.detonated = false;
    this.healT = 0; this.searchT = 0; this.healTarget = null;
    this.opacity = 1; this.revealT = 0;
    this.orbitA = Math.random() * Math.PI * 2;
    this.laser = null;

    // Estados alterados y auras
    this.burnT = 0; this.burnDps = 0; this.burnTick = 0;
    this.stunT = 0;
    this.aura = null;
  }
}

function createModel(typeKey) {
  const cfg = CONFIG.enemies.types[typeKey];
  return cfg.model === 'drone' ? new Drone(typeKey, cfg) : new Soldier(typeKey, cfg);
}

// =============================================================
//  Gestor de enemigos
// =============================================================
export class EnemyManager {
  constructor(scene) {
    this.scene = scene;
    this.list = [];
    this.corpses = [];
    // Navegación: asignar con `enemies.nav = new NavGrid(world)` tras cargar/generar cada mapa
    this.nav = null;
    this._player = null;
    this._world = null;
    this.roleT = 0;
    this.rolesDirty = false;      // true cuando muere un 'rush': repone la carga sin esperar
    this.time = 0;                // reloj de la IA (s)
    this.intel = null;            // última posición del jugador vista por alguien { x, z, t, sx, sz }
    this.pathBudget = 0;          // A* restantes en este frame
    this.activeBursts = 0;        // ráfagas (o avisos) en curso: tope maxAttackers
    // Callbacks que conecta main.js
    this.onKill = null;           // (enemy, rewarded) => void
    this.onPlayerContact = null;  // (enemy, dirX, dirZ) => void
    this.onSpawn = null;          // (enemy) => void
    this.onLand = null;           // (enemy) => void
    this.onShoot = null;          // (origin, dir, speed, damage, style) => void
    this.onTelegraph = null;      // (enemy, kind: 'burst' | 'suppress') => void  (aviso antes de una ráfaga)
    this.onThrowGrenade = null;   // (enemy, targetX, targetZ, cfg) => void
    this.onDetonate = null;       // (enemy) => void   (kamikaze)
    this.onFuse = null;           // (enemy) => void   (kamikaze empieza la cuenta atrás)
    this.onSniperAim = null;      // (enemy) => void
    this.onHealAlly = null;       // (medic, target, amount) => void
    this.onStatusDamage = null;   // (enemy, amount, kind) => void
    this.onStatusFx = null;       // (enemy, kind) => void
    this.pool = new Map();        // tipo -> modelos reutilizables (evita crear mallas en combate)
    this.maxPoolPerType = 16;
    this._nextNetId = 1;
    this.byNetId = new Map();     // netId -> Enemy
    this.lodDistance = 26;        // más lejos: se ocultan las piezas pequeñas
    this.shadowDistance = 30;     // más lejos: no proyectan sombra
    this.sightMul = 1;            // la niebla y la tormenta reducen la visión
    this.hearMul = 1;             // la tormenta puede tapar el ruido (< 1)
    this._bodies = [];
    this.buildLasers();
  }

  get count() { return this.list.length; }

  /** Enemigos vivos de un tipo (para los topes maxAlive). */
  countOf(type) {
    let n = 0;
    for (const e of this.list) if (e.type === type) n++;
    return n;
  }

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
   * Ruido del jugador (disparo, explosión...): alerta a los enemigos que no te ven
   * dentro del radio. La posición que reciben tiene un error que crece con la distancia.
   * Llamar desde main.js al disparar: enemies.hearNoise(p.x, p.z, 35)
   */
  hearNoise(x, z, radius = aiv('hearRadius')) {
    const r = radius * this.hearMul;
    for (const e of this.list) {
      if (e.state !== 'active' || e.hasLOS) continue;
      const d = Math.hypot(e.position.x - x, e.position.z - z);
      if (d > r) continue;
      const err = 1 + 4 * (d / r);
      const ls = e.lastSeen ?? (e.lastSeen = { x, z, t: -1e9 });
      ls.x = x + (Math.random() * 2 - 1) * err;
      ls.z = z + (Math.random() * 2 - 1) * err;
      ls.t = this.time;
      e.mode = 'hunt'; e.huntT = 0;
    }
  }

  // ---------- Láseres de francotirador ----------
  buildLasers() {
    const geo = new THREE.BoxGeometry(0.018, 0.018, 1).translate(0, 0, 0.5);
    this.laserPool = [];
    for (let i = 0; i < 6; i++) {
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        color: new THREE.Color(4, 0.25, 0.2), toneMapped: false, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.userData.noSSAO = true;
      this.scene.add(mesh);
      this.laserPool.push({ mesh, owner: null });
    }
  }

  /** Muestra el láser de aviso de un francotirador (intensidad 0..1). */
  setLaser(e, k) {
    if (k <= 0.001) {
      if (e.laser) { e.laser.mesh.visible = false; e.laser.owner = null; e.laser = null; }
      return;
    }
    if (!e.laser) {
      e.laser = this.laserPool.find((l) => !l.owner) ?? null;
      if (!e.laser) return;
      e.laser.owner = e;
      const c = e.cfg.sniper?.laserColor;
      if (c) e.laser.mesh.material.color.setRGB(c[0], c[1], c[2]);
    }
    const mesh = e.laser.mesh;
    e.soldier.muzzle.getWorldPosition(_origin);
    // El láser sigue al jugador con un pequeño retraso: si te mueves en el último momento, fallará
    _laserEnd.copy(_target);
    if (!e.laserPoint) e.laserPoint = _laserEnd.clone();
    e.laserPoint.lerp(_laserEnd, 0.12);
    mesh.position.copy(_origin);
    mesh.lookAt(e.laserPoint);
    mesh.scale.set(1 + k * 1.5, 1 + k * 1.5, _origin.distanceTo(e.laserPoint) + 2);
    mesh.material.opacity = 0.15 + k * 0.85;
    mesh.visible = true;
  }

  releaseLaser(e) {
    if (!e.laser) return;
    e.laser.mesh.visible = false;
    e.laser.owner = null;
    e.laser = null;
    e.laserPoint = null;
  }

  /**
   * Crea un modelo de cada tipo y lo deja en la escena (lejos) para que el renderer
   * compile sus shaders y suba sus geometrías antes de jugar. Devuelve una función
   * que los retira y los guarda en el pool.
   */
  prewarm() {
    const made = [];
    for (const type of Object.keys(CONFIG.enemies.types)) {
      const s = createModel(type);
      s.root.position.set(0, -60, 0);
      if (made.length === 0) { s.setFlash(true); s.muzzleFlash.visible = true; }
      s.setBuffed?.(true);
      this.scene.add(s.root);
      made.push(s);
    }
    for (const l of this.laserPool) { l.mesh.visible = true; l.mesh.position.set(0, -60, 0); }
    return () => {
      for (const s of made) {
        s.setFlash(false);
        s.muzzleFlash.visible = false;
        s.setBuffed?.(false);
        this.releaseSoldier(s);
      }
      for (const l of this.laserPool) l.mesh.visible = false;
    };
  }

  acquireSoldier(typeKey) {
    const list = this.pool.get(typeKey);
    const s = list?.pop();
    if (s) {
      s.resetForReuse();
      return s;
    }
    return createModel(typeKey);
  }

  releaseSoldier(soldier) {
    soldier.setTelegraph?.(false);
    this.scene.remove(soldier.root);
    let list = this.pool.get(soldier.type);
    if (!list) this.pool.set(soldier.type, (list = []));
    if (list.length < this.maxPoolPerType) list.push(soldier);
  }

  /** Aparece en lo alto del muro y salta hacia dentro (o en el suelo si options.ground). */
  spawn(typeKey, x, z, wave, inX, inZ, modifiers = null, options = null) {
    if (!CONFIG.enemies.types[typeKey]) typeKey = 'grunt';
    const e = new Enemy(typeKey, wave, modifiers, this.acquireSoldier(typeKey));
    e.netId = this._nextNetId++;
    this.byNetId.set(e.netId, e);
    const onGround = Boolean(options?.ground);
    e.position.set(x, e.flying ? e.cfg.hover.height : (onGround ? 0 : CONFIG.enemies.spawnDropHeight), z);
    e.vel.set(onGround ? 0 : inX * 2.5, onGround ? 0 : 1.5, onGround ? 0 : inZ * 2.5);
    e.yaw = Math.atan2(inX, inZ);
    e.root.rotation.y = e.yaw;
    if (e.flying || onGround) {
      e.state = 'active';
      e.lastX = x; e.lastZ = z;
      if (onGround && this.nav?.world) {
        this.nav.world.resolveCircle(e.position, e.radius, 0, e.height);
        e.lastX = e.position.x; e.lastZ = e.position.z;
      }
    }
    this.scene.add(e.root);
    this.list.push(e);
    this.onSpawn?.(e);
    return e;
  }

  getByNetId(netId) {
    return this.byNetId.get(netId) ?? null;
  }

  recordPeerDamage(enemy, peerId, dealt) {
    if (!enemy || !peerId || dealt <= 0) return;
    enemy.damageByPeer.set(peerId, (enemy.damageByPeer.get(peerId) ?? 0) + dealt);
  }

  /** Elige objetivo entre jugadores vivos: el más cercano o quien más daño le hizo. */
  pickTarget(enemy, targets) {
    if (!targets?.length) return null;
    let best = targets[0];
    let bestScore = Infinity;
    for (const t of targets) {
      const d = Math.hypot(t.position.x - enemy.position.x, t.position.z - enemy.position.z);
      const threat = Math.min(20, (enemy.damageByPeer.get(t.id) ?? 0) * 0.04);
      const score = d - threat;
      if (score < bestScore) { bestScore = score; best = t; }
    }
    return best;
  }

  /** Punto de aparición del mapa activo, lejos del jugador o jugadores. */
  randomEdgePosition(world, playerOrTargets, boss = false) {
    const targets = Array.isArray(playerOrTargets) ? playerOrTargets : [playerOrTargets];
    const farEnough = (x, z) => targets.every((t) =>
      Math.hypot(x - t.position.x, z - t.position.z) >= CONFIG.enemies.minSpawnDistance
    );
    const spawns = boss
      ? world.currentMap?.spawns?.bosses
      : world.currentMap?.spawns?.enemies;
    if (spawns?.length) {
      const valid = spawns.filter((s) => farEnough(s.x, s.z));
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
      if (farEnough(r.x, r.z)) break;
    }
    return r;
  }

  /**
   * Aplica daño (reducido por el blindaje, el aura y el escudo frontal).
   * @param {number} dirX dirección del disparo (para el escudo y la caída)
   * @param {{ignoreShield?: boolean}} opts
   * @returns {{killed: boolean, dealt: number, blocked: boolean}}
   */
  damage(enemy, amount, dirX = 0, dirZ = 0, opts = {}) {
    if (!enemy.alive) return { killed: false, dealt: 0, blocked: false };
    let amt = amount;
    let blocked = false;
    const sh = enemy.cfg.shield;
    const dl = Math.hypot(dirX, dirZ);
    if (sh && !opts.ignoreShield && dl > 1e-4 && enemy.stunT <= 0) {
      // Frente del modelo = (sin yaw, cos yaw). El disparo llega desde -dir.
      const dot = (Math.sin(enemy.yaw) * -dirX + Math.cos(enemy.yaw) * -dirZ) / dl;
      if (dot > Math.cos((sh.arc * Math.PI) / 180)) {
        amt *= 1 - sh.block;
        blocked = true;
      }
    }
    const armor = Math.min(0.9, enemy.cfg.armor + (enemy.aura?.armorAdd ?? 0));
    const dealt = Math.max(1, Math.round(amt * (1 - armor)));
    enemy.health -= dealt;
    enemy.flash = CONFIG.enemies.hitFlashTime;
    const side = (dirX * Math.cos(enemy.yaw) - dirZ * Math.sin(enemy.yaw));
    enemy.soldier.hit((blocked ? 0.2 : 0.6) / enemy.cfg.scale, side);
    if (enemy.cfg.cloak) enemy.revealT = enemy.cfg.cloak.revealTime;
    if (enemy.health <= 0) {
      this.kill(enemy, dirX, dirZ);
      return { killed: true, dealt, blocked };
    }
    return { killed: false, dealt, blocked };
  }

  /** Estado alterado: 'burn' { dps, duration } · 'stun' { duration }. */
  applyStatus(enemy, kind, p) {
    if (!enemy.alive) return;
    if (kind === 'burn') {
      enemy.burnT = Math.max(enemy.burnT, p.duration);
      enemy.burnDps = Math.max(enemy.burnDps, p.dps);
    } else if (kind === 'stun') {
      enemy.stunT = Math.max(enemy.stunT, p.duration);
      enemy.burstLeft = 0;
      enemy.windupT = 0;
      enemy.soldier.setTelegraph?.(false);
      enemy.aimT = 0;
    }
  }

  /**
   * @param {boolean} rewarded false si no lo ha matado el jugador (kamikaze que se inmola)
   */
  kill(enemy, dirX, dirZ, rewarded = true) {
    if (!enemy.alive) return;
    enemy.alive = false;
    this.byNetId.delete(enemy.netId);
    const i = this.list.indexOf(enemy);
    if (i >= 0) this.list.splice(i, 1);
    if (enemy.role === 'rush') this.rolesDirty = true; // repone la carga sin esperar a la histéresis
    this.releaseLaser(enemy);
    enemy.windupT = 0;
    enemy.soldier.setTelegraph?.(false);
    if (enemy.healTarget) enemy.healTarget = null;
    enemy.soldier.die();
    enemy.vel.set(dirX * 3, 0, dirZ * 3); // sale despedido en la dirección del disparo
    this.corpses.push(enemy);
    this.onKill?.(enemy, rewarded);
  }

  /** El kamikaze explota por sí mismo (no da recompensa al jugador). */
  detonate(enemy) {
    if (!enemy.alive) return;
    enemy.detonated = true;
    this.onDetonate?.(enemy);
    this.kill(enemy, 0, 0, false);
  }

  /** Aura de los comandantes: marca a los aliados cercanos. */
  updateAuras() {
    for (const e of this.list) e.aura = null;
    for (const c of this.list) {
      const a = c.cfg.aura;
      if (!a || c.state !== 'active') continue;
      const r2 = a.radius * a.radius;
      for (const e of this.list) {
        if (e === c) continue;
        const dx = e.position.x - c.position.x, dz = e.position.z - c.position.z;
        if (dx * dx + dz * dz < r2) e.aura = a;
      }
      if (c.soldier.auraRing) c.soldier.auraRing.material.opacity = 0.25 + Math.sin(performance.now() * 0.004) * 0.12;
    }
    for (const e of this.list) e.soldier.setBuffed(Boolean(e.aura));
  }

  /** Quemaduras y aturdimientos (en una copia: el daño puede matar y sacar de la lista). */
  updateStatus(dt) {
    const tick = CONFIG.enemies.status.burnTick;
    for (const e of [...this.list]) {
      if (e.stunT > 0) {
        e.stunT -= dt;
        if (Math.random() < dt * 8) this.onStatusFx?.(e, 'stun');
      }
      if (e.revealT > 0) e.revealT -= dt;
      if (e.burnT > 0) {
        e.burnT -= dt;
        e.burnTick -= dt;
        if (e.burnTick <= 0) {
          e.burnTick = tick;
          this.onStatusFx?.(e, 'burn');
          this.onStatusDamage?.(e, e.burnDps * tick, 'burn');
        }
        if (e.burnT <= 0) e.burnDps = 0;
      }
    }
  }

  /**
   * Reparte roles entre los tiradores de IA 'assault' cada ~2 s:
   * los más cercanos (rushSlots) cargan ('rush'); el resto usa su preferencia
   * estable ('flank' o 'hold'). Histéresis: un rol no cambia hasta pasados
   * roleMinTime s, salvo que muera un 'rush' (entonces se repone la carga ya).
   */
  updateRoles(dt) {
    this.roleT -= dt;
    if (this.roleT > 0 && !this.rolesDirty) return;
    this.roleT = 2;
    const force = this.rolesDirty;
    this.rolesDirty = false;
    const slots = aiv('rushSlots');
    const minT = aiv('roleMinTime');
    const shooters = this.list
      .filter((e) => e.state === 'active' && e.cfg.ai === 'assault' && e.cfg.ranged)
      .sort((a, b) => (a.dist ?? Infinity) - (b.dist ?? Infinity));
    shooters.forEach((e, i) => {
      const want = i < slots ? 'rush' : e.rolePref;
      if (want === e.role) return;
      const held = this.time - e.roleSince;
      if (held < minT && !(force && want === 'rush')) return;
      e.role = want;
      e.roleSince = this.time;
    });
  }

  update(dt, playerOrTargets, world) {
    const targets = Array.isArray(playerOrTargets) ? playerOrTargets : null;
    const fallbackPlayer = targets ? (targets[0] ?? this._player) : playerOrTargets;
    const p = fallbackPlayer.position;
    const list = this.list;
    this._player = fallbackPlayer;
    this._world = world;
    this.time += dt;
    this.pathBudget = aiv('pathsPerFrame');
    // Apuntan a la altura actual del jugador: agachado tras los sacos estás a cubierto
    _target.set(p.x, p.y + (fallbackPlayer.eyeHeight ?? 1.6) * 0.9, p.z);
    const sight = CONFIG.enemies.ai.sightRange * this.sightMul;

    this.updateStatus(dt);
    this.updateAuras();
    this.updateRoles(dt);

    // Ráfagas (o avisos) ya en curso: para el tope de atacantes simultáneos
    let bursts = 0;
    for (const e of list) if (e.burstLeft > 0 || e.windupT > 0) bursts++;
    this.activeBursts = bursts;

    // Flow field: raíz = última posición del jugador vista por alguien del grupo
    if (this.nav && this.intel) this.nav.setGoal(this.intel.x, this.intel.z, this.time);

    const ctx = { m: this, player: fallbackPlayer, world, nav: this.nav, dt, px: p.x, pz: p.z, dist: 0, nx: 0, nz: 0 };

    // --- IA y movimiento deseado ---
    for (const e of list) {
      if (e.state === 'dropping') {
        if (e.flying) { e.state = 'active'; continue; }
        e.vel.y -= 20 * dt;
        e.position.addScaledVector(e.vel, dt);
        e.soldier.animate(dt, 0, false);
        // Aterriza sobre el suelo o sobre la rampa de una duna
        const landY = world.rampHeightAt(e.position.x, e.position.z);
        if (e.position.y <= landY) {
          e.position.y = landY;
          e.state = 'active';
          e.lastX = e.position.x;
          e.lastZ = e.position.z;
          this.onLand?.(e);
        }
        continue;
      }

      const tgt = targets ? (this.pickTarget(e, targets) ?? fallbackPlayer) : fallbackPlayer;
      const tp = tgt.position;
      ctx.player = tgt;
      this._player = tgt;
      _target.set(tp.x, tp.y + (tgt.eyeHeight ?? 1.6) * 0.9, tp.z);

      // Posición REAL del jugador (la IA la recibe sustituida por la creída tras perceive)
      const dx = tp.x - e.position.x;
      const dz = tp.z - e.position.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      ctx.px = tp.x; ctx.pz = tp.z;
      ctx.dist = dist; ctx.nx = dx / dist; ctx.nz = dz / dist;
      e.dist = dist; // distancia real: updateRoles, anti-atasco y revelado del infiltrado

      // Línea de visión (no cada frame, por rendimiento): obstáculos y visibilidad
      e.losTimer -= dt;
      if (e.losTimer <= 0) {
        e.losTimer = CONFIG.enemies.lineOfSightInterval;
        _eye.set(e.position.x, e.position.y + e.height * 0.8, e.position.z);
        e.hasLOS = dist <= sight && !world.segmentBlocked(_eye, _target);
      }

      // Qué sabe del jugador: reescribe ctx.px/pz/dist/nx/nz con la posición creída
      perceive(e, ctx, this.time);
      if (e.sidestepT > 0) e.sidestepT -= dt;

      e.faceX = null; e.faceZ = null;
      if (e.stunT > 0) {
        e.mx = 0; e.mz = 0; e.speedMul = 0;
        e.burstLeft = 0;
        if (e.cfg.ai === 'sniper') this.setLaser(e, 0);
      } else if (e.mode === 'search' && !e.hasLOS && usesSearch(e)) {
        search(e, ctx);
      } else {
        (AI[e.cfg.ai] ?? AI.assault)(e, ctx);
      }
      if (!e.alive) continue; // un kamikaze puede haber detonado

      // Girar hacia donde cree que está el jugador (o hacia su objetivo); el escudero gira despacio
      const fx = (e.faceX ?? ctx.px) - e.position.x, fz = (e.faceZ ?? ctx.pz) - e.position.z;
      const turn = e.stunT > 0 ? 0 : (e.cfg.turnRate ?? 8);
      e.yaw += angleDiff(e.yaw, Math.atan2(fx, fz)) * Math.min(1, turn * dt);
      e.root.rotation.y = e.yaw;

      // Movimiento con esquiva de obstáculos y subpasos anti-túnel (los drones vuelan por encima)
      const speed = e.speed * e.speedMul * (e.aura?.speedMul ?? 1);
      if (speed > 0) {
        const [mx, mz] = e.flying ? normalize(e.mx, e.mz) : steer(e, e.mx, e.mz, world, dt);
        const dx = mx * speed * dt;
        const dz = mz * speed * dt;
        if (e.flying) {
          e.position.x += dx;
          e.position.z += dz;
        } else {
          world.moveCircle(e.position, dx, dz, e.radius, e.position.y, e.height);
        }
      }
      if (e.flying) {
        const h = e.cfg.hover;
        const targetY = h.height + Math.sin(performance.now() * 0.002 + e.orbitA) * h.bob;
        e.position.y += (targetY - e.position.y) * Math.min(1, 3 * dt);
      }
    }

    // --- Separación entre enemigos (los drones solo entre sí) ---
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (a.flying !== b.flying) continue;
        const dx = b.position.x - a.position.x;
        const dz = b.position.z - a.position.z;
        const min = a.radius + b.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min || d2 < 1e-8) continue;
        const d = Math.sqrt(d2);
        const push = (min - d) / 2;
        const ux = dx / d, uz = dz / d;
        if (a.flying) {
          a.position.x -= ux * push; a.position.z -= uz * push;
          b.position.x += ux * push; b.position.z += uz * push;
        } else {
          world.moveCircle(a.position, -ux * push, -uz * push, a.radius, a.position.y, a.height);
          world.moveCircle(b.position, ux * push, uz * push, b.radius, b.position.y, b.height);
        }
      }
    }

    // --- Colisiones con el escenario, animación y contacto ---
    for (const e of list) {
      if (e.state !== 'active') continue;
      if (e.flying) {
        const lim = world.half - 1.5;
        e.position.x = Math.max(-lim, Math.min(lim, e.position.x));
        e.position.z = Math.max(-lim, Math.min(lim, e.position.z));
      } else {
        world.resolveCircle(e.position, e.radius, e.position.y, e.height);
        // Subir dunas/relieve: los pies siguen el terreno (suavizado para evitar saltos)
        const gy = world.rampHeightAt(e.position.x, e.position.z);
        e.position.y += (gy - e.position.y) * Math.min(1, 15 * dt);
      }

      // Velocidad real (para que la animación de caminar encaje)
      const moved = Math.hypot(e.position.x - e.lastX, e.position.z - e.lastZ) / Math.max(dt, 1e-4);
      e.moveSpeed += (moved - e.moveSpeed) * Math.min(1, 10 * dt);
      e.lastX = e.position.x;
      e.lastZ = e.position.z;

      // Anti-atasco: si lleva mucho rato sin avanzar y lejos de su objetivo, reaparece en
      // el borde (un enemigo encajado en el escenario impedía terminar la oleada)
      const wantsToMove = e.speedMul > 0.2 && e.dist > (e.cfg.ranged ? e.cfg.ranged.range : 2.5);
      e.stuckT = (wantsToMove && e.moveSpeed < 0.25 && !e.flying) ? (e.stuckT ?? 0) + dt : 0;
      if (e.stuckT > 10) {
        e.stuckT = 0;
        e.path = null;
        e.navPt = null;
        if (world.currentMap?.noArenaWalls) {
          world.resolveCircle(e.position, e.radius, 0, e.height);
        } else {
          const s = this.randomEdgePosition(world, targets ?? fallbackPlayer, e.type === 'boss');
          e.position.set(s.x, CONFIG.enemies.spawnDropHeight, s.z);
          e.vel.set(s.inX * 2.5, 1.5, s.inZ * 2.5);
          e.state = 'dropping';
        }
        continue;
      }

      e.flash -= dt;
      e.soldier.setFlash(e.flash > 0);
      e.soldier.animate(dt, e.moveSpeed, !e.cfg.ranged, { crouching: e.coverT > 0 });

      // Contacto cuerpo a cuerpo (los drones no)
      if (e.flying || e.meleeDamage <= 0 || e.stunT > 0) continue;
      if (targets) {
        for (const tgt of targets) {
          const tp = tgt.position;
          const dx = tp.x - e.position.x;
          const dz = tp.z - e.position.z;
          const d = Math.hypot(dx, dz);
          if (d < e.radius + (tgt.radius ?? CONFIG.player.radius) + 0.15 && tp.y < e.position.y + e.height && d > 0.001) {
            if (e.cfg.cloak) e.revealT = e.cfg.cloak.revealTime;
            this.onPlayerContact?.(e, dx / d, dz / d, tgt);
            break;
          }
        }
      } else {
        const dx = p.x - e.position.x;
        const dz = p.z - e.position.z;
        const d = Math.hypot(dx, dz);
        if (d < e.radius + fallbackPlayer.radius + 0.15 && p.y < e.position.y + e.height && d > 0.001) {
          if (e.cfg.cloak) e.revealT = e.cfg.cloak.revealTime;
          this.onPlayerContact?.(e, dx / d, dz / d, fallbackPlayer);
        }
      }
    }

    // --- Cadáveres (con colisión por subpasos para no atravesar muros) ---
    for (let i = this.corpses.length - 1; i >= 0; i--) {
      const c = this.corpses[i];
      c.vel.x *= Math.exp(-5 * dt);
      c.vel.z *= Math.exp(-5 * dt);
      world.moveCircle(c.position, c.vel.x * dt, c.vel.z * dt, c.radius, 0, 0.5);
      // Si murió en el aire (saltando el muro o un dron), cae hasta el suelo o la duna
      const gy = world.rampHeightAt(c.position.x, c.position.z);
      if (c.soldier.deathT < CONFIG.enemies.corpseTime && c.position.y > gy) {
        c.vel.y -= 20 * dt;
        c.position.y = Math.max(gy, c.position.y + c.vel.y * dt);
        if (c.position.y <= gy) c.vel.y = 0;
      } else if (c.position.y < gy) {
        c.position.y = gy; // arrastrado por el impacto hasta la ladera
      }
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

  /**
   * ¿Hay un aliado en la línea de tiro de `e` hacia (tx, tz)? Si es así, fija el
   * paso lateral (e.sidestepDir) hacia el lado contrario al aliado.
   */
  allyInLine(e, tx, tz) {
    const ex = e.position.x, ez = e.position.z;
    const dx = tx - ex, dz = tz - ez;
    const len2 = dx * dx + dz * dz;
    if (len2 < 1) return false;
    for (const o of this.list) {
      if (o === e || o.state !== 'active' || o.flying !== e.flying) continue;
      const ox = o.position.x - ex, oz = o.position.z - ez;
      const t = (ox * dx + oz * dz) / len2;
      if (t <= 0.05 || t >= 0.95) continue;
      const cx = ox - dx * t, cz = oz - dz * t; // vector perpendicular de la línea al aliado
      const rr = o.radius + 0.25;
      if (cx * cx + cz * cz < rr * rr) {
        // Perpendicular usada al hacer strafe: (-nz, nx); se mueve al lado contrario del aliado
        const side = cx * -dz + cz * dx;
        e.sidestepDir = side > 0 ? -1 : 1;
        return true;
      }
    }
    return false;
  }

  /**
   * Disparo a distancia en ráfagas, con:
   *  · tiempo de reacción tras verte (e.reactNeeded) y precisión que mejora con la visión continua,
   *  · aviso previo a la ráfaga (windup + onTelegraph),
   *  · tope de ráfagas simultáneas (maxAttackers),
   *  · paso lateral si un aliado tapa el tiro,
   *  · fuego de supresión hacia tu última posición conocida (allowSuppress).
   * `dist` es la distancia a la posición creída del jugador.
   */
  updateShooting(e, dt, dist, allowSuppress = true) {
    const r = e.cfg.ranged;
    if (!r) return;
    e.fireTimer -= dt;

    // Aviso en curso: al terminar empieza la ráfaga
    if (e.windupT > 0) {
      e.windupT -= dt;
      if (e.windupT <= 0) {
        e.soldier.setTelegraph?.(false);
        e.burstLeft = r.burst;
        e.burstTimer = 0;
      }
      return;
    }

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
    if (e.fireTimer > 0) return;

    const ai = CONFIG.enemies.ai;
    let suppress = false;
    if (e.hasLOS) {
      if (e.visT < e.reactNeeded || dist > r.range) return; // aún reacciona
      const facing = Math.abs(angleDiff(e.yaw, Math.atan2(_target.x - e.position.x, _target.z - e.position.z))) < 0.3;
      if (!facing) return;
      if (this.allyInLine(e, _target.x, _target.z)) {
        e.sidestepT = 0.8;
        e.fireTimer = 0.25;
        return;
      }
    } else {
      // Sin visión: fuego de supresión hacia donde te vio por última vez (si aún es reciente)
      const ls = e.lastSeen;
      if (!allowSuppress || !aiv('suppress') || !ls || this.time - ls.t > aiv('suppressTime') || dist > r.range) return;
      if (Math.abs(angleDiff(e.yaw, Math.atan2(ls.x - e.position.x, ls.z - e.position.z))) > 0.3) return;
      _eye.set(e.position.x, e.position.y + e.height * 0.8, e.position.z);
      _sup.set(ls.x, 1.1, ls.z);
      if (this._world.segmentBlocked(_eye, _sup)) return; // dispararía contra un muro
      suppress = true;
    }

    // Tope de atacantes simultáneos: el resto presiona sin disparar
    if (this.activeBursts >= aiv('maxAttackers')) {
      e.fireTimer = 0.3 + Math.random() * 0.4;
      return;
    }
    this.activeBursts++;
    e.fireTimer = r.fireInterval * (0.8 + Math.random() * 0.4) * (suppress ? 1.5 : 1);
    const tel = r.telegraph ?? aiv('telegraphTime');
    if (tel > 0) {
      e.windupT = tel;
      e.soldier.setTelegraph?.(true); // opcional: brillo/parpadeo del arma en el modelo
      this.onTelegraph?.(e, suppress ? 'suppress' : 'burst'); // opcional: sonido de aviso
    } else {
      e.burstLeft = r.burst;
      e.burstTimer = 0;
    }
  }

  /**
   * Dispara con puntería predictiva: apunta a donde estará el jugador cuando
   * llegue la bala. La predicción (r.lead, 0..1, por defecto 0.7) se escala por la
   * oleada (e.leadScale) y el spread baja con los segundos de visión continua.
   * Sin visión dispara hacia su última posición conocida, con peor puntería.
   */
  shoot(e, r) {
    const ai = CONFIG.enemies.ai;
    e.soldier.muzzle.getWorldPosition(_origin);
    _eye.set(e.position.x, e.position.y + e.height * 0.8, e.position.z);
    if (this.nav?.world?.segmentBlocked(_eye, _origin)) return;
    let spreadMul;
    if (!e.hasLOS && e.lastSeen) {
      // A ciegas: supresión sobre la última posición conocida
      _aim.set(e.lastSeen.x, _target.y, e.lastSeen.z);
      spreadMul = aiv('suppressSpreadMul');
    } else {
      const flight = Math.min(0.6, _origin.distanceTo(_target) / r.bulletSpeed) * (r.lead ?? 0.7) * e.leadScale;
      const v = this._player?.velocity;
      _aim.set(
        _target.x + (v ? v.x * flight : 0),
        _target.y,
        _target.z + (v ? v.z * flight : 0),
      );
      // El francotirador ya apunta con láser: sin penalización de precisión
      const k = e.cfg.sniper ? 1 : Math.min(1, e.visT / aiv('focusTime'));
      spreadMul = aiv('spreadStartMul') + (1 - aiv('spreadStartMul')) * k;
    }
    _dir.subVectors(_aim, _origin).normalize();
    // Precisión limitada
    const spread = r.spread * spreadMul;
    _dir.x += (Math.random() - 0.5) * 2 * spread;
    _dir.y += (Math.random() - 0.5) * 2 * spread * 0.6;
    _dir.z += (Math.random() - 0.5) * 2 * spread;
    _dir.normalize();
    e.soldier.fire();
    if (e.cfg.cloak) e.revealT = e.cfg.cloak.revealTime;
    const dmg = Math.round(r.damage * e.damageScale * (e.aura?.damageMul ?? 1));
    this.onShoot?.(_origin, _dir, r.bulletSpeed, dmg, r.style ?? 'normal', e);
  }

  /** Aplica impulso radial de explosión a enemigos vivos y cadáveres cercanos. */
  applyExplosionImpulse(pos, radius, strength = 12, world = null) {
    for (const e of this.list) {
      if (!e.alive || e.flying) continue;
      const dx = e.position.x - pos.x;
      const dz = e.position.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d >= radius || d < 1e-4) continue;
      const k = (1 - d / radius) * strength * 0.14;
      if (world) world.moveCircle(e.position, (dx / d) * k, (dz / d) * k, e.radius, 0, e.height);
    }
    for (const c of this.corpses) {
      const dx = c.position.x - pos.x;
      const dz = c.position.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d >= radius || d < 1e-4) continue;
      const k = (1 - d / radius) * strength;
      c.vel.x += (dx / d) * k;
      c.vel.z += (dz / d) * k;
      c.vel.y += k * 0.35;
    }
  }

  clear() {
    for (const e of this.list) { e.alive = false; this.releaseLaser(e); this.releaseSoldier(e.soldier); }
    for (const c of this.corpses) this.releaseSoldier(c.soldier);
    this.list.length = 0;
    this.corpses.length = 0;
    this.byNetId.clear();
    this.intel = null;
  }
}

function normalize(x, z) {
  const l = Math.hypot(x, z);
  return l > 1e-4 ? [x / l, z / l] : [0, 0];
}

// =============================================================
//  Gestor de oleadas
//  Estados: 'intermission' → 'spawning' → 'fighting' → 'intermission'...
// =============================================================
const emptyMods = () => ({ extraEnemies: 0, countMul: 1, speedMul: 1, damageMul: 1, healthMul: 1, labels: [] });

export class WaveManager {
  constructor(enemies, world, player) {
    this.enemies = enemies;
    this.world = world;
    this.player = player;
    this.onWaveStart = null;    // (wave) => void
    this.onWaveCleared = null;  // (wave) => void
    // Modificadores permanentes de la partida (maldiciones): () => { healthMul, damageMul, speedMul, countMul }
    this.getPersistentModifiers = null;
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
    this.coopScale = null; // null en solitario; objeto de escalado en cooperativo
    this.getTargets = null; // opcional: () => Array de objetivos vivos en coop
    this.nextModifiers = emptyMods();
    this.activeModifiers = emptyMods();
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
    this.nextModifiers = emptyMods();
    const pm = this.getPersistentModifiers?.();
    if (pm) {
      const a = this.activeModifiers;
      a.healthMul *= pm.healthMul ?? 1;
      a.damageMul *= pm.damageMul ?? 1;
      a.speedMul *= pm.speedMul ?? 1;
      a.countMul *= pm.countMul ?? 1;
    }
    if (this.coopScale) {
      const a = this.activeModifiers;
      a.healthMul *= this.coopScale.healthMul ?? 1;
      a.bossHealthMul = (a.bossHealthMul ?? 1) * (this.coopScale.bossHealthMul ?? 1);
      a.damageMul *= this.coopScale.damageMul ?? 1;
      a.speedMul *= this.coopScale.speedMul ?? 1;
      a.countMul *= this.coopScale.countMul ?? 1;
    }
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

  /** Elige un tipo por sorteo ponderado; los pesos dependen de la oleada, del mapa y de los topes. */
  pickType(wave = this.wave) {
    wave = Math.max(1, wave);
    const mix = this.world?.currentMap?.enemyMix ?? null;
    const entries = [];
    let total = 0;
    for (const [key, c] of Object.entries(CONFIG.waves.composition)) {
      if (wave < c.fromWave) continue;
      const cap = CONFIG.enemies.types[key]?.maxAlive;
      if (cap && this.enemies.countOf(key) >= cap) continue;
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

      case 'spawning': {
        this.spawnTimer -= dt;
        const maxAlive = this.coopScale?.maxAlive ?? CONFIG.waves.maxAlive;
        if (this.spawnTimer <= 0 && this.enemies.count < maxAlive) {
          const isBoss = this.bossPending && this.toSpawn <= 1;
          const targets = this.getTargets?.() ?? this.player;
          const s = this.enemies.randomEdgePosition(this.world, targets, isBoss);
          const type = isBoss ? 'boss' : this.pickType();
          if (type === 'boss') this.bossPending = false;
          this.enemies.spawn(type, s.x, s.z, this.wave, s.inX, s.inZ, this.activeModifiers);
          this.toSpawn--;
          this.spawnTimer = this.spawnInterval;
          if (this.toSpawn <= 0) this.state = 'fighting';
        }
        break;
      }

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