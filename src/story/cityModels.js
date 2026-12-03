// =============================================================
//  Arquitectura y Props Detallados de Aldea / Ciudad (src/story/cityModels.js)
//  Usado por steppe_village.js (y farmhouse.js) para construir:
//   - Tejados a dos aguas reales (ExtrudeGeometry) con aleros y cumbrera
//   - Casas regionales con zócalo, contraventanas, porches y chimeneas
//   - Bloques soviéticos (Khrushchyovka) con balcones, escalera metálica,
//     depósito de agua en azotea y paneles prefabricados
//   - Mezquita con pórtico de arcos, tambor, cúpula dorada nervada y minarete
//   - Gasolinera, silo de grano, almacén, pozo, yurtas, plaza y cañón AA
// =============================================================

import * as THREE from 'three';

function addBox(w, mat, x, y, z, sx, sy, sz, { rx = 0, ry = 0, rz = 0, noCast = false, solid = false, surface = 'concrete' } = {}) {
  const m = w.box(w.root, sx, sy, sz, mat, x, y, z, ry);
  if (rx) m.rotation.x = rx;
  if (rz) m.rotation.z = rz;
  if (noCast) m.userData.noCast = true;
  if (solid) {
    m.userData.surface = surface;
    w.solidMeshes.push(m);
  }
  return m;
}

function addCyl(w, mat, rTop, rBot, h, segs, x, y, z, { rx = 0, ry = 0, rz = 0, noCast = false, solid = false, surface = 'metal' } = {}) {
  const geo = w.geo(`ccyl|${rTop}|${rBot}|${h}|${segs}`, () => new THREE.CylinderGeometry(rTop, rBot, h, segs));
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  if (noCast) m.userData.noCast = true;
  if (solid) {
    m.userData.surface = surface;
    w.solidMeshes.push(m);
  }
  w.root.add(m);
  return m;
}

/** Tejado a dos aguas real con aleros, hastiales y cumbrera. */
export function buildGableRoof(w, roofMat, gableMat, trimMat, {
  x, baseY, z, width, depth, peakH = 1.5, overhang = 0.55, ridgeAlongX = true, solid = false,
}) {
  const span = ridgeAlongX ? depth : width;
  const run = ridgeAlongX ? width : depth;
  const halfSpan = span / 2 + overhang;
  const halfRun = run / 2 + overhang;
  const slopeLen = Math.hypot(halfSpan, peakH);
  const slopeAng = Math.atan2(peakH, halfSpan);

  // Dos faldones inclinados de chapa/teja
  for (const side of [-1, 1]) {
    const off = side * (halfSpan * 0.5);
    const cy = baseY + peakH * 0.5 + 0.08;
    if (ridgeAlongX) {
      addBox(w, roofMat, x, cy, z + off, halfRun * 2, 0.12, slopeLen, {
        rx: side * slopeAng, noCast: !solid, solid, surface: 'metal',
      });
    } else {
      addBox(w, roofMat, x + off, cy, z, slopeLen, 0.12, halfRun * 2, {
        rz: -side * slopeAng, noCast: !solid, solid, surface: 'metal',
      });
    }
  }

  // Caballete de cumbrera
  addBox(
    w, trimMat,
    x, baseY + peakH + 0.13, z,
    ridgeAlongX ? halfRun * 2 + 0.08 : 0.24,
    0.12,
    ridgeAlongX ? 0.24 : halfRun * 2 + 0.08,
    { noCast: true }
  );

  // Hastiales triangulares en los extremos
  const gShape = new THREE.Shape();
  gShape.moveTo(-span / 2, 0);
  gShape.lineTo(span / 2, 0);
  gShape.lineTo(0, peakH);
  gShape.closePath();
  const gGeo = w.geo(`gable|${span.toFixed(2)}|${peakH.toFixed(2)}`, () =>
    new THREE.ExtrudeGeometry(gShape, { depth: 0.28, bevelEnabled: false }).translate(0, 0, -0.14)
  );
  for (const end of [-1, 1]) {
    const gm = new THREE.Mesh(gGeo, gableMat);
    if (ridgeAlongX) {
      gm.rotation.y = Math.PI / 2;
      gm.position.set(x + end * (width / 2 - 0.14), baseY, z);
    } else {
      gm.position.set(x, baseY, z + end * (depth / 2 - 0.14));
    }
    gm.userData.noCast = true;
    w.root.add(gm);
  }
}

/** Ventana detallada con marco, alféizar, cruceta, cristal y contraventanas. */
export function buildFramedWindow(w, mats, {
  x, y, z, width = 1.0, height = 1.1, facing = 'z+', lit = false, shutterMat = null,
}) {
  const alongX = facing === 'z+' || facing === 'z-';
  const sign = (facing === 'z+' || facing === 'x+') ? 1 : -1;
  const glassMat = lit ? mats.litWindow : mats.darkGlass;
  const frameMat = mats.darkWood;

  const gx = x + (alongX ? 0 : sign * 0.04);
  const gz = z + (alongX ? sign * 0.04 : 0);
  addBox(w, glassMat, gx, y, gz, alongX ? width : 0.06, height, alongX ? 0.06 : width, { noCast: true });

  // Marco y cruceta central
  const fx = x + (alongX ? 0 : sign * 0.065);
  const fz = z + (alongX ? sign * 0.065 : 0);
  addBox(w, frameMat, fx, y + height / 2 + 0.04, fz, alongX ? width + 0.14 : 0.1, 0.08, alongX ? 0.1 : width + 0.14, { noCast: true });
  addBox(w, mats.sovietTrim, fx, y - height / 2 - 0.05, fz, alongX ? width + 0.22 : 0.16, 0.1, alongX ? 0.16 : width + 0.22, { noCast: true });
  // Parteluz vertical y horizontal
  addBox(w, frameMat, fx, y, fz, alongX ? 0.05 : 0.07, height, alongX ? 0.07 : 0.05, { noCast: true });
  addBox(w, frameMat, fx, y + 0.1, fz, alongX ? width : 0.07, 0.05, alongX ? 0.07 : width, { noCast: true });

  if (shutterMat) {
    const off = width / 2 + 0.2;
    const sw = alongX ? 0.3 : 0.07;
    const sd = alongX ? 0.07 : 0.3;
    addBox(w, shutterMat, fx + (alongX ? -off : 0), y, fz + (alongX ? 0 : -off), sw, height + 0.04, sd, { noCast: true });
    addBox(w, shutterMat, fx + (alongX ? off : 0), y, fz + (alongX ? 0 : off), sw, height + 0.04, sd, { noCast: true });
  }
}

/** Casa regional detallada con tejado a dos aguas, zócalo, ventanas en 4 caras, porche y chimenea. */
export function buildDetailedSteppeHouse(w, mats, addWallFn, addWinWallFn, heightAt, {
  x, z, w: width = 9, d: depth = 7, wallMat, shutterMat, accessible = false, lit = false,
}) {
  const H = 3.15;
  const y0 = heightAt(x, z);

  // Zócalo de piedra en la base
  addBox(w, mats.stone, x, y0 + 0.18, z, width + 0.14, 0.36, depth + 0.14, { noCast: true });

  if (accessible) {
    const hw = width / 2, hd = depth / 2;
    // Suelo de madera interior
    const fl = addBox(w, mats.wood, x, y0 + 0.04, z, width - 0.1, 0.08, depth - 0.1, { noCast: true, solid: true, surface: 'wood' });
    fl.receiveShadow = true;

    addWallFn(w, wallMat, x - hw, y0 + H / 2, z, 0.28, H, depth, 'concrete');
    addWallFn(w, wallMat, x + hw, y0 + H / 2, z, 0.28, H, depth, 'concrete');
    addWallFn(w, wallMat, x - hw * 0.6, y0 + H / 2, z + hd, width * 0.4, H, 0.28, 'concrete');
    addWallFn(w, wallMat, x + hw * 0.6, y0 + H / 2, z + hd, width * 0.4, H, 0.28, 'concrete');
    // Dintel sobre entrada accesible
    addWallFn(w, wallMat, x, y0 + 2.72, z + hd, width * 0.4, 0.85, 0.28, 'concrete');
    addWinWallFn(w, wallMat, x, z - hd, width * 0.45, true, H, 1.0, 1.2, shutterMat, y0);
    addWallFn(w, wallMat, x - hw * 0.65, y0 + H / 2, z - hd, width * 0.3, H, 0.28, 'concrete');
    addWallFn(w, wallMat, x + hw * 0.65, y0 + H / 2, z - hd, width * 0.3, H, 0.28, 'concrete');

    // Mesa interior detallada con patas
    addWallFn(w, mats.wood, x - 1.2, y0 + 0.78, z, 1.8, 0.08, 1.0, 'wood');
    for (const [lx, lz] of [[-0.78, -0.4], [0.78, -0.4], [-0.78, 0.4], [0.78, 0.4]]) {
      addBox(w, mats.darkWood, x - 1.2 + lx, y0 + 0.38, z + lz, 0.1, 0.76, 0.1, { noCast: true });
    }
    // Contraventanas en fachada
    for (const sx of [-width * 0.32, width * 0.32]) {
      buildFramedWindow(w, mats, { x: x + sx, y: y0 + 1.65, z: z + hd + 0.12, width: 0.9, height: 1.0, facing: 'z+', lit, shutterMat });
    }
  } else {
    addWallFn(w, wallMat, x, y0 + H / 2, z, width, H, depth, 'concrete');
    // Pilastras de esquina
    for (const cx of [-width / 2, width / 2]) {
      for (const cz of [-depth / 2, depth / 2]) {
        addBox(w, mats.sovietTrim, x + cx, y0 + H / 2, z + cz, 0.24, H, 0.24, { noCast: true });
      }
    }
    // Ventanas detalladas delante y detrás
    for (const sx of [-width * 0.28, width * 0.28]) {
      buildFramedWindow(w, mats, { x: x + sx, y: y0 + 1.65, z: z + depth / 2, width: 0.95, height: 1.05, facing: 'z+', lit, shutterMat });
      buildFramedWindow(w, mats, { x: x + sx, y: y0 + 1.65, z: z - depth / 2, width: 0.95, height: 1.05, facing: 'z-', lit: false, shutterMat });
    }
    // Ventana lateral
    buildFramedWindow(w, mats, { x: x + width / 2, y: y0 + 1.65, z, width: 1.0, height: 1.0, facing: 'x+', lit, shutterMat });
    buildFramedWindow(w, mats, { x: x - width / 2, y: y0 + 1.65, z, width: 1.0, height: 1.0, facing: 'x-', lit: false, shutterMat });

    // Puerta principal con marco y escalón
    addBox(w, mats.darkWood, x, y0 + 1.1, z + depth / 2 + 0.04, 1.18, 2.15, 0.12, { noCast: true });
    addBox(w, mats.metalDoor, x, y0 + 1.08, z + depth / 2 + 0.07, 1.02, 2.02, 0.08, { noCast: true });
    addBox(w, mats.stone, x, y0 + 0.1, z + depth / 2 + 0.26, 1.6, 0.2, 0.5, { noCast: true });
  }

  // Tejado a dos aguas real
  buildGableRoof(w, mats.tinRoof, wallMat, mats.darkWood, {
    x, baseY: y0 + H, z, width, depth, peakH: 1.55, overhang: 0.55, ridgeAlongX: true, solid: accessible,
  });

  // Chimenea de ladrillo con remate + antena Yagi de TV
  const chX = x + width * 0.28;
  const chZ = z - depth * 0.18;
  addBox(w, mats.sovietBrick, chX, y0 + H + 1.25, chZ, 0.68, 1.5, 0.68);
  addBox(w, mats.sovietTrim, chX, y0 + H + 2.04, chZ, 0.82, 0.14, 0.82, { noCast: true });
  addCyl(w, mats.metalDoor, 0.1, 0.1, 0.35, 8, chX, y0 + H + 2.25, chZ, { noCast: true });

  addCyl(w, mats.metalDoor, 0.035, 0.045, 2.1, 6, x - width * 0.3, y0 + H + 1.75, z, { noCast: true });
  addBox(w, mats.metalDoor, x - width * 0.3, y0 + H + 2.65, z, 1.25, 0.04, 0.04, { noCast: true });
  addBox(w, mats.metalDoor, x - width * 0.3, y0 + H + 2.45, z, 0.04, 0.04, 0.85, { noCast: true });

  // Porche delantero con tejadillo inclinado, postes, barandilla y farol
  const pz = z + depth / 2 + 0.95;
  addBox(w, mats.wood, x, y0 + 0.1, pz, 3.4, 0.2, 1.9, { noCast: true });
  addBox(w, mats.tinRoof, x, y0 + 2.55, pz + 0.05, 3.6, 0.1, 2.1, { rx: 0.18, noCast: true });
  for (const px of [-1.5, 1.5]) {
    addBox(w, mats.darkWood, x + px, y0 + 1.3, z + depth / 2 + 1.78, 0.14, 2.35, 0.14);
  }
  addBox(w, mats.darkWood, x - 1.15, y0 + 0.9, z + depth / 2 + 1.78, 0.72, 0.08, 0.08, { noCast: true });
  addBox(w, mats.darkWood, x + 1.15, y0 + 0.9, z + depth / 2 + 1.78, 0.72, 0.08, 0.08, { noCast: true });
  addBox(w, mats.litWindow, x, y0 + 2.18, z + depth / 2 + 0.14, 0.18, 0.22, 0.14, { noCast: true });
}

/** Mejora visual del interior y tejado de La Casa (Tramo 1). */
export function buildLaCasaArchitecture(w, mats, hx, hy, hz, H) {
  // Tejado a dos aguas real sobre La Casa (20 x 14) y vigas interiores visibles
  buildGableRoof(w, mats.tinRoof, mats.plaster, mats.darkWood, {
    x: hx, baseY: hy + H, z: hz, width: 20.2, depth: 14.2, peakH: 2.2, overhang: 0.7, ridgeAlongX: true, solid: true,
  });
  for (const rx of [-6.5, -2.5, 2.0, 6.5]) {
    addBox(w, mats.darkWood, hx + rx, hy + H - 0.12, hz, 0.22, 0.24, 13.8, { noCast: true });
  }
  // Chimenea con remate y antena
  addBox(w, mats.sovietBrick, hx - 6, hy + H + 1.4, hz - 3, 0.8, 1.8, 0.8);
  addBox(w, mats.sovietTrim, hx - 6, hy + H + 2.35, hz - 3, 0.98, 0.16, 0.98, { noCast: true });
  addCyl(w, mats.metalDoor, 0.04, 0.05, 2.2, 6, hx + 4, hy + H + 2.3, hz + 1, { noCast: true });
  addBox(w, mats.metalDoor, hx + 4, hy + H + 3.25, hz + 1, 1.3, 0.04, 0.04, { noCast: true });

  // Tejado inclinado del cobertizo anexo
  addBox(w, mats.tinRoof, hx + 12.6, hy + 2.95, hz, 5.8, 0.18, 7.0, { rz: -0.14, solid: true, surface: 'metal' });

  // Zócalo exterior y porche delantero en puerta principal (hx - 4, hz + 7)
  addBox(w, mats.stone, hx, hy + 0.16, hz + 7.05, 20.1, 0.32, 0.22, { noCast: true });
  addBox(w, mats.stone, hx, hy + 0.16, hz - 7.05, 20.1, 0.32, 0.22, { noCast: true });
  addBox(w, mats.wood, hx - 4.0, hy + 0.1, hz + 8.1, 3.6, 0.2, 2.1, { noCast: true });
  addBox(w, mats.tinRoof, hx - 4.0, hy + 2.65, hz + 8.15, 3.8, 0.12, 2.3, { rx: 0.16, noCast: true });
  for (const px of [-5.6, -2.4]) {
    addBox(w, mats.darkWood, hx + px, hy + 1.35, hz + 9.0, 0.15, 2.45, 0.15);
  }

  // Faroles cálidos colgantes visibles en las 3 estancias
  for (const [lx, lz] of [[hx - 4.5, hz], [hx + 6, hz - 3], [hx + 6, hz + 4]]) {
    addCyl(w, mats.darkWood, 0.03, 0.03, 0.55, 6, lx, hy + 2.9, lz, { noCast: true });
    addBox(w, mats.litWindow, lx, hy + 2.58, lz, 0.24, 0.26, 0.24, { noCast: true });
  }

  // Mobiliario detallado (detrás/sobre los colliders ya colocados en steppe_village.js)
  // Patas y sillas alrededor de la mesa del salón (hx - 5.0, hz + 1.5)
  for (const [cx, cz] of [[hx - 6.3, hz + 1.5], [hx - 3.7, hz + 1.5], [hx - 5.0, hz + 0.4]]) {
    addBox(w, mats.darkWood, cx, hy + 0.24, cz, 0.48, 0.48, 0.48, { noCast: true });
    addBox(w, mats.darkWood, cx, hy + 0.68, cz + (cz < hz + 1.0 ? -0.2 : 0), 0.48, 0.46, 0.08, { noCast: true });
  }
  // Almohada y manta sobre la cama (hx + 7.6, hz + 4.8)
  addBox(w, mats.plaster, hx + 8.35, hy + 0.9, hz + 4.8, 0.48, 0.16, 1.3, { noCast: true });
  addBox(w, mats.shutterBlue, hx + 7.2, hy + 0.87, hz + 4.8, 1.4, 0.1, 1.55, { noCast: true });
}

/** Bloque de apartamentos soviético (Khrushchyovka) con balcones, escalera exterior, entrada y azotea. */
export function buildSovietBlock(w, mats, addWallFn, heightAt, { x, z, floors = 3 }) {
  const by = heightAt(x, z);
  const bh = floors * 3.1;
  const W = 15, D = 9;

  // Cuerpo principal (collider + raycast)
  addWallFn(w, mats.sovietBrick, x, by + bh / 2, z, W, bh, D, 'concrete');
  // Zócalo de hormigón en la base y cornisa/parapeto en azotea
  addBox(w, mats.sovietTrim, x, by + 0.3, z, W + 0.25, 0.6, D + 0.25, { noCast: true });
  addBox(w, mats.sovietTrim, x, by + bh + 0.22, z, W + 0.5, 0.44, D + 0.5, { noCast: true });
  // Borde de parapeto perimetral
  addBox(w, mats.sovietTrim, x, by + bh + 0.6, z + D / 2 + 0.12, W + 0.5, 0.45, 0.24, { noCast: true });
  addBox(w, mats.sovietTrim, x, by + bh + 0.6, z - D / 2 - 0.12, W + 0.5, 0.45, 0.24, { noCast: true });

  // Juntas verticales entre módulos prefabricados
  for (const jx of [-3.75, 0, 3.75]) {
    addBox(w, mats.sovietTrim, x + jx, by + bh / 2, z + D / 2 + 0.02, 0.12, bh, 0.06, { noCast: true });
    addBox(w, mats.sovietTrim, x + jx, by + bh / 2, z - D / 2 - 0.02, 0.12, bh, 0.06, { noCast: true });
  }

  // Entrada con marquesina de hormigón, escalones, puerta metálica y columna acristalada de escalera
  addBox(w, mats.stone, x, by + 0.14, z + D / 2 + 0.65, 2.8, 0.28, 1.3, { noCast: true });
  addBox(w, mats.metalDoor, x, by + 1.25, z + D / 2 + 0.06, 1.75, 2.2, 0.12, { noCast: true });
  addBox(w, mats.sovietTrim, x, by + 2.55, z + D / 2 + 0.72, 2.9, 0.18, 1.4, { noCast: true });

  // Ventanas en todas las plantas (delante, detrás y laterales) + balcones
  for (let fl = 0; fl < floors; fl++) {
    const wy = by + 1.6 + fl * 3.1;
    // Ventana vertical del hueco de escalera encima de la entrada
    if (fl > 0) {
      buildFramedWindow(w, mats, { x, y: wy + 0.2, z: z + D / 2, width: 1.0, height: 1.85, facing: 'z+', lit: fl === 1 });
    }
    for (const wx of [-5.4, -2.0, 2.0, 5.4]) {
      const litFront = (fl === 1 && wx === -2.0) || (fl === 2 && wx === 5.4);
      const litBack = (fl === 0 && wx === 2.0) || (fl === 2 && wx === -5.4);
      buildFramedWindow(w, mats, { x: x + wx, y: wy, z: z + D / 2, width: 1.4, height: 1.25, facing: 'z+', lit: litFront });
      buildFramedWindow(w, mats, { x: x + wx, y: wy, z: z - D / 2, width: 1.4, height: 1.25, facing: 'z-', lit: litBack });

      // Balcones salientes en plantas superiores (wx = ±5.4)
      if (fl >= 1 && Math.abs(wx) > 4.0) {
        const bx = x + wx;
        const bz = z + D / 2 + 0.55;
        addBox(w, mats.sovietTrim, bx, wy - 0.68, bz, 2.3, 0.14, 1.1, { noCast: true });
        addBox(w, mats.metalDoor, bx, wy - 0.18, bz + 0.5, 2.3, 0.85, 0.06, { noCast: true });
        for (const rx of [-1.1, 1.1]) {
          addBox(w, mats.metalDoor, bx + rx, wy - 0.18, bz, 0.06, 0.85, 1.05, { noCast: true });
        }
      }
    }
    // Ventanas laterales
    for (const wz of [-2.2, 2.2]) {
      buildFramedWindow(w, mats, { x: x - W / 2, y: wy, z: z + wz, width: 1.2, height: 1.15, facing: 'x-', lit: fl === 1 && wz < 0 });
    }
  }

  // Escalera metálica exterior en el costado este (x + W/2)
  const ex = x + W / 2 + 0.65;
  for (let fl = 0; fl < floors; fl++) {
    const ly = by + 1.55 + fl * 3.1;
    // Rellano metálico con barandilla
    addBox(w, mats.metalDoor, ex, ly, z, 1.3, 0.12, 2.3, { noCast: true });
    addBox(w, mats.rust, ex + 0.6, ly + 0.5, z, 0.06, 0.9, 2.3, { noCast: true });
    if (fl < floors - 1) {
      // Tramo inclinado de escalera entre plantas
      addBox(w, mats.rust, ex, ly + 1.55, z + 1.5, 0.1, 0.18, 3.6, { rx: -0.92, noCast: true });
      addBox(w, mats.rust, ex + 0.55, ly + 1.55, z + 1.5, 0.1, 0.18, 3.6, { rx: -0.92, noCast: true });
    }
  }

  // Azotea: caseta de acceso, depósito de agua sobre patas de acero y antena
  addBox(w, mats.sovietBrick, x + 2.8, by + bh + 1.25, z, 3.2, 1.9, 2.8, { noCast: true });
  addBox(w, mats.sovietTrim, x + 2.8, by + bh + 2.25, z, 3.5, 0.18, 3.1, { noCast: true });
  // Patas del depósito de agua
  for (const [tx, tz] of [[-0.65, -0.65], [0.65, -0.65], [-0.65, 0.65], [0.65, 0.65]]) {
    addBox(w, mats.metalDoor, x - 4 + tx, by + bh + 0.9, z + tz, 0.1, 1.2, 0.1, { noCast: true });
  }
  addCyl(w, mats.tinRoof, 1.15, 1.15, 1.9, 12, x - 4, by + bh + 2.3, z);
  addCyl(w, mats.sovietTrim, 1.2, 0.2, 0.45, 12, x - 4, by + bh + 3.45, z, { noCast: true });
  // Antena colectiva
  addCyl(w, mats.metalDoor, 0.04, 0.06, 3.6, 6, x + 3.2, by + bh + 4.0, z, { noCast: true });
  addBox(w, mats.metalDoor, x + 3.2, by + bh + 5.5, z, 1.5, 0.05, 0.05, { noCast: true });
  addBox(w, mats.metalDoor, x + 3.2, by + bh + 5.0, z, 0.05, 0.05, 1.1, { noCast: true });
}

/** Mezquita detallada con pórtico de columnas, arcos, cúpula dorada nervada y minarete. */
export function buildDetailedMosque(w, mats, addWallFn, heightAt, x, z) {
  const my = heightAt(x, z);
  // Plataforma escalonada de piedra
  addBox(w, mats.stone, x, my + 0.18, z, 11.2, 0.36, 11.2, { noCast: true });
  // Sala principal de oración
  addWallFn(w, mats.plaster, x, my + 2.56, z, 9.0, 4.4, 9.0, 'concrete');
  // Friso ornamental superior
  addBox(w, mats.shutterBlue, x, my + 4.55, z, 9.25, 0.38, 9.25, { noCast: true });
  addBox(w, mats.sovietTrim, x, my + 4.82, z, 9.45, 0.2, 9.45, { noCast: true });

  // Pórtico frontal con columnas y arcos hacia +Z
  addBox(w, mats.plaster, x, my + 3.55, z + 5.4, 7.6, 0.45, 2.0, { noCast: true });
  addBox(w, mats.tinRoof, x, my + 3.85, z + 5.4, 7.9, 0.16, 2.2, { noCast: true });
  for (const cx of [-3.3, -1.1, 1.1, 3.3]) {
    addCyl(w, mats.plaster, 0.22, 0.25, 3.1, 10, x + cx, my + 1.85, z + 6.1);
    addBox(w, mats.sovietTrim, x + cx, my + 0.42, z + 6.1, 0.6, 0.22, 0.6, { noCast: true });
  }
  // Puerta arqueada y ventanas ojivales laterales
  addBox(w, mats.darkWood, x, my + 1.65, z + 4.54, 1.7, 2.6, 0.12, { noCast: true });
  for (const wz of [-2.4, 0, 2.4]) {
    buildFramedWindow(w, mats, { x: x - 4.5, y: my + 2.4, z: z + wz, width: 0.95, height: 1.5, facing: 'x-', lit: wz === 0 });
    buildFramedWindow(w, mats, { x: x + 4.5, y: my + 2.4, z: z + wz, width: 0.95, height: 1.5, facing: 'x+', lit: wz === 0 });
  }

  // Tambor octogonal + Cúpula dorada nervada + Pináculo con media luna
  addCyl(w, mats.plaster, 3.15, 3.25, 1.25, 8, x, my + 5.45, z);
  const domeGeo = w.geo('mosque-dome', () => new THREE.SphereGeometry(2.95, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.54));
  const dome = new THREE.Mesh(domeGeo, mats.mosqueGold);
  dome.position.set(x, my + 6.05, z);
  w.root.add(dome);
  // Pináculo dorado sobre la cúpula
  addCyl(w, mats.mosqueGold, 0.04, 0.14, 1.35, 8, x, my + 9.45, z, { noCast: true });
  addCyl(w, mats.mosqueGold, 0.24, 0.24, 0.08, 10, x, my + 9.1, z, { noCast: true });

  // Minarete esbelto octogonal (x + 5.0, z + 4.4)
  const mx = x + 5.0, mz = z + 4.4;
  addBox(w, mats.plaster, mx, my + 1.4, mz, 1.75, 2.8, 1.75, { noCast: true });
  w.addCollider(mx, my, mz, 1.7, 10.4, 1.7, 0, 'concrete');
  const minShaft = addCyl(w, mats.plaster, 0.72, 0.88, 6.8, 8, mx, my + 6.2, mz, { solid: true, surface: 'concrete' });
  minShaft.castShadow = true;
  // Balcón del almuédano (sherefe) con barandilla
  addCyl(w, mats.sovietTrim, 1.18, 0.85, 0.4, 8, mx, my + 9.6, mz, { noCast: true });
  addCyl(w, mats.shutterBlue, 1.16, 1.16, 0.55, 8, mx, my + 10.05, mz, { noCast: true });
  // Linterna superior y aguja cónica dorada
  addCyl(w, mats.plaster, 0.54, 0.58, 1.7, 8, mx, my + 10.95, mz, { noCast: true });
  const spireGeo = w.geo('minaret-spire', () => new THREE.ConeGeometry(0.75, 2.6, 8));
  const spire = new THREE.Mesh(spireGeo, mats.mosqueGold);
  spire.position.set(mx, my + 13.05, mz);
  w.root.add(spire);
  addCyl(w, mats.mosqueGold, 0.03, 0.08, 0.9, 6, mx, my + 14.55, mz, { noCast: true });
}

/** Monumento central de la plaza + bancos de madera. */
export function buildPlazaMonument(w, mats, addWallFn, heightAt, x, z) {
  const py = heightAt(x, z);
  // Base pavimentada y escalonada
  addCyl(w, mats.stone, 5.2, 5.5, 0.18, 12, x, py + 0.09, z, { noCast: true });
  addWallFn(w, mats.sovietTrim, x, py + 0.55, z, 3.6, 0.9, 3.6, 'concrete');
  addWallFn(w, mats.stone, x, py + 1.3, z, 2.4, 0.6, 2.4, 'concrete');
  // Obelisco / columna conmemorativa con placa dorada
  addWallFn(w, mats.sovietTrim, x, py + 3.1, z, 1.1, 3.0, 1.1, 'concrete');
  addBox(w, mats.mosqueGold, x, py + 4.85, z, 0.65, 0.65, 0.65, { ry: Math.PI / 4, noCast: true });
  addBox(w, mats.mosqueGold, x, py + 2.5, z + 0.58, 0.65, 0.85, 0.06, { noCast: true });

  // 4 bancos alrededor de la plaza
  for (const [bx, bz, ry] of [[-4.2, 0, Math.PI / 2], [4.2, 0, -Math.PI / 2], [0, 4.2, Math.PI], [0, -4.2, 0]]) {
    const bpy = heightAt(x + bx, z + bz);
    addBox(w, mats.darkWood, x + bx, bpy + 0.42, z + bz, 1.8, 0.08, 0.52, { ry, noCast: true });
    addBox(w, mats.darkWood, x + bx - Math.sin(ry) * 0.22, bpy + 0.72, z + bz - Math.cos(ry) * 0.22, 1.8, 0.4, 0.07, { ry, noCast: true });
  }
}

/** Gasolinera con marquesina, surtidores, mangueras y poste de precios. */
export function buildDetailedGasStation(w, mats, addWallFn, heightAt, x, z) {
  const gy = heightAt(x, z);
  // Edificio tienda con escaparate y tejado inclinado
  addWallFn(w, mats.plaster, x, gy + 1.7, z - 3.0, 7.2, 3.4, 4.5, 'concrete');
  addBox(w, mats.shutterBlue, x, gy + 3.45, z - 3.0, 7.5, 0.35, 4.8, { noCast: true });
  buildFramedWindow(w, mats, { x: x - 1.5, y: gy + 1.65, z: z - 0.75, width: 2.2, height: 1.4, facing: 'z+', lit: true });
  addBox(w, mats.metalDoor, x + 1.8, gy + 1.1, z - 0.72, 1.1, 2.2, 0.1, { noCast: true });

  // Marquesina de surtidores
  const cz = z + 3.5;
  addBox(w, mats.stone, x, gy + 0.12, cz, 9.6, 0.24, 5.2, { noCast: true });
  addBox(w, mats.tinRoof, x, gy + 4.15, cz, 10.2, 0.38, 6.8, { noCast: true });
  addBox(w, mats.shutterBlue, x, gy + 4.2, cz, 10.3, 0.22, 6.9, { noCast: true });
  for (const px of [-3.6, 3.6]) {
    addWallFn(w, mats.rust, x + px, gy + 2.0, cz, 0.36, 4.0, 0.36, 'metal');
  }
  // Dos surtidores detallados sobre isleta central
  addBox(w, mats.sovietTrim, x, gy + 0.3, cz, 4.6, 0.22, 1.2, { noCast: true });
  for (const sx of [-1.4, 1.4]) {
    addBox(w, mats.rust, x + sx, gy + 1.05, cz, 0.65, 1.35, 0.48);
    addBox(w, mats.litWindow, x + sx, gy + 1.35, cz + 0.25, 0.42, 0.28, 0.04, { noCast: true });
    addBox(w, mats.rubber, x + sx + 0.36, gy + 0.95, cz, 0.08, 0.85, 0.12, { noCast: true });
  }
  // Poste de precios al borde de la carretera
  addCyl(w, mats.metalDoor, 0.1, 0.12, 4.8, 8, x + 6.0, gy + 2.4, cz + 2.0);
  addBox(w, mats.shutterBlue, x + 6.0, gy + 4.2, cz + 2.0, 1.5, 2.0, 0.22, { noCast: true });
  addBox(w, mats.litWindow, x + 6.0, gy + 4.2, cz + 2.13, 1.2, 1.4, 0.04, { noCast: true });

  w.explosiveBarrel(x + 1.5, cz - 1.4);
  w.explosiveBarrel(x - 1.5, cz - 1.4);
}

/** Silo de grano con techo cónico, anillos de refuerzo y escalera vertical. */
export function buildDetailedSilo(w, mats, heightAt, x, z) {
  const sy = heightAt(x, z);
  const silo = addCyl(w, mats.tinRoof, 3.6, 3.6, 12.0, 18, x, sy + 6.0, z, { solid: true, surface: 'metal' });
  silo.castShadow = true;
  w.addCollider(x, sy, z, 7.0, 12.0, 7.0, 0, 'metal');
  // Anillos de refuerzo horizontales
  for (const ry of [2.5, 5.5, 8.5, 11.5]) {
    addCyl(w, mats.sovietTrim, 3.72, 3.72, 0.2, 18, x, sy + ry, z, { noCast: true });
  }
  // Techo cónico y escotilla
  const coneGeo = w.geo('silo-cone', () => new THREE.ConeGeometry(3.85, 2.5, 18));
  const cone = new THREE.Mesh(coneGeo, mats.sovietTrim);
  cone.position.set(x, sy + 13.25, z);
  w.root.add(cone);
  // Escalera vertical lateral
  for (const lx of [-0.24, 0.24]) {
    addBox(w, mats.metalDoor, x + lx, sy + 6.2, z + 3.78, 0.06, 12.0, 0.06, { noCast: true });
  }
  for (let ly = 0.8; ly < 12.0; ly += 0.55) {
    addBox(w, mats.metalDoor, x, sy + ly, z + 3.78, 0.48, 0.04, 0.04, { noCast: true });
  }
}

/** Pozo tradicional de piedra con cabrestante, cuerda, cubo y tejadillo a dos aguas. */
export function buildDetailedWell(w, mats, heightAt, x, z) {
  const y0 = heightAt(x, z);
  const base = addCyl(w, mats.stone, 0.98, 1.05, 1.0, 14, x, y0 + 0.5, z, { solid: true, surface: 'concrete' });
  base.castShadow = true;
  addCyl(w, mats.darkGlass, 0.72, 0.72, 0.08, 12, x, y0 + 0.88, z, { noCast: true });
  w.addCollider(x, y0, z, 2.0, 1.2, 2.0, 0, 'concrete');
  for (const sx of [-0.82, 0.82]) {
    addBox(w, mats.darkWood, x + sx, y0 + 1.45, z, 0.14, 1.9, 0.14);
  }
  // Rodillo y manivela
  addCyl(w, mats.wood, 0.11, 0.11, 1.55, 8, x, y0 + 1.78, z, { rz: Math.PI / 2, noCast: true });
  addCyl(w, mats.darkWood, 0.14, 0.16, 0.25, 8, x, y0 + 1.25, z, { noCast: true });
  buildGableRoof(w, mats.tinRoof, mats.darkWood, mats.darkWood, {
    x, baseY: y0 + 2.35, z, width: 1.95, depth: 1.4, peakH: 0.65, overhang: 0.15, ridgeAlongX: true,
  });
}

/** Yurta tradicional con banda decorativa, puerta tallada y corona shanyrak. */
export function buildDetailedYurt(w, mats, heightAt, x, z) {
  const y0 = heightAt(x, z);
  addCyl(w, mats.yurtFelt, 3.2, 3.25, 1.95, 18, x, y0 + 0.98, z, { solid: true, surface: 'wood' });
  addCyl(w, mats.rust, 3.26, 3.26, 0.24, 18, x, y0 + 1.45, z, { noCast: true });
  const coneGeo = w.geo('yurt-cone', () => new THREE.ConeGeometry(3.45, 1.55, 18));
  const cone = new THREE.Mesh(coneGeo, mats.yurtRoof);
  cone.position.set(x, y0 + 2.72, z);
  w.root.add(cone);
  // Corona shanyrak superior
  addCyl(w, mats.darkWood, 0.72, 0.85, 0.22, 12, x, y0 + 3.45, z, { noCast: true });
  addBox(w, mats.darkWood, x, y0 + 0.9, z + 3.18, 1.15, 1.75, 0.22);
  addBox(w, mats.wood, x, y0 + 0.88, z + 3.22, 0.9, 1.58, 0.14, { noCast: true });
  w.addCollider(x, y0, z, 6.2, 2.5, 6.2, 0, 'wood');
}

/** Batería Antiaérea bitubo detallada (puesto AA del Capítulo 1). */
export function buildDetailedAAGun(w, mats, heightAt, x, z) {
  const y0 = heightAt(x, z);
  // Base circular de hormigón y pedestal giratorio
  addCyl(w, mats.stone, 2.4, 2.6, 0.22, 16, x, y0 + 0.11, z, { noCast: true });
  addCyl(w, mats.olive, 0.95, 1.15, 0.65, 12, x, y0 + 0.5, z, { solid: true, surface: 'metal' });
  w.addCollider(x, y0, z, 2.0, 1.5, 2.0, 0, 'metal');

  const turret = w.group(x, y0 + 0.95, z, 0.6);
  // Escudo blindado frontal inclinado
  const shield = w.box(turret, 2.05, 1.15, 0.14, mats.olive, 0, 0.55, 0.62);
  shield.rotation.x = 0.25;
  // Cajas de munición laterales
  w.box(turret, 0.45, 0.55, 0.75, mats.darkWood, -0.75, 0.42, 0.05);
  w.box(turret, 0.45, 0.55, 0.75, mats.darkWood, 0.75, 0.42, 0.05);
  // Dos cañones automáticos inclinados hacia el cielo
  const barrelGeo = w.geo('aa-barrel', () => new THREE.CylinderGeometry(0.065, 0.09, 3.6, 10).rotateX(Math.PI / 2));
  const muzzleGeo = w.geo('aa-muzzle', () => new THREE.CylinderGeometry(0.11, 0.075, 0.28, 10).rotateX(Math.PI / 2));
  for (const bx of [-0.26, 0.26]) {
    const bGrp = new THREE.Group();
    bGrp.position.set(bx, 0.62, 0.15);
    bGrp.rotation.x = -0.55;
    const b = new THREE.Mesh(barrelGeo, mats.metalDoor);
    b.position.z = 1.6;
    const mz = new THREE.Mesh(muzzleGeo, mats.rust);
    mz.position.z = 3.45;
    bGrp.add(b, mz);
    turret.add(bGrp);
  }
}

/** Vehículo soviético estacionado (UAZ furgoneta o todoterreno detallado). */
export function buildDetailedSovietVehicle(w, mats, heightAt, x, z, ry, kind = 'van') {
  const y0 = heightAt(x, z);
  const g = w.group(x, y0, z, ry);
  const body = kind === 'van' ? mats.uazBlue : mats.olive;
  const len = kind === 'van' ? 4.3 : 3.7;
  const wid = 1.92;

  // Chasis y parachoques
  w.box(g, wid * 0.92, 0.22, len, mats.metalDoor, 0, 0.44, 0);
  w.box(g, wid + 0.12, 0.18, 0.22, mats.metalDoor, 0, 0.48, len * 0.5 + 0.05);
  w.box(g, wid + 0.12, 0.18, 0.22, mats.metalDoor, 0, 0.48, -len * 0.5 - 0.05);
  // Carrocería principal
  w.box(g, wid, 0.72, len, body, 0, 0.85, 0);

  if (kind === 'van') {
    w.box(g, wid * 0.96, 0.78, len * 0.88, body, 0, 1.58, -0.1);
    w.box(g, wid * 0.86, 0.08, 1.8, mats.metalDoor, 0, 2.02, -0.2); // baca techo
    w.box(g, wid * 0.84, 0.46, 0.08, mats.darkGlass, 0, 1.56, len * 0.4 + 0.04);
    for (const wz of [-0.9, 0.4]) {
      w.box(g, 0.06, 0.44, 0.95, mats.darkGlass, -wid * 0.49, 1.56, wz);
      w.box(g, 0.06, 0.44, 0.95, mats.darkGlass, wid * 0.49, 1.56, wz);
    }
  } else {
    w.box(g, wid * 0.94, 0.68, 2.1, body, 0, 1.52, -0.25);
    w.box(g, wid * 0.88, 0.18, 1.05, body, 0, 1.24, 1.25);
    const wind = w.box(g, wid * 0.86, 0.5, 0.07, mats.darkGlass, 0, 1.5, 0.85);
    wind.rotation.x = -0.18;
  }

  // Faros delanteros y rueda de repuesto trasera
  for (const sx of [-0.66, 0.66]) {
    w.box(g, 0.22, 0.16, 0.06, mats.litWindow, sx, 0.86, len * 0.5 + 0.02);
  }
  const wheelGeo = w.geo('sv-wheel', () => new THREE.CylinderGeometry(0.38, 0.38, 0.28, 14).rotateZ(Math.PI / 2));
  const rimGeo = w.geo('sv-rim', () => new THREE.CylinderGeometry(0.2, 0.2, 0.3, 10).rotateZ(Math.PI / 2));
  for (const [wx, wz] of [[-0.92, -1.28], [0.92, -1.28], [-0.92, 1.28], [0.92, 1.28]]) {
    const t = new THREE.Mesh(wheelGeo, mats.rubber);
    t.position.set(wx, 0.38, wz);
    const r = new THREE.Mesh(rimGeo, mats.tinRoof);
    r.position.set(wx, 0.38, wz);
    g.add(t, r);
  }
  const spare = new THREE.Mesh(wheelGeo, mats.rubber);
  spare.rotation.y = Math.PI / 2;
  spare.position.set(0, 1.05, -len * 0.5 - 0.14);
  g.add(spare);

  w.addCollider(x, y0, z, 2.0, 1.9, len, ry, 'metal');
}
