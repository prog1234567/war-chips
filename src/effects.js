// =============================================================
//  Effects: polvo, chispas, escombros, casquillos, destellos de luz
//  y screen shake.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { bulletDecalTexture, scorchDecalTexture } from './textures.js';

// ---------- Textura de brillo radial (compartida) ----------
let glowTexture = null;
export function getGlowTexture() {
  if (glowTexture) return glowTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.8)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  glowTexture = new THREE.CanvasTexture(c);
  glowTexture.colorSpace = THREE.SRGBColorSpace;
  return glowTexture;
}

const rand = (a, b) => a + Math.random() * (b - a);

// =============================================================
//  Sistema de partículas genérico con un único THREE.Points.
//  Color RGBA por partícula: el alfa se desvanece con la vida.
// =============================================================
class ParticleSystem {
  /**
   * @param {object} o { size, blending, gravity, drag, bounce, map }
   */
  constructor(scene, max, o) {
    this.o = o;
    this.max = max;
    this.limit = max; // tope activo (lo reduce el preset de calidad)
    this.count = 0;
    this.positions = new Float32Array(max * 3);
    this.colors = new Float32Array(max * 4);
    this.velocities = new Float32Array(max * 3);
    this.baseAlpha = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);

    this.geometry = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(this.colors, 4).setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('color', this.colAttr);
    this.geometry.setDrawRange(0, 0);

    this.material = new THREE.PointsMaterial({
      size: o.size,
      map: o.map ?? null,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: o.blending ?? THREE.NormalBlending,
      sizeAttenuation: true,
    });
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  emit(px, py, pz, color, alpha, vx, vy, vz, life) {
    if (this.count >= this.limit) return;
    const i = this.count++;
    const i3 = i * 3, i4 = i * 4;
    this.positions[i3] = px; this.positions[i3 + 1] = py; this.positions[i3 + 2] = pz;
    this.velocities[i3] = vx; this.velocities[i3 + 1] = vy; this.velocities[i3 + 2] = vz;
    this.colors[i4] = color.r; this.colors[i4 + 1] = color.g; this.colors[i4 + 2] = color.b;
    this.colors[i4 + 3] = alpha;
    this.baseAlpha[i] = alpha;
    this.life[i] = this.maxLife[i] = life;
  }

  /** Emite en dirección aleatoria (esfera), con sesgo vertical opcional. */
  burst(pos, color, alpha, n, speedMin, speedMax, lifeMin, lifeMax, upBias = 0) {
    for (let k = 0; k < n; k++) {
      const u = Math.random() * 2 - 1;
      const th = Math.random() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const sp = rand(speedMin, speedMax);
      this.emit(pos.x, pos.y, pos.z, color, alpha,
        s * Math.cos(th) * sp, (u + upBias) * sp, s * Math.sin(th) * sp, rand(lifeMin, lifeMax));
    }
  }

  update(dt) {
    const { gravity, drag, bounce } = this.o;
    const dk = Math.exp(-drag * dt);
    const P = this.positions, V = this.velocities, C = this.colors;
    let i = 0;
    while (i < this.count) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        const last = --this.count;
        if (i !== last) this.copy(last, i);
        continue;
      }
      const i3 = i * 3;
      V[i3] *= dk;
      V[i3 + 2] *= dk;
      V[i3 + 1] = V[i3 + 1] * dk - gravity * dt;
      P[i3] += V[i3] * dt;
      P[i3 + 1] += V[i3 + 1] * dt;
      P[i3 + 2] += V[i3 + 2] * dt;
      if (bounce && P[i3 + 1] < 0.02) {
        P[i3 + 1] = 0.02;
        V[i3 + 1] *= -0.35;
        V[i3] *= 0.5;
        V[i3 + 2] *= 0.5;
      }
      const t = this.life[i] / this.maxLife[i];
      C[i * 4 + 3] = this.baseAlpha[i] * Math.min(1, t * 1.5);
      i++;
    }
    this.geometry.setDrawRange(0, this.count);
    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
  }

  copy(from, to) {
    for (let k = 0; k < 3; k++) {
      this.positions[to * 3 + k] = this.positions[from * 3 + k];
      this.velocities[to * 3 + k] = this.velocities[from * 3 + k];
    }
    for (let k = 0; k < 4; k++) this.colors[to * 4 + k] = this.colors[from * 4 + k];
    this.baseAlpha[to] = this.baseAlpha[from];
    this.life[to] = this.life[from];
    this.maxLife[to] = this.maxLife[from];
  }

  clear() {
    this.count = 0;
    this.geometry.setDrawRange(0, 0);
  }
}

// =============================================================
//  Casquillos de latón (InstancedMesh con física simple)
// =============================================================
class CasingSystem {
  constructor(scene, max) {
    this.max = max;
    this.items = [];
    this.free = []; // pool de objetos de casquillo
    const geo = new THREE.CylinderGeometry(0.012, 0.012, 0.05, 6);
    const mat = new THREE.MeshStandardMaterial({ color: 0xc8a050, metalness: 0.9, roughness: 0.3 });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.dummy = new THREE.Object3D();
  }

  spawn(pos, vel) {
    // Sin hueco: se recicla el casquillo más viejo (el primero), sin crear objetos nuevos
    let c;
    if (this.items.length >= this.max) c = this.items.shift();
    else c = this.free.pop() || { pos: new THREE.Vector3(), vel: new THREE.Vector3(), rot: new THREE.Euler(), ang: new THREE.Vector3() };
    c.pos.copy(pos);
    c.vel.copy(vel);
    c.rot.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    c.ang.set(rand(-20, 20), rand(-20, 20), rand(-20, 20));
    c.life = CONFIG.effects.casingLife;
    this.items.push(c);
  }

  update(dt, world = null) {
    const items = this.items;
    for (let i = items.length - 1; i >= 0; i--) {
      const c = items[i];
      c.life -= dt;
      if (c.life <= 0) { this.free.push(items.splice(i, 1)[0]); continue; }
      c.vel.y -= 15 * dt;
      const nx = c.pos.x + c.vel.x * dt;
      const nz = c.pos.z + c.vel.z * dt;
      if (world && world.pointBlocked({ x: nx, y: c.pos.y, z: nz }, true)) {
        c.vel.x *= -0.45;
        c.vel.z *= -0.45;
      } else {
        c.pos.x = nx;
        c.pos.z = nz;
      }
      c.pos.y += c.vel.y * dt;
      c.rot.x += c.ang.x * dt; c.rot.y += c.ang.y * dt; c.rot.z += c.ang.z * dt;
      const gy = (world ? world.rampHeightAt(c.pos.x, c.pos.z) : 0) + 0.012;
      if (c.pos.y < gy) {
        c.pos.y = gy;
        c.vel.y = Math.abs(c.vel.y) > 0.6 ? -c.vel.y * 0.35 : 0;
        c.vel.x *= 0.6; c.vel.z *= 0.6;
        c.ang.multiplyScalar(0.6);
        if (c.vel.y === 0) c.rot.x = Math.PI / 2; // tumbado en el suelo
      }
    }
    const d = this.dummy;
    for (let i = 0; i < items.length; i++) {
      d.position.copy(items[i].pos);
      d.rotation.copy(items[i].rot);
      d.updateMatrix();
      this.mesh.setMatrixAt(i, d.matrix);
    }
    this.mesh.count = items.length;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear() {
    for (const c of this.items) this.free.push(c);
    this.items.length = 0;
    this.mesh.count = 0;
  }
}

// =============================================================
//  Pool de decals (impactos de bala y marcas de explosión) con
//  InstancedMesh (1 draw call) y desvanecimiento suave por instancia.
// =============================================================
class DecalPool {
  constructor(scene, max, texture, life) {
    this.max = max;
    this.limit = max;
    this.life = life;
    this.cursor = 0;
    this.count = 0;
    this.ages = new Float32Array(max);
    this.alphas = new Float32Array(max);

    const geo = new THREE.PlaneGeometry(1, 1);
    const alphaAttr = new THREE.InstancedBufferAttribute(this.alphas, 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aAlpha', alphaAttr);
    this.alphaAttr = alphaAttr;

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      uniforms: { uMap: { value: texture } },
      vertexShader: /* glsl */ `
        attribute float aAlpha;
        varying vec2 vUv;
        varying float vAlpha;
        void main() {
          vUv = uv;
          vAlpha = aAlpha;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        varying vec2 vUv;
        varying float vAlpha;
        void main() {
          vec4 tex = texture2D(uMap, vUv);
          float a = tex.a * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(tex.rgb, a);
        }`,
    });

    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);

    this._dummy = new THREE.Object3D();
    this._z = new THREE.Vector3(0, 0, 1);
    this._n = new THREE.Vector3();
  }

  spawn(pos, normal, size) {
    const cap = Math.min(this.max, this.limit);
    if (cap <= 0) return;
    const i = this.cursor % cap;
    this.cursor = (this.cursor + 1) % cap;
    if (this.count < cap) this.count++;

    this._n.copy(normal).normalize();
    this._dummy.position.copy(pos).addScaledVector(this._n, 0.012);
    this._dummy.quaternion.setFromUnitVectors(this._z, this._n);
    this._dummy.rotateZ(Math.random() * Math.PI * 2);
    this._dummy.scale.setScalar(size);
    this._dummy.updateMatrix();
    this.mesh.setMatrixAt(i, this._dummy.matrix);
    this.mesh.instanceMatrix.needsUpdate = true;

    this.ages[i] = this.life;
    this.alphas[i] = 1;
    this.alphaAttr.needsUpdate = true;
    this.mesh.count = this.count;
  }

  update(dt) {
    if (this.count === 0) return;
    let dirty = false;
    for (let i = 0; i < this.count; i++) {
      if (this.ages[i] <= 0) continue;
      this.ages[i] -= dt;
      const a = Math.max(0, Math.min(1, this.ages[i] / 2.5));
      if (a !== this.alphas[i]) {
        this.alphas[i] = a;
        dirty = true;
      }
    }
    if (dirty) this.alphaAttr.needsUpdate = true;
  }

  clear() {
    this.cursor = 0;
    this.count = 0;
    this.mesh.count = 0;
    this.ages.fill(0);
    this.alphas.fill(0);
  }
}

// =============================================================
//  Gestor de efectos
// =============================================================
export class Effects {
  constructor(scene) {
    const fx = CONFIG.effects;
    this.time = 0;
    this.trauma = 0; // 0..1, controla la intensidad del screen shake
    this.particleScale = 1;

    // Chispas: brillantes (aditivas), pequeñas, con gravedad y rebote
    this.sparks = new ParticleSystem(scene, fx.maxSparks, {
      size: 0.09, map: getGlowTexture(), blending: THREE.AdditiveBlending, gravity: 14, drag: 1.5, bounce: true,
    });
    // Polvo: nubes grandes, mezcla normal, suben despacio
    this.dust = new ParticleSystem(scene, fx.maxDust, {
      size: 1.3, map: getGlowTexture(), blending: THREE.NormalBlending, gravity: -0.5, drag: 2.5, bounce: false,
    });
    // Escombros: trocitos opacos que caen y rebotan
    this.debris = new ParticleSystem(scene, fx.maxDebris, {
      size: 0.07, blending: THREE.NormalBlending, gravity: 14, drag: 0.8, bounce: true,
    });
    this.casings = new CasingSystem(scene, fx.maxCasings);
    this.bulletDecals = new DecalPool(scene, 200, bulletDecalTexture(), 16);
    this.scorchDecals = new DecalPool(scene, 32, scorchDecalTexture(), 22);

    // Pool de luces para destellos (fijo: añadir/quitar luces recompila shaders)
    this.flashLights = [];
    for (let i = 0; i < 3; i++) {
      const light = new THREE.PointLight(0xffaa55, 0, 10, 2);
      scene.add(light);
      this.flashLights.push({ light, life: 0, maxLife: 1, peak: 0 });
    }
    this.nextLight = 0;

    // Bolas de fuego de las explosiones (sprites que crecen y se apagan)
    this.fireballs = [];
    for (let i = 0; i < 4; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: getGlowTexture(), color: 0xff8a30, blending: THREE.AdditiveBlending,
        depthWrite: false, transparent: true,
      }));
      sprite.visible = false;
      scene.add(sprite);
      this.fireballs.push({ sprite, life: 0, maxLife: 1, size: 1 });
    }

    // Arcos eléctricos / rayos de curación (líneas en zigzag reutilizables)
    this.arcs = [];
    for (let i = 0; i < 16; i++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARC_POINTS * 3), 3));
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
        depthWrite: false, toneMapped: false,
      }));
      line.visible = false;
      line.frustumCulled = false;
      line.userData.noSSAO = true;
      scene.add(line);
      this.arcs.push({ line, life: 0, maxLife: 1 });
    }
    this.nextArc = 0;

    this._c = new THREE.Color();
    this._dustColor = new THREE.Color(0x9c8a6c);
    this._darkDust = new THREE.Color(0x5a5246);
    this._spark = new THREE.Color(0xffc070);
    this._concrete = new THREE.Color(0x6e6a62);
    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
  }

  /** Partículas vivas (para el panel de rendimiento). */
  get particleCount() {
    return this.sparks.count + this.dust.count + this.debris.count;
  }

  setQuality(preset) {
    this.particleScale = preset.particleScale ?? 1;
    // Tope de partículas simultáneas según el preset (los buffers ya están reservados)
    const cap = preset.particleCap ?? 1;
    this.sparks.limit = Math.max(64, Math.round(this.sparks.max * cap));
    this.dust.limit = Math.max(64, Math.round(this.dust.max * cap));
    this.debris.limit = Math.max(64, Math.round(this.debris.max * cap));
    this.bulletDecals.limit = preset.maxDecals ?? 140;
    this.scorchDecals.limit = Math.max(8, Math.round((preset.maxDecals ?? 140) * 0.2));
  }

  // ---------- Screen shake ----------
  addTrauma(amount) {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** Aplica el temblor a la cámara. Llamar DESPUÉS de que el jugador coloque la cámara. */
  applyShake(camera) {
    const s = this.trauma;
    if (s <= 0) return;
    const cfg = CONFIG.effects;
    const t = this.time * cfg.shakeFrequency;
    camera.translateX(noise(t, 1) * cfg.shakeMaxOffset * s);
    camera.translateY(noise(t, 2) * cfg.shakeMaxOffset * s);
    camera.rotation.z += noise(t, 3) * cfg.shakeMaxRoll * s;
  }

  // ---------- Emisores ----------
  /**
   * Impacto de bala.
   * @param {'world'|'soldier'|'armor'} kind
   * @param {number} [color] color del uniforme en impactos a soldados
   */
  impact(point, kind, color, normal = null, surface = 'concrete') {
    const s = this.particleScale;
    const n = (v) => Math.max(1, Math.round(v * s));
    if (kind === 'world') {
      if (surface === 'metal') {
        this.sparks.burst(point, this._spark, 1, n(10), 2.5, 8, 0.12, 0.3, 0.35);
        this.dust.burst(point, this._darkDust, 0.25, 1, 0.2, 0.8, 0.3, 0.6, 0.4);
      } else if (surface === 'wood') {
        this.debris.burst(point, this._c.set(0x8a6440), 1, n(6), 1.4, 4.2, 0.35, 0.75, 0.55);
        this.dust.burst(point, this._dustColor, 0.28, n(2), 0.3, 1.0, 0.4, 0.8, 0.4);
      } else if (surface === 'sand') {
        this.dust.burst(point, this._dustColor, 0.52, n(5), 0.4, 1.8, 0.6, 1.1, 0.7);
        this.debris.burst(point, this._c.set(0x7d6846), 1, n(4), 1.0, 3.0, 0.3, 0.65, 0.6);
      } else {
        this.dust.burst(point, this._dustColor, 0.38, n(3), 0.3, 1.2, 0.5, 0.9, 0.5);
        this.debris.burst(point, this._concrete, 1, n(5), 1.5, 4, 0.4, 0.8, 0.6);
        this.sparks.burst(point, this._spark, 1, n(2), 2, 5, 0.08, 0.2, 0.3);
      }
      if (normal) this.bulletDecals.spawn(point, normal, 0.085 + Math.random() * 0.04);
    } else if (kind === 'armor') {
      this.sparks.burst(point, this._spark, 1, n(8), 3, 8, 0.1, 0.3, 0.3);
      this.debris.burst(point, this._c.set(color ?? 0x333333), 1, n(2), 1, 3, 0.3, 0.6, 0.4);
    } else {
      this._c.set(color ?? 0x555544);
      this.dust.burst(point, this._c, 0.4, n(2), 0.3, 1, 0.3, 0.6, 0.3);
      if (this.lowViolence) {
        this.sparks.burst(point, this._spark, 1, n(4), 1.2, 3.2, 0.1, 0.25, 0.4);
      } else {
        this.debris.burst(point, this._c.set(0x7a1616), 0.85, n(3), 0.9, 2.8, 0.25, 0.5, 0.4);
      }
    }
  }

  /** Humo tenue en la boca del arma. */
  muzzleSmoke(pos) {
    this.dust.burst(pos, this._darkDust, 0.12, 1, 0.2, 0.6, 0.4, 0.7, 1);
  }

  /** Al morir un soldado: nube de polvo + casquillos que salen despedidos. */
  deathBurst(pos, scale, color) {
    const fx = CONFIG.effects;
    const n = Math.round(fx.deathDust * scale);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = rand(0.8, 3) * scale;
      this.dust.emit(
        pos.x + Math.cos(a) * 0.3, rand(0.1, 1.4 * scale), pos.z + Math.sin(a) * 0.3,
        this._dustColor, rand(0.25, 0.5),
        Math.cos(a) * sp, rand(0.2, 1.2), Math.sin(a) * sp, rand(0.8, 1.6)
      );
    }
    this._v.set(pos.x, 1.1 * scale, pos.z);
    this.debris.burst(this._v, this._c.set(color).multiplyScalar(0.7), 1, 10, 1.5, 4, 0.5, 1, 0.6);
    for (let i = 0; i < fx.deathCasings; i++) {
      this.casings.spawn(this._v, this._v2.set(rand(-3, 3), rand(2, 5), rand(-3, 3)));
    }
  }

  /** Nube de polvo a ras de suelo (al aterrizar tras saltar el muro). */
  landDust(pos, scale = 1) {
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const sp = rand(1.5, 3) * scale;
      this.dust.emit(pos.x, 0.15, pos.z, this._dustColor, 0.4,
        Math.cos(a) * sp, rand(0.1, 0.5), Math.sin(a) * sp, rand(0.6, 1.1));
    }
  }

  /** Polvo a ras de suelo detrás del jugador (slide y estela del dash). */
  footDust(pos, dirX, dirZ, n = 2) {
    for (let i = 0; i < n; i++) {
      this.dust.emit(
        pos.x + (Math.random() - 0.5) * 0.5, pos.y + 0.1, pos.z + (Math.random() - 0.5) * 0.5,
        this._dustColor, 0.3 + Math.random() * 0.15,
        -dirX * rand(0.5, 2) + rand(-0.6, 0.6), rand(0.2, 0.8), -dirZ * rand(0.5, 2) + rand(-0.6, 0.6),
        rand(0.5, 0.9)
      );
    }
  }

  ejectCasing(pos, vel) {
    this.casings.spawn(pos, vel);
  }

  /** Explosión: bola de fuego, chispas, humo, escombros y luz. */
  explosion(pos, radius, big = true) {
    const k = (big ? 1 : 0.4) * this.particleScale;
    const fb = this.fireballs.find((f) => f.life <= 0) || this.fireballs[0];
    fb.sprite.position.copy(pos);
    fb.sprite.visible = true;
    fb.life = fb.maxLife = big ? 0.45 : 0.25;
    fb.size = radius * (big ? 1.6 : 1.2);
    this.sparks.burst(pos, this._spark, 1, Math.max(2, Math.round(40 * k)), 4, 14 * (big ? 1 : 0.4) + 3, 0.3, 0.8, 0.5);
    this.debris.burst(pos, this._concrete, 1, Math.max(2, Math.round(20 * k)), 2, 8 * (big ? 1 : 0.4) + 2, 0.5, 1.1, 0.8);
    const smokeN = Math.max(2, Math.round(20 * k));
    for (let i = 0; i < smokeN; i++) {
      this.dust.burst(pos, this._darkDust, 0.5, 1, 0.5, 3 * (big ? 1 : 0.4) + 1, 1, 2, 0.6);
    }
    this._v.set(pos.x, Math.max(0.02, pos.y < 0.5 ? 0.02 : pos.y), pos.z);
    this.scorchDecals.spawn(this._v, this._up, radius * (big ? 1.35 : 0.75));
    this.flashLight(pos, 0xff9040, big ? 80 : 20, big ? 0.35 : 0.15);
  }

  /** Humo oscuro (máquina atascada / bidones). */
  smoke(pos) {
    this.dust.burst(pos, this._darkDust, 0.35, 1, 0.2, 0.8, 1.2, 2, 1.5);
  }

  /** Motas de polvo flotando en el aire (fondo del menú / ambiente del mapa). */
  mote(pos, color = null) {
    this.dust.emit(
      pos.x, pos.y, pos.z,
      color == null ? this._dustColor : this._c.set(color), 0.28,
      (Math.random() - 0.5) * 0.35,
      0.1 + Math.random() * 0.25,
      (Math.random() - 0.5) * 0.35,
      2.5 + Math.random() * 2.0
    );
  }

  /** Chispas de color (luces de la tragaperras al tocar premio). */
  confetti(pos, color, n = 30) {
    this.sparks.burst(pos, this._c.set(color), 1, n, 2, 7, 0.5, 1.2, 1.2);
  }

  /**
   * Arco eléctrico en zigzag entre dos puntos (Tesla, balas eléctricas, curación del médico).
   * @param {number} jag amplitud del zigzag (0 = línea recta)
   */
  arc(from, to, color = 0x80d0ff, life = 0.12, jag = 0.35) {
    const a = this.arcs[this.nextArc];
    this.nextArc = (this.nextArc + 1) % this.arcs.length;
    const pos = a.line.geometry.attributes.position;
    for (let i = 0; i < ARC_POINTS; i++) {
      const t = i / (ARC_POINTS - 1);
      const k = i === 0 || i === ARC_POINTS - 1 ? 0 : jag;
      pos.setXYZ(i,
        from.x + (to.x - from.x) * t + (Math.random() - 0.5) * k,
        from.y + (to.y - from.y) * t + (Math.random() - 0.5) * k,
        from.z + (to.z - from.z) * t + (Math.random() - 0.5) * k);
    }
    pos.needsUpdate = true;
    a.line.material.color.set(color).multiplyScalar(3);
    a.line.material.opacity = 1;
    a.line.visible = true;
    a.life = a.maxLife = life;
    if (jag > 0) this.sparks.burst(to, this._c.set(color), 1, Math.max(1, Math.round(4 * this.particleScale)), 1, 4, 0.1, 0.25, 0.2);
  }

  /** Llamas de una quemadura en un enemigo. */
  burn(pos) {
    this.sparks.burst(pos, this._c.set(0xff7a2a), 1, Math.max(1, Math.round(5 * this.particleScale)), 0.5, 2.2, 0.25, 0.5, 1.4);
  }

  flashLight(pos, color, intensity, duration) {
    const f = this.flashLights[this.nextLight];
    this.nextLight = (this.nextLight + 1) % this.flashLights.length;
    f.light.position.copy(pos);
    f.light.color.set(color);
    f.peak = intensity;
    f.life = f.maxLife = duration;
  }

  update(dt, world = null) {
    this.time += dt;
    this.trauma = Math.max(0, this.trauma - CONFIG.effects.shakeDecay * dt);
    this.sparks.update(dt);
    this.dust.update(dt);
    this.debris.update(dt);
    this.casings.update(dt, world);
    this.bulletDecals.update(dt);
    this.scorchDecals.update(dt);
    for (const fb of this.fireballs) {
      if (fb.life <= 0) continue;
      fb.life -= dt;
      const t = 1 - Math.max(0, fb.life) / fb.maxLife;
      fb.sprite.scale.setScalar(fb.size * (0.3 + Math.sqrt(t) * 0.9));
      fb.sprite.material.opacity = 1 - t;
      if (fb.life <= 0) fb.sprite.visible = false;
    }
    for (const f of this.flashLights) {
      if (f.life <= 0) { f.light.intensity = 0; continue; }
      f.life -= dt;
      f.light.intensity = f.peak * Math.max(0, f.life / f.maxLife);
    }
    for (const a of this.arcs) {
      if (a.life <= 0) continue;
      a.life -= dt;
      a.line.material.opacity = Math.max(0, a.life / a.maxLife);
      if (a.life <= 0) a.line.visible = false;
    }
  }

  clear() {
    this.trauma = 0;
    this.sparks.clear();
    this.dust.clear();
    this.debris.clear();
    this.casings.clear();
    this.bulletDecals.clear();
    this.scorchDecals.clear();
    for (const fb of this.fireballs) { fb.life = 0; fb.sprite.visible = false; }
    for (const f of this.flashLights) { f.life = 0; f.light.intensity = 0; }
    for (const a of this.arcs) { a.life = 0; a.line.visible = false; }
  }
}

const ARC_POINTS = 9;

/** Ruido suave barato (suma de senos) en [-1, 1]. */
function noise(t, seed) {
  return Math.sin(t + seed * 12.9) * 0.6 + Math.sin(t * 2.3 + seed * 7.1) * 0.4;
}
