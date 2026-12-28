-- Default skills and links live in the same versioned catalogue as the actions.
-- Only staff edits are stored. No rewrite of actions, revisions or IDP snapshots.
create table if not exists public.game_model_skill_overrides (
  organization_id uuid not null,
  team_id uuid not null,
  id text not null check (char_length(id) between 1 and 180 and id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  category text not null check (char_length(btrim(category)) between 1 and 80),
  definition text not null check (char_length(btrim(definition)) between 1 and 300),
  coaching_points text not null check (char_length(btrim(coaching_points)) between 1 and 600),
  success_criteria text not null check (char_length(btrim(success_criteria)) between 1 and 400),
  position_ids text[] not null check (cardinality(position_ids) <= 10 and array_position(position_ids, null) is null
    and position_ids <@ array['GK','CB','LB','RB','CMF-6','CMF-8','CMF-10','LW','RW','9']::text[]),
  quality_ids text[] not null check (cardinality(quality_ids) <= 5 and array_position(quality_ids, null) is null),
  variation_ids text[] not null check (cardinality(variation_ids) <= 6 and array_position(variation_ids, null) is null),
  revision integer not null check (revision > 0),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (organization_id, team_id, id),
  foreign key (team_id, organization_id) references public.platform_teams(id, organization_id) on delete restrict
);

create unique index if not exists game_model_skill_team_title
  on public.game_model_skill_overrides (organization_id, team_id, lower(btrim(title)));

alter table public.game_model_skill_overrides enable row level security;
revoke all on public.game_model_skill_overrides from public, anon, authenticated, service_role;
grant select, insert, update on public.game_model_skill_overrides to service_role;

-- Pre-library team edits inherit additional links. After an explicit selection
-- (including an empty list), keep the team's exact selection on every reload.
alter table public.game_model_items
  add column if not exists technical_skills_customized boolean not null default false;
