create table if not exists public.privy_webhook_events (
  event_key text primary key,
  svix_id text not null,
  event_type text not null,
  payload jsonb not null,
  received_at timestamptz not null default now()
);
alter table public.privy_webhook_events enable row level security;
revoke all on public.privy_webhook_events from anon, authenticated;
create index if not exists privy_webhook_events_received_at_idx on public.privy_webhook_events (received_at desc);
