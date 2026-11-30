alter table public.player_account_requests
  add column approved_player_id text check (char_length(approved_player_id) between 1 and 193),
  add column approved_user_id uuid references auth.users(id) on delete set null,
  add constraint player_account_request_approval_complete check (
    (approved_player_id is null or reviewed_at is not null)
    and (approved_user_id is null or approved_player_id is not null)
  );

create index player_account_requests_approved_user
on public.player_account_requests (approved_user_id) where approved_user_id is not null;

-- A portal identity receives player access only after its exact request was approved.
-- The existing verified Guest flow continues to support independently provisioned players.
create or replace function app_private.performance_eligible_account(p_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u
    where u.id = p_user_id and u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= now())
      and coalesce(u.raw_app_meta_data ->> 'status', 'active') = 'active'
      and (
        u.raw_app_meta_data ->> 'role' = 'guest'
        or (
          u.raw_app_meta_data ->> 'role' = 'player-portal'
          and exists (
            select 1 from public.player_account_requests request
            where request.approved_user_id = u.id
              and request.id::text = u.raw_app_meta_data ->> 'player_request_id'
              and request.email = lower(u.email)
          )
        )
      )
      and not exists (
        select 1 from public.platform_memberships m
        where m.user_id = u.id and m.deleted_at is null and m.status = 'active' and m.role <> 'guest'
      )
  );
$$;

-- Use native Auth state and server-controlled metadata to identify the applicant.
create function app_private.player_registration_identity(p_request_id uuid, p_email text)
returns table (user_id uuid, registration_state text, portal_owned boolean)
language sql stable security definer set search_path = '' as $$
  with identities as (
    select u.*, count(*) over () as matches
    from auth.users u where lower(u.email) = p_email and u.deleted_at is null
  ), identity as (
    select u.id, u.email_confirmed_at,
      coalesce(u.raw_app_meta_data ->> 'role' = 'player-portal'
        and u.raw_app_meta_data ->> 'player_request_id' = p_request_id::text, false) as owned,
      u.matches = 1 and (u.banned_until is null or u.banned_until <= now())
        and not coalesce(u.is_sso_user, false)
        and coalesce(u.raw_app_meta_data ->> 'status', 'active') = 'active'
        and not exists (
          select 1 from public.platform_memberships m
          where m.user_id = u.id and m.deleted_at is null and m.status = 'active' and m.role <> 'guest'
        ) as suitable,
      u.raw_app_meta_data ->> 'role' as role
    from identities u
    order by u.id
    limit 1
  )
  select id,
    case
      when not suitable then 'unavailable'
      when owned and email_confirmed_at is null then 'verify-email'
      when (owned or role = 'guest') and email_confirmed_at is not null then 'ready'
      else 'unavailable'
    end,
    owned and suitable
  from identity;
$$;

create function app_private.prepare_player_registration(p_first_name text, p_last_name text, p_email text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  scope record;
  request_id uuid;
  previous_request record;
  identity record;
begin
  select * into scope from app_private.player_account_request_scope();
  if not found then return null; end if;

  -- Allow the approved owner to request a replacement link without reopening the review.
  select r.id, r.approved_user_id into previous_request
  from auth.users u
  join public.player_account_requests r on r.id::text = u.raw_app_meta_data ->> 'player_request_id'
  where u.deleted_at is null and lower(u.email) = p_email and r.email = p_email
    and u.raw_app_meta_data ->> 'role' = 'player-portal'
    and (r.organization_id, r.club_id, r.team_id) = (scope.organization_id, scope.club_id, scope.team_id)
    and r.reviewed_at is not null
  limit 1;
  if found then
    select * into identity from app_private.player_registration_identity(previous_request.id, p_email);
    if found and identity.portal_owned and identity.user_id = previous_request.approved_user_id then
      return jsonb_build_object('id', previous_request.id, 'action', 'send-setup');
    end if;
    return jsonb_build_object('action', 'none');
  end if;

  perform public.submit_player_account_request(p_first_name, p_last_name, p_email);
  select r.id into request_id from public.player_account_requests r
    where (r.organization_id, r.club_id, r.team_id) = (scope.organization_id, scope.club_id, scope.team_id)
      and r.email = p_email and r.reviewed_at is null;
  if request_id is null then return null; end if;

  select * into identity from app_private.player_registration_identity(request_id, p_email);
  return jsonb_build_object(
    'id', request_id,
    'action', case when not found then 'create' when identity.portal_owned then 'send-setup' else 'none' end
  );
end;
$$;

create function public.prepare_player_registration(p_first_name text, p_last_name text, p_email text)
returns jsonb language sql security invoker set search_path = '' as $$
  select app_private.prepare_player_registration(p_first_name, p_last_name, p_email);
$$;

create or replace function public.get_player_account_requests(p_actor_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', pending.id, 'firstName', pending.first_name, 'lastName', pending.last_name,
      'email', pending.email, 'requestedAt', pending.requested_at,
      'registration', coalesce(identity.registration_state, 'awaiting-account')
    ) order by pending.requested_at desc, pending.id desc), '[]'::jsonb)
    from (
      select request.id, request.first_name, request.last_name, request.email, request.requested_at
      from public.player_account_requests request
      where (request.organization_id, request.club_id, request.team_id) = (scope.organization_id, scope.club_id, scope.team_id)
        and request.reviewed_at is null
      order by request.requested_at desc, request.id desc
      limit 51
    ) as pending
    left join lateral app_private.player_registration_identity(pending.id, pending.email) identity on true
  )
  from app_private.player_account_review_scope(p_actor_id) scope;
$$;

create function app_private.approve_player_account_request(p_actor_id uuid, p_request_id uuid, p_player_id text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  requested public.player_account_requests%rowtype;
  scope record;
  identity record;
  outcome text;
begin
  select * into scope from app_private.player_account_review_scope(p_actor_id);
  if not found then return 'forbidden'; end if;

  select request.* into requested from public.player_account_requests request
  where request.id = p_request_id
    and (request.organization_id, request.club_id, request.team_id) = (scope.organization_id, scope.club_id, scope.team_id)
  for update;
  if not found then return 'not_found'; end if;
  if requested.reviewed_at is not null then
    return case when requested.approved_player_id = p_player_id and exists (
      select 1 from public.performance_player_accounts account
      where (account.organization_id, account.team_id, account.player_id, account.user_id) =
        (requested.organization_id, requested.team_id, p_player_id, requested.approved_user_id)
        and account.revoked_at is null
    ) then 'linked' else 'conflict' end;
  end if;

  select * into identity from app_private.player_registration_identity(requested.id, requested.email);
  if not found or identity.registration_state <> 'ready' then return 'not_ready'; end if;

  begin
    update public.player_account_requests request
      set reviewed_at = now(), reviewed_by = p_actor_id, approved_user_id = identity.user_id,
          approved_player_id = p_player_id
      where request.id = p_request_id;
    outcome := app_private.manage_performance_player_account(
      p_actor_id, requested.organization_id, requested.team_id, p_player_id, requested.email
    );
    if outcome is distinct from 'linked' then
      raise exception 'Player account could not be linked' using errcode = 'P0002';
    end if;
  exception when sqlstate 'P0002' then
    return case when outcome = 'conflict' then 'conflict' else 'not_ready' end;
  end;
  return 'linked';
end;
$$;

create function public.approve_player_account_request(p_actor_id uuid, p_request_id uuid, p_player_id text)
returns text language sql security invoker set search_path = '' as $$
  select app_private.approve_player_account_request(p_actor_id, p_request_id, p_player_id);
$$;

revoke all on function app_private.player_registration_identity(uuid, text),
  app_private.prepare_player_registration(text, text, text),
  public.prepare_player_registration(text, text, text),
  app_private.approve_player_account_request(uuid, uuid, text),
  public.approve_player_account_request(uuid, uuid, text)
from public, anon, authenticated;
grant execute on function app_private.player_registration_identity(uuid, text),
  app_private.prepare_player_registration(text, text, text),
  public.prepare_player_registration(text, text, text),
  app_private.approve_player_account_request(uuid, uuid, text),
  public.approve_player_account_request(uuid, uuid, text)
to service_role;
