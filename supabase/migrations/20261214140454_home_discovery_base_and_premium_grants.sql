create table public.member_event_search_interests (
  privy_did text not null check (privy_did like 'did:privy:%'),
  category text not null check (char_length(category) between 1 and 60),
  searched_at timestamptz not null default now(),
  primary key (privy_did, category)
);

create table public.pro_premium_access_grants (
  privy_did text not null check (privy_did like 'did:privy:%'),
  domain text not null check (domain in ('test','live')),
  expires_at timestamptz not null,
  reason text not null check (char_length(trim(reason)) between 1 and 500),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (privy_did, domain)
);

alter table public.member_event_search_interests enable row level security;
alter table public.pro_premium_access_grants enable row level security;
revoke all on public.member_event_search_interests, public.pro_premium_access_grants from public, anon, authenticated;
grant select, insert, update, delete on public.member_event_search_interests to service_role;
grant select on public.pro_premium_access_grants to service_role;

create or replace function public.outsyd_pro_plan(p_did text,p_domain text)
returns text language sql stable security invoker set search_path='' as $$
  select case when exists (
    select from public.pro_premium_access_grants where privy_did=p_did and domain=p_domain
      and revoked_at is null and expires_at>now()
  ) then 'premium' else (
    select plan from public.pro_memberships where privy_did=p_did and domain=p_domain and paid_until>now()
  ) end
  where not exists (select from public.member_settings where privy_did=p_did and deactivated_at is not null)
$$;

create function public.outsyd_events_with_ticket_availability(p_events uuid[])
returns table(event_id uuid) language sql stable security invoker set search_path='' as $$
  select distinct tier.event_id from public.ticket_types tier
  where tier.event_id=any(p_events) and tier.active and tier.capacity > (
    select coalesce(sum(purchase.quantity),0) from public.orders purchase
    where purchase.ticket_type_id=tier.id
      and (purchase.status='paid' or (purchase.status='pending' and purchase.expires_at>now()))
  )
$$;

revoke execute on function public.outsyd_events_with_ticket_availability(uuid[]) from public, anon, authenticated;
grant execute on function public.outsyd_events_with_ticket_availability(uuid[]) to service_role;

alter table public.orders drop constraint orders_chain_id_check,
  add constraint orders_chain_id_check check (chain_id in (1, 11155111, 8453, 84532));
alter table public.tickets drop constraint tickets_chain_id_check,
  add constraint tickets_chain_id_check check (chain_id in (1, 11155111, 8453, 84532));
