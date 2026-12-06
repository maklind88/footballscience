-- Allowlisted test publications are separate from imported GPS and team statistics.
begin;
set local lock_timeout = '5s';

create table public.performance_gps_test_accounts (
  organization_id uuid not null,
  team_id uuid not null,
  player_id text not null,
  user_id uuid not null,
  recipient_linked_at timestamptz not null,
  report_date date,
  distance numeric,
  hsr numeric,
  max_speed numeric,
  published_by uuid,
  published_at timestamptz,
  primary key (organization_id, team_id, player_id, user_id),
  unique (organization_id, team_id),
  foreign key (organization_id, team_id, player_id, user_id)
    references public.performance_player_accounts (organization_id, team_id, player_id, user_id)
    on delete cascade,
  check (
    (report_date is null and distance is null and hsr is null and max_speed is null
      and published_by is null and published_at is null)
    or (report_date is not null and distance is not null and hsr is not null and max_speed is not null
      and published_by is not null and published_at is not null
      and report_date between date '1900-01-01' and (published_at at time zone 'America/New_York')::date
      and distance between 0 and 1000000 and hsr between 0 and distance and max_speed between 0 and 100)
  )
);

alter table public.performance_gps_test_accounts enable row level security;
revoke all on public.performance_gps_test_accounts from public, anon, authenticated, service_role;
grant select on public.performance_gps_test_accounts to service_role;
grant update (report_date, distance, hsr, max_speed, published_by, published_at)
  on public.performance_gps_test_accounts to service_role;

create view app_private.active_performance_gps_test_accounts with (security_invoker = true) as
select test.organization_id, test.team_id, test.player_id, test.user_id,
  case when test.report_date is not null then jsonb_build_object(
    'date', test.report_date, 'distance', test.distance, 'hsr', test.hsr, 'maxSpeed', test.max_speed
  ) end as report
from public.performance_gps_test_accounts test
join public.performance_player_accounts account using (organization_id, team_id, player_id, user_id)
join public.platform_teams team on (team.organization_id, team.id) = (account.organization_id, account.team_id)
join public.platform_organizations organization on organization.id = team.organization_id
where account.revoked_at is null and account.demo_until is null and account.linked_at = test.recipient_linked_at
  and app_private.performance_eligible_account(account.user_id)
  and team.status = 'active' and team.deleted_at is null
  and organization.status = 'active' and organization.deleted_at is null
  and team.metadata ->> 'legacyTeamId' = 'team-north-carolina-courage'
  and organization.metadata ->> 'legacyOrganization' = 'football-science-live';

revoke all on app_private.active_performance_gps_test_accounts from public, anon, authenticated, service_role;
grant select on app_private.active_performance_gps_test_accounts to service_role;

create function public.access_performance_gps_test_report(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_date date default null,
  p_distance numeric default null, p_hsr numeric default null, p_max_speed numeric default null
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  result jsonb;
  publication_time timestamptz := statement_timestamp();
begin
  if p_actor_id is null or coalesce((select auth.uid()), p_actor_id) is distinct from p_actor_id
    or not app_private.leaderboard_actor_has_role(p_actor_id, p_organization_id, p_team_id,
      array['admin', 'club-admin', 'team-admin', 'performance'])
    or not exists (
      select 1 from public.platform_teams team
      join public.platform_organizations organization on organization.id = team.organization_id
      join public.platform_user_profiles staff on staff.user_id = p_actor_id
      where (team.organization_id, team.id) = (p_organization_id, p_team_id)
        and team.status = 'active' and team.deleted_at is null
        and organization.status = 'active' and organization.deleted_at is null
        and staff.status = 'active' and staff.deleted_at is null
        and team.metadata ->> 'legacyTeamId' = 'team-north-carolina-courage'
        and organization.metadata ->> 'legacyOrganization' = 'football-science-live'
    ) then return null; end if;

  if p_date is null and p_distance is null and p_hsr is null and p_max_speed is null then
    select jsonb_build_object('eligible', true, 'report', active.report) into result
    from app_private.active_performance_gps_test_accounts active
    where (active.organization_id, active.team_id) = (p_organization_id, p_team_id);
  else
    if p_date is null or p_date not between date '1900-01-01' and (publication_time at time zone 'America/New_York')::date
      or p_distance is null or p_distance not between 0 and 1000000
      or p_hsr is null or p_hsr not between 0 and p_distance
      or p_max_speed is null or p_max_speed not between 0 and 100 then
      raise exception 'Choose a valid date and GPS test results.' using errcode = '22023';
    end if;

    update public.performance_gps_test_accounts test
    set report_date = p_date, distance = p_distance, hsr = p_hsr, max_speed = p_max_speed,
      published_by = p_actor_id, published_at = publication_time
    from app_private.active_performance_gps_test_accounts active
    where (active.organization_id, active.team_id) = (p_organization_id, p_team_id)
      and (test.organization_id, test.team_id, test.player_id, test.user_id) =
        (active.organization_id, active.team_id, active.player_id, active.user_id)
    returning jsonb_build_object('eligible', true, 'report', jsonb_build_object(
      'date', test.report_date, 'distance', test.distance, 'hsr', test.hsr, 'maxSpeed', test.max_speed
    )) into result;
  end if;

  return coalesce(result, jsonb_build_object('eligible', false, 'report', null));
end;
$$;

create function public.read_player_gps_test_report(p_user_id uuid, p_player_id text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select active.report
  from app_private.active_performance_gps_test_accounts active
  where active.user_id = p_user_id and active.player_id = p_player_id
    and coalesce((select auth.uid()), p_user_id) = p_user_id;
$$;

revoke all on function public.access_performance_gps_test_report(uuid, uuid, uuid, date, numeric, numeric, numeric),
  public.read_player_gps_test_report(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.access_performance_gps_test_report(uuid, uuid, uuid, date, numeric, numeric, numeric),
  public.read_player_gps_test_report(uuid, text) to service_role;

commit;
