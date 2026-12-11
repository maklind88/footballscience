-- Existing team memberships remain the source of truth. No client grants on SDP records.
begin;
set local lock_timeout = '5s';

insert into public.platform_permission_matrix
  (module_id, action, roles, scope, requires_organization_scope, requires_team_scope, description)
values
  ('sdp', 'read', array['admin','club-admin','team-admin','coach','scout','analyst','performance','medical'], 'team', true, true, 'Assigned staff development or own shared feedback only.'),
  ('sdp', 'write', array['admin','club-admin','team-admin','coach','scout','analyst','performance','medical'], 'team', true, true, 'Managers of assigned staff and scoped administrators only.'),
  ('sdp', 'admin', array['admin','club-admin','team-admin'], 'team', true, true, 'Manage assignments and library.'),
  ('sdp', 'observe', array['admin','club-admin','team-admin'], 'team', true, true, 'Observe module health.'),
  ('sdp', 'delete', array['admin'], 'team', true, true, 'Reserved. No deletion route.'),
  ('sdp', 'restore', array['admin'], 'team', true, true, 'Reserved. No restore route.'),
  ('sdp', 'export', array['admin'], 'team', true, true, 'Reserved. No export route.');

-- Historical staff and author IDs survive account deactivation or removal.
-- Active platform identity is required on every request. No copied roster.
create table app_private.sdp_plans (
  organization_id uuid not null references public.platform_organizations(id),
  team_id uuid not null references public.platform_teams(id),
  staff_id uuid not null,
  manager_id uuid check (manager_id <> staff_id),
  version integer not null check (version > 0),
  document jsonb not null check (jsonb_typeof(document) = 'object'),
  primary key (team_id, staff_id)
);
create index sdp_plans_org_manager on app_private.sdp_plans (organization_id, manager_id, team_id);

create table app_private.sdp_private_notes (
  organization_id uuid not null references public.platform_organizations(id),
  team_id uuid not null references public.platform_teams(id),
  staff_id uuid not null,
  author_id uuid not null,
  version integer not null check (version > 0),
  document jsonb not null check (jsonb_typeof(document) = 'object'),
  primary key (team_id, author_id, staff_id)
);
create index sdp_private_notes_org on app_private.sdp_private_notes (organization_id, team_id);

create table app_private.sdp_library (
  organization_id uuid not null references public.platform_organizations(id),
  team_id uuid primary key references public.platform_teams(id),
  version integer not null check (version > 0),
  document jsonb not null check (jsonb_typeof(document) = 'object')
);
create index sdp_library_org on app_private.sdp_library (organization_id);

create table app_private.sdp_audit_log (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.platform_organizations(id),
  team_id uuid not null references public.platform_teams(id),
  staff_id uuid,
  actor_id uuid not null,
  action text not null check (char_length(action) between 1 and 64),
  version integer not null check (version > 0),
  created_at timestamptz not null default now()
);
create index sdp_audit_by_staff on app_private.sdp_audit_log (team_id, staff_id, created_at desc);
create index sdp_audit_by_actor on app_private.sdp_audit_log (organization_id, actor_id, created_at desc);

alter table app_private.sdp_plans enable row level security;
alter table app_private.sdp_library enable row level security;
alter table app_private.sdp_private_notes enable row level security;
alter table app_private.sdp_audit_log enable row level security;
revoke all on app_private.sdp_plans, app_private.sdp_private_notes, app_private.sdp_library,
  app_private.sdp_audit_log from public, anon, authenticated, service_role;
grant usage on schema app_private to service_role;
grant select, insert, update on app_private.sdp_plans, app_private.sdp_private_notes, app_private.sdp_library to service_role;
grant insert on app_private.sdp_audit_log to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('footballscience-sdp-evidence', 'footballscience-sdp-evidence', false, 52428800, array[
  'application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
]);

-- Only this narrow, unexposed projection needs access to Auth. Editable metadata
-- is used solely for display. A stale membership cannot override a demoted account.
create function app_private.sdp_staff(p_team uuid)
returns table (organization_id uuid, user_id uuid, is_admin boolean, name text,
               department text, job_title text, avatar_url text, platform_role text)
language sql stable security definer set search_path = '' as $$
  select distinct t.organization_id, m.user_id, m.role in ('admin','club-admin','team-admin'),
         left(coalesce(nullif(trim(concat_ws(' ', u.raw_user_meta_data->>'firstName',
           u.raw_user_meta_data->>'lastName')), ''), nullif(p.display_name,''),
           nullif(trim(concat_ws(' ',p.first_name,p.last_name)), ''), 'Staff member'), 180),
         left(coalesce(nullif(u.raw_user_meta_data->>'department',''), p.department, ''), 120),
         left(coalesce(nullif(u.raw_user_meta_data->>'title',''), nullif(p.title,''), m.role), 160),
         left(coalesce(nullif(u.raw_user_meta_data->>'profileImageUrl',''),
           nullif(u.raw_user_meta_data->>'avatar_url',''), p.avatar_url, ''), 1800),
         m.role
  from public.platform_teams t
  join public.platform_organizations org on org.id = t.organization_id
  left join public.platform_clubs club on (club.id, club.organization_id) = (t.club_id, t.organization_id)
  join public.platform_memberships m on m.organization_id = t.organization_id
    and (m.scope = 'organization' or (m.scope = 'club' and m.club_id = t.club_id)
         or (m.scope = 'team' and m.team_id = t.id and (m.club_id is null or m.club_id = t.club_id)))
  join public.platform_user_profiles p on p.user_id = m.user_id
  join auth.users u on u.id = m.user_id and lower(u.raw_app_meta_data->>'role') = m.role
  where t.id = p_team and t.status = 'active' and t.deleted_at is null
    and org.status = 'active' and org.deleted_at is null
    and (t.club_id is null or (club.status = 'active' and club.deleted_at is null))
    and p.status = 'active' and p.deleted_at is null and m.status = 'active' and m.deleted_at is null
    and m.relationship in ('staff','contractor') and m.role in
      ('admin','club-admin','team-admin','coach','scout','analyst','performance','medical')
    and lower(coalesce(u.raw_app_meta_data->>'status', 'active')) = 'active'
    and u.deleted_at is null and (u.banned_until is null or u.banned_until <= statement_timestamp());
$$;

-- Read one consistent snapshot. For commands, only load the target's documents.
create function public.sdp_read(p_actor uuid, p_team uuid, p_staff uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  result jsonb;
begin
  if p_team is null then
    select primary_team_id into p_team from public.platform_user_profiles
      where user_id = p_actor and status = 'active' and deleted_at is null;
    if p_team is null then
      select (array_agg(distinct team_id))[1] into p_team from public.platform_memberships
        where user_id = p_actor and scope = 'team' and status = 'active' and deleted_at is null
        having count(distinct team_id) = 1;
    end if;
  end if;

  with roster as materialized (select * from app_private.sdp_staff(p_team)),
  actor as (select * from roster where user_id = p_actor),
  visible as (
    select r.*, a.is_admin or p.manager_id is not distinct from p_actor as can_manage,
           mgr.user_id as manager_id, mgr.name as manager_name, p.version, p.document,
           n.version as note_version, n.document as note_document
      from actor a cross join roster r
      left join app_private.sdp_plans p on (p.organization_id,p.team_id,p.staff_id) = (r.organization_id,p_team,r.user_id)
      left join roster mgr on mgr.user_id = p.manager_id
      left join app_private.sdp_private_notes n on
        (n.organization_id,n.team_id,n.staff_id,n.author_id) = (r.organization_id,p_team,r.user_id,p_actor)
      where a.is_admin or p.manager_id = p_actor or r.user_id = p_actor
  )
  select jsonb_build_object(
    'teamId',p_team, 'actorId',p_actor, 'admin',a.is_admin, 'actorRole',a.platform_role,
    'staff',(select jsonb_agg(jsonb_build_object(
      'id',user_id,'name',name,'role',job_title,'department',department,'avatarUrl',avatar_url,
      'managerId',coalesce(manager_id::text,''),'managerName',coalesce(manager_name,''),'canManage',can_manage)
      order by name,user_id) from visible),
    'library',coalesce(l.document,'{}'::jsonb) || jsonb_build_object('version',coalesce(l.version,0)),
    'plans',coalesce((select jsonb_object_agg(user_id, case when can_manage then
      coalesce(document,'{}'::jsonb) || jsonb_build_object('version',coalesce(version,0),'managerId',coalesce(manager_id::text,''))
      else jsonb_build_object('sharedFeedback',coalesce(document->>'sharedFeedback','')) end)
      from visible where p_staff is null or user_id = p_staff),'{}'::jsonb),
    'privateNotes',coalesce((select jsonb_object_agg(user_id,
      note_document || jsonb_build_object('version',note_version))
      from visible where can_manage and note_version is not null and (p_staff is null or user_id = p_staff)),'{}'::jsonb)
  ) into result from actor a
    left join app_private.sdp_library l on (l.organization_id,l.team_id) = (a.organization_id,p_team);
  if result is null then raise insufficient_privilege; end if;
  return result;
end;
$$;

-- The API applies the command to the scoped, versioned document. Recheck access
-- under lock and append a content-free audit entry in the same transaction.
create function public.sdp_write(p_actor uuid, p_team uuid, p_staff uuid, p_action text,
                                  p_version integer, p_document jsonb, p_attachment jsonb)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  org_id uuid;
  admin_access boolean;
  old_manager uuid;
  new_manager uuid;
  current_version integer;
  next_version integer := p_version + 1;
begin
  if p_version is null or p_version < 0 or jsonb_typeof(p_document) is distinct from 'object'
     or p_action is null or p_action !~ '^[a-zA-Z][a-zA-Z0-9_-]{0,63}$' then
    raise invalid_parameter_value;
  end if;
  p_document := p_document - 'version';
  if p_action = 'assign' then
    perform pg_advisory_xact_lock(hashtextextended(p_team::text, 0));
  end if;
  if p_action <> 'library' then
    select manager_id, version into old_manager, current_version from app_private.sdp_plans
     where team_id = p_team and staff_id = p_staff
       and organization_id = (select organization_id from public.platform_teams where id = p_team) for update;
  end if;
  select organization_id, is_admin into org_id, admin_access
    from app_private.sdp_staff(p_team) where user_id = p_actor;
  if org_id is null or (p_action in ('library','assign') and not admin_access) then
    raise insufficient_privilege;
  end if;

  if p_action = 'library' then
    if p_staff is not null then raise invalid_parameter_value; end if;
    if p_version = 0 then
      insert into app_private.sdp_library values (org_id,p_team,next_version,p_document);
    else
      update app_private.sdp_library set version = next_version, document = p_document
       where team_id = p_team and organization_id = org_id and version = p_version;
      if not found then raise serialization_failure; end if;
    end if;
  else
    if not exists (select from app_private.sdp_staff(p_team) where user_id = p_staff)
       or (not admin_access and old_manager is distinct from p_actor) then
      raise insufficient_privilege;
    end if;
    if p_action = 'private' then
      if p_version = 0 then
        insert into app_private.sdp_private_notes values (org_id,p_team,p_staff,p_actor,next_version,p_document);
      else
        update app_private.sdp_private_notes set version = next_version, document = p_document
         where team_id = p_team and organization_id = org_id and staff_id = p_staff
           and author_id = p_actor and version = p_version;
        if not found then raise serialization_failure; end if;
      end if;
    else
      if coalesce(current_version,0) <> p_version then raise serialization_failure; end if;
      new_manager := old_manager;
      if p_action = 'assign' then
        new_manager := nullif(p_document->>'managerId','')::uuid;
        if new_manager is not null then
          if not exists (select from app_private.sdp_staff(p_team) where user_id = new_manager) then
            raise insufficient_privilege;
          end if;
          if exists (
            with recursive chain(user_id) as (
              select new_manager union
              select p.manager_id from app_private.sdp_plans p join chain c on c.user_id = p.staff_id
                where p.team_id = p_team and p.organization_id = org_id and p.manager_id is not null
            ) select from chain where user_id = p_staff
          ) then raise invalid_parameter_value; end if;
        end if;
      end if;
      if p_attachment is not null and (p_action <> 'observation' or not exists (
        select from storage.objects o where bucket_id = 'footballscience-sdp-evidence'
         and name = concat(p_team,'/',p_staff,'/',p_attachment->>'id')
         and metadata->>'mimetype' = p_attachment->>'mime' and metadata->>'size' = p_attachment->>'size'
      )) then raise invalid_parameter_value; end if;
      p_document := p_document - 'managerId';
      if p_version = 0 then
        insert into app_private.sdp_plans values (org_id,p_team,p_staff,new_manager,next_version,p_document);
      else
        update app_private.sdp_plans set version = next_version, document = p_document, manager_id = new_manager
         where team_id = p_team and organization_id = org_id and staff_id = p_staff and version = p_version;
        if not found then raise serialization_failure; end if;
      end if;
    end if;
  end if;
  insert into app_private.sdp_audit_log (organization_id, team_id, staff_id, actor_id, action, version)
    values (org_id, p_team, p_staff, p_actor, p_action, next_version);
  return next_version;
end;
$$;

revoke all on function app_private.sdp_staff(uuid), public.sdp_read(uuid,uuid,uuid),
  public.sdp_write(uuid,uuid,uuid,text,integer,jsonb,jsonb) from public, anon, authenticated, service_role;
grant execute on function app_private.sdp_staff(uuid), public.sdp_read(uuid,uuid,uuid),
  public.sdp_write(uuid,uuid,uuid,text,integer,jsonb,jsonb) to service_role;

commit;
