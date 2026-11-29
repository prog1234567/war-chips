// =============================================================
//  Textures: texturas procedurales generadas con canvas (sin archivos).
// =============================================================

import * as THREE from 'three';

const cache = new Map();
const rand = (a, b) => a + Math.random() * (b - a);

function makeCanvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')];
}

/** Ruido por píxel encima de lo que haya en el canvas. */
function addNoise(ctx, size, amount) {
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * amount;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

/** Manchas suaves claras/oscuras (suciedad, desgaste). */
function addBlotches(ctx, size, count, color, maxR, alpha) {
  for (let i = 0; i < count; i++) {
    const x = Math.random() * size, y = Math.random() * size, r = rand(maxR * 0.3, maxR);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${color},${alpha})`);
    g.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

function addCracks(ctx, size, count, color, width) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  for (let i = 0; i < count; i++) {
    let x = Math.random() * size, y = Math.random() * size;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < 8; s++) {
      x += rand(-18, 18); y += rand(-18, 18);
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}

function toTexture(canvas, rx = 1, ry = 1) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function cached(key, fn) {
  if (!cache.has(key)) cache.set(key, fn());
  return cache.get(key);
}

const hexToRgb = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];

// ---------- Texturas concretas ----------

/** Asfalto agrietado con manchas. */
export function asphaltTexture() {
  return cached('asphalt', () => {
    const S = 512;
    const [c, ctx] = makeCanvas(S);
    ctx.fillStyle = '#3d3b37';
    ctx.fillRect(0, 0, S, S);
    addBlotches(ctx, S, 40, '20,18,15', 90, 0.35);
    addBlotches(ctx, S, 25, '110,100,85', 70, 0.18); // polvo
    addCracks(ctx, S, 14, 'rgba(15,14,12,0.7)', 1.5);
    addNoise(ctx, S, 40);
    return toTexture(c, 8, 8);
  });
}

/** Hormigón con juntas de paneles y churretes. */
export function concreteTexture() {
  return cached('concrete', () => {
    const S = 512;
    const [c, ctx] = makeCanvas(S);
    ctx.fillStyle = '#8a857b';
    ctx.fillRect(0, 0, S, S);
    addBlotches(ctx, S, 30, '60,55,48', 80, 0.3);
    // Churretes verticales de humedad
    for (let i = 0; i < 25; i++) {
      const x = Math.random() * S;
      const g = ctx.createLinearGradient(0, 0, 0, S);
      g.addColorStop(0, 'rgba(50,45,38,0.35)');
      g.addColorStop(1, 'rgba(50,45,38,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, rand(3, 12), rand(S * 0.3, S));
    }
    // Juntas de panel
    ctx.fillStyle = 'rgba(40,36,30,0.8)';
    ctx.fillRect(0, 0, 4, S);
    ctx.fillRect(0, S - 6, S, 6);
    addCracks(ctx, S, 6, 'rgba(40,36,30,0.6)', 1);
    addNoise(ctx, S, 30);
    return toTexture(c);
  });
}

/** Chapa ondulada de contenedor con óxido. */
export function containerTexture(hex) {
  return cached(`container-${hex}`, () => {
    const S = 256;
    const [c, ctx] = makeCanvas(S);
    const [r, g, b] = hexToRgb(hex);
    for (let x = 0; x < S; x++) {
      const k = 0.78 + 0.22 * Math.sin((x / S) * Math.PI * 2 * 14);
      ctx.fillStyle = `rgb(${r * k | 0},${g * k | 0},${b * k | 0})`;
      ctx.fillRect(x, 0, 1, S);
    }
    addBlotches(ctx, S, 18, '120,60,25', 40, 0.45);  // óxido
    addBlotches(ctx, S, 10, '30,25,20', 50, 0.3);
    addNoise(ctx, S, 25);
    return toTexture(c);
  });
}

/** Tablones de madera (cajas de munición). */
export function woodTexture() {
  return cached('wood', () => {
    const S = 256;
    const [c, ctx] = makeCanvas(S);
    ctx.fillStyle = '#6b5638';
    ctx.fillRect(0, 0, S, S);
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = `rgba(0,0,0,${rand(0.05, 0.2)})`;
      ctx.fillRect(0, (i * S) / 4, S, S / 4);
      ctx.fillStyle = 'rgba(30,20,10,0.8)';
      ctx.fillRect(0, (i * S) / 4, S, 3);
    }
    for (let i = 0; i < 60; i++) {
      ctx.strokeStyle = `rgba(40,28,15,${rand(0.1, 0.3)})`;
      ctx.beginPath();
      const y = Math.random() * S;
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(S / 3, y + rand(-6, 6), (2 * S) / 3, y + rand(-6, 6), S, y);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(25,18,10,0.9)';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, S - 8, S - 8);
    addNoise(ctx, S, 20);
    return toTexture(c);
  });
}

/** Tela de saco (arpillera). */
export function burlapTexture() {
  return cached('burlap', () => {
    const S = 128;
    const [c, ctx] = makeCanvas(S);
    ctx.fillStyle = '#8f7d58';
    ctx.fillRect(0, 0, S, S);
    for (let i = 0; i < S; i += 3) {
      ctx.fillStyle = 'rgba(60,50,30,0.25)';
      ctx.fillRect(i, 0, 1, S);
      ctx.fillRect(0, i, S, 1);
    }
    addBlotches(ctx, S, 8, '50,40,25', 30, 0.3);
    addNoise(ctx, S, 30);
    return toTexture(c);
  });
}

/** Metal pintado y rayado (vehículos, barriles). */
export function paintedMetalTexture(hex) {
  return cached(`metal-${hex}`, () => {
    const S = 256;
    const [c, ctx] = makeCanvas(S);
    const [r, g, b] = hexToRgb(hex);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(0, 0, S, S);
    addBlotches(ctx, S, 15, '25,22,18', 50, 0.35);
    addBlotches(ctx, S, 10, '110,65,30', 25, 0.35);
    ctx.strokeStyle = 'rgba(180,170,150,0.15)';
    for (let i = 0; i < 40; i++) {
      ctx.beginPath();
      const x = Math.random() * S, y = Math.random() * S;
      ctx.moveTo(x, y);
      ctx.lineTo(x + rand(-25, 25), y + rand(-6, 6));
      ctx.stroke();
    }
    addNoise(ctx, S, 22);
    return toTexture(c);
  });
}

// ---------- Fichas de casino (acento de gambling) ----------

/** Canto de la ficha: franjas blancas y rojas. */
export function chipEdgeTexture() {
  return cached('chip-edge', () => {
    const [c, ctx] = makeCanvas(128);
    for (let i = 0; i < 16; i++) {
      ctx.fillStyle = i % 2 ? '#f5e6c0' : '#c0121e';
      ctx.fillRect(i * 8, 0, 8, 128);
    }
    return toTexture(c);
  });
}

/** Cara de la ficha: dorada con anillo y marcas. */
export function chipFaceTexture() {
  return cached('chip-face', () => {
    const S = 128;
    const [c, ctx] = makeCanvas(S);
    const g = ctx.createRadialGradient(S / 2, S / 2, 4, S / 2, S / 2, S / 2);
    g.addColorStop(0, '#fff1a8');
    g.addColorStop(0.6, '#e0a419');
    g.addColorStop(1, '#8a5a00');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = '#7a1010';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S * 0.36, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#f5e6c0';
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ctx.fillRect(S / 2 + Math.cos(a) * S * 0.44 - 4, S / 2 + Math.sin(a) * S * 0.44 - 4, 8, 8);
    }
    const t = toTexture(c);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}
