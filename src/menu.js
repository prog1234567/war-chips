// =============================================================
//  Menu: gestión de pantallas (menú principal, Arsenal, selección
//  de modo, opciones con borrado seguro, créditos, pausa y game over)
//  con transiciones suaves y sonidos de interfaz.
// =============================================================

import { CONFIG } from './config.js';
import { listModes, isPlayable } from './modes.js';
import { MAPS, getMap, mapUnlockLevel, mapDifficulty, mapZone, DIFFICULTY_LABELS } from './maps.js';
import { initAudio, sfx } from './audio.js';
import { levelFromTotalXp } from './progression.js';
import { t, onLangChange, getLang, setLang } from './i18n/index.js';
import { listChapters } from './story/chapters/index.js';

const $ = (id) => document.getElementById(id);

export class Menu {
  /**
   * @param {{
   *   settings: import('./save.js').Settings,
   *   records: import('./save.js').Records,
   *   progression: import('./progression.js').ProgressionSystem
   * }} deps
   */
  constructor({ settings, records, progression }) {
    this.settings = settings;
    this.records = records;
    this.progression = progression;
    this.current = null;
    this.optionsReturn = 'main';
    this.arsenalTab = 'gear';
    this._goAnimId = null;

    this.selectedMode = settings.get('lastMode') || CONFIG.modes.defaultMode;
    if (!isPlayable(this.selectedMode)) this.selectedMode = CONFIG.modes.defaultMode;

    // Callbacks hacia main.js
    this.onPlay = null;         // (modeId) => void
    this.onPlayStoryChapter = null; // (chapterId) => void
    this.onWatchTrailer = null; // () => void
    this.onRetryStory = null;   // () => void
    this.onResume = null;       // () => void
    this.onRetry = null;        // () => void
    this.onQuitToMenu = null;   // () => void
    this.onWipeProgress = null; // () => void

    this.screens = {
      main: $('screen-main'),
      arsenal: $('screen-arsenal'),
      modes: $('screen-modes'),
      maps: $('screen-maps'),
      story: $('screen-story'),
      storyResults: $('screen-story-results'),
      options: $('screen-options'),
      credits: $('screen-credits'),
      pause: $('screen-pause'),
      gameover: $('screen-gameover'),
    };

    this.bindEvents();
    this.syncOptionsUI();
    this.syncMainProfile();
    // Textos del menú que se generan desde JS: se rehacen al cambiar de idioma
    onLangChange(() => {
      this.syncMainProfile();
      this.syncLangButtons();
    });
  }

  /** Muestra una pantalla con fundido suave, o `null` para ocultar todas. */
  show(name) {
    if (this.current === name) return;
    if (this._goAnimId && name !== 'gameover') {
      cancelAnimationFrame(this._goAnimId);
      this._goAnimId = null;
    }
    this.current = name;
    for (const [key, el] of Object.entries(this.screens)) {
      if (!el) continue;
      const active = key === name;
      el.classList.toggle('active', active);
      el.setAttribute('aria-hidden', active ? 'false' : 'true');
    }
    if (name === 'main') this.syncMainProfile();
    if (name === 'arsenal') this.renderArsenal();
    if (name === 'modes') this.renderModes();
    if (name === 'maps') this.renderMaps();
    if (name === 'story') this.renderStoryChapters();
    if (name === 'options') this.syncOptionsUI();
    this.screenHooks?.[name]?.();
  }

  /** Añade una pantalla externa (p. ej. las del modo online) con su función al mostrarse. */
  registerScreen(name, el, onShow = null) {
    if (!el) return;
    this.screens[name] = el;
    (this.screenHooks ??= {})[name] = onShow;
  }

  hideAll() {
    this.show(null);
  }

  // ---------- Eventos de botones ----------
  bindEvents() {
    document.addEventListener('mouseover', (e) => {
      const btn = e.target.closest('.m-btn, .mode-card, .map-card, .opt-seg button, .a-tab, .arsenal-card.interactive');
      if (!btn || btn === this._lastHover) return;
      this._lastHover = btn;
      sfx.uiHover();
    });
    document.addEventListener('mouseout', (e) => {
      const btn = e.target.closest('.m-btn, .mode-card, .map-card, .opt-seg button, .a-tab, .arsenal-card.interactive');
      if (btn && btn === this._lastHover) this._lastHover = null;
    });

    const onClick = (id, fn, back = false) => {
      const el = $(id);
      if (!el) return;
      el.addEventListener('click', () => {
        initAudio();
        if (back) sfx.uiBack(); else sfx.uiClick();
        fn();
      });
    };

    // Menú principal
    onClick('btn-play', () => this.onPlay?.(this.selectedMode));
    onClick('btn-arsenal', () => this.show('arsenal'));
    onClick('btn-modes', () => this.show('modes'));
    onClick('btn-options', () => { this.optionsReturn = 'main'; this.show('options'); });
    onClick('btn-credits', () => this.show('credits'));

    // Arsenal
    onClick('btn-arsenal-back', () => this.show('main'), true);
    const tabsEl = $('arsenal-tabs');
    if (tabsEl) {
      tabsEl.addEventListener('click', (e) => {
        const btn = e.target.closest('.a-tab');
        if (!btn) return;
        initAudio();
        sfx.uiClick();
        this.arsenalTab = btn.dataset.tab;
        this.renderArsenal();
      });
    }

    // Selección de modo y selector de mapa
    onClick('btn-modes-back', () => this.show('main'), true);
    onClick('btn-open-maps', () => this.show('maps'));
    onClick('btn-maps-back', () => this.show('modes'), true);

    const mapModeSeg = $('mmp-mode-seg');
    if (mapModeSeg) {
      mapModeSeg.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-mapmode]');
        if (!btn) return;
        initAudio();
        sfx.uiClick();
        this.settings.set('mapMode', btn.dataset.mapmode);
        this.syncMapPanel();
      });
    }
    const mapOrderSeg = $('mmp-order-seg');
    if (mapOrderSeg) {
      mapOrderSeg.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-maporder]');
        if (!btn) return;
        initAudio();
        sfx.uiClick();
        this.settings.set('mapOrder', btn.dataset.maporder);
        this.syncMapPanel();
      });
    }

    // Opciones + confirmación de borrado de progreso
    onClick('btn-options-back', () => this.show(this.optionsReturn), true);
    onClick('btn-options-reset', () => {
      for (const [k, v] of Object.entries(CONFIG.settings.defaults)) {
        this.settings.set(k, v);
      }
      this.syncOptionsUI();
    });

    const wipeModal = $('modal-confirm-wipe');
    onClick('btn-wipe-progress', () => {
      if (wipeModal) {
        wipeModal.classList.remove('hidden');
        wipeModal.setAttribute('aria-hidden', 'false');
      }
    });
    onClick('btn-wipe-cancel', () => {
      if (wipeModal) {
        wipeModal.classList.add('hidden');
        wipeModal.setAttribute('aria-hidden', 'true');
      }
    }, true);
    onClick('btn-wipe-confirm', () => {
      if (wipeModal) {
        wipeModal.classList.add('hidden');
        wipeModal.setAttribute('aria-hidden', 'true');
      }
      this.onWipeProgress?.();
      this.syncMainProfile();
      if (this.current === 'arsenal') this.renderArsenal();
      if (this.current === 'modes') this.renderModes();
    });

    // Créditos
    onClick('btn-credits-back', () => this.show('main'), true);

    // Pausa
    onClick('btn-resume', () => this.onResume?.());
    onClick('btn-pause-options', () => { this.optionsReturn = 'pause'; this.show('options'); });
    onClick('btn-pause-menu', () => this.onQuitToMenu?.(), true);

    // Game Over
    onClick('btn-retry', () => this.onRetry?.());
    onClick('btn-gameover-menu', () => this.onQuitToMenu?.(), true);

    // Modo Historia
    onClick('btn-story-back', () => this.show('modes'), true);
    onClick('btn-watch-trailer', () => this.onWatchTrailer?.());
    onClick('btn-story-retry', () => this.onRetryStory?.());
    onClick('btn-story-menu', () => this.onQuitToMenu?.(), true);

    // Sliders y switches de opciones
    this.bindSlider('opt-master', 'masterVolume', (v) => `${Math.round(v * 100)}%`);
    this.bindSlider('opt-music', 'musicVolume', (v) => `${Math.round(v * 100)}%`);
    this.bindSlider('opt-sfx', 'sfxVolume', (v) => `${Math.round(v * 100)}%`);
    this.bindSlider('opt-sens', 'sensitivity', (v) => `${v.toFixed(2)}x`);
    this.bindSlider('opt-fov', 'fov', (v) => `${Math.round(v)}°`);
    this.bindSlider('opt-brightness', 'brightness', (v) => `${Math.round(v * 100)}%`);

    const fpsToggle = $('opt-fps');
    if (fpsToggle) {
      fpsToggle.addEventListener('change', () => {
        initAudio();
        sfx.uiClick();
        this.settings.set('showFps', fpsToggle.checked);
      });
    }

    const bindCheck = (id, key) => {
      const el = $(id);
      if (!el) return;
      el.addEventListener('change', () => {
        initAudio();
        sfx.uiClick();
        this.settings.set(key, el.checked);
      });
    };
    bindCheck('opt-reduce-flashes', 'reduceFlashes');
    bindCheck('opt-reduce-shake', 'reduceShake');
    bindCheck('opt-enemy-contrast', 'enemyContrast');

    const qualGroup = $('opt-quality');
    if (qualGroup) {
      qualGroup.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-quality]');
        if (!btn) return;
        initAudio();
        sfx.uiClick();
        this.settings.set('quality', btn.dataset.quality);
        this.syncQualityButtons();
      });
    }

    // Idioma: se aplica al instante (data-i18n + onLangChange) y se guarda en localStorage
    const langGroup = $('opt-lang');
    if (langGroup) {
      langGroup.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-lang]');
        if (!btn) return;
        initAudio();
        sfx.uiClick();
        setLang(btn.dataset.lang);
      });
    }
  }

  bindSlider(inputId, key, format) {
    const input = $(inputId);
    const valEl = $(`${inputId}-val`);
    if (!input) return;
    input.addEventListener('input', () => {
      initAudio();
      const v = parseFloat(input.value);
      this.settings.set(key, v);
      if (valEl) valEl.textContent = format(v);
    });
  }

  syncOptionsUI() {
    const s = this.settings.all();
    const setSlider = (id, val, text) => {
      const el = $(id);
      const valEl = $(`${id}-val`);
      if (el) el.value = val;
      if (valEl) valEl.textContent = text;
    };
    setSlider('opt-master', s.masterVolume, `${Math.round(s.masterVolume * 100)}%`);
    setSlider('opt-music', s.musicVolume, `${Math.round(s.musicVolume * 100)}%`);
    setSlider('opt-sfx', s.sfxVolume, `${Math.round(s.sfxVolume * 100)}%`);
    setSlider('opt-sens', s.sensitivity, `${Number(s.sensitivity).toFixed(2)}x`);
    setSlider('opt-fov', s.fov, `${Math.round(s.fov)}°`);
    setSlider('opt-brightness', s.brightness ?? 1, `${Math.round((s.brightness ?? 1) * 100)}%`);

    const fpsToggle = $('opt-fps');
    if (fpsToggle) fpsToggle.checked = Boolean(s.showFps);
    const rfToggle = $('opt-reduce-flashes');
    if (rfToggle) rfToggle.checked = Boolean(s.reduceFlashes);
    const rsToggle = $('opt-reduce-shake');
    if (rsToggle) rsToggle.checked = Boolean(s.reduceShake);
    const ecToggle = $('opt-enemy-contrast');
    if (ecToggle) ecToggle.checked = Boolean(s.enemyContrast);
    this.syncQualityButtons();
    this.syncLangButtons();
  }

  syncQualityButtons() {
    const q = this.settings.get('quality');
    const qualGroup = $('opt-quality');
    if (!qualGroup) return;
    for (const btn of qualGroup.querySelectorAll('button[data-quality]')) {
      btn.classList.toggle('selected', btn.dataset.quality === q);
    }
  }

  syncLangButtons() {
    const lang = getLang();
    for (const btn of document.querySelectorAll('#opt-lang button[data-lang]')) {
      btn.classList.toggle('selected', btn.dataset.lang === lang);
    }
  }

  // ---------- Perfil en menú principal ----------
  syncMainProfile() {
    if (!this.progression) return;
    const info = this.progression.getLevelInfo();
    const rank = this.progression.getRank(info.level);
    const daily = this.progression.getDailyMissions();
    const done = daily.filter((m) => m.state.completed).length;

    const rEl = $('mp-rank');
    const lEl = $('mp-level');
    const fEl = $('mp-xp-fill');
    const tEl = $('mp-xp-text');
    const dEl = $('mp-daily-badge');
    if (rEl) rEl.textContent = rank;
    if (lEl) lEl.textContent = t('menu.nivel', { nivel: info.level });
    if (fEl) fEl.style.width = `${Math.round(info.progress * 100)}%`;
    if (tEl) tEl.textContent = t('menu.xp', { actual: info.xpIntoLevel, siguiente: info.xpForNext });
    if (dEl) dEl.textContent = t('menu.misiones', { hechas: done, total: daily.length });
  }

  // ---------- Arsenal ----------
  renderArsenal() {
    const prog = this.progression;
    if (!prog) return;
    const info = prog.getLevelInfo();
    const rank = prog.getRank(info.level);
    const stats = prog.stats;

    $('ar-rank').textContent = rank;
    $('ar-level').textContent = `NIVEL ${info.level}`;
    $('ar-xp-fill').style.width = `${Math.round(info.progress * 100)}%`;
    $('ar-xp-text').textContent = `${info.xpIntoLevel} / ${info.xpForNext} XP`;
    $('ar-stats-line').textContent = `${stats.totalKills} bajas · Oleada ${stats.bestWave} · ${stats.chestsOpened} cofres`;

    for (const btn of $('arsenal-tabs').querySelectorAll('.a-tab')) {
      btn.classList.toggle('active', btn.dataset.tab === this.arsenalTab);
    }

    const content = $('arsenal-content');
    content.innerHTML = '';

    if (this.arsenalTab === 'gear') {
      this._renderGearTab(content);
    } else if (this.arsenalTab === 'upgrades') {
      this._renderUpgradesTab(content);
    } else if (this.arsenalTab === 'missions') {
      this._renderMissionsTab(content);
    } else {
      this._renderAchievementsTab(content);
    }
  }

  _renderGearTab(root) {
    const prog = this.progression;
    const unlocks = CONFIG.progression.unlocks;
    const weapons = unlocks.filter((u) => u.category === 'startWeapon');
    const skins = unlocks.filter((u) => u.category === 'skin');

    const wSec = document.createElement('div');
    wSec.className = 'arsenal-section';
    wSec.innerHTML = '<div class="ar-sec-title">ARMAS INICIALES</div><div class="arsenal-grid"></div>';
    const wGrid = wSec.querySelector('.arsenal-grid');

    for (const item of weapons) {
      const unlocked = prog.isUnlocked(item.id);
      const equipped = prog.equipped.startWeapon === item.weaponId;
      const wDef = CONFIG.weapons.types[item.weaponId];
      const statsTxt = wDef
        ? `Daño ${wDef.damage}${wDef.pellets > 1 ? `×${wDef.pellets}` : ''} · Cadencia ${wDef.fireRate}/s · Carg. ${wDef.magazine}`
        : '';

      const card = document.createElement('div');
      card.className = `arsenal-card ${unlocked ? 'interactive' : 'locked'} ${equipped ? 'equipped' : ''}`;
      card.innerHTML = `
        <div class="ac-head">
          <span class="ac-icon">${item.icon}</span>
          <div>
            <div class="ac-lvl">NIVEL ${item.level}</div>
            <div class="ac-name">${item.name}</div>
          </div>
        </div>
        <div class="ac-desc">${item.desc}</div>
        ${statsTxt ? `<div class="ac-meta">${statsTxt}</div>` : ''}
        <div class="ac-foot">
          <span class="ac-status">${!unlocked ? `BLOQUEADO (NV. ${item.level})` : equipped ? '★ EQUIPADA' : 'EQUIPAR'}</span>
        </div>
      `;
      if (unlocked) {
        card.addEventListener('click', () => {
          initAudio();
          sfx.uiClick();
          prog.equipStartWeapon(item.weaponId);
          this.renderArsenal();
        });
      } else {
        card.addEventListener('click', () => { initAudio(); sfx.denied(); });
      }
      wGrid.appendChild(card);
    }
    root.appendChild(wSec);

    const sSec = document.createElement('div');
    sSec.className = 'arsenal-section';
    sSec.innerHTML = '<div class="ar-sec-title">APARIENCIAS DE ARMA</div><div class="arsenal-grid"></div>';
    const sGrid = sSec.querySelector('.arsenal-grid');

    for (const item of skins) {
      const unlocked = prog.isUnlocked(item.id);
      const equipped = prog.equipped.weaponSkin === item.skinId;
      const pal = CONFIG.progression.skins[item.skinId];
      const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
      const swatches = pal
        ? `<div class="skin-swatches">
             <i style="background:${hex(pal.metal)}"></i>
             <i style="background:${hex(pal.polymer)}"></i>
             <i style="background:${hex(pal.tan)}"></i>
             ${pal.accent ? `<i class="glow" style="background:${hex(pal.accent)}"></i>` : ''}
           </div>`
        : '';

      const card = document.createElement('div');
      card.className = `arsenal-card ${unlocked ? 'interactive' : 'locked'} ${equipped ? 'equipped' : ''}`;
      card.innerHTML = `
        <div class="ac-head">
          <span class="ac-icon">${item.icon}</span>
          <div>
            <div class="ac-lvl">NIVEL ${item.level}</div>
            <div class="ac-name">${item.name}</div>
          </div>
        </div>
        ${swatches}
        <div class="ac-desc">${item.desc}</div>
        <div class="ac-foot">
          <span class="ac-status">${!unlocked ? `BLOQUEADO (NV. ${item.level})` : equipped ? '★ EQUIPADA' : 'EQUIPAR'}</span>
        </div>
      `;
      if (unlocked) {
        card.addEventListener('click', () => {
          initAudio();
          sfx.uiClick();
          prog.equipSkin(item.skinId);
          this.renderArsenal();
        });
      } else {
        card.addEventListener('click', () => { initAudio(); sfx.denied(); });
      }
      sGrid.appendChild(card);
    }
    root.appendChild(sSec);
  }

  _renderUpgradesTab(root) {
    const prog = this.progression;
    const unlocks = CONFIG.progression.unlocks;
    const perks = unlocks.filter((u) => u.category === 'perk');
    const casino = unlocks.filter((u) => u.category === 'casino');

    const renderGroup = (title, items, activeList, toggleFn) => {
      const sec = document.createElement('div');
      sec.className = 'arsenal-section';
      sec.innerHTML = `<div class="ar-sec-title">${title}</div><div class="arsenal-grid"></div>`;
      const grid = sec.querySelector('.arsenal-grid');
      for (const item of items) {
        const unlocked = prog.isUnlocked(item.id);
        const active = unlocked && activeList.includes(item.id);
        const card = document.createElement('div');
        card.className = `arsenal-card ${unlocked ? 'interactive' : 'locked'} ${active ? 'equipped' : ''}`;
        card.innerHTML = `
          <div class="ac-head">
            <span class="ac-icon">${item.icon}</span>
            <div>
              <div class="ac-lvl">NIVEL ${item.level}</div>
              <div class="ac-name">${item.name}</div>
            </div>
          </div>
          <div class="ac-desc">${item.desc}</div>
          <div class="ac-foot">
            <span class="ac-status">${!unlocked ? `BLOQUEADO (NV. ${item.level})` : active ? '★ ACTIVA (clic para desactivar)' : 'INACTIVA (clic para activar)'}</span>
          </div>
        `;
        card.addEventListener('click', () => {
          initAudio();
          if (!unlocked) { sfx.denied(); return; }
          sfx.uiClick();
          toggleFn(item.id);
          this.renderArsenal();
        });
        grid.appendChild(card);
      }
      root.appendChild(sec);
    };

    renderGroup('MEJORAS PERMANENTES', perks, prog.equipped.perks, (id) => prog.togglePerk(id));
    renderGroup('TRAGAPERRAS Y RULETA', casino, prog.equipped.casino, (id) => prog.toggleCasino(id));
  }

  _renderMissionsTab(root) {
    const missions = this.progression.getDailyMissions();
    const sec = document.createElement('div');
    sec.className = 'arsenal-section';
    sec.innerHTML = '<div class="ar-sec-title">MISIONES DIARIAS (ROTACIÓN DIARIA)</div><div class="missions-list"></div>';
    const list = sec.querySelector('.missions-list');

    for (const { cfg, state } of missions) {
      const pct = Math.min(100, Math.round((state.progress / cfg.target) * 100));
      const row = document.createElement('div');
      row.className = `mission-row ${state.completed ? 'completed' : ''}`;
      row.innerHTML = `
        <div class="ms-main">
          <div class="ms-title">${cfg.title}</div>
          <div class="ms-desc">${cfg.desc}</div>
          <div class="ms-bar"><div class="ms-bar-fill" style="width:${pct}%"></div></div>
        </div>
        <div class="ms-right">
          <div class="ms-progress">${state.progress} / ${cfg.target}</div>
          <div class="ms-rewards">
            ${cfg.rewardXp ? `<span>+${cfg.rewardXp} XP</span>` : ''}
            ${cfg.rewardChips ? `<span class="chip-r">+${cfg.rewardChips} FICHAS</span>` : ''}
          </div>
          <div class="ms-badge">${state.completed ? '✓ COMPLETADA' : 'EN CURSO'}</div>
        </div>
      `;
      list.appendChild(row);
    }
    root.appendChild(sec);
  }

  _renderAchievementsTab(root) {
    const items = this.progression.getAchievements();
    const unlockedCount = items.filter((a) => a.unlocked).length;
    const sec = document.createElement('div');
    sec.className = 'arsenal-section';
    sec.innerHTML = `<div class="ar-sec-title">LOGROS (${unlockedCount} / ${items.length})</div><div class="arsenal-grid"></div>`;
    const grid = sec.querySelector('.arsenal-grid');

    for (const { cfg, unlocked, current } of items) {
      const card = document.createElement('div');
      card.className = `arsenal-card ${unlocked ? 'equipped' : 'locked'}`;
      card.innerHTML = `
        <div class="ac-head">
          <span class="ac-icon">${cfg.icon}</span>
          <div>
            <div class="ac-lvl">+${cfg.xp} XP</div>
            <div class="ac-name">${cfg.name}</div>
          </div>
        </div>
        <div class="ac-desc">${cfg.desc}</div>
        <div class="ac-meta">${current} / ${cfg.target}</div>
        <div class="ac-foot">
          <span class="ac-status">${unlocked ? '★ DESBLOQUEADO' : 'BLOQUEADO'}</span>
        </div>
      `;
      grid.appendChild(card);
    }
    root.appendChild(sec);
  }

  // ---------- Panel de mapa dentro de Modos + Pantalla de Mapas ----------
  syncMapPanel() {
    const mode = this.settings.get('mapMode') ?? 'rotation';
    const order = this.settings.get('mapOrder') ?? CONFIG.maps.rotation.order;
    const map = getMap(this.settings.get('mapId') ?? CONFIG.maps.defaultId);
    const modeSeg = $('mmp-mode-seg');
    const orderSeg = $('mmp-order-seg');
    const orderWrap = $('mmp-order-wrap');
    const curEl = $('mmp-current');

    if (modeSeg) {
      for (const b of modeSeg.querySelectorAll('button[data-mapmode]')) {
        b.classList.toggle('selected', b.dataset.mapmode === mode);
      }
    }
    if (orderSeg) {
      for (const b of orderSeg.querySelectorAll('button[data-maporder]')) {
        b.classList.toggle('selected', b.dataset.maporder === order);
      }
    }
    if (orderWrap) orderWrap.classList.toggle('hidden', mode !== 'rotation');
    if (curEl) {
      curEl.textContent = mode === 'rotation'
        ? `Cambia cada ${CONFIG.maps.rotation.everyWaves} oleadas`
        : `Fijo: ${map.nombre}`;
    }
  }

  // =============================================================
  //  Selección de mapa
  //  Una tarjeta por mapa registrado (MAPS) + la tarjeta de rotación.
  //  La lista se construye al abrir la pantalla o cambiar el filtro;
  //  seleccionar solo cambia clases (hay cientos de mapas). Las miniaturas
  //  se dibujan al entrar en pantalla (IntersectionObserver).
  // =============================================================
  renderMaps() {
    const grid = $('maps-grid');
    if (!grid) return;
    this._setupMapsUI();

    const level = this._playerLevel();
    const list = MAPS.filter((m) =>
      (this.mapTheme === 'all' || mapZone(m).key === this.mapTheme) &&
      (this.mapFilter === 'all' || mapUnlockLevel(m) <= level));

    this._thumbObserver?.disconnect();
    grid.innerHTML = '';
    const frag = document.createDocumentFragment();
    frag.appendChild(this._buildRotationCard(level));
    for (const m of list) frag.appendChild(this._buildMapCard(m, level));
    grid.appendChild(frag);

    // Miniaturas perezosas: solo las tarjetas visibles (o casi) dibujan su canvas
    const scroller = $('maps-scroll');
    this._thumbObserver = new IntersectionObserver((entries, obs) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        obs.unobserve(e.target);
        const m = getMap(e.target.dataset.id);
        this._drawMapThumb(e.target.querySelector('.map-mini'), m);
      }
    }, { root: scroller, rootMargin: '300px 0px' });
    for (const c of grid.querySelectorAll('.map-card[data-id]')) this._thumbObserver.observe(c);

    const unlocked = MAPS.filter((m) => mapUnlockLevel(m) <= level).length;
    $('maps-count').textContent = `${list.length} de ${MAPS.length} mapas · ${unlocked} desbloqueados`;
    for (const b of $('maps-filter-seg').querySelectorAll('button')) b.classList.toggle('selected', b.dataset.filter === this.mapFilter);
    $('maps-theme').value = this.mapTheme;

    this._refreshMapSelection();
    // Lleva la vista (y el foco de teclado) a la opción elegida
    const sel = grid.querySelector('.map-card.selected') ?? grid.firstElementChild;
    if (sel) this._focusMapCard(sel, { sound: false, block: 'center' });
  }

  _playerLevel() {
    return this.progression?.getLevelInfo().level ?? 1;
  }

  /** Filtros, desplegable de zona, teclado y botón de jugar (una sola vez). */
  _setupMapsUI() {
    if (this._mapsUIReady) return;
    this._mapsUIReady = true;
    this.mapFilter = 'all';
    this.mapTheme = 'all';

    const themeSel = $('maps-theme');
    const zones = new Map();
    for (const m of MAPS) { const z = mapZone(m); if (!zones.has(z.key)) zones.set(z.key, z.label); }
    themeSel.innerHTML = `<option value="all">TODAS</option>` +
      [...zones].map(([k, label]) => `<option value="${k}">${label}</option>`).join('');
    themeSel.addEventListener('change', () => {
      initAudio(); sfx.uiClick();
      this.mapTheme = themeSel.value;
      this.renderMaps();
    });

    $('maps-filter-seg').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-filter]');
      if (!b) return;
      initAudio(); sfx.uiClick();
      this.mapFilter = b.dataset.filter;
      this.renderMaps();
    });

    const grid = $('maps-grid');
    grid.addEventListener('click', (e) => {
      const card = e.target.closest('.map-card');
      if (!card) return;
      initAudio();
      const order = e.target.closest('button[data-maporder]');
      if (order) {
        sfx.uiClick();
        this.settings.set('mapOrder', order.dataset.maporder);
        this._selectMapCard(card, { sound: false });
        return;
      }
      if (e.target.closest('.map-play')) { this._playFromMaps(); return; }
      this._selectMapCard(card);
    });

    // Teclado: flechas para moverse, Enter para seleccionar (o jugar si ya está elegida), Esc para volver
    document.addEventListener('keydown', (e) => {
      if (this.current !== 'maps') return;
      if (e.target?.tagName === 'SELECT' && e.key !== 'Escape') return;
      if (e.key === 'Escape') {
        e.preventDefault();
        initAudio(); sfx.uiBack();
        this.show('modes');
      } else if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        this._moveMapFocus(e.key);
      } else if (e.key === 'Enter' || e.key === ' ') {
        const card = document.activeElement?.closest?.('#maps-grid .map-card');
        if (!card || e.target.closest?.('button')) return; // los botones ya hacen su clic
        e.preventDefault();
        initAudio();
        if (card.classList.contains('selected')) this._playFromMaps();
        else this._selectMapCard(card);
      }
    });
  }

  /** Tarjeta especial: rotación automática entre los mapas desbloqueados. */
  _buildRotationCard(level) {
    const every = CONFIG.maps.rotation.everyWaves;
    const n = MAPS.filter((m) => mapUnlockLevel(m) <= level).length;
    const card = document.createElement('div');
    card.className = 'map-card rot-card available';
    card.dataset.rotation = '1';
    card.setAttribute('role', 'option');
    card.tabIndex = -1;
    card.innerHTML = `
      <div class="rot-icon" aria-hidden="true">⟳</div>
      <div class="map-card-body">
        <div class="map-sub">DESPLIEGUE VARIABLE</div>
        <h3 class="map-name">ROTACIÓN AUTOMÁTICA</h3>
        <p class="map-desc">Cambia de mapa cada ${every} oleadas entre tus ${n} mapas desbloqueados.</p>
        <div class="opt-seg rot-order">
          <button type="button" data-maporder="fixed">ORDEN FIJO</button>
          <button type="button" data-maporder="random">ALEATORIO</button>
        </div>
      </div>
      <div class="map-foot"></div>`;
    return card;
  }

  _buildMapCard(m, level) {
    const reqLvl = mapUnlockLevel(m);
    const locked = level < reqLvl;
    const diff = mapDifficulty(m);
    const best = this.records?.getMapBest?.(m.id) ?? 0;

    const mix = m.enemyMix ?? {};
    const traits = [];
    if (mix.rifleman >= 1.4) traits.push('Largo alcance');
    if (mix.heavy >= 1.4) traits.push('Más pesados');
    if (m.ambience?.sandstorm) traits.push('Tormenta de arena');
    if (m.id === 'ruins') traits.push('Cobertura vertical · Barriles');
    else if (m.id === 'industrial') traits.push('Pasillos estrechos · Barriles');
    else if (m.id === 'outpost') traits.push('Cobertura equilibrada');

    const card = document.createElement('div');
    card.className = `map-card ${locked ? 'locked' : 'available'}`;
    card.dataset.id = m.id;
    card.setAttribute('role', 'option');
    card.setAttribute('aria-disabled', String(locked));
    card.tabIndex = -1;
    card.style.setProperty('--map-accent', m.accent || '#ffb43a');
    card.innerHTML = `
      <div class="map-thumb-wrap" style="background:${m.thumb || m.accent || '#3a3a2a'}">
        <canvas class="map-mini" width="260" height="96"></canvas>
        <span class="map-lvl-tag">${locked ? `🔒 NIVEL ${reqLvl}` : 'DISPONIBLE'}</span>
        ${locked ? `<div class="map-lock"><span class="map-lock-icon">🔒</span>
          <span>REQUIERE NIVEL ${reqLvl}</span>
          <small>Te ${reqLvl - level === 1 ? 'falta 1 nivel' : `faltan ${reqLvl - level} niveles`}</small></div>` : ''}
      </div>
      <div class="map-card-body">
        <div class="map-sub">${m.subtitulo || m.subtitle || ''}</div>
        <h3 class="map-name">${m.nombre || m.name}</h3>
        <p class="map-desc">${m.descripcion || m.description || ''}</p>
        <div class="map-stats">
          <span class="map-diff d${diff}" title="Dificultad ${diff}/5">
            <i>${'■'.repeat(diff)}<b>${'■'.repeat(5 - diff)}</b></i> ${DIFFICULTY_LABELS[diff]}
          </span>
          <span class="map-best ${best ? '' : 'none'}">${best ? `★ MEJOR OLEADA ${best}` : 'SIN RÉCORD'}</span>
        </div>
        ${traits.length ? `<div class="map-traits">${traits.map((t) => `<span>${t}</span>`).join('')}</div>` : ''}
      </div>
      <div class="map-foot"></div>`;
    return card;
  }

  /** Marca la opción elegida (mapa fijo o rotación) y actualiza los pies de tarjeta. */
  _refreshMapSelection() {
    const grid = $('maps-grid');
    if (!grid) return;
    const rotation = (this.settings.get('mapMode') ?? 'rotation') === 'rotation';
    const selectedId = this.settings.get('mapId') ?? CONFIG.maps.defaultId;
    const order = this.settings.get('mapOrder') ?? 'fixed';
    for (const card of grid.querySelectorAll('.map-card')) {
      const isRot = Boolean(card.dataset.rotation);
      const selected = isRot ? rotation : !rotation && card.dataset.id === selectedId;
      const locked = card.classList.contains('locked');
      card.classList.toggle('selected', selected);
      card.setAttribute('aria-selected', String(selected));
      const foot = card.querySelector('.map-foot');
      const html = locked ? '<span class="map-cta">🔒 BLOQUEADO</span>'
        : selected ? `<span class="map-cta">★ ${isRot ? 'ROTACIÓN ACTIVA' : 'SELECCIONADO'}</span>
            <button type="button" class="m-btn primary map-play">JUGAR ${isRot ? 'CON ROTACIÓN' : 'EN ESTE MAPA'} ▸</button>`
        : `<span class="map-cta">${isRot ? 'ACTIVAR ROTACIÓN ▸' : 'SELECCIONAR ▸'}</span>`;
      if (foot.dataset.html !== html) { foot.innerHTML = html; foot.dataset.html = html; }
      if (isRot) {
        for (const b of card.querySelectorAll('button[data-maporder]')) b.classList.toggle('selected', b.dataset.maporder === order);
      }
    }
  }

  _selectMapCard(card, { sound = true } = {}) {
    if (card.classList.contains('locked')) {
      sfx.denied();
      card.animate(
        [{ transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'none' }],
        { duration: 180 }
      );
      return;
    }
    if (sound) sfx.uiClick();
    if (card.dataset.rotation) {
      this.settings.set('mapMode', 'rotation');
    } else {
      this.settings.set('mapId', card.dataset.id);
      this.settings.set('mapMode', 'fixed');
    }
    this._refreshMapSelection();
    this._focusMapCard(card, { sound: false });
    card.animate([{ filter: 'brightness(1.5)' }, { filter: 'none' }], { duration: 260 });
  }

  _playFromMaps() {
    initAudio();
    sfx.uiClick();
    this.onPlay?.(this.selectedMode);
  }

  /** Foco itinerante: solo la tarjeta enfocada es tabulable. */
  _focusMapCard(card, { sound = true, block = 'nearest' } = {}) {
    const grid = $('maps-grid');
    for (const c of grid.querySelectorAll('.map-card[tabindex="0"]')) c.tabIndex = -1;
    card.tabIndex = 0;
    card.focus({ preventScroll: true });
    // Scroll instantáneo: con flechas repetidas, un scroll suave interrumpe al anterior y la tarjeta queda fuera
    card.scrollIntoView({ block, behavior: 'instant' });
    if (sound) sfx.uiHover();
  }

  /** Mueve el foco a la tarjeta más cercana en la dirección de la flecha. */
  _moveMapFocus(key) {
    const cards = [...$('maps-grid').querySelectorAll('.map-card')];
    if (!cards.length) return;
    const cur = document.activeElement?.closest?.('#maps-grid .map-card');
    if (!cur) { this._focusMapCard(cards.find((c) => c.classList.contains('selected')) ?? cards[0]); return; }
    const r = cur.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const vertical = key === 'ArrowUp' || key === 'ArrowDown';
    let best = null, bestScore = Infinity;
    for (const c of cards) {
      if (c === cur) continue;
      const b = c.getBoundingClientRect();
      const dx = b.left + b.width / 2 - cx, dy = b.top + b.height / 2 - cy;
      const ok = key === 'ArrowDown' ? dy > 8 : key === 'ArrowUp' ? dy < -8
        : (key === 'ArrowRight' ? dx > 8 : dx < -8) && Math.abs(dy) < r.height / 2;
      if (!ok) continue;
      const score = vertical ? Math.abs(dy) + Math.abs(dx) * 0.3 : Math.abs(dx);
      if (score < bestScore) { bestScore = score; best = c; }
    }
    // Izquierda/derecha al final de una fila: pasa a la tarjeta anterior/siguiente
    if (!best && !vertical) best = cards[cards.indexOf(cur) + (key === 'ArrowRight' ? 1 : -1)];
    if (best) this._focusMapCard(best);
  }

  _drawMapThumb(canvas, map) {
    if (!canvas) return;
    const g = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    g.clearRect(0, 0, W, H);

    // Cuadrícula táctica sutil
    g.strokeStyle = 'rgba(255,255,255,0.08)';
    g.lineWidth = 1;
    for (let x = 20; x < W; x += 26) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
    for (let y = 16; y < H; y += 24) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }

    // Silueta táctica representativa del mapa
    g.fillStyle = 'rgba(10, 12, 10, 0.55)';
    g.strokeStyle = map.accent || '#ffb43a';
    g.lineWidth = 1.5;

    const slots = map.spawns?.slots ?? [];
    for (const s of slots) {
      const px = ((s.x + 32) / 64) * (W - 24) + 12;
      const py = ((s.z + 32) / 64) * (H - 20) + 10;
      g.fillStyle = `#${(s.color ?? 0xffc400).toString(16).padStart(6, '0')}`;
      g.fillRect(px - 2, py - 2, 4, 4);
    }

    const chests = map.spawns?.chests ?? [];
    g.fillStyle = '#ffd23a';
    for (const c of chests) {
      const px = ((c.x + 32) / 64) * (W - 24) + 12;
      const py = ((c.z + 32) / 64) * (H - 20) + 10;
      g.beginPath();
      g.arc(px, py, 3, 0, Math.PI * 2);
      g.fill();
    }

    // Punto de aparición del jugador
    const pl = map.spawns?.player ?? { x: 0, z: 0 };
    const jx = ((pl.x + 32) / 64) * (W - 24) + 12;
    const jy = ((pl.z + 32) / 64) * (H - 20) + 10;
    g.fillStyle = '#7dff6a';
    g.beginPath();
    g.arc(jx, jy, 4.5, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#000';
    g.stroke();
  }

  // ---------- Tarjetas de modos ----------
  renderModes() {
    this.syncMapPanel();
    const grid = $('modes-grid');
    if (!grid) return;
    grid.innerHTML = '';

    for (const mode of listModes()) {
      const locked = mode.status !== 'available';
      const rec = this.records.get(mode.id);
      const card = document.createElement('div');
      card.className = `mode-card ${locked ? 'locked' : 'available'} ${mode.id === this.selectedMode ? 'selected' : ''}`;

      const recordsHtml = !locked && mode.recordFields?.length
        ? `<div class="mode-records">${mode.recordFields.map((f) => `
            <div class="rec-item">
              <span>${f.label}</span>
              <b>${rec[f.key] ?? 0}</b>
            </div>`).join('')}
          </div>`
        : '';

      const actionHtml = locked
        ? `<span class="mode-badge">${mode.badge || 'PRÓXIMAMENTE'}</span>`
        : `<span class="mode-cta">DESPLEGAR ▸</span>`;

      card.innerHTML = `
        <div class="mode-head">
          <span class="mode-icon">${mode.icon || '◆'}</span>
          <div>
            <div class="mode-sub">${mode.subtitle || ''}</div>
            <h3 class="mode-name">${mode.name}</h3>
          </div>
        </div>
        <p class="mode-desc">${mode.description || ''}</p>
        ${recordsHtml}
        <div class="mode-foot">${actionHtml}</div>
      `;

      card.addEventListener('click', () => {
        initAudio();
        if (locked) {
          sfx.denied();
          card.animate(
            [{ transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'none' }],
            { duration: 180 }
          );
          return;
        }
        sfx.uiClick();
        if (mode.id === 'story') {
          this.show('story');
          return;
        }
        if (mode.id !== 'coop') {
          this.selectedMode = mode.id;
          this.settings.set('lastMode', mode.id);
        }
        this.onPlay?.(mode.id);
      });

      grid.appendChild(card);
    }
  }

  // ---------- Game Over con resumen y animación de XP / nivel ----------
  showGameOver(result, { newBest = false, progressionSummary = null } = {}) {
    $('go-score').textContent = result?.score ?? 0;
    $('go-wave').textContent = result?.wave ?? 0;
    $('go-kills').textContent = result?.kills ?? 0;
    $('go-combo').textContent = result?.bestCombo ?? 0;
    $('go-coins-won').textContent = `+${result?.coins ?? 0}`;
    $('go-coins-lost').textContent = result?.coinsLost ? `-${result.coinsLost}` : '0';

    const badge = $('go-new-best');
    if (badge) badge.classList.toggle('hidden', !newBest);

    const contribBox = $('go-coop-contrib');
    if (contribBox) {
      const list = result?.contributions;
      if (Array.isArray(list) && list.length) {
        const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        contribBox.classList.remove('hidden');
        contribBox.innerHTML = `<div class="gcc-head">CONTRIBUCIÓN DEL ESCUADRÓN</div>
          <div class="gcc-grid">
            ${list.map((m) => `<div class="gcc-row ${m.left ? 'left' : ''}">
              <span class="gcc-name">${esc(m.name)}${m.left ? ' <small>(salió)</small>' : ''}</span>
              <span>💥 ${m.damage ?? 0} daño</span>
              <span>☠ ${m.kills ?? 0} bajas</span>
              <span>✚ ${m.revives ?? 0} rean.</span>
              <span class="chip-pos">+${m.coinsEarned ?? 0}</span>
              <span class="chip-neg">${m.coinsLost ? `-${m.coinsLost}` : '0'}</span>
            </div>`).join('')}
          </div>`;
      } else {
        contribBox.classList.add('hidden');
        contribBox.innerHTML = '';
      }
    }

    this.show('gameover');
    this.animateGameOverXp(progressionSummary);
  }

  animateGameOverXp(summary) {
    if (this._goAnimId) {
      cancelAnimationFrame(this._goAnimId);
      this._goAnimId = null;
    }
    const panel = $('go-xp-panel');
    if (!panel || !summary) return;

    const { startTotalXp, endTotalXp, xpEarned, breakdown, newUnlocks } = summary;
    const lvlBadge = $('go-level');
    const rankEl = $('go-rank');
    const gainEl = $('go-xp-gain');
    const barEl = $('go-xp-bar');
    const progEl = $('go-xp-progress');
    const breakEl = $('go-xp-breakdown');
    const lvlUpEl = $('go-lvl-up');
    const unlocksEl = $('go-unlocks');

    lvlUpEl.classList.add('hidden');

    const parts = [];
    if (breakdown.kills) parts.push(`Bajas +${breakdown.kills}`);
    if (breakdown.waves) parts.push(`Oleadas +${breakdown.waves}`);
    if (breakdown.chests) parts.push(`Cofres +${breakdown.chests}`);
    if (breakdown.prizes) parts.push(`Premios +${breakdown.prizes}`);
    if (breakdown.missions) parts.push(`Misiones +${breakdown.missions}`);
    if (breakdown.achievements) parts.push(`Logros +${breakdown.achievements}`);
    breakEl.textContent = parts.join(' · ');

    if (newUnlocks?.length) {
      unlocksEl.classList.remove('hidden');
      unlocksEl.innerHTML = `<div class="go-unlock-title">★ NUEVOS DESBLOQUEOS DEL ARSENAL</div>
        <div class="go-unlock-list">${newUnlocks.map((u) => `<span>${u.icon} ${u.name}</span>`).join('')}</div>`;
    } else {
      unlocksEl.classList.add('hidden');
      unlocksEl.innerHTML = '';
    }

    const startInfo = levelFromTotalXp(startTotalXp);
    let shownLevel = startInfo.level;
    rankEl.textContent = this.progression.getRank(shownLevel);
    lvlBadge.textContent = `NIVEL ${shownLevel}`;
    gainEl.textContent = '+0 XP';
    barEl.style.width = `${(startInfo.progress * 100).toFixed(2)}%`;
    progEl.textContent = `${startInfo.xpIntoLevel} / ${startInfo.xpForNext} XP`;

    const dur = Math.min(2400, Math.max(700, xpEarned * 6));
    const t0 = performance.now();
    const tick = (now) => {
      const u = Math.min(1, (now - t0) / dur);
      const eased = 1 - Math.pow(1 - u, 3);
      const curXp = Math.round(startTotalXp + (endTotalXp - startTotalXp) * eased);
      const curGain = Math.round(xpEarned * eased);
      const info = levelFromTotalXp(curXp);

      gainEl.textContent = `+${curGain} XP`;
      barEl.style.width = `${(info.progress * 100).toFixed(2)}%`;
      progEl.textContent = `${info.xpIntoLevel} / ${info.xpForNext} XP`;

      if (info.level > shownLevel) {
        shownLevel = info.level;
        lvlBadge.textContent = `NIVEL ${shownLevel}`;
        rankEl.textContent = this.progression.getRank(shownLevel);
        lvlUpEl.classList.remove('hidden');
        sfx.levelUp();
        lvlBadge.animate(
          [{ transform: 'scale(1.5)', color: '#ffd23a' }, { transform: 'scale(1)', color: '' }],
          { duration: 420, easing: 'cubic-bezier(.2,1.6,.4,1)' }
        );
      }

      if (u < 1 && this.current === 'gameover') {
        this._goAnimId = requestAnimationFrame(tick);
      } else {
        this._goAnimId = null;
      }
    };
    this._goAnimId = requestAnimationFrame(tick);
  }

  // ---------- Modo Historia: Capítulos y Resultados ----------
  renderStoryChapters() {
    const grid = $('story-chapters-grid');
    if (!grid) return;
    grid.innerHTML = '';
    const storyProg = this.records.getStoryProgress();

    for (const ch of listChapters()) {
      const locked = ch.status !== 'available';
      const saved = storyProg.completedChapters?.[ch.id];
      const starsStr = saved ? '★'.repeat(saved.stars) + '☆'.repeat(3 - saved.stars) : '☆☆☆';
      const bestTimeStr = saved ? `${Math.floor(saved.bestTime / 60)}:${String(Math.floor(saved.bestTime % 60)).padStart(2, '0')}` : '--:--';

      const card = document.createElement('div');
      card.className = `mode-card ${locked ? 'locked' : 'available'}`;
      card.innerHTML = `
        <div class="mode-head">
          <span class="mode-icon">${ch.number}</span>
          <div>
            <div class="mode-sub">${ch.subtitle || ''}</div>
            <h3 class="mode-name">${ch.title}</h3>
          </div>
        </div>
        <p class="mode-desc">${ch.description || ''}</p>
        ${!locked ? `
          <div class="mode-records">
            <div class="rec-item"><span>VALORACIÓN</span><b>${starsStr}</b></div>
            <div class="rec-item"><span>MEJOR TIEMPO</span><b>${bestTimeStr}</b></div>
          </div>
        ` : ''}
        <div class="mode-foot">
          ${locked
            ? `<span class="mode-badge">${ch.badge || 'PRÓXIMAMENTE'}</span>`
            : `<span class="mode-cta">JUGAR CAPÍTULO ▸</span>`}
        </div>
      `;
      card.addEventListener('click', () => {
        initAudio();
        if (locked) {
          sfx.denied();
          card.animate(
            [{ transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'none' }],
            { duration: 180 }
          );
          return;
        }
        sfx.uiClick();
        this.onPlayStoryChapter?.(ch.id);
      });
      grid.appendChild(card);
    }
  }

  showStoryResults(result) {
    const victory = Boolean(result?.victory);
    const kicker = $('sr-kicker');
    const title = $('sr-title');
    const sub = $('sr-subtitle');
    const starsEl = $('sr-stars');

    if (kicker) kicker.textContent = `${result?.chapterTitle ?? 'CAPÍTULO 1'} · ${result?.missionName ?? 'LA CASA'}`;
    if (title) {
      title.textContent = victory ? 'CAPÍTULO COMPLETADO' : 'K.I.A. — MISIÓN FALLIDA';
      title.classList.toggle('danger', !victory);
    }
    if (sub) {
      sub.textContent = victory
        ? 'Extracción en camino. Continuará...'
        : 'Has caído en combate. Vuelve a intentarlo.';
    }
    if (starsEl) {
      const s = victory ? Math.max(1, Math.min(3, result?.stars ?? 1)) : 0;
      starsEl.textContent = '★'.repeat(s) + '☆'.repeat(3 - s);
      starsEl.classList.toggle('hidden', !victory);
    }

    const sec = Math.max(0, Math.round(result?.time ?? 0));
    const timeStr = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    if ($('sr-time')) $('sr-time').textContent = timeStr;
    if ($('sr-kills')) $('sr-kills').textContent = `${result?.kills ?? 0}`;
    if ($('sr-health')) $('sr-health').textContent = `${result?.healthLeft ?? 0}`;
    if ($('sr-car')) $('sr-car').textContent = result?.carStatus ?? 'INTACTO';
    if ($('sr-base')) $('sr-base').textContent = `${result?.basePct ?? 100}%`;
    if ($('sr-accuracy')) $('sr-accuracy').textContent = `${result?.accuracy ?? 0}%`;
    if ($('sr-decisions')) $('sr-decisions').textContent = result?.decisions ?? '';

    const retryBtn = $('btn-story-retry');
    if (retryBtn) {
      retryBtn.textContent = (!victory && result?.hasCheckpoint)
        ? 'REINTENTAR CHECKPOINT'
        : 'REINTENTAR MISIÓN';
    }

    this.show('storyResults');
  }
}
