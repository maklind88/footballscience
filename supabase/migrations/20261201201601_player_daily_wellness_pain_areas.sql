create function app_private.canonical_wellness_pain_areas(p_areas text[])
returns text[] language sql immutable strict security invoker set search_path = '' as $$
  select array_agg(area.code order by area.code collate "C")
  from unnest(p_areas) as area(code)
  having array_ndims(p_areas) = 1
    and count(*) between 1 and 42
    and count(distinct area.code) = count(*)
    and bool_and(area.code = any(array[
      'head', 'neck', 'chest', 'abdomen', 'upper-back', 'lower-back',
      'left-shoulder', 'left-upper-arm', 'left-elbow', 'left-forearm', 'left-wrist', 'left-hand',
      'left-hip', 'left-groin', 'left-quadriceps', 'left-knee', 'left-shin', 'left-ankle', 'left-foot',
      'left-glute', 'left-hamstring', 'left-back-of-knee', 'left-calf', 'left-heel',
      'right-shoulder', 'right-upper-arm', 'right-elbow', 'right-forearm', 'right-wrist', 'right-hand',
      'right-hip', 'right-groin', 'right-quadriceps', 'right-knee', 'right-shin', 'right-ankle', 'right-foot',
      'right-glute', 'right-hamstring', 'right-back-of-knee', 'right-calf', 'right-heel'
    ]::text[]));
$$;

revoke all on function app_private.canonical_wellness_pain_areas(text[])
  from public, anon, authenticated, service_role;

alter table public.performance_player_daily_wellness
  add column pain_areas text[],
  add constraint performance_daily_wellness_pain_areas_valid check (
    pain_areas is null
    or pain_areas is not distinct from app_private.canonical_wellness_pain_areas(pain_areas)
  );

create function app_private.access_player_daily_wellness_with_pain(
  p_user_id uuid, p_player_id text, p_expected_day date,
  p_sleep_quality smallint, p_fatigue smallint, p_soreness smallint, p_stress smallint,
  p_pain_areas text[]
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  requested_areas text[] := app_private.canonical_wellness_pain_areas(p_pain_areas);
  supplement boolean := p_pain_areas is not null
    and num_nonnulls(p_sleep_quality, p_fatigue, p_soreness, p_stress) = 0;
  result jsonb;
  today date;
  binding record;
  saved_areas text[];
begin
  if p_pain_areas is not null and (requested_areas is null or p_expected_day is null) then
    return jsonb_build_object('state', 'invalid');
  end if;

  -- This call validates and share-locks the exact active account, team and organization.
  -- With a full submission it writes the four ratings in this same transaction.
  result := app_private.access_player_daily_wellness(
    p_user_id, p_player_id, case when supplement then null else p_expected_day end,
    p_sleep_quality, p_fatigue, p_soreness, p_stress
  );
  if result ? 'state' then
    return result;
  end if;

  today := (result ->> 'date')::date;
  if p_expected_day is not null and p_expected_day <> today then
    return jsonb_build_object('state', 'day-changed');
  end if;
  if result -> 'entry' = 'null'::jsonb then
    return case when supplement then jsonb_build_object('state', 'checkin-required') else result end;
  end if;

  select account.organization_id, account.team_id into binding
  from public.performance_player_accounts account
  where account.user_id = p_user_id and account.player_id = p_player_id
    and account.revoked_at is null;

  if requested_areas is not null then
    update public.performance_player_daily_wellness wellness
    set pain_areas = requested_areas
    where (wellness.organization_id, wellness.team_id, wellness.player_id, wellness.day) =
      (binding.organization_id, binding.team_id, p_player_id, today)
      and wellness.pain_areas is null
    returning wellness.pain_areas into saved_areas;
  end if;

  if saved_areas is null then
    select wellness.pain_areas into saved_areas
    from public.performance_player_daily_wellness wellness
    where (wellness.organization_id, wellness.team_id, wellness.player_id, wellness.day) =
      (binding.organization_id, binding.team_id, p_player_id, today);
  end if;
  if requested_areas is not null and saved_areas is distinct from requested_areas then
    return jsonb_build_object('state', 'pain-areas-answered');
  end if;
  if saved_areas is null then
    return result;
  end if;
  return jsonb_set(result, '{entry,painAreas}', to_jsonb(saved_areas));
end;
$$;

create function public.access_player_daily_wellness_with_pain(
  p_user_id uuid, p_player_id text, p_expected_day date default null,
  p_sleep_quality smallint default null, p_fatigue smallint default null,
  p_soreness smallint default null, p_stress smallint default null, p_pain_areas text[] default null
) returns jsonb language sql security invoker set search_path = '' as $$
  select app_private.access_player_daily_wellness_with_pain(
    p_user_id, p_player_id, p_expected_day, p_sleep_quality, p_fatigue, p_soreness, p_stress, p_pain_areas
  );
$$;

create function public.read_performance_player_checkin_pain_areas(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_week date, p_player_id text
) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  if (select auth.uid()) is not null and (select auth.uid()) is distinct from p_actor_id then
    raise exception 'Performance staff membership required.' using errcode = '42501';
  end if;
  if not app_private.leaderboard_actor_has_role(p_actor_id, p_organization_id, p_team_id,
    array['admin','club-admin','team-admin','performance']) then
    raise exception 'Performance staff membership required.' using errcode = '42501';
  end if;
  if p_week is null or not isfinite(p_week) or extract(isodow from p_week) <> 1
    or p_player_id is null or char_length(p_player_id) not between 1 and 193 then
    raise exception 'Choose one player and a valid week.' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('date', wellness.day, 'painAreas', wellness.pain_areas) order by wellness.day)
    from public.performance_player_daily_wellness wellness
    where wellness.organization_id = p_organization_id and wellness.team_id = p_team_id
      and wellness.player_id = p_player_id and wellness.day >= p_week and wellness.day < p_week + 7
      and wellness.pain_areas is not null
  ), '[]'::jsonb);
end;
$$;

revoke all on function
  app_private.access_player_daily_wellness_with_pain(uuid, text, date, smallint, smallint, smallint, smallint, text[]),
  public.access_player_daily_wellness_with_pain(uuid, text, date, smallint, smallint, smallint, smallint, text[]),
  public.read_performance_player_checkin_pain_areas(uuid, uuid, uuid, date, text)
  from public, anon, authenticated, service_role;
grant execute on function
  app_private.access_player_daily_wellness_with_pain(uuid, text, date, smallint, smallint, smallint, smallint, text[]),
  public.access_player_daily_wellness_with_pain(uuid, text, date, smallint, smallint, smallint, smallint, text[]),
  public.read_performance_player_checkin_pain_areas(uuid, uuid, uuid, date, text)
  to service_role;
