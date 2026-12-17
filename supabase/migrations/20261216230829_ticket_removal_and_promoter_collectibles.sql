create table public.member_ticket_removals (
  privy_did text not null check (privy_did like 'did:privy:%'),
  is_test boolean not null,
  item_id uuid not null,
  removed_at timestamptz not null default clock_timestamp(),
  primary key (privy_did,is_test,item_id)
);

alter table public.member_ticket_removals enable row level security;
revoke all on public.member_ticket_removals from public,anon,authenticated,service_role;
grant select,insert,update on public.member_ticket_removals to service_role;

create index collectible_offers_accepted_campaign on public.collectible_offers (campaign_id,responded_at desc,id)
  where status='accepted';

create function public.outsyd_save_collectible_campaign(
  p_did text,p_test boolean,p_event uuid,p_title text,p_quantity integer,p_image text
) returns uuid language plpgsql security invoker set search_path='' as $$
declare
  listing text;
  campaign uuid;
  allocated integer;
begin
  if public.outsyd_promoter_plan(p_did,case when p_test then 'test' else 'live' end) is distinct from 'premium' then
    raise exception using errcode='PT403',message='This feature requires Outsyd Pro Premium.';
  end if;
  select title into listing from public.events where id=p_event and promoter_did=p_did and is_test=p_test for key share;
  if not found then raise exception using errcode='PT404',message='Event not found in your workspace.'; end if;
  if p_quantity is null or p_quantity not between 1 and 10000 then raise exception 'Choose a quantity of 1–10,000.'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_event::text,35610));
  select id into campaign from public.collectible_campaigns where event_id=p_event and title=p_title and promoter_did=p_did for update;
  if campaign is null then
    if p_image is null then raise exception 'Add an image for your collectible.'; end if;
    insert into public.collectible_campaigns(event_id,promoter_did,title,quantity,image_url)
    values (p_event,p_did,p_title,p_quantity,p_image) returning id into campaign;
    allocated := 0;
  else
    select count(*) into allocated from public.collectible_offers where campaign_id=campaign;
    if p_quantity<allocated then raise exception 'Quantity cannot be lower than the number of offers already sent.'; end if;
    update public.collectible_campaigns set quantity=p_quantity,image_url=coalesce(p_image,image_url),active=true where id=campaign;
  end if;

  insert into public.collectible_offers(campaign_id,order_id,privy_did,item_name,event_title)
  select campaign,buyer.id,buyer.privy_did,p_title,listing
  from (
    select distinct on (purchase.privy_did) purchase.id,purchase.privy_did,purchase.paid_at
    from public.orders purchase join public.ticket_types tier on tier.id=purchase.ticket_type_id
    where tier.event_id=p_event and purchase.status='paid' and purchase.method<>'grant' and purchase.paid_at is not null
      and exists (select 1 from public.tickets where order_id=purchase.id)
      and not exists (select 1 from public.collectible_offers offer where offer.campaign_id=campaign and offer.privy_did=purchase.privy_did)
    order by purchase.privy_did,purchase.paid_at,purchase.id
  ) buyer order by buyer.paid_at,buyer.id limit (p_quantity-allocated)
  on conflict (campaign_id,privy_did) do nothing;
  return campaign;
end;
$$;

revoke all on function public.outsyd_save_collectible_campaign(text,boolean,uuid,text,integer,text) from public,anon,authenticated;
grant execute on function public.outsyd_save_collectible_campaign(text,boolean,uuid,text,integer,text) to service_role;

create or replace function public.outsyd_member_ticket_index(
  p_did text, p_wallets text[], p_test boolean, p_at timestamptz, p_id uuid, p_limit integer, p_active_only boolean
) returns table (id uuid, at timestamptz)
language sql stable security invoker set search_path='' as $$
  with workspace_orders as not materialized (
    select purchase.id, purchase.privy_did, purchase.created_at, purchase.status
    from public.orders purchase
    join public.ticket_types tier on tier.id=purchase.ticket_type_id
    join public.events event on event.id=tier.event_id
    where event.is_test=p_test and (not p_active_only or (
      coalesce(event.ends_at,event.starts_at)>now() and purchase.status<>'payment_review'
      and (purchase.status<>'pending' or purchase.expires_at>now())
    ))
  ), records as (
    select purchase.id, purchase.created_at as at
    from workspace_orders purchase
    where purchase.privy_did=p_did and purchase.status<>'paid'

    union all

    select ticket.id, coalesce(received.confirmed_at,purchase.created_at) as at
    from public.tickets ticket
    join workspace_orders purchase on purchase.id=ticket.order_id
    left join lateral (
      select transfer.confirmed_at from public.ticket_transfers transfer
      where transfer.ticket_id=ticket.id and transfer.to_wallet=ticket.owner_wallet and transfer.confirmed_at is not null
      order by transfer.confirmed_at desc limit 1
    ) received on true
    where ticket.owner_did=p_did or (ticket.owner_did is null and ticket.owner_wallet=any(p_wallets))

    union all

    select transfer.id, transfer.confirmed_at as at
    from public.ticket_transfers transfer
    join public.tickets ticket on ticket.id=transfer.ticket_id
    join workspace_orders purchase on purchase.id=ticket.order_id
    where not p_active_only and transfer.from_did=p_did and transfer.status='confirmed' and transfer.confirmed_at is not null
  )
  select record.id, record.at from records record
  where (p_at is null or (record.at,record.id)<(p_at,p_id))
    and not exists (
      select 1 from public.member_ticket_removals removed
      where removed.privy_did=p_did and removed.is_test=p_test and removed.item_id=record.id and removed.removed_at>=record.at
    )
  order by record.at desc, record.id desc
  limit least(101,greatest(1,p_limit));
$$;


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
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(paid_order.id::text,35610));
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
