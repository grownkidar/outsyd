alter table public.events add column ends_at timestamptz,
  add column published_at timestamptz;
alter table public.events add constraint events_end_after_start
  check (ends_at is null or ends_at > starts_at);
update public.events set published_at = now() where published;
alter table public.ticket_types add constraint ticket_types_supported_names
  check (name in ('Regular','VIP','VVIP','Table')) not valid;

create function public.outsyd_check_payment_minimum() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.method = 'card' and new.price_kobo < 5000 then
    raise exception 'Card checkout requires at least ₦50.';
  end if;
  if new.method = 'bank_transfer' and new.price_kobo < 10000 then
    raise exception 'Bank transfer checkout requires at least ₦100.';
  end if;
  return new;
end;
$$;
create trigger outsyd_payment_minimum before insert on public.orders
  for each row execute function public.outsyd_check_payment_minimum();

create function public.outsyd_stamp_publish() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.published and new.published_at is null then new.published_at := now(); end if;
  return new;
end;
$$;

create trigger outsyd_events_publish before insert or update of published on public.events
  for each row execute function public.outsyd_stamp_publish();

create table public.member_settings (
  privy_did text primary key check (privy_did like 'did:privy:%'),
  preferences jsonb not null default '{}'::jsonb check (jsonb_typeof(preferences) = 'object'),
  read_through timestamptz,
  deactivated_at timestamptz
);

create table public.collectible_campaigns (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id),
  promoter_did text not null check (promoter_did like 'did:privy:%'),
  title text not null check (char_length(trim(title)) between 1 and 100),
  quantity integer not null check (quantity > 0),
  active boolean not null default true,
  unique(event_id,title)
);
create index collectible_campaigns_promoter on public.collectible_campaigns (promoter_did);

create table public.collectible_offers (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.collectible_campaigns(id),
  order_id uuid not null references public.orders(id),
  privy_did text not null check (privy_did like 'did:privy:%'),
  item_name text not null,
  event_title text not null,
  status text not null default 'pending' check (status in ('pending','accepted','rejected')),
  offered_at timestamptz not null default clock_timestamp(),
  responded_at timestamptz,
  shipping_name text,
  shipping_address text,
  shipping_city text,
  unique(campaign_id,privy_did),
  check ((status = 'pending') = (responded_at is null)),
  check ((status = 'accepted' and shipping_name is not null and shipping_address is not null)
    or (status <> 'accepted' and shipping_name is null and shipping_address is null and shipping_city is null))
);
create index collectible_offers_buyer on public.collectible_offers (privy_did,offered_at desc);

alter table public.member_settings enable row level security;
alter table public.collectible_campaigns enable row level security;
alter table public.collectible_offers enable row level security;
revoke all on public.member_settings,public.collectible_campaigns,public.collectible_offers from public,anon,authenticated;
grant select,insert,update on public.member_settings to service_role;
grant select,insert,update on public.collectible_campaigns to service_role;
grant select,insert,update on public.collectible_offers to service_role;

create function public.outsyd_offer_collectibles() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  paid_order record;
  campaign record;
begin
  select o.privy_did, e.id, e.title into paid_order
    from public.orders o join public.ticket_types t on t.id=o.ticket_type_id
    join public.events e on e.id=t.event_id
    where o.id=new.order_id and o.status='paid' and o.paid_at is not null;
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

create trigger outsyd_collectible_eligibility after insert on public.tickets
  for each row execute function public.outsyd_offer_collectibles();

create function public.outsyd_respond_collectible(p_id uuid,p_did text,p_status text) returns text
language plpgsql security invoker set search_path = '' as $$
declare
  details jsonb;
  current_status text;
begin
  select status into current_status from public.collectible_offers where id=p_id and privy_did=p_did for update;
  if not found then return null; end if;
  if current_status <> 'pending' then return current_status; end if;
  if p_status not in ('accepted','rejected') then raise exception 'Invalid response.'; end if;
  if p_status='accepted' then
    select p.details into details from public.profiles p where p.privy_did=p_did;
    if coalesce(trim(details->>'fullName'),'') = '' or coalesce(trim(details->>'address'),'') = '' then
      raise exception 'Add your name and delivery address in Profile before accepting.';
    end if;
  end if;
  update public.collectible_offers set status=p_status,responded_at=clock_timestamp(),
    shipping_name=details->>'fullName',shipping_address=details->>'address',shipping_city=nullif(details->>'city','')
    where id=p_id;
  return p_status;
end;
$$;

revoke execute on function public.outsyd_check_payment_minimum(),public.outsyd_stamp_publish(),public.outsyd_offer_collectibles(),
  public.outsyd_respond_collectible(uuid,text,text) from public,anon,authenticated;
grant execute on function public.outsyd_check_payment_minimum(),public.outsyd_stamp_publish(),public.outsyd_offer_collectibles(),
  public.outsyd_respond_collectible(uuid,text,text) to service_role;
