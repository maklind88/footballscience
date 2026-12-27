-- Existing grants stay player-only. A team grant requires two independent, matching
-- records. Provisioning is a separate operation; this migration grants no account access.
alter table app_private.medical_rehab_reviewer
  add column review_scope text not null default 'player',
  alter column player_id drop not null,
  add constraint medical_rehab_reviewer_scope check (
    (review_scope='player' and player_id is not null) or (review_scope='team' and player_id is null)
  );

-- A personal inbox receipt must not dismiss a Medical alert, close a clinical
-- review task or modify the report submitted by the player.
create table app_private.medical_report_receipts (
  organization_id uuid not null,
  team_id uuid not null,
  user_id uuid not null,
  player_id text not null,
  day date not null,
  submitted_at timestamptz not null,
  acknowledged_at timestamptz not null default statement_timestamp(),
  primary key (organization_id,team_id,user_id,day,player_id,submitted_at),
  foreign key (organization_id,team_id,player_id,day)
    references public.performance_player_daily_wellness(organization_id,team_id,player_id,day) on delete cascade
);
alter table app_private.medical_report_receipts enable row level security;
revoke all on app_private.medical_report_receipts from public, anon, authenticated, service_role;

create function app_private.medical_reviewer_org(p_actor uuid,p_team uuid,p_player text,p_scope text)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  org uuid;
begin
  select g.organization_id into org
    from app_private.medical_rehab_reviewer g
    join public.platform_memberships m on m.id=g.membership_id and m.organization_id=g.organization_id
      and m.user_id=g.user_id and m.role='admin' and m.scope='organization' and m.relationship='staff'
      and m.status='active' and m.deleted_at is null and m.accepted_at is not null
    join public.platform_user_profiles u on u.user_id=g.user_id and u.primary_team_id=g.team_id
      and u.status='active' and u.deleted_at is null
    join public.platform_teams t on t.id=g.team_id and t.organization_id=g.organization_id
      and t.status='active' and t.deleted_at is null and t.metadata->>'legacyTeamId'='team-north-carolina-courage'
    join public.platform_organizations o on o.id=g.organization_id and o.status='active'
      and o.deleted_at is null and o.metadata->>'legacyOrganization'='football-science-live'
    where g.user_id=p_actor and g.team_id=p_team and g.review_scope=p_scope
      and m.metadata->'medicalInboxReader' @> jsonb_build_object(
        'userId',g.user_id,'membershipId',g.membership_id,'organizationId',g.organization_id,
        'teamId',g.team_id,'access','reports-read-v1','scope',g.review_scope)
      and ((g.review_scope='player' and g.player_id=p_player
          and m.metadata#>>'{medicalInboxReader,playerId}'=g.player_id)
        or (g.review_scope='team' and not (m.metadata->'medicalInboxReader' ? 'playerId')
          and m.metadata#>>'{medicalInboxReader,receiptAccess}'='team-reports-v1'))
    for share of g,m,u,t,o;
  if not found then return null; end if;

  if p_scope='team' and p_player is not null then
    perform 1 from public.squad_roster_memberships r
      join public.squad_players p on p.id=r.player_id and p.organization_id=r.organization_id
      join public.squad_seasons s on s.id=r.season_id and s.organization_id=r.organization_id and s.team_id=r.team_id
      where r.organization_id=org and r.team_id=p_team and r.metadata->>'legacyId'=p_player
        and p.metadata->>'legacyId'=p_player and r.status='active' and r.left_on is null
        and r.deleted_at is null and p.status='active' and s.status='active'
        and r.metadata->>'projectionSource'='football-player-profiles-v1'
        and p.metadata->>'projectionSource'='football-player-profiles-v1'
      for share of r,p,s;
    if not found then return null; end if;
  end if;
  return org;
end;
$$;
revoke all on function app_private.medical_reviewer_org(uuid,uuid,text,text)
  from public, anon, authenticated, service_role;

create or replace function app_private.medical_rehab_acknowledge(
  p_actor uuid, p_team uuid, p_player text, p_plan text, p_day date, p_exercise text, p_revision integer
) returns text language plpgsql security definer set search_path = '' as $$
declare
  org uuid;
  pos integer;
begin
  org := app_private.medical_reviewer_org(p_actor,p_team,p_player,'team');
  if org is null and p_player is not null then
    org := app_private.medical_reviewer_org(p_actor,p_team,p_player,'player');
  end if;
  if org is null then return 'denied'; end if;
  if p_plan is null and p_day is null and p_exercise is null and p_revision is null then
    return 'allowed';
  end if;
  if p_player is null then return 'denied'; end if;
  select (x.n-1)::integer into strict pos
    from public.medical_rehab_days d, jsonb_array_elements(d.exercises) with ordinality x(item,n)
    where (d.organization_id,d.team_id,d.player_id,d.plan_id,d.day,d.revision)
      = (org,p_team,p_player,p_plan,p_day,p_revision)
      and x.item->>'id'=p_exercise and x.item#>>'{response,state}'='issue'
      and x.item#>>'{response,reviewedAt}' is null
    for update of d;
  update public.medical_rehab_days d
    set exercises=jsonb_set(d.exercises,array[pos::text,'response','reviewedAt'],to_jsonb(statement_timestamp())),
        revision=d.revision+1,updated_by=p_actor,updated_at=statement_timestamp()
    where (d.organization_id,d.team_id,d.player_id,d.plan_id,d.day,d.revision)
      = (org,p_team,p_player,p_plan,p_day,p_revision);
  if not found then return 'conflict'; end if;
  return 'reviewed';
exception when no_data_found or too_many_rows then return 'conflict';
end;
$$;

create function app_private.medical_reader_receipts(
  p_actor uuid, p_team uuid, p_player text, p_day date, p_ack boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  org uuid;
  today date := (statement_timestamp() at time zone 'America/New_York')::date;
  submitted timestamptz;
  receipts jsonb;
begin
  org := app_private.medical_reviewer_org(p_actor,p_team,p_player,'team');
  if org is null or p_ack is null or (p_player is null) <> (p_day is null)
    or (p_ack and p_day is null) or p_day not between today-29 and today then
    return jsonb_build_object('allowed',false);
  end if;
  if p_ack then
    select w.submitted_at into submitted from public.performance_player_daily_wellness w
      where (w.organization_id,w.team_id,w.player_id,w.day)=(org,p_team,p_player,p_day)
        and w.body_report->>'mode'='reported' for share;
    if not found then return jsonb_build_object('allowed',false); end if;
    insert into app_private.medical_report_receipts(organization_id,team_id,user_id,player_id,day,submitted_at)
      values (org,p_team,p_actor,p_player,p_day,submitted) on conflict do nothing;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('playerId',a.player_id,'date',a.day)),'[]'::jsonb)
    into receipts from app_private.medical_report_receipts a
    join public.performance_player_daily_wellness w using (organization_id,team_id,player_id,day,submitted_at)
    where (a.organization_id,a.team_id,a.user_id)=(org,p_team,p_actor) and a.day between today-29 and today
      and (p_player is null or (a.player_id,a.day)=(p_player,p_day)) and w.body_report->>'mode'='reported';
  return jsonb_build_object('allowed',true,'receipts',receipts);
end;
$$;
create function public.medical_reader_receipts(p_actor uuid,p_team uuid,p_player text,p_day date,p_ack boolean)
returns jsonb language sql security invoker set search_path = '' as $$
  select app_private.medical_reader_receipts(p_actor,p_team,p_player,p_day,p_ack);
$$;
revoke all on function public.medical_reader_receipts(uuid,uuid,text,date,boolean),
  app_private.medical_reader_receipts(uuid,uuid,text,date,boolean) from public, anon, authenticated, service_role;
grant execute on function public.medical_reader_receipts(uuid,uuid,text,date,boolean),
  app_private.medical_reader_receipts(uuid,uuid,text,date,boolean) to service_role;
