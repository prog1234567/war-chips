// =============================================================
//  Aviación de ambiente del Modo Historia (src/story/aircraft.js)
//  - Pasadas de avionetas aliadas a baja altura (1 o 2 en formación)
//    con hélices animadas, estela y sonido procedural 3D con efecto Doppler.
//  - Caza o helicóptero lejano ocasional de ambiente.
//  - Respeta reduceShake y libera todos los recursos en dispose().
// =============================================================

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { getAudioCtx, getSfxGain } from '../audio.js';

function randRange(min, max) {
  return min + Math.random() * (max - min);
}

export class StoryAircraft {
  constructor(scene, settings) {
    this.scene = scene;
    this.settings = settings;
    this.active = false;
    this.flights = [];
    this.flybyTimer = 0;
    this.farTimer = 0;

    this._geos = [];
    this._mats = [];
    this._sharedBuilt = false;
  }

  _ensureShared() {
    if (this._sharedBuilt) return;
    this._sharedBuilt = true;
    const g = (geo) => { this._geos.push(geo); return geo; };
    const m = (mat) => { this._mats.push(mat); return mat; };

    this._bodyMat = m(new THREE.MeshStandardMaterial({ color: 0x5d664f, roughness: 0.7 }));
    this._wingMat = m(new THREE.MeshStandardMaterial({ color: 0x7a8268, roughness: 0.75 }));
    this._propMat = m(new THREE.MeshBasicMaterial({ color: 0x222222 }));
    this._trailMat = m(new THREE.MeshBasicMaterial({ color: 0xdddddd, transparent: true, opacity: 0.25 }));

    this._fuselageGeo = g(new THREE.BoxGeometry(0.9, 0.8, 4.2));
    this._wingGeo = g(new THREE.BoxGeometry(6.8, 0.12, 1.1));
    this._tailGeo = g(new THREE.BoxGeometry(2.2, 0.1, 0.6));
    this._finGeo = g(new THREE.BoxGeometry(0.12, 0.9, 0.7));
    this._propGeo = g(new THREE.BoxGeometry(1.7, 0.14, 0.08));
    this._trailGeo = g(new THREE.BoxGeometry(0.14, 0.06, 9.0));
  }

  _createPlaneMesh(scale = 1) {
    this._ensureShared();
    const root = new THREE.Group();
    const body = new THREE.Mesh(this._fuselageGeo, this._bodyMat);
    const wing = new THREE.Mesh(this._wingGeo, this._wingMat);
    wing.position.set(0, 0.2, 0.2);
    const tail = new THREE.Mesh(this._tailGeo, this._wingMat);
    tail.position.set(0, 0.15, -1.8);
    const fin = new THREE.Mesh(this._finGeo, this._bodyMat);
    fin.position.set(0, 0.55, -1.75);

    const prop = new THREE.Mesh(this._propGeo, this._propMat);
    prop.position.set(0, 0, 2.2);

    const trailL = new THREE.Mesh(this._trailGeo, this._trailMat);
    trailL.position.set(-3.1, 0.15, -4.8);
    const trailR = new THREE.Mesh(this._trailGeo, this._trailMat);
    trailR.position.set(3.1, 0.15, -4.8);

    root.add(body, wing, tail, fin, prop, trailL, trailR);
    root.scale.setScalar(scale);
    return { root, prop };
  }

  _startEngineAudio(isJet = false) {
    try {
      const ctx = getAudioCtx();
      const out = getSfxGain();
      if (!ctx || !out || ctx.state === 'suspended') return null;

      const osc = ctx.createOscillator();
      osc.type = isJet ? 'sawtooth' : 'triangle';
      const baseFreq = isJet ? 140 : 68;
      osc.frequency.value = baseFreq;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = isJet ? 520 : 280;

      const gain = ctx.createGain();
      gain.gain.value = 0.0001;

      osc.connect(filter).connect(gain).connect(out);
      osc.start();
      return { osc, filter, gain, baseFreq };
    } catch {
      return null;
    }
  }

  start() {
    this.dispose();
    this.active = true;
    const air = CONFIG.story.air;
    // Primera pasada relativamente pronto para dar vida al mapa
    this.flybyTimer = randRange(18, 34);
    this.farTimer = randRange(air.farIntervalMin, air.farIntervalMax);
  }

  spawnFlyby({ formation = false, isJet = false } = {}) {
    if (!this.active || !this.scene) return;
    const air = CONFIG.story.air;
    const count = formation ? 2 : 1;
    const speed = isJet ? air.jetSpeed : air.planeSpeed;
    const alt = isJet ? air.jetAltitude : air.planeAltitude;
    const ang = Math.random() * Math.PI * 2;
    const dir = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang));
    const right = new THREE.Vector3(-dir.z, 0, dir.x);
    const startDist = 175;
    const lateral = (Math.random() - 0.5) * 60;

    for (let i = 0; i < count; i++) {
      const { root, prop } = this._createPlaneMesh(isJet ? 1.35 : 1.0);
      const offsetLat = lateral + (i === 1 ? 10 : 0);
      const offsetBack = i === 1 ? -11 : 0;
      const startPos = new THREE.Vector3()
        .addScaledVector(dir, -startDist + offsetBack)
        .addScaledVector(right, offsetLat);
      startPos.y = alt + (i === 1 ? 1.5 : 0);

      root.position.copy(startPos);
      root.lookAt(startPos.clone().add(dir));
      this.scene.add(root);

      const audio = i === 0 ? this._startEngineAudio(isJet) : null;
      this.flights.push({
        root,
        prop,
        dir,
        speed,
        life: 0,
        maxLife: (startDist * 2.1) / speed,
        isJet,
        audio,
        prevDist: Infinity,
      });
    }
  }

  update(dt, playerPos) {
    if (!this.active) return;
    const air = CONFIG.story.air;

    this.flybyTimer -= dt;
    if (this.flybyTimer <= 0) {
      this.flybyTimer = randRange(air.flybyIntervalMin, air.flybyIntervalMax);
      this.spawnFlyby({ formation: Math.random() < air.formationChance, isJet: false });
    }

    this.farTimer -= dt;
    if (this.farTimer <= 0) {
      this.farTimer = randRange(air.farIntervalMin, air.farIntervalMax);
      this.spawnFlyby({ formation: false, isJet: true });
    }

    const ctx = getAudioCtx();
    for (let i = this.flights.length - 1; i >= 0; i--) {
      const f = this.flights[i];
      f.life += dt;
      f.root.position.addScaledVector(f.dir, f.speed * dt);
      f.prop.rotation.z += dt * (f.isJet ? 5 : 42);

      // Efecto Doppler y atenuación por distancia 3D
      if (f.audio && playerPos && ctx) {
        const dx = f.root.position.x - playerPos.x;
        const dy = f.root.position.y - playerPos.y;
        const dz = f.root.position.z - playerPos.z;
        const dist = Math.hypot(dx, dy, dz);
        const radialVel = Number.isFinite(f.prevDist) ? (f.prevDist - dist) / Math.max(0.001, dt) : 0;
        f.prevDist = dist;

        // Doppler: velocidad relativa / velocidad del sonido (~340 m/s)
        const doppler = Math.max(0.75, Math.min(1.32, 340 / Math.max(220, 340 - radialVel)));
        const atten = Math.max(0, 1 - dist / 160);
        const vol = (f.isJet ? 0.1 : air.dopplerVolume) * atten * atten;

        try {
          f.audio.osc.frequency.setTargetAtTime(f.audio.baseFreq * doppler, ctx.currentTime, 0.05);
          f.audio.gain.gain.setTargetAtTime(vol, ctx.currentTime, 0.06);
        } catch { /* ignore */ }
      }

      if (f.life >= f.maxLife) {
        this._removeFlight(i);
      }
    }
  }

  _removeFlight(idx) {
    const f = this.flights[idx];
    if (!f) return;
    this.scene?.remove(f.root);
    if (f.audio) {
      try { f.audio.osc.stop(); } catch { /* ignore */ }
      try { f.audio.osc.disconnect(); } catch { /* ignore */ }
      try { f.audio.gain.disconnect(); } catch { /* ignore */ }
    }
    this.flights.splice(idx, 1);
  }

  dispose() {
    this.active = false;
    for (let i = this.flights.length - 1; i >= 0; i--) {
      this._removeFlight(i);
    }
    for (const g of this._geos) g.dispose();
    for (const m of this._mats) m.dispose();
    this._geos.length = 0;
    this._mats.length = 0;
    this._sharedBuilt = false;
  }
}
