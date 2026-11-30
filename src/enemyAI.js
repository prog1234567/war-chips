// =============================================================
//  enemyAI: comportamientos de los enemigos (uno por CONFIG.enemies.types[x].ai)
//  y utilidades comunes: esquiva de obstáculos con "antenas", navegación A*,
//  búsqueda de cobertura y flanqueo.
//
//  Cada comportamiento recibe (e, c) y deja en el enemigo:
//    e.mx, e.mz ... dirección deseada (no hace falta normalizar)
//    e.speedMul ... fracción de su velocidad (0 = quieto)
//    e.faceX/e.faceZ (opcional) ... punto al que mirar (por defecto, el jugador)
//  c = { m: EnemyManager, player, world, nav, dt, px, pz, dist, nx, nz }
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

/**
 * Dirección (normalizada) hacia un punto: directa si ve al jugador o está cerca;
 * si no, sigue un camino A* (recalculado cada ~0.7 s, escalonado entre enemigos).
 * Sin NavGrid, o si no hay camino, va en línea recta (y steer() se encarga del resto).
 */
export function chase(e, c, tx, tz) {
  let dx = tx - e.position.x, dz = tz - e.position.z;
  const nav = c.nav;
  if (nav && !e.flying && !e.hasLOS && Math.hypot(dx, dz) > 5) {
    e.pathT = (e.pathT ?? Math.random() * 0.5) - c.dt;
    if (e.pathT <= 0) {
      e.pathT = 0.7;
      e.path = nav.path(e.position.x, e.position.z, tx, tz);
    }
    if (e.path?.length) {
      while (
        e.path.length > 1 &&
        Math.hypot(e.path[0][0] - e.position.x, e.path[0][1] - e.position.z) < 1.2
      ) e.path.shift();
      dx = e.path[0][0] - e.position.x;
      dz = e.path[0][1] - e.position.z;
    }
  }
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

// =============================================================
//  Comportamientos
// =============================================================
/**
 * Asalto: según el rol, carga ('rush'), flanquea ('flank') o se planta a media
 * distancia ('hold'). Rodea obstáculos con A*, mantiene distancia si dispara y
 * se cubre si está herido.
 */
function assault(e, c) {
  const r = e.cfg.ranged;
  const ai = CONFIG.enemies.ai;
  e.speedMul = 1;

  // A cubierto: se queda quieto y sigue disparando si te ve
  if (e.coverT > 0 && e.cover) {
    e.coverT -= c.dt;
    const [cx, cz] = toward(e, e.cover.x, e.cover.z);
    const dc = Math.hypot(cx, cz);
    if (dc > 0.6) { e.mx = cx; e.mz = cz; } else { e.mx = 0; e.mz = 0; e.speedMul = 0; }
    if (r) c.m.updateShooting(e, c.dt, c.dist);
    return;
  }
  e.coverCd -= c.dt;
  if (r && e.health / e.maxHealth < ai.coverHealth && e.coverCd <= 0) {
    e.coverCd = ai.coverCooldown;
    e.cover = findCover(e, c.player, c.world);
    if (e.cover) { e.coverT = ai.coverTime; e.mx = 0; e.mz = 0; return; }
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
  if (e.throwT <= 0 && c.dist >= g.minRange && c.dist <= g.maxRange) {
    e.throwT = g.interval * (0.85 + Math.random() * 0.3);
    const v = c.player.velocity;
    const lead = g.flightTime * 0.6;
    e.soldier.fire();
    c.m.onThrowGrenade?.(e, c.px + v.x * lead, c.pz + v.z * lead, g);
  }
}

/** Kamikaze: corre hacia ti; al acercarse inicia la cuenta atrás y explota. */
function kamikaze(e, c) {
  const x = e.cfg.explosion;
  [e.mx, e.mz] = chase(e, c, c.px, c.pz);
  e.speedMul = 1;
  if (e.fuseT < 0 && c.dist < x.triggerRange) {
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
  const revealed = c.dist < k.revealRange || e.revealT > 0 || e.stunT > 0;
  const target = revealed ? 1 : k.opacity;
  e.opacity += (target - e.opacity) * Math.min(1, 6 * c.dt);
  e.soldier.setOpacity(e.opacity);
  if (c.dist > k.flankDistance + 2) {
    const fx = -Math.sin(c.player.yaw), fz = -Math.cos(c.player.yaw);
    [e.mx, e.mz] = chase(e, c, c.px - fx * k.flankDistance, c.pz - fz * k.flankDistance);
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