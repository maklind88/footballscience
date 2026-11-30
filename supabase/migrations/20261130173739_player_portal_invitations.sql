create table app_private.player_invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.platform_organizations(id) on delete restrict,
  club_id uuid not null references public.platform_clubs(id) on delete restrict,
  team_id uuid not null references public.platform_teams(id) on delete restrict,
  player_id text not null check (char_length(player_id) between 1 and 193 and player_id not like 'performance-qa-%'),
  first_name text not null check (char_length(first_name) between 1 and 80),
  last_name text not null check (char_length(last_name) between 1 and 80),
  code_hash text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  reserved_email text,
  revoked_at timestamptz,
  redeemed_at timestamptz
);

create unique index player_invitations_one_unredeemed
  on app_private.player_invitations (organization_id, team_id, player_id)
  where redeemed_at is null;

alter table app_private.player_invitations enable row level security;
revoke all on app_private.player_invitations from public, anon, authenticated, service_role;

create function app_private.manage_player_invitations(
  p_actor_id uuid, p_player_id text, p_first_name text, p_last_name text, p_code_hash text, p_revoke_id uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  scope record;
  invitation app_private.player_invitations%rowtype;
begin
  select * into scope from app_private.player_account_review_scope(p_actor_id);
  if not found then return null; end if;

  if p_revoke_id is not null then
    update app_private.player_invitations i set revoked_at = now()
    where i.id = p_revoke_id and (i.organization_id, i.club_id, i.team_id) =
        (scope.organization_id, scope.club_id, scope.team_id) and i.redeemed_at is null
    returning i.* into invitation;
    return jsonb_build_object('status', case when found then 'revoked' else 'not_found' end);
  end if;

  if p_player_id is null then
    return (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', i.id, 'playerId', i.player_id, 'expiresAt', i.expires_at
      ) order by i.expires_at), '[]'::jsonb)
      from app_private.player_invitations i
      where (i.organization_id, i.club_id, i.team_id) = (scope.organization_id, scope.club_id, scope.team_id)
        and i.revoked_at is null and i.redeemed_at is null and i.expires_at > now()
    );
  end if;

  if exists (select 1 from public.performance_player_accounts a where
    (a.organization_id, a.team_id, a.player_id) = (scope.organization_id, scope.team_id, p_player_id)
    and a.revoked_at is null) then
    return jsonb_build_object('status', 'linked');
  end if;

  -- Retain the identity when replacing a code so a pending Auth user can retry.
  insert into app_private.player_invitations as i (
    organization_id, club_id, team_id, player_id, first_name, last_name, code_hash, created_by
  ) values (scope.organization_id, scope.club_id, scope.team_id, p_player_id,
    p_first_name, p_last_name, p_code_hash, p_actor_id)
  on conflict (organization_id, team_id, player_id) where redeemed_at is null do update
    set code_hash = excluded.code_hash, first_name = excluded.first_name, last_name = excluded.last_name,
      created_at = excluded.created_at, expires_at = excluded.expires_at, created_by = excluded.created_by,
      revoked_at = null, reserved_email = null
    where i.revoked_at is not null or i.expires_at <= clock_timestamp()
  returning * into invitation;
  if not found then return jsonb_build_object('status', 'open'); end if;
  return jsonb_build_object('status', 'created', 'id', invitation.id, 'expiresAt', invitation.expires_at);
end;
$$;

create function app_private.reserve_player_invitation(p_code_hash text, p_email text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  invitation app_private.player_invitations%rowtype;
  identity record;
  account_exists boolean;
begin
  if p_email is null or char_length(p_email) > 180 or p_email <> lower(p_email)
    or p_email !~ '^[^[:space:][:cntrl:]@]+@[^[:space:][:cntrl:]@]+\.[^[:space:][:cntrl:]@]+$' then
    return null;
  end if;

  select * into invitation from app_private.player_invitations i
  where i.code_hash = p_code_hash for update;
  if not found or invitation.revoked_at is not null or invitation.redeemed_at is not null
    or invitation.expires_at <= clock_timestamp()
    or (invitation.reserved_email is not null and invitation.reserved_email <> p_email)
    or not exists (select 1 from app_private.player_account_review_scope(invitation.created_by) s
      where (s.organization_id, s.club_id, s.team_id) = (invitation.organization_id, invitation.club_id, invitation.team_id))
    or exists (select 1 from public.performance_player_accounts a where
      (a.organization_id, a.team_id, a.player_id) = (invitation.organization_id, invitation.team_id, invitation.player_id)
      and a.revoked_at is null) then return null; end if;

  select * into identity from app_private.player_registration_identity(invitation.id, p_email);
  account_exists := found;
  if account_exists and not identity.portal_owned then return null; end if;

  update app_private.player_invitations set reserved_email = p_email where id = invitation.id;
  return jsonb_build_object('id', invitation.id, 'firstName', invitation.first_name, 'lastName', invitation.last_name,
    'action', case when account_exists then 'send-setup' else 'create' end);
end;
$$;

create function app_private.activate_player_invitation(p_user_id uuid, p_roster_ids text[])
returns text language plpgsql security definer set search_path = '' as $$
declare
  portal_user auth.users%rowtype;
  invitation app_private.player_invitations%rowtype;
  identity record;
begin
  select * into portal_user from auth.users where id = p_user_id;
  if not found then return 'unavailable'; end if;
  if portal_user.raw_app_meta_data ->> 'player_invitation' is distinct from 'true' then return 'legacy'; end if;
  if portal_user.raw_app_meta_data ->> 'player_request_id' !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    return 'unavailable';
  end if;

  select * into invitation from app_private.player_invitations i
    where i.id = (portal_user.raw_app_meta_data ->> 'player_request_id')::uuid for update;
  if not found or invitation.reserved_email is distinct from lower(portal_user.email) then return 'unavailable'; end if;

  select * into identity from app_private.player_registration_identity(invitation.id, invitation.reserved_email);
  if not found or identity.user_id <> p_user_id or not identity.portal_owned or identity.registration_state <> 'ready' then
    return 'unavailable';
  end if;

  if invitation.redeemed_at is not null then
    return case when exists (select 1 from public.performance_player_accounts a where
      (a.organization_id, a.team_id, a.player_id, a.user_id) =
      (invitation.organization_id, invitation.team_id, invitation.player_id, p_user_id)
      and a.revoked_at is null) then 'linked' else 'unavailable' end;
  end if;
  if invitation.revoked_at is not null or invitation.expires_at <= clock_timestamp()
    or not coalesce(invitation.player_id = any(p_roster_ids), false)
    or not exists (select 1 from app_private.player_account_review_scope(invitation.created_by) s
      where (s.organization_id, s.club_id, s.team_id) = (invitation.organization_id, invitation.club_id, invitation.team_id))
    then return 'unavailable'; end if;

  begin
    insert into public.player_account_requests (
      id, organization_id, club_id, team_id, first_name, last_name, email,
      reviewed_at, reviewed_by, approved_user_id, approved_player_id
    ) values (invitation.id, invitation.organization_id, invitation.club_id, invitation.team_id,
      invitation.first_name, invitation.last_name, invitation.reserved_email, now(), invitation.created_by,
      p_user_id, invitation.player_id);

    if app_private.manage_performance_player_account(invitation.created_by, invitation.organization_id,
      invitation.team_id, invitation.player_id, invitation.reserved_email) is distinct from 'linked' then
      raise sqlstate 'P0002';
    end if;
    update app_private.player_invitations set redeemed_at = now() where id = invitation.id;
  exception when no_data_found or insufficient_privilege then
    return 'unavailable';
  end;
  return 'linked';
end;
$$;

create function public.manage_player_invitations(
  p_actor_id uuid, p_player_id text default null, p_first_name text default null,
  p_last_name text default null, p_code_hash text default null, p_revoke_id uuid default null
) returns jsonb language sql security invoker set search_path = '' as $$
  select app_private.manage_player_invitations(p_actor_id, p_player_id, p_first_name, p_last_name, p_code_hash, p_revoke_id);
$$;

create function public.reserve_player_invitation(p_code_hash text, p_email text)
returns jsonb language sql security invoker set search_path = '' as $$
  select app_private.reserve_player_invitation(p_code_hash, p_email);
$$;

create function public.activate_player_invitation(p_user_id uuid, p_roster_ids text[])
returns text language sql security invoker set search_path = '' as $$
  select app_private.activate_player_invitation(p_user_id, p_roster_ids);
$$;

revoke all on function app_private.manage_player_invitations(uuid, text, text, text, text, uuid),
  app_private.reserve_player_invitation(text, text), app_private.activate_player_invitation(uuid, text[]),
  public.manage_player_invitations(uuid, text, text, text, text, uuid),
  public.reserve_player_invitation(text, text), public.activate_player_invitation(uuid, text[])
from public, anon, authenticated;

grant execute on function app_private.manage_player_invitations(uuid, text, text, text, text, uuid),
  app_private.reserve_player_invitation(text, text), app_private.activate_player_invitation(uuid, text[]),
  public.manage_player_invitations(uuid, text, text, text, text, uuid),
  public.reserve_player_invitation(text, text), public.activate_player_invitation(uuid, text[])
to service_role;
