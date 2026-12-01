-- Read receipts belong to the coach who opened specifically displayed feedback.
begin;
set local lock_timeout = '5s';

create table app_private.staff_idp_feedback_reads (
  organization_id uuid not null,
  team_id uuid not null,
  player_id text not null,
  reader_user_id uuid not null references auth.users(id) on delete cascade,
  feedback_id uuid not null,
  read_at timestamptz not null default statement_timestamp(),
  primary key (organization_id, team_id, player_id, reader_user_id, feedback_id),
  foreign key (organization_id, team_id, player_id, feedback_id)
    references app_private.player_idp_feedback(organization_id, team_id, player_id, feedback_id) on delete cascade
);

alter table app_private.staff_idp_feedback_reads enable row level security;
revoke all on app_private.staff_idp_feedback_reads from public, anon, authenticated, service_role;
grant select, insert on app_private.staff_idp_feedback_reads to service_role;

create function public.staff_player_idp_feedback_has_unread(
  p_actor_id uuid, p_organization_id uuid, p_team_id uuid, p_player_id text, p_seen_ids uuid[]
) returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  if p_actor_id is null or coalesce((select auth.uid()), p_actor_id) is distinct from p_actor_id
    or not app_private.leaderboard_actor_has_role(p_actor_id, p_organization_id, p_team_id,
      array['admin', 'club-admin', 'team-admin', 'coach'])
    or not exists (
      select 1 from public.platform_teams team
      join public.platform_organizations organization on organization.id = team.organization_id
      where (team.organization_id, team.id) = (p_organization_id, p_team_id)
        and team.status = 'active' and team.deleted_at is null
        and organization.status = 'active' and organization.deleted_at is null
        and team.metadata ->> 'legacyTeamId' = 'team-north-carolina-courage'
        and organization.metadata ->> 'legacyOrganization' = 'football-science-live'
    ) then
    raise exception 'Active IDP membership required.' using errcode = '42501';
  end if;
  if p_player_id is null or char_length(p_player_id) not between 1 and 160
    or cardinality(p_seen_ids) > 50 then
    raise exception 'Invalid feedback receipt.' using errcode = '22023';
  end if;

  if p_seen_ids is not null then
    insert into app_private.staff_idp_feedback_reads (organization_id, team_id, player_id, reader_user_id, feedback_id)
    select feedback.organization_id, feedback.team_id, feedback.player_id, p_actor_id, feedback.feedback_id
    from app_private.player_idp_feedback feedback
    where (feedback.organization_id, feedback.team_id, feedback.player_id) = (p_organization_id, p_team_id, p_player_id)
      and feedback.feedback_id = any(p_seen_ids)
    order by feedback.feedback_id
    on conflict do nothing;
  end if;

  -- Match the history shown in the feedback dialog.
  return exists (
    select 1
    from (
      select feedback_id
      from app_private.player_idp_feedback
      where (organization_id, team_id, player_id) = (p_organization_id, p_team_id, p_player_id)
      order by created_at desc, feedback_id desc
      limit 50
    ) recent
    where not exists (
      select 1 from app_private.staff_idp_feedback_reads receipt
      where (receipt.organization_id, receipt.team_id, receipt.player_id, receipt.reader_user_id, receipt.feedback_id)
        = (p_organization_id, p_team_id, p_player_id, p_actor_id, recent.feedback_id)
    )
  );
end;
$$;

revoke all on function public.staff_player_idp_feedback_has_unread(uuid, uuid, uuid, text, uuid[])
  from public, anon, authenticated, service_role;
grant execute on function public.staff_player_idp_feedback_has_unread(uuid, uuid, uuid, text, uuid[]) to service_role;
commit;
