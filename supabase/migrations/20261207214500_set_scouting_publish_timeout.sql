-- Publishing a full first Scouting dataset atomically can exceed the default
-- PostgREST statement timeout. Scope the allowance to this validated RPC only.

alter function public.publish_scouting_dataset_version(uuid, uuid, boolean)
  set statement_timeout = '30s';

