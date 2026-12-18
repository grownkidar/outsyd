alter table public.tickets add column revoked_at timestamptz;

update public.tickets ticket set revoked_at=now()
from public.ticket_finance_positions position
where ticket.order_id=position.order_id and position.financial_status='refunded';

create function public.outsyd_lock_live_ticket_adjustment()
returns trigger language plpgsql security invoker set search_path='' as $$
declare promoter text;
begin
  select promoter_did into promoter from public.ticket_finance_orders where order_id=new.order_id and domain='live';
  if promoter is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('live-payout:'||promoter,514));
  end if;
  return new;
end;
$$;

create trigger outsyd_lock_live_ticket_adjustment before insert on public.ticket_finance_entries
for each row when (new.kind in ('refund','dispute_open','dispute_closed','dispute_refund_pending'))
execute function public.outsyd_lock_live_ticket_adjustment();

create function public.outsyd_revoke_refunded_tickets()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if exists (select from public.ticket_finance_positions where order_id=new.order_id and financial_status='refunded') then
    update public.tickets set revoked_at=now() where order_id=new.order_id and revoked_at is null;
  end if;
  return new;
end;
$$;

create trigger outsyd_revoke_refunded_tickets after insert on public.ticket_finance_entries
for each row when (new.kind='refund')
execute function public.outsyd_revoke_refunded_tickets();

revoke all on function public.outsyd_lock_live_ticket_adjustment(),public.outsyd_revoke_refunded_tickets() from public,anon,authenticated;
grant execute on function public.outsyd_lock_live_ticket_adjustment(),public.outsyd_revoke_refunded_tickets() to service_role;
grant update (revoked_at) on public.tickets to service_role;

create or replace function public.outsyd_has_paid_event_ticket(p_event uuid,p_did text)
returns boolean language sql stable security invoker set search_path='' as $$
  select exists (
    select from public.tickets ticket join public.orders purchase on purchase.id=ticket.order_id
    join public.ticket_types tier on tier.id=purchase.ticket_type_id
    where tier.event_id=p_event and ticket.owner_did=p_did and ticket.revoked_at is null and purchase.status='paid'
      and purchase.paid_at is not null and purchase.method in ('card','bank_transfer','eth','free')
  )
$$;

create function public.outsyd_claim_rating_wallet_ticket(p_event uuid,p_did text,p_wallets text[],p_test boolean)
returns void language sql security invoker set search_path='' as $$
  update public.tickets ticket set owner_did=p_did
  from public.orders purchase join public.ticket_types tier on tier.id=purchase.ticket_type_id
  join public.events listing on listing.id=tier.event_id
  where ticket.order_id=purchase.id and listing.id=p_event and listing.is_test=p_test and listing.published
    and listing.ratings_enabled and listing.promoter_did is distinct from p_did and not public.outsyd_member_deactivated(p_did,p_test)
    and ticket.owner_did is null and ticket.owner_wallet=any(p_wallets) and ticket.revoked_at is null and purchase.status='paid'
    and purchase.method in ('card','bank_transfer','eth','free');
$$;
revoke all on function public.outsyd_claim_rating_wallet_ticket(uuid,text,text[],boolean) from public,anon,authenticated;
grant execute on function public.outsyd_claim_rating_wallet_ticket(uuid,text,text[],boolean) to service_role;

create function public.outsyd_rating_eligibility(p_event uuid,p_did text,p_test boolean,p_wallets text[])
returns table(can_rate boolean, own_rating smallint, reason text)
language sql stable security invoker set search_path='' as $$
  select decision.reason is null,case when decision.reason is null then vote.stars end,decision.reason
  from public.events listing
  cross join lateral (select case
    when listing.promoter_did=p_did then 'organizer'
    when public.outsyd_has_paid_event_ticket(listing.id,p_did) or exists (
      select from public.tickets ticket join public.orders purchase on purchase.id=ticket.order_id
      join public.ticket_types tier on tier.id=purchase.ticket_type_id
      where tier.event_id=listing.id and ticket.owner_did is null and ticket.owner_wallet=any(p_wallets)
        and ticket.revoked_at is null and purchase.status='paid' and purchase.method in ('card','bank_transfer','eth','free')
    ) then null
    else 'ticket_required' end as reason) decision
  left join public.event_member_ratings vote on vote.event_id=listing.id and vote.privy_did=p_did
  where listing.id=p_event and listing.published and listing.ratings_enabled and not listing.promoter_free_listing
    and (listing.promoter_did is null or (listing.is_test=p_test
      and not public.outsyd_promoter_restricted(listing.promoter_did,case when p_test then 'test' else 'live' end)));
$$;
revoke all on function public.outsyd_rating_eligibility(uuid,text,boolean,text[]) from public,anon,authenticated;
grant execute on function public.outsyd_rating_eligibility(uuid,text,boolean,text[]) to service_role;

create function public.outsyd_ticket_payment_reviews(p_domain text,p_buyer text)
returns table(id uuid,amount_kobo integer,title text,paid_at timestamptz,status text)
language sql stable security invoker set search_path='' as $$
  select purchase.id,purchase.price_kobo,listing.title,purchase.paid_at,coalesce(position.financial_status,'payment_review')
  from public.orders purchase join public.ticket_types tier on tier.id=purchase.ticket_type_id
  join public.events listing on listing.id=tier.event_id
  left join public.ticket_finance_positions position on position.order_id=purchase.id
  where p_domain in ('test','live') and listing.is_test=(p_domain='test') and purchase.status='payment_review'
    and purchase.paid_at is not null and (p_buyer is null or purchase.privy_did=p_buyer)
  order by purchase.paid_at desc,purchase.id limit 50;
$$;
revoke all on function public.outsyd_ticket_payment_reviews(text,text) from public,anon,authenticated;
grant execute on function public.outsyd_ticket_payment_reviews(text,text) to service_role;

create function public.outsyd_track_legacy_ticket_adjustment(p_order uuid,p_domain text,p_amount integer,p_ref text)
returns void language plpgsql security invoker set search_path='' as $$
declare purchase public.orders; listing public.events; legacy constant text := 'ngn-legacy-adjustments-v1';
begin
  select * into strict purchase from public.orders where id=p_order for update;
  select event.* into strict listing from public.events event join public.ticket_types tier on tier.event_id=event.id where tier.id=purchase.ticket_type_id;
  if p_domain is null or p_domain not in ('test','live') or listing.is_test is distinct from (p_domain='test')
    or purchase.status not in ('paid','payment_review') or purchase.method not in ('card','bank_transfer')
    or purchase.price_kobo is distinct from p_amount or purchase.payment_ref is distinct from p_ref
    or p_ref is distinct from ('paystack:outsyd-'||p_order) then raise exception 'Adjustment does not match a confirmed ticket charge.'; end if;
  if purchase.ticket_finance_policy is not null then return; end if;
  insert into public.ticket_finance_orders(order_id,event_id,promoter_did,domain,policy_version,paid_kobo,commission_kobo,ticket_paid_kobo,ticket_commission_kobo)
    values(p_order,listing.id,listing.promoter_did,p_domain,legacy,p_amount,0,
      array(select p_amount/purchase.quantity+(position<=p_amount%purchase.quantity)::int from generate_series(1,purchase.quantity) position),
      array_fill(0,array[purchase.quantity]));
  update public.orders set ticket_finance_policy=legacy where id=p_order;
  insert into public.ticket_finance_entries(order_id,kind,provider_reference,amount_kobo)
    values(p_order,case when purchase.status='paid' then 'sale' else 'payment_review' end,p_ref,p_amount);
end;
$$;
revoke all on function public.outsyd_track_legacy_ticket_adjustment(uuid,text,integer,text) from public,anon,authenticated;
grant execute on function public.outsyd_track_legacy_ticket_adjustment(uuid,text,integer,text) to service_role;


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
  if public.outsyd_member_deactivated(p_did,p_test) then
    raise exception 'Reactivate your account in Settings.';
  end if;
  if not public.outsyd_has_paid_event_ticket(p_event,p_did) then
    raise exception 'Only confirmed ticket holders can rate this event.';
  end if;
  insert into public.event_member_ratings(event_id,privy_did,stars) values(p_event,p_did,p_stars)
    on conflict(event_id,privy_did) do update set stars=excluded.stars;
  return query select summary.average,summary.votes from public.outsyd_event_rating_summary(array[p_event]) summary;
end
$$;

create or replace function public.outsyd_activate_ticket(
  p_actor text,p_event uuid,p_ticket uuid,p_wallet text,p_transfer uuid,p_expires_at timestamptz
) returns table(activated_at timestamptz,already_activated boolean,event_title text,ticket_tier text)
language plpgsql security invoker set search_path='' as $$
declare
  event_row public.events;
  issued public.tickets;
  latest_transfer uuid;
  checked timestamptz;
  entitlement text;
  tier_name text;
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
  if not found or issued.revoked_at is not null or issued.minted_at is null or issued.owner_wallet is distinct from p_wallet then
    raise exception 'This ticket is not valid for this event.';
  end if;
  if exists(select from public.ticket_transfers where ticket_id=p_ticket and status='pending') then
    raise exception 'This ticket has a transfer in progress.';
  end if;
  select id into latest_transfer from public.ticket_transfers
    where ticket_id=p_ticket and status='confirmed' order by confirmed_at desc limit 1;
  if latest_transfer is distinct from p_transfer then raise exception 'This ticket code has been replaced.'; end if;

  select tier.name into tier_name from public.orders purchase
    join public.ticket_types tier on tier.id=purchase.ticket_type_id where purchase.id=issued.order_id;
  select c.checked_in_at into checked from public.promoter_checkins c where c.ticket_id=p_ticket;
  if found then
    return query select checked,true,event_row.title,tier_name;
    return;
  end if;
  if p_expires_at is null or p_expires_at<=clock_timestamp() then
    raise exception 'This ticket code has expired. Ask the attendee to refresh it.';
  end if;
  insert into public.promoter_checkins as checkin(ticket_id,event_id,scanned_by,checked_in_at)
    values(p_ticket,p_event,p_actor,clock_timestamp()) returning checkin.checked_in_at into checked;
  return query select checked,false,event_row.title,tier_name;
end
$$;

create or replace function public.queue_outsyd_transfer(
  p_ticket uuid, p_sender text, p_from text, p_recipient text, p_to text, p_message text
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  ticket_row public.tickets;
  transfer_row public.ticket_transfers;
  event_start timestamptz;
  transfers_allowed boolean;
begin
  select * into ticket_row from public.tickets where id=p_ticket for update;
  if not found or ticket_row.revoked_at is not null or ticket_row.minted_at is null or ticket_row.owner_wallet<>p_from or
    (ticket_row.owner_did is not null and ticket_row.owner_did<>p_sender) then
    raise exception 'You no longer own this ticket.';
  end if;
  if exists(select from public.promoter_checkins where ticket_id=p_ticket) then
    raise exception 'An activated ticket cannot be transferred.';
  end if;
  select e.starts_at,e.ticket_transfers_allowed into event_start,transfers_allowed
    from public.orders o join public.ticket_types t on t.id=o.ticket_type_id
    join public.events e on e.id=t.event_id where o.id=ticket_row.order_id for share of e;
  if event_start <= now() then raise exception 'Transfers close when the event starts.'; end if;
  if p_from=p_to or p_sender=p_recipient then raise exception 'Choose another recipient.'; end if;
  select * into transfer_row from public.ticket_transfers where ticket_id=p_ticket and status='pending';
  if found then
    if transfer_row.to_wallet=p_to and transfer_row.from_did=p_sender then return transfer_row.id; end if;
    raise exception 'This ticket already has a transfer in progress.';
  end if;
  if not transfers_allowed then raise exception 'Ticket transfers are disabled for this event.'; end if;
  insert into public.ticket_transfers (ticket_id,from_did,from_wallet,to_did,to_wallet,message)
    values (p_ticket,p_sender,p_from,p_recipient,p_to,nullif(p_message,'')) returning * into transfer_row;
  return transfer_row.id;
end;
$$;

create or replace function public.outsyd_member_ticket_index(
  p_did text, p_wallets text[], p_test boolean, p_at timestamptz, p_id uuid, p_limit integer, p_active_only boolean
) returns table (id uuid, at timestamptz)
language sql stable security invoker set search_path='' as $$
  with workspace_orders as not materialized (
    select purchase.id
    from public.orders purchase
    join public.ticket_types tier on tier.id=purchase.ticket_type_id
    join public.events event on event.id=tier.event_id
    where event.is_test=p_test and purchase.status='paid'
      and (not p_active_only or coalesce(event.ends_at,event.starts_at)>now())
  ), records as (
    select ticket.id, coalesce(received.confirmed_at,ticket.created_at) as at
    from public.tickets ticket
    join workspace_orders purchase on purchase.id=ticket.order_id
    left join lateral (
      select transfer.confirmed_at from public.ticket_transfers transfer
      where transfer.ticket_id=ticket.id and transfer.to_wallet=ticket.owner_wallet and transfer.confirmed_at is not null
      order by transfer.confirmed_at desc limit 1
    ) received on true
    where (not p_active_only or ticket.revoked_at is null)
      and (ticket.owner_did=p_did or (ticket.owner_did is null and ticket.owner_wallet=any(p_wallets)))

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

create or replace function public.claim_outsyd_ticket(p_lease uuid,p_chain integer,p_contract text,p_test boolean)
returns setof public.tickets language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(81778374);
  if exists (select from public.tickets where chain_id=p_chain and lease_until>now())
    or exists (select from public.ticket_transfers tr join public.tickets t on t.id=tr.ticket_id
      where t.chain_id=p_chain and tr.status='pending' and (tr.lease_until>now() or tr.tx_raw is not null)) then return;
  end if;
  return query
    update public.tickets t set lease_token=p_lease,lease_until=now()+interval '90 seconds',attempts=attempts+1
    where t.id=(select job.id from public.tickets job
      join public.orders purchase on purchase.id=job.order_id
      join public.ticket_types tier on tier.id=purchase.ticket_type_id
      join public.events event on event.id=tier.event_id
      where job.chain_id=p_chain and job.contract_address=p_contract and event.is_test=p_test
      and (job.revoked_at is null or job.mint_raw is not null)
      and job.minted_at is null and job.retry_after<=now()
      and (job.mint_raw is not null or not exists (select from public.tickets inflight
        where inflight.chain_id=p_chain and inflight.mint_raw is not null))
      order by job.retry_after,job.created_at limit 1 for update of job skip locked)
    returning t.*;
end;
$$;

create or replace function public.claim_outsyd_transfer(p_lease uuid,p_chain integer,p_contract text,p_test boolean)
returns setof public.ticket_transfers language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(81778374);
  if exists (select from public.tickets where chain_id=p_chain and (lease_until>now() or mint_raw is not null))
    or exists (select from public.ticket_transfers tr join public.tickets t on t.id=tr.ticket_id
      where t.chain_id=p_chain and tr.status='pending' and tr.lease_until>now()) then return;
  end if;
  return query
    update public.ticket_transfers tr set lease_token=p_lease,lease_until=now()+interval '90 seconds'
    where tr.id=(select job.id from public.ticket_transfers job join public.tickets t on t.id=job.ticket_id
      join public.orders purchase on purchase.id=t.order_id
      join public.ticket_types tier on tier.id=purchase.ticket_type_id
      join public.events event on event.id=tier.event_id
      where t.chain_id=p_chain and t.contract_address=p_contract and event.is_test=p_test and (t.revoked_at is null or job.tx_raw is not null) and job.status='pending' and job.retry_after<=now()
      and (job.tx_raw is not null or not exists (select from public.ticket_transfers inflight
        join public.tickets queued on queued.id=inflight.ticket_id
        where queued.chain_id=p_chain and inflight.status='pending' and inflight.tx_raw is not null))
      order by job.retry_after,job.created_at limit 1 for update of job skip locked)
    returning tr.*;
end;
$$;
