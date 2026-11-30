// =============================================================
//  NavGrid: rejilla gruesa sobre world.pointBlocked + A* para que los
//  enemigos rodeen muros en vez de empujar contra ellos.
//  Uso: enemies.nav = new NavGrid(world);  (rehacer tras generar/cambiar el mapa)
// =============================================================

import * as THREE from 'three';

const _p = new THREE.Vector3();

export class NavGrid {
  constructor(world, cell = 1.5) {
    this.world = world;
    this.cell = cell;
    this.build();
  }

  /** Recalcula la rejilla de celdas bloqueadas. Llamar cada vez que cambie el mapa. */
  build() {
    const w = this.world;
    this.half = w.half;
    this.n = Math.ceil((w.half * 2) / this.cell);
    const total = this.n * this.n;
    this.blocked = new Uint8Array(total);
    // Buffers reutilizables (evita crear arrays en cada búsqueda)
    this._g = new Float32Array(total);
    this._came = new Int32Array(total);
    this._closed = new Uint8Array(total);
    for (let j = 0; j < this.n; j++) {
      for (let i = 0; i < this.n; i++) {
        const [x, z] = this.center(i, j);
        _p.set(x, 0.8, z);
        // El 2º argumento ignora las dunas (rampas transitables), como en steer()
        this.blocked[j * this.n + i] = w.pointBlocked(_p, true) ? 1 : 0;
      }
    }
  }

  center(i, j) {
    return [-this.half + (i + 0.5) * this.cell, -this.half + (j + 0.5) * this.cell];
  }

  cellOf(x, z) {
    const c = (v) => Math.max(0, Math.min(this.n - 1, Math.floor((v + this.half) / this.cell)));
    return [c(x), c(z)];
  }

  /**
   * Camino de (x0,z0) a (x1,z1) como lista de puntos [x, z], o null si no hay.
   * maxNodes limita el coste por búsqueda.
   */
  path(x0, z0, x1, z1, maxNodes = 2500) {
    const n = this.n;
    const [si, sj] = this.cellOf(x0, z0);
    const [gi, gj] = this.cellOf(x1, z1);
    const start = sj * n + si;
    const goal = gj * n + gi;
    if (this.blocked[goal]) return null;

    const g = this._g.fill(Infinity);
    const came = this._came.fill(-1);
    const closed = this._closed.fill(0);

    // Montículo binario (min-heap) por coste f
    const heap = [];
    const push = (f, idx) => {
      heap.push([f, idx]);
      let k = heap.length - 1;
      while (k > 0) {
        const p = (k - 1) >> 1;
        if (heap[p][0] <= heap[k][0]) break;
        [heap[p], heap[k]] = [heap[k], heap[p]];
        k = p;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let k = 0;
        for (;;) {
          const l = 2 * k + 1, r = l + 1;
          let m = k;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === k) break;
          [heap[m], heap[k]] = [heap[k], heap[m]];
          k = m;
        }
      }
      return top;
    };

    const h = (i, j) => Math.hypot(i - gi, j - gj);
    g[start] = 0;
    push(h(si, sj), start);

    let found = false;
    let iter = 0;
    while (heap.length && iter++ < maxNodes) {
      const [, cur] = pop();
      if (closed[cur]) continue;
      closed[cur] = 1;
      if (cur === goal) { found = true; break; }
      const ci = cur % n, cj = (cur / n) | 0;
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const ni = ci + di, nj = cj + dj;
          if (ni < 0 || nj < 0 || ni >= n || nj >= n) continue;
          const idx = nj * n + ni;
          if (this.blocked[idx] || closed[idx]) continue;
          // No cortar esquinas en diagonal
          if (di && dj && (this.blocked[cj * n + ni] || this.blocked[nj * n + ci])) continue;
          const ng = g[cur] + (di && dj ? 1.414 : 1);
          if (ng < g[idx]) {
            g[idx] = ng;
            came[idx] = cur;
            push(ng + h(ni, nj), idx);
          }
        }
      }
    }
    if (!found) return null;

    const out = [];
    for (let c = goal; c !== start && c !== -1; c = came[c]) {
      out.push(this.center(c % n, (c / n) | 0));
    }
    return out.reverse();
  }
}