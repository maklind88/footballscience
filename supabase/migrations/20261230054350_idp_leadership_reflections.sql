-- Explicit Staff responsibility for new Leadership threads. Older conversations
-- keep their original readers even if the goal is later edited or reassigned.
begin;
set local lock_timeout = '5s';

create table app_private.idp_leadership_assignments (
  organization_id uuid not null,
  team_id uuid not null,
  user_id uuid not null,
  primary key (organization_id,team_id),
  foreign key (team_id,organization_id) references public.platform_teams(id,organization_id) on delete cascade
);
alter table app_private.idp_leadership_assignments enable row level security;
revoke all on app_private.idp_leadership_assignments from public, anon, authenticated, service_role;
grant select on app_private.idp_leadership_assignments to service_role;

-- Only seed the verified Courage membership. No role or profile changes.
insert into app_private.idp_leadership_assignments (organization_id,team_id,user_id)
select distinct m.organization_id,m.team_id,m.user_id
from public.platform_memberships m
where m.team_id = 'ef2027cd-d710-4387-afe8-5264af8b56ec'
  and m.user_id = 'f83d4f30-76b6-40ee-9a74-69602200dc45'
  and m.status = 'active' and m.deleted_at is null and m.relationship = 'staff'
  and m.scope = 'team' and m.role = 'performance';

-- Never infer authority from the display name, title or department alone.
create function app_private.idp_leadership_head_id(p_organization_id uuid,p_team_id uuid)
returns uuid language sql stable security invoker set search_path = '' as $$
  select a.user_id
  from app_private.idp_leadership_assignments a
  join public.platform_teams t on (t.organization_id,t.id) = (a.organization_id,a.team_id)
  join public.platform_organizations o on o.id = a.organization_id
  join public.platform_user_profiles p on p.user_id = a.user_id
  where (a.organization_id,a.team_id) = (p_organization_id,p_team_id)
    and o.status = 'active' and o.deleted_at is null and o.metadata->>'legacyOrganization' = 'football-science-live'
    and t.status = 'active' and t.deleted_at is null and t.metadata->>'legacyTeamId' = 'team-north-carolina-courage'
    and p.status = 'active' and p.deleted_at is null and p.title = 'Head of Leadership'
    and (p.primary_team_id is null or p.primary_team_id = a.team_id)
    and (p.primary_organization_id is null or p.primary_organization_id = a.organization_id)
    and exists (
      select 1 from public.platform_memberships m
      where (m.organization_id,m.team_id,m.user_id) = (a.organization_id,a.team_id,a.user_id)
        and m.relationship = 'staff' and m.scope = 'team' and m.role = 'performance'
        and m.status = 'active' and m.deleted_at is null
    );
$$;

create function public.is_idp_leadership_head(p_actor_id uuid,p_organization_id uuid,p_team_id uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select coalesce(p_actor_id = app_private.idp_leadership_head_id(p_organization_id,p_team_id)
    and coalesce((select auth.uid()), p_actor_id) = p_actor_id, false);
$$;

create function app_private.idp_leadership_staff_name(p_user_id text,p_org uuid,p_team uuid)
returns text language sql stable security invoker set search_path = '' as $$
  select btrim(p.display_name) from public.platform_user_profiles p
  where p.user_id::text = lower(p_user_id) and p.status = 'active' and p.deleted_at is null
    and char_length(btrim(p.display_name)) between 1 and 180 and p.display_name not like '%@%'
    and (p.user_id = app_private.idp_leadership_head_id(p_org,p_team)
      or app_private.leaderboard_actor_has_role(p.user_id,p_org,p_team,array['admin','club-admin','team-admin','coach']));
$$;

create function app_private.idp_leadership_coach(p_organization_id uuid,p_team_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('name',btrim(p.display_name),'role',p.title)
  from public.platform_user_profiles p
  where p.user_id = app_private.idp_leadership_head_id(p_organization_id,p_team_id)
    and char_length(btrim(p.display_name)) between 1 and 180 and p.display_name not like '%@%';
$$;

alter table app_private.player_idp_feedback add column leadership boolean not null default false;
create function app_private.active_idp_leadership_thread(f app_private.player_idp_feedback)
returns boolean language sql stable security invoker set search_path = '' as $$
  select f.leadership and exists (
    select 1 from public.performance_player_accounts a
    where (a.organization_id,a.team_id,a.player_id,a.user_id) =
      (f.organization_id,f.team_id,f.player_id,f.author_user_id)
      and a.linked_at <= f.created_at and a.revoked_at is null and a.demo_until is null
      and app_private.performance_eligible_account(a.user_id)
  );
$$;
revoke all on function app_private.active_idp_leadership_thread(app_private.player_idp_feedback)
  from public,anon,authenticated,service_role;
grant execute on function app_private.active_idp_leadership_thread(app_private.player_idp_feedback) to service_role;
alter table public.idp_player_shared_items
  add column reflection_prompt text check (kind = 'goal' and char_length(reflection_prompt) <= 400 or reflection_prompt is null),
  add column focus_is_leadership boolean not null default false check (kind = 'focus' or not focus_is_leadership);

-- Recover classification only from matching source revisions. An unpublished
-- draft cannot turn a previously ordinary goal into a Leadership assignment.
update public.idp_player_shared_items item set focus_is_leadership = true
from public.idp_focuses f
where item.published and item.kind = 'focus' and f.category = 'Leadership'
  and (item.source_id,item.player_id,item.source_version) = (f.id,f.player_id,f.row_version)
  and f.organization_id = 'club-ncc' and f.team_id = 'team-ncc-first' and f.deleted_at is null;

-- Capture exactly the reviewed source version for both INSERT and UPSERT.
create function app_private.snapshot_idp_leadership()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.published and new.kind = 'focus' then
    select f.category = 'Leadership' into strict new.focus_is_leadership from public.idp_focuses f
    where (f.id,f.player_id,f.row_version) = (new.source_id,new.player_id,new.source_version)
      and f.organization_id = 'club-ncc' and f.team_id = 'team-ncc-first' and f.deleted_at is null;
  elsif new.published and new.kind = 'goal' then
    new.goal_is_leadership := new.goal_is_leadership or exists (
      select 1 from public.idp_player_shared_items i
      where (i.organization_id,i.team_id,i.player_id,i.source_id) =
        (new.organization_id,new.team_id,new.player_id,new.focus_id)
        and i.kind = 'focus' and i.published and i.focus_is_leadership
    );
    new.reflection_prompt := null;
    if new.goal_is_leadership then
      select case when jsonb_typeof(g.metadata->'reflectionPrompt') = 'string'
        then nullif(btrim(g.metadata->>'reflectionPrompt'),'') end into strict new.reflection_prompt
      from public.idp_development_goals g
      where (g.id,g.player_id,g.row_version) = (new.source_id,new.player_id,new.source_version)
        and g.organization_id = 'club-ncc' and g.team_id = 'team-ncc-first' and g.deleted_at is null;
    end if;
  end if;
  return new;
end;
$$;
create trigger idp_leadership_publication before insert or update of revision
  on public.idp_player_shared_items for each row execute function app_private.snapshot_idp_leadership();

-- Public API entry points are exclusively for the authenticated application server.
revoke all on function app_private.idp_leadership_head_id(uuid,uuid),
  public.is_idp_leadership_head(uuid,uuid,uuid), app_private.idp_leadership_staff_name(text,uuid,uuid),
  app_private.idp_leadership_coach(uuid,uuid), app_private.snapshot_idp_leadership()
  from public,anon,authenticated,service_role;
grant execute on function app_private.idp_leadership_head_id(uuid,uuid),
  public.is_idp_leadership_head(uuid,uuid,uuid), app_private.idp_leadership_staff_name(text,uuid,uuid),
  app_private.idp_leadership_coach(uuid,uuid), app_private.snapshot_idp_leadership() to service_role;


create or replace function app_private.read_idp_player_sharing(p_organization_id uuid, p_team_id uuid, p_player_id text)
returns jsonb language sql stable security invoker
set search_path = '' as $$
  with recorded as (
    select *
    from public.idp_player_shared_items item
    where (item.organization_id, item.team_id, item.player_id) = (p_organization_id, p_team_id, p_player_id)
  ), valid as (
    select item.* from recorded item
    where item.published and exists (
      select 1 from app_private.idp_player_share_source(item.player_id, item.kind, item.source_id)
    )
  ), active_focuses as (
    select item.source_id, item.published_at,
      case focus.focus_level when 'main' then 1 when 'secondary' then 2 else 3 end as priority,
      jsonb_build_object('id', item.source_id, 'title', item.title, 'description', item.description,
        'nextStep', item.next_step, 'publishedAt', item.published_at, 'focusLevel', focus.focus_level,
        'isLeadership', item.focus_is_leadership) as card
    from valid item
    join public.idp_focuses focus on focus.id = item.source_id and focus.player_id = item.player_id
    where item.kind = 'focus'
  ), visible_records as (
    select item.*
    from valid item
    where item.kind <> 'focus' and (item.standalone or item.focus_id is null
      or item.focus_id in (select source_id from active_focuses))
  ), assigned_goals as (
    select item.*, (item.goal_is_leadership or exists (
      select 1 from active_focuses f where f.source_id = item.focus_id and f.card->>'isLeadership' = 'true'
    )) as leadership
    from visible_records item where kind = 'goal' order by published_at desc, source_id limit 48
  ), assigned_coach as (
    select name.display_name
    from public.idp_profiles idp
    join public.platform_user_profiles staff on staff.user_id =
      case when idp.primary_owner_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        then idp.primary_owner_id::uuid end
    cross join lateral (
      select coalesce(nullif(btrim(staff.display_name), ''), nullif(btrim(concat_ws(' ', staff.first_name, staff.last_name)), ''))
        as display_name
    ) name
    where idp.organization_id = 'club-ncc' and idp.team_id = 'team-ncc-first' and idp.player_id = p_player_id
      and idp.deleted_at is null and idp.status <> 'archived' and staff.status = 'active' and staff.deleted_at is null
      and name.display_name not like '%@%'
      and app_private.leaderboard_actor_has_role(staff.user_id, p_organization_id, p_team_id,
        array['admin', 'club-admin', 'team-admin', 'coach'])
  )
  select jsonb_build_object(
    'useLegacyFocus', not exists (select 1 from recorded where kind = 'focus'),
    'coach', (select jsonb_build_object('name', display_name) from assigned_coach limit 1),
    'focus', (select card - 'focusLevel' - 'isLeadership' from active_focuses order by priority, published_at desc, source_id limit 1),
    'focuses', coalesce((select jsonb_agg(card order by priority, published_at desc, source_id)
      from active_focuses), '[]'::jsonb),
    'goals', coalesce((
      select jsonb_agg(jsonb_build_object('id', goal.source_id, 'focusId', goal.focus_id,
        'title', goal.title, 'description', goal.description, 'dueOn', goal.due_on, 'publishedAt', goal.published_at,
        'isLeadership', goal.leadership, 'revision', goal.revision, 'playerSeenAt', receipt.seen_at)
        || case when goal.leadership then jsonb_strip_nulls(jsonb_build_object(
          'leadershipCoach', app_private.idp_leadership_coach(p_organization_id,p_team_id),
          'assignedBy', case when creator.display_name is not null then jsonb_build_object('name',creator.display_name) end,
          'reflectionPrompt', goal.reflection_prompt
        )) else '{}'::jsonb end
        order by goal.published_at desc, goal.source_id)
      from assigned_goals goal
      left join lateral (
        select app_private.idp_leadership_staff_name(g.created_by,p_organization_id,p_team_id) as display_name
        from public.idp_development_goals g
        where goal.leadership and (g.id,g.player_id) = (goal.source_id,goal.player_id)
          and g.organization_id = 'club-ncc' and g.team_id = 'team-ncc-first' and g.deleted_at is null
      ) creator on true
      left join app_private.player_idp_goal_reads receipt
        on (receipt.organization_id, receipt.team_id, receipt.player_id, receipt.source_id, receipt.revision) =
          (goal.organization_id, goal.team_id, goal.player_id, goal.source_id, goal.revision)
    ), '[]'::jsonb),
    'observations', coalesce((
      select jsonb_agg(jsonb_build_object('id', observation.source_id,
        'focusId', case when observation.standalone then null else observation.focus_id end,
        'title', observation.title, 'description', observation.description, 'observedAt', observation.observed_at,
        'publishedAt', observation.published_at, 'revision', observation.revision, 'playerSeenAt', receipt.seen_at)
        order by observation.observed_at desc, observation.source_id)
      from (select * from visible_records where kind = 'observation'
        order by observed_at desc, source_id limit 48) observation
      left join app_private.player_idp_observation_reads receipt
        on (receipt.organization_id, receipt.team_id, receipt.player_id, receipt.source_id, receipt.revision) =
          (observation.organization_id, observation.team_id, observation.player_id, observation.source_id, observation.revision)
    ), '[]'::jsonb)
  );
$$;

create or replace function app_private.idp_reflection_entry(f app_private.player_idp_feedback, with_receipt boolean)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', f.feedback_id, 'message', f.message, 'createdAt', f.created_at,
    'leadership', nullif(f.leadership,false),
    -- A later ordinary goal published with the same ID must not supply its
    -- title to a historical Leadership conversation.
    'context', case when f.leadership then
      f.context || coalesce((
        select jsonb_build_object('available',true,'title',card->>'title')
        from jsonb_array_elements(app_private.read_idp_player_sharing(
          f.organization_id,f.team_id,f.player_id)->'goals') card
        where card->>'id'=f.context->>'goalId' and card->>'isLeadership'='true'
      ),'{"available":false}'::jsonb)
    else app_private.idp_reflection_context(f.organization_id, f.team_id, f.player_id, f.context)
      - (case when not with_receipt and f.context->>'kind' = 'video' then array['title'] else array[]::text[] end) end,
    'staffSeenAt', case when with_receipt then (
      select min(receipt.card_seen_at) from app_private.staff_idp_feedback_reads receipt
      where (receipt.organization_id, receipt.team_id, receipt.player_id, receipt.feedback_id) =
        (f.organization_id, f.team_id, f.player_id, f.feedback_id)
    ) end,
    'replies', (
      select jsonb_agg(jsonb_build_object('id', reply_id, 'message', message, 'author', author, 'createdAt', created_at,
        'authorName', case when f.leadership and author = 'coach' then
          app_private.idp_leadership_staff_name(author_user_id::text,f.organization_id,f.team_id) end)
        order by created_at, reply_id)
      from app_private.idp_feedback_replies
      where (organization_id, team_id, player_id, feedback_id) = (f.organization_id, f.team_id, f.player_id, f.feedback_id)
    )
  ));
$$;

create or replace function public.read_staff_player_idp_feedback(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_player_id text
) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  head boolean := public.is_idp_leadership_head(p_actor_id,p_organization_id,p_team_id);
begin
  if not head then
    perform app_private.assert_staff_idp_receipt_scope(p_actor_id,p_organization_id,p_team_id,p_player_id);
  end if;
  return coalesce((
    select jsonb_agg(app_private.idp_reflection_entry(recent.row_data, false)
      order by recent.activity desc, recent.id desc)
    from (
      select f as row_data, coalesce(f.last_reply_at,f.created_at) as activity, f.feedback_id as id
      from app_private.player_idp_feedback f
      where (f.organization_id, f.team_id, f.player_id) = (p_organization_id, p_team_id, p_player_id)
        and (not head or app_private.active_idp_leadership_thread(f))
      order by activity desc, id desc limit 50
    ) recent
  ), '[]'::jsonb);
end;
$$;

create or replace function app_private.save_idp_reflection(
  p_actor uuid, p_player text, p_id uuid, p_message text, ctx jsonb, p_parent uuid, p_org uuid, p_team uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  staff boolean := p_org is not null or p_team is not null;
  head boolean := staff and public.is_idp_leadership_head(p_actor,p_org,p_team);
  is_leadership boolean := false;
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
  if staff and not head then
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
    if thread.author_user_id is distinct from binding.user_id or (head and not thread.leadership)
      or (thread.leadership and not app_private.active_idp_leadership_thread(thread)) then return missing; end if;
    if not staff and thread.leadership and app_private.idp_leadership_coach(p_org,p_team) is null then return missing; end if;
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
          -- Classify from the same published card the player can actually see.
          select (goal->>'isLeadership')::boolean into is_leadership
          from jsonb_array_elements(app_private.read_idp_player_sharing(p_org,p_team,p_player)->'goals') goal
          where goal->>'id' = ctx->>'goalId';
          if is_leadership is null or (is_leadership and app_private.idp_leadership_coach(p_org,p_team) is null)
            then return missing; end if;
        elsif ctx - 'kind' - 'weekStart' <> '{}' then return invalid; end if;
      else return invalid; end if;
      if (app_private.idp_reflection_context(p_org,p_team,p_player,ctx)->>'available') is distinct from 'true'
        then return missing; end if;
    end if;
    insert into app_private.player_idp_feedback (organization_id,team_id,player_id,feedback_id,author_user_id,message,context,leadership)
    values (p_org,p_team,p_player,p_id,p_actor,p_message,ctx,is_leadership) returning * into thread;
  end if;
  return jsonb_build_object('state','saved','entry',app_private.idp_reflection_entry(thread,not staff));
exception when datetime_field_overflow or invalid_datetime_format then return invalid;
end;
$$;

create or replace function public.staff_player_idp_feedback_has_unread(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_player_id text, p_seen_ids uuid[]
) returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  head boolean := public.is_idp_leadership_head(p_actor_id,p_organization_id,p_team_id);
begin
  if not head then
    perform app_private.assert_staff_idp_receipt_scope(p_actor_id,p_organization_id,p_team_id,p_player_id);
  end if;
  if cardinality(p_seen_ids) > 50 then
    raise exception 'Invalid feedback receipt.' using errcode = '22023';
  end if;
  if p_seen_ids is not null then
    insert into app_private.staff_idp_feedback_reads as receipt
      (organization_id,team_id,player_id,reader_user_id,feedback_id)
    select organization_id,team_id,player_id,p_actor_id,feedback_id from app_private.player_idp_feedback f
    where (organization_id,team_id,player_id) = (p_organization_id,p_team_id,p_player_id)
      and feedback_id = any(p_seen_ids) and (not head or app_private.active_idp_leadership_thread(f))
    order by feedback_id
    on conflict (organization_id,team_id,player_id,reader_user_id,feedback_id)
      do update set read_at = greatest(receipt.read_at,excluded.read_at);
  end if;
  return exists (
    select 1 from (
      select feedback_id, last_player_reply_at from app_private.player_idp_feedback f
      where (organization_id,team_id,player_id) = (p_organization_id,p_team_id,p_player_id)
        and leadership = head and (not head or app_private.active_idp_leadership_thread(f))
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
    and feedback_id = any(p_seen_ids) and card_seen_at is null
    and (not public.is_idp_leadership_head(p_actor_id,p_organization_id,p_team_id)
         or feedback_id in (select f.feedback_id from app_private.player_idp_feedback f
           where (f.organization_id,f.team_id,f.player_id) = (p_organization_id,p_team_id,p_player_id)
             and app_private.active_idp_leadership_thread(f)));
  return unread;
end;
$$;

create or replace function app_private.staff_can_receive_player_feedback_push(p_user_id uuid, p_organization_id uuid, p_team_id uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select public.is_idp_leadership_head(p_user_id,p_organization_id,p_team_id) or exists (
    select 1 from public.platform_user_profiles profile
    join public.platform_teams team on (team.id, team.organization_id) = (p_team_id, p_organization_id)
    join public.platform_organizations organization on organization.id = team.organization_id
    where profile.user_id = p_user_id and profile.status = 'active' and profile.deleted_at is null
      and team.status = 'active' and team.deleted_at is null
      and organization.status = 'active' and organization.deleted_at is null
      and team.metadata ->> 'legacyTeamId' = 'team-north-carolina-courage'
      and organization.metadata ->> 'legacyOrganization' = 'football-science-live'
      and app_private.leaderboard_actor_has_role(p_user_id, p_organization_id, p_team_id,
        array['admin', 'club-admin', 'team-admin', 'coach'])
  );
$$;

create or replace function public.claim_staff_player_feedback_push(p_limit integer)
returns table (id uuid, lease_token uuid) language sql security invoker set search_path = '' as $$
  with candidate as (
    select device.subscription_id, feedback.organization_id, feedback.team_id, feedback.player_id, feedback.feedback_id
    from app_private.staff_feedback_push_devices device
    join public.chat_push_subscriptions subscription on (subscription.id, subscription.user_id) = (device.subscription_id, device.user_id)
    join app_private.player_idp_feedback feedback on (feedback.organization_id, feedback.team_id) = (device.organization_id, device.team_id)
    left join app_private.staff_feedback_push_deliveries previous on
      (previous.subscription_id, previous.organization_id, previous.team_id, previous.player_id, previous.feedback_id) =
      (device.subscription_id, feedback.organization_id, feedback.team_id, feedback.player_id, feedback.feedback_id)
    where device.enabled and subscription.enabled and subscription.revoked_at is null and subscription.permission = 'granted'
      and feedback.created_at > greatest(device.enabled_at, statement_timestamp() - interval '1 day')
      and feedback.author_user_id <> device.user_id
      and (previous.id is null or (previous.status = 'pending' and previous.attempts < 5 and previous.next_attempt_at <= statement_timestamp()))
      and app_private.staff_can_receive_player_feedback_push(device.user_id, device.organization_id, device.team_id)
      and case when feedback.leadership then
        public.is_idp_leadership_head(device.user_id,feedback.organization_id,feedback.team_id)
        and app_private.active_idp_leadership_thread(feedback)
      else
        app_private.leaderboard_actor_has_role(device.user_id,feedback.organization_id,feedback.team_id,
          array['admin','club-admin','team-admin','coach'])
        and app_private.staff_is_assigned_idp_feedback_coach(
          device.user_id,feedback.organization_id,feedback.team_id,feedback.player_id)
      end
    order by feedback.created_at, device.subscription_id, feedback.organization_id, feedback.team_id, feedback.player_id, feedback.feedback_id
    limit least(20, greatest(0, coalesce(p_limit, 0)))
  )
  insert into app_private.staff_feedback_push_deliveries as delivery
    (subscription_id, organization_id, team_id, player_id, feedback_id, lease_token, next_attempt_at)
  select subscription_id, organization_id, team_id, player_id, feedback_id, gen_random_uuid(),
    statement_timestamp() + interval '2 minutes' from candidate
  on conflict (subscription_id, organization_id, team_id, player_id, feedback_id) do update
    set attempts = delivery.attempts + 1, lease_token = excluded.lease_token, next_attempt_at = excluded.next_attempt_at
    where delivery.status = 'pending' and delivery.attempts < 5 and delivery.next_attempt_at <= statement_timestamp()
  returning delivery.id, delivery.lease_token;
$$;

create or replace function public.read_staff_player_feedback_push_target(p_delivery_id uuid, p_lease_token uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('endpoint', subscription.endpoint, 'keys',
    jsonb_build_object('p256dh', subscription.p256dh_key, 'auth', subscription.auth_key))
  from app_private.staff_feedback_push_deliveries delivery
  join app_private.staff_feedback_push_devices device using (subscription_id, organization_id, team_id)
  join public.chat_push_subscriptions subscription on (subscription.id, subscription.user_id) = (device.subscription_id, device.user_id)
  join app_private.player_idp_feedback feedback on
    (feedback.organization_id, feedback.team_id, feedback.player_id, feedback.feedback_id) =
    (delivery.organization_id, delivery.team_id, delivery.player_id, delivery.feedback_id)
  where delivery.id = p_delivery_id and delivery.lease_token = p_lease_token and delivery.status = 'pending'
    and delivery.next_attempt_at > statement_timestamp()
    and device.enabled and subscription.enabled and subscription.revoked_at is null and subscription.permission = 'granted'
    and feedback.created_at > greatest(device.enabled_at, statement_timestamp() - interval '1 day')
    and feedback.author_user_id <> device.user_id
    and app_private.staff_can_receive_player_feedback_push(device.user_id, device.organization_id, device.team_id)
    and case when feedback.leadership then
        public.is_idp_leadership_head(device.user_id,feedback.organization_id,feedback.team_id)
        and app_private.active_idp_leadership_thread(feedback)
      else
        app_private.leaderboard_actor_has_role(device.user_id,feedback.organization_id,feedback.team_id,
          array['admin','club-admin','team-admin','coach'])
        and app_private.staff_is_assigned_idp_feedback_coach(
          device.user_id,feedback.organization_id,feedback.team_id,feedback.player_id)
      end;
$$;

commit;
