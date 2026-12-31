-- Poll only new private events committed with the Nutrition snapshot.
-- Never return the thread, menu, plan or staff-entered text to the dispatcher.
begin;
set local lock_timeout = '5s';

create function public.recent_nutrition_notifications(
  p_users uuid[], p_since timestamptz, p_until timestamptz
) returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'playerId', a.user_id, 'rosterId', a.player_id, 'kind', n->>'kind',
    'noticeId', n->>'id', 'date', n->>'date', 'publishedAt', n->>'publishedAt'
  ) order by n->>'publishedAt', n->>'id'), '[]'::jsonb)
  from public.performance_player_accounts a
  join public.platform_teams t on t.id = a.team_id and t.organization_id = a.organization_id
  join public.platform_organizations o on o.id = t.organization_id
  join app_private.nutrition_club c on c.team_id = a.team_id
  cross join lateral jsonb_array_elements(c.calendar->'noticeLog') as notice(n)
  where cardinality(p_users) between 1 and 32 and a.user_id = any(p_users)
    and p_since between p_until - interval '1 hour' and p_until
    and a.revoked_at is null and a.demo_until is null and a.linked_at is not null
    and t.status='active' and t.deleted_at is null and o.status='active' and o.deleted_at is null
    and t.metadata->>'legacyTeamId'='team-north-carolina-courage'
    and o.metadata->>'legacyOrganization'='football-science-live'
    and not exists (
      select 1 from public.performance_player_accounts b
      where b.user_id=a.user_id and b.revoked_at is null
        and (b.team_id,b.player_id) <> (a.team_id,a.player_id)
    )
    and n->>'player' = a.player_id and n->>'kind' in ('messages','personal')
    -- UTC milliseconds are written by Staff. Legacy bell entries have no timestamp.
    and n->>'publishedAt' between
      to_char(greatest(a.linked_at,p_since) at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      and to_char(p_until at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    and exists (
      select 1 from app_private.nutrition_weeks w
      where w.team_id=a.team_id and w.player_id=a.player_id
        and n->>'date' between to_char(w.monday,'YYYY-MM-DD') and to_char(w.monday+6,'YYYY-MM-DD')
        and (case when n->>'kind'='personal' then w.record ? 'live' else w.record ? 'chat' end)
    );
$$;
revoke all on function public.recent_nutrition_notifications(uuid[],timestamptz,timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.recent_nutrition_notifications(uuid[],timestamptz,timestamptz)
  to service_role;
commit;
