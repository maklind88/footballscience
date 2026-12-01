create or replace function app_private.can_receive_chat_typing(channel_topic text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when channel_topic ~ '^chat-typing:[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      and (select auth.uid()) is not null
      and (select app_private.is_chat_staff())
      and coalesce(nullif(lower(btrim((select auth.jwt()) -> 'app_metadata' ->> 'status')), ''), 'active') = 'active'
    then exists (
      select 1
      from public.chat_threads thread
      where thread.id = split_part(channel_topic, ':', 2)::uuid
        and thread.archived_at is null
        and (
          (thread.type not in ('dm', 'group', 'system') and thread.visibility <> 'private')
          or exists (
            select 1
            from public.chat_thread_participants participant
            where participant.thread_id = thread.id
              and participant.user_id = (select auth.uid())
              and participant.left_at is null
          )
        )
        and (
          (thread.type not in ('team', 'medical', 'matchday', 'training', 'announcement') and thread.visibility <> 'medical')
          or exists (
            select 1
            from public.chat_team_memberships membership
            where membership.organization_id = thread.organization_id
              and (thread.team_id is null or membership.team_id = thread.team_id)
              and membership.user_id = (select auth.uid())
              and membership.status = 'active'
              and case when thread.type = 'medical' or thread.visibility = 'medical' then
                membership.role in ('admin', 'club-admin', 'team-admin', 'coach', 'medical', 'performance')
              else
                membership.role in ('admin', 'club-admin', 'team-admin', 'coach', 'scout', 'analyst', 'performance', 'medical')
              end
          )
        )
    )
    else false
  end;
$$;

revoke all on function app_private.can_receive_chat_typing(text) from public, anon, authenticated;
grant execute on function app_private.can_receive_chat_typing(text) to authenticated;

create policy "chat typing participants receive broadcast"
  on realtime.messages
  for select
  to authenticated
  using (
    extension = 'broadcast'
    and topic = (select realtime.topic())
    and (select app_private.can_receive_chat_typing(realtime.topic()))
  );
