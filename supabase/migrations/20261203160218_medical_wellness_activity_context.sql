-- Match selected report days to recorded RPE for the same Medical-scoped player.
begin;

create function public.read_performance_medical_wellness_activity_context(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_player_id text, p_report_days date[]
) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  today date := (statement_timestamp() at time zone 'America/New_York')::date;
begin
  perform app_private.require_wellness_medical_team(p_actor_id, p_organization_id, p_team_id);
  if p_player_id is null or char_length(p_player_id) not between 1 and 193
    or p_report_days is null or cardinality(p_report_days) not between 1 and 30
    or array_ndims(p_report_days) is distinct from 1
    or exists (select 1 from unnest(p_report_days) as report(day)
      where report.day is null or report.day not between today - 29 and today) then
    raise exception 'Choose valid Wellness report days.' using errcode = '22023';
  end if;

  return (
    select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('activityId', answer.activity_id,
      'date', answer.activity_date, 'type', answer.activity_type)) order by answer.activity_date desc, answer.activity_id), '[]'::jsonb)
    from public.performance_rpe_checkins answer
    join public.performance_player_daily_wellness wellness
      on (wellness.organization_id, wellness.team_id, wellness.player_id, wellness.day) =
        (answer.organization_id, answer.team_id, answer.player_id, answer.activity_date)
    where (answer.organization_id, answer.team_id, answer.player_id) = (p_organization_id, p_team_id, p_player_id)
      and answer.activity_date = any(p_report_days)
      and answer.rating is not null and answer.answered_at is not null and answer.answered_by is not null
      and wellness.body_report is not null
  );
end;
$$;

revoke all on function public.read_performance_medical_wellness_activity_context(uuid, uuid, uuid, text, date[])
  from public, anon, authenticated, service_role;
grant execute on function public.read_performance_medical_wellness_activity_context(uuid, uuid, uuid, text, date[])
  to service_role;

commit;
