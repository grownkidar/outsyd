create table public.pro_checkouts (
  id uuid primary key,
  privy_did text not null check (privy_did like 'did:privy:%'),
  plan text not null check (plan in ('basic','premium')),
  cycle text not null check (cycle in ('monthly','annually')),
  provider_plan text not null check (provider_plan ~ '^PLN_[a-zA-Z0-9]+$'),
  domain text not null check (domain in ('live','test')),
  email text not null,
  amount integer not null check (amount > 0),
  checkout_url text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  checked_at timestamptz
);
create unique index pro_checkout_open on public.pro_checkouts (privy_did,domain) where paid_at is null;

create table public.pro_memberships (
  privy_did text not null check (privy_did like 'did:privy:%'),
  domain text not null check (domain in ('live','test')),
  checkout_id uuid not null references public.pro_checkouts(id),
  plan text not null check (plan in ('basic','premium')),
  cycle text not null check (cycle in ('monthly','annually')),
  provider_plan text not null,
  customer_code text not null,
  customer_id bigint not null,
  subscription_code text unique,
  provider_status text,
  paid_until timestamptz not null,
  checked_at timestamptz,
  primary key (privy_did,domain)
);
create table public.pro_payments (
  reference text primary key,
  checkout_id uuid not null references public.pro_checkouts(id),
  amount integer not null check (amount > 0),
  paid_at timestamptz not null,
  paid_until timestamptz not null check (paid_until > paid_at)
);

create table public.promoter_profiles (
  privy_did text primary key check (privy_did like 'did:privy:%'),
  slug text not null unique check (slug ~ '^[a-z0-9_]{3,24}$'),
  name text not null check (char_length(name) between 2 and 100),
  bio text not null default '' check (char_length(bio) <= 500),
  city text not null,
  verification_requested_at timestamptz,
  verified_at timestamptz
);
alter table public.events
  add column promoter_did text references public.promoter_profiles(privy_did),
  add column promoter_featured boolean not null default false,
  add column promoter_verified_at timestamptz;
create index promoter_events_owner on public.events (promoter_did,starts_at) where promoter_did is not null;

create table public.promoter_team (
  event_id uuid not null references public.events(id),
  member_did text not null references public.profiles(privy_did),
  primary key(event_id,member_did)
);
create table public.promoter_checkins (
  ticket_id uuid primary key references public.tickets(id),
  event_id uuid not null references public.events(id),
  scanned_by text not null,
  checked_in_at timestamptz not null default now()
);
create index promoter_checkins_event on public.promoter_checkins(event_id,checked_in_at);
create table public.promoter_discounts (
  event_id uuid not null references public.events(id),
  code text not null check (code ~ '^[A-Z0-9_-]{3,20}$'),
  percent integer not null check (percent between 1 and 50),
  max_uses integer not null check (max_uses between 1 and 10000),
  expires_at timestamptz,
  active boolean not null default true,
  primary key(event_id,code)
);
alter table public.orders add column promo_code text;
create table public.promoter_grants (
  id uuid primary key,
  event_id uuid not null references public.events(id),
  promoter_did text not null,
  count integer not null check (count between 1 and 20)
);
alter table public.orders drop constraint orders_method_check;
alter table public.orders add constraint orders_method_check check (method in ('card','bank_transfer','eth','grant'));
alter table public.orders drop constraint orders_price_kobo_check;
alter table public.orders add constraint orders_price_kobo_check check (
  (method='grant' and price_kobo=0 and status='paid' and quantity=1)
  or (method<>'grant' and price_kobo>0)
);

alter table public.pro_checkouts enable row level security;
alter table public.pro_memberships enable row level security;
alter table public.pro_payments enable row level security;
alter table public.promoter_profiles enable row level security;
alter table public.promoter_team enable row level security;
alter table public.promoter_checkins enable row level security;
alter table public.promoter_discounts enable row level security;
alter table public.promoter_grants enable row level security;

revoke all on public.pro_checkouts,public.pro_memberships,public.pro_payments,public.promoter_profiles,
  public.promoter_team,public.promoter_checkins,public.promoter_discounts,public.promoter_grants from public,anon,authenticated;
grant select,insert,update,delete on public.pro_checkouts,public.pro_memberships,public.pro_payments,public.promoter_profiles,
  public.promoter_team,public.promoter_checkins,public.promoter_discounts,public.promoter_grants to service_role;

create function public.outsyd_pro_plan(p_did text,p_domain text)
returns text language sql stable security invoker set search_path='' as $$
  select plan from public.pro_memberships
  where privy_did=p_did and domain=p_domain and paid_until>now()
    and not exists (select from public.member_settings where privy_did=p_did and deactivated_at is not null)
$$;

create function public.outsyd_reserve_pro_checkout(p_id uuid,p_did text,p_plan text,p_cycle text,p_provider text,p_domain text,p_email text,p_amount integer)
returns public.pro_checkouts language plpgsql security invoker set search_path='' as $$
declare checkout public.pro_checkouts;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_did || p_domain,740));
  if exists (select from public.pro_memberships where privy_did=p_did and domain=p_domain
    and (paid_until>now() or provider_status in ('active','attention','non-renewing'))) then
    raise exception 'Manage your current Pro subscription before starting another.';
  end if;
  select * into checkout from public.pro_checkouts where privy_did=p_did and domain=p_domain and paid_at is null;
  if found then
    if checkout.plan<>p_plan or checkout.cycle<>p_cycle then
      raise exception 'Resume your existing plan checkout to avoid a second charge.';
    end if;
    return checkout;
  end if;
  insert into public.pro_checkouts (id,privy_did,plan,cycle,provider_plan,domain,email,amount)
    values(p_id,p_did,p_plan,p_cycle,p_provider,p_domain,p_email,p_amount) returning * into checkout;
  return checkout;
end
$$;

create function public.outsyd_settle_pro_payment(
  p_id uuid,p_reference text,p_amount integer,p_paid_at timestamptz,p_until timestamptz,
  p_customer text,p_customer_id bigint,p_subscription text default null,p_status text default null
) returns boolean language plpgsql security invoker set search_path='' as $$
declare
  checkout public.pro_checkouts;
  existing uuid;
begin
  select * into strict checkout from public.pro_checkouts where id=p_id for update;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(checkout.privy_did || checkout.domain,740));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_reference,742));
  select checkout_id into existing from public.pro_payments where reference=p_reference;
  if found then
    if existing<>p_id then raise exception 'This charge was already used for another Pro checkout.'; end if;
    return true;
  end if;
  if p_amount<>checkout.amount or p_paid_at<checkout.created_at-interval '1 minute'
    or p_paid_at>now()+interval '5 minutes' or p_until<=p_paid_at then
    raise exception 'The charge did not match the Pro checkout.';
  end if;

  if p_reference='outsyd-pro-' || p_id::text and checkout.paid_at is null then
    update public.pro_checkouts set paid_at=p_paid_at where id=p_id;
    insert into public.pro_memberships (privy_did,domain,checkout_id,plan,cycle,provider_plan,customer_code,customer_id,subscription_code,provider_status,paid_until)
      values(checkout.privy_did,checkout.domain,p_id,checkout.plan,checkout.cycle,checkout.provider_plan,p_customer,p_customer_id,p_subscription,coalesce(p_status,'active'),p_until)
      on conflict(privy_did,domain) do update set checkout_id=excluded.checkout_id,plan=excluded.plan,cycle=excluded.cycle,
        provider_plan=excluded.provider_plan,customer_code=excluded.customer_code,customer_id=excluded.customer_id,
        subscription_code=excluded.subscription_code,provider_status=excluded.provider_status,paid_until=excluded.paid_until,checked_at=null
      where public.pro_memberships.paid_until<=p_paid_at;
    if not found then raise exception 'This account already has a paid membership.'; end if;
  elsif p_reference<>'outsyd-pro-' || p_id::text then
    if not exists (select from public.pro_memberships where checkout_id=p_id and customer_code=p_customer
      and subscription_code=p_subscription) then return false; end if;
    update public.pro_memberships set paid_until=greatest(paid_until,p_until)
      where checkout_id=p_id and customer_code=p_customer and subscription_code=p_subscription;
  end if;

  insert into public.pro_payments(reference,checkout_id,amount,paid_at,paid_until)
    values(p_reference,p_id,p_amount,p_paid_at,p_until);
  return true;
end
$$;

create function public.outsyd_save_promoter_event(p_did text,p_domain text,p_event uuid,p_details jsonb,p_tiers jsonb)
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
  entitlement := public.outsyd_pro_plan(p_did,p_domain);
  if entitlement is null then raise exception 'An active Pro plan is required.'; end if;
  if not exists(select from public.promoter_profiles where privy_did=p_did) then raise exception 'Set up your promoter profile first.'; end if;
  start_time := (p_details->>'starts_at')::timestamptz;
  end_time := (p_details->>'ends_at')::timestamptz;
  publish := coalesce((p_details->>'published')::boolean,false);
  group_limit := coalesce((p_details->>'max_tickets_per_user')::integer,1);
  if start_time>=end_time or (publish and start_time<=now()) then raise exception 'Choose a valid upcoming event date.'; end if;
  if group_limit not between 1 and 10 or (entitlement='basic' and group_limit<>1) then
    raise exception 'Group ticket checkout requires Premium.';
  end if;
  if entitlement='basic' and coalesce((p_details->>'promoter_featured')::boolean,false) then
    raise exception 'Featured placement requires Premium.';
  end if;
  if p_event is not null then
    select * into event_row from public.events where id=p_event and promoter_did=p_did and is_test=(p_domain='test') for update;
    if not found then raise exception 'Event not found.'; end if;
    if event_row.starts_at<=now() then raise exception 'Past events are read-only.'; end if;
  end if;
  if publish and entitlement='basic' and (select count(*) from public.events where promoter_did=p_did
    and is_test=(p_domain='test') and published and starts_at>now() and id is distinct from p_event)>=5 then
    raise exception 'Basic allows up to five upcoming published events.';
  end if;
  if p_event is null then
    insert into public.events (slug,title,description,starts_at,ends_at,venue,city,category,image_url,published,is_test,
      promoter_did,max_tickets_per_user,promoter_featured)
      values(p_details->>'slug',p_details->>'title',p_details->>'description',start_time,end_time,
        p_details->>'venue',p_details->>'city',p_details->>'category',p_details->>'image_url',publish,p_domain='test',
        p_did,group_limit,coalesce((p_details->>'promoter_featured')::boolean,false)) returning id into p_event;
  else
    update public.events set title=p_details->>'title',description=p_details->>'description',starts_at=start_time,ends_at=end_time,
      venue=p_details->>'venue',city=p_details->>'city',category=p_details->>'category',image_url=p_details->>'image_url',
      published=publish,max_tickets_per_user=group_limit,promoter_featured=coalesce((p_details->>'promoter_featured')::boolean,false)
      where id=p_event;
  end if;

  if not exists (select from jsonb_array_elements(p_tiers) where coalesce((value->>'active')::boolean,true)) then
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
  return p_event;
end
$$;

create function public.outsyd_reserve_event_checkout(
  p_id uuid,p_tier uuid,p_did text,p_wallet text,p_method text,p_chain int,p_treasury text,p_quantity int,p_promo text
) returns public.orders language plpgsql security invoker set search_path='' as $$
declare
  order_row public.orders;
  event_row public.events;
  offer public.promoter_discounts;
  adjusted bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text,238));
  select * into order_row from public.orders where id=p_id;
  if found then
    if order_row.promo_code is distinct from p_promo then raise exception 'Checkout reference is already in use.'; end if;
    return public.reserve_outsyd_order(p_id,p_tier,p_did,p_wallet,p_method,p_chain,p_treasury,p_quantity);
  end if;
  select e.* into event_row from public.events e join public.ticket_types t on t.event_id=e.id where t.id=p_tier for update of e;
  if event_row.promoter_did is not null and (p_quantity>1 or p_promo is not null)
    and public.outsyd_pro_plan(event_row.promoter_did,case when event_row.is_test then 'test' else 'live' end) is distinct from 'premium' then
    raise exception 'This event does not currently offer that checkout option.';
  end if;
  order_row := public.reserve_outsyd_order(p_id,p_tier,p_did,p_wallet,p_method,p_chain,p_treasury,p_quantity);
  if p_promo is null then return order_row; end if;
  if p_method='eth' then raise exception 'Promotional codes apply to NGN payments.'; end if;
  select * into offer from public.promoter_discounts where event_id=event_row.id and code=p_promo for update;
  if not found or not offer.active or offer.expires_at<=now() or (select count(*) from public.orders o
    join public.ticket_types t on t.id=o.ticket_type_id where t.event_id=event_row.id and o.promo_code=p_promo
      and (o.status='paid' or (o.status='pending' and o.expires_at>now())))>=offer.max_uses then
    raise exception 'This promotional code is unavailable.';
  end if;
  adjusted := order_row.price_kobo::bigint*(100-offer.percent)/100;
  if adjusted<(case when p_method='card' then 5000 else 10000 end) then raise exception 'The discounted total is below the payment minimum.'; end if;
  update public.orders set promo_code=p_promo,price_kobo=adjusted where id=p_id returning * into order_row;
  return order_row;
end
$$;

create function public.outsyd_check_in_ticket(p_actor text,p_event uuid,p_ticket uuid,p_wallet text,p_transfer uuid)
returns timestamptz language plpgsql security invoker set search_path='' as $$
declare
  event_row public.events;
  issued public.tickets;
  latest_transfer uuid;
  checked timestamptz;
  entitlement text;
begin
  select * into event_row from public.events where id=p_event;
  entitlement := public.outsyd_pro_plan(event_row.promoter_did,case when event_row.is_test then 'test' else 'live' end);
  if event_row.promoter_did is null or entitlement is null or not (
    event_row.promoter_did=p_actor or (entitlement='premium' and exists(
      select from public.promoter_team where event_id=p_event and member_did=p_actor
    ))
  ) then raise exception 'Check-in is unavailable for this account and event.'; end if;
  select n.* into issued from public.tickets n join public.orders o on o.id=n.order_id
    join public.ticket_types t on t.id=o.ticket_type_id where n.id=p_ticket and t.event_id=p_event and o.status='paid' for update of n;
  if not found or issued.minted_at is null or issued.owner_wallet<>p_wallet then raise exception 'This ticket is not valid for this event.'; end if;
  if exists(select from public.ticket_transfers where ticket_id=p_ticket and status='pending') then
    raise exception 'This ticket has a transfer in progress.';
  end if;
  select id into latest_transfer from public.ticket_transfers
    where ticket_id=p_ticket and status='confirmed' order by confirmed_at desc limit 1;
  if latest_transfer is distinct from p_transfer then raise exception 'This ticket code has been replaced.'; end if;
  insert into public.promoter_checkins(ticket_id,event_id,scanned_by) values(p_ticket,p_event,p_actor)
    on conflict(ticket_id) do nothing returning checked_in_at into checked;
  if not found then raise exception 'This ticket has already checked in.'; end if;
  return checked;
end
$$;

create function public.outsyd_issue_promoter_grants(
  p_id uuid,p_did text,p_domain text,p_event uuid,p_tier uuid,p_people jsonb,p_chain int,p_contract text
) returns integer language plpgsql security invoker set search_path='' as $$
declare
  event_row public.events;
  ticket public.ticket_types;
  person jsonb;
  issued uuid;
  total integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text,742));
  select * into event_row from public.events
    where id=p_event and promoter_did=p_did and is_test=(p_domain='test') for update;
  if not found or public.outsyd_pro_plan(p_did,p_domain) is distinct from 'premium' then raise exception 'Premium access is required.'; end if;
  select count into total from public.promoter_grants where id=p_id and promoter_did=p_did and event_id=p_event;
  if found then return total; end if;
  if not event_row.published or event_row.starts_at<=now() then raise exception 'Publish an upcoming event before distributing tickets.'; end if;
  select * into ticket from public.ticket_types where id=p_tier and event_id=p_event and active for update;
  if not found then raise exception 'Choose an active ticket tier.'; end if;
  total := jsonb_array_length(p_people);
  if total not between 1 and 20 or (select count(distinct value->>'did') from jsonb_array_elements(p_people))<>total then
    raise exception 'Enter between one and twenty distinct recipients.';
  end if;
  if total + (select coalesce(sum(quantity),0) from public.orders where ticket_type_id=p_tier
    and (status='paid' or (status='pending' and expires_at>now()))) > ticket.capacity then
    raise exception 'There is not enough ticket inventory for this batch.';
  end if;
  insert into public.promoter_grants(id,event_id,promoter_did,count) values(p_id,p_event,p_did,total);
  for person in select value from jsonb_array_elements(p_people) loop
    issued := gen_random_uuid();
    insert into public.orders(id,ticket_type_id,privy_did,wallet_address,method,price_kobo,chain_id,
      payment_ref,status,paid_at,expires_at)
      values(issued,p_tier,person->>'did',person->>'wallet','grant',0,p_chain,'grant:'||issued,'paid',now(),now()+interval '30 minutes');
    insert into public.tickets(id,order_id,chain_id,contract_address,token_id,owner_did,owner_wallet)
      values(issued,issued,p_chain,p_contract,(420000000000000000000000000000000000000::numeric
        + ('x'||left(replace(issued::text,'-',''),15))::bit(60)::bigint::numeric*1152921504606846976
        + ('x'||right(replace(issued::text,'-',''),15))::bit(60)::bigint::numeric)::text,
        person->>'did',person->>'wallet');
  end loop;
  return total;
end
$$;

revoke execute on function public.outsyd_pro_plan(text,text),
  public.outsyd_reserve_pro_checkout(uuid,text,text,text,text,text,text,integer),
  public.outsyd_settle_pro_payment(uuid,text,integer,timestamptz,timestamptz,text,bigint,text,text),
  public.outsyd_save_promoter_event(text,text,uuid,jsonb,jsonb),
  public.outsyd_reserve_event_checkout(uuid,uuid,text,text,text,integer,text,integer,text),
  public.outsyd_check_in_ticket(text,uuid,uuid,text,uuid),
  public.outsyd_issue_promoter_grants(uuid,text,text,uuid,uuid,jsonb,integer,text) from public,anon,authenticated;
grant execute on function public.outsyd_pro_plan(text,text),
  public.outsyd_reserve_pro_checkout(uuid,text,text,text,text,text,text,integer),
  public.outsyd_settle_pro_payment(uuid,text,integer,timestamptz,timestamptz,text,bigint,text,text),
  public.outsyd_save_promoter_event(text,text,uuid,jsonb,jsonb),
  public.outsyd_reserve_event_checkout(uuid,uuid,text,text,text,integer,text,integer,text),
  public.outsyd_check_in_ticket(text,uuid,uuid,text,uuid),
  public.outsyd_issue_promoter_grants(uuid,text,text,uuid,uuid,jsonb,integer,text) to service_role;

create function public.outsyd_promoter_metrics(p_actor text,p_domain text)
returns table(event_id uuid,sold bigint,revenue bigint,checked_in bigint,tiers jsonb)
language sql stable security invoker set search_path='' as $$
  with own as (
    select e.id from public.events e where e.promoter_did=p_actor and e.is_test=(p_domain='test')
      and public.outsyd_pro_plan(p_actor,p_domain) is not null
  ), totals as (
    select t.event_id,t.id,t.name,t.capacity,
      coalesce(sum(o.quantity) filter(where o.status='paid' and o.method<>'grant'),0)::bigint as sold,
      coalesce(sum(o.price_kobo) filter(where o.status='paid' and o.method in ('card','bank_transfer')),0)::bigint as revenue,
      coalesce(sum(o.quantity) filter(where o.status='paid' and o.method='grant'),0)::bigint as distributed
    from public.ticket_types t join own e on e.id=t.event_id left join public.orders o on o.ticket_type_id=t.id
    group by t.event_id,t.id
  )
  select e.id,coalesce(sum(t.sold),0)::bigint,coalesce(sum(t.revenue),0)::bigint,
    (select count(*) from public.promoter_checkins c where c.event_id=e.id),
    case when public.outsyd_pro_plan(p_actor,p_domain)='premium'
      then coalesce(jsonb_agg(to_jsonb(t) order by t.name) filter(where t.id is not null),'[]'::jsonb)
      else '[]'::jsonb end
  from own e left join totals t on t.event_id=e.id group by e.id
$$;

create function public.outsyd_public_promoter_events(p_events uuid[])
returns table(event_id uuid,slug text,name text,verified boolean,event_verified boolean,premium boolean,featured boolean)
language sql stable security invoker set search_path='' as $$
  select e.id,p.slug,p.name,
    access.plan='premium' and p.verified_at is not null,
    access.plan='premium' and p.verified_at is not null and e.promoter_verified_at is not null,
    coalesce(access.plan='premium',false),coalesce(access.plan='premium' and e.promoter_featured,false)
  from public.events e join public.promoter_profiles p on p.privy_did=e.promoter_did
  cross join lateral (select public.outsyd_pro_plan(e.promoter_did,case when e.is_test then 'test' else 'live' end) as plan) access
  where e.id=any(p_events) and e.published
$$;
revoke execute on function public.outsyd_promoter_metrics(text,text),public.outsyd_public_promoter_events(uuid[])
  from public,anon,authenticated;
grant execute on function public.outsyd_promoter_metrics(text,text),public.outsyd_public_promoter_events(uuid[]) to service_role;

create or replace function public.outsyd_offer_collectibles() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  paid_order record;
  campaign record;
begin
  select o.privy_did, e.id, e.title into paid_order
    from public.orders o join public.ticket_types t on t.id=o.ticket_type_id
    join public.events e on e.id=t.event_id
    where o.id=new.order_id and o.method<>'grant' and o.status='paid' and o.paid_at is not null;
  if not found then return new; end if;
  for campaign in select id,title,quantity from public.collectible_campaigns
      where event_id=paid_order.id and active order by id for update loop
    if (select count(*) from public.collectible_offers where campaign_id=campaign.id) < campaign.quantity then
      insert into public.collectible_offers (campaign_id,order_id,privy_did,item_name,event_title)
        values (campaign.id,new.order_id,paid_order.privy_did,campaign.title,paid_order.title)
        on conflict (campaign_id,privy_did) do nothing;
    end if;
  end loop;
  return new;
end;
$$;
