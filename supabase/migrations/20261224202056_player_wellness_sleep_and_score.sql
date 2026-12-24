-- FS Player's duration belongs to the same write-once check-in as the four ratings.
-- Null means unanswered. Imported durations and scores retain their own scales.
alter table public.performance_player_daily_wellness
  add column sleep_minutes smallint check (sleep_minutes between 0 and 1440);

-- Only the two authorized wrappers below can execute this projection. A season
-- must have dated boundaries and an unambiguous Platform-to-Squad mapping.
create function app_private.daily_wellness_metrics(
  p_organization_id uuid, p_team_id uuid, p_player_id text, p_day date
) returns jsonb language sql stable security invoker set search_path = '' as $$
  with links as (
    select l.module_id, l.module_record_id from public.platform_tenant_links l
    where (l.organization_id, l.team_id) = (p_organization_id, p_team_id)
      and l.module_table = 'squad_teams' and l.status = 'active'
  ), seasons as (
    select s.id, s.starts_on, s.ends_on
    from public.squad_teams t
    join public.squad_seasons s on (s.organization_id, s.team_id) = (t.organization_id, t.id)
    where t.status = 'active' and isfinite(s.starts_on) and isfinite(s.ends_on)
      and s.starts_on <= s.ends_on
      and (t.id <> p_team_id or t.organization_id = p_organization_id)
      and (t.id = p_team_id or exists (select 1 from links where module_record_id = t.id))
      and not exists (select 1 from links where module_id not in ('squad','player-profiles')
        or module_id is null or module_record_id is distinct from t.id)
  ), current_season as (
    select * from seasons where p_day between starts_on and ends_on
  ), previous as (
    select count(*) as n, round(avg((w.sleep_quality + w.fatigue + w.soreness + w.stress) / 4.0), 2) as average
    from public.performance_player_daily_wellness w
    join current_season s on w.day >= s.starts_on and w.day < p_day
    where (w.organization_id, w.team_id, w.player_id) = (p_organization_id, p_team_id, p_player_id)
      and (select count(*) from current_season) = 1
      and not exists (select 1 from seasons other where other.id <> s.id and w.day between other.starts_on and other.ends_on)
  )
  select jsonb_build_object(
    'wellnessScore', round((w.sleep_quality + w.fatigue + w.soreness + w.stress) / 4.0, 2),
    'seasonCount', previous.n, 'seasonAverage', previous.average
  ) || case when w.sleep_minutes is null then '{}'::jsonb else jsonb_build_object('sleepMinutes', w.sleep_minutes) end
  from public.performance_player_daily_wellness w cross join previous
  where (w.organization_id, w.team_id, w.player_id, w.day) = (p_organization_id, p_team_id, p_player_id, p_day);
$$;

revoke all on function app_private.daily_wellness_metrics(uuid, uuid, text, date)
  from public, anon, authenticated, service_role;

create function app_private.access_player_daily_wellness_with_sleep(
  p_user_id uuid, p_player_id text, p_expected_day date,
  p_sleep_quality smallint, p_fatigue smallint, p_soreness smallint, p_stress smallint,
  p_pain_areas text[], p_body_report jsonb, p_sleep_minutes integer, p_body_enabled boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  result jsonb;
  binding record;
  metrics jsonb;
begin
  if p_body_enabled is null or (not p_body_enabled and p_body_report is not null) then
    return jsonb_build_object('state', 'invalid');
  end if;
  if p_sleep_minutes is not null then
    if p_expected_day is null or p_sleep_minutes not between 0 and 1440
      or num_nonnulls(p_sleep_quality, p_fatigue, p_soreness, p_stress) <> 4
      or p_sleep_quality not between 1 and 5 or p_fatigue not between 1 and 5
      or p_soreness not between 1 and 5 or p_stress not between 1 and 5 then
      return jsonb_build_object('state', 'invalid');
    end if;
    -- Reuse the canonical actor, binding, account eligibility and team locks.
    result := app_private.access_player_daily_wellness(p_user_id, p_player_id, null, null, null, null, null);
    if result ? 'state' then return result; end if;
    if p_expected_day is distinct from (result ->> 'date')::date then
      return jsonb_build_object('state', 'day-changed');
    end if;
    select account.organization_id, account.team_id into strict binding
    from public.performance_player_accounts account where account.user_id = p_user_id
      and account.player_id = p_player_id and account.revoked_at is null;

    -- Reserve the complete row, never amend an old entry. The unique daily key
    -- serializes races with both new and legacy versions of the app.
    insert into public.performance_player_daily_wellness
      (organization_id, team_id, player_id, day, sleep_quality, fatigue, soreness, stress, submitted_at, sleep_minutes)
    values (binding.organization_id, binding.team_id, p_player_id, p_expected_day,
      p_sleep_quality, p_fatigue, p_soreness, p_stress, statement_timestamp(), p_sleep_minutes)
    on conflict (organization_id, team_id, player_id, day) do nothing;
    if not found and not exists (
      select 1 from public.performance_player_daily_wellness w
      where (w.organization_id, w.team_id, w.player_id, w.day) =
        (binding.organization_id, binding.team_id, p_player_id, p_expected_day)
        and w.sleep_minutes = p_sleep_minutes
    ) then return jsonb_build_object('state', 'answered'); end if;
  end if;

  if p_body_enabled then
    result := app_private.access_player_daily_wellness_with_body_report(p_user_id, p_player_id, p_expected_day,
      p_sleep_quality, p_fatigue, p_soreness, p_stress, p_pain_areas, p_body_report);
  else
    result := app_private.access_player_daily_wellness_with_pain(p_user_id, p_player_id, p_expected_day,
      p_sleep_quality, p_fatigue, p_soreness, p_stress, p_pain_areas);
  end if;
  -- Rejecting the body or pain component must roll back any reservation too.
  if result ? 'state' then raise exception using errcode = 'PWL01'; end if;
  if result -> 'entry' = 'null'::jsonb then return result; end if;
  select app_private.daily_wellness_metrics(account.organization_id, account.team_id, p_player_id, (result ->> 'date')::date)
    into strict metrics
  from public.performance_player_accounts account where account.user_id = p_user_id
    and account.player_id = p_player_id and account.revoked_at is null;
  if metrics is null then raise exception 'Check-in unavailable'; end if;
  return jsonb_set(result, '{entry}', (result -> 'entry') || metrics);
exception when sqlstate 'PWL01' then return result;
end;
$$;

create function public.access_player_daily_wellness_with_sleep(
  p_user_id uuid, p_player_id text, p_expected_day date default null,
  p_sleep_quality smallint default null, p_fatigue smallint default null, p_soreness smallint default null,
  p_stress smallint default null, p_pain_areas text[] default null, p_body_report jsonb default null,
  p_sleep_minutes integer default null, p_body_enabled boolean default false
) returns jsonb language sql security invoker set search_path = '' as $$
  select app_private.access_player_daily_wellness_with_sleep(p_user_id, p_player_id, p_expected_day,
    p_sleep_quality, p_fatigue, p_soreness, p_stress, p_pain_areas, p_body_report, p_sleep_minutes, p_body_enabled);
$$;

create function app_private.read_performance_player_checkins_with_sleep(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid,
  p_week date, p_player_ids text[], p_activity_ids text[]
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
  answers jsonb;
begin
  if p_actor_id is null or coalesce((select auth.uid()), p_actor_id) is distinct from p_actor_id then
    raise exception 'Performance staff membership required.' using errcode = '42501';
  end if;
  -- The existing RPC checks the actor's active Performance/admin membership,
  -- limits the week and roster, and gives player answers priority over imports.
  result := public.read_performance_player_checkins(
    p_actor_id, p_organization_id, p_team_id, p_week, p_player_ids, p_activity_ids
  );
  select coalesce(jsonb_agg(case when item ->> 'source' = 'player'
      then item || app_private.daily_wellness_metrics(p_organization_id, p_team_id,
        item ->> 'playerId', (item ->> 'date')::date)
      else item end order by position), '[]'::jsonb) into answers
    from jsonb_array_elements(result -> 'wellness') with ordinality as items(item, position);
  return jsonb_set(result, '{wellness}', answers);
end;
$$;

create function public.read_performance_player_checkins_with_sleep(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid,
  p_week date, p_player_ids text[], p_activity_ids text[]
) returns jsonb language sql stable security invoker set search_path = '' as $$
  select app_private.read_performance_player_checkins_with_sleep(
    p_actor_id, p_organization_id, p_team_id, p_week, p_player_ids, p_activity_ids
  );
$$;

revoke all on function
  app_private.access_player_daily_wellness_with_sleep(uuid, text, date, smallint, smallint, smallint, smallint, text[], jsonb, integer, boolean),
  public.access_player_daily_wellness_with_sleep(uuid, text, date, smallint, smallint, smallint, smallint, text[], jsonb, integer, boolean),
  app_private.read_performance_player_checkins_with_sleep(uuid, uuid, uuid, date, text[], text[]),
  public.read_performance_player_checkins_with_sleep(uuid, uuid, uuid, date, text[], text[])
  from public, anon, authenticated, service_role;

grant execute on function
  app_private.access_player_daily_wellness_with_sleep(uuid, text, date, smallint, smallint, smallint, smallint, text[], jsonb, integer, boolean),
  public.access_player_daily_wellness_with_sleep(uuid, text, date, smallint, smallint, smallint, smallint, text[], jsonb, integer, boolean),
  app_private.read_performance_player_checkins_with_sleep(uuid, uuid, uuid, date, text[], text[]),
  public.read_performance_player_checkins_with_sleep(uuid, uuid, uuid, date, text[], text[])
  to service_role;
