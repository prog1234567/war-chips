// =============================================================
//  Projectiles: balas enemigas visibles (trazadoras) que viajan por
//  el mundo y se pueden esquivar.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from './config.js';

const MAX_BULLETS = 160;

export class EnemyBullets {
  constructor(scene) {
    this.scene = scene;
    this.active = [];
    this.pool = [];
    this.onHitPlayer = null; // (damage, dir) => void
    this.onImpact = null;    // (position) => void

    // La geometría va de z=-0.7 a z=0: la punta está en la posición de la bala
    this.geometry = new THREE.BoxGeometry(0.035, 0.035, 0.7).translate(0, 0, -0.35);
    // Color HDR (>1) sin tone mapping: es de lo poco que activa el bloom
    this.material = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 2.2, 0.8), toneMapped: false });
    // Estilos por tipo de tirador (francotirador: rojo y más largo; dron: cian)
    this.styles = {
      normal: { material: this.material, scale: 1 },
      sniper: { material: new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 0.6, 0.4), toneMapped: false }), scale: 2.2 },
      drone: { material: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 2.6, 4), toneMapped: false }), scale: 0.8 },
    };
    this._look = new THREE.Vector3();
    this._prev = new THREE.Vector3();
    this._hitPt = new THREE.Vector3();
    this.debugTrails = []; // últimas trayectorias para F4
  }

  fire(origin, dir, speed, damage, style = 'normal') {
    // Tope de seguridad: si hay demasiadas en vuelo se descarta la más antigua
    if (this.active.length >= MAX_BULLETS) this.remove(0);
    const b = this.pool.pop() || { mesh: new THREE.Mesh(this.geometry, this.material), vel: new THREE.Vector3() };
    const st = this.styles[style] ?? this.styles.normal;
    b.mesh.material = st.material;
    b.mesh.scale.set(st.scale, st.scale, st.scale);
    b.mesh.position.copy(origin);
    b.mesh.lookAt(this._look.copy(origin).add(dir));
    this.scene.add(b.mesh);
    b.vel.copy(dir).multiplyScalar(speed);
    b.damage = damage;
    b.life = CONFIG.enemyBullets.life;
    this.active.push(b);
  }

  update(dt, playerOrTargets, world, visualOnly = false) {
    const targets = Array.isArray(playerOrTargets) ? playerOrTargets : [playerOrTargets];
    const pc = CONFIG.player;
    const hitR = pc.radius + CONFIG.enemyBullets.hitRadius;
    const hitR2 = hitR * hitR;

    for (let i = this.active.length - 1; i >= 0; i--) {
      const b = this.active[i];
      b.life -= dt;
      if (b.life <= 0) { this.remove(i); continue; }

      const pos = b.mesh.position;
      this._prev.copy(pos);
      const nextPos = this._hitPt.copy(pos).addScaledVector(b.vel, dt);

      // Intersección exacta de segmento contra todos los muros, puertas, vehículos y terreno
      const worldHit = world.segmentHit(this._prev, nextPos, this._hitPt);
      const maxT = worldHit ? worldHit.t : 1.0;

      // Comprobar impacto contra jugadores a lo largo del segmento [0..maxT]
      let hitPlayer = false;
      if (!visualOnly) {
        const stepLen = b.vel.length() * dt * maxT;
        const steps = Math.max(1, Math.ceil(stepLen / 0.25));
        for (let s = 1; s <= steps && !hitPlayer; s++) {
          const t = (s / steps) * maxT;
          const sx = this._prev.x + b.vel.x * dt * t;
          const sy = this._prev.y + b.vel.y * dt * t;
          const sz = this._prev.z + b.vel.z * dt * t;
          for (const tgt of targets) {
            const p = tgt.position;
            const py = Math.max(p.y + 0.1, Math.min(sy, p.y + (tgt.bodyHeight ?? pc.bodyHeight)));
            const dx = sx - p.x, dy = sy - py, dz = sz - p.z;
            if (dx * dx + dy * dy + dz * dz < hitR2) {
              this.onHitPlayer?.(b.damage, b.vel, tgt);
              hitPlayer = true;
              break;
            }
          }
        }
      }

      if (hitPlayer) {
        this._recordTrail(this._prev, pos);
        this.remove(i);
      } else if (worldHit) {
        this._recordTrail(this._prev, this._hitPt);
        this.onImpact?.(this._hitPt, worldHit.surface);
        this.remove(i);
      } else {
        pos.addScaledVector(b.vel, dt);
        this._recordTrail(this._prev, pos);
      }
    }
  }

  _recordTrail(a, b) {
    if (this.debugTrails.length >= 24) this.debugTrails.shift();
    this.debugTrails.push({ ax: a.x, ay: a.y, az: a.z, bx: b.x, by: b.y, bz: b.z });
  }

  remove(i) {
    const b = this.active[i];
    this.active.splice(i, 1);
    this.scene.remove(b.mesh);
    this.pool.push(b);
  }

  clear() {
    for (let i = this.active.length - 1; i >= 0; i--) this.remove(i);
  }
}

// =============================================================
//  Granadas del jugador: trayectoria parabólica, explotan al tocar
//  el escenario o al pasar junto a un enemigo.
// =============================================================
export class Grenades {
  constructor(scene) {
    this.scene = scene;
    this.active = [];
    this.pool = [];
    this.onExplode = null; // (position, inst) => void
    this.geometry = new THREE.SphereGeometry(0.07, 10, 8);
    this.material = new THREE.MeshStandardMaterial({ color: 0x3d4427, roughness: 0.6, metalness: 0.4 });
  }

  launch(origin, dir, inst) {
    const p = inst.def.projectile;
    const mesh = this.pool.pop() || new THREE.Mesh(this.geometry, this.material);
    mesh.position.copy(origin);
    this.scene.add(mesh);
    const vel = dir.clone().multiplyScalar(p.speed);
    vel.y += 2; // pequeño arco hacia arriba
    this.active.push({ mesh, vel, inst, life: 5 });
  }

  update(dt, world, enemies) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const g = this.active[i];
      g.life -= dt;
      g.vel.y -= g.inst.def.projectile.gravity * dt;
      const pos = g.mesh.position;
      const prev = pos.clone();
      const next = pos.clone().addScaledVector(g.vel, dt);
      let boom = g.life <= 0;
      const hit = world.segmentHit(prev, next, pos);
      if (hit) boom = true;
      else pos.copy(next);
      if (!boom) {
        for (const e of enemies.list) {
          const dx = pos.x - e.position.x, dz = pos.z - e.position.z;
          if (dx * dx + dz * dz < (e.radius + 0.25) ** 2 &&
              pos.y > e.position.y - 0.2 && pos.y < e.position.y + e.height + 0.2) { boom = true; break; }
        }
      }
      g.mesh.rotation.x += dt * 12;
      if (boom) {
        this.onExplode?.(pos.clone(), g.inst);
        this.active.splice(i, 1);
        this.scene.remove(g.mesh);
        this.pool.push(g.mesh);
      }
    }
  }

  clear() {
    for (const g of this.active) { this.scene.remove(g.mesh); this.pool.push(g.mesh); }
    this.active.length = 0;
  }
}

// =============================================================
//  Granadas enemigas (granadero): vuelan en arco hasta un punto,
//  muestran un anillo rojo de aviso en el suelo y explotan.
// =============================================================
export class EnemyGrenades {
  constructor(scene) {
    this.scene = scene;
    this.active = [];
    this.onExplode = null; // (position, cfg) => void
    this.geometry = new THREE.SphereGeometry(0.09, 10, 8);
    this.material = new THREE.MeshStandardMaterial({ color: 0x2c3220, roughness: 0.6, metalness: 0.4, emissive: 0x401000 });
    this.ringGeo = new THREE.RingGeometry(0.85, 1, 40).rotateX(-Math.PI / 2);
    this._pos = new THREE.Vector3();
  }

  /** Lanza una granada desde `from` hasta (tx, tz) en cfg.flightTime segundos. */
  throw(from, tx, tz, cfg, world) {
    const lim = world.half - 1;
    tx = Math.max(-lim, Math.min(lim, tx));
    tz = Math.max(-lim, Math.min(lim, tz));
    const T = cfg.flightTime;
    const g = 18;
    const mesh = new THREE.Mesh(this.geometry, this.material);
    mesh.position.copy(from);
    const ring = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({
      color: new THREE.Color(4, 0.3, 0.2), toneMapped: false, transparent: true, opacity: 0.6,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    ring.position.set(tx, 0.06, tz);
    ring.scale.setScalar(cfg.radius);
    ring.userData.noSSAO = true;
    this.scene.add(mesh, ring);
    const vel = new THREE.Vector3((tx - from.x) / T, (0 - from.y + 0.5 * g * T * T) / T, (tz - from.z) / T);
    this.active.push({ mesh, ring, vel, g, cfg, t: 0, landed: false, fuse: cfg.fuse + T });
  }

  update(dt, world) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const n = this.active[i];
      n.t += dt;
      n.fuse -= dt;
      if (!n.landed) {
        n.vel.y -= n.g * dt;
        n.mesh.position.addScaledVector(n.vel, dt);
        n.mesh.rotation.x += dt * 10;
        if (n.mesh.position.y <= 0.09 || world.pointBlocked(n.mesh.position)) {
          n.landed = true;
          n.mesh.position.y = Math.max(0.09, n.mesh.position.y);
        }
      }
      // El aviso parpadea cada vez más rápido
      const k = 1 - Math.max(0, n.fuse) / (n.cfg.fuse + n.cfg.flightTime);
      n.ring.material.opacity = 0.25 + 0.55 * (Math.sin(n.t * (8 + k * 30)) * 0.5 + 0.5);
      if (n.fuse <= 0) {
        this._pos.copy(n.landed ? n.mesh.position : n.ring.position);
        this.onExplode?.(this._pos, n.cfg);
        this.remove(i);
      }
    }
  }

  remove(i) {
    const n = this.active[i];
    this.scene.remove(n.mesh, n.ring);
    n.ring.material.dispose();
    this.active.splice(i, 1);
  }

  clear() {
    for (let i = this.active.length - 1; i >= 0; i--) this.remove(i);
  }
}
