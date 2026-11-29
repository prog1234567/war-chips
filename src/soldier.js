// =============================================================
//  Soldier: modelo humanoide low-poly (cajas y cilindros) con
//  animaciones de caminar, recibir daño, disparar y caer muerto.
//  El modelo mira hacia +Z local y tiene el pivote en los pies.
// =============================================================

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG } from './config.js';
import { getGlowTexture } from './effects.js';
import { clothDetailMaps, gunMetalDetailMaps } from './textures.js';

// ---------- Geometrías compartidas por todos los soldados ----------
const box = (w, h, d, ty = 0, tz = 0) => new THREE.BoxGeometry(w, h, d).translate(0, ty, tz);
const GEO = {
  thigh: box(0.2, 0.48, 0.22, -0.24),
  shin: box(0.17, 0.44, 0.19, -0.22),
  boot: box(0.19, 0.12, 0.3, -0.06, 0.04),
  belt: box(0.5, 0.08, 0.3),
  buckle: box(0.09, 0.09, 0.03),
  canteen: box(0.11, 0.16, 0.09),
  antenna: new THREE.CylinderGeometry(0.008, 0.012, 0.38, 5),
  kneePad: box(0.18, 0.12, 0.05),
  torso: box(0.48, 0.6, 0.27, 0.3),
  vest: box(0.54, 0.42, 0.34, 0.34),
  pouch: box(0.11, 0.12, 0.06),
  pack: box(0.34, 0.4, 0.16),
  pad: box(0.22, 0.1, 0.24),
  head: box(0.23, 0.26, 0.24, 0.13),
  helmet: new THREE.SphereGeometry(0.185, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.85, 1.05),
  helmetRim: new THREE.CylinderGeometry(0.188, 0.195, 0.035, 12, 1, true).scale(1, 1, 1.05),
  heavyHelmet: box(0.32, 0.32, 0.32, 0.15),
  visor: box(0.26, 0.07, 0.02),
  goggles: box(0.22, 0.05, 0.03),
  upperArm: box(0.13, 0.3, 0.14, -0.15),
  foreArm: box(0.11, 0.28, 0.12, -0.14),
  hand: box(0.09, 0.09, 0.09, -0.04),
  gunBody: box(0.07, 0.1, 0.48),
  gunBarrel: new THREE.CylinderGeometry(0.016, 0.016, 0.32, 6).rotateX(Math.PI / 2),
  gunMag: box(0.05, 0.15, 0.07, -0.075),
  gunStock: box(0.06, 0.09, 0.2),
  gunOptic: box(0.04, 0.045, 0.12),
  hitBody: box(0.62, 1.5, 0.5, 0.75),
  hitHead: box(0.36, 0.36, 0.36),
};

// ---------- Materiales ----------
const clothPBR = clothDetailMaps();
const gunPBR = gunMetalDetailMaps();
const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true, ...extra });
const SHARED = {
  skin: std(0xc29a76, { roughness: 0.78 }),
  boots: std(0x22201c, { roughness: 0.72, metalness: 0.1 }),
  metal: std(0x232425, { metalness: 0.72, roughness: 1.0, normalMap: gunPBR.normalMap, roughnessMap: gunPBR.roughnessMap }),
  brass: std(0x8e7232, { metalness: 0.85, roughness: 0.35 }),
  visor: std(0x101418, { metalness: 0.8, roughness: 0.15 }),
  hitbox: new THREE.MeshBasicMaterial({ visible: false }), // invisibles pero raycasteables
  flash: new THREE.MeshBasicMaterial({ color: 0xffe6d6 }),  // flash de impacto
  muzzle: new THREE.SpriteMaterial({
    map: getGlowTexture(), color: 0xffb050, blending: THREE.AdditiveBlending,
    depthWrite: false, transparent: true,
  }),
};

const typeMaterials = new Map();
function materialsFor(key, cfg) {
  if (!typeMaterials.has(key)) {
    const variants = [0.92, 1.0, 1.08].map((shade) => {
      const tint = (hex, k) => new THREE.Color(hex).multiplyScalar(k);
      return {
        uniform: std(tint(cfg.uniform, shade), { normalMap: clothPBR.normalMap, roughnessMap: clothPBR.roughnessMap, roughness: 1.0 }),
        vest: std(tint(cfg.vest, shade), { normalMap: clothPBR.normalMap, roughnessMap: clothPBR.roughnessMap, roughness: 0.95 }),
        helmet: std(tint(cfg.helmet, shade), { roughness: 0.6, metalness: 0.2 }),
      };
    });
    typeMaterials.set(key, variants);
  }
  const list = typeMaterials.get(key);
  return list[Math.floor(Math.random() * list.length)];
}

const lerp = (a, b, t) => a + (b - a) * t;

// Piezas pequeñas: se ocultan a distancia (LOD) y nunca proyectan sombra
const DETAIL_GEOS = new Set([
  GEO.belt, GEO.buckle, GEO.canteen, GEO.antenna, GEO.kneePad, GEO.pouch, GEO.pad,
  GEO.helmetRim, GEO.goggles, GEO.gunMag, GEO.gunOptic,
]);

/**
 * Geometrías fusionadas por (tipo, articulación, material, detalle). Todas las piezas
 * rígidas que cuelgan de la misma articulación con el mismo material se dibujan en
 * una sola llamada, y la geometría se comparte entre todos los soldados del tipo.
 */
const mergedCache = new Map();

export class Soldier {
  constructor(typeKey, cfg) {
    const m = materialsFor(typeKey, cfg);
    this.type = typeKey;
    this.scale = cfg.scale;
    this.meshes = [];       // mallas visibles (para el flash de impacto)
    this.detailMeshes = []; // piezas pequeñas (LOD)
    this.coreMeshes = [];   // piezas grandes (proyectan sombra de cerca)
    this.lodFar = false;
    this.lodShadow = true;

    this.root = new THREE.Group();   // posición en el mundo + orientación (yaw)
    this.model = new THREE.Group();  // escala + rotación de la caída
    this.model.scale.setScalar(cfg.scale);
    this.root.add(this.model);

    // Las piezas se acumulan por articulación y se fusionan al final del constructor
    const parts = new Map(); // pivot -> [{ geo, mat, x, y, z }]
    const pivotIds = new Map();
    const add = (parent, geo, mat, x = 0, y = 0, z = 0) => {
      if (!parts.has(parent)) parts.set(parent, []);
      parts.get(parent).push({ geo, mat, x, y, z });
    };
    const pivot = (parent, x, y, z) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      parent.add(g);
      pivotIds.set(g, pivotIds.size);
      return g;
    };
    pivotIds.set(this.model, -1);

    // --- Piernas (cadera → rodilla) ---
    this.legs = [-1, 1].map((side) => {
      const hip = pivot(this.model, 0.12 * side, 0.92, 0);
      add(hip, GEO.thigh, m.uniform);
      const knee = pivot(hip, 0, -0.48, 0);
      add(knee, GEO.shin, m.uniform);
      add(knee, GEO.kneePad, SHARED.boots, 0, -0.02, 0.1);
      add(knee, GEO.boot, SHARED.boots, 0, -0.44, 0);
      return { hip, knee };
    });

    // --- Tronco (pivota en la cadera para inclinarse) ---
    this.upper = pivot(this.model, 0, 0.92, 0);
    add(this.upper, GEO.belt, SHARED.boots, 0, 0.02, 0);
    add(this.upper, GEO.buckle, SHARED.brass, 0, 0.02, 0.16);
    add(this.upper, GEO.canteen, m.vest, -0.24, 0.06, -0.08);
    add(this.upper, GEO.torso, m.uniform);
    add(this.upper, GEO.vest, m.vest);
    for (const px of [-0.14, 0, 0.14]) add(this.upper, GEO.pouch, m.vest, px, 0.22, 0.2);
    add(this.upper, GEO.pack, m.vest, 0, 0.35, -0.24);
    if (typeKey === 'rifleman' || typeKey === 'elite' || typeKey === 'boss') {
      add(this.upper, GEO.antenna, SHARED.metal, -0.14, 0.68, -0.28);
    }
    if (typeKey === 'heavy' || typeKey === 'boss') {
      for (const sx of [-1, 1]) add(this.upper, GEO.pad, m.vest, 0.33 * sx, 0.62, 0);
    }

    // --- Cabeza y casco (distinto por tipo) ---
    this.neck = pivot(this.upper, 0, 0.62, 0);
    add(this.neck, GEO.head, SHARED.skin);
    if (typeKey === 'heavy' || typeKey === 'boss') {
      add(this.neck, GEO.heavyHelmet, m.helmet);
      add(this.neck, GEO.visor, SHARED.visor, 0, 0.16, 0.165);
    } else {
      add(this.neck, GEO.helmet, m.helmet, 0, 0.17, 0);
      add(this.neck, GEO.helmetRim, SHARED.boots, 0, 0.17, 0);
      if (typeKey === 'elite') add(this.neck, GEO.goggles, SHARED.visor, 0, 0.2, 0.15);
    }

    // --- Brazos (hombro → codo), en pose de sujetar el fusil ---
    this.arms = [-1, 1].map((side) => {
      const shoulder = pivot(this.upper, 0.31 * side, 0.55, 0);
      add(shoulder, GEO.upperArm, m.uniform);
      const elbow = pivot(shoulder, 0, -0.3, 0);
      add(elbow, GEO.foreArm, m.uniform);
      add(elbow, GEO.hand, SHARED.skin, 0, -0.28, 0);
      return { shoulder, elbow, side };
    });

    // --- Fusil ---
    this.gun = pivot(this.upper, 0.06, 0.34, 0.32);
    if (typeKey === 'heavy' || typeKey === 'boss') this.gun.scale.setScalar(1.3);
    add(this.gun, GEO.gunBody, SHARED.metal);
    add(this.gun, GEO.gunBarrel, SHARED.metal, 0, 0.01, 0.4);
    add(this.gun, GEO.gunMag, SHARED.metal, 0, -0.05, 0.08);
    add(this.gun, GEO.gunStock, m.vest, 0, -0.01, -0.3);
    if (typeKey === 'rifleman' || typeKey === 'elite' || typeKey === 'boss') add(this.gun, GEO.gunOptic, SHARED.visor, 0, 0.07, 0.02);
    this.muzzle = pivot(this.gun, 0, 0.01, 0.58);
    this.buildMerged(typeKey, parts, pivotIds);
    this.muzzleFlash = new THREE.Sprite(SHARED.muzzle);
    this.muzzleFlash.scale.setScalar(0.45);
    this.muzzleFlash.visible = false;
    this.muzzle.add(this.muzzleFlash);

    // --- Hitboxes invisibles (cuerpo y cabeza) ---
    this.hitBody = new THREE.Mesh(GEO.hitBody, SHARED.hitbox);
    this.hitHead = new THREE.Mesh(GEO.hitHead, SHARED.hitbox);
    this.hitHead.position.y = 1.7;
    this.model.add(this.hitBody, this.hitHead);
    this.hitboxes = [this.hitBody, this.hitHead];

    // --- Estado de animación ---
    this.walkPhase = Math.random() * 10;
    this.hitReact = 0;
    this.gunKick = 0;
    this.flashTimer = 0;
    this.flashOn = false;
    this.dead = false;
    this.deathT = 0;
  }

  /** Fusiona las piezas de cada articulación por material (geometría cacheada por tipo). */
  buildMerged(typeKey, parts, pivotIds) {
    for (const [parent, list] of parts) {
      const groups = new Map(); // `${uuid material}|${detalle}` -> piezas
      for (const p of list) {
        const detail = DETAIL_GEOS.has(p.geo);
        const k = `${p.mat.uuid}|${detail ? 1 : 0}`;
        if (!groups.has(k)) groups.set(k, { mat: p.mat, detail, items: [] });
        groups.get(k).items.push(p);
      }
      let gi = 0;
      for (const grp of groups.values()) {
        // La clave usa el orden de aparición (no el uuid): igual para todas las variantes del tipo
        const cacheKey = `${typeKey}|${pivotIds.get(parent)}|${gi++}`;
        let geo = mergedCache.get(cacheKey);
        if (!geo) {
          const geos = grp.items.map((it) => {
            const g = it.geo.clone().translate(it.x, it.y, it.z);
            return g;
          });
          geo = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
          if (geos.length > 1) for (const g of geos) g.dispose();
          mergedCache.set(cacheKey, geo);
        }
        const mesh = new THREE.Mesh(geo, grp.mat);
        mesh.castShadow = !grp.detail;
        mesh.userData.mat = grp.mat;
        parent.add(mesh);
        this.meshes.push(mesh);
        (grp.detail ? this.detailMeshes : this.coreMeshes).push(mesh);
      }
    }
  }

  /**
   * LOD sencillo: de lejos se ocultan las piezas pequeñas y, fuera del radio
   * de sombras, el soldado deja de proyectar sombra.
   */
  setLod(far, shadow) {
    if (far !== this.lodFar) {
      this.lodFar = far;
      for (const mesh of this.detailMeshes) mesh.visible = !far;
    }
    if (shadow !== this.lodShadow) {
      this.lodShadow = shadow;
      for (const mesh of this.coreMeshes) mesh.castShadow = shadow;
    }
  }

  /** Deja el soldado como recién creado para reutilizarlo desde el pool. */
  resetForReuse() {
    this.dead = false;
    this.deathT = 0;
    this.hitReact = 0;
    this.gunKick = 0;
    this.flashTimer = 0;
    this.setFlash(false);
    this.muzzleFlash.visible = false;
    this.walkPhase = Math.random() * 10;
    this.root.position.set(0, 0, 0);
    this.root.rotation.set(0, 0, 0);
    this.root.visible = true;
    this.model.position.set(0, 0, 0);
    this.model.rotation.set(0, 0, 0);
    if (!this.hitBody.parent) this.model.add(this.hitBody, this.hitHead);
    for (const a of this.arms) a.shoulder.rotation.set(0, 0, 0);
    this.setLod(false, true);
  }

  /** Activa/desactiva el flash blanco cambiando el material de todas las piezas. */
  setFlash(on) {
    if (on === this.flashOn) return;
    this.flashOn = on;
    for (const mesh of this.meshes) mesh.material = on ? SHARED.flash : mesh.userData.mat;
  }

  /** Destello de boca y retroceso del arma enemiga. */
  fire() {
    this.flashTimer = 0.05;
    this.muzzleFlash.visible = true;
    this.muzzleFlash.material.rotation = Math.random() * Math.PI;
    this.gunKick = 1;
  }

  /** Impacto recibido: el tronco se echa hacia atrás. */
  hit(strength) {
    this.hitReact = Math.min(1.2, this.hitReact + strength);
  }

  /**
   * Animación de caminar/apuntar.
   * @param {number} moveSpeed velocidad real en m/s (controla la amplitud del paso)
   * @param {boolean} melee los de cuerpo a cuerpo corren más inclinados
   */
  animate(dt, moveSpeed, melee) {
    const amp = Math.min(1, moveSpeed / 3);
    this.walkPhase += dt * (2 + moveSpeed * 1.7) / this.scale;
    const s = Math.sin(this.walkPhase);
    const c = Math.cos(this.walkPhase);

    // Piernas y rodillas
    this.legs[0].hip.rotation.x = s * 0.65 * amp;
    this.legs[1].hip.rotation.x = -s * 0.65 * amp;
    this.legs[0].knee.rotation.x = Math.max(0, c) * 0.9 * amp;
    this.legs[1].knee.rotation.x = Math.max(0, -c) * 0.9 * amp;

    // Rebote del cuerpo y giro del tronco
    this.model.position.y = Math.abs(c) * 0.05 * amp;
    this.upper.rotation.y = s * 0.08 * amp;

    // Reacción al impacto
    this.hitReact -= this.hitReact * Math.min(1, 8 * dt);
    this.upper.rotation.x = (melee ? 0.15 * amp : 0) - this.hitReact * 0.45;
    this.neck.rotation.x = -this.hitReact * 0.35;

    // Brazos sujetando el fusil (con un leve balanceo)
    const sway = s * 0.06 * amp;
    const [left, right] = this.arms;
    right.shoulder.rotation.set(-1.25 + sway, 0, 0);
    right.elbow.rotation.x = -0.35;
    left.shoulder.rotation.set(-1.1 - sway, 0, 0.45);
    left.elbow.rotation.x = -0.5;

    // Retroceso del arma y destello
    this.gunKick -= this.gunKick * Math.min(1, 14 * dt);
    this.gun.position.z = 0.32 - this.gunKick * 0.08;
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) this.muzzleFlash.visible = false;
    }
  }

  /** Empieza la animación de muerte ("ragdoll" simple: caída hacia atrás). */
  die() {
    this.dead = true;
    this.deathT = 0;
    this.setFlash(false);
    this.muzzleFlash.visible = false;
    this.model.remove(this.hitBody, this.hitHead);
    this.fallAngle = Math.PI / 2 * (0.9 + Math.random() * 0.1);
    this.fallRoll = (Math.random() - 0.5) * 0.6;
    this.armFlail = [-2.4 - Math.random() * 0.6, -2.4 - Math.random() * 0.6];
    this.legSpread = [0.2 + Math.random() * 0.3, -0.1 - Math.random() * 0.3];
  }

  /** Avanza la caída. Devuelve true cuando el cuerpo ya ha desaparecido. */
  updateDeath(dt) {
    this.deathT += dt;
    const t = Math.min(1, this.deathT / 0.7);
    // Primero cae acelerando (gravedad) y luego rebota un poco al tocar el suelo
    const e = t < 0.7 ? Math.pow(t / 0.7, 2) : 1 - Math.sin(((t - 0.7) / 0.3) * Math.PI) * 0.08;

    this.model.rotation.x = -e * this.fallAngle;
    this.model.rotation.z = e * this.fallRoll;
    this.model.position.y = e * 0.15 * this.scale;

    const k = Math.min(1, 6 * dt);
    this.upper.rotation.x = lerp(this.upper.rotation.x, 0, k);
    this.neck.rotation.x = lerp(this.neck.rotation.x, -0.3, k);
    this.arms.forEach((a, i) => {
      a.shoulder.rotation.x = lerp(a.shoulder.rotation.x, this.armFlail[i], k);
      a.shoulder.rotation.z = lerp(a.shoulder.rotation.z, a.side * 0.7, k);
      a.elbow.rotation.x = lerp(a.elbow.rotation.x, -0.2, k);
    });
    this.legs.forEach((l, i) => {
      l.hip.rotation.x = lerp(l.hip.rotation.x, this.legSpread[i], k);
      l.knee.rotation.x = lerp(l.knee.rotation.x, 0.25, k);
    });

    // Tras un rato el cuerpo se hunde en el suelo y se elimina
    if (this.deathT > CONFIG.enemies.corpseTime) this.root.position.y -= dt * 0.6;
    return this.root.position.y < -1.2;
  }
}
