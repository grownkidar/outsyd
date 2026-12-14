-- Preserve the original Outsyd draft when installing the ticketing schema in that project.
-- Its events and tickets use different identities and constraints from the application.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'events'
      and column_name = 'event_date' and data_type = 'timestamp without time zone'
  ) and exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'tickets' and column_name = 'ticket_code'
  ) and to_regclass('public.payments') is not null
    and to_regclass('public.users') is not null
    and to_regclass('public.wallet') is not null then
    perform set_config('lock_timeout', '5s', true);
    lock table public.events, public.tickets, public.payments, public.users, public.wallet in access exclusive mode;
    create schema outsyd_draft;
    alter table public.events set schema outsyd_draft;
    alter table public.tickets set schema outsyd_draft;
    alter table public.payments set schema outsyd_draft;
    alter table public.users set schema outsyd_draft;
    alter table public.wallet set schema outsyd_draft;
    revoke all on schema outsyd_draft from public, anon, authenticated;
    revoke all on all tables in schema outsyd_draft from public, anon, authenticated;
    revoke all on all sequences in schema outsyd_draft from public, anon, authenticated;
  end if;
end;
$$;

create table public.events (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null check (char_length(title) between 1 and 100),
  description text not null,
  starts_at timestamptz not null,
  venue text not null,
  city text not null,
  category text not null,
  image_url text not null,
  featured boolean not null default false,
  published boolean not null default false
);

create table public.ticket_types (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id),
  name text not null,
  price_kobo integer not null check (price_kobo > 0),
  eth_wei text check (eth_wei ~ '^[1-9][0-9]{0,29}$'),
  capacity integer not null check (capacity > 0),
  active boolean not null default true,
  unique (event_id, name)
);

create table public.orders (
  id uuid primary key,
  ticket_type_id uuid not null references public.ticket_types(id),
  privy_did text not null check (privy_did like 'did:privy:%'),
  wallet_address text not null check (wallet_address ~ '^0x[0-9a-f]{40}$'),
  method text not null check (method in ('card', 'bank_transfer', 'eth')),
  price_kobo integer not null check (price_kobo > 0),
  eth_wei text,
  chain_id integer not null check (chain_id in (1, 11155111)),
  treasury_address text check (treasury_address ~ '^0x[0-9a-f]{40}$'),
  checkout_url text,
  submitted_hash text check (submitted_hash ~ '^0x[0-9a-f]{64}$'),
  payment_ref text unique,
  last_checked_at timestamptz,
  status text not null default 'pending' check (status in ('pending','paid','payment_review')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  paid_at timestamptz,
  check (expires_at > created_at),
  check ((method = 'eth' and eth_wei ~ '^[1-9][0-9]{0,29}$' and eth_wei is not null and treasury_address is not null)
    or (method <> 'eth' and eth_wei is null and treasury_address is null)),
  check ((status = 'pending' and paid_at is null and payment_ref is null)
    or (status <> 'pending' and paid_at is not null and payment_ref is not null))
);

create table public.tickets (
  order_id uuid primary key references public.orders(id),
  chain_id integer not null check (chain_id in (1, 11155111)),
  contract_address text not null check (contract_address ~ '^0x[0-9a-f]{40}$'),
  token_id text not null check (token_id ~ '^[1-9][0-9]{0,38}$'),
  mint_raw text check (mint_raw ~ '^0x[0-9a-f]+$'),
  mint_hash text check (mint_hash ~ '^0x[0-9a-f]{64}$'),
  lease_token uuid,
  lease_until timestamptz,
  minted_at timestamptz,
  attempts integer not null default 0,
  retry_after timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (chain_id, contract_address, token_id),
  check (minted_at is null or mint_hash is not null),
  check ((lease_token is null) = (lease_until is null))
);

create index events_upcoming on public.events (starts_at) where published;
create index orders_inventory on public.orders (ticket_type_id, status, expires_at);
create index orders_buyer on public.orders (privy_did, created_at desc);
create index orders_unsettled on public.orders (last_checked_at nulls first, created_at) where status = 'pending';
create index tickets_to_mint on public.tickets (retry_after, created_at) where minted_at is null;

do $$
begin
  if to_regclass('outsyd_draft.events') is not null then
    insert into public.events (slug, title, description, starts_at, venue, city, category, image_url)
    select 'draft-event-' || id, left(coalesce(nullif(trim(title), ''), 'Untitled event'), 100),
      coalesce(description, ''), event_date at time zone 'Africa/Lagos', 'Venue to be confirmed',
      coalesce(nullif(trim(location), ''), 'To be confirmed'), coalesce(nullif(trim(category), ''), 'Other'),
      coalesce(nullif(trim(image_url), ''), '/media/hero.jpg')
    from outsyd_draft.events
    where event_date is not null and id > 0
    on conflict (slug) do nothing;
  end if;
end;
$$;

alter table public.events enable row level security;
alter table public.ticket_types enable row level security;
alter table public.orders enable row level security;
alter table public.tickets enable row level security;
revoke all on public.events, public.ticket_types, public.orders, public.tickets from anon, authenticated;
grant select, insert, update, delete on public.events, public.ticket_types, public.orders, public.tickets to service_role;

create function public.reserve_outsyd_order(
  p_id uuid, p_tier uuid, p_did text, p_wallet text, p_method text, p_chain int, p_treasury text
) returns public.orders language plpgsql security invoker set search_path = '' as $$
declare
  tier public.ticket_types;
  event_row public.events;
  new_order public.orders;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text, 238));
  select * into new_order from public.orders where id = p_id;
  if found then
    if new_order.privy_did <> p_did or new_order.wallet_address <> p_wallet or
       new_order.ticket_type_id <> p_tier or new_order.method <> p_method then
      raise exception 'Checkout reference is already in use.';
    end if;
    return new_order;
  end if;

  select * into tier from public.ticket_types where id = p_tier for update;
  if not found or not tier.active then raise exception 'Tickets are unavailable.'; end if;
  select * into event_row from public.events where id = tier.event_id;
  if not event_row.published or event_row.starts_at <= now() then raise exception 'Ticket sales are closed.'; end if;

  if p_method = 'eth' and tier.eth_wei is null then raise exception 'ETH checkout is unavailable.'; end if;
  if (select count(*) from public.orders where ticket_type_id = p_tier and
        (status = 'paid' or (status = 'pending' and expires_at > now()))) >= tier.capacity then
    raise exception 'This ticket type is sold out or temporarily held.';
  end if;
  if (select count(*) from public.orders where privy_did = p_did and ticket_type_id = p_tier
      and status = 'pending' and expires_at > now()) >= 3 then
    raise exception 'Too many active reservations. Resume a checkout in My tickets.';
  end if;

  insert into public.orders (id, ticket_type_id, privy_did, wallet_address, method, price_kobo, eth_wei, chain_id, treasury_address, expires_at)
  values (p_id, p_tier, p_did, p_wallet, p_method, tier.price_kobo,
    case when p_method = 'eth' then tier.eth_wei end, p_chain,
    case when p_method = 'eth' then p_treasury end, least(event_row.starts_at, now() + interval '30 minutes'))
  returning * into new_order;
  return new_order;
end;
$$;

create function public.settle_outsyd_order(
  p_id uuid, p_ref text, p_paid_at timestamptz, p_contract text, p_token text
) returns text language plpgsql security invoker set search_path = '' as $$
declare
  order_row public.orders;
  tier public.ticket_types;
  next_status text := 'paid';
begin
  select * into strict order_row from public.orders where id = p_id;
  select * into strict tier from public.ticket_types where id = order_row.ticket_type_id for update;
  select * into strict order_row from public.orders where id = p_id for update;
  if order_row.status <> 'pending' then return order_row.status; end if;

  if p_paid_at < order_row.created_at - interval '10 seconds'
    or p_paid_at > order_row.expires_at
    or (select count(*) from public.orders where ticket_type_id = tier.id and id <> p_id and
        (status = 'paid' or (status = 'pending' and expires_at > now()))) >= tier.capacity then
    next_status := 'payment_review';
  end if;

  update public.orders set status = next_status, paid_at = p_paid_at, payment_ref = p_ref where id = p_id;
  if next_status = 'paid' then
    insert into public.tickets (order_id, chain_id, contract_address, token_id) values (p_id, order_row.chain_id, p_contract, p_token);
  end if;
  return next_status;
end;
$$;

create function public.claim_outsyd_ticket(p_lease uuid)
returns setof public.tickets language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(81778374);
  if exists (select 1 from public.tickets where lease_until > now()) then return; end if;
  return query
    update public.tickets t set lease_token = p_lease, lease_until = now() + interval '90 seconds', attempts = attempts + 1
    where order_id = (select order_id from public.tickets where minted_at is null and retry_after <= now()
      and (mint_raw is not null or not exists (select 1 from public.tickets inflight where inflight.mint_raw is not null))
      order by retry_after, created_at limit 1 for update skip locked)
    returning t.*;
end;
$$;

revoke execute on function public.reserve_outsyd_order(uuid,uuid,text,text,text,int,text),
  public.settle_outsyd_order(uuid,text,timestamptz,text,text), public.claim_outsyd_ticket(uuid) from public, anon, authenticated;
grant execute on function public.reserve_outsyd_order(uuid,uuid,text,text,text,int,text),
  public.settle_outsyd_order(uuid,text,timestamptz,text,text), public.claim_outsyd_ticket(uuid) to service_role;
