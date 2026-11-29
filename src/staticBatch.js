// =============================================================
//  StaticBatch: fusiona las mallas estáticas de un grupo por material
//  (una llamada de dibujo por material en vez de una por pieza). Cada
//  pase que dibuja la escena (color, sombras, SSAO) se beneficia.
//
//  No se fusiona:
//   - lo marcado con userData.dynamic (o que cuelga de algo marcado),
//   - las mallas del conjunto `exclude` (p. ej. las que reciben raycast),
//   - mallas con hijos, multi-material, instanciadas o con escala negativa.
// =============================================================

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const ATTRS = ['position', 'normal', 'uv'];
const _rel = new THREE.Matrix4();
const _inv = new THREE.Matrix4();

function isDynamic(o, root) {
  for (let p = o; p && p !== root; p = p.parent) {
    if (p.userData.dynamic || p.userData.noMerge) return true;
  }
  return false;
}

/**
 * @param {THREE.Object3D} root grupo cuyas mallas estáticas se fusionan (las nuevas cuelgan de él)
 * @param {object} o
 * @param {Set<THREE.Object3D>} [o.exclude] mallas que no se tocan
 * @param {boolean} [o.disposeSources] liberar las geometrías originales (si no se comparten)
 * @param {(geo: THREE.BufferGeometry) => void} [o.onGeometry] registrar la geometría nueva
 * @returns {{ before: number, after: number }}
 */
export function mergeStatic(root, { exclude = null, disposeSources = false, onGeometry = null } = {}) {
  root.updateMatrixWorld(true);
  _inv.copy(root.matrixWorld).invert();

  const groups = new Map();
  root.traverse((m) => {
    if (!m.isMesh || m.isInstancedMesh || m.isSkinnedMesh) return;
    if (m.children.length || Array.isArray(m.material) || !m.visible) return;
    if (exclude?.has(m) || isDynamic(m, root)) return;
    const g = m.geometry;
    if (!g || g.morphAttributes?.position || !ATTRS.every((a) => g.attributes[a])) return;
    if (m.matrixWorld.determinant() < 0) return; // invertiría las caras
    const key = `${m.material.uuid}|${m.castShadow ? 1 : 0}|${m.receiveShadow ? 1 : 0}|${m.renderOrder}`;
    let grp = groups.get(key);
    if (!grp) groups.set(key, (grp = { material: m.material, cast: m.castShadow, receive: m.receiveShadow, order: m.renderOrder, meshes: [] }));
    grp.meshes.push(m);
  });

  let before = 0, after = 0;
  for (const grp of groups.values()) {
    before += grp.meshes.length;
    if (grp.meshes.length < 2) { after += grp.meshes.length; continue; }
    const anyNonIndexed = grp.meshes.some((m) => !m.geometry.index);
    const geos = grp.meshes.map((m) => {
      let g = new THREE.BufferGeometry();
      for (const a of ATTRS) g.setAttribute(a, m.geometry.attributes[a]);
      if (m.geometry.index) g.setIndex(m.geometry.index);
      g = anyNonIndexed && g.index ? g.toNonIndexed() : g.clone();
      _rel.multiplyMatrices(_inv, m.matrixWorld);
      g.applyMatrix4(_rel);
      return g;
    });
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) { after += grp.meshes.length; continue; } // atributos incompatibles: se dejan como estaban
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, grp.material);
    mesh.castShadow = grp.cast;
    mesh.receiveShadow = grp.receive;
    mesh.renderOrder = grp.order;
    mesh.userData.merged = true;
    root.add(mesh);
    onGeometry?.(merged);
    for (const m of grp.meshes) {
      m.removeFromParent();
      if (disposeSources) m.geometry.dispose();
    }
    after += 1;
  }
  return { before, after };
}
