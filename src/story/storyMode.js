// =============================================================
//  Controlador de Modo Historia (src/story/storyMode.js)
//  4 Oleadas con historia:
//   1. La Casa (5 soldados AK-47)
//   2. Rescate de Miller (pausa, recogida [E], cinemática saltable, persecución y llegada)
//   3. Defensa de la Mini Base I (preparación, aliados, nido MG, ariete)
//   4. Defensa de la Mini Base II (resistir 90 s hasta el apoyo aéreo)
// =============================================================

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { CONFIG } from '../config.js';
import { getChapter } from './chapters/index.js';
import { getFaction } from './factions.js';
import { storyDialogue } from './dialogue.js';
import { StoryAircraft } from './aircraft.js';
import { StoryAirstrikes } from './airstrikes.js';
import { StoryObjectives } from './objectives.js';
import { PlayerVehicle } from '../vehicles/playerVehicle.js';
import { ChaseVehicles } from '../vehicles/chaseVehicles.js';
import { Soldier } from '../soldier.js';
import { getAudioCtx, getSfxGain, sfx } from '../audio.js';
import { createHelicopterModel, createDetailedSoldier } from './models.js';

const _rayDir = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _zeroVel = new THREE.Vector3();
const _gatePos = new THREE.Vector3();

export class StoryModeController {
  constructor() {
    this.active = false;
    this.chapter = null;
    this.cfg = null;
    this.ctx = null;

    this.stageIdx = 0;
    this.checkpoint = null;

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

    // Recursos
    this.medkits = 0;
    this.medkitsUsed = 0;
    this.medkitChannelT = 0;
    this.designatorUnlocked = false;
    this.designatorUses = 0;
    this.designatorUsed = 0;
    this.designatorCd = 0;

    // Oleada 2: Rescate y persecución
    this.subState = ''; // 'find_miller' | 'rescue_cutscene' | 'chase' | 'arrival_cutscene' | 'prep' | 'combat'
    this._millerMesh = null;
    this._millerHoldT = 0;
    this._millerFound = false;
    this._cutsceneT = 0;
    this._cutsceneEl = null;
    this._chaseAirstrikeDone = false;
    this._millerCommentT = 8.0;
    this._millerCommentIdx = 0;
    this._carStatus = 'INTACTO';

    // Oleadas 3-4: Mini Base Amiga
    this.baseHealth = 400;
    this.baseMaxHealth = 400;
    this.prepTimer = 0;
    this.airSupportTimer = -1;
    this.mountedMg = false;
    this._mgFireT = 0;
    this._allies = [];
    this._ramVehicles = null;
    this._baseCrateUsed = false;

    this._pickups = [];
    this._stageProps = [];
    this._patrols = [];
    this.hasSilencer = false;
    this.extractTimer = -1;
    this._currentCutsceneStage = null;
    this._geos = [];
    this._mats = [];
    this._texs = [];
    this._heliRig = null;
    this._stunEl = null;
    this._hudEl = null;
    this._hintEl = null;

    this.aircraft = null;
    this.airstrikes = null;
    this.objectives = null;
    this.playerVehicle = null;
    this.chaseVehicles = null;
    this._testRace = null;
    this._distantSfxT = 8.0;
    this._windNodes = null;
    this._onCutsceneKey = null;
  }

  _trackGeo(g) { this._geos.push(g); return g; }
  _trackMat(m) { this._mats.push(m); return m; }
  _trackTex(t) { this._texs.push(t); return t; }

  clearCheckpoint() {
    this.checkpoint = null;
  }

  start(ctx, chapterId = 'chapter01', options = null) {
    this.dispose();
    this.active = true;
    this.ctx = ctx;
    this.chapter = getChapter(chapterId);
    this.cfg = CONFIG.story[this.chapter.id] ?? CONFIG.story.chapter01;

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
      this.baseHealth = cp.baseHealth ?? (this.cfg.baseMaxHealth ?? 400);
      this.baseMaxHealth = this.cfg.baseMaxHealth ?? 400;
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
      this.hasSilencer = false;
      this.baseMaxHealth = this.cfg.baseMaxHealth ?? 400;
      this.baseHealth = this.baseMaxHealth;
      this._carStatus = 'INTACTO';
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
    if (options?.vehicleTest) {
      this._startVehicleTest(ctx);
      return;
    }
    const resumeChase = useCp && this.checkpoint?.subState === 'chase';
    this._enterStage(startStage, { teleport: startStage > 0 || useCp, resumeChase });
  }

  _startVehicleTest(ctx) {
    this.stunT = 0;
    this._updateStunOverlay();
    this.playerVehicle = new PlayerVehicle(ctx);
    this.playerVehicle.spawn(-34, 12, 0.2);
    this.playerVehicle.enter();
    this.chaseVehicles = new ChaseVehicles(ctx);
    this.chaseVehicles.start(['jeep', 'technical', 'buggy'], this.playerVehicle);

    const waypoints = [
      { id: 'wp1', title: 'ENTRADA DE LA ALDEA', detail: 'Atraviesa el cruce oeste', type: 'reach', target: { x: -18, y: 1.5, z: -4 }, radius: 7 },
      { id: 'wp2', title: 'PLAZA CENTRAL', detail: 'Cruza la plaza hacia el este', type: 'reach', target: { x: 12, y: 1.5, z: -4 }, radius: 7 },
      { id: 'wp3', title: 'CAMINO ESTE', detail: 'Rodea las casas y gira al sur', type: 'reach', target: { x: 46, y: 1.5, z: -48 }, radius: 10 },
      { id: 'wp4', title: 'PUENTE DEL CANAL', detail: 'Cruza el canal seco', type: 'reach', target: { x: 64, y: 1.5, z: -4 }, radius: 9 },
      { id: 'wp5', title: 'MINI BASE ALIADA (META)', detail: 'Llega a la puerta de la base', type: 'reach', target: { x: 92, y: 1.5, z: 84 }, radius: 10 },
    ];
    this._testRace = { waypoints, idx: 0 };
    this.objectives.set(waypoints[0]);
    ctx.ui.toast('CARRERA DE PRUEBA: ¡ESCAPA DE LOS 3 PERSEGUIDORES!', '#f2c14e');
    this._updateStoryHud();
  }

  _saveCheckpoint(subState = '', extra = null) {
    const w = this.ctx.weapons.current;
    this.checkpoint = {
      stageIdx: this.stageIdx,
      subState,
      chaseWpIdx: extra?.chaseWpIdx ?? 0,
      carPos: extra?.carPos ?? null,
      health: Math.max(35, Math.round(this.ctx.player.health)),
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
      baseHealth: this.baseHealth,
    };
  }

  _enterStage(idx, { teleport = false, resumeChase = false } = {}) {
    const stages = this.chapter.stages ?? [];
    const stage = stages[idx];
    if (!stage) return;

    this.stageIdx = idx;
    this.waveIdx = 0;
    this.waveSpawned = false;
    this.stageClearing = false;
    this.endingTriggered = false;
    this.mountedMg = false;
    this.airSupportTimer = -1;
    this.extractTimer = -1;
    this.prepTimer = 0;
    this.nightVision = false;
    this.designatorUnlocked = Boolean(stage.unlockDesignator);
    this.waveTimer = stage.waves?.[0]?.delay ?? 1.5;

    document.getElementById('story-nv-overlay')?.remove();
    document.getElementById('story-gear-modal')?.remove();
    this._clearStageObjects();
    this.playerVehicle?.dispose(); this.playerVehicle = null;
    this.chaseVehicles?.dispose(); this.chaseVehicles = null;
    this._ramVehicles?.dispose(); this._ramVehicles = null;
    this._clearAllies();
    this.ctx.world.storyNight = false; // las fases nocturnas lo activan en _applyNightAtmosphere

    // Restaurar luz de atardecer en fases diurnas (1-4)
    if (stage.number <= 4 && this.ctx.world.currentMap?.lighting) {
      const L = this.ctx.world.currentMap.lighting;
      if (this.ctx.world.sunLight) this.ctx.world.sunLight.intensity = L.sunIntensity;
      if (this.ctx.world.hemiLight) this.ctx.world.hemiLight.intensity = L.hemiIntensity;
    }

    this._saveCheckpoint(resumeChase ? 'chase' : '');

    if (teleport && stage.spawn && !resumeChase) {
      this.ctx.player.placeAt(stage.spawn);
    }

    if (stage.kind === 'combat') {
      this.subState = 'combat';
      if (idx === 0 && this.chapter.rules?.hasInitialMedkitOnTable && this.ctx.world.currentMap?.medkitSpawn) {
        const sp = this.ctx.world.currentMap.medkitSpawn;
        this._spawnPickup({ kind: 'medkit', x: sp.x, y: sp.y, z: sp.z });
      }
      this.objectives.set(stage.objective);
    } else if (stage.kind === 'rescue_chase') {
      if (resumeChase) {
        this._beginChase(stage);
      } else {
        this._beginFindMiller(stage);
      }
    } else if (stage.kind === 'base_defense' || stage.kind === 'base_survival') {
      this._beginBaseWave(stage);
    } else if (stage.kind === 'briefing') {
      this._beginBriefing(stage);
    } else if (stage.kind === 'stealth') {
      this._beginStealth(stage);
    } else if (stage.kind === 'aa_assault') {
      this._beginAaAssault(stage);
    } else if (stage.kind === 'extraction') {
      this._beginExtraction(stage);
    }

    if (stage.openingDialogue?.length && !resumeChase) {
      storyDialogue.playSequence(stage.openingDialogue);
    }

    this.ctx.ui.setWave(idx + 1);
    this.ctx.ui.setStatus(stage.name);
    this.ctx.ui.toast(`PUNTO DE CONTROL · ${stage.name}`, '#f2c14e');
    this._updateStunOverlay();
    this._updateStoryHud();
  }

  // =========================================================
  //  OLEADA 2: RESCATE DE MILLER Y PERSECUCIÓN
  // =========================================================
  _beginFindMiller(stage) {
    this.subState = 'find_miller';
    this._millerFound = false;
    this._millerHoldT = 0;
    this._chaseAirstrikeDone = false;

    // Modelo detallado de Miller herido sentado en el suelo + todoterreno cercano
    const mp = stage.millerPos;
    const my = this.ctx.world.rampHeightAt(mp.x, mp.z);
    const us = getFaction('us');
    const g = createDetailedSoldier(this, {
      uniformColor: us.colors.uniform,
      vestColor: us.colors.vest,
      helmetColor: us.colors.helmet,
      pose: 'wounded',
      hasRifle: false,
    });
    g.position.set(mp.x, my, mp.z);
    g.rotation.y = 0.4;
    this.ctx.scene.add(g);
    this._millerMesh = g;

    this.playerVehicle = new PlayerVehicle(this.ctx);
    this.playerVehicle.spawn(stage.carPos.x, stage.carPos.z, stage.carPos.yaw);
    this.objectives.set(stage.objectiveFindMiller);
  }

  _openCutsceneSkip(stage) {
    this._currentCutsceneStage = stage;
    if (!this._cutsceneEl) {
      const el = document.createElement('div');
      el.className = 'story-trailer-overlay';
      el.innerHTML = `<button type="button" class="st-skip" id="sc-skip">[ESPACIO / ESC] SALTAR CINEMÁTICA ▸</button>`;
      document.body.appendChild(el);
      el.querySelector('#sc-skip')?.addEventListener('click', () => this._finishCutscene(this._currentCutsceneStage));
      this._cutsceneEl = el;
    }
    this._cutsceneEl.classList.remove('hidden');
    window.removeEventListener('keydown', this._onCutsceneKey);
    this._onCutsceneKey = (e) => {
      if (e.code === 'Space' || e.code === 'Escape') {
        e.preventDefault();
        this._finishCutscene(this._currentCutsceneStage);
      }
    };
    window.addEventListener('keydown', this._onCutsceneKey);
  }

  _startCutscene(kind, stage) {
    this.subState = kind;
    this._cutsceneT = 0;
    this.ctx.weapons.root.visible = false;
    this.ctx.ui.showPrompt(null);
    this._openCutsceneSkip(stage);

    if (kind === 'rescue_cutscene') {
      storyDialogue.playSequence([
        { speaker: 'CABO MILLER', faction: 'us', text: 'Déjame, Bravo-2... os voy a retrasar...', duration: 3.2 },
        { speaker: 'BRAVO-2', faction: 'us', text: 'Ni hablar. Subimos al coche y nos vamos de aquí.', duration: 3.2 },
      ]);
    } else if (kind === 'arrival_cutscene') {
      storyDialogue.playSequence([
        { speaker: 'VIGÍA ALIADO', faction: 'us', text: '¡Abrid la puerta! ¡Viene Bravo-2 con un herido!', duration: 3.0 },
        { speaker: 'MÉDICO ALIADO', faction: 'us', text: '¡Sacadlo del coche! Nosotros nos encargamos de Miller.', duration: 3.2 },
      ]);
    }
  }

  _finishCutscene(stage) {
    if (!this.subState?.endsWith('cutscene')) return;
    window.removeEventListener('keydown', this._onCutsceneKey);
    this._onCutsceneKey = null;
    this._cutsceneEl?.classList.add('hidden');
    storyDialogue.clear();

    if (this.subState === 'rescue_cutscene') {
      if (this._millerMesh) {
        this.ctx.scene.remove(this._millerMesh);
        this._millerMesh = null;
      }
      this._beginChase(stage);
    } else if (this.subState === 'arrival_cutscene') {
      this.playerVehicle?.dispose(); this.playerVehicle = null;
      this.chaseVehicles?.dispose(); this.chaseVehicles = null;
      this._enterStage(this.stageIdx + 1, { teleport: true });
    } else if (this.subState === 'briefing_cutscene') {
      this.subState = 'briefing_prep';
      this.ctx.weapons.root.visible = true;
    } else if (this.subState === 'stealth_cutscene') {
      this.subState = 'stealth_play';
      this.ctx.weapons.root.visible = true;
    } else if (this.subState === 'aa_intro_cutscene') {
      this.subState = 'aa_combat';
      this.ctx.weapons.root.visible = true;
    } else if (this.subState === 'aa_boom_cutscene') {
      if (this.stageIdx + 1 < this.chapter.stages.length) {
        this._enterStage(this.stageIdx + 1, { teleport: true });
      } else {
        this.ctx.endRun('victory');
      }
    } else if (this.subState === 'extraction_cutscene') {
      this.ctx.endRun('victory');
    }
  }

  _beginChase(stage) {
    this.subState = 'chase';
    this._chaseAirstrikeDone = false;
    this._millerCommentT = 6.0;
    this._millerCommentIdx = 0;

    const cpWp = this.checkpoint?.subState === 'chase' ? (this.checkpoint.chaseWpIdx ?? 0) : 0;
    const cpCar = this.checkpoint?.subState === 'chase' ? this.checkpoint.carPos : null;
    this._chaseWpIdx = cpWp;

    if (!this.playerVehicle?.active) {
      this.playerVehicle = new PlayerVehicle(this.ctx);
      const sp = cpCar ?? stage.carPos;
      this.playerVehicle.spawn(sp.x, sp.z, sp.yaw ?? 0.15);
    }
    this.playerVehicle.enter();
    this.chaseVehicles = new ChaseVehicles(this.ctx);
    this.chaseVehicles.start(stage.pursuers ?? ['jeep', 'technical', 'buggy'], this.playerVehicle);
    const wps = stage.chaseWaypoints;
    this.objectives.set(wps ? wps[this._chaseWpIdx] : stage.objectiveReachBase);
    this._saveCheckpoint('chase', { chaseWpIdx: this._chaseWpIdx, carPos: cpCar ?? stage.carPos });
    this.ctx.ui.toast('¡CONDUCE HASTA LA MINI BASE ALIADA!', '#f2c14e');
  }

  // =========================================================
  //  OLEADAS 3 Y 4: DEFENSA DE LA MINI BASE
  // =========================================================
  _beginBriefing(stage) {
    this.subState = 'briefing_cutscene';
    this._cutsceneT = 0;
    this.ctx.weapons.root.visible = false;
    this._applyNightAtmosphere(0.55);
    this.objectives.set(stage.objective);

    // Mesa táctica detallada en la tienda de mando (tablero, patas, mapa desplegado y radio)
    const y0 = this.ctx.world.rampHeightAt(87, 94);
    const tblGrp = new THREE.Group();
    tblGrp.position.set(87, y0, 94.5);
    const woodMat = this._trackMat(new THREE.MeshStandardMaterial({ color: 0x5c422e, roughness: 0.85 }));
    const mapMat = this._trackMat(new THREE.MeshStandardMaterial({ color: 0xd9cfa8, roughness: 0.92 }));
    const radioMat = this._trackMat(new THREE.MeshStandardMaterial({ color: 0x2a2f28, roughness: 0.6, metalness: 0.4 }));
    const top = new THREE.Mesh(this._trackGeo(new RoundedBoxGeometry(1.65, 0.08, 1.15, 1, 0.02)), woodMat);
    top.position.y = 0.78;
    tblGrp.add(top);
    const legGeo = this._trackGeo(new THREE.BoxGeometry(0.09, 0.76, 0.09));
    for (const [lx, lz] of [[-0.72, -0.48], [0.72, -0.48], [-0.72, 0.48], [0.72, 0.48]]) {
      const leg = new THREE.Mesh(legGeo, woodMat);
      leg.position.set(lx, 0.38, lz);
      tblGrp.add(leg);
    }
    const mapSheet = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(1.05, 0.015, 0.75)), mapMat);
    mapSheet.position.set(-0.1, 0.825, 0);
    mapSheet.rotation.y = 0.08;
    const radio = new THREE.Mesh(this._trackGeo(new RoundedBoxGeometry(0.28, 0.22, 0.18, 1, 0.02)), radioMat);
    radio.position.set(0.55, 0.93, -0.25);
    tblGrp.add(mapSheet, radio);
    this.ctx.scene.add(tblGrp);
    this._stageProps.push(tblGrp);

    const us = getFaction('us');
    const cfg = { ...CONFIG.enemies.types.story_soldier, uniform: us.colors.uniform, vest: us.colors.vest, helmet: us.colors.helmet };
    for (const ad of stage.alliesDialogue ?? []) {
      const s = new Soldier('story_ally', cfg);
      s.root.position.set(ad.x, this.ctx.world.rampHeightAt(ad.x, ad.z), ad.z);
      s.root.rotation.y = Math.atan2(87 - ad.x, 94.5 - ad.z);
      this.ctx.scene.add(s.root);
      this._allies.push({ soldier: s, hp: 200, fireT: 99, alive: true, talk: ad });
    }

    this._openCutsceneSkip(stage);
    storyDialogue.playSequence(stage.briefingDialogue ?? []);
  }

  _applyNightAtmosphere(factor = 0.55) {
    const w = this.ctx.world;
    w.storyNight = true; // cielo, niebla y luz de luna (story/steppeLook.js)
    if (w.sunLight) w.sunLight.intensity = 0.75 * factor;
    if (w.hemiLight) w.hemiLight.intensity = 0.85;
  }

  _openGearBox(ctx) {
    if (document.getElementById('story-gear-modal')) return;
    ctx.input.exitLock();
    const box = document.createElement('div');
    box.id = 'story-gear-modal';
    box.className = 'modal-backdrop';
    box.innerHTML = `
      <div class="modal-box panel-box">
        <div class="screen-kicker">ARSENAL DE BASE</div>
        <h3 class="modal-title">EQUIPO PARA LA INFILTRACIÓN</h3>
        <div class="screen-actions" style="flex-direction:column;gap:8px;margin:12px 0">
          <button id="sg-silencer" class="m-btn primary">EQUIPAR SILENCIADOR (SIGILO)</button>
          <button id="sg-ammo" class="m-btn ghost">+45 MUNICIÓN EXTRA</button>
          <button id="sg-grenades" class="m-btn ghost">+2 GRANADAS DE MANO</button>
        </div>
        <button id="sg-close" class="m-btn ghost">CERRAR</button>
      </div>`;
    document.body.appendChild(box);
    const close = () => { box.remove(); ctx.input.requestLock(); };
    box.querySelector('#sg-silencer')?.addEventListener('click', () => {
      this.hasSilencer = true;
      ctx.ui.toast('SILENCIADOR EQUIPADO', '#7dff6a');
      close();
    });
    box.querySelector('#sg-ammo')?.addEventListener('click', () => {
      ctx.weapons.addAmmo(ctx.weapons.current?.def?.ammo ?? 'rifle', 45);
      ctx.weapons.onChange?.();
      ctx.ui.toast('+45 MUNICIÓN', '#f2c14e');
      close();
    });
    box.querySelector('#sg-grenades')?.addEventListener('click', () => {
      ctx.weapons.give('launcher');
      ctx.weapons.addAmmo('explosive', 4);
      ctx.weapons.onChange?.();
      ctx.ui.toast('LANZAGRANADAS +4 GRANADAS', '#f2c14e');
      close();
    });
    box.querySelector('#sg-close')?.addEventListener('click', close);
  }

  _beginStealth(stage) {
    this.subState = 'stealth_cutscene';
    this._cutsceneT = 0;
    this.alarmTriggered = false;
    this.antennaSabotaged = false;
    this.nightVision = false;
    this.ctx.weapons.root.visible = false;
    this._applyNightAtmosphere(0.45);
    this.objectives.set(stage.objective);

    // Patrullas nocturnas con rutas A <-> B y cono de linterna
    this._patrols = [];
    for (const p of stage.patrols ?? []) {
      const e = this.ctx.enemies.spawn(p.type, p.a.x, p.a.z, 1, 0, -1, null, { ground: true });
      const cone = new THREE.Mesh(
        this._trackGeo(new THREE.ConeGeometry(1.8, 7.5, 10, 1, true).rotateX(-Math.PI / 2).translate(0, 1.3, 4.2)),
        this._trackMat(new THREE.MeshBasicMaterial({ color: 0xffe89a, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false }))
      );
      e.root.add(cone);
      this._patrols.push({ enemy: e, a: p.a, b: p.b, toB: true, cone });
    }

    this._openCutsceneSkip(stage);
  }

  _updateStealth(dt, ctx, stage, promptText) {
    if (this.subState === 'stealth_cutscene') {
      this._cutsceneT += dt;
      const cam = ctx.player.camera;
      cam.position.set(stage.spawn.x + 3, 2.6, stage.spawn.z + 5);
      cam.lookAt(stage.spawn.x, 1.2, stage.spawn.z - 8);
      if (this._cutsceneT >= 4.0) this._finishCutscene(stage);
      return null;
    }

    // Visión nocturna opcional [N]
    if (ctx.input.consumePress('KeyN')) {
      this.nightVision = !this.nightVision;
      let nv = document.getElementById('story-nv-overlay');
      if (!nv) {
        nv = document.createElement('div');
        nv.id = 'story-nv-overlay';
        nv.className = 'story-nv-overlay hidden';
        document.body.appendChild(nv);
      }
      nv.classList.toggle('hidden', !this.nightVision);
      sfx.uiClick();
    }

    const pPos = ctx.player.position;
    // Patrullas + eliminación silenciosa [E] por la espalda
    for (const pt of this._patrols ?? []) {
      const e = pt.enemy;
      if (!e.alive) { pt.cone.visible = false; continue; }
      const d = Math.hypot(pPos.x - e.position.x, pPos.z - e.position.z);
      if (d <= 2.4) {
        promptText = '[E] ELIMINACIÓN SILENCIOSA (CUCHILLO)';
        if (ctx.input.consumePress('KeyE')) {
          ctx.enemies.damage(e, 999);
          pt.cone.visible = false;
          ctx.ui.toast('BAJA SILENCIOSA', '#7dff6a');
          continue;
        }
      }
      // Patrullar entre A y B si no hay alarma
      if (!this.alarmTriggered && !e.hasLOS) {
        const dest = pt.toB ? pt.b : pt.a;
        const pdx = dest.x - e.position.x, pdz = dest.z - e.position.z;
        const pd = Math.hypot(pdx, pdz);
        if (pd < 1.2) pt.toB = !pt.toB;
        else {
          ctx.world.moveCircle(e.position, (pdx / pd) * 1.8 * dt, (pdz / pd) * 1.8 * dt, e.radius, e.position.y, e.height);
          e.yaw = Math.atan2(pdx, pdz);
          e.root.rotation.y = e.yaw;
        }
      }
      if (!this.alarmTriggered && (e.hasLOS && d < 14)) {
        this.alarmTriggered = true;
        storyDialogue.show({ speaker: 'CENTINELA', faction: 'enemy', text: '¡Intruso! ¡Alarma, refuerzos en camino!', duration: 4.0 });
        ctx.ui.toast('¡ALARMA ACTIVADA! LLEGAN REFUERZOS', '#ff5544');
        for (const r of stage.reinforcements ?? []) {
          ctx.enemies.spawn(r.type, r.x, r.z, 1, 0, 1, null, { ground: true });
        }
      }
    }

    // Objetivo secundario: sabotear antena [E]
    if (!this.antennaSabotaged && stage.antennaPos) {
      const da = Math.hypot(pPos.x - stage.antennaPos.x, pPos.z - stage.antennaPos.z);
      if (da <= 3.5) {
        promptText = '[E] SABOTEAR ANTENA DE COMUNICACIONES';
        if (ctx.input.consumePress('KeyE')) {
          this.antennaSabotaged = true;
          ctx.ui.toast('ANTENA SABOTEADA · LUZ DEL CAMPAMENTO CORTADA', '#7dff6a');
          storyDialogue.show({ speaker: 'CAPITÁN (RADIO)', faction: 'us', radio: true, text: 'Buen trabajo. Sin su antena no podrán coordinar refuerzos.', duration: 4.2 });
        }
      }
    }

    if (this.objectives.isReached(pPos)) {
      document.getElementById('story-nv-overlay')?.remove();
      if (this.stageIdx + 1 < this.chapter.stages.length) {
        this._enterStage(this.stageIdx + 1, { teleport: true });
      } else {
        ctx.endRun('victory');
      }
    }
    return promptText;
  }

  _beginAaAssault(stage) {
    this.subState = 'aa_intro_cutscene';
    this._cutsceneT = 0;
    this._aaPlanted = false;
    this.designatorUnlocked = true;
    this.designatorUses = Math.max(2, this.designatorUses);
    this.ctx.weapons.root.visible = false;
    this._applyNightAtmosphere(0.65);
    this.objectives.set(stage.objective);

    for (const e of stage.enemies ?? []) {
      this.ctx.enemies.spawn(e.type, e.x, e.z, 1, 0, 1, null, { ground: true });
    }
    if (stage.miniboss) {
      const mb = stage.miniboss;
      this.ctx.enemies.spawn(mb.type, mb.x, mb.z, 2, -0.5, 0.8, { healthMul: 0.75 }, { ground: true });
      if (mb.vehicle) this._spawnRamVehicle(mb.vehicle);
    }

    this._openCutsceneSkip(stage);
  }

  _updateAaAssault(dt, ctx, stage, promptText) {
    if (this.subState === 'aa_intro_cutscene') {
      this._cutsceneT += dt;
      const cam = ctx.player.camera;
      cam.position.set(40, 6.5, -38);
      cam.lookAt(stage.aaPos.x, 1.5, stage.aaPos.z);
      if (this._cutsceneT >= 5.0) this._finishCutscene(stage);
      return null;
    }
    if (this.subState === 'aa_boom_cutscene') {
      this._cutsceneT += dt;
      const cam = ctx.player.camera;
      cam.position.set(stage.aaPos.x - 16, 4.5, stage.aaPos.z + 14);
      cam.lookAt(stage.aaPos.x, 2.0, stage.aaPos.z);
      if (this._cutsceneT >= 4.2) this._finishCutscene(stage);
      return null;
    }

    // Designador aéreo [T]
    if (ctx.input.consumePress(this.cfg.designatorKey ?? 'KeyT') && this.designatorUses > 0 && this.designatorCd <= 0) {
      ctx.player.camera.getWorldDirection(_rayDir);
      const orig = ctx.player.camera.position;
      if (_rayDir.y < -0.04) {
        const dist = Math.min(75, Math.max(6, -orig.y / _rayDir.y));
        this.designatorUses--;
        this.designatorUsed++;
        this.designatorCd = this.cfg.designatorCooldown ?? 14;
        this.airstrikes?.triggerScripted({ x: orig.x + _rayDir.x * dist, z: orig.z + _rayDir.z * dist, heading: ctx.player.yaw, label: 'PUESTO AA' });
      }
    }
    if (this.designatorCd > 0) this.designatorCd = Math.max(0, this.designatorCd - dt);

    if (this._ramVehicles?.active) {
      this._ramVehicles.update(dt, { active: true, pos: ctx.player.position, yaw: 0, vel: _zeroVel, speed: 0, damage: (d) => ctx.player.takeDamage(d) });
    }

    const aliveCount = ctx.enemies.list.filter((e) => e.alive).length;
    const vehCount = this._ramVehicles?.list?.length ?? 0;
    if (aliveCount === 0 && vehCount === 0 && !this._aaPlanted) {
      this.objectives.set(stage.objectivePlant);
      const d = Math.hypot(ctx.player.position.x - stage.aaPos.x, ctx.player.position.z - stage.aaPos.z);
      if (d <= 4.5) {
        promptText = '[E] COLOCAR EXPLOSIVOS EN EL CAÑÓN AA';
        if (ctx.input.consumePress('KeyE')) {
          this._aaPlanted = true;
          this.ctx.effects.explosion(new THREE.Vector3(stage.aaPos.x, 1.5, stage.aaPos.z), 10, true);
          sfx.explosion(true);
          this._startCutscene('aa_boom_cutscene', stage);
          storyDialogue.show({ speaker: 'BRAVO-2 (RADIO)', faction: 'us', radio: true, text: '¡Cañón antiaéreo destruido! ¡Pedid la extracción!', duration: 4.0 });
        }
      }
    }
    return promptText;
  }

  _beginExtraction(stage) {
    this.subState = 'extraction_defend';
    this.extractTimer = this.cfg.extractionWait ?? 120;
    this._mortarTimer = 8.0;
    this._heliMesh = null;
    this._heliRig = null;
    this.ctx.weapons.root.visible = true;
    this.objectives.set(stage.objective);

    // Miller y aliados cubriendo la plaza
    const us = getFaction('us');
    const cfg = { ...CONFIG.enemies.types.story_soldier, uniform: us.colors.uniform, vest: us.colors.vest, helmet: us.colors.helmet };
    for (const [ax, az] of [[-4, -6], [4, -2]]) {
      const s = new Soldier('story_ally', cfg);
      s.root.position.set(ax, this.ctx.world.rampHeightAt(ax, az), az);
      this.ctx.scene.add(s.root);
      this._allies.push({ soldier: s, hp: 200, fireT: 0.8, alive: true });
    }
  }

  _updateExtraction(dt, ctx, stage) {
    if (this.subState === 'extraction_cutscene') {
      this._cutsceneT += dt;
      if (this._heliMesh) {
        this._heliMesh.position.y = Math.max(1.5, 24 - this._cutsceneT * 3.4);
        if (this._heliRig) {
          this._heliRig.mainRotor.rotation.y += dt * 26;
          this._heliRig.tailRotor.rotation.x += dt * 36;
          if (this._heliRig.strobeLight) this._heliRig.strobeLight.visible = (this._cutsceneT % 0.9) < 0.16;
        }
      }
      const cam = ctx.player.camera;
      cam.position.set(stage.lzPos.x - 14 - this._cutsceneT * 1.4, 4.5 + this._cutsceneT * 0.8, stage.lzPos.z + 14);
      cam.lookAt(stage.lzPos.x, 1.8, stage.lzPos.z);
      if (this._cutsceneT >= 9.0) this._finishCutscene(stage);
      return;
    }

    // Oleadas de extracción
    const waves = stage.waves ?? [];
    if (this.waveIdx < waves.length) {
      const wDef = waves[this.waveIdx];
      if (!this.waveSpawned) {
        this.waveTimer -= dt;
        if (this.waveTimer <= 0) {
          this._spawnWave(wDef, ctx);
          this.waveSpawned = true;
        }
      } else if (this.waveIdx + 1 < waves.length) {
        this.waveIdx++;
        this.waveSpawned = false;
        this.waveTimer = waves[this.waveIdx].delay ?? 30;
      }
    }

    // Mortero enemigo que marca zonas en el suelo cerca del jugador
    this._mortarTimer -= dt;
    if (this._mortarTimer <= 0) {
      this._mortarTimer = 9 + Math.random() * 5;
      const px = ctx.player.position.x + (Math.random() - 0.5) * 8;
      const pz = ctx.player.position.z + (Math.random() - 0.5) * 8;
      this.airstrikes?.triggerScripted({ x: px, z: pz, heading: 0, label: 'MORTERO ENEMIGO' });
    }

    // Aliados cubren la plaza
    for (const a of this._allies) {
      if (!a.alive) continue;
      a.soldier.animate(dt, 0, false);
      a.fireT -= dt;
      if (a.fireT <= 0) {
        a.fireT = 1.3;
        const target = ctx.enemies.list.find((e) => e.alive);
        if (target) {
          a.soldier.root.rotation.y = Math.atan2(target.position.x - a.soldier.root.position.x, target.position.z - a.soldier.root.position.z);
          a.soldier.fire();
          ctx.enemies.damage(target, 20);
        }
      }
    }

    this.extractTimer = Math.max(0, this.extractTimer - dt);
    if (this.extractTimer <= 0) {
      // Crear helicóptero táctico de extracción detallado y lanzar cinemática final
      const rig = createHelicopterModel(this, { mode: 'extraction', crew: true });
      this._heliRig = rig;
      const hg = rig.root;
      hg.position.set(stage.lzPos.x, 24, stage.lzPos.z);
      hg.rotation.y = 0.65;
      ctx.scene.add(hg);
      this._heliMesh = hg;
      this._stageProps.push(hg);

      this._startCutscene('extraction_cutscene', stage);
      if (stage.epilogueDialogue?.length) {
        storyDialogue.playSequence(stage.epilogueDialogue);
      }
    }
  }

  _beginBaseWave(stage) {
    this.subState = stage.hasPrep ? 'prep' : 'combat';
    this.prepTimer = stage.hasPrep ? (this.cfg.prepTime ?? 16) : 0;
    this.airSupportTimer = stage.airSupportWait ?? -1;
    this._baseCrateUsed = false;
    this.ctx.weapons.root.visible = true;

    // Aliados defensores dentro de la base
    const mb = this.ctx.world.miniBase;
    if (mb) {
      const us = getFaction('us');
      const allyCfg = {
        ...CONFIG.enemies.types.story_soldier,
        uniform: us.colors.uniform, vest: us.colors.vest, helmet: us.colors.helmet,
        gear: { pads: true },
      };
      for (const ap of mb.allyPositions) {
        const s = new Soldier('story_ally', allyCfg);
        const y = this.ctx.world.rampHeightAt(ap.x, ap.z);
        s.root.position.set(ap.x, y, ap.z);
        s.root.rotation.y = Math.PI;
        this.ctx.scene.add(s.root);
        this._allies.push({ soldier: s, hp: 140, fireT: 0.6, alive: true });
      }
    }

    this.objectives.set(stage.objective);
    if (!stage.hasPrep && stage.ramVehicle) {
      this._spawnRamVehicle(stage.ramVehicle);
    }
  }

  _spawnRamVehicle(rv) {
    this._ramVehicles?.dispose();
    this._ramVehicles = new ChaseVehicles(this.ctx);
    this._ramVehicles.active = true;
    this._ramVehicles.spawnOne(rv.kind, rv.x, rv.z, rv.yaw);
  }

  _clearAllies() {
    for (const a of this._allies) {
      this.ctx?.scene?.remove(a.soldier.root);
    }
    this._allies.length = 0;
  }

  _clearStageObjects() {
    if (this._millerMesh) {
      this.ctx?.scene?.remove(this._millerMesh);
      this._millerMesh = null;
    }
    for (const p of this._pickups) this.ctx?.scene?.remove(p.mesh);
    this._pickups.length = 0;
    for (const sp of this._stageProps) this.ctx?.scene?.remove(sp);
    this._stageProps.length = 0;
    this._heliMesh = null;
    this._heliRig = null;
    for (const pt of this._patrols) {
      if (pt.cone && pt.enemy?.root) pt.enemy.root.remove(pt.cone);
    }
    this._patrols.length = 0;
  }

  _spawnPickup(p) {
    if (!this.ctx?.scene) return;
    const baseH = this.ctx.world?.rampHeightAt(p.x, p.z) ?? 0;
    if (p.kind === 'medkit') {
      const mesh = new THREE.Group();
      const geo = this._trackGeo(new RoundedBoxGeometry(0.44, 0.18, 0.32, 2, 0.03));
      const mat = this._trackMat(new THREE.MeshStandardMaterial({
        color: 0xeaeaea, emissive: new THREE.Color(0x22aa44), emissiveIntensity: 0.35, roughness: 0.45,
      }));
      const box = new THREE.Mesh(geo, mat);
      const handleMat = this._trackMat(new THREE.MeshStandardMaterial({ color: 0x33373b, roughness: 0.7 }));
      const handle = new THREE.Mesh(this._trackGeo(new RoundedBoxGeometry(0.16, 0.04, 0.05, 1, 0.01)), handleMat);
      handle.position.set(0, 0.04, 0.17);
      const cm = this._trackMat(new THREE.MeshBasicMaterial({ color: 0xd82020 }));
      const c1 = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(0.18, 0.025, 0.06)), cm);
      c1.position.y = 0.095;
      const c2 = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(0.06, 0.025, 0.18)), cm);
      c2.position.y = 0.095;
      mesh.add(box, handle, c1, c2);
      mesh.position.set(p.x, (p.y ?? baseH + 0.2) + 0.09, p.z);
      this.ctx.scene.add(mesh);
      this._pickups.push({ kind: 'medkit', mesh, auto: false });
    } else {
      const mesh = new THREE.Group();
      const geo = this._trackGeo(new RoundedBoxGeometry(0.38, 0.21, 0.25, 2, 0.025));
      const mat = this._trackMat(new THREE.MeshStandardMaterial({
        color: 0x4b5c34, emissive: new THREE.Color(0xd4a438), emissiveIntensity: 0.32, roughness: 0.62, metalness: 0.25,
      }));
      const box = new THREE.Mesh(geo, mat);
      const strapMat = this._trackMat(new THREE.MeshStandardMaterial({ color: 0x262922, roughness: 0.5, metalness: 0.6 }));
      const strap = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(0.39, 0.04, 0.26)), strapMat);
      strap.position.y = 0.07;
      const latch = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(0.08, 0.07, 0.03)), strapMat);
      latch.position.set(0, 0.04, 0.13);
      mesh.add(box, strap, latch);
      mesh.position.set(p.x, p.y ?? (baseH + 0.14), p.z);
      this.ctx.scene.add(mesh);
      this._pickups.push({ kind: 'ammo', amount: p.amount ?? 16, mesh, auto: true });
    }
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

    let extra = '';
    if (stage?.kind === 'base_defense' || stage?.kind === 'base_survival') {
      const pct = Math.max(0, Math.round((this.baseHealth / this.baseMaxHealth) * 100));
      extra += ` | <span class="${pct < 35 ? 'sh-none' : 'sh-ready'}">BASE: ${pct}%</span>`;
      if (this.subState === 'prep') extra += ` | <span class="sh-using">PREP: ${Math.ceil(this.prepTimer)}s</span>`;
      if (this.airSupportTimer > 0) extra += ` | <span class="sh-using">APOYO AÉREO: ${Math.ceil(this.airSupportTimer)}s</span>`;
    } else if (stage?.kind === 'extraction' && this.extractTimer > 0) {
      extra += ` | <span class="sh-using">EXTRACCIÓN: ${Math.ceil(this.extractTimer)}s</span>`;
    }

    this._hudEl.innerHTML = `
      <div class="sh-title">${stage?.name ?? this.chapter.subtitle}</div>
      ${obj ? `<div class="sh-obj">▸ ${obj.title}</div>` : ''}
      <div class="sh-row">${medText}${extra}</div>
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
    this.objectives?.update(dt, ctx.player.position);

    // Atajo de depuración 1-4 para saltar a cualquier oleada
    if (CONFIG.debug.enabled) {
      for (let i = 0; i < (this.chapter.stages?.length ?? 0); i++) {
        if (ctx.input.consumePress(`Digit${i + 1}`)) {
          ctx.enemies.clear();
          this._enterStage(i, { teleport: true });
          return;
        }
      }
    }

    this._distantSfxT -= dt;
    if (this._distantSfxT <= 0) {
      this._distantSfxT = 7 + Math.random() * 11;
      this._playDistantGunshot();
    }

    if (this.stunT > 0) {
      this.stunT = Math.max(0, this.stunT - dt);
      this._updateStunOverlay();
    }
    if (ctx.world.sunLight) {
      const minDusk = CONFIG.story.steppe?.minDusk ?? 0.72;
      const dusk = Math.max(minDusk, 1.0 - (this.stageIdx * 0.08 + this.elapsed / 520));
      // De noche, luz de luna más tenue pero sin oscurecer la fase (CONFIG.story.look.nightLight)
      const night = ctx.world.storyLook?.night ?? 0;
      const nightLight = CONFIG.story.look?.nightLight ?? 0.62;
      ctx.world.sunLight.intensity = (ctx.world.currentMap?.lighting?.sunIntensity ?? 2.2) * dusk * (1 - night * (1 - nightLight));
    }

    // Carrera de prueba F6
    if (this._testRace) {
      this.playerVehicle?.update(dt);
      this.chaseVehicles?.update(dt, this.playerVehicle);
      if (this.objectives.isReached(ctx.player.position)) {
        this._testRace.idx++;
        if (this._testRace.idx >= this._testRace.waypoints.length) {
          this._testRace = null;
          ctx.ui.toast('¡CARRERA DE PRUEBA COMPLETADA!', '#7dff6a');
          ctx.endRun('victory');
          return;
        }
        this.objectives.set(this._testRace.waypoints[this._testRace.idx]);
      }
      this._updateStoryHud();
      return;
    }

    const stage = this.chapter.stages?.[this.stageIdx];
    const pPos = ctx.player.position;
    let promptText = null;
    let hintText = null;

    // --- Pickups y Botiquín [H] ---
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
          if (ctx.input.consumePress('KeyE')) {
            ctx.scene.remove(pk.mesh);
            this._pickups.splice(i, 1);
            this.medkits++;
            ctx.ui.toast('+1 BOTIQUÍN ([H] PARA USAR)', '#6fe388');
          }
        }
      }
    }

    if (this.medkits > 0 && !this.playerVehicle?.occupied) {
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

    // --- Puertas de La casa ---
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
              ctx.enemies.nav?.build();
            } else {
              door.hp -= 35 * dt;
              if (door.hp <= 0) {
                door.setState('broken');
                ctx.enemies.nav?.build();
              }
            }
            break;
          }
        }
      }
    }
    if (!promptText && nearDoor && !this.playerVehicle?.occupied) {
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

    // =========================================================
    //  LÓGICA POR TIPO DE OLEADA
    // =========================================================
    if (stage?.kind === 'combat') {
      this._updateCombatWave(dt, ctx, stage);
    } else if (stage?.kind === 'rescue_chase') {
      promptText = this._updateRescueChase(dt, ctx, stage, promptText);
    } else if (stage?.kind === 'base_defense' || stage?.kind === 'base_survival') {
      promptText = this._updateBaseDefense(dt, ctx, stage, promptText);
    } else if (stage?.kind === 'briefing') {
      promptText = this._updateBriefing(dt, ctx, stage, promptText);
    } else if (stage?.kind === 'stealth') {
      promptText = this._updateStealth(dt, ctx, stage, promptText);
    } else if (stage?.kind === 'aa_assault') {
      promptText = this._updateAaAssault(dt, ctx, stage, promptText);
    } else if (stage?.kind === 'extraction') {
      this._updateExtraction(dt, ctx, stage);
    }

    // Gritos tácticos enemigos
    const aliveCount = ctx.enemies.list.filter((e) => e.alive).length;
    if (aliveCount > 0 && this.subState !== 'chase') {
      this.shoutTimer -= dt;
      if (this.shoutTimer <= 0) {
        const [minS, maxS] = this.cfg.shoutInterval;
        this.shoutTimer = minS + Math.random() * (maxS - minS);
        const ef = getFaction(this.chapter.enemyFaction || 'enemy');
        if (ef.shouts?.length && !storyDialogue.current) {
          storyDialogue.show({ speaker: ef.name.toUpperCase(), faction: ef.id, text: ef.shouts[Math.floor(Math.random() * ef.shouts.length)], duration: 3.4 });
        }
      }
    }

    if (!this.playerVehicle?.occupied) ctx.ui.showPrompt(promptText, false);
    this._setHint(hintText);
    this._updateStoryHud();
  }

  _updateCombatWave(dt, ctx, stage) {
    const aliveCount = ctx.enemies.list.filter((e) => e.alive).length;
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
        if (this.waveIdx < waves.length) this.waveTimer = waves[this.waveIdx].delay ?? 3.5;
      }
    } else if (aliveCount === 0 && !this.stageClearing) {
      this.stageClearing = true;
      const nextIdx = this.stageIdx + 1;
      if (stage.completionDialogue?.length) {
        storyDialogue.playSequence(stage.completionDialogue, () => this._enterStage(nextIdx));
      } else {
        this._enterStage(nextIdx);
      }
    }
  }

  _updateRescueChase(dt, ctx, stage, promptText) {
    const pPos = ctx.player.position;
    if (this.subState === 'find_miller') {
      const mp = stage.millerPos;
      const d = Math.hypot(pPos.x - mp.x, pPos.z - mp.z);
      if (d <= 4.5 && !this._millerFound) {
        this._millerFound = true;
        storyDialogue.show({ speaker: 'BRAVO-2 (RADIO)', faction: 'us', radio: true, text: 'Está vivo, pero no puede andar. Lo subo al todoterreno.', duration: 3.8 });
      }
      if (d <= 3.0) {
        promptText = '[E] MANTENER PARA RECOGER A MILLER';
        if (ctx.input.isDown('KeyE')) {
          this._millerHoldT += dt;
          if (this._millerHoldT >= 0.9) this._startCutscene('rescue_cutscene', stage);
        } else {
          this._millerHoldT = 0;
        }
      }
    } else if (this.subState === 'rescue_cutscene') {
      this._cutsceneT += dt;
      const cam = ctx.player.camera;
      const k = Math.min(1, this._cutsceneT / 6.2);
      _v1.set(stage.millerPos.x, 2.2, stage.millerPos.z + 3.5);
      _v2.set(stage.carPos.x - 4.0, 2.5, stage.carPos.z + 4.5);
      cam.position.lerpVectors(_v1, _v2, k);
      cam.lookAt(stage.carPos.x, 1.2, stage.carPos.z);
      if (this._cutsceneT >= 6.4) this._finishCutscene(stage);
    } else if (this.subState === 'chase') {
      this.playerVehicle?.update(dt);
      this.chaseVehicles?.update(dt, this.playerVehicle);
      if (this.playerVehicle) {
        const hp = this.playerVehicle.health;
        this._carStatus = hp <= 0 ? 'DESTRUIDO' : hp < this.playerVehicle.maxHealth * 0.55 ? 'DAÑADO' : 'INTACTO';
      }

      // Comentarios de Miller y apoyo aéreo en la aldea
      this._millerCommentT -= dt;
      if (this._millerCommentT <= 0 && stage.millerComments?.length) {
        this._millerCommentT = 11;
        const line = stage.millerComments[this._millerCommentIdx % stage.millerComments.length];
        this._millerCommentIdx++;
        storyDialogue.show(line);
      }
      if (!this._chaseAirstrikeDone && pPos.x > (stage.airstrikeTriggerX ?? -2)) {
        this._chaseAirstrikeDone = true;
        this.airstrikes?.triggerScripted('chase_road');
      }
      if (this.objectives.isReached(pPos)) {
        const wps = stage.chaseWaypoints;
        if (wps && this._chaseWpIdx + 1 < wps.length) {
          this._chaseWpIdx++;
          const nextWp = wps[this._chaseWpIdx];
          this.objectives.set(nextWp);
          if (wps[this._chaseWpIdx - 1]?.checkpoint) {
            this._saveCheckpoint('chase', {
              chaseWpIdx: this._chaseWpIdx,
              carPos: { x: pPos.x, z: pPos.z, yaw: this.playerVehicle?.yaw ?? 0 },
            });
            ctx.ui.toast(`CHECKPOINT · ${nextWp.title}`, '#7dff6a');
          }
        } else {
          this._startCutscene('arrival_cutscene', stage);
        }
      }
    } else if (this.subState === 'arrival_cutscene') {
      this._cutsceneT += dt;
      const cam = ctx.player.camera;
      cam.position.set(stage.baseGatePos.x - 6, 3.2, stage.baseGatePos.z - 8);
      cam.lookAt(stage.baseGatePos.x, 1.2, stage.baseGatePos.z + 2);
      if (this._cutsceneT >= 5.5) this._finishCutscene(stage);
    }
    return promptText;
  }

  _updateBriefing(dt, ctx, stage, promptText) {
    if (this.subState === 'briefing_cutscene') {
      this._cutsceneT += dt;
      const cam = ctx.player.camera;
      cam.position.set(84 + Math.sin(this._cutsceneT * 0.35) * 1.5, 2.2, 96.8);
      cam.lookAt(87, 1.1, 94.5);
      if (this._cutsceneT >= 13.5) this._finishCutscene(stage);
      return null;
    }
    const pPos = ctx.player.position;
    const mb = ctx.world.miniBase;
    if (mb && Math.hypot(pPos.x - mb.ammoDepot.x, pPos.z - mb.ammoDepot.z) <= 2.6) {
      promptText = '[E] ABRIR CAJA DE EQUIPO';
      if (ctx.input.consumePress('KeyE')) this._openGearBox(ctx);
    } else {
      for (const a of this._allies) {
        if (!a.talk) continue;
        if (Math.hypot(pPos.x - a.soldier.root.position.x, pPos.z - a.soldier.root.position.z) <= 2.5) {
          promptText = `[E] HABLAR CON ${a.talk.name}`;
          if (ctx.input.consumePress('KeyE')) {
            storyDialogue.show({ speaker: a.talk.name, faction: 'us', text: a.talk.text, duration: 5.0 });
          }
          break;
        }
      }
    }
    if (this.objectives.isReached(pPos)) {
      if (this.stageIdx + 1 < this.chapter.stages.length) {
        this._enterStage(this.stageIdx + 1, { teleport: true });
      } else {
        ctx.endRun('victory');
      }
    }
    return promptText;
  }

  _updateBaseDefense(dt, ctx, stage, promptText) {
    const pPos = ctx.player.position;
    const mb = this.ctx.world.miniBase;

    // Interacciones en la mini base (munición, botiquín, puerta, nido MG)
    if (mb) {
      if (Math.hypot(pPos.x - mb.ammoDepot.x, pPos.z - mb.ammoDepot.z) <= 2.4) {
        promptText = '[E] REPONER MUNICIÓN';
        if (ctx.input.consumePress('KeyE')) {
          ctx.weapons.addAmmo(ctx.weapons.current?.def?.ammo ?? 'rifle', 45);
          ctx.weapons.onChange?.();
          ctx.ui.toast('+45 MUNICIÓN', '#f2c14e');
        }
      } else if (!this._baseCrateUsed && Math.hypot(pPos.x - mb.medkitCrate.x, pPos.z - mb.medkitCrate.z) <= 2.4) {
        promptText = '[E] COGER BOTIQUÍN DE LA BASE';
        if (ctx.input.consumePress('KeyE')) {
          this._baseCrateUsed = true;
          this.medkits++;
          ctx.ui.toast('+1 BOTIQUÍN ([H] PARA USAR)', '#6fe388');
        }
      } else if (Math.hypot(pPos.x - mb.gate.x, pPos.z - mb.gate.z) <= 3.2) {
        promptText = mb.gateClosed ? '[E] ABRIR PUERTA DE LA BASE' : '[E] CERRAR BARRICADA DE LA BASE';
        if (ctx.input.consumePress('KeyE')) {
          mb.setGate(!mb.gateClosed);
          ctx.enemies.nav?.build();
        }
      } else if (Math.hypot(pPos.x - mb.mgNest.x, pPos.z - mb.mgNest.z) <= 2.4) {
        promptText = this.mountedMg ? '[E] SOLTAR NIDO MG' : '[E] USAR NIDO DE AMETRALLADORA';
        if (ctx.input.consumePress('KeyE')) {
          this.mountedMg = !this.mountedMg;
          ctx.weapons.root.visible = !this.mountedMg;
        }
      }
    }

    // Disparo del nido MG fijo
    if (this.mountedMg && mb) {
      this._mgFireT = Math.max(0, this._mgFireT - dt);
      if (ctx.input.isDown('Mouse0') && this._mgFireT <= 0) {
        this._mgFireT = this.cfg.mgFireInterval ?? 0.11;
        sfx.shot('lmg');
        ctx.player.camera.getWorldDirection(_rayDir);
        const orig = ctx.player.camera.position;
        let bestE = null;
        let bestD = 95;
        for (const e of ctx.enemies.list) {
          if (!e.alive) continue;
          _v1.set(e.position.x - orig.x, (e.position.y + 1.0) - orig.y, e.position.z - orig.z);
          const proj = _v1.dot(_rayDir);
          if (proj < 0 || proj > bestD) continue;
          const perp = Math.hypot(_v1.x - _rayDir.x * proj, _v1.y - _rayDir.y * proj, _v1.z - _rayDir.z * proj);
          if (perp < 0.95) { bestD = proj; bestE = e; }
        }
        if (bestE) {
          ctx.enemies.damage(bestE, this.cfg.mgDamage ?? 34, _rayDir.x, _rayDir.z);
          this.shotsHit++;
        }
        this.shotsFired++;
      }
    }

    // Aliados de la base disparan a enemigos cercanos
    for (const a of this._allies) {
      if (!a.alive) continue;
      a.soldier.animate(dt, 0, false);
      a.fireT -= dt;
      if (a.fireT <= 0) {
        a.fireT = 1.4 + Math.random() * 0.7;
        let target = null;
        let bestD = 38;
        for (const e of ctx.enemies.list) {
          if (!e.alive) continue;
          const d = Math.hypot(e.position.x - a.soldier.root.position.x, e.position.z - a.soldier.root.position.z);
          if (d < bestD) { bestD = d; target = e; }
        }
        if (target) {
          a.soldier.root.rotation.y = Math.atan2(target.position.x - a.soldier.root.position.x, target.position.z - a.soldier.root.position.z);
          a.soldier.fire();
          ctx.enemies.damage(target, 22);
        }
      }
    }

    // Fase de preparación (Oleada 3)
    if (this.subState === 'prep') {
      this.prepTimer -= dt;
      if (this.prepTimer <= 0) {
        this.subState = 'combat';
        if (stage.ramVehicle) this._spawnRamVehicle(stage.ramVehicle);
      }
      return promptText;
    }

    // Vehículo enemigo embistiendo la puerta de la base
    if (this._ramVehicles?.active && mb) {
      _gatePos.set(mb.gate.x, mb.gate.y, mb.gate.z);
      this._ramVehicles.update(dt, { active: true, pos: _gatePos, yaw: 0, vel: _zeroVel, speed: 0, damage: () => {} });
      for (const rv of this._ramVehicles.list) {
        if (Math.hypot(rv.pos.x - mb.gate.x, rv.pos.z - mb.gate.z) <= 5.5) {
          this.baseHealth = Math.max(0, this.baseHealth - 22 * dt);
        }
      }
    }

    // Enemigos atacando la puerta de la base
    if (mb) {
      for (const e of ctx.enemies.list) {
        if (!e.alive) continue;
        if (Math.hypot(e.position.x - mb.gate.x, e.position.z - mb.gate.z) <= 3.6) {
          this.baseHealth = Math.max(0, this.baseHealth - 10 * dt);
        }
      }
    }
    if (this.baseHealth <= 0) {
      ctx.ui.toast('¡HAN DESTRUIDO LA PUERTA DE LA BASE!', '#ff4433');
      ctx.endRun('death');
      return promptText;
    }

    // Oleadas de enemigos + cuenta atrás 90 s (Oleada 4)
    const waves = stage.waves ?? [];
    if (this.waveIdx < waves.length) {
      const wDef = waves[this.waveIdx];
      if (!this.waveSpawned) {
        this.waveTimer -= dt;
        if (this.waveTimer <= 0) {
          this._spawnWave(wDef, ctx);
          this.waveSpawned = true;
        }
      } else if (this.waveIdx + 1 < waves.length) {
        this.waveIdx++;
        this.waveSpawned = false;
        this.waveTimer = waves[this.waveIdx].delay ?? 20;
      }
    }

    if (stage.kind === 'base_survival' && !this.endingTriggered) {
      this.airSupportTimer = Math.max(0, this.airSupportTimer - dt);
      if (this.airSupportTimer <= 0) {
        this.endingTriggered = true;
        this.endingTimer = 8.5;
        this.airstrikes?.triggerScripted('base_perimeter');
        for (const e of ctx.enemies.list) {
          if (e.alive) ctx.enemies.damage(e, 999);
        }
        if (stage.endingDialogue?.length) {
          storyDialogue.playSequence(stage.endingDialogue, () => { this.endingTimer = Math.min(this.endingTimer, 1.2); });
        }
      }
    } else if (stage.kind === 'base_defense' && !this.stageClearing) {
      const aliveCount = ctx.enemies.list.filter((e) => e.alive).length;
      const vehCount = this._ramVehicles?.list?.length ?? 0;
      if (this.waveIdx >= waves.length - 1 && this.waveSpawned && aliveCount === 0 && vehCount === 0) {
        this.stageClearing = true;
        if (stage.completionDialogue?.length) {
          storyDialogue.playSequence(stage.completionDialogue, () => this._enterStage(this.stageIdx + 1));
        } else {
          this._enterStage(this.stageIdx + 1);
        }
      }
    }

    if (this.endingTriggered) {
      this.endingTimer -= dt;
      if (this.endingTimer <= 0) {
        if (this.stageIdx + 1 < this.chapter.stages.length) {
          this._enterStage(this.stageIdx + 1, { teleport: true });
        } else {
          ctx.endRun('victory');
        }
      }
    }
    return promptText;
  }

  _spawnWave(wDef, ctx) {
    for (const entry of wDef.enemies) {
      ctx.enemies.spawn(entry.type, entry.x, entry.z, 1, entry.inX ?? 0, entry.inZ ?? 1, null, { ground: true });
    }
    if (wDef.onStartDialogue) storyDialogue.show(wDef.onStartDialogue);
  }

  end(ctx, reason = 'death') {
    const victory = reason === 'victory';
    if (victory) this.clearCheckpoint();
    const healthLeft = Math.max(0, Math.round(ctx.player.health));
    const basePct = Math.max(0, Math.round((this.baseHealth / this.baseMaxHealth) * 100));
    const accuracy = this.shotsFired > 0 ? Math.min(100, Math.round((this.shotsHit / this.shotsFired) * 100)) : 0;

    let stars = 0;
    if (victory) {
      stars = 1;
      const s = this.cfg.stars;
      if (this.elapsed <= s.twoMaxTime || (healthLeft >= s.threeMinHealth && basePct >= (s.threeMinBasePct ?? 60))) stars = 2;
      if (this.elapsed <= s.threeMaxTime && healthLeft >= s.threeMinHealth && basePct >= (s.threeMinBasePct ?? 60)) stars = 3;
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
      healthLeft,
      carStatus: this._carStatus,
      basePct,
      decisions: `SIGILO:${this.alarmTriggered ? 'NO' : 'SÍ'} · ANTENA:${this.antennaSabotaged ? 'SÍ' : 'NO'}`,
      medkitsUsed: this.medkitsUsed,
      accuracy,
      stars,
      score: victory ? Math.round(stars * 1000 + healthLeft * 10 + basePct * 5) : this.kills * 100,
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
    window.removeEventListener('keydown', this._onCutsceneKey);
    this._onCutsceneKey = null;
    this._cutsceneEl?.remove(); this._cutsceneEl = null;
    document.getElementById('story-gear-modal')?.remove();
    document.getElementById('story-nv-overlay')?.remove();
    this.ctx?.ui?.showPrompt?.(null);
    if (this.ctx?.weapons?.root) this.ctx.weapons.root.visible = true;
    storyDialogue.clear();
    this.aircraft?.dispose(); this.aircraft = null;
    this.airstrikes?.dispose(); this.airstrikes = null;
    this.objectives?.dispose(); this.objectives = null;
    this.playerVehicle?.dispose(); this.playerVehicle = null;
    this.chaseVehicles?.dispose(); this.chaseVehicles = null;
    this._ramVehicles?.dispose(); this._ramVehicles = null;
    this._testRace = null;
    this._clearAllies();
    if (this._windNodes) {
      try { this._windNodes.src.stop(); } catch { /* ignore */ }
      try { this._windNodes.src.disconnect(); } catch { /* ignore */ }
      try { this._windNodes.g.disconnect(); } catch { /* ignore */ }
      this._windNodes = null;
    }
    this._clearStageObjects();
    for (const g of this._geos) g.dispose();
    for (const m of this._mats) m.dispose();
    for (const t of this._texs) t.dispose();
    this._geos.length = 0;
    this._mats.length = 0;
    this._texs.length = 0;
    this._stunEl?.remove(); this._stunEl = null;
    this._hudEl?.remove(); this._hudEl = null;
    this._hintEl?.remove(); this._hintEl = null;
  }
}

export const storyMode = new StoryModeController();
