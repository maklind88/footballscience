-- migration-safety: allow-destructive
-- Scope reviewed: only consume/expire rows of the two NEW single-use tables.
-- Never remove or modify an auth user, player link, existing session or work.
-- Short-lived, service-only recovery state. Never store a password, OTP, plain
-- IP/email, refresh token or the browser's random ticket in these tables.
create table app_private.staff_recovery_limits (
  bucket text primary key,
  attempts integer not null,
  expires_at timestamptz not null
);
create index staff_recovery_limit_expiry on app_private.staff_recovery_limits(expires_at);
create table app_private.staff_recovery_tickets (
  ticket_hash text primary key,
  user_id uuid not null unique references auth.users(id) on delete cascade,
  account_version timestamptz not null,
  sealed_session text not null,
  expires_at timestamptz not null
);
alter table app_private.staff_recovery_limits enable row level security;
alter table app_private.staff_recovery_tickets enable row level security;
revoke all on table app_private.staff_recovery_limits, app_private.staff_recovery_tickets
  from public, anon, authenticated, service_role;

create function app_private.staff_password_recovery(
  p_action text, p_network text, p_address text default null, p_user uuid default null,
  p_ticket text default null, p_session text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  now_at timestamptz := clock_timestamp();
  invalid constant jsonb := '{"status":"invalid"}'::jsonb;
  account record;
  ticket app_private.staff_recovery_tickets%rowtype;
  hits integer;
begin
  if p_action is null or p_action not in ('request', 'verify', 'issue', 'consume')
     or p_network is null or p_network !~ '^[0-9a-f]{64}$' then return invalid; end if;
  delete from app_private.staff_recovery_limits where bucket in (
    select bucket from app_private.staff_recovery_limits where expires_at <= now_at
    order by expires_at limit 100 for update skip locked
  );
  delete from app_private.staff_recovery_tickets where expires_at <= now_at;

  if p_action <> 'issue' then
    insert into app_private.staff_recovery_limits as l values ('ip:' || p_network, 1, now_at + interval '1 minute')
      on conflict (bucket) do update set
        attempts = case when l.expires_at <= now_at then 1 else l.attempts+1 end,
        expires_at = case when l.expires_at <= now_at then excluded.expires_at else l.expires_at end
      returning attempts into hits;
    if hits > 30 then return '{"status":"blocked"}'::jsonb; end if;
  end if;

  if p_action in ('issue','consume') and (p_ticket is null or p_ticket !~ '^[0-9a-f]{64}$') then
    return invalid;
  end if;
  if p_action = 'consume' then
    -- The delete also serializes simultaneous completions across API instances.
    delete from app_private.staff_recovery_tickets where ticket_hash = p_ticket returning * into ticket;
    if not found or ticket.expires_at <= now_at then return invalid; end if;
  else
    if p_address is null or length(p_address) not between 3 and 254 then return invalid; end if;
    if p_action in ('request','verify') then
      insert into app_private.staff_recovery_limits as l values (
        p_action || ':' || encode(sha256(convert_to(lower(p_address),'UTF8')), 'hex'), 1, now_at + interval '15 minutes'
      ) on conflict (bucket) do update set
        attempts = case when l.expires_at <= now_at then 1 else l.attempts+1 end,
        expires_at = case when l.expires_at <= now_at then excluded.expires_at else l.expires_at end
      returning attempts into hits;
      if (p_action = 'request' and hits > 3) or (p_action = 'verify' and hits > 6) then
        return '{"status":"limited"}'::jsonb;
      end if;
    end if;
  end if;

  -- Trust the auth service's app metadata, never editable profile fields.
  select u.id, u.updated_at, u.recovery_sent_at into account from auth.users u
    where (case when p_action = 'consume' then u.id = ticket.user_id else lower(u.email) = lower(p_address) end)
      and (p_user is null or u.id = p_user)
      and u.deleted_at is null and u.email_confirmed_at is not null
      and (u.banned_until is null or u.banned_until <= now_at)
      and u.raw_app_meta_data->>'status' = 'active'
      and u.raw_app_meta_data->>'role' in ('admin','club-admin','team-admin','coach','scout','analyst','performance','medical','guest')
      and not exists (select 1 from public.performance_player_accounts a where a.user_id = u.id);
  if not found then return invalid; end if;
  if p_action = 'consume' then
    if account.updated_at is distinct from ticket.account_version then return invalid; end if;
    return jsonb_build_object('status','ok','user_id',account.id,'session',ticket.sealed_session);
  end if;
  if p_action = 'verify' and (account.recovery_sent_at is null or account.recovery_sent_at <= now_at - interval '15 minutes') then
    return invalid;
  end if;
  if p_action = 'issue' then
    if p_user is null or p_session is null or length(p_session) not between 32 and 65536 then return invalid; end if;
    insert into app_private.staff_recovery_tickets values (
      p_ticket, account.id, account.updated_at, p_session, now_at + interval '5 minutes'
    ) on conflict (user_id) do update set
      ticket_hash = excluded.ticket_hash, sealed_session = excluded.sealed_session,
      account_version = excluded.account_version, expires_at = excluded.expires_at;
  end if;
  return jsonb_build_object('status','ok','user_id',account.id);
end;
$$;

revoke all on function app_private.staff_password_recovery(text,text,text,uuid,text,text) from public, anon, authenticated;
grant execute on function app_private.staff_password_recovery(text,text,text,uuid,text,text) to service_role;

create function public.staff_password_recovery(
  p_action text, p_network text, p_address text default null, p_user uuid default null,
  p_ticket text default null, p_session text default null
) returns jsonb language sql security invoker set search_path = ''
as $$
  select app_private.staff_password_recovery(p_action,p_network,p_address,p_user,p_ticket,p_session);
$$;

revoke all on function public.staff_password_recovery(text,text,text,uuid,text,text) from public, anon, authenticated;
grant execute on function public.staff_password_recovery(text,text,text,uuid,text,text) to service_role;
notify pgrst, 'reload schema';
