-- The app issues signed uploads only after the existing Lift staff and Squad checks.
-- No client grants, listing policy, or public read access. Existing revisions stay untouched.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('footballscience-lift-media', 'footballscience-lift-media', false, 52428800,
  array['image/jpeg','image/png','image/webp','video/mp4','video/quicktime','video/webm']);

-- A file belongs to the session team even when the program is copied to a new player.
alter table public.performance_lift_sessions add constraint performance_lift_media_team
  check (not jsonb_path_exists(exercises, '$[*].media.teamId ? (@ != $team)',
    jsonb_build_object('team', team_id))) not valid;

create or replace function app_private.performance_lift_exercises(items jsonb)
returns jsonb language plpgsql immutable security invoker set search_path = '' as $$
declare
  item jsonb;
  media jsonb;
  result jsonb := '[]';
begin
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) not between 1 and 24
    or (select count(distinct x->>'id') from jsonb_array_elements(items) x) <> jsonb_array_length(items)
    then raise invalid_parameter_value; end if;
  for item in select value from jsonb_array_elements(items) loop
    if jsonb_typeof(item) <> 'object' then raise invalid_parameter_value; end if;
    item := '{"load":"","rest":"","note":""}'::jsonb || item;
    if (item - array['id','name','sets','reps','load','rest','note','media']) <> '{}'::jsonb
      or item->>'id' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or jsonb_typeof(item->'name') is distinct from 'string' or btrim(item->>'name')='' or length(item->>'name')>100
      or jsonb_typeof(item->'sets') is distinct from 'number' or item->>'sets' !~ '^[1-9][0-9]?$'
      or jsonb_typeof(item->'reps') is distinct from 'string' or btrim(item->>'reps')='' or length(item->>'reps')>40
      or jsonb_typeof(item->'load') <> 'string' or length(item->>'load')>40
      or jsonb_typeof(item->'rest') <> 'string' or length(item->>'rest')>40
      or jsonb_typeof(item->'note') <> 'string' or length(item->>'note')>500
      then raise invalid_parameter_value; end if;
    if item ? 'media' then
      media := item->'media';
      if jsonb_typeof(media) is distinct from 'object'
        or jsonb_typeof(media->'id') is distinct from 'string'
        or jsonb_typeof(media->'kind') is distinct from 'string' then raise invalid_parameter_value; end if;
      if media->>'kind'='youtube' then
        if media - array['kind','id'] <> '{}'::jsonb or media->>'id' !~ '^[A-Za-z0-9_-]{11}$'
          then raise invalid_parameter_value; end if;
      elsif media->>'kind' in ('image','video') then
        if media - array['kind','id','teamId'] <> '{}'::jsonb
          or jsonb_typeof(media->'teamId') is distinct from 'string'
          or media->>'teamId' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          or media->>'id' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          then raise invalid_parameter_value; end if;
      else raise invalid_parameter_value;
      end if;
    end if;
    result := result || jsonb_build_array(item || '{"done":false}'::jsonb);
  end loop;
  return result;
end;
$$;
revoke all on function app_private.performance_lift_exercises(jsonb) from public, anon, authenticated, service_role;
