// =============================================================
//  Vehículos perseguidores (src/vehicles/chaseVehicles.js)
//  - Tipos: Todoterreno (dispara por ventanilla), Camioneta MG (ametrallador)
//    y Buggy rápido (embiste).
//  - IA de persecución con esquiva de obstáculos, ráfagas imprecisas,
//    reincorporación si quedan muy atrás, choques laterales (vuelco/explosión)
//    y aviso de proximidad en pantalla.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { sfx, music } from '../audio.js';
import { buildVehicleMesh, stepVehiclePhysics } from './vehicle.js';

const _probe = new THREE.Vector3();
const _shotOrigin = new THREE.Vector3();
const _shotDir = new THREE.Vector3();

function angleDiff(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export class ChaseVehicles {
  constructor(ctx) {
    this.ctx = ctx;
    this.cfg = CONFIG.story.vehicles.chase;
    this.active = false;
    this.list = [];
    this.tracker = { geos: [], mats: [], texs: [] };
    this._hudEl = null;
  }

  start(types = ['jeep', 'technical', 'buggy'], playerVehicle) {
    this.dispose();
    this.active = true;
    const pPos = playerVehicle.pos;
    const fx = Math.sin(playerVehicle.yaw);
    const fz = Math.cos(playerVehicle.yaw);
    const rx = fz, rz = -fx;

    const max = Math.min(this.cfg.maxSimultaneous, types.length);
    for (let i = 0; i < max; i++) {
      const kind = types[i];
      const back = 22 + i * 9;
      const side = (i - 1) * 6;
      const sx = pPos.x - fx * back + rx * side;
      const sz = pPos.z - fz * back + rz * side;
      this.spawnOne(kind, sx, sz, playerVehicle.yaw);
    }
    this._ensureHud();
    music.setCombat(true);
    music.setBoost(1);
  }

  spawnOne(kind, x, z, yaw = 0) {
    const t = this.cfg.types[kind] ?? this.cfg.types.jeep;
    const mesh = buildVehicleMesh(kind, this.tracker);
    const y0 = this.ctx.world.rampHeightAt(x, z);
    const rec = {
      kind,
      cfg: t,
      mesh,
      pos: new THREE.Vector3(x, y0, z),
      vel: new THREE.Vector3(),
      velY: 0,
      yaw,
      speed: 0,
      drift: 0,
      slopePitch: 0,
      suspBounce: 0,
      grounded: true,
      wheelRot: 0,
      health: t.maxHealth,
      fireT: 1.0 + Math.random(),
      burstLeft: 0,
      burstT: 0,
      flipping: false,
      flipT: 0,
    };
    mesh.root.position.copy(rec.pos);
    mesh.root.rotation.y = yaw;
    this.ctx.scene.add(mesh.root);
    this.list.push(rec);
    return rec;
  }

  _ensureHud() {
    if (this._hudEl) return;
    const el = document.createElement('div');
    el.id = 'chase-hud';
    el.className = 'chase-hud hidden';
    document.body.appendChild(el);
    this._hudEl = el;
  }

  _steerAroundObstacles(v, targetX, targetZ) {
    const dx = targetX - v.pos.x;
    const dz = targetZ - v.pos.z;
    const desiredYaw = Math.atan2(dx, dz);
    const world = this.ctx.world;

    // Comprobar antenas izquierda/centro/derecha para esquivar casas/árboles
    const checkDist = 5.5 + Math.min(6, Math.abs(v.speed) * 0.25);
    let bestOffset = 0;
    for (const off of [0, 0.55, -0.55, 1.1, -1.1]) {
      const ang = desiredYaw + off;
      _probe.set(
        v.pos.x + Math.sin(ang) * checkDist,
        v.pos.y + 0.9,
        v.pos.z + Math.cos(ang) * checkDist
      );
      if (!world.pointBlocked(_probe, true)) {
        bestOffset = off;
        break;
      }
    }
    const diff = angleDiff(v.yaw, desiredYaw + bestOffset);
    return Math.max(-1, Math.min(1, diff * 1.8));
  }

  update(dt, playerVehicle) {
    if (!this.active || !playerVehicle?.active) return;
    const pPos = playerVehicle.pos;
    let minDist = Infinity;
    let nearestAngle = 0;

    for (let i = this.list.length - 1; i >= 0; i--) {
      const v = this.list[i];

      // Animación de vuelco y explosión tras ser embestido o destruido
      if (v.flipping) {
        v.flipT += dt;
        v.mesh.chassis.rotation.z += dt * 5.2;
        v.mesh.root.position.y += (1.2 - v.flipT * 2.5) * dt;
        if (v.flipT >= 0.7) {
          this.ctx.effects.explosion(v.pos, 7.0, true);
          sfx.explosion(true);
          this.ctx.scene.remove(v.mesh.root);
          this.list.splice(i, 1);
        }
        continue;
      }

      const dist = Math.hypot(pPos.x - v.pos.x, pPos.z - v.pos.z);
      if (dist < minDist) {
        minDist = dist;
        nearestAngle = Math.atan2(v.pos.x - pPos.x, v.pos.z - pPos.z) - playerVehicle.yaw;
      }

      // Si queda muy atrás, reincorporarse detrás del jugador sin que se note
      if (dist > this.cfg.rubberBandDist) {
        const fx = Math.sin(playerVehicle.yaw);
        const fz = Math.cos(playerVehicle.yaw);
        const rx = v.pos.x = pPos.x - fx * 34 + (Math.random() - 0.5) * 10;
        const rz = v.pos.z = pPos.z - fz * 34 + (Math.random() - 0.5) * 10;
        _probe.set(rx, 0.8, rz);
        if (!this.ctx.world.pointBlocked(_probe, true)) {
          v.pos.y = this.ctx.world.rampHeightAt(rx, rz);
          v.yaw = playerVehicle.yaw;
          v.vel.set(fx * 18, 0, fz * 18);
        }
      }

      const steer = this._steerAroundObstacles(v, pPos.x, pPos.z);
      const throttle = dist > 5 ? 1 : 0.4;

      stepVehiclePhysics(v, dt, this.ctx.world, {
        ...v.cfg,
        turnSpeed: v.cfg.turnRate,
        radius: 1.55,
        height: 1.7,
        normalGrip: 0.84,
        drag: 2.5,
        crashDamageThreshold: 12,
      }, { throttle, steer, handbrake: false, turbo: false }, (impactSpeed) => {
        v.health -= Math.round((impactSpeed - 11) * 2.2);
        this.ctx.effects.sparks.burst(v.pos, new THREE.Color(1, 0.7, 0.3), 1, 6, 2, 6, 0.1, 0.25, 0.4);
      });

      // Colisión entre perseguidor y vehículo del jugador
      const pvDist = Math.hypot(pPos.x - v.pos.x, pPos.z - v.pos.z);
      if (pvDist < 3.1 && pvDist > 0.01) {
        const nx = (pPos.x - v.pos.x) / pvDist;
        const nz = (pPos.z - v.pos.z) / pvDist;
        const push = 3.1 - pvDist;
        this.ctx.world.moveCircle(pPos, nx * push * 0.5, nz * push * 0.5, 1.65, pPos.y, 1.8);
        this.ctx.world.moveCircle(v.pos, -nx * push * 0.5, -nz * push * 0.5, 1.55, v.pos.y, 1.7);

        const relSpeed = Math.hypot(playerVehicle.vel.x - v.vel.x, playerVehicle.vel.z - v.vel.z);
        if (relSpeed > 9) {
          // Si el jugador embiste rápido, daña mucho al perseguidor
          const playerFaster = Math.abs(playerVehicle.speed) >= Math.abs(v.speed);
          if (playerFaster) v.health -= Math.round(relSpeed * 2.4);
          else playerVehicle.damage(v.cfg.ramDamage, { playCrash: true });
          this.ctx.effects.sparks.burst(v.pos, new THREE.Color(1, 0.8, 0.3), 1, 10, 3, 8, 0.1, 0.3, 0.4);
        }
      }

      if (v.health <= 0) {
        v.flipping = true;
        v.flipT = 0;
        continue;
      }

      // Disparos en ráfaga imprecisos mientras persigue
      if (v.cfg.burst > 0 && dist < 42) {
        if (v.burstLeft > 0) {
          v.burstT -= dt;
          if (v.burstT <= 0) {
            v.burstLeft--;
            v.burstT = v.cfg.burstInterval;
            _shotOrigin.set(v.pos.x, v.pos.y + 1.65, v.pos.z);
            _shotDir.set(pPos.x - v.pos.x, (pPos.y + 1.0) - _shotOrigin.y, pPos.z - v.pos.z).normalize();
            _shotDir.x += (Math.random() - 0.5) * v.cfg.spread;
            _shotDir.y += (Math.random() - 0.5) * v.cfg.spread * 0.5;
            _shotDir.z += (Math.random() - 0.5) * v.cfg.spread;
            _shotDir.normalize();
            this.ctx.bullets.fire(_shotOrigin, _shotDir, v.cfg.bulletSpeed, v.cfg.damage, 'normal');
            sfx.enemyShot(dist);
          }
        } else {
          v.fireT -= dt;
          if (v.fireT <= 0) {
            v.fireT = v.cfg.fireInterval;
            v.burstLeft = v.cfg.burst;
            v.burstT = 0;
          }
        }
      }

      // Actualizar malla y ruedas
      v.mesh.root.position.copy(v.pos);
      v.mesh.root.rotation.y = v.yaw;
      v.wheelRot += (v.speed * dt) / 0.4;
      for (const w of v.mesh.wheels) {
        w.steerPivot.rotation.y = w.front ? steer * 0.35 : 0;
        w.spinPivot.rotation.x = v.wheelRot;
      }
      v.mesh.chassis.rotation.x = v.slopePitch;
    }

    // HUD de distancia y aviso cuando se acerca por detrás
    if (this._hudEl) {
      if (this.list.length === 0) {
        this._hudEl.classList.add('hidden');
      } else {
        this._hudEl.classList.remove('hidden');
        const close = minDist <= this.cfg.dangerWarnDist;
        const side = Math.sin(nearestAngle) > 0.25 ? 'DERECHA ▸' : Math.sin(nearestAngle) < -0.25 ? '◂ IZQUIERDA' : 'DETRÁS ▼';
        this._hudEl.classList.toggle('danger', close);
        this._hudEl.innerHTML = close
          ? `⚠ ¡PERSEGUIDOR CERCA! (${Math.round(minDist)} m · ${side})`
          : `PERSEGUIDORES: ${this.list.length} · MÁS CERCANO: ${Math.round(minDist)} m`;
      }
    }
  }

  dispose() {
    this.active = false;
    for (const v of this.list) {
      this.ctx?.scene?.remove(v.mesh.root);
    }
    this.list.length = 0;
    for (const g of this.tracker.geos) g.dispose();
    for (const m of this.tracker.mats) m.dispose();
    for (const t of this.tracker.texs ?? []) t.dispose();
    this.tracker.geos.length = 0;
    this.tracker.mats.length = 0;
    if (this.tracker.texs) this.tracker.texs.length = 0;
    this._hudEl?.remove();
    this._hudEl = null;
  }
}
