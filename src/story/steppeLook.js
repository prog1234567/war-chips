// =============================================================
//  SteppeLook: look cinematográfico y vida del mundo del Modo Historia
//  (desierto y estepa a la hora dorada). Todo ajustable en CONFIG.story.look.
//
//  - Cielo de hora dorada, niebla con el color del horizonte (perspectiva
//    aérea: lo lejano se tiñe de azul-violeta) y transición a noche.
//  - Vegetación extra instanciada: pasto de plumas, ajenjo, saxaul y parches
//    de amapolas y tulipanes de estepa. Copas de árbol mecidas por el viento.
//  - Vida: cardos rodadores, ráfagas de arena, mariposas, aves y humo de
//    chimeneas. Todo con pools fijos (sin crear objetos en el bucle).
//  - Calidad: los recuentos visibles se ajustan con render.presets.*.story.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from '../config.js';

const LOOK = () => CONFIG.story.look;
const _d = new THREE.Object3D();
const _c = new THREE.Color();
const _v = new THREE.Vector3();

// Generador determinista (mismo mundo en cada partida)
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Inyecta balanceo por viento en un material instanciado (hierba, copas, flores). */
export function addWindSway(mat, timeUniform, { amount = 0.16, height = 0.55, stiff = 2 } = {}) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = timeUniform;
    shader.uniforms.uWind = { get value() { return LOOK().wind ?? 1; } };
    shader.vertexShader = 'uniform float uWindTime;\nuniform float uWind;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float hK = clamp(position.y / ${height.toFixed(3)}, 0.0, 1.0);
      vec4 wpI = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      float gust = 0.65 + 0.35 * sin(uWindTime * 0.37 + wpI.x * 0.02);
      float sway = sin(uWindTime * 2.1 + wpI.x * 0.25 + wpI.z * 0.18) * ${amount.toFixed(3)} * pow(hK, ${stiff.toFixed(1)}) * uWind * gust;
      transformed.x += sway;
      transformed.z += sway * 0.4;`
    );
  };
  mat.customProgramCacheKey = () => `wind-${amount}-${height}-${stiff}`;
  return mat;
}

const GLSL_NOISE = /* glsl */ `
  float wHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float wNoise(vec3 x) {
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(wHash(i), wHash(i + vec3(1,0,0)), f.x), mix(wHash(i + vec3(0,1,0)), wHash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(wHash(i + vec3(0,0,1)), wHash(i + vec3(1,0,1)), f.x), mix(wHash(i + vec3(0,1,1)), wHash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }`;

function injectWorldPos(shader) {
  shader.vertexShader = 'varying vec3 vWPos;\n' + shader.vertexShader.replace(
    '#include <project_vertex>',
    `#include <project_vertex>
    vec4 wpW = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      wpW = instanceMatrix * wpW;
    #endif
    vWPos = (modelMatrix * wpW).xyz;`
  );
  shader.fragmentShader = 'varying vec3 vWPos;\n' + GLSL_NOISE + '\n' + shader.fragmentShader;
}

/**
 * Desgaste de fachadas y metales (sin texturas nuevas):
 *  - suciedad en la base (salpicaduras de barro hasta ~0.9 m),
 *  - desconchones que dejan ver el enlucido claro,
 *  - óxido en manchas en los metales (más rugoso).
 * Intensidad global: CONFIG.story.look.facadeWear.
 */
export function applyWear(mat, { grime = 1, chips = 1, rust = 0, chipColor = 0xd8cfbd, groundY = 0 } = {}) {
  if (!mat || mat.userData.wear) return mat;
  mat.userData.wear = true;
  const cc = new THREE.Color(chipColor);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWear = { get value() { return LOOK().facadeWear ?? 1; } };
    injectWorldPos(shader);
    shader.fragmentShader = 'uniform float uWear;\n' + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        float n1 = wNoise(vWPos * 3.1);
        float n2 = wNoise(vWPos * 9.0 + 13.0);
        // Solo las caras verticales (muros) reciben suciedad y chorretones; suelos y techos no
        vec3 nWw = normalize(cross(dFdx(vWPos), dFdy(vWPos)));
        float vertical = 1.0 - smoothstep(0.55, 0.85, abs(nWw.y));
        // Suciedad en la base del muro (borde irregular)
        float hy = vWPos.y - ${groundY.toFixed(2)};
        float grime = (1.0 - smoothstep(0.1, 0.7 + n1 * 0.3, hy)) * vertical * ${grime.toFixed(2)} * uWear;
        diffuseColor.rgb *= 1.0 - grime * 0.3;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.38, 0.26), grime * 0.18);
        // Desconchones de pintura pequeños
        float chip = smoothstep(0.765, 0.785, n1 * 0.55 + n2 * 0.45) * ${chips.toFixed(2)} * uWear;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${cc.r.toFixed(3)}, ${cc.g.toFixed(3)}, ${cc.b.toFixed(3)}), chip * 0.4);
        // Chorretones verticales bajo aleros y ventanas
        float streak = wNoise(vec3(vWPos.x * 3.0, vWPos.y * 0.25, vWPos.z * 3.0)) * smoothstep(1.6, 3.2, hy) * vertical;
        diffuseColor.rgb *= 1.0 - streak * 0.08 * uWear;
        // Óxido en manchas pequeñas
        float rustK = smoothstep(0.64, 0.8, wNoise(vWPos * 4.3 + 7.0) * 0.65 + n2 * 0.35) * ${rust.toFixed(2)} * uWear * 0.7;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.56, 0.28, 0.12) * (0.8 + n2 * 0.4), rustK);
        vWearRough = rustK * 0.35 + grime * 0.1 - chip * 0.05;
      }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = clamp(roughnessFactor + vWearRough, 0.04, 1.0);`)
      .replace('void main() {', 'float vWearRough = 0.0;\nvoid main() {');
  };
  mat.customProgramCacheKey = () => `wear-${grime}-${chips}-${rust}-${chipColor}-${groundY}`;
  mat.needsUpdate = true;
  return mat;
}

/** Textura de detalle fino del suelo: grava, grietas y granos (se repite cada 4 m). */
function detailTexture(size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const r = rng(99);
  const buf = new Float32Array(size * size).fill(0.5);
  for (let i = 0; i < buf.length; i++) buf[i] = 0.5 + (r() - 0.5) * 0.25;
  // Piedrecitas
  for (let k = 0; k < 900; k++) {
    const cx = r() * size, cy = r() * size, rad = 0.8 + r() * 2.4, v = r() < 0.5 ? 0.25 : 0.82;
    for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) {
      if (x * x + y * y > rad * rad) continue;
      const px = (Math.floor(cx + x) + size) % size, py = (Math.floor(cy + y) + size) % size;
      buf[py * size + px] = v;
    }
  }
  // Grietas finas
  for (let k = 0; k < 40; k++) {
    let x = r() * size, y = r() * size, a = r() * 6.28;
    for (let s = 0; s < 40; s++) {
      a += (r() - 0.5) * 0.8; x += Math.cos(a); y += Math.sin(a);
      const px = (Math.floor(x) + size * 4) % size, py = (Math.floor(y) + size * 4) % size;
      buf[py * size + px] = 0.18;
    }
  }
  for (let i = 0; i < buf.length; i++) {
    const v = Math.round(buf[i] * 255);
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/**
 * Detalle fino triplanar en el terreno: modula color y rugosidad con grava y grietas
 * y añade un relieve fino a la normal (derivadas en pantalla). strength 0 = desactivado.
 */
export function applyTerrainDetail(w, mat) {
  const tex = w.trackTex(detailTexture());
  const strength = { value: 1 };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uDetail = { value: tex };
    shader.uniforms.uDetailK = strength;
    injectWorldPos(shader);
    shader.fragmentShader = 'uniform sampler2D uDetail;\nuniform float uDetailK;\n' + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
      float dTex = 0.5;
      if (uDetailK > 0.001) {
        vec3 nW = abs(normalize(cross(dFdx(vWPos), dFdy(vWPos))));
        nW /= (nW.x + nW.y + nW.z);
        float dXZ = texture2D(uDetail, vWPos.xz * 0.25).r;
        float dXY = texture2D(uDetail, vWPos.xy * 0.25).r;
        float dZY = texture2D(uDetail, vWPos.zy * 0.25).r;
        dTex = dXZ * nW.y + dXY * nW.z + dZY * nW.x;
        // Desvanece con la distancia (evita moiré a lo lejos)
        float fade = 1.0 - smoothstep(18.0, 60.0, length(vWPos - cameraPosition));
        dTex = mix(0.5, dTex, fade * uDetailK);
        diffuseColor.rgb *= 0.78 + dTex * 0.44;
      }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = clamp(roughnessFactor + (0.5 - dTex) * 0.2, 0.04, 1.0);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      if (uDetailK > 0.001) {
        // Bump por derivadas (como perturbNormalArb de three.js)
        float dh = (dTex - 0.5) * 0.035 * uDetailK;
        vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
        vec3 R1 = cross(dpy, normal), R2 = cross(normal, dpx);
        float det = dot(dpx, R1);
        vec3 grad = sign(det) * (dFdx(dh) * R1 + dFdy(dh) * R2);
        normal = normalize(abs(det) * normal - grad);
      }`);
  };
  mat.customProgramCacheKey = () => 'terrain-detail';
  mat.needsUpdate = true;
  return strength;
}

/** Textura circular suave (humo, polvo). */
function softDot(size = 64) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.45)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}

/** Material transparente con opacidad por instancia (atributo aAlpha). */
function alphaInstancedMat(params) {
  const m = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, ...params });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute float aAlpha;\nvarying float vAlpha;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlpha = aAlpha;');
    shader.fragmentShader = 'varying float vAlpha;\n' + shader.fragmentShader
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a *= vAlpha;');
  };
  m.customProgramCacheKey = () => 'alpha-inst';
  return m;
}

export class SteppeLook {
  /**
   * @param {import('../world.js').World} w
   * @param {(x:number,z:number)=>number} heightAt
   * @param {{ avoid?: (x:number,z:number)=>boolean, chimneys?: THREE.Vector3[], playRadius?: number }} opts
   */
  constructor(w, heightAt, { avoid = () => false, chimneys = [], footpaths = [], playRadius = 84 } = {}) {
    this.w = w;
    this.heightAt = heightAt;
    this.avoid = avoid;
    this.playRadius = playRadius;
    this.time = 0;
    this.night = 0;                 // 0 = día · 1 = noche (suavizado)
    this.windDir = new THREE.Vector2(0.86, 0.5).normalize();
    this.gust = 0;
    this.layers = [];               // { mesh, max, kind }
    this.timeUniform = { value: 0 };

    // Colores del cielo de día (los del mapa) para mezclar con la noche
    const s = w.currentMap.sky;
    this.dayTop = new THREE.Vector3(...s.top);
    this.dayMid = new THREE.Vector3(...s.mid);
    this.dayLow = new THREE.Vector3(...s.low);
    this.dayCloudLit = new THREE.Vector3(...s.cloudLit);
    this.dayStars = s.starIntensity ?? 0.6;
    this.nightTop = new THREE.Vector3(0.015, 0.03, 0.085);
    this.nightMid = new THREE.Vector3(0.09, 0.11, 0.21);
    this.nightLow = new THREE.Vector3(0.04, 0.045, 0.07);
    this.nightCloudLit = new THREE.Vector3(0.22, 0.24, 0.34);
    this.hazeDay = new THREE.Color();
    this.hazeNight = new THREE.Color();
    const Lm = w.currentMap.lighting;
    this.sunDay = new THREE.Color(Lm.sunColor);
    this.sunMoon = new THREE.Color(0xa9bde6);
    this.hemiDay = new THREE.Color(Lm.hemiSky);
    this.hemiMoon = new THREE.Color(0x5d6f9c);

    const r = rng(7331);
    this._buildFeatherGrass(r);
    this._buildWormwood(r);
    this._buildSaxaul(r);
    this._buildFlowers(r);
    this._buildFootprints(r, footpaths);
    this._buildTumbleweeds(r);
    this._buildDustStreaks();
    this._buildButterflies(r);
    this._buildBirds(r);
    this._buildSmoke(chimneys);

    this.setQuality(w._lastPreset ?? CONFIG.render.presets.high);
  }

  // ---------------------------------------------------------------
  //  Utilidades de colocación
  // ---------------------------------------------------------------
  _spot(r, radius, extraAvoid = null) {
    for (let k = 0; k < 30; k++) {
      const x = (r() - 0.5) * 2 * radius;
      const z = (r() - 0.5) * 2 * radius;
      if (this.avoid(x, z) || extraAvoid?.(x, z)) continue;
      return _v.set(x, this.heightAt(x, z), z);
    }
    return null;
  }

  _layer(mesh, kind) {
    mesh.userData.noCast = true;
    mesh.frustumCulled = false; // repartidas por todo el mapa: el bounding de la geometría base no sirve
    this.w.root.add(mesh);
    this.layers.push({ mesh, max: mesh.count, kind });
    return mesh;
  }

  // ---------------------------------------------------------------
  //  Vegetación
  // ---------------------------------------------------------------
  _buildFeatherGrass(r) {
    const L = LOOK();
    const max = Math.round(2600 * (L.vegetation ?? 1) * 1.4);
    const geo = this.w.trackGeo(new THREE.PlaneGeometry(0.05, 0.95, 1, 3));
    geo.translate(0, 0.475, 0);
    const mat = this.w.trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide }));
    addWindSway(mat, this.timeUniform, { amount: 0.28, height: 0.95, stiff: 1.6 });
    const inst = this.w.trackInst(new THREE.InstancedMesh(geo, mat, max));
    let n = 0;
    // En matas: cada mata son 5-9 tallos plateados de pasto de plumas (Stipa)
    while (n < max) {
      const p = this._spot(r, 120);
      if (!p) continue;
      const tufts = 5 + Math.floor(r() * 5);
      for (let i = 0; i < tufts && n < max; i++) {
        const x = p.x + (r() - 0.5) * 0.7, z = p.z + (r() - 0.5) * 0.7;
        _d.position.set(x, this.heightAt(x, z), z);
        _d.rotation.set((r() - 0.5) * 0.35, r() * Math.PI, (r() - 0.5) * 0.35);
        const s = 0.7 + r() * 0.6;
        _d.scale.set(1, s, 1);
        _d.updateMatrix();
        inst.setMatrixAt(n, _d.matrix);
        inst.setColorAt(n, _c.setHSL(0.12 + r() * 0.03, 0.25 + r() * 0.2, 0.72 + r() * 0.14));
        n++;
      }
    }
    inst.count = n;
    this._layer(inst, 'vegetation');
  }

  _buildWormwood(r) {
    const L = LOOK();
    const max = Math.round(420 * (L.vegetation ?? 1) * 1.4);
    const geo = this.w.trackGeo(new THREE.IcosahedronGeometry(0.32, 0));
    const mat = this.w.trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true }));
    const inst = this.w.trackInst(new THREE.InstancedMesh(geo, mat, max));
    for (let i = 0; i < max; i++) {
      const p = this._spot(r, 118);
      if (!p) { _d.scale.setScalar(0); _d.updateMatrix(); inst.setMatrixAt(i, _d.matrix); continue; }
      const s = 0.6 + r() * 0.9;
      _d.position.set(p.x, p.y + 0.12 * s, p.z);
      _d.rotation.set(0, r() * 6.28, 0);
      _d.scale.set(s * 1.3, s * 0.7, s * 1.3);
      _d.updateMatrix();
      inst.setMatrixAt(i, _d.matrix);
      // Ajenjo: verde plateado / salvia
      inst.setColorAt(i, _c.setHSL(0.24 + r() * 0.06, 0.12 + r() * 0.12, 0.5 + r() * 0.12));
    }
    this._layer(inst, 'vegetation');
  }

  _buildSaxaul(r) {
    // Árbol bajo y retorcido del desierto; solo en el anillo exterior (paisaje)
    const L = LOOK();
    const max = Math.round(70 * (L.vegetation ?? 1));
    const trunkGeo = this.w.trackGeo(new THREE.CylinderGeometry(0.06, 0.16, 1.6, 5));
    trunkGeo.translate(0, 0.8, 0);
    const crownGeo = this.w.trackGeo(new THREE.DodecahedronGeometry(0.9, 0));
    const trunkMat = this.w.trackMat(new THREE.MeshStandardMaterial({ color: 0x6b5843, roughness: 0.95 }));
    const crownMat = this.w.trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }));
    addWindSway(crownMat, this.timeUniform, { amount: 0.07, height: 0.9, stiff: 1 });
    const trunks = this.w.trackInst(new THREE.InstancedMesh(trunkGeo, trunkMat, max * 2));
    const crowns = this.w.trackInst(new THREE.InstancedMesh(crownGeo, crownMat, max));
    let t = 0, c = 0;
    for (let i = 0; i < max * 4 && c < max; i++) {
      const a = r() * Math.PI * 2, rad = this.playRadius + 4 + r() * 38;
      const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
      if (Math.abs(x) > this.w.half - 2 || Math.abs(z) > this.w.half - 2 || this.avoid(x, z)) continue;
      const y = this.heightAt(x, z), s = 0.8 + r() * 0.8;
      for (let k = 0; k < 2; k++) {
        _d.position.set(x + (k ? 0.25 : -0.1) * s, y, z);
        _d.rotation.set((k ? 0.45 : -0.3) + (r() - 0.5) * 0.3, r() * 6.28, (r() - 0.5) * 0.4);
        _d.scale.set(s, s * (0.9 + r() * 0.4), s);
        _d.updateMatrix();
        trunks.setMatrixAt(t++, _d.matrix);
      }
      _d.position.set(x, y + 1.55 * s, z);
      _d.rotation.set(0, r() * 6.28, 0);
      _d.scale.set(s * 1.5, s * 0.75, s * 1.3);
      _d.updateMatrix();
      crowns.setMatrixAt(c, _d.matrix);
      crowns.setColorAt(c, _c.setHSL(0.2 + r() * 0.05, 0.25 + r() * 0.15, 0.32 + r() * 0.1));
      c++;
    }
    trunks.count = t; crowns.count = c;
    this._layer(trunks, 'static');
    this._layer(crowns, 'static');
  }

  _buildFlowers(r) {
    // Parches de amapolas, tulipanes de estepa (rojo/amarillo) y alguna flor violeta
    const L = LOOK();
    const max = Math.round(2200 * (L.flowers ?? 1) * 1.4);
    const stemGeo = this.w.trackGeo(new THREE.CylinderGeometry(0.008, 0.012, 0.38, 3));
    stemGeo.translate(0, 0.19, 0);
    const headGeo = this.w.trackGeo(new THREE.IcosahedronGeometry(0.055, 0));
    headGeo.translate(0, 0.39, 0);
    const stemMat = this.w.trackMat(new THREE.MeshStandardMaterial({ color: 0x5d7a3a, roughness: 0.9 }));
    const headMat = this.w.trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.65, emissive: 0x000000 }));
    addWindSway(stemMat, this.timeUniform, { amount: 0.06, height: 0.4, stiff: 1.4 });
    addWindSway(headMat, this.timeUniform, { amount: 0.06, height: 0.4, stiff: 1.4 });
    const stems = this.w.trackInst(new THREE.InstancedMesh(stemGeo, stemMat, max));
    const heads = this.w.trackInst(new THREE.InstancedMesh(headGeo, headMat, max));
    const palettes = [
      [0xd8312a, 0xc4221f, 0xe5462f],   // amapolas
      [0xf2c230, 0xf5d24a, 0xe8b521],   // tulipanes amarillos
      [0xe8552a, 0xd63d2b, 0xf07a3a],   // tulipanes rojo-anaranjados
      [0x9a6bd0, 0xb48be0, 0xf0ece0],   // violetas y blancas
    ];
    this.flowerPatches = [];
    let n = 0;
    while (n < max) {
      const p = this._spot(r, 110);
      if (!p) continue;
      const pal = palettes[Math.floor(r() * (r() < 0.55 ? 1 : palettes.length))];
      const size = 1.5 + r() * 3.5;
      const count = 25 + Math.floor(r() * 55);
      this.flowerPatches.push({ x: p.x, y: p.y, z: p.z, size });
      for (let i = 0; i < count && n < max; i++) {
        const ang = r() * 6.28, d = Math.sqrt(r()) * size;
        const x = p.x + Math.cos(ang) * d, z = p.z + Math.sin(ang) * d;
        if (this.avoid(x, z)) continue;
        const s = 0.75 + r() * 0.5;
        _d.position.set(x, this.heightAt(x, z), z);
        _d.rotation.set((r() - 0.5) * 0.3, r() * 6.28, (r() - 0.5) * 0.3);
        _d.scale.set(s, s, s);
        _d.updateMatrix();
        stems.setMatrixAt(n, _d.matrix);
        heads.setMatrixAt(n, _d.matrix);
        heads.setColorAt(n, _c.setHex(pal[Math.floor(r() * pal.length)]));
        n++;
      }
    }
    stems.count = heads.count = n;
    this._layer(stems, 'flowers');
    this._layer(heads, 'flowers');
  }

  /** Huellas de botas a lo largo de los caminos (calcos instanciados, sin sombras). */
  _buildFootprints(r, paths) {
    const max = 600;
    const geo = this.w.trackGeo(new THREE.CircleGeometry(0.5, 8));
    geo.rotateX(-Math.PI / 2);
    const mat = this.w.trackMat(new THREE.MeshStandardMaterial({
      color: 0x5a4532, roughness: 1, transparent: true, opacity: 0.38, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3,
    }));
    const inst = this.w.trackInst(new THREE.InstancedMesh(geo, mat, max));
    let n = 0;
    for (const [x0, z0, x1, z1] of paths) {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const dx = (x1 - x0) / len, dz = (z1 - z0) / len;
      const ang = Math.atan2(dx, dz);
      for (let walker = 0; walker < 3; walker++) {
        const side = (r() - 0.5) * 2.4;
        for (let d = r() * 0.7; d < len && n < max; d += 0.72) {
          const foot = (Math.round(d / 0.72) % 2) ? 1 : -1;
          const ox = -dz * (side + foot * 0.14), oz = dx * (side + foot * 0.14);
          const x = x0 + dx * d + ox, z = z0 + dz * d + oz;
          _d.position.set(x, this.heightAt(x, z) + 0.025, z);
          _d.rotation.set(0, ang + (r() - 0.5) * 0.25, 0);
          _d.scale.set(0.11, 1, 0.27);
          _d.updateMatrix();
          inst.setMatrixAt(n++, _d.matrix);
        }
      }
    }
    inst.count = n;
    if (n) this._layer(inst, 'static');
  }

  // ---------------------------------------------------------------
  //  Vida
  // ---------------------------------------------------------------
  _buildTumbleweeds(r) {
    const max = Math.max(1, Math.round((LOOK().tumbleweeds ?? 10) * 1.4));
    const geo = this.w.trackGeo(new THREE.IcosahedronGeometry(0.42, 1));
    const mat = this.w.trackMat(new THREE.MeshStandardMaterial({ color: 0xb08f5c, roughness: 1, wireframe: true }));
    const inst = this.w.trackInst(new THREE.InstancedMesh(geo, mat, max));
    this.tumble = [];
    for (let i = 0; i < max; i++) {
      this.tumble.push({ x: 0, y: 0, z: 0, vy: 0, rx: r() * 6, rz: r() * 6, speed: 2 + r() * 2.5, s: 0.7 + r() * 0.7, alive: false, seed: r() * 100 });
    }
    this.tumbleMesh = inst;
    this._layer(inst, 'tumbleweeds');
  }

  _respawnTumble(t, cam) {
    // Aparece a barlovento, a 25-45 m del jugador
    const a = Math.atan2(-this.windDir.y, -this.windDir.x) + (Math.random() - 0.5) * 1.6;
    const d = 25 + Math.random() * 20;
    t.x = Math.max(-this.w.half + 3, Math.min(this.w.half - 3, cam.x + Math.cos(a) * d));
    t.z = Math.max(-this.w.half + 3, Math.min(this.w.half - 3, cam.z + Math.sin(a) * d));
    t.y = this.heightAt(t.x, t.z) + 0.4 * t.s;
    t.vy = 0;
    t.alive = !this.avoid(t.x, t.z);
  }

  _buildDustStreaks() {
    const max = Math.round(70 * 1.35);
    const geo = this.w.trackGeo(new THREE.PlaneGeometry(1, 1));
    const tex = this.w.trackTex(softDot(64));
    const mat = this.w.trackMat(alphaInstancedMat({ map: tex, color: 0xd9b98a, side: THREE.DoubleSide }));
    const inst = this.w.trackInst(new THREE.InstancedMesh(geo, mat, max));
    inst.geometry = inst.geometry.clone();
    this.w.trackGeo(inst.geometry);
    this.dustAlpha = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
    inst.geometry.setAttribute('aAlpha', this.dustAlpha);
    inst.renderOrder = 2;
    this.dust = [];
    for (let i = 0; i < max; i++) this.dust.push({ x: 0, y: 0, z: 0, life: 0, max: 1, len: 1, alive: false });
    this.dustMesh = inst;
    this._layer(inst, 'dust');
  }

  _buildButterflies(r) {
    const max = Math.max(1, Math.round(LOOK().butterflies ?? 28));
    const geo = this.w.trackGeo(new THREE.PlaneGeometry(0.16, 0.11));
    const mat = this.w.trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
    const inst = this.w.trackInst(new THREE.InstancedMesh(geo, mat, max));
    const cols = [0xf7f2e4, 0xf5d24a, 0xf08a2a, 0x9fd0f0, 0xe8e0ff];
    this.flies = [];
    for (let i = 0; i < max; i++) {
      const p = this.flowerPatches[Math.floor(r() * this.flowerPatches.length)] ?? { x: 0, y: 0, z: 0, size: 3 };
      this.flies.push({ cx: p.x, cy: p.y, cz: p.z, rad: 0.8 + p.size * 0.6, ph: r() * 6.28, sp: 0.4 + r() * 0.6, fl: 14 + r() * 8 });
      inst.setColorAt(i, _c.setHex(cols[i % cols.length]));
    }
    this.flyMesh = inst;
    this._layer(inst, 'life');
  }

  _buildBirds(r) {
    const max = Math.max(1, Math.round(LOOK().birds ?? 9));
    // Silueta en V: dos alas finas
    const geo = this.w.trackGeo(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, 0, -0.9, 0.18, -0.15, -0.9, 0.12, 0.12,
      0, 0, 0, 0.9, 0.18, -0.15, 0.9, 0.12, 0.12,
    ], 3));
    geo.computeVertexNormals();
    const mat = this.w.trackMat(new THREE.MeshBasicMaterial({ color: 0x1c1a1e, side: THREE.DoubleSide, fog: false }));
    const inst = this.w.trackInst(new THREE.InstancedMesh(geo, mat, max));
    this.birds = [];
    for (let i = 0; i < max; i++) {
      this.birds.push({ cx: (r() - 0.5) * 160, cz: (r() - 0.5) * 160, h: 38 + r() * 30, rad: 18 + r() * 30, ph: r() * 6.28, sp: 0.06 + r() * 0.06, fl: 4 + r() * 3 });
    }
    this.birdMesh = inst;
    this._layer(inst, 'life');
  }

  _buildSmoke(chimneys) {
    this.chimneys = chimneys;
    const per = 7;
    const max = Math.max(1, chimneys.length * per);
    const geo = this.w.trackGeo(new THREE.PlaneGeometry(1, 1));
    const tex = this.w.trackTex(softDot(64));
    const mat = this.w.trackMat(alphaInstancedMat({ map: tex, color: 0x8e8a86 }));
    const inst = this.w.trackInst(new THREE.InstancedMesh(geo, mat, max));
    inst.geometry = inst.geometry.clone();
    this.w.trackGeo(inst.geometry);
    this.smokeAlpha = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
    inst.geometry.setAttribute('aAlpha', this.smokeAlpha);
    inst.renderOrder = 3;
    this.puffs = [];
    for (let i = 0; i < max; i++) this.puffs.push({ c: i % Math.max(1, chimneys.length), t: (i / max) * 6, life: 6 });
    this.smokeMesh = inst;
    this._layer(inst, 'smoke');
  }

  // ---------------------------------------------------------------
  //  Calidad
  // ---------------------------------------------------------------
  setQuality(preset) {
    const q = preset?.story ?? { vegetation: 1, flowers: 1, life: true, tumbleweeds: 1, dust: 1 };
    this.q = q;
    const ULTRA = 1.4; // las capas se construyen para Ultra; el resto muestra una parte
    for (const L of this.layers) {
      let k = 1;
      if (L.kind === 'vegetation') k = (q.vegetation ?? 1) / ULTRA;
      else if (L.kind === 'flowers') k = (q.flowers ?? 1) / ULTRA;
      else if (L.kind === 'tumbleweeds') k = (q.tumbleweeds ?? 1) / ULTRA;
      else if (L.kind === 'dust') k = (q.dust ?? 1) / 1.35;
      else if (L.kind === 'life') k = q.life === false ? 0 : 1;
      else if (L.kind === 'smoke') k = (LOOK().chimneySmoke === false || q.life === false) ? 0 : 1;
      L.mesh.count = Math.max(0, Math.min(L.max, Math.round(L.max * k)));
      L.mesh.visible = L.mesh.count > 0;
    }
    // Motas de polvo del mapa (las emite main.js)
    const amb = this.w.currentMap.ambience;
    if (amb) {
      amb._baseMotes ??= amb.motes ?? 28;
      amb.motes = amb._baseMotes * (LOOK().dust ?? 1) * (q.dust ?? 1);
    }
    if (this.w._terrainDetail) this.w._terrainDetail.value = q.terrainDetail === false ? 0 : 1;
    if (this.w.skyMat) this.w.skyMat.uniforms.uCloudRim.value = q.cloudRim === false ? 0 : (LOOK().cloudRim ?? 0.9);
  }

  /** Luz del día 0..1 (1 = pleno día). Las fases nocturnas marcan world.storyNight. */
  get dayFactor() { return 1 - this.night; }

  // ---------------------------------------------------------------
  //  Bucle (sin asignaciones)
  // ---------------------------------------------------------------
  update(dt, camera) {
    const L = LOOK();
    this.time += dt;
    this.timeUniform.value = this.time;
    const target = this.w.storyNight ? 1 : 0;
    this.night += (target - this.night) * Math.min(1, dt * 1.5);
    const day = 1 - this.night;

    this._updateSkyAndFog(L, day);

    // Viento con ráfagas
    const wind = L.wind ?? 1;
    this.gust = Math.max(0, Math.sin(this.time * 0.23) * 0.6 + Math.sin(this.time * 0.71 + 1.3) * 0.4);
    const windSpeed = (1.2 + this.gust * 3.2) * wind;
    const cam = camera.position;

    // --- Cardos rodadores ---
    const tm = this.tumbleMesh;
    for (let i = 0; i < tm.count; i++) {
      const t = this.tumble[i];
      if (!t.alive || Math.hypot(t.x - cam.x, t.z - cam.z) > 60) { this._respawnTumble(t, cam); if (!t.alive) { _d.scale.setScalar(0); _d.updateMatrix(); tm.setMatrixAt(i, _d.matrix); continue; } }
      const v = t.speed * windSpeed * 0.55;
      t.x += this.windDir.x * v * dt;
      t.z += this.windDir.y * v * dt;
      const g = this.heightAt(t.x, t.z) + 0.4 * t.s;
      t.vy -= 9.8 * dt;
      t.y += t.vy * dt;
      if (t.y <= g) { t.y = g; t.vy = (0.8 + this.gust * 2.2) * (0.5 + 0.5 * Math.sin(this.time * 3 + t.seed)); }
      t.rx += (v / (0.42 * t.s)) * dt;
      // Choca con una casa o sale del mapa: reaparece a barlovento
      _v.set(t.x, t.y - 0.4 * t.s, t.z);
      if (Math.abs(t.x) > this.w.half - 2 || Math.abs(t.z) > this.w.half - 2 ||
        this.w.isSpaceBlocked(_v, 0.35 * t.s, _v.y + 0.1, _v.y + 0.8)) t.alive = false;
      _d.position.set(t.x, t.y, t.z);
      _d.rotation.set(t.rx * this.windDir.y, 0, -t.rx * this.windDir.x);
      _d.scale.setScalar(t.s);
      _d.updateMatrix();
      tm.setMatrixAt(i, _d.matrix);
    }
    tm.instanceMatrix.needsUpdate = true;

    // --- Ráfagas de arena: estelas a ras de suelo cerca del jugador ---
    const dm = this.dustMesh;
    const streakRate = (6 + this.gust * 22) * (L.dust ?? 1) * day;
    this._dustAcc = (this._dustAcc ?? 0) + dt * streakRate;
    for (let i = 0; i < dm.count; i++) {
      const p = this.dust[i];
      if (!p.alive && this._dustAcc >= 1) {
        this._dustAcc -= 1;
        const a = Math.random() * 6.28, d = 4 + Math.random() * 26;
        p.x = cam.x + Math.cos(a) * d; p.z = cam.z + Math.sin(a) * d;
        p.y = this.heightAt(p.x, p.z) + 0.15 + Math.random() * 0.9;
        p.life = 0; p.max = 1.2 + Math.random() * 1.6; p.len = 1.5 + Math.random() * 3; p.alive = true;
      }
      if (!p.alive) { this.dustAlpha.array[i] = 0; _d.scale.setScalar(0); _d.updateMatrix(); dm.setMatrixAt(i, _d.matrix); continue; }
      p.life += dt;
      if (p.life >= p.max) { p.alive = false; this.dustAlpha.array[i] = 0; continue; }
      const k = p.life / p.max;
      p.x += this.windDir.x * windSpeed * 2.2 * dt;
      p.z += this.windDir.y * windSpeed * 2.2 * dt;
      _d.position.set(p.x, p.y, p.z);
      _d.rotation.set(0, Math.atan2(-this.windDir.y, this.windDir.x), 0);
      _d.scale.set(p.len, 0.35 + k * 0.5, 1);
      _d.updateMatrix();
      dm.setMatrixAt(i, _d.matrix);
      this.dustAlpha.array[i] = Math.sin(k * Math.PI) * 0.22;
    }
    this._dustAcc = Math.min(this._dustAcc, 4);
    dm.instanceMatrix.needsUpdate = true;
    this.dustAlpha.needsUpdate = true;

    // --- Mariposas (solo de día) ---
    const fm = this.flyMesh;
    for (let i = 0; i < fm.count; i++) {
      const f = this.flies[i];
      const a = this.time * f.sp + f.ph;
      if (day < 0.4) { _d.scale.setScalar(0); }
      else {
        _d.position.set(f.cx + Math.cos(a) * f.rad, f.cy + 0.6 + Math.sin(a * 2.3) * 0.35, f.cz + Math.sin(a * 1.3) * f.rad);
        _d.rotation.set(0, -a, 0);
        _d.scale.set(Math.abs(Math.sin(this.time * f.fl + f.ph)) * 0.9 + 0.1, 1, 1);
      }
      _d.updateMatrix();
      fm.setMatrixAt(i, _d.matrix);
    }
    fm.instanceMatrix.needsUpdate = true;

    // --- Aves planeando ---
    const bm = this.birdMesh;
    for (let i = 0; i < bm.count; i++) {
      const b = this.birds[i];
      const a = this.time * b.sp + b.ph;
      if (day < 0.25) { _d.scale.setScalar(0); }
      else {
        _d.position.set(b.cx + Math.cos(a) * b.rad, b.h + Math.sin(a * 0.7) * 3, b.cz + Math.sin(a) * b.rad);
        _d.rotation.set(0, -a, 0);
        _d.scale.set(1.2, 1 + Math.sin(this.time * b.fl + b.ph) * 0.9, 1.2);
      }
      _d.updateMatrix();
      bm.setMatrixAt(i, _d.matrix);
    }
    bm.instanceMatrix.needsUpdate = true;

    // --- Humo de chimeneas (billboards que suben, crecen y se desvanecen) ---
    const sm = this.smokeMesh;
    if (sm.count > 0 && this.chimneys.length) {
      for (let i = 0; i < sm.count; i++) {
        const p = this.puffs[i];
        p.t += dt;
        if (p.t >= p.life) p.t -= p.life;
        const k = p.t / p.life;
        const c = this.chimneys[p.c];
        _d.position.set(
          c.x + this.windDir.x * k * 3.5 * wind + Math.sin(p.t * 1.7 + i) * 0.15,
          c.y + k * 4.5,
          c.z + this.windDir.y * k * 3.5 * wind,
        );
        _d.quaternion.copy(camera.quaternion);
        _d.scale.setScalar(0.5 + k * 2.4);
        _d.updateMatrix();
        sm.setMatrixAt(i, _d.matrix);
        this.smokeAlpha.array[i] = Math.sin(Math.min(1, k * 1.4) * Math.PI) * 0.4 * (0.6 + 0.4 * day);
      }
      _d.rotation.set(0, 0, 0);
      sm.instanceMatrix.needsUpdate = true;
      this.smokeAlpha.needsUpdate = true;
    }
  }

  _updateSkyAndFog(L, day) {
    const w = this.w;
    const u = w.skyMat?.uniforms;
    if (u) {
      u.uTop.value.copy(this.nightTop).lerp(this.dayTop, day);
      u.uMid.value.copy(this.nightMid).lerp(this.dayMid, day);
      u.uLow.value.copy(this.nightLow).lerp(this.dayLow, day);
      u.uCloudLit.value.copy(this.nightCloudLit).lerp(this.dayCloudLit, day);
      u.uStarIntensity.value = this.dayStars + (1.8 - this.dayStars) * (1 - day);
      u.uSunSize.value = L.sunSize ?? 1;
      u.uHalo.value = (L.sunHalo ?? 1) * (0.25 + 0.75 * day);
      u.uCloudCover.value = L.cloudCover ?? 0.5;
    }
    // Sol cálido de hora dorada → luz de luna azulada
    if (w.sunLight) w.sunLight.color.copy(this.sunMoon).lerp(this.sunDay, day);
    if (w.hemiLight) w.hemiLight.color.copy(this.hemiMoon).lerp(this.hemiDay, day);
    // Niebla = horizonte del cielo mezclado con el tono de calima (perspectiva aérea)
    const fog = w.scene.fog;
    if (fog) {
      const mid = this.dayMid;
      this.hazeDay.setRGB(mid.x, mid.y, mid.z).lerp(_c.setHex(L.hazeColor ?? 0xb7a6b8), 1 - (L.hazeSkyMix ?? 0.55));
      this.hazeNight.setHex(L.nightHaze ?? 0x2c3550);
      fog.color.copy(this.hazeNight).lerp(this.hazeDay, day);
      fog.density = L.fogDensity ?? fog.density;
    }
  }
}
