alter table public.orders add column ticket_finance_policy text;

create table public.ticket_finance_orders (
  order_id uuid primary key references public.orders(id),
  event_id uuid not null references public.events(id),
  promoter_did text,
  domain text not null check (domain in ('test','live')),
  policy_version text not null,
  paid_kobo integer not null check (paid_kobo>0),
  commission_kobo integer not null check (commission_kobo between 0 and paid_kobo),
  ticket_paid_kobo integer[] not null,
  ticket_commission_kobo integer[] not null,
  created_at timestamptz not null default now(),
  check (cardinality(ticket_paid_kobo) between 1 and 10 and cardinality(ticket_commission_kobo)=cardinality(ticket_paid_kobo))
);

create index ticket_finance_orders_owner on public.ticket_finance_orders(promoter_did,domain,created_at desc);

create table public.ticket_finance_entries (
  order_id uuid not null references public.ticket_finance_orders(order_id),
  kind text not null check (kind in ('sale','payment_review','processing_fee','refund','dispute_open','dispute_closed','dispute_refund_pending')),
  provider_reference text not null check (char_length(provider_reference) between 1 and 120),
  amount_kobo integer not null check (amount_kobo>=0),
  commission_kobo integer not null default 0 check (commission_kobo between 0 and amount_kobo),
  dispute_reference text check (dispute_reference is null or (kind='refund' and dispute_reference ~ '^[0-9]{1,30}$')),
  created_at timestamptz not null default now(),
  primary key (order_id,kind,provider_reference),
  check (commission_kobo=0 or kind in ('sale','refund'))
);

alter table public.ticket_finance_orders enable row level security;
alter table public.ticket_finance_entries enable row level security;
revoke all on public.ticket_finance_orders,public.ticket_finance_entries from public,anon,authenticated,service_role;
grant select,insert on public.ticket_finance_orders,public.ticket_finance_entries to service_role;

create function public.outsyd_reserve_financed_ticket_order(
  p_id uuid,p_tier uuid,p_did text,p_wallet text,p_method text,p_chain int,p_treasury text,p_quantity int,p_promo text,p_domain text
) returns public.orders language plpgsql security invoker set search_path='' as $$
declare
  existing_order boolean;
  reserved public.orders;
  listing public.events;
  version constant text := 'ngn-ticket-commission-v1';
begin
  if p_domain is null or p_domain not in ('live','test') then raise exception 'Invalid payment environment.'; end if;
  -- Use the original reservation lock so a retry cannot enroll an older order.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text,238));
  select exists(select from public.orders where id=p_id) into existing_order;
  reserved := public.outsyd_reserve_event_checkout(p_id,p_tier,p_did,p_wallet,p_method,p_chain,p_treasury,p_quantity,p_promo);
  if existing_order or reserved.method not in ('card','bank_transfer') then return reserved; end if;

  select event.* into strict listing from public.events event join public.ticket_types tier on tier.event_id=event.id
  where tier.id=reserved.ticket_type_id;
  if listing.is_test is distinct from (p_domain='test') then raise exception 'Invalid payment environment for this event.'; end if;

  -- Snapshot the final discounted amount. This is the SQL calculation for policy v1.
  with allocation as (
    select position,reserved.price_kobo/reserved.quantity +
      (position<=reserved.price_kobo%reserved.quantity)::int as paid
    from generate_series(1,reserved.quantity) as positions(position)
  ), fees as (
    select position,paid,least(100000,(paid::bigint*200+5000)/10000)::int as commission from allocation
  )
  insert into public.ticket_finance_orders (
    order_id,event_id,promoter_did,domain,policy_version,paid_kobo,commission_kobo,ticket_paid_kobo,ticket_commission_kobo
  )
  select reserved.id,listing.id,listing.promoter_did,p_domain,version,reserved.price_kobo,sum(commission)::int,
    array_agg(paid order by position),array_agg(commission order by position) from fees;

  update public.orders set ticket_finance_policy=version where id=p_id returning * into reserved;
  return reserved;
end
$$;

create function public.outsyd_confirm_ticket_charge(
  p_id uuid,p_ref text,p_paid_at timestamptz,p_contract text,p_token text,
  p_domain text,p_amount_kobo integer,p_processing_fee_kobo integer
) returns text language plpgsql security invoker set search_path='' as $$
declare
  finance public.ticket_finance_orders;
  order_status text;
  recorded_fee integer;
begin
  select * into strict finance from public.ticket_finance_orders where order_id=p_id;
  if finance.domain is distinct from p_domain or finance.paid_kobo is distinct from p_amount_kobo
    or p_ref is distinct from ('paystack:outsyd-'||p_id::text) then
    raise exception 'Verified charge does not match the ticket fee snapshot.';
  end if;
  if p_processing_fee_kobo is not null and (p_processing_fee_kobo<0 or p_processing_fee_kobo>finance.paid_kobo) then
    raise exception 'Invalid ticket processing fee.';
  end if;

  order_status := public.settle_outsyd_order(p_id,p_ref,p_paid_at,p_contract,p_token);
  if order_status not in ('paid','payment_review') or not exists (
    select from public.orders where id=p_id and payment_ref=p_ref and price_kobo=finance.paid_kobo
  ) then raise exception 'Charge could not be linked to the settled ticket order.'; end if;

  insert into public.ticket_finance_entries(order_id,kind,provider_reference,amount_kobo,commission_kobo)
  values (p_id,case when order_status='paid' then 'sale' else 'payment_review' end,p_ref,finance.paid_kobo,
    case when order_status='paid' then finance.commission_kobo else 0 end) on conflict do nothing;

  if p_processing_fee_kobo is not null then
    insert into public.ticket_finance_entries(order_id,kind,provider_reference,amount_kobo)
    values (p_id,'processing_fee',p_ref,p_processing_fee_kobo) on conflict do nothing;
    select amount_kobo into recorded_fee from public.ticket_finance_entries
    where order_id=p_id and kind='processing_fee' and provider_reference=p_ref;
    if recorded_fee is distinct from p_processing_fee_kobo then
      raise exception 'Reported processing fee differs from the recorded fee. Reconcile this charge.';
    end if;
  end if;
  return order_status;
end
$$;

create function public.outsyd_record_ticket_refund(
  p_id uuid,p_domain text,p_ref text,p_refund_id text,p_amount_kobo integer,p_dispute_id text
) returns void language plpgsql security invoker set search_path='' as $$
declare
  finance public.ticket_finance_orders;
  earlier public.ticket_finance_entries;
  refunded integer;
  reversed_commission integer;
  new_commission_reversal integer := 0;
  remaining_refund integer;
  ticket_paid integer;
  total_reversal integer := 0;
begin
  select * into strict finance from public.ticket_finance_orders where order_id=p_id;
  if finance.domain is distinct from p_domain or p_refund_id is null or p_refund_id !~ '^[0-9]{1,30}$'
    or (p_dispute_id is not null and p_dispute_id !~ '^[0-9]{1,30}$')
    or p_amount_kobo is null or p_amount_kobo<=0 then raise exception 'Invalid verified ticket refund.'; end if;
  if finance.domain='test' and finance.promoter_did is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('test-payouts:'||finance.promoter_did,514));
  end if;
  perform 1 from public.orders where id=p_id and payment_ref=p_ref for update;
  if not found or not exists (select from public.ticket_finance_entries where order_id=p_id and kind in ('sale','payment_review')) then
    raise exception 'Reconcile the original ticket charge before posting its refund.';
  end if;

  select * into earlier from public.ticket_finance_entries where order_id=p_id and kind='refund' and provider_reference=p_refund_id;
  if found then
    if earlier.amount_kobo is distinct from p_amount_kobo or earlier.dispute_reference is distinct from p_dispute_id then
      raise exception 'Verified refund differs from its recorded entry.';
    end if;
    return;
  end if;

  select coalesce(sum(amount_kobo),0),coalesce(sum(commission_kobo),0) into refunded,reversed_commission
  from public.ticket_finance_entries where order_id=p_id and kind='refund';
  if p_amount_kobo>finance.paid_kobo-refunded then raise exception 'Refunds exceed the original ticket charge.'; end if;

  if exists(select from public.ticket_finance_entries where order_id=p_id and kind='sale') then
    -- Provider refunds identify the order. Allocate cumulatively in the saved ticket order.
    remaining_refund := refunded+p_amount_kobo;
    for position in 1..cardinality(finance.ticket_paid_kobo) loop
      exit when remaining_refund=0;
      ticket_paid := finance.ticket_paid_kobo[position];
      total_reversal := total_reversal+((2::bigint*least(remaining_refund,ticket_paid)*finance.ticket_commission_kobo[position]
        +ticket_paid)/(2::bigint*ticket_paid))::int;
      remaining_refund := greatest(0,remaining_refund-ticket_paid);
    end loop;
    new_commission_reversal := total_reversal-reversed_commission;
  end if;

  insert into public.ticket_finance_entries(order_id,kind,provider_reference,amount_kobo,commission_kobo,dispute_reference)
  values (p_id,'refund',p_refund_id,p_amount_kobo,new_commission_reversal,p_dispute_id);
end
$$;

create function public.outsyd_record_ticket_dispute(
  p_id uuid,p_domain text,p_ref text,p_dispute_id text,p_kind text,p_amount_kobo integer
) returns void language plpgsql security invoker set search_path='' as $$
declare
  finance public.ticket_finance_orders;
  recorded_amount integer;
begin
  select * into strict finance from public.ticket_finance_orders where order_id=p_id;
  if finance.domain is distinct from p_domain or p_dispute_id is null or p_dispute_id !~ '^[0-9]{1,30}$'
    or p_kind is null or p_kind not in ('dispute_open','dispute_closed','dispute_refund_pending')
    or p_amount_kobo is null or p_amount_kobo not between 0 and finance.paid_kobo then raise exception 'Invalid verified ticket dispute.'; end if;
  if finance.domain='test' and finance.promoter_did is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('test-payouts:'||finance.promoter_did,514));
  end if;
  perform 1 from public.orders where id=p_id and payment_ref=p_ref for update;
  if not found then raise exception 'Reconcile the original ticket charge before posting its dispute.'; end if;

  insert into public.ticket_finance_entries(order_id,kind,provider_reference,amount_kobo)
  values (p_id,p_kind,p_dispute_id,p_amount_kobo) on conflict do nothing;
  select amount_kobo into recorded_amount from public.ticket_finance_entries
  where order_id=p_id and kind=p_kind and provider_reference=p_dispute_id;
  if recorded_amount is distinct from p_amount_kobo then raise exception 'Verified dispute differs from its recorded entry.'; end if;
end
$$;

create view public.ticket_finance_positions with (security_invoker=true) as
select finance.order_id,finance.event_id,finance.promoter_did,finance.domain,finance.policy_version,
  coalesce(amounts.gross,0) as gross_sales_kobo,
  coalesce(amounts.review_amount,0) as review_kobo,
  coalesce(amounts.refunds,0) as refunded_kobo,
  coalesce(amounts.commission,0)-coalesce(amounts.commission_reversals,0) as commission_kobo,
  amounts.processing_fee as processing_fee_kobo,
  0::bigint as available_kobo,
  case when amounts.gross is null and amounts.review_amount is null then 'awaiting_payment'
    when amounts.refunds=finance.paid_kobo then 'refunded'
    when amounts.review_amount is not null then 'payment_review'
    when exists (
      select from public.ticket_finance_entries hold where hold.order_id=finance.order_id
        and (hold.kind='dispute_open' and not exists (
          select from public.ticket_finance_entries resolution where resolution.order_id=hold.order_id
            and resolution.provider_reference=hold.provider_reference and resolution.kind in ('dispute_closed','dispute_refund_pending')
        ) or hold.kind='dispute_refund_pending' and coalesce((
          select sum(refund.amount_kobo) from public.ticket_finance_entries refund where refund.order_id=hold.order_id
            and refund.kind='refund' and refund.dispute_reference=hold.provider_reference
        ),0)<hold.amount_kobo)
    ) then 'dispute_review'
    when amounts.processing_fee is null then 'awaiting_processing_fee'
    else 'awaiting_settlement' end as financial_status
from public.ticket_finance_orders finance
cross join lateral (
  select sum(amount_kobo) filter(where kind='sale') as gross,
    sum(amount_kobo) filter(where kind='payment_review') as review_amount,
    sum(amount_kobo) filter(where kind='refund') as refunds,
    sum(commission_kobo) filter(where kind='sale') as commission,
    sum(commission_kobo) filter(where kind='refund') as commission_reversals,
    sum(amount_kobo) filter(where kind='processing_fee') as processing_fee
  from public.ticket_finance_entries where order_id=finance.order_id
) amounts;

revoke all on public.ticket_finance_positions from public,anon,authenticated,service_role;
grant select on public.ticket_finance_positions to service_role;
revoke execute on function public.outsyd_reserve_financed_ticket_order(uuid,uuid,text,text,text,int,text,int,text,text),
  public.outsyd_confirm_ticket_charge(uuid,text,timestamptz,text,text,text,integer,integer),
  public.outsyd_record_ticket_refund(uuid,text,text,text,integer,text),
  public.outsyd_record_ticket_dispute(uuid,text,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.outsyd_reserve_financed_ticket_order(uuid,uuid,text,text,text,int,text,int,text,text),
  public.outsyd_confirm_ticket_charge(uuid,text,timestamptz,text,text,text,integer,integer),
  public.outsyd_record_ticket_refund(uuid,text,text,text,integer,text),
  public.outsyd_record_ticket_dispute(uuid,text,text,text,text,integer) to service_role;

create function public.outsyd_promoter_earnings(p_did text,p_domain text,p_event uuid,p_page integer)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  page_size constant integer := 20;
  report jsonb;
begin
  if p_domain is null or p_domain not in ('test','live') or p_page is null or p_page not between 0 and 10000 then
    raise exception 'Invalid earnings request.';
  end if;
  if not public.outsyd_organizer_approved(p_did,p_domain) or exists (
    select from public.member_settings where privy_did=p_did and deactivated_at is not null
  ) then return null; end if;

  with owned as materialized (
    select position.*,event.title,orders.paid_at,orders.quantity
    from public.ticket_finance_positions position
    join public.events event on event.id=position.event_id
    join public.orders orders on orders.id=position.order_id
    where position.promoter_did=p_did and position.domain=p_domain and orders.paid_at is not null
      and position.financial_status<>'awaiting_payment'
  ), selected as (
    select * from owned where p_event is null or event_id=p_event
  ), windowed as (
    select * from selected order by paid_at desc,order_id
    limit page_size offset (p_page*page_size)
  )
  select jsonb_build_object(
    'totals',(select jsonb_build_object(
      'grossSalesKobo',coalesce(sum(gross_sales_kobo),0)::text,
      'commissionKobo',coalesce(sum(commission_kobo),0)::text,
      'processingFeeKobo',sum(processing_fee_kobo)::text,
      'unverifiedFeeCount',count(*) filter (where processing_fee_kobo is null),
      'refundsKobo',coalesce(sum(refunded_kobo),0)::text,
      'unreconciledPaymentsKobo',coalesce(sum(gross_sales_kobo+review_kobo-refunded_kobo),0)::text,
      'netEarningsKobo',null,
      'availableKobo',coalesce(sum(available_kobo),0)::text,
      'payoutsPendingKobo',null,
      'paidOutKobo',null
    ) from selected),
    'events',coalesce((select jsonb_agg(jsonb_build_object('id',event_id,'title',title) order by lower(title),event_id)
      from (select distinct event_id,title from owned) events),'[]'::jsonb),
    'transactions',coalesce((select jsonb_agg(jsonb_build_object(
      'id',order_id,'eventTitle',title,'paidAt',paid_at,'quantity',quantity,
      'grossSalesKobo',gross_sales_kobo,'reviewKobo',review_kobo,'commissionKobo',commission_kobo,
      'processingFeeKobo',processing_fee_kobo,'refundsKobo',refunded_kobo,'netEarningsKobo',null,'status',financial_status
    ) order by paid_at desc,order_id) from windowed),'[]'::jsonb),
    'count',(select count(*) from selected),
    'pageSize',page_size
  ) into report;
  return report;
end
$$;

revoke execute on function public.outsyd_promoter_earnings(text,text,uuid,integer) from public,anon,authenticated;
grant execute on function public.outsyd_promoter_earnings(text,text,uuid,integer) to service_role;
