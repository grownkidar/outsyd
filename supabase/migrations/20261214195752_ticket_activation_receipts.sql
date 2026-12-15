create function public.outsyd_activate_ticket(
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
  if not found or issued.minted_at is null or issued.owner_wallet is distinct from p_wallet then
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

revoke execute on function public.outsyd_activate_ticket(text,uuid,uuid,text,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.outsyd_activate_ticket(text,uuid,uuid,text,uuid,timestamptz) to service_role;

create or replace function public.outsyd_check_in_ticket(p_actor text,p_event uuid,p_ticket uuid,p_wallet text,p_transfer uuid)
returns timestamptz language plpgsql security invoker set search_path='' as $$
declare
  activation record;
begin
  select * into activation from public.outsyd_activate_ticket(p_actor,p_event,p_ticket,p_wallet,p_transfer,'infinity'::timestamptz);
  if activation.already_activated then raise exception 'This ticket has already checked in.'; end if;
  return activation.activated_at;
end
$$;

create or replace function public.queue_outsyd_transfer(
  p_ticket uuid, p_sender text, p_from text, p_recipient text, p_to text, p_message text
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  ticket_row public.tickets;
  transfer_row public.ticket_transfers;
  event_start timestamptz;
begin
  select * into ticket_row from public.tickets where id=p_ticket for update;
  if not found or ticket_row.minted_at is null or ticket_row.owner_wallet<>p_from or
    (ticket_row.owner_did is not null and ticket_row.owner_did<>p_sender) then
    raise exception 'You no longer own this ticket.';
  end if;
  if exists(select from public.promoter_checkins where ticket_id=p_ticket) then
    raise exception 'An activated ticket cannot be transferred.';
  end if;
  select e.starts_at into event_start from public.orders o join public.ticket_types t on t.id=o.ticket_type_id
    join public.events e on e.id=t.event_id where o.id=ticket_row.order_id;
  if event_start <= now() then raise exception 'Transfers close when the event starts.'; end if;
  if p_from=p_to or p_sender=p_recipient then raise exception 'Choose another recipient.'; end if;
  select * into transfer_row from public.ticket_transfers where ticket_id=p_ticket and status='pending';
  if found then
    if transfer_row.to_wallet=p_to and transfer_row.from_did=p_sender then return transfer_row.id; end if;
    raise exception 'This ticket already has a transfer in progress.';
  end if;
  insert into public.ticket_transfers (ticket_id,from_did,from_wallet,to_did,to_wallet,message)
    values (p_ticket,p_sender,p_from,p_recipient,p_to,nullif(p_message,'')) returning * into transfer_row;
  return transfer_row.id;
end;
$$;
