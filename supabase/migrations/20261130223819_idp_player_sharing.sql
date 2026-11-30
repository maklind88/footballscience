-- Player sharing records explicit publication intent and the fields shown in
-- Staff's preview. The original IDP records remain the editing surface.
create table public.idp_player_shared_items (
  organization_id uuid not null,
  team_id uuid not null,
  player_id text not null check (char_length(player_id) between 1 and 160),
  kind text not null check (kind in ('focus', 'goal', 'observation')),
  source_id uuid not null,
  source_version integer not null check (source_version > 0),
  focus_id uuid,
  standalone boolean not null default false,
  title text not null check (char_length(btrim(title)) between 1 and 180),
  description text not null check (char_length(description) <= 1200),
  next_step text not null default '' check (char_length(next_step) <= 800),
  due_on date,
  observed_at timestamptz,
  published boolean not null default true,
  published_at timestamptz not null default now(),
  revision integer not null default 1 check (revision > 0),
  updated_at timestamptz not null default now(),
  updated_by uuid not null,
  primary key (organization_id, team_id, player_id, kind, source_id),
  foreign key (team_id, organization_id)
    references public.platform_teams(id, organization_id) on delete restrict,
  check (not standalone or kind = 'observation'),
  check (kind <> 'focus' or focus_id is null)
);

create unique index idp_player_shared_items_one_visible_focus
  on public.idp_player_shared_items (organization_id, team_id, player_id)
  where kind = 'focus' and published;

alter table public.idp_player_shared_items enable row level security;
revoke all on public.idp_player_shared_items from public, anon, authenticated, service_role;
grant select, insert, update on public.idp_player_shared_items to service_role;

-- The existing bound player portal maps only the verified Courage tenant into
-- these legacy IDP scope keys. Callers cannot supply scope keys from a client.
create function app_private.idp_player_share_source(p_player_id text, p_kind text, p_source_id uuid)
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
    and focus.deleted_at is null and focus.focus_level = 'main'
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

create function app_private.idp_player_active_shared_focus(p_organization_id uuid, p_team_id uuid, p_player_id text)
returns uuid language sql stable security invoker
set search_path = '' as $$
  select item.source_id
  from public.idp_player_shared_items item
  where (item.organization_id, item.team_id, item.player_id) = (p_organization_id, p_team_id, p_player_id)
    and item.kind = 'focus' and item.published
    and exists (
      select 1 from app_private.idp_player_share_source(item.player_id, item.kind, item.source_id)
    );
$$;

create function public.manage_idp_player_sharing(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_player_id text,
  p_operation text, p_kind text, p_source_id uuid, p_source_version integer,
  p_revision integer, p_next_step text, p_standalone boolean
) returns jsonb language plpgsql security invoker
set search_path = '' as $$
declare
  source record;
  shared public.idp_player_shared_items%rowtype;
  active_focus uuid;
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
    active_focus := app_private.idp_player_active_shared_focus(p_organization_id, p_team_id, p_player_id);
    return jsonb_build_object('state', 'ready', 'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'kind', item.kind, 'id', item.source_id, 'sourceVersion', item.source_version,
        'publishedSourceVersion', item.source_version,
        'focusId', item.focus_id, 'title', item.title, 'description', item.description,
        'nextStep', item.next_step, 'dueOn', item.due_on, 'observedAt', item.observed_at,
        'published', item.published, 'revision', item.revision, 'standalone', item.standalone,
        'visible', coalesce(item.published and (item.kind = 'focus' or item.standalone
          or item.focus_id is null or item.focus_id = active_focus), false) and exists (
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
    -- Publishing sibling records and changing their active focus are one
    -- serialized workflow for this bound roster identity.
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
      perform 1 from public.idp_development_goals where id = p_source_id and player_id = p_player_id
        and organization_id = 'club-ncc' and team_id = 'team-ncc-first' for share;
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
      and app_private.idp_player_active_shared_focus(p_organization_id, p_team_id, p_player_id)
        is distinct from source.focus_id then
      return jsonb_build_object('state', 'focus-not-shared');
    end if;

    if p_kind = 'focus' then
      update public.idp_player_shared_items
      set published = false, revision = revision + 1, updated_at = now(), updated_by = p_actor_id
      where (organization_id, team_id, player_id) = (p_organization_id, p_team_id, p_player_id)
        and kind = 'focus' and published and source_id <> p_source_id;
    end if;

    insert into public.idp_player_shared_items as item (
      organization_id, team_id, player_id, kind, source_id, source_version, focus_id,
      standalone, title, description, next_step, due_on, observed_at, updated_by
    ) values (
      p_organization_id, p_team_id, p_player_id, p_kind, p_source_id, source.source_version, source.focus_id,
      standalone, source.title, source.description, bounded_next_step, source.due_on, source.observed_at, p_actor_id
    ) on conflict (organization_id, team_id, player_id, kind, source_id) do update set
      source_version = excluded.source_version, focus_id = excluded.focus_id, standalone = excluded.standalone,
      title = excluded.title, description = excluded.description, next_step = excluded.next_step,
      due_on = excluded.due_on, observed_at = excluded.observed_at, published = true, published_at = now(),
      revision = item.revision + 1, updated_at = now(), updated_by = excluded.updated_by
    returning * into shared;
  elsif p_operation = 'withdraw' then
    update public.idp_player_shared_items
    set published = false, revision = revision + 1, updated_at = now(), updated_by = p_actor_id
    where (organization_id, team_id, player_id, kind, source_id) =
      (p_organization_id, p_team_id, p_player_id, p_kind, p_source_id) and published
    returning * into shared;
    if not found then return jsonb_build_object('state', 'conflict'); end if;
  end if;

  active_focus := app_private.idp_player_active_shared_focus(p_organization_id, p_team_id, p_player_id);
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
      (p_kind = 'focus' or shared.standalone or shared.focus_id is null or shared.focus_id = active_focus), false)
  ));
end;
$$;

create function app_private.read_idp_player_sharing(p_organization_id uuid, p_team_id uuid, p_player_id text)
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
  ), active_focus as (
    select * from valid where kind = 'focus'
  ), visible_records as (
    select item.*
    from valid item
    where item.kind <> 'focus' and (item.standalone or item.focus_id is null
      or item.focus_id = (select source_id from active_focus))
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
    'focus', (select jsonb_build_object('id', source_id, 'title', title, 'description', description,
      'nextStep', next_step, 'publishedAt', published_at) from active_focus),
    'goals', coalesce((select jsonb_agg(jsonb_build_object('id', source_id, 'focusId', focus_id,
      'title', title, 'description', description, 'dueOn', due_on, 'publishedAt', published_at)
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

-- Keep the existing binding, legacy publication and GPS response intact.
create or replace function public.read_courage_player_profile_modules(p_user_id uuid, p_week date)
returns jsonb language sql stable security invoker
set search_path = '' as $$
  select jsonb_build_object(
    'playerId', account.player_id,
    'development', (
      select jsonb_build_object('focus', publication.focus, 'nextStep', publication.next_step,
        'feedback', publication.feedback, 'publishedAt', publication.updated_at)
      from public.idp_player_publications publication
      where (publication.organization_id, publication.team_id, publication.player_id) =
        (account.organization_id, account.team_id, account.player_id)
        and publication.published
    ),
    'developmentSharing', app_private.read_idp_player_sharing(account.organization_id, account.team_id, account.player_id),
    'gps', coalesce((
      select jsonb_agg(jsonb_build_object('playerId', account.player_id,
        'activityId', item -> 'activityId', 'metrics', jsonb_build_object(
          'distance', item #> '{metrics,distance}', 'hsr', item #> '{metrics,hsr}',
          'maxSpeed', item #> '{metrics,maxSpeed}')))
      from public.performance_gps_imports gps
      join public.performance_gps_week_snapshots snapshot
      using (organization_id, team_id, dataset_sha256)
      cross join lateral jsonb_array_elements(snapshot.observations) as observations(item)
      where gps.organization_id = account.organization_id and gps.team_id = account.team_id and gps.is_current
        and snapshot.week_start = p_week and item ->> 'playerId' = account.player_id
    ), '[]'::jsonb)
  )
  from public.performance_player_accounts account
  join public.platform_teams team on team.id = account.team_id and team.organization_id = account.organization_id
  join public.platform_organizations organization on organization.id = team.organization_id
  where account.user_id = p_user_id and account.revoked_at is null and account.demo_until is null
    and app_private.performance_eligible_account(p_user_id)
    and team.status = 'active' and team.deleted_at is null
    and organization.status = 'active' and organization.deleted_at is null
    and team.metadata ->> 'legacyTeamId' = 'team-north-carolina-courage'
    and organization.metadata ->> 'legacyOrganization' = 'football-science-live';
$$;

revoke all on function app_private.idp_player_share_source(text, text, uuid) from public, anon, authenticated;
revoke all on function app_private.idp_player_active_shared_focus(uuid, uuid, text) from public, anon, authenticated;
revoke all on function app_private.read_idp_player_sharing(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.manage_idp_player_sharing(uuid, uuid, uuid, text, text, text, uuid, integer, integer, text, boolean)
  from public, anon, authenticated;
revoke all on function public.read_courage_player_profile_modules(uuid, date) from public, anon, authenticated;
grant execute on function app_private.idp_player_share_source(text, text, uuid) to service_role;
grant execute on function app_private.idp_player_active_shared_focus(uuid, uuid, text) to service_role;
grant execute on function app_private.read_idp_player_sharing(uuid, uuid, text) to service_role;
grant execute on function public.manage_idp_player_sharing(uuid, uuid, uuid, text, text, text, uuid, integer, integer, text, boolean)
  to service_role;
grant execute on function public.read_courage_player_profile_modules(uuid, date) to service_role;
