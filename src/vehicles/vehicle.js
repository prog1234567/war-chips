// =============================================================
//  Vehículos base (src/vehicles/vehicle.js)
//  - Geometría procedural de época (todoterreno/furgoneta militar,
//    camioneta MG y buggy), con ruedas que giran/orientan, suspensión
//    visual, pasajero o tirador.
//  - Física arcade compartida con subpasos anti-túnel y relieve del terreno.
//  - Audio procedural (motor con revoluciones, derrape, choque y claxon).
// =============================================================

import * as THREE from 'three';
import { getAudioCtx, getSfxGain } from '../audio.js';

export function buildVehicleMesh(kind, tracker) {
  const g = (geo) => { tracker.geos.push(geo); return geo; };
  const m = (mat) => { tracker.mats.push(mat); return mat; };

  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);

  const isPlayer = kind === 'uaz_player';
  const isTech = kind === 'technical';
  const isBuggy = kind === 'buggy';

  const bodyCol = isPlayer ? 0x4b5c3d : isTech ? 0x625a3e : isBuggy ? 0x564634 : 0x4f4a36;
  const bodyMat = m(new THREE.MeshStandardMaterial({ color: bodyCol, roughness: 0.78, metalness: 0.18 }));
  const trimMat = m(new THREE.MeshStandardMaterial({ color: 0x26292b, roughness: 0.7, metalness: 0.45 }));
  const glassMat = m(new THREE.MeshStandardMaterial({ color: 0x1a2630, roughness: 0.2, metalness: 0.5 }));
  const tireMat = m(new THREE.MeshStandardMaterial({ color: 0x191918, roughness: 0.92 }));
  const rimMat = m(new THREE.MeshStandardMaterial({ color: 0x555852, roughness: 0.5, metalness: 0.6 }));
  const lightMat = m(new THREE.MeshBasicMaterial({ color: 0xffe4a0 }));

  const len = isBuggy ? 3.2 : isTech ? 4.4 : 3.9;
  const wid = isBuggy ? 1.75 : 1.95;

  // Chasis inferior y carrocería
  const lower = new THREE.Mesh(g(new THREE.BoxGeometry(wid, 0.52, len)), bodyMat);
  lower.position.y = 0.66;
  lower.castShadow = true;
  chassis.add(lower);

  if (isBuggy) {
    // Jaula tubular sencilla
    const cage = new THREE.Mesh(g(new THREE.BoxGeometry(wid * 0.85, 0.68, 1.6)), trimMat);
    cage.position.set(0, 1.24, -0.1);
    chassis.add(cage);
  } else if (isTech) {
    // Cabina delantera + caja trasera con ametralladora
    const cab = new THREE.Mesh(g(new THREE.BoxGeometry(wid * 0.94, 0.72, 1.6)), bodyMat);
    cab.position.set(0, 1.26, 0.85);
    cab.castShadow = true;
    const bedSideL = new THREE.Mesh(g(new THREE.BoxGeometry(0.14, 0.45, 2.2)), bodyMat);
    bedSideL.position.set(-wid * 0.45, 1.12, -1.0);
    const bedSideR = new THREE.Mesh(g(new THREE.BoxGeometry(0.14, 0.45, 2.2)), bodyMat);
    bedSideR.position.set(wid * 0.45, 1.12, -1.0);
    const wind = new THREE.Mesh(g(new THREE.BoxGeometry(wid * 0.82, 0.42, 0.08)), glassMat);
    wind.position.set(0, 1.3, 1.66);
    chassis.add(cab, bedSideL, bedSideR, wind);
  } else {
    // Todoterreno / furgoneta militar UAZ
    const cab = new THREE.Mesh(g(new THREE.BoxGeometry(wid * 0.94, 0.76, isPlayer ? 2.6 : 2.3)), bodyMat);
    cab.position.set(0, 1.28, -0.2);
    cab.castShadow = true;
    const hood = new THREE.Mesh(g(new THREE.BoxGeometry(wid * 0.9, 0.25, 1.0)), bodyMat);
    hood.position.set(0, 1.0, 1.3);
    const wind = new THREE.Mesh(g(new THREE.BoxGeometry(wid * 0.82, 0.45, 0.08)), glassMat);
    wind.position.set(0, 1.32, isPlayer ? 1.1 : 0.95);
    chassis.add(cab, hood, wind);
  }

  // Parachoques y faros (+Z es delante del vehículo)
  const bumper = new THREE.Mesh(g(new THREE.BoxGeometry(wid + 0.1, 0.2, 0.2)), trimMat);
  bumper.position.set(0, 0.5, len * 0.5 + 0.06);
  chassis.add(bumper);
  for (const sx of [-0.65, 0.65]) {
    const hl = new THREE.Mesh(g(new THREE.BoxGeometry(0.22, 0.14, 0.08)), lightMat);
    hl.position.set(sx, 0.76, len * 0.5 + 0.02);
    chassis.add(hl);
  }

  // Pasajero aliado (en vehículo del jugador) o tirador enemigo
  let passenger = null;
  if (isPlayer) {
    passenger = new THREE.Group();
    const uMat = m(new THREE.MeshStandardMaterial({ color: 0x4b573b, roughness: 0.9 }));
    const hMat = m(new THREE.MeshStandardMaterial({ color: 0x3e4733, roughness: 0.8 }));
    const sMat = m(new THREE.MeshStandardMaterial({ color: 0xc29a76, roughness: 0.8 }));
    const torso = new THREE.Mesh(g(new THREE.BoxGeometry(0.38, 0.46, 0.24)), uMat);
    torso.position.y = 0.23;
    const head = new THREE.Mesh(g(new THREE.BoxGeometry(0.22, 0.22, 0.22)), sMat);
    head.position.y = 0.58;
    const helmet = new THREE.Mesh(g(new THREE.BoxGeometry(0.26, 0.14, 0.26)), hMat);
    helmet.position.y = 0.68;
    passenger.add(torso, head, helmet);
    passenger.position.set(-0.42, 0.94, 0.25); // copiloto
    chassis.add(passenger);
  } else if (isTech) {
    const gMat = m(new THREE.MeshStandardMaterial({ color: 0x625a3e, roughness: 0.9 }));
    const gunner = new THREE.Mesh(g(new THREE.BoxGeometry(0.4, 0.75, 0.28)), gMat);
    gunner.position.set(0, 1.35, -1.0);
    const mg = new THREE.Mesh(g(new THREE.BoxGeometry(0.1, 0.12, 1.1)), trimMat);
    mg.position.set(0, 1.62, -0.5);
    chassis.add(gunner, mg);
  }

  // 4 ruedas con pivote de dirección en las delanteras
  const wheelGeo = g(new THREE.CylinderGeometry(0.4, 0.4, 0.28, 12).rotateZ(Math.PI / 2));
  const rimGeo = g(new THREE.CylinderGeometry(0.22, 0.22, 0.3, 8).rotateZ(Math.PI / 2));
  const wheels = [];
  const wzF = len * 0.34;
  const wzR = -len * 0.34;
  for (const [wx, wz, front] of [
    [-wid * 0.52, wzF, true],
    [wid * 0.52, wzF, true],
    [-wid * 0.52, wzR, false],
    [wid * 0.52, wzR, false],
  ]) {
    const steerPivot = new THREE.Group();
    steerPivot.position.set(wx, 0.4, wz);
    const spinPivot = new THREE.Group();
    const tire = new THREE.Mesh(wheelGeo, tireMat);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    spinPivot.add(tire, rim);
    steerPivot.add(spinPivot);
    root.add(steerPivot);
    wheels.push({ steerPivot, spinPivot, front });
  }

  return { root, chassis, wheels, passenger };
}

/**
 * Física arcade compartida con subpasos anti-túnel, agarre/derrape,
 * relieve del terreno, saltos en crestas y restricción del canal por el puente.
 */
export function stepVehiclePhysics(v, dt, world, cfg, controls, onCrash = null) {
  const { throttle = 0, steer = 0, handbrake = false, turbo = false } = controls;

  // Descomponer velocidad actual en avance (forward) y lateral (drift)
  const fx = Math.sin(v.yaw);
  const fz = Math.cos(v.yaw);
  const rx = fz;
  const rz = -fx;

  let vFwd = v.vel.x * fx + v.vel.z * fz;
  let vLat = v.vel.x * rx + v.vel.z * rz;

  const maxSpd = cfg.maxSpeed * (turbo ? (cfg.turboSpeedMul ?? 1.35) : 1);
  if (throttle > 0) {
    vFwd += throttle * cfg.accel * (turbo ? 1.45 : 1) * dt;
  } else if (throttle < 0) {
    if (vFwd > 1.5) vFwd -= cfg.brakeDecel * dt;
    else vFwd += throttle * cfg.accel * 0.75 * dt;
  } else {
    vFwd *= Math.exp(-(cfg.drag ?? 3.0) * dt);
  }
  if (handbrake) vFwd *= Math.exp(-3.5 * dt);
  vFwd = Math.max(-(cfg.reverseMaxSpeed ?? 12), Math.min(maxSpd, vFwd));

  // Giro proporcional a la velocidad (invertido marcha atrás)
  const speedNorm = Math.min(1, Math.abs(vFwd) / 6);
  const dirSign = vFwd >= -0.2 ? 1 : -1;
  const turnBoost = handbrake ? 1.35 : 1.0;
  v.yaw += steer * (cfg.turnSpeed ?? 2.3) * speedNorm * dirSign * turnBoost * dt;

  // Agarre lateral: alto normalmente, bajo al derrapar con freno de mano
  const grip = handbrake ? (cfg.handbrakeGrip ?? 0.34) : (cfg.normalGrip ?? 0.88);
  vLat *= Math.exp(-grip * 10 * dt);

  // Reconstruir velocidad mundo
  const nfx = Math.sin(v.yaw), nfz = Math.cos(v.yaw);
  const nrx = nfz, nrz = -nfx;
  v.vel.x = nfx * vFwd + nrx * vLat;
  v.vel.z = nfz * vFwd + nrz * vLat;

  const dx = v.vel.x * dt;
  const dz = v.vel.z * dt;
  const preX = v.pos.x;
  const preZ = v.pos.z;

  // Colisión con subpasos (nunca atraviesa muros/casas/árboles/rocas)
  world.moveCircle(v.pos, dx, dz, cfg.radius ?? 1.65, v.pos.y, cfg.height ?? 1.8);

  // Restricción del canal seco (x ≈ 64): solo cruzar por el puente (z ≈ -4)
  if (world.currentMap?.id === 'steppe_village') {
    const inCanalX = Math.abs(v.pos.x - 64) < 4.5;
    const onBridge = Math.abs(v.pos.z + 4) < 3.6;
    if (inCanalX && !onBridge && v.pos.y < 0.25) {
      v.pos.x = preX < 64 ? 59.4 : 68.6;
      v.vel.x *= -0.3;
    }
  }

  // Detectar choque fuerte contra obstáculo
  const expectedX = preX + dx;
  const expectedZ = preZ + dz;
  const blockedDist = Math.hypot(v.pos.x - expectedX, v.pos.z - expectedZ);
  if (blockedDist > 0.04) {
    const impactSpeed = Math.hypot(v.vel.x, v.vel.z);
    const nx = (v.pos.x - expectedX) / blockedDist;
    const nz = (v.pos.z - expectedZ) / blockedDist;
    const dot = v.vel.x * nx + v.vel.z * nz;
    if (dot < 0) {
      const rest = cfg.bounceRestitution ?? 0.32;
      v.vel.x -= (1 + rest) * dot * nx;
      v.vel.z -= (1 + rest) * dot * nz;
      v.vel.multiplyScalar(0.65);
    }
    if (impactSpeed > (cfg.crashDamageThreshold ?? 12)) {
      onCrash?.(impactSpeed);
    }
  }

  // Relieve del terreno + pequeños saltos en crestas + rebote de suspensión
  const groundY = world.rampHeightAt(v.pos.x, v.pos.z);
  const wasAir = !v.grounded;
  v.velY -= (cfg.gravity ?? 26) * dt;
  v.pos.y += v.velY * dt;
  if (v.pos.y <= groundY) {
    if (wasAir && v.velY < -4) {
      v.suspBounce = Math.min(0.28, -v.velY * 0.025);
    }
    v.pos.y = groundY;
    v.velY = 0;
    v.grounded = true;
  } else if (v.pos.y - groundY > 0.18) {
    v.grounded = false;
  }

  // Inclinación visual según pendiente, giro y aceleración
  const hFwd = world.rampHeightAt(v.pos.x + nfx * 1.4, v.pos.z + nfz * 1.4);
  const hBack = world.rampHeightAt(v.pos.x - nfx * 1.4, v.pos.z - nfz * 1.4);
  const slopePitch = Math.atan2(hBack - hFwd, 2.8);

  v.speed = vFwd;
  v.drift = Math.abs(vLat);
  v.slopePitch = slopePitch;
  v.suspBounce *= Math.exp(-9 * dt);
}

export class VehicleAudio {
  constructor() {
    this.started = false;
    this.engOsc = null;
    this.engGain = null;
    this.skidGain = null;
    this.skidSrc = null;
  }

  start() {
    if (this.started) return;
    try {
      const ctx = getAudioCtx();
      const out = getSfxGain();
      if (!ctx || !out || ctx.state === 'suspended') return;

      this.engOsc = ctx.createOscillator();
      this.engOsc.type = 'sawtooth';
      this.engOsc.frequency.value = 48;
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = 210;
      this.engGain = ctx.createGain();
      this.engGain.gain.value = 0.06;
      this.engOsc.connect(filt).connect(this.engGain).connect(out);
      this.engOsc.start();

      // Ruido filtrado para derrape
      const len = ctx.sampleRate;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.skidSrc = ctx.createBufferSource();
      this.skidSrc.buffer = buf;
      this.skidSrc.loop = true;
      const skidFilt = ctx.createBiquadFilter();
      skidFilt.type = 'bandpass';
      skidFilt.frequency.value = 1250;
      skidFilt.Q.value = 3.0;
      this.skidGain = ctx.createGain();
      this.skidGain.gain.value = 0;
      this.skidSrc.connect(skidFilt).connect(this.skidGain).connect(out);
      this.skidSrc.start();

      this.started = true;
    } catch { /* ignore */ }
  }

  update(speedAbs, drift, turbo) {
    if (!this.started) return;
    try {
      const ctx = getAudioCtx();
      if (!ctx) return;
      const t = ctx.currentTime;
      const rpmFreq = 44 + speedAbs * 2.8 + (turbo ? 24 : 0);
      this.engOsc?.frequency.setTargetAtTime(rpmFreq, t, 0.05);
      this.engGain?.gain.setTargetAtTime(0.05 + Math.min(0.09, speedAbs * 0.003), t, 0.05);
      const skidVol = drift > 3.5 && speedAbs > 5 ? Math.min(0.11, (drift - 3.5) * 0.014) : 0;
      this.skidGain?.gain.setTargetAtTime(skidVol, t, 0.04);
    } catch { /* ignore */ }
  }

  playHorn() {
    try {
      const ctx = getAudioCtx();
      const out = getSfxGain();
      if (!ctx || !out || ctx.state === 'suspended') return;
      const t = ctx.currentTime;
      for (const f of [340, 425]) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = f;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.07, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
        osc.connect(g).connect(out);
        osc.start(t);
        osc.stop(t + 0.3);
      }
    } catch { /* ignore */ }
  }

  playCrash(strength = 1) {
    try {
      const ctx = getAudioCtx();
      const out = getSfxGain();
      if (!ctx || !out || ctx.state === 'suspended') return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(110, t);
      osc.frequency.exponentialRampToValueAtTime(32, t + 0.22);
      const g = ctx.createGain();
      g.gain.setValueAtTime(Math.min(0.35, 0.14 * strength), t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(g).connect(out);
      osc.start(t);
      osc.stop(t + 0.25);
    } catch { /* ignore */ }
  }

  dispose() {
    try { this.engOsc?.stop(); this.engOsc?.disconnect(); } catch { /* ignore */ }
    try { this.skidSrc?.stop(); this.skidSrc?.disconnect(); } catch { /* ignore */ }
    this.engOsc = this.skidSrc = this.engGain = this.skidGain = null;
    this.started = false;
  }
}
