create table public.performance_player_daily_wellness (
  organization_id uuid not null,
  team_id uuid not null,
  player_id text not null check (char_length(player_id) between 1 and 193),
  day date not null,
  sleep_quality smallint not null check (sleep_quality between 1 and 5),
  fatigue smallint not null check (fatigue between 1 and 5),
  soreness smallint not null check (soreness between 1 and 5),
  stress smallint not null check (stress between 1 and 5),
  submitted_at timestamptz not null,
  primary key (organization_id, team_id, player_id, day),
  foreign key (team_id, organization_id) references public.platform_teams(id, organization_id) on delete restrict
);

alter table public.performance_player_daily_wellness enable row level security;
revoke all on public.performance_player_daily_wellness from public, anon, authenticated, service_role;
grant select on public.performance_player_daily_wellness to service_role;

create function app_private.access_player_daily_wellness(
  p_user_id uuid, p_player_id text, p_expected_day date,
  p_sleep_quality smallint, p_fatigue smallint, p_soreness smallint, p_stress smallint
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  received_at timestamptz := statement_timestamp();
  today date := (received_at at time zone 'America/New_York')::date;
  answer_count integer := num_nonnulls(p_sleep_quality, p_fatigue, p_soreness, p_stress);
  binding record;
  entry public.performance_player_daily_wellness%rowtype;
begin
  if p_user_id is null or coalesce((select auth.uid()), p_user_id) is distinct from p_user_id then
    return jsonb_build_object('state', 'unavailable');
  end if;
  if p_player_id is null or char_length(p_player_id) not between 1 and 193
    or (p_expected_day is null and answer_count <> 0)
    or (p_expected_day is not null and (
      answer_count <> 4 or p_sleep_quality not between 1 and 5 or p_fatigue not between 1 and 5
      or p_soreness not between 1 and 5 or p_stress not between 1 and 5
    )) then
    return jsonb_build_object('state', 'invalid');
  end if;

  -- Share-lock the authorization rows against unlinking or deactivation until the RPC finishes.
  select account.organization_id, account.team_id into binding
  from public.performance_player_accounts account
  join public.platform_teams team on team.id = account.team_id and team.organization_id = account.organization_id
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

  if p_expected_day is not null then
    if p_expected_day <> today then
      return jsonb_build_object('state', 'day-changed');
    end if;

    insert into public.performance_player_daily_wellness
      (organization_id, team_id, player_id, day, sleep_quality, fatigue, soreness, stress, submitted_at)
    values
      (binding.organization_id, binding.team_id, p_player_id, today, p_sleep_quality, p_fatigue, p_soreness, p_stress, received_at)
    on conflict (organization_id, team_id, player_id, day) do nothing;
  end if;

  select * into entry
  from public.performance_player_daily_wellness wellness
  where (wellness.organization_id, wellness.team_id, wellness.player_id, wellness.day) =
    (binding.organization_id, binding.team_id, p_player_id, today);

  if not found then
    return jsonb_build_object('date', today, 'entry', null);
  end if;
  if p_expected_day is not null and (entry.sleep_quality, entry.fatigue, entry.soreness, entry.stress)
    is distinct from (p_sleep_quality, p_fatigue, p_soreness, p_stress) then
    return jsonb_build_object('state', 'answered');
  end if;

  return jsonb_build_object('date', today, 'entry', jsonb_build_object(
    'sleepQuality', entry.sleep_quality, 'fatigue', entry.fatigue, 'soreness', entry.soreness,
    'stress', entry.stress, 'submittedAt', entry.submitted_at
  ));
end;
$$;

create function public.access_player_daily_wellness(
  p_user_id uuid, p_player_id text, p_expected_day date default null,
  p_sleep_quality smallint default null, p_fatigue smallint default null,
  p_soreness smallint default null, p_stress smallint default null
) returns jsonb language sql security invoker set search_path = '' as $$
  select app_private.access_player_daily_wellness(
    p_user_id, p_player_id, p_expected_day, p_sleep_quality, p_fatigue, p_soreness, p_stress
  );
$$;

revoke all on function app_private.access_player_daily_wellness(uuid, text, date, smallint, smallint, smallint, smallint),
  public.access_player_daily_wellness(uuid, text, date, smallint, smallint, smallint, smallint)
  from public, anon, authenticated, service_role;
grant execute on function app_private.access_player_daily_wellness(uuid, text, date, smallint, smallint, smallint, smallint),
  public.access_player_daily_wellness(uuid, text, date, smallint, smallint, smallint, smallint)
  to service_role;

create or replace function public.read_performance_player_checkins(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid,
  p_week date, p_player_ids text[], p_activity_ids text[]
) returns jsonb language plpgsql stable security invoker
set search_path = '' as $$
begin
  if not app_private.leaderboard_actor_has_role(p_actor_id, p_organization_id, p_team_id,
    array['admin','club-admin','team-admin','performance']) then
    raise exception 'Performance staff membership required.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'linkedPlayerIds', coalesce((
      select jsonb_agg(account.player_id order by account.player_id)
      from public.performance_player_accounts account
      where account.organization_id = p_organization_id and account.team_id = p_team_id
        and account.player_id = any(p_player_ids) and account.revoked_at is null
        and app_private.performance_eligible_account(account.user_id)
    ), '[]'::jsonb),
    'wellness', coalesce((
      with player_entries as (
        select day, player_id, sleep_quality, fatigue, soreness, stress
        from public.performance_player_daily_wellness
        where organization_id = p_organization_id and team_id = p_team_id
          and day >= p_week and day < p_week + 7 and player_id = any(p_player_ids)
      )
      select jsonb_agg(wellness.entry order by wellness.day, wellness.player_id)
      from (
        select answered.day, answered.player_id, jsonb_build_object(
          'playerId', answered.player_id, 'date', answered.day, 'source', 'player', 'score', null,
          'sleepQuality', answered.sleep_quality || ' / 5', 'fatigue', answered.fatigue || ' / 5',
          'soreness', answered.soreness || ' / 5', 'stress', answered.stress || ' / 5'
        ) as entry
        from player_entries answered
        union all
        select imported.day, imported.player_id, jsonb_strip_nulls(jsonb_build_object(
          'playerId', imported.player_id, 'date', imported.day, 'score', imported.score,
          'sleepDuration', imported.sleep_duration, 'sleepQuality', imported.sleep_quality,
          'stress', imported.stress, 'fatigue', imported.fatigue, 'soreness', imported.soreness
        )) as entry
        from public.performance_wellness_imports version
        join public.performance_wellness_days imported using (organization_id, team_id, dataset_sha256)
        where version.organization_id = p_organization_id and version.team_id = p_team_id and version.is_current
          and imported.day >= p_week and imported.day < p_week + 7 and imported.player_id = any(p_player_ids)
          and not exists (
            select 1 from player_entries answered
            where (answered.day, answered.player_id) = (imported.day, imported.player_id)
          )
      ) wellness
    ), '[]'::jsonb),
    'rpe', coalesce((
      select jsonb_agg(jsonb_build_object(
        'playerId', response.player_id, 'activityId', response.activity_id, 'date', response.activity_date,
        'rating', response.rating, 'answeredAt', response.answered_at
      ) order by response.activity_date, response.player_id)
      from public.performance_rpe_checkins response
      where response.organization_id = p_organization_id and response.team_id = p_team_id
        and response.activity_date >= p_week and response.activity_date < p_week + 7
        and response.activity_id = any(p_activity_ids) and response.player_id = any(p_player_ids)
    ), '[]'::jsonb)
  );
end;
$$;
