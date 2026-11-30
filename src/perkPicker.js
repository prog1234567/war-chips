// =============================================================
//  PerkPicker: pantalla "elige 1 de 3" (estilo roguelike) con cartas
//  de mejora, reliquia y, a veces, un pacto maldito opcional.
//  Teclas 1-4 para elegir, R para volver a tirar. Ratón también.
// =============================================================

import { CONFIG } from './config.js';
import { sfx, initAudio } from './audio.js';

const KIND_LABEL = { perk: 'MEJORA', relic: 'RELIQUIA', curse: 'PACTO MALDITO' };

export class PerkPicker {
  constructor() {
    this.isOpen = false;
    this.offers = [];
    this.curse = null;
    this.onPick = null;    // (offer) => void
    this.onReroll = null;  // () => { offers } | null   (null = no se pudo pagar)
    this.onClose = null;   // () => void
    this.build();
    document.addEventListener('keydown', (e) => {
      if (!this.isOpen || e.repeat) return;
      const n = e.code.startsWith('Digit') ? Number(e.code.slice(5)) : 0;
      const all = this.allOffers();
      if (n >= 1 && n <= all.length) { e.preventDefault(); this.pick(n - 1); }
      if (e.code === 'KeyR') { e.preventDefault(); this.reroll(); }
    });
  }

  build() {
    const root = (this.root = document.createElement('div'));
    root.className = 'perk-overlay hidden';
    root.innerHTML = `
      <div class="perk-stage">
        <div class="perk-kicker">PROTOCOLO DE MEJORA</div>
        <h2 class="perk-title"></h2>
        <p class="perk-sub"></p>
        <div class="perk-cards"></div>
        <div class="perk-actions">
          <button type="button" class="perk-reroll"></button>
          <span class="perk-hint">Pulsa 1-4 o haz clic en una carta · R para volver a tirar</span>
        </div>
      </div>`;
    document.body.appendChild(root);
    this.el = {
      title: root.querySelector('.perk-title'),
      sub: root.querySelector('.perk-sub'),
      cards: root.querySelector('.perk-cards'),
      reroll: root.querySelector('.perk-reroll'),
    };
    this.el.cards.addEventListener('click', (e) => {
      const card = e.target.closest('.perk-card');
      if (card) this.pick(Number(card.dataset.i));
    });
    this.el.reroll.addEventListener('click', () => this.reroll());
  }

  allOffers() {
    return this.curse ? [...this.offers, this.curse] : this.offers;
  }

  /**
   * @param {{title: string, subtitle?: string, offers: object[], curse?: object, rerollText?: string}} o
   */
  open({ title, subtitle = '', offers, curse = null, rerollText = '' }) {
    this.isOpen = true;
    this.offers = offers;
    this.curse = curse;
    this.el.title.textContent = title;
    this.el.sub.textContent = subtitle;
    this.setRerollText(rerollText);
    this.render();
    this.root.classList.remove('hidden');
    sfx.perkOpen();
  }

  setRerollText(text) {
    this.el.reroll.textContent = text || '↻ VOLVER A TIRAR';
    this.el.reroll.classList.toggle('hidden', !text);
  }

  render() {
    const all = this.allOffers();
    this.el.cards.innerHTML = all.map((o, i) => {
      const d = o.def;
      const rarity = o.kind === 'perk' ? CONFIG.perks.rarities[d.rarity] : null;
      const color = o.kind === 'curse' ? '#ff4a3a' : o.kind === 'relic' ? '#ffd23a' : rarity?.color ?? '#ccc';
      const tag = o.kind === 'perk' ? rarity?.label : KIND_LABEL[o.kind];
      const stacks = o.kind === 'perk' && o.stacks ? `<div class="pc-stacks">NIVEL ${o.stacks} → ${o.stacks + 1}</div>` : '';
      return `
        <button type="button" class="perk-card k-${o.kind}" data-i="${i}" style="--pc:${color}">
          <span class="pc-key">${i + 1}</span>
          <div class="pc-tag">${tag ?? ''}</div>
          <div class="pc-icon">${d.icon}</div>
          <div class="pc-name">${d.name}</div>
          <div class="pc-desc">${d.desc}</div>
          ${stacks}
          ${o.kind === 'curse' ? '<div class="pc-warn">OPCIONAL · RIESGO / RECOMPENSA</div>' : ''}
        </button>`;
    }).join('');
    // Entrada escalonada
    [...this.el.cards.children].forEach((c, i) => c.animate(
      [{ opacity: 0, transform: 'translateY(40px) rotateX(30deg)' }, { opacity: 1, transform: 'none' }],
      { duration: 320, delay: i * 70, easing: 'cubic-bezier(.2,1.4,.4,1)', fill: 'backwards' }
    ));
  }

  pick(i) {
    if (!this.isOpen) return;
    const offer = this.allOffers()[i];
    if (!offer) return;
    initAudio();
    this.close();
    sfx.perkPick(offer.kind);
    this.onPick?.(offer);
  }

  reroll() {
    if (!this.isOpen) return;
    initAudio();
    const res = this.onReroll?.();
    if (!res) { sfx.denied(); return; }
    sfx.uiClick();
    this.offers = res.offers;
    this.setRerollText(res.rerollText);
    this.render();
  }

  /** Elección automática (test con bot). */
  pickRandom() {
    const all = this.allOffers();
    if (all.length) this.pick(Math.floor(Math.random() * all.length));
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.root.classList.add('hidden');
    this.onClose?.();
  }

  /** Cierra sin elegir (fin de partida / volver al menú). */
  reset() {
    this.isOpen = false;
    this.offers = [];
    this.curse = null;
    this.root.classList.add('hidden');
  }
}
