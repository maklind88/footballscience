-- Keep the existing private bindings, data and client restrictions. No new
-- workspace, membership, permission, or original is created by this migration.
begin;
set local lock_timeout = '5s';

create or replace function public.season_review_snapshot(p_actor uuid, p_input jsonb default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  r app_private.season_review%rowtype;
  ctx jsonb;
  original jsonb;
  action text := p_input->>'action';
  link jsonb := p_input->'link';
  primary_team uuid;
  season_check jsonb;
  chosen record;
begin
  select primary_team_id into primary_team from public.platform_user_profiles
    where user_id=p_actor and status='active' and deleted_at is null;
  if primary_team is null then
    select (array_agg(distinct team_id))[1] into primary_team from public.platform_memberships
      where user_id=p_actor and relationship='staff' and scope='team' and status='active' and deleted_at is null
      having count(distinct team_id)=1;
  end if;
  select w.* into r from app_private.season_review w
    join public.platform_teams t on (t.id,t.club_id,t.organization_id)=(w.team_id,w.club_id,w.organization_id)
    where w.enabled and w.owner_id=p_actor and w.team_id=primary_team;
  if not found then raise insufficient_privilege; end if;
  if p_input is not null then
    if (p_input->>'teamId')::uuid is distinct from r.team_id or
       (p_input->>'clubId')::uuid is distinct from r.club_id then raise insufficient_privilege; end if;
    if (p_input->>'version')::integer is distinct from r.version then raise serialization_failure; end if;
  end if;

  with links as (
    select l.module_id, l.module_record_id from public.platform_tenant_links l
    where l.organization_id=r.organization_id and l.team_id=r.team_id
      and l.module_table='squad_teams' and l.status='active'
  )
  select jsonb_build_object('actorId',p_actor, 'actorName',a.name,
    'teamId',t.id, 'teamName',t.name, 'clubId',c.id, 'clubName',c.name,
    'idpScope',case when r.idp_team is not null then
      jsonb_build_object('organizationId',r.idp_organization,'teamId',r.idp_team) end,
    'importSeasonId',r.import_season_id,
    'seasons',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'label',s.label,
      'startsOn',s.starts_on,'endsOn',s.ends_on) order by s.starts_on desc,s.id)
      from public.squad_seasons s where s.team_id=st.id and s.organization_id=st.organization_id
      and s.starts_on <= s.ends_on), '[]'::jsonb))
  into ctx from public.platform_teams t
  join public.platform_clubs c on c.id=t.club_id and c.organization_id=t.organization_id
  join public.platform_user_profiles u on u.user_id=p_actor
  join public.squad_teams st on st.id=r.squad_team_id and st.organization_id=r.squad_organization_id and st.status='active'
  join app_private.sdp_staff(r.team_id) a on a.user_id=p_actor and a.platform_role='admin'
  where (t.id,c.id,t.organization_id)=(r.team_id,r.club_id,r.organization_id)
    and (u.primary_club_id is null or u.primary_club_id=c.id)
    and (u.primary_organization_id is null or u.primary_organization_id=t.organization_id)
    and (st.id<>t.id or st.organization_id=t.organization_id)
    and (exists(select 1 from links) or st.id=t.id)
    and not exists(select 1 from links where module_id not in ('squad','player-profiles')
      or module_id is null or module_record_id::text is distinct from st.id::text);
  if ctx is null then raise insufficient_privilege; end if;

  if link is not null then
    if not exists (select 1 from public.idp_focuses f join public.idp_profiles p
        on (p.id,p.player_id,p.team_id,p.organization_id)=(f.profile_id,f.player_id,f.team_id,f.organization_id)
        where f.organization_id=r.idp_organization and f.team_id=r.idp_team
        and f.id=(link->>'focusId')::uuid and f.player_id=link->>'playerId'
        and f.deleted_at is null and p.deleted_at is null and f.status <> 'Archived' and p.status <> 'archived')
    then raise invalid_parameter_value; end if;
    if action='resolve' then return jsonb_build_object('ok',true); end if;
  end if;

  if p_input is not null then
    -- Recheck and lock every affected season before advancing the workspace version.
    for season_check in select value from jsonb_array_elements(
        (case when p_input ? 'seasonId' then jsonb_build_array(p_input) else '[]'::jsonb end)
        || coalesce(p_input->'seasonChecks','[]'::jsonb))
    loop
      select s.* into chosen from public.squad_seasons s
      where s.id=(season_check->>'seasonId')::uuid and s.organization_id=r.squad_organization_id
        and s.team_id=r.squad_team_id and s.starts_on <= s.ends_on for share;
      if not found or chosen.starts_on is distinct from (season_check->>'startsOn')::date
        or chosen.ends_on is distinct from (season_check->>'endsOn')::date then raise serialization_failure; end if;
    end loop;
    if action in ('reflection','activate','import','importSeason') and not (p_input ? 'seasonId') then raise invalid_parameter_value; end if;
    if action='importSeason' then
      -- Lock the exact home catalogue row, independently of any supplied
      -- extra seasonChecks. The existing composite PK makes originals immutable.
      perform 1 from public.squad_seasons s
        where s.id=(p_input->>'seasonId')::uuid and s.organization_id=r.squad_organization_id
          and s.team_id=r.squad_team_id and s.starts_on=(p_input->>'startsOn')::date
          and s.ends_on=(p_input->>'endsOn')::date and s.starts_on <= s.ends_on for share;
      if not found then raise serialization_failure; end if;
      insert into app_private.season_review_original(owner_id,organization_id,club_id,team_id,season_id,body)
        values(p_actor,r.organization_id,r.club_id,r.team_id,(p_input->>'seasonId')::uuid,p_input->>'body');
    elsif action='import' then
      if r.import_season_id is null or r.import_season_id is distinct from (p_input->>'seasonId')::uuid
        or not exists(select 1 from public.squad_seasons s where s.id=r.import_season_id
          and s.organization_id=r.squad_organization_id and s.team_id=r.squad_team_id
          and s.starts_on=date '2026-01-01' and s.ends_on=date '2026-12-31')
        then raise invalid_parameter_value; end if;
      insert into app_private.season_review_original(owner_id,organization_id,club_id,team_id,season_id,body)
        values(p_actor,r.organization_id,r.club_id,r.team_id,r.import_season_id,p_input->>'body');
    elsif action in ('reflection','archive') then
      r.reflections := p_input->'reflections';
    elsif action in ('activate','checkin') then
      r.follow_ups := p_input->'followUps';
    else raise invalid_parameter_value;
    end if;
    update app_private.season_review w set version=r.version+1,
      reflections=r.reflections, follow_ups=r.follow_ups
      where (w.owner_id,w.organization_id,w.club_id,w.team_id)=(p_actor,r.organization_id,r.club_id,r.team_id)
        and w.enabled and w.version=r.version returning * into r;
    if not found then raise serialization_failure; end if;
  end if;
  select jsonb_build_object('seasonId',d.season_id,'text',d.body,'createdAt',d.created_at)
    into original from app_private.season_review_original d
    where (d.owner_id,d.organization_id,d.club_id,d.team_id,d.season_id)=
      (p_actor,r.organization_id,r.club_id,r.team_id,r.import_season_id);
  return ctx || jsonb_build_object('version',r.version,'document',original,
    'additionalOriginals',coalesce((select jsonb_agg(jsonb_build_object(
        'seasonId',d.season_id,'text',d.body,'createdAt',d.created_at) order by s.starts_on desc,s.id)
      from app_private.season_review_original d
      join public.squad_seasons s on s.id=d.season_id and s.organization_id=r.squad_organization_id
        and s.team_id=r.squad_team_id and s.starts_on <= s.ends_on
      where (d.owner_id,d.organization_id,d.club_id,d.team_id)=(p_actor,r.organization_id,r.club_id,r.team_id)
        and d.season_id is distinct from r.import_season_id), '[]'::jsonb),
    'reflections',r.reflections,'followUps',r.follow_ups);
end;
$$;
revoke all on function public.season_review_snapshot(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.season_review_snapshot(uuid,jsonb) to service_role;
commit;
