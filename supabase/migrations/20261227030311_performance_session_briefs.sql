-- Separate coach-facing text from clinical data, check-ins and private load plans.
create table public.performance_session_briefs (
  organization_id uuid not null,
  team_id uuid not null,
  activity_id text not null check (char_length(activity_id) between 1 and 180),
  activity_date date not null,
  revision integer not null check (revision > 0),
  owner_role text not null check (owner_role in ('performance','head-coach','assistant-coach')),
  message text not null check (char_length(btrim(message)) between 1 and 400),
  published_by uuid not null,
  published_at timestamptz not null default now(),
  primary key (organization_id, team_id, activity_id, activity_date, revision),
  foreign key (team_id, organization_id) references public.platform_teams(id, organization_id) on delete restrict
);
create table public.performance_brief_receipts (
  organization_id uuid not null,
  team_id uuid not null,
  activity_id text not null,
  activity_date date not null,
  revision integer not null,
  reader_id uuid not null,
  read_at timestamptz not null default now(),
  primary key (organization_id, team_id, activity_id, activity_date, revision, reader_id),
  foreign key (organization_id, team_id, activity_id, activity_date, revision)
    references public.performance_session_briefs(organization_id, team_id, activity_id, activity_date, revision) on delete restrict
);
alter table public.performance_session_briefs enable row level security;
alter table public.performance_brief_receipts enable row level security;
revoke all on public.performance_session_briefs, public.performance_brief_receipts from public, anon, authenticated, service_role;
grant select, insert on public.performance_session_briefs, public.performance_brief_receipts to service_role;

create function public.performance_session_brief(
  p_actor uuid, p_org uuid, p_team uuid, p_activity text, p_date date, p_action text,
  p_expected integer, p_owner text, p_message text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  entry public.performance_session_briefs%rowtype;
  can_publish boolean;
  can_ack boolean;
begin
  can_publish := coalesce(app_private.leaderboard_actor_has_role(p_actor,p_org,p_team,
    array['admin','club-admin','team-admin','performance']),false);
  can_ack := coalesce(app_private.leaderboard_actor_has_role(p_actor,p_org,p_team,array['coach']),false);
  if not (can_publish or can_ack) or p_action is null or p_action not in ('read','publish','ack') then
    return null;
  end if;
  if p_action <> 'read' then
    perform pg_advisory_xact_lock(hashtextextended(concat_ws('|',p_org,p_team,p_activity,p_date),0));
  end if;
  select * into entry from public.performance_session_briefs
    where organization_id = p_org and team_id = p_team and activity_id = p_activity and activity_date = p_date
    order by revision desc limit 1;
  if p_action <> 'read' and coalesce(entry.revision,0) is distinct from p_expected then
    return jsonb_build_object('conflict',true);
  end if;
  if p_action = 'publish' then
    if not can_publish then return null; end if;
    insert into public.performance_session_briefs
      (organization_id, team_id, activity_id, activity_date, revision, owner_role, message, published_by)
      values (p_org,p_team,p_activity,p_date,p_expected+1,p_owner,btrim(p_message),p_actor)
      returning * into entry;
  elsif p_action = 'ack' then
    if not can_ack or entry.revision is null or entry.published_by = p_actor then return null; end if;
    insert into public.performance_brief_receipts
      (organization_id,team_id,activity_id,activity_date,revision,reader_id)
      values (p_org,p_team,p_activity,p_date,p_expected,p_actor) on conflict do nothing;
  end if;
  return jsonb_build_object('revision',coalesce(entry.revision,0),'message',entry.message,
    'owner',entry.owner_role,'publishedAt',entry.published_at,'canPublish',can_publish,
    'canAck',can_ack and entry.published_by is distinct from p_actor,
    'readByMe',exists(select from public.performance_brief_receipts r where
      (r.organization_id,r.team_id,r.activity_id,r.activity_date,r.revision,r.reader_id)
      = (p_org,p_team,p_activity,p_date,entry.revision,p_actor)),
    'receipts',(select count(*) from public.performance_brief_receipts r where
      (r.organization_id,r.team_id,r.activity_id,r.activity_date,r.revision)
      = (p_org,p_team,p_activity,p_date,entry.revision)));
end;
$$;
revoke all on function public.performance_session_brief(uuid,uuid,uuid,text,date,text,integer,text,text) from public,anon,authenticated;
grant execute on function public.performance_session_brief(uuid,uuid,uuid,text,date,text,integer,text,text) to service_role;

-- The API supplies the schedule IDs for the requested week, never a client-supplied player ID.
create function public.read_performance_own_week(p_user uuid,p_player text,p_week date,p_activities text[])
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('playerId',a.player_id,'plans',coalesce((
    select jsonb_agg(jsonb_build_object('activityId',r.activity_id,'distance',r.distance_m,
      'hsr',r.hsr_m,'sprint',r.sprint_m))
    from (
      select distinct on (l.activity_id) l.activity_id,l.distance_m,l.hsr_m,l.sprint_m
      from public.performance_load_records l
      where l.organization_id=a.organization_id and l.team_id=a.team_id and l.kind='plan'
        and l.subject_key='player:'||a.player_id and l.activity_id=any(p_activities)
      order by l.activity_id,l.revision desc
    ) r
  ),'[]'::jsonb),'gps',coalesce((
    select jsonb_agg(jsonb_build_object('activityId',item->'activityId','playerId',a.player_id,
      'metrics',jsonb_build_object('distance',item#>'{metrics,distance}','hsr',item#>'{metrics,hsr}',
      'sprint',item#>'{metrics,sprint}'),'comparable',item->'comparable'))
    from public.performance_gps_week_snapshots s
    join public.performance_gps_imports g using(organization_id,team_id,dataset_sha256)
    cross join lateral jsonb_array_elements(s.observations) as entries(item)
    where s.team_id=a.team_id and s.organization_id=a.organization_id and s.week_start=p_week
      and g.is_current and item->>'playerId'=a.player_id and item->>'activityId'=any(p_activities)
  ),'[]'::jsonb))
  from public.performance_player_accounts a
  join public.platform_teams t on t.id=a.team_id and t.organization_id=a.organization_id
  join public.platform_organizations o on o.id=a.organization_id
  where a.user_id=p_user and a.player_id=p_player and a.revoked_at is null and a.demo_until is null
    and app_private.performance_eligible_account(p_user)
    and t.status='active' and t.deleted_at is null and o.status='active' and o.deleted_at is null
    and t.metadata->>'legacyTeamId'='team-north-carolina-courage'
    and o.metadata->>'legacyOrganization'='football-science-live';
$$;
revoke all on function public.read_performance_own_week(uuid,text,date,text[]) from public,anon,authenticated;
grant execute on function public.read_performance_own_week(uuid,text,date,text[]) to service_role;

-- Optional, non-clinical reason for one exact saved target version. Existing saves stay compatible.
create table public.performance_plan_reasons (
  organization_id uuid not null, team_id uuid not null,
  kind text not null check (kind = 'plan'), subject_key text not null, activity_id text not null,
  revision integer not null,
  reason text not null check (reason in ('match','role','minutes','periodization','individual')),
  primary key (organization_id,team_id,kind,subject_key,activity_id,revision),
  foreign key (organization_id,team_id,kind,subject_key,activity_id,revision)
    references public.performance_load_records(organization_id,team_id,kind,subject_key,activity_id,revision) on delete restrict
);
alter table public.performance_plan_reasons enable row level security;
revoke all on public.performance_plan_reasons from public, anon, authenticated, service_role;
grant select,insert on public.performance_plan_reasons to service_role;

create function public.save_explained_performance_load_records(
  p_actor_id uuid,p_organization_id uuid,p_team_id uuid,p_records jsonb,p_reason text
) returns void language plpgsql security invoker set search_path = '' as $$
begin
  -- The existing save enforces team permissions and optimistic version checks, in the same transaction.
  perform public.save_performance_load_records(p_actor_id,p_organization_id,p_team_id,p_records);
  insert into public.performance_plan_reasons (organization_id,team_id,kind,subject_key,activity_id,revision,reason)
    select p_organization_id,p_team_id,kind,subject_key,activity_id,base_revision+1,p_reason
    from jsonb_to_recordset(p_records) as input(kind text,subject_key text,activity_id text,base_revision integer);
end;
$$;
revoke all on function public.save_explained_performance_load_records(uuid,uuid,uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.save_explained_performance_load_records(uuid,uuid,uuid,jsonb,text) to service_role;

create function public.revisions_performance_load_records(
  p_actor_id uuid,p_organization_id uuid,p_team_id uuid,p_subject text,p_activity text
) returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(recent) order by recent.revision desc),'[]'::jsonb)
  from (
    select l.revision,l.updated_at as "savedAt",l.distance_m as distance,l.hsr_m as hsr,l.sprint_m as sprint,r.reason
    from public.performance_load_records l left join public.performance_plan_reasons r
      using (organization_id,team_id,kind,subject_key,activity_id,revision)
    where l.organization_id=p_organization_id and l.team_id=p_team_id and l.kind='plan'
      and l.subject_key=p_subject and l.activity_id=p_activity
      and app_private.leaderboard_actor_has_role(p_actor_id,p_organization_id,p_team_id,
        array['admin','club-admin','team-admin','performance'])
    order by l.revision desc limit 10
  ) recent;
$$;
revoke all on function public.revisions_performance_load_records(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.revisions_performance_load_records(uuid,uuid,uuid,text,text) to service_role;
