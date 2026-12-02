// =============================================================
//  Sistema reutilizable de objetivos del Modo Historia (src/story/objectives.js)
//  Muestra el objetivo actual, un marcador 3D en el mundo y una flecha
//  direccional en pantalla con distancia en metros.
// =============================================================

import * as THREE from 'three';

const _proj = new THREE.Vector3();

export class StoryObjectives {
  constructor(scene, camera) {
    this.scene = scene;
    this.camera = camera;
    this.current = null; // { id, title, detail, target: { x, y, z }|null, type, radius }
    this._beacon = null;
    this._ring = null;
    this._geos = [];
    this._mats = [];
    this._markerEl = null;
    this._time = 0;
  }

  _ensureBeacon() {
    if (this._beacon) return;
    const g1 = new THREE.CylinderGeometry(0.18, 0.18, 14, 8);
    const m1 = new THREE.MeshBasicMaterial({
      color: 0xf2c14e, transparent: true, opacity: 0.28, depthWrite: false,
    });
    const g2 = new THREE.RingGeometry(1.4, 1.8, 24).rotateX(-Math.PI / 2);
    const m2 = new THREE.MeshBasicMaterial({
      color: 0xf2c14e, transparent: true, opacity: 0.65, side: THREE.DoubleSide, depthWrite: false,
    });
    this._geos.push(g1, g2);
    this._mats.push(m1, m2);

    this._beacon = new THREE.Mesh(g1, m1);
    this._beacon.visible = false;
    this._ring = new THREE.Mesh(g2, m2);
    this._ring.visible = false;
    this.scene?.add(this._beacon, this._ring);
  }

  _ensureMarkerEl() {
    if (this._markerEl) return this._markerEl;
    let el = document.getElementById('story-obj-marker');
    if (!el) {
      el = document.createElement('div');
      el.id = 'story-obj-marker';
      el.className = 'story-obj-marker hidden';
      el.innerHTML = '<span class="som-arrow">▲</span><span class="som-dist">0 m</span>';
      document.body.appendChild(el);
    }
    this._markerEl = el;
    return el;
  }

  /** Establece el objetivo activo (con target 3D opcional). */
  set(obj) {
    this.current = obj ? { ...obj } : null;
    this._ensureBeacon();
    if (this.current?.target) {
      const { x, y = 0, z } = this.current.target;
      this._beacon.position.set(x, y + 7, z);
      this._ring.position.set(x, y + 0.08, z);
      this._beacon.visible = true;
      this._ring.visible = true;
    } else if (this._beacon) {
      this._beacon.visible = false;
      this._ring.visible = false;
    }
  }

  clear() {
    this.current = null;
    if (this._beacon) this._beacon.visible = false;
    if (this._ring) this._ring.visible = false;
    if (this._markerEl) this._markerEl.classList.add('hidden');
  }

  /** Comprueba si el jugador ha alcanzado el punto objetivo (si type === 'reach'). */
  isReached(playerPos) {
    if (!this.current?.target) return false;
    const r = this.current.radius ?? 4.5;
    return Math.hypot(playerPos.x - this.current.target.x, playerPos.z - this.current.target.z) <= r;
  }

  update(dt, playerPos) {
    this._time += dt;
    const el = this._ensureMarkerEl();
    if (!this.current?.target || !this.camera || !playerPos) {
      el.classList.add('hidden');
      return;
    }

    if (this._ring?.visible) {
      const s = 1 + Math.sin(this._time * 3.5) * 0.12;
      this._ring.scale.setScalar(s);
    }

    const { x, y = 1.6, z } = this.current.target;
    const dist = Math.round(Math.hypot(x - playerPos.x, z - playerPos.z));

    _proj.set(x, y + 1.8, z).project(this.camera);
    const inFront = _proj.z < 1;
    const W = window.innerWidth;
    const H = window.innerHeight;
    let sx = (_proj.x * 0.5 + 0.5) * W;
    let sy = (-_proj.y * 0.5 + 0.5) * H;
    if (!inFront) {
      sx = W - sx;
      sy = H - sy;
    }

    const pad = 42;
    const clampedX = Math.max(pad, Math.min(W - pad, sx));
    const clampedY = Math.max(pad + 20, Math.min(H - pad, sy));
    const offScreen = !inFront || sx < pad || sx > W - pad || sy < pad || sy > H - pad;

    el.classList.remove('hidden');
    el.style.left = `${clampedX.toFixed(0)}px`;
    el.style.top = `${clampedY.toFixed(0)}px`;

    const arrow = el.querySelector('.som-arrow');
    const distEl = el.querySelector('.som-dist');
    if (distEl) distEl.textContent = `${dist} m`;
    if (arrow) {
      if (offScreen) {
        const ang = Math.atan2(sy - H / 2, sx - W / 2) * (180 / Math.PI) + 90;
        arrow.style.transform = `rotate(${ang.toFixed(0)}deg)`;
        arrow.textContent = '▲';
      } else {
        arrow.style.transform = 'rotate(180deg)';
        arrow.textContent = '◆';
      }
    }
  }

  dispose() {
    this.clear();
    if (this._beacon) this.scene?.remove(this._beacon);
    if (this._ring) this.scene?.remove(this._ring);
    this._beacon = null;
    this._ring = null;
    for (const g of this._geos) g.dispose();
    for (const m of this._mats) m.dispose();
    this._geos.length = 0;
    this._mats.length = 0;
    this._markerEl?.remove();
    this._markerEl = null;
  }
}
