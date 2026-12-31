-- Preserve the reviewed IDP publications and existing conversation IDs.
-- 'achieved' remains a published goal. Archiving/withdrawal still hides it.
begin;
set local lock_timeout = '5s';


-- Reading and answering are independent. The last player follow-up reopens
-- a thread, even when a coach answered an earlier message on the same card.
create function app_private.idp_leadership_activity(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_player_id text, p_goal_id uuid
) returns table (
  id uuid, player_at timestamptz, activity timestamptz, seen_at timestamptz, coach_at timestamptz, answered boolean
) language sql stable security invoker set search_path = '' as $$
  select f.feedback_id, coalesce(f.last_player_reply_at,f.created_at), coalesce(f.last_reply_at,f.created_at),
    case when rd.read_at>=coalesce(f.last_player_reply_at,f.created_at) then rd.read_at end,
    a.last_coach, coalesce(a.last_coach>=coalesce(f.last_player_reply_at,f.created_at),false)
  from app_private.player_idp_feedback f
  left join app_private.staff_idp_feedback_reads rd on
    (rd.organization_id,rd.team_id,rd.player_id,rd.feedback_id,rd.reader_user_id)=
    (f.organization_id,f.team_id,f.player_id,f.feedback_id,p_actor_id)
  left join lateral (
    select max(r.created_at) last_coach from app_private.idp_feedback_replies r
    where (r.organization_id,r.team_id,r.player_id,r.feedback_id)=(f.organization_id,f.team_id,f.player_id,f.feedback_id)
      and r.author='coach'
  ) a on true
  where (f.organization_id,f.team_id,f.player_id)=(p_organization_id,p_team_id,p_player_id)
    and f.leadership and f.context->>'goalId'=p_goal_id::text and app_private.active_idp_leadership_thread(f);
$$;

-- Use the same visible, reviewed cards for ranking on both clients. The limit
-- is the existing shared-goal limit, applied before Leadership classification.
create function app_private.idp_visible_goal_cards(p_organization_id uuid,p_team_id uuid,p_player_id text)
returns table (item public.idp_player_shared_items, leadership boolean, completed boolean, is_main boolean)
language sql stable security invoker set search_path = '' as $$
  with visible as (
    select s as item, s.published_at, s.source_id,
      (s.goal_is_leadership or coalesce(f.focus_is_leadership,false)) as leadership, g.status='achieved' as completed
    from public.idp_player_shared_items s
    join public.idp_development_goals g on (g.organization_id,g.team_id,g.player_id,g.id)=
      ('club-ncc','team-ncc-first',s.player_id,s.source_id)
    left join public.idp_player_shared_items f on (f.organization_id,f.team_id,f.player_id,f.kind,f.source_id)=
      (s.organization_id,s.team_id,s.player_id,'focus',s.focus_id) and f.published
    where (s.organization_id,s.team_id,s.player_id,s.kind)=(p_organization_id,p_team_id,p_player_id,'goal')
      and s.published and exists (select 1 from app_private.idp_player_share_source(s.player_id,'goal',s.source_id))
      and (s.standalone or s.focus_id is null or exists (select 1 from app_private.idp_player_share_source(f.player_id,'focus',f.source_id)))
    order by s.published_at desc,s.source_id limit 48
  )
  select v.item,v.leadership,v.completed,v.leadership and not v.completed and
    row_number() over (partition by v.leadership,v.completed order by v.published_at desc,v.source_id)=1
  from visible v;
$$;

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
    select (c.item).*, c.leadership, c.completed, c.is_main
    from app_private.idp_visible_goal_cards(p_organization_id,p_team_id,p_player_id) c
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
          'completed', goal.completed, 'isMain', goal.is_main,
          'latestCoachReplyAt', (select max(a.coach_at) from app_private.idp_leadership_activity(
            null,p_organization_id,p_team_id,p_player_id,goal.source_id) a),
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


-- Summaries never contain message text. The next item is the oldest
-- unanswered thread, independent of the 50-card conversation window.
create or replace function public.read_idp_leadership_dashboard(p_actor_id uuid,p_organization_id uuid,p_team_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  if not app_private.may_manage_leadership(p_actor_id,p_organization_id,p_team_id)
    or coalesce((select auth.uid()),p_actor_id) is distinct from p_actor_id then return null; end if;
  return jsonb_build_object('coach',app_private.idp_leadership_coach(p_organization_id,p_team_id),
    'goals',coalesce((
    select jsonb_agg(jsonb_build_object(
      'playerId',g.player_id,'id',g.id,'title',g.title,'description',coalesce(g.description,''),
      'reflectionPrompt',left(g.metadata->>'reflectionPrompt',400),'rowVersion',g.row_version,
      'publishedRevision',coalesce(s.revision,0),'shared',coalesce(c.leadership,false),
      'completed',g.status='achieved','isMain',coalesce(c.is_main,false),
      'needsReplyCount',r.pending,'nextReflection',r.next_ref,'latestReflection',r.latest)
      order by g.updated_at desc,g.id)
    from public.idp_development_goals g
    join public.idp_profiles p on (p.id,p.player_id,p.organization_id,p.team_id)=(g.profile_id,g.player_id,g.organization_id,g.team_id)
    left join public.idp_player_shared_items s on (s.organization_id,s.team_id,s.player_id,s.kind,s.source_id)=
      (p_organization_id,p_team_id,g.player_id,'goal',g.id)
    left join lateral app_private.idp_visible_goal_cards(p_organization_id,p_team_id,g.player_id) c
      on (c.item).source_id=g.id and c.leadership
    left join lateral (
      select count(*) filter (where not c.completed and not a.answered) pending,
        (array_agg(ref.summary order by a.player_at,a.id) filter (where not c.completed and not a.answered))[1] next_ref,
        (array_agg(ref.summary order by a.player_at desc,a.id desc))[1] latest
      from app_private.idp_leadership_activity(p_actor_id,p_organization_id,p_team_id,g.player_id,g.id) a
      cross join lateral (select jsonb_build_object('id',a.id,'staffSeenAt',a.seen_at,'hasCoachReply',a.answered) summary) ref
      where c.leadership
    ) r on true
    where g.organization_id='club-ncc' and g.team_id='team-ncc-first'
      and g.deleted_at is null and p.deleted_at is null and p.status<>'archived' and g.status<>'archived'
      and (g.goal_role='leadership' or g.category='Leadership' or exists (
        select 1 from public.idp_focuses l where l.id=g.focus_id and l.player_id=g.player_id
          and l.organization_id=g.organization_id and l.team_id=g.team_id and l.deleted_at is null and l.category='Leadership'))
  ),'[]'::jsonb));
end;
$$;

create function public.pending_idp_leadership_players(p_actor_id uuid,p_organization_id uuid,p_team_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(distinct g->>'playerId'),'[]'::jsonb)
  from jsonb_array_elements(public.read_idp_leadership_dashboard(p_actor_id,p_organization_id,p_team_id)->'goals') g
  where public.is_idp_leadership_head(p_actor_id,p_organization_id,p_team_id) and (g->>'needsReplyCount')::int>0;
$$;

-- A thread needs only the reviewed title. Avoid reloading all conversations
-- for the player's notification timestamp once for every entry in a page.
create or replace function app_private.idp_reflection_entry(f app_private.player_idp_feedback, with_receipt boolean)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', f.feedback_id, 'message', f.message, 'createdAt', f.created_at,
    'leadership', nullif(f.leadership,false),
    -- A later ordinary goal published with the same ID must not supply its
    -- title to a historical Leadership conversation.
    'context', case when f.leadership then
      f.context || coalesce((
        select jsonb_build_object('available',true,'title',(card.item).title)
        from app_private.idp_visible_goal_cards(f.organization_id,f.team_id,f.player_id) card
        where (card.item).source_id::text=f.context->>'goalId' and card.leadership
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

-- Scope before applying the page size. Unanswered threads stay reachable even
-- when more recent messages in this or other IDP conversations fill the page.
create function public.read_staff_leadership_feedback(
  p_actor_id uuid,p_organization_id uuid,p_team_id uuid,p_player_id text,p_goal_id uuid
) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  if not public.is_idp_leadership_head(p_actor_id,p_organization_id,p_team_id) then
    perform app_private.assert_staff_idp_receipt_scope(p_actor_id,p_organization_id,p_team_id,p_player_id);
  end if;
  if not exists (select 1 from app_private.idp_visible_goal_cards(p_organization_id,p_team_id,p_player_id) c
      where (c.item).source_id=p_goal_id and c.leadership) then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(app_private.idp_reflection_entry(f,false) ||
        jsonb_strip_nulls(jsonb_build_object('staffSeenAt',a.seen_at))
      order by a.answered,a.queue_at,a.activity desc,a.id)
    from (
      select x.*,case when not x.answered then x.player_at end queue_at
      from app_private.idp_leadership_activity(p_actor_id,p_organization_id,p_team_id,p_player_id,p_goal_id) x
      order by x.answered,queue_at,x.activity desc,x.id limit 50
    ) a join app_private.player_idp_feedback f on (f.organization_id,f.team_id,f.player_id,f.feedback_id)=
      (p_organization_id,p_team_id,p_player_id,a.id)
  ),'[]'::jsonb);
end;
$$;

create function public.read_player_leadership_feedback(p_user_id uuid,p_player_id text,p_goal_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  binding record;
begin
  select * into binding from app_private.idp_player_goal_attempt_scope(p_user_id,p_player_id);
  if not found or p_goal_id is null then return null; end if;
  if not exists (select 1 from app_private.idp_visible_goal_cards(binding.organization_id,binding.team_id,p_player_id) c
      where (c.item).source_id=p_goal_id and c.leadership) then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(app_private.idp_reflection_entry(recent.row_data,true)
      order by recent.activity desc,recent.id desc)
    from (
      select f as row_data,coalesce(f.last_reply_at,f.created_at) activity,f.feedback_id id
      from app_private.player_idp_feedback f
      where (f.organization_id,f.team_id,f.player_id,f.author_user_id)=
        (binding.organization_id,binding.team_id,p_player_id,p_user_id)
        and f.leadership and f.context->>'goalId'=p_goal_id::text and app_private.active_idp_leadership_thread(f)
      order by activity desc,id desc limit 50
    ) recent
  ),'[]'::jsonb);
end;
$$;

-- The existing editor must not rewrite a finished challenge, even from a stale client.
create or replace function public.save_idp_leadership_goal(p_actor_id uuid,p_organization_id uuid,p_team_id uuid,
  p_player_id text,p_goal_id uuid,p_version int,p_revision int,p_title text,p_description text,p_prompt text,p_share boolean)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  profile public.idp_profiles%rowtype;
  goal public.idp_development_goals%rowtype;
  item public.idp_player_shared_items%rowtype;
  conflict constant jsonb := '{"state":"conflict"}';
begin
  if not app_private.may_manage_leadership(p_actor_id,p_organization_id,p_team_id) then return null; end if;
  if p_share is null or coalesce(length(btrim(p_title)),0) not between 1 and 180
    or coalesce(length(btrim(p_player_id)),0) not between 1 and 160
    or p_description is null or length(p_description)>1200 or p_prompt is null or length(p_prompt)>400
    or p_version is null or p_revision is null or p_revision<0 or p_version<0
    or ((p_goal_id is null)<>(p_version=0)) then return conflict; end if;
  perform pg_advisory_xact_lock(hashtextextended(
    jsonb_build_array(p_organization_id,p_team_id,p_player_id,'idp-player-sharing')::text,0));
  select * into profile from public.idp_profiles
    where organization_id='club-ncc' and team_id='team-ncc-first' and player_id=p_player_id
      and status<>'archived' and deleted_at is null for share;
  if not found then return '{"state":"no-profile"}'; end if;
  if p_goal_id is not null then
    select * into goal from public.idp_development_goals g
      where g.id=p_goal_id and g.organization_id=profile.organization_id and g.team_id=profile.team_id
        and g.player_id=p_player_id and g.profile_id=profile.id and g.deleted_at is null and g.status not in ('archived','achieved')
        and (g.goal_role='leadership' or g.category='Leadership' or exists (
          select 1 from public.idp_focuses l where l.id=g.focus_id and l.player_id=g.player_id and l.deleted_at is null
            and l.organization_id=g.organization_id and l.team_id=g.team_id and l.category='Leadership'))
      for update;
    if not found or goal.row_version<>p_version then return conflict; end if;
    select * into item from public.idp_player_shared_items s
      where (s.organization_id,s.team_id,s.player_id,s.kind,s.source_id)=(p_organization_id,p_team_id,p_player_id,'goal',goal.id)
      for update;
    if coalesce(item.revision,0)<>p_revision or (item.published and not p_share) then return conflict; end if;
  elsif p_revision<>0 then return conflict;
  end if;
  if p_share then
    if app_private.idp_leadership_coach(p_organization_id,p_team_id) is null then return '{"state":"no-coach"}'; end if;
    perform 1 from public.performance_player_accounts a
      where (a.organization_id,a.team_id,a.player_id)=(p_organization_id,p_team_id,p_player_id)
        and a.revoked_at is null and a.demo_until is null and app_private.performance_eligible_account(a.user_id);
    if not found then return '{"state":"unlinked"}'; end if;
    if goal.focus_id is not null and not (goal.focus_id=any(app_private.idp_player_visible_focus_ids(
        p_organization_id,p_team_id,p_player_id))) then return '{"state":"focus-not-shared"}'; end if;
  end if;
  if p_goal_id is null then
    insert into public.idp_development_goals(organization_id,club_id,team_id,player_id,profile_id,goal_role,
      category,title,description,metric_label,status,metadata,created_by,updated_by)
      values(profile.organization_id,profile.club_id,profile.team_id,p_player_id,profile.id,'leadership',
        'Leadership',p_title,p_description,'Coach observation',case when p_share then 'active' else 'draft' end,
        jsonb_build_object('reflectionPrompt',p_prompt),p_actor_id::text,p_actor_id::text) returning * into goal;
  else
    update public.idp_development_goals set title=p_title,description=p_description,updated_by=p_actor_id::text,
      status=case when status='draft' and p_share then 'active' else status end,
      metadata=metadata||jsonb_build_object('reflectionPrompt',p_prompt)
      where id=p_goal_id and row_version=p_version returning * into goal;
    if not found then return conflict; end if;
  end if;
  if p_share then
    insert into public.idp_player_shared_items as s (organization_id,team_id,player_id,kind,source_id,source_version,
      focus_id,standalone,title,description,next_step,due_on,updated_by,goal_is_leadership)
    values (p_organization_id,p_team_id,p_player_id,'goal',goal.id,goal.row_version,
      goal.focus_id,false,goal.title,goal.description,'',goal.due_on,p_actor_id,true)
    on conflict (organization_id,team_id,player_id,kind,source_id) do update set
      source_version=excluded.source_version,focus_id=excluded.focus_id,title=excluded.title,
      description=excluded.description,due_on=excluded.due_on,published=true,published_at=now(),
      revision=s.revision+1,updated_at=now(),updated_by=p_actor_id,goal_is_leadership=true
    returning * into item;
  end if;
  insert into public.idp_audit_events(organization_id,team_id,player_id,action,entity_type,entity_id,actor_id,changed_fields,after_summary)
    values(profile.organization_id,profile.team_id,p_player_id,
      case when p_goal_id is null then 'development_goal.created' else 'development_goal.updated' end,
      'idp_development_goal',goal.id,p_actor_id::text,array['title','description','reflectionPrompt'],
      jsonb_build_object('leadership',true,'published',p_share,'version',goal.row_version));
  return jsonb_build_object('state','saved','goal',jsonb_build_object('id',goal.id,'rowVersion',goal.row_version,
    'publishedRevision',coalesce(item.revision,0)),'shared',p_share);
end;
$$;


-- Serialize against publication and posting. Do not republish the source row:
-- the published snapshot may intentionally differ from the current draft.
create function public.finish_idp_leadership_goal(
  p_actor_id uuid,p_organization_id uuid,p_team_id uuid,p_player_id text,p_goal_id uuid,p_version int,p_revision int
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  goal public.idp_development_goals%rowtype;
  item public.idp_player_shared_items%rowtype;
  conflict constant jsonb := '{"state":"conflict"}';
begin
  if not app_private.may_manage_leadership(p_actor_id,p_organization_id,p_team_id)
    or coalesce((select auth.uid()),p_actor_id) is distinct from p_actor_id then return null; end if;
  if p_goal_id is null or coalesce(length(btrim(p_player_id)),0) not between 1 and 160
    or coalesce(p_version,0)<1 or coalesce(p_revision,0)<1 then return conflict; end if;
  perform pg_advisory_xact_lock(hashtextextended(
    jsonb_build_array(p_organization_id,p_team_id,p_player_id,'idp-player-sharing')::text,0));
  select g.* into goal from public.idp_development_goals g
  join public.idp_profiles p on (p.id,p.player_id,p.organization_id,p.team_id)=(g.profile_id,g.player_id,g.organization_id,g.team_id)
  where (g.organization_id,g.team_id,g.player_id,g.id,g.row_version)=('club-ncc','team-ncc-first',p_player_id,p_goal_id,p_version)
    and g.deleted_at is null and p.deleted_at is null and p.status<>'archived' and g.status in ('active','at_risk','paused')
    and (g.goal_role='leadership' or g.category='Leadership' or exists (
      select 1 from public.idp_focuses l where l.id=g.focus_id and l.player_id=g.player_id and l.deleted_at is null
        and l.organization_id=g.organization_id and l.team_id=g.team_id and l.category='Leadership'))
  for update of g for share of p;
  if not found then return conflict; end if;
  select * into item from public.idp_player_shared_items s
  where (s.organization_id,s.team_id,s.player_id,s.kind,s.source_id,s.revision)=
    (p_organization_id,p_team_id,p_player_id,'goal',p_goal_id,p_revision) and s.published for update;
  if not found or not exists (select 1 from app_private.idp_visible_goal_cards(p_organization_id,p_team_id,p_player_id) c
      where (c.item).source_id=p_goal_id and c.leadership and not c.completed) then return conflict; end if;
  if exists (select 1 from app_private.idp_leadership_activity(p_actor_id,p_organization_id,p_team_id,p_player_id,p_goal_id) a
      where not a.answered) then return '{"state":"pending"}'; end if;
  update public.idp_development_goals set status='achieved',updated_by=p_actor_id::text
    where id=p_goal_id and row_version=p_version returning * into goal;
  if not found then return conflict; end if;
  insert into public.idp_audit_events(organization_id,team_id,player_id,action,entity_type,entity_id,actor_id,changed_fields,after_summary)
    values(goal.organization_id,goal.team_id,p_player_id,'development_goal.updated','idp_development_goal',
      goal.id,p_actor_id::text,array['status'],jsonb_build_object('leadership',true,'status',goal.status,'version',goal.row_version));
  return jsonb_build_object('state','saved','goal',jsonb_build_object('id',goal.id,'rowVersion',goal.row_version,
    'publishedRevision',item.revision),'shared',true,'completed',true);
end;
$$;

-- Both old and new entry points use this private writer. Keep retrying a
-- previously saved nonce idempotent; only fresh messages require an open card.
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
      if thread.leadership then
        -- Lock the publication before checking completion, like initial reflections.
        perform 1 from public.idp_player_shared_items s where (s.organization_id,s.team_id,s.player_id,s.kind,s.source_id)=
          (p_org,p_team,p_player,'goal',(thread.context->>'goalId')::uuid) for share;
        if not found or not exists (
          select 1 from app_private.idp_visible_goal_cards(p_org,p_team,p_player) c
          where (c.item).source_id::text=thread.context->>'goalId' and c.leadership and not c.completed
        ) then return missing; end if;
      end if;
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
          where goal->>'id' = ctx->>'goalId' and goal->>'completed' is distinct from 'true';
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

revoke all on function app_private.idp_leadership_activity(uuid,uuid,uuid,text,uuid),
  app_private.idp_visible_goal_cards(uuid,uuid,text),
  public.pending_idp_leadership_players(uuid,uuid,uuid),
  public.read_staff_leadership_feedback(uuid,uuid,uuid,text,uuid),
  public.read_player_leadership_feedback(uuid,text,uuid),
  public.finish_idp_leadership_goal(uuid,uuid,uuid,text,uuid,int,int) from public,anon,authenticated,service_role;
grant execute on function app_private.idp_leadership_activity(uuid,uuid,uuid,text,uuid),
  app_private.idp_visible_goal_cards(uuid,uuid,text),
  public.pending_idp_leadership_players(uuid,uuid,uuid),
  public.read_staff_leadership_feedback(uuid,uuid,uuid,text,uuid),
  public.read_player_leadership_feedback(uuid,text,uuid),
  public.finish_idp_leadership_goal(uuid,uuid,uuid,text,uuid,int,int) to service_role;
commit;
