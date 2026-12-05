// =============================================================
//  World: base militar abandonada (suelo, muros, props, luces) y
//  colisiones del escenario (AABBs 3D + mallas invisibles para raycast).
// =============================================================

import * as THREE from 'three';
import { CONFIG } from './config.js';
import * as TX from './textures.js';
import { getGlowTexture } from './effects.js';
import { getMap, pickRandomMap, pickStartMap } from './maps.js';
import { mergeStatic } from './staticBatch.js';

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
  /**
   * @param {THREE.Scene} scene
   * @param {number} [playerLevel=1] nivel del jugador: decide qué mapas pueden salir al empezar
   */
  constructor(scene, playerLevel = 1) {
    this.scene = scene;
    this.half = CONFIG.arena.size / 2;      // el interior jugable va de -half a +half
    this.colliders = [];                    // AABBs: { minX, maxX, minY, maxY, minZ, maxZ }
    this.solidMeshes = [];                  // mallas contra las que impactan las balas del jugador
    this.fires = [];
    this.towerLights = [];
    this.sunLight = null;
    this.hemiLight = null;
    this.godrayGroup = null;
    this.skyMat = null;
    this.time = 0;
    this.currentMap = pickStartMap(playerLevel);
    this.explosiveBarrels = [];
    this.lamps = [];
    this.dunes = [];                        // rampas de arena: se consultan en groundHeightAt
    this._renderer = null;
    this._envRT = null;
    this._lastPreset = null;
    this._debugColliders = false;
    // Recursos creados por el mapa actual y liberados al reconstruir.
    this._owned = { geo: new Set(), mat: new Set(), tex: new Set(), inst: new Set() };

    this.root = new THREE.Group();          // todo lo visible (proyecta sombras)
    this.colliderGroup = new THREE.Group(); // cajas invisibles para el raycast
    this.colliderGroup.visible = false;     // oculto al renderer y a SSAOPass (el Raycaster sigue impactando)
    scene.add(this.root, this.colliderGroup);

    this.unitBox = new THREE.BoxGeometry(1, 1, 1);
    this.hiddenMat = new THREE.MeshBasicMaterial({ visible: false });
    this.matCache = new Map();
    this.geoCache = new Map();
    this.sunDir = new THREE.Vector3(-0.55, 0.3, -0.78).normalize();

    this.buildSky();
    this.buildLights();
    this.rebuild(this.currentMap.id);
  }

  /** Reconstruye la arena con el mapa indicado (o uno aleatorio si no se especifica). */
  rebuild(mapId = null) {
    const map = mapId ? getMap(mapId) : pickRandomMap();
    // Liberar todo lo que creó el mapa anterior antes de vaciar el árbol.
    if (this.currentMap?.dispose) this.currentMap.dispose(this);
    else this.releaseOwned();
    this.removeTowerLights();

    this.root.clear();
    this.colliderGroup.clear();
    this.colliders.length = 0;
    this.solidMeshes.length = 0;
    this.fires.length = 0;
    this.explosiveBarrels.length = 0;
    this.lamps.length = 0;
    this.dunes.length = 0;
    this.currentMap = map;
    this.half = (map.arenaSize ?? CONFIG.arena.size) / 2;

    this.sunDir.set(...map.sunDir).normalize();
    if (this.scene.fog) {
      this.scene.fog.color.setHex(map.fogColor);
      this.scene.fog.density = map.fogDensity;
    }

    // Actualizar cielo y luces del mapa
    if (this.skyMat) {
      const s = map.sky;
      this.skyMat.uniforms.uSunDir.value.copy(this.sunDir);
      this.skyMat.uniforms.uTop.value.set(...s.top);
      this.skyMat.uniforms.uMid.value.set(...s.mid);
      this.skyMat.uniforms.uLow.value.set(...s.low);
      this.skyMat.uniforms.uSunGlow.value.set(...s.sunGlow);
      this.skyMat.uniforms.uCloudDark.value.set(...s.cloudDark);
      this.skyMat.uniforms.uCloudLit.value.set(...s.cloudLit);
      this.skyMat.uniforms.uStarIntensity.value = s.starIntensity;
      this.skyMat.uniforms.uSunSize.value = 1;
      this.skyMat.uniforms.uHalo.value = 1;
      this.skyMat.uniforms.uCloudCover.value = 0.5;
      this.skyMat.uniforms.uCloudRim.value = 0;
    }
    this.storyLook = null; // el mapa de la historia lo vuelve a crear en build()
    this.storyNight = false;
    if (this.hemiLight && this.sunLight) {
      const L = map.lighting;
      this.hemiLight.color.setHex(L.hemiSky);
      this.hemiLight.groundColor.setHex(L.hemiGround);
      this.hemiLight.intensity = L.hemiIntensity;
      this.sunLight.color.setHex(L.sunColor);
      this.sunLight.intensity = L.sunIntensity;
      this.sunLight.position.copy(this.sunDir).multiplyScalar(60);
    }
    if (this._renderer) {
      this.initEnvMap(this._renderer);
    }

    this.buildGround();
    this.buildWalls();
    this.buildLayout();
    this.buildGodrays();

    this.root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = !o.userData.noCast;
      o.receiveShadow = true;
    });

    // Agrupado estático: cientos de piezas sueltas → una llamada de dibujo por material.
    // El suelo y los muros se quedan como están porque reciben los raycast del arma.
    this.batchStats = mergeStatic(this.root, {
      exclude: new Set(this.solidMeshes),
      onGeometry: (g) => this.trackGeo(g),
    });

    if (this._lastPreset) {
      this.setQuality(this._lastPreset);
    }
    return map;
  }

  /**
   * Carga un mapa aleatorio distinto al actual y devuelve su definición.
   * @param {string[]|null} allowedIds ids permitidos (p. ej. los desbloqueados); null = todos
   */
  loadRandomMap(allowedIds = null) {
    return this.rebuild(pickRandomMap(allowedIds).id);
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

  /** Material básico compartido (luces, cristales, halos). */
  basicMat(key, params) {
    if (!this.matCache.has(key)) {
      this.matCache.set(key, new THREE.MeshBasicMaterial({ ...params }));
    }
    return this.matCache.get(key);
  }

  /** Material para líneas (cables, alambradas). */
  lineMat(key, params) {
    if (!this.matCache.has(key)) {
      this.matCache.set(key, new THREE.LineBasicMaterial({ ...params }));
    }
    return this.matCache.get(key);
  }

  boxGeo(w, h, d) {
    const key = `${w}|${h}|${d}`;
    if (!this.geoCache.has(key)) this.geoCache.set(key, new THREE.BoxGeometry(w, h, d));
    return this.geoCache.get(key);
  }

  /** Geometría compartida con clave (esferas, cilindros, conos...). */
  geo(key, factory) {
    if (!this.geoCache.has(key)) this.geoCache.set(key, factory());
    return this.geoCache.get(key);
  }

  /** Marca una geometría/material/textura/instancedMesh como propiedad del mapa actual. */
  trackGeo(geo) { this._owned.geo.add(geo); return geo; }
  trackMat(mat) { this._owned.mat.add(mat); return mat; }
  trackTex(tex) { this._owned.tex.add(tex); return tex; }
  trackInst(inst) { this._owned.inst.add(inst); return inst; }

  /** Libera geometrías, materiales, texturas e InstancedMesh creados por el mapa actual. */
  releaseOwned() {
    for (const im of this._owned.inst) im.dispose?.();
    for (const g of this._owned.geo) g.dispose();
    for (const m of this._owned.mat) m.dispose();
    for (const t of this._owned.tex) t.dispose();
    for (const l of this.lamps) l.light?.dispose?.();
    for (const f of this.fires) f.light?.dispose?.();
    this._owned.inst.clear();
    this._owned.geo.clear();
    this._owned.mat.clear();
    this._owned.tex.clear();
  }

  /** Quita del árbol de escena los focos de las torres (no cuelgan de root). */
  removeTowerLights() {
    for (const spot of this.towerLights) {
      this.scene.remove(spot, spot.target);
      spot.dispose?.();
    }
    this.towerLights.length = 0;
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
    const m = new THREE.Mesh(this.geo(`cyl|${r}|${h}|${seg}`, () => new THREE.CylinderGeometry(r, r, h, seg)), mat);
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
    const hw = w / 2, hd = d / 2;
    const c = Math.cos(ry), s = Math.sin(ry);
    const ex = hw * Math.abs(c) + hd * Math.abs(s), ez = hw * Math.abs(s) + hd * Math.abs(c);
    const box = { minX: x - ex, maxX: x + ex, minY: y, maxY: y + h, minZ: z - ez, maxZ: z + ez, active: true, obb: null };
    // Si está girado (no múltiplo de 90°) guardamos el rectángulo exacto: así no hay colisiones fantasma en las esquinas.
    const q = Math.PI / 2;
    const rem = ((ry % q) + q) % q;
    if (Math.min(rem, q - rem) > 0.01) box.obb = { cx: x, cz: z, hx: hw, hz: hd, c, s };
    this.colliders.push(box);

    const m = new THREE.Mesh(this.unitBox, this._debugColliders ? this._debugMat() : this.hiddenMat);
    m.scale.set(w, h, d);
    m.position.set(x, y + h / 2, z);
    m.rotation.y = ry;
    m.userData.surface = surface;
    this.colliderGroup.add(m);
    this.solidMeshes.push(m);

    return {
      box,
      mesh: m,
      setActive: (on) => {
        box.active = Boolean(on);
        const idx = this.solidMeshes.indexOf(m);
        if (on && idx < 0) this.solidMeshes.push(m);
        else if (!on && idx >= 0) this.solidMeshes.splice(idx, 1);
      },
    };
  }

  /** Material wireframe para ver las colisiones. */
  _debugMat() {
    return this._dbgMat || (this._dbgMat = new THREE.MeshBasicMaterial({ color: 0x00ff88, wireframe: true }));
  }

  /** Muestra/oculta las cajas de colisión (útil para cazar colisiones fantasma). Ej: world.setDebugColliders(true) */
  setDebugColliders(on) {
    this._debugColliders = Boolean(on);
    this.colliderGroup.visible = this._debugColliders;
    for (const m of this.colliderGroup.children) m.material = on ? this._debugMat() : this.hiddenMat;
  }

  /** Genera un mapa de entorno procedural (cielo + sol bajo + suelo) para reflejos PBR. */
  initEnvMap(renderer) {
    this._renderer = renderer;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const geo = new THREE.SphereGeometry(20, 24, 16);
    const pos = geo.attributes.position;
    const cols = [];
    const skyCfg = this.currentMap.sky;
    const top = new THREE.Color(skyCfg.envTop);
    const mid = new THREE.Color(skyCfg.envMid);
    const low = new THREE.Color(skyCfg.envLow);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 20;
      if (y > 0) c.copy(mid).lerp(top, Math.pow(y, 0.55));
      else c.copy(mid).lerp(low, Math.min(1, -y * 3));
      cols.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    envScene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));

    // Disco solar en el envMap para reflejos especulares naturales
    const sunDisc = new THREE.Mesh(
      new THREE.SphereGeometry(2.6, 12, 8),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(...skyCfg.sunGlow).multiplyScalar(1.6) })
    );
    sunDisc.position.copy(this.sunDir).multiplyScalar(16);
    envScene.add(sunDisc);

    if (this._envRT) this._envRT.dispose();
    const rt = pmrem.fromScene(envScene, 0.04);
    this._envRT = rt;
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = skyCfg.envIntensity;
    geo.dispose();
    sunDisc.geometry.dispose();
    sunDisc.material.dispose();
    pmrem.dispose();
  }

  // =============================================================
  //  Cielo procedural parametrizable por mapa (nubes + estrellas + sol)
  // =============================================================
  buildSky() {
    const R = 400;
    const geo = new THREE.SphereGeometry(R, 36, 20);
    const s = this.currentMap.sky;
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: this.sunDir.clone() },
        uTop: { value: new THREE.Vector3(...s.top) },
        uMid: { value: new THREE.Vector3(...s.mid) },
        uLow: { value: new THREE.Vector3(...s.low) },
        uSunGlow: { value: new THREE.Vector3(...s.sunGlow) },
        uCloudDark: { value: new THREE.Vector3(...s.cloudDark) },
        uCloudLit: { value: new THREE.Vector3(...s.cloudLit) },
        uStarIntensity: { value: s.starIntensity },
        // Look del Modo Historia (los valores por defecto reproducen el cielo clásico)
        uSunSize: { value: 1 },
        uHalo: { value: 1 },
        uCloudCover: { value: 0.5 },
        uCloudRim: { value: 0 },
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
        uniform float uStarIntensity;
        uniform float uSunSize;
        uniform float uHalo;
        uniform float uCloudCover;
        uniform float uCloudRim;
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
          vec3 col = y > 0.0
            ? mix(uMid, uTop, pow(y, 0.52))
            : mix(uMid, uLow, min(1.0, -y * 5.0));

          // Resplandor solar / lunar
          float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
          float discIn = 1.0 - 0.004 * uSunSize;
          col += uSunGlow * pow(sunDot, 10.0) * 0.55 * uHalo;
          col += uSunGlow * pow(sunDot, 48.0 / max(uSunSize, 0.2)) * 0.35 * max(uHalo - 1.0, 0.0);
          col += (uSunGlow * 1.35) * smoothstep(discIn, 1.0 - 0.0005 * uSunSize, sunDot) * 1.4;

          // Estrellas sutiles en el cenit
          if (uStarIntensity > 0.01 && y > 0.14) {
            vec2 starUv = d.xz / (y + 0.35) * 95.0;
            vec2 sid = floor(starUv);
            float h = hash(sid);
            if (h > 0.986) {
              vec2 f = fract(starUv) - 0.5;
              float dist = length(f);
              float twinkle = 0.65 + 0.35 * sin(uTime * 2.5 + h * 120.0);
              float star = smoothstep(0.22, 0.0, dist) * twinkle * smoothstep(0.14, 0.5, y);
              col += vec3(0.9, 0.95, 1.0) * star * uStarIntensity;
            }
          }

          // Nubes procedurales con FBM
          if (y > 0.02) {
            vec2 cuv = d.xz / (y + 0.18) * 1.35 + vec2(uTime * 0.008, uTime * 0.004);
            float c = fbm(cuv);
            float lo = 0.46 + (0.5 - uCloudCover) * 0.4;
            float cloud = smoothstep(lo, lo + 0.32, c) * smoothstep(0.02, 0.22, y);
            vec3 cloudCol = mix(uCloudDark, uCloudLit, 0.35 + 0.65 * pow(sunDot, 2.0));
            // Borde iluminado: los contornos finos de la nube brillan hacia el sol
            float rim = smoothstep(lo - 0.04, lo + 0.06, c) * (1.0 - smoothstep(lo + 0.06, lo + 0.2, c));
            cloudCol += uSunGlow * rim * pow(sunDot, 4.0) * uCloudRim * 1.2;
            col = mix(col, cloudCol, cloud * 0.72);
            // Capa alta de cirros, estirada por el viento
            if (uCloudRim > 0.0) {
              vec2 ciuv = d.xz / (y + 0.4) * vec2(0.6, 3.2) + vec2(uTime * 0.004, 0.0);
              float ci = smoothstep(0.55, 0.85, fbm(ciuv)) * smoothstep(0.08, 0.4, y);
              col = mix(col, uCloudLit * 1.05, ci * 0.28 * uCloudRim);
            }
          }

          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    const sky = new THREE.Mesh(geo, this.skyMat);
    sky.renderOrder = -1;
    this.scene.add(sky);
  }

  // =============================================================
  //  Suelo tematizado por mapa + marcas pintadas + charcos
  // =============================================================
  buildGround() {
    if (this.currentMap.buildCustomGround) {
      this.currentMap.buildCustomGround(this);
      return;
    }
    const size = this.half * 2;
    const groundKind = this.currentMap.ground;
    const pbr = groundKind === 'sand' ? TX.sandPBR()
      : groundKind === 'darkAsphalt' ? TX.darkAsphaltPBR()
      : groundKind === 'industrial' ? TX.industrialFloorPBR()
      : TX.asphaltPBR();

    const floor = new THREE.Mesh(
      this.geo(`floor|${size}`, () => new THREE.PlaneGeometry(size, size)),
      this.mat(`ground-${groundKind}`, {
        map: pbr.map,
        normalMap: pbr.normalMap,
        normalScale: new THREE.Vector2(0.8, 0.8),
        roughnessMap: pbr.roughnessMap,
        roughness: 1.0,
        metalness: groundKind === 'darkAsphalt' ? 0.16 : 0.06,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.userData.noCast = true;
    floor.userData.surface = groundKind === 'sand' ? 'sand' : 'concrete';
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

    // Marca central (helipuerto / zona de despliegue)
    if (!this.currentMap.noDeployDecals) {
      const ringColor = groundKind === 'darkAsphalt' ? 0x4df3ff : groundKind === 'sand' ? 0xc2b28a : 0xd8d0b0;
      const white = decal(ringColor, groundKind === 'darkAsphalt' ? 0.65 : 0.5);
      flat(this.geo('ring-deploy', () => new THREE.RingGeometry(4.2, 4.6, 48)), white, 0, 0);
      flat(this.geo('deploy-h', () => new THREE.PlaneGeometry(0.5, 3.2)), white, -1, 0);
      flat(this.geo('deploy-h', () => new THREE.PlaneGeometry(0.5, 3.2)), white, 1, 0);
      flat(this.geo('deploy-w', () => new THREE.PlaneGeometry(2, 0.45)), white, 0, 0);

      const lineColor = groundKind === 'darkAsphalt' ? 0xff4dd2 : 0xc9a43a;
      const accentLine = decal(lineColor, 0.45);
      if (groundKind === 'outpost' || groundKind === 'asphalt') {
        for (const x of [4, 8.5, 13, 17.5]) flat(this.geo('line-v', () => new THREE.PlaneGeometry(0.2, 7)), accentLine, x, 25);
        for (let z = -26; z < 20; z += 3) flat(this.geo('line-s', () => new THREE.PlaneGeometry(0.25, 1.6)), accentLine, -9, z);
      } else if (groundKind === 'industrial') {
        for (const x of [-18, 18]) {
          for (let z = -24; z < 24; z += 4) flat(this.geo('line-s2', () => new THREE.PlaneGeometry(0.28, 2.2)), accentLine, x, z);
        }
      } else if (groundKind === 'darkAsphalt') {
        for (let z = -26; z <= 26; z += 4) {
          flat(this.geo('line-s3', () => new THREE.PlaneGeometry(0.22, 2.0)), accentLine, -16, z);
          flat(this.geo('line-s3', () => new THREE.PlaneGeometry(0.22, 2.0)), accentLine, 16, z);
        }
      }
    }

    if (groundKind !== 'sand') {
      // Charcos húmedos individuales (no repetidos) con reflejo suave
      const puddleMat = this.mat('puddle', {
        color: 0x16181c,
        alphaMap: TX.puddleAlphaTexture(),
        roughness: 0.14,
        metalness: 0.28,
        transparent: true,
        opacity: groundKind === 'darkAsphalt' ? 0.82 : 0.7,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
      });
      const puddleGeo = this.geo('puddle', () => new THREE.PlaneGeometry(1, 1));
      for (const [px, pz, sx, sz, rot] of [
        [-6.5, 5.5, 4.2, 2.8, 0.4],
        [7.8, -6.2, 5.0, 3.4, -0.5],
        [-15.0, -12.0, 3.8, 2.6, 1.1],
        [14.5, 13.0, 4.5, 3.0, 0.2],
      ]) {
        const p = new THREE.Mesh(puddleGeo, puddleMat);
        p.rotation.set(-Math.PI / 2, 0, rot);
        p.scale.set(sx, sz, 1);
        p.position.set(px, 0.014, pz);
        p.userData.noCast = true;
        this.root.add(p);
      }
    }
  }

  // =============================================================
  //  Muros perimetrales de hormigón con alambre de espino
  // =============================================================
  buildWalls() {
    if (this.currentMap.noArenaWalls) return;
    const { size, wallHeight: H, wallThickness: T } = CONFIG.arena;
    const half = this.half;

    const cpbr = TX.concretePBR(size / 4, 1);
    const wallMat = this.mat(`wall-${this.currentMap.wallColor}`, {
      color: this.currentMap.wallColor,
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
    const posts = this.trackInst(new THREE.InstancedMesh(this.boxGeo(0.06, 1, 0.06), postMat, perSide * 4));
    const dummy = new THREE.Object3D();
    const wireMat = this.lineMat('wireLine', { color: 0x24221f });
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
        const geo = this.trackGeo(new THREE.BufferGeometry().setFromPoints(pts));
        this.root.add(new THREE.Line(geo, wireMat));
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
  //  Distribución del mapa actual
  // =============================================================
  buildLayout() {
    this.currentMap.build(this, COLORS);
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
    const mesh = this.trackInst(new THREE.InstancedMesh(bagGeo, mat, rows * per * 2));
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
    const spriteMat = this.trackMat(new THREE.SpriteMaterial({
      map: getGlowTexture(), color: 0xff8a3a, blending: THREE.AdditiveBlending,
      depthWrite: false, transparent: true,
    }));
    const sprite = new THREE.Sprite(spriteMat);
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
      this.geo('tower-lens', () => new THREE.CircleGeometry(0.14, 16)),
      this.basicMat('towerLens', { color: new THREE.Color(2.2, 2.2, 2), toneMapped: false })
    );
    lens.position.set(0, 0, 0.21);
    lens.userData.noCast = true;
    lamp.add(lens);

    g.updateMatrixWorld(true);
    // El color/intensidad del foco sale del mapa actual (con CONFIG como respaldo).
    const L = this.currentMap?.lighting ?? CONFIG.lighting;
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
    const dark = this.mat('vehicle-dark', { color: 0x2b2d28, metalness: 0.45, roughness: 0.58 });
    const steelRim = this.mat('vehicle-rim', { color: 0x5d6254, metalness: 0.65, roughness: 0.42 });
    const glass = this.mat('glass', { color: 0x1c252b, metalness: 0.75, roughness: 0.14 });
    const rubber = this.mat('rubber', { color: 0x252522, roughness: 0.88, metalness: 0.05 });
    const headlight = this.mat('headlight', { color: 0xfff0c8, emissive: 0xffd27a, emissiveIntensity: 0.5, roughness: 0.2 });
    const taillight = this.mat('taillight', { color: 0x8a1818, emissive: 0x660a0a, emissiveIntensity: 0.4, roughness: 0.3 });
    const bpbr = TX.burlapPBR();
    const canvas = this.mat('canvas', { map: bpbr.map, normalMap: bpbr.normalMap, color: 0x73764f, roughness: 0.92, side: THREE.DoubleSide });

    // Chasis y parachoques
    this.box(g, 2.15, 0.36, 6.9, dark, 0, 0.82, 0);
    this.box(g, 2.38, 0.26, 0.28, dark, 0, 0.84, 3.55);   // parachoques delantero
    this.box(g, 2.32, 0.22, 0.22, dark, 0, 0.82, -3.5);   // parachoques trasero
    // Depósitos de combustible laterales + tubo de escape
    this.cyl(g, 0.24, 1.05, 12, dark, -1.06, 0.74, 0.45).rotation.x = Math.PI / 2;
    this.cyl(g, 0.06, 1.9, 8, dark, 1.16, 1.85, 0.65);

    // Cabina, techo y capó con relieve
    this.box(g, 2.28, 1.48, 1.9, body, 0, 1.76, 1.72);
    this.box(g, 2.32, 0.12, 1.96, body, 0, 2.54, 1.72);   // visera/techo cabina
    this.box(g, 2.08, 0.78, 1.08, body, 0, 1.42, 3.04);   // capó
    this.box(g, 2.02, 0.58, 0.06, glass, 0, 2.12, 2.68);  // parabrisas
    this.box(g, 0.05, 0.54, 0.95, glass, -1.14, 2.1, 1.9); // ventanillas laterales
    this.box(g, 0.05, 0.54, 0.95, glass, 1.14, 2.1, 1.9);
    // Retrovisores y manillas
    for (const sx of [-1.24, 1.24]) {
      this.box(g, 0.06, 0.28, 0.14, dark, sx, 2.06, 2.45);
      this.box(g, 0.14, 0.04, 0.04, dark, sx * 0.95, 2.06, 2.45);
      this.box(g, 0.04, 0.06, 0.18, dark, sx * 0.94, 1.56, 1.65);
    }
    // Rejilla frontal y faros
    this.box(g, 1.5, 0.56, 0.07, dark, 0, 1.38, 3.58);
    for (const fx of [-0.88, 0.88]) {
      this.box(g, 0.22, 0.16, 0.08, headlight, fx, 1.24, 3.58);
      this.box(g, 0.22, 0.14, 0.08, taillight, fx, 0.96, -3.52);
    }
    // Guardabarros delanteros
    for (const sx of [-1.08, 1.08]) {
      this.box(g, 0.38, 0.12, 1.15, body, sx, 1.12, 2.4);
    }

    // Caja trasera con tablones laterales y lona con costillas
    this.box(g, 2.34, 0.16, 4.25, body, 0, 1.14, -1.32);
    for (const sx of [-1.13, 1.13]) this.box(g, 0.09, 0.66, 4.25, body, sx, 1.52, -1.32);
    this.box(g, 2.34, 0.66, 0.09, body, 0, 1.52, -3.42);
    const coverGeo = this.geo('truck-cover', () => new THREE.CylinderGeometry(1.14, 1.14, 4.22, 16, 1, true, -Math.PI / 2, Math.PI));
    const cover = new THREE.Mesh(coverGeo, canvas);
    cover.rotation.x = Math.PI / 2;
    cover.position.set(0, 1.84, -1.32);
    g.add(cover);
    // Arcos de refuerzo sobre la lona
    const ribGeo = this.geo('truck-rib', () => new THREE.CylinderGeometry(1.16, 1.16, 0.08, 16, 1, true, -Math.PI / 2, Math.PI));
    for (const rz of [0.65, -0.35, -1.35, -2.35, -3.3]) {
      const rib = new THREE.Mesh(ribGeo, dark);
      rib.rotation.x = Math.PI / 2;
      rib.position.set(0, 1.84, rz);
      g.add(rib);
    }

    // Ruedas con llanta metálica y buje central
    const wheelGeo = this.geo('truck-wheel', () => new THREE.CylinderGeometry(0.5, 0.5, 0.36, 18).rotateZ(Math.PI / 2));
    const rimGeo = this.geo('truck-rim', () => new THREE.CylinderGeometry(0.28, 0.28, 0.39, 14).rotateZ(Math.PI / 2));
    const hubGeo = this.geo('truck-hub', () => new THREE.CylinderGeometry(0.11, 0.11, 0.42, 10).rotateZ(Math.PI / 2));
    for (const wz of [2.4, -0.8, -2.5]) {
      for (const sx of [-1.05, 1.05]) {
        const w = new THREE.Mesh(wheelGeo, rubber);
        w.position.set(sx, 0.5, wz);
        g.add(w);
        const r = new THREE.Mesh(rimGeo, steelRim);
        r.position.set(sx, 0.5, wz);
        g.add(r);
        const h = new THREE.Mesh(hubGeo, dark);
        h.position.set(sx, 0.5, wz);
        g.add(h);
      }
    }
    this.addCollider(x, 0, z, 2.45, 2.95, 7.1, ry, 'metal');
  }

  jeep(x, z, ry) {
    const g = this.group(x, 0, z, ry);
    g.rotation.z = 0.04; // rueda pinchada
    const jpbr = TX.paintedMetalPBR(COLORS.sand);
    const body = this.mat('vehicle-sand', {
      map: jpbr.map, normalMap: jpbr.normalMap, roughnessMap: jpbr.roughnessMap, metalnessMap: jpbr.metalnessMap,
      metalness: 1.0, roughness: 1.0,
    });
    const dark = this.mat('vehicle-dark', { color: 0x2b2d28, metalness: 0.45, roughness: 0.58 });
    const steelRim = this.mat('vehicle-rim', { color: 0x5d6254, metalness: 0.65, roughness: 0.42 });
    const glass = this.mat('glass', { color: 0x1c252b, metalness: 0.75, roughness: 0.14 });
    const rubber = this.mat('rubber', { color: 0x252522, roughness: 0.88, metalness: 0.05 });

    this.box(g, 1.8, 0.7, 3.6, body, 0, 0.85, 0);
    this.box(g, 1.84, 0.18, 0.2, dark, 0, 0.58, 1.85);
    this.box(g, 1.7, 0.25, 1.2, body, 0, 1.3, 1.1);
    this.box(g, 1.7, 0.6, 0.05, glass, 0, 1.55, 0.45);
    for (const sx of [-0.45, 0.45]) this.box(g, 0.5, 0.5, 0.5, dark, sx, 1.3, -0.4);
    // Barra antivuelco
    this.beam(g, new THREE.Vector3(-0.85, 1.2, -0.9), new THREE.Vector3(-0.85, 2.0, -0.9), 0.07, dark);
    this.beam(g, new THREE.Vector3(0.85, 1.2, -0.9), new THREE.Vector3(0.85, 2.0, -0.9), 0.07, dark);
    this.beam(g, new THREE.Vector3(-0.85, 2.0, -0.9), new THREE.Vector3(0.85, 2.0, -0.9), 0.07, dark);
    const wheelGeo = this.geo('jeep-wheel', () => new THREE.CylinderGeometry(0.42, 0.42, 0.3, 16).rotateZ(Math.PI / 2));
    const rimGeo = this.geo('jeep-rim', () => new THREE.CylinderGeometry(0.24, 0.24, 0.33, 12).rotateZ(Math.PI / 2));
    for (const wz of [1.15, -1.15]) {
      for (const sx of [-0.92, 0.92]) {
        const w = new THREE.Mesh(wheelGeo, rubber);
        w.position.set(sx, 0.42, wz);
        g.add(w);
        const r = new THREE.Mesh(rimGeo, steelRim);
        r.position.set(sx, 0.42, wz);
        g.add(r);
      }
    }
    const spare = new THREE.Mesh(wheelGeo, rubber);
    spare.rotation.set(0, Math.PI / 2, 0);
    spare.position.set(0, 1.1, -1.95);
    g.add(spare);
    this.addCollider(x, 0, z, 1.9, 1.6, 4.1, ry, 'metal');

    // Fuego y humo en el capó del jeep averiado
    const hoodWorld = new THREE.Vector3(0, 1.48, 1.15).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry).add(new THREE.Vector3(x, 0, z));
    const spriteMat = this.trackMat(new THREE.SpriteMaterial({
      map: getGlowTexture(), color: 0xff7a28, blending: THREE.AdditiveBlending,
      depthWrite: false, transparent: true,
    }));
    const sprite = new THREE.Sprite(spriteMat);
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
  //  Props temáticos (ruinas, desierto, industria)
  // =============================================================
  /** Edificio derrumbado con plantas irregulares, ventanas y hierros.
   *  Colisiones por piezas (muros, losas): se puede entrar por los huecos y pasar bajo las plantas altas. */
  ruinedBuilding(x, z, ry, w = 10, h = 8, d = 6) {
    const g = this.group(x, 0, z, ry);
    g.updateMatrixWorld(true);
    const cpbr = TX.concretePBR();
    const concrete = this.mat('ruin-concrete', {
      map: cpbr.map, normalMap: cpbr.normalMap, roughnessMap: cpbr.roughnessMap, roughness: 1.0, color: 0x8d857c,
    });
    const dark = this.mat('ruin-dark', { color: 0x1c1a18, roughness: 0.95 });
    const rebar = this.mat('rebar', { color: 0x5a3a28, metalness: 0.6, roughness: 0.7 });
    const floors = 3;
    const fh = h / floors;

    // Colisión de una pieza a partir de su centro LOCAL (lx, lz), base y (local) y tamaño.
    const solid = (lx, y, lz, sw, sh, sd) => {
      const p = g.localToWorld(new THREE.Vector3(lx, 0, lz));
      this.addCollider(p.x, y, p.z, sw, sh, sd, ry, 'concrete');
    };

    for (let i = 0; i < floors; i++) {
      const y = i * fh;
      const shrink = i * 0.55;
      const wi = w - shrink;
      const di = d - shrink * 0.6;

      // Losa de planta. La de planta baja es casi suelo (0.22 < límite de paso), no hace falta colisión.
      this.box(g, wi, 0.22, di, concrete, 0, y + 0.11, 0);
      if (i > 0) solid(0, y, 0, wi, 0.22, di);

      // Muros parciales: solo colisionan los que realmente existen
      const segs = 3;
      for (let s = 0; s < segs; s++) {
        if (Math.random() < 0.25) continue;
        const sw = wi / segs;
        const sx = -wi / 2 + sw * (s + 0.5);
        const wallW = sw - 0.35, wallH = fh * 0.9;
        const zBack = -di / 2 + 0.17;
        this.box(g, wallW, wallH, 0.34, concrete, sx, y + fh * 0.45, zBack);
        solid(sx, y, zBack, wallW, wallH, 0.34);
        if (Math.random() < 0.6) {
          const zFront = di / 2 - 0.17;
          this.box(g, wallW, wallH, 0.34, concrete, sx, y + fh * 0.45, zFront);
          solid(sx, y, zFront, wallW, wallH, 0.34);
        }
      }
      // Huecos oscuros tipo ventana en la fachada (solo decorativos)
      for (let k = -1; k <= 1; k++) {
        if (Math.random() < 0.35) continue;
        this.box(g, 1.1, fh * 0.42, 0.06, dark, k * (w / 3.4), y + fh * 0.55, -di / 2 - 0.02);
      }
      // Vigas caídas (decorativas, quedan por encima de la cabeza o inclinadas)
      if (i > 0) {
        const beam = this.box(g, w * 0.7, 0.18, 0.18, rebar, 0.4, y + fh * 0.7, 0.5);
        beam.rotation.z = 0.35 + Math.random() * 0.3;
      }
    }

    // Hierros retorcidos en la azotea
    for (let i = 0; i < 7; i++) {
      const r = this.box(g, 0.06, 1.2 + Math.random() * 1.4, 0.06, rebar,
        (Math.random() - 0.5) * w * 0.7, h + 0.5, (Math.random() - 0.5) * d * 0.5);
      r.rotation.z = (Math.random() - 0.5) * 1.1;
      r.rotation.x = (Math.random() - 0.5) * 0.8;
    }
    // Ya NO hay una caja única que tape todo el edificio.
  }

  /** Montón de escombros y bloques de hormigón. */
  rubblePile(x, z, scale = 1) {
    const g = this.group(x, 0, z, Math.random() * Math.PI);
    const cpbr = TX.concretePBR();
    const concrete = this.mat('rubble-concrete', {
      map: cpbr.map, normalMap: cpbr.normalMap, roughnessMap: cpbr.roughnessMap, roughness: 1.0, color: 0x8a8278,
    });
    const brick = this.mat('rubble-brick', { color: 0x6e4032, roughness: 0.95 });
    for (let i = 0; i < 12; i++) {
      const s = (0.3 + Math.random() * 0.75) * scale;
      const m = this.box(g, s, s * 0.55, s * (0.7 + Math.random() * 0.6),
        Math.random() < 0.7 ? concrete : brick,
        (Math.random() - 0.5) * 3.2 * scale,
        s * 0.25 + Math.random() * 0.35 * scale,
        (Math.random() - 0.5) * 3.0 * scale);
      m.rotation.set(Math.random() * 0.7, Math.random() * Math.PI, Math.random() * 0.7);
    }
    this.addCollider(x, 0, z, 2.2 * scale, 0.75 * scale, 2.0 * scale, 0, 'concrete');
  }

  /** Bidón rojo explosivo: al recibir un disparo detona y daña en área. */
  explosiveBarrel(x, z) {
    const g = this.barrel(x, z, 0xb52a1a);
    g.userData.dynamic = true; // se oculta al explotar: no se fusiona con el resto
    const band = this.mat('explosive-band', { color: 0xffc400, roughness: 0.6, metalness: 0.2 });
    this.cyl(g, 0.31, 0.1, 14, band, 0, 0.52, 0);
    this.cyl(g, 0.31, 0.1, 14, band, 0, 0.28, 0);
    // Triángulo de peligro simple (dos barras cruzadas)
    const warn = this.mat('explosive-warn', { color: 0x1a1410, roughness: 0.8 });
    const a = this.box(g, 0.04, 0.24, 0.02, warn, -0.07, 0.68, 0.301);
    a.rotation.z = 0.6;
    const b = this.box(g, 0.04, 0.24, 0.02, warn, 0.07, 0.68, 0.301);
    b.rotation.z = -0.6;

    const mesh = this.solidMeshes[this.solidMeshes.length - 1];
    const collider = this.colliders[this.colliders.length - 1];
    const rec = {
      x, z, pos: new THREE.Vector3(x, 0.8, z), radius: 4.6, damage: 150,
      mesh, collider, group: g, exploded: false,
    };
    if (mesh) mesh.userData.explosive = rec;
    this.explosiveBarrels.push(rec);
    return rec;
  }

  /** Detona un bidón: oculta la malla y desactiva su colisión. */
  detonateExplosive(rec) {
    if (!rec || rec.exploded) return false;
    rec.exploded = true;
    rec.group.visible = false;
    if (rec.collider) rec.collider.active = false;
    const i = this.solidMeshes.indexOf(rec.mesh);
    if (i >= 0) this.solidMeshes.splice(i, 1);
    return true;
  }

  /**
   * Duna de arena (media esfera aplastada). Con solid=true (por defecto) es una RAMPA:
   * no hay cajas de colisión, la altura se consulta en groundHeightAt() con un perfil suave,
   * así que el jugador y los enemigos la suben andando. Las balas del jugador impactan en la malla.
   * Con solid=false es solo decorativa.
   */
  dune(x, z, rx = 10, rz = 8, h = 1.3, solid = true) {
    const geo = this.geo('dune', () => new THREE.SphereGeometry(1, 22, 10, 0, Math.PI * 2, 0, Math.PI / 2));
    const pbr = TX.sandPBR();
    const mat = this.mat('dune-sand', {
      map: pbr.map, normalMap: pbr.normalMap, roughnessMap: pbr.roughnessMap, roughness: 1.0,
    });
    const ry = Math.random() * Math.PI;
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, -0.12, z);
    m.scale.set(rx, h, rz);
    m.rotation.y = ry;
    m.receiveShadow = true;
    m.userData.noCast = true;
    m.userData.surface = 'sand';
    this.root.add(m);
    if (solid) {
      this.solidMeshes.push(m);
      this.dunes.push({ x, z, rx, rz, top: h - 0.12, c: Math.cos(ry), s: Math.sin(ry) });
    }
  }

  /** Altura de la duna en (px, pz); 0 si está fuera. Perfil suave (pendiente máx. ~0.3) para poder subirla andando. */
  _duneHeightAt(px, pz) {
    let best = 0;
    for (const d of this.dunes) {
      const dx = px - d.x, dz = pz - d.z;
      const lx = (dx * d.c - dz * d.s) / d.rx;
      const lz = (dx * d.s + dz * d.c) / d.rz;
      const rho2 = lx * lx + lz * lz;
      if (rho2 >= 1) continue;
      const y = d.top * Math.min(1, 1.35 * (1 - rho2));
      if (y > best) best = y;
    }
    return best;
  }

  /** Altura de las rampas (dunas o heightmap del mapa) en (x, z). */
  rampHeightAt(x, z) {
    let h = this.dunes.length ? this._duneHeightAt(x, z) : 0;
    if (this.currentMap?.heightAt) {
      const mh = this.currentMap.heightAt(x, z);
      if (mh > h) h = mh;
    }
    return h;
  }

  /** Tienda de campaña tipo A. */
  tent(x, z, ry, color = 0x6b6446) {
    const g = this.group(x, 0, z, ry);
    const bpbr = TX.burlapPBR();
    const canvas = this.mat(`tent-${color}`, {
      map: bpbr.map, normalMap: bpbr.normalMap, color, roughness: 0.94, side: THREE.DoubleSide,
    });
    const pole = this.mat('tent-pole', { color: 0x4a3a26, roughness: 0.8 });
    const W = 3.4, D = 4.4, H = 1.9;
    const left = this.box(g, W * 0.62, 0.06, D, canvas, -W * 0.24, H * 0.5, 0);
    left.rotation.z = 0.62;
    const right = this.box(g, W * 0.62, 0.06, D, canvas, W * 0.24, H * 0.5, 0);
    right.rotation.z = -0.62;
    this.box(g, W, H, 0.08, canvas, 0, H * 0.5, -D / 2);
    for (const sx of [-W / 2, W / 2]) {
      this.box(g, 0.08, H, 0.08, pole, sx, H / 2, -D / 2);
      this.box(g, 0.08, H, 0.08, pole, sx, H / 2, D / 2);
    }
    this.box(g, 0.08, 0.08, D, pole, 0, H, 0);
    this.addCollider(x, 0, z, W * 0.85, H * 0.9, D, ry, 'concrete');
  }

  /** Grupo de rocas del cañón. */
  rockCluster(x, z, scale = 1) {
    const g = this.group(x, 0, z, Math.random() * Math.PI);
    const rock = this.mat('rock', { color: 0x6d6254, roughness: 0.96, metalness: 0.02 });
    const geos = [
      this.geo('rock-a', () => new THREE.DodecahedronGeometry(1, 0)),
      this.geo('rock-b', () => new THREE.IcosahedronGeometry(1, 0)),
    ];
    for (let i = 0; i < 4; i++) {
      const s = (0.6 + Math.random() * 0.9) * scale;
      const m = new THREE.Mesh(geos[i % geos.length], rock);
      m.position.set((Math.random() - 0.5) * 2.6 * scale, s * 0.55, (Math.random() - 0.5) * 2.2 * scale);
      m.scale.set(s, s * (0.7 + Math.random() * 0.5), s);
      m.rotation.set(Math.random(), Math.random() * Math.PI, Math.random());
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    }
    this.addCollider(x, 0, z, 2.6 * scale, 1.8 * scale, 2.4 * scale, 0, 'concrete');
  }

  /** Farola (o luz de emergencia) con halo y parpadeo suave. */
  streetLamp(x, z, color = 0xffb43a, height = 4.6) {
    const g = this.group(x, 0, z, Math.random() * Math.PI);
    const metal = this.mat('lamp-metal', { color: 0x2f3236, metalness: 0.7, roughness: 0.4 });
    this.cyl(g, 0.09, height, 8, metal, 0, height / 2, 0);
    this.box(g, 0.7, 0.08, 0.08, metal, 0.32, height - 0.12, 0);
    const head = this.box(g, 0.42, 0.16, 0.26, metal, 0.64, height - 0.2, 0);
    head.rotation.z = 0.18;
    const lens = this.box(g, 0.3, 0.04, 0.18,
      this.basicMat(`lamp-lens-${color}`, { color: new THREE.Color(color).multiplyScalar(2.4), toneMapped: false }),
      0.64, height - 0.29, 0);
    lens.userData.noCast = true;
    const spriteMat = this.trackMat(new THREE.SpriteMaterial({
      map: getGlowTexture(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55,
    }));
    const halo = new THREE.Sprite(spriteMat);
    halo.position.set(0.64, height - 0.3, 0);
    halo.scale.setScalar(1.7);
    halo.userData.noCast = true;
    g.add(halo);
    const light = new THREE.PointLight(color, 7, 15, 1.6);
    light.position.set(0.64, height - 0.35, 0);
    g.add(light);
    this.lamps.push({ light, base: 7, seed: Math.random() * 10, halo, baseScale: 1.7 });
    this.addCollider(x, 0, z, 0.3, height, 0.3, 0, 'metal');
  }

  /** Pórtico industrial de acero. */
  gantryArch(x, z, ry = 0) {
    const g = this.group(x, 0, z, ry);
    const pbr = TX.paintedMetalPBR(0x5a6068);
    const metal = this.mat('gantry-metal', {
      map: pbr.map, normalMap: pbr.normalMap, roughnessMap: pbr.roughnessMap, metalnessMap: pbr.metalnessMap,
      metalness: 1.0, roughness: 1.0,
    });
    const H = 4.8, W = 5.6;
    for (const sx of [-W / 2, W / 2]) {
      this.box(g, 0.36, H, 0.36, metal, sx, H / 2, 0);
      this.box(g, 0.9, 0.18, 0.9, metal, sx, 0.09, 0);
    }
    this.box(g, W + 0.8, 0.36, 0.42, metal, 0, H - 0.18, 0);
    this.beam(g, new THREE.Vector3(-W / 2, 0.6, 0), new THREE.Vector3(W / 2, H - 0.6, 0), 0.12, metal);
    this.beam(g, new THREE.Vector3(W / 2, 0.6, 0), new THREE.Vector3(-W / 2, H - 0.6, 0), 0.12, metal);
    g.updateMatrixWorld(true);
    for (const sx of [-W / 2, W / 2]) {
      const p = g.localToWorld(new THREE.Vector3(sx, 0, 0));
      this.addCollider(p.x, 0, p.z, 0.42, H, 0.42, ry, 'metal');
    }
  }

  /** Tubería industrial elevada con soportes. */
  pipeRun(x, z, ry, length = 10, height = 2.7, color = 0x7a5a3a) {
    const g = this.group(x, 0, z, ry);
    const pbr = TX.paintedMetalPBR(color);
    const mat = this.mat(`pipe-${color}`, {
      map: pbr.map, normalMap: pbr.normalMap, roughnessMap: pbr.roughnessMap, metalnessMap: pbr.metalnessMap,
      metalness: 1.0, roughness: 1.0,
    });
    const flange = this.mat('pipe-flange', { color: 0x2a2c2e, metalness: 0.8, roughness: 0.4 });
    const pipe = this.cyl(g, 0.26, length, 14, mat, 0, height, 0);
    pipe.rotation.z = Math.PI / 2;
    for (const lx of [-length * 0.3, 0, length * 0.3]) {
      const f = this.cyl(g, 0.31, 0.12, 14, flange, lx, height, 0);
      f.rotation.z = Math.PI / 2;
    }
    for (const lx of [-length * 0.38, length * 0.38]) {
      this.box(g, 0.12, height, 0.12, mat, lx, height / 2, 0);
      this.box(g, 0.7, 0.1, 0.12, mat, lx, height - 0.06, 0);
    }
    // Solo el tubo (a su altura real) y las patas: por debajo se puede pasar.
    this.addCollider(x, height - 0.31, z, length, 0.62, 0.62, ry, 'metal');
    g.updateMatrixWorld(true);
    for (const lx of [-length * 0.38, length * 0.38]) {
      const p = g.localToWorld(new THREE.Vector3(lx, 0, 0));
      this.addCollider(p.x, 0, p.z, 0.3, height, 0.3, ry, 'metal');
    }
  }

  // =============================================================
  //  Iluminación (los colores e intensidades se aplican por mapa en rebuild())
  // =============================================================
  buildLights() {
    const L = CONFIG.lighting;
    // Se guarda la referencia: sin ella rebuild() no podía cambiar la luz hemisférica por mapa.
    this.hemiLight = new THREE.HemisphereLight(L.hemiSky, L.hemiGround, L.hemiIntensity);
    this.scene.add(this.hemiLight);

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

  /** Los godrays ahora se calculan en espacio de pantalla en postfx.js para evitar artefactos con SSAO. */
  buildGodrays() {}

  /** Aplica el preset de calidad gráfica a luces, sombras y godrays. */
  setQuality(preset) {
    this._lastPreset = preset; // se reaplica al reconstruir el mapa (focos nuevos de las torres)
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
    this.storyLook?.setQuality(preset);
  }

  /** Animación ambiental: el fuego parpadea y las nubes se desplazan. */
  update(dt) {
    this.time += dt;
    if (this.skyMat) this.skyMat.uniforms.uTime.value = this.time;
    if (this._grassUniforms?.length) {
      for (const u of this._grassUniforms) u.value = this.time;
    }
    if (this.storyLook && this.viewCamera) this.storyLook.update(dt, this.viewCamera);
    for (const f of this.fires) {
      const t = this.time * 12 + f.seed;
      const k = 0.8 + Math.sin(t) * 0.1 + Math.sin(t * 2.7) * 0.08 + Math.random() * 0.06;
      f.light.intensity = (f.baseIntensity ?? 6) * k;
      f.sprite.scale.setScalar((f.baseScale ?? 1.1) * k);
    }
    for (const l of this.lamps) {
      const t = this.time * 3 + l.seed;
      const k = 0.82 + Math.sin(t) * 0.12 + Math.sin(t * 2.3) * 0.06;
      l.light.intensity = l.base * k;
      l.halo.scale.setScalar(l.baseScale * (0.9 + k * 0.12));
    }
  }

  // =============================================================
  //  Puntos de aparición del mapa activo
  // =============================================================
  get spawns() { return this.currentMap.spawns ?? {}; }

  getPlayerSpawn() {
    const p = this.spawns.player ?? { x: 0, z: 0, yaw: 0 };
    return { x: p.x ?? 0, z: p.z ?? 0, yaw: p.yaw ?? 0 };
  }

  // =============================================================
  //  Consultas de colisión
  //  Los obstáculos girados llevan un OBB (box.obb) para que NO "engorden"
  //  al rotarlos. El AABB (minX..maxZ) se conserva por compatibilidad.
  // =============================================================

  /**
   * Mueve un círculo con subpasos y separación de ejes (deslizamiento por paredes
   * sin efecto túnel en muros finos).
   */
  moveCircle(pos, dx, dz, radius, feetY = 0, height = 1.8) {
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-6) {
      this.resolveCircle(pos, radius, feetY, height);
      return;
    }
    const maxStep = Math.min(0.14, radius * 0.35);
    const steps = Math.max(1, Math.ceil(dist / maxStep));
    const sx = dx / steps;
    const sz = dz / steps;
    for (let i = 0; i < steps; i++) {
      if (Math.abs(sx) > 1e-6) {
        const ox = pos.x;
        pos.x += sx;
        this.resolveCircle(pos, radius, feetY, height, ox, null);
      }
      if (Math.abs(sz) > 1e-6) {
        const oz = pos.z;
        pos.z += sz;
        this.resolveCircle(pos, radius, feetY, height, null, oz);
      }
    }
  }

  /**
   * Saca un círculo (plano XZ) de muros y obstáculos.
   * Solo cuenta los obstáculos que solapan en altura con [feetY, feetY + height].
   */
  resolveCircle(pos, radius, feetY = 0, height = 1.8, prevX = null, prevZ = null) {
    const lim = this.half - radius;
    pos.x = Math.max(-lim, Math.min(lim, pos.x));
    pos.z = Math.max(-lim, Math.min(lim, pos.z));
    const r2 = radius * radius;

    for (const b of this.colliders) {
      if (b.active === false) continue;
      if (b.maxY <= feetY + 0.05 || b.minY >= feetY + height) continue;

      const o = b.obb;
      if (o) {
        // Obstáculo girado: resolvemos en su espacio local
        const dx = pos.x - o.cx, dz = pos.z - o.cz;
        const lx = dx * o.c - dz * o.s, lz = dx * o.s + dz * o.c;
        const ex = lx - Math.max(-o.hx, Math.min(lx, o.hx));
        const ez = lz - Math.max(-o.hz, Math.min(lz, o.hz));
        const d2 = ex * ex + ez * ez;
        if (d2 >= r2) continue;
        let nx = lx, nz = lz;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          nx += (ex / d) * (radius - d);
          nz += (ez / d) * (radius - d);
        } else {
          const left = lx + o.hx, right = o.hx - lx, top = lz + o.hz, bottom = o.hz - lz;
          const m = Math.min(left, right, top, bottom);
          if (m === left) nx = -o.hx - radius;
          else if (m === right) nx = o.hx + radius;
          else if (m === top) nz = -o.hz - radius;
          else nz = o.hz + radius;
        }
        pos.x = o.cx + nx * o.c + nz * o.s;
        pos.z = o.cz - nx * o.s + nz * o.c;
        continue;
      }

      const cx = Math.max(b.minX, Math.min(pos.x, b.maxX));
      const cz = Math.max(b.minZ, Math.min(pos.z, b.maxZ));
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r2) continue;

      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        pos.x += (dx / d) * (radius - d);
        pos.z += (dz / d) * (radius - d);
      } else {
        // El centro está dentro: salimos por el lado de origen si se conoce (evita túnel en muros finos)
        const midX = (b.minX + b.maxX) * 0.5;
        const midZ = (b.minZ + b.maxZ) * 0.5;
        if (prevX !== null && Math.abs(prevX - midX) >= (b.maxX - b.minX) * 0.45) {
          pos.x = prevX < midX ? b.minX - radius : b.maxX + radius;
        } else if (prevZ !== null && Math.abs(prevZ - midZ) >= (b.maxZ - b.minZ) * 0.45) {
          pos.z = prevZ < midZ ? b.minZ - radius : b.maxZ + radius;
        } else {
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
  }

  /** ¿Solapa el círculo (pos, radius) con la huella XZ del obstáculo b? */
  _circleHitsBox(b, pos, radius) {
    const o = b.obb;
    let dx, dz;
    if (o) {
      const px = pos.x - o.cx, pz = pos.z - o.cz;
      const lx = px * o.c - pz * o.s, lz = px * o.s + pz * o.c;
      dx = lx - Math.max(-o.hx, Math.min(lx, o.hx));
      dz = lz - Math.max(-o.hz, Math.min(lz, o.hz));
    } else {
      dx = pos.x - Math.max(b.minX, Math.min(pos.x, b.maxX));
      dz = pos.z - Math.max(b.minZ, Math.min(pos.z, b.maxZ));
    }
    return dx * dx + dz * dz < radius * radius;
  }

  /** ¿Hay algún obstáculo en el cilindro (círculo XZ, alturas minY..maxY)? Sirve para el techo al levantarse. */
  isSpaceBlocked(pos, radius, minY, maxY) {
    for (const b of this.colliders) {
      if (b.active === false) continue;
      if (b.maxY <= minY || b.minY >= maxY) continue;
      if (this._circleHitsBox(b, pos, radius)) return true;
    }
    return false;
  }

  /**
   * Si el cilindro (pos, radius, [feetY+stepMargin, feetY+height]) está dentro de un
   * obstáculo, mueve `pos` al punto libre más cercano (anillos de 0.25 m hasta
   * `maxDist`). El margen inferior ignora sacos y escalones que se pueden pisar.
   * Devuelve true si tuvo que reubicar. No crea objetos.
   */
  ensureFree(pos, radius, feetY, height, maxDist = 4, stepMargin = 0.4) {
    const minY = feetY + stepMargin;
    const maxY = feetY + height;
    const r = radius * 0.85; // tolera roces mínimos contra la pared
    if (!this.isSpaceBlocked(pos, r, minY, maxY)) return false;
    const ox = pos.x, oz = pos.z;
    const lim = this.half - radius;
    for (let d = 0.25; d <= maxDist; d += 0.25) {
      const n = Math.max(8, Math.round(d * 12));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        pos.x = Math.max(-lim, Math.min(lim, ox + Math.cos(a) * d));
        pos.z = Math.max(-lim, Math.min(lim, oz + Math.sin(a) * d));
        if (!this.isSpaceBlocked(pos, radius, minY, maxY)) return true;
      }
    }
    pos.x = ox; pos.z = oz; // sin hueco cercano: no lo movemos
    return false;
  }

  /** Altura del suelo bajo un círculo (permite subirse a sacos, cajas, dunas y terreno). */
  groundHeightAt(pos, radius, feetY) {
    let ground = this.currentMap?.heightAt ? this.currentMap.heightAt(pos.x, pos.z) : 0;
    for (const b of this.colliders) {
      if (b.active === false) continue;
      if (b.maxY > feetY + 0.35 || b.minY <= ground) continue; // demasiado alto para pisarlo
      if (this._circleHitsBox(b, pos, radius)) ground = b.maxY;
    }
    // Dunas: rampa continua, sin escalones ni paredes
    if (this.dunes.length) {
      const hd = this._duneHeightAt(pos.x, pos.z);
      if (hd > ground && hd <= feetY + 0.45) ground = hd;
    }
    return ground;
  }

  /** ¿Está un punto dentro de algo sólido? (para las balas enemigas) */
  pointBlocked(p, ignoreDunes = false) {
    const floorY = this.currentMap?.heightAt ? this.currentMap.heightAt(p.x, p.z) - 0.5 : 0;
    if (p.y < floorY || Math.abs(p.x) > this.half || Math.abs(p.z) > this.half) {
      return p.y < CONFIG.arena.wallHeight;
    }
    if (!ignoreDunes && this.dunes.length && p.y < this._duneHeightAt(p.x, p.z)) return true;
    for (const b of this.colliders) {
      if (b.active === false) continue;
      if (p.y <= b.minY || p.y >= b.maxY) continue;
      const o = b.obb;
      if (o) {
        const px = p.x - o.cx, pz = p.z - o.cz;
        const lx = px * o.c - pz * o.s, lz = px * o.s + pz * o.c;
        if (lx > -o.hx && lx < o.hx && lz > -o.hz && lz < o.hz) return true;
      } else if (p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ) {
        return true;
      }
    }
    return false;
  }

  /** ¿Hay un obstáculo entre a y b? (línea de visión de los enemigos) */
  segmentBlocked(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    if (this.dunes.length) {
      for (let i = 1; i < 8; i++) {
        const t = i / 8;
        if (a.y + dy * t < this._duneHeightAt(a.x + dx * t, a.z + dz * t)) return true;
      }
    }
    if (this.currentMap?.heightAt) {
      for (let i = 1; i < 8; i++) {
        const t = i / 8;
        if (a.y + dy * t < this.currentMap.heightAt(a.x + dx * t, a.z + dz * t)) return true;
      }
    }
    const cols = this.colliders;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      if (c.active === false) continue;
      const r = _slab;
      r.tmin = 0; r.tmax = 1;
      const o = c.obb;
      if (o) {
        const px = a.x - o.cx, pz = a.z - o.cz;
        const ox = px * o.c - pz * o.s, oz = px * o.s + pz * o.c;
        const ldx = dx * o.c - dz * o.s, ldz = dx * o.s + dz * o.c;
        if (!slab(ox, ldx, -o.hx, o.hx, r)) continue;
        if (!slab(a.y, dy, c.minY, c.maxY, r)) continue;
        if (!slab(oz, ldz, -o.hz, o.hz, r)) continue;
      } else {
        if (!slab(a.x, dx, c.minX, c.maxX, r)) continue;
        if (!slab(a.y, dy, c.minY, c.maxY, r)) continue;
        if (!slab(a.z, dz, c.minZ, c.maxZ, r)) continue;
      }
      return true;
    }
    return false;
  }

  /**
   * Intersección exacta de segmento [a, b] contra todos los colisionadores y el terreno.
   * Devuelve `{ t, surface }` y escribe el punto de impacto en `outPoint`, o `null`.
   */
  segmentHit(a, b, outPoint) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    let bestT = 2;
    let bestSurface = 'concrete';

    // 1. Colisionadores (muros, casas, puertas cerradas, vallas, vehículos, sacos, rocas, árboles)
    const cols = this.colliders;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      if (c.active === false) continue;
      const r = _slab;
      r.tmin = 0; r.tmax = 1;
      const o = c.obb;
      if (o) {
        const px = a.x - o.cx, pz = a.z - o.cz;
        const ox = px * o.c - pz * o.s, oz = px * o.s + pz * o.c;
        const ldx = dx * o.c - dz * o.s, ldz = dx * o.s + dz * o.c;
        if (!slab(ox, ldx, -o.hx, o.hx, r)) continue;
        if (!slab(a.y, dy, c.minY, c.maxY, r)) continue;
        if (!slab(oz, ldz, -o.hz, o.hz, r)) continue;
      } else {
        if (!slab(a.x, dx, c.minX, c.maxX, r)) continue;
        if (!slab(a.y, dy, c.minY, c.maxY, r)) continue;
        if (!slab(a.z, dz, c.minZ, c.maxZ, r)) continue;
      }
      if (r.tmin < bestT) {
        bestT = r.tmin;
        bestSurface = c.surface || 'concrete';
      }
    }

    // 2. Relieve del terreno / suelo
    const hFn = this.currentMap?.heightAt;
    for (let i = 1; i <= 4; i++) {
      const t = i / 4;
      if (t >= bestT) break;
      const sx = a.x + dx * t;
      const sy = a.y + dy * t;
      const sz = a.z + dz * t;
      const gy = hFn ? hFn(sx, sz) : (this.dunes.length ? this._duneHeightAt(sx, sz) : 0);
      if (sy <= gy) {
        bestT = t;
        bestSurface = 'sand';
        break;
      }
    }

    if (bestT > 1) return null;
    if (outPoint) outPoint.set(a.x + dx * bestT, a.y + dy * bestT, a.z + dz * bestT);
    return { t: bestT, surface: bestSurface };
  }
}

const _slab = { tmin: 0, tmax: 1 };

/** Recorta el intervalo [tmin, tmax] contra un eje de la AABB. Devuelve false si no hay solape. */
function slab(o, d, mn, mx, r) {
  if (Math.abs(d) < 1e-8) return o >= mn && o <= mx;
  let t1 = (mn - o) / d, t2 = (mx - o) / d;
  if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
  if (t1 > r.tmin) r.tmin = t1;
  if (t2 < r.tmax) r.tmax = t2;
  return r.tmin <= r.tmax;
}