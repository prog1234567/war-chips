// =============================================================
//  Input: teclado, ratón (botones y rueda) y Pointer Lock.
// =============================================================

export class Input {
  /** @param {HTMLElement} element elemento sobre el que se bloquea el puntero (el canvas) */
  constructor(element) {
    this.element = element;
    this.keys = new Set();      // teclas mantenidas (KeyboardEvent.code)
    this.pressed = new Set();   // teclas pulsadas ESTE frame (se vacía en endFrame)
    this.mouseDown = false;     // botón izquierdo mantenido
    this.rightDown = false;     // botón derecho mantenido (apuntar)
    this.mouseDX = 0;           // movimiento acumulado del ratón desde el último frame
    this.mouseDY = 0;
    this.wheel = 0;             // rueda acumulada este frame (+ abajo, - arriba)
    this.locked = false;
    this.onLockChange = null;   // callback(locked: boolean)

    document.addEventListener('keydown', (e) => {
      if (!e.repeat) this.pressed.add(e.code);
      this.keys.add(e.code);
      // Evita scroll / atajos del navegador mientras jugamos
      if (this.locked && (e.code === 'Space' || e.code.startsWith('Digit'))) e.preventDefault();
      // Ctrl se usa para agacharse: bloquea atajos como Ctrl+D o Ctrl+S
      // (Ctrl+W no se puede bloquear en la mayoría de navegadores)
      if (this.locked && e.ctrlKey) e.preventDefault();
    });
    document.addEventListener('keyup', (e) => this.keys.delete(e.code));

    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      // Algunos navegadores mandan picos enormes al bloquear: los recortamos
      this.mouseDX += clamp(e.movementX, -300, 300);
      this.mouseDY += clamp(e.movementY, -300, 300);
    });
    document.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) this.mouseDown = true;
      if (e.button === 2) this.rightDown = true;
    });
    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
      if (e.button === 2) this.rightDown = false;
    });
    document.addEventListener('wheel', (e) => {
      if (this.locked) this.wheel += Math.sign(e.deltaY);
    }, { passive: true });
    document.addEventListener('contextmenu', (e) => e.preventDefault());

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.element;
      if (!this.locked) this.resetState();
      this.onLockChange?.(this.locked);
    });

    // Si la ventana pierde el foco, soltamos todas las teclas
    window.addEventListener('blur', () => this.resetState());
  }

  isDown(code) {
    return this.keys.has(code);
  }

  /** true solo en el frame en que se pulsó la tecla (y la "consume"). */
  consumePress(code) {
    if (!this.pressed.has(code)) return false;
    this.pressed.delete(code);
    return true;
  }

  /** Devuelve el movimiento del ratón acumulado y lo pone a cero. */
  consumeMouseDelta() {
    const d = { x: this.mouseDX, y: this.mouseDY };
    this.mouseDX = 0;
    this.mouseDY = 0;
    return d;
  }

  consumeWheel() {
    const w = this.wheel;
    this.wheel = 0;
    return w;
  }

  /** Llamar al final de cada frame. */
  endFrame() {
    this.pressed.clear();
    this.wheel = 0;
  }

  requestLock() {
    const p = this.element.requestPointerLock();
    // En navegadores modernos devuelve una promesa que puede fallar si se pide demasiado pronto
    if (p && p.catch) p.catch(() => {});
  }

  exitLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  resetState() {
    this.keys.clear();
    this.pressed.clear();
    this.mouseDown = false;
    this.rightDown = false;
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;
  }
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}
