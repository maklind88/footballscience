begin;
set local lock_timeout = '5s';

create function app_private.access_medical_wellness_policy(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid,
  p_expected_revision integer, p_policy jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  prior jsonb;
  revision integer;
  next_policy jsonb;
begin
  if p_actor_id is null or coalesce((select auth.uid()), p_actor_id) is distinct from p_actor_id
    or not app_private.leaderboard_actor_has_role(p_actor_id, p_organization_id, p_team_id, array['medical'])
    or not exists (
      select 1 from public.platform_teams team
      join public.platform_organizations organization on organization.id = team.organization_id
      join public.squad_teams squad on (squad.organization_id, squad.id) = (team.organization_id, team.id)
      where (team.organization_id, team.id) = (p_organization_id, p_team_id)
        and squad.status = 'active'
        and exists (
          select 1 from public.platform_tenant_links link
          where (link.organization_id, link.team_id, link.module_record_id) = (team.organization_id, team.id, squad.id)
            and link.module_id = 'player-profiles' and link.module_table = 'squad_teams'
            and link.scope = 'team' and link.status = 'active'
        )
        and exists (
          select 1 from public.squad_staff_memberships staff
          where (staff.organization_id, staff.team_id, staff.user_id) = (squad.organization_id, squad.id, p_actor_id)
            and staff.role = 'medical' and staff.status = 'active'
        )
        and team.status = 'active' and team.deleted_at is null
        and organization.status = 'active' and organization.deleted_at is null
        and team.metadata ->> 'legacyTeamId' = 'team-north-carolina-courage'
        and organization.metadata ->> 'legacyOrganization' = 'football-science-live'
    ) then
    raise exception 'Active Medical team membership required.' using errcode = '42501';
  end if;

  if p_policy is not null then
    if p_expected_revision is null or p_expected_revision < 0
      or jsonb_typeof(p_policy) <> 'object' or octet_length(p_policy::text) > 16384
      or (p_policy - array['alerts', 'context']) <> '{}'::jsonb
      or jsonb_typeof(p_policy -> 'alerts') is distinct from 'object'
      or jsonb_typeof(p_policy -> 'context') is distinct from 'object' then
      raise exception 'Invalid Wellness policy.' using errcode = '22023';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('medical-wellness-policy:' || p_team_id::text, 0));
  end if;

  select medical.metadata -> 'wellnessBodyReport' into prior
  from public.medical_governance_policies medical
  where (medical.organization_id, medical.team_id) = (p_organization_id, p_team_id);
  revision := coalesce((prior ->> 'revision')::integer, 0);
  if p_policy is null then
    return coalesce(prior, '{"revision":0,"alerts":{},"context":{}}'::jsonb);
  end if;
  if prior - 'revision' = p_policy then return prior; end if;
  if revision is distinct from p_expected_revision or revision >= 2147483646 then
    return jsonb_build_object('state', 'conflict');
  end if;

  next_policy := p_policy || jsonb_build_object('revision', revision + 1);
  insert into public.medical_governance_policies (organization_id, team_id, updated_by, metadata)
    values (p_organization_id, p_team_id, p_actor_id, jsonb_build_object('wellnessBodyReport', next_policy))
  on conflict (team_id) do update set
    updated_by = excluded.updated_by,
    metadata = medical_governance_policies.metadata || excluded.metadata
  where medical_governance_policies.organization_id = excluded.organization_id;
  if not found then
    raise exception 'Active Medical team membership required.' using errcode = '42501';
  end if;
  insert into public.medical_audit_events (organization_id, team_id, action, actor_id, details)
  values (p_organization_id, p_team_id, 'wellness-policy-updated', p_actor_id,
    jsonb_build_object('previousRevision', revision, 'revision', revision + 1));
  return next_policy;
end;
$$;

create function public.access_medical_wellness_policy(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid,
  p_expected_revision integer default null, p_policy jsonb default null
) returns jsonb language sql security invoker set search_path = '' as $$
  select app_private.access_medical_wellness_policy(p_actor_id, p_organization_id, p_team_id,
    p_expected_revision, p_policy);
$$;

create function app_private.read_player_wellness_policy_context(p_user_id uuid, p_player_id text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select governance.metadata -> 'wellnessBodyReport' -> 'context'
  from public.performance_player_accounts account
  join public.platform_teams team on (team.id, team.organization_id) = (account.team_id, account.organization_id)
  join public.platform_organizations organization on organization.id = team.organization_id
  join public.medical_governance_policies governance
    on (governance.organization_id, governance.team_id) = (account.organization_id, account.team_id)
  where account.user_id = p_user_id and account.player_id = p_player_id
    and coalesce((select auth.uid()), p_user_id) = p_user_id
    and account.revoked_at is null and account.demo_until is null
    and team.status = 'active' and team.deleted_at is null
    and organization.status = 'active' and organization.deleted_at is null
    and team.metadata ->> 'legacyTeamId' = 'team-north-carolina-courage'
    and organization.metadata ->> 'legacyOrganization' = 'football-science-live'
    and app_private.performance_eligible_account(p_user_id);
$$;

create function public.read_player_wellness_policy_context(p_user_id uuid, p_player_id text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select app_private.read_player_wellness_policy_context(p_user_id, p_player_id);
$$;

revoke all on function app_private.access_medical_wellness_policy(uuid, uuid, uuid, integer, jsonb),
  public.access_medical_wellness_policy(uuid, uuid, uuid, integer, jsonb),
  app_private.read_player_wellness_policy_context(uuid, text),
  public.read_player_wellness_policy_context(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function app_private.access_medical_wellness_policy(uuid, uuid, uuid, integer, jsonb),
  public.access_medical_wellness_policy(uuid, uuid, uuid, integer, jsonb),
  app_private.read_player_wellness_policy_context(uuid, text),
  public.read_player_wellness_policy_context(uuid, text)
  to service_role;

commit;
