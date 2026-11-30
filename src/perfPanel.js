// =============================================================
//  PerfPanel: panel de depuración (F3) con FPS, tiempo de frame,
//  draw calls, triángulos, memoria GPU y entidades activas.
//  Va fuera del HUD para verse también en menús y pausa.
// =============================================================

import { CONFIG } from './config.js';

const HISTORY = 120; // frames para la gráfica y las medias

export class PerfPanel {
  /**
   * @param {THREE.WebGLRenderer} renderer
   * @param {() => Record<string, string|number>} collect  líneas extra (entidades, estado...)
   */
  constructor(renderer, collect) {
    this.renderer = renderer;
    this.collect = collect;
    this.visible = false;
    this.times = new Float32Array(HISTORY); // ms por frame (CPU + envío a GPU)
    this.head = 0;
    this.filled = 0;
    this.refreshT = 0;
    this.frame = { calls: 0, triangles: 0, points: 0, lines: 0 };

    const root = (this.root = document.createElement('div'));
    root.id = 'perf-panel';
    root.className = 'hidden';
    root.innerHTML = '<div class="pp-title">RENDIMIENTO · F3</div><div class="pp-body"></div><canvas width="226" height="40"></canvas>';
    document.body.appendChild(root);
    this.body = root.querySelector('.pp-body');
    this.canvas = root.querySelector('canvas');
    this.g = this.canvas.getContext('2d');
  }

  toggle(on = !this.visible) {
    if (!CONFIG.debug.enabled) return;
    this.visible = on;
    this.root.classList.toggle('hidden', !on);
  }

  /** Guarda lo que ha dibujado el renderer en este frame (llamar justo después de composer.render()). */
  captureRenderInfo() {
    const r = this.renderer.info.render;
    this.frame.calls = r.calls;
    this.frame.triangles = r.triangles;
    this.frame.points = r.points;
    this.frame.lines = r.lines;
  }

  /** @param {number} frameMs tiempo real entre frames  @param {number} workMs tiempo de CPU del frame */
  record(frameMs, workMs) {
    this.times[this.head] = frameMs;
    this.head = (this.head + 1) % HISTORY;
    this.filled = Math.min(HISTORY, this.filled + 1);
    this.lastWork = workMs;
    if (!this.visible) return;
    this.refreshT += frameMs;
    if (this.refreshT < 250) return; // refrescar el texto 4 veces por segundo
    this.refreshT = 0;
    this.render();
  }

  stats() {
    let sum = 0, max = 0;
    const sorted = [];
    for (let i = 0; i < this.filled; i++) {
      const t = this.times[i];
      sum += t;
      if (t > max) max = t;
      sorted.push(t);
    }
    sorted.sort((a, b) => b - a);
    const avg = this.filled ? sum / this.filled : 0;
    const low1 = sorted.length ? sorted[Math.max(0, Math.floor(sorted.length * 0.01))] : 0;
    return { avg, max, fps: avg > 0 ? 1000 / avg : 0, low1Fps: low1 > 0 ? 1000 / low1 : 0 };
  }

  render() {
    const s = this.stats();
    const mem = this.renderer.info.memory;
    const progs = this.renderer.info.programs?.length ?? 0;
    const f = this.frame;
    const cls = (v, warn, bad) => (v >= bad ? 'pp-bad' : v >= warn ? 'pp-warn' : '');
    const fpsCls = s.fps < 45 ? 'pp-bad' : s.fps < 58 ? 'pp-warn' : '';
    const lines = [
      `<span class="${fpsCls}">FPS ${s.fps.toFixed(0).padStart(4)}</span>   1% bajo ${s.low1Fps.toFixed(0)}`,
      `FRAME ${s.avg.toFixed(2)} ms  máx <span class="${cls(s.max, 25, 50)}">${s.max.toFixed(1)}</span>`,
      `CPU   ${(this.lastWork ?? 0).toFixed(2)} ms`,
      `DRAW CALLS <span class="${cls(f.calls, 900, 1600)}">${f.calls}</span>`,
      `TRIÁNGULOS ${(f.triangles / 1000).toFixed(1)}k  puntos ${f.points}`,
      `GEOMETRÍAS ${mem.geometries}  TEXTURAS ${mem.textures}  SHADERS ${progs}`,
    ];
    if (performance.memory) {
      lines.push(`HEAP JS ${(performance.memory.usedJSHeapSize / 1048576).toFixed(0)} MB`);
    }
    const extra = this.collect?.() ?? {};
    for (const [k, v] of Object.entries(extra)) lines.push(`${k} ${v}`);
    this.body.innerHTML = lines.join('\n');
    this.drawGraph();
  }

  drawGraph() {
    const g = this.g;
    const W = this.canvas.width, H = this.canvas.height;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(139,224,255,0.08)';
    g.fillRect(0, 0, W, H);
    // Líneas guía a 16.7 ms (60 FPS) y 33.3 ms (30 FPS)
    const y = (ms) => H - Math.min(H, (ms / 50) * H);
    g.strokeStyle = 'rgba(125,255,106,0.35)';
    g.beginPath(); g.moveTo(0, y(16.7)); g.lineTo(W, y(16.7)); g.stroke();
    g.strokeStyle = 'rgba(255,110,97,0.35)';
    g.beginPath(); g.moveTo(0, y(33.3)); g.lineTo(W, y(33.3)); g.stroke();
    const bw = W / HISTORY;
    const start = this.filled < HISTORY ? 0 : this.head; // el más antiguo primero
    for (let i = 0; i < this.filled; i++) {
      const t = this.times[(start + i) % HISTORY];
      g.fillStyle = t > 33.3 ? '#ff6e61' : t > 17.5 ? '#ffb43a' : '#8be0ff';
      g.fillRect(i * bw, y(t), Math.max(1, bw - 0.5), H - y(t));
    }
  }
}
