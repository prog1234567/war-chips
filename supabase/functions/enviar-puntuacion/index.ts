// =============================================================
//  Edge Function: enviar-puntuacion
//  ÚNICA vía para guardar puntuaciones (el cliente no tiene permiso
//  de escritura en public.scores; ver supabase/schema.sql).
//
//  1. Verifica el token del usuario (Authorization: Bearer <jwt>).
//  2. Límite de envíos por usuario y minuto (tabla score_envios).
//  3. Valida que el resultado sea plausible (_shared/validar.ts).
//  4. Inserta con la clave service_role (solo existe en el servidor).
//  5. Devuelve la posición en el ranking y si es récord personal.
//
//  Desplegar:  supabase functions deploy enviar-puntuacion
// =============================================================

import { createClient } from 'npm:@supabase/supabase-js@2';
import { validarResultado, LIMITES } from '../_shared/validar.ts';
import { CORS, json, bearer } from '../_shared/http.ts';

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, // la inyecta Supabase; nunca sale del servidor
  { auth: { persistSession: false, autoRefreshToken: false } },
);

type Posicion = { posicion: number; total: number } | null;

async function posicion(userId: string, modo: string, mapa: string | null): Promise<Posicion> {
  const { data, error } = await admin.rpc('posicion_usuario', {
    p_user: userId, p_modo: modo, p_mapa: mapa, p_periodo: 'global',
  });
  if (error) { console.error('posicion_usuario', error); return null; }
  const fila = Array.isArray(data) ? data[0] : data;
  return fila ? { posicion: Number(fila.posicion), total: Number(fila.total) } : null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'METODO_NO_PERMITIDO' }, 405);

  // --- 1. Usuario autenticado (la clave anon sola no basta) ---
  const token = bearer(req);
  if (!token) return json({ error: 'NO_AUTENTICADO' }, 401);
  const { data: auth, error: eAuth } = await admin.auth.getUser(token);
  if (eAuth || !auth?.user) return json({ error: 'NO_AUTENTICADO' }, 401);
  const userId = auth.user.id;

  const registrar = (aceptado: boolean, motivo: string | null) =>
    admin.from('score_envios').insert({ user_id: userId, aceptado, motivo });

  // --- 2. Límite de envíos por minuto (cuenta también los rechazados) ---
  const haceUnMinuto = new Date(Date.now() - 60_000).toISOString();
  const { count, error: eCount } = await admin.from('score_envios')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId).gte('creado_en', haceUnMinuto);
  if (eCount) { console.error('score_envios', eCount); return json({ error: 'ERROR_SERVIDOR' }, 500); }
  if ((count ?? 0) >= LIMITES.enviosPorMinuto) {
    await registrar(false, 'LIMITE_DE_ENVIOS');
    return json({ error: 'DEMASIADOS_ENVIOS', reintentarEnS: 60 }, 429);
  }

  // --- 3. Plausibilidad ---
  let body: unknown;
  try { body = await req.json(); } catch {
    await registrar(false, 'JSON_INVALIDO');
    return json({ error: 'RESULTADO_RECHAZADO', motivo: 'JSON_INVALIDO' }, 400);
  }
  const v = validarResultado(body);
  if (!v.ok) {
    await registrar(false, v.motivo);
    return json({ error: 'RESULTADO_RECHAZADO', motivo: v.motivo }, 422);
  }
  const d = v.datos;

  // Mejor puntuación anterior en este modo y mapa (sin contar esta misma partida)
  const { data: previa } = await admin.from('scores').select('puntuacion')
    .eq('user_id', userId).eq('modo', d.modo).eq('mapa', d.mapa).neq('run_id', d.run_id)
    .order('puntuacion', { ascending: false }).limit(1).maybeSingle();

  // --- 4. Insertar (run_id único: reenviar la misma partida no la duplica) ---
  const { error: eIns } = await admin.from('scores').insert({
    user_id: userId, run_id: d.run_id, modo: d.modo, mapa: d.mapa,
    oleada: d.oleada, kills: d.kills, puntuacion: d.puntuacion, mejor_combo: d.mejor_combo,
    fichas: d.fichas, duracion_s: d.duracion_s, version_cliente: d.version,
  });
  let duplicado = false;
  if (eIns) {
    if (eIns.code !== '23505') { console.error('insert scores', eIns); return json({ error: 'ERROR_SERVIDOR' }, 500); }
    duplicado = true;
  } else {
    await registrar(true, null);
  }

  // --- 5. Posición resultante ---
  const [enMapa, general] = await Promise.all([posicion(userId, d.modo, d.mapa), posicion(userId, d.modo, null)]);
  return json({
    ok: true,
    duplicado,
    recordPersonal: !previa || d.puntuacion > Number(previa.puntuacion),
    mejorAnterior: previa ? Number(previa.puntuacion) : null,
    posicionMapa: enMapa?.posicion ?? null, totalMapa: enMapa?.total ?? null,
    posicionGeneral: general?.posicion ?? null, totalGeneral: general?.total ?? null,
  });
});
