-- Keep the existing writer, permissions and publication boundaries. Store only
-- changed slot coordinates and the former time, never an old meal or note.
begin;
set local lock_timeout = '5s';

alter table app_private.nutrition_weeks add column meal_changes jsonb;

create or replace function app_private.nutrition_track_republication()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
  full_week jsonb := jsonb_build_array(old.monday,old.monday+6);
begin
  if old.record->'live' is null or new.record->'live' is null then
    new.updated_through := null;
    new.meal_changes := null;
  elsif new.publication is distinct from old.publication and
        (new.record->'live' is distinct from old.record->'live'
         or coalesce(new.record->'range',full_week) is distinct from coalesce(old.record->'range',full_week)) then
    new.updated_through := jsonb_array_length(coalesce(new.record->'chat','[]'::jsonb));
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'offset',d, 'slot',s, 'beforeTime',old.record->'live'->d->(s::text)->>0
      )) order by d,s)
      into new.meal_changes
      from generate_series(0,6) days(d) cross join generate_series(0,7) slots(s)
      where old.record->'live'->d->(s::text) is distinct from new.record->'live'->d->(s::text);
  else
    new.updated_through := old.updated_through;
    new.meal_changes := case when new.record->'ack' = 'true'::jsonb then null else old.meal_changes end;
  end if;
  return new;
end;
$$;

create or replace function public.nutrition_player_week_status(
  p_actor uuid,p_org uuid,p_team uuid,p_player text,p_week date,p_change jsonb default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  result jsonb;
  through_count integer;
  changes jsonb;
  resolved jsonb;
begin
  -- The existing RPC validates the account, team, organization and version.
  result := public.nutrition_player_week(p_actor,p_org,p_team,p_player,p_week,p_change);
  if jsonb_typeof(result->'plan')='object' or jsonb_array_length(nullif(result->'conversation','null'::jsonb))>0 then
    select w.updated_through, w.meal_changes, w.record->'resolved'
      into through_count, changes, resolved from app_private.nutrition_weeks w
      where w.team_id=p_team and w.player_id=p_player and w.monday=p_week
        and coalesce(w.record->'chat','[]'::jsonb) = result->'conversation'
        and (case when w.record ? 'live' then w.publication end)
          is not distinct from (result #>> '{plan,version}')::uuid;
    if not found then raise sqlstate '40001'; end if;
    if resolved is not null then result := jsonb_set(result,'{resolved}',resolved); end if;
    if jsonb_typeof(result->'plan')='object' then
      result := jsonb_set(result,'{plan}',(result->'plan') || jsonb_build_object(
        'updated',through_count is not null and (result #>> '{plan,ack}')='false',
        'updatedThrough',coalesce(through_count,0)));
      if changes is not null and result #>> '{plan,updated}'='true' then
        result := jsonb_set(result,'{plan,changes}',changes);
      end if;
    end if;
  end if;
  return result;
end;
$$;

revoke all on function app_private.nutrition_track_republication() from public,anon,authenticated,service_role;
revoke all on function public.nutrition_player_week_status(uuid,uuid,uuid,text,date,jsonb) from public,anon,authenticated;
grant execute on function public.nutrition_player_week_status(uuid,uuid,uuid,text,date,jsonb) to service_role;
commit;
