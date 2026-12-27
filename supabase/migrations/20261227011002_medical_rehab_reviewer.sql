-- Operational grant, not seed data. No client or service role can grant itself access.
create table app_private.medical_rehab_reviewer (
  team_id uuid primary key references public.platform_teams(id),
  organization_id uuid not null references public.platform_organizations(id),
  membership_id uuid not null references public.platform_memberships(id) on delete cascade,
  user_id uuid not null,
  player_id text not null check (length(player_id) between 1 and 193),
  granted_at timestamptz not null default statement_timestamp()
);
alter table app_private.medical_rehab_reviewer enable row level security;
revoke all on app_private.medical_rehab_reviewer from public, anon, authenticated, service_role;

-- Check the live read grant again in the same transaction as the acknowledgement.
-- Unlike the Medical schedule RPC this path never accepts an exercise payload.
create function app_private.medical_rehab_acknowledge(
  p_actor uuid, p_team uuid, p_player text, p_plan text, p_day date, p_exercise text, p_revision integer
) returns text language plpgsql security definer set search_path = '' as $$
declare
  org uuid;
  pos integer;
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
    where g.user_id=p_actor and g.team_id=p_team and g.player_id=p_player
      and m.metadata->'medicalInboxReader' @> jsonb_build_object(
        'userId',g.user_id,'membershipId',g.membership_id,'organizationId',g.organization_id,
        'teamId',g.team_id,'access','reports-read-v1','scope','player','playerId',g.player_id)
    for share of g,m,u,t,o;
  if not found then return 'denied'; end if;
  if p_plan is null and p_day is null and p_exercise is null and p_revision is null then
    return 'allowed';
  end if;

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

create function public.medical_rehab_acknowledge(
  p_actor uuid, p_team uuid, p_player text, p_plan text, p_day date, p_exercise text, p_revision integer
) returns text language sql security invoker set search_path = '' as $$
  select app_private.medical_rehab_acknowledge(p_actor,p_team,p_player,p_plan,p_day,p_exercise,p_revision);
$$;
revoke all on function public.medical_rehab_acknowledge(uuid,uuid,text,text,date,text,integer),
  app_private.medical_rehab_acknowledge(uuid,uuid,text,text,date,text,integer)
  from public, anon, authenticated, service_role;
grant execute on function public.medical_rehab_acknowledge(uuid,uuid,text,text,date,text,integer),
  app_private.medical_rehab_acknowledge(uuid,uuid,text,text,date,text,integer) to service_role;
