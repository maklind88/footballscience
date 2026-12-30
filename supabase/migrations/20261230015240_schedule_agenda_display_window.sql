-- Keep one atomic snapshot for the paired team. Ten Google pages of 250
-- entries fit under the publisher's bounded request size, including venues.
set local lock_timeout = '3s';
alter table public.schedule_approved_agendas
  drop constraint schedule_approved_agendas_entries_check,
  add constraint schedule_approved_agendas_entries_check check (
    jsonb_typeof(entries) = 'array' and jsonb_array_length(entries) <= 2500
    and octet_length(entries::text) <= 4194304
  ),
  add column allow_delayed_display boolean not null default false;

grant update (allow_delayed_display) on public.schedule_approved_agendas to service_role;
