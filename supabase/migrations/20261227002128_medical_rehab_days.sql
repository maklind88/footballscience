-- Dated prescriptions are distinct from clinical templates and team recommendations.
create table public.medical_rehab_days (
  organization_id uuid not null,
  team_id uuid not null,
  player_id text not null,
  plan_id text not null,
  day date not null,
  revision integer not null check (revision > 0),
  recipient uuid,
  linked_at timestamptz,
  exercises jsonb not null check (jsonb_typeof(exercises) = 'array' and jsonb_array_length(exercises) <= 32),
  rest boolean not null default false,
  drawing jsonb,
  updated_at timestamptz not null default statement_timestamp(),
  updated_by uuid not null,
  primary key (organization_id,team_id,player_id,plan_id,day),
  check (not rest or exercises = '[]'::jsonb),
  check ((recipient is null) = (linked_at is null))
);
alter table public.medical_rehab_days enable row level security;
revoke all on public.medical_rehab_days from public, anon, authenticated, service_role;
create index medical_rehab_team_day on public.medical_rehab_days(organization_id,team_id,day);

-- The server derives the actor and supplies changes built from the saved rows.
-- Reject the entire batch on any stale day, prescription window or account link.
create function app_private.medical_rehab_access(
  p_actor uuid, p_team uuid, p_player text, p_plan text, p_first date, p_last date,
  p_mode text, p_changes jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  tenant record;
  binding record;
  today date := (statement_timestamp() at time zone 'America/New_York')::date;
  plans jsonb;
  entry jsonb;
  changed_day date;
  previous public.medical_rehab_days%rowtype;
  result jsonb;
  self boolean := p_mode = 'player';
begin
  if p_mode is null or p_mode not in ('player','staff','review') or p_actor is null
     or p_first is null or p_last is null or p_last < p_first or p_last - p_first > 100
     or (self and (p_player is null or p_team is not null))
     or (not self and p_team is null) then raise insufficient_privilege; end if;

  select t.id, t.organization_id into strict tenant
  from public.platform_teams t join public.platform_organizations o on o.id=t.organization_id
  where t.status='active' and t.deleted_at is null and o.status='active' and o.deleted_at is null
    and t.metadata->>'legacyTeamId'='team-north-carolina-courage'
    and o.metadata->>'legacyOrganization'='football-science-live'
    and (self or (t.id=p_team and app_private.leaderboard_actor_has_role(p_actor,o.id,t.id,
      case when p_mode='review' then array['medical'] else array['admin','club-admin','team-admin','medical'] end)))
  for share of t,o;

  select a.user_id, a.linked_at into binding from public.performance_player_accounts a
  where a.team_id=tenant.id and a.organization_id=tenant.organization_id and a.player_id=p_player
    and a.revoked_at is null and a.demo_until is null and app_private.performance_eligible_account(a.user_id)
  for share;
  if self and binding.user_id is distinct from p_actor then raise insufficient_privilege; end if;

  select value::jsonb->'injuryPlans' into plans from public.platform_app_state_records
  where organization_id='global' and state_key='football-medical-team-v1' and not removed for share;
  if plans is null or jsonb_typeof(plans)<>'array' then raise exception 'Clinical source unavailable'; end if;

  if p_changes is not null then
    if p_player is null or p_plan is null or jsonb_typeof(p_changes)<>'array'
      or jsonb_array_length(p_changes) not between 1 and 92 then raise insufficient_privilege; end if;
    for entry in select value from jsonb_array_elements(p_changes) order by value->>'day' loop
      changed_day := (entry->>'day')::date;
      if changed_day not between p_first and p_last or (self and changed_day<>today)
        or (p_mode='staff' and changed_day<today)
        or (p_mode<>'review' and not exists (
          select 1 from jsonb_array_elements(plans) plan
          where plan->>'id'=p_plan and plan->>'playerId'=p_player
            and nullif(plan->>'archivedAt','') is null and nullif(plan->>'deletedAt','') is null
            and changed_day::text between plan->>'startDate' and plan->>'endDate'
        )) then raise exception 'Plan no longer current' using errcode='40001'; end if;
      select * into previous from public.medical_rehab_days r
      where (r.organization_id,r.team_id,r.player_id,r.plan_id,r.day)=
        (tenant.organization_id,tenant.id,p_player,p_plan,changed_day) for update;
      if coalesce(previous.revision,0) is distinct from (entry->>'revision')::integer
        or ((self or p_mode='review') and previous.revision is null)
        or (self and (previous.recipient,previous.linked_at) is distinct from (p_actor,binding.linked_at))
        or (previous.recipient is not null and p_mode='staff' and
          (previous.recipient,previous.linked_at) is distinct from (binding.user_id,binding.linked_at))
        then raise exception 'Schedule changed' using errcode='40001'; end if;
      if previous.revision is null then
        insert into public.medical_rehab_days
          (organization_id,team_id,player_id,plan_id,day,revision,recipient,linked_at,exercises,rest,drawing,updated_by)
        values (tenant.organization_id,tenant.id,p_player,p_plan,changed_day,1,binding.user_id,binding.linked_at,
          entry->'exercises',(entry->>'rest')::boolean,nullif(entry->'drawing','null'::jsonb),p_actor);
      else
        update public.medical_rehab_days r set revision=previous.revision+1,
          recipient=case when p_mode='staff' then binding.user_id else previous.recipient end,
          linked_at=case when p_mode='staff' then binding.linked_at else previous.linked_at end,
          exercises=entry->'exercises',rest=(entry->>'rest')::boolean,
          drawing=case when entry ? 'drawing' then nullif(entry->'drawing','null'::jsonb) else previous.drawing end,
          updated_by=p_actor,updated_at=statement_timestamp()
        where (r.organization_id,r.team_id,r.player_id,r.plan_id,r.day)=
          (tenant.organization_id,tenant.id,p_player,p_plan,changed_day);
      end if;
    end loop;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'day',r.day,'playerId',r.player_id,'planId',r.plan_id,'revision',r.revision,
    'rest',r.rest,'exercises',r.exercises,'linked',r.recipient is not null,
    'drawing',case when not self and p_plan is not null and p_last-p_first<=6 then r.drawing end
  ) order by r.day,r.plan_id),'[]'::jsonb) into result
  from public.medical_rehab_days r
  where r.organization_id=tenant.organization_id and r.team_id=tenant.id
    and (p_player is null or r.player_id=p_player) and (p_plan is null or r.plan_id=p_plan)
    and r.day between p_first and p_last
    and (not self or (r.recipient=p_actor and r.linked_at=binding.linked_at and exists (
      select 1 from jsonb_array_elements(plans) plan where plan->>'id'=r.plan_id and plan->>'playerId'=r.player_id
        and nullif(plan->>'archivedAt','') is null and nullif(plan->>'deletedAt','') is null
        and r.day::text between plan->>'startDate' and plan->>'endDate'
    )));
  return jsonb_build_object('today',today,'days',result,'connected',binding.user_id is not null);
exception
  when unique_violation or serialization_failure then return jsonb_build_object('conflict',true);
  when no_data_found or too_many_rows then raise insufficient_privilege;
end;
$$;

create function public.medical_rehab_access(
  p_actor uuid, p_team uuid, p_player text, p_plan text, p_first date, p_last date,
  p_mode text, p_changes jsonb
) returns jsonb language sql security invoker set search_path = '' as $$
  select app_private.medical_rehab_access(p_actor,p_team,p_player,p_plan,p_first,p_last,p_mode,p_changes);
$$;
revoke all on function public.medical_rehab_access(uuid,uuid,text,text,date,date,text,jsonb),
  app_private.medical_rehab_access(uuid,uuid,text,text,date,date,text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.medical_rehab_access(uuid,uuid,text,text,date,date,text,jsonb),
  app_private.medical_rehab_access(uuid,uuid,text,text,date,date,text,jsonb) to service_role;
