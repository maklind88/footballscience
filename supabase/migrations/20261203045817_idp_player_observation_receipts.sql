-- Include the first view of the exact visible publication in the existing player read.
begin;
set local lock_timeout = '5s';

create or replace function app_private.read_idp_player_sharing(p_organization_id uuid, p_team_id uuid, p_player_id text)
returns jsonb language sql stable security invoker
set search_path = '' as $$
  with recorded as (
    select *
    from public.idp_player_shared_items item
    where (item.organization_id, item.team_id, item.player_id) = (p_organization_id, p_team_id, p_player_id)
  ), valid as (
    select item.* from recorded item
    where item.published and exists (
      select 1 from app_private.idp_player_share_source(item.player_id, item.kind, item.source_id)
    )
  ), active_focuses as (
    select item.source_id, item.published_at,
      case focus.focus_level when 'main' then 1 when 'secondary' then 2 else 3 end as priority,
      jsonb_build_object('id', item.source_id, 'title', item.title, 'description', item.description,
        'nextStep', item.next_step, 'publishedAt', item.published_at, 'focusLevel', focus.focus_level,
        'isLeadership', focus.category = 'Leadership') as card
    from valid item
    join public.idp_focuses focus on focus.id = item.source_id and focus.player_id = item.player_id
    where item.kind = 'focus'
  ), visible_records as (
    select item.*
    from valid item
    where item.kind <> 'focus' and (item.standalone or item.focus_id is null
      or item.focus_id in (select source_id from active_focuses))
  ), assigned_coach as (
    select name.display_name
    from public.idp_profiles idp
    join public.platform_user_profiles staff on staff.user_id =
      case when idp.primary_owner_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        then idp.primary_owner_id::uuid end
    cross join lateral (
      select coalesce(nullif(btrim(staff.display_name), ''), nullif(btrim(concat_ws(' ', staff.first_name, staff.last_name)), ''))
        as display_name
    ) name
    where idp.organization_id = 'club-ncc' and idp.team_id = 'team-ncc-first' and idp.player_id = p_player_id
      and idp.deleted_at is null and idp.status <> 'archived' and staff.status = 'active' and staff.deleted_at is null
      and name.display_name not like '%@%'
      and app_private.leaderboard_actor_has_role(staff.user_id, p_organization_id, p_team_id,
        array['admin', 'club-admin', 'team-admin', 'coach'])
  )
  select jsonb_build_object(
    'useLegacyFocus', not exists (select 1 from recorded where kind = 'focus'),
    'coach', (select jsonb_build_object('name', display_name) from assigned_coach limit 1),
    'focus', (select card - 'focusLevel' - 'isLeadership' from active_focuses order by priority, published_at desc, source_id limit 1),
    'focuses', coalesce((select jsonb_agg(card order by priority, published_at desc, source_id)
      from active_focuses), '[]'::jsonb),
    'goals', coalesce((select jsonb_agg(jsonb_build_object('id', source_id, 'focusId', focus_id,
      'title', title, 'description', description, 'dueOn', due_on, 'publishedAt', published_at,
      'isLeadership', goal_is_leadership)
      order by published_at desc, source_id) from (
        select * from visible_records where kind = 'goal' order by published_at desc, source_id limit 48
      ) goal), '[]'::jsonb),
    'observations', coalesce((
      select jsonb_agg(jsonb_build_object('id', observation.source_id,
        'focusId', case when observation.standalone then null else observation.focus_id end,
        'title', observation.title, 'description', observation.description, 'observedAt', observation.observed_at,
        'publishedAt', observation.published_at, 'revision', observation.revision, 'playerSeenAt', receipt.seen_at)
        order by observation.observed_at desc, observation.source_id)
      from (select * from visible_records where kind = 'observation'
        order by observed_at desc, source_id limit 48) observation
      left join app_private.player_idp_observation_reads receipt
        on (receipt.organization_id, receipt.team_id, receipt.player_id, receipt.source_id, receipt.revision) =
          (observation.organization_id, observation.team_id, observation.player_id, observation.source_id, observation.revision)
    ), '[]'::jsonb)
  );
$$;

commit;
