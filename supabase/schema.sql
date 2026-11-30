-- =============================================================
--  WAR CHIPS · Ranking online · Esquema de base de datos
--
--  Cómo usarlo: Panel de Supabase > SQL Editor > New query >
--  pega TODO este archivo > Run. Se puede volver a ejecutar (es idempotente).
--
--  Resumen de seguridad (RLS):
--   · profiles ...... cada usuario solo LEE y EDITA su propio perfil.
--   · scores ........ nadie escribe desde el cliente (ni anon ni authenticated).
--                     Solo la Edge Function "enviar-puntuacion" inserta, con la
--                     clave service_role. Cada usuario puede leer sus filas.
--   · score_envios .. registro interno de envíos (límite por minuto); sin acceso
--                     desde el cliente.
--   · El ranking público se lee con las funciones ranking() y mi_posicion(),
--     que solo exponen nombre de usuario, puntuación, oleada, bajas y fecha.
-- =============================================================


-- -------------------------------------------------------------
-- 1. Validación de nombres de usuario
--    3-16 caracteres: letras, números y guion bajo + filtro básico
--    de palabras ofensivas (mantener en sincronía con
--    src/online/validation.js, que da el aviso inmediato en el cliente).
-- -------------------------------------------------------------
create or replace function public.username_permitido(p_username text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_username is not null
     and p_username ~ '^[A-Za-z0-9_]{3,16}$'
     and not exists (
       select 1
       from unnest(array[
         'puta','puto','mierda','polla','cabron','gilipollas','maricon','zorra','hijoputa',
         'nazi','hitler','fuck','shit','bitch','cunt','nigger','nigga','faggot','retard',
         'admin','moderador','soporte'
       ]) as w(palabra)
       -- normaliza: minúsculas, sin "_" y números típicos de leetspeak (p0ll4 -> polla)
       where translate(lower(replace(p_username, '_', '')), '013457', 'oieast') like '%' || w.palabra || '%'
     );
$$;


-- -------------------------------------------------------------
-- 2. Perfiles (id = auth.users.id)
-- -------------------------------------------------------------
create table if not exists public.profiles (
  id        uuid primary key references auth.users (id) on delete cascade,
  username  text not null,
  creado_en timestamptz not null default now(),
  constraint profiles_username_valido check (public.username_permitido(username))
);
-- Único sin distinguir mayúsculas: "Pepe" y "pepe" son el mismo nombre
create unique index if not exists profiles_username_unico on public.profiles (lower(username));

alter table public.profiles enable row level security;

drop policy if exists "perfil: leer el propio" on public.profiles;
create policy "perfil: leer el propio" on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "perfil: editar el propio" on public.profiles;
create policy "perfil: editar el propio" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Solo se puede cambiar el nombre (no el id ni la fecha). Sin INSERT/DELETE:
-- el perfil lo crea el trigger y se borra en cascada con la cuenta.
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (username) on public.profiles to authenticated;


-- Crea el perfil al registrarse, con el nombre enviado en signUp (options.data.username)
create or replace function public.crear_perfil_nuevo_usuario()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_username text := new.raw_user_meta_data ->> 'username';
begin
  if not public.username_permitido(v_username) then
    raise exception 'USERNAME_INVALIDO' using errcode = '22023';
  end if;
  insert into public.profiles (id, username) values (new.id, v_username);
  return new;
exception
  when unique_violation then
    raise exception 'USERNAME_EN_USO' using errcode = '23505';
end;
$$;

drop trigger if exists al_crear_usuario on auth.users;
create trigger al_crear_usuario
  after insert on auth.users
  for each row execute function public.crear_perfil_nuevo_usuario();

revoke execute on function public.crear_perfil_nuevo_usuario() from public, anon, authenticated;


-- ¿Está libre este nombre? (para avisar en el formulario antes de registrarse)
create or replace function public.username_disponible(p_username text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.username_permitido(p_username)
     and not exists (select 1 from public.profiles p where lower(p.username) = lower(p_username));
$$;


-- -------------------------------------------------------------
-- 3. Puntuaciones
-- -------------------------------------------------------------
create table if not exists public.scores (
  id              bigint generated always as identity primary key,
  user_id         uuid not null references auth.users (id) on delete cascade,
  run_id          uuid not null unique,          -- una partida = una fila (reintentos sin duplicar)
  modo            text not null,
  mapa            text not null,                 -- id del mapa o 'rotation'
  oleada          integer not null check (oleada >= 1),
  kills           integer not null check (kills >= 0),
  puntuacion      bigint  not null check (puntuacion >= 0),
  mejor_combo     integer not null check (mejor_combo >= 0),
  fichas          integer not null default 0 check (fichas >= 0),
  duracion_s      integer not null check (duracion_s > 0),
  version_cliente text,
  creado_en       timestamptz not null default now()
);
create index if not exists scores_modo_mapa_punt on public.scores (modo, mapa, puntuacion desc);
create index if not exists scores_modo_fecha on public.scores (modo, creado_en);
create index if not exists scores_usuario on public.scores (user_id, modo, mapa, puntuacion desc);

alter table public.scores enable row level security;

drop policy if exists "scores: leer las propias" on public.scores;
create policy "scores: leer las propias" on public.scores
  for select to authenticated
  using ((select auth.uid()) = user_id);
-- SIN políticas de insert/update/delete y sin permisos: el cliente no puede escribir.
revoke all on public.scores from anon, authenticated;
grant select on public.scores to authenticated;


-- Registro de envíos (aceptados y rechazados) para el límite por minuto y auditoría
create table if not exists public.score_envios (
  id        bigint generated always as identity primary key,
  user_id   uuid not null references auth.users (id) on delete cascade,
  aceptado  boolean not null,
  motivo    text,
  creado_en timestamptz not null default now()
);
create index if not exists score_envios_usuario on public.score_envios (user_id, creado_en desc);
alter table public.score_envios enable row level security;   -- sin políticas: solo service_role
revoke all on public.score_envios from anon, authenticated;


-- -------------------------------------------------------------
-- 4. Ranking
--    Mejor puntuación de cada jugador por modo (y mapa, o todos si p_mapa
--    es null) en el periodo: 'global' | 'semanal' | 'mensual'.
--    Semana = desde el lunes 00:00 UTC · mes = desde el día 1 00:00 UTC.
--    Empates: gana quien lo consiguió antes.
-- -------------------------------------------------------------

-- Base interna (incluye user_id): NO accesible desde el cliente
create or replace function public._ranking_base(p_modo text, p_mapa text, p_periodo text)
returns table (posicion bigint, user_id uuid, puntuacion bigint, oleada integer, kills integer, creado_en timestamptz, total bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with mejores as (
    select distinct on (s.user_id) s.user_id, s.puntuacion, s.oleada, s.kills, s.creado_en
    from public.scores s
    where s.modo = p_modo
      and (p_mapa is null or s.mapa = p_mapa)
      and s.creado_en >= case p_periodo
            when 'semanal' then date_trunc('week', now() at time zone 'utc') at time zone 'utc'
            when 'mensual' then date_trunc('month', now() at time zone 'utc') at time zone 'utc'
            else '-infinity'::timestamptz
          end
    order by s.user_id, s.puntuacion desc, s.creado_en asc
  )
  select rank() over (order by m.puntuacion desc, m.creado_en asc) as posicion,
         m.user_id, m.puntuacion, m.oleada, m.kills, m.creado_en,
         count(*) over () as total
  from mejores m;
$$;
revoke execute on function public._ranking_base(text, text, text) from public, anon, authenticated;


-- Página del ranking (top 50 + paginación). es_mio marca la fila del que consulta.
create or replace function public.ranking(
  p_modo text,
  p_mapa text default null,
  p_periodo text default 'global',
  p_limite integer default 50,
  p_desde integer default 0
)
returns table (posicion bigint, username text, puntuacion bigint, oleada integer, kills integer, creado_en timestamptz, total bigint, es_mio boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select r.posicion, p.username, r.puntuacion, r.oleada, r.kills, r.creado_en, r.total,
         coalesce(r.user_id = auth.uid(), false) as es_mio
  from public._ranking_base(p_modo, p_mapa, p_periodo) r
  join public.profiles p on p.id = r.user_id
  order by r.posicion
  limit least(greatest(coalesce(p_limite, 50), 1), 100)
  offset greatest(coalesce(p_desde, 0), 0);
$$;


-- "Mi mejor posición" (aunque esté fuera del top). Vacío si no has jugado en ese filtro.
create or replace function public.mi_posicion(p_modo text, p_mapa text default null, p_periodo text default 'global')
returns table (posicion bigint, puntuacion bigint, oleada integer, kills integer, creado_en timestamptz, total bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select r.posicion, r.puntuacion, r.oleada, r.kills, r.creado_en, r.total
  from public._ranking_base(p_modo, p_mapa, p_periodo) r
  where r.user_id = auth.uid();
$$;


-- Posición de un usuario concreto: solo para la Edge Function (service_role)
create or replace function public.posicion_usuario(p_user uuid, p_modo text, p_mapa text default null, p_periodo text default 'global')
returns table (posicion bigint, total bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select r.posicion, r.total
  from public._ranking_base(p_modo, p_mapa, p_periodo) r
  where r.user_id = p_user;
$$;
revoke execute on function public.posicion_usuario(uuid, text, text, text) from public, anon, authenticated;


-- Permisos de las funciones públicas
grant execute on function public.username_permitido(text) to anon, authenticated;
grant execute on function public.username_disponible(text) to anon, authenticated;
grant execute on function public.ranking(text, text, text, integer, integer) to anon, authenticated;
grant execute on function public.mi_posicion(text, text, text) to authenticated;
grant execute on function public._ranking_base(text, text, text) to service_role;
grant execute on function public.posicion_usuario(uuid, text, text, text) to service_role;
