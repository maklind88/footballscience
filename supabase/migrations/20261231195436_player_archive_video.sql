-- A player archive hides one delivery from the current feed. Revocation still
-- removes access to the asset and every grant, including archived recipients.
begin;
set local lock_timeout = '5s';

alter table public.video_portable_media_share_targets
  add column player_archived_at timestamptz,
  add column player_archive_recipient uuid,
  add column player_archive_linked_at timestamptz,
  add constraint video_player_archive_binding check (
    num_nonnulls(player_archived_at,player_archive_recipient,player_archive_linked_at) = 0
    or (num_nonnulls(player_archived_at,player_archive_recipient,player_archive_linked_at) = 3
      and target_type='player' and access_level='view' and player_archive_linked_at<=player_archived_at)
  );

create index video_player_archive_idx on public.video_portable_media_share_targets
  (player_archive_recipient,target_id,player_archived_at desc) where player_archived_at is not null and status='active';

-- Guard an in-flight receipt that started just before archiving. The receipt
-- column is optional on older deployments.
create function app_private.guard_archived_video_receipt()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if (to_jsonb(new)->'player_viewed_at') is distinct from (to_jsonb(old)->'player_viewed_at') then
    return null;
  end if;
  return new;
end;
$$;
revoke all on function app_private.guard_archived_video_receipt() from public,anon,authenticated;
create trigger video_archive_guard_receipt before update on public.video_portable_media_share_targets
  for each row when (old.player_archived_at is not null)
  execute function app_private.guard_archived_video_receipt();

create function public.set_player_video_archive(p_actor_id uuid,p_asset_id uuid,p_player_id text,p_archived boolean)
returns boolean language plpgsql security invoker set search_path='' as $$
declare
  account record;
  published timestamptz;
begin
  if p_archived is null or p_actor_id is null then return false; end if;
  -- Follow the receipt and revoke lock order. Do not trust a client-supplied owner.
  select a.published_at into published from public.video_portable_media_assets a
  where a.id=p_asset_id and a.owner_id=p_actor_id::text and a.organization_id='club-ncc'
    and a.team_id='team-ncc-first' and a.status='ready' and a.visibility='targets'
    and a.archived_at is null and a.revoked_at is null and a.published_at<=statement_timestamp()
    and a.manifest->>'delivery'='player-clip' and a.clip_id is not null and a.export_manifest_id is not null
    and btrim(a.title)<>''
  for share;
  if not found then return false; end if;

  select b.user_id,b.linked_at into strict account
  from public.performance_player_accounts b
  join lateral app_private.idp_player_goal_attempt_scope(b.user_id,p_player_id) s using(organization_id,team_id)
  where b.player_id=p_player_id and b.revoked_at is null and b.demo_until is null and b.linked_at<=published
    and app_private.leaderboard_actor_has_role(p_actor_id,b.organization_id,b.team_id,
      array['admin','club-admin','team-admin','coach','analyst']);

  update public.video_portable_media_share_targets t
  set player_archived_at=case when p_archived then statement_timestamp() end,
      player_archive_recipient=case when p_archived then account.user_id end,
      player_archive_linked_at=case when p_archived then account.linked_at end
  where t.organization_id='club-ncc' and t.team_id='team-ncc-first' and t.asset_id=p_asset_id
    and t.target_type='player' and t.target_id=p_player_id and t.status='active' and t.access_level='view'
    and t.archived_at is null and (
      (p_archived and t.player_archived_at is null)
      or (not p_archived and t.player_archive_recipient=account.user_id and t.player_archive_linked_at=account.linked_at)
    );
  return found;
exception when no_data_found or too_many_rows then return false;
end;
$$;

create function app_private.player_archived_video(p_user_id uuid,p_player_id text)
returns table(archived_at timestamptz,sort_key text,detail jsonb)
language sql stable security invoker set search_path='' as $$
  select t.player_archived_at,a.id::text,jsonb_build_object(
    'module','video','kind','video','title',btrim(a.title),'assetId',a.id,
    'day',(a.published_at at time zone 'America/New_York')::date,
    'viewed',to_jsonb(t)->>'player_viewed_at' is not null)
  from app_private.idp_player_goal_attempt_scope(p_user_id,p_player_id) s
  join public.performance_player_accounts b using(organization_id,team_id)
  join public.video_portable_media_share_targets t on t.player_archive_recipient=b.user_id
    and t.player_archive_linked_at=b.linked_at and t.target_id=b.player_id
  join public.video_portable_media_assets a on (a.organization_id,a.team_id,a.id)=(t.organization_id,t.team_id,t.asset_id)
  where b.user_id=p_user_id and b.player_id=p_player_id and b.revoked_at is null and b.demo_until is null
    and t.organization_id='club-ncc' and t.team_id='team-ncc-first' and t.target_type='player'
    and t.status='active' and t.access_level='view' and t.archived_at is null
    and t.player_archived_at between a.published_at and statement_timestamp() and a.published_at>=b.linked_at
    and a.status='ready' and a.visibility='targets' and a.revoked_at is null and a.archived_at is null
    and a.manifest->>'delivery'='player-clip' and a.clip_id is not null and a.export_manifest_id is not null
    and btrim(a.title)<>'';
$$;

create function public.can_play_archived_player_video(p_user_id uuid,p_player_id text,p_asset_id uuid)
returns boolean language sql stable security invoker set search_path='' as $$
  select exists (select 1 from app_private.player_archived_video(p_user_id,p_player_id) v
    where v.sort_key=p_asset_id::text);
$$;

revoke all on function public.set_player_video_archive(uuid,uuid,text,boolean),
  app_private.player_archived_video(uuid,text),public.can_play_archived_player_video(uuid,text,uuid)
  from public,anon,authenticated;
grant execute on function public.set_player_video_archive(uuid,uuid,text,boolean),
  app_private.player_archived_video(uuid,text),public.can_play_archived_player_video(uuid,text,uuid)
  to service_role;
commit;
