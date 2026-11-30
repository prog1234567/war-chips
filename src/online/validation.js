// =============================================================
//  Validación de formularios de cuenta (aviso inmediato en el cliente).
//  La regla que manda está en el servidor: public.username_permitido()
//  en supabase/schema.sql. Si cambias la lista de palabras, cámbiala
//  en los dos sitios.
// =============================================================

export const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;
export const PASSWORD_MIN = 8;

const PALABRAS_BLOQUEADAS = [
  'puta', 'puto', 'mierda', 'polla', 'cabron', 'gilipollas', 'maricon', 'zorra', 'hijoputa',
  'nazi', 'hitler', 'fuck', 'shit', 'bitch', 'cunt', 'nigger', 'nigga', 'faggot', 'retard',
  'admin', 'moderador', 'soporte',
];

/** Misma normalización que el SQL: minúsculas, sin "_" y leetspeak básico. */
function normalizar(name) {
  const map = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't' };
  return name.toLowerCase().replace(/_/g, '').replace(/[013457]/g, (c) => map[c]);
}

export function contieneOfensivo(name) {
  const n = normalizar(name);
  return PALABRAS_BLOQUEADAS.some((w) => n.includes(w));
}

/** @returns {string|null} mensaje de error o null si es válido */
export function validarUsername(name) {
  const v = (name ?? '').trim();
  if (v.length < 3) return 'El nombre de usuario debe tener al menos 3 caracteres.';
  if (v.length > 16) return 'El nombre de usuario puede tener como máximo 16 caracteres.';
  if (!USERNAME_RE.test(v)) return 'Usa solo letras sin tildes, números y guion bajo (_), sin espacios.';
  if (contieneOfensivo(v)) return 'Ese nombre de usuario no está permitido. Elige otro.';
  return null;
}

export function validarPassword(pw) {
  if (!pw || pw.length < PASSWORD_MIN) return `La contraseña debe tener al menos ${PASSWORD_MIN} caracteres.`;
  if (pw.length > 72) return 'La contraseña puede tener como máximo 72 caracteres.';
  return null;
}

export function validarEmail(email) {
  const v = (email ?? '').trim();
  if (!v) return 'Escribe tu email.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return 'El email no tiene un formato válido.';
  return null;
}
