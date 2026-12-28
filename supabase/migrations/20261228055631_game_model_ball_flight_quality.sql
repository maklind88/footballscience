-- Ball Flight is the sixth selectable quality. Retain the no-null rule and
-- expand the limit in place without changing any team selections.
alter table public.game_model_skill_overrides
  drop constraint if exists game_model_skill_overrides_quality_ids_check,
  add constraint game_model_skill_overrides_quality_ids_check
    check (cardinality(quality_ids) <= 6 and array_position(quality_ids, null) is null);
