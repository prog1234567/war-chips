// =============================================================
//  Interfaz del modo online: chip de cuenta en el menú, pantallas de
//  Cuenta / Privacidad / Ranking, borrado de cuenta en Opciones y
//  resultado del ranking en el resumen de la partida.
//
//  Si Supabase no está configurado, todo queda oculto y el juego se
//  comporta exactamente igual que antes (modo sin conexión).
// =============================================================

import { Account } from './auth.js';
import { Leaderboard, PAGE_SIZE, nuevoRunId, textoMotivo, formatSquadNames } from './leaderboard.js';
import { onlineConfigurado } from './supabase.js';
import { validarUsername } from './validation.js';
import { listModes } from '../modes.js';
import { MAPS, getMap, mapZone } from '../maps.js';
import { initAudio, sfx } from '../audio.js';
import { t } from '../i18n/index.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n) => Number(n ?? 0).toLocaleString('es-ES');
const fecha = (iso) => { try { return new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: '2-digit' }); } catch { return '—'; } };
const nombreMapa = (id) => (!id ? 'TODOS LOS MAPAS' : id === 'rotation' ? 'ROTACIÓN' : (getMap(id)?.nombre ?? id));
const nombreTamano = (tam) => ({ 2: 'DÚO', 3: 'TRÍO', 4: 'CUARTETO' }[Number(tam)] ?? `${tam} JUG.`);
const MEDALLAS = ['🥇', '🥈', '🥉'];

export class OnlineUI {
  /** @param {{ menu: import('../menu.js').Menu, ui?: { toast?: Function } }} deps */
  constructor({ menu, ui = null }) {
    this.menu = menu;
    this.toast = (text, color) => ui?.toast?.(text, color);
    this.lbReturn = 'main';
    this.account = new Account();
    this.leaderboard = new Leaderboard(this.account);
    this.view = 'login';
    this.returnTo = 'main';
    this.privacyReturn = 'account';
    this.lb = { tab: 'global', periodo: 'global', squadPeriodo: 'global', tamano: 2, modo: 'arcade', mapa: '', pagina: 0, total: 0, req: 0 };

    menu.registerScreen('account', $('screen-account'), () => this._renderAccount());
    menu.registerScreen('privacy', $('screen-privacy'));
    menu.registerScreen('leaderboard', $('screen-leaderboard'), () => this._loadLeaderboard());

    this._bind();
    this.account.onChange(() => this._sync());
    this.leaderboard.onFlushed = (list) => {
      const n = list.length;
      this.toast(`📡 ${n} partida${n > 1 ? 's' : ''} pendiente${n > 1 ? 's' : ''} enviada${n > 1 ? 's' : ''} al ranking`, '#7dff6a');
    };
    this.leaderboard.onSquadFlushed = (list) => {
      const n = list.length;
      this.toast(`📡 ${n} informe${n > 1 ? 's' : ''} SQUAD enviado${n > 1 ? 's' : ''} al ranking`, '#7dff6a');
    };
    this._sync();
    if (onlineConfigurado) {
      this.account.init().then(() => {
        this.leaderboard.flushPending();
        this.leaderboard.flushPendingSquad();
      });
    }
  }

  get enabled() { return onlineConfigurado; }

  // =============================================================
  //  Enlaces de eventos
  // =============================================================
  _bind() {
    const click = (id, fn, back = false) => $(id)?.addEventListener('click', (e) => {
      initAudio();
      if (back) sfx.uiBack(); else sfx.uiClick();
      fn(e);
    });

    click('btn-ranking', () => { this.lbReturn = 'main'; this.menu.show('leaderboard'); });
    click('btn-acc-back', () => this.menu.show(this.returnTo), true);
    click('btn-acc-guest', () => { this.account.playAsGuest(); this.menu.show(this.returnTo === 'account' ? 'main' : this.returnTo); });
    click('btn-acc-logout', () => this.account.signOut());
    click('btn-acc-ranking', () => { this.lbReturn = 'account'; this.menu.show('leaderboard'); });
    click('btn-privacy-back', () => this.menu.show(this.privacyReturn), true);
    click('btn-opt-privacy', () => { this.privacyReturn = 'options'; this.menu.show('privacy'); });
    click('btn-lb-back', () => this.menu.show(this.lbReturn ?? 'main'), true);
    click('btn-lb-account', () => this.openAccount('leaderboard'));
    click('btn-delete-account', () => this._openDeleteModal());
    click('btn-delete-cancel', () => this._closeDeleteModal(), true);
    click('btn-delete-confirm', () => this._confirmDelete());

    // Chip del menú principal (botón generado dinámicamente)
    $('online-chip')?.addEventListener('click', (e) => {
      if (!e.target.closest('button')) return;
      initAudio(); sfx.uiClick();
      this.openAccount('main');
    });

    // Pestañas login / registro y enlaces internos
    $('acc-tabs')?.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-tab]');
      if (!b) return;
      initAudio(); sfx.uiClick();
      this._setView(b.dataset.tab);
    });
    $('screen-account')?.addEventListener('click', (e) => {
      const go = e.target.closest('[data-go]');
      if (!go) return;
      e.preventDefault();
      initAudio(); sfx.uiClick();
      if (go.dataset.go === 'privacy') { this.privacyReturn = 'account'; this.menu.show('privacy'); }
      else this._setView(go.dataset.go);
    });

    // Formularios
    this._form('acc-login', (f) => this.account.signIn({ email: f.email.value, password: f.password.value }),
      () => { this._msg('✔ Sesión iniciada.', 'ok'); });
    this._form('acc-register', (f) => this.account.signUp({
      email: f.email.value, password: f.password.value, username: f.username.value, privacidad: f.privacidad.checked,
    }), (r, f) => {
      if (r.needsConfirmation) {
        this._setView('login');
        this._msg('✔ Cuenta creada. Te hemos enviado un email: ábrelo para confirmar la cuenta y después inicia sesión.', 'ok');
        $('acc-login').email.value = f.email.value;
      } else {
        this._msg('✔ Cuenta creada. ¡Bienvenido al ranking!', 'ok');
      }
      f.reset();
    });
    this._form('acc-forgot', (f) => this.account.resetPassword(f.email.value),
      () => this._msg('✔ Si existe una cuenta con ese email, recibirás un enlace para cambiar la contraseña.', 'ok'));
    this._form('acc-recovery', (f) => this.account.updatePassword(f.password.value),
      () => this._msg('✔ Contraseña cambiada. Ya has iniciado sesión.', 'ok'));

    // Aviso inmediato del nombre de usuario
    const user = $('acc-register')?.username;
    user?.addEventListener('input', () => {
      const hint = $('acc-register').querySelector('[data-hint="username"]');
      const err = user.value ? validarUsername(user.value) : null;
      hint.textContent = err ?? '3-16 caracteres: letras, números y guion bajo. Será visible en el ranking.';
      hint.classList.toggle('bad', Boolean(err));
    });

    // Confirmación de borrado
    $('delete-account-confirm')?.addEventListener('input', (e) => {
      $('btn-delete-confirm').disabled = e.target.value.trim().toUpperCase() !== 'ELIMINAR';
    });

    // Ranking: periodo, squad, filtros y paginación
    $('lb-tabs')?.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b || b.disabled) return;
      initAudio(); sfx.uiClick();
      if (b.dataset.tab === 'squad') {
        this.lb.tab = 'squad';
        if (this.lb.modo === 'arcade') this.lb.modo = 'coop';
      } else if (b.dataset.period) {
        this.lb.tab = b.dataset.period;
        this.lb.periodo = b.dataset.period;
        if (this.lb.modo === 'coop') this.lb.modo = 'arcade';
      } else {
        return;
      }
      this.lb.pagina = 0;
      this._loadLeaderboard();
    });
    $('lb-squad-size')?.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-size]');
      if (!b) return;
      initAudio(); sfx.uiClick();
      this.lb.tamano = Number(b.dataset.size);
      this.lb.pagina = 0;
      this._loadLeaderboard();
    });
    $('lb-squad-period')?.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-period]');
      if (!b) return;
      initAudio(); sfx.uiClick();
      this.lb.squadPeriodo = b.dataset.period;
      this.lb.pagina = 0;
      this._loadLeaderboard();
    });
    for (const id of ['lb-mode', 'lb-map']) {
      $(id)?.addEventListener('change', () => {
        initAudio(); sfx.uiClick();
        this.lb.modo = $('lb-mode').value;
        this.lb.mapa = $('lb-map').value;
        this.lb.pagina = 0;
        this._loadLeaderboard();
      });
    }
    click('lb-prev', () => { if (this.lb.pagina > 0) { this.lb.pagina--; this._loadLeaderboard(); } });
    click('lb-next', () => { if ((this.lb.pagina + 1) * PAGE_SIZE < this.lb.total) { this.lb.pagina++; this._loadLeaderboard(); } });
    $('lb-body')?.addEventListener('click', (e) => {
      if (e.target.closest('[data-retry]')) { initAudio(); sfx.uiClick(); this._loadLeaderboard(); }
      if (e.target.closest('[data-login]')) { initAudio(); sfx.uiClick(); this.openAccount('leaderboard'); }
    });
    $('lb-me')?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-page]');
      if (b) { initAudio(); sfx.uiClick(); this.lb.pagina = Number(b.dataset.page); this._loadLeaderboard(); }
      if (e.target.closest('[data-login]')) { initAudio(); sfx.uiClick(); this.openAccount('leaderboard'); }
    });
    $('go-online')?.addEventListener('click', (e) => {
      if (e.target.closest('[data-login]')) { initAudio(); sfx.uiClick(); this.openAccount('gameover'); }
      const sqBtn = e.target.closest('[data-ranking-squad]');
      if (sqBtn) {
        initAudio(); sfx.uiClick();
        this.lb.tab = 'squad';
        if (sqBtn.dataset.tamano) this.lb.tamano = Number(sqBtn.dataset.tamano);
        if (sqBtn.dataset.modo) this.lb.modo = sqBtn.dataset.modo;
        if (sqBtn.dataset.mapa !== undefined) this.lb.mapa = sqBtn.dataset.mapa;
        this.lb.pagina = 0;
        this.lbReturn = 'gameover';
        this.menu.show('leaderboard');
        return;
      }
      if (e.target.closest('[data-ranking]')) {
        initAudio(); sfx.uiClick();
        if (this.lb.tab === 'squad') this.lb.tab = this.lb.periodo || 'global';
        this.lbReturn = 'gameover';
        this.menu.show('leaderboard');
      }
    });

    // Esc: volver desde las pantallas online
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const cur = this.menu.current;
      const back = { account: this.returnTo, privacy: this.privacyReturn, leaderboard: this.lbReturn ?? 'main' }[cur];
      if (!back) return;
      e.preventDefault();
      initAudio(); sfx.uiBack();
      this.menu.show(back);
    });
  }

  /** Envío de formulario con estado "trabajando" y mensaje de error/éxito. */
  _form(id, action, onOk) {
    const form = $(id);
    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      initAudio(); sfx.uiClick();
      const btn = form.querySelector('button[type="submit"]');
      const label = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'CONECTANDO…';
      this._msg('');
      try {
        // Se pasa el <form>: sus campos se leen por nombre (form.email) y tiene reset()
        const r = await action(form);
        if (r?.ok) onOk?.(r, form);
        else { this._msg(`⚠ ${r?.error ?? 'Error desconocido.'}`, 'bad'); sfx.denied(); }
      } finally {
        btn.disabled = false;
        btn.textContent = label;
      }
    });
  }

  _msg(text, kind = '') {
    const el = $('acc-msg');
    if (!el) return;
    el.textContent = text;
    el.className = `acc-msg ${kind}`;
    el.classList.toggle('hidden', !text);
  }

  // =============================================================
  //  Cuenta
  // =============================================================
  openAccount(returnTo = 'main') {
    if (!this.enabled) return;
    this.returnTo = returnTo;
    if (!this.account.signedIn && this.account.state !== 'recovery' && this.view !== 'register') this.view = 'login';
    this._msg('');
    this.menu.show('account');
  }

  _setView(view) {
    this.view = view;
    this._msg('');
    this._renderAccount();
  }

  _renderAccount() {
    const a = this.account;
    let view = this.view;
    if (a.state === 'recovery') view = 'recovery';
    else if (a.signedIn) view = 'signed';
    else if (view === 'signed' || view === 'recovery') view = 'login';
    for (const el of $('screen-account').querySelectorAll('[data-view]')) el.classList.toggle('active', el.dataset.view === view);
    $('acc-tabs').classList.toggle('hidden', view === 'signed' || view === 'recovery');
    for (const b of $('acc-tabs').querySelectorAll('button')) b.classList.toggle('selected', b.dataset.tab === view);
    $('btn-acc-guest').classList.toggle('hidden', a.signedIn);
    if (a.signedIn) {
      $('acc-username').textContent = a.username ?? '—';
      $('acc-email').textContent = a.user?.email ?? '';
      this._loadSquadHistory();
    } else {
      $('acc-squad-history')?.classList.add('hidden');
    }
    if (a.state === 'loading') this._msg('Comprobando la sesión guardada…');
  }

  async _loadSquadHistory() {
    const box = $('acc-squad-history');
    if (!box || !this.account.signedIn) return;
    const r = await this.leaderboard.fetchSquadHistory({ limite: 8 });
    if (!this.account.signedIn || !r.ok || !r.filas.length) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    const items = r.filas.map((f) => {
      const names = formatSquadNames(f.miembros, { maxLength: 30, guestLabel: t('ranking.invitado') });
      return `<div class="acc-sq-item" title="${esc(names.full)} · ${esc(nombreMapa(f.mapa))}">
        <span class="acc-sq-members">[${esc(nombreTamano(f.tamano))}] ${esc(names.text)}</span>
        <span class="acc-sq-meta">${num(f.puntuacion)} pts · O.${num(f.oleada)} · ${fecha(f.creado_en)}</span>
      </div>`;
    }).join('');
    box.innerHTML = `<div class="acc-sq-title">${esc(t('ranking.historialSquad'))}</div><div class="acc-sq-list">${items}</div>`;
    box.classList.remove('hidden');
  }

  /** Refresca todo lo que depende del estado de la cuenta. */
  _sync() {
    const a = this.account;
    const on = this.enabled;
    $('btn-ranking')?.classList.toggle('hidden', !on);
    $('opt-online')?.classList.toggle('hidden', !on);
    $('btn-delete-account')?.classList.toggle('hidden', !a.signedIn);
    const optUser = $('opt-online-user');
    if (optUser) optUser.textContent = a.signedIn ? `CUENTA: ${a.username ?? ''}` : 'SIN SESIÓN';

    const chip = $('online-chip');
    if (chip) {
      chip.classList.toggle('hidden', !on);
      if (on) {
        if (a.signedIn) {
          chip.innerHTML = `<span class="oc-dot on"></span><span class="oc-label">OPERADOR</span>
            <b class="oc-name">${esc(a.username ?? '…')}</b><button type="button" class="acc-link">CUENTA</button>`;
        } else if (a.state === 'loading') {
          chip.innerHTML = '<span class="oc-dot"></span><span class="oc-label">CONECTANDO…</span>';
        } else if (a.state === 'guest') {
          chip.innerHTML = `<span class="oc-dot"></span><span class="oc-label">INVITADO · SIN RANKING</span>
            <button type="button" class="acc-link">INICIAR SESIÓN</button>`;
        } else {
          chip.innerHTML = `<span class="oc-dot"></span><span class="oc-label">SIN SESIÓN</span>
            <button type="button" class="acc-link">INICIAR SESIÓN / REGISTRARSE</button>`;
        }
      }
    }
    if (this.menu.current === 'account') this._renderAccount();
    // El enlace de recuperar contraseña abre directamente el formulario de nueva contraseña
    if (a.state === 'recovery' && this.menu.current !== 'account') this.openAccount('main');
  }

  // =============================================================
  //  Borrar cuenta
  // =============================================================
  _openDeleteModal() {
    const m = $('modal-delete-account');
    $('delete-account-confirm').value = '';
    $('btn-delete-confirm').disabled = true;
    $('delete-account-msg').classList.add('hidden');
    m.classList.remove('hidden');
    m.setAttribute('aria-hidden', 'false');
    $('delete-account-confirm').focus();
  }

  _closeDeleteModal() {
    const m = $('modal-delete-account');
    m.classList.add('hidden');
    m.setAttribute('aria-hidden', 'true');
  }

  async _confirmDelete() {
    const btn = $('btn-delete-confirm');
    const msg = $('delete-account-msg');
    btn.disabled = true;
    btn.textContent = 'ELIMINANDO…';
    const r = await this.account.deleteAccount();
    btn.textContent = 'ELIMINAR DEFINITIVAMENTE';
    if (r.ok) {
      this._closeDeleteModal();
      this.toast('Cuenta y datos eliminados', '#ff8a75');
      const u = $('opt-online-user');
      if (u) u.textContent = 'CUENTA ELIMINADA';
      return;
    }
    btn.disabled = false;
    msg.textContent = `⚠ ${r.error}`;
    msg.className = 'acc-msg bad';
  }

  // =============================================================
  //  Ranking
  // =============================================================
  _fillFilters() {
    const modeSel = $('lb-mode');
    if (!modeSel.options.length) {
      const modes = listModes().filter((m) => m.status === 'available' && m.onlineRanking !== false);
      modeSel.innerHTML = modes.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('');
      if (!modes.some((m) => m.id === this.lb.modo)) this.lb.modo = modes[0]?.id ?? 'arcade';
    }
    const mapSel = $('lb-map');
    if (!mapSel.options.length) {
      const zonas = new Map();
      for (const m of MAPS) {
        const z = mapZone(m);
        if (!zonas.has(z.label)) zonas.set(z.label, []);
        zonas.get(z.label).push(m);
      }
      mapSel.innerHTML = '<option value="">TODOS LOS MAPAS</option><option value="rotation">ROTACIÓN AUTOMÁTICA</option>' +
        [...zonas].map(([z, list]) => `<optgroup label="${esc(z)}">${list.map((m) =>
          `<option value="${m.id}">${esc(m.nombre ?? m.id)}</option>`).join('')}</optgroup>`).join('');
    }
    modeSel.value = this.lb.modo;
    mapSel.value = this.lb.mapa;
    const isSquad = this.lb.tab === 'squad';
    for (const b of $('lb-tabs').querySelectorAll('button')) {
      const sel = isSquad ? b.dataset.tab === 'squad' : b.dataset.period === this.lb.tab;
      b.classList.toggle('selected', sel);
    }
    $('lb-squad-bar')?.classList.toggle('hidden', !isSquad);
    for (const b of $('lb-squad-size')?.querySelectorAll('button') ?? []) {
      b.classList.toggle('selected', Number(b.dataset.size) === this.lb.tamano);
    }
    for (const b of $('lb-squad-period')?.querySelectorAll('button') ?? []) {
      b.classList.toggle('selected', b.dataset.period === this.lb.squadPeriodo);
    }
  }

  _setLbState(html) {
    $('lb-body').innerHTML = html;
  }

  async _loadLeaderboard() {
    if (!this.enabled) return;
    this._fillFilters();
    const isSquad = this.lb.tab === 'squad';
    const periodo = isSquad ? this.lb.squadPeriodo : this.lb.periodo;
    const q = { modo: this.lb.modo, mapa: this.lb.mapa || null, periodo, tamano: this.lb.tamano, pagina: this.lb.pagina };
    const req = ++this.lb.req; // descarta respuestas de peticiones antiguas
    $('lb-me').classList.add('hidden');
    $('lb-prev').disabled = true;
    $('lb-next').disabled = true;
    $('lb-page').textContent = '';
    this._setLbState(`<div class="lb-state loading" role="status">
      <div class="lb-radar"></div><div class="lb-state-title">${isSquad ? 'DESCARGANDO CLASIFICACIÓN SQUAD…' : 'DESCARGANDO CLASIFICACIÓN…'}</div>
      ${'<div class="lb-skel"></div>'.repeat(6)}</div>`);

    const [page, mine] = isSquad
      ? await Promise.all([this.leaderboard.fetchSquadPage(q), this.leaderboard.fetchSquadMine(q)])
      : await Promise.all([this.leaderboard.fetchPage(q), this.leaderboard.fetchMine(q)]);
    if (req !== this.lb.req || this.menu.current !== 'leaderboard') return;

    if (!page.ok) {
      this._setLbState(`<div class="lb-state error">
        <div class="lb-state-icon">${page.offline ? '📴' : '⚠'}</div>
        <div class="lb-state-title">${page.offline ? 'SIN CONEXIÓN CON EL CUARTEL GENERAL' : 'NO SE PUDO CARGAR EL RANKING'}</div>
        <p>${esc(page.error)}</p>
        <button type="button" class="m-btn" data-retry>REINTENTAR</button></div>`);
      return;
    }
    this.lb.total = page.total;
    if (!page.filas.length) {
      const emptyPeriodo = periodo === 'global'
        ? (isSquad ? 'Sé el primer equipo' : 'Sé el primero')
        : `${isSquad ? 'Ningún squad ha jugado' : 'Nadie ha jugado'} ${periodo === 'semanal' ? 'esta semana' : 'este mes'}`;
      this._setLbState(`<div class="lb-state empty">
        <div class="lb-state-icon">🎖</div>
        <div class="lb-state-title">${isSquad ? 'NINGÚN SQUAD HA PUNTUADO TODAVÍA' : 'NADIE HA PUNTUADO TODAVÍA'}</div>
        <p>${emptyPeriodo} en ${esc(nombreMapa(this.lb.mapa))}${isSquad ? ` (${esc(nombreTamano(this.lb.tamano))})` : ''}.</p>
        ${!isSquad && !this.account.signedIn ? '<button type="button" class="m-btn" data-login>INICIAR SESIÓN PARA PUNTUAR</button>' : ''}</div>`);
    } else if (isSquad) {
      const guestLabel = t('ranking.invitado');
      const filas = page.filas.map((f) => {
        const pos = Number(f.posicion);
        const names = formatSquadNames(f.miembros, { maxLength: 42, guestLabel });
        return `<tr class="${f.es_mio ? 'mine' : ''} ${pos <= 3 ? `top top${pos}` : ''}">
          <td class="c-pos">${pos <= 3 ? MEDALLAS[pos - 1] : `#${pos}`}</td>
          <td class="c-name c-squad" title="${esc(names.full)}">${esc(names.text)}${f.es_mio ? ' <span class="you">TÚ</span>' : ''}</td>
          <td class="c-score">${num(f.puntuacion)}</td>
          <td class="c-wave">${num(f.oleada)}</td>
          <td class="c-date">${fecha(f.creado_en)}</td></tr>`;
      }).join('');
      this._setLbState(`<table class="lb-table">
        <thead><tr><th class="c-pos">#</th><th class="c-name">SQUAD (${esc(nombreTamano(this.lb.tamano))})</th><th class="c-score">PUNTUACIÓN</th><th class="c-wave">OLEADA</th><th class="c-date">FECHA</th></tr></thead>
        <tbody>${filas}</tbody></table>`);
      $('lb-body').scrollTop = 0;
    } else {
      const filas = page.filas.map((f) => {
        const pos = Number(f.posicion);
        return `<tr class="${f.es_mio ? 'mine' : ''} ${pos <= 3 ? `top top${pos}` : ''}">
          <td class="c-pos">${pos <= 3 ? MEDALLAS[pos - 1] : `#${pos}`}</td>
          <td class="c-name">${esc(f.username)}${f.es_mio ? ' <span class="you">TÚ</span>' : ''}</td>
          <td class="c-score">${num(f.puntuacion)}</td>
          <td class="c-wave">${num(f.oleada)}</td>
          <td class="c-date">${fecha(f.creado_en)}</td></tr>`;
      }).join('');
      this._setLbState(`<table class="lb-table">
        <thead><tr><th class="c-pos">#</th><th class="c-name">OPERADOR</th><th class="c-score">PUNTUACIÓN</th><th class="c-wave">OLEADA</th><th class="c-date">FECHA</th></tr></thead>
        <tbody>${filas}</tbody></table>`);
      $('lb-body').scrollTop = 0;
    }

    // Paginación
    const pages = Math.max(1, Math.ceil(page.total / PAGE_SIZE));
    $('lb-page').textContent = `PÁGINA ${this.lb.pagina + 1} DE ${pages} · ${num(page.total)} ${isSquad ? 'SQUADS' : 'OPERADORES'}`;
    $('lb-prev').disabled = this.lb.pagina <= 0;
    $('lb-next').disabled = this.lb.pagina + 1 >= pages;

    // Mi posición (también si estoy fuera de esta página)
    const me = $('lb-me');
    if (!this.account.signedIn) {
      me.innerHTML = isSquad
        ? '<span>Inicia sesión para guardar tu historial y ver tu mejor posición de squad.</span> <button type="button" class="acc-link" data-login>INICIAR SESIÓN</button>'
        : '<span>Inicia sesión para aparecer en el ranking.</span> <button type="button" class="acc-link" data-login>INICIAR SESIÓN</button>';
      me.classList.remove('hidden');
    } else if (mine) {
      const pos = Number(mine.posicion);
      const pagina = Math.floor((pos - 1) / PAGE_SIZE);
      const visible = page.filas.some((f) => f.es_mio);
      me.innerHTML = `<span class="lb-me-tag">${isSquad ? 'TU MEJOR SQUAD' : 'TU POSICIÓN'}</span> <b>#${pos}</b> de ${num(mine.total)} ·
        ${num(mine.puntuacion)} pts · oleada ${num(mine.oleada)}
        ${visible ? '' : `<button type="button" class="acc-link" data-page="${pagina}">VER MI PÁGINA ›</button>`}`;
      me.classList.remove('hidden');
    } else if (page.ok) {
      me.innerHTML = isSquad
        ? '<span>Todavía no tienes partidas de squad con estos filtros.</span>'
        : '<span>Todavía no tienes puntuación con estos filtros.</span>';
      me.classList.remove('hidden');
    }
  }

  // =============================================================
  //  Fin de partida
  // =============================================================
  /** Identificador único para la partida que empieza (evita duplicados al reintentar). */
  newRunId() { return nuevoRunId(); }

  /**
   * Envía el resultado (si procede) y lo muestra en el resumen.
   * @param {object|null} payload datos para enviar-puntuacion, o null si la partida no clasifica
   * @param {string} [motivoNoClasifica]
   */
  async handleRunEnd(payload, motivoNoClasifica = '') {
    if (payload?.tamano != null) return this.handleSquadRunEnd(payload, motivoNoClasifica);
    const box = $('go-online');
    if (!box) return;
    if (!this.enabled) { box.classList.add('hidden'); return; }
    const show = (html, cls = '') => {
      box.className = `go-online ${cls}`;
      box.innerHTML = html;
    };
    if (!payload) {
      show(`<span class="go-on-icon">🧪</span> ${esc(motivoNoClasifica || 'Esta partida no cuenta para el ranking.')}`, 'muted');
      return;
    }
    if (this.account.state === 'loading') await this.account.init();
    if (!this.account.signedIn) {
      show(`<span class="go-on-icon">👤</span> Juegas como invitado: tu puntuación no entra en el ranking.
        <button type="button" class="acc-link" data-login>INICIAR SESIÓN</button>`, 'muted');
      return;
    }

    show('<span class="go-on-icon blink">📡</span> ENVIANDO RESULTADO AL RANKING…', 'sending');
    const r = await this.leaderboard.submit(payload);
    if (r.estado === 'enviado') {
      const d = r.respuesta ?? {};
      const total = d.totalMapa ?? 0;
      show(`<div class="go-on-rank">
          <span class="go-on-label">PUESTO EN ${esc(nombreMapa(payload.mapa))}</span>
          <b class="go-on-pos" data-to="${d.posicionMapa ?? 0}">#—</b>
          <span class="go-on-total">de ${num(total)}</span>
        </div>
        ${d.posicionGeneral ? `<div class="go-on-sub">GENERAL (TODOS LOS MAPAS): <b>#${d.posicionGeneral}</b> de ${num(d.totalGeneral)}</div>` : ''}
        ${d.recordPersonal ? '<div class="go-on-record">★ RÉCORD PERSONAL ★</div>'
          : `<div class="go-on-sub">Tu mejor marca aquí: ${num(d.mejorAnterior)} pts</div>`}
        <button type="button" class="acc-link" data-ranking>VER RANKING ›</button>`, 'sent');
      this._animateRank(box.querySelector('.go-on-pos'), d.posicionMapa, total, d.recordPersonal);
    } else if (r.estado === 'pendiente') {
      show(`<span class="go-on-icon">📴</span> Sin conexión con el ranking. La partida queda guardada y se enviará sola cuando vuelvas a tener internet.`, 'pending');
    } else if (r.estado === 'rechazado') {
      show(`<span class="go-on-icon">⚠</span> El servidor rechazó la puntuación: ${esc(textoMotivo(r.motivo))}.`, 'bad');
    } else if (r.estado === 'error') {
      show(`<span class="go-on-icon">⚠</span> ${esc(r.error)}`, 'bad');
    } else {
      box.classList.add('hidden');
    }
  }

  /**
   * Envía el informe de partida cooperativa (SQUAD) y muestra la posición
   * del squad y si es récord con animación (o espera consenso de compañeros).
   * @param {object|null} payload datos para enviar-puntuacion-squad
   * @param {string} [motivoNoClasifica]
   */
  async handleSquadRunEnd(payload, motivoNoClasifica = '') {
    const box = $('go-online');
    if (!box) return;
    if (!this.enabled) { box.classList.add('hidden'); return; }
    const show = (html, cls = '') => {
      box.className = `go-online ${cls}`;
      box.innerHTML = html;
    };
    if (!payload) {
      show(`<span class="go-on-icon">🧪</span> ${esc(motivoNoClasifica || 'Esta partida cooperativa no cuenta para el ranking.')}`, 'muted');
      return;
    }
    if (this.account.state === 'loading') await this.account.init();

    show('<span class="go-on-icon blink">📡</span> ENVIANDO INFORME DE SQUAD…', 'sending');
    const r = await this.leaderboard.submitSquad(payload);
    if (r.estado === 'aceptado') {
      this._renderSquadResult(box, payload, r.respuesta ?? {});
    } else if (r.estado === 'pendiente_consenso') {
      const d = r.respuesta ?? {};
      const rec = d.reportesRecibidos ?? 1;
      const nec = d.reportesNecesarios ?? (Math.floor((payload.tamano ?? 2) / 2) + 1);
      show(`<span class="go-on-icon blink">⏳</span> ESPERANDO CONFIRMACIÓN DEL SQUAD (${rec}/${nec})…`, 'sending');
      this._pollSquadConsensus(box, payload);
    } else if (r.estado === 'pendiente') {
      show('<span class="go-on-icon">📴</span> Sin conexión con el ranking. El informe del squad queda guardado y se enviará solo al recuperar internet.', 'pending');
    } else if (r.estado === 'rechazado' || r.estado === 'descartado') {
      show(`<span class="go-on-icon">⚠</span> El servidor descartó el informe del squad: ${esc(textoMotivo(r.motivo))}.`, 'bad');
    } else if (r.estado === 'error') {
      show(`<span class="go-on-icon">⚠</span> ${esc(r.error)}`, 'bad');
    } else {
      box.classList.add('hidden');
    }
  }

  _renderSquadResult(box, payload, d) {
    const total = d.totalMapa ?? 0;
    const tam = Number(d.tamano ?? payload.tamano ?? 2);
    const names = d.miembros ? formatSquadNames(d.miembros, { maxLength: 44, guestLabel: t('ranking.invitado') }) : null;
    const mapaFiltro = payload.mapa === 'rotation' ? 'rotation' : (payload.mapa ?? '');
    box.className = 'go-online sent';
    box.innerHTML = `<div class="go-on-rank">
        <span class="go-on-label">PUESTO SQUAD (${esc(nombreTamano(tam))}) · ${esc(nombreMapa(payload.mapa))}</span>
        <b class="go-on-pos" data-to="${d.posicionMapa ?? 0}">#—</b>
        <span class="go-on-total">de ${num(total)}</span>
      </div>
      ${names?.text ? `<div class="go-on-sub" title="${esc(names.full)}">SQUAD: <b>${esc(names.text)}</b></div>` : ''}
      ${d.posicionGeneral ? `<div class="go-on-sub">GENERAL SQUAD: <b>#${d.posicionGeneral}</b> de ${num(d.totalGeneral)}</div>` : ''}
      ${d.esRecord ? '<div class="go-on-record">★ RÉCORD DE SQUAD ★</div>'
        : (d.mejorAnterior ? `<div class="go-on-sub">Tu mejor marca squad aquí: ${num(d.mejorAnterior)} pts</div>` : '')}
      <button type="button" class="acc-link" data-ranking-squad data-tamano="${tam}" data-modo="${esc(payload.modo)}" data-mapa="${esc(mapaFiltro)}">VER RANKING SQUAD ›</button>`;
    this._animateRank(box.querySelector('.go-on-pos'), d.posicionMapa, total, d.esRecord);
  }

  async _pollSquadConsensus(box, payload) {
    const runId = payload.run_id;
    for (let i = 0; i < 6; i++) {
      await new Promise((res) => setTimeout(res, 2000));
      if (this.menu.current !== 'gameover' || !document.body.contains(box)) return;
      const st = await this.leaderboard.fetchSquadRunStatus(runId);
      if (!st) continue;
      if (st.estado === 'aceptado') {
        this._renderSquadResult(box, payload, st);
        return;
      }
      if (st.estado === 'descartado' || st.estado === 'rechazado') {
        box.className = 'go-online bad';
        box.innerHTML = `<span class="go-on-icon">⚠</span> El servidor descartó el informe del squad: ${esc(textoMotivo(st.motivo))}.`;
        return;
      }
      if (st.estado === 'pendiente_consenso') {
        box.innerHTML = `<span class="go-on-icon blink">⏳</span> ESPERANDO CONFIRMACIÓN DEL SQUAD (${st.reportesRecibidos ?? 1}/${st.reportesNecesarios ?? 2})…`;
      }
    }
    if (this.menu.current !== 'gameover' || !document.body.contains(box)) return;
    const mapaFiltro = payload.mapa === 'rotation' ? 'rotation' : (payload.mapa ?? '');
    box.className = 'go-online pending';
    box.innerHTML = `<span class="go-on-icon">⏳</span> Tu informe fue recibido. El resultado aparecerá en el ranking cuando tus compañeros envíen el suyo.
      <button type="button" class="acc-link" data-ranking-squad data-tamano="${Number(payload.tamano ?? 2)}" data-modo="${esc(payload.modo)}" data-mapa="${esc(mapaFiltro)}">VER RANKING SQUAD ›</button>`;
  }

  /** Cuenta atrás del puesto (de "total" al puesto real) y sello de récord. */
  _animateRank(el, pos, total, record) {
    if (!el || !pos) { if (el) el.textContent = pos ? `#${pos}` : '#—'; return; }
    const from = Math.max(pos, total || pos * 2);
    const t0 = performance.now();
    const dur = 1100;
    const tick = (now) => {
      const u = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - u, 3);
      el.textContent = `#${Math.round(from + (pos - from) * e)}`;
      if (u < 1 && document.body.contains(el)) requestAnimationFrame(tick);
      else {
        el.animate([{ transform: 'scale(1.5)' }, { transform: 'scale(1)' }], { duration: 380, easing: 'cubic-bezier(.2,1.6,.4,1)' });
        if (record) sfx.levelUp?.(); else sfx.uiClick?.();
      }
    };
    requestAnimationFrame(tick);
  }
}
