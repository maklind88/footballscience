-- Keep the first view of each published goal revision, independently of observations.
begin;
set local lock_timeout = '5s';

create table app_private.player_idp_goal_reads (
  organization_id uuid not null,
  team_id uuid not null,
  player_id text not null,
  source_id uuid not null,
  revision integer not null check (revision > 0),
  kind text not null default 'goal' check (kind = 'goal'),
  seen_at timestamptz not null default statement_timestamp(),
  primary key (organization_id, team_id, player_id, source_id, revision),
  foreign key (organization_id, team_id, player_id, kind, source_id)
    references public.idp_player_shared_items (organization_id, team_id, player_id, kind, source_id) on delete cascade
);

alter table app_private.player_idp_goal_reads enable row level security;
revoke all on app_private.player_idp_goal_reads from public, anon, authenticated, service_role;
grant select on app_private.player_idp_goal_reads to service_role;
grant insert (organization_id, team_id, player_id, source_id, revision)
  on app_private.player_idp_goal_reads to service_role;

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
    'goals', coalesce((
      select jsonb_agg(jsonb_build_object('id', goal.source_id, 'focusId', goal.focus_id,
        'title', goal.title, 'description', goal.description, 'dueOn', goal.due_on, 'publishedAt', goal.published_at,
        'isLeadership', goal.goal_is_leadership, 'revision', goal.revision, 'playerSeenAt', receipt.seen_at)
        order by goal.published_at desc, goal.source_id)
      from (select * from visible_records where kind = 'goal' order by published_at desc, source_id limit 48) goal
      left join app_private.player_idp_goal_reads receipt
        on (receipt.organization_id, receipt.team_id, receipt.player_id, receipt.source_id, receipt.revision) =
          (goal.organization_id, goal.team_id, goal.player_id, goal.source_id, goal.revision)
    ), '[]'::jsonb),
    'observations', coalesce((
      select jsonb_agg(jsonb_build_object('id', observation.source_id,
        'focusId', case when observation.standalone then null else observation.focus_id end,
        'title', observation.title, 'description', observation.description, 'observedAt', observation.observed_at,
        'publishedAt', observation.published_at, 'revision', observation.revision, 'playerSeenAt', receipt.seen_at)
        order by observation.observed_at desc, observation.source_id)
      from (select * from visible_records where kind = 'observation'
        order by observed_at desc, source_id limit 48) observation
      left join app_private.player_idp_observation_reads receipt
        on (receipt.organization_id, receipt.team_id, receipt.player_id, receipt.source_id, receipt.revision) =
          (observation.organization_id, observation.team_id, observation.player_id, observation.source_id, observation.revision)
    ), '[]'::jsonb)
  );
$$;

create function public.mark_player_idp_goals_seen(p_user_id uuid, p_player_id text, p_seen jsonb)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  accepted boolean;
begin
  if p_user_id is null or coalesce((select auth.uid()), p_user_id) is distinct from p_user_id
    or p_player_id is null or char_length(p_player_id) not between 1 and 160 then
    return null;
  end if;

  if jsonb_typeof(p_seen) is distinct from 'array' then
    raise exception 'Invalid goal card receipt.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_seen) not between 1 and 50 or exists (
    select 1 from jsonb_array_elements(p_seen) as incoming(entry)
    where case when jsonb_typeof(entry) = 'object'
      then (entry - 'id' - 'revision') <> '{}'::jsonb
        or jsonb_typeof(entry -> 'id') is distinct from 'string'
        or (entry ->> 'id') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        or case when jsonb_typeof(entry -> 'revision') = 'number'
          and (entry ->> 'revision') ~ '^[1-9][0-9]{0,9}$'
          then (entry ->> 'revision')::numeric >= 2147483647 else true end
      else true end
  ) then
    raise exception 'Invalid goal card receipt.' using errcode = '22023';
  end if;

  -- Use the same verified non-demo account binding as the goal-attempts API.
  -- Selection and persistence use the exact publication visible in this statement.
  with binding as materialized (
    select * from app_private.idp_player_goal_attempt_scope(p_user_id, p_player_id)
  ), saved as (
    insert into app_private.player_idp_goal_reads (organization_id, team_id, player_id, source_id, revision)
    select binding.organization_id, binding.team_id, p_player_id, visible.id, visible.revision
    from binding
    cross join lateral jsonb_to_recordset(
      app_private.read_idp_player_sharing(binding.organization_id, binding.team_id, p_player_id) -> 'goals'
    ) visible(id uuid, revision integer)
    where exists (
      select 1 from jsonb_to_recordset(p_seen) requested(id uuid, revision integer)
      where (requested.id, requested.revision) = (visible.id, visible.revision)
    )
    order by visible.id, visible.revision
    on conflict (organization_id, team_id, player_id, source_id, revision) do nothing
  )
  select true into accepted from binding;
  return accepted;
end;
$$;

create function public.read_staff_idp_goal_views(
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
    select jsonb_agg(jsonb_build_object('id', visible.id, 'revision', visible.revision, 'seenAt', visible."playerSeenAt")
      order by visible.id)
    from jsonb_to_recordset(
      app_private.read_idp_player_sharing(p_organization_id, p_team_id, p_player_id) -> 'goals'
    ) visible(id uuid, revision integer, "playerSeenAt" timestamptz)
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.mark_player_idp_goals_seen(uuid, text, jsonb),
  public.read_staff_idp_goal_views(uuid, uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.mark_player_idp_goals_seen(uuid, text, jsonb),
  public.read_staff_idp_goal_views(uuid, uuid, uuid, text) to service_role;

commit;
