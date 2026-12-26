-- Optional display model at submission. Existing reports, coordinates and grants are unchanged.
-- Same validator as 20261203153015, extending only the top-level field allowlist.
create or replace function app_private.valid_wellness_body_report(p_report jsonb)
returns boolean language plpgsql immutable strict security invoker set search_path = '' as $$
declare
  item jsonb;
  point jsonb;
  optional record;
  coordinate text;
  region text;
  chosen_id text;
  previous_id text;
  ids text[] := '{}';
  previous_ids text[] := '{}';
  uuid_pattern constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';
begin
  if jsonb_typeof(p_report) <> 'object' or octet_length(p_report::text) > 24576
    or not (p_report ?& array['version','mapVersion','mode','sensations'])
    or (p_report - array['version','mapVersion','mode','sensations','modelVariant']) <> '{}'::jsonb
    or (p_report ? 'modelVariant' and coalesce(p_report ->> 'modelVariant', '') not in ('female','neutral'))
    or p_report -> 'version' is distinct from '1'::jsonb
    or p_report ->> 'mapVersion' is distinct from 'athlete-v1'
    or jsonb_typeof(p_report -> 'sensations') <> 'array' then
    return false;
  end if;
  if p_report ->> 'mode' = 'none' then return jsonb_array_length(p_report -> 'sensations') = 0; end if;
  if p_report ->> 'mode' is distinct from 'reported'
    or jsonb_array_length(p_report -> 'sensations') not between 1 and 16 then return false; end if;

  for item in select value from jsonb_array_elements(p_report -> 'sensations') loop
    if jsonb_typeof(item) <> 'object'
      or not (item ?& array['id','region','view','type','intensity'])
      or (item - array['id','region','view','type','intensity','point','onset','development','triggers',
        'impact','note','previousId','status']) <> '{}'::jsonb
      or jsonb_typeof(item -> 'id') <> 'string'
      or coalesce(item ->> 'id', '') !~ uuid_pattern
      or coalesce(item ->> 'view', '') <> all (array['front','back','left','right'])
      or coalesce(item ->> 'type', '') <> all (array[
        'soreness','tightness','stiffness','dull-ache','sharp-pain','tenderness','burning','tingling',
        'numbness','swelling','instability','other'])
      or jsonb_typeof(item -> 'intensity') <> 'number'
      or item ->> 'intensity' !~ '^([0-9]|10)$' then
      return false;
    end if;
    region := item ->> 'region';
    if region is null or (
      app_private.canonical_wellness_pain_areas(array[region]) is null
      and region !~ '^(left|right)-(achilles|inner-ankle|outer-ankle|hip-flexor|outer-thigh|inner-thigh|patellar-tendon|inner-knee|outer-knee|upper-trapezius)$'
    ) then return false; end if;

    chosen_id := item ->> 'id';
    if chosen_id = any(ids) then return false; end if;
    ids := array_append(ids, chosen_id);
    if item ? 'previousId' then
      previous_id := item ->> 'previousId';
      if jsonb_typeof(item -> 'previousId') <> 'string' or coalesce(previous_id, '') !~ uuid_pattern
        or previous_id = chosen_id or previous_id = any(previous_ids) then return false; end if;
      previous_ids := array_append(previous_ids, previous_id);
    end if;

    for optional in
      select * from (values
        ('onset', array['today','during-training','after-training','during-match','after-match','existing']),
        ('development', array['better','same','worse']),
        ('impact', array['none','noticeable','slight','significant','unable']),
        ('status', array['new','ongoing','recurrent','resolved'])
      ) as allowed(field, codes)
    loop
      if item ? optional.field and coalesce(item ->> optional.field, '') <> all(optional.codes) then
        return false;
      end if;
    end loop;

    if item ? 'point' then
      point := item -> 'point';
      if jsonb_typeof(point) <> 'object' or not (point ?& array['view','x','y'])
        or (point - array['view','x','y']) <> '{}'::jsonb
        or point ->> 'view' is distinct from item ->> 'view' then return false; end if;
      foreach coordinate in array array['x','y'] loop
        if jsonb_typeof(point -> coordinate) <> 'number' then return false; end if;
        if (point ->> coordinate)::numeric not between 0 and 1
          or (point ->> coordinate)::numeric <> round((point ->> coordinate)::numeric, 4) then return false; end if;
      end loop;
    end if;

    if item ? 'triggers' then
      if jsonb_typeof(item -> 'triggers') <> 'array' then return false; end if;
      if jsonb_array_length(item -> 'triggers') > 11 or exists (
        select 1 from jsonb_array_elements(item -> 'triggers') as trigger(code)
        where coalesce(trigger.code #>> '{}', '') <> all(array[
          'rest','walking','jogging','acceleration','sprinting','deceleration','changing-direction',
          'jumping-landing','passing-shooting','stretching','specific-movement'])
      ) or (select count(distinct value) from jsonb_array_elements(item -> 'triggers'))
        <> jsonb_array_length(item -> 'triggers') then return false; end if;
    end if;

    if item ? 'note' and (jsonb_typeof(item -> 'note') <> 'string'
      or char_length(item ->> 'note') not between 1 and 200
      or item ->> 'note' ~ '[[:cntrl:]]'
      or item ->> 'note' is distinct from btrim(item ->> 'note')) then return false; end if;
  end loop;
  return true;
end;
$$;
