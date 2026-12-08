-- Store exact rounded-percentile boundaries, not player rows, for each cohort.
create table if not exists public.scouting_benchmark_distributions (
  dataset_version_id uuid not null references public.scouting_dataset_versions(id) on delete cascade,
  organization_id uuid references public.squad_organizations(id) on delete set null,
  team_id uuid references public.squad_teams(id) on delete set null,
  cohort text not null,
  metric_key text not null,
  sample_size integer not null check (sample_size >= 0),
  boundaries numeric[] not null,
  primary key (dataset_version_id, cohort, metric_key)
);

alter table public.scouting_benchmark_distributions enable row level security;
alter table public.scouting_benchmark_distributions drop constraint if exists scouting_benchmark_distributions_sample_size_check;
alter table public.scouting_benchmark_distributions add constraint scouting_benchmark_distributions_sample_size_check check (sample_size >= 0);
revoke all on public.scouting_benchmark_distributions from anon, authenticated;
revoke all on public.scouting_benchmark_distributions from public;
grant select, insert on public.scouting_benchmark_distributions to service_role;

create index if not exists scouting_stage_records_version_source_idx
  on public.scouting_import_stage_records (dataset_version_id, source_record_id);

create or replace function public.build_scouting_benchmark_distributions(p_version uuid, p_metric text)
returns integer
language plpgsql
set search_path = public, pg_temp
as $$
declare
  inserted integer;
begin
  if not exists (select 1 from public.scouting_dataset_versions
    where id = p_version and status in ('validated', 'active')
      and organization_id is null and team_id is null) then
    raise exception 'Expected a validated or active shared Scouting dataset.';
  end if;
  if p_metric not in ('minutes', 'matches', 'age') and not exists (
    select 1 from public.scouting_import_stage_metrics
    where dataset_version_id = p_version and metric_key = p_metric
  ) then
    raise exception 'Unknown Scouting dataset metric.';
  end if;
  if exists (select 1 from public.scouting_benchmark_distributions where dataset_version_id = p_version and metric_key = p_metric) then
    return 0;
  end if;

  with values_by_record as materialized (
    select r.organization_id, r.team_id, r.position_group, coalesce(r.league_name, '') as league,
      coalesce(r.season_label, '') as season, r.age, metric.value as value
    from public.scouting_import_stage_records r
    cross join lateral (select case p_metric
      when 'minutes' then r.minutes when 'matches' then r.matches when 'age' then r.age
      else case jsonb_typeof(r.metrics -> p_metric)
        when 'object' then (r.metrics #>> array[p_metric, 'value'])::numeric
        when 'number' then (r.metrics ->> p_metric)::numeric end end as value) metric
    where r.dataset_version_id = p_version and r.validation_status <> 'blocked'
      and r.minutes >= 450 and metric.value is not null
  ), samples as (
    select organization_id, team_id, cohort.key, count(*)::integer as n,
      array_agg(value order by value) as sorted_values
    from values_by_record r
    cross join lateral (values
      (jsonb_build_array('position', r.position_group)::text),
      (jsonb_build_array('league-position', r.position_group, r.league)::text),
      (jsonb_build_array('season-position', r.position_group, r.season)::text),
      (jsonb_build_array('league-season-position', r.position_group, r.league, r.season)::text),
      (jsonb_build_array('age-position', r.position_group, case
        when r.age is null then 'unknown' when r.age <= 20 then 'u20'
        when r.age <= 23 then 'u23' when r.age <= 27 then 'prime' else 'senior' end)::text),
      ('["all"]'::jsonb::text)
    ) cohort(key)
    group by organization_id, team_id, cohort.key
  )
  insert into public.scouting_benchmark_distributions
    (dataset_version_id, organization_id, team_id, cohort, metric_key, sample_size, boundaries)
  select p_version, organization_id, team_id, key, p_metric, n,
    case when n = 1 then array[]::numeric[] when n <= 100 then sorted_values else array(
      select sorted_values[((n::bigint * (2 * percentile - 1) + 199) / 200)::integer]
      from generate_series(1, 100) percentile
    ) end
  from (
    select * from samples
    union all
    select v.organization_id, v.team_id, '["all"]'::jsonb::text, 0, array[]::numeric[]
    from public.scouting_dataset_versions v
    where v.id = p_version and not exists (select 1 from samples)
  ) prepared
  on conflict (dataset_version_id, cohort, metric_key) do nothing;
  get diagnostics inserted = row_count;
  return inserted;
end;
$$;

create or replace function public.require_active_scouting_benchmarks()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.organization_id is null and new.team_id is null and exists (
    select required.metric_key from (
      select metric_key from public.scouting_import_stage_metrics where dataset_version_id = new.id
      union select unnest(array['minutes', 'matches', 'age'])
    ) required
    where not exists (select 1 from public.scouting_benchmark_distributions
      where dataset_version_id = new.id and cohort = '["all"]'::jsonb::text and metric_key = required.metric_key)
  ) then
    raise exception 'Prepare Scouting benchmarks before publishing the dataset.';
  end if;
  return new;
end;
$$;

drop trigger if exists scouting_prepare_active_benchmarks on public.scouting_dataset_versions;
create trigger scouting_prepare_active_benchmarks
after update of status on public.scouting_dataset_versions
for each row when (new.status = 'active' and old.status is distinct from new.status)
execute function public.require_active_scouting_benchmarks();

create or replace function public.scouting_benchmark_upper_bound(p_boundaries numeric[], p_value numeric)
returns integer
language plpgsql
immutable strict
set search_path = public, pg_temp
as $$
declare
  lo integer := 1;
  hi integer := cardinality(p_boundaries) + 1;
  mid integer;
begin
  while lo < hi loop
    mid := (lo + hi) / 2;
    if p_boundaries[mid] <= p_value then lo := mid + 1;
    else hi := mid;
    end if;
  end loop;
  return lo;
end;
$$;

create or replace function public.get_scouting_record_benchmarks(p_version uuid, p_record_ids text[], p_include_average boolean)
returns jsonb
language sql stable
set search_path = public, pg_temp
set work_mem = '8MB'
as $$
  with seasons as materialized (
    select r.source_record_id, r.position_group, coalesce(r.league_name, '') as league,
      coalesce(r.season_label, '') as season, r.age, r.minutes,
      r.metrics || jsonb_build_object('minutes', r.minutes, 'matches', r.matches, 'age', r.age) as metrics
    from public.scouting_import_stage_records r
    join public.scouting_dataset_versions v on v.id = r.dataset_version_id
    where r.dataset_version_id = p_version and v.status = 'active'
      and v.organization_id is null and v.team_id is null
      and r.source_record_id = any (p_record_ids[1:50]) and r.validation_status <> 'blocked'
  ), latest as (
    select * from seasons where p_include_average
    order by (select max(y[1]::integer) from regexp_matches(season, '[0-9]{4}', 'g') y) desc nulls last,
      minutes desc nulls last, array_position(p_record_ids, source_record_id)
    limit 1
  ), averaged_values as (
    select entry.key, sum(metric.value::numeric * greatest(1, r.minutes)) / sum(greatest(1, r.minutes)) as value
    from seasons r
    cross join lateral jsonb_each(r.metrics) entry
    cross join lateral (select case jsonb_typeof(entry.value)
      when 'object' then entry.value -> 'value' else entry.value end as value) metric
    where p_include_average and jsonb_typeof(metric.value) = 'number' and entry.key <> 'age'
    group by entry.key
  ), targets as (
    select source_record_id, position_group, league, season, age, metrics, false as is_average from seasons
    union all
    select source_record_id, position_group, league, null, age,
      (select coalesce(jsonb_object_agg(key, case key when 'minutes' then round(value)
        when 'matches' then round(value, 1) else value end), '{}'::jsonb) from averaged_values)
        || jsonb_build_object('age', age), true
    from latest
  ), rank_rows as materialized (
    select r.source_record_id, r.is_average, entry.key as metric_key, cohort.mode, d.sample_size,
      case when d.sample_size = 1 then 50
        when d.sample_size <= 100 then round(100.0 * (public.scouting_benchmark_upper_bound(d.boundaries, metric.value::numeric) - 1) / d.sample_size)::integer
        else public.scouting_benchmark_upper_bound(d.boundaries, metric.value::numeric) - 1 end as rank
    from targets r
    cross join lateral jsonb_each(r.metrics) entry
    cross join lateral (select case jsonb_typeof(entry.value)
      when 'object' then entry.value -> 'value' else entry.value end as value) metric
    cross join lateral (values
      ('p', jsonb_build_array('position', r.position_group)::text),
      ('l', jsonb_build_array('league-position', r.position_group, r.league)::text),
      ('s', jsonb_build_array('season-position', r.position_group, r.season)::text),
      ('ls', jsonb_build_array('league-season-position', r.position_group, r.league, r.season)::text),
      ('a', jsonb_build_array('age-position', r.position_group, case
        when r.age is null then 'unknown' when r.age <= 20 then 'u20'
        when r.age <= 23 then 'u23' when r.age <= 27 then 'prime' else 'senior' end)::text),
      ('g', '["all"]'::jsonb::text)
    ) cohort(mode, key)
    join public.scouting_benchmark_distributions d
      on d.dataset_version_id = p_version and d.cohort = cohort.key and d.metric_key = entry.key
    where jsonb_typeof(metric.value) = 'number' and d.sample_size > 0
      and (not r.is_average or cohort.mode not in ('s', 'ls'))
  ), scores as (
    select source_record_id, is_average, metric_key, jsonb_object_agg(mode, jsonb_build_array(sample_size, rank)) as modes
    from rank_rows
    group by source_record_id, is_average, metric_key
  ), by_record as (
    select source_record_id, is_average, jsonb_object_agg(metric_key, modes) as benchmarks
    from scores group by source_record_id, is_average
  ), results as (
    select t.source_record_id, t.is_average, coalesce(b.benchmarks, '{}'::jsonb) as benchmarks
    from targets t left join by_record b using (source_record_id, is_average)
  ), records as (
    select coalesce(jsonb_object_agg(source_record_id, benchmarks), '{}'::jsonb) as payload
    from results where not is_average
  )
  select case when p_include_average then jsonb_build_object('records', payload,
    'average', (select benchmarks from results where is_average)) else payload end from records;
$$;

revoke all on function public.build_scouting_benchmark_distributions(uuid, text) from public, anon, authenticated;
revoke all on function public.require_active_scouting_benchmarks() from public, anon, authenticated;
revoke all on function public.scouting_benchmark_upper_bound(numeric[], numeric) from public, anon, authenticated;
revoke all on function public.get_scouting_record_benchmarks(uuid, text[], boolean) from public, anon, authenticated;
grant execute on function public.build_scouting_benchmark_distributions(uuid, text) to service_role;
grant execute on function public.require_active_scouting_benchmarks() to service_role;
grant execute on function public.scouting_benchmark_upper_bound(numeric[], numeric) to service_role;
grant execute on function public.get_scouting_record_benchmarks(uuid, text[], boolean) to service_role;
