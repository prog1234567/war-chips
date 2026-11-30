// =============================================================
//  Drone: dron enemigo volador. Misma interfaz que Soldier para que
//  EnemyManager lo trate igual (root, hitBody/hitHead, muzzle,
//  animate, hit, fire, die, updateDeath, setFlash, setLod...).
//  El "ojo" rojo es su punto débil (cuenta como cabeza).
// =============================================================

import * as THREE from 'three';
import { getGlowTexture } from './effects.js';

const GEO = {
  body: new THREE.BoxGeometry(0.7, 0.18, 0.7),
  dome: new THREE.SphereGeometry(0.22, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
  arm: new THREE.BoxGeometry(0.95, 0.05, 0.08),
  rotor: new THREE.CylinderGeometry(0.22, 0.22, 0.015, 14),
  motor: new THREE.CylinderGeometry(0.05, 0.05, 0.08, 8),
  eye: new THREE.SphereGeometry(0.075, 10, 8),
  gun: new THREE.BoxGeometry(0.06, 0.06, 0.32),
  hitBody: new THREE.BoxGeometry(1.0, 0.36, 1.0),
  hitHead: new THREE.BoxGeometry(0.26, 0.2, 0.2),
};
const MAT = {
  body: new THREE.MeshStandardMaterial({ color: 0x3a3f46, metalness: 0.7, roughness: 0.4 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x1a1c20, metalness: 0.6, roughness: 0.5 }),
  rotor: new THREE.MeshBasicMaterial({ color: 0x0c0c0c, transparent: true, opacity: 0.45, depthWrite: false }),
  eye: new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.4, 0.2), toneMapped: false }),
  hitbox: new THREE.MeshBasicMaterial({ visible: false }),
  flash: new THREE.MeshBasicMaterial({ color: 0xffe6d6 }),
  muzzle: new THREE.SpriteMaterial({
    map: getGlowTexture(), color: 0xff6040, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  }),
};

export class Drone {
  constructor(typeKey, cfg) {
    this.type = typeKey;
    this.scale = cfg.scale ?? 1;
    this.meshes = [];
    this.coreMeshes = [];
    this.detailMeshes = [];
    this.root = new THREE.Group();
    this.model = new THREE.Group();
    this.model.scale.setScalar(this.scale);
    this.root.add(this.model);

    const add = (geo, mat, x, y, z, detail = false) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.userData.mat = mat;
      m.castShadow = !detail;
      this.model.add(m);
      this.meshes.push(m);
      (detail ? this.detailMeshes : this.coreMeshes).push(m);
      return m;
    };
    add(GEO.body, MAT.body, 0, 0.25, 0);
    add(GEO.dome, MAT.dark, 0, 0.34, 0);
    const a1 = add(GEO.arm, MAT.dark, 0, 0.27, 0); a1.rotation.y = Math.PI / 4;
    const a2 = add(GEO.arm, MAT.dark, 0, 0.27, 0); a2.rotation.y = -Math.PI / 4;
    this.rotors = [];
    for (const [x, z] of [[0.34, 0.34], [-0.34, 0.34], [0.34, -0.34], [-0.34, -0.34]]) {
      add(GEO.motor, MAT.dark, x, 0.31, z, true);
      const r = new THREE.Mesh(GEO.rotor, MAT.rotor);
      r.position.set(x, 0.36, z);
      this.model.add(r);
      this.rotors.push(r);
    }
    this.eye = add(GEO.eye, MAT.eye, 0, 0.2, 0.33, true);
    this.gun = new THREE.Group();
    this.gun.position.set(0, 0.1, 0.12);
    this.model.add(this.gun);
    const gunMesh = new THREE.Mesh(GEO.gun, MAT.dark);
    gunMesh.userData.mat = MAT.dark;
    this.gun.add(gunMesh);
    this.meshes.push(gunMesh);
    this.muzzle = new THREE.Object3D();
    this.muzzle.position.set(0, 0, 0.2);
    this.gun.add(this.muzzle);
    this.muzzleFlash = new THREE.Sprite(MAT.muzzle);
    this.muzzleFlash.scale.setScalar(0.35);
    this.muzzleFlash.visible = false;
    this.muzzle.add(this.muzzleFlash);

    this.hitBody = new THREE.Mesh(GEO.hitBody, MAT.hitbox);
    this.hitBody.position.y = 0.25;
    this.hitHead = new THREE.Mesh(GEO.hitHead, MAT.hitbox);
    this.hitHead.position.set(0, 0.2, 0.36);
    this.model.add(this.hitBody, this.hitHead);
    this.hitboxes = [this.hitBody, this.hitHead];

    // Interfaz común con Soldier
    this.buffIcon = new THREE.Sprite(new THREE.SpriteMaterial({
      map: getGlowTexture(), color: 0xffc23a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    }));
    this.buffIcon.scale.setScalar(0.4);
    this.buffIcon.position.y = 0.8;
    this.buffIcon.visible = false;
    this.model.add(this.buffIcon);

    this.time = Math.random() * 10;
    this.resetForReuse();
  }

  resetForReuse() {
    this.dead = false;
    this.deathT = 0;
    this.hitReact = 0;
    this.flashTimer = 0;
    this.flashOn = true; // fuerza el cambio en setFlash
    this.setFlash(false);
    this.muzzleFlash.visible = false;
    this.root.position.set(0, 0, 0);
    this.root.rotation.set(0, 0, 0);
    this.root.visible = true;
    this.model.position.set(0, 0, 0);
    this.model.rotation.set(0, 0, 0);
    if (!this.hitBody.parent) this.model.add(this.hitBody, this.hitHead);
    this.lodFar = null;
    this.lodShadow = null;
    this.setLod(false, true);
    this.buffIcon.visible = false;
  }

  setLod(far, shadow) {
    if (far !== this.lodFar) {
      this.lodFar = far;
      for (const m of this.detailMeshes) m.visible = !far || m === this.eye;
    }
    if (shadow !== this.lodShadow) {
      this.lodShadow = shadow;
      for (const m of this.coreMeshes) m.castShadow = shadow;
    }
  }

  setFlash(on) {
    if (on === this.flashOn) return;
    this.flashOn = on;
    for (const m of this.meshes) m.material = on ? MAT.flash : m.userData.mat;
  }

  setOpacity() {}
  setBuffed(on) { this.buffIcon.visible = on; }

  fire() {
    this.flashTimer = 0.05;
    this.muzzleFlash.visible = true;
    this.muzzleFlash.material.rotation = Math.random() * Math.PI;
  }

  hit(strength) {
    this.hitReact = Math.min(1.2, this.hitReact + strength);
  }

  /** Rotores girando, inclinación según la velocidad y temblor al recibir impactos. */
  animate(dt, moveSpeed) {
    this.time += dt;
    for (let i = 0; i < this.rotors.length; i++) this.rotors[i].rotation.y += dt * (40 + i * 3);
    this.hitReact -= this.hitReact * Math.min(1, 8 * dt);
    this.model.rotation.x = Math.min(0.35, moveSpeed * 0.04) + Math.sin(this.time * 30) * this.hitReact * 0.08;
    this.model.rotation.z = Math.sin(this.time * 1.7) * 0.06 + this.hitReact * 0.2;
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) this.muzzleFlash.visible = false;
    }
  }

  die() {
    this.dead = true;
    this.deathT = 0;
    this.setFlash(false);
    this.muzzleFlash.visible = false;
    this.buffIcon.visible = false;
    this.model.remove(this.hitBody, this.hitHead);
    this.spin = (Math.random() < 0.5 ? -1 : 1) * (6 + Math.random() * 4);
  }

  /** Cae girando (la gravedad la aplica EnemyManager) y luego se hunde. */
  updateDeath(dt) {
    this.deathT += dt;
    if (this.root.position.y > 0.05) {
      this.model.rotation.y += this.spin * dt;
      this.model.rotation.x = Math.min(1.2, this.model.rotation.x + dt * 2);
    }
    if (this.deathT > 3) this.root.position.y -= dt * 0.6;
    return this.root.position.y < -1.2;
  }
}
