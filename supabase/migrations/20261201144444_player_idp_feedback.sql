create table app_private.player_idp_feedback (
  organization_id uuid not null,
  team_id uuid not null,
  player_id text not null check (char_length(player_id) between 1 and 193),
  feedback_id uuid not null,
  -- Keep authorship across unlinking, relinking and retirement of the Auth account.
  author_user_id uuid not null,
  message text not null check (char_length(message) between 1 and 1200 and message ~ '[^[:space:]]'),
  created_at timestamptz not null default statement_timestamp(),
  primary key (organization_id, team_id, player_id, feedback_id),
  foreign key (team_id, organization_id)
    references public.platform_teams(id, organization_id) on delete restrict
);

create index player_idp_feedback_staff_history on app_private.player_idp_feedback
  (organization_id, team_id, player_id, created_at desc, feedback_id desc);
create index player_idp_feedback_author_history on app_private.player_idp_feedback
  (organization_id, team_id, player_id, author_user_id, created_at desc, feedback_id desc);

alter table app_private.player_idp_feedback enable row level security;
revoke all on app_private.player_idp_feedback from public, anon, authenticated, service_role;
grant select on app_private.player_idp_feedback to service_role;

create function public.read_player_idp_feedback(p_user_id uuid, p_player_id text)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  binding record;
begin
  if p_user_id is null or coalesce((select auth.uid()), p_user_id) is distinct from p_user_id
    or p_player_id is null or char_length(p_player_id) not between 1 and 193 then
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
    select jsonb_agg(jsonb_build_object('id', feedback_id, 'message', message, 'createdAt', created_at)
      order by created_at desc, feedback_id desc)
    from (
      select feedback_id, message, created_at from app_private.player_idp_feedback
      where (organization_id, team_id, player_id, author_user_id) =
        (binding.organization_id, binding.team_id, p_player_id, p_user_id)
      order by created_at desc, feedback_id desc
      limit 50
    ) recent
  ), '[]'::jsonb);
end;
$$;

create function app_private.submit_player_idp_feedback(
  p_user_id uuid, p_player_id text, p_feedback_id uuid, p_message text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  binding record;
  saved app_private.player_idp_feedback%rowtype;
begin
  if p_user_id is null or coalesce((select auth.uid()), p_user_id) is distinct from p_user_id then
    return jsonb_build_object('state', 'unavailable');
  end if;
  if p_player_id is null or char_length(p_player_id) not between 1 and 193
    or p_feedback_id is null or p_message is null or char_length(p_message) not between 1 and 1200
    or p_message !~ '[^[:space:]]' then
    return jsonb_build_object('state', 'invalid');
  end if;

  -- Prevent unlinking or tenant deactivation between the authorization check and insert.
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

  insert into app_private.player_idp_feedback (organization_id, team_id, player_id, feedback_id, author_user_id, message)
  values (binding.organization_id, binding.team_id, p_player_id, p_feedback_id, p_user_id, p_message)
  on conflict (organization_id, team_id, player_id, feedback_id) do nothing
  returning * into saved;
  if not found then
    select * into saved from app_private.player_idp_feedback
    where (organization_id, team_id, player_id, feedback_id) =
      (binding.organization_id, binding.team_id, p_player_id, p_feedback_id);
    if not found or (saved.author_user_id, saved.message) is distinct from (p_user_id, p_message) then
      return jsonb_build_object('state', 'conflict');
    end if;
  end if;

  return jsonb_build_object('state', 'saved', 'entry', jsonb_build_object(
    'id', saved.feedback_id, 'message', saved.message, 'createdAt', saved.created_at
  ));
end;
$$;

create function public.submit_player_idp_feedback(
  p_user_id uuid, p_player_id text, p_feedback_id uuid, p_message text
) returns jsonb language sql security invoker set search_path = '' as $$
  select app_private.submit_player_idp_feedback(p_user_id, p_player_id, p_feedback_id, p_message);
$$;

create function public.read_staff_player_idp_feedback(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_player_id text
) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  if p_actor_id is null or coalesce((select auth.uid()), p_actor_id) is distinct from p_actor_id
    or not app_private.leaderboard_actor_has_role(p_actor_id, p_organization_id, p_team_id,
      array['admin', 'club-admin', 'team-admin', 'coach'])
    or not exists (
      select 1 from public.platform_teams team
      join public.platform_organizations organization on organization.id = team.organization_id
      where (team.organization_id, team.id) = (p_organization_id, p_team_id)
        and team.status = 'active' and team.deleted_at is null
        and organization.status = 'active' and organization.deleted_at is null
        and team.metadata ->> 'legacyTeamId' = 'team-north-carolina-courage'
        and organization.metadata ->> 'legacyOrganization' = 'football-science-live'
    ) then
    raise exception 'Active IDP membership required.' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object('id', feedback_id, 'message', message, 'createdAt', created_at)
      order by created_at desc, feedback_id desc)
    from (
      select feedback_id, message, created_at from app_private.player_idp_feedback
      where (organization_id, team_id, player_id) = (p_organization_id, p_team_id, p_player_id)
      order by created_at desc, feedback_id desc
      limit 50
    ) recent
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.read_player_idp_feedback(uuid, text),
  app_private.submit_player_idp_feedback(uuid, text, uuid, text),
  public.submit_player_idp_feedback(uuid, text, uuid, text),
  public.read_staff_player_idp_feedback(uuid, uuid, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.read_player_idp_feedback(uuid, text),
  app_private.submit_player_idp_feedback(uuid, text, uuid, text),
  public.submit_player_idp_feedback(uuid, text, uuid, text),
  public.read_staff_player_idp_feedback(uuid, uuid, uuid, text)
  to service_role;
