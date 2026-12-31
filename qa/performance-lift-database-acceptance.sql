-- Run on an empty, migrated local database. All fixtures are synthetic and rolled back.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';
set local plpgsql.check_asserts = on;

do $$
declare
  api text := 'public.performance_lift_access(uuid,uuid,text,date,date,text,jsonb)';
  internal text := 'app_private.performance_lift_access(uuid,uuid,text,date,date,text,jsonb)';
  actor text;
  org uuid := gen_random_uuid();
  team uuid := gen_random_uuid();
  other_team uuid := gen_random_uuid();
  staff uuid := gen_random_uuid();
  coach uuid := gen_random_uuid();
  player uuid := gen_random_uuid();
  teammate uuid := gen_random_uuid();
  today date := (statement_timestamp() at time zone 'America/New_York')::date;
  lift jsonb := jsonb_build_object('id',gen_random_uuid(),'name','Split squat','sets',3,'reps','6 / side',
    'media',jsonb_build_object('kind','youtube','id','QaSample_X1'));
  other_lift jsonb := jsonb_build_object('id',gen_random_uuid(),'name','Calf raise','sets',2,'reps','8','load','20 kg','rest','45 s',
    'media',jsonb_build_object('kind','video','id',gen_random_uuid(),'teamId',team));
  plan jsonb := jsonb_build_object('action','publish','day',today,'revision',0,
    'title','Strength','note',E'First line\nSecond line','exercises',jsonb_build_array(lift,other_lift));
  response jsonb := jsonb_build_object('action','complete','day',today,'revision',2,'exerciseId',other_lift->>'id');
  template jsonb := jsonb_build_object('action','save','title','Power','exercises',plan->'exercises');
  program jsonb;
  bad jsonb;
  result jsonb;
begin
  if exists (select from public.platform_teams where metadata->>'legacyTeamId'='team-north-carolina-courage') then
    raise exception 'Use an empty local database for Lift fixtures';
  end if;
  assert (select relrowsecurity from pg_class where oid='public.performance_lift_sessions'::regclass);
  foreach actor in array array['anon','authenticated','service_role'] loop
    assert not has_table_privilege(actor,'public.performance_lift_sessions','SELECT,INSERT,UPDATE,DELETE');
    assert not has_table_privilege(actor,'public.performance_lift_programs','SELECT,INSERT,UPDATE,DELETE');
    assert has_function_privilege(actor,'public.performance_lift_library(uuid,uuid,jsonb)','EXECUTE') = (actor='service_role');
    assert has_function_privilege(actor,'app_private.performance_lift_library(uuid,uuid,jsonb)','EXECUTE') = (actor='service_role');
    assert has_function_privilege(actor,'app_private.player_archived_lift(uuid,text)','EXECUTE') = (actor='service_role');
    assert has_function_privilege(actor,api,'EXECUTE') = (actor='service_role');
    assert has_function_privilege(actor,internal,'EXECUTE') = (actor='service_role');
    assert not has_function_privilege(actor,'app_private.performance_lift_exercises(jsonb)','EXECUTE');
  end loop;

  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data)
    select id,id::text||'@example.invalid',now(),jsonb_build_object('role',role_name)
    from (values(staff,'performance'),(coach,'coach'),(player,'guest'),(teammate,'guest')) x(id,role_name);
  insert into public.platform_organizations(id,name,slug,metadata)
    values (org,'Lift QA','lift-qa','{"legacyOrganization":"football-science-live"}');
  insert into public.platform_teams(id,organization_id,name,slug,metadata) values
    (team,org,'Lift QA','lift-qa','{"legacyTeamId":"team-north-carolina-courage"}'),
    (other_team,org,'Other','other','{}');
  insert into public.platform_memberships(organization_id,team_id,user_id,scope,role) values
    (org,team,staff,'team','performance'), (org,team,coach,'team','coach'),
    (org,other_team,coach,'team','performance');
  insert into public.performance_player_accounts(organization_id,team_id,player_id,user_id,linked_by)
    values (org,team,'a',player,staff),(org,team,'b',teammate,staff);

  assert (select relrowsecurity from pg_class where oid='public.performance_lift_programs'::regclass);
  set local role service_role;
  begin
    perform public.performance_lift_library(coach,team,template);
    raise exception 'Coach created a program';
  exception when insufficient_privilege then null; end;
  begin
    perform public.performance_lift_library(staff,other_team,'{"action":"list"}');
    raise exception 'Wrong team read';
  exception when insufficient_privilege then null; end;
  begin
    perform public.performance_lift_library(player,team,'{"action":"list"}');
    raise exception 'Player accessed staff programs';
  exception when insufficient_privilege then null; end;
  foreach bad in array array[template || '{"playerId":"a"}', template || '{"exercises":[]}',
    jsonb_set(template,'{exercises,0,done}','true'),jsonb_set(template,'{exercises,1,media,teamId}',to_jsonb(other_team))] loop
    begin
      perform public.performance_lift_library(staff,team,bad);
      raise exception 'Bad program accepted';
    exception when invalid_parameter_value or check_violation then null; end;
  end loop;
  program := public.performance_lift_library(staff,team,template);
  assert program->>'title'='Power' and program#>>'{exercises,1,media,kind}'='video';
  assert public.performance_lift_library(staff,team,template || '{"title":"POWER"}')='{"conflict":true}'::jsonb;
  result := public.performance_lift_library(staff,team,'{"action":"list"}');
  assert result#>'{programs,0,names}'='["Split squat","Calf raise"]'::jsonb;
  assert not (result#>'{programs,0}') ? 'exercises';
  assert public.performance_lift_library(staff,team,jsonb_build_object('action','read','id',program->>'id'))=program;
  assert public.performance_lift_library(staff,team,jsonb_build_object('action','read','id',gen_random_uuid()))='{"missing":true}'::jsonb;
  assert public.performance_lift_access(staff,team,null,today,today,'staff',null)->'sessions'='[]'::jsonb;
  begin
    perform public.performance_lift_access(coach,team,null,today,today,'staff',null);
    raise exception 'Coach or wrong-team membership accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.performance_lift_access(coach,other_team,'a',today,today,'staff',plan);
    raise exception 'Out-of-scope tenant accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.performance_lift_access(player,null,'b',today,today,'player',null);
    raise exception 'Another player accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.performance_lift_access(player,null,null,today,today,'player',null);
    raise exception 'Player roster read accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.performance_lift_access(staff,team,null,today,today+7,'staff',null);
    raise exception 'Staff window too wide';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.performance_lift_access(player,null,'a',today,today+14,'player',null);
    raise exception 'Player window too wide';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.performance_lift_access(player,null,'a',today,today,'player',plan);
    raise exception 'Player attempted to publish';
  exception when invalid_parameter_value then null; end;

  foreach bad in array array[
    jsonb_set(plan,'{exercises,0,media,id}','"bad"'), jsonb_set(plan,'{exercises,1,media,id}','"../file"'),
    jsonb_set(plan,'{exercises,1,media,url}','"injected"'), jsonb_set(plan,'{exercises,0,media}','null'),
    plan - 'revision',plan - 'day',plan - 'exercises',plan || '{"revision":-1}',
    plan || jsonb_build_object('day',today-1),plan || jsonb_build_object('day',today+2),
    plan || '{"exercises":[]}',plan || jsonb_build_object('exercises',jsonb_build_array(lift,lift)),
    jsonb_set(plan,'{exercises,0,done}','true'),jsonb_set(plan,'{exercises,0,sets}','100'),
    jsonb_set(plan,'{exercises,0,reps}','""'),jsonb_set(plan,'{exercises,0,id}','"bad"'),
    jsonb_set(plan,'{exercises,1,note}',to_jsonb(repeat('X',501)))
  ] loop
    begin
      perform public.performance_lift_access(staff,team,'a',today-1,today+1,'staff',bad);
      raise exception 'Malformed session accepted: %',bad;
    exception when invalid_parameter_value then null; end;
  end loop;

  begin
    perform public.performance_lift_access(staff,team,'a',today,today,'staff',
      jsonb_set(plan,'{exercises,1,media,teamId}',to_jsonb(other_team)));
    raise exception 'Other team media accepted';
  exception when check_violation then null; end;
  result := public.performance_lift_access(staff,team,'unlinked',today,today,'staff',plan);
  assert result='{"unlinked":true}'::jsonb;
  result := public.performance_lift_access(staff,team,'unlinked',today,today,'staff',plan || '{"action":"draft"}');
  assert result#>>'{sessions,0,status}'='draft';
  result := public.performance_lift_access(staff,team,'a',today,today+6,'staff',plan || '{"action":"draft"}');
  assert result->>'today'=today::text and jsonb_array_length(result->'sessions')=2;
  assert result#>>'{sessions,0,revision}'='1' and result#>>'{sessions,0,status}'='draft';
  result := public.performance_lift_access(player,null,'a',today,today+13,'player',null);
  assert result->'sessions'='[]'::jsonb, 'Draft exposed';
  result := public.performance_lift_access(staff,team,'a',today,today,'staff',plan);
  assert result='{"conflict":true}'::jsonb, 'Stale publish accepted';
  result := public.performance_lift_access(staff,team,'a',today,today,'staff',plan || '{"revision":1}');
  assert result#>>'{sessions,0,status}'='published' and result#>>'{sessions,0,revision}'='2';
  result := public.performance_lift_access(staff,team,'a',today,today,'staff',plan || '{"action":"draft","revision":2}');
  assert result='{"conflict":true}'::jsonb, 'Publication silently hidden by a draft';
  result := public.performance_lift_access(staff,team,'a',today,today,'staff',plan || '{"revision":2,"title":"Replacement"}');
  assert result='{"conflict":true}'::jsonb, 'Publication replaced without withdrawal';
  result := public.performance_lift_access(staff,team,'b',today,today,'staff',plan);
  assert jsonb_array_length(result->'sessions')=3, 'Staff write did not refresh the roster';
  result := public.performance_lift_access(staff,team,'a',today,today,'staff',null);
  assert jsonb_array_length(result->'sessions')=1;
  result := public.performance_lift_access(player,null,'a',today,today,'player',null);
  assert jsonb_array_length(result->'sessions')=1 and result#>>'{sessions,0,playerId}'='a';
  assert result#>'{sessions,0,exercises,0}'=(lift || '{"load":"","rest":"","note":"","done":false}');
  assert result#>'{sessions,0,exercises,1}'=(other_lift || '{"note":"","done":false}');
  assert not (result#>'{sessions,0}') ?| array['recipient','saved_by','linked_at'];

  foreach bad in array array[
    response || jsonb_build_object('day',today+1),response || jsonb_build_object('day',today-1),
    response || jsonb_build_object('exerciseId',gen_random_uuid()),response || '{"note":"overwrite"}'
  ] loop
    begin
      perform public.performance_lift_access(player,null,'a',today-1,today+1,'player',bad);
      raise exception 'Invalid player change accepted: %',bad;
    exception when invalid_parameter_value then null; end;
  end loop;
  result := public.performance_lift_access(player,null,'a',today,today,'player',response);
  assert result#>>'{sessions,0,exercises,0,done}'='false' and result#>>'{sessions,0,exercises,1,done}'='true';
  assert result#>'{sessions,0,exercises,1,media}'=other_lift->'media';
  assert result#>>'{sessions,0,revision}'='3';
  result := public.performance_lift_access(player,null,'a',today,today,'player',response || '{"action":"undo"}');
  assert result='{"conflict":true}'::jsonb;
  result := public.performance_lift_access(staff,team,'a',today,today,'staff',plan || '{"revision":3}');
  assert result='{"conflict":true}'::jsonb, 'Staff overwrote player response';
  result := public.performance_lift_access(player,null,'a',today,today,'player',response || '{"action":"undo","revision":3}');
  assert result#>>'{sessions,0,exercises,1,done}'='false' and result#>>'{sessions,0,revision}'='4';
  result := public.performance_lift_access(player,null,'a',today,today,'player',response || '{"revision":4}');
  assert result#>>'{sessions,0,revision}'='5';
  result := public.performance_lift_access(staff,team,'a',today,today,'staff',
    jsonb_build_object('day',today,'action','withdraw','revision',5));
  assert result#>>'{sessions,0,status}'='withdrawn' and result#>>'{sessions,0,exercises,1,done}'='true';
  result := public.performance_lift_access(player,null,'a',today,today,'player',null);
  assert result->'sessions'='[]'::jsonb, 'Older publication leaked through withdrawal';
  result := public.performance_lift_access(player,null,'a',today,today,'player',response || '{"revision":6}');
  assert result='{"conflict":true}'::jsonb;
  result := public.performance_lift_access(staff,team,'a',today,today,'staff',plan || '{"revision":6}');
  assert result='{"conflict":true}'::jsonb, 'Withdrawn results erased';

  reset role;
  assert (select count(*) from public.performance_lift_sessions where team_id=team and player_id='a')=6;
  update public.performance_player_accounts set revoked_at=now() where user_id=teammate;
  set local role service_role;
  begin
    perform public.performance_lift_access(teammate,null,'b',today,today,'player',null);
    raise exception 'Revoked account accepted';
  exception when insufficient_privilege then null; end;
  reset role;
  update public.performance_player_accounts set revoked_at=null,linked_at=linked_at+interval '1 second' where user_id=teammate;
  set local role service_role;
  result := public.performance_lift_access(teammate,null,'b',today,today,'player',null);
  assert result->'sessions'='[]'::jsonb, 'Previous link leaked to a new link';
  result := public.performance_lift_access(teammate,null,'b',today,today,'player',response || '{"revision":1}');
  assert result='{"conflict":true}'::jsonb;
  result := public.performance_lift_access(staff,team,'b',today,today,'staff',
    jsonb_build_object('day',today,'action','withdraw','revision',1));
  result := public.performance_lift_access(staff,team,'b',today,today,'staff',plan || '{"revision":2,"title":"New link"}');
  result := public.performance_lift_access(teammate,null,'b',today,today,'player',null);
  assert result#>>'{sessions,0,title}'='New link' and result#>>'{sessions,0,revision}'='3';
  assert not exists (select from app_private.player_archived_lift(player,'a')), 'Withdrawn session included in archive';
  assert not exists (select from app_private.player_archived_lift(teammate,'b')), 'Published session included in archive';
  begin
    perform public.performance_lift_access(teammate,null,'b',today,today,'player',
      jsonb_build_object('action','archive','day',today,'revision',3));
    raise exception 'Player archived a lift';
  exception when invalid_parameter_value then null; end;
  result := public.performance_lift_access(staff,team,'b',today,today,'staff',
    jsonb_build_object('action','archive','day',today,'revision',2));
  assert result='{"conflict":true}'::jsonb, 'Stale archive approved';
  result := public.performance_lift_access(teammate,null,'b',today,today,'player',response || '{"revision":3}');
  assert result#>>'{sessions,0,revision}'='4';
  result := public.performance_lift_access(staff,team,'b',today,today,'staff',
    jsonb_build_object('action','archive','day',today,'revision',4));
  assert result#>>'{sessions,1,status}'='archived' and result#>>'{sessions,1,revision}'='5';
  assert public.performance_lift_access(teammate,null,'b',today,today,'player',null)->'sessions'='[]'::jsonb;
  assert public.performance_lift_access(teammate,null,'b',today,today,'player',response || '{"revision":5}')='{"conflict":true}'::jsonb;
  assert not exists (select from app_private.player_archived_lift(player,'b')), 'Other athlete read archive';
  assert (select detail from app_private.player_archived_lift(teammate,'b'))=jsonb_build_object(
    'module','lift','kind','lift','day',today,'title','New link','completed',1,'planned',2,
    'description',E'Split squat · 3 × 6 / side\nCalf raise · 2 × 8');
  reset role;
  update public.performance_player_accounts set revoked_at=now() where user_id=teammate;
  set local role service_role;
  assert not exists (select from app_private.player_archived_lift(teammate,'b')), 'Revoked account read';
  reset role;
  update public.performance_player_accounts set revoked_at=null,linked_at=linked_at+interval '1 second' where user_id=teammate;
  set local role service_role;
  assert not exists (select from app_private.player_archived_lift(teammate,'b')), 'Archive leaked to new link';
  reset role;
  update public.performance_player_accounts set linked_at=linked_at-interval '1 second' where user_id=teammate;
  set local role service_role;
  assert exists (select from app_private.player_archived_lift(teammate,'b'));
  result := public.performance_lift_access(staff,team,'b',today,today,'staff',
    jsonb_build_object('action','withdraw','day',today,'revision',5));
  assert result#>>'{sessions,1,status}'='withdrawn';
  assert not exists (select from app_private.player_archived_lift(teammate,'b')), 'Withdrawal did not hide archive';
  reset role;
  update auth.users set banned_until=now()+interval '1 day' where id=teammate;
  set local role service_role;
  begin
    perform public.performance_lift_access(teammate,null,'b',today,today,'player',null);
    raise exception 'Ineligible account accepted';
  exception when insufficient_privilege then null; end;
end;
$$;
rollback;
