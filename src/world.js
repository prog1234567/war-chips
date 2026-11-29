// =============================================================
//  World: base militar abandonada (suelo, muros, props, luces) y
//  colisiones del escenario (AABBs 3D + mallas invisibles para raycast).
// =============================================================

import * as THREE from 'three';
import { CONFIG } from './config.js';
import * as TX from './textures.js';
import { getGlowTexture } from './effects.js';

const COLORS = {
  olive: 0x56603a,
  rust: 0x8a4a2a,
  blue: 0x3e5566,
  sand: 0x9a8660,
  khaki: 0x6b6446,
  rubber: 0x1c1c1a,
  glass: 0x15191c,
};

const _v = new THREE.Vector3();
const _zAxis = new THREE.Vector3(0, 0, 1);

export class World {
  constructor(scene) {
    this.scene = scene;
    this.half = CONFIG.arena.size / 2;      // el interior jugable va de -half a +half
    this.colliders = [];                    // AABBs: { minX, maxX, minY, maxY, minZ, maxZ }
    this.solidMeshes = [];                  // mallas contra las que impactan las balas del jugador
    this.fires = [];
    this.time = 0;

    this.root = new THREE.Group();          // todo lo visible (proyecta sombras)
    this.colliderGroup = new THREE.Group(); // cajas invisibles para el raycast
    scene.add(this.root, this.colliderGroup);

    this.unitBox = new THREE.BoxGeometry(1, 1, 1);
    this.hiddenMat = new THREE.MeshBasicMaterial({ visible: false });
    this.matCache = new Map();
    this.geoCache = new Map();
    this.sunDir = new THREE.Vector3(-0.55, 0.3, -0.78).normalize();

    this.buildSky();
    this.buildGround();
    this.buildWalls();
    this.buildLayout();
    this.buildLights();

    // Sombras en todo lo construido
    this.root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = !o.userData.noCast;
      o.receiveShadow = true;
    });
  }

  // =============================================================
  //  Helpers de construcción
  // =============================================================
  mat(key, params) {
    if (!this.matCache.has(key)) {
      this.matCache.set(key, new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.05, ...params }));
    }
    return this.matCache.get(key);
  }

  boxGeo(w, h, d) {
    const key = `${w}|${h}|${d}`;
    if (!this.geoCache.has(key)) this.geoCache.set(key, new THREE.BoxGeometry(w, h, d));
    return this.geoCache.get(key);
  }

  group(x, y, z, ry = 0) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = ry;
    this.root.add(g);
    return g;
  }

  box(parent, w, h, d, mat, x, y, z, ry = 0) {
    const m = new THREE.Mesh(this.boxGeo(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    parent.add(m);
    return m;
  }

  cyl(parent, r, h, seg, mat, x, y, z) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }

  /** Viga entre dos puntos locales a y b. */
  beam(parent, a, b, t, mat) {
    const dir = _v.subVectors(b, a);
    const len = dir.length();
    const m = new THREE.Mesh(this.boxGeo(t, t, len), mat);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(_zAxis, dir.normalize());
    parent.add(m);
    return m;
  }

  /**
   * Registra un obstáculo: AABB para colisiones y caja invisible para el raycast.
   * (x, z) = centro, y = base, w/h/d = tamaño, ry = rotación en Y.
   */
  addCollider(x, y, z, w, h, d, ry = 0) {
    const c = Math.abs(Math.cos(ry)), s = Math.abs(Math.sin(ry));
    const ex = (w * c + d * s) / 2, ez = (w * s + d * c) / 2;
    this.colliders.push({ minX: x - ex, maxX: x + ex, minY: y, maxY: y + h, minZ: z - ez, maxZ: z + ez });

    const m = new THREE.Mesh(this.unitBox, this.hiddenMat);
    m.scale.set(w, h, d);
    m.position.set(x, y + h / 2, z);
    m.rotation.y = ry;
    this.colliderGroup.add(m);
    this.solidMeshes.push(m);
  }

  // =============================================================
  //  Cielo de atardecer
  // =============================================================
  buildSky() {
    const R = 400;
    const geo = new THREE.SphereGeometry(R, 32, 16);
    const top = new THREE.Color(0x27304a);
    const mid = new THREE.Color(0xc98a58);
    const low = new THREE.Color(0x5e4a3a);
    const pos = geo.attributes.position;
    const colors = [];
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / R;
      if (y > 0) c.copy(mid).lerp(top, Math.pow(y, 0.55));
      else c.copy(mid).lerp(low, Math.min(1, -y * 5));
      colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false,
    }));
    sky.renderOrder = -1;
    this.scene.add(sky);

    // Disco del sol bajo, en la dirección de la luz principal
    const sun = new THREE.Sprite(new THREE.SpriteMaterial({
      map: getGlowTexture(), color: 0xffc890, fog: false, depthWrite: false,
      blending: THREE.AdditiveBlending, transparent: true,
    }));
    sun.position.copy(this.sunDir).multiplyScalar(R * 0.9);
    sun.scale.setScalar(70);
    this.scene.add(sun);
  }

  // =============================================================
  //  Suelo de asfalto + marcas pintadas
  // =============================================================
  buildGround() {
    const size = CONFIG.arena.size;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      this.mat('asphalt', { map: TX.asphaltTexture(), roughness: 0.95 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.userData.noCast = true;
    this.root.add(floor);
    this.solidMeshes.push(floor);

    const decal = (color, opacity) => this.mat(`paint-${color}`, {
      color, roughness: 0.9, transparent: true, opacity,
      polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false,
    });
    const flat = (geo, mat, x, z, rz = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.rotation.set(-Math.PI / 2, 0, rz);
      m.position.set(x, 0.01, z);
      m.userData.noCast = true;
      this.root.add(m);
    };

    // Helipuerto en el centro (punto de inicio del jugador)
    const white = decal(0xd8d0b0, 0.5);
    flat(new THREE.RingGeometry(4.2, 4.6, 48), white, 0, 0);
    flat(new THREE.PlaneGeometry(0.5, 3.2), white, -1, 0);
    flat(new THREE.PlaneGeometry(0.5, 3.2), white, 1, 0);
    flat(new THREE.PlaneGeometry(2, 0.45), white, 0, 0);

    // Plazas de aparcamiento junto al camión
    const yellow = decal(0xc9a43a, 0.45);
    for (const x of [4, 8.5, 13, 17.5]) flat(new THREE.PlaneGeometry(0.2, 7), yellow, x, 25);
    // Línea discontinua de rodadura
    for (let z = -26; z < 20; z += 3) flat(new THREE.PlaneGeometry(0.25, 1.6), yellow, -9, z);
  }

  // =============================================================
  //  Muros perimetrales de hormigón con alambre de espino
  // =============================================================
  buildWalls() {
    const { size, wallHeight: H, wallThickness: T } = CONFIG.arena;
    const half = this.half;

    const tex = TX.concreteTexture().clone();
    tex.needsUpdate = true;
    tex.repeat.set(size / 4, 1);
    const wallMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92 });

    const o = half + T / 2;
    for (const [x, z, w, d] of [
      [0, -o, size + T * 2, T], [0, o, size + T * 2, T],
      [-o, 0, T, size], [o, 0, T, size],
    ]) {
      const wall = this.box(this.root, w, H, d, wallMat, x, H / 2, z);
      this.solidMeshes.push(wall);
    }

    // Postes de alambre (InstancedMesh) inclinados hacia dentro + cables
    const postMat = this.mat('wirePost', { color: 0x2d2a26, metalness: 0.5, roughness: 0.6 });
    const spacing = 4;
    const perSide = Math.floor(size / spacing) + 1;
    const posts = new THREE.InstancedMesh(this.boxGeo(0.06, 1, 0.06), postMat, perSide * 4);
    const dummy = new THREE.Object3D();
    const wireMat = new THREE.LineBasicMaterial({ color: 0x24221f });
    let n = 0;
    const sides = [
      { axis: 'x', fixed: -half - 0.2, inward: 1 },
      { axis: 'x', fixed: half + 0.2, inward: -1 },
      { axis: 'z', fixed: -half - 0.2, inward: 1 },
      { axis: 'z', fixed: half + 0.2, inward: -1 },
    ];
    for (const s of sides) {
      const wires = [[], [], []];
      for (let i = 0; i < perSide; i++) {
        const t = -half + i * spacing;
        const tilt = 0.45 * s.inward;
        if (s.axis === 'x') {
          dummy.position.set(t, H + 0.45, s.fixed + tilt * 0.45);
          dummy.rotation.set(tilt, 0, 0);
        } else {
          dummy.position.set(s.fixed + tilt * 0.45, H + 0.45, t);
          dummy.rotation.set(0, 0, -tilt);
        }
        dummy.updateMatrix();
        posts.setMatrixAt(n++, dummy.matrix);
        // Puntos de los cables a tres alturas sobre el poste
        for (let k = 0; k < 3; k++) {
          const h = 0.25 + k * 0.32;
          const off = s.fixed + tilt * h;
          wires[k].push(s.axis === 'x'
            ? new THREE.Vector3(t, H + h, off)
            : new THREE.Vector3(off, H + h, t));
        }
      }
      for (const pts of wires) {
        this.root.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wireMat));
      }
    }
    posts.count = n;
    this.root.add(posts);

    // Portón metálico en el muro norte
    const gateMat = this.mat('gate', { map: TX.containerTexture(COLORS.olive), metalness: 0.4, roughness: 0.6 });
    const concrete = this.mat('concrete', { map: TX.concreteTexture() });
    this.box(this.root, 2.6, 3.8, 0.15, gateMat, -1.35, 1.9, -half + 0.08);
    this.box(this.root, 2.6, 3.8, 0.15, gateMat, 1.35, 1.9, -half + 0.08);
    for (const x of [-3.1, 3.1]) {
      this.box(this.root, 0.7, H + 0.6, 0.8, concrete, x, (H + 0.6) / 2, -half + 0.2);
      this.addCollider(x, 0, -half + 0.2, 0.7, H + 0.6, 0.8);
    }
  }

  // =============================================================
  //  Distribución de la base
  // =============================================================
  buildLayout() {
    // Contenedores (el segundo está apilado encima del primero)
    this.container(-23, -10, Math.PI / 2, COLORS.rust);
    this.container(-23, -10, Math.PI / 2 + 0.04, COLORS.olive, 2.6);
    this.container(-23, 2, Math.PI / 2, COLORS.blue);
    this.container(22, 16, 0, COLORS.olive);
    this.container(14, -24, 0, COLORS.rust);
    this.container(25, -6, Math.PI / 2, COLORS.blue);

    // Torres de vigilancia en esquinas opuestas
    this.watchtower(-27.5, 27.5);
    this.watchtower(27.5, -27.5);

    // Vehículos
    this.truck(11, 23, Math.PI / 2 + 0.08);
    this.jeep(-14, 20, -0.5);

    // Sacos terreros
    this.sandbags(0, -11, 6, 0);
    this.sandbags(-8, 7, 4, Math.PI / 2);
    this.sandbags(9, 6, 5, 0.35);
    this.sandbags(-13, -18, 5, 0.6);
    this.sandbags(17, 0, 4, Math.PI / 2);
    this.sandbags(-4, 22, 4, 0);

    // Barreras de hormigón
    this.jersey(-3, -20, Math.PI / 2);
    this.jersey(0.2, -20, Math.PI / 2);
    this.jersey(20, 7, 0);
    this.jersey(20, 10.2, 0);
    this.jersey(-18, -2, 0.3);

    // Erizos checos
    for (const [x, z] of [[-8, -25], [-4, -27], [6, -17], [26, 8], [-26, 15]]) this.hedgehog(x, z);

    // Bidones (uno de ellos ardiendo)
    for (const [x, z, c] of [
      [-27, 6, COLORS.rust], [-26.2, 6.8, COLORS.olive], [-27.3, 7.5, COLORS.blue],
      [26, 24, COLORS.rust], [25.2, 25, COLORS.olive], [5, -27, COLORS.blue], [-17, 25, COLORS.rust],
    ]) this.barrel(x, z, c);
    this.fireBarrel(-1, 14);
    this.fireBarrel(24, -16);

    // Cajas de munición
    this.crate(12, 0, -4, 1.0, 0.1);
    this.crate(13.1, 0, -4, 1.0, -0.05);
    this.crate(12.5, 1.0, -4, 0.9, 0.3);
    this.crate(-10, 0, -6, 1.1, 0.4);
    this.crate(-19, 0, 24, 1.0, 0);
  }

  // =============================================================
  //  Props
  // =============================================================
  container(x, z, ry, color, y = 0) {
    const L = 6.06, H = 2.6, W = 2.44;
    const g = this.group(x, y, z, ry);
    const mat = this.mat(`container-${color}`, { map: TX.containerTexture(color), metalness: 0.35, roughness: 0.65 });
    const dark = this.mat(`container-dark-${color}`, { color: new THREE.Color(color).multiplyScalar(0.6), metalness: 0.4, roughness: 0.6 });
    this.box(g, L, H, W, mat, 0, H / 2, 0);
    // Puertas con barras de cierre
    this.box(g, 0.06, H * 0.94, W * 0.94, dark, L / 2 + 0.02, H / 2, 0);
    for (const zz of [-0.8, -0.3, 0.3, 0.8]) this.box(g, 0.05, H * 0.9, 0.05, dark, L / 2 + 0.07, H / 2, zz);
    // Refuerzos de las esquinas
    for (const xx of [-L / 2, L / 2]) {
      for (const zz of [-W / 2, W / 2]) this.box(g, 0.14, H, 0.14, dark, xx, H / 2, zz);
    }
    this.addCollider(x, y, z, L + 0.2, H, W, ry);
  }

  sandbags(x, z, length, ry, rows = 3) {
    const g = this.group(x, 0, z, ry);
    const bagGeo = this.bagGeo || (this.bagGeo = new THREE.SphereGeometry(0.5, 10, 6).scale(0.62, 0.34, 0.38));
    const mat = this.mat('burlap', { map: TX.burlapTexture(), roughness: 1 });
    const per = Math.ceil(length / 0.58);
    const mesh = new THREE.InstancedMesh(bagGeo, mat, rows * per * 2);
    const d = new THREE.Object3D();
    let n = 0;
    for (let r = 0; r < rows; r++) {
      for (let i = 0; i < per; i++) {
        // Las filas impares van desplazadas medio saco (como un muro de ladrillos)
        const bx = -length / 2 + 0.29 + i * 0.58 + (r % 2) * 0.29;
        if (bx > length / 2) continue;
        for (let k = 0; k < 2; k++) {
          d.position.set(bx, 0.16 + r * 0.29, (k - 0.5) * 0.36);
          d.rotation.set(0, (Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.08);
          d.scale.setScalar(0.92 + Math.random() * 0.12);
          d.updateMatrix();
          mesh.setMatrixAt(n++, d.matrix);
        }
      }
    }
    mesh.count = n;
    g.add(mesh);
    this.addCollider(x, 0, z, length + 0.3, rows * 0.29 + 0.1, 0.8, ry);
  }

  jersey(x, z, ry) {
    if (!this.jerseyGeo) {
      const s = new THREE.Shape();
      s.moveTo(-0.3, 0); s.lineTo(0.3, 0); s.lineTo(0.3, 0.08); s.lineTo(0.12, 0.3);
      s.lineTo(0.08, 0.85); s.lineTo(-0.08, 0.85); s.lineTo(-0.12, 0.3); s.lineTo(-0.3, 0.08);
      this.jerseyGeo = new THREE.ExtrudeGeometry(s, { depth: 3, bevelEnabled: false }).translate(0, 0, -1.5);
    }
    const m = new THREE.Mesh(this.jerseyGeo, this.mat('jersey', { map: TX.concreteTexture(), color: 0xc4beb2 }));
    m.position.set(x, 0, z);
    m.rotation.y = ry;
    this.root.add(m);
    this.addCollider(x, 0, z, 0.6, 0.85, 3, ry);
  }

  hedgehog(x, z) {
    const g = this.group(x, 0.62, z, Math.random() * Math.PI);
    const mat = this.mat('hedgehog', { map: TX.paintedMetalTexture(0x4a3428), metalness: 0.6, roughness: 0.7 });
    for (let i = 0; i < 3; i++) {
      const b = this.box(g, 1.7, 0.12, 0.12, mat, 0, 0, 0);
      b.rotation.set(0, (i * Math.PI * 2) / 3, 0.62);
    }
    this.addCollider(x, 0, z, 1.2, 1.25, 1.2);
  }

  barrel(x, z, color) {
    const g = this.group(x, 0, z, Math.random() * Math.PI);
    const mat = this.mat(`barrel-${color}`, { map: TX.paintedMetalTexture(color), metalness: 0.5, roughness: 0.6 });
    const ring = this.mat('barrel-ring', { color: 0x2a2724, metalness: 0.6, roughness: 0.5 });
    this.cyl(g, 0.3, 0.9, 14, mat, 0, 0.45, 0);
    for (const y of [0.25, 0.65]) this.cyl(g, 0.31, 0.04, 14, ring, 0, y, 0);
    this.addCollider(x, 0, z, 0.6, 0.9, 0.6);
    return g;
  }

  /** Bidón con fuego: luz cálida parpadeante (no es neón, es ambiente). */
  fireBarrel(x, z) {
    const g = this.barrel(x, z, COLORS.rust);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: getGlowTexture(), color: 0xff8a3a, blending: THREE.AdditiveBlending,
      depthWrite: false, transparent: true,
    }));
    sprite.position.set(0, 1.15, 0);
    sprite.scale.setScalar(1.1);
    g.add(sprite);
    const light = new THREE.PointLight(0xff8a3a, 6, 14, 1.5);
    light.position.set(0, 1.4, 0);
    g.add(light);
    this.fires.push({ sprite, light, seed: Math.random() * 10, pos: new THREE.Vector3(x, 1.2, z) });
  }

  crate(x, y, z, s, ry) {
    const g = this.group(x, y, z, ry);
    this.box(g, s, s, s, this.mat('wood', { map: TX.woodTexture() }), 0, s / 2, 0);
    this.addCollider(x, y, z, s, s, s, ry);
  }

  watchtower(x, z) {
    const ry = Math.atan2(-x, -z); // el frontal (+Z local) mira al centro
    const g = this.group(x, 0, z, ry);
    const wood = this.mat('wood', { map: TX.woodTexture() });
    const metal = this.mat('towerMetal', { map: TX.paintedMetalTexture(0x4a4c40), metalness: 0.4, roughness: 0.7 });
    const s = 1.2, H = 6;
    const P = (px, py, pz) => new THREE.Vector3(px, py, pz);

    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) this.box(g, 0.22, H, 0.22, metal, sx * s, H / 2, sz * s);
    // Riostras en X en cada cara
    const faces = [[[-s, -s], [s, -s]], [[s, -s], [s, s]], [[s, s], [-s, s]], [[-s, s], [-s, -s]]];
    for (const [[ax, az], [bx, bz]] of faces) {
      for (const [y0, y1] of [[0.3, 3], [3, 5.8]]) {
        this.beam(g, P(ax, y0, az), P(bx, y1, bz), 0.08, metal);
        this.beam(g, P(bx, y0, bz), P(ax, y1, az), 0.08, metal);
      }
    }
    // Plataforma, parapeto y techo
    this.box(g, 3.2, 0.2, 3.2, wood, 0, H + 0.1, 0);
    this.box(g, 3.2, 0.9, 0.08, wood, 0, H + 0.65, -1.56);
    this.box(g, 0.08, 0.9, 3.2, wood, -1.56, H + 0.65, 0);
    this.box(g, 0.08, 0.9, 3.2, wood, 1.56, H + 0.65, 0);
    this.box(g, 3.2, 0.08, 0.08, metal, 0, H + 1.0, 1.56);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) this.box(g, 0.1, 1.7, 0.1, metal, sx * 1.5, H + 1.05, sz * 1.5);
    const roof = this.box(g, 3.6, 0.12, 3.6, metal, 0, H + 1.95, 0);
    roof.rotation.x = 0.06;
    // Escalera trasera
    for (const lx of [-0.3, 0.3]) this.box(g, 0.06, H, 0.06, metal, lx, H / 2, -s - 0.25);
    for (let y = 0.4; y < H; y += 0.45) this.box(g, 0.6, 0.04, 0.04, metal, 0, y, -s - 0.25);

    // Foco
    const lamp = this.box(g, 0.36, 0.3, 0.4, metal, 0.9, H + 1.3, 1.35);
    lamp.rotation.x = 0.35;
    const lens = new THREE.Mesh(
      new THREE.CircleGeometry(0.14, 16),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.2, 2), toneMapped: false })
    );
    lens.position.set(0, 0, 0.21);
    lens.userData.noCast = true;
    lamp.add(lens);

    g.updateMatrixWorld(true);
    const L = CONFIG.lighting;
    const spot = new THREE.SpotLight(L.floodColor, L.floodIntensity, 60, 0.42, 0.6, 1.2);
    lamp.getWorldPosition(spot.position);
    spot.target.position.set(x * 0.15, 0, z * 0.15);
    this.scene.add(spot, spot.target);

    // Colisiones: patas y plataforma
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const wp = g.localToWorld(P(sx * s, 0, sz * s));
      this.addCollider(wp.x, 0, wp.z, 0.3, H, 0.3);
    }
    this.addCollider(x, H, z, 3.3, 1.2, 3.3, ry);
  }

  truck(x, z, ry) {
    const g = this.group(x, 0, z, ry);
    const body = this.mat('vehicle-olive', { map: TX.paintedMetalTexture(COLORS.olive), metalness: 0.4, roughness: 0.6 });
    const dark = this.mat('vehicle-dark', { color: 0x262622, metalness: 0.5, roughness: 0.6 });
    const glass = this.mat('glass', { color: COLORS.glass, metalness: 0.6, roughness: 0.15 });
    const rubber = this.mat('rubber', { color: COLORS.rubber, roughness: 0.95 });
    const canvas = this.mat('canvas', { color: 0x5d5f3e, roughness: 1, side: THREE.DoubleSide });

    this.box(g, 2.2, 0.4, 6.8, dark, 0, 0.85, 0);           // chasis
    this.box(g, 2.3, 1.5, 1.9, body, 0, 1.8, 1.7);          // cabina
    this.box(g, 2.1, 0.8, 1.0, body, 0, 1.45, 3.0);         // capó
    this.box(g, 2.0, 0.6, 0.05, glass, 0, 2.15, 2.66);      // parabrisas
    this.box(g, 1.6, 0.6, 0.05, dark, 0, 1.4, 3.52);        // rejilla
    this.box(g, 2.3, 0.15, 4.2, body, 0, 1.15, -1.3);       // caja
    for (const sx of [-1.11, 1.11]) this.box(g, 0.08, 0.6, 4.2, body, sx, 1.5, -1.3);
    this.box(g, 2.3, 0.6, 0.08, body, 0, 1.5, -3.4);
    // Lona: medio tubo a lo largo del camión
    const cover = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 4.2, 16, 1, true, -Math.PI / 2, Math.PI), canvas);
    cover.rotation.x = Math.PI / 2;
    cover.position.set(0, 1.8, -1.3);
    g.add(cover);
    // Ruedas
    const wheelGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.35, 16).rotateZ(Math.PI / 2);
    for (const wz of [2.4, -0.8, -2.5]) {
      for (const sx of [-1.05, 1.05]) {
        const w = new THREE.Mesh(wheelGeo, rubber);
        w.position.set(sx, 0.5, wz);
        g.add(w);
      }
    }
    this.addCollider(x, 0, z, 2.4, 3, 7, ry);
  }

  jeep(x, z, ry) {
    const g = this.group(x, 0, z, ry);
    g.rotation.z = 0.04; // rueda pinchada
    const body = this.mat('vehicle-sand', { map: TX.paintedMetalTexture(COLORS.sand), metalness: 0.4, roughness: 0.6 });
    const dark = this.mat('vehicle-dark', { color: 0x262622, metalness: 0.5, roughness: 0.6 });
    const glass = this.mat('glass', { color: COLORS.glass, metalness: 0.6, roughness: 0.15 });
    const rubber = this.mat('rubber', { color: COLORS.rubber, roughness: 0.95 });

    this.box(g, 1.8, 0.7, 3.6, body, 0, 0.85, 0);
    this.box(g, 1.7, 0.25, 1.2, body, 0, 1.3, 1.1);
    this.box(g, 1.7, 0.6, 0.05, glass, 0, 1.55, 0.45);
    for (const sx of [-0.45, 0.45]) this.box(g, 0.5, 0.5, 0.5, dark, sx, 1.3, -0.4);
    // Barra antivuelco
    this.beam(g, new THREE.Vector3(-0.85, 1.2, -0.9), new THREE.Vector3(-0.85, 2.0, -0.9), 0.07, dark);
    this.beam(g, new THREE.Vector3(0.85, 1.2, -0.9), new THREE.Vector3(0.85, 2.0, -0.9), 0.07, dark);
    this.beam(g, new THREE.Vector3(-0.85, 2.0, -0.9), new THREE.Vector3(0.85, 2.0, -0.9), 0.07, dark);
    const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.3, 16).rotateZ(Math.PI / 2);
    for (const wz of [1.15, -1.15]) {
      for (const sx of [-0.92, 0.92]) {
        const w = new THREE.Mesh(wheelGeo, rubber);
        w.position.set(sx, 0.42, wz);
        g.add(w);
      }
    }
    const spare = new THREE.Mesh(wheelGeo, rubber);
    spare.rotation.set(0, Math.PI / 2, 0);
    spare.position.set(0, 1.1, -1.95);
    g.add(spare);
    this.addCollider(x, 0, z, 1.9, 1.6, 4.1, ry);
  }

  // =============================================================
  //  Iluminación de atardecer
  // =============================================================
  buildLights() {
    const L = CONFIG.lighting;
    this.scene.add(new THREE.HemisphereLight(L.hemiSky, L.hemiGround, L.hemiIntensity));

    const sun = new THREE.DirectionalLight(L.sunColor, L.sunIntensity);
    sun.position.copy(this.sunDir).multiplyScalar(60);
    sun.target.position.set(0, 0, 0);
    if (CONFIG.render.shadows) {
      sun.castShadow = true;
      sun.shadow.mapSize.set(CONFIG.render.shadowMapSize, CONFIG.render.shadowMapSize);
      const cam = sun.shadow.camera;
      cam.left = -40; cam.right = 40; cam.top = 40; cam.bottom = -40;
      cam.near = 1; cam.far = 140;
      sun.shadow.bias = -0.0004;
      sun.shadow.normalBias = 0.03;
    }
    this.scene.add(sun, sun.target);
  }

  /** Animación ambiental: el fuego parpadea. */
  update(dt) {
    this.time += dt;
    for (const f of this.fires) {
      const t = this.time * 12 + f.seed;
      const k = 0.8 + Math.sin(t) * 0.1 + Math.sin(t * 2.7) * 0.08 + Math.random() * 0.06;
      f.light.intensity = 6 * k;
      f.sprite.scale.setScalar(1.1 * k);
    }
  }

  // =============================================================
  //  Consultas de colisión
  // =============================================================

  /**
   * Saca un círculo (plano XZ) de muros y obstáculos.
   * Solo cuenta los obstáculos que solapan en altura con [feetY, feetY + height].
   */
  resolveCircle(pos, radius, feetY = 0, height = 1.8) {
    const lim = this.half - radius;
    pos.x = Math.max(-lim, Math.min(lim, pos.x));
    pos.z = Math.max(-lim, Math.min(lim, pos.z));

    for (const b of this.colliders) {
      if (b.maxY <= feetY + 0.05 || b.minY >= feetY + height) continue;
      const cx = Math.max(b.minX, Math.min(pos.x, b.maxX));
      const cz = Math.max(b.minZ, Math.min(pos.z, b.maxZ));
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= radius * radius) continue;

      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        pos.x += (dx / d) * (radius - d);
        pos.z += (dz / d) * (radius - d);
      } else {
        // El centro está dentro: salimos por el lado más cercano
        const left = pos.x - b.minX, right = b.maxX - pos.x;
        const top = pos.z - b.minZ, bottom = b.maxZ - pos.z;
        const m = Math.min(left, right, top, bottom);
        if (m === left) pos.x = b.minX - radius;
        else if (m === right) pos.x = b.maxX + radius;
        else if (m === top) pos.z = b.minZ - radius;
        else pos.z = b.maxZ + radius;
      }
    }
  }

  /** ¿Hay algún obstáculo en el cilindro (círculo XZ, alturas minY..maxY)? Sirve para el techo al levantarse. */
  isSpaceBlocked(pos, radius, minY, maxY) {
    for (const b of this.colliders) {
      if (b.maxY <= minY || b.minY >= maxY) continue;
      const cx = Math.max(b.minX, Math.min(pos.x, b.maxX));
      const cz = Math.max(b.minZ, Math.min(pos.z, b.maxZ));
      const dx = pos.x - cx, dz = pos.z - cz;
      if (dx * dx + dz * dz < radius * radius) return true;
    }
    return false;
  }

  /** Altura del suelo bajo un círculo (permite subirse a sacos y cajas). */
  groundHeightAt(pos, radius, feetY) {
    let ground = 0;
    for (const b of this.colliders) {
      if (b.maxY > feetY + 0.35 || b.maxY <= ground) continue; // demasiado alto para pisarlo
      const cx = Math.max(b.minX, Math.min(pos.x, b.maxX));
      const cz = Math.max(b.minZ, Math.min(pos.z, b.maxZ));
      const dx = pos.x - cx, dz = pos.z - cz;
      if (dx * dx + dz * dz < radius * radius) ground = b.maxY;
    }
    return ground;
  }

  /** ¿Está un punto dentro de algo sólido? (para las balas enemigas) */
  pointBlocked(p) {
    if (p.y < 0 || Math.abs(p.x) > this.half || Math.abs(p.z) > this.half) {
      return p.y < CONFIG.arena.wallHeight;
    }
    for (const b of this.colliders) {
      if (p.x > b.minX && p.x < b.maxX && p.y > b.minY && p.y < b.maxY && p.z > b.minZ && p.z < b.maxZ) return true;
    }
    return false;
  }

  /** ¿Hay un obstáculo entre a y b? (línea de visión de los enemigos) */
  segmentBlocked(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    for (const c of this.colliders) {
      let tmin = 0, tmax = 1;
      const axes = [[a.x, dx, c.minX, c.maxX], [a.y, dy, c.minY, c.maxY], [a.z, dz, c.minZ, c.maxZ]];
      let hit = true;
      for (const [o, d, mn, mx] of axes) {
        if (Math.abs(d) < 1e-8) {
          if (o < mn || o > mx) { hit = false; break; }
        } else {
          let t1 = (mn - o) / d, t2 = (mx - o) / d;
          if (t1 > t2) [t1, t2] = [t2, t1];
          tmin = Math.max(tmin, t1);
          tmax = Math.min(tmax, t2);
          if (tmin > tmax) { hit = false; break; }
        }
      }
      if (hit) return true;
    }
    return false;
  }
}
