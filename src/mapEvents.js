// =============================================================
//  EventDirector: eventos dinámicos durante las oleadas.
//   - supplyDrop: caja de suministros con paracaídas → cofre al aterrizar
//   - airstrike: ataque aéreo enemigo con marcas de aviso en el suelo
//   - weather: tormenta / niebla densa (niebla de la escena + visión enemiga)
//   - jackpotHour: probabilidades del casino aumentadas por tiempo limitado
//   - chipRain: fichas que caen del cielo
//  Los efectos de juego los aplica main.js con callbacks. Datos en
//  src/config/events.js.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { pickWeighted } from './weaponRarity.js';

const _v = new THREE.Vector3();
const smooth = (t) => t * t * (3 - 2 * t);

export class EventDirector {
  constructor({ scene, effects }) {
    this.scene = scene;
    this.effects = effects;
    this.active = [];
    this.groundWarnings = [];
    this.remoteOnly = false;
    this.cooldowns = {};
    this.checkT = CONFIG.events.firstCheckDelay;
    this.fogBase = null;
    // Callbacks que conecta main.js
    this.onStart = null;          // (id, cfg, ev) => void
    this.onEnd = null;            // (id, cfg) => void
    this.onAirstrikeImpact = null;// (pos, cfg) => void
    this.onShellIncoming = null;  // (pos) => void
    this.onSupplyLanded = null;   // (x, z, rarity) => void
    this.onChipDrop = null;       // (pos) => void
    this.onLightning = null;      // () => void
    this.onWeather = null;        // (overlay, k) => void   (0..1)
    this.ringGeo = new THREE.RingGeometry(0.9, 1, 40).rotateX(-Math.PI / 2);
    this.discGeo = new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2);
    this.shellGeo = new THREE.BoxGeometry(0.12, 0.12, 2.2).rotateX(Math.PI / 2);
  }

  // ---------- Consultas para otros sistemas ----------
  /** Multiplicador de visión enemiga (niebla / tormenta). */
  get sightMul() {
    let m = 1;
    for (const ev of this.active) if (ev.cfg.kind === 'weather') m = Math.min(m, 1 + (ev.cfg.sightMul - 1) * ev.k);
    return m;
  }

  /** Multiplicadores de probabilidad de las tragaperras (Hora del jackpot) o null. */
  get slotOdds() {
    return this.active.find((ev) => ev.cfg.kind === 'jackpotHour')?.cfg.slotOdds ?? null;
  }

  get rouletteJackpotMul() {
    return this.active.find((ev) => ev.cfg.kind === 'jackpotHour')?.cfg.rouletteJackpotMul ?? 1;
  }

  has(id) { return this.active.some((ev) => ev.id === id); }

  // ---------- Programación ----------
  onWaveStart() {
    this.checkT = CONFIG.events.firstCheckDelay;
  }

  /**
   * @param {{waveActive: boolean, wave: number, player: object, world: object}} ctx
   */
  update(dt, ctx) {
    for (let i = this.groundWarnings.length - 1; i >= 0; i--) {
      const w = this.groundWarnings[i];
      w.t += dt;
      const u = Math.min(1, w.t / w.dur);
      w.disc.scale.setScalar(Math.max(0.05, w.radius * u));
      w.marker.material.opacity = 0.35 + 0.55 * (Math.sin(w.t * 18) * 0.5 + 0.5);
      if (w.t >= w.dur) {
        this.scene.remove(w.marker, w.disc);
        w.marker.material.dispose();
        w.disc.material.dispose();
        this.groundWarnings.splice(i, 1);
      }
    }
    for (const k of Object.keys(this.cooldowns)) this.cooldowns[k] -= dt;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const ev = this.active[i];
      ev.t += dt;
      const done = this.updateEvent(ev, dt, ctx);
      if (done) this.end(i);
    }
    if (this.remoteOnly || !ctx.waveActive) return;
    this.checkT -= dt;
    if (this.checkT > 0) return;
    this.checkT = CONFIG.events.checkInterval;
    if (this.active.length >= CONFIG.events.maxActive) return;
    const weatherOn = this.active.some((ev) => ev.cfg.kind === 'weather');
    const candidates = Object.entries(CONFIG.events.types).filter(([id, cfg]) =>
      ctx.wave >= (cfg.minWave ?? 1) &&
      (this.cooldowns[id] ?? 0) <= 0 &&
      !this.has(id) &&
      !(cfg.kind === 'weather' && weatherOn) &&
      Math.random() < cfg.chance);
    if (!candidates.length) return;
    const [id] = candidates[Math.floor(Math.random() * candidates.length)];
    this.start(id, ctx);
  }

  /** Lanza un evento (también desde la depuración). */
  start(id, ctx) {
    const cfg = CONFIG.events.types[id];
    if (!cfg || this.has(id)) return false;
    if (cfg.kind === 'weather' && this.active.some((ev) => ev.cfg.kind === 'weather')) return false;
    const ev = { id, cfg, t: 0, k: 0, duration: cfg.duration ?? 0 };
    switch (cfg.kind) {
      case 'supplyDrop': if (!this.startSupply(ev, ctx)) return false; break;
      case 'airstrike': this.startAirstrike(ev, ctx); break;
      case 'weather':
        if (!this.fogBase && this.scene.fog) {
          this.fogBase = { density: this.scene.fog.density, color: this.scene.fog.color.clone() };
        }
        ev.fogColor = new THREE.Color(cfg.fogColor);
        ev.nextBolt = cfg.lightning ? cfg.lightning[0] : Infinity;
        break;
      case 'chipRain': ev.dropT = 0; break;
    }
    this.cooldowns[id] = cfg.cooldown ?? 60;
    this.active.push(ev);
    this.onStart?.(id, cfg, ev);
    return true;
  }

  /** Serializa un evento recién iniciado por el anfitrión para replicarlo en clientes. */
  serializeEvent(ev) {
    if (!ev) return {};
    if (ev.supply) return { x: Number(ev.supply.x.toFixed(2)), z: Number(ev.supply.z.toFixed(2)), rarity: ev.supply.rarity };
    if (ev.strikes) return { strikes: ev.strikes.map((s) => ({ x: Number(s.x.toFixed(2)), z: Number(s.z.toFixed(2)), at: Number(s.at.toFixed(2)) })) };
    return {};
  }

  /** Inicia un evento visual en cliente cooperativo con los datos del anfitrión. */
  startRemote(id, data = {}) {
    const cfg = CONFIG.events.types[id];
    if (!cfg || this.has(id)) return false;
    const ev = { id, cfg, t: 0, k: 0, duration: cfg.duration ?? 0, remote: true };
    switch (cfg.kind) {
      case 'supplyDrop': {
        const pt = { x: data.x ?? 0, z: data.z ?? 0 };
        this._buildSupplyMeshes(ev, pt, data.rarity ?? 'rare');
        break;
      }
      case 'airstrike': {
        const strikes = Array.isArray(data.strikes) ? data.strikes : [];
        ev.strikes = [];
        for (const st of strikes) {
          const marker = this.makeMarker(st.x, st.z, cfg.radius, [4, 0.3, 0.2]);
          const disc = new THREE.Mesh(this.discGeo, new THREE.MeshBasicMaterial({
            color: new THREE.Color(2.5, 0.15, 0.1), toneMapped: false, transparent: true, opacity: 0.15,
            blending: THREE.AdditiveBlending, depthWrite: false,
          }));
          disc.position.set(st.x, 0.06, st.z);
          disc.scale.setScalar(0.01);
          disc.userData.noSSAO = true;
          this.scene.add(disc);
          ev.strikes.push({ x: st.x, z: st.z, at: st.at ?? cfg.warnTime, marker, disc, shell: null, done: false, whistled: false });
        }
        ev.duration = cfg.warnTime + strikes.length * cfg.stagger + 0.6;
        break;
      }
      case 'weather':
        if (!this.fogBase && this.scene.fog) {
          this.fogBase = { density: this.scene.fog.density, color: this.scene.fog.color.clone() };
        }
        ev.fogColor = new THREE.Color(cfg.fogColor);
        ev.nextBolt = Infinity; // los rayos los sincroniza el anfitrión
        break;
      case 'chipRain':
        ev.dropT = 0;
        break;
    }
    this.active.push(ev);
    this.onStart?.(id, cfg, ev);
    return true;
  }

  endById(id) {
    const idx = this.active.findIndex((e) => e.id === id);
    if (idx >= 0) this.end(idx);
  }

  /** Muestra un marcador de aviso en el suelo (ataques de jefe / telegrafía). */
  showGroundWarning(x, z, radius = 2.4, duration = 0.6, rgb = [4, 0.5, 0.2]) {
    const marker = this.makeMarker(x, z, radius, rgb);
    const disc = new THREE.Mesh(this.discGeo, new THREE.MeshBasicMaterial({
      color: new THREE.Color(...rgb), toneMapped: false, transparent: true, opacity: 0.18,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    disc.position.set(x, 0.06, z);
    disc.scale.setScalar(0.05);
    disc.userData.noSSAO = true;
    this.scene.add(disc);
    this.groundWarnings.push({ marker, disc, radius, dur: duration, t: 0 });
  }

  end(i) {
    const ev = this.active[i];
    this.cleanupEvent(ev);
    this.active.splice(i, 1);
    this.onEnd?.(ev.id, ev.cfg);
  }

  /** Devuelve true cuando el evento ha terminado. */
  updateEvent(ev, dt, ctx) {
    switch (ev.cfg.kind) {
      case 'supplyDrop': return this.updateSupply(ev, dt);
      case 'airstrike': return this.updateAirstrike(ev, dt);
      case 'weather': return this.updateWeather(ev, dt);
      case 'chipRain': return this.updateChipRain(ev, dt, ctx);
      default: return ev.t >= ev.duration; // jackpotHour
    }
  }

  // ---------- Suministros ----------
  /** Punto libre alrededor del jugador. */
  openPoint(ctx, minD, maxD) {
    const p = ctx.player.position;
    const lim = ctx.world.half - 2;
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = minD + Math.random() * (maxD - minD);
      const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
      if (Math.abs(x) > lim || Math.abs(z) > lim) continue;
      _v.set(x, 0.6, z);
      if (ctx.world.pointBlocked(_v)) continue;
      _v.y = 2.5;
      if (ctx.world.pointBlocked(_v)) continue;
      return { x, z };
    }
    return null;
  }

  startSupply(ev, ctx) {
    const cfg = ev.cfg;
    const pt = this.openPoint(ctx, cfg.minDistance, cfg.maxDistance);
    if (!pt) return false;
    const rarity = pickWeighted(Object.entries(cfg.rarityWeights));
    this._buildSupplyMeshes(ev, pt, rarity);
    return true;
  }

  _buildSupplyMeshes(ev, pt, rarity) {
    const cfg = ev.cfg;
    const g = new THREE.Group();
    const crate = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.9), new THREE.MeshStandardMaterial({ color: 0x4f5a34, roughness: 0.8 }));
    crate.castShadow = true;
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.12, 0.92), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 2.4, 0.6), toneMapped: false }));
    const chute = new THREE.Mesh(
      new THREE.SphereGeometry(1.6, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xe8e0cc, roughness: 0.9, side: THREE.DoubleSide })
    );
    chute.position.y = 3.2;
    chute.castShadow = true;
    const lines = new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0.4, 0.45, 0.4), new THREE.Vector3(1.4, 3.2, 1.4),
        new THREE.Vector3(-0.4, 0.45, 0.4), new THREE.Vector3(-1.4, 3.2, 1.4),
        new THREE.Vector3(0.4, 0.45, -0.4), new THREE.Vector3(1.4, 3.2, -1.4),
        new THREE.Vector3(-0.4, 0.45, -0.4), new THREE.Vector3(-1.4, 3.2, -1.4),
      ]),
      new THREE.LineBasicMaterial({ color: 0x222222 })
    );
    g.add(crate, band, chute, lines);
    g.position.set(pt.x, cfg.dropHeight, pt.z);
    this.scene.add(g);
    const marker = this.makeMarker(pt.x, pt.z, 1.4, [0.4, 2.6, 0.5]);
    ev.supply = { g, marker, x: pt.x, z: pt.z, chute, rarity };
    ev.duration = cfg.dropHeight / cfg.fallSpeed + 0.5;
  }

  updateSupply(ev, dt) {
    const s = ev.supply;
    s.g.position.y = Math.max(0.45, s.g.position.y - ev.cfg.fallSpeed * dt);
    s.g.rotation.y += dt * 0.4;
    s.chute.position.x = Math.sin(ev.t * 1.3) * 0.15;
    s.marker.material.opacity = 0.35 + Math.sin(ev.t * 6) * 0.25;
    if (Math.random() < dt * 8) {
      _v.set(s.x, 0.3, s.z);
      this.effects.confetti(_v, 0x60ff70, 2); // bengala verde
    }
    if (s.g.position.y <= 0.45) {
      if (!ev.remote) this.onSupplyLanded?.(s.x, s.z, s.rarity);
      return true;
    }
    return false;
  }

  // ---------- Ataque aéreo ----------
  makeMarker(x, z, radius, rgb) {
    const m = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({
      color: new THREE.Color(...rgb), toneMapped: false, transparent: true, opacity: 0.6,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    m.position.set(x, 0.07, z);
    m.scale.setScalar(radius);
    m.userData.noSSAO = true;
    this.scene.add(m);
    return m;
  }

  startAirstrike(ev, ctx) {
    const cfg = ev.cfg;
    const p = ctx.player.position;
    const lim = ctx.world.half - 1;
    ev.strikes = [];
    for (let i = 0; i < cfg.strikes; i++) {
      // El primero cae donde estás: hay que moverse
      const a = Math.random() * Math.PI * 2;
      const d = i === 0 ? 0 : 2 + Math.random() * cfg.spread;
      const x = Math.max(-lim, Math.min(lim, p.x + Math.cos(a) * d));
      const z = Math.max(-lim, Math.min(lim, p.z + Math.sin(a) * d));
      const marker = this.makeMarker(x, z, cfg.radius, [4, 0.3, 0.2]);
      const disc = new THREE.Mesh(this.discGeo, new THREE.MeshBasicMaterial({
        color: new THREE.Color(2.5, 0.15, 0.1), toneMapped: false, transparent: true, opacity: 0.15,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      disc.position.set(x, 0.06, z);
      disc.scale.setScalar(0.01);
      disc.userData.noSSAO = true;
      this.scene.add(disc);
      ev.strikes.push({ x, z, at: cfg.warnTime + i * cfg.stagger, marker, disc, shell: null, done: false, whistled: false });
    }
    ev.duration = cfg.warnTime + cfg.strikes * cfg.stagger + 0.6;
  }

  updateAirstrike(ev, dt) {
    const cfg = ev.cfg;
    for (const s of ev.strikes) {
      if (s.done) continue;
      const left = s.at - ev.t;
      const k = 1 - Math.max(0, left) / s.at;
      s.disc.scale.setScalar(Math.max(0.01, cfg.radius * k));
      s.disc.material.opacity = 0.12 + k * 0.25;
      s.marker.material.opacity = 0.3 + 0.6 * (Math.sin(ev.t * (6 + k * 24)) * 0.5 + 0.5);
      // Proyectil cayendo en el último instante
      if (left < 0.45 && !s.shell) {
        s.shell = new THREE.Mesh(this.shellGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 2.4, 1), toneMapped: false }));
        this.scene.add(s.shell);
        if (!s.whistled) { s.whistled = true; this.onShellIncoming?.(_v.set(s.x, 0, s.z)); }
      }
      if (s.shell) s.shell.position.set(s.x, Math.max(0, left / 0.45) * 40 + 1, s.z);
      if (left <= 0) {
        s.done = true;
        this.removeStrikeMeshes(s);
        if (!ev.remote) this.onAirstrikeImpact?.(_v.set(s.x, 0.4, s.z).clone(), cfg);
      }
    }
    return ev.t >= ev.duration;
  }

  removeStrikeMeshes(s) {
    for (const m of [s.marker, s.disc, s.shell]) {
      if (!m) continue;
      this.scene.remove(m);
      m.material.dispose();
    }
    s.marker = s.disc = s.shell = null;
  }

  // ---------- Clima ----------
  updateWeather(ev, dt) {
    const cfg = ev.cfg;
    const fadeIn = Math.min(1, ev.t / 3);
    const fadeOut = Math.min(1, Math.max(0, ev.duration - ev.t) / 3);
    ev.k = smooth(Math.min(fadeIn, fadeOut));
    const fog = this.scene.fog;
    if (fog && this.fogBase) {
      fog.density = this.fogBase.density * (1 + (cfg.fogMul - 1) * ev.k);
      fog.color.copy(this.fogBase.color).lerp(ev.fogColor, ev.k);
    }
    this.onWeather?.(cfg.overlay, ev.k);
    if (cfg.lightning && !ev.remote && ev.t >= ev.nextBolt && ev.k > 0.5) {
      const [a, b] = cfg.lightning;
      ev.nextBolt = ev.t + a + Math.random() * (b - a);
      this.onLightning?.();
    }
    return ev.t >= ev.duration;
  }

  restoreFog() {
    if (!this.fogBase || !this.scene.fog) { this.fogBase = null; return; }
    this.scene.fog.density = this.fogBase.density;
    this.scene.fog.color.copy(this.fogBase.color);
    this.fogBase = null;
  }

  // ---------- Lluvia de fichas ----------
  updateChipRain(ev, dt, ctx) {
    if (ev.remote) return ev.t >= ev.duration;
    const cfg = ev.cfg;
    ev.dropT -= dt;
    while (ev.dropT <= 0) {
      ev.dropT += cfg.interval;
      const p = ctx.player.position;
      const a = Math.random() * Math.PI * 2;
      const d = Math.sqrt(Math.random()) * cfg.radius;
      const lim = ctx.world.half - 1;
      _v.set(
        Math.max(-lim, Math.min(lim, p.x + Math.cos(a) * d)),
        cfg.height,
        Math.max(-lim, Math.min(lim, p.z + Math.sin(a) * d))
      );
      this.onChipDrop?.(_v);
    }
    return ev.t >= ev.duration;
  }

  // ---------- Limpieza ----------
  cleanupEvent(ev) {
    if (ev.supply) {
      this.scene.remove(ev.supply.g, ev.supply.marker);
      ev.supply.g.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
      ev.supply.marker.material.dispose();
      ev.supply = null;
    }
    if (ev.strikes) for (const s of ev.strikes) this.removeStrikeMeshes(s);
    if (ev.cfg.kind === 'weather') {
      this.restoreFog();
      this.onWeather?.(ev.cfg.overlay, 0);
    }
  }

  /** Estado para el HUD. */
  hudList() {
    return this.active.map((ev) => ({
      id: ev.id, name: ev.cfg.name, icon: ev.cfg.icon, color: ev.cfg.color,
      remaining: Math.max(0, ev.duration - ev.t),
    }));
  }

  /** Termina todo al instante (cambio de mapa, fin de partida). */
  clear() {
    for (let i = this.active.length - 1; i >= 0; i--) this.end(i);
    for (const w of this.groundWarnings) {
      this.scene.remove(w.marker, w.disc);
      w.marker.material.dispose();
      w.disc.material.dispose();
    }
    this.groundWarnings.length = 0;
    this.restoreFog();
  }

  reset() {
    this.clear();
    this.cooldowns = {};
    this.checkT = CONFIG.events.firstCheckDelay;
  }
}
