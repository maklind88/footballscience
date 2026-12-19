-- Roles are the first gate only. Both the verified platform owner and the
-- independently provisioned, single account below are required. No browser grants.
begin;
set local lock_timeout = '5s';

insert into public.platform_permission_matrix
  (module_id, action, roles, scope, requires_organization_scope, requires_team_scope, description)
values
  ('season-review', 'read', array['admin'], 'team', true, true, 'Only the designated account.'),
  ('season-review', 'write', array['admin'], 'team', true, true, 'Only the designated account.');

create table app_private.season_review (
  singleton boolean primary key default true check (singleton),
  owner_id uuid not null unique,
  organization_id uuid not null references public.platform_organizations(id),
  club_id uuid not null references public.platform_clubs(id),
  team_id uuid not null references public.platform_teams(id),
  version integer not null default 0 check (version >= 0),
  reflections jsonb not null default '[]' check (jsonb_typeof(reflections) = 'array'),
  follow_ups jsonb not null default '[]' check (jsonb_typeof(follow_ups) = 'array')
);
create table app_private.season_review_original (
  owner_id uuid primary key references app_private.season_review(owner_id),
  season_id uuid not null references public.squad_seasons(id),
  body text not null check (octet_length(body) between 1 and 196608),
  created_at timestamptz not null default statement_timestamp()
);
alter table app_private.season_review enable row level security;
alter table app_private.season_review_original enable row level security;
revoke all on app_private.season_review, app_private.season_review_original from public, anon, authenticated, service_role;
grant select, update (version, reflections, follow_ups) on app_private.season_review to service_role;
grant select, insert (owner_id, season_id, body) on app_private.season_review_original to service_role;

-- The caller is the server. An empty binding never grants access, even to an admin.
create function public.season_review_snapshot(p_actor uuid, p_input jsonb default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  r app_private.season_review%rowtype;
  ctx jsonb;
  original jsonb;
  action text := p_input->>'action';
  link jsonb := p_input->'link';
  chosen record;
begin
  select * into r from app_private.season_review where owner_id = p_actor;
  if not found then raise insufficient_privilege; end if;

  -- Bind the exact club, current membership and verified Squad mapping. This
  -- installation uses the same canonical organization and team IDs in Squad.
  select jsonb_build_object('actorId',p_actor, 'actorName',a.name,
    'teamId',t.id, 'teamName',t.name, 'clubId',c.id, 'clubName',c.name,
    'seasons',coalesce((select jsonb_agg(jsonb_build_object('id',s.id, 'label',s.label,
      'startsOn',s.starts_on, 'endsOn',s.ends_on) order by s.starts_on desc,s.id)
      from public.squad_seasons s where s.team_id=t.id and s.organization_id=t.organization_id
      and s.starts_on <= s.ends_on), '[]'::jsonb))
  into ctx
  from public.platform_teams t
  join public.platform_clubs c on c.id=t.club_id and c.organization_id=t.organization_id
  join public.platform_organizations o on o.id=t.organization_id
  join public.platform_user_profiles u on u.user_id=p_actor and u.primary_team_id=t.id
  join public.squad_teams st on st.id=t.id and st.organization_id=t.organization_id and st.status='active'
  join app_private.sdp_staff(r.team_id) a on a.user_id=p_actor and a.platform_role='admin'
  where (t.id,c.id,o.id)=(r.team_id,r.club_id,r.organization_id)
    and (u.primary_club_id is null or u.primary_club_id=c.id)
    and (u.primary_organization_id is null or u.primary_organization_id=o.id)
    and t.metadata->>'legacyTeamId'='team-north-carolina-courage'
    and o.metadata->>'legacyOrganization'='football-science-live'
    and exists (select 1 from public.platform_tenant_links l where l.team_id=t.id
      and l.organization_id=t.organization_id and l.module_table='squad_teams'
      and l.status='active' and l.module_id in ('squad','player-profiles') and l.module_record_id::text=t.id::text)
    and not exists (select 1 from public.platform_tenant_links l where l.team_id=t.id
      and l.organization_id=t.organization_id and l.module_table='squad_teams'
      and l.status='active' and l.module_record_id::text is distinct from t.id::text);
  if ctx is null then raise insufficient_privilege; end if;

  if link is not null then
    if not exists (select 1 from public.idp_focuses f join public.idp_profiles p
        on (p.id,p.player_id,p.team_id,p.organization_id)=(f.profile_id,f.player_id,f.team_id,f.organization_id)
        where f.organization_id='club-ncc' and f.team_id='team-ncc-first'
        and f.id=(link->>'focusId')::uuid and f.player_id=link->>'playerId'
        and f.deleted_at is null and p.deleted_at is null and f.status <> 'Archived' and p.status <> 'archived')
    then raise invalid_parameter_value; end if;
    if action='resolve' then return jsonb_build_object('ok',true); end if;
  end if;

  if p_input is not null then
    if (p_input->>'teamId')::uuid is distinct from r.team_id or
       (p_input->>'clubId')::uuid is distinct from r.club_id then raise insufficient_privilege; end if;
    if (p_input->>'version')::integer is distinct from r.version then raise serialization_failure; end if;
    if action in ('import','reflection','activate') then
      select s.* into chosen from public.squad_seasons s
      where s.id=(p_input->>'seasonId')::uuid and s.organization_id=r.organization_id
        and s.team_id=r.team_id and s.starts_on <= s.ends_on for share;
      if not found or chosen.starts_on is distinct from (p_input->>'startsOn')::date
        or chosen.ends_on is distinct from (p_input->>'endsOn')::date then raise serialization_failure; end if;
    end if;
    if action='import' then
      if chosen.starts_on <> date '2026-01-01' or chosen.ends_on <> date '2026-12-31'
        then raise invalid_parameter_value; end if;
      insert into app_private.season_review_original(owner_id,season_id,body)
        values(p_actor,chosen.id,p_input->>'body');
    elsif action in ('reflection','archive') then
      r.reflections := p_input->'reflections';
    elsif action in ('activate','checkin') then
      r.follow_ups := p_input->'followUps';
    else raise invalid_parameter_value;
    end if;
    update app_private.season_review w set version=r.version+1,
      reflections=r.reflections, follow_ups=r.follow_ups
      where w.owner_id=p_actor and w.version=r.version returning * into r;
    if not found then raise serialization_failure; end if;
  end if;
  select jsonb_build_object('seasonId',d.season_id,'text',d.body,'createdAt',d.created_at)
    into original from app_private.season_review_original d where d.owner_id=p_actor;
  return ctx || jsonb_build_object('version',r.version,'document',original,
    'reflections',r.reflections,'followUps',r.follow_ups);
end;
$$;
revoke all on function public.season_review_snapshot(uuid,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.season_review_snapshot(uuid,jsonb) to service_role;
commit;
