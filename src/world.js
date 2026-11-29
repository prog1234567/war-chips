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
    this.towerLights = [];
    this.sunLight = null;
    this.godrayGroup = null;
    this.skyMat = null;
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
    this.buildGodrays();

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
  addCollider(x, y, z, w, h, d, ry = 0, surface = 'concrete') {
    const c = Math.abs(Math.cos(ry)), s = Math.abs(Math.sin(ry));
    const ex = (w * c + d * s) / 2, ez = (w * s + d * c) / 2;
    this.colliders.push({ minX: x - ex, maxX: x + ex, minY: y, maxY: y + h, minZ: z - ez, maxZ: z + ez });

    const m = new THREE.Mesh(this.unitBox, this.hiddenMat);
    m.scale.set(w, h, d);
    m.position.set(x, y + h / 2, z);
    m.rotation.y = ry;
    m.userData.surface = surface;
    this.colliderGroup.add(m);
    this.solidMeshes.push(m);
  }

  /** Genera un mapa de entorno procedural (cielo + sol bajo + suelo) para reflejos PBR. */
  initEnvMap(renderer) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const geo = new THREE.SphereGeometry(20, 24, 16);
    const pos = geo.attributes.position;
    const cols = [];
    const top = new THREE.Color(0x283552);
    const mid = new THREE.Color(0xd28b54);
    const low = new THREE.Color(0x3a2e23);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 20;
      if (y > 0) c.copy(mid).lerp(top, Math.pow(y, 0.55));
      else c.copy(mid).lerp(low, Math.min(1, -y * 3));
      cols.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    envScene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));

    // Disco solar brillante en el envMap para reflejos especulares en charcos y metales
    const sunDisc = new THREE.Mesh(
      new THREE.SphereGeometry(2.2, 12, 8),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(4.5, 3.0, 1.6) })
    );
    sunDisc.position.copy(this.sunDir).multiplyScalar(16);
    envScene.add(sunDisc);

    const rt = pmrem.fromScene(envScene, 0.04);
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = 0.72;
    geo.dispose();
    sunDisc.geometry.dispose();
    sunDisc.material.dispose();
    pmrem.dispose();
  }

  // =============================================================
  //  Cielo de atardecer procedural (nubes + estrellas + sol)
  // =============================================================
  buildSky() {
    const R = 400;
    const geo = new THREE.SphereGeometry(R, 36, 20);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: this.sunDir.clone() },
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
        varying vec3 vDir;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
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
          for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p *= 2.05;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 d = normalize(vDir);
          float y = d.y;
          vec3 top = vec3(0.08, 0.11, 0.21);
          vec3 mid = vec3(0.76, 0.45, 0.25);
          vec3 low = vec3(0.28, 0.21, 0.16);
          vec3 col = y > 0.0
            ? mix(mid, top, pow(y, 0.52))
            : mix(mid, low, min(1.0, -y * 5.0));

          // Resplandor solar
          float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
          col += vec3(1.0, 0.62, 0.30) * pow(sunDot, 10.0) * 0.55;
          col += vec3(1.4, 1.0, 0.65) * smoothstep(0.996, 0.9995, sunDot) * 1.4;

          // Estrellas sutiles en el cenit
          if (y > 0.18) {
            vec2 starUv = d.xz / (y + 0.35) * 95.0;
            vec2 sid = floor(starUv);
            float h = hash(sid);
            if (h > 0.986) {
              vec2 f = fract(starUv) - 0.5;
              float dist = length(f);
              float twinkle = 0.65 + 0.35 * sin(uTime * 2.5 + h * 120.0);
              float star = smoothstep(0.22, 0.0, dist) * twinkle * smoothstep(0.18, 0.55, y);
              col += vec3(0.9, 0.95, 1.0) * star * 0.9;
            }
          }

          // Nubes procedurales con FBM
          if (y > 0.02) {
            vec2 cuv = d.xz / (y + 0.18) * 1.35 + vec2(uTime * 0.008, uTime * 0.004);
            float c = fbm(cuv);
            float cloud = smoothstep(0.46, 0.78, c) * smoothstep(0.02, 0.22, y);
            vec3 cloudDark = vec3(0.24, 0.21, 0.26);
            vec3 cloudLit = vec3(0.98, 0.68, 0.44);
            vec3 cloudCol = mix(cloudDark, cloudLit, 0.35 + 0.65 * pow(sunDot, 2.0));
            col = mix(col, cloudCol, cloud * 0.72);
          }

          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    const sky = new THREE.Mesh(geo, this.skyMat);
    sky.renderOrder = -1;
    this.scene.add(sky);
  }

  // =============================================================
  //  Suelo de asfalto con charcos húmedos + marcas pintadas
  // =============================================================
  buildGround() {
    const size = CONFIG.arena.size;
    const pbr = TX.asphaltPBR();
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      this.mat('asphalt', {
        map: pbr.map,
        normalMap: pbr.normalMap,
        normalScale: new THREE.Vector2(0.8, 0.8),
        roughnessMap: pbr.roughnessMap,
        roughness: 1.0,
        metalness: 0.08,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.userData.noCast = true;
    floor.userData.surface = 'concrete';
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

    const cpbr = TX.concretePBR(size / 4, 1);
    const wallMat = new THREE.MeshStandardMaterial({
      map: cpbr.map,
      normalMap: cpbr.normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughnessMap: cpbr.roughnessMap,
      roughness: 1.0,
    });

    const o = half + T / 2;
    for (const [x, z, w, d] of [
      [0, -o, size + T * 2, T], [0, o, size + T * 2, T],
      [-o, 0, T, size], [o, 0, T, size],
    ]) {
      const wall = this.box(this.root, w, H, d, wallMat, x, H / 2, z);
      wall.userData.surface = 'concrete';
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
    const gpbr = TX.containerPBR(COLORS.olive);
    const gateMat = this.mat('gate', {
      map: gpbr.map, normalMap: gpbr.normalMap, roughnessMap: gpbr.roughnessMap, metalnessMap: gpbr.metalnessMap,
      metalness: 1.0, roughness: 1.0,
    });
    const cpbr2 = TX.concretePBR();
    const concrete = this.mat('concrete', {
      map: cpbr2.map, normalMap: cpbr2.normalMap, roughnessMap: cpbr2.roughnessMap, roughness: 1.0,
    });
    this.box(this.root, 2.6, 3.8, 0.15, gateMat, -1.35, 1.9, -half + 0.08);
    this.box(this.root, 2.6, 3.8, 0.15, gateMat, 1.35, 1.9, -half + 0.08);
    for (const x of [-3.1, 3.1]) {
      this.box(this.root, 0.7, H + 0.6, 0.8, concrete, x, (H + 0.6) / 2, -half + 0.2);
      this.addCollider(x, 0, -half + 0.2, 0.7, H + 0.6, 0.8, 0, 'concrete');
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
    const pbr = TX.containerPBR(color);
    const mat = this.mat(`container-${color}`, {
      map: pbr.map, normalMap: pbr.normalMap, roughnessMap: pbr.roughnessMap, metalnessMap: pbr.metalnessMap,
      metalness: 1.0, roughness: 1.0,
    });
    const dark = this.mat(`container-dark-${color}`, { color: new THREE.Color(color).multiplyScalar(0.6), metalness: 0.45, roughness: 0.6 });
    this.box(g, L, H, W, mat, 0, H / 2, 0);
    // Puertas con barras de cierre
    this.box(g, 0.06, H * 0.94, W * 0.94, dark, L / 2 + 0.02, H / 2, 0);
    for (const zz of [-0.8, -0.3, 0.3, 0.8]) this.box(g, 0.05, H * 0.9, 0.05, dark, L / 2 + 0.07, H / 2, zz);
    // Refuerzos de las esquinas
    for (const xx of [-L / 2, L / 2]) {
      for (const zz of [-W / 2, W / 2]) this.box(g, 0.14, H, 0.14, dark, xx, H / 2, zz);
    }
    this.addCollider(x, y, z, L + 0.2, H, W, ry, 'metal');
  }

  sandbags(x, z, length, ry, rows = 3) {
    const g = this.group(x, 0, z, ry);
    const bagGeo = this.bagGeo || (this.bagGeo = new THREE.SphereGeometry(0.5, 10, 6).scale(0.62, 0.34, 0.38));
    const bpbr = TX.burlapPBR();
    const mat = this.mat('burlap', { map: bpbr.map, normalMap: bpbr.normalMap, roughnessMap: bpbr.roughnessMap, roughness: 1.0 });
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
    const cpbr = TX.concretePBR();
    const m = new THREE.Mesh(this.jerseyGeo, this.mat('jersey', {
      map: cpbr.map, normalMap: cpbr.normalMap, roughnessMap: cpbr.roughnessMap, color: 0xc4beb2, roughness: 1.0,
    }));
    m.position.set(x, 0, z);
    m.rotation.y = ry;
    this.root.add(m);
    this.addCollider(x, 0, z, 0.6, 0.85, 3, ry, 'concrete');
  }

  hedgehog(x, z) {
    const g = this.group(x, 0.62, z, Math.random() * Math.PI);
    const hpbr = TX.paintedMetalPBR(0x4a3428);
    const mat = this.mat('hedgehog', {
      map: hpbr.map, normalMap: hpbr.normalMap, roughnessMap: hpbr.roughnessMap, metalnessMap: hpbr.metalnessMap,
      metalness: 1.0, roughness: 1.0,
    });
    for (let i = 0; i < 3; i++) {
      const b = this.box(g, 1.7, 0.12, 0.12, mat, 0, 0, 0);
      b.rotation.set(0, (i * Math.PI * 2) / 3, 0.62);
    }
    this.addCollider(x, 0, z, 1.2, 1.25, 1.2, 0, 'metal');
  }

  barrel(x, z, color) {
    const g = this.group(x, 0, z, Math.random() * Math.PI);
    const bpbr = TX.paintedMetalPBR(color);
    const mat = this.mat(`barrel-${color}`, {
      map: bpbr.map, normalMap: bpbr.normalMap, roughnessMap: bpbr.roughnessMap, metalnessMap: bpbr.metalnessMap,
      metalness: 1.0, roughness: 1.0,
    });
    const ring = this.mat('barrel-ring', { color: 0x2a2724, metalness: 0.6, roughness: 0.5 });
    this.cyl(g, 0.3, 0.9, 14, mat, 0, 0.45, 0);
    for (const y of [0.25, 0.65]) this.cyl(g, 0.31, 0.04, 14, ring, 0, y, 0);
    this.addCollider(x, 0, z, 0.6, 0.9, 0.6, 0, 'metal');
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
    const wpbr = TX.woodPBR();
    this.box(g, s, s, s, this.mat('wood', { map: wpbr.map, normalMap: wpbr.normalMap, roughnessMap: wpbr.roughnessMap, roughness: 1.0 }), 0, s / 2, 0);
    this.addCollider(x, y, z, s, s, s, ry, 'concrete');
  }

  watchtower(x, z) {
    const ry = Math.atan2(-x, -z); // el frontal (+Z local) mira al centro
    const g = this.group(x, 0, z, ry);
    const wpbr = TX.woodPBR();
    const wood = this.mat('wood', { map: wpbr.map, normalMap: wpbr.normalMap, roughnessMap: wpbr.roughnessMap, roughness: 1.0 });
    const mpbr = TX.paintedMetalPBR(0x4a4c40);
    const metal = this.mat('towerMetal', {
      map: mpbr.map, normalMap: mpbr.normalMap, roughnessMap: mpbr.roughnessMap, metalnessMap: mpbr.metalnessMap,
      metalness: 1.0, roughness: 1.0,
    });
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
    if (this.towerLights.length === 0) {
      spot.shadow.mapSize.set(1024, 1024);
      spot.shadow.camera.near = 2;
      spot.shadow.camera.far = 55;
      spot.shadow.bias = -0.0008;
    }
    this.towerLights.push(spot);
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
    const tpbr = TX.paintedMetalPBR(COLORS.olive);
    const body = this.mat('vehicle-olive', {
      map: tpbr.map, normalMap: tpbr.normalMap, roughnessMap: tpbr.roughnessMap, metalnessMap: tpbr.metalnessMap,
      metalness: 1.0, roughness: 1.0,
    });
    const dark = this.mat('vehicle-dark', { color: 0x262622, metalness: 0.5, roughness: 0.6 });
    const glass = this.mat('glass', { color: COLORS.glass, metalness: 0.8, roughness: 0.1 });
    const rubber = this.mat('rubber', { color: COLORS.rubber, roughness: 0.95 });
    const bpbr = TX.burlapPBR();
    const canvas = this.mat('canvas', { map: bpbr.map, normalMap: bpbr.normalMap, color: 0x6b6d47, roughness: 0.95, side: THREE.DoubleSide });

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
    this.addCollider(x, 0, z, 2.4, 3, 7, ry, 'metal');
  }

  jeep(x, z, ry) {
    const g = this.group(x, 0, z, ry);
    g.rotation.z = 0.04; // rueda pinchada
    const jpbr = TX.paintedMetalPBR(COLORS.sand);
    const body = this.mat('vehicle-sand', {
      map: jpbr.map, normalMap: jpbr.normalMap, roughnessMap: jpbr.roughnessMap, metalnessMap: jpbr.metalnessMap,
      metalness: 1.0, roughness: 1.0,
    });
    const dark = this.mat('vehicle-dark', { color: 0x262622, metalness: 0.5, roughness: 0.6 });
    const glass = this.mat('glass', { color: COLORS.glass, metalness: 0.8, roughness: 0.1 });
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
    this.addCollider(x, 0, z, 1.9, 1.6, 4.1, ry, 'metal');

    // Fuego y humo en el capó del jeep averiado
    const hoodWorld = new THREE.Vector3(0, 1.48, 1.15).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry).add(new THREE.Vector3(x, 0, z));
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: getGlowTexture(), color: 0xff7a28, blending: THREE.AdditiveBlending,
      depthWrite: false, transparent: true,
    }));
    sprite.position.set(0, 1.55, 1.15);
    sprite.scale.setScalar(0.9);
    sprite.userData.noCast = true;
    g.add(sprite);
    const light = new THREE.PointLight(0xff7a28, 4, 10, 1.5);
    light.position.set(0, 1.75, 1.15);
    g.add(light);
    this.fires.push({ sprite, light, seed: Math.random() * 10, pos: hoodWorld, baseScale: 0.9, baseIntensity: 4 });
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
    sun.castShadow = CONFIG.render.shadows;
    sun.shadow.mapSize.set(CONFIG.render.shadowMapSize, CONFIG.render.shadowMapSize);
    const cam = sun.shadow.camera;
    cam.left = -38; cam.right = 38; cam.top = 38; cam.bottom = -38;
    cam.near = 1; cam.far = 140;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    this.sunLight = sun;
    this.scene.add(sun, sun.target);
  }

  /** Rayos de luz volumétricos falsos (godrays) desde el sol bajo y las torres. */
  buildGodrays() {
    this.godrayGroup = new THREE.Group();
    const rayMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(0xffb470) },
        uOpacity: { value: 0.085 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mv.xyz;
          vNormalView = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        void main() {
          float fadeLen = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
          float fresnel = pow(abs(dot(normalize(vNormalView), normalize(vViewPos))), 1.8);
          gl_FragColor = vec4(uColor, uOpacity * fadeLen * fresnel);
        }`,
    });

    const coneGeo = new THREE.CylinderGeometry(1.4, 7.5, 42, 16, 1, true);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.sunDir.clone());
    for (const [rx, ry, rz] of [[-18, 12, -22], [2, 11, -18], [16, 12, -14]]) {
      const m = new THREE.Mesh(coneGeo, rayMat);
      m.position.set(rx, ry, rz);
      m.quaternion.copy(q);
      m.userData.noCast = true;
      this.godrayGroup.add(m);
    }
    this.scene.add(this.godrayGroup);
  }

  /** Aplica el preset de calidad gráfica a luces, sombras y godrays. */
  setQuality(preset) {
    if (this.sunLight) {
      this.sunLight.castShadow = preset.shadows;
      if (preset.shadows && preset.shadowMapSize > 0 && this.sunLight.shadow.mapSize.x !== preset.shadowMapSize) {
        this.sunLight.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
        if (this.sunLight.shadow.map) {
          this.sunLight.shadow.map.dispose();
          this.sunLight.shadow.map = null;
        }
      }
    }
    if (this.towerLights[0]) {
      this.towerLights[0].castShadow = Boolean(preset.shadows && preset.towerShadows);
    }
    if (this.godrayGroup) {
      this.godrayGroup.visible = Boolean(preset.godrays);
    }
  }

  /** Animación ambiental: el fuego parpadea y las nubes se desplazan. */
  update(dt) {
    this.time += dt;
    if (this.skyMat) this.skyMat.uniforms.uTime.value = this.time;
    for (const f of this.fires) {
      const t = this.time * 12 + f.seed;
      const k = 0.8 + Math.sin(t) * 0.1 + Math.sin(t * 2.7) * 0.08 + Math.random() * 0.06;
      f.light.intensity = (f.baseIntensity ?? 6) * k;
      f.sprite.scale.setScalar((f.baseScale ?? 1.1) * k);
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
