// =============================================================
//  Player: cámara en primera persona, movimiento, salto, sprint,
//  agacharse, deslizamiento (slide), dash y vida.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from './config.js';

const lerp = (a, b, t) => a + (b - a) * t;

// Reutilizados cada frame (sin crear objetos en el bucle)
const _camA = new THREE.Vector3();
const _camB = new THREE.Vector3();
const _camHit = new THREE.Vector3();
const CAM_MARGIN = 0.12;          // distancia mínima de la cámara a techos y vigas
const CAPSULE_COLORS = { stand: 0x7dff6a, crouch: 0xffd23a, slide: 0xff9a2a, dash: 0x4df3ff, air: 0xc46bff };

export class Player {
  constructor(camera, input) {
    this.camera = camera;
    this.input = input;
    camera.rotation.order = 'YXZ'; // yaw primero, luego pitch: típico de FPS

    this.position = new THREE.Vector3(); // posición de los PIES
    this.velocity = new THREE.Vector3();
    this.bob = { x: 0, y: 0 };           // balanceo al andar (lo usa también el arma)
    this.sensitivityMul = 1;
    this.baseFov = CONFIG.player.baseFov;

    // Callbacks que conecta main.js
    this.onLand = null;        // (velocidadDeImpacto) => void
    this.onDash = null;        // (dirX, dirZ) => void
    this.onDashReady = null;   // () => void   (cooldown terminado)
    this.onDashDenied = null;  // () => void   (dash en cooldown)
    this.onSlide = null;       // () => void
    this.onHeal = null;        // (cantidadCurada) => void   (cura pasiva aplicada)
    this.regenBlocked = false; // true mientras juegas a la tragaperras

    this.reset();
  }

  reset(mods = {}, spawn = null) {
    const cfg = CONFIG.player;
    this.position.set(spawn?.x ?? 0, 0, spawn?.z ?? 0);
    this.velocity.set(0, 0, 0);
    this.yaw = spawn?.yaw ?? 0;
    this.pitch = 0;
    this.roll = 0;
    this.recoilPitch = 0;
    this.maxHealth = cfg.maxHealth + (mods.bonusMaxHealth || 0);
    this.health = this.maxHealth;
    this.dashCooldownMax = CONFIG.movement.dash.cooldown * (mods.dashCooldownMul || 1);
    this.invulnerable = 0;
    this.regenTimer = 0;      // segundos transcurridos sin recibir daño (para cura pasiva)
    this.onGround = true;
    this.sprinting = false;
    this.bobTime = 0;
    this.bobAmount = 0;
    this.inputEnabled = true; // false mientras juegas a la tragaperras
    this.downed = false;      // true cuando estás derribado en cooperativo
    this.focus = null;        // Vector3: si existe, la cámara gira hacia ese punto
    this.zoomFov = null;      // FOV forzado (apuntar con mira / acercarse a la máquina)
    this.speedMul = 1;        // multiplicador de velocidad (potenciador)
    this.time = 0;

    // Mejoras roguelike (las asigna main.js a partir de perks.stats)
    this.extraJumps = 0;      // saltos extra en el aire (doble salto)
    this.airJumpsLeft = 0;
    this.regenBonus = 0;      // cura pasiva extra (por segundo)
    this.regenMul = 1;        // multiplicador de toda la cura pasiva (0 = sin cura)
    this.regenDelayMul = 1;

    // Agacharse / slide
    this.crouchWanted = false;
    this.crouching = false;
    this.crouchT = 0;         // 0 = de pie, 1 = agachado (interpolado)
    this.sliding = false;
    this.slideT = 0;
    this.slideCooldown = 0;

    // Dash
    this.dashT = 0;           // tiempo restante del impulso
    this.dashCooldown = 0;
    this.dashDir = new THREE.Vector2();
    this.dashSpeed = 0;
    this.lastShiftTap = -10;

    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
    this.updateCamera();
  }

  /** Teletransporta al jugador a un punto de aparición sin tocar salud, armas ni fichas. */
  placeAt(spawn) {
    if (!spawn) return;
    this.position.set(spawn.x ?? 0, spawn.y ?? 0, spawn.z ?? 0);
    this.velocity.set(0, 0, 0);
    this.yaw = spawn.yaw ?? 0;
    this.pitch = 0;
    this.roll = 0;
    this.recoilPitch = 0;
    this.onGround = true;
    this.dashT = 0;
    this.sliding = false;
    // Si el punto cae dentro de un muro (salida del coche, checkpoint), al hueco libre más cercano
    this._world?.ensureFree(this.position, this.radius, this.position.y, this.bodyHeight);
    this.updateCamera();
  }

  get radius() { return CONFIG.player.radius; }
  get isDead() { return this.health <= 0; }
  get dashing() { return this.dashT > 0; }
  /** 0..1: carga del dash (1 = listo). */
  get dashCharge() { return 1 - this.dashCooldown / (this.dashCooldownMax || CONFIG.movement.dash.cooldown); }

  /** Altura actual de los ojos (baja al agacharse). Los enemigos apuntan aquí. */
  get eyeHeight() {
    return lerp(CONFIG.player.eyeHeight, CONFIG.movement.crouch.eyeHeight, this.crouchT);
  }

  /** Altura actual de colisión. */
  get bodyHeight() {
    return lerp(CONFIG.player.bodyHeight, CONFIG.movement.crouch.bodyHeight, this.crouchT);
  }

  /** Pequeño salto de cámara hacia arriba (retroceso). */
  addRecoil(amount) {
    this.recoilPitch += amount;
  }

  /** Aplica daño si no estamos en periodo de invulnerabilidad. Devuelve true si se aplicó. */
  takeDamage(amount) {
    if (this.invulnerable > 0 || this.isDead) return false;
    this.regenTimer = 0; // recibir daño interrumpe la regeneración
    this.health = Math.max(0, this.health - amount);
    this.invulnerable = CONFIG.player.invulnerabilityTime;
    return true;
  }

  /** "Golpe" de FOV: se abre de golpe y vuelve solo con el suavizado normal. */
  punchFov(degrees) {
    this.camera.fov += degrees;
  }

  heal(amount) {
    const before = this.health;
    this.health = Math.min(this.maxHealth, this.health + amount);
    return this.health - before;
  }

  /** Empuje horizontal (dx, dz normalizados) más un pequeño salto. */
  knockback(dx, dz, force) {
    this.velocity.x += dx * force;
    this.velocity.z += dz * force;
    if (this.onGround) {
      this.velocity.y = 3;
      this.onGround = false;
    }
  }

  update(dt, world) {
    const cfg = CONFIG.player;
    const mv = CONFIG.movement;
    const input = this.input;
    const on = this.inputEnabled;
    this.time += dt;
    this._world = world;

    this.invulnerable = Math.max(0, this.invulnerable - dt);
    this.slideCooldown = Math.max(0, this.slideCooldown - dt);
    if (this.dashCooldown > 0) {
      this.dashCooldown -= dt;
      if (this.dashCooldown <= 0) {
        this.dashCooldown = 0;
        this.onDashReady?.();
      }
    }

    // --- Mirar con el ratón ---
    const md = input.consumeMouseDelta();
    if (on || this.downed) {
      // Con zoom, la sensibilidad baja en proporción al FOV
      const sens = cfg.mouseSensitivity * this.sensitivityMul * (this.camera.fov / this.baseFov);
      this.yaw -= md.x * sens;
      this.pitch -= md.y * sens;
    }
    if (this.focus) {
      // Girar suavemente la vista hacia el punto de interés (la tragaperras)
      const dx = this.focus.x - this.position.x;
      const dz = this.focus.z - this.position.z;
      const dy = this.focus.y - (this.position.y + this.eyeHeight);
      const targetYaw = Math.atan2(-dx, -dz);
      const targetPitch = Math.atan2(dy, Math.hypot(dx, dz));
      let d = targetYaw - this.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      const k = Math.min(1, 6 * dt);
      this.yaw += d * k;
      this.pitch += (targetPitch - this.pitch) * k;
    }
    const maxPitch = Math.PI / 2 - 0.01;
    this.pitch = Math.max(-maxPitch, Math.min(maxPitch, this.pitch));

    // --- Dirección deseada (WASD) relativa a hacia dónde miramos ---
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw); // adelante
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);  // derecha
    const forward = on ? (input.isDown('KeyW') ? 1 : 0) - (input.isDown('KeyS') ? 1 : 0) : 0;
    const strafe = on ? (input.isDown('KeyD') ? 1 : 0) - (input.isDown('KeyA') ? 1 : 0) : 0;
    let wx = fx * forward + rx * strafe;
    let wz = fz * forward + rz * strafe;
    const len = Math.hypot(wx, wz);
    if (len > 0) { wx /= len; wz /= len; }

    const shift = on && (input.isDown('ShiftLeft') || input.isDown('ShiftRight'));
    let horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);

    // --- Agacharse (mantener o alternar) ---
    const crouchPressed = on && mv.crouch.keys.some((k) => input.consumePress(k));
    if (on) {
      if (mv.crouch.mode === 'toggle') {
        if (crouchPressed) this.crouchWanted = !this.crouchWanted;
        // En modo alternar, empezar a esprintar te levanta
        if (input.pressed.has('ShiftLeft') && forward > 0 && !this.sliding) this.crouchWanted = false;
      } else {
        this.crouchWanted = mv.crouch.keys.some((k) => input.isDown(k));
      }
    }

    // Slide: agacharse mientras corres en el suelo
    if (crouchPressed && this.sprinting && this.onGround && !this.sliding &&
      horizSpeed >= mv.slide.minSpeed && this.slideCooldown <= 0) {
      this.startSlide(horizSpeed);
    }

    if (this.crouchWanted || this.sliding || this.downed) {
      this.crouching = true;
    } else if (this.crouching) {
      // Solo se levanta si no hay nada encima
      const free = !world.isSpaceBlocked(this.position, cfg.radius * 0.9,
        this.position.y + mv.crouch.bodyHeight, this.position.y + cfg.bodyHeight);
      if (free) this.crouching = false;
    }
    this.crouchT += ((this.crouching ? 1 : 0) - this.crouchT) * Math.min(1, mv.crouch.transitionSpeed * dt);

    // Sprint: solo hacia delante y no agachado (agacharse lo cancela)
    this.sprinting = shift && forward > 0 && !this.crouching;

    // --- Dash (tecla o doble toque de Shift) ---
    let dashPressed = on && mv.dash.keys.some((k) => input.consumePress(k));
    if (on && mv.dash.doubleTapEnabled && input.pressed.has(mv.dash.doubleTapKey)) {
      if (this.time - this.lastShiftTap < mv.dash.doubleTapWindow) {
        dashPressed = true;
        this.lastShiftTap = -10;
      } else {
        this.lastShiftTap = this.time;
      }
    }
    if (dashPressed) this.tryDash(len > 0 ? wx : fx, len > 0 ? wz : fz, strafe);

    // --- Velocidad horizontal según el estado ---
    if (this.dashT > 0) {
      // Impulso a velocidad constante, sin gravedad
      this.dashT -= dt;
      this.velocity.x = this.dashDir.x * this.dashSpeed;
      this.velocity.z = this.dashDir.y * this.dashSpeed;
      this.velocity.y = Math.max(0, this.velocity.y);
      if (this.dashT <= 0) {
        this.velocity.x *= mv.dash.endSpeedKeep;
        this.velocity.z *= mv.dash.endSpeedKeep;
      }
    } else if (this.sliding) {
      // El slide conserva la inercia y decae poco a poco
      this.slideT -= dt;
      const decay = Math.exp(-mv.slide.friction * dt);
      this.velocity.x *= decay;
      this.velocity.z *= decay;
      if (this.slideT <= 0 || horizSpeed < mv.slide.endSpeed || !this.onGround) this.endSlide();
    } else {
      let speed = (this.sprinting ? cfg.sprintSpeed : cfg.walkSpeed) * this.speedMul;
      if (this.crouching) speed *= mv.crouch.speedMultiplier;
      const accel = this.onGround ? cfg.groundAccel : cfg.airAccel;
      const k = Math.min(1, accel * dt);
      this.velocity.x += (wx * speed - this.velocity.x) * k;
      this.velocity.z += (wz * speed - this.velocity.z) * k;
    }

    // --- Salto y gravedad ---
    if (this.onGround) this.airJumpsLeft = this.extraJumps;
    if (on && input.isDown('Space') && this.onGround && this.dashT <= 0) {
      this.velocity.y = cfg.jumpForce;
      this.onGround = false;
      input.pressed.delete('Space'); // la misma pulsación no gasta el doble salto
      if (this.sliding) this.endSlide(); // salto desde el slide: conserva la inercia
    } else if (on && !this.onGround && this.airJumpsLeft > 0 && this.dashT <= 0 && input.consumePress('Space')) {
      // Doble salto (mejora): nueva pulsación en el aire
      this.airJumpsLeft--;
      this.velocity.y = cfg.jumpForce * 0.9;
      this.onAirJump?.();
    }
    if (this.dashT <= 0) this.velocity.y -= cfg.gravity * dt;

    // --- Integración horizontal ---
    // Andar, agacharse, slide y dash usan el MISMO moveCircle: subpasos cortos y
    // deslizamiento por ejes, con la altura de colisión de la postura actual.
    const body = this.bodyHeight;
    world.moveCircle(this.position, this.velocity.x * dt, this.velocity.z * dt, cfg.radius, this.position.y, body);

    // --- Vertical: el salto no atraviesa techos ni vigas ---
    const dy = this.velocity.y * dt;
    if (dy > 0 && world.isSpaceBlocked(this.position, cfg.radius * 0.9,
      this.position.y + body, this.position.y + body + dy)) {
      this.velocity.y = 0;
    } else {
      this.position.y += dy;
    }

    // El suelo puede ser el asfalto o lo alto de sacos/cajas bajas
    const ground = world.groundHeightAt(this.position, cfg.radius * 0.7, this.position.y);
    if (this.position.y <= ground) {
      if (!this.onGround) this.onLand?.(-this.velocity.y);
      this.position.y = ground;
      this.velocity.y = 0;
      this.onGround = true;
    } else {
      this.onGround = false;
    }
    world.resolveCircle(this.position, cfg.radius, this.position.y, body);
    // Red de seguridad: si aun así quedamos dentro de algo (impulso, relieve, puerta que
    // se cierra encima), al punto libre más cercano.
    world.ensureFree(this.position, cfg.radius, this.position.y, body);

    // --- FOV dinámico ---
    horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    const moving = horizSpeed > 1;
    const fast = (this.sprinting || this.sliding) && moving;
    const sprintFov = this.baseFov + (cfg.sprintFov - cfg.baseFov);
    const targetFov = this.zoomFov ?? (fast ? sprintFov : this.baseFov);
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, cfg.fovLerpSpeed * dt);
    this.camera.updateProjectionMatrix();

    // --- Inclinación de cámara (slide y dash lateral) ---
    let rollTarget = 0;
    if (this.sliding) rollTarget = mv.slide.cameraTilt;
    else if (this.dashT > 0) rollTarget = -this.dashStrafe * mv.dash.cameraTilt;
    this.roll += (rollTarget - this.roll) * Math.min(1, 10 * dt);

    // --- Balanceo de cabeza (head bob) ---
    const walking = this.onGround && moving && !this.sliding && this.dashT <= 0;
    this.bobAmount += ((walking ? (this.crouching ? 0.5 : 1) : 0) - this.bobAmount) * Math.min(1, 10 * dt);
    if (walking) this.bobTime += dt * horizSpeed * 1.4;
    this.bob.y = Math.sin(this.bobTime * 2) * cfg.headBobAmount * this.bobAmount;
    this.bob.x = Math.cos(this.bobTime) * cfg.headBobAmount * 0.7 * this.bobAmount;

    // --- Recuperación del retroceso de cámara ---
    this.recoilPitch -= this.recoilPitch * Math.min(1, CONFIG.weapon.cameraKickRecovery * dt);

    // --- Cura pasiva (regeneración de salud con el tiempo) ---
    const regen = CONFIG.player.regen;
    const rate = (regen.rate + this.regenBonus) * this.regenMul;
    if (regen.enabled && rate > 0 && this.health > 0 && this.health < this.maxHealth && !this.regenBlocked) {
      this.regenTimer += dt;
      if (this.regenTimer >= regen.delay * this.regenDelayMul) {
        const healed = this.heal(rate * dt);
        if (healed > 0) this.onHeal?.(healed);
      }
    } else if (this.health >= this.maxHealth) {
      this.regenTimer = 0;
    }

    this.updateCamera();
    if (this._capsule) this._updateDebugCapsule();
  }

  /** Postura actual (para la cápsula de depuración). */
  get posture() {
    if (this.dashT > 0) return 'dash';
    if (this.sliding) return 'slide';
    if (!this.onGround) return 'air';
    return this.crouchT > 0.5 ? 'crouch' : 'stand';
  }

  /**
   * F4: dibuja la cápsula de colisión (color según postura) y, agachado, la de pie
   * en gris para ver si cabe al levantarse.
   */
  setDebugCapsule(on, scene) {
    if (on && !this._capsule && scene) {
      const geo = new THREE.EdgesGeometry(new THREE.CylinderGeometry(1, 1, 1, 16, 1, true));
      const make = (color) => {
        const m = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.85 }));
        m.renderOrder = 999;
        m.frustumCulled = false;
        scene.add(m);
        return m;
      };
      this._capsule = { body: make(CAPSULE_COLORS.stand), ghost: make(0x888888) };
    }
    if (this._capsule) {
      this._capsule.body.visible = on;
      this._capsule.ghost.visible = on;
      if (!on) { this._capsule.body.parent?.remove(this._capsule.body); this._capsule.ghost.parent?.remove(this._capsule.ghost); this._capsule = null; }
    }
  }

  _updateDebugCapsule() {
    const { body, ghost } = this._capsule;
    const r = this.radius, h = this.bodyHeight;
    body.material.color.setHex(CAPSULE_COLORS[this.posture]);
    body.scale.set(r, h, r);
    body.position.set(this.position.x, this.position.y + h / 2, this.position.z);
    const standH = CONFIG.player.bodyHeight;
    ghost.visible = this.crouchT > 0.05;
    ghost.scale.set(r * 0.9, standH, r * 0.9);
    ghost.position.set(this.position.x, this.position.y + standH / 2, this.position.z);
  }

  startSlide(speed) {
    const mv = CONFIG.movement.slide;
    this.sliding = true;
    this.slideT = mv.duration;
    const ux = this.velocity.x / speed, uz = this.velocity.z / speed;
    this.velocity.x += ux * mv.boost;
    this.velocity.z += uz * mv.boost;
    this.crouching = true;
    this.punchFov(mv.fovPunch);
    this.onSlide?.();
  }

  endSlide() {
    this.sliding = false;
    this.slideCooldown = CONFIG.movement.slide.cooldown;
  }

  tryDash(dx, dz, strafe) {
    const mv = CONFIG.movement.dash;
    if (this.dashCooldown > 0 || this.dashT > 0) {
      this.onDashDenied?.();
      return;
    }
    const l = Math.hypot(dx, dz) || 1;
    this.dashDir.set(dx / l, dz / l);
    this.dashSpeed = mv.distance / mv.duration;
    this.dashT = mv.duration;
    this.dashStrafe = strafe;
    this.dashCooldown = this.dashCooldownMax || mv.cooldown;
    this.invulnerable = Math.max(this.invulnerable, mv.invulnerability);
    if (this.sliding) this.endSlide();
    this.punchFov(mv.fovPunch);
    this.onDash?.(this.dashDir.x, this.dashDir.y);
  }

  /** Coloca la cámara en los ojos del jugador con la rotación actual. */
  updateCamera() {
    let eyeY = this.position.y + this.eyeHeight + (this.bob?.y ?? 0);
    // La cámara nunca entra en techos, vigas ni muros: recorta contra el mundo
    // desde la cintura hasta los ojos (+ margen).
    const w = this._world;
    if (w?.segmentHit) {
      _camA.set(this.position.x, this.position.y + 0.3, this.position.z);
      _camB.set(this.position.x, eyeY + CAM_MARGIN, this.position.z);
      if (w.segmentHit(_camA, _camB, _camHit)) eyeY = Math.max(_camA.y, _camHit.y - CAM_MARGIN);
    }
    this.camera.position.set(this.position.x, eyeY, this.position.z);
    this.camera.rotation.set(this.pitch + this.recoilPitch, this.yaw, this.roll ?? 0);
  }
}
