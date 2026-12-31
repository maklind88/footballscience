-- Empty, fully migrated local PostgreSQL only. Never run against a live team.
begin;
set local plpgsql.check_asserts = on;
set local statement_timeout = '30s';
set local lock_timeout = '5s';
do $$
declare
  org uuid := gen_random_uuid();
  team uuid := gen_random_uuid();
  coach uuid := gen_random_uuid();
  leader uuid := gen_random_uuid();
  colleague uuid := gen_random_uuid();
  player uuid := gen_random_uuid();
  profile uuid := gen_random_uuid();
  goal uuid;
  alternate uuid;
  last_reply uuid := gen_random_uuid();
  thread jsonb;
  version integer;
  revision integer;
  ordinary_goal uuid := gen_random_uuid();
  ordinary_feedback uuid := gen_random_uuid();
  ordinary_ctx jsonb;
  regular uuid := gen_random_uuid();
  feedback uuid := gen_random_uuid();
  saved jsonb;
  card jsonb;
  ctx jsonb;
  actor text;
begin
  if exists (select from public.platform_teams where metadata->>'legacyTeamId'='team-north-carolina-courage') then
    raise exception 'Use an empty local database for Leadership fixtures';
  end if;
  assert (select relrowsecurity from pg_class where oid='app_private.idp_leadership_assignments'::regclass);
  foreach actor in array array['anon','authenticated','service_role'] loop
    assert not has_table_privilege(actor,'app_private.idp_leadership_assignments','INSERT,UPDATE,DELETE');
    assert has_function_privilege(actor,'public.is_idp_leadership_head(uuid,uuid,uuid)','EXECUTE') = (actor='service_role');
    assert has_function_privilege(actor,'public.read_idp_leadership_dashboard(uuid,uuid,uuid)','EXECUTE') = (actor='service_role');
    assert has_function_privilege(actor,'public.submit_player_leadership_reflection(uuid,text,uuid,text,jsonb,uuid)','EXECUTE') = (actor='service_role');
    assert has_function_privilege(actor,'public.read_staff_leadership_feedback(uuid,uuid,uuid,text,uuid)','EXECUTE') = (actor='service_role');
    assert has_function_privilege(actor,'public.read_player_leadership_feedback(uuid,text,uuid)','EXECUTE') = (actor='service_role');
    assert has_function_privilege(actor,'public.pending_idp_leadership_players(uuid,uuid,uuid)','EXECUTE') = (actor='service_role');
    assert has_function_privilege(actor,'public.finish_idp_leadership_goal(uuid,uuid,uuid,text,uuid,integer,integer)','EXECUTE') = (actor='service_role');
    assert has_function_privilege(actor,'app_private.idp_leadership_activity(uuid,uuid,uuid,text,uuid)','EXECUTE') = (actor='service_role');
    assert has_function_privilege(actor,'app_private.idp_visible_goal_cards(uuid,uuid,text)','EXECUTE') = (actor='service_role');
  end loop;

  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data)
    select id,id::text||'@example.invalid',now(),jsonb_build_object('role',role_name)
    from (values (coach,'coach'),(leader,'performance'),(colleague,'performance'),(player,'guest')) u(id,role_name);
  insert into public.platform_organizations(id,name,slug,metadata)
    values (org,'Leadership QA','leadership-qa','{"legacyOrganization":"football-science-live"}');
  insert into public.platform_teams(id,organization_id,name,slug,metadata)
    values (team,org,'Leadership QA','leadership-qa','{"legacyTeamId":"team-north-carolina-courage"}');
  insert into public.platform_memberships(organization_id,team_id,user_id,scope,role)
    values (org,team,leader,'team','performance'),(org,team,colleague,'team','performance'),(org,team,coach,'team','coach');
  insert into public.platform_user_profiles(user_id,display_name,title)
    values (leader,'Example Leader','Head of Leadership'),(colleague,'Another Leader','Head of Leadership'),(coach,'Example Coach','IDP coach');
  insert into public.performance_player_accounts(organization_id,team_id,player_id,user_id,linked_by)
    values (org,team,'test',player,coach);
  insert into public.idp_profiles(id,organization_id,team_id,player_id,primary_owner_id)
    values (profile,'club-ncc','team-ncc-first','test',coach::text);
  insert into app_private.idp_leadership_assignments(organization_id,team_id,user_id) values (org,team,leader);
  set local role service_role;
  assert public.is_idp_leadership_head(leader,org,team);
  assert not public.is_idp_leadership_head(leader,org,gen_random_uuid());
  assert not public.is_idp_leadership_head(colleague,org,team);
  assert public.read_idp_leadership_dashboard(colleague,org,team) is null;
  saved := public.save_idp_leadership_goal(leader,org,team,'test',null,0,0,'Support a teammate',
    'Recognize a recovery run','Who did you encourage?',true);
  assert saved->>'state' = 'saved';
  goal := (saved#>>'{goal,id}')::uuid;
  update public.idp_development_goals set metadata='{"reflectionPrompt":"Unpublished"}',updated_by=coach::text where id=goal;
  card := app_private.read_idp_player_sharing(org,team,'test')#>'{goals,0}';
  assert card#>>'{leadershipCoach,name}' = 'Example Leader';
  assert card#>>'{assignedBy,name}' = 'Example Leader';
  assert card->>'reflectionPrompt' = 'Who did you encourage?';
  ctx := jsonb_build_object('kind','goal','goalId',goal,'weekStart','2026-12-28');
  saved := public.submit_player_leadership_reflection(player,'test',feedback,'I called out the recovery run',ctx,null);
  assert saved->>'state' = 'saved';
  assert saved#>>'{entry,leadership}' = 'true';
  assert saved = public.submit_player_leadership_reflection(player,'test',feedback,'I called out the recovery run',ctx,null);
  assert public.staff_player_idp_feedback_has_unread(leader,org,team,'test',null);
  assert not public.staff_player_idp_feedback_has_unread(coach,org,team,'test',null);
  assert public.unread_idp_leadership_players(leader,org,team) = '["test"]'::jsonb;
  assert public.read_idp_leadership_dashboard(leader,org,team)#>>'{goals,0,latestReflection,id}' = feedback::text;
  saved := public.submit_player_idp_reflection(player,'test',regular,'Ordinary IDP',null,null);
  assert saved->>'state' = 'saved' and not ((saved->'entry') ? 'leadership');
  assert jsonb_array_length(public.read_staff_player_idp_feedback(leader,org,team,'test')) = 1;
  assert jsonb_array_length(public.read_staff_player_idp_feedback(coach,org,team,'test')) = 2;
  assert not public.staff_player_idp_feedback_cards_seen(leader,org,team,'test',array[feedback,regular]);
  assert not exists(select from app_private.staff_idp_feedback_reads where reader_user_id=leader and feedback_id=regular);
  assert public.unread_idp_leadership_players(leader,org,team) = '[]'::jsonb;
  -- Opening the card must not mark it answered. The receipt belongs to this viewer.
  assert public.pending_idp_leadership_players(leader,org,team) = '["test"]'::jsonb;
  assert public.pending_idp_leadership_players(coach,org,team) = '[]'::jsonb;
  assert public.read_staff_leadership_feedback(leader,org,team,'test',goal)#>>'{0,staffSeenAt}' is not null;
  assert public.read_staff_leadership_feedback(coach,org,team,'test',goal)#>>'{0,staffSeenAt}' is null;
  assert public.read_player_leadership_feedback(player,'test',goal)#>>'{0,staffSeenAt}' is not null;
  assert public.read_player_leadership_feedback(player,'other',goal) is null;
  assert public.read_player_leadership_feedback(coach,'test',goal) is null;
  assert public.read_staff_leadership_feedback(leader,org,team,'other',goal) = '[]'::jsonb;
  card := public.read_idp_leadership_dashboard(leader,org,team)#>'{goals,0}';
  assert card->>'needsReplyCount'='1' and card->>'isMain'='true' and card->>'completed'='false';
  assert card#>>'{nextReflection,id}'=feedback::text and card#>>'{nextReflection,staffSeenAt}' is not null;
  version := (card->>'rowVersion')::int;
  revision := (card->>'publishedRevision')::int;
  assert public.finish_idp_leadership_goal(leader,org,team,'test',goal,version,revision)->>'state'='pending';
  assert public.finish_idp_leadership_goal(colleague,org,team,'test',goal,version,revision) is null;
  assert public.finish_idp_leadership_goal(leader,org,gen_random_uuid(),'test',goal,version,revision) is null;
  assert public.finish_idp_leadership_goal(leader,org,team,'other',goal,version,revision)->>'state'='conflict';
  assert public.finish_idp_leadership_goal(leader,org,team,'test',goal,version-1,revision)->>'state'='conflict';
  assert public.finish_idp_leadership_goal(leader,org,team,'test',goal,version,revision+1)->>'state'='conflict';
  saved := public.reply_staff_player_idp_feedback(leader,org,team,'test',regular,gen_random_uuid(),'Wrong thread');
  assert saved->>'state' = 'missing';
  saved := public.reply_staff_player_idp_feedback(leader,org,team,'test',feedback,gen_random_uuid(),'Keep it up');
  assert saved#>>'{entry,replies,0,authorName}' = 'Example Leader';
  assert saved#>>'{entry,leadership}' = 'true';
  assert public.pending_idp_leadership_players(leader,org,team)='[]'::jsonb;
  assert app_private.read_idp_player_sharing(org,team,'test')#>>'{goals,0,latestCoachReplyAt}' =
    saved#>>'{entry,replies,0,createdAt}';
  assert public.recent_idp_leadership_replies(array[player],now()-interval '1 minute',clock_timestamp())#>>'{0,goalId}' = goal::text;
  saved := public.submit_player_idp_reflection(player,'test',gen_random_uuid(),'Thank you',null,feedback);
  assert saved#>>'{entry,leadership}' = 'true';
  assert public.staff_player_idp_feedback_has_unread(leader,org,team,'test',null);
  assert public.pending_idp_leadership_players(leader,org,team)='["test"]'::jsonb;
  assert public.read_staff_leadership_feedback(leader,org,team,'test',goal)#>>'{0,staffSeenAt}' is null;
  -- A stale Leadership card targeting a published ordinary goal must leave no
  -- fallback message. The same key remains usable via the ordinary goal RPC.
  insert into public.idp_development_goals(id,organization_id,team_id,profile_id,player_id,category,title,metric_label)
    values (ordinary_goal,'club-ncc','team-ncc-first',profile,'test','Technical','First touch','Touches');
  perform public.manage_idp_player_sharing(coach,org,team,'test','publish','goal',ordinary_goal,1,0,null,false);
  ordinary_ctx := ctx || jsonb_build_object('goalId',ordinary_goal);
  saved := public.submit_player_leadership_reflection(player,'test',ordinary_feedback,'Wrong destination',ordinary_ctx,null);
  assert saved->>'state' = 'missing';
  assert not exists(select from app_private.player_idp_feedback where feedback_id=ordinary_feedback);
  saved := public.submit_player_idp_reflection(player,'test',ordinary_feedback,'My first touch',ordinary_ctx,null);
  assert saved->>'state' = 'saved' and not ((saved->'entry') ? 'leadership');
  assert saved#>>'{entry,context,goalId}' = ordinary_goal::text;
  assert jsonb_array_length(public.read_staff_player_idp_feedback(leader,org,team,'test')) = 1;
  assert public.read_player_leadership_feedback(player,'test',ordinary_goal) = '[]'::jsonb;
  assert public.read_staff_leadership_feedback(leader,org,team,'test',ordinary_goal) = '[]'::jsonb;
  assert public.finish_idp_leadership_goal(leader,org,team,'test',ordinary_goal,1,1)->>'state'='conflict';

  -- Put the unresolved follow-up outside both ordinary 50-item history pages.
  -- Seed answered threads directly to give each fixture a distinct timestamp.
  reset role;
  with recent as (
    insert into app_private.player_idp_feedback
      (organization_id,team_id,player_id,feedback_id,author_user_id,message,context,leadership,created_at,last_reply_at)
    select org,team,'test',gen_random_uuid(),player,'Later note',ctx,true,clock_timestamp(),clock_timestamp()
    from generate_series(1,51)
    returning feedback_id,last_reply_at
  )
  insert into app_private.idp_feedback_replies
    (organization_id,team_id,player_id,feedback_id,reply_id,author_user_id,author,message,created_at)
    select org,team,'test',feedback_id,gen_random_uuid(),leader,'coach','Answered',last_reply_at from recent;
  set local role service_role;
  card := public.read_idp_leadership_dashboard(leader,org,team)#>'{goals,0}';
  assert card->>'needsReplyCount'='1' and card#>>'{nextReflection,id}'=feedback::text;
  assert card#>>'{latestReflection,hasCoachReply}'='true' and not (card->'nextReflection' ? 'message');
  assert public.pending_idp_leadership_players(leader,org,team)='["test"]'::jsonb;
  thread := public.read_staff_leadership_feedback(leader,org,team,'test',goal);
  assert jsonb_array_length(thread)=50 and thread#>>'{0,id}'=feedback::text;
  thread := public.read_player_leadership_feedback(player,'test',goal);
  assert jsonb_array_length(thread)=50 and thread#>>'{0,message}'='Later note';
  assert public.finish_idp_leadership_goal(leader,org,team,'test',goal,version,revision)->>'state'='pending';
  saved := public.reply_staff_player_idp_feedback(leader,org,team,'test',feedback,last_reply,'Great follow-up');
  assert saved->>'state'='saved';
  assert public.pending_idp_leadership_players(leader,org,team)='[]'::jsonb;

  -- Retain the previous active challenge and promote it when the newest closes.
  saved := public.save_idp_leadership_goal(leader,org,team,'test',null,0,0,'Alternate','Other challenge','',true);
  alternate := (saved#>>'{goal,id}')::uuid;
  update public.idp_player_shared_items set published_at=clock_timestamp() where source_id=goal;
  assert app_private.read_idp_player_sharing(org,team,'test')#>>'{goals,0,isMain}'='true';
  assert public.read_player_leadership_feedback(player,'test',alternate)='[]'::jsonb;
  select g into card from jsonb_array_elements(public.read_idp_leadership_dashboard(leader,org,team)->'goals') g
    where g->>'id'=alternate::text;
  assert card->>'isMain'='false' and card->>'shared'='true' and card->>'needsReplyCount'='0';
  saved := public.finish_idp_leadership_goal(leader,org,team,'test',goal,version,revision);
  assert saved->>'state'='saved' and saved->>'completed'='true' and saved->>'shared'='true';
  assert (saved#>>'{goal,rowVersion}')::int=version+1 and (saved#>>'{goal,publishedRevision}')::int=revision;
  assert public.finish_idp_leadership_goal(leader,org,team,'test',goal,version,revision)->>'state'='conflict';
  assert public.save_idp_leadership_goal(leader,org,team,'test',goal,version+1,revision,'Overwrite','','',true)->>'state'='conflict';
  card := app_private.read_idp_player_sharing(org,team,'test')#>'{goals,0}';
  assert card->>'completed'='true' and card->>'isMain'='false' and card->>'reflectionPrompt'='Who did you encourage?';
  select g into card from jsonb_array_elements(public.read_idp_leadership_dashboard(leader,org,team)->'goals') g
    where g->>'id'=goal::text;
  assert card->>'completed'='true' and card->>'isMain'='false' and card->>'shared'='true';
  assert card#>>'{latestReflection,id}' is not null and card->>'needsReplyCount'='0' and card->>'nextReflection' is null;
  select g into card from jsonb_array_elements(public.read_idp_leadership_dashboard(leader,org,team)->'goals') g
    where g->>'id'=alternate::text;
  assert card->>'isMain'='true';
  select g into card from jsonb_array_elements(app_private.read_idp_player_sharing(org,team,'test')->'goals') g
    where g->>'id'=alternate::text;
  assert card->>'isMain'='true' and not (card ? 'latestCoachReplyAt');
  -- New and older clients keep history but cannot create new messages.
  assert public.read_player_leadership_feedback(player,'test',goal)#>>'{0,replies,2,id}'=last_reply::text;
  assert public.read_staff_leadership_feedback(leader,org,team,'test',goal)#>>'{0,replies,2,id}'=last_reply::text;
  assert public.read_player_idp_feedback(player,'test')#>>'{0,replies,2,id}'=last_reply::text;
  assert public.read_staff_player_idp_feedback(leader,org,team,'test')#>>'{0,replies,2,id}'=last_reply::text;
  assert public.submit_player_leadership_reflection(player,'test',gen_random_uuid(),'Too late',ctx,null)->>'state'='missing';
  assert public.submit_player_idp_reflection(player,'test',gen_random_uuid(),'Too late',ctx,null)->>'state'='missing';
  assert public.submit_player_idp_reflection(player,'test',gen_random_uuid(),'Too late',null,feedback)->>'state'='missing';
  assert public.reply_staff_player_idp_feedback(leader,org,team,'test',feedback,gen_random_uuid(),'Too late')->>'state'='missing';
  assert public.reply_staff_player_idp_feedback(leader,org,team,'test',feedback,last_reply,'Great follow-up')->>'state'='saved';
  assert public.submit_player_leadership_reflection(player,'test',feedback,'I called out the recovery run',ctx,null)->>'state'='saved';
  -- Withdrawal hides even completed cards from both goal-specific endpoints.
  update public.idp_player_shared_items set published=false where source_id=goal;
  assert public.read_player_leadership_feedback(player,'test',goal)='[]'::jsonb;
  assert public.read_staff_leadership_feedback(leader,org,team,'test',goal)='[]'::jsonb;
  update public.idp_player_shared_items set published=true where source_id=goal;
  -- Re-linking even the same account must not expose historical threads or
  -- stale notification activity from the previous binding.
  reset role;
  update public.performance_player_accounts set linked_at=clock_timestamp() where user_id=player;
  set local role service_role;
  assert public.read_player_leadership_feedback(player,'test',goal)='[]'::jsonb;
  assert public.read_staff_leadership_feedback(leader,org,team,'test',goal)='[]'::jsonb;
  card := app_private.read_idp_player_sharing(org,team,'test')#>'{goals,0}';
  assert card->>'id'=goal::text and not (card ? 'latestCoachReplyAt');
  select g into card from jsonb_array_elements(public.read_idp_leadership_dashboard(leader,org,team)->'goals') g
    where g->>'id'=goal::text;
  assert card->>'latestReflection' is null;
  update public.idp_development_goals set status='archived' where id=goal;
  assert not exists (select 1 from jsonb_array_elements(app_private.read_idp_player_sharing(org,team,'test')->'goals') g
    where g->>'id'=goal::text);
  assert not exists (select 1 from jsonb_array_elements(public.read_idp_leadership_dashboard(leader,org,team)->'goals') g
    where g->>'id'=goal::text);
  assert public.read_player_leadership_feedback(player,'test',goal)='[]'::jsonb;
  assert public.read_staff_leadership_feedback(leader,org,team,'test',goal)='[]'::jsonb;
  assert public.read_player_idp_feedback(player,'test')#>>'{0,context,available}'='false';
  ctx := ctx || jsonb_build_object('goalId',alternate);
  reset role;
  update public.platform_memberships set status='paused' where user_id=leader;
  set local role service_role;
  assert public.read_idp_leadership_dashboard(leader,org,team) is null;
  assert app_private.idp_leadership_coach(org,team) is null;
  assert public.pending_idp_leadership_players(leader,org,team)='[]'::jsonb;
  assert public.finish_idp_leadership_goal(leader,org,team,'test',alternate,1,1) is null;
  begin
    perform public.read_staff_leadership_feedback(leader,org,team,'test',goal);
    raise exception 'Revoked user read scoped Leadership';
  exception when insufficient_privilege then null; end;
  saved := public.submit_player_leadership_reflection(player,'test',gen_random_uuid(),'No coach',ctx,null);
  assert saved->>'state' = 'missing';
  begin
    perform public.read_staff_player_idp_feedback(leader,org,team,'test');
    raise exception 'Revoked user read Leadership';
  exception when insufficient_privilege then null; end;
  reset role;
end;
$$;
rollback;
