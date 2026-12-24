-- Media and recipient state stay outside messages, read models and normal attachments.
begin;
set local lock_timeout = '5s';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('footballscience-chat-blinks', 'footballscience-chat-blinks', false, 3000000,
        array['image/jpeg', 'video/webm', 'video/mp4']);

-- Keep the object key available for server cleanup even after a hard delete
-- of the message, thread, tenant or author. Claim checks the live records.
create table public.chat_blinks (
  message_id uuid primary key,
  organization_id uuid not null,
  team_id uuid,
  thread_id uuid not null,
  author_id uuid not null,
  object_key uuid not null unique,
  mime_type text not null check (mime_type in ('image/jpeg','video/webm','video/mp4')),
  expires_at timestamptz not null,
  recipients uuid[] not null,
  remaining uuid[] not null,
  check (cardinality(recipients) > 0 and author_id <> all(recipients)),
  check (array_position(recipients, null) is null and remaining <@ recipients)
);
create index chat_blinks_expiry_idx on public.chat_blinks (expires_at);
alter table public.chat_blinks enable row level security;
revoke all on public.chat_blinks from public, anon, authenticated, service_role;
grant select, insert, update (remaining), delete on public.chat_blinks to service_role;

-- Scope candidates to Chat before checking Auth. DM and group participation
-- stands on its own. Private and medical visibility add requirements to type.
create function app_private.chat_blink_members(p_thread_id uuid, p_user_id uuid)
returns table (user_id uuid, staff_role text, can_announce boolean, deleted_for_user_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with room as (
    select t.id, t.organization_id, t.team_id,
           t.type in ('dm','group','system') or t.visibility = 'private' as needs_participant,
           t.type in ('team','medical','matchday','training','announcement')
             or t.visibility = 'medical' as needs_membership,
           t.type = 'medical' or t.visibility = 'medical' as medical
    from public.chat_threads t
    join public.chat_organizations org on org.id = t.organization_id and org.status = 'active'
    where t.id = p_thread_id and t.archived_at is null
      and (t.team_id is null or exists (
        select 1 from public.chat_teams team where team.id = t.team_id
          and team.organization_id = t.organization_id and team.status = 'active'
      ))
  ), participants as (
    select p.user_id, p.metadata, p.left_at
    from room r join public.chat_thread_participants p on p.thread_id = r.id
      and p.organization_id = r.organization_id and p.team_id is not distinct from r.team_id
    where p_user_id is null or p.user_id = p_user_id
  ), memberships as (
    select m.user_id, bool_or(m.role in ('admin','club-admin','team-admin','coach')) as manager
    from room r join public.chat_team_memberships m on m.organization_id = r.organization_id
      and (r.team_id is null or m.team_id = r.team_id)
    join public.chat_teams team on team.id = m.team_id and team.organization_id = m.organization_id
      and team.status = 'active'
    where m.status = 'active' and m.relationship = 'staff'
      and (p_user_id is null or m.user_id = p_user_id)
      and m.role in ('admin','club-admin','team-admin','coach','scout','analyst','performance','medical')
      and (not r.medical or m.role in ('admin','club-admin','team-admin','coach','medical','performance'))
    group by m.user_id
  ), candidates as (
    select p.user_id from participants p
    union
    select m.user_id from memberships m cross join room r where r.needs_membership
  )
  select c.user_id, a.staff_role,
         a.staff_role = 'admin' or (a.staff_role in ('club-admin','team-admin','coach') and coalesce(m.manager,false)),
         nullif(p.metadata->>'deletedForUserAt','')::timestamptz
  from candidates c cross join room r
  join auth.users u on u.id = c.user_id
  cross join lateral (select lower(btrim(u.raw_app_meta_data->>'role')) as staff_role) a
  left join participants p on p.user_id = c.user_id
  left join memberships m on m.user_id = c.user_id
  where u.deleted_at is null and (u.banned_until is null or u.banned_until <= statement_timestamp())
    and lower(coalesce(u.raw_app_meta_data->>'status','active')) = 'active'
    and a.staff_role in ('admin','club-admin','team-admin','coach','scout','analyst','performance','medical')
    and (not r.medical or a.staff_role in ('admin','club-admin','team-admin','coach','medical','performance'))
    and (not r.needs_participant or p.user_id is not null)
    and (not r.needs_membership or m.user_id is not null)
    and p.left_at is null
    and nullif(p.metadata->>'blockedAt','') is null
    and nullif(p.metadata->>'hiddenAt','') is null
    and nullif(p.metadata->>'archivedAt','') is null;
$$;
revoke all on function app_private.chat_blink_members(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function app_private.chat_blink_members(uuid,uuid) to service_role;

create function public.chat_create_blink(
  p_thread_id uuid, p_actor_id uuid, p_client_id uuid, p_object_key uuid,
  p_mime_type text, p_author_name text, p_author_role text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  room public.chat_threads%rowtype;
  sent public.chat_messages%rowtype;
  actor_role text;
  can_post boolean;
  audience uuid[];
  expiry timestamptz := statement_timestamp() + interval '24 hours';
begin
  if p_actor_id is null or p_client_id is null or p_object_key is null
     or p_mime_type is null or p_mime_type not in ('image/jpeg','video/webm','video/mp4') then
    return '{"denied":true}'::jsonb;
  end if;
  select * into room from public.chat_threads where id = p_thread_id and archived_at is null for no key update;
  if not found then return '{"denied":true}'::jsonb; end if;

  -- p_author_role is accepted for API compatibility. Only Auth supplies the role.
  select max(a.staff_role) filter (where a.user_id = p_actor_id),
         bool_or(a.can_announce) filter (where a.user_id = p_actor_id),
         array_agg(a.user_id order by a.user_id) filter (where a.user_id <> p_actor_id)
    into actor_role, can_post, audience
    from app_private.chat_blink_members(room.id, null) a;
  if actor_role is null or ((room.type = 'announcement' or room.metadata->>'announcementOnly' = 'true')
     and not can_post) then return '{"denied":true}'::jsonb; end if;

  if cardinality(audience) > 0 then
    insert into public.chat_messages (organization_id, team_id, thread_id, author_id, body, client_message_id, metadata)
    values (room.organization_id, room.team_id, room.id, p_actor_id, 'Blink', p_client_id::text,
      jsonb_build_object('authorName', left(btrim(coalesce(p_author_name,'')),240), 'authorRole', actor_role,
        'blink', jsonb_build_object('kind', case when p_mime_type = 'image/jpeg' then 'photo' else 'video' end,
                                   'expiresAt', expiry)))
    on conflict (thread_id, client_message_id) do nothing returning * into sent;
  end if;

  if sent.id is null then
    -- Retries do not reset the audience or expiry, even after object cleanup.
    select * into sent from public.chat_messages m
      where m.thread_id = room.id and m.organization_id = room.organization_id
        and m.team_id is not distinct from room.team_id and m.client_message_id = p_client_id::text
        and m.author_id = p_actor_id and m.deleted_at is null
        and m.metadata->'blink'->>'kind' in ('photo','video');
    if not found then return '{"denied":true}'::jsonb; end if;
    return jsonb_build_object('message',to_jsonb(sent),'duplicate',true);
  end if;

  insert into public.chat_blinks (message_id, organization_id, team_id, thread_id, author_id,
    object_key, mime_type, expires_at, recipients, remaining)
  values (sent.id, room.organization_id, room.team_id, room.id, p_actor_id,
    p_object_key, p_mime_type, expiry, audience, audience);
  return jsonb_build_object('message',to_jsonb(sent),'duplicate',false);
end;
$$;
revoke all on function public.chat_create_blink(uuid,uuid,uuid,uuid,text,text,text) from public, anon, authenticated, service_role;
grant execute on function public.chat_create_blink(uuid,uuid,uuid,uuid,text,text,text) to service_role;

create function public.chat_claim_blink(p_message_id uuid, p_actor_id uuid, p_object_key uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  is_last boolean;
begin
  -- Concurrent claims serialize on this row. A retry must still be in remaining.
  update public.chat_blinks b
    set remaining = array_remove(b.remaining,p_actor_id)
    from public.chat_messages m
    join public.chat_threads t on t.id = m.thread_id and t.organization_id = m.organization_id
      and t.team_id is not distinct from m.team_id and t.archived_at is null
    where b.message_id = p_message_id and b.object_key = p_object_key
      and m.id = b.message_id and m.thread_id = b.thread_id and m.organization_id = b.organization_id
      and m.team_id is not distinct from b.team_id and m.author_id = b.author_id
      and m.deleted_at is null and b.expires_at > clock_timestamp()
      and p_actor_id <> b.author_id and p_actor_id = any(b.recipients) and p_actor_id = any(b.remaining)
      and exists (
        select 1 from app_private.chat_blink_members(b.thread_id,p_actor_id) a
        where a.user_id = p_actor_id and (a.deleted_for_user_at is null or m.created_at > a.deleted_for_user_at)
      )
      and not exists (
        select 1 from public.chat_message_user_states s
        where s.message_id = b.message_id and s.user_id = p_actor_id and s.hidden_at is not null
      )
    returning cardinality(b.remaining) = 0 into is_last;
  return jsonb_build_object('claimed',found,'last',coalesce(is_last,false));
end;
$$;
revoke all on function public.chat_claim_blink(uuid,uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.chat_claim_blink(uuid,uuid,uuid) to service_role;
-- Include abandoned uploads only after the upload / create request has had time
-- to finish. Objects are removed through the Storage API, never via SQL.
create function public.chat_blink_cleanup_keys()
returns table (object_key text)
language sql stable security invoker set search_path = '' as $$
  (select b.object_key::text from public.chat_blinks b
   where b.expires_at <= now() or cardinality(b.remaining) = 0
   order by b.expires_at limit 10)
  union all
  (select o.name from storage.objects o
   where o.bucket_id = 'footballscience-chat-blinks'
     and o.created_at < now() - interval '15 minutes'
     and not exists (select 1 from public.chat_blinks b where b.object_key::text = o.name)
   order by o.created_at limit 5);
$$;
revoke all on function public.chat_blink_cleanup_keys() from public, anon, authenticated, service_role;
grant execute on function public.chat_blink_cleanup_keys() to service_role;
commit;
