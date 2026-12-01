// =============================================================
//  Chests: cofres de botín militares (caídos de enemigos élite,
//  pesados o jefes, y cofres especiales de pago en puntos del mapa).
//   - Modelo 3D con tapa abatible, luz de rareza, haces y partículas.
//   - Animación de apertura con suspense y carta de premio revelada.
//  Todo con fichas virtuales, sin dinero real.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { getGlowTexture } from './effects.js';
import { sfx } from './audio.js';

function pickWeighted(entries) {
  const total = entries.reduce((s, [, w]) => s + Math.max(0, w), 0);
  if (total <= 0) return entries[0][0];
  let r = Math.random() * total;
  for (const [val, w] of entries) {
    r -= Math.max(0, w);
    if (r <= 0) return val;
  }
  return entries[0][0];
}

function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

// =============================================================
//  Geometrías y materiales compartidos de las cajas
// =============================================================
const SHARED = {
  olive: new THREE.MeshStandardMaterial({ color: 0x3b442b, roughness: 0.78, metalness: 0.25 }),
  steel: new THREE.MeshStandardMaterial({ color: 0x22252a, roughness: 0.55, metalness: 0.78 }),
  brass: new THREE.MeshStandardMaterial({ color: 0xc29838, roughness: 0.35, metalness: 0.85 }),
  paidTrim: new THREE.MeshStandardMaterial({ color: 0x1a1c22, roughness: 0.45, metalness: 0.8 }),
};
const SHARED_MATS = new Set(Object.values(SHARED));

// Las cajas solo tienen dos tamaños (caída / pago): sus cajas se comparten
const boxCache = new Map();
const sharedGeos = new Set();
function sharedBox(w, h, d) {
  const key = `${w.toFixed(4)}|${h.toFixed(4)}|${d.toFixed(4)}`;
  let g = boxCache.get(key);
  if (!g) {
    g = new THREE.BoxGeometry(w, h, d);
    boxCache.set(key, g);
    sharedGeos.add(g);
  }
  return g;
}

// =============================================================
//  Vista HUD de la carta del premio (no bloqueante)
// =============================================================
class ChestCardOverlay {
  constructor() {
    const root = (this.root = document.createElement('div'));
    root.className = 'chest-overlay hidden';
    root.innerHTML = `
      <div class="chest-card">
        <div class="chest-card-face chest-card-back">
          <div class="cc-rarity">SUMINISTRO MILITAR</div>
          <div class="cc-mystery">?</div>
          <div class="cc-status">DESCIFRANDO BOTÍN...</div>
          <div class="cc-charge"><div class="cc-charge-bar"></div></div>
        </div>
        <div class="chest-card-face chest-card-front">
          <div class="cc-rarity-badge"></div>
          <div class="cc-icon"></div>
          <div class="cc-title"></div>
          <div class="cc-detail"></div>
        </div>
      </div>`;
    document.body.appendChild(root);
    this.card = root.querySelector('.chest-card');
    this.backRarity = root.querySelector('.cc-rarity');
    this.chargeBar = root.querySelector('.cc-charge-bar');
    this.badge = root.querySelector('.cc-rarity-badge');
    this.icon = root.querySelector('.cc-icon');
    this.title = root.querySelector('.cc-title');
    this.detail = root.querySelector('.cc-detail');
    this.timer = 0;
    this.phase = 'idle'; // 'idle' | 'suspense' | 'reveal'
  }

  startSuspense(rarityKey, chestName, duration) {
    const r = CONFIG.chests.rarities[rarityKey];
    this.root.style.setProperty('--chest-color', r.color);
    this.root.className = `chest-overlay rarity-${rarityKey} suspense`;
    this.card.classList.remove('flipped');
    this.backRarity.textContent = `${chestName} · ${r.label}`;
    this.chargeBar.style.transition = 'none';
    this.chargeBar.style.width = '0%';
    void this.chargeBar.offsetWidth;
    this.chargeBar.style.transition = `width ${duration}s linear`;
    this.chargeBar.style.width = '100%';
    this.phase = 'suspense';
    this.timer = duration;
  }

  reveal(rarityKey, reward, detail) {
    const r = CONFIG.chests.rarities[rarityKey];
    this.root.style.setProperty('--chest-color', r.color);
    this.root.className = `chest-overlay rarity-${rarityKey} revealed`;
    this.badge.textContent = r.label;
    this.icon.textContent = reward.icon || '🎁';
    this.title.textContent = reward.label;
    this.detail.textContent = detail || '';
    this.card.classList.add('flipped');
    this.phase = 'reveal';
    this.timer = CONFIG.chests.revealTime;
  }

  update(dt) {
    if (this.phase !== 'reveal') return;
    this.timer -= dt;
    if (this.timer <= 0) {
      this.hide();
    }
  }

  hide() {
    this.phase = 'idle';
    this.root.className = 'chest-overlay hidden';
    this.card.classList.remove('flipped');
  }
}

// =============================================================
//  Caja militar 3D
// =============================================================
class SupplyCrate {
  constructor({ isPaid = false, paidCfg = null, rarity = 'common', x = 0, y = 0, z = 0, ry = 0 }, scene, world) {
    this.isPaid = isPaid;
    this.paidCfg = paidCfg;
    this.rarity = rarity;
    this.usesLeft = isPaid ? (paidCfg.usesPerWave ?? 1) : 1;
    this.state = 'idle'; // 'idle' | 'opening' | 'open' | 'fading'
    this.animT = 0;
    this.sparkAccum = 0;
    this.age = 0;
    this.velY = isPaid ? 0 : 4.2;
    this.seed = Math.random() * 10;

    const rCfg = CONFIG.chests.rarities[rarity];
    const displayColor = isPaid ? 0xffb43a : rCfg.hex;
    this.color = new THREE.Color(displayColor);

    const scale = isPaid ? 1.25 : 1.0;
    const W = 0.96 * scale;
    const H = 0.44 * scale;
    const D = 0.62 * scale;
    const lidH = 0.14 * scale;

    this.group = new THREE.Group();
    this.group.position.set(x, y, z);
    this.group.rotation.y = ry;
    scene.add(this.group);

    const addBox = (parent, w, h, d, mat, px, py, pz) => {
      const m = new THREE.Mesh(sharedBox(w, h, d), mat);
      m.position.set(px, py, pz);
      m.castShadow = m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    // Base militar
    const baseMat = isPaid ? SHARED.paidTrim : SHARED.olive;
    addBox(this.group, W, H, D, baseMat, 0, H / 2, 0);
    // Refuerzos de acero laterales y esquinas
    for (const sx of [-W * 0.48, W * 0.48]) {
      addBox(this.group, 0.06 * scale, H * 1.02, D * 1.03, SHARED.steel, sx, H / 2, 0);
    }
    // Pestillos frontales dorados
    for (const lx of [-W * 0.28, W * 0.28]) {
      addBox(this.group, 0.08 * scale, 0.14 * scale, 0.05 * scale, SHARED.brass, lx, H * 0.82, D / 2 + 0.02);
    }

    // Tira neón de rareza alrededor de la junta
    this.trimMat = new THREE.MeshBasicMaterial({
      color: this.color.clone().multiplyScalar(2.0),
      toneMapped: false,
    });
    addBox(this.group, W + 0.02, 0.035 * scale, D + 0.02, this.trimMat, 0, H - 0.02, 0);

    // Núcleo luminoso interior (visible al abrirse)
    this.coreMat = new THREE.MeshBasicMaterial({
      color: this.color.clone().multiplyScalar(2.6),
      toneMapped: false,
      transparent: true,
      opacity: 0.2,
    });
    const core = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.82, D * 0.78), this.coreMat);
    core.rotation.x = -Math.PI / 2;
    core.position.y = H + 0.004;
    this.group.add(core);

    // Tapa abatible (pivote en la parte trasera)
    this.lidPivot = new THREE.Group();
    this.lidPivot.position.set(0, H, -D / 2);
    this.group.add(this.lidPivot);
    addBox(this.lidPivot, W * 1.02, lidH, D * 1.02, baseMat, 0, lidH / 2, D / 2);
    addBox(this.lidPivot, W * 0.7, 0.03 * scale, D * 0.55, SHARED.steel, 0, lidH + 0.015, D / 2);
    addBox(this.lidPivot, W * 0.5, 0.02 * scale, 0.08 * scale, this.trimMat, 0, lidH + 0.03, D / 2);

    // Haz de luz vertical (se enciende al abrir)
    this.beamGroup = new THREE.Group();
    this.beamGroup.position.set(0, H, 0);
    this.beamGroup.visible = false;
    this.group.add(this.beamGroup);
    this.beamMat = new THREE.MeshBasicMaterial({
      color: this.color.clone().multiplyScalar(2.2),
      toneMapped: false,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beamGeo = new THREE.CylinderGeometry(0.18 * scale, 0.52 * scale, 1, 14, 1, true);
    beamGeo.translate(0, 0.5, 0);
    this.beamMesh = new THREE.Mesh(beamGeo, this.beamMat);
    this.beamGroup.add(this.beamMesh);

    // Baliza sutil para localizar cofres sin halo excesivo
    this.beaconMat = new THREE.SpriteMaterial({
      map: getGlowTexture(),
      color: displayColor,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: isPaid ? 0.2 : 0.34,
    });
    this.halo = new THREE.Sprite(this.beaconMat);
    this.halo.position.set(0, H + 0.16, 0);
    this.halo.scale.set(0.95 * scale, 0.72 * scale, 1);
    this.group.add(this.halo);

    if (!isPaid) {
      // Columna de luz delgada de localización para cofres caídos
      this.pillarMat = new THREE.MeshBasicMaterial({
        color: this.color.clone().multiplyScalar(1.4),
        toneMapped: false,
        transparent: true,
        opacity: 0.28,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      this.pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.24, 3.2, 10, 1, true).translate(0, 1.6, 0), this.pillarMat);
      this.group.add(this.pillar);
    }

    this._boxDims = { x, z, w: W + 0.1, h: H + lidH + 0.1, d: D + 0.1, ry };
    if (isPaid && world) {
      this.registerCollider(world);
    }

    this.group.updateMatrixWorld(true);
    this.worldPos = new THREE.Vector3(x, y, z);
    this.topPos = new THREE.Vector3(x, y + H + 0.2, z);
  }

  registerCollider(world) {
    if (!this.isPaid || !world) return;
    const { x, z, w, h, d, ry } = this._boxDims;
    world.addCollider(x, 0, z, w, h, d, ry, 'metal');
  }

  /** Quita el cofre de la escena y libera sus recursos. */
  dispose(scene) {
    scene.remove(this.group);
    const mats = new Set();
    this.group.traverse((o) => {
      if (o.geometry && !sharedGeos.has(o.geometry)) o.geometry.dispose();
      if (!o.material) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) mats.add(m);
    });
    for (const m of mats) if (!SHARED_MATS.has(m)) m.dispose();
  }

  setRarityColor(rarityKey) {
    this.rarity = rarityKey;
    const r = CONFIG.chests.rarities[rarityKey];
    this.color.setHex(r.hex);
    this.trimMat.color.copy(this.color).multiplyScalar(2.2);
    this.coreMat.color.copy(this.color).multiplyScalar(2.8);
    this.beamMat.color.copy(this.color).multiplyScalar(2.4);
    this.beaconMat.color.copy(this.color);
    if (this.pillarMat) this.pillarMat.color.copy(this.color).multiplyScalar(1.5);
  }

  startOpen() {
    this.state = 'opening';
    this.animT = 0;
    this.sparkAccum = 0;
    this.beamGroup.visible = true;
    this.coreMat.opacity = 0.95;
    if (this.pillar) this.pillar.visible = false;
  }

  resetPaid() {
    if (!this.isPaid) return;
    this.usesLeft = this.paidCfg.usesPerWave ?? 1;
    // Abriéndose ahora mismo: se rearma al terminar, sin cancelar el premio ya pagado
    if (this.state === 'opening') {
      this.rearmAfterOpen = true;
      return;
    }
    this.rearmAfterOpen = false;
    this.state = 'idle';
    this.animT = 0;
    this.lidPivot.rotation.x = 0;
    this.beamGroup.visible = false;
    this.coreMat.opacity = 0.2;
    this.color.setHex(0xffb43a);
    this.trimMat.color.copy(this.color).multiplyScalar(2.0);
    this.beaconMat.color.copy(this.color);
    this.beaconMat.opacity = 0.2;
  }
}

// =============================================================
//  Gestor de cofres
// =============================================================
export class ChestSystem {
  /**
   * @param {{ scene: THREE.Scene, world: import('./world.js').World, effects: import('./effects.js').Effects }} deps
   */
  constructor({ scene, world, effects }) {
    this.scene = scene;
    this.world = world;
    this.effects = effects;
    this.overlay = new ChestCardOverlay();

    this.paidChests = [];
    this.droppedChests = [];
    this.time = 0;
    this.rebuild(world);

    // Callbacks hacia main.js
    this.getCoins = () => 0;
    this.onSpend = null;  // (cost) => boolean
    this.onReward = null; // (rewardCfg, rarityKey, chest) => string (texto detalle)
  }

  /** Reconstruye los cofres de pago en los puntos del mapa activo. */
  rebuild(world = this.world) {
    this.world = world;
    for (const c of this.paidChests) c.dispose(this.scene);
    const cfgs = world?.currentMap?.spawns?.chests ?? CONFIG.chests.paidChests;
    this.paidChests = cfgs.map((cfg) =>
      new SupplyCrate({ isPaid: true, paidCfg: cfg, rarity: 'rare', x: cfg.x, y: 0, z: cfg.z, ry: cfg.ry }, this.scene, world)
    );
  }

  /** Llamado al inicio de cada oleada: rearma los cofres de pago. */
  resetPaidUses() {
    for (const c of this.paidChests) c.resetPaid();
  }

  /** Limpia cofres caídos y reinicia al empezar/terminar partida. */
  reset() {
    for (const c of this.droppedChests) c.dispose(this.scene);
    this.droppedChests.length = 0;
    for (const c of this.paidChests) c.state = 'idle'; // fin de partida: nada a medias
    this.resetPaidUses();
    this.overlay.hide();
  }

  /** ¿Hay algún cofre en plena apertura (premio aún sin entregar)? */
  get busy() {
    return this.paidChests.some((c) => c.state === 'opening') || this.droppedChests.some((c) => c.state === 'opening');
  }

  /** Entrega ya los premios de los cofres que se están abriendo (antes de cambiar de mapa). */
  resolvePending() {
    for (const c of [...this.paidChests, ...this.droppedChests]) {
      if (c.state === 'opening') c.animT = CONFIG.chests.suspenseTime;
    }
    this.update(0);
  }

  get count() { return this.droppedChests.length; }

  /** Re-registra los colisionadores de cofres de pago tras reconstruir el mapa. */
  reattachToWorld(world) {
    for (const c of this.paidChests) c.registerCollider(world);
  }

  /** Decide si un enemigo muerto suelta un cofre militar y lo instancia. */
  maybeDropFromEnemy(enemy) {
    const chance = CONFIG.chests.dropChances[enemy.type];
    if (!chance || Math.random() > chance) return null;

    const weights = CONFIG.chests.dropRarityWeights[enemy.type] ?? CONFIG.chests.dropRarityWeights.elite;
    const rarity = pickWeighted(Object.entries(weights));
    return this.spawnDrop(enemy.position.x, enemy.position.z, rarity);
  }

  /** Crea una caja de suministros en el suelo (enemigos, entregas desde el cielo). */
  spawnDrop(px, pz, rarity = 'common', lootId = null) {
    const lim = this.world.half - 1.4;
    const x = Math.max(-lim, Math.min(lim, px));
    const z = Math.max(-lim, Math.min(lim, pz));
    const crate = new SupplyCrate(
      { isPaid: false, rarity, x, y: 0.75, z, ry: Math.random() * Math.PI * 2 },
      this.scene,
      null
    );
    crate.lootId = lootId;
    this.droppedChests.push(crate);
    this.effects.confetti(crate.topPos, CONFIG.chests.rarities[rarity].hex, 14);
    return crate;
  }

  findDropById(lootId) {
    return this.droppedChests.find((c) => c.lootId === lootId) ?? null;
  }

  /** Abre visualmente una caja recogida por otro jugador en cooperativo (sin otorgar premio local). */
  openRemoteDrop(lootId) {
    const crate = this.findDropById(lootId);
    if (!crate || crate.state !== 'idle') return false;
    crate.remoteVisualOnly = true;
    crate.startOpen();
    return true;
  }

  /** Abre visualmente un cofre de pago abierto por otro jugador en cooperativo. */
  openRemotePaid(chestIdx, rarity, usesLeft) {
    const crate = this.paidChests[chestIdx];
    if (!crate || crate.state !== 'idle') return false;
    crate.remoteVisualOnly = true;
    if (typeof usesLeft === 'number') crate.usesLeft = usesLeft;
    if (rarity && CONFIG.chests.rarities[rarity]) crate.setRarityColor(rarity);
    crate.startOpen();
    const rCfg = CONFIG.chests.rarities[crate.rarity];
    this.effects.flashLight(crate.topPos, rCfg.hex, 14, 0.3);
    return true;
  }

  paidChestIndexOf(chest) {
    return this.paidChests.indexOf(chest);
  }

  /** Devuelve el cofre interactuable más cercano al jugador, o null si no hay ninguno en rango. */
  nearestInteractable(player) {
    const maxD = CONFIG.chests.interactRange;
    let best = null;
    let bestD = maxD;
    const all = [...this.droppedChests, ...this.paidChests];
    for (const c of all) {
      if (c.state !== 'idle') continue;
      if (c.isPaid && c.usesLeft <= 0) continue;
      const d = Math.hypot(player.position.x - c.worldPos.x, player.position.z - c.worldPos.z);
      if (d < bestD) {
        best = c;
        bestD = d;
      }
    }
    if (!best) return null;

    if (best.isPaid) {
      const cost = best.paidCfg.cost;
      const enough = this.getCoins() >= cost;
      return {
        chest: best,
        dist: bestD,
        canOpen: enough,
        bad: !enough,
        text: `[E] Abrir ${best.paidCfg.name} · coste: ${cost} fichas${enough ? '' : ' · FICHAS INSUFICIENTES'}`,
      };
    }

    const rLabel = CONFIG.chests.rarities[best.rarity].label;
    return {
      chest: best,
      dist: bestD,
      canOpen: true,
      bad: false,
      text: `[E] Abrir cofre militar (${rLabel})`,
    };
  }

  /** Intenta abrir un cofre interactuable. */
  interact(info, forced = null) {
    const chest = info.chest;
    if (!info.canOpen) {
      sfx.denied();
      return false;
    }
    if (chest.isPaid) {
      if (!this.onSpend?.(chest.paidCfg.cost)) {
        sfx.denied();
        return false;
      }
      if (forced && typeof forced.usesLeft === 'number') chest.usesLeft = forced.usesLeft;
      else chest.usesLeft--;
      const rarity = forced?.rarity && CONFIG.chests.rarities[forced.rarity]
        ? forced.rarity
        : pickWeighted(Object.entries(CONFIG.chests.paidRarityWeights[chest.paidCfg.profile] ?? CONFIG.chests.paidRarityWeights.tactical));
      chest.setRarityColor(rarity);
    }

    const rCfg = CONFIG.chests.rarities[chest.rarity];
    const pool = CONFIG.chests.rewards[chest.rarity];
    chest.reward = forced?.rewardType
      ? (pool.find((item) => item.type === forced.rewardType) ?? pool[0])
      : pickWeighted(pool.map((item) => [item, item.weight]));
    chest.startOpen();

    sfx.chestOpen(rCfg.tier, CONFIG.chests.suspenseTime);
    this.effects.addTrauma(0.14);
    this.effects.flashLight(chest.topPos, rCfg.hex, 18, 0.35);
    this.overlay.startSuspense(
      chest.rarity,
      chest.isPaid ? chest.paidCfg.name : 'CAJA DE SUMINISTROS',
      CONFIG.chests.suspenseTime
    );
    return true;
  }

  update(dt) {
    this.time += dt;
    this.overlay.update(dt);

    const all = [...this.paidChests, ...this.droppedChests];
    for (let i = all.length - 1; i >= 0; i--) {
      const c = all[i];
      const rCfg = CONFIG.chests.rarities[c.rarity];

      // Física de caída al soltarse de un enemigo
      if (!c.isPaid && c.group.position.y > 0) {
        c.velY -= 18 * dt;
        c.group.position.y += c.velY * dt;
        if (c.group.position.y <= 0) {
          c.group.position.y = 0;
          c.velY = Math.abs(c.velY) > 1.5 ? -c.velY * 0.3 : 0;
        }
        c.topPos.set(c.group.position.x, c.group.position.y + 0.64, c.group.position.z);
      }

      if (c.state === 'idle') {
        const pulse = 0.85 + Math.sin(this.time * 4 + c.seed) * 0.2;
        if (c.isPaid && c.usesLeft <= 0) {
          c.beaconMat.opacity = 0.06;
          c.trimMat.color.setHex(0x333333);
        } else {
          c.beaconMat.opacity = (c.isPaid ? 0.2 : 0.34) * pulse;
          if (!c.isPaid) {
            c.age += dt;
            // Parpadea en los últimos 6 segundos antes de expirar
            const rem = CONFIG.chests.dropLifetime - c.age;
            if (rem < 6 && rem > 0) {
              c.group.visible = Math.sin(this.time * 18) > -0.3;
            }
            if (rem <= 0) {
              this.removeDropped(c);
            }
          }
        }
        continue;
      }

      if (c.state === 'opening') {
        c.animT += dt;
        const susp = CONFIG.chests.suspenseTime;
        const p = Math.min(1, c.animT / susp);

        // La tapa salta y rebota abierta
        const lidP = Math.min(1, c.animT / 0.34);
        c.lidPivot.rotation.x = -1.95 * easeOutBack(lidP);

        // Haz de luz creciendo con suspense
        const h = rCfg.beamHeight * (0.25 + 0.85 * p);
        c.beamMesh.scale.set(0.85 + Math.sin(this.time * 24) * 0.12, h, 0.85 + Math.sin(this.time * 24) * 0.12);
        c.beamMat.opacity = 0.45 + 0.45 * p;
        c.beaconMat.opacity = 0.9;

        // Partículas continuas del color de la rareza
        c.sparkAccum += dt * (24 + rCfg.tier * 14);
        if (c.sparkAccum >= 1) {
          const n = Math.floor(c.sparkAccum);
          c.sparkAccum -= n;
          this.effects.confetti(c.topPos, rCfg.hex, n);
        }

        if (c.animT >= susp) {
          c.state = 'open';
          c.animT = 0;
          if (!c.remoteVisualOnly) {
            const detail = this.onReward?.(c.reward, c.rarity, c) ?? '';
            this.overlay.reveal(c.rarity, c.reward, detail);
            sfx.chestReveal(rCfg.tier);
            this.effects.addTrauma(0.2 + rCfg.tier * 0.15);
            this.effects.flashLight(c.topPos, rCfg.hex, 35 + rCfg.tier * 18, 0.55);
          }
          this.effects.confetti(c.topPos, rCfg.hex, 28 + rCfg.tier * 18);
        }
        continue;
      }

      if (c.state === 'open') {
        c.animT += dt;
        c.beamMat.opacity = Math.max(0, 0.7 * (1 - c.animT / 1.8));
        if (c.beamMat.opacity <= 0.01) c.beamGroup.visible = false;
        c.beaconMat.opacity = Math.max(0.08, 0.6 * (1 - c.animT / 2.2));
        if (!c.isPaid && c.animT > 2.6) {
          c.state = 'fading';
          c.animT = 0;
        } else if (c.isPaid && c.rearmAfterOpen && c.animT > 2.6) {
          c.state = 'idle';
          c.resetPaid();
        }
        continue;
      }

      if (c.state === 'fading') {
        c.animT += dt;
        const s = Math.max(0, 1 - c.animT / 0.5);
        c.group.scale.setScalar(s);
        if (s <= 0.01) this.removeDropped(c);
      }
    }
  }

  removeDropped(crate) {
    crate.dispose(this.scene);
    const idx = this.droppedChests.indexOf(crate);
    if (idx >= 0) this.droppedChests.splice(idx, 1);
  }
}
