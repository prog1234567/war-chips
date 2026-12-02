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
  // Equipo de los tipos nuevos + historia (camuflaje, AK-47, ghillie, cinta, bolsa, gorra, barba)
  neck: new THREE.CylinderGeometry(0.065, 0.075, 0.1, 7).translate(0, 0.04, 0),
  cap: box(0.24, 0.09, 0.25, 0.25, 0),
  capVisor: box(0.22, 0.025, 0.12, 0.22, 0.15),
  beard: box(0.19, 0.11, 0.09, 0.06, 0.095),
  bandana: box(0.24, 0.09, 0.24, 0.08, 0.01),
  ammoBelt: box(0.46, 0.09, 0.06),
  ghillie: box(0.56, 0.72, 0.34, 0.34, -0.05),
  ghillieHood: box(0.3, 0.28, 0.3, 0.18, -0.02),
  satchel: box(0.16, 0.24, 0.22),
  akHandguard: box(0.072, 0.08, 0.19),
  akMag: box(0.048, 0.19, 0.075, -0.09, 0.02),
  riotShield: box(0.78, 1.15, 0.06),
  riotWindow: box(0.42, 0.12, 0.07),
  crossV: box(0.06, 0.18, 0.02),
  crossH: box(0.18, 0.06, 0.02),
  bomb: box(0.09, 0.13, 0.06),
  wire: box(0.42, 0.015, 0.015),
  tank: new THREE.CylinderGeometry(0.085, 0.085, 0.42, 8),
  beret: new THREE.CylinderGeometry(0.15, 0.165, 0.07, 10).rotateZ(0.18),
  star: box(0.06, 0.06, 0.02),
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
  // Aviso previo a una ráfaga: destello rojo en la boca del arma (setTelegraph)
  telegraph: new THREE.SpriteMaterial({
    map: getGlowTexture(), color: new THREE.Color(3, 0.35, 0.2), blending: THREE.AdditiveBlending,
    depthWrite: false, depthTest: false, transparent: true, toneMapped: false,
  }),
  riot: std(0x2b3440, { metalness: 0.55, roughness: 0.5 }),
  wood: std(0x7c502e, { roughness: 0.85 }),
  beard: std(0x3a2b20, { roughness: 0.95 }),
  ghillie: std(0x525838, { roughness: 0.98 }),
  redCross: new THREE.MeshBasicMaterial({ color: 0xd01818 }),
  bomb: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.25, 0.15), toneMapped: false }),
  tank: std(0x6a7a3a, { metalness: 0.4, roughness: 0.5 }),
  gold: std(0xd4a017, { metalness: 0.9, roughness: 0.3 }),
  // Icono dorado sobre la cabeza de los enemigos reforzados por un comandante
  buff: new THREE.SpriteMaterial({
    map: getGlowTexture(), color: 0xffc23a, blending: THREE.AdditiveBlending,
    depthWrite: false, transparent: true, opacity: 0.85,
  }),
};

const camoCache = new Map();
function camoTexture(hex) {
  if (camoCache.has(hex)) return camoCache.get(hex);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const base = new THREE.Color(hex);
  const dark = base.clone().multiplyScalar(0.68);
  const light = base.clone().lerp(new THREE.Color(0xc2b48a), 0.28);
  ctx.fillStyle = `#${base.getHexString()}`;
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 48; i++) {
    ctx.fillStyle = i % 2 === 0 ? `#${dark.getHexString()}` : `#${light.getHexString()}`;
    ctx.beginPath();
    ctx.ellipse(
      ((i * 53) % 128), ((i * 89) % 128),
      8 + (i % 5) * 3, 5 + (i % 4) * 2.5, (i * 0.7), 0, Math.PI * 2
    );
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  camoCache.set(hex, tex);
  return tex;
}

const typeMaterials = new Map();
let enemyContrastBoost = false;
export function setEnemyContrast(on) {
  enemyContrastBoost = Boolean(on);
  for (const [k, list] of typeMaterials) {
    if (!k.startsWith('story_')) continue;
    for (const v of list) {
      v.uniform.emissive.setHex(enemyContrastBoost ? 0x3a1c12 : 0x100806);
      v.uniform.emissiveIntensity = enemyContrastBoost ? 0.55 : 0.18;
      v.helmet.emissive.setHex(enemyContrastBoost ? 0x3a1c12 : 0x000000);
      v.helmet.emissiveIntensity = enemyContrastBoost ? 0.45 : 0;
    }
  }
}

function materialsFor(key, cfg) {
  const matKey = `${key}|${cfg.uniform}|${cfg.vest}|${cfg.helmet}`;
  if (!typeMaterials.has(matKey)) {
    const useCamo = key.startsWith('story_');
    const camo = useCamo ? camoTexture(cfg.uniform) : null;
    const variants = [0.92, 1.0, 1.08].map((shade) => {
      const tint = (hex, k) => new THREE.Color(hex).multiplyScalar(k);
      return {
        uniform: std(tint(useCamo ? 0xffffff : cfg.uniform, shade), {
          map: camo, normalMap: clothPBR.normalMap, roughnessMap: clothPBR.roughnessMap, roughness: 1.0,
          emissive: useCamo ? (enemyContrastBoost ? 0x3a1c12 : 0x100806) : 0x000000,
          emissiveIntensity: useCamo ? (enemyContrastBoost ? 0.55 : 0.18) : 0,
        }),
        vest: std(tint(cfg.vest, shade), { normalMap: clothPBR.normalMap, roughnessMap: clothPBR.roughnessMap, roughness: 0.95 }),
        helmet: std(tint(cfg.helmet, shade), { roughness: 0.6, metalness: 0.2 }),
      };
    });
    typeMaterials.set(matKey, variants);
  }
  const list = typeMaterials.get(matKey);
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
    // Equipo según CONFIG.enemies.types[tipo].gear
    const gear = cfg.gear ?? {};
    const isStory = typeKey.startsWith('story_');
    const variant = isStory ? Math.floor(Math.random() * 3) : 0;
    this._variantKey = isStory ? `${typeKey}_v${variant}` : typeKey;

    if (gear.antenna) add(this.upper, GEO.antenna, SHARED.metal, -0.14, 0.68, -0.28);
    if (gear.pads) {
      for (const sx of [-1, 1]) add(this.upper, GEO.pad, m.vest, 0.33 * sx, 0.62, 0);
    }
    if (gear.ammoBelt) {
      add(this.upper, GEO.ammoBelt, SHARED.brass, 0, 0.38, 0.21);
    }
    if (gear.ghillie) {
      add(this.upper, GEO.ghillie, SHARED.ghillie, 0, 0.04, 0);
    }
    if (gear.satchel) {
      add(this.upper, GEO.satchel, m.vest, 0.28, 0.14, -0.05);
    }
    if (gear.medic) {
      add(this.upper, GEO.crossV, SHARED.redCross, 0, 0.36, 0.18);
      add(this.upper, GEO.crossH, SHARED.redCross, 0, 0.36, 0.18);
      add(this.upper, GEO.crossV, SHARED.redCross, 0, 0.38, -0.33);
      add(this.upper, GEO.crossH, SHARED.redCross, 0, 0.38, -0.33);
    }
    if (gear.bomb) {
      for (const bx of [-0.17, -0.06, 0.06, 0.17]) add(this.upper, GEO.bomb, SHARED.bomb, bx, 0.3, 0.2);
      add(this.upper, GEO.wire, SHARED.metal, 0, 0.4, 0.21);
    }
    if (gear.tank) {
      for (const tx of [-0.1, 0.1]) add(this.upper, GEO.tank, SHARED.tank, tx, 0.38, -0.3);
    }
    if (gear.shield) {
      add(this.upper, GEO.riotShield, SHARED.riot, -0.05, 0.28, 0.5);
      add(this.upper, GEO.riotWindow, SHARED.visor, -0.05, 0.62, 0.5);
    }

    // --- Cabeza, cuello y casco/gorra/variación ---
    this.neck = pivot(this.upper, 0, 0.62, 0);
    add(this.neck, GEO.neck, SHARED.skin);
    add(this.neck, GEO.head, SHARED.skin);
    if (gear.heavyHelmet) {
      add(this.neck, GEO.heavyHelmet, m.helmet);
      add(this.neck, GEO.visor, SHARED.visor, 0, 0.16, 0.165);
    } else if (gear.beret) {
      add(this.neck, GEO.beret, m.helmet, 0.02, 0.28, 0);
      add(this.neck, GEO.star, SHARED.gold, 0.06, 0.29, 0.15);
    } else if (isStory && variant === 1 && !gear.ghillie) {
      add(this.neck, GEO.cap, m.helmet);
      add(this.neck, GEO.capVisor, m.helmet);
    } else {
      add(this.neck, GEO.helmet, m.helmet, 0, 0.17, 0);
      add(this.neck, GEO.helmetRim, SHARED.boots, 0, 0.17, 0);
    }
    if (gear.ghillie) add(this.neck, GEO.ghillieHood, SHARED.ghillie);
    if (gear.goggles || (isStory && variant === 2)) add(this.neck, GEO.goggles, SHARED.visor, 0, 0.2, 0.15);
    if (isStory && variant === 1) add(this.neck, GEO.beard, SHARED.beard);
    if (isStory && variant === 2) add(this.neck, GEO.bandana, m.vest);

    // --- Brazos (hombro → codo), en pose de sujetar el fusil ---
    this.arms = [-1, 1].map((side) => {
      const shoulder = pivot(this.upper, 0.31 * side, 0.55, 0);
      add(shoulder, GEO.upperArm, m.uniform);
      const elbow = pivot(shoulder, 0, -0.3, 0);
      add(elbow, GEO.foreArm, m.uniform);
      add(elbow, GEO.hand, SHARED.skin, 0, -0.28, 0);
      return { shoulder, elbow, side };
    });

    // --- Fusil (con variante AK-47 de madera y cargador curvo para historia) ---
    this.gun = pivot(this.upper, 0.06, 0.34, 0.32);
    if (gear.bigGun) this.gun.scale.setScalar(1.3);
    if (gear.longGun) this.gun.scale.set(1, 1, 1.55);
    add(this.gun, GEO.gunBody, SHARED.metal);
    add(this.gun, GEO.gunBarrel, SHARED.metal, 0, 0.01, 0.4);
    if (gear.ak47) {
      add(this.gun, GEO.akHandguard, SHARED.wood, 0, 0.005, 0.22);
      add(this.gun, GEO.akMag, SHARED.metal, 0, -0.04, 0.09);
      add(this.gun, GEO.gunStock, SHARED.wood, 0, -0.01, -0.3);
    } else {
      add(this.gun, GEO.gunMag, SHARED.metal, 0, -0.05, 0.08);
      add(this.gun, GEO.gunStock, m.vest, 0, -0.01, -0.3);
    }
    if (gear.optic) add(this.gun, GEO.gunOptic, SHARED.visor, 0, 0.07, 0.02);
    this.muzzle = pivot(this.gun, 0, 0.01, 0.58);
    this.buildMerged(this._variantKey, parts, pivotIds);
    this.muzzleFlash = new THREE.Sprite(SHARED.muzzle);
    this.muzzleFlash.scale.setScalar(0.45);
    this.muzzleFlash.visible = false;
    this.muzzle.add(this.muzzleFlash);
    // Destello cálido en la cara del tirador al disparar
    this.faceGlow = new THREE.Sprite(SHARED.muzzle);
    this.faceGlow.scale.setScalar(0.32);
    this.faceGlow.position.set(0, 0.12, 0.16);
    this.faceGlow.visible = false;
    this.neck.add(this.faceGlow);
    // Destello de aviso (rojo, pulsante) antes de cada ráfaga
    this.telegraphFlash = new THREE.Sprite(SHARED.telegraph);
    this.telegraphFlash.scale.setScalar(0.4);
    this.telegraphFlash.visible = false;
    this.telegraphFlash.renderOrder = 5;
    this.muzzle.add(this.telegraphFlash);
    this.telegraphOn = false;
    this.telegraphT = 0;

    // Infiltrado: materiales propios para poder hacerlo casi invisible
    this.cloakable = Boolean(cfg.cloak);
    this.opacity = 1;
    if (this.cloakable) {
      for (const mesh of this.meshes) {
        const mat = mesh.userData.mat.clone();
        mat.transparent = true;
        mesh.material = mesh.userData.mat = mat;
      }
    }

    // Icono de "reforzado por el comandante"
    this.buffIcon = new THREE.Sprite(SHARED.buff);
    this.buffIcon.scale.setScalar(0.45);
    this.buffIcon.position.y = 2.25;
    this.buffIcon.visible = false;
    this.model.add(this.buffIcon);

    // Aura del comandante (anillo en el suelo, no escala con el modelo)
    if (cfg.aura) {
      const r = cfg.aura.radius;
      this.auraRing = new THREE.Mesh(
        new THREE.RingGeometry(r - 0.18, r, 48).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(cfg.aura.color).multiplyScalar(1.6), toneMapped: false, transparent: true,
          opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
        })
      );
      this.auraRing.position.y = 0.05;
      this.auraRing.userData.noSSAO = true;
      this.root.add(this.auraRing);
    }

    // --- Hitboxes invisibles (cuerpo y cabeza) ---
    this.hitBody = new THREE.Mesh(GEO.hitBody, SHARED.hitbox);
    this.hitHead = new THREE.Mesh(GEO.hitHead, SHARED.hitbox);
    this.hitHead.position.y = 1.7;
    this.model.add(this.hitBody, this.hitHead);
    this.hitboxes = [this.hitBody, this.hitHead];

    // --- Estado de animación ---
    this.walkPhase = Math.random() * 10;
    this.hitReact = 0;
    this.hitSide = 0;
    this.reloadT = 0;
    this.throwT = 0;
    this.gunKick = 0;
    this.flashTimer = 0;
    this.flashOn = false;
    this.dead = false;
    this.deathT = 0;
    this.deathStyle = 0;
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
      for (const mesh of this.coreMeshes) mesh.castShadow = shadow && this.opacity >= 0.99;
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
    this.setTelegraph(false);
    this.walkPhase = Math.random() * 10;
    this.root.position.set(0, 0, 0);
    this.root.rotation.set(0, 0, 0);
    this.root.visible = true;
    this.model.position.set(0, 0, 0);
    this.model.rotation.set(0, 0, 0);
    if (!this.hitBody.parent) this.model.add(this.hitBody, this.hitHead);
    for (const a of this.arms) a.shoulder.rotation.set(0, 0, 0);
    this.setLod(false, true);
    this.setOpacity(1);
    this.setBuffed(false);
    if (this.auraRing) this.auraRing.visible = true;
  }

  /** Opacidad del modelo (solo infiltrados: camuflaje óptico). */
  setOpacity(o) {
    if (!this.cloakable || Math.abs(o - this.opacity) < 0.01) return;
    this.opacity = o;
    const solid = o >= 0.99;
    for (const mesh of this.meshes) {
      const mat = mesh.userData.mat;
      mat.opacity = o;
      mat.depthWrite = solid;
      mesh.castShadow = solid && this.coreMeshes.includes(mesh) && this.lodShadow;
    }
  }

  /** Icono dorado de "reforzado" (aura del comandante). */
  setBuffed(on) {
    this.buffIcon.visible = on;
  }

  /** Activa/desactiva el flash blanco cambiando el material de todas las piezas. */
  setFlash(on) {
    if (on === this.flashOn) return;
    this.flashOn = on;
    for (const mesh of this.meshes) mesh.material = on ? SHARED.flash : mesh.userData.mat;
  }

  /** Destello de boca, luz en la cara del tirador y retroceso del arma. */
  fire() {
    this.flashTimer = 0.06;
    this.muzzleFlash.visible = true;
    this.muzzleFlash.material.rotation = Math.random() * Math.PI;
    if (this.faceGlow) this.faceGlow.visible = true;
    this.gunKick = 1;
  }

  triggerReload() {
    this.reloadT = 0.9;
  }

  triggerThrow() {
    this.throwT = 0.6;
  }

  /** Aviso previo a la ráfaga: destello rojo pulsante en la boca del arma. */
  setTelegraph(on) {
    if (on === this.telegraphOn) return;
    this.telegraphOn = on;
    this.telegraphT = 0;
    this.telegraphFlash.visible = on;
  }

  /** Impacto recibido: reacción direccional del tronco. */
  hit(strength, side = 0) {
    this.hitReact = Math.min(1.2, this.hitReact + strength);
    this.hitSide = side;
  }

  /**
   * Animación procedural: reposo, caminar, correr, agacharse/cobertura,
   * recargar, lanzar granada, reacción de impacto y salto de obstáculo.
   */
  animate(dt, moveSpeed, melee, state = null) {
    const amp = Math.min(1, moveSpeed / 3);
    const runK = Math.max(0, Math.min(1, (moveSpeed - 3.5) / 3.0));
    const crouch = Boolean(state?.crouching);
    const vault = Boolean(state?.vaulting);
    this.walkPhase += dt * (1.8 + moveSpeed * 1.75) / this.scale;
    const s = Math.sin(this.walkPhase);
    const c = Math.cos(this.walkPhase);

    // Piernas y rodillas (agachado / salto de ventana / caminar / correr)
    const crouchBend = crouch ? 0.55 : 0;
    const stride = (0.62 + runK * 0.25) * amp + (vault ? 0.45 : 0);
    this.legs[0].hip.rotation.x = s * stride - crouchBend;
    this.legs[1].hip.rotation.x = -s * stride - crouchBend;
    this.legs[0].knee.rotation.x = Math.max(0, c) * 0.9 * amp + crouchBend * 1.6;
    this.legs[1].knee.rotation.x = Math.max(0, -c) * 0.9 * amp + crouchBend * 1.6;

    // Altura de cadera y giro del tronco
    const targetY = crouch ? -0.32 : (Math.abs(c) * 0.05 * amp + (vault ? 0.22 : 0));
    this.model.position.y = lerp(this.model.position.y, targetY, Math.min(1, 12 * dt));
    this.upper.rotation.y = s * 0.08 * amp;

    // Reacción direccional al impacto
    this.hitReact -= this.hitReact * Math.min(1, 8 * dt);
    this.upper.rotation.x = (melee ? 0.15 * amp : runK * 0.14) + (crouch ? 0.18 : 0) - this.hitReact * 0.45;
    this.upper.rotation.z = this.hitReact * this.hitSide * 0.28;
    this.neck.rotation.x = -this.hitReact * 0.35;

    // Brazos: recarga / lanzamiento / apuntando
    const sway = s * 0.06 * amp;
    const [left, right] = this.arms;
    if (this.throwT > 0) {
      this.throwT = Math.max(0, this.throwT - dt);
      const tk = Math.sin((this.throwT / 0.6) * Math.PI);
      right.shoulder.rotation.set(-2.3 * tk - 0.6, 0, -0.3);
      right.elbow.rotation.x = -0.25;
      left.shoulder.rotation.set(-1.1, 0, 0.45);
    } else if (this.reloadT > 0) {
      this.reloadT = Math.max(0, this.reloadT - dt);
      const rk = Math.sin((this.reloadT / 0.9) * Math.PI);
      right.shoulder.rotation.set(-1.15, 0.2 * rk, 0);
      left.shoulder.rotation.set(-0.85 + 0.35 * rk, 0, 0.65);
      left.elbow.rotation.x = -0.95;
    } else {
      right.shoulder.rotation.set(-1.25 + sway, 0, 0);
      right.elbow.rotation.x = -0.35;
      left.shoulder.rotation.set(-1.1 - sway, 0, 0.45);
      left.elbow.rotation.x = -0.5;
    }

    // Retroceso del arma y destello
    this.gunKick -= this.gunKick * Math.min(1, 14 * dt);
    this.gun.position.z = 0.32 - this.gunKick * 0.08;
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) {
        this.muzzleFlash.visible = false;
        if (this.faceGlow) this.faceGlow.visible = false;
      }
    }
    if (this.telegraphOn) {
      this.telegraphT += dt;
      const grow = Math.min(1, this.telegraphT / 0.25);
      this.telegraphFlash.scale.setScalar((0.25 + 0.35 * grow) * (0.85 + 0.15 * Math.sin(this.telegraphT * 50)) / this.scale);
    }
  }

  /** Empieza una de 3 animaciones distintas de muerte. */
  die() {
    this.dead = true;
    this.deathT = 0;
    this.deathStyle = Math.floor(Math.random() * 3); // 0: atrás, 1: rodillas adelante, 2: giro lateral
    this.setFlash(false);
    this.setOpacity(1);
    this.setBuffed(false);
    this.setTelegraph(false);
    if (this.auraRing) this.auraRing.visible = false;
    this.muzzleFlash.visible = false;
    if (this.faceGlow) this.faceGlow.visible = false;
    this.model.remove(this.hitBody, this.hitHead);
    this.fallAngle = Math.PI / 2 * (0.9 + Math.random() * 0.1);
    this.fallRoll = (this.deathStyle === 2 ? (Math.random() < 0.5 ? -1.2 : 1.2) : (Math.random() - 0.5) * 0.5);
    this.armFlail = [-2.4 - Math.random() * 0.6, -2.4 - Math.random() * 0.6];
    this.legSpread = [0.2 + Math.random() * 0.3, -0.1 - Math.random() * 0.3];
  }

  /** Avanza la caída según deathStyle. Devuelve true cuando el cuerpo ya ha desaparecido. */
  updateDeath(dt) {
    this.deathT += dt;
    const t = Math.min(1, this.deathT / 0.72);
    const e = t < 0.7 ? Math.pow(t / 0.7, 2) : 1 - Math.sin(((t - 0.7) / 0.3) * Math.PI) * 0.08;

    if (this.deathStyle === 1) {
      // Cae de rodillas hacia delante
      this.model.rotation.x = e * this.fallAngle * 0.92;
      this.model.rotation.z = e * this.fallRoll * 0.35;
      this.model.position.y = e * 0.12 * this.scale;
    } else if (this.deathStyle === 2) {
      // Giro lateral
      this.model.rotation.x = -e * this.fallAngle * 0.55;
      this.model.rotation.z = e * this.fallRoll;
      this.model.position.y = e * 0.16 * this.scale;
    } else {
      // Caída hacia atrás
      this.model.rotation.x = -e * this.fallAngle;
      this.model.rotation.z = e * this.fallRoll;
      this.model.position.y = e * 0.15 * this.scale;
    }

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