// =============================================================
//  Controlador de Modo Historia (src/story/storyMode.js)
//  Ejecuta capítulos definidos por datos (src/story/chapters/),
//  gestionando botiquín, munición escasa, puertas atrancables,
//  aturdimiento inicial, oleadas narrativas, gritos enemigos y resultados.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { getChapter } from './chapters/index.js';
import { getFaction } from './factions.js';
import { storyDialogue } from './dialogue.js';
import { StoryAircraft } from './aircraft.js';
import { StoryAirstrikes } from './airstrikes.js';
import { getAudioCtx, getSfxGain } from '../audio.js';

export class StoryModeController {
  constructor() {
    this.active = false;
    this.chapter = null;
    this.cfg = null;
    this.ctx = null;

    this.elapsed = 0;
    this.stunT = 0;
    this.waveIdx = 0;
    this.waveTimer = 0;
    this.waveSpawned = false;
    this.endingTriggered = false;
    this.endingTimer = 0;
    this.shoutTimer = 4.0;
    this.kills = 0;
    this.shotsFired = 0;
    this.shotsHit = 0;

    // Botiquín
    this.hasMedkit = false;
    this.medkitUsed = false;
    this.medkitChannelT = 0;
    this._medkitMesh = null;

    // Cajas de munición soltadas por enemigos caídos
    this._ammoDrops = [];
    this._dropGeo = null;
    this._dropMat = null;
    this._medkitGeo = null;
    this._medkitMat = null;

    // Overlays DOM temporales
    this._stunEl = null;
    this._hudEl = null;
    this._hintEl = null;

    // Aviación, bombardeos y audio ambiental
    this.aircraft = null;
    this.airstrikes = null;
    this._distantSfxT = 8.0;
    this._windNodes = null;
  }

  start(ctx, chapterId = 'chapter01') {
    this.dispose();
    this.active = true;
    this.ctx = ctx;
    this.chapter = getChapter(chapterId);
    this.cfg = CONFIG.story[this.chapter.id] ?? CONFIG.story.chapter01;

    this.elapsed = 0;
    this.stunT = this.cfg.stunDuration;
    this.waveIdx = 0;
    this.waveTimer = this.chapter.waves[0]?.delay ?? 5.0;
    this.waveSpawned = false;
    this.endingTriggered = false;
    this.endingTimer = 0;
    this.shoutTimer = 5.0;
    this.kills = 0;
    this.shotsFired = 0;
    this.shotsHit = 0;

    this.hasMedkit = false;
    this.medkitUsed = false;
    this.medkitChannelT = 0;

    // Sincronizar colores de la facción enemiga con CONFIG.enemies.types.story_soldier
    const enemyFaction = getFaction(this.chapter.enemyFaction || 'enemy');
    const stCfg = CONFIG.enemies.types.story_soldier;
    if (stCfg && enemyFaction) {
      stCfg.uniform = enemyFaction.colors.uniform;
      stCfg.vest = enemyFaction.colors.vest;
      stCfg.helmet = enemyFaction.colors.helmet;
    }

    // Sin casino, ruleta, cofres ni regeneración pasiva
    ctx.waves.locked = true;
    ctx.slots.reset();
    ctx.chests.reset();
    ctx.player.maxHealth = this.cfg.playerMaxHealth;
    ctx.player.health = this.cfg.playerStartHealth;
    ctx.player.regenMul = 0;
    ctx.ui.setHealth(ctx.player.health, ctx.player.maxHealth);

    // Solo fusil de asalto con munición limitada
    ctx.weapons.reset(this.chapter.rules?.startWeapon ?? 'rifle');
    if (ctx.weapons.current) {
      ctx.weapons.current.mag = this.cfg.startMagAmmo;
      ctx.weapons.ammo[ctx.weapons.current.def.ammo] = this.cfg.startReserveAmmo;
      ctx.weapons.onChange?.();
    }

    // Crear botiquín inicial sobre la mesa
    this._spawnTableMedkit(ctx);
    this._ensureOverlays();
    this._updateStunOverlay();
    this._updateStoryHud();

    // Diálogo inicial por radio
    if (this.chapter.openingDialogue?.length) {
      storyDialogue.playSequence(this.chapter.openingDialogue);
    }
    this.aircraft = new StoryAircraft(ctx.scene, ctx.settings);
    this.aircraft.start();
    this.airstrikes = new StoryAirstrikes(ctx, this.aircraft);
    this.airstrikes.start();
    this._distantSfxT = 9.0;
    this._startWindAmbience();

    ctx.ui.setWave(1);
    ctx.ui.setStatus(`OBJETIVO: SOBREVIVIR (0/${this.cfg.totalEnemies})`);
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
      g.gain.value = 0.028;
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
      g.gain.setValueAtTime(0.035, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      osc.connect(g).connect(out);
      osc.start(t);
      osc.stop(t + 0.12);
    } catch { /* ignore */ }
  }

  _spawnTableMedkit(ctx) {
    const sp = ctx.world.currentMap?.medkitSpawn;
    if (!sp || !ctx.scene) return;
    this._medkitGeo = new THREE.BoxGeometry(0.42, 0.18, 0.3);
    this._medkitMat = new THREE.MeshStandardMaterial({
      color: 0xe8e8e8,
      emissive: new THREE.Color(0x22aa44),
      emissiveIntensity: 0.45,
      roughness: 0.5,
    });
    const mesh = new THREE.Mesh(this._medkitGeo, this._medkitMat);
    mesh.position.set(sp.x, sp.y + 0.09, sp.z);
    // Cruz roja encima
    const crossMat = new THREE.MeshBasicMaterial({ color: 0xdd2222 });
    const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.02, 0.06), crossMat);
    c1.position.y = 0.095;
    const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.02, 0.18), crossMat);
    c2.position.y = 0.095;
    mesh.add(c1, c2);
    mesh.userData._extraMat = crossMat;
    ctx.scene.add(mesh);
    this._medkitMesh = mesh;
  }

  onWeaponFire() {
    if (!this.active) return;
    this.shotsFired++;
  }

  onWeaponHit() {
    if (!this.active) return;
    this.shotsHit++;
  }

  onEnemyKilled(enemy) {
    if (!this.active || !this.ctx?.scene) return;
    this.kills++;
    this.ctx.ui.setStatus(`OBJETIVO: SOBREVIVIR (${this.kills}/${this.cfg.totalEnemies})`);

    if (!this.chapter.rules?.allowAmmoDrops) return;
    if (!this._dropGeo) {
      this._dropGeo = new THREE.BoxGeometry(0.32, 0.18, 0.22);
      this._dropMat = new THREE.MeshStandardMaterial({
        color: 0x4b5c34,
        emissive: new THREE.Color(0xd4a438),
        emissiveIntensity: 0.4,
        roughness: 0.6,
      });
    }
    const mesh = new THREE.Mesh(this._dropGeo, this._dropMat);
    mesh.position.set(enemy.position.x, 0.14, enemy.position.z);
    this.ctx.scene.add(mesh);
    const amount = Math.floor(
      this.cfg.ammoDropMin + Math.random() * (this.cfg.ammoDropMax - this.cfg.ammoDropMin + 1)
    );
    this._ammoDrops.push({ mesh, amount, age: 0 });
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
    const medStatus = this.medkitUsed
      ? '<span class="sh-used">BOTIQUÍN: USADO</span>'
      : this.hasMedkit
        ? (this.medkitChannelT > 0
          ? `<span class="sh-using">APLICANDO BOTIQUÍN... ${Math.round((this.medkitChannelT / this.cfg.medkitUseTime) * 100)}%</span>`
          : '<span class="sh-ready">[H] USAR BOTIQUÍN (1/1)</span>')
        : '<span class="sh-none">RECOGE EL BOTIQUÍN DE LA MESA</span>';

    this._hudEl.innerHTML = `
      <div class="sh-title">${this.chapter.subtitle}</div>
      <div class="sh-row">${medStatus}</div>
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

  update(dt, ctx) {
    if (!this.active) return;
    this.elapsed += dt;
    storyDialogue.update(dt);
    this.aircraft?.update(dt, ctx.player.position);
    this.airstrikes?.update(dt);

    // Disparos lejanos de ambiente en la estepa
    this._distantSfxT -= dt;
    if (this._distantSfxT <= 0) {
      this._distantSfxT = 7 + Math.random() * 11;
      this._playDistantGunshot();
    }

    // Aturdimiento inicial que se aclara
    if (this.stunT > 0) {
      this.stunT = Math.max(0, this.stunT - dt);
      this._updateStunOverlay();
    }

    // Atardecer que oscurece progresivamente
    if (ctx.world.sunLight) {
      const dusk = Math.max(0.55, 1.0 - this.elapsed / 260);
      ctx.world.sunLight.intensity = (ctx.world.currentMap?.lighting?.sunIntensity ?? 1.55) * dusk;
    }

    const pPos = ctx.player.position;
    let promptText = null;
    let hintText = null;

    // 1. Recoger botiquín inicial de la mesa
    if (this._medkitMesh) {
      this._medkitMesh.rotation.y += dt * 1.4;
      const d = Math.hypot(pPos.x - this._medkitMesh.position.x, pPos.z - this._medkitMesh.position.z);
      if (d <= this.cfg.ammoPickupRadius) {
        promptText = '[E] RECOGER BOTIQUÍN';
        hintText = 'Pulsa [E] para recoger el botiquín de la mesa';
        if (ctx.input.consumePress('KeyE')) {
          ctx.scene.remove(this._medkitMesh);
          this._medkitMesh = null;
          this.hasMedkit = true;
          ctx.ui.toast('+1 BOTIQUÍN (PULSA [H] PARA USAR)', '#6fe388');
        }
      }
    }

    // 2. Usar botiquín con [H]
    if (this.hasMedkit && !this.medkitUsed) {
      if (ctx.player.health < ctx.player.maxHealth && ctx.input.isDown(this.cfg.medkitKey)) {
        this.medkitChannelT += dt;
        if (this.medkitChannelT >= this.cfg.medkitUseTime) {
          this.medkitChannelT = 0;
          this.hasMedkit = false;
          this.medkitUsed = true;
          ctx.player.heal(this.cfg.medkitHeal);
          ctx.ui.setHealth(ctx.player.health, ctx.player.maxHealth);
          ctx.ui.toast(`+${this.cfg.medkitHeal} SALUD`, '#6fe388');
        }
      } else {
        this.medkitChannelT = 0;
      }
    }

    // 3. Puertas interactivas (cerrar / atrancar / abrir) y daño enemigo a puertas
    const doors = ctx.world.storyDoors ?? [];
    let nearDoor = null;
    let nearDoorDist = this.cfg.doorInteractRadius;
    for (const door of doors) {
      if (door.state === 'broken') continue;
      const d = Math.hypot(pPos.x - door.x, pPos.z - door.z);
      if (d < nearDoorDist) {
        nearDoorDist = d;
        nearDoor = door;
      }
      // Enemigos golpean puertas cerradas o atrancadas
      if (door.state === 'closed' || door.state === 'barricaded') {
        for (const e of ctx.enemies.list) {
          if (!e.alive) continue;
          const ed = Math.hypot(e.position.x - door.x, e.position.z - door.z);
          if (ed < 1.8) {
            if (door.state === 'closed') {
              door.setState('open');
              ctx.ui.toast('¡HAN ABIERTO UNA PUERTA!', '#ff8844');
            } else {
              door.hp -= 35 * dt;
              if (door.hp <= 0) {
                door.setState('broken');
                ctx.ui.toast('¡HAN DERRIBADO LA BARRICADA!', '#ff5544');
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
      }
    }

    // 4. Recoger munición soltada por enemigos caídos
    for (let i = this._ammoDrops.length - 1; i >= 0; i--) {
      const drop = this._ammoDrops[i];
      drop.age += dt;
      drop.mesh.rotation.y += dt * 1.8;
      const d = Math.hypot(pPos.x - drop.mesh.position.x, pPos.z - drop.mesh.position.z);
      if (d <= this.cfg.ammoPickupRadius) {
        const ammoType = ctx.weapons.current?.def?.ammo ?? 'rifle';
        ctx.weapons.addAmmo(ammoType, drop.amount);
        ctx.weapons.onChange?.();
        ctx.ui.toast(`+${drop.amount} MUNICIÓN`, '#f2c14e');
        ctx.scene.remove(drop.mesh);
        this._ammoDrops.splice(i, 1);
      }
    }

    // 5. Oleadas de historia y gritos enemigos
    const waves = this.chapter.waves;
    const aliveCount = ctx.enemies.list.filter((e) => e.alive).length;

    if (!this.endingTriggered) {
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
            this.waveTimer = waves[this.waveIdx].delay ?? 4.0;
          }
        }
      } else if (aliveCount === 0) {
        // Todos eliminados -> diálogo final y extracción
        this.endingTriggered = true;
        this.endingTimer = 9.5;
        if (this.chapter.endingDialogue?.length) {
          storyDialogue.playSequence(this.chapter.endingDialogue, () => {
            this.endingTimer = Math.min(this.endingTimer, 1.2);
          });
        }
      }
    } else {
      this.endingTimer -= dt;
      if (this.endingTimer <= 0) {
        ctx.endRun('victory');
        return;
      }
    }

    // Gritos tácticos en el idioma enemigo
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
      else if (this.hasMedkit && ctx.player.health < 70) hintText = 'Mantén [H] para usar el botiquín';
      else if (this.elapsed < 18) hintText = 'Clic der. apuntar · [R] recargar · [C] agacharse · [Q] dash';
    }

    ctx.ui.setPrompt(promptText);
    this._setHint(hintText);
    this._updateStoryHud();
  }

  _spawnWave(wDef, ctx) {
    const spawns = ctx.world.currentMap?.spawns?.enemies ?? [];
    for (const entry of wDef.enemies) {
      const sp = spawns[entry.spawnIndex % spawns.length] ?? { x: -20, z: 0, inX: 1, inZ: 0 };
      ctx.enemies.spawn(entry.type, sp.x, sp.z, 1, sp.inX ?? 0, sp.inZ ?? 1, null, { ground: true });
    }
    if (wDef.onStartDialogue) {
      storyDialogue.show(wDef.onStartDialogue);
    }
    if (wDef.airstrikeTarget) {
      this.airstrikes?.triggerScripted(wDef.airstrikeTarget);
    }
  }

  end(ctx, reason = 'death') {
    const victory = reason === 'victory';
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
      chapterId: this.chapter.id,
      chapterTitle: this.chapter.title,
      missionName: this.chapter.missionName,
      time: this.elapsed,
      kills: this.kills,
      totalEnemies: this.cfg.totalEnemies,
      healthLeft,
      medkitUsed: this.medkitUsed,
      accuracy,
      stars,
      score: victory ? Math.round(stars * 1000 + healthLeft * 10 + accuracy * 5) : this.kills * 100,
      wave: 1,
      bestCombo: 0,
      coins: 0,
      coinsLost: 0,
    };

    this.dispose();
    return res;
  }

  dispose() {
    this.active = false;
    storyDialogue.clear();
    this.aircraft?.dispose();
    this.aircraft = null;
    this.airstrikes?.dispose();
    this.airstrikes = null;
    if (this._windNodes) {
      try { this._windNodes.src.stop(); } catch { /* ignore */ }
      try { this._windNodes.src.disconnect(); } catch { /* ignore */ }
      try { this._windNodes.g.disconnect(); } catch { /* ignore */ }
      this._windNodes = null;
    }
    if (this._medkitMesh && this.ctx?.scene) {
      this.ctx.scene.remove(this._medkitMesh);
      this._medkitMesh.userData?._extraMat?.dispose();
    }
    this._medkitMesh = null;
    this._medkitGeo?.dispose();
    this._medkitMat?.dispose();
    this._medkitGeo = null;
    this._medkitMat = null;

    for (const d of this._ammoDrops) {
      this.ctx?.scene?.remove(d.mesh);
    }
    this._ammoDrops.length = 0;
    this._dropGeo?.dispose();
    this._dropMat?.dispose();
    this._dropGeo = null;
    this._dropMat = null;

    this._stunEl?.remove(); this._stunEl = null;
    this._hudEl?.remove(); this._hudEl = null;
    this._hintEl?.remove(); this._hintEl = null;
  }
}

export const storyMode = new StoryModeController();
