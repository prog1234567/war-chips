// =============================================================
//  Mapa de Historia: ALDEA EN LA ESTEPA KAZAJA (src/maps/steppe_village.js)
//  Mapa grande (180x180) low-poly estilizado con:
//   - Tramo 1: "La casa" (Cap. 1) con interiores, puertas atrancables y cobertura
//   - Aldea regional (casas bajas, contraventanas azul/verde, patios, yurtas,
//     bloques soviéticos, almacén, silo, gasolinera, mezquita, plaza central)
//   - Estepa viva (hierba animada por shader con InstancedMesh, colinas,
//     caminos, postes eléctricos, vía de tren, canal seco, montañas nevadas)
//   - Posiciones enemigas (trincheras en zigzag, campamentos, antena, puesto AA)
//   - Zonas destruibles pre-construidas (intacto <-> ruinas sin fuga de memoria)
// =============================================================

import * as THREE from 'three';
import { CONFIG } from '../config.js';

function addWall(w, mat, x, y, z, width, height, depth, surface = 'concrete', targetGroup = null) {
  const mesh = w.box(targetGroup ?? w.root, width, height, depth, mat, x, y, z);
  mesh.userData.surface = surface;
  w.solidMeshes.push(mesh);
  const col = w.addCollider(x, y, z, width, height, depth, 0, surface);
  return { mesh, col };
}

function addWindowWall(w, mat, x, z, len, alongX, wallH = 3.2, sillH = 1.0, winH = 1.25, shutterMat = null) {
  const T = 0.28;
  const wx = alongX ? len : T;
  const wz = alongX ? T : len;
  addWall(w, mat, x, sillH / 2, z, wx, sillH, wz, 'wood');
  const lintelH = wallH - (sillH + winH);
  if (lintelH > 0.05) addWall(w, mat, x, sillH + winH + lintelH / 2, z, wx, lintelH, wz, 'wood');
  if (shutterMat) {
    const sw = alongX ? 0.35 : 0.08;
    const sd = alongX ? 0.08 : 0.35;
    const off = len / 2 - 0.15;
    w.box(w.root, sw, winH, sd, shutterMat, x + (alongX ? -off : 0.16), sillH + winH / 2, z + (alongX ? 0.16 : -off));
    w.box(w.root, sw, winH, sd, shutterMat, x + (alongX ? off : 0.16), sillH + winH / 2, z + (alongX ? 0.16 : off));
  }
}

function addDoorway(w, wallMat, doorMat, plankMat, id, x, z, alongX, width = 1.8, wallH = 3.2) {
  const T = 0.28;
  const doorH = 2.3;
  const lintelH = wallH - doorH;
  addWall(w, wallMat, x, doorH + lintelH / 2, z, alongX ? width : T, lintelH, alongX ? T : width, 'wood');

  const pivot = new THREE.Group();
  pivot.position.set(x + (alongX ? -width / 2 : 0), 0, z + (alongX ? 0 : -width / 2));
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
    state: 'open',
    hp: 0,
    setState(nextState, barricadeHp = 90) {
      this.state = nextState;
      if (nextState === 'open') {
        pivot.rotation.y = alongX ? -Math.PI * 0.46 : Math.PI * 0.46;
        planks.visible = false; leaf.visible = true; col.minY = 99; col.maxY = 100;
      } else if (nextState === 'closed') {
        pivot.rotation.y = 0;
        planks.visible = false; leaf.visible = true; col.minY = 0; col.maxY = doorH;
      } else if (nextState === 'barricaded') {
        pivot.rotation.y = 0;
        planks.visible = true; leaf.visible = true; this.hp = barricadeHp; col.minY = 0; col.maxY = doorH;
      } else if (nextState === 'broken') {
        planks.visible = false; leaf.visible = false; col.minY = 99; col.maxY = 100;
      }
    },
  };
  rec.setState('open');
  (w.storyDoors ??= []).push(rec);
  return rec;
}

/** Casa regional baja (accesible o cerrada) con contraventanas, tejado de chapa y patio opcional. */
function buildSteppeHouse(w, mats, { x, z, w: width = 9, d: depth = 7, wallMat, shutterMat, accessible = false }) {
  const H = 3.1;
  if (accessible) {
    // Casa accesible con 2 puertas y ventanas + mobiliario interior
    const hw = width / 2;
    const hd = depth / 2;
    addWall(w, wallMat, x - hw, H / 2, z, 0.28, H, depth, 'concrete');
    addWall(w, wallMat, x + hw, H / 2, z, 0.28, H, depth, 'concrete');
    addWall(w, wallMat, x - hw * 0.55, H / 2, z + hd, width * 0.45, H, 0.28, 'concrete');
    addWall(w, wallMat, x + hw * 0.55, H / 2, z + hd, width * 0.45, H, 0.28, 'concrete');
    addWindowWall(w, wallMat, x, z - hd, width * 0.45, true, H, 1.0, 1.2, shutterMat);
    addWall(w, wallMat, x - hw * 0.65, H / 2, z - hd, width * 0.3, H, 0.28, 'concrete');
    addWall(w, wallMat, x + hw * 0.65, H / 2, z - hd, width * 0.3, H, 0.28, 'concrete');
    const roof = w.box(w.root, width + 0.6, 0.24, depth + 0.6, mats.tinRoof, x, H + 0.14, z);
    roof.userData.surface = 'metal';
    w.solidMeshes.push(roof);
    // Mesa interior de cobertura
    addWall(w, mats.wood, x - 1.2, 0.42, z, 1.8, 0.84, 1.0, 'wood');
  } else {
    addWall(w, wallMat, x, H / 2, z, width, H, depth, 'concrete');
    const roof = w.box(w.root, width + 0.5, 0.25, depth + 0.5, mats.tinRoof, x, H + 0.14, z);
    roof.userData.noCast = true;
    const peak = w.box(w.root, width + 0.2, 0.75, depth * 0.55, mats.tinRoof, x, H + 0.58, z);
    peak.userData.noCast = true;
    // Contraventanas decorativas en fachada
    for (const sx of [-width * 0.26, width * 0.26]) {
      w.box(w.root, 0.9, 1.0, 0.08, mats.darkGlass, x + sx, 1.65, z + depth / 2 + 0.03);
      w.box(w.root, 0.28, 1.04, 0.1, shutterMat, x + sx - 0.55, 1.65, z + depth / 2 + 0.04);
      w.box(w.root, 0.28, 1.04, 0.1, shutterMat, x + sx + 0.55, 1.65, z + depth / 2 + 0.04);
    }
    w.box(w.root, 1.1, 2.1, 0.1, mats.metalDoor, x, 1.05, z + depth / 2 + 0.04);
  }
}

/** Vehículo soviético sencillo hecho con cajas (furgoneta UAZ o todoterreno). */
function buildSovietVehicle(w, mats, x, z, ry, kind = 'van') {
  const g = w.group(x, 0, z, ry);
  const bodyColor = kind === 'van' ? mats.uazBlue : mats.olive;
  const len = kind === 'van' ? 4.2 : 3.6;
  const h = kind === 'van' ? 1.55 : 1.15;
  w.box(g, 1.9, 0.65, len, bodyColor, 0, 0.68, 0);
  w.box(g, 1.82, h - 0.65, kind === 'van' ? 3.5 : 2.0, bodyColor, 0, 0.68 + (h - 0.65) / 2 + 0.25, kind === 'van' ? -0.1 : -0.2);
  w.box(g, 1.72, 0.45, 0.1, mats.darkGlass, 0, 1.32, len * 0.36);
  for (const [wx, wz] of [[-0.9, -1.25], [0.9, -1.25], [-0.9, 1.25], [0.9, 1.25]]) {
    w.cyl(g, 0.36, 0.26, 8, mats.rubber, wx, 0.36, wz).rotation.z = Math.PI / 2;
  }
  w.addCollider(x, 0.9, z, 2.0, 1.8, len, ry, 'metal');
}

/** Yurta tradicional en las afueras. */
function buildYurt(w, mats, x, z) {
  const cyl = w.cyl(w.root, 3.2, 1.9, 12, mats.yurtFelt, x, 0.95, z);
  cyl.userData.surface = 'wood';
  w.solidMeshes.push(cyl);
  const cone = new THREE.Mesh(w.trackGeo(new THREE.ConeGeometry(3.4, 1.5, 12)), mats.yurtRoof);
  cone.position.set(x, 2.65, z);
  w.root.add(cone);
  w.box(w.root, 0.95, 1.65, 0.18, mats.darkWood, x, 0.85, z + 3.15);
  w.addCollider(x, 1.2, z, 6.2, 2.4, 6.2, 0, 'wood');
}

export default {
  id: 'steppe_village',
  nombre: 'ALDEA EN LA ESTEPA',
  name: 'ALDEA EN LA ESTEPA',
  subtitulo: 'Kazajistán · Territorio Enemigo',
  subtitle: 'Kazajistán · Territorio Enemigo',
  descripcion: 'Aldea evacuada en la estepa kazaja: la casa aislada, viviendas regionales, bloques soviéticos, mezquita, trincheras y campamentos.',
  accent: '#e08b4f',
  thumb: 'linear-gradient(160deg, #1b2236 0%, #9b5230 55%, #2b2219 100%)',
  unlockLevel: 1,
  arenaSize: 180, // -90..+90 m jugables
  ground: 'sand',
  noArenaWalls: true,
  noDeployDecals: true,
  wallColor: 0x8b6b4a,
  fogColor: 0x624938,
  fogDensity: 0.011,
  sunDir: [-0.72, 0.16, -0.67],
  lighting: {
    sunColor: 0xff8248,
    sunIntensity: 1.75,
    hemiSky: 0x6b7b99,
    hemiGround: 0x33251a,
    hemiIntensity: 0.62,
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
    envIntensity: 0.65,
  },
  ambience: { motes: 20, smoke: true, moteColor: 0xa88a68 },

  // Botiquín inicial en la mesa del salón de "La casa" (tramo 1)
  medkitSpawn: { x: -41.0, y: 0.88, z: 25.5 },

  // Puesto de defensa antiaérea (decoración + marcador para futuros capítulos)
  aaSites: [
    { id: 'aa_north_east', x: 58, z: -58, label: 'Batería Antiaérea Norte' },
  ],

  // Puntos predefinidos de bombardeo guiado (se pueden lanzar por id desde los capítulos)
  airstrikeTargets: {
    trench_south: { x: -2, z: 42, heading: 0.25, label: 'Trinchera Sur' },
    camp_east: { x: 48, z: -42, heading: -0.4, label: 'Campamento Este' },
    village_north: { x: 10, z: -26, heading: 0.1, label: 'Cruce Norte' },
  },

  spawns: {
    // Jugador despierta dentro de "La casa" (x: -36, z: +24)
    player: { x: -40.2, z: 27.4, yaw: 0.4 },
    // Puntos de aparición para el Capítulo 1 (alrededor de La casa, desde caminos y trincheras)
    enemies: [
      { x: -60, z: 32, inX: 1, inZ: -0.2 },
      { x: -56, z: 6, inX: 1, inZ: 0.4 },
      { x: -18, z: 8, inX: -0.8, inZ: 0.6 },
      { x: -16, z: 40, inX: -0.8, inZ: -0.6 },
      { x: -34, z: 54, inX: 0, inZ: -1 },
    ],
    // Marcadores por zona para capítulos futuros
    enemyMarkers: {
      houses: [
        { x: -16, z: -18 }, { x: 14, z: -16 }, { x: 34, z: 12 },
      ],
      trenches: [
        { x: -8, z: 42 }, { x: 8, z: 42 }, { x: 32, z: 24 },
      ],
      roads: [
        { x: -48, z: -4 }, { x: 0, z: -48 }, { x: 52, z: -24 },
      ],
    },
    bosses: [],
    slots: [],
    chests: [],
  },

  build(w) {
    w.storyDoors = [];
    w.destructibleZones = [];
    w.breakableCovers = [];
    w._grassUniforms = [];

    const mats = {
      plaster: w.mat('sv-plaster', { color: 0xe2dac8, roughness: 0.92 }),
      pastelBlue: w.mat('sv-pblue', { color: 0xc2d1d6, roughness: 0.9 }),
      pastelOchre: w.mat('sv-pochre', { color: 0xdcc7a4, roughness: 0.9 }),
      sovietBrick: w.mat('sv-soviet', { color: 0x8f8274, roughness: 0.92 }),
      sovietTrim: w.mat('sv-strim', { color: 0x5c5750, roughness: 0.9 }),
      tinRoof: w.mat('sv-tin', { color: 0x565d63, metalness: 0.35, roughness: 0.72 }),
      shutterBlue: w.mat('sv-shblue', { color: 0x3b6e8c, roughness: 0.8 }),
      shutterGreen: w.mat('sv-shgreen', { color: 0x467355, roughness: 0.8 }),
      wood: w.mat('sv-wood', { color: 0x735238, roughness: 0.86 }),
      darkWood: w.mat('sv-dwood', { color: 0x4a3322, roughness: 0.88 }),
      metalDoor: w.mat('sv-mdoor', { color: 0x3b444b, metalness: 0.5, roughness: 0.6 }),
      darkGlass: w.mat('sv-glass', { color: 0x1a2026, roughness: 0.3 }),
      fabric: w.mat('sv-fabric', { color: 0x4f5a4a, roughness: 0.95 }),
      hay: w.mat('sv-hay', { color: 0xb5954b, roughness: 0.96 }),
      sandbag: w.mat('sv-sandbag', { color: 0x8c7b5a, roughness: 0.95 }),
      olive: w.mat('sv-olive', { color: 0x4d5638, roughness: 0.85 }),
      uazBlue: w.mat('sv-uaz', { color: 0x4e6b7a, roughness: 0.75 }),
      rubber: w.mat('sv-rubber', { color: 0x1c1c1a, roughness: 0.9 }),
      rust: w.mat('sv-rust', { color: 0x7a4228, roughness: 0.85 }),
      mosqueGold: w.mat('sv-mgold', { color: 0xc99c38, metalness: 0.65, roughness: 0.35 }),
      yurtFelt: w.mat('sv-yurt', { color: 0xd9d2c0, roughness: 0.95 }),
      yurtRoof: w.mat('sv-yroof', { color: 0x9c8b70, roughness: 0.92 }),
      road: w.mat('sv-road', { color: 0x6e5b43, roughness: 0.98 }),
      dryBed: w.mat('sv-drybed', { color: 0x524535, roughness: 0.98 }),
      rubble: w.mat('sv-rubble', { color: 0x463d34, roughness: 0.96 }),
    };

    // =========================================================
    //  1. CAMINOS DE TIERRA Y CANAL SECO
    // =========================================================
    const roadMat = mats.road;
    const addRoad = (rx, rz, rw, rd, ry = 0) => {
      const m = w.box(w.root, rw, 0.04, rd, roadMat, rx, 0.02, rz, ry);
      m.userData.noCast = true;
    };
    addRoad(0, -4, 160, 5.5);     // carretera principal Oeste-Este
    addRoad(-2, 0, 5.5, 160);     // carretera Norte-Sur
    addRoad(-36, 12, 4.2, 24);    // desvío hacia La casa

    // Canal seco al este (x = 64)
    const canal = w.box(w.root, 7.5, 0.06, 175, mats.dryBed, 64, 0.02, 0);
    canal.userData.noCast = true;
    // Puente de madera sobre el canal en z = -4
    addWall(w, mats.darkWood, 64, 0.15, -4, 9.0, 0.25, 6.2, 'wood');

    // =========================================================
    //  2. TRAMO 1: "LA CASA" (x = -36, z = +24) — Inicio Cap. 1
    // =========================================================
    const hx = -36, hz = 24, H = 3.2;
    const fhFloor = w.box(w.root, 20.2, 0.08, 14.2, mats.wood, hx, 0.04, hz);
    fhFloor.userData.noCast = true;
    w.solidMeshes.push(fhFloor);
    const shedFloor = w.box(w.root, 5.2, 0.08, 6.2, mats.sovietTrim, hx + 12.5, 0.04, hz);
    shedFloor.userData.noCast = true;
    w.solidMeshes.push(shedFloor);

    w.solidMeshes.push(w.box(w.root, 21.0, 0.25, 15.0, mats.tinRoof, hx, H + 0.15, hz));
    w.box(w.root, 20.4, 0.8, 8.5, mats.tinRoof, hx, H + 0.65, hz).userData.noCast = true;
    w.solidMeshes.push(w.box(w.root, 5.6, 0.22, 6.8, mats.tinRoof, hx + 12.5, 2.85, hz));

    // Muros de La casa
    addWall(w, mats.plaster, hx - 10, H / 2, hz - 4.5, 0.3, H, 5.0);
    addWindowWall(w, mats.plaster, hx - 10, hz, 4.0, false, H, 1.0, 1.25, mats.shutterBlue);
    addWall(w, mats.plaster, hx - 10, H / 2, hz + 4.5, 0.3, H, 5.0);

    addWall(w, mats.plaster, hx - 8.85, H / 2, hz + 7, 2.3, H, 0.3);
    addWindowWall(w, mats.plaster, hx - 6.3, hz + 7, 2.8, true, H, 1.0, 1.25, mats.shutterBlue);
    addDoorway(w, mats.plaster, mats.darkWood, mats.wood, 'door_front', hx - 4.0, hz + 7, true, 1.8, H);
    addWall(w, mats.plaster, hx - 1.9, H / 2, hz + 7, 2.4, H, 0.3);
    addWindowWall(w, mats.plaster, hx + 0.5, hz + 7, 2.4, true, H, 1.0, 1.25, mats.shutterBlue);
    addWall(w, mats.plaster, hx + 3.2, H / 2, hz + 7, 3.0, H, 0.3);
    addWindowWall(w, mats.plaster, hx + 6.1, hz + 7, 2.8, true, H, 1.0, 1.25, mats.shutterBlue);
    addWall(w, mats.plaster, hx + 8.75, H / 2, hz + 7, 2.5, H, 0.3);

    addWall(w, mats.plaster, hx - 7.5, H / 2, hz - 7, 5.0, H, 0.3);
    addWindowWall(w, mats.plaster, hx - 3.5, hz - 7, 3.0, true, H, 1.0, 1.25, mats.shutterBlue);
    addWall(w, mats.plaster, hx + 1.5, H / 2, hz - 7, 7.0, H, 0.3);
    addDoorway(w, mats.plaster, mats.darkWood, mats.wood, 'door_back', hx + 6.0, hz - 7, true, 1.8, H);
    addWall(w, mats.plaster, hx + 8.45, H / 2, hz - 7, 3.1, H, 0.3);

    addWall(w, mats.plaster, hx + 10, H / 2, hz - 4.5, 0.3, H, 5.0);
    addDoorway(w, mats.plaster, mats.darkWood, mats.wood, 'door_shed_in', hx + 10, hz - 1.0, false, 1.8, H);
    addWall(w, mats.plaster, hx + 10, H / 2, hz + 3.5, 0.3, H, 7.0);

    // Tabiques interiores
    addWall(w, mats.plaster, hx + 2, H / 2, hz - 5.5, 0.25, H, 3.0, 'wood');
    addWall(w, mats.plaster, hx + 2, H / 2, hz + 0.5, 0.25, H, 5.0, 'wood');
    addWall(w, mats.plaster, hx + 2, H / 2, hz + 6.0, 0.25, H, 2.0, 'wood');
    addWall(w, mats.plaster, hx + 6, H / 2, hz + 1, 8.0, H, 0.25, 'wood');

    // Cobertizo
    addWall(w, mats.darkWood, hx + 12.5, 1.4, hz - 3, 5.0, 2.8, 0.24, 'wood');
    addWall(w, mats.darkWood, hx + 12.5, 1.4, hz + 3, 5.0, 2.8, 0.24, 'wood');
    addWall(w, mats.darkWood, hx + 15, 1.4, hz - 2.0, 0.24, 2.8, 2.0, 'wood');
    addDoorway(w, mats.darkWood, mats.wood, mats.wood, 'door_shed_out', hx + 15, hz, false, 1.8, 2.8);
    addWall(w, mats.darkWood, hx + 15, 1.4, hz + 2.0, 0.24, 2.8, 2.0, 'wood');

    // Mobiliario interior de La casa (mesa del botiquín, sofá, cama, cajas)
    addWall(w, mats.wood, hx - 5.0, 0.42, hz + 1.5, 2.2, 0.84, 1.2, 'wood');
    addWall(w, mats.fabric, hx - 8.3, 0.48, hz - 4.2, 2.6, 0.96, 1.0, 'wood');
    addWall(w, mats.darkWood, hx - 1.5, 0.9, hz - 5.8, 2.2, 1.8, 0.6, 'wood');
    addWall(w, mats.wood, hx + 8.8, 0.5, hz - 4.2, 1.2, 1.0, 3.8, 'wood');
    addWall(w, mats.fabric, hx + 7.6, 0.42, hz + 4.8, 2.4, 0.84, 1.6, 'wood');
    w.crate(hx + 12.2, 0, hz - 1.9, 1.0, 0.2);

    // Faroles cálidos en La casa
    for (const [lx, lz] of [[hx - 4.5, hz], [hx + 6, hz - 3], [hx + 6, hz + 4]]) {
      const pt = new THREE.PointLight(0xff9c4a, 4.2, 11, 1.8);
      pt.position.set(lx, 2.5, lz);
      w.root.add(pt);
      w.towerLights.push(pt);
    }

    // Corral, leña apilada y pajar junto a La casa
    for (const [fx, fz, fw, fd] of [
      [hx - 14, hz + 12, 10, 0.2], [hx - 19, hz + 7, 0.2, 10],
      [hx - 16, hz - 11, 1.6, 0.8], // leña apilada
    ]) {
      addWall(w, mats.darkWood, fx, 0.55, fz, fw, 1.1, fd, 'wood');
    }
    for (const [bx, bz] of [[hx - 17, hz + 3], [hx + 19, hz - 4], [hx - 4, hz + 15]]) {
      addWall(w, mats.hay, bx, 0.65, bz, 2.2, 1.3, 1.2, 'wood');
    }

    // =========================================================
    //  3. ALDEA REGIONAL (casas, bloques soviéticos, mezquita, plaza, silo, gasolinera)
    // =========================================================
    buildSteppeHouse(w, mats, { x: -18, z: -18, w: 9, d: 7, wallMat: mats.pastelBlue, shutterMat: mats.shutterBlue, accessible: true });
    buildSteppeHouse(w, mats, { x: 16, z: -18, w: 9, d: 7, wallMat: mats.pastelOchre, shutterMat: mats.shutterGreen, accessible: true });
    buildSteppeHouse(w, mats, { x: 34, z: 12, w: 8.5, d: 6.5, wallMat: mats.plaster, shutterMat: mats.shutterBlue, accessible: false });
    buildSteppeHouse(w, mats, { x: -50, z: -14, w: 8, d: 6.5, wallMat: mats.pastelOchre, shutterMat: mats.shutterGreen, accessible: false });
    buildSteppeHouse(w, mats, { x: 14, z: 26, w: 8, d: 6.5, wallMat: mats.pastelBlue, shutterMat: mats.shutterBlue, accessible: false });

    // Bloques de viviendas soviéticos (3-4 plantas)
    for (const [bx, bz, floors] of [[-16, -38, 3], [28, -38, 4]]) {
      const bh = floors * 3.1;
      addWall(w, mats.sovietBrick, bx, bh / 2, bz, 15, bh, 9, 'concrete');
      w.box(w.root, 15.4, 0.35, 9.4, mats.sovietTrim, bx, bh + 0.17, bz).userData.noCast = true;
      for (let fl = 0; fl < floors; fl++) {
        for (const wx of [-5, -1.7, 1.7, 5]) {
          w.box(w.root, 1.3, 1.2, 0.1, mats.darkGlass, bx + wx, 1.6 + fl * 3.1, bz + 4.53);
        }
      }
    }

    // Almacén (-22, 4)
    addWall(w, mats.sovietTrim, -24, 2.2, 4, 10, 4.4, 8, 'metal');
    w.box(w.root, 10.6, 0.3, 8.6, mats.tinRoof, -24, 4.55, 4).userData.noCast = true;

    // Silo de grano (48, -18)
    const silo = w.cyl(w.root, 3.6, 11.5, 14, mats.tinRoof, 48, 5.75, -18);
    silo.userData.surface = 'metal';
    w.solidMeshes.push(silo);
    w.addCollider(48, 5.75, -18, 7.0, 11.5, 7.0, 0, 'metal');

    // Pequeña gasolinera (-54, -28)
    addWall(w, mats.plaster, -54, 1.7, -31, 7, 3.4, 4.5, 'concrete');
    w.box(w.root, 9.5, 0.3, 6.5, mats.tinRoof, -54, 4.1, -24.5).userData.noCast = true;
    addWall(w, mats.rust, -57.5, 2.0, -24.5, 0.35, 4.0, 0.35, 'metal');
    addWall(w, mats.rust, -50.5, 2.0, -24.5, 0.35, 4.0, 0.35, 'metal');
    w.explosiveBarrel(-52.5, -24.5);
    w.explosiveBarrel(-55.5, -24.5);

    // Pequeña mezquita con cúpula y minarete bajo (18, 8)
    addWall(w, mats.plaster, 18, 2.2, 8, 9, 4.4, 9, 'concrete');
    const dome = new THREE.Mesh(w.trackGeo(new THREE.SphereGeometry(2.8, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5)), mats.mosqueGold);
    dome.position.set(18, 4.4, 8);
    w.root.add(dome);
    addWall(w, mats.plaster, 22.8, 4.8, 12.2, 1.5, 9.6, 1.5, 'concrete');
    const spire = new THREE.Mesh(w.trackGeo(new THREE.ConeGeometry(1.1, 2.2, 8)), mats.mosqueGold);
    spire.position.set(22.8, 10.7, 12.2);
    w.root.add(spire);

    // Plaza central con monumento (0, -4)
    addWall(w, mats.sovietTrim, 0, 0.6, -4, 3.6, 1.2, 3.6, 'concrete');
    addWall(w, mats.sovietTrim, 0, 2.4, -4, 1.2, 2.8, 1.2, 'concrete');
    w.box(w.root, 0.9, 1.6, 0.9, mats.rust, 0, 4.6, -4);

    // Yurtas en las afueras
    buildYurt(w, mats, 52, 36);
    buildYurt(w, mats, -64, 48);

    // Vehículos viejos soviéticos y depósitos de agua
    buildSovietVehicle(w, mats, -48, -19, 0.3, 'van');
    buildSovietVehicle(w, mats, 4, 16, -0.8, 'jeep');
    buildSovietVehicle(w, mats, 40, -28, 1.2, 'van');
    w.barrel(31, 14, 0x3b6e8c);
    w.barrel(31.8, 14.5, 0x7a4228);

    // =========================================================
    //  4. POSICIONES ENEMIGAS: TRINCHERAS, CAMPAMENTOS, PUESTO AA Y ZONAS DESTRUIBLES
    // =========================================================
    // Trincheras en zigzag al sur y este
    const trenchPts = [
      [-14, 42, 7, 0], [-6, 40, 7, 0.3], [2, 42, 7, -0.3], [10, 40, 7, 0.2],
      [32, 22, 6, Math.PI / 2], [34, 29, 6, Math.PI / 2 - 0.3],
    ];
    for (const [tx, tz, len, ry] of trenchPts) {
      w.sandbags(tx, tz, len, ry, 2);
    }
    // Refugio con tejado de chapa en trinchera sur
    addWall(w, mats.darkWood, -2, 1.1, 44.5, 4.2, 2.2, 0.3, 'wood');
    w.box(w.root, 4.6, 0.16, 3.2, mats.tinRoof, -2, 2.25, 43.2).userData.noCast = true;

    // Campamento militar al noreste (48, -44)
    w.tent(44, -44, 0.2, 0x4d5638);
    w.tent(52, -40, -0.3, 0x56503a);
    w.truck(40, -48, 0.4);
    // Antena de radio
    addWall(w, mats.rust, 54, 4.5, -48, 0.35, 9.0, 0.35, 'metal');

    // Puesto de defensa antiaérea (58, -58) — decoración + datos para capítulos futuros
    w.sandbags(58, -54, 5, 0, 2);
    w.sandbags(54, -58, 5, Math.PI / 2, 2);
    w.sandbags(62, -58, 5, Math.PI / 2, 2);
    addWall(w, mats.olive, 58, 0.7, -58, 1.8, 1.4, 1.8, 'metal');
    const aaBarrels = w.group(58, 1.5, -58, 0.6);
    w.box(aaBarrels, 0.16, 0.16, 3.4, mats.tinRoof, -0.25, 0.4, 0.9).rotation.x = -0.55;
    w.box(aaBarrels, 0.16, 0.16, 3.4, mats.tinRoof, 0.25, 0.4, 0.9).rotation.x = -0.55;

    // Zonas destruibles pre-construidas (intacto <-> ruinas para bombardeos de ambiente/guion)
    const addDestructibleOutpost = (id, name, dx, dz) => {
      const intactGroup = new THREE.Group();
      const ruinedGroup = new THREE.Group();
      ruinedGroup.visible = false;
      w.root.add(intactGroup, ruinedGroup);

      // Versión intacta
      w.box(intactGroup, 5.2, 2.6, 4.2, mats.plaster, dx, 1.3, dz);
      w.box(intactGroup, 5.6, 0.22, 4.6, mats.tinRoof, dx, 2.7, dz);
      // Versión en ruinas (muros rotos + escombros + cráter)
      w.box(ruinedGroup, 5.0, 0.75, 0.35, mats.rubble, dx, 0.38, dz - 1.9);
      w.box(ruinedGroup, 0.35, 1.1, 3.8, mats.rubble, dx - 2.3, 0.55, dz);
      w.box(ruinedGroup, 2.2, 0.4, 2.0, mats.rubble, dx + 0.8, 0.2, dz + 0.5);
      const col = w.addCollider(dx, 1.3, dz, 5.2, 2.6, 4.2, 0, 'concrete');

      w.destructibleZones.push({
        id, name, x: dx, z: dz, intactGroup, ruinedGroup, col, damaged: false,
        damage() {
          if (this.damaged) return;
          this.damaged = true;
          this.intactGroup.visible = false;
          this.ruinedGroup.visible = true;
          this.col.maxY = 0.8;
        },
      });
    };
    addDestructibleOutpost('outpost_south', 'Puesto Sur', -2, 42);
    addDestructibleOutpost('outpost_north', 'Depósito Norte', 10, -26);

    // Restos del helicóptero ardiendo a lo lejos (-68, -56)
    const wreck = w.group(-68, 0, -56, 0.55);
    w.box(wreck, 5.4, 1.6, 1.9, mats.rust, 0, 0.85, 0, 0.18).rotation.z = -0.22;
    w.box(wreck, 6.2, 0.08, 0.35, mats.tinRoof, 0.2, 1.7, 0, 0.6);
    w.fireBarrel(-67.5, -55.5);
    w.fireBarrel(-69.2, -57.0);

    // =========================================================
    //  5. INSTANCING: HIERBA ANIMADA POR VIENTO, POSTES ELÉCTRICOS Y VÍA DE TREN
    // =========================================================
    this._buildInstancedGrass(w);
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
      // Cumbre nevada
      const cap = new THREE.Mesh(w.trackGeo(new THREE.ConeGeometry(mr * 0.36, mh * 0.36, 6)), snowMat);
      cap.position.set(cone.position.x, mh * 0.78, cone.position.z);
      cap.rotation.y = cone.rotation.y;
      cap.userData.noCast = true;
      w.root.add(cap);
    }
  },

  _buildInstancedGrass(w) {
    const q = w._lastPreset;
    const count = q === CONFIG.render.presets.low
      ? CONFIG.story.steppe.grassLow
      : q === CONFIG.render.presets.high || q === CONFIG.render.presets.ultra
        ? CONFIG.story.steppe.grassHigh
        : CONFIG.story.steppe.grassMedium;

    const bladeGeo = w.trackGeo(new THREE.PlaneGeometry(0.28, 0.55, 1, 2));
    bladeGeo.translate(0, 0.275, 0);

    const grassMat = w.trackMat(new THREE.MeshStandardMaterial({
      color: 0x8e7c4c,
      roughness: 0.95,
      side: THREE.DoubleSide,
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

    const inst = w.trackInst(new THREE.InstancedMesh(bladeGeo, grassMat, count));
    inst.userData.noCast = true;
    inst.receiveShadow = false;
    const dummy = new THREE.Object3D();
    let placed = 0;
    for (let i = 0; i < count * 2 && placed < count; i++) {
      const gx = (Math.random() - 0.5) * 168;
      const gz = (Math.random() - 0.5) * 168;
      // Evitar el interior de "La casa" (-46..-26, 17..31) y carreteras principales
      if (gx > -47 && gx < -20 && gz > 16 && gz < 32) continue;
      if (Math.abs(gz + 4) < 3.4 || Math.abs(gx + 2) < 3.4) continue;
      dummy.position.set(gx, 0, gz);
      dummy.rotation.y = Math.random() * Math.PI;
      const s = 0.7 + Math.random() * 0.75;
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      inst.setMatrixAt(placed++, dummy.matrix);
    }
    inst.count = placed;
    inst.instanceMatrix.needsUpdate = true;
    w.root.add(inst);
  },

  _buildPowerLinesAndRailway(w, mats) {
    // Postes eléctricos instanciados a lo largo de la carretera (-80..+80 en z = -8)
    const poleGeo = w.trackGeo(new THREE.CylinderGeometry(0.11, 0.14, 6.5, 6));
    const polePositions = [];
    for (let px = -78; px <= 78; px += 18) polePositions.push([px, -8.5]);
    const poles = w.trackInst(new THREE.InstancedMesh(poleGeo, mats.darkWood, polePositions.length));
    const dummy = new THREE.Object3D();
    polePositions.forEach(([px, pz], idx) => {
      dummy.position.set(px, 3.25, pz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(idx, dummy.matrix);
    });
    w.root.add(poles);

    // Vía de tren a lo lejos (z = -84, traviesas instanciadas + 2 raíles)
    const sleeperGeo = w.trackGeo(new THREE.BoxGeometry(0.28, 0.12, 2.2));
    const sleeperCount = 90;
    const sleepers = w.trackInst(new THREE.InstancedMesh(sleeperGeo, mats.darkWood, sleeperCount));
    for (let i = 0; i < sleeperCount; i++) {
      dummy.position.set(-88 + i * 1.95, 0.06, -84);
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
    w.releaseOwned();
  },
};
