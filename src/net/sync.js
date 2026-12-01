// =============================================================
//  sync.js: sincronización de combate cooperativo (Fase 2):
//   - Jugadores remotos con pose (pie, agachado, dash, derribado, muerto)
//   - Enemigos autoritativos en el anfitrión e interpolados en clientes (18 Hz)
//   - Validación de disparos/daño/granadas/botín en el anfitrión
//   - Derribo, reanimación manteniendo E, muerte y reaparición por oleada
//   - Combo grupal con bonus en CONFIG.coop.teamCombo
// =============================================================

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import {
  SEND_RATE_HZ,
  MSG,
  ENEMY_TYPES,
  ENEMY_TYPE_TO_IDX,
} from './protocol.js';
import { SquadTracker, computeCoopTeamScore } from './squadReport.js';

const SEND_INTERVAL_S = 1 / SEND_RATE_HZ;
const lerp = (a, b, t) => a + (b - a) * t;
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();

function lerpAngle(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/** Calcula escalado cooperativo a partir de CONFIG.coop. */
export function computeCoopScaling(playerCount, difficulty = 'normal') {
  const n = Math.max(1, Math.min(4, playerCount || 1));
  const sc = CONFIG.coop.scaling;
  const diff = CONFIG.coop.difficulties[difficulty] ?? CONFIG.coop.difficulties.normal;
  return {
    countMul: (1 + (n - 1) * sc.extraCountPerPlayer) * diff.countMul,
    healthMul: (1 + (n - 1) * sc.extraHealthPerPlayer) * diff.healthMul,
    bossHealthMul: (1 + (n - 1) * sc.extraBossHealthPerPlayer) * diff.healthMul,
    damageMul: diff.damageMul,
    speedMul: diff.speedMul,
    maxAlive: CONFIG.waves.maxAlive + (n - 1) * sc.extraMaxAlivePerPlayer,
  };
}

// ---------- Geometrías compartidas del soldado aliado ----------
const box = (w, h, d, ty = 0, tz = 0) => new THREE.BoxGeometry(w, h, d).translate(0, ty, tz);
const GEO = {
  thigh: box(0.2, 0.48, 0.22, -0.24),
  shin: box(0.17, 0.44, 0.19, -0.22),
  boot: box(0.19, 0.12, 0.3, -0.06, 0.04),
  torso: box(0.48, 0.6, 0.27, 0.3),
  vest: box(0.54, 0.42, 0.34, 0.34),
  pad: box(0.22, 0.1, 0.24),
  head: box(0.23, 0.26, 0.24, 0.13),
  helmet: new THREE.SphereGeometry(0.19, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.85, 1.05),
  visor: box(0.25, 0.065, 0.03),
  upperArm: box(0.13, 0.3, 0.14, -0.15),
  foreArm: box(0.11, 0.28, 0.12, -0.14),
  hand: box(0.09, 0.09, 0.09, -0.04),
  gunBody: box(0.07, 0.1, 0.48),
  gunBarrel: new THREE.CylinderGeometry(0.018, 0.018, 0.34, 6).rotateX(Math.PI / 2),
  gunMag: box(0.05, 0.15, 0.07, -0.075),
};

const SHARED_MAT = {
  skin: new THREE.MeshStandardMaterial({ color: 0xc29a76, roughness: 0.78, flatShading: true }),
  uniform: new THREE.MeshStandardMaterial({ color: 0x353c30, roughness: 0.88, flatShading: true }),
  boots: new THREE.MeshStandardMaterial({ color: 0x201e1a, roughness: 0.75, metalness: 0.1, flatShading: true }),
  metal: new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.45, metalness: 0.75, flatShading: true }),
};

let _glowTex = null;
function glowTexture() {
  if (_glowTex) return _glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,200,90,0.85)');
  grad.addColorStop(1, 'rgba(255,140,30,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  _glowTex = new THREE.CanvasTexture(c);
  return _glowTex;
}

function makeNameSprite(name, colorHex) {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 72;
  const g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);

  g.fillStyle = 'rgba(10, 12, 9, 0.82)';
  g.strokeStyle = colorHex;
  g.lineWidth = 3;
  g.beginPath();
  g.roundRect(10, 14, c.width - 20, c.height - 28, 8);
  g.fill();
  g.stroke();

  g.fillStyle = colorHex;
  g.beginPath();
  g.arc(32, c.height / 2, 7, 0, Math.PI * 2);
  g.fill();

  g.font = 'bold 26px "Share Tech Mono", Consolas, monospace';
  g.fillStyle = '#f2ede0';
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.fillText(String(name ?? 'Aliado').slice(0, 18), 48, c.height / 2 + 1, c.width - 66);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.65, 0.37, 1);
  sprite.position.set(0, 2.25, 0);
  sprite.userData.noSSAO = true;
  sprite.renderOrder = 10;
  return { sprite, tex, mat };
}

class RemotePlayer {
  constructor(scene, info) {
    this.scene = scene;
    this.id = info.id;
    this.name = info.name;
    this.colorHex = info.color || '#4fb4ff';
    this.status = info.status ?? 'alive';
    this.health = info.health ?? 100;
    this.maxHealth = info.maxHealth ?? 100;
    this.shield = info.shield ?? 0;
    this.downTimer = info.downTimer ?? 0;
    this.revivingId = null;

    const col = new THREE.Color(this.colorHex);
    this.teamMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.65, metalness: 0.15, flatShading: true });
    this.visorMat = new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(1.35) });
    this.flashMat = new THREE.SpriteMaterial({
      map: glowTexture(),
      color: 0xffb85c,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    });

    this.root = new THREE.Group();
    this.model = new THREE.Group();
    this.root.add(this.model);

    this.legs = [-1, 1].map((side) => {
      const hip = new THREE.Group();
      hip.position.set(0.12 * side, 0.92, 0);
      this.model.add(hip);
      const thigh = new THREE.Mesh(GEO.thigh, SHARED_MAT.uniform);
      thigh.castShadow = true;
      hip.add(thigh);
      const knee = new THREE.Group();
      knee.position.set(0, -0.48, 0);
      hip.add(knee);
      const shin = new THREE.Mesh(GEO.shin, SHARED_MAT.uniform);
      const boot = new THREE.Mesh(GEO.boot, SHARED_MAT.boots);
      boot.position.set(0, -0.44, 0);
      knee.add(shin, boot);
      return { hip, knee };
    });

    this.upper = new THREE.Group();
    this.upper.position.set(0, 0.92, 0);
    this.model.add(this.upper);

    const torso = new THREE.Mesh(GEO.torso, SHARED_MAT.uniform);
    const vest = new THREE.Mesh(GEO.vest, this.teamMat);
    torso.castShadow = vest.castShadow = true;
    this.upper.add(torso, vest);
    for (const sx of [-1, 1]) {
      const pad = new THREE.Mesh(GEO.pad, this.teamMat);
      pad.position.set(0.32 * sx, 0.6, 0);
      this.upper.add(pad);
    }

    this.neck = new THREE.Group();
    this.neck.position.set(0, 0.62, 0);
    this.upper.add(this.neck);
    const head = new THREE.Mesh(GEO.head, SHARED_MAT.skin);
    const helmet = new THREE.Mesh(GEO.helmet, this.teamMat);
    helmet.position.set(0, 0.17, 0);
    const visor = new THREE.Mesh(GEO.visor, this.visorMat);
    visor.position.set(0, 0.17, 0.13);
    helmet.castShadow = true;
    this.neck.add(head, helmet, visor);

    this.arms = [-1, 1].map((side) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(0.31 * side, 0.55, 0);
      this.upper.add(shoulder);
      const upperArm = new THREE.Mesh(GEO.upperArm, SHARED_MAT.uniform);
      const elbow = new THREE.Group();
      elbow.position.set(0, -0.3, 0);
      const foreArm = new THREE.Mesh(GEO.foreArm, SHARED_MAT.uniform);
      const hand = new THREE.Mesh(GEO.hand, SHARED_MAT.skin);
      hand.position.set(0, -0.28, 0);
      elbow.add(foreArm, hand);
      shoulder.add(upperArm, elbow);
      return { shoulder, elbow };
    });

    this.model.rotation.y = Math.PI;
    this.gun = new THREE.Group();
    this.gun.position.set(0.06, 0.36, 0.32);
    this.upper.add(this.gun);
    const gunBody = new THREE.Mesh(GEO.gunBody, SHARED_MAT.metal);
    this.gunBarrel = new THREE.Mesh(GEO.gunBarrel, SHARED_MAT.metal);
    this.gunBarrel.position.set(0, 0.01, 0.4);
    const gunMag = new THREE.Mesh(GEO.gunMag, SHARED_MAT.metal);
    gunMag.position.set(0, -0.05, 0.08);
    this.gun.add(gunBody, this.gunBarrel, gunMag);

    this.muzzle = new THREE.Group();
    this.muzzle.position.set(0, 0.01, 0.6);
    this.gun.add(this.muzzle);

    this.muzzleFlash = new THREE.Sprite(this.flashMat);
    this.muzzleFlash.scale.setScalar(0.5);
    this.muzzleFlash.visible = false;
    this.muzzleFlash.userData.noSSAO = true;
    this.muzzle.add(this.muzzleFlash);

    const label = makeNameSprite(this.name, this.colorHex);
    this.nameSprite = label.sprite;
    this.nameTex = label.tex;
    this.nameMat = label.mat;
    this.root.add(this.nameSprite);

    this.curPos = new THREE.Vector3();
    this.targetPos = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.curYaw = 0;
    this.targetYaw = 0;
    this.curPitch = 0;
    this.targetPitch = 0;
    this.crouchT = 0;
    this.downT = 0;
    this.targetCrouch = false;
    this.targetDash = false;
    this.speed = 0;
    this.targetSpeed = 0;
    this.weaponId = 'rifle';
    this.walkPhase = Math.random() * 6;
    this.flashTimer = 0;
    this.gunKick = 0;
    this.hasState = false;

    scene.add(this.root);
  }

  get position() { return this.curPos; }
  get yaw() { return this.curYaw; }
  get eyeHeight() { return this.status === 'downed' ? 0.5 : (this.crouchT > 0.5 ? 0.95 : 1.65); }
  get bodyHeight() { return this.status === 'downed' ? 0.7 : (this.crouchT > 0.5 ? 1.0 : 1.8); }
  get radius() { return 0.4; }

  applyState(s, isHostAuthority) {
    if (!this.hasState) {
      this.curPos.set(s.x, s.y, s.z);
      this.curYaw = s.yaw;
      this.curPitch = s.pitch;
      this.hasState = true;
      this.root.position.copy(this.curPos);
    }
    this.targetPos.set(s.x, s.y, s.z);
    if (this.curPos.distanceToSquared(this.targetPos) > 225) {
      this.curPos.copy(this.targetPos);
    }
    this.targetYaw = s.yaw;
    this.targetPitch = s.pitch;
    this.targetCrouch = s.crouch;
    this.targetDash = s.dash;
    this.targetSpeed = s.speed;
    this.health = s.health;
    this.maxHealth = s.maxHealth;
    this.shield = s.shield;
    this.revivingId = s.revivingId ?? null;
    // El estado (alive/downed/dead) solo lo manda el anfitrión; el anfitrión no deja que un cliente se autorreanime
    if (!isHostAuthority && s.status) this.status = s.status;

    if (s.weaponId !== this.weaponId) {
      this.weaponId = s.weaponId;
      const long = s.weaponId === 'sniper' || s.weaponId === 'railgun' ? 1.45
        : (s.weaponId === 'pistol' || s.weaponId === 'revolver' || s.weaponId === 'smg' ? 0.72 : 1.0);
      this.gun.scale.set(s.weaponId === 'launcher' ? 1.35 : 1, s.weaponId === 'launcher' ? 1.35 : 1, long);
    }
  }

  triggerFire() {
    this.flashTimer = 0.06;
    this.muzzleFlash.visible = true;
    this.muzzleFlash.material.rotation = Math.random() * Math.PI;
    this.gunKick = 1;
  }

  getMuzzleWorldPosition(out) {
    this.root.updateMatrixWorld(true);
    return this.muzzle.getWorldPosition(out);
  }

  update(dt, damped = false) {
    this.root.visible = this.status !== 'dead';
    if (!this.root.visible) return;

    const rate = damped ? 6 : 16;
    const posK = 1 - Math.exp(-rate * dt);
    const rotK = 1 - Math.exp(-(damped ? 8 : 18) * dt);

    const prevX = this.curPos.x, prevY = this.curPos.y, prevZ = this.curPos.z;
    this.curPos.lerp(this.targetPos, posK);
    if (dt > 1e-4) {
      this.velocity.set(
        (this.curPos.x - prevX) / dt,
        (this.curPos.y - prevY) / dt,
        (this.curPos.z - prevZ) / dt
      );
    }
    this.curYaw = lerpAngle(this.curYaw, this.targetYaw, rotK);
    this.curPitch = lerp(this.curPitch, this.targetPitch, rotK);
    this.speed = lerp(this.speed, this.targetSpeed, 1 - Math.exp(-12 * dt));
    this.crouchT = lerp(this.crouchT, this.targetCrouch ? 1 : 0, 1 - Math.exp(-14 * dt));
    this.downT = lerp(this.downT, this.status === 'downed' ? 1 : 0, 1 - Math.exp(-10 * dt));

    this.root.position.copy(this.curPos);
    this.root.rotation.y = this.curYaw;

    // Pose derribado en el suelo o normal
    this.model.rotation.x = this.downT * 1.15;
    this.model.position.y = this.downT * 0.18;
    this.upper.position.y = lerp(0.92, 0.62, this.crouchT);
    this.nameSprite.position.y = lerp(lerp(2.25, 1.85, this.crouchT), 1.15, this.downT);

    const amp = this.status === 'downed' ? 0 : Math.min(1, this.speed / 4);
    this.walkPhase += dt * (2 + this.speed * 1.6);
    const s = Math.sin(this.walkPhase);
    const c = Math.cos(this.walkPhase);

    this.legs[0].hip.rotation.x = s * 0.6 * amp + this.crouchT * 0.35;
    this.legs[1].hip.rotation.x = -s * 0.6 * amp + this.crouchT * 0.35;
    this.legs[0].knee.rotation.x = Math.max(0, c) * 0.85 * amp + this.crouchT * 0.5;
    this.legs[1].knee.rotation.x = Math.max(0, -c) * 0.85 * amp + this.crouchT * 0.5;

    this.upper.rotation.x = (this.targetDash ? 0.25 : 0) - this.curPitch * 0.35;
    this.neck.rotation.x = -this.curPitch * 0.45;
    this.gun.rotation.x = -this.curPitch * 0.65;
    this.gun.visible = this.status === 'alive';

    const sway = s * 0.05 * amp;
    const [left, right] = this.arms;
    right.shoulder.rotation.set(-1.25 + sway - this.curPitch * 0.4, 0, 0);
    right.elbow.rotation.x = -0.35;
    left.shoulder.rotation.set(-1.1 - sway - this.curPitch * 0.4, 0, 0.45);
    left.elbow.rotation.x = -0.5;

    this.gunKick -= this.gunKick * Math.min(1, 14 * dt);
    this.gun.position.z = 0.32 - this.gunKick * 0.08;
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) this.muzzleFlash.visible = false;
    }
  }

  dispose() {
    this.scene.remove(this.root);
    this.teamMat.dispose();
    this.visorMat.dispose();
    this.flashMat.dispose();
    this.nameTex.dispose();
    this.nameMat.dispose();
  }
}

// ---------- Enemigo remoto interpolado en los clientes ----------
class RemoteEnemy {
  constructor(enemiesMgr, id, typeKey) {
    this.enemiesMgr = enemiesMgr;
    this.netId = id;
    this.type = typeKey;
    this.cfg = CONFIG.enemies.types[typeKey] ?? CONFIG.enemies.types.grunt;
    this.alive = true;
    this.flying = this.cfg.model === 'drone';
    this.height = this.flying ? 0.5 : 1.85 * this.cfg.scale;
    this.soldier = enemiesMgr.acquireSoldier(typeKey);
    this.soldier.hitBody.userData = { enemy: this, part: 'body', remoteEid: id };
    this.soldier.hitHead.userData = { enemy: this, part: 'head', remoteEid: id };
    enemiesMgr.scene.add(this.soldier.root);

    this.curPos = new THREE.Vector3();
    this.targetPos = new THREE.Vector3();
    this.curYaw = 0;
    this.targetYaw = 0;
    this.health = this.cfg.health;
    this.maxHealth = this.cfg.health;
    this.flags = 0;
    this.moveSpeed = 0;
    this.flash = 0;
    this.hasState = false;
  }

  get position() { return this.soldier.root.position; }

  applySnapshot(x, y, z, yaw, hp, maxHp, flags) {
    if (!this.hasState) {
      this.curPos.set(x, y, z);
      this.curYaw = yaw;
      this.hasState = true;
      this.soldier.root.position.copy(this.curPos);
      this.soldier.root.rotation.y = this.curYaw;
    }
    this.targetPos.set(x, y, z);
    if (this.curPos.distanceToSquared(this.targetPos) > 144) {
      this.curPos.copy(this.targetPos);
    }
    this.targetYaw = yaw;
    if (hp < this.health) {
      this.flash = CONFIG.enemies.hitFlashTime;
      this.soldier.hit(0.4 / this.cfg.scale);
    }
    this.health = hp;
    this.maxHp = maxHp;
    this.flags = flags;
    this.soldier.setBuffed?.(Boolean(flags & 2));
    this.soldier.setTelegraph?.(Boolean(flags & 16));
  }

  update(dt, damped = false) {
    const k = 1 - Math.exp(-(damped ? 7 : 18) * dt);
    const px = this.curPos.x, pz = this.curPos.z;
    this.curPos.lerp(this.targetPos, k);
    const moved = dt > 1e-4 ? Math.hypot(this.curPos.x - px, this.curPos.z - pz) / dt : 0;
    this.moveSpeed = lerp(this.moveSpeed, moved, Math.min(1, 10 * dt));
    this.curYaw = lerpAngle(this.curYaw, this.targetYaw, k);

    this.soldier.root.position.copy(this.curPos);
    this.soldier.root.rotation.y = this.curYaw;

    this.flash = Math.max(0, this.flash - dt);
    this.soldier.setFlash(this.flash > 0);
    this.soldier.animate(dt, (this.flags & 1) ? 0 : this.moveSpeed, !this.cfg.ranged);
  }

  dieAndRelease(dx = 0, dz = 0) {
    this.alive = false;
    this.soldier.die();
    return {
      soldier: this.soldier,
      vel: new THREE.Vector3(dx * 3, 0, dz * 3),
      radius: (this.flying ? 0.6 : 0.4) * this.cfg.scale,
      position: this.soldier.root.position,
    };
  }

  dispose() {
    this.alive = false;
    this.enemiesMgr.releaseSoldier(this.soldier);
  }
}

export class CoopSync {
  /**
   * @param {{ scene: THREE.Scene, room: import('./room.js').RoomManager }} deps
   */
  constructor({ scene, room }) {
    this.scene = scene;
    this.room = room;
    this.remotes = new Map();      // peerId -> RemotePlayer
    this.remoteEnemies = new Map();// eid -> RemoteEnemy
    this.remoteCorpses = [];       // cadáveres visuales en clientes
    this._remoteHitboxes = [];

    this._sendAccum = 0;
    this._enemySyncAccum = 0;
    this._snapSeq = 0;
    this._lastSnapSeq = -1;
    this._nextCoinId = 1;
    this._nextLootId = 1;

    // Estado local y de equipo
    this.localStatus = 'alive';    // 'alive' | 'downed' | 'dead'
    this.downTimer = 0;
    this.reviveProgress = 0;       // 0..reviveTime mientras reanimas a alguien
    this.revivingTargetId = null;
    this._reviveAccumByTarget = new Map(); // host: targetId -> { progress, reviverId }
    this._shotRate = new Map();    // peerId -> { lastAt, tokens }
    this._gameOverSent = false;

    // Combo grupal
    this.teamCombo = { count: 0, tier: 0, timer: 0, maxTimer: CONFIG.coop.teamCombo.window, best: 0 };

    // Referencias a sistemas de juego (asignadas al iniciar partida)
    this.sys = null;
    this._muzzleTmp = new THREE.Vector3();
    this._toTmp = new THREE.Vector3();
    this._rayTmp = new THREE.Raycaster();

    // Callbacks visuales/sonido hacia main.js
    this.onRemoteFire = null;
    this.onRemoteHitResult = null;
    this.onRemoteEnemyKill = null;
    this.onPlayerDamage = null;
    this.onLocalDowned = null;
    this.onLocalRevived = null;
    this.onLocalDied = null;
    this.onLocalRespawn = null;
    this.onCoinGrant = null;
    this.onLootGrant = null;
    this.onWaveSync = null;
    this.onTeamMessage = null;
    this.onGameOver = null;

    // Callbacks Fase 3 (gambling, perks, eventos, mapas, entrada tardía, pings)
    this.onSlotPrizeEvent = null;     // (msg) => void
    this.onSlotApplyReward = null;    // (prizeId, machine) => void
    this.onSlotTeamTrap = null;       // (prizeId, machine) => void
    this.onRouletteOpen = null;       // (msg) => void
    this.onRouletteBetsSync = null;   // (msg) => void
    this.onRouletteSpin = null;       // (msg) => void
    this.onRouletteClose = null;      // () => void
    this.onPaidChestOpened = null;    // (msg) => void
    this.onPerkOffers = null;         // (msg) => void
    this.onRollPerksForPeer = null;   // (peerId, req) => { offers, curse, freeRerolls }
    this.onEventStart = null;         // (id, data) => void
    this.onEventEnd = null;           // (id) => void
    this.onEventLightning = null;     // () => void
    this.onBossTelegraph = null;      // (msg) => void
    this.onMapChange = null;          // (msg) => void
    this.onMapResume = null;          // () => void
    this.onQuickChat = null;          // (msg, senderName, color) => void

    // Estado Fase 3
    this.peerCoins = new Map();       // host: peerId -> fichas autoritativas
    this.pings = [];                  // marcadores rápidos activos
    this._lastPingByPeer = new Map(); // antispam pings/quickchat
    this._nextPingId = 1;
    this.rouletteState = {
      open: false, phase: 'bet', timer: 0, syncAccum: 0,
      bets: new Map(), readyPeers: new Set(), wave: 0,
    };
    this.mapTransition = { active: false, mapId: null, nextWaveTimer: 4, loadedPeers: new Set(), waitT: 0 };
    this._perkReqsByPeer = new Map();
    this._perkFreeRerollsByPeer = new Map();
    this.squadTracker = new SquadTracker();
    this.lastSquadResult = null;
    this.totalKills = 0;
    this.totalCoins = 0;
    this.totalCoinsLost = 0;
  }

  bindSystems(sys) {
    this.sys = sys;
  }

  initPlayers(startChips = 0) {
    this.clear();
    this.localStatus = 'alive';
    this.downTimer = 0;
    this.reviveProgress = 0;
    this.revivingTargetId = null;
    this._gameOverSent = false;
    this.lastSquadResult = null;
    this.totalKills = 0;
    this.totalCoins = 0;
    this.totalCoinsLost = 0;
    this.teamCombo = { count: 0, tier: 0, timer: 0, maxTimer: CONFIG.coop.teamCombo.window, best: 0 };
    this.squadTracker.reset(this.room.currentRunId, this.room.players);

    for (const p of this.room.players) {
      p.status = 'alive';
      p.downTimer = 0;
      this.peerCoins.set(p.id, startChips);
      if (p.id === this.room.localId) continue;
      this.remotes.set(p.id, new RemotePlayer(this.scene, p));
    }
  }

  removePlayer(peerId, name = null) {
    const rp = this.remotes.get(peerId);
    if (rp) {
      const dispName = name || rp.name;
      rp.dispose();
      this.remotes.delete(peerId);
      if (this.room.status === 'playing') {
        this.onTeamMessage?.(`${dispName} se ha desconectado`, '#ffb43a');
        if (this.room.isHost) {
          this.room.broadcastHost(MSG.TEAM_MSG, { text: `${dispName} se ha desconectado`, color: '#ffb43a' });
          this._updateHostCoopScale();
          this._checkAllDownedOrDead();
        }
      }
    }
    this._reviveAccumByTarget.delete(peerId);
    this._shotRate.delete(peerId);
    this.peerCoins.delete(peerId);
    this.rouletteState.bets.delete(peerId);
    this.rouletteState.readyPeers.delete(peerId);
    this.mapTransition.loadedPeers.delete(peerId);
    this._perkReqsByPeer.delete(peerId);
    this._perkFreeRerollsByPeer.delete(peerId);
    this._lastPingByPeer.delete(peerId);
    this.squadTracker.markLeft(peerId);
  }

  clear() {
    for (const rp of this.remotes.values()) rp.dispose();
    this.remotes.clear();
    this._clearRemoteEnemies();
    this._sendAccum = 0;
    this._enemySyncAccum = 0;
    this._lastSnapSeq = -1;
    this._reviveAccumByTarget.clear();
    this._shotRate.clear();
    this.peerCoins.clear();
    this.pings.length = 0;
    this._lastPingByPeer.clear();
    this.rouletteState = {
      open: false, phase: 'bet', timer: 0, syncAccum: 0,
      bets: new Map(), readyPeers: new Set(), wave: 0,
    };
    this.mapTransition = { active: false, mapId: null, nextWaveTimer: 4, loadedPeers: new Set(), waitT: 0 };
    this._perkReqsByPeer.clear();
    this._perkFreeRerollsByPeer.clear();
  }

  _clearRemoteEnemies() {
    for (const re of this.remoteEnemies.values()) re.dispose();
    this.remoteEnemies.clear();
    for (const c of this.remoteCorpses) this.sys?.enemies?.releaseSoldier(c.soldier);
    this.remoteCorpses.length = 0;
  }

  get enemyCount() {
    return this.room.isHost ? (this.sys?.enemies?.count ?? 0) : this.remoteEnemies.size;
  }

  /** Hitboxes de enemigos interpolados para raycast local en clientes. */
  getRemoteEnemyBodies() {
    const out = this._remoteHitboxes;
    out.length = 0;
    for (const re of this.remoteEnemies.values()) {
      if (re.alive) out.push(re.soldier.hitBody, re.soldier.hitHead);
    }
    return out;
  }

  /** Objetivos vivos (anfitrión: jugador local + clientes remotos vivos). */
  getAliveTargets(localPlayer) {
    const out = [];
    if (this.localStatus === 'alive' && localPlayer && !localPlayer.isDead) {
      out.push({
        id: this.room.localId,
        isLocal: true,
        position: localPlayer.position,
        velocity: localPlayer.velocity,
        eyeHeight: localPlayer.eyeHeight,
        bodyHeight: localPlayer.bodyHeight,
        radius: localPlayer.radius,
        yaw: localPlayer.yaw,
      });
    }
    for (const rp of this.remotes.values()) {
      if (rp.status === 'alive') out.push(rp);
    }
    return out;
  }

  /** Todos los aliados visibles/observables para cámara de espectador. */
  getSpectateTargets() {
    const out = [];
    for (const rp of this.remotes.values()) {
      if (rp.status !== 'dead') out.push(rp);
    }
    return out;
  }

  /** Aliado derribado más cercano dentro del rango para reanimar manteniendo E. */
  getReviveCandidate(localPlayer) {
    if (this.localStatus !== 'alive' || !localPlayer) return null;
    const maxR = CONFIG.coop.reviveRange;
    let best = null;
    let bestD = maxR;
    for (const rp of this.remotes.values()) {
      if (rp.status !== 'downed') continue;
      const d = Math.hypot(rp.curPos.x - localPlayer.position.x, rp.curPos.z - localPlayer.position.z);
      if (d < bestD) { bestD = d; best = rp; }
    }
    return best ? { player: best, dist: bestD } : null;
  }

  /** Lista combinada de jugadores para el HUD cooperativo. */
  getSquadHudList(localPlayer, localShieldVal = 0) {
    return this.room.players.map((p) => {
      if (p.id === this.room.localId) {
        return {
          ...p,
          isLocal: true,
          status: this.localStatus,
          health: Math.round(localPlayer?.health ?? p.health ?? 0),
          maxHealth: Math.round(localPlayer?.maxHealth ?? p.maxHealth ?? 100),
          shield: Math.round(localShieldVal ?? 0),
          downTimer: this.downTimer,
        };
      }
      const rp = this.remotes.get(p.id);
      return {
        ...p,
        isLocal: false,
        status: rp?.status ?? p.status ?? 'alive',
        health: Math.round(rp?.health ?? p.health ?? 0),
        maxHealth: Math.round(rp?.maxHealth ?? p.maxHealth ?? 100),
        shield: Math.round(rp?.shield ?? p.shield ?? 0),
        downTimer: p.downTimer ?? 0,
        position: rp?.curPos ?? null,
      };
    });
  }

  getSlotUsersHud() {
    const slots = this.sys?.slots;
    if (!slots) return [];
    const out = [];
    for (const m of slots.machines) {
      if (m.remoteUserId && m.remoteUserName) {
        out.push({ pos: m.signPoint, userName: m.remoteUserName });
      }
    }
    return out;
  }

  // ----------------------------------------------------------- anfitrión: autoridad
  _updateHostCoopScale() {
    if (!this.room.isHost || !this.sys?.waves) return;
    this.sys.waves.coopScale = computeCoopScaling(this.room.players.length, this.room.difficulty);
  }

  nextCoinGroupId() {
    const id = this._nextCoinId;
    this._nextCoinId += 120;
    return id;
  }

  nextLootId() {
    return this._nextLootId++;
  }

  /** Anfitrión: notifica estado de oleada a todos los clientes. */
  broadcastWaveState(waves) {
    if (!this.room.isHost || !this.room.inRoom) return;
    this.room.broadcastHost(MSG.WAVE_STATE, {
      wave: waves.wave,
      state: waves.state,
      remaining: waves.remaining,
      timer: Math.max(0, waves.timer ?? 0),
      hasBoss: Boolean(waves.bossPending),
      labels: waves.activeModifiers?.labels ?? [],
    });
  }

  /** Anfitrión: envía instantánea ligera de enemigos vivos a 18 Hz. */
  _sendEnemySnapshot(dt) {
    if (!this.room.isHost || !this.sys?.enemies) return;
    const hz = CONFIG.coop.enemySyncHz || 18;
    this._enemySyncAccum += dt;
    if (this._enemySyncAccum < 1 / hz) return;
    this._enemySyncAccum %= 1 / hz;

    const list = this.sys.enemies.list;
    const max = CONFIG.coop.maxSnapshotEnemies || 48;
    const out = [];
    for (let i = 0; i < list.length && out.length < max; i++) {
      const e = list[i];
      if (!e.alive || !e.netId) continue;
      const tidx = ENEMY_TYPE_TO_IDX.get(e.type) ?? 0;
      let flags = 0;
      if (e.state === 'dropping') flags |= 1;
      if (e.aura) flags |= 2;
      if (e.stunT > 0) flags |= 4;
      if (e.burnT > 0) flags |= 8;
      if (e.windupT > 0) flags |= 16;
      out.push([
        e.netId,
        tidx,
        Number(e.position.x.toFixed(2)),
        Number(e.position.y.toFixed(2)),
        Number(e.position.z.toFixed(2)),
        Number(e.yaw.toFixed(2)),
        Math.max(0, Math.round(e.health)),
        Math.max(1, Math.round(e.maxHealth)),
        flags,
      ]);
    }
    this.room.broadcastHost(MSG.ENEMIES_SNAP, { seq: this._snapSeq++, enemies: out }, { reliable: false });
  }

  /** Anfitrión: valida y procesa disparo de un cliente (cadencia, distancia, LOS, daño autoritativo). */
  _handleShotReq(peerId, msg) {
    const rp = this.remotes.get(peerId);
    if (!rp || rp.status !== 'alive') return;
    const def = CONFIG.weapons.types[msg.weaponId];
    if (!def) return;

    // 1. Límite de cadencia con margen de red
    const now = performance.now();
    const minIntervalMs = Math.max(25, (1000 / Math.max(0.5, def.fireRate)) * 0.55);
    const rate = this._shotRate.get(peerId) ?? { lastAt: 0, burst: 3 };
    if (now - rate.lastAt < minIntervalMs) {
      if (rate.burst <= 0) return;
      rate.burst--;
    } else {
      rate.burst = Math.min(4, rate.burst + 1);
    }
    rate.lastAt = now;
    this._shotRate.set(peerId, rate);

    // 2. Comprobar que el origen esté cerca del jugador emisor
    if (Math.hypot(msg.ox - rp.curPos.x, msg.oz - rp.curPos.z) > 6) return;

    const enemiesMgr = this.sys?.enemies;
    const world = this.sys?.world;
    if (!enemiesMgr || !world) return;

    const maxPellets = Math.max(1, (def.pellets ?? 1) * (def.pierce ? 4 : 1));
    const maxRange = (def.range ?? 80) + 8;
    const perEnemy = new Map();

    for (let i = 0; i < msg.hits.length && i < maxPellets; i++) {
      const h = msg.hits[i];
      const enemy = enemiesMgr.getByNetId(h.eid);
      if (!enemy || !enemy.alive) continue;

      const dist = Math.hypot(enemy.position.x - rp.curPos.x, enemy.position.z - rp.curPos.z);
      if (dist > maxRange) continue;

      // Comprobar línea de visión razonable en el anfitrión
      _vA.set(rp.curPos.x, rp.curPos.y + rp.eyeHeight, rp.curPos.z);
      _vB.set(enemy.position.x, enemy.position.y + enemy.height * 0.55, enemy.position.z);
      if (dist > 3.0 && world.segmentBlocked(_vA, _vB)) continue;

      // Cálculo autoritativo de daño en el anfitrión (ignora cualquier valor del cliente)
      const head = h.part === 'head';
      const charge = def.charge ? Math.min(2.5, Math.max(0.2, msg.charge)) : 1;
      const crit = head || Math.random() < (def.critBonus ?? 0);
      const rawDmg = def.damage * charge * (head ? (def.headshotMultiplier ?? 1.5) : 1);
      const agg = perEnemy.get(enemy) ?? { damage: 0, head: false, crit: false, hx: h.hx, hy: h.hy, hz: h.hz };
      agg.damage += rawDmg;
      agg.head ||= head;
      agg.crit ||= crit;
      perEnemy.set(enemy, agg);
    }

    for (const [enemy, a] of perEnemy) {
      if (!enemy.alive) continue;
      this._currentKillerId = peerId;
      const { killed, dealt, blocked } = enemiesMgr.damage(enemy, a.damage, msg.dx, msg.dz);
      this._currentKillerId = null;
      enemiesMgr.recordPeerDamage(enemy, peerId, dealt);
      this.squadTracker.recordStats(peerId, { damage: dealt });
      const kind = blocked ? 'blocked' : a.head ? 'head' : a.crit ? 'crit' : 'normal';
      this.room.sendToPeer(peerId, MSG.HIT_RESULT, {
        targetId: peerId,
        eid: enemy.netId,
        dealt,
        x: a.hx, y: a.hy, z: a.hz,
        kind,
        killed,
      }, true);
    }
  }

  _handleGrenadeReq(peerId, msg) {
    const rp = this.remotes.get(peerId);
    if (!rp || rp.status !== 'alive') return;
    const def = CONFIG.weapons.types[msg.weaponId];
    if (!def?.projectile) return;
    if (Math.hypot(msg.ox - rp.curPos.x, msg.oz - rp.curPos.z) > 6) return;
    const fakeInst = { id: msg.weaponId, def, mods: { damage: 1 } };
    this._currentKillerId = peerId;
    this.sys?.grenades?.launch(new THREE.Vector3(msg.ox, msg.oy, msg.oz), new THREE.Vector3(msg.dx, msg.dy, msg.dz).normalize(), fakeInst);
    this._currentKillerId = null;
  }

  _handleLootClaim(peerId, msg) {
    const rp = this.remotes.get(peerId);
    const chests = this.sys?.chests;
    if (!rp || rp.status !== 'alive' || !chests) return;
    const crate = chests.findDropById(msg.lid);
    if (!crate || crate.state !== 'idle') return;
    const d = Math.hypot(rp.curPos.x - crate.worldPos.x, rp.curPos.z - crate.worldPos.z);
    if (d > CONFIG.chests.interactRange + 2.0) return;

    const pool = CONFIG.chests.rewards[crate.rarity];
    const totalW = pool.reduce((s, item) => s + item.weight, 0);
    let r = Math.random() * totalW;
    let chosen = pool[0];
    for (const item of pool) { r -= item.weight; if (r <= 0) { chosen = item; break; } }

    chests.openRemoteDrop(msg.lid);
    this.room.broadcastHost(MSG.LOOT_CLAIMED, { lid: msg.lid, claimerId: peerId }, { reliable: true });
    this.room.sendToPeer(peerId, MSG.LOOT_GRANT, {
      targetId: peerId,
      lid: msg.lid,
      rarity: crate.rarity,
      rewardType: chosen.type,
    }, true);
  }

  /** Anfitrión: registra baja del equipo (combo grupal con bonus en CONFIG.coop.teamCombo). */
  registerHostKill(killerId) {
    if (!this.room.isHost) return 0;
    this.totalKills++;
    if (killerId) this.squadTracker.recordStats(killerId, { kills: 1 });
    const tc = CONFIG.coop.teamCombo;
    this.teamCombo.count = this.teamCombo.timer > 0 ? this.teamCombo.count + 1 : 1;
    this.teamCombo.best = Math.max(this.teamCombo.best, this.teamCombo.count);
    this.teamCombo.timer = tc.window;
    this.teamCombo.maxTimer = tc.window;
    this.teamCombo.tier = Math.min(tc.maxTier, Math.floor(this.teamCombo.count / tc.killsPerBonus));
    this.room.broadcastHost(MSG.TEAM_COMBO, {
      count: this.teamCombo.count,
      tier: this.teamCombo.tier,
      timer: this.teamCombo.timer,
      maxTimer: tc.window,
    }, { reliable: false });
    return this.teamCombo.tier;
  }

  getTeamCoinBonusMul() {
    const tc = CONFIG.coop.teamCombo;
    return 1 + (this.teamCombo.tier ?? 0) * tc.bonusPerTier;
  }

  /** Anfitrión: marca un jugador como derribado e informa a todo el equipo. */
  hostDownPlayer(targetId) {
    if (!this.room.isHost) return;
    const p = this.room.players.find((pl) => pl.id === targetId);
    if (!p || p.status !== 'alive') return;
    p.status = 'downed';
    p.downTimer = CONFIG.coop.downedTime;
    if (targetId === this.room.localId) {
      this.localStatus = 'downed';
      this.downTimer = p.downTimer;
      this.onLocalDowned?.(p.downTimer);
    } else {
      const rp = this.remotes.get(targetId);
      if (rp) rp.status = 'downed';
    }
    this.room.broadcastHost(MSG.PLAYER_DOWNED, { targetId, downTimer: p.downTimer }, { reliable: true });
    const msgTxt = `${p.name} ha sido derribado`;
    this.onTeamMessage?.(msgTxt, '#ff6e61');
    this.room.broadcastHost(MSG.TEAM_MSG, { text: msgTxt, color: '#ff6e61' }, { reliable: true });
    this._checkAllDownedOrDead();
  }

  /** Anfitrión: reanima un jugador derribado. */
  hostRevivePlayer(targetId, reviverId) {
    if (!this.room.isHost) return;
    const p = this.room.players.find((pl) => pl.id === targetId);
    const rev = this.room.players.find((pl) => pl.id === reviverId);
    if (!p || p.status !== 'downed') return;
    p.status = 'alive';
    p.downTimer = 0;
    this._reviveAccumByTarget.delete(targetId);
    const frac = CONFIG.coop.reviveHealthFrac;
    if (targetId === this.room.localId) {
      this.localStatus = 'alive';
      this.downTimer = 0;
      this.onLocalRevived?.(frac, rev?.name ?? 'Aliado');
    } else {
      const rp = this.remotes.get(targetId);
      if (rp) rp.status = 'alive';
    }
    this.room.broadcastHost(MSG.PLAYER_REVIVED, { targetId, reviverId, healthFrac: frac }, { reliable: true });
    this.squadTracker.recordStats(reviverId, { revives: 1 });
    const msgTxt = `${rev?.name ?? 'Un aliado'} reanimó a ${p.name}`;
    this.onTeamMessage?.(msgTxt, '#7dff6a');
    this.room.broadcastHost(MSG.TEAM_MSG, { text: msgTxt, color: '#7dff6a' }, { reliable: true });
  }

  /** Anfitrión: reaparece a todos los jugadores muertos al empezar la siguiente oleada. */
  hostRespawnDeadPlayers(baseSpawn) {
    if (!this.room.isHost) return;
    let i = 0;
    for (const p of this.room.players) {
      if (p.status !== 'dead') continue;
      p.status = 'alive';
      p.downTimer = 0;
      const ang = (i++ * Math.PI) / 2;
      const sx = Number(((baseSpawn?.x ?? 0) + Math.cos(ang) * 2).toFixed(2));
      const sz = Number(((baseSpawn?.z ?? 0) + Math.sin(ang) * 2).toFixed(2));
      const yaw = baseSpawn?.yaw ?? 0;
      const frac = CONFIG.coop.respawnHealthFrac;
      if (p.id === this.room.localId) {
        this.localStatus = 'alive';
        this.downTimer = 0;
        this.onLocalRespawn?.({ x: sx, z: sz, yaw, healthFrac: frac });
      } else {
        const rp = this.remotes.get(p.id);
        if (rp) rp.status = 'alive';
        this.room.broadcastHost(MSG.PLAYER_RESPAWN, { targetId: p.id, x: sx, z: sz, yaw, healthFrac: frac }, { reliable: true });
      }
      const msgTxt = `${p.name} ha vuelto al combate`;
      this.onTeamMessage?.(msgTxt, '#7dff6a');
      this.room.broadcastHost(MSG.TEAM_MSG, { text: msgTxt, color: '#7dff6a' }, { reliable: true });
    }
  }

  _checkAllDownedOrDead() {
    if (!this.room.isHost || this._gameOverSent || this.room.status !== 'playing') return;
    if (!this.room.players.length) return;
    const anyAlive = this.room.players.some((p) => p.status === 'alive');
    if (!anyAlive) {
      this._gameOverSent = true;
      const wave = this.sys?.waves?.wave ?? 0;
      const durationS = Math.max(1, Math.round(this.sys?.getRunTime?.() ?? 0));
      const kills = this.totalKills;
      const coins = this.totalCoins;
      const coinsLost = this.totalCoinsLost;
      const teamBestCombo = Math.min(kills, this.teamCombo.best);
      const score = computeCoopTeamScore({ kills, wave, bestCombo: teamBestCombo, coins });
      const peakPlayers = Math.min(4, Math.max(1, this.squadTracker.peakPlayers));
      const activePlayersAtEnd = this.room.players.length;
      const tamano = Math.min(4, Math.max(2, peakPlayers));
      const timeWithTwoPlus = Math.round(this.squadTracker.timeWithTwoPlus);
      const contributions = this.squadTracker.getContributions();
      const payload = {
        runId: this.room.currentRunId,
        wave,
        durationS,
        reason: 'squad_down',
        teamBestCombo,
        kills,
        coins,
        coinsLost,
        score,
        peakPlayers,
        activePlayersAtEnd,
        timeWithTwoPlus,
        tamano,
        mapa: this.sys?.getMapKey?.() ?? 'outpost',
        contributions,
      };
      this.lastSquadResult = { ...payload, bestCombo: teamBestCombo };
      this.room.broadcastHost(MSG.GAME_OVER, payload, { reliable: true });
      this.onGameOver?.(payload);
    }
  }

  /** Actualiza cuentas atrás de derribo, reanimación y combo grupal (anfitrión). */
  _updateHostStates(dt, localPlayer) {
    // Combo grupal
    if (this.teamCombo.count > 0) {
      this.teamCombo.timer -= dt;
      if (this.teamCombo.timer <= 0) {
        this.teamCombo.count = 0;
        this.teamCombo.tier = 0;
        this.teamCombo.timer = 0;
        this.room.broadcastHost(MSG.TEAM_COMBO, {
          count: 0, tier: 0, timer: 0, maxTimer: CONFIG.coop.teamCombo.window,
        }, { reliable: false });
      }
    }

    // Reanimación en curso (quién mantiene E cerca de un derribado)
    const reviverByTarget = new Map();
    if (this.localStatus === 'alive' && this.revivingTargetId) {
      const tgt = this.remotes.get(this.revivingTargetId);
      if (tgt && tgt.status === 'downed' &&
          Math.hypot(tgt.curPos.x - localPlayer.position.x, tgt.curPos.z - localPlayer.position.z) <= CONFIG.coop.reviveRange + 0.8) {
        reviverByTarget.set(this.revivingTargetId, this.room.localId);
      }
    }
    for (const rp of this.remotes.values()) {
      if (rp.status !== 'alive' || !rp.revivingId) continue;
      const tgtPos = rp.revivingId === this.room.localId ? localPlayer.position : this.remotes.get(rp.revivingId)?.curPos;
      const tgtStatus = rp.revivingId === this.room.localId ? this.localStatus : this.remotes.get(rp.revivingId)?.status;
      if (tgtPos && tgtStatus === 'downed' &&
          Math.hypot(tgtPos.x - rp.curPos.x, tgtPos.z - rp.curPos.z) <= CONFIG.coop.reviveRange + 1.0) {
        reviverByTarget.set(rp.revivingId, rp.id);
      }
    }

    // Derribados: pausa el sangrado mientras alguien los reanima
    for (const p of this.room.players) {
      if (p.status !== 'downed') {
        this._reviveAccumByTarget.delete(p.id);
        continue;
      }
      const reviverId = reviverByTarget.get(p.id);
      if (reviverId) {
        const next = (this._reviveAccumByTarget.get(p.id) ?? 0) + dt;
        this._reviveAccumByTarget.set(p.id, next);
        if (next >= CONFIG.coop.reviveTime) {
          this.hostRevivePlayer(p.id, reviverId);
        }
        continue;
      }
      this._reviveAccumByTarget.set(p.id, 0);
      p.downTimer = Math.max(0, p.downTimer - dt);
      if (p.id === this.room.localId) this.downTimer = p.downTimer;
      if (p.downTimer <= 0) {
        p.status = 'dead';
        if (p.id === this.room.localId) {
          this.localStatus = 'dead';
          this.onLocalDied?.();
        } else {
          const rp = this.remotes.get(p.id);
          if (rp) rp.status = 'dead';
        }
        this.room.broadcastHost(MSG.PLAYER_DIED, { targetId: p.id }, { reliable: true });
        const msgTxt = `${p.name} ha caído en combate`;
        this.onTeamMessage?.(msgTxt, '#ff4d4d');
        this.room.broadcastHost(MSG.TEAM_MSG, { text: msgTxt, color: '#ff4d4d' }, { reliable: true });
        this._checkAllDownedOrDead();
      }
    }

    // Ruleta de equipo (temporizador de apuestas o espera tras el giro)
    this.squadTracker.tick(dt, this.room.players.length);
    const rs = this.rouletteState;
    if (rs.open) {
      if (rs.phase === 'bet') {
        rs.timer = Math.max(0, rs.timer - dt);
        rs.syncAccum += dt;
        if (rs.syncAccum >= 0.5) {
          rs.syncAccum = 0;
          this._broadcastRouletteBets();
        }
        if (rs.timer <= 0) this.hostSpinRoulette();
      } else if (rs.phase === 'summary') {
        rs.timer = Math.max(0, rs.timer - dt);
        if (rs.timer <= 0) this.hostCloseRoulette();
      }
    }

    // Transición de mapa (timeout máximo de carga para no quedar colgados)
    const mt = this.mapTransition;
    if (mt.active) {
      mt.waitT += dt;
      if (mt.waitT >= CONFIG.coop.mapLoadTimeout) {
        this.hostResumeMap();
      }
    }
  }

  // ----------------------------------------------------------- Fase 3: Host Authority
  hostAddPeerCoins(peerId, delta) {
    if (!this.room.isHost) return;
    const cur = this.peerCoins.get(peerId) ?? 0;
    this.peerCoins.set(peerId, Math.max(0, cur + delta));
    if (delta > 0) {
      this.totalCoins += Math.round(delta);
      this.squadTracker.recordStats(peerId, { coinsEarned: delta });
    }
  }

  hostRecordDamage(peerId, damage) {
    if (!this.room.isHost || damage <= 0) return;
    this.squadTracker.recordStats(peerId, { damage });
  }

  hostRecordCoinLoss(peerId, lost) {
    if (!this.room.isHost || lost <= 0) return;
    this.totalCoinsLost += Math.round(lost);
    this.squadTracker.recordStats(peerId, { coinsLost: lost });
  }

  _getHostCoins(peerId) {
    if (peerId === this.room.localId) return this.sys?.getCoins?.() ?? 0;
    return this.peerCoins.get(peerId) ?? 0;
  }

  _spendHostCoins(peerId, amount) {
    if (amount <= 0) return true;
    if (peerId === this.room.localId) {
      const ok = this.sys?.spendCoins?.(amount) ?? false;
      if (ok) this.hostRecordCoinLoss(peerId, amount);
      return ok;
    }
    const cur = this.peerCoins.get(peerId) ?? 0;
    if (cur < amount) return false;
    this.peerCoins.set(peerId, cur - amount);
    this.hostRecordCoinLoss(peerId, amount);
    return true;
  }

  // --- Tragaperras ---
  hostRequestSlot(peerId, machineId, playerPos = null) {
    if (!this.room.isHost || this.room.status !== 'playing') return false;
    const p = this.room.players.find((pl) => pl.id === peerId);
    if (!p || p.status !== 'alive') return false;
    const slots = this.sys?.slots;
    const m = slots?.findById(machineId);
    if (!m || !m.enabled || m.jammed || m.usesLeft <= 0 || m.remoteUserId) return false;

    const pos = peerId === this.room.localId ? playerPos : this.remotes.get(peerId)?.curPos;
    if (!pos || Math.hypot(pos.x - m.front.x, pos.z - m.front.z) > CONFIG.slots.interactRange + 2.5) return false;

    const cost = slots.costOf(m);
    if (!this._spendHostCoins(peerId, cost)) return false;

    m.usesLeft--;
    const prizeId = slots.rollPrize(m);
    const prize = m.theme.prizes[prizeId];
    const { symbols, tease, win } = slots.buildSymbols(prize, m);
    const seeds = [0, 1, 2].map(() => (Math.random() * 1e9) | 0);
    m.remoteUserId = peerId;
    m.remoteUserName = p.name;

    this.room.broadcastHost(MSG.SLOT_STATE, {
      machineId,
      userId: peerId,
      userName: p.name,
      busy: true,
      usesLeft: m.usesLeft,
      jammed: m.jammed,
      prizeId,
      symbols,
      tease,
      win,
      seeds,
    }, { reliable: true });

    if (peerId === this.room.localId) {
      m.remoteUserId = null;
      m.remoteUserName = '';
      slots.start(m, { prizeId, symbols, tease, win, seeds, usesLeft: m.usesLeft });
    } else {
      slots.startRemoteSpin(machineId, { userId: peerId, userName: p.name, usesLeft: m.usesLeft, jammed: m.jammed, prizeId, symbols });
      // El anfitrión programa la resolución autoritativa cuando acaben los rodillos del cliente
      const estDur = CONFIG.slots.reelStopTimes[2] + (tease ? 1.8 : 0.9);
      setTimeout(() => {
        if (this.room.status === 'playing') this.hostFinishSlot(machineId, peerId, prizeId);
      }, Math.round(estDur * 1000));
    }
    return true;
  }

  hostFinishSlot(machineId, userId, prizeId) {
    if (!this.room.isHost) return;
    const slots = this.sys?.slots;
    const m = slots?.findById(machineId);
    if (!m) return;
    m.remoteUserId = null;
    m.remoteUserName = '';
    const prize = m.theme.prizes[prizeId];
    if (prizeId === 'jam') m.jammed = true;
    this.room.broadcastHost(MSG.SLOT_STATE, {
      machineId,
      userId: null,
      userName: '',
      busy: false,
      usesLeft: m.usesLeft,
      jammed: m.jammed,
      prizeId: 'nothing',
    }, { reliable: true });

    if (!prize || prize.match === 0) return;
    const p = this.room.players.find((pl) => pl.id === userId);
    const userName = p?.name ?? 'Aliado';
    const jackpot = prize.rarity === 'legendary';
    const teamTrap = prize.rarity === 'trap' && prizeId !== 'jam';

    if (teamTrap) {
      this.onSlotTeamTrap?.(prizeId, m);
    }
    if (prize.coins && userId !== this.room.localId) {
      this.hostAddPeerCoins(userId, prize.coins);
    }

    const evPayload = {
      machineId,
      userId,
      userName,
      prizeId,
      rarity: prize.rarity,
      label: prize.label,
      jackpot,
      teamTrap,
    };
    this.room.broadcastHost(MSG.SLOT_PRIZE_EVENT, evPayload, { reliable: true });
    this.onSlotPrizeEvent?.(evPayload);
  }

  // --- Ruleta en equipo ---
  hostOpenRoulette(wave) {
    if (!this.room.isHost || this.rouletteState.open) return;
    const rs = this.rouletteState;
    rs.open = true;
    rs.phase = 'bet';
    rs.wave = wave;
    rs.timer = CONFIG.coop.rouletteBetWindow;
    rs.syncAccum = 0;
    rs.bets.clear();
    rs.readyPeers.clear();
    for (const p of this.room.players) {
      rs.bets.set(p.id, {
        id: p.id, name: p.name, color: p.color,
        betType: 'red', betNumber: 7, stake: 0, mods: [], ready: false,
      });
    }
    const openMsg = {
      wave,
      durationS: CONFIG.coop.rouletteBetWindow,
      expanded: Boolean(this.sys?.roulette?.expanded),
      jackpotMul: this.sys?.roulette?.jackpotMul ?? 1,
    };
    this.room.broadcastHost(MSG.ROULETTE_OPEN, openMsg, { reliable: true });
    this.onRouletteOpen?.(openMsg);
    this._broadcastRouletteBets();
  }

  _broadcastRouletteBets() {
    if (!this.room.isHost || !this.rouletteState.open) return;
    const msg = {
      timer: this.rouletteState.timer,
      phase: this.rouletteState.phase,
      bets: [...this.rouletteState.bets.values()],
    };
    this.room.broadcastHost(MSG.ROULETTE_BETS_SYNC, msg, { reliable: true });
    this.onRouletteBetsSync?.(msg);
  }

  _handleRouletteBet(peerId, msg) {
    const rs = this.rouletteState;
    if (!rs.open || rs.phase !== 'bet') return;
    const p = this.room.players.find((pl) => pl.id === peerId);
    if (!p) return;
    const prev = rs.bets.get(peerId);
    if (prev?.ready) return;

    const cfg = CONFIG.roulette;
    let stake = Math.max(0, Math.round(msg.stake || 0));
    const mods = Array.isArray(msg.mods) ? msg.mods : [];
    const modCost = mods.reduce((sum, id) => sum + Math.ceil(stake * (cfg.modifiers[id]?.costPct ?? 0)), 0);
    if (stake > 0) {
      if (!this._spendHostCoins(peerId, stake + modCost)) {
        stake = 0;
      }
    }
    rs.bets.set(peerId, {
      id: peerId,
      name: p.name,
      color: p.color,
      betType: msg.betType,
      betNumber: msg.betNumber,
      stake,
      mods: stake > 0 ? mods : [],
      ready: true,
    });
    this._broadcastRouletteBets();

    const allReady = this.room.players.every((pl) => rs.bets.get(pl.id)?.ready);
    if (allReady) this.hostSpinRoulette();
  }

  hostSpinRoulette() {
    const rs = this.rouletteState;
    if (!rs.open || rs.phase !== 'bet') return;
    rs.phase = 'spin';
    rs.readyPeers.clear();
    const spinData = this.sys?.roulette?.rollCoopOutcome() ?? {
      slotIndex: 0, nearMissDir: 0, wheelDelta: Math.PI * 8, relLaps: 6, trapIdx: -1,
    };
    this.room.broadcastHost(MSG.ROULETTE_SPIN, spinData, { reliable: true });
    this.onRouletteSpin?.(spinData);
    this._broadcastRouletteBets();

    const anim = CONFIG.roulette.animation;
    const dur = anim.spinDuration + (spinData.nearMissDir ? anim.nearMissExtra : 0);
    setTimeout(() => {
      if (this.rouletteState.open && this.rouletteState.phase === 'spin') {
        this.rouletteState.phase = 'summary';
        this.rouletteState.timer = CONFIG.coop.roulettePostSpinTime;
        this._broadcastRouletteBets();
      }
    }, Math.round((dur + 0.2) * 1000));
  }

  _handleRouletteReady(peerId) {
    const rs = this.rouletteState;
    if (!rs.open || rs.phase === 'bet') return;
    rs.readyPeers.add(peerId);
    const allReady = this.room.players.every((p) => rs.readyPeers.has(p.id));
    if (allReady) this.hostCloseRoulette();
  }

  hostCloseRoulette() {
    const rs = this.rouletteState;
    if (!rs.open) return;
    rs.open = false;
    this.room.broadcastHost(MSG.ROULETTE_CLOSE, {}, { reliable: true });
    this.onRouletteClose?.();
  }

  // --- Cofres de pago ---
  hostRequestPaidChest(peerId, chestIdx, playerPos = null) {
    if (!this.room.isHost || this.room.status !== 'playing') return false;
    const p = this.room.players.find((pl) => pl.id === peerId);
    if (!p || p.status !== 'alive') return false;
    const chests = this.sys?.chests;
    const chest = chests?.paidChests?.[chestIdx];
    if (!chest || chest.state !== 'idle' || chest.usesLeft <= 0) return false;

    const pos = peerId === this.room.localId ? playerPos : this.remotes.get(peerId)?.curPos;
    if (!pos || Math.hypot(pos.x - chest.worldPos.x, pos.z - chest.worldPos.z) > CONFIG.chests.interactRange + 2.5) return false;

    const cost = chest.paidCfg.cost;
    if (!this._spendHostCoins(peerId, cost)) return false;

    chest.usesLeft--;
    const weights = CONFIG.chests.paidRarityWeights[chest.paidCfg.profile] ?? CONFIG.chests.paidRarityWeights.tactical;
    const entries = Object.entries(weights);
    const tot = entries.reduce((s, [, w]) => s + w, 0);
    let r = Math.random() * tot;
    let rarity = entries[0][0];
    for (const [k, w] of entries) { r -= w; if (r <= 0) { rarity = k; break; } }

    const pool = CONFIG.chests.rewards[rarity];
    const pTot = pool.reduce((s, it) => s + it.weight, 0);
    let pr = Math.random() * pTot;
    let reward = pool[0];
    for (const it of pool) { pr -= it.weight; if (pr <= 0) { reward = it; break; } }

    if (reward.type === 'chips' && peerId !== this.room.localId) {
      this.hostAddPeerCoins(peerId, reward.amount ?? 20);
    }

    const payload = {
      chestIdx,
      claimerId: peerId,
      rarity,
      rewardType: reward.type,
      usesLeft: chest.usesLeft,
    };
    this.room.broadcastHost(MSG.PAID_CHEST_OPENED, payload, { reliable: true });
    this.onPaidChestOpened?.(payload);
    return true;
  }

  // --- Perks individuales tras jefe ---
  hostStartPerkPicks({ title = 'ELIGE UNA MEJORA', subtitle = '', rarityBoost = 1, curse = false } = {}) {
    if (!this.room.isHost) return;
    for (const p of this.room.players) {
      this._perkReqsByPeer.set(p.id, { title, subtitle, rarityBoost, curse });
      const rolled = this.onRollPerksForPeer?.(p.id, { title, subtitle, rarityBoost, curse });
      if (!rolled || !rolled.offers?.length) continue;
      this._perkFreeRerollsByPeer.set(p.id, rolled.freeRerolls ?? 0);
      const msg = {
        targetId: p.id,
        title,
        subtitle,
        offers: rolled.offers.map((o) => ({ kind: o.kind, id: o.id })),
        curse: rolled.curse ? { kind: rolled.curse.kind, id: rolled.curse.id } : null,
        freeRerolls: rolled.freeRerolls ?? 0,
      };
      if (p.id === this.room.localId) this.onPerkOffers?.(msg);
      else this.room.sendToPeer(p.id, MSG.PERK_OFFERS, msg, true);
    }
  }

  _handlePerkRerollReq(peerId) {
    const req = this._perkReqsByPeer.get(peerId) ?? { title: 'ELIGE UNA MEJORA', subtitle: '', rarityBoost: 1, curse: false };
    const free = this._perkFreeRerollsByPeer.get(peerId) ?? 0;
    if (free > 0) {
      this._perkFreeRerollsByPeer.set(peerId, free - 1);
    } else if (!this._spendHostCoins(peerId, CONFIG.perks.picker.rerollCost)) {
      return;
    }
    const rolled = this.onRollPerksForPeer?.(peerId, req);
    if (!rolled) return;
    this.room.sendToPeer(peerId, MSG.PERK_OFFERS, {
      targetId: peerId,
      title: req.title,
      subtitle: req.subtitle,
      offers: rolled.offers.map((o) => ({ kind: o.kind, id: o.id })),
      curse: null,
      freeRerolls: this._perkFreeRerollsByPeer.get(peerId) ?? 0,
    }, true);
  }

  // --- Eventos, Jefes y Cambio de mapa ---
  hostBroadcastEventStart(id, data = {}) {
    if (!this.room.isHost) return;
    this.room.broadcastHost(MSG.EVENT_START, { id, data }, { reliable: true });
  }

  hostBroadcastEventEnd(id) {
    if (!this.room.isHost) return;
    this.room.broadcastHost(MSG.EVENT_END, { id }, { reliable: true });
  }

  hostBroadcastLightning() {
    if (!this.room.isHost) return;
    this.room.broadcastHost(MSG.EVENT_LIGHTNING, {}, { reliable: false });
  }

  hostBroadcastBossTelegraph(kind, x, z, radius = 2.4, duration = 0.6) {
    if (!this.room.isHost) return;
    const msg = { kind, x: Number(x.toFixed(2)), z: Number(z.toFixed(2)), radius, duration };
    this.room.broadcastHost(MSG.BOSS_TELEGRAPH, msg, { reliable: false });
    this.onBossTelegraph?.(msg);
  }

  hostStartMapChange(mapId, nextWaveTimer) {
    if (!this.room.isHost) return;
    this.mapTransition = {
      active: true,
      mapId,
      nextWaveTimer,
      loadedPeers: new Set([this.room.localId]),
      waitT: 0,
    };
    this.room.broadcastHost(MSG.MAP_CHANGE, { mapId, nextWaveTimer }, { reliable: true });
    if (this.room.players.length <= 1) this.hostResumeMap();
  }

  _handleMapLoaded(peerId) {
    const mt = this.mapTransition;
    if (!mt.active) return;
    mt.loadedPeers.add(peerId);
    const allLoaded = this.room.players.every((p) => mt.loadedPeers.has(p.id));
    if (allLoaded) this.hostResumeMap();
  }

  hostResumeMap() {
    const mt = this.mapTransition;
    if (!mt.active) return;
    mt.active = false;
    this.room.broadcastHost(MSG.MAP_RESUME, {}, { reliable: true });
    this.onMapResume?.();
  }

  hostSendLateJoinState(peerId, { mapId, wave, waveState, timer, spawn, activeEvents = [], paidChestsUsed = [] }) {
    if (!this.room.isHost) return;
    const startChips = CONFIG.coop.lateJoinChips;
    this.peerCoins.set(peerId, startChips);
    const p = this.room.players.find((pl) => pl.id === peerId);
    if (p) {
      this.squadTracker.addMember(p);
      if (!this.remotes.has(peerId)) this.remotes.set(peerId, new RemotePlayer(this.scene, p));
    }
    this.room.sendToPeer(peerId, MSG.LATE_JOIN_STATE, {
      runId: this.room.currentRunId,
      mapId,
      difficulty: this.room.difficulty,
      wave,
      waveState,
      timer,
      startChips,
      spawn,
      activeEvents,
      paidChestsUsed,
    }, true);
    const txt = `${p?.name ?? 'Aliado'} se unió al escuadrón`;
    this.onTeamMessage?.(txt, '#7dff6a');
    this.room.broadcastHost(MSG.TEAM_MSG, { text: txt, color: '#7dff6a' }, { reliable: true });
    this._updateHostCoopScale();
  }

  // --- Pings rápidos y mensajes preestablecidos ---
  _allowPingFrom(peerId) {
    const now = performance.now();
    const last = this._lastPingByPeer.get(peerId) ?? 0;
    if (now - last < CONFIG.coop.pingCooldown * 1000) return false;
    this._lastPingByPeer.set(peerId, now);
    return true;
  }

  _pushLocalPing(senderId, msg) {
    const p = this.room.players.find((pl) => pl.id === senderId);
    this.pings.push({
      id: this._nextPingId++,
      senderId,
      senderName: p?.name ?? 'Aliado',
      color: p?.color ?? '#4fb4ff',
      kind: msg.kind,
      x: msg.x,
      y: msg.y,
      z: msg.z,
      eid: msg.eid ?? null,
      label: msg.label,
      timer: CONFIG.coop.pingDuration,
    });
    if (this.pings.length > 8) this.pings.shift();
  }

  sendPingMarker({ kind, x, y, z, eid = null, label = 'MARCA' }) {
    if (!this.room.inRoom || this.room.status !== 'playing') return;
    if (!this._allowPingFrom(this.room.localId)) return;
    const payload = {
      kind,
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      z: Number(z.toFixed(2)),
      eid,
      label,
      senderId: this.room.localId,
    };
    if (this.room.isHost) {
      this._pushLocalPing(this.room.localId, payload);
      this.room.broadcastHost(MSG.PING_MARKER, payload, { reliable: true });
    } else {
      this.room.sendToHost(MSG.PING_MARKER, payload, true);
    }
  }

  sendQuickChat(chatId) {
    if (!this.room.inRoom || this.room.status !== 'playing') return;
    if (!this._allowPingFrom(this.room.localId)) return;
    const def = CONFIG.coop.quickChats.find((c) => c.id === chatId);
    if (!def) return;
    const p = this.room.localPlayer;
    if (this.room.isHost) {
      const payload = { chatId, senderId: this.room.localId };
      this.room.broadcastHost(MSG.QUICK_CHAT, payload, { reliable: true });
      this.onQuickChat?.(payload, p?.name ?? 'Anfitrión', def.color);
    } else {
      this.room.sendToHost(MSG.QUICK_CHAT, { chatId }, true);
    }
  }

  sendSlotReq(machineId) {
    if (this.room.isHost) return this.hostRequestSlot(this.room.localId, machineId, this.sys?.player?.position);
    this.room.sendToHost(MSG.SLOT_REQ, { machineId }, true);
    return true;
  }

  sendRouletteBet(bet) {
    if (this.room.isHost) { this._handleRouletteBet(this.room.localId, bet); return; }
    this.room.sendToHost(MSG.ROULETTE_BET, bet, true);
  }

  sendRouletteReady() {
    if (this.room.isHost) { this._handleRouletteReady(this.room.localId); return; }
    this.room.sendToHost(MSG.ROULETTE_READY, {}, true);
  }

  sendPaidChestReq(chestIdx) {
    if (this.room.isHost) return this.hostRequestPaidChest(this.room.localId, chestIdx, this.sys?.player?.position);
    this.room.sendToHost(MSG.PAID_CHEST_REQ, { chestIdx }, true);
    return true;
  }

  sendPerkRerollReq() {
    if (!this.room.isHost) this.room.sendToHost(MSG.PERK_REROLL_REQ, {}, true);
  }

  sendPerkPick(kind, id) {
    if (!this.room.isHost) this.room.sendToHost(MSG.PERK_PICK, { kind, id }, true);
  }

  sendMapLoaded() {
    if (!this.room.isHost) this.room.sendToHost(MSG.MAP_LOADED, {}, true);
  }

  // ----------------------------------------------------------- mensajes entrantes
  handleMessage(senderId, msg, localPlayerPos = null) {
    if (msg.t === MSG.STATE) {
      let rp = this.remotes.get(senderId);
      if (!rp) {
        const info = this.room.players.find((p) => p.id === senderId);
        if (!info) return;
        rp = new RemotePlayer(this.scene, info);
        this.remotes.set(senderId, rp);
      }
      rp.applyState(msg, this.room.isHost);
      return;
    }

    if (msg.t === MSG.FIRE) {
      const rp = this.remotes.get(senderId);
      if (!rp) return;
      rp.triggerFire();
      const from = rp.getMuzzleWorldPosition(this._muzzleTmp);
      this._toTmp.set(msg.ox, msg.oy, msg.oz).addScaledVector(
        new THREE.Vector3(msg.dx, msg.dy, msg.dz).normalize(),
        msg.range
      );
      const dist = localPlayerPos ? from.distanceTo(localPlayerPos) : 10;
      this.onRemoteFire?.({ from: from.clone(), to: this._toTmp.clone(), color: msg.color, weaponId: msg.weaponId, dist });
      return;
    }

    // --- Mensajes solo para anfitrión ---
    if (this.room.isHost) {
      if (msg.t === MSG.SHOT_REQ) { this._handleShotReq(senderId, msg); return; }
      if (msg.t === MSG.GRENADE_REQ) { this._handleGrenadeReq(senderId, msg); return; }
      if (msg.t === MSG.LOOT_CLAIM) { this._handleLootClaim(senderId, msg); return; }
      if (msg.t === MSG.SLOT_REQ) { this.hostRequestSlot(senderId, msg.machineId); return; }
      if (msg.t === MSG.ROULETTE_BET) { this._handleRouletteBet(senderId, msg); return; }
      if (msg.t === MSG.ROULETTE_READY) { this._handleRouletteReady(senderId); return; }
      if (msg.t === MSG.PAID_CHEST_REQ) { this.hostRequestPaidChest(senderId, msg.chestIdx); return; }
      if (msg.t === MSG.PERK_REROLL_REQ) { this._handlePerkRerollReq(senderId); return; }
      if (msg.t === MSG.PERK_PICK) { return; }
      if (msg.t === MSG.MAP_LOADED) { this._handleMapLoaded(senderId); return; }
      if (msg.t === MSG.PING_MARKER) {
        if (!this._allowPingFrom(senderId)) return;
        const p = this.room.players.find((pl) => pl.id === senderId);
        const payload = { ...msg, senderId };
        this._pushLocalPing(senderId, payload);
        this.room.broadcastHost(MSG.PING_MARKER, payload, { reliable: true, excludeId: senderId });
        if (p) this.onTeamMessage?.(`📍 ${p.name}: ${msg.label}`, p.color);
        return;
      }
      if (msg.t === MSG.QUICK_CHAT) {
        if (!this._allowPingFrom(senderId)) return;
        const def = CONFIG.coop.quickChats.find((c) => c.id === msg.chatId);
        const p = this.room.players.find((pl) => pl.id === senderId);
        if (!def || !p) return;
        const payload = { chatId: msg.chatId, senderId };
        this.room.broadcastHost(MSG.QUICK_CHAT, payload, { reliable: true, excludeId: senderId });
        this.onQuickChat?.(payload, p.name, def.color);
        return;
      }
      return;
    }

    // --- Mensajes del anfitrión en el cliente ---
    switch (msg.t) {
      case MSG.WAVE_STATE:
        this.onWaveSync?.(msg);
        break;

      case MSG.ENEMIES_SNAP:
        this._applyEnemiesSnapshot(msg);
        break;

      case MSG.ENEMY_SHOOT: {
        const re = this.remoteEnemies.get(msg.eid);
        re?.soldier?.fire();
        const origin = new THREE.Vector3(msg.ox, msg.oy, msg.oz);
        const dir = new THREE.Vector3(msg.dx, msg.dy, msg.dz).normalize();
        this.sys?.bullets?.fire(origin, dir, msg.speed, msg.damage, msg.style);
        this.sys?.effects?.flashLight(origin, msg.style === 'drone' ? 0x60c0ff : 0xffa040, msg.style === 'sniper' ? 14 : 6, 0.06);
        if (localPlayerPos) this.sys?.sfx?.enemyShot(origin.distanceTo(localPlayerPos));
        break;
      }

      case MSG.ENEMY_GRENADE: {
        const t = ENEMY_TYPES[msg.typeIdx] ?? 'grenadier';
        const cfg = CONFIG.enemies.types[t]?.grenade ?? CONFIG.enemies.types.grenadier.grenade;
        this.sys?.enemyGrenades?.throw(new THREE.Vector3(msg.ox, msg.oy, msg.oz), msg.tx, msg.tz, cfg, this.sys.world);
        this.sys?.sfx?.throwGrenade();
        break;
      }

      case MSG.ENEMY_EXPLODE:
        this.sys?.effects?.explosion(new THREE.Vector3(msg.x, msg.y, msg.z), msg.radius, msg.big);
        this.sys?.sfx?.explosion(msg.big);
        break;

      case MSG.HIT_RESULT:
        if (msg.targetId === this.room.localId) {
          this.onRemoteHitResult?.(msg);
        }
        break;

      case MSG.ENEMY_KILL: {
        const re = this.remoteEnemies.get(msg.eid);
        if (re) {
          this.sys?.effects?.deathBurst(re.position, re.cfg.scale, re.cfg.uniform);
          if (re.flying) this.sys?.effects?.explosion(re.position, 1.2, false);
          this.remoteCorpses.push(re.dieAndRelease(msg.dx, msg.dz));
          this.remoteEnemies.delete(msg.eid);
        }
        if (msg.rewarded && msg.killerId === this.room.localId) {
          this.onRemoteEnemyKill?.(msg);
        }
        break;
      }

      case MSG.PLAYER_DAMAGE:
        if (msg.targetId === this.room.localId) {
          this.onPlayerDamage?.(msg.amount, msg.kx, msg.kz, msg.kforce);
        }
        break;

      case MSG.PLAYER_DOWNED: {
        const p = this.room.players.find((pl) => pl.id === msg.targetId);
        if (p) { p.status = 'downed'; p.downTimer = msg.downTimer; }
        if (msg.targetId === this.room.localId) {
          this.localStatus = 'downed';
          this.downTimer = msg.downTimer;
          this.onLocalDowned?.(msg.downTimer);
        } else {
          const rp = this.remotes.get(msg.targetId);
          if (rp) rp.status = 'downed';
        }
        break;
      }

      case MSG.PLAYER_REVIVED: {
        const p = this.room.players.find((pl) => pl.id === msg.targetId);
        if (p) { p.status = 'alive'; p.downTimer = 0; }
        const rev = this.room.players.find((pl) => pl.id === msg.reviverId);
        if (msg.targetId === this.room.localId) {
          this.localStatus = 'alive';
          this.downTimer = 0;
          this.onLocalRevived?.(msg.healthFrac, rev?.name ?? 'Aliado');
        } else {
          const rp = this.remotes.get(msg.targetId);
          if (rp) rp.status = 'alive';
        }
        break;
      }

      case MSG.PLAYER_DIED: {
        const p = this.room.players.find((pl) => pl.id === msg.targetId);
        if (p) { p.status = 'dead'; p.downTimer = 0; }
        if (msg.targetId === this.room.localId) {
          this.localStatus = 'dead';
          this.downTimer = 0;
          this.onLocalDied?.();
        } else {
          const rp = this.remotes.get(msg.targetId);
          if (rp) rp.status = 'dead';
        }
        break;
      }

      case MSG.PLAYER_RESPAWN: {
        const p = this.room.players.find((pl) => pl.id === msg.targetId);
        if (p) { p.status = 'alive'; p.downTimer = 0; }
        if (msg.targetId === this.room.localId) {
          this.localStatus = 'alive';
          this.downTimer = 0;
          this.onLocalRespawn?.(msg);
        } else {
          const rp = this.remotes.get(msg.targetId);
          if (rp) rp.status = 'alive';
        }
        break;
      }

      case MSG.COIN_DROP:
        this.sys?.coins?.drop(new THREE.Vector3(msg.x, msg.y, msg.z), msg.count, msg.value, msg.cid);
        break;

      case MSG.COIN_COLLECTED:
        this.sys?.coins?.removeByNetId(msg.cid);
        break;

      case MSG.COIN_GRANT:
        if (msg.targetId === this.room.localId) {
          this.onCoinGrant?.(msg.amount);
        }
        break;

      case MSG.LOOT_SPAWN:
        this.sys?.chests?.spawnDrop(msg.x, msg.z, msg.rarity, msg.lid);
        break;

      case MSG.LOOT_CLAIMED:
        this.sys?.chests?.openRemoteDrop(msg.lid);
        break;

      case MSG.LOOT_GRANT:
        if (msg.targetId === this.room.localId) {
          this.onLootGrant?.(msg);
        }
        break;

      case MSG.TEAM_COMBO:
        this.teamCombo.count = msg.count;
        this.teamCombo.tier = msg.tier;
        this.teamCombo.timer = msg.timer;
        this.teamCombo.maxTimer = msg.maxTimer;
        this.teamCombo.best = Math.max(this.teamCombo.best, msg.count);
        break;

      case MSG.TEAM_MSG:
        this.onTeamMessage?.(msg.text, msg.color);
        break;

      case MSG.GAME_OVER:
        this.lastSquadResult = { ...msg, bestCombo: msg.teamBestCombo ?? 0 };
        this.onGameOver?.(msg);
        break;

      case MSG.SLOT_STATE: {
        const slots = this.sys?.slots;
        const m = slots?.findById(msg.machineId);
        if (!m) break;
        if (msg.busy) {
          if (msg.userId === this.room.localId) {
            m.remoteUserId = null;
            m.remoteUserName = '';
            this.sys?.spendCoins?.(slots.costOf(m));
            slots.start(m, {
              prizeId: msg.prizeId,
              symbols: msg.symbols,
              tease: msg.tease,
              win: msg.win,
              seeds: msg.seeds,
              usesLeft: msg.usesLeft,
            });
          } else {
            slots.startRemoteSpin(msg.machineId, msg);
          }
        } else {
          m.usesLeft = msg.usesLeft;
          m.jammed = msg.jammed;
          slots.clearRemoteUser(msg.machineId);
        }
        break;
      }

      case MSG.SLOT_PRIZE_EVENT:
        this.onSlotPrizeEvent?.(msg);
        break;

      case MSG.ROULETTE_OPEN:
        this.onRouletteOpen?.(msg);
        break;

      case MSG.ROULETTE_BETS_SYNC:
        this.onRouletteBetsSync?.(msg);
        break;

      case MSG.ROULETTE_SPIN:
        this.onRouletteSpin?.(msg);
        break;

      case MSG.ROULETTE_CLOSE:
        this.onRouletteClose?.();
        break;

      case MSG.PAID_CHEST_OPENED:
        this.onPaidChestOpened?.(msg);
        break;

      case MSG.PERK_OFFERS:
        if (msg.targetId === this.room.localId) this.onPerkOffers?.(msg);
        break;

      case MSG.EVENT_START:
        this.onEventStart?.(msg.id, msg.data);
        break;

      case MSG.EVENT_END:
        this.onEventEnd?.(msg.id);
        break;

      case MSG.EVENT_LIGHTNING:
        this.onEventLightning?.();
        break;

      case MSG.BOSS_TELEGRAPH:
        this.onBossTelegraph?.(msg);
        break;

      case MSG.MAP_CHANGE:
        this.onMapChange?.(msg);
        break;

      case MSG.MAP_RESUME:
        this.onMapResume?.();
        break;

      case MSG.PING_MARKER:
        if (msg.senderId && msg.senderId !== this.room.localId) {
          this._pushLocalPing(msg.senderId, msg);
        }
        break;

      case MSG.QUICK_CHAT: {
        const def = CONFIG.coop.quickChats.find((c) => c.id === msg.chatId);
        const p = this.room.players.find((pl) => pl.id === msg.senderId);
        if (def && p) this.onQuickChat?.(msg, p.name, def.color);
        break;
      }
    }
  }

  _applyEnemiesSnapshot(msg) {
    if (msg.seq <= this._lastSnapSeq) return;
    this._lastSnapSeq = msg.seq;
    const enemiesMgr = this.sys?.enemies;
    if (!enemiesMgr) return;

    const seen = new Set();
    for (const [eid, typeIdx, x, y, z, yaw, hp, maxHp, flags] of msg.enemies) {
      seen.add(eid);
      let re = this.remoteEnemies.get(eid);
      if (!re) {
        const typeKey = ENEMY_TYPES[typeIdx] ?? 'grunt';
        re = new RemoteEnemy(enemiesMgr, eid, typeKey);
        this.remoteEnemies.set(eid, re);
      }
      re.applySnapshot(x, y, z, yaw, hp, maxHp, flags);
    }
    for (const [eid, re] of this.remoteEnemies) {
      if (!seen.has(eid)) {
        re.dispose();
        this.remoteEnemies.delete(eid);
      }
    }
  }

  // ----------------------------------------------------------- envíos desde cliente/local
  sendLocalFire({ origin, dir, weaponId, range = 90, color = [2, 1.6, 0.9] }) {
    if (!this.room.inRoom || this.room.status !== 'playing') return;
    this.room.sendFire({
      ox: Number(origin.x.toFixed(3)),
      oy: Number(origin.y.toFixed(3)),
      oz: Number(origin.z.toFixed(3)),
      dx: Number(dir.x.toFixed(4)),
      dy: Number(dir.y.toFixed(4)),
      dz: Number(dir.z.toFixed(4)),
      range: Number(Math.min(400, Math.max(1, range)).toFixed(1)),
      weaponId,
      color,
    });
  }

  sendShotHits({ origin, dir, weaponId, hits, charge = 1, lastBullet = false }) {
    if (this.room.isHost || !this.room.inRoom || this.room.status !== 'playing') return;
    if (!hits.length) return;
    this.room.sendToHost(MSG.SHOT_REQ, {
      weaponId,
      ox: Number(origin.x.toFixed(2)),
      oy: Number(origin.y.toFixed(2)),
      oz: Number(origin.z.toFixed(2)),
      dx: Number(dir.x.toFixed(4)),
      dy: Number(dir.y.toFixed(4)),
      dz: Number(dir.z.toFixed(4)),
      hits: hits.slice(0, 24).map((h) => ({
        eid: h.eid,
        part: h.part === 'head' ? 'head' : 'body',
        hx: Number(h.point.x.toFixed(2)),
        hy: Number(h.point.y.toFixed(2)),
        hz: Number(h.point.z.toFixed(2)),
      })),
      charge: Number(charge.toFixed(2)),
      lastBullet: Boolean(lastBullet),
    }, true);
  }

  sendLaunchGrenade({ origin, dir, weaponId }) {
    if (this.room.isHost || !this.room.inRoom) return;
    this.room.sendToHost(MSG.GRENADE_REQ, {
      weaponId,
      ox: Number(origin.x.toFixed(2)),
      oy: Number(origin.y.toFixed(2)),
      oz: Number(origin.z.toFixed(2)),
      dx: Number(dir.x.toFixed(4)),
      dy: Number(dir.y.toFixed(4)),
      dz: Number(dir.z.toFixed(4)),
    }, true);
  }

  sendClaimLoot(lid) {
    if (this.room.isHost || !this.room.inRoom || lid == null) return;
    this.room.sendToHost(MSG.LOOT_CLAIM, { lid }, true);
  }

  // ----------------------------------------------------------- actualización por frame
  update(dt, player, weaponId = 'rifle', { shieldVal = 0, revivingId = null } = {}) {
    const lagged = !this.room.isHost && this.room.getHostSilenceMs() > CONFIG.coop.lagWarnMs;
    this.revivingTargetId = revivingId;

    for (let i = this.pings.length - 1; i >= 0; i--) {
      this.pings[i].timer -= dt;
      if (this.pings[i].timer <= 0) this.pings.splice(i, 1);
    }

    for (const rp of this.remotes.values()) rp.update(dt, lagged);

    // En clientes: interpolar enemigos remotos y sus cadáveres
    if (!this.room.isHost) {
      for (const re of this.remoteEnemies.values()) re.update(dt, lagged);
      const world = this.sys?.world;
      for (let i = this.remoteCorpses.length - 1; i >= 0; i--) {
        const c = this.remoteCorpses[i];
        c.vel.x *= Math.exp(-5 * dt);
        c.vel.z *= Math.exp(-5 * dt);
        c.position.x += c.vel.x * dt;
        c.position.z += c.vel.z * dt;
        if (world) world.resolveCircle(c.position, c.radius, 0, 0.5);
        if (c.soldier.updateDeath(dt)) {
          this.sys?.enemies?.releaseSoldier(c.soldier);
          this.remoteCorpses.splice(i, 1);
        }
      }
      if (this.teamCombo.count > 0) {
        this.teamCombo.timer = Math.max(0, this.teamCombo.timer - dt);
      }
      if (this.localStatus === 'downed') {
        const beingRevived = [...this.remotes.values()].some((r) => r.status === 'alive' && r.revivingId === this.room.localId);
        if (!beingRevived) this.downTimer = Math.max(0, this.downTimer - dt);
      }
    } else if (this.room.status === 'playing') {
      this._updateHostStates(dt, player);
      this._sendEnemySnapshot(dt);
    }

    if (!this.room.inRoom || this.room.status !== 'playing') return;
    this._sendAccum += dt;
    if (this._sendAccum < SEND_INTERVAL_S) return;
    this._sendAccum %= SEND_INTERVAL_S;

    const speed = Math.hypot(player.velocity.x, player.velocity.z);
    this.room.sendState({
      x: Number(player.position.x.toFixed(3)),
      y: Number(player.position.y.toFixed(3)),
      z: Number(player.position.z.toFixed(3)),
      yaw: Number(player.yaw.toFixed(4)),
      pitch: Number(player.pitch.toFixed(4)),
      crouch: Boolean(player.crouching || this.localStatus === 'downed'),
      dash: Boolean(player.dashing),
      speed: Number(speed.toFixed(2)),
      weaponId,
      status: this.localStatus,
      health: Math.round(player.health),
      maxHealth: Math.round(player.maxHealth),
      shield: Math.round(shieldVal),
      revivingId: revivingId ?? null,
    });
  }
}
