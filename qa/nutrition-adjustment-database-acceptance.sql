-- Empty local test database only. Exercise the original writer and both new
-- projections as service_role, without creating any persistent player data.
begin;
set local plpgsql.check_asserts = on;
set local statement_timeout = '30s';
do $$
declare
  org uuid := gen_random_uuid();
  team uuid := gen_random_uuid();
  other_team uuid := gen_random_uuid();
  staff uuid := gen_random_uuid();
  player uuid := gen_random_uuid();
  week date := '2027-01-04';
  caller text;
  state jsonb;
  doc jsonb;
  reply jsonb := '{"n":"2027-01-05","type":"Reply","text":"Private reply"}';
  initial jsonb := '[{"1":["12:00","Club","First meal","","",""]},{},{},{},{},{},{}]';
  changed jsonb := jsonb_set(initial,'{0,1,2}','"New meal"');
  token text;
begin
  if exists (select from public.platform_teams where metadata->>'legacyTeamId'='team-north-carolina-courage') then
    raise exception 'Use an empty local database for Nutrition fixtures';
  end if;
  foreach caller in array array['anon','authenticated','service_role'] loop
    assert has_function_privilege(caller,'public.nutrition_staff_updates(uuid,text,uuid)','EXECUTE') = (caller='service_role');
    assert has_function_privilege(caller,'public.nutrition_player_week_status(uuid,uuid,uuid,text,date,jsonb)','EXECUTE') = (caller='service_role');
    assert not has_function_privilege(caller,'app_private.nutrition_track_republication()','EXECUTE');
  end loop;
  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data)
    values (staff,'staff@example.invalid',now(),'{"role":"performance"}'),
           (player,'player@example.invalid',now(),'{"role":"guest"}');
  insert into public.platform_organizations(id,name,slug,metadata)
    values(org,'Nutrition QA','nutrition-qa','{"legacyOrganization":"football-science-live"}');
  insert into public.platform_teams(id,organization_id,name,slug,metadata) values
    (team,org,'Nutrition QA','nutrition-qa','{"legacyTeamId":"team-north-carolina-courage"}'),
    (other_team,org,'Other','other','{}');
  insert into public.platform_memberships(organization_id,team_id,user_id,scope,role)
    values(org,team,staff,'team','performance');
  insert into public.performance_player_accounts(organization_id,team_id,player_id,user_id,linked_by)
    values(org,team,'a',player,staff);
  insert into app_private.nutrition_staff(team_id,user_id,required_role) values(team,staff,'performance');
  insert into app_private.nutrition_club(team_id,updated_by) values(other_team,staff);
  insert into app_private.nutrition_weeks(team_id,player_id,monday,record,updated_by)
    values(other_team,'a',week,'{"live":[{}],"pending":true,"chat":[{"type":"Adjustment","n":"2027-01-04"}]}',staff);

  set local role service_role;
  begin
    perform public.nutrition_staff_updates(staff,'performance',other_team);
    raise exception 'Other team exposed';
  exception when insufficient_privilege then null; end;
  begin
    perform public.nutrition_player_week_status(player,org,team,'b',week);
    raise exception 'Other player exposed';
  exception when insufficient_privilege then null; end;
  assert public.nutrition_staff_updates(staff,'performance') =
    jsonb_build_object('actorId',staff,'teamId',team,'version',0,'rows','[]'::jsonb);
  assert public.nutrition_player_week_status(player,org,team,'a',week) =
    public.nutrition_player_week(player,org,team,'a',week);

  doc := jsonb_build_object('p','{}'::jsonb,'plans',jsonb_build_object(
    'a/2027-01-04',jsonb_build_object('live',initial),
    'a/2027-01-11',jsonb_build_object('draft',initial)));
  perform public.nutrition_staff_snapshot(staff,'performance',team,false,0,doc);
  state := public.nutrition_player_week_status(player,org,team,'a',week);
  assert state->'plan' @> '{"updated":false,"updatedThrough":0,"ack":false}';
  assert public.nutrition_player_week_status(player,org,team,'a',week+7)->'plan' = 'null'::jsonb;
  token := state #>> '{plan,version}';
  state := public.nutrition_player_week_status(player,org,team,'a',week,
    jsonb_build_object('action','ack','version',token));
  assert state->'plan' @> '{"ack":true,"updated":false}';
  state := public.nutrition_player_week_status(player,org,team,'a',week,
    jsonb_build_object('action','adjustment','version',token,'date','2027-01-05','text','Private request'));
  assert public.nutrition_staff_updates(staff,'performance',team) =
    jsonb_build_object('actorId',staff,'teamId',team,'version',3,
      'rows','[{"playerId":"a","date":"2027-01-05","week":"2027-01-04","number":1}]'::jsonb);

  doc := public.nutrition_staff_snapshot(staff,'performance',team)->'data';
  doc := jsonb_set(doc,'{plans,a/2027-01-04,range}','["2027-01-04","2027-01-10"]');
  doc := jsonb_set(doc,'{plans,a/2027-01-04,chat,1}',reply);
  doc := jsonb_set(doc,'{plans,a/2027-01-04,pending}','false');
  doc := jsonb_set(doc,'{plans,a/2027-01-11,live}',initial);
  perform public.nutrition_staff_snapshot(staff,'performance',team,false,3,doc);
  assert public.nutrition_staff_updates(staff,'performance')->'rows' = '[]'::jsonb;
  assert public.nutrition_player_week_status(player,org,team,'a',week)->'plan' @> '{"updated":false,"updatedThrough":0}';
  assert public.nutrition_player_week_status(player,org,team,'a',week+7)->'plan' @> '{"updated":false,"updatedThrough":0}';

  doc := jsonb_set(doc,'{plans,a/2027-01-04,live}',changed);
  doc := jsonb_set(doc,'{plans,a/2027-01-04,ack}','false');
  doc := jsonb_set(doc,'{plans,a/2027-01-11,live}',changed);
  perform public.nutrition_staff_snapshot(staff,'performance',team,false,4,doc);
  assert public.nutrition_player_week_status(player,org,team,'a',week+7)->'plan' @> '{"updated":true,"updatedThrough":0}';
  state := public.nutrition_player_week_status(player,org,team,'a',week);
  assert state->'plan' @> '{"updated":true,"updatedThrough":2,"ack":false}';
  assert state #> '{plan,changes}' = '[{"offset":0,"slot":1,"beforeTime":"12:00"}]'::jsonb;
  assert (state #>> '{plan,version}') <> token;
  begin
    perform public.nutrition_player_week_status(player,org,team,'a',week,
      jsonb_build_object('action','ack','version',token));
    raise exception 'Stale receipt accepted';
  exception when serialization_failure then null; end;
  token := state #>> '{plan,version}';
  state := public.nutrition_player_week_status(player,org,team,'a',week,
    jsonb_build_object('action','question','version',token,'date','2027-01-05','text','Private question'));
  assert state->'plan' @> '{"updated":true,"updatedThrough":2}';
  assert public.nutrition_staff_updates(staff,'performance')->'rows' = '[]'::jsonb;
  state := public.nutrition_player_week_status(player,org,team,'a',week,
    jsonb_build_object('action','ack','version',token));
  assert state->'plan' @> '{"ack":true,"updated":false,"updatedThrough":2}';
  assert public.nutrition_player_week(player,org,team,'a',week) =
    state #- '{plan,updated}' #- '{plan,updatedThrough}';
  doc := public.nutrition_staff_snapshot(staff,'performance',team)->'data';
  doc := jsonb_set(doc,'{plans,a/2027-01-04,resolved}','[0]');
  perform public.nutrition_staff_snapshot(staff,'performance',team,false,
    (public.nutrition_staff_snapshot(staff,'performance',team)->>'version')::bigint,doc);
  state := public.nutrition_player_week_status(player,org,team,'a',week);
  assert state->'resolved'='[0]'::jsonb;
  assert not (state->'plan' ? 'changes');
  assert not (public.nutrition_player_week_status(player,org,team,'a',week+7) ? 'resolved');
end;
$$;
rollback;
