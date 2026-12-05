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
import { EnemyBullets, Grenades, EnemyGrenades } from './projectiles.js';
import { NavGrid } from './nav.js';
import { AIDebug } from './aiDebug.js';
import { EventDirector } from './mapEvents.js';
import { PerkSystem } from './perks.js';
import { PerkPicker } from './perkPicker.js';
import { createRewards } from './rewards.js';
import { CoinManager } from './coins.js';
import { Effects } from './effects.js';
import { Buffs } from './buffs.js';
import { PlayerShield, shieldAmount } from './shield.js';
import { SlotSystem, RARITY_COLORS } from './slots.js';
import { RouletteSystem } from './roulette.js';
import { initAudio, sfx, music, toggleMute, changeVolume, setMasterVolume, setMusicVolume, setSfxVolume, setAudioSuspended } from './audio.js';
import { Combo } from './combo.js';
import { createComboFxPass } from './postfx.js';
import { UI } from './ui.js';
import { STATES, GameStateMachine } from './gameState.js';
import { getMode } from './modes.js';
import { SaveStore, Settings, Records } from './save.js';
import { ProgressionSystem } from './progression.js';
import { ChestSystem } from './chests.js';
import { Menu } from './menu.js';
import { applyI18n } from './i18n/index.js';
import { getMap, nextMapId, unlockedMaps, pickStartMap } from './maps.js';
import { ErrorReporter } from './errors.js';
import { buildSquadReportPayload } from './net/squadReport.js';
import { PerfPanel } from './perfPanel.js';
import { AutoTest } from './autotest.js';
import { OnlineUI } from './online/ui.js';
import { RoomManager } from './net/room.js';
import { StoryTrailer } from './story/trailer.js';
import { storyMode } from './story/storyMode.js';
import { getChapter } from './story/chapters/index.js';
import { setEnemyContrast } from './soldier.js';
import { CoopSync, computeCoopScaling } from './net/sync.js';
import { MSG } from './net/protocol.js';
import { CoopLobbyUI } from './coopLobby.js';

// Ocultar pantalla de carga inicial tan pronto como el módulo principal empiece a ejecutarse
const ls = document.getElementById('loading-screen');
if (ls) ls.classList.add('hidden');
const app = document.getElementById('app');
if (app) app.style.visibility = 'visible';

// Captura global de errores: lo primero, para cubrir también la inicialización
const errors = new ErrorReporter();

// ---------- Renderer ----------
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
} catch (err) {
  errors.reportFatal('WEBGL NO DISPONIBLE',
    'Tu navegador o tu tarjeta gráfica no permiten crear un contexto WebGL 2. Activa la aceleración por hardware o prueba otro navegador.');
  throw err;
}
// EffectComposer dibuja varios pases por frame: se reinician las estadísticas a mano
// al principio de cada frame para que el panel F3 muestre el total real.
renderer.info.autoReset = false;
renderer.domElement.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  errors.reportFatal('SE HA PERDIDO EL CONTEXTO GRÁFICO',
    'El navegador ha reiniciado la tarjeta gráfica (driver, falta de memoria o demasiadas pestañas). Recarga para seguir jugando.');
});
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setPixelRatio(Math.min(window.devicePixelRatio, CONFIG.render.maxPixelRatio));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = CONFIG.render.exposure;
renderer.shadowMap.enabled = CONFIG.render.shadows;
renderer.shadowMap.type = THREE.PCFShadowMap; // PCFSoft ya no existe en three r18x (se usaba PCF igualmente)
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
world.viewCamera = camera; // la vida del mundo de la historia (humo, polvo) se orienta a la cámara
world.initEnvMap(renderer);
const effects = new Effects(scene);
const ui = new UI();
const player = new Player(camera, input);
const weapons = new WeaponSystem(camera, scene);
const enemies = new EnemyManager(scene);
const aiDebug = new AIDebug(scene);
const bullets = new EnemyBullets(scene);
const grenades = new Grenades(scene);
const enemyGrenades = new EnemyGrenades(scene);
const coins = new CoinManager(scene);
const buffs = new Buffs();
const shield = new PlayerShield(); // escudo por puntos (sin tiempo)
const waves = new WaveManager(enemies, world, player);
const slots = new SlotSystem({ scene, world, effects, ui });
const roulette = new RouletteSystem({ effects, ui });
const chests = new ChestSystem({ scene, world, effects });
const combo = new Combo();
const perks = new PerkSystem();
const perkPicker = new PerkPicker();
const director = new EventDirector({ scene, effects });
weapons.stats = perks.stats; // las mejoras afectan a cadencia, cargador, recarga, crítico...
const comboColor = (level) => {
  const c = CONFIG.combo.levelColors;
  return c[Math.min(level, c.length - 1)];
};

// ---------- Persistencia, progresión y menú ----------
const saveStore = new SaveStore();
const settings = new Settings(saveStore);
const records = new Records(saveStore);
const progression = new ProgressionSystem(saveStore);
applyI18n(); // textos con data-i18n en el idioma inicial (el menú los rehace al cambiar)
const menu = new Menu({ settings, records, progression });
// Ranking online y cuentas (Supabase). Sin configurar o sin internet, el juego funciona igual.
const online = new OnlineUI({ menu, ui });

// Cooperativo online (WebRTC P2P desacoplado; el modo en solitario no depende de esto)
const coopRoom = new RoomManager({
  account: online.account,
  defaultMapId: settings.get('mapId') ?? CONFIG.maps.defaultId,
});
const coopSync = new CoopSync({ scene, room: coopRoom });
const coopLobby = new CoopLobbyUI({
  menu,
  room: coopRoom,
  online,
  ui,
  getDefaultSpawn: (mapId) => getMap(mapId)?.spawns?.player ?? { x: 0, z: 0, yaw: 0 },
  onStartMatch: (startPayload) => {
    initAudio();
    fsm.set(STATES.PLAYING, { modeId: 'coop', restart: true, coopStart: startPayload });
  },
});
coopRoom.onGameMessage = (senderId, msg) => coopSync.handleMessage(senderId, msg, player.position);
coopRoom.onPeerLeft = (peerId, name) => coopSync.removePlayer(peerId, name);
coopRoom.isLateJoinAllowed = () => waves.state === 'intermission' && !game.transitioning && !coopSync.rouletteState.open;
coopRoom.onLateJoinPeer = (peerId) => {
  coopSync.hostSendLateJoinState(peerId, {
    mapId: world.currentMap.id,
    wave: waves.wave,
    waveState: waves.state,
    timer: waves.timer,
    spawn: world.getPlayerSpawn(),
    activeEvents: director.active.map((e) => e.id),
    paidChestsUsed: chests.paidChests.map((c, i) => (c.usesLeft <= 0 ? i : -1)).filter((i) => i >= 0),
  });
};
coopRoom.onLateJoinStart = (lateMsg) => {
  initAudio();
  fsm.set(STATES.PLAYING, { modeId: 'coop', restart: true, coopLateJoin: lateMsg });
};
const _onLobbyRoomError = coopRoom.onError;
coopRoom.onError = (code, msg) => {
  if (game.modeId === 'coop' && (fsm.is(STATES.PLAYING) || fsm.is(STATES.PAUSED))) {
    fsm.set(STATES.MENU);
    coopLobby.open('main');
    if (code === 'ANFITRION_DESCONECTADO') {
      ui.toast('⚠ El anfitrión se desconectó: la partida no puntúa para el ranking Squad.', '#ff6e61');
    }
  }
  _onLobbyRoomError?.(code, msg);
};
coopSync.onRemoteFire = ({ from, to, color, weaponId, dist }) => {
  weapons.spawnTracer(from, to, color);
  if (dist < 45) sfx.shot(weaponId);
};
coopSync.onRemoteHitResult = ({ dealt, x, y, z, kind, killed }) => {
  ui.damageNumber(new THREE.Vector3(x, y, z), dealt, kind);
  ui.hitMarker(killed);
  sfx.hit(kind === 'head' || kind === 'crit');
};
coopSync.onRemoteEnemyKill = () => {
  game.kills++;
  sfx.kill(1);
  player.punchFov(CONFIG.combo.killFovPunch);
  if (perks.hasFlag('killHeal')) healPlayer(5);
  if (perks.hasFlag('killDash')) player.dashCooldown = Math.max(0, player.dashCooldown - 1);
  const c = combo.registerKill();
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
coopSync.onPlayerDamage = (amount, kx, kz, kforce) => hurtPlayer(amount, kx, kz, kforce);
coopSync.onLocalDowned = () => {
  player.health = 0;
  player.downed = true;
  ui.setHealth(0, player.maxHealth);
  ui.toast('⚠ ESTÁS DERRIBADO · Espera reanimación', '#ff6e61');
};
coopSync.onLocalRevived = (healthFrac, reviverName) => {
  player.downed = false;
  player.health = Math.max(1, Math.round(player.maxHealth * healthFrac));
  player.invulnerable = 2.0;
  weapons.root.visible = true;
  ui.setHealth(player.health, player.maxHealth);
  ui.screenFlash('#7dff6a', 0.45, 500);
  ui.toast(`✚ Reanimado por ${reviverName}`, '#7dff6a');
  sfx.revive();
};
coopSync.onLocalDied = () => {
  player.downed = false;
  player.health = 0;
  weapons.root.visible = false;
  ui.setHealth(0, player.maxHealth);
  ui.toast('☠ HAS CAÍDO · Modo espectador hasta la siguiente oleada', '#ff4d4d');
};
coopSync.onLocalRespawn = ({ x, z, yaw, healthFrac }) => {
  player.downed = false;
  player.placeAt({ x, z, yaw });
  player.health = Math.max(1, Math.round(player.maxHealth * healthFrac));
  player.invulnerable = 2.5;
  weapons.root.visible = true;
  ui.setHealth(player.health, player.maxHealth);
  ui.screenFlash('#7dff6a', 0.5, 600);
  ui.toast('★ ¡DESPLIEGUE DE REFUERZO!', '#7dff6a');
};
coopSync.onCoinGrant = (amount) => { addCoins(amount); sfx.coin(); };
coopSync.onLootGrant = ({ rarity, rewardType }) => {
  const pool = CONFIG.chests.rewards[rarity] ?? CONFIG.chests.rewards.common;
  const reward = pool.find((r) => r.type === rewardType) ?? pool[0];
  const detail = chests.onReward?.(reward, rarity, { isPaid: false }) ?? '';
  sfx.chestReveal(CONFIG.chests.rarities[rarity]?.tier ?? 0);
  ui.toast(`📦 ${reward.label}${detail ? ` · ${detail}` : ''}`, CONFIG.chests.rarities[rarity]?.color ?? '#ffd23a');
};
coopSync.onWaveSync = (msg) => {
  const prevWave = waves.wave;
  waves.wave = msg.wave;
  waves.state = msg.state;
  waves.timer = msg.timer;
  ui.setWave(msg.wave);
  ui.setWaveModifier(msg.labels ?? []);
  if (msg.wave > prevWave && msg.state === 'spawning') {
    const sub = msg.hasBoss ? '⚠ ALERTA: JEFE COMANDANTE EN EL SECTOR' : (msg.wave === 1 ? 'Contacto en el perímetro' : 'Refuerzos enemigos en camino');
    ui.showBanner(`OLEADA ${msg.wave}`, sub);
    sfx.waveStart();
    music.setWave(msg.wave);
    music.setCombat(true);
  } else if (msg.state === 'intermission' && prevWave > 0 && msg.wave === prevWave && msg.timer > CONFIG.waves.intermission - 0.6) {
    ui.showBanner('OLEADA SUPERADA', `Oleada ${msg.wave} completada`);
    sfx.waveClear();
    music.setCombat(false);
    coins.attractAllCoins();
  }
  ui.setStatus(msg.state === 'intermission'
    ? (msg.wave === 0 ? `PRIMERA OLEADA EN ${Math.ceil(msg.timer)}` : `SIGUIENTE OLEADA EN ${Math.ceil(msg.timer)}`)
    : `HOSTILES: ${msg.remaining}`);
};
coopSync.onTeamMessage = (text, color) => ui.pushCoopFeed(text, color);
coopSync.onGameOver = ({ reason }) => {
  if (fsm.is(STATES.PLAYING)) finishRun(reason || 'squad_down');
};

// Fase 3: Tragaperras, Ruleta, Cofres, Perks, Eventos, Mapas, Pings/QuickChat
coopSync.onSlotPrizeEvent = (msg) => {
  if (msg.jackpot) {
    ui.toast(`🎰 ¡JACKPOT DE ${msg.userName}: ${msg.label}!`, '#ffd23a');
    ui.pushCoopFeed(`🎰 ¡JACKPOT! ${msg.userName} ganó ${msg.label}`, '#ffd23a');
    sfx.jackpot();
  } else if (msg.teamTrap) {
    ui.pushCoopFeed(`⚠ ${msg.userName} activó trampa: ${msg.label}`, '#ff6e61');
  } else if (msg.rarity === 'rare' || msg.rarity === 'uncommon') {
    ui.pushCoopFeed(`🎰 ${msg.userName}: ${msg.label}`, '#ffd23a');
  }
};
coopSync.onSlotTeamTrap = (prizeId, machine) => {
  if (prizeId === 'ambush') ambush(machine, CONFIG.slots.prizes.ambush?.count ?? 4);
};
coopSync.onRouletteOpen = (msg) => {
  ui.setRouletteMode(true);
  input.exitLock();
  roulette.openCoop(msg);
};
coopSync.onRouletteBetsSync = (msg) => roulette.updateCoopBets(msg);
coopSync.onRouletteSpin = (msg) => {
  roulette.startForcedSpin(msg);
  if (coopRoom.isHost) {
    const betRes = roulette.computeCoopPayouts?.(msg.slotIndex);
    if (betRes) {
      for (const [pid, winAmt] of betRes) {
        if (pid !== coopRoom.localId && winAmt > 0) coopSync.hostAddPeerCoins(pid, winAmt);
      }
    }
  }
};
coopSync.onRouletteClose = () => {
  roulette.closeCoop();
  ui.setRouletteMode(false);
  if (coopRoom.isHost) finishIntermission(game.pendingRouletteWave || waves.wave);
  // Volver a capturar el puntero al salir del casino en cooperativo.
  // finishIntermission() lo hace solo si somos host y no hay cambio de mapa;
  // aquí nos aseguramos también para el cliente y para evitar que el cursor
  // se quede suelto tras cerrar la ruleta.
  if (
    fsm.is(STATES.PLAYING) &&
    !game.transitioning &&
    !perkPicker.isOpen &&
    game.pendingPicks.length === 0
  ) {
    input.requestLock();
  }
};
coopSync.onPaidChestOpened = ({ chestIdx, claimerId, rarity, rewardType, usesLeft }) => {
  if (claimerId === coopRoom.localId) {
    const chest = chests.paidChests[chestIdx];
    if (chest) {
      chests.interact({ chest, canOpen: true, dist: 0 }, { rarity, rewardType, usesLeft });
    }
    return;
  }
  chests.openRemotePaid(chestIdx, rarity, usesLeft);
  if (rarity === 'epic' || rarity === 'legendary') {
    const claimer = coopRoom.players.find((p) => p.id === claimerId);
    ui.pushCoopFeed(`📦 ${claimer?.name ?? 'Aliado'} abrió un cofre ${CONFIG.chests.rarities[rarity]?.label ?? rarity}`, CONFIG.chests.rarities[rarity]?.color ?? '#ffd23a');
  }
};
coopSync.onRollPerksForPeer = (_peerId, req) => ({
  offers: rollOffers(req),
  curse: req.curse && Math.random() < CONFIG.perks.picker.curseChance ? perks.rollCurse() : null,
  freeRerolls: perks.hasFlag('freeReroll') ? 1 : 0,
});
coopSync.onPerkOffers = (msg) => {
  const build = (ref) => {
    if (!ref) return null;
    const def = ref.kind === 'perk' ? CONFIG.perks.list[ref.id]
      : ref.kind === 'relic' ? CONFIG.relics[ref.id]
      : CONFIG.curses[ref.id];
    if (!def) return null;
    return { kind: ref.kind, id: ref.id, def, stacks: ref.kind === 'perk' ? perks.stacks(ref.id) : 0 };
  };
  const offers = msg.offers.map(build).filter(Boolean);
  const curse = build(msg.curse);
  if (!offers.length) return;
  game.pickReq = { title: msg.title, subtitle: msg.subtitle };
  game.freeRerolls = msg.freeRerolls ?? 0;
  ui.showPrompt(null);
  // Abrir el picker PRIMERO para que perkPicker.isOpen esté activo cuando se suelte el
  // puntero. Si se hace al revés, pointerlockchange dispara autoPause() antes de que
  // el picker esté abierto y el cursor queda libre sin poder recuperarse.
  perkPicker.open({ title: msg.title, subtitle: msg.subtitle, offers, curse, rerollText: rerollText() });
  input.exitLock();
};
coopSync.onEventStart = (id, data) => director.startRemote(id, data);
coopSync.onEventEnd = (id) => director.endById(id);
coopSync.onEventLightning = () => director.onLightning?.();
coopSync.onBossTelegraph = (msg) => director.showGroundWarning(msg.x, msg.z, msg.radius, msg.duration);
coopSync.onMapChange = ({ mapId, nextWaveTimer }) => {
  const map = getMap(mapId);
  const tr = CONFIG.maps.transition;
  game.transitioning = true;
  waves.locked = true;
  ui.showMapLoading(map, tr);
  later(tr.loadDelay, () => {
    rebuildArena(mapId);
    waves.timer = nextWaveTimer;
    coopSync.sendMapLoaded();
  });
};
coopSync.onMapResume = () => {
  ui.hideMapLoading();
  game.transitioning = false;
  waves.locked = false;
  if (coopRoom.isHost) coopSync.broadcastWaveState(waves);
  if (fsm.is(STATES.PLAYING) && !roulette.isOpen) input.requestLock();
};
coopSync.onQuickChat = (msg, senderName, color) => {
  const def = CONFIG.coop.quickChats.find((c) => c.id === msg.chatId);
  if (def) {
    ui.pushCoopFeed(`💬 ${senderName}: "${def.text}"`, color);
    sfx.uiClick();
  }
};

coopSync.bindSystems({
  enemies, bullets, enemyGrenades, grenades, coins, chests, effects, world, waves, sfx,
  slots, roulette, player,
  getCoins: () => game.coins,
  spendCoins: (c) => spendCoins(c),
  getMapKey: () => (game.mapMode === 'fixed' ? game.startMapId : 'rotation'),
  getRunTime: () => game.runTime,
});

function applyLoadoutToSystems() {
  const mods = progression.getLoadoutModifiers();
  weapons.setSkin(mods.weaponSkin);
  slots.setUnlockedMachines(mods.enabledMachines);
  roulette.setExpanded(mods.rouletteExpanded);
  roulette.setPlayerLevel(progression.getLevelInfo().level);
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
  // Ventana minimizada o en un panel de 0 px: un framebuffer de 0x0 da errores de WebGL
  const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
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
  enemies.setQuality(currentPreset);
  slots.setLightsEnabled(CONFIG.slots.machineLights && currentPreset.machineLights !== false);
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
    case 'reduceFlashes': document.body.classList.toggle('reduce-flashes', Boolean(value)); break;
    case 'lowViolence': effects.lowViolence = Boolean(value); break;
    case 'brightness': renderer.toneMappingExposure = CONFIG.render.exposure * (value ?? 1); break;
    case 'enemyContrast': setEnemyContrast(value); break;
  }
}

// ---------- Estado de la partida ----------
const fsm = new GameStateMachine(STATES.MENU);
const game = {
  mode: null, modeId: null, coins: 0, coinsEarned: 0, coinsSpent: 0, coinsLost: 0, kills: 0,
  hitStop: 0, wasCrouching: false, waitingRoulette: false, pendingRouletteWave: 0,
  mapMode: 'rotation', fixedMapId: CONFIG.maps.defaultId, startMapId: CONFIG.maps.defaultId,
  transitioning: false, debugStats: CONFIG.debug.showStats,
  pendingMapId: null,          // cambio de mapa pedido, a la espera de que acabe una tirada/cofre
  intermissionPending: false,  // oleada superada, esperando a abrir la ruleta o a seguir
  rouletteWaitT: 0,            // tiempo esperando a que se vacíe la arena para abrir la ruleta
  mapEpoch: 0,                 // sube al cambiar de mapa: invalida acciones retrasadas del mapa viejo
  godMode: false,              // solo para el test automático
  baseMaxHealth: CONFIG.player.maxHealth, // vida máxima sin mejoras (Arsenal + premios permanentes)
  baseDashCooldown: CONFIG.movement.dash.cooldown,
  pendingPicks: [],            // elecciones de mejora en cola
  pickReq: null,               // elección abierta ahora mismo
  freeRerolls: 0,
  seenTypes: new Set(),        // tipos de enemigo ya vistos en esta partida (aviso)
};
// Se crean al final (necesitan todos los sistemas); declarados aquí para los callbacks
let perf = null;      // panel de rendimiento (F3)
let autotest = null;  // test automático con bot (F8)

const timers = []; // acciones retrasadas: { t, fn, epoch }
/** Acción retrasada. Con `mapBound`, se descarta si entretanto se cambia de mapa. */
const later = (t, fn, mapBound = false) => timers.push({ t, fn, epoch: mapBound ? game.mapEpoch : -1 });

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
  if (mode === 'rotation') {
    const start = pickStartMap(progression.getLevelInfo().level);
    return start.id;
  }
  if (allowed.includes(CONFIG.maps.defaultId)) return CONFIG.maps.defaultId;
  return allowed[0] ?? CONFIG.maps.defaultId;
}

/**
 * Reconstruye el mundo y recoloca los sistemas anclados al mapa.
 * No toca salud, armas, fichas ni combo: solo geometría y posiciones.
 */
function applyMap(mapId, { teleport = false } = {}) {
  game.mapEpoch++;
  const map = world.rebuild(mapId);
  enemies.nav = new NavGrid(world);
  enemies.intel = null;
  game.currentMapId = map.id; // para el récord de oleada por mapa
  slots.rebuild(world);
  chests.rebuild(world);
  if (teleport) player.placeAt(world.getPlayerSpawn());
  ui.setMapName(map.nombre);
  warmScene();
  return map;
}

const TEXTURE_SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap'];
/**
 * Compila shaders y sube texturas de TODO el mapa (no solo lo que está en cámara)
 * mientras se ve la pantalla de carga. Si no, cada objeto nuevo provocaba un tirón
 * la primera vez que entraba en el encuadre.
 */
function warmScene() {
  try {
    renderer.compile(scene, camera);
    const seen = new Set();
    scene.traverse((o) => {
      if (!o.material) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        for (const k of TEXTURE_SLOTS) {
          const t = m[k];
          if (t && !seen.has(t)) { seen.add(t); renderer.initTexture(t); }
        }
      }
    });
  } catch (err) {
    console.warn('[warmScene]', err);
  }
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
  game.intermissionPending = false;
  if (maybeRotateMap(wave)) return;
  waves.locked = false;
  waves.timer = CONFIG.roulette.nextWaveCountdown;
  if (fsm.is(STATES.PLAYING)) input.requestLock();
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

/**
 * Pide un cambio de mapa conservando la partida. Si hay una tirada de tragaperras o
 * un cofre abriéndose, espera a que terminen (si no, el premio ya pagado se perdería
 * al destruir la máquina/cofre). Lo arranca updatePlaying().
 */
function startMapTransition(mapId) {
  if (game.transitioning || game.pendingMapId) return;
  game.pendingMapId = mapId;
  waves.locked = true;
}

function beginPendingTransition() {
  const mapId = game.pendingMapId;
  game.pendingMapId = null;
  const map = getMap(mapId);
  const tr = CONFIG.maps.transition;
  game.transitioning = true;
  waves.locked = true;
  ui.showMapLoading(map, tr);
  // Nota: NO se suelta el Pointer Lock. Hacerlo disparaba la pausa automática encima de
  // la pantalla de carga; durante la transición la entrada ya está bloqueada (busy).

  later(tr.loadDelay, () => {
    rebuildArena(mapId);
    waves.timer = CONFIG.maps.rotation.nextWaveCountdown;
    if (game.modeId === 'coop' && coopRoom.isHost) {
      coopSync.hostStartMapChange(mapId, CONFIG.maps.rotation.nextWaveCountdown);
      return;
    }
    later(tr.holdTime, () => {
      ui.hideMapLoading();
      game.transitioning = false;
      waves.locked = false;
      if (fsm.is(STATES.PLAYING) && !roulette.isOpen) input.requestLock();
    });
  });
}

/**
 * Limpia lo que depende del mapa y lo reconstruye. Las fichas sueltas se cobran,
 * los enemigos vivos (p. ej. un jefe) se recolocan en los puntos de aparición del
 * mapa nuevo en vez de quedarse dentro de una pared.
 */
function rebuildArena(mapId) {
  const pending = coins.pendingValue();
  if (pending > 0) addCoins(pending);
  coins.clear();
  chests.resolvePending();
  bullets.clear();
  grenades.clear();
  enemyGrenades.clear();
  director.clear(); // antes de reconstruir: restaura la niebla y termina los eventos
  chests.reset();
  applyMap(mapId, { teleport: true });
  relocateEnemies();
}

function relocateEnemies() {
  for (const e of [...enemies.corpses]) enemies.releaseSoldier(e.soldier);
  enemies.corpses.length = 0;
  for (const e of enemies.list) {
    const s = enemies.randomEdgePosition(world, player, e.type === 'boss');
    e.position.set(s.x, CONFIG.enemies.spawnDropHeight, s.z);
    e.vel.set(s.inX * 2.5, 1.5, s.inZ * 2.5);
    e.state = 'dropping';
    e.path = null; e.navPt = null; e.pathGoal = null;
    e.lastSeen = null; e.mode = 'hunt';
  }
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

/** Multiplicador de daño del jugador: potenciador, mejoras, maldiciones y berserker. */
const damageMul = () => {
  const st = perks.stats;
  let m = (buffs.has('doubleDamage') ? 2 : 1) * st.damageMul;
  if (st.berserk > 0) m *= 1 + st.berserk * (1 - player.health / player.maxHealth);
  return m;
};

function healPlayer(amount) {
  const h = player.heal(amount);
  ui.setHealth(player.health, player.maxHealth);
  return h;
}

/**
 * Da escudo al jugador desde cualquier fuente (tragaperras, ruleta, cofres...).
 * @param src número, 'small'|'medium'|'large' o { amount, size, rarity } (ver shieldAmount)
 * @returns texto del premio: "Escudo +X"
 */
function grantShield(src) {
  const gained = Math.round(shield.add(shieldAmount(src)));
  ui.setShield(shield.value, shield.capacity);
  ui.shieldGain();
  sfx.shieldHit();
  return gained > 0 ? `🛡️ Escudo +${gained}` : `🛡️ Escudo al máximo (${CONFIG.shield.maxAmount})`;
}

/** El escudo se ha vaciado: animación, sonido y partículas. */
const _shieldPos = new THREE.Vector3();
function breakShield() {
  camera.getWorldDirection(_shieldPos);
  _shieldPos.multiplyScalar(0.9).add(camera.position);
  effects.confetti(_shieldPos, 0x5ac8ff, 45);
  effects.flashLight(_shieldPos, 0x5ac8ff, 40, 0.25);
  effects.addTrauma(0.35);
  sfx.shieldBreak();
  ui.shieldBreak();
}

/** Vida máxima permanente durante la partida (premios de la enfermería). */
function addMaxHealth(n) {
  game.baseMaxHealth += n;
  applyPerkStats();
  healPlayer(n);
}

/** Reaplica las estadísticas de mejoras, reliquias y maldiciones a los sistemas. */
function applyPerkStats() {
  const st = perks.stats;
  const newMax = Math.max(1, Math.round(game.baseMaxHealth * st.maxHealthMul + st.maxHealth));
  const diff = newMax - player.maxHealth;
  player.maxHealth = newMax;
  if (diff > 0) player.health += diff;
  player.health = Math.min(player.health, player.maxHealth);
  player.dashCooldownMax = game.baseDashCooldown * st.dashCooldownMul;
  player.extraJumps = st.extraJumps;
  player.regenMul = st.regenMul;
  player.regenDelayMul = st.regenDelayMul;
  coins.magnetMul = st.magnetMul;
  slots.costMul = st.slotCostMul;
  slots.chaosMode = perks.hasFlag('chaosSlots');
  for (const w of weapons.inventory) w.mag = Math.min(w.mag, weapons.magSize(w));
  ui.setHealth(player.health, player.maxHealth);
  ui.setPerks(perks.hudList());
  weapons.onChange?.();
}
perks.onChange = applyPerkStats;

// ---------- Elección de mejoras (roguelike) ----------
const rerollText = () => (game.freeRerolls > 0
  ? '↻ TIRADA GRATIS (R)'
  : `↻ VOLVER A TIRAR (R) · ${CONFIG.perks.picker.rerollCost} FICHAS`);
const rollOffers = (req) => perks.rollChoices({ rarityBoost: req.rarityBoost ?? 1 })
  .map((o) => ({ ...o, stacks: o.kind === 'perk' ? perks.stacks(o.id) : 0 }));

/** Pone en cola una elección de mejora (se abre cuando no hay nada a medias). */
function queuePerkPick(req) {
  game.pendingPicks.push({ title: 'ELIGE UNA MEJORA', subtitle: '', rarityBoost: 1, curse: false, ...req });
}

function openNextPerkPick() {
  const req = game.pendingPicks.shift();
  const offers = rollOffers(req);
  if (!offers.length) {
    addCoins(20);
    ui.toast('MEJORAS AL MÁXIMO: +20 FICHAS', '#f2c14e');
    return;
  }
  const curse = req.curse && Math.random() < CONFIG.perks.picker.curseChance ? perks.rollCurse() : null;
  game.pickReq = req;
  game.freeRerolls = perks.hasFlag('freeReroll') ? 1 : 0;
  input.exitLock();
  ui.showPrompt(null);
  perkPicker.open({ title: req.title, subtitle: req.subtitle, offers, curse, rerollText: rerollText() });
}

perkPicker.onReroll = () => {
  if (game.modeId === 'coop' && !coopRoom.isHost) {
    coopSync.sendPerkRerollReq();
    return null;
  }
  if (game.freeRerolls > 0) game.freeRerolls--;
  else if (!spendCoins(CONFIG.perks.picker.rerollCost)) return null;
  return { offers: rollOffers(game.pickReq ?? {}), rerollText: rerollText() };
};
perkPicker.onPick = (offer) => {
  grantOffer(offer);
  if (game.modeId === 'coop' && !coopRoom.isHost) coopSync.sendPerkPick(offer.kind, offer.id);
};
perkPicker.onClose = () => {
  // El clic o la tecla son un gesto del usuario: se puede volver a capturar el ratón
  if (fsm.is(STATES.PLAYING) && !roulette.isOpen && !slots.busy && game.pendingPicks.length === 0) input.requestLock();
};

const OFFER_COLORS = { relic: '#ffd23a', curse: '#ff4a3a' };
/** Da una mejora, reliquia o maldición y avisa de las sinergias nuevas. */
function grantOffer(offer) {
  const newSyn = perks.add(offer.kind, offer.id);
  const d = offer.def;
  ui.pushNotification({
    kind: offer.kind, icon: d.icon, title: d.name, subtitle: d.desc,
    color: OFFER_COLORS[offer.kind] ?? CONFIG.perks.rarities[d.rarity]?.color ?? '#ffd23a',
  });
  for (const id of newSyn) {
    const sy = CONFIG.perks.synergies[id];
    sfx.synergy();
    ui.pushNotification({ kind: 'synergy', icon: sy.icon, title: sy.name, subtitle: sy.desc, color: '#7dff6a' });
  }
}

function grantRelic() {
  const r = perks.rollRelic();
  if (!r) { addCoins(40); return '+40 fichas (ya tienes todas las reliquias)'; }
  sfx.perkPick('relic');
  grantOffer(r);
  return `${r.def.icon} ${r.def.name}`;
}

function grantCurse() {
  const c = perks.rollCurse();
  if (!c) return 'Ya cargas con todas las maldiciones';
  sfx.perkPick('curse');
  grantOffer(c);
  return `${c.def.icon} ${c.def.name}`;
}

// =============================================================
//  Armas
// =============================================================
weapons.onFire = ({ muzzle, eject, ejectVel, inst }) => {
  storyMode.onWeaponFire();
  effects.addTrauma(inst.def.shootTrauma * weapons.recoilMul);
  const noiseR = (game.modeId === 'story' && storyMode.hasSilencer) ? 6 : 35;
  enemies.hearNoise(player.position.x, player.position.z, noiseR);
  ui.kickCrosshair();
  player.addRecoil(inst.def.cameraKick * weapons.recoilMul);
  if (!inst.def.projectile && inst.def.ammo !== 'energy') effects.ejectCasing(eject, ejectVel);
  if (inst.def.ammo === 'energy') effects.confetti(muzzle, 0x60e0ff, 3);
  else effects.muzzleSmoke(muzzle);
  sfx.shot(inst.id);
  if (game.modeId === 'coop' && coopRoom.inRoom) {
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    coopSync.sendLocalFire({
      origin: muzzle,
      dir,
      weaponId: inst.id,
      range: inst.def.range ?? 80,
      color: inst.def.tracer ?? [2, 1.6, 0.9],
    });
  }
};

// Impactos de un disparo (varios en escopeta / rifle que atraviesa)
const _hitNormal = new THREE.Vector3();
const _normalMat = new THREE.Matrix3();
weapons.onHits = (hits, dir, inst, { charge = 1 } = {}) => {
  const st = perks.stats;
  // Gatillo dorado: la última bala del cargador hace triple daño
  const mul = damageMul() * (perks.hasFlag('lastBullet') && inst.mag === 0 ? 3 : 1);
  const isCoopClient = game.modeId === 'coop' && !coopRoom.isHost;
  const perEnemy = new Map(); // agrupa perdigones: un número de daño por enemigo
  const remoteHits = [];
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
      if (!isCoopClient && inst.def.splash) explode(hit.point, inst.def.splash.radius, inst.def.damage * inst.def.splash.factor * mul, false);
      continue;
    }
    const head = data.part === 'head';
    if (isCoopClient) {
      if (data.remoteEid) {
        remoteHits.push({ eid: data.remoteEid, part: head ? 'head' : 'body', point: hit.point });
        effects.impact(hit.point, data.enemy.cfg.armor > 0 ? 'armor' : 'soldier', data.enemy.cfg.uniform);
      }
      continue;
    }
    const { damage, crit } = weapons.rollDamage(inst, head, mul, charge);
    const agg = perEnemy.get(data.enemy) || { damage: 0, head: false, crit: false, point: hit.point };
    agg.damage += damage;
    agg.head ||= head;
    agg.crit ||= crit;
    perEnemy.set(data.enemy, agg);
    effects.impact(hit.point, data.enemy.cfg.armor > 0 ? 'armor' : 'soldier', data.enemy.cfg.uniform);
  }
  if (isCoopClient) {
    if (remoteHits.length) {
      coopSync.sendShotHits({
        origin: player.position,
        dir,
        weaponId: inst.id,
        hits: remoteHits,
        charge,
        lastBullet: perks.hasFlag('lastBullet') && inst.mag === 0,
      });
    }
    return;
  }
  if (perEnemy.size > 0) storyMode.onWeaponHit();
  let dealtTotal = 0;
  for (const [enemy, a] of perEnemy) {
    if (!enemy.alive) continue; // lo mató una explosión anterior de este mismo disparo
    let dmg = a.damage;
    if (st.executeBonus > 0 && enemy.health / enemy.maxHealth < 0.3) dmg *= 1 + st.executeBonus;
    const { killed, dealt, blocked } = enemies.damage(enemy, dmg, dir.x, dir.z);
    if (game.modeId === 'coop' && coopRoom.isHost) {
      enemies.recordPeerDamage(enemy, coopRoom.localId, dealt);
      coopSync.hostRecordDamage(coopRoom.localId, dealt);
    }
    dealtTotal += dealt;
    ui.damageNumber(a.point, dealt, blocked ? 'blocked' : a.head ? 'head' : a.crit ? 'crit' : 'normal');
    if (blocked) effects.impact(a.point, 'armor', 0x2b3440);
    ui.hitMarker(killed);
    sfx.hit(a.head || a.crit);
    // Moneda trucada: baja con crítico = ficha extra
    if (killed && a.crit && perks.hasFlag('critChip')) coins.drop(a.point, 1, 1);
    applyHitEffects(enemy, a.point, inst, mul, killed);
    if (inst.def.splash) explode(a.point, inst.def.splash.radius, inst.def.damage * inst.def.splash.factor * mul, false, enemy);
    if (st.explosiveChance > 0 && Math.random() < st.explosiveChance) {
      explode(a.point, 2.4 * st.explosiveRadiusMul, inst.def.damage * 0.6 * inst.mods.damage * mul, false, enemy);
    }
  }
  // Robo de vida
  if (dealtTotal > 0 && st.lifesteal > 0) healPlayer(dealtTotal * st.lifesteal);
};

/** Efectos especiales de un impacto: cadena Tesla, balas incendiarias y eléctricas. */
function applyHitEffects(enemy, point, inst, mul, killed) {
  const S = CONFIG.weapons.status;
  const ch = inst.def.chain;
  if (ch) chainLightning(enemy, point, ch.jumps, ch.range, inst.def.damage * inst.mods.damage * mul, ch.falloff, 0);
  if (inst.traits.has('incendiary') && !killed && Math.random() < S.incendiary.chance) {
    enemies.applyStatus(enemy, 'burn', { dps: S.incendiary.dps * inst.mods.damage, duration: S.incendiary.duration });
    sfx.burn();
  }
  if (inst.traits.has('electric') && Math.random() < S.electric.chance) {
    if (!killed) enemies.applyStatus(enemy, 'stun', { duration: S.electric.stun });
    chainLightning(enemy, point, S.electric.jumps, S.electric.range, inst.def.damage * S.electric.damage * mul, 1, S.electric.stun);
  }
}

const _arcFrom = new THREE.Vector3();
const _arcTo = new THREE.Vector3();
/** Arco eléctrico que salta de un enemigo a los más cercanos. */
function chainLightning(start, fromPoint, jumps, range, damage, falloff, stun) {
  const hit = new Set([start]);
  let cur = start;
  let dmg = damage;
  _arcFrom.copy(fromPoint);
  for (let j = 0; j < jumps; j++) {
    let best = null, bestD = range;
    for (const e of enemies.list) {
      if (hit.has(e) || !e.alive) continue;
      const d = Math.hypot(e.position.x - cur.position.x, e.position.z - cur.position.z);
      if (d < bestD) { bestD = d; best = e; }
    }
    if (!best) break;
    hit.add(best);
    _arcTo.set(best.position.x, best.position.y + best.height * 0.6, best.position.z);
    effects.arc(_arcFrom, _arcTo, 0x80d0ff);
    dmg *= falloff;
    const { killed, dealt } = enemies.damage(best, dmg, 0, 0, { ignoreShield: true });
    ui.damageNumber(_arcTo, dealt, 'shock');
    if (killed) ui.hitMarker(true);
    else if (stun) enemies.applyStatus(best, 'stun', { duration: stun });
    _arcFrom.copy(_arcTo);
    cur = best;
  }
  if (hit.size > 1) sfx.zap();
}

weapons.onLaunch = (origin, dir, inst) => {
  if (game.modeId === 'coop' && !coopRoom.isHost) {
    coopSync.sendLaunchGrenade({ origin, dir, weaponId: inst.id });
    return;
  }
  grenades.launch(origin, dir, inst);
};
weapons.onChange = () => ui.setWeapons(weapons.inventory, weapons.index);
weapons.onEmpty = () => sfx.empty();
weapons.onReload = () => sfx.reload();
weapons.onSwitch = () => sfx.switchWeapon();
weapons.onShellInsert = () => sfx.shellInsert();
weapons.onOverheat = () => {
  sfx.overheat();
  ui.toast('🔥 ARMA SOBRECALENTADA', '#ff6a3a');
};
weapons.onCharge = (_inst, f) => { if (f > 0) sfx.charge(f); };

grenades.onExplode = (pos, inst) => {
  explode(pos, inst.def.projectile.radius, inst.def.damage * inst.mods.damage * damageMul(), true);
};

/**
 * Daño en área con caída por distancia. `skip` = enemigo que ya recibió el impacto directo.
 * `playerDamage` > 0 también hiere al jugador (granadas propias, kamikazes, ataques aéreos).
 * Las explosiones ignoran el escudo frontal de los escuderos.
 */
function explode(pos, radius, damage, big, skip = null, playerDamage = 0) {
  if (damage > 0) enemies.hearNoise(pos.x, pos.z, 45);
  effects.explosion(pos, radius, big);
  sfx.explosion(big);
  if (game.modeId === 'coop' && coopRoom.isHost) {
    coopRoom.broadcastHost(MSG.ENEMY_EXPLODE, {
      x: Number(pos.x.toFixed(2)), y: Number(pos.y.toFixed(2)), z: Number(pos.z.toFixed(2)),
      radius: Number(radius.toFixed(2)), big: Boolean(big),
    }, { reliable: true });
  }
  if (big) {
    const dP = player.position.distanceTo(pos);
    effects.addTrauma(Math.max(0.1, 0.9 - dP / 25));
  }
  enemies.applyExplosionImpulse(pos, radius, big ? 13 : 8, world);
  if (playerDamage > 0) {
    if (game.modeId === 'coop' && coopRoom.isHost) {
      for (const tgt of coopSync.getAliveTargets(player)) {
        _tmp.set(tgt.position.x, tgt.position.y + 1, tgt.position.z);
        const d = _tmp.distanceTo(pos);
        if (d >= radius) continue;
        const dx = tgt.position.x - pos.x, dz = tgt.position.z - pos.z;
        const len = Math.hypot(dx, dz) || 1;
        const amt = playerDamage * (1 - 0.6 * (d / radius));
        if (tgt.isLocal) hurtPlayer(amt, dx / len, dz / len, 6);
        else coopRoom.sendToPeer(tgt.id, MSG.PLAYER_DAMAGE, { targetId: tgt.id, amount: amt, kx: dx / len, kz: dz / len, kforce: 6 }, true);
      }
    } else if (game.modeId !== 'coop') {
      _tmp.set(player.position.x, player.position.y + 1, player.position.z);
      const d = _tmp.distanceTo(pos);
      if (d < radius) {
        const dx = player.position.x - pos.x, dz = player.position.z - pos.z;
        const len = Math.hypot(dx, dz) || 1;
        hurtPlayer(playerDamage * (1 - 0.6 * (d / radius)), dx / len, dz / len, 6);
      }
    }
  }
  if (damage <= 0) return; // solo daña al jugador (granada enemiga)
  for (const e of [...enemies.list]) {
    if (e === skip) continue;
    _tmp.set(e.position.x, e.position.y + e.height * 0.5, e.position.z);
    const d = _tmp.distanceTo(pos);
    if (d > radius + e.radius) continue;
    const f = 1 - 0.6 * Math.min(1, d / radius);
    const dx = e.position.x - pos.x, dz = e.position.z - pos.z;
    const len = Math.hypot(dx, dz) || 1;
    const { killed, dealt } = enemies.damage(e, damage * f, dx / len, dz / len, { ignoreShield: true });
    ui.damageNumber(_tmp, dealt, 'normal');
    if (killed) ui.hitMarker(true);
  }
}

// =============================================================
//  Enemigos
// =============================================================
enemies.onKill = (enemy, rewarded = true) => {
  const s = enemy.cfg.scale;
  effects.deathBurst(enemy.position, s, enemy.cfg.uniform);
  if (enemy.flying) effects.explosion(enemy.position, 1.2, false);
  // Kamikaze: explota al detonar (y también si lo matas, dañando a los suyos)
  const xb = enemy.cfg.explosion;
  if (xb && (enemy.detonated || xb.onDeath)) {
    _arcFrom.set(enemy.position.x, 0.8, enemy.position.z);
    explode(_arcFrom.clone(), xb.radius, xb.enemyDamage, true, enemy,
      Math.round(xb.damage * enemy.damageScale * (enemy.detonated ? 1 : 0.6)));
  }
  if (!rewarded) {
    if (game.modeId === 'coop' && coopRoom.isHost) {
      coopRoom.broadcastHost(MSG.ENEMY_KILL, { eid: enemy.netId, killerId: null, dx: 0, dz: 0, rewarded: false }, { reliable: true });
    }
    return; // se ha inmolado: sin fichas, combo ni XP
  }

  if (game.modeId === 'coop' && coopRoom.isHost) {
    const killerId = coopSync._currentKillerId ?? coopRoom.localId;
    coopSync.registerHostKill(killerId);
    coopRoom.broadcastHost(MSG.ENEMY_KILL, {
      eid: enemy.netId,
      killerId,
      dx: Number((enemy.vel.x / 3).toFixed(2)),
      dz: Number((enemy.vel.z / 3).toFixed(2)),
      rewarded: true,
    }, { reliable: true });

    _tmp.set(enemy.position.x, Math.max(1.0 * s, enemy.position.y + 0.3), enemy.position.z);
    const [min, max] = enemy.cfg.coins;
    const baseCoins = min + Math.floor(Math.random() * (max - min + 1));
    const n = Math.max(1, Math.round(baseCoins * coopSync.getTeamCoinBonusMul()));
    const mult = killerId === coopRoom.localId ? combo.multiplier : 1;
    const cid = coopSync.nextCoinGroupId();
    coins.drop(_tmp, n, mult, cid);
    coopRoom.broadcastHost(MSG.COIN_DROP, {
      cid, x: Number(_tmp.x.toFixed(2)), y: Number(_tmp.y.toFixed(2)), z: Number(_tmp.z.toFixed(2)), count: n, value: mult,
    }, { reliable: true });

    const lid = coopSync.nextLootId();
    const chance = CONFIG.chests.dropChances[enemy.type];
    if (chance && Math.random() <= chance) {
      const weights = CONFIG.chests.dropRarityWeights[enemy.type] ?? CONFIG.chests.dropRarityWeights.elite;
      const entries = Object.entries(weights);
      const tot = entries.reduce((sum, [, w]) => sum + w, 0);
      let r = Math.random() * tot;
      let rarity = entries[0][0];
      for (const [k, w] of entries) { r -= w; if (r <= 0) { rarity = k; break; } }
      chests.spawnDrop(enemy.position.x, enemy.position.z, rarity, lid);
      coopRoom.broadcastHost(MSG.LOOT_SPAWN, {
        lid, x: Number(enemy.position.x.toFixed(2)), z: Number(enemy.position.z.toFixed(2)), rarity,
      }, { reliable: true });
    }

    if (killerId !== coopRoom.localId) return;
    effects.addTrauma(CONFIG.effects.killTrauma * Math.min(2, s));
    game.hitStop = CONFIG.effects.hitStopTime;
    game.kills++;
    sfx.kill(s);
    player.punchFov(CONFIG.combo.killFovPunch);
    if (perks.hasFlag('killHeal')) healPlayer(5);
    if (perks.hasFlag('killDash')) player.dashCooldown = Math.max(0, player.dashCooldown - 1);
    const c = combo.registerKill();
    const color = comboColor(c.level);
    ui.comboPulse(c.levelUp);
    if (c.levelUp) { ui.comboFlash(color, CONFIG.combo.levelUpFlash); effects.addTrauma(CONFIG.combo.levelUpTrauma); sfx.comboUp(c.level); fx.spike = 1; }
    if (c.streak) { ui.streak(c.streak, color, c.streakIndex); sfx.streak(c.streakIndex); }
    return;
  }

  effects.addTrauma(CONFIG.effects.killTrauma * Math.min(2, s));
  game.hitStop = CONFIG.effects.hitStopTime;
  game.kills++;
  storyMode.onEnemyKilled(enemy);
  sfx.kill(s);
  player.punchFov(CONFIG.combo.killFovPunch);

  // Reliquias que reaccionan a las bajas
  if (perks.hasFlag('killHeal')) healPlayer(5);
  if (perks.hasFlag('killDash')) player.dashCooldown = Math.max(0, player.dashCooldown - 1);

  // Combo: el multiplicador hace que cada ficha valga más (y brille más)
  const c = combo.registerKill();
  _tmp.set(enemy.position.x, Math.max(1.0 * s, enemy.position.y + 0.3), enemy.position.z);
  const [min, max] = enemy.cfg.coins;
  const st = perks.stats;
  let n = min + Math.floor(Math.random() * (max - min + 1)) + st.chipsPerKill;
  n = Math.max(1, Math.round(n * st.chipMul));
  if (Math.random() < st.doubleCoinChance) n *= 2;
  coins.drop(_tmp, n, c.multiplier);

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

enemies.onShoot = (origin, dir, speed, damage, style, enemy = null) => {
  bullets.fire(origin, dir, speed, damage, style);
  effects.flashLight(origin, style === 'drone' ? 0x60c0ff : 0xffa040, style === 'sniper' ? 14 : 6, 0.06);
  sfx.enemyShot(origin.distanceTo(player.position));
  if (game.modeId === 'coop' && coopRoom.isHost) {
    coopRoom.broadcastHost(MSG.ENEMY_SHOOT, {
      eid: enemy?.netId ?? 1,
      ox: Number(origin.x.toFixed(2)), oy: Number(origin.y.toFixed(2)), oz: Number(origin.z.toFixed(2)),
      dx: Number(dir.x.toFixed(4)), dy: Number(dir.y.toFixed(4)), dz: Number(dir.z.toFixed(4)),
      speed: Number(speed), damage: Math.round(damage), style: style ?? 'normal',
    }, { reliable: false });
  }
};

enemies.onTelegraph = (e, kind) => {
  if (kind === 'burst') sfx.sniperAim();   // o un sonido propio más corto
  if (game.modeId === 'coop' && coopRoom.isHost && (e.type === 'boss' || e.cfg.aura || e.cfg.explosion)) {
    coopSync.hostBroadcastBossTelegraph(kind, e.position.x, e.position.z, e.type === 'boss' ? 3.2 : 2.0, 0.65);
  }
};

// Aviso la primera vez que aparece cada tipo especial en la partida
enemies.onSpawn = (e) => {
  if (e.cfg.aura) sfx.commanderShout();
  if (e.type === 'grunt' || e.type === 'rifleman' || game.seenTypes.has(e.type)) return;
  game.seenTypes.add(e.type);
  ui.toast(`⚠ NUEVO HOSTIL: ${e.cfg.name.toUpperCase()}`, '#ff9a6a');
};

const _gFrom = new THREE.Vector3();
enemies.onThrowGrenade = (e, tx, tz, cfg) => {
  e.soldier.muzzle.getWorldPosition(_gFrom);
  enemyGrenades.throw(_gFrom, tx, tz, cfg, world);
  sfx.throwGrenade();
  if (game.modeId === 'coop' && coopRoom.isHost) {
    const tidx = Math.max(0, Object.keys(CONFIG.enemies.types).indexOf(e.type));
    coopRoom.broadcastHost(MSG.ENEMY_GRENADE, {
      ox: Number(_gFrom.x.toFixed(2)), oy: Number(_gFrom.y.toFixed(2)), oz: Number(_gFrom.z.toFixed(2)),
      tx: Number(tx.toFixed(2)), tz: Number(tz.toFixed(2)), typeIdx: tidx,
    }, { reliable: true });
  }
};
enemyGrenades.onExplode = (pos, cfg) => {
  const scale = 1 + Math.max(0, waves.wave - 1) * CONFIG.waves.damageScalePerWave;
  explode(pos.clone(), cfg.radius, 0, true, null, cfg.damage * scale);
};
enemies.onFuse = () => {
  for (let i = 0; i < 4; i++) later(i * 0.13, () => sfx.beep(true));
};
enemies.onSniperAim = () => sfx.sniperAim();
const _healA = new THREE.Vector3();
const _healB = new THREE.Vector3();
enemies.onHealAlly = (medic, target, amount) => {
  _healA.set(medic.position.x, medic.position.y + 1.2, medic.position.z);
  _healB.set(target.position.x, target.position.y + target.height * 0.6, target.position.z);
  effects.arc(_healA, _healB, 0x60ff80, 0.3, 0.08);
  ui.damageNumber(_healB, Math.round(amount), 'heal');
  sfx.enemyHeal();
};
enemies.onStatusDamage = (e, amount, kind) => {
  const { killed, dealt } = enemies.damage(e, amount, 0, 0, { ignoreShield: true });
  _healB.set(e.position.x, e.position.y + e.height * 0.7, e.position.z);
  ui.damageNumber(_healB, dealt, kind === 'burn' ? 'burn' : 'shock');
  if (killed) ui.hitMarker(true);
};
enemies.onStatusFx = (e, kind) => {
  _healB.set(e.position.x, e.position.y + e.height * 0.6, e.position.z);
  if (kind === 'burn') effects.burn(_healB);
  else effects.confetti(_healB, 0x60a0ff, 2);
};

/**
 * Daño al jugador desde cualquier fuente: balas, cuerpo a cuerpo y explosiones
 * (también las de jefes, kamikazes y ataques aéreos). Respeta la invulnerabilidad
 * (dash incluido: no consume escudo) y gasta el escudo antes que la vida.
 */
function hurtPlayer(amount, knockX = 0, knockZ = 0, knockForce = 0) {
  if (!fsm.is(STATES.PLAYING) || player.isDead) return;
  if (game.modeId === 'story' && storyMode.subState?.endsWith('cutscene')) return;
  if (game.modeId === 'story' && storyMode.playerVehicle?.occupied) {
    storyMode.playerVehicle.damage(amount);
    return;
  }
  if (game.modeId === 'coop' && coopSync.localStatus !== 'alive') return;
  // No recibes daño mientras juegas a la tragaperras o eliges mejora (el juego está "pausado")
  if (slots.busy || perkPicker.isOpen) return;
  if (game.godMode || buffs.has('invuln') || player.invulnerable > 0) return;
  amount *= perks.stats.damageTakenMul;
  if (shield.active) {
    const { absorbed, overflow, broke } = shield.absorb(amount);
    amount = overflow;
    if (absorbed > 0) {
      ui.shieldFlash();
      ui.setShield(shield.value, shield.capacity);
    }
    if (broke) breakShield();
    else sfx.shieldHit();
    if (amount <= 0) {
      player.invulnerable = CONFIG.player.invulnerabilityTime;
      effects.addTrauma(0.2);
      return;
    }
    // Lo que sobra tras romperse pasa a la vida
  }
  if (!player.takeDamage(amount)) return;
  sfx.hurt();
  if (knockForce > 0) player.knockback(knockX, knockZ, knockForce);
  effects.addTrauma(CONFIG.effects.hurtTrauma);
  ui.damageFlash();
  ui.setHealth(player.health, player.maxHealth);
  if (player.isDead) {
    // Pluma de fénix: una resurrección por partida
    if (perks.hasFlag('phoenix') && !perks.phoenixUsed) {
      perks.phoenixUsed = true;
      player.health = Math.round(player.maxHealth * 0.5);
      player.invulnerable = 2.5;
      ui.setHealth(player.health, player.maxHealth);
      ui.screenFlash('#ffb43a', 0.85, 900);
      ui.toast('🔥 ¡RESURRECCIÓN DEL FÉNIX!', '#ffb43a');
      sfx.revive();
      _arcFrom.set(player.position.x, 1, player.position.z);
      explode(_arcFrom.clone(), 6, 200, true);
      return;
    }
    if (game.modeId === 'coop') {
      if (coopRoom.isHost) {
        coopSync.hostDownPlayer(coopRoom.localId);
      } else {
        coopSync.localStatus = 'downed';
        coopSync.downTimer = CONFIG.coop.downedTime;
        player.downed = true;
        ui.toast('⚠ ESTÁS DERRIBADO · Espera reanimación', '#ff6e61');
      }
      return;
    }
    finishRun('death');
  }
}

enemies.onPlayerContact = (enemy, dirX, dirZ, target = null) => {
  const kf = CONFIG.player.knockbackForce * enemy.cfg.scale;
  if (target && !target.isLocal && game.modeId === 'coop' && coopRoom.isHost) {
    coopRoom.sendToPeer(target.id, MSG.PLAYER_DAMAGE, {
      targetId: target.id, amount: enemy.meleeDamage, kx: dirX, kz: dirZ, kforce: kf,
    }, true);
    return;
  }
  hurtPlayer(enemy.meleeDamage, dirX, dirZ, kf);
};

bullets.onHitPlayer = (damage, vel, target = null) => {
  if (target && !target.isLocal && game.modeId === 'coop' && coopRoom.isHost) {
    coopRoom.sendToPeer(target.id, MSG.PLAYER_DAMAGE, {
      targetId: target.id, amount: damage, kx: 0, kz: 0, kforce: 0,
    }, true);
    return;
  }
  hurtPlayer(damage);
};
bullets.onImpact = (pos, surface = 'concrete') => effects.impact(pos, 'world', null, null, surface);

// =============================================================
//  Eventos del mapa
// =============================================================
director.onStart = (id, cfg, ev) => {
  ui.pushNotification({ kind: 'event', icon: cfg.icon, title: cfg.name, subtitle: cfg.banner ?? '', color: cfg.color });
  if (cfg.kind === 'airstrike') sfx.siren();
  else if (cfg.kind === 'jackpotHour') {
    sfx.jackpotHour();
    slots.setOddsBoost(cfg.slotOdds);
    roulette.setJackpotMul(cfg.rouletteJackpotMul);
  } else sfx.eventStart();
  if (game.modeId === 'coop' && coopRoom.isHost && !ev?.remote) {
    coopSync.hostBroadcastEventStart(id, director.serializeEvent(ev));
  }
};
director.onEnd = (id, cfg) => {
  if (cfg.kind === 'jackpotHour') {
    slots.setOddsBoost(null);
    roulette.setJackpotMul(1);
  }
  if (game.modeId === 'coop' && coopRoom.isHost) {
    coopSync.hostBroadcastEventEnd(id);
  }
};
director.onAirstrikeImpact = (pos, cfg) => explode(pos, cfg.radius, cfg.enemyDamage, true, null, cfg.damage);
director.onShellIncoming = () => sfx.whistle();
director.onSupplyLanded = (x, z, rarity) => {
  const lid = game.modeId === 'coop' && coopRoom.isHost ? coopSync.nextLootId() : null;
  chests.spawnDrop(x, z, rarity, lid);
  if (game.modeId === 'coop' && coopRoom.isHost && lid != null) {
    coopRoom.broadcastHost(MSG.LOOT_SPAWN, { lid, x: Number(x.toFixed(2)), z: Number(z.toFixed(2)), rarity }, { reliable: true });
  }
  _gFrom.set(x, 0, z);
  effects.landDust(_gFrom, 1.4);
  effects.addTrauma(0.15);
  sfx.supplyLand();
  ui.toast('🪂 SUMINISTROS ENTREGADOS', '#7dff6a');
};
director.onChipDrop = (pos) => {
  if (game.modeId === 'coop' && coopRoom.isHost) {
    const cid = coopSync.nextCoinGroupId();
    coins.drop(pos, 1, 1, cid);
    coopRoom.broadcastHost(MSG.COIN_DROP, {
      cid, x: Number(pos.x.toFixed(2)), y: Number(pos.y.toFixed(2)), z: Number(pos.z.toFixed(2)), count: 1, value: 1,
    }, { reliable: true });
    return;
  }
  coins.drop(pos, 1, 1);
};
director.onLightning = () => {
  ui.lightning();
  sfx.thunder();
  _gFrom.set(player.position.x + (Math.random() - 0.5) * 40, 30, player.position.z + (Math.random() - 0.5) * 40);
  effects.flashLight(_gFrom, 0xcfe0ff, 260, 0.35);
  if (game.modeId === 'coop' && coopRoom.isHost) coopSync.hostBroadcastLightning();
};
director.onWeather = (overlay, k) => ui.setWeather(overlay, k);

coins.onCollect = (value, _pos, collectorTarget = null, netId = null) => {
  if (game.modeId === 'coop' && coopRoom.isHost) {
    const cidTarget = collectorTarget?.id ?? coopRoom.localId;
    if (netId != null) {
      coopRoom.broadcastHost(MSG.COIN_COLLECTED, { cid: netId, collectorId: cidTarget }, { reliable: false });
    }
    if (!collectorTarget || collectorTarget.isLocal) {
      coopSync.hostAddPeerCoins(coopRoom.localId, value);
      addCoins(value);
      sfx.coin();
    } else {
      const amt = Math.max(1, Math.round(value));
      coopSync.hostAddPeerCoins(collectorTarget.id, amt);
      coopRoom.sendToPeer(collectorTarget.id, MSG.COIN_GRANT, { targetId: collectorTarget.id, amount: amt }, true);
    }
    return;
  }
  addCoins(value);
  sfx.coin();
};

player.onLand = (impact) => {
  if (impact > 7) effects.addTrauma(CONFIG.effects.landTrauma);
};

player.onHeal = (amount) => {
  ui.setHealth(player.health, player.maxHealth);
};
player.onAirJump = () => {
  sfx.airJump();
  effects.landDust(player.position, 0.4);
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
  const epoch = game.mapEpoch;
  let given = 0;
  for (let i = 0; i < bursts; i++) {
    const n = Math.max(0, Math.min(per, total - per * i));
    if (n <= 0) continue;
    later(0.15 * i, () => {
      // Si entretanto se cambió de mapa, la máquina ya no existe: se cobra directamente
      if (epoch !== game.mapEpoch) addCoins(n);
      else coins.drop(machine.trayPoint, n);
    });
    given += n;
  }
  return given;
}

/** Trampa: soldados caen alrededor de la máquina. */
function ambush(machine, n) {
  if (game.modeId === 'coop' && !coopRoom.isHost) return;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 5 + Math.random() * 3;
    const lim = world.half - 1.5;
    const x = Math.max(-lim, Math.min(lim, machine.front.x + Math.cos(a) * r));
    const z = Math.max(-lim, Math.min(lim, machine.front.z + Math.sin(a) * r));
    const dx = machine.front.x - x, dz = machine.front.z - z, len = Math.hypot(dx, dz) || 1;
    // Ligado al mapa: tras un cambio de mapa, (x, z) podría caer dentro de una pared
    later(i * 0.25, () => enemies.spawn(waves.pickType(waves.wave + 1), x, z, Math.max(1, waves.wave), dx / len, dz / len), true);
  }
}

const rewards = createRewards({
  player, weapons, buffs, ui, addCoins, chipShower, ambush,
  queuePerkPick, grantRelic, grantCurse, healPlayer, addMaxHealth, grantShield,
});

/** Aplica el premio de una tirada (según su `effect`). Devuelve el detalle para la vista de la máquina. */
slots.onPrize = (id, prize, machine) => {
  machine._lastPrizeId = id;
  const lostBet = rewards.isLoss(prize);
  if (lostBet) game.coinsLost += machine.lastCost ?? machine.cfg.cost;
  progression.recordGambleOutcome({ won: !lostBet, jackpot: prize.rarity === 'legendary' });
  return rewards.applySlotPrize(id, prize, machine);
};
slots.onSpinDone = (machine) => {
  if (game.modeId === 'coop' && coopRoom.isHost) {
    coopSync.hostFinishSlot(machine.cfg.id, coopRoom.localId, machine._lastPrizeId ?? 'nothing');
  }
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
      if (reward.shield) parts.push(grantShield(reward.shield));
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
    case 'shield':
      // Tamaño: amount → size → rareza del cofre (CONFIG.shield.byRarity)
      return grantShield({ amount: reward.amount, size: reward.size, rarity });
    case 'buff': {
      buffs.add(reward.buff);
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
      if (reward.shield) list.push(grantShield(reward.shield));
      return list.join(' · ');
    }
    case 'weapon': {
      const txt = weapons.giveRandom({ minRarity: reward.minRarity ?? null, experimental: Boolean(reward.experimental) });
      if (reward.upgrade) return `${txt} + ${weapons.upgradeCurrent()}`;
      return txt;
    }
    case 'relic':
      return grantRelic();
    case 'perkPick':
      queuePerkPick({ title: 'PROTOCOLO DE MEJORA', subtitle: 'Encontrado en una caja de suministros' });
      return 'Elige una mejora';
    case 'legendaryWeapon': {
      const txt = weapons.give('legendary', { rarity: 'legendary' });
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
      return grantShield({ amount: cfg.amount, size: cfg.size });
    case 'buff': {
      const opts = CONFIG.randomBuffs;
      const b = opts[Math.floor(Math.random() * opts.length)];
      buffs.add(b);
      return `${CONFIG.buffs[b].icon} ${CONFIG.buffs[b].name} (${CONFIG.buffs[b].duration}s)`;
    }
    case 'upgrade':
      return weapons.upgradeCurrent();
    case 'perk':
      queuePerkPick({ title: 'MEJORA DE LA RULETA', subtitle: 'La bolita ha caído en 🧬', rarityBoost: 1.2 });
      return 'Elige una mejora roguelike';
    case 'jackpot': {
      const wText = weapons.give(cfg.weapon, { rarity: 'legendary' });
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
roulette.onCoopBet = (bet) => coopSync.sendRouletteBet(bet);
roulette.onCoopReady = () => coopSync.sendRouletteReady();
roulette.onClose = () => {
  ui.setRouletteMode(false);
  if (game.modeId === 'coop') return;
  finishIntermission(game.pendingRouletteWave || waves.wave);
};

// =============================================================
//  Oleadas
// =============================================================
waves.onWaveStart = (n, hasBoss = false) => {
  if (game.modeId === 'coop' && coopRoom.isHost) {
    coopSync.hostRespawnDeadPlayers(world.getPlayerSpawn());
    coopSync.broadcastWaveState(waves);
  }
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
  director.onWaveStart();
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
  records.submitMapWave(game.currentMapId, n); // "mejor oleada" en la selección de mapa
  // Tras cada jefe: elige una mejora (y a veces un pacto maldito)
  if (CONFIG.perks.picker.afterBoss && CONFIG.waves.bossEvery > 0 && n % CONFIG.waves.bossEvery === 0) {
    if (game.modeId === 'coop') {
      if (coopRoom.isHost) {
        coopSync.hostStartPerkPicks({
          title: 'JEFE ABATIDO',
          subtitle: 'Elige una mejora para el resto de la partida',
          rarityBoost: CONFIG.perks.picker.bossRarityBoost,
          curse: true,
        });
      }
    } else {
      queuePerkPick({
        title: 'JEFE ABATIDO', subtitle: 'Elige una mejora para el resto de la partida',
        rarityBoost: CONFIG.perks.picker.bossRarityBoost, curse: true,
      });
    }
  }
  game.pendingRouletteWave = n;
  game.intermissionPending = true;
  if (game.modeId === 'coop') {
    if (coopRoom.isHost) {
      coopSync.broadcastWaveState(waves);
      waves.locked = true;
      later(CONFIG.roulette.openDelay, () => {
        if (fsm.is(STATES.PLAYING) && waves.state === 'intermission' && waves.locked && !roulette.isOpen) {
          game.waitingRoulette = true;
          game.rouletteWaitT = 0;
        }
      });
    }
    return;
  }
  waves.locked = true;
  if (game.mode?.roulette) {
    later(CONFIG.roulette.openDelay, () => {
      if (fsm.is(STATES.PLAYING) && waves.state === 'intermission' && waves.locked && !roulette.isOpen) {
        game.waitingRoulette = true;
        game.rouletteWaitT = 0;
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
waves.getPersistentModifiers = () => ({
  healthMul: perks.stats.enemyHealthMul,
  damageMul: perks.stats.enemyDamageMul,
  speedMul: perks.stats.enemySpeedMul,
  countMul: perks.stats.enemyCountMul,
});

let coopWaveSyncT = 0;
let coopSpectateIdx = 0;
let coopReviveHoldT = 0;
let coopLastReviveTarget = null;
const _specCamPos = new THREE.Vector3();
const _specLookAt = new THREE.Vector3();

const modeCtx = {
  world, player, weapons, enemies, bullets, grenades, coins, slots, chests, combo, buffs, effects, waves, ui,
  input, scene, settings,
  stats: game,
  coopPlayerCount: () => coopRoom.players.length,
  isCoopHost: () => game.modeId === 'coop' && coopRoom.isHost,
  getCoopScale: () => computeCoopScaling(coopRoom.players.length, coopRoom.difficulty),
  getCoopTargets: () => coopSync.getAliveTargets(player),
  getCoopSquadResult: () => coopSync.lastSquadResult,
  syncCoopWave: (dt) => {
    coopWaveSyncT += dt;
    if (coopWaveSyncT >= 1.0) {
      coopWaveSyncT = 0;
      coopSync.broadcastWaveState(waves);
    }
  },
  endRun: (reason) => finishRun(reason),
};

/**
 * Deja la arena y los sistemas en su estado inicial.
 * Con `keepLoading` no oculta la pantalla de carga (la usa startRun, que la gestiona él).
 */
function cleanArena({ keepLoading = false } = {}) {
  storyMode.dispose();
  player.reset();
  weapons.reset();
  enemies.clear();
  bullets.clear();
  grenades.clear();
  enemyGrenades.clear();
  coins.clear();
  coopSync.clear();
  effects.clear();
  buffs.clear();
  shield.clear(); // partida nueva: sin escudo (entre oleadas y mapas se conserva)
  ui.setShield(0, 0);
  director.reset();
  perkPicker.reset();
  game.pendingPicks.length = 0;
  game.pickReq = null;
  game.seenTypes = new Set();
  slots.setOddsBoost(null);
  roulette.setJackpotMul(1);
  ui.setWeather('storm', 0);
  ui.setWeather('fog', 0);
  ui.setEvents([]);
  game.baseMaxHealth = player.maxHealth;
  game.baseDashCooldown = player.dashCooldownMax;
  perks.reset();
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
  game.pendingMapId = null;
  game.intermissionPending = false;
  game.rouletteWaitT = 0;
  game.mapEpoch++;
  smokeTimer = 0;
  moteAccum = 0;
  if (!autotest?.botActive) input.resetState();
  game.coins = 0;
  game.coinsEarned = 0;
  game.coinsSpent = 0;
  game.coinsLost = 0;
  game.kills = 0;
  game.runTime = 0;   // segundos jugados (sin pausas): lo valida el ranking online
  game.runId = null;
  game.hitStop = 0;
  game.wasCrouching = false;
  game.waitingRoulette = false;
  game.pendingRouletteWave = 0;
  game.transitioning = false;
  if (!keepLoading) ui.hideMapLoading();
  ui.setHealth(player.health, player.maxHealth);
  ui.setWave(0);
  ui.setCoins(0);
}

function startRun(modeId, options = null) {
  const coopStart = modeId === 'coop' ? options?.coopStart : null;
  const coopLateJoin = modeId === 'coop' ? options?.coopLateJoin : null;
  const storyChapter = modeId === 'story' ? getChapter(options?.chapterId ?? 'chapter01') : null;
  const startMapId = storyChapter?.mapId ?? coopLateJoin?.mapId ?? coopStart?.mapId ?? selectedStartMapId();
  game.startMapId = startMapId;
  const startMap = getMap(startMapId);
  const tr = CONFIG.maps.transition;

  // Pantalla de carga INMEDIATAMENTE, antes de cualquier trabajo pesado.
  ui.showMapLoading(startMap, tr);
  game.transitioning = true; // bloquea la entrada mientras se ve la carga

  // Dos rAF: el primero deja que el navegador aplique la clase .active del loading y el
  // segundo garantiza que ya lo ha PINTADO antes de bloquear el hilo con la reconstrucción.
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      try {
        const hostCoop = modeId === 'coop' && coopRoom.isHost;
        game.mapMode = modeId === 'story'
          ? 'fixed'
          : modeId === 'coop'
            ? (hostCoop ? (settings.get('mapMode') ?? 'rotation') : 'fixed')
            : (settings.get('mapMode') ?? 'rotation');
        game.fixedMapId = storyChapter ? startMapId : (coopStart || coopLateJoin) ? startMapId : (settings.get('mapId') ?? CONFIG.maps.defaultId);

        // keepLoading: el loading ya está en pantalla, no hay que ocultarlo ni mostrarlo de nuevo
        cleanArena({ keepLoading: true });
        game.transitioning = true; // cleanArena lo pone a false

        const mods = progression.getLoadoutModifiers();
        applyLoadoutToSystems();

        applyMap(startMapId, { teleport: false });

        const spawn = coopLateJoin?.spawn ?? (coopStart ? coopRoom.spawnForSelf(coopStart) : null) ?? world.getPlayerSpawn();
        player.reset(mods, spawn);
        game.baseMaxHealth = player.maxHealth;
        game.baseDashCooldown = player.dashCooldownMax;
        perks.reset();
        weapons.reset(mods.startWeapon);
        progression.beginRun();

        const startChips = modeId === 'story'
          ? 0
          : coopLateJoin
            ? (coopLateJoin.startChips ?? CONFIG.coop.lateJoinChips)
            : (mods.bonusStartChips + progression.consumePendingBonusChips());
        if (startChips > 0) {
          addCoins(startChips);
          later(0.6, () => ui.toast('+' + startChips + ' FICHAS INICIALES', '#f2c14e'));
        }
        ui.setHealth(player.health, player.maxHealth);

        const mode = getMode(modeId) ?? getMode(CONFIG.modes.defaultMode);
        game.mode = mode;
        game.modeId = mode.id;
        game.runId = (mode.id === 'coop' && coopRoom.currentRunId) ? coopRoom.currentRunId : online.newRunId(); // identifica la partida en el ranking
        director.remoteOnly = mode.id === 'coop' && !coopRoom.isHost;
        mode.start(modeCtx, options);
        if (mode.id === 'coop') {
          coopSync.initPlayers(startChips);
          if (coopLateJoin) {
            waves.wave = coopLateJoin.wave ?? 0;
            waves.state = coopLateJoin.waveState ?? 'intermission';
            waves.timer = coopLateJoin.timer ?? 4;
            ui.setWave(waves.wave);
            for (const idx of coopLateJoin.paidChestsUsed ?? []) {
              if (chests.paidChests[idx]) chests.paidChests[idx].usesLeft = 0;
            }
            for (const evId of coopLateJoin.activeEvents ?? []) {
              director.startRemote(evId);
            }
          }
        }
        initAudio();
        music.start();

        // Mantiene el loading visible el tiempo configurado y lo oculta después.
        // setTimeout (y no later()) para que no dependa del bucle de juego ni de pausas.
        const hold = Math.max(0.2, tr.holdTime ?? 1.1);
        setTimeout(() => {
          ui.hideMapLoading();
          game.transitioning = false;
          if (fsm.is(STATES.PLAYING) && !roulette.isOpen) input.requestLock();
        }, hold * 1000);
      } catch (err) {
        game.transitioning = false;
        ui.hideMapLoading();
        errors.report(err, 'inicio de partida');
      }
    });
  });
}

function finishRun(reason = 'death') {
  if (!fsm.is(STATES.PLAYING)) return;
  const result = game.mode?.end(modeCtx, reason) ?? {
    score: 0, wave: waves.wave, kills: game.kills, coins: game.coinsEarned, coinsLost: game.coinsLost, bestCombo: combo.best,
  };
  if (game.modeId === 'story') {
    if (result?.victory) records.submitStoryChapter(result.chapterId, result);
    fsm.set(STATES.GAMEOVER, { result, storyResult: true });
    return;
  }
  const recordInfo = game.modeId ? records.submit(game.modeId, result) : { newBest: false };
  const progressionSummary = progression.finishRun();
  fsm.set(STATES.GAMEOVER, { result, recordInfo, progressionSummary });
  submitOnlineResult(result);
}

/**
 * Envía el resultado al ranking online (o lo deja en cola si no hay red).
 * El récord local (records.submit) se guarda siempre, haya conexión o no.
 */
function submitOnlineResult(result) {
  let motivo = '';
  if (CONFIG.debug.enabled) motivo = 'Modo depuración activo: esta partida no cuenta para el ranking.';
  else if (game.godMode || autotest?.active) motivo = 'Partida del test automático: no cuenta para el ranking.';
  else if (game.mode?.onlineRanking === false) motivo = 'El modo cooperativo todavía no envía puntuaciones al ranking.';
  else if (!game.runId || !game.modeId) motivo = 'Esta partida no cuenta para el ranking.';
  else if ((result?.wave ?? 0) < 1) motivo = 'Has caído antes de la primera oleada: no cuenta para el ranking.';

  const squad = result?.squad ?? game.squad ?? null;
  if (squad) {
    let payload = null;
    if (!motivo) {
      const built = buildSquadReportPayload({
        runId: squad.runId ?? game.runId,
        modo: game.modeId,
        mapa: squad.mapa ?? (game.mapMode === 'fixed' ? game.startMapId : 'rotation'),
        teamResult: {
          ...squad,
          wave: result.wave,
          kills: result.kills,
          bestCombo: result.bestCombo ?? 0,
          coins: result.coins ?? 0,
          durationS: squad.durationS ?? Math.max(1, Math.floor(game.runTime)),
        },
        hostDisconnected: false,
      });
      payload = built.payload;
      if (!payload && built.motivo) motivo = built.motivo;
    }
    online.handleSquadRunEnd(payload, motivo).catch((err) => console.warn('[online] envío squad:', err));
    return;
  }

  const payload = motivo ? null : {
    run_id: game.runId,
    modo: game.modeId,
    mapa: game.mapMode === 'fixed' ? game.startMapId : 'rotation',
    oleada: Math.round(result.wave),
    kills: Math.round(result.kills),
    puntuacion: Math.round(result.score),
    mejor_combo: Math.round(result.bestCombo ?? 0),
    fichas: Math.round(result.coins ?? 0),
    duracion_s: Math.max(1, Math.floor(game.runTime)),
  };
  online.handleRunEnd(payload, motivo).catch((err) => console.warn('[online] envío:', err));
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
    if (game.modeId === 'coop' && coopRoom.inRoom) coopRoom.leaveRoom();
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
      startRun(modeId, data);
    }
    menu.hideAll();
    ui.setHudMode('visible');
    music.pause(false);
    if (perkPicker.isOpen) perkPicker.root.classList.remove('hidden');
    if (roulette.isOpen) {
      roulette.setHidden(false);
    } else if (!perkPicker.isOpen) {
      input.requestLock();
    }
  },
  update(dt) {
    updatePlaying(dt);
  },
});

fsm.on(STATES.PAUSED, {
  enter() {
    input.exitLock(); // pausa por foco perdido, error o test: que el ratón quede libre
    input.resetState(); // ninguna tecla/clic se queda "pegado" al volver
    ui.setScope(false);
    ui.setHudMode('dim');
    music.pause(true);
    if (roulette.isOpen) roulette.setHidden(true);
    if (perkPicker.isOpen) perkPicker.root.classList.add('hidden');
    menu.show('pause');
  },
  update(dt) {
    if (game.modeId === 'coop') coopSync.update(dt, player, weapons.current?.id ?? 'rifle');
  },
});

fsm.on(STATES.GAMEOVER, {
  enter(_prev, { result, recordInfo, progressionSummary, storyResult } = {}) {
    input.exitLock();
    // Morir durante un cambio de mapa: que la pantalla de carga no tape el resumen
    ui.hideMapLoading();
    game.transitioning = false;
    game.pendingMapId = null;
    game.waitingRoulette = false;
    timers.length = 0;
    slots.reset();
    chests.reset();
    roulette.reset();
    perkPicker.reset();
    game.pendingPicks.length = 0;
    director.clear();
    ui.setRouletteMode(false);
    ui.setScope(false);
    ui.setHudMode('dim');
    ui.clearCoopHud();
    if (game.modeId === 'coop' && coopRoom.inRoom) coopRoom.leaveRoom();
    if (storyResult) {
      if (result?.victory) sfx.levelUp(); else sfx.gameOver();
      music.stop();
      menu.showStoryResults(result);
      return;
    }
    sfx.gameOver();
    music.stop();
    menu.showGameOver(result, { ...recordInfo, progressionSummary });
  },
});

let activeTrailer = null;

function launchTrailer({ onFinish }) {
  if (activeTrailer) {
    activeTrailer.dispose();
    activeTrailer = null;
  }
  try {
    menu.hideAll();
    ui.setHudMode('hidden');
    music.stop();
    const tr = new StoryTrailer({
      settings,
      onDone: (skipped) => {
        activeTrailer = null;
        onFinish?.(skipped);
      },
      onError: (err) => {
        console.warn('[trailer] error en cinemática, saltando:', err);
        activeTrailer = null;
        onFinish?.(true);
      },
    });
    activeTrailer = tr;
    tr.start();
  } catch (err) {
    console.warn('[trailer] no se pudo iniciar la cinemática, saltando:', err);
    activeTrailer = null;
    onFinish?.(true);
  }
}

// Callbacks de menú y Pointer Lock
menu.onPlay = (modeId) => {
  initAudio();
  if (modeId === 'coop') {
    coopLobby.open(menu.current === 'modes' ? 'modes' : 'main');
    return;
  }
  if (modeId === 'story') {
    menu.show('story');
    return;
  }
  fsm.set(STATES.PLAYING, { modeId, restart: true });
};
menu.onPlayStoryChapter = (chapterId) => {
  initAudio();
  storyMode.clearCheckpoint();
  game.storyChapterId = chapterId;
  const ch = getChapter(chapterId);
  const watched = records.getStoryProgress().trailerWatched;
  if (ch.hasTrailer && !watched) {
    launchTrailer({
      onFinish: () => {
        records.setStoryTrailerWatched(true);
        fsm.set(STATES.PLAYING, { modeId: 'story', chapterId, restart: true });
      },
    });
    return;
  }
  fsm.set(STATES.PLAYING, { modeId: 'story', chapterId, restart: true });
};
menu.onWatchTrailer = () => {
  initAudio();
  launchTrailer({
    onFinish: () => {
      records.setStoryTrailerWatched(true);
      menu.show('story');
    },
  });
};
menu.onRetryStory = () => {
  initAudio();
  fsm.set(STATES.PLAYING, {
    modeId: 'story',
    chapterId: game.storyChapterId ?? 'chapter01',
    fromCheckpoint: true,
    restart: true,
  });
};
menu.onResume = () => {
  initAudio();
  fsm.set(STATES.PLAYING);
};
menu.onRetry = () => {
  initAudio();
  if (game.modeId === 'coop') {
    fsm.set(STATES.MENU);
    coopLobby.open('main');
    return;
  }
  fsm.set(STATES.PLAYING, { modeId: game.modeId, restart: true });
};
menu.onQuitToMenu = () => {
  fsm.set(STATES.MENU);
};

/** Pausa "segura" desde cualquier situación de juego (foco perdido, error, puntero...). */
function autoPause() {
  if (autotest?.botActive) return; // el bot juega sin ratón ni foco
  if (fsm.is(STATES.PLAYING)) fsm.set(STATES.PAUSED);
}

// Salir del Pointer Lock (ESC, Alt+Tab, notificación del sistema...) pausa la partida,
// salvo si la ruleta liberó el ratón a propósito
input.onLockChange = (locked) => {
  if (!locked && !roulette.isOpen && !perkPicker.isOpen && game.pendingPicks.length === 0) autoPause();
};
// El navegador rechazó el Pointer Lock (pedido sin gesto o justo después de ESC):
// sin esto la partida seguiría corriendo sin poder apuntar ni abrir la pausa
input.onLockError = () => {
  if (!roulette.isOpen && !perkPicker.isOpen) autoPause();
};

// Ventana sin foco o pestaña en segundo plano: pausa (aunque la ruleta esté abierta)
window.addEventListener('blur', () => autoPause());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    autoPause();
    if (!autotest?.botActive) setAudioSuspended(true);
  } else {
    setAudioSuspended(false);
    clock.getDelta(); // descarta el tiempo pasado en segundo plano
  }
});

// Aviso de error: la partida se pausa para que no siga corriendo sin control
errors.onShow = () => {
  if (fsm.is(STATES.PLAYING)) {
    if (autotest?.botActive) return; // el bot anota el error y sigue
    fsm.set(STATES.PAUSED);
  }
  input.exitLock();
};
errors.onMenu = () => {
  try {
    if (fsm.is(STATES.MENU)) menu.show('main');
    else fsm.set(STATES.MENU);
  } catch (err) {
    errors.report(err, 'volver al menú');
  }
};

// Avisos del guardado (corrupto, sin almacenamiento, cuota llena)
saveStore.onWriteError = () => ui.toast('⚠ NO SE PUDO GUARDAR EL PROGRESO', '#ff6e61');
saveStore.warnings.forEach((w, i) => setTimeout(() => ui.toast(`⚠ ${w}`, '#ff6e61'), 800 + i * 2800));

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
    // Solo con una oleada en curso: repetirlo en la intermisión abría la ruleta dos veces
    const inWave = waves.state !== 'intermission' || waves.wave === 0;
    if (inWave && !roulette.isOpen && !slots.busy && !game.transitioning && !game.pendingMapId) {
      waves.forceClear();
      ui.toast(`DEBUG: Oleada completada (+${d.chipsAmount} fichas)`, '#00f0ff');
    } else {
      ui.toast(`DEBUG: +${d.chipsAmount} fichas`, '#f2c14e');
    }
  }
  if (input.consumePress(d.nextMapKey)) {
    if (debugNextMap()) ui.toast(`DEBUG: ZONA → ${world.currentMap.nombre}`, '#00f0ff');
    else ui.toast('DEBUG: espera a terminar la interacción', '#ff6e61');
  }
  if (input.consumePress(d.statsKey)) togglePerfPanel();
  if (input.consumePress(d.eventKey)) {
    const ids = Object.keys(CONFIG.events.types);
    game.debugEventIdx = ((game.debugEventIdx ?? -1) + 1) % ids.length;
    const id = ids[game.debugEventIdx];
    const ok = director.start(id, { player, world, wave: waves.wave, waveActive: true });
    ui.toast(ok ? `DEBUG: evento ${CONFIG.events.types[id].name}` : `DEBUG: ${id} no disponible`, '#00f0ff');
  }
  if (input.consumePress(d.perkKey)) queuePerkPick({ title: 'DEBUG', subtitle: 'Elección de prueba', curse: true });
}

/** Cambio de mapa inmediato (depuración y test automático). No toca waves.locked. */
function debugNextMap() {
  if (game.transitioning || game.pendingMapId || slots.busy || chests.busy || roulette.isOpen) return false;
  rebuildArena(nextMapId(world.currentMap.id, 'fixed'));
  return true;
}

function togglePerfPanel() {
  game.debugStats = !perf.visible;
  perf.toggle(game.debugStats);
}

// =============================================================
//  Bucle de juego
// =============================================================
// Reloj propio (THREE.Clock está obsoleto): solo hace falta el delta entre frames
const clock = {
  last: performance.now(),
  getDelta() {
    const now = performance.now();
    const d = (now - this.last) / 1000;
    this.last = now;
    return Math.max(0, d);
  },
};

function updatePlaying(dt) {
  game.runTime += dt; // tiempo real jugado (la pausa no llama a updatePlaying)
  // Hit-stop: al matar, el juego se ralentiza unos milisegundos
  let gameDt = dt;
  if (game.hitStop > 0) {
    game.hitStop -= dt;
    gameDt *= CONFIG.effects.hitStopScale;
  }

  debugKeys();

  // Abrir la ruleta cuando termine el retraso, sin tragaperras/cofre en marcha y con la
  // arena vacía: dentro de la ruleta no puedes moverte, así que una emboscada de la
  // tragaperras o una bala en vuelo te matarían sin poder defenderte.
  // Elecciones de mejora pendientes: se abren cuando no hay nada a medias
  if (game.pendingPicks.length && !perkPicker.isOpen && !slots.busy && !chests.busy &&
    !game.transitioning && !(roulette.isOpen && roulette.spinning)) {
    openNextPerkPick();
  }

  if (game.waitingRoulette && !roulette.isOpen) {
    game.rouletteWaitT += dt;
    const arenaClear = enemies.count === 0 && bullets.active.length === 0;
    if (!arenaClear && game.rouletteWaitT > 20) {
      // Rezagados que no aparecen (atascados o escondidos): se retiran para no bloquear
      enemies.clear();
      bullets.clear();
    }
    if (!slots.busy && !chests.busy && !perkPicker.isOpen && game.pendingPicks.length === 0 &&
      enemies.count === 0 && bullets.active.length === 0) {
      game.waitingRoulette = false;
      game.intermissionPending = false;
      if (game.modeId === 'coop' && coopRoom.isHost) {
        if (game.mode?.roulette) coopSync.hostOpenRoulette(game.pendingRouletteWave);
        else finishIntermission(game.pendingRouletteWave || waves.wave);
      } else {
        ui.setRouletteMode(true);
        input.exitLock();
        roulette.open(game.pendingRouletteWave);
      }
    }
  }

  // Cambio de mapa pedido: arranca cuando no queda nada a medias
  if (game.pendingMapId && !slots.busy && !chests.busy && !roulette.isOpen) beginPendingTransition();

  // ESC mientras la ruleta está abierta (pausa sin bloquear el puntero)
  if (roulette.isOpen && !roulette.spinning && input.consumePress('Escape')) {
    fsm.set(STATES.PAUSED);
    return;
  }

  // Mientras juegas a la tragaperras, la ruleta, eliges mejora, cambias de mapa o estás caído/muerto: no te mueves ni disparas
  const isCoop = game.modeId === 'coop';
  const isCoopHost = isCoop && coopRoom.isHost;
  const isCoopClient = isCoop && !coopRoom.isHost;
  const coopStatus = isCoop ? coopSync.localStatus : 'alive';
  const busy = slots.busy || roulette.isOpen || game.transitioning || perkPicker.isOpen;
  const cantAct = busy || coopStatus !== 'alive';
  // Mundo congelado (solo en solitario; en cooperativo el mundo sigue vivo)
  const frozen = !isCoop && (slots.busy || perkPicker.isOpen);
  player.inputEnabled = !cantAct;
  player.downed = isCoop && coopStatus === 'downed';
  player.regenBlocked = busy || coopStatus !== 'alive';
  player.focus = slots.focusPoint;
  player.zoomFov = slots.busy ? 50 : weapons.zoomFov;
  player.speedMul = (buffs.has('speed') ? CONFIG.buffs.speed.multiplier : 1) * perks.stats.moveSpeedMul;
  player.regenBonus = perks.stats.regen + (buffs.has('regenBoost') ? CONFIG.buffs.regenBoost.regen : 0);

  const inStoryCutscene = game.modeId === 'story' && storyMode.subState?.endsWith('cutscene');
  const driving = game.modeId === 'story' && storyMode.playerVehicle?.occupied;
  if (!driving && !inStoryCutscene) {
    player.update(gameDt, world);
    // Linterna táctica opcional en el arma [F]
    if (input.consumePress('KeyF')) {
      if (!player._flashlight) {
        const fl = new THREE.SpotLight(0xfff4dc, 12, 42, 0.45, 0.4, 1.2);
        const tgt = new THREE.Object3D();
        tgt.position.set(0, -0.1, -18);
        camera.add(fl, tgt);
        fl.target = tgt;
        fl.visible = false;
        player._flashlight = fl;
      }
      player._flashlight.visible = !player._flashlight.visible;
      sfx.uiClick();
    }
  }

  // Cámara de espectador si el jugador murió en cooperativo
  let spectateName = '';
  if (isCoop && coopStatus === 'dead') {
    const specs = coopSync.getSpectateTargets();
    if (specs.length) {
      if (input.consumeClick() || input.consumePress('KeyD')) coopSpectateIdx = (coopSpectateIdx + 1) % specs.length;
      if (input.consumePress('KeyA')) coopSpectateIdx = (coopSpectateIdx - 1 + specs.length) % specs.length;
      const target = specs[coopSpectateIdx % specs.length];
      spectateName = target.name;
      const backX = Math.sin(target.curYaw) * 3.4;
      const backZ = Math.cos(target.curYaw) * 3.4;
      _specCamPos.set(target.curPos.x + backX, target.curPos.y + 2.1, target.curPos.z + backZ);
      _specLookAt.set(target.curPos.x, target.curPos.y + 1.3, target.curPos.z);
      camera.position.lerp(_specCamPos, Math.min(1, 10 * dt));
      camera.lookAt(_specLookAt);
    }
  }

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
  const enemyHitboxes = isCoopClient ? coopSync.getRemoteEnemyBodies() : enemies.bodies;
  for (let i = 0; i < enemyHitboxes.length; i++) _rayTargets.push(enemyHitboxes[i]);
  for (let i = 0; i < world.solidMeshes.length; i++) _rayTargets.push(world.solidMeshes[i]);
  if (!driving && !inStoryCutscene) {
    weapons.update(gameDt, input, _rayTargets, player, !cantAct);
  }
  if (!fsm.is(STATES.PLAYING)) return; // una explosión propia puede haber matado al jugador

  // Reanimación en cooperativo (mantener E cerca de un aliado derribado)
  let revivingId = null;
  let reviveUi = null;
  if (isCoop && coopStatus === 'alive' && !busy) {
    const revCand = coopSync.getReviveCandidate(player);
    if (revCand) {
      if (input.isDown('KeyE')) {
        revivingId = revCand.player.id;
        coopReviveHoldT = coopLastReviveTarget === revivingId ? coopReviveHoldT + dt : dt;
        coopLastReviveTarget = revivingId;
        reviveUi = { name: revCand.player.name, progress: Math.min(1, coopReviveHoldT / CONFIG.coop.reviveTime) };
      } else {
        coopReviveHoldT = 0;
        coopLastReviveTarget = null;
      }
    } else {
      coopReviveHoldT = 0;
      coopLastReviveTarget = null;
    }
  } else {
    coopReviveHoldT = 0;
    coopLastReviveTarget = null;
  }

  if (isCoop) {
    coopSync.update(dt, player, weapons.current?.id ?? 'rifle', { shieldVal: shield.value, revivingId });
    // El anfitrión detecta cuando un cliente cae a 0 de vida
    if (isCoopHost) {
      for (const p of coopRoom.players) {
        if (!p.isHost && p.status === 'alive' && p.health <= 0) {
          coopSync.hostDownPlayer(p.id);
        }
      }
    }
  }

  const coopTargets = isCoop ? coopSync.getAliveTargets(player) : null;
  if (!isCoopClient) {
    enemies.sightMul = director.sightMul;
    enemies.hearMul = director.hearMul ?? 1;
    if (!frozen) enemies.update(gameDt, isCoopHost ? coopTargets : player, world);
    aiDebug.update(enemies);
    if (!fsm.is(STATES.PLAYING)) return;
  }
  if (!frozen) bullets.update(gameDt, isCoopHost ? coopTargets : player, world, isCoopClient);
  if (!fsm.is(STATES.PLAYING)) return;
  if (!frozen) grenades.update(gameDt, world, enemies);
  if (!frozen) enemyGrenades.update(gameDt, world);
  if (!fsm.is(STATES.PLAYING)) return;
  if (!frozen && !roulette.isOpen && !game.transitioning) {
    director.update(gameDt, { waveActive: waves.state !== 'intermission', wave: waves.wave, player, world });
    if (!fsm.is(STATES.PLAYING)) return;
  }
  coins.update(gameDt, isCoop ? coopTargets : player, isCoopClient);
  game.mode?.update(gameDt, modeCtx);
  slots.update(dt, player, input, { managePrompt: false });
  chests.update(dt);
  roulette.update(dt);
  if (!roulette.isOpen && !game.transitioning) buffs.update(gameDt);

  // Interacción unificada con [E]: prioridad a reanimar en cooperativo, luego cofre o tragaperras
  // (en Modo Historia los avisos [E] los gestiona storyMode.update)
  if (game.modeId !== 'story' && !cantAct) {
    const revCand = isCoop ? coopSync.getReviveCandidate(player) : null;
    if (revCand && !reviveUi) {
      ui.showPrompt(`[E] Mantener para reanimar a ${revCand.player.name}`, false);
    } else if (!reviveUi) {
      const chestInfo = chests.nearestInteractable(player);
      const slotInfo = slots.nearestInteractable(player);
      const useChest = chestInfo && (!slotInfo || chestInfo.dist <= slotInfo.dist);
      const activePrompt = useChest ? chestInfo : slotInfo;
      ui.showPrompt(activePrompt?.text ?? null, activePrompt?.bad ?? false);
      if (activePrompt && input.consumePress('KeyE')) {
        if (useChest) {
          if (isCoop && chestInfo.chest.isPaid) {
            coopSync.sendPaidChestReq(chests.paidChestIndexOf(chestInfo.chest));
          } else if (isCoopClient && !chestInfo.chest.isPaid && chestInfo.chest.lootId != null) {
            coopSync.sendClaimLoot(chestInfo.chest.lootId);
          } else {
            const ok = chests.interact(chestInfo);
            if (!ok) ui.shakePrompt();
            else if (isCoopHost && !chestInfo.chest.isPaid && chestInfo.chest.lootId != null) {
              coopRoom.broadcastHost(MSG.LOOT_CLAIMED, { lid: chestInfo.chest.lootId, claimerId: coopRoom.localId }, { reliable: true });
            }
          }
        } else if (isCoop) {
          coopSync.sendSlotReq(slotInfo.machine.cfg.id);
        } else {
          slots.interact(slotInfo);
        }
      }
    } else {
      ui.showPrompt(null);
    }
  } else if (game.modeId !== 'story' && !roulette.isOpen) {
    ui.showPrompt(null);
  }

  if (isCoop) {
    if (!busy) {
      if (input.consumePress(CONFIG.coop.pingKey)) {
        const ray = new THREE.Raycaster();
        ray.setFromCamera(new THREE.Vector2(0, 0), camera);
        const hits = ray.intersectObjects(_rayTargets, false);
        if (hits.length) {
          const h = hits[0];
          const data = h.object.userData;
          if (data?.enemy) {
            coopSync.sendPingMarker({
              kind: 'enemy',
              x: h.point.x, y: h.point.y, z: h.point.z,
              eid: data.remoteEid ?? data.enemy.netId ?? null,
              label: data.enemy.cfg?.name ?? 'Enemigo',
            });
          } else {
            coopSync.sendPingMarker({ kind: 'place', x: h.point.x, y: h.point.y, z: h.point.z, label: 'AQUÍ' });
          }
          sfx.uiClick();
        }
      }
      for (const qc of CONFIG.coop.quickChats) {
        if (input.consumePress(qc.key)) coopSync.sendQuickChat(qc.id);
      }
    }
    ui.updateCoopHud({
      squad: coopSync.getSquadHudList(player, shield.value),
      teamCombo: coopSync.teamCombo,
      localStatus: coopStatus,
      downTimer: coopSync.downTimer,
      spectateName,
      reviveInfo: reviveUi,
      lagged: isCoopClient && coopRoom.getHostSilenceMs() > CONFIG.coop.lagWarnMs,
      camera,
      slotUsers: coopSync.getSlotUsersHud(),
      pings: coopSync.pings,
    });
  }

  for (let i = timers.length - 1; i >= 0; i--) {
    const tm = timers[i];
    if (tm.epoch >= 0 && tm.epoch !== game.mapEpoch) { timers.splice(i, 1); continue; }
    tm.t -= gameDt;
    if (tm.t <= 0) {
      timers.splice(i, 1);
      tm.fn();
      if (!fsm.is(STATES.PLAYING)) return; // la acción pudo terminar la partida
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
  ui.setAmmo(w.mag, weapons.magSize(w), weapons.reserveOf(w), weapons.reloading ? 1 - weapons.reloadT / weapons.reloadTotal : null);
  ui.setWeaponStatus(weapons.hudInfo);
  ui.setScope(weapons.aiming);
  ui.setBuffs(buffs.list());
  ui.setShield(shield.value, shield.capacity);
  ui.setEvents(director.hudList());
}

/** Aberración cromática, viñeta y grano cinematográfico (suavizados). */
const _tint = new THREE.Color();
const _rayTargets = [];
const _sunScreen = new THREE.Vector3();
const _horizonPt = new THREE.Vector3();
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

let loopFailures = 0;

/**
 * Guardia maestra del depurador visual.
 *
 * Se ejecuta cada frame para garantizar que, cuando CONFIG.debug.enabled está
 * desactivado, NINGÚN elemento de depuración se renderice: cajas de colisión,
 * celdas/líneas de la IA enemiga, estelas de balas y la cápsula del jugador.
 *
 * Evita el estado residual ("stale"): si esos depuradores se activaron con el
 * depurador habilitado (F4) y después se deshabilitó, seguían visibles para
 * siempre porque solo el botón de alternancia estaba protegido, no el render.
 *
 * Cuando el depurador está activado se respeta el estado de alternancia del
 * usuario (no se fuerza nada a encender); solo se asegura la visibilidad.
 */
function applyDebugVisibility() {
  const enabled = Boolean(CONFIG.debug.enabled);

  // --- Cajas de colisión del escenario (F4) ---
  if (world) {
    if (!enabled) {
      world._debugColliders = false;
      world.colliderGroup.visible = false;
    } else {
      world.colliderGroup.visible = world._debugColliders;
    }
  }

  // --- Estelas de balas (F4) ---
  if (bullets && bullets._debugLines) {
    bullets._debugLines.visible = enabled ? bullets._debugLines.visible : false;
  }

  // --- Celdas y líneas de depuración de la IA enemiga (F4) ---
  if (aiDebug) {
    if (!enabled) {
      aiDebug.enabled = false;
      aiDebug.root.visible = false;
    } else {
      aiDebug.root.visible = aiDebug.enabled;
    }
  }

  // --- Cápsula de depuración del jugador (F4): solo se oculta/elimina al desactivar.
  if (player && player.setDebugCapsule && !enabled) {
    player.setDebugCapsule(false, scene);
  }
}

function loop() {
  requestAnimationFrame(loop);
  const t0 = performance.now();
  try {
    frame();
    loopFailures = 0;
  } catch (err) {
    // Un error en un frame no debe congelar el juego: se informa, se pausa y se sigue
    // dibujando. Si falla muchos frames seguidos, se deja de reintentar la lógica.
    loopFailures++;
    input.endFrame();
    errors.report(err, 'bucle de juego');
    if (fsm.is(STATES.PLAYING) && !autotest?.botActive) fsm.set(STATES.PAUSED);
    if (loopFailures > 30 && !errors.fatal) {
      errors.reportFatal('EL JUEGO NO PUEDE CONTINUAR',
        `El mismo error se repite en cada frame (${err?.message ?? err}). Recarga la página.`);
    }
  }
  perf.record(lastFrameMs, performance.now() - t0);
}

let lastFrameMs = 16.7;

function frame() {
  if (errors.fatal) return;
  renderer.info.reset();
  // Limitar dt evita saltos enormes si la pestaña estuvo en segundo plano o hubo un tirón
  const rawDt = clock.getDelta();
  const dt = Math.min(rawDt, 0.05);
  lastFrameMs = rawDt * 1000;

  // Un frame de más de 250 ms (vuelta de segundo plano, depurador, carga de shaders)
  // no cuenta para las estadísticas: bajaría la resolución dinámica sin motivo
  if (rawDt < 0.25) {
    fpsAccum += rawDt;
    fpsFrames++;
    if (fpsAccum >= 0.25) {
      currentFps = fpsFrames / fpsAccum;
      fpsAccum = 0;
      fpsFrames = 0;
    }
    updateDynamicResolution(rawDt);
  }
  ui.setFps(settings.get('showFps'), currentFps);

  if (input.consumePress(CONFIG.debug.perfKey)) togglePerfPanel();
  if (CONFIG.debug.enabled && input.consumePress(CONFIG.debug.collisionKey ?? 'F4')) {
    const on = !world._debugColliders;
    world.setDebugColliders(on);
    player.setDebugCapsule(on, scene); // cápsula del jugador con el color de su postura
    aiDebug.enabled = on;
    aiDebug.root.visible = on;
    if (bullets._debugLines) bullets._debugLines.visible = on;
    ui.toast(on ? 'DEBUG COLISIONES + NAV + BALAS: ON' : 'DEBUG COLISIONES + NAV: OFF', '#7dff6a');
  }
  if (world._debugColliders && bullets.debugTrails.length) {
    if (!bullets._debugLines) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(24 * 6), 3));
      const mat = new THREE.LineBasicMaterial({ color: 0xff4422 });
      bullets._debugLines = new THREE.LineSegments(geo, mat);
      bullets._debugLines.frustumCulled = false;
      scene.add(bullets._debugLines);
    }
    const arr = bullets._debugLines.geometry.attributes.position.array;
    let n = 0;
    for (const tr of bullets.debugTrails) {
      arr[n++] = tr.ax; arr[n++] = tr.ay; arr[n++] = tr.az;
      arr[n++] = tr.bx; arr[n++] = tr.by; arr[n++] = tr.bz;
    }
    bullets._debugLines.geometry.setDrawRange(0, bullets.debugTrails.length * 2);
    bullets._debugLines.geometry.attributes.position.needsUpdate = true;
    bullets._debugLines.visible = true;
  }
  if (CONFIG.debug.enabled && input.consumePress(CONFIG.debug.vehicleTestKey ?? 'F6')) {
    storyMode.clearCheckpoint();
    fsm.set(STATES.PLAYING, { modeId: 'story', chapterId: 'chapter01', vehicleTest: true, restart: true });
  }
  if (activeTrailer) {
    audioKeys();
    activeTrailer.update(dt);
    activeTrailer?.render(renderer);
    perf.captureRenderInfo();
    input.endFrame();
    return;
  }
  if (input.consumePress(CONFIG.debug.autotestKey)) autotest.toggle();
  if (input.consumePress(CONFIG.debug.aiKey)) aiDebug.toggle();

  audioKeys();
  world.update(dt);
  updateAtmosphere(dt);
  // El test automático puede pedir varios pasos de simulación por frame (más rápido)
  const steps = autotest.update(rawDt);
  for (let s = 0; s < steps; s++) {
    autotest.drive(dt);
    fsm.update(dt);
  }
  effects.update(dt, world);
  if (fsm.is(STATES.PLAYING) && !settings.get('reduceShake')) effects.applyShake(camera);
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
  updateStoryLookFx();
  applyDebugVisibility();
  composer.render();
  perf.captureRenderInfo();
}

/**
 * Look del Modo Historia (CONFIG.story.look): exposición, saturación, vibrance,
 * calidez en sombras/luces, calima en el horizonte y rayos de sol entre el polvo.
 * Fuera del mapa de la estepa se restaura el etalonaje normal.
 */
function updateStoryLookFx() {
  const U = comboFx.uniforms;
  const pfx = CONFIG.render.postfx;
  const look = world.storyLook;
  if (!look) {
    U.uLook.value = 0;
    U.uHeatHaze.value = 0;
    U.uSaturation.value = pfx.saturation;
    U.uContrast.value = pfx.contrast;
    return;
  }
  const L = CONFIG.story.look;
  const q = currentPreset.story ?? {};
  const night = look.night;
  const nightGrade = L.nightGrade ?? 0.35;
  U.uLook.value = 1;
  U.uExposure.value = L.exposure ?? 1;
  U.uSaturation.value = pfx.saturation * (L.saturation ?? 1) * (1 - night * nightGrade * 0.6);
  U.uContrast.value = L.contrast ?? pfx.contrast;
  U.uVibrance.value = (L.vibrance ?? 0) * (1 - night * 0.5);
  U.uWarmth.value = (L.warmth ?? 0) * (1 - night) - night * nightGrade * 0.4; // de noche, tono frío
  U.uShadowWarm.value = (L.shadowWarmth ?? 0) * (1 - night);
  U.uHighWarm.value = (L.highlightWarmth ?? 0) * (1 - night);
  U.uLift.value = L.lift ?? 0;
  U.uHeatHaze.value = q.heatHaze === false ? 0 : (L.heatHaze ?? 0) * (1 - night);
  // Altura del horizonte en pantalla (la calima ondula justo ahí)
  camera.getWorldDirection(_camForward);
  _camForward.y = 0;
  if (_camForward.lengthSq() < 1e-4) _camForward.set(0, 0, -1);
  _camForward.normalize();
  _horizonPt.copy(camera.position).addScaledVector(_camForward, 300).project(camera);
  U.uHorizonY.value = _horizonPt.y * 0.5 + 0.5;
  // Rayos de sol más marcados entre el polvo en suspensión
  U.uGodrays.value = Math.min(1.2, U.uGodrays.value * (0.75 + 0.35 * (L.dust ?? 1)) * (1 - night));
}

// ---------- Redimensionado ----------
// Se agrupan los eventos (arrastrar el borde de la ventana manda decenas por segundo
// y cada uno recrea los render targets del postprocesado)
let resizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (activeTrailer) activeTrailer.resize(w, h);
    applyResolution();
  }, 60);
});

// =============================================================
//  Panel de rendimiento (F3) y test automático (F8 / consola)
// =============================================================
perf = new PerfPanel(renderer, () => {
  const net = coopRoom.getDebugStats();
  return {
    ESTADO: `${fsm.state}${roulette.isOpen ? ' · RULETA' : ''}${slots.busy ? ' · TRAGAPERRAS' : ''}${game.transitioning ? ' · CARGANDO' : ''}`,
    OLEADA: `${waves.wave} ${waves.state}${waves.locked ? ' (bloqueada)' : ''}`,
    ENEMIGOS: `${enemies.count} vivos · ${enemies.corpses.length} cuerpos · pool ${[...enemies.pool.values()].reduce((s, l) => s + l.length, 0)}`,
    BALAS: `${bullets.active.length} enemigas · ${grenades.active.length} granadas · ${enemyGrenades.active.length} gr. enemigas`,
    EVENTOS: director.active.map((e) => e.id).join(', ') || '—',
    MEJORAS: `${perks.owned.size} mejoras · ${perks.relics.size} reliquias · ${perks.curses.size} maldiciones`,
    FICHAS: `${coins.count} en el suelo`,
    PARTÍCULAS: `${effects.particleCount} · casquillos ${effects.casings.items.length}`,
    DECALS: `${effects.bulletDecals.count + effects.scorchDecals.count}`,
    OTROS: `cofres ${chests.count} · nº daño ${ui.damageNumberCount} · timers ${timers.length}`,
    RESOLUCIÓN: `${(renderer.getPixelRatio()).toFixed(2)}x (escala ${resScale.toFixed(2)}) · ${settings.get('quality')}`,
    RED_SALAS: net.active ? `${net.role} · ${net.players}/4 jugadores (${net.peers} P2P)` : 'desconectado',
    RED_PING: net.pingMs != null ? `${net.pingMs} ms` : '—',
    RED_TRAFICO: `${net.msgPerSec} msg/s · ${net.bytesPerSec} B/s`,
    RED_ENEMIGOS: net.active ? `${coopSync.enemyCount} sincronizados` : '—',
    RED_COMBO_EQ: net.active ? `x${coopSync.teamCombo.count} (nivel ${coopSync.teamCombo.tier})` : '—',
  };
});

autotest = new AutoTest({
  fsm, STATES, input, player, weapons, enemies, waves, roulette, slots, chests, coins, bullets, perkPicker,
  director, perks, grantOffer,
  effects, world, ui, game, settings, renderer, errors, perf,
  setGod: (on) => { game.godMode = Boolean(on); },
  play: () => menu.onPlay(settings.get('lastMode') ?? CONFIG.modes.defaultMode),
  retry: () => menu.onRetry(),
  resume: () => { if (fsm.is(STATES.PAUSED)) { menu.hideAll(); fsm.set(STATES.PLAYING); } },
  pause: () => { if (fsm.is(STATES.PLAYING)) fsm.set(STATES.PAUSED); },
  quitToMenu: () => fsm.set(STATES.MENU),
  killPlayer: () => {
    if (!fsm.is(STATES.PLAYING)) return;
    player.health = 0;
    ui.setHealth(0, player.maxHealth);
    finishRun('death');
  },
  debugNextMap,
  shield, grantShield, hurtPlayer, // consola: warchipsTest.ctx.grantShield('large')
  snapshot: () => ({
    state: fsm.state, wave: waves.wave, waveState: waves.state, locked: waves.locked, timer: +waves.timer.toFixed(2),
    toSpawn: waves.toSpawn, enemies: enemies.count, bullets: bullets.active.length,
    rouletteOpen: roulette.isOpen, roulettePhase: roulette.phase, slotBusy: slots.busy, chestBusy: chests.busy,
    waitingRoulette: game.waitingRoulette, transitioning: game.transitioning, pendingMapId: game.pendingMapId,
    intermissionPending: game.intermissionPending, map: world.currentMap.id, timers: timers.length,
  }),
});
window.warchipsTest = autotest; // consola: warchipsTest.start({ minutes: 5, speed: 2 })

/**
 * Compila de antemano los shaders de todo lo que aparece durante la partida (cada tipo
 * de soldado, armas, fichas, balas...). Sin esto, la primera vez que salía un élite,
 * un pesado o el jefe el juego se congelaba 1-3 s compilando.
 */
function prewarmShaders() {
  const restore = [];
  try {
    restore.push(enemies.prewarm());
    const rootVis = weapons.root.visible;
    const models = Object.values(weapons.models).map((m) => [m.group, m.group.visible]);
    weapons.root.visible = true;
    for (const [g] of models) g.visible = true;
    const flash = [weapons.flashSprite.visible, weapons.flashCone.visible, weapons.tracers[0].mesh.visible];
    weapons.flashSprite.visible = weapons.flashCone.visible = weapons.tracers[0].mesh.visible = true;
    restore.push(() => {
      weapons.root.visible = rootVis;
      for (const [g, v] of models) g.visible = v;
      [weapons.flashSprite.visible, weapons.flashCone.visible, weapons.tracers[0].mesh.visible] = flash;
    });
    const far = new THREE.Matrix4().makeTranslation(0, -60, 0);
    for (const m of coins.tierMeshes) { m.setMatrixAt(0, far); m.count = 1; }
    restore.push(() => coins.writeInstances());
    for (const a of effects.arcs.slice(0, 1)) { a.line.visible = true; restore.push(() => { a.line.visible = false; }); }
    for (const src of [bullets, grenades, enemyGrenades]) {
      const mesh = new THREE.Mesh(src.geometry, src.material);
      mesh.position.set(0, -60, 0);
      scene.add(mesh);
      restore.push(() => scene.remove(mesh));
    }
    warmScene(); // shaders + texturas de todo lo que hay ahora en la escena
  } catch (err) {
    console.warn('[prewarm] no se pudieron precompilar los shaders', err);
  } finally {
    for (const fn of restore) fn();
  }
}

// Arranque: aplicar opciones guardadas y entrar al menú principal
for (const [k, v] of Object.entries(settings.all())) applySetting(k, v);
settings.onChange(applySetting);
prewarmShaders();
if (CONFIG.debug.enabled && CONFIG.debug.showStats) perf.toggle(true);
fsm.start();
loop();