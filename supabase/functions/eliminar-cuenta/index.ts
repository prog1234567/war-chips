// =============================================================
//  Edge Function: eliminar-cuenta
//  Borra la cuenta del usuario que llama y, en cascada (ON DELETE
//  CASCADE en schema.sql), su perfil, sus puntuaciones y su registro
//  de envíos. Borrar un usuario de auth requiere la clave service_role,
//  por eso no puede hacerse desde el cliente.
//
//  Desplegar:  supabase functions deploy eliminar-cuenta
// =============================================================

import { createClient } from 'npm:@supabase/supabase-js@2';
import { CORS, json, bearer } from '../_shared/http.ts';

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'METODO_NO_PERMITIDO' }, 405);

  const token = bearer(req);
  if (!token) return json({ error: 'NO_AUTENTICADO' }, 401);
  const { data: auth, error: eAuth } = await admin.auth.getUser(token);
  if (eAuth || !auth?.user) return json({ error: 'NO_AUTENTICADO' }, 401);

  // Confirmación explícita para evitar borrados accidentales
  let body: { confirmar?: string } = {};
  try { body = await req.json(); } catch { /* sin cuerpo */ }
  if (body.confirmar !== 'ELIMINAR') return json({ error: 'FALTA_CONFIRMACION' }, 400);

  const { error } = await admin.auth.admin.deleteUser(auth.user.id);
  if (error) { console.error('deleteUser', error); return json({ error: 'ERROR_SERVIDOR' }, 500); }
  return json({ ok: true });
});
