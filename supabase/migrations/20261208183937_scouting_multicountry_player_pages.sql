-- Match any selected country, then paginate unique player identities.
create or replace function public.search_active_scouting_country_players(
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
    select staged.source_record_id, staged.minutes, staged.age, staged.matches, staged.player_name,
      staged.season_label, staged.position_group, staged.player_identity_key, staged.dataset_version_id, staged.source_system,
      case when cardinality(p_metric_keys) > 0 then staged.metrics end as metrics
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
      base.dataset_version_id,
      base.source_system,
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
      source_record_id, dataset_version_id, source_system,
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
    select distinct source_record_id, dataset_version_id, source_system
    from ranked
    where percentile >= greatest(1, least(99, coalesce(p_min_percentile, 75)))
  ),
  representatives as (
    select distinct on (coalesce(nullif(base.player_identity_key, ''), base.source_record_id))
      base.source_record_id, base.dataset_version_id, base.source_system, base.minutes, base.age, base.matches, base.player_name
    from base
    where not exists (select 1 from metric_keys)
       or exists (select 1 from qualified
         where (qualified.dataset_version_id, qualified.source_system, qualified.source_record_id) =
           (base.dataset_version_id, base.source_system, base.source_record_id))
    order by coalesce(nullif(base.player_identity_key, ''), base.source_record_id),
      base.season_label desc nulls last, base.minutes desc nulls last, base.source_record_id, base.source_system, base.dataset_version_id
  ),
  ordered as (
    select
      representatives.source_record_id,
      representatives.dataset_version_id,
      representatives.source_system,
      row_number() over (
        order by
          case when lower(coalesce(p_sort, '')) = 'age' then representatives.age end asc nulls last,
          case when lower(coalesce(p_sort, '')) = 'matches' then representatives.matches end desc nulls last,
          representatives.minutes desc nulls last,
          representatives.player_name asc,
          representatives.source_record_id asc, representatives.source_system asc, representatives.dataset_version_id asc
      ) as page_order
    from representatives
  ),
  totals as (
    select count(*)::integer as total from ordered
  ),
  page as (
    select staged.*, version.import_batch_id, picked.page_order
    from (
      select source_record_id, dataset_version_id, source_system, page_order
      from ordered
      order by page_order
      limit greatest(1, least(50, coalesce(p_limit, 20)))
      offset greatest(0, coalesce(p_offset, 0))
    ) picked
    join public.scouting_import_stage_records staged
      on (staged.dataset_version_id, staged.source_system, staged.source_record_id) =
        (picked.dataset_version_id, picked.source_system, picked.source_record_id)
    join public.scouting_dataset_versions version on version.id = picked.dataset_version_id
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

revoke all on function public.search_active_scouting_country_players(text[], text[], integer, text, text, text, text, integer, integer, numeric, numeric, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.search_active_scouting_country_players(text[], text[], integer, text, text, text, text, integer, integer, numeric, numeric, text, text, integer, integer) to service_role;

notify pgrst, 'reload schema';
