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
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_did || p_domain,741));
  entitlement := public.outsyd_promoter_plan(p_did,p_domain);
  if entitlement is null then raise exception 'An active Pro plan is required.'; end if;

  start_time := (p_details->>'starts_at')::timestamptz;
  end_time := (p_details->>'ends_at')::timestamptz;
  publish := coalesce((p_details->>'published')::boolean,false);
  if entitlement='free' and exists (select from jsonb_array_elements(p_tiers) where (value->>'price_kobo')::int>200000 or value->>'eth_wei' is not null) then
    raise exception 'Free tickets must be in naira and cost at most NGN 2,000 per ticket.';
  end if;
  group_limit := coalesce((p_details->>'max_tickets_per_user')::integer,1);
  if start_time>=end_time or (publish and start_time<=now()) then raise exception 'Choose a valid upcoming event date.'; end if;
  if group_limit not between 1 and 10 or (entitlement<>'premium' and group_limit<>1) then
    raise exception 'Group ticket checkout requires Premium.';
  end if;
  if entitlement<>'premium' and coalesce((p_details->>'promoter_featured')::boolean,false) then
    raise exception 'Featured placement requires Premium.';
  end if;
  if p_event is not null then
    select * into event_row from public.events where id=p_event and promoter_did=p_did and is_test=(p_domain='test') for update;
    if not found then raise exception 'Event not found.'; end if;
    if entitlement='free' and event_row.published and not event_row.promoter_free_listing then raise exception 'Upgrade to edit a published event.'; end if;
    if event_row.starts_at<=now() then raise exception 'Past events are read-only.'; end if;
  end if;
  if publish and entitlement='basic' and (select count(*) from public.events where promoter_did=p_did
    and is_test=(p_domain='test') and published and starts_at>now() and id is distinct from p_event)>=5 then
    raise exception 'Basic allows up to five upcoming published events.';
  end if;
  if p_event is null then
    insert into public.events (slug,title,description,starts_at,ends_at,venue,city,category,image_url,published,is_test,
      promoter_did,max_tickets_per_user,promoter_featured,promoter_free_listing)
      values(p_details->>'slug',p_details->>'title',p_details->>'description',start_time,end_time,
        p_details->>'venue',p_details->>'city',p_details->>'category',p_details->>'image_url',publish,p_domain='test',
        p_did,group_limit,coalesce((p_details->>'promoter_featured')::boolean,false),entitlement='free') returning id into p_event;
  else
    update public.events set title=p_details->>'title',description=p_details->>'description',starts_at=start_time,ends_at=end_time,
      venue=p_details->>'venue',city=p_details->>'city',category=p_details->>'category',image_url=p_details->>'image_url',
      published=publish,max_tickets_per_user=group_limit,promoter_featured=coalesce((p_details->>'promoter_featured')::boolean,false),
      promoter_free_listing=case when entitlement='free' then true when publish then false else promoter_free_listing end,
      rating=case when entitlement='free' then null else rating end where id=p_event;
  end if;

  if (publish or entitlement<>'free') and not exists (select from jsonb_array_elements(p_tiers) where coalesce((value->>'active')::boolean,true)) then
    raise exception 'Add at least one active ticket tier.';
  end if;
  for item in select value from jsonb_array_elements(p_tiers) loop
    select * into ticket from public.ticket_types where event_id=p_event and name=item->>'name' for update;
    if found and (item->>'capacity')::int < (select coalesce(sum(quantity),0) from public.orders
      where ticket_type_id=ticket.id and (status='paid' or (status='pending' and expires_at>now()))) then
      raise exception 'Capacity cannot be lower than tickets already sold or reserved.';
    end if;
    insert into public.ticket_types(event_id,name,price_kobo,eth_wei,capacity,active)
      values(p_event,item->>'name',(item->>'price_kobo')::int,item->>'eth_wei',(item->>'capacity')::int,coalesce((item->>'active')::boolean,true))
      on conflict(event_id,name) do update set price_kobo=excluded.price_kobo,eth_wei=excluded.eth_wei,
        capacity=excluded.capacity,active=excluded.active;
  end loop;
  update public.ticket_types set active=false where event_id=p_event
    and not exists(select from jsonb_array_elements(p_tiers) where value->>'name'=ticket_types.name);
  if event_row.published is false then
    -- Keep the tier IDs referenced by orders, including orders from a previously published event.
    if exists (
      select from public.ticket_types tier join public.orders purchase on purchase.ticket_type_id=tier.id
      where tier.event_id=p_event and tier.name in ('VIP','VVIP')
        and not exists(select from jsonb_array_elements(p_tiers) where value->>'name'=tier.name)
    ) then
      raise exception 'This tier has order history. Reopen the draft and switch off On sale for this tier.';
    end if;
    delete from public.ticket_types tier where tier.event_id=p_event and tier.name in ('VIP','VVIP')
      and not exists(select from jsonb_array_elements(p_tiers) where value->>'name'=tier.name);
  end if;
  return p_event;
end
$$;
