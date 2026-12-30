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
  saved := public.reply_staff_player_idp_feedback(leader,org,team,'test',regular,gen_random_uuid(),'Wrong thread');
  assert saved->>'state' = 'missing';
  saved := public.reply_staff_player_idp_feedback(leader,org,team,'test',feedback,gen_random_uuid(),'Keep it up');
  assert saved#>>'{entry,replies,0,authorName}' = 'Example Leader';
  assert saved#>>'{entry,leadership}' = 'true';
  assert public.recent_idp_leadership_replies(array[player],now()-interval '1 minute',clock_timestamp())#>>'{0,goalId}' = goal::text;
  saved := public.submit_player_idp_reflection(player,'test',gen_random_uuid(),'Thank you',null,feedback);
  assert saved#>>'{entry,leadership}' = 'true';
  assert public.staff_player_idp_feedback_has_unread(leader,org,team,'test',null);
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
  reset role;
  update public.platform_memberships set status='paused' where user_id=leader;
  set local role service_role;
  assert public.read_idp_leadership_dashboard(leader,org,team) is null;
  assert app_private.idp_leadership_coach(org,team) is null;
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
