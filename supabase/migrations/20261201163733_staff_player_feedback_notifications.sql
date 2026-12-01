-- Staff delivery observes committed feedback. Player writes and receipts keep
-- their existing transaction and are independent of push delivery.
create table app_private.staff_feedback_push_devices (
  subscription_id uuid not null references public.chat_push_subscriptions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  organization_id uuid not null,
  team_id uuid not null,
  enabled boolean not null default true,
  enabled_at timestamptz not null default statement_timestamp(),
  primary key (subscription_id, organization_id, team_id),
  foreign key (team_id, organization_id) references public.platform_teams(id, organization_id) on delete cascade
);

create table app_private.staff_feedback_push_deliveries (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null,
  organization_id uuid not null,
  team_id uuid not null,
  player_id text not null,
  feedback_id uuid not null,
  attempts integer not null default 1 check (attempts between 1 and 5),
  next_attempt_at timestamptz not null,
  lease_token uuid not null,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'skipped')),
  unique (subscription_id, organization_id, team_id, player_id, feedback_id),
  foreign key (subscription_id, organization_id, team_id)
    references app_private.staff_feedback_push_devices(subscription_id, organization_id, team_id) on delete cascade
);

alter table app_private.staff_feedback_push_devices enable row level security;
alter table app_private.staff_feedback_push_deliveries enable row level security;
revoke all on app_private.staff_feedback_push_devices, app_private.staff_feedback_push_deliveries
  from public, anon, authenticated, service_role;
grant select, insert, update on app_private.staff_feedback_push_devices to service_role;
grant select, insert, update on app_private.staff_feedback_push_deliveries to service_role;

create function app_private.staff_can_receive_player_feedback_push(p_user_id uuid, p_organization_id uuid, p_team_id uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1 from public.platform_user_profiles profile
    join public.platform_teams team on (team.id, team.organization_id) = (p_team_id, p_organization_id)
    join public.platform_organizations organization on organization.id = team.organization_id
    where profile.user_id = p_user_id and profile.status = 'active' and profile.deleted_at is null
      and team.status = 'active' and team.deleted_at is null
      and organization.status = 'active' and organization.deleted_at is null
      and team.metadata ->> 'legacyTeamId' = 'team-north-carolina-courage'
      and organization.metadata ->> 'legacyOrganization' = 'football-science-live'
      and app_private.leaderboard_actor_has_role(p_user_id, p_organization_id, p_team_id,
        array['admin', 'club-admin', 'team-admin', 'coach'])
  );
$$;

create function public.staff_player_feedback_push_preference(
  p_user_id uuid, p_organization_id uuid, p_team_id uuid, p_subscription_id uuid, p_enabled boolean default null
) returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  if p_user_id is null or coalesce((select auth.uid()), p_user_id) is distinct from p_user_id
    or not app_private.staff_can_receive_player_feedback_push(p_user_id, p_organization_id, p_team_id)
    or not exists (
      select 1 from public.chat_push_subscriptions subscription
      where subscription.id = p_subscription_id and subscription.user_id = p_user_id
        and subscription.enabled and subscription.revoked_at is null and subscription.permission = 'granted'
    ) then return null; end if;

  if p_enabled then
    insert into app_private.staff_feedback_push_devices as device (subscription_id, user_id, organization_id, team_id)
    values (p_subscription_id, p_user_id, p_organization_id, p_team_id)
    on conflict (subscription_id, organization_id, team_id) do update
      set user_id = excluded.user_id, enabled_at = excluded.enabled_at, enabled = true
      where not device.enabled or device.user_id is distinct from excluded.user_id;
  elsif p_enabled = false then
    update app_private.staff_feedback_push_devices set enabled = false
    where (subscription_id, user_id, organization_id, team_id) =
      (p_subscription_id, p_user_id, p_organization_id, p_team_id);
  end if;

  return exists (
    select 1 from app_private.staff_feedback_push_devices
    where (subscription_id, user_id, organization_id, team_id) =
      (p_subscription_id, p_user_id, p_organization_id, p_team_id)
      and enabled
  );
end;
$$;

create function public.claim_staff_player_feedback_push(p_limit integer)
returns table (id uuid, lease_token uuid) language sql security invoker set search_path = '' as $$
  with candidate as (
    select device.subscription_id, feedback.organization_id, feedback.team_id, feedback.player_id, feedback.feedback_id
    from app_private.staff_feedback_push_devices device
    join public.chat_push_subscriptions subscription on (subscription.id, subscription.user_id) = (device.subscription_id, device.user_id)
    join app_private.player_idp_feedback feedback on (feedback.organization_id, feedback.team_id) = (device.organization_id, device.team_id)
    left join app_private.staff_feedback_push_deliveries previous on
      (previous.subscription_id, previous.organization_id, previous.team_id, previous.player_id, previous.feedback_id) =
      (device.subscription_id, feedback.organization_id, feedback.team_id, feedback.player_id, feedback.feedback_id)
    where device.enabled and subscription.enabled and subscription.revoked_at is null and subscription.permission = 'granted'
      and feedback.created_at > greatest(device.enabled_at, statement_timestamp() - interval '1 day')
      and feedback.author_user_id <> device.user_id
      and (previous.id is null or (previous.status = 'pending' and previous.attempts < 5 and previous.next_attempt_at <= statement_timestamp()))
      and app_private.staff_can_receive_player_feedback_push(device.user_id, device.organization_id, device.team_id)
    order by feedback.created_at, device.subscription_id, feedback.organization_id, feedback.team_id, feedback.player_id, feedback.feedback_id
    limit least(20, greatest(0, coalesce(p_limit, 0)))
  )
  insert into app_private.staff_feedback_push_deliveries as delivery
    (subscription_id, organization_id, team_id, player_id, feedback_id, lease_token, next_attempt_at)
  select subscription_id, organization_id, team_id, player_id, feedback_id, gen_random_uuid(),
    statement_timestamp() + interval '2 minutes' from candidate
  on conflict (subscription_id, organization_id, team_id, player_id, feedback_id) do update
    set attempts = delivery.attempts + 1, lease_token = excluded.lease_token, next_attempt_at = excluded.next_attempt_at
    where delivery.status = 'pending' and delivery.attempts < 5 and delivery.next_attempt_at <= statement_timestamp()
  returning delivery.id, delivery.lease_token;
$$;

create function public.read_staff_player_feedback_push_target(p_delivery_id uuid, p_lease_token uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('endpoint', subscription.endpoint, 'keys',
    jsonb_build_object('p256dh', subscription.p256dh_key, 'auth', subscription.auth_key))
  from app_private.staff_feedback_push_deliveries delivery
  join app_private.staff_feedback_push_devices device using (subscription_id, organization_id, team_id)
  join public.chat_push_subscriptions subscription on (subscription.id, subscription.user_id) = (device.subscription_id, device.user_id)
  join app_private.player_idp_feedback feedback on
    (feedback.organization_id, feedback.team_id, feedback.player_id, feedback.feedback_id) =
    (delivery.organization_id, delivery.team_id, delivery.player_id, delivery.feedback_id)
  where delivery.id = p_delivery_id and delivery.lease_token = p_lease_token and delivery.status = 'pending'
    and delivery.next_attempt_at > statement_timestamp()
    and device.enabled and subscription.enabled and subscription.revoked_at is null and subscription.permission = 'granted'
    and feedback.created_at > greatest(device.enabled_at, statement_timestamp() - interval '1 day')
    and feedback.author_user_id <> device.user_id
    and app_private.staff_can_receive_player_feedback_push(device.user_id, device.organization_id, device.team_id);
$$;

create function public.finish_staff_player_feedback_push(p_delivery_id uuid, p_lease_token uuid, p_outcome text)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  if p_outcome is null or p_outcome not in ('sent', 'retry', 'failed', 'skipped') then return false; end if;
  update app_private.staff_feedback_push_deliveries
  set status = case when p_outcome = 'retry' then case when attempts < 5 then 'pending' else 'failed' end else p_outcome end,
      lease_token = gen_random_uuid(),
      next_attempt_at = statement_timestamp() + attempts * interval '1 minute'
  where id = p_delivery_id and lease_token = p_lease_token and status = 'pending' and next_attempt_at > statement_timestamp();
  return found;
end;
$$;

revoke all on function app_private.staff_can_receive_player_feedback_push(uuid, uuid, uuid),
  public.staff_player_feedback_push_preference(uuid, uuid, uuid, uuid, boolean),
  public.claim_staff_player_feedback_push(integer), public.read_staff_player_feedback_push_target(uuid, uuid),
  public.finish_staff_player_feedback_push(uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function app_private.staff_can_receive_player_feedback_push(uuid, uuid, uuid),
  public.staff_player_feedback_push_preference(uuid, uuid, uuid, uuid, boolean),
  public.claim_staff_player_feedback_push(integer), public.read_staff_player_feedback_push_target(uuid, uuid),
  public.finish_staff_player_feedback_push(uuid, uuid, text) to service_role;
