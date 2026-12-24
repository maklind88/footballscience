-- A reflection remains a single feedback row, including for Staff's existing
-- assigned-coach notification pipeline. Context contains no URLs or media.
begin;
set local lock_timeout = '5s';

alter table app_private.player_idp_feedback
  add column context jsonb,
  add column last_reply_at timestamptz,
  add column last_player_reply_at timestamptz;

create index player_idp_feedback_video_history on app_private.player_idp_feedback
  (organization_id, team_id, player_id, author_user_id, (context->>'clipId'), (context->>'sharedAt'))
  where context->>'kind' = 'video';

create table app_private.idp_feedback_replies (
  organization_id uuid not null,
  team_id uuid not null,
  player_id text not null,
  feedback_id uuid not null,
  reply_id uuid not null,
  author_user_id uuid not null,
  author text not null check (author in ('player','coach')),
  message text not null check (char_length(message) between 1 and 1200 and message ~ '[^[:space:]]'),
  created_at timestamptz not null default clock_timestamp(),
  primary key (organization_id, team_id, player_id, reply_id),
  foreign key (organization_id, team_id, player_id, feedback_id)
    references app_private.player_idp_feedback(organization_id, team_id, player_id, feedback_id) on delete cascade
);

create index idp_feedback_reply_thread on app_private.idp_feedback_replies
  (organization_id, team_id, player_id, feedback_id, created_at, reply_id);
alter table app_private.idp_feedback_replies enable row level security;
revoke all on app_private.idp_feedback_replies from public, anon, authenticated, service_role;
grant select on app_private.idp_feedback_replies to service_role;

-- The publication ID is the portable asset's ID, not the source clip's ID.
-- Match the player API's ISO millisecond precision and recipient grant. Resolve
-- the current title at read time, so an unpublished item reveals no metadata.
create function app_private.idp_reflection_context(
  p_org uuid, p_team uuid, p_player text, ctx jsonb
) returns jsonb language plpgsql stable strict security invoker set search_path = '' as $$
declare
  label text;
begin
  if ctx->>'kind' = 'week' then return ctx || '{"available":true}'::jsonb; end if;
  if ctx->>'kind' = 'goal' then
    select goal.title into label from jsonb_to_recordset(
      app_private.read_idp_player_sharing(p_org, p_team, p_player)->'goals'
    ) goal(id text, title text) where goal.id = ctx->>'goalId';
  elsif ctx->>'kind' = 'video' then
    select btrim(asset.title) into label
    from public.video_portable_media_assets asset
    join public.video_portable_media_share_targets recipient on
      (recipient.organization_id, recipient.team_id, recipient.asset_id) = (asset.organization_id, asset.team_id, asset.id)
    where asset.id = (ctx->>'clipId')::uuid
      and asset.organization_id = 'club-ncc' and asset.team_id = 'team-ncc-first'
      and asset.status = 'ready' and asset.visibility = 'targets' and btrim(asset.title) <> ''
      and asset.clip_id is not null and asset.export_manifest_id is not null
      and to_char(asset.published_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') = ctx->>'sharedAt'
      and asset.manifest->>'delivery' = 'player-clip'
      and recipient.target_type = 'player' and recipient.target_id = p_player
      and recipient.status = 'active' and recipient.access_level = 'view'
      and case when jsonb_typeof(asset.manifest#>'{range,startMs}') = 'number'
        and jsonb_typeof(asset.manifest#>'{range,endMs}') = 'number'
        and asset.manifest#>>'{range,startMs}' ~ '^[0-9]{1,8}$' and asset.manifest#>>'{range,endMs}' ~ '^[0-9]{1,8}$'
        then (asset.manifest#>>'{range,endMs}')::int <= 86400000
          and (asset.manifest#>>'{range,endMs}')::int - (asset.manifest#>>'{range,startMs}')::int
            between greatest(1000,(ctx->>'offsetMs')::int) and 120000
        else false end;
  end if;
  return ctx || jsonb_strip_nulls(jsonb_build_object('available', label is not null, 'title', label));
end;
$$;

create function app_private.idp_reflection_entry(f app_private.player_idp_feedback, with_receipt boolean)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', f.feedback_id, 'message', f.message, 'createdAt', f.created_at,
    'context', app_private.idp_reflection_context(f.organization_id, f.team_id, f.player_id, f.context)
      - (case when not with_receipt and f.context->>'kind' = 'video' then array['title'] else array[]::text[] end),
    'staffSeenAt', case when with_receipt then (
      select min(receipt.card_seen_at) from app_private.staff_idp_feedback_reads receipt
      where (receipt.organization_id, receipt.team_id, receipt.player_id, receipt.feedback_id) =
        (f.organization_id, f.team_id, f.player_id, f.feedback_id)
    ) end,
    'replies', (
      select jsonb_agg(jsonb_build_object('id', reply_id, 'message', message, 'author', author, 'createdAt', created_at)
        order by created_at, reply_id)
      from app_private.idp_feedback_replies
      where (organization_id, team_id, player_id, feedback_id) = (f.organization_id, f.team_id, f.player_id, f.feedback_id)
    )
  ));
$$;

create function public.read_player_video_reflections(
  p_user_id uuid, p_player_id text, p_clip_id uuid, p_shared_at text
) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  binding record;
begin
  select * into binding from app_private.idp_player_goal_attempt_scope(p_user_id, p_player_id);
  if not found or (p_clip_id is null) <> (p_shared_at is null) then return null; end if;
  return coalesce((
    select jsonb_agg(app_private.idp_reflection_entry(recent.row_data, true)
      order by recent.activity desc, recent.id desc)
    from (
      select f as row_data, coalesce(f.last_reply_at,f.created_at) as activity, f.feedback_id as id
      from app_private.player_idp_feedback f
      where (f.organization_id, f.team_id, f.player_id, f.author_user_id) =
          (binding.organization_id, binding.team_id, p_player_id, p_user_id)
        and (p_clip_id is null or (f.context->>'kind' = 'video' and f.context->>'clipId' = p_clip_id::text
          and f.context->>'sharedAt' = p_shared_at))
      order by activity desc, id desc limit 50
    ) recent
  ), '[]'::jsonb);
end;
$$;

create or replace function public.read_player_idp_feedback(p_user_id uuid, p_player_id text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select public.read_player_video_reflections(p_user_id, p_player_id, null, null);
$$;

create or replace function public.read_staff_player_idp_feedback(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_player_id text
) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  perform app_private.assert_staff_idp_receipt_scope(p_actor_id, p_organization_id, p_team_id, p_player_id);
  return coalesce((
    select jsonb_agg(app_private.idp_reflection_entry(recent.row_data, false)
      order by recent.activity desc, recent.id desc)
    from (
      select f as row_data, coalesce(f.last_reply_at,f.created_at) as activity, f.feedback_id as id
      from app_private.player_idp_feedback f
      where (f.organization_id, f.team_id, f.player_id) = (p_organization_id, p_team_id, p_player_id)
      order by activity desc, id desc limit 50
    ) recent
  ), '[]'::jsonb);
end;
$$;

-- Only the private writer has table DML rights, as in the original feedback
-- writer. A reply attaches to an existing reflection in the same binding and
-- never creates another top-level feedback event.
create function app_private.save_idp_reflection(
  p_actor uuid, p_player text, p_id uuid, p_message text, ctx jsonb, p_parent uuid, p_org uuid, p_team uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  staff boolean := p_org is not null or p_team is not null;
  binding record;
  thread app_private.player_idp_feedback%rowtype;
  reply app_private.idp_feedback_replies%rowtype;
  sender text := case when staff then 'coach' else 'player' end;
  missing constant jsonb := '{"state":"missing"}';
  invalid constant jsonb := '{"state":"invalid"}';
  conflict constant jsonb := '{"state":"conflict"}';
begin
  if p_actor is null or coalesce((select auth.uid()),p_actor) <> p_actor then
    return '{"state":"unavailable"}';
  end if;
  if p_player is null or char_length(p_player) not between 1 and 193 or p_id is null
    or p_message is null or char_length(p_message) not between 1 and 1200 or p_message !~ '[^[:space:]]'
    or (staff and p_parent is null) or p_parent = p_id or (ctx is not null and p_parent is not null)
    then return invalid; end if;
  if staff then
    perform app_private.assert_staff_idp_receipt_scope(p_actor,p_org,p_team,p_player);
  end if;

  -- Serialize this player's writes with account unlinking. A replacement
  -- account cannot join or receive a previous user's conversation.
  select a.organization_id, a.team_id, a.user_id into binding
  from public.performance_player_accounts a
  join public.platform_teams t on (t.id,t.organization_id) = (a.team_id,a.organization_id)
  join public.platform_organizations o on o.id = t.organization_id
  where a.player_id = p_player and a.revoked_at is null and a.demo_until is null
    and ((staff and (a.organization_id,a.team_id) = (p_org,p_team)) or (not staff and a.user_id = p_actor))
    and t.status = 'active' and t.deleted_at is null and t.metadata->>'legacyTeamId' = 'team-north-carolina-courage'
    and o.status = 'active' and o.deleted_at is null and o.metadata->>'legacyOrganization' = 'football-science-live'
  for update of a for share of t,o;
  if not found or not app_private.performance_eligible_account(binding.user_id) then
    return case when staff then missing else '{"state":"unavailable"}'::jsonb end;
  end if;
  p_org := binding.organization_id;
  p_team := binding.team_id;

  select * into thread from app_private.player_idp_feedback
  where (organization_id,team_id,player_id,feedback_id) = (p_org,p_team,p_player,coalesce(p_parent,p_id));
  select * into reply from app_private.idp_feedback_replies
  where (organization_id,team_id,player_id,reply_id) = (p_org,p_team,p_player,p_id);

  if p_parent is not null then
    if thread.author_user_id is distinct from binding.user_id then return missing; end if;
    if reply.reply_id is not null then
      if (reply.feedback_id,reply.author_user_id,reply.author,reply.message) is distinct from (p_parent,p_actor,sender,p_message)
        then return conflict; end if;
    else
      if exists (select 1 from app_private.player_idp_feedback where
          (organization_id,team_id,player_id,feedback_id) = (p_org,p_team,p_player,p_id)) then return conflict; end if;
      insert into app_private.idp_feedback_replies
        (organization_id,team_id,player_id,feedback_id,reply_id,author_user_id,author,message)
      values (p_org,p_team,p_player,p_parent,p_id,p_actor,sender,p_message) returning * into reply;
      update app_private.player_idp_feedback set last_reply_at = reply.created_at,
        last_player_reply_at = case when staff then last_player_reply_at else reply.created_at end
      where (organization_id,team_id,player_id,feedback_id) = (p_org,p_team,p_player,p_parent) returning * into thread;
    end if;
  elsif reply.reply_id is not null then
    return conflict;
  elsif thread.feedback_id is not null then
    if (thread.author_user_id,thread.message,thread.context) is distinct from (p_actor,p_message,ctx)
      then return conflict; end if;
  else
    if ctx is not null then
      if jsonb_typeof(ctx) <> 'object' then return invalid; end if;
      if ctx->>'kind' = 'video' then
        if ctx - 'kind' - 'clipId' - 'sharedAt' - 'offsetMs' <> '{}'
          or coalesce(ctx->>'clipId','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
          or jsonb_typeof(ctx->'offsetMs') is distinct from 'number'
          or (ctx->>'offsetMs') !~ '^[0-9]{1,6}$' then return invalid; end if;
        -- Lock in the same order as revocation. Re-check the grant after waiting.
        perform 1 from public.video_portable_media_assets where id = (ctx->>'clipId')::uuid for share;
        perform 1 from public.video_portable_media_share_targets
        where asset_id = (ctx->>'clipId')::uuid and target_type = 'player' and target_id = p_player
          and status = 'active' for share;
      elsif ctx->>'kind' in ('goal','week') then
        if coalesce(ctx->>'weekStart','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
          or extract(isodow from (ctx->>'weekStart')::date) <> 1 then return invalid; end if;
        if ctx->>'kind' = 'goal' then
          if ctx - 'kind' - 'goalId' - 'weekStart' <> '{}' or coalesce(ctx->>'goalId','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
            then return invalid; end if;
          perform 1 from public.idp_player_shared_items where
            (organization_id,team_id,player_id,kind,source_id) = (p_org,p_team,p_player,'goal',(ctx->>'goalId')::uuid) for share;
        elsif ctx - 'kind' - 'weekStart' <> '{}' then return invalid; end if;
      else return invalid; end if;
      if (app_private.idp_reflection_context(p_org,p_team,p_player,ctx)->>'available') is distinct from 'true'
        then return missing; end if;
    end if;
    insert into app_private.player_idp_feedback (organization_id,team_id,player_id,feedback_id,author_user_id,message,context)
    values (p_org,p_team,p_player,p_id,p_actor,p_message,ctx) returning * into thread;
  end if;
  return jsonb_build_object('state','saved','entry',app_private.idp_reflection_entry(thread,not staff));
exception when datetime_field_overflow or invalid_datetime_format then return invalid;
end;
$$;

create or replace function app_private.submit_player_idp_feedback(
  p_user_id uuid, p_player_id text, p_feedback_id uuid, p_message text
) returns jsonb language sql security invoker set search_path = '' as $$
  select app_private.save_idp_reflection(p_user_id,p_player_id,p_feedback_id,p_message,null,null,null,null);
$$;

create function public.submit_player_idp_reflection(
  p_user_id uuid, p_player_id text, p_feedback_id uuid, p_message text, p_context jsonb, p_parent_id uuid
) returns jsonb language sql security invoker set search_path = '' as $$
  select app_private.save_idp_reflection(p_user_id,p_player_id,p_feedback_id,p_message,p_context,p_parent_id,null,null);
$$;

create function public.reply_staff_player_idp_feedback(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_player_id text, p_parent_id uuid, p_reply_id uuid, p_message text
) returns jsonb language sql security invoker set search_path = '' as $$
  select app_private.save_idp_reflection(p_actor_id,p_player_id,p_reply_id,p_message,null,p_parent_id,p_organization_id,p_team_id)
    where p_organization_id is not null and p_team_id is not null and p_parent_id is not null;
$$;

-- Player follow-ups re-open Staff unread state. The first card_seen_at value,
-- which is the original player-facing receipt, remains immutable.
grant update (read_at) on app_private.staff_idp_feedback_reads to service_role;

create or replace function public.staff_player_idp_feedback_has_unread(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_player_id text, p_seen_ids uuid[]
) returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  perform app_private.assert_staff_idp_receipt_scope(p_actor_id,p_organization_id,p_team_id,p_player_id);
  if cardinality(p_seen_ids) > 50 then
    raise exception 'Invalid feedback receipt.' using errcode = '22023';
  end if;
  if p_seen_ids is not null then
    insert into app_private.staff_idp_feedback_reads as receipt
      (organization_id,team_id,player_id,reader_user_id,feedback_id)
    select organization_id,team_id,player_id,p_actor_id,feedback_id from app_private.player_idp_feedback
    where (organization_id,team_id,player_id) = (p_organization_id,p_team_id,p_player_id)
      and feedback_id = any(p_seen_ids)
    order by feedback_id
    on conflict (organization_id,team_id,player_id,reader_user_id,feedback_id)
      do update set read_at = greatest(receipt.read_at,excluded.read_at);
  end if;
  return exists (
    select 1 from (
      select feedback_id, last_player_reply_at from app_private.player_idp_feedback
      where (organization_id,team_id,player_id) = (p_organization_id,p_team_id,p_player_id)
      order by coalesce(last_reply_at,created_at) desc, feedback_id desc limit 50
    ) recent
    where not exists (
      select 1 from app_private.staff_idp_feedback_reads receipt
      where (receipt.organization_id,receipt.team_id,receipt.player_id,receipt.reader_user_id,receipt.feedback_id)
        = (p_organization_id,p_team_id,p_player_id,p_actor_id,recent.feedback_id)
        and (recent.last_player_reply_at is null or receipt.read_at >= recent.last_player_reply_at)
    )
  );
end;
$$;

create or replace function public.staff_player_idp_feedback_cards_seen(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_player_id text, p_seen_ids uuid[]
) returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  unread boolean;
begin
  if p_seen_ids is null or cardinality(p_seen_ids) not between 1 and 50 or array_position(p_seen_ids,null) is not null then
    raise exception 'Invalid feedback card receipt.' using errcode = '22023';
  end if;
  unread := public.staff_player_idp_feedback_has_unread(p_actor_id,p_organization_id,p_team_id,p_player_id,p_seen_ids);
  update app_private.staff_idp_feedback_reads set card_seen_at = statement_timestamp()
  where (organization_id,team_id,player_id,reader_user_id) = (p_organization_id,p_team_id,p_player_id,p_actor_id)
    and feedback_id = any(p_seen_ids) and card_seen_at is null;
  return unread;
end;
$$;

revoke all on function
  app_private.idp_reflection_context(uuid,uuid,text,jsonb),
  app_private.idp_reflection_entry(app_private.player_idp_feedback,boolean),
  app_private.save_idp_reflection(uuid,text,uuid,text,jsonb,uuid,uuid,uuid),
  public.read_player_video_reflections(uuid,text,uuid,text),
  public.submit_player_idp_reflection(uuid,text,uuid,text,jsonb,uuid),
  public.reply_staff_player_idp_feedback(uuid,uuid,uuid,text,uuid,uuid,text)
  from public, anon, authenticated, service_role;
grant execute on function
  app_private.idp_reflection_context(uuid,uuid,text,jsonb),
  app_private.idp_reflection_entry(app_private.player_idp_feedback,boolean),
  app_private.save_idp_reflection(uuid,text,uuid,text,jsonb,uuid,uuid,uuid),
  public.read_player_video_reflections(uuid,text,uuid,text),
  public.submit_player_idp_reflection(uuid,text,uuid,text,jsonb,uuid),
  public.reply_staff_player_idp_feedback(uuid,uuid,uuid,text,uuid,uuid,text)
  to service_role;

commit;
