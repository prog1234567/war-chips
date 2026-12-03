// =============================================================
//  Modelos 3D de alta calidad para el Modo Historia (src/story/models.js)
//  - Helicóptero táctico (UH-60 / Mi-8 híbrido) con cabina, pilotos,
//    turbinas, vainas de cohetes, rotor de 4 palas articulado,
//    tren de aterrizaje, variantes 'trailer' | 'extraction' | 'wreck'.
//  - Soldados articulados (sentados / heridos / tripulación).
//  - Cordillera montañosa procedural (sin conos piramidales).
//  - Cielo procedural con nubes suaves volumétricas.
//  - Avioneta / caza de apoyo y misil antiaéreo.
// =============================================================

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as TX from '../textures.js';
import { getGlowTexture } from '../effects.js';

function makeTracker(tracker) {
  return {
    g: (geo) => {
      tracker?.trackGeo?.(geo) ?? tracker?.geos?.push?.(geo);
      return geo;
    },
    m: (mat) => {
      tracker?.trackMat?.(mat) ?? tracker?.mats?.push?.(mat);
      return mat;
    },
    t: (tex) => {
      tracker?.trackTex?.(tex) ?? tracker?.texs?.push?.(tex);
      return tex;
    },
  };
}

function hash2(ix, iz) {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return (a * (1 - ux) + b * ux) * (1 - uz) + (c * (1 - ux) + d * ux) * uz;
}

function ridgedFbm(x, z, octaves = 4) {
  let sum = 0;
  let amp = 0.55;
  let freq = 1.0;
  let weight = 1.0;
  for (let i = 0; i < octaves; i++) {
    const n = valueNoise(x * freq, z * freq);
    let signal = 1.0 - Math.abs(n * 2.0 - 1.0);
    signal *= signal * weight;
    weight = Math.max(0.15, Math.min(1.0, signal * 1.6));
    sum += signal * amp;
    freq *= 2.05;
    amp *= 0.48;
  }
  return sum;
}

// =============================================================
//  1. SOLDADO ARTICULADO DETALLADO (para tráiler, Miller, vehículos)
// =============================================================
export function createDetailedSoldier(tracker, opts = {}) {
  const { g, m } = makeTracker(tracker);
  const {
    uniformColor = 0x4b573b,
    vestColor = 0x353d2a,
    helmetColor = 0x3e4733,
    skinColor = 0xc99c7a,
    pose = 'seated', // 'seated' | 'wounded' | 'pilot'
    hasRifle = true,
    hasVisor = false,
  } = opts;

  const clothPBR = TX.clothDetailMaps();
  const gunPBR = TX.gunMetalDetailMaps();

  const uMat = m(new THREE.MeshStandardMaterial({
    color: uniformColor,
    roughness: 0.9,
    normalMap: clothPBR.normalMap,
    roughnessMap: clothPBR.roughnessMap,
  }));
  const vMat = m(new THREE.MeshStandardMaterial({
    color: vestColor,
    roughness: 0.85,
    normalMap: clothPBR.normalMap,
  }));
  const hMat = m(new THREE.MeshStandardMaterial({
    color: helmetColor,
    roughness: 0.58,
    metalness: 0.22,
  }));
  const skinMat = m(new THREE.MeshStandardMaterial({ color: skinColor, roughness: 0.78 }));
  const bootMat = m(new THREE.MeshStandardMaterial({ color: 0x22201c, roughness: 0.75, metalness: 0.1 }));
  const gunMat = m(new THREE.MeshStandardMaterial({
    color: 0x242629,
    metalness: 0.78,
    roughness: 0.75,
    normalMap: gunPBR.normalMap,
    roughnessMap: gunPBR.roughnessMap,
  }));
  const visorMat = m(new THREE.MeshStandardMaterial({
    color: 0x101820,
    metalness: 0.85,
    roughness: 0.12,
  }));

  const root = new THREE.Group();

  // Pelvis y torso con chaleco táctico + hombreras + cargadores
  const pelvis = new THREE.Mesh(g(new RoundedBoxGeometry(0.38, 0.16, 0.24, 2, 0.04)), uMat);
  pelvis.position.set(0, pose === 'wounded' ? 0.12 : 0.42, 0);
  root.add(pelvis);

  const upper = new THREE.Group();
  upper.position.set(0, pose === 'wounded' ? 0.18 : 0.48, 0);
  if (pose === 'wounded') upper.rotation.x = -0.35;
  root.add(upper);

  const torso = new THREE.Mesh(g(new RoundedBoxGeometry(0.42, 0.52, 0.25, 2, 0.05)), uMat);
  torso.position.y = 0.26;
  const vest = new THREE.Mesh(g(new RoundedBoxGeometry(0.46, 0.38, 0.3, 2, 0.04)), vMat);
  vest.position.set(0, 0.3, 0.01);
  upper.add(torso, vest);

  for (const px of [-0.13, 0, 0.13]) {
    const pouch = new THREE.Mesh(g(new RoundedBoxGeometry(0.09, 0.12, 0.06, 1, 0.015)), vMat);
    pouch.position.set(px, 0.19, 0.17);
    upper.add(pouch);
  }
  const pack = new THREE.Mesh(g(new RoundedBoxGeometry(0.28, 0.32, 0.14, 2, 0.03)), vMat);
  pack.position.set(0, 0.3, -0.19);
  upper.add(pack);

  for (const sx of [-1, 1]) {
    const pad = new THREE.Mesh(g(new RoundedBoxGeometry(0.14, 0.1, 0.18, 2, 0.03)), vMat);
    pad.position.set(sx * 0.25, 0.46, 0);
    upper.add(pad);
  }

  // Cuello, cabeza y casco redondeado con visera/gafas
  const neck = new THREE.Mesh(g(new THREE.CylinderGeometry(0.06, 0.07, 0.09, 8)), skinMat);
  neck.position.set(0, 0.54, 0);
  const head = new THREE.Mesh(g(new RoundedBoxGeometry(0.21, 0.23, 0.22, 2, 0.05)), skinMat);
  head.position.set(0, 0.67, 0.01);
  const helmet = new THREE.Mesh(
    g(new THREE.SphereGeometry(0.165, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.56).scale(1, 0.9, 1.08)),
    hMat
  );
  helmet.position.set(0, 0.71, 0);
  const helmetRim = new THREE.Mesh(
    g(new THREE.CylinderGeometry(0.168, 0.174, 0.03, 14, 1, true).scale(1, 1, 1.08)),
    bootMat
  );
  helmetRim.position.set(0, 0.71, 0);
  upper.add(neck, head, helmet, helmetRim);

  if (hasVisor || pose === 'pilot') {
    const visor = new THREE.Mesh(
      g(new THREE.CylinderGeometry(0.155, 0.155, 0.09, 12, 1, true, -0.95, 1.9)),
      visorMat
    );
    visor.position.set(0, 0.69, 0.03);
    upper.add(visor);
  } else {
    const goggles = new THREE.Mesh(g(new RoundedBoxGeometry(0.19, 0.055, 0.04, 1, 0.015)), visorMat);
    goggles.position.set(0, 0.75, 0.15);
    upper.add(goggles);
  }

  if (pose === 'wounded') {
    const bandageMat = m(new THREE.MeshStandardMaterial({ color: 0xe6dfd0, roughness: 0.95 }));
    const bandage = new THREE.Mesh(g(new THREE.CylinderGeometry(0.125, 0.125, 0.08, 10)), bandageMat);
    bandage.position.set(0, 0.72, 0.01);
    bandage.rotation.z = 0.18;
    upper.add(bandage);
  }

  // Piernas articuladas (muslo + rodilla + espinilla + bota)
  const thighGeo = g(new THREE.CylinderGeometry(0.085, 0.075, 0.42, 8).translate(0, -0.21, 0));
  const shinGeo = g(new THREE.CylinderGeometry(0.072, 0.058, 0.4, 8).translate(0, -0.2, 0));
  const bootGeo = g(new RoundedBoxGeometry(0.14, 0.1, 0.24, 1, 0.03));

  for (const sx of [-0.11, 0.11]) {
    const hip = new THREE.Group();
    hip.position.set(sx, pose === 'wounded' ? 0.1 : 0.4, 0.04);
    const thigh = new THREE.Mesh(thighGeo, uMat);
    hip.add(thigh);
    const knee = new THREE.Group();
    knee.position.set(0, -0.4, 0);
    const shin = new THREE.Mesh(shinGeo, uMat);
    const boot = new THREE.Mesh(bootGeo, bootMat);
    boot.position.set(0, -0.4, 0.05);
    knee.add(shin, boot);
    hip.add(knee);

    if (pose === 'seated' || pose === 'pilot') {
      hip.rotation.x = -Math.PI * 0.47;
      knee.rotation.x = Math.PI * 0.45;
    } else if (pose === 'wounded') {
      hip.rotation.x = -Math.PI * 0.46;
      hip.rotation.z = sx * 0.8;
      knee.rotation.x = sx < 0 ? 0.25 : 0.55;
    }
    root.add(hip);
  }

  // Brazos + fusil táctico
  const uArmGeo = g(new THREE.CylinderGeometry(0.058, 0.052, 0.27, 8).translate(0, -0.13, 0));
  const fArmGeo = g(new THREE.CylinderGeometry(0.05, 0.042, 0.26, 8).translate(0, -0.13, 0));
  const handGeo = g(new RoundedBoxGeometry(0.075, 0.075, 0.08, 1, 0.02));

  for (const side of [-1, 1]) {
    const sh = new THREE.Group();
    sh.position.set(side * 0.25, 0.44, 0);
    sh.add(new THREE.Mesh(uArmGeo, uMat));
    const el = new THREE.Group();
    el.position.set(0, -0.26, 0);
    el.add(new THREE.Mesh(fArmGeo, uMat));
    const hand = new THREE.Mesh(handGeo, skinMat);
    hand.position.set(0, -0.25, 0);
    el.add(hand);
    sh.add(el);

    if (pose === 'pilot') {
      sh.rotation.set(-0.9, 0, side * 0.12);
      el.rotation.set(-0.6, 0, 0);
    } else if (pose === 'wounded') {
      sh.rotation.set(-0.35, 0, side * 0.35);
      el.rotation.set(-0.7, 0, -side * 0.2);
    } else {
      sh.rotation.set(-0.95, side * -0.15, side * 0.12);
      el.rotation.set(-0.85, 0, -side * 0.28);
    }
    upper.add(sh);
  }

  if (hasRifle && pose === 'seated') {
    const rifle = new THREE.Group();
    rifle.position.set(0.08, 0.22, 0.26);
    rifle.rotation.set(-0.45, -0.35, 0.15);
    const body = new THREE.Mesh(g(new RoundedBoxGeometry(0.055, 0.08, 0.44, 1, 0.012)), gunMat);
    const barrel = new THREE.Mesh(g(new THREE.CylinderGeometry(0.014, 0.014, 0.34, 6).rotateX(Math.PI / 2)), gunMat);
    barrel.position.set(0, 0.01, 0.36);
    const mag = new THREE.Mesh(g(new RoundedBoxGeometry(0.04, 0.14, 0.06, 1, 0.01)), gunMat);
    mag.position.set(0, -0.09, 0.08);
    mag.rotation.x = 0.18;
    const stock = new THREE.Mesh(g(new RoundedBoxGeometry(0.048, 0.08, 0.18, 1, 0.01)), gunMat);
    stock.position.set(0, -0.01, -0.28);
    const optic = new THREE.Mesh(g(new RoundedBoxGeometry(0.036, 0.04, 0.11, 1, 0.008)), visorMat);
    optic.position.set(0, 0.06, 0.02);
    rifle.add(body, barrel, mag, stock, optic);
    upper.add(rifle);
  }

  return root;
}

// =============================================================
//  2. HELICÓPTERO TÁCTICO DE TRANSPORTE / ASALTO (UH-60 / Mi-8)
//     Nariz hacia -Z, cola hacia +Z.
//     Devuelve { root, mainRotor, tailRotor, rotorDisc, tailDisc,
//               cabinLight, strobeLight, searchlight, spotLight }
// =============================================================
export function createHelicopterModel(tracker, opts = {}) {
  const { g, m, t } = makeTracker(tracker);
  const {
    mode = 'trailer', // 'trailer' | 'extraction' | 'wreck'
    crew = true,
  } = opts;

  const isWreck = mode === 'wreck';
  const hullHex = isWreck ? 0x2c2823 : 0x4b5540;
  const hullPBR = TX.paintedMetalPBR(hullHex);
  t(hullPBR.map); t(hullPBR.normalMap); t(hullPBR.roughnessMap); t(hullPBR.metalnessMap);
  const gunPBR = TX.gunMetalDetailMaps();

  const hullMat = m(new THREE.MeshStandardMaterial({
    color: isWreck ? 0x6b5c4c : 0xdde4d4,
    map: hullPBR.map,
    normalMap: hullPBR.normalMap,
    roughnessMap: hullPBR.roughnessMap,
    metalnessMap: hullPBR.metalnessMap,
    roughness: isWreck ? 0.92 : 0.72,
    metalness: isWreck ? 0.35 : 0.42,
  }));
  const darkMetalMat = m(new THREE.MeshStandardMaterial({
    color: 0x23272b,
    metalness: 0.72,
    roughness: 0.55,
    normalMap: gunPBR.normalMap,
    roughnessMap: gunPBR.roughnessMap,
  }));
  const steelMat = m(new THREE.MeshStandardMaterial({
    color: 0x6a7076,
    metalness: 0.85,
    roughness: 0.32,
  }));
  const interiorMat = m(new THREE.MeshStandardMaterial({
    color: 0x2d3236,
    roughness: 0.82,
    metalness: 0.25,
  }));
  const padMat = m(new THREE.MeshStandardMaterial({
    color: 0x3b3830,
    roughness: 0.9,
  }));
  const glassMat = m(new THREE.MeshStandardMaterial({
    color: 0x1c2c38,
    metalness: 0.75,
    roughness: 0.12,
    transparent: true,
    opacity: isWreck ? 0.22 : 0.46,
  }));
  const tireMat = m(new THREE.MeshStandardMaterial({ color: 0x171819, roughness: 0.92 }));
  const stripeMat = m(new THREE.MeshStandardMaterial({ color: 0xe8b422, roughness: 0.5 }));
  const exhaustMat = m(new THREE.MeshStandardMaterial({ color: 0x4e3528, metalness: 0.75, roughness: 0.45 }));
  const cockpitGlowMat = m(new THREE.MeshBasicMaterial({ color: 0x4eff99 }));
  const amberGlowMat = m(new THREE.MeshBasicMaterial({ color: 0xffa833 }));
  const redLightMat = m(new THREE.MeshBasicMaterial({ color: 0xff2b1e }));
  const greenLightMat = m(new THREE.MeshBasicMaterial({ color: 0x2eff6a }));
  const whiteLightMat = m(new THREE.MeshBasicMaterial({ color: 0xfff0d0 }));

  const root = new THREE.Group();
  const add = (parent, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    parent.add(mesh);
    return mesh;
  };

  // ---------------------------------------------------------
  //  A. FUSELAJE PRINCIPAL Y CABINA DE TROPA (z: -2.2 .. +2.2)
  // ---------------------------------------------------------
  // Suelo con quilla inferior biselada
  add(root, g(new RoundedBoxGeometry(2.65, 0.26, 4.9, 2, 0.08)), interiorMat, 0, -0.92, 0.05);
  add(root, g(new RoundedBoxGeometry(2.1, 0.16, 4.2, 2, 0.06)), hullMat, 0, -1.04, 0.0);

  // Techo de cabina y costillas estructurales interiores
  add(root, g(new RoundedBoxGeometry(2.58, 0.22, 4.9, 2, 0.08)), hullMat, 0, 1.16, 0.05);
  for (const rz of [-1.7, -0.85, 0.0, 0.85, 1.7]) {
    add(root, g(new RoundedBoxGeometry(2.42, 0.1, 0.14, 1, 0.02)), darkMetalMat, 0, 1.03, rz);
  }

  // Mamparo trasero de cabina (cierra la parte posterior hacia el puro de cola)
  add(root, g(new RoundedBoxGeometry(2.45, 1.98, 0.22, 2, 0.05)), interiorMat, 0, 0.12, 2.38);

  // Pared izquierda (babor) con 2 ventanas blindadas enmarcadas
  add(root, g(new RoundedBoxGeometry(0.16, 0.88, 4.7, 2, 0.03)), hullMat, -1.28, -0.44, 0.05);
  add(root, g(new RoundedBoxGeometry(0.16, 0.44, 4.7, 2, 0.03)), hullMat, -1.28, 0.9, 0.05);
  for (const pz of [-2.1, -0.95, 0.25, 1.45, 2.22]) {
    add(root, g(new RoundedBoxGeometry(0.18, 0.72, 0.36, 1, 0.02)), hullMat, -1.28, 0.34, pz);
  }
  if (!isWreck) {
    for (const wz of [-1.52, 0.85]) {
      add(root, g(new THREE.BoxGeometry(0.04, 0.6, 0.82)), glassMat, -1.28, 0.34, wz);
      add(root, g(new THREE.BoxGeometry(0.2, 0.05, 0.88)), darkMetalMat, -1.28, 0.66, wz);
      add(root, g(new THREE.BoxGeometry(0.2, 0.05, 0.88)), darkMetalMat, -1.28, 0.02, wz);
    }
  }

  // Pared derecha (estribor): puerta corredera abierta hacia atrás + rieles
  add(root, g(new RoundedBoxGeometry(0.18, 2.0, 1.35, 2, 0.03)), hullMat, 1.28, 0.12, -1.68);
  add(root, g(new RoundedBoxGeometry(0.18, 2.0, 0.95, 2, 0.03)), hullMat, 1.28, 0.12, 1.98);
  // Riel superior e inferior de la puerta
  add(root, g(new THREE.BoxGeometry(0.08, 0.07, 3.6)), darkMetalMat, 1.38, 1.06, 0.55);
  add(root, g(new THREE.BoxGeometry(0.08, 0.07, 3.6)), darkMetalMat, 1.38, -0.82, 0.55);
  // Puerta corredera retraída atrás (si no está destruida)
  if (!isWreck) {
    add(root, g(new RoundedBoxGeometry(0.1, 1.78, 1.45, 2, 0.02)), hullMat, 1.41, 0.12, 1.72);
    add(root, g(new THREE.BoxGeometry(0.04, 0.62, 0.8)), glassMat, 1.43, 0.36, 1.72);
  }

  // Bancos laterales interiores + barra de agarre + ametralladora en puerta
  for (const bx of [-1.02, 1.02]) {
    const len = bx < 0 ? 3.5 : 1.1;
    const bz = bx < 0 ? 0.1 : -1.45;
    add(root, g(new RoundedBoxGeometry(0.42, 0.1, len, 1, 0.03)), padMat, bx, -0.44, bz);
    add(root, g(new RoundedBoxGeometry(0.1, 0.55, len, 1, 0.02)), padMat, bx + (bx < 0 ? -0.18 : 0.18), -0.1, bz);
  }
  // Barra superior de sujeción
  add(root, g(new THREE.CylinderGeometry(0.025, 0.025, 3.8, 8).rotateX(Math.PI / 2)), steelMat, 0, 0.92, 0.1);

  // Montura de ametralladora M134 / M240 en la puerta derecha
  if (!isWreck) {
    const mgGroup = new THREE.Group();
    mgGroup.position.set(1.16, -0.12, 0.45);
    mgGroup.rotation.y = -0.35;
    add(mgGroup, g(new THREE.CylinderGeometry(0.04, 0.055, 0.72, 8)), darkMetalMat, 0, -0.35, 0);
    add(mgGroup, g(new RoundedBoxGeometry(0.14, 0.16, 0.48, 1, 0.02)), darkMetalMat, 0.12, 0.04, 0);
    add(mgGroup, g(new THREE.CylinderGeometry(0.024, 0.024, 0.68, 8).rotateZ(Math.PI / 2)), steelMat, 0.46, 0.05, 0);
    add(mgGroup, g(new RoundedBoxGeometry(0.18, 0.14, 0.16, 1, 0.02)), hullMat, 0.06, -0.08, -0.15);
    root.add(mgGroup);
  }

  // ---------------------------------------------------------
  //  B. CABINA DE PILOTAJE Y MORRO AERODINÁMICO (z: -2.2 .. -5.1)
  // ---------------------------------------------------------
  // Suelo y consola delantera del cockpit
  add(root, g(new RoundedBoxGeometry(2.35, 0.24, 1.85, 2, 0.06)), interiorMat, 0, -0.84, -3.05);
  // Morro cónico inferior y radomo de radar
  const noseShape = new THREE.CylinderGeometry(0.58, 1.15, 1.35, 10).rotateX(Math.PI / 2);
  noseShape.scale(1.15, 0.65, 1.0);
  add(root, g(noseShape), hullMat, 0, -0.44, -4.15, 0.14, 0, 0);
  add(root, g(new THREE.SphereGeometry(0.55, 12, 8).scale(1.1, 0.62, 1.15)), darkMetalMat, 0, -0.46, -4.65);

  // Panel de instrumentos iluminado + asientos de piloto/copiloto + palancas
  add(root, g(new RoundedBoxGeometry(1.75, 0.42, 0.48, 2, 0.04)), darkMetalMat, 0, -0.18, -3.55, -0.25, 0, 0);
  if (!isWreck) {
    for (const gx of [-0.52, -0.18, 0.18, 0.52]) {
      add(root, g(new THREE.PlaneGeometry(0.24, 0.16)), gx === 0.52 ? amberGlowMat : cockpitGlowMat, gx, -0.1, -3.3, -0.35, Math.PI, 0);
    }
  }
  for (const sx of [-0.55, 0.55]) {
    // Asiento blindado de piloto
    add(root, g(new RoundedBoxGeometry(0.48, 0.14, 0.46, 1, 0.03)), padMat, sx, -0.5, -2.75);
    add(root, g(new RoundedBoxGeometry(0.46, 0.72, 0.12, 1, 0.03)), padMat, sx, -0.14, -2.52);
    // Palanca cíclica
    add(root, g(new THREE.CylinderGeometry(0.02, 0.025, 0.45, 6)), darkMetalMat, sx, -0.5, -3.12, 0.25, 0, 0);
  }
  // Tabique parcial entre cabina de pilotos y compartimento de tropa (deja pasillo central visible)
  for (const px of [-0.92, 0.92]) {
    add(root, g(new RoundedBoxGeometry(0.58, 1.88, 0.16, 1, 0.03)), interiorMat, px, 0.1, -2.28);
  }

  // Parabrisas inclinado con montantes metálicos
  add(root, g(new RoundedBoxGeometry(2.15, 0.14, 0.75, 2, 0.04)), hullMat, 0, 1.06, -2.58, 0.22, 0, 0);
  for (const mx of [-0.95, 0, 0.95]) {
    add(root, g(new RoundedBoxGeometry(0.11, 1.25, 0.11, 1, 0.02)), darkMetalMat, mx, 0.42, -3.32, 0.62, 0, 0);
  }
  if (!isWreck) {
    // Ventanas del parabrisas paralelas a los montantes
    const paneL = add(root, g(new THREE.BoxGeometry(0.86, 1.18, 0.03)), glassMat, -0.48, 0.42, -3.33, 0.62, 0, 0);
    const paneR = add(root, g(new THREE.BoxGeometry(0.86, 1.18, 0.03)), glassMat, 0.48, 0.42, -3.33, 0.62, 0, 0);
    paneL.rotation.y = 0.08;
    paneR.rotation.y = -0.08;
    // Ventanas laterales del cockpit
    add(root, g(new THREE.BoxGeometry(0.03, 0.72, 1.08)), glassMat, -1.16, 0.28, -2.95, 0, 0.12, 0);
    add(root, g(new THREE.BoxGeometry(0.03, 0.72, 1.08)), glassMat, 1.16, 0.28, -2.95, 0, -0.12, 0);
  }
  // Marcos inferiores laterales del cockpit
  add(root, g(new RoundedBoxGeometry(0.16, 0.75, 1.55, 2, 0.04)), hullMat, -1.15, -0.45, -3.02, 0, 0.14, 0);
  add(root, g(new RoundedBoxGeometry(0.16, 0.75, 1.55, 2, 0.04)), hullMat, 1.15, -0.45, -3.02, 0, -0.14, 0);

  // Torretas sensor FLIR y cortacables bajo y sobre el morro
  add(root, g(new THREE.CylinderGeometry(0.08, 0.1, 0.16, 8)), darkMetalMat, 0, -0.82, -4.35);
  add(root, g(new THREE.SphereGeometry(0.18, 12, 10)), darkMetalMat, 0, -0.96, -4.35);
  add(root, g(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 8).rotateX(Math.PI / 2)), glassMat, 0, -0.96, -4.51);
  // Cortacables (wire-strike cutter) superior
  add(root, g(new THREE.BoxGeometry(0.04, 0.36, 0.24)), darkMetalMat, 0, 1.24, -2.55, -0.35, 0, 0);

  // Piloto y copiloto sentados en el cockpit
  if (crew && !isWreck) {
    for (const px of [-0.55, 0.55]) {
      const pilot = createDetailedSoldier(tracker, {
        uniformColor: 0x3b4432,
        vestColor: 0x2a2f26,
        helmetColor: 0x222629,
        pose: 'pilot',
        hasRifle: false,
        hasVisor: true,
      });
      pilot.position.set(px, -0.82, -2.8);
      pilot.rotation.y = Math.PI; // mirando hacia -Z (al frente)
      root.add(pilot);
    }
  }

  // ---------------------------------------------------------
  //  C. GÓNDOLAS DE TURBINAS SUPERIORES Y ESCAPES
  // ---------------------------------------------------------
  // Carena central de transmisión
  add(root, g(new RoundedBoxGeometry(1.1, 0.55, 2.4, 2, 0.1)), hullMat, 0, 1.46, -0.2);
  for (const ex of [-0.62, 0.62]) {
    // Cuerpo cilíndrico de cada turbina
    add(root, g(new THREE.CylinderGeometry(0.32, 0.36, 2.5, 12).rotateX(Math.PI / 2)), hullMat, ex, 1.48, 0.2);
    // Toma de aire frontal
    add(root, g(new THREE.CylinderGeometry(0.3, 0.32, 0.26, 12).rotateX(Math.PI / 2)), darkMetalMat, ex, 1.48, -1.12);
    add(root, g(new THREE.CylinderGeometry(0.24, 0.24, 0.06, 10).rotateX(Math.PI / 2)), steelMat, ex, 1.48, -1.24);
    // Tobera de escape trasera inclinada hacia fuera
    add(root, g(new THREE.CylinderGeometry(0.22, 0.28, 0.55, 10).rotateX(Math.PI / 2)), exhaustMat, ex * 1.12, 1.48, 1.62, 0, ex > 0 ? 0.28 : -0.28, 0);
  }

  // ---------------------------------------------------------
  //  D. ALAS CORTAS (ESSS) Y VAINAS DE COHETES
  // ---------------------------------------------------------
  for (const side of [-1, 1]) {
    // Ala corta lateral
    const wing = add(root, g(new RoundedBoxGeometry(1.38, 0.12, 0.82, 2, 0.03)), hullMat, side * 1.88, 0.28, -0.35, 0.08, 0, side * -0.06);
    wing.name = 'stub_wing';
    // Pilón y lanzacohetes M261 (19 tubos)
    if (!isWreck || side === -1) {
      add(root, g(new THREE.BoxGeometry(0.1, 0.24, 0.55)), darkMetalMat, side * 2.15, 0.14, -0.35);
      add(root, g(new THREE.CylinderGeometry(0.22, 0.22, 1.55, 12).rotateX(Math.PI / 2)), darkMetalMat, side * 2.15, -0.04, -0.35);
      add(root, g(new THREE.CylinderGeometry(0.21, 0.21, 0.1, 12).rotateX(Math.PI / 2)), steelMat, side * 2.15, -0.04, -1.14);
    }
    // Luces de navegación en puntas de ala (roja a babor, verde a estribor)
    if (!isWreck) {
      add(root, g(new THREE.SphereGeometry(0.065, 8, 6)), side < 0 ? redLightMat : greenLightMat, side * 2.58, 0.24, -0.35);
    }
  }

  // ---------------------------------------------------------
  //  E. PURO DE COLA, ESTABILIZADORES Y ROTOR DE COLA
  // ---------------------------------------------------------
  const boom = add(root, g(new THREE.CylinderGeometry(0.28, 0.62, 5.8, 10).rotateX(Math.PI / 2)), hullMat, 0, 0.58, 5.15, 0.04, 0, 0);
  if (isWreck) boom.rotation.y = 0.16;
  // Carena superior del eje de cola
  add(root, g(new RoundedBoxGeometry(0.24, 0.22, 5.4, 1, 0.04)), darkMetalMat, 0, 0.92, 5.05, 0.04, 0, 0);

  // Estabilizador vertical perfilado (ExtrudeGeometry en perfil inclinado hacia atrás)
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(1.15, 0);
  finShape.lineTo(1.65, 1.65);
  finShape.lineTo(0.82, 1.65);
  finShape.closePath();
  const finGeo = g(new THREE.ExtrudeGeometry(finShape, { depth: 0.16, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02 }).translate(0, 0, -0.08));
  finGeo.rotateY(-Math.PI / 2);
  add(root, finGeo, hullMat, 0, 0.65, 7.25);

  // Estabilizador horizontal trasero con winglets
  add(root, g(new RoundedBoxGeometry(3.2, 0.08, 0.62, 1, 0.02)), hullMat, 0, 0.55, 7.65);
  for (const wx of [-1.6, 1.6]) {
    add(root, g(new RoundedBoxGeometry(0.06, 0.42, 0.52, 1, 0.015)), darkMetalMat, wx, 0.68, 7.65);
  }
  // Patín protector ventral de cola
  add(root, g(new THREE.CylinderGeometry(0.04, 0.04, 0.72, 6)), darkMetalMat, 0, 0.15, 7.35, -0.45, 0, 0);

  // Baliza anticolisión en la cima de la deriva
  let strobeLight = null;
  if (!isWreck) {
    strobeLight = add(root, g(new THREE.SphereGeometry(0.08, 8, 6)), redLightMat, 0, 2.38, 8.62);
  }

  // ---------------------------------------------------------
  //  F. TREN DE ATERRIZAJE CON AMORTIGUADORES Y RUEDAS
  // ---------------------------------------------------------
  const mainTireGeo = g(new THREE.CylinderGeometry(0.32, 0.32, 0.24, 14).rotateZ(Math.PI / 2));
  const mainRimGeo = g(new THREE.CylinderGeometry(0.17, 0.17, 0.26, 10).rotateZ(Math.PI / 2));
  for (const sx of [-1, 1]) {
    // Brazo principal + amortiguador oleoneumático
    add(root, g(new THREE.CylinderGeometry(0.065, 0.075, 1.12, 8)), darkMetalMat, sx * 1.28, -1.06, -1.45, 0.15, 0, sx * -0.48);
    add(root, g(new THREE.CylinderGeometry(0.055, 0.055, 0.85, 8)), steelMat, sx * 1.48, -0.84, -1.55, 0.08, 0, sx * -0.2);
    add(root, mainTireGeo, tireMat, sx * 1.62, -1.34, -1.6);
    add(root, mainRimGeo, steelMat, sx * 1.62, -1.34, -1.6);
  }
  // Rueda de cola
  add(root, g(new THREE.CylinderGeometry(0.045, 0.05, 0.58, 8)), darkMetalMat, 0, 0.08, 6.75, 0.45, 0, 0);
  add(root, g(new THREE.CylinderGeometry(0.18, 0.18, 0.14, 12).rotateZ(Math.PI / 2)), tireMat, 0, -0.18, 6.95);

  // ---------------------------------------------------------
  //  G. ROTOR PRINCIPAL DE 4 PALAS + ROTOR DE COLA
  // ---------------------------------------------------------
  const mainRotor = new THREE.Group();
  mainRotor.position.set(0, 1.98, -0.18);
  // Mástil y cubo del rotor
  add(mainRotor, g(new THREE.CylinderGeometry(0.14, 0.16, 0.44, 12)), steelMat, 0, -0.22, 0);
  add(mainRotor, g(new THREE.CylinderGeometry(0.28, 0.34, 0.18, 12)), darkMetalMat, 0, 0.02, 0);
  add(mainRotor, g(new THREE.SphereGeometry(0.26, 12, 8).scale(1, 0.55, 1)), hullMat, 0, 0.1, 0);

  const bladeLen = 4.95;
  for (let i = 0; i < 4; i++) {
    const bladeGrp = new THREE.Group();
    bladeGrp.rotation.y = (i * Math.PI) / 2;
    // Cuello de acoplamiento
    add(bladeGrp, g(new THREE.CylinderGeometry(0.055, 0.055, 0.55, 8).rotateZ(Math.PI / 2)), steelMat, 0.4, 0.02, 0);
    // Pala aerodinámica con torsión sutil y franja amarilla en la punta
    const blade = add(bladeGrp, g(new RoundedBoxGeometry(bladeLen - 0.55, 0.045, 0.34, 1, 0.015)), darkMetalMat, 0.55 + (bladeLen - 0.55) / 2, 0.02, 0);
    blade.rotation.x = 0.07;
    if (isWreck) {
      blade.rotation.z = (i % 2 === 0 ? -0.32 : 0.25);
    } else {
      const tip = add(bladeGrp, g(new THREE.BoxGeometry(0.42, 0.048, 0.345)), stripeMat, bladeLen - 0.24, 0.02, 0);
      tip.rotation.x = 0.07;
    }
    mainRotor.add(bladeGrp);
  }

  // Disco translúcido de desenfoque de rotor al girar
  const rotorDiscMat = m(new THREE.MeshBasicMaterial({
    color: 0x1e2226,
    transparent: true,
    opacity: isWreck ? 0 : 0.14,
    side: THREE.DoubleSide,
    depthWrite: false,
  }));
  const rotorDisc = add(mainRotor, g(new THREE.RingGeometry(0.8, 4.95, 36).rotateX(-Math.PI / 2)), rotorDiscMat, 0, 0.03, 0);
  root.add(mainRotor);

  const tailRotor = new THREE.Group();
  tailRotor.position.set(-0.24, 1.98, 8.2);
  add(tailRotor, g(new THREE.CylinderGeometry(0.11, 0.11, 0.24, 10).rotateZ(Math.PI / 2)), steelMat, 0.06, 0, 0);
  for (let i = 0; i < 4; i++) {
    const tGrp = new THREE.Group();
    tGrp.rotation.x = (i * Math.PI) / 2;
    add(tGrp, g(new RoundedBoxGeometry(0.035, 0.88, 0.13, 1, 0.01)), darkMetalMat, -0.02, 0.48, 0);
    if (!isWreck) {
      add(tGrp, g(new THREE.BoxGeometry(0.038, 0.14, 0.132)), stripeMat, -0.02, 0.84, 0);
    }
    tailRotor.add(tGrp);
  }
  const tailDisc = add(tailRotor, g(new THREE.RingGeometry(0.15, 0.92, 24).rotateY(Math.PI / 2)), rotorDiscMat, -0.02, 0, 0);
  root.add(tailRotor);

  // ---------------------------------------------------------
  //  H. LUCES INTERIORES Y FOCO DE ATERRIZAJE
  // ---------------------------------------------------------
  let cabinLight = null;
  let searchlight = null;
  let spotLight = null;

  if (!isWreck) {
    // Lámpara táctica roja en el techo de cabina
    add(root, g(new THREE.CylinderGeometry(0.09, 0.11, 0.06, 8)), redLightMat, 0, 1.0, -0.4);
    cabinLight = new THREE.PointLight(0xff2a1a, 3.6, 6.5);
    cabinLight.position.set(0, 0.82, -0.4);
    root.add(cabinLight);

    // Foco de aterrizaje bajo el morro
    searchlight = add(root, g(new THREE.CylinderGeometry(0.13, 0.15, 0.12, 10).rotateX(Math.PI / 2 - 0.35)), whiteLightMat, 0, -0.98, -3.55);
    if (mode === 'extraction') {
      spotLight = new THREE.SpotLight(0xfff0cc, 28, 48, 0.38, 0.55, 1.2);
      spotLight.position.set(0, -1.05, -3.55);
      const tgt = new THREE.Object3D();
      tgt.position.set(0, -24, -6);
      root.add(tgt, spotLight);
      spotLight.target = tgt;
    }
  }

  return {
    root,
    mainRotor,
    tailRotor,
    rotorDisc,
    tailDisc,
    cabinLight,
    strobeLight,
    searchlight,
    spotLight,
  };
}

// =============================================================
//  3. CORDILLERA MONTAÑOSA PROCEDURAL (REEMPLAZA CONOS PIRAMIDALES)
// =============================================================
export function createMountainRange(tracker, opts = {}) {
  const { g, m } = makeTracker(tracker);
  const {
    innerRadius = 128,
    outerRadius = 340,
    radialSegs = 20,
    angularSegs = 120,
    baseY = -0.2,
    maxHeight = 68,
    snowStart = 0.54, // fracción de maxHeight donde empieza la nieve
    baseColor = 0x5c4b3c,
    rockColor = 0x3b312d,
    snowColor = 0xdad7de,
    seedOffset = 0,
  } = opts;

  const vertCount = (angularSegs + 1) * (radialSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices = [];

  const cBase = new THREE.Color(baseColor);
  const cRock = new THREE.Color(rockColor);
  const cSnow = new THREE.Color(snowColor);
  const tmpCol = new THREE.Color();

  let vIdx = 0;
  for (let a = 0; a <= angularSegs; a++) {
    const theta = (a / angularSegs) * Math.PI * 2;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);

    for (let r = 0; r <= radialSegs; r++) {
      const t = r / radialSegs; // 0 en innerRadius, 1 en outerRadius
      const rad = innerRadius + (outerRadius - innerRadius) * t;
      const wx = cos * rad;
      const wz = sin * rad;

      // Perfil de cordillera: sube suavemente desde el borde y cae en el extremo exterior
      const envelope = Math.sin(Math.pow(t, 0.78) * Math.PI);
      const ridge = ridgedFbm(wx * 0.014 + seedOffset, wz * 0.014 - seedOffset * 0.7, 4);
      const detail = valueNoise(wx * 0.045, wz * 0.045) * 0.25;
      const h = Math.max(0, (ridge * 0.92 + detail) * envelope * maxHeight);

      positions[vIdx * 3] = wx;
      positions[vIdx * 3 + 1] = baseY + h;
      positions[vIdx * 3 + 2] = wz;

      uvs[vIdx * 2] = (a / angularSegs) * 16;
      uvs[vIdx * 2 + 1] = t * 4;

      const hFrac = h / maxHeight;
      tmpCol.copy(cBase).lerp(cRock, Math.min(1, hFrac * 2.1));
      if (snowStart < 1.0 && hFrac > snowStart) {
        const sk = Math.min(1, (hFrac - snowStart) / (0.85 - snowStart));
        tmpCol.lerp(cSnow, sk * 0.92);
      }
      colors[vIdx * 3] = tmpCol.r;
      colors[vIdx * 3 + 1] = tmpCol.g;
      colors[vIdx * 3 + 2] = tmpCol.b;
      vIdx++;
    }
  }

  const stride = radialSegs + 1;
  for (let a = 0; a < angularSegs; a++) {
    for (let r = 0; r < radialSegs; r++) {
      const i0 = a * stride + r;
      const i1 = (a + 1) * stride + r;
      const i2 = i0 + 1;
      const i3 = i1 + 1;
      indices.push(i0, i2, i1);
      indices.push(i1, i2, i3);
    }
  }

  const geo = g(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = m(new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    metalness: 0.03,
    flatShading: false,
  }));

  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData.noCast = true;
  mesh.receiveShadow = false;
  return mesh;
}

// =============================================================
//  4. CIELO PROCEDURAL Y NUBES VOLUMÉTRICAS PARA EL TRÁILER
// =============================================================
export function createTrailerSkyDome(tracker, sunDir) {
  const { g, m } = makeTracker(tracker);
  const geo = g(new THREE.SphereGeometry(480, 36, 20));
  const mat = m(new THREE.ShaderMaterial({
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDir.clone().normalize() },
      uTop: { value: new THREE.Vector3(0.05, 0.07, 0.17) },
      uMid: { value: new THREE.Vector3(0.72, 0.34, 0.19) },
      uLow: { value: new THREE.Vector3(0.24, 0.15, 0.12) },
      uSunGlow: { value: new THREE.Vector3(1.0, 0.52, 0.22) },
      uCloudDark: { value: new THREE.Vector3(0.18, 0.14, 0.21) },
      uCloudLit: { value: new THREE.Vector3(0.95, 0.52, 0.30) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uLow;
      uniform vec3 uSunGlow;
      uniform vec3 uCloudDark;
      uniform vec3 uCloudLit;
      varying vec3 vDir;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.05; a *= 0.5; }
        return v;
      }
      void main() {
        vec3 d = normalize(vDir);
        float y = d.y;
        vec3 col = y > 0.0
          ? mix(uMid, uTop, pow(y, 0.52))
          : mix(uMid, uLow, min(1.0, -y * 5.0));

        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunGlow * pow(sunDot, 10.0) * 0.65;
        col += (uSunGlow * 1.4) * smoothstep(0.996, 0.9995, sunDot) * 1.4;

        if (y > 0.14) {
          vec2 starUv = d.xz / (y + 0.35) * 95.0;
          vec2 sid = floor(starUv);
          float h = hash(sid);
          if (h > 0.986) {
            float dist = length(fract(starUv) - 0.5);
            float twinkle = 0.65 + 0.35 * sin(uTime * 2.5 + h * 120.0);
            col += vec3(0.9, 0.95, 1.0) * smoothstep(0.22, 0.0, dist) * twinkle * smoothstep(0.14, 0.5, y);
          }
        }
        if (y > 0.02) {
          vec2 cuv = d.xz / (y + 0.18) * 1.35 + vec2(uTime * 0.012, uTime * 0.005);
          float c = fbm(cuv);
          float cloud = smoothstep(0.45, 0.78, c) * smoothstep(0.02, 0.22, y);
          vec3 cloudCol = mix(uCloudDark, uCloudLit, 0.35 + 0.65 * pow(sunDot, 2.0));
          col = mix(col, cloudCol, cloud * 0.76);
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
  }));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -1;
  return { mesh, mat };
}

export function createCloudCluster(tracker, count = 14) {
  const { t, m } = makeTracker(tracker);
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, S, S);
  for (let i = 0; i < 6; i++) {
    const cx = S * 0.5 + (Math.random() - 0.5) * 32;
    const cy = S * 0.5 + (Math.random() - 0.5) * 20;
    const r = 24 + Math.random() * 24;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    grad.addColorStop(0, 'rgba(255,215,185,0.45)');
    grad.addColorStop(0.5, 'rgba(215,145,110,0.22)');
    grad.addColorStop(1, 'rgba(180,100,80,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, S, S);
  }
  const tex = t(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;

  const spriteMat = m(new THREE.SpriteMaterial({
    map: tex,
    color: 0xf4a87e,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  }));

  const clusters = [];
  for (let i = 0; i < count; i++) {
    const grp = new THREE.Group();
    const puffs = 3 + (i % 3);
    for (let p = 0; p < puffs; p++) {
      const sp = new THREE.Sprite(spriteMat);
      sp.position.set((p - puffs * 0.5) * 7.5, (Math.random() - 0.5) * 2.2, (Math.random() - 0.5) * 5.0);
      const sx = 18 + Math.random() * 14;
      sp.scale.set(sx, sx * 0.42, 1);
      grp.add(sp);
    }
    grp.position.set((Math.random() - 0.5) * 260, -8 + Math.random() * 28, -210 + i * 28);
    clusters.push(grp);
  }
  return clusters;
}

// =============================================================
//  5. MISIL ANTIAÉREO DETALLADO + ESTELA DE FUEGO (TRÁILER)
// =============================================================
export function createMissileModel(tracker) {
  const { g, m } = makeTracker(tracker);
  const bodyMat = m(new THREE.MeshStandardMaterial({ color: 0xd4d2c8, roughness: 0.45, metalness: 0.35 }));
  const noseMat = m(new THREE.MeshStandardMaterial({ color: 0x35393d, roughness: 0.4, metalness: 0.5 }));
  const bandMat = m(new THREE.MeshBasicMaterial({ color: 0xff4422 }));
  const flameMat = m(new THREE.MeshBasicMaterial({ color: 0xffcc55 }));

  const grp = new THREE.Group();
  // Cuerpo cilíndrico orientado a lo largo de +Z (para lookAt)
  const body = new THREE.Mesh(g(new THREE.CylinderGeometry(0.11, 0.11, 1.45, 12).rotateX(Math.PI / 2)), bodyMat);
  const nose = new THREE.Mesh(g(new THREE.ConeGeometry(0.11, 0.42, 12).rotateX(Math.PI / 2)), noseMat);
  nose.position.z = 0.92;
  const band = new THREE.Mesh(g(new THREE.CylinderGeometry(0.114, 0.114, 0.12, 12).rotateX(Math.PI / 2)), bandMat);
  band.position.z = 0.45;
  grp.add(body, nose, band);

  // 4 aletas cruciformes traseras + 4 aletas delanteras
  const finGeo = g(new THREE.BoxGeometry(0.02, 0.38, 0.28));
  for (let i = 0; i < 4; i++) {
    const f = new THREE.Mesh(finGeo, noseMat);
    const ang = (i * Math.PI) / 2;
    f.rotation.z = ang;
    f.position.set(Math.sin(-ang) * 0.16, Math.cos(ang) * 0.16, -0.58);
    grp.add(f);
  }

  // Pluma de fuego del motor cohete
  const flame = new THREE.Mesh(g(new THREE.ConeGeometry(0.16, 1.15, 10).rotateX(-Math.PI / 2)), flameMat);
  flame.position.z = -1.25;
  const glow = new THREE.Sprite(m(new THREE.SpriteMaterial({
    map: getGlowTexture(),
    color: 0xff8822,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  })));
  glow.scale.setScalar(1.8);
  glow.position.z = -0.85;
  grp.add(flame, glow);

  return grp;
}

// =============================================================
//  6. AVIONETA DE APOYO Y CAZA SUPERSÓNICO (aircraft.js)
// =============================================================
export function createSupportPlaneModel(tracker, isJet = false, scale = 1) {
  const { g, m } = makeTracker(tracker);
  const bodyPBR = TX.paintedMetalPBR(isJet ? 0x5c646d : 0x5d664f);
  const bodyMat = m(new THREE.MeshStandardMaterial({
    color: isJet ? 0xc8cfd6 : 0xb5be9f,
    map: bodyPBR.map,
    normalMap: bodyPBR.normalMap,
    roughness: 0.58,
    metalness: isJet ? 0.55 : 0.32,
  }));
  const darkMat = m(new THREE.MeshStandardMaterial({ color: 0x262a2e, metalness: 0.65, roughness: 0.48 }));
  const canopyMat = m(new THREE.MeshStandardMaterial({ color: 0x203546, metalness: 0.85, roughness: 0.12 }));
  const trailMat = m(new THREE.MeshBasicMaterial({ color: 0xe8e4dc, transparent: true, opacity: 0.22, depthWrite: false }));

  const root = new THREE.Group();
  const prop = new THREE.Group();

  if (isJet) {
    // Fuselaje afilado supersónico (mira hacia +Z)
    const fuselage = new THREE.Mesh(g(new THREE.CylinderGeometry(0.32, 0.44, 5.4, 12).rotateX(Math.PI / 2)), bodyMat);
    const nose = new THREE.Mesh(g(new THREE.ConeGeometry(0.32, 1.5, 12).rotateX(Math.PI / 2)), darkMat);
    nose.position.z = 3.45;
    const canopy = new THREE.Mesh(g(new THREE.SphereGeometry(0.3, 12, 8).scale(0.95, 0.85, 2.5)), canopyMat);
    canopy.position.set(0, 0.28, 1.45);

    // Alas en flecha delta
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 1.2);
    wingShape.lineTo(3.8, -1.2);
    wingShape.lineTo(3.8, -1.9);
    wingShape.lineTo(0, -1.4);
    wingShape.lineTo(-3.8, -1.9);
    wingShape.lineTo(-3.8, -1.2);
    wingShape.closePath();
    const wingGeo = g(new THREE.ExtrudeGeometry(wingShape, { depth: 0.09, bevelEnabled: false }).rotateX(-Math.PI / 2));
    const wing = new THREE.Mesh(wingGeo, bodyMat);
    wing.position.set(0, -0.05, 0.1);

    // Doble deriva vertical inclinada
    for (const sx of [-0.42, 0.42]) {
      const fin = new THREE.Mesh(g(new RoundedBoxGeometry(0.08, 1.15, 1.1, 1, 0.02)), darkMat);
      fin.position.set(sx, 0.55, -2.1);
      fin.rotation.z = sx > 0 ? -0.25 : 0.25;
      fin.rotation.x = -0.3;
      root.add(fin);
    }

    // Postquemador encendido
    const abMat = m(new THREE.MeshBasicMaterial({ color: 0xff9a33 }));
    const ab = new THREE.Mesh(g(new THREE.ConeGeometry(0.24, 1.2, 10).rotateX(-Math.PI / 2)), abMat);
    ab.position.z = -3.2;

    root.add(fuselage, nose, canopy, wing, ab, prop);
  } else {
    // Avión de apoyo bimotor/hélice detallado (mira hacia +Z)
    const fuselage = new THREE.Mesh(g(new THREE.CylinderGeometry(0.42, 0.28, 4.6, 12).rotateX(Math.PI / 2)), bodyMat);
    const cowl = new THREE.Mesh(g(new THREE.CylinderGeometry(0.32, 0.42, 0.65, 12).rotateX(Math.PI / 2)), darkMat);
    cowl.position.z = 2.4;
    const canopy = new THREE.Mesh(g(new RoundedBoxGeometry(0.62, 0.48, 1.35, 2, 0.12)), canopyMat);
    canopy.position.set(0, 0.36, 0.6);

    const wing = new THREE.Mesh(g(new RoundedBoxGeometry(7.2, 0.12, 1.15, 1, 0.03)), bodyMat);
    wing.position.set(0, 0.18, 0.25);
    const tail = new THREE.Mesh(g(new RoundedBoxGeometry(2.5, 0.09, 0.62, 1, 0.02)), bodyMat);
    tail.position.set(0, 0.15, -1.95);
    const fin = new THREE.Mesh(g(new RoundedBoxGeometry(0.1, 0.95, 0.78, 1, 0.02)), darkMat);
    fin.position.set(0, 0.58, -1.88);
    fin.rotation.x = -0.22;

    // Hélice de 3 palas + cono central
    prop.position.set(0, 0, 2.78);
    const spinner = new THREE.Mesh(g(new THREE.ConeGeometry(0.16, 0.28, 10).rotateX(Math.PI / 2)), darkMat);
    prop.add(spinner);
    for (let i = 0; i < 3; i++) {
      const blade = new THREE.Mesh(g(new THREE.BoxGeometry(0.14, 0.92, 0.04)), darkMat);
      const bGrp = new THREE.Group();
      bGrp.rotation.z = (i * Math.PI * 2) / 3;
      blade.position.y = 0.48;
      bGrp.add(blade);
      prop.add(bGrp);
    }

    root.add(fuselage, cowl, canopy, wing, tail, fin, prop);
  }

  // Estelas de condensación en puntas de ala
  const trailGeo = g(new THREE.PlaneGeometry(0.18, 10.5).rotateX(-Math.PI / 2));
  for (const sx of [-3.4, 3.4]) {
    const tr = new THREE.Mesh(trailGeo, trailMat);
    tr.position.set(sx, 0.08, -6.2);
    root.add(tr);
  }

  root.scale.setScalar(scale);
  return { root, prop };
}
