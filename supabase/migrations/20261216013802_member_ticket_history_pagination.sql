create index ticket_transfers_sender_history
  on public.ticket_transfers (from_did, confirmed_at desc, id desc)
  where status='confirmed' and confirmed_at is not null;

create index ticket_transfers_recipient_history
  on public.ticket_transfers (ticket_id, to_wallet, confirmed_at desc)
  where confirmed_at is not null;

create function public.outsyd_member_ticket_history(
  p_did text, p_wallets text[], p_test boolean, p_at timestamptz, p_id uuid, p_limit integer
) returns table (id uuid, at timestamptz)
language sql stable security invoker set search_path = '' as $$
  with workspace_orders as not materialized (
    select purchase.id, purchase.privy_did, purchase.created_at, purchase.status
    from public.orders purchase
    join public.ticket_types tier on tier.id=purchase.ticket_type_id
    join public.events event on event.id=tier.event_id
    where event.is_test=p_test
  ), records as (
    select purchase.id, purchase.created_at as at
    from workspace_orders purchase
    where purchase.privy_did=p_did and purchase.status<>'paid'

    union all

    select ticket.id, coalesce(received.confirmed_at,purchase.created_at) as at
    from public.tickets ticket
    join workspace_orders purchase on purchase.id=ticket.order_id
    left join lateral (
      select transfer.confirmed_at
      from public.ticket_transfers transfer
      where transfer.ticket_id=ticket.id and transfer.to_wallet=ticket.owner_wallet and transfer.confirmed_at is not null
      order by transfer.confirmed_at desc limit 1
    ) received on true
    where ticket.owner_did=p_did or (ticket.owner_did is null and ticket.owner_wallet=any(p_wallets))

    union all

    select transfer.id, transfer.confirmed_at as at
    from public.ticket_transfers transfer
    join public.tickets ticket on ticket.id=transfer.ticket_id
    join workspace_orders purchase on purchase.id=ticket.order_id
    where transfer.from_did=p_did and transfer.status='confirmed' and transfer.confirmed_at is not null
  )
  select record.id, record.at
  from records record
  where p_at is null or (record.at,record.id)<(p_at,p_id)
  order by record.at desc, record.id desc
  limit least(51,greatest(1,p_limit));
$$;

revoke all on function public.outsyd_member_ticket_history(text,text[],boolean,timestamptz,uuid,integer) from public,anon,authenticated;
grant execute on function public.outsyd_member_ticket_history(text,text[],boolean,timestamptz,uuid,integer) to service_role;
