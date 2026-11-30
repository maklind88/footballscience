create function app_private.manage_player_app_accounts(
  p_actor_id uuid, p_action text, p_player_id text, p_user_id uuid, p_linked_at timestamptz
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  scope record;
begin
  -- The service supplies the authenticated actor. If a user JWT is present,
  -- its identity must also match. Every operation rechecks active membership.
  if coalesce((select auth.uid()), p_actor_id) is distinct from p_actor_id then
    return null;
  end if;
  select * into scope from app_private.player_account_review_scope(p_actor_id);
  if not found then return null; end if;

  if p_action = 'list' and p_player_id is null and p_user_id is null and p_linked_at is null then
    return (
      select coalesce(jsonb_agg(jsonb_build_object(
        'playerId', account.player_id,
        'userId', account.user_id,
        'email', login.email,
        'linkedAt', account.linked_at,
        'canSetPassword', not coalesce(login.is_sso_user, false)
          and app_private.performance_eligible_account(account.user_id)
      ) order by account.player_id), '[]'::jsonb)
      from public.performance_player_accounts account
      join auth.users login on login.id = account.user_id
      where (account.organization_id, account.team_id) = (scope.organization_id, scope.team_id)
        and account.revoked_at is null and account.demo_until is null
    );
  end if;

  if p_action is null or p_action not in ('revoke', 'password-target')
    or p_player_id is null or char_length(p_player_id) not between 1 and 193
    or p_user_id is null or p_linked_at is null then
    return jsonb_build_object('status', 'invalid');
  end if;

  if p_action = 'revoke' then
    -- Match the original link, even if the same user has since been relinked.
    update public.performance_player_accounts account
    set revoked_at = clock_timestamp(), revoked_by = p_actor_id
    where (account.organization_id, account.team_id) = (scope.organization_id, scope.team_id)
      and (account.player_id, account.user_id, account.linked_at) = (p_player_id, p_user_id, p_linked_at)
      and account.revoked_at is null and account.demo_until is null;
    return jsonb_build_object('status', case when found then 'revoked' else 'stale' end);
  end if;

  if exists (
    select 1 from public.performance_player_accounts account
    join auth.users login on login.id = account.user_id
    where (account.organization_id, account.team_id) = (scope.organization_id, scope.team_id)
      and (account.player_id, account.user_id, account.linked_at) = (p_player_id, p_user_id, p_linked_at)
      and account.revoked_at is null and account.demo_until is null
      and not coalesce(login.is_sso_user, false)
      and app_private.performance_eligible_account(account.user_id)
  ) then
    return jsonb_build_object('status', 'ready', 'userId', p_user_id);
  end if;
  return jsonb_build_object('status', 'stale');
end;
$$;

create function public.manage_player_app_accounts(
  p_actor_id uuid, p_action text default 'list', p_player_id text default null,
  p_user_id uuid default null, p_linked_at timestamptz default null
) returns jsonb language sql security invoker set search_path = '' as $$
  select app_private.manage_player_app_accounts(p_actor_id, p_action, p_player_id, p_user_id, p_linked_at);
$$;

revoke all on function app_private.manage_player_app_accounts(uuid, text, text, uuid, timestamptz),
  public.manage_player_app_accounts(uuid, text, text, uuid, timestamptz) from public, anon, authenticated;
grant execute on function app_private.manage_player_app_accounts(uuid, text, text, uuid, timestamptz),
  public.manage_player_app_accounts(uuid, text, text, uuid, timestamptz) to service_role;
