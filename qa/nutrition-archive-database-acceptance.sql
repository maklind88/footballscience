-- Empty local test database only. Exercise the production RPCs as service_role.
begin;
set local plpgsql.check_asserts=on;
do $$
declare
  org uuid := gen_random_uuid();
  team uuid := gen_random_uuid();
  staff uuid := gen_random_uuid();
  player uuid := gen_random_uuid();
  week date := '2027-01-04';
  state jsonb;
  doc jsonb;
  current_week jsonb := '{"range":["2027-01-04","2027-01-17"],"live":[{"1":["12:00","Venue","Shared meal","Note","Amount","Alternative"]},{},{},{},{},{},{}]}';
  intent jsonb := '{"action":"archive","week":"2027-01-04","playerId":"a"}';
  caller text;
begin
  if exists(select from public.platform_teams where metadata->>'legacyTeamId'='team-north-carolina-courage')
    then raise exception 'Use an empty local database'; end if;
  foreach caller in array array['anon','authenticated','service_role'] loop
    assert has_function_privilege(caller,'public.nutrition_staff_workspace(uuid,text,uuid,bigint,jsonb,jsonb)','execute')=(caller='service_role');
    assert has_function_privilege(caller,'app_private.player_archived_nutrition(uuid,text)','execute')=(caller='service_role');
  end loop;
  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data)
    values(staff,'staff@example.invalid',now(),'{"role":"performance"}'),(player,'player@example.invalid',now(),'{"role":"guest"}');
  insert into public.platform_organizations(id,name,slug,metadata)
    values(org,'Nutrition QA','nutrition-qa','{"legacyOrganization":"football-science-live"}');
  insert into public.platform_teams(id,organization_id,name,slug,metadata)
    values(team,org,'Nutrition QA','nutrition-qa','{"legacyTeamId":"team-north-carolina-courage"}');
  insert into public.platform_memberships(organization_id,team_id,user_id,scope,role)
    values(org,team,staff,'team','performance');
  insert into public.performance_player_accounts(organization_id,team_id,player_id,user_id,linked_by)
    values(org,team,'a',player,staff);
  insert into app_private.nutrition_staff(team_id,user_id,required_role) values(team,staff,'performance');
  set local role service_role;
  doc := jsonb_build_object('p','{}'::jsonb,'plans',jsonb_build_object(
    'a/2027-01-04',current_week || '{"chat":[{"type":"Question","text":"Private","n":"2027-01-04"}],"pending":true,"reply":true,
      "draft":[{"1":["12:00","Venue","DRAFT","","",""]},{},{},{},{},{},{}]}'::jsonb,
    'a/2027-01-11',current_week,'a/2027-01-18',current_week-'range','b/2027-01-04',current_week));
  perform public.nutrition_staff_workspace(staff,'performance',team,0,doc);
  begin
    perform public.nutrition_staff_workspace(staff,'performance',team,0,null,intent);
    raise exception 'Stale save accepted';
  exception when serialization_failure then null; end;
  begin
    perform public.nutrition_staff_workspace(staff,'performance',team,1,null,intent||'{"playerId":"b"}');
    raise exception 'Unlinked player';
  exception when insufficient_privilege then null; end;
  reset role;
  update app_private.nutrition_weeks set record=record||'{"ack":true}' where monday=week and player_id='a';
  update public.performance_player_accounts set linked_at=now()+interval '1 second' where user_id=player;
  set local role service_role;
  begin
    perform public.nutrition_staff_workspace(staff,'performance',team,1,null,intent);
    raise exception 'Account was linked after publication';
  exception when insufficient_privilege then null; end;
  reset role;
  update public.performance_player_accounts set linked_at=now() where user_id=player;
  set local role service_role;
  state := public.nutrition_staff_workspace(staff,'performance',team,1,null,intent);
  assert state->>'version'='2' and state#>'{archives,0,weeks}'='["2027-01-04","2027-01-11"]'::jsonb;
  assert state#>>'{data,plans,a/2027-01-04,draft,0,1,2}'='DRAFT';
  assert state#>>'{data,plans,a/2027-01-04,chat,0,text}'='Private';
  assert state#>>'{data,plans,a/2027-01-04,pending}'='true';
  assert state#>'{data,plans,a/2027-01-04,reply}' is null;
  assert state#>'{data,plans,a/2027-01-11}' is null;
  assert state#>'{data,plans,a/2027-01-18,live}'=current_week->'live';
  assert state#>'{data,plans,b/2027-01-04}'=current_week;
  assert public.nutrition_player_week_status(player,org,team,'a',week)->'plan'='null'::jsonb;
  assert not exists(select from app_private.player_archived_nutrition(player,'b'));
  assert not exists(select from app_private.player_archived_nutrition(staff,'a'));
  assert (select count(*) from app_private.player_archived_nutrition(player,'a'))=2;
  assert (select detail->>'description' from app_private.player_archived_nutrition(player,'a')
    where detail->>'day'=week::text)='Mon 04 Jan 12:00 · Shared meal';
  reset role;
  update public.performance_player_accounts set linked_at=now()-interval '1 second' where user_id=player;
  set local role service_role;
  assert not exists(select from app_private.player_archived_nutrition(player,'a'));
  reset role;
  update public.performance_player_accounts set linked_at=now() where user_id=player;
  set local role service_role;
  doc := (state->'data') #- '{plans,a/2027-01-18}';
  perform public.nutrition_staff_snapshot(staff,'performance',team,false,2,doc);
  assert (select count(*) from app_private.player_archived_nutrition(player,'a'))=2;
  state := public.nutrition_staff_workspace(staff,'performance',team,3,null,
    intent||jsonb_build_object('action','revoke','id',state#>>'{archives,0,id}'));
  assert state->'archives'='[]'::jsonb;
  assert not exists(select from app_private.player_archived_nutrition(player,'a'));
end;
$$;
rollback;
