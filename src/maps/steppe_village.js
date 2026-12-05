// =============================================================
//  Mapa de Historia: ALDEA EN LA ESTEPA KAZAJA (src/maps/steppe_village.js)
//  - Terreno con heightmap procedural (colinas, hondonadas, zanjas, canal seco),
//    textura mezclada por altura/pendiente (hierba seca, tierra, grava, barro con
//    rodadas) y normal map procedural.
//  - Tramo 1 ("La casa") con vistas directas a las siluetas, humo y luces de la
//    aldea, conectada por granjas, pozo, muros de piedra, árboles y vehículos.
//  - Arquitectura regional rica (chimeneas, aleros, porches, antenas, depósitos,
//    escaleras, grietas/humedad, materiales PBR con normalMap/roughnessMap).
//  - Vegetación instanciada (hierba animada, arbustos, álamos y abedules) y
//    props detallados configurables desde CONFIG.story.steppe.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import * as TX from '../textures.js';
import { createHelicopterModel, createMountainRange } from '../story/models.js';
import {
  buildGableRoof,
  buildDetailedSteppeHouse,
  buildLaCasaArchitecture,
  buildSovietBlock,
  buildDetailedMosque,
  buildPlazaMonument,
  buildDetailedGasStation,
  buildDetailedSilo,
  buildDetailedWell,
  buildDetailedYurt,
  buildDetailedAAGun,
  buildDetailedSovietVehicle,
} from '../story/cityModels.js';
import { SteppeLook, applyWear, applyTerrainDetail } from '../story/steppeLook.js';

// =============================================================
//  Heightmap determinista (O(1), sin asignaciones)
// =============================================================
function hash2(ix, iz) {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return (a * (1 - ux) + b * ux) * (1 - uz) + (c * (1 - ux) + d * ux) * uz;
}

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

const FLAT_PADS = [
  { x: -36, z: 24, rx: 16, rz: 12 },   // La casa (Tramo 1)
  { x: -27, z: 5, rx: 10, rz: 9 },     // Granja intermedia / pozo (Tramo 2)
  { x: 0, z: -4, rx: 38, rz: 24 },     // Aldea central, mezquita, plaza, casas
  { x: -16, z: -38, rx: 12, rz: 9 },   // Bloque soviético O
  { x: 28, z: -38, rx: 12, rz: 9 },    // Bloque soviético E
  { x: -54, z: -28, rx: 10, rz: 9 },   // Gasolinera
  { x: 48, z: -18, rx: 8, rz: 8 },     // Silo
  { x: -2, z: 42, rx: 20, rz: 9 },     // Trincheras sur (Tramo 4)
  { x: 48, z: -44, rx: 14, rz: 11 },   // Campamento
  { x: 58, z: -58, rx: 9, rz: 9 },     // Puesto AA
  { x: 52, z: 36, rx: 7, rz: 7 },      // Yurta E
  { x: -64, z: 48, rx: 7, rz: 7 },     // Yurta O
  { x: 92, z: 92, rx: 16, rz: 14 },    // Mini Base Amiga (SE lejano, Oleadas 3-4)
];

export function steppeHeightAt(x, z) {
  // Relieve base suave de estepa (colinas y hondonadas)
  const n1 = valueNoise(x * 0.025 + 3.1, z * 0.025 - 1.7) - 0.5;
  const n2 = valueNoise(x * 0.075 - 5.2, z * 0.075 + 4.3) - 0.5;
  let h = n1 * 3.8 + n2 * 1.1;

  // Colinas algo más marcadas hacia las afueras
  const edge = smoothstep(42, 85, Math.hypot(x, z));
  h += edge * (n1 + 0.35) * 2.2;

  // Canal seco al este (x ≈ 64, excepto en el puente z ≈ -4)
  const dCanal = Math.abs(x - 64);
  if (dCanal < 6.5) {
    const bridgeMask = smoothstep(3.2, 6.0, Math.abs(z + 4));
    h -= (1 - smoothstep(1.5, 6.5, dCanal)) * 1.45 * bridgeMask;
  }

  // Zanjas suaves junto a los caminos principales
  const dRoadWE = Math.abs(z + 4);
  if (dRoadWE > 2.6 && dRoadWE < 5.2) h -= (1 - Math.abs(dRoadWE - 3.9) / 1.3) * 0.35;
  if (dRoadWE <= 2.6) h *= 0.25;

  // Aplanar suavemente bajo casas, plazas y campamentos para que asienten sin flotar
  let flat = 0;
  for (const p of FLAT_PADS) {
    const r = Math.hypot((x - p.x) / p.rx, (z - p.z) / p.rz);
    if (r < 1.35) {
      const k = 1 - smoothstep(0.75, 1.35, r);
      if (k > flat) flat = k;
    }
  }
  return h * (1 - flat);
}

// =============================================================
//  Helpers de construcción
// =============================================================
function addWall(w, mat, x, y, z, width, height, depth, surface = 'concrete', targetGroup = null) {
  const mesh = w.box(targetGroup ?? w.root, width, height, depth, mat, x, y, z);
  mesh.userData.surface = surface;
  w.solidMeshes.push(mesh);
  // `y` es el CENTRO de la caja visual; addCollider espera la BASE.
  // (Antes se pasaba el centro y el colisionador quedaba subido media altura:
  //  agachado, el cuerpo pasaba por debajo de los muros.)
  const col = w.addCollider(x, y - height / 2, z, width, height, depth, 0, surface);
  return { mesh, col };
}

function addWindowWall(w, mat, x, z, len, alongX, wallH = 3.2, sillH = 1.0, winH = 1.25, shutterMat = null, baseY = 0) {
  const T = 0.28;
  const wx = alongX ? len : T;
  const wz = alongX ? T : len;
  addWall(w, mat, x, baseY + sillH / 2, z, wx, sillH, wz, 'wood');
  const lintelH = wallH - (sillH + winH);
  if (lintelH > 0.05) addWall(w, mat, x, baseY + sillH + winH + lintelH / 2, z, wx, lintelH, wz, 'wood');
  if (shutterMat) {
    const sw = alongX ? 0.35 : 0.08;
    const sd = alongX ? 0.08 : 0.35;
    const off = len / 2 - 0.15;
    w.box(w.root, sw, winH, sd, shutterMat, x + (alongX ? -off : 0.16), baseY + sillH + winH / 2, z + (alongX ? 0.16 : -off));
    w.box(w.root, sw, winH, sd, shutterMat, x + (alongX ? off : 0.16), baseY + sillH + winH / 2, z + (alongX ? 0.16 : off));
  }
}

function addDoorway(w, wallMat, doorMat, plankMat, id, x, z, alongX, width = 1.8, wallH = 3.2, baseY = 0) {
  const T = 0.28;
  const doorH = 2.3;
  const lintelH = wallH - doorH;
  addWall(w, wallMat, x, baseY + doorH + lintelH / 2, z, alongX ? width : T, lintelH, alongX ? T : width, 'wood');

  const pivot = new THREE.Group();
  pivot.position.set(x + (alongX ? -width / 2 : 0), baseY, z + (alongX ? 0 : -width / 2));
  w.root.add(pivot);

  const leaf = new THREE.Mesh(w.boxGeo(alongX ? width : 0.12, doorH, alongX ? 0.12 : width), doorMat);
  leaf.position.set(alongX ? width / 2 : 0, doorH / 2, alongX ? 0 : width / 2);
  leaf.userData.surface = 'wood';
  pivot.add(leaf);
  w.solidMeshes.push(leaf);

  const planks = new THREE.Group();
  const pLen = width * 0.92;
  for (const [py, rz] of [[0.85, 0.12], [1.45, -0.1]]) {
    const pm = new THREE.Mesh(w.boxGeo(alongX ? pLen : 0.16, 0.14, alongX ? 0.16 : pLen), plankMat);
    pm.position.set(alongX ? width / 2 : 0, py, alongX ? 0 : width / 2);
    pm.rotation.z = alongX ? rz : 0;
    pm.rotation.x = alongX ? 0 : rz;
    planks.add(pm);
  }
  planks.visible = false;
  pivot.add(planks);

  const colW = alongX ? width : 0.3;
  const colD = alongX ? 0.3 : width;
  const col = {
    minX: x - colW / 2, maxX: x + colW / 2,
    minY: 99, maxY: 100,
    minZ: z - colD / 2, maxZ: z + colD / 2,
    surface: 'wood',
  };
  w.colliders.push(col);

  const rec = {
    id, x, z, alongX, pivot, leaf, planks, col,
    state: 'open', hp: 0,
    setState(nextState, barricadeHp = 90) {
      this.state = nextState;
      if (nextState === 'open') {
        pivot.rotation.y = alongX ? -Math.PI * 0.46 : Math.PI * 0.46;
        planks.visible = false; leaf.visible = true; col.minY = 99; col.maxY = 100;
      } else if (nextState === 'closed') {
        pivot.rotation.y = 0;
        planks.visible = false; leaf.visible = true; col.minY = baseY; col.maxY = baseY + doorH;
      } else if (nextState === 'barricaded') {
        pivot.rotation.y = 0;
        planks.visible = true; leaf.visible = true; this.hp = barricadeHp; col.minY = baseY; col.maxY = baseY + doorH;
      } else if (nextState === 'broken') {
        planks.visible = false; leaf.visible = false; col.minY = 99; col.maxY = 100;
      }
    },
  };
  rec.setState('open');
  (w.storyDoors ??= []).push(rec);
  return rec;
}

/** Cartel pintado a mano, descolorido, con letras en cirílico. */
function signTexture(text, bg, fg) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 86;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 256, 86);
  g.fillStyle = 'rgba(255,255,255,0.18)';
  for (let i = 0; i < 60; i++) g.fillRect(Math.random() * 256, Math.random() * 86, 2 + Math.random() * 10, 1 + Math.random() * 3);
  g.fillStyle = fg; g.font = 'bold 44px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 128, 46);
  g.strokeStyle = fg; g.lineWidth = 3; g.strokeRect(6, 6, 244, 74);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Alfombra de lana con rombos (granate, añil, ocre). */
function rugTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 192;
  const g = c.getContext('2d');
  g.fillStyle = '#8e2a22'; g.fillRect(0, 0, 128, 192);
  g.fillStyle = '#1f3a6e'; g.fillRect(8, 8, 112, 176);
  g.fillStyle = '#8e2a22'; g.fillRect(16, 16, 96, 160);
  for (let i = 0; i < 4; i++) {
    const cy = 36 + i * 40;
    g.fillStyle = i % 2 ? '#e0a83a' : '#f1ece0';
    g.beginPath(); g.moveTo(64, cy - 16); g.lineTo(88, cy); g.lineTo(64, cy + 16); g.lineTo(40, cy); g.closePath(); g.fill();
    g.fillStyle = '#1f3a6e';
    g.beginPath(); g.moveTo(64, cy - 7); g.lineTo(74, cy); g.lineTo(64, cy + 7); g.lineTo(54, cy); g.closePath(); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildClothesline(w, mats, x, z, ry = 0) {
  const y0 = steppeHeightAt(x, z);
  const g = w.group(x, y0, z, ry);
  w.box(g, 0.1, 2.0, 0.1, mats.darkWood, -1.8, 1.0, 0);
  w.box(g, 0.1, 2.0, 0.1, mats.darkWood, 1.8, 1.0, 0);
  w.box(g, 3.6, 0.03, 0.03, mats.metalDoor, 0, 1.85, 0);
  for (const [cx, cw, mat] of [[-1.0, 0.55, mats.plaster], [-0.1, 0.45, mats.shutterBlue], [0.85, 0.6, mats.pastelOchre]]) {
    w.box(g, cw, 0.7, 0.05, mat, cx, 1.45, 0);
  }
}

export default {
  id: 'steppe_village',
  nombre: 'ALDEA EN LA ESTEPA',
  name: 'ALDEA EN LA ESTEPA',
  subtitulo: 'Kazajistán · Territorio Enemigo',
  subtitle: 'Kazajistán · Territorio Enemigo',
  descripcion: 'Aldea evacuada en la estepa kazaja con relieve, casas regionales, bloques soviéticos, mezquita, trincheras y campamentos.',
  accent: '#e08b4f',
  thumb: 'linear-gradient(160deg, #1b2236 0%, #9b5230 55%, #2b2219 100%)',
  unlockLevel: 1,
  arenaSize: 260,
  ground: 'sand',
  noArenaWalls: true,
  noDeployDecals: true,
  wallColor: 0x8b6b4a,
  fogColor: 0xc9a08a, // la sobrescribe CONFIG.story.look (calima con el color del horizonte)
  fogDensity: 0.0036, // niebla muy ligera para máxima visibilidad en la estepa
  sunDir: [-0.72, 0.22, -0.67],
  lighting: {
    sunColor: 0xffb070,   // sol bajo de hora dorada
    sunIntensity: 2.6,
    hemiSky: 0x9fb7e0,    // cielo azul
    hemiGround: 0x8a6a42, // rebote cálido de la arena
    hemiIntensity: 1.0,
    floodColor: 0xffaa66,
    floodIntensity: 24,
  },
  sky: {
    // Degradado azul profundo → naranja en el horizonte
    top: [0.10, 0.24, 0.55],
    mid: [0.98, 0.60, 0.32],
    low: [0.52, 0.40, 0.29],
    sunGlow: [1.0, 0.62, 0.30],
    cloudDark: [0.44, 0.38, 0.48],
    cloudLit: [1.0, 0.74, 0.50],
    starIntensity: 0.12,
    envTop: 0x3d64a8,
    envMid: 0xe8a066,
    envLow: 0x9a7650,
    envIntensity: 0.8,
  },
  ambience: { motes: 28, smoke: true, moteColor: 0xb89670 },

  medkitSpawn: { x: -41.0, y: 0.88, z: 25.5 },

  aaSites: [
    { id: 'aa_north_east', x: 58, z: -58, label: 'Batería Antiaérea Norte' },
  ],

  airstrikeTargets: {
    trench_south: { x: -2, z: 42, heading: 0.25, label: 'Trinchera Sur' },
    camp_east: { x: 48, z: -42, heading: -0.4, label: 'Campamento Este' },
    village_north: { x: 10, z: -26, heading: 0.1, label: 'Cruce Norte' },
    chase_road: { x: 4, z: -4, heading: 0, label: 'Carretera de la Aldea' },
    base_perimeter: { x: 92, z: 74, heading: 0.1, label: 'Perímetro de la Base' },
  },

  spawns: {
    player: { x: -40.2, z: 27.4, yaw: 0.4 },
    enemies: [
      { x: -60, z: 32, inX: 1, inZ: -0.2 },
      { x: -56, z: 6, inX: 1, inZ: 0.4 },
      { x: -18, z: 8, inX: -0.8, inZ: 0.6 },
      { x: -16, z: 40, inX: -0.8, inZ: -0.6 },
      { x: -34, z: 54, inX: 0, inZ: -1 },
    ],
    enemyMarkers: {
      houses: [{ x: -16, z: -18 }, { x: 14, z: -16 }, { x: 34, z: 12 }],
      trenches: [{ x: -8, z: 42 }, { x: 8, z: 42 }, { x: 32, z: 24 }],
      roads: [{ x: -48, z: -4 }, { x: 0, z: -48 }, { x: 52, z: -24 }],
    },
    bosses: [],
    slots: [],
    chests: [],
  },

  heightAt: steppeHeightAt,

  buildCustomGround(w) {
    const size = w.half * 2;
    const segs = CONFIG.story.steppe.terrainRes ?? 112;
    const geo = w.trackGeo(new THREE.PlaneGeometry(size, size, segs, segs));
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      // PlaneGeometry rotado -PI/2 en X convierte (vx, vy, 0) en (vx, 0, -vy)
      pos.setZ(i, steppeHeightAt(vx, -vy));
    }
    geo.computeVertexNormals();

    // Textura procedural mezclada por altura, pendiente y caminos con rodadas + normal map
    const texSize = CONFIG.story.steppe.texSize ?? 512;
    const cCol = document.createElement('canvas');
    cCol.width = cCol.height = texSize;
    const ctxCol = cCol.getContext('2d');
    const imgCol = ctxCol.createImageData(texSize, texSize);

    const cNorm = document.createElement('canvas');
    cNorm.width = cNorm.height = texSize;
    const ctxNorm = cNorm.getContext('2d');
    const imgNorm = ctxNorm.createImageData(texSize, texSize);

    const hBuf = new Float32Array(texSize * texSize);
    for (let py = 0; py < texSize; py++) {
      const wz = (py / texSize - 0.5) * size;
      for (let px = 0; px < texSize; px++) {
        const wx = (px / texSize - 0.5) * size;
        const h = steppeHeightAt(wx, wz);
        const hx = steppeHeightAt(wx + 0.6, wz);
        const hz = steppeHeightAt(wx, wz + 0.6);
        const slope = Math.hypot(hx - h, hz - h) / 0.6;
        const micro = valueNoise(wx * 0.7, wz * 0.7);
        hBuf[py * texSize + px] = h + micro * 0.25;

        // Color base: arena dorada y tierra ocre
        let r = 196 + micro * 22;
        let g = 158 + micro * 18;
        let b = 102 + micro * 14;
        const mix3 = (k, cr, cg, cb) => { r += (cr - r) * k; g += (cg - g) * k; b += (cb - b) * k; };
        const n1 = valueNoise(wx * 0.045 + 11, wz * 0.045 - 7);
        const n2 = valueNoise(wx * 0.11 - 31, wz * 0.11 + 17);
        const n3 = valueNoise(wx * 0.028 + 53, wz * 0.028 + 91);
        // Ocre más rojizo en manchas grandes
        mix3(smoothstep(0.35, 0.75, n3) * 0.45, 186, 128, 80);
        // Parches de hierba seca amarilla y, en las zonas más húmedas, verde estepa
        const grassK = smoothstep(0.42, 0.68, n1);
        mix3(grassK * 0.75, 168, 150, 76);
        mix3(grassK * smoothstep(0.55, 0.8, n2) * 0.7, 118, 132, 66);
        // Arcilla cuarteada color terracota (con grietas)
        const clayK = smoothstep(0.66, 0.8, n3) * (1 - grassK);
        if (clayK > 0.01) {
          const crack = Math.abs(valueNoise(wx * 1.4, wz * 1.4) - 0.5) < 0.035 || Math.abs(valueNoise(wx * 1.4 + 9, wz * 1.4 - 4) - 0.5) < 0.03;
          mix3(clayK * 0.8, 178, 104, 70);
          if (crack) mix3(clayK * 0.8, 92, 56, 40);
        }
        // Dunas bajas de arena fina en las zonas sin hierba
        mix3((1 - grassK) * smoothstep(0.55, 0.85, n2) * 0.4, 222, 186, 128);
        // Grava suelta
        if (hash2(px, py) > 0.94) mix3(0.5, 128, 112, 96);

        // Zonas altas / pendientes -> grava y roca
        const rockK = smoothstep(0.18, 0.48, slope) * 0.8 + smoothstep(1.2, 3.0, h) * 0.35;
        if (rockK > 0.01) {
          const k = Math.min(1, rockK);
          r = r * (1 - k) + 152 * k;
          g = g * (1 - k) + 120 * k;
          b = b * (1 - k) + 94 * k;
        }

        // Canal seco y hondonadas -> arena húmeda y costras de sal blanca en el fondo
        if (h < -0.35) {
          const k = Math.min(1, (-0.35 - h) / 0.9);
          r = r * (1 - k) + 140 * k;
          g = g * (1 - k) + 112 * k;
          b = b * (1 - k) + 84 * k;
          const salt = smoothstep(0.45, 0.62, valueNoise(wx * 0.35, wz * 0.35)) * smoothstep(-0.6, -1.1, h);
          mix3(salt * 0.85, 232, 228, 214);
        }

        // Caminos de tierra/barro con huellas de rodadas
        const onWE = Math.abs(wz + 4) < 2.7;
        const onNS = Math.abs(wx + 2) < 2.7;
        const onHouse = Math.abs(wx + 36) < 2.1 && wz > -4 && wz < 24;
        if (onWE || onNS || onHouse) {
          const dTrack = onWE ? Math.abs(Math.abs(wz + 4) - 0.9)
            : onNS ? Math.abs(Math.abs(wx + 2) - 0.9)
              : Math.abs(Math.abs(wx + 36) - 0.8);
          const rut = dTrack < 0.28 ? 0.78 : 1.0;
          r = (158 + micro * 16) * rut;
          g = (118 + micro * 12) * rut;
          b = (80 + micro * 8) * rut;
        }

        const idx = (py * texSize + px) * 4;
        imgCol.data[idx] = Math.min(255, Math.max(0, r));
        imgCol.data[idx + 1] = Math.min(255, Math.max(0, g));
        imgCol.data[idx + 2] = Math.min(255, Math.max(0, b));
        imgCol.data[idx + 3] = 255;
      }
    }
    ctxCol.putImageData(imgCol, 0, 0);

    // Normal map desde hBuf
    for (let py = 0; py < texSize; py++) {
      for (let px = 0; px < texSize; px++) {
        const l = hBuf[py * texSize + Math.max(0, px - 1)];
        const ri = hBuf[py * texSize + Math.min(texSize - 1, px + 1)];
        const u = hBuf[Math.max(0, py - 1) * texSize + px];
        const d = hBuf[Math.min(texSize - 1, py + 1) * texSize + px];
        const nx = (l - ri) * 1.4;
        const ny = (u - d) * 1.4;
        const nz = 1.0;
        const inv = 1 / Math.hypot(nx, ny, nz);
        const idx = (py * texSize + px) * 4;
        imgNorm.data[idx] = Math.round((nx * inv * 0.5 + 0.5) * 255);
        imgNorm.data[idx + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
        imgNorm.data[idx + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
        imgNorm.data[idx + 3] = 255;
      }
    }
    ctxNorm.putImageData(imgNorm, 0, 0);

    const colTex = w.trackTex(new THREE.CanvasTexture(cCol));
    colTex.colorSpace = THREE.SRGBColorSpace;
    const normTex = w.trackTex(new THREE.CanvasTexture(cNorm));

    const terrainMat = w.trackMat(new THREE.MeshStandardMaterial({
      map: colTex,
      normalMap: normTex,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.94,
      metalness: 0.04,
    }));
    // Detalle fino triplanar (grava, grietas y relieve); se activa según la calidad
    w._terrainDetail = applyTerrainDetail(w, terrainMat);

    const floor = new THREE.Mesh(geo, terrainMat);
    floor.rotation.x = -Math.PI / 2;
    floor.userData.noCast = true;
    floor.userData.surface = 'sand';
    w.root.add(floor);
    w.solidMeshes.push(floor);

    // Charcos en el camino oeste-este
    // Charcos que reflejan el cielo (mapa de entorno procedural)
    const puddleMat = w.mat('sv-puddle', {
      color: 0x41505c, alphaMap: TX.puddleAlphaTexture(), roughness: 0.04, metalness: 0.65,
      transparent: true, opacity: 0.82, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    });
    puddleMat.envMapIntensity = 1.6 * (CONFIG.story.look?.puddleReflect ?? 1);
    for (const [px, pz, s] of [[-28, -4.2, 3.2], [-10, -3.7, 2.8], [16, -4.1, 3.4]]) {
      const pm = new THREE.Mesh(w.trackGeo(new THREE.PlaneGeometry(s, s * 0.7)), puddleMat);
      pm.rotation.x = -Math.PI / 2;
      pm.position.set(px, steppeHeightAt(px, pz) + 0.03, pz);
      pm.userData.noCast = true;
      w.root.add(pm);
    }
  },

  build(w) {
    w.storyDoors = [];
    w.destructibleZones = [];
    w.breakableCovers = [];
    w._grassUniforms = [];

    const cpbr = TX.concretePBR(2, 1);
    const wpbr = TX.woodPBR();
    const mpbr = TX.paintedMetalPBR(0x565d63);

    const mats = {
      plaster: w.mat('sv-plaster', { color: 0xf1ece0, map: cpbr.map, normalMap: cpbr.normalMap, roughnessMap: cpbr.roughnessMap, roughness: 0.92 }),
      pastelBlue: w.mat('sv-pblue', { color: 0x9cc7e0, map: cpbr.map, normalMap: cpbr.normalMap, roughness: 0.9 }),
      pastelOchre: w.mat('sv-pochre', { color: 0xd9a441, map: cpbr.map, normalMap: cpbr.normalMap, roughness: 0.9 }),
      pastelPink: w.mat('sv-ppink', { color: 0xe8b9b0, map: cpbr.map, normalMap: cpbr.normalMap, roughness: 0.9 }),
      turquoise: w.mat('sv-turq', { color: 0x5fbcb0, map: cpbr.map, normalMap: cpbr.normalMap, roughness: 0.9 }),
      sovietBrick: w.mat('sv-soviet', { color: 0xb0654a, map: cpbr.map, normalMap: cpbr.normalMap, roughness: 0.92 }),
      sovietTrim: w.mat('sv-strim', { color: 0x8a7a68, map: cpbr.map, normalMap: cpbr.normalMap, roughness: 0.9 }),
      tinRoof: w.mat('sv-tin', { color: 0x7d6a5e, map: mpbr.map, normalMap: mpbr.normalMap, metalness: 0.35, roughness: 0.72 }),
      shutterBlue: w.mat('sv-shblue', { color: 0x2457a6, map: wpbr.map, normalMap: wpbr.normalMap, roughness: 0.8 }),
      shutterGreen: w.mat('sv-shgreen', { color: 0x1f9a94, map: wpbr.map, normalMap: wpbr.normalMap, roughness: 0.8 }),
      wood: w.mat('sv-wood', { color: 0x856042, map: wpbr.map, normalMap: wpbr.normalMap, roughness: 0.86 }),
      darkWood: w.mat('sv-dwood', { color: 0x563b27, map: wpbr.map, normalMap: wpbr.normalMap, roughness: 0.88 }),
      metalDoor: w.mat('sv-mdoor', { color: 0x3f6f8a, metalness: 0.5, roughness: 0.6 }),
      darkGlass: w.mat('sv-glass', { color: 0x1a2026, roughness: 0.25 }),
      litWindow: w.basicMat('sv-litwin', { color: 0xffb860 }),
      moisture: w.mat('sv-moist', { color: 0x685c4a, roughness: 0.98, transparent: true, opacity: 0.45 }),
      fabric: w.mat('sv-fabric', { color: 0x9c3a2e, roughness: 0.95 }),
      hay: w.mat('sv-hay', { color: 0xb5954b, roughness: 0.96 }),
      olive: w.mat('sv-olive', { color: 0x4d5638, roughness: 0.85 }),
      uazBlue: w.mat('sv-uaz', { color: 0x6f9aa8, roughness: 0.62, metalness: 0.25 }), // pintura descolorida
      rubber: w.mat('sv-rubber', { color: 0x1c1c1a, roughness: 0.9 }),
      rust: w.mat('sv-rust', { color: 0x8a4a26, roughness: 0.85 }),
      mosqueGold: w.mat('sv-mgold', { color: 0xd4a43a, metalness: 0.7, roughness: 0.32 }),
      yurtFelt: w.mat('sv-yurt', { color: 0xeee4cc, roughness: 0.95 }),
      yurtRoof: w.mat('sv-yroof', { color: 0x9c8b70, roughness: 0.92 }),
      stone: w.mat('sv-stone', { color: 0x9a8670, map: cpbr.map, normalMap: cpbr.normalMap, roughness: 0.95 }),
      rubble: w.mat('sv-rubble', { color: 0x463d34, roughness: 0.96 }),
    };
    // Desgaste: suciedad en la base, desconchones y óxido (CONFIG.story.look.facadeWear)
    for (const k of ['plaster', 'pastelBlue', 'pastelOchre', 'pastelPink', 'turquoise', 'sovietBrick', 'stone']) applyWear(mats[k], { grime: 1, chips: k === 'stone' ? 0.3 : 1 });
    for (const k of ['shutterBlue', 'shutterGreen', 'wood', 'darkWood']) applyWear(mats[k], { grime: 0.5, chips: 0.8, chipColor: 0x8a6a4a });
    for (const k of ['tinRoof', 'metalDoor', 'uazBlue', 'rust']) applyWear(mats[k], { grime: 0.6, chips: 0.4, chipColor: 0x6a5e56, rust: k === 'rust' ? 0.4 : 1 });

    // Puente sobre el canal seco (x = 64, z = -4)
    addWall(w, mats.darkWood, 64, 0.15, -4, 9.0, 0.25, 6.2, 'wood');

    // =========================================================
    //  1. TRAMO 1: "LA CASA" (x = -36, z = +24)
    // =========================================================
    const hx = -36, hz = 24, H = 3.2;
    const hy = steppeHeightAt(hx, hz);
    const fhFloor = w.box(w.root, 20.2, 0.08, 14.2, mats.wood, hx, hy + 0.04, hz);
    fhFloor.userData.noCast = true;
    w.solidMeshes.push(fhFloor);
    const shedFloor = w.box(w.root, 5.2, 0.08, 6.2, mats.sovietTrim, hx + 12.5, hy + 0.04, hz);
    shedFloor.userData.noCast = true;
    w.solidMeshes.push(shedFloor);

    // Tejado a dos aguas, vigas interiores, chimenea, antena, porche y faroles detallados
    buildLaCasaArchitecture(w, mats, hx, hy, hz, H);

    addWall(w, mats.plaster, hx - 10, hy + H / 2, hz - 4.5, 0.3, H, 5.0);
    addWindowWall(w, mats.plaster, hx - 10, hz, 4.0, false, H, 1.0, 1.25, mats.shutterBlue, hy);
    addWall(w, mats.plaster, hx - 10, hy + H / 2, hz + 4.5, 0.3, H, 5.0);

    addWall(w, mats.plaster, hx - 8.85, hy + H / 2, hz + 7, 2.3, H, 0.3);
    addWindowWall(w, mats.plaster, hx - 6.3, hz + 7, 2.8, true, H, 1.0, 1.25, mats.shutterBlue, hy);
    addDoorway(w, mats.plaster, mats.darkWood, mats.wood, 'door_front', hx - 4.0, hz + 7, true, 1.8, H, hy);
    addWall(w, mats.plaster, hx - 1.9, hy + H / 2, hz + 7, 2.4, H, 0.3);
    addWindowWall(w, mats.plaster, hx + 0.5, hz + 7, 2.4, true, H, 1.0, 1.25, mats.shutterBlue, hy);
    addWall(w, mats.plaster, hx + 3.2, hy + H / 2, hz + 7, 3.0, H, 0.3);
    addWindowWall(w, mats.plaster, hx + 6.1, hz + 7, 2.8, true, H, 1.0, 1.25, mats.shutterBlue, hy);
    addWall(w, mats.plaster, hx + 8.75, hy + H / 2, hz + 7, 2.5, H, 0.3);

    addWall(w, mats.plaster, hx - 7.5, hy + H / 2, hz - 7, 5.0, H, 0.3);
    addWindowWall(w, mats.plaster, hx - 3.5, hz - 7, 3.0, true, H, 1.0, 1.25, mats.shutterBlue, hy);
    addWall(w, mats.plaster, hx + 1.5, hy + H / 2, hz - 7, 7.0, H, 0.3);
    addDoorway(w, mats.plaster, mats.darkWood, mats.wood, 'door_back', hx + 6.0, hz - 7, true, 1.8, H, hy);
    addWall(w, mats.plaster, hx + 8.45, hy + H / 2, hz - 7, 3.1, H, 0.3);

    addWall(w, mats.plaster, hx + 10, hy + H / 2, hz - 4.5, 0.3, H, 5.0);
    addDoorway(w, mats.plaster, mats.darkWood, mats.wood, 'door_shed_in', hx + 10, hz - 1.0, false, 1.8, H, hy);
    addWall(w, mats.plaster, hx + 10, hy + H / 2, hz + 3.5, 0.3, H, 7.0);

    addWall(w, mats.plaster, hx + 2, hy + H / 2, hz - 5.5, 0.25, H, 3.0, 'wood');
    addWall(w, mats.plaster, hx + 2, hy + H / 2, hz + 0.5, 0.25, H, 5.0, 'wood');
    addWall(w, mats.plaster, hx + 2, hy + H / 2, hz + 6.0, 0.25, H, 2.0, 'wood');
    addWall(w, mats.plaster, hx + 6, hy + H / 2, hz + 1, 8.0, H, 0.25, 'wood');

    addWall(w, mats.darkWood, hx + 12.5, hy + 1.4, hz - 3, 5.0, 2.8, 0.24, 'wood');
    addWall(w, mats.darkWood, hx + 12.5, hy + 1.4, hz + 3, 5.0, 2.8, 0.24, 'wood');
    addWall(w, mats.darkWood, hx + 15, hy + 1.4, hz - 2.0, 0.24, 2.8, 2.0, 'wood');
    addDoorway(w, mats.darkWood, mats.wood, mats.wood, 'door_shed_out', hx + 15, hz, false, 1.8, 2.8, hy);
    addWall(w, mats.darkWood, hx + 15, hy + 1.4, hz + 2.0, 0.24, 2.8, 2.0, 'wood');

    addWall(w, mats.wood, hx - 5.0, hy + 0.42, hz + 1.5, 2.2, 0.84, 1.2, 'wood');
    addWall(w, mats.fabric, hx - 8.3, hy + 0.48, hz - 4.2, 2.6, 0.96, 1.0, 'wood');
    addWall(w, mats.darkWood, hx - 1.5, hy + 0.9, hz - 5.8, 2.2, 1.8, 0.6, 'wood');
    addWall(w, mats.wood, hx + 8.8, hy + 0.5, hz - 4.2, 1.2, 1.0, 3.8, 'wood');
    addWall(w, mats.fabric, hx + 7.6, hy + 0.42, hz + 4.8, 2.4, 0.84, 1.6, 'wood');
    w.crate(hx + 12.2, hy, hz - 1.9, 1.0, 0.2);

    for (const [lx, lz] of [[hx - 4.5, hz], [hx + 6, hz - 3], [hx + 6, hz + 4]]) {
      const pt = new THREE.PointLight(0xff9440, 4.4 * (CONFIG.story.look?.interiorWarmth ?? 1), 12, 1.8);
      pt.position.set(lx, hy + 2.5, lz);
      w.root.add(pt);
      w.towerLights.push(pt);
    }

    // Corral, ropa tendida, leña y pajar junto a La casa
    addWall(w, mats.darkWood, hx - 14, hy + 0.55, hz + 12, 10, 1.1, 0.2, 'wood');
    addWall(w, mats.darkWood, hx - 19, hy + 0.55, hz + 7, 0.2, 1.1, 10, 'wood');
    addWall(w, mats.darkWood, hx - 16, hy + 0.45, hz - 11, 1.6, 0.9, 0.8, 'wood');
    buildClothesline(w, mats, hx - 14, hz - 10, 0.3);
    for (const [bx, bz] of [[hx - 17, hz + 3], [hx + 19, hz - 4], [hx - 4, hz + 15]]) {
      addWall(w, mats.hay, bx, steppeHeightAt(bx, bz) + 0.65, bz, 2.2, 1.3, 1.2, 'wood');
    }

    // =========================================================
    //  2. ZONA INTERMEDIA (TRAMO 2): GRANJA, POZO, MUROS DE PIEDRA, VEHÍCULO
    // =========================================================
    buildDetailedWell(w, mats, steppeHeightAt, -28, 6);
    addWall(w, mats.stone, -31, steppeHeightAt(-31, 9) + 0.55, 9, 6.5, 1.1, 0.55, 'concrete');
    addWall(w, mats.stone, -23, steppeHeightAt(-23, 9) + 0.55, 9, 5.0, 1.1, 0.55, 'concrete');
    buildClothesline(w, mats, -26, 9.5, -0.2);
    buildDetailedSovietVehicle(w, mats, steppeHeightAt, -29, -8, 0.45, 'van');

    // =========================================================
    //  3. ALDEA (TRAMO 3): CASAS, BLOQUES SOVIÉTICOS, MEZQUITA, PLAZA, SILO, GASOLINERA
    // =========================================================
    buildDetailedSteppeHouse(w, mats, addWall, addWindowWall, steppeHeightAt, { x: -18, z: -18, w: 9, d: 7, wallMat: mats.pastelBlue, shutterMat: mats.shutterBlue, accessible: true, lit: true });
    buildDetailedSteppeHouse(w, mats, addWall, addWindowWall, steppeHeightAt, { x: 16, z: -18, w: 9, d: 7, wallMat: mats.pastelOchre, shutterMat: mats.shutterGreen, accessible: true, lit: true });
    buildDetailedSteppeHouse(w, mats, addWall, addWindowWall, steppeHeightAt, { x: 34, z: 12, w: 8.5, d: 6.5, wallMat: mats.plaster, shutterMat: mats.shutterBlue, lit: true });
    buildDetailedSteppeHouse(w, mats, addWall, addWindowWall, steppeHeightAt, { x: -50, z: -14, w: 8, d: 6.5, wallMat: mats.pastelPink, shutterMat: mats.shutterBlue });
    buildDetailedSteppeHouse(w, mats, addWall, addWindowWall, steppeHeightAt, { x: 14, z: 26, w: 8, d: 6.5, wallMat: mats.turquoise, shutterMat: mats.shutterBlue, lit: true });

    // Bloques soviéticos (3-4 plantas, balcones, escalera metálica, entrada y depósito)
    for (const [bx, bz, floors] of [[-16, -38, 3], [28, -38, 4]]) {
      buildSovietBlock(w, mats, addWall, steppeHeightAt, { x: bx, z: bz, floors });
    }

    // Almacén (-24, 4) con tejado a dos aguas y portones metálicos
    const wy = steppeHeightAt(-24, 4);
    addWall(w, mats.sovietTrim, -24, wy + 2.2, 4, 10, 4.4, 8, 'metal');
    buildGableRoof(w, mats.tinRoof, mats.sovietTrim, mats.metalDoor, {
      x: -24, baseY: wy + 4.4, z: 4, width: 10, depth: 8, peakH: 1.6, overhang: 0.5, ridgeAlongX: true,
    });
    w.box(w.root, 3.8, 3.2, 0.14, mats.metalDoor, -24, wy + 1.6, 8.04).userData.noCast = true;
    w.box(w.root, 4.2, 0.14, 0.18, mats.rust, -24, wy + 3.28, 8.08).userData.noCast = true;

    // Silo de grano (48, -18)
    buildDetailedSilo(w, mats, steppeHeightAt, 48, -18);

    // Gasolinera (-54, -28)
    buildDetailedGasStation(w, mats, addWall, steppeHeightAt, -54, -28);

    // Mezquita con pórtico, cúpula dorada y minarete (18, 8)
    buildDetailedMosque(w, mats, addWall, steppeHeightAt, 18, 8);

    // Plaza central con monumento, bancos y farolas cálidas (0, -4)
    buildPlazaMonument(w, mats, addWall, steppeHeightAt, 0, -4);
    w.streetLamp(-7, -7, 0xffaa44, 4.8);
    w.streetLamp(7, -1, 0xffaa44, 4.8);

    // Yurtas, vehículos y fogatas en la aldea
    buildDetailedYurt(w, mats, steppeHeightAt, 52, 36);
    buildDetailedYurt(w, mats, steppeHeightAt, -64, 48);
    buildDetailedSovietVehicle(w, mats, steppeHeightAt, -48, -19, 0.3, 'van');
    buildDetailedSovietVehicle(w, mats, steppeHeightAt, 4, 16, -0.8, 'jeep');
    buildDetailedSovietVehicle(w, mats, steppeHeightAt, 40, -28, 1.2, 'van');
    w.fireBarrel(-8, -12);
    w.fireBarrel(12, 2);

    // =========================================================
    //  4. POSICIONES ENEMIGAS: TRINCHERAS, CAMPAMENTO, PUESTO AA Y ZONAS DESTRUIBLES
    // =========================================================
    for (const [tx, tz, len, ry] of [
      [-14, 42, 7, 0], [-6, 40, 7, 0.3], [2, 42, 7, -0.3], [10, 40, 7, 0.2],
      [32, 22, 6, Math.PI / 2], [34, 29, 6, Math.PI / 2 - 0.3],
    ]) {
      w.sandbags(tx, tz, len, ry, 2);
    }
    addWall(w, mats.darkWood, -2, 1.1, 44.5, 4.2, 2.2, 0.3, 'wood');
    w.box(w.root, 4.6, 0.16, 3.2, mats.tinRoof, -2, 2.25, 43.2).userData.noCast = true;

    w.tent(44, -44, 0.2, 0x4d5638);
    w.tent(52, -40, -0.3, 0x56503a);
    w.truck(40, -48, 0.4);
    addWall(w, mats.rust, 54, 4.5, -48, 0.35, 9.0, 0.35, 'metal');

    // Puesto de defensa antiaérea bitubo (58, -58)
    w.sandbags(58, -54, 5, 0, 2);
    w.sandbags(54, -58, 5, Math.PI / 2, 2);
    w.sandbags(62, -58, 5, Math.PI / 2, 2);
    buildDetailedAAGun(w, mats, steppeHeightAt, 58, -58);

    // =========================================================
    //  MINI BASE AMIGA (x = 92, z = 92) — Oleadas 2 (llegada), 3 y 4
    // =========================================================
    const bx = 92, bz = 92;
    const by = steppeHeightAt(bx, bz);
    // Muros de sacos perimetrales (puerta norte abierta en bx = 24, z = 44)
    w.sandbags(bx - 6.5, bz - 8, 7, 0, 3);
    w.sandbags(bx + 6.5, bz - 8, 7, 0, 3);
    w.sandbags(bx, bz + 8, 20, 0, 3);
    w.sandbags(bx - 10, bz, 16, Math.PI / 2, 3);
    w.sandbags(bx + 10, bz, 16, Math.PI / 2, 3);
    // Torre de vigilancia, tiendas, cobertizo con camión, antena y alambradas
    w.watchtower(bx + 7.5, bz + 5.5);
    w.tent(bx - 6, bz + 2, 0.2, 0x4b573b);
    w.tent(bx + 5, bz + 3, -0.2, 0x4b573b);
    w.truck(bx + 4.5, bz - 3, 0.1);
    addWall(w, mats.rust, bx - 7.5, by + 4.5, bz + 6, 0.3, 9.0, 0.3, 'metal');
    for (let ax = -9; ax <= 9; ax += 3) {
      w.box(w.root, 0.08, 1.0, 0.08, mats.rust, bx + ax, by + 0.5, bz - 9.2);
    }
    // Depósito de munición (21, 52) y caja de botiquines (26, 52)
    addWall(w, mats.olive, bx - 3, by + 0.45, bz, 1.5, 0.9, 1.0, 'metal');
    addWall(w, mats.plaster, bx + 2, by + 0.4, bz, 1.1, 0.8, 0.8, 'wood');
    // Nido de ametralladora fijo con trípode, escudo blindado, cañón y caja de munición
    const mgPed = w.box(w.root, 0.45, 0.95, 0.45, mats.rust, bx - 4, by + 0.48, bz - 7.3);
    mgPed.userData.surface = 'metal';
    const mgGun = w.group(bx - 4, by + 1.25, bz - 7.3, 0);
    w.box(mgGun, 0.72, 0.45, 0.06, mats.olive, 0, 0.06, -0.22); // escudo
    w.box(mgGun, 0.16, 0.18, 0.55, mats.metalDoor, 0, 0.02, -0.1);
    w.cyl(mgGun, 0.032, 0.95, 8, mats.metalDoor, 0, 0.04, -0.78).rotation.x = Math.PI / 2;
    w.box(mgGun, 0.2, 0.18, 0.24, mats.olive, -0.22, -0.02, -0.05); // caja munición
    // Barricada/puerta principal de la base (cerrable/reforzable con E)
    const gateMesh = w.box(w.root, 5.2, 1.5, 0.4, mats.darkWood, bx, by + 0.75, bz - 8);
    gateMesh.visible = false;
    const gateCol = {
      minX: bx - 2.6, maxX: bx + 2.6,
      minY: 99, maxY: 100,
      minZ: bz - 8.25, maxZ: bz - 7.75,
      surface: 'wood',
    };
    w.colliders.push(gateCol);
    w.miniBase = {
      center: { x: bx, y: by, z: bz },
      gate: { x: bx, y: by, z: bz - 8 },
      ammoDepot: { x: bx - 3, y: by, z: bz },
      medkitCrate: { x: bx + 2, y: by, z: bz },
      mgNest: { x: bx - 4, y: by, z: bz - 7.3, gunMesh: mgGun },
      gateMesh,
      gateCol,
      gateClosed: false,
      setGate(closed) {
        this.gateClosed = closed;
        gateMesh.visible = closed;
        gateCol.minY = closed ? by : 99;
        gateCol.maxY = closed ? by + 1.5 : 100;
      },
      allyPositions: [
        { x: bx - 2, z: bz - 5.5 },
        { x: bx + 3, z: bz - 5.5 },
      ],
    };

    const addDestructibleOutpost = (id, name, dx, dz) => {
      const dy = steppeHeightAt(dx, dz);
      const intactGroup = new THREE.Group();
      const ruinedGroup = new THREE.Group();
      ruinedGroup.visible = false;
      w.root.add(intactGroup, ruinedGroup);

      w.box(intactGroup, 5.2, 2.6, 4.2, mats.plaster, dx, dy + 1.3, dz);
      w.box(intactGroup, 5.6, 0.22, 4.6, mats.tinRoof, dx, dy + 2.7, dz);
      w.box(ruinedGroup, 5.0, 0.75, 0.35, mats.rubble, dx, dy + 0.38, dz - 1.9);
      w.box(ruinedGroup, 0.35, 1.1, 3.8, mats.rubble, dx - 2.3, dy + 0.55, dz);
      w.box(ruinedGroup, 2.2, 0.4, 2.0, mats.rubble, dx + 0.8, dy + 0.2, dz + 0.5);
      const col = w.addCollider(dx, dy, dz, 5.2, 2.6, 4.2, 0, 'concrete'); // base en el suelo (dy)

      w.destructibleZones.push({
        id, name, x: dx, z: dz, intactGroup, ruinedGroup, col, damaged: false,
        damage() {
          if (this.damaged) return;
          this.damaged = true;
          this.intactGroup.visible = false;
          this.ruinedGroup.visible = true;
          this.col.maxY = dy + 0.8;
        },
      });
    };
    addDestructibleOutpost('outpost_south', 'Puesto Sur', -2, 42);
    addDestructibleOutpost('outpost_north', 'Depósito Norte', 10, -26);

    // Restos del helicóptero ardiendo (-68, -56) con fuselaje detallado
    const hwy = steppeHeightAt(-68, -56);
    const wreckRig = createHelicopterModel(w, { mode: 'wreck', crew: false });
    wreckRig.root.position.set(-68, hwy + 0.9, -56);
    wreckRig.root.rotation.set(0.14, 0.55, -0.22);
    wreckRig.root.userData.noMerge = true;
    w.root.add(wreckRig.root);
    w.addCollider(-68, hwy, -56, 4.4, 2.2, 7.0, 0.55, 'metal');
    w.fireBarrel(-67.5, -55.5);
    w.fireBarrel(-69.2, -57.0);

    // =========================================================
    //  5. INSTANCING: HIERBA, ARBUSTOS, ÁLAMOS/ABEDULES, ROCAS Y PROPS
    // =========================================================
    this._buildInstancedVegetationAndProps(w, mats);
    this._buildPowerLinesAndRailway(w, mats);

    // =========================================================
    //  6. HORIZONTE: ESTEPA EXTERIOR Y CORDILLERA NEVADA (SIN CONOS)
    // =========================================================
    const outerGeo = w.trackGeo(new THREE.RingGeometry(129, 380, 48));
    const outerMat = w.trackMat(new THREE.MeshStandardMaterial({ color: 0xb48e5e, roughness: 0.97 }));
    const outer = new THREE.Mesh(outerGeo, outerMat);
    outer.rotation.x = -Math.PI / 2;
    outer.position.y = -0.04;
    outer.userData.noCast = true;
    w.root.add(outer);

    const mountainRing = createMountainRange(w, {
      innerRadius: 135,
      outerRadius: 345,
      radialSegs: 20,
      angularSegs: 120,
      baseY: -0.5,
      maxHeight: 62,
      snowStart: 0.52,
      baseColor: 0x9a7458,  // laderas ocres; la calima las tiñe de azul-violeta a lo lejos
      rockColor: 0x6e5c70,
      snowColor: 0xdcdbe0,
      seedOffset: 7.5,
    });
    w.root.add(mountainRing);

    // =========================================================
    //  7. LOOK DE HORA DORADA Y VIDA (story/steppeLook.js, CONFIG.story.look)
    // =========================================================
    this._buildColorfulProps(w, mats);
    const probe = new THREE.Vector3();
    const onRoad = (x, z) => Math.abs(z + 4) < 3.2 || Math.abs(x + 2) < 3.2 || (Math.abs(x + 36) < 2.4 && z > -4 && z < 24);
    const chimneys = [[-18, -18, 9, 7], [16, -18, 9, 7], [34, 12, 8.5, 6.5], [-50, -14, 8, 6.5], [14, 26, 8, 6.5]]
      .map(([x, z, wd, d]) => new THREE.Vector3(x + wd * 0.28, steppeHeightAt(x, z) + 3.15 + 2.45, z - d * 0.18));
    chimneys.push(new THREE.Vector3(hx - 6, hy + H + 2.5, hz - 3));
    w.storyLook = new SteppeLook(w, steppeHeightAt, {
      chimneys,
      footpaths: [[-40, 17, -40, -2], [-30, -4, 20, -4], [-2, -20, -2, 30], [-34, 31, -20, 40]],
      avoid: (x, z) => {
        if (onRoad(x, z)) return true;
        if (x > -48 && x < -18 && z > 14 && z < 34) return true; // La casa y su corral
        probe.set(x, 0, z);
        const y = steppeHeightAt(x, z);
        return w.isSpaceBlocked(probe, 0.7, y + 0.05, y + 1.6);
      },
    });
  },

  /** Ropa tendida de colores, alfombras, bidones oxidados, carteles en cirílico y parabólicas. */
  _buildColorfulProps(w, mats) {
    const cloth = [0xc0392b, 0x2e86c1, 0xf1c40f, 0x16a085, 0xe67e22, 0x8e44ad, 0xf5f0e6].map((c, i) => w.mat('sv-cloth' + i, { color: c, roughness: 0.92, side: THREE.DoubleSide }));
    // Alfombras colgadas en balcones y vallas (patrón geométrico pintado en canvas)
    const rugTex = w.trackTex(rugTexture());
    const rugMat = w.mat('sv-rug', { map: rugTex, roughness: 0.95, side: THREE.DoubleSide });
    for (const [x, z, ry] of [[-14, 21.2, 0], [-22, 20.6, 0], [-46, 36.05, 0], [12, -21.6, Math.PI], [36.5, 15.3, 0]]) {
      const y = steppeHeightAt(x, z);
      const rug = w.box(w.root, 1.4, 2.0, 0.03, rugMat, x, y + 1.25, z);
      rug.rotation.y = ry;
      rug.userData.noCast = true;
    }
    // Tendederos extra con ropa de colores
    for (const [x, z, ry] of [[-12, -12, 0.2], [20, -12.5, -0.3], [30, 18, 1.2], [-46, -8, 0.6]]) {
      const y = steppeHeightAt(x, z);
      const g = w.group(x, y, z, ry);
      w.box(g, 0.08, 2.0, 0.08, mats.darkWood, -2, 1.0, 0);
      w.box(g, 0.08, 2.0, 0.08, mats.darkWood, 2, 1.0, 0);
      w.box(g, 4.0, 0.02, 0.02, mats.metalDoor, 0, 1.9, 0).userData.noCast = true;
      for (let i = 0; i < 5; i++) {
        const c = cloth[(((i + Math.round(x)) % cloth.length) + cloth.length) % cloth.length];
        w.box(g, 0.5 + (i % 2) * 0.2, 0.6 + (i % 3) * 0.15, 0.02, c, -1.6 + i * 0.8, 1.55 - (i % 3) * 0.07, 0);
      }
    }
    // Bidones oxidados con franjas de pintura vieja
    const barrelCols = [mats.rust, mats.shutterBlue, w.mat('sv-barrel-red', { color: 0xa63a22, roughness: 0.6, metalness: 0.4 }), mats.olive];
    for (const [x, z, n] of [[-20, -10, 3], [22, -11, 2], [-50, -24, 4], [44, -36, 3], [8, 18, 2], [-26, 0, 2]]) {
      for (let i = 0; i < n; i++) {
        const bx = x + (i % 2) * 0.75, bz = z + Math.floor(i / 2) * 0.75;
        const by = steppeHeightAt(bx, bz);
        const m = barrelCols[(i + n) % barrelCols.length];
        if (i === 3) w.cyl(w.root, 0.3, 0.9, 10, m, bx + 0.4, by + 0.3, bz + 0.6).rotation.z = Math.PI / 2;
        else w.cyl(w.root, 0.3, 0.9, 10, m, bx, by + 0.45, bz);
      }
    }
    // Carteles desgastados con texto cirílico
    const signs = [['МАГАЗИН', '#2457a6', '#f1ece0'], ['ХЛЕБ', '#d9a441', '#3a2a1a'], ['АПТЕКА', '#1f9a94', '#ffffff'], ['ПОЧТА', '#a63a22', '#f5e6c8'], ['ЧАЙХАНА', '#e8b9b0', '#5a2a20']];
    for (let i = 0; i < signs.length; i++) {
      const [txt, bg, fg] = signs[i];
      const [x, z, ry] = [[-6, -10.5, 0], [6, -10.5, 0], [-13, -13.4, 0], [21, -13.4, 0], [9, 3, -0.6]][i];
      const y = steppeHeightAt(x, z);
      const tex = w.trackTex(signTexture(txt, bg, fg));
      const sm = w.trackMat(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 }));
      applyWear(sm, { grime: 0, chips: 1, chipColor: 0x9a8a74 });
      const g = w.group(x, y, z, ry);
      w.box(g, 0.08, 2.6, 0.08, mats.rust, -0.9, 1.3, 0);
      w.box(g, 0.08, 2.6, 0.08, mats.rust, 0.9, 1.3, 0);
      const board = w.box(g, 2.1, 0.7, 0.05, sm, 0, 2.3, 0.05);
      board.rotation.z = (i % 2 ? 1 : -1) * 0.03;
    }
    // Antenas parabólicas en fachadas y tejados
    const dishMat = w.mat('sv-dish', { color: 0xe8e4da, roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide });
    const dishGeo = w.geo('sv-dish', () => new THREE.SphereGeometry(0.45, 14, 6, 0, Math.PI * 2, 0, 0.55));
    for (const [x, y, z, ry] of [[-18 + 3.2, 4.6, -18 + 3.6, 0.4], [16 - 3, 4.4, -18 + 3.6, -0.3], [34 + 3, 4.4, 12 + 3.3, 0.8], [-16 + 4, 7.5, -38 + 3.4, 0.2], [28 - 4, 10.5, -38 + 3.4, -0.5], [14 - 3, 4.3, 26 + 3.3, 0.6]]) {
      const by = steppeHeightAt(x, z);
      const dish = new THREE.Mesh(dishGeo, dishMat);
      dish.position.set(x, by + y, z);
      dish.rotation.set(-1.1, ry, 0);
      w.root.add(dish);
      w.cyl(w.root, 0.03, 0.6, 5, mats.metalDoor, x, by + y - 0.25, z - 0.1);
    }
  },

  _buildInstancedVegetationAndProps(w, mats) {
    const cfg = CONFIG.story.steppe;
    const q = w._lastPreset;
    const grassCount = Math.round((q === CONFIG.render.presets.low ? cfg.grassLow
      : (q === CONFIG.render.presets.high || q === CONFIG.render.presets.ultra) ? cfg.grassHigh
        : cfg.grassMedium) * (CONFIG.story.look?.vegetation ?? 1));

    // 1. Hierba animada por viento (shader)
    const bladeGeo = w.trackGeo(new THREE.PlaneGeometry(0.28, 0.55, 1, 2));
    bladeGeo.translate(0, 0.275, 0);
    const grassMat = w.trackMat(new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 0.95, side: THREE.DoubleSide,
    }));
    const grassCols = [0x948a54, 0x7f8a4e, 0x6f7a46, 0xa49058, 0x88905e, 0x9c8a4c].map((c) => new THREE.Color(c));
    const timeUniform = { value: 0 };
    w._grassUniforms.push(timeUniform);
    grassMat.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = timeUniform;
      shader.vertexShader = 'uniform float uWindTime;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float h = clamp(position.y / 0.55, 0.0, 1.0);
        vec4 wp = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float sway = sin(uWindTime * 2.1 + wp.x * 0.25 + wp.z * 0.18) * 0.16 * h * h;
        transformed.x += sway;
        transformed.z += sway * 0.4;`
      );
    };

    const instGrass = w.trackInst(new THREE.InstancedMesh(bladeGeo, grassMat, grassCount));
    instGrass.userData.noCast = true;
    const dummy = new THREE.Object3D();
    let placed = 0;
    for (let i = 0; i < grassCount * 2 && placed < grassCount; i++) {
      const gx = (Math.random() - 0.5) * 168;
      const gz = (Math.random() - 0.5) * 168;
      if (gx > -47 && gx < -20 && gz > 16 && gz < 32) continue;
      if (Math.abs(gz + 4) < 3.0 || Math.abs(gx + 2) < 3.0) continue;
      dummy.position.set(gx, steppeHeightAt(gx, gz), gz);
      dummy.rotation.set(0, Math.random() * Math.PI, 0);
      const s = 0.7 + Math.random() * 0.75;
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      instGrass.setColorAt(placed, grassCols[Math.floor(Math.random() * grassCols.length)]);
      instGrass.setMatrixAt(placed++, dummy.matrix);
    }
    instGrass.count = placed;
    instGrass.instanceMatrix.needsUpdate = true;
    w.root.add(instGrass);

    // 2. Arbustos secos instanciados
    const bushN = Math.round((cfg.bushCount ?? 150) * (cfg.propDensity ?? 1));
    const bushGeo = w.trackGeo(new THREE.DodecahedronGeometry(0.55, 0));
    const bushMat = w.trackMat(new THREE.MeshStandardMaterial({ color: 0x7d7a48, roughness: 0.95 }));
    const instBush = w.trackInst(new THREE.InstancedMesh(bushGeo, bushMat, bushN));
    let bIdx = 0;
    for (let i = 0; i < bushN * 2 && bIdx < bushN; i++) {
      const bx = (Math.random() - 0.5) * 164;
      const bz = (Math.random() - 0.5) * 164;
      if (bx > -47 && bx < -20 && bz > 16 && bz < 32) continue;
      if (Math.abs(bz + 4) < 3.4 || Math.abs(bx + 2) < 3.4) continue;
      const s = 0.6 + Math.random() * 0.9;
      dummy.position.set(bx, steppeHeightAt(bx, bz) + 0.25 * s, bz);
      dummy.rotation.set(0, Math.random() * Math.PI, 0);
      dummy.scale.set(s * 1.2, s * 0.75, s * 1.2);
      dummy.updateMatrix();
      instBush.setMatrixAt(bIdx++, dummy.matrix);
    }
    instBush.count = bIdx;
    instBush.instanceMatrix.needsUpdate = true;
    w.root.add(instBush);

    // 3. Árboles (abedules con copa orgánica multicapa) instanciados
    const treeN = Math.round((cfg.treeCount ?? 48) * (cfg.propDensity ?? 1));
    const trunkGeo = w.trackGeo(new THREE.CylinderGeometry(0.12, 0.22, 4.4, 7));
    const crownLowGeo = w.trackGeo(new THREE.DodecahedronGeometry(1.55, 1));
    const crownTopGeo = w.trackGeo(new THREE.DodecahedronGeometry(1.15, 1));
    const trunkMat = w.trackMat(new THREE.MeshStandardMaterial({ color: 0xd8d2c5, roughness: 0.92 })); // abedul claro
    const crownMat = w.trackMat(new THREE.MeshStandardMaterial({ color: 0x5c6e3b, roughness: 0.9 }));
    const crownTopMat = w.trackMat(new THREE.MeshStandardMaterial({ color: 0x6f8246, roughness: 0.88 }));
    const instTrunk = w.trackInst(new THREE.InstancedMesh(trunkGeo, trunkMat, treeN));
    const instCrown = w.trackInst(new THREE.InstancedMesh(crownLowGeo, crownMat, treeN));
    const instCrownTop = w.trackInst(new THREE.InstancedMesh(crownTopGeo, crownTopMat, treeN));
    let tIdx = 0;
    for (let i = 0; i < treeN * 3 && tIdx < treeN; i++) {
      const tx = (Math.random() - 0.5) * 162;
      const tz = (Math.random() - 0.5) * 162;
      if (tx > -48 && tx < -19 && tz > 15 && tz < 33) continue;
      if (Math.abs(tz + 4) < 4.5 || Math.abs(tx + 2) < 4.5) continue;
      if (Math.abs(tx) < 25 && Math.abs(tz + 4) < 22) continue;
      const ty = steppeHeightAt(tx, tz);
      const s = 0.8 + Math.random() * 0.7;
      const rot = Math.random() * Math.PI;
      dummy.position.set(tx, ty + 2.2 * s, tz);
      dummy.rotation.set(0, rot, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      instTrunk.setMatrixAt(tIdx, dummy.matrix);

      dummy.position.set(tx, ty + 4.3 * s, tz);
      dummy.scale.set(s * 1.05, s * 1.25, s * 0.98);
      dummy.updateMatrix();
      instCrown.setMatrixAt(tIdx, dummy.matrix);

      dummy.position.set(tx + 0.25 * s, ty + 5.7 * s, tz - 0.15 * s);
      dummy.scale.set(s * 0.9, s * 1.15, s * 0.9);
      dummy.updateMatrix();
      instCrownTop.setMatrixAt(tIdx, dummy.matrix);

      w.addCollider(tx, ty, tz, 0.5 * s, 4.0, 0.5 * s, 0, 'wood');
      tIdx++;
    }
    instTrunk.count = instCrown.count = instCrownTop.count = tIdx;
    instTrunk.instanceMatrix.needsUpdate = true;
    instCrown.instanceMatrix.needsUpdate = true;
    instCrownTop.instanceMatrix.needsUpdate = true;
    w.root.add(instTrunk, instCrown, instCrownTop);

    // 4. Rocas instanciadas + props de aldea (neumáticos, palés, bidones, cajas)
    const rockN = Math.round((cfg.rockCount ?? 95) * (cfg.propDensity ?? 1));
    const rockGeo = w.trackGeo(new THREE.DodecahedronGeometry(0.65, 0));
    const instRock = w.trackInst(new THREE.InstancedMesh(rockGeo, mats.stone, rockN));
    let rIdx = 0;
    for (let i = 0; i < rockN * 2 && rIdx < rockN; i++) {
      const rx = (Math.random() - 0.5) * 166;
      const rz = (Math.random() - 0.5) * 166;
      if (rx > -47 && rx < -20 && rz > 16 && rz < 32) continue;
      if (Math.abs(rz + 4) < 3.4 || Math.abs(rx + 2) < 3.4) continue;
      const s = 0.5 + Math.random() * 1.1;
      dummy.position.set(rx, steppeHeightAt(rx, rz) + 0.22 * s, rz);
      dummy.rotation.set(Math.random(), Math.random(), Math.random());
      dummy.scale.set(s * 1.2, s * 0.7, s);
      dummy.updateMatrix();
      instRock.setMatrixAt(rIdx++, dummy.matrix);
    }
    instRock.count = rIdx;
    instRock.instanceMatrix.needsUpdate = true;
    w.root.add(instRock);

    // Props sueltos en caminos y patios (palés, neumáticos, bidones, cajas)
    for (const [px, pz, kind] of [
      [-32, 10, 'tire'], [-25, -2, 'pallet'], [-14, -10, 'barrel'], [-6, 4, 'crate'],
      [8, -12, 'pallet'], [22, -2, 'tire'], [28, 16, 'barrel'], [-42, -12, 'crate'],
    ]) {
      const py = steppeHeightAt(px, pz);
      if (kind === 'tire') {
        w.cyl(w.root, 0.42, 0.25, 10, mats.rubber, px, py + 0.13, pz);
        w.cyl(w.root, 0.42, 0.25, 10, mats.rubber, px + 0.55, py + 0.13, pz + 0.2);
      } else if (kind === 'pallet') {
        w.box(w.root, 1.3, 0.16, 1.0, mats.wood, px, py + 0.08, pz);
      } else if (kind === 'barrel') {
        w.barrel(px, pz, 0x3b6e8c);
      } else {
        w.crate(px, py, pz, 0.9, 0.3);
      }
    }
  },

  _buildPowerLinesAndRailway(w, mats) {
    const poleGeo = w.trackGeo(new THREE.CylinderGeometry(0.11, 0.14, 6.5, 6));
    const armGeo = w.trackGeo(new THREE.BoxGeometry(0.12, 0.12, 1.9));
    const polePositions = [];
    for (let px = -78; px <= 78; px += 18) polePositions.push([px, -8.5]);
    const poles = w.trackInst(new THREE.InstancedMesh(poleGeo, mats.darkWood, polePositions.length));
    const arms = w.trackInst(new THREE.InstancedMesh(armGeo, mats.darkWood, polePositions.length));
    const dummy = new THREE.Object3D();
    polePositions.forEach(([px, pz], idx) => {
      const py = steppeHeightAt(px, pz);
      dummy.position.set(px, py + 3.25, pz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(px, py + 6.1, pz);
      dummy.updateMatrix();
      arms.setMatrixAt(idx, dummy.matrix);
    });
    w.root.add(poles, arms);

    // Cables eléctricos colgando en catenaria entre los postes
    const wireMat = w.lineMat('sv-wire', { color: 0x1a1c1e });
    for (const zOff of [-0.75, 0.75]) {
      const pts = [];
      for (let i = 0; i < polePositions.length - 1; i++) {
        const [x0, z0] = polePositions[i];
        const [x1, z1] = polePositions[i + 1];
        const y0 = steppeHeightAt(x0, z0) + 6.12;
        const y1 = steppeHeightAt(x1, z1) + 6.12;
        for (let s = 0; s <= 6; s++) {
          const t = s / 6;
          const sag = Math.sin(t * Math.PI) * 0.55;
          pts.push(new THREE.Vector3(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - sag, z0 + zOff));
        }
      }
      w.root.add(new THREE.Line(w.trackGeo(new THREE.BufferGeometry().setFromPoints(pts)), wireMat));
    }

    // Lecho de grava bajo las vías del tren (z = -84)
    w.box(w.root, 178, 0.14, 3.0, mats.stone, 0, 0.04, -84).userData.noCast = true;

    const sleeperGeo = w.trackGeo(new THREE.BoxGeometry(0.28, 0.12, 2.2));
    const sleeperCount = 90;
    const sleepers = w.trackInst(new THREE.InstancedMesh(sleeperGeo, mats.darkWood, sleeperCount));
    for (let i = 0; i < sleeperCount; i++) {
      const sx = -88 + i * 1.95;
      dummy.position.set(sx, steppeHeightAt(sx, -84) + 0.12, -84);
      dummy.updateMatrix();
      sleepers.setMatrixAt(i, dummy.matrix);
    }
    sleepers.userData.noCast = true;
    w.root.add(sleepers);

    w.box(w.root, 178, 0.12, 0.1, mats.tinRoof, 0, 0.22, -83.3).userData.noCast = true;
    w.box(w.root, 178, 0.12, 0.1, mats.tinRoof, 0, 0.22, -84.7).userData.noCast = true;
  },

  dispose(w) {
    w.storyDoors = [];
    w.destructibleZones = [];
    w.breakableCovers = [];
    w._grassUniforms = [];
    w.miniBase = null;
    w.releaseOwned();
  },
};
