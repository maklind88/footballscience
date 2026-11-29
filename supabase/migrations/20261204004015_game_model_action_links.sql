-- Optional teaching references on team-owned action records.
-- Existing rows keep empty references without a data backfill.
alter table public.game_model_items
  add column related_principle_id text,
  add column technical_skill_ids text[] not null default '{}'::text[],
  add constraint game_model_related_principle_id_check check (
    related_principle_id is null or (
      char_length(related_principle_id) between 1 and 180
      and related_principle_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    )
  ),
  add constraint game_model_action_link_fields_check check (
    kind = 'individual-action'
    or (related_principle_id is null and cardinality(technical_skill_ids) = 0)
  ),
  add constraint game_model_technical_skill_ids_check check (
    cardinality(technical_skill_ids) <= 64
    and array_position(technical_skill_ids, null) is null
  );

-- The guarded server validates reference targets. Seed principles live in the
-- bundled catalogue and custom principles share the action's team and subphase.
