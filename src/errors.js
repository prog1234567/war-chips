// =============================================================
//  Errors: captura global de errores (window.onerror, promesas sin
//  capturar, pérdida del contexto WebGL) con un aviso claro en
//  pantalla en vez de dejar el juego congelado.
// =============================================================

const MAX_LOG = 50;

export class ErrorReporter {
  constructor() {
    this.log = [];           // [{ time, message, stack, source }]
    this.listeners = [];     // (entry) => void   (el test automático se suscribe)
    this.onShow = null;      // () => void        (main.js pausa la partida)
    this.onMenu = null;      // () => void        (volver al menú principal)
    this.visible = false;
    this.fatal = false;
    this._lastKey = '';
    this._lastTime = 0;
    this.buildDOM();

    window.addEventListener('error', (e) => {
      // Errores de carga de recursos (img/script) llegan sin `error`
      this.report(e.error ?? e.message ?? 'Error desconocido', 'window.onerror');
    });
    window.addEventListener('unhandledrejection', (e) => {
      this.report(e.reason ?? 'Promesa rechazada sin motivo', 'promesa');
    });
  }

  buildDOM() {
    const root = (this.root = document.createElement('div'));
    root.className = 'error-overlay hidden';
    root.setAttribute('role', 'alertdialog');
    root.innerHTML = `
      <div class="error-box">
        <div class="error-kicker">FALLO DEL SISTEMA</div>
        <h2 class="error-title">SE HA PRODUCIDO UN ERROR</h2>
        <p class="error-text">El juego ha detectado un problema y se ha pausado para no perder el control.
          Puedes intentar continuar, volver al menú o recargar.</p>
        <pre class="error-detail"></pre>
        <div class="error-actions">
          <button type="button" class="m-btn" data-act="continue">CONTINUAR</button>
          <button type="button" class="m-btn" data-act="menu">MENÚ PRINCIPAL</button>
          <button type="button" class="m-btn" data-act="reload">RECARGAR</button>
        </div>
      </div>`;
    document.body.appendChild(root);
    this.detail = root.querySelector('.error-detail');
    this.title = root.querySelector('.error-title');
    this.text = root.querySelector('.error-text');
    this.btnContinue = root.querySelector('[data-act="continue"]');
    root.addEventListener('click', (e) => {
      const act = e.target.closest('button')?.dataset.act;
      if (!act) return;
      if (act === 'reload') { window.location.reload(); return; }
      this.hide();
      if (act === 'menu') this.onMenu?.();
    });
  }

  /** Registra un error y lo muestra (agrupa repeticiones del mismo error en el mismo segundo). */
  report(err, source = 'juego') {
    const message = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    const stack = err instanceof Error && err.stack ? err.stack : '';
    const now = performance.now();
    const key = `${source}|${message}`;
    if (key === this._lastKey && now - this._lastTime < 1000) return;
    this._lastKey = key;
    this._lastTime = now;

    const entry = { time: new Date().toISOString(), message, stack, source };
    this.log.push(entry);
    if (this.log.length > MAX_LOG) this.log.shift();
    console.error(`[War Chips] ${source}:`, err);
    for (const fn of this.listeners) {
      try { fn(entry); } catch { /* un oyente roto no debe romper el informe */ }
    }
    this.show(entry);
  }

  /** Error irrecuperable (p. ej. pérdida del contexto WebGL): solo se puede recargar. */
  reportFatal(title, text) {
    this.fatal = true;
    this.title.textContent = title;
    this.text.textContent = text;
    this.detail.textContent = '';
    this.btnContinue.classList.add('hidden');
    this.root.querySelector('[data-act="menu"]').classList.add('hidden');
    this.root.classList.remove('hidden');
    this.visible = true;
    this.onShow?.();
  }

  show(entry) {
    if (this.fatal) return;
    const first = entry.stack.split('\n').slice(0, 4).join('\n');
    this.detail.textContent = `${entry.message}\n${first.includes(entry.message) ? first.split('\n').slice(1).join('\n') : first}`;
    this.root.classList.remove('hidden');
    this.visible = true;
    this.onShow?.();
  }

  hide() {
    if (this.fatal) return;
    this.root.classList.add('hidden');
    this.visible = false;
  }
}
