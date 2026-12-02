// =============================================================
//  WeaponModels: modelos en primera persona hechos con cajas redondeadas
//  y cilindros. Cada constructor devuelve { group, muzzle, eject, parts }.
//  El cañón apunta a -Z (hacia donde mira la cámara).
//  parts (opcionales, las anima weapon.js):
//   mag (cae al recargar) · slide (retrocede al disparar) · pump · drum
//   cylinder (tambor que gira) · heat (emisivo según calor) · charge (brillo de carga)
//   coil (gira al disparar)
//  Las piezas estáticas de cada arma se fusionan por material al final
//  (buildWeaponModel), así que el detalle extra apenas cuesta llamadas de dibujo.
// =============================================================

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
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
  copper: new THREE.MeshStandardMaterial({ color: 0xb86b2a, metalness: 1, roughness: 0.35 }),
  // Acento neón (armas del casino y experimentales)
  neon: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.4, 2.6), toneMapped: false }),
  // Nuevos: acero pulido, latón, goma, cartuchos, punto rojo y tubo de cristal
  steel: new THREE.MeshStandardMaterial({ color: 0x8b8f95, metalness: 1, roughness: 0.38 }),
  brass: new THREE.MeshStandardMaterial({ color: 0xb08d3a, metalness: 1, roughness: 0.32 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x0e0e0e, roughness: 1 }),
  shell: new THREE.MeshStandardMaterial({ color: 0xa8201c, roughness: 0.55 }),
  redDot: new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.15, 0.1), toneMapped: false }),
  tube: new THREE.MeshStandardMaterial({ color: 0x7fdcff, transparent: true, opacity: 0.18, roughness: 0.1, metalness: 0.2, depthWrite: false }),
};

/** Ayudante para añadir piezas a un grupo. */
function builder(group) {
  const add = (m, x, y, z, rx = 0, ry = 0, rz = 0) => {
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    group.add(m);
    return m;
  };
  return {
    group,
    box(w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
      return add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat), x, y, z, rx, ry, rz);
    },
    /** Caja con aristas biseladas (r = radio del bisel). */
    rbox(w, h, d, r, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
      const rr = Math.min(r, Math.min(w, h, d) * 0.45);
      return add(new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, rr), mat), x, y, z, rx, ry, rz);
    },
    /** Cilindro. axis: 'z' (por defecto, along el cañón), 'x' o 'y'. */
    cyl(r, len, mat, x, y, z, seg = 10, axis = 'z') {
      const g = new THREE.CylinderGeometry(r, r, len, seg);
      if (axis === 'z') g.rotateX(Math.PI / 2);
      else if (axis === 'x') g.rotateZ(Math.PI / 2);
      return add(new THREE.Mesh(g, mat), x, y, z);
    },
    /** Cono truncado a lo largo de Z: rFront (hacia -Z) y rBack (hacia +Z). */
    cone(rFront, rBack, len, mat, x, y, z, seg = 12) {
      const g = new THREE.CylinderGeometry(rBack, rFront, len, seg).rotateX(Math.PI / 2);
      return add(new THREE.Mesh(g, mat), x, y, z);
    },
    sph(r, mat, x, y, z, seg = 10) {
      return add(new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.max(4, Math.round(seg * 0.7))), mat), x, y, z);
    },
    ring(r, tube, mat, x, y, z) {
      return add(new THREE.Mesh(new THREE.TorusGeometry(r, tube, 6, 14), mat), x, y, z);
    },
    point(x, y, z) {
      const o = new THREE.Object3D();
      o.position.set(x, y, z);
      group.add(o);
      return o;
    },
    /** Subgrupo (pieza móvil): devuelve otro builder; su .group es la pieza animada. */
    sub(x, y, z, rx = 0) {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.x = rx;
      group.add(g);
      return builder(g);
    },
  };
}

// ---------- Brazos y manos ----------
// Materiales propios de los brazos (mangas suaves, piel, correas y protecciones)
const ARM = {
  sleeve: new THREE.MeshStandardMaterial({ color: 0x5b6b3a, roughness: 1.0, normalMap: clothPBR.normalMap, roughnessMap: clothPBR.roughnessMap }),
  sleeveDark: new THREE.MeshStandardMaterial({ color: 0x46532c, roughness: 1.0, normalMap: clothPBR.normalMap, roughnessMap: clothPBR.roughnessMap }),
  skin: new THREE.MeshStandardMaterial({ color: 0xb98c68, roughness: 0.78 }),
  cuff: new THREE.MeshStandardMaterial({ color: 0x1c1a17, roughness: 0.9, normalMap: clothPBR.normalMap }),
  pad: new THREE.MeshStandardMaterial({ color: 0x3b362d, roughness: 0.75, normalMap: clothPBR.normalMap }),
  plate: new THREE.MeshStandardMaterial({ color: 0x15171a, metalness: 0.6, roughness: 0.55 }),
};
const _UP = new THREE.Vector3(0, 1, 0);
const _FWD = new THREE.Vector3(0, 0, 1);

/** Segmento cónico entre dos puntos: antebrazos, mangas, puños. */
function limb(group, from, to, r0, r1, mat, seg = 12) {
  const a = new THREE.Vector3(...from);
  const c = new THREE.Vector3(...to);
  const dir = c.clone().sub(a);
  const len = dir.length();
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, len, seg), mat);
  m.position.copy(a).add(c).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(_UP, dir.normalize());
  m.scale.set(1, 1, 0.88); // sección ligeramente ovalada
  group.add(m);
  return m;
}

/**
 * Brazo: guante → correa de velcro → antebrazo con la piel al aire → manga remangada
 * (dos dobleces) → manga hasta el codo, que sale por abajo de la pantalla.
 */
function arm(b, wrist, elbow, rW, rE, { watch = false } = {}) {
  const g = b.group;
  const w = new THREE.Vector3(...wrist);
  const e = new THREE.Vector3(...elbow);
  const at = (t) => w.clone().lerp(e, t).toArray();
  limb(g, wrist, at(0.1), rW * 0.95, rW * 1.04, M.glove);              // muñeca del guante
  limb(g, at(0.055), at(0.125), rW * 1.1, rW * 1.12, ARM.cuff);        // correa de velcro
  limb(g, at(0.12), at(0.4), rW * 0.92, rW * 1.12, ARM.skin);          // antebrazo
  limb(g, at(0.38), at(0.46), rW * 1.38, rW * 1.32, ARM.sleeveDark);   // 1.er doblez de la manga
  limb(g, at(0.45), at(0.53), rW * 1.5, rW * 1.42, ARM.sleeve);        // 2.º doblez
  limb(g, at(0.52), at(0.85), rE * 0.9, rE * 0.98, ARM.sleeve);        // manga
  limb(g, at(0.8), at(1.0), rE, rE * 1.02, ARM.sleeveDark);            // zona del codo
  if (watch) {
    const d = e.clone().sub(w).normalize();
    const p = new THREE.Vector3(...at(0.2));
    limb(g, at(0.16), at(0.25), rW * 1.1, rW * 1.12, ARM.cuff);        // correa del reloj
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.014, 0.045), M.darkMetal);
    body.position.copy(p); body.position.y += rW * 1.05;
    body.quaternion.setFromUnitVectors(_FWD, d);
    g.add(body);
    const face = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.004, 0.032), M.glass);
    face.position.copy(body.position); face.position.y += 0.009;
    face.quaternion.copy(body.quaternion);
    g.add(face);
  }
}

/** Mano derecha: agarra la empuñadura (dedos de dos falanges, pulgar por la izquierda). */
function gripHand(b, z) {
  const y = -0.095;
  b.box(0.072, 0.095, 0.045, M.glove, 0.0, y, z + 0.04);                         // palma
  b.box(0.074, 0.05, 0.11, M.glove, 0.004, y + 0.032, z + 0.085, -0.3);          // dorso de la mano
  b.box(0.07, 0.016, 0.05, ARM.cuff, 0.004, y + 0.055, z + 0.1, -0.3);           // correa sobre el dorso
  for (let i = 0; i < 4; i++) {
    const fy = y + 0.034 - i * 0.024;
    const wdt = 0.064 - i * 0.002;
    b.box(0.022, 0.02, 0.062, M.glove, 0.036, fy, z + 0.0);                      // falange 1 (lado derecho)
    b.box(wdt, 0.02, 0.026, M.glove, 0.003, fy, z - 0.04);                       // falange 2 (rodea por delante)
    b.box(0.02, 0.017, 0.03, M.glove, -0.032, fy, z - 0.022, 0, -0.2, 0);        // yema
    b.box(0.024, 0.006, 0.016, ARM.pad, 0.036, fy + 0.012, z - 0.015);           // junta
  }
  for (let i = 0; i < 3; i++) b.box(0.016, 0.012, 0.012, ARM.plate, 0.018 - i * 0.017, y + 0.07, z + 0.0); // nudilleras
  b.box(0.066, 0.016, 0.05, ARM.plate, 0.0, y + 0.058, z + 0.03);                // protector de nudillos
  b.box(0.024, 0.024, 0.055, M.glove, -0.042, y + 0.03, z + 0.03, 0, 0.1, 0);    // pulgar: base
  b.box(0.02, 0.02, 0.045, M.glove, -0.044, y + 0.038, z - 0.012, 0.15, 0.2, 0); // pulgar: punta
}

/** Mano izquierda: sujeta el guardamanos desde abajo. */
function supportHand(b, z, y) {
  b.box(0.074, 0.034, 0.1, M.glove, 0.0, y - 0.012, z);                          // palma
  b.box(0.072, 0.045, 0.1, M.glove, -0.006, y - 0.018, z + 0.085, 0.28);         // dorso
  b.box(0.068, 0.014, 0.05, ARM.cuff, -0.006, y - 0.0, z + 0.09, 0.28);          // correa
  for (let i = 0; i < 4; i++) {
    const fz = z - 0.037 + i * 0.025;
    b.box(0.032, 0.02, 0.022, M.glove, 0.026, y - 0.01, fz);                     // falange 1 (sale a la derecha)
    b.box(0.02, 0.05, 0.022, M.glove, 0.05, y + 0.014, fz, 0, 0, -0.1);          // falange 2 (sube)
    b.box(0.026, 0.016, 0.022, M.glove, 0.04, y + 0.042, fz, 0, 0, 0.2);         // yema (se curva)
    b.box(0.006, 0.02, 0.016, ARM.pad, 0.06, y + 0.012, fz);                     // junta
  }
  b.box(0.022, 0.046, 0.026, M.glove, -0.045, y + 0.008, z - 0.008, 0, 0, 0.18); // pulgar: base
  b.box(0.026, 0.016, 0.022, M.glove, -0.036, y + 0.036, z - 0.018, 0, 0, -0.2); // pulgar: punta
  b.box(0.05, 0.012, 0.035, ARM.plate, 0.0, y + 0.0, z + 0.07, 0.28);            // protector de muñeca
}

/** Manos y brazos. gripZ = mano derecha, foreZ = mano izquierda. */
function addHands(b, gripZ, foreZ, foreY = -0.06) {
  gripHand(b, gripZ);
  arm(b, [0.012, -0.1, gripZ + 0.14], [0.17, -0.34, gripZ + 0.62], 0.03, 0.047);
  supportHand(b, foreZ, foreY);
  arm(b, [-0.03, foreY - 0.03, foreZ + 0.14], [-0.21, foreY - 0.3, foreZ + 0.62], 0.03, 0.047, { watch: true });
}

// ---------- Piezas de arma reutilizables ----------
/** Material emisivo propio (cada arma con calor necesita el suyo). */
const heatMaterial = (color, emissive) => new THREE.MeshStandardMaterial({
  color, metalness: 0.8, roughness: 0.45, emissive, emissiveIntensity: 0,
});

/** Riel picatinny: base + dientes. y = altura del centro de la base. */
function rail(b, x, y, z0, z1, mat = M.darkMetal, w = 0.026) {
  const lo = Math.min(z0, z1);
  const len = Math.abs(z1 - z0);
  b.box(w, 0.007, len, mat, x, y, lo + len / 2);
  const n = Math.max(2, Math.floor(len / 0.014));
  for (let i = 0; i < n; i++) {
    b.box(w + 0.002, 0.005, 0.007, mat, x, y + 0.005, lo + 0.007 + i * (len - 0.014) / (n - 1));
  }
}

/** Guardamonte + gatillo. z = centro del guardamonte, y = parte baja del cuerpo. */
function trigger(b, z, y, mat = M.darkMetal, len = 0.07) {
  b.box(0.008, 0.032, 0.008, mat, 0, y - 0.016, z - len / 2);
  b.box(0.008, 0.008, len, mat, 0, y - 0.032, z);
  b.box(0.007, 0.026, 0.008, M.steel, 0, y - 0.014, z - len * 0.1, 0.35);
}

/** Apagallamas con aros y ranuras. */
function hider(b, y, z, r, len, mat = M.darkMetal) {
  b.cyl(r, len, mat, 0, y, z, 12);
  b.cyl(r * 1.12, len * 0.14, mat, 0, y, z - len * 0.4, 12);
  b.cyl(r * 1.12, len * 0.14, mat, 0, y, z + len * 0.4, 12);
  for (let a = 0; a < 4; a++) {
    const ang = a * Math.PI / 2;
    b.box(0.005, 0.005, len * 0.45, M.rubber, Math.cos(ang) * r, y + Math.sin(ang) * r, z);
  }
}

/** Freno de boca con ventanas laterales y superiores. */
function brake(b, y, z, r, len, mat = M.darkMetal) {
  b.cyl(r, len, mat, 0, y, z, 12);
  b.cyl(r * 1.1, len * 0.12, mat, 0, y, z - len * 0.44, 12);
  for (let i = 0; i < 3; i++) {
    const zz = z - len * 0.2 + i * len * 0.22;
    b.box(r * 2.04, 0.006, len * 0.1, M.rubber, 0, y, zz);
    b.box(0.006, r * 2.04, len * 0.1, M.rubber, 0, y, zz);
  }
}

/** Alza y punto de mira abatibles. */
function ironSights(b, base, zFront, zRear) {
  // punto de mira con orejas
  b.box(0.014, 0.014, 0.016, M.darkMetal, 0, base + 0.007, zFront);
  b.box(0.004, 0.03, 0.004, M.steel, 0, base + 0.028, zFront);
  b.box(0.003, 0.024, 0.01, M.darkMetal, 0.008, base + 0.022, zFront);
  b.box(0.003, 0.024, 0.01, M.darkMetal, -0.008, base + 0.022, zFront);
  // alza con dos orejas
  b.box(0.026, 0.01, 0.02, M.darkMetal, 0, base + 0.005, zRear);
  b.box(0.006, 0.026, 0.014, M.darkMetal, 0.009, base + 0.02, zRear);
  b.box(0.006, 0.026, 0.014, M.darkMetal, -0.009, base + 0.02, zRear);
}

/** Visor de punto rojo. base = altura de la parte alta del riel. */
function redDot(b, base, z) {
  b.box(0.03, 0.012, 0.05, M.darkMetal, 0, base + 0.006, z);
  b.rbox(0.036, 0.04, 0.07, 0.006, M.darkMetal, 0, base + 0.032, z);
  b.box(0.04, 0.006, 0.076, M.darkMetal, 0, base + 0.054, z);
  b.box(0.026, 0.028, 0.004, M.glass, 0, base + 0.034, z - 0.036, -0.12);
  b.box(0.005, 0.005, 0.003, M.redDot, 0, base + 0.036, z - 0.033);
}

/** Mira telescópica con campana, torretas, anillo de aumentos y monturas. */
function scope(b, y, z, len, r, base = 0.055) {
  const front = z - len / 2;
  const rear = z + len / 2;
  const bl = len * 0.24;
  b.cyl(r, len, M.darkMetal, 0, y, z, 16);
  b.cone(r * 1.5, r, bl, M.darkMetal, 0, y, front - bl / 2, 16);                  // campana del objetivo
  b.cyl(r * 1.42, 0.004, M.glass, 0, y, front - bl, 16);                           // lente delantera
  b.cone(r, r * 1.3, bl * 0.8, M.darkMetal, 0, y, rear + bl * 0.4, 16);            // ocular
  b.cyl(r * 1.1, 0.004, M.glass, 0, y, rear + bl * 0.8, 16);                       // lente trasera
  b.cyl(r * 1.18, 0.02, M.metal, 0, y, z - len * 0.12, 16);                        // anillo de aumentos
  b.cyl(r * 0.5, r * 0.9, M.metal, 0, y + r + r * 0.45, z - len * 0.08, 10, 'y'); // torreta de elevación
  b.cyl(r * 0.5, r * 0.9, M.metal, r + r * 0.45, y, z - len * 0.08, 10, 'x');     // torreta de deriva
  for (const zz of [z - len * 0.3, z + len * 0.3]) {
    b.cyl(r * 1.14, 0.018, M.metal, 0, y, zz, 16);                                 // anillo
    const h = Math.max(0.004, y - r - base);
    b.box(0.022, h, 0.02, M.darkMetal, 0, base + h / 2, zz);                       // montura
  }
}

/** Cargador con costillas y base. Devuelve el Group animado. */
function magazine(b, x, y, z, rx, w, h, d, matBody, matPlate = M.darkMetal) {
  const m = b.sub(x, y, z, rx);
  m.rbox(w, h, d, 0.006, matBody, 0, 0, 0);
  for (let i = 0; i < 3; i++) m.box(w + 0.002, 0.006, d + 0.002, matPlate, 0, h * 0.28 - i * h * 0.24, 0);
  m.box(w + 0.006, 0.01, d + 0.008, matPlate, 0, -h / 2 + 0.004, 0);
  return m.group;
}

// =============================================================
//  Modelos
// =============================================================
const BUILDERS = {
  pistol(g) {
    const b = builder(g);
    // Corredera (se anima: retrocede al disparar)
    const sl = b.sub(0, 0.032, -0.05);
    sl.rbox(0.044, 0.046, 0.2, 0.007, M.darkMetal, 0, 0, 0);
    for (let i = 0; i < 5; i++) sl.box(0.0465, 0.034, 0.004, M.metal, 0, -0.002, 0.058 + i * 0.0085);  // estrías traseras
    for (let i = 0; i < 3; i++) sl.box(0.0465, 0.03, 0.004, M.metal, 0, -0.002, -0.088 + i * 0.0085);  // estrías delanteras
    sl.box(0.003, 0.016, 0.055, M.rubber, 0.0225, 0.004, -0.01);                                     // ventana de expulsión
    sl.box(0.01, 0.012, 0.012, M.darkMetal, 0, 0.029, -0.088);                                        // punto de mira
    sl.box(0.004, 0.008, 0.004, M.steel, 0, 0.036, -0.088);
    sl.box(0.011, 0.012, 0.012, M.darkMetal, 0.0105, 0.029, 0.088);                                   // alza
    sl.box(0.011, 0.012, 0.012, M.darkMetal, -0.0105, 0.029, 0.088);
    sl.cyl(0.01, 0.02, M.steel, 0, -0.004, -0.105, 10);                                               // boca del cañón
    b.rbox(0.042, 0.03, 0.18, 0.006, M.polymer, 0, -0.004, -0.04);                                     // armazón
    b.box(0.044, 0.006, 0.03, M.polymer, 0, -0.022, -0.09);                                            // riel inferior
    b.rbox(0.04, 0.12, 0.055, 0.008, M.polymer, 0, -0.08, 0.04, -0.25);                                // empuñadura
    b.box(0.012, 0.1, 0.008, M.darkMetal, 0, -0.075, 0.07, -0.25);                                     // retén trasero
    b.box(0.008, 0.014, 0.014, M.darkMetal, 0, 0.018, 0.057);                                          // martillo
    trigger(b, 0.0, -0.019, M.polymer, 0.05);
    const mag = magazine(b, 0, -0.145, 0.058, -0.25, 0.032, 0.05, 0.04, M.metal);
    return { muzzle: b.point(0, 0.032, -0.16), eject: b.point(0.03, 0.045, -0.03), parts: { slide: sl.group, mag }, hands: [0.05, 0.03, -0.11] };
  },

  revolver(g) {
    const b = builder(g);
    b.rbox(0.04, 0.055, 0.12, 0.006, M.metal, 0, 0.02, 0.0);                       // armazón
    b.box(0.03, 0.012, 0.1, M.metal, 0, 0.056, -0.01);                              // puente superior
    b.cone(0.011, 0.016, 0.22, M.metal, 0, 0.035, -0.16);                           // cañón cónico
    b.box(0.026, 0.022, 0.13, M.darkMetal, 0, 0.008, -0.15);                        // refuerzo bajo el cañón
    b.cyl(0.006, 0.12, M.steel, 0, -0.004, -0.145, 8);                              // varilla extractora
    b.cyl(0.009, 0.012, M.steel, 0, -0.004, -0.21, 8);
    b.box(0.012, 0.016, 0.22, M.metal, 0, 0.058, -0.16);                            // costilla
    b.box(0.008, 0.02, 0.01, M.darkMetal, 0, 0.07, -0.265);                         // punto de mira
    b.box(0.004, 0.008, 0.002, M.redDot, 0, 0.075, -0.271);
    b.box(0.009, 0.014, 0.016, M.darkMetal, 0.0075, 0.068, 0.04);                   // alza con muesca
    b.box(0.009, 0.014, 0.016, M.darkMetal, -0.0075, 0.068, 0.04);
    b.box(0.01, 0.022, 0.018, M.darkMetal, 0, 0.064, 0.058, 0.5);                   // martillo
    // Tambor (se anima: gira)
    const cy = b.sub(0, 0.016, -0.02);
    cy.cyl(0.036, 0.062, M.darkMetal, 0, 0, 0, 12);
    cy.cyl(0.008, 0.068, M.steel, 0, 0, 0, 8);
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3;
      cy.cyl(0.0085, 0.004, M.rubber, Math.cos(a) * 0.024, Math.sin(a) * 0.024, -0.031, 8);
      cy.cyl(0.0075, 0.004, M.brass, Math.cos(a) * 0.024, Math.sin(a) * 0.024, 0.031, 8);
      cy.box(0.012, 0.006, 0.056, M.metal, Math.cos(a + Math.PI / 6) * 0.0355, Math.sin(a + Math.PI / 6) * 0.0355, 0, 0, 0, a + Math.PI / 6);
    }
    b.rbox(0.038, 0.11, 0.05, 0.008, M.wood, 0, -0.06, 0.07, -0.35);               // cachas
    b.box(0.042, 0.01, 0.054, M.metal, 0, -0.1117, 0.0889, -0.35);                  // casquillo de la empuñadura
    trigger(b, 0.025, -0.0075, M.metal, 0.06);
    return { muzzle: b.point(0, 0.035, -0.28), eject: b.point(0.035, 0.02, -0.02), parts: { cylinder: cy.group }, hands: [0.08, 0.04, -0.1] };
  },

  rifle(g) {
    const b = builder(g);
    b.rbox(0.07, 0.09, 0.36, 0.008, M.metal, 0, 0, 0);                              // cajón
    rail(b, 0, 0.0505, -0.43, 0.18);                                                  // riel continuo
    b.box(0.026, 0.014, 0.03, M.darkMetal, 0, 0.062, 0.2);                           // palanca de montar
    b.box(0.008, 0.01, 0.012, M.steel, 0, 0.062, 0.218);
    b.box(0.004, 0.03, 0.06, M.rubber, 0.0355, 0.012, 0.02);                         // ventana de expulsión
    // Cerrojo móvil (retrocede al disparar)
    const slide = b.sub(0, 0.012, 0.02);
    slide.box(0.012, 0.026, 0.056, M.steel, 0.032, 0, 0);
    slide.box(0.022, 0.012, 0.012, M.darkMetal, 0.044, 0, 0.02);
    // Mira réflex con punto rojo
    b.rbox(0.038, 0.016, 0.07, 0.003, M.darkMetal, 0, 0.064, 0.02);
    b.box(0.005, 0.032, 0.045, M.darkMetal, -0.017, 0.086, 0.02);
    b.box(0.005, 0.032, 0.045, M.darkMetal, 0.017, 0.086, 0.02);
    b.box(0.038, 0.005, 0.045, M.darkMetal, 0, 0.102, 0.02);
    b.box(0.028, 0.026, 0.004, M.tube, 0, 0.086, 0.02);
    b.sph(0.0025, M.redDot, 0, 0.086, 0.02, 6);
    // Empuñadura angular bajo el guardamanos
    b.rbox(0.036, 0.045, 0.09, 0.006, M.polymer, 0, -0.058, -0.28, 0.22);
    b.cyl(0.01, 0.02, M.darkMetal, 0.042, -0.012, 0.08, 8, 'x');                     // asistente de cierre
    b.rbox(0.058, 0.03, 0.1, 0.004, M.darkMetal, 0, -0.05, -0.08);                   // boca del cargador
    b.box(0.012, 0.024, 0.04, M.metal, 0.04, 0.01, 0.1);                             // deflector de casquillos
    b.rbox(0.075, 0.09, 0.26, 0.01, M.polymer, 0, 0.0025, -0.3);                     // guardamanos
    for (let i = 0; i < 5; i++) {                                                     // ventilación
      for (const sx of [-1, 1]) b.box(0.004, 0.03, 0.02, M.rubber, 0.0375 * sx, -0.005, -0.2 - i * 0.045);
    }
    b.box(0.026, 0.03, 0.03, M.darkMetal, 0, 0.012, -0.445);                         // bloque de gas
    b.box(0.014, 0.03, 0.016, M.darkMetal, 0, 0.03, -0.445);                         // base del punto de mira
    b.box(0.004, 0.03, 0.004, M.steel, 0, 0.062, -0.445);
    b.box(0.003, 0.026, 0.01, M.darkMetal, 0.007, 0.058, -0.445);
    b.box(0.003, 0.026, 0.01, M.darkMetal, -0.007, 0.058, -0.445);
    b.cyl(0.012, 0.24, M.metal, 0, 0.005, -0.55, 10);                                // cañón
    hider(b, 0.005, -0.67, 0.019, 0.07);                                              // apagallamas
    ironSights(b, 0.054, -0.4, 0.13);                                                 // (alza trasera)
    const mag = magazine(b, 0, -0.12, -0.08, 0.25, 0.05, 0.17, 0.08, M.metal);
    b.rbox(0.045, 0.12, 0.06, 0.008, M.polymer, 0, -0.09, 0.1, -0.35);               // empuñadura
    trigger(b, 0.06, -0.045, M.darkMetal, 0.07);
    b.rbox(0.05, 0.08, 0.24, 0.012, M.polymer, 0, -0.02, 0.29);                      // culata
    b.rbox(0.04, 0.018, 0.12, 0.006, M.polymer, 0, 0.028, 0.31);                     // moflete
    b.rbox(0.052, 0.086, 0.016, 0.005, M.rubber, 0, -0.02, 0.418);                   // culatín de goma
    return { muzzle: b.point(0, 0.005, -0.72), eject: b.point(0.045, 0.02, -0.02), parts: { mag, slide: slide.group }, hands: [0.12, -0.32] };
  },

  burstRifle(g) {
    const b = builder(g);
    b.rbox(0.07, 0.1, 0.5, 0.012, M.polymer, 0, 0, 0.05);                            // cuerpo bullpup
    b.box(0.0725, 0.002, 0.4, M.darkMetal, 0, 0.0, 0.05);                            // línea de paneles
    rail(b, 0, 0.0535, -0.19, 0.28);                                                  // riel superior
    b.rbox(0.03, 0.05, 0.16, 0.006, M.darkMetal, 0, 0.075, -0.05);                   // óptica
    b.box(0.036, 0.032, 0.01, M.glass, 0, 0.08, -0.135);
    b.box(0.036, 0.032, 0.006, M.glass, 0, 0.08, 0.03);
    b.box(0.006, 0.006, 0.004, M.redDot, 0, 0.082, -0.126);
    b.box(0.034, 0.006, 0.05, M.darkMetal, 0, 0.103, -0.1);                          // visera
    b.cyl(0.024, 0.16, M.darkMetal, 0, 0.0, -0.28, 14);                              // camisa del cañón
    for (let i = 0; i < 4; i++) b.box(0.012, 0.004, 0.02, M.rubber, 0, 0.0245, -0.22 - i * 0.035);
    b.cyl(0.013, 0.24, M.metal, 0, 0.0, -0.32);
    hider(b, 0.0, -0.46, 0.02, 0.06);
    b.rbox(0.072, 0.02, 0.2, 0.006, M.tan, 0, -0.045, -0.12);                        // guardamanos
    for (let i = 0; i < 5; i++) b.box(0.07, 0.003, 0.012, M.rubber, 0, -0.0555, -0.04 - i * 0.035);
    b.box(0.004, 0.008, 0.2, M.neon, 0.0355, -0.025, -0.02);                         // tiras de acento
    b.box(0.004, 0.008, 0.2, M.neon, -0.0355, -0.025, -0.02);
    b.box(0.004, 0.03, 0.05, M.rubber, 0.0355, 0.02, 0.1);                           // ventana de expulsión
    b.box(0.02, 0.014, 0.03, M.darkMetal, -0.045, 0.03, 0.0);                        // palanca de montar
    b.rbox(0.072, 0.1, 0.014, 0.005, M.rubber, 0, 0, 0.307);                         // culatín
    const mag = magazine(b, 0, -0.11, 0.17, 0.15, 0.045, 0.15, 0.07, M.darkMetal);
    b.rbox(0.045, 0.12, 0.06, 0.008, M.polymer, 0, -0.09, -0.02, -0.3);              // empuñadura
    trigger(b, -0.05, -0.045, M.polymer, 0.06);
    return { muzzle: b.point(0, 0, -0.5), eject: b.point(0.045, 0.02, 0.15), parts: { mag }, hands: [0.0, -0.2] };
  },

  smg(g) {
    const b = builder(g);
    b.rbox(0.065, 0.085, 0.26, 0.008, M.darkMetal, 0, 0, 0);
    rail(b, 0, 0.0475, -0.12, 0.12, M.metal, 0.024);
    redDot(b, 0.052, 0.0);
    ironSights(b, 0.052, -0.1, 0.1);
    b.box(0.004, 0.022, 0.05, M.rubber, 0.033, 0.015, 0.03);                         // ventana de expulsión
    b.box(0.02, 0.012, 0.03, M.metal, -0.045, 0.02, 0.0);                            // palanca
    b.sph(0.008, M.steel, -0.056, 0.02, 0.0);
    b.cyl(0.013, 0.14, M.metal, 0, 0.01, -0.2);
    for (let i = 0; i < 4; i++) b.cyl(0.0265, 0.006, M.metal, 0, 0.01, -0.27 - i * 0.045, 12); // silenciador
    b.cyl(0.024, 0.18, M.darkMetal, 0, 0.01, -0.34, 12);
    b.cyl(0.0255, 0.01, M.rubber, 0, 0.01, -0.43, 12);
    b.cyl(0.008, 0.004, M.rubber, 0, 0.01, -0.436, 8);
    const mag = magazine(b, 0, -0.15, -0.05, 0.08, 0.04, 0.24, 0.05, M.darkMetal);
    b.rbox(0.045, 0.11, 0.055, 0.008, M.tan, 0, -0.085, 0.07, -0.3);                 // empuñadura
    trigger(b, 0.025, -0.0425, M.darkMetal, 0.07);
    b.rbox(0.055, 0.06, 0.1, 0.01, M.tan, 0, -0.055, -0.12);                         // guardamanos
    for (let i = 0; i < 3; i++) b.box(0.057, 0.003, 0.01, M.rubber, 0, -0.0865, -0.15 + i * 0.03);
    b.box(0.06, 0.04, 0.03, M.metal, 0, -0.01, 0.135);                               // bisagra de la culata
    b.rbox(0.012, 0.012, 0.2, 0.004, M.metal, 0.02, -0.01, 0.22);                    // culata plegable
    b.rbox(0.012, 0.012, 0.2, 0.004, M.metal, -0.02, -0.01, 0.22);
    b.rbox(0.05, 0.06, 0.015, 0.005, M.rubber, 0, -0.02, 0.32);
    return { muzzle: b.point(0, 0.01, -0.45), eject: b.point(0.04, 0.02, -0.02), parts: { mag }, hands: [0.09, -0.12, -0.1] };
  },

  shotgun(g) {
    const b = builder(g);
    b.rbox(0.08, 0.1, 0.3, 0.01, M.darkMetal, 0, 0, 0);
    b.box(0.05, 0.006, 0.28, M.metal, 0, 0.053, 0);
    b.box(0.004, 0.035, 0.09, M.rubber, 0.0405, 0.015, -0.02);                       // ventana de expulsión
    b.box(0.06, 0.003, 0.07, M.rubber, 0, -0.0505, -0.06);                           // puerto de carga
    b.cyl(0.021, 0.58, M.metal, 0, 0.02, -0.42, 12);                                 // cañón
    b.cyl(0.0225, 0.03, M.darkMetal, 0, 0.02, -0.705, 12);                           // choke
    b.box(0.012, 0.008, 0.52, M.darkMetal, 0, 0.044, -0.42);                         // cinta ventilada
    for (let i = 0; i < 6; i++) b.box(0.006, 0.01, 0.008, M.darkMetal, 0, 0.04, -0.2 - i * 0.09);
    b.sph(0.005, M.brass, 0, 0.052, -0.69);                                           // mira de perla
    b.cyl(0.016, 0.48, M.metal, 0, -0.03, -0.37, 10);                                // depósito tubular
    b.cyl(0.0185, 0.02, M.steel, 0, -0.03, -0.61, 10);                               // tapón
    b.box(0.03, 0.08, 0.016, M.metal, 0, -0.005, -0.62);                             // abrazadera
    // Bomba (se anima)
    const pm = b.sub(0, -0.035, -0.36);
    pm.rbox(0.075, 0.065, 0.17, 0.01, M.wood, 0, 0, 0);
    for (let i = 0; i < 6; i++) {
      pm.box(0.0775, 0.045, 0.006, M.rubber, 0, 0, -0.065 + i * 0.026);
      pm.box(0.05, 0.0035, 0.006, M.rubber, 0, 0.033, -0.065 + i * 0.026);
    }
    for (const sx of [-1, 1]) pm.cyl(0.004, 0.13, M.steel, 0.02 * sx, 0.0, 0.1475, 8);
    // Cartuchos al costado
    b.box(0.004, 0.036, 0.12, M.tan, -0.0415, 0, -0.03);
    for (let i = 0; i < 4; i++) {
      b.cyl(0.009, 0.03, M.shell, -0.056, 0, -0.07 + i * 0.026, 10, 'x');
      b.cyl(0.0095, 0.006, M.brass, -0.074, 0, -0.07 + i * 0.026, 10, 'x');
    }
    b.rbox(0.065, 0.11, 0.3, 0.012, M.wood, 0, -0.03, 0.3, -0.08);                   // culata
    b.rbox(0.068, 0.12, 0.018, 0.006, M.rubber, 0, -0.03, 0.455, -0.08);             // culatín
    b.rbox(0.045, 0.12, 0.06, 0.01, M.wood, 0, -0.09, 0.1, -0.35);                   // empuñadura
    trigger(b, 0.045, -0.05, M.darkMetal, 0.08);
    return { muzzle: b.point(0, 0.02, -0.72), eject: b.point(0.05, 0.02, -0.04), parts: { pump: pm.group }, hands: [0.12, -0.36, -0.08] };
  },

  autoShotgun(g) {
    const b = builder(g);
    b.rbox(0.08, 0.1, 0.36, 0.01, M.darkMetal, 0, 0, 0);
    rail(b, 0, 0.0505, -0.18, 0.16);
    redDot(b, 0.054, -0.02);
    b.box(0.004, 0.035, 0.08, M.rubber, 0.0405, 0.015, 0.02);                        // ventana de expulsión
    b.cyl(0.008, 0.03, M.steel, 0.05, 0.03, 0.1, 8, 'x');                            // palanca
    b.cyl(0.024, 0.36, M.metal, 0, 0.02, -0.34, 12);                                 // cañón
    b.cyl(0.033, 0.2, M.darkMetal, 0, 0.02, -0.3, 12);                               // pantalla térmica
    for (let i = 0; i < 6; i++) b.box(0.012, 0.004, 0.012, M.rubber, 0, 0.0535, -0.22 - i * 0.03);
    b.rbox(0.07, 0.06, 0.22, 0.01, M.polymer, 0, -0.03, -0.28);                      // guardamanos
    for (let i = 0; i < 4; i++) b.box(0.072, 0.003, 0.012, M.rubber, 0, -0.0605, -0.2 - i * 0.04);
    b.rbox(0.05, 0.05, 0.06, 0.008, M.darkMetal, 0, 0.02, -0.52);                    // compensador
    for (let i = 0; i < 3; i++) {
      b.box(0.03, 0.004, 0.008, M.rubber, 0, 0.0455, -0.505 - i * 0.012);
      b.box(0.052, 0.03, 0.008, M.rubber, 0, 0.02, -0.505 - i * 0.012);
    }
    b.box(0.04, 0.04, 0.06, M.darkMetal, 0, -0.065, -0.04);                          // cuello del tambor
    // Tambor (se anima como cargador)
    const dm = b.sub(0, -0.13, -0.04);
    dm.cyl(0.085, 0.07, M.darkMetal, 0, 0, 0, 16);
    dm.cyl(0.088, 0.01, M.metal, 0, 0, 0.04, 16);
    dm.cyl(0.088, 0.01, M.metal, 0, 0, -0.04, 16);
    dm.cyl(0.03, 0.082, M.steel, 0, 0, 0, 10);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      dm.box(0.012, 0.012, 0.072, M.metal, Math.cos(a) * 0.087, Math.sin(a) * 0.087, 0, 0, 0, a);
    }
    b.rbox(0.06, 0.09, 0.24, 0.012, M.polymer, 0, -0.02, 0.3);                       // culata
    b.rbox(0.062, 0.094, 0.016, 0.005, M.rubber, 0, -0.02, 0.428);
    b.rbox(0.045, 0.12, 0.06, 0.008, M.polymer, 0, -0.09, 0.12, -0.35);              // empuñadura
    trigger(b, 0.07, -0.05, M.darkMetal, 0.07);
    return { muzzle: b.point(0, 0.02, -0.53), eject: b.point(0.05, 0.02, -0.02), parts: { mag: dm.group }, hands: [0.14, -0.3, -0.08] };
  },

  dmr(g) {
    const b = builder(g);
    b.rbox(0.065, 0.085, 0.4, 0.01, M.wood, 0, -0.01, 0.0);
    b.rbox(0.05, 0.06, 0.22, 0.006, M.metal, 0, 0.025, -0.05);                       // cajón de mecanismos
    b.box(0.004, 0.03, 0.08, M.rubber, 0.0255, 0.03, -0.03);                         // ventana de expulsión
    b.cyl(0.004, 0.04, M.steel, 0.034, 0.03, 0.03, 8, 'x');                          // palanca del cerrojo
    b.sph(0.008, M.darkMetal, 0.056, 0.03, 0.03);
    rail(b, 0, 0.0585, -0.14, 0.1, M.darkMetal, 0.022);
    scope(b, 0.095, -0.03, 0.22, 0.022, 0.062);
    b.rbox(0.056, 0.08, 0.24, 0.01, M.wood, 0, -0.005, -0.32);                       // guardamanos de madera
    b.cyl(0.027, 0.012, M.metal, 0, -0.005, -0.445, 12);
    b.cyl(0.013, 0.5, M.darkMetal, 0, 0.02, -0.42);
    hider(b, 0.02, -0.68, 0.02, 0.05);
    b.box(0.004, 0.03, 0.004, M.steel, 0, 0.055, -0.65);                             // punto de mira
    b.box(0.014, 0.012, 0.016, M.darkMetal, 0, 0.04, -0.65);
    const mag = magazine(b, 0, -0.08, -0.08, 0.12, 0.04, 0.1, 0.07, M.metal);
    b.rbox(0.045, 0.12, 0.06, 0.01, M.wood, 0, -0.09, 0.12, -0.35);                  // empuñadura
    trigger(b, 0.07, -0.045, M.metal, 0.07);
    b.rbox(0.055, 0.1, 0.26, 0.01, M.wood, 0, -0.03, 0.32);                          // culata
    b.rbox(0.05, 0.03, 0.14, 0.008, M.glove, 0, 0.03, 0.3);                          // moflete de cuero
    b.rbox(0.057, 0.104, 0.016, 0.005, M.rubber, 0, -0.03, 0.458);
    return { muzzle: b.point(0, 0.02, -0.72), eject: b.point(0.04, 0.03, -0.02), parts: { mag }, hands: [0.14, -0.3] };
  },

  sniper(g) {
    const b = builder(g);
    b.rbox(0.06, 0.08, 0.36, 0.01, M.polymer, 0, 0, 0);
    rail(b, 0, 0.0445, -0.15, 0.16, M.darkMetal, 0.024);
    scope(b, 0.095, -0.02, 0.3, 0.028, 0.048);
    b.cyl(0.036, 0.05, M.darkMetal, 0, 0.095, -0.2, 16);                              // parasol
    b.rbox(0.055, 0.07, 0.26, 0.01, M.polymer, 0, -0.012, -0.31);                    // guardamanos
    for (let i = 0; i < 4; i++) {
      for (const sx of [-1, 1]) b.box(0.003, 0.012, 0.03, M.rubber, 0.0275 * sx, -0.012, -0.22 - i * 0.05);
    }
    b.cyl(0.013, 0.62, M.darkMetal, 0, 0.01, -0.5);                                  // cañón pesado
    for (let i = 0; i < 3; i++) b.cyl(0.0155, 0.006, M.metal, 0, 0.01, -0.5 - i * 0.07, 12);
    brake(b, 0.01, -0.84, 0.02, 0.08);                                                // freno de boca
    // Palanca del cerrojo (se anima como corredera)
    const bolt = b.sub(0.045, 0.03, 0.04);
    bolt.box(0.012, 0.012, 0.05, M.metal, 0, 0, 0);
    bolt.cyl(0.005, 0.03, M.steel, 0.02, 0, 0.02, 8, 'x');
    bolt.sph(0.011, M.darkMetal, 0.04, 0, 0.02);
    const mag = magazine(b, 0, -0.09, -0.06, 0, 0.045, 0.1, 0.07, M.metal);
    b.rbox(0.045, 0.12, 0.06, 0.008, M.polymer, 0, -0.09, 0.1, -0.35);               // empuñadura
    trigger(b, 0.06, -0.04, M.darkMetal, 0.07);
    b.rbox(0.055, 0.1, 0.3, 0.01, M.polymer, 0, -0.025, 0.32);                       // culata
    b.rbox(0.04, 0.03, 0.12, 0.008, M.polymer, 0, 0.03, 0.3);                        // moflete regulable
    for (const zz of [0.26, 0.34]) b.box(0.006, 0.02, 0.006, M.darkMetal, 0, 0.02, zz);
    b.rbox(0.058, 0.104, 0.02, 0.006, M.rubber, 0, -0.025, 0.478);
    b.box(0.05, 0.02, 0.03, M.darkMetal, 0, -0.022, -0.34);                          // bisagra del bípode
    for (const sx of [-1, 1]) {
      b.box(0.012, 0.012, 0.22, M.metal, 0.02 * sx, -0.03, -0.42, 0.12);             // bípode plegado
      b.box(0.014, 0.014, 0.02, M.rubber, 0.02 * sx, -0.017, -0.53, 0.12);
    }
    return { muzzle: b.point(0, 0.01, -0.9), eject: b.point(0.04, 0.02, 0.0), parts: { mag, slide: bolt.group }, hands: [0.12, -0.28] };
  },

  lmg(g) {
    const b = builder(g);
    b.rbox(0.09, 0.11, 0.42, 0.012, M.darkMetal, 0, 0, 0);
    b.rbox(0.07, 0.025, 0.26, 0.008, M.metal, 0, 0.065, -0.02);                      // tapa del alimentador
    b.box(0.03, 0.006, 0.05, M.darkMetal, 0, 0.081, -0.1);                           // pestillo
    rail(b, 0, 0.082, -0.14, 0.1, M.darkMetal, 0.024);
    b.box(0.004, 0.04, 0.08, M.rubber, 0.0455, 0.01, 0.03);                          // ventana de expulsión
    b.cyl(0.004, 0.03, M.steel, 0.05, 0.02, 0.1, 8, 'x');                            // palanca
    b.sph(0.009, M.darkMetal, 0.068, 0.02, 0.1);
    const barrel = b.cyl(0.02, 0.55, heatMaterial(0x2a2a2a, 0xff4410), 0, 0.01, -0.48);
    b.cyl(0.03, 0.22, M.metal, 0, 0.01, -0.3, 12);                                    // camisa perforada
    for (const zz of [-0.24, -0.3, -0.36]) {
      for (let a = 0; a < 8; a++) {
        const ang = a * Math.PI / 4;
        b.box(0.008, 0.008, 0.016, M.rubber, Math.cos(ang) * 0.03, 0.01 + Math.sin(ang) * 0.03, zz);
      }
    }
    hider(b, 0.01, -0.77, 0.024, 0.05);
    b.box(0.014, 0.03, 0.014, M.darkMetal, 0, 0.04, -0.7);                           // punto de mira
    b.box(0.004, 0.022, 0.004, M.steel, 0, 0.065, -0.7);
    b.rbox(0.05, 0.045, 0.2, 0.008, M.polymer, 0, -0.04, -0.3);                      // guardamanos inferior
    b.box(0.04, 0.03, 0.04, M.darkMetal, 0, -0.04, -0.42);                           // bisagra del bípode
    for (const sx of [-1, 1]) {
      b.box(0.012, 0.012, 0.25, M.metal, 0.02 * sx, -0.05, -0.55, 0.3);              // bípode plegado
      b.box(0.016, 0.016, 0.02, M.rubber, 0.02 * sx, -0.025, -0.67, 0.3);
    }
    // Caja de munición con cinta (se anima como cargador)
    const am = b.sub(0, -0.115, -0.02);
    am.rbox(0.08, 0.12, 0.12, 0.008, M.polymer, 0, 0, 0);
    am.box(0.082, 0.01, 0.124, M.darkMetal, 0, 0.03, 0);
    am.box(0.082, 0.006, 0.126, M.darkMetal, 0, -0.03, 0);
    for (let i = 0; i < 5; i++) {
      am.cyl(0.006, 0.032, M.brass, -0.05, 0.075 + i * 0.026, 0, 8, 'x');
      am.box(0.01, 0.01, 0.012, M.darkMetal, -0.05, 0.088 + i * 0.026, 0);
    }
    b.rbox(0.045, 0.12, 0.06, 0.008, M.polymer, 0, -0.1, 0.13, -0.35);               // empuñadura
    trigger(b, 0.08, -0.055, M.darkMetal, 0.07);
    b.rbox(0.06, 0.1, 0.26, 0.012, M.polymer, 0, -0.02, 0.34);                       // culata
    b.rbox(0.062, 0.104, 0.016, 0.005, M.rubber, 0, -0.02, 0.478);
    for (const zz of [-0.25, -0.15]) b.box(0.014, 0.05, 0.012, M.metal, 0, 0.102, zz); // asa
    b.rbox(0.02, 0.012, 0.12, 0.004, M.metal, 0, 0.128, -0.2);
    return { muzzle: b.point(0, 0.01, -0.77), eject: b.point(0.05, 0.02, -0.02), parts: { mag: am.group, heat: barrel }, hands: [0.14, -0.26, -0.08] };
  },

  launcher(g) {
    const b = builder(g);
    b.cyl(0.05, 0.5, M.polymer, 0, 0.0, -0.22, 14);                                  // tubo
    for (let i = 0; i < 4; i++) b.cyl(0.055, 0.01, M.darkMetal, 0, 0, -0.12 - i * 0.1, 14);
    b.cyl(0.056, 0.04, M.darkMetal, 0, 0.0, -0.47, 14);
    b.cone(0.064, 0.05, 0.04, M.darkMetal, 0, 0, -0.495, 14);                        // boca acampanada
    rail(b, 0, 0.0535, -0.42, 0.0, M.darkMetal, 0.024);
    b.box(0.03, 0.01, 0.02, M.darkMetal, 0, 0.065, -0.38);                           // mira de escalera
    b.box(0.006, 0.05, 0.006, M.metal, 0, 0.09, -0.38);
    b.box(0.05, 0.006, 0.006, M.metal, 0, 0.115, -0.38);
    for (let i = 0; i < 4; i++) b.box(0.012, 0.004, 0.006, M.steel, 0, 0.1 + i * 0.006, -0.38);
    // Tambor (se anima: gira)
    const dr = b.sub(0, -0.02, 0.07);
    dr.cyl(0.085, 0.14, M.darkMetal, 0, 0, 0, 12);
    dr.cyl(0.03, 0.15, M.steel, 0, 0, 0, 10);
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3;
      dr.cyl(0.022, 0.004, M.rubber, Math.cos(a) * 0.052, Math.sin(a) * 0.052, -0.071, 10);
      dr.cyl(0.0225, 0.004, M.brass, Math.cos(a) * 0.052, Math.sin(a) * 0.052, 0.071, 10);
      dr.box(0.02, 0.012, 0.14, M.metal, Math.cos(a + Math.PI / 6) * 0.085, Math.sin(a + Math.PI / 6) * 0.085, 0, 0, 0, a + Math.PI / 6);
    }
    b.rbox(0.045, 0.12, 0.06, 0.008, M.polymer, 0, -0.12, 0.17, -0.35);              // empuñadura
    trigger(b, 0.12, -0.065, M.darkMetal, 0.07);
    b.rbox(0.05, 0.08, 0.2, 0.01, M.polymer, 0, -0.04, 0.3);                         // culata
    b.rbox(0.052, 0.084, 0.014, 0.005, M.rubber, 0, -0.04, 0.405);
    b.rbox(0.06, 0.06, 0.1, 0.01, M.polymer, 0, -0.08, -0.25);                       // guardamanos
    for (let i = 0; i < 3; i++) b.box(0.062, 0.003, 0.01, M.rubber, 0, -0.1105, -0.28 + i * 0.03);
    return { muzzle: b.point(0, 0, -0.5), eject: b.point(0.06, 0.0, 0.07), parts: { drum: dr.group }, hands: [0.17, -0.25, -0.1] };
  },

  railgun(g) {
    const b = builder(g);
    const chargeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.6, 0.8), toneMapped: false });
    b.rbox(0.08, 0.1, 0.42, 0.012, M.darkMetal, 0, 0, 0);
    b.rbox(0.06, 0.06, 0.22, 0.01, M.darkMetal, 0, -0.015, -0.3);                    // guardamanos
    b.rbox(0.014, 0.03, 0.56, 0.004, M.metal, 0.032, 0.02, -0.46);                   // raíles
    b.rbox(0.014, 0.03, 0.56, 0.004, M.metal, -0.032, 0.02, -0.46);
    for (let i = 0; i < 5; i++) b.rbox(0.082, 0.012, 0.02, 0.003, M.polymer, 0, 0.04, -0.31 - i * 0.1); // aislantes
    let charge = null;
    for (let i = 0; i < 5; i++) {
      const r = b.ring(0.05, 0.009, chargeMat, 0, 0.02, -0.26 - i * 0.1);            // bobinas
      if (!charge) charge = r;
    }
    b.box(0.05, 0.012, 0.3, chargeMat, 0, 0.056, -0.02);                             // indicador de carga
    for (const sx of [-1, 1]) {                                                       // bancos de capacitores
      b.cyl(0.018, 0.14, M.metal, 0.056 * sx, -0.01, -0.05, 12);
      for (const zz of [-0.1, -0.05, 0.0]) b.cyl(0.0185, 0.01, chargeMat, 0.056 * sx, -0.01, zz, 12);
    }
    for (let i = 0; i < 6; i++) b.box(0.04, 0.018, 0.005, M.metal, 0, 0.059, 0.14 + i * 0.012); // aletas
    b.rbox(0.04, 0.04, 0.14, 0.006, M.darkMetal, 0, 0.09, -0.02);                    // mira
    b.box(0.032, 0.03, 0.01, M.glass, 0, 0.09, -0.095);
    b.box(0.005, 0.005, 0.004, M.neon, 0, 0.09, -0.09);
    b.box(0.03, 0.016, 0.03, M.darkMetal, 0, 0.07, -0.02);
    b.ring(0.055, 0.012, M.metal, 0, 0.02, -0.76);                                    // anillo de enfoque
    b.cyl(0.018, 0.006, M.neon, 0, 0.02, -0.745, 12);                                // emisor
    const mag = b.sub(0, -0.1, -0.03);
    mag.rbox(0.05, 0.09, 0.1, 0.006, M.metal, 0, 0, 0);
    mag.box(0.052, 0.06, 0.03, chargeMat, 0, 0, 0);
    b.box(0.052, 0.02, 0.08, chargeMat, 0, -0.07, -0.03);
    b.rbox(0.045, 0.12, 0.06, 0.008, M.polymer, 0, -0.09, 0.13, -0.35);              // empuñadura
    trigger(b, 0.08, -0.05, M.darkMetal, 0.07);
    b.rbox(0.055, 0.09, 0.24, 0.012, M.polymer, 0, -0.02, 0.33);                     // culata
    b.rbox(0.057, 0.094, 0.016, 0.005, M.rubber, 0, -0.02, 0.458);
    return { muzzle: b.point(0, 0.02, -0.76), eject: b.point(0.05, 0.02, 0.0), parts: { mag: mag.group, charge }, hands: [0.14, -0.3] };
  },

  tesla(g) {
    const b = builder(g);
    b.rbox(0.08, 0.1, 0.3, 0.012, M.darkMetal, 0, 0, 0.05);
    b.rbox(0.045, 0.04, 0.12, 0.008, M.darkMetal, 0, -0.045, -0.2);                  // soporte
    for (let i = 0; i < 5; i++) b.box(0.05, 0.01, 0.006, M.metal, 0, 0.055, 0.06 + i * 0.02); // aletas
    b.cyl(0.012, 0.004, M.neon, 0, 0.052, 0.0, 10, 'y');                              // dial
    // Bobina (se anima: gira y brilla con el calor)
    const coil = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.035, 0.2, 10).rotateX(Math.PI / 2),
      heatMaterial(0x335577, 0x40c0ff)
    );
    coil.position.set(0, 0.01, -0.2);
    g.add(coil);
    b.cyl(0.044, 0.21, M.tube, 0, 0.01, -0.2, 16);                                    // tubo de cristal
    for (const zz of [-0.095, -0.305]) b.cyl(0.042, 0.02, M.darkMetal, 0, 0.01, zz, 12);
    for (let i = 0; i < 4; i++) b.ring(0.045, 0.008, M.copper, 0, 0.01, -0.13 - i * 0.05);
    for (const [x, y] of [[0.035, 0.035], [-0.035, 0.035], [0, -0.03]]) {
      b.box(0.01, 0.01, 0.14, M.metal, x, y, -0.36);                                  // electrodos
      b.box(0.018, 0.018, 0.018, M.neon, x, y, -0.43);
    }
    b.sph(0.012, M.neon, 0, 0.01, -0.41);                                              // emisor central
    for (const sx of [-1, 1]) b.box(0.006, 0.006, 0.2, M.copper, 0.042 * sx, 0.045, -0.03); // cables
    const bat = b.sub(0.06, -0.02, 0.05);
    bat.cyl(0.03, 0.12, M.metal, 0, 0, 0, 12);
    bat.box(0.006, 0.02, 0.1, M.neon, 0.031, 0, 0);
    bat.cyl(0.0315, 0.01, M.darkMetal, 0, 0, 0.04, 12);
    bat.cyl(0.0315, 0.01, M.darkMetal, 0, 0, -0.04, 12);
    b.rbox(0.045, 0.12, 0.06, 0.008, M.polymer, 0, -0.09, 0.12, -0.35);              // empuñadura
    trigger(b, 0.07, -0.05, M.darkMetal, 0.07);
    b.rbox(0.055, 0.09, 0.2, 0.012, M.polymer, 0, -0.02, 0.3);                       // culata
    b.rbox(0.057, 0.094, 0.016, 0.005, M.rubber, 0, -0.02, 0.408);
    return { muzzle: b.point(0, 0.01, -0.45), eject: b.point(0.05, 0.02, 0.0), parts: { coil, heat: coil, mag: bat.group }, hands: [0.13, -0.2, -0.08] };
  },

  legendary(g) {
    const b = builder(g);
    b.rbox(0.075, 0.095, 0.38, 0.01, M.gold, 0, 0, 0);
    b.box(0.04, 0.012, 0.34, M.darkMetal, 0, 0.052, -0.03);
    rail(b, 0, 0.0585, -0.17, 0.17);
    // Mira holográfica
    b.box(0.04, 0.01, 0.06, M.darkMetal, 0, 0.068, -0.05);
    for (const sx of [-1, 1]) b.box(0.004, 0.04, 0.012, M.darkMetal, 0.02 * sx, 0.093, -0.07);
    b.box(0.044, 0.006, 0.012, M.darkMetal, 0, 0.115, -0.07);
    b.box(0.036, 0.036, 0.003, M.glass, 0, 0.093, -0.073);
    b.box(0.004, 0.004, 0.002, M.neon, 0, 0.093, -0.071);
    b.rbox(0.08, 0.08, 0.28, 0.012, M.gold, 0, -0.005, -0.32);                       // guardamanos
    for (let i = 0; i < 4; i++) {
      for (const sx of [-1, 1]) b.box(0.004, 0.03, 0.03, M.neon, 0.0405 * sx, -0.005, -0.24 - i * 0.055);
      b.box(0.04, 0.004, 0.01, M.darkMetal, 0, 0.037, -0.24 - i * 0.055);
    }
    b.cyl(0.014, 0.32, M.darkMetal, 0, 0.005, -0.52);
    for (const zz of [-0.44, -0.6]) b.cyl(0.02, 0.012, M.gold, 0, 0.005, zz, 12);
    for (const zz of [-0.5, -0.56, -0.62]) b.ring(0.024, 0.003, M.neon, 0, 0.005, zz);
    b.cyl(0.026, 0.1, M.gold, 0, 0.005, -0.7, 12);
    for (const [x, y] of [[0.026, 0.005], [-0.026, 0.005], [0, 0.031], [0, -0.021]]) b.box(0.008, 0.008, 0.04, M.gold, x, y, -0.74);
    b.cyl(0.014, 0.004, M.neon, 0, 0.005, -0.752, 10);
    const mag = b.sub(0, -0.13, -0.08, 0.2);
    mag.rbox(0.055, 0.2, 0.09, 0.008, M.gold, 0, 0, 0);
    mag.box(0.0575, 0.1, 0.03, M.neon, 0, 0, 0);
    mag.box(0.06, 0.012, 0.094, M.darkMetal, 0, -0.1, 0);
    b.rbox(0.045, 0.12, 0.06, 0.008, M.darkMetal, 0, -0.09, 0.1, -0.35);
    trigger(b, 0.055, -0.048, M.gold, 0.07);
    b.rbox(0.055, 0.09, 0.26, 0.012, M.gold, 0, -0.02, 0.3);
    b.box(0.0575, 0.01, 0.2, M.neon, 0, 0.0, 0.3);
    b.rbox(0.057, 0.094, 0.016, 0.005, M.darkMetal, 0, -0.02, 0.438);
    // Tiras de neón cian
    b.box(0.004, 0.02, 0.5, M.neon, 0.041, 0.0, -0.15);
    b.box(0.004, 0.02, 0.5, M.neon, -0.041, 0.0, -0.15);
    b.box(0.02, 0.004, 0.3, M.neon, 0, 0.074, -0.03);
    return { muzzle: b.point(0, 0.005, -0.76), eject: b.point(0.045, 0.02, -0.02), parts: { mag: mag.group }, hands: [0.12, -0.34] };
  },
};

/**
 * Fusiona las mallas estáticas de un grupo por material (una llamada de dibujo por
 * material y arma). Las piezas animadas (keep) y sus subgrupos conservan su identidad.
 */
function mergeStatic(group, keep) {
  const buckets = new Map();
  for (const ch of [...group.children]) {
    if (ch.isGroup) { mergeStatic(ch, keep); continue; }
    if (!ch.isMesh || keep.has(ch)) continue;
    ch.updateMatrix();
    // RoundedBoxGeometry no tiene índice y el resto sí: se unifican para poder fusionarlos
    let g = ch.geometry.clone().applyMatrix4(ch.matrix);
    if (g.index) { const flat = g.toNonIndexed(); g.dispose(); g = flat; }
    if (!buckets.has(ch.material)) buckets.set(ch.material, []);
    buckets.get(ch.material).push({ g, ch });
  }
  for (const [mat, items] of buckets) {
    if (items.length < 2) { items.forEach((i) => i.g.dispose()); continue; }
    const merged = mergeGeometries(items.map((i) => i.g), false);
    items.forEach((i) => i.g.dispose());
    if (!merged) continue;
    for (const { ch } of items) { group.remove(ch); ch.geometry.dispose(); }
    group.add(new THREE.Mesh(merged, mat));
  }
}

/** Construye el modelo de un arma por su id. Guarda la posición base de cada pieza animada. */
export function buildWeaponModel(id) {
  const group = new THREE.Group();
  const make = BUILDERS[id] ?? BUILDERS.rifle;
  const { hands, ...res } = make(group);
  // Las manos se añaden al final para que no entren en la lógica de cada arma
  if (hands) addHands(builder(group), ...hands);
  mergeStatic(group, new Set(Object.values(res.parts)));
  group.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  for (const p of Object.values(res.parts)) p.userData.base = p.position.clone();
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