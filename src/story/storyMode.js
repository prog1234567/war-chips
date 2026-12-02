// =============================================================
//  Controlador de Modo Historia (src/story/storyMode.js)
//  Campaña por tramos con puntos de control automáticos, objetivos 3D,
//  botiquines y munición por tramo, puertas atrancables, detalles narrativos,
//  aviación, bombardeos y designador láser en el tramo final.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { getChapter } from './chapters/index.js';
import { getFaction } from './factions.js';
import { storyDialogue } from './dialogue.js';
import { StoryAircraft } from './aircraft.js';
import { StoryAirstrikes } from './airstrikes.js';
import { StoryObjectives } from './objectives.js';
import { getAudioCtx, getSfxGain } from '../audio.js';

const _rayDir = new THREE.Vector3();

export class StoryModeController {
  constructor() {
    this.active = false;
    this.chapter = null;
    this.cfg = null;
    this.ctx = null;

    this.stageIdx = 0;
    this.checkpoint = null; // { stageIdx, health, mag, reserve, medkits, medkitsUsed, kills, elapsed, shotsFired, shotsHit, designatorUses, designatorUsed }

    this.elapsed = 0;
    this.stunT = 0;
    this.waveIdx = 0;
    this.waveTimer = 0;
    this.waveSpawned = false;
    this.stageClearing = false;
    this.endingTriggered = false;
    this.endingTimer = 0;
    this.shoutTimer = 4.0;
    this.kills = 0;
    this.shotsFired = 0;
    this.shotsHit = 0;

    // Botiquines y designador aéreo
    this.medkits = 0;
    this.medkitsUsed = 0;
    this.medkitChannelT = 0;
    this.designatorUnlocked = false;
    this.designatorUses = 0;
    this.designatorUsed = 0;
    this.designatorCd = 0;

    // Pickups, props narrativos y triggers del tramo activo
    this._pickups = [];
    this._storyProps = [];
    this._triggerDone = false;

    this._geos = [];
    this._mats = [];
    this._stunEl = null;
    this._hudEl = null;
    this._hintEl = null;

    this.aircraft = null;
    this.airstrikes = null;
    this.objectives = null;
    this._distantSfxT = 8.0;
    this._windNodes = null;
  }

  _trackGeo(g) { this._geos.push(g); return g; }
  _trackMat(m) { this._mats.push(m); return m; }

  clearCheckpoint() {
    this.checkpoint = null;
  }

  start(ctx, chapterId = 'chapter01', options = null) {
    this.dispose();
    this.active = true;
    this.ctx = ctx;
    this.chapter = getChapter(chapterId);
    this.cfg = CONFIG.story[this.chapter.id] ?? CONFIG.story.chapter01;

    // Sincronizar colores de facción enemiga para todos los tipos story_*
    const ef = getFaction(this.chapter.enemyFaction || 'enemy');
    for (const key of ['story_soldier', 'story_mg', 'story_sniper', 'story_grenadier']) {
      const tc = CONFIG.enemies.types[key];
      if (tc && ef) {
        tc.uniform = ef.colors.uniform;
        tc.vest = ef.colors.vest;
        tc.helmet = ef.colors.helmet;
      }
    }

    ctx.waves.locked = true;
    ctx.slots.reset();
    ctx.chests.reset();
    ctx.player.maxHealth = this.cfg.playerMaxHealth;
    ctx.player.regenMul = 0;

    this.aircraft = new StoryAircraft(ctx.scene, ctx.settings);
    this.aircraft.start();
    this.airstrikes = new StoryAirstrikes(ctx, this.aircraft);
    this.airstrikes.start();
    this.objectives = new StoryObjectives(ctx.scene, ctx.player.camera);
    this._startWindAmbience();
    this._ensureOverlays();

    const useCp = Boolean(options?.fromCheckpoint && this.checkpoint);
    const startStage = options?.startStageIdx ?? (useCp ? this.checkpoint.stageIdx : 0);

    if (useCp) {
      const cp = this.checkpoint;
      this.elapsed = cp.elapsed;
      this.kills = cp.kills;
      this.shotsFired = cp.shotsFired;
      this.shotsHit = cp.shotsHit;
      this.medkits = cp.medkits;
      this.medkitsUsed = cp.medkitsUsed;
      this.designatorUses = cp.designatorUses;
      this.designatorUsed = cp.designatorUsed;
      ctx.player.health = cp.health;
      ctx.weapons.reset(this.chapter.rules?.startWeapon ?? 'rifle');
      if (ctx.weapons.current) {
        ctx.weapons.current.mag = cp.mag;
        ctx.weapons.ammo[ctx.weapons.current.def.ammo] = cp.reserve;
        ctx.weapons.onChange?.();
      }
      this.stunT = 0;
    } else {
      this.elapsed = 0;
      this.kills = 0;
      this.shotsFired = 0;
      this.shotsHit = 0;
      this.medkits = 0;
      this.medkitsUsed = 0;
      this.designatorUses = this.cfg.designatorUses ?? 2;
      this.designatorUsed = 0;
      ctx.player.health = this.cfg.playerStartHealth;
      ctx.weapons.reset(this.chapter.rules?.startWeapon ?? 'rifle');
      if (ctx.weapons.current) {
        ctx.weapons.current.mag = this.cfg.startMagAmmo;
        ctx.weapons.ammo[ctx.weapons.current.def.ammo] = this.cfg.startReserveAmmo;
        ctx.weapons.onChange?.();
      }
      this.stunT = startStage === 0 ? this.cfg.stunDuration : 0;
    }

    ctx.ui.setHealth(ctx.player.health, ctx.player.maxHealth);
    this._enterStage(startStage, { teleport: startStage > 0 || useCp });
  }

  _enterStage(idx, { teleport = false } = {}) {
    const stages = this.chapter.stages ?? [];
    const stage = stages[idx];
    if (!stage) return;

    this.stageIdx = idx;
    this.waveIdx = 0;
    this.waveSpawned = false;
    this.stageClearing = false;
    this.endingTriggered = false;
    this._triggerDone = false;
    this.waveTimer = stage.waves?.[0]?.delay ?? 1.5;
    if (stage.unlockDesignator) this.designatorUnlocked = true;

    // Guardar checkpoint automático al empezar el tramo
    const w = this.ctx.weapons.current;
    this.checkpoint = {
      stageIdx: idx,
      health: Math.max(30, Math.round(this.ctx.player.health)),
      mag: w ? w.mag : this.cfg.startMagAmmo,
      reserve: w ? (this.ctx.weapons.ammo[w.def.ammo] ?? 0) : this.cfg.startReserveAmmo,
      medkits: this.medkits,
      medkitsUsed: this.medkitsUsed,
      kills: this.kills,
      elapsed: this.elapsed,
      shotsFired: this.shotsFired,
      shotsHit: this.shotsHit,
      designatorUses: this.designatorUses,
      designatorUsed: this.designatorUsed,
    };

    if (teleport && stage.spawn) {
      this.ctx.player.placeAt(stage.spawn);
    }

    // Limpiar pickups/props del tramo anterior y crear los nuevos
    this._clearStageObjects();
    if (idx === 0 && this.chapter.rules?.hasInitialMedkitOnTable && this.ctx.world.currentMap?.medkitSpawn) {
      const sp = this.ctx.world.currentMap.medkitSpawn;
      this._spawnPickup({ kind: 'medkit', x: sp.x, y: sp.y, z: sp.z });
    }
    for (const p of stage.pickups ?? []) this._spawnPickup(p);
    for (const sp of stage.storyProps ?? []) this._spawnStoryProp(sp);

    this.objectives.set(stage.objective);
    if (stage.openingDialogue?.length) {
      storyDialogue.playSequence(stage.openingDialogue);
    }
    if (stage.onEnterFlyby) {
      this.aircraft?.spawnFlyby(stage.onEnterFlyby);
    }
    if (stage.onEnterAirstrike) {
      this.airstrikes?.triggerScripted(stage.onEnterAirstrike);
    }

    this.ctx.ui.setWave(idx + 1);
    this.ctx.ui.setStatus(stage.name);
    this.ctx.ui.toast(`PUNTO DE CONTROL · ${stage.name}`, '#f2c14e');
    this._updateStunOverlay();
    this._updateStoryHud();
  }

  _clearStageObjects() {
    for (const p of this._pickups) this.ctx?.scene?.remove(p.mesh);
    this._pickups.length = 0;
    for (const sp of this._storyProps) this.ctx?.scene?.remove(sp.mesh);
    this._storyProps.length = 0;
  }

  _spawnPickup(p) {
    if (!this.ctx?.scene) return;
    const baseH = this.ctx.world?.rampHeightAt(p.x, p.z) ?? 0;
    if (p.kind === 'medkit') {
      const geo = this._trackGeo(new THREE.BoxGeometry(0.42, 0.18, 0.3));
      const mat = this._trackMat(new THREE.MeshStandardMaterial({
        color: 0xe8e8e8, emissive: new THREE.Color(0x22aa44), emissiveIntensity: 0.45, roughness: 0.5,
      }));
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(p.x, (p.y ?? baseH + 0.2) + 0.09, p.z);
      const cm = this._trackMat(new THREE.MeshBasicMaterial({ color: 0xdd2222 }));
      const c1 = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(0.18, 0.02, 0.06)), cm);
      c1.position.y = 0.095;
      const c2 = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(0.06, 0.02, 0.18)), cm);
      c2.position.y = 0.095;
      mesh.add(c1, c2);
      this.ctx.scene.add(mesh);
      this._pickups.push({ kind: 'medkit', mesh, auto: false });
    } else {
      const geo = this._trackGeo(new THREE.BoxGeometry(0.36, 0.2, 0.24));
      const mat = this._trackMat(new THREE.MeshStandardMaterial({
        color: 0x4b5c34, emissive: new THREE.Color(0xd4a438), emissiveIntensity: 0.4, roughness: 0.6,
      }));
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(p.x, p.y ?? (baseH + 0.14), p.z);
      this.ctx.scene.add(mesh);
      this._pickups.push({ kind: 'ammo', amount: p.amount ?? 16, mesh, auto: true });
    }
  }

  _spawnStoryProp(sp) {
    if (!this.ctx?.scene) return;
    const g = new THREE.Group();
    if (sp.kind === 'ally') {
      const uMat = this._trackMat(new THREE.MeshStandardMaterial({ color: 0x4b573b, roughness: 0.9 }));
      const hMat = this._trackMat(new THREE.MeshStandardMaterial({ color: 0x3e4733, roughness: 0.8 }));
      const torso = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(0.45, 0.55, 0.28)), uMat);
      torso.position.y = 0.32;
      torso.rotation.x = -0.3;
      const head = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(0.24, 0.24, 0.24)), hMat);
      head.position.set(0, 0.68, -0.08);
      g.add(torso, head);
    } else {
      const mMat = this._trackMat(new THREE.MeshStandardMaterial({
        color: 0xd8cba8, emissive: new THREE.Color(0x5577aa), emissiveIntensity: 0.35,
      }));
      const sheet = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(0.55, 0.04, 0.4)), mMat);
      sheet.position.y = 0.08;
      g.add(sheet);
    }
    g.position.set(sp.x, 0, sp.z);
    this.ctx.scene.add(g);
    this._storyProps.push({ ...sp, mesh: g, triggered: false });
  }

  onWeaponFire() {
    if (this.active) this.shotsFired++;
  }

  onWeaponHit() {
    if (this.active) this.shotsHit++;
  }

  onEnemyKilled(enemy) {
    if (!this.active || !this.ctx?.scene) return;
    this.kills++;
    if (this.chapter.rules?.allowAmmoDrops) {
      const amount = Math.floor(
        this.cfg.ammoDropMin + Math.random() * (this.cfg.ammoDropMax - this.cfg.ammoDropMin + 1)
      );
      this._spawnPickup({ kind: 'ammo', x: enemy.position.x, y: 0.14, z: enemy.position.z, amount });
    }
  }

  _startWindAmbience() {
    try {
      const ac = getAudioCtx();
      const out = getSfxGain();
      if (!ac || !out || ac.state === 'suspended') return;
      const len = ac.sampleRate * 2;
      const buf = ac.createBuffer(1, len, ac.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const src = ac.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const filt = ac.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.value = 340;
      filt.Q.value = 1.2;
      const g = ac.createGain();
      g.gain.value = 0.026;
      src.connect(filt).connect(g).connect(out);
      src.start();
      this._windNodes = { src, g };
    } catch { /* ignore */ }
  }

  _playDistantGunshot() {
    try {
      const ac = getAudioCtx();
      const out = getSfxGain();
      if (!ac || !out || ac.state === 'suspended') return;
      const t = ac.currentTime;
      const osc = ac.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(160 + Math.random() * 60, t);
      osc.frequency.exponentialRampToValueAtTime(45, t + 0.09);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.032, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      osc.connect(g).connect(out);
      osc.start(t);
      osc.stop(t + 0.12);
    } catch { /* ignore */ }
  }

  _ensureOverlays() {
    if (!this._stunEl) {
      this._stunEl = document.createElement('div');
      this._stunEl.id = 'story-stun-overlay';
      this._stunEl.className = 'story-stun-overlay';
      document.body.appendChild(this._stunEl);
    }
    if (!this._hudEl) {
      this._hudEl = document.createElement('div');
      this._hudEl.id = 'story-hud-panel';
      this._hudEl.className = 'story-hud-panel';
      document.body.appendChild(this._hudEl);
    }
    if (!this._hintEl) {
      this._hintEl = document.createElement('div');
      this._hintEl.id = 'story-hint-banner';
      this._hintEl.className = 'story-hint-banner hidden';
      document.body.appendChild(this._hintEl);
    }
  }

  _updateStunOverlay() {
    if (!this._stunEl) return;
    const k = Math.max(0, Math.min(1, this.stunT / this.cfg.stunDuration));
    if (k <= 0.01) {
      this._stunEl.style.display = 'none';
    } else {
      this._stunEl.style.display = 'block';
      this._stunEl.style.backdropFilter = `blur(${(k * 9).toFixed(1)}px)`;
      this._stunEl.style.opacity = String((k * 0.75).toFixed(2));
    }
  }

  _updateStoryHud() {
    if (!this._hudEl) return;
    const stage = this.chapter.stages?.[this.stageIdx];
    const obj = this.objectives?.current;
    const medText = this.medkitChannelT > 0
      ? `<span class="sh-using">APLICANDO BOTIQUÍN... ${Math.round((this.medkitChannelT / this.cfg.medkitUseTime) * 100)}%</span>`
      : this.medkits > 0
        ? `<span class="sh-ready">[H] BOTIQUÍN (${this.medkits})</span>`
        : `<span class="sh-none">SIN BOTIQUINES</span>`;

    const desText = this.designatorUnlocked
      ? (this.designatorCd > 0
        ? `<span class="sh-none"> | [T] DESIGNADOR (${Math.ceil(this.designatorCd)}s)</span>`
        : `<span class="sh-ready"> | [T] DESIGNADOR (${this.designatorUses})</span>`)
      : '';

    this._hudEl.innerHTML = `
      <div class="sh-title">${stage?.name ?? this.chapter.subtitle}</div>
      ${obj ? `<div class="sh-obj">▸ ${obj.title}</div>` : ''}
      <div class="sh-row">${medText}${desText}</div>
    `;
  }

  _setHint(text) {
    if (!this._hintEl) return;
    if (!text) {
      this._hintEl.classList.add('hidden');
      return;
    }
    this._hintEl.textContent = text;
    this._hintEl.classList.remove('hidden');
  }

  _useDesignator(ctx) {
    if (!this.designatorUnlocked || this.designatorUses <= 0 || this.designatorCd > 0) return;
    ctx.player.camera.getWorldDirection(_rayDir);
    const origin = ctx.player.camera.position;
    if (_rayDir.y >= -0.04) {
      ctx.ui.toast('APUNTA AL SUELO PARA DESIGNAR OBJETIVO', '#ffb070');
      return;
    }
    const t = -origin.y / _rayDir.y;
    const dist = Math.min(75, Math.max(6, t));
    const tx = origin.x + _rayDir.x * dist;
    const tz = origin.z + _rayDir.z * dist;

    this.designatorUses--;
    this.designatorUsed++;
    this.designatorCd = this.cfg.designatorCooldown ?? 14;
    this.airstrikes?.triggerScripted({ x: tx, z: tz, heading: ctx.player.yaw, label: 'ZONA DESIGNADA' });
  }

  update(dt, ctx) {
    if (!this.active) return;
    this.elapsed += dt;
    storyDialogue.update(dt);
    this.aircraft?.update(dt, ctx.player.position);
    this.airstrikes?.update(dt);
    this.objectives?.update(dt, ctx.player.position);

    // Atajo de depuración para saltar directamente a Tramo 1..4
    if (CONFIG.debug.enabled) {
      for (let i = 0; i < (this.chapter.stages?.length ?? 0); i++) {
        if (ctx.input.consumePress(`Digit${i + 1}`)) {
          ctx.enemies.clear();
          this._enterStage(i, { teleport: true });
          return;
        }
      }
    }

    // Disparos lejanos de ambiente
    this._distantSfxT -= dt;
    if (this._distantSfxT <= 0) {
      this._distantSfxT = 7 + Math.random() * 11;
      this._playDistantGunshot();
    }

    if (this.stunT > 0) {
      this.stunT = Math.max(0, this.stunT - dt);
      this._updateStunOverlay();
    }
    if (this.designatorCd > 0) this.designatorCd = Math.max(0, this.designatorCd - dt);

    // Atardecer que oscurece progresivamente con el avance del capítulo
    if (ctx.world.sunLight) {
      const dusk = Math.max(0.5, 1.0 - (this.stageIdx * 0.12 + this.elapsed / 420));
      ctx.world.sunLight.intensity = (ctx.world.currentMap?.lighting?.sunIntensity ?? 1.75) * dusk;
    }

    const pPos = ctx.player.position;
    let promptText = null;
    let hintText = null;

    // 1. Pickups (botiquines manuales [E] o munición automática)
    for (let i = this._pickups.length - 1; i >= 0; i--) {
      const pk = this._pickups[i];
      pk.mesh.rotation.y += dt * 1.6;
      const d = Math.hypot(pPos.x - pk.mesh.position.x, pPos.z - pk.mesh.position.z);
      if (d <= this.cfg.ammoPickupRadius) {
        if (pk.auto) {
          const ammoType = ctx.weapons.current?.def?.ammo ?? 'rifle';
          ctx.weapons.addAmmo(ammoType, pk.amount);
          ctx.weapons.onChange?.();
          ctx.ui.toast(`+${pk.amount} MUNICIÓN`, '#f2c14e');
          ctx.scene.remove(pk.mesh);
          this._pickups.splice(i, 1);
        } else {
          promptText = '[E] RECOGER BOTIQUÍN';
          hintText = 'Pulsa [E] para recoger el botiquín';
          if (ctx.input.consumePress('KeyE')) {
            ctx.scene.remove(pk.mesh);
            this._pickups.splice(i, 1);
            this.medkits++;
            ctx.ui.toast('+1 BOTIQUÍN ([H] PARA USAR)', '#6fe388');
          }
        }
      }
    }

    // 2. Props narrativos (aliado herido, mapa de inteligencia)
    for (const sp of this._storyProps) {
      if (sp.triggered) continue;
      if (Math.hypot(pPos.x - sp.x, pPos.z - sp.z) <= 3.2) {
        sp.triggered = true;
        if (sp.dialogue) storyDialogue.show(sp.dialogue);
      }
    }

    // 3. Usar botiquín con [H]
    if (this.medkits > 0) {
      if (ctx.player.health < ctx.player.maxHealth && ctx.input.isDown(this.cfg.medkitKey)) {
        this.medkitChannelT += dt;
        if (this.medkitChannelT >= this.cfg.medkitUseTime) {
          this.medkitChannelT = 0;
          this.medkits--;
          this.medkitsUsed++;
          ctx.player.heal(this.cfg.medkitHeal);
          ctx.ui.setHealth(ctx.player.health, ctx.player.maxHealth);
          ctx.ui.toast(`+${this.cfg.medkitHeal} SALUD`, '#6fe388');
        }
      } else {
        this.medkitChannelT = 0;
      }
    }

    // 4. Designador aéreo en Tramo 4 ([T])
    if (this.designatorUnlocked && ctx.input.consumePress(this.cfg.designatorKey ?? 'KeyT')) {
      this._useDesignator(ctx);
    }

    // 5. Puertas interactivas
    const doors = ctx.world.storyDoors ?? [];
    let nearDoor = null;
    let nearDoorDist = this.cfg.doorInteractRadius;
    for (const door of doors) {
      if (door.state === 'broken') continue;
      const d = Math.hypot(pPos.x - door.x, pPos.z - door.z);
      if (d < nearDoorDist) { nearDoorDist = d; nearDoor = door; }
      if (door.state === 'closed' || door.state === 'barricaded') {
        for (const e of ctx.enemies.list) {
          if (!e.alive) continue;
          if (Math.hypot(e.position.x - door.x, e.position.z - door.z) < 1.8) {
            if (door.state === 'closed') {
              door.setState('open');
              ctx.ui.toast('¡HAN ABIERTO UNA PUERTA!', '#ff8844');
              ctx.enemies.nav?.build();
            } else {
              door.hp -= 35 * dt;
              if (door.hp <= 0) {
                door.setState('broken');
                ctx.ui.toast('¡HAN DERRIBADO LA BARRICADA!', '#ff5544');
                ctx.enemies.nav?.build();
              }
            }
            break;
          }
        }
      }
    }
    if (!promptText && nearDoor) {
      if (nearDoor.state === 'open') promptText = '[E] CERRAR PUERTA';
      else if (nearDoor.state === 'closed') promptText = '[E] ATRANCAR PUERTA';
      else if (nearDoor.state === 'barricaded') promptText = '[E] ABRIR PUERTA';
      if (ctx.input.consumePress('KeyE')) {
        if (nearDoor.state === 'open') nearDoor.setState('closed');
        else if (nearDoor.state === 'closed') nearDoor.setState('barricaded', this.cfg.doorBarricadeHp);
        else if (nearDoor.state === 'barricaded') nearDoor.setState('open');
        ctx.enemies.nav?.build();
      }
    }

    // 6. Progresión de tramos y oleadas
    const stage = this.chapter.stages?.[this.stageIdx];
    const aliveCount = ctx.enemies.list.filter((e) => e.alive).length;

    if (stage?.triggerAirstrike && !this._triggerDone) {
      const ta = stage.triggerAirstrike;
      if (Math.hypot(pPos.x - ta.triggerPos.x, pPos.z - ta.triggerPos.z) <= ta.radius) {
        this._triggerDone = true;
        if (ta.dialogue) storyDialogue.show(ta.dialogue);
        this.airstrikes?.triggerScripted(ta.targetId);
      }
    }

    if (!this.endingTriggered && stage) {
      const waves = stage.waves ?? [];
      if (this.waveIdx < waves.length) {
        const wDef = waves[this.waveIdx];
        if (!this.waveSpawned) {
          this.waveTimer -= dt;
          if (this.waveTimer <= 0) {
            this._spawnWave(wDef, ctx);
            this.waveSpawned = true;
          }
        } else if (aliveCount === 0) {
          this.waveIdx++;
          this.waveSpawned = false;
          if (this.waveIdx < waves.length) {
            this.waveTimer = waves[this.waveIdx].delay ?? 3.5;
          }
        }
      } else {
        const objDone = stage.objective?.type === 'reach'
          ? this.objectives.isReached(pPos)
          : aliveCount === 0;

        if (objDone && !this.stageClearing) {
          this.stageClearing = true;
          const nextIdx = this.stageIdx + 1;
          if (nextIdx < this.chapter.stages.length) {
            const dlg = stage.completionDialogue;
            if (dlg?.length) {
              storyDialogue.playSequence(dlg, () => this._enterStage(nextIdx));
            } else {
              this._enterStage(nextIdx);
            }
          } else {
            // Fin del capítulo (Tramo 4 completado)
            this.endingTriggered = true;
            this.endingTimer = 10.5;
            if (stage.endingDialogue?.length) {
              storyDialogue.playSequence(stage.endingDialogue, () => {
                this.endingTimer = Math.min(this.endingTimer, 1.2);
              });
            }
          }
        }
      }
    } else if (this.endingTriggered) {
      this.endingTimer -= dt;
      if (this.endingTimer <= 0) {
        ctx.endRun('victory');
        return;
      }
    }

    // Gritos tácticos en idioma enemigo
    if (aliveCount > 0) {
      this.shoutTimer -= dt;
      if (this.shoutTimer <= 0) {
        const [minS, maxS] = this.cfg.shoutInterval;
        this.shoutTimer = minS + Math.random() * (maxS - minS);
        const ef = getFaction(this.chapter.enemyFaction || 'enemy');
        if (ef.shouts?.length && !storyDialogue.current) {
          const text = ef.shouts[Math.floor(Math.random() * ef.shouts.length)];
          storyDialogue.show({ speaker: ef.name.toUpperCase(), faction: ef.id, text, duration: 3.4 });
        }
      }
    }

    // Tutorial contextual ligero
    if (!hintText) {
      if (nearDoor) hintText = 'Pulsa [E] para cerrar o atrancar puertas';
      else if (this.medkits > 0 && ctx.player.health < 70) hintText = 'Mantén [H] para usar el botiquín';
      else if (this.designatorUnlocked && this.designatorUses > 0 && this.designatorCd <= 0) {
        hintText = 'Apunta al suelo y pulsa [T] para pedir ataque aéreo';
      } else if (this.elapsed < 18) {
        hintText = 'Clic der. apuntar · [R] recargar · [C] agacharse · [Q] dash';
      }
    }

    ctx.ui.showPrompt(promptText, false);
    this._setHint(hintText);
    this._updateStoryHud();
  }

  _spawnWave(wDef, ctx) {
    for (const entry of wDef.enemies) {
      ctx.enemies.spawn(entry.type, entry.x, entry.z, 1, entry.inX ?? 0, entry.inZ ?? 1, null, { ground: true });
    }
    if (wDef.onStartDialogue) storyDialogue.show(wDef.onStartDialogue);
    if (wDef.airstrikeTarget) this.airstrikes?.triggerScripted(wDef.airstrikeTarget);
  }

  end(ctx, reason = 'death') {
    const victory = reason === 'victory';
    if (victory) this.clearCheckpoint();
    const healthLeft = Math.max(0, Math.round(ctx.player.health));
    const accuracy = this.shotsFired > 0 ? Math.min(100, Math.round((this.shotsHit / this.shotsFired) * 100)) : 0;

    let stars = 0;
    if (victory) {
      stars = 1;
      const s = this.cfg.stars;
      if (this.elapsed <= s.twoMaxTime || healthLeft >= s.threeMinHealth) stars = 2;
      if (this.elapsed <= s.threeMaxTime && healthLeft >= s.threeMinHealth) stars = 3;
    }

    const res = {
      victory,
      hasCheckpoint: !victory && Boolean(this.checkpoint),
      stageName: this.chapter.stages?.[this.stageIdx]?.name ?? '',
      chapterId: this.chapter.id,
      chapterTitle: this.chapter.title,
      missionName: this.chapter.missionName,
      time: this.elapsed,
      kills: this.kills,
      totalEnemies: this.cfg.totalEnemies,
      healthLeft,
      medkitUsed: this.medkitsUsed > 0,
      medkitsUsed: this.medkitsUsed,
      designatorUsed: this.designatorUsed,
      accuracy,
      stars,
      score: victory ? Math.round(stars * 1000 + healthLeft * 10 + accuracy * 5) : this.kills * 100,
      wave: this.stageIdx + 1,
      bestCombo: 0,
      coins: 0,
      coinsLost: 0,
    };

    this.dispose();
    return res;
  }

  dispose() {
    this.active = false;
    this.ctx?.ui?.showPrompt?.(null);
    storyDialogue.clear();
    this.aircraft?.dispose(); this.aircraft = null;
    this.airstrikes?.dispose(); this.airstrikes = null;
    this.objectives?.dispose(); this.objectives = null;
    if (this._windNodes) {
      try { this._windNodes.src.stop(); } catch { /* ignore */ }
      try { this._windNodes.src.disconnect(); } catch { /* ignore */ }
      try { this._windNodes.g.disconnect(); } catch { /* ignore */ }
      this._windNodes = null;
    }
    this._clearStageObjects();
    for (const g of this._geos) g.dispose();
    for (const m of this._mats) m.dispose();
    this._geos.length = 0;
    this._mats.length = 0;
    this._stunEl?.remove(); this._stunEl = null;
    this._hudEl?.remove(); this._hudEl = null;
    this._hintEl?.remove(); this._hintEl = null;
  }
}

export const storyMode = new StoryModeController();
