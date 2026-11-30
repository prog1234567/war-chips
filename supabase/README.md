# Ranking online (Supabase)

El juego funciona sin esto (modo sin conexión). Para activar cuentas y ranking:

| Archivo | Qué es |
|---|---|
| `schema.sql` | Tablas, RLS y funciones del ranking. Se pega entero en el SQL Editor. |
| `functions/enviar-puntuacion/` | Edge Function: única vía para guardar puntuaciones (valida y limita). |
| `functions/eliminar-cuenta/` | Edge Function: borra la cuenta y sus datos. |
| `functions/_shared/validar.ts` | Reglas anti-trampas (límites ajustables en `LIMITES`). |
| `functions/_shared/reglas.ts` | **Generado** desde el juego (`npm run ranking:reglas`). |

## Puesta en marcha

1. Crea un proyecto en <https://supabase.com/dashboard>.
2. **SQL Editor › New query**: pega `supabase/schema.sql` completo y pulsa **Run**.
3. **Authentication › Sign In / Providers › Email**: activado, con **Confirm email** activado
   y **Minimum password length = 8**.
4. **Authentication › URL Configuration**:
   - Site URL: `https://prog1234567.github.io/war-chips/`
   - Redirect URLs: la misma, más `http://localhost:5173/war-chips/` y `http://localhost:4173/war-chips/`
5. Despliega las funciones (desde la raíz del repo):
   ```bash
   npx supabase login
   npx supabase init            # solo si no existe supabase/config.toml (no toca functions/)
   npx supabase link --project-ref TU_PROJECT_REF
   npx supabase functions deploy enviar-puntuacion --use-api
   npx supabase functions deploy eliminar-cuenta --use-api
   ```
   Deja activada la verificación de JWT (es la opción por defecto). `SUPABASE_URL` y
   `SUPABASE_SERVICE_ROLE_KEY` las inyecta Supabase en las funciones: no hay que configurarlas.
6. **Project Settings › API**: copia la URL y la clave **anon** (o *publishable*) a un `.env`
   (ver `.env.example`). **Nunca** la `service_role` / *secret*.
7. Para la web publicada: GitHub › Settings › Secrets and variables › Actions › **Variables**:
   `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`.

Si cambias mapas, modos, `CONFIG.waves` o la fórmula de puntuación:
`npm run ranking:reglas` y vuelve a desplegar `enviar-puntuacion`.

## Producción

El email que trae Supabase por defecto solo envía unos pocos correos por hora (pensado para pruebas).
Para jugadores reales configura un SMTP propio en **Authentication › Emails › SMTP Settings**.
