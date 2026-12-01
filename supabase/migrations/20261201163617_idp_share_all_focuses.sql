-- Each focus is shared and withdrawn independently using its saved record ID.
-- Existing snapshots and their revisions are retained.
begin;
set local lock_timeout = '5s';

drop index public.idp_player_shared_items_one_visible_focus;

create or replace function app_private.idp_player_share_source(p_player_id text, p_kind text, p_source_id uuid)
returns table (
  source_version integer,
  focus_id uuid,
  title text,
  description text,
  due_on date,
  observed_at timestamptz
) language sql stable security invoker
set search_path = '' as $$
  select focus.row_version, null::uuid, btrim(focus.title), coalesce(focus.description, ''),
    null::date, null::timestamptz
  from public.idp_focuses focus
  where p_kind = 'focus' and focus.id = p_source_id and focus.player_id = p_player_id
    and focus.organization_id = 'club-ncc' and focus.team_id = 'team-ncc-first'
    and focus.deleted_at is null
    and focus.status in ('Active', 'Needs Evidence', 'Ready For Review', 'Reviewed')
  union all
  select goal.row_version, goal.focus_id, btrim(goal.title), coalesce(goal.description, ''),
    goal.due_on, null::timestamptz
  from public.idp_development_goals goal
  where p_kind = 'goal' and goal.id = p_source_id and goal.player_id = p_player_id
    and goal.organization_id = 'club-ncc' and goal.team_id = 'team-ncc-first'
    and goal.deleted_at is null and goal.status in ('active', 'paused', 'at_risk', 'achieved')
  union all
  select observation.row_version, observation.focus_id, observation.evidence_type, btrim(observation.note),
    null::date, observation.created_at
  from public.idp_evidence observation
  where p_kind = 'observation' and observation.id = p_source_id and observation.player_id = p_player_id
    and observation.organization_id = 'club-ncc' and observation.team_id = 'team-ncc-first'
    and observation.deleted_at is null and observation.status = 'active'
    and observation.evidence_type in ('Coach Note', 'Training Observation', 'Match Observation', 'Leadership Note')
    and nullif(btrim(observation.note), '') is not null;
$$;

create function app_private.idp_player_visible_focus_ids(p_organization_id uuid, p_team_id uuid, p_player_id text)
returns uuid[] language sql stable security invoker
set search_path = '' as $$
  select coalesce(array_agg(item.source_id), '{}'::uuid[])
  from public.idp_player_shared_items item
  where (item.organization_id, item.team_id, item.player_id) = (p_organization_id, p_team_id, p_player_id)
    and item.kind = 'focus' and item.published
    and exists (
      select 1 from app_private.idp_player_share_source(item.player_id, 'focus', item.source_id)
    );
$$;

revoke all on function app_private.idp_player_visible_focus_ids(uuid, uuid, text) from public, anon, authenticated;
grant execute on function app_private.idp_player_visible_focus_ids(uuid, uuid, text) to service_role;

create or replace function public.manage_idp_player_sharing(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_player_id text,
  p_operation text, p_kind text, p_source_id uuid, p_source_version integer,
  p_revision integer, p_next_step text, p_standalone boolean
) returns jsonb language plpgsql security invoker
set search_path = '' as $$
declare
  source record;
  shared public.idp_player_shared_items%rowtype;
  visible_focus_ids uuid[];
  published_goal_is_leadership boolean := false;
  bounded_next_step text := coalesce(btrim(p_next_step), '');
  standalone boolean := coalesce(p_standalone, false);
begin
  if not app_private.leaderboard_actor_has_role(p_actor_id, p_organization_id, p_team_id,
    array['admin', 'club-admin', 'team-admin', 'coach']) then
    raise exception 'Active IDP publishing membership required.' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.performance_player_accounts account
    join public.platform_teams team on team.id = account.team_id and team.organization_id = account.organization_id
    join public.platform_organizations organization on organization.id = team.organization_id
    where (account.organization_id, account.team_id, account.player_id) =
      (p_organization_id, p_team_id, p_player_id)
      and account.revoked_at is null and account.demo_until is null
      and app_private.performance_eligible_account(account.user_id)
      and team.status = 'active' and team.deleted_at is null
      and organization.status = 'active' and organization.deleted_at is null
      and team.metadata ->> 'legacyTeamId' = 'team-north-carolina-courage'
      and organization.metadata ->> 'legacyOrganization' = 'football-science-live'
  ) then
    return jsonb_build_object('state', 'unlinked');
  end if;

  if p_operation is null or p_operation not in ('read', 'publish', 'withdraw') then
    raise exception 'Invalid IDP sharing operation.' using errcode = '22023';
  end if;

  if p_operation = 'read' and p_source_id is null and p_kind is null then
    visible_focus_ids := app_private.idp_player_visible_focus_ids(p_organization_id, p_team_id, p_player_id);
    return jsonb_build_object('state', 'ready', 'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'kind', item.kind, 'id', item.source_id, 'sourceVersion', item.source_version,
        'publishedSourceVersion', item.source_version,
        'focusId', item.focus_id, 'title', item.title, 'description', item.description,
        'nextStep', item.next_step, 'dueOn', item.due_on, 'observedAt', item.observed_at,
        'published', item.published, 'revision', item.revision, 'standalone', item.standalone,
        'visible', coalesce(item.published and (item.kind = 'focus' or item.standalone
          or item.focus_id is null or item.focus_id = any(visible_focus_ids)), false) and exists (
          select 1 from app_private.idp_player_share_source(item.player_id, item.kind, item.source_id)
        )
      ) order by item.published_at desc, item.source_id)
      from public.idp_player_shared_items item
      where (item.organization_id, item.team_id, item.player_id) = (p_organization_id, p_team_id, p_player_id)
    ), '[]'::jsonb));
  end if;

  if p_kind is null or p_kind not in ('focus', 'goal', 'observation') or p_source_id is null
    or (p_operation <> 'read' and (p_revision is null or p_revision < 0 or p_revision >= 2147483647))
    or (p_operation = 'publish' and (p_source_version is null or p_source_version < 1
      or char_length(bounded_next_step) > 800 or (standalone and p_kind <> 'observation')
      or (p_kind <> 'focus' and p_next_step is not null))) then
    raise exception 'Invalid IDP sharing record.' using errcode = '22023';
  end if;

  if p_operation <> 'read' then
    -- Serialize publishing and withdrawing focuses and their linked records.
    perform pg_advisory_xact_lock(hashtextextended(
      jsonb_build_array(p_organization_id, p_team_id, p_player_id, 'idp-player-sharing')::text, 0));
  end if;

  select * into shared from public.idp_player_shared_items
  where (organization_id, team_id, player_id, kind, source_id) =
    (p_organization_id, p_team_id, p_player_id, p_kind, p_source_id);
  if p_operation <> 'read' and coalesce(shared.revision, 0) <> p_revision then
    return jsonb_build_object('state', 'conflict');
  end if;

  if p_operation = 'publish' then
    -- Hold the reviewed source version until its public snapshot is committed.
    if p_kind = 'focus' then
      perform 1 from public.idp_focuses where id = p_source_id and player_id = p_player_id
        and organization_id = 'club-ncc' and team_id = 'team-ncc-first' for share;
    elsif p_kind = 'goal' then
      select goal.goal_role = 'leadership' or goal.category = 'Leadership'
      into published_goal_is_leadership
      from public.idp_development_goals goal
      where goal.id = p_source_id and goal.player_id = p_player_id
        and goal.organization_id = 'club-ncc' and goal.team_id = 'team-ncc-first'
      for share;
      if not found then return jsonb_build_object('state', 'not-found'); end if;
    else
      perform 1 from public.idp_evidence where id = p_source_id and player_id = p_player_id
        and organization_id = 'club-ncc' and team_id = 'team-ncc-first' for share;
    end if;
  end if;
  select * into source from app_private.idp_player_share_source(p_player_id, p_kind, p_source_id);
  if not found and p_operation <> 'withdraw' then
    return jsonb_build_object('state', 'not-found');
  end if;

  if p_operation = 'publish' then
    if source.source_version <> p_source_version then
      return jsonb_build_object('state', 'source-conflict');
    end if;
    if source.focus_id is not null and not standalone
      and not (source.focus_id = any(app_private.idp_player_visible_focus_ids(p_organization_id, p_team_id, p_player_id))) then
      return jsonb_build_object('state', 'focus-not-shared');
    end if;

    insert into public.idp_player_shared_items as item (
      organization_id, team_id, player_id, kind, source_id, source_version, focus_id,
      standalone, title, description, next_step, due_on, observed_at, updated_by, goal_is_leadership
    ) values (
      p_organization_id, p_team_id, p_player_id, p_kind, p_source_id, source.source_version, source.focus_id,
      standalone, source.title, source.description, bounded_next_step, source.due_on, source.observed_at,
      p_actor_id, published_goal_is_leadership
    ) on conflict (organization_id, team_id, player_id, kind, source_id) do update set
      source_version = excluded.source_version, focus_id = excluded.focus_id, standalone = excluded.standalone,
      title = excluded.title, description = excluded.description, next_step = excluded.next_step,
      due_on = excluded.due_on, observed_at = excluded.observed_at, published = true, published_at = now(),
      revision = item.revision + 1, updated_at = now(), updated_by = excluded.updated_by,
      goal_is_leadership = excluded.goal_is_leadership
    returning * into shared;
  elsif p_operation = 'withdraw' then
    update public.idp_player_shared_items
    set published = false, revision = revision + 1, updated_at = now(), updated_by = p_actor_id
    where (organization_id, team_id, player_id, kind, source_id) =
      (p_organization_id, p_team_id, p_player_id, p_kind, p_source_id) and published
    returning * into shared;
    if not found then return jsonb_build_object('state', 'conflict'); end if;
  end if;

  visible_focus_ids := app_private.idp_player_visible_focus_ids(p_organization_id, p_team_id, p_player_id);
  return jsonb_build_object('state', 'ready', 'item', jsonb_build_object(
    'kind', p_kind, 'id', p_source_id, 'sourceVersion', coalesce(source.source_version, shared.source_version),
    'publishedSourceVersion', shared.source_version,
    'focusId', case when source.source_version is not null then source.focus_id else shared.focus_id end,
    'title', coalesce(source.title, shared.title), 'description', coalesce(source.description, shared.description),
    'nextStep', coalesce(shared.next_step, ''),
    'dueOn', case when source.source_version is not null then source.due_on else shared.due_on end,
    'observedAt', case when source.source_version is not null then source.observed_at else shared.observed_at end,
    'published', coalesce(shared.published, false), 'revision', coalesce(shared.revision, 0),
    'standalone', coalesce(shared.standalone, false),
    'visible', coalesce(shared.published and source.source_version is not null and
      (p_kind = 'focus' or shared.standalone or shared.focus_id is null or shared.focus_id = any(visible_focus_ids)), false)
  ));
end;
$$;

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
        'nextStep', item.next_step, 'publishedAt', item.published_at, 'focusLevel', focus.focus_level) as card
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
    'focus', (select card - 'focusLevel' from active_focuses order by priority, published_at desc, source_id limit 1),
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
      'observedAt', observed_at, 'publishedAt', published_at) order by observed_at desc, source_id)
      from (select * from visible_records where kind = 'observation'
        order by observed_at desc, source_id limit 48) observation), '[]'::jsonb)
  );
$$;

drop function app_private.idp_player_active_shared_focus(uuid, uuid, text);

commit;
