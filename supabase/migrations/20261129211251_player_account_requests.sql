create table public.player_account_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.platform_organizations(id) on delete restrict,
  club_id uuid not null references public.platform_clubs(id) on delete restrict,
  team_id uuid not null references public.platform_teams(id) on delete restrict,
  first_name text not null check (
    char_length(first_name) between 1 and 80 and first_name = btrim(first_name) and first_name !~ '[[:cntrl:]]'
  ),
  last_name text not null check (
    char_length(last_name) between 1 and 80 and last_name = btrim(last_name) and last_name !~ '[[:cntrl:]]'
  ),
  email text not null check (
    char_length(email) <= 180 and email = lower(email)
    and email ~ '^[^[:space:][:cntrl:]@]+@[^[:space:][:cntrl:]@]+\.[^[:space:][:cntrl:]@]+$'
  ),
  requested_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  check (reviewed_by is null or reviewed_at is not null)
);

create unique index player_account_requests_one_pending_email
on public.player_account_requests (club_id, email) where reviewed_at is null;

create index player_account_requests_pending_inbox
on public.player_account_requests (organization_id, club_id, team_id, requested_at desc, id desc)
where reviewed_at is null;

alter table public.player_account_requests enable row level security;
revoke all on public.player_account_requests from public, anon, authenticated, service_role;
grant select, insert on public.player_account_requests to service_role;
grant update (reviewed_at, reviewed_by) on public.player_account_requests to service_role;

-- Resolve the current player portal scope without accepting a public tenant or recipient ID.
create function app_private.player_account_request_scope()
returns table (organization_id uuid, club_id uuid, team_id uuid)
language sql stable security invoker
set search_path = '' as $$
  select candidate.organization_id, candidate.club_id, candidate.team_id
  from (
    select team.organization_id, team.club_id, team.id as team_id, count(*) over () as candidate_count
    from public.platform_teams team
    join public.platform_clubs club on club.id = team.club_id and club.organization_id = team.organization_id
    join public.platform_organizations organization on organization.id = team.organization_id
    where team.metadata ->> 'legacyTeamId' = 'team-north-carolina-courage'
      and organization.metadata ->> 'legacyOrganization' = 'football-science-live'
      and team.status = 'active' and team.deleted_at is null
      and club.status = 'active' and club.deleted_at is null
      and organization.status = 'active' and organization.deleted_at is null
  ) as candidate
  where candidate.candidate_count = 1;
$$;

create function app_private.player_account_review_scope(p_actor_id uuid)
returns table (organization_id uuid, club_id uuid, team_id uuid)
language sql stable security invoker
set search_path = '' as $$
  select scope.organization_id, scope.club_id, scope.team_id
  from app_private.player_account_request_scope() scope
  where exists (
    select 1 from public.platform_memberships membership
    where membership.user_id = p_actor_id
      and membership.organization_id = scope.organization_id
      and membership.status = 'active' and membership.deleted_at is null
      and (
        (membership.role = 'club-admin' and membership.scope = 'club' and membership.club_id = scope.club_id)
        or (membership.role = 'admin' and membership.scope = 'organization')
      )
  );
$$;

create function public.submit_player_account_request(p_first_name text, p_last_name text, p_email text)
returns boolean language plpgsql security invoker
set search_path = '' as $$
declare
  target record;
begin
  select * into target from app_private.player_account_request_scope();
  if not found then return false; end if;

  insert into public.player_account_requests (organization_id, club_id, team_id, first_name, last_name, email)
  values (target.organization_id, target.club_id, target.team_id, btrim(p_first_name), btrim(p_last_name), lower(btrim(p_email)))
  on conflict (club_id, email) where reviewed_at is null do nothing;

  -- First submissions and retries of pending requests use the same response.
  return true;
end;
$$;

create function public.get_player_account_requests(p_actor_id uuid)
returns jsonb language sql stable security invoker
set search_path = '' as $$
  select (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', pending.id, 'firstName', pending.first_name, 'lastName', pending.last_name,
      'email', pending.email, 'requestedAt', pending.requested_at
    ) order by pending.requested_at desc, pending.id desc), '[]'::jsonb)
    from (
      select request.id, request.first_name, request.last_name, request.email, request.requested_at
      from public.player_account_requests request
      where (request.organization_id, request.club_id, request.team_id) = (scope.organization_id, scope.club_id, scope.team_id)
        and request.reviewed_at is null
      order by request.requested_at desc, request.id desc
      limit 51
    ) as pending
  )
  from app_private.player_account_review_scope(p_actor_id) scope;
$$;

create function public.mark_player_account_request_reviewed(p_actor_id uuid, p_request_id uuid)
returns text language sql security invoker
set search_path = '' as $$
  with review_scope as (
    select * from app_private.player_account_review_scope(p_actor_id)
  ), reviewed as (
    update public.player_account_requests request
    set reviewed_at = now(), reviewed_by = p_actor_id
    from review_scope scope
    where request.id = p_request_id and request.reviewed_at is null
      and (request.organization_id, request.club_id, request.team_id) = (scope.organization_id, scope.club_id, scope.team_id)
    returning request.id
  )
  select case
    when not exists (select 1 from review_scope) then 'forbidden'
    when exists (select 1 from reviewed) then 'reviewed'
    when exists (
      select 1 from public.player_account_requests request
      join review_scope scope using (organization_id, club_id, team_id)
      where request.id = p_request_id
    ) then 'reviewed'
    else 'not_found'
  end;
$$;

revoke all on function app_private.player_account_request_scope() from public, anon, authenticated;
revoke all on function app_private.player_account_review_scope(uuid) from public, anon, authenticated;
grant execute on function app_private.player_account_request_scope() to service_role;
grant execute on function app_private.player_account_review_scope(uuid) to service_role;

revoke all on function public.submit_player_account_request(text, text, text) from public, anon, authenticated;
revoke all on function public.get_player_account_requests(uuid) from public, anon, authenticated;
revoke all on function public.mark_player_account_request_reviewed(uuid, uuid) from public, anon, authenticated;
grant execute on function public.submit_player_account_request(text, text, text) to service_role;
grant execute on function public.get_player_account_requests(uuid) to service_role;
grant execute on function public.mark_player_account_request_reviewed(uuid, uuid) to service_role;
