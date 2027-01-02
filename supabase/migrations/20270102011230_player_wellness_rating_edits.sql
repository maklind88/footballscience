-- Corrections are limited to the original four ratings. A separate private
-- history retains each superseded result, never body reports or sleep data.
set local lock_timeout = '3s';
alter table public.performance_player_daily_wellness add column edited_at timestamptz;

create table app_private.wellness_rating_history (
  organization_id uuid not null,
  team_id uuid not null,
  player_id text not null,
  day date not null,
  changed_at timestamptz not null,
  changed_by uuid not null,
  sleep_quality smallint not null,
  fatigue smallint not null,
  soreness smallint not null,
  stress smallint not null,
  primary key (organization_id, team_id, player_id, day, changed_at),
  foreign key (organization_id, team_id, player_id, day)
    references public.performance_player_daily_wellness(organization_id, team_id, player_id, day)
    on delete cascade
);
alter table app_private.wellness_rating_history enable row level security;
revoke all on app_private.wellness_rating_history from public, anon, authenticated, service_role;

-- Preserve the authorized read projections for both Player and Performance.
create or replace function app_private.daily_wellness_metrics(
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
  ) || case when w.edited_at is null then '{}'::jsonb else jsonb_build_object('editedAt', w.edited_at) end
    || case when w.sleep_minutes is null then '{}'::jsonb else jsonb_strip_nulls(jsonb_build_object(
    'sleepMinutes', w.sleep_minutes, 'sleepSource', w.sleep_source)) end
  from public.performance_player_daily_wellness w cross join previous
  where (w.organization_id, w.team_id, w.player_id, w.day) = (p_organization_id, p_team_id, p_player_id, p_day);
$$;

revoke all on function app_private.daily_wellness_metrics(uuid, uuid, text, date)
  from public, anon, authenticated, service_role;

create function app_private.edit_player_daily_wellness_ratings(
  p_user_id uuid, p_player_id text, p_expected_day date, p_expected_revision timestamptz,
  p_sleep_quality smallint, p_fatigue smallint, p_soreness smallint, p_stress smallint,
  p_body_enabled boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  result jsonb;
  prior public.performance_player_daily_wellness%rowtype;
  changed timestamptz;
begin
  if p_body_enabled is null or p_expected_day is null or p_expected_revision is null
    or num_nonnulls(p_sleep_quality,p_fatigue,p_soreness,p_stress) <> 4
    or p_sleep_quality not between 1 and 5 or p_fatigue not between 1 and 5
    or p_soreness not between 1 and 5 or p_stress not between 1 and 5 then
    return jsonb_build_object('state', 'invalid');
  end if;

  -- Read-only call to the canonical binding and eligibility check. It takes
  -- shared locks on the account, organization and team until we return.
  result := app_private.access_player_daily_wellness(p_user_id,p_player_id,null,null,null,null,null);
  if result ? 'state' then return result; end if;
  if p_expected_day is distinct from (result ->> 'date')::date then
    return jsonb_build_object('state', 'day-changed');
  end if;
  select w.* into prior
    from public.performance_player_daily_wellness w
    join public.performance_player_accounts a using (organization_id, team_id, player_id)
    where a.user_id = p_user_id and a.player_id = p_player_id and w.day = p_expected_day
      and a.revoked_at is null and a.demo_until is null and a.linked_at <= w.submitted_at
    for update of w;
  if not found then return jsonb_build_object('state', 'checkin-required'); end if;

  -- Check wall time AFTER waiting for the row, including races at expiry.
  changed := clock_timestamp();
  if (changed at time zone 'America/New_York')::date <> p_expected_day then
    return jsonb_build_object('state', 'day-changed');
  end if;
  if changed < prior.submitted_at or changed >= prior.submitted_at + interval '30 minutes' then
    return jsonb_build_object('state', 'edit-expired');
  end if;
  if coalesce(prior.edited_at,prior.submitted_at) <> p_expected_revision then
    return jsonb_build_object('state', 'edit-conflict');
  end if;
  if (prior.sleep_quality, prior.fatigue, prior.soreness, prior.stress)
    is distinct from (p_sleep_quality, p_fatigue, p_soreness, p_stress) then
    insert into app_private.wellness_rating_history
      (organization_id, team_id, player_id, day, changed_at, changed_by, sleep_quality, fatigue, soreness, stress)
    values (prior.organization_id, prior.team_id, prior.player_id, prior.day, changed, p_user_id,
      prior.sleep_quality, prior.fatigue, prior.soreness, prior.stress);
    update public.performance_player_daily_wellness
      set sleep_quality = p_sleep_quality, fatigue = p_fatigue, soreness = p_soreness,
        stress = p_stress, edited_at = changed
      where (organization_id,team_id,player_id,day) =
        (prior.organization_id,prior.team_id,prior.player_id,prior.day);
  end if;

  result := app_private.access_player_daily_wellness_with_sleep(
    p_user_id,p_player_id,null,null,null,null,null,null,null,null,p_body_enabled);
  if result ? 'state' or result #>> '{entry,submittedAt}' is null then
    raise exception 'Could not confirm the corrected ratings';
  end if;
  return result;
end;
$$;

create function public.edit_player_daily_wellness_ratings(
  p_user_id uuid, p_player_id text, p_expected_day date, p_expected_revision timestamptz,
  p_sleep_quality smallint, p_fatigue smallint, p_soreness smallint, p_stress smallint,
  p_body_enabled boolean default false
) returns jsonb language sql security invoker set search_path = '' as $$
  select app_private.edit_player_daily_wellness_ratings(p_user_id, p_player_id,
    p_expected_day, p_expected_revision, p_sleep_quality, p_fatigue, p_soreness, p_stress, p_body_enabled);
$$;

revoke all on function
  public.edit_player_daily_wellness_ratings(uuid,text,date,timestamptz,smallint,smallint,smallint,smallint,boolean),
  app_private.edit_player_daily_wellness_ratings(uuid,text,date,timestamptz,smallint,smallint,smallint,smallint,boolean)
  from public, anon, authenticated, service_role;
grant execute on function
  public.edit_player_daily_wellness_ratings(uuid,text,date,timestamptz,smallint,smallint,smallint,smallint,boolean),
  app_private.edit_player_daily_wellness_ratings(uuid,text,date,timestamptz,smallint,smallint,smallint,smallint,boolean)
  to service_role;
