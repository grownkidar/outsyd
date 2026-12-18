alter table public.ticket_types
  add column sales_cutoff_at timestamptz,
  add column late_price_kobo int,
  add constraint ticket_types_scheduled_price check (
    late_price_kobo is null or (sales_cutoff_at is not null and late_price_kobo>price_kobo and late_price_kobo<=200000000)
  );

create or replace function public.outsyd_save_promoter_event(p_did text,p_domain text,p_event uuid,p_details jsonb,p_tiers jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare
  entitlement text;
  item jsonb;
  event_row public.events;
  ticket public.ticket_types;
  start_time timestamptz;
  end_time timestamptz;
  publish boolean;
  group_limit int;
  transaction_limit int;
  transfers_allowed boolean;
  requested_ratings boolean;
  requested_countdown boolean;
  cutoff timestamptz;
  later_price int;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_did || p_domain,741));
  entitlement := public.outsyd_promoter_plan(p_did,p_domain);
  if entitlement is null then raise exception 'An active Pro plan is required.'; end if;
  requested_ratings := (p_details->>'ratings_enabled')::boolean;
  if requested_ratings and entitlement='free' then raise exception 'Enabling ratings requires Basic or Premium.'; end if;
  requested_countdown := (p_details->>'countdown_enabled')::boolean;
  if requested_countdown is not null and entitlement<>'premium' then
    raise exception 'Event countdowns require Premium.';
  end if;
  if jsonb_typeof(p_tiers) is distinct from 'array' then raise exception 'Choose valid ticket tiers.'; end if;
  if jsonb_array_length(p_tiers)>8 then raise exception 'An event can have up to eight ticket tiers.'; end if;
  if exists (
    select from jsonb_array_elements(p_tiers) t
      where nullif(btrim(t.value->>'name'),'') is null or t.value->>'name' <> btrim(t.value->>'name')
        or char_length(t.value->>'name')>50 or t.value->>'name' ~ '[[:cntrl:]]'
  ) then raise exception 'Enter a name of 1 to 50 characters for each ticket tier.'; end if;
  if exists (
    select from jsonb_array_elements(p_tiers) t group by lower(t.value->>'name') having count(*)>1
  ) then raise exception 'Use a different name for each ticket tier.'; end if;
  if exists (
    select from jsonb_array_elements(p_tiers) t where lower(t.value->>'name') in ('regular','vip','vvip','table')
      and t.value->>'name' not in ('Regular','VIP','VVIP','Table')
  ) then raise exception 'Use the preset spelling for Regular, VIP, VVIP and Table.'; end if;
  if lower(p_details->>'category') is distinct from 'nightlife' and exists (
    select from jsonb_array_elements(p_tiers) t where t.value->>'name'='Table'
  ) then raise exception 'Table tickets are available for nightlife events.'; end if;

  start_time := (p_details->>'starts_at')::timestamptz;
  end_time := (p_details->>'ends_at')::timestamptz;
  publish := coalesce((p_details->>'published')::boolean,false);
  if entitlement='free' and exists (
    select from jsonb_array_elements(p_tiers)
    where ((value->>'price_kobo')::int>200000 or value->>'eth_wei' is not null)
      and (value->>'name' in ('Regular','VIP','VVIP','Table') or coalesce((value->>'active')::boolean,true))
  ) then
    raise exception 'Free tickets must be in naira and cost at most NGN 2,000 per ticket.';
  end if;
  group_limit := coalesce((p_details->>'max_tickets_per_user')::integer,1);
  if start_time>=end_time or (publish and start_time<=now()) then raise exception 'Choose a valid upcoming event date.'; end if;
  if group_limit not between 1 and 10 then
    raise exception 'Choose a maximum of 1 to 10 tickets per customer.';
  end if;
  if entitlement='free' and group_limit<>1 then
    raise exception 'Changing the ticket limit per customer requires Basic or Premium.';
  end if;
  transaction_limit := (p_details->>'max_tickets_per_transaction')::int;
  transfers_allowed := (p_details->>'ticket_transfers_allowed')::boolean;
  if entitlement<>'premium' and (transaction_limit is not null or transfers_allowed is not null) then
    raise exception 'Transaction limits and transfer controls require Premium.';
  end if;
  if transaction_limit not between 1 and group_limit then
    raise exception 'The limit per transaction must be at or below the limit per customer.';
  end if;
  if entitlement<>'premium' and coalesce((p_details->>'promoter_featured')::boolean,false) then
    raise exception 'Featured placement requires Premium.';
  end if;
  if p_event is not null then
    select * into event_row from public.events where id=p_event and promoter_did=p_did and is_test=(p_domain='test') for update;
    if not found then raise exception 'Event not found.'; end if;
    if entitlement='free' and event_row.published and not event_row.promoter_free_listing then raise exception 'Upgrade to edit a published event.'; end if;
    if event_row.starts_at<=now() then raise exception 'Past events are read-only.'; end if;
    if entitlement<>'premium' and not exists (select from jsonb_array_elements(p_tiers) where value->>'name'='Regular')
      and exists (select from public.ticket_types where event_id=p_event and name='Regular' and removed_at is null) then
      raise exception 'Removing the Regular ticket tier requires Premium.';
    end if;
  end if;
  if publish and entitlement='basic' and (select count(*) from public.events where promoter_did=p_did
    and is_test=(p_domain='test') and published and starts_at>now() and id is distinct from p_event)>=5 then
    raise exception 'Basic allows up to five upcoming published events.';
  end if;
  if p_event is null then
    insert into public.events (slug,title,description,starts_at,ends_at,venue,city,category,image_url,published,is_test,
      promoter_did,max_tickets_per_user,max_tickets_per_transaction,ticket_transfers_allowed,promoter_featured,promoter_free_listing,ratings_enabled,countdown_enabled)
      values(p_details->>'slug',p_details->>'title',p_details->>'description',start_time,end_time,
        p_details->>'venue',p_details->>'city',p_details->>'category',p_details->>'image_url',publish,p_domain='test',
        p_did,group_limit,transaction_limit,coalesce(transfers_allowed,true),
        coalesce((p_details->>'promoter_featured')::boolean,false),entitlement='free',coalesce(requested_ratings,false),coalesce(requested_countdown,false)) returning id into p_event;
  else
    update public.events set title=p_details->>'title',description=p_details->>'description',starts_at=start_time,ends_at=end_time,
      venue=p_details->>'venue',city=p_details->>'city',category=p_details->>'category',image_url=p_details->>'image_url',
      published=publish,max_tickets_per_user=group_limit,
      max_tickets_per_transaction=coalesce(transaction_limit,max_tickets_per_transaction),
      ticket_transfers_allowed=coalesce(transfers_allowed,ticket_transfers_allowed),
      promoter_featured=coalesce((p_details->>'promoter_featured')::boolean,false),
      promoter_free_listing=case when entitlement='free' then true when publish or requested_ratings or requested_countdown then false else promoter_free_listing end,
      ratings_enabled=case when entitlement='free' then false else coalesce(requested_ratings,ratings_enabled) end,
      countdown_enabled=case when entitlement='free' then false else coalesce(requested_countdown,countdown_enabled) end,
      rating=case when entitlement='free' then null else rating end where id=p_event;
  end if;

  if (publish or entitlement<>'free') and not exists (select from jsonb_array_elements(p_tiers) where coalesce((value->>'active')::boolean,true)) then
    raise exception 'Add at least one active ticket tier.';
  end if;
  for item in select value from jsonb_array_elements(p_tiers) loop
    select * into ticket from public.ticket_types where event_id=p_event and name=item->>'name' for update;
    cutoff := case when item ? 'sales_cutoff_at' then (item->>'sales_cutoff_at')::timestamptz else ticket.sales_cutoff_at end;
    later_price := case when item ? 'late_price_kobo' then (item->>'late_price_kobo')::int else ticket.late_price_kobo end;
    if entitlement='free' and (item->>'sales_cutoff_at' is not null or item->>'late_price_kobo' is not null) then
      raise exception 'Scheduling ticket sales requires Basic or Premium.';
    end if;
    if cutoff>start_time or (later_price is not null and (cutoff is null or cutoff>=start_time)) then
      raise exception 'Set the price increase before the event starts, or choose a sales deadline at or before the start.';
    end if;
    if later_price is not null and (later_price<=(item->>'price_kobo')::int or later_price>200000000) then
      raise exception 'The later price must be higher than the current price and at most NGN 2,000,000.';
    end if;
    if item->>'name' not in ('Regular','VIP','VVIP','Table') and entitlement<>'premium' then
      if not found or (item->>'price_kobo')::int is distinct from ticket.price_kobo
        or (item->>'capacity')::int is distinct from ticket.capacity
        or item->>'eth_wei' is distinct from ticket.eth_wei
        or cutoff is distinct from ticket.sales_cutoff_at or later_price is distinct from ticket.late_price_kobo
        or (coalesce((item->>'active')::boolean,true) and not ticket.active) then
        raise exception 'Creating or changing custom ticket tiers requires Premium.';
      end if;
    end if;
    if exists (
      select from public.ticket_types existing where existing.event_id=p_event
        and lower(existing.name)=lower(item->>'name') and existing.name<>item->>'name'
    ) then raise exception 'A ticket tier already uses that name. Use its original spelling.'; end if;
    if found and (item->>'capacity')::int < (select coalesce(sum(quantity),0) from public.orders
      where ticket_type_id=ticket.id and (status='paid' or (status='pending' and expires_at>now()))) then
      raise exception 'Capacity cannot be lower than tickets already sold or reserved.';
    end if;
    insert into public.ticket_types(event_id,name,price_kobo,eth_wei,capacity,active,sales_cutoff_at,late_price_kobo)
      values(p_event,item->>'name',(item->>'price_kobo')::int,item->>'eth_wei',(item->>'capacity')::int,
        coalesce((item->>'active')::boolean,true),cutoff,later_price)
      on conflict(event_id,name) do update set price_kobo=excluded.price_kobo,eth_wei=excluded.eth_wei,
        capacity=excluded.capacity,active=excluded.active,removed_at=null,sales_cutoff_at=excluded.sales_cutoff_at,late_price_kobo=excluded.late_price_kobo;
  end loop;
  -- Preserve tier IDs for existing and reserved tickets when a tier is removed.
  update public.ticket_types set active=false,
    removed_at=case when entitlement='premium' and name='Regular' then coalesce(removed_at,now()) else removed_at end
    where event_id=p_event
    and not exists(select from jsonb_array_elements(p_tiers) where value->>'name'=ticket_types.name);
  if event_row.published is false then
    -- Keep the tier IDs referenced by orders, including orders from a previously published event.
    if exists (
      select from public.ticket_types tier join public.orders purchase on purchase.ticket_type_id=tier.id
      where tier.event_id=p_event and tier.name not in ('Regular','Table')
        and not exists(select from jsonb_array_elements(p_tiers) where value->>'name'=tier.name)
    ) then
      raise exception 'This tier has order history. Reopen the draft and switch off On sale for this tier.';
    end if;
    delete from public.ticket_types tier where tier.event_id=p_event and tier.name not in ('Regular','Table')
      and not exists(select from jsonb_array_elements(p_tiers) where value->>'name'=tier.name);
  end if;
  return p_event;
end
$$;

create or replace function public.reserve_outsyd_order(
  p_id uuid, p_tier uuid, p_did text, p_wallet text, p_method text, p_chain int, p_treasury text, p_quantity int
) returns public.orders language plpgsql security invoker set search_path = '' as $$
declare
  tier public.ticket_types;
  event_row public.events;
  new_order public.orders;
  unit_price int;
  deadline timestamptz;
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
  deadline := case when tier.late_price_kobo is null then tier.sales_cutoff_at end;
  if deadline<=now() then raise exception 'Sales for this ticket tier have closed.'; end if;
  unit_price := case when tier.sales_cutoff_at<=now() then tier.late_price_kobo else tier.price_kobo end;
  if p_quantity > event_row.max_tickets_per_user then raise exception 'This event permits up to % ticket(s) per account.',event_row.max_tickets_per_user; end if;
  if p_quantity > event_row.max_tickets_per_transaction then
    raise exception 'This event permits up to % ticket(s) per transaction.',event_row.max_tickets_per_transaction;
  end if;
  if p_method = 'eth' and tier.eth_wei is null then raise exception 'ETH checkout is unavailable.'; end if;
  if p_method = 'card' and unit_price::bigint*p_quantity < 5000 then raise exception 'Card payments must be at least ₦50.'; end if;
  if p_method = 'bank_transfer' and unit_price::bigint*p_quantity < 10000 then raise exception 'Bank transfers must be at least ₦100.'; end if;
  if unit_price::bigint*p_quantity > 2147483647 or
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
  values (p_id,p_tier,p_did,p_wallet,p_method,unit_price*p_quantity,
    case when p_method='eth' then (tier.eth_wei::numeric*p_quantity)::text end,p_chain,
    case when p_method='eth' then p_treasury end,least(event_row.starts_at,deadline,now()+interval '30 minutes'),p_quantity)
  returning * into new_order;
  return new_order;
end;
$$;

create function public.outsyd_reserve_quoted_ticket_order(
  p_id uuid,p_tier uuid,p_did text,p_wallet text,p_method text,p_chain int,p_treasury text,p_quantity int,p_promo text,
  p_domain text,p_finance boolean,p_expected_price_kobo int
) returns public.orders language plpgsql security invoker set search_path='' as $$
declare
  listing public.events;
  tier public.ticket_types;
  current_price int;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text,238));
  if not exists (select from public.orders where id=p_id) then
    -- Match the reservation lock order so the quoted and reserved prices use the same tier.
    select event.* into listing from public.events event join public.ticket_types category on category.event_id=event.id
      where category.id=p_tier for update of event;
    if not found or listing.is_test is distinct from (p_domain='test') then raise exception 'Ticket tier is unavailable in this workspace.'; end if;
    select * into tier from public.ticket_types where id=p_tier and event_id=listing.id for update;
    if not found or not tier.active or not listing.published or listing.starts_at<=now() then raise exception 'Ticket sales are closed.'; end if;
    current_price := case when tier.sales_cutoff_at<=now() then tier.late_price_kobo else tier.price_kobo end;
    if current_price is null then raise exception 'Sales for this ticket tier have closed.'; end if;
    if p_method<>'eth' and p_expected_price_kobo is not null and p_expected_price_kobo<>current_price then
      raise exception using errcode='PT409',message='The ticket price changed. Check the updated price before continuing.';
    end if;
  end if;
  if p_finance and p_method<>'eth' then
    return public.outsyd_reserve_financed_ticket_order(p_id,p_tier,p_did,p_wallet,p_method,p_chain,p_treasury,p_quantity,p_promo,p_domain);
  end if;
  return public.outsyd_reserve_event_checkout(p_id,p_tier,p_did,p_wallet,p_method,p_chain,p_treasury,p_quantity,p_promo);
end;
$$;

revoke all on function public.outsyd_reserve_quoted_ticket_order(uuid,uuid,text,text,text,int,text,int,text,text,boolean,int) from public,anon,authenticated;
grant execute on function public.outsyd_reserve_quoted_ticket_order(uuid,uuid,text,text,text,int,text,int,text,text,boolean,int) to service_role;
