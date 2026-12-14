alter table public.events add column ratings_enabled boolean not null default false;
alter table public.events add constraint free_promoter_events_cannot_enable_ratings
  check (not promoter_free_listing or not ratings_enabled);

create function public.outsyd_has_paid_event_ticket(p_event uuid,p_did text)
returns boolean language sql stable security invoker set search_path='' as $$
  select exists (
    select from public.orders purchase join public.ticket_types tier on tier.id=purchase.ticket_type_id
    where tier.event_id=p_event and purchase.privy_did=p_did and purchase.status='paid'
      and purchase.paid_at is not null and purchase.method in ('card','bank_transfer','eth')
  )
$$;

create function public.outsyd_event_member_rating_status(p_event uuid,p_did text,p_test boolean)
returns table(can_rate boolean,own_rating smallint)
language sql stable security invoker set search_path='' as $$
  select eligible.can_rate,case when eligible.can_rate then vote.stars end
  from public.events listing
  cross join lateral (
    select listing.promoter_did is distinct from p_did
      and public.outsyd_has_paid_event_ticket(listing.id,p_did) as can_rate
  ) eligible
  left join public.event_member_ratings vote on vote.event_id=listing.id and vote.privy_did=p_did
  where listing.id=p_event and listing.published and listing.ratings_enabled and not listing.promoter_free_listing
    and (listing.promoter_did is null or (listing.is_test=p_test
      and not public.outsyd_promoter_restricted(listing.promoter_did,case when p_test then 'test' else 'live' end)))
$$;

create or replace function public.outsyd_event_rating_summary(p_events uuid[])
returns table(event_id uuid, average numeric, votes integer)
language sql stable security invoker set search_path='' as $$
  select vote.event_id,round(avg(vote.stars),1),count(*)::int
  from public.event_member_ratings vote join public.events event on event.id=vote.event_id
  where vote.event_id=any(p_events) and event.published and event.ratings_enabled and not event.promoter_free_listing
    and event.promoter_did is distinct from vote.privy_did
    and public.outsyd_has_paid_event_ticket(vote.event_id,vote.privy_did)
  group by vote.event_id
$$;

revoke execute on function public.outsyd_has_paid_event_ticket(uuid,text),public.outsyd_event_member_rating_status(uuid,text,boolean)
  from public,anon,authenticated;
grant execute on function public.outsyd_has_paid_event_ticket(uuid,text),public.outsyd_event_member_rating_status(uuid,text,boolean)
  to service_role;

create or replace function public.outsyd_rate_event(p_event uuid,p_did text,p_test boolean,p_stars integer)
returns table(average numeric,votes integer)
language plpgsql security invoker set search_path='' as $$
declare listing public.events;
begin
  if p_stars is null or p_stars not between 1 and 5 then raise exception 'Choose a rating from one to five stars.'; end if;
  select * into listing from public.events where id=p_event and published
    and (promoter_did is null or is_test=p_test) for update;
  if not found or listing.promoter_free_listing or not listing.ratings_enabled then raise exception 'Ratings are unavailable for this event.'; end if;
  if listing.promoter_did=p_did then raise exception 'Promoters cannot rate their own event.'; end if;
  if listing.promoter_did is not null and public.outsyd_promoter_restricted(listing.promoter_did,case when p_test then 'test' else 'live' end) then
    raise exception 'Ratings are unavailable for this event.';
  end if;
  if exists(select from public.member_settings where privy_did=p_did and deactivated_at is not null) then
    raise exception 'Reactivate your account in Settings.';
  end if;
  if not public.outsyd_has_paid_event_ticket(p_event,p_did) then
    raise exception 'Only confirmed ticket buyers can rate this event.';
  end if;
  insert into public.event_member_ratings(event_id,privy_did,stars) values(p_event,p_did,p_stars)
    on conflict(event_id,privy_did) do update set stars=excluded.stars;
  return query select summary.average,summary.votes from public.outsyd_event_rating_summary(array[p_event]) summary;
end
$$;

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
  requested_ratings boolean;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_did || p_domain,741));
  entitlement := public.outsyd_promoter_plan(p_did,p_domain);
  if entitlement is null then raise exception 'An active Pro plan is required.'; end if;
  requested_ratings := (p_details->>'ratings_enabled')::boolean;
  if requested_ratings and entitlement='free' then raise exception 'Enabling ratings requires Basic or Premium.'; end if;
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
      promoter_did,max_tickets_per_user,promoter_featured,promoter_free_listing,ratings_enabled)
      values(p_details->>'slug',p_details->>'title',p_details->>'description',start_time,end_time,
        p_details->>'venue',p_details->>'city',p_details->>'category',p_details->>'image_url',publish,p_domain='test',
        p_did,group_limit,coalesce((p_details->>'promoter_featured')::boolean,false),entitlement='free',coalesce(requested_ratings,false)) returning id into p_event;
  else
    update public.events set title=p_details->>'title',description=p_details->>'description',starts_at=start_time,ends_at=end_time,
      venue=p_details->>'venue',city=p_details->>'city',category=p_details->>'category',image_url=p_details->>'image_url',
      published=publish,max_tickets_per_user=group_limit,promoter_featured=coalesce((p_details->>'promoter_featured')::boolean,false),
      promoter_free_listing=case when entitlement='free' then true when publish or requested_ratings then false else promoter_free_listing end,
      ratings_enabled=case when entitlement='free' then false else coalesce(requested_ratings,ratings_enabled) end,
      rating=case when entitlement='free' then null else rating end where id=p_event;
  end if;

  if (publish or entitlement<>'free') and not exists (select from jsonb_array_elements(p_tiers) where coalesce((value->>'active')::boolean,true)) then
    raise exception 'Add at least one active ticket tier.';
  end if;
  for item in select value from jsonb_array_elements(p_tiers) loop
    select * into ticket from public.ticket_types where event_id=p_event and name=item->>'name' for update;
    if item->>'name' not in ('Regular','VIP','VVIP','Table') and entitlement<>'premium' then
      if not found or (item->>'price_kobo')::int is distinct from ticket.price_kobo
        or (item->>'capacity')::int is distinct from ticket.capacity
        or item->>'eth_wei' is distinct from ticket.eth_wei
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
