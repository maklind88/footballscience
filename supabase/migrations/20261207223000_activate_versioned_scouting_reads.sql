-- Serve the active immutable scouting dataset directly instead of copying it
-- into the legacy canonical tables during publication.

alter table public.scouting_import_stage_records
  add column if not exists search_text text generated always as (
    lower(
      coalesce(player_name, '') || ' ' ||
      coalesce(team_name, '') || ' ' ||
      coalesce(league_name, '') || ' ' ||
      coalesce(season_label, '') || ' ' ||
      coalesce(position_text, '')
    )
  ) stored;

create index if not exists scouting_stage_records_version_page_idx
  on public.scouting_import_stage_records (dataset_version_id, minutes desc, player_name asc);

create index if not exists scouting_stage_records_version_team_season_idx
  on public.scouting_import_stage_records (dataset_version_id, team_name, season_label);

create index if not exists scouting_stage_records_version_identity_idx
  on public.scouting_import_stage_records (dataset_version_id, player_identity_key, season_label desc, minutes desc);

create index if not exists scouting_stage_records_search_trgm_idx
  on public.scouting_import_stage_records using gin (search_text extensions.gin_trgm_ops);

create or replace view public.scouting_active_dataset_records
with (security_invoker = true)
as
select
  staged.source_record_id as id,
  staged.dataset_version_id,
  version.import_batch_id,
  null::uuid as player_id,
  staged.fsdb_player_id,
  staged.record_key,
  staged.player_identity_key,
  staged.source_system,
  staged.source_player_id,
  staged.source_record_id,
  staged.source_aliases,
  staged.canonical_name,
  staged.sort_name,
  staged.player_name,
  staged.team_name,
  staged.team_within_timeframe,
  staged.league_name,
  staged.season_label,
  staged.position_text,
  staged.position_group,
  staged.age,
  staged.matches,
  staged.minutes,
  staged.birth_country,
  staged.passport_country,
  staged.height_cm,
  staged.weight_kg,
  staged.date_of_birth,
  staged.metrics,
  staged.external_refs,
  staged.player_metadata,
  staged.record_metadata as metadata,
  staged.search_text,
  'active'::text as status,
  null::timestamptz as deleted_at,
  staged.created_at as updated_at
from public.scouting_import_stage_records staged
join public.scouting_dataset_versions version
  on version.id = staged.dataset_version_id
 and version.status = 'active'
where staged.validation_status <> 'blocked'
  and version.organization_id is null and version.team_id is null;

create or replace view public.scouting_active_dataset_metrics
with (security_invoker = true)
as
select
  staged.dataset_version_id,
  staged.metric_key,
  staged.label,
  staged.category,
  staged.unit,
  staged.direction,
  staged.source_column,
  staged.display_order,
  staged.metadata,
  'active'::text as status
from public.scouting_import_stage_metrics staged
join public.scouting_dataset_versions version
  on version.id = staged.dataset_version_id
 and version.status = 'active'
where version.organization_id is null and version.team_id is null;

create or replace function public.get_scouting_filter_options()
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $$
  with source_rows as (
    select league_name, team_name, season_label, position_text
    from public.scouting_active_dataset_records
    union all
    select league_name, team_name, season_label, position_text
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

create or replace function public.publish_scouting_dataset_version(
  p_dataset_version_id uuid,
  p_actor_id uuid,
  p_rollback boolean default false
)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  target_version public.scouting_dataset_versions%rowtype;
  previous_version_id uuid;
  actual_rows integer := 0;
  actual_metrics integer := 0;
  v_activated_at timestamptz := now();
begin
  select * into target_version
  from public.scouting_dataset_versions
  where id = p_dataset_version_id
  for update;

  if target_version.id is null then
    raise exception 'Unknown scouting dataset version.';
  end if;

  if (not p_rollback and target_version.status <> 'validated')
     or (p_rollback and target_version.status not in ('active', 'superseded', 'rolled_back')) then
    raise exception 'Scouting dataset version cannot be activated from status %.', target_version.status;
  end if;

  if exists (
    select 1
    from public.scouting_import_validations validation
    where validation.dataset_version_id = target_version.id
      and validation.severity = 'blocker'
      and validation.status = 'failed'
  ) then
    raise exception 'Scouting dataset version has unresolved validation blockers.';
  end if;

  select count(*)::integer into actual_rows
  from public.scouting_import_stage_records
  where dataset_version_id = target_version.id
    and validation_status <> 'blocked';

  select count(*)::integer into actual_metrics
  from public.scouting_import_stage_metrics
  where dataset_version_id = target_version.id;

  if actual_rows <> target_version.expected_row_count
     or actual_rows <> target_version.staged_row_count
     or actual_metrics <> target_version.expected_metric_count
     or actual_metrics <> target_version.staged_metric_count then
    raise exception 'Scouting dataset version dimensions changed after validation.';
  end if;

  select id into previous_version_id
  from public.scouting_dataset_versions
  where status = 'active'
    and organization_id is not distinct from target_version.organization_id
    and team_id is not distinct from target_version.team_id
    and id <> target_version.id
  limit 1
  for update;

  update public.scouting_dataset_versions
  set status = case when p_rollback then 'rolled_back' else 'superseded' end
  where id = previous_version_id;

  update public.scouting_dataset_versions
  set status = 'active',
      activated_by = p_actor_id,
      activated_at = v_activated_at,
      rollback_from_version_id = case when p_rollback then previous_version_id else null end
  where id = target_version.id;

  update public.scouting_import_batches
  set status = 'published',
      published_by = p_actor_id,
      published_at = v_activated_at,
      row_count = actual_rows,
      metric_count = actual_metrics
  where id = target_version.import_batch_id;

  return jsonb_build_object(
    'datasetVersionId', target_version.id,
    'previousDatasetVersionId', previous_version_id,
    'rowCount', actual_rows,
    'metricCount', actual_metrics,
    'publishedRows', actual_rows,
    'status', 'active',
    'readMode', 'versioned',
    'rollback', p_rollback,
    'activatedAt', v_activated_at
  );
end;
$$;

revoke all on public.scouting_active_dataset_records from public, anon, authenticated;
revoke all on public.scouting_active_dataset_metrics from public, anon, authenticated;
grant select on public.scouting_active_dataset_records to service_role;
grant select on public.scouting_active_dataset_metrics to service_role;

revoke all on function public.get_scouting_filter_options() from public, anon, authenticated;
revoke all on function public.publish_scouting_dataset_version(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.get_scouting_filter_options() to service_role;
grant execute on function public.publish_scouting_dataset_version(uuid, uuid, boolean) to service_role;
