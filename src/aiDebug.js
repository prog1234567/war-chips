// =============================================================
//  AIDebug: capa de depuración de la IA enemiga.
//  Dibuja: celdas bloqueadas (rojo) e infladas (naranja), flow field (flechas),
//  caminos (verde = flow field, magenta = A*), rol sobre la cabeza
//  (rojo rush · azul flank · verde hold) y lastSeen (amarillo = va hacia allí,
//  cian = buscando).
//
//  Uso:
//    const aiDebug = new AIDebug(scene);
//    window.addEventListener('keydown', (ev) => { if (ev.code === 'F3') aiDebug.toggle(); });
//    // cada frame, después de enemies.update(...):
//    aiDebug.update(enemies);
//  aiDebug.showField = true  → muestra también el campo de flujo.
// =============================================================

import * as THREE from 'three';

const ROLE_COLOR = {
  rush: new THREE.Color(1, 0.2, 0.2),
  flank: new THREE.Color(0.25, 0.6, 1),
  hold: new THREE.Color(0.25, 0.9, 0.35),
};
const SEEN_COLOR = { hunt: new THREE.Color(1, 0.9, 0.1), search: new THREE.Color(0.2, 1, 1) };
const C_FIELD = new THREE.Color(0.2, 1, 0.4);
const C_ASTAR = new THREE.Color(1, 0.2, 1);
const C_ARROW = new THREE.Color(0.3, 0.5, 0.3);

const _o = new THREE.Object3D();

function noSsao(obj) {
  obj.userData.noSSAO = true;
  obj.frustumCulled = false;
  obj.renderOrder = 999;
  return obj;
}

export class AIDebug {
  constructor(scene, maxEnemies = 64, maxPathPoints = 14) {
    this.scene = scene;
    this.enabled = false;
    this.showField = false;
    this.max = maxEnemies;
    this.maxPathPoints = maxPathPoints;
    this.gridVersion = -1;
    this.fieldVersion = -1;

    this.root = new THREE.Group();
    this.root.visible = false;
    scene.add(this.root);

    // Marcadores de rol (sobre la cabeza) y de lastSeen (en el suelo)
    const mkInstanced = (geo) => {
      const mat = new THREE.MeshBasicMaterial({ depthTest: false, transparent: true, opacity: 0.9, toneMapped: false });
      const mesh = noSsao(new THREE.InstancedMesh(geo, mat, maxEnemies));
      mesh.count = 0;
      mesh.setColorAt(0, new THREE.Color(1, 1, 1)); // reserva el buffer de color
      this.root.add(mesh);
      return mesh;
    };
    this.roleMesh = mkInstanced(new THREE.SphereGeometry(0.2, 8, 6));
    this.seenMesh = mkInstanced(new THREE.OctahedronGeometry(0.3));

    // Líneas de camino: enemigo -> nodos
    const segs = maxEnemies * (maxPathPoints + 1);
    this.pathPos = new Float32Array(segs * 2 * 3);
    this.pathCol = new Float32Array(segs * 2 * 3);
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(this.pathPos, 3).setUsage(THREE.DynamicDrawUsage));
    pg.setAttribute('color', new THREE.BufferAttribute(this.pathCol, 3).setUsage(THREE.DynamicDrawUsage));
    pg.setDrawRange(0, 0);
    this.pathLines = noSsao(new THREE.LineSegments(pg, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false })));
    this.root.add(this.pathLines);

    this.gridMesh = null;
    this.fieldLines = null;
  }

  toggle(on = !this.enabled) {
    this.enabled = on;
    this.root.visible = on;
  }

  // ---------- Rejilla bloqueada / inflada ----------
  buildGrid(nav) {
    if (this.gridMesh) { this.root.remove(this.gridMesh); this.gridMesh.geometry.dispose(); this.gridMesh.material.dispose(); }
    const n = nav.n;
    let count = 0;
    for (let k = 0; k < n * n; k++) if (nav.blocked[k] || nav.soft[k]) count++;
    const geo = new THREE.PlaneGeometry(nav.cell * 0.92, nav.cell * 0.92).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.35, depthWrite: false, toneMapped: false });
    const mesh = noSsao(new THREE.InstancedMesh(geo, mat, Math.max(1, count)));
    mesh.renderOrder = 990;
    const red = new THREE.Color(1, 0.15, 0.15), orange = new THREE.Color(1, 0.6, 0.1);
    let m = 0;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = j * n + i;
        if (!nav.blocked[k] && !nav.soft[k]) continue;
        const [x, z] = nav.center(i, j);
        _o.position.set(x, 0.08, z);
        _o.updateMatrix();
        mesh.setMatrixAt(m, _o.matrix);
        mesh.setColorAt(m, nav.blocked[k] ? red : orange);
        m++;
      }
    }
    mesh.count = count;
    this.gridMesh = mesh;
    this.root.add(mesh);
    this.gridVersion = nav.version;
  }

  // ---------- Flechas del flow field ----------
  buildField(nav) {
    const n = nav.n;
    if (!this.fieldLines) {
      const g = new THREE.BufferGeometry();
      this.fieldPos = new Float32Array(n * n * 2 * 3);
      g.setAttribute('position', new THREE.BufferAttribute(this.fieldPos, 3).setUsage(THREE.DynamicDrawUsage));
      this.fieldLines = noSsao(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: C_ARROW, depthTest: false })));
      this.fieldLines.renderOrder = 991;
      this.root.add(this.fieldLines);
    }
    let v = 0;
    for (let k = 0; k < n * n; k++) {
      const nx = nav.fNext[k];
      if (nx < 0) continue;
      const [ax, az] = nav.center(k % n, (k / n) | 0);
      const [bx, bz] = nav.center(nx % n, (nx / n) | 0);
      const f = nav.cell * 0.4 / Math.hypot(bx - ax, bz - az);
      this.fieldPos.set([ax, 0.2, az, ax + (bx - ax) * f * 2, 0.2, az + (bz - az) * f * 2], v);
      v += 6;
    }
    this.fieldLines.geometry.attributes.position.needsUpdate = true;
    this.fieldLines.geometry.setDrawRange(0, v / 3);
    this.fieldVersion = nav.fieldVersion;
  }

  /** Llamar cada frame (después de enemies.update). Sin coste si está desactivado. */
  update(enemies) {
    if (!this.enabled) return;
    const nav = enemies.nav;
    if (nav) {
      if (nav.version !== this.gridVersion) this.buildGrid(nav);
      if (this.fieldLines) this.fieldLines.visible = this.showField;
      if (this.showField && nav.fieldVersion !== this.fieldVersion) this.buildField(nav);
    }

    let r = 0, s = 0, v = 0;
    const P = this.pathPos, C = this.pathCol;
    const seg = (ax, ay, az, bx, by, bz, col) => {
      P[v] = ax; P[v + 1] = ay; P[v + 2] = az; P[v + 3] = bx; P[v + 4] = by; P[v + 5] = bz;
      C[v] = col.r; C[v + 1] = col.g; C[v + 2] = col.b; C[v + 3] = col.r; C[v + 4] = col.g; C[v + 5] = col.b;
      v += 6;
    };

    for (const e of enemies.list) {
      if (e.state !== 'active' || r >= this.max) continue;
      const ex = e.position.x, ey = e.position.y, ez = e.position.z;

      // Rol sobre la cabeza
      _o.position.set(ex, ey + e.height + 0.5, ez);
      _o.updateMatrix();
      this.roleMesh.setMatrixAt(r, _o.matrix);
      this.roleMesh.setColorAt(r, ROLE_COLOR[e.role] ?? ROLE_COLOR.hold);
      r++;

      // lastSeen
      if (e.lastSeen) {
        _o.position.set(e.lastSeen.x, 0.4, e.lastSeen.z);
        _o.updateMatrix();
        this.seenMesh.setMatrixAt(s, _o.matrix);
        this.seenMesh.setColorAt(s, SEEN_COLOR[e.mode] ?? SEEN_COLOR.hunt);
        s++;
      }

      // Camino: nodos A* (magenta) o siguiente punto del flow field (verde)
      if (e.path?.length) {
        let ax = ex, az = ez;
        const nPts = Math.min(e.path.length, this.maxPathPoints);
        for (let k = 0; k < nPts; k++) {
          const [bx, bz] = e.path[k];
          seg(ax, ey + 0.3, az, bx, 0.3, bz, C_ASTAR);
          ax = bx; az = bz;
        }
      } else if (e.navPt) {
        seg(ex, ey + 0.3, ez, e.navPt[0], 0.3, e.navPt[1], C_FIELD);
      }
    }

    this.roleMesh.count = r;
    this.roleMesh.instanceMatrix.needsUpdate = true;
    if (this.roleMesh.instanceColor) this.roleMesh.instanceColor.needsUpdate = true;
    this.seenMesh.count = s;
    this.seenMesh.instanceMatrix.needsUpdate = true;
    if (this.seenMesh.instanceColor) this.seenMesh.instanceColor.needsUpdate = true;
    this.pathLines.geometry.attributes.position.needsUpdate = true;
    this.pathLines.geometry.attributes.color.needsUpdate = true;
    this.pathLines.geometry.setDrawRange(0, v / 3);
  }
}