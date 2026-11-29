// =============================================================
//  WeaponModels: modelos en primera persona hechos con cajas y
//  cilindros. Cada constructor devuelve { group, muzzle, eject, parts }.
//  El cañón apunta a -Z (hacia donde mira la cámara).
// =============================================================

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { gunMetalDetailMaps, clothDetailMaps, woodPBR } from './textures.js';

// ---------- Materiales compartidos (PBR con mapas procedurales) ----------
const gunPBR = gunMetalDetailMaps();
const clothPBR = clothDetailMaps();
const wPBR = woodPBR();
const M = {
  metal: new THREE.MeshStandardMaterial({ color: 0x313438, metalness: 0.78, roughness: 0.9, normalMap: gunPBR.normalMap, roughnessMap: gunPBR.roughnessMap }),
  darkMetal: new THREE.MeshStandardMaterial({ color: 0x1d1f22, metalness: 0.82, roughness: 0.85, normalMap: gunPBR.normalMap, roughnessMap: gunPBR.roughnessMap }),
  polymer: new THREE.MeshStandardMaterial({ color: 0x4b5232, roughness: 0.85, normalMap: clothPBR.normalMap }),
  tan: new THREE.MeshStandardMaterial({ color: 0x8a7a58, roughness: 0.85, normalMap: clothPBR.normalMap }),
  wood: new THREE.MeshStandardMaterial({ color: 0x7c5836, map: wPBR.map, normalMap: wPBR.normalMap, roughnessMap: wPBR.roughnessMap, roughness: 1.0 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x2050a0, metalness: 0.92, roughness: 0.08 }),
  glove: new THREE.MeshStandardMaterial({ color: 0x2a2620, roughness: 0.88, normalMap: clothPBR.normalMap }),
  sleeve: new THREE.MeshStandardMaterial({ color: 0x5b6b3a, roughness: 1.0, normalMap: clothPBR.normalMap, roughnessMap: clothPBR.roughnessMap, flatShading: true }),
  gold: new THREE.MeshStandardMaterial({ color: 0xd4a017, metalness: 1, roughness: 0.25, normalMap: gunPBR.normalMap, emissive: 0x3a2800, emissiveIntensity: 0.6 }),
  // Acento neón (solo en el arma legendaria, que viene del gambling)
  neon: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.4, 2.6), toneMapped: false }),
};

/** Pequeño ayudante para añadir piezas a un grupo. */
function builder(group) {
  return {
    box(w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      group.add(m);
      return m;
    },
    cyl(r, len, mat, x, y, z, seg = 10) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2), mat);
      m.position.set(x, y, z);
      group.add(m);
      return m;
    },
    point(x, y, z) {
      const o = new THREE.Object3D();
      o.position.set(x, y, z);
      group.add(o);
      return o;
    },
  };
}

/** Manos y mangas. gripZ = mano derecha, foreZ = mano izquierda. */
function addHands(b, gripZ, foreZ, foreY = -0.06) {
  b.box(0.08, 0.08, 0.11, M.glove, 0.005, -0.1, gripZ);
  b.box(0.1, 0.1, 0.38, M.sleeve, 0.06, -0.16, gripZ + 0.22, 0.35, -0.15);
  b.box(0.09, 0.07, 0.12, M.glove, -0.02, foreY, foreZ);
  b.box(0.1, 0.1, 0.42, M.sleeve, -0.14, foreY - 0.07, foreZ + 0.2, 0.2, 0.6);
}

// =============================================================
//  Modelos
// =============================================================
const BUILDERS = {
  rifle(g) {
    const b = builder(g);
    b.box(0.07, 0.09, 0.36, M.metal, 0, 0, 0);
    b.box(0.035, 0.02, 0.32, M.metal, 0, 0.055, -0.03);
    b.box(0.03, 0.045, 0.04, M.metal, 0, 0.085, 0.1);
    b.box(0.012, 0.05, 0.012, M.metal, 0, 0.06, -0.42);
    b.box(0.075, 0.075, 0.26, M.polymer, 0, -0.005, -0.3);
    b.cyl(0.012, 0.3, M.metal, 0, 0.005, -0.5);
    b.cyl(0.019, 0.07, M.metal, 0, 0.005, -0.67);
    b.box(0.05, 0.17, 0.08, M.metal, 0, -0.12, -0.08, 0.25);
    b.box(0.045, 0.12, 0.06, M.polymer, 0, -0.09, 0.1, -0.35);
    b.box(0.05, 0.08, 0.24, M.polymer, 0, -0.02, 0.29);
    addHands(b, 0.12, -0.32);
    return { muzzle: b.point(0, 0.005, -0.72), eject: b.point(0.045, 0.02, -0.02), parts: {} };
  },

  smg(g) {
    const b = builder(g);
    b.box(0.065, 0.085, 0.26, M.darkMetal, 0, 0, 0);
    b.box(0.03, 0.02, 0.2, M.metal, 0, 0.052, -0.02);
    b.cyl(0.013, 0.14, M.metal, 0, 0.01, -0.2);
    b.cyl(0.024, 0.18, M.darkMetal, 0, 0.01, -0.34);          // silenciador
    b.box(0.04, 0.24, 0.05, M.darkMetal, 0, -0.15, -0.05, 0.08); // cargador largo
    b.box(0.045, 0.11, 0.055, M.tan, 0, -0.085, 0.07, -0.3);
    b.box(0.055, 0.06, 0.1, M.tan, 0, -0.05, -0.12);            // empuñadura delantera
    b.box(0.015, 0.015, 0.2, M.metal, 0.02, -0.01, 0.22);       // culata plegable
    b.box(0.015, 0.015, 0.2, M.metal, -0.02, -0.01, 0.22);
    b.box(0.05, 0.06, 0.015, M.metal, 0, -0.02, 0.32);
    addHands(b, 0.09, -0.12, -0.1);
    return { muzzle: b.point(0, 0.01, -0.45), eject: b.point(0.04, 0.02, -0.02), parts: {} };
  },

  shotgun(g) {
    const b = builder(g);
    b.box(0.08, 0.1, 0.3, M.darkMetal, 0, 0, 0);
    b.cyl(0.021, 0.58, M.metal, 0, 0.02, -0.42);                // cañón
    b.cyl(0.016, 0.48, M.metal, 0, -0.03, -0.37);               // depósito tubular
    const pump = b.box(0.075, 0.065, 0.17, M.wood, 0, -0.035, -0.36);
    b.box(0.065, 0.11, 0.3, M.wood, 0, -0.03, 0.3, -0.08);      // culata
    b.box(0.045, 0.12, 0.06, M.wood, 0, -0.09, 0.1, -0.35);
    b.box(0.01, 0.025, 0.01, M.metal, 0, 0.045, -0.68);         // punto de mira
    addHands(b, 0.12, -0.36, -0.08);
    return { muzzle: b.point(0, 0.02, -0.72), eject: b.point(0.05, 0.02, -0.04), parts: { pump } };
  },

  sniper(g) {
    const b = builder(g);
    b.box(0.06, 0.08, 0.36, M.polymer, 0, 0, 0);
    b.cyl(0.013, 0.62, M.darkMetal, 0, 0.01, -0.5);
    b.cyl(0.02, 0.08, M.darkMetal, 0, 0.01, -0.84);             // freno de boca
    b.cyl(0.028, 0.3, M.darkMetal, 0, 0.09, -0.02);             // mira telescópica
    b.cyl(0.034, 0.04, M.darkMetal, 0, 0.09, -0.17);
    b.cyl(0.032, 0.04, M.darkMetal, 0, 0.09, 0.13);
    b.box(0.03, 0.04, 0.04, M.metal, 0, 0.055, -0.08);
    b.box(0.03, 0.04, 0.04, M.metal, 0, 0.055, 0.06);
    b.box(0.045, 0.1, 0.07, M.metal, 0, -0.09, -0.06);
    b.box(0.045, 0.12, 0.06, M.polymer, 0, -0.09, 0.1, -0.35);
    b.box(0.055, 0.1, 0.3, M.polymer, 0, -0.025, 0.32);
    b.box(0.012, 0.012, 0.22, M.metal, 0.02, -0.03, -0.42, 0.12);   // bípode plegado
    b.box(0.012, 0.012, 0.22, M.metal, -0.02, -0.03, -0.42, 0.12);
    addHands(b, 0.12, -0.28);
    return { muzzle: b.point(0, 0.01, -0.9), eject: b.point(0.04, 0.02, 0.0), parts: {} };
  },

  launcher(g) {
    const b = builder(g);
    b.cyl(0.05, 0.5, M.polymer, 0, 0.0, -0.22, 14);              // tubo
    b.cyl(0.056, 0.04, M.darkMetal, 0, 0.0, -0.47, 14);
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.14, 6).rotateX(Math.PI / 2), M.darkMetal);
    drum.position.set(0, -0.02, 0.07);
    g.add(drum);                                                 // tambor (gira al disparar)
    b.box(0.045, 0.12, 0.06, M.polymer, 0, -0.12, 0.17, -0.35);
    b.box(0.05, 0.08, 0.2, M.polymer, 0, -0.04, 0.3);
    b.box(0.06, 0.06, 0.1, M.polymer, 0, -0.08, -0.25);
    b.box(0.006, 0.06, 0.006, M.metal, 0, 0.08, -0.38);          // mira abatible
    b.box(0.05, 0.006, 0.006, M.metal, 0, 0.11, -0.38);
    addHands(b, 0.17, -0.25, -0.1);
    return { muzzle: b.point(0, 0, -0.5), eject: b.point(0.06, 0.0, 0.07), parts: { drum } };
  },

  legendary(g) {
    const b = builder(g);
    b.box(0.075, 0.095, 0.38, M.gold, 0, 0, 0);
    b.box(0.04, 0.025, 0.34, M.darkMetal, 0, 0.06, -0.03);
    b.box(0.08, 0.08, 0.28, M.gold, 0, -0.005, -0.32);
    b.cyl(0.014, 0.32, M.darkMetal, 0, 0.005, -0.52);
    b.cyl(0.026, 0.1, M.gold, 0, 0.005, -0.7);
    b.box(0.055, 0.2, 0.09, M.gold, 0, -0.13, -0.08, 0.2);
    b.box(0.045, 0.12, 0.06, M.darkMetal, 0, -0.09, 0.1, -0.35);
    b.box(0.055, 0.09, 0.26, M.gold, 0, -0.02, 0.3);
    // Tiras de neón cian
    b.box(0.004, 0.02, 0.5, M.neon, 0.041, 0.0, -0.15);
    b.box(0.004, 0.02, 0.5, M.neon, -0.041, 0.0, -0.15);
    b.box(0.02, 0.004, 0.3, M.neon, 0, 0.074, -0.03);
    addHands(b, 0.12, -0.34);
    return { muzzle: b.point(0, 0.005, -0.76), eject: b.point(0.045, 0.02, -0.02), parts: {} };
  },
};

/** Construye el modelo de un arma por su id. */
export function buildWeaponModel(id) {
  const group = new THREE.Group();
  const res = BUILDERS[id](group);
  group.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  return { group, ...res };
}

/** Aplica una apariencia desbloqueada del Arsenal a los materiales de las armas. */
export function applyWeaponSkin(skinId = 'standard') {
  const skin = CONFIG.progression.skins[skinId] ?? CONFIG.progression.skins.standard;
  M.metal.color.setHex(skin.metal);
  M.darkMetal.color.setHex(skin.dark);
  M.polymer.color.setHex(skin.polymer);
  M.tan.color.setHex(skin.tan);

  const isGold = skinId === 'gold';
  M.metal.metalness = isGold ? 0.98 : 0.78;
  M.metal.roughness = isGold ? 0.28 : 0.9;
  M.metal.emissive.setHex(isGold ? 0x2a1d00 : 0x000000);

  if (skin.accent) {
    M.polymer.emissive.setHex(skin.accent);
    M.polymer.emissiveIntensity = isGold ? 0.12 : 0.16;
  } else {
    M.polymer.emissive.setHex(0x000000);
    M.polymer.emissiveIntensity = 0;
  }
}
