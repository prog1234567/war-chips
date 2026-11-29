// =============================================================
//  main.js: crea renderer, escena y sistemas; conecta los eventos
//  entre módulos y ejecuta el bucle de juego con delta time.
// =============================================================

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { CONFIG } from './config.js';
import { Input } from './input.js';
import { World } from './world.js';
import { Player } from './player.js';
import { WeaponSystem } from './weapon.js';
import { EnemyManager, WaveManager } from './enemies.js';
import { EnemyBullets, Grenades } from './projectiles.js';
import { CoinManager } from './coins.js';
import { Effects } from './effects.js';
import { Buffs } from './buffs.js';
import { SlotSystem, RARITY_COLORS } from './slots.js';
import { RouletteSystem } from './roulette.js';
import { initAudio, sfx, music, toggleMute, changeVolume, setMasterVolume, setMusicVolume, setSfxVolume } from './audio.js';
import { Combo } from './combo.js';
import { createComboFxPass } from './postfx.js';
import { UI } from './ui.js';
import { STATES, GameStateMachine } from './gameState.js';
import { getMode } from './modes.js';
import { SaveStore, Settings, Records } from './save.js';
import { ProgressionSystem } from './progression.js';
import { ChestSystem } from './chests.js';
import { Menu } from './menu.js';
import { getMap, nextMapId, unlockedMaps } from './maps.js';

// ---------- Renderer ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setPixelRatio(Math.min(window.devicePixelRatio, CONFIG.render.maxPixelRatio));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = CONFIG.render.exposure;
renderer.shadowMap.enabled = CONFIG.render.shadows;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.getElementById('app').appendChild(renderer.domElement);

// ---------- Escena y cámara ----------
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(CONFIG.render.fogColor, CONFIG.render.fogDensity);

const camera = new THREE.PerspectiveCamera(CONFIG.player.baseFov, window.innerWidth / window.innerHeight, 0.03, 900);
scene.add(camera); // necesario porque el arma cuelga de la cámara

// ---------- Postprocesado (MSAA + SSAO + Bloom + DoF menú + Grading) ----------
let currentPreset = CONFIG.render.presets.high;
let resScale = 1.0;

const composerRT = new THREE.WebGLRenderTarget(window.innerWidth, window.innerHeight, {
  type: THREE.HalfFloatType,
  samples: currentPreset.msaa,
});
const composer = new EffectComposer(renderer, composerRT);
composer.addPass(new RenderPass(scene, camera));

const ssaoCfg = CONFIG.render.ssao;
const ssaoPass = new SSAOPass(scene, camera, window.innerWidth, window.innerHeight, ssaoCfg.kernelSize);
ssaoPass.kernelRadius = ssaoCfg.kernelRadius;
ssaoPass.minDistance = ssaoCfg.minDistance;
ssaoPass.maxDistance = ssaoCfg.maxDistance;
const _origSsaoRender = ssaoPass.render.bind(ssaoPass);
ssaoPass.render = (ren, writeBuffer, readBuffer, deltaTime, maskActive) => {
  const hiddenForSsao = [];
  scene.traverse((obj) => {
    if (!obj.visible) return;
    if (obj.isSprite || obj.isPoints || obj.userData.noSSAO || obj.material?.transparent) {
      obj.visible = false;
      hiddenForSsao.push(obj);
    }
  });
  try {
    _origSsaoRender(ren, writeBuffer, readBuffer, deltaTime, maskActive);
  } finally {
    for (let i = 0; i < hiddenForSsao.length; i++) hiddenForSsao[i].visible = true;
  }
};
composer.addPass(ssaoPass);

const bloom = CONFIG.render.bloom;
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  bloom.strength, bloom.radius, bloom.threshold
);
composer.addPass(bloomPass);

const bokehPass = new BokehPass(scene, camera, CONFIG.render.dof);
bokehPass.enabled = false;
composer.addPass(bokehPass);

const comboFx = createComboFxPass(); // grading + grano + aberración cromática + viñeta
composer.addPass(comboFx);
composer.addPass(new OutputPass()); // tone mapping ACES + conversión sRGB
const fx = { aberration: 0, vignette: 0, spike: 0, radial: 0 };

// ---------- Sistemas ----------
const input = new Input(renderer.domElement);
const world = new World(scene);
world.initEnvMap(renderer);
const effects = new Effects(scene);
const ui = new UI();
const player = new Player(camera, input);
const weapons = new WeaponSystem(camera, scene);
const enemies = new EnemyManager(scene);
const bullets = new EnemyBullets(scene);
const grenades = new Grenades(scene);
const coins = new CoinManager(scene);
const buffs = new Buffs();
const waves = new WaveManager(enemies, world, player);
const slots = new SlotSystem({ scene, world, effects, ui });
const roulette = new RouletteSystem({ effects, ui });
const chests = new ChestSystem({ scene, world, effects });
const combo = new Combo();
const comboColor = (level) => {
  const c = CONFIG.combo.levelColors;
  return c[Math.min(level, c.length - 1)];
};

// ---------- Persistencia, progresión y menú ----------
const saveStore = new SaveStore();
const settings = new Settings(saveStore);
const records = new Records(saveStore);
const progression = new ProgressionSystem(saveStore);
const menu = new Menu({ settings, records, progression });

function applyLoadoutToSystems() {
  const mods = progression.getLoadoutModifiers();
  weapons.setSkin(mods.weaponSkin);
  slots.setUnlockedMachines(mods.enabledMachines);
  roulette.setExpanded(mods.rouletteExpanded);
}
applyLoadoutToSystems();

progression.onAchievementUnlock = (ach) => {
  sfx.achievement();
  ui.pushNotification({
    kind: 'achievement',
    icon: ach.icon,
    title: ach.name,
    subtitle: ach.desc,
    reward: `+${ach.xp} XP`,
    color: '#ffd23a',
  });
};

progression.onMissionComplete = (m) => {
  sfx.achievement();
  const reward = [m.rewardXp ? `+${m.rewardXp} XP` : '', m.rewardChips ? `+${m.rewardChips} FICHAS` : '']
    .filter(Boolean)
    .join(' · ');
  ui.pushNotification({
    kind: 'mission',
    icon: '📋',
    title: m.title,
    subtitle: m.desc,
    reward,
    color: '#7dff6a',
  });
};

progression.onLevelUp = (_oldLvl, newLvl, newUnlocks) => {
  sfx.levelUp();
  ui.pushNotification({
    kind: 'level',
    icon: '★',
    title: `NIVEL ${newLvl} ALCANZADO`,
    subtitle: newUnlocks.length ? `Nuevo: ${newUnlocks.map((u) => u.name).join(', ')}` : progression.getRank(newLvl),
    reward: progression.getRank(newLvl),
    color: '#ffb43a',
  });
  applyLoadoutToSystems();
};

progression.onGrantBonusChips = (amount) => {
  if (!fsm.is(STATES.PLAYING)) return false;
  addCoins(amount);
  sfx.coin();
  return true;
};

progression.onChange = () => {
  applyLoadoutToSystems();
  menu.syncMainProfile();
};

menu.onWipeProgress = () => {
  saveStore.resetProgress({ keepSettings: true });
  progression.onProgressReset();
  applyLoadoutToSystems();
  ui.toast('PROGRESO BORRADO', '#ff6e61');
};

function applyResolution() {
  const w = window.innerWidth, h = window.innerHeight;
  const pr = Math.min(window.devicePixelRatio, currentPreset.pixelRatio) * resScale;
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h);
  composer.setPixelRatio(pr);
  composer.setSize(w, h);
  bloomPass.setSize(w, h);
  ssaoPass.setSize(w, h);
}

function applyQuality(key) {
  currentPreset = CONFIG.render.presets[key] ?? CONFIG.render.presets.high;
  resScale = 1.0;
  renderer.shadowMap.enabled = currentPreset.shadows;
  composerRT.samples = currentPreset.msaa;
  ssaoPass.enabled = currentPreset.ssao;
  bloomPass.enabled = currentPreset.bloom;
  world.setQuality(currentPreset);
  effects.setQuality(currentPreset);
  applyResolution();
}

function applySetting(key, value) {
  switch (key) {
    case 'masterVolume': setMasterVolume(value); break;
    case 'musicVolume': setMusicVolume(value); break;
    case 'sfxVolume': setSfxVolume(value); break;
    case 'sensitivity': player.sensitivityMul = value; break;
    case 'fov':
      player.baseFov = value;
      if (fsm.is(STATES.PLAYING)) {
        camera.fov = value;
        camera.updateProjectionMatrix();
      }
      break;
    case 'quality': applyQuality(value); break;
    case 'showFps': ui.setFps(value, currentFps); break;
  }
}

// ---------- Estado de la partida ----------
const fsm = new GameStateMachine(STATES.MENU);
const game = {
  mode: null, modeId: null, coins: 0, coinsEarned: 0, coinsSpent: 0, coinsLost: 0, kills: 0,
  hitStop: 0, wasCrouching: false, waitingRoulette: false, pendingRouletteWave: 0,
  mapMode: 'rotation', fixedMapId: CONFIG.maps.defaultId, startMapId: CONFIG.maps.defaultId,
  transitioning: false, debugStats: CONFIG.debug.showStats,
};
const timers = []; // acciones retrasadas: { t, fn }
const later = (t, fn) => timers.push({ t, fn });

const _tmp = new THREE.Vector3();

// =============================================================
//  Mapas: selección, reconstrucción y rotación
// =============================================================
function unlockedMapIds() {
  return unlockedMaps(progression.getLevelInfo().level).map((m) => m.id);
}

/** Mapa inicial según el modo elegido en el menú de mapas. */
function selectedStartMapId() {
  const allowed = unlockedMapIds();
  const wanted = settings.get('mapId') ?? CONFIG.maps.defaultId;
  const mode = settings.get('mapMode') ?? 'rotation';
  if (mode === 'fixed' && allowed.includes(wanted)) return wanted;
  if (allowed.includes(CONFIG.maps.defaultId)) return CONFIG.maps.defaultId;
  return allowed[0] ?? CONFIG.maps.defaultId;
}

/**
 * Reconstruye el mundo y recoloca los sistemas anclados al mapa.
 * No toca salud, armas, fichas ni combo: solo geometría y posiciones.
 */
function applyMap(mapId, { teleport = false } = {}) {
  const map = world.rebuild(mapId);
  slots.rebuild(world);
  chests.rebuild(world);
  if (teleport) player.placeAt(world.getPlayerSpawn());
  ui.setMapName(map.nombre);
  return map;
}

function nextRunMapId() {
  const allowed = unlockedMapIds();
  if (allowed.length < 2) return null;
  const order = settings.get('mapOrder') ?? CONFIG.maps.rotation.order;
  const id = nextMapId(world.currentMap.id, order, allowed);
  return id === world.currentMap.id ? null : id;
}

/** Tras la ruleta (o la pausa entre oleadas) decide si toca cambiar de mapa. */
function finishIntermission(wave) {
  if (maybeRotateMap(wave)) return;
  waves.locked = false;
  waves.timer = CONFIG.roulette.nextWaveCountdown;
  input.requestLock();
}

function maybeRotateMap(wave) {
  if (game.mapMode !== 'rotation' || !CONFIG.maps.rotation.enabled) return false;
  const every = CONFIG.maps.rotation.everyWaves;
  if (!every || wave <= 0 || wave % every !== 0) return false;
  const nextId = nextRunMapId();
  if (!nextId) return false;
  startMapTransition(nextId);
  return true;
}

/** Pantalla de carga + reconstrucción del mapa conservando la partida. */
function startMapTransition(mapId) {
  if (game.transitioning) return;
  const map = getMap(mapId);
  const tr = CONFIG.maps.transition;
  game.transitioning = true;
  waves.locked = true;
  ui.showMapLoading(map, tr);
  input.exitLock();

  later(tr.loadDelay, () => {
    // Recoge cualquier ficha suelta antes de limpiar para no perder nada en el cambio de zona
    if (coins.active.length) {
      let extra = 0;
      for (const c of coins.active) extra += c.value;
      if (extra > 0) addCoins(extra);
      coins.clear();
    }
    enemies.clear();
    bullets.clear();
    grenades.clear();
    chests.reset();
    applyMap(mapId, { teleport: true });
    waves.timer = CONFIG.maps.rotation.nextWaveCountdown;
    later(tr.holdTime, () => {
      ui.hideMapLoading();
      game.transitioning = false;
      waves.locked = false;
      if (fsm.is(STATES.PLAYING) && !roulette.isOpen) input.requestLock();
    });
  });
}

function addCoins(n) {
  game.coins += n;
  game.coinsEarned += n;
  ui.setCoins(game.coins, true);
}

function spendCoins(cost) {
  if (game.coins < cost) return false;
  game.coins -= cost;
  game.coinsSpent += cost;
  progression.recordCoinsSpent(game.coinsSpent);
  ui.spendCoins(game.coins);
  return true;
}

const damageMul = () => (buffs.has('doubleDamage') ? 2 : 1);

// =============================================================
//  Armas
// =============================================================
weapons.onFire = ({ muzzle, eject, ejectVel, inst }) => {
  effects.addTrauma(inst.def.shootTrauma * weapons.recoilMul);
  ui.kickCrosshair();
  player.addRecoil(inst.def.cameraKick * weapons.recoilMul);
  if (!inst.def.projectile) effects.ejectCasing(eject, ejectVel);
  effects.muzzleSmoke(muzzle);
  sfx.shot(inst.id);
};

// Impactos de un disparo (varios en escopeta / rifle que atraviesa)
const _hitNormal = new THREE.Vector3();
const _normalMat = new THREE.Matrix3();
weapons.onHits = (hits, dir, inst) => {
  const mul = damageMul();
  const perEnemy = new Map(); // agrupa perdigones: un número de daño por enemigo
  for (const hit of hits) {
    const data = hit.object.userData;
    if (!data.enemy) {
      if (hit.face) {
        _normalMat.getNormalMatrix(hit.object.matrixWorld);
        _hitNormal.copy(hit.face.normal).applyMatrix3(_normalMat).normalize();
      } else {
        _hitNormal.copy(dir).negate();
      }
      effects.impact(hit.point, 'world', null, _hitNormal, data.surface || 'concrete');
      const barrel = data.explosive;
      if (barrel && !barrel.exploded && world.detonateExplosive(barrel)) {
        explode(barrel.pos, barrel.radius, barrel.damage, true);
      }
      if (inst.def.splash) explode(hit.point, inst.def.splash.radius, inst.def.damage * inst.def.splash.factor * mul, false);
      continue;
    }
    const head = data.part === 'head';
    const { damage, crit } = weapons.rollDamage(inst, head, mul);
    const agg = perEnemy.get(data.enemy) || { damage: 0, head: false, crit: false, point: hit.point };
    agg.damage += damage;
    agg.head ||= head;
    agg.crit ||= crit;
    perEnemy.set(data.enemy, agg);
    effects.impact(hit.point, data.enemy.cfg.armor > 0 ? 'armor' : 'soldier', data.enemy.cfg.uniform);
  }
  for (const [enemy, a] of perEnemy) {
    const { killed, dealt } = enemies.damage(enemy, a.damage, dir.x, dir.z);
    ui.damageNumber(a.point, dealt, a.head ? 'head' : a.crit ? 'crit' : 'normal');
    ui.hitMarker(killed);
    sfx.hit(a.head || a.crit);
    if (inst.def.splash) explode(a.point, inst.def.splash.radius, inst.def.damage * inst.def.splash.factor * mul, false, enemy);
  }
};

weapons.onLaunch = (origin, dir, inst) => grenades.launch(origin, dir, inst);
weapons.onChange = () => ui.setWeapons(weapons.inventory, weapons.index);
weapons.onEmpty = () => sfx.empty();
weapons.onReload = () => sfx.reload();
weapons.onSwitch = () => sfx.switchWeapon();

grenades.onExplode = (pos, inst) => {
  explode(pos, inst.def.projectile.radius, inst.def.damage * inst.mods.damage * damageMul(), true);
};

/** Daño en área con caída por distancia. `skip` = enemigo que ya recibió el impacto directo. */
function explode(pos, radius, damage, big, skip = null) {
  effects.explosion(pos, radius, big);
  sfx.explosion(big);
  if (big) {
    const dP = player.position.distanceTo(pos);
    effects.addTrauma(Math.max(0.1, 0.9 - dP / 25));
  }
  for (const e of [...enemies.list]) {
    if (e === skip) continue;
    _tmp.set(e.position.x, e.position.y + e.height * 0.5, e.position.z);
    const d = _tmp.distanceTo(pos);
    if (d > radius + e.radius) continue;
    const f = 1 - 0.6 * Math.min(1, d / radius);
    const dx = e.position.x - pos.x, dz = e.position.z - pos.z;
    const len = Math.hypot(dx, dz) || 1;
    const { killed, dealt } = enemies.damage(e, damage * f, dx / len, dz / len);
    ui.damageNumber(_tmp, dealt, 'normal');
    if (killed) ui.hitMarker(true);
  }
}

// =============================================================
//  Enemigos
// =============================================================
enemies.onKill = (enemy) => {
  const s = enemy.cfg.scale;
  effects.deathBurst(enemy.position, s, enemy.cfg.uniform);
  effects.addTrauma(CONFIG.effects.killTrauma * Math.min(2, s));
  game.hitStop = CONFIG.effects.hitStopTime;
  game.kills++;
  sfx.kill(s);
  player.punchFov(CONFIG.combo.killFovPunch);

  // Combo: el multiplicador hace que cada ficha valga más (y brille más)
  const c = combo.registerKill();
  _tmp.set(enemy.position.x, 1.0 * s, enemy.position.z);
  const [min, max] = enemy.cfg.coins;
  coins.drop(_tmp, min + Math.floor(Math.random() * (max - min + 1)), c.multiplier);

  // Cofres de botín (élite, pesado y jefes) + progresión
  chests.maybeDropFromEnemy(enemy);
  progression.recordKill(enemy.type);
  progression.recordCombo(c.count);

  const color = comboColor(c.level);
  ui.comboPulse(c.levelUp);
  if (c.levelUp) {
    ui.comboFlash(color, CONFIG.combo.levelUpFlash);
    effects.addTrauma(CONFIG.combo.levelUpTrauma);
    sfx.comboUp(c.level);
    fx.spike = 1;
  }
  if (c.streak) {
    ui.streak(c.streak, color, c.streakIndex);
    sfx.streak(c.streakIndex);
  }
};

enemies.onLand = (enemy) => effects.landDust(enemy.position, enemy.cfg.scale);

enemies.onShoot = (origin, dir, speed, damage) => {
  bullets.fire(origin, dir, speed, damage);
  effects.flashLight(origin, 0xffa040, 6, 0.06);
  sfx.enemyShot(origin.distanceTo(player.position));
};

/** Daño al jugador desde cualquier fuente (respeta invulnerabilidad y escudo). */
function hurtPlayer(amount, knockX = 0, knockZ = 0, knockForce = 0) {
  if (buffs.has('invuln') || player.invulnerable > 0) return;
  const shield = buffs.get('shield');
  if (shield) {
    const absorbed = Math.min(shield.value, amount);
    shield.value -= absorbed;
    amount -= absorbed;
    if (shield.value <= 0) buffs.remove('shield');
    if (amount <= 0) {
      player.invulnerable = CONFIG.player.invulnerabilityTime;
      ui.shieldFlash();
      sfx.shieldHit();
      effects.addTrauma(0.2);
      return;
    }
  }
  if (!player.takeDamage(amount)) return;
  sfx.hurt();
  if (knockForce > 0) player.knockback(knockX, knockZ, knockForce);
  effects.addTrauma(CONFIG.effects.hurtTrauma);
  ui.damageFlash();
  ui.setHealth(player.health, player.maxHealth);
  if (player.isDead) finishRun('death');
}

enemies.onPlayerContact = (enemy, dirX, dirZ) => {
  hurtPlayer(enemy.meleeDamage, dirX, dirZ, CONFIG.player.knockbackForce * enemy.cfg.scale);
};

bullets.onHitPlayer = (damage) => hurtPlayer(damage);
bullets.onImpact = (pos) => effects.impact(pos, 'world');

coins.onCollect = (value) => {
  addCoins(value);
  sfx.coin();
};

player.onLand = (impact) => {
  if (impact > 7) effects.addTrauma(CONFIG.effects.landTrauma);
};

// =============================================================
//  Movimiento: dash y slide
// =============================================================
player.onDash = (dx, dz) => {
  sfx.dash();
  ui.speedLines(1, 380);
  fx.radial = 1;
  effects.addTrauma(0.15);
  effects.landDust(player.position, 0.6);
};
player.onDashReady = () => {
  sfx.dashReady();
  ui.dashReady();
};
player.onDashDenied = () => {
  sfx.empty();
  ui.dashDenied();
};
player.onSlide = () => {
  sfx.slide();
  ui.speedLines(0.6, 300);
  effects.footDust(player.position, player.velocity.x * 0.1, player.velocity.z * 0.1, 8);
};

// =============================================================
//  Tragaperras
// =============================================================
slots.getCoins = () => game.coins;
slots.onSpend = (cost) => spendCoins(cost);

/** Suelta fichas desde la bandeja de la máquina en varias tandas. */
function chipShower(machine, total, bursts = 5) {
  const per = Math.ceil(total / bursts);
  for (let i = 0; i < bursts; i++) {
    later(0.15 * i, () => coins.drop(machine.trayPoint, Math.min(per, total - per * i)));
  }
}

/** Trampa: soldados caen alrededor de la máquina. */
function ambush(machine, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 5 + Math.random() * 3;
    const lim = world.half - 1.5;
    const x = Math.max(-lim, Math.min(lim, machine.front.x + Math.cos(a) * r));
    const z = Math.max(-lim, Math.min(lim, machine.front.z + Math.sin(a) * r));
    const dx = machine.front.x - x, dz = machine.front.z - z, len = Math.hypot(dx, dz) || 1;
    later(i * 0.25, () => enemies.spawn(waves.pickType(waves.wave + 1), x, z, Math.max(1, waves.wave), dx / len, dz / len));
  }
}

/** Aplica el premio de una tirada. Devuelve el texto de detalle para la vista de la máquina. */
slots.onPrize = (id, prize, machine) => {
  const cost = machine.cfg.cost;
  const lostBet = id === 'nothing' || id === 'jam' || id === 'ambush';
  if (lostBet) game.coinsLost += cost;
  progression.recordGambleOutcome({ won: !lostBet, jackpot: id === 'jackpot' });

  switch (id) {
    case 'nothing':
      return { detail: 'La casa siempre gana...' };
    case 'refund':
      addCoins(cost);
      return { detail: `+${cost} fichas` };
    case 'chipRain': {
      const n = cost * prize.multiplier;
      chipShower(machine, n);
      return { detail: `+${n} fichas` };
    }
    case 'healSmall':
    case 'healBig': {
      const h = player.heal(prize.amount);
      ui.setHealth(player.health, player.maxHealth);
      return { detail: `+${Math.round(h)} salud` };
    }
    case 'medkit':
      player.heal(player.maxHealth);
      ui.setHealth(player.health, player.maxHealth);
      return { detail: 'Salud al máximo' };
    case 'ammo':
      weapons.refillAll();
      return { detail: 'Munición al máximo en todas las armas' };
    case 'shield':
      buffs.add('shield', CONFIG.buffs.shield.amount);
      return { detail: `Escudo de ${CONFIG.buffs.shield.amount} puntos` };
    case 'powerup': {
      const opts = ['doubleDamage', 'speed', 'invuln'];
      const b = opts[Math.floor(Math.random() * opts.length)];
      buffs.add(b);
      return { detail: `${CONFIG.buffs[b].icon} ${CONFIG.buffs[b].name} (${CONFIG.buffs[b].duration}s)` };
    }
    case 'upgrade':
      return { detail: weapons.upgradeCurrent() };
    case 'weapon':
      return { detail: weapons.giveRandom() };
    case 'jam':
      machine.jammed = true;
      return { detail: 'Se ha tragado tus fichas' };
    case 'ambush': {
      const [a, b] = prize.count;
      const n = a + Math.floor(Math.random() * (b - a + 1));
      ambush(machine, n);
      return { detail: `¡${n} hostiles caen del cielo!` };
    }
    case 'jackpot':
      weapons.give('legendary');
      player.heal(player.maxHealth);
      ui.setHealth(player.health, player.maxHealth);
      chipShower(machine, prize.chips, 10);
      return { detail: `${CONFIG.weapons.types.legendary.name} + cura total + ${prize.chips} fichas` };
  }
  return {};
};

// =============================================================
//  Cofres de botín
// =============================================================
chests.getCoins = () => game.coins;
chests.onSpend = (cost) => spendCoins(cost);
chests.onReward = (reward, rarity, chest) => {
  progression.recordChestOpen(rarity, chest.isPaid);
  switch (reward.type) {
    case 'chips': {
      const amount = reward.min + Math.floor(Math.random() * (reward.max - reward.min + 1));
      addCoins(amount);
      sfx.coin();
      return `+${amount} fichas virtuales`;
    }
    case 'heal': {
      const h = player.heal(reward.full ? player.maxHealth : reward.amount);
      ui.setHealth(player.health, player.maxHealth);
      const parts = [reward.full ? 'Salud al máximo' : `+${Math.round(h)} salud`];
      if (reward.shield) {
        buffs.add('shield', reward.shield);
        parts.push(`Escudo +${reward.shield}`);
      }
      return parts.join(' · ');
    }
    case 'ammo': {
      weapons.refillAll();
      if (reward.chips) {
        addCoins(reward.chips);
        sfx.coin();
        return `Munición al máximo + ${reward.chips} fichas`;
      }
      return 'Munición al máximo';
    }
    case 'buff': {
      buffs.add(reward.buff, reward.buff === 'shield' ? CONFIG.buffs.shield.amount : 0);
      const parts = [`${CONFIG.buffs[reward.buff].icon} ${CONFIG.buffs[reward.buff].name}`];
      if (reward.extra) {
        buffs.add(reward.extra);
        parts.push(`${CONFIG.buffs[reward.extra].icon} ${CONFIG.buffs[reward.extra].name}`);
      }
      return parts.join(' + ');
    }
    case 'upgrade': {
      const list = [];
      const count = reward.count ?? 1;
      for (let i = 0; i < count; i++) list.push(weapons.upgradeCurrent());
      if (reward.shield) {
        buffs.add('shield', reward.shield);
        list.push(`Escudo +${reward.shield}`);
      }
      return list.join(' · ');
    }
    case 'weapon': {
      const txt = weapons.giveRandom();
      if (reward.upgrade) return `${txt} + ${weapons.upgradeCurrent()}`;
      return txt;
    }
    case 'legendaryWeapon': {
      const txt = weapons.give('legendary');
      if (reward.chips) {
        addCoins(reward.chips);
        sfx.coin();
        return `${txt} + ${reward.chips} fichas`;
      }
      return txt;
    }
  }
  return '';
};

// =============================================================
//  Ruleta de campaña (entre oleadas)
// =============================================================
roulette.getCoins = () => game.coins;
roulette.onSpend = (cost) => spendCoins(cost);
roulette.onSpinResolved = ({ outcome, stake, initialStake, isDouble, jackpot }) => {
  if (outcome === 'lose' || outcome === 'bust' || outcome === 'trap') {
    game.coinsLost += isDouble ? initialStake : stake;
  }
  progression.recordRouletteOutcome({
    won: outcome === 'win' || outcome === 'prize' || outcome === 'jackpot',
    jackpot,
  });
};
roulette.onAddCoins = (n) => {
  addCoins(n);
  sfx.coin();
  ui.toast(`+${n} FICHAS`, '#f2c14e');
};
roulette.onPrize = (id, cfg) => {
  switch (id) {
    case 'heal': {
      const h = player.heal(cfg.amount);
      ui.setHealth(player.health, player.maxHealth);
      return h > 0 ? `+${Math.round(h)} salud` : 'Salud ya al máximo';
    }
    case 'ammo':
      weapons.refillAll();
      return 'Munición al máximo';
    case 'shield':
      buffs.add('shield', cfg.amount);
      return `Escudo de ${cfg.amount} pts`;
    case 'buff': {
      const opts = ['doubleDamage', 'speed', 'invuln'];
      const b = opts[Math.floor(Math.random() * opts.length)];
      buffs.add(b);
      return `${CONFIG.buffs[b].icon} ${CONFIG.buffs[b].name} (${CONFIG.buffs[b].duration}s)`;
    }
    case 'upgrade':
      return weapons.upgradeCurrent();
    case 'jackpot': {
      const wText = weapons.give(cfg.weapon);
      player.heal(player.maxHealth);
      ui.setHealth(player.health, player.maxHealth);
      return `${wText} + Cura total`;
    }
  }
  return '';
};
roulette.onTrap = (trap) => {
  waves.addNextModifier(trap);
  ui.setWaveModifier(waves.nextModifiers.labels);
  ui.toast(`☣ TRAMPA: ${trap.label}`, '#b8ff3a');
};
roulette.onHistoryChange = (h) => ui.setRouletteHistory(h);
roulette.onClose = () => {
  ui.setRouletteMode(false);
  finishIntermission(game.pendingRouletteWave || waves.wave);
};

// =============================================================
//  Oleadas
// =============================================================
waves.onWaveStart = (n, hasBoss = false) => {
  ui.setWave(n);
  const mods = waves.activeModifiers?.labels ?? [];
  ui.setWaveModifier(mods);
  const sub = mods.length
    ? `⚠ MODIFICADOR: ${mods.join(' · ')}`
    : hasBoss
      ? '⚠ ALERTA: JEFE COMANDANTE EN EL SECTOR'
      : (n === 1 ? 'Contacto en el perímetro' : 'Refuerzos enemigos en camino');
  ui.showBanner(`OLEADA ${n}`, sub);
  slots.resetUses(); // tiradas recargadas y máquinas reparadas
  chests.resetPaidUses(); // cofres de pago rearmados
  sfx.waveStart();
  music.setWave(n);
  music.setCombat(true);
};

waves.onWaveCleared = (n) => {
  ui.showBanner('OLEADA SUPERADA', `Oleada ${n} completada`);
  sfx.waveClear();
  music.setCombat(false);
  coins.attractAllCoins(); // todas las fichas del suelo vuelan hacia ti
  progression.recordWaveClear(n);
  game.pendingRouletteWave = n;
  waves.locked = true;
  if (game.mode?.roulette) {
    later(CONFIG.roulette.openDelay, () => {
      if (fsm.is(STATES.PLAYING) && waves.state === 'intermission' && waves.locked) {
        game.waitingRoulette = true;
      }
    });
  } else {
    // Sin casino: misma pausa, luego rotación de mapa o siguiente oleada.
    later(CONFIG.roulette.openDelay, () => {
      if (fsm.is(STATES.PLAYING) && waves.state === 'intermission' && waves.locked && !game.transitioning) {
        finishIntermission(n);
      }
    });
  }
};

// =============================================================
//  Flujo de la partida y máquina de estados
// =============================================================
const modeCtx = {
  world, player, weapons, enemies, bullets, grenades, coins, slots, chests, combo, buffs, effects, waves, ui,
  stats: game,
  endRun: (reason) => finishRun(reason),
};

function cleanArena() {
  player.reset();
  weapons.reset();
  enemies.clear();
  bullets.clear();
  grenades.clear();
  coins.clear();
  effects.clear();
  buffs.clear();
  waves.reset();
  slots.reset();
  chests.reset();
  roulette.reset();
  combo.reset();
  fx.aberration = fx.vignette = fx.spike = fx.radial = 0;
  music.setWave(1);
  music.setCombat(false);
  music.setBoost(0);
  ui.clearDamageNumbers();
  ui.setRouletteMode(false);
  ui.setWaveModifier([]);
  ui.setRouletteHistory([]);
  timers.length = 0;
  game.coins = 0;
  game.coinsEarned = 0;
  game.coinsSpent = 0;
  game.coinsLost = 0;
  game.kills = 0;
  game.hitStop = 0;
  game.wasCrouching = false;
  game.waitingRoulette = false;
  game.pendingRouletteWave = 0;
  game.transitioning = false;
  ui.hideMapLoading();
  ui.setHealth(player.health, player.maxHealth);
  ui.setWave(0);
  ui.setCoins(0);
}

function startRun(modeId) {
  cleanArena();
  const mods = progression.getLoadoutModifiers();
  applyLoadoutToSystems();

  game.mapMode = settings.get('mapMode') ?? 'rotation';
  game.fixedMapId = settings.get('mapId') ?? CONFIG.maps.defaultId;
  game.startMapId = selectedStartMapId();
  applyMap(game.startMapId, { teleport: false });

  player.reset(mods, world.getPlayerSpawn());
  weapons.reset(mods.startWeapon);
  progression.beginRun();

  const startChips = mods.bonusStartChips + progression.consumePendingBonusChips();
  if (startChips > 0) {
    addCoins(startChips);
    later(0.6, () => ui.toast(`+${startChips} FICHAS INICIALES`, '#f2c14e'));
  }
  ui.setHealth(player.health, player.maxHealth);

  const mode = getMode(modeId) ?? getMode(CONFIG.modes.defaultMode);
  game.mode = mode;
  game.modeId = mode.id;
  mode.start(modeCtx);
  initAudio();
  music.start();
}

function finishRun(reason = 'death') {
  if (!fsm.is(STATES.PLAYING)) return;
  const result = game.mode?.end(modeCtx, reason) ?? {
    score: 0, wave: waves.wave, kills: game.kills, coins: game.coinsEarned, coinsLost: game.coinsLost, bestCombo: combo.best,
  };
  const recordInfo = game.modeId ? records.submit(game.modeId, result) : { newBest: false };
  const progressionSummary = progression.finishRun();
  fsm.set(STATES.GAMEOVER, { result, recordInfo, progressionSummary });
}

// ---------- Menú 3D de fondo (cámara + humo + motas) ----------
let menuTime = 0;
let smokeTimer = 0;
let moteAccum = 0;
const _motePos = new THREE.Vector3();
const _camForward = new THREE.Vector3();

function updateMenuCamera(dt) {
  menuTime += dt;
  const m = CONFIG.menu;
  const a = menuTime * m.cameraSpeed;
  camera.position.set(
    Math.cos(a) * m.cameraRadius,
    m.cameraHeight + Math.sin(menuTime * 0.4) * 0.45,
    Math.sin(a) * m.cameraRadius
  );
  camera.lookAt(0, 2.2, 0);
  camera.rotation.z += Math.sin(menuTime * 0.55) * m.cameraSway;
  if (Math.abs(camera.fov - m.fov) > 0.05) {
    camera.fov += (m.fov - camera.fov) * Math.min(1, 5 * dt);
    camera.updateProjectionMatrix();
  }

  // Humo de los bidones en llamas
  const amb = world.currentMap.ambience ?? {};
  smokeTimer += dt;
  if (amb.smoke !== false && smokeTimer >= m.fireSmokeInterval) {
    smokeTimer = 0;
    for (const f of world.fires) effects.smoke(f.pos);
  }

  // Motas de polvo flotando frente a la cámara
  moteAccum += dt * (amb.motes ?? m.motesPerSecond);
  camera.getWorldDirection(_camForward);
  while (moteAccum >= 1) {
    moteAccum -= 1;
    _motePos.copy(camera.position)
      .addScaledVector(_camForward, 3 + Math.random() * 10)
      .add(new THREE.Vector3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 14));
    effects.mote(_motePos, amb.moteColor);
  }
}

// ---------- Estados ----------
fsm.on(STATES.MENU, {
  enter() {
    input.exitLock();
    progression.flushSave();
    cleanArena();
    weapons.root.visible = false;
    ui.setHudMode('hidden');
    ui.setScope(false);
    music.stop();
    menu.show('main');
  },
  exit() {
    weapons.root.visible = true;
  },
  update(dt) {
    updateMenuCamera(dt);
  },
});

fsm.on(STATES.PLAYING, {
  enter(prev, data) {
    if (prev === STATES.MENU || prev === STATES.GAMEOVER || data?.restart) {
      const modeId = data?.modeId ?? game.modeId ?? settings.get('lastMode') ?? CONFIG.modes.defaultMode;
      startRun(modeId);
    }
    menu.hideAll();
    ui.setHudMode('visible');
    music.pause(false);
    if (roulette.isOpen) {
      roulette.setHidden(false);
    } else {
      input.requestLock();
    }
  },
  update(dt) {
    updatePlaying(dt);
  },
});

fsm.on(STATES.PAUSED, {
  enter() {
    ui.setScope(false);
    ui.setHudMode('dim');
    music.pause(true);
    if (roulette.isOpen) roulette.setHidden(true);
    menu.show('pause');
  },
});

fsm.on(STATES.GAMEOVER, {
  enter(_prev, { result, recordInfo, progressionSummary } = {}) {
    input.exitLock();
    slots.reset();
    chests.reset();
    roulette.reset();
    ui.setRouletteMode(false);
    ui.setScope(false);
    ui.setHudMode('dim');
    sfx.gameOver();
    music.stop();
    menu.showGameOver(result, { ...recordInfo, progressionSummary });
  },
});

// Callbacks de menú y Pointer Lock
menu.onPlay = (modeId) => {
  initAudio();
  fsm.set(STATES.PLAYING, { modeId, restart: true });
};
menu.onResume = () => {
  initAudio();
  fsm.set(STATES.PLAYING);
};
menu.onRetry = () => {
  initAudio();
  fsm.set(STATES.PLAYING, { modeId: game.modeId, restart: true });
};
menu.onQuitToMenu = () => {
  fsm.set(STATES.MENU);
};

// Salir del Pointer Lock (ESC) pausa la partida (salvo si la ruleta liberó el ratón)
input.onLockChange = (locked) => {
  if (!locked && fsm.is(STATES.PLAYING) && !roulette.isOpen) {
    fsm.set(STATES.PAUSED);
  }
};

/** Silencio (M) y volumen (+ / -): funcionan en cualquier estado. */
function audioKeys() {
  const a = CONFIG.audio;
  if (input.consumePress(a.muteKey)) {
    ui.toast(toggleMute() ? '🔇 SONIDO DESACTIVADO' : '🔊 SONIDO ACTIVADO', '#d8d4c4');
  }
  const up = a.volumeUpKeys.some((k) => input.consumePress(k));
  const down = a.volumeDownKeys.some((k) => input.consumePress(k));
  if (up || down) {
    const v = changeVolume(up ? a.volumeStep : -a.volumeStep);
    settings.set('masterVolume', v);
    ui.toast(`🔊 VOLUMEN ${Math.round(v * 100)}%`, '#d8d4c4');
  }
}

// =============================================================
//  Depuración
// =============================================================
function debugKeys() {
  const d = CONFIG.debug;
  if (!d.enabled) return;
  if (input.consumePress(d.chipsKey)) {
    addCoins(d.chipsAmount);
    ui.toast(`DEBUG: +${d.chipsAmount} fichas`, '#f2c14e');
  }
  if (input.consumePress(d.forcePrizeKey)) {
    const id = slots.cycleForcedPrize();
    const p = id && CONFIG.slots.prizes[id];
    ui.toast(id ? `DEBUG: próxima tirada → ${p.label}` : 'DEBUG: premio aleatorio', id ? RARITY_COLORS[p.rarity] : '#ccc');
  }
  if (input.consumePress(d.clearWaveKey)) {
    addCoins(d.chipsAmount);
    if (!roulette.isOpen && !slots.busy) {
      waves.forceClear();
      ui.toast(`DEBUG: Oleada completada (+${d.chipsAmount} fichas)`, '#00f0ff');
    } else {
      ui.toast(`DEBUG: +${d.chipsAmount} fichas`, '#f2c14e');
    }
  }
  if (input.consumePress(d.nextMapKey)) {
    if (game.transitioning || slots.busy || roulette.isOpen) {
      ui.toast('DEBUG: espera a terminar la interacción', '#ff6e61');
    } else {
      const id = nextMapId(world.currentMap.id, 'fixed');
      applyMap(id, { teleport: true });
      waves.locked = false;
      if (game.debugStats) {
        const info = renderer.info;
        ui.setDebugStats(
          `GEO ${info.memory.geometries} · TEX ${info.memory.textures} · CALLS ${info.render.calls} · TRI ${info.render.triangles}`
        );
      }
      ui.toast(`DEBUG: ZONA → ${world.currentMap.nombre}`, '#00f0ff');
    }
  }
  if (input.consumePress(d.statsKey)) {
    game.debugStats = !game.debugStats;
    if (!game.debugStats) ui.setDebugStats(null);
    ui.toast(`DEBUG: contador ${game.debugStats ? 'ON' : 'OFF'}`, '#d8d4c4');
  }
}

// =============================================================
//  Bucle de juego
// =============================================================
const clock = new THREE.Clock();

function updatePlaying(dt) {
  // Hit-stop: al matar, el juego se ralentiza unos milisegundos
  let gameDt = dt;
  if (game.hitStop > 0) {
    game.hitStop -= dt;
    gameDt *= CONFIG.effects.hitStopScale;
  }

  debugKeys();

  // Abrir la ruleta cuando termine el retraso y no haya tragaperras en marcha
  if (game.waitingRoulette && !slots.busy && !roulette.isOpen) {
    game.waitingRoulette = false;
    ui.setRouletteMode(true);
    input.exitLock();
    roulette.open(game.pendingRouletteWave);
  }

  // ESC mientras la ruleta está abierta (pausa sin bloquear el puntero)
  if (roulette.isOpen && !roulette.spinning && input.consumePress('Escape')) {
    fsm.set(STATES.PAUSED);
    return;
  }

  // Mientras juegas a la tragaperras, la ruleta o cambias de mapa: no te mueves ni disparas
  const busy = slots.busy || roulette.isOpen || game.transitioning;
  player.inputEnabled = !busy;
  player.focus = slots.focusPoint;
  player.zoomFov = slots.busy ? 50 : weapons.zoomFov;
  player.speedMul = buffs.has('speed') ? CONFIG.buffs.speed.multiplier : 1;

  player.update(gameDt, world);

  // Agachado: más precisión y menos retroceso
  const crouch = CONFIG.movement.crouch;
  weapons.spreadMul = player.crouching ? crouch.spreadMultiplier : 1;
  weapons.recoilMul = player.crouching ? crouch.recoilMultiplier : 1;
  ui.crouchAim = player.crouching;
  if (player.crouching !== game.wasCrouching) {
    game.wasCrouching = player.crouching;
    if (!player.sliding) sfx.crouch();
  }
  // Polvo en el suelo durante el slide y estela del dash
  if ((player.sliding && player.onGround) || player.dashing) {
    const sp = Math.hypot(player.velocity.x, player.velocity.z) || 1;
    effects.footDust(player.position, player.velocity.x / sp, player.velocity.z / sp, player.dashing ? 3 : 1);
  }

  _rayTargets.length = 0;
  for (let i = 0; i < enemies.bodies.length; i++) _rayTargets.push(enemies.bodies[i]);
  for (let i = 0; i < world.solidMeshes.length; i++) _rayTargets.push(world.solidMeshes[i]);
  weapons.update(gameDt, input, _rayTargets, player, !busy);
  enemies.update(gameDt, player, world);
  if (!fsm.is(STATES.PLAYING)) return; // el contacto puede haber matado al jugador
  bullets.update(gameDt, player, world);
  if (!fsm.is(STATES.PLAYING)) return;
  grenades.update(gameDt, world, enemies);
  coins.update(gameDt, player);
  game.mode?.update(gameDt, modeCtx);
  slots.update(dt, player, input, { managePrompt: false });
  chests.update(dt);
  roulette.update(dt);
  buffs.update(gameDt);

  // Interacción unificada con [E]: elige el cofre o tragaperras más cercano
  if (!busy) {
    const chestInfo = chests.nearestInteractable(player);
    const slotInfo = slots.nearestInteractable(player);
    const useChest = chestInfo && (!slotInfo || chestInfo.dist <= slotInfo.dist);
    const activePrompt = useChest ? chestInfo : slotInfo;
    ui.showPrompt(activePrompt?.text ?? null, activePrompt?.bad ?? false);
    if (activePrompt && input.consumePress('KeyE')) {
      if (useChest) {
        if (!chests.interact(chestInfo)) ui.shakePrompt();
      } else {
        slots.interact(slotInfo);
      }
    }
  } else if (!roulette.isOpen) {
    ui.showPrompt(null);
  }

  for (let i = timers.length - 1; i >= 0; i--) {
    timers[i].t -= gameDt;
    if (timers[i].t <= 0) {
      const t = timers.splice(i, 1)[0];
      t.fn();
    }
  }

  // --- Combo (se congela durante tragaperras, ruleta o cambio de mapa) ---
  const ended = !busy ? combo.update(gameDt) : 0;
  if (ended) {
    ui.comboEnd(ended);
    if (ended >= 3) sfx.comboLost();
  }
  const lvl = combo.active ? combo.level : 0;
  ui.setCombo(combo, comboColor(lvl));
  music.setBoost(lvl);
  updateComboFx(dt, lvl);

  // --- HUD ---
  ui.setDash(player.dashCharge);
  ui.setStance(player.crouching, player.sliding);
  const w = weapons.current;
  ui.setAmmo(w.mag, weapons.magSize(w), w.reserve, weapons.reloading ? 1 - weapons.reloadT / w.def.reloadTime : null);
  ui.setScope(weapons.aiming);
  ui.setBuffs(buffs.list());
}

/** Aberración cromática, viñeta y grano cinematográfico (suavizados). */
const _tint = new THREE.Color();
const _rayTargets = [];
const _sunScreen = new THREE.Vector3();
function updateComboFx(dt, level) {
  const c = CONFIG.combo;
  const pfx = CONFIG.render.postfx;
  const steps = Math.max(0, level - c.fxFromLevel + 1);
  const targetAb = Math.min(c.maxAberration, steps * c.aberrationPerLevel);
  const targetVig = Math.min(c.maxVignette, steps * c.vignettePerLevel);
  const k = Math.min(1, 4 * dt);
  fx.aberration += (targetAb - fx.aberration) * k;
  fx.vignette += (targetVig - fx.vignette) * k;
  fx.spike = Math.max(0, fx.spike - dt * 3); // pico breve al subir de nivel
  comboFx.uniforms.aberration.value = pfx.baseAberration + fx.aberration + fx.spike * 0.012;
  comboFx.uniforms.vignette.value = pfx.baseVignette + fx.vignette + fx.spike * 0.2;
  comboFx.uniforms.tint.value.copy(_tint.set(comboColor(level)));
  comboFx.uniforms.uTime.value += dt;
  // Desenfoque radial breve del dash
  fx.radial = Math.max(0, fx.radial - dt / (CONFIG.movement.dash.duration + 0.15));
  comboFx.uniforms.radialBlur.value = fx.radial * CONFIG.movement.dash.radialBlur;
}

let fpsAccum = 0;
let fpsFrames = 0;
let currentFps = 60;
let dynTimer = 0;
let debugAccum = 0;

function updateAtmosphere(dt) {
  if (fsm.is(STATES.MENU)) return; // el menú ya emite humo y motas en updateMenuCamera
  const amb = world.currentMap.ambience ?? {};
  smokeTimer += dt;
  if (amb.smoke !== false && smokeTimer >= CONFIG.menu.fireSmokeInterval) {
    smokeTimer = 0;
    for (const f of world.fires) effects.smoke(f.pos);
  }
  moteAccum += dt * (amb.motes ?? currentPreset.motesPerSecond ?? 20);
  camera.getWorldDirection(_camForward);
  while (moteAccum >= 1) {
    moteAccum -= 1;
    _motePos.copy(camera.position)
      .addScaledVector(_camForward, 3 + Math.random() * 11)
      .add(_tmp.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 14));
    if (amb.sandstorm) {
      effects.dust.emit(
        _motePos.x, Math.max(0.2, _motePos.y), _motePos.z,
        effects._c.set(amb.moteColor ?? 0xc9b48a), 0.34,
        4.2 + Math.random() * 3.0, (Math.random() - 0.5) * 0.4, 1.8 + Math.random() * 1.5,
        1.2 + Math.random() * 0.8
      );
    } else {
      effects.mote(_motePos, amb.moteColor);
    }
    if (amb.embers && Math.random() < 0.25) {
      effects.sparks.emit(
        _motePos.x, Math.max(0.2, _motePos.y * 0.5), _motePos.z,
        effects._c.set(0xff7a2a), 0.85,
        (Math.random() - 0.5) * 0.8, 1.5 + Math.random() * 1.6, (Math.random() - 0.5) * 0.8,
        0.7 + Math.random() * 0.5
      );
    }
  }
}

function updateDynamicResolution(dt) {
  const dr = CONFIG.render.dynamicRes;
  if (!dr.enabled) return;
  dynTimer += dt;
  if (dynTimer < dr.checkInterval) return;
  dynTimer = 0;
  let next = resScale;
  if (currentFps < dr.minFps && resScale > dr.minScale) {
    next = Math.max(dr.minScale, resScale - dr.step);
  } else if (currentFps > dr.recoverFps && resScale < 1.0) {
    next = Math.min(1.0, resScale + dr.step * 0.5);
  }
  if (Math.abs(next - resScale) > 0.01) {
    resScale = next;
    applyResolution();
  }
}

function loop() {
  requestAnimationFrame(loop);
  // Limitar dt evita saltos enormes si la pestaña estuvo en segundo plano
  const rawDt = clock.getDelta();
  const dt = Math.min(rawDt, 0.05);

  fpsAccum += rawDt;
  fpsFrames++;
  if (fpsAccum >= 0.25) {
    currentFps = fpsFrames / fpsAccum;
    fpsAccum = 0;
    fpsFrames = 0;
  }
  ui.setFps(settings.get('showFps'), currentFps);
  updateDynamicResolution(rawDt);

  if (CONFIG.debug.enabled) {
    debugAccum += rawDt;
    if (debugAccum >= 0.5) {
      debugAccum = 0;
      if (game.debugStats) {
        const info = renderer.info;
        ui.setDebugStats(
          `GEO ${info.memory.geometries} · TEX ${info.memory.textures} · CALLS ${info.render.calls} · TRI ${info.render.triangles}`
        );
      }
    }
  }

  audioKeys();
  world.update(dt);
  updateAtmosphere(dt);
  fsm.update(dt);
  effects.update(dt);
  if (fsm.is(STATES.PLAYING)) effects.applyShake(camera);
  ui.update(dt, camera);
  input.endFrame();

  bokehPass.enabled = fsm.is(STATES.MENU) && Boolean(currentPreset.dof);
  if (currentPreset.godrays) {
    camera.getWorldDirection(_camForward);
    const facing = _camForward.dot(world.sunDir);
    if (facing > 0.05) {
      _sunScreen.copy(world.sunDir).multiplyScalar(400).project(camera);
      comboFx.uniforms.uSunPos.value.set(_sunScreen.x * 0.5 + 0.5, _sunScreen.y * 0.5 + 0.5);
      comboFx.uniforms.uGodrays.value = Math.min(1, facing * 1.4);
    } else {
      comboFx.uniforms.uGodrays.value = 0;
    }
  } else {
    comboFx.uniforms.uGodrays.value = 0;
  }
  composer.render();
}

// ---------- Redimensionado ----------
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  applyResolution();
});

// Arranque: aplicar opciones guardadas y entrar al menú principal
for (const [k, v] of Object.entries(settings.all())) applySetting(k, v);
settings.onChange(applySetting);
fsm.start();
loop();
