-- Player-reported session counts use the IDP goal's own check-in history.
-- Existing Staff check-ins remain independent absolute measurements.
begin;
set local lock_timeout = '5s';

alter table public.idp_development_goals
  add column player_tracks_attempts boolean not null default false;

alter table public.idp_goal_checkins
  add column entry_source text not null default 'staff',
  add constraint idp_goal_checkins_entry_source_check
    check (entry_source in ('staff', 'player_attempts')),
  add constraint idp_goal_checkins_player_attempt_value_check
    check (entry_source = 'staff' or (value is not null and value between 0 and 999 and value = trunc(value)));

create index idp_goal_checkins_player_attempts_week_idx
  on public.idp_goal_checkins
    (organization_id, team_id, player_id, goal_id, checkin_on desc, created_at desc, id)
  where entry_source = 'player_attempts' and deleted_at is null;

create function app_private.idp_player_goal_attempt_scope(p_user_id uuid, p_player_id text)
returns table (organization_id uuid, team_id uuid)
language sql stable security invoker set search_path = '' as $$
  select account.organization_id, account.team_id
  from public.performance_player_accounts account
  join public.platform_teams team on (team.id, team.organization_id) = (account.team_id, account.organization_id)
  join public.platform_organizations organization on organization.id = team.organization_id
  where account.user_id = p_user_id and account.player_id = p_player_id
    and coalesce((select auth.uid()), p_user_id) = p_user_id
    and account.revoked_at is null and account.demo_until is null
    and team.status = 'active' and team.deleted_at is null
    and organization.status = 'active' and organization.deleted_at is null
    and team.metadata ->> 'legacyTeamId' = 'team-north-carolina-courage'
    and organization.metadata ->> 'legacyOrganization' = 'football-science-live'
    and app_private.performance_eligible_account(p_user_id);
$$;

create function app_private.idp_goal_attempt_agreements(
  p_organization_id uuid, p_team_id uuid, p_player_id text, p_require_visible boolean
) returns table (
  goal_id uuid, source_version integer, profile_id uuid, focus_id uuid, club_id text,
  target integer, week_start date, week_end date, min_date date, max_date date, can_log boolean
) language sql stable security invoker set search_path = '' as $$
  with local_calendar as (
    select (statement_timestamp() at time zone 'America/New_York')::date as today
  ), week as (
    select today, date_trunc('week', today::timestamp)::date as first_day from local_calendar
  ), visible_focuses as (
    select app_private.idp_player_visible_focus_ids(p_organization_id, p_team_id, p_player_id) as ids
  )
  select goal.id, goal.row_version, goal.profile_id, goal.focus_id, goal.club_id,
    goal.target_value::integer, week.first_day, week.first_day + 6, dates.first_allowed, dates.last_allowed,
    sharing.visible and goal.status in ('active', 'at_risk')
      and (goal.due_on is null or week.today <= goal.due_on)
      and dates.first_allowed <= dates.last_allowed
  from public.idp_development_goals goal
  join public.idp_profiles profile on profile.id = goal.profile_id
    and (profile.organization_id, profile.team_id, profile.player_id) =
      (goal.organization_id, goal.team_id, goal.player_id)
    and profile.deleted_at is null and profile.status <> 'archived'
  left join public.idp_player_shared_items shared
    on (shared.organization_id, shared.team_id, shared.player_id, shared.kind, shared.source_id) =
      (p_organization_id, p_team_id, p_player_id, 'goal', goal.id)
  cross join week
  cross join visible_focuses
  cross join lateral (
    select coalesce(shared.published and shared.source_version = goal.row_version
      and (shared.focus_id is null or shared.focus_id = any(visible_focuses.ids)), false) as visible
  ) sharing
  cross join lateral (
    select greatest(week.first_day, (goal.created_at at time zone 'America/New_York')::date) as first_allowed,
      least(week.today, goal.due_on) as last_allowed
  ) dates
  where (goal.organization_id, goal.team_id, goal.player_id) = ('club-ncc', 'team-ncc-first', p_player_id)
    and goal.deleted_at is null and goal.status in ('active', 'at_risk', 'paused', 'achieved')
    and goal.player_tracks_attempts and goal.metric_type = 'count' and goal.cadence = 'weekly'
    and goal.target_value between 1 and 999999 and goal.target_value = trunc(goal.target_value)
    and (not p_require_visible or sharing.visible);
$$;

-- The list is bounded for the app. The total includes every session in the period.
create function app_private.idp_goal_attempt_progress(
  p_organization_id uuid, p_team_id uuid, p_player_id text, p_user_id uuid, p_goal_id uuid default null
)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'goalId', agreement.goal_id, 'target', agreement.target, 'total', sessions.total,
    'weekStart', agreement.week_start, 'weekEnd', agreement.week_end,
    'minDate', agreement.min_date, 'maxDate', agreement.max_date, 'canLog', agreement.can_log,
    'entries', sessions.entries
  ) order by agreement.goal_id), '[]'::jsonb)
  from app_private.idp_goal_attempt_agreements(p_organization_id, p_team_id, p_player_id, p_user_id is not null) agreement
  cross join lateral (
    with attempts as materialized (
      select id, value::integer as attempts, checkin_on, row_version, created_at
      from public.idp_goal_checkins
      where (organization_id, team_id, player_id, goal_id) =
        ('club-ncc', 'team-ncc-first', p_player_id, agreement.goal_id)
        and entry_source = 'player_attempts' and deleted_at is null
        and checkin_on between agreement.week_start and agreement.week_end
        and (p_user_id is null or created_by = p_user_id::text)
    )
    select (select coalesce(sum(attempts), 0) from attempts) as total,
      coalesce(jsonb_agg(jsonb_build_object(
        'id', recent.id, 'sessionDate', recent.checkin_on, 'attempts', recent.attempts, 'revision', recent.row_version
      ) order by recent.checkin_on desc, recent.created_at desc, recent.id), '[]'::jsonb) as entries
    from (select * from attempts order by checkin_on desc, created_at desc, id limit 50) recent
  ) sessions
  where p_goal_id is null or agreement.goal_id = p_goal_id;
$$;

create function public.read_player_idp_goal_attempts(p_user_id uuid, p_player_id text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select app_private.idp_goal_attempt_progress(binding.organization_id, binding.team_id, p_player_id, p_user_id)
  from app_private.idp_player_goal_attempt_scope(p_user_id, p_player_id) binding;
$$;

create function public.read_staff_idp_goal_attempts(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_player_id text
) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  perform app_private.assert_staff_idp_receipt_scope(p_actor_id, p_organization_id, p_team_id, p_player_id);
  return app_private.idp_goal_attempt_progress(p_organization_id, p_team_id, p_player_id, null);
end;
$$;

create function public.save_player_idp_goal_attempts(
  p_user_id uuid, p_player_id text, p_goal_id uuid, p_entry_id uuid,
  p_session_date date, p_attempts integer, p_revision integer
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  binding record;
  agreement record;
  saved_revision integer;
  current_entry public.idp_goal_checkins%rowtype;
begin
  if p_goal_id is null or p_entry_id is null or p_session_date is null or p_attempts is null
    or p_attempts not between 0 and 999 or p_revision is null or p_revision not between 0 and 2147483646 then
    return jsonb_build_object('state', 'invalid');
  end if;

  select * into binding from app_private.idp_player_goal_attempt_scope(p_user_id, p_player_id);
  if not found then return jsonb_build_object('state', 'unavailable'); end if;

  -- Serialize with Staff sharing or withdrawal. Also pin the current goal version.
  perform pg_advisory_xact_lock(hashtextextended(
    jsonb_build_array(binding.organization_id, binding.team_id, p_player_id, 'idp-player-sharing')::text, 0));
  perform 1 from app_private.idp_player_goal_attempt_scope(p_user_id, p_player_id) current_binding
  where (current_binding.organization_id, current_binding.team_id) = (binding.organization_id, binding.team_id);
  if not found then return jsonb_build_object('state', 'unavailable'); end if;

  select configured.* into agreement
  from public.idp_development_goals goal
  join app_private.idp_goal_attempt_agreements(binding.organization_id, binding.team_id, p_player_id, true) configured
    on (configured.goal_id, configured.source_version) = (goal.id, goal.row_version)
  where goal.id = p_goal_id
  for share of goal;
  if not found or not agreement.can_log then return jsonb_build_object('state', 'unavailable'); end if;
  if p_session_date not between agreement.min_date and agreement.max_date then
    return jsonb_build_object('state', 'invalid');
  end if;

  if p_revision = 0 then
    insert into public.idp_goal_checkins (
      id, organization_id, club_id, team_id, player_id, profile_id, goal_id, focus_id,
      value, checkin_on, entry_source, created_by, updated_by
    ) values (
      p_entry_id, 'club-ncc', agreement.club_id, 'team-ncc-first', p_player_id, agreement.profile_id, p_goal_id,
      agreement.focus_id, p_attempts, p_session_date, 'player_attempts', p_user_id::text, p_user_id::text
    ) on conflict (id) do nothing
    returning row_version into saved_revision;
  end if;

  if saved_revision is null then
    select * into current_entry
    from public.idp_goal_checkins
    where (id, organization_id, team_id, player_id, goal_id) =
      (p_entry_id, 'club-ncc', 'team-ncc-first', p_player_id, p_goal_id)
      and entry_source = 'player_attempts' and created_by = p_user_id::text and deleted_at is null
      and checkin_on between agreement.min_date and agreement.max_date
    for update;
    if not found then return jsonb_build_object('state', 'conflict'); end if;
    if (current_entry.value, current_entry.checkin_on) is distinct from (p_attempts, p_session_date) then
      if current_entry.row_version <> p_revision then return jsonb_build_object('state', 'conflict'); end if;
      update public.idp_goal_checkins set value = p_attempts, checkin_on = p_session_date, updated_by = p_user_id::text
      where id = current_entry.id;
    end if;
  end if;

  return jsonb_build_object(
    'state', 'saved',
    'progress', app_private.idp_goal_attempt_progress(
      binding.organization_id, binding.team_id, p_player_id, p_user_id, p_goal_id
    ) -> 0
  );
end;
$$;

revoke all on function app_private.idp_player_goal_attempt_scope(uuid, text),
  app_private.idp_goal_attempt_agreements(uuid, uuid, text, boolean),
  app_private.idp_goal_attempt_progress(uuid, uuid, text, uuid, uuid),
  public.read_player_idp_goal_attempts(uuid, text),
  public.read_staff_idp_goal_attempts(uuid, uuid, uuid, text),
  public.save_player_idp_goal_attempts(uuid, text, uuid, uuid, date, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function app_private.idp_player_goal_attempt_scope(uuid, text),
  app_private.idp_goal_attempt_agreements(uuid, uuid, text, boolean),
  app_private.idp_goal_attempt_progress(uuid, uuid, text, uuid, uuid),
  public.read_player_idp_goal_attempts(uuid, text),
  public.read_staff_idp_goal_attempts(uuid, uuid, uuid, text),
  public.save_player_idp_goal_attempts(uuid, text, uuid, uuid, date, integer, integer)
  to service_role;

commit;
