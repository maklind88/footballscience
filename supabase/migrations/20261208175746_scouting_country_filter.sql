-- Keep country membership on the source row and filter before pagination.
create or replace function public.scouting_country_tokens(passport text, birth text)
returns text[]
language sql
immutable
set search_path = public, pg_temp
as $$
  with candidates as (
    select source, regexp_replace(lower(btrim(token, E' \t\r\n')), '[[:space:]]+', ' ', 'g') as country
    from (values (1, passport), (2, birth)) fields(source, value)
    cross join lateral regexp_split_to_table(
      regexp_replace(coalesce(value, ''), '\mN[[:space:]]*/[[:space:]]*A\M', '', 'gi'), '[,;/]'
    ) token
  ), known as (
    select distinct source, country
    from candidates
    where country ~ '[[:alnum:]]'
      and country not in ('n', 'n a', 'c america', 'europe', 'unknown', 'not available')
  )
  select coalesce(array_agg(country order by country), '{}'::text[])
  from known
  where source = (select min(source) from known);
$$;

revoke all on function public.scouting_country_tokens(text, text) from public, anon, authenticated;
grant execute on function public.scouting_country_tokens(text, text) to service_role;

create index if not exists scouting_stage_records_country_tokens_idx
  on public.scouting_import_stage_records using gin (public.scouting_country_tokens(passport_country, birth_country));

create index if not exists scouting_player_seasons_country_tokens_idx
  on public.scouting_player_seasons using gin (public.scouting_country_tokens(passport_country, birth_country));

create or replace function public.country_tokens(season_row public.scouting_active_dataset_records)
returns text[]
language sql
immutable
as $$
  select public.scouting_country_tokens(season_row.passport_country, season_row.birth_country);
$$;

revoke all on function public.country_tokens(public.scouting_active_dataset_records) from public, anon, authenticated;
grant execute on function public.country_tokens(public.scouting_active_dataset_records) to service_role;

create or replace function public.country_tokens(season_row public.scouting_player_seasons)
returns text[]
language sql
immutable
as $$
  select public.scouting_country_tokens(season_row.passport_country, season_row.birth_country);
$$;

revoke all on function public.country_tokens(public.scouting_player_seasons) from public, anon, authenticated;
grant execute on function public.country_tokens(public.scouting_player_seasons) to service_role;

create or replace function public.get_scouting_filter_options()
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $$
  with source_rows as (
    select league_name, team_name, season_label, position_text, passport_country, birth_country
    from public.scouting_active_dataset_records
    union all
    select league_name, team_name, season_label, position_text, passport_country, birth_country
    from public.scouting_player_seasons
    where status = 'active'
      and deleted_at is null
      and not exists (select 1 from public.scouting_active_dataset_records limit 1)
  )
  select jsonb_build_object(
    'leagues', (
      select coalesce(jsonb_agg(option_value order by option_value), '[]'::jsonb)
      from (
        select distinct league_name as option_value
        from source_rows
        where nullif(btrim(league_name), '') is not null
      ) league_options
    ),
    'teams', (
      select coalesce(jsonb_agg(option_value order by option_value), '[]'::jsonb)
      from (
        select distinct team_name as option_value
        from source_rows
        where nullif(btrim(team_name), '') is not null
      ) team_options
    ),
    'seasons', (
      select coalesce(jsonb_agg(option_value order by option_value desc), '[]'::jsonb)
      from (
        select distinct season_label as option_value
        from source_rows
        where nullif(btrim(season_label), '') is not null
      ) season_options
    ),
    'countryTokens', (
      select coalesce(jsonb_agg(country order by country), '[]'::jsonb)
      from (
        select distinct unnest(public.scouting_country_tokens(passport_country, birth_country)) as country
        from (select distinct passport_country, birth_country from source_rows) origin
      ) tokens
    ),
    'positions', (
      select coalesce(jsonb_agg(option_value order by option_value), '[]'::jsonb)
      from (
        select distinct upper(position_token) as option_value
        from source_rows,
          lateral regexp_split_to_table(coalesce(position_text, ''), '[^A-Za-z0-9]+') position_token
        where nullif(btrim(position_token), '') is not null
      ) position_options
    )
  );
$$;

create or replace function public.search_active_scouting_metric_records(
  p_country_tokens text[],
  p_metric_keys text[],
  p_min_percentile integer,
  p_league text default null,
  p_team text default null,
  p_season text default null,
  p_position text default null,
  p_min_minutes integer default null,
  p_max_minutes integer default null,
  p_min_age numeric default null,
  p_max_age numeric default null,
  p_query text default null,
  p_sort text default null,
  p_limit integer default 500,
  p_offset integer default 0
)
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $$
  with metric_keys as (
    select distinct left(lower(btrim(metric_key)), 120) as metric_key
    from unnest(coalesce(p_metric_keys, '{}'::text[])) metric_key
    where nullif(btrim(metric_key), '') is not null
    limit 20
  ),
  base as (
    select staged.*, version.import_batch_id
    from public.scouting_import_stage_records staged
    join public.scouting_dataset_versions version
      on version.id = staged.dataset_version_id
     and version.status = 'active'
    where staged.validation_status <> 'blocked'
      and version.organization_id is null and version.team_id is null
      and (nullif(btrim(p_league), '') is null or staged.league_name = btrim(p_league))
      and (nullif(btrim(p_team), '') is null or staged.team_name = btrim(p_team))
      and (nullif(btrim(p_season), '') is null or staged.season_label = btrim(p_season))
      and (nullif(btrim(p_position), '') is null or staged.position_text ilike '%' || btrim(p_position) || '%')
      and public.scouting_country_tokens(staged.passport_country, staged.birth_country) && p_country_tokens
      and (p_min_minutes is null or staged.minutes >= p_min_minutes)
      and (p_max_minutes is null or staged.minutes <= p_max_minutes)
      and (p_min_age is null or staged.age >= p_min_age)
      and (p_max_age is null or staged.age <= p_max_age)
      and (nullif(btrim(p_query), '') is null or staged.search_text ilike '%' || lower(btrim(p_query)) || '%')
  ),
  values_by_metric as (
    select
      base.source_record_id,
      base.position_group,
      metric.metric_key,
      metric.direction,
      case
        when jsonb_typeof(base.metrics -> metric.metric_key) = 'object'
          then nullif(base.metrics -> metric.metric_key ->> 'value', '')::numeric
        when jsonb_typeof(base.metrics -> metric.metric_key) = 'number'
          then (base.metrics ->> metric.metric_key)::numeric
      else null
      end as metric_value
    from base
    cross join metric_keys requested
    join public.scouting_active_dataset_metrics metric
      on metric.metric_key = requested.metric_key
    where base.minutes >= 450
  ),
  ranked as (
    select
      source_record_id,
      least(
        99,
        greatest(
          1,
          case when count(*) over (partition by position_group, metric_key) = 1 then 50
          when direction = 'lower' then 101 - least(99, greatest(1, round(
            cume_dist() over (partition by position_group, metric_key order by metric_value) * 100
          )::integer))
          else round(cume_dist() over (partition by position_group, metric_key order by metric_value) * 100)::integer end
        )
      ) as percentile
    from values_by_metric
    where metric_value is not null
  ),
  qualified as (
    select distinct source_record_id
    from ranked
    where percentile >= greatest(1, least(99, coalesce(p_min_percentile, 75)))
  ),
  ordered as (
    select
      base.source_record_id,
      row_number() over (
        order by
          case when lower(coalesce(p_sort, '')) = 'age' then base.age end asc nulls last,
          case when lower(coalesce(p_sort, '')) = 'matches' then base.matches end desc nulls last,
          base.minutes desc,
          base.player_name asc,
          base.source_record_id asc
      ) as page_order
    from base
    join qualified using (source_record_id)
  ),
  totals as (
    select count(*)::integer as total from ordered
  ),
  page as (
    select base.*, ordered.page_order
    from ordered
    join base using (source_record_id)
    order by ordered.page_order
    limit greatest(1, least(1000, coalesce(p_limit, 500)))
    offset greatest(0, coalesce(p_offset, 0))
  )
  select jsonb_build_object(
    'recordIds', coalesce((select jsonb_agg(source_record_id order by page_order) from page), '[]'::jsonb),
    'records', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', source_record_id,
          'record_key', record_key,
          'import_batch_id', import_batch_id,
          'player_id', null,
          'player_name', player_name,
          'team_name', team_name,
          'team_within_timeframe', team_within_timeframe,
          'league_name', league_name,
          'season_label', season_label,
          'position_text', position_text,
          'age', age,
          'matches', matches,
          'minutes', minutes,
          'birth_country', birth_country,
          'passport_country', passport_country,
          'height_cm', height_cm,
          'weight_kg', weight_kg,
          'date_of_birth', date_of_birth,
          'metrics', metrics,
          'source_system', source_system,
          'source_player_id', source_player_id,
          'source_record_id', source_record_id,
          'player_identity_key', player_identity_key,
          'metadata', record_metadata,
          'updated_at', created_at
        ) order by page_order
      )
      from page
    ), '[]'::jsonb),
    'total', (select total from totals)
  );
$$;

revoke all on function public.search_active_scouting_metric_records(text[], text[], integer, text, text, text, text, integer, integer, numeric, numeric, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.search_active_scouting_metric_records(text[], text[], integer, text, text, text, text, integer, integer, numeric, numeric, text, text, integer, integer) to service_role;

notify pgrst, 'reload schema';
