alter table public.performance_rpe_checkins
  add column activity_type text check (activity_type in ('training', 'match')),
  add column activity_title text check (char_length(activity_title) between 1 and 160);

create function public.read_performance_scheduled_rpe(
  p_user_id uuid, p_player_id text, p_week date, p_activity_ids text[]
) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  binding record;
begin
  if p_user_id is null or coalesce((select auth.uid()), p_user_id) is distinct from p_user_id
    or p_player_id is null or char_length(p_player_id) not between 1 and 193
    or p_week is null or p_week not between date '0001-01-01' and date '9999-12-31'
    or extract(isodow from p_week) <> 1 or p_activity_ids is null or cardinality(p_activity_ids) > 200
    or coalesce(array_ndims(p_activity_ids), 1) <> 1
    or exists (
      select 1 from unnest(p_activity_ids) as activity(id)
      where activity.id is null or btrim(activity.id) = '' or char_length(activity.id) > 180
    ) then
    return null;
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
    and app_private.performance_eligible_account(p_user_id);
  if not found then return null; end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'activityId', answer.activity_id, 'date', answer.activity_date, 'rating', answer.rating,
      'title', answer.activity_title, 'type', answer.activity_type
    ) order by answer.activity_date, answer.activity_id)
    from public.performance_rpe_checkins answer
    where (answer.organization_id, answer.team_id, answer.player_id) =
      (binding.organization_id, binding.team_id, p_player_id)
      and answer.rating is not null
      and (
        answer.activity_id = any(p_activity_ids)
        or (answer.activity_date >= p_week and answer.activity_date < p_week + 7
          and answer.activity_title is not null and answer.activity_type is not null)
      )
  ), '[]'::jsonb);
end;
$$;

create function app_private.submit_performance_scheduled_rpe(
  p_user_id uuid, p_player_id text, p_activity_id text, p_activity_date date,
  p_activity_title text, p_activity_type text, p_rating smallint
) returns text language plpgsql security definer set search_path = '' as $$
declare
  received_at timestamptz := statement_timestamp();
  binding record;
  answer record;
begin
  if p_user_id is null or coalesce((select auth.uid()), p_user_id) is distinct from p_user_id then
    return 'unavailable';
  end if;
  if p_player_id is null or char_length(p_player_id) not between 1 and 193
    or p_activity_id is null or btrim(p_activity_id) = '' or char_length(p_activity_id) > 180
    or p_activity_date is null or p_activity_date < date '0001-01-01'
    or p_activity_date > (received_at at time zone 'America/New_York')::date
    or p_activity_title is null or btrim(p_activity_title) = '' or char_length(p_activity_title) > 160
    or p_activity_type is null or p_activity_type not in ('training', 'match')
    or p_rating is null or p_rating not between 1 and 10 then
    return 'invalid';
  end if;

  -- Serialize against revocation while retaining the existing service-role table grants.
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
  if not found or not app_private.performance_eligible_account(p_user_id) then return 'unavailable'; end if;

  -- An unanswered legacy assignment can follow a rescheduled event. A saved answer stays immutable.
  insert into public.performance_rpe_checkins as saved
    (organization_id, team_id, activity_id, activity_date, player_id, issued_by, issued_at,
      rating, answered_at, answered_by, activity_title, activity_type)
  values (binding.organization_id, binding.team_id, p_activity_id, p_activity_date, p_player_id, p_user_id,
    received_at, p_rating, received_at, p_user_id, p_activity_title, p_activity_type)
  on conflict (organization_id, team_id, activity_id, player_id) do update
    set activity_date = excluded.activity_date, rating = excluded.rating, answered_at = excluded.answered_at,
      answered_by = excluded.answered_by, activity_title = excluded.activity_title, activity_type = excluded.activity_type
    where saved.rating is null;
  if found then return 'saved'; end if;

  select saved.activity_date, saved.rating into answer
  from public.performance_rpe_checkins saved
  where (saved.organization_id, saved.team_id, saved.activity_id, saved.player_id) =
    (binding.organization_id, binding.team_id, p_activity_id, p_player_id);
  if not found then return 'unavailable'; end if;
  if answer.activity_date = p_activity_date and answer.rating = p_rating then return 'saved'; end if;
  return 'answered';
end;
$$;

create function public.submit_performance_scheduled_rpe(
  p_user_id uuid, p_player_id text, p_activity_id text, p_activity_date date,
  p_activity_title text, p_activity_type text, p_rating smallint
) returns text language sql security invoker set search_path = '' as $$
  select app_private.submit_performance_scheduled_rpe(
    p_user_id, p_player_id, p_activity_id, p_activity_date, p_activity_title, p_activity_type, p_rating
  );
$$;

revoke all on function public.read_performance_scheduled_rpe(uuid, text, date, text[]),
  app_private.submit_performance_scheduled_rpe(uuid, text, text, date, text, text, smallint),
  public.submit_performance_scheduled_rpe(uuid, text, text, date, text, text, smallint)
  from public, anon, authenticated, service_role;
grant execute on function public.read_performance_scheduled_rpe(uuid, text, date, text[]),
  app_private.submit_performance_scheduled_rpe(uuid, text, text, date, text, text, smallint),
  public.submit_performance_scheduled_rpe(uuid, text, text, date, text, text, smallint)
  to service_role;
