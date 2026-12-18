create or replace function public.outsyd_promoter_earnings(p_did text,p_domain text,p_event uuid,p_page integer)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  page_size constant integer := 20;
  report jsonb;
begin
  if p_domain is null or p_domain not in ('test','live') or p_page is null or p_page not between 0 and 10000 then
    raise exception 'Invalid earnings request.';
  end if;
  if not public.outsyd_organizer_approved(p_did,p_domain) or public.outsyd_member_deactivated(p_did,p_domain='test') then return null; end if;

  with owned as materialized (
    select position.order_id,position.event_id,position.gross_sales_kobo,position.review_kobo,
      position.commission_kobo,position.processing_fee_kobo,position.refunded_kobo,
      case when position.financial_status='awaiting_settlement' and clearance.order_id is not null and not clearance.adjustment_pending
        then greatest(0,position.gross_sales_kobo-position.commission_kobo-position.refunded_kobo-position.processing_fee_kobo)
      end as net_earnings_kobo,
      case when position.policy_version='ngn-legacy-adjustments-v1' and position.financial_status in ('awaiting_processing_fee','awaiting_settlement') then 'legacy_sale'
        when clearance.adjustment_pending and position.financial_status='awaiting_settlement' then 'dispute_review'
        when position.financial_status='awaiting_settlement' and clearance.order_id is not null then 'settled'
        else position.financial_status end as financial_status,
      event.title,orders.paid_at,orders.quantity
    from public.ticket_finance_positions position
    join public.events event on event.id=position.event_id
    join public.orders orders on orders.id=position.order_id
    left join public.live_ticket_settlements clearance on clearance.order_id=position.order_id and position.domain='live'
    where position.promoter_did=p_did and position.domain=p_domain and orders.paid_at is not null
      and position.financial_status<>'awaiting_payment'
    union all
    select purchase.id,event.id,purchase.price_kobo,0,0,null,0,null,'legacy_sale',event.title,purchase.paid_at,purchase.quantity
    from public.orders purchase join public.ticket_types tier on tier.id=purchase.ticket_type_id
    join public.events event on event.id=tier.event_id
    where event.promoter_did=p_did and event.is_test=(p_domain='test') and purchase.status='paid'
      and purchase.method in ('card','bank_transfer') and purchase.paid_at is not null
      and not exists (select from public.ticket_finance_orders where order_id=purchase.id)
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
      'unverifiedFeeCount',count(*) filter (where processing_fee_kobo is null and financial_status<>'legacy_sale'),
      'refundsKobo',coalesce(sum(refunded_kobo),0)::text,
      'unreconciledPaymentsKobo',coalesce(sum(gross_sales_kobo+review_kobo-refunded_kobo) filter (where financial_status not in ('settled','legacy_sale')),0)::text,
      'netEarningsKobo',sum(net_earnings_kobo)::text,
      'availableKobo',case when p_domain='live' then (select available_kobo::text from public.outsyd_live_payout_balance(p_did))
        else (select available_kobo::text from public.outsyd_test_payout_balance(p_did)) end,
      'payoutsPendingKobo',case when p_domain='live' then (select reserved_kobo::text from public.outsyd_live_payout_balance(p_did))
        else (select state->>'reservedKobo' from (select public.outsyd_test_payout_workspace(p_did) as state) payout) end,
      'paidOutKobo',case when p_domain='live' then (select paid_kobo::text from public.outsyd_live_payout_balance(p_did))
        else (select state->>'paidKobo' from (select public.outsyd_test_payout_workspace(p_did) as state) payout) end
    ) from selected),
    'events',coalesce((select jsonb_agg(jsonb_build_object('id',event_id,'title',title) order by lower(title),event_id)
      from (select distinct event_id,title from owned) events),'[]'::jsonb),
    'transactions',coalesce((select jsonb_agg(jsonb_build_object(
      'id',order_id,'eventTitle',title,'paidAt',paid_at,'quantity',quantity,
      'grossSalesKobo',gross_sales_kobo,'reviewKobo',review_kobo,'commissionKobo',commission_kobo,
      'processingFeeKobo',processing_fee_kobo,'refundsKobo',refunded_kobo,'netEarningsKobo',net_earnings_kobo,'status',financial_status
    ) order by paid_at desc,order_id) from windowed),'[]'::jsonb),
    'count',(select count(*) from selected),
    'pageSize',page_size
  ) into report;
  return report;
end
$$;

create function public.outsyd_claim_finance_check(p_test boolean)
returns setof public.orders language sql security invoker set search_path='' as $$
  update public.orders purchase set last_checked_at=now()
  where purchase.id=(select candidate.id from public.orders candidate
    join public.ticket_finance_positions position on position.order_id=candidate.id
    where position.domain=(case when p_test then 'test' else 'live' end) and p_test is not null
      and candidate.status in ('paid','payment_review') and position.financial_status<>'refunded'
      and (candidate.last_checked_at is null or candidate.last_checked_at<now()-interval '15 minutes')
    order by candidate.last_checked_at nulls first,candidate.paid_at desc,candidate.id
    limit 1 for update of candidate skip locked)
  returning purchase.*;
$$;
revoke all on function public.outsyd_claim_finance_check(boolean) from public,anon,authenticated;
grant execute on function public.outsyd_claim_finance_check(boolean) to service_role;
