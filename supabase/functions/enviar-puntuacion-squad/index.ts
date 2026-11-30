// =============================================================
//  Edge Function: enviar-puntuacion-squad
//  ÚNICA vía para guardar puntuaciones de partidas SQUAD (2-4 jugadores).
//
//  1. Verifica el JWT del usuario (cuenta normal o sesión anónima de invitado).
//  2. Aplica límite de envíos por usuario y minuto.
//  3. Valida plausibilidad adaptada al tamaño del squad y presencia (>=2 jugadores).
//  4. Delega en procesar_reporte_squad() (atómico con bloqueo por run_id):
//     - Impide duplicar user_id en un mismo run_id / squad.
//     - Alcanza consenso con mitad + 1 informes coincidentes (con tolerancia).
//     - Si hay discrepancia irreconciliable, descarta y registra en auditoría.
//  5. Devuelve si quedó pendiente de compañeros o aceptado (posición y récord).
//
//  Desplegar:  npx supabase functions deploy enviar-puntuacion-squad --use-api
// =============================================================

import { createClient } from 'npm:@supabase/supabase-js@2';
import { validarResultadoSquad, LIMITES_SQUAD, TOLERANCIA_SQUAD } from '../_shared/validar.ts';
import { CORS, json, bearer } from '../_shared/http.ts';

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'METODO_NO_PERMITIDO' }, 405);

  // --- 1. Usuario autenticado (cuenta o invitado anónimo con signInAnonymously) ---
  const token = bearer(req);
  if (!token) return json({ error: 'NO_AUTENTICADO' }, 401);
  const { data: auth, error: eAuth } = await admin.auth.getUser(token);
  if (eAuth || !auth?.user) return json({ error: 'NO_AUTENTICADO' }, 401);

  const user = auth.user;
  const userId = user.id;
  const esInvitado = Boolean(user.is_anonymous);

  // Registra intentos rechazados/rate-limit en score_envios para contabilizar envíos por minuto
  const registrarEnvio = (aceptado: boolean, motivo: string | null) =>
    admin.from('score_envios').insert({ user_id: userId, aceptado, motivo });

  // --- 2. Límite de envíos por usuario y minuto ---
  const haceUnMinuto = new Date(Date.now() - 60_000).toISOString();
  const [{ count: cSolo, error: e1 }, { count: cSquad, error: e2 }] = await Promise.all([
    admin.from('score_envios')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId).gte('creado_en', haceUnMinuto),
    admin.from('squad_score_reportes')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId).gte('creado_en', haceUnMinuto),
  ]);
  if (e1 || e2) {
    console.error('rate_limit squad', e1 ?? e2);
    return json({ error: 'ERROR_SERVIDOR' }, 500);
  }
  if ((cSolo ?? 0) + (cSquad ?? 0) >= LIMITES_SQUAD.enviosPorMinuto) {
    await registrarEnvio(false, 'SQUAD_LIMITE_DE_ENVIOS');
    return json({ error: 'DEMASIADOS_ENVIOS', motivo: 'DEMASIADOS_ENVIOS', reintentarEnS: 60 }, 429);
  }

  // --- 3. Validación de plausibilidad y presencia mínima de jugadores ---
  let body: unknown;
  try { body = await req.json(); } catch {
    await registrarEnvio(false, 'SQUAD_JSON_INVALIDO');
    return json({ error: 'RESULTADO_RECHAZADO', motivo: 'JSON_INVALIDO' }, 400);
  }

  const v = validarResultadoSquad(body);
  if (!v.ok) {
    await registrarEnvio(false, `SQUAD_${v.motivo}`);
    if (body && typeof body === 'object' && 'run_id' in body && typeof (body as Record<string, unknown>).run_id === 'string') {
      const rid = String((body as Record<string, unknown>).run_id);
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rid)) {
        await admin.from('squad_score_auditoria').insert({
          run_id: rid.toLowerCase(),
          motivo: v.motivo,
          bloquea_run: false,
          detalles: { user_id: userId, detalle: v.detalle ?? null },
        });
      }
    }
    return json({ error: 'RESULTADO_RECHAZADO', motivo: v.motivo, detalle: v.detalle }, 422);
  }
  const d = v.datos;

  // --- 4. Nombre mostrado resuelto en el servidor (nunca desde el cliente) ---
  let nombreMostrado = 'Invitado';
  if (!esInvitado) {
    const { data: perfil, error: eProf } = await admin
      .from('profiles')
      .select('username')
      .eq('id', userId)
      .maybeSingle();
    if (eProf) {
      console.error('profiles squad', eProf);
      return json({ error: 'ERROR_SERVIDOR' }, 500);
    }
    if (!perfil?.username) {
      await registrarEnvio(false, 'SQUAD_PERFIL_NO_ENCONTRADO');
      return json({ error: 'RESULTADO_RECHAZADO', motivo: 'PERFIL_NO_ENCONTRADO' }, 422);
    }
    nombreMostrado = perfil.username;
  }

  // --- 5. Procesamiento atómico de consenso y deduplicación ---
  const { data: res, error: eProc } = await admin.rpc('procesar_reporte_squad', {
    p_run_id: d.run_id,
    p_user_id: userId,
    p_es_invitado: esInvitado,
    p_nombre_mostrado: nombreMostrado,
    p_tamano: d.tamano,
    p_modo: d.modo,
    p_mapa: d.mapa,
    p_oleada: d.oleada,
    p_kills: d.kills,
    p_puntuacion: d.puntuacion,
    p_mejor_combo: d.mejor_combo,
    p_fichas: d.fichas,
    p_duracion_s: d.duracion_s,
    p_version: d.version,
    p_tol_puntuacion: TOLERANCIA_SQUAD.puntuacion,
    p_tol_oleada: TOLERANCIA_SQUAD.oleada,
    p_tol_kills: TOLERANCIA_SQUAD.kills,
    p_tol_duracion_s: TOLERANCIA_SQUAD.duracion_s,
  });

  if (eProc || !res) {
    console.error('procesar_reporte_squad', eProc);
    return json({ error: 'ERROR_SERVIDOR' }, 500);
  }

  const r = res as Record<string, unknown>;
  if (r.estado === 'rechazado' || r.estado === 'descartado') {
    return json({ error: 'RESULTADO_RECHAZADO', motivo: String(r.motivo ?? 'DISCREPANCIA_SQUAD'), ...r }, 422);
  }
  if (r.estado === 'pendiente_consenso') {
    return json({ ok: true, ...r }, 202);
  }
  return json({ ok: true, ...r }, 200);
});
