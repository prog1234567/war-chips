# Ranking online (Supabase)

El juego funciona sin esto (modo sin conexión). Para activar cuentas y ranking:

| Archivo | Qué es |
|---|---|
| `schema.sql` | Esquema completo e idempotente (solitario + SQUAD). No borra datos existentes (`profiles`, `scores`, `squad_scores`). |
| `migrations/` | Migraciones incrementales no destructivas para futuros cambios de esquema (sin `DROP TABLE` ni `TRUNCATE`). |
| `functions/enviar-puntuacion/` | Edge Function: única vía para guardar puntuaciones en solitario (valida y limita). |
| `functions/enviar-puntuacion-squad/` | Edge Function: única vía para guardar puntuaciones SQUAD (quórum, tolerancias y auditoría). |
| `functions/eliminar-cuenta/` | Edge Function: borra la cuenta y sus datos. |
| `functions/_shared/validar.ts` | Reglas anti-trampas para solitario y SQUAD (`LIMITES`, `LIMITES_SQUAD`, `TOLERANCIA_SQUAD`). |
| `functions/_shared/reglas.ts` | **Generado** desde el juego (`npm run ranking:reglas`). |

## Puesta en marcha

1. Crea un proyecto en <https://supabase.com/dashboard>.
2. **SQL Editor › New query**: pega `supabase/schema.sql` completo y pulsa **Run**.
3. **Authentication › Sign In / Providers › Email**: activado, con **Confirm email** activado
   y **Minimum password length = 8**.
   - **Authentication › Sign In / Providers › Anonymous Sign-Ins**: activado (para que los invitados obtengan token válido en partidas SQUAD).
4. **Authentication › URL Configuration**:
   - Site URL: `https://prog1234567.github.io/war-chips/`
   - Redirect URLs: la misma, más `http://localhost:5173/war-chips/` y `http://localhost:4173/war-chips/`
5. Despliega las funciones (desde la raíz del repo):
   ```bash
   npx supabase login
   npx supabase init            # solo si no existe supabase/config.toml (no toca functions/)
   npx supabase link --project-ref TU_PROJECT_REF
   npx supabase functions deploy enviar-puntuacion --use-api
   npx supabase functions deploy enviar-puntuacion-squad --use-api
   npx supabase functions deploy eliminar-cuenta --use-api
   ```
   Deja activada la verificación de JWT (es la opción por defecto). `SUPABASE_URL` y
   `SUPABASE_SERVICE_ROLE_KEY` las inyecta Supabase en las funciones: no hay que configurarlas.
6. **Project Settings › API**: copia la URL y la clave **anon** (o *publishable*) a un `.env`
   (ver `.env.example`). **Nunca** la `service_role` / *secret*.
7. Para la web publicada: GitHub › Settings › Secrets and variables › Actions › **Variables**:
   `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`.

Si cambias mapas, modos, `CONFIG.waves` o la fórmula de puntuación:
`npm run ranking:reglas` y vuelve a desplegar `enviar-puntuacion` y `enviar-puntuacion-squad`.

## Migraciones futuras

Para futuros cambios de esquema, crea un archivo nuevo con marca de tiempo dentro de `supabase/migrations/` (por ejemplo `supabase/migrations/YYYYMMDDHHMMSS_descripcion.sql`) usando únicamente operaciones aditivas/no destructivas (`CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`), sin `DROP TABLE`, `TRUNCATE` ni borrado de filas en `profiles`, `scores` o `squad_scores`. Se puede aplicar con `npx supabase db push` o pegándolo en el **SQL Editor**.

## Producción

El email que trae Supabase por defecto solo envía unos pocos correos por hora (pensado para pruebas).
Para jugadores reales configura un SMTP propio en **Authentication › Emails › SMTP Settings**.
