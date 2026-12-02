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
  { x: 24, z: 52, rx: 14, rz: 12 },    // Mini Base Amiga (Oleadas 3-4)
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
  const col = w.addCollider(x, y, z, width, height, depth, 0, surface);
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

/** Casa regional con chimenea, aleros, porche, desconchones, contraventanas y luz tenue interior. */
function buildSteppeHouse(w, mats, { x, z, w: width = 9, d: depth = 7, wallMat, shutterMat, accessible = false, lit = false }) {
  const H = 3.1;
  const y0 = steppeHeightAt(x, z);

  if (accessible) {
    const hw = width / 2, hd = depth / 2;
    addWall(w, wallMat, x - hw, y0 + H / 2, z, 0.28, H, depth, 'concrete');
    addWall(w, wallMat, x + hw, y0 + H / 2, z, 0.28, H, depth, 'concrete');
    addWall(w, wallMat, x - hw * 0.6, y0 + H / 2, z + hd, width * 0.4, H, 0.28, 'concrete');
    addWall(w, wallMat, x + hw * 0.6, y0 + H / 2, z + hd, width * 0.4, H, 0.28, 'concrete');
    addWindowWall(w, wallMat, x, z - hd, width * 0.45, true, H, 1.0, 1.2, shutterMat, y0);
    addWall(w, wallMat, x - hw * 0.65, y0 + H / 2, z - hd, width * 0.3, H, 0.28, 'concrete');
    addWall(w, wallMat, x + hw * 0.65, y0 + H / 2, z - hd, width * 0.3, H, 0.28, 'concrete');
    const roof = w.box(w.root, width + 1.0, 0.24, depth + 1.0, mats.tinRoof, x, y0 + H + 0.14, z);
    roof.userData.surface = 'metal';
    w.solidMeshes.push(roof);
    addWall(w, mats.wood, x - 1.2, y0 + 0.42, z, 1.8, 0.84, 1.0, 'wood');
  } else {
    addWall(w, wallMat, x, y0 + H / 2, z, width, H, depth, 'concrete');
    // Aleros y tejado a dos aguas
    w.box(w.root, width + 1.0, 0.22, depth + 1.0, mats.tinRoof, x, y0 + H + 0.12, z).userData.noCast = true;
    w.box(w.root, width + 0.4, 0.8, depth * 0.55, mats.tinRoof, x, y0 + H + 0.56, z).userData.noCast = true;
    // Contraventanas y ventanas
    for (const sx of [-width * 0.26, width * 0.26]) {
      w.box(w.root, 0.9, 1.0, 0.08, lit ? mats.litWindow : mats.darkGlass, x + sx, y0 + 1.65, z + depth / 2 + 0.04);
      w.box(w.root, 0.28, 1.04, 0.1, shutterMat, x + sx - 0.55, y0 + 1.65, z + depth / 2 + 0.05);
      w.box(w.root, 0.28, 1.04, 0.1, shutterMat, x + sx + 0.55, y0 + 1.65, z + depth / 2 + 0.05);
    }
    w.box(w.root, 1.1, 2.1, 0.1, mats.metalDoor, x, y0 + 1.05, z + depth / 2 + 0.05);
  }

  // Chimenea, antena y desconchones de humedad en fachada
  w.box(w.root, 0.65, 1.4, 0.65, mats.sovietBrick, x + width * 0.28, y0 + H + 1.0, z - depth * 0.2);
  w.box(w.root, 0.08, 1.8, 0.08, mats.metalDoor, x - width * 0.3, y0 + H + 1.3, z);
  w.box(w.root, 1.1, 0.05, 0.05, mats.metalDoor, x - width * 0.3, y0 + H + 2.0, z);
  // Manchas de humedad en la base de la pared
  w.box(w.root, width * 0.98, 0.55, depth * 0.98, mats.moisture, x, y0 + 0.28, z).userData.noCast = true;
  // Porche delantero sencillo
  w.box(w.root, 3.2, 0.12, 1.8, mats.wood, x, y0 + 0.08, z + depth / 2 + 0.9).userData.noCast = true;
  w.box(w.root, 3.4, 0.12, 1.9, mats.tinRoof, x, y0 + 2.55, z + depth / 2 + 0.95).userData.noCast = true;
  for (const px of [-1.45, 1.45]) {
    w.box(w.root, 0.14, 2.5, 0.14, mats.darkWood, x + px, y0 + 1.25, z + depth / 2 + 1.75);
  }
}

function buildSovietVehicle(w, mats, x, z, ry, kind = 'van') {
  const y0 = steppeHeightAt(x, z);
  const g = w.group(x, y0, z, ry);
  const bodyColor = kind === 'van' ? mats.uazBlue : mats.olive;
  const len = kind === 'van' ? 4.2 : 3.6;
  const h = kind === 'van' ? 1.55 : 1.15;
  w.box(g, 1.9, 0.65, len, bodyColor, 0, 0.68, 0);
  w.box(g, 1.82, h - 0.65, kind === 'van' ? 3.5 : 2.0, bodyColor, 0, 0.68 + (h - 0.65) / 2 + 0.25, kind === 'van' ? -0.1 : -0.2);
  w.box(g, 1.72, 0.45, 0.1, mats.darkGlass, 0, 1.32, len * 0.36);
  for (const [wx, wz] of [[-0.9, -1.25], [0.9, -1.25], [-0.9, 1.25], [0.9, 1.25]]) {
    w.cyl(g, 0.36, 0.26, 8, mats.rubber, wx, 0.36, wz).rotation.z = Math.PI / 2;
  }
  w.addCollider(x, y0 + 0.9, z, 2.0, 1.8, len, ry, 'metal');
}

function buildYurt(w, mats, x, z) {
  const y0 = steppeHeightAt(x, z);
  const cyl = w.cyl(w.root, 3.2, 1.9, 12, mats.yurtFelt, x, y0 + 0.95, z);
  cyl.userData.surface = 'wood';
  w.solidMeshes.push(cyl);
  const cone = new THREE.Mesh(w.trackGeo(new THREE.ConeGeometry(3.4, 1.5, 12)), mats.yurtRoof);
  cone.position.set(x, y0 + 2.65, z);
  w.root.add(cone);
  w.box(w.root, 0.95, 1.65, 0.18, mats.darkWood, x, y0 + 0.85, z + 3.15);
  w.addCollider(x, y0 + 1.2, z, 6.2, 2.4, 6.2, 0, 'wood');
}

function buildWell(w, mats, x, z) {
  const y0 = steppeHeightAt(x, z);
  const base = w.cyl(w.root, 0.95, 1.0, 10, mats.stone, x, y0 + 0.5, z);
  w.solidMeshes.push(base);
  w.addCollider(x, y0 + 0.6, z, 1.9, 1.2, 1.9, 0, 'concrete');
  for (const sx of [-0.75, 0.75]) w.box(w.root, 0.14, 1.8, 0.14, mats.darkWood, x + sx, y0 + 1.4, z);
  w.box(w.root, 1.9, 0.2, 1.3, mats.tinRoof, x, y0 + 2.35, z);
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
  arenaSize: 180,
  ground: 'sand',
  noArenaWalls: true,
  noDeployDecals: true,
  wallColor: 0x8b6b4a,
  fogColor: 0x624938,
  fogDensity: 0.0055, // niebla suave para distinguir siluetas de la aldea desde el Tramo 1
  sunDir: [-0.72, 0.18, -0.67],
  lighting: {
    sunColor: 0xff864a,
    sunIntensity: 1.9,
    hemiSky: 0x7384a6,
    hemiGround: 0x36281c,
    hemiIntensity: 0.66,
    floodColor: 0xffaa66,
    floodIntensity: 20,
  },
  sky: {
    top: [0.05, 0.07, 0.16],
    mid: [0.68, 0.34, 0.20],
    low: [0.26, 0.18, 0.13],
    sunGlow: [1.0, 0.48, 0.22],
    cloudDark: [0.18, 0.14, 0.20],
    cloudLit: [0.90, 0.48, 0.28],
    starIntensity: 1.0,
    envTop: 0x1b2236,
    envMid: 0x9b5230,
    envLow: 0x2b2219,
    envIntensity: 0.68,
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
    base_perimeter: { x: 24, z: 34, heading: 0.1, label: 'Perímetro de la Base' },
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

        // Color base: hierba seca vs tierra ocre
        let r = 118 + micro * 24;
        let g = 104 + micro * 18;
        let b = 64 + micro * 12;

        // Zonas altas / pendientes -> grava y roca
        const rockK = smoothstep(0.18, 0.48, slope) * 0.8 + smoothstep(1.2, 3.0, h) * 0.35;
        if (rockK > 0.01) {
          const k = Math.min(1, rockK);
          r = r * (1 - k) + 112 * k;
          g = g * (1 - k) + 102 * k;
          b = b * (1 - k) + 90 * k;
        }

        // Canal seco y hondonadas bajas -> arena húmeda
        if (h < -0.35) {
          const k = Math.min(1, (-0.35 - h) / 0.9);
          r = r * (1 - k) + 84 * k;
          g = g * (1 - k) + 70 * k;
          b = b * (1 - k) + 52 * k;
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
          r = (106 + micro * 14) * rut;
          g = (88 + micro * 12) * rut;
          b = (62 + micro * 8) * rut;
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

    const floor = new THREE.Mesh(geo, terrainMat);
    floor.rotation.x = -Math.PI / 2;
    floor.userData.noCast = true;
    floor.userData.surface = 'sand';
    w.root.add(floor);
    w.solidMeshes.push(floor);

    // Charcos en el camino oeste-este
    const puddleMat = w.mat('sv-puddle', {
      color: 0x1e2226, alphaMap: TX.puddleAlphaTexture(), roughness: 0.1, metalness: 0.3,
      transparent: true, opacity: 0.78, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    });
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
      plaster: w.mat('sv-plaster', { color: 0xe6decc, map: cpbr.map, normalMap: cpbr.normalMap, roughnessMap: cpbr.roughnessMap, roughness: 0.92 }),
      pastelBlue: w.mat('sv-pblue', { color: 0xc2d1d6, map: cpbr.map, normalMap: cpbr.normalMap, roughness: 0.9 }),
      pastelOchre: w.mat('sv-pochre', { color: 0xdcc7a4, map: cpbr.map, normalMap: cpbr.normalMap, roughness: 0.9 }),
      sovietBrick: w.mat('sv-soviet', { color: 0x948678, map: cpbr.map, normalMap: cpbr.normalMap, roughness: 0.92 }),
      sovietTrim: w.mat('sv-strim', { color: 0x5c5750, map: cpbr.map, normalMap: cpbr.normalMap, roughness: 0.9 }),
      tinRoof: w.mat('sv-tin', { color: 0x626a70, map: mpbr.map, normalMap: mpbr.normalMap, metalness: 0.35, roughness: 0.72 }),
      shutterBlue: w.mat('sv-shblue', { color: 0x3b6e8c, map: wpbr.map, normalMap: wpbr.normalMap, roughness: 0.8 }),
      shutterGreen: w.mat('sv-shgreen', { color: 0x467355, map: wpbr.map, normalMap: wpbr.normalMap, roughness: 0.8 }),
      wood: w.mat('sv-wood', { color: 0x856042, map: wpbr.map, normalMap: wpbr.normalMap, roughness: 0.86 }),
      darkWood: w.mat('sv-dwood', { color: 0x563b27, map: wpbr.map, normalMap: wpbr.normalMap, roughness: 0.88 }),
      metalDoor: w.mat('sv-mdoor', { color: 0x3b444b, metalness: 0.5, roughness: 0.6 }),
      darkGlass: w.mat('sv-glass', { color: 0x1a2026, roughness: 0.25 }),
      litWindow: w.basicMat('sv-litwin', { color: 0xffc67a }),
      moisture: w.mat('sv-moist', { color: 0x685c4a, roughness: 0.98, transparent: true, opacity: 0.45 }),
      fabric: w.mat('sv-fabric', { color: 0x4f5a4a, roughness: 0.95 }),
      hay: w.mat('sv-hay', { color: 0xb5954b, roughness: 0.96 }),
      olive: w.mat('sv-olive', { color: 0x4d5638, roughness: 0.85 }),
      uazBlue: w.mat('sv-uaz', { color: 0x4e6b7a, roughness: 0.75 }),
      rubber: w.mat('sv-rubber', { color: 0x1c1c1a, roughness: 0.9 }),
      rust: w.mat('sv-rust', { color: 0x7a4228, roughness: 0.85 }),
      mosqueGold: w.mat('sv-mgold', { color: 0xd4a43a, metalness: 0.7, roughness: 0.32 }),
      yurtFelt: w.mat('sv-yurt', { color: 0xd9d2c0, roughness: 0.95 }),
      yurtRoof: w.mat('sv-yroof', { color: 0x9c8b70, roughness: 0.92 }),
      stone: w.mat('sv-stone', { color: 0x6f685d, map: cpbr.map, normalMap: cpbr.normalMap, roughness: 0.95 }),
      rubble: w.mat('sv-rubble', { color: 0x463d34, roughness: 0.96 }),
    };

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

    w.solidMeshes.push(w.box(w.root, 21.4, 0.25, 15.4, mats.tinRoof, hx, hy + H + 0.15, hz));
    w.box(w.root, 20.4, 0.8, 8.5, mats.tinRoof, hx, hy + H + 0.65, hz).userData.noCast = true;
    w.box(w.root, 0.7, 1.4, 0.7, mats.sovietBrick, hx - 6, hy + H + 1.1, hz - 3);
    w.solidMeshes.push(w.box(w.root, 5.8, 0.22, 7.0, mats.tinRoof, hx + 12.5, hy + 2.85, hz));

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
      const pt = new THREE.PointLight(0xff9c4a, 4.4, 12, 1.8);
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
    buildWell(w, mats, -28, 6);
    addWall(w, mats.stone, -31, steppeHeightAt(-31, 9) + 0.55, 9, 6.5, 1.1, 0.55, 'concrete');
    addWall(w, mats.stone, -23, steppeHeightAt(-23, 9) + 0.55, 9, 5.0, 1.1, 0.55, 'concrete');
    buildClothesline(w, mats, -26, 9.5, -0.2);
    buildSovietVehicle(w, mats, -29, -8, 0.45, 'van');

    // =========================================================
    //  3. ALDEA (TRAMO 3): CASAS, BLOQUES SOVIÉTICOS, MEZQUITA, PLAZA, SILO, GASOLINERA
    // =========================================================
    buildSteppeHouse(w, mats, { x: -18, z: -18, w: 9, d: 7, wallMat: mats.pastelBlue, shutterMat: mats.shutterBlue, accessible: true, lit: true });
    buildSteppeHouse(w, mats, { x: 16, z: -18, w: 9, d: 7, wallMat: mats.pastelOchre, shutterMat: mats.shutterGreen, accessible: true, lit: true });
    buildSteppeHouse(w, mats, { x: 34, z: 12, w: 8.5, d: 6.5, wallMat: mats.plaster, shutterMat: mats.shutterBlue, lit: true });
    buildSteppeHouse(w, mats, { x: -50, z: -14, w: 8, d: 6.5, wallMat: mats.pastelOchre, shutterMat: mats.shutterGreen });
    buildSteppeHouse(w, mats, { x: 14, z: 26, w: 8, d: 6.5, wallMat: mats.pastelBlue, shutterMat: mats.shutterBlue, lit: true });

    // Bloques soviéticos (3-4 plantas, con escaleras exteriores, antenas y depósitos)
    for (const [bx, bz, floors] of [[-16, -38, 3], [28, -38, 4]]) {
      const by = steppeHeightAt(bx, bz);
      const bh = floors * 3.1;
      addWall(w, mats.sovietBrick, bx, by + bh / 2, bz, 15, bh, 9, 'concrete');
      w.box(w.root, 15.5, 0.35, 9.5, mats.sovietTrim, bx, by + bh + 0.17, bz).userData.noCast = true;
      // Depósito de agua y antenas en azotea (visibles como silueta desde el Tramo 1)
      w.cyl(w.root, 1.1, 1.8, 10, mats.tinRoof, bx - 4, by + bh + 1.2, bz);
      w.box(w.root, 0.1, 3.2, 0.1, mats.metalDoor, bx + 4, by + bh + 1.8, bz);
      // Escalera exterior lateral
      for (let st = 0; st < floors; st++) {
        w.box(w.root, 1.2, 0.2, 2.2, mats.metalDoor, bx + 8.1, by + 1.6 + st * 3.1, bz);
      }
      for (let fl = 0; fl < floors; fl++) {
        for (const wx of [-5, -1.7, 1.7, 5]) {
          const litWin = (fl === 1 && wx === -1.7) || (fl === 2 && wx === 5);
          w.box(w.root, 1.3, 1.2, 0.1, litWin ? mats.litWindow : mats.darkGlass, bx + wx, by + 1.6 + fl * 3.1, bz + 4.53);
        }
      }
    }

    // Almacén (-24, 4)
    const wy = steppeHeightAt(-24, 4);
    addWall(w, mats.sovietTrim, -24, wy + 2.2, 4, 10, 4.4, 8, 'metal');
    w.box(w.root, 10.6, 0.3, 8.6, mats.tinRoof, -24, wy + 4.55, 4).userData.noCast = true;

    // Silo de grano (48, -18)
    const sy = steppeHeightAt(48, -18);
    const silo = w.cyl(w.root, 3.6, 12.0, 14, mats.tinRoof, 48, sy + 6.0, -18);
    silo.userData.surface = 'metal';
    w.solidMeshes.push(silo);
    w.addCollider(48, sy + 6.0, -18, 7.0, 12.0, 7.0, 0, 'metal');

    // Gasolinera (-54, -28)
    const gy = steppeHeightAt(-54, -28);
    addWall(w, mats.plaster, -54, gy + 1.7, -31, 7, 3.4, 4.5, 'concrete');
    w.box(w.root, 9.5, 0.3, 6.5, mats.tinRoof, -54, gy + 4.1, -24.5).userData.noCast = true;
    addWall(w, mats.rust, -57.5, gy + 2.0, -24.5, 0.35, 4.0, 0.35, 'metal');
    addWall(w, mats.rust, -50.5, gy + 2.0, -24.5, 0.35, 4.0, 0.35, 'metal');
    w.explosiveBarrel(-52.5, -24.5);
    w.explosiveBarrel(-55.5, -24.5);

    // Mezquita con cúpula dorada y minarete (18, 8)
    const my = steppeHeightAt(18, 8);
    addWall(w, mats.plaster, 18, my + 2.2, 8, 9, 4.4, 9, 'concrete');
    const dome = new THREE.Mesh(w.trackGeo(new THREE.SphereGeometry(2.8, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5)), mats.mosqueGold);
    dome.position.set(18, my + 4.4, 8);
    w.root.add(dome);
    addWall(w, mats.plaster, 22.8, my + 5.2, 12.2, 1.5, 10.4, 1.5, 'concrete');
    const spire = new THREE.Mesh(w.trackGeo(new THREE.ConeGeometry(1.1, 2.4, 8)), mats.mosqueGold);
    spire.position.set(22.8, my + 11.5, 12.2);
    w.root.add(spire);

    // Plaza central con monumento y farola cálida (0, -4)
    const py = steppeHeightAt(0, -4);
    addWall(w, mats.sovietTrim, 0, py + 0.6, -4, 3.6, 1.2, 3.6, 'concrete');
    addWall(w, mats.sovietTrim, 0, py + 2.4, -4, 1.2, 2.8, 1.2, 'concrete');
    w.box(w.root, 0.9, 1.6, 0.9, mats.rust, 0, py + 4.6, -4);
    w.streetLamp(-7, -7, 0xffaa44, 4.8);
    w.streetLamp(7, -1, 0xffaa44, 4.8);

    // Yurtas, vehículos y fogatas en la aldea (visibles desde lejos)
    buildYurt(w, mats, 52, 36);
    buildYurt(w, mats, -64, 48);
    buildSovietVehicle(w, mats, -48, -19, 0.3, 'van');
    buildSovietVehicle(w, mats, 4, 16, -0.8, 'jeep');
    buildSovietVehicle(w, mats, 40, -28, 1.2, 'van');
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

    // Puesto de defensa antiaérea (58, -58)
    w.sandbags(58, -54, 5, 0, 2);
    w.sandbags(54, -58, 5, Math.PI / 2, 2);
    w.sandbags(62, -58, 5, Math.PI / 2, 2);
    addWall(w, mats.olive, 58, 0.7, -58, 1.8, 1.4, 1.8, 'metal');
    const aaBarrels = w.group(58, 1.5, -58, 0.6);
    w.box(aaBarrels, 0.16, 0.16, 3.4, mats.tinRoof, -0.25, 0.4, 0.9).rotation.x = -0.55;
    w.box(aaBarrels, 0.16, 0.16, 3.4, mats.tinRoof, 0.25, 0.4, 0.9).rotation.x = -0.55;

    // =========================================================
    //  MINI BASE AMIGA (x = 24, z = 52) — Oleadas 2 (llegada), 3 y 4
    // =========================================================
    const bx = 24, bz = 52;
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
    // Nido de ametralladora fijo (20, 44.5)
    const mgPed = w.box(w.root, 0.5, 1.1, 0.5, mats.rust, bx - 4, by + 0.55, bz - 7.3);
    const mgGun = w.box(w.root, 0.16, 0.18, 1.35, mats.metalDoor, bx - 4, by + 1.25, bz - 7.6);
    mgPed.userData.surface = 'metal';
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
      const col = w.addCollider(dx, dy + 1.3, dz, 5.2, 2.6, 4.2, 0, 'concrete');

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

    // Restos del helicóptero ardiendo (-68, -56)
    const hwy = steppeHeightAt(-68, -56);
    const wreck = w.group(-68, hwy, -56, 0.55);
    w.box(wreck, 5.4, 1.6, 1.9, mats.rust, 0, 0.85, 0, 0.18).rotation.z = -0.22;
    w.box(wreck, 6.2, 0.08, 0.35, mats.tinRoof, 0.2, 1.7, 0, 0.6);
    w.fireBarrel(-67.5, -55.5);
    w.fireBarrel(-69.2, -57.0);

    // =========================================================
    //  5. INSTANCING: HIERBA, ARBUSTOS, ÁLAMOS/ABEDULES, ROCAS Y PROPS
    // =========================================================
    this._buildInstancedVegetationAndProps(w, mats);
    this._buildPowerLinesAndRailway(w, mats);

    // =========================================================
    //  6. HORIZONTE: ESTEPA EXTERIOR Y MONTAÑAS NEVADAS
    // =========================================================
    const outerGeo = w.trackGeo(new THREE.RingGeometry(89, 320, 48));
    const outerMat = w.trackMat(new THREE.MeshStandardMaterial({ color: 0x6b5a42, roughness: 0.97 }));
    const outer = new THREE.Mesh(outerGeo, outerMat);
    outer.rotation.x = -Math.PI / 2;
    outer.position.y = -0.04;
    outer.userData.noCast = true;
    w.root.add(outer);

    const mtnMat = w.trackMat(new THREE.MeshStandardMaterial({ color: 0x3b3538, roughness: 0.95 }));
    const snowMat = w.trackMat(new THREE.MeshStandardMaterial({ color: 0xdcdbe0, roughness: 0.85 }));
    for (let i = 0; i < 24; i++) {
      const ang = (i / 24) * Math.PI * 2;
      const dist = 165 + (i % 3) * 35;
      const mh = 28 + (i % 4) * 14;
      const mr = 32 + (i % 3) * 12;
      const cone = new THREE.Mesh(w.trackGeo(new THREE.ConeGeometry(mr, mh, 6)), mtnMat);
      cone.position.set(Math.cos(ang) * dist, mh * 0.45, Math.sin(ang) * dist);
      cone.rotation.y = i * 0.6;
      cone.userData.noCast = true;
      w.root.add(cone);
      const cap = new THREE.Mesh(w.trackGeo(new THREE.ConeGeometry(mr * 0.36, mh * 0.36, 6)), snowMat);
      cap.position.set(cone.position.x, mh * 0.78, cone.position.z);
      cap.rotation.y = cone.rotation.y;
      cap.userData.noCast = true;
      w.root.add(cap);
    }
  },

  _buildInstancedVegetationAndProps(w, mats) {
    const cfg = CONFIG.story.steppe;
    const q = w._lastPreset;
    const grassCount = q === CONFIG.render.presets.low ? cfg.grassLow
      : (q === CONFIG.render.presets.high || q === CONFIG.render.presets.ultra) ? cfg.grassHigh
        : cfg.grassMedium;

    // 1. Hierba animada por viento (shader)
    const bladeGeo = w.trackGeo(new THREE.PlaneGeometry(0.28, 0.55, 1, 2));
    bladeGeo.translate(0, 0.275, 0);
    const grassMat = w.trackMat(new THREE.MeshStandardMaterial({
      color: 0x8e7c4c, roughness: 0.95, side: THREE.DoubleSide,
    }));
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
      instGrass.setMatrixAt(placed++, dummy.matrix);
    }
    instGrass.count = placed;
    instGrass.instanceMatrix.needsUpdate = true;
    w.root.add(instGrass);

    // 2. Arbustos secos instanciados
    const bushN = Math.round((cfg.bushCount ?? 150) * (cfg.propDensity ?? 1));
    const bushGeo = w.trackGeo(new THREE.DodecahedronGeometry(0.55, 0));
    const bushMat = w.trackMat(new THREE.MeshStandardMaterial({ color: 0x6b603c, roughness: 0.95 }));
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

    // 3. Árboles (álamos altos y abedules blancos) instanciados
    const treeN = Math.round((cfg.treeCount ?? 48) * (cfg.propDensity ?? 1));
    const trunkGeo = w.trackGeo(new THREE.CylinderGeometry(0.14, 0.22, 4.6, 6));
    const crownGeo = w.trackGeo(new THREE.ConeGeometry(1.4, 4.2, 7));
    const trunkMat = w.trackMat(new THREE.MeshStandardMaterial({ color: 0xd8d2c5, roughness: 0.92 })); // abedul claro
    const crownMat = w.trackMat(new THREE.MeshStandardMaterial({ color: 0x5c6e3b, roughness: 0.9 }));
    const instTrunk = w.trackInst(new THREE.InstancedMesh(trunkGeo, trunkMat, treeN));
    const instCrown = w.trackInst(new THREE.InstancedMesh(crownGeo, crownMat, treeN));
    let tIdx = 0;
    for (let i = 0; i < treeN * 3 && tIdx < treeN; i++) {
      const tx = (Math.random() - 0.5) * 162;
      const tz = (Math.random() - 0.5) * 162;
      if (tx > -48 && tx < -19 && tz > 15 && tz < 33) continue;
      if (Math.abs(tz + 4) < 4.5 || Math.abs(tx + 2) < 4.5) continue;
      if (Math.abs(tx) < 25 && Math.abs(tz + 4) < 22) continue;
      const ty = steppeHeightAt(tx, tz);
      const s = 0.8 + Math.random() * 0.7;
      dummy.position.set(tx, ty + 2.3 * s, tz);
      dummy.rotation.set(0, Math.random() * Math.PI, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      instTrunk.setMatrixAt(tIdx, dummy.matrix);

      dummy.position.set(tx, ty + 4.8 * s, tz);
      dummy.scale.set(s * 0.95, s * 1.15, s * 0.95);
      dummy.updateMatrix();
      instCrown.setMatrixAt(tIdx, dummy.matrix);
      w.addCollider(tx, ty + 2.0, tz, 0.5 * s, 4.0, 0.5 * s, 0, 'wood');
      tIdx++;
    }
    instTrunk.count = instCrown.count = tIdx;
    instTrunk.instanceMatrix.needsUpdate = true;
    instCrown.instanceMatrix.needsUpdate = true;
    w.root.add(instTrunk, instCrown);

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
    const polePositions = [];
    for (let px = -78; px <= 78; px += 18) polePositions.push([px, -8.5]);
    const poles = w.trackInst(new THREE.InstancedMesh(poleGeo, mats.darkWood, polePositions.length));
    const dummy = new THREE.Object3D();
    polePositions.forEach(([px, pz], idx) => {
      dummy.position.set(px, steppeHeightAt(px, pz) + 3.25, pz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(idx, dummy.matrix);
    });
    w.root.add(poles);

    const sleeperGeo = w.trackGeo(new THREE.BoxGeometry(0.28, 0.12, 2.2));
    const sleeperCount = 90;
    const sleepers = w.trackInst(new THREE.InstancedMesh(sleeperGeo, mats.darkWood, sleeperCount));
    for (let i = 0; i < sleeperCount; i++) {
      const sx = -88 + i * 1.95;
      dummy.position.set(sx, steppeHeightAt(sx, -84) + 0.06, -84);
      dummy.updateMatrix();
      sleepers.setMatrixAt(i, dummy.matrix);
    }
    sleepers.userData.noCast = true;
    w.root.add(sleepers);

    w.box(w.root, 178, 0.1, 0.1, mats.tinRoof, 0, 0.16, -83.3).userData.noCast = true;
    w.box(w.root, 178, 0.1, 0.1, mats.tinRoof, 0, 0.16, -84.7).userData.noCast = true;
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
