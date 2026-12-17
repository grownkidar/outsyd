alter table public.ticket_types
  drop constraint ticket_types_price_kobo_check,
  add constraint ticket_types_price_kobo_check check (
    price_kobo >= 0 and (price_kobo <> 0 or eth_wei is null)
  );

alter table public.orders
  drop constraint orders_method_check,
  drop constraint orders_price_kobo_check,
  add constraint orders_method_check check (method in ('card','bank_transfer','eth','grant','free')),
  add constraint orders_price_kobo_check check (
    (method = 'grant' and price_kobo = 0 and status = 'paid' and quantity = 1)
    or (method = 'free' and price_kobo = 0 and status = 'paid')
    or (method in ('card','bank_transfer','eth') and price_kobo > 0)
  );

create trigger outsyd_guard_free_ticket_claim_maintenance before insert on public.orders
for each row when (new.method = 'free')
execute function public.outsyd_guard_checkout_maintenance();

create function public.outsyd_claim_free_tickets(
  p_id uuid, p_tier uuid, p_did text, p_wallet text, p_quantity integer,
  p_domain text, p_chain integer, p_contract text
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  previous public.orders;
  listing public.events;
  tier public.ticket_types;
  claimed_at timestamptz;
  current_price integer;
  transaction_limit integer;
  ticket_id uuid;
  hex_id text;
  token numeric;
begin
  if p_domain is null or p_domain not in ('test','live') or p_quantity is null or p_quantity not between 1 and 10 then
    raise exception 'Choose a valid ticket quantity and workspace.';
  end if;

  -- Match paid reservations so claims and paid checkout cannot oversell the same event.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text,238));
  select event.* into listing from public.events event join public.ticket_types category on category.event_id=event.id
    where category.id=p_tier for update of event;
  if not found or listing.is_test is distinct from (p_domain='test') then
    raise exception 'Ticket tier is unavailable in this workspace.';
  end if;
  select * into tier from public.ticket_types where id=p_tier and event_id=listing.id for update;
  if not found then raise exception 'Tickets are unavailable.'; end if;

  select * into previous from public.orders where id=p_id;
  if found then
    if previous.method <> 'free' or previous.privy_did is distinct from p_did or previous.wallet_address is distinct from p_wallet
      or previous.ticket_type_id <> p_tier or previous.quantity <> p_quantity then
      raise exception 'Checkout reference is already in use.';
    end if;
    return previous.id;
  end if;

  claimed_at := pg_catalog.clock_timestamp();
  if not listing.published or listing.preview_only or listing.starts_at<=claimed_at or not tier.active or
    (listing.promoter_did is not null and public.outsyd_promoter_restricted(listing.promoter_did,p_domain)) then
    raise exception 'Ticket sales are closed.';
  end if;
  current_price := case when tier.sales_cutoff_at<=claimed_at then tier.late_price_kobo else tier.price_kobo end;
  if current_price is null then raise exception 'Sales for this ticket tier have closed.'; end if;
  if current_price<>0 then raise sqlstate 'PT409' using message='The ticket price changed. Check the updated price before continuing.'; end if;

  transaction_limit := case
    when listing.promoter_did is not null and public.outsyd_pro_plan(listing.promoter_did,p_domain) is distinct from 'premium' then 1
    else coalesce(listing.max_tickets_per_transaction,listing.max_tickets_per_user)
  end;
  if p_quantity>transaction_limit then raise exception 'This event permits up to % ticket(s) per transaction.',transaction_limit; end if;
  if p_quantity + (select coalesce(sum(quantity),0) from public.orders where ticket_type_id=p_tier
    and (status='paid' or (status='pending' and expires_at>claimed_at))) > tier.capacity then
    raise exception 'This ticket type is sold out or temporarily held.';
  end if;
  if p_quantity + (select coalesce(sum(o.quantity),0) from public.orders o join public.ticket_types category on category.id=o.ticket_type_id
    where category.event_id=listing.id and o.privy_did=p_did
      and (o.status='paid' or (o.status='pending' and o.expires_at>claimed_at))) > listing.max_tickets_per_user then
    raise exception 'Your account has reached this event’s ticket limit. Check My tickets for existing orders.';
  end if;

  insert into public.orders(id,ticket_type_id,privy_did,wallet_address,method,price_kobo,quantity,chain_id,payment_ref,status,paid_at,expires_at)
    values(p_id,p_tier,p_did,p_wallet,'free',0,p_quantity,p_chain,'free:'||p_id,'paid',claimed_at,claimed_at+interval '30 minutes');

  for position in 1..p_quantity loop
    ticket_id := case when position=1 then p_id else gen_random_uuid() end;
    -- Encode each unique ticket UUID as an unsigned integer, as for the first ticket in a paid order.
    hex_id := replace(ticket_id::text,'-','');
    token := ('x'||substr(hex_id,1,8))::bit(32)::bigint::numeric*79228162514264337593543950336
      + ('x'||substr(hex_id,9,8))::bit(32)::bigint::numeric*18446744073709551616
      + ('x'||substr(hex_id,17,8))::bit(32)::bigint::numeric*4294967296
      + ('x'||substr(hex_id,25,8))::bit(32)::bigint;
    insert into public.tickets(id,order_id,chain_id,contract_address,token_id,owner_did,owner_wallet)
      values(ticket_id,p_id,p_chain,p_contract,token::text,p_did,p_wallet);
  end loop;
  return p_id;
end;
$$;

revoke all on function public.outsyd_claim_free_tickets(uuid,uuid,text,text,integer,text,integer,text) from public,anon,authenticated;
grant execute on function public.outsyd_claim_free_tickets(uuid,uuid,text,text,integer,text,integer,text) to service_role;

create or replace function public.outsyd_member_ticket_venues(p_did text,p_tickets uuid[],p_wallets text[])
returns table(ticket_id uuid,venue text)
language sql stable security invoker set search_path='' as $$
  select ticket.id,location.venue
  from public.tickets ticket
  join public.orders payment on payment.id=ticket.order_id
  join public.ticket_types tier on tier.id=payment.ticket_type_id
  join public.events event on event.id=tier.event_id
  join public.event_ticket_venues location on location.event_id=event.id
  where ticket.id=any(p_tickets) and payment.status='paid' and payment.method in ('card','bank_transfer','eth','free')
    and (lower(trim(event.venue))='undisclosed' or lower(trim(event.city))='undisclosed')
    and (ticket.owner_did=p_did or (ticket.owner_did is null and ticket.owner_wallet=any(p_wallets)))
$$;
