create table public.promoter_registrations (
  privy_did text not null,
  domain text not null check (domain in ('test','live')),
  attempt_id uuid not null unique,
  callback_token uuid not null default gen_random_uuid(),
  started_at timestamptz not null default now(),
  verification_url text,
  verified_at timestamptz,
  failed_at timestamptz,
  free_activated_at timestamptz,
  primary key (privy_did,domain),
  check (free_activated_at is null or verified_at is not null)
);

alter table public.promoter_registrations enable row level security;
revoke all on public.promoter_registrations from public,anon,authenticated;
grant select,insert,update on public.promoter_registrations to service_role;

alter table public.promoter_profiles add column is_public boolean not null default true;

create function public.outsyd_promoter_plan(p_did text,p_domain text)
returns text language sql stable security invoker set search_path='' as $$
  select coalesce(
    public.outsyd_pro_plan(p_did,p_domain),
    case when r.free_activated_at is not null then 'free' end
  )
  from public.promoter_registrations r
  where r.privy_did=p_did and r.domain=p_domain and r.verified_at is not null
    and not exists (select from public.member_settings where privy_did=p_did and deactivated_at is not null)
$$;

revoke execute on function public.outsyd_promoter_plan(text,text) from public,anon,authenticated;
grant execute on function public.outsyd_promoter_plan(text,text) to service_role;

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
  if entitlement <> 'free' and not exists(select from public.promoter_profiles where privy_did=p_did and is_public) then raise exception 'Set up your promoter profile first.'; end if;
  start_time := (p_details->>'starts_at')::timestamptz;
  end_time := (p_details->>'ends_at')::timestamptz;
  publish := coalesce((p_details->>'published')::boolean,false);
  if entitlement='free' and (publish or jsonb_array_length(p_tiers)<>0) then
    raise exception 'Free supports event drafts only. Upgrade to publish or add tickets.';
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
    if entitlement='free' and event_row.published then raise exception 'Upgrade to edit a published event.'; end if;
    if event_row.starts_at<=now() then raise exception 'Past events are read-only.'; end if;
  end if;
  if publish and entitlement='basic' and (select count(*) from public.events where promoter_did=p_did
    and is_test=(p_domain='test') and published and starts_at>now() and id is distinct from p_event)>=5 then
    raise exception 'Basic allows up to five upcoming published events.';
  end if;
  if p_event is null then
    if entitlement='free' then
      -- Drafts use the same ownership foreign key as published events.
      insert into public.promoter_profiles(privy_did,slug,name,city,is_public)
        values(p_did,left(replace(gen_random_uuid()::text,'-',''),24),'Promoter','',false)
        on conflict(privy_did) do nothing;
    end if;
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

  if entitlement='free' then return p_event; end if;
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
create or replace function public.outsyd_check_in_ticket(p_actor text,p_event uuid,p_ticket uuid,p_wallet text,p_transfer uuid)
returns timestamptz language plpgsql security invoker set search_path='' as $$
declare
  event_row public.events;
  issued public.tickets;
  latest_transfer uuid;
  checked timestamptz;
  entitlement text;
begin
  select * into event_row from public.events where id=p_event;
  entitlement := public.outsyd_promoter_plan(event_row.promoter_did,case when event_row.is_test then 'test' else 'live' end);
  if event_row.promoter_did is null or entitlement is null or entitlement='free' or not (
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
create or replace function public.outsyd_promoter_metrics(p_actor text,p_domain text)
returns table(event_id uuid,sold bigint,revenue bigint,checked_in bigint,tiers jsonb)
language sql stable security invoker set search_path='' as $$
  with own as (
    select e.id from public.events e where e.promoter_did=p_actor and e.is_test=(p_domain='test')
      and public.outsyd_promoter_plan(p_actor,p_domain) in ('basic','premium')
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
    case when public.outsyd_promoter_plan(p_actor,p_domain)='premium'
      then coalesce(jsonb_agg(to_jsonb(t) order by t.name) filter(where t.id is not null),'[]'::jsonb)
      else '[]'::jsonb end
  from own e left join totals t on t.event_id=e.id group by e.id
$$;

