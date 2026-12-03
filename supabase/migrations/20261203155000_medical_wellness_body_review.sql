-- A review is distinct from the player's report and from an injury or availability record.
create unique index medical_review_tasks_wellness_day_key on public.medical_review_tasks
  (organization_id, team_id, (metadata ->> 'legacyPlayerId'), (metadata ->> 'reportDate'))
  where metadata ->> 'schema' = 'wellness-body-review-v1';

create function app_private.access_medical_wellness_body_review(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_player_id text, p_day date,
  p_action text, p_expected_revision integer, p_note text, p_follow_up_on date,
  p_set_medical_case boolean, p_medical_case_id uuid,
  p_set_medical_plan boolean, p_medical_plan_id uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  today date := (statement_timestamp() at time zone 'America/New_York')::date;
  review_schema constant text := 'wellness-body-review-v1';
  projection_key constant text := 'football-player-profiles-v1';
  normalized_player uuid;
  matched_players integer;
  task public.medical_review_tasks%rowtype;
  revision integer := 0;
  prior_status text;
  next_status text;
  next_note text;
  next_due date;
  note_changed boolean;
  next_case_id uuid;
  case_changed boolean;
  linked_case jsonb;
  case_options jsonb;
  next_plan_id uuid;
  plan_changed boolean;
  linked_plan jsonb;
  plan_options jsonb;
begin
  if p_actor_id is null or coalesce((select auth.uid()), p_actor_id) is distinct from p_actor_id then
    raise exception 'Active Medical team membership required.' using errcode = '42501';
  end if;

  -- Recheck the normalized team's own Medical scope and lock the verified bridge.
  perform 1
  from public.platform_teams team
  join public.platform_organizations organization on organization.id = team.organization_id
  join public.platform_memberships membership on (membership.organization_id, membership.user_id) = (team.organization_id, p_actor_id)
  join public.platform_tenant_links link on (link.organization_id, link.team_id, link.module_record_id)
    = (team.organization_id, team.id, team.id)
  join public.squad_teams squad_team on (squad_team.organization_id, squad_team.id) = (team.organization_id, team.id)
  join public.squad_organizations squad_organization on squad_organization.id = squad_team.organization_id
  join public.squad_staff_memberships staff on (staff.organization_id, staff.team_id) = (squad_team.organization_id, squad_team.id)
  where (team.organization_id, team.id) = (p_organization_id, p_team_id)
    and team.status = 'active' and team.deleted_at is null
    and organization.status = 'active' and organization.deleted_at is null
    and membership.role = 'medical' and membership.status = 'active' and membership.deleted_at is null
    and (membership.scope = 'organization' or (membership.scope = 'club' and membership.club_id = team.club_id)
      or (membership.scope = 'team' and membership.team_id = team.id))
    and team.metadata ->> 'legacyTeamId' = 'team-north-carolina-courage'
    and organization.metadata ->> 'legacyOrganization' = 'football-science-live'
    and link.module_id = 'player-profiles' and link.module_table = 'squad_teams'
    and link.scope = 'team' and link.status = 'active'
    and squad_team.status = 'active' and squad_organization.status = 'active'
    and staff.user_id = p_actor_id and staff.role = 'medical' and staff.scope = 'team' and staff.status = 'active'
  for share of team, organization, membership, link, squad_team, squad_organization, staff;
  if not found then
    raise exception 'Active Medical team membership required.' using errcode = '42501';
  end if;

  if p_player_id is null or char_length(p_player_id) not between 1 and 193 or p_player_id <> btrim(p_player_id)
    or p_player_id ~ '[[:cntrl:]]' or p_day is null or not isfinite(p_day) or p_day < today - 29 or p_day > today
    or p_set_medical_case is null or (not p_set_medical_case and p_medical_case_id is not null)
    or p_set_medical_plan is null or (not p_set_medical_plan and p_medical_plan_id is not null)
    or (p_action is null and (p_set_medical_case or p_set_medical_plan or num_nonnulls(p_expected_revision, p_note, p_follow_up_on) <> 0))
    or (p_action is not null and (p_action not in ('acknowledge', 'review', 'follow-up')
      or p_expected_revision is null or p_expected_revision not between 0 and 2147483646))
    or (p_action is distinct from 'follow-up' and p_follow_up_on is not null)
    or (p_action = 'follow-up' and (p_follow_up_on is null or not isfinite(p_follow_up_on) or p_follow_up_on < today))
    or (p_note is not null and (char_length(p_note) > 1200
      or translate(p_note, chr(9) || chr(10) || chr(13), '') ~ '[[:cntrl:]]')) then
    return jsonb_build_object('state', 'invalid');
  end if;

  select count(*), (array_agg(player.id order by player.id))[1]
  into matched_players, normalized_player
  from public.squad_players player
  where player.organization_id = p_organization_id and player.status <> 'archived'
    and player.metadata ? 'legacyId' and player.metadata ->> 'legacyId' = p_player_id;
  if matched_players <> 1 then return jsonb_build_object('state', 'unavailable'); end if;

  perform 1
  from public.squad_players player
  join public.squad_roster_memberships roster on (roster.organization_id, roster.player_id) = (player.organization_id, player.id)
  join public.squad_seasons season on (season.organization_id, season.team_id, season.id)
    = (roster.organization_id, roster.team_id, roster.season_id)
  where (player.organization_id, player.id, roster.team_id) = (p_organization_id, normalized_player, p_team_id)
    and player.status = 'active' and player.metadata ->> 'legacyId' = p_player_id and player.metadata ->> 'projectionSource' = projection_key
    and roster.status = 'active' and roster.deleted_at is null and roster.left_on is null
    and roster.metadata ->> 'legacyId' = p_player_id and roster.metadata ->> 'projectionSource' = projection_key
    and season.status = 'active'
  for share of player, roster, season;
  if not found then return jsonb_build_object('state', 'unavailable'); end if;

  if p_action is not null then
    -- Serialize Medical actions on the same immutable report without updating it.
    perform 1 from public.performance_player_daily_wellness wellness
    where (wellness.organization_id, wellness.team_id, wellness.player_id, wellness.day)
      = (p_organization_id, p_team_id, p_player_id, p_day)
      and wellness.body_report is not null
    for update;
  else
    perform 1 from public.performance_player_daily_wellness wellness
    where (wellness.organization_id, wellness.team_id, wellness.player_id, wellness.day)
      = (p_organization_id, p_team_id, p_player_id, p_day)
      and wellness.body_report is not null;
  end if;
  if not found then return jsonb_build_object('state', 'unavailable'); end if;

  select review.* into task
  from public.medical_review_tasks review
  where (review.organization_id, review.team_id) = (p_organization_id, p_team_id)
    and review.metadata ->> 'schema' = 'wellness-body-review-v1'
    and review.metadata ->> 'legacyPlayerId' = p_player_id
    and review.metadata ->> 'reportDate' = p_day::text;
  if task.id is not null then
    if task.player_id is distinct from normalized_player then return jsonb_build_object('state', 'unavailable'); end if;
    revision := (task.metadata ->> 'revision')::integer;
    prior_status := task.metadata ->> 'reviewStatus';
  end if;

  if p_action is not null then
    if revision <> p_expected_revision or (p_action = 'acknowledge' and prior_status in ('reviewed', 'follow-up')) then
      return jsonb_build_object('state', 'conflict');
    end if;
    next_status := case p_action when 'acknowledge' then 'acknowledged' when 'review' then 'reviewed' else 'follow-up' end;
    next_note := case when p_note is null then task.internal_note else nullif(btrim(p_note), '') end;
    next_due := coalesce(p_follow_up_on, today);
    next_case_id := case when p_set_medical_case then p_medical_case_id else task.medical_case_id end;
    if next_case_id is not null then
      perform 1 from public.medical_cases selected_case
      where (selected_case.organization_id, selected_case.team_id, selected_case.player_id, selected_case.id)
        = (p_organization_id, p_team_id, normalized_player, next_case_id)
        and (not p_set_medical_case or selected_case.status in ('open', 'monitoring'))
      for share;
      if not found then return jsonb_build_object('state', 'case-unavailable'); end if;
    end if;
    case_changed := next_case_id is distinct from task.medical_case_id;
    next_plan_id := case when p_set_medical_plan then p_medical_plan_id else task.availability_plan_id end;
    if next_plan_id is not null then
      perform 1 from public.medical_availability_plans selected_plan
      where (selected_plan.organization_id, selected_plan.team_id, selected_plan.player_id, selected_plan.id)
        = (p_organization_id, p_team_id, normalized_player, next_plan_id)
        and (not p_set_medical_plan or selected_plan.archived_at is null)
      for share;
      if not found then return jsonb_build_object('state', 'plan-unavailable'); end if;
    end if;
    plan_changed := next_plan_id is distinct from task.availability_plan_id;

    if prior_status is distinct from next_status or next_note is distinct from task.internal_note or case_changed or plan_changed
      or (p_action = 'follow-up' and task.due_on is distinct from next_due) then
      note_changed := next_note is distinct from task.internal_note;
      revision := revision + 1;
      if task.id is null then
        insert into public.medical_review_tasks (
          organization_id, team_id, player_id, medical_case_id, availability_plan_id, due_on, status, assigned_to,
          completed_by, completed_at, internal_note, metadata
        ) values (
          p_organization_id, p_team_id, normalized_player, next_case_id, next_plan_id, next_due,
          case when p_action = 'review' then 'completed' else 'open' end,
          case when p_action = 'follow-up' then p_actor_id end, case when p_action = 'review' then p_actor_id end,
          case when p_action = 'review' then statement_timestamp() end, next_note,
          jsonb_build_object('schema', review_schema, 'legacyPlayerId', p_player_id,
            'reportDate', p_day::text, 'reviewStatus', next_status, 'revision', revision)
        ) returning * into task;
      else
        update public.medical_review_tasks review set
          medical_case_id = next_case_id,
          availability_plan_id = next_plan_id,
          due_on = next_due, status = case when p_action = 'review' then 'completed' else 'open' end,
          assigned_to = case when p_action = 'follow-up' then p_actor_id end,
          completed_by = case when p_action = 'review' then p_actor_id end,
          completed_at = case when p_action = 'review' then statement_timestamp() end, internal_note = next_note,
          metadata = review.metadata || jsonb_build_object('reviewStatus', next_status, 'revision', revision)
        where review.id = task.id returning * into task;
      end if;

      insert into public.medical_audit_events (organization_id, team_id, player_id, medical_case_id, action, actor_id, details)
      values (p_organization_id, p_team_id, normalized_player, next_case_id, 'wellness.body-review.' || next_status, p_actor_id,
        jsonb_build_object('reviewTaskId', task.id, 'reportDate', p_day, 'previousStatus', prior_status,
          'status', next_status, 'revision', revision, 'noteChanged', note_changed, 'caseLinkChanged', case_changed,
          'planLinkChanged', plan_changed, 'medicalPlanId', next_plan_id));
      prior_status := next_status;
    end if;
  end if;

  if task.medical_case_id is not null then
    select jsonb_build_object('id', linked.id, 'caseType', linked.case_type, 'openedOn', linked.opened_on) into linked_case
    from public.medical_cases linked
    where (linked.organization_id, linked.team_id, linked.player_id, linked.id)
      = (p_organization_id, p_team_id, normalized_player, task.medical_case_id)
      and linked.status in ('open', 'monitoring');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', candidate.id, 'caseType', candidate.case_type,
    'openedOn', candidate.opened_on) order by candidate.opened_on desc, candidate.id), '[]'::jsonb) into case_options
  from (
    select existing_case.id, existing_case.case_type, existing_case.opened_on
    from public.medical_cases existing_case
    where (existing_case.organization_id, existing_case.team_id, existing_case.player_id)
      = (p_organization_id, p_team_id, normalized_player)
      and existing_case.status in ('open', 'monitoring')
    order by existing_case.opened_on desc, existing_case.id limit 20
  ) candidate;
  if task.availability_plan_id is not null then
    select jsonb_build_object('id', linked.id, 'startsOn', linked.starts_on, 'endsOn', linked.ends_on) into linked_plan
    from public.medical_availability_plans linked
    where (linked.organization_id, linked.team_id, linked.player_id, linked.id)
      = (p_organization_id, p_team_id, normalized_player, task.availability_plan_id)
      and linked.archived_at is null;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', candidate.id, 'startsOn', candidate.starts_on,
    'endsOn', candidate.ends_on) order by candidate.starts_on desc, candidate.id), '[]'::jsonb) into plan_options
  from (
    select existing_plan.id, existing_plan.starts_on, existing_plan.ends_on
    from public.medical_availability_plans existing_plan
    where (existing_plan.organization_id, existing_plan.team_id, existing_plan.player_id)
      = (p_organization_id, p_team_id, normalized_player)
      and existing_plan.archived_at is null
    order by existing_plan.starts_on desc, existing_plan.id limit 20
  ) candidate;
  return jsonb_build_object('state', 'ready', 'caseOptions', case_options, 'planOptions', plan_options,
    'review', case when task.id is not null then
    jsonb_strip_nulls(jsonb_build_object('status', prior_status, 'revision', revision, 'updatedAt', task.updated_at,
      'note', task.internal_note, 'followUpOn', case when prior_status = 'follow-up' then task.due_on end,
      'medicalCase', linked_case, 'medicalPlan', linked_plan))
    end);
end;
$$;

create function public.access_medical_wellness_body_review(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_player_id text, p_day date,
  p_action text default null, p_expected_revision integer default null, p_note text default null,
  p_follow_up_on date default null, p_set_medical_case boolean default false, p_medical_case_id uuid default null,
  p_set_medical_plan boolean default false, p_medical_plan_id uuid default null
) returns jsonb language sql security invoker set search_path = '' as $$
  select app_private.access_medical_wellness_body_review(p_actor_id, p_organization_id, p_team_id, p_player_id,
    p_day, p_action, p_expected_revision, p_note, p_follow_up_on, p_set_medical_case, p_medical_case_id,
    p_set_medical_plan, p_medical_plan_id);
$$;

revoke all on function app_private.access_medical_wellness_body_review(uuid, uuid, uuid, text, date, text, integer, text, date, boolean, uuid, boolean, uuid),
  public.access_medical_wellness_body_review(uuid, uuid, uuid, text, date, text, integer, text, date, boolean, uuid, boolean, uuid)
  from public, anon, authenticated, service_role;
grant execute on function app_private.access_medical_wellness_body_review(uuid, uuid, uuid, text, date, text, integer, text, date, boolean, uuid, boolean, uuid),
  public.access_medical_wellness_body_review(uuid, uuid, uuid, text, date, text, integer, text, date, boolean, uuid, boolean, uuid)
  to service_role;
