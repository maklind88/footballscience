begin;
set local lock_timeout = '5s';

create function app_private.read_medical_wellness_alert_groups(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_offset integer
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  today date := (statement_timestamp() at time zone 'America/New_York')::date;
  first_day date := today - 6;
  settings jsonb;
  result jsonb;
begin
  if p_offset is null or p_offset not between 0 and 500 then
    raise exception 'Invalid Wellness page.' using errcode = '22023';
  end if;
  settings := app_private.access_medical_wellness_policy(p_actor_id, p_organization_id, p_team_id, null, null);
  if coalesce((settings ->> 'revision')::integer, 0) = 0 then
    return jsonb_build_object('firstDay', first_day, 'lastDay', today, 'nextOffset', null, 'groups', '[]'::jsonb);
  end if;

  with eligible as materialized (
    select player.metadata ->> 'legacyId' as player_id, min(player.id::text)::uuid as normalized_id,
      min(player.display_name) as display_name
    from public.squad_players player
    join public.squad_roster_memberships roster on (roster.organization_id, roster.player_id) =
      (player.organization_id, player.id)
    join public.squad_seasons season on (season.organization_id, season.team_id, season.id) =
      (roster.organization_id, roster.team_id, roster.season_id)
    where (player.organization_id, roster.team_id) = (p_organization_id, p_team_id)
      and player.status = 'active' and player.metadata ->> 'projectionSource' = 'football-player-profiles-v1'
      and char_length(player.metadata ->> 'legacyId') between 1 and 193
      and roster.status = 'active' and roster.deleted_at is null and roster.left_on is null
      and roster.metadata ->> 'legacyId' = player.metadata ->> 'legacyId'
      and roster.metadata ->> 'projectionSource' = 'football-player-profiles-v1'
      and season.status = 'active'
      and exists (
        select 1 from public.performance_player_daily_wellness sample
        where (sample.organization_id, sample.team_id, sample.player_id) =
          (p_organization_id, p_team_id, player.metadata ->> 'legacyId')
          and sample.day between first_day and today and sample.body_report ->> 'mode' = 'reported'
      )
    group by player.metadata ->> 'legacyId'
    having count(distinct player.id) = 1
    order by player_id
    limit 13 offset p_offset
  ), selected as (
    select * from eligible order by player_id limit 12
  ), scoped as (
    select row.player_id, row.display_name, array_agg(report.day order by report.day) filter
        (where review.metadata ->> 'reviewStatus' in ('acknowledged','reviewed','follow-up')) as handled,
      array_agg(report.day order by report.day) filter (where injury.id is not null) as linked_days,
      jsonb_agg(jsonb_build_object('date',report.day,'bodyReport',jsonb_build_object('sensations', items.facts))
        order by report.day) as reports
    from selected row
    join public.performance_player_daily_wellness report
      on (report.organization_id, report.team_id, report.player_id) = (p_organization_id, p_team_id, row.player_id)
      and report.day between first_day - 29 and today and report.body_report is not null
    left join public.medical_review_tasks review
      on (review.organization_id, review.team_id, review.player_id) = (p_organization_id, p_team_id, row.normalized_id)
      and review.metadata ->> 'schema' = 'wellness-body-review-v1'
      and review.metadata ->> 'legacyPlayerId' = row.player_id
      and review.metadata ->> 'reportDate' = report.day::text
    left join public.medical_cases injury
      on (injury.id, injury.organization_id, injury.team_id, injury.player_id) =
        (review.medical_case_id, p_organization_id, p_team_id, row.normalized_id) and injury.case_type = 'injury'
    cross join lateral (
      select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', entry -> 'id', 'region', entry -> 'region',
        'type', entry -> 'type', 'status', entry -> 'status', 'previousId', entry -> 'previousId',
        'intensity', entry -> 'intensity', 'impact', entry -> 'impact'))), '[]'::jsonb) as facts
      from jsonb_array_elements(report.body_report -> 'sensations') entry
    ) items
    group by row.player_id, row.display_name
  )
  select jsonb_build_object('firstDay', first_day, 'lastDay', today, 'nextOffset',
      case when (select count(*) from eligible) > 12 and p_offset + 12 <= 500 then p_offset + 12 end,
      'groups', coalesce(jsonb_agg(jsonb_build_object('playerId', player_id, 'displayName', display_name,
        'handled', coalesce(to_jsonb(handled), '[]'::jsonb), 'linkedDays', coalesce(to_jsonb(linked_days), '[]'::jsonb),
        'reports', reports) order by player_id), '[]'::jsonb))
  into result from scoped;
  return result;
end;
$$;

create function public.read_medical_wellness_alert_groups(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_offset integer
) returns jsonb language sql security invoker set search_path = '' as $$
  select app_private.read_medical_wellness_alert_groups(p_actor_id, p_organization_id, p_team_id, p_offset);
$$;

revoke all on function app_private.read_medical_wellness_alert_groups(uuid, uuid, uuid, integer),
  public.read_medical_wellness_alert_groups(uuid, uuid, uuid, integer)
  from public, anon, authenticated, service_role;
grant execute on function app_private.read_medical_wellness_alert_groups(uuid, uuid, uuid, integer),
  public.read_medical_wellness_alert_groups(uuid, uuid, uuid, integer)
  to service_role;

commit;
