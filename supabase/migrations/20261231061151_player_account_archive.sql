-- The player's archive is a read-only projection, never a copy of Staff history.
-- Only the private function can see the protected rehab rows. Recheck the
-- recipient and original account link before selecting dated exercise facts.
begin;
set local lock_timeout = '5s';

create function app_private.player_archived_rehab(p_user_id uuid, p_player_id text)
returns table (archived_at timestamptz, day date, plan_key text, names text, completed integer, planned integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  -- Some environments have IDP without the optional dated Medical schedule.
  if to_regclass('public.medical_rehab_days') is null then return; end if;
  return query
  with linked as materialized (
    select r.plan_id, r.day, r.exercises, r.updated_at, r.linked_at
    from app_private.idp_player_goal_attempt_scope(p_user_id, p_player_id) b
    join public.performance_player_accounts a using (organization_id, team_id)
    join public.medical_rehab_days r using (organization_id, team_id, player_id)
    where a.user_id=p_user_id and a.player_id=p_player_id and a.revoked_at is null and a.demo_until is null
      and r.recipient=p_user_id and r.linked_at=a.linked_at and not r.rest
      and r.day <= (statement_timestamp() at time zone 'America/New_York')::date
      and jsonb_array_length(r.exercises)>0
  ), clinical as materialized (
    select case when pg_input_is_valid(s.value,'jsonb') then s.value::jsonb->'injuryPlans' end as plans
    from public.platform_app_state_records s
    where s.organization_id='global' and s.state_key='football-medical-team-v1' and not s.removed
      and exists (select 1 from linked)
  ), plans as (
    select plan->>'id' as id, count(*) over (partition by plan->>'id') as occurrences, plan->>'startDate' as starts, plan->>'endDate' as ends,
      case when nullif(plan->>'deletedAt','') is null and pg_input_is_valid(plan->>'archivedAt','timestamptz')
         and plan->>'archivedAt' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z$'
        then (plan->>'archivedAt')::timestamptz end as closed
    from clinical c
    cross join lateral jsonb_array_elements(case when jsonb_typeof(c.plans)='array' then c.plans else '[]'::jsonb end) plan
    where plan->>'playerId'=p_player_id
  )
  select p.closed, r.day, r.plan_id, facts.names, facts.done, facts.total
  from linked r join plans p on p.id=r.plan_id and r.day::text between p.starts and p.ends
  cross join lateral (
    select string_agg(left(x->>'name',90), E'\n' order by ord) as names,
      count(*) filter(where x#>>'{response,state}'='done')::integer as done, count(*)::integer as total,
      bool_or(x#>>'{response,reviewedAt}' is not null) as reviewed
    from jsonb_array_elements(r.exercises) with ordinality as entries(x,ord)
    where jsonb_typeof(x->'name')='string' and nullif(btrim(x->>'name'),'') is not null
  ) facts
  where p.occurrences=1 and p.closed between r.linked_at and statement_timestamp()
    and (p.closed>=r.updated_at or facts.reviewed)
    and r.day <= (p.closed at time zone 'America/New_York')::date and facts.total>0;
end;
$$;
revoke all on function app_private.player_archived_rehab(uuid,text) from public,anon,authenticated;
grant execute on function app_private.player_archived_rehab(uuid,text) to service_role;

create function public.read_player_archive(p_user_id uuid, p_player_id text, p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with binding as materialized (
    select b.organization_id, b.team_id, a.player_id, a.linked_at
    from app_private.idp_player_goal_attempt_scope(p_user_id,p_player_id) b
    join public.performance_player_accounts a using (organization_id,team_id)
    where a.user_id=p_user_id and a.player_id=p_player_id and a.revoked_at is null and a.demo_until is null
      and p_offset between 0 and 1000000
  ), shared as materialized (
    select s.kind, s.source_id, s.focus_id, s.title, s.description, s.next_step, s.published_at, b.linked_at,
      s.focus_is_leadership or s.goal_is_leadership as leadership
    from binding b join public.idp_player_shared_items s using (organization_id,team_id,player_id)
    where s.published and s.published_at>=b.linked_at and s.kind in ('focus','goal','exercise')
  ), sources as (
    select s.*, f.status, f.profile_id, f.deleted_at, f.updated_at, f.metadata->'idpLifecycleV1' as history
    from shared s join public.idp_focuses f on f.id=s.source_id and s.kind='focus'
    where (f.organization_id,f.team_id,f.player_id)=('club-ncc','team-ncc-first',p_player_id)
    union all
    select s.*, g.status, g.profile_id, g.deleted_at, g.updated_at, g.metadata->'idpLifecycleV1'
    from shared s join public.idp_development_goals g on g.id=s.source_id and s.kind='goal'
    where (g.organization_id,g.team_id,g.player_id)=('club-ncc','team-ncc-first',p_player_id)
    union all
    select s.*, d.status, d.profile_id, d.deleted_at, d.updated_at, d.metadata->'idpLifecycleV1'
    from shared s join public.idp_development_interventions d on d.id=s.source_id and s.kind='exercise'
    where (d.organization_id,d.team_id,d.player_id)=('club-ncc','team-ncc-first',p_player_id)
  ), eligible as materialized (
    select s.*, case when s.status in ('archived','Archived') and (
      (jsonb_typeof(s.history)='array' and s.history->-1->>'event'='archived')
      or ((s.history is null or s.history='[]'::jsonb) and (
        s.deleted_at is null or exists (
          select 1 from public.idp_audit_events a
          where (a.organization_id,a.team_id,a.player_id,a.entity_id)=('club-ncc','team-ncc-first',p_player_id,s.source_id)
            and a.action=case s.kind when 'focus' then 'focus.archived' when 'goal' then 'development_goal.archived'
              else 'development_intervention.archived' end
        ) and not exists (
          select 1 from public.idp_audit_events a
          where (a.organization_id,a.team_id,a.player_id,a.entity_id)=('club-ncc','team-ncc-first',p_player_id,s.source_id)
            and a.action in ('focus.deleted','development_goal.deleted','development_intervention.deleted')
        )
      ))
    ) then coalesce(s.deleted_at,s.updated_at) end as closed
    from sources s join public.idp_profiles p on p.id=s.profile_id
    where (p.organization_id,p.team_id,p.player_id)=('club-ncc','team-ncc-first',p_player_id)
      and p.deleted_at is null and p.status<>'archived'
  ), archived as (
    -- A goal follows the visibility of its shared focus. A drill is shared independently.
    select i.*, i.leadership or coalesce(f.leadership,false) as is_lead,
      coalesce(i.closed,f.closed) as archived_at
    from eligible i left join eligible f on i.kind='goal' and f.kind='focus'
      and i.focus_id=f.source_id and f.profile_id=i.profile_id
    where (i.closed is not null or (i.kind='goal' and f.closed is not null and i.deleted_at is null
      and i.status in ('active','at_risk','paused','achieved')))
      and (i.kind<>'goal' or i.focus_id is null or f.closed is not null or
        (f.deleted_at is null and f.status in ('Active','Needs Evidence','Ready For Review','Reviewed')))
      and i.published_at<=coalesce(i.closed,f.closed)
  ), combined as (
    select a.archived_at, a.source_id::text as sort_key, a.kind, jsonb_strip_nulls(jsonb_build_object(
        'module',case when a.is_lead then 'leadership' else 'idp' end,'kind',a.kind,
        'title',a.title,'description',nullif(a.description,''),'nextStep',nullif(a.next_step,''),
        'attempts',case when a.kind='goal' then (
          select sum(c.value)::bigint from public.idp_goal_checkins c
          where (c.organization_id,c.team_id,c.player_id,c.goal_id)=('club-ncc','team-ncc-first',p_player_id,a.source_id)
            and c.created_at>=a.linked_at and c.entry_source='player_attempts' and c.created_by=p_user_id::text and c.deleted_at is null
        ) end
      )) as detail
    from archived a
    union all
    select r.archived_at,r.day::text||r.plan_key,'rehab', jsonb_build_object('module','rtp','kind','rehab',
      'day',r.day,'description',r.names,'completed',r.completed,'planned',r.planned)
    from app_private.player_archived_rehab(p_user_id,p_player_id) r
  ), page as (
    select * from combined order by archived_at desc,kind,sort_key
    limit 41 offset greatest(0,least(1000000,p_offset))
  )
  select (select coalesce(jsonb_agg(detail || jsonb_build_object(
    'archivedOn',(archived_at at time zone 'America/New_York')::date
  ) order by archived_at desc,kind,sort_key),'[]'::jsonb) from page)
  from binding;
$$;
revoke all on function public.read_player_archive(uuid,text,integer) from public,anon,authenticated;
grant execute on function public.read_player_archive(uuid,text,integer) to service_role;
commit;
