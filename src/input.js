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
    this.clicked = false;       // clic izquierdo pulsado ESTE frame (armas semiautomáticas)
    this.mouseDX = 0;           // movimiento acumulado del ratón desde el último frame
    this.mouseDY = 0;
    this.wheel = 0;             // rueda acumulada este frame (+ abajo, - arriba)
    this.locked = false;
    this.onLockChange = null;   // callback(locked: boolean)
    this.onLockError = null;    // callback() si el navegador rechaza el Pointer Lock

    document.addEventListener('pointerlockerror', () => this.onLockError?.());

    document.addEventListener('keydown', (e) => {
      if (!e.repeat) this.pressed.add(e.code);
      this.keys.add(e.code);
      // Evita scroll / atajos del navegador mientras jugamos
      if (this.locked && (e.code === 'Space' || e.code.startsWith('Digit'))) e.preventDefault();
      // Ctrl se usa para agacharse: bloquea atajos como Ctrl+D o Ctrl+S
      // (Ctrl+W no se puede bloquear en la mayoría de navegadores)
      if (this.locked && e.ctrlKey) e.preventDefault();
      // F3 (panel de rendimiento) y F8 (test automático) no deben abrir la búsqueda del navegador
      if (e.code === 'F3' || e.code === 'F8') e.preventDefault();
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
      if (e.button === 0) { this.mouseDown = true; this.clicked = true; }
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

  /** true solo en el frame del clic izquierdo (y lo consume). */
  consumeClick() {
    const c = this.clicked;
    this.clicked = false;
    return c;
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
    this.clicked = false;
  }

  requestLock() {
    if (document.pointerLockElement === this.element) return;
    let p;
    try {
      p = this.element.requestPointerLock();
    } catch {
      this.onLockError?.();
      return;
    }
    // En navegadores modernos devuelve una promesa que puede fallar si se pide demasiado
    // pronto (p. ej. justo después de pulsar ESC) o sin gesto del usuario.
    if (p && p.catch) p.catch(() => this.onLockError?.());
  }

  exitLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  resetState() {
    this.keys.clear();
    this.pressed.clear();
    this.mouseDown = false;
    this.rightDown = false;
    this.clicked = false;
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;
  }
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}
