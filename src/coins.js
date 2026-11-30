// =============================================================
//  Coins: fichas doradas que saltan al morir un enemigo y vuelan hacia
//  el jugador con efecto imán. Se dibujan con un InstancedMesh por nivel
//  de multiplicador (3 draw calls por nivel, tengas 5 fichas o 500) y los
//  datos de cada ficha salen de un pool para no crear basura.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { chipEdgeTexture, chipFaceTexture } from './textures.js';

/** Fichas simultáneas como máximo; las que no caben se cobran al instante (nunca se pierden). */
const MAX_COINS = 360;

export class CoinManager {
  constructor(scene) {
    this.scene = scene;
    this.active = [];
    this.pool = [];
    this.attractAll = false;     // si true, TODAS las monedas van al jugador (fin de oleada)
    this.onCollect = null;       // (value, position) => void

    // Ficha de casino: cilindro plano de canto, con brillo dorado (acento de gambling)
    const r = CONFIG.coins.radius;
    this.geometry = new THREE.CylinderGeometry(r, r, 0.05, 24).rotateX(Math.PI / 2);
    const face = new THREE.MeshStandardMaterial({
      map: chipFaceTexture(), emissive: 0xffb000, emissiveMap: chipFaceTexture(),
      emissiveIntensity: 0.5, metalness: 0.6, roughness: 0.35,
    });
    const edge = new THREE.MeshStandardMaterial({
      map: chipEdgeTexture(), emissive: 0x401010, emissiveIntensity: 0.4, roughness: 0.5,
    });
    // Un juego de materiales por nivel de multiplicador: cuanto más vale la ficha, más brilla
    this.tierMaterials = [];
    this.tierMeshes = [];
    for (let t = 1; t <= CONFIG.combo.maxMultiplier; t++) {
      const f = face.clone();
      f.emissiveIntensity = 0.5 + (t - 1) * 0.7;
      if (t >= 4) f.emissive = new THREE.Color(0xffd860); // casi blanco-dorado
      const e = edge.clone();
      e.emissiveIntensity = 0.4 + (t - 1) * 0.4;
      const mats = [e, f, f]; // grupos del cilindro: lateral, tapa, base
      this.tierMaterials.push(mats);
      const mesh = new THREE.InstancedMesh(this.geometry, mats, MAX_COINS);
      mesh.count = 0;
      mesh.frustumCulled = false; // las fichas se reparten por toda la arena
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(mesh);
      this.tierMeshes.push(mesh);
    }
    face.dispose();
    edge.dispose();
    this._target = new THREE.Vector3();
    this._to = new THREE.Vector3();
    this._dummy = new THREE.Object3D();
  }

  get count() { return this.active.length; }

  /**
   * Suelta `count` fichas en `pos` con un estallido aleatorio.
   * @param {number} value fichas que vale cada una (multiplicador de combo)
   */
  drop(pos, count, value = 1, seedCid = null) {
    const cfg = CONFIG.coins;
    const tier = Math.max(1, Math.min(this.tierMaterials.length, value));
    let overflow = 0;
    let rng = seedCid != null ? (seedCid >>> 0) || 1 : null;
    const rnd = () => {
      if (rng == null) return Math.random();
      rng = (rng * 1664525 + 1013904223) >>> 0;
      return rng / 4294967296;
    };
    for (let i = 0; i < count; i++) {
      const netId = seedCid != null ? seedCid + i : null;
      if (this.active.length >= MAX_COINS) { overflow += value * cfg.value; continue; }
      const c = this.pool.pop() || { pos: new THREE.Vector3(), vel: new THREE.Vector3() };
      c.netId = netId;
      c.pos.set(
        pos.x + (rnd() - 0.5) * 0.4,
        Math.max(pos.y, 0.5),
        pos.z + (rnd() - 0.5) * 0.4
      );
      const a = rnd() * Math.PI * 2;
      const s = cfg.burstSpeed * (0.5 + rnd() * 0.7);
      c.vel.set(Math.cos(a) * s, cfg.burstSpeed * (0.8 + rnd() * 0.6), Math.sin(a) * s);
      c.age = 0;
      c.magnet = false;
      c.magnetTime = 0;
      c.seed = rnd() * 10;
      c.value = value * cfg.value;
      c.tier = tier - 1;
      c.rotY = rnd() * Math.PI;
      c.size = 1 + (tier - 1) * 0.08; // las fichas valiosas son algo más grandes
      this.active.push(c);
    }
    // Demasiadas fichas en el suelo: el excedente se cobra directamente
    if (overflow > 0) this.onCollect?.(overflow, pos, null, seedCid);
  }

  removeByNetId(netId) {
    const idx = this.active.findIndex((c) => c.netId === netId);
    if (idx < 0) return false;
    const c = this.active[idx];
    this.active.splice(idx, 1);
    this.pool.push(c);
    return true;
  }

  update(dt, playerOrTargets, visualOnly = false) {
    const cfg = CONFIG.coins;
    const targets = Array.isArray(playerOrTargets) ? playerOrTargets : [playerOrTargets];
    const magnetR = cfg.magnetRadius * (this.magnetMul ?? 1);

    for (let i = this.active.length - 1; i >= 0; i--) {
      const c = this.active[i];
      const pos = c.pos;
      c.age += dt;

      let bestTgt = null;
      let dist = Infinity;
      for (const tgt of targets) {
        const tx = tgt.position.x;
        const ty = tgt.position.y + CONFIG.player.eyeHeight * 0.6;
        const tz = tgt.position.z;
        const d = Math.hypot(tx - pos.x, ty - pos.y, tz - pos.z);
        if (d < dist) {
          dist = d;
          bestTgt = tgt;
          this._target.set(tx, ty, tz);
        }
      }

      if (bestTgt) {
        this._to.subVectors(this._target, pos);
      } else {
        this._to.set(0, 0, 0);
      }

      // Activar el imán
      if (bestTgt && !c.magnet && c.age > cfg.magnetDelay && (dist < magnetR || this.attractAll)) {
        c.magnet = true;
      }

      if (c.magnet && bestTgt) {
        // Cada vez más rápido: sensación de "succión"
        c.magnetTime += dt;
        const speed = cfg.magnetSpeed * (0.6 + c.magnetTime * 2.5);
        this._to.multiplyScalar(speed / Math.max(dist, 0.0001));
        c.vel.lerp(this._to, Math.min(1, cfg.magnetAccel * dt));
        // Si este frame llegaría a pasarse, recogemos directamente
        if (dist < cfg.pickupRadius || dist < c.vel.length() * dt) {
          this.collect(i, bestTgt, visualOnly);
          continue;
        }
      } else {
        c.vel.y -= cfg.gravity * dt;
        c.vel.x *= Math.exp(-1.5 * dt);
        c.vel.z *= Math.exp(-1.5 * dt);
      }

      pos.addScaledVector(c.vel, dt);

      // Rebote contra el suelo
      if (!c.magnet && pos.y < cfg.radius) {
        pos.y = cfg.radius;
        c.vel.y = Math.abs(c.vel.y) * cfg.bounce;
        c.vel.x *= 0.8;
        c.vel.z *= 0.8;
      }

      // La ficha gira sobre su canto y late un poco para llamar la atención
      c.rotY += dt * (c.magnet ? 18 : 6);
    }

    if (this.active.length === 0) this.attractAll = false;
    this.writeInstances();
  }

  /** Vuelca posiciones/rotaciones al InstancedMesh de cada nivel. */
  writeInstances() {
    const d = this._dummy;
    const counts = this._counts || (this._counts = new Array(this.tierMeshes.length).fill(0));
    counts.fill(0);
    for (const c of this.active) {
      const mesh = this.tierMeshes[c.tier];
      d.position.copy(c.pos);
      d.rotation.set(0, c.rotY, 0);
      d.scale.setScalar(c.size * (1 + Math.sin(c.age * 10 + c.seed) * 0.12));
      d.updateMatrix();
      mesh.setMatrixAt(counts[c.tier]++, d.matrix);
    }
    for (let t = 0; t < this.tierMeshes.length; t++) {
      const mesh = this.tierMeshes[t];
      if (mesh.count === 0 && counts[t] === 0) continue;
      mesh.count = counts[t];
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  collect(index, collectorTarget = null, visualOnly = false) {
    const c = this.active[index];
    // Quitar sin desplazar el array (el orden no importa)
    const last = this.active.pop();
    if (index < this.active.length) this.active[index] = last;
    this.pool.push(c);
    if (!visualOnly) this.onCollect?.(c.value, c.pos, collectorTarget, c.netId);
  }

  /** Atrae todas las monedas del suelo (se usa al terminar una oleada). */
  attractAllCoins() {
    this.attractAll = true;
  }

  /** Valor total de las fichas que siguen en el suelo. */
  pendingValue() {
    let v = 0;
    for (const c of this.active) v += c.value;
    return v;
  }

  clear() {
    for (const c of this.active) this.pool.push(c);
    this.active.length = 0;
    this.attractAll = false;
    this.writeInstances();
  }
}
