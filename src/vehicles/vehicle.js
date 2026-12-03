// =============================================================
//  Vehículos base (src/vehicles/vehicle.js)
//  - Geometría procedural de época (todoterreno/furgoneta militar,
//    camioneta MG y buggy), con ruedas que giran/orientan, suspensión
//    visual, pasajero o tirador.
//  - Física arcade compartida con subpasos anti-túnel y relieve del terreno.
//  - Audio procedural (motor con revoluciones, derrape, choque y claxon).
// =============================================================

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { getAudioCtx, getSfxGain } from '../audio.js';
import * as TX from '../textures.js';
import { createDetailedSoldier } from '../story/models.js';

export function buildVehicleMesh(kind, tracker) {
  const g = (geo) => { tracker.geos.push(geo); return geo; };
  const m = (mat) => { tracker.mats.push(mat); return mat; };
  const t = (tex) => { (tracker.texs ??= []).push(tex); return tex; };

  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);

  const isPlayer = kind === 'uaz_player';
  const isTech = kind === 'technical';
  const isBuggy = kind === 'buggy';

  const bodyCol = isPlayer ? 0x4f6140 : isTech ? 0x6a5f42 : isBuggy ? 0x5c4a36 : 0x56503a;
  const pbr = TX.paintedMetalPBR(bodyCol);
  t(pbr.map); t(pbr.normalMap); t(pbr.roughnessMap); t(pbr.metalnessMap);

  const bodyMat = m(new THREE.MeshStandardMaterial({
    color: 0xe6eadc,
    map: pbr.map,
    normalMap: pbr.normalMap,
    roughnessMap: pbr.roughnessMap,
    metalnessMap: pbr.metalnessMap,
    roughness: 0.78,
    metalness: 0.45,
  }));
  const trimMat = m(new THREE.MeshStandardMaterial({ color: 0x222528, roughness: 0.65, metalness: 0.55 }));
  const glassMat = m(new THREE.MeshStandardMaterial({ color: 0x1a2834, roughness: 0.14, metalness: 0.78 }));
  const tireMat = m(new THREE.MeshStandardMaterial({ color: 0x181817, roughness: 0.92 }));
  const rimMat = m(new THREE.MeshStandardMaterial({ color: 0x686c64, roughness: 0.38, metalness: 0.72 }));
  const lightMat = m(new THREE.MeshBasicMaterial({ color: 0xffe8a8 }));
  const tailMat = m(new THREE.MeshBasicMaterial({ color: 0xcc2418 }));

  const len = isBuggy ? 3.25 : isTech ? 4.45 : 3.95;
  const wid = isBuggy ? 1.78 : 1.98;

  const add = (parent, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, shadow = false) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    if (shadow) mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // Bastidor inferior y pasos de rueda
  add(chassis, g(new RoundedBoxGeometry(wid * 0.88, 0.24, len * 0.96, 1, 0.04)), trimMat, 0, 0.48, 0);
  add(chassis, g(new RoundedBoxGeometry(wid, 0.46, len, 2, 0.06)), bodyMat, 0, 0.72, 0, 0, 0, 0, true);
  // Aletines guardabarros sobre las 4 ruedas
  const wzF = len * 0.34;
  const wzR = -len * 0.34;
  for (const [fx, fz] of [[-wid * 0.52, wzF], [wid * 0.52, wzF], [-wid * 0.52, wzR], [wid * 0.52, wzR]]) {
    add(chassis, g(new RoundedBoxGeometry(0.24, 0.14, 0.92, 1, 0.03)), trimMat, fx, 0.9, fz);
  }

  if (isBuggy) {
    // Jaula tubular real con barras, asientos deportivos y motor trasero expuesto
    const barGeo = g(new THREE.CylinderGeometry(0.04, 0.04, 1.35, 8));
    for (const sx of [-0.68, 0.68]) {
      add(chassis, g(new THREE.CylinderGeometry(0.04, 0.04, 0.92, 8)), trimMat, sx, 1.25, 0.65, -0.45, 0, 0);
      add(chassis, g(new THREE.CylinderGeometry(0.04, 0.04, 0.95, 8)), trimMat, sx, 1.25, -0.78, 0.38, 0, 0);
      add(chassis, barGeo, trimMat, sx, 1.62, -0.06, Math.PI / 2, 0, 0);
    }
    add(chassis, g(new THREE.CylinderGeometry(0.04, 0.04, 1.38, 8).rotateZ(Math.PI / 2)), trimMat, 0, 1.62, 0.46);
    add(chassis, g(new THREE.CylinderGeometry(0.04, 0.04, 1.38, 8).rotateZ(Math.PI / 2)), trimMat, 0, 1.62, -0.58);
    // Barra de focos en techo y bloque motor trasero
    add(chassis, g(new RoundedBoxGeometry(0.95, 0.12, 0.14, 1, 0.02)), trimMat, 0, 1.72, 0.42);
    for (const lx of [-0.3, 0, 0.3]) {
      add(chassis, g(new THREE.CylinderGeometry(0.06, 0.06, 0.08, 8).rotateX(Math.PI / 2)), lightMat, lx, 1.72, 0.49);
    }
    add(chassis, g(new RoundedBoxGeometry(0.92, 0.38, 0.72, 1, 0.04)), trimMat, 0, 1.05, -1.12);
    // Capó delantero inclinado
    add(chassis, g(new RoundedBoxGeometry(wid * 0.78, 0.16, 1.0, 1, 0.04)), bodyMat, 0, 0.95, 1.05, 0.14, 0, 0);
  } else if (isTech) {
    // Camioneta pickup artillada con cabina inclinada, caja trasera y DShK
    add(chassis, g(new RoundedBoxGeometry(wid * 0.94, 0.72, 1.55, 2, 0.08)), bodyMat, 0, 1.28, 0.78, 0, 0, 0, true);
    add(chassis, g(new RoundedBoxGeometry(wid * 0.88, 0.22, 1.0, 2, 0.05)), bodyMat, 0, 1.0, 1.68, 0.08, 0, 0);
    // Parabrisas inclinado y ventanillas laterales
    add(chassis, g(new THREE.BoxGeometry(wid * 0.82, 0.46, 0.06)), glassMat, 0, 1.32, 1.55, -0.22, 0, 0);
    for (const sx of [-1, 1]) {
      add(chassis, g(new THREE.BoxGeometry(0.04, 0.4, 0.78)), glassMat, sx * (wid * 0.47), 1.32, 0.85);
      add(chassis, g(new RoundedBoxGeometry(0.05, 0.18, 0.12, 1, 0.015)), trimMat, sx * (wid * 0.52), 1.24, 1.48); // retrovisor
    }
    // Caja de carga con laterales, portón y barra antivuelco
    add(chassis, g(new RoundedBoxGeometry(0.14, 0.48, 2.25, 1, 0.03)), bodyMat, -wid * 0.45, 1.15, -1.02);
    add(chassis, g(new RoundedBoxGeometry(0.14, 0.48, 2.25, 1, 0.03)), bodyMat, wid * 0.45, 1.15, -1.02);
    add(chassis, g(new RoundedBoxGeometry(wid * 0.92, 0.48, 0.14, 1, 0.03)), bodyMat, 0, 1.15, -2.1);
    // Trípode + ametralladora pesada + escudo
    add(chassis, g(new THREE.CylinderGeometry(0.045, 0.065, 0.82, 8)), trimMat, 0, 1.25, -1.0);
    add(chassis, g(new RoundedBoxGeometry(0.56, 0.42, 0.06, 1, 0.015)), bodyMat, 0, 1.66, -0.78);
    add(chassis, g(new RoundedBoxGeometry(0.14, 0.18, 0.65, 1, 0.02)), trimMat, 0, 1.66, -0.95);
    add(chassis, g(new THREE.CylinderGeometry(0.028, 0.032, 0.95, 8).rotateX(Math.PI / 2)), trimMat, 0, 1.68, -0.25);
  } else {
    // Todoterreno militar UAZ detallado
    const cabLen = isPlayer ? 2.55 : 2.25;
    add(chassis, g(new RoundedBoxGeometry(wid * 0.94, 0.78, cabLen, 2, 0.08)), bodyMat, 0, 1.3, -0.22, 0, 0, 0, true);
    add(chassis, g(new RoundedBoxGeometry(wid * 0.86, 0.1, 1.75, 1, 0.02)), trimMat, 0, 1.73, -0.35); // baca techo
    add(chassis, g(new RoundedBoxGeometry(wid * 0.88, 0.25, 1.05, 2, 0.05)), bodyMat, 0, 1.04, 1.34, 0.06, 0, 0);
    add(chassis, g(new THREE.BoxGeometry(wid * 0.82, 0.46, 0.06)), glassMat, 0, 1.35, isPlayer ? 1.06 : 0.92, -0.18, 0, 0);
    for (const sx of [-1, 1]) {
      add(chassis, g(new THREE.BoxGeometry(0.04, 0.42, 1.45)), glassMat, sx * (wid * 0.47), 1.35, -0.22);
      add(chassis, g(new RoundedBoxGeometry(0.05, 0.2, 0.12, 1, 0.015)), trimMat, sx * (wid * 0.52), 1.26, 0.98);
    }
    // Rueda de repuesto en portón trasero
    add(chassis, g(new THREE.CylinderGeometry(0.35, 0.35, 0.22, 14).rotateX(Math.PI / 2)), tireMat, 0, 0.98, -len * 0.5 - 0.12);
    add(chassis, g(new THREE.CylinderGeometry(0.19, 0.19, 0.24, 10).rotateX(Math.PI / 2)), rimMat, 0, 0.98, -len * 0.5 - 0.12);
  }

  // Parrilla frontal, parachoques delantero/trasero, faros y pilotos
  add(chassis, g(new RoundedBoxGeometry(wid + 0.12, 0.18, 0.22, 1, 0.04)), trimMat, 0, 0.5, len * 0.5 + 0.06);
  add(chassis, g(new RoundedBoxGeometry(wid + 0.08, 0.16, 0.18, 1, 0.03)), trimMat, 0, 0.5, -len * 0.5 - 0.05);
  add(chassis, g(new RoundedBoxGeometry(wid * 0.52, 0.28, 0.08, 1, 0.02)), trimMat, 0, 0.78, len * 0.5 + 0.01);
  for (const sx of [-0.66, 0.66]) {
    add(chassis, g(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 12).rotateX(Math.PI / 2)), lightMat, sx, 0.78, len * 0.5 + 0.02);
    add(chassis, g(new THREE.BoxGeometry(0.22, 0.12, 0.06)), tailMat, sx, 0.76, -len * 0.5 - 0.01);
  }

  // Pasajero aliado detallado (Miller en UAZ) o artillero detallado (en camioneta MG)
  let passenger = null;
  if (isPlayer) {
    passenger = createDetailedSoldier({ geos: tracker.geos, mats: tracker.mats }, {
      uniformColor: 0x4b573b,
      vestColor: 0x353d2a,
      helmetColor: 0x3e4733,
      pose: 'seated',
      hasRifle: false,
    });
    passenger.scale.setScalar(0.85);
    passenger.position.set(-0.42, 0.74, 0.22);
    chassis.add(passenger);
  } else if (isTech) {
    const gunner = createDetailedSoldier({ geos: tracker.geos, mats: tracker.mats }, {
      uniformColor: 0x625a3e,
      vestColor: 0x423d2b,
      helmetColor: 0x4e4833,
      pose: 'seated',
      hasRifle: false,
    });
    gunner.scale.setScalar(0.88);
    gunner.position.set(0, 0.82, -1.28);
    chassis.add(gunner);
  }

  // 4 ruedas todoterreno detalladas con llanta y buje central
  const wheelGeo = g(new THREE.CylinderGeometry(0.41, 0.41, 0.3, 16).rotateZ(Math.PI / 2));
  const rimGeo = g(new THREE.CylinderGeometry(0.23, 0.23, 0.32, 12).rotateZ(Math.PI / 2));
  const hubGeo = g(new THREE.CylinderGeometry(0.09, 0.09, 0.34, 8).rotateZ(Math.PI / 2));
  const wheels = [];
  for (const [wx, wz, front] of [
    [-wid * 0.52, wzF, true],
    [wid * 0.52, wzF, true],
    [-wid * 0.52, wzR, false],
    [wid * 0.52, wzR, false],
  ]) {
    const steerPivot = new THREE.Group();
    steerPivot.position.set(wx, 0.41, wz);
    const spinPivot = new THREE.Group();
    spinPivot.add(
      new THREE.Mesh(wheelGeo, tireMat),
      new THREE.Mesh(rimGeo, rimMat),
      new THREE.Mesh(hubGeo, trimMat)
    );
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
