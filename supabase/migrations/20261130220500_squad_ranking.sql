-- =============================================================
--  Migración: Ranking SQUAD (cooperativo multijugador)
--  Regla de migraciones: cambios aditivos y no destructivos.
--  NUNCA usar DROP TABLE, TRUNCATE ni DELETE sobre datos existentes
--  (profiles, scores, squad_scores).
-- =============================================================

-- Permite usuarios anónimos (signInAnonymously) sin crear fila en profiles
create or replace function public.crear_perfil_nuevo_usuario()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_username text := new.raw_user_meta_data ->> 'username';
begin
  if coalesce(new.is_anonymous, false) then
    return new;
  end if;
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


-- Tabla pública de resultados SQUAD (lectura pública, escritura solo service_role)
create table if not exists public.squad_scores (
  id              bigint generated always as identity primary key,
  run_id          uuid not null unique,
  modo            text not null,
  mapa            text not null,
  tamano          smallint not null check (tamano between 2 and 4),
  puntuacion      bigint  not null check (puntuacion >= 0),
  oleada          integer not null check (oleada >= 1),
  kills           integer not null check (kills >= 0),
  mejor_combo     integer not null check (mejor_combo >= 0),
  fichas          integer not null default 0 check (fichas >= 0),
  duracion_s      integer not null check (duracion_s > 0),
  miembros        jsonb   not null,
  miembros_ids    uuid[]  not null default '{}',
  version_cliente text,
  creado_en       timestamptz not null default now(),
  constraint squad_scores_miembros_valido check (
    jsonb_typeof(miembros) = 'array'
    and jsonb_array_length(miembros) = tamano
  )
);

create index if not exists squad_scores_ranking_idx
  on public.squad_scores (modo, tamano, mapa, puntuacion desc, creado_en asc);
create index if not exists squad_scores_fecha_idx
  on public.squad_scores (modo, tamano, creado_en desc);
create index if not exists squad_scores_miembros_gin
  on public.squad_scores using gin (miembros_ids);

alter table public.squad_scores enable row level security;

drop policy if exists "squad_scores: lectura publica" on public.squad_scores;
create policy "squad_scores: lectura publica" on public.squad_scores
  for select to anon, authenticated
  using (true);

revoke all on public.squad_scores from anon, authenticated;
grant select on public.squad_scores to anon, authenticated;


-- Informes individuales pendientes de consenso y límite por minuto (solo service_role)
create table if not exists public.squad_score_reportes (
  id              bigint generated always as identity primary key,
  run_id          uuid not null,
  user_id         uuid not null references auth.users (id) on delete cascade,
  es_invitado     boolean not null,
  nombre_mostrado text not null,
  tamano          smallint not null check (tamano between 2 and 4),
  modo            text not null,
  mapa            text not null,
  oleada          integer not null check (oleada >= 1),
  kills           integer not null check (kills >= 0),
  puntuacion      bigint  not null check (puntuacion >= 0),
  mejor_combo     integer not null check (mejor_combo >= 0),
  fichas          integer not null default 0 check (fichas >= 0),
  duracion_s      integer not null check (duracion_s > 0),
  version_cliente text,
  estado          text not null check (estado in ('pendiente', 'aceptado', 'descartado', 'rechazado')),
  motivo          text,
  creado_en       timestamptz not null default now()
);

create unique index if not exists squad_score_reportes_run_user_uniq
  on public.squad_score_reportes (run_id, user_id);
create index if not exists squad_score_reportes_usuario_fecha
  on public.squad_score_reportes (user_id, creado_en desc);
create index if not exists squad_score_reportes_run_estado
  on public.squad_score_reportes (run_id, estado);

alter table public.squad_score_reportes enable row level security;
revoke all on public.squad_score_reportes from anon, authenticated;


-- Auditoría de discrepancias e intentos descartados (solo service_role)
create table if not exists public.squad_score_auditoria (
  id          bigint generated always as identity primary key,
  run_id      uuid not null,
  motivo      text not null,
  bloquea_run boolean not null default true,
  detalles    jsonb not null default '{}'::jsonb,
  creado_en   timestamptz not null default now()
);

create index if not exists squad_score_auditoria_run_idx
  on public.squad_score_auditoria (run_id, creado_en desc);

alter table public.squad_score_auditoria enable row level security;
revoke all on public.squad_score_auditoria from anon, authenticated;


-- Funciones de consulta y procesamiento SQUAD
create or replace function public._squad_ranking_base(
  p_modo text,
  p_mapa text default null,
  p_tamano integer default null,
  p_periodo text default 'global'
)
returns table (
  posicion bigint,
  run_id uuid,
  tamano smallint,
  miembros jsonb,
  miembros_ids uuid[],
  puntuacion bigint,
  oleada integer,
  kills integer,
  mejor_combo integer,
  duracion_s integer,
  creado_en timestamptz,
  total bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select rank() over (order by s.puntuacion desc, s.creado_en asc) as posicion,
         s.run_id,
         s.tamano,
         s.miembros,
         s.miembros_ids,
         s.puntuacion,
         s.oleada,
         s.kills,
         s.mejor_combo,
         s.duracion_s,
         s.creado_en,
         count(*) over () as total
  from public.squad_scores s
  where s.modo = p_modo
    and (p_mapa is null or s.mapa = p_mapa)
    and (p_tamano is null or s.tamano = p_tamano)
    and s.creado_en >= case p_periodo
          when 'semanal' then date_trunc('week', now() at time zone 'utc') at time zone 'utc'
          when 'mensual' then date_trunc('month', now() at time zone 'utc') at time zone 'utc'
          else '-infinity'::timestamptz
        end;
$$;
revoke execute on function public._squad_ranking_base(text, text, integer, text) from public, anon, authenticated;


create or replace function public.squad_ranking(
  p_modo text,
  p_mapa text default null,
  p_tamano integer default null,
  p_periodo text default 'global',
  p_limite integer default 50,
  p_desde integer default 0
)
returns table (
  posicion bigint,
  run_id uuid,
  tamano smallint,
  miembros jsonb,
  puntuacion bigint,
  oleada integer,
  kills integer,
  mejor_combo integer,
  duracion_s integer,
  creado_en timestamptz,
  total bigint,
  es_mio boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.posicion,
         r.run_id,
         r.tamano,
         r.miembros,
         r.puntuacion,
         r.oleada,
         r.kills,
         r.mejor_combo,
         r.duracion_s,
         r.creado_en,
         r.total,
         (
           auth.uid() is not null
           and (
             auth.uid() = any(r.miembros_ids)
             or exists (
               select 1
               from public.squad_score_reportes rep
               where rep.run_id = r.run_id
                 and rep.user_id = auth.uid()
                 and rep.estado = 'aceptado'
             )
           )
         ) as es_mio
  from public._squad_ranking_base(p_modo, p_mapa, p_tamano, p_periodo) r
  order by r.posicion, r.creado_en asc
  limit least(greatest(coalesce(p_limite, 50), 1), 100)
  offset greatest(coalesce(p_desde, 0), 0);
$$;


create or replace function public.mi_posicion_squad(
  p_modo text,
  p_mapa text default null,
  p_tamano integer default null,
  p_periodo text default 'global'
)
returns table (
  posicion bigint,
  run_id uuid,
  tamano smallint,
  miembros jsonb,
  puntuacion bigint,
  oleada integer,
  kills integer,
  creado_en timestamptz,
  total bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.posicion,
         r.run_id,
         r.tamano,
         r.miembros,
         r.puntuacion,
         r.oleada,
         r.kills,
         r.creado_en,
         r.total
  from public._squad_ranking_base(p_modo, p_mapa, p_tamano, p_periodo) r
  where auth.uid() is not null
    and not coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false)
    and auth.uid() = any(r.miembros_ids)
  order by r.posicion asc, r.creado_en asc
  limit 1;
$$;


create or replace function public.mi_historial_squad(
  p_modo text default null,
  p_tamano integer default null,
  p_limite integer default 20,
  p_desde integer default 0
)
returns table (
  run_id uuid,
  modo text,
  mapa text,
  tamano smallint,
  miembros jsonb,
  puntuacion bigint,
  oleada integer,
  kills integer,
  mejor_combo integer,
  duracion_s integer,
  creado_en timestamptz,
  total bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.run_id,
         s.modo,
         s.mapa,
         s.tamano,
         s.miembros,
         s.puntuacion,
         s.oleada,
         s.kills,
         s.mejor_combo,
         s.duracion_s,
         s.creado_en,
         count(*) over () as total
  from public.squad_scores s
  where auth.uid() is not null
    and not coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false)
    and auth.uid() = any(s.miembros_ids)
    and (p_modo is null or s.modo = p_modo)
    and (p_tamano is null or s.tamano = p_tamano)
  order by s.creado_en desc
  limit least(greatest(coalesce(p_limite, 20), 1), 100)
  offset greatest(coalesce(p_desde, 0), 0);
$$;


create or replace function public._construir_miembros_squad(p_run_id uuid, p_tamano integer)
returns table (miembros jsonb, miembros_ids uuid[])
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_list jsonb := '[]'::jsonb;
  v_ids uuid[] := '{}';
  v_guest_count integer := 0;
  v_total_added integer := 0;
  v_nombre text;
  rec record;
begin
  for rec in
    select r.user_id, r.es_invitado, r.nombre_mostrado
    from public.squad_score_reportes r
    where r.run_id = p_run_id
      and r.estado = 'aceptado'
    order by r.creado_en asc, r.id asc
  loop
    exit when v_total_added >= p_tamano;
    if rec.es_invitado then
      v_guest_count := v_guest_count + 1;
      v_nombre := case when v_guest_count = 1 then 'Invitado' else 'Invitado ' || v_guest_count end;
      v_list := v_list || jsonb_build_array(jsonb_build_object(
        'user_id', null,
        'nombre', v_nombre,
        'es_invitado', true
      ));
    else
      v_ids := array_append(v_ids, rec.user_id);
      v_list := v_list || jsonb_build_array(jsonb_build_object(
        'user_id', rec.user_id,
        'nombre', rec.nombre_mostrado,
        'es_invitado', false
      ));
    end if;
    v_total_added := v_total_added + 1;
  end loop;

  while v_total_added < p_tamano loop
    v_guest_count := v_guest_count + 1;
    v_nombre := case when v_guest_count = 1 then 'Invitado' else 'Invitado ' || v_guest_count end;
    v_list := v_list || jsonb_build_array(jsonb_build_object(
      'user_id', null,
      'nombre', v_nombre,
      'es_invitado', true
    ));
    v_total_added := v_total_added + 1;
  end loop;

  return query select v_list, v_ids;
end;
$$;
revoke execute on function public._construir_miembros_squad(uuid, integer) from public, anon, authenticated;


create or replace function public._posicion_squad_run(
  p_run_id uuid,
  p_modo text,
  p_mapa text,
  p_tamano integer
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_pos_mapa bigint;
  v_tot_mapa bigint;
  v_pos_gen bigint;
  v_tot_gen bigint;
begin
  select r.posicion, r.total into v_pos_mapa, v_tot_mapa
  from public._squad_ranking_base(p_modo, p_mapa, p_tamano, 'global') r
  where r.run_id = p_run_id
  limit 1;

  select r.posicion, r.total into v_pos_gen, v_tot_gen
  from public._squad_ranking_base(p_modo, null, p_tamano, 'global') r
  where r.run_id = p_run_id
  limit 1;

  return jsonb_build_object(
    'posicionMapa', v_pos_mapa,
    'totalMapa', v_tot_mapa,
    'posicionGeneral', v_pos_gen,
    'totalGeneral', v_tot_gen
  );
end;
$$;
revoke execute on function public._posicion_squad_run(uuid, text, text, integer) from public, anon, authenticated;


create or replace function public.estado_squad_run(p_run_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_rep public.squad_score_reportes%rowtype;
  v_score public.squad_scores%rowtype;
  v_audit public.squad_score_auditoria%rowtype;
  v_pos jsonb;
  v_previa bigint;
  v_recibidos integer;
  v_quorum integer;
begin
  if v_uid is null then
    return null;
  end if;

  select * into v_rep
  from public.squad_score_reportes r
  where r.run_id = p_run_id and r.user_id = v_uid
  limit 1;

  if not found then
    return null;
  end if;

  if v_rep.estado in ('descartado', 'rechazado') then
    return jsonb_build_object('estado', v_rep.estado, 'motivo', coalesce(v_rep.motivo, 'DISCREPANCIA_SQUAD'));
  end if;

  select * into v_score
  from public.squad_scores s
  where s.run_id = p_run_id
  limit 1;

  if found then
    v_pos := public._posicion_squad_run(p_run_id, v_score.modo, v_score.mapa, v_score.tamano);
    if not v_rep.es_invitado then
      select max(s.puntuacion) into v_previa
      from public.squad_scores s
      where s.modo = v_score.modo
        and s.mapa = v_score.mapa
        and s.tamano = v_score.tamano
        and s.run_id <> p_run_id
        and v_uid = any(s.miembros_ids);
    else
      select max(s.puntuacion) into v_previa
      from public.squad_scores s
      where s.modo = v_score.modo
        and s.mapa = v_score.mapa
        and s.tamano = v_score.tamano
        and s.run_id <> p_run_id;
    end if;

    return jsonb_build_object(
      'estado', 'aceptado',
      'tamano', v_score.tamano,
      'miembros', v_score.miembros,
      'puntuacion', v_score.puntuacion,
      'esRecord', (v_previa is null or v_score.puntuacion > v_previa),
      'mejorAnterior', v_previa,
      'posicionMapa', (v_pos ->> 'posicionMapa')::bigint,
      'totalMapa', (v_pos ->> 'totalMapa')::bigint,
      'posicionGeneral', (v_pos ->> 'posicionGeneral')::bigint,
      'totalGeneral', (v_pos ->> 'totalGeneral')::bigint
    );
  end if;

  select * into v_audit
  from public.squad_score_auditoria a
  where a.run_id = p_run_id and a.bloquea_run
  order by a.id desc
  limit 1;

  if found then
    return jsonb_build_object('estado', 'descartado', 'motivo', v_audit.motivo);
  end if;

  select count(*)::integer into v_recibidos
  from public.squad_score_reportes r
  where r.run_id = p_run_id and r.estado = 'pendiente';

  v_quorum := (v_rep.tamano / 2) + 1;
  return jsonb_build_object(
    'estado', 'pendiente_consenso',
    'reportesRecibidos', v_recibidos,
    'reportesNecesarios', v_quorum
  );
end;
$$;


create or replace function public.procesar_reporte_squad(
  p_run_id uuid,
  p_user_id uuid,
  p_es_invitado boolean,
  p_nombre_mostrado text,
  p_tamano integer,
  p_modo text,
  p_mapa text,
  p_oleada integer,
  p_kills integer,
  p_puntuacion bigint,
  p_mejor_combo integer,
  p_fichas integer,
  p_duracion_s integer,
  p_version text default null,
  p_tol_puntuacion bigint default 500,
  p_tol_oleada integer default 0,
  p_tol_kills integer default 2,
  p_tol_duracion_s integer default 5
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev public.squad_score_reportes%rowtype;
  v_score public.squad_scores%rowtype;
  v_audit public.squad_score_auditoria%rowtype;
  v_coincide boolean;
  v_anchor_id bigint;
  v_c_modo text;
  v_c_mapa text;
  v_c_tamano smallint;
  v_best_cnt integer := 0;
  v_quorum integer;
  v_total_rep integer;
  v_restantes integer;
  v_can_canon record;
  v_miembros jsonb;
  v_miembros_ids uuid[];
  v_pos jsonb;
  v_previa bigint;
  v_outliers jsonb;
  v_all_reports jsonb;
begin
  perform pg_advisory_xact_lock(hashtext(p_run_id::text));

  select * into v_audit
  from public.squad_score_auditoria a
  where a.run_id = p_run_id and a.bloquea_run
  order by a.id desc
  limit 1;

  if found then
    return jsonb_build_object(
      'estado', 'descartado',
      'motivo', v_audit.motivo,
      'duplicado', false
    );
  end if;

  select * into v_prev
  from public.squad_score_reportes r
  where r.run_id = p_run_id and r.user_id = p_user_id;

  if found then
    if v_prev.modo = p_modo
       and v_prev.mapa = p_mapa
       and v_prev.tamano = p_tamano
       and v_prev.oleada = p_oleada
       and v_prev.kills = p_kills
       and v_prev.puntuacion = p_puntuacion
       and v_prev.duracion_s = p_duracion_s then
      if v_prev.estado in ('descartado', 'rechazado') then
        return jsonb_build_object(
          'estado', v_prev.estado,
          'motivo', coalesce(v_prev.motivo, 'DISCREPANCIA_SQUAD'),
          'duplicado', true
        );
      end if;

      select * into v_score from public.squad_scores s where s.run_id = p_run_id;
      if found then
        v_pos := public._posicion_squad_run(p_run_id, v_score.modo, v_score.mapa, v_score.tamano);
        if not p_es_invitado then
          select max(s.puntuacion) into v_previa
          from public.squad_scores s
          where s.modo = v_score.modo and s.mapa = v_score.mapa and s.tamano = v_score.tamano
            and s.run_id <> p_run_id and p_user_id = any(s.miembros_ids);
        else
          select max(s.puntuacion) into v_previa
          from public.squad_scores s
          where s.modo = v_score.modo and s.mapa = v_score.mapa and s.tamano = v_score.tamano
            and s.run_id <> p_run_id;
        end if;
        return jsonb_build_object(
          'estado', 'aceptado',
          'duplicado', true,
          'tamano', v_score.tamano,
          'miembros', v_score.miembros,
          'puntuacion', v_score.puntuacion,
          'esRecord', (v_previa is null or v_score.puntuacion > v_previa),
          'mejorAnterior', v_previa,
          'posicionMapa', (v_pos ->> 'posicionMapa')::bigint,
          'totalMapa', (v_pos ->> 'totalMapa')::bigint,
          'posicionGeneral', (v_pos ->> 'posicionGeneral')::bigint,
          'totalGeneral', (v_pos ->> 'totalGeneral')::bigint
        );
      end if;

      select count(*)::integer into v_total_rep
      from public.squad_score_reportes r
      where r.run_id = p_run_id and r.estado = 'pendiente';
      v_quorum := (p_tamano / 2) + 1;

      return jsonb_build_object(
        'estado', 'pendiente_consenso',
        'duplicado', true,
        'reportesRecibidos', v_total_rep,
        'reportesNecesarios', v_quorum
      );
    else
      insert into public.squad_score_auditoria (run_id, motivo, bloquea_run, detalles)
      values (
        p_run_id,
        'USUARIO_DUPLICADO_EN_RUN',
        false,
        jsonb_build_object(
          'user_id', p_user_id,
          'previo', jsonb_build_object('puntuacion', v_prev.puntuacion, 'oleada', v_prev.oleada, 'kills', v_prev.kills),
          'nuevo', jsonb_build_object('puntuacion', p_puntuacion, 'oleada', p_oleada, 'kills', p_kills)
        )
      );
      return jsonb_build_object(
        'estado', 'rechazado',
        'motivo', 'USUARIO_DUPLICADO_EN_RUN',
        'duplicado', true
      );
    end if;
  end if;

  select * into v_score from public.squad_scores s where s.run_id = p_run_id;
  if found then
    v_coincide := (
      v_score.modo = p_modo
      and v_score.mapa = p_mapa
      and v_score.tamano = p_tamano
      and abs(v_score.oleada - p_oleada) <= p_tol_oleada
      and abs(v_score.kills - p_kills) <= p_tol_kills
      and abs(v_score.puntuacion - p_puntuacion) <= p_tol_puntuacion
      and abs(v_score.duracion_s - p_duracion_s) <= p_tol_duracion_s
    );

    if not v_coincide then
      insert into public.squad_score_reportes (
        run_id, user_id, es_invitado, nombre_mostrado, tamano, modo, mapa,
        oleada, kills, puntuacion, mejor_combo, fichas, duracion_s, version_cliente,
        estado, motivo
      ) values (
        p_run_id, p_user_id, p_es_invitado, p_nombre_mostrado, p_tamano, p_modo, p_mapa,
        p_oleada, p_kills, p_puntuacion, p_mejor_combo, p_fichas, p_duracion_s, p_version,
        'descartado', 'DISCREPANCIA_CON_CONSENSO'
      );

      insert into public.squad_score_auditoria (run_id, motivo, bloquea_run, detalles)
      values (
        p_run_id,
        'DISCREPANCIA_CON_CONSENSO',
        false,
        jsonb_build_object(
          'user_id', p_user_id,
          'consenso', jsonb_build_object('puntuacion', v_score.puntuacion, 'oleada', v_score.oleada, 'kills', v_score.kills, 'duracion_s', v_score.duracion_s),
          'informe', jsonb_build_object('puntuacion', p_puntuacion, 'oleada', p_oleada, 'kills', p_kills, 'duracion_s', p_duracion_s)
        )
      );

      return jsonb_build_object('estado', 'descartado', 'motivo', 'DISCREPANCIA_SQUAD', 'duplicado', false);
    end if;

    insert into public.squad_score_reportes (
      run_id, user_id, es_invitado, nombre_mostrado, tamano, modo, mapa,
      oleada, kills, puntuacion, mejor_combo, fichas, duracion_s, version_cliente,
      estado, motivo
    ) values (
      p_run_id, p_user_id, p_es_invitado, p_nombre_mostrado, p_tamano, p_modo, p_mapa,
      p_oleada, p_kills, p_puntuacion, p_mejor_combo, p_fichas, p_duracion_s, p_version,
      'aceptado', null
    );

    select m.miembros, m.miembros_ids into v_miembros, v_miembros_ids
    from public._construir_miembros_squad(p_run_id, v_score.tamano) m;

    update public.squad_scores
    set miembros = v_miembros,
        miembros_ids = v_miembros_ids
    where run_id = p_run_id;

    v_pos := public._posicion_squad_run(p_run_id, v_score.modo, v_score.mapa, v_score.tamano);
    if not p_es_invitado then
      select max(s.puntuacion) into v_previa
      from public.squad_scores s
      where s.modo = v_score.modo and s.mapa = v_score.mapa and s.tamano = v_score.tamano
        and s.run_id <> p_run_id and p_user_id = any(s.miembros_ids);
    else
      select max(s.puntuacion) into v_previa
      from public.squad_scores s
      where s.modo = v_score.modo and s.mapa = v_score.mapa and s.tamano = v_score.tamano
        and s.run_id <> p_run_id;
    end if;

    return jsonb_build_object(
      'estado', 'aceptado',
      'duplicado', false,
      'tamano', v_score.tamano,
      'miembros', v_miembros,
      'puntuacion', v_score.puntuacion,
      'esRecord', (v_previa is null or v_score.puntuacion > v_previa),
      'mejorAnterior', v_previa,
      'posicionMapa', (v_pos ->> 'posicionMapa')::bigint,
      'totalMapa', (v_pos ->> 'totalMapa')::bigint,
      'posicionGeneral', (v_pos ->> 'posicionGeneral')::bigint,
      'totalGeneral', (v_pos ->> 'totalGeneral')::bigint
    );
  end if;

  insert into public.squad_score_reportes (
    run_id, user_id, es_invitado, nombre_mostrado, tamano, modo, mapa,
    oleada, kills, puntuacion, mejor_combo, fichas, duracion_s, version_cliente,
    estado, motivo
  ) values (
    p_run_id, p_user_id, p_es_invitado, p_nombre_mostrado, p_tamano, p_modo, p_mapa,
    p_oleada, p_kills, p_puntuacion, p_mejor_combo, p_fichas, p_duracion_s, p_version,
    'pendiente', null
  );

  select a.id, a.modo, a.mapa, a.tamano, count(*)::integer as cnt
  into v_anchor_id, v_c_modo, v_c_mapa, v_c_tamano, v_best_cnt
  from public.squad_score_reportes a
  join public.squad_score_reportes b
    on b.run_id = a.run_id
   and b.estado = 'pendiente'
   and b.modo = a.modo
   and b.mapa = a.mapa
   and b.tamano = a.tamano
   and abs(b.oleada - a.oleada) <= p_tol_oleada
   and abs(b.kills - a.kills) <= p_tol_kills
   and abs(b.puntuacion - a.puntuacion) <= p_tol_puntuacion
   and abs(b.duracion_s - a.duracion_s) <= p_tol_duracion_s
  where a.run_id = p_run_id
    and a.estado = 'pendiente'
  group by a.id, a.modo, a.mapa, a.tamano, a.puntuacion, a.creado_en
  order by count(*) desc, a.puntuacion asc, a.creado_en asc
  limit 1;

  v_quorum := (coalesce(v_c_tamano, p_tamano) / 2) + 1;

  if v_best_cnt >= v_quorum then
    update public.squad_score_reportes b
    set estado = 'aceptado'
    from public.squad_score_reportes a
    where a.id = v_anchor_id
      and b.run_id = p_run_id
      and b.estado = 'pendiente'
      and b.modo = a.modo
      and b.mapa = a.mapa
      and b.tamano = a.tamano
      and abs(b.oleada - a.oleada) <= p_tol_oleada
      and abs(b.kills - a.kills) <= p_tol_kills
      and abs(b.puntuacion - a.puntuacion) <= p_tol_puntuacion
      and abs(b.duracion_s - a.duracion_s) <= p_tol_duracion_s;

    select jsonb_agg(jsonb_build_object(
      'user_id', r.user_id, 'modo', r.modo, 'mapa', r.mapa, 'tamano', r.tamano,
      'puntuacion', r.puntuacion, 'oleada', r.oleada, 'kills', r.kills, 'duracion_s', r.duracion_s
    ))
    into v_outliers
    from public.squad_score_reportes r
    where r.run_id = p_run_id and r.estado = 'pendiente';

    if v_outliers is not null then
      update public.squad_score_reportes
      set estado = 'descartado', motivo = 'DISCREPANCIA_CON_CONSENSO'
      where run_id = p_run_id and estado = 'pendiente';

      insert into public.squad_score_auditoria (run_id, motivo, bloquea_run, detalles)
      values (p_run_id, 'DISCREPANCIA_PARCIAL_SQUAD', false, jsonb_build_object('descartados', v_outliers));
    end if;

    select r.* into v_can_canon
    from public.squad_score_reportes r
    where r.run_id = p_run_id and r.estado = 'aceptado'
    order by r.puntuacion asc, r.creado_en asc
    limit 1;

    select m.miembros, m.miembros_ids into v_miembros, v_miembros_ids
    from public._construir_miembros_squad(p_run_id, v_can_canon.tamano) m;

    if not p_es_invitado then
      select max(s.puntuacion) into v_previa
      from public.squad_scores s
      where s.modo = v_can_canon.modo and s.mapa = v_can_canon.mapa and s.tamano = v_can_canon.tamano
        and p_user_id = any(s.miembros_ids);
    else
      select max(s.puntuacion) into v_previa
      from public.squad_scores s
      where s.modo = v_can_canon.modo and s.mapa = v_can_canon.mapa and s.tamano = v_can_canon.tamano;
    end if;

    insert into public.squad_scores (
      run_id, modo, mapa, tamano, puntuacion, oleada, kills, mejor_combo,
      fichas, duracion_s, miembros, miembros_ids, version_cliente
    ) values (
      p_run_id, v_can_canon.modo, v_can_canon.mapa, v_can_canon.tamano,
      v_can_canon.puntuacion, v_can_canon.oleada, v_can_canon.kills, v_can_canon.mejor_combo,
      v_can_canon.fichas, v_can_canon.duracion_s, v_miembros, v_miembros_ids, v_can_canon.version_cliente
    );

    v_pos := public._posicion_squad_run(p_run_id, v_can_canon.modo, v_can_canon.mapa, v_can_canon.tamano);

    return jsonb_build_object(
      'estado', 'aceptado',
      'duplicado', false,
      'tamano', v_can_canon.tamano,
      'miembros', v_miembros,
      'puntuacion', v_can_canon.puntuacion,
      'esRecord', (v_previa is null or v_can_canon.puntuacion > v_previa),
      'mejorAnterior', v_previa,
      'posicionMapa', (v_pos ->> 'posicionMapa')::bigint,
      'totalMapa', (v_pos ->> 'totalMapa')::bigint,
      'posicionGeneral', (v_pos ->> 'posicionGeneral')::bigint,
      'totalGeneral', (v_pos ->> 'totalGeneral')::bigint
    );
  end if;

  select count(*)::integer into v_total_rep
  from public.squad_score_reportes r
  where r.run_id = p_run_id and r.estado = 'pendiente';

  v_restantes := greatest(0, coalesce(v_c_tamano, p_tamano) - v_total_rep);

  if v_best_cnt + v_restantes < v_quorum then
    select jsonb_agg(jsonb_build_object(
      'user_id', r.user_id, 'es_invitado', r.es_invitado, 'modo', r.modo, 'mapa', r.mapa,
      'tamano', r.tamano, 'puntuacion', r.puntuacion, 'oleada', r.oleada,
      'kills', r.kills, 'duracion_s', r.duracion_s
    ))
    into v_all_reports
    from public.squad_score_reportes r
    where r.run_id = p_run_id;

    update public.squad_score_reportes
    set estado = 'descartado', motivo = 'DISCREPANCIA_SQUAD'
    where run_id = p_run_id and estado = 'pendiente';

    insert into public.squad_score_auditoria (run_id, motivo, bloquea_run, detalles)
    values (p_run_id, 'DISCREPANCIA_SQUAD', true, jsonb_build_object('informes', v_all_reports));

    return jsonb_build_object('estado', 'descartado', 'motivo', 'DISCREPANCIA_SQUAD', 'duplicado', false);
  end if;

  return jsonb_build_object(
    'estado', 'pendiente_consenso',
    'duplicado', false,
    'reportesRecibidos', v_total_rep,
    'reportesNecesarios', v_quorum
  );
end;
$$;
revoke execute on function public.procesar_reporte_squad(
  uuid, uuid, boolean, text, integer, text, text, integer, integer, bigint, integer, integer, integer, text, bigint, integer, integer, integer
) from public, anon, authenticated;


create or replace function public.anonimizar_usuario_en_squads()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec record;
  elem jsonb;
  v_new jsonb;
  v_guest integer;
  v_nombre text;
begin
  for rec in
    select id, miembros
    from public.squad_scores
    where old.id = any(miembros_ids)
  loop
    v_new := '[]'::jsonb;
    v_guest := 0;
    for elem in select value from jsonb_array_elements(rec.miembros) loop
      if (elem ->> 'user_id') = old.id::text or coalesce((elem ->> 'es_invitado')::boolean, false) then
        v_guest := v_guest + 1;
        v_nombre := case when v_guest = 1 then 'Invitado' else 'Invitado ' || v_guest end;
        v_new := v_new || jsonb_build_array(jsonb_build_object(
          'user_id', null,
          'nombre', v_nombre,
          'es_invitado', true
        ));
      else
        v_new := v_new || jsonb_build_array(elem);
      end if;
    end loop;

    update public.squad_scores
    set miembros = v_new,
        miembros_ids = array_remove(miembros_ids, old.id)
    where id = rec.id;
  end loop;
  return old;
end;
$$;

drop trigger if exists al_borrar_usuario_squads on auth.users;
create trigger al_borrar_usuario_squads
  before delete on auth.users
  for each row execute function public.anonimizar_usuario_en_squads();

revoke execute on function public.anonimizar_usuario_en_squads() from public, anon, authenticated;


grant execute on function public.squad_ranking(text, text, integer, text, integer, integer) to anon, authenticated;
grant execute on function public.mi_posicion_squad(text, text, integer, text) to authenticated;
grant execute on function public.mi_historial_squad(text, integer, integer, integer) to authenticated;
grant execute on function public.estado_squad_run(uuid) to authenticated;
grant execute on function public._squad_ranking_base(text, text, integer, text) to service_role;
grant execute on function public._construir_miembros_squad(uuid, integer) to service_role;
grant execute on function public._posicion_squad_run(uuid, text, text, integer) to service_role;
grant execute on function public.procesar_reporte_squad(
  uuid, uuid, boolean, text, integer, text, text, integer, integer, bigint, integer, integer, integer, text, bigint, integer, integer, integer
) to service_role;
