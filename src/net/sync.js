// =============================================================
//  sync.js: sincronización de jugadores en partida (15-20 Hz) y
//  representación 3D de soldados aliados con nombre flotante,
//  color propio, interpolación suave, destello y trazadores.
// =============================================================

import * as THREE from 'three';
import { SEND_RATE_HZ, MSG } from './protocol.js';

const SEND_INTERVAL_S = 1 / SEND_RATE_HZ;
const lerp = (a, b, t) => a + (b - a) * t;

function lerpAngle(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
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

  // Fondo táctico redondeado
  g.fillStyle = 'rgba(10, 12, 9, 0.8)';
  g.strokeStyle = colorHex;
  g.lineWidth = 3;
  g.beginPath();
  g.roundRect(10, 14, c.width - 20, c.height - 28, 8);
  g.fill();
  g.stroke();

  // Punto de color + nombre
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

    // Piernas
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

    // Tronco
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

    // Cabeza y casco del color del jugador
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

    // Brazos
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

    // Arma equipada (en +Z local porque el modelo mira hacia -Z al rotar con yaw de Three.js?
    // Nota: Player usa camera.rotation.y = yaw mirando hacia -Z local -> ajustamos model.rotation.y = Math.PI)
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

    // Nombre flotante
    const label = makeNameSprite(this.name, this.colorHex);
    this.nameSprite = label.sprite;
    this.nameTex = label.tex;
    this.nameMat = label.mat;
    this.root.add(this.nameSprite);

    // Estado interpolado
    this.curPos = new THREE.Vector3();
    this.targetPos = new THREE.Vector3();
    this.curYaw = 0;
    this.targetYaw = 0;
    this.curPitch = 0;
    this.targetPitch = 0;
    this.crouchT = 0;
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

  applyState(s) {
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

  update(dt) {
    const posK = 1 - Math.exp(-16 * dt);
    const rotK = 1 - Math.exp(-18 * dt);

    this.curPos.lerp(this.targetPos, posK);
    this.curYaw = lerpAngle(this.curYaw, this.targetYaw, rotK);
    this.curPitch = lerp(this.curPitch, this.targetPitch, rotK);
    this.speed = lerp(this.speed, this.targetSpeed, 1 - Math.exp(-12 * dt));
    this.crouchT = lerp(this.crouchT, this.targetCrouch ? 1 : 0, 1 - Math.exp(-14 * dt));

    this.root.position.copy(this.curPos);
    this.root.rotation.y = this.curYaw;

    // Agacharse
    this.upper.position.y = lerp(0.92, 0.62, this.crouchT);
    this.nameSprite.position.y = lerp(2.25, 1.85, this.crouchT);

    // Caminar
    const amp = Math.min(1, this.speed / 4);
    this.walkPhase += dt * (2 + this.speed * 1.6);
    const s = Math.sin(this.walkPhase);
    const c = Math.cos(this.walkPhase);

    this.legs[0].hip.rotation.x = s * 0.6 * amp + this.crouchT * 0.35;
    this.legs[1].hip.rotation.x = -s * 0.6 * amp + this.crouchT * 0.35;
    this.legs[0].knee.rotation.x = Math.max(0, c) * 0.85 * amp + this.crouchT * 0.5;
    this.legs[1].knee.rotation.x = Math.max(0, -c) * 0.85 * amp + this.crouchT * 0.5;

    // Inclinación al hacer dash + pitch de apuntado en cabeza/arma
    this.upper.rotation.x = (this.targetDash ? 0.25 : 0) - this.curPitch * 0.35;
    this.neck.rotation.x = -this.curPitch * 0.45;
    this.gun.rotation.x = -this.curPitch * 0.65;

    const sway = s * 0.05 * amp;
    const [left, right] = this.arms;
    right.shoulder.rotation.set(-1.25 + sway - this.curPitch * 0.4, 0, 0);
    right.elbow.rotation.x = -0.35;
    left.shoulder.rotation.set(-1.1 - sway - this.curPitch * 0.4, 0, 0.45);
    left.elbow.rotation.x = -0.5;

    // Retroceso y destello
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

export class CoopSync {
  /**
   * @param {{ scene: THREE.Scene, room: import('./room.js').RoomManager }} deps
   */
  constructor({ scene, room }) {
    this.scene = scene;
    this.room = room;
    this.remotes = new Map(); // peerId -> RemotePlayer
    this._sendAccum = 0;
    this._muzzleTmp = new THREE.Vector3();
    this._toTmp = new THREE.Vector3();
    this.onRemoteFire = null; // ({ from, to, color, weaponId, dist }) => void
  }

  /** Crea los avatares para los demás jugadores de la sala al empezar partida. */
  initPlayers() {
    this.clear();
    for (const p of this.room.players) {
      if (p.id === this.room.localId) continue;
      this.remotes.set(p.id, new RemotePlayer(this.scene, p));
    }
  }

  removePlayer(peerId) {
    const rp = this.remotes.get(peerId);
    if (!rp) return;
    rp.dispose();
    this.remotes.delete(peerId);
  }

  clear() {
    for (const rp of this.remotes.values()) rp.dispose();
    this.remotes.clear();
    this._sendAccum = 0;
  }

  handleMessage(senderId, msg, localPlayerPos = null) {
    if (msg.t === MSG.STATE) {
      let rp = this.remotes.get(senderId);
      if (!rp) {
        const info = this.room.players.find((p) => p.id === senderId);
        if (!info) return;
        rp = new RemotePlayer(this.scene, info);
        this.remotes.set(senderId, rp);
      }
      rp.applyState(msg);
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
      this.onRemoteFire?.({
        from: from.clone(),
        to: this._toTmp.clone(),
        color: msg.color,
        weaponId: msg.weaponId,
        dist,
      });
    }
  }

  /** Envía el disparo local al resto de jugadores. */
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

  /** Envía estado local a 20 Hz y actualiza interpolación de aliados. */
  update(dt, player, weaponId = 'rifle') {
    for (const rp of this.remotes.values()) rp.update(dt);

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
      crouch: Boolean(player.crouching),
      dash: Boolean(player.dashing),
      speed: Number(speed.toFixed(2)),
      weaponId,
    });
  }
}
