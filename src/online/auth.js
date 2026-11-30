// =============================================================
//  Cuenta de usuario: registro, inicio/cierre de sesión, recuperar
//  contraseña, modo invitado y borrado de cuenta.
//
//  Estados (account.state):
//   'disabled'  ... sin Supabase configurado (solo offline)
//   'loading'   ... comprobando la sesión guardada
//   'signedOut' ... sin sesión
//   'guest'     ... eligió "Jugar como invitado" (sin ranking)
//   'signedIn'  ... con sesión (user, username)
//   'recovery'  ... volvió desde el enlace de "recuperar contraseña"
//
//  La sesión se guarda en localStorage (supabase-js) y se restaura
//  sin red, así que el nombre se ve aunque no haya internet.
// =============================================================

import { getSupabase, onlineConfigurado, esErrorDeRed, urlDelSitio } from './supabase.js';
import { validarUsername, validarPassword, validarEmail } from './validation.js';

const GUEST_KEY = 'warchips.online.guest';
const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* sin almacenamiento */ } },
};

/** Traduce errores de Supabase Auth a mensajes claros en español. */
export function mensajeDeError(err) {
  if (!err) return 'Ha ocurrido un error inesperado.';
  if (esErrorDeRed(err)) return 'Sin conexión con el servidor. Comprueba tu internet e inténtalo de nuevo.';
  const code = err.code ?? '';
  const msg = String(err.message ?? '');
  const tabla = {
    invalid_credentials: 'Email o contraseña incorrectos.',
    email_not_confirmed: 'Todavía no has confirmado tu email. Abre el enlace que te enviamos al registrarte.',
    user_already_exists: 'Ya existe una cuenta con ese email.',
    email_exists: 'Ya existe una cuenta con ese email.',
    weak_password: 'La contraseña es demasiado débil. Usa al menos 8 caracteres y mezcla letras y números.',
    same_password: 'La nueva contraseña debe ser distinta de la anterior.',
    email_address_invalid: 'El email no es válido.',
    signup_disabled: 'El registro de cuentas está desactivado en este momento.',
    over_email_send_rate_limit: 'Se han enviado demasiados emails. Espera unos minutos antes de volver a intentarlo.',
    over_request_rate_limit: 'Demasiados intentos. Espera unos minutos.',
    session_not_found: 'Tu sesión ha caducado. Vuelve a iniciar sesión.',
    otp_expired: 'El enlace ha caducado. Pide uno nuevo.',
    unexpected_failure: 'No se pudo crear la cuenta. Puede que ese nombre de usuario ya esté en uso.',
  };
  if (tabla[code]) return tabla[code];
  if (/Invalid login credentials/i.test(msg)) return tabla.invalid_credentials;
  if (/already registered/i.test(msg)) return tabla.user_already_exists;
  if (/Email not confirmed/i.test(msg)) return tabla.email_not_confirmed;
  if (/Database error saving new user/i.test(msg)) return tabla.unexpected_failure;
  if (err.status === 429) return tabla.over_request_rate_limit;
  return `Error del servidor: ${msg || 'desconocido'}`;
}

export class Account {
  constructor() {
    this.state = onlineConfigurado ? 'loading' : 'disabled';
    this.user = null;
    this.username = null;
    this.listeners = new Set();
    this.client = null;
  }

  get signedIn() { return this.state === 'signedIn'; }
  get isAnonymous() { return Boolean(this.user?.is_anonymous); }
  get hasSession() { return Boolean(this.user); }
  get enabled() { return this.state !== 'disabled'; }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  _emit() { for (const fn of this.listeners) { try { fn(this); } catch (e) { console.error(e); } } }

  _set(state, user = this.user) {
    this.state = state;
    this.user = user;
    this.username = user && !user.is_anonymous ? (user.user_metadata?.username ?? this.username) : null;
    this._emit();
  }

  /** Restaura la sesión guardada (sin red) y escucha cambios. Nunca lanza. Idempotente. */
  init() {
    this._initPromise ??= this._init();
    return this._initPromise;
  }

  async _init() {
    if (!onlineConfigurado) return this;
    try {
      this.client = await getSupabase();
      if (!this.client) { this._set(ls.get(GUEST_KEY) ? 'guest' : 'signedOut', null); return this; }
      this.client.auth.onAuthStateChange((event, session) => {
        // Sin await dentro del callback (recomendación de supabase-js)
        if (event === 'PASSWORD_RECOVERY') { this._set('recovery', session?.user ?? null); return; }
        if (session?.user) {
          if (session.user.is_anonymous) {
            if (this.state !== 'recovery') this._set('guest', session.user);
            return;
          }
          if (this.state !== 'recovery') this._set('signedIn', session.user);
          if (event === 'SIGNED_IN' || event === 'USER_UPDATED') setTimeout(() => this._loadProfile(), 0);
        } else if (event === 'SIGNED_OUT') {
          this._set(ls.get(GUEST_KEY) ? 'guest' : 'signedOut', null);
        }
      });
      const { data } = await this.client.auth.getSession(); // lee localStorage: funciona sin internet
      if (data?.session?.user) {
        if (data.session.user.is_anonymous) {
          if (this.state === 'loading') this._set('guest', data.session.user);
        } else {
          if (this.state === 'loading') this._set('signedIn', data.session.user);
          this._loadProfile();
        }
      } else if (this.state === 'loading') {
        this._set(ls.get(GUEST_KEY) ? 'guest' : 'signedOut', null);
      }
    } catch (err) {
      console.warn('[online] init cuenta:', err);
      if (this.state === 'loading') this._set(ls.get(GUEST_KEY) ? 'guest' : 'signedOut', null);
    }
    return this;
  }

  /** Nombre definitivo desde la tabla profiles (si hay red). */
  async _loadProfile() {
    if (!this.client || !this.user || this.user.is_anonymous) return;
    try {
      const { data, error } = await this.client.from('profiles').select('username').eq('id', this.user.id).maybeSingle();
      if (!error && data?.username && data.username !== this.username) {
        this.username = data.username;
        this._emit();
      }
    } catch { /* sin red: se queda el nombre de la sesión guardada */ }
  }

  async _requireClient() {
    this.client ??= await getSupabase();
    if (!this.client) throw Object.assign(new Error('offline'), { name: 'AbortError' });
    return this.client;
  }

  /**
   * Registro. Devuelve { ok, error?, needsConfirmation? }.
   * Comprueba antes que el nombre esté libre (el trigger del servidor
   * lo vuelve a comprobar y es quien tiene la última palabra).
   */
  async signUp({ email, password, username, privacidad }) {
    const e = validarEmail(email) ?? validarUsername(username) ?? validarPassword(password);
    if (e) return { ok: false, error: e };
    if (!privacidad) return { ok: false, error: 'Debes aceptar la política de privacidad para crear una cuenta.' };
    try {
      const sb = await this._requireClient();
      const name = username.trim();
      const { data: libre, error: eName } = await sb.rpc('username_disponible', { p_username: name });
      if (eName) return { ok: false, error: mensajeDeError(eName) };
      if (!libre) return { ok: false, error: 'Ese nombre de usuario ya está en uso o no está permitido. Elige otro.' };

      const { data, error } = await sb.auth.signUp({
        email: email.trim(),
        password,
        options: { data: { username: name }, emailRedirectTo: urlDelSitio() },
      });
      if (error) return { ok: false, error: mensajeDeError(error) };
      // Con confirmación por email activada, Supabase no revela si el email ya existía:
      // devuelve un usuario sin identidades.
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        return { ok: false, error: 'Ya existe una cuenta con ese email.' };
      }
      ls.del(GUEST_KEY);
      return { ok: true, needsConfirmation: !data.session };
    } catch (err) {
      return { ok: false, error: mensajeDeError(err) };
    }
  }

  async signIn({ email, password }) {
    const e = validarEmail(email) ?? (password ? null : 'Escribe tu contraseña.');
    if (e) return { ok: false, error: e };
    try {
      const sb = await this._requireClient();
      const { data, error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
      if (error) return { ok: false, error: mensajeDeError(error) };
      ls.del(GUEST_KEY);
      this._set('signedIn', data.user);
      this._loadProfile();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: mensajeDeError(err) };
    }
  }

  /** Cierra sesión en este navegador (funciona también sin internet). */
  async signOut() {
    try {
      const sb = await this._requireClient();
      await sb.auth.signOut({ scope: 'local' });
    } catch (err) {
      console.warn('[online] signOut:', err);
    }
    this._set('signedOut', null);
  }

  async resetPassword(email) {
    const e = validarEmail(email);
    if (e) return { ok: false, error: e };
    try {
      const sb = await this._requireClient();
      const { error } = await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: urlDelSitio() });
      if (error) return { ok: false, error: mensajeDeError(error) };
      return { ok: true };
    } catch (err) {
      return { ok: false, error: mensajeDeError(err) };
    }
  }

  /** Nueva contraseña tras abrir el enlace de recuperación. */
  async updatePassword(password) {
    const e = validarPassword(password);
    if (e) return { ok: false, error: e };
    try {
      const sb = await this._requireClient();
      const { data, error } = await sb.auth.updateUser({ password });
      if (error) return { ok: false, error: mensajeDeError(error) };
      this._set('signedIn', data.user);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: mensajeDeError(err) };
    }
  }

  playAsGuest() {
    ls.set(GUEST_KEY, '1');
    if (!this.signedIn) {
      if (this.state !== 'guest') this._set(this.enabled ? 'guest' : 'disabled', this.user);
      if (this.enabled && !this.user) this.ensureAnonSession().catch(() => {});
    }
  }

  /**
   * Garantiza una sesión válida (cuenta normal o anónima via signInAnonymously)
   * para poder enviar informes de partidas cooperativas (SQUAD).
   */
  async ensureAnonSession() {
    if (!onlineConfigurado) return { ok: false, offline: true };
    if (this.state === 'loading') await this.init();
    if (this.user) return { ok: true, user: this.user, isAnonymous: this.isAnonymous };
    if (this._anonPromise) return this._anonPromise;
    this._anonPromise = (async () => {
      try {
        const sb = await this._requireClient();
        const { data, error } = await sb.auth.signInAnonymously();
        if (error) return { ok: false, error: mensajeDeError(error), offline: esErrorDeRed(error) };
        if (data?.user) {
          ls.set(GUEST_KEY, '1');
          this._set('guest', data.user);
          return { ok: true, user: data.user, isAnonymous: true };
        }
        return { ok: false, error: 'No se pudo iniciar la sesión de invitado.' };
      } catch (err) {
        return { ok: false, error: mensajeDeError(err), offline: esErrorDeRed(err) };
      } finally {
        this._anonPromise = null;
      }
    })();
    return this._anonPromise;
  }

  /** Elimina la cuenta y todos sus datos en el servidor (Edge Function eliminar-cuenta). */
  async deleteAccount() {
    try {
      const sb = await this._requireClient();
      const { error } = await sb.functions.invoke('eliminar-cuenta', { body: { confirmar: 'ELIMINAR' } });
      if (error) {
        const status = error.context?.status;
        if (status === 401) return { ok: false, error: 'Tu sesión ha caducado. Vuelve a iniciar sesión y repite el borrado.' };
        return { ok: false, error: mensajeDeError(error) };
      }
      await sb.auth.signOut({ scope: 'local' }).catch(() => {});
      this._set('signedOut', null);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: mensajeDeError(err) };
    }
  }
}
