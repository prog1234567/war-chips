// =============================================================
//  Vehículo del jugador (src/vehicles/playerVehicle.js)
//  - Entrar/salir con [E], cámara 3ª persona o interior [C],
//    turbo [Shift], freno de mano [Espacio], claxon [F], reubicar [R].
//  - Barra de vida, humo/fuego al estar dañado y audio procedural.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { sfx } from '../audio.js';
import { buildVehicleMesh, stepVehiclePhysics, VehicleAudio } from './vehicle.js';

const _camTarget = new THREE.Vector3();
const _camDesired = new THREE.Vector3();
const _exhaustPos = new THREE.Vector3();
const _dustPos = new THREE.Vector3();

export class PlayerVehicle {
  constructor(ctx) {
    this.ctx = ctx;
    this.cfg = CONFIG.story.vehicles.player;
    this.active = false;
    this.occupied = false;
    this.interiorCam = false;

    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.velY = 0;
    this.yaw = 0;
    this.speed = 0;
    this.drift = 0;
    this.slopePitch = 0;
    this.suspBounce = 0;
    this.grounded = true;
    this.steerVis = 0;
    this.wheelRot = 0;

    this.health = this.cfg.maxHealth;
    this.maxHealth = this.cfg.maxHealth;
    this.turboT = 0;
    this.turboCd = 0;
    this.stuckT = 0;
    this._smokeT = 0;
    this._camPos = new THREE.Vector3();

    this.tracker = { geos: [], mats: [], texs: [] };
    this.mesh = null;
    this.audio = new VehicleAudio();
    this._hudEl = null;
  }

  spawn(x, z, yaw = 0) {
    this.dispose();
    this.active = true;
    this.occupied = false;
    this.health = this.maxHealth;
    this.turboT = 0;
    this.turboCd = 0;
    this.stuckT = 0;
    this.vel.set(0, 0, 0);
    this.velY = 0;
    this.yaw = yaw;
    const y0 = this.ctx.world.rampHeightAt(x, z);
    this.pos.set(x, y0, z);

    this.mesh = buildVehicleMesh('uaz_player', this.tracker);
    this.mesh.root.position.copy(this.pos);
    this.mesh.root.rotation.y = this.yaw;

    // Faros delanteros del coche para iluminar el camino
    const headlight = new THREE.SpotLight(0xfff0c8, 16, 60, 0.55, 0.45, 1.2);
    headlight.position.set(0, 1.05, 1.85);
    const hlTarget = new THREE.Object3D();
    hlTarget.position.set(0, 0.2, 22);
    this.mesh.root.add(headlight, hlTarget);
    headlight.target = hlTarget;

    this.ctx.scene.add(this.mesh.root);
    this._camPos.set(x - Math.sin(yaw) * 7, y0 + 3.2, z - Math.cos(yaw) * 7);
  }

  enter() {
    if (!this.active || this.occupied) return;
    this.occupied = true;
    this.ctx.weapons.root.visible = false;
    this.ctx.ui.setScope(false);
    this.audio.start();
    this._ensureHud();
    this._camPos.copy(this.ctx.player.camera.position);
  }

  exit() {
    if (!this.occupied) return;
    this.occupied = false;
    this.audio.dispose();
    this.ctx.weapons.root.visible = true;
    const sideX = Math.cos(this.yaw) * 2.4;
    const sideZ = -Math.sin(this.yaw) * 2.4;
    const exitPos = { x: this.pos.x + sideX, y: this.pos.y, z: this.pos.z + sideZ, yaw: this.yaw };
    this.ctx.world.resolveCircle(exitPos, CONFIG.player.radius, this.pos.y, CONFIG.player.bodyHeight);
    // Si el lateral del coche da a un muro o a otro vehículo, al hueco libre más cercano
    this.ctx.world.ensureFree(exitPos, CONFIG.player.radius, this.pos.y, CONFIG.player.bodyHeight);
    this.ctx.player.placeAt(exitPos);
    const cam = this.ctx.player.camera;
    cam.fov = this.ctx.player.baseFov;
    cam.updateProjectionMatrix();
    this._hideHud();
  }

  damage(amount, { playCrash = false } = {}) {
    if (!this.active || this.health <= 0) return;
    this.health = Math.max(0, this.health - amount);
    if (playCrash) this.audio.playCrash(Math.min(2, amount / 15));
    if (this.occupied) {
      this.ctx.ui.damageFlash();
      this.ctx.effects.addTrauma(Math.min(0.65, amount / 35));
    }
    if (this.health <= 0) {
      this.ctx.effects.explosion(this.pos, 7.5, true);
      sfx.explosion(true);
      const wasOccupied = this.occupied;
      this.exit();
      this.active = false;
      if (this.mesh) {
        this.ctx.scene.remove(this.mesh.root);
        this.mesh = null;
      }
      if (wasOccupied) {
        this.ctx.player.takeDamage(999);
      }
    }
  }

  _relocate() {
    const step = 4;
    for (let r = 0; r < 8; r++) {
      const ang = (r / 8) * Math.PI * 2;
      const tx = this.pos.x + Math.cos(ang) * step;
      const tz = this.pos.z + Math.sin(ang) * step;
      const probe = new THREE.Vector3(tx, this.ctx.world.rampHeightAt(tx, tz) + 0.8, tz);
      if (!this.ctx.world.pointBlocked(probe, true)) {
        this.pos.set(tx, this.ctx.world.rampHeightAt(tx, tz), tz);
        this.vel.set(0, 0, 0);
        this.stuckT = 0;
        this.ctx.ui.toast('VEHÍCULO REUBICADO', '#7dff6a');
        return;
      }
    }
  }

  _ensureHud() {
    if (this._hudEl) { this._hudEl.classList.remove('hidden'); return; }
    const el = document.createElement('div');
    el.id = 'vehicle-hud';
    el.className = 'vehicle-hud';
    document.body.appendChild(el);
    this._hudEl = el;
  }

  _hideHud() {
    this._hudEl?.classList.add('hidden');
  }

  _updateHud() {
    if (!this._hudEl || !this.occupied) return;
    const hpPct = Math.round((this.health / this.maxHealth) * 100);
    const turboPct = this.turboT > 0
      ? Math.round((this.turboT / this.cfg.turboDuration) * 100)
      : Math.round((1 - this.turboCd / this.cfg.turboCooldown) * 100);
    const kmh = Math.round(Math.abs(this.speed) * 3.6);
    const relocate = this.stuckT >= this.cfg.stuckRelocateDelay
      ? ' <span class="vh-warn">| [R] REUBICAR</span>' : '';

    this._hudEl.innerHTML = `
      <div class="vh-top">
        <span class="vh-speed">${kmh} KM/H</span>
        <span class="vh-cam">[C] ${this.interiorCam ? 'INTERIOR' : '3ª PERSONA'}</span>
      </div>
      <div class="vh-bar"><div class="vh-fill hp" style="width:${hpPct}%"></div></div>
      <div class="vh-bar"><div class="vh-fill turbo" style="width:${Math.max(0, turboPct)}%"></div></div>
      <div class="vh-keys">[WASD] Conducir · [Espacio] Derrape · [Shift] Turbo · [F] Claxon · [E] Salir${relocate}</div>
    `;
  }

  update(dt) {
    if (!this.active || !this.mesh) return;
    const input = this.ctx.input;
    const pPos = this.ctx.player.position;

    if (!this.occupied) {
      const d = Math.hypot(pPos.x - this.pos.x, pPos.z - this.pos.z);
      if (d <= 3.6) {
        this.ctx.ui.showPrompt('[E] CONDUCIR VEHÍCULO', false);
        if (input.consumePress('KeyE')) this.enter();
      }
      return;
    }

    // Salir con [E]
    if (input.consumePress('KeyE')) {
      this.exit();
      return;
    }
    if (input.consumePress('KeyC')) this.interiorCam = !this.interiorCam;
    if (input.consumePress(this.cfg.hornKey ?? 'KeyF')) this.audio.playHorn();

    // Controles arcade
    const throttle = (input.isDown('KeyW') || input.isDown('ArrowUp') ? 1 : 0)
      - (input.isDown('KeyS') || input.isDown('ArrowDown') ? 1 : 0);
    const steer = (input.isDown('KeyA') || input.isDown('ArrowLeft') ? 1 : 0)
      - (input.isDown('KeyD') || input.isDown('ArrowRight') ? 1 : 0);
    const handbrake = input.isDown('Space');

    if (this.turboT > 0) this.turboT = Math.max(0, this.turboT - dt);
    if (this.turboCd > 0) this.turboCd = Math.max(0, this.turboCd - dt);
    if (input.isDown('ShiftLeft') && this.turboT <= 0 && this.turboCd <= 0 && throttle > 0) {
      this.turboT = this.cfg.turboDuration;
      this.turboCd = this.cfg.turboCooldown;
      sfx.dash();
    }

    stepVehiclePhysics(this, dt, this.ctx.world, this.cfg, {
      throttle, steer, handbrake, turbo: this.turboT > 0,
    }, (impactSpeed) => {
      const dmg = Math.round((impactSpeed - this.cfg.crashDamageThreshold) * 1.4);
      if (dmg > 2) this.damage(dmg, { playCrash: true });
      this.ctx.effects.sparks.burst(this.pos, new THREE.Color(1, 0.7, 0.3), 1, 8, 2, 7, 0.1, 0.3, 0.4);
    });

    // Control de atasco -> [R] Reubicar
    if (Math.abs(this.speed) < 0.8 && Math.abs(throttle) > 0) {
      this.stuckT += dt;
      if (this.stuckT >= this.cfg.stuckRelocateDelay && input.consumePress('KeyR')) {
        this._relocate();
      }
    } else {
      this.stuckT = 0;
    }

    // Sincronizar posición del jugador (para colisiones de balas, objetivos, etc.)
    this.ctx.player.position.copy(this.pos);
    this.ctx.player.yaw = this.yaw;

    // Animación visual del chasis, ruedas y pasajero
    this.mesh.root.position.copy(this.pos);
    this.mesh.root.rotation.y = this.yaw;
    this.steerVis += (steer * 0.42 - this.steerVis) * Math.min(1, 10 * dt);
    this.wheelRot += (this.speed * dt) / 0.4;
    for (const w of this.mesh.wheels) {
      w.steerPivot.rotation.y = w.front ? this.steerVis : 0;
      w.spinPivot.rotation.x = this.wheelRot;
    }

    const rollTarget = -steer * Math.min(1, Math.abs(this.speed) / 14) * 0.08;
    const pitchTarget = this.slopePitch - throttle * 0.035;
    this.mesh.chassis.rotation.z += (rollTarget - this.mesh.chassis.rotation.z) * Math.min(1, 8 * dt);
    this.mesh.chassis.rotation.x += (pitchTarget - this.mesh.chassis.rotation.x) * Math.min(1, 8 * dt);
    this.mesh.chassis.position.y = -this.suspBounce;
    if (this.mesh.passenger) {
      this.mesh.passenger.rotation.z = rollTarget * 1.8;
    }

    // Humo de escape, polvo de derrape y humo/fuego si dañado
    this._smokeT -= dt;
    if (this._smokeT <= 0) {
      this._smokeT = 0.09;
      if (this.drift > 3.5 && this.grounded) {
        _dustPos.set(this.pos.x, this.pos.y + 0.15, this.pos.z);
        this.ctx.effects.dust.burst(_dustPos, new THREE.Color(0x9a8868), 0.35, 2, 0.4, 1.4, 0.3, 0.6, 0.3);
      }
      if (this.health < this.maxHealth * 0.5) {
        _exhaustPos.set(this.pos.x, this.pos.y + 1.1, this.pos.z);
        this.ctx.effects.smoke(_exhaustPos);
        if (this.health < this.maxHealth * 0.25) {
          this.ctx.effects.burn(_exhaustPos);
        }
      }
    }

    this.audio.update(Math.abs(this.speed), this.drift, this.turboT > 0);
    this._updateCamera(dt);
    this._updateHud();
  }

  _updateCamera(dt) {
    const cam = this.ctx.player.camera;
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);

    if (this.interiorCam) {
      // Cámara interior en el asiento del conductor
      const rx = fz, rz = -fx;
      cam.position.set(
        this.pos.x + rx * 0.38 + fx * 0.15,
        this.pos.y + 1.42 - this.suspBounce * 0.5,
        this.pos.z + rz * 0.38 + fz * 0.15
      );
      _camTarget.set(this.pos.x + fx * 18, this.pos.y + 1.35, this.pos.z + fz * 18);
      cam.lookAt(_camTarget);
    } else {
      // Cámara en tercera persona con suavizado
      _camDesired.set(
        this.pos.x - fx * 6.8,
        this.pos.y + 3.0,
        this.pos.z - fz * 6.8
      );
      this._camPos.lerp(_camDesired, Math.min(1, 8.5 * dt));
      const minH = this.ctx.world.rampHeightAt(this._camPos.x, this._camPos.z) + 0.8;
      if (this._camPos.y < minH) this._camPos.y = minH;
      cam.position.copy(this._camPos);
      _camTarget.set(this.pos.x + fx * 4.0, this.pos.y + 1.25, this.pos.z + fz * 4.0);
      cam.lookAt(_camTarget);
    }

    // FOV dinámico con velocidad y turbo
    const speedRatio = Math.min(1, Math.abs(this.speed) / this.cfg.maxSpeed);
    const targetFov = this.ctx.player.baseFov + speedRatio * 14 + (this.turboT > 0 ? 8 : 0);
    cam.fov += (targetFov - cam.fov) * Math.min(1, 7 * dt);
    cam.updateProjectionMatrix();
  }

  dispose() {
    this.exit();
    this.active = false;
    this.audio.dispose();
    if (this.mesh) {
      this.ctx?.scene?.remove(this.mesh.root);
      this.mesh = null;
    }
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
