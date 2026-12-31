-- Ending, removing or replacing a meal never publishes an archive. Only the
-- explicit staff action retains a private summary of the last shared meals.
begin;
set local lock_timeout = '5s';

-- A question, draft edit or receipt must never refresh the sharing date.
alter table app_private.nutrition_weeks add column plan_shared_at timestamptz;
create function app_private.nutrition_archive_publication()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if not new.record ? 'live' then
    new.plan_shared_at := null;
  elsif tg_op='INSERT' or new.publication is distinct from old.publication then
    new.plan_shared_at := now();
  else
    new.plan_shared_at := old.plan_shared_at;
  end if;
  return new;
end;
$$;
revoke all on function app_private.nutrition_archive_publication() from public,anon,authenticated,service_role;
create trigger nutrition_archive_publication before insert or update on app_private.nutrition_weeks
  for each row execute function app_private.nutrition_archive_publication();

create table app_private.nutrition_plan_archive (
  team_id uuid not null references app_private.nutrition_club(team_id),
  player_id text not null,
  recipient uuid not null references auth.users(id) on delete cascade,
  linked_at timestamptz not null,
  batch uuid not null,
  monday date not null check (extract(isodow from monday)=1),
  meals text not null check (length(meals) between 1 and 5000),
  archived_at timestamptz not null default now(),
  archived_by uuid not null,
  revoked_at timestamptz,
  revoked_by uuid,
  primary key(team_id,player_id,batch,monday)
);
alter table app_private.nutrition_plan_archive enable row level security;
revoke all on app_private.nutrition_plan_archive from public,anon,authenticated,service_role;
grant select,insert on app_private.nutrition_plan_archive to service_role;
grant update (revoked_at,revoked_by) on app_private.nutrition_plan_archive to service_role;

create function app_private.player_archived_nutrition(p_user_id uuid,p_player_id text)
returns table (archived_at timestamptz,sort_key text,detail jsonb)
language sql stable security invoker set search_path='' as $$
  select n.archived_at, n.batch::text||n.monday::text,
    jsonb_build_object('module','nutrition','kind','plan','day',n.monday,
      'title','Personal meal plan · '||to_char(n.monday,'FMDD Mon YYYY'),
      'description',n.meals)
  from app_private.idp_player_goal_attempt_scope(p_user_id,p_player_id) s
  join public.performance_player_accounts a using(organization_id,team_id)
  join app_private.nutrition_plan_archive n using(team_id,player_id)
  where a.user_id=p_user_id and a.player_id=p_player_id and a.revoked_at is null and a.demo_until is null
    and n.recipient=a.user_id and n.linked_at=a.linked_at and n.archived_at>=a.linked_at
    and n.revoked_at is null;
$$;

-- This wrapper uses the existing assignment checks and revision lock. It
-- never accepts a meal description or combines an archive with a normal save.
create function public.nutrition_staff_workspace(
  p_actor uuid,p_role text,p_team uuid default null,p_expected bigint default null,
  p_document jsonb default null,p_archive jsonb default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  target uuid;
  pid text := p_archive->>'playerId';
  selected date;
  bounds jsonb;
  account uuid;
  linked timestamptz;
  group_id uuid := gen_random_uuid();
  result jsonb;
  summaries jsonb;
begin
  if p_archive is not null then
    if p_document is not null or p_expected is null or p_team is null or pid is null
      or coalesce(p_archive->>'action','') not in ('archive','revoke')
      or not coalesce(pg_input_is_valid(p_archive->>'week','date'),false)
    then raise sqlstate '22023'; end if;
    selected := (p_archive->>'week')::date;
    perform public.nutrition_staff_snapshot(p_actor,p_role,p_team,true);
    perform 1 from app_private.nutrition_club c
      where c.team_id=p_team and c.revision=p_expected for update;
    if not found then raise sqlstate '40001'; end if;
    if p_archive->>'action'='archive' then
      select a.user_id,a.linked_at into strict account,linked
        from public.performance_player_accounts a
        where a.team_id=p_team and a.player_id=pid and a.revoked_at is null and a.demo_until is null
          and exists(select from app_private.idp_player_goal_attempt_scope(a.user_id,pid) s
            where (s.organization_id,s.team_id)=(a.organization_id,a.team_id));
      select coalesce(w.record->'range',jsonb_build_array(w.monday,w.monday+6)) into strict bounds
        from app_private.nutrition_weeks w where w.team_id=p_team and w.player_id=pid
          and w.monday=selected and w.record ? 'live';
      -- Legacy weeks have no publication time. Trust an account predating
      -- Nutrition access or a dated personal publication for that exact week.
      -- If even one week cannot be verified, leave the whole period untouched.
      if exists (
        select from app_private.nutrition_weeks w
        where w.team_id=p_team and w.player_id=pid and w.record ? 'live'
          and coalesce(w.record->'range',jsonb_build_array(w.monday,w.monday+6))=bounds
          and (w.updated_at<linked or w.plan_shared_at<linked or
            (w.plan_shared_at is null and linked>(select min(s.granted_at)
              from app_private.nutrition_staff s where s.team_id=p_team) and not exists (
              select from app_private.nutrition_club c
              cross join lateral jsonb_array_elements(c.calendar->'noticeLog') events(item)
              where c.team_id=p_team and item->>'kind'='personal' and item->>'player'=pid
                and item->>'date' between w.monday::text and (w.monday+6)::text
                and item->>'publishedAt' between to_char(linked at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
                  and to_char(w.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
            )))
      ) then raise sqlstate '42501'; end if;
      insert into app_private.nutrition_plan_archive(team_id,player_id,recipient,linked_at,batch,monday,meals,archived_by)
      select p_team,pid,account,linked,group_id,w.monday,(
        select string_agg(to_char(w.monday+(d.i::int-1),'Dy DD Mon')||' '||(m.row->>0)||' · '||
          case when length(m.row->>2)>68 then left(m.row->>2,67)||'…' else m.row->>2 end,
          E'\n' order by d.i,m.row->>0,m.slot)
        from jsonb_array_elements(w.record->'live') with ordinality d(day,i)
        cross join lateral jsonb_each(d.day) m(slot,row)
      ),p_actor
      from app_private.nutrition_weeks w
      where w.team_id=p_team and w.player_id=pid and w.record ? 'live'
        and coalesce(w.record->'range',jsonb_build_array(w.monday,w.monday+6))=bounds;
      if not found then raise sqlstate '40001'; end if;
      -- Keep the draft, pending questions and all conversation history.
      update app_private.nutrition_weeks w set
        record=case when w.record ? 'draft' then w.record-'live'-'range'-'ack'-'reply'
          when w.record ? 'chat' then w.record-'live'-'range'-'ack'-'reply'-'alerts' else '{}'::jsonb end,
        publication=gen_random_uuid(),updated_at=now(),updated_by=p_actor
      where w.team_id=p_team and w.player_id=pid and exists(
        select from app_private.nutrition_plan_archive n
        where (n.team_id,n.player_id,n.batch,n.monday)=(w.team_id,w.player_id,group_id,w.monday));
    else
      update app_private.nutrition_plan_archive n set revoked_at=now(),revoked_by=p_actor
      where n.team_id=p_team and n.player_id=pid and n.batch::text=p_archive->>'id' and n.revoked_at is null
        and exists(select from app_private.nutrition_plan_archive x where
          (x.team_id,x.player_id,x.batch,x.monday)=(n.team_id,n.player_id,n.batch,selected));
      if not found then raise sqlstate '40001'; end if;
    end if;
    update app_private.nutrition_club set revision=revision+1,updated_at=now(),updated_by=p_actor where team_id=p_team;
  end if;
  result := public.nutrition_staff_snapshot(p_actor,p_role,p_team,false,p_expected,p_document);
  target := (result->>'teamId')::uuid;
  select jsonb_agg(jsonb_build_object('id',batch,'playerId',player_id,'weeks',weeks,
    'archivedOn',(archived_at at time zone 'America/New_York')::date) order by archived_at desc)
  into summaries from (
    select n.batch,n.player_id,n.archived_at,jsonb_agg(n.monday order by n.monday) as weeks
    from app_private.nutrition_plan_archive n where n.team_id=target and n.revoked_at is null
    group by n.batch,n.player_id,n.archived_at
  ) batches;
  return result || jsonb_build_object('archives',coalesce(summaries,'[]'::jsonb));
exception when no_data_found or too_many_rows then raise sqlstate '42501';
end;
$$;

revoke all on function app_private.player_archived_nutrition(uuid,text),
  public.nutrition_staff_workspace(uuid,text,uuid,bigint,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function app_private.player_archived_nutrition(uuid,text),
  public.nutrition_staff_workspace(uuid,text,uuid,bigint,jsonb,jsonb) to service_role;
commit;
