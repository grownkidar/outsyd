create table public.beta_feedback (
  id bigint generated always as identity primary key,
  privy_did text not null references public.profiles (privy_did) on delete cascade,
  request_id uuid not null,
  username text not null check (username ~ '^[a-z0-9_]{3,24}$'),
  kind text not null check (kind in ('suggestion','problem')),
  message text not null check (char_length(btrim(message)) between 1 and 1000),
  created_at timestamptz not null default clock_timestamp(),
  unique (privy_did, request_id)
);

create index beta_feedback_author_recent_idx on public.beta_feedback (privy_did, created_at desc);

alter table public.beta_feedback enable row level security;
revoke all on table public.beta_feedback from public, anon, authenticated, service_role;
revoke all on sequence public.beta_feedback_id_seq from public, anon, authenticated, service_role;
grant select, insert on table public.beta_feedback to service_role;
grant usage on sequence public.beta_feedback_id_seq to service_role;

create function public.outsyd_submit_beta_feedback(
  p_did text, p_request_id uuid, p_username text, p_kind text, p_message text
)
returns boolean
language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_did, 6627));

  -- Retries of the same submission succeed without creating another message.
  if exists (select 1 from public.beta_feedback where privy_did = p_did and request_id = p_request_id) then
    return true;
  end if;

  if (select count(*) from public.beta_feedback
      where privy_did = p_did and created_at >= clock_timestamp() - interval '1 minute') >= 5 then
    return false;
  end if;

  insert into public.beta_feedback (privy_did, request_id, username, kind, message)
  values (p_did, p_request_id, p_username, p_kind, btrim(p_message));
  return true;
end;
$$;

revoke all on function public.outsyd_submit_beta_feedback(text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.outsyd_submit_beta_feedback(text, uuid, text, text, text) to service_role;
