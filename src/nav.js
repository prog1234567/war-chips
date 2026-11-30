// =============================================================
//  NavGrid: rejilla gruesa sobre world.pointBlocked con
//    · FLOW FIELD (Dijkstra desde una meta): un cálculo da la dirección a todos
//      los enemigos a la vez (coste fijo, sin zigzag entre recálculos).
//    · A* de evento (para metas que no son la raíz del campo: última posición
//      vista, puntos de búsqueda...), con celda libre más cercana y suavizado.
//  Uso: enemies.nav = new NavGrid(world);  (rehacer tras generar/cambiar el mapa)
//
//  Celdas: `blocked` (bloqueo real, infranqueable) y `soft` (anillo de inflado
//  alrededor de los muros: transitable pero más cara, para no rozar esquinas
//  sin cerrar pasillos estrechos).
// =============================================================

import * as THREE from 'three';

const _p = new THREE.Vector3();

/** Montículo binario mínimo con claves y valores en arrays paralelos (sin crear pares). */
class MinHeap {
  constructor() { this.k = []; this.v = []; this.topKey = 0; }
  get size() { return this.k.length; }
  clear() { this.k.length = 0; this.v.length = 0; }
  push(key, val) {
    const K = this.k, V = this.v;
    let i = K.length;
    K.push(key); V.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (K[p] <= key) break;
      K[i] = K[p]; V[i] = V[p];
      i = p;
    }
    K[i] = key; V[i] = val;
  }
  /** Devuelve el valor mínimo; su clave queda en this.topKey. */
  pop() {
    const K = this.k, V = this.v;
    const top = V[0];
    this.topKey = K[0];
    const lk = K.pop(), lv = V.pop();
    const n = K.length;
    if (n) {
      let i = 0;
      for (;;) {
        let l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        if (r < n && K[r] < K[l]) l = r;
        if (K[l] >= lk) break;
        K[i] = K[l]; V[i] = V[l];
        i = l;
      }
      K[i] = lk; V[i] = lv;
    }
    return top;
  }
}

export class NavGrid {
  /**
   * @param {object} opts
   *   inflate: celdas de margen alrededor de los muros (0 = sin inflado)
   *   softPenalty: coste extra de pisar una celda inflada (multiplicador = 1 + penalty)
   *   fieldInterval: segundos mínimos entre recálculos del flow field
   */
  constructor(world, cell = 1.5, opts = {}) {
    this.world = world;
    this.cell = cell;
    this.inflate = opts.inflate ?? 1;
    this.softPenalty = opts.softPenalty ?? 2;
    this.fieldInterval = opts.fieldInterval ?? 0.3;
    this.version = 0;       // sube en cada build() (lo usa el debug)
    this.fieldVersion = 0;  // sube en cada recálculo del campo
    this.heap = new MinHeap();
    this.build();
  }

  /** Recalcula la rejilla de celdas bloqueadas. Llamar cada vez que cambie el mapa. */
  build() {
    const w = this.world;
    this.half = w.half;
    this.n = Math.ceil((w.half * 2) / this.cell);
    const n = this.n;
    const total = n * n;
    this.blocked = new Uint8Array(total);
    this.soft = new Uint8Array(total);
    // Buffers reutilizables (evita crear arrays en cada búsqueda)
    this._g = new Float32Array(total);
    this._came = new Int32Array(total);
    this._closed = new Uint8Array(total);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const [x, z] = this.center(i, j);
        _p.set(x, 0.8, z);
        // El 2º argumento ignora las dunas (rampas transitables), como en steer()
        this.blocked[j * n + i] = w.pointBlocked(_p, true) ? 1 : 0;
      }
    }
    // Inflado: las celdas libres junto a un muro pasan a "soft"
    const R = this.inflate;
    if (R > 0) {
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          if (!this.blocked[j * n + i]) continue;
          for (let dj = -R; dj <= R; dj++) {
            for (let di = -R; di <= R; di++) {
              const ni = i + di, nj = j + dj;
              if (ni < 0 || nj < 0 || ni >= n || nj >= n) continue;
              const k = nj * n + ni;
              if (!this.blocked[k]) this.soft[k] = 1;
            }
          }
        }
      }
    }
    // Flow field
    // Float64: con Float32 el redondeo hacía que la clave del montículo superase dist[cur]
    // y se descartaran nodos válidos como "obsoletos" (el campo quedaba incompleto).
    this.fDist = new Float64Array(total).fill(Infinity);
    this.fNext = new Int32Array(total).fill(-1); // celda siguiente hacia la meta
    this.fGoal = -1;
    this.fReqX = 0; this.fReqZ = 0;
    this.fLast = -1e9;
    this.version++;
    this.fieldVersion++;
  }

  center(i, j) {
    return [-this.half + (i + 0.5) * this.cell, -this.half + (j + 0.5) * this.cell];
  }

  cellOf(x, z) {
    const c = (v) => Math.max(0, Math.min(this.n - 1, Math.floor((v + this.half) / this.cell)));
    return [c(x), c(z)];
  }

  isBlockedAt(x, z) {
    const [i, j] = this.cellOf(x, z);
    return this.blocked[j * this.n + i] === 1;
  }

  /** Índice de la celda libre más cercana a (i, j) (ella misma si ya lo está), o -1. */
  nearestFree(i, j, maxR = 6) {
    const n = this.n;
    if (!this.blocked[j * n + i]) return j * n + i;
    for (let r = 1; r <= maxR; r++) {
      let best = -1, bd = Infinity;
      for (let dj = -r; dj <= r; dj++) {
        for (let di = -r; di <= r; di++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
          const ni = i + di, nj = j + dj;
          if (ni < 0 || nj < 0 || ni >= n || nj >= n) continue;
          const k = nj * n + ni;
          if (this.blocked[k]) continue;
          const d = di * di + dj * dj;
          if (d < bd) { bd = d; best = k; }
        }
      }
      if (best >= 0) return best;
    }
    return -1;
  }

  /**
   * ¿Segmento libre para un cuerpo con holgura? Comprueba 3 rayos paralelos
   * (centro y ±margin) contra las celdas bloqueadas: tiene en cuenta el radio.
   */
  lineFree(ax, az, bx, bz, margin = this.cell * 0.45) {
    const dx = bx - ax, dz = bz - az;
    const d = Math.hypot(dx, dz);
    if (d < 1e-6) return true;
    const px = (-dz / d) * margin, pz = (dx / d) * margin;
    const steps = Math.max(1, Math.ceil(d / (this.cell * 0.5)));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const x = ax + dx * t, z = az + dz * t;
      if (this.isBlockedAt(x, z) || this.isBlockedAt(x + px, z + pz) || this.isBlockedAt(x - px, z - pz)) return false;
    }
    return true;
  }

  // ===========================================================
  //  FLOW FIELD
  // ===========================================================
  /**
   * Fija la meta del campo. Solo recalcula si la celda meta cambia y han pasado
   * `fieldInterval` s desde el último cálculo. Devuelve true si recalculó.
   * `now` = reloj en segundos (el del EnemyManager).
   */
  setGoal(x, z, now) {
    this.fReqX = x; this.fReqZ = z;
    const [i, j] = this.cellOf(x, z);
    const goal = this.nearestFree(i, j); // jugador pegado a un muro: busca la celda libre más cercana
    if (goal < 0 || goal === this.fGoal) return false;
    if (now - this.fLast < this.fieldInterval) return false;
    this.fLast = now;
    this.fGoal = goal;
    this.computeField(goal);
    return true;
  }

  /** ¿La meta (x, z) coincide con la raíz actual del campo (a `tol` metros)? */
  fieldNear(x, z, tol = 4) {
    return this.fGoal >= 0 && Math.hypot(x - this.fReqX, z - this.fReqZ) <= tol;
  }

  /** Dijkstra desde la meta sobre toda la rejilla: fDist (coste) y fNext (celda siguiente). */
  computeField(goal) {
    const n = this.n;
    const dist = this.fDist.fill(Infinity);
    const next = this.fNext.fill(-1);
    const heap = this.heap;
    const pen = 1 + this.softPenalty;
    heap.clear();
    dist[goal] = 0;
    heap.push(0, goal);
    while (heap.size) {
      const cur = heap.pop();
      if (heap.topKey > dist[cur]) continue; // entrada obsoleta
      const ci = cur % n, cj = (cur / n) | 0;
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const ni = ci + di, nj = cj + dj;
          if (ni < 0 || nj < 0 || ni >= n || nj >= n) continue;
          const idx = nj * n + ni;
          if (this.blocked[idx]) continue;
          if (di && dj && (this.blocked[cj * n + ni] || this.blocked[nj * n + ci])) continue;
          const nd = dist[cur] + (di && dj ? 1.414 : 1) * (this.soft[idx] ? pen : 1);
          if (nd < dist[idx]) {
            dist[idx] = nd;
            next[idx] = cur; // desde idx se avanza hacia cur (más cerca de la meta)
            heap.push(nd, idx);
          }
        }
      }
    }
    this.fieldVersion++;
  }

  /**
   * Punto [x, z] al que ir desde (x, z) siguiendo el campo. Sigue la cadena de
   * celdas hasta `look` pasos mientras el tramo esté libre (suaviza el zigzag).
   * null si no hay campo, ya está en la meta o su celda no conecta con ella.
   */
  flowTarget(x, z, look = 8) {
    if (this.fGoal < 0) return null;
    const n = this.n;
    let [i, j] = this.cellOf(x, z);
    let idx = j * n + i;
    if (this.fNext[idx] === -1 && idx !== this.fGoal) {
      idx = this.nearestFree(i, j); // el enemigo está en una celda bloqueada: usa la libre más cercana
      if (idx < 0) return null;
    }
    if (idx === this.fGoal) return null;
    let cur = this.fNext[idx];
    if (cur < 0) return null;
    for (let k = 1; k < look; k++) {
      const nx = this.fNext[cur];
      if (nx < 0) break;
      const [cx, cz] = this.center(nx % n, (nx / n) | 0);
      if (!this.lineFree(x, z, cx, cz)) break;
      cur = nx;
    }
    return this.center(cur % n, (cur / n) | 0);
  }

  // ===========================================================
  //  A* de evento
  // ===========================================================
  /**
   * Camino de (x0,z0) a (x1,z1) como lista de puntos [x, z], o null si no hay.
   * Si el origen o el destino caen en una celda bloqueada, usa la libre más cercana.
   * maxNodes limita el coste por búsqueda.
   */
  path(x0, z0, x1, z1, maxNodes = 2500, smooth = true) {
    const n = this.n;
    const [si0, sj0] = this.cellOf(x0, z0);
    const [gi0, gj0] = this.cellOf(x1, z1);
    const start = this.nearestFree(si0, sj0);
    const goal = this.nearestFree(gi0, gj0);
    if (start < 0 || goal < 0) return null;
    if (start === goal) return [[x1, z1]];
    const gi = goal % n, gj = (goal / n) | 0;
    const goalMoved = goal !== gj0 * n + gi0;
    const pen = 1 + this.softPenalty;

    const g = this._g.fill(Infinity);
    const came = this._came.fill(-1);
    const closed = this._closed.fill(0);
    const heap = this.heap;
    heap.clear();

    const h = (i, j) => Math.hypot(i - gi, j - gj);
    g[start] = 0;
    heap.push(h(start % n, (start / n) | 0), start);

    let found = false;
    let iter = 0;
    while (heap.size && iter++ < maxNodes) {
      const cur = heap.pop();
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
          const ng = g[cur] + (di && dj ? 1.414 : 1) * (this.soft[idx] ? pen : 1);
          if (ng < g[idx]) {
            g[idx] = ng;
            came[idx] = cur;
            heap.push(ng + h(ni, nj), idx);
          }
        }
      }
    }
    if (!found) return null;

    const out = [];
    for (let c = goal; c !== start && c !== -1; c = came[c]) {
      out.push(this.center(c % n, (c / n) | 0));
    }
    out.reverse();
    if (!goalMoved && out.length) out[out.length - 1] = [x1, z1]; // termina en el punto exacto
    return smooth ? this.smoothPath(x0, z0, out) : out;
  }

  /** Salta nodos intermedios mientras el tramo directo esté libre (con holgura). */
  smoothPath(x0, z0, pts, look = 12) {
    if (pts.length < 2) return pts;
    const res = [];
    let ax = x0, az = z0, i = 0;
    const L = pts.length;
    while (i < L) {
      let j = Math.min(L - 1, i + look);
      while (j > i && !this.lineFree(ax, az, pts[j][0], pts[j][1])) j--;
      res.push(pts[j]);
      ax = pts[j][0]; az = pts[j][1];
      i = j + 1;
    }
    return res;
  }
}