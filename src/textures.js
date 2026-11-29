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

function toTexture(canvas, rx = 1, ry = 1, srgb = true) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Genera un normal map tangente (Sobel) a partir de la luminancia de un canvas. */
function canvasToNormal(srcCanvas, strength = 2.0, rx = 1, ry = 1) {
  const S = srcCanvas.width;
  const sctx = srcCanvas.getContext('2d');
  const src = sctx.getImageData(0, 0, S, S).data;
  const [nc, nctx] = makeCanvas(S);
  const out = nctx.createImageData(S, S);
  const d = out.data;
  const lum = (x, y) => {
    const ix = ((x % S) + S) % S;
    const iy = ((y % S) + S) % S;
    const idx = (iy * S + ix) * 4;
    return (src[idx] * 0.3 + src[idx + 1] * 0.59 + src[idx + 2] * 0.11) / 255;
  };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const tl = lum(x - 1, y - 1), t = lum(x, y - 1), tr = lum(x + 1, y - 1);
      const l = lum(x - 1, y), r = lum(x + 1, y);
      const bl = lum(x - 1, y + 1), b = lum(x, y + 1), br = lum(x + 1, y + 1);
      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const nz = 1.0;
      const len = Math.hypot(dx, dy, nz);
      const i = (y * S + x) * 4;
      d[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      d[i + 1] = ((-dy / len) * 0.5 + 0.5) * 255;
      d[i + 2] = ((nz / len) * 0.5 + 0.5) * 255;
      d[i + 3] = 255;
    }
  }
  nctx.putImageData(out, 0, 0);
  return toTexture(nc, rx, ry, false);
}

/** Genera un mapa de rugosidad o metalicidad a partir de la luminancia de un canvas. */
function canvasToScalar(srcCanvas, minV, maxV, invert = false, rx = 1, ry = 1) {
  const S = srcCanvas.width;
  const src = srcCanvas.getContext('2d').getImageData(0, 0, S, S).data;
  const [rc, rctx] = makeCanvas(S);
  const out = rctx.createImageData(S, S);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    let v = (src[i] * 0.3 + src[i + 1] * 0.59 + src[i + 2] * 0.11) / 255;
    if (invert) v = 1 - v;
    const c = Math.max(0, Math.min(255, Math.round((minV + v * (maxV - minV)) * 255)));
    d[i] = d[i + 1] = d[i + 2] = c;
    d[i + 3] = 255;
  }
  rctx.putImageData(out, 0, 0);
  return toTexture(rc, rx, ry, false);
}

function cached(key, fn) {
  if (!cache.has(key)) cache.set(key, fn());
  return cache.get(key);
}

const hexToRgb = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];

// ---------- Texturas concretas ----------

/** Asfalto agrietado con manchas (PBR completo). */
export function asphaltPBR() {
  return cached('asphalt-pbr', () => {
    const S = 512;
    const [c, ctx] = makeCanvas(S);
    ctx.fillStyle = '#3d3b37';
    ctx.fillRect(0, 0, S, S);
    addBlotches(ctx, S, 40, '20,18,15', 90, 0.35);
    addBlotches(ctx, S, 25, '110,100,85', 70, 0.18); // polvo
    addCracks(ctx, S, 14, 'rgba(15,14,12,0.7)', 1.5);
    addNoise(ctx, S, 36);

    const roughMap = canvasToScalar(c, 0.72, 0.96, true, 8, 8);
    const normMap = canvasToNormal(c, 2.2, 8, 8);
    return { map: toTexture(c, 8, 8), normalMap: normMap, roughnessMap: roughMap };
  });
}

/** Máscara orgánica suave para charcos individuales (no repetidos). */
export function puddleAlphaTexture() {
  return cached('puddle-alpha', () => {
    const S = 256;
    const [c, ctx] = makeCanvas(S);
    ctx.clearRect(0, 0, S, S);
    for (let i = 0; i < 7; i++) {
      const x = S * 0.5 + rand(-36, 36);
      const y = S * 0.5 + rand(-36, 36);
      const r = rand(42, 76);
      const g = ctx.createRadialGradient(x, y, r * 0.2, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.85)');
      g.addColorStop(0.65, 'rgba(255,255,255,0.45)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    const t = toTexture(c);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}

export function asphaltTexture() {
  return asphaltPBR().map;
}

/** Arena compactada de desierto con dunas suaves y grava (PBR completo). */
export function sandPBR() {
  return cached('sand-pbr', () => {
    const S = 512;
    const [c, ctx] = makeCanvas(S);
    ctx.fillStyle = '#a8875a';
    ctx.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 2) {
      const wave = Math.sin((y / S) * Math.PI * 10) * 8;
      ctx.fillStyle = `rgba(198,162,110,${0.12 + 0.06 * Math.sin(y * 0.08)})`;
      ctx.fillRect(0, y, S, 2);
      if (wave > 4) {
        ctx.fillStyle = 'rgba(110,82,48,0.08)';
        ctx.fillRect(0, y, S, 1);
      }
    }
    addBlotches(ctx, S, 24, '135,100,62', 70, 0.22);
    addBlotches(ctx, S, 18, '215,182,132', 55, 0.16);
    addNoise(ctx, S, 26);
    return {
      map: toTexture(c, 8, 8),
      normalMap: canvasToNormal(c, 1.8, 8, 8),
      roughnessMap: canvasToScalar(c, 0.82, 0.98, true, 8, 8),
    };
  });
}

/** Asfalto oscuro húmedo para mapa nocturno/neón (PBR completo). */
export function darkAsphaltPBR() {
  return cached('dark-asphalt-pbr', () => {
    const S = 512;
    const [c, ctx] = makeCanvas(S);
    ctx.fillStyle = '#25272d';
    ctx.fillRect(0, 0, S, S);
    addBlotches(ctx, S, 35, '14,16,20', 85, 0.35);
    addBlotches(ctx, S, 18, '62,68,82', 65, 0.15);
    addCracks(ctx, S, 12, 'rgba(10,11,14,0.75)', 1.5);
    addNoise(ctx, S, 26);
    return {
      map: toTexture(c, 8, 8),
      normalMap: canvasToNormal(c, 2.0, 8, 8),
      roughnessMap: canvasToScalar(c, 0.48, 0.88, true, 8, 8),
    };
  });
}

/** Hormigón industrial con losas y juntas de dilatación (PBR completo). */
export function industrialFloorPBR() {
  return cached('industrial-floor-pbr', () => {
    const S = 512;
    const [c, ctx] = makeCanvas(S);
    ctx.fillStyle = '#5a5f64';
    ctx.fillRect(0, 0, S, S);
    addBlotches(ctx, S, 26, '42,46,50', 75, 0.22);
    addBlotches(ctx, S, 16, '115,120,126', 50, 0.14);
    ctx.strokeStyle = 'rgba(25,28,32,0.65)';
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, S - 4, S - 4);
    ctx.beginPath();
    ctx.moveTo(S / 2, 0); ctx.lineTo(S / 2, S);
    ctx.moveTo(0, S / 2); ctx.lineTo(S, S / 2);
    ctx.stroke();
    addCracks(ctx, S, 6, 'rgba(30,32,36,0.45)', 1);
    addNoise(ctx, S, 20);
    return {
      map: toTexture(c, 10, 10),
      normalMap: canvasToNormal(c, 1.8, 10, 10),
      roughnessMap: canvasToScalar(c, 0.65, 0.92, true, 10, 10),
    };
  });
}

/** Hormigón con juntas de paneles, desgaste suave y mapas PBR. */
export function concretePBR(rx = 1, ry = 1) {
  return cached(`concrete-pbr-${rx}-${ry}`, () => {
    const S = 512;
    const [c, ctx] = makeCanvas(S);
    ctx.fillStyle = '#8b867d';
    ctx.fillRect(0, 0, S, S);
    addBlotches(ctx, S, 24, '70,66,60', 65, 0.14);
    addBlotches(ctx, S, 16, '155,150,140', 55, 0.12);
    // Degradado sutil de humedad/suciedad en la base del muro
    const baseGrad = ctx.createLinearGradient(0, S * 0.65, 0, S);
    baseGrad.addColorStop(0, 'rgba(38,34,28,0)');
    baseGrad.addColorStop(1, 'rgba(38,34,28,0.28)');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, S * 0.65, S, S * 0.35);
    // Juntas de encofrado horizontales y verticales limpias
    ctx.fillStyle = 'rgba(42,38,32,0.55)';
    ctx.fillRect(0, 0, 3, S);
    ctx.fillRect(S / 2, 0, 2, S);
    ctx.fillRect(0, S / 2, S, 2);
    ctx.fillRect(0, S - 4, S, 4);
    // Puntos de tirantes de encofrado
    ctx.fillStyle = 'rgba(45,40,34,0.45)';
    for (const px of [S * 0.25, S * 0.75]) {
      for (const py of [S * 0.25, S * 0.75]) {
        ctx.beginPath();
        ctx.arc(px, py, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    addCracks(ctx, S, 4, 'rgba(40,36,30,0.4)', 1);
    addNoise(ctx, S, 20);
    return {
      map: toTexture(c, rx, ry),
      normalMap: canvasToNormal(c, 1.8, rx, ry),
      roughnessMap: canvasToScalar(c, 0.78, 0.96, true, rx, ry),
    };
  });
}

export function concreteTexture() {
  return concretePBR().map;
}

/** Chapa ondulada de contenedor con óxido y mapas PBR. */
export function containerPBR(hex) {
  return cached(`container-pbr-${hex}`, () => {
    const S = 256;
    const [c, ctx] = makeCanvas(S);
    const [r, g, b] = hexToRgb(hex);
    for (let x = 0; x < S; x++) {
      const k = 0.78 + 0.22 * Math.sin((x / S) * Math.PI * 2 * 14);
      ctx.fillStyle = `rgb(${r * k | 0},${g * k | 0},${b * k | 0})`;
      ctx.fillRect(x, 0, 1, S);
    }
    // Mapa de altura para la chapa ondulada antes de añadir manchas
    const normalMap = canvasToNormal(c, 3.0);
    addBlotches(ctx, S, 18, '120,60,25', 40, 0.45); // óxido
    addBlotches(ctx, S, 10, '30,25,20', 50, 0.3);
    addNoise(ctx, S, 25);
    return {
      map: toTexture(c),
      normalMap,
      roughnessMap: canvasToScalar(c, 0.42, 0.9, true),
      metalnessMap: canvasToScalar(c, 0.25, 0.72, false),
    };
  });
}

export function containerTexture(hex) {
  return containerPBR(hex).map;
}

/** Tablones de madera con mapas PBR. */
export function woodPBR() {
  return cached('wood-pbr', () => {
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
    return {
      map: toTexture(c),
      normalMap: canvasToNormal(c, 2.0),
      roughnessMap: canvasToScalar(c, 0.65, 0.94, true),
    };
  });
}

export function woodTexture() {
  return woodPBR().map;
}

/** Tela de saco / uniforme con trama y mapas PBR. */
export function burlapPBR() {
  return cached('burlap-pbr', () => {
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
    return {
      map: toTexture(c),
      normalMap: canvasToNormal(c, 1.8),
      roughnessMap: canvasToScalar(c, 0.8, 0.98, true),
    };
  });
}

export function burlapTexture() {
  return burlapPBR().map;
}

/** Metal pintado y rayado (vehículos, barriles, armas) con PBR limpio. */
export function paintedMetalPBR(hex) {
  return cached(`metal-pbr-${hex}`, () => {
    const S = 256;
    const [c, ctx] = makeCanvas(S);
    const [r, g, b] = hexToRgb(hex);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(0, 0, S, S);
    // Variación tonal sutil sin manchas oscuras exageradas
    addBlotches(ctx, S, 8, `${Math.max(0, r - 18)},${Math.max(0, g - 18)},${Math.max(0, b - 18)}`, 45, 0.16);
    addBlotches(ctx, S, 6, `${Math.min(255, r + 20)},${Math.min(255, g + 20)},${Math.min(255, b + 16)}`, 36, 0.14);
    // Líneas de panelado y remaches
    ctx.strokeStyle = 'rgba(15,15,12,0.28)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(2, 2, S - 4, S - 4);
    ctx.beginPath();
    ctx.moveTo(0, S / 2);
    ctx.lineTo(S, S / 2);
    ctx.stroke();
    // Rayaduras metálicas finas
    ctx.strokeStyle = 'rgba(205,200,185,0.16)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 32; i++) {
      ctx.beginPath();
      const x = Math.random() * S, y = Math.random() * S;
      ctx.moveTo(x, y);
      ctx.lineTo(x + rand(-22, 22), y + rand(-3, 3));
      ctx.stroke();
    }
    addNoise(ctx, S, 12);
    return {
      map: toTexture(c),
      normalMap: canvasToNormal(c, 1.3),
      roughnessMap: canvasToScalar(c, 0.45, 0.82, true),
      metalnessMap: canvasToScalar(c, 0.15, 0.42, false),
    };
  });
}

export function paintedMetalTexture(hex) {
  return paintedMetalPBR(hex).map;
}

/** Normal/roughness genérico de tela militar para uniformes (sin alterar el color base). */
export function clothDetailMaps() {
  return cached('cloth-detail', () => {
    const S = 128;
    const [c, ctx] = makeCanvas(S);
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, S, S);
    for (let i = 0; i < S; i += 2) {
      ctx.fillStyle = 'rgba(0,0,0,0.14)';
      ctx.fillRect(i, 0, 1, S);
      ctx.fillRect(0, i, S, 1);
    }
    addBlotches(ctx, S, 10, '40,40,40', 24, 0.25);
    addNoise(ctx, S, 26);
    return {
      normalMap: canvasToNormal(c, 1.4, 2, 2),
      roughnessMap: canvasToScalar(c, 0.78, 0.96, true, 2, 2),
    };
  });
}

/** Normal/roughness genérico para metal de armas (cepillado y rayaduras). */
export function gunMetalDetailMaps() {
  return cached('gunmetal-detail', () => {
    const S = 128;
    const [c, ctx] = makeCanvas(S);
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, S, S);
    for (let i = 0; i < 40; i++) {
      ctx.strokeStyle = `rgba(220,220,220,${rand(0.06, 0.16)})`;
      ctx.beginPath();
      const y = Math.random() * S;
      ctx.moveTo(0, y);
      ctx.lineTo(S, y + rand(-3, 3));
      ctx.stroke();
    }
    addNoise(ctx, S, 18);
    return {
      normalMap: canvasToNormal(c, 1.2),
      roughnessMap: canvasToScalar(c, 0.3, 0.65, true),
    };
  });
}

/** Decal procedural de impacto de bala (nítido y compacto). */
export function bulletDecalTexture() {
  return cached('decal-bullet', () => {
    const S = 64;
    const [c, ctx] = makeCanvas(S);
    const cx = S / 2;
    const g = ctx.createRadialGradient(cx, cx, 1, cx, cx, cx * 0.58);
    g.addColorStop(0, 'rgba(10,9,8,0.96)');
    g.addColorStop(0.24, 'rgba(24,22,20,0.88)');
    g.addColorStop(0.45, 'rgba(95,88,78,0.42)');
    g.addColorStop(1, 'rgba(60,54,46,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = 'rgba(20,18,16,0.58)';
    ctx.lineWidth = 1.0;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.random() * 0.4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 3, cx + Math.sin(a) * 3);
      ctx.lineTo(cx + Math.cos(a) * rand(8, 15), cx + Math.sin(a) * rand(8, 15));
      ctx.stroke();
    }
    const t = toTexture(c);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}

/** Decal procedural de marca de explosión / hollín. */
export function scorchDecalTexture() {
  return cached('decal-scorch', () => {
    const S = 128;
    const [c, ctx] = makeCanvas(S);
    const cx = S / 2;
    const g = ctx.createRadialGradient(cx, cx, 4, cx, cx, cx * 0.95);
    g.addColorStop(0, 'rgba(10,9,8,0.9)');
    g.addColorStop(0.45, 'rgba(22,19,16,0.68)');
    g.addColorStop(0.75, 'rgba(35,30,25,0.28)');
    g.addColorStop(1, 'rgba(35,30,25,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    addBlotches(ctx, S, 14, '10,8,6', 24, 0.35);
    const t = toTexture(c);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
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
