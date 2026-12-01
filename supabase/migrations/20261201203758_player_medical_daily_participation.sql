-- Publishing grants access to one approved recommendation revision. The
-- canonical Medical Room event stream remains the source of the percentage.
create table public.medical_player_participation_shares (
  organization_id uuid not null,
  team_id uuid not null,
  player_id text not null,
  recipient_user_id uuid not null,
  recipient_linked_at timestamptz not null,
  day date not null,
  record_id text not null check (char_length(record_id) between 1 and 180),
  record_version text not null check (record_version ~ '^[0-9a-f]{64}$'),
  shared_by uuid not null,
  shared_at timestamptz not null default statement_timestamp(),
  withdrawn_by uuid,
  withdrawn_at timestamptz,
  primary key (organization_id, team_id, player_id, day),
  foreign key (organization_id, team_id, player_id, recipient_user_id)
    references public.performance_player_accounts(organization_id, team_id, player_id, user_id)
    on delete cascade,
  check ((withdrawn_by is null) = (withdrawn_at is null))
);

alter table public.medical_player_participation_shares enable row level security;
revoke all on public.medical_player_participation_shares from public, anon, authenticated, service_role;

create function app_private.medical_current_player_participation(p_player_id text, p_day date)
returns table(record_id text, record_version text, record_updated_at text, percent integer)
language sql stable security invoker set search_path = '' as $$
  with medical as (
    select value::jsonb as state from public.platform_app_state_records
    where organization_id = 'global' and state_key = 'football-medical-team-v1' and not removed
  ),
  profiles as (
    select value::jsonb as state from public.platform_app_state_records
    where organization_id = 'global' and state_key = 'football-player-profiles-v1' and not removed
  ),
  player as (
    select item.value from profiles
    cross join lateral jsonb_array_elements(profiles.state -> 'players') item
    where item.value ->> 'id' = p_player_id
      and nullif(item.value ->> 'archivedAt', '') is null
      and nullif(item.value ->> 'deletedAt', '') is null
  ),
  daily_records as (
    select item.value as record, item.ordinality
    from medical cross join lateral jsonb_array_elements(medical.state -> 'records') with ordinality item
    where item.value ->> 'playerId' = p_player_id and item.value ->> 'date' = p_day::text
  ),
  current_record as (
    -- Resolve the current saved manual recommendation before checking publication.
    select record from daily_records
    where nullif(record ->> 'archivedAt', '') is null and nullif(record ->> 'deletedAt', '') is null
    order by coalesce(nullif(record ->> 'updatedAt', ''), record ->> 'createdAt') desc nulls last, ordinality
    limit 1
  )
  select record ->> 'id',
    encode(sha256(convert_to(jsonb_build_array(
      record ->> 'id', record ->> 'date', record ->> 'createdAt', record ->> 'updatedAt',
      record ->> 'status', record ->> 'participation', record ->> 'rtpPhase'
    )::text, 'UTF8')), 'hex'),
    coalesce(nullif(record ->> 'updatedAt', ''), record ->> 'createdAt'),
    (record ->> 'participation')::integer
  from current_record
  where (select count(*) from player) = 1
    and (select lower(coalesce(value ->> 'status', value ->> 'availabilityStatus', value ->> 'availability_status', '')) from player limit 1)
      not in ('unavailable', 'national-team', 'vacation', 'personal', 'suspended', 'loan', 'unknown')
    and exists (
      select 1 from medical cross join lateral jsonb_array_elements(medical.state -> 'players') item
      where item.value ->> 'id' = p_player_id
        and nullif(item.value ->> 'archivedAt', '') is null
        and nullif(item.value ->> 'deletedAt', '') is null
        and lower(coalesce(item.value ->> 'status', item.value ->> 'availabilityStatus', ''))
          not in ('unavailable', 'national-team', 'vacation', 'personal', 'suspended', 'loan', 'unknown')
    )
    and char_length(record ->> 'id') between 1 and 180
    and nullif(record ->> 'createdAt', '') is not null
    and nullif(record ->> 'source', '') is null and nullif(record ->> 'injuryPlanId', '') is null
    and record ->> 'participation' in ('0', '10', '25', '50', '75', '100')
    and not exists (
      -- Removing a newer recommendation must never revive an older share.
      select 1 from daily_records superseding
      where (nullif(superseding.record ->> 'archivedAt', '') is not null
        or nullif(superseding.record ->> 'deletedAt', '') is not null)
        and superseding.record ->> 'createdAt' >= current_record.record ->> 'createdAt'
    )
    and not exists (
      select 1 from medical cross join lateral jsonb_array_elements(medical.state -> 'injuryPlans') item
      where item.value ->> 'playerId' = p_player_id
        and nullif(item.value ->> 'archivedAt', '') is null
        and nullif(item.value ->> 'deletedAt', '') is null
        and item.value ->> 'startDate' <= p_day::text and item.value ->> 'endDate' >= p_day::text
        -- Active plans with newer/equal advice override the manual recommendation,
        -- including plans with incomplete clearance. They are never shared here.
        and coalesce(nullif(item.value ->> 'updatedAt', ''), item.value ->> 'createdAt', '9999')
          >= coalesce(nullif(record ->> 'updatedAt', ''), record ->> 'createdAt')
    );
$$;

create function app_private.manage_player_medical_participation(
  p_actor_id uuid, p_player_id text, p_day date, p_record_id text, p_operation text,
  p_record_updated_at text, p_percent integer
) returns text language plpgsql security definer set search_path = '' as $$
declare
  recipient record;
  source record;
begin
  if p_actor_id is null or coalesce((select auth.uid()), p_actor_id) is distinct from p_actor_id
    or p_operation is null or p_operation not in ('publish', 'withdraw') then
    return 'unavailable';
  end if;
  if p_day is distinct from (statement_timestamp() at time zone 'America/New_York')::date then
    return 'day-changed';
  end if;

  begin
    select account.organization_id, account.team_id, account.user_id, account.linked_at
    into strict recipient
    from public.performance_player_accounts account
    join public.platform_teams team on team.id = account.team_id and team.organization_id = account.organization_id
    join public.platform_organizations org on org.id = team.organization_id
    where account.player_id = p_player_id and account.revoked_at is null and account.demo_until is null
      and team.status = 'active' and team.deleted_at is null
      and org.status = 'active' and org.deleted_at is null
      and team.metadata ->> 'legacyTeamId' = 'team-north-carolina-courage'
      and org.metadata ->> 'legacyOrganization' = 'football-science-live'
      and app_private.leaderboard_actor_has_role(p_actor_id, org.id, team.id, array['admin','club-admin','team-admin','medical'])
      and app_private.performance_eligible_account(account.user_id)
    for share of account, team, org;
  exception when no_data_found or too_many_rows then
    return 'unavailable';
  end;

  if p_operation = 'withdraw' then
    update public.medical_player_participation_shares
      set withdrawn_at = statement_timestamp(), withdrawn_by = p_actor_id
    where (organization_id, team_id, player_id, day) =
      (recipient.organization_id, recipient.team_id, p_player_id, p_day)
      and withdrawn_at is null;
    if not found then return 'not-shared'; end if;
    return 'withdrawn';
  end if;

  -- Protect the exact central snapshots against concurrent recommendation edits
  -- and recheck them before approving the requested revision.
  perform 1 from public.platform_app_state_records
  where organization_id = 'global'
    and state_key in ('football-medical-team-v1', 'football-player-profiles-v1')
  order by state_key for share;
  select * into source from app_private.medical_current_player_participation(p_player_id, p_day);
  if not found or source.record_id is distinct from p_record_id
    or source.record_updated_at is distinct from p_record_updated_at
    or source.percent is distinct from p_percent then return 'changed';
  end if;

  insert into public.medical_player_participation_shares as published
    (organization_id, team_id, player_id, recipient_user_id, recipient_linked_at, day, record_id, record_version, shared_by)
  values (recipient.organization_id, recipient.team_id, p_player_id, recipient.user_id, recipient.linked_at, p_day,
    source.record_id, source.record_version, p_actor_id)
  on conflict (organization_id, team_id, player_id, day) do update
    set recipient_user_id = excluded.recipient_user_id, record_id = excluded.record_id,
      recipient_linked_at = excluded.recipient_linked_at,
      record_version = excluded.record_version, shared_by = excluded.shared_by, shared_at = statement_timestamp(),
      withdrawn_at = null, withdrawn_by = null
    where published.withdrawn_at is not null or
      (published.recipient_user_id, published.recipient_linked_at, published.record_id, published.record_version)
        is distinct from (excluded.recipient_user_id, excluded.recipient_linked_at, excluded.record_id, excluded.record_version);
  return 'published';
end;
$$;

create function app_private.read_player_medical_participation(p_user_id uuid, p_player_id text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('date', published.day, 'percent', source.percent)
  from public.performance_player_accounts account
  join public.platform_teams team on team.id = account.team_id and team.organization_id = account.organization_id
  join public.platform_organizations org on org.id = team.organization_id
  join public.medical_player_participation_shares published
    on (published.organization_id, published.team_id, published.player_id, published.recipient_user_id) =
      (account.organization_id, account.team_id, account.player_id, account.user_id)
  cross join lateral app_private.medical_current_player_participation(published.player_id, published.day) source
  where account.user_id = p_user_id and account.player_id = p_player_id
    and published.recipient_linked_at = account.linked_at
    and coalesce((select auth.uid()), p_user_id) = p_user_id
    and account.revoked_at is null and account.demo_until is null
    and team.status = 'active' and team.deleted_at is null
    and org.status = 'active' and org.deleted_at is null
    and team.metadata ->> 'legacyTeamId' = 'team-north-carolina-courage'
    and org.metadata ->> 'legacyOrganization' = 'football-science-live'
    and app_private.performance_eligible_account(account.user_id)
    and published.day = (statement_timestamp() at time zone 'America/New_York')::date
    and published.withdrawn_at is null
    and (source.record_id, source.record_version) = (published.record_id, published.record_version);
$$;

create function public.manage_player_medical_participation(
  p_actor_id uuid, p_player_id text, p_day date, p_record_id text, p_operation text,
  p_record_updated_at text, p_percent integer
) returns text language sql security invoker set search_path = '' as $$
  select app_private.manage_player_medical_participation(p_actor_id, p_player_id, p_day, p_record_id,
    p_operation, p_record_updated_at, p_percent);
$$;

create function public.read_player_medical_participation(p_user_id uuid, p_player_id text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select app_private.read_player_medical_participation(p_user_id, p_player_id);
$$;

revoke all on function app_private.medical_current_player_participation(text, date),
  app_private.manage_player_medical_participation(uuid, text, date, text, text, text, integer),
  app_private.read_player_medical_participation(uuid, text),
  public.manage_player_medical_participation(uuid, text, date, text, text, text, integer),
  public.read_player_medical_participation(uuid, text) from public, anon, authenticated, service_role;
grant execute on function app_private.manage_player_medical_participation(uuid, text, date, text, text, text, integer),
  app_private.read_player_medical_participation(uuid, text),
  public.manage_player_medical_participation(uuid, text, date, text, text, text, integer),
  public.read_player_medical_participation(uuid, text) to service_role;
