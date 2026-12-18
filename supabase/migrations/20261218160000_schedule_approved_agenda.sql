-- One operator-provisioned, replace-only Week snapshot. Never part of planner state.
create table if not exists public.schedule_approved_agendas (
  organization_id uuid not null references public.platform_organizations(id),
  team_id uuid primary key references public.platform_teams(id),
  publisher_id uuid not null references public.platform_user_profiles(user_id),
  calendar_hash text not null unique check (calendar_hash ~ '^[0-9a-f]{64}$'),
  captured_ms bigint not null default 0 check (captured_ms >= 0),
  entries jsonb not null default '[]'::jsonb check (
    jsonb_typeof(entries) = 'array' and jsonb_array_length(entries) <= 100
    and octet_length(entries::text) <= 65536
  )
);

alter table public.schedule_approved_agendas enable row level security;
revoke all on public.schedule_approved_agendas from anon, authenticated, public, service_role;
grant select, update (captured_ms, entries) on public.schedule_approved_agendas to service_role;
