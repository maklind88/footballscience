-- Store the versioned player symptom report alongside the existing daily Wellness answers.
begin;
set local lock_timeout = '5s';

create function app_private.valid_wellness_body_report(p_report jsonb)
returns boolean language plpgsql immutable strict security invoker set search_path = '' as $$
declare
  item jsonb;
  point jsonb;
  optional record;
  coordinate text;
  region text;
  chosen_id text;
  previous_id text;
  ids text[] := '{}';
  previous_ids text[] := '{}';
  uuid_pattern constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';
begin
  if jsonb_typeof(p_report) <> 'object' or octet_length(p_report::text) > 24576
    or not (p_report ?& array['version','mapVersion','mode','sensations'])
    or (p_report - array['version','mapVersion','mode','sensations']) <> '{}'::jsonb
    or p_report -> 'version' is distinct from '1'::jsonb
    or p_report ->> 'mapVersion' is distinct from 'athlete-v1'
    or jsonb_typeof(p_report -> 'sensations') <> 'array' then
    return false;
  end if;
  if p_report ->> 'mode' = 'none' then return jsonb_array_length(p_report -> 'sensations') = 0; end if;
  if p_report ->> 'mode' is distinct from 'reported'
    or jsonb_array_length(p_report -> 'sensations') not between 1 and 16 then return false; end if;

  for item in select value from jsonb_array_elements(p_report -> 'sensations') loop
    if jsonb_typeof(item) <> 'object'
      or not (item ?& array['id','region','view','type','intensity'])
      or (item - array['id','region','view','type','intensity','point','onset','development','triggers',
        'impact','note','previousId','status']) <> '{}'::jsonb
      or jsonb_typeof(item -> 'id') <> 'string'
      or coalesce(item ->> 'id', '') !~ uuid_pattern
      or coalesce(item ->> 'view', '') <> all (array['front','back','left','right'])
      or coalesce(item ->> 'type', '') <> all (array[
        'soreness','tightness','stiffness','dull-ache','sharp-pain','tenderness','burning','tingling',
        'numbness','swelling','instability','other'])
      or jsonb_typeof(item -> 'intensity') <> 'number'
      or item ->> 'intensity' !~ '^([0-9]|10)$' then
      return false;
    end if;
    region := item ->> 'region';
    if region is null or (
      app_private.canonical_wellness_pain_areas(array[region]) is null
      and region !~ '^(left|right)-(achilles|inner-ankle|outer-ankle|hip-flexor|outer-thigh|inner-thigh|patellar-tendon|inner-knee|outer-knee|upper-trapezius)$'
    ) then return false; end if;

    chosen_id := item ->> 'id';
    if chosen_id = any(ids) then return false; end if;
    ids := array_append(ids, chosen_id);
    if item ? 'previousId' then
      previous_id := item ->> 'previousId';
      if jsonb_typeof(item -> 'previousId') <> 'string' or coalesce(previous_id, '') !~ uuid_pattern
        or previous_id = chosen_id or previous_id = any(previous_ids) then return false; end if;
      previous_ids := array_append(previous_ids, previous_id);
    end if;

    for optional in
      select * from (values
        ('onset', array['today','during-training','after-training','during-match','after-match','existing']),
        ('development', array['better','same','worse']),
        ('impact', array['none','noticeable','slight','significant','unable']),
        ('status', array['new','ongoing','recurrent','resolved'])
      ) as allowed(field, codes)
    loop
      if item ? optional.field and coalesce(item ->> optional.field, '') <> all(optional.codes) then
        return false;
      end if;
    end loop;

    if item ? 'point' then
      point := item -> 'point';
      if jsonb_typeof(point) <> 'object' or not (point ?& array['view','x','y'])
        or (point - array['view','x','y']) <> '{}'::jsonb
        or point ->> 'view' is distinct from item ->> 'view' then return false; end if;
      foreach coordinate in array array['x','y'] loop
        if jsonb_typeof(point -> coordinate) <> 'number' then return false; end if;
        if (point ->> coordinate)::numeric not between 0 and 1
          or (point ->> coordinate)::numeric <> round((point ->> coordinate)::numeric, 4) then return false; end if;
      end loop;
    end if;

    if item ? 'triggers' then
      if jsonb_typeof(item -> 'triggers') <> 'array' then return false; end if;
      if jsonb_array_length(item -> 'triggers') > 11 or exists (
        select 1 from jsonb_array_elements(item -> 'triggers') as trigger(code)
        where coalesce(trigger.code #>> '{}', '') <> all(array[
          'rest','walking','jogging','acceleration','sprinting','deceleration','changing-direction',
          'jumping-landing','passing-shooting','stretching','specific-movement'])
      ) or (select count(distinct value) from jsonb_array_elements(item -> 'triggers'))
        <> jsonb_array_length(item -> 'triggers') then return false; end if;
    end if;

    if item ? 'note' and (jsonb_typeof(item -> 'note') <> 'string'
      or char_length(item ->> 'note') not between 1 and 200
      or item ->> 'note' ~ '[[:cntrl:]]'
      or item ->> 'note' is distinct from btrim(item ->> 'note')) then return false; end if;
  end loop;
  return true;
end;
$$;

alter table public.performance_player_daily_wellness add column body_report jsonb,
  add constraint performance_daily_wellness_body_report_valid check (
    body_report is null or app_private.valid_wellness_body_report(body_report)
  );

create index performance_daily_wellness_team_body_reports
  on public.performance_player_daily_wellness (organization_id, team_id, day)
  where body_report is not null;

create function app_private.read_wellness_body_reports(
  p_organization_id uuid, p_team_id uuid, p_player_id text, p_first_day date, p_last_day date
) returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('date', history.day, 'bodyReport', history.body_report)
    order by history.day desc), '[]'::jsonb)
  from (
    select day, body_report
    from public.performance_player_daily_wellness
    where (organization_id, team_id, player_id) = (p_organization_id, p_team_id, p_player_id)
      and day between p_first_day and p_last_day and body_report is not null
    order by day desc
    limit 30
  ) history;
$$;

create function app_private.access_player_daily_wellness_with_body_report(
  p_user_id uuid, p_player_id text, p_expected_day date,
  p_sleep_quality smallint, p_fatigue smallint, p_soreness smallint, p_stress smallint,
  p_pain_areas text[], p_body_report jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  today date := (statement_timestamp() at time zone 'America/New_York')::date;
  supplement boolean := p_body_report is not null and num_nonnulls(p_sleep_quality, p_fatigue, p_soreness, p_stress) = 0;
  binding record;
  result jsonb;
  history jsonb;
  stored_report jsonb;
begin
  if p_user_id is null or coalesce((select auth.uid()), p_user_id) is distinct from p_user_id
    or p_player_id is null or char_length(p_player_id) not between 1 and 193 then
    return jsonb_build_object('state', 'unavailable');
  end if;
  if p_body_report is not null and (p_pain_areas is not null or p_expected_day is null
    or app_private.valid_wellness_body_report(p_body_report) is distinct from true) then
    return jsonb_build_object('state', 'invalid');
  end if;

  select account.organization_id, account.team_id into binding
  from public.performance_player_accounts account
  join public.platform_teams team on (team.id, team.organization_id) = (account.team_id, account.organization_id)
  join public.platform_organizations organization on organization.id = team.organization_id
  where account.user_id = p_user_id and account.player_id = p_player_id
    and account.revoked_at is null and account.demo_until is null
    and team.status = 'active' and team.deleted_at is null
    and organization.status = 'active' and organization.deleted_at is null
    and team.metadata ->> 'legacyTeamId' = 'team-north-carolina-courage'
    and organization.metadata ->> 'legacyOrganization' = 'football-science-live'
  for share of account, team, organization;
  if not found or not app_private.performance_eligible_account(p_user_id) then
    return jsonb_build_object('state', 'unavailable');
  end if;
  if p_expected_day is not null and p_expected_day <> today then
    return jsonb_build_object('state', 'day-changed');
  end if;

  history := app_private.read_wellness_body_reports(binding.organization_id, binding.team_id, p_player_id,
    today - 30, today - 1);
  if p_body_report is not null and exists (
    with past as (
      select past_item.value ->> 'id' as id
      from jsonb_array_elements(history) old_report
      cross join lateral jsonb_array_elements(old_report.value -> 'bodyReport' -> 'sensations') past_item
    )
    select 1 from jsonb_array_elements(p_body_report -> 'sensations') incoming
    where (incoming.value ? 'previousId' and not exists (select 1 from past where id = incoming.value ->> 'previousId'))
      or exists (select 1 from past where id = incoming.value ->> 'id')
  ) then return jsonb_build_object('state', 'invalid-previous'); end if;

  result := app_private.access_player_daily_wellness_with_pain(p_user_id, p_player_id,
    case when supplement then null else p_expected_day end,
    p_sleep_quality, p_fatigue, p_soreness, p_stress, p_pain_areas);
  if result ? 'state' then return result; end if;
  if result -> 'entry' = 'null'::jsonb then
    return case when supplement then jsonb_build_object('state', 'checkin-required')
      else result || jsonb_build_object('history', history) end;
  end if;

  if p_body_report is not null then
    update public.performance_player_daily_wellness wellness set body_report = p_body_report
    where (wellness.organization_id, wellness.team_id, wellness.player_id, wellness.day) =
      (binding.organization_id, binding.team_id, p_player_id, today) and wellness.body_report is null
    returning wellness.body_report into stored_report;
  end if;
  if stored_report is null then
    select wellness.body_report into stored_report from public.performance_player_daily_wellness wellness
    where (wellness.organization_id, wellness.team_id, wellness.player_id, wellness.day) =
      (binding.organization_id, binding.team_id, p_player_id, today);
  end if;
  if p_body_report is not null and stored_report is distinct from p_body_report then
    return jsonb_build_object('state', 'body-report-answered');
  end if;
  if stored_report is not null then result := jsonb_set(result, '{entry,bodyReport}', stored_report); end if;
  return result || jsonb_build_object('history', history);
end;
$$;

create function public.access_player_daily_wellness_with_body_report(
  p_user_id uuid, p_player_id text, p_expected_day date default null,
  p_sleep_quality smallint default null, p_fatigue smallint default null, p_soreness smallint default null,
  p_stress smallint default null, p_pain_areas text[] default null, p_body_report jsonb default null
) returns jsonb language sql security invoker set search_path = '' as $$
  select app_private.access_player_daily_wellness_with_body_report(p_user_id, p_player_id, p_expected_day,
    p_sleep_quality, p_fatigue, p_soreness, p_stress, p_pain_areas, p_body_report);
$$;

create function app_private.require_wellness_medical_team(p_actor_id uuid, p_organization_id uuid, p_team_id uuid)
returns void language plpgsql stable security invoker set search_path = '' as $$
begin
  if p_actor_id is null or coalesce((select auth.uid()), p_actor_id) is distinct from p_actor_id
    or not app_private.leaderboard_actor_has_role(p_actor_id, p_organization_id, p_team_id, array['medical'])
    or not exists (
      select 1 from public.platform_teams team
      join public.platform_organizations organization on organization.id = team.organization_id
      where (team.organization_id, team.id) = (p_organization_id, p_team_id)
        and team.status = 'active' and team.deleted_at is null and organization.status = 'active' and organization.deleted_at is null
        and team.metadata ->> 'legacyTeamId' = 'team-north-carolina-courage'
        and organization.metadata ->> 'legacyOrganization' = 'football-science-live'
    ) then
    raise exception 'Active Medical team membership required.' using errcode = '42501';
  end if;
end;
$$;

create function public.read_performance_medical_wellness_body_reports(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_player_id text
) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  today date := (statement_timestamp() at time zone 'America/New_York')::date;
begin
  perform app_private.require_wellness_medical_team(p_actor_id, p_organization_id, p_team_id);
  if p_player_id is null or char_length(p_player_id) not between 1 and 193 then
    raise exception 'Choose one valid Squad player.' using errcode = '22023';
  end if;

  return app_private.read_wellness_body_reports(p_organization_id, p_team_id, p_player_id, today - 29, today);
end;
$$;

create function public.read_performance_medical_wellness_body_heatmap(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid
) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  today date := (statement_timestamp() at time zone 'America/New_York')::date;
begin
  perform app_private.require_wellness_medical_team(p_actor_id, p_organization_id, p_team_id);

  return (
    with daily_regions as (
      select distinct wellness.player_id, wellness.day, sensation.value ->> 'region' as region
      from public.performance_player_daily_wellness wellness
      cross join lateral jsonb_array_elements(wellness.body_report -> 'sensations') sensation
      where (wellness.organization_id, wellness.team_id) = (p_organization_id, p_team_id)
        and wellness.day between today - 29 and today
        and wellness.body_report is not null
        and sensation.value ->> 'status' is distinct from 'resolved'
    ), counts as (
      select region, count(distinct player_id) as players, count(*) as reports
      from daily_regions
      group by region
    )
    select jsonb_build_object('from', today - 29, 'through', today, 'regions',
      coalesce(jsonb_agg(jsonb_build_object('region', region, 'players', players, 'reports', reports)
        order by players desc, reports desc, region), '[]'::jsonb))
    from counts
  );
end;
$$;

-- Reuse the existing selected-player Performance projection. New detailed
-- anatomy is grouped into display areas without exposing body reports.
create or replace function public.read_performance_player_checkin_pain_areas(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_week date, p_player_id text
) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  if (select auth.uid()) is not null and (select auth.uid()) is distinct from p_actor_id then
    raise exception 'Performance staff membership required.' using errcode = '42501';
  end if;
  if not app_private.leaderboard_actor_has_role(p_actor_id, p_organization_id, p_team_id,
    array['admin','club-admin','team-admin','performance']) then
    raise exception 'Performance staff membership required.' using errcode = '42501';
  end if;
  if p_week is null or not isfinite(p_week) or extract(isodow from p_week) <> 1
    or p_player_id is null or char_length(p_player_id) not between 1 and 193 then
    raise exception 'Choose one player and a valid week.' using errcode = '22023';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object('date', daily.day, 'painAreas', daily.regions) order by daily.day)
    from (
      select wellness.day, array_agg(distinct area.region order by area.region) as regions
      from public.performance_player_daily_wellness wellness
      cross join lateral (
        select unnest(wellness.pain_areas) as region
        union all
        select case stem
          when 'achilles' then side || '-ankle'
          when 'inner-ankle' then side || '-ankle'
          when 'outer-ankle' then side || '-ankle'
          when 'hip-flexor' then side || '-hip'
          when 'outer-thigh' then side || '-thigh'
          when 'inner-thigh' then side || '-thigh'
          when 'patellar-tendon' then side || '-knee'
          when 'inner-knee' then side || '-knee'
          when 'outer-knee' then side || '-knee'
          when 'upper-trapezius' then side || '-shoulder'
          else code end as region
        from jsonb_array_elements(wellness.body_report -> 'sensations') sensation
        cross join lateral (
          select sensation.value ->> 'region' as code,
            split_part(sensation.value ->> 'region', '-', 1) as side,
            regexp_replace(sensation.value ->> 'region', '^(left|right)-', '') as stem
        ) shape
        where sensation.value ->> 'status' is distinct from 'resolved'
      ) area
      where (wellness.organization_id, wellness.team_id, wellness.player_id) =
        (p_organization_id, p_team_id, p_player_id) and wellness.day >= p_week and wellness.day < p_week + 7
      group by wellness.day
    ) daily
  ), '[]'::jsonb);
end;
$$;

revoke all on function app_private.valid_wellness_body_report(jsonb),
  app_private.read_wellness_body_reports(uuid, uuid, text, date, date),
  app_private.access_player_daily_wellness_with_body_report(uuid, text, date, smallint, smallint, smallint, smallint, text[], jsonb),
  app_private.require_wellness_medical_team(uuid, uuid, uuid),
  public.access_player_daily_wellness_with_body_report(uuid, text, date, smallint, smallint, smallint, smallint, text[], jsonb),
  public.read_performance_medical_wellness_body_reports(uuid, uuid, uuid, text),
  public.read_performance_medical_wellness_body_heatmap(uuid, uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function app_private.read_wellness_body_reports(uuid, uuid, text, date, date),
  app_private.access_player_daily_wellness_with_body_report(uuid, text, date, smallint, smallint, smallint, smallint, text[], jsonb),
  app_private.require_wellness_medical_team(uuid, uuid, uuid),
  public.access_player_daily_wellness_with_body_report(uuid, text, date, smallint, smallint, smallint, smallint, text[], jsonb),
  public.read_performance_medical_wellness_body_reports(uuid, uuid, uuid, text),
  public.read_performance_medical_wellness_body_heatmap(uuid, uuid, uuid)
  to service_role;

commit;
