-- Record when feedback cards are shown, separately from the legacy dialog acknowledgement.
begin;
set local lock_timeout = '5s';

alter table app_private.staff_idp_feedback_reads add column card_seen_at timestamptz;
grant update (card_seen_at) on app_private.staff_idp_feedback_reads to service_role;
create index staff_idp_feedback_card_first_seen on app_private.staff_idp_feedback_reads
  (organization_id, team_id, player_id, feedback_id, card_seen_at)
  where card_seen_at is not null;

create table app_private.player_idp_observation_reads (
  organization_id uuid not null,
  team_id uuid not null,
  player_id text not null,
  source_id uuid not null,
  revision integer not null check (revision > 0),
  kind text not null default 'observation' check (kind = 'observation'),
  seen_at timestamptz not null default statement_timestamp(),
  primary key (organization_id, team_id, player_id, source_id, revision),
  foreign key (organization_id, team_id, player_id, kind, source_id)
    references public.idp_player_shared_items(organization_id, team_id, player_id, kind, source_id) on delete cascade
);

alter table app_private.player_idp_observation_reads enable row level security;
revoke all on app_private.player_idp_observation_reads from public, anon, authenticated, service_role;
grant select, insert on app_private.player_idp_observation_reads to service_role;

create or replace function app_private.read_idp_player_sharing(p_organization_id uuid, p_team_id uuid, p_player_id text)
returns jsonb language sql stable security invoker
set search_path = '' as $$
  with recorded as (
    select *
    from public.idp_player_shared_items item
    where (item.organization_id, item.team_id, item.player_id) = (p_organization_id, p_team_id, p_player_id)
  ), valid as (
    select item.* from recorded item
    where item.published and exists (
      select 1 from app_private.idp_player_share_source(item.player_id, item.kind, item.source_id)
    )
  ), active_focuses as (
    select item.source_id, item.published_at,
      case focus.focus_level when 'main' then 1 when 'secondary' then 2 else 3 end as priority,
      jsonb_build_object('id', item.source_id, 'title', item.title, 'description', item.description,
        'nextStep', item.next_step, 'publishedAt', item.published_at, 'focusLevel', focus.focus_level,
        'isLeadership', focus.category = 'Leadership') as card
    from valid item
    join public.idp_focuses focus on focus.id = item.source_id and focus.player_id = item.player_id
    where item.kind = 'focus'
  ), visible_records as (
    select item.*
    from valid item
    where item.kind <> 'focus' and (item.standalone or item.focus_id is null
      or item.focus_id in (select source_id from active_focuses))
  ), assigned_coach as (
    select name.display_name
    from public.idp_profiles idp
    join public.platform_user_profiles staff on staff.user_id =
      case when idp.primary_owner_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        then idp.primary_owner_id::uuid end
    cross join lateral (
      select coalesce(nullif(btrim(staff.display_name), ''), nullif(btrim(concat_ws(' ', staff.first_name, staff.last_name)), ''))
        as display_name
    ) name
    where idp.organization_id = 'club-ncc' and idp.team_id = 'team-ncc-first' and idp.player_id = p_player_id
      and idp.deleted_at is null and idp.status <> 'archived' and staff.status = 'active' and staff.deleted_at is null
      and name.display_name not like '%@%'
      and app_private.leaderboard_actor_has_role(staff.user_id, p_organization_id, p_team_id,
        array['admin', 'club-admin', 'team-admin', 'coach'])
  )
  select jsonb_build_object(
    'useLegacyFocus', not exists (select 1 from recorded where kind = 'focus'),
    'coach', (select jsonb_build_object('name', display_name) from assigned_coach limit 1),
    'focus', (select card - 'focusLevel' - 'isLeadership' from active_focuses order by priority, published_at desc, source_id limit 1),
    'focuses', coalesce((select jsonb_agg(card order by priority, published_at desc, source_id)
      from active_focuses), '[]'::jsonb),
    'goals', coalesce((select jsonb_agg(jsonb_build_object('id', source_id, 'focusId', focus_id,
      'title', title, 'description', description, 'dueOn', due_on, 'publishedAt', published_at,
      'isLeadership', goal_is_leadership)
      order by published_at desc, source_id) from (
        select * from visible_records where kind = 'goal' order by published_at desc, source_id limit 48
      ) goal), '[]'::jsonb),
    'observations', coalesce((select jsonb_agg(jsonb_build_object('id', source_id,
      'focusId', case when standalone then null else focus_id end, 'title', title, 'description', description,
      'observedAt', observed_at, 'publishedAt', published_at, 'revision', revision) order by observed_at desc, source_id)
      from (select * from visible_records where kind = 'observation'
        order by observed_at desc, source_id limit 48) observation), '[]'::jsonb)
  );
$$;

create or replace function public.read_player_idp_feedback(p_user_id uuid, p_player_id text)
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
    select jsonb_agg(
      jsonb_build_object('id', recent.feedback_id, 'message', recent.message, 'createdAt', recent.created_at)
      || case when seen.first_seen is null then '{}'::jsonb
        else jsonb_build_object('staffSeenAt', seen.first_seen) end
      order by recent.created_at desc, recent.feedback_id desc)
    from (
      select feedback_id, message, created_at from app_private.player_idp_feedback
      where (organization_id, team_id, player_id, author_user_id) =
        (binding.organization_id, binding.team_id, p_player_id, p_user_id)
      order by created_at desc, feedback_id desc
      limit 50
    ) recent
    cross join lateral (
      select min(view.card_seen_at) as first_seen
      from app_private.staff_idp_feedback_reads view
      where (view.organization_id, view.team_id, view.player_id, view.feedback_id) =
        (binding.organization_id, binding.team_id, p_player_id, recent.feedback_id)
        and view.card_seen_at is not null
    ) seen
  ), '[]'::jsonb);
end;
$$;

create function app_private.assert_staff_idp_receipt_scope(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_player_id text
) returns void language plpgsql stable security invoker set search_path = '' as $$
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
  if p_player_id is null or char_length(p_player_id) not between 1 and 160 then
    raise exception 'Invalid IDP player.' using errcode = '22023';
  end if;
end;
$$;

create function public.staff_player_idp_feedback_cards_seen(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_player_id text, p_seen_ids uuid[]
) returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  perform app_private.assert_staff_idp_receipt_scope(p_actor_id, p_organization_id, p_team_id, p_player_id);
  if p_seen_ids is null or cardinality(p_seen_ids) not between 1 and 50
    or array_position(p_seen_ids, null) is not null then
    raise exception 'Invalid feedback card receipt.' using errcode = '22023';
  end if;

  insert into app_private.staff_idp_feedback_reads as receipt
    (organization_id, team_id, player_id, reader_user_id, feedback_id, card_seen_at)
  select feedback.organization_id, feedback.team_id, feedback.player_id, p_actor_id,
    feedback.feedback_id, statement_timestamp()
  from app_private.player_idp_feedback feedback
  where (feedback.organization_id, feedback.team_id, feedback.player_id) = (p_organization_id, p_team_id, p_player_id)
    and feedback.feedback_id = any(p_seen_ids)
  order by feedback.feedback_id
  on conflict (organization_id, team_id, player_id, reader_user_id, feedback_id)
    do update set card_seen_at = excluded.card_seen_at where receipt.card_seen_at is null;

  return public.staff_player_idp_feedback_has_unread(p_actor_id, p_organization_id, p_team_id, p_player_id, null);
end;
$$;

create function public.mark_player_idp_observations_seen(
  p_user_id uuid, p_player_id text, p_seen jsonb
) returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  accepted boolean;
begin
  if p_user_id is null or coalesce((select auth.uid()), p_user_id) is distinct from p_user_id
    or p_player_id is null or char_length(p_player_id) not between 1 and 160 then
    return null;
  end if;

  if jsonb_typeof(p_seen) is distinct from 'array' then
    raise exception 'Invalid observation card receipt.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_seen) not between 1 and 50 or exists (
    select 1 from jsonb_array_elements(p_seen) as incoming(entry)
    where case when jsonb_typeof(entry) = 'object'
      then (entry - 'id' - 'revision') <> '{}'::jsonb
        or jsonb_typeof(entry -> 'id') is distinct from 'string'
        or (entry ->> 'id') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        or case when jsonb_typeof(entry -> 'revision') = 'number'
          and (entry ->> 'revision') ~ '^[1-9][0-9]{0,9}$'
          then (entry ->> 'revision')::numeric > 2147483647 else true end
      else true end
  ) then
    raise exception 'Invalid observation card receipt.' using errcode = '22023';
  end if;

  -- Check the exact binding and currently displayed publications in the same
  -- statement as the insert. The original timestamp survives refreshes and retries.
  with binding as materialized (
    select account.organization_id, account.team_id
    from public.performance_player_accounts account
    join public.platform_teams team on (team.id, team.organization_id) = (account.team_id, account.organization_id)
    join public.platform_organizations organization on organization.id = team.organization_id
    where account.user_id = p_user_id and account.player_id = p_player_id
      and account.revoked_at is null and account.demo_until is null
      and team.status = 'active' and team.deleted_at is null
      and organization.status = 'active' and organization.deleted_at is null
      and team.metadata ->> 'legacyTeamId' = 'team-north-carolina-courage'
      and organization.metadata ->> 'legacyOrganization' = 'football-science-live'
      and app_private.performance_eligible_account(p_user_id)
  ), saved as (
    insert into app_private.player_idp_observation_reads (organization_id, team_id, player_id, source_id, revision)
    select binding.organization_id, binding.team_id, p_player_id, visible.id, visible.revision
    from binding
    cross join lateral jsonb_to_recordset(
      app_private.read_idp_player_sharing(binding.organization_id, binding.team_id, p_player_id) -> 'observations'
    ) visible(id uuid, revision integer)
    where exists (
      select 1 from jsonb_to_recordset(p_seen) requested(id uuid, revision integer)
      where (requested.id, requested.revision) = (visible.id, visible.revision)
    )
    order by visible.id, visible.revision
    on conflict do nothing
  )
  select true into accepted from binding;
  return accepted;
end;
$$;

create function public.read_staff_idp_observation_views(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_player_id text
) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  perform app_private.assert_staff_idp_receipt_scope(p_actor_id, p_organization_id, p_team_id, p_player_id);
  if not exists (
    select 1 from public.performance_player_accounts account
    where (account.organization_id, account.team_id, account.player_id) = (p_organization_id, p_team_id, p_player_id)
      and account.revoked_at is null and account.demo_until is null
      and app_private.performance_eligible_account(account.user_id)
  ) then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object('id', receipt.source_id, 'revision', receipt.revision, 'seenAt', receipt.seen_at)
      order by receipt.source_id)
    from jsonb_to_recordset(
      app_private.read_idp_player_sharing(p_organization_id, p_team_id, p_player_id) -> 'observations'
    ) visible(id uuid, revision integer)
    join app_private.player_idp_observation_reads receipt
      on (receipt.organization_id, receipt.team_id, receipt.player_id, receipt.source_id, receipt.revision) =
        (p_organization_id, p_team_id, p_player_id, visible.id, visible.revision)
  ), '[]'::jsonb);
end;
$$;

revoke all on function app_private.assert_staff_idp_receipt_scope(uuid, uuid, uuid, text),
  public.staff_player_idp_feedback_cards_seen(uuid, uuid, uuid, text, uuid[]),
  public.mark_player_idp_observations_seen(uuid, text, jsonb),
  public.read_staff_idp_observation_views(uuid, uuid, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function app_private.assert_staff_idp_receipt_scope(uuid, uuid, uuid, text),
  public.staff_player_idp_feedback_cards_seen(uuid, uuid, uuid, text, uuid[]),
  public.mark_player_idp_observations_seen(uuid, text, jsonb),
  public.read_staff_idp_observation_views(uuid, uuid, uuid, text) to service_role;

commit;
