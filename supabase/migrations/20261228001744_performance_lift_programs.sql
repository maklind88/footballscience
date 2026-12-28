-- Staff-only, immutable prescriptions. Program copies have no recipient, day or player progress.
create table public.performance_lift_programs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  team_id uuid not null,
  title text not null check (char_length(btrim(title)) between 1 and 100),
  exercises jsonb not null check (jsonb_typeof(exercises)='array' and jsonb_array_length(exercises) between 1 and 24),
  saved_by uuid not null,
  saved_at timestamptz not null default statement_timestamp(),
  foreign key (team_id,organization_id) references public.platform_teams(id,organization_id) on delete restrict,
  check (not jsonb_path_exists(exercises, '$[*].media.teamId ? (@ != $team)', jsonb_build_object('team', team_id)))
);
create unique index performance_lift_program_title on public.performance_lift_programs(organization_id,team_id,lower(title));
alter table public.performance_lift_programs enable row level security;
revoke all on public.performance_lift_programs from public, anon, authenticated, service_role;

create function app_private.performance_lift_library(p_actor uuid, p_team uuid, p_request jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  org uuid;
  operation text := p_request->>'action';
  output jsonb;
  program public.performance_lift_programs%rowtype;
begin
  -- Same team and current staff membership as performance_lift_access, with no player mode.
  select t.organization_id into org
  from public.platform_teams t join public.platform_organizations o on o.id=t.organization_id
  where t.id=p_team and t.status='active' and t.deleted_at is null and o.status='active' and o.deleted_at is null
    and t.metadata->>'legacyTeamId'='team-north-carolina-courage'
    and o.metadata->>'legacyOrganization'='football-science-live'
    and app_private.leaderboard_actor_has_role(p_actor,o.id,t.id,array['admin','club-admin','team-admin','performance'])
  for share of t,o;
  if org is null or p_actor is null then raise insufficient_privilege; end if;
  if jsonb_typeof(p_request) is distinct from 'object' then raise invalid_parameter_value; end if;

  if operation='list' and p_request - 'action' = '{}'::jsonb then
    select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'title',p.title,'names',jsonb_path_query_array(p.exercises,'$[*].name'))
      order by p.saved_at desc,p.id), '[]'::jsonb) into output
    from public.performance_lift_programs p where p.organization_id=org and p.team_id=p_team;
    return jsonb_build_object('programs',output);
  elsif operation='read' and p_request - array['action','id'] = '{}'::jsonb and p_request->>'id' is not null then
    select * into program from public.performance_lift_programs p
    where p.organization_id=org and p.team_id=p_team and p.id=(p_request->>'id')::uuid;
    if not found then return '{"missing":true}'::jsonb; end if;
  elsif operation='save' and p_request - array['action','title','exercises'] = '{}'::jsonb
    and jsonb_typeof(p_request->'title')='string' and length(btrim(p_request->>'title')) between 1 and 100 then
    insert into public.performance_lift_programs (organization_id,team_id,title,exercises,saved_by)
    values (org,p_team,btrim(p_request->>'title'),app_private.performance_lift_exercises(p_request->'exercises'),p_actor)
    on conflict do nothing returning * into program;
    if not found then return '{"conflict":true}'::jsonb; end if;
  else
    raise invalid_parameter_value;
  end if;
  return jsonb_build_object('id',program.id,'title',program.title,'exercises',program.exercises);
end;
$$;

create function public.performance_lift_library(p_actor uuid, p_team uuid, p_request jsonb)
returns jsonb language sql security invoker set search_path = '' as $$
  select app_private.performance_lift_library(p_actor,p_team,p_request);
$$;
revoke all on function public.performance_lift_library(uuid,uuid,jsonb),
  app_private.performance_lift_library(uuid,uuid,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.performance_lift_library(uuid,uuid,jsonb),
  app_private.performance_lift_library(uuid,uuid,jsonb) to service_role;
