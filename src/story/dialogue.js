// =============================================================
//  Sistema de diálogos y subtítulos del Modo Historia (src/story/dialogue.js)
//  Gestiona subtítulos siempre activos, colas de radio con filtro
//  y avisos tácticos en idioma enemigo.
// =============================================================

import { getAudioCtx, getSfxGain } from '../audio.js';
import { getFaction } from './factions.js';

/** Reproduce un breve chasquido de radio procedural (Web Audio). */
export function playRadioSquelch(end = false) {
  try {
    const ctx = getAudioCtx();
    const out = getSfxGain();
    if (!ctx || !out || ctx.state === 'suspended') return;
    const t = ctx.currentTime;

    // Tono corto de portadora + ruido filtrado
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(end ? 980 : 1320, t);
    osc.frequency.exponentialRampToValueAtTime(end ? 680 : 1120, t + 0.055);
    g.gain.setValueAtTime(0.06, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
    osc.connect(g).connect(out);
    osc.start(t);
    osc.stop(t + 0.07);
  } catch {
    // audio no inicializado todavía
  }
}

export class StoryDialogue {
  constructor() {
    this.el = null;
    this.queue = [];
    this.current = null;
    this.timer = 0;
    this._onSequenceDone = null;
  }

  _ensureEl() {
    if (this.el) return this.el;
    let box = document.getElementById('story-subtitles');
    if (!box) {
      box = document.createElement('div');
      box.id = 'story-subtitles';
      box.className = 'story-subtitles hidden';
      box.setAttribute('aria-live', 'polite');
      document.body.appendChild(box);
    }
    this.el = box;
    return box;
  }

  /**
   * Muestra una línea inmediata o encola una secuencia.
   * @param {{ speaker?: string, faction?: string, text: string, duration?: number, radio?: boolean }} line
   */
  show(line) {
    if (!line || !line.text) return;
    this.queue.length = 0;
    this._onSequenceDone = null;
    this._display(line);
  }

  /** Reproduce varias líneas en orden. */
  playSequence(lines, onDone = null) {
    this.queue = Array.isArray(lines) ? lines.map((l) => ({ ...l })) : [];
    this._onSequenceDone = onDone;
    this.current = null;
    this.timer = 0;
    this._next();
  }

  _next() {
    if (this.queue.length === 0) {
      this.current = null;
      this._hide();
      const cb = this._onSequenceDone;
      this._onSequenceDone = null;
      cb?.();
      return;
    }
    this._display(this.queue.shift());
  }

  _display(line) {
    this.current = line;
    this.timer = line.duration ?? Math.max(2.8, Math.min(6.5, line.text.length * 0.065));
    const box = this._ensureEl();
    const faction = line.faction ? getFaction(line.faction) : null;
    const accent = line.color ?? faction?.colors?.accent ?? '#f2c14e';
    const speaker = line.speaker ?? faction?.tag ?? '';

    box.innerHTML = `
      <div class="ss-card" style="--ss-accent:${accent}">
        ${speaker ? `<span class="ss-speaker">${line.radio ? '◉ RADIO · ' : ''}${speaker}</span>` : ''}
        <span class="ss-text">${line.text}</span>
      </div>
    `;
    box.classList.remove('hidden');
    if (line.radio) playRadioSquelch(false);
  }

  _hide() {
    if (this.el) this.el.classList.add('hidden');
  }

  update(dt) {
    if (!this.current) return;
    this.timer -= dt;
    if (this.timer <= 0) {
      if (this.current.radio) playRadioSquelch(true);
      this._next();
    }
  }

  clear() {
    this.queue.length = 0;
    this.current = null;
    this.timer = 0;
    this._onSequenceDone = null;
    this._hide();
  }
}

export const storyDialogue = new StoryDialogue();
