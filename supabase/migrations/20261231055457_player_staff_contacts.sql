-- Optional contacts for a linked player's cards. The server verifies and reads
-- each Storage object. User IDs and raw profile URLs stay on the server.
begin;
set local lock_timeout = '5s';

create function public.read_player_staff_contacts(p_user_id uuid, p_player_id text, p_area text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with binding as materialized (
    select a.organization_id, a.team_id, a.player_id
    from public.performance_player_accounts a
    join public.platform_teams t on (t.id, t.organization_id) = (a.team_id, a.organization_id)
    join public.platform_organizations o on o.id = a.organization_id
    where a.user_id = p_user_id and a.player_id = p_player_id
      and a.revoked_at is null and a.demo_until is null and app_private.performance_eligible_account(p_user_id)
      and t.status = 'active' and t.deleted_at is null and t.metadata->>'legacyTeamId' = 'team-north-carolina-courage'
      and o.status = 'active' and o.deleted_at is null and o.metadata->>'legacyOrganization' = 'football-science-live'
      and p_area in ('idp','nutrition')
  ), assigned as (
    select 'idp' as kind, b.team_id, b.organization_id, i.primary_owner_id as owner_id
    from binding b join public.idp_profiles i on i.player_id = b.player_id
    where p_area = 'idp' and i.organization_id = 'club-ncc' and i.team_id = 'team-ncc-first'
      and i.deleted_at is null and i.status <> 'archived'
    union all
    select 'leadership', b.team_id, b.organization_id, app_private.idp_leadership_head_id(b.organization_id,b.team_id)::text
    from binding b where p_area = 'idp'
    union all
    select 'nutrition', b.team_id, b.organization_id, n.user_id::text
    from binding b join app_private.nutrition_staff n on n.team_id = b.team_id
    where p_area = 'nutrition' and n.required_role = 'performance' and n.revoked_at is null
      and exists (select from public.platform_memberships m
        where (m.organization_id,m.team_id,m.user_id) = (b.organization_id,b.team_id,n.user_id)
          and m.scope='team' and m.status='active' and m.deleted_at is null
          and m.role='performance' and m.relationship='staff')
  ), roster as materialized (
    select s.* from binding b cross join lateral app_private.sdp_staff(b.team_id) s
    where s.organization_id = b.organization_id
  ), contacts as (
    select distinct a.kind, p.user_id, r.avatar_url,
      coalesce(nullif(btrim(p.display_name),''), nullif(btrim(concat_ws(' ',p.first_name,p.last_name)),'')) as label
    from assigned a
    join roster r on r.user_id::text = lower(a.owner_id) and r.organization_id = a.organization_id
    join public.platform_user_profiles p on p.user_id = r.user_id
    where p.status = 'active' and p.deleted_at is null
      and (case when a.kind = 'idp' then r.platform_role in ('coach','admin','club-admin','team-admin')
                else r.platform_role = 'performance' end)
      and not exists (select from public.performance_player_accounts x where x.user_id = p.user_id and x.revoked_at is null)
  ), unique_contacts as (
    select *, count(*) over (partition by kind) as matches from contacts
  )
  select jsonb_object_agg(kind, jsonb_build_object('name',label,'userId',user_id,'photoUrl',avatar_url))
  from unique_contacts where matches = 1 and char_length(label) between 1 and 180 and label not like '%@%';
$$;

revoke all on function public.read_player_staff_contacts(uuid,text,text) from public,anon,authenticated;
grant execute on function public.read_player_staff_contacts(uuid,text,text) to service_role;
commit;
