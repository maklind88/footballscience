-- Scouting metrics include established two-character keys such as xg and xa.
-- Keep keys bounded and URL-safe while allowing those canonical identifiers.

alter table public.scouting_metrics
  drop constraint if exists scouting_metrics_metric_key_check;

alter table public.scouting_metrics
  add constraint scouting_metrics_metric_key_check
  check (
    char_length(metric_key) between 2 and 120
    and metric_key ~ '^[a-z0-9][a-z0-9_:-]*[a-z0-9]$'
  );

alter table public.scouting_import_stage_metrics
  drop constraint if exists scouting_import_stage_metrics_metric_key_check;

alter table public.scouting_import_stage_metrics
  add constraint scouting_import_stage_metrics_metric_key_check
  check (
    char_length(metric_key) between 2 and 120
    and metric_key ~ '^[a-z0-9][a-z0-9_:-]*[a-z0-9]$'
  );

