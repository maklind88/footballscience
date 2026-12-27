-- Private, append-only assignments. Blank activity denotes the squad defaults.
-- A session has its own revision series and never inherits later changes.
create table app_private.performance_gps_device_assignments (
  organization_id uuid not null,
  team_id uuid not null,
  provider text not null check (provider = 'statsports'),
  activity_id text not null check (length(activity_id) <= 193),
  session_date date,
  revision integer not null check (revision > 0),
  actor_id uuid not null,
  recorded_at timestamptz not null default now(),
  source text not null check (source in ('manual','csv')),
  raw_csv text,
  assignments jsonb not null check (jsonb_typeof(assignments) = 'array' and jsonb_array_length(assignments) <= 500),
  primary key (organization_id, team_id, provider, activity_id, revision),
  foreign key (team_id,organization_id) references public.platform_teams(id,organization_id) on delete restrict,
  check ((activity_id = '') = (session_date is null)),
  check ((source = 'csv') = (raw_csv is not null) and (raw_csv is null or octet_length(raw_csv) between 1 and 160000))
);
alter table app_private.performance_gps_device_assignments enable row level security;
revoke all on app_private.performance_gps_device_assignments from public,anon,authenticated,service_role;
grant select,insert on app_private.performance_gps_device_assignments to service_role;

create function public.performance_gps_devices(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_provider text,
  p_activity_id text, p_date date, p_base integer default null, p_assignments jsonb default null,
  p_raw_csv text default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  current_row app_private.performance_gps_device_assignments%rowtype;
  updated boolean := false;
begin
  if app_private.leaderboard_actor_has_role(p_actor_id,p_organization_id,p_team_id,
    array['performance','admin','club-admin','team-admin']) is not true then
    raise exception 'Active staff membership required' using errcode='42501';
  end if;
  if p_provider is distinct from 'statsports' or p_activity_id is null or length(p_activity_id)>193 or
    ((p_activity_id='') <> (p_date is null)) or (p_base is null) <> (p_assignments is null) then
    raise exception 'Invalid scope' using errcode='22023';
  end if;
  if p_base is not null then
    if p_base not between 0 and 2147483646 or jsonb_typeof(p_assignments)<>'array' or
       jsonb_array_length(p_assignments)>500 or exists (
         select 1 from jsonb_array_elements(p_assignments) a
         where jsonb_typeof(a->'playerId') is distinct from 'string' or length(a->>'playerId') not between 1 and 193
           or jsonb_typeof(a->'deviceId') is distinct from 'string'
           or (a->>'deviceId'='' and not (a ? 'athleteId'))
           or (a->>'deviceId'<>'' and a->>'deviceId' !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$')
           or (a ? 'athleteId' and (jsonb_typeof(a->'athleteId') is distinct from 'string'
             or a->>'athleteId' !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$'))
           or a - 'deviceId' - 'athleteId' - 'playerId' <> '{}'::jsonb
       ) or (select count(*)<>count(distinct a->>'playerId')
           or count(nullif(a->>'deviceId',''))<>count(distinct lower(nullif(a->>'deviceId','')))
           or count(a->>'athleteId')<>count(distinct lower(a->>'athleteId'))
         from jsonb_array_elements(p_assignments) a) then
      raise exception 'Invalid or duplicate assignment' using errcode='22023';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('gps-device/' || p_team_id::text || '/' || p_activity_id,0));
  end if;
  select * into current_row from app_private.performance_gps_device_assignments d
    where d.organization_id=p_organization_id and d.team_id=p_team_id and d.provider=p_provider
      and d.activity_id=p_activity_id order by d.revision desc limit 1;
  if found and current_row.session_date is distinct from p_date then
    raise exception 'Schedule changed' using errcode='40001';
  end if;
  if p_base is not null and p_assignments is distinct from coalesce(current_row.assignments,'[]'::jsonb) then
    if p_base<>coalesce(current_row.revision,0) then
      raise exception 'Concurrent edit' using errcode='40001';
    end if;
    insert into app_private.performance_gps_device_assignments
      (organization_id,team_id,provider,activity_id,session_date,revision,actor_id,source,raw_csv,assignments)
      values(p_organization_id,p_team_id,p_provider,p_activity_id,p_date,p_base+1,p_actor_id,
        case when p_raw_csv is null then 'manual' else 'csv' end,p_raw_csv,p_assignments)
      returning * into current_row;
    updated := true;
  end if;
  return jsonb_build_object('revision',coalesce(current_row.revision,0),'changed',updated,
    'source',current_row.source,'recordedAt',current_row.recorded_at,
    'items',coalesce(current_row.assignments,'[]'::jsonb));
end;
$$;
revoke all on function public.performance_gps_devices(uuid,uuid,uuid,text,text,date,integer,jsonb,text) from public,anon,authenticated;
grant execute on function public.performance_gps_devices(uuid,uuid,uuid,text,text,date,integer,jsonb,text) to service_role;
