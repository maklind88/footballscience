-- A decision belongs to one scheduled IDP activity. The exercise bank and the
-- longer-lived focus remain independent. Only the authenticated staff API writes.
create table if not exists public.idp_training_blocks (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null check (length(organization_id) between 1 and 160),
  team_id text not null check (length(team_id) between 1 and 160),
  player_id text not null check (length(player_id) between 1 and 160),
  profile_id uuid not null references public.idp_profiles(id),
  focus_id uuid not null references public.idp_focuses(id),
  activity_id text not null check (length(activity_id) between 1 and 200),
  training_on date not null,
  schedule_version text not null check (length(schedule_version) between 1 and 400),
  focus_version integer not null check (focus_version > 0),
  skill_id text not null check (length(skill_id) between 1 and 160),
  exercise_id text not null check (length(exercise_id) between 1 and 320),
  exercise_title text not null check (length(exercise_title) between 1 and 180),
  planned_minutes integer not null check (planned_minutes between 1 and 120),
  status text not null check (status in ('approved','removed','completed','missed','changed')),
  actual_minutes integer check (actual_minutes between 1 and planned_minutes),
  rating text check (rating in ('Needs More Work','Improving','Consistent')),
  coaching_note text check (length(coaching_note) <= 500),
  measurement text check (length(measurement) <= 180),
  clip_id uuid references public.idp_clip_bank_items(id),
  created_by uuid not null,
  updated_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  row_version integer not null default 1 check (row_version > 0),
  constraint idp_training_delivery check (
    (status = 'completed' and actual_minutes is not null) or
    (status <> 'completed' and actual_minutes is null and rating is null and coaching_note is null and measurement is null and clip_id is null)
  ),
  unique (organization_id, team_id, player_id, activity_id)
);
alter table public.idp_training_blocks enable row level security;
revoke all on table public.idp_training_blocks from public, anon, authenticated, service_role;
grant select, insert, update on table public.idp_training_blocks to service_role;
create index if not exists idp_training_blocks_day_idx on public.idp_training_blocks(organization_id, team_id, training_on desc);
create index if not exists idp_training_blocks_profile_idx on public.idp_training_blocks(profile_id);
create index if not exists idp_training_blocks_focus_idx on public.idp_training_blocks(focus_id);
create index if not exists idp_training_blocks_clip_idx on public.idp_training_blocks(clip_id) where clip_id is not null;
create or replace trigger idp_training_blocks_touch before update on public.idp_training_blocks
  for each row execute function app_private.idp_touch_updated_at();
create or replace trigger idp_training_blocks_guard before delete on public.idp_training_blocks
  for each row execute function app_private.idp_prevent_hard_delete();
