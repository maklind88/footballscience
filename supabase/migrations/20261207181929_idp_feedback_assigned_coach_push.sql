-- Resolve the IDP coach from the current player profile. The legacy IDP scope
-- maps to exactly one active platform team. An ambiguous mapping cannot authorize delivery.
begin;
set local lock_timeout = '5s';

create function app_private.staff_is_assigned_idp_feedback_coach(
  p_user_id uuid, p_organization_id uuid, p_team_id uuid, p_player_id text
) returns boolean language sql stable security invoker set search_path = '' as $$
  with idp_team as (
    select team.organization_id, team.id, count(*) over () as matches
    from public.platform_teams team
    join public.platform_organizations organization on organization.id = team.organization_id
    where team.status = 'active' and team.deleted_at is null
      and organization.status = 'active' and organization.deleted_at is null
      and team.metadata ->> 'legacyTeamId' = 'team-north-carolina-courage'
      and organization.metadata ->> 'legacyOrganization' = 'football-science-live'
  )
  select exists (
    select 1 from idp_team
    where (idp_team.organization_id, idp_team.id) = (p_organization_id, p_team_id)
      and idp_team.matches = 1
  ) and exists (
    select 1 from public.idp_profiles profile
    where profile.organization_id = 'club-ncc' and profile.team_id = 'team-ncc-first'
      and profile.player_id = p_player_id and profile.deleted_at is null and profile.status <> 'archived'
      and lower(profile.primary_owner_id) = p_user_id::text
  );
$$;

revoke all on function app_private.staff_is_assigned_idp_feedback_coach(uuid, uuid, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function app_private.staff_is_assigned_idp_feedback_coach(uuid, uuid, uuid, text) to service_role;

create or replace function public.claim_staff_player_feedback_push(p_limit integer)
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
      and app_private.staff_is_assigned_idp_feedback_coach(
        device.user_id, feedback.organization_id, feedback.team_id, feedback.player_id)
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

create or replace function public.read_staff_player_feedback_push_target(p_delivery_id uuid, p_lease_token uuid)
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
    and app_private.staff_can_receive_player_feedback_push(device.user_id, device.organization_id, device.team_id)
    and app_private.staff_is_assigned_idp_feedback_coach(
      device.user_id, feedback.organization_id, feedback.team_id, feedback.player_id);
$$;

commit;
