// =============================================================
//  coopLobby.js: interfaz del modo Cooperativo Online (crear sala,
//  unirse por código, lobby de jugadores, selector de mapa/dificultad
//  para el anfitrión y mensajes de error en español).
// =============================================================

import { MAPS, getMap, mapZone } from './maps.js';
import { initAudio, sfx } from './audio.js';
import { MAX_PLAYERS, normalizeRoomCode } from './net/protocol.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const DIFFICULTY_NAMES = {
  easy: 'FÁCIL',
  normal: 'NORMAL',
  hard: 'DURO',
  extreme: 'EXTREMO',
};

export class CoopLobbyUI {
  /**
   * @param {{
   *   menu: import('./menu.js').Menu,
   *   room: import('./net/room.js').RoomManager,
   *   online: import('./online/ui.js').OnlineUI,
   *   ui: import('./ui.js').UI,
   *   onStartMatch: (startPayload: object) => void,
   *   getDefaultSpawn: (mapId: string) => { x: number, z: number, yaw: number }
   * }} deps
   */
  constructor({ menu, room, online, ui, onStartMatch, getDefaultSpawn }) {
    this.menu = menu;
    this.room = room;
    this.online = online;
    this.ui = ui;
    this.onStartMatch = onStartMatch;
    this.getDefaultSpawn = getDefaultSpawn;
    this.returnTo = 'main';
    this._error = '';

    menu.registerScreen('coop', $('screen-coop'), () => this.render());

    this._fillMapSelect();
    this._bind();

    room.onChange = () => this.render();
    room.onError = (_code, msg) => {
      this._error = msg;
      sfx.denied?.();
      this.render();
      if (menu.current !== 'coop') ui.toast(`⚠ ${msg}`, '#ff6e61');
    };
    room.onGameStart = (payload) => {
      this._error = '';
      this.onStartMatch?.(payload);
    };
    online?.account?.onChange?.(() => {
      if (menu.current === 'coop') this.render();
    });
  }

  open(returnTo = 'main') {
    this.returnTo = returnTo;
    this._error = '';
    this.menu.show('coop');
  }

  _fillMapSelect() {
    const sel = $('coop-map');
    if (!sel || sel.options.length) return;
    const zonas = new Map();
    for (const m of MAPS) {
      const z = mapZone(m);
      if (!zonas.has(z.label)) zonas.set(z.label, []);
      zonas.get(z.label).push(m);
    }
    sel.innerHTML = [...zonas].map(([z, list]) =>
      `<optgroup label="${esc(z)}">${list.map((m) =>
        `<option value="${m.id}">${esc(m.nombre ?? m.id)}</option>`).join('')}</optgroup>`
    ).join('');
  }

  _bind() {
    const click = (id, fn, back = false) => $(id)?.addEventListener('click', (e) => {
      initAudio();
      if (back) sfx.uiBack(); else sfx.uiClick();
      fn(e);
    });

    click('btn-coop', () => this.open('main'));
    click('btn-coop-back', () => this.menu.show(this.returnTo ?? 'main'), true);
    click('btn-coop-account', () => this.online?.openAccount('coop'));

    click('btn-coop-create', async () => {
      this._error = '';
      const btn = $('btn-coop-create');
      if (btn) { btn.disabled = true; btn.textContent = 'CREANDO SALA…'; }
      try {
        await this.room.createRoom({ mapId: $('coop-map')?.value || 'outpost', difficulty: $('coop-diff')?.value || 'normal' });
      } catch {
        // El error ya llega vía room.onError
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'CREAR SALA'; }
      }
    });

    const joinInput = $('coop-join-code');
    joinInput?.addEventListener('input', () => {
      joinInput.value = normalizeRoomCode(joinInput.value);
    });

    $('coop-join-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      initAudio(); sfx.uiClick();
      this._error = '';
      const btn = $('btn-coop-join');
      const code = normalizeRoomCode(joinInput?.value);
      if (btn) { btn.disabled = true; btn.textContent = 'CONECTANDO…'; }
      try {
        await this.room.joinRoom(code);
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'UNIRSE A SALA'; }
      }
    });

    click('btn-coop-copy', async () => {
      const code = this.room.code;
      if (!code) return;
      try {
        await navigator.clipboard?.writeText(code);
        this.ui.toast(`📋 CÓDIGO ${code} COPIADO`, '#7dff6a');
      } catch {
        this.ui.toast(`CÓDIGO DE SALA: ${code}`, '#ffd23a');
      }
    });

    $('coop-map')?.addEventListener('change', (e) => {
      initAudio(); sfx.uiClick();
      this.room.setMap(e.target.value);
    });
    $('coop-diff')?.addEventListener('change', (e) => {
      initAudio(); sfx.uiClick();
      this.room.setDifficulty(e.target.value);
    });
    $('coop-late-join')?.addEventListener('change', (e) => {
      initAudio(); sfx.uiClick();
      this.room.setAllowLateJoin(e.target.checked);
    });

    click('btn-coop-start', () => {
      const spawn = this.getDefaultSpawn?.(this.room.mapId) ?? { x: 0, z: 0, yaw: 0 };
      this.room.startGame(spawn);
    });

    click('btn-coop-leave', () => {
      this._error = '';
      this.room.leaveRoom();
    }, true);

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || this.menu.current !== 'coop') return;
      e.preventDefault();
      initAudio(); sfx.uiBack();
      if (this.room.inRoom) this.room.leaveRoom();
      else this.menu.show(this.returnTo ?? 'main');
    });
  }

  render() {
    const entry = $('coop-entry');
    const lobby = $('coop-lobby');
    const errBox = $('coop-error');
    if (!entry || !lobby) return;

    if (errBox) {
      errBox.textContent = this._error ? `⚠ ${this._error}` : '';
      errBox.classList.toggle('hidden', !this._error);
    }

    const acc = this.online?.account;
    const identEl = $('coop-identity-name');
    if (identEl) {
      identEl.textContent = acc?.signedIn ? `${acc.username} (CUENTA)` : 'Invitado';
    }
    const accBtn = $('btn-coop-account');
    if (accBtn) {
      accBtn.classList.toggle('hidden', !this.online?.enabled);
      accBtn.textContent = acc?.signedIn ? 'CUENTA' : 'INICIAR SESIÓN';
    }

    const inLobby = this.room.status === 'lobby';
    const busy = this.room.status === 'creating' || this.room.status === 'joining';
    entry.classList.toggle('hidden', inLobby);
    lobby.classList.toggle('hidden', !inLobby);

    const statusLine = $('coop-status-line');
    if (statusLine) {
      statusLine.textContent = this.room.status === 'creating'
        ? 'Creando sala cooperativa…'
        : this.room.status === 'joining'
          ? 'Conectando por WebRTC con el anfitrión…'
          : '';
      statusLine.classList.toggle('hidden', !busy);
    }

    if (!inLobby) return;

    $('coop-code-val').textContent = this.room.code ?? '-----';
    const sigBadge = $('coop-signal-badge');
    if (sigBadge) {
      sigBadge.textContent = this.room.transport.signalingMode === 'broadcast-channel'
        ? 'MODO LOCAL (MISMO NAVEGADOR)'
        : 'SALA ONLINE P2P';
    }

    // Jugadores
    const players = this.room.players;
    const countEl = $('coop-player-count');
    if (countEl) countEl.textContent = `ESCUADRÓN (${players.length}/${MAX_PLAYERS})`;

    const listEl = $('coop-player-list');
    if (listEl) {
      const rows = [];
      for (let i = 0; i < MAX_PLAYERS; i++) {
        const p = players[i];
        if (!p) {
          rows.push('<div class="coop-slot empty"><span>— ESPERANDO ALIADO —</span></div>');
          continue;
        }
        const isMe = p.id === this.room.localId;
        const pingTxt = p.isHost ? 'HOST' : (p.pingMs != null ? `${p.pingMs} ms` : '…');
        rows.push(`<div class="coop-slot ${isMe ? 'mine' : ''}">
          <span class="coop-dot" style="background:${esc(p.color)};box-shadow:0 0 8px ${esc(p.color)}"></span>
          <span class="coop-pname">${esc(p.name)}</span>
          <span class="coop-badges">
            ${p.isHost ? '<small class="coop-tag host">ANFITRIÓN</small>' : ''}
            ${isMe ? '<small class="coop-tag you">TÚ</small>' : ''}
          </span>
          <span class="coop-state">${p.connected ? 'CONECTADO' : 'CONECTANDO'}</span>
          <span class="coop-ping">${esc(pingTxt)}</span>
        </div>`);
      }
      listEl.innerHTML = rows.join('');
    }

    // Controles de mapa y dificultad (solo anfitrión)
    const host = this.room.isHost;
    $('coop-host-settings')?.classList.toggle('hidden', !host);
    $('coop-client-settings')?.classList.toggle('hidden', host);
    $('btn-coop-start')?.classList.toggle('hidden', !host);

    const mapObj = getMap(this.room.mapId);
    const mapName = mapObj?.nombre ?? this.room.mapId;
    const diffName = DIFFICULTY_NAMES[this.room.difficulty] ?? this.room.difficulty;

    if (host) {
      const mapSel = $('coop-map');
      const diffSel = $('coop-diff');
      const lateChk = $('coop-late-join');
      if (mapSel) mapSel.value = this.room.mapId;
      if (diffSel) diffSel.value = this.room.difficulty;
      if (lateChk) lateChk.checked = this.room.allowLateJoin !== false;
    } else {
      const roMap = $('coop-ro-map');
      const roDiff = $('coop-ro-diff');
      const roLate = $('coop-ro-late');
      if (roMap) roMap.textContent = mapName;
      if (roDiff) roDiff.textContent = diffName;
      if (roLate) roLate.textContent = this.room.allowLateJoin !== false ? 'PERMITIDA' : 'BLOQUEADA';
    }
  }
}
