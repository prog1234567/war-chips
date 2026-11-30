// =============================================================
//  WeaponModels: modelos en primera persona hechos con cajas y
//  cilindros. Cada constructor devuelve { group, muzzle, eject, parts }.
//  El cañón apunta a -Z (hacia donde mira la cámara).
//  parts (opcionales, las anima weapon.js):
//   mag (cae al recargar) · slide (retrocede al disparar) · pump · drum
//   cylinder (tambor que gira) · heat (emisivo según calor) · charge (brillo de carga)
//   coil (gira al disparar)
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
  copper: new THREE.MeshStandardMaterial({ color: 0xb86b2a, metalness: 1, roughness: 0.35 }),
  // Acento neón (armas del casino y experimentales)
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
    ring(r, tube, mat, x, y, z) {
      const m = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 6, 14), mat);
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

/** Material emisivo propio (cada arma con calor necesita el suyo). */
const heatMaterial = (color, emissive) => new THREE.MeshStandardMaterial({
  color, metalness: 0.8, roughness: 0.45, emissive, emissiveIntensity: 0,
});

// =============================================================
//  Modelos
// =============================================================
const BUILDERS = {
  pistol(g) {
    const b = builder(g);
    const slide = b.box(0.045, 0.045, 0.2, M.darkMetal, 0, 0.032, -0.05);
    b.box(0.042, 0.03, 0.18, M.polymer, 0, -0.004, -0.04);              // armazón
    b.box(0.04, 0.12, 0.055, M.polymer, 0, -0.08, 0.04, -0.25);          // empuñadura
    const mag = b.box(0.032, 0.05, 0.04, M.metal, 0, -0.145, 0.058, -0.25);
    b.box(0.01, 0.012, 0.012, M.metal, 0, 0.06, -0.14);                  // punto de mira
    b.box(0.03, 0.012, 0.012, M.metal, 0, 0.06, 0.04);                   // alza
    addHands(b, 0.05, 0.03, -0.11);
    return { muzzle: b.point(0, 0.032, -0.16), eject: b.point(0.03, 0.045, -0.03), parts: { slide, mag } };
  },

  revolver(g) {
    const b = builder(g);
    b.box(0.04, 0.055, 0.12, M.metal, 0, 0.02, 0.0);                     // armazón
    b.cyl(0.014, 0.22, M.metal, 0, 0.035, -0.16);                        // cañón
    b.box(0.012, 0.02, 0.22, M.metal, 0, 0.055, -0.16);                  // costilla
    const cylinder = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.062, 6).rotateX(Math.PI / 2), M.darkMetal);
    cylinder.position.set(0, 0.016, -0.02);
    g.add(cylinder);
    b.box(0.038, 0.11, 0.05, M.wood, 0, -0.06, 0.07, -0.35);             // cachas
    b.box(0.01, 0.025, 0.02, M.metal, 0, 0.055, 0.055);                  // martillo
    b.box(0.008, 0.016, 0.01, M.metal, 0, 0.068, -0.26);
    addHands(b, 0.08, 0.04, -0.1);
    return { muzzle: b.point(0, 0.035, -0.28), eject: b.point(0.035, 0.02, -0.02), parts: { cylinder } };
  },

  rifle(g) {
    const b = builder(g);
    b.box(0.07, 0.09, 0.36, M.metal, 0, 0, 0);
    b.box(0.035, 0.02, 0.32, M.metal, 0, 0.055, -0.03);
    b.box(0.03, 0.045, 0.04, M.metal, 0, 0.085, 0.1);
    b.box(0.012, 0.05, 0.012, M.metal, 0, 0.06, -0.42);
    b.box(0.075, 0.075, 0.26, M.polymer, 0, -0.005, -0.3);
    b.cyl(0.012, 0.3, M.metal, 0, 0.005, -0.5);
    b.cyl(0.019, 0.07, M.metal, 0, 0.005, -0.67);
    const mag = b.box(0.05, 0.17, 0.08, M.metal, 0, -0.12, -0.08, 0.25);
    b.box(0.045, 0.12, 0.06, M.polymer, 0, -0.09, 0.1, -0.35);
    b.box(0.05, 0.08, 0.24, M.polymer, 0, -0.02, 0.29);
    addHands(b, 0.12, -0.32);
    return { muzzle: b.point(0, 0.005, -0.72), eject: b.point(0.045, 0.02, -0.02), parts: { mag } };
  },

  burstRifle(g) {
    const b = builder(g);
    b.box(0.07, 0.1, 0.5, M.polymer, 0, 0, 0.05);                         // cuerpo bullpup
    b.box(0.03, 0.05, 0.16, M.darkMetal, 0, 0.075, -0.05);                // óptica
    b.box(0.036, 0.032, 0.01, M.glass, 0, 0.08, -0.135);
    b.cyl(0.013, 0.24, M.metal, 0, 0.0, -0.32);
    b.cyl(0.02, 0.06, M.darkMetal, 0, 0.0, -0.46);
    const mag = b.box(0.045, 0.15, 0.07, M.darkMetal, 0, -0.11, 0.17, 0.15);
    b.box(0.045, 0.12, 0.06, M.polymer, 0, -0.09, -0.02, -0.3);
    b.box(0.072, 0.02, 0.2, M.tan, 0, -0.045, -0.12);                     // guardamanos
    addHands(b, 0.0, -0.2);
    return { muzzle: b.point(0, 0, -0.5), eject: b.point(0.045, 0.02, 0.15), parts: { mag } };
  },

  smg(g) {
    const b = builder(g);
    b.box(0.065, 0.085, 0.26, M.darkMetal, 0, 0, 0);
    b.box(0.03, 0.02, 0.2, M.metal, 0, 0.052, -0.02);
    b.cyl(0.013, 0.14, M.metal, 0, 0.01, -0.2);
    b.cyl(0.024, 0.18, M.darkMetal, 0, 0.01, -0.34);          // silenciador
    const mag = b.box(0.04, 0.24, 0.05, M.darkMetal, 0, -0.15, -0.05, 0.08); // cargador largo
    b.box(0.045, 0.11, 0.055, M.tan, 0, -0.085, 0.07, -0.3);
    b.box(0.055, 0.06, 0.1, M.tan, 0, -0.05, -0.12);            // empuñadura delantera
    b.box(0.015, 0.015, 0.2, M.metal, 0.02, -0.01, 0.22);       // culata plegable
    b.box(0.015, 0.015, 0.2, M.metal, -0.02, -0.01, 0.22);
    b.box(0.05, 0.06, 0.015, M.metal, 0, -0.02, 0.32);
    addHands(b, 0.09, -0.12, -0.1);
    return { muzzle: b.point(0, 0.01, -0.45), eject: b.point(0.04, 0.02, -0.02), parts: { mag } };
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

  autoShotgun(g) {
    const b = builder(g);
    b.box(0.08, 0.1, 0.36, M.darkMetal, 0, 0, 0);
    b.cyl(0.024, 0.36, M.metal, 0, 0.02, -0.34);
    b.box(0.07, 0.06, 0.22, M.polymer, 0, -0.03, -0.28);                  // guardamanos
    const mag = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.07, 14).rotateX(Math.PI / 2), M.darkMetal);
    mag.position.set(0, -0.13, -0.04);                                    // cargador de tambor
    g.add(mag);
    b.box(0.06, 0.09, 0.24, M.polymer, 0, -0.02, 0.3);
    b.box(0.045, 0.12, 0.06, M.polymer, 0, -0.09, 0.12, -0.35);
    b.box(0.03, 0.03, 0.2, M.metal, 0, 0.065, -0.05);                     // riel
    b.box(0.08, 0.025, 0.04, M.tan, 0, 0.02, -0.5);                       // freno de boca
    addHands(b, 0.14, -0.3, -0.08);
    return { muzzle: b.point(0, 0.02, -0.53), eject: b.point(0.05, 0.02, -0.02), parts: { mag } };
  },

  dmr(g) {
    const b = builder(g);
    b.box(0.065, 0.085, 0.4, M.wood, 0, -0.01, 0.0);
    b.box(0.05, 0.06, 0.22, M.metal, 0, 0.025, -0.05);                    // cajón de mecanismos
    b.cyl(0.013, 0.5, M.darkMetal, 0, 0.02, -0.42);
    b.cyl(0.02, 0.05, M.darkMetal, 0, 0.02, -0.68);
    b.cyl(0.022, 0.22, M.darkMetal, 0, 0.09, -0.03);                      // mira
    b.cyl(0.028, 0.03, M.darkMetal, 0, 0.09, -0.15);
    b.cyl(0.026, 0.03, M.darkMetal, 0, 0.09, 0.08);
    b.box(0.025, 0.035, 0.03, M.metal, 0, 0.06, -0.08);
    b.box(0.025, 0.035, 0.03, M.metal, 0, 0.06, 0.03);
    const mag = b.box(0.04, 0.1, 0.07, M.metal, 0, -0.08, -0.08);
    b.box(0.045, 0.12, 0.06, M.wood, 0, -0.09, 0.12, -0.35);
    b.box(0.055, 0.1, 0.26, M.wood, 0, -0.03, 0.32);
    addHands(b, 0.14, -0.3);
    return { muzzle: b.point(0, 0.02, -0.72), eject: b.point(0.04, 0.03, -0.02), parts: { mag } };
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
    const mag = b.box(0.045, 0.1, 0.07, M.metal, 0, -0.09, -0.06);
    b.box(0.045, 0.12, 0.06, M.polymer, 0, -0.09, 0.1, -0.35);
    b.box(0.055, 0.1, 0.3, M.polymer, 0, -0.025, 0.32);
    b.box(0.012, 0.012, 0.22, M.metal, 0.02, -0.03, -0.42, 0.12);   // bípode plegado
    b.box(0.012, 0.012, 0.22, M.metal, -0.02, -0.03, -0.42, 0.12);
    const slide = b.box(0.012, 0.012, 0.05, M.metal, 0.045, 0.03, 0.04); // palanca del cerrojo
    addHands(b, 0.12, -0.28);
    return { muzzle: b.point(0, 0.01, -0.9), eject: b.point(0.04, 0.02, 0.0), parts: { mag, slide } };
  },

  lmg(g) {
    const b = builder(g);
    b.box(0.09, 0.11, 0.42, M.darkMetal, 0, 0, 0);
    const barrel = b.cyl(0.02, 0.55, heatMaterial(0x2a2a2a, 0xff4410), 0, 0.01, -0.48);
    b.cyl(0.03, 0.22, M.metal, 0, 0.01, -0.3, 8);                         // camisa perforada
    b.box(0.012, 0.012, 0.25, M.metal, 0.02, -0.05, -0.55, 0.3);          // bípode plegado
    b.box(0.012, 0.012, 0.25, M.metal, -0.02, -0.05, -0.55, 0.3);
    const mag = b.box(0.08, 0.12, 0.12, M.polymer, 0, -0.115, -0.02);     // caja de munición
    b.box(0.03, 0.02, 0.24, M.metal, 0, 0.065, -0.02);                    // tapa del alimentador
    b.box(0.045, 0.12, 0.06, M.polymer, 0, -0.1, 0.13, -0.35);
    b.box(0.06, 0.1, 0.26, M.polymer, 0, -0.02, 0.34);
    b.box(0.02, 0.06, 0.1, M.metal, 0, 0.09, -0.2);                       // asa
    addHands(b, 0.14, -0.26, -0.08);
    return { muzzle: b.point(0, 0.01, -0.77), eject: b.point(0.05, 0.02, -0.02), parts: { mag, heat: barrel } };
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

  railgun(g) {
    const b = builder(g);
    const chargeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.6, 0.8), toneMapped: false });
    b.box(0.08, 0.1, 0.42, M.darkMetal, 0, 0, 0);
    b.box(0.014, 0.03, 0.56, M.metal, 0.032, 0.02, -0.46);                // raíles
    b.box(0.014, 0.03, 0.56, M.metal, -0.032, 0.02, -0.46);
    let charge = null;
    for (let i = 0; i < 5; i++) {
      const r = b.ring(0.05, 0.009, chargeMat, 0, 0.02, -0.26 - i * 0.1); // bobinas
      if (!charge) charge = r;
    }
    b.box(0.05, 0.012, 0.3, chargeMat, 0, 0.056, -0.02);                  // indicador de carga
    const mag = b.box(0.05, 0.09, 0.1, M.metal, 0, -0.1, -0.03);          // celda de energía
    b.box(0.052, 0.02, 0.08, chargeMat, 0, -0.07, -0.03);
    b.box(0.045, 0.12, 0.06, M.polymer, 0, -0.09, 0.13, -0.35);
    b.box(0.055, 0.09, 0.24, M.polymer, 0, -0.02, 0.33);
    b.box(0.04, 0.04, 0.14, M.darkMetal, 0, 0.09, -0.02);
    b.box(0.032, 0.03, 0.01, M.glass, 0, 0.09, -0.095);
    addHands(b, 0.14, -0.3);
    return { muzzle: b.point(0, 0.02, -0.76), eject: b.point(0.05, 0.02, 0.0), parts: { mag, charge } };
  },

  tesla(g) {
    const b = builder(g);
    b.box(0.08, 0.1, 0.3, M.darkMetal, 0, 0, 0.05);
    const coil = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.035, 0.2, 10).rotateX(Math.PI / 2),
      heatMaterial(0x335577, 0x40c0ff)
    );
    coil.position.set(0, 0.01, -0.2);
    g.add(coil);
    for (let i = 0; i < 4; i++) b.ring(0.045, 0.008, M.copper, 0, 0.01, -0.13 - i * 0.05);
    for (const [x, y] of [[0.035, 0.035], [-0.035, 0.035], [0, -0.03]]) {
      b.box(0.01, 0.01, 0.14, M.metal, x, y, -0.36);                      // electrodos
      b.box(0.018, 0.018, 0.018, M.neon, x, y, -0.43);
    }
    const mag = b.cyl(0.03, 0.12, M.metal, 0.06, -0.02, 0.05);             // batería lateral
    b.box(0.006, 0.02, 0.1, M.neon, 0.091, -0.02, 0.05);
    b.box(0.045, 0.12, 0.06, M.polymer, 0, -0.09, 0.12, -0.35);
    b.box(0.055, 0.09, 0.2, M.polymer, 0, -0.02, 0.3);
    addHands(b, 0.13, -0.2, -0.08);
    return { muzzle: b.point(0, 0.01, -0.45), eject: b.point(0.05, 0.02, 0.0), parts: { coil, heat: coil, mag } };
  },

  legendary(g) {
    const b = builder(g);
    b.box(0.075, 0.095, 0.38, M.gold, 0, 0, 0);
    b.box(0.04, 0.025, 0.34, M.darkMetal, 0, 0.06, -0.03);
    b.box(0.08, 0.08, 0.28, M.gold, 0, -0.005, -0.32);
    b.cyl(0.014, 0.32, M.darkMetal, 0, 0.005, -0.52);
    b.cyl(0.026, 0.1, M.gold, 0, 0.005, -0.7);
    const mag = b.box(0.055, 0.2, 0.09, M.gold, 0, -0.13, -0.08, 0.2);
    b.box(0.045, 0.12, 0.06, M.darkMetal, 0, -0.09, 0.1, -0.35);
    b.box(0.055, 0.09, 0.26, M.gold, 0, -0.02, 0.3);
    // Tiras de neón cian
    b.box(0.004, 0.02, 0.5, M.neon, 0.041, 0.0, -0.15);
    b.box(0.004, 0.02, 0.5, M.neon, -0.041, 0.0, -0.15);
    b.box(0.02, 0.004, 0.3, M.neon, 0, 0.074, -0.03);
    addHands(b, 0.12, -0.34);
    return { muzzle: b.point(0, 0.005, -0.76), eject: b.point(0.045, 0.02, -0.02), parts: { mag } };
  },
};

/** Construye el modelo de un arma por su id. Guarda la posición base de cada pieza animada. */
export function buildWeaponModel(id) {
  const group = new THREE.Group();
  const make = BUILDERS[id] ?? BUILDERS.rifle;
  const res = make(group);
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
