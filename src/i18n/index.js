// =============================================================
//  i18n: textos del juego en varios idiomas (sin librerías).
//
//  · t('menu.jugar') / t('menu.nivel', { nivel: 3 }) → texto traducido.
//    Las claves van agrupadas por pantalla en es.json / en.json.
//    Si falta en inglés se usa el español; si falta en los dos se
//    muestra la clave y se avisa por consola (una vez por clave).
//  · En el HTML: data-i18n="menu.jugar" rellena el texto del elemento,
//    y data-i18n-attr="placeholder:clave;title:otra" rellena atributos.
//    applyI18n() los actualiza (se llama sola al cambiar de idioma).
//  · onLangChange(fn) avisa a las pantallas que generan texto desde JS
//    para que se redibujen sin recargar la página.
// =============================================================

// `with { type: 'json' }`: necesario para que Node también pueda cargar este
// módulo (scripts/generar-reglas-ranking.mjs importa config.js, que lo usa).
import es from './es.json' with { type: 'json' };
import en from './en.json' with { type: 'json' };

const HAY_DOM = typeof document !== 'undefined';

const DICCIONARIOS = { es, en };
const IDIOMA_RESPALDO = 'es';
const CLAVE_GUARDADO = 'warchips_lang';

export const IDIOMAS = Object.keys(DICCIONARIOS);

const oyentes = new Set();
const avisadas = new Set();

function leerGuardado() {
  if (!HAY_DOM) return null;
  try { return localStorage.getItem(CLAVE_GUARDADO); } catch { return null; }
}

function guardar(lang) {
  if (!HAY_DOM) return;
  try { localStorage.setItem(CLAVE_GUARDADO, lang); } catch { /* sin almacenamiento: solo dura esta sesión */ }
}

function idiomaInicial() {
  const guardado = leerGuardado();
  if (guardado && DICCIONARIOS[guardado]) return guardado;
  const nav = (typeof navigator !== 'undefined' && navigator.language) || '';
  return nav.toLowerCase().startsWith('es') ? 'es' : 'en';
}

let idioma = idiomaInicial();
if (HAY_DOM) document.documentElement.lang = idioma;

/** Busca 'grupo.clave' dentro de un diccionario; undefined si no es un texto. */
function buscar(dic, clave) {
  let v = dic;
  for (const parte of clave.split('.')) {
    if (v == null || typeof v !== 'object') return undefined;
    v = v[parte];
  }
  return typeof v === 'string' ? v : undefined;
}

/**
 * Texto de `clave` en el idioma actual, con {variables} sustituidas.
 * @param {string} clave  p. ej. 'menu.nivel'
 * @param {Record<string, string|number>} [variables]
 */
export function t(clave, variables) {
  let texto = buscar(DICCIONARIOS[idioma], clave) ?? buscar(DICCIONARIOS[IDIOMA_RESPALDO], clave);
  if (texto === undefined) {
    if (!avisadas.has(clave)) {
      avisadas.add(clave);
      console.warn(`[i18n] Falta la clave "${clave}" en todos los idiomas.`);
    }
    return clave;
  }
  if (variables) {
    texto = texto.replace(/\{(\w+)\}/g, (orig, nombre) =>
      Object.hasOwn(variables, nombre) ? String(variables[nombre]) : orig);
  }
  return texto;
}

export function getLang() {
  return idioma;
}

/** Cambia el idioma, lo guarda, actualiza el HTML y avisa a los oyentes. */
export function setLang(lang) {
  if (!DICCIONARIOS[lang]) {
    console.warn(`[i18n] Idioma no disponible: "${lang}". Disponibles: ${IDIOMAS.join(', ')}`);
    return false;
  }
  guardar(lang);
  if (lang === idioma) return true;
  idioma = lang;
  if (HAY_DOM) {
    document.documentElement.lang = lang;
    applyI18n();
  }
  for (const fn of oyentes) {
    try { fn(lang); } catch (e) { console.error('[i18n] Error en un oyente de onLangChange:', e); }
  }
  return true;
}

/** Suscribe `fn(lang)` a los cambios de idioma. Devuelve una función para darse de baja. */
export function onLangChange(fn) {
  oyentes.add(fn);
  return () => oyentes.delete(fn);
}

/** Rellena los elementos con data-i18n / data-i18n-attr dentro de `raiz`. */
export function applyI18n(raiz = HAY_DOM ? document : null) {
  if (!raiz) return;
  for (const el of raiz.querySelectorAll('[data-i18n]')) {
    el.textContent = t(el.dataset.i18n);
  }
  // Para textos con formato (negritas, enlaces) escritos en el propio diccionario
  for (const el of raiz.querySelectorAll('[data-i18n-html]')) {
    el.innerHTML = t(el.dataset.i18nHtml);
  }
  for (const el of raiz.querySelectorAll('[data-i18n-attr]')) {
    for (const par of el.dataset.i18nAttr.split(';')) {
      const [attr, clave] = par.split(':').map((s) => s.trim());
      if (attr && clave) el.setAttribute(attr, t(clave));
    }
  }
}

// Para probar desde la consola del navegador en desarrollo: __i18n.setLang('en')
if (HAY_DOM && import.meta.env?.DEV) window.__i18n = { t, getLang, setLang, IDIOMAS };

/** Formato de números según el idioma actual (1.234 / 1,234). */
export function formatNumber(n, opciones) {
  return Number(n ?? 0).toLocaleString(idioma === 'es' ? 'es-ES' : 'en-US', opciones);
}

/** Formato de fechas según el idioma actual. */
export function formatDate(fecha, opciones) {
  return new Date(fecha).toLocaleDateString(idioma === 'es' ? 'es-ES' : 'en-GB', opciones);
}

/**
 * Elige la forma singular o plural: t(plural(n, 'cuenta.partidas'), { n }).
 * Usa las claves 'base.uno' y 'base.otros' del diccionario.
 */
export function plural(n, base) {
  return `${base}.${new Intl.PluralRules(idioma).select(Number(n)) === 'one' ? 'uno' : 'otros'}`;
}

/** ¿Existe `clave` (texto o grupo) en el diccionario español? */
export function hasKey(clave) {
  return nodo(clave) !== undefined;
}

function nodo(clave) {
  let v = DICCIONARIOS[IDIOMA_RESPALDO];
  for (const parte of clave.split('.')) {
    if (v == null || typeof v !== 'object') return undefined;
    v = v[parte];
  }
  return v;
}

/**
 * Datos de juego traducibles: convierte en getters los campos de `obj` que
 * tengan texto en el diccionario bajo `prefijo` (p. ej. 'mejoras.lista.regen'
 * → obj.name y obj.desc). Quien lea obj.name obtiene siempre el idioma actual.
 * `alias` permite que otro campo devuelva el mismo texto ({ nombre: 'name' }).
 */
export function traducirCampos(obj, prefijo, alias = {}) {
  const campos = nodo(prefijo);
  if (!obj || !campos || typeof campos !== 'object') return obj;
  const definir = (campo, clave) => Object.defineProperty(obj, campo, {
    get: () => t(`${prefijo}.${clave}`), enumerable: true, configurable: true,
  });
  for (const [campo, v] of Object.entries(campos)) if (typeof v === 'string') definir(campo, campo);
  for (const [campo, origen] of Object.entries(alias)) if (typeof campos[origen] === 'string') definir(campo, origen);
  return obj;
}

/** traducirCampos para cada entrada de un objeto { id: {...} }. */
export function traducirMapa(mapa, prefijo, alias) {
  for (const [id, obj] of Object.entries(mapa)) traducirCampos(obj, `${prefijo}.${id}`, alias);
  return mapa;
}

/** traducirCampos para cada elemento de una lista; `idDe(obj, i)` da su clave. */
export function traducirLista(lista, prefijo, idDe = (o) => o.id, alias) {
  lista.forEach((obj, i) => traducirCampos(obj, `${prefijo}.${idDe(obj, i)}`, alias));
  return lista;
}

/**
 * Copia un objeto conservando sus getters (a diferencia de {...obj}, que los
 * convierte en valores fijos y dejaría el texto en el idioma de ese momento).
 */
export function copiarConGetters(obj, extra = {}) {
  return Object.defineProperties(Object.create(Object.getPrototypeOf(obj)), {
    ...Object.getOwnPropertyDescriptors(obj),
    ...Object.getOwnPropertyDescriptors(extra),
  });
}
