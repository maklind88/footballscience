-- This is an independent, opt-in sleep feed. No device secret, raw sleep
-- stages, HealthKit records or Wellness answers are stored in this path.
set local lock_timeout = '3s';
create table app_private.player_sleep_consents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  team_id uuid not null,
  player_id text not null,
  user_id uuid not null,
  linked_at timestamptz not null,
  source text not null check (source in ('oura_apple_health','oura_health_connect')),
  terms_version smallint not null check (terms_version = 1),
  granted_at timestamptz not null default clock_timestamp(),
  revoked_at timestamptz,
  foreign key (organization_id,team_id,player_id,user_id)
    references public.performance_player_accounts(organization_id,team_id,player_id,user_id) on delete cascade
);
create unique index player_sleep_consent_current on app_private.player_sleep_consents
  (organization_id,team_id,player_id,user_id,linked_at) where revoked_at is null;

create table app_private.player_sleep_totals (
  consent_id uuid not null references app_private.player_sleep_consents(id) on delete cascade,
  day date not null,
  minutes smallint not null check (minutes between 120 and 1440),
  synced_at timestamptz not null default statement_timestamp(),
  primary key (consent_id,day)
);
alter table app_private.player_sleep_consents enable row level security;
alter table app_private.player_sleep_totals enable row level security;
revoke all on app_private.player_sleep_consents, app_private.player_sleep_totals
  from public, anon, authenticated, service_role;

create function app_private.player_phone_sleep(
  p_user_id uuid, p_player_id text, p_action text, p_version text, p_source text,
  p_day date, p_minutes integer, p_terms integer
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  binding public.performance_player_accounts%rowtype;
  permission app_private.player_sleep_consents%rowtype;
  today date := (statement_timestamp() at time zone 'America/New_York')::date;
  current_version text;
  total integer;
begin
  if p_user_id is null or coalesce((select auth.uid()), p_user_id) is distinct from p_user_id then
    return jsonb_build_object('state','unavailable');
  end if;
  -- Serialize opt-in, withdrawal and all in-flight uploads on the same binding.
  select * into binding from public.performance_player_accounts
    where user_id = p_user_id and player_id = p_player_id and revoked_at is null and demo_until is null
    for update;
  if not found then return jsonb_build_object('state','unavailable'); end if;
  if app_private.access_player_daily_wellness(p_user_id,p_player_id,null,null,null,null,null) ? 'state' then
    return jsonb_build_object('state','unavailable');
  end if;
  select * into permission from app_private.player_sleep_consents c
    where (c.organization_id,c.team_id,c.player_id,c.user_id,c.linked_at) =
      (binding.organization_id,binding.team_id,binding.player_id,binding.user_id,binding.linked_at)
    order by (c.revoked_at is null) desc, c.granted_at desc, c.id limit 1;
  -- Optimistic concurrency tag, never an authentication credential.
  current_version := md5(jsonb_build_array(binding.organization_id,binding.team_id,binding.player_id,
      binding.user_id,extract(epoch from binding.linked_at),permission.id,permission.revoked_at is null)::text);
  if p_action is null or p_action not in ('status','grant','revoke','sync') then
    return jsonb_build_object('state','invalid');
  end if;
  if p_action <> 'status' and p_version is distinct from current_version then
    return jsonb_build_object('state','changed');
  end if;

  if p_action = 'grant' then
    if p_terms is distinct from 1 or p_source is null or p_source not in ('oura_apple_health','oura_health_connect')
        or (permission.id is not null and permission.revoked_at is null) then
      return jsonb_build_object('state','invalid');
    end if;
    insert into app_private.player_sleep_consents(organization_id,team_id,player_id,user_id,linked_at,source,terms_version)
      values (binding.organization_id,binding.team_id,binding.player_id,binding.user_id,binding.linked_at,p_source,1)
      returning * into permission;
  elsif p_action = 'revoke' then
    update app_private.player_sleep_consents set revoked_at = clock_timestamp()
      where id = permission.id and revoked_at is null returning * into permission;
    if not found then return jsonb_build_object('state','changed'); end if;
  elsif p_action = 'sync' then
    if permission.id is null or permission.revoked_at is not null or permission.source is distinct from p_source then
      return jsonb_build_object('state','off');
    end if;
    if p_day is distinct from today or p_minutes is null or p_minutes not between 120 and 1440 then
      return jsonb_build_object('state','invalid');
    end if;
    insert into app_private.player_sleep_totals as t(consent_id,day,minutes)
      values(permission.id,today,p_minutes)
      on conflict (consent_id,day) do update set minutes=excluded.minutes, synced_at=statement_timestamp()
        where t.minutes is distinct from excluded.minutes;
  end if;
  if p_action in ('grant','revoke') then
    current_version := md5(jsonb_build_array(binding.organization_id,binding.team_id,binding.player_id,
      binding.user_id,extract(epoch from binding.linked_at),permission.id,permission.revoked_at is null)::text);
  end if;
  if permission.id is not null and permission.revoked_at is null then
    select minutes into total from app_private.player_sleep_totals where consent_id=permission.id and day=today;
    return jsonb_strip_nulls(jsonb_build_object('date',today,'version',current_version,
        'source',permission.source,'minutes',total));
  end if;
  return jsonb_build_object('date',today,'version',current_version);
end;
$$;
create function public.player_phone_sleep(
  p_user_id uuid, p_player_id text, p_action text, p_version text default null, p_source text default null,
  p_day date default null, p_minutes integer default null, p_terms integer default null
) returns jsonb language sql security invoker set search_path = '' as $$
  select app_private.player_phone_sleep(p_user_id,p_player_id,p_action,p_version,p_source,p_day,p_minutes,p_terms);
$$;
revoke all on function app_private.player_phone_sleep(uuid,text,text,text,text,date,integer,integer),
  public.player_phone_sleep(uuid,text,text,text,text,date,integer,integer) from public,anon,authenticated,service_role;
grant execute on function app_private.player_phone_sleep(uuid,text,text,text,text,date,integer,integer),
  public.player_phone_sleep(uuid,text,text,text,text,date,integer,integer) to service_role;

create or replace function app_private.read_performance_player_checkins_with_sleep(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid,
  p_week date, p_player_ids text[], p_activity_ids text[]
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
  answers jsonb;
begin
  if p_actor_id is null or coalesce((select auth.uid()), p_actor_id) is distinct from p_actor_id then
    raise exception 'Performance staff membership required.' using errcode = '42501';
  end if;
  -- The existing RPC checks the actor's active Performance/admin membership,
  -- limits the week and roster, and gives player answers priority over imports.
  result := public.read_performance_player_checkins(
    p_actor_id, p_organization_id, p_team_id, p_week, p_player_ids, p_activity_ids
  );
  select coalesce(jsonb_agg(case when item ->> 'source' = 'player'
      then item || app_private.daily_wellness_metrics(p_organization_id, p_team_id,
        item ->> 'playerId', (item ->> 'date')::date)
      else item end order by position), '[]'::jsonb) into answers
    from jsonb_array_elements(result -> 'wellness') with ordinality as items(item, position);
  -- Never bind these rows to a Wellness answer. A changed permission, player
  -- link or account immediately removes the row from future staff reads.
  return jsonb_set(result, '{wellness}', answers) || jsonb_build_object('deviceSleep', (
    select coalesce(jsonb_agg(jsonb_build_object(
      'playerId', c.player_id, 'date', d.day, 'sleepMinutes', d.minutes, 'sleepSource', c.source
    ) order by d.day, c.player_id), '[]'::jsonb)
    from app_private.player_sleep_consents c
    join public.performance_player_accounts a using (organization_id,team_id,player_id,user_id,linked_at)
    join app_private.player_sleep_totals d on d.consent_id = c.id
    where (c.organization_id,c.team_id) = (p_organization_id,p_team_id)
      and a.revoked_at is null and a.demo_until is null and c.revoked_at is null
      and c.player_id = any(p_player_ids) and (result -> 'linkedPlayerIds') ? c.player_id
      and d.day between p_week and p_week + 6
  ));
end;
$$;
