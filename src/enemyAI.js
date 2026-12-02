// =============================================================
//  enemyAI: comportamientos de los enemigos (uno por CONFIG.enemies.types[x].ai)
//  y utilidades comunes: esquiva de obstáculos con "antenas", navegación
//  (flow field + A* de evento), percepción con memoria, búsqueda de cobertura
//  y flanqueo.
//
//  Cada comportamiento recibe (e, c) y deja en el enemigo:
//    e.mx, e.mz ... dirección deseada (no hace falta normalizar)
//    e.speedMul ... fracción de su velocidad (0 = quieto)
//    e.faceX/e.faceZ (opcional) ... punto al que mirar (por defecto, donde CREE que está el jugador)
//  c = { m: EnemyManager, player, world, nav, dt, px, pz, dist, nx, nz }
//  IMPORTANTE: px, pz, dist, nx, nz son la posición CREÍDA del jugador (la real si
//  el enemigo lo ve; si no, la última vista u oída). perceive() los ajusta
//  enemigo a enemigo antes de llamar a la IA. La distancia real es e.dist.
//  Roles de los tiradores (los asigna EnemyManager): 'rush' | 'flank' | 'hold'
//  Para añadir una IA nueva: escribe una función aquí, regístrala en AI y
//  úsala con `ai: 'nombre'` en src/config/enemies.js.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from './config.js';

const _probe = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

// =============================================================
//  Parámetros nuevos (se pueden sobrescribir en CONFIG.enemies.ai)
// =============================================================
export const AI_DEFAULTS = {
  // Percepción y memoria
  initialError: 16,     // m de error del primer aviso aproximado al aparecer
  roamError: 12,        // m de error del aviso aproximado tras agotar la búsqueda
  arriveDist: 2,        // m a la última posición vista para empezar a buscar
  huntTimeout: 14,      // s máx. yendo a una posición antes de pasar a buscar
  searchTime: 5,        // s buscando alrededor de la última posición
  searchRadius: 6,      // m de radio de la búsqueda
  shareRadius: 28,      // m: un enemigo que te ve avisa a los cercanos (radio, × sightMul)
  hearRadius: 35,       // m por defecto de un disparo tuyo (EnemyManager.hearNoise)
  // Navegación
  fieldTolerance: 4,    // m: meta ≈ raíz del flow field => usa el campo
  flowLookAhead: 8,     // celdas de anticipación al suavizar el campo
  pathsPerFrame: 2,     // A* máximos por frame (presupuesto)
  // Roles
  roleMinTime: 6,       // s mínimos antes de cambiar de rol (histéresis)
  rushSlots: 3,         // tiradores que cargan a la vez
  // Combate táctico
  maxAttackers: 4,      // ráfagas simultáneas como máximo
  peek: true,
  peekExposeMin: 2.5, peekExposeMax: 5,   // s expuesto antes de replegarse
  peekHideMin: 1.5, peekHideMax: 3,       // s a cubierto
  peekCooldown: 3,
  suppress: true,       // fuego de supresión hacia tu última posición
  suppressTime: 4,      // s tras verte durante los que aún dispara hacia allí
  suppressSpreadMul: 2.5,
  // Puntería y aviso
  reactionMin: 0.35, reactionMax: 0.8,    // s de reacción antes del primer disparo
  focusTime: 3,         // s de visión continua hasta la máxima precisión
  spreadStartMul: 2.2,  // multiplicador de spread al empezar a verte
  leadStart: 0.3,       // fracción de `lead` en la oleada 1
  leadPerWave: 0.12,    // + por oleada (hasta 1)
  telegraphTime: 0.25,  // s de aviso antes de cada ráfaga (r.telegraph lo sobrescribe por tipo)
};
/** Lee un parámetro de IA: CONFIG.enemies.ai si existe, si no el valor por defecto. */
export const aiv = (k) => CONFIG.enemies.ai?.[k] ?? AI_DEFAULTS[k];

const rnd = (a, b) => a + Math.random() * (b - a);

// =============================================================
//  Utilidades
// =============================================================
/**
 * Desvía la dirección (mx, mz) si hay un obstáculo delante. Prueba ángulos
 * crecientes hacia el lado preferido del enemigo. Se cachea 0.1 s por rendimiento.
 * Las dunas se ignoran: son rampas que los enemigos suben andando.
 */
export function steer(e, mx, mz, world, dt) {
  const len = Math.hypot(mx, mz);
  if (len < 1e-4) return [0, 0];
  mx /= len; mz /= len;
  e.steerT = (e.steerT ?? 0) - dt;
  if (e.steerT > 0 && e.steerAngle === 0) return [mx, mz];
  if (e.steerT <= 0) {
    e.steerT = 0.1;
    const ai = CONFIG.enemies.ai;
    const d = ai.feelerDistance + e.radius;
    const y = Math.min(0.8, e.height * 0.5);
    const free = (ang) => {
      const c = Math.cos(ang), s = Math.sin(ang);
      const x = mx * c - mz * s, z = mx * s + mz * c;
      _probe.set(e.position.x + x * d, y, e.position.z + z * d);
      return !world.pointBlocked(_probe, true);
    };
    e.steerAngle = 0;
    if (!free(0)) {
      let found = false;
      for (const a of ai.feelerAngles) {
        for (const sign of [e.avoidSign, -e.avoidSign]) {
          if (free(a * sign)) { e.steerAngle = a * sign; e.avoidSign = sign; found = true; break; }
        }
        if (found) break;
      }
      if (!found) e.steerAngle = Math.PI * 0.75 * e.avoidSign;
    }
  }
  if (!e.steerAngle) return [mx, mz];
  const c = Math.cos(e.steerAngle), s = Math.sin(e.steerAngle);
  return [mx * c - mz * s, mx * s + mz * c];
}

/** Busca un punto cercano que quede oculto al jugador (detrás de un obstáculo). */
export function findCover(e, player, world) {
  const ai = CONFIG.enemies.ai;
  _a.set(player.position.x, player.position.y + player.eyeHeight, player.position.z);
  let best = null, bestD = Infinity;
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2 + Math.random() * 0.3;
    const r = 2.5 + Math.random() * (ai.coverSearchRadius - 2.5);
    const x = e.position.x + Math.cos(ang) * r;
    const z = e.position.z + Math.sin(ang) * r;
    if (Math.abs(x) > world.half - 1 || Math.abs(z) > world.half - 1) continue;
    _b.set(x, 0.8, z);
    if (world.pointBlocked(_b)) continue;
    _b.y = 1.1;
    if (!world.segmentBlocked(_a, _b)) continue; // el jugador lo vería ahí
    const d = Math.hypot(x - e.position.x, z - e.position.z);
    if (d < bestD) { bestD = d; best = { x, z }; }
  }
  return best;
}

/** Punto de flanqueo: a un lado del jugador según e.flankSide. */
function flankPoint(e, c) {
  const off = Math.min(CONFIG.enemies.ai.flankOffset, c.dist * 0.6);
  return [c.px - c.nz * e.flankSide * off, c.pz + c.nx * e.flankSide * off];
}

/** Dirección hacia (x, z) desde el enemigo. */
const toward = (e, x, z) => [x - e.position.x, z - e.position.z];

/** Punto aleatorio alrededor de src a hasta `err` metros (escribe en obj). */
function fixNear(obj, src, err) {
  const a = Math.random() * Math.PI * 2;
  const d = Math.random() * err;
  obj.x = src.x + Math.cos(a) * d;
  obj.z = src.z + Math.sin(a) * d;
}

// =============================================================
//  Navegación: flow field (si la meta es su raíz) o A* de evento
// =============================================================
/** Siguiente punto [x, z] hacia la meta, o null para ir en línea recta. */
function navStep(e, c, tx, tz) {
  const nav = c.nav, m = c.m;
  if (nav.fieldNear(tx, tz, aiv('fieldTolerance'))) {
    // Flow field: un solo cálculo compartido; aquí solo se lee (cada 0.2 s por enemigo)
    e.path = null;
    e.navT = (e.navT ?? Math.random() * 0.2) - c.dt;
    if (e.navT <= 0 || !e.navPt) {
      e.navT = 0.2;
      e.navPt = nav.flowTarget(e.position.x, e.position.z, aiv('flowLookAhead'));
    }
    return e.navPt;
  }
  // A* solo cuando hace falta: meta movida >3 m o camino agotado, con enfriamiento y presupuesto por frame
  e.navPt = null;
  e.pathT = (e.pathT ?? 0) - c.dt;
  const moved = !e.pathGoal || Math.hypot(tx - e.pathGoal[0], tz - e.pathGoal[1]) > 3;
  if ((moved || !e.path?.length) && e.pathT <= 0 && m.pathBudget > 0) {
    m.pathBudget--;
    e.pathGoal = [tx, tz];
    e.path = nav.path(e.position.x, e.position.z, tx, tz);
    e.pathT = e.path ? 0.8 : 2; // si falla, no reintenta enseguida
  }
  if (e.path?.length) {
    while (
      e.path.length > 1 &&
      Math.hypot(e.path[0][0] - e.position.x, e.path[0][1] - e.position.z) < 1.2
    ) e.path.shift();
    return e.path[0];
  }
  return null;
}

/**
 * Dirección (normalizada) hacia un punto: directa si ve al jugador o está cerca;
 * si no, usa el flow field (meta = raíz del campo) o un A* de evento.
 * Sin NavGrid, o si no hay camino, va en línea recta (y steer() se encarga del resto).
 */
export function chase(e, c, tx, tz) {
  let gx = tx, gz = tz;
  if (c.nav && !e.flying && !e.hasLOS && Math.hypot(tx - e.position.x, tz - e.position.z) > 5) {
    const t = navStep(e, c, tx, tz);
    if (t) { gx = t[0]; gz = t[1]; }
  } else if (e.hasLOS) {
    e.path = null; e.navPt = null;
  }
  const dx = gx - e.position.x, dz = gz - e.position.z;
  const l = Math.hypot(dx, dz) || 1;
  return [dx / l, dz / l];
}

/** Strafe lateral alrededor del jugador (cambia de lado cada 1-3 s). */
function strafe(e, c) {
  e.strafeTimer -= c.dt;
  if (e.strafeTimer <= 0) {
    e.strafeDir *= -1;
    e.strafeTimer = 1 + Math.random() * 2;
  }
  return [-c.nz * e.strafeDir, c.nx * e.strafeDir];
}

/** Paso lateral para salir de la línea de tiro tapada por un aliado (e.sidestepT > 0). */
function sidestep(e, c) {
  return [-c.nz * e.sidestepDir, c.nx * e.sidestepDir];
}

// =============================================================
//  Percepción con memoria
// =============================================================
/**
 * Actualiza lo que el enemigo SABE del jugador y reescribe c.px/pz/dist/nx/nz con su
 * posición creída. Estados: 'hunt' (va a la última posición conocida) y 'search'
 * (llegó y rastrea unos segundos). Al agotar la búsqueda recibe un aviso
 * aproximado (roamError) para que la oleada no se atasque.
 */
export function perceive(e, c, now) {
  const m = c.m, p = c.player.position, dt = c.dt;
  if (!e.lastSeen) {
    e.lastSeen = { x: 0, z: 0, t: -1e9 };
    fixNear(e.lastSeen, p, aiv('initialError'));
  }
  const ls = e.lastSeen;

  if (e.hasLOS) {
    if (e.visT === 0) e.reactNeeded = rnd(aiv('reactionMin'), aiv('reactionMax')) * (e.cfg.ranged?.reaction ?? 1);
    e.visT += dt;
    ls.x = p.x; ls.z = p.z; ls.t = now;
    e.mode = 'hunt'; e.huntT = 0;
    // Información compartida del grupo (raíz del flow field)
    const it = m.intel ?? (m.intel = { x: 0, z: 0, t: 0, sx: 0, sz: 0 });
    it.x = p.x; it.z = p.z; it.t = now; it.sx = e.position.x; it.sz = e.position.z;
  } else {
    e.visT = Math.max(0, e.visT - dt * 2);
    // Aviso por radio de un compañero que sí te ve (limitado por niebla/tormenta)
    const it = m.intel;
    if (it && it.t > ls.t + 0.5 &&
        Math.hypot(it.sx - e.position.x, it.sz - e.position.z) < aiv('shareRadius') * m.sightMul) {
      fixNear(ls, it, 1.5);
      ls.t = it.t;
      e.mode = 'hunt'; e.huntT = 0;
    }
    const d = Math.hypot(ls.x - e.position.x, ls.z - e.position.z);
    if (e.mode === 'hunt') {
      e.huntT += dt;
      if (d < aiv('arriveDist') || e.huntT > aiv('huntTimeout')) {
        e.mode = 'search';
        e.searchLeft = aiv('searchTime');
        e.searchPt = null;
      }
    } else {
      e.searchLeft -= dt;
      if (e.searchLeft <= 0) {
        fixNear(ls, p, aiv('roamError')); // pista aproximada, no la posición exacta
        ls.t = -1e9;
        e.mode = 'hunt'; e.huntT = 0;
      }
    }
  }

  const kx = e.hasLOS ? p.x : ls.x;
  const kz = e.hasLOS ? p.z : ls.z;
  e.knownX = kx; e.knownZ = kz;
  const dx = kx - e.position.x, dz = kz - e.position.z;
  const dist = Math.hypot(dx, dz) || 0.001;
  c.px = kx; c.pz = kz; c.dist = dist; c.nx = dx / dist; c.nz = dz / dist;
}

/** ¿Este enemigo usa la búsqueda genérica cuando no sabe dónde estás? */
export function usesSearch(e) {
  const t = e.cfg.ai;
  return t !== 'drone' && !(t === 'medic' && e.healTarget);
}

/** Búsqueda: rastrea puntos al azar alrededor de la última posición conocida. */
export function search(e, c) {
  const ls = e.lastSeen;
  e.speedMul = 0.6;
  e.searchPtT = (e.searchPtT ?? 0) - c.dt;
  if (!e.searchPt || e.searchPtT <= 0 ||
      Math.hypot(e.searchPt.x - e.position.x, e.searchPt.z - e.position.z) < 1) {
    const a = Math.random() * Math.PI * 2;
    const d = 2 + Math.random() * Math.max(0, aiv('searchRadius') - 2);
    e.searchPt = { x: ls.x + Math.cos(a) * d, z: ls.z + Math.sin(a) * d };
    e.searchPtT = 1.5 + Math.random() * 1.5;
  }
  [e.mx, e.mz] = chase(e, c, e.searchPt.x, e.searchPt.z);
  e.faceX = e.searchPt.x; e.faceZ = e.searchPt.z;
  if (e.cfg.ai === 'sniper') c.m.setLaser(e, 0);
  if (e.cfg.cloak) { // sigue camuflado mientras busca
    e.opacity += (e.cfg.cloak.opacity - e.opacity) * Math.min(1, 6 * c.dt);
    e.soldier.setOpacity(e.opacity);
  }
}

// =============================================================
//  Comportamientos
// =============================================================
/**
 * Asalto: según el rol, carga ('rush'), flanquea ('flank') o se planta a media
 * distancia ('hold'). Rodea obstáculos, mantiene distancia si dispara, se cubre
 * si está herido y, en 'hold', sale y entra de la cobertura (peek and shoot).
 */
function assault(e, c) {
  const r = e.cfg.ranged;
  const ai = CONFIG.enemies.ai;
  e.speedMul = 1;

  // A cubierto: se queda quieto y sigue disparando si te ve (sin fuego de supresión: dispararía al muro)
  if (e.coverT > 0 && e.cover) {
    e.coverT -= c.dt;
    const [cx, cz] = toward(e, e.cover.x, e.cover.z);
    const dc = Math.hypot(cx, cz);
    if (dc > 0.6) { e.mx = cx; e.mz = cz; } else { e.mx = 0; e.mz = 0; e.speedMul = 0; }
    if (r) c.m.updateShooting(e, c.dt, c.dist, false);
    return;
  }
  e.coverCd -= c.dt;
  e.peekCd -= c.dt;
  if (r && e.health / e.maxHealth < ai.coverHealth && e.coverCd <= 0) {
    e.coverCd = ai.coverCooldown;
    e.cover = findCover(e, c.player, c.world);
    if (e.cover) { e.coverT = ai.coverTime; e.mx = 0; e.mz = 0; return; }
  }
  // Peek and shoot: tras un rato expuesto, se repliega a cubierto y luego vuelve a salir
  if (r && aiv('peek') && e.role === 'hold') {
    if (e.hasLOS && e.burstLeft === 0 && e.windupT <= 0) e.exposedT += c.dt;
    if (e.exposedT >= e.peekAfter && e.peekCd <= 0) {
      e.exposedT = 0;
      e.peekAfter = rnd(aiv('peekExposeMin'), aiv('peekExposeMax'));
      e.peekCd = aiv('peekCooldown');
      const cover = findCover(e, c.player, c.world);
      if (cover) {
        e.cover = cover;
        e.coverT = rnd(aiv('peekHideMin'), aiv('peekHideMax'));
        e.mx = 0; e.mz = 0;
        return;
      }
    }
  }

  let [mx, mz] = chase(e, c, c.px, c.pz);
  if (e.role === 'flank' && c.dist > 6) [mx, mz] = chase(e, c, ...flankPoint(e, c));

  if (r) {
    // 'hold' se detiene mucho antes (a ~70 % de su alcance) en cuanto te ve
    const holding = e.role === 'hold';
    const stopDist = holding ? Math.max(r.preferredRange, r.range * 0.7) : r.preferredRange;
    if (c.dist <= stopDist && e.hasLOS) {
      [mx, mz] = strafe(e, c);
      e.speedMul = 0.45;
      if (c.dist < r.preferredRange * 0.5) { mx -= c.nx; mz -= c.nz; } // retrocede si estás muy cerca
    }
    // Un aliado le tapa el tiro: se desplaza de lado hasta tener línea despejada
    if (e.sidestepT > 0 && e.hasLOS) {
      [mx, mz] = sidestep(e, c);
      e.speedMul = 0.9;
    }
    c.m.updateShooting(e, c.dt, c.dist);
  }
  e.mx = mx; e.mz = mz;
}

/** Francotirador: se queda lejos, apunta con láser y dispara una bala muy rápida. */
function sniper(e, c) {
  const s = e.cfg.sniper;
  const r = e.cfg.ranged;
  e.speedMul = 1;
  e.sniperCd -= c.dt;
  if (c.dist < s.retreatRange) {
    e.mx = -c.nx; e.mz = -c.nz;
    e.aimT = Math.max(0, e.aimT - c.dt * 2);
  } else if (!e.hasLOS || c.dist > r.range) {
    [e.mx, e.mz] = chase(e, c, c.px, c.pz);
    e.aimT = Math.max(0, e.aimT - c.dt * 2);
  } else {
    // Quieto y apuntando
    e.mx = 0; e.mz = 0; e.speedMul = 0;
    if (c.dist < r.preferredRange * 0.6) { e.mx = -c.nx; e.mz = -c.nz; e.speedMul = 0.5; }
    if (e.sniperCd <= 0) {
      if (e.aimT === 0) c.m.onSniperAim?.(e);
      e.aimT += c.dt;
      if (e.aimT >= s.aimTime) {
        c.m.shoot(e, r);
        e.aimT = 0;
        e.sniperCd = s.cooldown;
      }
    }
  }
  c.m.setLaser(e, e.aimT / s.aimTime);
}

/** Granadero: distancia media y granadas en arco (pueden caer detrás de tu cobertura). */
function grenadier(e, c) {
  const g = e.cfg.grenade;
  e.speedMul = 1;
  if (c.dist > g.preferredRange + 3) {
    [e.mx, e.mz] = e.role === 'flank'
      ? chase(e, c, ...flankPoint(e, c))
      : chase(e, c, c.px, c.pz);
  }
  else if (c.dist < g.preferredRange - 4) { e.mx = -c.nx; e.mz = -c.nz; }
  else { [e.mx, e.mz] = strafe(e, c); e.speedMul = 0.4; }

  e.throwT -= c.dt;
  // Solo lanza si te ve o te vio hace poco (granada de supresión sobre tu última posición)
  const known = e.hasLOS || c.m.time - e.lastSeen.t < aiv('suppressTime');
  if (e.throwT <= 0 && known && c.dist >= g.minRange && c.dist <= g.maxRange) {
    e.throwT = g.interval * (0.85 + Math.random() * 0.3);
    const v = e.hasLOS ? c.player.velocity : { x: 0, z: 0 };
    const lead = g.flightTime * 0.6;
    e.soldier.fire();
    e.soldier.triggerThrow?.();
    c.m.onThrowGrenade?.(e, c.px + v.x * lead, c.pz + v.z * lead, g);
  }
}

/** Kamikaze: corre hacia ti; al acercarse inicia la cuenta atrás y explota. */
function kamikaze(e, c) {
  const x = e.cfg.explosion;
  [e.mx, e.mz] = chase(e, c, c.px, c.pz);
  e.speedMul = 1;
  if (e.fuseT < 0 && e.hasLOS && c.dist < x.triggerRange) {
    e.fuseT = x.fuse;
    c.m.onFuse?.(e);
  }
  if (e.fuseT >= 0) {
    e.speedMul = 0.6;
    e.fuseT -= c.dt;
    e.flash = Math.sin(e.fuseT * 60) > 0 ? 0.05 : 0; // parpadeo rojo/blanco
    if (e.fuseT <= 0) c.m.detonate(e);
  }
}

/** Escudero: avanza de frente (gira despacio) y dispara con la pistola de cerca. */
function shield(e, c) {
  const r = e.cfg.ranged;
  e.speedMul = 1;
  [e.mx, e.mz] = chase(e, c, c.px, c.pz);
  if (c.dist <= r.preferredRange && e.hasLOS) {
    [e.mx, e.mz] = strafe(e, c);
    e.speedMul = 0.3;
  }
  if (e.sidestepT > 0 && e.hasLOS) {
    [e.mx, e.mz] = sidestep(e, c);
    e.speedMul = 0.5;
  }
  c.m.updateShooting(e, c.dt, c.dist);
}

/** Médico: busca al aliado más herido, se queda detrás de él y lo cura. */
function medic(e, c) {
  const h = e.cfg.heal;
  e.speedMul = 1;
  e.searchT -= c.dt;
  if (e.searchT <= 0 || (e.healTarget && !e.healTarget.alive)) {
    e.searchT = 0.5;
    e.healTarget = null;
    let worst = 0.98;
    for (const o of c.m.list) {
      if (o === e || !o.alive || o.state !== 'active') continue;
      const ratio = o.health / o.maxHealth;
      if (ratio >= worst) continue;
      if (Math.hypot(o.position.x - e.position.x, o.position.z - e.position.z) > h.searchRange) continue;
      worst = ratio;
      e.healTarget = o;
    }
  }
  const t = e.healTarget;
  if (t) {
    // Punto detrás del aliado (respecto al jugador)
    const ax = t.position.x - c.px, az = t.position.z - c.pz;
    const al = Math.hypot(ax, az) || 1;
    const gx = t.position.x + (ax / al) * 2.2, gz = t.position.z + (az / al) * 2.2;
    const [mx, mz] = toward(e, gx, gz);
    const dGoal = Math.hypot(mx, mz);
    e.mx = mx; e.mz = mz;
    if (dGoal < 1) e.speedMul = 0;
    const dT = Math.hypot(t.position.x - e.position.x, t.position.z - e.position.z);
    e.faceX = t.position.x; e.faceZ = t.position.z;
    if (dT <= h.range) {
      e.healT -= c.dt;
      if (e.healT <= 0) {
        e.healT = h.interval;
        const amount = Math.min(t.maxHealth - t.health, t.maxHealth * h.amount);
        if (amount > 0) {
          t.health += amount;
          c.m.onHealAlly?.(e, t, amount);
        }
      }
    }
  } else {
    // Nadie a quien curar: guarda distancia y dispara
    if (c.dist < h.keepAway) { e.mx = -c.nx; e.mz = -c.nz; }
    else if (c.dist > h.keepAway + 6) { [e.mx, e.mz] = chase(e, c, c.px, c.pz); }
    else { [e.mx, e.mz] = strafe(e, c); e.speedMul = 0.5; }
    c.m.updateShooting(e, c.dt, c.dist);
  }
  // Nunca se acerca demasiado al jugador
  if (c.dist < h.keepAway * 0.6) { e.mx -= c.nx * 2; e.mz -= c.nz * 2; }
}

/** Infiltrado: camuflado, rodea al jugador para atacar por la espalda. */
function stealth(e, c) {
  const k = e.cfg.cloak;
  e.speedMul = 1;
  // Se revela por la distancia REAL: el jugador lo ve aunque él no sepa dónde estás
  const revealed = e.dist < k.revealRange || e.revealT > 0 || e.stunT > 0;
  const target = revealed ? 1 : k.opacity;
  e.opacity += (target - e.opacity) * Math.min(1, 6 * c.dt);
  e.soldier.setOpacity(e.opacity);
  if (c.dist > k.flankDistance + 2 || !e.hasLOS) {
    if (e.hasLOS) {
      const fx = -Math.sin(c.player.yaw), fz = -Math.cos(c.player.yaw);
      [e.mx, e.mz] = chase(e, c, c.px - fx * k.flankDistance, c.pz - fz * k.flankDistance);
    } else {
      [e.mx, e.mz] = chase(e, c, c.px, c.pz);
    }
  } else {
    e.mx = c.nx; e.mz = c.nz;
  }
}

/** Dron: vuela en círculos alrededor del jugador y dispara ráfagas. */
function drone(e, c) {
  const h = e.cfg.hover;
  e.speedMul = 1;
  e.orbitA += h.orbitSpeed * c.dt * e.strafeDir;
  const gx = c.px + Math.cos(e.orbitA) * h.orbitRadius;
  const gz = c.pz + Math.sin(e.orbitA) * h.orbitRadius;
  [e.mx, e.mz] = toward(e, gx, gz);
  if (Math.hypot(e.mx, e.mz) < 1.5) e.speedMul = 0.3;
  c.m.updateShooting(e, c.dt, c.dist);
}

/** Comandante: se comporta como un tirador que se queda atrás (el aura la aplica EnemyManager). */
function commander(e, c) {
  e.role = 'hold';
  assault(e, c);
}

export const AI = { assault, sniper, grenadier, kamikaze, shield, medic, stealth, drone, commander };