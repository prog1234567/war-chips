// =============================================================
//  Coins: fichas doradas que saltan al morir un enemigo y vuelan hacia
//  el jugador con efecto imán. Usa un pool de mallas para no crear basura.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { chipEdgeTexture, chipFaceTexture } from './textures.js';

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
    for (let t = 1; t <= CONFIG.combo.maxMultiplier; t++) {
      const f = face.clone();
      f.emissiveIntensity = 0.5 + (t - 1) * 0.7;
      if (t >= 4) f.emissive = new THREE.Color(0xffd860); // casi blanco-dorado
      const e = edge.clone();
      e.emissiveIntensity = 0.4 + (t - 1) * 0.4;
      this.tierMaterials.push([e, f, f]); // grupos del cilindro: lateral, tapa, base
    }
    this._target = new THREE.Vector3();
    this._to = new THREE.Vector3();
  }

  /**
   * Suelta `count` fichas en `pos` con un estallido aleatorio.
   * @param {number} value fichas que vale cada una (multiplicador de combo)
   */
  drop(pos, count, value = 1) {
    const cfg = CONFIG.coins;
    const tier = Math.max(1, Math.min(this.tierMaterials.length, value));
    for (let i = 0; i < count; i++) {
      const mesh = this.pool.pop() || new THREE.Mesh(this.geometry);
      mesh.material = this.tierMaterials[tier - 1];
      mesh.position.set(
        pos.x + (Math.random() - 0.5) * 0.4,
        Math.max(pos.y, 0.5),
        pos.z + (Math.random() - 0.5) * 0.4
      );
      mesh.scale.setScalar(1);
      this.scene.add(mesh);
      const a = Math.random() * Math.PI * 2;
      const s = cfg.burstSpeed * (0.5 + Math.random() * 0.7);
      this.active.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(a) * s, cfg.burstSpeed * (0.8 + Math.random() * 0.6), Math.sin(a) * s),
        age: 0,
        magnet: false,
        magnetTime: 0,
        seed: Math.random() * 10,
        value: value * cfg.value,
        size: 1 + (tier - 1) * 0.08, // las fichas valiosas son algo más grandes
      });
    }
  }

  update(dt, player) {
    const cfg = CONFIG.coins;
    // Las monedas apuntan al pecho del jugador
    this._target.set(player.position.x, player.position.y + CONFIG.player.eyeHeight * 0.6, player.position.z);

    for (let i = this.active.length - 1; i >= 0; i--) {
      const c = this.active[i];
      const pos = c.mesh.position;
      c.age += dt;

      this._to.subVectors(this._target, pos);
      const dist = this._to.length();

      // Activar el imán
      if (!c.magnet && c.age > cfg.magnetDelay && (dist < cfg.magnetRadius || this.attractAll)) {
        c.magnet = true;
      }

      if (c.magnet) {
        // Cada vez más rápido: sensación de "succión"
        c.magnetTime += dt;
        const speed = cfg.magnetSpeed * (0.6 + c.magnetTime * 2.5);
        this._to.multiplyScalar(speed / Math.max(dist, 0.0001));
        c.vel.lerp(this._to, Math.min(1, cfg.magnetAccel * dt));
        // Si este frame llegaría a pasarse, recogemos directamente
        if (dist < cfg.pickupRadius || dist < c.vel.length() * dt) {
          this.collect(i);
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
      c.mesh.rotation.y += dt * (c.magnet ? 18 : 6);
      c.mesh.scale.setScalar(c.size * (1 + Math.sin(c.age * 10 + c.seed) * 0.12));
    }

    if (this.active.length === 0) this.attractAll = false;
  }

  collect(index) {
    const c = this.active[index];
    this.active.splice(index, 1);
    this.scene.remove(c.mesh);
    this.pool.push(c.mesh);
    this.onCollect?.(c.value, c.mesh.position);
  }

  /** Atrae todas las monedas del suelo (se usa al terminar una oleada). */
  attractAllCoins() {
    this.attractAll = true;
  }

  clear() {
    for (const c of this.active) {
      this.scene.remove(c.mesh);
      this.pool.push(c.mesh);
    }
    this.active.length = 0;
    this.attractAll = false;
  }
}
