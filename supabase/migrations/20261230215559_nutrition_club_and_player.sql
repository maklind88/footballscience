-- Staff access is provisioned separately by verified UUID, never by a profile label.
begin;
set local lock_timeout = '5s';

create table app_private.nutrition_staff (
  team_id uuid not null references public.platform_teams(id),
  user_id uuid not null references auth.users(id),
  required_role text not null check (required_role in ('admin','performance')),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (team_id,user_id)
);
create index nutrition_staff_active_user on app_private.nutrition_staff(user_id) where revoked_at is null;
create table app_private.nutrition_club (
  team_id uuid primary key references public.platform_teams(id),
  revision bigint not null default 0,
  calendar jsonb not null default '{"d":{},"p":{},"t":{},"b":null,"saved":[],"foods":[]}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid not null
);
create table app_private.nutrition_weeks (
  team_id uuid not null references app_private.nutrition_club(team_id),
  player_id text not null check (length(player_id) between 1 and 193),
  monday date not null check (extract(isodow from monday) = 1),
  publication uuid not null default gen_random_uuid(),
  record jsonb not null check (jsonb_typeof(record)='object'),
  updated_at timestamptz not null default now(),
  updated_by uuid not null,
  primary key(team_id, player_id, monday)
);
alter table app_private.nutrition_staff enable row level security;
alter table app_private.nutrition_club enable row level security;
alter table app_private.nutrition_weeks enable row level security;
revoke all on app_private.nutrition_staff,app_private.nutrition_club,app_private.nutrition_weeks from public,anon,authenticated,service_role;
grant select on app_private.nutrition_staff to service_role;
grant select,insert,update on app_private.nutrition_club,app_private.nutrition_weeks to service_role;

-- Verify the live owner of the legacy Squad data before reading any global source.
create function public.nutrition_staff_snapshot(
  p_actor uuid,p_role text,p_team uuid default null,p_access boolean default false,
  p_expected bigint default null,p_document jsonb default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  target uuid;
  rev bigint;
  club jsonb;
  plans jsonb;
  result jsonb;
begin
  select a.team_id into strict target
  from app_private.nutrition_staff a
  join public.platform_teams t on t.id=a.team_id
  join public.platform_organizations o on o.id=t.organization_id
  where a.user_id=p_actor and a.revoked_at is null and a.required_role=p_role
    and (p_team is null or t.id=p_team)
    and t.metadata->>'legacyTeamId'='team-north-carolina-courage'
    and o.metadata->>'legacyOrganization'='football-science-live'
    and t.status='active' and t.deleted_at is null and o.status='active' and o.deleted_at is null
    and exists (
      select 1 from public.platform_memberships m
      where m.organization_id=t.organization_id and m.user_id=a.user_id and m.status='active'
        and m.deleted_at is null and m.role::text=a.required_role
        and ((m.scope='team' and m.team_id=t.id)
          or (m.scope='organization' and a.required_role='admin' and m.team_id is null)))
    and not exists(select 1 from public.performance_player_accounts x where x.user_id=p_actor and x.revoked_at is null);
  result := jsonb_build_object('actorId',p_actor,'teamId',target);
  if p_access then return result; end if;
  if p_document is not null then
    if jsonb_typeof(p_document->'plans') is distinct from 'object' or p_expected is null then
      raise sqlstate '22023';
    end if;
    insert into app_private.nutrition_club(team_id,updated_by)
      values(target,p_actor) on conflict do nothing;
    update app_private.nutrition_club set
      revision=revision+1,calendar=p_document-'plans',updated_at=now(),updated_by=p_actor
      where team_id=target and revision=p_expected returning revision into rev;
    if not found then raise sqlstate '40001'; end if;
    -- Never delete message-bearing history when a plan ends. Empty draft rows can be reused.
    update app_private.nutrition_weeks w set record='{}'::jsonb,updated_by=p_actor,updated_at=now(),
      publication=gen_random_uuid()
      where w.team_id=target and w.record <> '{}'::jsonb and not w.record ? 'chat'
        and not (p_document->'plans' ? (w.player_id||'/'||to_char(w.monday,'YYYY-MM-DD')));
    insert into app_private.nutrition_weeks as w(team_id,player_id,monday,record,updated_by)
    select target,left(k,-11),right(k,10)::date,v,p_actor from jsonb_each(p_document->'plans') as p(k,v)
    on conflict (team_id,player_id,monday) do update set
      record=excluded.record,updated_by=p_actor,updated_at=now(),
      publication=case when w.record->'live' is distinct from excluded.record->'live' then gen_random_uuid() else w.publication end
    where w.record is distinct from excluded.record;
  end if;
  -- A single statement snapshot keeps replies, shared meals and the version consistent.
  select c.revision,c.calendar,
    (select jsonb_object_agg(w.player_id||'/'||to_char(w.monday,'YYYY-MM-DD'),w.record)
     from app_private.nutrition_weeks w where w.team_id=c.team_id and w.record <> '{}'::jsonb)
    into rev,club,plans from app_private.nutrition_club c where c.team_id=target;
  return result || jsonb_build_object('version',coalesce(rev,0),'data',
    coalesce(club,'{"d":{},"p":{},"t":{},"b":null,"saved":[],"foods":[]}'::jsonb)
    ||jsonb_build_object('plans',coalesce(plans,'{}'::jsonb)));
exception when no_data_found or too_many_rows then raise sqlstate '42501';
end;
$$;

-- Player requests are projected inside Postgres. No draft, other player's record,
-- ordering state or staff notes cross the RPC boundary.
create function public.nutrition_player_week(
  p_actor uuid,p_org uuid,p_team uuid,p_player text,p_week date,p_change jsonb default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  rec jsonb;
  token uuid;
  menus jsonb;
  next_away text;
  live_plan jsonb;
begin
  if p_week is null or extract(isodow from p_week) <> 1 then raise sqlstate '22023'; end if;
  if not exists (
    select 1 from public.performance_player_accounts pa
    join public.platform_teams t on t.id=pa.team_id and t.organization_id=pa.organization_id
    join public.platform_organizations o on o.id=t.organization_id
    where pa.user_id=p_actor and pa.player_id=p_player and pa.team_id=p_team and pa.organization_id=p_org
      and pa.revoked_at is null and pa.demo_until is null
      and t.status='active' and t.deleted_at is null and o.status='active' and o.deleted_at is null
      and t.metadata->>'legacyTeamId'='team-north-carolina-courage'
      and o.metadata->>'legacyOrganization'='football-science-live'
      and not exists(select 1 from public.performance_player_accounts b
        where b.user_id=p_actor and b.revoked_at is null and (b.team_id,b.player_id) <> (p_team,p_player))
  ) then raise sqlstate '42501'; end if;
  if p_change is not null then
    -- Staff and players lock the same team revision first. A concurrent staff
    -- save cannot inadvertently erase a new question or receipt.
    perform 1 from app_private.nutrition_club where team_id=p_team for update;
    select w.record,w.publication into rec,token from app_private.nutrition_weeks w
      where w.team_id=p_team and w.player_id=p_player and w.monday=p_week for update;
    if rec->'live' is null or p_change->>'version' is distinct from token::text then raise sqlstate '40001'; end if;
    if p_change->>'action'='ack' then
      rec := rec || '{"ack":true}'::jsonb;
    elsif p_change->>'action' in ('question','adjustment') and length(trim(p_change->>'text')) between 1 and 320
      and (p_change->>'date')::date between p_week and p_week+6
      and jsonb_array_length(coalesce(rec->'chat','[]'::jsonb)) < 100 then
      rec := rec || jsonb_build_object('pending',true,'chat',coalesce(rec->'chat','[]'::jsonb) ||
        jsonb_build_array(jsonb_build_object('n',p_change->>'date','text',trim(p_change->>'text'),
          'type',case p_change->>'action' when 'question' then 'Question' else 'Adjustment' end)));
    else raise sqlstate '22023'; end if;
    update app_private.nutrition_weeks set record=rec,updated_by=p_actor,updated_at=now()
      where team_id=p_team and player_id=p_player and monday=p_week;
    update app_private.nutrition_club set revision=revision+1,updated_at=now(),updated_by=p_actor where team_id=p_team;
  end if;
  select (select jsonb_object_agg(d.k,d.v) from jsonb_each(c.calendar->'p') d(k,v)
            where d.k between to_char(p_week,'YYYY-MM-DD') and to_char(p_week+6,'YYYY-MM-DD') and d.v->'m'<>'{}'::jsonb),
         (select min(d.k) from jsonb_each(c.calendar->'p') d(k,v) where d.v->>'away'='true' and d.v->'m'<>'{}'::jsonb
            and d.k>=to_char(greatest(p_week,(now() at time zone 'America/New_York')::date),'YYYY-MM-DD')),
         case when w.record ? 'live' then jsonb_build_object('live',w.record->'live','version',w.publication,
             'ack',coalesce(w.record->'ack','false'::jsonb),'chat',coalesce(w.record->'chat','[]'::jsonb)) end
    into menus,next_away,live_plan from app_private.nutrition_club c
    left join app_private.nutrition_weeks w on w.team_id=c.team_id and w.player_id=p_player and w.monday=p_week
    where c.team_id=p_team;
  return jsonb_build_object('actorId',p_actor,'playerId',p_player,'teamId',p_team,'week',to_char(p_week,'YYYY-MM-DD'),
    'p',coalesce(menus,'{}'::jsonb),'plan',live_plan,'awayDate',coalesce(next_away,''));
end;
$$;

revoke all on function public.nutrition_staff_snapshot(uuid,text,uuid,boolean,bigint,jsonb),
  public.nutrition_player_week(uuid,uuid,uuid,text,date,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.nutrition_staff_snapshot(uuid,text,uuid,boolean,bigint,jsonb),
  public.nutrition_player_week(uuid,uuid,uuid,text,date,jsonb) to service_role;
commit;
