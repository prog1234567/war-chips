// =============================================================
//  Mapa de Historia (Cap. 1): LA CASA EN LA ESTEPA
//  Casa de campo aislada con Salón, Cocina, Dormitorio y Cobertizo,
//  puertas interactivas (cerrar/atrancar), ventanas practicables para
//  disparar, mobiliario de cobertura y restos del helicóptero ardiendo.
// =============================================================

import * as THREE from 'three';

function addWallSeg(w, mat, x, y, z, width, height, depth, surface = 'wood') {
  const mesh = w.box(w.root, width, height, depth, mat, x, y, z);
  mesh.userData.surface = surface;
  w.solidMeshes.push(mesh);
  w.addCollider(x, y, z, width, height, depth, 0, surface);
  return mesh;
}

/** Crea una ventana: muro bajo (antepecho) + dintel superior, dejando hueco para ver/disparar. */
function addWindowWall(w, mat, x, z, len, alongX, wallH = 3.2, sillH = 1.0, winH = 1.25) {
  const T = 0.28;
  const wx = alongX ? len : T;
  const wz = alongX ? T : len;
  // Antepecho (cobertura al agacharse)
  addWallSeg(w, mat, x, sillH / 2, z, wx, sillH, wz, 'wood');
  // Dintel superior
  const lintelH = wallH - (sillH + winH);
  if (lintelH > 0.05) {
    addWallSeg(w, mat, x, sillH + winH + lintelH / 2, z, wx, lintelH, wz, 'wood');
  }
}

/** Crea una puerta interactiva con dintel superior y collider dinámico. */
function addDoorway(w, wallMat, doorMat, plankMat, id, x, z, alongX, width = 1.8, wallH = 3.2) {
  const T = 0.28;
  const doorH = 2.3;
  const lintelH = wallH - doorH;
  const lx = alongX ? width : T;
  const lz = alongX ? T : width;
  // Dintel sobre la puerta
  addWallSeg(w, wallMat, x, doorH + lintelH / 2, z, lx, lintelH, lz, 'wood');

  // Pivote de la hoja de la puerta
  const pivot = new THREE.Group();
  const hx = alongX ? -width / 2 : 0;
  const hz = alongX ? 0 : -width / 2;
  pivot.position.set(x + hx, 0, z + hz);
  w.root.add(pivot);

  const leafW = alongX ? width : 0.12;
  const leafD = alongX ? 0.12 : width;
  const leaf = new THREE.Mesh(w.boxGeo(leafW, doorH, leafD), doorMat);
  leaf.position.set(alongX ? width / 2 : 0, doorH / 2, alongX ? 0 : width / 2);
  leaf.userData.surface = 'wood';
  pivot.add(leaf);
  w.solidMeshes.push(leaf);

  // Tablones de barricada (visibles al atrancar)
  const planks = new THREE.Group();
  const pLen = width * 0.92;
  for (const [py, rz] of [[0.85, 0.12], [1.45, -0.1]]) {
    const pw = alongX ? pLen : 0.16;
    const pd = alongX ? 0.16 : pLen;
    const pm = new THREE.Mesh(w.boxGeo(pw, 0.14, pd), plankMat);
    pm.position.set(alongX ? width / 2 : 0, py, alongX ? 0 : width / 2);
    pm.rotation.z = alongX ? rz : 0;
    pm.rotation.x = alongX ? 0 : rz;
    planks.add(pm);
  }
  planks.visible = false;
  pivot.add(planks);

  // Collider propio (se desactiva moviéndolo fuera de rango vertical cuando está abierta)
  const colW = alongX ? width : 0.3;
  const colD = alongX ? 0.3 : width;
  const col = {
    minX: x - colW / 2, maxX: x + colW / 2,
    minY: 99, maxY: 100, // empieza abierta
    minZ: z - colD / 2, maxZ: z + colD / 2,
    surface: 'wood',
  };
  w.colliders.push(col);

  const rec = {
    id,
    x,
    z,
    alongX,
    pivot,
    leaf,
    planks,
    col,
    state: 'open', // 'open' | 'closed' | 'barricaded' | 'broken'
    hp: 0,
    setState(nextState, barricadeHp = 90) {
      this.state = nextState;
      if (nextState === 'open') {
        pivot.rotation.y = alongX ? -Math.PI * 0.46 : Math.PI * 0.46;
        planks.visible = false;
        leaf.visible = true;
        col.minY = 99; col.maxY = 100;
      } else if (nextState === 'closed') {
        pivot.rotation.y = 0;
        planks.visible = false;
        leaf.visible = true;
        col.minY = 0; col.maxY = doorH;
      } else if (nextState === 'barricaded') {
        pivot.rotation.y = 0;
        planks.visible = true;
        leaf.visible = true;
        this.hp = barricadeHp;
        col.minY = 0; col.maxY = doorH;
      } else if (nextState === 'broken') {
        planks.visible = false;
        leaf.visible = false;
        col.minY = 99; col.maxY = 100;
      }
    },
  };
  rec.setState('open');
  (w.storyDoors ??= []).push(rec);
  return rec;
}

export default {
  id: 'story_farmhouse',
  nombre: 'LA CASA EN LA ESTEPA',
  name: 'LA CASA EN LA ESTEPA',
  subtitulo: 'Capítulo 1 · Territorio Enemigo',
  subtitle: 'Capítulo 1 · Territorio Enemigo',
  descripcion: 'Casa de campo aislada en la estepa kazaja. Varias habitaciones, puertas atrancables y cobertura limitada.',
  accent: '#e08b4f',
  thumb: 'linear-gradient(160deg, #1b2236 0%, #9b5230 55%, #2b2219 100%)',
  unlockLevel: 1,
  ground: 'sand',
  noArenaWalls: true,
  noDeployDecals: true,
  wallColor: 0x8b6b4a,
  fogColor: 0x4b3930,
  fogDensity: 0.022,
  sunDir: [-0.7, 0.14, -0.68],
  lighting: {
    sunColor: 0xff7b42,
    sunIntensity: 1.55,
    hemiSky: 0x5c6882,
    hemiGround: 0x2a1f18,
    hemiIntensity: 0.55,
    floodColor: 0xffaa66,
    floodIntensity: 20,
  },
  sky: {
    top: [0.04, 0.06, 0.14],
    mid: [0.62, 0.28, 0.17],
    low: [0.22, 0.15, 0.12],
    sunGlow: [1.0, 0.45, 0.2],
    cloudDark: [0.16, 0.13, 0.18],
    cloudLit: [0.85, 0.42, 0.24],
    starIntensity: 1.2,
    envTop: 0x161c2c,
    envMid: 0x8c4428,
    envLow: 0x241a14,
    envIntensity: 0.58,
  },
  ambience: { motes: 18, smoke: true, moteColor: 0xa88a68 },

  // Posición del botiquín inicial sobre la mesa del salón
  medkitSpawn: { x: -5.0, y: 0.88, z: 1.5 },

  spawns: {
    player: { x: -4.2, z: 3.4, yaw: 0.4 },
    // 5 puntos exteriores en la estepa alrededor de la casa
    enemies: [
      { x: -25, z: 10, inX: 1, inZ: -0.2 },
      { x: -24, z: -12, inX: 1, inZ: 0.3 },
      { x: 4, z: -26, inX: 0, inZ: 1 },
      { x: 26, z: -6, inX: -1, inZ: 0.2 },
      { x: 18, z: 24, inX: -0.5, inZ: -1 },
    ],
    bosses: [],
    slots: [],
    chests: [],
  },

  build(w) {
    w.storyDoors = [];

    const plasterMat = w.mat('fh-plaster', { color: 0xb8a88e, roughness: 0.92 });
    const darkWoodMat = w.mat('fh-darkwood', { color: 0x4d3524, roughness: 0.88 });
    const lightWoodMat = w.mat('fh-lightwood', { color: 0x735238, roughness: 0.85 });
    const roofMat = w.mat('fh-roof', { color: 0x3b2a22, roughness: 0.9 });
    const floorMat = w.mat('fh-floor', { color: 0x5c422e, roughness: 0.9 });
    const fabricMat = w.mat('fh-fabric', { color: 0x4f5a4a, roughness: 0.95 });
    const stoneMat = w.mat('fh-stone', { color: 0x6b6458, roughness: 0.95 });
    const hayMat = w.mat('fh-hay', { color: 0xb5954b, roughness: 0.96 });
    const metalMat = w.mat('fh-metal', { color: 0x35393d, metalness: 0.65, roughness: 0.55 });

    const H = 3.2;

    // --- Suelo de madera interior de la casa (-10..10, -7..7) y cobertizo (10..15, -3..3) ---
    const houseFloor = w.box(w.root, 20.2, 0.08, 14.2, floorMat, 0, 0.04, 0);
    houseFloor.userData.noCast = true;
    houseFloor.userData.surface = 'wood';
    w.solidMeshes.push(houseFloor);

    const shedFloor = w.box(w.root, 5.2, 0.08, 6.2, stoneMat, 12.5, 0.04, 0);
    shedFloor.userData.noCast = true;
    w.solidMeshes.push(shedFloor);

    // --- Tejado de la casa y del cobertizo ---
    const roofMain = w.box(w.root, 21.0, 0.25, 15.0, roofMat, 0, H + 0.15, 0);
    roofMain.userData.surface = 'wood';
    w.solidMeshes.push(roofMain);
    const roofPeak = w.box(w.root, 20.4, 0.85, 8.5, roofMat, 0, H + 0.7, 0);
    roofPeak.userData.noCast = true;
    const shedRoof = w.box(w.root, 5.6, 0.22, 6.8, roofMat, 12.5, 2.85, 0);
    shedRoof.userData.surface = 'wood';
    w.solidMeshes.push(shedRoof);

    // --- Muros exteriores de la casa ---
    // Oeste (x = -10, z: -7..7) con ventana central
    addWallSeg(w, plasterMat, -10, H / 2, -4.5, 0.3, H, 5.0, 'concrete');
    addWindowWall(w, plasterMat, -10, 0, 4.0, false, H);
    addWallSeg(w, plasterMat, -10, H / 2, 4.5, 0.3, H, 5.0, 'concrete');

    // Sur (z = +7, x: -10..10) con 2 ventanas y puerta principal en x = -4
    addWallSeg(w, plasterMat, -8.85, H / 2, 7, 2.3, H, 0.3, 'concrete');
    addWindowWall(w, plasterMat, -6.3, 7, 2.8, true, H);
    addDoorway(w, plasterMat, darkWoodMat, lightWoodMat, 'door_front', -4.0, 7, true, 1.8, H);
    addWallSeg(w, plasterMat, -1.9, H / 2, 7, 2.4, H, 0.3, 'concrete');
    addWindowWall(w, plasterMat, 0.5, 7, 2.4, true, H);
    addWallSeg(w, plasterMat, 3.2, H / 2, 7, 3.0, H, 0.3, 'concrete');
    addWindowWall(w, plasterMat, 6.1, 7, 2.8, true, H);
    addWallSeg(w, plasterMat, 8.75, H / 2, 7, 2.5, H, 0.3, 'concrete');

    // Norte (z = -7, x: -10..10) con ventana en salón y puerta trasera en cocina (x = 6)
    addWallSeg(w, plasterMat, -7.5, H / 2, -7, 5.0, H, 0.3, 'concrete');
    addWindowWall(w, plasterMat, -3.5, -7, 3.0, true, H);
    addWallSeg(w, plasterMat, 1.5, H / 2, -7, 7.0, H, 0.3, 'concrete');
    addDoorway(w, plasterMat, darkWoodMat, lightWoodMat, 'door_back', 6.0, -7, true, 1.8, H);
    addWallSeg(w, plasterMat, 8.45, H / 2, -7, 3.1, H, 0.3, 'concrete');

    // Este (x = +10, z: -7..7) con puerta al cobertizo en z = -1
    addWallSeg(w, plasterMat, 10, H / 2, -4.5, 0.3, H, 5.0, 'concrete');
    addDoorway(w, plasterMat, darkWoodMat, lightWoodMat, 'door_shed_in', 10, -1.0, false, 1.8, H);
    addWallSeg(w, plasterMat, 10, H / 2, 3.5, 0.3, H, 7.0, 'concrete');

    // --- Tabiques interiores (Salón | Cocina / Dormitorio) ---
    // Tabique vertical en x = +2 con dos pasos abiertos hacia cocina (z=-3) y dormitorio (z=4)
    addWallSeg(w, plasterMat, 2, H / 2, -5.5, 0.25, H, 3.0, 'wood');
    addWallSeg(w, plasterMat, 2, H / 2, 0.5, 0.25, H, 5.0, 'wood');
    addWallSeg(w, plasterMat, 2, H / 2, 6.0, 0.25, H, 2.0, 'wood');
    // Tabique horizontal entre Cocina y Dormitorio (z = +1, x: 2..10)
    addWallSeg(w, plasterMat, 6, H / 2, 1, 8.0, H, 0.25, 'wood');

    // --- Cobertizo exterior (x: 10..15, z: -3..3) ---
    addWallSeg(w, darkWoodMat, 12.5, 1.4, -3, 5.0, 2.8, 0.24, 'wood');
    addWallSeg(w, darkWoodMat, 12.5, 1.4, 3, 5.0, 2.8, 0.24, 'wood');
    addWallSeg(w, darkWoodMat, 15, 1.4, -2.0, 0.24, 2.8, 2.0, 'wood');
    addDoorway(w, darkWoodMat, lightWoodMat, lightWoodMat, 'door_shed_out', 15, 0.0, false, 1.8, 2.8);
    addWallSeg(w, darkWoodMat, 15, 1.4, 2.0, 0.24, 2.8, 2.0, 'wood');

    // --- Mobiliario y cobertura interior ---
    // Mesa del salón (donde está el botiquín inicial)
    addWallSeg(w, lightWoodMat, -5.0, 0.42, 1.5, 2.2, 0.84, 1.2, 'wood');
    // Sofá / librería en salón
    addWallSeg(w, fabricMat, -8.3, 0.48, -4.2, 2.6, 0.96, 1.0, 'wood');
    addWallSeg(w, darkWoodMat, -1.5, 0.9, -5.8, 2.2, 1.8, 0.6, 'wood');
    // Encimera de cocina
    addWallSeg(w, lightWoodMat, 8.8, 0.5, -4.2, 1.2, 1.0, 3.8, 'wood');
    addWallSeg(w, darkWoodMat, 5.0, 0.45, -3.5, 1.5, 0.9, 1.2, 'wood');
    // Cama y escritorio en dormitorio
    addWallSeg(w, fabricMat, 7.6, 0.42, 4.8, 2.4, 0.84, 1.6, 'wood');
    addWallSeg(w, darkWoodMat, 4.0, 0.45, 2.4, 1.8, 0.9, 0.9, 'wood');
    // Cajas en cobertizo
    w.crate(12.2, 0, -1.9, 1.0, 0.2);
    w.crate(12.5, 0, 1.8, 0.95, -0.3);

    // Faroles cálidos interiores (iluminación tenue sin sombras caras)
    for (const [lx, lz] of [[-4.5, 0], [6.0, -3.2], [6.0, 4.2], [12.5, 0]]) {
      const lamp = new THREE.Mesh(
        w.boxGeo(0.22, 0.3, 0.22),
        w.basicMat('fh-lantern', { color: 0xffb86a })
      );
      lamp.position.set(lx, 2.65, lz);
      lamp.userData.noCast = true;
      w.root.add(lamp);
      const pt = new THREE.PointLight(0xff9c4a, 4.5, 11, 1.8);
      pt.position.set(lx, 2.5, lz);
      w.root.add(pt);
      w.towerLights.push(pt);
    }

    // --- Cobertura exterior y vallado de madera ---
    for (const [hx, hz, ry] of [[-15, 5, 0.2], [-14, -7, -0.3], [2, -13, 0.1], [19, -5, 0.4], [-3, 14, -0.2], [12, 12, 0.5]]) {
      addWallSeg(w, hayMat, hx, 0.65, hz, 2.2, 1.3, 1.2, 'wood');
    }
    w.rockCluster(-21, 16, 1.2);
    w.rockCluster(21, -14, 1.1);
    w.rockCluster(22, 16, 1.3);

    // Valla baja de madera alrededor del perímetro jugable (-31..+31)
    for (let i = -28; i <= 28; i += 8) {
      addWallSeg(w, darkWoodMat, i, 0.65, -31.2, 7.5, 1.3, 0.25, 'wood');
      addWallSeg(w, darkWoodMat, i, 0.65, 31.2, 7.5, 1.3, 0.25, 'wood');
      addWallSeg(w, darkWoodMat, -31.2, 0.65, i, 0.25, 1.3, 7.5, 'wood');
      addWallSeg(w, darkWoodMat, 31.2, 0.65, i, 0.25, 1.3, 7.5, 'wood');
    }

    // --- Restos del helicóptero ardiendo a lo lejos (visual + fuego) ---
    const wreck = w.group(-24, 0, -23, 0.55);
    const body = w.box(wreck, 5.4, 1.6, 1.9, metalMat, 0, 0.85, 0, 0.18);
    body.rotation.z = -0.22;
    w.box(wreck, 4.2, 0.55, 0.55, metalMat, -4.0, 1.0, 0.2, 0.1);
    w.box(wreck, 6.2, 0.08, 0.35, metalMat, 0.2, 1.7, 0, 0.6);
    w.box(wreck, 0.35, 0.08, 5.8, metalMat, 0.2, 1.75, 0, -0.4);
    w.fireBarrel(-23.5, -22.5);
    w.fireBarrel(-25.2, -23.8);

    // --- Estepa infinita y montañas lejanas (fuera del perímetro) ---
    const steppeGeo = w.trackGeo(new THREE.RingGeometry(32, 220, 48));
    const steppeMat = w.trackMat(new THREE.MeshStandardMaterial({ color: 0x6b5a42, roughness: 0.96 }));
    const steppe = new THREE.Mesh(steppeGeo, steppeMat);
    steppe.rotation.x = -Math.PI / 2;
    steppe.position.y = -0.05;
    steppe.userData.noCast = true;
    w.root.add(steppe);

    const mtnMat = w.trackMat(new THREE.MeshStandardMaterial({ color: 0x3b312d, roughness: 0.95 }));
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2;
      const dist = 115 + (i % 3) * 28;
      const mh = 18 + (i % 4) * 9;
      const mr = 24 + (i % 3) * 10;
      const cone = new THREE.Mesh(w.trackGeo(new THREE.ConeGeometry(mr, mh, 6)), mtnMat);
      cone.position.set(Math.cos(ang) * dist, mh * 0.45, Math.sin(ang) * dist);
      cone.rotation.y = i * 0.7;
      cone.userData.noCast = true;
      w.root.add(cone);
    }
  },

  dispose(w) {
    w.storyDoors = [];
    w.releaseOwned();
  },
};
