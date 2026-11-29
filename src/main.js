// =============================================================
//  main.js: crea renderer, escena y sistemas; conecta los eventos
//  entre módulos y ejecuta el bucle de juego con delta time.
// =============================================================

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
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
import { initAudio, sfx, music, toggleMute, changeVolume } from './audio.js';
import { Combo } from './combo.js';
import { createComboFxPass } from './postfx.js';
import { UI } from './ui.js';

// ---------- Renderer ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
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

// ---------- Postprocesado (bloom sutil) ----------
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = CONFIG.render.bloom;
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  bloom.strength, bloom.radius, bloom.threshold
);
composer.addPass(bloomPass);
const comboFx = createComboFxPass(); // aberración cromática + viñeta con combo alto
composer.addPass(comboFx);
composer.addPass(new OutputPass()); // tone mapping + conversión de color
const fx = { aberration: 0, vignette: 0, spike: 0, radial: 0 };

// ---------- Sistemas ----------
const input = new Input(renderer.domElement);
const world = new World(scene);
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
const combo = new Combo();
const comboColor = (level) => {
  const c = CONFIG.combo.levelColors;
  return c[Math.min(level, c.length - 1)];
};

// ---------- Estado de la partida ----------
// state: 'menu' | 'playing' | 'paused' | 'gameover'
const game = { state: 'menu', coins: 0, kills: 0, hitStop: 0 };
const timers = []; // acciones retrasadas: { t, fn }
const later = (t, fn) => timers.push({ t, fn });

const _tmp = new THREE.Vector3();

function addCoins(n) {
  game.coins += n;
  ui.setCoins(game.coins, true);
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
weapons.onHits = (hits, dir, inst) => {
  const mul = damageMul();
  const perEnemy = new Map(); // agrupa perdigones: un número de daño por enemigo
  for (const hit of hits) {
    const data = hit.object.userData;
    if (!data.enemy) {
      effects.impact(hit.point, 'world');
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
  if (player.isDead) gameOver();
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
slots.onSpend = (cost) => {
  if (game.coins < cost) return false;
  game.coins -= cost;
  ui.spendCoins(game.coins);
  return true;
};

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
//  Oleadas
// =============================================================
waves.onWaveStart = (n) => {
  ui.setWave(n);
  ui.showBanner(`OLEADA ${n}`, n === 1 ? 'Contacto en el perímetro' : 'Refuerzos enemigos en camino');
  slots.resetUses(); // tiradas recargadas y máquinas reparadas
  sfx.waveStart();
  music.setWave(n);
  music.setCombat(true);
};

waves.onWaveCleared = (n) => {
  ui.showBanner('ZONA DESPEJADA', `Oleada ${n} completada`);
  sfx.waveClear();
  music.setCombat(false);
  coins.attractAllCoins(); // todas las fichas del suelo vuelan hacia ti
  // FUTURO: aquí se abrirá la ruleta entre oleadas
  //   waves.locked = true;  → y al terminar la tirada: waves.locked = false;
};

// =============================================================
//  Flujo de la partida
// =============================================================
function resetGame() {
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
  combo.reset();
  fx.aberration = fx.vignette = fx.spike = fx.radial = 0;
  music.setWave(1);
  music.setCombat(false);
  music.setBoost(0);
  ui.clearDamageNumbers();
  timers.length = 0;
  game.coins = 0;
  game.kills = 0;
  game.hitStop = 0;
  ui.setHealth(player.health, player.maxHealth);
  ui.setWave(0);
  ui.setCoins(0);
}

function gameOver() {
  game.state = 'gameover';
  input.exitLock();
  slots.reset();
  ui.setScope(false);
  sfx.gameOver();
  music.stop();
  ui.showGameOver({ wave: waves.wave, kills: game.kills, coins: game.coins, bestCombo: combo.best });
}

// El audio solo puede arrancar tras un gesto del usuario (política de autoplay)
function startAudio() {
  initAudio();
  music.start();
}

ui.el.start.addEventListener('click', () => {
  startAudio();
  if (game.state === 'menu') resetGame();
  input.requestLock();
});

ui.el.restart.addEventListener('click', () => {
  startAudio();
  resetGame();
  input.requestLock();
});

// El estado de juego sigue al Pointer Lock (ESC = pausa)
input.onLockChange = (locked) => {
  if (locked) {
    if (game.state === 'gameover') resetGame();
    game.state = 'playing';
    ui.hideOverlays();
    music.pause(false);
  } else if (game.state === 'playing') {
    game.state = 'paused';
    ui.showStart('pause');
    music.pause(true);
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
}

// =============================================================
//  Bucle de juego
// =============================================================
const clock = new THREE.Clock();

function update(dt) {
  // Hit-stop: al matar, el juego se ralentiza unos milisegundos
  let gameDt = dt;
  if (game.hitStop > 0) {
    game.hitStop -= dt;
    gameDt *= CONFIG.effects.hitStopScale;
  }

  debugKeys();

  // Mientras juegas a la tragaperras: no te mueves ni disparas, la cámara mira la máquina
  const busy = slots.busy;
  player.inputEnabled = !busy;
  player.focus = slots.focusPoint;
  player.zoomFov = busy ? 50 : weapons.zoomFov;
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

  weapons.update(gameDt, input, [...enemies.bodies, ...world.solidMeshes], player, !busy);
  enemies.update(gameDt, player, world);
  if (game.state !== 'playing') return; // el contacto puede haber matado al jugador
  bullets.update(gameDt, player, world);
  if (game.state !== 'playing') return;
  grenades.update(gameDt, world, enemies);
  coins.update(gameDt, player);
  waves.update(gameDt);
  slots.update(dt, player, input);
  buffs.update(gameDt);

  for (let i = timers.length - 1; i >= 0; i--) {
    timers[i].t -= gameDt;
    if (timers[i].t <= 0) {
      const t = timers.splice(i, 1)[0];
      t.fn();
    }
  }

  // --- Combo ---
  const ended = combo.update(gameDt);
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
  if (waves.state === 'intermission') {
    ui.setStatus(waves.wave === 0
      ? `PRIMERA OLEADA EN ${Math.ceil(waves.timer)}`
      : `SIGUIENTE OLEADA EN ${Math.ceil(waves.timer)}`);
  } else {
    ui.setStatus(`HOSTILES: ${waves.remaining}`);
  }
}

/** Aberración cromática y viñeta según el nivel de combo (suavizadas). */
const _tint = new THREE.Color();
function updateComboFx(dt, level) {
  const c = CONFIG.combo;
  const steps = Math.max(0, level - c.fxFromLevel + 1);
  const targetAb = Math.min(c.maxAberration, steps * c.aberrationPerLevel);
  const targetVig = Math.min(c.maxVignette, steps * c.vignettePerLevel);
  const k = Math.min(1, 4 * dt);
  fx.aberration += (targetAb - fx.aberration) * k;
  fx.vignette += (targetVig - fx.vignette) * k;
  fx.spike = Math.max(0, fx.spike - dt * 3); // pico breve al subir de nivel
  comboFx.uniforms.aberration.value = fx.aberration + fx.spike * 0.012;
  comboFx.uniforms.vignette.value = fx.vignette + fx.spike * 0.2;
  comboFx.uniforms.tint.value.copy(_tint.set(comboColor(level)));
  // Desenfoque radial breve del dash
  fx.radial = Math.max(0, fx.radial - dt / (CONFIG.movement.dash.duration + 0.15));
  comboFx.uniforms.radialBlur.value = fx.radial * CONFIG.movement.dash.radialBlur;
}

function loop() {
  requestAnimationFrame(loop);
  // Limitar dt evita saltos enormes si la pestaña estuvo en segundo plano
  const dt = Math.min(clock.getDelta(), 0.05);

  audioKeys();
  world.update(dt);
  if (game.state === 'playing') update(dt);
  effects.update(dt);
  if (game.state === 'playing') effects.applyShake(camera);
  ui.update(dt, camera);
  input.endFrame();

  composer.render();
}

// ---------- Redimensionado ----------
window.addEventListener('resize', () => {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
  bloomPass.setSize(w, h);
});

// Arranque
resetGame();
ui.showStart('start');
loop();
