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
    this._look = new THREE.Vector3();
  }

  fire(origin, dir, speed, damage) {
    // Tope de seguridad: si hay demasiadas en vuelo se descarta la más antigua
    if (this.active.length >= MAX_BULLETS) this.remove(0);
    const b = this.pool.pop() || { mesh: new THREE.Mesh(this.geometry, this.material), vel: new THREE.Vector3() };
    b.mesh.position.copy(origin);
    b.mesh.lookAt(this._look.copy(origin).add(dir));
    this.scene.add(b.mesh);
    b.vel.copy(dir).multiplyScalar(speed);
    b.damage = damage;
    b.life = CONFIG.enemyBullets.life;
    this.active.push(b);
  }

  update(dt, player, world) {
    const p = player.position;
    const pc = CONFIG.player;
    const hitR = pc.radius + CONFIG.enemyBullets.hitRadius;

    for (let i = this.active.length - 1; i >= 0; i--) {
      const b = this.active[i];
      b.life -= dt;
      if (b.life <= 0) { this.remove(i); continue; }

      // Subpasos para que las balas rápidas no atraviesen al jugador
      const stepLen = b.vel.length() * dt;
      const steps = Math.max(1, Math.ceil(stepLen / 0.25));
      const sub = dt / steps;
      const pos = b.mesh.position;
      let done = false;
      for (let s = 0; s < steps && !done; s++) {
        pos.addScaledVector(b.vel, sub);

        // Distancia al "cilindro" del jugador
        const py = Math.max(p.y + 0.1, Math.min(pos.y, p.y + (player.bodyHeight ?? pc.bodyHeight)));
        const dx = pos.x - p.x, dy = pos.y - py, dz = pos.z - p.z;
        if (dx * dx + dy * dy + dz * dz < hitR * hitR) {
          this.onHitPlayer?.(b.damage, b.vel);
          done = true;
        } else if (world.pointBlocked(pos)) {
          this.onImpact?.(pos);
          done = true;
        }
      }
      if (done) this.remove(i);
    }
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
      const steps = Math.max(1, Math.ceil((g.vel.length() * dt) / 0.3));
      let boom = g.life <= 0;
      for (let s = 0; s < steps && !boom; s++) {
        pos.addScaledVector(g.vel, dt / steps);
        if (pos.y < 0.07 || world.pointBlocked(pos)) boom = true;
        for (const e of enemies.list) {
          const dx = pos.x - e.position.x, dz = pos.z - e.position.z;
          if (dx * dx + dz * dz < (e.radius + 0.25) ** 2 && pos.y < e.height + 0.2) { boom = true; break; }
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
