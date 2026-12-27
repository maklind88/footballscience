-- Each save, withdrawal and player response adds a revision to one player/day.
-- A publication belongs to the exact account link present when it was issued.
create table public.performance_lift_sessions (
  organization_id uuid not null,
  team_id uuid not null,
  day date not null,
  player_id text not null check (char_length(player_id) between 1 and 193),
  revision integer not null check (revision > 0),
  status text not null check (status in ('draft','published','withdrawn')),
  recipient uuid,
  linked_at timestamptz,
  title text not null check (char_length(title) between 1 and 100),
  note text not null check (char_length(note) <= 500),
  exercises jsonb not null check (jsonb_typeof(exercises)='array' and jsonb_array_length(exercises) between 1 and 24),
  saved_by uuid not null,
  saved_at timestamptz not null default statement_timestamp(),
  primary key (organization_id,team_id,day,player_id,revision),
  foreign key (team_id,organization_id) references public.platform_teams(id,organization_id) on delete restrict,
  check ((recipient is null) = (linked_at is null)),
  check (status <> 'published' or recipient is not null)
);
alter table public.performance_lift_sessions enable row level security;
revoke all on public.performance_lift_sessions from public, anon, authenticated, service_role;

-- Reject duplicate identities and any staff-supplied completion or extra fields.
create function app_private.performance_lift_exercises(items jsonb)
returns jsonb language plpgsql immutable security invoker set search_path = '' as $$
declare
  item jsonb;
  result jsonb := '[]';
begin
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) not between 1 and 24
    or (select count(distinct x->>'id') from jsonb_array_elements(items) x) <> jsonb_array_length(items)
    then raise invalid_parameter_value; end if;
  for item in select value from jsonb_array_elements(items) loop
    if jsonb_typeof(item) <> 'object' then raise invalid_parameter_value; end if;
    item := '{"load":"","rest":"","note":""}'::jsonb || item;
    if (item - array['id','name','sets','reps','load','rest','note']) <> '{}'::jsonb
      or item->>'id' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or jsonb_typeof(item->'name') is distinct from 'string' or btrim(item->>'name')='' or length(item->>'name')>100
      or jsonb_typeof(item->'sets') is distinct from 'number' or item->>'sets' !~ '^[1-9][0-9]?$'
      or jsonb_typeof(item->'reps') is distinct from 'string' or btrim(item->>'reps')='' or length(item->>'reps')>40
      or jsonb_typeof(item->'load') <> 'string' or length(item->>'load')>40
      or jsonb_typeof(item->'rest') <> 'string' or length(item->>'rest')>40
      or jsonb_typeof(item->'note') <> 'string' or length(item->>'note')>500
      then raise invalid_parameter_value; end if;
    result := result || jsonb_build_array(item || '{"done":false}'::jsonb);
  end loop;
  return result;
end;
$$;
revoke all on function app_private.performance_lift_exercises(jsonb) from public, anon, authenticated, service_role;

-- The API authenticates the actor, resolves the active roster and supplies the date window.
create function app_private.performance_lift_access(
  p_actor uuid, p_team uuid, p_player text, p_first date, p_last date, p_mode text, p_change jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  self boolean := p_mode='player';
  today date := (statement_timestamp() at time zone 'America/New_York')::date;
  tenant record;
  binding record;
  entry public.performance_lift_sessions%rowtype;
  operation text := p_change->>'action';
  target date;
  expected integer;
  position_index integer;
  sessions jsonb;
begin
  if p_actor is null or p_mode is null or p_mode not in ('staff','player')
    or (self and (p_team is not null or p_player is null)) or (not self and p_team is null)
    then raise insufficient_privilege; end if;
  if p_first is null or p_last is null or not isfinite(p_first) or not isfinite(p_last)
    or p_last < p_first or p_last-p_first > (case when self then 13 else 6 end)
    or btrim(p_player)='' or length(p_player)>193 then raise invalid_parameter_value; end if;

  select t.id,t.organization_id into strict tenant
  from public.platform_teams t join public.platform_organizations o on o.id=t.organization_id
  where t.status='active' and t.deleted_at is null and o.status='active' and o.deleted_at is null
    and t.metadata->>'legacyTeamId'='team-north-carolina-courage'
    and o.metadata->>'legacyOrganization'='football-science-live'
    and (self or (t.id=p_team and app_private.leaderboard_actor_has_role(p_actor,o.id,t.id,
      array['admin','club-admin','team-admin','performance'])))
  for share of t,o;

  select a.user_id,a.linked_at into binding from public.performance_player_accounts a
  where a.organization_id=tenant.organization_id and a.team_id=tenant.id and a.player_id=p_player
    and a.revoked_at is null and a.demo_until is null and app_private.performance_eligible_account(a.user_id)
  for share;
  if self and binding.user_id is distinct from p_actor then raise insufficient_privilege; end if;

  if p_change is not null then
    if p_player is null or operation is null or jsonb_typeof(p_change)<>'object'
      or (self and operation not in ('complete','undo'))
      or (not self and operation not in ('draft','publish','withdraw'))
      or coalesce(p_change->>'day','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or jsonb_typeof(p_change->'revision') is distinct from 'number'
      or p_change->>'revision' !~ '^[0-9]{1,10}$' then raise invalid_parameter_value; end if;
    target := (p_change->>'day')::date;
    expected := (p_change->>'revision')::integer;
    if target not between p_first and p_last or target < today or (self and target<>today)
      then raise invalid_parameter_value; end if;

    select * into entry from public.performance_lift_sessions s
    where (s.organization_id,s.team_id,s.day,s.player_id)=(tenant.organization_id,tenant.id,target,p_player)
    order by s.revision desc limit 1;
    if coalesce(entry.revision,0)<>expected then return '{"conflict":true}'::jsonb; end if;

    if self then
      if (p_change - array['action','day','revision','exerciseId']) <> '{}'::jsonb
        or jsonb_typeof(p_change->'exerciseId') is distinct from 'string' then raise invalid_parameter_value; end if;
      if (entry.status,entry.recipient,entry.linked_at) is distinct from ('published'::text,p_actor,binding.linked_at)
        then return '{"conflict":true}'::jsonb; end if;
      select (x.n-1)::integer into position_index
      from jsonb_array_elements(entry.exercises) with ordinality x(item,n)
      where x.item->>'id'=p_change->>'exerciseId';
      if not found then raise invalid_parameter_value; end if;
      entry.exercises := jsonb_set(entry.exercises,array[position_index::text,'done'],to_jsonb(operation='complete'));
    elsif operation='withdraw' then
      if (p_change - array['action','day','revision']) <> '{}'::jsonb then raise invalid_parameter_value; end if;
      if entry.status is distinct from 'published' then return '{"conflict":true}'::jsonb; end if;
      entry.status := 'withdrawn';
    else
      -- Staff must explicitly withdraw before revising. Never overwrite completed work.
      if entry.status='published' or entry.exercises @> '[{"done":true}]'::jsonb
        then return '{"conflict":true}'::jsonb; end if;
      if operation='publish' and binding.user_id is null then return '{"unlinked":true}'::jsonb; end if;
      if (p_change - array['action','day','revision','title','note','exercises']) <> '{}'::jsonb
        or jsonb_typeof(p_change->'title') is distinct from 'string'
        or btrim(p_change->>'title')='' or length(p_change->>'title')>100
        or (p_change ? 'note' and (jsonb_typeof(p_change->'note')<>'string' or length(p_change->>'note')>500))
        then raise invalid_parameter_value; end if;
      entry.status := case when operation='publish' then 'published' else 'draft' end;
      entry.recipient := case when operation='publish' then binding.user_id end;
      entry.linked_at := case when operation='publish' then binding.linked_at end;
      entry.title := p_change->>'title';
      entry.note := coalesce(p_change->>'note','');
      entry.exercises := app_private.performance_lift_exercises(p_change->'exercises');
    end if;

    -- The immutable key also arbitrates simultaneous saves at the same base revision.
    insert into public.performance_lift_sessions
      (organization_id,team_id,day,player_id,revision,status,recipient,linked_at,title,note,exercises,saved_by)
    values (tenant.organization_id,tenant.id,target,p_player,expected+1,entry.status,entry.recipient,
      entry.linked_at,entry.title,entry.note,entry.exercises,p_actor)
    on conflict do nothing;
    if not found then return '{"conflict":true}'::jsonb; end if;
  end if;

  -- Determine the latest version *before* filtering visibility. A withdrawal hides all older versions.
  select coalesce(jsonb_agg(jsonb_build_object('day',r.day,'playerId',r.player_id,'revision',r.revision,
    'status',r.status,'title',r.title,'note',r.note,'exercises',r.exercises) order by r.day,r.player_id),'[]'::jsonb)
  into sessions from (
    select distinct on (s.day,s.player_id) s.*
    from public.performance_lift_sessions s
    where s.organization_id=tenant.organization_id and s.team_id=tenant.id and s.day between p_first and p_last
      and (s.player_id=p_player or (not self and (p_player is null or p_change is not null)))
    order by s.day desc,s.player_id desc,s.revision desc
  ) r
  where not self or (r.status='published' and r.recipient=p_actor and r.linked_at=binding.linked_at);
  return jsonb_build_object('today',today,'sessions',sessions);
exception
  when no_data_found or too_many_rows then raise insufficient_privilege;
  when invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then raise invalid_parameter_value;
end;
$$;

create function public.performance_lift_access(
  p_actor uuid, p_team uuid, p_player text, p_first date, p_last date, p_mode text, p_change jsonb
) returns jsonb language sql security invoker set search_path = '' as $$
  select app_private.performance_lift_access(p_actor,p_team,p_player,p_first,p_last,p_mode,p_change);
$$;
revoke all on function public.performance_lift_access(uuid,uuid,text,date,date,text,jsonb),
  app_private.performance_lift_access(uuid,uuid,text,date,date,text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.performance_lift_access(uuid,uuid,text,date,date,text,jsonb),
  app_private.performance_lift_access(uuid,uuid,text,date,date,text,jsonb) to service_role;
