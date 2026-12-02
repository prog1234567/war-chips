// =============================================================
//  Bombardeos aliados del Modo Historia (src/story/airstrikes.js)
//  - DE AMBIENTE: pasadas periódicas sobre puestos o trincheras lejanas,
//    con silbido de bomba, explosión, cráteres y cambio a versión en ruinas.
//  - GUIADOS POR GUION: bombardeos en línea sobre puntos definidos en datos,
//    con aviso por radio, marcador en el suelo, cuenta atrás y daño al jugador
//    si no se aleja ("¡Alejaos de la zona!").
// =============================================================

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { getAudioCtx, getSfxGain, sfx } from '../audio.js';
import { storyDialogue } from './dialogue.js';

function randRange(min, max) {
  return min + Math.random() * (max - min);
}

export class StoryAirstrikes {
  constructor(ctx, aircraft) {
    this.ctx = ctx;
    this.aircraft = aircraft;
    this.active = false;
    this.ambientTimer = 0;
    this.pending = [];     // bombardeos en curso (cuenta atrás -> bombas en línea)
    this.shockwaves = [];  // ondas expansivas visuales
    this.craters = [];     // cráteres en el suelo (con tope máximo)

    this._geos = [];
    this._mats = [];
    this._markerGeo = null;
    this._markerMat = null;
    this._craterGeo = null;
    this._craterMat = null;
    this._ringGeo = null;
    this._ringMat = null;
  }

  _ensureAssets() {
    if (this._markerGeo) return;
    const g = (geo) => { this._geos.push(geo); return geo; };
    const m = (mat) => { this._mats.push(mat); return mat; };

    this._markerGeo = g(new THREE.RingGeometry(3.5, 4.2, 32).rotateX(-Math.PI / 2));
    this._markerMat = m(new THREE.MeshBasicMaterial({ color: 0xff4422, transparent: true, opacity: 0.75, side: THREE.DoubleSide }));
    this._craterGeo = g(new THREE.CircleGeometry(2.6, 16).rotateX(-Math.PI / 2));
    this._craterMat = m(new THREE.MeshBasicMaterial({ color: 0x1a1612, transparent: true, opacity: 0.82 }));
    this._ringGeo = g(new THREE.RingGeometry(0.8, 1.4, 24).rotateX(-Math.PI / 2));
    this._ringMat = m(new THREE.MeshBasicMaterial({ color: 0xffaa55, transparent: true, opacity: 0.7, side: THREE.DoubleSide }));
  }

  start() {
    this.dispose();
    this.active = true;
    const cfg = CONFIG.story.airstrikes;
    this.ambientTimer = randRange(cfg.ambientIntervalMin * 0.65, cfg.ambientIntervalMax);
  }

  /** Lanza un bombardeo guiado por el guion sobre un id de `map.airstrikeTargets` o `{ x, z, heading, label }`. */
  triggerScripted(targetOrId) {
    if (!this.active) return;
    const mapTargets = this.ctx.world.currentMap?.airstrikeTargets ?? {};
    const target = typeof targetOrId === 'string' ? mapTargets[targetOrId] : targetOrId;
    if (!target) return;

    this._ensureAssets();
    const cfg = CONFIG.story.airstrikes;
    const marker = new THREE.Mesh(this._markerGeo, this._markerMat);
    marker.position.set(target.x, 0.06, target.z);
    this.ctx.scene.add(marker);

    // Aviso por radio
    const pPos = this.ctx.player.position;
    const distP = Math.hypot(pPos.x - target.x, pPos.z - target.z);
    const msg = distP <= cfg.dangerWarnRadius
      ? `¡Bombardeo aliado sobre ${target.label ?? 'tu posición'}! ¡Alejaos de la zona!`
      : `Apoyo aéreo en camino hacia ${target.label ?? 'objetivo marcado'}. Impacto en ${Math.round(cfg.warningTime)} segundos.`;

    storyDialogue.show({
      speaker: 'APOYO AÉREO (RADIO)',
      faction: 'us',
      radio: true,
      text: msg,
      duration: 4.0,
    });

    this.pending.push({
      kind: 'scripted',
      x: target.x,
      z: target.z,
      heading: target.heading ?? 0,
      countdown: cfg.warningTime,
      marker,
      warnedDanger: distP <= cfg.dangerWarnRadius,
      bombsLeft: cfg.bombCount,
      bombGapT: 0,
      whistled: false,
    });
  }

  _triggerAmbient() {
    const zones = this.ctx.world.destructibleZones ?? [];
    const intact = zones.filter((z) => !z.damaged);
    const pPos = this.ctx.player.position;
    // Elegir una zona lejana al jugador (> 22 m) para no matarlo injustamente en ambiente
    const farZones = intact.filter((z) => Math.hypot(z.x - pPos.x, z.z - pPos.z) > 22);
    const pick = farZones[0] ?? intact[0];
    if (!pick) return;

    this._ensureAssets();
    this.aircraft?.spawnFlyby({ formation: false, isJet: false });
    this.pending.push({
      kind: 'ambient',
      x: pick.x,
      z: pick.z,
      heading: Math.random() * Math.PI,
      countdown: 2.2,
      marker: null,
      zone: pick,
      bombsLeft: 2,
      bombGapT: 0,
      whistled: false,
    });
  }

  _playWhistle() {
    try {
      const ctx = getAudioCtx();
      const out = getSfxGain();
      if (!ctx || !out || ctx.state === 'suspended') return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1150, t);
      osc.frequency.exponentialRampToValueAtTime(260, t + 1.1);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.08, t + 0.25);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.15);
      osc.connect(g).connect(out);
      osc.start(t);
      osc.stop(t + 1.2);
    } catch { /* ignore */ }
  }

  _detonateAt(x, z, { damagePlayer = true } = {}) {
    const cfg = CONFIG.story.airstrikes;
    const pos = new THREE.Vector3(x, 0.3, z);

    // Efectos visuales + sonido + vibración de cristales
    this.ctx.effects.explosion(pos, cfg.blastRadius, true);
    sfx.explosion(true);

    // Onda expansiva en el suelo
    this._ensureAssets();
    const wave = new THREE.Mesh(this._ringGeo, this._ringMat);
    wave.position.set(x, 0.12, z);
    this.ctx.scene.add(wave);
    this.shockwaves.push({ mesh: wave, life: 0.55 });

    // Cráter en el suelo (con tope máximo de 12 para no acumular memoria)
    if (this.craters.length >= 12) {
      const oldest = this.craters.shift();
      this.ctx.scene.remove(oldest);
    }
    const crater = new THREE.Mesh(this._craterGeo, this._craterMat);
    crater.position.set(x, 0.03, z);
    this.ctx.scene.add(crater);
    this.craters.push(crater);

    // Dañar zonas destruibles cercanas (cambia a versión en ruinas)
    let navDirty = false;
    for (const zone of this.ctx.world.destructibleZones ?? []) {
      if (!zone.damaged && Math.hypot(zone.x - x, zone.z - z) <= cfg.blastRadius + 3.5) {
        zone.damage();
        navDirty = true;
      }
    }

    // Dañar puertas cercanas
    for (const door of this.ctx.world.storyDoors ?? []) {
      if (door.state !== 'broken' && Math.hypot(door.x - x, door.z - z) <= cfg.blastRadius) {
        door.setState('broken');
        navDirty = true;
      }
    }
    if (navDirty) this.ctx.enemies.nav?.build();

    // Dañar enemigos cercanos + impulso radial
    for (const e of this.ctx.enemies.list) {
      if (!e.alive) continue;
      const d = Math.hypot(e.position.x - x, e.position.z - z);
      if (d <= cfg.blastRadius) {
        const dmg = cfg.enemyDamage * (1 - d / (cfg.blastRadius * 1.2));
        this.ctx.enemies.damage(e, Math.max(40, dmg));
      }
    }
    this.ctx.enemies.applyExplosionImpulse?.(pos, cfg.blastRadius * 1.3, 14, this.ctx.world);

    // Dañar jugador si está en el radio de explosión (solo en guiados o si se acerca)
    const pPos = this.ctx.player.position;
    const dp = Math.hypot(pPos.x - x, pPos.z - z);
    if (damagePlayer && dp <= cfg.blastRadius) {
      const dmg = Math.round(cfg.playerMaxDamage * (1 - dp / (cfg.blastRadius * 1.15)));
      if (dmg > 0) {
        this.ctx.player.takeDamage(dmg);
        this.ctx.ui.damageFlash();
        this.ctx.ui.setHealth(this.ctx.player.health, this.ctx.player.maxHealth);
      }
    }

    // Trauma de cámara suave (respetando accesibilidad)
    const trauma = Math.max(0.08, 0.65 - dp / 55);
    this.ctx.effects.addTrauma(trauma);
  }

  update(dt) {
    if (!this.active) return;
    const cfg = CONFIG.story.airstrikes;

    // Bombardeos de ambiente periódicos
    this.ambientTimer -= dt;
    if (this.ambientTimer <= 0) {
      this.ambientTimer = randRange(cfg.ambientIntervalMin, cfg.ambientIntervalMax);
      this._triggerAmbient();
    }

    // Actualizar bombardeos pendientes
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      if (p.countdown > 0) {
        p.countdown -= dt;
        if (p.marker) {
          const s = 1 + Math.sin(p.countdown * 8) * 0.12;
          p.marker.scale.setScalar(s);
        }
        if (!p.whistled && p.countdown <= 1.1) {
          p.whistled = true;
          this._playWhistle();
        }
        // Aviso extra si el jugador entra en zona peligrosa
        if (p.kind === 'scripted' && !p.warnedDanger) {
          const dp = Math.hypot(this.ctx.player.position.x - p.x, this.ctx.player.position.z - p.z);
          if (dp <= cfg.dangerWarnRadius) {
            p.warnedDanger = true;
            storyDialogue.show({
              speaker: 'APOYO AÉREO (RADIO)',
              faction: 'us',
              radio: true,
              text: '¡Alejaos de la zona! ¡Bombas en caída!',
              duration: 2.8,
            });
          }
        }
        if (p.countdown <= 0 && p.marker) {
          this.ctx.scene.remove(p.marker);
          p.marker = null;
        }
      } else {
        p.bombGapT -= dt;
        if (p.bombGapT <= 0 && p.bombsLeft > 0) {
          const idx = (p.kind === 'scripted' ? cfg.bombCount : 2) - p.bombsLeft;
          const offset = (idx - 1) * cfg.bombSpacing;
          const bx = p.x + Math.cos(p.heading) * offset;
          const bz = p.z + Math.sin(p.heading) * offset;
          this._detonateAt(bx, bz, { damagePlayer: p.kind === 'scripted' });
          p.bombsLeft--;
          p.bombGapT = 0.28;
        }
        if (p.bombsLeft <= 0) {
          this.pending.splice(i, 1);
        }
      }
    }

    // Ondas expansivas
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.life -= dt;
      const k = 1 - Math.max(0, sw.life) / 0.55;
      sw.mesh.scale.setScalar(1 + k * 9.5);
      if (sw.life <= 0) {
        this.ctx.scene.remove(sw.mesh);
        this.shockwaves.splice(i, 1);
      }
    }
  }

  dispose() {
    this.active = false;
    for (const p of this.pending) {
      if (p.marker) this.ctx?.scene?.remove(p.marker);
    }
    this.pending.length = 0;
    for (const sw of this.shockwaves) this.ctx?.scene?.remove(sw.mesh);
    this.shockwaves.length = 0;
    for (const c of this.craters) this.ctx?.scene?.remove(c);
    this.craters.length = 0;
    for (const g of this._geos) g.dispose();
    for (const m of this._mats) m.dispose();
    this._geos.length = 0;
    this._mats.length = 0;
    this._markerGeo = null;
  }
}
