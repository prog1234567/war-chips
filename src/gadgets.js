// =============================================================
//  GadgetSystem: equipamiento táctico con tecla propia y cooldown.
//   - Granadas (frag / humo / aturdidora): se lanzan en arco y rebotan.
//   - Botiquín desplegable: cura mientras estás dentro de su radio.
//   - Escudo desplegable: bloquea balas y visión enemigas (tus balas pasan).
//   - Torreta portátil: dispara sola al enemigo visible más cercano.
//   - Mina de proximidad.
//  Los daños y curas los aplica main.js mediante callbacks. Balance en
//  src/config/gadgets.js.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { getGlowTexture } from './effects.js';

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _dir = new THREE.Vector3();

const MAT = {
  grenade: {
    frag: new THREE.MeshStandardMaterial({ color: 0x3d4427, roughness: 0.6, metalness: 0.4 }),
    smoke: new THREE.MeshStandardMaterial({ color: 0x8a8a86, roughness: 0.5, metalness: 0.5 }),
    stun: new THREE.MeshStandardMaterial({ color: 0x2a4a8a, roughness: 0.4, metalness: 0.6, emissive: 0x102040 }),
  },
  metal: new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.6, metalness: 0.7 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x1c1e20, roughness: 0.7, metalness: 0.5 }),
  white: new THREE.MeshStandardMaterial({ color: 0xe8e4da, roughness: 0.6 }),
  red: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.2, 0.2), toneMapped: false }),
  green: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.6, 0.6), toneMapped: false }),
  cyan: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.2, 3), toneMapped: false }),
};
const GEO = {
  grenade: new THREE.SphereGeometry(0.075, 10, 8),
  ring: new THREE.RingGeometry(0.92, 1, 48).rotateX(-Math.PI / 2),
  mine: new THREE.CylinderGeometry(0.22, 0.26, 0.07, 14),
  mineLight: new THREE.SphereGeometry(0.035, 8, 6),
};

const SHARED_MATS = new Set([MAT.metal, MAT.dark, MAT.white, MAT.red, MAT.green, MAT.cyan, ...Object.values(MAT.grenade)]);
const SHARED_GEOS = new Set(Object.values(GEO));

const keyLabel = (code) => (code.startsWith('Key') ? code.slice(3) : code.startsWith('Digit') ? code.slice(5) : code);

export class GadgetSystem {
  constructor({ scene, world, effects, enemies }) {
    this.scene = scene;
    this.world = world;
    this.effects = effects;
    this.enemies = enemies;
    this.stats = {};          // perks.stats (gadgetCooldownMul)
    // Callbacks que conecta main.js
    this.onExplode = null;    // (pos, radius, damage, selfDamage) => void
    this.onStun = null;       // (pos, cfg) => void
    this.onSmoke = null;      // (pos) => void
    this.onHeal = null;       // (amount) => void
    this.onTurretShot = null; // (from, enemy, damage) => void
    this.onUse = null;        // (id, cfg) => void
    this.onDeny = null;       // (id, reason) => void
    this.onBounce = null;     // (pos) => void   (granada rebota)
    this.thrown = [];
    this.deployed = [];
    this.smokes = [];
    this.cd = {};
    this.time = 0;
    this.smokeMat = new THREE.SpriteMaterial({
      map: getGlowTexture(), color: 0xb4b2aa, transparent: true, depthWrite: false, opacity: 0.6, fog: true,
    });
    this.reset();
  }

  reset() {
    this.clear();
    for (const id of Object.keys(CONFIG.gadgets.types)) this.cd[id] = 0;
  }

  /** Recarga todos los gadgets (premio). */
  refillAll() {
    for (const id of Object.keys(this.cd)) this.cd[id] = 0;
  }

  cooldownOf(cfg) {
    return cfg.cooldown * (this.stats.gadgetCooldownMul ?? 1);
  }

  activeCount(id) {
    return this.deployed.filter((d) => d.id === id).length;
  }

  // =============================================================
  //  Uso
  // =============================================================
  use(id, player) {
    const cfg = CONFIG.gadgets.types[id];
    if (!cfg) return false;
    if (this.cd[id] > 0) { this.onDeny?.(id, `${cfg.short}: ${Math.ceil(this.cd[id])} s`); return false; }
    if (cfg.maxActive && this.activeCount(id) >= cfg.maxActive) {
      if (cfg.kind !== 'mine') { this.onDeny?.(id, `${cfg.short}: ya hay uno desplegado`); return false; }
      this.removeDeployed(this.deployed.find((d) => d.id === id)); // la mina más antigua se retira
    }
    let ok = false;
    if (cfg.kind === 'grenade') ok = this.throwGrenade(id, cfg, player);
    else ok = this.deploy(id, cfg, player);
    if (!ok) return false;
    this.cd[id] = this.cooldownOf(cfg);
    this.onUse?.(id, cfg);
    return true;
  }

  throwGrenade(id, cfg, player) {
    const cam = player.camera;
    cam.getWorldDirection(_dir);
    const mesh = new THREE.Mesh(GEO.grenade, MAT.grenade[cfg.effect] ?? MAT.grenade.frag);
    mesh.castShadow = true;
    mesh.position.copy(cam.position).addScaledVector(_dir, 0.5);
    mesh.position.y -= 0.15;
    const g = CONFIG.gadgets;
    const vel = _dir.clone().multiplyScalar(g.throwSpeed);
    vel.y += g.throwUp;
    vel.x += player.velocity.x * 0.4;
    vel.z += player.velocity.z * 0.4;
    this.scene.add(mesh);
    this.thrown.push({ id, cfg, mesh, vel, fuse: cfg.fuse });
    return true;
  }

  /** Punto delante del jugador en el suelo; null si está dentro de algo. */
  deployPoint(player) {
    const d = CONFIG.gadgets.deployDistance;
    const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
    const x = player.position.x + fx * d, z = player.position.z + fz * d;
    _v.set(x, 0.5, z);
    if (this.world.pointBlocked(_v)) return null;
    const lim = this.world.half - 0.6;
    if (Math.abs(x) > lim || Math.abs(z) > lim) return null;
    return { x, z, y: this.world.groundHeightAt(_v, 0.3, player.position.y + 0.3) };
  }

  deploy(id, cfg, player) {
    // La mina se deja a los pies; el resto, delante
    const pt = cfg.kind === 'mine'
      ? { x: player.position.x, z: player.position.z, y: player.onGround ? player.position.y : 0 }
      : this.deployPoint(player);
    if (!pt) { this.onDeny?.(id, `${cfg.short}: no hay sitio`); return false; }
    const group = new THREE.Group();
    group.position.set(pt.x, pt.y, pt.z);
    group.rotation.y = player.yaw;
    const d = { id, cfg, group, kind: cfg.kind, t: 0, life: cfg.duration ?? cfg.life ?? 30 };
    switch (cfg.kind) {
      case 'medkit': this.buildMedkit(d); break;
      case 'barrier': this.buildBarrier(d); break;
      case 'turret': this.buildTurret(d); break;
      case 'mine': this.buildMine(d); break;
    }
    this.scene.add(group);
    this.deployed.push(d);
    this.effects.landDust(group.position, 0.4);
    return true;
  }

  // ---------- Modelos de los desplegables ----------
  buildMedkit(d) {
    const g = d.group;
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.3, 0.4), MAT.white);
    box.position.y = 0.15;
    box.castShadow = true;
    const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.02), MAT.red);
    c1.position.set(0, 0.17, 0.205);
    const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.2, 0.02), MAT.red);
    c2.position.set(0, 0.17, 0.205);
    const ring = new THREE.Mesh(GEO.ring, new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.4, 2.6, 0.6), toneMapped: false, transparent: true, opacity: 0.5,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    ring.scale.setScalar(d.cfg.radius);
    ring.position.y = 0.04;
    ring.userData.noSSAO = true;
    g.add(box, c1, c2, ring);
    d.ring = ring;
  }

  buildBarrier(d) {
    const { width, height } = d.cfg;
    const g = d.group;
    const panel = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.08), new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.2, 0.9, 1.4), toneMapped: false, transparent: true, opacity: 0.28,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    panel.position.y = height / 2;
    panel.userData.noSSAO = true;
    const frameTop = new THREE.Mesh(new THREE.BoxGeometry(width, 0.05, 0.1), MAT.cyan);
    frameTop.position.y = height;
    const base = new THREE.Mesh(new THREE.BoxGeometry(width, 0.12, 0.3), MAT.metal);
    base.position.y = 0.06;
    base.castShadow = true;
    g.add(panel, frameTop, base);
    d.panel = panel;
    // Colisionador: bloquea balas, visión y movimiento enemigo; tus balas lo atraviesan
    const p = g.position;
    d.collider = this.world.addCollider(p.x, p.y, p.z, width, height, 0.3, g.rotation.y, 'metal');
    const i = this.world.solidMeshes.indexOf(d.collider.mesh);
    if (i >= 0) this.world.solidMeshes.splice(i, 1);
  }

  buildTurret(d) {
    const g = d.group;
    for (let i = 0; i < 3; i++) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.7, 0.05), MAT.dark);
      const a = (i / 3) * Math.PI * 2;
      leg.position.set(Math.cos(a) * 0.22, 0.32, Math.sin(a) * 0.22);
      leg.rotation.set(Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35);
      g.add(leg);
    }
    const head = new THREE.Group();
    head.position.y = 0.72;
    g.add(head);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.24, 0.42), MAT.metal);
    body.castShadow = true;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.45, 8).rotateX(Math.PI / 2), MAT.dark);
    barrel.position.set(0, 0.02, -0.4);
    const eye = new THREE.Mesh(GEO.mineLight, MAT.cyan);
    eye.position.set(0.1, 0.08, -0.22);
    head.add(body, barrel, eye);
    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, 0.02, -0.65);
    head.add(muzzle);
    d.head = head;
    d.muzzle = muzzle;
    d.target = null;
    d.scanT = 0;
    d.fireT = 0;
    d.headYaw = 0;
  }

  buildMine(d) {
    const g = d.group;
    const disc = new THREE.Mesh(GEO.mine, MAT.dark);
    disc.position.y = 0.035;
    const light = new THREE.Mesh(GEO.mineLight, MAT.green);
    light.position.y = 0.09;
    g.add(disc, light);
    d.light = light;
    d.armT = d.cfg.armTime;
  }

  removeDeployed(d) {
    if (!d) return;
    this.scene.remove(d.group);
    if (d.collider) this.world.removeCollider(d.collider);
    // Libera lo creado para este desplegable (los materiales y geometrías compartidos se quedan)
    d.group.traverse((o) => {
      if (!o.isMesh) return;
      if (!SHARED_GEOS.has(o.geometry)) o.geometry.dispose();
      if (!SHARED_MATS.has(o.material)) o.material.dispose();
    });
    const i = this.deployed.indexOf(d);
    if (i >= 0) this.deployed.splice(i, 1);
  }

  // =============================================================
  //  Actualización
  // =============================================================
  /**
   * @param {boolean} canAct teclas activas (no en el casino ni en menús)
   * @param {boolean} frozen física detenida (tragaperras / elección de mejora)
   */
  update(dt, input, player, canAct, frozen) {
    if (canAct) {
      for (const [id, cfg] of Object.entries(CONFIG.gadgets.types)) {
        if (input.consumePress(cfg.key)) this.use(id, player);
      }
    }
    if (frozen) return;
    this.time += dt;
    for (const id of Object.keys(this.cd)) if (this.cd[id] > 0) this.cd[id] = Math.max(0, this.cd[id] - dt);
    this.updateThrown(dt);
    this.updateDeployed(dt, player);
    this.updateSmokes(dt);
  }

  updateThrown(dt) {
    const w = this.world;
    for (let i = this.thrown.length - 1; i >= 0; i--) {
      const g = this.thrown[i];
      g.fuse -= dt;
      const steps = Math.max(1, Math.ceil((g.vel.length() * dt) / 0.2));
      const sdt = dt / steps;
      const p = g.mesh.position;
      for (let s = 0; s < steps; s++) {
        g.vel.y -= 20 * sdt;
        // Ejes por separado para rebotar en la cara correcta
        _v.copy(p); _v.x += g.vel.x * sdt;
        if (w.pointBlocked(_v)) g.vel.x *= -g.cfg.bounce; else p.x = _v.x;
        _v.copy(p); _v.z += g.vel.z * sdt;
        if (w.pointBlocked(_v)) g.vel.z *= -g.cfg.bounce; else p.z = _v.z;
        _v.copy(p); _v.y += g.vel.y * sdt;
        if (_v.y < 0.075 || w.pointBlocked(_v)) {
          if (Math.abs(g.vel.y) > 1.5) this.onBounce?.(p);
          g.vel.y = -g.vel.y * g.cfg.bounce;
          g.vel.x *= 0.7; g.vel.z *= 0.7;
          if (_v.y < 0.075) p.y = 0.075;
        } else {
          p.y = _v.y;
        }
      }
      g.mesh.rotation.x += dt * 8;
      g.mesh.rotation.z += dt * 5;
      if (g.cfg.effect === 'stun' && Math.random() < dt * 10) this.effects.confetti(p, 0x60a0ff, 1);
      if (g.fuse <= 0) {
        this.detonate(g);
        this.scene.remove(g.mesh);
        this.thrown.splice(i, 1);
      }
    }
  }

  detonate(g) {
    const pos = g.mesh.position.clone();
    const cfg = g.cfg;
    if (cfg.effect === 'frag') {
      this.onExplode?.(pos, cfg.radius, cfg.damage, cfg.selfDamage ?? 0);
    } else if (cfg.effect === 'stun') {
      this.onStun?.(pos, cfg);
    } else if (cfg.effect === 'smoke') {
      this.spawnSmoke(pos, cfg);
      this.onSmoke?.(pos);
    }
  }

  spawnSmoke(pos, cfg) {
    const zone = { pos: new THREE.Vector3(pos.x, 1.2, pos.z), radius: cfg.radius, t: cfg.duration, total: cfg.duration, sprites: [] };
    for (let i = 0; i < 14; i++) {
      const s = new THREE.Sprite(this.smokeMat.clone());
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * cfg.radius * 0.7;
      s.position.set(pos.x + Math.cos(a) * r, 0.6 + Math.random() * 2.2, pos.z + Math.sin(a) * r);
      s.userData.size = 3 + Math.random() * 2.5;
      s.userData.drift = new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.05 + Math.random() * 0.1, (Math.random() - 0.5) * 0.3);
      s.scale.setScalar(0.5);
      s.material.rotation = Math.random() * Math.PI;
      s.userData.noSSAO = true;
      this.scene.add(s);
      zone.sprites.push(s);
    }
    this.smokes.push(zone);
    this.enemies.smokeZones.push(zone);
  }

  updateSmokes(dt) {
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const z = this.smokes[i];
      z.t -= dt;
      const age = z.total - z.t;
      const grow = Math.min(1, age / 0.8);
      const fade = Math.min(1, Math.max(0, z.t) / 2);
      for (const s of z.sprites) {
        s.position.addScaledVector(s.userData.drift, dt);
        s.scale.setScalar(s.userData.size * (0.3 + grow * 0.7));
        s.material.opacity = 0.62 * fade;
        s.material.rotation += dt * 0.1;
      }
      if (z.t <= 0) this.removeSmoke(i);
    }
  }

  removeSmoke(i) {
    const z = this.smokes[i];
    for (const s of z.sprites) { this.scene.remove(s); s.material.dispose(); }
    this.smokes.splice(i, 1);
    const j = this.enemies.smokeZones.indexOf(z);
    if (j >= 0) this.enemies.smokeZones.splice(j, 1);
  }

  updateDeployed(dt, player) {
    for (let i = this.deployed.length - 1; i >= 0; i--) {
      const d = this.deployed[i];
      d.t += dt;
      d.life -= dt;
      const fading = d.life < 1.5;
      switch (d.kind) {
        case 'medkit': {
          const dx = player.position.x - d.group.position.x, dz = player.position.z - d.group.position.z;
          const inside = Math.hypot(dx, dz) < d.cfg.radius;
          if (inside) this.onHeal?.(d.cfg.healPerSecond * dt);
          d.ring.material.opacity = (inside ? 0.75 : 0.4) * (0.7 + Math.sin(d.t * 6) * 0.3) * (fading ? d.life / 1.5 : 1);
          d.ring.rotation.y += dt * 0.6;
          if (Math.random() < dt * (inside ? 14 : 4)) {
            _v.set(d.group.position.x + (Math.random() - 0.5) * d.cfg.radius, 0.2, d.group.position.z + (Math.random() - 0.5) * d.cfg.radius);
            this.effects.confetti(_v, 0x60ff80, 1);
          }
          break;
        }
        case 'barrier':
          d.panel.material.opacity = (0.22 + Math.sin(d.t * 5) * 0.06) * (fading ? Math.max(0, d.life / 1.5) : 1) * (fading && Math.sin(d.t * 40) > 0 ? 0.4 : 1);
          break;
        case 'turret':
          this.updateTurret(d, dt);
          break;
        case 'mine':
          this.updateMine(d, dt);
          break;
      }
      if (d.life <= 0 && this.deployed.includes(d)) this.removeDeployed(d);
    }
  }

  updateTurret(d, dt) {
    const cfg = d.cfg;
    d.head.getWorldPosition(_v);
    d.scanT -= dt;
    if (d.scanT <= 0 || (d.target && !d.target.alive)) {
      d.scanT = 0.2;
      d.target = null;
      let best = cfg.range;
      for (const e of this.enemies.list) {
        if (!e.alive || e.state !== 'active') continue;
        _v2.set(e.position.x, e.position.y + e.height * 0.6, e.position.z);
        const dist = _v.distanceTo(_v2);
        if (dist > best) continue;
        if (this.world.segmentBlocked(_v, _v2)) continue;
        best = dist;
        d.target = e;
      }
    }
    const t = d.target;
    if (!t) {
      d.head.rotation.y += dt * 0.8; // barrido
      return;
    }
    // Apuntar (en el espacio local del grupo)
    const wantYaw = Math.atan2(-(t.position.x - d.group.position.x), -(t.position.z - d.group.position.z)) - d.group.rotation.y;
    let diff = wantYaw - d.head.rotation.y;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    d.head.rotation.y += diff * Math.min(1, cfg.turnSpeed * dt);
    d.fireT -= dt;
    if (Math.abs(diff) < 0.15 && d.fireT <= 0) {
      d.fireT = 1 / cfg.fireRate;
      d.muzzle.getWorldPosition(_v2);
      this.onTurretShot?.(_v2, t, cfg.damage);
    }
  }

  updateMine(d, dt) {
    const cfg = d.cfg;
    if (d.armT > 0) {
      d.armT -= dt;
      d.light.material = MAT.green;
      d.light.visible = Math.sin(d.t * 20) > 0;
      return;
    }
    d.light.material = MAT.red;
    d.light.visible = Math.sin(d.t * 6) > -0.3;
    const p = d.group.position;
    for (const e of this.enemies.list) {
      if (!e.alive || e.flying || e.state !== 'active') continue;
      if (Math.hypot(e.position.x - p.x, e.position.z - p.z) < cfg.triggerRadius + e.radius) {
        _v.set(p.x, p.y + 0.3, p.z);
        this.removeDeployed(d);
        this.onExplode?.(_v.clone(), cfg.radius, cfg.damage, 0.3);
        return;
      }
    }
  }

  /** Estado para el HUD. */
  hudList() {
    return Object.entries(CONFIG.gadgets.types).map(([id, cfg]) => ({
      id,
      icon: cfg.icon,
      short: cfg.short,
      key: keyLabel(cfg.key),
      ratio: this.cd[id] > 0 ? 1 - this.cd[id] / this.cooldownOf(cfg) : 1,
      cd: this.cd[id],
      active: cfg.maxActive ? this.activeCount(id) : 0,
    }));
  }

  clear() {
    for (const g of this.thrown) this.scene.remove(g.mesh);
    this.thrown.length = 0;
    for (const d of [...this.deployed]) this.removeDeployed(d);
    this.deployed.length = 0;
    for (let i = this.smokes.length - 1; i >= 0; i--) this.removeSmoke(i);
    this.enemies.smokeZones.length = 0;
  }
}
