-- Keep the first view of each published exercise revision.
begin;
set local lock_timeout = '5s';

create table app_private.player_idp_exercise_reads (
  organization_id uuid not null,
  team_id uuid not null,
  player_id text not null,
  source_id uuid not null,
  revision integer not null check (revision > 0),
  kind text not null default 'exercise' check (kind = 'exercise'),
  seen_at timestamptz not null default statement_timestamp(),
  primary key (organization_id, team_id, player_id, source_id, revision),
  foreign key (organization_id, team_id, player_id, kind, source_id)
    references public.idp_player_shared_items (organization_id, team_id, player_id, kind, source_id) on delete cascade
);

alter table app_private.player_idp_exercise_reads enable row level security;
revoke all on app_private.player_idp_exercise_reads from public, anon, authenticated, service_role;
grant select on app_private.player_idp_exercise_reads to service_role;
grant insert (organization_id, team_id, player_id, source_id, revision)
  on app_private.player_idp_exercise_reads to service_role;

create or replace view public.idp_player_shared_exercise_boards
with (security_invoker = true)
as
select source.id, account.user_id as viewer_user_id,
  case when item.focus_id = any(app_private.idp_player_visible_focus_ids(item.organization_id, item.team_id, item.player_id))
    then item.focus_id end as focus_id,
  source.organization_id, source.team_id, source.player_id, source.status, source.deleted_at,
  item.title, item.description as objective, item.exercise_board ->> 'coachingCue' as coaching_cue,
  item.exercise_board -> 'successCriteria' as success_criteria,
  item.exercise_board ->> 'pitchMode' as pitch_mode,
  item.exercise_board -> 'boardState' as board_state, item.published_at as updated_at,
  item.revision, receipt.seen_at as player_seen_at
from public.idp_player_shared_items item
join public.idp_development_interventions source on (source.id, source.player_id) = (item.source_id, item.player_id)
join public.performance_player_accounts account on (account.organization_id, account.team_id, account.player_id) =
  (item.organization_id, item.team_id, item.player_id)
join public.platform_teams team on (team.organization_id, team.id) = (item.organization_id, item.team_id)
join public.platform_organizations organization on organization.id = item.organization_id
left join app_private.player_idp_exercise_reads receipt
  on (receipt.organization_id, receipt.team_id, receipt.player_id, receipt.source_id, receipt.revision) =
    (item.organization_id, item.team_id, item.player_id, item.source_id, item.revision)
where item.kind = 'exercise' and item.published
  and source.organization_id = 'club-ncc' and source.team_id = 'team-ncc-first'
  and source.status = 'active' and source.deleted_at is null
  and account.revoked_at is null and account.demo_until is null
  and app_private.performance_eligible_account(account.user_id)
  and team.status = 'active' and team.deleted_at is null
  and organization.status = 'active' and organization.deleted_at is null
  and team.metadata ->> 'legacyTeamId' = 'team-north-carolina-courage'
  and organization.metadata ->> 'legacyOrganization' = 'football-science-live';

create function public.mark_player_idp_exercises_seen(p_user_id uuid, p_player_id text, p_seen jsonb)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  accepted boolean;
begin
  if p_user_id is null or coalesce((select auth.uid()), p_user_id) is distinct from p_user_id
    or p_player_id is null or char_length(p_player_id) not between 1 and 160 then
    return null;
  end if;

  if jsonb_typeof(p_seen) is distinct from 'array' then
    raise exception 'Invalid exercise receipt.' using errcode = '22023';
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
    raise exception 'Invalid exercise receipt.' using errcode = '22023';
  end if;

  -- The view is the exact set offered to this bound player by Pitch.
  with binding as materialized (
    select * from app_private.idp_player_goal_attempt_scope(p_user_id, p_player_id)
  ), visible as materialized (
    select board.id, board.revision
    from public.idp_player_shared_exercise_boards board
    where board.viewer_user_id = p_user_id and board.player_id = p_player_id
    order by board.updated_at desc, board.id desc limit 60
  ), saved as (
    insert into app_private.player_idp_exercise_reads (organization_id, team_id, player_id, source_id, revision)
    select binding.organization_id, binding.team_id, p_player_id, visible.id, visible.revision
    from binding cross join visible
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

create function public.read_staff_idp_exercise_statuses(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_player_id text, p_source_id uuid default null
) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  viewer_id uuid;
begin
  perform app_private.assert_staff_idp_receipt_scope(p_actor_id, p_organization_id, p_team_id, p_player_id);
  select account.user_id into viewer_id
  from public.performance_player_accounts account
  where (account.organization_id, account.team_id, account.player_id) = (p_organization_id, p_team_id, p_player_id)
    and account.revoked_at is null and account.demo_until is null
    and app_private.performance_eligible_account(account.user_id);
  if not found then return '[]'::jsonb; end if;

  return coalesce((
    with visible as materialized (
      select board.id, board.revision, board.player_seen_at
      from public.idp_player_shared_exercise_boards board
      where board.viewer_user_id = viewer_id and board.player_id = p_player_id
      order by board.updated_at desc, board.id desc limit 60
    )
    select jsonb_agg(jsonb_build_object('kind', 'exercise', 'id', item.source_id,
      'published', item.published, 'visible', visible.id is not null, 'revision', item.revision,
      'publishedSourceVersion', item.source_version)
      || case when visible.id is null then '{}'::jsonb
        else jsonb_build_object('playerSeenAt', visible.player_seen_at) end order by item.source_id)
    from public.idp_player_shared_items item
    left join visible on (visible.id, visible.revision) = (item.source_id, item.revision)
    where (item.organization_id, item.team_id, item.player_id, item.kind) =
      (p_organization_id, p_team_id, p_player_id, 'exercise')
      and (p_source_id is null or item.source_id = p_source_id)
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.mark_player_idp_exercises_seen(uuid, text, jsonb),
  public.read_staff_idp_exercise_statuses(uuid, uuid, uuid, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.mark_player_idp_exercises_seen(uuid, text, jsonb),
  public.read_staff_idp_exercise_statuses(uuid, uuid, uuid, text, uuid) to service_role;

commit;
