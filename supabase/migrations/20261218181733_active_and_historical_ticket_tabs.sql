-- Keep the existing list function available for deployments that do not use the new tabs yet.
create or replace function public.outsyd_member_ticket_tab_index(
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
    left join public.promoter_checkins checkin on checkin.ticket_id=ticket.id
    left join lateral (
      select transfer.confirmed_at from public.ticket_transfers transfer
      where transfer.ticket_id=ticket.id and transfer.to_wallet=ticket.owner_wallet and transfer.confirmed_at is not null
      order by transfer.confirmed_at desc limit 1
    ) received on true
    where ((p_active_only and checkin.ticket_id is null and ticket.revoked_at is null)
      or (not p_active_only and checkin.ticket_id is not null))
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

revoke all on function public.outsyd_member_ticket_tab_index(text,text[],boolean,timestamptz,uuid,integer,boolean) from public,anon,authenticated;
grant execute on function public.outsyd_member_ticket_tab_index(text,text[],boolean,timestamptz,uuid,integer,boolean) to service_role;
