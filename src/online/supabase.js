// =============================================================
//  Conexión con Supabase (ranking online y cuentas).
//
//  - La URL y la clave pública salen de .env (VITE_SUPABASE_URL y
//    VITE_SUPABASE_ANON_KEY). Sin ellas, el juego funciona en modo
//    sin conexión y no se descarga la librería.
//  - La librería se carga bajo demanda (import dinámico) para no
//    retrasar el arranque del juego.
//  - Todas las peticiones tienen tiempo límite: sin internet, fallan
//    rápido y el juego sigue.
// =============================================================

const URL_SUPABASE = (import.meta.env?.VITE_SUPABASE_URL ?? '').trim();
const CLAVE = (import.meta.env?.VITE_SUPABASE_ANON_KEY ?? '').trim();
const TIMEOUT_MS = 10000;

/** ¿Es una clave de servidor? (service_role JWT o sb_secret_...) */
function esClaveDeServicio(key) {
  if (key.startsWith('sb_secret_')) return true;
  try {
    const payload = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return payload?.role === 'service_role';
  } catch {
    return false; // no es un JWT (p. ej. sb_publishable_...)
  }
}

const claveProhibida = Boolean(CLAVE) && esClaveDeServicio(CLAVE);
if (claveProhibida) {
  console.error('[online] VITE_SUPABASE_ANON_KEY contiene una clave de SERVICIO (service_role/secret). ' +
    'Nunca debe estar en el cliente: el modo online queda desactivado. Usa la clave anon/publishable.');
}

/** true si el proyecto tiene Supabase configurado (aunque ahora no haya internet). */
export const onlineConfigurado = Boolean(URL_SUPABASE && CLAVE) && !claveProhibida;

/** fetch con tiempo límite para que una red caída no deje nada colgado. */
function fetchConTimeout(input, init = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  init.signal?.addEventListener('abort', () => ctl.abort());
  return fetch(input, { ...init, signal: ctl.signal }).finally(() => clearTimeout(timer));
}

let clientePromise = null;

/** Cliente de Supabase (o null si no está configurado o la librería no carga). */
export function getSupabase() {
  if (!onlineConfigurado) return Promise.resolve(null);
  clientePromise ??= import('@supabase/supabase-js')
    .then(({ createClient }) => createClient(URL_SUPABASE, CLAVE, {
      auth: {
        persistSession: true,        // la sesión sobrevive entre visitas (localStorage)
        autoRefreshToken: true,
        detectSessionInUrl: true,    // enlaces de confirmación y de recuperar contraseña
        storageKey: 'warchips.auth',
      },
      global: { fetch: fetchConTimeout },
    }))
    .catch((err) => {
      console.warn('[online] no se pudo cargar Supabase:', err);
      clientePromise = null; // se reintenta la próxima vez
      return null;
    });
  return clientePromise;
}

/** ¿El error es de red (sin internet, servidor caído, tiempo agotado)? */
export function esErrorDeRed(err) {
  if (!err) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const name = err.name ?? '';
  const msg = String(err.message ?? err);
  return name === 'AbortError' || name === 'AuthRetryableFetchError' ||
    name === 'FunctionsFetchError' || name === 'FunctionsRelayError' ||
    /Failed to fetch|NetworkError|Load failed|fetch failed|aborted/i.test(msg) ||
    err.status === 0 || err.status === 502 || err.status === 503 || err.status === 504;
}

/** URL a la que vuelven los enlaces de email (confirmación y recuperar contraseña). */
export function urlDelSitio() {
  return `${location.origin}${import.meta.env.BASE_URL ?? '/'}`;
}
