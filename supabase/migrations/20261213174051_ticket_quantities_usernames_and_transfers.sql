alter table public.profiles add constraint profiles_username_required
  check (coalesce(jsonb_typeof(details->'username'),'')='string' and coalesce(details->>'username','') ~ '^[a-z0-9_]{3,24}$') not valid;
create unique index profiles_username_unique on public.profiles ((details->>'username'))
  where details ? 'username';

alter table public.events
  add column max_tickets_per_user int not null default 1 check (max_tickets_per_user between 1 and 10),
  add column rating numeric(2,1) check (rating between 0 and 5);
update public.events set max_tickets_per_user=4 where slug='outsyd-card-payment-test' and is_test;
alter table public.orders add column quantity int not null default 1 check (quantity between 1 and 10);

alter table public.tickets add column id uuid, add column owner_did text, add column owner_wallet text;
update public.tickets t set id=t.order_id, owner_did=o.privy_did, owner_wallet=o.wallet_address
  from public.orders o where o.id=t.order_id;
alter table public.tickets
  alter column id set not null,
  alter column owner_wallet set not null,
  add constraint tickets_owner_wallet_format check (owner_wallet ~ '^0x[0-9a-f]{40}$'),
  drop constraint tickets_pkey,
  add primary key (id);
create index tickets_order on public.tickets (order_id);
create index tickets_owner on public.tickets (owner_did, created_at desc);
create index tickets_unclaimed_wallet on public.tickets (owner_wallet) where owner_did is null;

create table public.ticket_transfers (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets(id),
  from_did text not null,
  from_wallet text not null check (from_wallet ~ '^0x[0-9a-f]{40}$'),
  to_did text,
  to_wallet text not null check (to_wallet ~ '^0x[0-9a-f]{40}$' and to_wallet <> from_wallet),
  message text check (char_length(message) <= 280),
  status text not null default 'pending' check (status in ('pending','confirmed','failed')),
  tx_raw text,
  tx_hash text,
  lease_token uuid,
  lease_until timestamptz,
  retry_after timestamptz not null default now(),
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index ticket_transfer_pending on public.ticket_transfers (ticket_id) where status='pending';
create index ticket_transfers_to_process on public.ticket_transfers (retry_after,created_at) where status='pending';
alter table public.ticket_transfers enable row level security;
revoke all on public.ticket_transfers from public, anon, authenticated;
grant select, insert, update on public.ticket_transfers to service_role;

create function public.reserve_outsyd_order(
  p_id uuid, p_tier uuid, p_did text, p_wallet text, p_method text, p_chain int, p_treasury text, p_quantity int
) returns public.orders language plpgsql security invoker set search_path = '' as $$
declare
  tier public.ticket_types;
  event_row public.events;
  new_order public.orders;
begin
  if p_quantity is null or p_quantity not between 1 and 10 then raise exception 'Choose a valid ticket quantity.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text,238));
  select * into new_order from public.orders where id=p_id;
  if found then
    if new_order.privy_did <> p_did or new_order.wallet_address <> p_wallet or new_order.ticket_type_id <> p_tier
      or new_order.method <> p_method or new_order.quantity <> p_quantity then
      raise exception 'Checkout reference is already in use.';
    end if;
    return new_order;
  end if;

  select e.* into event_row from public.events e join public.ticket_types t on t.event_id=e.id where t.id=p_tier for update of e;
  if not found or not event_row.published or event_row.starts_at <= now() then raise exception 'Ticket sales are closed.'; end if;
  select * into tier from public.ticket_types where id=p_tier and event_id=event_row.id for update;
  if not found or not tier.active then raise exception 'Tickets are unavailable.'; end if;
  if p_quantity > event_row.max_tickets_per_user then raise exception 'This event permits up to % ticket(s) per account.',event_row.max_tickets_per_user; end if;
  if p_method = 'eth' and tier.eth_wei is null then raise exception 'ETH checkout is unavailable.'; end if;
  if p_method = 'card' and tier.price_kobo::bigint*p_quantity < 5000 then raise exception 'Card payments must be at least ₦50.'; end if;
  if p_method = 'bank_transfer' and tier.price_kobo::bigint*p_quantity < 10000 then raise exception 'Bank transfers must be at least ₦100.'; end if;
  if tier.price_kobo::bigint*p_quantity > 2147483647 or
    (p_method = 'eth' and length((tier.eth_wei::numeric*p_quantity)::text) > 30) then
    raise exception 'This order amount is too large. Choose fewer tickets.';
  end if;
  if p_quantity + (select coalesce(sum(quantity),0) from public.orders where ticket_type_id=p_tier
    and (status='paid' or (status='pending' and expires_at>now()))) > tier.capacity then
    raise exception 'This ticket type is sold out or temporarily held.';
  end if;
  if p_quantity + (select coalesce(sum(o.quantity),0) from public.orders o join public.ticket_types tt on tt.id=o.ticket_type_id
    where tt.event_id=event_row.id and o.privy_did=p_did
      and (o.status='paid' or (o.status='pending' and o.expires_at>now()))) > event_row.max_tickets_per_user then
    raise exception 'Your account has reached this event’s ticket limit. Check My tickets for existing orders.';
  end if;
  insert into public.orders (id,ticket_type_id,privy_did,wallet_address,method,price_kobo,eth_wei,chain_id,treasury_address,expires_at,quantity)
  values (p_id,p_tier,p_did,p_wallet,p_method,tier.price_kobo*p_quantity,
    case when p_method='eth' then (tier.eth_wei::numeric*p_quantity)::text end,p_chain,
    case when p_method='eth' then p_treasury end,least(event_row.starts_at,now()+interval '30 minutes'),p_quantity)
  returning * into new_order;
  return new_order;
end;
$$;

create or replace function public.reserve_outsyd_order(
  p_id uuid, p_tier uuid, p_did text, p_wallet text, p_method text, p_chain int, p_treasury text
) returns public.orders language sql security invoker set search_path = '' as $$
  select public.reserve_outsyd_order(p_id,p_tier,p_did,p_wallet,p_method,p_chain,p_treasury,1)
$$;

create or replace function public.settle_outsyd_order(
  p_id uuid, p_ref text, p_paid_at timestamptz, p_contract text, p_token text
) returns text language plpgsql security invoker set search_path = '' as $$
declare
  order_row public.orders;
  tier public.ticket_types;
  event_row public.events;
  next_status text := 'paid';
  ticket_id uuid;
  token text;
begin
  select * into strict order_row from public.orders where id=p_id;
  select e.* into strict event_row from public.events e join public.ticket_types t on t.event_id=e.id
    where t.id=order_row.ticket_type_id for update of e;
  select * into strict tier from public.ticket_types where id=order_row.ticket_type_id for update;
  select * into strict order_row from public.orders where id=p_id for update;
  if order_row.status <> 'pending' then return order_row.status; end if;

  if p_paid_at < order_row.created_at - interval '10 seconds' or p_paid_at > order_row.expires_at
    or order_row.quantity + (select coalesce(sum(quantity),0) from public.orders where ticket_type_id=tier.id and id<>p_id
      and (status='paid' or (status='pending' and expires_at>now()))) > tier.capacity
    or order_row.quantity + (select coalesce(sum(o.quantity),0) from public.orders o join public.ticket_types tt on tt.id=o.ticket_type_id
      where tt.event_id=event_row.id and o.privy_did=order_row.privy_did and o.id<>p_id
        and (o.status='paid' or (o.status='pending' and o.expires_at>now()))) > event_row.max_tickets_per_user then
    next_status := 'payment_review';
  end if;

  update public.orders set status=next_status, paid_at=p_paid_at, payment_ref=p_ref where id=p_id;
  if next_status = 'paid' then
    for n in 1..order_row.quantity loop
      ticket_id := case when n=1 then p_id else gen_random_uuid() end;
      -- Additional tickets use an independent UUID and a token range above legacy UUID-derived IDs.
      token := case when n=1 then p_token else
        (340282366920938463463374607431768211456::numeric
          + ('x'||substr(replace(ticket_id::text,'-',''),1,16))::bit(64)::bigint::numeric * 18446744073709551616
          + ('x'||substr(replace(ticket_id::text,'-',''),17,16))::bit(64)::bigint::numeric
          + 170141183460469231740910675752738881536)::text end;
      insert into public.tickets (id,order_id,chain_id,contract_address,token_id,owner_did,owner_wallet)
        values (ticket_id,p_id,order_row.chain_id,p_contract,token,order_row.privy_did,order_row.wallet_address);
    end loop;
  end if;
  return next_status;
end;
$$;

create or replace function public.claim_outsyd_ticket(p_lease uuid)
returns setof public.tickets language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(81778374);
  if exists (select 1 from public.tickets where lease_until>now())
    or exists (select 1 from public.ticket_transfers where status='pending' and (lease_until>now() or tx_raw is not null)) then return; end if;
  return query
    update public.tickets t set lease_token=p_lease,lease_until=now()+interval '90 seconds',attempts=attempts+1
    where t.id=(select job.id from public.tickets job where job.minted_at is null and job.retry_after<=now()
      and (job.mint_raw is not null or not exists (select 1 from public.tickets inflight where inflight.mint_raw is not null))
      order by job.retry_after,job.created_at limit 1 for update skip locked)
    returning t.*;
end;
$$;

create function public.queue_outsyd_transfer(
  p_ticket uuid, p_sender text, p_from text, p_recipient text, p_to text, p_message text
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  ticket_row public.tickets;
  transfer_row public.ticket_transfers;
  event_start timestamptz;
begin
  select * into ticket_row from public.tickets where id=p_ticket for update;
  if not found or ticket_row.minted_at is null or ticket_row.owner_wallet<>p_from or
    (ticket_row.owner_did is not null and ticket_row.owner_did<>p_sender) then
    raise exception 'You no longer own this ticket.';
  end if;
  select e.starts_at into event_start from public.orders o join public.ticket_types t on t.id=o.ticket_type_id
    join public.events e on e.id=t.event_id where o.id=ticket_row.order_id;
  if event_start <= now() then raise exception 'Transfers close when the event starts.'; end if;
  if p_from=p_to or p_sender=p_recipient then raise exception 'Choose another recipient.'; end if;
  select * into transfer_row from public.ticket_transfers where ticket_id=p_ticket and status='pending';
  if found then
    if transfer_row.to_wallet=p_to and transfer_row.from_did=p_sender then return transfer_row.id; end if;
    raise exception 'This ticket already has a transfer in progress.';
  end if;
  insert into public.ticket_transfers (ticket_id,from_did,from_wallet,to_did,to_wallet,message)
    values (p_ticket,p_sender,p_from,p_recipient,p_to,nullif(p_message,'')) returning * into transfer_row;
  return transfer_row.id;
end;
$$;

create function public.claim_outsyd_transfer(p_lease uuid)
returns setof public.ticket_transfers language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(81778374);
  if exists (select 1 from public.tickets where lease_until>now() or mint_raw is not null)
    or exists (select 1 from public.ticket_transfers where status='pending' and lease_until>now()) then return; end if;
  return query
    update public.ticket_transfers tr set lease_token=p_lease,lease_until=now()+interval '90 seconds'
    where tr.id=(select job.id from public.ticket_transfers job where job.status='pending' and job.retry_after<=now()
      and (job.tx_raw is not null or not exists (select 1 from public.ticket_transfers inflight where inflight.status='pending' and inflight.tx_raw is not null))
      order by job.retry_after,job.created_at limit 1 for update skip locked)
    returning tr.*;
end;
$$;

create function public.confirm_outsyd_transfer(p_id uuid,p_lease uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  job public.ticket_transfers;
begin
  select * into strict job from public.ticket_transfers where id=p_id and lease_token=p_lease and status='pending' and tx_hash is not null for update;
  update public.tickets set owner_did=job.to_did,owner_wallet=job.to_wallet where id=job.ticket_id and owner_wallet=job.from_wallet;
  if not found then raise exception 'Ticket owner changed while confirming the transfer.'; end if;
  update public.ticket_transfers set status='confirmed',confirmed_at=now(),tx_raw=null,lease_token=null,lease_until=null where id=p_id;
end;
$$;

revoke execute on function public.reserve_outsyd_order(uuid,uuid,text,text,text,int,text,int),
  public.queue_outsyd_transfer(uuid,text,text,text,text,text),public.claim_outsyd_transfer(uuid),
  public.confirm_outsyd_transfer(uuid,uuid) from public,anon,authenticated;
grant execute on function public.reserve_outsyd_order(uuid,uuid,text,text,text,int,text,int),
  public.queue_outsyd_transfer(uuid,text,text,text,text,text),public.claim_outsyd_transfer(uuid),
  public.confirm_outsyd_transfer(uuid,uuid) to service_role;
