-- Exercise sharing stores exactly the drawing version reviewed by Staff.
begin;
set local lock_timeout = '5s';

alter table public.idp_player_shared_items
  drop constraint idp_player_shared_items_kind_check,
  add constraint idp_player_shared_items_kind_check check (kind in ('focus', 'goal', 'observation', 'exercise')),
  add column exercise_board jsonb,
  add constraint idp_player_shared_items_exercise_board_check check (
    case when kind = 'exercise'
      then exercise_board is not null and jsonb_typeof(exercise_board) = 'object'
      else exercise_board is null
    end
  );

create function public.manage_idp_player_exercise_sharing(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_player_id text,
  p_operation text, p_source_id uuid, p_source_version integer, p_revision integer
) returns jsonb language plpgsql security invoker
set search_path = '' as $$
declare
  source public.idp_development_interventions%rowtype;
  shared public.idp_player_shared_items%rowtype;
begin
  if p_actor_id is null or coalesce((select auth.uid()), p_actor_id) is distinct from p_actor_id
    or not app_private.leaderboard_actor_has_role(p_actor_id, p_organization_id, p_team_id,
      array['admin', 'club-admin', 'team-admin', 'coach']) then
    raise exception 'Active IDP publishing membership required.' using errcode = '42501';
  end if;

  if p_player_id is null or char_length(p_player_id) not between 1 and 160
    or p_source_id is null or p_operation is null or p_operation not in ('read', 'publish', 'withdraw')
    or (p_operation <> 'read' and (p_revision is null or p_revision < 0 or p_revision >= 2147483647))
    or (p_operation = 'publish' and (p_source_version is null or p_source_version < 1)) then
    raise exception 'Invalid IDP exercise sharing record.' using errcode = '22023';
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

  if p_operation <> 'read' then
    perform pg_advisory_xact_lock(hashtextextended(
      jsonb_build_array(p_organization_id, p_team_id, p_player_id, 'idp-player-sharing')::text, 0));
  end if;

  select * into shared from public.idp_player_shared_items
  where (organization_id, team_id, player_id, kind, source_id) =
    (p_organization_id, p_team_id, p_player_id, 'exercise', p_source_id);
  if p_operation <> 'read' and coalesce(shared.revision, 0) <> p_revision then
    return jsonb_build_object('state', 'conflict');
  end if;

  if p_operation = 'publish' then
    perform 1 from public.idp_development_interventions
    where id = p_source_id and player_id = p_player_id
      and organization_id = 'club-ncc' and team_id = 'team-ncc-first'
    for share;
  end if;
  select * into source from public.idp_development_interventions
  where id = p_source_id and player_id = p_player_id
    and organization_id = 'club-ncc' and team_id = 'team-ncc-first'
    and status = 'active' and deleted_at is null;
  if not found and (p_operation = 'publish' or shared.source_id is null) then
    return jsonb_build_object('state', 'not-found');
  end if;

  if p_operation = 'publish' then
    if source.row_version <> p_source_version then
      return jsonb_build_object('state', 'source-conflict');
    end if;

    insert into public.idp_player_shared_items as item (
      organization_id, team_id, player_id, kind, source_id, source_version, focus_id,
      title, description, exercise_board, updated_by
    ) values (
      p_organization_id, p_team_id, p_player_id, 'exercise', p_source_id, source.row_version, source.focus_id,
      btrim(source.title), coalesce(source.objective, ''),
      jsonb_build_object('pitchMode', source.pitch_mode, 'boardState', source.board_state,
        'coachingCue', source.coaching_cue, 'successCriteria', source.success_criteria),
      p_actor_id
    ) on conflict (organization_id, team_id, player_id, kind, source_id) do update set
      source_version = excluded.source_version, focus_id = excluded.focus_id,
      title = excluded.title, description = excluded.description, exercise_board = excluded.exercise_board,
      published = true, published_at = now(), revision = item.revision + 1, updated_at = now(),
      updated_by = excluded.updated_by
    returning * into shared;
  elsif p_operation = 'withdraw' then
    update public.idp_player_shared_items
    set published = false, revision = revision + 1, updated_at = now(), updated_by = p_actor_id
    where (organization_id, team_id, player_id, kind, source_id) =
      (p_organization_id, p_team_id, p_player_id, 'exercise', p_source_id) and published
    returning * into shared;
    if not found then return jsonb_build_object('state', 'conflict'); end if;
  end if;

  return jsonb_build_object('state', 'ready', 'item', jsonb_build_object(
    'kind', 'exercise', 'id', p_source_id,
    'sourceVersion', coalesce(source.row_version, shared.source_version),
    'publishedSourceVersion', shared.source_version,
    'focusId', case when source.id is not null then source.focus_id else shared.focus_id end,
    'title', coalesce(btrim(source.title), shared.title),
    'description', case when source.id is not null then coalesce(source.objective, '')
      else coalesce(shared.description, '') end,
    'published', coalesce(shared.published, false),
    'visible', coalesce(shared.published and source.id is not null, false),
    'revision', coalesce(shared.revision, 0)
  ));
end;
$$;

-- Player service reads the immutable board snapshot and a currently visible
-- link. A focus withdrawal removes the link, while the explicitly shared
-- exercise stays available in Pitch.
create view public.idp_player_shared_exercise_boards
with (security_invoker = true)
as
select source.id, account.user_id as viewer_user_id,
  case when item.focus_id = any(app_private.idp_player_visible_focus_ids(item.organization_id, item.team_id, item.player_id))
    then item.focus_id end as focus_id,
  source.organization_id, source.team_id, source.player_id, source.status, source.deleted_at,
  item.title, item.description as objective, item.exercise_board ->> 'coachingCue' as coaching_cue,
  item.exercise_board -> 'successCriteria' as success_criteria,
  item.exercise_board ->> 'pitchMode' as pitch_mode,
  item.exercise_board -> 'boardState' as board_state, item.published_at as updated_at
from public.idp_player_shared_items item
join public.idp_development_interventions source on (source.id, source.player_id) = (item.source_id, item.player_id)
join public.performance_player_accounts account on (account.organization_id, account.team_id, account.player_id) =
  (item.organization_id, item.team_id, item.player_id)
join public.platform_teams team on (team.organization_id, team.id) = (item.organization_id, item.team_id)
join public.platform_organizations organization on organization.id = item.organization_id
where item.kind = 'exercise' and item.published
  and source.organization_id = 'club-ncc' and source.team_id = 'team-ncc-first'
  and source.status = 'active' and source.deleted_at is null
  and account.revoked_at is null and account.demo_until is null
  and app_private.performance_eligible_account(account.user_id)
  and team.status = 'active' and team.deleted_at is null
  and organization.status = 'active' and organization.deleted_at is null
  and team.metadata ->> 'legacyTeamId' = 'team-north-carolina-courage'
  and organization.metadata ->> 'legacyOrganization' = 'football-science-live';

revoke all on function public.manage_idp_player_exercise_sharing(uuid, uuid, uuid, text, text, uuid, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.manage_idp_player_exercise_sharing(uuid, uuid, uuid, text, text, uuid, integer, integer)
  to service_role;
revoke all on public.idp_player_shared_exercise_boards from public, anon, authenticated, service_role;
grant select on public.idp_player_shared_exercise_boards to service_role;

commit;
