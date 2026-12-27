-- Independent of session assignments. Complete private revisions allow corrections without losing prior links.
create table app_private.performance_gps_identities (
  organization_id uuid not null,
  team_id uuid not null,
  provider text not null check (provider='whistle'),
  revision integer not null check (revision>0),
  actor_id uuid not null,
  recorded_at timestamptz not null default now(),
  identities jsonb not null check (jsonb_typeof(identities)='array' and jsonb_array_length(identities)<=500),
  primary key (organization_id,team_id,provider,revision),
  foreign key (team_id,organization_id) references public.platform_teams(id,organization_id) on delete restrict
);
alter table app_private.performance_gps_identities enable row level security;
revoke all on app_private.performance_gps_identities from public,anon,authenticated,service_role;
grant select,insert on app_private.performance_gps_identities to service_role;

create function public.performance_gps_identities(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_provider text,
  p_base integer default null, p_identities jsonb default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  current_row app_private.performance_gps_identities%rowtype;
begin
  if app_private.leaderboard_actor_has_role(p_actor_id,p_organization_id,p_team_id,
      array['performance','admin','club-admin','team-admin']) is not true then
    raise exception 'Active staff membership required' using errcode='42501';
  end if;
  if p_provider is distinct from 'whistle' or (p_base is null) <> (p_identities is null) then
    raise exception 'Invalid identity scope' using errcode='22023';
  end if;
  if p_base is not null then
    if p_base not between 0 and 2147483646 or jsonb_typeof(p_identities)<>'array' or
       jsonb_array_length(p_identities)>500 or exists (
        select 1 from jsonb_array_elements(p_identities) r
        where jsonb_typeof(r->'playerId') is distinct from 'string' or length(trim(r->>'playerId')) not between 1 and 193
           or jsonb_typeof(r->'name') is distinct from 'string'
           or jsonb_typeof(r->'retired') is distinct from 'boolean'
           or jsonb_typeof(r->'aliases') is distinct from 'array' or jsonb_array_length(r->'aliases')>12
           or r - 'name' - 'aliases' - 'playerId' - 'retired' <> '{}'::jsonb
       ) or (select count(*)<>count(distinct r->>'playerId') from jsonb_array_elements(p_identities) r) then
      raise exception 'Invalid external identity' using errcode='22023';
    end if;
    if exists (
      with labels as (
        select label, lower(regexp_replace(trim(normalize(label #>> '{}',NFC)), ' +', ' ', 'g')) as normalized_name
        from jsonb_array_elements(p_identities) r
        cross join lateral jsonb_array_elements(jsonb_build_array(r->'name') || (r->'aliases')) label
      )
      select 1 from labels group by normalized_name
      having count(*)>1 or bool_or(jsonb_typeof(label)<>'string' or
        length(normalized_name) not between 1 and 120 or normalized_name ~ '[[:cntrl:]|<>]')
    ) then
      raise exception 'Invalid or duplicate name' using errcode='22023';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('gps-identities/' || p_team_id::text || '/' || p_provider,0));
  end if;
  select * into current_row from app_private.performance_gps_identities i
    where i.organization_id=p_organization_id and i.team_id=p_team_id and i.provider=p_provider
    order by i.revision desc limit 1;
  if p_base is not null and p_identities is distinct from coalesce(current_row.identities,'[]'::jsonb) then
    if p_base<>coalesce(current_row.revision,0) then
      raise exception 'Concurrent edit' using errcode='40001';
    end if;
    insert into app_private.performance_gps_identities(organization_id,team_id,provider,revision,actor_id,identities)
      values(p_organization_id,p_team_id,p_provider,p_base+1,p_actor_id,p_identities)
      returning * into current_row;
  end if;
  return jsonb_build_object('revision',coalesce(current_row.revision,0),
    'recordedAt',current_row.recorded_at,'items',coalesce(current_row.identities,'[]'::jsonb));
end;
$$;
revoke all on function public.performance_gps_identities(uuid,uuid,uuid,text,integer,jsonb) from public,anon,authenticated;
grant execute on function public.performance_gps_identities(uuid,uuid,uuid,text,integer,jsonb) to service_role;
