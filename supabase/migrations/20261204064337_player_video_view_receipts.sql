begin;
set local lock_timeout = '5s';

-- The first view belongs to the exact player grant, including for unit clips.
alter table public.video_portable_media_share_targets
  add column if not exists player_viewed_at timestamptz;

create or replace function public.record_player_video_view(p_asset_id uuid, p_player_id text)
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  grant_id uuid;
  first_viewed_at timestamptz;
begin
  -- Lock in the same order used by revocation: asset, then grant.
  perform asset.id
  from public.video_portable_media_assets asset
  where asset.id = p_asset_id
    and asset.organization_id = 'club-ncc' and asset.team_id = 'team-ncc-first'
    and asset.status = 'ready' and asset.visibility = 'targets' and asset.published_at is not null
    and asset.clip_id is not null and asset.export_manifest_id is not null
    and asset.manifest->>'delivery' = 'player-clip'
  for share;
  if not found then return null; end if;

  select target.id, target.player_viewed_at into grant_id, first_viewed_at
  from public.video_portable_media_share_targets target
  where target.asset_id = p_asset_id
    and target.organization_id = 'club-ncc' and target.team_id = 'team-ncc-first'
    and target.target_type = 'player' and target.target_id = p_player_id
    and target.status = 'active' and target.access_level = 'view'
  for update;
  if not found then return null; end if;
  if first_viewed_at is not null then return first_viewed_at; end if;

  update public.video_portable_media_share_targets
  set player_viewed_at = clock_timestamp()
  where id = grant_id
  returning player_viewed_at into first_viewed_at;
  return first_viewed_at;
end;
$$;

revoke all on function public.record_player_video_view(uuid, text) from public, anon, authenticated;
grant execute on function public.record_player_video_view(uuid, text) to service_role;

commit;
