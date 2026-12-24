-- Extend session publications only. Existing team, player and legacy access stays unchanged.
set local lock_timeout = '5s';

alter table public.game_model_session_position_focuses
  drop constraint game_model_session_position_focuses_position_id_check,
  add constraint game_model_session_position_focuses_position_id_check
    check (position_id in ('GK','LB','CB','RB','CMF-6','CMF-8','CMF-10','LW','RW','9'));

create or replace function public.save_game_model_session_focus(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid,
  p_activity_id text, p_position_id text, p_expected_revision integer, p_items jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  selected_item jsonb;
  selected_id text;
  selected_revision integer;
  selected_ids text[] := array[]::text[];
  snapshots jsonb := '[]'::jsonb;
  source public.game_model_items;
  saved public.game_model_session_position_focuses;
begin
  if coalesce((select auth.uid()), p_actor_id) is distinct from p_actor_id
    or not app_private.leaderboard_actor_has_role(p_actor_id, p_organization_id, p_team_id,
    array['admin','club-admin','team-admin','coach']) then
    raise exception 'Active Game Model manager membership required.' using errcode = '42501';
  end if;
  if p_activity_id is null or p_activity_id <> btrim(p_activity_id)
    or char_length(p_activity_id) not between 1 and 180 or p_activity_id ~ '[[:cntrl:]]' then
    raise exception 'Choose a training activity.' using errcode = '22023';
  end if;
  if p_position_id is null or p_position_id not in ('GK','LB','CB','RB','CMF-6','CMF-8','CMF-10','LW','RW','9')
    or p_expected_revision is null or p_expected_revision not between 0 and 2147483646
    or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Invalid position focus.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 2 then
    raise exception 'Choose no more than two actions.' using errcode = '22023';
  end if;

  for selected_item in select value from jsonb_array_elements(p_items) with ordinality order by ordinality loop
    selected_id := selected_item ->> 'id';
    if jsonb_typeof(selected_item -> 'id') is distinct from 'string'
      or char_length(selected_id) not between 1 and 180 or selected_id !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
      or selected_id = any(selected_ids)
      or jsonb_typeof(selected_item -> 'revision') is distinct from 'number'
      or (selected_item ->> 'revision') !~ '^[0-9]{1,10}$'
      or (selected_item ->> 'revision')::numeric > 2147483647
      or jsonb_typeof(selected_item -> 'title') is distinct from 'string'
      or char_length(btrim(selected_item ->> 'title')) not between 1 and 180
      or jsonb_typeof(selected_item -> 'when') is distinct from 'string'
      or char_length(btrim(selected_item ->> 'when')) not between 1 and 400 then
      raise exception 'Invalid position focus action.' using errcode = '22023';
    end if;
    selected_revision := (selected_item ->> 'revision')::integer;
    -- Keeper topics are service-resolved seeds, never outfield catalog overrides.
    if p_position_id = 'GK' and (selected_revision <> 0 or selected_id not like 'gk-%') then
      raise exception 'Invalid goalkeeper focus.' using errcode = '22023';
    end if;
    selected_ids := array_append(selected_ids, selected_id);

    select * into source from public.game_model_items
    where (organization_id, team_id, id) = (p_organization_id, p_team_id, selected_id)
    for share;
    -- A revision-zero seed has no database row. The Game Model server resolves
    -- it from its bundled catalog before calling this service-only function.
    if (selected_revision = 0 and found)
      or (selected_revision > 0 and (not found or source.revision <> selected_revision
        or source.kind <> 'individual-action' or source.archived or not p_position_id = any(source.position_ids)
        or source.title is distinct from selected_item ->> 'title'
        or source.when_text is distinct from selected_item ->> 'when')) then
      return jsonb_build_object('state', 'source-conflict');
    end if;

    snapshots := snapshots || jsonb_build_array(jsonb_build_object('id', selected_id, 'revision', selected_revision,
      'title', selected_item ->> 'title', 'when', selected_item ->> 'when'));
  end loop;

  if p_expected_revision = 0 then
    insert into public.game_model_session_position_focuses (organization_id, team_id, activity_id,
      position_id, items, revision, updated_by)
    values (p_organization_id, p_team_id, p_activity_id, p_position_id, snapshots, 1, p_actor_id)
    on conflict (organization_id, team_id, activity_id, position_id) do nothing
    returning * into saved;
  else
    update public.game_model_session_position_focuses set items = snapshots, revision = revision + 1,
      updated_by = p_actor_id, updated_at = statement_timestamp()
    where (organization_id, team_id, activity_id, position_id) = (p_organization_id, p_team_id, p_activity_id, p_position_id)
      and revision = p_expected_revision
    returning * into saved;
  end if;
  if not found then return jsonb_build_object('state', 'conflict'); end if;
  return jsonb_build_object('state', 'saved', 'positionFocus', jsonb_build_object(
    'positionId', saved.position_id, 'revision', saved.revision, 'items', saved.items));
end;
$$;
