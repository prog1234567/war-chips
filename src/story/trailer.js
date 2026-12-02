// =============================================================
//  Tráiler introductorio en tiempo real (src/story/trailer.js)
//  Cinemática Three.js (~46 s) + Web Audio procedural + subtítulos.
//  Respeta reduceFlashes y reduceShake, se salta con Espacio/Esc
//  y libera todos sus recursos GPU/Audio al terminar o salir.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { getAudioCtx, getSfxGain, getMusicGain, initAudio } from '../audio.js';
import { getFaction } from './factions.js';
import { storyDialogue } from './dialogue.js';

function createLowPolySoldier(matUniform, matVest, matHelmet, matSkin) {
  const g = new THREE.Group();
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.52, 0.26), matVest);
  torso.position.y = 0.72;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.24), matSkin);
  head.position.y = 1.12;
  const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.28), matHelmet);
  helmet.position.y = 1.22;
  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.45, 0.18), matUniform);
  legL.position.set(-0.11, 0.32, 0.18);
  legL.rotation.x = -Math.PI / 2.4;
  const legR = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.45, 0.18), matUniform);
  legR.position.set(0.11, 0.32, 0.18);
  legR.rotation.x = -Math.PI / 2.4;
  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.42, 0.13), matUniform);
  armL.position.set(-0.27, 0.72, 0.1);
  armL.rotation.x = -0.5;
  const armR = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.42, 0.13), matUniform);
  armR.position.set(0.27, 0.72, 0.1);
  armR.rotation.x = -0.5;
  g.add(torso, head, helmet, legL, legR, armL, armR);
  return g;
}

class TrailerAudio {
  constructor() {
    this.nodes = [];
    this.started = false;
    this.alarmOn = false;
    this.alarmOsc = null;
    this.alarmGain = null;
    this.rotorGain = null;
    this.windGain = null;
    this.musicGain = null;
    this.tinnitusGain = null;
    this._noiseBuf = null;
  }

  _makeNoiseBuffer(ctx) {
    if (this._noiseBuf) return this._noiseBuf;
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this._noiseBuf = buf;
    return buf;
  }

  start() {
    if (this.started) return;
    try {
      initAudio();
      const ctx = getAudioCtx();
      const sfxOut = getSfxGain();
      const musOut = getMusicGain();
      if (!ctx || !sfxOut || !musOut) return;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});

      const t = ctx.currentTime;
      const noiseBuf = this._makeNoiseBuffer(ctx);

      // Rotores (ruido paso-bajo modulado por LFO ~11 Hz)
      const rotorSrc = ctx.createBufferSource();
      rotorSrc.buffer = noiseBuf;
      rotorSrc.loop = true;
      const rotorFilter = ctx.createBiquadFilter();
      rotorFilter.type = 'lowpass';
      rotorFilter.frequency.value = 180;
      const rotorLfo = ctx.createOscillator();
      rotorLfo.frequency.value = 11.5;
      const rotorLfoGain = ctx.createGain();
      rotorLfoGain.gain.value = 0.08;
      this.rotorGain = ctx.createGain();
      this.rotorGain.gain.setValueAtTime(0.01, t);
      this.rotorGain.gain.linearRampToValueAtTime(0.22, t + 1.5);
      rotorLfo.connect(rotorLfoGain).connect(this.rotorGain.gain);
      rotorSrc.connect(rotorFilter).connect(this.rotorGain).connect(sfxOut);
      rotorSrc.start(t);
      rotorLfo.start(t);

      // Viento exterior
      const windSrc = ctx.createBufferSource();
      windSrc.buffer = noiseBuf;
      windSrc.loop = true;
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 420;
      windFilter.Q.value = 0.9;
      this.windGain = ctx.createGain();
      this.windGain.gain.value = 0.04;
      windSrc.connect(windFilter).connect(this.windGain).connect(sfxOut);
      windSrc.start(t);

      // Música tensa (dron grave + pulso)
      const drone = ctx.createOscillator();
      drone.type = 'sawtooth';
      drone.frequency.value = 55; // La1
      const droneFilter = ctx.createBiquadFilter();
      droneFilter.type = 'lowpass';
      droneFilter.frequency.value = 160;
      this.musicGain = ctx.createGain();
      this.musicGain.gain.setValueAtTime(0.001, t);
      this.musicGain.gain.linearRampToValueAtTime(0.14, t + 3.0);
      drone.connect(droneFilter).connect(this.musicGain).connect(musOut);
      drone.start(t);

      // Alarma de cabina (se activa al impacto)
      this.alarmOsc = ctx.createOscillator();
      this.alarmOsc.type = 'square';
      this.alarmOsc.frequency.value = 720;
      this.alarmGain = ctx.createGain();
      this.alarmGain.gain.value = 0;
      this.alarmOsc.connect(this.alarmGain).connect(sfxOut);
      this.alarmOsc.start(t);

      // Zumbido de oídos tras el choque
      const tinOsc = ctx.createOscillator();
      tinOsc.type = 'sine';
      tinOsc.frequency.value = 3150;
      this.tinnitusGain = ctx.createGain();
      this.tinnitusGain.gain.value = 0;
      tinOsc.connect(this.tinnitusGain).connect(sfxOut);
      tinOsc.start(t);

      this.nodes.push(rotorSrc, rotorLfo, windSrc, drone, this.alarmOsc, tinOsc);
      this.started = true;
    } catch {
      // Si el navegador bloquea audio antes de gesto, la cinemática sigue sin fallar
    }
  }

  playExplosion(heavy = false) {
    try {
      const ctx = getAudioCtx();
      const sfxOut = getSfxGain();
      if (!ctx || !sfxOut || !this._noiseBuf) return;
      const t = ctx.currentTime;

      const src = ctx.createBufferSource();
      src.buffer = this._noiseBuf;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(heavy ? 650 : 900, t);
      filter.frequency.exponentialRampToValueAtTime(75, t + (heavy ? 2.2 : 1.4));
      const g = ctx.createGain();
      g.gain.setValueAtTime(heavy ? 0.55 : 0.4, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + (heavy ? 2.3 : 1.5));
      src.connect(filter).connect(g).connect(sfxOut);
      src.start(t);
      src.stop(t + 2.4);

      // Golpe subgrave
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(heavy ? 110 : 140, t);
      sub.frequency.exponentialRampToValueAtTime(28, t + 0.6);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.45, t);
      sg.gain.exponentialRampToValueAtTime(0.001, t + 0.65);
      sub.connect(sg).connect(sfxOut);
      sub.start(t);
      sub.stop(t + 0.7);
    } catch { /* ignore */ }
  }

  update(time) {
    if (!this.started) return;
    try {
      const ctx = getAudioCtx();
      if (!ctx) return;
      const t = ctx.currentTime;

      // Viento más fuerte en planos exteriores (12-22 s)
      if (this.windGain) {
        const ext = time >= 12 && time < 22 ? 0.14 : (time >= 31.5 ? 0.01 : 0.04);
        this.windGain.gain.setTargetAtTime(ext, t, 0.2);
      }
      // Rotores se apagan en el choque
      if (this.rotorGain && time >= 31.5) {
        this.rotorGain.gain.setTargetAtTime(0, t, 0.08);
      }
      // Alarma intermitente entre 22.5s y 31.5s
      if (this.alarmGain && this.alarmOsc) {
        if (time >= 22.5 && time < 31.5) {
          const pulse = Math.sin(time * 10) > 0 ? 0.09 : 0.01;
          this.alarmGain.gain.setTargetAtTime(pulse, t, 0.02);
          this.alarmOsc.frequency.setTargetAtTime(Math.sin(time * 5) > 0 ? 780 : 620, t, 0.02);
        } else {
          this.alarmGain.gain.setTargetAtTime(0, t, 0.05);
        }
      }
      // Zumbido de oídos tras el choque (31.6s - 39.5s)
      if (this.tinnitusGain) {
        if (time >= 31.6 && time < 39.5) {
          const fade = Math.max(0, 1 - (time - 31.6) / 7.8);
          this.tinnitusGain.gain.setTargetAtTime(0.055 * fade, t, 0.1);
        } else {
          this.tinnitusGain.gain.setTargetAtTime(0, t, 0.1);
        }
      }
      if (this.musicGain && time >= 31.5 && time < 39) {
        this.musicGain.gain.setTargetAtTime(0.03, t, 0.2);
      } else if (this.musicGain && time >= 39) {
        this.musicGain.gain.setTargetAtTime(0.16, t, 0.5);
      }
    } catch { /* ignore */ }
  }

  dispose() {
    for (const n of this.nodes) {
      try { n.stop?.(); } catch { /* ignore */ }
      try { n.disconnect?.(); } catch { /* ignore */ }
    }
    this.nodes.length = 0;
    this.started = false;
  }
}

export class StoryTrailer {
  /**
   * @param {{ settings: any, onDone: (skipped: boolean) => void, onError?: (err: any) => void }} opts
   */
  constructor({ settings, onDone, onError }) {
    this.settings = settings;
    this.onDone = onDone;
    this.onError = onError;
    this.duration = CONFIG.story.trailer.duration;
    this.time = 0;
    this.active = false;
    this.finished = false;
    this._cueIdx = 0;
    this._hitTriggered = false;
    this._crashTriggered = false;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.05, 600);
    this.audio = new TrailerAudio();

    this._geos = [];
    this._mats = [];
    this._smoke = [];
    this._clouds = [];
    this._overlay = null;
    this._titleEl = null;
    this._fadeEl = null;
    this._flashEl = null;
    this._onKey = null;

    this._buildScene();
    this._buildUI();
  }

  _trackGeo(g) { this._geos.push(g); return g; }
  _trackMat(m) { this._mats.push(m); return m; }

  _buildScene() {
    this.scene.background = new THREE.Color(0x2d1e24);
    this.scene.fog = new THREE.FogExp2(0x6e4332, 0.006);

    const hemi = new THREE.HemisphereLight(0x8899bb, 0x3a281d, 0.75);
    const sun = new THREE.DirectionalLight(0xff8e4f, 2.2);
    sun.position.set(-60, 22, -80);
    this.scene.add(hemi, sun);

    // --- Estepa y montañas ---
    const groundMat = this._trackMat(new THREE.MeshStandardMaterial({ color: 0x6b563c, roughness: 0.96 }));
    const ground = new THREE.Mesh(this._trackGeo(new THREE.PlaneGeometry(900, 900)), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -45;
    this.scene.add(ground);

    const mtnMat = this._trackMat(new THREE.MeshStandardMaterial({ color: 0x3b2d29, roughness: 0.95 }));
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2;
      const d = 140 + (i % 4) * 35;
      const h = 28 + (i % 5) * 14;
      const r = 34 + (i % 3) * 14;
      const m = new THREE.Mesh(this._trackGeo(new THREE.ConeGeometry(r, h, 6)), mtnMat);
      m.position.set(Math.cos(a) * d, -45 + h * 0.45, Math.sin(a) * d);
      this.scene.add(m);
    }

    // Nubes bajas
    const cloudMat = this._trackMat(new THREE.MeshBasicMaterial({ color: 0xd98a64, transparent: true, opacity: 0.35 }));
    for (let i = 0; i < 18; i++) {
      const c = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(16 + (i % 3) * 8, 2.2, 10)), cloudMat);
      c.position.set((Math.random() - 0.5) * 260, -10 + Math.random() * 25, -180 + i * 22);
      this.scene.add(c);
      this._clouds.push(c);
    }

    // --- Helicóptero de transporte (interior + exterior) ---
    this.heli = new THREE.Group();
    this.scene.add(this.heli);

    const hullMat = this._trackMat(new THREE.MeshStandardMaterial({ color: 0x3f4738, roughness: 0.75, metalness: 0.3 }));
    const darkMat = this._trackMat(new THREE.MeshStandardMaterial({ color: 0x1e2226, roughness: 0.8, metalness: 0.4 }));
    const interiorMat = this._trackMat(new THREE.MeshStandardMaterial({ color: 0x262a2e, roughness: 0.88 }));

    // Suelo, techo y mamparos de cabina (para plano interior)
    const floor = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(2.6, 0.14, 5.4)), interiorMat);
    floor.position.y = -0.85;
    const roof = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(2.6, 0.18, 5.4)), hullMat);
    roof.position.y = 1.15;
    const sideL = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(0.14, 2.0, 5.4)), hullMat);
    sideL.position.set(-1.3, 0.15, 0);
    const sideR = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(0.14, 2.0, 3.2)), hullMat);
    sideR.position.set(1.3, 0.15, -0.8); // puerta lateral abierta a la derecha
    const nose = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(2.4, 1.7, 1.8)), hullMat);
    nose.position.set(0, 0.05, -3.4);
    const tailBoom = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(0.65, 0.65, 5.2)), hullMat);
    tailBoom.position.set(0, 0.45, 5.0);
    const tailFin = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(0.18, 1.4, 0.9)), hullMat);
    tailFin.position.set(0, 1.0, 7.3);
    this.heli.add(floor, roof, sideL, sideR, nose, tailBoom, tailFin);

    // Rotores
    this.mainRotor = new THREE.Group();
    this.mainRotor.position.set(0, 1.38, 0);
    const b1 = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(9.5, 0.05, 0.32)), darkMat);
    const b2 = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(0.32, 0.05, 9.5)), darkMat);
    this.mainRotor.add(b1, b2);
    this.heli.add(this.mainRotor);

    this.tailRotor = new THREE.Group();
    this.tailRotor.position.set(0.2, 1.15, 7.4);
    const tb = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(0.05, 1.6, 0.14)), darkMat);
    this.tailRotor.add(tb);
    this.heli.add(this.tailRotor);

    // Luz roja interior de cabina
    this.cabinLight = new THREE.PointLight(0xff2a1a, 3.5, 6);
    this.cabinLight.position.set(0, 0.85, -0.5);
    this.heli.add(this.cabinLight);

    // Soldados sentados (facción US)
    const us = getFaction('us');
    const uMat = this._trackMat(new THREE.MeshStandardMaterial({ color: us.colors.uniform, roughness: 0.9 }));
    const vMat = this._trackMat(new THREE.MeshStandardMaterial({ color: us.colors.vest, roughness: 0.85 }));
    const hMat = this._trackMat(new THREE.MeshStandardMaterial({ color: us.colors.helmet, roughness: 0.8 }));
    const sMat = this._trackMat(new THREE.MeshStandardMaterial({ color: 0xc99c7a, roughness: 0.8 }));
    for (const [sx, sz, ry] of [
      [-0.82, -1.2, Math.PI / 2],
      [-0.82, 0.1, Math.PI / 2],
      [-0.82, 1.3, Math.PI / 2],
      [0.82, -1.1, -Math.PI / 2],
    ]) {
      const sol = createLowPolySoldier(uMat, vMat, hMat, sMat);
      sol.position.set(sx, -0.78, sz);
      sol.rotation.y = ry;
      this.heli.add(sol);
    }

    // Misil antiaéreo (oculto hasta t=19s)
    const missileMat = this._trackMat(new THREE.MeshBasicMaterial({ color: 0xffaa33 }));
    this.missile = new THREE.Mesh(this._trackGeo(new THREE.ConeGeometry(0.18, 1.1, 6)), missileMat);
    this.missile.visible = false;
    this.scene.add(this.missile);

    // Partículas de humo en cabina y cola
    const smokeMat = this._trackMat(new THREE.MeshBasicMaterial({ color: 0x333333, transparent: true, opacity: 0.55 }));
    const smokeGeo = this._trackGeo(new THREE.DodecahedronGeometry(0.35, 0));
    for (let i = 0; i < 24; i++) {
      const sp = new THREE.Mesh(smokeGeo, smokeMat);
      sp.visible = false;
      this.scene.add(sp);
      this._smoke.push({ mesh: sp, life: 0, vel: new THREE.Vector3() });
    }
  }

  _buildUI() {
    const root = document.createElement('div');
    root.id = 'story-trailer-overlay';
    root.className = 'story-trailer-overlay';
    root.innerHTML = `
      <div class="st-fade" id="st-fade"></div>
      <div class="st-flash" id="st-flash"></div>
      <div class="st-title hidden" id="st-title">
        <div class="st-kicker">WAR CHIPS · MODO HISTORIA</div>
        <h1>CAPÍTULO 1: TERRITORIO ENEMIGO</h1>
        <p>MISIÓN: LA CASA</p>
      </div>
      <button type="button" class="st-skip" id="st-skip">[ESPACIO / ESC] SALTAR TRÁILER ▸</button>
    `;
    document.body.appendChild(root);
    this._overlay = root;
    this._fadeEl = root.querySelector('#st-fade');
    this._flashEl = root.querySelector('#st-flash');
    this._titleEl = root.querySelector('#st-title');
    root.querySelector('#st-skip')?.addEventListener('click', () => this.finish(true));

    this._onKey = (e) => {
      if (!this.active) return;
      if (CONFIG.story.trailer.skipKeys.includes(e.code)) {
        e.preventDefault();
        this.finish(true);
      }
    };
    window.addEventListener('keydown', this._onKey);
  }

  start() {
    this.active = true;
    this.time = 0;
    this._cueIdx = 0;
    this.audio.start();
    this._cues = [
      { t: 1.4, line: { speaker: 'PILOTO (RADIO)', faction: 'us', radio: true, text: 'Equipo Bravo, entrando en espacio aéreo hostil. Dos minutos para zona de salto.', duration: 4.8 } },
      { t: 6.8, line: { speaker: 'CAPITÁN (RADIO)', faction: 'us', radio: true, text: 'Comprobad cargadores. Nadie se queda atrás.', duration: 4.2 } },
      { t: 13.8, line: { speaker: 'COPILOTO (RADIO)', faction: 'us', radio: true, text: 'Contacto de radar al sur... ¡Batería antiaérea!', duration: 4.0 } },
      { t: 22.8, line: { speaker: 'PILOTO (RADIO)', faction: 'us', radio: true, text: '¡Nos han dado! ¡Perdemos altura! ¡Sujetaos!', duration: 4.2 } },
      { t: 27.6, line: { speaker: 'CAPITÁN (RADIO)', faction: 'us', radio: true, text: '¡Impacto inminente! ¡Bravo-2, prepárate—!', duration: 3.6 } },
    ];
  }

  update(dt) {
    if (!this.active || this.finished) return;
    try {
      this.time += dt;
      const t = this.time;
      const reduceShake = Boolean(this.settings?.get('reduceShake'));
      const reduceFlashes = Boolean(this.settings?.get('reduceFlashes'));
      const shakeMul = reduceShake ? 0.15 : 1.0;

      this.audio.update(t);

      // Subtítulos sincronizados
      while (this._cueIdx < this._cues.length && t >= this._cues[this._cueIdx].t) {
        storyDialogue.show(this._cues[this._cueIdx].line);
        this._cueIdx++;
      }
      storyDialogue.update(dt);

      // Rotores y nubes
      const rotorSpeed = t < 31.5 ? 24 : Math.max(0, 24 - (t - 31.5) * 6);
      this.mainRotor.rotation.y += dt * rotorSpeed;
      this.tailRotor.rotation.x += dt * rotorSpeed * 1.4;
      for (const c of this._clouds) {
        c.position.z += dt * 36;
        if (c.position.z > 180) c.position.z = -200;
      }

      // Alarma luminosa tras impacto
      if (t >= 22.5 && t < 31.5) {
        const pulse = reduceFlashes ? 2.0 : (Math.sin(t * 14) > 0 ? 7.5 : 0.8);
        this.cabinLight.intensity = pulse;
      } else {
        this.cabinLight.intensity = 3.2;
      }

      // Misil acercándose (19.5s - 22.5s)
      if (t >= 19.5 && t < 22.5) {
        const p = (t - 19.5) / 3.0;
        this.missile.visible = true;
        this.missile.position.set(22 * (1 - p), -18 * (1 - p) + 0.4, 24 * (1 - p) + 3.5);
        this.missile.lookAt(0, 0.4, 3.5);
      } else {
        this.missile.visible = false;
      }

      // Evento de impacto (22.5s)
      if (!this._hitTriggered && t >= 22.5) {
        this._hitTriggered = true;
        this.audio.playExplosion(false);
        if (this._flashEl && !reduceFlashes) {
          this._flashEl.style.opacity = '0.85';
          setTimeout(() => { if (this._flashEl) this._flashEl.style.opacity = '0'; }, 180);
        }
      }

      // Humo tras impacto
      if (t >= 22.5 && t < 31.5) {
        for (const s of this._smoke) {
          if (s.life <= 0 && Math.random() < 0.35) {
            s.life = 1.1;
            s.mesh.visible = true;
            s.mesh.position.set((Math.random() - 0.5) * 1.4, -0.2 + Math.random() * 0.6, (Math.random() - 0.5) * 2.5);
            s.vel.set((Math.random() - 0.5) * 1.5, 0.8, 3.5);
          }
          if (s.life > 0) {
            s.life -= dt;
            s.mesh.position.addScaledVector(s.vel, dt);
            s.mesh.scale.setScalar(1 + (1.1 - s.life) * 1.4);
            if (s.life <= 0) s.mesh.visible = false;
          }
        }
      }

      // Movimiento del helicóptero + cámara por escenas
      if (t < 12.0) {
        // Escena 1: Interior cabina
        this.heli.rotation.set(Math.sin(t * 0.9) * 0.03, 0, Math.cos(t * 0.7) * 0.04);
        this.camera.position.set(
          0.1 + (Math.random() - 0.5) * 0.025 * shakeMul,
          0.35 + (Math.random() - 0.5) * 0.025 * shakeMul,
          1.45
        );
        this.camera.lookAt(0, 0.25, -1.6);
      } else if (t < 22.5) {
        // Escena 2: Exterior sobre la estepa
        const k = (t - 12.0) / 10.5;
        this.heli.rotation.set(-0.06, 0, Math.sin(t * 0.8) * 0.05);
        this.camera.position.set(8 - k * 3.5, 2.2 - k * 1.0, -7.5 + k * 13.0);
        this.camera.lookAt(0, 0.2, 0.5);
      } else if (t < 31.5) {
        // Escena 3: Impacto y caída en espiral dentro de cabina
        const k = (t - 22.5) / 9.0;
        this.heli.rotation.set(0.25 * k, k * 1.8, Math.sin(t * 5) * 0.35);
        const amp = (0.09 + k * 0.08) * shakeMul;
        this.camera.position.set(
          (Math.random() - 0.5) * amp,
          0.32 + (Math.random() - 0.5) * amp,
          1.25
        );
        this.camera.lookAt(Math.sin(t * 3) * 0.4, 0.1, -1.5);
      } else if (t < 39.5) {
        // Escena 4: Choque -> pantalla en negro y vuelta lenta
        if (!this._crashTriggered) {
          this._crashTriggered = true;
          this.audio.playExplosion(true);
        }
        const k = (t - 31.5) / 8.0;
        if (this._fadeEl) {
          const black = k < 0.45 ? 1 : Math.max(0.25, 1 - (k - 0.45) / 0.55);
          this._fadeEl.style.opacity = String(black);
        }
        this.heli.rotation.set(0.35, 0.6, 0.5);
        this.camera.position.set(0.4, -0.2, 1.5);
        this.camera.lookAt(1.8, -0.3, -1.0);
      } else {
        // Escena 5: Título del capítulo
        if (this._fadeEl) this._fadeEl.style.opacity = '0.88';
        this._titleEl?.classList.remove('hidden');
      }

      if (t >= this.duration) {
        this.finish(false);
      }
    } catch (err) {
      this.finish(true);
      this.onError?.(err);
    }
  }

  render(renderer) {
    if (!this.active || this.finished) return;
    try {
      renderer.render(this.scene, this.camera);
    } catch (err) {
      this.finish(true);
      this.onError?.(err);
    }
  }

  resize(w, h) {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  finish(skipped = false) {
    if (this.finished) return;
    this.finished = true;
    this.active = false;
    this.dispose();
    this.onDone?.(skipped);
  }

  dispose() {
    window.removeEventListener('keydown', this._onKey);
    storyDialogue.clear();
    this.audio.dispose();
    if (this._overlay) {
      this._overlay.remove();
      this._overlay = null;
    }
    for (const g of this._geos) g.dispose();
    for (const m of this._mats) m.dispose();
    this._geos.length = 0;
    this._mats.length = 0;
    this.scene.clear();
  }
}
