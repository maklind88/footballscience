-- Keep nutrition_staff_snapshot and nutrition_player_week as the single authority
-- for identity, scope, writes, publication versions and locking.
begin;
set local lock_timeout = '5s';

-- Null = first publication (including pre-migration plans). Zero = a changed
-- publication before the first message. The chat itself stays append-only.
alter table app_private.nutrition_weeks add column updated_through integer;

create function app_private.nutrition_track_republication()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
  -- Legacy plans use the full week implicitly. Studio writes those dates
  -- explicitly even on an otherwise identical share.
  full_week jsonb := jsonb_build_array(old.monday,old.monday+6);
begin
  if old.record->'live' is null or new.record->'live' is null then
    new.updated_through := null;
  elsif new.publication is distinct from old.publication and
        (new.record->'live' is distinct from old.record->'live'
         or coalesce(new.record->'range',full_week) is distinct from coalesce(old.record->'range',full_week)) then
    new.updated_through := jsonb_array_length(coalesce(new.record->'chat','[]'::jsonb));
  else
    new.updated_through := old.updated_through;
  end if;
  return new;
end;
$$;

revoke all on function app_private.nutrition_track_republication() from public,anon,authenticated,service_role;
create trigger nutrition_track_republication before update on app_private.nutrition_weeks
  for each row execute function app_private.nutrition_track_republication();

create function public.nutrition_staff_updates(
  p_actor uuid,p_role text,p_team uuid default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  access_scope jsonb;
  rev bigint;
  requests jsonb;
begin
  access_scope := public.nutrition_staff_snapshot(p_actor,p_role,p_team,true);
  -- Read the team revision and pending requests in the same snapshot. The
  -- bell needs no names, meal details, message text or unpublished plans.
  select c.revision,
    (select jsonb_agg(jsonb_build_object(
       'playerId',w.player_id,'week',to_char(w.monday,'YYYY-MM-DD'),
       'date',w.record #>> '{chat,-1,n}','number',jsonb_array_length(w.record->'chat')
     ) order by w.updated_at desc,w.player_id,w.monday)
     from app_private.nutrition_weeks w
     where w.team_id=c.team_id and w.record ? 'live'
       and w.record->'pending'='true'::jsonb and w.record #>> '{chat,-1,type}'='Adjustment')
    into rev,requests from app_private.nutrition_club c
    where c.team_id=(access_scope->>'teamId')::uuid;
  return jsonb_build_object('actorId',access_scope->'actorId','teamId',access_scope->'teamId',
    'version',coalesce(rev,0),'rows',coalesce(requests,'[]'::jsonb));
end;
$$;

create function public.nutrition_player_week_status(
  p_actor uuid,p_org uuid,p_team uuid,p_player text,p_week date,p_change jsonb default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  result jsonb;
  through_count integer;
begin
  result := public.nutrition_player_week(p_actor,p_org,p_team,p_player,p_week,p_change);
  if jsonb_typeof(result->'plan')='object' then
    select w.updated_through into through_count from app_private.nutrition_weeks w
      where w.team_id=p_team and w.player_id=p_player and w.monday=p_week
        and w.publication=(result #>> '{plan,version}')::uuid;
    -- Avoid combining a stale plan with the status of a newer publication.
    if not found then raise sqlstate '40001'; end if;
    result := jsonb_set(result,'{plan}',(result->'plan') || jsonb_build_object(
      'updated',through_count is not null and (result #>> '{plan,ack}')='false',
      'updatedThrough',coalesce(through_count,0)));
  end if;
  return result;
end;
$$;

revoke all on function public.nutrition_staff_updates(uuid,text,uuid),
  public.nutrition_player_week_status(uuid,uuid,uuid,text,date,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.nutrition_staff_updates(uuid,text,uuid),
  public.nutrition_player_week_status(uuid,uuid,uuid,text,date,jsonb) to service_role;
commit;
