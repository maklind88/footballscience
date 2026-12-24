-- Staff-owned append-only evidence. GPS is quarantined from the approved snapshot path.
create table app_private.performance_source_batches (
  organization_id uuid not null,
  team_id uuid not null,
  week_start date not null check (extract(isodow from week_start)=1),
  kind text not null check (kind in ('test','exposure','drill','gps')),
  revision integer not null check (revision>0),
  author_id uuid not null,
  received_at timestamptz not null default now(),
  source_label text not null check (length(source_label) between 1 and 80),
  raw_utf8 text not null check (octet_length(raw_utf8) between 1 and 160000),
  field_map jsonb not null check (jsonb_typeof(field_map)='object'),
  entries jsonb not null check (jsonb_typeof(entries)='array' and jsonb_array_length(entries) between 1 and 500),
  primary key (organization_id,team_id,week_start,kind,revision),
  foreign key (team_id,organization_id) references public.platform_teams(id,organization_id) on delete restrict
);
alter table app_private.performance_source_batches enable row level security;
revoke all on app_private.performance_source_batches from public,anon,authenticated,service_role;
grant select,insert on app_private.performance_source_batches to service_role;

create function public.performance_source_register(
 p_actor_id uuid,p_organization_id uuid,p_team_id uuid,p_week date,p_kind text,
 p_base integer default null,p_source text default null,p_raw text default null,
 p_mapping jsonb default null,p_entries jsonb default null,p_weeks integer default 1,
 p_history boolean default false
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 latest integer;
 changed jsonb;
 current_rows jsonb;
begin
 if app_private.leaderboard_actor_has_role(p_actor_id,p_organization_id,p_team_id,
     array['admin','club-admin','team-admin','performance']) is not true then
   raise exception 'Staff membership required' using errcode='42501';
 end if;
 if p_week is null or extract(isodow from p_week)<>1 or p_kind is null or
    p_kind not in ('test','exposure','drill','gps') or p_weeks is null or p_weeks not between 1 and 13 or
    p_history is null or (p_history and (p_base is not null or p_weeks<>1)) then
   raise exception 'Invalid request' using errcode='22023';
 end if;
 if p_base is not null then
   if p_weeks<>1 or p_entries is null or jsonb_typeof(p_entries)<>'array' or
      jsonb_array_length(p_entries) not between 1 and 500 or p_base<0 or
      exists (select 1 from jsonb_array_elements(p_entries) e where
        nullif(e->>'key','') is null or nullif(e->>'playerId','') is null or
        e->>'date' is null or (e->>'date')::date not between p_week and p_week+6) or
      (select count(distinct e->>'key') from jsonb_array_elements(p_entries) e)<>jsonb_array_length(p_entries) then
     raise exception 'Invalid entries' using errcode='22023';
   end if;
   perform pg_advisory_xact_lock(hashtextextended(p_team_id::text || p_week::text || p_kind,0));
 end if;
 select coalesce(max(b.revision),0) into latest from app_private.performance_source_batches b
 where b.organization_id=p_organization_id and b.team_id=p_team_id and b.week_start=p_week and b.kind=p_kind;
 if p_base is not null then
   with previous as (
     select distinct on (e->>'key') e from app_private.performance_source_batches b
       cross join lateral jsonb_array_elements(b.entries) e
     where b.organization_id=p_organization_id and b.team_id=p_team_id and b.week_start=p_week and b.kind=p_kind
     order by e->>'key',b.revision desc
   )
   select coalesce(jsonb_agg(n),'[]') into changed from jsonb_array_elements(p_entries) n
     left join previous on previous.e->>'key'=n->>'key'
     where previous.e is null or previous.e-'row' is distinct from n-'row';
   if jsonb_array_length(changed)>0 then
     if latest<>p_base then raise exception 'Reload' using errcode='40001'; end if;
     latest:=latest+1;
     insert into app_private.performance_source_batches
       (organization_id,team_id,week_start,kind,revision,author_id,source_label,raw_utf8,field_map,entries)
       values(p_organization_id,p_team_id,p_week,p_kind,latest,p_actor_id,p_source,p_raw,p_mapping,changed);
   end if;
 end if;
 with ranked as (
   select b.week_start,b.revision,b.source_label,b.received_at,e,
     row_number() over (partition by b.week_start,e->>'key' order by b.revision desc) as pos
   from app_private.performance_source_batches b cross join lateral jsonb_array_elements(b.entries) e
   where b.organization_id=p_organization_id and b.team_id=p_team_id and b.kind=p_kind
     and b.week_start between p_week-(7*(p_weeks-1)) and p_week
 )
 select coalesce(jsonb_agg((e-'key') || jsonb_build_object('source',source_label,'revision',revision,
      'receivedAt',received_at,'current',pos=1) order by week_start desc,e->>'date' desc,e->>'key',revision desc),'[]')
   into current_rows from ranked where pos=1 or p_history;
 if p_kind='drill' and p_base is not null and exists (
   select 1 from (
     select (e->>'startSec')::integer as start_s,max((e->>'endSec')::integer) over (
       partition by e->>'playerId',e->>'activityId' order by (e->>'startSec')::integer
       rows between unbounded preceding and 1 preceding
     ) as prior_end from jsonb_array_elements(current_rows) e
   ) intervals where start_s<prior_end
 ) then raise exception 'Overlapping intervals' using errcode='22023'; end if;
 if jsonb_array_length(current_rows)>4000 then
   raise exception 'Narrow the range' using errcode='54000';
 end if;
 return jsonb_build_object('revision',latest,'changed',coalesce(jsonb_array_length(changed),0),'items',current_rows);
end;
$$;
revoke all on function public.performance_source_register(uuid,uuid,uuid,date,text,integer,text,text,jsonb,jsonb,integer,boolean)
  from public,anon,authenticated;
grant execute on function public.performance_source_register(uuid,uuid,uuid,date,text,integer,text,text,jsonb,jsonb,integer,boolean)
  to service_role;
