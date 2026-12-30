-- The IDP source is legacy team scoped. Never resolve it from an arbitrary team.
begin;
set local lock_timeout = '5s';

create function app_private.may_manage_leadership(p_actor_id uuid, p_organization_id uuid, p_team_id uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1 from public.platform_teams t
    join public.platform_organizations o on o.id=t.organization_id
    where (t.organization_id,t.id)=(p_organization_id,p_team_id)
      and t.metadata->>'legacyTeamId'='team-north-carolina-courage'
      and o.metadata->>'legacyOrganization'='football-science-live'
      and t.status='active' and t.deleted_at is null and o.status='active' and o.deleted_at is null
      and (public.is_idp_leadership_head(p_actor_id,p_organization_id,p_team_id)
        or app_private.leaderboard_actor_has_role(p_actor_id,p_organization_id,p_team_id,
          array['admin','club-admin','team-admin','coach']))
  );
$$;

-- Return only goal data and activity indicators. Reading the list must never
-- acknowledge an unseen message or expose the body of any reflection.
create function public.read_idp_leadership_dashboard(p_actor_id uuid,p_organization_id uuid,p_team_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  if not app_private.may_manage_leadership(p_actor_id,p_organization_id,p_team_id) then return null; end if;
  return jsonb_build_object('coach',app_private.idp_leadership_coach(p_organization_id,p_team_id),
    'goals',coalesce((
    select jsonb_agg(jsonb_build_object(
      'playerId',g.player_id,'id',g.id,'title',g.title,'description',coalesce(g.description,''),
      'reflectionPrompt',left(g.metadata->>'reflectionPrompt',400),'rowVersion',g.row_version,
      'publishedRevision',coalesce(s.revision,0),'shared',coalesce(s.published,false),
      'latestReflection',r.summary) order by g.updated_at desc,g.id)
    from public.idp_development_goals g
    join public.idp_profiles p on (p.id,p.player_id,p.organization_id,p.team_id)=(g.profile_id,g.player_id,g.organization_id,g.team_id)
    left join public.idp_player_shared_items s on (s.organization_id,s.team_id,s.player_id,s.kind,s.source_id)=
      (p_organization_id,p_team_id,g.player_id,'goal',g.id)
    left join lateral (
      select jsonb_build_object('id',f.feedback_id,
        'staffSeenAt',case when rd.read_at>=coalesce(f.last_player_reply_at,f.created_at) then rd.read_at end,
        'hasCoachReply',exists(select 1 from app_private.idp_feedback_replies a
          where (a.organization_id,a.team_id,a.player_id,a.feedback_id)=(f.organization_id,f.team_id,f.player_id,f.feedback_id)
            and a.author='coach' and a.created_at>=coalesce(f.last_player_reply_at,f.created_at))
      ) summary
      from app_private.player_idp_feedback f
      left join app_private.staff_idp_feedback_reads rd on
        (rd.organization_id,rd.team_id,rd.player_id,rd.feedback_id,rd.reader_user_id)=
        (f.organization_id,f.team_id,f.player_id,f.feedback_id,p_actor_id)
      where (f.organization_id,f.team_id,f.player_id)=(p_organization_id,p_team_id,g.player_id)
        and f.leadership and f.context->>'goalId'=g.id::text
        and exists (select 1 from public.performance_player_accounts a where
          (a.organization_id,a.team_id,a.player_id,a.user_id)=(f.organization_id,f.team_id,f.player_id,f.author_user_id)
          and a.revoked_at is null and a.demo_until is null and a.linked_at<=f.created_at)
      order by coalesce(f.last_player_reply_at,f.created_at) desc limit 1
    ) r on true
    where g.organization_id='club-ncc' and g.team_id='team-ncc-first'
      and g.deleted_at is null and p.deleted_at is null and p.status<>'archived' and g.status<>'archived'
      and (g.goal_role='leadership' or g.category='Leadership' or exists (
        select 1 from public.idp_focuses l where l.id=g.focus_id and l.player_id=g.player_id
          and l.organization_id=g.organization_id and l.team_id=g.team_id and l.deleted_at is null and l.category='Leadership'))
  ),'[]'::jsonb));
end;
$$;

-- Atomically save the individual instruction, reviewed publication and audit.
-- No generic IDP write is granted to the head of Leadership.
create function public.save_idp_leadership_goal(p_actor_id uuid,p_organization_id uuid,p_team_id uuid,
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
        and g.player_id=p_player_id and g.profile_id=profile.id and g.deleted_at is null and g.status<>'archived'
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

-- A stale card can never post into ordinary Feedback in the interval between
-- selecting the recipient and submitting. An exception unwinds the inner write.
create function public.submit_player_leadership_reflection(p_user_id uuid,p_player_id text,
  p_feedback_id uuid,p_message text,p_context jsonb,p_parent_id uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  result jsonb;
begin
  if p_parent_id is not null or p_context->>'kind' is distinct from 'goal' then return '{"state":"invalid"}'; end if;
  result := public.submit_player_idp_reflection(p_user_id,p_player_id,p_feedback_id,p_message,p_context,null);
  if result->>'state'='saved' and result#>>'{entry,leadership}' is distinct from 'true' then
    raise exception 'Leadership assignment changed' using errcode='P2001';
  end if;
  return result;
exception when sqlstate 'P2001' then return '{"state":"missing"}';
end;
$$;
revoke all on function public.submit_player_leadership_reflection(uuid,text,uuid,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.submit_player_leadership_reflection(uuid,text,uuid,text,jsonb,uuid) to service_role;

-- No reflection text, user IDs of staff or personal data are sent in push alerts.
create function public.recent_idp_leadership_replies(p_users uuid[],p_since timestamptz,p_until timestamptz)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('playerId',u,'goalId',g,'publishedAt',t)),'[]'::jsonb)
  from (
    select distinct on (a.user_id) a.user_id u, f.context->>'goalId' g, r.created_at t
    from public.performance_player_accounts a
    join app_private.player_idp_feedback f on (f.organization_id,f.team_id,f.player_id,f.author_user_id)=
      (a.organization_id,a.team_id,a.player_id,a.user_id)
    join app_private.idp_feedback_replies r on (r.organization_id,r.team_id,r.player_id,r.feedback_id)=
      (f.organization_id,f.team_id,f.player_id,f.feedback_id)
    where cardinality(p_users) between 1 and 32 and a.user_id=any(p_users)
      and a.revoked_at is null and a.demo_until is null and a.linked_at<=f.created_at
      and f.leadership and r.author='coach' and r.created_at between p_since and p_until
      and app_private.performance_eligible_account(a.user_id)
      and exists (select 1 from jsonb_array_elements(app_private.read_idp_player_sharing(
        f.organization_id,f.team_id,f.player_id)->'goals') b where b->>'id'=f.context->>'goalId' and b->>'isLeadership'='true')
    order by a.user_id,r.created_at desc
  ) latest;
$$;

create function public.unread_idp_leadership_players(p_actor_id uuid,p_organization_id uuid,p_team_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(distinct f.player_id),'[]'::jsonb)
  from app_private.player_idp_feedback f
  join public.performance_player_accounts a on (a.organization_id,a.team_id,a.player_id,a.user_id)=
    (f.organization_id,f.team_id,f.player_id,f.author_user_id)
  where (f.organization_id,f.team_id)=(p_organization_id,p_team_id)
    and public.is_idp_leadership_head(p_actor_id,p_organization_id,p_team_id)
    and f.leadership and a.revoked_at is null and a.demo_until is null and a.linked_at<=f.created_at
    and not exists(select 1 from app_private.staff_idp_feedback_reads d
      where (d.organization_id,d.team_id,d.player_id,d.feedback_id,d.reader_user_id)=
        (f.organization_id,f.team_id,f.player_id,f.feedback_id,p_actor_id)
        and d.read_at>=coalesce(f.last_player_reply_at,f.created_at));
$$;

revoke all on function app_private.may_manage_leadership(uuid,uuid,uuid),
  public.read_idp_leadership_dashboard(uuid,uuid,uuid),
  public.save_idp_leadership_goal(uuid,uuid,uuid,text,uuid,int,int,text,text,text,boolean),
  public.recent_idp_leadership_replies(uuid[],timestamptz,timestamptz),
  public.unread_idp_leadership_players(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function app_private.may_manage_leadership(uuid,uuid,uuid),
  public.read_idp_leadership_dashboard(uuid,uuid,uuid),
  public.save_idp_leadership_goal(uuid,uuid,uuid,text,uuid,int,int,text,text,text,boolean),
  public.recent_idp_leadership_replies(uuid[],timestamptz,timestamptz),
  public.unread_idp_leadership_players(uuid,uuid,uuid) to service_role;
commit;
