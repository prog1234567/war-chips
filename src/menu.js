// =============================================================
//  Menu: gestión de pantallas (menú principal, selección de modo,
//  opciones, créditos, pausa y game over) con transiciones suaves
//  y sonidos de interfaz.
// =============================================================

import { CONFIG } from './config.js';
import { listModes, isPlayable } from './modes.js';
import { initAudio, sfx } from './audio.js';

const $ = (id) => document.getElementById(id);

const QUALITY_LABELS = {
  low: 'BAJA',
  medium: 'MEDIA',
  high: 'ALTA',
  ultra: 'ULTRA',
};

export class Menu {
  /**
   * @param {{ settings: import('./storage.js').Settings, records: import('./storage.js').Records }} deps
   */
  constructor({ settings, records }) {
    this.settings = settings;
    this.records = records;
    this.current = null;       // 'main' | 'modes' | 'options' | 'credits' | 'pause' | 'gameover' | null
    this.optionsReturn = 'main';
    this.selectedMode = settings.get('lastMode') || CONFIG.modes.defaultMode;
    if (!isPlayable(this.selectedMode)) this.selectedMode = CONFIG.modes.defaultMode;

    // Callbacks hacia main.js
    this.onPlay = null;        // (modeId) => void
    this.onResume = null;      // () => void
    this.onRetry = null;       // () => void
    this.onQuitToMenu = null;  // () => void

    this.screens = {
      main: $('screen-main'),
      modes: $('screen-modes'),
      options: $('screen-options'),
      credits: $('screen-credits'),
      pause: $('screen-pause'),
      gameover: $('screen-gameover'),
    };

    this.bindEvents();
    this.syncOptionsUI();
  }

  /** Muestra una pantalla con fundido suave, o `null` para ocultar todas. */
  show(name) {
    if (this.current === name) return;
    this.current = name;
    for (const [key, el] of Object.entries(this.screens)) {
      if (!el) continue;
      const active = key === name;
      el.classList.toggle('active', active);
      el.setAttribute('aria-hidden', active ? 'false' : 'true');
    }
    if (name === 'modes') this.renderModes();
    if (name === 'options') this.syncOptionsUI();
  }

  hideAll() {
    this.show(null);
  }

  // ---------- Eventos de botones ----------
  bindEvents() {
    // Sonido hover global en botones y tarjetas interactivas
    document.addEventListener('mouseover', (e) => {
      const btn = e.target.closest('.m-btn, .mode-card, .opt-seg button');
      if (!btn || btn === this._lastHover) return;
      this._lastHover = btn;
      sfx.uiHover();
    });
    document.addEventListener('mouseout', (e) => {
      const btn = e.target.closest('.m-btn, .mode-card, .opt-seg button');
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
    onClick('btn-modes', () => this.show('modes'));
    onClick('btn-options', () => { this.optionsReturn = 'main'; this.show('options'); });
    onClick('btn-credits', () => this.show('credits'));

    // Selección de modo
    onClick('btn-modes-back', () => this.show('main'), true);

    // Opciones
    onClick('btn-options-back', () => this.show(this.optionsReturn), true);
    onClick('btn-options-reset', () => {
      for (const [k, v] of Object.entries(CONFIG.settings.defaults)) {
        this.settings.set(k, v);
      }
      this.syncOptionsUI();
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

    // Controles de opciones (sliders, calidad, FPS)
    this.bindSlider('opt-master', 'masterVolume', (v) => `${Math.round(v * 100)}%`);
    this.bindSlider('opt-music', 'musicVolume', (v) => `${Math.round(v * 100)}%`);
    this.bindSlider('opt-sfx', 'sfxVolume', (v) => `${Math.round(v * 100)}%`);
    this.bindSlider('opt-sens', 'sensitivity', (v) => `${v.toFixed(2)}x`);
    this.bindSlider('opt-fov', 'fov', (v) => `${Math.round(v)}°`);

    const fpsToggle = $('opt-fps');
    if (fpsToggle) {
      fpsToggle.addEventListener('change', () => {
        initAudio();
        sfx.uiClick();
        this.settings.set('showFps', fpsToggle.checked);
      });
    }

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

    const fpsToggle = $('opt-fps');
    if (fpsToggle) fpsToggle.checked = Boolean(s.showFps);
    this.syncQualityButtons();
  }

  syncQualityButtons() {
    const q = this.settings.get('quality');
    const qualGroup = $('opt-quality');
    if (!qualGroup) return;
    for (const btn of qualGroup.querySelectorAll('button[data-quality]')) {
      btn.classList.toggle('selected', btn.dataset.quality === q);
    }
  }

  // ---------- Tarjetas de modos ----------
  renderModes() {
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
        this.selectedMode = mode.id;
        this.settings.set('lastMode', mode.id);
        this.onPlay?.(mode.id);
      });

      grid.appendChild(card);
    }
  }

  // ---------- Game Over ----------
  showGameOver(result, { newBest = false } = {}) {
    $('go-score').textContent = result?.score ?? 0;
    $('go-wave').textContent = result?.wave ?? 0;
    $('go-kills').textContent = result?.kills ?? 0;
    $('go-coins').textContent = result?.coins ?? 0;
    $('go-combo').textContent = result?.bestCombo ?? 0;
    const badge = $('go-new-best');
    if (badge) badge.classList.toggle('hidden', !newBest);
    this.show('gameover');
  }
}
